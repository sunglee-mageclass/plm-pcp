// @vitest-environment happy-dom
// Mural — Task 5: zoom, arrastar e a vista guardada por usuário.
//  · 1ª parte: as funções PURAS de `src/lib/mural/vista.ts` (os 4 testes do brief + os limites que o brief não lista).
//  · 2ª parte: o `MuralQuadro` desenhado de verdade (react-dom/client + happy-dom, molde de `mural-quadro-render.test.ts`): roda, botões, arrastar sem clicar na peça,
//    pinça, gravação com atraso, foco por teclado e a RAIZ do `IntersectionObserver` das fotos (a caixa do zoom).
// ⚠️ É `.test.ts` (não `.tsx`) e usa `createElement`: o `vitest.config.ts` só coleta `tests/**/*.test.ts` e o projeto NÃO tem `@testing-library`.
// O happy-dom não tem layout: o tamanho da tela e do conteúdo vêm de `lay` (acessores `clientWidth`/`offsetWidth` trocados no protótipo, devolvidos no fim).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";
import {
  ZOOM_MAX, ZOOM_MIN, ZOOM_MIN_FOTOS, caberNaTela, chaveDaVista, fotosLigadasNoZoom, limitarZoom, prefParaVista, transformDaVista, vistaParaPref, vistaVisivel, zoomNoPonto,
} from "@/lib/mural/vista";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

