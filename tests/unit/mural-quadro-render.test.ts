// @vitest-environment happy-dom
// Mural — Task 4: o QUADRO desenhado de verdade (react-dom/client + happy-dom, molde `foto-hierarquia-produto-card-render.test.ts`).
// ⚠️ É `.test.ts` (não `.tsx`) e usa `createElement`: o `vitest.config.ts` só coleta `tests/**/*.test.ts` e o projeto NÃO tem `@testing-library`.
// Mocks: `useMuralDados`/`useMuralColecoes` (a leitura é da Task 3), `useUserPref` (filtro guardado), `useActiveTenant`, `useSignedUrl` (devolve uma URL que
// carrega o bucket) e o `IntersectionObserver` (o do happy-dom nunca dispara: aqui ele é um falso que o teste controla).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, FaixaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// ───────────────────────── mocks ─────────────────────────
const m = vi.hoisted(() => ({
  assinadas: [] as Array<[string | null | undefined, string | undefined]>,
  dados: { faixas: [] as unknown[], entrada: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {} },
  chamadasDados: [] as Array<[unknown, boolean]>,
  colecoes: { opcoes: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {} },
  pref: { valor: [] as string[], gravacoes: [] as string[][] },
}));

vi.mock("@/hooks/useSignedUrl", () => ({
  useSignedUrl: (path: string | null | undefined, bucket?: string) => {
    m.assinadas.push([path, bucket]);
    return path ? `https://assinada/${bucket}/${path}` : null;
  },
}));
vi.mock("@/hooks/useMuralDados", () => ({
  useMuralDados: (filtro: unknown, reprovados: boolean) => { m.chamadasDados.push([filtro, reprovados]); return m.dados; },
}));
vi.mock("@/hooks/useMuralColecoes", () => ({ useMuralColecoes: () => m.colecoes }));
vi.mock("@/hooks/useUiPrefs", () => ({
  useUserPref: () => [m.pref.valor, (v: string[]) => { m.pref.gravacoes.push(v); }],
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, canView: () => true, canEdit: () => true, session: null, loading: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  const { createElement: h } = await import("react");
  return { ...actual, Link: (p: { to?: string; children?: unknown }) => h("a", { href: p.to }, p.children as never) };
});

// `IntersectionObserver` falso: `modo = "imediato"` marca tudo como perto na hora; "manual" guarda os observados até o teste disparar.
const io = vi.hoisted(() => ({
  modo: "imediato" as "imediato" | "manual",
  instancias: [] as Array<{ opcoes: IntersectionObserverInit | undefined; alvos: Set<Element>; cb: (e: unknown[]) => void }>,
}));
class IOFalso {
  alvos = new Set<Element>();
  cb: (e: unknown[]) => void;
  opcoes: IntersectionObserverInit | undefined;
  constructor(cb: (e: unknown[]) => void, opcoes?: IntersectionObserverInit) {
    this.cb = cb; this.opcoes = opcoes;
    io.instancias.push(this);
  }
  observe(el: Element) {
    this.alvos.add(el);
    if (io.modo === "imediato") this.cb([{ target: el, isIntersecting: true }]);
  }
  unobserve(el: Element) { this.alvos.delete(el); }
  disconnect() { this.alvos.clear(); }
  takeRecords() { return []; }
}
const dispararPerto = (el: Element) => { for (const i of io.instancias) if (i.alvos.has(el)) i.cb([{ target: el, isIntersecting: true }]); };

const { MuralPage } = await import("@/components/mural/MuralPage");
const { MuralPeca } = await import("@/components/mural/MuralPeca");
const { referenciasDoPainel, colunasDaGrade } = await import("@/components/mural/MuralReferencias");

// ───────────────────────── fixtures ─────────────────────────
const COLECAO: MuralColecao = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {} };
const SUB: MuralSubcolecao = {
  id: "s1", colecaoId: "c1", nome: "Fall 1", ordem: 1, semanas: ["1", "2"], datas: { "1": "2026-02-18", "2": "2026-03-04" }, dataPadrao: null,
};
function card(over: Partial<MuralCard> = {}): MuralCard {
  return {
    id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: "a1",
    reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, fontesFoto: { fotos_modelo: ["loja/lis.jpg"] }, fotosReferencia: [], ...over,
  };
}
function entrada(cards: MuralCard[], over: Partial<EntradaMural> = {}): EntradaMural {
  return {
    colecoes: [COLECAO], subcolecoes: [SUB], cards, vagas: [], artigos: { a1: "Viscose Lisa" }, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false, ...over,
  };
}
/** Põe a leitura (mockada) no estado "carregou com este quadro". */
function carregou(e: EntradaMural): FaixaMural[] {
  const faixas = organizarMural(e);
  Object.assign(m.dados, { faixas, entrada: e, carregando: false, erro: false });
  return faixas;
}

