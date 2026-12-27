// @vitest-environment happy-dom
// Deploy E (b), Tarefa 16 — as telas do item de OC JÁ RECEBIDO (a trava do banco é a 999808: `item_recebido_produto`, P0001).
// Item recebido não se desliga do produto e o produto dele não se exclui; a tela não pode mandar a pessoa para um passo que sempre falha (achado I-1 da revisão da T15):
//   • "Desvincular OC" (seção "OC vinculada" do produto): com o item recebido o botão vem em CINZA, com o motivo À VISTA (o `title` sozinho não aparece no celular: "i" = InfoHover),
//     e o motivo do recebido vem ANTES do do lacrado (reabrir o lacrado não adianta);
//   • diálogo "Excluir produto?" do Produto Acabado e do Importado: item recebido = frase da grade real, sem o botão Excluir e sem mandar desvincular;
//   • encomendado segue como sempre; a frase do dono do "Excluir card" (`textoCardComOc`) NÃO muda (a lista de cards só conhece o nº da OC, não o status do item).
// RENDER real (happy-dom). Molde: lacrado-comprado-menu-render.test.ts + lacrado-oc.test.ts (bloco "(j)").
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const est = vi.hoisted(() => ({ rpcErro: null as null | Record<string, unknown>, rpcs: [] as Array<[string, unknown]> }));

vi.mock("@/integrations/supabase/client", () => {
  const resultado = { data: [], error: null };
  const cadeia: any = new Proxy(function () {}, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => unknown) => Promise.resolve(resultado).then(res) : cadeia),
    apply: () => cadeia,
  });
  return {
    supabase: {
      from: () => cadeia,
      rpc: (nome: string, args: unknown) => { est.rpcs.push([nome, args]); return Promise.resolve({ data: null, error: est.rpcErro }); },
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
vi.mock("@/hooks/useTenantModules", () => ({ useTenantModules: () => ({ isModuleEnabled: () => false, isFetched: true, pronto: true }) }));
vi.mock("@/components/shared/useDistribuicaoComprado", () => ({
  useDistribuicaoComprado: () => ({ pronto: true, erro: false, tamanhosGrade: ["P", "M", "G"], gradeVazia: false, enviadoExplosao: false, pcCardPorOrdem: { 1: 10, 2: 0 } }),
}));

const { ProdutoCard } = await import("@/components/produto-acabado/ProdutoCard");
const { ProdutoImportadoCard } = await import("@/components/produto-importado/ProdutoImportadoCard");
const { OcVinculadaSecao } = await import("@/components/shared/OcVinculadaProduto");
const { emptyDraft } = await import("@/components/produto-importado/shared");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { toast } = await import("sonner");
const { TEXTO_ITEM_RECEBIDO_PRODUTO, TEXTO_PRODUTO_COM_GRADE_REAL, ehRecusaItemRecebidoProduto, ehRecusaExcluirProdutoComOcOuGradeReal } = await import("@/lib/erro-mensagem");
const { MOTIVO_LACRADO_NAO_SAI_DA_OC } = await import("@/lib/lacrado");
const { itemDaOcRecebido } = await import("@/lib/oc-produto-vinculo");
const { textoCardComOc } = await import("@/lib/lacrado-excluir");

const LACRE = { lacrado: true, em: "2026-12-18T12:00:00Z", porNome: "Ana" };
const VARIANTES = [
  { ordem: 1, cor_id: "c-azul", cor_apelido_id: null, peso: 1, qtd: 10, _touched: false },
  { ordem: 2, cor_id: "c-rosa", cor_apelido_id: null, peso: 1, qtd: 0, _touched: false },
];
const GRADE_PEDIDA = { "1": { "36|PP": { pedida: 5, recebida: 0, defeito: 0 }, "38|P": { pedida: 5, recebida: 0, defeito: 0 } } };
const ocDoProduto = (status: string, over: Record<string, unknown> = {}) => ({
  id: "oc1", numero: "BELDIV-00123", status, nProdutos: 1, qtd_total: 10, valor_unitario_real: 50, valor_unitario: 40, desconto_pct: 0, grade_detalhe: GRADE_PEDIDA, ...over,
});

let desmontar: Array<() => void> = [];
beforeEach(() => { est.rpcErro = null; est.rpcs = []; vi.mocked(toast.error).mockClear(); vi.mocked(toast.success).mockClear(); });
afterEach(() => { desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = ""; });

function montar(el: ReturnType<typeof createElement>, qc?: InstanceType<typeof QueryClient>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const cliente = qc ?? new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  act(() => { root.render(createElement(QueryClientProvider, { client: cliente }, el)); });
  desmontar.push(() => { act(() => { root.unmount(); }); container.remove(); });
  return container;
}
const botao = (texto: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim().includes(texto)) as HTMLButtonElement | undefined;
const esperar = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); await Promise.resolve(); }); };
const dica = () => document.querySelector<HTMLElement>('[aria-label="Por que não desvincula"]');
const abrirMenu = (c: HTMLElement) => { act(() => { (c.querySelector('[aria-label="Mais ações"]') as HTMLElement).click(); }); };
const dialogoExcluir = () => document.body.querySelector('[role="alertdialog"]') as HTMLElement | null;
const botaoConfirmarExcluir = () => [...document.body.querySelectorAll('[role="alertdialog"] button')].find((b) => b.textContent?.trim() === "Excluir");