// ═════════════════════════════ 1ª parte — funções puras ═════════════════════════════
describe("Mural — vista (funções puras)", () => {
  // ── os 4 testes do brief, verbatim ──
  it("zoomNoPonto mantém o ponto sob o cursor", () => {
    const v = zoomNoPonto({ zoom: 1, x: 0, y: 0 }, 2, 100, 50);
    expect(v).toEqual({ zoom: 2, x: -100, y: -50 });
  });
  it("zoom respeita 0,05 e 2", () => { expect(limitarZoom(5)).toBe(2); expect(limitarZoom(0.01)).toBe(0.05); expect(limitarZoom(0.08)).toBe(0.08); });
  it("caberNaTela centraliza e nunca aumenta além de 1", () => {
    expect(caberNaTela({ w: 2000, h: 1000 }, { w: 1000, h: 1000 }, 0)).toEqual({ zoom: 0.5, x: 0, y: 250 });
    expect(caberNaTela({ w: 100, h: 100 }, { w: 1000, h: 1000 }, 0).zoom).toBe(1);
  });
  it("preferência vai e volta; lixo vira null", () => {
    expect(prefParaVista(vistaParaPref({ zoom: 0.5, x: -10, y: 20 }))).toEqual({ zoom: 0.5, x: -10, y: 20 });
    expect(prefParaVista(["abc"])).toBeNull();
  });

  // ── o que o brief não lista ──
  it("limites: ZOOM_MIN = 0,05 (o \"Tudo\" com todas as coleções precisa de ~8%) e ZOOM_MAX = 2; limitarZoom não deixa NaN passar", () => {
    expect([ZOOM_MIN, ZOOM_MAX]).toEqual([0.05, 2]);
    expect(limitarZoom(0.5)).toBe(0.5);
    expect(limitarZoom(Number.NaN)).toBe(1);
  });

  it("zoomNoPonto: o ponto do conteúdo sob o cursor não anda (zoom e posição quaisquer)", () => {
    const v0 = { zoom: 0.7, x: 33, y: -12 };
    const [px, py] = [250, 120];
    const v1 = zoomNoPonto(v0, 1.6, px, py);
    expect((px - v1.x) / v1.zoom).toBeCloseTo((px - v0.x) / v0.zoom, 9);
    expect((py - v1.y) / v1.zoom).toBeCloseTo((py - v0.y) / v0.zoom, 9);
    expect(v1.zoom).toBeCloseTo(1.12, 9);
  });

  it("zoomNoPonto nos limites: o zoom trava em 2 / 0,05 e a posição NÃO anda (usa a razão real, não o fator pedido)", () => {
    expect(zoomNoPonto({ zoom: 2, x: -10, y: 5 }, 3, 100, 50)).toEqual({ zoom: 2, x: -10, y: 5 });
    expect(zoomNoPonto({ zoom: 0.05, x: 7, y: 8 }, 0.5, 100, 50)).toEqual({ zoom: 0.05, x: 7, y: 8 });
    const v = zoomNoPonto({ zoom: 1, x: 0, y: 0 }, 100, 40, 40); // pediu 100×, só cabe 2×
    expect(v.zoom).toBe(2);
    expect(v.x).toBe(-40);
  });

  it("zoomNoPonto com fator ruim (0, negativo, NaN) devolve a mesma vista", () => {
    for (const f of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) expect(zoomNoPonto({ zoom: 1, x: 4, y: 5 }, f, 10, 10)).toEqual({ zoom: 1, x: 4, y: 5 });
  });

  it("caberNaTela: com a margem padrão deixa respiro; conteúdo menor que a tela fica no centro; nunca devolve -0", () => {
    const v = caberNaTela({ w: 3000, h: 500 }, { w: 1000, h: 600 }); // margem padrão
    expect(v.zoom).toBeCloseTo((1000 - 2 * 24) / 3000, 9);
    expect(v.x).toBeCloseTo((1000 - 3000 * v.zoom) / 2, 9);
    expect(caberNaTela({ w: 100, h: 100 }, { w: 1000, h: 600 }, 0)).toEqual({ zoom: 1, x: 450, y: 250 });
    const casado = caberNaTela({ w: 2000, h: 1000 }, { w: 1000, h: 500 }, 0);
    expect(Object.is(casado.x, 0)).toBe(true);
  });

  it("caberNaTela: sem medida (tamanho 0, NaN) ou conteúdo gigante não quebra", () => {
    expect(caberNaTela({ w: 0, h: 0 }, { w: 1000, h: 600 })).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(caberNaTela({ w: 500, h: 500 }, { w: 0, h: 0 })).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(caberNaTela({ w: Number.NaN, h: 10 }, { w: 100, h: 100 })).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(caberNaTela({ w: 1_000_000, h: 10 }, { w: 1000, h: 600 }).zoom).toBe(0.05);
  });

  it("caberNaTela: o quadro de TODAS as coleções (~13 650 px de largura) cabe numa janela comum (~1 136 px) sem travar no mínimo (~8%)", () => {
    const v = caberNaTela({ w: 13_650, h: 1400 }, { w: 1136, h: 800 });
    expect(v.zoom).toBeCloseTo((1136 - 2 * 24) / 13_650, 6); // 0,0797: abaixo do antigo mínimo de 10%, acima do novo de 5%
    expect(v.zoom).toBeLessThan(0.1);
    expect(v.zoom).toBeGreaterThan(0.05);
  });

  it("fotos só a partir de 35% de zoom: 0,35 liga, logo abaixo desliga, e o mínimo do zoom fica ABAIXO do limiar", () => {
    expect(ZOOM_MIN_FOTOS).toBe(0.35);
    expect(fotosLigadasNoZoom(0.35)).toBe(true);
    expect(fotosLigadasNoZoom(0.3499)).toBe(false);
    expect(fotosLigadasNoZoom(1)).toBe(true);
    expect(fotosLigadasNoZoom(ZOOM_MIN)).toBe(false);
    expect(fotosLigadasNoZoom(Number.NaN)).toBe(true); // zoom sem sentido não esconde as fotos
  });

  it("vistaParaPref escreve 3 textos arredondados; prefParaVista exige 3 números e trava o zoom", () => {
    expect(vistaParaPref({ zoom: 0.123456, x: -10.987654, y: 20 })).toEqual(["0.123", "-10.988", "20"]);
    expect(prefParaVista(["5", "1", "2"])).toEqual({ zoom: 2, x: 1, y: 2 });
    expect(prefParaVista(["0.01", "1", "2"])).toEqual({ zoom: 0.05, x: 1, y: 2 });
  });

  it("prefParaVista: lixo vira null (tamanho errado, texto, vazio, zero, infinito)", () => {
    const lixos: string[][] = [
      [], ["1", "2"], ["1", "2", "3", "4"], ["a", "b", "c"], ["1", "2", "x"], ["", "0", "0"], ["1", "", "0"], ["1", "0", " "],
      ["0", "0", "0"], ["-1", "0", "0"], ["NaN", "0", "0"], ["Infinity", "0", "0"], ["1", "-Infinity", "0"], ["id:c1"],
    ];
    for (const l of lixos) expect(prefParaVista(l), JSON.stringify(l)).toBeNull();
  });

  it("chaveDaVista: 'vista:' + as chaves em ordem, igual para a mesma seleção marcada em outra ordem", () => {
    expect(chaveDaVista(["id:b", "id:a"])).toBe("vista:id:a,id:b");
    expect(chaveDaVista(["id:a", "id:b"])).toBe(chaveDaVista(["id:b", "id:a"]));
    expect(chaveDaVista([])).toBe("vista:todas"); // sem marcação = TODAS: chave fixa, não muda quando uma coleção nova aparece
  });

  it("transformDaVista escreve o transform que o quadro aplica", () => {
    expect(transformDaVista({ zoom: 0.5, x: -20, y: 30 })).toBe("translate(-20px, 30px) scale(0.5)");
  });

  it("vistaVisivel: só vale a vista que deixa um pedaço do conteúdo na tela", () => {
    const c = { w: 3000, h: 500 }, t = { w: 1000, h: 600 };
    expect(vistaVisivel({ zoom: 1, x: 0, y: 0 }, c, t)).toBe(true);
    expect(vistaVisivel({ zoom: 1, x: -2900, y: 0 }, c, t)).toBe(true);   // sobram 100 px
    expect(vistaVisivel({ zoom: 1, x: -2990, y: 0 }, c, t)).toBe(false);  // sobram 10 px: perdido
    expect(vistaVisivel({ zoom: 1, x: 0, y: 5000 }, c, t)).toBe(false);
    expect(vistaVisivel({ zoom: 1, x: 99999, y: 0 }, c, t)).toBe(false);
    expect(vistaVisivel({ zoom: 1, x: 0, y: 0 }, { w: 0, h: 0 }, t)).toBe(true); // sem medida: não rejeita
  });
});

// ═════════════════════════════ 2ª parte — o quadro com zoom ═════════════════════════════
const m = vi.hoisted(() => ({
  assinadas: [] as Array<[string | null | undefined, string | undefined]>,
  pref: {} as Record<string, string[]>,
  chamadasPref: [] as Array<[string, string, string]>,
  gravacoes: [] as Array<[string, string[]]>,
  rendersFaixa: 0,
}));

