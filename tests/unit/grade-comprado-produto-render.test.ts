// @vitest-environment happy-dom
// E2 (grade do Produto Acabado/Importado <-> card em mão dupla) — as telas dos 2 produtos COMPRADOS (ProdutoCard = Acabado, ProdutoImportadoCard), RENDER real:
//   • estado `oc` (OC encomendada): quantidade total, proporção, cores, peso e quantidade por cor SÓ LEITURA + "Ajuste pela OC nº X." — nome/REF do fornecedor/foto/distribuição seguem editáveis;
//   • estado `real` (item recebido): só leitura + "Este produto já foi recebido…" + o bloco "Planejada × Real";
//   • estado `livre` (sem OC): igual a hoje; o Lacrado vem antes do aviso da OC;
//   • custo fechado com a OC diferente do produto → TEXTO_OC_DIFERE_CUSTO_FECHADO (leitura própria; erro = "não foi possível carregar", nunca "aberto");
//   • o erro `grade_pela_oc` do servidor chega traduzido; depois de criar o card a grade do card é relida; Importado com Σ cores ≠ total avisa como o Acabado.
// Molde: lacrado-comprado-render.test.ts.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const est = vi.hoisted(() => ({
  dialog: null as null | { readOnly: boolean; onSalvar: (r: any) => void },
  rpcs: [] as string[], rpcData: null as unknown, rpcErro: null as null | Record<string, unknown>,
  modelo: { custo_fechado_em: null } as null | { custo_fechado_em: string | null }, modeloErro: null as null | Record<string, unknown>, modeloConsultas: 0,
}));

vi.mock("@/integrations/supabase/client", () => {
  const resultado = { data: [], error: null };
  const cadeia: any = new Proxy(function () {}, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => unknown) => Promise.resolve(resultado).then(res) : cadeia),
    apply: () => cadeia,
  });
  // `modelos`: a leitura do custo fechado (`useCustoFechadoModelo`); o resto da cadeia segue como `cadeia`.
  const cadeiaModelos: any = new Proxy(function () {}, {
    get: (_t, p) => (p === "maybeSingle" ? () => { est.modeloConsultas++; return Promise.resolve({ data: est.modelo, error: est.modeloErro }); } : p === "then" ? (res: (v: unknown) => unknown) => Promise.resolve(resultado).then(res) : cadeiaModelos),
    apply: () => cadeiaModelos,
  });
  return {
    supabase: {
      from: (t: string) => (t === "modelos" ? cadeiaModelos : cadeia),
      rpc: (nome: string) => { est.rpcs.push(nome); return Promise.resolve({ data: est.rpcData, error: est.rpcErro }); },
      auth: { getSession: async () => ({ data: { session: null } }) }, channel: () => cadeia, removeChannel: () => {},
      storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return { ...actual, useNavigate: () => () => {} };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ canView: () => true, canEdit: () => true, user: { id: "u1" }, session: null, loading: false }) }));
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: () => null }));
vi.mock("@/hooks/useMaoObraModelo", () => ({
  useMaoObraModelo: () => ({ linhas: [], catsServico: [], setLinhas: () => {}, aprovar: { mutate: () => {}, isPending: false }, linhasPersistidas: [], dirty: false, total: 0, salvar: { mutate: () => {}, isPending: false } }),
}));
vi.mock("@/hooks/useIntegracaoEstado", () => ({ useIntegracaoEstado: () => null }));
vi.mock("@/hooks/useTenantModules", () => ({ useTenantModules: () => ({ isModuleEnabled: (k: string) => k === "distribuicao", isFetched: true, pronto: true }) }));
vi.mock("@/components/shared/useDistribuicaoComprado", () => ({
  useDistribuicaoComprado: () => ({ pronto: true, erro: false, tamanhosGrade: ["P", "M", "G"], gradeVazia: false, enviadoExplosao: false, pcCardPorOrdem: { 1: 10, 2: 0 } }),
}));
vi.mock("@/components/plan-tecido/DistribuirPorLojaDialog", () => ({
  DistribuirPorLojaDialog: (p: { readOnly: boolean; onSalvar: (r: any) => void }) => {
    est.dialog = { readOnly: p.readOnly, onSalvar: p.onSalvar };
    return createElement("div", { "data-testid": "dist-tabela" });
  },
}));

