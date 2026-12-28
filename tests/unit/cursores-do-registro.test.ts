// @vitest-environment happy-dom
// Setas ao vivo nas telas de trabalho conjunto (Deploy E, parte e, Tarefa 2) — `CursoresDoRegistro`: liga o hook (`useCursoresAoVivo`), a âncora de DOM (`@/lib/colab/ancora-dom`) e o desenho (`CursoresAoVivo`)
// a UM registro. O componente é desenhado de verdade (react-dom/client + happy-dom, molde de `mural-cursores.test.ts`). Só o HOOK da presença é trocado por um espião com estado controlável (o de verdade abre canal no
// Supabase; a lógica dele está em `use-cursores-ao-vivo.test.ts`) e `useEhCelular` por um interruptor. O espião NÃO imita o hook ao pé da letra de propósito: devolve o estado mesmo com `canal: null`, para provar que é o
// COMPONENTE que não escuta nem desenha sem canal.
// O happy-dom não tem layout: o teste troca `getBoundingClientRect` e as medidas de rolagem por valores fixos (como `colab-ancora-dom.test.ts`; sem as medidas o `ancoraDoPonteiro` devolve `null`). O scope tem caixa
// {0, 0, 800, 600}, `clientWidth` 800, `scrollHeight` 2000; o campo `grade:P` tem caixa {100, 200, 200, 40}.
// `requestAnimationFrame` é uma FILA do teste (`rodarQuadro()` a descarrega dentro de `act`): vira também o espião que conta quantos quadros foram pedidos. Timers falsos só com `toFake` explícito (sem `requestAnimationFrame`; com `performance`, que mede a pausa depois de rolar).
// ⚠️ É `.test.ts` (não `.tsx`) e usa `createElement`: o `vitest.config.ts` só coleta `tests/**/*.test.ts` e o projeto NÃO tem `@testing-library`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import fs from "node:fs";
import path from "node:path";
import type { TelaCursor } from "@/lib/colab/ancora-dom";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({
  /** O que o hook (falso) devolve: troca-se o OBJETO a cada mudança (o `useSyncExternalStore` compara por identidade). */
  estado: { cursores: [] as unknown[], outros: 0 },
  ouvintes: new Set<() => void>(),
  /** O `canal` que cada chamada do hook recebeu. */
  canais: [] as Array<string | null>,
  mover: vi.fn(),
  celular: false,
}));

vi.mock("@/hooks/useEhCelular", () => ({ useEhCelular: () => m.celular }));
vi.mock("@/hooks/useCursoresAoVivo", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useCursoresAoVivo: (o: { canal: string | null }) => {
      m.canais.push(o.canal);
      const s = useSyncExternalStore((f) => { m.ouvintes.add(f); return () => { m.ouvintes.delete(f); }; }, () => m.estado);
      return { cursores: s.cursores, outros: s.outros, mover: m.mover };
    },
  };
});

// Tentativa 1 do peso das setas: um espião que só ANOTA os argumentos de `ancoraDoPonteiro` e chama o de verdade (nada muda para os outros casos do arquivo): serve para ver o 5º argumento (o cache de quem envia).
const ancoraEspiada = vi.hoisted(() => ({ chamadas: [] as unknown[][] }));
vi.mock("@/lib/colab/ancora-dom", async (importarOriginal) => {
  const real = await importarOriginal<typeof import("@/lib/colab/ancora-dom")>();
  return { ...real, ancoraDoPonteiro: (...args: Parameters<typeof real.ancoraDoPonteiro>) => { ancoraEspiada.chamadas.push(args); return real.ancoraDoPonteiro(...args); } };
});

const { CursoresDoRegistro } = await import("@/components/shared/CursoresDoRegistro");

// ── layout falso ──
type Caixa = { left: number; top: number; width: number; height: number };
const CAIXA_SCOPE: Caixa = { left: 0, top: 0, width: 800, height: 600 };
const CAIXA_CAMPO: Caixa = { left: 100, top: 200, width: 200, height: 40 };

function pôrCaixa(el: Element, c: Caixa, aoLer?: () => void) {
  (el as HTMLElement).getBoundingClientRect = () => {
    aoLer?.();
    return { left: c.left, top: c.top, width: c.width, height: c.height, right: c.left + c.width, bottom: c.top + c.height, x: c.left, y: c.top, toJSON: () => ({}) } as DOMRect;
  };
}
function prepararScope(el: HTMLElement) {
  pôrCaixa(el, CAIXA_SCOPE);
  for (const [k, v] of Object.entries({ clientWidth: 800, scrollWidth: 820, scrollHeight: 2000, scrollLeft: 0, scrollTop: 0 })) Object.defineProperty(el, k, { value: v, configurable: true });
}
/** Quantas vezes o `pontoDaAncora` / `ancoraDoPonteiro` leu a caixa de um campo: 1 leitura por seta resolvida. */
let leiturasDoCampo = 0;
function criarCampo(pai: HTMLElement, path: string, caixa: Caixa = CAIXA_CAMPO, tag = "input"): HTMLElement {
  const el = document.createElement(tag);
  el.setAttribute("data-colab-path", path);
  pai.appendChild(el);
  pôrCaixa(el, caixa, () => { leiturasDoCampo++; });
  return el;
}

// ── requestAnimationFrame: a fila do teste ──
const fila = new Map<number, FrameRequestCallback>();
let ultimoId = 0;
const pedirQuadro = vi.fn((cb: FrameRequestCallback) => { fila.set(++ultimoId, cb); return ultimoId; });
const cancelarQuadro = vi.fn((id: number) => { fila.delete(id); });
function rodarQuadro() {
  const lote = [...fila.values()];
  fila.clear();
  act(() => { for (const cb of lote) cb(0); });
}
function relogioFalso() { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] }); }

// ── fixtures ──
const ID_A = "6f1c2a3e-8b41-4d0a-9c55-0e7a2b1d3f90";
const ID_B = "0b9d7c11-52aa-4f7e-8d3c-aa11bb22cc33";
const ANCORA_CAMPO = { chave: "c:grade:P", dx: 0.5, dy: 0.5 };   // o meio do campo: (200, 220)
const cursor = (ancora: { chave: string; dx: number; dy: number } = ANCORA_CAMPO, userId = "u2") => ({ chave: `${userId}::aba1`, userId, nome: "Ana", ancora, visto: 1 });

let raiz: HTMLElement;
let root: Root;
let desmontado = false;
let scope: HTMLElement;
let campo: HTMLElement;
const scopeRef: { current: HTMLElement | null } = { current: null };
const elementFromPointOriginal = document.elementFromPoint;

function renderizar(props: { tela?: TelaCursor; registroId?: string | null } = {}) {
  act(() => { root.render(createElement(CursoresDoRegistro, { tela: "oc-pa", registroId: ID_A, scopeRef, ...props })); });
}
function definirEstado(e: { cursores?: unknown[]; outros?: number }) {
  act(() => {
    m.estado = { cursores: e.cursores ?? m.estado.cursores, outros: e.outros ?? m.estado.outros };
    m.ouvintes.forEach((f) => f());
  });
}
function mexer(alvo: Element, x: number, y: number, extra: PointerEventInit = {}) {
  act(() => { alvo.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, pointerType: "mouse", clientX: x, clientY: y, ...extra })); });
}
const seta = () => document.querySelector<HTMLElement>("[data-cursor-ao-vivo]");
const transform = () => seta()?.style.transform;
const ultimoCanal = () => m.canais[m.canais.length - 1];
/** Mexe a caixa do campo SEM disparar scroll, resize nem cursor novo (uma seção que abriu acima). */
const moverCampo = (c: Caixa) => pôrCaixa(campo, c, () => { leiturasDoCampo++; });

beforeEach(() => {
  m.estado = { cursores: [], outros: 0 };
  m.canais.length = 0;
  m.mover.mockClear();
  m.celular = false;
  fila.clear();
  pedirQuadro.mockClear();
  cancelarQuadro.mockClear();
  vi.stubGlobal("requestAnimationFrame", pedirQuadro);
  vi.stubGlobal("cancelAnimationFrame", cancelarQuadro);
  leiturasDoCampo = 0;
  scope = document.createElement("div");
  document.body.appendChild(scope);
  prepararScope(scope);
  scopeRef.current = scope;
  campo = criarCampo(scope, "grade:P");
  raiz = document.createElement("div");
  document.body.appendChild(raiz);
  root = createRoot(raiz);
  desmontado = false;
});