function secao(familia: "acabado" | "importado", oc: unknown, over: Record<string, unknown> = {}, qc?: InstanceType<typeof QueryClient>) {
  return montar(createElement(OcVinculadaSecao as any, {
    familia, produto: { id: "p1", empresaId: "f1", ...(familia === "importado" ? { moedaCompra: "RMB", moedaIntermediaria: null } : {}) }, oc, podeVerValor: true,
    onFazerPedido: vi.fn(), onVinculada: vi.fn(), ...over,
  }), qc);
}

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
function montarPA(over: Record<string, unknown> = {}, qc?: InstanceType<typeof QueryClient>) {
  return montar(createElement(ProdutoCard as any, {
    produto: produtoPA(over), onChange: () => {}, open: true, onToggleOpen: () => {},
    grupos: [{ id: "g1", nome: "Camisas" }], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [],
    cores: [{ id: "c-azul", nome: "Azul" }, { id: "c-rosa", nome: "Rosa" }], coresApelido: [], empresas: [], tamanhos: ["P", "M", "G"], colecaoNome: null,
    linhasMarkup: {}, onSalvarProduto: async () => {}, onCardCriado: () => {}, onOcVinculada: () => {}, onFazerPedido: () => {},
    onExcluido: () => {}, onLimpo: () => {},
  }), qc);
}
function montarPI(over: Record<string, unknown> = {}, onExcluir: () => void = () => {}) {
  return montar(createElement(ProdutoImportadoCard as any, {
    draft: {
      ...emptyDraft("c1", "s1"), id: "p1", rev: 1, nome: "Blusa", modelo_id: "m1", ref: "REF1",
      grade_proporcao: { P: 1, M: 1, G: 1 }, qtd_total: 10, valor_unitario_m1: 10, cotacao_ref: 5, cotacao_final: 5, linhaId: "l1", linhaIdBase: "l1",
      variantes: VARIANTES.map((v) => ({ ...v })), ...over,
    },
    onChange: () => {}, open: true, onToggleOpen: () => {},
    grupos: [], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [],
    cores: [{ id: "c-azul", nome: "Azul" }, { id: "c-rosa", nome: "Rosa" }], coresApelido: [], empresas: [], tamanhos: ["P", "M", "G"],
    onExcluir, onFazerPedido: () => {}, onLimpar: () => {},
  }));
}
function abrirDialogoExcluir(c: HTMLElement) {
  abrirMenu(c);
  act(() => { botao("Excluir produto")!.click(); });
  expect(dialogoExcluir(), "diálogo 'Excluir produto?' aberto").toBeTruthy();
}