// ───────────────────────── harness ─────────────────────────
let root: Root | null = null;
let container: HTMLElement | null = null;
let qcAtual: QueryClient | null = null;
function montar(el: ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qcAtual = qc;
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
}
const pagina = () => montar(createElement(MuralPage, { aba: "quadro", onAba: () => {} }));
const texto = () => container?.textContent ?? "";
const imgs = () => Array.from(container!.querySelectorAll("img")) as HTMLImageElement[];

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  io.modo = "imediato"; io.instancias.length = 0;
  m.assinadas.length = 0; m.chamadasDados.length = 0; m.pref.gravacoes.length = 0;
  m.pref.valor = ["id:c1"];
  Object.assign(m.colecoes, { opcoes: [COLECAO], carregando: false, erro: false, tentarDeNovo: () => {} });
  Object.assign(m.dados, { faixas: [], entrada: null, carregando: false, erro: false, tentarDeNovo: () => {} });
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
});

// ───────────────────────── os 8 testes do brief ─────────────────────────
describe("Mural — quadro (Task 4)", () => {
  it("peça mostra tag de origem, REF, Lanç. e Lacre", () => {
    montar(createElement(MuralPeca, { card: card(), mostrarDatas: true }));
    expect(texto()).toContain("INT");
    expect(texto()).toContain("1234");
    expect(texto()).toContain("Lanç. 18/02");
    expect(texto()).toContain("sem lacre");
    expect(texto()).not.toContain("real");
  });

  it("data real vence a prevista e leva o selo real", () => {
    montar(createElement(MuralPeca, { card: card({ dataLancamentoReal: "2026-02-20" }), mostrarDatas: true }));
    expect(texto()).toContain("Lanç. 20/02");
    expect(texto()).not.toContain("Lanç. 18/02");
    expect(texto()).toContain("real");
  });

  it("repetição mostra o selo ↻ v2", () => {
    montar(createElement(MuralPeca, { card: card({ versao: 2 }), mostrarDatas: true }));
    expect(texto()).toContain("↻ v2");
  });

  it("interruptor de datas esconde Lanç. e Lacre", () => {
    carregou(entrada([card()]));
    pagina();
    expect(texto()).toContain("Lanç. 18/02");
    expect(texto()).toContain("sem lacre");
    const interruptor = container!.querySelector("#mural-mostrar-datas") as HTMLElement;
    expect(interruptor).not.toBeNull();
    act(() => { interruptor.click(); });
    expect(texto()).not.toContain("Lanç. 18/02");
    expect(texto()).not.toContain("sem lacre");
    expect(texto()).toContain("1234"); // a REF fica
  });

  it("painel mostra o mês e as fotos de referência dos cards com o selo do card", () => {
    carregou(entrada([card({ fotosReferencia: ["loja/ref-1.jpg", "loja/ref-2.jpg"] })]));
    pagina();
    expect(texto()).toContain("FEVEREIRO & MARÇO");
    expect(texto()).toContain("do card REF 1234");
    const srcs = imgs().map((i) => i.getAttribute("src"));
    expect(srcs).toContain("https://assinada/modelos/loja/ref-1.jpg");
    expect(srcs).toContain("https://assinada/modelos/loja/ref-2.jpg");
  });

  it("referenciasDoPainel não repete o mesmo arquivo; colunasDaGrade(1)=1, (4)=2, (5)=3, (40)=6", () => {
    const a = card({ id: "a", ref: "100", fotosReferencia: ["x/1.jpg", "x/2.jpg"] });
    const b = card({ id: "b", ref: "200", fotosReferencia: ["x/2.jpg", " x/3.jpg ", ""] });
    const c = card({ id: "c", ref: null, fotosReferencia: ["x/4.jpg"] });
    expect(referenciasDoPainel([a, b, c])).toEqual([
      { path: "x/1.jpg", ref: "100" }, { path: "x/2.jpg", ref: "100" }, { path: "x/3.jpg", ref: "200" }, { path: "x/4.jpg", ref: null },
    ]);
    expect(referenciasDoPainel([])).toEqual([]);
    expect([1, 4, 5, 40].map(colunasDaGrade)).toEqual([1, 2, 3, 6]);
    expect(colunasDaGrade(0)).toBe(1);
  });

  it("estado de erro mostra Tentar de novo e nenhum painel", () => {
    Object.assign(m.dados, { faixas: [], entrada: null, erro: true, carregando: false });
    pagina();
    expect(texto()).toContain("Tentar de novo");
    expect(container!.querySelectorAll("[data-mural-ancora]").length).toBe(0);
    expect(texto()).not.toContain("Escolha uma coleção");
  });

  it("sem coleção escolhida mostra o convite para escolher", () => {
    m.pref.valor = [];
    pagina();
    expect(texto()).toContain("Escolha uma coleção");
    expect(texto()).not.toContain("Tentar de novo");
    expect(container!.querySelectorAll("[data-mural-ancora]").length).toBe(0);
  });
});

