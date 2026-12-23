// @vitest-environment happy-dom
// Mural — Task 15B: arrastar a PEÇA no quadro (costura do `useVistaQuadro` com `criarGestoPeca`). Desenho § 2 ("Ajuste do dono na prévia"); plano D29–D32.
// O `MuralQuadro` é desenhado de verdade (react-dom/client + happy-dom, molde de `mural-vista.test.ts`); o happy-dom não tem layout nem `elementFromPoint` útil:
// o tamanho da tela vem de `lay` (acessores trocados no protótipo) e `document.elementFromPoint` é um espião que devolve o elemento que o teste escolhe.
// ⚠️ É `.test.ts` (não `.tsx`) e usa `createElement`: o `vitest.config.ts` só coleta `tests/**/*.test.ts` e o projeto NÃO tem `@testing-library`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { QUADRO_MS, VEL_AUTO } from "@/lib/mural/arrasto";
import { chavePainel, chaveSemLancamento, organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

const m = vi.hoisted(() => ({
  pref: {} as Record<string, string[]>,
  rendersPeca: 0,
}));

vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useUiPrefs", () => ({
  useUserPref: (_scope: string, _screen: string, key: string, initial: string[]) => [m.pref[key] ?? initial, () => {}],
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, canView: () => true, canEdit: () => true, session: null, loading: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));

// a janela das fotos de referência (Task 12B) usa o guarda de "alterações não salvas" (`useBlocker`): aqui não há roteador e, em modal, o guarda age só no fechar
vi.mock("@tanstack/react-router", async (orig) => ({ ...(await orig<typeof import("@tanstack/react-router")>()), useBlocker: () => ({ status: "idle" }) }));

// `IntersectionObserver` falso (o do happy-dom nunca dispara)
class IOFalso {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

// conta quantas vezes uma PEÇA é redesenhada (o arrasto da peça não pode redesenhar peça nenhuma)
vi.mock("@/components/mural/MuralPeca", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/mural/MuralPeca")>();
  const { createElement: h } = await import("react");
  return { ...real, MuralPeca: (p: Parameters<typeof real.MuralPeca>[0]) => { m.rendersPeca++; return h(real.MuralPeca, p); } };
});

const { MuralQuadro } = await import("@/components/mural/MuralQuadro");
const { MuralTrocaContext } = await import("@/components/mural/mural-troca-contexto");

// ── fixtures: uma coleção, uma subcoleção com 2 lançamentos (2 blocos), 3 peças ──
const COLECAO: MuralColecao = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB: MuralSubcolecao = { id: "s1", colecaoId: "c1", nome: "Fall 1", ordem: 1, semanas: ["1", "2"], datas: { "1": "2026-02-18", "2": "2026-03-04" }, dataPadrao: null };
function card(over: Partial<MuralCard> = {}): MuralCard {
  return {
    id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: "a1",
    reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: { fotos_modelo: ["loja/lis.jpg"] }, fotosReferencia: [], ...over,
  };
}
const ENTRADA: EntradaMural = {
  colecoes: [COLECAO], subcolecoes: [SUB],
  cards: [card(), card({ id: "k2", ref: "2000", semana: "2" }), card({ id: "k3", ref: "3000", lancado: true }), card({ id: "k5", ref: "5000", lacrado: true })],
  vagas: [], artigos: { a1: "Viscose Lisa" }, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false,
};
const FAIXAS = organizarMural(ENTRADA);
const BLOCOS = FAIXAS[0].paineis[0].blocos;
const CHAVE = "vista:id:c1";
const TITULO_COM_PECAS = "Arraste o fundo para mover. Arraste uma peça até outro lançamento para pedir a troca. Pinça ou Ctrl/⌘ + roda para aproximar.";
const TITULO_SEM_PECAS = "Arraste para mover. Pinça ou Ctrl/⌘ + roda para aproximar.";