describe("itemDaOcRecebido — o critério é o status do ITEM, só 'recebido' conta", () => {
  it("recebido = sim; encomendado, vazio, desconhecido e sem OC = não (o banco confere de novo)", () => {
    expect(itemDaOcRecebido({ status: "recebido" })).toBe(true);
    expect(itemDaOcRecebido({ status: "encomendado" })).toBe(false);
    expect(itemDaOcRecebido({ status: "" })).toBe(false);
    expect(itemDaOcRecebido({ status: null })).toBe(false);
    expect(itemDaOcRecebido({})).toBe(false);
    expect(itemDaOcRecebido(null)).toBe(false);
    expect(itemDaOcRecebido(undefined)).toBe(false);
  });
});

describe.each([["acabado", "vincular_oc_p_acabado"], ["importado", "vincular_oc_importado"]] as const)("seção 'OC vinculada' (%s) — Desvincular OC com o item recebido", (familia, rpc) => {
  it("recebido: botão em CINZA, com o motivo no title e À VISTA no 'i' (InfoHover); clicar não chama o banco", async () => {
    secao(familia, ocDoProduto("recebido"));
    const b = botao("Desvincular OC")!;
    expect(b.disabled).toBe(true);
    expect(b.title).toBe(TEXTO_ITEM_RECEBIDO_PRODUTO);
    expect(dica(), "o 'i' do motivo").not.toBeNull();
    act(() => { dica()!.click(); });
    await esperar(30);
    expect(document.body.textContent).toContain(TEXTO_ITEM_RECEBIDO_PRODUTO);
    act(() => { b.click(); });
    await esperar();
    expect(est.rpcs.filter(([n]) => n === rpc)).toEqual([]);
    expect(botao("Fazer pedido")).toBeUndefined();
  });

  it("recebido E produto lacrado com peça pedida: só o motivo do RECEBIDO (vem antes; reabrir o lacrado não adianta)", async () => {
    secao(familia, ocDoProduto("recebido"), { lacre: LACRE });
    const b = botao("Desvincular OC")!;
    expect(b.disabled).toBe(true);
    expect(b.title).toBe(TEXTO_ITEM_RECEBIDO_PRODUTO);
    expect(b.title).not.toBe(MOTIVO_LACRADO_NAO_SAI_DA_OC);
    expect(document.querySelector('[data-testid="oc-vinculada-lacrado"]')).toBeNull();
    expect(document.body.textContent).not.toContain(MOTIVO_LACRADO_NAO_SAI_DA_OC);
  });

  it("encomendado: livre, sem 'i' de motivo, e desvincula como sempre", async () => {
    secao(familia, ocDoProduto("encomendado"));
    const b = botao("Desvincular OC")!;
    expect(b.disabled).toBe(false);
    expect(b.title).toBe("");
    expect(dica()).toBeNull();
    act(() => { b.click(); });
    await esperar(10);
    expect(est.rpcs).toContainEqual([rpc, { _oc_id: "oc1", _produto_id: null }]);
  });

  it("encomendado e lacrado com peça pedida: continua o motivo do LACRADO (nada mudou), sem o 'i' do recebido", async () => {
    secao(familia, ocDoProduto("encomendado"), { lacre: LACRE });
    const b = botao("Desvincular OC")!;
    expect(b.disabled).toBe(true);
    expect(b.title).toBe(MOTIVO_LACRADO_NAO_SAI_DA_OC);
    expect(document.querySelector('[data-testid="oc-vinculada-lacrado"]')!.textContent).toBe(MOTIVO_LACRADO_NAO_SAI_DA_OC);
    expect(dica()).toBeNull();
  });

  it("tela com o status VELHO (o item foi recebido agora): o banco recusa, a frase é a do recebido e o cache é refeito para o botão vir travado", async () => {
    est.rpcErro = { code: "P0001", message: "item_recebido_produto" };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const inval = vi.spyOn(qc, "invalidateQueries");
    secao(familia, ocDoProduto("encomendado"), {}, qc);
    act(() => { botao("Desvincular OC")!.click(); });
    await esperar(20);
    expect(vi.mocked(toast.error)).toHaveBeenCalledWith(TEXTO_ITEM_RECEBIDO_PRODUTO);
    const chaves = inval.mock.calls.map((c) => JSON.stringify((c[0] as any)?.queryKey));
    expect(chaves).toContain(JSON.stringify(familia === "acabado" ? ["produtos-acabados"] : ["produtos-importados"]));
  });

  it("OC de vários produtos com o item RECEBIDO: sem botão e a frase do recebido no lugar de 'Abra a OC para tirar o produto.' (nenhuma frase manda abrir a OC para tirar)", async () => {
    secao(familia, ocDoProduto("recebido", { nProdutos: 3 }));
    expect(botao("Desvincular OC")).toBeUndefined();
    expect(document.querySelector('[data-testid="oc-vinculada-recebido-na-oc"]')!.textContent).toBe(TEXTO_ITEM_RECEBIDO_PRODUTO);
    expect(document.querySelector('[data-testid="oc-vinculada-abra-a-oc"]')).toBeNull();
    expect(document.body.textContent).not.toContain("Abra a OC para tirar o produto.");
    expect(document.body.textContent).not.toContain("Para tirar da OC, abra a OC");
  });

  it("OC de vários produtos com o item ENCOMENDADO: como sempre ('Abra a OC para tirar o produto.' e 'Para tirar da OC, abra a OC…')", async () => {
    secao(familia, ocDoProduto("encomendado", { nProdutos: 3 }));
    expect(botao("Desvincular OC")).toBeUndefined();
    expect(document.querySelector('[data-testid="oc-vinculada-abra-a-oc"]')!.textContent).toBe("Abra a OC para tirar o produto.");
    expect(document.querySelector('[data-testid="oc-vinculada-recebido-na-oc"]')).toBeNull();
    expect(document.body.textContent).toContain("Para tirar da OC, abra a OC");
  });

  it("M3 da T16: o cache é refeito pelo CÓDIGO do erro (`P0001 item_recebido_produto`), não pela frase traduzida: a frase PT sozinha (o MESMO P0001, mas a mensagem sem o código `item_recebido_produto`) mostra o toast e não refaz", async () => {
    est.rpcErro = { code: "P0001", message: TEXTO_ITEM_RECEBIDO_PRODUTO };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const inval = vi.spyOn(qc, "invalidateQueries");
    secao(familia, ocDoProduto("encomendado"), {}, qc);
    act(() => { botao("Desvincular OC")!.click(); });
    await esperar(20);
    expect(vi.mocked(toast.error)).toHaveBeenCalledWith(TEXTO_ITEM_RECEBIDO_PRODUTO);
    expect(inval).not.toHaveBeenCalled();
  });
});

