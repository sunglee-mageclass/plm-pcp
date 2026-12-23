// @vitest-environment happy-dom
// Mural — Task 13L: as SETAS AO VIVO ligadas ao quadro (`MuralCursores`, montado DENTRO do conteúdo que recebe o zoom). Desenho § 5.8; relatório da Task 13, "Como ligar ao quadro".
// O `MuralQuadro` é desenhado de verdade (react-dom/client + happy-dom, molde de `mural-adesivos-tela.test.ts`). Só o HOOK da presença (`useCursoresAoVivo`) é trocado por um espião com estado controlável
// (ele usa o Supabase; a lógica dele está em `use-cursores-ao-vivo.test.ts`) — a seta (`CursoresAoVivo`) e o medidor dos painéis (`useRetangulosDoQuadro`) são os de verdade.
// O happy-dom não tem layout: a tela (1000 × 600) vem de `lay`, o canto de cada painel/faixa vem de `lay.ancoras` (em coordenadas do QUADRO; `ancorar` as converte para a tela com a vista de agora).
// Este quadro NÃO tem adesivo: o medidor do quadro fica desligado e só o do filho (ligado por `outros > 0`) resolve a seta — é o caso que o 2º medidor existe para cobrir.
// ⚠️ É `.test.ts` (não `.tsx`) e usa `createElement`: o `vitest.config.ts` só coleta `tests/**/*.test.ts` e o projeto NÃO tem `@testing-library`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import { lerAncora, type CursorRemoto } from "@/lib/mural/cursor";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({
  pref: {} as Record<string, string[]>,
  tenant: { tenantId: "loja-1" as string | null },
  /** O que o hook (falso) devolve: troca-se o OBJETO a cada mudança (o `useSyncExternalStore` compara por identidade). */
  estado: { cursores: [] as unknown[], outros: 0 },
  ouvintes: new Set<() => void>(),
  /** O `canal` que cada chamada do hook recebeu. */
  canais: [] as Array<string | null>,
  mover: vi.fn(),
  /** Quantas vezes cada parte foi redesenhada. O hook só é chamado por `MuralCursores`; `useTelaCheia` só pelo `QuadroComZoom`. */
  rendersCursores: 0,
  rendersQuadro: 0,
  rendersFaixa: 0,
  rendersPeca: 0,
}));

vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useUiPrefs", () => ({
  useUserPref: (_scope: string, _screen: string, key: string, initial: string[]) => [m.pref[key] ?? initial, () => {}],
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, canView: () => true, canEdit: () => true, session: null, loading: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: m.tenant.tenantId, resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));
vi.mock("@tanstack/react-router", async (orig) => ({ ...(await orig<typeof import("@tanstack/react-router")>()), useBlocker: () => ({ status: "idle" }) }));
// A presença: o estado vem de fora (como um canal faria) e SÓ quem chama o hook redesenha quando ele muda.
vi.mock("@/hooks/useCursoresAoVivo", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useCursoresAoVivo: (o: { canal: string | null }) => {
      m.rendersCursores++;
      m.canais.push(o.canal);
      const s = useSyncExternalStore((f) => { m.ouvintes.add(f); return () => { m.ouvintes.delete(f); }; }, () => m.estado);
      return { cursores: s.cursores, outros: s.outros, mover: m.mover };
    },
  };
});
vi.mock("@/hooks/useTelaCheia", async (orig) => {
  const real = await orig<typeof import("@/hooks/useTelaCheia")>();
  return { ...real, useTelaCheia: () => { m.rendersQuadro++; return real.useTelaCheia(); } };
});
vi.mock("@/components/mural/MuralFaixa", async (orig) => {
  const real = await orig<typeof import("@/components/mural/MuralFaixa")>();
  const { createElement: h } = await import("react");
  return { ...real, MuralFaixa: (p: Parameters<typeof real.MuralFaixa>[0]) => { m.rendersFaixa++; return h(real.MuralFaixa, p); } };
});
vi.mock("@/components/mural/MuralPeca", async (orig) => {
  const real = await orig<typeof import("@/components/mural/MuralPeca")>();
  const { createElement: h } = await import("react");
  return { ...real, MuralPeca: (p: Parameters<typeof real.MuralPeca>[0]) => { m.rendersPeca++; return h(real.MuralPeca, p); } };
});

