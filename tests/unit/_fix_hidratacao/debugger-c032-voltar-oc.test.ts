// @vitest-environment happy-dom
// [Debugger C-032 · Deploy A] O "Voltar" do rodapé das OCs passa pelo guarda de "alterações não salvas" (como o × e o Esc): COM alteração abre "Descartar alterações?"
// (Continuar editando não fecha; Descartar fecha), SEM alteração fecha direto. Janela REAL de cada OC (`OcDialog`) com o Supabase falso e o guarda REAL (só o `useBlocker` da rota é falso).
// O `OcModalShell` entrega o `requestClose` ao rodapé por contexto (`OcVoltarButton`); as 5 telas (Tecido, Aviamento, Insumo, Produto Acabado, Importado) o usam.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));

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
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { createElement, act } from "react";
import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { montar, aguardar, esperar, clicar } from "./dom-helpers";
import { OcDialog as OcTecido } from "@/routes/_authenticated/entrada-saida.oc-tecido";
import { OcDialog as OcAviamento } from "@/routes/_authenticated/entrada-saida.oc-aviamento";
import { OcDialog as OcInsumo } from "@/routes/_authenticated/entrada-saida.oc-insumo";
import { SidebarProvider } from "@/components/ui/sidebar";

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
const dialogo = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const botaoDialogo = (t: string) => Array.from(dialogo()?.querySelectorAll<HTMLButtonElement>("button") ?? []).find((b) => (b.textContent ?? "").trim() === t) ?? null;
const voltar = () => document.querySelector<HTMLButtonElement>('button[aria-label="Voltar"]');
const salvar = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => (b.textContent ?? "").trim() === "Salvar") ?? null;

type Tela = {
  nome: string; mensagem: string;
  abrir: (onClose: () => void) => Promise<void>;
  /** uma alteração qualquer (acende o "não salvo") */
  editar: () => Promise<void>;
};
async function montarOc(el: ReturnType<typeof createElement>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const m = await montar(createElement(QueryClientProvider, { client: qc }, createElement(SidebarProvider, null, el)));
  desmontar = m.desmontar;
}
const TELAS: Tela[] = [
  {
    nome: "OC Tecido", mensagem: "Há alterações não salvas nesta OC de tecido.",
    abrir: async (onClose) => {
      await montarOc(createElement(OcTecido, { ocId: "oc1", empresas: EMPRESAS, onClose, onSaved: () => {} }));
      await aguardar(() => !!caixaVariante() && caixaVariante()!.checked && !!salvar() && salvar()!.disabled === false, "OC de tecido pronta", 5000);
    },
    editar: async () => { await clicar(caixaVariante()!); await aguardar(() => !caixaVariante(), "variante removida do rascunho"); },
  },
  {
    nome: "OC Aviamento", mensagem: "Há alterações não salvas nesta OC de aviamento.",
    abrir: async (onClose) => {
      await montarOc(createElement(OcAviamento, { ocId: "oc1", empresas: EMPRESAS, onClose, onSaved: () => {} }));
      await aguardar(() => lixeiras().length === 2, "2 itens da OC na tela", 5000);
    },
    editar: async () => { await clicar(lixeiras()[0]); },
  },
  {
    nome: "OC Insumo", mensagem: "Há alterações não salvas nesta OC de insumo.",
    abrir: async (onClose) => {
      await montarOc(createElement(OcInsumo, { ocId: "oc1", empresas: EMPRESAS, etiquetas: ETIQUETAS, onClose, onSaved: () => {}, onDelete: () => {} }));
      await aguardar(() => removerInsumo().length === 2, "2 insumos da OC na tela", 5000);
    },
    editar: async () => { await clicar(removerInsumo()[0]); },
  },
];
const caixaVariante = () => Array.from(document.querySelectorAll<HTMLLabelElement>("label")).find((l) => (l.textContent ?? "").trim() === "Azul")?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? null;
const lixeiras = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter((b) => b.querySelector("svg.lucide-trash-2") && !b.hasAttribute("aria-label"));
const removerInsumo = () => Array.from(document.querySelectorAll<HTMLButtonElement>('button[aria-label="Remover insumo"]'));