const { ProdutoCard } = await import("@/components/produto-acabado/ProdutoCard");
const { ProdutoImportadoCard } = await import("@/components/produto-importado/ProdutoImportadoCard");
const { emptyDraft } = await import("@/components/produto-importado/shared");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { toast } = await import("sonner");
const { TEXTO_GRADE_REAL_EXISTE, TEXTO_OC_DIFERE_CUSTO_FECHADO } = await import("@/lib/grade-comprado");
const { TEXTO_CUSTO_FECHADO_NAO_CARREGOU } = await import("@/lib/grade-comprado-produto");
const { TEXTO_SALVE_ANTES_DE_VINCULAR } = await import("@/components/shared/OcVinculadaProduto");
const { textoGradeLacrada } = await import("@/lib/lacrado");

const LACRE = { lacrado: true, em: "2026-12-18T12:00:00Z", porNome: "Bia" };
const VARIANTES = [
  { ordem: 1, cor_id: "c-azul", cor_apelido_id: null, peso: 1, qtd: 10, _touched: false },
  { ordem: 2, cor_id: "c-rosa", cor_apelido_id: null, peso: 1, qtd: 0, _touched: false },
];
const cel = (pedida: number, recebida = 0, defeito = 0) => ({ pedida, recebida, defeito });
// o item da OC do produto (embed `oc_item` → `ocInfoDeItens`): cor 1 = 10 peças pedidas (4+3+3), como o produto
const oc = (over: Record<string, unknown> = {}) => ({
  id: "oc1", numero: "BELDIV-1", status: "encomendado", ocStatus: "encomendado", nProdutos: 1, qtd_total: 10, valor_unitario_real: 40, valor_unitario: 40, desconto_pct: 0,
  grade_detalhe: { "1": { P: cel(4), M: cel(3), G: cel(3) } }, ...over,
});
const ocRecebida = () => oc({ status: "recebido", ocStatus: "recebido", grade_detalhe: { "1": { P: cel(4, 3, 1), M: cel(3, 3, 0), G: cel(3, 3, 0) } } });

let desmontar: Array<() => void> = [];
beforeEach(() => {
  est.rpcs = []; est.rpcData = null; est.rpcErro = null; est.modelo = { custo_fechado_em: null }; est.modeloErro = null; est.modeloConsultas = 0; est.dialog = null;
  vi.mocked(toast.error).mockClear(); vi.mocked(toast.warning).mockClear();
});
afterEach(() => { desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = ""; });

function montar(el: ReturnType<typeof createElement>, qc?: InstanceType<typeof QueryClient>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const client = qc ?? new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  act(() => { root.render(createElement(QueryClientProvider, { client }, el)); });
  desmontar.push(() => { act(() => { root.unmount(); }); container.remove(); });
  return container;
}
const esperar = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); }); };
const campo = (c: HTMLElement, sufixo: string) => c.querySelector(`[data-colab-path$="${sufixo}"]`) as HTMLInputElement | HTMLButtonElement | null;
const porId = (c: HTMLElement, id: string) => c.querySelector(`[data-testid="${id}"]`);
const botaoComTexto = (c: ParentNode, texto: string) => [...c.querySelectorAll("button")].find((b) => b.textContent?.includes(texto)) as HTMLButtonElement | undefined;
const gatilhoDist = (c: HTMLElement) => [...c.querySelectorAll('[role="button"]')].find((e) => e.textContent?.includes("Distribuir por loja")) as HTMLElement | undefined;
function abrirSecoes(c: HTMLElement) {
  const gatilhos = [...c.querySelectorAll("h3 > button")].filter((b) => b.getAttribute("aria-expanded") === "false") as HTMLButtonElement[];
  gatilhos.forEach((b) => { act(() => { b.click(); }); });
}