class IOFalso {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

const { MuralQuadro } = await import("@/components/mural/MuralQuadro");
const { MuralTrocaContext } = await import("@/components/mural/mural-troca-contexto");

// ── fixtures: uma coleção cadastrada (c1) com a subcoleção s1 (2 lançamentos, 3 peças) ──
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
  colecoes: [COLECAO], subcolecoes: [SUB], cards: [card(), card({ id: "k2", ref: "2000", semana: "2" }), card({ id: "k3", ref: "3000" })],
  vagas: [], artigos: { a1: "Viscose Lisa" }, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false,
};
const FAIXAS = organizarMural(ENTRADA);
const COL_TEXTO: MuralColecao = { chave: "txt:Verão 26", id: null, nome: "Verão 26", tipo: null, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const FAIXAS_COM_TEXTO = organizarMural({ ...ENTRADA, colecoes: [COLECAO, COL_TEXTO], cards: [...ENTRADA.cards, card({ id: "k9", ref: "9000", colecaoChave: "txt:Verão 26", subcolecao: null })] });
const CHAVE = "vista:id:c1";
/** A vista guardada: zoom 50%, o quadro deslocado 40 px para a direita e 20 px para baixo. */
const VISTA_GUARDADA = ["0.5", "40", "20"];

// onde cada âncora está NO QUADRO (sem zoom): a faixa ocupa o conteúdo todo; o painel da subcoleção está dentro dela
const FAIXA_Q = { x: 0, y: 0, w: 3000, h: 500 };
const PAINEL_Q = { x: 100, y: 50, w: 1500, h: 400 };

// ── layout falso: tela 1000 × 600, conteúdo 3000 × 500 ──
const lay = {
  tela: { w: 1000, h: 600 }, conteudo: { w: 3000, h: 500 },
  ancoras: new Map<string, { left: number; top: number; width: number; height: number }>(),
  /** Quantas vezes o medidor leu o canto de um painel ou de uma faixa. */
  medidas: 0,
};
const ehAlvo = (el: Element) => el.getAttribute("data-testid") === "mural-quadro";
const ehConteudo = (el: Element) => el.getAttribute("data-testid") === "mural-conteudo";
const originais: Array<[object, string, PropertyDescriptor | undefined]> = [];
function trocar(proto: object, nome: string, get: (el: Element, orig: () => unknown) => unknown) {
  const orig = Object.getOwnPropertyDescriptor(proto, nome);
  originais.push([proto, nome, orig]);
  Object.defineProperty(proto, nome, { configurable: true, get() { return get(this as Element, () => orig?.get?.call(this)); } });
}
const comoRect = (r: { left: number; top: number; width: number; height: number }) =>
  ({ left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top, width: r.width, height: r.height, toJSON: () => ({}) }) as DOMRect;
function instalarLayout() {
  trocar(HTMLElement.prototype, "clientWidth", (el, o) => (ehAlvo(el) ? lay.tela.w : o()));
  trocar(HTMLElement.prototype, "clientHeight", (el, o) => (ehAlvo(el) ? lay.tela.h : o()));
  trocar(HTMLElement.prototype, "offsetWidth", (el, o) => (ehConteudo(el) ? lay.conteudo.w : o()));
  trocar(HTMLElement.prototype, "offsetHeight", (el, o) => (ehConteudo(el) ? lay.conteudo.h : o()));
  originais.push([Element.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect")]);
  const origRect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const chave = this.getAttribute("data-mural-ancora");
    if (chave) {
      lay.medidas++;
      const a = lay.ancoras.get(`${this.getAttribute("data-mural-tipo")}|${chave}`);
      if (a) return comoRect(a);
    }
    if (!ehAlvo(this)) return origRect.call(this);
    return comoRect({ left: 0, top: 0, width: lay.tela.w, height: lay.tela.h });
  };
}
function desinstalarLayout() {
  for (const [proto, nome, d] of originais.reverse()) { if (d) Object.defineProperty(proto, nome, d); else delete (proto as any)[nome]; }
  originais.length = 0;
}

// ── harness ──
let root: Root | null = null;
let container: HTMLElement | null = null;
const pecas = { destinoValido: vi.fn<(k: string, pecaId?: string) => boolean>(), aoSoltar: vi.fn<(id: string, k: string) => void>(), aoAvisar: vi.fn<(p: string) => void>() };
const CTX_EDITOR = { pendentes: new Set<string>(), resultados: new Map<string, "aprovado" | "recusado">(), podePedir: true };
const CTX_LEITOR = { pendentes: new Set<string>(), resultados: new Map<string, "aprovado" | "recusado">(), podePedir: false };
function montar(o: { leitor?: boolean; faixas?: typeof FAIXAS } = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props = { estado: "pronto", faixas: o.faixas ?? FAIXAS, mostrarDatas: true, chavePref: CHAVE, pecas: o.leitor ? undefined : pecas, onAbrirPeca: () => {}, onTentarDeNovo: () => {} };
  const quadro = createElement(MuralQuadro as any, props) as ReactElement;
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(MuralTrocaContext.Provider, { value: o.leitor ? CTX_LEITOR : CTX_EDITOR }, quadro))); });
}
const alvo = () => container!.querySelector('[data-testid="mural-quadro"]') as HTMLElement;
const conteudo = () => container!.querySelector('[data-testid="mural-conteudo"]') as HTMLElement;
const peca = (id = "k1") => container!.querySelector(`button[data-mural-peca="${id}"]`) as HTMLButtonElement;
const botao = (rotulo: string) => container!.querySelector(`[aria-label="${rotulo}"]`) as HTMLButtonElement;
const camada = () => container!.querySelector("[data-cursores-ao-vivo]") as HTMLElement | null;
const seta = (chave: string) => container!.querySelector(`[data-cursor-ao-vivo="${chave}"]`) as HTMLElement | null;
function vista() {
  const r = /^translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) scale\(([\d.e-]+)\)$/.exec(conteudo().style.transform);
  if (!r) throw new Error(`transform inesperado: "${conteudo().style.transform}"`);
  return { zoom: Number(r[3]), x: Number(r[1]), y: Number(r[2]) };
}
/** Põe a faixa e o painel no lugar certo da TELA para a vista de AGORA (o medidor converte de volta para o quadro). */
function ancorarFaixaEPainel() {
  const v = vista();
  const naTela = (q: { x: number; y: number; w: number; h: number }) => ({ left: v.x + q.x * v.zoom, top: v.y + q.y * v.zoom, width: q.w * v.zoom, height: q.h * v.zoom });
  lay.ancoras.set("faixa|faixa:id:c1", naTela(FAIXA_Q));
  lay.ancoras.set("painel|sub:s1", naTela(PAINEL_Q));
}
function ponteiro(el: Element, tipo: "pointerdown" | "pointermove" | "pointerup" | "pointerleave", x: number, y: number, init: Record<string, unknown> = {}) {
  act(() => {
    const buttons = tipo === "pointerup" || tipo === "pointerleave" ? 0 : 1;
    el.dispatchEvent(new PointerEvent(tipo, { bubbles: tipo !== "pointerleave", cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons, isPrimary: true, clientX: x, clientY: y, ...init }));
  });
}
/** Muda o que o hook (falso) devolve, como um canal faria: só quem chama o hook redesenha. */
function presenca(novo: { cursores?: CursorRemoto[]; outros?: number }) {
  m.estado = { ...m.estado, ...novo };
  act(() => { for (const f of [...m.ouvintes]) f(); });
}
const ANA: CursorRemoto = { chave: "u2::a1", userId: "u2", nome: "Ana Souza", ancora: { chave: "sub:s1", dx: 20, dy: 30 }, visto: 0 };
/** Com a vista guardada aplicada: alguém entra no Mural (o medidor liga) e a faixa e o painel já estão no lugar. */
function montarComCompanhia(cursores: CursorRemoto[] = [], o: { leitor?: boolean } = {}) {
  montar(o);
  ancorarFaixaEPainel();
  presenca({ outros: 1, cursores });
}