describe.each(TELAS)("[Debugger C-032] $nome — o Voltar do rodapé passa pelo guarda de alterações não salvas", (tela) => {
  it("COM alteração: Voltar abre 'Descartar alterações?' e NÃO fecha; 'Continuar editando' mantém a OC aberta; Voltar de novo + 'Descartar' fecha UMA vez", async () => {
    const onClose = vi.fn();
    await tela.abrir(onClose);
    await tela.editar();
    await clicar(voltar()!);
    await aguardar(() => !!dialogo(), "diálogo Descartar alterações?");
    expect(dialogo()!.textContent).toContain("Descartar alterações?");
    expect(dialogo()!.textContent).toContain(tela.mensagem);
    expect(onClose).not.toHaveBeenCalled();

    await clicar(botaoDialogo("Continuar editando")!);
    await aguardar(() => !dialogo(), "diálogo fechado");
    await esperar(50);
    expect(onClose).not.toHaveBeenCalled(); // Cancelar não fecha a OC
    expect(voltar()).not.toBeNull(); // o Sheet segue na tela

    await clicar(voltar()!);
    await aguardar(() => !!dialogo(), "diálogo de novo");
    await clicar(botaoDialogo("Descartar")!);
    await aguardar(() => onClose.mock.calls.length === 1, "onClose depois de Descartar");
    await esperar(50);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("SEM alteração: Voltar fecha direto (onClose UMA vez, nenhum diálogo)", async () => {
    const onClose = vi.fn();
    await tela.abrir(onClose);
    await clicar(voltar()!);
    await esperar(50);
    expect(dialogo()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("o × também pergunta com alteração (o controle do cenário: Voltar e × agora se comportam igual)", async () => {
    const onClose = vi.fn();
    await tela.abrir(onClose);
    await tela.editar();
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    await aguardar(() => !!dialogo(), "Esc pergunta");
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("[Debugger C-032] fiação das 5 telas que usam o OcModalShell", () => {
  const ler = (p: string) => readFileSync(process.cwd() + "/" + p, "utf8");
  const TELAS_FONTE = [
    "src/routes/_authenticated/entrada-saida.oc-tecido.tsx",
    "src/routes/_authenticated/entrada-saida.oc-aviamento.tsx",
    "src/routes/_authenticated/entrada-saida.oc-insumo.tsx",
    "src/components/oc-p-acabado/OcPaDialog.tsx",
    "src/components/oc-p-importado/OcImpDialog.tsx",
  ];
  it.each(TELAS_FONTE)("%s: monta o OcModalShell e o Voltar é o OcVoltarButton (nunca onClick={onClose} direto)", (arq) => {
    const f = ler(arq);
    expect(f).toContain("<OcModalShell");
    // Debugger 64º (NAV-C2 S1): as OCs de Produto Acabado e de Importado passam `navegaNaLeitura` (o Voltar vive para quem só VÊ a página — `oc-leitor-navega.test.ts`); as outras 3 seguem sem a prop.
    const navegaNaLeitura = arq.includes("OcPaDialog") || arq.includes("OcImpDialog");
    expect(f).toContain(navegaNaLeitura ? "<OcVoltarButton onClose={onClose} navegaNaLeitura />" : "<OcVoltarButton onClose={onClose} />");
    expect(f).not.toMatch(/onClick=\{onClose\}\s+aria-label="Voltar"/);
    expect(f).not.toMatch(/aria-label="Voltar"[^>]*onClick=\{onClose\}/);
  });
  it("o shell entrega o requestClose por contexto nos DOIS ramos (Sheet de edição e Dialog de Nova OC)", () => {
    const sh = ler("src/components/shared/OcModalShell.tsx");
    expect(sh.match(/<FecharComGuardaCtx\.Provider value=\{requestClose\}>/g)).toHaveLength(2);
    expect(sh).toContain("onClick={() => (requestClose ?? onClose)()}");
  });
});