vi.mock("@/hooks/useSignedUrl", () => ({
  useSignedUrl: (path: string | null | undefined, bucket?: string) => {
    m.assinadas.push([path, bucket]);
    return path ? `https://assinada/${bucket}/${path}` : null;
  },
}));
vi.mock("@/hooks/useUiPrefs", () => ({
  useUserPref: (scope: string, screen: string, key: string, initial: string[]) => {
    m.chamadasPref.push([scope, screen, key]);
    return [m.pref[key] ?? initial, (v: string[]) => { m.gravacoes.push([key, v]); }];
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, canView: () => true, canEdit: () => true, session: null, loading: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));

// `IntersectionObserver` falso (o do happy-dom nunca dispara): guarda quem observa e com que raiz.
const io = vi.hoisted(() => ({
  instancias: [] as Array<{ opcoes: IntersectionObserverInit | undefined; alvos: Set<Element>; cb: (e: unknown[]) => void }>,
}));
class IOFalso {
  alvos = new Set<Element>();
  cb: (e: unknown[]) => void;
  opcoes: IntersectionObserverInit | undefined;
  constructor(cb: (e: unknown[]) => void, opcoes?: IntersectionObserverInit) { this.cb = cb; this.opcoes = opcoes; io.instancias.push(this); }
  observe(el: Element) { this.alvos.add(el); }
  unobserve(el: Element) { this.alvos.delete(el); }
  disconnect() { this.alvos.clear(); }
  takeRecords() { return []; }
}

// conta quantas vezes a faixa é redesenhada (o `memo` do conteúdo do quadro tem de segurar o zoom e o arrasto)
vi.mock("@/components/mural/MuralFaixa", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/mural/MuralFaixa")>();
  const { createElement: h } = await import("react");
  return { ...real, MuralFaixa: (p: Parameters<typeof real.MuralFaixa>[0]) => { m.rendersFaixa++; return h(real.MuralFaixa, p); } };
});

const { MuralQuadro } = await import("@/components/mural/MuralQuadro");

// ── fixtures ──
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
  colecoes: [COLECAO], subcolecoes: [SUB], cards: [card(), card({ id: "k2", ref: "2000" })], vagas: [], artigos: { a1: "Viscose Lisa" },
  lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false,
};
const FAIXAS = organizarMural(ENTRADA);
const CHAVE = "vista:id:c1";

// ── layout falso: tela 1000 × 600 e conteúdo 3000 × 500 (o happy-dom devolve 0) ──
const lay = { tela: { w: 1000, h: 600 }, conteudo: { w: 3000, h: 500 }, rects: new Map<Element, { left: number; top: number; right: number; bottom: number }>() };
const ehAlvo = (el: Element) => el.getAttribute("data-testid") === "mural-quadro";
const ehConteudo = (el: Element) => el.getAttribute("data-testid") === "mural-conteudo";
const originais: Array<[object, string, PropertyDescriptor | undefined]> = [];
function trocar(proto: object, nome: string, get: (el: Element, orig: () => unknown) => unknown) {
  originais.push([proto, nome, Object.getOwnPropertyDescriptor(proto, nome)]);
  const orig = Object.getOwnPropertyDescriptor(proto, nome);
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
    const r = lay.rects.get(this) ?? (ehAlvo(this) ? { left: 0, top: 0, right: lay.tela.w, bottom: lay.tela.h } : null);
    if (!r) return origRect.call(this);
    return { ...r, x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top, toJSON: () => ({}) } as DOMRect;
  };
}
function desinstalarLayout() {
  for (const [proto, nome, d] of originais.reverse()) { if (d) Object.defineProperty(proto, nome, d); else delete (proto as any)[nome]; }
  originais.length = 0;
}

// ── harness ──
let root: Root | null = null;
let container: HTMLElement | null = null;
const aberturas: string[] = [];
function props(over: Record<string, unknown> = {}) {
  return { estado: "pronto", faixas: FAIXAS, mostrarDatas: true, chavePref: CHAVE, onAbrirPeca: (c: MuralCard) => { aberturas.push(c.id); }, onTentarDeNovo: () => {}, ...over };
}
function montar(over: Record<string, unknown> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(MuralQuadro as any, props(over)) as ReactElement)); });
  return qc;
}
function remontar(over: Record<string, unknown> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(MuralQuadro as any, props(over)) as ReactElement)); });
}
const alvo = () => container!.querySelector('[data-testid="mural-quadro"]') as HTMLElement;
const conteudo = () => container!.querySelector('[data-testid="mural-conteudo"]') as HTMLElement;
const peca = (id = "k1") => container!.querySelector(`button[data-mural-peca="${id}"]`) as HTMLButtonElement;
const botao = (rotulo: string) => container!.querySelector(`[aria-label="${rotulo}"]`) as HTMLButtonElement;
function vista() {
  const t = conteudo().style.transform;
  const r = /^translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) scale\(([\d.e-]+)\)$/.exec(t);
  if (!r) throw new Error(`transform inesperado: "${t}"`);
  return { zoom: Number(r[3]), x: Number(r[1]), y: Number(r[2]) };
}
const pct = () => container!.querySelector('[data-testid="mural-zoom-pct"]')!.textContent;

