// @vitest-environment happy-dom
// Mural — Task 12L (pedido do dono, 23/dez: "no modo tela cheia, a legenda some, a legenda deve ficar como um header fixo"): com o quadro em TELA CHEIA a legenda aparece como uma faixa FIXA no alto da caixa (a MESMA `MuralLegenda`),
// antes da área do quadro; a janela fica com o resto da altura (então "Tudo" e o centro do zoom, que medem a janela, usam a altura útil). A faixa é irmã da janela que recebe os gestos: não rola, não se aproxima nem se afasta,
// não começa arrasto do quadro e não cola adesivo. Fora da tela cheia ela não existe (quem mostra a legenda é o cabeçalho da página: nunca aparece duas vezes; essa conta com a página inteira está em `mural-quadro-render.test.ts`).
// O happy-dom não tem layout: a tela (1000 × 600) vem de `lay` e o canto de cada painel/faixa de `lay.ancoras` (molde de `mural-adesivos-tela.test.ts`). ⚠️ `.test.ts` + `createElement`, sem testing-library.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo usam o Supabase (canal Realtime): aqui a presença é inerte.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

const m = vi.hoisted(() => ({
  pref: {} as Record<string, string[]>,
  auth: { user: { id: "u1" } as { id: string } | null, isTenantAdmin: false, isSuperAdmin: false },
  salvar: vi.fn(),
  excluir: vi.fn(),
  redimensionar: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("@tanstack/react-router", async (orig) => ({ ...(await orig<typeof import("@tanstack/react-router")>()), useBlocker: () => ({ status: "idle" }) }));
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: (_s: string, _t: string, key: string, initial: string[]) => [m.pref[key] ?? initial, () => {}] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ ...m.auth, canView: () => true, canEdit: () => true, session: null, loading: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }) }));
vi.mock("@/hooks/useMuralAcoes", () => ({
  useMuralAcoes: () => ({
    salvarAdesivo: { mutateAsync: m.salvar, isPending: false },
    excluirAdesivo: { mutateAsync: m.excluir, isPending: false },
    redimensionarAdesivo: { mutateAsync: m.redimensionar, isPending: false },
  }),
}));

