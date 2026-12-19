// @vitest-environment happy-dom
// [Debugger 64º · NAV-C2 S1, telas irmãs] OC de Tecido, de Aviamento e de Insumo abertas por quem só VÊ a página (somente leitura):
// o leitor tem de conseguir VOLTAR (o × some no celular) e NADA que grava pode ficar habilitado.
// Antes: o "Voltar" do rodapé era um <button> dentro do <fieldset disabled> do Sheet (ui/sheet.tsx) = morto para o leitor.
// Conserto local (padrão C-056, `shared/leitura-navegavel.tsx`): `<OcVoltarButton navegaNaLeitura />` vira `BotaoLeitura` (div role="button") SÓ para quem só vê.
// A varredura é a barreira: campo, Salvar, Imprimir, Excluir, Receber… seguem travados. Para quem edita nada muda (continua <button>).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("./fake-supabase")).FAKE.supabase }));
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: true, isSuperAdmin: false, isTenantAdmin: true, permissions: [],
    canView: () => true, canEdit: () => true, loading: false, signOut: async () => {},
  };
  return { useAuth: () => AUTH };
});
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("@/hooks/useTenantModules", () => {
  const modules = { cadastro: true, criacao: true, entrada_saida: true, producao: true, financeiro: true, dashboard: true, otb: false, produto_acabado: false, produto_importado: false, etapas_pl: false };
  return { useTenantModules: () => ({ modules, isModuleEnabled: (k: string) => !!(modules as any)[k], isStockOnly: false, firstActiveModulePath: "/", isLoading: false }) };
});
vi.mock("@tanstack/react-router", async (orig) => {
  const m: any = await orig();
  const { createElement } = await import("react");
  return {
    ...m,
    createFileRoute: () => (opts: any) => ({ options: opts, useParams: () => ({ modeloId: "m1" }), useSearch: () => ({}) }),
    Link: (p: any) => createElement("a", { href: String(p.to ?? "") }, p.children),
    Navigate: () => null,
    useNavigate: () => () => {},
    useBlocker: () => ({ status: "idle", proceed() {}, reset() {} }),
  };
});
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }), Toaster: () => null }));

import { createElement, act } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { montar, aguardar } from "./dom-helpers";
import { OcDialog as OcTecido } from "@/routes/_authenticated/entrada-saida.oc-tecido";
import { OcDialog as OcAviamento } from "@/routes/_authenticated/entrada-saida.oc-aviamento";
import { OcDialog as OcInsumo } from "@/routes/_authenticated/entrada-saida.oc-insumo";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ReadOnlyScope } from "@/components/RequirePermission";