afterEach(() => {
  if (!desmontado) act(() => { root.unmount(); });
  document.elementFromPoint = elementFromPointOriginal;
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("CursoresDoRegistro: o canal", () => {
  it("abre o canal do registro: `colab-cursor:oc-pa:<id>`", () => {
    renderizar();
    expect(ultimoCanal()).toBe(`colab-cursor:oc-pa:${ID_A}`);
    renderizar({ tela: "plan-tecido" });
    expect(ultimoCanal()).toBe(`colab-cursor:plan-tecido:${ID_A}`);
  });

  it("registro novo (sem id) não abre canal e não põe nada no body", () => {
    definirEstado({ cursores: [cursor()], outros: 1 });
    for (const registroId of [null, undefined, "", "a:b"]) {
      renderizar({ registroId });
      expect(ultimoCanal()).toBeNull();
      expect(document.querySelector("[data-cursores-do-registro]")).toBeNull();
      expect(seta()).toBeNull();
      mexer(campo, 150, 210);
      expect(pedirQuadro).not.toHaveBeenCalled();
    }
    expect(raiz.innerHTML).toBe("");
  });

  it("celular não abre canal, não escuta o ponteiro nem desenha (mesmo se o hook devolvesse companhia e setas)", () => {
    m.celular = true;
    definirEstado({ cursores: [cursor()], outros: 1 });
    renderizar();
    expect(ultimoCanal()).toBeNull();
    mexer(campo, 150, 210);
    rodarQuadro();
    expect(pedirQuadro).not.toHaveBeenCalled();
    expect(m.mover).not.toHaveBeenCalled();
    expect(seta()).toBeNull();
    expect(document.querySelector("[data-cursores-do-registro]")).toBeNull();
    // controle: o mesmo cenário fora do celular escuta e desenha
    m.celular = false;
    renderizar();
    expect(ultimoCanal()).toBe(`colab-cursor:oc-pa:${ID_A}`);
    expect(seta()).not.toBeNull();
  });

  it("trocar de registro troca o canal, e o quadro pendente do anterior nunca sai (Review Focus 4)", () => {
    definirEstado({ cursores: [cursor()], outros: 1 });
    renderizar();
    expect(ultimoCanal()).toBe(`colab-cursor:oc-pa:${ID_A}`);
    mexer(campo, 150, 210);
    expect(fila.size).toBe(1);
    renderizar({ registroId: ID_B });
    expect(ultimoCanal()).toBe(`colab-cursor:oc-pa:${ID_B}`);
    definirEstado({ cursores: [], outros: 0 });   // o hook de verdade zera as setas e a companhia ao trocar de canal
    expect(seta()).toBeNull();
    expect(document.querySelector("[data-cursores-do-registro]")).toBeNull();
    expect(fila.size).toBe(0);   // o quadro pendente foi cancelado
    rodarQuadro();
    expect(m.mover).not.toHaveBeenCalled();
  });

  it("o arquivo não importa o cliente do Supabase", () => {
    const fonte = fs.readFileSync(path.join(process.cwd(), "src/components/shared/CursoresDoRegistro.tsx"), "utf8");
    expect(fonte).not.toMatch(/integrations\/supabase/);
    expect(fonte).not.toMatch(/from ["']@supabase/);
  });
});

describe("CursoresDoRegistro: o meu ponteiro", () => {
  it("sozinho (sem outra aba) não escuta o mouse: nada é pedido nem enviado", () => {
    renderizar();
    mexer(campo, 150, 210);
    rodarQuadro();
    expect(pedirQuadro).not.toHaveBeenCalled();
    expect(m.mover).not.toHaveBeenCalled();
  });

  it("com companhia, 5 pointermove no mesmo quadro viram 1 conta, com a âncora do ÚLTIMO ponto (e o limite de 125 ms é do hook, não daqui)", () => {
    relogioFalso();
    definirEstado({ outros: 1 });
    renderizar();
    for (const x of [110, 120, 130, 140, 150]) mexer(campo, x, 210);
    expect(m.mover).not.toHaveBeenCalled();   // a conta é do quadro, não do evento
    expect(pedirQuadro).toHaveBeenCalledTimes(1);
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });   // x = 150 → (150 − 100) / 200
    vi.advanceTimersByTime(1000);
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(1);   // nenhuma conta atrasada depois
    mexer(campo, 200, 220);   // outro quadro, outro ponto: calcula de novo
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(2);
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "c:grade:P", dx: 0.5, dy: 0.5 });
  });

  it("a âncora usa o `event.target`: ponteiro num filho do campo = âncora do CAMPO; fora de campo = a do contêiner (decisão 1)", () => {
    definirEstado({ outros: 1 });
    renderizar();
    const filho = document.createElement("span");
    campo.appendChild(filho);
    mexer(filho, 150, 210);
    rodarQuadro();
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
    const solto = document.createElement("div");
    scope.appendChild(solto);
    mexer(solto, 500, 400);
    rodarQuadro();
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "tela:800:2000", dx: 500, dy: 400 });
  });

  it("âncora que não dá para enviar (barra sticky, ancestral rolado) → `mover(null)`: a seta some nos outros (decisão 3)", () => {
    definirEstado({ outros: 1 });
    renderizar();
    const barra = document.createElement("div");
    barra.style.position = "sticky";
    scope.appendChild(barra);
    const botao = document.createElement("button");
    barra.appendChild(botao);
    mexer(botao, 50, 20);
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith(null);
    // controle: fora da barra a mesma conta envia a âncora
    const comum = document.createElement("div");
    scope.appendChild(comum);
    mexer(comum, 50, 20);
    rodarQuadro();
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "tela:800:2000", dx: 50, dy: 20 });
  });

  it("dedo não envia: `pointermove` de toque não pede quadro nem chama `mover`; mouse e caneta contam", () => {
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210, { pointerType: "touch" });
    rodarQuadro();
    expect(pedirQuadro).not.toHaveBeenCalled();
    expect(m.mover).not.toHaveBeenCalled();
    mexer(campo, 150, 210, { pointerType: "pen" });
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(1);
  });

  it("sair do contêiner avisa (`mover(null)`) e a conta pendente não sai depois", () => {
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210);
    expect(fila.size).toBe(1);
    act(() => { scope.dispatchEvent(new PointerEvent("pointerleave", { pointerId: 1, pointerType: "mouse", clientX: 900, clientY: 210 })); });
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith(null);
    expect(fila.size).toBe(0);
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(1);   // só o "saí"
  });

  it("o ouvinte é passivo e nunca cancela, para nem captura o evento", () => {
    definirEstado({ outros: 1 });
    renderizar();
    const evento = new PointerEvent("pointermove", { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", clientX: 150, clientY: 210 });
    const parar = vi.spyOn(evento, "stopPropagation");
    const impedir = vi.spyOn(evento, "preventDefault");
    let chegouAoPai = false;
    document.body.addEventListener("pointermove", () => { chegouAoPai = true; });
    act(() => { campo.dispatchEvent(evento); });
    expect(parar).not.toHaveBeenCalled();
    expect(impedir).not.toHaveBeenCalled();
    expect(evento.defaultPrevented).toBe(false);
    expect(chegouAoPai).toBe(true);
  });

  it("scope que troca de elemento continua funcionando: os ouvintes são refeitos no novo (e saem do velho)", () => {
    definirEstado({ outros: 1 });
    renderizar();
    const outro = document.createElement("div");
    document.body.appendChild(outro);
    prepararScope(outro);
    const campo2 = criarCampo(outro, "grade:P");
    scopeRef.current = outro;
    renderizar();
    m.mover.mockClear();
    mexer(campo2, 150, 210);
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
    m.mover.mockClear();
    pedirQuadro.mockClear();
    mexer(campo, 150, 210);   // o scope velho já não é ouvido
    rodarQuadro();
    expect(pedirQuadro).not.toHaveBeenCalled();
    expect(m.mover).not.toHaveBeenCalled();
  });

  it("montado como FILHO do scope (é assim nos Sheets): o ref do pai já existe quando o efeito roda; ouve o ponteiro e desenha a seta", () => {
    const ref: { current: HTMLElement | null } = { current: null };
    const aoMontar = (el: HTMLDivElement | null) => { ref.current = el; if (el) { prepararScope(el); criarCampo(el, "grade:P"); } };
    definirEstado({ cursores: [cursor()], outros: 1 });
    act(() => { root.render(createElement("div", { ref: aoMontar }, createElement(CursoresDoRegistro, { tela: "explosao", registroId: ID_A, scopeRef: ref }))); });
    expect(ultimoCanal()).toBe(`colab-cursor:explosao:${ID_A}`);
    const filho = ref.current!.querySelector("input")!;
    mexer(filho, 150, 210);
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
    expect(transform()).toBe("translate(200px, 220px) scale(1)");
  });
});

