// @vitest-environment happy-dom
// Camada intermediária (P-393, nov/2026) — Produto Acabado: MARKUP e PREÇO FIXO deixam de gravar no blur (RPC solta) e entram no Salvar em LOTE
// do `ProdutoAcabadoSheet`, igual ao Produto Importado. Deploy E, Task 10A: o preço fixo e o lote são UMA chamada (`salvar_produto_acabado_com_preco`, tudo ou nada):
//   1. Editar markup / preço fixo NÃO chama RPC na hora (fica no rascunho) e o produto vira "editado" (Salvar acende).
//   2. O Salvar com preço fixo manda UMA chamada: o `_preco` só com as chaves do fixo (nunca `markup_*`), o markup do canal no `_dados` do lote (NULO no canal que leva fixo), o `_rev_base`;
//      sem preço fixo segue `salvar_produto_acabado`, a chamada de sempre; produto NÃO editado não é reenviado; `salvar_precos_fixo_*` e `salvar_markups_*` não são mais usadas aqui.
//   3. P0409 = nada mudou (a chamada é uma só). Recusa do preço/lote: NADA foi salvo, o produto segue "editado", o rev não muda e o próximo Salvar manda o mesmo rev (sem P0409 falso).
//   4. Varejo travado pela Integração: o valor travado é revertido ao do servidor e NÃO é mandado; o atacado (livre) grava normalmente.
//   + as funções puras `planejarPrecosFixo` / `montarPrecoPA` / `markupsParaLote` / `precosAposSalvar` (shared.ts).
// RENDER real (react-dom/client + happy-dom) com o supabase mockado — a lógica sob teste é 100% código de produção.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.hoisted(() => vi.fn());
const navegarMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
const dados = vi.hoisted(() => ({ tabelas: {} as Record<string, any> }));
const integ = vi.hoisted(() => ({ mapa: {} as Record<string, any> }));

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
vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return { ...actual, useNavigate: () => navegarMock };
});
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ canView: () => true, canEdit: () => true, user: { id: "u1" }, session: null, loading: false }),
}));
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: () => null }));
vi.mock("@/hooks/useMaoObraModelo", () => ({
  useMaoObraModelo: () => ({ linhas: [], catsServico: [], setLinhas: () => {}, aprovar: { mutate: () => {}, isPending: false }, linhasPersistidas: [], dirty: false, total: 0, salvar: { mutate: () => {}, isPending: false } }),
}));
vi.mock("@/hooks/useIntegracaoEstado", () => ({
  useIntegracaoEstado: (modeloId: string | null) => (modeloId ? integ.mapa[modeloId] ?? null : null),
  useIntegracaoEstados: () => integ.mapa,
}));
// `estadoIntegracaoFresco` (refetch do estado da Integração no erro) lê o cache do React Query — aqui devolve o mesmo mapa do teste.
vi.mock("@/lib/integracao/trava", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/integracao/trava")>();
  return { ...actual, estadoIntegracaoFresco: async () => integ.mapa };
});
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

const { ProdutoAcabadoSheet } = await import("@/components/produto-acabado/ProdutoAcabadoSheet");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
import { planejarPrecosFixo, precosAposSalvar, markupsParaLote, montarPrecoPA } from "@/components/produto-acabado/shared";

// ── utilitários ──
let root: Root | null = null;
let host: HTMLElement | null = null;
async function montar(el: ReturnType<typeof createElement>) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
}
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const botao = (txt: string) =>
  Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim().includes(txt)) as HTMLButtonElement | undefined;
const botaoExato = (txt: string) =>
  Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === txt) as HTMLButtonElement | undefined;
