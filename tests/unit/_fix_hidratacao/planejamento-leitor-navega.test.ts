// @vitest-environment happy-dom
// C-056 / C-057 (Deploy A, 2ª rodada do debugger) — quem só VÊ o Planejamento abre o card no Sheet e NAVEGA, e continua sem gravar nada.
// Monta o `PlanejamentoDetail` REAL (mesmo harness do `ncm-sheet-travado`: Supabase falso em memória) com 3 perfis:
//   · LEITOR (nenhuma permissão de editar): abre/fecha as 15 seções (inclusive "9. Grade" com o "Confirmado por … · sobram 2"), usa Voltar, o ⋯
//     (Histórico, Ficha Técnica) e o "Tentar de novo" da distribuição — e NENHUM campo/Salvar/ação de escrita fica habilitado;
//   · EDITOR: tudo como antes (campos e Salvar habilitados, ⋯ com Duplicar);
//   · SÓ PEÇA TESTE: as seções abrem mesmo com os grupos A/B travados e com `pointer-events-none` (cabeçalho com `pointer-events-auto`).
// O happy-dom NÃO propaga `fieldset[disabled]` para `.disabled` nem respeita `pointer-events`: os helpers abaixo aplicam as regras do navegador
// (controle de formulário dentro de `fieldset[disabled]` não recebe clique; `pointer-events-none` herdado bloqueia o mouse), senão o teste não enxerga o defeito.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));
// Perfil MUTÁVEL lido pelo mock do `useAuth` (o `vi.mock` é içado: o perfil de cada teste entra por aqui, antes de montar).
const PERFIL = vi.hoisted(() => ({ editar: new Set<string>() }));

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("./fake-supabase")).FAKE.supabase }));
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: false, isSuperAdmin: false, isTenantAdmin: false, permissions: [],
    canView: () => true, canEdit: (p: string) => PERFIL.editar.has(p), loading: false, signOut: async () => {},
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