class IOFalso {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

const { MuralQuadro } = await import("@/components/mural/MuralQuadro");
const { MuralLegenda } = await import("@/components/mural/MuralCabecalho");
const { MuralAdesivosHost } = await import("@/components/mural/MuralAdesivosHost");
const { MuralTrocaContext } = await import("@/components/mural/mural-troca-contexto");

// ── fixtures: uma coleção (c1) com a subcoleção s1 e 2 peças ──
const COLECAO: MuralColecao = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB: MuralSubcolecao = { id: "s1", colecaoId: "c1", nome: "Fall 1", ordem: 1, semanas: ["1", "2"], datas: { "1": "2026-02-18", "2": "2026-03-04" }, dataPadrao: null };
function card(over: Partial<MuralCard> = {}): MuralCard {
  return {
    id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: "a1",
    reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: { fotos_modelo: ["loja/lis.jpg"] }, fotosReferencia: [], ...over,
  };
}
const entrada: EntradaMural = { colecoes: [COLECAO], subcolecoes: [SUB], cards: [card(), card({ id: "k2", ref: "2000", semana: "2" })], vagas: [], artigos: { a1: "Viscose Lisa" }, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false };
const FAIXAS = organizarMural(entrada);
const CHAVE = "vista:id:c1";

// ── layout falso: tela 1000 × 600, conteúdo 3000 × 500 ──
const lay = {
  tela: { w: 1000, h: 600 }, conteudo: { w: 3000, h: 500 },
  ancoras: new Map<string, { left: number; top: number; width: number; height: number }>(),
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
    if (chave) { const a = lay.ancoras.get(`${this.getAttribute("data-mural-tipo")}|${chave}`); if (a) return comoRect(a); }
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
const CTX_EDITOR = { pendentes: new Set<string>(), resultados: new Map<string, "aprovado" | "recusado">(), podePedir: true };
function arvore(): ReactElement {
  const quadro = createElement(MuralQuadro as any, { estado: "pronto", faixas: FAIXAS, mostrarDatas: true, chavePref: CHAVE, onTentarDeNovo: () => {} });
  const host = createElement(MuralAdesivosHost, { adesivos: [], podeEditar: true }, quadro);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return createElement(QueryClientProvider, { client: qc }, createElement(MuralTrocaContext.Provider, { value: CTX_EDITOR }, host));
}
function montar() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => { root!.render(arvore()); });
}
const caixa = () => container!.querySelector<HTMLElement>("[data-mural-caixa]")!;
const area = () => container!.querySelector<HTMLElement>("[data-mural-area]")!;
const alvo = () => container!.querySelector<HTMLElement>('[data-testid="mural-quadro"]')!;
const conteudo = () => container!.querySelector<HTMLElement>('[data-testid="mural-conteudo"]')!;
const sombra = () => container!.querySelector<HTMLElement>('[data-testid="mural-sombra"]')!;
const barra = () => container!.querySelector<HTMLElement>('[role="toolbar"]')!;
const legendaFixa = () => container!.querySelector<HTMLElement>("[data-mural-legenda-fixa]");
const botao = (rotulo: string) => container!.querySelector<HTMLButtonElement>(`[aria-label="${rotulo}"]`)!;
const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]');
const telaCheia = () => act(() => { (botao("Tela cheia") ?? botao("Sair da tela cheia")).click(); });
function vista() {
  const r = /^translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) scale\(([\d.e-]+)\)$/.exec(conteudo().style.transform);
  if (!r) throw new Error(`transform inesperado: "${conteudo().style.transform}"`);
  return { zoom: Number(r[3]), x: Number(r[1]), y: Number(r[2]) };
}
function ponteiro(el: Element, tipo: "pointerdown" | "pointermove" | "pointerup", x: number, y: number) {
  act(() => {
    el.dispatchEvent(new PointerEvent(tipo, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: tipo === "pointerup" ? 0 : 1, isPrimary: true, clientX: x, clientY: y }));
  });
}
function clicar(el: Element, x = 0, y = 0) {
  const e = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y });
  act(() => { el.dispatchEvent(e); });
  return e;
}
function roda(el: Element, init: { deltaY: number; ctrlKey?: boolean }) {
  const e = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: init.deltaY });
  // o WheelEvent do happy-dom não tem clientX/clientY nem ctrlKey: põe na instância (como `mural-vista.test.ts`)
  Object.defineProperties(e, { clientX: { value: 500 }, clientY: { value: 300 }, ctrlKey: { value: !!init.ctrlKey }, metaKey: { value: false }, shiftKey: { value: false } });
  act(() => { el.dispatchEvent(e); });
  return e;
}
/** O ponto do QUADRO que está no centro da janela, para a vista de agora e a altura útil de agora. */
const centroDoQuadro = () => { const v = vista(); return { x: (lay.tela.w / 2 - v.x) / v.zoom, y: (lay.tela.h / 2 - v.y) / v.zoom }; };

beforeEach(() => {
  instalarLayout();
  (globalThis as any).IntersectionObserver = IOFalso;
  Object.defineProperty(document.documentElement, "requestFullscreen", { configurable: true, writable: true, value: undefined }); // sem tela cheia do navegador (iPhone): só a caixa ocupa a janela
  m.pref[CHAVE] = ["1", "0", "0"];
  m.auth.user = { id: "u1" }; m.auth.isTenantAdmin = false; m.auth.isSuperAdmin = false;
  m.salvar.mockReset().mockResolvedValue({ id: "a1", rev: 2 });
  for (const f of Object.values(m.toast)) f.mockReset();
  lay.tela = { w: 1000, h: 600 }; lay.conteudo = { w: 3000, h: 500 }; lay.ancoras.clear();
  lay.ancoras.set("faixa|faixa:id:c1", { left: 0, top: 0, width: 3000, height: 500 });
  lay.ancoras.set("painel|sub:s1", { left: 100, top: 50, width: 1500, height: 400 });
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.innerHTML = "";
  delete (document.documentElement as any).requestFullscreen;
  desinstalarLayout();
});

