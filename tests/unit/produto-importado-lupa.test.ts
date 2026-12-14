// @vitest-environment happy-dom
// T11 — Produto Importado: LUPA de produto no canvas do Sheet + `?focoProduto=` da URL.
// A lupa LOCALIZA e DESTACA (nunca filtra/esconde): escolher um resultado troca a subcoleção, solta SÓ o filtro de Status que esconderia o card
// (com aviso), abre a seção recolhida e o card, rola até o wrapper `#produto-card-<id>` e o destaca com o anel por 10 s. Escolher o MESMO produto
// 2× rola de novo. RENDER real (react-dom + happy-dom, guarda de "alterações não salvas" REAL — só o `useBlocker` do roteador é mock).
// R20 (revisão final do lote 61): o Importado NUNCA teve guarda por subcoleção — os rascunhos de várias subs ficam até o Salvar — e a lupa segue igual:
// troca de sub SEM perguntar "Descartar alterações?" e SEM reverter rascunho (o Produto Acabado é quem pergunta; este Sheet não).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CLASSE_ANEL_FOCO, DURACAO_FOCO_MS } from "@/lib/produto-foco";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// Radix/cmdk usam ResizeObserver, que o happy-dom não traz; `scrollIntoView` vira espia (o que prova a rolagem).
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const rpcMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
const dados = vi.hoisted(() => ({ tabelas: {} as Record<string, any> }));
const agrup = vi.hoisted(() => ({ dims: ["categoria"] as string[] }));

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
  return { ...actual, useNavigate: () => vi.fn(), useBlocker: () => ({ status: "idle" as const, proceed: vi.fn(), reset: vi.fn() }) };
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
// O padrão de verdade é "Categoria" ligado (`useAgrupamentoState("produto-acabado", ["categoria"])`): há seções (lanes) recolhíveis.
vi.mock("@/hooks/useAgrupamentoState", () => ({ useAgrupamentoState: () => ({ isOn: (k: string) => agrup.dims.includes(k), set: () => {} }) }));
vi.mock("@/components/otb/orcamento", () => ({ useOrcamento: () => ({ subcolecao: () => null }) }));
vi.mock("@/components/shared/ColabBanner", () => ({ ColabBanner: () => null }));
vi.mock("@/components/shared/ColabPresenceOverlay", () => ({ ColabPresenceOverlay: () => null }));
vi.mock("@/components/planejamento/PlanejamentoDetail", () => ({ PlanejamentoDetail: () => null }));
vi.mock("@/components/plan-tecido/EditarMixDialog", () => ({ EditarMixDialog: () => null }));

const { ProdutoImportadoSheet } = await import("@/components/produto-importado/ProdutoImportadoSheet");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

// ── utilitários ──
let root: Root | null = null;
let host: HTMLElement | null = null;
let qcAtual: InstanceType<typeof QueryClient> | null = null;
type Props = { colecaoId: string; subInicial?: string | null; focoProduto?: string | null; onSubChange?: (s: string | null) => void; onClose: () => void };
const onSubChange = vi.fn();
const propsBase = (over: Partial<Props> = {}): Props => ({ colecaoId: "col1", onSubChange, onClose: () => {}, ...over });
async function montar(over: Partial<Props> = {}) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  qcAtual = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qcAtual! }, createElement(ProdutoImportadoSheet, propsBase(over) as any))); });
  await tick(20);
}
const remontar = async (over: Partial<Props>) => {
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qcAtual! }, createElement(ProdutoImportadoSheet, propsBase(over) as any))); });
  await tick(20);
};
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const clicar = async (b: Element | null | undefined) => {
  if (!b) throw new Error("elemento não encontrado");
  await act(async () => { (b as HTMLElement).click(); });
};
const botao = (txt: string) =>
  Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim().includes(txt)) as HTMLButtonElement | undefined;
const botaoExato = (txt: string) =>
  Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === txt) as HTMLButtonElement | undefined;