describe("ehRecusaItemRecebidoProduto / ehRecusaExcluirProdutoComOcOuGradeReal — reconhecem pelo CÓDIGO do erro", () => {
  it("item_recebido_produto: só P0001 com o código ASCII (direto ou dentro de `error`); a frase traduzida e outros códigos não contam", () => {
    expect(ehRecusaItemRecebidoProduto({ code: "P0001", message: "item_recebido_produto" })).toBe(true);
    expect(ehRecusaItemRecebidoProduto({ error: { code: "P0001", message: "item_recebido_produto" } })).toBe(true);
    expect(ehRecusaItemRecebidoProduto({ code: "P0001", message: "item_recebido_produto: detalhe" })).toBe(true);
    expect(ehRecusaItemRecebidoProduto({ code: "P0001", message: TEXTO_ITEM_RECEBIDO_PRODUTO })).toBe(false);
    expect(ehRecusaItemRecebidoProduto({ code: "42501", message: "item_recebido_produto" })).toBe(false);
    expect(ehRecusaItemRecebidoProduto({ code: "P0001", message: "item_recebido_produtos_x" })).toBe(false);
    expect(ehRecusaItemRecebidoProduto(null)).toBe(false);
  });
  it("excluir produto: `produto_com_grade_real` e 'Desvincule a OC X antes de excluir.' (P0001) contam; lacre, outro P0001 e outro código não", () => {
    expect(ehRecusaExcluirProdutoComOcOuGradeReal({ code: "P0001", message: "produto_com_grade_real", hint: "Blusa" })).toBe(true);
    expect(ehRecusaExcluirProdutoComOcOuGradeReal({ error: { code: "P0001", message: "produto_com_grade_real" } })).toBe(true);
    expect(ehRecusaExcluirProdutoComOcOuGradeReal({ code: "P0001", message: "Desvincule a OC BELDIV-00123 antes de excluir." })).toBe(true);
    expect(ehRecusaExcluirProdutoComOcOuGradeReal({ code: "P0001", message: "Desvincule a OC sem número antes de excluir." })).toBe(true);
    expect(ehRecusaExcluirProdutoComOcOuGradeReal({ code: "42501", message: "lacrado_card_excluir" })).toBe(false);
    expect(ehRecusaExcluirProdutoComOcOuGradeReal({ code: "P0001", message: "Produto não encontrado" })).toBe(false);
    expect(ehRecusaExcluirProdutoComOcOuGradeReal({ code: "P0002", message: "produto_com_grade_real" })).toBe(false);
    expect(ehRecusaExcluirProdutoComOcOuGradeReal(undefined)).toBe(false);
  });
});

