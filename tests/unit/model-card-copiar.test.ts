// @vitest-environment happy-dom
// T8 — Plan. Tecido: NOME e REF do card selecionáveis com o mouse ("não consigo selecionar o nome ou o sku para copiar").
// Causas (recon §2): (1) nome/REF dentro de um <button> (o navegador não inicia seleção ali) e (2) esse <button> era a
// ÚNICA alça de arraste do dnd-kit (que apaga a seleção ao arrastar). Correção: cabeçalho = `div role="button"` (Enter/Espaço),
// nome e REF em `span.select-text`, clique ignorado com texto selecionado, e a alça vira um `button[aria-label="Arrastar"]`
// próprio (GripVertical) — só com `dragHandle`. RENDER real do `ModelCard` (molde: f4a-pt-vaga-kanban.test.ts).
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ModelCard } from "@/components/plan-tecido/ModelCard";
import type { PtSlot } from "@/lib/plan-tecido/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/integrations/supabase/client", () => {
  const chain: any = new Proxy(() => chain, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => void) => res({ data: [], error: null }) : chain),
    apply: () => chain,
  });
  return { supabase: { from: () => chain, rpc: () => Promise.resolve({ data: null, error: null }) } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/hooks/useIntegracaoEstado", () => ({ useIntegracaoEstado: () => null, useIntegracaoEstados: () => ({}) }));
vi.mock("@/hooks/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));

const NOME = "Vestido Midi Flor";
const REF = "VMF10000123";
const vaga = (over: Partial<PtSlot> = {}): PtSlot => ({ id: "s1", slot_index: 0, modelo_id: null, nome: NOME, ref: REF, materiais: [], ...over });

let desmontar: Array<() => void> = [];
function renderCard(props: Record<string, unknown>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ModelCard, { onChange: () => {}, slot: vaga(), ...props } as any)));
  });
  desmontar.push(() => { act(() => { root.unmount(); }); container.remove(); });
  return container;
}
afterEach(() => {
  desmontar.forEach((f) => f());
  desmontar = [];
  vi.restoreAllMocks();
});

const selecao = (texto: string) =>
  vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => texto } as unknown as Selection);
/** O cabeçalho clicável (nome + REF): `div[role=button][aria-expanded]`. */
const cabecalho = (c: HTMLElement) => c.querySelector('[role="button"][aria-expanded]') as HTMLElement;
const clicar = (el: Element, init: MouseEventInit = {}) =>
  act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init })); });