// ───────────────────────────────── Produto Acabado ─────────────────────────────────
function produtoPA(over: Record<string, unknown> = {}) {
  return {
    id: "p1", rev: 1, nome: "Blusa", ref: "REF1", grupo_id: "g1", categoria_id: "c1",
    subcategoria1_id: null, subcategoria2_id: null, categoria_tecido_id: null, material_aviamento_id: null,
    colecao_id: "col1", subcolecao: null, semana: null, empresa_id: null, representante_id: null,
    ref_fornecedor: "", composicao: "", grade_proporcao: { P: 1, M: 1, G: 1 }, qtd_total: 10,
    valor_unitario: 40, desconto_pct: 0, insumos_total: 0, markup_atacado: null, markup_varejo: null,
    preco_atacado_fixo: null, preco_varejo_fixo: null, foto_url: null, modelo_id: "m1", mix_id: null,
    tamanho_tipo: "letra", tamanho_tipo_base: "letra", linhaId: "l1", linhaIdBase: "l1",
    statusProduto: null, statusProdutoBase: null, modeloSkusCount: 0,
    variantes: VARIANTES.map((v) => ({ ...v })),
    modeloPrecoVenda: null, modeloPrecoAtacado: null, modeloLinhaId: "l1", espelhoFoto: null, oc: null,
    ...over,
  };
}
function montarPA(over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}, qc?: InstanceType<typeof QueryClient>) {
  return montar(createElement(ProdutoCard as any, {
    produto: produtoPA(over), onChange: () => {}, open: true, onToggleOpen: () => {},
    grupos: [{ id: "g1", nome: "Camisas" }], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [],
    cores: [{ id: "c-azul", nome: "Azul" }, { id: "c-rosa", nome: "Rosa" }], coresApelido: [], empresas: [], tamanhos: ["P", "M", "G"], colecaoNome: null,
    linhasMarkup: {}, onSalvarProduto: async () => {}, onCardCriado: () => {}, onOcVinculada: () => {}, onFazerPedido: () => {},
    onExcluido: () => {}, onLimpo: () => {}, ...extra,
  }), qc);
}
// A grade do Acabado: tudo o que o servidor confere ao Salvar
const CAMPOS_GRADE_PA = [":qtd-total", ":grade-prop:P", ":grade-prop:M", ":var-cor:1", ":var-apelido:1", ":var-peso:1", ":var-qtd:1", ":var-qtd:2"];

describe("Produto Acabado — grade livre (sem OC): igual a hoje", () => {
  it("nenhum aviso da OC; tudo da grade habilitado; sem a leitura do custo fechado", async () => {
    const c = montarPA();
    await esperar();
    for (const s of CAMPOS_GRADE_PA) expect(campo(c, s)!.disabled, s).toBe(false);
    expect(botaoComTexto(c, "Redistribuir por peso")!.disabled).toBe(false);
    expect(botaoComTexto(c, "Adicionar variante")!.disabled).toBe(false);
    for (const id of ["aviso-grade-pela-oc", "aviso-grade-real", "planejada-x-real", "aviso-oc-difere-custo-fechado", "aviso-custo-fechado-nao-carregou"]) expect(porId(c, id), id).toBeNull();
  });
});

