// @vitest-environment happy-dom
// Render — consumo zerado (03/dez, Etapa 2b): o campo "Consumo CAD" do `CadTecidosSection` oferece "i" (InfoHover) +
// "Reutilizar" quando está 0 e há planejado no nível de cima; "Reutilizar" preenche (consumo e, se zerada, a % loss).
import { describe, it, expect, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CadTecidosSection } from "@/components/producao/cad/CadTecidosSection";
import { sugestaoConsumo } from "@/lib/consumo-sugestao";
import type { TecidoRow } from "@/components/producao/cad/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function montar(el: ReturnType<typeof createElement>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => { root.render(el); });
  return { container, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}

const linha = (patch: Partial<TecidoRow> = {}): TecidoRow => ({
  numero: 1, tipo: "tecido", artigo_id: null, consumo_cad: 0, loss_percent_cad: 0, custo_cad: 0, tamanho_folha: 0,
  preco: 30, largura: 1.4, artigo_nome: "Linho", etiqueta_lavagem_urls: [], variantes: [], ...patch,
} as TecidoRow);

// O que o `BomSecoes` passa: o consumo do BOM (nível de cima) via `sugestaoConsumo` — null com o CAD já preenchido.
const sugestaoDoBom = (t: TecidoRow) => {
  const consumo = sugestaoConsumo({ atual: t.consumo_cad, planejado: 2.05 });
  return consumo === null ? null : { consumo, loss_percent: 3, onde: "na seção 6" };
};

describe("CadTecidosSection — sugestão 'Reutilizar' do consumo (consumo zerado)", () => {
  it("campo em 0 + planejado em cima: mostra 'Reutilizar' e o clique preenche consumo e % loss (zerada)", () => {
    const updateTec = vi.fn();
    const { container, unmount } = montar(createElement(CadTecidosSection, { tecidos: [linha()], updateTec, updateVar: vi.fn(), sugestaoPorLinha: sugestaoDoBom }));
    const botao = [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Reutilizar");
    expect(botao).toBeTruthy();
    expect(container.querySelector('[aria-label="Consumo planejado no nível de cima"]')).toBeTruthy(); // o "i" do InfoHover
    act(() => { botao!.click(); });
    expect(updateTec).toHaveBeenCalledTimes(1);
    expect(updateTec).toHaveBeenCalledWith(0, { consumo_cad: 2.05, loss_percent_cad: 3 });
    unmount();
  });
  it("% loss do CAD já preenchida não é sobrescrita pelo Reutilizar", () => {
    const updateTec = vi.fn();
    const { container, unmount } = montar(createElement(CadTecidosSection, { tecidos: [linha({ loss_percent_cad: 5 })], updateTec, updateVar: vi.fn(), sugestaoPorLinha: sugestaoDoBom }));
    act(() => { [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Reutilizar")!.click(); });
    expect(updateTec).toHaveBeenCalledWith(0, { consumo_cad: 2.05 });
    unmount();
  });
  it("campo já preenchido: sem 'i' nem 'Reutilizar'", () => {
    const { container, unmount } = montar(createElement(CadTecidosSection, { tecidos: [linha({ consumo_cad: 1.9 })], updateTec: vi.fn(), updateVar: vi.fn(), sugestaoPorLinha: sugestaoDoBom }));
    expect([...container.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Reutilizar")).toBe(false);
    expect(container.querySelector('[aria-label="Consumo planejado no nível de cima"]')).toBeNull();
    unmount();
  });
  it("somente leitura ou sem a prop: nunca sugere (comportamento de sempre)", () => {
    const a = montar(createElement(CadTecidosSection, { tecidos: [linha()], updateTec: vi.fn(), updateVar: vi.fn(), sugestaoPorLinha: sugestaoDoBom, readOnly: true }));
    expect(a.container.textContent).not.toContain("Reutilizar");
    a.unmount();
    const b = montar(createElement(CadTecidosSection, { tecidos: [linha()], updateTec: vi.fn(), updateVar: vi.fn() }));
    expect(b.container.textContent).not.toContain("Reutilizar");
    b.unmount();
  });
});