describe("CursoresDoRegistro: rolar sem mexer o mouse (carry A da Tarefa 3)", () => {
  /** Quem envia rola com a roda do mouse SEM mexer o ponteiro: Firefox e Safari não mandam `pointermove`; "na dúvida, não desenhar". */
  const rolar = (alvo: EventTarget) => { act(() => { alvo.dispatchEvent(new Event("scroll")); }); };

  it("ponteiro sobre um campo (âncora já enviada) + rolagem do scope → `mover(null)` UMA vez; a 2ª rolagem seguida não repete", () => {
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210);
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "c:grade:P", dx: 0.25, dy: 0.25 });
    rolar(scope);
    expect(m.mover).toHaveBeenCalledTimes(2);
    expect(m.mover).toHaveBeenLastCalledWith(null);
    rolar(scope);
    rolar(scope);
    expect(m.mover).toHaveBeenCalledTimes(2);   // o "saí" não se repete a cada evento de rolagem
  });

  it("rolagem sem `pointermove` antes (ponteiro fora do scope) não chama `mover`", () => {
    definirEstado({ outros: 1 });
    renderizar();
    rolar(scope);
    rodarQuadro();
    expect(m.mover).not.toHaveBeenCalled();
  });

  it("depois da rolagem (e da pausa de 125 ms), o próximo `pointermove` + quadro volta a enviar a âncora normalmente", () => {
    relogioFalso();
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210);
    rodarQuadro();
    rolar(scope);
    expect(m.mover).toHaveBeenLastCalledWith(null);
    vi.advanceTimersByTime(125);   // a pausa depois de rolar acabou
    mexer(campo, 200, 220);
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(3);
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "c:grade:P", dx: 0.5, dy: 0.5 });
    rolar(scope);   // e rolar de novo apaga de novo
    expect(m.mover).toHaveBeenCalledTimes(4);
    expect(m.mover).toHaveBeenLastCalledWith(null);
  });

  it("rolagem de uma área interna do scope (o `scroll` não borbulha: a captura no scope pega) também apaga", () => {
    definirEstado({ outros: 1 });
    renderizar();
    const area = document.createElement("div");
    scope.appendChild(area);
    mexer(campo, 150, 210);
    rodarQuadro();
    m.mover.mockClear();
    let chegouAoScope = false;
    scope.addEventListener("scroll", () => { chegouAoScope = true; });   // controle: ouvinte sem captura NÃO vê o evento do filho
    rolar(area);
    expect(chegouAoScope).toBe(false);
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith(null);
  });

  it("`pointerleave` e depois rolagem não faz nada além do próprio \"saí\"", () => {
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210);
    rodarQuadro();
    act(() => { scope.dispatchEvent(new PointerEvent("pointerleave", { pointerId: 1, pointerType: "mouse", clientX: 900, clientY: 210 })); });
    expect(m.mover).toHaveBeenCalledTimes(2);
    expect(m.mover).toHaveBeenLastCalledWith(null);
    rolar(scope);
    rolar(scope);
    expect(m.mover).toHaveBeenCalledTimes(2);
  });

  it("conta pendente de um `pointermove` novo é cancelada pela rolagem: o quadro não envia a âncora velha depois do `null`", () => {
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210);
    rodarQuadro();
    mexer(campo, 200, 220);   // quadro pendente
    expect(fila.size).toBe(1);
    rolar(scope);
    expect(fila.size).toBe(0);
    expect(m.mover).toHaveBeenLastCalledWith(null);
    m.mover.mockClear();
    rodarQuadro();
    expect(m.mover).not.toHaveBeenCalled();
  });

  it("dedo (`touch`) nunca arma a rolagem: rolar com o dedo não chama `mover`", () => {
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210, { pointerType: "touch" });
    rolar(scope);
    rodarQuadro();
    expect(m.mover).not.toHaveBeenCalled();
  });

  it("o ouvinte de `scroll` sai com o componente e com o 'sozinho' (sem companhia nada é escutado)", () => {
    definirEstado({ outros: 1 });
    const aoAdicionar = vi.spyOn(scope, "addEventListener");
    const aoRemover = vi.spyOn(scope, "removeEventListener");
    renderizar();
    const deScroll = aoAdicionar.mock.calls.filter((c) => c[0] === "scroll");
    expect(deScroll).toHaveLength(1);
    expect(deScroll[0][2]).toMatchObject({ capture: true, passive: true });
    definirEstado({ outros: 0 });
    expect(aoRemover.mock.calls.filter((c) => c[0] === "scroll")).toHaveLength(1);
    expect((aoRemover.mock.calls.find((c) => c[0] === "scroll")![2] as { capture?: boolean }).capture).toBe(true);
    mexer(campo, 150, 210);
    rolar(scope);
    expect(m.mover).not.toHaveBeenCalled();
  });
});

describe("CursoresDoRegistro: pausa curta depois de rolar (carry C da Tarefa 3)", () => {
  const rolar = (alvo: EventTarget) => { act(() => { alvo.dispatchEvent(new Event("scroll")); }); };
  const ANCORA_150 = { chave: "c:grade:P", dx: 0.25, dy: 0.25 };

  it("move+quadro → rolar → `mover(null)` 1 vez; mover+quadro dentro dos 125 ms seguintes NÃO envia âncora (nem arma o próximo 'saí')", () => {
    relogioFalso();
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210);
    rodarQuadro();
    expect(m.mover).toHaveBeenLastCalledWith(ANCORA_150);
    m.mover.mockClear();
    rolar(scope);
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith(null);
    vi.advanceTimersByTime(50);
    mexer(campo, 200, 220);
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(1);   // só o "saí": a âncora foi descartada na pausa
    rolar(scope);
    expect(m.mover).toHaveBeenCalledTimes(1);   // a âncora descartada não armou outro "saí"
  });

  it("rajada: 10 ciclos de (rolar, mover, quadro) a cada 16 ms → `mover(null)` exatamente 1 vez e nenhuma âncora durante a rajada", () => {
    relogioFalso();
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210);
    rodarQuadro();   // a âncora que os outros já têm
    m.mover.mockClear();
    for (let i = 0; i < 10; i++) {
      rolar(scope);
      mexer(campo, 150 + i, 210);
      rodarQuadro();
      vi.advanceTimersByTime(16);
    }
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenCalledWith(null);
    expect(m.mover.mock.calls.some(([a]) => a !== null)).toBe(false);
  });

  it("a pausa dura 125 ms depois da ÚLTIMA rolagem: com 124 ms ainda descarta; com 125 ms volta a enviar a âncora", () => {
    relogioFalso();
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210);
    rodarQuadro();
    rolar(scope);
    vi.advanceTimersByTime(100);
    rolar(scope);   // outra rolagem estende a pausa: agora conta a partir daqui
    m.mover.mockClear();
    vi.advanceTimersByTime(124);
    mexer(campo, 200, 220);
    rodarQuadro();
    expect(m.mover).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);   // 125 ms depois da última rolagem
    mexer(campo, 200, 220);
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "c:grade:P", dx: 0.5, dy: 0.5 });
  });

  it("rolar com o ponteiro FORA (sem `pointermove` antes) não cria pausa: o primeiro mover+quadro envia a âncora na hora", () => {
    relogioFalso();
    definirEstado({ outros: 1 });
    renderizar();
    rolar(scope);
    mexer(campo, 150, 210);
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith(ANCORA_150);
    // e depois de sair (`pointerleave`) rolar também não cria pausa
    act(() => { scope.dispatchEvent(new PointerEvent("pointerleave", { pointerId: 1, pointerType: "mouse", clientX: 900, clientY: 210 })); });
    rolar(scope);
    m.mover.mockClear();
    mexer(campo, 200, 220);
    rodarQuadro();
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "c:grade:P", dx: 0.5, dy: 0.5 });
  });
});