const digitar = async (el: HTMLInputElement, valor: string) => {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(el, valor);
    el.setSelectionRange(valor.length, valor.length);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const lupa = () => document.querySelector('button[aria-label="Localizar produto"]') as HTMLButtonElement | null;
const itensDaLupa = () => Array.from(document.querySelectorAll("[cmdk-item]")) as HTMLElement[];
async function abrirLupa() {
  await clicar(lupa());
  await tick(5);
}
/** Abre a lupa e escolhe o resultado cujo nome contém `nome` (o Popover fecha e a tela reage). */
async function escolher(nome: string) {
  await abrirLupa();
  const alvo = itensDaLupa().find((i) => i.textContent?.includes(nome));
  if (!alvo) throw new Error(`a lupa não listou "${nome}"`);
  await clicar(alvo);
  await tick(5);
}
const card = (id: string) => document.querySelector(`#produto-card-${id}`) as HTMLElement | null;
const temAnel = (el: Element | null) => !!el && CLASSE_ANEL_FOCO.split(" ").every((c) => el.classList.contains(c));
const aberto = (id: string) => card(id)?.querySelector('[role="button"][aria-expanded]')?.getAttribute("aria-expanded") === "true";
const dialogoDescartar = () => Array.from(document.querySelectorAll('[role="alertdialog"]')).find((d) => d.textContent?.includes("Descartar alterações?"));
// O cmdk também chama `scrollIntoView` (item selecionado da lupa, `block: "nearest"`): só contam as rolagens ATÉ O CARD (`block: "center"`).
const rolouEm = () => {
  const m = (Element.prototype.scrollIntoView as any).mock as { calls: any[][]; contexts: Element[] };
  return m.contexts.filter((_, i) => m.calls[i][0]?.block === "center");
};
const argsDaRolagem = () => ((Element.prototype.scrollIntoView as any).mock.calls as any[][]).map((c) => c[0]).filter((a) => a?.block === "center");
const campoNome = (id: string) => document.querySelector(`input[data-colab-path="card:${id}:nome"]`) as HTMLInputElement;

beforeEach(() => {
  rpcMock.mockReset();
  onSubChange.mockReset();
  Object.values(toastMock).forEach((f) => f.mockReset());
  dados.tabelas = {};
  agrup.dims = ["categoria"];
  (Element.prototype as any).scrollIntoView = vi.fn();
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks(); // devolve os espiões de setTimeout/clearTimeout do teste do prazo de 10 s
  await act(async () => { root?.unmount(); });
  root = null;
  host?.remove();
  host = null;
  qcAtual = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

// ── fixtures ──
// Resort (s1): a, b (REPROVADO sem card), d (categoria Saia). Verão (s2): c, e (REPROVADO sem card), f (COM card REPROVADO no kanban).
const rowPI = (id: string, nome: string, ref: string, subcolecao: string, over: Record<string, unknown> = {}) => ({
  id, rev: 1, nome, ref, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null,
  categoria_tecido_id: null, material_aviamento_id: null, colecao_id: "col1", subcolecao, semana: null,
  empresa_id: "f1", representante_id: null, ref_fornecedor: null, composicao: null, foto_url: null,
  data_pedido: null, data_prevista: null, data_entrega: null, grade_proporcao: { P: 1 }, qtd_total: 5,
  moeda_compra: "RMB", moeda_intermediaria: "USD", valor_unitario_m1: 9, cotacao_ref: 0.14, peso_kg: 0, transporte_m2: 0, desconto_pct: 0,
  cotacao_final: 5.5, markup_atacado: null, markup_varejo: null, preco_atacado_fixo: null, preco_varejo_fixo: null,
  modelo_id: null, mix_id: null, tamanho_tipo: "letra", status: null, modelo: null, oc_item: [],
  variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 5 }],
  etapas: [
    { ordem: 1, rotulo: "Sinal", base: "mercadoria", percentual: 30, data_vencimento: null, cotacao: 0.14 },
    { ordem: 2, rotulo: "Saldo", base: "mercadoria", percentual: 70, data_vencimento: null, cotacao: 0.14 },
    { ordem: 3, rotulo: "Frete", base: "frete", percentual: 100, data_vencimento: null, cotacao: 1 },
  ],
  ...over,
});
const modeloReprovado = { preco_venda: null, tamanho_tipo: "letra", linha_id: null, modelo_skus: [{ count: 0 }], status_desenvolvimento: "reprovado", status_planejamento: null, ordem_criacao_enviada: false, origem: null, lancado: false };
function banco(produtos: any[]) {
  dados.tabelas = {
    colecoes: { id: "col1", nome: "Verão 2027" },
    colecao_subcolecoes: [{ id: "s1", nome: "Resort", ordem: 1 }, { id: "s2", nome: "Verão", ordem: 2 }],
    produtos_importados: produtos,
    grupos_produto: [{ id: "g1", nome: "Feminino" }],
    categorias_produto: [{ id: "c1", nome: "Blusa", grupo_id: "g1" }, { id: "c2", nome: "Saia", grupo_id: "g1" }],
    cores: [{ id: "azul", nome: "Azul" }],
    empresas: [{ id: "f1", nome_fantasia: "Fornecedor", representantes: [] }],
    ocs_importado: [],
  };
  rpcMock.mockImplementation(async (nome: string) => (nome === "get_user_tenant_id" ? { data: "t1", error: null } : { data: null, error: null }));
}
const PRODUTOS = () => [
  rowPI("a", "Casaco Lia", "IC10000001", "Resort"),
  rowPI("b", "Blusa Cris", "BC10000002", "Resort", { status: "reprovado" }),
  rowPI("d", "Saia Bia", "SB10000004", "Resort", { categoria_id: "c2" }),
  rowPI("c", "Calça Mia", "CM10000003", "Verão"),
  rowPI("e", "Short Eva", "SE10000005", "Verão", { status: "reprovado" }),
  rowPI("f", "Cinto Fê", "CF10000006", "Verão", { modelo_id: "m-f", modelo: modeloReprovado }),
];

// ── 1. a lupa na barra do canvas ──
describe("Produto Importado — a lupa na barra do canvas", () => {
  it("aparece no canvas (ao lado do filtro de Status) e NÃO na tela de subcoleções", async () => {
    banco(PRODUTOS());
    await montar();
    expect(lupa()).toBeNull(); // grade de subcoleções
    await clicar(Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Resort") && b.textContent?.includes("produto(s)")));
    expect(lupa()).not.toBeNull();
  });

  it("lista os produtos da COLEÇÃO inteira (outras subs e o reprovado oculto também), com a sub no texto e o selo Reprovado; abrir não esconde nada", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    const cardsAntes = document.querySelectorAll('[id^="produto-card-"]').length;
    expect(cardsAntes).toBe(2); // a e d; o reprovado b está oculto pelo filtro padrão
    await abrirLupa();
    expect(itensDaLupa().map((i) => i.getAttribute("data-id")).sort()).toEqual(["a", "b", "c", "d", "e", "f"]);
    // Reprovado = o status do produto (sem card) OU o do card (kanban): o `f` não tem a coluna `status`, mas o card dele está reprovado
    expect(itensDaLupa().filter((i) => i.textContent?.includes("Reprovado")).map((i) => i.getAttribute("data-id")).sort()).toEqual(["b", "e", "f"]);
    const b = itensDaLupa().find((i) => i.getAttribute("data-id") === "b")!;
    expect(b.textContent).toContain("Blusa Cris");
    expect(b.textContent).toContain("BC10000002");
    expect(b.textContent).toContain("Resort");
    expect(b.textContent).toContain("Reprovado");
    const c = itensDaLupa().find((i) => i.getAttribute("data-id") === "c")!;
    expect(c.textContent).toContain("Verão");
    expect(c.textContent).not.toContain("Reprovado");
    // digitar não muda a tela por trás (só localiza)
    expect(document.querySelectorAll('[id^="produto-card-"]').length).toBe(cardsAntes);
  });

  it("busca por nome e por REF, sem acento", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    await abrirLupa();
    const input = document.querySelector("[cmdk-input]") as HTMLInputElement;
    await digitar(input, "calca");
    await tick(5);
    expect(itensDaLupa().map((i) => i.getAttribute("data-id"))).toEqual(["c"]);
    await digitar(input, "se1000");
    await tick(5);
    expect(itensDaLupa().map((i) => i.getAttribute("data-id"))).toEqual(["e"]);
  });
});