// ───────────────────────── o que o brief não lista, mas o desenho (5.2–5.4) e a revisão exigem ─────────────────────────
describe("Mural — quadro: estados e estrutura", () => {
  it("filtro guardado com coleção que não existe mais: só o que existe chega à leitura, e a pref não é regravada", () => {
    m.pref.valor = ["id:apagada", "id:c1"];
    carregou(entrada([card()]));
    pagina();
    const [filtro] = m.chamadasDados[m.chamadasDados.length - 1];
    expect(filtro).toEqual({ colecaoIds: ["c1"], textos: [] });
    expect(m.pref.gravacoes).toEqual([]);
  });

  it("opções ainda carregando: mostra carregamento, nunca o convite (quem tem filtro guardado não vê o convite piscar)", () => {
    Object.assign(m.colecoes, { opcoes: null, carregando: true });
    pagina();
    expect(texto()).toContain("Carregando");
    expect(texto()).not.toContain("Escolha uma coleção");
  });

  it("opções com erro: mostra o erro com Tentar de novo", () => {
    Object.assign(m.colecoes, { opcoes: null, carregando: false, erro: true });
    pagina();
    expect(texto()).toContain("Tentar de novo");
  });

  it("quadro carregando (entrada ainda null) NÃO decide 'vazio'", () => {
    Object.assign(m.dados, { faixas: [], entrada: null, carregando: true });
    pagina();
    expect(texto()).toContain("Carregando");
    expect(texto()).not.toContain("Nada para mostrar");
  });

  it("NOVIDADES (verde) e REPETIÇÕES (vermelho) por tom, com a fila do tecido e o bloco 'Lançamento N' com a data", () => {
    carregou(entrada([card(), card({ id: "k2", ref: "2000", versao: 2 })]));
    pagina();
    expect(texto()).toContain("NOVIDADES");
    expect(texto()).toContain("REPETIÇÕES");
    expect(texto()).toContain("Viscose Lisa");
    expect(texto()).toContain("Lançamento 1");
    expect(texto()).toContain("18/02");
    const nov = Array.from(container!.querySelectorAll("[data-mural-grupo]")).find((e) => e.getAttribute("data-mural-grupo") === "novidades") as HTMLElement;
    const rep = Array.from(container!.querySelectorAll("[data-mural-grupo]")).find((e) => e.getAttribute("data-mural-grupo") === "repeticoes") as HTMLElement;
    expect(nov.innerHTML).toContain("var(--tone-success-fg)");
    expect(rep.innerHTML).toContain("var(--tone-danger-fg)");
  });

  it("cada painel e cada faixa leva data-mural-ancora (as Partes 2 e 3 usam), com o tipo de quem a leva", () => {
    carregou(entrada([card()]));
    pagina();
    const ancoras = Array.from(container!.querySelectorAll("[data-mural-ancora]")).map((e) => [e.getAttribute("data-mural-ancora"), e.getAttribute("data-mural-tipo")]);
    expect(ancoras).toContainEqual(["faixa:id:c1", "faixa"]);
    expect(ancoras).toContainEqual(["sub:s1", "painel"]);
  });

  it("faixa sem painel (coleção sem subcoleção e sem peça) mostra uma mensagem curta, nunca um quadro em branco", () => {
    carregou(entrada([], { subcolecoes: [] }));
    pagina();
    expect(texto()).toContain("FALL 27");
    expect(texto()).toContain("ainda não tem subcoleção nem peça");
  });

  it("subcoleção não cadastrada e lançamento fora da lista levam aviso", () => {
    carregou(entrada([
      card({ id: "n1", subcolecao: "Resort X", semana: "1" }),   // subcoleção que não existe na coleção
      card({ id: "f1", semana: "4" }),                             // lançamento 4 fora de semanas[] da Fall 1
    ]));
    pagina();
    expect(texto()).toContain("Resort X");
    expect(texto()).toContain("subcoleção não cadastrada");
    expect(texto()).toContain("fora da lista");
  });

  it("'Mostrar reprovados' vai para a leitura; o interruptor começa desligado", () => {
    carregou(entrada([card()]));
    pagina();
    expect(m.chamadasDados[0][1]).toBe(false);
    const interruptor = container!.querySelector("#mural-mostrar-reprovados") as HTMLElement;
    act(() => { interruptor.click(); });
    expect(m.chamadasDados[m.chamadasDados.length - 1][1]).toBe(true);
  });
});