beforeEach(() => {
  instalarLayout();
  (globalThis as any).IntersectionObserver = IOFalso;
  for (const k of Object.keys(m.pref)) delete m.pref[k];
  m.pref[CHAVE] = VISTA_GUARDADA;
  m.tenant.tenantId = "loja-1";
  m.estado = { cursores: [], outros: 0 };
  m.ouvintes.clear();
  m.canais.length = 0;
  m.mover.mockReset();
  m.rendersCursores = 0; m.rendersQuadro = 0; m.rendersFaixa = 0; m.rendersPeca = 0;
  lay.tela = { w: 1000, h: 600 }; lay.conteudo = { w: 3000, h: 500 }; lay.ancoras.clear(); lay.medidas = 0;
  pecas.destinoValido.mockReset().mockReturnValue(true);
  pecas.aoSoltar.mockReset(); pecas.aoAvisar.mockReset();
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.innerHTML = "";
  desinstalarLayout();
});

describe("Mural — setas ao vivo: onde o quadro monta a presença", () => {
  it("o hook é chamado por um filho montado DENTRO do conteúdo do zoom, com o canal da loja (um por loja, não por filtro)", () => {
    montar();
    expect(m.canais.length).toBeGreaterThan(0);
    expect(new Set(m.canais)).toEqual(new Set(["colab-cursor:mural:loja-1"]));
    expect(vista()).toEqual({ zoom: 0.5, x: 40, y: 20 });   // a vista guardada foi aplicada: o fixture vale
  });

  it("a loja ainda não resolvida (sem tenantId) desliga o canal: o hook recebe null", () => {
    m.tenant.tenantId = null;
    montar();
    expect(new Set(m.canais)).toEqual(new Set([null]));
  });

  it("a camada das setas fica dentro do conteúdo que recebe o zoom e não pega o ponteiro (a seta anda com o quadro)", () => {
    montarComCompanhia([ANA]);
    expect(camada()).not.toBeNull();
    expect(conteudo().contains(camada())).toBe(true);
    expect(camada()!.className).toContain("pointer-events-none");
    expect(camada()!.getAttribute("aria-hidden")).toBe("true");
  });

  it("sem ninguém na presença não há camada nenhuma no quadro", () => {
    montar();
    expect(camada()).toBeNull();
  });

  it("o leitor (quem só vê o Planejamento) também vê as setas e também aparece", () => {
    montarComCompanhia([ANA], { leitor: true });
    expect(seta("u2::a1")).not.toBeNull();
    ponteiro(alvo(), "pointermove", 340, 120);
    expect(m.mover).toHaveBeenCalledTimes(1);
  });
});