const clicar = async (b: Element | null | undefined) => {
  if (!b) throw new Error("elemento não encontrado");
  await act(async () => { (b as HTMLElement).click(); });
};
const digitar = async (el: HTMLInputElement, valor: string) => {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(el, valor);
    el.setSelectionRange(valor.length, valor.length);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const chamadas = (nome: string) => rpcMock.mock.calls.filter((c) => c[0] === nome);
const ordemDasChamadas = () => rpcMock.mock.calls.map((c) => c[0] as string).filter((n) => n !== "get_user_tenant_id");

beforeEach(() => {
  rpcMock.mockReset();
  navegarMock.mockReset();
  Object.values(toastMock).forEach((f) => f.mockReset());
  dados.tabelas = {};
  integ.mapa = {};
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null;
  host?.remove();
  host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

// ── fixtures: 2 produtos COM card no Planejamento (modelo_id) — a seção "2 · Preço" só aparece assim ──
const modeloEmbed = { preco_venda: null, preco_atacado: null, linha_id: null, fotos_modelo: [], desenho_tecnico_url: null, croqui_url: null, tamanho_tipo: "letra", modelo_skus: [{ count: 0 }] };
const rowPA = (id: string, nome: string, over: Record<string, unknown> = {}) => ({
  id, rev: 1, nome, ref: `REF-${id}`, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null,
  categoria_tecido_id: null, material_aviamento_id: null, colecao_id: "col1", subcolecao: "Resort", semana: null,
  empresa_id: "f1", representante_id: null, ref_fornecedor: null, composicao: null, grade_proporcao: { P: 1, M: 1 },
  qtd_total: 10, valor_unitario: 20, desconto_pct: 0, insumos_total: 0, markup_atacado: null, markup_varejo: null,
  preco_atacado_fixo: null, preco_varejo_fixo: null, modelo_id: `m-${id}`, mix_id: null, foto_url: null, tamanho_tipo: "letra",
  variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }], modelo: modeloEmbed, oc_item: [], ...over,
});
function banco(produtos: any[]) {
  dados.tabelas = {
    colecoes: { id: "col1", nome: "Verão 2027" },
    colecao_subcolecoes: [{ id: "s1", nome: "Resort", ordem: 1 }],
    produtos_acabados: produtos,
    grupos_produto: [{ id: "g1", nome: "Feminino" }],
    categorias_produto: [{ id: "c1", nome: "Blusa", grupo_id: "g1" }],
    cores: [{ id: "azul", nome: "Azul" }],
    empresas: [{ id: "f1", nome_fantasia: "Bella Malhas", representantes: [] }],
    ocs_p_acabado: [],
  };
  rpcMock.mockImplementation(async (nome: string, args: any) => {
    if (nome === "get_user_tenant_id") return { data: "t1", error: null };
    // o servidor bumpa o rev a CADA UPDATE (trigger `trg_colab_rev_prod_acabado`): lote +1; a função com preço grava o preço (+1) e depois o lote (+1) na mesma transação
    if (nome === "salvar_produto_acabado" || nome === "salvar_produto_acabado_com_preco" || nome === "salvar_precos_fixo_produto_acabado") {
      const id = args._id ?? args._produto_id;
      const bump = nome === "salvar_produto_acabado_com_preco" ? 2 : 1;
      dados.tabelas.produtos_acabados = dados.tabelas.produtos_acabados.map((r: any) => (r.id === id ? { ...r, rev: r.rev + bump } : r));
      return { data: nome === "salvar_precos_fixo_produto_acabado" ? null : id, error: null };
    }
    return { data: null, error: null };
  });
}
async function abrirCardA() {
  await montar(createElement(ProdutoAcabadoSheet, { colecaoId: "col1", subInicial: "s1", onClose: () => {} }));
  await tick(20);
  await clicar(document.querySelector('#produto-card-a [role="button"][aria-expanded]'));
  await tick(250); // o clique simples do cabeçalho é atrasado (~220 ms, `onClickSemSelecao`)
  await clicar(botao("2 · Preço"));
}
const campoMarkup = (canal: "atac" | "var") => document.querySelector(`input[data-colab-path="card:a:markup-${canal}"]`) as HTMLInputElement;
const campoPreco = (rotulo: "Preço atacado" | "Preço varejo") =>
  Array.from(document.querySelectorAll("#produto-card-a label")).find((l) => l.textContent?.trim() === rotulo)!.parentElement!.querySelector("input") as HTMLInputElement;

// ── 1. editar NÃO grava na hora ──
describe("Produto Acabado — markup e preço fixo são RASCUNHO (nada grava no blur)", () => {
  it("digitar + sair do campo (blur) em markup e preço: NENHUMA RPC; o produto vira 'editado' (Salvar acende)", async () => {
    banco([rowPA("a", "Vestido"), rowPA("b", "Blusa")]);
    await abrirCardA();
    expect(botaoExato("Salvo")).toBeTruthy(); // limpo
    expect(botaoExato("Salvo")!.disabled).toBe(true);

    for (const el of [campoMarkup("atac"), campoMarkup("var"), campoPreco("Preço atacado"), campoPreco("Preço varejo")]) {
      await act(async () => { el.focus(); });
      await digitar(el, "3,5");
      await act(async () => { el.blur(); });
    }
    expect(ordemDasChamadas()).toEqual([]); // zero RPC (nem as soltas `salvar_markups_*`/`salvar_precos_fixo_*`)
    const salvar = botaoExato("Salvar");
    expect(salvar).toBeTruthy();
    expect(salvar!.disabled).toBe(false);
  });

  it("só o PREÇO FIXO mudou (markup intocado): o produto conta como editado — o preço fixo entrou no chaveDirty", async () => {
    banco([rowPA("a", "Vestido")]);
    await abrirCardA();
    await digitar(campoPreco("Preço varejo"), "199,90");
    expect(ordemDasChamadas()).toEqual([]);
    expect(botaoExato("Salvar")!.disabled).toBe(false);
  });
});

// ── 2. o Salvar em lote leva markup e preço fixo ──
describe("Produto Acabado — o Salvar em lote grava markup (_dados) e preço fixo (_preco) NUMA chamada só (salvar_produto_acabado_com_preco)", () => {
  it("preço fixo atacado 'R$ 1.234,56': UMA chamada (com `_rev_base`), `_preco` SÓ do canal atacado, valor 1234.56 (parser do MoneyInput, nunca NaN), sem chave `markup_*` no `_preco`", async () => {
    banco([rowPA("a", "Vestido"), rowPA("b", "Blusa")]);
    await abrirCardA();
    await digitar(campoPreco("Preço atacado"), "1234,56");
    await clicar(botaoExato("Salvar"));
    await tick(30);
    expect(ordemDasChamadas()).toEqual(["salvar_produto_acabado_com_preco"]);
    const c = chamadas("salvar_produto_acabado_com_preco")[0][1];
    expect(c._id).toBe("a");
    expect(c._rev_base).toBe(1);
    expect(c._dados.markup_atacado).toBeNull(); // digitar preço limpa o markup do canal no rascunho
    expect(c._preco).toEqual({ tocar_atacado: true, preco_atacado_fixo: 1234.56 });
    expect(Object.keys(c._preco).some((k) => k.startsWith("markup_"))).toBe(false);
    expect(Number.isNaN(c._preco.preco_atacado_fixo)).toBe(false);
    expect(chamadas("salvar_produto_acabado")).toHaveLength(0);
    expect(chamadas("salvar_precos_fixo_produto_acabado")).toHaveLength(0);
    expect(chamadas("salvar_markups_produto_acabado")).toHaveLength(0);
    // o produto B (não editado) NÃO foi reenviado
    expect(chamadas("salvar_produto_acabado_com_preco").every((x) => x[1]._id === "a")).toBe(true);
    // limpo depois do Salvar (rev relido: 1 → preço 2 → lote 3)
    expect(botaoExato("Salvo")).toBeTruthy();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.success).toHaveBeenCalledWith("Produtos salvos.");
  });

  it("2º Salvar depois de editar outro campo manda o rev ATUAL (3), sem P0409 falso do próprio preço fixo, e NÃO reenvia o preço fixo já gravado", async () => {
    banco([rowPA("a", "Vestido")]);
    await abrirCardA();
    await digitar(campoPreco("Preço atacado"), "100,00");
    await clicar(botaoExato("Salvar"));
    await tick(30);
    rpcMock.mockClear();
    // agora edita só o markup VAREJO
    await digitar(campoMarkup("var"), "2,5");
    await clicar(botaoExato("Salvar"));
    await tick(30);
    expect(ordemDasChamadas()).toEqual(["salvar_produto_acabado"]); // markup viaja no lote; o preço fixo atacado já está no servidor → sem RPC de preço
    const lote = chamadas("salvar_produto_acabado")[0][1];
    expect(lote._rev_base).toBe(3);
    expect(lote._dados.markup_varejo).toBe(2.5);
    expect(lote._dados.markup_atacado).toBeNull();
  });

  it("só MARKUP editado: viaja em `_dados` do lote (e o servidor limpa o fixo do canal); nenhuma RPC de preço fixo", async () => {
    banco([rowPA("a", "Vestido")]);
    await abrirCardA();
    await digitar(campoMarkup("atac"), "3,5");
    expect(ordemDasChamadas()).toEqual([]);
    await clicar(botaoExato("Salvar"));
    await tick(30);
    expect(ordemDasChamadas()).toEqual(["salvar_produto_acabado"]);
    expect(chamadas("salvar_produto_acabado")[0][1]._dados.markup_atacado).toBe(3.5);
  });

  it("produto com preço fixo no servidor e NADA editado: não vira dirty e não é reenviado", async () => {
    banco([rowPA("a", "Vestido", { preco_atacado_fixo: 150, preco_varejo_fixo: 300 })]);
    await abrirCardA();
    expect(botaoExato("Salvo")!.disabled).toBe(true);
    expect(ordemDasChamadas()).toEqual([]);
  });

  it("editar markup num canal que TINHA preço fixo: o lote leva o markup (o servidor limpa o fixo); nenhuma RPC de preço fixo", async () => {
    banco([rowPA("a", "Vestido", { preco_atacado_fixo: 150 })]);
    await abrirCardA();
    await digitar(campoMarkup("atac"), "2,5");
    await clicar(botaoExato("Salvar"));
    await tick(30);
    expect(ordemDasChamadas()).toEqual(["salvar_produto_acabado"]);
    expect(chamadas("salvar_produto_acabado")[0][1]._dados.markup_atacado).toBe(2.5);
  });
});