// ── layout falso: tela 1000 × 600 e conteúdo 3000 × 500 ──
const lay = { tela: { w: 1000, h: 600 }, conteudo: { w: 3000, h: 500 }, rects: new Map<Element, { left: number; top: number; width: number; height: number }>() };
const ehAlvo = (el: Element) => el.getAttribute("data-testid") === "mural-quadro";
const ehConteudo = (el: Element) => el.getAttribute("data-testid") === "mural-conteudo";
const originais: Array<[object, string, PropertyDescriptor | undefined]> = [];
function trocar(proto: object, nome: string, get: (el: Element, orig: () => unknown) => unknown) {
  const orig = Object.getOwnPropertyDescriptor(proto, nome);
  originais.push([proto, nome, orig]);
  Object.defineProperty(proto, nome, { configurable: true, get() { return get(this as Element, () => orig?.get?.call(this)); } });
}
function instalarLayout() {
  trocar(HTMLElement.prototype, "clientWidth", (el, o) => (ehAlvo(el) ? lay.tela.w : o()));
  trocar(HTMLElement.prototype, "clientHeight", (el, o) => (ehAlvo(el) ? lay.tela.h : o()));
  trocar(HTMLElement.prototype, "offsetWidth", (el, o) => (ehConteudo(el) ? lay.conteudo.w : o()));
  trocar(HTMLElement.prototype, "offsetHeight", (el, o) => (ehConteudo(el) ? lay.conteudo.h : o()));
  originais.push([Element.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect")]);
  const origRect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const r = lay.rects.get(this);
    if (r) return { left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top, width: r.width, height: r.height, toJSON: () => ({}) } as DOMRect;
    if (!ehAlvo(this)) return origRect.call(this);
    return { left: 0, top: 0, right: lay.tela.w, bottom: lay.tela.h, x: 0, y: 0, width: lay.tela.w, height: lay.tela.h, toJSON: () => ({}) } as DOMRect;
  };
}
function desinstalarLayout() {
  for (const [proto, nome, d] of originais.reverse()) { if (d) Object.defineProperty(proto, nome, d); else delete (proto as any)[nome]; }
  originais.length = 0;
}

// `document.elementFromPoint`: o happy-dom não faz layout; o teste diz qual elemento está "sob o ponteiro"
const sob = { el: null as Element | null };
let elementFromPointOriginal: PropertyDescriptor | undefined;
const espiaSob = vi.fn((): Element | null => sob.el);

// ── harness ──
let root: Root | null = null;
let container: HTMLElement | null = null;
const aberturas: string[] = [];
const pecas = { destinoValido: vi.fn<(k: string, pecaId?: string) => boolean>(), aoSoltar: vi.fn<(id: string, k: string) => void>(), aoAvisar: vi.fn<(p: string) => void>() };
const CTX_EDITOR = { pendentes: new Set<string>(), resultados: new Map<string, "aprovado" | "recusado">(), podePedir: true };
const CTX_LEITOR = { pendentes: new Set<string>(), resultados: new Map<string, "aprovado" | "recusado">(), podePedir: false };
function props(over: Record<string, unknown> = {}) {
  return { estado: "pronto", faixas: FAIXAS, mostrarDatas: true, chavePref: CHAVE, pecas, onAbrirPeca: (c: MuralCard) => { aberturas.push(c.id); }, onTentarDeNovo: () => {}, ...over };
}
function montar(opcoes: { leitor?: boolean; props?: Record<string, unknown> } = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const quadro = createElement(MuralQuadro as any, props(opcoes.props)) as ReactElement;
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(MuralTrocaContext.Provider, { value: opcoes.leitor ? CTX_LEITOR : CTX_EDITOR }, quadro))); });
}
const alvo = () => container!.querySelector('[data-testid="mural-quadro"]') as HTMLElement;
const conteudo = () => container!.querySelector('[data-testid="mural-conteudo"]') as HTMLElement;
const sombra = () => container!.querySelector('[data-testid="mural-sombra"]') as HTMLElement;
const peca = (id = "k1") => container!.querySelector(`button[data-mural-peca="${id}"]`) as HTMLButtonElement;
const botao = (rotulo: string) => container!.querySelector(`[aria-label="${rotulo}"]`) as HTMLButtonElement;
const bloco = (i: number) => container!.querySelector(`[data-mural-bloco="${BLOCOS[i].chave}"]`) as HTMLElement;
const cabecalho = (i: number) => bloco(i).querySelector("header") as HTMLElement;
function vista() {
  const r = /^translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) scale\(([\d.e-]+)\)$/.exec(conteudo().style.transform);
  if (!r) throw new Error(`transform inesperado: "${conteudo().style.transform}"`);
  return { zoom: Number(r[3]), x: Number(r[1]), y: Number(r[2]) };
}
function ponteiro(el: Element, tipo: "pointerdown" | "pointermove" | "pointerup" | "pointercancel", x: number, y: number, init: Record<string, unknown> = {}) {
  act(() => {
    const buttons = tipo === "pointerup" || tipo === "pointercancel" ? 0 : 1;
    el.dispatchEvent(new PointerEvent(tipo, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons, isPrimary: true, clientX: x, clientY: y, ...init }));
  });
}
function clicar(el: Element) {
  const e = new MouseEvent("click", { bubbles: true, cancelable: true });
  act(() => { el.dispatchEvent(e); });
  return e;
}
const marcados = (atributo: string) => container!.querySelectorAll(`[${atributo}]`).length;
const DEDO = { pointerType: "touch" };

beforeEach(() => {
  instalarLayout();
  (globalThis as any).IntersectionObserver = IOFalso;
  elementFromPointOriginal = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
  espiaSob.mockClear();
  Object.defineProperty(document, "elementFromPoint", { configurable: true, writable: true, value: espiaSob });
  sob.el = null;
  for (const k of Object.keys(m.pref)) delete m.pref[k];
  m.pref[CHAVE] = ["1", "0", "0"];
  m.rendersPeca = 0; aberturas.length = 0;
  lay.tela = { w: 1000, h: 600 }; lay.conteudo = { w: 3000, h: 500 }; lay.rects.clear();
  const validos = new Set(BLOCOS.map((b) => b.chave));
  pecas.destinoValido.mockReset().mockImplementation((k: string) => validos.has(k));
  pecas.aoSoltar.mockReset(); pecas.aoAvisar.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  if (elementFromPointOriginal) Object.defineProperty(document, "elementFromPoint", elementFromPointOriginal); else delete (document as any).elementFromPoint;
  desinstalarLayout();
});