function ponteiro(el: Element, tipo: "pointerdown" | "pointermove" | "pointerup" | "pointercancel", x: number, y: number, init: Record<string, unknown> = {}) {
  act(() => {
    // `buttons`: 1 = botão principal apertado (descida e movimento); 0 ao soltar. O `init` pode trocar (ex.: mouse que volta com o botão já solto).
    const buttons = tipo === "pointerup" || tipo === "pointercancel" ? 0 : 1;
    el.dispatchEvent(new PointerEvent(tipo, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons, isPrimary: true, clientX: x, clientY: y, ...init }));
  });
}
type RodaInit = { deltaX?: number; deltaMode?: number; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; el?: Element };
function roda(deltaY: number, x: number, y: number, init: RodaInit = {}) {
  const { el = alvo(), ctrlKey = false, metaKey = false, shiftKey = false, ...resto } = init;
  const e = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY, ...resto });
  // o WheelEvent do happy-dom não herda de MouseEvent (não tem clientX/clientY nem ctrlKey/metaKey/shiftKey); no navegador tem. Põe na instância.
  Object.defineProperties(e, { clientX: { value: x }, clientY: { value: y }, ctrlKey: { value: ctrlKey }, metaKey: { value: metaKey }, shiftKey: { value: shiftKey } });
  act(() => { el.dispatchEvent(e); });
  return e;
}
/** Ctrl + roda: é assim que o Chrome/Edge/Firefox entregam a pinça do trackpad (e o Ctrl + roda do mouse). */
const rodaZoom = (deltaY: number, x: number, y: number, init: RodaInit = {}) => roda(deltaY, x, y, { ...init, ctrlKey: true });
/** Safari desktop: a pinça do trackpad chega como `gesturestart/gesturechange/gestureend` (não padrão, o happy-dom não tem). */
function gesto(tipo: "gesturestart" | "gesturechange" | "gestureend", scale: number, x: number, y: number, el: Element = alvo()) {
  const e = new Event(tipo, { bubbles: true, cancelable: true });
  Object.defineProperties(e, { scale: { value: scale }, clientX: { value: x }, clientY: { value: y } });
  act(() => { el.dispatchEvent(e); });
  return e;
}
function clicar(el: Element) {
  const e = new MouseEvent("click", { bubbles: true, cancelable: true });
  act(() => { el.dispatchEvent(e); });
  return e;
}

beforeEach(() => {
  instalarLayout();
  (globalThis as any).IntersectionObserver = IOFalso;
  io.instancias.length = 0;
  m.assinadas.length = 0; m.chamadasPref.length = 0; m.gravacoes.length = 0; m.rendersFaixa = 0; aberturas.length = 0;
  for (const k of Object.keys(m.pref)) delete m.pref[k];
  lay.tela = { w: 1000, h: 600 }; lay.conteudo = { w: 3000, h: 500 }; lay.rects.clear();
});
afterEach(() => {
  vi.useRealTimers();
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  desinstalarLayout();
});

describe("Mural — quadro com zoom: abertura e vista guardada", () => {
  it("sem vista guardada abre com o quadro inteiro na tela (caber) e NÃO grava nada, nem depois de esperar", () => {
    vi.useFakeTimers();
    montar();
    const esperado = caberNaTela(lay.conteudo, lay.tela);
    expect(vista().zoom).toBeCloseTo(esperado.zoom, 4);
    expect(vista().x).toBeCloseTo(esperado.x, 2);
    expect(vista().y).toBeCloseTo(esperado.y, 2);
    expect(pct()).toBe(`${Math.round(esperado.zoom * 100)}%`);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(m.gravacoes).toEqual([]);
  });

  it("a vista é lida da preferência 'ui' › 'mural' › 'vista:<coleções em ordem>'", () => {
    montar();
    expect(m.chamadasPref).toContainEqual(["ui", "mural", "vista:id:c1"]);
  });

  it("com vista guardada abre nela (zoom e posição)", () => {
    m.pref[CHAVE] = ["0.5", "-20", "30"];
    montar();
    expect(vista()).toEqual({ zoom: 0.5, x: -20, y: 30 });
    expect(pct()).toBe("50%");
  });

  it("vista guardada que deixaria o quadro fora da tela (outro monitor) é ignorada: abre inteiro", () => {
    m.pref[CHAVE] = ["1", "99999", "0"];
    montar();
    expect(vista().zoom).toBeCloseTo(caberNaTela(lay.conteudo, lay.tela).zoom, 4);
  });

  it("preferência com lixo é ignorada: abre inteiro", () => {
    m.pref[CHAVE] = ["id:c1"];
    montar();
    expect(vista().zoom).toBeCloseTo(caberNaTela(lay.conteudo, lay.tela).zoom, 4);
  });

  it("a vista guardada que chega DEPOIS (banco) vale se a pessoa ainda não mexeu; se já mexeu, não", () => {
    montar();
    m.pref[CHAVE] = ["0.5", "-20", "30"];
    remontar();
    expect(vista()).toEqual({ zoom: 0.5, x: -20, y: 30 });

    rodaZoom(-100, 500, 300); // a pessoa mexe
    const depois = vista();
    m.pref[CHAVE] = ["1", "0", "0"];
    remontar();
    expect(vista()).toEqual(depois);
  });
});