const tecla = (el: Element, key: string) =>
  act(() => { el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
const spans = (c: HTMLElement) => [...c.querySelectorAll("span.select-text")];

describe("ModelCard — nome e REF selecionáveis", () => {
  it("o nome NÃO está dentro de um <button> (o navegador não seleciona texto ali): o cabeçalho é um div role=button com aria-expanded", () => {
    const c = renderCard({ dragHandle: { attributes: {}, listeners: {} }, open: false, onToggleOpen: vi.fn() });
    expect([...c.querySelectorAll("button")].some((b) => b.textContent?.includes(NOME))).toBe(false);
    expect([...c.querySelectorAll("button")].some((b) => b.textContent?.includes(REF))).toBe(false);
    const h = cabecalho(c);
    expect(h).not.toBeNull();
    expect(h.tagName).toBe("DIV");
    expect(h.getAttribute("tabindex")).toBe("0");
    expect(h.textContent).toContain(NOME);
    expect(h.textContent).toContain(REF);
    expect(h.getAttribute("aria-expanded")).toBe("false");
  });
  it("aria-expanded acompanha o `open`", () => {
    const c = renderCard({ open: true, onToggleOpen: vi.fn() });
    expect(cabecalho(c).getAttribute("aria-expanded")).toBe("true");
  });
  it("nome e REF ficam em span.select-text (cursor-text)", () => {
    const c = renderCard({ open: false, onToggleOpen: vi.fn() });
    const nome = spans(c).find((s) => s.textContent === NOME);
    const ref = spans(c).find((s) => s.textContent === REF);
    expect(nome).toBeTruthy();
    expect(ref).toBeTruthy();
    expect(nome!.className).toContain("cursor-text");
    expect(ref!.className).toContain("cursor-text");
  });
});

describe("ModelCard — clique, teclado e seleção", () => {
  it("clique SEM seleção alterna (onToggleOpen 1×)", () => {
    const onToggleOpen = vi.fn();
    const c = renderCard({ open: false, onToggleOpen });
    selecao("");
    clicar(cabecalho(c));
    expect(onToggleOpen).toHaveBeenCalledTimes(1);
  });
  it("clique COM texto selecionado NÃO alterna (soltar o mouse depois de arrastar-selecionar não recolhe o card)", () => {
    const onToggleOpen = vi.fn();
    const c = renderCard({ open: false, onToggleOpen });
    selecao(NOME);
    clicar(spans(c).find((s) => s.textContent === NOME)!); // o click borbulha do span até o cabeçalho
    expect(onToggleOpen).not.toHaveBeenCalled();
  });
  it("duplo clique para selecionar: o 1º clique (ainda sem seleção) alterna 1×; o 2º, já com a palavra selecionada, é ignorado — não alterna 2×", () => {
    const onToggleOpen = vi.fn();
    const c = renderCard({ open: false, onToggleOpen });
    const alvo = spans(c).find((s) => s.textContent === NOME)!;
    selecao("");
    clicar(alvo, { detail: 1 });
    selecao("Vestido");
    clicar(alvo, { detail: 2 });
    expect(onToggleOpen).toHaveBeenCalledTimes(1);
  });
  it("Enter e Espaço alternam; Tab não", () => {
    const onToggleOpen = vi.fn();
    const c = renderCard({ open: false, onToggleOpen });
    const h = cabecalho(c);
    tecla(h, "Enter");
    expect(onToggleOpen).toHaveBeenCalledTimes(1);
    tecla(h, " ");
    expect(onToggleOpen).toHaveBeenCalledTimes(2);
    tecla(h, "Tab");
    expect(onToggleOpen).toHaveBeenCalledTimes(2);
  });
  it("sem `onToggleOpen` externo: o estado local alterna o aria-expanded (clique e Enter)", () => {
    const c = renderCard({ defaultOpen: false });
    selecao("");
    expect(cabecalho(c).getAttribute("aria-expanded")).toBe("false");
    clicar(cabecalho(c));
    expect(cabecalho(c).getAttribute("aria-expanded")).toBe("true");
    tecla(cabecalho(c), "Enter");
    expect(cabecalho(c).getAttribute("aria-expanded")).toBe("false");
  });
});

describe("ModelCard — alça de arraste própria (GripVertical)", () => {
  const alca = (c: HTMLElement) => c.querySelector('button[aria-label="Arrastar"]') as HTMLButtonElement | null;

  it("com dragHandle: a alça é um button[aria-label=Arrastar] com title e recebe attributes + listeners do dnd-kit", () => {
    const onPointerDown = vi.fn();
    const c = renderCard({
      open: false, onToggleOpen: vi.fn(),
      dragHandle: { attributes: { "aria-roledescription": "draggable", tabIndex: 0 }, listeners: { onPointerDown } },
    });
    const g = alca(c)!;
    expect(g).not.toBeNull();
    expect(g.getAttribute("type")).toBe("button");
    expect(g.getAttribute("title")).toBe("Arraste para outra categoria");
    expect(g.getAttribute("aria-roledescription")).toBe("draggable");
    expect(g.className).toContain("cursor-grab");
    act(() => { g.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true })); });
    expect(onPointerDown).toHaveBeenCalledTimes(1);
  });
  it("os listeners NÃO ficam no texto: pointerdown no nome/REF/cabeçalho não inicia arrasto (a seleção por mouse fica livre)", () => {
    const onPointerDown = vi.fn();
    const c = renderCard({ open: false, onToggleOpen: vi.fn(), dragHandle: { attributes: {}, listeners: { onPointerDown } } });
    for (const alvo of [spans(c).find((s) => s.textContent === NOME)!, spans(c).find((s) => s.textContent === REF)!, cabecalho(c)]) {
      act(() => { alvo.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true })); });
    }
    expect(onPointerDown).not.toHaveBeenCalled();
  });
  it("a alça fica FORA do cabeçalho clicável (não é interativo aninhado) e clicar nela não alterna o card", () => {
    const onToggleOpen = vi.fn();
    const c = renderCard({ open: false, onToggleOpen, dragHandle: { attributes: {}, listeners: {} } });
    const g = alca(c)!;
    expect(cabecalho(c).contains(g)).toBe(false);
    selecao("");
    clicar(g);
    expect(onToggleOpen).not.toHaveBeenCalled();
  });
  it("sem dragHandle (ex.: lista/Modo sem arrasto): não existe alça", () => {
    const c = renderCard({ open: false, onToggleOpen: vi.fn() });
    expect(alca(c)).toBeNull();
    expect(c.querySelector('[title="Arraste para outra categoria"]')).toBeNull();
  });
});