// ── 2. mesma subcoleção: rola e destaca ──
describe("Produto Importado — escolher um produto da MESMA subcoleção", () => {
  it("o wrapper #produto-card-<id> ganha o anel, o card abre e a tela rola até ele (suave, centralizado)", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    expect(temAnel(card("d"))).toBe(false);
    expect(aberto("d")).toBe(false);
    await escolher("Saia Bia");
    expect(temAnel(card("d"))).toBe(true);
    expect(aberto("d")).toBe(true);
    expect(card("d")!.classList.contains("scroll-mt-3")).toBe(true);
    expect(temAnel(card("a"))).toBe(false); // só o escolhido
    expect(rolouEm()).toEqual([card("d")]);
    expect(argsDaRolagem()).toEqual([{ behavior: "smooth", block: "center" }]);
    expect(onSubChange).not.toHaveBeenCalled(); // não trocou de sub
    expect(dialogoDescartar()).toBeUndefined();
    expect(toastMock.info).not.toHaveBeenCalled(); // nada foi solto
  });

  it("o MESMO produto 2× seguidas rola de novo (e o anel segue)", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    await escolher("Saia Bia");
    await escolher("Saia Bia");
    expect(rolouEm()).toEqual([card("d"), card("d")]);
    expect(temAnel(card("d"))).toBe(true);
  });

  it("escolher outro produto passa o anel para ele", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    await escolher("Saia Bia");
    await escolher("Casaco Lia");
    expect(temAnel(card("a"))).toBe(true);
    expect(temAnel(card("d"))).toBe(false);
    expect(rolouEm()).toEqual([card("d"), card("a")]);
  });

  it(`o anel some sozinho depois de ${DURACAO_FOCO_MS / 1000} s (cada pedido rearma o prazo e cancela o anterior)`, async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    // Captura só o timer do foco (o resto segue real): assim o teste dispara o fim dos 10 s sem esperar.
    const real = globalThis.setTimeout;
    const prazos: (() => void)[] = [];
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number, ...a: unknown[]) => {
      if (ms === DURACAO_FOCO_MS) { prazos.push(fn); return prazos.length as unknown as ReturnType<typeof setTimeout>; }
      return real(fn, ms, ...a);
    }) as typeof setTimeout);
    const cancelados = vi.spyOn(globalThis, "clearTimeout");
    await escolher("Saia Bia");
    expect(prazos).toHaveLength(1);
    expect(temAnel(card("d"))).toBe(true);
    await escolher("Saia Bia"); // rearma: novo prazo, o anterior é cancelado
    expect(prazos).toHaveLength(2);
    expect(cancelados).toHaveBeenCalledWith(1);
    expect(temAnel(card("d"))).toBe(true);
    await act(async () => { prazos[1](); });
    expect(temAnel(card("d"))).toBe(false);
  });
});