import { act, createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { montar, aguardar, esperar, clicar } from "./dom-helpers";
import { PlanejamentoDetail } from "@/components/planejamento/PlanejamentoDetail";
import { SidebarProvider } from "@/components/ui/sidebar";

const PLANEJAMENTO = "criacao_planejamento";
const DESENVOLVIMENTO = "criacao_desenvolvimento";
const PECA_TESTE = "criacao_planejamento:peca_teste";

const TAMANHOS = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
const PROP = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const GRADE_74 = { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 }; // a conta nova de 74 (§13.1): sobram 2
const QUANDO = "2026-12-17T15:00:00.000Z";

const linhaModelo = () => ({
  id: "m1", tenant_id: "t1", nome: "VESTIDO TESTE", ref: "", origem: "interno", status_planejamento: "planejado", versao: 1,
  titulo_pagina: null, ncm: "6104.4300", peso_kg: null, rev: 5, ordem_criacao_enviada: false, enviado_cad: false, lancado: false,
  tamanho_tipo: "letra", tecidos_planejados: [], fotos_modelo: [], fotos_referencia: [], proporcoes: PROP,
});

/** O card com o Tecido 1 (cor Azul), a grade 74 (8/16/24/24) e a sobra CONFIRMADA por "Ana Lima" — o que o leitor tem de conseguir ler na seção "9. Grade". */
function semearCardComSobraConfirmada() {
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", status_kanban: ["Em Modelagem", "Aprovado"], tamanhos_grade: TAMANHOS }];
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1", nome: "Leitor QA" }, { id: "11111111-1111-4111-8111-111111111111", tenant_id: "t1", nome: "Ana Lima" }];
  FAKE.linhas.artigos = [{ id: "a1", nome: "VISCOSE LISA", preco: 10, unidade_medida: "metro", categoria_tecido_id: null, largura_estimada: 1.5 }];
  FAKE.linhas.variantes_tecido = [{ id: "v1", artigo_id: "a1", nome_variante: "Azul", codigo_variante: "AZ", cor: { nome: "Azul", sigla_sku: "AZ" }, apelido: null }];
  FAKE.linhas.modelo_tecidos = [{ id: "mt1", modelo_id: "m1", artigo_id: "a1", numero: 1, tipo: "tecido", consumo: 1.2, loss_percent: 0, custo_previsto: 12 }];
  FAKE.linhas.modelo_tecido_variantes = [{
    modelo_tecido_id: "mt1", variante_tecido_id: "v1", ordem: 1, multiplicador: 1, complementa_variante_ids: [], variantes_tecido: { artigo_id: "a1" },
  }];
  FAKE.linhas.modelo_grades = [{
    modelo_id: "m1", variante_numero: 1, grades: GRADE_74, grade_total: 74,
    sobra_confirmada_por: "11111111-1111-4111-8111-111111111111", sobra_confirmada_em: QUANDO, grade_total_por: "11111111-1111-4111-8111-111111111111", grade_total_em: QUANDO,
  }];
}

// ── regras do navegador que o happy-dom não aplica ─────────────────────────────────────────────────────────────────
const ehControle = (el: Element) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
/** Controle de formulário desabilitado: pelo próprio `disabled` OU por um `fieldset[disabled]` ancestral (regra do HTML; aqui não há `<legend>`). */
const travado = (el: Element) => ehControle(el) && ((el as HTMLButtonElement).disabled === true || el.closest("fieldset[disabled]") !== null);
/** `pointer-events` é herdado: vale a declaração do ancestral-ou-próprio MAIS PRÓXIMO (`none` bloqueia o mouse; `auto` o devolve). */
function ponteiroBloqueado(el: Element): boolean {
  for (let e: Element | null = el; e; e = e.parentElement) {
    if (e.classList.contains("pointer-events-auto")) return false;
    if (e.classList.contains("pointer-events-none")) return true;
  }
  return false;
}
/** O que o navegador faz com um clique de MOUSE: controle travado ou bloqueado por `pointer-events-none` não recebe o clique. */
async function clicarComoMouse(el: Element) {
  if (travado(el) || ponteiroBloqueado(el)) return;
  await clicar(el as HTMLElement);
}
/** Tecla no elemento focado: controle travado não recebe teclado (o `pointer-events` não afeta o teclado). */
async function teclar(el: Element, key: string) {
  if (travado(el)) return;
  await act(async () => { el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
}

// ── consultas na tela ─────────────────────────────────────────────────────────────────────────────────────────────
const campo = (path: string) => document.querySelector<HTMLInputElement>(`[data-colab-path="${path}"]`);
/** O cabeçalho clicável (o acordeão) da seção `id`. */
const cabecalho = (id: string) => document.querySelector<HTMLElement>(`[data-secao="${id}"] [aria-expanded]`);
const secoes = () => Array.from(document.querySelectorAll<HTMLElement>("[data-secao]")).map((s) => s.getAttribute("data-secao") as string);
const porRotulo = (rotulo: string) => document.querySelector<HTMLElement>(`[aria-label="${rotulo}"]`);
const itemDoMenu = (texto: string) => Array.from(document.querySelectorAll<HTMLElement>("[data-radix-popper-content-wrapper] button")).find((b) => (b.textContent ?? "").trim() === texto) ?? null;
const nomeDe = (el: Element) => el.getAttribute("aria-label") ?? (el.textContent ?? "").trim();
/** Os controles de formulário HABILITADOS na tela agora (não travados nem por `disabled`, nem por `fieldset[disabled]`). */
const habilitados = () => Array.from(document.querySelectorAll("button, input, select, textarea")).filter((el) => !travado(el)).map(nomeDe);

let desmontar: (() => Promise<void>) | null = null;
let fechou = 0;
async function abrirSheet() {
  // retry 0: a distribuição do plano (`retry: 1` na própria query) falha e re-tenta sem esperar 1 s.
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  const m = await montar(createElement(QueryClientProvider, { client: qc },
    createElement(SidebarProvider, null,
      createElement(PlanejamentoDetail, { modeloId: "m1", onClose: () => { fechou += 1; }, onSaved: () => {} }))));
  desmontar = m.desmontar;
  await aguardar(() => campo("ncm")?.value === "6104.4300", "seed do card");
  await aguardar(() => !!cabecalho("grade"), "seção 9. Grade na tela");
  await esperar(50);
}

beforeEach(() => {
  FAKE.reset();
  PERFIL.editar.clear();
  fechou = 0;
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.tenants = [{ id: "t1", nome: "Loja Teste" }];
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", status_kanban: ["Em Modelagem", "Aprovado"] }];
  FAKE.linhas.modelos = [linhaModelo()];
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const ESCRITAS = ["insert", "update", "upsert", "delete"];
const escritasFeitas = () => FAKE.chamadas.filter((c) => ESCRITAS.includes(c.op) || /^rpc:(salvar|gravar|enviar|duplicar|excluir|cancelar|mover|criar)/.test(c.tabela));

describe("LEITOR (nenhuma permissão de editar): navega no Sheet e não grava nada", () => {
  beforeEach(() => { semearCardComSobraConfirmada(); });

  it("a seção '9. Grade' abre e mostra 'Confirmado por Ana Lima em 17/12/2026 · sobram 2'; fecha de novo", async () => {
    await abrirSheet();
    expect(cabecalho("grade")!.getAttribute("aria-expanded")).toBe("false");
    expect(document.body.textContent).not.toContain("Confirmado por");
    await clicarComoMouse(cabecalho("grade")!);
    expect(cabecalho("grade")!.getAttribute("aria-expanded")).toBe("true");
    await aguardar(() => (document.body.textContent ?? "").includes("Confirmado por Ana Lima em 17/12/2026 · sobram 2"), "Confirmado por … · sobram 2");
    await clicarComoMouse(cabecalho("grade")!);
    expect(cabecalho("grade")!.getAttribute("aria-expanded")).toBe("false");
    expect(document.body.textContent).not.toContain("Confirmado por");
  });

  it("as 15 seções abrem e fecham (mouse), e Enter/Espaço também", async () => {
    await abrirSheet();
    const ids = secoes();
    expect(ids).toHaveLength(15);
    for (const id of ids) {
      const antes = cabecalho(id)!.getAttribute("aria-expanded");
      await clicarComoMouse(cabecalho(id)!);
      expect(cabecalho(id)!.getAttribute("aria-expanded"), `${id}: clique`).toBe(antes === "true" ? "false" : "true");
      await clicarComoMouse(cabecalho(id)!);
      expect(cabecalho(id)!.getAttribute("aria-expanded"), `${id}: clique de volta`).toBe(antes);
    }
    await teclar(cabecalho("cad")!, "Enter");
    expect(cabecalho("cad")!.getAttribute("aria-expanded")).toBe("true");
    await teclar(cabecalho("cad")!, " ");
    expect(cabecalho("cad")!.getAttribute("aria-expanded")).toBe("false");
  });

  it("Voltar está habilitado e fecha o Sheet (no celular o × some: é o único jeito de sair)", async () => {
    await abrirSheet();
    const voltar = porRotulo("Voltar")!;
    expect(travado(voltar), "Voltar travado").toBe(false);
    await clicarComoMouse(voltar);
    expect(fechou).toBe(1);
  });

  it("o ⋯ abre com Histórico e Ficha Técnica habilitados — e SEM Duplicar, Importar dados nem Cancelar Ordem; o Histórico abre o Sheet do histórico", async () => {
    await abrirSheet();
    const mais = porRotulo("Mais ações")!;
    expect(travado(mais), "⋯ travado").toBe(false);
    expect(ponteiroBloqueado(mais), "⋯ sob pointer-events-none").toBe(false);
    await clicarComoMouse(mais);
    await aguardar(() => itemDoMenu("Histórico") !== null, "item Histórico do menu ⋯");
    expect(itemDoMenu("Ficha Técnica")).not.toBeNull();
    expect(travado(itemDoMenu("Histórico")!)).toBe(false);
    expect(travado(itemDoMenu("Ficha Técnica")!)).toBe(false);
    for (const escrita of ["Duplicar", "Importar dados", "Cancelar Ordem de Criação"]) expect(itemDoMenu(escrita), escrita).toBeNull();
    await clicarComoMouse(itemDoMenu("Histórico")!);
    await aguardar(() => (document.body.textContent ?? "").includes("Histórico do produto"), "Sheet do Histórico do produto");
  });

  it("nada de escrita habilitado: com TODAS as seções abertas, os únicos controles habilitados são Close, Voltar e Mais ações; Salvar fica desabilitado", async () => {
    await abrirSheet();
    for (const id of secoes()) if (cabecalho(id)!.getAttribute("aria-expanded") === "false") await clicarComoMouse(cabecalho(id)!);
    await esperar(100);
    expect(habilitados().sort()).toEqual(["Close", "Mais ações", "Voltar"]);
    expect(travado(porRotulo("Salvar")!)).toBe(true);
    // digitar num campo travado não muda nada (o navegador não entrega o evento a um input dentro de fieldset[disabled])
    expect(travado(campo("ncm")!)).toBe(true);
    expect(escritasFeitas()).toEqual([]);
  });

  it("C-057: 'Tentar de novo' da distribuição por loja fica habilitado, dispara a releitura e o aviso some quando a leitura volta", async () => {
    FAKE.falhar("plan_tecido_slots", 1000); // a leitura do plano falha (e a releitura automática também)
    await abrirSheet();
    await aguardar(() => !!document.querySelector('[data-testid="aviso-distribuicao-erro"]'), "aviso de erro da distribuição");
    const tentar = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[data-testid="aviso-distribuicao-erro"] button')).find((b) => /Tentar de novo|Tentando/.test(b.textContent ?? ""))!;
    expect(tentar().textContent).toBe("Tentar de novo");
    expect(travado(tentar()), "Tentar de novo travado").toBe(false);
    const leituras = () => FAKE.chamadas.filter((c) => c.tabela === "plan_tecido_slots" && c.op === "select").length;
    const antes = leituras();
    await clicarComoMouse(tentar());
    await aguardar(() => leituras() > antes, "nova leitura de plan_tecido_slots após o clique");
    FAKE.falhar("plan_tecido_slots", 0); // a rede volta
    await aguardar(() => !!document.querySelector('[data-testid="aviso-distribuicao-erro"]') && !travado(tentar()) && tentar().textContent === "Tentar de novo", "botão de volta");
    await clicarComoMouse(tentar());
    await aguardar(() => !document.querySelector('[data-testid="aviso-distribuicao-erro"]'), "aviso some com a leitura de volta");
    expect(escritasFeitas()).toEqual([]);
  });

  it("C-057 (carga do card): se o card não carrega, o 'Tentar de novo' do placeholder também funciona para o leitor", async () => {
    FAKE.falhar("modelos", 1000);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    const m = await montar(createElement(QueryClientProvider, { client: qc },
      createElement(SidebarProvider, null, createElement(PlanejamentoDetail, { modeloId: "m1", onClose: () => {}, onSaved: () => {} }))));
    desmontar = m.desmontar;
    const botao = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => (b.textContent ?? "").trim() === "Tentar de novo");
    await aguardar(() => !!botao(), "placeholder 'Não foi possível carregar o card.'");
    expect(travado(botao()!), "Tentar de novo travado").toBe(false);
    const leituras = () => FAKE.chamadas.filter((c) => c.tabela === "modelos" && c.op === "select").length;
    const antes = leituras();
    await clicarComoMouse(botao()!);
    await aguardar(() => leituras() > antes, "nova leitura de modelos após o clique");
  });
});

describe("EDITOR (planejamento + desenvolvimento): tudo como antes", () => {
  beforeEach(() => { semearCardComSobraConfirmada(); PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(PECA_TESTE); });

  it("campos e Salvar habilitados; seção 9 abre com o 'Confirmado por'; ⋯ traz Duplicar; Voltar fecha", async () => {
    await abrirSheet();
    expect(travado(campo("titulo_pagina")!)).toBe(false);
    expect(travado(campo("ncm")!)).toBe(false);
    await aguardar(() => !travado(porRotulo("Salvar")!), "Salvar habilitado após o seed");
    await clicarComoMouse(cabecalho("grade")!);
    await aguardar(() => (document.body.textContent ?? "").includes("Confirmado por Ana Lima em 17/12/2026 · sobram 2"), "Confirmado por");
    await clicarComoMouse(porRotulo("Mais ações")!);
    await aguardar(() => itemDoMenu("Histórico") !== null, "menu ⋯");
    expect(itemDoMenu("Duplicar")).not.toBeNull();
    expect(itemDoMenu("Ficha Técnica")).not.toBeNull();
    await clicarComoMouse(itemDoMenu("Histórico")!);
    await aguardar(() => (document.body.textContent ?? "").includes("Histórico do produto"), "Histórico");
    await clicarComoMouse(porRotulo("Voltar")!);
    expect(fechou).toBe(1);
  });
});

describe("SÓ PEÇA TESTE (não edita nem o Planejamento nem o Desenvolvimento): as seções abrem, o resto continua travado", () => {
  beforeEach(() => { semearCardComSobraConfirmada(); PERFIL.editar.add(PECA_TESTE); });

  it("os grupos A/B ficam `disabled` + `pointer-events-none`, mas o cabeçalho de cada seção abre e fecha com o mouse (e o ⋯ e o Voltar também)", async () => {
    await abrirSheet();
    // o travamento do corpo é o de sempre
    expect(document.querySelector('[data-testid="sheet-grupo-antes-peca-teste"]')!.className).toContain("pointer-events-none");
    expect(travado(campo("ncm")!)).toBe(true);
    for (const id of secoes()) {
      const antes = cabecalho(id)!.getAttribute("aria-expanded");
      await clicarComoMouse(cabecalho(id)!);
      expect(cabecalho(id)!.getAttribute("aria-expanded"), `${id}: clique`).toBe(antes === "true" ? "false" : "true");
    }
    await aguardar(() => (document.body.textContent ?? "").includes("Confirmado por Ana Lima em 17/12/2026 · sobram 2") || cabecalho("grade")!.getAttribute("aria-expanded") === "false", "grade");
    const mais = porRotulo("Mais ações")!;
    expect(travado(mais) || ponteiroBloqueado(mais), "⋯ travado/bloqueado").toBe(false);
    await clicarComoMouse(mais);
    await aguardar(() => itemDoMenu("Histórico") !== null, "menu ⋯");
    expect(itemDoMenu("Duplicar")).toBeNull();
    expect(travado(porRotulo("Voltar")!) || ponteiroBloqueado(porRotulo("Voltar")!)).toBe(false);
  });

  it("nada de escrita das seções A/B habilitado: só Close, Voltar e Mais ações (o Salvar da Peça Teste só liga com a seção suja)", async () => {
    await abrirSheet();
    for (const id of secoes()) if (cabecalho(id)!.getAttribute("aria-expanded") === "false") await clicarComoMouse(cabecalho(id)!);
    await esperar(100);
    expect(habilitados().filter((n) => n !== "Salvar").sort()).toEqual(["Close", "Mais ações", "Voltar"]);
    expect(escritasFeitas()).toEqual([]);
  });
});
