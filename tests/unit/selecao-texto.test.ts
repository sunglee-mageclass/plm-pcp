// @vitest-environment happy-dom
// T8 — "Copiar nome/REF com o mouse": helpers puros de `src/lib/selecao-texto.ts`.
//   · `temTextoSelecionado` lê `window.getSelection()` (mockado: o happy-dom não seleciona de verdade);
//   · `onClickSemSelecao` ignora o clique quando há texto selecionado (soltar o mouse depois de arrastar-selecionar
//     dispara `click` no ancestral — sem a guarda o card abriria/recolheria e a seleção seria perdida) e ATRASA o clique simples
//     (~220 ms) para o DUPLO clique (selecionar uma palavra) nunca alternar o card: o 2º clique (`detail >= 2`) ou um `dblclick`
//     cancela o agendado; seleção presente na hora de disparar também cancela (timers falsos do Vitest);
//   · `onKeyToggle` = teclado de um `div role="button"`: Enter/Espaço (preventDefault + handler), Tab/outras não.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { temTextoSelecionado, onClickSemSelecao, onKeyToggle, ATRASO_CLIQUE_MS } from "@/lib/selecao-texto";

/** `texto === null` = o navegador não devolveu seleção (`getSelection()` → null). */
function selecao(texto: string | null) {
  return vi.spyOn(window, "getSelection").mockReturnValue(
    texto === null ? null : ({ toString: () => texto } as unknown as Selection),
  );
}

afterEach(() => { vi.restoreAllMocks(); });

describe("temTextoSelecionado", () => {
  it("seleção vazia → false; com texto → true; sem objeto de seleção → false", () => {
    selecao("");
    expect(temTextoSelecionado()).toBe(false);
    selecao("abc");
    expect(temTextoSelecionado()).toBe(true);
    selecao(null);
    expect(temTextoSelecionado()).toBe(false);
  });
});

describe("onClickSemSelecao — clique simples ATRASADO (duplo clique nunca alterna)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  /** Um div real com o handler no `click`, como o React faz (currentTarget = o div). */
  function alvo(h: () => void) {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const onClick = onClickSemSelecao(h);
    el.addEventListener("click", (ev) => onClick(ev as unknown as { currentTarget: EventTarget; detail: number }));
    return el;
  }
  const clique = (el: Element, detail = 1) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail }));

  it("o atraso é ~220 ms", () => {
    expect(ATRASO_CLIQUE_MS).toBe(220);
  });
  it("clique simples (sem seleção): NÃO alterna na hora; alterna 1× depois de 220 ms", () => {
    selecao("");
    const h = vi.fn();
    const el = alvo(h);
    clique(el);
    expect(h).not.toHaveBeenCalled();
    vi.advanceTimersByTime(ATRASO_CLIQUE_MS - 1);
    expect(h).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(h).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(h).toHaveBeenCalledTimes(1);
  });
  it("DUPLO clique (2º clique com detail >= 2 antes de disparar): não alterna nem uma vez", () => {
    selecao("");
    const h = vi.fn();
    const el = alvo(h);
    clique(el, 1);
    vi.advanceTimersByTime(120);
    selecao("Vestido"); // o 2º mousedown já selecionou a palavra
    clique(el, 2);
    vi.advanceTimersByTime(5000);
    expect(h).not.toHaveBeenCalled();
  });
  it("2º clique com detail >= 2 cancela mesmo SEM seleção (o duplo clique em área sem texto também não alterna)", () => {
    selecao("");
    const h = vi.fn();
    const el = alvo(h);
    clique(el, 1);
    clique(el, 2);
    clique(el, 3);
    vi.advanceTimersByTime(5000);
    expect(h).not.toHaveBeenCalled();
  });
  it("um `dblclick` antes de disparar também cancela o agendado", () => {
    selecao("");
    const h = vi.fn();
    const el = alvo(h);
    clique(el, 1);
    vi.advanceTimersByTime(100);
    el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    vi.advanceTimersByTime(5000);
    expect(h).not.toHaveBeenCalled();
  });
  it("clique simples + texto selecionado na hora de disparar → não alterna", () => {
    selecao("");
    const h = vi.fn();
    const el = alvo(h);
    clique(el);
    vi.advanceTimersByTime(100);
    selecao("Blusa");
    vi.advanceTimersByTime(5000);
    expect(h).not.toHaveBeenCalled();
  });
  it("clique que já chega com texto selecionado (soltar o mouse depois de arrastar-selecionar) → nunca agenda", () => {
    selecao("abc");
    const h = vi.fn();
    const el = alvo(h);
    clique(el);
    selecao("");
    vi.advanceTimersByTime(5000);
    expect(h).not.toHaveBeenCalled();
  });
  it("2 cliques simples separados por mais que o atraso → alterna 2×", () => {
    selecao("");
    const h = vi.fn();
    const el = alvo(h);
    clique(el);
    vi.advanceTimersByTime(ATRASO_CLIQUE_MS);
    clique(el);
    vi.advanceTimersByTime(ATRASO_CLIQUE_MS);
    expect(h).toHaveBeenCalledTimes(2);
  });
  it("o agendado é do ELEMENTO: um handler recriado a cada render (mesmo div) cancela o agendado pelo anterior", () => {
    selecao("");
    const h1 = vi.fn();
    const h2 = vi.fn();
    const el = document.createElement("div");
    const ev = (detail: number) => ({ currentTarget: el, detail });
    onClickSemSelecao(h1)(ev(1)); // render 1
    onClickSemSelecao(h2)(ev(2)); // render 2 (o card re-renderizou entre os 2 cliques): detail 2 cancela o agendado do render 1
    vi.advanceTimersByTime(5000);
    expect(h1).not.toHaveBeenCalled();
    expect(h2).not.toHaveBeenCalled();
  });
  it("sem evento (chamada direta): alterna 1× depois do atraso e ignora quando há seleção", () => {
    selecao("");
    const h = vi.fn();
    onClickSemSelecao(h)();
    expect(h).not.toHaveBeenCalled();
    vi.advanceTimersByTime(ATRASO_CLIQUE_MS);
    expect(h).toHaveBeenCalledTimes(1);
    selecao("abc");
    onClickSemSelecao(h)();
    vi.advanceTimersByTime(5000);
    expect(h).toHaveBeenCalledTimes(1);
  });
  it("o handler é chamado SEM argumentos (o evento do React é descartado)", () => {
    selecao("");
    const h = vi.fn();
    onClickSemSelecao(h)({ currentTarget: null, detail: 1 });
    vi.advanceTimersByTime(ATRASO_CLIQUE_MS);
    expect(h).toHaveBeenCalledWith();
  });
});