describe("CursoresDoRegistro: a limpeza do ponteiro avisa a saída (carry D da Tarefa 3)", () => {
  it("com âncora enviada, levar a companhia a 0 → `mover(null)` 1 vez", () => {
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210);
    rodarQuadro();
    m.mover.mockClear();
    definirEstado({ outros: 0 });
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith(null);
  });

  it("com âncora enviada, o scope trocar de elemento → `mover(null)` 1 vez (a seta velha não fica até expirar)", () => {
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210);
    rodarQuadro();
    m.mover.mockClear();
    const outro = document.createElement("div");
    document.body.appendChild(outro);
    prepararScope(outro);
    scopeRef.current = outro;
    renderizar();
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith(null);
    // o efeito novo começa sem âncora enviada: sair dele não avisa de novo
    definirEstado({ outros: 0 });
    expect(m.mover).toHaveBeenCalledTimes(1);
  });

  it("com âncora enviada, desmontar o componente → `mover(null)` 1 vez", () => {
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210);
    rodarQuadro();
    m.mover.mockClear();
    act(() => { root.unmount(); });
    desmontado = true;
    expect(m.mover).toHaveBeenCalledTimes(1);
    expect(m.mover).toHaveBeenLastCalledWith(null);
  });

  it("sem âncora enviada (nada enviado, `pointerleave`, rolagem, âncora nula da barra sticky) a limpeza não chama `mover`", () => {
    // nada enviado
    definirEstado({ outros: 1 });
    renderizar();
    definirEstado({ outros: 0 });
    expect(m.mover).not.toHaveBeenCalled();
    // enviou e saiu (`pointerleave`): o "saí" já foi dado, a limpeza não repete
    definirEstado({ outros: 1 });
    mexer(campo, 150, 210);
    rodarQuadro();
    act(() => { scope.dispatchEvent(new PointerEvent("pointerleave", { pointerId: 1, pointerType: "mouse", clientX: 900, clientY: 210 })); });
    m.mover.mockClear();
    definirEstado({ outros: 0 });
    expect(m.mover).not.toHaveBeenCalled();
    // enviou e rolou: o "saí" da rolagem já foi dado
    definirEstado({ outros: 1 });
    mexer(campo, 150, 210);
    rodarQuadro();
    act(() => { scope.dispatchEvent(new Event("scroll")); });
    m.mover.mockClear();
    definirEstado({ outros: 0 });
    expect(m.mover).not.toHaveBeenCalled();
    // âncora nula (barra sticky): o `mover(null)` do quadro não conta como âncora enviada
    definirEstado({ outros: 1 });
    const barra = document.createElement("div");
    barra.style.position = "sticky";
    scope.appendChild(barra);
    const botao = document.createElement("button");
    barra.appendChild(botao);
    mexer(botao, 50, 20);
    rodarQuadro();
    m.mover.mockClear();
    definirEstado({ outros: 0 });
    expect(m.mover).not.toHaveBeenCalled();
  });
});

describe("CursoresDoRegistro: a seta dos outros", () => {
  it("desenha a seta de quem está no campo, num portal fixo no body que não pega o mouse", () => {
    definirEstado({ cursores: [cursor()], outros: 1 });
    renderizar();
    const s = seta();
    expect(s).not.toBeNull();
    expect(transform()).toBe("translate(200px, 220px) scale(1)");   // o meio do campo: 100 + 0,5 × 200, 200 + 0,5 × 40
    const portal = s!.closest<HTMLElement>("[data-cursores-do-registro]")!;
    expect(portal.parentElement).toBe(document.body);
    expect(raiz.contains(s)).toBe(false);   // fora da árvore da tela: o recorte e o scroll do Sheet não a cortam
    for (const classe of ["pointer-events-none", "fixed", "inset-0", "z-[60]", "[&>[data-cursor-ao-vivo]]:transition-none"]) expect(portal.classList.contains(classe), classe).toBe(true);
    // a mesma classe no pai DIRETO da seta (o `>` só casa ali: a camada das setas é filha do portal, a seta é neta)
    expect(s!.parentElement!.classList.contains("[&>[data-cursor-ao-vivo]]:transition-none")).toBe(true);
    expect(s!.parentElement!.hasAttribute("data-cursores-ao-vivo")).toBe(true);
  });

  it("âncora de contêiner: desenha no ponto em px da tela de mesmo tamanho; tela de outro tamanho não desenha", () => {
    definirEstado({ cursores: [cursor({ chave: "tela:800:2000", dx: 300, dy: 400 })], outros: 1 });
    renderizar();
    expect(transform()).toBe("translate(300px, 400px) scale(1)");
    definirEstado({ cursores: [cursor({ chave: "tela:800:1500", dx: 300, dy: 400 })] });
    expect(seta()).toBeNull();
  });

  it("sem setas não há portal; quando a última sai o portal sai junto", () => {
    renderizar();
    expect(document.querySelector("[data-cursores-do-registro]")).toBeNull();
    definirEstado({ cursores: [cursor()], outros: 1 });
    expect(document.querySelector("[data-cursores-do-registro]")).not.toBeNull();
    definirEstado({ cursores: [] });
    expect(document.querySelector("[data-cursores-do-registro]")).toBeNull();
  });

  it("rolar reposiciona: muda a caixa do campo e dispara `scroll` na janela (ou em qualquer área, que não borbulha) → o transform muda sem seta nova (Review Focus 5)", () => {
    definirEstado({ cursores: [cursor()], outros: 1 });
    renderizar();
    expect(transform()).toBe("translate(200px, 220px) scale(1)");
    moverCampo({ left: 100, top: 300, width: 200, height: 40 });
    act(() => { window.dispatchEvent(new Event("scroll")); });
    rodarQuadro();
    expect(transform()).toBe("translate(200px, 320px) scale(1)");
    // rolagem de uma área interna: `scroll` não borbulha, só a captura na janela a pega
    moverCampo({ left: 100, top: 250, width: 200, height: 40 });
    act(() => { scope.dispatchEvent(new Event("scroll", { bubbles: false })); });
    rodarQuadro();
    expect(transform()).toBe("translate(200px, 270px) scale(1)");
  });

  it("mudar o tamanho da janela reposiciona", () => {
    definirEstado({ cursores: [cursor()], outros: 1 });
    renderizar();
    moverCampo({ left: 150, top: 200, width: 200, height: 40 });
    act(() => { window.dispatchEvent(new Event("resize")); });
    rodarQuadro();
    expect(transform()).toBe("translate(250px, 220px) scale(1)");
  });

  it("seção abre acima com o cursor parado: a caixa do campo muda SEM scroll, resize nem seta nova → em até 250 ms + 1 quadro o transform muda (Review Focus 7)", () => {
    relogioFalso();
    definirEstado({ cursores: [cursor()], outros: 1 });
    renderizar();
    expect(transform()).toBe("translate(200px, 220px) scale(1)");
    moverCampo({ left: 100, top: 500, width: 200, height: 40 });
    vi.advanceTimersByTime(249);
    expect(fila.size).toBe(0);
    expect(transform()).toBe("translate(200px, 220px) scale(1)");
    vi.advanceTimersByTime(1);   // 250 ms: o relógio pede 1 quadro
    expect(fila.size).toBe(1);
    rodarQuadro();
    expect(transform()).toBe("translate(200px, 520px) scale(1)");
  });

  it("vários motivos no mesmo quadro viram 1 redesenho: 5 scroll + resize + o relógio de 250 ms → 1 só `requestAnimationFrame` e 1 só leitura do campo", () => {
    relogioFalso();
    definirEstado({ cursores: [cursor()], outros: 1 });
    renderizar();
    pedirQuadro.mockClear();
    leiturasDoCampo = 0;
    for (let i = 0; i < 5; i++) act(() => { window.dispatchEvent(new Event("scroll")); });
    act(() => { window.dispatchEvent(new Event("resize")); });
    act(() => { vi.advanceTimersByTime(250); });
    expect(pedirQuadro).toHaveBeenCalledTimes(1);
    expect(fila.size).toBe(1);
    expect(leiturasDoCampo).toBe(0);   // nada foi medido antes do quadro
    rodarQuadro();
    expect(leiturasDoCampo).toBe(1);   // 1 seta, 1 recálculo
    expect(fila.size).toBe(0);
    // e o quadro seguinte pode pedir de novo
    act(() => { window.dispatchEvent(new Event("scroll")); });
    expect(pedirQuadro).toHaveBeenCalledTimes(2);
  });

  it("modal por cima esconde a seta: o elemento do topo fica FORA do scope (Review Focus 3)", () => {
    const modal = document.createElement("div");
    document.body.appendChild(modal);
    document.elementFromPoint = (() => campo) as typeof document.elementFromPoint;   // controle: o campo está por cima
    definirEstado({ cursores: [cursor()], outros: 1 });
    renderizar();
    expect(seta()).not.toBeNull();
    document.elementFromPoint = (() => modal) as typeof document.elementFromPoint;   // o modal abriu por cima
    act(() => { window.dispatchEvent(new Event("scroll")); });
    rodarQuadro();
    expect(seta()).toBeNull();
    document.elementFromPoint = (() => campo) as typeof document.elementFromPoint;   // fechou: a seta volta
    act(() => { window.dispatchEvent(new Event("scroll")); });
    rodarQuadro();
    expect(seta()).not.toBeNull();
  });

  it("campo que não está na tela de quem recebe: a seta não é desenhada (nunca cai em outro campo)", () => {
    definirEstado({ cursores: [cursor({ chave: "c:grade:G", dx: 0.5, dy: 0.5 })], outros: 1 });
    renderizar();
    expect(seta()).toBeNull();
    criarCampo(scope, "grade:G", { left: 400, top: 300, width: 100, height: 20 });
    act(() => { window.dispatchEvent(new Event("scroll")); });   // o campo apareceu (seção aberta): a próxima reposição o acha
    rodarQuadro();
    expect(transform()).toBe("translate(450px, 310px) scale(1)");
  });
});