describe("Mural — arrastar a peça: a marca da peça e quem pega", () => {
  it("o fixture tem 2 blocos de lançamento (a origem e o destino)", () => {
    montar();
    expect(BLOCOS.map((b) => b.semana)).toEqual(["1", "2"]);
    expect(bloco(0)).not.toBeNull();
    expect(bloco(1)).not.toBeNull();
    expect(bloco(0).contains(peca("k1"))).toBe(true);
    expect(bloco(1).contains(peca("k2"))).toBe(true);
  });

  it("editor: a peça leva data-mural-pega (livre | lancada); a LACRADA também é livre (Task 16E); leitor: nenhuma peça leva", () => {
    montar();
    expect(peca("k1").getAttribute("data-mural-pega")).toBe("livre");
    expect(peca("k3").getAttribute("data-mural-pega")).toBe("lancada");
    expect(peca("k5").getAttribute("data-mural-pega")).toBe("livre");
    act(() => { root!.unmount(); }); container!.remove();
    montar({ leitor: true });
    expect(marcados("data-mural-pega")).toBe(0);
  });

  it("o botão Mover descreve o arrasto da peça quando o quadro recebe `pecas`; sem `pecas` (leitor) fica o texto de antes", () => {
    montar();
    expect(botao("Mover o quadro").getAttribute("title")).toBe(TITULO_COM_PECAS);
    act(() => { root!.unmount(); }); container!.remove();
    montar({ props: { pecas: undefined } });
    expect(botao("Mover o quadro").getAttribute("title")).toBe(TITULO_SEM_PECAS);
  });

  it("a janela do quadro não abre o menu de toque longo (touch-callout) e a sombra é irmã da janela, fora do conteúdo que recebe o zoom", () => {
    montar();
    expect(alvo().className).toContain("[-webkit-touch-callout:none]");
    expect(sombra()).not.toBeNull();
    expect(alvo().contains(sombra())).toBe(false);
    expect(conteudo().contains(sombra())).toBe(false);
    expect(sombra().className).toContain("pointer-events-none");
    expect(sombra().children.length).toBe(0);
  });

  it("a sombra é uma camada do tamanho da caixa que RECORTA (overflow-clip): a peça arrastada para a borda não sai da janela nem aumenta a rolagem da página", () => {
    montar();
    const caixa = container!.querySelector("[data-mural-caixa]") as HTMLElement;
    // Task 12L: a janela, a sombra e a barra são filhas da ÁREA do quadro (`data-mural-area`, filha da caixa): em tela cheia a legenda fixa ocupa o alto da caixa e a sombra tem de partir do canto da JANELA, não do da caixa
    const area = container!.querySelector("[data-mural-area]") as HTMLElement;
    expect(area.parentElement).toBe(caixa);
    expect(sombra().parentElement).toBe(area);
    expect(alvo().parentElement).toBe(area);
    const classes = sombra().className.split(/\s+/);
    expect(classes).toContain("absolute");
    expect(classes).toContain("inset-0");    // a mesma caixa da janela (o canto de onde partem as coordenadas da sombra)
    expect(classes).toContain("overflow-clip"); // recorta (e, ao contrário de overflow-hidden, não vira área rolável)
    expect(classes).toContain("rounded-lg");   // os mesmos cantos da janela
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 960, 580); // quase no canto: a sombra passa da borda da janela
    const clone = sombra().firstElementChild as HTMLElement;
    expect(clone).not.toBeNull();
    expect(sombra().contains(clone)).toBe(true); // o clone vive DENTRO da camada que recorta (o happy-dom não tem layout: o recorte em si é do navegador)
    expect(alvo().contains(clone)).toBe(false);
    ponteiro(peca(), "pointerup", 960, 580);
  });

  it("leitor (sem data-mural-pega): arrastar sobre a peça MOVE o quadro e não cria sombra", () => {
    montar({ leitor: true });
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 30 });
    expect(sombra().children.length).toBe(0);
    expect(marcados("data-mural-arrastando")).toBe(0);
    ponteiro(peca(), "pointerup", 160, 130);
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
  });

  it("editor com zoom abaixo de 35%: arrastar sobre a peça move o quadro (nasce nem sombra)", () => {
    m.pref[CHAVE] = ["0.3", "0", "0"];
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    expect(vista()).toEqual({ zoom: 0.3, x: 60, y: 30 });
    expect(sombra().children.length).toBe(0);
    expect(pecas.aoAvisar).not.toHaveBeenCalled();
  });

  it("editor com zoom a partir de 35%: já pega a peça", () => {
    m.pref[CHAVE] = ["0.35", "0", "0"];
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    expect(vista()).toEqual({ zoom: 0.35, x: 0, y: 0 });
    expect(sombra().children.length).toBe(1);
  });
});

