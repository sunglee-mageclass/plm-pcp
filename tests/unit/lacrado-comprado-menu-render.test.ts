// @vitest-environment happy-dom
// Menu "Mais ações" dos 2 cards de produto COMPRADO (ProdutoCard = Acabado, ProdutoImportadoCard) — RENDER real.
//   • LACRADO: "Excluir produto" vem desabilitado com o motivo ("Produto fechado: reabra o lacrado para excluir"), o MESMO texto do card lacrado; o banco recusa de qualquer jeito
//     (`lacrado_card_excluir`, 42501, migration 20261231510000 item D) e, se o lacre chegar DEPOIS de a tela abrir, a recusa vira a frase em português, o diálogo fecha e a lista é relida.
//   • LEITOR (página só-leitura): o popover abre num Portal, FORA do fieldset de leitura — Criar card, Limpar card e Excluir produto têm de vir desabilitados
//     com "Você só tem permissão para ver" (o servidor já recusa por `_seg_exige_pagina`; isto é só a tela).
// Molde: lacrado-comprado-render.test.ts.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const est = vi.hoisted(() => ({ rpcErro: null as null | Record<string, unknown>, rpcs: [] as string[] }));

vi.mock("@/integrations/supabase/client", () => {
  const resultado = { data: [], error: null };
  const cadeia: any = new Proxy(function () {}, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => unknown) => Promise.resolve(resultado).then(res) : cadeia),
    apply: () => cadeia,
  });
  return {
    supabase: {
      from: () => cadeia,
      rpc: (nome: string) => { est.rpcs.push(nome); return Promise.resolve({ data: null, error: est.rpcErro }); },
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
const { emptyDraft } = await import("@/components/produto-importado/shared");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { ReadOnlyScope } = await import("@/components/RequirePermission");
const { toast } = await import("sonner");
const { TEXTO_EXCLUIR_LACRADO, TEXTO_SO_LEITURA } = await import("@/lib/lacrado-excluir");

const LACRE = { lacrado: true, em: "2026-12-18T12:00:00Z", porNome: "Bia" };
const VARIANTES = [
  { ordem: 1, cor_id: "c-azul", cor_apelido_id: null, peso: 1, qtd: 10, _touched: false },
  { ordem: 2, cor_id: "c-rosa", cor_apelido_id: null, peso: 1, qtd: 0, _touched: false },
];

let desmontar: Array<() => void> = [];
beforeEach(() => { est.rpcErro = null; est.rpcs = []; vi.mocked(toast.error).mockClear(); });
afterEach(() => { desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = ""; });

function montar(el: ReturnType<typeof createElement>, o: { leitor?: boolean; qc?: InstanceType<typeof QueryClient> } = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const qc = o.qc ?? new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const arvore = o.leitor ? createElement(ReadOnlyScope, { value: true }, el) : el;
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, arvore)); });
  desmontar.push(() => { act(() => { root.unmount(); }); container.remove(); });
  return container;
}
const abrirMenu = (c: HTMLElement) => { act(() => { (c.querySelector('[aria-label="Mais ações"]') as HTMLElement).click(); }); };
const botao = (texto: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim().includes(texto)) as HTMLButtonElement | undefined;
const esperar = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); await Promise.resolve(); }); };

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
function montarPA(over: Record<string, unknown> = {}, o: { leitor?: boolean; qc?: InstanceType<typeof QueryClient> } = {}) {
  return montar(createElement(ProdutoCard as any, {
    produto: produtoPA(over), onChange: () => {}, open: true, onToggleOpen: () => {},
    grupos: [{ id: "g1", nome: "Camisas" }], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [],
    cores: [{ id: "c-azul", nome: "Azul" }, { id: "c-rosa", nome: "Rosa" }], coresApelido: [], empresas: [], tamanhos: ["P", "M", "G"], colecaoNome: null,
    linhasMarkup: {}, onSalvarProduto: async () => {}, onCardCriado: () => {}, onOcVinculada: () => {}, onFazerPedido: () => {},
    onExcluido: () => {}, onLimpo: () => {},
  }), o);
}
function montarPI(over: Record<string, unknown> = {}, o: { leitor?: boolean } = {}) {
  return montar(createElement(ProdutoImportadoCard as any, {
    draft: {
      ...emptyDraft("c1", "s1"), id: "p1", rev: 1, nome: "Blusa", modelo_id: "m1", ref: "REF1",
      grade_proporcao: { P: 1, M: 1, G: 1 }, qtd_total: 10, valor_unitario_m1: 10, cotacao_ref: 5, cotacao_final: 5, linhaId: "l1", linhaIdBase: "l1",
      variantes: VARIANTES.map((v) => ({ ...v })), ...over,
    },
    onChange: () => {}, open: true, onToggleOpen: () => {},
    grupos: [], categorias: [], subcats1: [], subcats2: [], categoriasTecido: [], materiaisAviamento: [],
    cores: [{ id: "c-azul", nome: "Azul" }, { id: "c-rosa", nome: "Rosa" }], coresApelido: [], empresas: [], tamanhos: ["P", "M", "G"],
    onExcluir: () => {}, onFazerPedido: () => {}, onLimpar: () => {},
  }), o);
}

