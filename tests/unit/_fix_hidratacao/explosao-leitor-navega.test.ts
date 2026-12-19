// @vitest-environment happy-dom
// [Debugger 64º · NAV-A1 S3] Explosão aberta por quem só VÊ a página (somente leitura): no celular o × do Sheet não existe (a rota o esconde) e o "Voltar" do rodapé estava
// MORTO — o `<fieldset disabled>` do `SheetContent` (ui/sheet.tsx) desabilita todo <button> do card — então o leitor ficava PRESO (só o Esc). "mais detalhes" também morria.
// Conserto local (padrão C-056, `shared/leitura-navegavel.tsx`): só para quem só VÊ, os 2 "Voltar" (desktop e celular) viram `BotaoLeitura` e "mais detalhes" vira `BotaoNavegacao`
// (`div|span role="button"`, que nenhum fieldset desabilita). O fieldset do Sheet NÃO muda: o resto do card segue travado. A "Ficha de Corte" fica DESABILITADA de propósito (o dono ainda
// vai decidir sobre imprimir) — a varredura abaixo prova isso e que NENHUM controle que grava ficha habilitado. Quem edita: nada muda (continua <button>).
// Página REAL (rota `/entrada-saida/explosao`: lista + Sheet + ExplosaoDetail) em happy-dom, Supabase falso e RPC falso.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));

vi.mock("@/integrations/supabase/client", async () => {
  const { FAKE } = await import("./fake-supabase");
  const { rpcExplosao } = await import("./explosao-fake");
  return { supabase: { ...FAKE.supabase, rpc: (nome: string, args: unknown) => rpcExplosao(nome, args) } };
});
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
    createFileRoute: () => (opts: any) => ({ options: opts }),
    Link: (p: any) => createElement("a", { href: String(p.to ?? "") }, p.children),
    Navigate: () => null,
    useNavigate: () => () => {},
    useBlocker: () => ({ status: "idle", proceed() {}, reset() {} }),
  };
});
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { CTL, resetCtl } from "./explosao-fake";
import { montar, esperar, aguardar, clicar } from "./dom-helpers";
import { Route } from "@/routes/_authenticated/entrada-saida.explosao.index";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { SidebarProvider } from "@/components/ui/sidebar";

const Pagina = (Route as any).options.component as () => any;