describe("Mural — arrastar a peça: o gesto com o mouse", () => {
  it("editor: arrastar a peça NÃO move o quadro; nasce a sombra, a peça fica com data-mural-arrastando e o bloco sob o ponteiro com data-mural-destino", () => {
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(alvo().className).toContain("cursor-grabbing");

    expect(sombra().children.length).toBe(1);
    const clone = sombra().firstElementChild as HTMLElement;
    expect(clone.getAttribute("data-mural-peca")).toBeNull();      // o clone nunca vira "a peça"
    expect(clone.getAttribute("data-mural-pega")).toBeNull();
    expect(clone.getAttribute("aria-hidden")).toBe("true");
    expect(clone.style.transformOrigin).toBe("0 0");
    expect(clone.style.transform).toMatch(/^translate\(.*\) scale\(1\)$/);
    expect(clone.textContent).toContain("1234");                    // é a mesma peça (REF)
    expect(container!.querySelectorAll('button[data-mural-peca="k1"]').length).toBe(1);

    expect(peca("k1").getAttribute("data-mural-arrastando")).toBe("true");
    expect(bloco(1).getAttribute("data-mural-destino")).toBe("true");
    expect(bloco(0).getAttribute("data-mural-destino")).toBeNull();  // a origem nunca é destino
  });

  it("a sombra segue o ponteiro: o ponto em que a peça foi pega fica sob o ponteiro (e o zoom escala a sombra)", () => {
    m.pref[CHAVE] = ["0.5", "0", "0"];
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 140, 100);
    const t1 = (sombra().firstElementChild as HTMLElement).style.transform;
    ponteiro(peca(), "pointermove", 240, 160);
    const t2 = (sombra().firstElementChild as HTMLElement).style.transform;
    const nums = (t: string) => /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(t)!.slice(1).map(Number);
    const [x1, y1, z1] = nums(t1), [x2, y2, z2] = nums(t2);
    expect(z1).toBe(0.5);
    expect(z2).toBe(0.5);
    expect([x2 - x1, y2 - y1]).toEqual([100, 60]);
  });

  it("a sombra nasce EXATAMENTE sobre a peça (o retângulo medido, já escalado pelo zoom) e o ponto pego fica sob o ponteiro", () => {
    m.pref[CHAVE] = ["0.5", "0", "0"];
    montar();
    lay.rects.set(peca(), { left: 200, top: 150, width: 40, height: 60 }); // a peça de 80 × 120 px, vista a 50%
    ponteiro(peca(), "pointerdown", 210, 160);
    ponteiro(peca(), "pointermove", 220, 160); // 10 px: pega a peça com o ponteiro a (20, 10) px da quina, que no tamanho real são (40, 20)
    const nums = (t: string) => /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(t)!.slice(1).map(Number);
    expect(nums((sombra().firstElementChild as HTMLElement).style.transform)).toEqual([200, 150, 0.5]);
    ponteiro(peca(), "pointermove", 320, 200);
    expect(nums((sombra().firstElementChild as HTMLElement).style.transform)).toEqual([300, 190, 0.5]);
  });

  it("a sombra tem o look de peça levantada (translúcida e com sombra)", () => {
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    const clone = sombra().firstElementChild as HTMLElement;
    expect(clone.style.opacity).toBe("0.85");
    expect(clone.className).toContain("shadow-xl");
  });

  it("editor: soltar sobre o outro bloco chama pecas.aoSoltar(pecaId, chave do bloco) e limpa sombra e atributos; o clique seguinte não abre o painel", () => {
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    ponteiro(peca(), "pointermove", 600, 130);
    ponteiro(peca(), "pointerup", 600, 130);
    expect(pecas.aoSoltar).toHaveBeenCalledTimes(1);
    expect(pecas.aoSoltar).toHaveBeenCalledWith("k1", BLOCOS[1].chave);
    expect(sombra().children.length).toBe(0);
    expect(marcados("data-mural-arrastando")).toBe(0);
    expect(marcados("data-mural-destino")).toBe(0);
    expect(alvo().className).not.toContain("cursor-grabbing");
    clicar(peca());
    expect(aberturas).toEqual([]);
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
  });

  it("o destaque acompanha o ponteiro: sai de um bloco quando o ponteiro sai dele", () => {
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointermove", 160, 130);
    expect(bloco(1).getAttribute("data-mural-destino")).toBe("true");
    sob.el = alvo(); // o fundo do quadro, fora de qualquer bloco
    ponteiro(peca(), "pointermove", 700, 400);
    expect(marcados("data-mural-destino")).toBe(0);
    sob.el = cabecalho(0); // de volta ao bloco de origem
    ponteiro(peca(), "pointermove", 120, 130);
    expect(marcados("data-mural-destino")).toBe(0);
  });

  it("soltar no fundo, no bloco de origem ou fora do quadro: nada é pedido e o clique é engolido", () => {
    for (const alvoSob of [() => alvo() as Element | null, () => cabecalho(0) as Element | null, () => document.body as Element | null, () => null]) {
      montar();
      sob.el = alvoSob();
      ponteiro(peca(), "pointerdown", 100, 100);
      ponteiro(peca(), "pointermove", 200, 100);
      ponteiro(peca(), "pointerup", 200, 100);
      expect(pecas.aoSoltar).not.toHaveBeenCalled();
      expect(sombra().children.length).toBe(0);
      clicar(peca());
      expect(aberturas).toEqual([]);
      act(() => { root!.unmount(); }); container!.remove();
    }
  });

  it("soltar sobre um bloco que o quadro não aceita (destinoValido false): nada é pedido", () => {
    montar();
    pecas.destinoValido.mockReturnValue(false);
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 200, 100);
    expect(marcados("data-mural-destino")).toBe(0);
    ponteiro(peca(), "pointerup", 200, 100);
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
  });

  it("editor: clique simples na peça continua abrindo o painel (e tremida de menos de 5 px também)", () => {
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointerup", 100, 100);
    clicar(peca());
    expect(aberturas).toEqual(["k1"]);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 102, 101);
    ponteiro(peca(), "pointerup", 102, 101);
    clicar(peca());
    expect(aberturas).toEqual(["k1", "k1"]);
    expect(sombra().children.length).toBe(0);
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
  });

  it("editor: arrastar começando no FUNDO (cabeçalho do bloco) continua movendo o quadro", () => {
    montar();
    ponteiro(cabecalho(0), "pointerdown", 100, 100);
    ponteiro(cabecalho(0), "pointermove", 160, 130);
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 30 });
    expect(sombra().children.length).toBe(0);
    ponteiro(cabecalho(0), "pointerup", 160, 130);
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
  });

  it("peça LACRADA (Task 16E): é pega como qualquer outra — nasce a sombra, nenhum aviso, e soltar sobre outro lançamento pede a troca", () => {
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca("k5"), "pointerdown", 100, 100);
    ponteiro(peca("k5"), "pointermove", 160, 130);
    expect(pecas.aoAvisar).not.toHaveBeenCalled();
    expect(sombra().children.length).toBe(1);
    ponteiro(peca("k5"), "pointerup", 160, 130);
    expect(pecas.aoSoltar).toHaveBeenCalledWith("k5", BLOCOS[1].chave);
  });

  it("peça lançada: aoAvisar('lancada') uma vez, sem sombra, e o transform do quadro não muda (nem depois de soltar)", () => {
    montar();
    ponteiro(peca("k3"), "pointerdown", 100, 100);
    ponteiro(peca("k3"), "pointermove", 160, 130);
    ponteiro(peca("k3"), "pointermove", 300, 200);
    expect(pecas.aoAvisar).toHaveBeenCalledTimes(1);
    expect(pecas.aoAvisar).toHaveBeenCalledWith("lancada");
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(sombra().children.length).toBe(0);
    ponteiro(peca("k3"), "pointerup", 300, 200);
    clicar(peca("k3"));
    expect(aberturas).toEqual([]);       // o gesto foi engolido
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
  });

  it("apertou na peça e o mouse volta com o botão já solto (buttons 0): não pega a peça nem move o quadro", () => {
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 300, 100, { buttons: 0 });
    ponteiro(peca(), "pointermove", 500, 100, { buttons: 0 });
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(sombra().children.length).toBe(0);
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
    expect(alvo().className).not.toContain("cursor-grabbing");
  });

  it("mouse volta sem o botão no meio do arrasto da peça: cancela (nada é pedido) e limpa a sombra", () => {
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 200, 100);
    expect(sombra().children.length).toBe(1);
    ponteiro(peca(), "pointermove", 400, 100, { buttons: 0 });
    expect(sombra().children.length).toBe(0);
    expect(marcados("data-mural-arrastando")).toBe(0);
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
  });

  it("Escape durante o arrasto cancela: sem aoSoltar, sombra e atributos limpos, e o quadro não anda no resto do gesto", () => {
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 200, 100);
    expect(sombra().children.length).toBe(1);
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(sombra().children.length).toBe(0);
    expect(marcados("data-mural-arrastando")).toBe(0);
    expect(marcados("data-mural-destino")).toBe(0);
    ponteiro(peca(), "pointermove", 400, 100);
    ponteiro(peca(), "pointerup", 400, 100);
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
  });

  it("Escape sem arrasto não faz nada e a tecla não fica escutada depois de largar a peça", () => {
    montar();
    const antes = vi.spyOn(window, "removeEventListener");
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 200, 100);
    ponteiro(peca(), "pointerup", 200, 100);
    expect(antes.mock.calls.some(([t]) => t === "keydown")).toBe(true);
    antes.mockRestore();
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(sombra().children.length).toBe(0);
  });

  it("pointercancel no meio do arrasto cancela (não vira pedido de troca)", () => {
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 200, 100);
    ponteiro(peca(), "pointercancel", 200, 100);
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
    expect(sombra().children.length).toBe(0);
    expect(marcados("data-mural-arrastando")).toBe(0);
  });

  it("a janela perdeu o foco (blur) no meio do arrasto: cancela", () => {
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 200, 100);
    act(() => { window.dispatchEvent(new Event("blur")); });
    expect(sombra().children.length).toBe(0);
    ponteiro(peca(), "pointerup", 200, 100);
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
  });

  it("desmontar com a peça na mão larga tudo (o keydown da janela e o rAF do auto-scroll)", () => {
    vi.useFakeTimers({ now: 0 });
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 200, 100);
    expect(sombra().children.length).toBe(1); // a peça está na mão: há laço e ouvinte de teclado a desfazer
    const raf = vi.spyOn(globalThis, "cancelAnimationFrame");
    const tirou = vi.spyOn(window, "removeEventListener");
    act(() => { root!.unmount(); });
    root = createRoot(container!);
    expect(raf).toHaveBeenCalled();
    expect(tirou.mock.calls.some(([tipo]) => tipo === "keydown")).toBe(true);
    expect(pecas.aoSoltar).not.toHaveBeenCalled(); // largar ao desmontar nunca pede a troca
    raf.mockRestore();
    tirou.mockRestore();
  });

  it("toque longo (contextmenu) sobre a peça na espera ou arrastando é barrado; fora do gesto o menu do navegador segue livre", () => {
    montar();
    const menu = () => { const e = new Event("contextmenu", { bubbles: true, cancelable: true }); act(() => { peca().dispatchEvent(e); }); return e; };
    expect(menu().defaultPrevented).toBe(false);
    ponteiro(peca(), "pointerdown", 100, 100, DEDO);
    expect(menu().defaultPrevented).toBe(true);
    ponteiro(peca(), "pointerup", 100, 100, DEDO);
    expect(menu().defaultPrevented).toBe(false);
  });
});

