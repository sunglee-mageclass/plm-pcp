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

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

// ───────────────────────── mocks ─────────────────────────
const m = vi.hoisted(() => ({
  assinadas: [] as Array<[string | null | undefined, string | undefined]>,
  dados: { faixas: [] as unknown[], entrada: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {}, pedidosPendentes: {} as Record<string, unknown>, resultadosTroca: {} as Record<string, unknown> },
  chamadasDados: [] as Array<[unknown, boolean, unknown]>,
  colecoes: { opcoes: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {} },
  pref: { valor: [] as string[], gravacoes: [] as string[][], chamadas: [] as string[][] },
  /** Quem olha: `null` = edita tudo; um conjunto = as ÚNICAS chaves que edita (a opção Fotos de referência do Mural + a BASE, e assim por diante; Task 11). */
  perm: { concede: null as Set<string> | null },
}));

vi.mock("@/hooks/useSignedUrl", () => ({
  useSignedUrl: (path: string | null | undefined, bucket?: string) => {
    m.assinadas.push([path, bucket]);
    return path ? `https://assinada/${bucket}/${path}` : null;
  },
}));
vi.mock("@/hooks/useMuralDados", () => ({
  useMuralDados: (filtro: unknown, reprovados: boolean, vista?: unknown) => { m.chamadasDados.push([filtro, reprovados, vista]); return m.dados; },
}));
vi.mock("@/hooks/useMuralColecoes", () => ({ useMuralColecoes: () => m.colecoes }));
vi.mock("@/hooks/useMuralEtapas", () => ({ useMuralEtapas: () => ({ etapas: null, carregando: false, erro: false, tentarDeNovo: () => {} }) }));   // Task 16E: a config das etapas da peça não é o assunto deste arquivo (o supabase de mentira daqui não a lê)
// o contador de "Aprovações" no nome da aba (Task 16) lê os pedidos pendentes: aqui nada chega ao cliente do supabase (o `.env` aponta para produção)
vi.mock("@/hooks/useMuralPedidos", () => ({ useMuralPedidos: () => ({ itens: undefined, carregando: false, erro: false, tentando: false, tentarDeNovo: () => {} }) }));
vi.mock("@/hooks/useUiPrefs", () => ({
  useUserPref: (tipo: string, tela: string, chave: string) => { m.pref.chamadas.push([tipo, tela, chave]); return [m.pref.valor, (v: string[]) => { m.pref.gravacoes.push(v); }]; },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, canView: () => true, canEdit: (chave: string) => m.perm.concede === null || m.perm.concede.has(chave), session: null, loading: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  const { createElement: h } = await import("react");
  // `useBlocker`: a janela das fotos de referência (Task 12B) usa o guarda de "alterações não salvas"; aqui não há roteador e, em modal, o guarda age só no fechar
  return { ...actual, Link: (p: { to?: string; children?: unknown }) => h("a", { href: p.to }, p.children as never), useBlocker: () => ({ status: "idle" }) };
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
const { referenciasDoPainel, colunasDaGrade, gradeDasReferencias } = await import("@/components/mural/MuralReferencias");
const { ReadOnlyScope } = await import("@/components/RequirePermission");

// ───────────────────────── fixtures ─────────────────────────
const COLECAO: MuralColecao = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB: MuralSubcolecao = {
  id: "s1", colecaoId: "c1", nome: "Fall 1", ordem: 1, semanas: ["1", "2"], datas: { "1": "2026-02-18", "2": "2026-03-04" }, dataPadrao: null,
};
function card(over: Partial<MuralCard> = {}): MuralCard {
  return {
    id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: "a1",
    reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: { fotos_modelo: ["loja/lis.jpg"] }, fotosReferencia: [], ...over,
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
  m.assinadas.length = 0; m.chamadasDados.length = 0; m.pref.gravacoes.length = 0; m.pref.chamadas.length = 0;
  m.pref.valor = ["id:c1"];
  m.perm.concede = null;
  Object.assign(m.colecoes, { opcoes: [COLECAO], carregando: false, erro: false, tentarDeNovo: () => {} });
  Object.assign(m.dados, { faixas: [], entrada: null, carregando: false, erro: false, tentarDeNovo: () => {}, referencias: [], arranjos: [], aparencias: [] });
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
    expect(texto()).not.toContain("do card REF 1234"); // a legenda saiu (7c); a REF fica no title e no alt
    expect(container!.querySelector("[data-mural-referencia='loja/ref-1.jpg']")!.getAttribute("title")).toBe("do card REF 1234");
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

  it("sem coleção marcada mostra TODAS as coleções (nunca o convite); o convite só vale para a loja sem coleção nenhuma", () => {
    m.pref.valor = [];
    carregou(entrada([card()]));
    pagina();
    expect(texto()).not.toContain("Escolha uma coleção");
    expect(texto()).not.toContain("Tentar de novo");
    expect(container!.querySelectorAll("[data-mural-ancora]").length).toBeGreaterThan(0);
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

  it("contorno amarelo só quando há pedido pendente; clicar abre (devolve o card)", () => {
    const abertos: string[] = [];
    montar(createElement(MuralPeca, { card: card(), mostrarDatas: true, pendente: true, onAbrir: (c: MuralCard) => abertos.push(c.id) }));
    const botao = container!.querySelector("button[data-mural-peca]") as HTMLButtonElement;
    expect(botao.className).toContain("border-mural-pedido");
    expect(botao.className).not.toContain("border-destructive");
    act(() => { botao.click(); });
    expect(abertos).toEqual(["k1"]);
  });

  it("sem pedido pendente a borda é a comum", () => {
    montar(createElement(MuralPeca, { card: card(), mostrarDatas: true }));
    const botao = container!.querySelector("button[data-mural-peca]") as HTMLButtonElement;
    expect(botao.className).toContain("border-border");
    expect(botao.className).not.toMatch(/border-(mural-pedido|destructive|success)\b/);
  });

  it("resultado não confirmado: recusado = vermelho, aprovado = verde (a peça sozinha, por prop); pendente vence o resultado", () => {
    montar(createElement(MuralPeca, { card: card(), mostrarDatas: true, resultado: "recusado" }));
    expect((container!.querySelector("button[data-mural-peca]") as HTMLButtonElement).className).toContain("border-destructive");
    act(() => { root!.render(createElement(MuralPeca, { card: card(), mostrarDatas: true, resultado: "aprovado" })); });
    expect((container!.querySelector("button[data-mural-peca]") as HTMLButtonElement).className).toContain("border-success");
    act(() => { root!.render(createElement(MuralPeca, { card: card(), mostrarDatas: true, resultado: "aprovado", pendente: true })); });
    expect((container!.querySelector("button[data-mural-peca]") as HTMLButtonElement).className).toContain("border-mural-pedido");
  });

  // Minor R3 (ui-padroes): o estado nunca é SÓ cor (vermelho × verde é o par pior para daltonismo): a dica da peça (`title`) diz o estado da troca e o lacre, e o leitor de tela também.
  describe("o estado da troca e o lacre também em palavras (title e aria-label)", () => {
    const peca = () => container!.querySelector("button[data-mural-peca]") as HTMLButtonElement;
    it("sem troca e sem lacre: o title é só o nome (REF) e o aria-label o de sempre", () => {
      montar(createElement(MuralPeca, { card: card(), mostrarDatas: true }));
      expect(peca().getAttribute("title")).toBe("Blusa Lis (REF 1234)");
      expect(peca().getAttribute("aria-label")).toBe("Blusa Lis (REF 1234), INT");
    });
    it("pedido pendente = 'Troca pedida'; recusado = 'Troca recusada'; aprovado = 'Troca aprovada' (o pendente vence o resultado)", () => {
      montar(createElement(MuralPeca, { card: card(), mostrarDatas: true, pendente: true }));
      expect(peca().getAttribute("title")).toBe("Blusa Lis (REF 1234) · Troca pedida");
      act(() => { root!.render(createElement(MuralPeca, { card: card(), mostrarDatas: true, resultado: "recusado" })); });
      expect(peca().getAttribute("title")).toBe("Blusa Lis (REF 1234) · Troca recusada");
      act(() => { root!.render(createElement(MuralPeca, { card: card(), mostrarDatas: true, resultado: "aprovado" })); });
      expect(peca().getAttribute("title")).toBe("Blusa Lis (REF 1234) · Troca aprovada");
      act(() => { root!.render(createElement(MuralPeca, { card: card(), mostrarDatas: true, resultado: "recusado", pendente: true })); });
      expect(peca().getAttribute("title")).toBe("Blusa Lis (REF 1234) · Troca pedida");
    });
    it("lacrada = 'Lacrada' (title e aria-label), sozinha ou somada ao estado da troca", () => {
      montar(createElement(MuralPeca, { card: card({ lacrado: true }), mostrarDatas: true }));
      expect(peca().getAttribute("title")).toBe("Blusa Lis (REF 1234) · Lacrada");
      expect(peca().getAttribute("aria-label")).toBe("Blusa Lis (REF 1234), INT, lacrada");
      act(() => { root!.render(createElement(MuralPeca, { card: card({ lacrado: true }), mostrarDatas: true, resultado: "aprovado" })); });
      expect(peca().getAttribute("title")).toBe("Blusa Lis (REF 1234) · Troca aprovada · Lacrada");
      expect(peca().getAttribute("aria-label")).toBe("Blusa Lis (REF 1234), INT, troca aprovada, lacrada");
    });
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

// ───────────────────────── Correção 7c (achados do dono na prévia da Parte 1) ─────────────────────────
const COLECAO2: MuralColecao = { chave: "id:c2", id: "c2", nome: "WINTER 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const COLECAO_TXT: MuralColecao = { chave: "txt:Verão antigo", id: null, nome: "Verão antigo", tipo: null, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB2: MuralSubcolecao = { id: "s2", colecaoId: "c2", nome: "Winter 1", ordem: 1, semanas: ["1"], datas: { "1": "2026-06-10" }, dataPadrao: null };
const entradaDuas = () => entrada(
  [card(), card({ id: "k9", ref: "9000", colecaoChave: "id:c2", subcolecao: "Winter 1" })],
  { colecoes: [COLECAO, COLECAO2], subcolecoes: [SUB, SUB2] },
);
const ultimoFiltro = () => m.chamadasDados[m.chamadasDados.length - 1][0];
const faixasNaTela = () => Array.from(container!.querySelectorAll('[data-mural-tipo="faixa"]')).map((e) => e.getAttribute("data-mural-ancora"));

describe("Mural — sem coleção marcada = TODAS (7c, item 1)", () => {
  it("sem marcação: uma faixa por coleção do filtro, na ordem em que o filtro as lista, e a leitura recebe TODAS", () => {
    m.pref.valor = [];
    Object.assign(m.colecoes, { opcoes: [COLECAO, COLECAO2, COLECAO_TXT] });
    carregou(entradaDuas());
    pagina();
    expect(ultimoFiltro()).toEqual({ colecaoIds: ["c1", "c2"], textos: ["Verão antigo"] });
    expect(faixasNaTela().slice(0, 2)).toEqual(["faixa:id:c1", "faixa:id:c2"]);
    expect(texto()).toContain("FALL 27");
    expect(texto()).toContain("WINTER 27");
    expect(texto()).not.toContain("Escolha uma coleção");
  });

  it("o texto ao lado do filtro diz 'Coleção: todas'; marcando uma, diz o nome dela", () => {
    m.pref.valor = [];
    Object.assign(m.colecoes, { opcoes: [COLECAO, COLECAO2] });
    carregou(entradaDuas());
    pagina();
    expect(texto()).toContain("Coleção: todas");
    expect(texto()).not.toContain("Nenhuma coleção marcada");
    act(() => { root?.unmount(); });
    container!.remove();
    m.pref.valor = ["id:c2"];
    pagina();
    expect(texto()).toContain("Coleção: WINTER 27");
    expect(texto()).not.toContain("Coleção: todas");
  });

  it("marcar coleções continua restringindo a leitura a elas", () => {
    m.pref.valor = ["id:c2"];
    Object.assign(m.colecoes, { opcoes: [COLECAO, COLECAO2, COLECAO_TXT] });
    carregou(entradaDuas());
    pagina();
    expect(ultimoFiltro()).toEqual({ colecaoIds: ["c2"], textos: [] });
  });

  it("'todas' NUNCA é gravada na preferência (só a escolha da própria pessoa é)", () => {
    m.pref.valor = [];
    Object.assign(m.colecoes, { opcoes: [COLECAO, COLECAO2] });
    carregou(entradaDuas());
    pagina();
    expect(m.pref.gravacoes).toEqual([]);
    expect(m.pref.chamadas.filter(([tipo, , chave]) => tipo === "filtro" && chave === "colecoes").length).toBeGreaterThan(0);
  });

  it("a vista guardada de 'todas' tem chave própria e estável: 'vista:todas'; com marcação, 'vista:' + as chaves", () => {
    m.pref.valor = [];
    Object.assign(m.colecoes, { opcoes: [COLECAO, COLECAO2] });
    carregou(entradaDuas());
    pagina();
    expect(m.pref.chamadas).toContainEqual(["ui", "mural", "vista:todas"]);
    act(() => { root?.unmount(); });
    container!.remove();
    m.pref.chamadas.length = 0;
    m.pref.valor = ["id:c2", "id:c1"];
    pagina();
    expect(m.pref.chamadas).toContainEqual(["ui", "mural", "vista:id:c1,id:c2"]);
    expect(m.pref.chamadas).not.toContainEqual(["ui", "mural", "vista:todas"]);
  });

  it("coleção nova entre as opções NÃO muda a chave da vista de 'todas'", () => {
    m.pref.valor = [];
    Object.assign(m.colecoes, { opcoes: [COLECAO] });
    carregou(entrada([card()]));
    pagina();
    const antes = m.pref.chamadas.filter(([t]) => t === "ui").map((c) => c[2]);
    act(() => { root?.unmount(); });
    container!.remove();
    m.pref.chamadas.length = 0;
    Object.assign(m.colecoes, { opcoes: [COLECAO, COLECAO2] });
    carregou(entradaDuas());
    pagina();
    const depois = m.pref.chamadas.filter(([t]) => t === "ui").map((c) => c[2]);
    expect(new Set(antes)).toEqual(new Set(["vista:todas"]));
    expect(new Set(depois)).toEqual(new Set(["vista:todas"]));
  });

  it("a loja sem coleção nenhuma (lista CARREGADA e vazia) mostra 'Nenhuma coleção cadastrada.' e não lê nada", () => {
    m.pref.valor = [];
    Object.assign(m.colecoes, { opcoes: [] });
    pagina();
    expect(texto()).toContain("Nenhuma coleção cadastrada.");
    expect(texto()).not.toContain("Escolha uma coleção");
    expect(texto()).not.toContain("Tentar de novo");
    expect(container!.querySelectorAll("[data-mural-ancora]").length).toBe(0);
    expect(ultimoFiltro()).toEqual({ colecaoIds: [], textos: [] });
  });

  it("lista de opções ainda sem dado (carregando ou com erro) NUNCA vira 'Nenhuma coleção cadastrada.'", () => {
    Object.assign(m.colecoes, { opcoes: null, carregando: true });
    pagina();
    expect(texto()).not.toContain("Nenhuma coleção cadastrada.");
    expect(texto()).toContain("Carregando");
    act(() => { root?.unmount(); });
    container!.remove();
    Object.assign(m.colecoes, { opcoes: null, carregando: false, erro: true });
    pagina();
    expect(texto()).not.toContain("Nenhuma coleção cadastrada.");
    expect(texto()).toContain("Tentar de novo");
  });

  it("loja resolvida sem loja ativa (leitura nem pedida: opcoes null, sem carregar e sem erro) mostra 'Nenhuma coleção cadastrada.', não carregamento eterno", () => {
    Object.assign(m.colecoes, { opcoes: null, carregando: false, erro: false });
    pagina();
    expect(texto()).toContain("Nenhuma coleção cadastrada.");
    expect(texto()).not.toContain("Carregando");
    expect(texto()).not.toContain("Tentar de novo");
  });

  it("filtro guardado só com coleção que não existe mais: mostra todas (e não regrava a preferência)", () => {
    m.pref.valor = ["id:apagada"];
    Object.assign(m.colecoes, { opcoes: [COLECAO, COLECAO2] });
    carregou(entradaDuas());
    pagina();
    expect(ultimoFiltro()).toEqual({ colecaoIds: ["c1", "c2"], textos: [] });
    expect(texto()).toContain("Coleção: todas");
    expect(m.pref.gravacoes).toEqual([]);
  });
});

describe("Mural — lançamento com 5 colunas de peças (7c, item 2)", () => {
  const seis = () => Array.from({ length: 6 }, (_, i) => card({ id: `p${i + 1}`, ref: `${100 + i}` }));
  const grade = () => container!.querySelector<HTMLElement>("[data-mural-fila] > div")!;
  const colunasDe = (el: HTMLElement) => { const t = el.style.gridTemplateColumns; return { n: Number(/repeat\((\d+),/.exec(t)?.[1] ?? 0), t }; };

  it("a fila é uma grade de 5 colunas da largura da peça: 6 peças dão 2 linhas, 5 dão 1", () => {
    carregou(entrada(seis()));
    pagina();
    const g = grade();
    expect(g.className).toContain("grid");
    expect(g.className).not.toContain("flex-wrap");
    expect(colunasDe(g).t).toBe("repeat(5, 5rem)");
    expect(g.querySelectorAll(":scope > button[data-mural-peca]").length).toBe(6);
    expect(Math.ceil(g.children.length / colunasDe(g).n)).toBe(2);
    act(() => { root?.unmount(); });
    container!.remove();
    carregou(entrada(seis().slice(0, 5)));
    pagina();
    expect(Math.ceil(grade().children.length / colunasDe(grade()).n)).toBe(1);
  });

  it("a peça tem a largura da coluna (w-20 = 5rem) e o bloco cabe exatamente as 5 colunas com o espaçamento (26,5rem)", () => {
    carregou(entrada(seis()));
    pagina();
    expect(container!.querySelector("button[data-mural-peca]")!.className).toContain("w-20");
    const bloco = container!.querySelector<HTMLElement>("[data-mural-bloco]")!;
    expect(bloco.className).toContain("w-[26.5rem]");
    expect(bloco.className).not.toContain("w-[17rem]");
    expect(grade().className).toContain("gap-1.5"); // 5 × 5rem + 4 × 0,375rem = 26,5rem
  });
});

describe("Mural — fotos de referência: altura fixa e grade que se ajusta (7c, item 4; 7d, item 1)", () => {
  const cardComRefs = (n: number) => card({ fotosReferencia: Array.from({ length: n }, (_, i) => `loja/r${i + 1}.jpg`) });
  const area = () => container!.querySelector<HTMLElement>("[data-mural-referencias]")!;
  /** Lê as medidas (em rem) que a grade põe no estilo: colunas (quantas × largura da célula) e a altura das linhas. */
  const medidas = (a: HTMLElement) => {
    const estilo = a.getAttribute("style") ?? "";
    const col = /grid-template-columns:\s*repeat\((\d+),\s*([\d.]+)rem\)/.exec(estilo);
    const lin = /grid-auto-rows:\s*([\d.]+)rem/.exec(estilo);
    return { colunas: Number(col?.[1] ?? 0), larguraRem: Number(col?.[2] ?? 0), alturaRem: Number(lin?.[1] ?? 0), estilo };
  };

  it.each([[1, 1, 1, 12], [2, 2, 1, 12], [3, 2, 2, 6], [4, 2, 2, 6], [9, 5, 2, 6], [11, 4, 3, 4], [49, 10, 5, 2.4]])(
    "%i foto(s): %i coluna(s) × %i linha(s), cada foto com %f rem de altura; a área continua com os mesmos 12rem",
    (n, colunas, linhas, lado) => {
      carregou(entrada([cardComRefs(n)]));
      pagina();
      const a = area();
      const med = medidas(a);
      expect(a.className).toContain("h-48"); // 12rem, igual em todo painel
      expect(med.colunas).toBe(colunas);
      expect(med.alturaRem).toBeCloseTo(lado, 3);
      expect(linhas * med.alturaRem).toBeCloseTo(12, 3); // as linhas ocupam a altura da área, nunca mais
      expect(a.querySelectorAll("figure").length).toBe(n);
      expect(a.className).not.toContain("overflow-y"); // nunca cria rolagem
      expect(a.className).not.toMatch(/\bgap-/); // o respiro é dentro da célula: um gap passaria dos 12rem
    },
  );

  it.each([1, 2, 9, 49])("%i foto(s): a célula é SEMPRE em pé (largura = 0,75 × altura), com tamanho fixo que não estica com a largura do painel e a foto preenche a célula recortando o centro", (n) => {
    carregou(entrada([cardComRefs(n)]));
    pagina();
    const a = area();
    const med = medidas(a);
    expect(med.larguraRem).toBeCloseTo(0.75 * med.alturaRem, 3);
    expect(med.larguraRem).toBeLessThan(med.alturaRem); // nunca mais larga que alta
    // trilhas em rem fixo: nada de `fr`, `%` ou `auto` (a sobra de largura do painel fica vazia à direita)
    expect(med.estilo).not.toMatch(/\bfr\b|\dfr|%|auto-fit|auto-fill|minmax/);
    expect(a.className).toMatch(/\bjustify-start\b/);
    expect(a.className).toMatch(/\bcontent-start\b/);
    const figuras = Array.from(a.querySelectorAll("figure"));
    expect(figuras.length).toBe(n);
    for (const f of figuras) {
      expect(f.className).toContain("h-full");
      expect(f.className).toContain("w-full"); // preenche a célula (o tamanho dela é o da grade)
      expect(f.className).not.toMatch(/\baspect-/); // o formato vem da grade, não da figura
    }
    for (const img of Array.from(a.querySelectorAll("img"))) expect(img.className).toContain("object-cover"); // recorte central
  });

  it("não há legenda: nenhum figcaption e nenhum texto 'do card REF'; a REF fica no title e no alt", () => {
    carregou(entrada([cardComRefs(2), card({ id: "k2", ref: null, fotosReferencia: ["loja/sem-ref.jpg"] })]));
    pagina();
    expect(container!.querySelectorAll("figcaption").length).toBe(0);
    expect(texto()).not.toContain("do card REF");
    const f1 = container!.querySelector("[data-mural-referencia='loja/r1.jpg']")!;
    expect(f1.getAttribute("title")).toBe("do card REF 1234");
    expect(container!.querySelector("[data-mural-referencia='loja/sem-ref.jpg']")!.getAttribute("title")).toBe("do card sem REF");
    expect(imgs().map((i) => i.getAttribute("alt"))).toContain("Foto de referência do card REF 1234");
  });

  it("painel sem referência: a MESMA altura fixa, com o texto de antes centralizado", () => {
    carregou(entrada([card()]));
    pagina();
    const vazio = Array.from(container!.querySelectorAll("p")).find((p) => (p.textContent ?? "").includes("Sem fotos de referência"))!;
    expect(vazio).toBeDefined();
    expect(vazio.className).toContain("h-48");
    expect(vazio.className).toMatch(/items-center/);
    expect(vazio.className).toMatch(/justify-center/);
    expect(vazio.className).toContain("text-center");
  });

  it("linhasDaGrade: ceil(n / colunas); colunasDaGrade segue exportada com o mesmo contrato", async () => {
    const { linhasDaGrade } = await import("@/components/mural/MuralReferencias");
    expect([1, 2, 4, 5, 7, 10, 40].map(linhasDaGrade)).toEqual([1, 1, 2, 2, 3, 3, 7]);
    expect(linhasDaGrade(0)).toBe(1);
    expect([1, 4, 5, 40].map(colunasDaGrade)).toEqual([1, 2, 3, 6]);
  });

  it("gradeDasReferencias: o MENOR número de linhas em que as fotos em pé (largura = 0,75 × altura) cabem em 24rem de largura", () => {
    expect(gradeDasReferencias(1)).toEqual({ linhas: 1, colunas: 1, ladoRem: 12 });
    expect(gradeDasReferencias(2)).toEqual({ linhas: 1, colunas: 2, ladoRem: 12 });
    expect(gradeDasReferencias(3)).toEqual({ linhas: 2, colunas: 2, ladoRem: 6 });
    expect(gradeDasReferencias(9)).toEqual({ linhas: 2, colunas: 5, ladoRem: 6 });
    expect(gradeDasReferencias(11)).toEqual({ linhas: 3, colunas: 4, ladoRem: 4 });
    const g49 = gradeDasReferencias(49);
    expect([g49.linhas, g49.colunas]).toEqual([5, 10]);
    expect(g49.ladoRem).toBeCloseTo(2.4, 9);
  });

  it("gradeDasReferencias: n vazio ou sem sentido vira 1 × 1 do tamanho da área; altura e largura máxima são parâmetros", () => {
    for (const n of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) expect(gradeDasReferencias(n)).toEqual({ linhas: 1, colunas: 1, ladoRem: 12 });
    expect(gradeDasReferencias(9, 12, 100)).toEqual({ linhas: 1, colunas: 9, ladoRem: 12 }); // painel largo: tudo numa linha
    expect(gradeDasReferencias(2, 8, 24)).toEqual({ linhas: 1, colunas: 2, ladoRem: 8 });
  });

  it("gradeDasReferencias, para 1 a 300 fotos: cabem todas, a largura nunca passa do máximo, as linhas ocupam a altura da área e nenhuma linha a menos serviria", () => {
    for (let n = 1; n <= 300; n++) {
      const { linhas, colunas, ladoRem } = gradeDasReferencias(n);
      expect(linhas * colunas).toBeGreaterThanOrEqual(n);
      expect(colunas).toBe(Math.ceil(n / linhas));
      expect(linhas * ladoRem).toBeCloseTo(12, 9);
      expect(colunas * ladoRem * 0.75).toBeLessThanOrEqual(24 + 1e-9);
      if (linhas > 1) {
        const r = linhas - 1;
        expect(Math.ceil(n / r) * ((12 / r) * 0.75)).toBeGreaterThan(24); // com uma linha a menos estouraria a largura
      }
    }
  });
});

// ── tela cheia ──
const tc = { el: null as Element | null, pedidas: [] as Element[], saidas: 0 };
const caixa = () => container!.querySelector<HTMLElement>("[data-mural-caixa]")!;
const botaoTela = () => container!.querySelector<HTMLButtonElement>('button[aria-label="Tela cheia"], button[aria-label="Sair da tela cheia"]')!;
const avisarMudanca = () => act(() => { document.dispatchEvent(new Event("fullscreenchange")); });
const tecla = (key: string, prevenida = false) => act(() => {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  if (prevenida) e.preventDefault();
  document.dispatchEvent(e);
});
/** `com` = o navegador entende tela cheia; `sem` = não existe `requestFullscreen` (iPhone); `rejeita` = existe mas o navegador recusa. */
function preparaTelaCheia(modo: "com" | "sem" | "rejeita" = "com") {
  tc.el = null; tc.pedidas.length = 0; tc.saidas = 0;
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => tc.el });
  Object.defineProperty(document, "exitFullscreen", { configurable: true, writable: true, value: () => { tc.saidas += 1; tc.el = null; return Promise.resolve(); } });
  Object.defineProperty(document.documentElement, "requestFullscreen", {
    configurable: true, writable: true,
    value: modo === "sem" ? undefined : function (this: Element) { tc.pedidas.push(this); return modo === "rejeita" ? Promise.reject(new Error("recusado")) : Promise.resolve(); },
  });
}
afterEach(() => {
  delete (document as any).fullscreenElement;
  delete (document as any).exitFullscreen;
  delete (document.documentElement as any).requestFullscreen;
});

describe("Mural — botão de tela cheia (7c, item 3)", () => {
  const abrirQuadro = () => { carregou(entrada([card()])); pagina(); };

  it("a barra tem o botão 'Tela cheia' (aria-label e title); começa desligado, com a caixa no fluxo normal", () => {
    preparaTelaCheia();
    abrirQuadro();
    const b = botaoTela();
    expect(b.getAttribute("aria-label")).toBe("Tela cheia");
    expect(b.getAttribute("title")).toBe("Tela cheia");
    expect(b.closest('[role="toolbar"]')).not.toBeNull();
    expect(caixa().getAttribute("data-tela-cheia")).toBe("false");
    expect(caixa().className).not.toContain("fixed");
  });

  it("clicar liga: a caixa ocupa a tela toda (acima do topo, abaixo do painel da peça) e pede tela cheia do DOCUMENTO inteiro", () => {
    preparaTelaCheia();
    abrirQuadro();
    act(() => { botaoTela().click(); });
    expect(caixa().getAttribute("data-tela-cheia")).toBe("true");
    for (const c of ["fixed", "inset-0", "bg-background", "z-40"]) expect(caixa().className).toContain(c);
    expect(tc.pedidas).toEqual([document.documentElement]); // o documento, NÃO o quadro: o painel da peça (portal no body) tem de abrir por cima
    expect(botaoTela().getAttribute("aria-label")).toBe("Sair da tela cheia");
    expect(botaoTela().getAttribute("title")).toBe("Sair da tela cheia");
    const janela = container!.querySelector<HTMLElement>('[data-testid="mural-quadro"]')!;
    expect(janela.className).toContain("h-full");
    expect(janela.className).not.toContain("h-[75vh]");
  });

  it("Task 12L: a legenda não aparece duas vezes — fora da tela cheia só a do cabeçalho; em tela cheia a do cabeçalho fica coberta e a FIXA, no alto da caixa, é a que se vê; ao sair, some", () => {
    preparaTelaCheia();
    abrirQuadro();
    const legendas = () => Array.from(container!.querySelectorAll<HTMLElement>("[data-mural-legenda]"));
    expect(legendas().length).toBe(1);                       // a do cabeçalho da página
    expect(caixa().contains(legendas()[0])).toBe(false);     // fora da caixa do quadro
    expect(container!.querySelector("[data-mural-legenda-fixa]")).toBeNull();
    act(() => { botaoTela().click(); });
    expect(legendas().length).toBe(2);
    const dentro = legendas().filter((l) => caixa().contains(l));
    expect(dentro.length).toBe(1);                           // dentro da caixa há UMA, a fixa
    expect(dentro[0].hasAttribute("data-mural-legenda-fixa")).toBe(true);
    expect(caixa().firstElementChild).toBe(dentro[0]);       // e é a primeira coisa da caixa, antes do quadro
    expect(legendas().find((l) => !caixa().contains(l))!.textContent).toBe(dentro[0].textContent); // a mesma legenda
    act(() => { botaoTela().click(); });
    expect(legendas().length).toBe(1);
    expect(container!.querySelector("[data-mural-legenda-fixa]")).toBeNull();
  });

  it("o navegador sair da tela cheia (Esc → fullscreenchange com fullscreenElement nulo) desliga o modo", () => {
    preparaTelaCheia();
    abrirQuadro();
    act(() => { botaoTela().click(); });
    tc.el = document.documentElement;
    avisarMudanca(); // entrou: continua ligado
    expect(caixa().getAttribute("data-tela-cheia")).toBe("true");
    tc.el = null;
    avisarMudanca(); // saiu pelo Esc do navegador
    expect(caixa().getAttribute("data-tela-cheia")).toBe("false");
    expect(caixa().className).not.toContain("fixed");
    expect(botaoTela().getAttribute("aria-label")).toBe("Tela cheia");
  });

  it("sem requestFullscreen no navegador (iPhone): o modo liga mesmo assim, só a caixa ocupa a janela", () => {
    preparaTelaCheia("sem");
    abrirQuadro();
    act(() => { botaoTela().click(); });
    expect(caixa().getAttribute("data-tela-cheia")).toBe("true");
    expect(tc.pedidas).toEqual([]);
  });

  it("o navegador recusar o pedido não derruba o modo (e não sobra erro solto)", async () => {
    preparaTelaCheia("rejeita");
    abrirQuadro();
    await act(async () => { botaoTela().click(); await Promise.resolve(); });
    expect(tc.pedidas.length).toBe(1);
    expect(caixa().getAttribute("data-tela-cheia")).toBe("true");
  });

  it("clicar de novo desliga e sai da tela cheia do navegador (só se ele estiver em tela cheia)", () => {
    preparaTelaCheia();
    abrirQuadro();
    act(() => { botaoTela().click(); });
    tc.el = document.documentElement;
    act(() => { botaoTela().click(); });
    expect(caixa().getAttribute("data-tela-cheia")).toBe("false");
    expect(tc.saidas).toBe(1);
    act(() => { botaoTela().click(); }); // liga outra vez, agora o navegador recusa-se a entrar: nada para sair
    tc.el = null;
    act(() => { botaoTela().click(); });
    expect(tc.saidas).toBe(1);
    expect(caixa().getAttribute("data-tela-cheia")).toBe("false");
  });

  it("Esc desliga o modo quando o navegador NÃO está em tela cheia (iPhone); com o painel da peça aberto o Esc é dele", () => {
    preparaTelaCheia("sem");
    abrirQuadro();
    act(() => { botaoTela().click(); });
    tecla("Enter");
    expect(caixa().getAttribute("data-tela-cheia")).toBe("true");
    tecla("Escape", true); // quem fecha o painel (Radix) já tratou este Esc
    expect(caixa().getAttribute("data-tela-cheia")).toBe("true");
    tecla("Escape");
    expect(caixa().getAttribute("data-tela-cheia")).toBe("false");
  });

  it("Esc com o navegador em tela cheia é do navegador (o fullscreenchange é quem desliga)", () => {
    preparaTelaCheia();
    abrirQuadro();
    act(() => { botaoTela().click(); });
    tc.el = document.documentElement;
    tecla("Escape");
    expect(caixa().getAttribute("data-tela-cheia")).toBe("true");
  });

  it("entrar e sair NÃO mexe na vista (zoom e posição ficam) nem remonta as peças", () => {
    preparaTelaCheia();
    abrirQuadro();
    const peca = container!.querySelector("button[data-mural-peca]")!;
    const zoom = container!.querySelector('[data-testid="mural-zoom-pct"]')!.textContent;
    const transform = container!.querySelector<HTMLElement>('[data-testid="mural-conteudo"]')!.style.transform;
    const gravacoes = m.pref.gravacoes.length;
    act(() => { botaoTela().click(); });
    act(() => { botaoTela().click(); });
    expect(container!.querySelector("button[data-mural-peca]")).toBe(peca);
    expect(container!.querySelector('[data-testid="mural-zoom-pct"]')!.textContent).toBe(zoom);
    expect(container!.querySelector<HTMLElement>('[data-testid="mural-conteudo"]')!.style.transform).toBe(transform);
    expect(m.pref.gravacoes.length).toBe(gravacoes); // nada vira "a pessoa mexeu na vista"
  });

  it("fechar o quadro com a tela cheia ligada sai da tela cheia do navegador (não deixa o navegador preso)", () => {
    preparaTelaCheia();
    abrirQuadro();
    act(() => { botaoTela().click(); });
    tc.el = document.documentElement;
    act(() => { root?.unmount(); });
    expect(tc.saidas).toBe(1);
  });
});

// ───────────────────────── Correção 7d: coleção nova não derruba o quadro ─────────────────────────
describe("Mural — coleção nova entre as opções não derruba o quadro (7d, item 4)", () => {
  const ultimaVista = () => m.chamadasDados[m.chamadasDados.length - 1][2];
  /** Refaz a página com o que está nos mocks agora (as opções mudaram). */
  const redesenhar = () => act(() => {
    root!.render(createElement(QueryClientProvider, { client: qcAtual! }, createElement(MuralPage, { aba: "quadro", onAba: () => {} })));
  });

  it("a leitura recebe a chave da vista: 'vista:todas' em todas; 'vista:' + as chaves com marcação (é o que prende o desenho anterior)", () => {
    m.pref.valor = [];
    Object.assign(m.colecoes, { opcoes: [COLECAO, COLECAO2] });
    carregou(entradaDuas());
    pagina();
    expect(ultimaVista()).toBe("vista:todas");
    act(() => { root?.unmount(); });
    container!.remove();
    m.pref.valor = ["id:c2", "id:c1"];
    pagina();
    expect(ultimaVista()).toBe("vista:id:c1,id:c2");
  });

  it("coleção nova aparece nas opções com o quadro pronto, em tela cheia: a leitura pede a coleção nova com a MESMA chave de vista, e o quadro, a tela cheia e a peça continuam os mesmos", () => {
    preparaTelaCheia();
    m.pref.valor = [];
    Object.assign(m.colecoes, { opcoes: [COLECAO] });
    carregou(entrada([card()]));
    pagina();
    act(() => { botaoTela().click(); });
    const peca = container!.querySelector("button[data-mural-peca]")!;
    const quadro = container!.querySelector('[data-testid="mural-quadro"]')!;
    expect(caixa().getAttribute("data-tela-cheia")).toBe("true");
    const vistaAntes = ultimaVista();

    Object.assign(m.colecoes, { opcoes: [COLECAO, COLECAO2] });
    redesenhar();

    expect(ultimoFiltro()).toEqual({ colecaoIds: ["c1", "c2"], textos: [] }); // a leitura nova pede a coleção que apareceu…
    expect(ultimaVista()).toBe(vistaAntes); // …sob a mesma chave de vista
    expect(texto()).not.toContain("Carregando o quadro");
    expect(container!.querySelector("button[data-mural-peca]")).toBe(peca); // a mesma peça no DOM (nada foi refeito do zero)
    expect(container!.querySelector('[data-testid="mural-quadro"]')).toBe(quadro);
    expect(caixa().getAttribute("data-tela-cheia")).toBe("true");
  });
});

// ───────────────────────── Task 12B: as fotos de referência do painel (as dos cards + as subidas no Mural, na ordem do arranjo) e a janela ─────────────────────────
describe("Mural — fotos de referência do painel: subidas, ordem, escondidas e a janela (Task 12B)", () => {
  const X1 = "loja/mural/c1/x1.webp";
  const subida = (id: string, over: Record<string, unknown> = {}) => ({ id, colecaoId: "c1", subcolecaoId: "s1", path: `loja/mural/c1/${id}.webp`, enviadoPorNome: "Maria", criadoEm: "2027-01-01T10:00:00+00:00", ...over });
  const arranjo = (over: Record<string, unknown> = {}) => ({ colecaoId: "c1", subcolecaoId: "s1", ordem: [] as string[], escondidas: [] as string[], rev: 2, ...over });
  const cardComFotos = (...fotos: string[]) => card({ fotosReferencia: fotos });
  const painelDe = (nome: string) => Array.from(container!.querySelectorAll<HTMLElement>('[data-mural-tipo="painel"]')).find((a) => a.querySelector("h3")?.textContent === nome)!;
  const areaDe = (nome: string) => painelDe(nome).querySelector<HTMLElement>("[data-mural-referencias]")!;
  const caminhos = (a: HTMLElement) => Array.from(a.querySelectorAll("figure")).map((f) => f.getAttribute("data-mural-referencia"));
  const janela = () => document.querySelector<HTMLElement>("[data-mural-referencias-dialog]");

  it("as subidas entram na área (cards primeiro, depois as subidas por data) e a grade conta só as que aparecem", () => {
    carregou(entrada([cardComFotos("loja/r1.jpg", "loja/r2.jpg")]));
    Object.assign(m.dados, { referencias: [subida("x2", { criadoEm: "2027-01-02T10:00:00+00:00" }), subida("x1")], arranjos: [] });
    pagina();
    const a = areaDe("Fall 1");
    expect(caminhos(a)).toEqual(["loja/r1.jpg", "loja/r2.jpg", X1, "loja/mural/c1/x2.webp"]);
    expect(a.querySelector(`[data-mural-referencia='${X1}']`)!.getAttribute("title")).toBe("subida por Maria");
    expect(a.getAttribute("style")).toMatch(/repeat\(2,/);   // 4 fotos = 2 colunas (a mesma regra de antes: `gradeDasReferencias(4)`)
  });

  it("o arranjo manda na ordem (as duas fontes misturadas) e a foto escondida do card some da área, e a grade conta só as visíveis", () => {
    carregou(entrada([cardComFotos("loja/r1.jpg", "loja/r2.jpg", "loja/r3.jpg")]));
    Object.assign(m.dados, { referencias: [subida("x1")], arranjos: [arranjo({ ordem: [X1, "loja/r3.jpg", "loja/r1.jpg"], escondidas: ["loja/r2.jpg"] })] });
    pagina();
    const a = areaDe("Fall 1");
    expect(caminhos(a)).toEqual([X1, "loja/r3.jpg", "loja/r1.jpg"]);   // r2 escondida: não aparece
    expect(a.querySelector("[data-mural-referencia='loja/r2.jpg']")).toBeNull();
    const estilo = a.getAttribute("style") ?? "";
    expect(/repeat\((\d+),/.exec(estilo)![1]).toBe("2");   // 3 fotos visíveis (e não 4): 2 colunas de 6rem
    expect(/grid-auto-rows:\s*([\d.]+)rem/.exec(estilo)![1]).toBe("6");
    expect(a.querySelectorAll("figure")).toHaveLength(3);
  });

  it("o painel Sem subcoleção e o painel de OUTRA subcoleção têm cada um o seu arranjo e as suas subidas", () => {
    carregou(entrada([cardComFotos("loja/r1.jpg"), card({ id: "k8", ref: "8000", subcolecao: null, fotosReferencia: ["loja/s1.jpg"] })]));
    Object.assign(m.dados, {
      referencias: [subida("x1"), subida("y1", { subcolecaoId: null })],
      arranjos: [arranjo({ ordem: [X1, "loja/r1.jpg"] }), arranjo({ subcolecaoId: null, ordem: ["loja/mural/c1/y1.webp", "loja/s1.jpg"] })],
    });
    pagina();
    expect(caminhos(areaDe("Fall 1"))).toEqual([X1, "loja/r1.jpg"]);
    expect(caminhos(areaDe("Sem subcoleção"))).toEqual(["loja/mural/c1/y1.webp", "loja/s1.jpg"]);
  });

  it("foto subida sem subcoleção faz o painel Sem subcoleção existir mesmo sem peça nenhuma", () => {
    carregou(entrada([], { colecoesComFotoSolta: ["c1"] }));
    Object.assign(m.dados, { referencias: [subida("y1", { subcolecaoId: null })], arranjos: [] });
    pagina();
    expect(caminhos(areaDe("Sem subcoleção"))).toEqual(["loja/mural/c1/y1.webp"]);
  });

  it("painel de subcoleção NÃO cadastrada mostra só as fotos dos cards (sem arranjo nem subidas, que ele não tem)", () => {
    carregou(entrada([card(), card({ id: "k2", ref: "2000", subcolecao: "Outra", fotosReferencia: ["loja/o1.jpg", "loja/o2.jpg"] })]));
    Object.assign(m.dados, { referencias: [subida("x1")], arranjos: [arranjo({ ordem: ["loja/o2.jpg", "loja/o1.jpg"], escondidas: ["loja/o1.jpg"] })] });
    pagina();
    expect(caminhos(areaDe("Outra"))).toEqual(["loja/o1.jpg", "loja/o2.jpg"]);   // a ordem dos cards, nenhuma escondida
  });

  it("coleção só em TEXTO: só as fotos dos cards (sem id não há onde gravar)", () => {
    const c = card({ id: "kt", colecaoChave: "txt:Verão antigo", subcolecao: "Praia", fotosReferencia: ["loja/t1.jpg", "loja/t2.jpg"] });
    carregou(entrada([c], { colecoes: [COLECAO_TXT], subcolecoes: [] }));
    Object.assign(m.dados, { referencias: [subida("x1")], arranjos: [arranjo({ escondidas: ["loja/t1.jpg"] })] });
    pagina();
    expect(caminhos(areaDe("Praia"))).toEqual(["loja/t1.jpg", "loja/t2.jpg"]);
  });

  it("a área é um botão (com o nome do painel); clicar abre a janela do painel, com as fotos na ordem e o botão da origem certa", () => {
    carregou(entrada([cardComFotos("loja/r1.jpg")]));
    Object.assign(m.dados, { referencias: [subida("x1")], arranjos: [arranjo({ ordem: [X1, "loja/r1.jpg"] })] });
    pagina();
    const a = areaDe("Fall 1");
    expect(a.getAttribute("role")).toBe("button");
    expect(a.getAttribute("aria-label")).toBe("Fotos de referência de Fall 1: abrir");
    expect(janela()).toBeNull();
    act(() => { a.click(); });
    expect(janela()).not.toBeNull();
    expect(janela()!.textContent).toContain("Fotos de referência — Fall 1");
    expect(Array.from(janela()!.querySelectorAll("[data-mural-ref-celula]")).map((c) => c.getAttribute("data-mural-ref-celula"))).toEqual([X1, "loja/r1.jpg"]);
    expect(janela()!.querySelector("button[aria-label^='Excluir a foto']")).not.toBeNull();            // a subida se EXCLUI
    expect(janela()!.querySelector("button[aria-label^='Esconder do Mural']")).not.toBeNull();         // a do card se ESCONDE
    expect(container!.querySelector("[data-mural-referencias-dialog]")).toBeNull();                       // fica FORA da janela com zoom do quadro (no Portal)
    // sem mudança, Voltar fecha direto
    act(() => { Array.from(janela()!.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Voltar")!.click(); });
    expect(janela()).toBeNull();
  });

  it("o teclado também abre: Enter na área", () => {
    carregou(entrada([cardComFotos("loja/r1.jpg")]));
    pagina();
    const a = areaDe("Fall 1");
    expect(a.tabIndex).toBe(0);
    act(() => { a.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
    expect(janela()).not.toBeNull();
  });

  it("a área VAZIA também abre a janela (é por ela que se adiciona a primeira foto)", () => {
    carregou(entrada([card()]));
    pagina();
    const a = areaDe("Fall 1");
    expect(a.querySelectorAll("figure")).toHaveLength(0);
    expect(a.textContent).toContain("Sem fotos de referência neste painel.");
    act(() => { a.click(); });
    expect(janela()).not.toBeNull();
    expect(janela()!.textContent).toContain("Este painel ainda não tem fotos de referência.");
    expect(janela()!.querySelector('input[type="file"]')).not.toBeNull();   // quem edita pode adicionar
  });

  it("painel de subcoleção não cadastrada: a janela abre só para olhar (sem adicionar, sem esconder) e diz por quê", () => {
    carregou(entrada([card({ id: "k2", ref: "2000", subcolecao: "Outra", fotosReferencia: ["loja/o1.jpg"] })]));
    pagina();
    act(() => { areaDe("Outra").click(); });
    expect(janela()).not.toBeNull();
    expect(janela()!.querySelector('input[type="file"]')).toBeNull();
    expect(janela()!.querySelector("button[aria-label^='Esconder']")).toBeNull();
    expect(janela()!.textContent).toContain("Cadastre a subcoleção na coleção");
    expect(Array.from(janela()!.querySelectorAll("[data-mural-ref-celula]"))).toHaveLength(1);
  });

  it("quem não tem a opção Fotos de referência abre a janela só para olhar: as visíveis, sem arrastar, sem adicionar, sem Salvar (mesmo editando o Planejamento e o Mural)", () => {
    carregou(entrada([cardComFotos("loja/r1.jpg", "loja/r2.jpg")]));
    Object.assign(m.dados, { referencias: [], arranjos: [arranjo({ escondidas: ["loja/r2.jpg"] })] });
    m.perm.concede = new Set(["criacao_mural", "criacao_planejamento", "criacao_desenvolvimento"]);   // tudo menos a opção `criacao_mural:referencias`
    montar(createElement(ReadOnlyScope, { value: false }, createElement(MuralPage, { aba: "quadro", onAba: () => {} })));
    act(() => { areaDe("Fall 1").click(); });
    expect(janela()).not.toBeNull();
    expect(janela()!.hasAttribute("data-mural-referencias-leitura")).toBe(true);
    expect(Array.from(janela()!.querySelectorAll("[data-mural-ref-celula]")).map((c) => c.getAttribute("data-mural-ref-celula"))).toEqual(["loja/r1.jpg"]);
    expect(janela()!.querySelector('[aria-roledescription="sortable"]')).toBeNull();
    expect(janela()!.querySelector('input[type="file"]')).toBeNull();
    expect(Array.from(janela()!.querySelectorAll("button")).some((b) => b.textContent?.trim() === "Salvar")).toBe(false);
  });

  it("o dado que chega com a janela aberta (outra pessoa subiu uma foto) aparece na janela e na área, sem fechar nada", () => {
    carregou(entrada([cardComFotos("loja/r1.jpg")]));
    pagina();
    act(() => { areaDe("Fall 1").click(); });
    expect(Array.from(janela()!.querySelectorAll("[data-mural-ref-celula]"))).toHaveLength(1);
    Object.assign(m.dados, { referencias: [subida("x1")], arranjos: [] });
    act(() => { root!.render(createElement(QueryClientProvider, { client: qcAtual! }, createElement(MuralPage, { aba: "quadro", onAba: () => {} }))); });
    expect(Array.from(janela()!.querySelectorAll("[data-mural-ref-celula]")).map((c) => c.getAttribute("data-mural-ref-celula"))).toEqual(["loja/r1.jpg", X1]);
    expect(caminhos(areaDe("Fall 1"))).toEqual(["loja/r1.jpg", X1]);
  });
});

// ───────────────────────── Task 12C: a aparência das faixas e dos painéis ─────────────────────────
// Os ids precisam ter FORMATO de uuid: `cssDaAparencia` descarta o alvo cujo id não é uuid (nada vindo do banco entra no texto do `<style>` sem passar por isso).
const U_COL = "c0a00001-0000-4000-8000-000000000001";
const U_SUB = "50b00001-0000-4000-8000-000000000001";
const U_SUB2 = "50b00002-0000-4000-8000-000000000002";
const COL_U: MuralColecao = { chave: `id:${U_COL}`, id: U_COL, nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const COL_TXT_U: MuralColecao = { chave: "txt:Verão antigo", id: null, nome: "Verão antigo", tipo: null, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB_U: MuralSubcolecao = { id: U_SUB, colecaoId: U_COL, nome: "Fall 1", ordem: 1, semanas: ["1"], datas: { "1": "2026-02-18" }, dataPadrao: null };
const SUB_U2: MuralSubcolecao = { id: U_SUB2, colecaoId: U_COL, nome: "Fall 2", ordem: 2, semanas: ["1"], datas: { "1": "2026-03-18" }, dataPadrao: null };
const cardU = (over: Partial<MuralCard> = {}) => card({ colecaoChave: `id:${U_COL}`, ...over });
/** Uma coleção cadastrada (2 subcoleções cadastradas + peça sem subcoleção + peça de subcoleção que não existe) e uma só em texto. */
const entradaU = () => entrada(
  [
    cardU({ id: "u1", subcolecao: "Fall 1" }), cardU({ id: "u2", ref: "2000", subcolecao: "Fall 2" }), cardU({ id: "u3", ref: "3000", subcolecao: null }),
    cardU({ id: "u4", ref: "4000", subcolecao: "Fantasma" }), card({ id: "u5", ref: "5000", colecaoChave: "txt:Verão antigo", subcolecao: null }),
  ],
  { colecoes: [COL_U, COL_TXT_U], subcolecoes: [SUB_U, SUB_U2] },
);
const apU = (alvo: "faixa" | "painel", subcolecaoId: string | null, over: Record<string, unknown> = {}) => ({
  id: `ap-${alvo}-${subcolecaoId ?? "x"}`, colecaoId: U_COL, subcolecaoId, alvo, corFundo: null, corTitulo: null, fonteTitulo: null, tamanhoTitulo: null, rev: 1, ...over,
});
const estilo = () => container!.querySelectorAll<HTMLStyleElement>("style[data-mural-aparencia]");
const marcaDe = (tipo: "faixa" | "painel", chave: string) => container!.querySelector(`[data-mural-tipo="${tipo}"][data-mural-ancora="${chave}"]`);
function abrirTudo(aparencias: unknown[] = []) {
  m.pref.valor = [];
  Object.assign(m.colecoes, { opcoes: [COL_U, COL_TXT_U] });
  carregou(entradaU());
  Object.assign(m.dados, { aparencias });
  pagina();
}

describe("Mural — a aparência no quadro (Task 12C)", () => {
  it("faixa e painel cadastrados levam data-mural-ap; coleção só em texto e painel de subcoleção não cadastrada NÃO levam", () => {
    abrirTudo();
    const ap = (el: Element | null) => el?.getAttribute("data-mural-ap") ?? null;
    expect(ap(marcaDe("faixa", `faixa:id:${U_COL}`))).toBe(`faixa:${U_COL}`);
    expect(ap(marcaDe("painel", `sub:${U_SUB}`))).toBe(`painel:${U_COL}:${U_SUB}`);
    expect(ap(marcaDe("painel", `sub:${U_SUB2}`))).toBe(`painel:${U_COL}:${U_SUB2}`);
    // o painel "Sem subcoleção" de coleção cadastrada tem o seu (subcoleção vazia); a faixa e ele têm a MESMA âncora, mas tipos diferentes
    expect(ap(marcaDe("painel", `faixa:id:${U_COL}`))).toBe(`painel:${U_COL}:`);
    // subcoleção que não existe na coleção: sem onde gravar
    expect(ap(container!.querySelector('[data-mural-tipo="painel"][data-mural-ancora^="solta:"]'))).toBeNull();
    // coleção só em texto: faixa e painel sem id
    expect(ap(marcaDe("faixa", "faixa:txt:Verão antigo"))).toBeNull();
    expect(ap(marcaDe("painel", "faixa:txt:Verão antigo"))).toBeNull();
    // no total: a faixa, os 2 painéis de subcoleção cadastrada e o "Sem subcoleção" da coleção cadastrada
    expect(container!.querySelectorAll("[data-mural-ap]")).toHaveLength(4);
  });

  it("o quadro tem UM <style data-mural-aparencia> fora do conteúdo com memo, com a regra de cada aparência lida", () => {
    abrirTudo([apU("faixa", null, { corFundo: "#1c2742", corTitulo: "#ffffff", tamanhoTitulo: "G" }), apU("painel", U_SUB, { fonteTitulo: "bebas" })]);
    expect(estilo()).toHaveLength(1);
    const css = estilo()[0].textContent!;
    expect(css).toContain(`[data-mural-ap="faixa:${U_COL}"]{--mural-faixa-fundo:#1c2742;--mural-faixa-titulo-cor:#ffffff;--mural-faixa-titulo-tam:2.5rem}`);
    expect(css).toContain(`[data-mural-ap="painel:${U_COL}:${U_SUB}"]{--mural-painel-titulo-fonte:"Bebas Neue", Impact, sans-serif;--mural-painel-titulo-peso:400}`);
    // fora do conteúdo que recebe o `memo` (as faixas e as peças)
    const faixa = marcaDe("faixa", `faixa:id:${U_COL}`)!;
    expect(estilo()[0].contains(faixa)).toBe(false);
    expect(faixa.contains(estilo()[0])).toBe(false);
    expect(container!.querySelector('[data-testid="mural-quadro"]')!.contains(estilo()[0])).toBe(true);
  });

  it("sem aparência gravada o <style> fica vazio e a faixa e o painel usam as classes mural-faixa-fundo / mural-painel-fundo / mural-*-titulo (e nenhuma das de cor de antes)", () => {
    abrirTudo([]);
    expect(estilo()).toHaveLength(1);
    expect(estilo()[0].textContent).toBe("");
    const faixa = marcaDe("faixa", `faixa:id:${U_COL}`)!;
    const painel = marcaDe("painel", `sub:${U_SUB}`)!;
    expect(faixa.classList.contains("mural-faixa-fundo")).toBe(true);
    expect(faixa.classList.contains("bg-muted/60")).toBe(false);
    const h2 = faixa.querySelector("h2")!;
    expect(h2.classList.contains("mural-faixa-titulo")).toBe(true);
    for (const velha of ["font-display", "text-3xl", "font-semibold", "text-foreground"]) expect(h2.classList.contains(velha), velha).toBe(false);
    expect(painel.classList.contains("mural-painel-fundo")).toBe(true);
    expect(painel.classList.contains("bg-card")).toBe(false);
    const h3 = painel.querySelector("h3")!;
    expect(h3.classList.contains("mural-painel-titulo")).toBe(true);
    for (const velha of ["font-display", "text-xl", "font-medium"]) expect(h3.classList.contains(velha), velha).toBe(false);
    // os 3 textos direto sobre o fundo do painel (mês, nome da fila, "Sem peças") leem a tinta suave
    expect(painel.querySelector("header span")!.classList.contains("mural-tinta-suave")).toBe(true);
    expect(painel.querySelector("[data-mural-fila] > p")!.classList.contains("mural-tinta-suave")).toBe(true);
    expect(Array.from(painel.querySelectorAll("p")).find((p) => p.textContent === "Sem peças")!.classList.contains("mural-tinta-suave")).toBe(true);
    for (const el of [painel.querySelector("header span"), painel.querySelector("[data-mural-fila] > p")]) expect(el!.classList.contains("text-muted-foreground")).toBe(false);
    // a área vazia das fotos de referência: bg-muted (D41), não mais bg-muted/50
    const vazia = painel.querySelector("[data-mural-referencias] p, p[data-mural-referencias]")!;
    expect(vazia.classList.contains("bg-muted")).toBe(true);
    expect(vazia.classList.contains("bg-muted/50")).toBe(false);
  });

  it("trocar a aparência (dado novo) e trocar a prévia NÃO re-renderizam nenhuma peça", async () => {
    abrirTudo([apU("painel", U_SUB, { tamanhoTitulo: "G" })]);
    const assinaturas = m.assinadas.length;
    expect(assinaturas).toBeGreaterThan(0);
    // 1) dado novo: a releitura traz outra aparência (a lista é nova; as faixas são as mesmas)
    Object.assign(m.dados, { aparencias: [apU("painel", U_SUB, { tamanhoTitulo: "GG", rev: 2 }), apU("faixa", null, { corFundo: "#f5efe6", corTitulo: "#1a1a1a", rev: 1 })] });
    act(() => { root!.render(createElement(QueryClientProvider, { client: qcAtual! }, createElement(MuralPage, { aba: "quadro", onAba: () => {} }))); });
    expect(estilo()[0].textContent).toContain("--mural-painel-titulo-tam:2.125rem");
    expect(estilo()[0].textContent).toContain("--mural-faixa-fundo:#f5efe6");
    expect(m.assinadas.length).toBe(assinaturas);
    // 2) prévia: abre a janela do painel e escolhe o Navy no fundo (só mexe no <style>)
    const pincel = container!.querySelector<HTMLButtonElement>(`[data-mural-tipo="painel"][data-mural-ancora="sub:${U_SUB}"] [data-mural-pincel]`)!;
    expect(pincel).not.toBeNull();
    act(() => { pincel.click(); });
    const fundo = document.querySelector<HTMLElement>('[role="group"][aria-label="Cor de fundo"]')!;
    act(() => { fundo.querySelector<HTMLButtonElement>('button[aria-label="Navy"]')!.click(); });
    expect(estilo()[0].textContent).toContain("--mural-painel-fundo:#1c2742");
    expect(m.assinadas.length).toBe(assinaturas);
  });
});
