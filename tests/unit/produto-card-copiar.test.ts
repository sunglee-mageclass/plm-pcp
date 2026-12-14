// @vitest-environment happy-dom
// T8 — Produto Acabado e Produto Importado: NOME e REF do card selecionáveis com o mouse. O cabeçalho do card era um
// <button> (o navegador não inicia seleção de texto ali): agora é `div role="button"` (Enter/Espaço), nome e REF em
// `span.select-text`, clique ignorado com texto selecionado — SEM alça de arraste (PA/PI não têm dnd).
// Também fixa o `id="produto-card-<id>"` do PI no WRAPPER do card no Sheet (mesmo nível do PA; R3 do controlador: nunca 2
// elementos com o mesmo id — o PA tinha o id também na raiz do `ProdutoCard`, removido aqui). Harness: pedido-em-lote-render.test.ts.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// ── mocks de infraestrutura (a lógica sob teste é 100% código de produção) ─────────────────────────────────────────────
const rpcMock = vi.hoisted(() => vi.fn());
const dados = vi.hoisted(() => ({ tabelas: {} as Record<string, any> }));

vi.mock("@/integrations/supabase/client", () => {
  const unico = (t: string) => { const v = dados.tabelas[t]; return Array.isArray(v) ? (v[0] ?? null) : (v ?? null); };
  const builder = (tabela: string) => {
    const b: any = new Proxy({}, {
      get(_, prop: string) {
        if (prop === "then") return (res: any, rej: any) => Promise.resolve({ data: dados.tabelas[tabela] ?? [], error: null }).then(res, rej);
        if (prop === "maybeSingle" || prop === "single") return () => Promise.resolve({ data: unico(tabela), error: null });
        return () => b;
      },
    });
    return b;
  };
  return { supabase: { rpc: rpcMock, from: builder, channel: () => ({ on: () => ({ subscribe: () => ({}) }), subscribe: () => ({}) }), removeChannel: () => {} } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return { ...actual, useNavigate: () => vi.fn() };
});
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ canView: () => true, canEdit: () => true, user: { id: "u1" }, session: null, loading: false }),
}));
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: () => null }));
vi.mock("@/hooks/useMaoObraModelo", () => ({
  useMaoObraModelo: () => ({ linhas: [], catsServico: [], setLinhas: () => {}, aprovar: { mutate: () => {}, isPending: false }, linhasPersistidas: [], dirty: false, total: 0, salvar: { mutate: () => {}, isPending: false } }),
}));
vi.mock("@/hooks/useIntegracaoEstado", () => ({ useIntegracaoEstado: () => null, useIntegracaoEstados: () => ({}) }));
vi.mock("@/hooks/useColabRegistro", () => ({ useColabRegistro: () => ({ presentes: [] }) }));
vi.mock("@/hooks/useAgrupamentoState", () => ({ useAgrupamentoState: () => ({ isOn: () => false, set: () => {} }) }));
vi.mock("@/components/otb/orcamento", () => ({ useOrcamento: () => ({ subcolecao: () => null }) }));
vi.mock("@/components/shared/UnsavedChangesGuard", () => ({
  useUnsavedGuard: () => ({ requestClose: () => {}, requestAction: (fn: () => void) => fn(), confirm: null }),
  UnsavedChangesGuard: () => null,
}));
vi.mock("@/components/shared/ColabBanner", () => ({ ColabBanner: () => null }));
vi.mock("@/components/shared/ColabPresenceOverlay", () => ({ ColabPresenceOverlay: () => null }));
vi.mock("@/components/planejamento/PlanejamentoDetail", () => ({ PlanejamentoDetail: () => null }));
vi.mock("@/components/plan-tecido/EditarMixDialog", () => ({ EditarMixDialog: () => null }));

const { ProdutoCard } = await import("@/components/produto-acabado/ProdutoCard");
const { ProdutoImportadoCard } = await import("@/components/produto-importado/ProdutoImportadoCard");
const { ProdutoAcabadoSheet } = await import("@/components/produto-acabado/ProdutoAcabadoSheet");
const { ProdutoImportadoSheet } = await import("@/components/produto-importado/ProdutoImportadoSheet");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
import type { ProdutoDraft } from "@/components/produto-acabado/shared";
import { emptyDraft, type ProdutoImportadoDraft } from "@/components/produto-importado/shared";
import { ATRASO_CLIQUE_MS } from "@/lib/selecao-texto";