describe("Mural — quadro com zoom: roda, botões e Tudo", () => {
  it("Ctrl + roda (a pinça do trackpad chega assim) aproxima no ponteiro (o ponto sob o cursor não anda) e a página não rola", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    const antes = vista();
    const e = rodaZoom(-100, 300, 200);
    expect(e.defaultPrevented).toBe(true);
    const depois = vista();
    expect(depois.zoom).toBeGreaterThan(antes.zoom);
    expect((300 - depois.x) / depois.zoom).toBeCloseTo((300 - antes.x) / antes.zoom, 6);
    expect((200 - depois.y) / depois.zoom).toBeCloseTo((200 - antes.y) / antes.zoom, 6);
  });

  it("⌘ + roda também dá zoom no ponteiro (passo menor que o do Ctrl) e a página não rola", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    const antes = vista();
    const e = roda(-100, 300, 200, { metaKey: true });
    expect(e.defaultPrevented).toBe(true);
    const depois = vista();
    expect(depois.zoom).toBeCloseTo(Math.exp(0.15), 6);
    expect((300 - depois.x) / depois.zoom).toBeCloseTo((300 - antes.x) / antes.zoom, 6);
    expect((200 - depois.y) / depois.zoom).toBeCloseTo((200 - antes.y) / antes.zoom, 6);
  });

  it("Ctrl + roda de mouse (passo grande) é limitado a ~28% por giro; a pinça do trackpad (passos pequenos) segue o dedo", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    rodaZoom(-100, 500, 300);
    expect(vista().zoom).toBeCloseTo(Math.exp(0.25), 6);
    rodaZoom(100, 500, 300);
    expect(vista().zoom).toBeCloseTo(1, 6);
    rodaZoom(-5, 500, 300); // pinça: deltaY pequeno
    expect(vista().zoom).toBeCloseTo(Math.exp(0.05), 6);
  });

  it("roda SEM modificador (dois dedos no trackpad) arrasta o quadro: x e y andam, o zoom não, e a página não rola", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    const e = roda(40, 300, 200, { deltaX: 30 });
    expect(e.defaultPrevented).toBe(true);
    expect(vista()).toEqual({ zoom: 1, x: -30, y: -40 });
    roda(-10, 300, 200, { deltaX: -20 });
    expect(vista()).toEqual({ zoom: 1, x: -10, y: -30 });
  });

  it("Shift + roda comum (só deltaY) arrasta na horizontal; se o navegador já trocou para deltaX, vale o deltaX", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    const e = roda(50, 300, 200, { shiftKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(vista()).toEqual({ zoom: 1, x: -50, y: 0 });
    roda(0, 300, 200, { shiftKey: true, deltaX: 20 }); // macOS já manda o Shift + roda como deltaX
    expect(vista()).toEqual({ zoom: 1, x: -70, y: 0 });
  });

  it("deltaMode: linhas valem 16 px e páginas 400 px (arrastar e zoom)", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    roda(3, 300, 200, { deltaMode: 1 });
    expect(vista()).toEqual({ zoom: 1, x: 0, y: -48 });
    roda(1, 300, 200, { deltaMode: 2 });
    expect(vista()).toEqual({ zoom: 1, x: 0, y: -448 });
    rodaZoom(-1, 300, 200, { deltaMode: 1 }); // 1 linha = 16 px → exp(16 · 0,01)
    expect(vista().zoom).toBeCloseTo(Math.exp(0.16), 6);
  });

  it("a roda para baixo afasta; o zoom nunca passa de 200% nem fica abaixo de 5%", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    rodaZoom(100, 500, 300);
    expect(vista().zoom).toBeLessThan(1);
    for (let i = 0; i < 80; i++) rodaZoom(-100, 500, 300);
    expect(vista().zoom).toBe(2);
    for (let i = 0; i < 200; i++) rodaZoom(100, 500, 300);
    expect(vista().zoom).toBe(0.05);
    expect(pct()).toBe("5%");
  });

  it("botões: Aproximar e Afastar andam em passos iguais; Tudo volta ao quadro inteiro", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    act(() => { botao("Aproximar").click(); });
    const mais = vista().zoom;
    expect(mais).toBeGreaterThan(1);
    act(() => { botao("Afastar").click(); });
    expect(vista().zoom).toBeCloseTo(1, 9);
    act(() => { botao("Afastar").click(); });
    expect(vista().zoom).toBeCloseTo(1 / mais, 9);
    act(() => { botao("Ver o quadro inteiro").click(); });
    expect(vista().zoom).toBeCloseTo(caberNaTela(lay.conteudo, lay.tela).zoom, 4);
    expect(botao("Ver o quadro inteiro").textContent).toBe("Tudo");
  });

  it("os botões aproximam em torno do centro da tela", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    const antes = vista();
    act(() => { botao("Aproximar").click(); });
    const depois = vista();
    expect((500 - depois.x) / depois.zoom).toBeCloseTo((500 - antes.x) / antes.zoom, 6);
    expect((300 - depois.y) / depois.zoom).toBeCloseTo((300 - antes.y) / antes.zoom, 6);
  });

  it("a barra: Mover marcado, fora da caixa que arrasta (os botões não começam arrasto nem zoom por roda)", () => {
    montar();
    const barra = container!.querySelector('[role="toolbar"]') as HTMLElement;
    expect(barra).not.toBeNull();
    expect(barra.getAttribute("aria-label")).toBe("Ferramentas do quadro");
    expect(botao("Mover o quadro").getAttribute("aria-pressed")).toBe("true");
    expect(botao("Mover o quadro").getAttribute("title")).toBe("Arraste para mover. Pinça ou Ctrl/⌘ + roda para aproximar.");
    expect(alvo().contains(barra)).toBe(false);
    expect(alvo().className).toContain("touch-none");
  });
});

