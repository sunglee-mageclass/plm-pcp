// @vitest-environment happy-dom
// Lacrado (dez/2026) × produto COMPRADO (Produto Acabado e Produto Importado) — RENDER real dos 2 cards. Produto lacrado trava SÓ a grade: Qtd total, proporção (peso por tamanho), qtd por cor,
// "Redistribuir por peso", "Aplicar ao modelo", trocar/tirar a cor que tem qtd e "Distribuir por loja" (abre só leitura). Fornecedor, preço, composição, peso (PA) etc. seguem livres.
// ⚠️ "Fazer pedido" e a seleção em lote (checkbox) CONTINUAM HABILITADOS: pedir um produto lacrado é permitido (a OC do comprado é a outra metade desta frente).
// Molde: foto-hierarquia-produto-card-render.test.ts + produto-card-distribuir.test.ts.
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const capturado = vi.hoisted(() => ({ dialog: null as null | { readOnly: boolean; motivoSoLeitura: string } }));

vi.mock("@/integrations/supabase/client", () => {
  const resultado = { data: [], error: null };
  const cadeia: any = new Proxy(function () {}, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => unknown) => Promise.resolve(resultado).then(res) : cadeia),
    apply: () => cadeia,
  });
  return { supabase: { from: () => cadeia, rpc: () => cadeia, auth: { getSession: async () => ({ data: { session: null } }) }, channel: () => cadeia, removeChannel: () => {}, storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) } } };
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
  DistribuirPorLojaDialog: (p: { readOnly: boolean; motivoSoLeitura: string }) => {
    capturado.dialog = { readOnly: p.readOnly, motivoSoLeitura: p.motivoSoLeitura };
    return createElement("div", { "data-testid": "dist-tabela" });
  },
}));

const { ProdutoCard } = await import("@/components/produto-acabado/ProdutoCard");
const { ProdutoImportadoCard } = await import("@/components/produto-importado/ProdutoImportadoCard");
const { emptyDraft } = await import("@/components/produto-importado/shared");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

const LACRE = { lacrado: true, em: "2026-12-18T12:00:00Z", porNome: "Bia" };
const TEXTO = "Grade travada: produto lacrado por Bia. Para mudar a grade, reabra o lacrado.";
const TEXTO_COR = "Esta cor tem quantidade lacrada. Para tirar a cor, reabra o lacrado.";
// Cor 1 com 10 peças (lacrada), cor 2 sem peça (pode trocar/sair).
const VARIANTES = [
  { ordem: 1, cor_id: "c-azul", cor_apelido_id: null, peso: 1, qtd: 10, _touched: false },
  { ordem: 2, cor_id: "c-rosa", cor_apelido_id: null, peso: 1, qtd: 0, _touched: false },
];

let desmontar: Array<() => void> = [];
afterEach(() => { desmontar.forEach((f) => f()); desmontar = []; capturado.dialog = null; });