// ── 3. P0409 e recusa da chamada (tudo ou nada) ──
describe("Produto Acabado — conflito e recusa: a chamada é UMA só, então nada fica salvo", () => {
  it("P0409: a única chamada é a do preço com o lote; nenhuma outra RPC de gravação roda e o card é reconciliado", async () => {
    banco([rowPA("a", "Vestido")]);
    const base = rpcMock.getMockImplementation()!;
    rpcMock.mockImplementation(async (nome: string, args: any) =>
      nome === "salvar_produto_acabado_com_preco" ? { data: null, error: { code: "P0409", message: "conflito_versao: o registro foi salvo por outra pessoa" } } : base(nome, args));
    await abrirCardA();
    await digitar(campoPreco("Preço atacado"), "100,00");
    await clicar(botaoExato("Salvar"));
    await tick(30);
    expect(ordemDasChamadas().filter((n) => n.startsWith("salvar_"))).toEqual(["salvar_produto_acabado_com_preco"]);
    expect(toastMock.warning).toHaveBeenCalled();
    expect(String(toastMock.warning.mock.calls[0][0])).toMatch(/Alguém salvou "Vestido" agora/);
  });

  it("recusa do preço (42501 preco_fechado): NADA foi salvo — o toast diz isso, o produto segue 'editado' com o digitado, o rev NÃO muda e o próximo Salvar manda o MESMO rev (sem P0409 falso)", async () => {
    banco([rowPA("a", "Vestido")]);
    const base = rpcMock.getMockImplementation()!;
    let falhar = true;
    rpcMock.mockImplementation(async (nome: string, args: any) => {
      if (nome === "salvar_produto_acabado_com_preco" && falhar) return { data: null, error: { code: "42501", message: "preco_fechado" } };
      return base(nome, args);
    });
    await abrirCardA();
    await digitar(campoPreco("Preço atacado"), "100,00");
    await clicar(botaoExato("Salvar"));
    await tick(30);
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    const msg = String(toastMock.error.mock.calls[0][0]);
    expect(msg).toMatch(/está fechado/);
    expect(msg).toMatch(/Nada foi salvo\./);
    expect(msg).not.toMatch(/foram salvos|já foi salvo/);
    expect(botaoExato("Salvar")).toBeTruthy(); // continua editado (o preço digitado ficou no rascunho)
    expect(campoPreco("Preço atacado").value).toBe("100,00");
    // tenta de novo: nada gravou, o rev é o MESMO (1)
    falhar = false;
    rpcMock.mockClear();
    await clicar(botaoExato("Salvar"));
    await tick(30);
    expect(chamadas("salvar_produto_acabado_com_preco")[0][1]._rev_base).toBe(1);
    expect(botaoExato("Salvo")).toBeTruthy();
  });

  it("as outras recusas da função do preço também dizem que nada foi salvo, em PT: 'produto novo', formato, produto não encontrado e deadlock", async () => {
    const casos: Array<[any, RegExp]> = [
      [{ code: "P0001", message: "preco_invalido: markup_atacado do lote apagaria o preco fixo atacado (mande markup_atacado nulo)" }, /não pôde ser enviado junto com o produto/],
      [{ code: "P0001", message: "preco_invalido: produto novo nao recebe preco nesta chamada" }, /só pode ser salvo em um produto que já existe/],
      [{ code: "P0002", message: "nao_encontrado: produto" }, /não foi encontrado nesta loja/],
      [{ code: "40P01", message: "deadlock detected" }, /ao mesmo tempo/],
    ];
    for (const [erroBanco, esperado] of casos) {
      rpcMock.mockReset();
      toastMock.error.mockReset();
      banco([rowPA("a", "Vestido")]);
      const base = rpcMock.getMockImplementation()!;
      rpcMock.mockImplementation(async (nome: string, args: any) => (nome === "salvar_produto_acabado_com_preco" ? { data: null, error: erroBanco } : base(nome, args)));
      await abrirCardA();
      await digitar(campoPreco("Preço atacado"), "100,00");
      await clicar(botaoExato("Salvar"));
      await tick(30);
      expect(toastMock.error, erroBanco.message).toHaveBeenCalledTimes(1);
      const msg = String(toastMock.error.mock.calls[0][0]);
      expect(msg, erroBanco.message).toMatch(esperado);
      expect(msg, erroBanco.message).toMatch(/Nada foi salvo\./);
      expect(msg).not.toMatch(/servidor não reconhece/); // nunca o texto do card comprado
      await act(async () => { root?.unmount(); });
      root = null; host?.remove(); host = null;
      while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    }
  });
});