describe("Produto Acabado — OC encomendada: a OC manda na grade", () => {
  it("avisa 'Ajuste pela OC nº X.' e trava quantidade total, proporção, cores, peso e quantidade por cor (e Redistribuir/Adicionar/remover cor)", async () => {
    const c = montarPA({ oc: oc() });
    await esperar();
    expect(porId(c, "aviso-grade-pela-oc")!.textContent).toBe("Ajuste pela OC nº BELDIV-1.");
    for (const s of CAMPOS_GRADE_PA) expect(campo(c, s)!.disabled, s).toBe(true);
    expect(botaoComTexto(c, "Redistribuir por peso")!.disabled).toBe(true);
    expect(botaoComTexto(c, "Adicionar variante")!.disabled).toBe(true);
    const lixeiras = [...c.querySelectorAll("button")].filter((b) => b.querySelector("svg.lucide-trash-2") && b.closest("[data-colab-path], .rounded-md.border.p-2")) as HTMLButtonElement[];
    expect(lixeiras.length).toBeGreaterThan(0);
    expect(lixeiras.every((b) => b.disabled)).toBe(true);
    expect(campo(c, ":qtd-total")!.title).toBe("Ajuste pela OC nº BELDIV-1.");
  });

  it("o resto segue editável: REF do fornecedor, foto e 'Distribuir por loja' (abre editável, e guardar a distribuição NÃO muda a quantidade da cor nem o total)", async () => {
    const mudancas: any[] = [];
    const c = montarPA({ oc: oc() }, { onChange: (p: unknown) => mudancas.push(p) });
    await esperar();
    expect(campo(c, ":ref-forn")!.disabled).toBe(false);
    expect(botaoComTexto(c, "Anexar")!.disabled).toBe(false);
    const g = gatilhoDist(c)!;
    expect(g.getAttribute("aria-disabled")).toBe("false");
    act(() => { g.click(); });
    expect(est.dialog, "o dialog abriu").toBeTruthy();
    expect(est.dialog!.readOnly).toBe(false);
    // a pessoa digitou 12 peças na distribuição da cor 1 (a OC pediu 10): a distribuição vai, a quantidade fica
    act(() => { est.dialog!.onSalvar({ distPorCor: { "1": { lojaA: { base: 12, grades: { P: 4, M: 4, G: 4 }, manuais: {} } } }, proporcoes: {}, propMudou: false }); });
    expect(mudancas).toHaveLength(1);
    const v1 = mudancas[0].variantes.find((v: any) => v.ordem === 1);
    expect(v1.distribuicao.lojaA.grades).toEqual({ P: 4, M: 4, G: 4 });
    expect(v1.qtd).toBe(10);
    expect(mudancas[0].qtd_total).toBe(10);
  });

  it("sem OC a distribuição segue levando a quantidade da cor (como hoje)", async () => {
    const mudancas: any[] = [];
    const c = montarPA({}, { onChange: (p: unknown) => mudancas.push(p) });
    act(() => { gatilhoDist(c)!.click(); });
    act(() => { est.dialog!.onSalvar({ distPorCor: { "1": { lojaA: { base: 12, grades: { P: 4, M: 4, G: 4 }, manuais: {} } } }, proporcoes: {}, propMudou: false }); });
    expect(mudancas[0].variantes.find((v: any) => v.ordem === 1).qtd).toBe(12);
  });

  it("produto LACRADO com OC: o aviso é o do lacre (sem repetir o da OC) e a grade segue travada", async () => {
    const c = montarPA({ oc: oc(), modeloLacre: LACRE });
    await esperar();
    expect(porId(c, "aviso-grade-lacrada")).toBeTruthy();
    expect(porId(c, "aviso-grade-pela-oc")).toBeNull();
    expect(campo(c, ":qtd-total")!.disabled).toBe(true);
  });
});

describe("Produto Acabado — item recebido: 'Planejada × Real'", () => {
  it("avisa que já foi recebido, trava a grade e mostra planejada × real por cor e no total (real = recebida − defeito)", async () => {
    const c = montarPA({ oc: ocRecebida() });
    await esperar();
    expect(porId(c, "aviso-grade-real")!.textContent).toBe(TEXTO_GRADE_REAL_EXISTE);
    expect(porId(c, "aviso-grade-pela-oc")).toBeNull();
    for (const s of CAMPOS_GRADE_PA) expect(campo(c, s)!.disabled, s).toBe(true);
    const bloco = porId(c, "planejada-x-real")!;
    expect(bloco.textContent).toContain("Planejada × Real");
    const linhas = [...bloco.querySelectorAll("div.flex")].map((l) => l.textContent?.replace(/\s+/g, " ").trim());
    expect(linhas).toContain("Azul10 × 8");   // (3−1) + 3 + 3
    expect(linhas).toContain("Rosa0 × 0");
    expect(linhas).toContain("Total10 × 8");
  });
});