function montar(el: ReturnType<typeof createElement>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, el)); });
  desmontar.push(() => { act(() => { root.unmount(); }); container.remove(); });
  return container;
}
const campo = (c: HTMLElement, sufixo: string) => c.querySelector(`[data-colab-path$="${sufixo}"]`) as HTMLInputElement | HTMLButtonElement | null;
const faixaLacre = (c: HTMLElement) => c.querySelector('[data-testid="aviso-grade-lacrada"]')?.textContent ?? null;
const botaoComTexto = (c: ParentNode, texto: string) => [...c.querySelectorAll("button")].find((b) => b.textContent?.includes(texto)) as HTMLButtonElement | undefined;
const botoesComTitulo = (c: HTMLElement, titulo: string) => [...c.querySelectorAll("button")].filter((b) => b.getAttribute("title") === titulo) as HTMLButtonElement[];
const gatilhoDist = (c: HTMLElement) => [...c.querySelectorAll('[role="button"]')].find((e) => e.textContent?.includes("Distribuir por loja")) as HTMLElement | undefined;
function abrirSecoes(c: HTMLElement) {
  // Radix: cada AccordionTrigger é um <button> dentro de <h3>; os Select também têm aria-expanded, por isso o filtro pelo h3.
  // Um `act` por clique: no Importado o Accordion é controlado (`secoesAbertas`) e cliques no MESMO lote partem do mesmo valor antigo (só o último vale).
  const gatilhos = [...c.querySelectorAll("h3 > button")].filter((b) => b.getAttribute("aria-expanded") === "false") as HTMLButtonElement[];
  gatilhos.forEach((b) => { act(() => { b.click(); }); });
}
function digitar(el: HTMLInputElement, valor: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => { setter.call(el, valor); el.dispatchEvent(new Event("input", { bubbles: true })); });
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
function montarPA(over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  return montar(createElement(ProdutoCard as any, {
    produto: produtoPA(over), onChange: () => {}, open: true, onToggleOpen: () => {},
    grupos: [{ id: "g1", nome: "Camisas" }], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [],
    cores: [{ id: "c-azul", nome: "Azul" }, { id: "c-rosa", nome: "Rosa" }], coresApelido: [], empresas: [], tamanhos: ["P", "M", "G"], colecaoNome: null,
    linhasMarkup: {}, onSalvarProduto: async () => {}, onCardCriado: () => {}, onOcVinculada: () => {}, onFazerPedido: () => {},
    onExcluido: () => {}, onLimpo: () => {}, ...extra,
  }));
}