describe("Mural — arrastar a peça: o toque", () => {
  it("dedo: andou 12 px antes dos 300 ms → o quadro anda (sem zona morta) e a peça nunca é pega", () => {
    vi.useFakeTimers({ now: 0 });
    montar();
    ponteiro(peca(), "pointerdown", 100, 100, DEDO);
    ponteiro(peca(), "pointermove", 112, 100, DEDO);
    expect(vista()).toEqual({ zoom: 1, x: 12, y: 0 });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(sombra().children.length).toBe(0);
    ponteiro(peca(), "pointermove", 130, 100, DEDO);
    expect(vista()).toEqual({ zoom: 1, x: 30, y: 0 });
    ponteiro(peca(), "pointerup", 130, 100, DEDO);
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
  });

  it("dedo: 300 ms parado pega a peça; soltar sobre o outro bloco pede a troca", () => {
    vi.useFakeTimers({ now: 0 });
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 100, DEDO);
    act(() => { vi.advanceTimersByTime(300); });
    expect(sombra().children.length).toBe(1);
    expect(peca("k1").getAttribute("data-mural-arrastando")).toBe("true");
    expect(bloco(1).getAttribute("data-mural-destino")).toBe("true");
    ponteiro(peca(), "pointermove", 500, 200, DEDO);
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
    ponteiro(peca(), "pointerup", 500, 200, DEDO);
    expect(pecas.aoSoltar).toHaveBeenCalledWith("k1", BLOCOS[1].chave);
    expect(sombra().children.length).toBe(0);
  });

  it("dedo: toque curto é clique e abre o painel", () => {
    vi.useFakeTimers({ now: 0 });
    montar();
    ponteiro(peca(), "pointerdown", 100, 100, DEDO);
    act(() => { vi.advanceTimersByTime(100); });
    ponteiro(peca(), "pointerup", 100, 100, DEDO);
    clicar(peca());
    expect(aberturas).toEqual(["k1"]);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(sombra().children.length).toBe(0);
  });

  it("dedo em peça lançada: segurar 300 ms dá o aviso e o quadro não anda no resto do gesto", () => {
    vi.useFakeTimers({ now: 0 });
    montar();
    ponteiro(peca("k3"), "pointerdown", 100, 100, DEDO);
    act(() => { vi.advanceTimersByTime(300); });
    expect(pecas.aoAvisar).toHaveBeenCalledWith("lancada");
    ponteiro(peca("k3"), "pointermove", 300, 100, DEDO);
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
  });

  it("2º dedo durante o arrasto cancela (sem aoSoltar), limpa a sombra e a pinça funciona", () => {
    vi.useFakeTimers({ now: 0 });
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 100, { ...DEDO, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(sombra().children.length).toBe(1);
    ponteiro(alvo(), "pointerdown", 600, 300, { ...DEDO, pointerId: 2, isPrimary: false });
    expect(sombra().children.length).toBe(0);
    expect(marcados("data-mural-arrastando")).toBe(0);
    expect(marcados("data-mural-destino")).toBe(0);
    const antes = vista();
    ponteiro(alvo(), "pointermove", 800, 300, { ...DEDO, pointerId: 2, isPrimary: false });
    expect(vista().zoom).toBeGreaterThan(antes.zoom);
    ponteiro(alvo(), "pointerup", 800, 300, { ...DEDO, pointerId: 2, isPrimary: false });
    ponteiro(alvo(), "pointerup", 100, 100, { ...DEDO, pointerId: 1 });
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
  });

  it("2º dedo na ESPERA (antes dos 300 ms): o timer morre, a peça não é pega e a pinça funciona", () => {
    vi.useFakeTimers({ now: 0 });
    montar();
    ponteiro(peca(), "pointerdown", 100, 100, { ...DEDO, pointerId: 1 });
    ponteiro(alvo(), "pointerdown", 600, 300, { ...DEDO, pointerId: 2, isPrimary: false });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(sombra().children.length).toBe(0);
    const antes = vista();
    ponteiro(alvo(), "pointermove", 800, 300, { ...DEDO, pointerId: 2, isPrimary: false });
    expect(vista().zoom).toBeGreaterThan(antes.zoom);
  });
});

