// @vitest-environment happy-dom
// Hierarquia de foto — T4, RENDER real dos cards de Produto Acabado e Produto Importado (react-dom/client + happy-dom):
// a imagem GRANDE do cabeçalho do card = foto_url do próprio produto, senão a hierarquia do modelo espelho (modelo > croqui > desenho técnico > referência),
// senão placeholder [RF-4]. Antes o card só mostrava a `foto_url` e (no PA) uma lista com a ordem antiga (desenho antes de croqui; sem referência).
// `useSignedUrl` mockado: devolve uma URL que carrega o bucket (prova "modelos") e registra as chamadas.
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const assinadas = vi.hoisted(() => ({ chamadas: [] as Array<[string | null | undefined, string | undefined]> }));

// Sem rede: qualquer cadeia do supabase devolve `{ data: [], error: null }`.
vi.mock("@/integrations/supabase/client", () => {
  const resultado = { data: [], error: null };
  const cadeia: any = new Proxy(function () {}, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => unknown) => Promise.resolve(resultado).then(res) : cadeia),
    apply: () => cadeia,
  });
  return { supabase: { from: () => cadeia, rpc: () => cadeia, auth: { getSession: async () => ({ data: { session: null } }) }, channel: () => cadeia, removeChannel: () => {}, storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) } } };
});
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return { ...actual, useNavigate: () => () => {} };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ canView: () => true, canEdit: () => true, user: { id: "u1" }, session: null, loading: false }) }));
vi.mock("@/hooks/useSignedUrl", () => ({
  useSignedUrl: (path: string | null | undefined, bucket?: string) => {
    assinadas.chamadas.push([path, bucket]);
    return path ? `https://assinada/${bucket}/${path}` : null;
  },
}));
vi.mock("@/hooks/useMaoObraModelo", () => ({
  useMaoObraModelo: () => ({ linhas: [], catsServico: [], setLinhas: () => {}, aprovar: { mutate: () => {}, isPending: false }, linhasPersistidas: [], dirty: false, total: 0, salvar: { mutate: () => {}, isPending: false } }),
}));
vi.mock("@/hooks/useIntegracaoEstado", () => ({ useIntegracaoEstado: () => null }));

const { ProdutoCard } = await import("@/components/produto-acabado/ProdutoCard");
const { ProdutoImportadoCard } = await import("@/components/produto-importado/ProdutoImportadoCard");
const { emptyDraft } = await import("@/components/produto-importado/shared");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

const LEGADO_PA = "11111111-2222-3333-4444-555555555555/produto-acabado/1700000000-foto.jpg";
const LEGADO_PI = "11111111-2222-3333-4444-555555555555/produto-importado/1700000000-foto.jpg";

let root: Root | null = null;
let container: HTMLElement | null = null;
function montar(el: ReturnType<typeof createElement>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
}
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  assinadas.chamadas.length = 0;
});
/** As imagens do CABEÇALHO do card (o corpo fica fechado: `open: false`). */
const imgsDoCard = () => Array.from(container!.querySelectorAll("img")) as HTMLImageElement[];

function produtoPA(over: Record<string, unknown> = {}) {
  return {
    id: "p1", rev: 1, nome: "Blusa", ref: "REF1", grupo_id: "g1", categoria_id: "c1",
    subcategoria1_id: null, subcategoria2_id: null, colecao_id: "col1", subcolecao: null, semana: null,
    empresa_id: null, representante_id: null, ref_fornecedor: "", composicao: "",
    grade_proporcao: {}, qtd_total: 10, valor_unitario: 40, desconto_pct: 0, insumos_total: 0,
    markup_atacado: null, markup_varejo: null, preco_atacado_fixo: 60, preco_varejo_fixo: 100,
    foto_url: null, modelo_id: "m1", mix_id: null,
    tamanho_tipo: "letra", tamanho_tipo_base: "letra", modeloSkusCount: 0,
    variantes: [{ ordem: 1, cor_id: null, cor_apelido_id: null, peso: 1, qtd: 10 }],
    modeloPrecoVenda: 100, modeloPrecoAtacado: 60, modeloLinhaId: null,
    espelhoFoto: null, oc: null,
    ...over,
  };
}
function montarPA(over: Record<string, unknown> = {}) {
  montar(createElement(ProdutoCard, {
    produto: produtoPA(over), onChange: () => {}, open: false, onToggleOpen: () => {},
    grupos: [{ id: "g1", nome: "Camisas" }], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [],
    cores: [], coresApelido: [], empresas: [], tamanhos: ["P", "M", "G"], colecaoNome: null,
    linhasMarkup: {}, onSalvarProduto: async () => {}, onCardCriado: () => {}, onOcVinculada: () => {}, onExcluido: () => {}, onLimpo: () => {},
  } as any));
}
function montarPI(over: Record<string, unknown> = {}) {
  montar(createElement(ProdutoImportadoCard, {
    draft: { ...emptyDraft("c1", "s1"), id: "p1", rev: 1, nome: "Blusa", modelo_id: "m1", ref: "REF1", ...over },
    onChange: () => {}, open: false, onToggleOpen: () => {},
    grupos: [], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [], cores: [], coresApelido: [], empresas: [],
    tamanhos: ["P", "M", "G"], onExcluir: () => {},
  } as any));
}