describe("Mural — quadro com zoom: arrastar, clique e pinça", () => {
  it("arrastar move o quadro e o clique que vem depois NÃO chega à peça", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 30 });
    ponteiro(peca(), "pointerup", 160, 130);
    const e = clicar(peca());
    expect(aberturas).toEqual([]);
    expect(e.defaultPrevented).toBe(true);
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 30 });
  });

  it("clique simples, sem arrasto, chega ao botão da peça (também depois de um arrasto anterior)", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointerup", 100, 100);
    clicar(peca());
    expect(aberturas).toEqual(["k1"]);

    ponteiro(peca(), "pointerdown", 100, 100);       // arrasta
    ponteiro(peca(), "pointermove", 180, 100);
    ponteiro(peca(), "pointerup", 180, 100);
    clicar(peca());
    expect(aberturas).toEqual(["k1"]);                // engolido

    ponteiro(peca(), "pointerdown", 100, 100);       // clique simples de novo
    ponteiro(peca(), "pointerup", 100, 100);
    clicar(peca());
    expect(aberturas).toEqual(["k1", "k1"]);
    expect(vista()).toEqual({ zoom: 1, x: 80, y: 0 });
  });

  it("tremida pequena (menos de 5 px) não é arrasto: a vista não anda e o clique chega", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 102, 101);
    ponteiro(peca(), "pointerup", 102, 101);
    clicar(peca());
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(aberturas).toEqual(["k1"]);
  });

  it("dedo: tremida de até 10 px ainda é toque (o clique chega); passou disso é arrasto", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    const dedo = { pointerType: "touch" };
    ponteiro(peca(), "pointerdown", 100, 100, dedo);
    ponteiro(peca(), "pointermove", 108, 100, dedo);
    ponteiro(peca(), "pointerup", 108, 100, dedo);
    clicar(peca());
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(aberturas).toEqual(["k1"]);

    ponteiro(peca(), "pointerdown", 100, 100, dedo);
    ponteiro(peca(), "pointermove", 112, 100, dedo);
    ponteiro(peca(), "pointerup", 112, 100, dedo);
    clicar(peca());
    expect(vista()).toEqual({ zoom: 1, x: 12, y: 0 });
    expect(aberturas).toEqual(["k1"]); // engolido
  });

  it("mouse solto FORA da janela antes do arrasto começar: ao voltar sem o botão, a vista não anda atrás do cursor", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);          // aperta…
    // …solta fora da janela (o pointerup não chega aqui) e o mouse volta sem o botão apertado
    ponteiro(peca(), "pointermove", 300, 100, { buttons: 0 });
    ponteiro(peca(), "pointermove", 500, 100, { buttons: 0 });
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(alvo().className).not.toContain("cursor-grabbing");
    clicar(peca());
    expect(aberturas).toEqual(["k1"]);                  // não houve arrasto: o clique é de verdade
  });

  it("mouse solto fora da janela DEPOIS de o arrasto começar (com captura) termina limpo", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 100);           // arrasto começou
    expect(alvo().className).toContain("cursor-grabbing");
    ponteiro(peca(), "pointermove", 220, 100, { buttons: 0 }); // voltou sem o botão
    expect(alvo().className).not.toContain("cursor-grabbing");
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 0 });
    ponteiro(peca(), "pointermove", 500, 100, { buttons: 0 });
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 0 });
  });

  it("o clique engolido só vale logo depois do arrasto (um Enter no teclado, bem depois, abre a peça)", () => {
    vi.useFakeTimers();
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 200, 100);
    ponteiro(peca(), "pointerup", 200, 100);
    act(() => { vi.advanceTimersByTime(1000); });
    clicar(peca());
    expect(aberturas).toEqual(["k1"]);
  });

  it("botão do meio/direito não arrasta; pointercancel encerra o arrasto", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    ponteiro(peca(), "pointerdown", 100, 100, { button: 2 });
    ponteiro(peca(), "pointermove", 200, 100);
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
    ponteiro(peca(), "pointerup", 200, 100, { button: 2 });

    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 150, 100);
    expect(alvo().className).toContain("cursor-grabbing");
    ponteiro(peca(), "pointercancel", 150, 100);
    expect(alvo().className).toContain("cursor-grab");
    expect(alvo().className).not.toContain("cursor-grabbing");
    ponteiro(peca(), "pointermove", 400, 100); // sem ponteiro apertado: não anda
    expect(vista()).toEqual({ zoom: 1, x: 50, y: 0 });
  });

  it("pinça: a distância entre os dedos muda o zoom e o centro entre eles segue o gesto", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    ponteiro(alvo(), "pointerdown", 400, 300, { pointerId: 1, pointerType: "touch" });
    ponteiro(alvo(), "pointerdown", 600, 300, { pointerId: 2, pointerType: "touch", isPrimary: false });
    ponteiro(alvo(), "pointermove", 800, 300, { pointerId: 2, pointerType: "touch", isPrimary: false });
    // distância 200 → 400 em torno de (500, 300): zoom 2, x = 500 − 500·2 = −500; o centro andou +100 → x = −400
    expect(vista()).toEqual({ zoom: 2, x: -400, y: -300 });
    ponteiro(alvo(), "pointerup", 800, 300, { pointerId: 2, pointerType: "touch", isPrimary: false });
    ponteiro(alvo(), "pointerup", 400, 300, { pointerId: 1, pointerType: "touch" });
    clicar(peca());
    expect(aberturas).toEqual([]); // a pinça nunca vira clique
  });

  it("levantar um dedo da pinça continua como arrasto do dedo que ficou, sem pulo", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    ponteiro(alvo(), "pointerdown", 400, 300, { pointerId: 1, pointerType: "touch" });
    ponteiro(alvo(), "pointerdown", 600, 300, { pointerId: 2, pointerType: "touch", isPrimary: false });
    ponteiro(alvo(), "pointerup", 600, 300, { pointerId: 2, pointerType: "touch", isPrimary: false });
    const antes = vista();
    ponteiro(alvo(), "pointermove", 410, 320, { pointerId: 1, pointerType: "touch" });
    expect(vista()).toEqual({ zoom: antes.zoom, x: antes.x + 10, y: antes.y + 20 });
  });

  it("um '+' ou um Ctrl + roda no MEIO do arrasto não é desfeito pelo movimento seguinte (o arrasto soma só o que andou desde o último movimento)", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 30 });
    act(() => { botao("Aproximar").click(); });
    const meio = vista();
    expect(meio.zoom).toBeGreaterThan(1);
    ponteiro(peca(), "pointermove", 170, 130);
    expect(vista()).toEqual({ zoom: meio.zoom, x: meio.x + 10, y: meio.y });
    rodaZoom(-100, 500, 300);
    const meio2 = vista();
    expect(meio2.zoom).toBeGreaterThan(meio.zoom);
    ponteiro(peca(), "pointermove", 180, 140);
    expect(vista()).toEqual({ zoom: meio2.zoom, x: meio2.x + 10, y: meio2.y + 10 });
  });
});