/** Quanto o auto-scroll anda (px) em `ms` na borda: `VEL_AUTO` px a cada `QUADRO_MS` (≈ 0,96 px/ms). `frac` = fração da velocidade (1 = encostado na borda). */
const andar = (ms: number, frac = 1) => ((VEL_AUTO * frac) / QUADRO_MS) * ms;

/** O `requestAnimationFrame` nas mãos do teste: cada `quadro(ts)` entrega UM quadro com o `timestamp` que o teste escolhe (qualquer taxa de quadros, inclusive 120 Hz e quadros atrasados). */
function relogioDeQuadros() {
  const fila = new Map<number, FrameRequestCallback>();
  let n = 0;
  const pedir = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb: FrameRequestCallback) => { fila.set(++n, cb); return n; });
  const cancelar = vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id: number) => { fila.delete(id); });
  return {
    pendentes: () => fila.size,
    quadro(ts: number) { const cbs = Array.from(fila.values()); fila.clear(); act(() => { for (const cb of cbs) cb(ts); }); },
    restaurar() { pedir.mockRestore(); cancelar.mockRestore(); },
  };
}

describe("Mural — arrastar a peça: auto-scroll, roda e desempenho", () => {
  it("com a peça perto da borda esquerda o quadro anda sozinho (por tempo), recalcula o bloco sob o ponteiro e para ao soltar", () => {
    vi.useFakeTimers({ now: 0 });
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 100, 300);
    ponteiro(peca(), "pointermove", 160, 300);
    expect(vista().x).toBe(0);
    ponteiro(peca(), "pointermove", 10, 300); // 10 px da borda esquerda: 46/56 da velocidade
    const consultas = espiaSob.mock.calls.length;
    act(() => { vi.advanceTimersByTime(16 * 3 + 1); }); // quadros em 16, 32 e 48 ms: o 1º só marca o relógio; os outros 2 andam 16 ms cada
    expect(vista().x).toBeCloseTo(andar(32, 46 / 56), 6);
    expect(vista().y).toBe(0);
    expect(espiaSob.mock.calls.length).toBeGreaterThan(consultas); // reavaliou o bloco sob o ponteiro parado
    expect(sombra().children.length).toBe(1);

    ponteiro(peca(), "pointerup", 10, 300);
    const parou = vista().x;
    act(() => { vi.advanceTimersByTime(500); });
    expect(vista().x).toBe(parou);
  });

  it("perto da borda de baixo e da direita anda no sentido contrário (o quadro sobe e vai para a esquerda)", () => {
    vi.useFakeTimers({ now: 0 });
    montar();
    ponteiro(peca(), "pointerdown", 100, 300);
    ponteiro(peca(), "pointermove", 160, 300);
    ponteiro(peca(), "pointermove", 1000, 600); // no canto: velocidade máxima nos dois eixos
    act(() => { vi.advanceTimersByTime(16 * 3 + 1); }); // quadros em 16 (marca), 32 e 48
    const v = vista();
    expect(v.zoom).toBe(1);
    expect(v.x).toBeCloseTo(-andar(32), 6);
    expect(v.y).toBeCloseTo(-andar(32), 6);
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    act(() => { vi.advanceTimersByTime(500); });
    expect(vista()).toEqual(v); // cancelou: o laço parou
  });

  it.each([60, 120])("%i Hz: o quadro anda a MESMA distância no mesmo tempo (o auto-scroll é por tempo, não por quadro)", (hz) => {
    const rel = relogioDeQuadros();
    try {
      montar();
      ponteiro(peca(), "pointerdown", 100, 300);
      ponteiro(peca(), "pointermove", 160, 300);
      ponteiro(peca(), "pointermove", 0, 300); // encostado na borda esquerda
      expect(rel.pendentes()).toBe(1); // o laço nasceu ao pegar a peça
      const passo = 1000 / hz;
      rel.quadro(5000); // o 1º quadro só marca o relógio: não anda
      expect(vista().x).toBe(0);
      for (let i = 1; i <= hz; i++) rel.quadro(5000 + i * passo); // 1 segundo de quadros
      expect(vista().x).toBeCloseTo(andar(1000), 6); // ≈ 958 px nas duas taxas
      expect(vista().y).toBe(0);
    } finally { rel.restaurar(); }
  });

  it("um quadro muito atrasado (aba parada) não dá salto: anda no máximo o equivalente a 50 ms", () => {
    const rel = relogioDeQuadros();
    try {
      montar();
      ponteiro(peca(), "pointerdown", 100, 300);
      ponteiro(peca(), "pointermove", 160, 300);
      ponteiro(peca(), "pointermove", 0, 300);
      rel.quadro(1000);
      rel.quadro(1000 + 3000); // 3 s sem quadro
      expect(vista().x).toBeCloseTo(andar(50), 6);
      expect(vista().x).toBeLessThan(50);
    } finally { rel.restaurar(); }
  });

  it("soltar a peça e pegar de novo recomeça o relógio: o 1º quadro do novo arrasto não conta o tempo entre os dois", () => {
    const rel = relogioDeQuadros();
    try {
      montar();
      ponteiro(peca(), "pointerdown", 100, 300);
      ponteiro(peca(), "pointermove", 160, 300);
      ponteiro(peca(), "pointermove", 0, 300);
      rel.quadro(1000);
      rel.quadro(1016);
      ponteiro(peca(), "pointerup", 0, 300);
      expect(rel.pendentes()).toBe(0); // soltar cancelou o laço
      const parou = vista().x;
      ponteiro(peca(), "pointerdown", 100, 300);
      ponteiro(peca(), "pointermove", 160, 300);
      ponteiro(peca(), "pointermove", 0, 300);
      rel.quadro(9000); // 8 s depois do último quadro: só marca o relógio
      expect(vista().x).toBe(parou);
      rel.quadro(9016);
      expect(vista().x).toBeCloseTo(parou + andar(16), 6);
    } finally { rel.restaurar(); }
  });

  it("no meio da janela o quadro não anda sozinho", () => {
    vi.useFakeTimers({ now: 0 });
    montar();
    ponteiro(peca(), "pointerdown", 400, 300);
    ponteiro(peca(), "pointermove", 460, 300);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
  });

  it("a roda (Ctrl + roda) no meio do arrasto muda o zoom, a sombra acompanha a escala e o bloco sob o ponteiro é recalculado", () => {
    montar();
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointerdown", 400, 300);
    ponteiro(peca(), "pointermove", 460, 300);
    const consultas = espiaSob.mock.calls.length;
    const e = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -100 });
    Object.defineProperties(e, { clientX: { value: 460 }, clientY: { value: 300 }, ctrlKey: { value: true }, metaKey: { value: false }, shiftKey: { value: false } });
    act(() => { alvo().dispatchEvent(e); });
    expect(vista().zoom).toBeGreaterThan(1);
    expect(espiaSob.mock.calls.length).toBeGreaterThan(consultas);
    expect((sombra().firstElementChild as HTMLElement).style.transform).toContain(`scale(${vista().zoom})`);
    expect(sombra().children.length).toBe(1);
  });

  it("o arrasto da peça não redesenha as peças (o contador de render de MuralPeca não sobe)", () => {
    montar();
    sob.el = cabecalho(1);
    const antes = m.rendersPeca;
    expect(antes).toBeGreaterThan(0);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    ponteiro(peca(), "pointermove", 600, 200);
    ponteiro(peca(), "pointerup", 600, 200);
    expect(m.rendersPeca).toBe(antes);
  });
});