describe("Produto Importado — rascunho sujo e a MESMA subcoleção", () => {
  it("não há o que descartar: NÃO pergunta nada, destaca o card e a edição continua lá", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    await clicar(card("a")!.querySelector('[role="button"][aria-expanded]'));
    await tick(250);
    await clicar(botao("1 · Identificação"));
    await digitar(campoNome("a"), "Casaco Lia 2");
    expect(botaoExato("Salvar")!.disabled).toBe(false);
    await escolher("Saia Bia");
    expect(dialogoDescartar()).toBeUndefined();
    expect(temAnel(card("d"))).toBe(true);
    expect(rolouEm()).toEqual([card("d")]);
    expect(botaoExato("Salvar")!.disabled).toBe(false);
    expect(campoNome("a").value).toBe("Casaco Lia 2");
  });
});

// ── 3. filtro de Status: solta SÓ o que esconde ──
describe("Produto Importado — o filtro que esconderia o card é solto (com aviso); os outros ficam", () => {
  it("reprovado com 'Todos menos reprovado': o filtro vira 'Todos', o card aparece com anel e o toast diz qual filtro foi solto", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    expect(card("b")).toBeNull();
    expect(document.body.textContent).toContain("1 reprovado(s) oculto(s)");
    await escolher("Blusa Cris");
    expect(card("b")).not.toBeNull();
    expect(temAnel(card("b"))).toBe(true);
    expect(toastMock.info).toHaveBeenCalledTimes(1);
    expect(toastMock.info.mock.calls[0][0]).toContain("Status");
    expect(toastMock.info.mock.calls[0][0]).toBe("Filtro de Status solto para mostrar o card");
    expect(document.body.textContent).not.toContain("reprovado(s) oculto(s)"); // o filtro virou "Todos"
    expect(rolouEm()).toEqual([card("b")]);
  });

  it("produto que NÃO está escondido não solta o filtro: o reprovado continua oculto e não há aviso", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    await escolher("Casaco Lia");
    expect(card("b")).toBeNull();
    expect(document.body.textContent).toContain("1 reprovado(s) oculto(s)");
    expect(toastMock.info).not.toHaveBeenCalled();
  });
});