describe("CursoresDoRegistro: o que fica ligado", () => {
  it("sem setas não liga ouvinte de scroll nem relógio; quando a última some o relógio e o ouvinte saem", () => {
    relogioFalso();
    const adicionar = vi.spyOn(window, "addEventListener");
    const remover = vi.spyOn(window, "removeEventListener");
    definirEstado({ outros: 1 });
    renderizar();
    expect(adicionar.mock.calls.filter(([tipo]) => tipo === "scroll" || tipo === "resize")).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    act(() => { window.dispatchEvent(new Event("scroll")); });
    expect(pedirQuadro).not.toHaveBeenCalled();
    definirEstado({ cursores: [cursor()] });
    expect(adicionar.mock.calls.some(([tipo, , opcoes]) => tipo === "scroll" && (opcoes as AddEventListenerOptions).capture === true)).toBe(true);
    expect(vi.getTimerCount()).toBe(1);   // o relógio de 250 ms
    definirEstado({ cursores: [] });
    expect(vi.getTimerCount()).toBe(0);
    expect(remover.mock.calls.some(([tipo, , opcoes]) => tipo === "scroll" && (opcoes as EventListenerOptions).capture === true)).toBe(true);
    pedirQuadro.mockClear();
    act(() => { window.dispatchEvent(new Event("scroll")); });
    expect(pedirQuadro).not.toHaveBeenCalled();
  });

  it("desmontar remove os ouvintes, o relógio, o quadro pendente e o portal", () => {
    relogioFalso();
    definirEstado({ cursores: [cursor()], outros: 1 });
    renderizar();
    mexer(campo, 150, 210);   // quadro do ponteiro pendente
    act(() => { window.dispatchEvent(new Event("scroll")); });   // quadro de reposição pendente
    expect(fila.size).toBe(2);
    expect(vi.getTimerCount()).toBe(1);
    act(() => { root.unmount(); });
    desmontado = true;
    expect(document.querySelector("[data-cursores-do-registro]")).toBeNull();
    expect(seta()).toBeNull();
    expect(fila.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    pedirQuadro.mockClear();
    m.mover.mockClear();
    mexer(campo, 150, 210);
    act(() => { window.dispatchEvent(new Event("scroll")); });
    act(() => { scope.dispatchEvent(new PointerEvent("pointerleave", { pointerId: 1, pointerType: "mouse" })); });
    expect(pedirQuadro).not.toHaveBeenCalled();
    expect(m.mover).not.toHaveBeenCalled();
  });
});

describe("CursoresDoRegistro: o índice de quem ENVIA (tentativa 1b do peso das setas)", () => {
  type CacheVisto = { scope: Element | null; mapa: Map<string, unknown> | null; ate: number };
  const chamadas = ancoraEspiada.chamadas;
  const cacheDaChamada = (i: number) => chamadas[i]?.[4] as CacheVisto | undefined;
  const rolar = (alvo: EventTarget) => { act(() => { alvo.dispatchEvent(new Event("scroll")); }); };
  const CAIXA_OUTRO: Caixa = { left: 100, top: 300, width: 200, height: 40 };
  beforeEach(() => { chamadas.length = 0; });

  it("quadros seguidos passam o MESMO objeto de cache a `ancoraDoPonteiro` (5º argumento)", () => {
    relogioFalso();
    definirEstado({ outros: 1 });
    renderizar();
    for (const x of [150, 160, 170]) { mexer(campo, x, 210); rodarQuadro(); }
    expect(chamadas).toHaveLength(3);
    const primeiro = cacheDaChamada(0);
    expect(primeiro).toBeTruthy();
    expect(cacheDaChamada(1)).toBe(primeiro);
    expect(cacheDaChamada(2)).toBe(primeiro);
    expect(primeiro?.scope).toBe(scope);
    expect(primeiro?.mapa?.get("grade:P")).toBe(campo);   // o índice do scope ficou guardado
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "c:grade:P", dx: 0.35, dy: 0.25 });   // e a fração do último ponto é a de agora
  });

  it("de ponta a ponta: o ponteiro passando por 2 campos DIFERENTES dentro dos 250 ms varre o scope UMA vez só; depois dos 250 ms varre de novo", () => {
    relogioFalso();
    definirEstado({ outros: 1 });
    renderizar();
    const outro = criarCampo(scope, "grade:M", CAIXA_OUTRO);
    const varredura = vi.spyOn(scope, "querySelectorAll");
    mexer(campo, 150, 210); rodarQuadro();
    expect(varredura).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(33);
    mexer(outro, 150, 310); rodarQuadro();
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "c:grade:M", dx: 0.25, dy: 0.25 });
    vi.advanceTimersByTime(33);
    mexer(campo, 160, 210); rodarQuadro();
    expect(m.mover).toHaveBeenLastCalledWith({ chave: "c:grade:P", dx: 0.3, dy: 0.25 });
    expect(varredura).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(184);   // 250 ms desde a montagem
    mexer(outro, 160, 310); rodarQuadro();
    expect(varredura).toHaveBeenCalledTimes(2);
  });

  it("`pointerleave` ZERA o cache (no próprio objeto) e o 1º quadro depois dele monta o índice de novo", () => {
    relogioFalso();
    definirEstado({ outros: 1 });
    renderizar();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    mexer(campo, 150, 210); rodarQuadro();
    const cache = cacheDaChamada(0) as CacheVisto;
    expect(cache.mapa?.get("grade:P")).toBe(campo);
    act(() => { scope.dispatchEvent(new PointerEvent("pointerleave", { pointerId: 1, pointerType: "mouse", clientX: 900, clientY: 210 })); });
    expect(cache.mapa).toBeNull();
    expect(cache.scope).toBeNull();
    mexer(campo, 160, 210); rodarQuadro();   // ainda dentro dos 250 ms: sem o zero, o índice valeria
    expect(varredura).toHaveBeenCalledTimes(2);
    expect(cacheDaChamada(1)).toBe(cache);   // o mesmo objeto, preenchido de novo
    expect(cache.mapa?.get("grade:P")).toBe(campo);
  });

  it("rolar ZERA o cache, mesmo com o ponteiro fora, e o 1º quadro depois da pausa monta o índice de novo", () => {
    relogioFalso();
    definirEstado({ outros: 1 });
    renderizar();
    const varredura = vi.spyOn(scope, "querySelectorAll");
    mexer(campo, 150, 210); rodarQuadro();
    const cache = cacheDaChamada(0) as CacheVisto;
    expect(cache.mapa?.get("grade:P")).toBe(campo);
    rolar(scope);
    expect(cache.mapa).toBeNull();
    vi.advanceTimersByTime(125);   // acabou a pausa de 125 ms (e ainda são só 125 ms desde a montagem)
    mexer(campo, 160, 210); rodarQuadro();
    expect(varredura).toHaveBeenCalledTimes(2);
    expect(cache.mapa?.get("grade:P")).toBe(campo);
    // ponteiro FORA do scope (depois do `pointerleave`): rolar também zera
    act(() => { scope.dispatchEvent(new PointerEvent("pointerleave", { pointerId: 1, pointerType: "mouse" })); });
    cache.scope = scope; cache.mapa = new Map([["grade:P", campo]]);   // simula um índice que sobrou (por exemplo, de uma conta que já estava a caminho)
    rolar(scope);
    expect(cache.mapa).toBeNull();
    expect(cache.scope).toBeNull();
  });

  it("a companhia ir a 0 (limpeza do efeito) zera o cache; a companhia que volta usa um cache NOVO", () => {
    relogioFalso();
    definirEstado({ outros: 1 });
    renderizar();
    mexer(campo, 150, 210); rodarQuadro();
    const velho = cacheDaChamada(0) as CacheVisto;
    expect(velho.mapa?.get("grade:P")).toBe(campo);
    definirEstado({ outros: 0 });
    expect(velho.mapa).toBeNull();
    expect(velho.scope).toBeNull();
    definirEstado({ outros: 1 });
    const varredura = vi.spyOn(scope, "querySelectorAll");
    mexer(campo, 160, 210); rodarQuadro();
    expect(varredura).toHaveBeenCalledTimes(1);   // cache novo: monta o índice
    const novo = cacheDaChamada(1) as CacheVisto;
    expect(novo).toBeTruthy();
    expect(novo).not.toBe(velho);
  });
});