describe("Produto Acabado — custo fechado × OC diferente (E-d3)", () => {
  const OC_DIFERENTE = () => oc({ qtd_total: 12, grade_detalhe: { "1": { P: cel(5), M: cel(4), G: cel(3) } } });
  it("custo fechado e OC diferente do produto → o texto do dono; a grade segue só leitura", async () => {
    est.modelo = { custo_fechado_em: "2026-12-20T10:00:00Z" };
    const c = montarPA({ oc: OC_DIFERENTE() });
    await esperar();
    expect(porId(c, "aviso-oc-difere-custo-fechado")!.textContent).toBe(TEXTO_OC_DIFERE_CUSTO_FECHADO);
    expect(campo(c, ":qtd-total")!.disabled).toBe(true);
  });
  it("custo fechado mas a OC é igual ao produto → nenhum aviso; custo aberto com a OC diferente → nenhum aviso", async () => {
    est.modelo = { custo_fechado_em: "2026-12-20T10:00:00Z" };
    const igual = montarPA({ oc: oc() });
    await esperar();
    expect(porId(igual, "aviso-oc-difere-custo-fechado")).toBeNull();
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    est.modelo = { custo_fechado_em: null };
    const aberto = montarPA({ oc: OC_DIFERENTE() });
    await esperar();
    expect(porId(aberto, "aviso-oc-difere-custo-fechado")).toBeNull();
    expect(porId(aberto, "aviso-custo-fechado-nao-carregou")).toBeNull();
  });
  it("não foi possível ler o custo → diz isso (nunca finge 'aberto'); a grade continua só leitura", async () => {
    est.modeloErro = { code: "500", message: "falhou" };
    const c = montarPA({ oc: OC_DIFERENTE() });
    await esperar();
    expect(porId(c, "aviso-custo-fechado-nao-carregou")!.textContent).toBe(TEXTO_CUSTO_FECHADO_NAO_CARREGOU);
    expect(porId(c, "aviso-oc-difere-custo-fechado")).toBeNull();
    expect(campo(c, ":qtd-total")!.disabled).toBe(true);
  });
  it("produto sem OC nem lê o custo (a leitura só roda com card E OC)", async () => {
    est.modelo = { custo_fechado_em: "2026-12-20T10:00:00Z" };
    const c = montarPA();
    await esperar();
    expect(porId(c, "aviso-oc-difere-custo-fechado")).toBeNull();
  });
});

describe("Produto Acabado — a leitura do custo fechado só roda quando a resposta serve (I-1: sem uma consulta por card da lista)", () => {
  const OC_DIFERENTE = () => oc({ qtd_total: 12, grade_detalhe: { "1": { P: cel(5), M: cel(4), G: cel(3) } } });
  it("OC diferente do produto e o card ABERTO → lê (sem isto os zeros abaixo não provam nada)", async () => {
    montarPA({ oc: OC_DIFERENTE() });
    await esperar();
    expect(est.modeloConsultas).toBeGreaterThanOrEqual(1);
  });
  it("card FECHADO (lista) com a OC diferente → não consulta", async () => {
    montarPA({ oc: OC_DIFERENTE() }, { open: false });
    await esperar();
    expect(est.modeloConsultas).toBe(0);
  });
  it("card aberto com a OC IGUAL ao produto (o caso normal) → não consulta; sem OC também não", async () => {
    montarPA({ oc: oc() });
    await esperar();
    expect(est.modeloConsultas).toBe(0);
    montarPA();
    await esperar();
    expect(est.modeloConsultas).toBe(0);
  });
  it("a consulta volta SEM linha do card → 'não foi possível carregar' (nunca 'aberto'); a grade segue só leitura", async () => {
    est.modelo = null;
    const c = montarPA({ oc: OC_DIFERENTE() });
    await esperar();
    expect(porId(c, "aviso-custo-fechado-nao-carregou")!.textContent).toBe(TEXTO_CUSTO_FECHADO_NAO_CARREGOU);
    expect(porId(c, "aviso-oc-difere-custo-fechado")).toBeNull();
    expect(campo(c, ":qtd-total")!.disabled).toBe(true);
  });
});