// ── 3b. troca markup -> preço fixo no MESMO canal (a ordem NOVA: o preço grava antes e o lote manda markup nulo) ──
describe("Produto Acabado — troca markup -> preço fixo: o lote manda markup NULO no canal e o preço vai no `_preco`", () => {
  it("o `_dados` leva markup_atacado NULO (nunca o do servidor: o lote apagaria o preço que a pessoa digitou); o canal sem mudança segue com o dele; a recusa não deixa NADA salvo e o re-Salvar converge", async () => {
    banco([rowPA("a", "Vestido", { markup_atacado: 2.5, markup_varejo: 3 })]);
    const base = rpcMock.getMockImplementation()!;
    let falhar = true;
    rpcMock.mockImplementation(async (nome: string, args: any) => {
      if (nome === "salvar_produto_acabado_com_preco" && falhar) return { data: null, error: { code: "P0001", message: "O preço precisa ser maior que zero." } };
      return base(nome, args);
    });
    await abrirCardA();
    await digitar(campoPreco("Preço atacado"), "300,00"); // rascunho: markup_atacado = null, fixo = 300
    await clicar(botaoExato("Salvar"));
    await tick(30);
    const c1 = chamadas("salvar_produto_acabado_com_preco")[0][1];
    expect(c1._dados.markup_atacado).toBeNull();  // preço novo grava antes e limpa o markup: o lote NÃO manda o do servidor (2,5)
    expect(c1._dados.markup_varejo).toBe(3);      // canal sem mudança
    expect(c1._preco).toEqual({ tocar_atacado: true, preco_atacado_fixo: 300 });
    // a chamada recusou: nada gravou; o toast mostra o texto do banco (já em PT) e o digitado segue na tela
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(String(toastMock.error.mock.calls[0][0])).toContain("O preço precisa ser maior que zero.");
    expect(botaoExato("Salvar")).toBeTruthy();
    expect(campoPreco("Preço atacado").value).toBe("300,00");
    // re-salva: o baseline do servidor não mudou (rev 1; markup 2,5) e a chamada é a mesma
    falhar = false;
    rpcMock.mockClear();
    await clicar(botaoExato("Salvar"));
    await tick(30);
    const c2 = chamadas("salvar_produto_acabado_com_preco")[0][1];
    expect(c2._rev_base).toBe(1);
    expect(c2._dados.markup_atacado).toBeNull();
    expect(c2._preco).toEqual({ tocar_atacado: true, preco_atacado_fixo: 300 });
    // sucesso: converge (fixo setado, markup limpo) e nada mais é enviado
    expect(botaoExato("Salvo")).toBeTruthy();
    rpcMock.mockClear();
    expect(botaoExato("Salvo")!.disabled).toBe(true);
    expect(ordemDasChamadas()).toEqual([]);
  });

  it("a recusa da chamada NÃO relê nada (nada mudou no banco); o sucesso com preço relê o produto e as telas vizinhas", async () => {
    const lerChaves = async (falha: boolean) => {
      rpcMock.mockReset();
      banco([rowPA("a", "Vestido", { markup_atacado: 2.5 })]);
      const base = rpcMock.getMockImplementation()!;
      rpcMock.mockImplementation(async (nome: string, args: any) =>
        nome === "salvar_produto_acabado_com_preco" && falha ? { data: null, error: { code: "P0001", message: "x" } } : base(nome, args));
      const lidas: string[] = [];
      const { QueryClient: QC } = await import("@tanstack/react-query");
      const orig = QC.prototype.invalidateQueries;
      QC.prototype.invalidateQueries = function (this: any, f: any, ...r: any[]) { lidas.push(JSON.stringify(f?.queryKey)); return orig.call(this, f, ...r); } as any;
      try {
        await abrirCardA();
        lidas.length = 0;
        await digitar(campoPreco("Preço atacado"), "300,00");
        await clicar(botaoExato("Salvar"));
        await tick(30);
      } finally { QC.prototype.invalidateQueries = orig; }
      await act(async () => { root?.unmount(); });
      root = null; host?.remove(); host = null;
      while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
      return lidas;
    };
    const naRecusa = await lerChaves(true);
    for (const k of ["produtos-acabados", "modelos-planejamento", "modelo", "plan-revenda-markups", "plan-custo-unit"]) expect(naRecusa).not.toContain(JSON.stringify([k]));
    const noSucesso = await lerChaves(false);
    for (const k of ["produtos-acabados", "modelos-planejamento", "modelo", "plan-revenda-markups", "plan-custo-unit"]) expect(noSucesso).toContain(JSON.stringify([k]));
  });

  it("caso normal intacto: só markup editado manda o markup NOVO; o canal que já tinha fixo e teve o fixo trocado manda markup nulo; o `_preco` leva só o canal do fixo", async () => {
    banco([rowPA("a", "Vestido", { markup_atacado: 2.5, preco_varejo_fixo: 300 })]);
    await abrirCardA();
    await digitar(campoMarkup("atac"), "4");
    await digitar(campoPreco("Preço varejo"), "350,00");
    await clicar(botaoExato("Salvar"));
    await tick(30);
    const c = chamadas("salvar_produto_acabado_com_preco")[0][1];
    expect(c._dados.markup_atacado).toBe(4);   // markup editado vai novo
    expect(c._dados.markup_varejo).toBeNull(); // canal com fixo novo: markup nulo
    expect(c._preco).toEqual({ tocar_varejo: true, preco_varejo_fixo: 350 });
  });

  it("esvaziar o preço fixo de um canal (sem markup): `_preco` leva `tocar_*: true` com a chave do valor NULA (esvaziar, nunca chave ausente)", async () => {
    banco([rowPA("a", "Vestido", { preco_atacado_fixo: 150 })]);
    await abrirCardA();
    await digitar(campoPreco("Preço atacado"), "");
    await clicar(botaoExato("Salvar"));
    await tick(30);
    const c = chamadas("salvar_produto_acabado_com_preco")[0][1];
    expect(c._preco).toEqual({ tocar_atacado: true, preco_atacado_fixo: null });
    expect(Object.prototype.hasOwnProperty.call(c._preco, "preco_atacado_fixo")).toBe(true);
  });
});

