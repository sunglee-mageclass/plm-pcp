// @vitest-environment happy-dom
// "Distribuir por loja" nos cards de Produto Acabado (T3) e Importado (T4): o gatilho é gated pelo módulo
// `distribuicao`; fica desabilitado (com title) sem cores ou sem proporção de grade (Σ=0); o card no Planejamento
// (`modelo_id`) NÃO é requisito — a grade é derivável de proporção × qtd (fix distribuir-sem-card); clicar abre o `DistribuirPorLojaDialog`; o Salvar grava a distribuição por variante no rascunho.
// Render de verdade (react-dom/client + happy-dom) dos dois cards, com `useTenantModules`/`useDistribuicaoComprado`
// mockados para controlar o gate e o estado da grade (o hook real toca a rede). Mesmo harness do
// produto-card-preco-cruzamentos.test.ts.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// Sem rede: qualquer cadeia do supabase resolve `{data:[],error:null}` (nunca toca a produção).
function stubSupabase() {
  const resultado = { data: [], error: null };
  const cadeia: any = new Proxy(function () {}, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => unknown) => Promise.resolve(resultado).then(res) : cadeia),
    apply: () => cadeia,
  });
  return { supabase: { from: () => cadeia, rpc: () => cadeia, auth: { getSession: async () => ({ data: { session: null } }) }, channel: () => cadeia, removeChannel: () => {} } };
}

const PERM_TUDO = { canView: () => true, canEdit: () => true };

/** Estado "grade preenchida, pronta, não enviada" do `useDistribuicaoComprado`. */
const DIST_OK = {
  pronto: true, erro: false, tamanhosGrade: ["P", "M", "G"], gradeVazia: false,
  enviadoExplosao: false, pcCardPorOrdem: { 1: 10 },
};

/** Estado do hook SEM card (modelo_id null): pronto, sem tamanhos/grade do card (o card deriva da proporção). */
const DIST_SEM_CARD = {
  pronto: true, erro: false, tamanhosGrade: [] as string[], gradeVazia: true, enviadoExplosao: false, pcCardPorOrdem: {},
};
const TAM_NUM = ["34", "36", "38", "40", "42", "44"];
const PROP_NUM = { "34": 1, "36": 2, "38": 3, "40": 3, "42": 2, "44": 1 };
const VARS3 = [1, 2, 3].map((o) => ({ ordem: o, cor_id: "c-azul", cor_apelido_id: null, peso: 1, qtd: 100, _touched: false }));

function montar(el: ReturnType<typeof createElement>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => { root.render(el); });
  return { container, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}

/** O gatilho "Distribuir por loja" (span role=button) — null quando o módulo está desligado. */
const gatilhoDist = (c: HTMLElement): HTMLElement | null =>
  ([...c.querySelectorAll('[role="button"]')].find((e) => e.textContent?.includes("Distribuir por loja")) as HTMLElement | undefined) ?? null;
/** O dialog aberto tem um cabeçalho "Distribuir por loja" (DialogTitle) além do gatilho. */
const dialogAberto = (): boolean =>
  [...document.querySelectorAll("h2, [role='dialog']")].some((e) => /Distribuir por loja/i.test(e.textContent ?? ""))
  || !!document.querySelector('[data-testid="dist-tabela"], [role="dialog"]');

/** `fonte` recebida pelo dialog (capturada quando o teste pede o dialog mockado). */
let fonteCapturada: any = null;