describe("Produto Acabado — 'Vincular a uma OC existente' espera o Salvar (I-3)", () => {
  it("card com edição não salva: o botão fica desabilitado, com a dica; sem edição: habilitado", async () => {
    const sujo = montarPA({}, { dirty: true });
    abrirSecoes(sujo);
    await esperar();
    const b = botaoComTexto(sujo, "Vincular a uma OC existente")!;
    expect(b.disabled).toBe(true);
    expect(b.title).toBe("Salve as alterações antes de vincular a OC.");
    expect(TEXTO_SALVE_ANTES_DE_VINCULAR).toBe("Salve as alterações antes de vincular a OC.");
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    const limpo = montarPA({}, { dirty: false });
    abrirSecoes(limpo);
    await esperar();
    const l = botaoComTexto(limpo, "Vincular a uma OC existente")!;
    expect(l.disabled).toBe(false);
    expect(l.title).toBe("");
  });
  it("produto ainda não salvo mantém a dica antiga (salvar o produto)", async () => {
    const c = montarPA({ id: "novo-1" }, { dirty: true });
    abrirSecoes(c);
    await esperar();
    expect(botaoComTexto(c, "Vincular a uma OC existente")!.title).toBe("Salve o produto antes de vincular uma OC.");
  });
});

describe("Produto Acabado — o toast do funil segue a precedência Lacrado > grade real > OC (M3)", () => {
  // O campo já vem desabilitado; o evento direto é o caminho indireto que a rede de segurança do funil cobre.
  const digitarNaQtdTotal = (c: HTMLElement, v: string) => {
    const el = campo(c, ":qtd-total") as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => { set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); });
  };
  it("OC + Lacrado: o toast é o do lacre (1 só); só OC: o da OC", async () => {
    const c = montarPA({ oc: oc(), modeloLacre: LACRE });
    await esperar();
    digitarNaQtdTotal(c, "99");
    const textos = vi.mocked(toast.warning).mock.calls.map((x) => String(x[0]));
    expect(textos.length).toBeGreaterThanOrEqual(1);
    expect(new Set(textos)).toEqual(new Set([textoGradeLacrada({ porNome: "Bia" })]));
    expect(textos).toHaveLength(1);
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    vi.mocked(toast.warning).mockClear();
    const so = montarPA({ oc: oc() });
    await esperar();
    digitarNaQtdTotal(so, "99");
    expect(vi.mocked(toast.warning).mock.calls.map((x) => String(x[0]))).toEqual(["Ajuste pela OC nº BELDIV-1."]);
  });
});