describe("Mural — setas ao vivo: a seta dos outros", () => {
  it("fica no canto do painel + o deslocamento (coordenadas do quadro), com 1/zoom de escala para ter o mesmo tamanho na tela", () => {
    montarComCompanhia([ANA]);
    // painel (100, 50) + (20, 30); zoom 50% = escala 2
    expect(seta("u2::a1")!.style.transform).toBe("translate(120px, 80px) scale(2)");
    expect(seta("u2::a1")!.textContent).toContain("Ana Souza");
  });

  it("a seta de quem está na faixa (fora dos painéis) fica no canto da faixa + o deslocamento", () => {
    montarComCompanhia([{ ...ANA, ancora: { chave: "faixa:id:c1", dx: 1800, dy: 100 } }]);
    expect(seta("u2::a1")!.style.transform).toBe("translate(1800px, 100px) scale(2)");
  });

  it("âncora que não está neste quadro (outra coleção, filtro diferente) não desenha nada e não quebra", () => {
    montarComCompanhia([{ ...ANA, ancora: { chave: "sub:outra", dx: 5, dy: 5 } }, { ...ANA, chave: "u3::a1", userId: "u3", nome: "Beto" }]);
    expect(seta("u2::a1")).toBeNull();
    expect(seta("u3::a1")).not.toBeNull();
  });

  it("zoom: a seta continua colada no painel e do mesmo tamanho na tela (a escala é 1/zoom do quadro)", () => {
    montarComCompanhia([ANA]);
    act(() => { botao("Aproximar").click(); });
    const zoom = vista().zoom;
    expect(zoom).toBeGreaterThan(0.5);
    expect(seta("u2::a1")!.style.transform).toBe(`translate(120px, 80px) scale(${Math.round((1 / zoom) * 1000) / 1000})`);
  });

  it("a seta anda quando a pessoa mexe (posição nova = lugar novo) sem refazer a camada", () => {
    montarComCompanhia([ANA]);
    presenca({ cursores: [{ ...ANA, ancora: { chave: "sub:s1", dx: 200, dy: 60 } }] });
    expect(seta("u2::a1")!.style.transform).toBe("translate(300px, 110px) scale(2)");
  });
});