describe("Mural — legenda fixa na tela cheia (Task 12L)", () => {
  it("FORA da tela cheia o quadro não desenha legenda nenhuma (quem mostra é o cabeçalho da página: nunca aparece duas vezes)", () => {
    montar();
    expect(caixa().getAttribute("data-tela-cheia")).toBe("false");
    expect(legendaFixa()).toBeNull();
    expect(caixa().querySelectorAll("[data-mural-legenda]").length).toBe(0);
    expect(caixa().firstElementChild).toBe(area()); // a janela, a sombra e a barra moram na área; sem faixa antes dela
    expect(caixa().className).not.toContain("flex-col");
  });

  it("em TELA CHEIA a legenda é a PRIMEIRA coisa da caixa, antes da área do quadro, numa faixa de topo que não encolhe", () => {
    montar();
    telaCheia();
    expect(caixa().getAttribute("data-tela-cheia")).toBe("true");
    const faixa = legendaFixa()!;
    expect(faixa).not.toBeNull();
    expect(caixa().firstElementChild).toBe(faixa);
    expect(faixa.parentElement).toBe(caixa());
    expect(faixa.compareDocumentPosition(area()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // antes do quadro
    const classes = faixa.className.split(/\s+/);
    expect(classes).toContain("shrink-0");          // a faixa não é espremida quando o quadro pede altura
    expect(classes).not.toContain("absolute");      // está no fluxo: empurra o quadro para baixo em vez de tapá-lo
    expect(classes).not.toContain("fixed");
    expect(classes).toContain("touch-none");        // no tablet o dedo na faixa não rola a página de trás nem aproxima a página (a janela do quadro também é touch-none)
    expect(classes).toContain("select-none");
    for (const c of ["fixed", "inset-0", "flex", "flex-col", "z-40"]) expect(caixa().className.split(/\s+/)).toContain(c); // a caixa em coluna: faixa em cima, área embaixo
    expect(faixa.hasAttribute("data-mural-legenda")).toBe(true);
  });

  it("é a MESMA legenda (mesmas amostras e textos, uma vez só): o texto bate com o do componente solto e nada é repetido", () => {
    montar();
    telaCheia();
    const solta = document.createElement("div");
    document.body.appendChild(solta);
    const r2 = createRoot(solta);
    act(() => { r2.render(createElement(MuralLegenda)); });
    const original = solta.querySelector<HTMLElement>("[data-mural-legenda]")!;
    const faixa = legendaFixa()!;
    expect(faixa.textContent).toBe(original.textContent);
    expect(Array.from(faixa.querySelectorAll("[data-mural-legenda-item]")).map((e) => e.getAttribute("data-mural-legenda-item"))).toEqual(["pedido", "aprovada", "recusada", "lacrada", "vaga"]);
    expect(faixa.querySelectorAll("[data-mural-legenda-amostra]").length).toBe(original.querySelectorAll("[data-mural-legenda-amostra]").length);
    for (const id of ["pedido", "aprovada", "recusada", "lacrada", "vaga"]) {
      expect(faixa.querySelector(`[data-mural-legenda-item="${id}"] [data-mural-legenda-amostra]`)!.className).toBe(original.querySelector(`[data-mural-legenda-item="${id}"] [data-mural-legenda-amostra]`)!.className);
    }
    expect(caixa().querySelectorAll("[data-mural-legenda]").length).toBe(1); // uma legenda só dentro da caixa
    act(() => { r2.unmount(); });
    solta.remove();
  });

  it("a faixa fica FORA da janela dos gestos, do quadro que recebe o zoom e da sombra: não rola nem muda de tamanho com o zoom", () => {
    montar();
    telaCheia();
    const faixa = legendaFixa()!;
    expect(alvo().contains(faixa)).toBe(false);
    expect(conteudo().contains(faixa)).toBe(false);
    expect(area().contains(faixa)).toBe(false);
    expect(faixa.contains(alvo())).toBe(false);
    expect(faixa.style.transform).toBe("");
    const antes = faixa.outerHTML;
    act(() => { botao("Aproximar").click(); });
    act(() => { botao("Aproximar").click(); });
    roda(alvo(), { deltaY: -120, ctrlKey: true });
    roda(alvo(), { deltaY: 200 });
    expect(vista().zoom).toBeGreaterThan(1);
    expect(legendaFixa()!.outerHTML).toBe(antes); // nada do que o zoom e a rolagem fazem toca na faixa
  });

  it("a área do quadro ocupa o que sobra da altura (flex-1, min-h-0) e a janela, a sombra e a barra continuam presas a ELA, abaixo da faixa", () => {
    montar();
    telaCheia();
    const classes = area().className.split(/\s+/);
    for (const c of ["relative", "flex-1", "min-h-0"]) expect(classes).toContain(c);
    expect(alvo().parentElement).toBe(area());
    expect(sombra().parentElement).toBe(area()); // as coordenadas do clone da peça arrastada partem do canto da janela: a sombra tem de ser da área, não da caixa
    expect(barra().parentElement).toBe(area());  // a barra (Mover, zoom, Tudo, Tela cheia) segue no canto da janela, visível, e não por cima da legenda
    expect(legendaFixa()!.contains(barra())).toBe(false);
    expect(alvo().className).toContain("h-full");
    expect(botao("Sair da tela cheia")).not.toBeNull();
  });

  it("sair da tela cheia tira a faixa e NÃO refaz o quadro: a janela e as peças são os mesmos elementos, a vista não muda", () => {
    montar();
    const janela = alvo(), peca = container!.querySelector("button[data-mural-peca]")!, areaAntes = area();
    act(() => { botao("Aproximar").click(); });
    const antes = vista();
    telaCheia();
    expect(legendaFixa()).not.toBeNull();
    expect(alvo()).toBe(janela);
    expect(container!.querySelector("button[data-mural-peca]")).toBe(peca);
    expect(area()).toBe(areaAntes);
    expect(vista()).toEqual(antes);
    telaCheia();
    expect(legendaFixa()).toBeNull();
    expect(alvo()).toBe(janela);
    expect(container!.querySelector("button[data-mural-peca]")).toBe(peca);
    expect(vista()).toEqual(antes);
    expect(caixa().className).not.toContain("fixed");
  });
});

describe("Mural — a faixa da legenda não é quadro (gestos)", () => {
  it("controle: arrastar na JANELA move o quadro; arrastar sobre a FAIXA da legenda não move (nem sobra gesto preso)", () => {
    montar();
    telaCheia();
    ponteiro(alvo(), "pointerdown", 500, 300);
    ponteiro(alvo(), "pointermove", 560, 330);
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 30 }); // o controle: o mesmo gesto, na janela, anda
    ponteiro(alvo(), "pointerup", 560, 330);

    const antes = vista();
    ponteiro(legendaFixa()!, "pointerdown", 500, 20);
    ponteiro(legendaFixa()!, "pointermove", 640, 90);
    ponteiro(legendaFixa()!, "pointerup", 640, 90);
    expect(vista()).toEqual(antes);
    expect(alvo().className).not.toContain("cursor-grabbing");
    // e a janela segue arrastável depois (nada ficou preso)
    ponteiro(alvo(), "pointerdown", 500, 300);
    ponteiro(alvo(), "pointermove", 520, 300);
    expect(vista().x).toBe(antes.x + 20);
    ponteiro(alvo(), "pointerup", 520, 300);
  });

  it("controle: Ctrl + roda na JANELA aproxima; na FAIXA não muda o zoom do quadro", () => {
    montar();
    telaCheia();
    const e = roda(alvo(), { deltaY: -120, ctrlKey: true });
    expect(e.defaultPrevented).toBe(true);
    const depois = vista();
    expect(depois.zoom).toBeGreaterThan(1);
    roda(legendaFixa()!, { deltaY: -120, ctrlKey: true });
    roda(legendaFixa()!, { deltaY: 300 });
    expect(vista()).toEqual(depois);
  });

  it("com a ferramenta Adesivo ligada, clicar na JANELA cola (abre 'Novo adesivo'); clicar na FAIXA da legenda não cola, não abre nada e a ferramenta continua ligada", () => {
    montar();
    telaCheia();
    act(() => { botao("Adesivo: clique no quadro para colar").click(); });
    expect(botao("Adesivo: clique no quadro para colar").getAttribute("aria-pressed")).toBe("true");
    const naFaixa = clicar(legendaFixa()!, 400, 20);
    expect(naFaixa.defaultPrevented).toBe(false);
    expect(dialogo()).toBeNull();
    expect(m.salvar).not.toHaveBeenCalled();
    expect(botao("Adesivo: clique no quadro para colar").getAttribute("aria-pressed")).toBe("true");
    const texto = legendaFixa()!.querySelector("[data-mural-legenda-item]")!;
    clicar(texto, 400, 20); // e sobre um item da legenda também
    expect(dialogo()).toBeNull();
    // o controle: o mesmo clique no quadro cola (o diálogo do adesivo novo abre)
    const naJanela = clicar(alvo(), 400, 200);
    expect(naJanela.defaultPrevented).toBe(true);
    expect(dialogo()!.textContent).toContain("Novo adesivo");
  });
});