describe("Mural — quadro com zoom: pinça do Safari (gesturestart / gesturechange / gestureend)", () => {
  it("a pinça dobra o zoom com o ponto sob os dedos parado; cada evento recebe preventDefault (senão o Safari amplia a página)", () => {
    m.pref[CHAVE] = ["0.5", "0", "0"];
    montar();
    const antes = vista();
    expect(gesto("gesturestart", 1, 300, 200).defaultPrevented).toBe(true);
    expect(vista()).toEqual(antes);
    expect(gesto("gesturechange", 2, 300, 200).defaultPrevented).toBe(true);
    const meio = vista();
    expect(meio.zoom).toBeCloseTo(1, 9);
    expect((300 - meio.x) / meio.zoom).toBeCloseTo((300 - antes.x) / antes.zoom, 6);
    expect((200 - meio.y) / meio.zoom).toBeCloseTo((200 - antes.y) / antes.zoom, 6);
    // o `scale` é acumulado desde o início: 2 → 3 aumenta só a razão (3/2)
    gesto("gesturechange", 3, 300, 200);
    expect(vista().zoom).toBeCloseTo(1.5, 9);
    expect(gesto("gestureend", 3, 300, 200).defaultPrevented).toBe(true);
    expect(vista().zoom).toBeCloseTo(1.5, 9);
  });

  it("uma pinça nova (gesturestart) recomeça a conta do scale", () => {
    m.pref[CHAVE] = ["0.5", "0", "0"];
    montar();
    gesto("gesturestart", 1, 300, 200);
    gesto("gesturechange", 1.6, 300, 200);
    gesto("gestureend", 1.6, 300, 200);
    gesto("gesturestart", 1, 300, 200);
    gesto("gesturechange", 1.25, 300, 200);
    expect(vista().zoom).toBeCloseTo(0.5 * 1.6 * 1.25, 9);
  });

  it("a pinça também grava a vista (é gesto da pessoa)", () => {
    vi.useFakeTimers();
    m.pref[CHAVE] = ["0.5", "0", "0"];
    montar();
    gesto("gesturestart", 1, 300, 200);
    gesto("gesturechange", 2, 300, 200);
    act(() => { vi.advanceTimersByTime(800); });
    expect(m.gravacoes.length).toBe(1);
    expect(prefParaVista(m.gravacoes[0][1])!.zoom).toBeCloseTo(1, 2);
  });

  it("com a pinça por ponteiros (dois dedos) em curso, o gesto do Safari/iOS só recebe preventDefault: o zoom não é aplicado duas vezes", () => {
    m.pref[CHAVE] = ["0.5", "0", "0"];
    montar();
    ponteiro(alvo(), "pointerdown", 400, 300, { pointerId: 1, pointerType: "touch" });
    ponteiro(alvo(), "pointerdown", 600, 300, { pointerId: 2, pointerType: "touch", isPrimary: false });
    const antes = vista();
    gesto("gesturestart", 1, 500, 300);
    expect(gesto("gesturechange", 2, 500, 300).defaultPrevented).toBe(true);
    expect(vista()).toEqual(antes);
  });

  it("sem ouvintes depois de fechar o quadro (roda e gestos voltam ao navegador)", () => {
    montar();
    const caixa = alvo();
    act(() => { root!.unmount(); });
    root = createRoot(container!);
    expect(gesto("gesturestart", 1, 0, 0, caixa).defaultPrevented).toBe(false);
    expect(gesto("gesturechange", 2, 0, 0, caixa).defaultPrevented).toBe(false);
    expect(gesto("gestureend", 2, 0, 0, caixa).defaultPrevented).toBe(false);
    expect(roda(10, 0, 0, { el: caixa, ctrlKey: true }).defaultPrevented).toBe(false);
  });
});