describe("Mural — peça: datas e selos", () => {
  it("Lacre mostra o dia em HORA LOCAL (meio-dia UTC = o mesmo dia em qualquer fuso)", () => {
    montar(createElement(MuralPeca, { card: card({ lacrado: true, lacradoEm: "2026-02-04T12:00:00+00:00" }), mostrarDatas: true }));
    expect(texto()).toContain("Lacre 04/02");
    expect(texto()).not.toContain("sem lacre");
  });

  it("lacrado sem data não diz 'sem lacre'", () => {
    montar(createElement(MuralPeca, { card: card({ lacrado: true, lacradoEm: null }), mostrarDatas: true }));
    expect(texto()).not.toContain("sem lacre");
  });

  it("PA e PI levam a sigla do token; a tag fica no canto superior esquerdo e usa o token, não cor solta", () => {
    montar(createElement(MuralPeca, { card: card({ origem: "revenda" }), mostrarDatas: false }));
    expect(texto()).toContain("PA");
    const tag = container!.querySelector("[data-mural-tag]") as HTMLElement;
    expect(tag.getAttribute("data-mural-tag")).toBe("PA");
    expect(tag.getAttribute("style")).toContain("var(--mural-tag-pa)");
  });

  it("borda vermelha só quando há pedido pendente; clicar abre (devolve o card)", () => {
    const abertos: string[] = [];
    montar(createElement(MuralPeca, { card: card(), mostrarDatas: true, pendente: true, onAbrir: (c: MuralCard) => abertos.push(c.id) }));
    const botao = container!.querySelector("button[data-mural-peca]") as HTMLButtonElement;
    expect(botao.className).toContain("border-destructive");
    act(() => { botao.click(); });
    expect(abertos).toEqual(["k1"]);
  });

  it("sem pedido pendente a borda é a comum", () => {
    montar(createElement(MuralPeca, { card: card(), mostrarDatas: true }));
    const botao = container!.querySelector("button[data-mural-peca]") as HTMLButtonElement;
    expect(botao.className).not.toContain("border-destructive");
  });
});