function mocksComuns(distEstado: Record<string, unknown>, modulosLigados: boolean, capturarDialog = false) {
  vi.resetModules();
  fonteCapturada = null;
  if (capturarDialog) {
    vi.doMock("@/components/plan-tecido/DistribuirPorLojaDialog", () => ({
      DistribuirPorLojaDialog: ({ fonte }: { fonte: unknown }) => { fonteCapturada = fonte; return createElement("div", { "data-testid": "dist-tabela" }); },
    }));
  }
  vi.doMock("@/integrations/supabase/client", stubSupabase);
  vi.doMock("@tanstack/react-router", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@tanstack/react-router")>();
    return { ...actual, useNavigate: () => () => {} };
  });
  vi.doMock("@/hooks/useAuth", () => ({ useAuth: () => ({ ...PERM_TUDO, user: { id: "u1" }, session: null, loading: false }) }));
  vi.doMock("@/hooks/useSignedUrl", () => ({ useSignedUrl: () => null }));
  vi.doMock("@/hooks/useMaoObraModelo", () => ({
    useMaoObraModelo: () => ({ linhas: [], catsServico: [], setLinhas: () => {}, aprovar: { mutate: () => {}, isPending: false }, linhasPersistidas: [], dirty: false, total: 0, salvar: { mutate: () => {}, isPending: false } }),
  }));
  vi.doMock("@/hooks/useIntegracaoEstado", () => ({ useIntegracaoEstado: () => null }));
  vi.doMock("@/hooks/useTenantModules", () => ({ useTenantModules: () => ({ isModuleEnabled: (k: string) => k === "distribuicao" ? modulosLigados : false, isFetched: true, pronto: true }) }));
  vi.doMock("@/components/shared/useDistribuicaoComprado", () => ({ useDistribuicaoComprado: () => distEstado }));
}

// ─────────────────────────────────────────────────────────────────────────────────────────
// Produto Acabado (T3)
// ─────────────────────────────────────────────────────────────────────────────────────────
function produtoBase(over: Record<string, unknown> = {}) {
  return {
    id: "p1", rev: 1, nome: "Blusa", ref: "REF1", grupo_id: "g1", categoria_id: "c1",
    subcategoria1_id: null, subcategoria2_id: null, categoria_tecido_id: null, material_aviamento_id: null,
    colecao_id: "col1", subcolecao: null, semana: null, empresa_id: null, representante_id: null,
    ref_fornecedor: "", composicao: "", grade_proporcao: { P: 1, M: 1, G: 1 }, qtd_total: 10,
    valor_unitario: 40, desconto_pct: 0, insumos_total: 0, markup_atacado: null, markup_varejo: null,
    preco_atacado_fixo: null, preco_varejo_fixo: null, foto_url: null, modelo_id: "m1", mix_id: null,
    tamanho_tipo: "letra", tamanho_tipo_base: "letra", linhaId: "l1", linhaIdBase: "l1",
    statusProduto: null, statusProdutoBase: null, modeloSkusCount: 0,
    variantes: [{ ordem: 1, cor_id: "c-azul", cor_apelido_id: null, peso: 1, qtd: 10 }],
    modeloPrecoVenda: null, modeloPrecoAtacado: null, modeloLinhaId: "l1", modeloThumbFontes: [null, null, null], oc: null,
    ...over,
  };
}

async function montarPA(opts: { modulo: boolean; dist?: Record<string, unknown>; produto?: Record<string, unknown>; tamanhos?: string[]; capturar?: boolean; onChange?: (p: unknown) => void }) {
  mocksComuns(opts.dist ?? DIST_OK, opts.modulo, opts.capturar);
  const { ProdutoCard } = await import("@/components/produto-acabado/ProdutoCard");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return montar(createElement(QueryClientProvider, { client: qc },
    createElement(ProdutoCard as any, {
      produto: produtoBase(opts.produto), onChange: opts.onChange ?? (() => {}), open: true, onToggleOpen: () => {},
      grupos: [{ id: "g1", nome: "Camisas" }], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [],
      cores: [{ id: "c-azul", nome: "Azul" }], coresApelido: [], empresas: [], tamanhos: opts.tamanhos ?? ["P", "M", "G"], colecaoNome: null,
      linhasMarkup: {}, onSalvarProduto: async () => {}, onCardCriado: () => {}, onOcVinculada: () => {},
      onExcluido: () => {}, onLimpo: () => {},
    })));
}

