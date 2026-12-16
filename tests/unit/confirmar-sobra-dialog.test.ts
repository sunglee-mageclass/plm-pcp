// @vitest-environment happy-dom
// E1 delta da sobra (D4) — `ConfirmarSobraDialog`: o diálogo ÚNICO que reconfere as cores com sobra antes do Salvar (Sheet do Planejamento e Plan. Tecido).
// Render real (react-dom + happy-dom). Texto/estrutura: título, descrição, foto (hierarquia), nome, SKU, cor, proporção, total editável, grade, mensagem; Confirmar/Cancelar;
// editar o total refaz a grade ali e a cor que fica sem sobra SAI da lista (ao perder o foco); Cancelar/Esc/clique fora nunca confirmam.
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/RequirePermission", () => ({ useReadOnly: () => false, ReadOnlyScope: ({ children }: { children: unknown }) => children }));
// a foto assinada usa o storage: o stub só registra o caminho que o diálogo escolheu
vi.mock("@/components/plan-tecido/ModeloThumb", () => ({
  ModeloThumb: ({ path, alt }: { path?: string | null; alt?: string }) => createElement("span", { "data-testid": "thumb", "data-path": path ?? "", title: alt ?? "" }),
}));

const { ConfirmarSobraDialog } = await import("@/components/shared/ConfirmarSobraDialog");
type ItemSobra = import("@/lib/grade-sobra").ItemSobra;

const GRADE_6 = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
const P1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const item = (chave: string, total: number, extra: Partial<ItemSobra> = {}): ItemSobra => ({
  chave, fotoPath: `t/${chave}.jpg`, nome: `Blusa ${chave}`, sku: `REF-${chave}`, cor: `Azul ${chave}`, proporcoes: P1233, tamanhos: GRADE_6, tipo: "letra", total, ...extra,
});

let root: Root | null = null;
let container: HTMLElement | null = null;
afterEach(() => {
  if (root) act(() => { root!.unmount(); });
  container?.remove();
  root = null;
  container = null;
  document.body.innerHTML = "";
});

function montar(props: { itens: ItemSobra[] | null; onConfirmar?: (r: any) => void; onCancelar?: () => void; pendente?: boolean }) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const onConfirmar = props.onConfirmar ?? vi.fn();
  const onCancelar = props.onCancelar ?? vi.fn();
  const render = (itens: ItemSobra[] | null) => act(() => { root!.render(createElement(ConfirmarSobraDialog, { itens, onConfirmar, onCancelar, pendente: props.pendente })); });
  render(props.itens);
  return { onConfirmar, onCancelar, render };
}