describe("Produto Acabado — o servidor recusa e o card relê", () => {
  const abrirMenu = (c: HTMLElement) => { act(() => { (c.querySelector('[aria-label="Mais ações"]') as HTMLElement).click(); }); };
  const botaoMenu = (texto: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim().includes(texto)) as HTMLButtonElement | undefined;

  it("'Criar card' com a edição ainda não salva: a recusa grade_pela_oc do servidor chega em português, sem o código técnico", async () => {
    const c = montarPA({ modelo_id: null }, { dirty: true, onSalvarProduto: async () => { throw { code: "P0001", message: "grade_pela_oc: BELDIV-9" }; } });
    abrirMenu(c);
    act(() => { botaoMenu("Criar card em Planejamento")!.click(); });
    await esperar();
    expect(est.rpcs).not.toContain("criar_card_produto_acabado");
    const msg = String(vi.mocked(toast.error).mock.calls[0]?.[0]);
    expect(msg).toContain("Ajuste pela OC nº BELDIV-9.");
    expect(msg).toContain("a OC que manda na grade");
    expect(msg).not.toContain("grade_pela_oc");
  });

  it("criou o card: a grade do card (`modelo-grades-revenda`) é relida", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const inval = vi.spyOn(qc, "invalidateQueries");
    est.rpcData = "novo-modelo";
    const c = montarPA({ modelo_id: null }, {}, qc);
    abrirMenu(c);
    act(() => { botaoMenu("Criar card em Planejamento")!.click(); });
    await esperar();
    expect(est.rpcs).toContain("criar_card_produto_acabado");
    expect(inval.mock.calls.map((x) => JSON.stringify((x[0] as any)?.queryKey))).toContain(JSON.stringify(["modelo-grades-revenda"]));
  });
});

// ───────────────────────────────── Produto Importado ─────────────────────────────────
function montarPI(over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const c = montar(createElement(ProdutoImportadoCard as any, {
    draft: {
      ...emptyDraft("c1", "s1"), id: "p1", rev: 1, nome: "Blusa", modelo_id: "m1", ref: "REF1",
      grade_proporcao: { P: 1, M: 1, G: 1 }, qtd_total: 10, valor_unitario_m1: 10, cotacao_ref: 5, cotacao_final: 5, linhaId: "l1", linhaIdBase: "l1",
      variantes: VARIANTES.map((v) => ({ ...v })), ...over,
    },
    onChange: () => {}, open: true, onToggleOpen: () => {},
    grupos: [], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [],
    cores: [{ id: "c-azul", nome: "Azul" }, { id: "c-rosa", nome: "Rosa" }], coresApelido: [], empresas: [], tamanhos: ["P", "M", "G"],
    onExcluir: () => {}, onFazerPedido: () => {}, onLimpar: () => {}, ...extra,
  }));
  abrirSecoes(c);
  return c;
}
const CAMPOS_GRADE_PI = [":qtd-total", ":grade-prop:P", ":var-cor:1", ":var-apelido:1", ":var-peso:1", ":var-qtd:1", ":var-qtd:2"];