// ── 4. seção (lane) recolhida ──
describe("Produto Importado — seção recolhida abre", () => {
  const cabecalhoDaSecao = (nome: string) =>
    Array.from(document.querySelectorAll("button[title]")).find((b) => (b.getAttribute("title") === "Recolher" || b.getAttribute("title") === "Expandir") && b.textContent?.includes(nome)) as HTMLElement;

  it("a seção do produto escolhido estava recolhida: abre, o card aparece, abre e recebe o anel", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    await clicar(cabecalhoDaSecao("Saia"));
    expect(card("d")).toBeNull();
    expect(cabecalhoDaSecao("Saia").getAttribute("title")).toBe("Expandir");
    await escolher("Saia Bia");
    expect(cabecalhoDaSecao("Saia").getAttribute("title")).toBe("Recolher");
    expect(card("d")).not.toBeNull();
    expect(temAnel(card("d"))).toBe(true);
    expect(aberto("d")).toBe(true);
    expect(rolouEm()).toEqual([card("d")]); // rolou DEPOIS de a seção abrir (o elemento existe na hora)
  });

  it("outras seções recolhidas continuam como a pessoa deixou", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    await clicar(cabecalhoDaSecao("Blusa"));
    await clicar(cabecalhoDaSecao("Saia"));
    await escolher("Saia Bia");
    expect(cabecalhoDaSecao("Blusa").getAttribute("title")).toBe("Expandir");
    expect(cabecalhoDaSecao("Saia").getAttribute("title")).toBe("Recolher");
  });
});

// ── 5. outra subcoleção: direto, sem guarda (R20) ──
describe("Produto Importado — escolher um produto de OUTRA subcoleção", () => {
  it("sem rascunho sujo: troca de sub direto (sem diálogo), avisa a URL (?sub=) e destaca o card", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    expect(card("c")).toBeNull();
    await escolher("Calça Mia");
    expect(dialogoDescartar()).toBeUndefined();
    expect(onSubChange).toHaveBeenCalledWith("s2");
    expect(card("c")).not.toBeNull();
    expect(card("a")).toBeNull(); // agora é a Verão
    expect(temAnel(card("c"))).toBe(true);
    expect(aberto("c")).toBe(true);
    expect(rolouEm()).toEqual([card("c")]);
  });

  it("R20 — com rascunho SUJO: troca de sub SEM perguntar 'Descartar alterações?', destaca o card e a edição das outras subs fica PENDENTE (como no clique na grade)", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    await clicar(card("a")!.querySelector('[role="button"][aria-expanded]'));
    await tick(250); // o clique simples do cabeçalho é atrasado (~220 ms)
    await clicar(botao("1 · Identificação"));
    await digitar(campoNome("a"), "Casaco Lia 2");
    expect(botaoExato("Salvar")!.disabled).toBe(false); // sujo

    await escolher("Calça Mia"); // outra sub (Verão), sem reprovado
    expect(dialogoDescartar()).toBeUndefined();          // NÃO pergunta
    expect(onSubChange).toHaveBeenCalledWith("s2");      // trocou a sub (a URL acompanha)
    expect(card("c")).not.toBeNull();
    expect(card("a")).toBeNull();                        // agora é a Verão
    expect(temAnel(card("c"))).toBe(true);
    expect(rolouEm()).toEqual([card("c")]);
    expect(botaoExato("Salvar")!.disabled).toBe(false);  // a edição da Resort NÃO foi descartada: segue "não salva"

    // voltar à Resort pela lupa: o rascunho da edição está lá (nada foi revertido nem recarregado do servidor)
    await escolher("Casaco Lia");
    expect(dialogoDescartar()).toBeUndefined();
    expect(card("a")).not.toBeNull();
    if (!campoNome("a")) await clicar(botao("1 · Identificação"));
    expect(campoNome("a").value).toBe("Casaco Lia 2");
    expect(botaoExato("Salvar")!.disabled).toBe(false);
  });

  it("R20 — rascunho sujo + produto reprovado de OUTRA sub: troca sem perguntar, solta o filtro de Status (aviso) e destaca; a edição segue pendente", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    await clicar(card("a")!.querySelector('[role="button"][aria-expanded]'));
    await tick(250);
    await clicar(botao("1 · Identificação"));
    await digitar(campoNome("a"), "Casaco Lia 2");

    await escolher("Short Eva");
    expect(dialogoDescartar()).toBeUndefined();
    expect(onSubChange).toHaveBeenCalledWith("s2");
    expect(card("e")).not.toBeNull();
    expect(temAnel(card("e"))).toBe(true);
    expect(toastMock.info).toHaveBeenCalledWith("Filtro de Status solto para mostrar o card");
    expect(rolouEm()).toEqual([card("e")]);
    expect(botaoExato("Salvar")!.disabled).toBe(false); // NÃO virou "Salvo": nada foi descartado
    expect(botaoExato("Salvo")).toBeUndefined();
  });
});