let desmontar: (() => Promise<void>) | null = null;
beforeEach(() => {
  FAKE.reset();
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", modo_oc_rolo: "oc" }];
  const oc = (id: string, num: string) => ({
    id, tenant_id: "t1", numero_pedido: num, empresa_id: "e1", status: "encomendado", rev: 3, is_rolo: false,
    data_pedido: "2026-10-01", data_prevista_entrega: "2026-10-20", prazo_pagamento: "30", quantidade_prazos: 1, nfs: [],
    parcelas_recebimento: [{ data: "2026-10-20", recebido: false }],
  });
  FAKE.linhas.ocs_tecido = [oc("oc1", "T-0001")];
  FAKE.linhas.ocs_tecido_itens = [{ id: "it1", oc_tecido_id: "oc1", artigo_id: "a1", artigo_numero: 1, variante_tecido_id: "v1", quantidade_pedida: 10, quantidade_recebida: null, rendimento: null, cancelado: false, preco: 5 }];
  FAKE.linhas.artigos = [{ id: "a1", nome: "Malha", empresa_id: "e1", preco: 5, rendimento: null, unidade_medida: "metro" }];
  FAKE.linhas.variantes_tecido = [{ id: "v1", artigo_id: "a1", nome_variante: null, codigo_variante: null, preco: 5, cor: { nome: "Azul" }, apelido: null }];
  FAKE.linhas.ocs_aviamento = [oc("oc1", "A-0001")];
  FAKE.linhas.ocs_aviamento_itens = [
    { id: "it1", oc_aviamento_id: "oc1", aviamento_id: "av1", variante_aviamento_id: null, quantidade_pedida: 5, quantidade_recebida: null, cancelado: false, preco: 2 },
    { id: "it2", oc_aviamento_id: "oc1", aviamento_id: "av1", variante_aviamento_id: null, quantidade_pedida: 7, quantidade_recebida: null, cancelado: false, preco: 2 },
  ];
  FAKE.linhas.aviamentos = [{ id: "av1", codigo_nome: "Botão", empresa_id: "e1", preco: 2, variantes: [] }];
  FAKE.linhas.ocs_etiqueta = [oc("oc1", "I-0001")];
  FAKE.linhas.ocs_etiqueta_itens = [
    { id: "it1", oc_etiqueta_id: "oc1", etiqueta_id: "et1", variante_etiqueta_id: null, quantidade_pedida: 5, quantidade_recebida: null, cancelado: false, preco: 1 },
    { id: "it2", oc_etiqueta_id: "oc1", etiqueta_id: "et2", variante_etiqueta_id: null, quantidade_pedida: 7, quantidade_recebida: null, cancelado: false, preco: 1 },
  ];
});
afterEach(async () => { vi.restoreAllMocks(); await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const EMPRESAS: any[] = [{ id: "e1", nome_fantasia: "Fornecedor X" }];
const ETIQUETAS: any[] = [
  { id: "et1", nome: "Etiqueta A", preco: 1, formato_tamanho: "letra", variantes: [] },
  { id: "et2", nome: "Etiqueta B", preco: 1, formato_tamanho: "letra", variantes: [] },
];

// regras do navegador que o happy-dom não aplica: controle de formulário dentro de `fieldset[disabled]` está desabilitado
const ehControle = (el: Element) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
const travado = (el: Element) => ehControle(el) && ((el as HTMLButtonElement).disabled === true || el.closest("fieldset[disabled]") !== null);
const vivo = (el: Element | null | undefined): el is HTMLElement => !!el && !travado(el) && el.getAttribute("aria-disabled") !== "true";
const nomeDe = (el: Element) => el.getAttribute("aria-label") ?? (el.textContent ?? "").trim().replace(/\s+/g, " ");
const voltares = () => Array.from(document.querySelectorAll<HTMLElement>('[aria-label="Voltar"]'));
const nativosHabilitados = () => Array.from(document.querySelectorAll("button, input, select, textarea")).filter((el) => !travado(el));
/** O "i" de ajuda (InfoHover, só abre um texto — ex.: "Sobre a Entrada") é leitura pura e já vivia para o leitor; fica fora da lista pelo ícone, não pelo nome. */
const ehInfo = (el: HTMLElement) => el.querySelector(":scope > svg.lucide-info") !== null && (el.textContent ?? "").trim() === "";
const roleButtonsHabilitados = () => Array.from(document.querySelectorAll<HTMLElement>('[role="button"]:not([aria-disabled="true"])')).filter((el) => !ehInfo(el));
const outrosVivos = () =>
  Array.from(document.querySelectorAll<HTMLElement>(
    'a[href], [contenteditable]:not([contenteditable="false"]), summary, [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], [role="textbox"], [role="spinbutton"], [role="slider"], [role="tab"], [role="menuitem"], [role="option"]',
  )).filter((el) => vivo(el)).map(nomeDe);
const botaoPorTexto = (txt: string) => Array.from(document.querySelectorAll<HTMLElement>("button, [role='button']")).find((b) => (b.textContent ?? "").trim().includes(txt));

const caixaVariante = () => Array.from(document.querySelectorAll<HTMLLabelElement>("label")).find((l) => (l.textContent ?? "").trim() === "Azul")?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? null;
const lixeiras = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter((b) => b.querySelector("svg.lucide-trash-2") && !b.hasAttribute("aria-label"));
const removerInsumo = () => Array.from(document.querySelectorAll<HTMLButtonElement>('button[aria-label="Remover insumo"]'));

async function montarOc(el: ReturnType<typeof createElement>, leitor: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const conteudo = leitor ? createElement(ReadOnlyScope, { value: true }, el) : el;
  const m = await montar(createElement(QueryClientProvider, { client: qc }, createElement(SidebarProvider, null, conteudo)));
  desmontar = m.desmontar;
}
const TELAS = [
  {
    nome: "OC de Tecido",
    abrir: async (onClose: () => void, leitor: boolean) => {
      await montarOc(createElement(OcTecido, { ocId: "oc1", empresas: EMPRESAS, onClose, onSaved: () => {} }), leitor);
      await aguardar(() => !!caixaVariante() && voltares().length > 0, "OC de tecido pronta", 5000);
    },
  },
  {
    nome: "OC de Aviamento",
    abrir: async (onClose: () => void, leitor: boolean) => {
      await montarOc(createElement(OcAviamento, { ocId: "oc1", empresas: EMPRESAS, onClose, onSaved: () => {} }), leitor);
      await aguardar(() => document.querySelectorAll("svg.lucide-trash-2").length >= 2 && voltares().length > 0, "2 itens da OC na tela", 5000);
    },
  },
  {
    nome: "OC de Insumo",
    abrir: async (onClose: () => void, leitor: boolean) => {
      await montarOc(createElement(OcInsumo, { ocId: "oc1", empresas: EMPRESAS, etiquetas: ETIQUETAS, onClose, onSaved: () => {}, onDelete: () => {} }), leitor);
      await aguardar(() => document.querySelectorAll('[aria-label="Remover insumo"]').length >= 2 && voltares().length > 0, "2 insumos da OC na tela", 5000);
    },
  },
];

describe.each(TELAS)("$nome — quem só VÊ", (tela) => {
  it("o Voltar do rodapé está vivo e fecha a OC (o × some no celular: é o único jeito de sair)", async () => {
    const onClose = vi.fn();
    await tela.abrir(onClose, true);
    expect(voltares()).toHaveLength(1);
    expect(voltares()[0].tagName, "para o leitor o Voltar é role=button, não <button>").toBe("DIV");
    expect(vivo(voltares()[0])).toBe(true);
    await act(async () => { voltares()[0].click(); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("NADA que grava fica habilitado: só o Close do Sheet e o Voltar; os campos e as ações seguem travados", async () => {
    await tela.abrir(() => {}, true);
    expect(document.querySelectorAll("input, select, textarea, button").length, "a varredura não é vazia").toBeGreaterThan(8);
    expect(nativosHabilitados().map(nomeDe)).toEqual(["Close"]);
    // os role=button vivos (fora o "i" de ajuda): exatamente o Voltar (nenhuma outra navegação foi convertida nestas 3 telas)
    expect(roleButtonsHabilitados().map(nomeDe)).toEqual(["Voltar"]);
    // único outro controle vivo: o link de navegação "ver Alertas de Tecido →" do CQ (só abre outra página; já era assim antes do conserto)
    expect(outrosVivos().filter((n) => !n.startsWith("ver Alertas de Tecido"))).toEqual([]);
    // as escritas conhecidas existem na tela e estão TRAVADAS (não somem: só ficam mortas)
    const salvar = botaoPorTexto("Salvar");
    expect(salvar, "Salvar").toBeTruthy();
    expect(vivo(salvar), "Salvar travado para o leitor").toBe(false);
  });

  it("quem EDITA: nada muda — o Voltar continua <button> nativo e vivo, e há controles de escrita habilitados", async () => {
    const onClose = vi.fn();
    await tela.abrir(onClose, false);
    expect(voltares()).toHaveLength(1);
    expect(voltares()[0].tagName).toBe("BUTTON");
    expect(vivo(voltares()[0])).toBe(true);
    expect(nativosHabilitados().length).toBeGreaterThan(5);
    expect(roleButtonsHabilitados().map(nomeDe)).not.toContain("Voltar");
  });
});