describe("ProdutoCard (Produto Acabado) — imagem do cabeçalho pela hierarquia do espelho", () => {
  it("sem foto_url e só croqui no espelho: mostra o croqui (bucket modelos)", () => {
    montarPA({ espelhoFoto: { fotos_modelo: [], croqui_url: "loja/croqui/a.jpg", desenho_tecnico_url: "loja/dt/a.jpg" } });
    expect(imgsDoCard()[0]?.src).toBe("https://assinada/modelos/loja/croqui/a.jpg");
    expect(assinadas.chamadas.some(([p, b]) => p === "loja/croqui/a.jpg" && b === "modelos")).toBe(true);
  });
  it("a ordem é modelo > croqui > desenho técnico > referência (a ordem antiga do card, desenho antes do croqui, acabou)", () => {
    montarPA({ espelhoFoto: { fotos_modelo: [], croqui_url: "loja/croqui/a.jpg", desenho_tecnico_url: "loja/dt/a.jpg", fotos_referencia: ["loja/ref/a.jpg"] } });
    expect(imgsDoCard()[0]?.src).toBe("https://assinada/modelos/loja/croqui/a.jpg");
    act(() => { root!.unmount(); }); container!.remove();
    montarPA({ espelhoFoto: { fotos_modelo: [], croqui_url: null, desenho_tecnico_url: null, fotos_referencia: ["loja/ref/a.jpg"] } });
    expect(imgsDoCard()[0]?.src).toBe("https://assinada/modelos/loja/ref/a.jpg");
  });
  it("foto_url própria vence; a LEGADA (produto-acabado/) cai no espelho", () => {
    montarPA({ foto_url: "loja/fotos_modelo/propria.jpg", espelhoFoto: { fotos_modelo: ["loja/m/a.jpg"] } });
    expect(imgsDoCard()[0]?.src).toBe("https://assinada/modelos/loja/fotos_modelo/propria.jpg");
    act(() => { root!.unmount(); }); container!.remove();
    montarPA({ foto_url: LEGADO_PA, espelhoFoto: { fotos_modelo: ["loja/m/a.jpg"] } });
    expect(imgsDoCard()[0]?.src).toBe("https://assinada/modelos/loja/m/a.jpg");
  });
  it("[RF-4] sem espelho e sem foto_url = nenhuma imagem (placeholder)", () => {
    montarPA({ espelhoFoto: null, foto_url: null });
    expect(container!.textContent, "o cabeçalho do card tem de ter renderizado (sem isto, 'nenhuma imagem' passa com o card nem montado)").toContain("Blusa");
    expect(imgsDoCard()).toHaveLength(0);
  });
  it("o draft antigo sem a chave espelhoFoto (undefined) não quebra: placeholder", () => {
    montarPA({ espelhoFoto: undefined });
    expect(container!.textContent, "o cabeçalho do card tem de ter renderizado (sem isto, 'nenhuma imagem' passa com o card nem montado)").toContain("Blusa");
    expect(imgsDoCard()).toHaveLength(0);
  });
});

describe("ProdutoImportadoCard — imagem do cabeçalho pela hierarquia do espelho (antes: só a foto_url)", () => {
  it("sem foto_url e só croqui no espelho: mostra o croqui (bucket modelos)", () => {
    montarPI({ espelhoFoto: { croqui_url: "loja/croqui/a.jpg" } });
    expect(imgsDoCard()[0]?.src).toBe("https://assinada/modelos/loja/croqui/a.jpg");
  });
  it("foto_url própria vence; a LEGADA (produto-importado/, oc-tecido) cai no espelho", () => {
    montarPI({ foto_url: "loja/fotos_modelo/propria.jpg", espelhoFoto: { fotos_modelo: ["loja/m/a.jpg"] } });
    expect(imgsDoCard()[0]?.src).toBe("https://assinada/modelos/loja/fotos_modelo/propria.jpg");
    act(() => { root!.unmount(); }); container!.remove();
    montarPI({ foto_url: LEGADO_PI, espelhoFoto: { fotos_modelo: ["loja/m/a.jpg"] } });
    expect(imgsDoCard()[0]?.src).toBe("https://assinada/modelos/loja/m/a.jpg");
  });
  it("[RF-4] sem espelho e sem foto_url = nenhuma imagem (placeholder)", () => {
    montarPI({ espelhoFoto: null, foto_url: null });
    expect(container!.textContent, "o cabeçalho do card tem de ter renderizado (sem isto, 'nenhuma imagem' passa com o card nem montado)").toContain("Blusa");
    expect(imgsDoCard()).toHaveLength(0);
  });
});