describe("Produto Acabado — 'Limpar card' e a nota 'identidade travada' com OC (T18)", () => {
  const limpar = () => botao("Limpar card")!;
  it("item RECEBIDO: 'Limpar card' em cinza com a frase do recebido (sem 'desvincule')", () => {
    const c = montarPA({ modelo_id: null, oc: ocDoProduto("recebido") });
    abrirMenu(c);
    expect(limpar().disabled).toBe(true);
    expect(limpar().title).toBe(TEXTO_ITEM_RECEBIDO_PRODUTO);
    expect(limpar().title).not.toMatch(/desvincul/i);
  });
  it("item ENCOMENDADO: 'Limpar card' em cinza com 'Desvincule a OC antes de limpar' (como sempre)", () => {
    const c = montarPA({ modelo_id: null, oc: ocDoProduto("encomendado") });
    abrirMenu(c);
    expect(limpar().disabled).toBe(true);
    expect(limpar().title).toBe("Desvincule a OC antes de limpar");
  });
  it("sem OC e sem card: 'Limpar card' livre", () => {
    const c = montarPA({ modelo_id: null });
    abrirMenu(c);
    expect(limpar().disabled).toBe(false);
    expect(limpar().title).toBe("Zera os campos, mantendo o card vazio");
  });
  it.each([[1, "desvincule a OC para editar"], [3, "abra a OC e tire o produto dela para editar"]])("identidade travada com item ENCOMENDADO (%i produto(s) na OC): a instrução de sempre", (n, frase) => {
    montarPA({ oc: ocDoProduto("encomendado", { nProdutos: n }) });
    expect(document.body.textContent).toContain(`identidade travada (${frase})`);
    expect(document.querySelector('[data-testid="identidade-travada-recebido"]')).toBeNull();
  });
  it.each([1, 3])("identidade travada com item RECEBIDO (%i produto(s) na OC): a frase do recebido, nunca 'desvincule' nem 'tire o produto'", (n) => {
    montarPA({ oc: ocDoProduto("recebido", { nProdutos: n }) });
    expect(document.querySelector('[data-testid="identidade-travada-recebido"]')!.textContent).toBe(TEXTO_ITEM_RECEBIDO_PRODUTO);
    expect(document.body.textContent).toContain("identidade travada.");
    expect(document.body.textContent).not.toContain("desvincule a OC para editar");
    expect(document.body.textContent).not.toContain("tire o produto dela para editar");
  });
});