describe("Mural — foto da peça (carga preguiçosa, hierarquia, fonte)", () => {
  it("antes de ficar perto da tela: quadro cinza, SEM assinar a URL; depois: a foto e a fonte no canto", () => {
    io.modo = "manual";
    montar(createElement(MuralPeca, { card: card({ fontesFoto: { croqui_url: "loja/croqui.png", fotos_modelo: [] } }), mostrarDatas: true }));
    expect(imgs().length).toBe(0);
    expect(m.assinadas.length).toBe(0);
    expect(container!.querySelector("[data-mural-foto='aguardando']")).not.toBeNull();

    const alvo = container!.querySelector("[data-mural-foto]") as HTMLElement;
    act(() => { dispararPerto(alvo); });
    expect(imgs().length).toBe(1);
    expect(imgs()[0].getAttribute("src")).toBe("https://assinada/modelos/loja/croqui.png");
    expect(m.assinadas).toContainEqual(["loja/croqui.png", "modelos"]);
    expect(texto()).toContain("croqui");
  });

  it("o observador usa a margem de 600 px", () => {
    io.modo = "manual";
    montar(createElement(MuralPeca, { card: card(), mostrarDatas: true }));
    expect(io.instancias.some((i) => i.opcoes?.rootMargin === "600px")).toBe(true);
  });

  it("foto do modelo vence o croqui (a hierarquia é do useFotoUrl) e a fonte diz 'modelo'", () => {
    montar(createElement(MuralPeca, { card: card({ fontesFoto: { fotos_modelo: ["loja/modelo.jpg"], croqui_url: "loja/croqui.png" } }), mostrarDatas: true }));
    expect(imgs()[0].getAttribute("src")).toBe("https://assinada/modelos/loja/modelo.jpg");
    expect(texto()).toContain("modelo");
  });

  it("sem nenhuma foto: placeholder, sem <img>", () => {
    montar(createElement(MuralPeca, { card: card({ fontesFoto: {} }), mostrarDatas: true }));
    expect(imgs().length).toBe(0);
    expect(container!.querySelector("[data-mural-foto='sem-foto']")).not.toBeNull();
  });
});

// ───────────────────────── Task 5: o que a revisão da Task 4 pediu ─────────────────────────
describe("Mural — leitura em andamento não mexe no quadro (Task 4, Minor 1 e 4)", () => {
  const tique = () => new Promise<void>((r) => setTimeout(r, 5)); // o TanStack avisa quem observa num setTimeout(0)
  /** Começa uma leitura ["mural-dados", …] que só termina quando o teste manda. Devolve quem a termina. */
  async function leituraEmAndamento() {
    let liberar!: () => void;
    const espera = new Promise<string>((r) => { liberar = () => r("ok"); });
    let fim!: Promise<unknown>;
    await act(async () => { fim = qcAtual!.fetchQuery({ queryKey: ["mural-dados", "teste"], queryFn: () => espera }); await tique(); });
    return async () => { await act(async () => { liberar(); await fim; await tique(); }); };
  }

  it("uma leitura em andamento (e o fim dela) NÃO re-renderiza a aba do quadro nem as peças", async () => {
    carregou(entrada([card()]));
    pagina();
    const renders = m.chamadasDados.length;
    const assinaturas = m.assinadas.length;
    const terminar = await leituraEmAndamento();
    expect(qcAtual!.isFetching({ queryKey: ["mural-dados"] })).toBe(1);
    await terminar();
    expect(qcAtual!.isFetching({ queryKey: ["mural-dados"] })).toBe(0);
    expect(m.chamadasDados.length).toBe(renders);
    expect(m.assinadas.length).toBe(assinaturas);
  });

  it("no erro, 'Tentar de novo' vira 'Tentando…' (desabilitado) enquanto há leitura em andamento e volta depois", async () => {
    Object.assign(m.dados, { faixas: [], entrada: null, erro: true, carregando: false });
    pagina();
    const botao = () => Array.from(container!.querySelectorAll("button")).find((b) => /Tentar de novo|Tentando/.test(b.textContent ?? "")) as HTMLButtonElement;
    expect(botao().textContent).toBe("Tentar de novo");
    expect(botao().disabled).toBe(false);
    const terminar = await leituraEmAndamento();
    expect(botao().textContent).toBe("Tentando…");
    expect(botao().disabled).toBe(true);
    await terminar();
    expect(botao().textContent).toBe("Tentar de novo");
    expect(botao().disabled).toBe(false);
  });
});