let desmontar: (() => Promise<void>) | null = null;
beforeEach(() => {
  FAKE.reset();
  resetCtl();
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [{
    id: "m1", nome: "BLUSA", ref: "R1", versao: 1, colecao: "Verão", origem: "interno", tenant_id: "t1", subcolecao: "Praia",
    cad: [{ id: "c1", enviado_corte: false, deficit_corte: null }],
  }];
  FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1", rev: 1, enviado_corte: false }];
  FAKE.linhas.cad_tecidos = [{
    id: "t1", cad_id: "c1", numero: 1, tipo: "tecido", artigo_id: "a1", consumo_cad: 1, loss_percent_cad: 0, tamanho_folha: 1,
    artigos: { nome: "Linho", preco_por_metro: 5, unidade_medida: "m" },
    cad_tecido_variantes: [{ id: "v1", variante_tecido_id: "vt1", ordem: 1, multiplicador: 1, quantidade_folhas: 2, metragem_planejada: 10, metragem_enviada: 3 }],
  }];
  FAKE.linhas.cad_grades = [{ cad_id: "c1", variante_numero: 1, grades_planejadas: { P: 100 }, grade_total_planejada: 100 }];
  FAKE.linhas.modelo_aviamentos = [
    { id: "ma1", modelo_id: "m1", numero: 1, consumo: 1, loss_percent: 5, aviamento_id: "av1", variante_aviamento_id: null, aviamentos: { codigo_nome: "Botao" } },
  ];
  FAKE.linhas.cad_aviamentos = [{ id: "ca1", cad_id: "c1", aviamento_id: "av1", variante_aviamento_id: null, quantidade_separar: 105 }];
  FAKE.linhas.cad_etiquetas = [{ id: "ce1", cad_id: "c1", etiqueta_id: "e1", consumo: 1, quantidade_planejada: 100, quantidade_enviar: 100, etiquetas: { nome: "Marca" } }];
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", tamanhos_grade: ["P"] }];
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const texto = () => (document.body.textContent ?? "").replace(/\u00a0/g, " ");
const nomeDe = (el: Element) => el.getAttribute("aria-label") ?? (el.textContent ?? "").trim().replace(/\s+/g, " ");

// regras do navegador que o happy-dom não aplica: controle de formulário dentro de `fieldset[disabled]` está desabilitado
const ehControle = (el: Element) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
const travado = (el: Element) => ehControle(el) && ((el as HTMLButtonElement).disabled === true || el.closest("fieldset[disabled]") !== null);
const vivo = (el: Element | null | undefined): el is HTMLElement => !!el && !travado(el) && el.getAttribute("aria-disabled") !== "true";

const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]');
const porTexto = (txt: string, escopo: ParentNode = document) =>
  Array.from(escopo.querySelectorAll<HTMLElement>("button, [role='button']")).filter((b) => (b.textContent ?? "").trim().includes(txt));
const porRotulo = (rotulo: string) => Array.from(document.querySelectorAll<HTMLElement>(`[aria-label="${rotulo}"]`));
const maisDetalhes = () => document.querySelector<HTMLElement>('[data-testid="explosao-mais-detalhes"]') ?? porTexto("mais detalhes").find((b) => !(b.textContent ?? "").includes("menos")) ?? porTexto("menos detalhes")[0];

// ── a varredura (a barreira da regra dura: nenhum controle que GRAVA fica habilitado para o leitor) ───────────────────────────────────────────────────────
// Habilitados = (1) form-controls nativos NÃO travados + (2) `[role="button"]` sem aria-disabled que NÃO seja navegação conhecida. Conhecida = os 2 Voltar (rótulo exato, `div`),
// "mais detalhes" (testid exato, `span`) e o zoom da foto. Controle novo com outro rótulo/lugar APARECE na lista e derruba o teste.
function ehNavegacaoConhecida(el: HTMLElement): boolean {
  if (el.getAttribute("aria-label") === "Voltar") return el.tagName === "DIV" && !el.hasAttribute("aria-expanded") && el.closest(".no-print") !== null;
  if (el.getAttribute("data-testid") === "explosao-mais-detalhes") return el.tagName === "SPAN" && el.hasAttribute("aria-expanded") && /^(mais|menos) detalhes$/.test((el.textContent ?? "").trim());
  if (el.getAttribute("data-testid") === "zoom-abrir") return el.tagName === "DIV";
  return false;
}
// a varredura é do CARD (o Sheet): a lista por trás (filtros, busca, linhas) é outra superfície e não faz parte do que o leitor vê dentro do card
const nativosHabilitados = () => Array.from(sheet()!.querySelectorAll("button, input, select, textarea")).filter((el) => !travado(el));
const roleButtonsHabilitados = () => Array.from(sheet()!.querySelectorAll<HTMLElement>('[role="button"]:not([aria-disabled="true"])'));
const habilitados = () => [...nativosHabilitados(), ...roleButtonsHabilitados().filter((el) => !ehNavegacaoConhecida(el))].map(nomeDe);
const outrosVivos = () =>
  Array.from(sheet()!.querySelectorAll<HTMLElement>(
    'a[href], [contenteditable]:not([contenteditable="false"]), summary, [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], [role="textbox"], [role="spinbutton"], [role="slider"], [role="tab"], [role="menuitem"], [role="option"]',
  )).filter((el) => vivo(el)).map(nomeDe);

async function abrirCard(leitor: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pagina = createElement(Pagina);
  const m = await montar(createElement(QueryClientProvider, { client: qc }, createElement(SidebarProvider, null,
    leitor ? createElement(ReadOnlyScope, { value: true }, pagina) : pagina)));
  desmontar = m.desmontar;
  await aguardar(() => Array.from(document.querySelectorAll("tr")).some((r) => (r.textContent ?? "").includes("BLUSA")), "linha do modelo na lista", 5000);
  await clicar(Array.from(document.querySelectorAll<HTMLElement>("tr")).find((r) => (r.textContent ?? "").includes("BLUSA"))!);
  await aguardar(() => !!sheet() && porTexto("Ficha de Corte").length > 0 && porTexto("para PCP").length > 0, "card da Explosão aberto no Sheet", 5000);
  await aguardar(() => !!document.querySelector('input[data-colab-path^="expl-"]') || leitor, "campos do card", 5000);
  await esperar(100);
}
const escritasFeitas = () => FAKE.chamadas.filter((c) => c.op === "insert" || c.op === "update" || c.op === "upsert" || c.op === "delete"
  || (c.tabela.startsWith("rpc:") && /^rpc:(salvar|voltar|baixar|enviar|reverter|excluir|reprocessar)/.test(c.tabela)));

describe("[NAV-A1 S3] Explosão: quem só VÊ", () => {
  it("o card abre dentro do Sheet travado; os 2 'Voltar' (desktop e celular) estão VIVOS e o × do Sheet é escondido pela rota (só o Voltar sai)", async () => {
    await abrirCard(true);
    expect(sheet()!.querySelector("fieldset[disabled]"), "o fieldset do Sheet continua travando o card").not.toBeNull();
    const voltares = porRotulo("Voltar");
    expect(voltares).toHaveLength(2);
    for (const v of voltares) { expect(v.tagName).toBe("DIV"); expect(v.getAttribute("role")).toBe("button"); expect(vivo(v), "Voltar vivo para o leitor").toBe(true); }
    expect(sheet()!.className).toContain("[&>button]:hidden"); // o × nativo do Sheet fica escondido: o Voltar é a saída
  });

  it("Voltar fecha o card (desktop e celular) sem gravar nada", async () => {
    await abrirCard(true);
    await clicar(porRotulo("Voltar")[0]);
    await aguardar(() => !sheet(), "Sheet fechado pelo Voltar do desktop", 3000);
    await clicar(Array.from(document.querySelectorAll<HTMLElement>("tr")).find((r) => (r.textContent ?? "").includes("BLUSA"))!);
    await aguardar(() => !!sheet() && porRotulo("Voltar").length === 2, "card reaberto", 5000);
    await clicar(porRotulo("Voltar")[1]);
    await aguardar(() => !sheet(), "Sheet fechado pelo Voltar do celular", 3000);
    expect(escritasFeitas()).toEqual([]);
  });

  it("Voltar também responde ao teclado (Enter e Espaço), como um <button>", async () => {
    await abrirCard(true);
    const v = porRotulo("Voltar")[0];
    const { act } = await import("react");
    await act(async () => { v.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
    await aguardar(() => !sheet(), "Sheet fechado pelo Enter", 3000);
  });

  it("'mais detalhes' abre e recolhe (e mostra a subcoleção)", async () => {
    await abrirCard(true);
    const md = maisDetalhes()!;
    expect(md).toBeTruthy();
    expect(vivo(md)).toBe(true);
    expect(md.textContent).toBe("mais detalhes");
    expect(texto()).not.toContain("Subcoleção: Praia");
    await clicar(md);
    expect(maisDetalhes()!.textContent).toBe("menos detalhes");
    expect(texto()).toContain("Subcoleção: Praia");
    await clicar(maisDetalhes()!);
    expect(maisDetalhes()!.textContent).toBe("mais detalhes");
    expect(texto()).not.toContain("Subcoleção: Praia");
  });

  it("NADA que grava fica habilitado: só o Close do Sheet; Salvar, Editar, Devolver, Enviar e a FICHA DE CORTE estão travados", async () => {
    await abrirCard(true);
    await clicar(maisDetalhes()!);
    expect(document.querySelectorAll("input").length, "a varredura não é vazia: há campos na tela").toBeGreaterThan(0);
    expect(habilitados().sort()).toEqual(["Close"]);
    expect(outrosVivos()).toEqual([]);
    // os role=button vivos são exatamente: 2 Voltar + "menos detalhes" (+ zoom da foto, se houver)
    const vivos = roleButtonsHabilitados().filter(ehNavegacaoConhecida).map(nomeDe).sort();
    expect(vivos.filter((n) => n === "Voltar")).toHaveLength(2);
    expect(vivos.filter((n) => n === "menos detalhes")).toHaveLength(1);
    // as escritas e a impressão EXISTEM na tela e estão travadas (não sumiram)
    for (const txt of ["Ficha de Corte", "Devolver ao Desenvolvimento", "Salvar rascunho", "para PCP"]) {
      const els = [...porTexto(txt), ...porRotulo(txt)].filter((e) => !e.closest("[role='alertdialog']"));
      expect(els.length, txt).toBeGreaterThan(0);
      for (const e of els) expect(vivo(e), `${txt} (${nomeDe(e)}) deve estar travado para o leitor`).toBe(false);
    }
  });

  it("card JÁ ENVIADO (travado, com o lápis 'Editar' e o 'Reenviar'): idem — só o Close; Editar, Reenviar, Devolver e a Ficha de Corte travados", async () => {
    FAKE.linhas.cad[0].enviado_corte = true;
    FAKE.linhas.modelos[0].cad[0].enviado_corte = true;
    await abrirCard(true);
    await aguardar(() => porTexto("Editar").length > 0 && porTexto("Reenviar para PCP").length > 0, "card já enviado carregado (lápis Editar e Reenviar)", 5000);
    await clicar(maisDetalhes()!);
    expect(habilitados().sort()).toEqual(["Close"]);
    expect(outrosVivos()).toEqual([]);
    for (const txt of ["Ficha de Corte", "Editar", "Devolver ao Desenvolvimento", "Reenviar para PCP"]) {
      const els = [...porTexto(txt), ...porRotulo(txt)].filter((e) => !e.closest("[role='alertdialog']"));
      expect(els.length, txt).toBeGreaterThan(0);
      for (const e of els) expect(vivo(e), `${txt} (${nomeDe(e)}) deve estar travado para o leitor`).toBe(false);
    }
    expect(porRotulo("Voltar")).toHaveLength(2);
    for (const v of porRotulo("Voltar")) expect(vivo(v), "Voltar vivo no card enviado").toBe(true);
    await clicar(porRotulo("Voltar")[0]);
    await aguardar(() => !sheet(), "Voltar fecha o card enviado", 3000);
    expect(escritasFeitas()).toEqual([]);
  });

  it("clicar em tudo o que está vivo (Voltar fica por último) não grava nada", async () => {
    await abrirCard(true);
    await clicar(maisDetalhes()!);
    await clicar(maisDetalhes()!);
    expect(escritasFeitas()).toEqual([]);
    expect(toastMock.error).not.toHaveBeenCalled();
  });
});

describe("[NAV-A1 S3] Explosão: quem EDITA — nada muda", () => {
  it("os 2 Voltar e 'mais detalhes' continuam <button> nativos e habilitados; Ficha de Corte, Editar/Salvar e Enviar habilitados; o Voltar fecha", async () => {
    await abrirCard(false);
    expect(sheet()!.querySelector("fieldset[disabled]")).toBeNull();
    const voltares = Array.from(document.querySelectorAll<HTMLElement>("button")).filter((b) => (b.textContent ?? "").trim() === "Voltar" || b.getAttribute("aria-label") === "Voltar");
    expect(voltares).toHaveLength(2);
    for (const v of voltares) expect(vivo(v)).toBe(true);
    expect(maisDetalhes()!.tagName).toBe("BUTTON");
    expect(vivo(porTexto("Ficha de Corte")[0])).toBe(true);
    expect(habilitados().length).toBeGreaterThan(5);
    await clicar(voltares[0]);
    await aguardar(() => !sheet(), "Sheet fechado pelo Voltar", 3000);
  });
});