// ── utilitários ─────────────────────────────────────────────────────────────────────────────────────────────────────
let root: Root | null = null;
let host: HTMLElement | null = null;
async function montar(el: ReturnType<typeof createElement>) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
  return host;
}
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const selecao = (texto: string) =>
  vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => texto } as unknown as Selection);
const clicar = async (el: Element, init: MouseEventInit = {}) => {
  await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init })); });
};
// O clique simples é ATRASADO (~220 ms, `onClickSemSelecao`): duplo clique para selecionar uma palavra não alterna o card nem 1×.
// Timers falsos SÓ de setTimeout/clearTimeout, ligados DEPOIS de montar (o resto do React/Radix segue normal); `afterEach` volta ao real.
const usarTimers = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
const avancar = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); };
const tecla = async (el: Element, key: string) => {
  await act(async () => { el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
};
/** O cabeçalho clicável do card: `div[role=button][aria-expanded]` (o "Mais ações" é role=button SEM aria-expanded). */
const cabecalho = (raiz: ParentNode = document) => raiz.querySelector('[role="button"][aria-expanded]') as HTMLElement;
const spansSelecionaveis = (raiz: ParentNode = document) => [...raiz.querySelectorAll("span.select-text")];

beforeEach(() => {
  rpcMock.mockReset();
  dados.tabelas = {};
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await act(async () => { root?.unmount(); });
  root = null;
  host?.remove();
  host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────
const NOME_PA = "Blusa Lia Manga";
const REF_PA = "BLU10000001";
const pa = (over: Partial<ProdutoDraft> = {}): ProdutoDraft => ({
  id: "p1", rev: 1, nome: NOME_PA, ref: REF_PA, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null,
  categoria_tecido_id: null, material_aviamento_id: null, colecao_id: "col1", subcolecao: "Verão", semana: null,
  empresa_id: "f1", representante_id: null, ref_fornecedor: "", composicao: "",
  grade_proporcao: { P: 1, M: 1 }, qtd_total: 10, valor_unitario: 20, desconto_pct: 0, insumos_total: 0,
  markup_atacado: null, markup_varejo: null, preco_atacado_fixo: null, preco_varejo_fixo: null,
  foto_url: null, modelo_id: null, mix_id: null, tamanho_tipo: "letra", tamanho_tipo_base: "letra", modeloSkusCount: 0,
  variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }],
  modeloPrecoVenda: null, modeloPrecoAtacado: null, modeloLinhaId: null, modeloThumbFontes: [null, null, null], oc: null,
  ...over,
});
function cardPA(props: Record<string, unknown> = {}) {
  const base = {
    produto: pa(),
    onChange: () => {}, open: false, onToggleOpen: vi.fn(),
    grupos: [{ id: "g1", nome: "Camisas" }], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [],
    cores: [], coresApelido: [], empresas: [], tamanhos: ["P", "M", "G"], colecaoNome: null, linhasMarkup: {},
    onSalvarProduto: vi.fn(async () => {}), onCardCriado: () => {}, onOcVinculada: vi.fn(), onFazerPedido: vi.fn(), onExcluido: () => {}, onLimpo: () => {},
    ...props,
  };
  return { props: base, el: createElement(ProdutoCard, base as any) };
}

const NOME_PI = "Casaco Yiwu Lã";
const REF_PI = "IMP10000002";
function cardPI(props: Record<string, unknown> = {}, draft: Partial<ProdutoImportadoDraft> = {}) {
  const d: ProdutoImportadoDraft = {
    ...emptyDraft("col1", "sub1"), id: "i1", rev: 1, nome: NOME_PI, ref: REF_PI, grupo_id: "g1", empresa_id: "f1", qtd_total: 5,
    valor_unitario_m1: 9, cotacao_ref: 0.14, cotacao_final: 5.5, grade_proporcao: { P: 1 },
    variantes: [{ ordem: 1, cor_id: null, cor_apelido_id: null, peso: 1, qtd: 5, _touched: false }],
    ...draft,
  };
  const base = {
    draft: d, onChange: vi.fn(), open: false, onToggleOpen: vi.fn(),
    grupos: [{ id: "g1", nome: "Casacos" }], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [],
    cores: [], coresApelido: [], empresas: [], tamanhos: ["P", "M", "G"], onExcluir: () => {},
    onSalvarProduto: vi.fn(async () => "i1"), onFazerPedido: vi.fn(),
    ...props,
  };
  return { props: base, el: createElement(ProdutoImportadoCard, base as any) };
}

// Cada família roda o MESMO contrato (nome/REF selecionáveis; clique/teclado; sem alça).
const FAMILIAS = [
  { nome: "ProdutoCard (PA)", NOME: NOME_PA, REF: REF_PA, fazer: cardPA },
  { nome: "ProdutoImportadoCard (PI)", NOME: NOME_PI, REF: REF_PI, fazer: cardPI },
] as const;

for (const f of FAMILIAS) {
  describe(`${f.nome} — nome e REF selecionáveis`, () => {
    it("o cabeçalho NÃO é um <button> com o nome: é um div role=button (tabIndex 0, aria-expanded) e o nome/REF ficam em span.select-text", async () => {
      const { el } = f.fazer();
      const c = await montar(el);
      expect([...c.querySelectorAll("button")].some((b) => b.textContent?.includes(f.NOME))).toBe(false);
      expect([...c.querySelectorAll("button")].some((b) => b.textContent?.includes(f.REF))).toBe(false);
      const h = cabecalho(c);
      expect(h).not.toBeNull();
      expect(h.tagName).toBe("DIV");
      expect(h.getAttribute("tabindex")).toBe("0");
      expect(h.getAttribute("aria-expanded")).toBe("false");
      expect(h.textContent).toContain(f.NOME);
      expect(h.textContent).toContain(f.REF);
      const nome = spansSelecionaveis(c).find((s) => s.textContent === f.NOME);
      const ref = spansSelecionaveis(c).find((s) => s.textContent === f.REF);
      expect(nome).toBeTruthy();
      expect(ref).toBeTruthy();
      expect(nome!.className).toContain("cursor-text");
      expect(ref!.className).toContain("cursor-text");
    });
    it("aria-expanded acompanha o `open`", async () => {
      const { el } = f.fazer({ open: true });
      const c = await montar(el);
      expect(cabecalho(c).getAttribute("aria-expanded")).toBe("true");
    });
    it("clique simples SEM seleção: NÃO alterna na hora; alterna 1× depois de ~220 ms", async () => {
      const { el, props } = f.fazer();
      const c = await montar(el);
      usarTimers();
      selecao("");
      await clicar(cabecalho(c));
      expect(props.onToggleOpen).not.toHaveBeenCalled();
      await avancar(ATRASO_CLIQUE_MS - 1);
      expect(props.onToggleOpen).not.toHaveBeenCalled();
      await avancar(1);
      expect(props.onToggleOpen).toHaveBeenCalledTimes(1);
      await avancar(5000);
      expect(props.onToggleOpen).toHaveBeenCalledTimes(1);
    });
    it("clique COM texto selecionado (já no clique, ou surgido antes de disparar) não alterna", async () => {
      const { el, props } = f.fazer();
      const c = await montar(el);
      usarTimers();
      selecao(f.NOME);
      await clicar(spansSelecionaveis(c).find((s) => s.textContent === f.NOME)!);
      await avancar(5000);
      expect(props.onToggleOpen).not.toHaveBeenCalled();
      selecao("");
      await clicar(cabecalho(c));
      await avancar(100);
      selecao("Casaco");
      await avancar(5000);
      expect(props.onToggleOpen).not.toHaveBeenCalled();
    });
    it("DUPLO clique para selecionar uma palavra do nome: NÃO alterna o card nem uma vez (2º clique ou dblclick cancelam)", async () => {
      const { el, props } = f.fazer();
      const c = await montar(el);
      usarTimers();
      const alvo = spansSelecionaveis(c).find((s) => s.textContent === f.NOME)!;
      selecao("");
      await clicar(alvo, { detail: 1 });
      await avancar(100);
      selecao("Casaco");
      await clicar(alvo, { detail: 2 });
      await act(async () => { alvo.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, detail: 2 })); });
      await avancar(5000);
      expect(props.onToggleOpen).not.toHaveBeenCalled();
      // só o dblclick (sem o 2º click) também cancela
      selecao("");
      await clicar(cabecalho(c), { detail: 1 });
      await act(async () => { cabecalho(c).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); });
      await avancar(5000);
      expect(props.onToggleOpen).not.toHaveBeenCalled();
    });
    it("Enter e Espaço alternam IMEDIATAMENTE (sem atraso); Tab não", async () => {
      const { el, props } = f.fazer();
      const c = await montar(el);
      usarTimers();
      await tecla(cabecalho(c), "Enter");
      expect(props.onToggleOpen).toHaveBeenCalledTimes(1);
      await tecla(cabecalho(c), " ");
      expect(props.onToggleOpen).toHaveBeenCalledTimes(2);
      await tecla(cabecalho(c), "Tab");
      await avancar(5000);
      expect(props.onToggleOpen).toHaveBeenCalledTimes(2);
    });
    it("sem alça de arraste (PA/PI não têm dnd)", async () => {
      const { el } = f.fazer();
      const c = await montar(el);
      expect(c.querySelector('button[aria-label="Arrastar"]')).toBeNull();
      expect(c.querySelector('[title="Arraste para outra categoria"]')).toBeNull();
    });
    it("o 'Mais ações' (role=button aninhado) continua abrindo o menu SEM alternar o card", async () => {
      const { el, props } = f.fazer();
      const c = await montar(el);
      usarTimers();
      selecao("");
      await clicar(c.querySelector('[aria-label="Mais ações"]')!);
      await avancar(5000);
      expect(props.onToggleOpen).not.toHaveBeenCalled();
    });
    it("Enter num controle FILHO do cabeçalho (target ≠ div) não alterna o card", async () => {
      const { el, props } = f.fazer();
      const c = await montar(el);
      await tecla(c.querySelector('[aria-label="Mais ações"]')!, "Enter");
      expect(props.onToggleOpen).not.toHaveBeenCalled();
    });
  });
}