describe("Mural — 'Tudo' e o centro do zoom usam a altura ÚTIL da janela (sem a faixa)", () => {
  it("'Tudo' cabe o quadro na altura que a janela tem em tela cheia (menor que a da caixa): quanto menor a janela, menor o zoom, e o quadro fica centrado nela", () => {
    montar();
    // sem tela cheia: a janela tem 600 de altura; o quadro (3000 × 500) é limitado pela largura (1000)
    act(() => { botao("Ver o quadro inteiro").click(); });
    const cheiaDaCaixa = vista();
    telaCheia();
    lay.tela = { w: 1000, h: 140 }; // em tela cheia a faixa ocupa o alto: a janela só tem 140 de altura útil
    act(() => { botao("Ver o quadro inteiro").click(); });
    const util = vista();
    expect(util.zoom).toBeLessThan(cheiaDaCaixa.zoom); // agora é a ALTURA que limita
    expect(util.zoom * lay.conteudo.h).toBeLessThanOrEqual(lay.tela.h);
    expect(util.y).toBeCloseTo((lay.tela.h - lay.conteudo.h * util.zoom) / 2, 5); // centrado na janela útil, não na caixa
  });

  it("aproximar e afastar prendem o ponto do CENTRO da janela útil (o ponto que estava no centro continua no centro)", () => {
    montar();
    telaCheia();
    lay.tela = { w: 1000, h: 440 };
    act(() => { botao("Ver o quadro inteiro").click(); });
    const antes = centroDoQuadro();
    act(() => { botao("Aproximar").click(); });
    const aproximado = centroDoQuadro();
    expect(aproximado.x).toBeCloseTo(antes.x, 3);
    expect(aproximado.y).toBeCloseTo(antes.y, 3);
    act(() => { botao("Afastar").click(); });
    expect(centroDoQuadro().y).toBeCloseTo(antes.y, 3);
  });
});