describe("CursoresDoRegistro: o índice de quem RECEBE (tentativa 2 do peso das setas)", () => {
  // O `resolver` monta o índice dos campos do scope na 1ª seta de campo de cada passada de render e o reaproveita nas outras da MESMA passada. Nunca sobrevive entre renders: cada mensagem, cada reposição, índice novo.
  // ⚠️ Os testes são SÍNCRONOS (`act`), de propósito: nenhuma microtarefa roda entre um `definirEstado` e o seguinte, então só a invalidação a cada commit (efeito sem lista) separa um render do outro aqui.
  const CAIXA_M: Caixa = { left: 100, top: 300, width: 200, height: 40 };
  const CAIXA_G: Caixa = { left: 100, top: 400, width: 200, height: 40 };
  const A_P = { chave: "c:grade:P", dx: 0.5, dy: 0.5 };
  const A_M = { chave: "c:grade:M", dx: 0.5, dy: 0.5 };
  const A_G = { chave: "c:grade:G", dx: 0.5, dy: 0.5 };
  const tres = () => [cursor(A_P, "u2"), cursor(A_M, "u3"), cursor(A_G, "u4")];
  const setas = () => document.querySelectorAll("[data-cursor-ao-vivo]").length;
  /** Monta o cenário e devolve o espião de varredura: o scope já está assentado (`scopeEl` definido) antes de o espião entrar, senão o 2º render do `setScopeEl` contaria. */
  function prepararTres() {
    criarCampo(scope, "grade:M", CAIXA_M);
    criarCampo(scope, "grade:G", CAIXA_G);
    renderizar();   // sem setas ainda: o `scopeEl` assenta
    definirEstado({ outros: 1 });
    return vi.spyOn(scope, "querySelectorAll");
  }

  it("3 setas de campo no MESMO render: o scope é varrido UMA vez (índice montado na 1ª, dividido pelas outras)", () => {
    const varredura = prepararTres();
    definirEstado({ cursores: tres() });
    expect(setas()).toBe(3);
    expect(varredura).toHaveBeenCalledTimes(1);
    expect(varredura).toHaveBeenCalledWith("[data-colab-path]");
  });

  it("o render SEGUINTE monta de novo: cada mensagem recebida que traz âncora nova e cada reposição varre 1 vez (o índice nunca é reaproveitado entre renders)", () => {
    relogioFalso();
    const varredura = prepararTres();
    definirEstado({ cursores: tres() });
    expect(varredura).toHaveBeenCalledTimes(1);
    definirEstado({ cursores: [cursor({ ...A_P, dx: 0.4 }, "u2"), ...tres().slice(1)] });   // mensagem nova de quem está em P (âncora nova; as outras duas ficam guardadas até o tique, tentativa 3)
    expect(setas()).toBe(3);
    expect(varredura).toHaveBeenCalledTimes(2);
    definirEstado({ cursores: [cursor({ ...A_P, dx: 0.3 }, "u2"), ...tres().slice(1)] });
    expect(varredura).toHaveBeenCalledTimes(3);
    // reposição (relógio de 250 ms + 1 quadro): outro render, outro índice
    act(() => { vi.advanceTimersByTime(250); });
    rodarQuadro();
    expect(setas()).toBe(3);
    expect(varredura).toHaveBeenCalledTimes(4);
    // e uma rolagem (reposição pelo `scroll`)
    act(() => { window.dispatchEvent(new Event("scroll")); });
    rodarQuadro();
    expect(varredura).toHaveBeenCalledTimes(5);
  });

  it("duplicado acrescentado ENTRE 2 renders: no 2º render a seta daquele path some (índice novo vê os 2) e as outras ficam; tirado o duplicado, ela volta no render seguinte", () => {
    const varredura = prepararTres();
    definirEstado({ cursores: tres() });
    expect(setas()).toBe(3);   // controle: antes do duplicado, as 3 desenham
    const duplicado = criarCampo(scope, "grade:P", { left: 100, top: 500, width: 200, height: 40 });
    definirEstado({ cursores: [cursor({ ...A_P, dx: 0.4 }, "u2"), ...tres().slice(1)] });   // quem está em P manda âncora nova: é recalculada (as outras duas ficam guardadas até o tique, tentativa 3)
    expect(setas()).toBe(2);
    expect(document.querySelector('[data-cursor-ao-vivo="u2::aba1"]')).toBeNull();
    expect(document.querySelector('[data-cursor-ao-vivo="u3::aba1"]')).not.toBeNull();
    expect(document.querySelector('[data-cursor-ao-vivo="u4::aba1"]')).not.toBeNull();
    expect(varredura).toHaveBeenCalledTimes(2);
    duplicado.remove();
    definirEstado({ cursores: [cursor({ ...A_P, dx: 0.3 }, "u2"), ...tres().slice(1)] });
    expect(setas()).toBe(3);
    expect(transform()).toBe("translate(160px, 220px) scale(1)");
    expect(varredura).toHaveBeenCalledTimes(3);
  });

  it("só âncora de CONTÊINER no render: nenhuma varredura (o índice só é montado na 1ª seta de campo); com 1 de campo no meio, 1 varredura", () => {
    const varredura = prepararTres();
    definirEstado({ cursores: [cursor({ chave: "tela:800:2000", dx: 300, dy: 400 }, "u2"), cursor({ chave: "tela:800:2000", dx: 310, dy: 410 }, "u3")] });
    expect(setas()).toBe(2);
    expect(varredura).not.toHaveBeenCalled();
    definirEstado({ cursores: [cursor({ chave: "tela:800:2000", dx: 300, dy: 400 }, "u2"), cursor(A_P, "u3"), cursor(A_M, "u4")] });
    expect(setas()).toBe(3);
    expect(varredura).toHaveBeenCalledTimes(1);
  });

  it("se montar o índice falha (o DOM lança uma vez), cai no comportamento de hoje: a seta desenha no ponto certo, com a varredura de sempre", () => {
    const varredura = prepararTres();
    varredura.mockImplementationOnce(() => { throw new Error("DOM quebrado"); });
    definirEstado({ cursores: [cursor(A_P, "u2")] });
    expect(transform()).toBe("translate(200px, 220px) scale(1)");
    expect(varredura).toHaveBeenCalledTimes(2);   // a 1ª (do índice) lançou; a 2ª é a do `campoDoPath`, sem índice
  });

  it("scope que troca de elemento: o render seguinte resolve no scope NOVO (o índice do velho não é usado)", () => {
    const varredura = prepararTres();
    definirEstado({ cursores: [cursor(A_P, "u2")] });
    expect(transform()).toBe("translate(200px, 220px) scale(1)");
    const novo = document.createElement("div");
    document.body.appendChild(novo);
    prepararScope(novo);
    criarCampo(novo, "grade:P", { left: 400, top: 100, width: 100, height: 20 });
    scopeRef.current = novo;
    const varreduraNovo = vi.spyOn(novo, "querySelectorAll");
    renderizar();   // o efeito sem lista de dependências troca o `scopeEl`
    definirEstado({ cursores: [cursor(A_P, "u2")] });
    expect(transform()).toBe("translate(450px, 110px) scale(1)");   // o meio do campo do scope novo
    expect(varreduraNovo).toHaveBeenCalled();
    expect(varredura).toHaveBeenCalledTimes(1);   // o scope velho só foi varrido no 1º render
  });
});

// Tentativa 3 do peso das setas: o PONTO de cada seta é guardado por âncora dentro de UM tique (a identidade do `resolver`). A mensagem de B muda os `cursores` e o `CursoresAoVivo` (memo) chama o `resolver` para TODAS as setas;
// com o `Map` do tique, a seta de C (mesma âncora) devolve o ponto que já tem, e só a de B é calculada. Um tique novo (relógio de 250 ms, `scroll`, `resize`, `ResizeObserver`) ou outro scope = `Map` novo = tudo de novo.
// O espião é o `pontoDaAncora` do módulo (o `vi.mock` do topo espalha `...real`, então a propriedade é trocável): 1 chamada = 1 cálculo de verdade (índice, faixas, caixa, recorte e `elementFromPoint`).
const ancoraDom = await import("@/lib/colab/ancora-dom");