// ── 6. ?focoProduto= da URL ──
describe("Produto Importado — ?focoProduto= (prop focoProduto) foca depois que os produtos carregam", () => {
  it("produto de outra subcoleção, sem ?sub=: abre o canvas na sub dele, destaca e rola", async () => {
    banco(PRODUTOS());
    await montar({ focoProduto: "c" });
    expect(onSubChange).toHaveBeenCalledWith("s2");
    expect(card("c")).not.toBeNull();
    expect(temAnel(card("c"))).toBe(true);
    expect(aberto("c")).toBe(true);
    expect(rolouEm()).toEqual([card("c")]);
    expect(toastMock.warning).not.toHaveBeenCalled();
  });

  it("produto reprovado: solta o filtro de Status (com aviso) e o card aparece", async () => {
    banco(PRODUTOS());
    await montar({ focoProduto: "e" });
    expect(card("e")).not.toBeNull();
    expect(temAnel(card("e"))).toBe(true);
    expect(toastMock.info).toHaveBeenCalledWith("Filtro de Status solto para mostrar o card");
  });

  it("?sub= e focoProduto juntos (mesma sub): foca UMA vez — re-renderizar com as mesmas props não rola de novo", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1", focoProduto: "d" });
    expect(temAnel(card("d"))).toBe(true);
    expect(rolouEm()).toEqual([card("d")]);
    await remontar({ subInicial: "s1", focoProduto: "d" });
    await tick(30);
    expect(rolouEm()).toEqual([card("d")]);
  });

  it("um focoProduto NOVO rearma: foca o novo produto", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1", focoProduto: "d" });
    await remontar({ subInicial: "s1", focoProduto: "a" });
    expect(temAnel(card("a"))).toBe(true);
    expect(rolouEm()).toEqual([card("d"), card("a")]);
  });

  it("id que não está na coleção: avisa (não fica em silêncio) e nada quebra", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1", focoProduto: "nao-existe" });
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    expect(rolouEm()).toEqual([]);
    expect(card("a")).not.toBeNull();
  });
});

// ── 7. o que NÃO mudou ──
describe("Produto Importado — o clique no card da subcoleção segue como era", () => {
  it("trocar de sub pela grade, mesmo com rascunho sujo, continua SEM perguntar (a edição fica pendente) — a lupa agora faz o mesmo (R20)", async () => {
    banco(PRODUTOS());
    await montar({ subInicial: "s1" });
    await clicar(card("a")!.querySelector('[role="button"][aria-expanded]'));
    await tick(250);
    await clicar(botao("1 · Identificação"));
    await digitar(campoNome("a"), "Casaco Lia 2");
    expect(botaoExato("Salvar")!.disabled).toBe(false);
    await clicar(botao("Subcoleções"));
    await clicar(Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Verão") && b.textContent?.includes("produto(s)")));
    expect(dialogoDescartar()).toBeUndefined();
    expect(card("c")).not.toBeNull();
    expect(botaoExato("Salvar")!.disabled).toBe(false);
  });
});