describe("Produto Importado — o mesmo que o Acabado", () => {
  it("o menu ⋯ não tem 'Aplicar ao modelo' (o Importado nunca teve)", () => {
    const c = montarPI();
    act(() => { (c.querySelector('[aria-label="Mais ações"]') as HTMLElement).click(); });
    expect(botaoComTexto(document.body, "Aplicar ao modelo")).toBeUndefined();
    expect(botaoComTexto(document.body, "Excluir produto")).toBeTruthy();
  });

  it("sem OC: tudo da grade habilitado, sem aviso da OC", async () => {
    const c = montarPI();
    await esperar();
    for (const s of CAMPOS_GRADE_PI) expect(campo(c, s)!.disabled, s).toBe(false);
    expect(botaoComTexto(c, "Adicionar variante")!.disabled).toBe(false);
    for (const id of ["aviso-grade-pela-oc", "aviso-grade-real", "planejada-x-real"]) expect(porId(c, id), id).toBeNull();
  });

  it("OC encomendada: 'Ajuste pela OC nº X.' e a grade só leitura; a distribuição segue editável e não muda a quantidade", async () => {
    const mudancas: any[] = [];
    const c = montarPI({ oc: oc() }, { onChange: (p: unknown) => mudancas.push(p) });
    await esperar();
    expect(porId(c, "aviso-grade-pela-oc")!.textContent).toBe("Ajuste pela OC nº BELDIV-1.");
    for (const s of CAMPOS_GRADE_PI) expect(campo(c, s)!.disabled, s).toBe(true);
    expect(botaoComTexto(c, "Adicionar variante")!.disabled).toBe(true);
    act(() => { gatilhoDist(c)!.click(); });
    expect(est.dialog!.readOnly).toBe(false);
    act(() => { est.dialog!.onSalvar({ distPorCor: { "1": { lojaA: { base: 12, grades: { P: 4, M: 4, G: 4 }, manuais: {} } } }, proporcoes: {}, propMudou: false }); });
    expect(mudancas).toHaveLength(1);
    const v1 = mudancas[0].variantes.find((v: any) => v.ordem === 1);
    expect(v1.distribuicao.lojaA.grades).toEqual({ P: 4, M: 4, G: 4 });
    expect(v1.qtd).toBe(10);
    expect(mudancas[0].qtd_total ?? 10).toBe(10);
  });

  it("recebido: 'Planejada × Real' e a grade só leitura", async () => {
    const c = montarPI({ oc: ocRecebida() });
    await esperar();
    expect(porId(c, "aviso-grade-real")!.textContent).toBe(TEXTO_GRADE_REAL_EXISTE);
    expect(porId(c, "planejada-x-real")!.textContent).toContain("Planejada × Real");
    expect(campo(c, ":qtd-total")!.disabled).toBe(true);
  });

  it("custo fechado com a OC diferente do produto → o texto do dono", async () => {
    est.modelo = { custo_fechado_em: "2026-12-20T10:00:00Z" };
    const c = montarPI({ oc: oc({ qtd_total: 12, grade_detalhe: { "1": { P: cel(5), M: cel(4), G: cel(3) } } }) });
    await esperar();
    expect(porId(c, "aviso-oc-difere-custo-fechado")!.textContent).toBe(TEXTO_OC_DIFERE_CUSTO_FECHADO);
  });

  it("Σ das cores ≠ Qtd total: avisa antes de salvar, como o Acabado; Σ = total não avisa", () => {
    const c = montarPI({ qtd_total: 12 });
    expect(porId(c, "aviso-soma-variantes")!.textContent).toContain("Σ variantes (10) ≠ Qtd total (12)");
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    expect(porId(montarPI(), "aviso-soma-variantes")).toBeNull();
  });
});

describe("Produto Importado — a leitura do custo fechado e o Vincular (I-1, I-3)", () => {
  const OC_DIFERENTE = () => oc({ qtd_total: 12, grade_detalhe: { "1": { P: cel(5), M: cel(4), G: cel(3) } } });
  it("só lê com o card aberto E a OC diferente do produto", async () => {
    montarPI({ oc: OC_DIFERENTE() });
    await esperar();
    expect(est.modeloConsultas).toBeGreaterThanOrEqual(1);
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    est.modeloConsultas = 0;
    montarPI({ oc: OC_DIFERENTE() }, { open: false });
    await esperar();
    expect(est.modeloConsultas).toBe(0);
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    montarPI({ oc: oc() });
    montarPI();
    await esperar();
    expect(est.modeloConsultas).toBe(0);
  });
  it("sem linha do card na leitura → 'não foi possível carregar', nunca 'aberto'", async () => {
    est.modelo = null;
    const c = montarPI({ oc: OC_DIFERENTE() });
    await esperar();
    expect(porId(c, "aviso-custo-fechado-nao-carregou")!.textContent).toBe(TEXTO_CUSTO_FECHADO_NAO_CARREGOU);
    expect(porId(c, "aviso-oc-difere-custo-fechado")).toBeNull();
  });
  it("'Vincular a uma OC existente' desabilitado com edição não salva (com a dica); habilitado sem edição", async () => {
    const sujo = montarPI({}, { dirty: true });
    await esperar();
    const b = botaoComTexto(sujo, "Vincular a uma OC existente")!;
    expect(b.disabled).toBe(true);
    expect(b.title).toBe("Salve as alterações antes de vincular a OC.");
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    const limpo = montarPI({}, { dirty: false });
    await esperar();
    expect(botaoComTexto(limpo, "Vincular a uma OC existente")!.disabled).toBe(false);
  });
});