// ═════════════ Task 16E: soltar FORA dos blocos — no painel = sem lançamento; na faixa = sem subcoleção e sem lançamento ═════════════
// A zona mais interna sob o ponteiro decide: bloco (`data-mural-bloco`) › painel (`data-mural-zona` = chave do "Sem lançamento" do painel) › faixa (`data-mural-zona` = chave do "Sem lançamento" do
// painel "Sem subcoleção"). O quadro só entrega a CHAVE; quem diz se serve é `pecas.destinoValido(chave, pecaId)`. Zona sem destino válido não faz nada e NÃO cai para a de fora.
describe("Mural — soltar fora dos blocos: o painel e a faixa também recebem a peça (Task 16E)", () => {
  const PAINEL = FAIXAS[0].paineis[0];
  const CHAVE_PAINEL = chaveSemLancamento(PAINEL.chave);                          // "sub:s1:sem-lancamento": sem lançamento NA subcoleção
  const CHAVE_FAIXA = chaveSemLancamento(chavePainel(FAIXAS[0].chave, null));      // "faixa:id:c1:sem-lancamento": sem subcoleção e sem lançamento NA coleção
  const painelEl = () => container!.querySelector(`[data-mural-tipo="painel"][data-mural-ancora="${PAINEL.chave}"]`) as HTMLElement;
  const faixaEl = () => container!.querySelector('[data-mural-tipo="faixa"]') as HTMLElement;
  const tituloDoPainel = () => painelEl().querySelector("h3") as HTMLElement;
  const tituloDaFaixa = () => faixaEl().querySelector("h2") as HTMLElement;

  beforeEach(() => {
    const validos = new Set([...BLOCOS.map((b) => b.chave), CHAVE_PAINEL, CHAVE_FAIXA]);
    pecas.destinoValido.mockReset().mockImplementation((k: string) => validos.has(k));
  });

  it("o painel e a faixa levam a zona de soltura (a chave do 'Sem lançamento' deles); o bloco segue só com data-mural-bloco", () => {
    montar();
    expect(CHAVE_PAINEL).toBe("sub:s1:sem-lancamento");
    expect(CHAVE_FAIXA).toBe("faixa:id:c1:sem-lancamento");
    expect(painelEl().getAttribute("data-mural-zona")).toBe(CHAVE_PAINEL);
    expect(faixaEl().getAttribute("data-mural-zona")).toBe(CHAVE_FAIXA);
    expect(bloco(0).getAttribute("data-mural-zona")).toBeNull();
    expect(painelEl().className).toContain("data-[mural-destino=true]:ring-primary");   // a moldura azul também no painel…
    expect(faixaEl().className).toContain("data-[mural-destino=true]:ring-primary");    // …e na faixa
  });

  it("sobre o painel, fora dos blocos: a moldura azul vai para o PAINEL e soltar pede aoSoltar(peça, chave do 'sem lançamento' do painel)", () => {
    montar();
    sob.el = tituloDoPainel();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    expect(painelEl().getAttribute("data-mural-destino")).toBe("true");
    expect(faixaEl().getAttribute("data-mural-destino")).toBeNull();
    expect(bloco(0).getAttribute("data-mural-destino")).toBeNull();
    expect(bloco(1).getAttribute("data-mural-destino")).toBeNull();
    ponteiro(peca(), "pointerup", 160, 130);
    expect(pecas.aoSoltar).toHaveBeenCalledTimes(1);
    expect(pecas.aoSoltar).toHaveBeenCalledWith("k1", CHAVE_PAINEL);
    expect(marcados("data-mural-destino")).toBe(0);
    expect(sombra().children.length).toBe(0);
  });

  it("sobre a faixa, fora dos painéis (o nome da coleção): a moldura vai para a FAIXA e soltar pede aoSoltar(peça, chave do 'sem lançamento' do 'Sem subcoleção')", () => {
    montar();
    sob.el = tituloDaFaixa();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    expect(faixaEl().getAttribute("data-mural-destino")).toBe("true");
    expect(painelEl().getAttribute("data-mural-destino")).toBeNull();
    ponteiro(peca(), "pointerup", 160, 130);
    expect(pecas.aoSoltar).toHaveBeenCalledWith("k1", CHAVE_FAIXA);
    expect(marcados("data-mural-destino")).toBe(0);
  });

  it("a zona mais interna decide: o bloco vale mais que o painel, e o painel mais que a faixa; a moldura acompanha o ponteiro de uma zona para outra", () => {
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    sob.el = tituloDaFaixa();
    ponteiro(peca(), "pointermove", 160, 130);
    expect(faixaEl().getAttribute("data-mural-destino")).toBe("true");
    sob.el = tituloDoPainel();
    ponteiro(peca(), "pointermove", 170, 130);
    expect(faixaEl().getAttribute("data-mural-destino")).toBeNull();
    expect(painelEl().getAttribute("data-mural-destino")).toBe("true");
    sob.el = cabecalho(1);
    ponteiro(peca(), "pointermove", 180, 130);
    expect(painelEl().getAttribute("data-mural-destino")).toBeNull();
    expect(bloco(1).getAttribute("data-mural-destino")).toBe("true");
    expect(marcados("data-mural-destino")).toBe(1);
    ponteiro(peca(), "pointerup", 180, 130);
    expect(pecas.aoSoltar).toHaveBeenCalledWith("k1", BLOCOS[1].chave);
  });

  it("zona SEM destino válido (destinoValido false) não faz nada e NÃO cai para a zona de fora: sem moldura, sem pedido, o clique é engolido", () => {
    montar();
    pecas.destinoValido.mockImplementation((k: string) => k === CHAVE_FAIXA);   // só a faixa serve; o painel não
    sob.el = tituloDoPainel();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    expect(marcados("data-mural-destino")).toBe(0);
    ponteiro(peca(), "pointerup", 160, 130);
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
    clicar(peca());
    expect(aberturas).toEqual([]);
  });

  it("o quadro pergunta `destinoValido(chave, idDaPeca)`: quem sabe se o destino é o lugar de hoje da peça é quem decide (2º argumento)", () => {
    montar();
    sob.el = tituloDoPainel();
    ponteiro(peca("k2"), "pointerdown", 100, 100);
    ponteiro(peca("k2"), "pointermove", 160, 130);
    expect(pecas.destinoValido).toHaveBeenCalledWith(CHAVE_PAINEL, "k2");
    ponteiro(peca("k2"), "pointerup", 160, 130);
  });

  it("peça já sem lançamento solta no painel dela: destinoValido(…) false = destino igual à origem, nenhuma moldura e nada é pedido", () => {
    montar();
    pecas.destinoValido.mockImplementation((k: string, id?: string) => !(k === CHAVE_PAINEL && id === "k1"));   // "k1 já está aí"
    sob.el = tituloDoPainel();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    expect(marcados("data-mural-destino")).toBe(0);
    ponteiro(peca(), "pointerup", 160, 130);
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
  });
});