describe("Mural — quadro com zoom: gravação e troca de coleção", () => {
  it("vista igual à atual (zoom já no limite, posição fracionária): não re-renderiza, não grava e não marca 'mexeu'", () => {
    vi.useFakeTimers();
    m.pref[CHAVE] = ["2", "-123.457", "-10.3"];
    montar();
    expect(vista()).toEqual({ zoom: 2, x: -123.457, y: -10.3 });
    const renders = m.chamadasPref.length;
    rodaZoom(-100, 500.7, 300.3); // já em 200%: a vista não muda
    rodaZoom(-100, 111.1, 42.9);
    roda(0, 500, 300);           // roda sem nada a andar
    expect(vista()).toEqual({ zoom: 2, x: -123.457, y: -10.3 });
    expect(m.chamadasPref.length).toBe(renders);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(m.gravacoes).toEqual([]);
    // não marcou "mexeu": a vista guardada que chega depois ainda vale
    m.pref[CHAVE] = ["0.5", "-20", "30"];
    remontar();
    expect(vista()).toEqual({ zoom: 0.5, x: -20, y: 30 });
  });

  it("um gesto que não muda nada não adia a gravação do gesto anterior", () => {
    vi.useFakeTimers();
    m.pref[CHAVE] = ["2", "0", "0"];
    montar();
    rodaZoom(100, 500, 300); // afasta: muda e agenda a gravação (800 ms)
    act(() => { vi.advanceTimersByTime(500); });
    roda(0, 500, 300);       // não muda nada: não pode reagendar
    act(() => { vi.advanceTimersByTime(300); });
    expect(m.gravacoes.length).toBe(1);
  });


  it("grava a vista 800 ms depois do ÚLTIMO gesto, uma vez só, na chave da coleção", () => {
    vi.useFakeTimers();
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    rodaZoom(-100, 500, 300);
    act(() => { vi.advanceTimersByTime(500); });
    rodaZoom(-100, 500, 300);
    act(() => { vi.advanceTimersByTime(799); });
    expect(m.gravacoes).toEqual([]);
    act(() => { vi.advanceTimersByTime(1); });
    expect(m.gravacoes.length).toBe(1);
    expect(m.gravacoes[0][0]).toBe(CHAVE);
    expect(prefParaVista(m.gravacoes[0][1])!.zoom).toBeCloseTo(vista().zoom, 2);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(m.gravacoes.length).toBe(1);
  });

  it("fechar o quadro com gravação pendente grava na hora (a vista não se perde ao trocar de aba)", () => {
    vi.useFakeTimers();
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    rodaZoom(-100, 500, 300);
    expect(m.gravacoes).toEqual([]);
    act(() => { root!.unmount(); });
    root = createRoot(container!);
    expect(m.gravacoes.length).toBe(1);
    expect(m.gravacoes[0][0]).toBe(CHAVE);
  });

  it("trocar a coleção grava a vista pendente na chave ANTIGA e abre a nova do zero", () => {
    vi.useFakeTimers();
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    rodaZoom(-100, 500, 300);
    const antes = vista();
    remontar({ chavePref: "vista:id:c1,id:c2" });
    expect(m.gravacoes.length).toBe(1);
    expect(m.gravacoes[0][0]).toBe(CHAVE);
    expect(prefParaVista(m.gravacoes[0][1])!.zoom).toBeCloseTo(antes.zoom, 2);
    expect(vista().zoom).toBeCloseTo(caberNaTela(lay.conteudo, lay.tela).zoom, 4); // a coleção nova não tem vista guardada
    expect(m.chamadasPref).toContainEqual(["ui", "mural", "vista:id:c1,id:c2"]);
  });

  it("o botão Tudo é ação da pessoa: a vista inteira fica guardada", () => {
    vi.useFakeTimers();
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    act(() => { botao("Ver o quadro inteiro").click(); });
    act(() => { vi.advanceTimersByTime(800); });
    expect(m.gravacoes.length).toBe(1);
  });
});

describe("Mural — quadro com zoom: desempenho", () => {
  it("zoom, arrasto, botões e a barra NÃO redesenham as faixas/peças (só o transform muda)", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    const base = m.rendersFaixa;
    expect(base).toBeGreaterThan(0);
    rodaZoom(-100, 500, 300);
    ponteiro(peca(), "pointerdown", 100, 100);
    ponteiro(peca(), "pointermove", 160, 130);
    ponteiro(peca(), "pointerup", 160, 130);
    act(() => { botao("Aproximar").click(); });
    act(() => { botao("Ver o quadro inteiro").click(); });
    expect(vista().zoom).not.toBe(1);
    expect(m.rendersFaixa).toBe(base);
  });
});

describe("Mural — quadro com zoom: teclado e fotos", () => {
  it("foco por teclado numa peça fora da tela traz a peça para dentro da vista", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    lay.rects.set(peca(), { left: 2500, top: 100, right: 2580, bottom: 200 });
    act(() => { peca().focus(); }); // foco de verdade (no happy-dom, `:focus-visible` vale depois do focus())
    expect(document.activeElement).toBe(peca());
    const v = vista();
    expect(v.x).toBeLessThan(0);
    expect(2500 + v.x).toBeGreaterThanOrEqual(0);
    expect(2580 + v.x).toBeLessThanOrEqual(1000);
    expect(v.y).toBe(0);
  });

  it("foco numa peça que já está na tela não mexe na vista", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    lay.rects.set(peca(), { left: 100, top: 100, right: 180, bottom: 200 });
    act(() => { peca().focus(); });
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
  });

  it("foco que NÃO é de teclado (clique do mouse) não faz o quadro dar pulo", () => {
    m.pref[CHAVE] = ["1", "0", "0"];
    montar();
    lay.rects.set(peca(), { left: 2500, top: 100, right: 2580, bottom: 200 });
    act(() => { peca().dispatchEvent(new FocusEvent("focusin", { bubbles: true })); }); // sem focar de verdade: `:focus-visible` não vale
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
  });

  it("(Task 4, Minor 4) a RAIZ do observador das fotos é a caixa do zoom, e a caixa contém o conteúdo com o transform", () => {
    m.pref[CHAVE] = ["1", "0", "0"]; // fotos só a partir de 35% de zoom (7d): o "Tudo" desta janela (~32%) nem observa as fotos
    montar();
    const caixa = alvo();
    expect(caixa).not.toBeNull();
    expect(caixa.contains(conteudo())).toBe(true);
    expect(conteudo().style.transform).toContain("scale(");
    expect(container!.querySelectorAll("[data-mural-foto='aguardando']").length).toBeGreaterThan(0);
    const observando = io.instancias.filter((i) => i.alvos.size > 0);
    expect(observando.length).toBeGreaterThan(0);
    for (const i of observando) {
      expect(i.opcoes?.root).toBe(caixa);        // nunca a janela (undefined) e nunca nulo
      expect(i.opcoes?.rootMargin).toBe("600px");
    }
    // as fotos observadas estão DENTRO da caixa que recorta
    for (const i of observando) for (const el of i.alvos) expect(caixa.contains(el)).toBe(true);
  });
});