describe("onKeyToggle", () => {
  const tecla = (key: string, extra: Record<string, unknown> = {}) => ({ key, preventDefault: vi.fn(), ...extra });

  it("Enter e Espaço: preventDefault + chama o handler IMEDIATAMENTE (sem o atraso do clique)", () => {
    const h = vi.fn();
    const onKey = onKeyToggle(h);
    const enter = tecla("Enter");
    onKey(enter);
    expect(enter.preventDefault).toHaveBeenCalledTimes(1);
    const espaco = tecla(" ");
    onKey(espaco);
    expect(espaco.preventDefault).toHaveBeenCalledTimes(1);
    expect(h).toHaveBeenCalledTimes(2);
  });
  it("Tab (e qualquer outra tecla): não chama, não impede o padrão do navegador", () => {
    const h = vi.fn();
    const onKey = onKeyToggle(h);
    for (const k of ["Tab", "Escape", "a", "ArrowDown", "Shift"]) {
      const e = tecla(k);
      onKey(e);
      expect(e.preventDefault).not.toHaveBeenCalled();
    }
    expect(h).not.toHaveBeenCalled();
  });
  it("tecla vinda de um controle FILHO (target ≠ currentTarget) não alterna o card nem rouba o Enter/Espaço dele", () => {
    const h = vi.fn();
    const pai = document.createElement("div");
    const filho = document.createElement("span");
    pai.appendChild(filho);
    const e = tecla("Enter", { target: filho, currentTarget: pai });
    onKeyToggle(h)(e);
    expect(h).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
    // …mas quando o foco está no próprio div, alterna.
    const proprio = tecla("Enter", { target: pai, currentTarget: pai });
    onKeyToggle(h)(proprio);
    expect(h).toHaveBeenCalledTimes(1);
  });
});

describe("lista do Planejamento — só a guarda de seleção no abrir (fonte)", () => {
  it("o Card do produto abre o Sheet por `onClickSemSelecao(onOpen)` (soltar o mouse depois de selecionar nome/REF não abre o Sheet)", () => {
    const rota = readFileSync("src/routes/_authenticated/criacao.planejamento.tsx", "utf8");
    expect(rota).toContain('import { onClickSemSelecao } from "@/lib/selecao-texto";');
    expect(rota).toContain("onClick={onClickSemSelecao(onOpen)}");
    expect(rota).not.toMatch(/onClick=\{onOpen\}/);
  });
});