describe("ProdutoCard (Produto Acabado) — menu Mais ações", () => {
  it("lacrado: 'Excluir produto' desabilitado com o MESMO motivo do card lacrado; card aberto = habilitado e sem motivo", () => {
    abrirMenu(montarPA({ modeloLacre: LACRE }));
    expect(botao("Excluir produto")!.disabled).toBe(true);
    expect(botao("Excluir produto")!.title).toBe(TEXTO_EXCLUIR_LACRADO);
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    abrirMenu(montarPA());
    expect(botao("Excluir produto")!.disabled).toBe(false);
    expect(botao("Excluir produto")!.title).toBe("");
  });

  it("LEITOR: Criar card, Limpar card e Excluir produto desabilitados com 'Você só tem permissão para ver'; quem edita segue habilitado", () => {
    // sem card (Criar card e Limpar card só valem sem card): o ÚNICO motivo de estarem desabilitados é a leitura
    abrirMenu(montarPA({ modelo_id: null }, { leitor: true }));
    for (const t of ["Criar card em Planejamento", "Limpar card", "Excluir produto"]) {
      expect(botao(t)!.disabled, t).toBe(true);
      expect(botao(t)!.title, t).toBe(TEXTO_SO_LEITURA);
    }
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    // com card: o "Aplicar ao modelo" não existe mais (E2) — nem para o leitor, nem para quem edita
    abrirMenu(montarPA({}, { leitor: true }));
    expect(botao("Aplicar ao modelo")).toBeUndefined();
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    // quem edita: nada disso
    abrirMenu(montarPA({ modelo_id: null }));
    for (const t of ["Criar card em Planejamento", "Limpar card", "Excluir produto"]) expect(botao(t)!.disabled, t).toBe(false);
  });

  it("LEITOR e lacrado: o motivo é o da leitura (nada do menu vale para quem só lê)", () => {
    abrirMenu(montarPA({ modeloLacre: LACRE }, { leitor: true }));
    expect(botao("Excluir produto")!.title).toBe(TEXTO_SO_LEITURA);
  });

  it("o lacre chega DEPOIS de a tela abrir: a recusa do banco vira a frase em português, o diálogo fecha e a lista de produtos é relida", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const inval = vi.spyOn(qc, "invalidateQueries");
    est.rpcErro = { code: "42501", message: "lacrado_card_excluir", details: "Bia", hint: "Blusa" };
    abrirMenu(montarPA({}, { qc }));
    act(() => { botao("Excluir produto")!.click(); });
    const confirmar = [...document.body.querySelectorAll('[role="alertdialog"] button')].find((b) => b.textContent?.trim() === "Excluir") as HTMLButtonElement;
    expect(confirmar, "diálogo 'Excluir produto?' aberto").toBeTruthy();
    act(() => { confirmar.click(); });
    await esperar();
    expect(est.rpcs).toContain("excluir_produto_acabado");
    expect(vi.mocked(toast.error)).toHaveBeenCalledWith("Blusa: Este produto está fechado (Lacrado) por Bia. Reabra o lacrado para excluir.");
    expect(document.body.querySelector('[role="alertdialog"]'), "diálogo fechado").toBeNull();
    expect(inval.mock.calls.map((c) => JSON.stringify((c[0] as any)?.queryKey))).toContain(JSON.stringify(["produtos-acabados"]));
  });

  // T18 (M6 da T16): a recusa por OC vinculada ("Desvincule a OC …") e por grade real agora TAMBÉM relê a lista (tela velha) — coberto em `item-oc-recebido-telas.test.ts`. Aqui fica o que segue só com o aviso.
  it("outro erro ao excluir (ex.: falha de rede) segue só com o aviso: não relê a lista", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const inval = vi.spyOn(qc, "invalidateQueries");
    est.rpcErro = { code: "PGRST000", message: "falha de rede" };
    abrirMenu(montarPA({}, { qc }));
    act(() => { botao("Excluir produto")!.click(); });
    const confirmar = [...document.body.querySelectorAll('[role="alertdialog"] button')].find((b) => b.textContent?.trim() === "Excluir") as HTMLButtonElement;
    act(() => { confirmar.click(); });
    await esperar();
    expect(vi.mocked(toast.error)).toHaveBeenCalledTimes(1);
    expect(inval.mock.calls.map((c) => JSON.stringify((c[0] as any)?.queryKey))).not.toContain(JSON.stringify(["produtos-acabados"]));
  });
});