describe("Produto Importado — 'Limpar card' com OC (T18, rodada 1): a mesma guarda do Produto Acabado", () => {
  const limpar = () => botao("Limpar card")!;
  it("item RECEBIDO: 'Limpar card' em cinza com a frase do recebido (sem 'desvincule')", () => {
    const c = montarPI({ modelo_id: null, oc: ocDoProduto("recebido") });
    abrirMenu(c);
    expect(limpar().disabled).toBe(true);
    expect(limpar().title).toBe(TEXTO_ITEM_RECEBIDO_PRODUTO);
    expect(limpar().title).not.toMatch(/desvincul/i);
  });
  it("item ENCOMENDADO: 'Limpar card' em cinza com 'Desvincule a OC antes de limpar'", () => {
    const c = montarPI({ modelo_id: null, oc: ocDoProduto("encomendado") });
    abrirMenu(c);
    expect(limpar().disabled).toBe(true);
    expect(limpar().title).toBe("Desvincule a OC antes de limpar");
  });
  it("sem OC e sem card: 'Limpar card' livre; com card: em cinza ('Este produto já tem card', como sempre)", () => {
    const c = montarPI({ modelo_id: null });
    abrirMenu(c);
    expect(limpar().disabled).toBe(false);
    expect(limpar().title).toBe("Zera os campos, mantendo o card vazio");
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    const c2 = montarPI({ modelo_id: "m1" });
    abrirMenu(c2);
    expect(limpar().disabled).toBe(true);
    expect(limpar().title).toBe("Este produto já tem card");
  });
});

describe("Produto Acabado — diálogo 'Excluir produto?' com OC", () => {
  it("item RECEBIDO: a frase da grade real, sem o botão Excluir e sem mandar desvincular", () => {
    abrirDialogoExcluir(montarPA({ oc: ocDoProduto("recebido") }));
    const d = dialogoExcluir()!;
    expect(d.textContent).toContain(TEXTO_PRODUTO_COM_GRADE_REAL);
    expect(d.textContent).not.toMatch(/desvincul/i);
    expect(botaoConfirmarExcluir()).toBeUndefined();
    expect(d.querySelector('[data-testid="excluir-produto-recebido"]')).not.toBeNull();
  });
  it("item ENCOMENDADO: a frase de sempre (desvincule antes) e também sem o botão Excluir", () => {
    abrirDialogoExcluir(montarPA({ oc: ocDoProduto("encomendado") }));
    const d = dialogoExcluir()!;
    expect(d.textContent).toContain("Este produto tem a OC BELDIV-00123 vinculada — desvincule antes");
    expect(d.textContent).not.toContain(TEXTO_PRODUTO_COM_GRADE_REAL);
    expect(botaoConfirmarExcluir()).toBeUndefined();
  });
  it("sem OC: o diálogo de sempre, com o botão Excluir", () => {
    abrirDialogoExcluir(montarPA());
    expect(dialogoExcluir()!.textContent).toContain("Esta ação não pode ser desfeita. O produto e suas variantes serão removidos.");
    expect(botaoConfirmarExcluir()).toBeTruthy();
  });
});