describe("Mural — fotos de referência: arrastar a partir da área move o quadro e não abre a janela (Task 12B)", () => {
  const faixasComFotos = () => organizarMural({ ...ENTRADA, cards: [card({ fotosReferencia: ["loja/r1.jpg"] }), ...ENTRADA.cards.slice(1)] });
  const area = () => container!.querySelector<HTMLElement>("[data-mural-referencias]")!;
  const janela = () => document.querySelector("[data-mural-referencias-dialog]");

  it("a área das fotos NÃO é uma peça nem uma alça: não leva data-mural-pega (quem pega o arrasto é o quadro)", () => {
    montar({ props: { faixas: faixasComFotos() } });
    expect(area()).not.toBeNull();
    expect(area().closest("[data-mural-pega]")).toBeNull();
    expect(area().querySelector("[data-mural-pega]")).toBeNull();
  });

  it("arrastar a partir da área anda com o quadro; o clique que o navegador manda ao soltar é engolido e a janela NÃO abre", () => {
    montar({ props: { faixas: faixasComFotos() } });
    ponteiro(area(), "pointerdown", 100, 100);
    ponteiro(area(), "pointermove", 160, 130);
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 30 });
    ponteiro(area(), "pointerup", 160, 130);
    clicar(area());
    expect(janela()).toBeNull();
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 30 });
  });

  it("clique simples na área (e tremida de menos de 5 px) abre a janela e não mexe no quadro", () => {
    montar({ props: { faixas: faixasComFotos() } });
    ponteiro(area(), "pointerdown", 100, 100);
    ponteiro(area(), "pointerup", 100, 100);
    clicar(area());
    expect(janela()).not.toBeNull();
    act(() => { Array.from(janela()!.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Voltar")!.click(); });
    expect(janela()).toBeNull();

    ponteiro(area(), "pointerdown", 100, 100);
    ponteiro(area(), "pointermove", 102, 101);
    ponteiro(area(), "pointerup", 102, 101);
    clicar(area());
    expect(janela()).not.toBeNull();
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
  });
});
