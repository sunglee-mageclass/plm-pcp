// @vitest-environment happy-dom
// T8 — "Copiar nome/REF com o mouse": helpers puros de `src/lib/selecao-texto.ts`.
//   · `temTextoSelecionado` lê `window.getSelection()` (mockado: o happy-dom não seleciona de verdade);
//   · `onClickSemSelecao` ignora o clique quando há texto selecionado (soltar o mouse depois de arrastar-selecionar
//     dispara `click` no ancestral — sem a guarda o card abriria/recolheria e a seleção seria perdida);
//   · `onKeyToggle` = teclado de um `div role="button"`: Enter/Espaço (preventDefault + handler), Tab/outras não.
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { temTextoSelecionado, onClickSemSelecao, onKeyToggle } from "@/lib/selecao-texto";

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

describe("onClickSemSelecao", () => {
  it("seleção vazia → chama o handler (1×)", () => {
    selecao("");
    const h = vi.fn();
    onClickSemSelecao(h)();
    expect(h).toHaveBeenCalledTimes(1);
  });
  it("com texto selecionado ('abc') → NÃO chama", () => {
    selecao("abc");
    const h = vi.fn();
    onClickSemSelecao(h)();
    expect(h).not.toHaveBeenCalled();
  });
  it("ignora o evento que o React passa: o handler é chamado SEM argumentos", () => {
    selecao("");
    const h = vi.fn();
    const onClick = onClickSemSelecao(h) as (e?: unknown) => void;
    onClick({ type: "click" });
    expect(h).toHaveBeenCalledWith();
  });
  it("a guarda é avaliada NO CLIQUE (não ao montar o handler): a mesma função serve antes e depois de selecionar", () => {
    const h = vi.fn();
    const onClick = onClickSemSelecao(h);
    selecao("");
    onClick();
    expect(h).toHaveBeenCalledTimes(1);
    selecao("Blusa");
    onClick();
    expect(h).toHaveBeenCalledTimes(1);
  });
});

describe("onKeyToggle", () => {
  const tecla = (key: string, extra: Record<string, unknown> = {}) => ({ key, preventDefault: vi.fn(), ...extra });

  it("Enter e Espaço: preventDefault + chama o handler", () => {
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