describe("Excluir produto recusado pelo banco por grade real / OC (tela velha) — a lista é relida (M6 da T16)", () => {
  it.each([
    ["produto_com_grade_real", { code: "P0001", message: "produto_com_grade_real", hint: "Blusa" }],
    ["Desvincule a OC … antes de excluir.", { code: "P0001", message: "Desvincule a OC BELDIV-00123 antes de excluir." }],
  ])("Produto Acabado, recusa '%s': refaz o cache dos produtos", async (_n, erro) => {
    est.rpcErro = erro;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const inval = vi.spyOn(qc, "invalidateQueries");
    abrirDialogoExcluir(montarPA({}, qc)); // tela velha: sem OC na tela, então o botão Excluir existe
    act(() => { botaoConfirmarExcluir()!.click(); });
    await esperar(20);
    expect(est.rpcs.map(([n]) => n)).toContain("excluir_produto_acabado");
    expect(inval.mock.calls.map((c) => JSON.stringify((c[0] as any)?.queryKey))).toContain(JSON.stringify(["produtos-acabados"]));
  });
  it("Produto Acabado, erro que NÃO é de OC/grade real (ex.: rede): não refaz o cache à toa", async () => {
    est.rpcErro = { code: "PGRST000", message: "falha de rede" };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const inval = vi.spyOn(qc, "invalidateQueries");
    abrirDialogoExcluir(montarPA({}, qc));
    act(() => { botaoConfirmarExcluir()!.click(); });
    await esperar(20);
    expect(inval.mock.calls.map((c) => JSON.stringify((c[0] as any)?.queryKey))).not.toContain(JSON.stringify(["produtos-acabados"]));
  });
  it("Produto Importado (Sheet): o onError do Excluir usa o mesmo reconhecedor e relê `produtos-importados` (leitura da fonte: o Sheet inteiro é pesado demais para montar aqui)", () => {
    const fonte = readFileSync("src/components/produto-importado/ProdutoImportadoSheet.tsx", "utf8");
    const onError = fonte.slice(fonte.indexOf("const excluirMut = useMutation"), fonte.indexOf("const removeDraft"));
    expect(onError).toContain("ehRecusaExcluirProdutoComOcOuGradeReal(e)");
    expect(onError).toContain("ehRecusaExcluirCardLacrado(e)");
    expect(onError).toMatch(/void qc\.invalidateQueries\(\{ queryKey: \["produtos-importados", colecaoId\] \}\)/);
  });
});

describe("Produto Importado — diálogo 'Excluir produto?' com OC", () => {
  it("item RECEBIDO: a frase da grade real e sem o botão Excluir (a frase crua do banco não chega à pessoa)", () => {
    const onExcluir = vi.fn();
    abrirDialogoExcluir(montarPI({ oc: ocDoProduto("recebido") }, onExcluir));
    const d = dialogoExcluir()!;
    expect(d.textContent).toContain(TEXTO_PRODUTO_COM_GRADE_REAL);
    expect(d.textContent).not.toMatch(/desvincul/i);
    expect(botaoConfirmarExcluir()).toBeUndefined();
    expect(onExcluir).not.toHaveBeenCalled();
  });
  it("item ENCOMENDADO ou sem OC: o diálogo de sempre, com o Excluir (o banco confere de novo)", () => {
    const onExcluir = vi.fn();
    abrirDialogoExcluir(montarPI({ oc: ocDoProduto("encomendado") }, onExcluir));
    expect(dialogoExcluir()!.textContent).toContain("Esta ação remove o produto e suas variantes/etapas. Não pode ser desfeita.");
    expect(dialogoExcluir()!.textContent).not.toContain(TEXTO_PRODUTO_COM_GRADE_REAL);
    act(() => { botaoConfirmarExcluir()!.click(); });
    expect(onExcluir).toHaveBeenCalledTimes(1);
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    const onExcluir2 = vi.fn();
    abrirDialogoExcluir(montarPI({ oc: null }, onExcluir2));
    act(() => { botaoConfirmarExcluir()!.click(); });
    expect(onExcluir2).toHaveBeenCalledTimes(1);
  });
});

describe("Excluir CARD com produto em OC — a frase do dono não muda", () => {
  it("a lista de cards só conhece o nº da OC (não o status do item): a frase exata do dono segue igual", () => {
    expect(textoCardComOc("123")).toBe("Este card tem produto em pedido de compra (OC nº 123). Para excluir o card, tire antes o produto da OC.");
  });
});