describe("CursoresDoRegistro: o ponto de cada seta é guardado por âncora dentro de UM tique (tentativa 3 do peso das setas)", () => {
  const CAIXA_M: Caixa = { left: 100, top: 300, width: 200, height: 40 };
  const B1 = { chave: "c:grade:P", dx: 0.5, dy: 0.5 };    // (200, 220)
  const B2 = { chave: "c:grade:P", dx: 0.25, dy: 0.5 };   // (150, 220)
  const C1 = { chave: "c:grade:M", dx: 0.5, dy: 0.5 };    // (200, 320)
  const B3 = { chave: "c:grade:P", dx: 0.75, dy: 0.5 };   // (250, 220)
  const C2 = { chave: "c:grade:M", dx: 0.25, dy: 0.5 };   // (150, 320)
  /** B é o `u2` e C é o `u3`; cada chamada devolve objetos NOVOS com os mesmos valores (como a mensagem de B, que não mexe na âncora de C). */
  const dupla = (b: { chave: string; dx: number; dy: number }, c: { chave: string; dx: number; dy: number }) => [cursor({ ...b }, "u2"), cursor({ ...c }, "u3")];
  const transformDe = (userId: string) => document.querySelector<HTMLElement>(`[data-cursor-ao-vivo="${userId}::aba1"]`)?.style.transform;
  const B = (x: number, y: number) => `translate(${x}px, ${y}px) scale(1)`;
  const setasNaTela = () => document.querySelectorAll("[data-cursor-ao-vivo]").length;
  /** O cenário: B e C desenhadas, o scope já assentado, e o espião zerado (só conta o que vem depois). */
  function prepararDupla() {
    criarCampo(scope, "grade:M", CAIXA_M);
    renderizar();
    definirEstado({ outros: 1 });
    const espiao = vi.spyOn(ancoraDom, "pontoDaAncora");
    definirEstado({ cursores: dupla(B1, C1) });
    expect(transformDe("u2")).toBe(B(200, 220));
    expect(transformDe("u3")).toBe(B(200, 320));
    espiao.mockClear();
    return espiao;
  }

  it("1) duas setas e só a âncora de B muda DENTRO do mesmo tique: o cálculo roda 1 vez (para B) e 0 para C; C fica onde estava", () => {
    const espiao = prepararDupla();
    definirEstado({ cursores: dupla(B2, C1) });
    expect(espiao).toHaveBeenCalledTimes(1);
    expect(espiao.mock.calls[0][1]).toEqual(B2);
    expect(transformDe("u2")).toBe(B(150, 220));   // B andou
    expect(transformDe("u3")).toBe(B(200, 320));   // C não
    // e mais uma mensagem de B no mesmo tique, numa âncora nova: de novo só B
    definirEstado({ cursores: dupla(B3, C1) });
    expect(espiao).toHaveBeenCalledTimes(2);
    expect(espiao.mock.calls[1][1]).toEqual(B3);
    expect(transformDe("u2")).toBe(B(250, 220));
    expect(transformDe("u3")).toBe(B(200, 320));
    // voltar a uma âncora que já foi calculada neste tique (B1, da montagem) não calcula de novo
    definirEstado({ cursores: dupla(B1, C1) });
    expect(espiao).toHaveBeenCalledTimes(2);
    expect(transformDe("u2")).toBe(B(200, 220));
  });

  it("1b) a mesma âncora de novo no mesmo tique não calcula nada (0 chamadas) e a seta continua no mesmo ponto", () => {
    const espiao = prepararDupla();
    definirEstado({ cursores: dupla(B1, C1) });
    expect(espiao).not.toHaveBeenCalled();
    expect(transformDe("u2")).toBe(B(200, 220));
    expect(transformDe("u3")).toBe(B(200, 320));
  });

  it("1c) o `null` também é guardado: a âncora que não desenha (campo que não existe na tela de quem recebe) não é calculada de novo no mesmo tique", () => {
    const espiao = prepararDupla();
    const sumida = { chave: "c:campo-que-nao-existe", dx: 0.5, dy: 0.5 };
    definirEstado({ cursores: dupla(sumida, C1) });
    expect(espiao).toHaveBeenCalledTimes(1);
    expect(transformDe("u2")).toBeUndefined();   // sem seta
    expect(transformDe("u3")).toBe(B(200, 320));
    definirEstado({ cursores: dupla(sumida, C1) });
    expect(espiao).toHaveBeenCalledTimes(1);   // o `null` de antes vale até o tique
    expect(transformDe("u2")).toBeUndefined();
  });

  it("2) um TIQUE novo (relógio de 250 ms + 1 quadro) recalcula as duas, mesmo com as âncoras iguais", () => {
    relogioFalso();
    const espiao = prepararDupla();
    definirEstado({ cursores: dupla(B1, C1) });
    expect(espiao).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(250); });
    rodarQuadro();
    expect(espiao).toHaveBeenCalledTimes(2);
    expect(espiao.mock.calls.map((c) => c[1].chave).sort()).toEqual(["c:grade:M", "c:grade:P"]);
    // dentro do tique novo, vale de novo a regra: só a que mudou
    definirEstado({ cursores: dupla(B2, C1) });
    expect(espiao).toHaveBeenCalledTimes(3);
    // rolagem e resize também abrem tique novo
    act(() => { window.dispatchEvent(new Event("scroll")); });
    rodarQuadro();
    expect(espiao).toHaveBeenCalledTimes(5);
    act(() => { window.dispatchEvent(new Event("resize")); });
    rodarQuadro();
    expect(espiao).toHaveBeenCalledTimes(7);
  });

  it("2b) o `ResizeObserver` do scope também abre tique novo", () => {
    const observador = { aviso: null as (() => void) | null };
    vi.stubGlobal("ResizeObserver", class { constructor(cb: () => void) { observador.aviso = cb; } observe() {} disconnect() {} unobserve() {} });
    const espiao = prepararDupla();
    expect(observador.aviso).not.toBeNull();
    act(() => { observador.aviso!(); });
    rodarQuadro();
    expect(espiao).toHaveBeenCalledTimes(2);
  });

  it("3) a âncora de C muda: recalcula C (só ela), B fica", () => {
    const espiao = prepararDupla();
    definirEstado({ cursores: dupla(B1, C2) });
    expect(espiao).toHaveBeenCalledTimes(1);
    expect(espiao.mock.calls[0][1]).toEqual(C2);
    expect(transformDe("u3")).toBe(B(150, 320));
    expect(transformDe("u2")).toBe(B(200, 220));
  });

  it("4) o scope trocado recalcula: o 1º render que já lê o scope novo não herda os pontos do velho, e o resolver novo (efeito do `scopeEl`) começa com `Map` vazio", () => {
    const espiao = prepararDupla();
    const novo = document.createElement("div");
    document.body.appendChild(novo);
    prepararScope(novo);
    criarCampo(novo, "grade:P", { left: 400, top: 100, width: 100, height: 20 });
    criarCampo(novo, "grade:M", { left: 400, top: 200, width: 100, height: 20 });
    scopeRef.current = novo;
    definirEstado({ cursores: dupla(B1, C1) });   // mesmas âncoras, scope outro
    expect(transformDe("u2")).toBe(B(450, 110));
    expect(transformDe("u3")).toBe(B(450, 210));
    expect(espiao.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(espiao.mock.calls.every((c) => c[0] === novo)).toBe(true);   // nenhum ponto do scope velho foi reaproveitado
    // 4 chamadas: 2 no render que já lê o scope novo (o guarda do `Map`) + 2 no render seguinte, que o efeito do `scopeEl` abre com o resolver novo
    expect(espiao).toHaveBeenCalledTimes(4);
  });

  it("5) a mesma âncora com `dx` OU `dy` diferente é outra entrada (e os números não se emendam na chave)", () => {
    const espiao = prepararDupla();
    definirEstado({ cursores: dupla({ ...B1, dx: 0.25 }, C1) });
    expect(espiao).toHaveBeenCalledTimes(1);
    expect(transformDe("u2")).toBe(B(150, 220));
    definirEstado({ cursores: dupla({ ...B1, dy: 0.75 }, C1) });
    expect(espiao).toHaveBeenCalledTimes(2);
    expect(transformDe("u2")).toBe(B(200, 230));
    // dx=0.25/dy=0.75 e dx=0.75/dy=0.25 são entradas diferentes (a chave separa os números)
    definirEstado({ cursores: dupla({ ...B1, dx: 0.25, dy: 0.75 }, C1) });
    expect(espiao).toHaveBeenCalledTimes(3);
    expect(transformDe("u2")).toBe(B(150, 230));
    definirEstado({ cursores: dupla({ ...B1, dx: 0.75, dy: 0.25 }, C1) });
    expect(espiao).toHaveBeenCalledTimes(4);
    expect(transformDe("u2")).toBe(B(250, 210));
    // as quatro entradas ficaram guardadas: voltar a qualquer uma não calcula
    definirEstado({ cursores: dupla({ ...B1, dx: 0.25, dy: 0.75 }, C1) });
    expect(espiao).toHaveBeenCalledTimes(4);
    expect(transformDe("u2")).toBe(B(150, 230));
    // âncora de CONTÊINER com o mesmo texto e px diferentes também separa
    const tela = (dx: number, dy: number) => ({ chave: "tela:800:2000", dx, dy });
    definirEstado({ cursores: dupla(tela(300, 400), C1) });
    definirEstado({ cursores: dupla(tela(300, 401), C1) });
    expect(espiao).toHaveBeenCalledTimes(6);
    expect(transformDe("u2")).toBe(B(300, 401));
    definirEstado({ cursores: dupla(tela(300, 401), C1) });
    expect(espiao).toHaveBeenCalledTimes(6);
    // e os números não se emendam um no outro: (dx 1, dy 23) e (dx 12, dy 3) seriam o mesmo texto "123" se a chave não os separasse
    definirEstado({ cursores: dupla(tela(1, 23), C1) });
    expect(transformDe("u2")).toBe(B(1, 23));
    definirEstado({ cursores: dupla(tela(12, 3), C1) });
    expect(espiao).toHaveBeenCalledTimes(8);
    expect(transformDe("u2")).toBe(B(12, 3));
  });

  it("6) o teto do `Map` é respeitado: com `MAX_PONTOS_DO_TIQUE` âncoras tudo cabe e o render seguinte não calcula nada; com 1 a mais o `Map` limpa ao passar do teto e o render seguinte calcula de novo", () => {
    const teto = ancoraDom.MAX_PONTOS_DO_TIQUE;
    expect(teto).toBeGreaterThan(1);
    expect(teto).toBeLessThanOrEqual(256);   // número pequeno: as âncoras vêm da rede
    const muitas = (n: number) => Array.from({ length: n }, (_, i) => cursor({ chave: "c:grade:P", dx: (i + 1) / 1000, dy: 0.5 }, `p${i}`));
    relogioFalso();
    renderizar();
    definirEstado({ outros: 1 });
    const espiao = vi.spyOn(ancoraDom, "pontoDaAncora");
    definirEstado({ cursores: muitas(teto) });
    expect(espiao).toHaveBeenCalledTimes(teto);
    definirEstado({ cursores: muitas(teto) });
    expect(espiao).toHaveBeenCalledTimes(teto);   // tudo cabia: 0 cálculos novos
    // um tique novo (quadro com o relógio de 250 ms) zera o `Map` e permite medir de novo a partir do vazio
    act(() => { vi.advanceTimersByTime(250); });
    rodarQuadro();
    expect(espiao).toHaveBeenCalledTimes(2 * teto);
    espiao.mockClear();
    definirEstado({ cursores: muitas(teto + 1) });
    expect(espiao).toHaveBeenCalledTimes(1);   // as `teto` primeiras eram do tique; só a nova calcula (e o `Map` limpa para guardá-la)
    espiao.mockClear();
    definirEstado({ cursores: muitas(teto + 1) });
    // o `Map` foi limpo ao passar do teto e só guardava a última; as `teto` primeiras calculam de novo (o `Map` limpa de novo ao encher) e a última também: o `Map` nunca passa do teto
    expect(espiao).toHaveBeenCalledTimes(teto + 1);
    expect(setasNaTela()).toBe(teto + 1);   // e todas continuam desenhadas
  });

  it("7) a regra 6 (o que está por cima) continua conferida a CADA cálculo novo: a seta recalculada some atrás do modal, a guardada fica até o tique, e o tique a refaz", () => {
    relogioFalso();
    prepararDupla();
    const modal = document.createElement("div");
    document.body.appendChild(modal);
    const noTopo = vi.fn(() => modal);
    document.elementFromPoint = noTopo as unknown as typeof document.elementFromPoint;   // o modal abriu por cima de tudo
    definirEstado({ cursores: dupla(B2, C1) });
    expect(noTopo).toHaveBeenCalledTimes(1);   // só a calculada pergunta o que está por cima
    expect(transformDe("u2")).toBeUndefined();   // B recalculada: atrás do modal, não desenha
    expect(transformDe("u3")).toBe(B(200, 320));   // C: o ponto de antes, guardado ATÉ O TIQUE (a garantia de hoje: refeito em no máximo 250 ms)
    act(() => { vi.advanceTimersByTime(250); });
    rodarQuadro();
    expect(noTopo).toHaveBeenCalledTimes(3);   // o tique refaz a conta das duas, regra 6 inclusa
    expect(transformDe("u3")).toBeUndefined();   // agora C também some
  });

  it("9) em dev o StrictMode renderiza 2 vezes: a 2ª passada acha o ponto de B no `Map`, então a mensagem de B calcula 1 vez (não 2) e o tique calcula 2 vezes (não 4)", async () => {
    const { StrictMode } = await import("react");
    relogioFalso();
    criarCampo(scope, "grade:M", CAIXA_M);
    act(() => { root.render(createElement(StrictMode, null, createElement(CursoresDoRegistro, { tela: "oc-pa", registroId: ID_A, scopeRef }))); });
    definirEstado({ outros: 1 });
    const espiao = vi.spyOn(ancoraDom, "pontoDaAncora");
    definirEstado({ cursores: dupla(B1, C1) });
    espiao.mockClear();
    definirEstado({ cursores: dupla(B2, C1) });
    expect(espiao).toHaveBeenCalledTimes(1);
    expect(transformDe("u2")).toBe(B(150, 220));
    expect(transformDe("u3")).toBe(B(200, 320));
    espiao.mockClear();
    act(() => { vi.advanceTimersByTime(250); });
    rodarQuadro();
    expect(espiao).toHaveBeenCalledTimes(2);
  });

  it("10) a seta que some e VOLTA com a mesma âncora é calculada de novo, na posição de agora (o `Map` nunca vem de um tique anterior)", () => {
    const espiao = prepararDupla();
    definirEstado({ cursores: [] });   // as setas somem (sem seta o relógio de 250 ms está parado: o `Map` de antes ficaria velho)
    expect(setasNaTela()).toBe(0);
    moverCampo({ left: 100, top: 260, width: 200, height: 40 });   // uma seção abriu acima: o campo de P desceu 60 px
    espiao.mockClear();
    definirEstado({ cursores: dupla(B1, C1) });
    expect(espiao).toHaveBeenCalledTimes(2);
    expect(transformDe("u2")).toBe(B(200, 280));   // o meio do campo onde ele está AGORA, não onde estava
    expect(transformDe("u3")).toBe(B(200, 320));
  });

  it("11) o preço assumido: um duplicado que surge no MEIO do tique só esconde a seta guardada (a de C) no tique seguinte; a recalculada (a de B) é conferida na hora", () => {
    relogioFalso();
    prepararDupla();
    criarCampo(scope, "grade:M", { left: 100, top: 500, width: 200, height: 40 });   // duplicado do campo de C, no meio do tique
    definirEstado({ cursores: dupla(B2, C1) });
    expect(transformDe("u2")).toBe(B(150, 220));   // B recalculada (P segue único)
    expect(transformDe("u3")).toBe(B(200, 320));   // C guardada: o ponto de antes (ainda no 1º M), até o tique
    act(() => { vi.advanceTimersByTime(250); });
    rodarQuadro();
    expect(transformDe("u3")).toBeUndefined();   // o tique confere de novo: 2 campos M = não dá para saber qual = não desenha (nunca no lugar errado)
    expect(transformDe("u2")).toBe(B(150, 220));
  });

  it("8) entrada malformada continua como hoje: chave que não é texto, `dx` que não é número e chave longa passam pelo `pontoDaAncora` a cada render, sem lançar e sem guardar", () => {
    const espiao = prepararDupla();
    const ruins = [
      { chave: 5, dx: 0.5, dy: 0.5 },
      { chave: "c:grade:P", dx: "0.5", dy: 0.5 },
      { chave: "c:grade:P", dx: 0.5, dy: null },
      { chave: `c:${"x".repeat(300)}`, dx: 0.5, dy: 0.5 },
      null,
    ] as unknown as Array<{ chave: string; dx: number; dy: number }>;
    const cursoresRuins = () => ruins.map((a, i) => cursor(a, `r${i}`));
    expect(() => definirEstado({ cursores: [...cursoresRuins(), ...dupla(B1, C1)] })).not.toThrow();
    expect(setasNaTela()).toBe(2);   // só B e C desenham
    const primeira = espiao.mock.calls.length;
    expect(primeira).toBe(ruins.length);   // B e C estavam guardadas; as 5 ruins passaram pelo `pontoDaAncora`
    expect(() => definirEstado({ cursores: [...cursoresRuins(), ...dupla(B1, C1)] })).not.toThrow();
    expect(espiao.mock.calls.length).toBe(2 * ruins.length);   // de novo, a cada render: nada delas foi guardado
    expect(setasNaTela()).toBe(2);
  });
});