// ── 4. Trava da Integração (só o VAREJO) ──
describe("Produto Acabado — trava da Integração no Salvar em lote (cobre só o varejo)", () => {
  const travaPreco = { estado: "integravel", campos: ["preco_venda"], marcadoEm: "2026-11-01T00:00:00Z", integradoEm: null };

  it("card já travado: Markup varejo e Preço varejo desabilitados; atacado livre", async () => {
    integ.mapa = { "m-a": travaPreco };
    banco([rowPA("a", "Vestido")]);
    await abrirCardA();
    expect(campoMarkup("var").disabled).toBe(true);
    expect(campoPreco("Preço varejo").disabled).toBe(true);
    expect(campoMarkup("atac").disabled).toBe(false);
    expect(campoPreco("Preço atacado").disabled).toBe(false);
  });

  it("travou DEPOIS de editar o preço varejo: o varejo é revertido ao do servidor (nem `_dados` nem `_preco` o levam) e avisa; o atacado grava", async () => {
    banco([rowPA("a", "Vestido")]);
    await abrirCardA();
    await digitar(campoPreco("Preço varejo"), "399,90"); // editou o varejo ainda livre
    integ.mapa = { "m-a": travaPreco };                   // …e a Integração marcou o produto
    await digitar(campoPreco("Preço atacado"), "199,90"); // re-render (o Sheet relê o estado) + edição do atacado
    await clicar(botaoExato("Salvar"));
    await tick(30);
    const c = chamadas("salvar_produto_acabado_com_preco");
    expect(c).toHaveLength(1);
    expect(c[0][1]._preco).toEqual({ tocar_atacado: true, preco_atacado_fixo: 199.9 });
    expect(c[0][1]._dados.markup_varejo).toBeNull();
    expect(toastMock.warning).toHaveBeenCalled();
    expect(String(toastMock.warning.mock.calls[0][0])).toMatch(/Valor varejo foi travado pela Integração/);
    expect(campoPreco("Preço varejo").value).toBe(""); // voltou ao servidor (sem preço fixo)
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("a função do preço recusa por trava (42501 integracao_travado): reverte o varejo, avisa UMA vez (sem 2º toast) e o atacado digitado segue editado — nada foi salvo", async () => {
    banco([rowPA("a", "Vestido")]);
    const base = rpcMock.getMockImplementation()!;
    let recusar = true;
    rpcMock.mockImplementation(async (nome: string, args: any) =>
      nome === "salvar_produto_acabado_com_preco" && recusar
        ? { data: null, error: { code: "42501", message: "integracao_travado: preco_venda" } }
        : base(nome, args));
    await abrirCardA();
    await digitar(campoPreco("Preço varejo"), "399,90");
    await digitar(campoPreco("Preço atacado"), "199,90");
    // a trava só chega quando o servidor recusa (o estado local ainda é velho): o fresco vem do refetch do cache do React Query
    integ.mapa = { "m-a": travaPreco };
    await clicar(botaoExato("Salvar"));
    await tick(30);
    expect(chamadas("salvar_produto_acabado_com_preco")).toHaveLength(1);
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    expect(String(toastMock.warning.mock.calls[0][0])).toMatch(/Valor varejo foi travado pela Integração/);
    expect(toastMock.error).not.toHaveBeenCalled(); // o toast de trava já avisou (sem 2º toast genérico)
    expect(campoPreco("Preço varejo").value).toBe(""); // revertido ao servidor
    expect(campoPreco("Preço atacado").value).toBe("199,90"); // o atacado digitado continua na tela
    expect(botaoExato("Salvar")).toBeTruthy(); // nada foi salvo: o atacado segue editado
    // o próximo Salvar leva só o atacado e grava (rev inalterado: a recusa não gravou nada)
    recusar = false;
    rpcMock.mockClear();
    await clicar(botaoExato("Salvar"));
    await tick(30);
    const c2 = chamadas("salvar_produto_acabado_com_preco")[0][1];
    expect(c2._rev_base).toBe(1);
    expect(c2._preco).toEqual({ tocar_atacado: true, preco_atacado_fixo: 199.9 });
    expect(botaoExato("Salvo")).toBeTruthy();
  });
});

// ── funções puras ──
describe("markupsParaLote / montarPrecoPA (shared.ts)", () => {
  const plano = { tocarAtacado: true, precoAtacado: 300, tocarVarejo: false, precoVarejo: null };
  it("canal tocado com fixo NÃO-nulo: markup NULO sempre (mesmo com markup no rascunho); canal não tocado: o do rascunho", () => {
    expect(markupsParaLote({ markup_atacado: null, markup_varejo: 3 }, plano)).toEqual({ markup_atacado: null, markup_varejo: 3 });
    expect(markupsParaLote({ markup_atacado: 2.5, markup_varejo: 3 }, plano)).toEqual({ markup_atacado: null, markup_varejo: 3 });
  });
  it("sem plano ou fixo vazio (destrava): segue o rascunho", () => {
    expect(markupsParaLote({ markup_atacado: 4, markup_varejo: null }, null)).toEqual({ markup_atacado: 4, markup_varejo: null });
    expect(markupsParaLote({ markup_atacado: null, markup_varejo: null }, { ...plano, precoAtacado: null }).markup_atacado).toBeNull();
  });
  it("montarPrecoPA: só as chaves do fixo (nunca markup_*); `tocar_*: true` leva SEMPRE a chave do valor (null = esvaziar); canal intocado sem chave; sem plano = null", () => {
    expect(montarPrecoPA(null)).toBeNull();
    expect(montarPrecoPA(plano)).toEqual({ tocar_atacado: true, preco_atacado_fixo: 300 });
    expect(montarPrecoPA({ tocarAtacado: false, precoAtacado: null, tocarVarejo: true, precoVarejo: null })).toEqual({ tocar_varejo: true, preco_varejo_fixo: null });
    const ambos = montarPrecoPA({ tocarAtacado: true, precoAtacado: 10, tocarVarejo: true, precoVarejo: 20 })!;
    expect(ambos).toEqual({ tocar_atacado: true, preco_atacado_fixo: 10, tocar_varejo: true, preco_varejo_fixo: 20 });
    expect(Object.keys(ambos).some((k) => k.startsWith("markup_"))).toBe(false);
    expect(montarPrecoPA({ tocarAtacado: false, precoAtacado: null, tocarVarejo: false, precoVarejo: null })).toBeNull();
  });
  it("montarPrecoPA é pura: a mesma entrada dá a mesma saída e não muda o plano", () => {
    const antes = JSON.stringify(plano);
    expect(montarPrecoPA(plano)).toEqual(montarPrecoPA(plano));
    expect(JSON.stringify(plano)).toBe(antes);
  });
  it("precosAposSalvar na troca markup->fixo: fixo gravado, markup limpo (a chamada é tudo ou nada: com sucesso é sempre este resultado)", () => {
    const serv = { preco_atacado_fixo: null, preco_varejo_fixo: null, markup_atacado: 2.5, markup_varejo: null };
    const p = { preco_atacado_fixo: 300, preco_varejo_fixo: null, markup_atacado: null, markup_varejo: null };
    expect(precosAposSalvar(p, serv, plano)).toEqual({ preco_atacado_fixo: 300, markup_atacado: null, preco_varejo_fixo: null, markup_varejo: null });
  });
});

describe("planejarPrecosFixo / precosAposSalvar (shared.ts)", () => {
  const p = (o: Partial<Parameters<typeof planejarPrecosFixo>[0]> = {}) => ({ preco_atacado_fixo: null, preco_varejo_fixo: null, markup_atacado: null, markup_varejo: null, ...o });

  it("nada mudou → sem RPC", () => {
    expect(planejarPrecosFixo(p(), { preco_atacado_fixo: null, preco_varejo_fixo: null })).toBeNull();
    expect(planejarPrecosFixo(p({ preco_atacado_fixo: 10 }), { preco_atacado_fixo: 10, preco_varejo_fixo: null })).toBeNull();
  });
  it("só o canal que mudou entra", () => {
    expect(planejarPrecosFixo(p({ preco_varejo_fixo: 99 }), { preco_atacado_fixo: null, preco_varejo_fixo: null }))
      .toEqual({ tocarAtacado: false, precoAtacado: null, tocarVarejo: true, precoVarejo: 99 });
  });
  it("fixo vazio com markup digitado: o lote já limpa o fixo → não entra", () => {
    expect(planejarPrecosFixo(p({ markup_atacado: 2.5 }), { preco_atacado_fixo: 150, preco_varejo_fixo: null })).toBeNull();
  });
  it("fixo vazio E markup vazio onde havia fixo: destrava o canal (preço NULL)", () => {
    expect(planejarPrecosFixo(p(), { preco_atacado_fixo: 150, preco_varejo_fixo: null }))
      .toEqual({ tocarAtacado: true, precoAtacado: null, tocarVarejo: false, precoVarejo: null });
  });
  it("campo travado já revertido ao servidor (igual) → fora do plano", () => {
    expect(planejarPrecosFixo(p({ preco_varejo_fixo: 300 }), { preco_atacado_fixo: null, preco_varejo_fixo: 300 })).toBeNull();
  });
  it("sem leitura do servidor: fixo preenchido entra", () => {
    expect(planejarPrecosFixo(p({ preco_atacado_fixo: 10 }), undefined)?.tocarAtacado).toBe(true);
  });

  it("precosAposSalvar: fixo gravado vira o do servidor e limpa o markup do canal", () => {
    const plano = planejarPrecosFixo(p({ preco_atacado_fixo: 10 }), { preco_atacado_fixo: null, preco_varejo_fixo: null });
    expect(precosAposSalvar(p({ preco_atacado_fixo: 10 }), { preco_atacado_fixo: null, preco_varejo_fixo: null }, plano))
      .toEqual({ preco_atacado_fixo: 10, markup_atacado: null, preco_varejo_fixo: null, markup_varejo: null });
  });
  it("precosAposSalvar: preço esvaziado (tocar com null) limpa o fixo e deixa o markup que o lote mandou (nulo)", () => {
    const serv = { preco_atacado_fixo: 150, preco_varejo_fixo: null };
    const plano = planejarPrecosFixo(p(), serv);
    expect(precosAposSalvar(p(), serv, plano)).toEqual({ preco_atacado_fixo: null, markup_atacado: null, preco_varejo_fixo: null, markup_varejo: null });
  });
  it("precosAposSalvar: markup do lote não-nulo limpa o fixo do canal no servidor", () => {
    const serv = { preco_atacado_fixo: 150, preco_varejo_fixo: null };
    expect(precosAposSalvar(p({ markup_atacado: 2.5 }), serv, null))
      .toEqual({ preco_atacado_fixo: null, markup_atacado: 2.5, preco_varejo_fixo: null, markup_varejo: null });
  });
  it("precosAposSalvar: sem nada tocado o fixo do servidor permanece", () => {
    const serv = { preco_atacado_fixo: 150, preco_varejo_fixo: 300 };
    expect(precosAposSalvar(p({ preco_atacado_fixo: 150, preco_varejo_fixo: 300 }), serv, null))
      .toEqual({ preco_atacado_fixo: 150, markup_atacado: null, preco_varejo_fixo: 300, markup_varejo: null });
  });
});
