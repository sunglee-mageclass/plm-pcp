// @vitest-environment happy-dom
// [Debugger 64º · NAV-A1 S3, irmã] "Tentar de novo" da Explosão (quando a CARGA falha) para quem só VÊ a página (somente leitura).
// O botão só RELÊ (refetch das leituras que falharam — nenhuma gravação). Antes era um <Button> dentro do <fieldset disabled> do Sheet: morto para o leitor, que ficava com o aviso
// "Não foi possível carregar os dados." sem saída (mesmo caso que o C-056 resolveu no Planejamento). Agora, SÓ para quem só VÊ, vira `BotaoLeitura` (div role="button").
// Quem edita: nada muda (continua <button>). A varredura prova que NENHUM controle que grava fica habilitado, nem com a carga falhando.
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

async function abrirCardComFalha(leitor: boolean, falhas = 1) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pagina = createElement(Pagina);
  const m = await montar(createElement(QueryClientProvider, { client: qc }, createElement(SidebarProvider, null,
    leitor ? createElement(ReadOnlyScope, { value: true }, pagina) : pagina)));
  desmontar = m.desmontar;
  await aguardar(() => Array.from(document.querySelectorAll("tr")).some((r) => (r.textContent ?? "").includes("BLUSA")), "linha do modelo na lista", 5000);
  FAKE.falhar("cad_tecidos", falhas); // a 1ª leitura do card falha (rede): o aviso + "Tentar de novo" ocupam o lugar do corpo
  await clicar(Array.from(document.querySelectorAll<HTMLElement>("tr")).find((r) => (r.textContent ?? "").includes("BLUSA"))!);
  await aguardar(() => !!sheet() && !!document.querySelector('[role="alert"]') && porTexto("Tentar de novo").length > 0, "aviso de falha de carga no card", 5000);
  await esperar(50);
}
const tentar = () => porTexto("Tentar de novo", sheet()!)[0] ?? porTexto("Tentando", sheet()!)[0];
const leituras = (tabela: string) => FAKE.chamadas.filter((c) => c.tabela === tabela && c.op === "select").length;
const escritasFeitas = () => FAKE.chamadas.filter((c) => c.op === "insert" || c.op === "update" || c.op === "upsert" || c.op === "delete"
  || (c.tabela.startsWith("rpc:") && /^rpc:(salvar|voltar|baixar|enviar|reverter|excluir|reprocessar)/.test(c.tabela)));
// navegação/leitura conhecida: os 2 Voltar (div, rótulo exato), "mais detalhes" (span, testid exato) e o "Tentar de novo" (div, dentro do aviso `role=alert`). Qualquer outro `role=button` vivo derruba o teste.
const ehLeituraConhecida = (el: HTMLElement) =>
  (el.getAttribute("aria-label") === "Voltar" && el.tagName === "DIV") ||
  (el.getAttribute("data-testid") === "explosao-mais-detalhes" && el.tagName === "SPAN") ||
  (el.tagName === "DIV" && el.closest('[role="alert"]') !== null && /^Tentar de novo$/.test((el.textContent ?? "").trim()));

describe("[NAV-A1 S3] Explosão com a carga falhando: quem só VÊ", () => {
  it("o aviso aparece e 'Tentar de novo' está VIVO (div role=button) dentro do Sheet travado", async () => {
    await abrirCardComFalha(true);
    expect(sheet()!.querySelector("fieldset[disabled]"), "o fieldset do Sheet continua travando o card").not.toBeNull();
    expect(texto()).toContain("Não foi possível carregar os dados.");
    const b = tentar();
    expect(b.tagName).toBe("DIV");
    expect(b.getAttribute("role")).toBe("button");
    expect(vivo(b), "Tentar de novo vivo para o leitor").toBe(true);
  });

  it("clicar relê a leitura que falhou (mais 1 select, nenhuma gravação) e, com a rede de volta, o aviso some e o card aparece", async () => {
    await abrirCardComFalha(true);
    const antes = leituras("cad_tecidos");
    await clicar(tentar());
    await aguardar(() => !document.querySelector('[role="alert"]'), "aviso de falha some depois do reenvio da leitura", 5000);
    expect(leituras("cad_tecidos")).toBeGreaterThan(antes);
    expect(escritasFeitas()).toEqual([]);
    expect(texto()).not.toContain("Não foi possível carregar os dados.");
  });

  it("se a rede continua ruim (2ª falha), o aviso fica e o botão volta a ficar VIVO para tentar outra vez", async () => {
    await abrirCardComFalha(true, 2);
    await clicar(tentar());
    await esperar(150);
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(vivo(tentar())).toBe(true);
    expect(tentar().textContent).toContain("Tentar de novo");
    await clicar(tentar());
    await aguardar(() => !document.querySelector('[role="alert"]'), "3ª leitura funciona", 5000);
    expect(escritasFeitas()).toEqual([]);
  });

  it("NADA que grava fica habilitado com a carga falhando: só o Close do Sheet; role=button vivos = os 2 Voltar + mais detalhes + Tentar de novo; Ficha de Corte travada", async () => {
    await abrirCardComFalha(true);
    expect(sheet()!.querySelectorAll("button, input, select, textarea").length, "a varredura não é vazia").toBeGreaterThan(2);
    expect(nativosHabilitados().map(nomeDe)).toEqual(["Close"]);
    const rb = roleButtonsHabilitados();
    expect(rb.filter((el) => !ehLeituraConhecida(el)).map(nomeDe), "nenhum role=button fora da lista de leitura conhecida").toEqual([]);
    expect(rb.filter((el) => /^Tentar de novo$/.test((el.textContent ?? "").trim()))).toHaveLength(1);
    expect(rb.filter((el) => el.getAttribute("aria-label") === "Voltar")).toHaveLength(2);
    expect(outrosVivos()).toEqual([]);
    const ficha = [...porTexto("Ficha de Corte"), ...porRotulo("Ficha de Corte")];
    expect(ficha.length, "Ficha de Corte existe na tela").toBeGreaterThan(0);
    for (const e of ficha) expect(vivo(e), "Ficha de Corte segue travada").toBe(false);
  });
});

describe("[NAV-A1 S3] Explosão com a carga falhando: quem EDITA — nada muda", () => {
  it("'Tentar de novo' continua <button> nativo e habilitado, e relê", async () => {
    await abrirCardComFalha(false);
    const b = tentar();
    expect(b.tagName).toBe("BUTTON");
    expect(vivo(b)).toBe(true);
    const antes = leituras("cad_tecidos");
    await clicar(b);
    await aguardar(() => !document.querySelector('[role="alert"]'), "aviso some", 5000);
    expect(leituras("cad_tecidos")).toBeGreaterThan(antes);
  });
});