// ── id do card no Sheet (R3): UM só elemento por produto, no wrapper do canvas ─────────────────────────────────────────
const rowPA = (id: string, nome: string) => ({
  id, rev: 1, nome, ref: `REF-${id}`, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null,
  categoria_tecido_id: null, material_aviamento_id: null, colecao_id: "col1", subcolecao: "Verão", semana: null,
  empresa_id: "f1", representante_id: null, ref_fornecedor: null, composicao: null, foto_url: null,
  data_pedido: null, data_prevista: null, data_entrega: null, grade_proporcao: { P: 1 }, qtd_total: 5,
  valor_unitario: 10, desconto_pct: 0, markup_atacado: null, markup_varejo: null, preco_atacado_fixo: null, preco_varejo_fixo: null,
  modelo_id: null, mix_id: null, tamanho_tipo: "letra", modelo: null, oc_item: [],
  variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 5 }],
});
const rowPI = (id: string, nome: string) => ({
  id, rev: 1, nome, ref: `IMP-${id}`, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null,
  categoria_tecido_id: null, material_aviamento_id: null, colecao_id: "col1", subcolecao: "Resort", semana: null,
  empresa_id: "f1", representante_id: null, ref_fornecedor: null, composicao: null, foto_url: null,
  data_pedido: null, data_prevista: null, data_entrega: null, grade_proporcao: { P: 1 }, qtd_total: 5,
  moeda_compra: "RMB", moeda_intermediaria: "USD", valor_unitario_m1: 9, cotacao_ref: 0.14, peso_kg: 0, transporte_m2: 0, desconto_pct: 0,
  cotacao_final: 5.5, markup_atacado: null, markup_varejo: null, preco_atacado_fixo: null, preco_varejo_fixo: null,
  modelo_id: null, mix_id: null, tamanho_tipo: "letra", modelo: null, oc_item: [],
  variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 5 }],
  etapas: [
    { ordem: 1, rotulo: "Sinal", base: "mercadoria", percentual: 30, data_vencimento: null, cotacao: 0.14 },
    { ordem: 2, rotulo: "Saldo", base: "mercadoria", percentual: 70, data_vencimento: null, cotacao: 0.14 },
    { ordem: 3, rotulo: "Frete", base: "frete", percentual: 100, data_vencimento: null, cotacao: 1 },
  ],
});
function bancoComum(extra: Record<string, unknown>) {
  dados.tabelas = {
    colecoes: { id: "col1", nome: "Verão 2027" },
    colecao_subcolecoes: [{ id: "s1", nome: "Verão", ordem: 1 }, { id: "s2", nome: "Resort", ordem: 2 }],
    grupos_produto: [{ id: "g1", nome: "Grupo" }],
    categorias_produto: [{ id: "c1", nome: "Categoria", grupo_id: "g1" }],
    cores: [{ id: "azul", nome: "Azul" }],
    empresas: [{ id: "f1", nome_fantasia: "Fornecedor", representantes: [] }],
    ...extra,
  };
  rpcMock.mockImplementation(async (nome: string) => (nome === "get_user_tenant_id" ? { data: "t1", error: null } : { data: null, error: null }));
}