const q = <T extends Element = HTMLElement>(sel: string): T | null => document.body.querySelector<T>(sel);
const qa = (sel: string): HTMLElement[] => [...document.body.querySelectorAll<HTMLElement>(sel)];
const botao = (texto: string): HTMLButtonElement => {
  const b = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((x) => x.textContent?.trim() === texto);
  if (!b) throw new Error(`botão "${texto}" não achado`);
  return b;
};
const clicar = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
const digitar = (input: HTMLInputElement, valor: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const foco = (input: HTMLElement, ganha: boolean) => act(() => { input.dispatchEvent(new FocusEvent(ganha ? "focusin" : "focusout", { bubbles: true })); });
const totalDe = (chave: string) => q<HTMLInputElement>(`#sobra-total-${chave}`)!;

describe("ConfirmarSobraDialog — conteúdo", () => {
  it("fechado (itens null): nada na tela", () => {
    montar({ itens: null });
    expect(q('[data-testid="confirmar-sobra-dialog"]')).toBeNull();
    expect(document.body.textContent).not.toContain("Confirmar a sobra");
  });

  it("aberto: título, descrição, e por cor a foto, o nome, o SKU, a cor, a proporção, o total, a grade e a mensagem", () => {
    montar({ itens: [item("a", 74), item("b", 83, { sku: null, fotoPath: null, nome: "Vaga sem card", cor: "Verde", proporcoes: { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6 } })] });
    const txt = document.body.textContent ?? "";
    expect(txt).toContain("Confirmar a sobra pela proporção?");
    expect(txt).toContain("O total digitado continua valendo para o tecido e o pedido; a grade fica exatamente na proporção. Confira cada cor:");
    // cor A
    expect(q('[data-testid="sobra-item-a"]')?.textContent).toContain("Blusa a");
    expect(q('[data-testid="sobra-item-a"]')?.textContent).toContain("SKU REF-a");
    expect(q('[data-testid="sobra-item-a"]')?.textContent).toContain("Azul a");
    expect(q('[data-testid="sobra-item-a"]')?.textContent).toContain("1-2-3-3");
    expect(totalDe("a").value).toBe("74");
    expect(q('[data-testid="sobra-grade-a"]')?.textContent?.replace(/\s+/g, " ").trim()).toBe("PPP 8 PP 16 P 24 M 24");
    expect(q('[data-testid="sobra-msg-a"]')?.textContent).toBe("Sobram 2 peças pela proporção nesse total");
    // cor B: vaga sem SKU, proporção digitada 2-4-6-6 (a gravada, não a reduzida), 83 = 9×9 + 2
    expect(q('[data-testid="sobra-item-b"]')?.textContent).toContain("SKU —");
    expect(q('[data-testid="sobra-item-b"]')?.textContent).toContain("2-4-6-6");
    expect(q('[data-testid="sobra-grade-b"]')?.textContent?.replace(/\s+/g, " ").trim()).toBe("PPP 9 PP 18 P 27 M 27");
    // a foto: o caminho já escolhido por quem monta o item (nulo = sem foto)
    expect(qa('[data-testid="thumb"]').map((t) => t.getAttribute("data-path"))).toEqual(["t/a.jpg", ""]);
    expect(botao("Confirmar")).toBeTruthy();
    expect(botao("Cancelar")).toBeTruthy();
  });

  it("'Sobra 1 peça' no singular", () => {
    montar({ itens: [item("a", 73, { proporcoes: { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3 } })] });
    // 73 = 8×9 + 1
    expect(q('[data-testid="sobra-msg-a"]')?.textContent).toBe("Sobra 1 peça pela proporção nesse total");
  });

  it("PDF de croqui/desenho: usa a imagem-irmã (<pdf>.jpg)", () => {
    montar({ itens: [item("a", 74, { fotoPath: "t/croqui.pdf" })] });
    expect(q('[data-testid="thumb"]')?.getAttribute("data-path")).toBe("t/croqui.pdf.jpg");
  });

  it("grade no rótulo do 'Tamanho em' (número): 34 36 38 40", () => {
    montar({ itens: [item("a", 74, { tipo: "numero" })] });
    expect(q('[data-testid="sobra-grade-a"]')?.textContent?.replace(/\s+/g, " ").trim()).toBe("34 8 36 16 38 24 40 24");
  });

  it("lista vazia: 'Nenhuma cor com sobra agora.' e o Confirmar segue disponível", () => {
    montar({ itens: [] });
    expect(q('[data-testid="confirmar-sobra-vazio"]')?.textContent).toBe("Nenhuma cor com sobra agora.");
    expect(botao("Confirmar").disabled).toBe(false);
  });
});

describe("ConfirmarSobraDialog — Confirmar e Cancelar", () => {
  it("Confirmar chama onConfirmar UMA vez com os totais editados (nenhum) e todas as cores com sobra", () => {
    const { onConfirmar, onCancelar } = montar({ itens: [item("a", 74), item("b", 83)] });
    clicar(botao("Confirmar"));
    expect(onConfirmar).toHaveBeenCalledTimes(1);
    expect(onConfirmar).toHaveBeenCalledWith({ totais: {}, confirmadas: ["a", "b"] });
    expect(onCancelar).not.toHaveBeenCalled();
  });

  it("Cancelar não confirma nada", () => {
    const { onConfirmar, onCancelar } = montar({ itens: [item("a", 74)] });
    clicar(botao("Cancelar"));
    expect(onCancelar).toHaveBeenCalledTimes(1);
    expect(onConfirmar).not.toHaveBeenCalled();
  });

  it("Esc fecha como Cancelar (nada é confirmado)", () => {
    const { onConfirmar, onCancelar } = montar({ itens: [item("a", 74)] });
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(onCancelar).toHaveBeenCalled();
    expect(onConfirmar).not.toHaveBeenCalled();
  });

  it("pendente (o Salvar em voo): os botões ficam desabilitados e o Esc não fecha", () => {
    const { onCancelar } = montar({ itens: [item("a", 74)], pendente: true });
    expect(botao("Confirmar").disabled).toBe(true);
    expect(botao("Cancelar").disabled).toBe(true);
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(onCancelar).not.toHaveBeenCalled();
  });
});

describe("ConfirmarSobraDialog — editar o total", () => {
  it("74 → 75 (foco no campo): a grade segue 8/16/24/24 e a sobra passa a 3; Confirmar leva o 75", () => {
    const { onConfirmar } = montar({ itens: [item("a", 74)] });
    foco(totalDe("a"), true);
    digitar(totalDe("a"), "75");
    expect(q('[data-testid="sobra-msg-a"]')?.textContent).toBe("Sobram 3 peças pela proporção nesse total");
    expect(q('[data-testid="sobra-grade-a"]')?.textContent?.replace(/\s+/g, " ").trim()).toBe("PPP 8 PP 16 P 24 M 24");
    foco(totalDe("a"), false);
    clicar(botao("Confirmar"));
    expect(onConfirmar).toHaveBeenCalledWith({ totais: { a: 75 }, confirmadas: ["a"] });
  });

  it("74 → 72: sem sobra, a cor fica na lista enquanto o campo tem o foco e SAI ao perder o foco; a edição vale (totais {a: 72}, confirmadas [])", () => {
    const { onConfirmar } = montar({ itens: [item("a", 74), item("b", 83)] });
    foco(totalDe("a"), true);
    digitar(totalDe("a"), "72");
    expect(q('[data-testid="sobra-item-a"]')).not.toBeNull(); // ainda em foco: não some no meio da digitação
    expect(q('[data-testid="sobra-msg-a"]')).toBeNull();
    foco(totalDe("a"), false);
    expect(q('[data-testid="sobra-item-a"]')).toBeNull();
    expect(q('[data-testid="sobra-item-b"]')).not.toBeNull();
    clicar(botao("Confirmar"));
    expect(onConfirmar).toHaveBeenCalledWith({ totais: { a: 72 }, confirmadas: ["b"] });
  });

  it("ao perder o foco a cor sem sobra sai; todas saindo = 'Nenhuma cor com sobra agora.' e o Confirmar grava só os totais", () => {
    const { onConfirmar } = montar({ itens: [item("a", 74)] });
    // (o Radix já põe o foco no 1º campo ao abrir o diálogo: a cor fica até o campo perder o foco)
    digitar(totalDe("a"), "81");
    foco(totalDe("a"), false);
    expect(q('[data-testid="sobra-item-a"]')).toBeNull();
    expect(q('[data-testid="confirmar-sobra-vazio"]')?.textContent).toBe("Nenhuma cor com sobra agora.");
    clicar(botao("Confirmar"));
    expect(onConfirmar).toHaveBeenCalledWith({ totais: { a: 81 }, confirmadas: [] });
  });

  it("campo apagado ou 0: vale o total de antes (o mínimo é 1) — a cor segue na lista", () => {
    const { onConfirmar } = montar({ itens: [item("a", 74)] });
    foco(totalDe("a"), true);
    digitar(totalDe("a"), "");
    expect(q('[data-testid="sobra-item-a"]')).not.toBeNull();
    foco(totalDe("a"), false);
    expect(q('[data-testid="sobra-msg-a"]')?.textContent).toBe("Sobram 2 peças pela proporção nesse total");
    clicar(botao("Confirmar"));
    expect(onConfirmar).toHaveBeenCalledWith({ totais: {}, confirmadas: ["a"] });
  });

  it("lista NOVA (outro Salvar) recomeça do zero: a edição da lista anterior não vaza", () => {
    const { render } = montar({ itens: [item("a", 74)] });
    digitar(totalDe("a"), "81");
    foco(totalDe("a"), false);
    expect(q('[data-testid="sobra-item-a"]')).toBeNull();
    render(null);
    render([item("a", 74)]);
    expect(totalDe("a").value).toBe("74");
  });
});