describe("ProdutoImportadoCard — menu Mais ações", () => {
  it("lacrado: 'Excluir produto' desabilitado com o MESMO motivo do card lacrado; card aberto = habilitado e sem motivo", () => {
    abrirMenu(montarPI({ modeloLacre: LACRE }));
    expect(botao("Excluir produto")!.disabled).toBe(true);
    expect(botao("Excluir produto")!.title).toBe(TEXTO_EXCLUIR_LACRADO);
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    abrirMenu(montarPI());
    expect(botao("Excluir produto")!.disabled).toBe(false);
    expect(botao("Excluir produto")!.title).toBe("");
  });

  it("LEITOR: Limpar card e Excluir produto desabilitados com 'Você só tem permissão para ver'; quem edita segue habilitado", () => {
    abrirMenu(montarPI({ modelo_id: null }, { leitor: true }));
    for (const t of ["Limpar card", "Excluir produto"]) {
      expect(botao(t)!.disabled, t).toBe(true);
      expect(botao(t)!.title, t).toBe(TEXTO_SO_LEITURA);
    }
    desmontar.forEach((f) => f()); desmontar = []; document.body.innerHTML = "";
    abrirMenu(montarPI({ modelo_id: null }));
    for (const t of ["Limpar card", "Excluir produto"]) expect(botao(t)!.disabled, t).toBe(false);
  });

  it("LEITOR e lacrado: o motivo é o da leitura", () => {
    abrirMenu(montarPI({ modeloLacre: LACRE }, { leitor: true }));
    expect(botao("Excluir produto")!.title).toBe(TEXTO_SO_LEITURA);
  });
});

describe("E2: os 2 cards de produto comprado não chamam mais o 'Aplicar ao modelo' (aposentado no banco)", () => {
  it("o código dos cards não tem a RPC `aplicar_produto_ao_modelo` nem o botão", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/components/produto-acabado/ProdutoCard.tsx", "src/components/produto-importado/ProdutoImportadoCard.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toContain("aplicar_produto_ao_modelo");
      // o texto do botão vinha numa linha e o `</button>` na outra: a busca antiga por "Aplicar ao modelo</" nunca achava nada (vácua). Esta pega o botão mesmo com a quebra de linha.
      expect(src, f).not.toMatch(/>\s*Aplicar ao modelo\s*<\//);
    }
  });
});