describe("Mural — setas ao vivo: a minha posição vai para os outros", () => {
  it("mouse no painel: manda a âncora do painel com o deslocamento em coordenadas do QUADRO (zoom 50% e quadro deslocado)", () => {
    montarComCompanhia();
    // tela (340, 120) → quadro ((340 − 40) / 0,5 ; (120 − 20) / 0,5) = (600, 200) → painel (100, 50) + (500, 150)
    ponteiro(alvo(), "pointermove", 340, 120);
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "sub:s1", dx: 500, dy: 150 });
  });

  it("mouse na faixa fora dos painéis: manda a âncora da faixa", () => {
    montarComCompanhia();
    // tela (940, 70) → quadro (1800, 100): dentro da faixa, depois do painel (que termina em 1600)
    ponteiro(alvo(), "pointermove", 940, 70);
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "faixa:id:c1", dx: 1800, dy: 100 });
  });

  it("usa a vista de AGORA: depois de aproximar o ponto do quadro sob o mesmo mouse é outro", () => {
    montarComCompanhia();
    act(() => { botao("Aproximar").click(); });
    const v = vista();
    expect(v.zoom).toBeGreaterThan(0.5);
    ponteiro(alvo(), "pointermove", 340, 120);
    const esperado = { dx: (340 - v.x) / v.zoom - PAINEL_Q.x, dy: (120 - v.y) / v.zoom - PAINEL_Q.y };
    const chamada = m.mover.mock.lastCall![0] as { chave: string; dx: number; dy: number };
    expect(chamada.chave).toBe("sub:s1");
    expect(chamada.dx).toBeCloseTo(esperado.dx, 6);
    expect(chamada.dy).toBeCloseTo(esperado.dy, 6);
  });

  it("o mouse sobre uma peça (o evento sobe do filho) conta do mesmo jeito", () => {
    montarComCompanhia();
    ponteiro(peca("k1"), "pointermove", 340, 120);
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "sub:s1", dx: 500, dy: 150 });
  });

  it("o que sai daqui passa pela validação de quem recebe (`lerAncora`): chave com espaço e acento (coleção só em texto) e deslocamento fracionário na casa dos milhares", () => {
    montar({ faixas: FAIXAS_COM_TEXTO });
    expect(FAIXAS_COM_TEXTO.map((f) => f.chave)).toContain("txt:Verão 26");
    // a faixa do texto fica abaixo da primeira (quadro y 520 a 1000, largura 3000); o quadro é medido quando alguém entra
    const v = vista();
    const naTela = (q: { x: number; y: number; w: number; h: number }) => ({ left: v.x + q.x * v.zoom, top: v.y + q.y * v.zoom, width: q.w * v.zoom, height: q.h * v.zoom });
    lay.ancoras.set("faixa|faixa:id:c1", naTela(FAIXA_Q));
    lay.ancoras.set("faixa|faixa:txt:Verão 26", naTela({ x: 0, y: 520, w: 3000, h: 480 }));
    presenca({ outros: 1 });
    // tela (x, y) → quadro ((x − 40) / 0,5 ; (y − 20) / 0,5) = (1799,5 ; 700,25)
    ponteiro(alvo(), "pointermove", 939.75, 370.125);
    const enviada = m.mover.mock.lastCall![0] as { chave: string; dx: number; dy: number };
    expect(enviada.chave).toBe("faixa:txt:Verão 26");
    expect(enviada.dx).toBeCloseTo(1799.5, 6);
    expect(enviada.dy).toBeCloseTo(180.25, 6);
    // pela rede: JSON de ida e volta
    expect(lerAncora(JSON.parse(JSON.stringify(enviada)))).toEqual(enviada);
  });

  it("o mouse no fundo do quadro, fora de qualquer faixa, manda null (a seta some para os outros)", () => {
    montarComCompanhia();
    // tela (340, 370) → quadro (600, 700): abaixo da faixa (que termina em 500)
    ponteiro(alvo(), "pointermove", 340, 370);
    expect(m.mover).toHaveBeenLastCalledWith(null);
  });

  it("o ponteiro fora da janela (a captura do arrasto o leva para longe) manda null", () => {
    montarComCompanhia();
    for (const [x, y] of [[1200, 120], [-30, 120], [340, 700], [340, -10]]) {
      m.mover.mockClear();
      ponteiro(alvo(), "pointermove", x, y);
      expect(m.mover, `(${x}, ${y})`).toHaveBeenLastCalledWith(null);
    }
  });

  it("o ponteiro saindo da janela (pointerleave) manda null", () => {
    montarComCompanhia();
    ponteiro(alvo(), "pointermove", 340, 120);
    ponteiro(alvo(), "pointerleave", 1200, 120);
    expect(m.mover).toHaveBeenLastCalledWith(null);
  });

  it("dedo (toque) não manda posição: ele arrasta o quadro, não aponta; a caneta e o mouse mandam", () => {
    montarComCompanhia();
    ponteiro(alvo(), "pointermove", 340, 120, { pointerType: "touch" });
    expect(m.mover).not.toHaveBeenCalled();
    ponteiro(alvo(), "pointermove", 340, 120, { pointerType: "pen" });
    expect(m.mover).toHaveBeenCalledTimes(1);
  });

  it("sozinho no Mural (ninguém mais na presença) nada é calculado: nem o quadro é medido, nem a posição é enviada", () => {
    montar();
    ancorarFaixaEPainel();
    ponteiro(alvo(), "pointermove", 340, 120);
    ponteiro(alvo(), "pointerleave", 1200, 120);
    expect(m.mover).not.toHaveBeenCalled();
    expect(lay.medidas).toBe(0);
  });

  it("alguém entra no Mural: o quadro é medido na hora; todos saem: a medida e o envio param", () => {
    montar();
    ancorarFaixaEPainel();
    presenca({ outros: 1 });
    expect(lay.medidas).toBeGreaterThan(0);
    ponteiro(alvo(), "pointermove", 340, 120);
    expect(m.mover).toHaveBeenCalledTimes(1);
    presenca({ outros: 0 });
    m.mover.mockClear();
    ponteiro(alvo(), "pointermove", 340, 120);
    expect(m.mover).not.toHaveBeenCalled();
  });

  it("o ouvinte só LÊ: arrastar o quadro com a presença montada continua movendo a vista, e o gesto não é engolido", () => {
    montarComCompanhia();
    const antes = vista();
    ponteiro(alvo(), "pointerdown", 500, 300);
    ponteiro(alvo(), "pointermove", 560, 340);
    ponteiro(alvo(), "pointermove", 600, 360);
    ponteiro(alvo(), "pointerup", 600, 360);
    const depois = vista();
    expect(depois.zoom).toBe(antes.zoom);
    expect(depois.x - antes.x).toBe(100);
    expect(depois.y - antes.y).toBe(60);
    expect(m.mover).toHaveBeenCalled();
  });

  // Correção 1 da 13L: o ouvinte das setas tem de ler a vista JÁ atualizada pelo gesto do quadro (o do `useVistaQuadro`, na janela), não a do passo anterior.
  it("arrastar o quadro: o ponto do quadro sob o mouse não muda, então o que sai é SEMPRE a mesma âncora (a vista de AGORA, não a do passo anterior)", () => {
    montarComCompanhia();
    ponteiro(alvo(), "pointerdown", 500, 150);   // vista {0,5; 40; 20} → quadro (920, 260) → painel s1 { dx 820, dy 210 }
    const enviadas: unknown[] = [];
    for (const [x, y] of [[560, 190], [620, 230], [640, 240]]) {
      m.mover.mockClear();
      ponteiro(alvo(), "pointermove", x, y);
      expect(m.mover, `(${x}, ${y})`).toHaveBeenCalledTimes(1);
      enviadas.push(m.mover.mock.lastCall![0]);
    }
    ponteiro(alvo(), "pointerup", 640, 240);
    // o quadro andou junto com o mouse (a vista mudou) e a posição do conteúdo sob ele ficou onde estava
    expect(vista().x).toBe(40 + 140);
    expect(vista().y).toBe(20 + 90);
    expect(enviadas).toEqual([{ chave: "sub:s1", dx: 820, dy: 210 }, { chave: "sub:s1", dx: 820, dy: 210 }, { chave: "sub:s1", dx: 820, dy: 210 }]);
  });

  it("o ponteiro na barra de ferramentas (irmã da janela, dentro da caixa) conta como FORA do quadro: a seta some para os outros, sem tocar no gesto", () => {
    montarComCompanhia();
    ponteiro(alvo(), "pointermove", 340, 120);
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "sub:s1", dx: 500, dy: 150 });
    const antes = vista();
    ponteiro(botao("Aproximar"), "pointermove", 340, 120);
    expect(m.mover).toHaveBeenLastCalledWith(null);
    expect(vista()).toEqual(antes);
  });

  it("o ouvinte sai junto com o quadro: depois de fechar o quadro nenhum movimento chega ao hook", () => {
    montarComCompanhia();
    const janela = alvo();
    act(() => { root!.unmount(); });
    root = null;
    m.mover.mockClear();
    janela.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, pointerType: "mouse", clientX: 340, clientY: 120 }));
    expect(m.mover).not.toHaveBeenCalled();
  });
});

