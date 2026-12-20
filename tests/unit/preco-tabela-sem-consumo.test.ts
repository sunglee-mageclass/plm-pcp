// @vitest-environment happy-dom
// Deploy C (item 3) — a linha "Consumo de tecido" saiu INTEIRA de Preço e Custos; a base do custo de tecido é a soma dos tecidos da ficha/CAD.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement, act } from "react";
import { createRoot } from "react-dom/client";
import { PrecoTabela, type CustosBomTabela } from "@/components/planejamento/planejamento-detail/PrecoTabela";
import { previstoDaFicha } from "@/components/planejamento/planejamento-detail/custo-base";
import { totaisBom } from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";
import type { TecidoBlock } from "@/components/desenvolvimento/modelo-detail/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const ROOT = process.cwd() + "/";

function renderizar(over: Record<string, unknown> = {}) {
  const props: any = {
    markupReal: 2, precoSug: 0, precoBase: 200, precoDigitado: 200,
    draftPrecoVenda: 200, onPrecoVenda: vi.fn(), precoAnterior: null, onPrecoAnterior: vi.fn(),
    seloCusto: "estimado", custoBase: 0,
    aviamento: null, maoObraDev: 0, onAviamento: vi.fn(), materiaisBase: 0, custoPrevisto: 0,
    linhaFaixas: null, moMin: { moMax: 0, atingivel: false }, moIdeal: { moMax: 0, atingivel: false }, moMax: { moMax: 0, atingivel: false },
    moStatusFaixa: "indef", podeVerCustos: true, podeEditarCustos: true, podeEditarPreco: true, markupFaixaOn: false, podeVerPreco: true,
    planBloqueado: false,
    draftPrecoAtacado: null, onPrecoAtacado: vi.fn(), podeVerPrecoAtacado: true, podeEditarPrecoAtacado: true, atacadoFechado: false, origemInterna: true,
    ...over,
  };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => { root.render(createElement(PrecoTabela, props)); });
  return { container, unmount: () => { act(() => root.unmount()); container.remove(); } };
}

describe("Preço e Custos — sem linha 'Consumo de tecido' (Deploy C)", () => {
  for (const seloCusto of ["estimado", "previsto", "real"] as const) {
    it(`não renderiza a linha 'Consumo de tecido' nem o input consumo_tecido no selo ${seloCusto}`, () => {
      const v = renderizar({ seloCusto, custoBase: seloCusto === "estimado" ? 0 : 85 });
      expect(v.container.textContent).not.toContain("Consumo de tecido");
      expect(v.container.querySelector('[data-colab-path="consumo_tecido"]')).toBeNull();
      v.unmount();
    });
  }

  it("base do custo usa a soma de todos os tecidos da ficha (Tecido 1 + Tecido 2 + Forro)", () => {
    const mkBlock = (tipo: TecidoBlock["tipo"], numero: number, custo_previsto: number): TecidoBlock => ({
      id: `${tipo}-${numero}`, tipo, numero, artigo_id: `a-${numero}`, consumo: 1.5, loss_percent: 5,
      custo_previsto, variantes: [], multiplicadores: {}, complementos: {}, ocAllocs: {},
    });
    const totais = totaisBom({
      blocks: [mkBlock("tecido", 1, 30), mkBlock("tecido", 2, 18.5), mkBlock("forro", 1, 11.5)],
      aviamentos: [],
      etiquetas: [],
      custosAdicionais: [],
      maoObra: 20,
    });
    expect(totais.tecido).toBeCloseTo(48.5, 4);
    expect(totais.forro).toBeCloseTo(11.5, 4);
    expect(previstoDaFicha(totais)).toBeCloseTo(80, 4);

    const custosBom: CustosBomTabela = {
      totais,
      custosAdicionais: [],
      onChange: vi.fn(),
      editavel: false,
      copiados: new Set(),
      onEditado: vi.fn(),
    };
    const v = renderizar({ seloCusto: "previsto", custoBase: previstoDaFicha(totais), maoObraDev: 20, custosBom });
    expect(v.container.textContent).toContain("48,50");
    expect(v.container.textContent).toContain("11,50");
    expect(v.container.textContent).toContain("80,00");
    v.unmount();
  });

  it("PlanejamentoDetail não usa mais consumo_tecido nem tecidoMaisCaro na estimativa", () => {
    const detalhe = readFileSync(ROOT + "src/components/planejamento/PlanejamentoDetail.tsx", "utf8");
    expect(detalhe).not.toContain("consumo_tecido");
    expect(detalhe).not.toContain("tecidoMaisCaro");
    expect(detalhe).not.toContain("consumoRealBOM");
  });
});