describe("id do card nos Sheets (R3: UM elemento por produto, no wrapper do canvas)", () => {
  it("PI: o wrapper do card no Sheet tem id=produto-card-<id> e scroll-mt-3; o cabeçalho (div role=button) está dentro dele", async () => {
    bancoComum({ produtos_importados: [rowPI("a", "Casaco A"), rowPI("b", "Casaco B")], ocs_importado: [] });
    await montar(createElement(ProdutoImportadoSheet, { colecaoId: "col1", subInicial: "s2", onClose: () => {} }));
    await tick(20);
    const achados = document.querySelectorAll("#produto-card-a");
    expect(achados.length).toBe(1);
    const wrapper = achados[0] as HTMLElement;
    expect(wrapper.className).toContain("scroll-mt-3");
    expect(cabecalho(wrapper)).not.toBeNull();
    expect(wrapper.textContent).toContain("Casaco A");
    expect(wrapper.textContent).not.toContain("Casaco B");
    expect(document.querySelectorAll("#produto-card-b").length).toBe(1);
  });
  it("PA: segue com UM só elemento por produto (o id da raiz do ProdutoCard saiu; fica o do wrapper do Sheet)", async () => {
    bancoComum({ produtos_acabados: [rowPA("a", "Vestido A"), rowPA("b", "Vestido B")], ocs_p_acabado: [] });
    await montar(createElement(ProdutoAcabadoSheet, { colecaoId: "col1", subInicial: "s1", onClose: () => {} }));
    await tick(20);
    const achados = document.querySelectorAll("#produto-card-a");
    expect(achados.length).toBe(1);
    const wrapper = achados[0] as HTMLElement;
    expect(wrapper.className).toContain("w-[420px]"); // é o wrapper do canvas (não a raiz do card)
    expect(cabecalho(wrapper)).not.toBeNull();
  });
  it("clicar no nome com texto selecionado, dentro do Sheet, não abre o card; sem seleção abre depois do atraso", async () => {
    bancoComum({ produtos_importados: [rowPI("a", "Casaco A")], ocs_importado: [] });
    await montar(createElement(ProdutoImportadoSheet, { colecaoId: "col1", subInicial: "s2", onClose: () => {} }));
    await tick(20);
    const wrapper = document.querySelector("#produto-card-a") as HTMLElement;
    const nome = spansSelecionaveis(wrapper).find((s) => s.textContent === "Casaco A")!;
    expect(cabecalho(wrapper).getAttribute("aria-expanded")).toBe("false");
    usarTimers();
    selecao("Casaco");
    await clicar(nome);
    await avancar(5000);
    expect(cabecalho(wrapper).getAttribute("aria-expanded")).toBe("false");
    selecao("");
    await clicar(nome);
    expect(cabecalho(wrapper).getAttribute("aria-expanded")).toBe("false"); // atrasado
    await avancar(ATRASO_CLIQUE_MS);
    expect(cabecalho(wrapper).getAttribute("aria-expanded")).toBe("true");
  });
});