describe("ProdutoCard (Produto Acabado) — produto LACRADO trava SÓ a grade", () => {
  it("aberto: sem faixa e tudo da grade habilitado", () => {
    const c = montarPA();
    expect(faixaLacre(c)).toBeNull();
    for (const s of [":qtd-total", ":grade-prop:P", ":var-qtd:1", ":var-qtd:2", ":var-cor:1"]) expect(campo(c, s)!.disabled, s).toBe(false);
    expect(botaoComTexto(c, "Redistribuir por peso")!.disabled).toBe(false);
  });

  it("lacrado: faixa com o texto e o nome; Qtd total, proporção, qtd por cor e Redistribuir desabilitados", () => {
    const c = montarPA({ modeloLacre: LACRE });
    expect(faixaLacre(c)).toBe(TEXTO);
    for (const s of [":qtd-total", ":grade-prop:P", ":grade-prop:M", ":var-qtd:1", ":var-qtd:2"]) expect(campo(c, s)!.disabled, s).toBe(true);
    expect(botaoComTexto(c, "Redistribuir por peso")!.disabled).toBe(true);
  });

  it("lacrado sem nome de quem fechou: texto sem 'por'", () => {
    const c = montarPA({ modeloLacre: { lacrado: true, em: null, porNome: null } });
    expect(faixaLacre(c)).toBe("Grade travada: produto lacrado. Para mudar a grade, reabra o lacrado.");
  });

  it("lacrado: a cor COM qtd não troca nem sai (com o motivo); a cor SEM qtd troca e sai; 'Adicionar variante' segue livre", () => {
    const c = montarPA({ modeloLacre: LACRE });
    expect(campo(c, ":var-cor:1")!.disabled).toBe(true);
    expect(campo(c, ":var-cor:2")!.disabled).toBe(false);
    const comMotivo = botoesComTitulo(c, TEXTO_COR);
    expect(comMotivo).toHaveLength(1); // só a lixeira da cor 1
    expect(comMotivo[0].disabled).toBe(true);
    const lixeiras = [...c.querySelectorAll("button")].filter((b) => b.className.includes("hover:text-destructive") && b.querySelector("svg")) as HTMLButtonElement[];
    expect(lixeiras.filter((b) => !b.disabled)).toHaveLength(1); // a da cor 2 (sem qtd) segue livre
    expect(botaoComTexto(c, "Adicionar variante")!.disabled).toBe(false);
  });

  it("lacrado: o resto do card segue editável — digitar a REF do fornecedor chega ao onChange SEM mexer na grade", () => {
    const chamadas: any[] = [];
    const c = montarPA({ modeloLacre: LACRE }, { onChange: (p: unknown) => chamadas.push(p) });
    const refForn = campo(c, ":ref-forn") as HTMLInputElement;
    expect(refForn.disabled).toBe(false);
    digitar(refForn, "ABC-1");
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].ref_fornecedor).toBe("ABC-1");
    expect(chamadas[0].qtd_total).toBe(10);
    expect(chamadas[0].grade_proporcao).toEqual({ P: 1, M: 1, G: 1 });
    expect(chamadas[0].variantes.map((v: any) => v.qtd)).toEqual([10, 0]);
  });

  it("lacrado: 'Fazer pedido deste produto' e a seleção em lote (checkbox) CONTINUAM habilitados", () => {
    const pedidos: number[] = [];
    const c = montarPA({ modeloLacre: LACRE }, { onFazerPedido: () => pedidos.push(1), onToggleSelect: () => {}, selected: false });
    const caixa = c.querySelector('button[role="checkbox"]') as HTMLButtonElement;
    expect(caixa).toBeTruthy();
    expect(caixa.disabled).toBe(false);
    abrirSecoes(c);
    const fazer = botaoComTexto(c, "Fazer pedido deste produto")!;
    expect(fazer, "o botão Fazer pedido tem de existir (seção '3 · OC vinculada' aberta)").toBeTruthy();
    expect(fazer.disabled).toBe(false);
    act(() => { fazer.click(); });
    expect(pedidos).toHaveLength(1);
  });

  it("lacrado: 'Aplicar ao modelo' (menu ⋯) desabilitado com o motivo; aberto = habilitado", () => {
    const c = montarPA({ modeloLacre: LACRE });
    act(() => { (c.querySelector('[aria-label="Mais ações"]') as HTMLElement).click(); });
    const aplicar = botaoComTexto(document.body, "Aplicar ao modelo")!;
    expect(aplicar.disabled).toBe(true);
    expect(aplicar.title).toContain("lacrado");
  });

  it("aberto: 'Aplicar ao modelo' habilitado", () => {
    const c = montarPA();
    act(() => { (c.querySelector('[aria-label="Mais ações"]') as HTMLElement).click(); });
    expect(botaoComTexto(document.body, "Aplicar ao modelo")!.disabled).toBe(false);
  });

  it("lacrado: 'Distribuir por loja' abre SÓ LEITURA, com o texto do lacre; aberto abre editável", () => {
    const c = montarPA({ modeloLacre: LACRE });
    act(() => { gatilhoDist(c)!.click(); });
    expect(capturado.dialog).toEqual({ readOnly: true, motivoSoLeitura: TEXTO });
  });

  it("aberto: 'Distribuir por loja' abre editável", () => {
    const c = montarPA();
    act(() => { gatilhoDist(c)!.click(); });
    expect(capturado.dialog?.readOnly).toBe(false);
  });
});

// ───────────────────────────────── Produto Importado ─────────────────────────────────
function montarPI(over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  return montar(createElement(ProdutoImportadoCard as any, {
    draft: {
      ...emptyDraft("c1", "s1"), id: "p1", rev: 1, nome: "Blusa", modelo_id: "m1", ref: "REF1",
      grade_proporcao: { P: 1, M: 1, G: 1 }, qtd_total: 10, valor_unitario_m1: 10, cotacao_ref: 5, cotacao_final: 5, linhaId: "l1", linhaIdBase: "l1",
      variantes: VARIANTES.map((v) => ({ ...v })), ...over,
    },
    onChange: () => {}, open: true, onToggleOpen: () => {},
    grupos: [], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [],
    cores: [{ id: "c-azul", nome: "Azul" }, { id: "c-rosa", nome: "Rosa" }], coresApelido: [], empresas: [], tamanhos: ["P", "M", "G"],
    onExcluir: () => {}, onFazerPedido: () => {}, ...extra,
  }));
}