describe("Mural — setas ao vivo: só quem mexe com as setas é redesenhado", () => {
  it("mudar as setas (entrar, mexer, sair) redesenha só o filho: nem o quadro com zoom, nem as faixas, nem as peças", () => {
    montarComCompanhia([ANA]);
    const antes = { quadro: m.rendersQuadro, faixa: m.rendersFaixa, peca: m.rendersPeca, cursores: m.rendersCursores };
    expect(antes.faixa).toBeGreaterThan(0);   // o contador conta de verdade
    expect(antes.peca).toBeGreaterThan(0);
    for (let i = 1; i <= 5; i++) presenca({ cursores: [{ ...ANA, ancora: { chave: "sub:s1", dx: 20 + i * 40, dy: 30 } }, { ...ANA, chave: "u3::a1", userId: "u3", nome: "Beto" }] });
    presenca({ cursores: [], outros: 0 });
    expect(m.rendersCursores).toBeGreaterThan(antes.cursores);   // o filho redesenhou (a mudança chegou)
    expect(m.rendersQuadro).toBe(antes.quadro);                  // o quadro com zoom NÃO
    expect(m.rendersFaixa).toBe(antes.faixa);
    expect(m.rendersPeca).toBe(antes.peca);
  });

  it("mexer o mouse no quadro (mandar a posição) não redesenha nada", () => {
    montarComCompanhia([ANA]);
    const antes = { quadro: m.rendersQuadro, faixa: m.rendersFaixa, peca: m.rendersPeca, cursores: m.rendersCursores };
    for (let i = 0; i < 20; i++) ponteiro(alvo(), "pointermove", 300 + i * 10, 120);
    expect(m.mover).toHaveBeenCalledTimes(20);
    expect({ quadro: m.rendersQuadro, faixa: m.rendersFaixa, peca: m.rendersPeca, cursores: m.rendersCursores }).toEqual(antes);
  });
});
