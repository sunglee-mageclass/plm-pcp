// @vitest-environment happy-dom
// Render — "CAD manda" (03/dez): o campo Consumo do BOM (`TecidosBomSecao`) fica SOMENTE LEITURA quando o CAD do mesmo
// tipo+número tem consumo > 0; segue editável (e com a sugestão "Reutilizar" do Plan. Tecido) quando o CAD está zerado.
import { describe, it, expect, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TecidosBomSecao } from "@/components/planejamento/planejamento-detail/ficha/TecidosBomSecao";
import { makeEmptyBlocks } from "@/components/desenvolvimento/modelo-detail/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function montar(extra: Record<string, unknown>) {
  const blocks = makeEmptyBlocks().map((b) => (b.tipo === "tecido" && b.numero === 1 ? { ...b, consumo: 0 } : b));
  const onChangeBlock = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(TecidosBomSecao, {
      modeloId: "m1", blocks, artigos: [], artigosForro: [], artigosEntretela: [], grades: [],
      onChangeBlock, onChangeVariante: vi.fn(), onChangeOcLinks: vi.fn(), ...extra,
    } as any)));
  });
  const input = () => container.querySelector('input[placeholder="ex. 0,000"]') as HTMLInputElement;
  return { container, onChangeBlock, input, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}

describe("TecidosBomSecao — Consumo do BOM travado quando o CAD está preenchido", () => {
  it("cadPreenchidoPorLinha → true: campo read-only, aviso 'definido no CAD', sem sugestão", () => {
    const m = montar({ cadPreenchidoPorLinha: () => true, planTecidoConsumo: { "tecido|1": 2.05 } });
    expect(m.input().readOnly).toBe(true);
    expect(m.container.querySelector('[aria-label="Consumo definido no CAD"]')).toBeTruthy();
    expect(m.container.textContent).not.toContain("Reutilizar");
    m.unmount();
  });
  it("cadPreenchidoPorLinha → false (CAD zerado): campo editável e a sugestão do Plan. Tecido segue funcionando", () => {
    const m = montar({ cadPreenchidoPorLinha: () => false, planTecidoConsumo: { "tecido|1": 2.05 } });
    expect(m.input().readOnly).toBe(false);
    expect(m.container.querySelector('[aria-label="Consumo definido no CAD"]')).toBeNull();
    const botao = [...m.container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Reutilizar");
    expect(botao).toBeTruthy();
    act(() => { botao!.click(); });
    expect(m.onChangeBlock).toHaveBeenCalledWith(expect.any(Number), { consumo: 2.05 });
    m.unmount();
  });
  it("sem a prop = editável como sempre", () => {
    const m = montar({});
    expect(m.input().readOnly).toBe(false);
    m.unmount();
  });
});
