// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any */
// BlocosDoDocumento: lista reordenável dos blocos do documento (arrastar + setas ↑↓). A ORDEM de `documento.blocos` manda.
// (Sem @testing-library no projeto: padrão happy-dom + react-dom/client + act; o vitest só coleta `*.test.ts`.)
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BlocosDoDocumento } from "@/components/dashboard/relatorio/BlocosDoDocumento";
import { CONFIG_PADRAO } from "@/lib/relatorio/config";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const doc = {
  v: 1 as const, titulo: "Painel", periodo: { base: "mes_ano_card" as const }, filtros: {},
  blocos: [
    { id: "a", titulo: "Primeiro", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
    { id: "b", titulo: "Segundo", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
  ],
};

let root: Root | null = null;
let el: HTMLElement | null = null;

async function montar(over: Partial<Parameters<typeof BlocosDoDocumento>[0]> = {}) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  const props = {
    documento: doc,
    resultados: new Map<string, unknown>(),
    desatualizados: new Set<string>(),
    onReordenar: () => {},
    onEditar: () => {},
    onDuplicar: () => {},
    onRemover: () => {},
    onRenomear: () => {},
    ...over,
  };
  await act(async () => {
    root!.render(createElement(BlocosDoDocumento, props));
  });
  return el;
}

/** Botão pelo aria-label (regex), como `getByRole("button", { name })`. */
function botao(re: RegExp): HTMLButtonElement {
  const b = Array.from(el!.querySelectorAll("button")).find((x) => re.test(x.getAttribute("aria-label") ?? ""));
  if (!b) throw new Error(`botão não encontrado: ${re}`);
  return b as HTMLButtonElement;
}
const clicar = (b: HTMLElement) => act(async () => { b.click(); });

afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  el?.remove();
  root = null;
  el = null;
});

describe("BlocosDoDocumento", () => {
  it("renderiza os blocos na ordem e mostra selo desatualizado só no bloco marcado", async () => {
    await montar({ desatualizados: new Set(["b"]) });
    const itens = Array.from(el!.querySelectorAll("li"));
    expect(itens).toHaveLength(2);
    expect(itens[0].textContent).toContain("Primeiro");
    expect(itens[1].textContent).toContain("Segundo");
    expect(itens[0].textContent).not.toMatch(/desatualizado/i);
    expect(itens[1].textContent).toMatch(/desatualizado/i);
  });

  it("mostra o resumo eixos × medidas", async () => {
    await montar();
    expect(el!.textContent).toContain(" × ");
  });

  it("seta ↓ no 1º bloco chama onReordenar com a ordem trocada; ↑ do 1º e ↓ do último ficam desabilitadas", async () => {
    const onReordenar = vi.fn();
    await montar({ onReordenar });
    expect(botao(/mover.*cima.*Primeiro/i).disabled).toBe(true);
    expect(botao(/mover.*baixo.*Segundo/i).disabled).toBe(true);
    await clicar(botao(/mover.*baixo.*Primeiro/i));
    expect(onReordenar).toHaveBeenCalledWith([doc.blocos[1], doc.blocos[0]]);
  });

  it("seta ↑ no 2º bloco chama onReordenar com a ordem trocada", async () => {
    const onReordenar = vi.fn();
    await montar({ onReordenar });
    await clicar(botao(/mover.*cima.*Segundo/i));
    expect(onReordenar).toHaveBeenCalledWith([doc.blocos[1], doc.blocos[0]]);
  });

  it("Remover / Editar / Duplicar chamam o callback com o id do bloco", async () => {
    const onRemover = vi.fn();
    const onEditar = vi.fn();
    const onDuplicar = vi.fn();
    await montar({ onRemover, onEditar, onDuplicar });
    await clicar(botao(/remover.*Primeiro/i));
    await clicar(botao(/editar.*Segundo/i));
    await clicar(botao(/duplicar.*Primeiro/i));
    expect(onRemover).toHaveBeenCalledWith("a");
    expect(onEditar).toHaveBeenCalledWith("b");
    expect(onDuplicar).toHaveBeenCalledWith("a");
  });

  it("renomear: clicar no título abre o campo e o blur chama onRenomear(id, valor)", async () => {
    const onRenomear = vi.fn();
    await montar({ onRenomear });
    await clicar(botao(/renomear.*Primeiro/i));
    const input = el!.querySelector("input") as HTMLInputElement;
    expect(input.value).toBe("Primeiro");
    // setter nativo + evento `input`: é o que o React escuta no onChange.
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "Novo nome");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(onRenomear).toHaveBeenCalledWith("a", "Novo nome");
  });
});