describe("ProdutoImportadoCard — produto LACRADO trava SÓ a grade", () => {
  it("aberto: sem faixa e tudo da grade habilitado", () => {
    const c = montarPI();
    abrirSecoes(c);
    expect(faixaLacre(c)).toBeNull();
    for (const s of [":qtd-total", ":grade-prop:P", ":var-qtd:1", ":var-qtd:2", ":var-peso:1", ":var-cor:1"]) expect(campo(c, s)!.disabled, s).toBe(false);
  });

  it("lacrado: faixa com o texto; Quantidade total, proporção, peso e qtd por cor desabilitados", () => {
    const c = montarPI({ modeloLacre: LACRE });
    abrirSecoes(c);
    expect(faixaLacre(c)).toBe(TEXTO);
    for (const s of [":qtd-total", ":grade-prop:P", ":grade-prop:G", ":var-qtd:1", ":var-qtd:2", ":var-peso:1", ":var-peso:2"]) expect(campo(c, s)!.disabled, s).toBe(true);
  });

  it("lacrado: a cor COM qtd não troca nem sai (com o motivo); a cor SEM qtd troca e sai", () => {
    const c = montarPI({ modeloLacre: LACRE });
    abrirSecoes(c);
    expect(campo(c, ":var-cor:1")!.disabled).toBe(true);
    expect(campo(c, ":var-cor:2")!.disabled).toBe(false);
    const comMotivo = botoesComTitulo(c, TEXTO_COR);
    expect(comMotivo).toHaveLength(1);
    expect(comMotivo[0].disabled).toBe(true);
    const lixeiras = [...c.querySelectorAll("button")].filter((b) => b.className.includes("hover:text-destructive") && b.querySelector("svg")) as HTMLButtonElement[];
    expect(lixeiras.filter((b) => !b.disabled).length).toBeGreaterThanOrEqual(1);
  });

  it("lacrado: o resto do card segue editável — digitar a REF do fornecedor chega ao onChange SEM mexer na grade", () => {
    const chamadas: any[] = [];
    const c = montarPI({ modeloLacre: LACRE }, { onChange: (p: unknown) => chamadas.push(p) });
    abrirSecoes(c);
    const refForn = campo(c, ":ref-forn") as HTMLInputElement;
    expect(refForn, "campo REF do fornecedor").toBeTruthy();
    expect(refForn.disabled).toBe(false);
    digitar(refForn, "ABC-1");
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].ref_fornecedor).toBe("ABC-1");
    expect(chamadas[0].qtd_total).toBeUndefined();
    expect(chamadas[0].grade_proporcao).toBeUndefined();
    expect(chamadas[0].variantes).toBeUndefined();
  });

  it("lacrado: 'Fazer pedido deste produto' e a seleção em lote (checkbox) CONTINUAM habilitados", () => {
    const pedidos: number[] = [];
    const c = montarPI({ modeloLacre: LACRE }, { onFazerPedido: () => pedidos.push(1), onToggleSelect: () => {}, selected: false });
    const caixa = c.querySelector('button[role="checkbox"]') as HTMLButtonElement;
    expect(caixa).toBeTruthy();
    expect(caixa.disabled).toBe(false);
    abrirSecoes(c);
    const fazer = botaoComTexto(c, "Fazer pedido deste produto")!;
    expect(fazer, "o botão Fazer pedido tem de existir (seção aberta)").toBeTruthy();
    expect(fazer.disabled).toBe(false);
    act(() => { fazer.click(); });
    expect(pedidos).toHaveLength(1);
  });

  it("lacrado: 'Distribuir por loja' abre SÓ LEITURA, com o texto do lacre; aberto abre editável", () => {
    const c = montarPI({ modeloLacre: LACRE });
    abrirSecoes(c);
    act(() => { gatilhoDist(c)!.click(); });
    expect(capturado.dialog).toEqual({ readOnly: true, motivoSoLeitura: TEXTO });
    desmontar.forEach((f) => f()); desmontar = []; capturado.dialog = null;
    const c2 = montarPI();
    abrirSecoes(c2);
    act(() => { gatilhoDist(c2)!.click(); });
    expect(capturado.dialog?.readOnly).toBe(false);
  });
});