describe("ProdutoCard (PA) — gatilho Distribuir por loja (T3)", () => {
  beforeEach(() => vi.resetModules());

  it("módulo DESLIGADO: o gatilho NÃO aparece", async () => {
    const m = await montarPA({ modulo: false });
    expect(gatilhoDist(m.container)).toBeNull();
    m.unmount();
  });

  it("módulo LIGADO + grade preenchida: gatilho habilitado (aria-disabled=false, sem title)", async () => {
    const m = await montarPA({ modulo: true });
    const g = gatilhoDist(m.container);
    expect(g).not.toBeNull();
    expect(g!.getAttribute("aria-disabled")).toBe("false");
    expect(g!.getAttribute("title")).toBeNull();
    m.unmount();
  });

  it("SEM proporção (Σ=0): gatilho desabilitado com o title 'Preencha a proporção de grade'", async () => {
    const m = await montarPA({ modulo: true, dist: DIST_SEM_CARD, produto: { grade_proporcao: {} } });
    const g = gatilhoDist(m.container);
    expect(g!.getAttribute("aria-disabled")).toBe("true");
    expect(g!.getAttribute("title")).toBe("Preencha a proporção de grade");
    m.unmount();
  });

  it("SEM card (modelo_id null) mas COM proporção 1-2-3-3-2-1 e 3 variantes de qtd 100: gatilho HABILITADO e o dialog abre", async () => {
    const m = await montarPA({
      modulo: true, dist: DIST_SEM_CARD, tamanhos: TAM_NUM, capturar: true,
      produto: { modelo_id: null, tamanho_tipo: "numero", tamanho_tipo_base: "numero", grade_proporcao: PROP_NUM, variantes: VARS3 },
    });
    const g = gatilhoDist(m.container)!;
    expect(g.getAttribute("aria-disabled")).toBe("false");
    expect(g.getAttribute("title")).toBeNull();
    await act(async () => { g.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(dialogAberto()).toBe(true);
    // O dialog recebe: tamanhos DERIVADOS da proporção + a proporção + o pcCard = qtd da variante (sem grade do card).
    expect(fonteCapturada.tamanhosGrade).toEqual(TAM_NUM);
    expect(fonteCapturada.proporcoes).toEqual(PROP_NUM);
    expect(fonteCapturada.cores.map((c: { pcCard: number }) => c.pcCard)).toEqual([100, 100, 100]);
    m.unmount();
  });

  it("sem cores (variantes vazias): gatilho desabilitado", async () => {
    const m = await montarPA({ modulo: true, produto: { variantes: [] } });
    const g = gatilhoDist(m.container);
    expect(g!.getAttribute("aria-disabled")).toBe("true");
    expect(g!.getAttribute("title")).toMatch(/Adicione as cores/i);
    m.unmount();
  });

  it("clicar no gatilho habilitado ABRE o dialog", async () => {
    const m = await montarPA({ modulo: true });
    const g = gatilhoDist(m.container)!;
    await act(async () => { g.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(dialogAberto()).toBe(true);
    m.unmount();
  });

  it("clicar no gatilho DESABILITADO (sem proporção) NÃO abre o dialog", async () => {
    const m = await montarPA({ modulo: true, dist: DIST_SEM_CARD, produto: { grade_proporcao: {} } });
    const g = gatilhoDist(m.container)!;
    await act(async () => { g.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(dialogAberto()).toBe(false);
    m.unmount();
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// Produto Importado (T4)
// ─────────────────────────────────────────────────────────────────────────────────────────
async function montarPI(opts: { modulo: boolean; dist?: Record<string, unknown>; over?: Record<string, unknown>; tamanhos?: string[]; capturar?: boolean; onChange?: (p: unknown) => void }) {
  mocksComuns(opts.dist ?? DIST_OK, opts.modulo, opts.capturar);
  const { ProdutoImportadoCard } = await import("@/components/produto-importado/ProdutoImportadoCard");
  const { emptyDraft } = await import("@/components/produto-importado/shared");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const draft = {
    ...emptyDraft("c1", "s1"), id: "p1", rev: 1, nome: "Blusa", modelo_id: "m1", ref: "REF1",
    grade_proporcao: { P: 1, M: 1, G: 1 }, valor_unitario_m1: 10, moeda_compra: "RMB", moeda_intermediaria: "USD",
    cotacao_ref: 5, cotacao_final: 5, linhaId: "l1", linhaIdBase: "l1",
    variantes: [{ ordem: 1, cor_id: "c-azul", cor_apelido_id: null, peso: 1, qtd: 10, _touched: false }],
    ...opts.over,
  };
  const m = montar(createElement(QueryClientProvider, { client: qc },
    createElement(ProdutoImportadoCard as any, {
      draft, onChange: opts.onChange ?? (() => {}), open: true, onToggleOpen: () => {}, grupos: [], categorias: [], subcats1: [], subcats2: [],
      categoriasTecido: [], materiaisAviamento: [], cores: [{ id: "c-azul", nome: "Azul" }], coresApelido: [], empresas: [],
      tamanhos: opts.tamanhos ?? ["P", "M", "G"], onExcluir: () => {},
    })));
  // O gatilho mora na seção "3 · Variantes", fechada por padrão (Accordion controlado = []) — abre antes.
  const gatilhoSecao = [...m.container.querySelectorAll("button[aria-expanded]")].find((b) => b.textContent?.includes("3 · Variantes")) as HTMLElement;
  if (gatilhoSecao) await act(async () => { gatilhoSecao.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
  return m;
}

describe("ProdutoImportadoCard (PI) — gatilho Distribuir por loja (T4)", () => {
  beforeEach(() => vi.resetModules());

  it("módulo DESLIGADO: o gatilho NÃO aparece", async () => {
    const m = await montarPI({ modulo: false });
    expect(gatilhoDist(m.container)).toBeNull();
    m.unmount();
  });

  it("módulo LIGADO + grade preenchida: gatilho habilitado", async () => {
    const m = await montarPI({ modulo: true });
    const g = gatilhoDist(m.container);
    expect(g).not.toBeNull();
    expect(g!.getAttribute("aria-disabled")).toBe("false");
    m.unmount();
  });

  it("SEM proporção (Σ=0): desabilitado com 'Preencha a proporção de grade'", async () => {
    const m = await montarPI({ modulo: true, dist: DIST_SEM_CARD, over: { grade_proporcao: {} } });
    const g = gatilhoDist(m.container)!;
    expect(g.getAttribute("aria-disabled")).toBe("true");
    expect(g.getAttribute("title")).toBe("Preencha a proporção de grade");
    m.unmount();
  });

  it("SEM card (modelo_id null) mas COM proporção 1-2-3-3-2-1 e 3 variantes de qtd 100: HABILITADO e o dialog abre", async () => {
    const m = await montarPI({
      modulo: true, dist: DIST_SEM_CARD, tamanhos: TAM_NUM, capturar: true,
      over: { modelo_id: null, tamanho_tipo: "numero", tamanho_tipo_base: "numero", grade_proporcao: PROP_NUM, variantes: VARS3 },
    });
    const g = gatilhoDist(m.container)!;
    expect(g.getAttribute("aria-disabled")).toBe("false");
    expect(g.getAttribute("title")).toBeNull();
    await act(async () => { g.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(dialogAberto()).toBe(true);
    // O dialog recebe: tamanhos DERIVADOS da proporção + a proporção + o pcCard = qtd da variante (sem grade do card).
    expect(fonteCapturada.tamanhosGrade).toEqual(TAM_NUM);
    expect(fonteCapturada.proporcoes).toEqual(PROP_NUM);
    expect(fonteCapturada.cores.map((c: { pcCard: number }) => c.pcCard)).toEqual([100, 100, 100]);
    m.unmount();
  });

  it("clicar no gatilho habilitado ABRE o dialog", async () => {
    const m = await montarPI({ modulo: true });
    const g = gatilhoDist(m.container)!;
    await act(async () => { g.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(dialogAberto()).toBe(true);
    m.unmount();
  });
});
