// @vitest-environment happy-dom
// Task 7 (dez/2026) — preço de ATACADO editável no Sheet do produto interno/importado (`PrecoTabela`): digitado direto (sem markup),
// chave própria de ver/editar, travado quando o atacado está FECHADO. O Salvar (omissão com fechado) é coberto em `fechamento-salvar.test.ts`.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement, act } from "react";
import { createRoot } from "react-dom/client";
import { PrecoTabela } from "@/components/planejamento/planejamento-detail/PrecoTabela";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const ROOT = process.cwd() + "/";
const detalhe = readFileSync(ROOT + "src/components/planejamento/PlanejamentoDetail.tsx", "utf8");

function renderizar(over: Record<string, unknown>) {
  const props: any = {
    markupReal: 2, precoSug: 0, precoBase: 100, precoDigitado: 100,
    draftPrecoVenda: 100, onPrecoVenda: vi.fn(), precoAnterior: null, onPrecoAnterior: vi.fn(),
    seloCusto: "estimado", custoBase: 50, consumo: null, consumoRealBOM: 0, precoTecidoM: 0, tecidoEstimado: 0,
    aviamento: null, maoObraDev: 0, onConsumo: vi.fn(), onAviamento: vi.fn(), materiaisBase: 0, custoPrevisto: 0,
    linhaFaixas: null, moMin: { moMax: 0, atingivel: false }, moIdeal: { moMax: 0, atingivel: false }, moMax: { moMax: 0, atingivel: false },
    moStatusFaixa: "indef", podeVerCustos: true, podeEditarCustos: true, podeEditarPreco: true, markupFaixaOn: false, podeVerPreco: true,
    planBloqueado: false,
    draftPrecoAtacado: 70, onPrecoAtacado: vi.fn(), podeVerPrecoAtacado: true, podeEditarPrecoAtacado: true, atacadoFechado: false, origemInterna: true,
    ...over,
  };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => { root.render(createElement(PrecoTabela, props)); });
  return { container, props, unmount: () => { act(() => root.unmount()); container.remove(); } };
}
const input = (c: HTMLElement) => c.querySelector<HTMLInputElement>('input[aria-label="Preço de atacado"]');

describe("PrecoTabela — linha Preço de atacado (interno)", () => {
  it("com permissão e atacado aberto: input editável com o valor e o data-colab-path do campo; markup informativo = preço ÷ custo", () => {
    const v = renderizar({});
    const el = input(v.container);
    expect(el).not.toBeNull();
    expect(el!.getAttribute("data-colab-path")).toBe("preco_atacado");
    expect(el!.value).toMatch(/70/);
    expect(v.container.textContent).toContain("1,4×"); // 70 ÷ 50
    v.unmount();
  });
  it("atacado FECHADO: só leitura (sem input), mostra o valor e explica na Obs", () => {
    const v = renderizar({ atacadoFechado: true });
    expect(input(v.container)).toBeNull();
    expect(v.container.textContent).toMatch(/R\$\s*70,00/);
    expect(v.container.textContent).toContain("preço fechado — reabra para alterar");
    v.unmount();
  });
  it("sem permissão de editar: só leitura; sem permissão de ver: '—' e nenhum valor vaza", () => {
    const ro = renderizar({ podeEditarPrecoAtacado: false });
    expect(input(ro.container)).toBeNull();
    expect(ro.container.textContent).toContain("sem permissão para editar");
    ro.unmount();
    const sv = renderizar({ podeVerPrecoAtacado: false });
    expect(input(sv.container)).toBeNull();
    expect(sv.container.textContent).toContain("sem permissão para ver o preço de atacado");
    expect(sv.container.textContent).not.toMatch(/R\$\s*70,00/);
    sv.unmount();
  });
  it("origem interna → a linha e o input de atacado aparecem", () => {
    const v = renderizar({ origemInterna: true });
    expect(input(v.container)).not.toBeNull();
    expect(v.container.textContent).toContain("Preço de atacado");
    v.unmount();
  });
  it("origem importado/revenda (origemInterna=false) → a linha de atacado NÃO aparece, nem com permissão total; o varejo segue", () => {
    const v = renderizar({ origemInterna: false, precoImportadoOff: false });
    expect(input(v.container)).toBeNull();
    expect(v.container.textContent).not.toContain("Preço de atacado");
    expect(v.container.querySelector('input[aria-label="Preço de venda"]')).not.toBeNull();
    v.unmount();
    const off = renderizar({ origemInterna: false, precoImportadoOff: true });
    expect(off.container.textContent).not.toContain("Preço de atacado");
    off.unmount();
  });
  it("o varejo continua intacto (input de Preço de venda segue)", () => {
    const v = renderizar({});
    expect(v.container.querySelector('input[aria-label="Preço de venda"]')).not.toBeNull();
    v.unmount();
  });
});

describe("PlanejamentoDetail — fiação do atacado no PrecoTabela", () => {
  it("passa draft/onChange/ver/editar/fechado; editar exige também podeEditarPlanejamento (senão o Salvar descarta em silêncio)", () => {
    expect(detalhe).toMatch(/draftPrecoAtacado=\{draft\.preco_atacado\}/);
    expect(detalhe).toMatch(/onPrecoAtacado=\{\(v\) => setDraftTracked\(\(d\) => \(\{ \.\.\.d, preco_atacado: numOr0\(v\) > 0 \? Number\(v\) : null \}\)\)\}/);
    expect(detalhe).toMatch(/podeVerPrecoAtacado=\{veAtacado\} podeEditarPrecoAtacado=\{editaAtacado && podeEditarPlanejamento\} atacadoFechado=\{atacadoFechado\}/);
    // só o INTERNO ganha a linha: `!isComprado` (revenda e importado = comprado) — nunca `!isRevenda` (cobriria o importado)
    expect(detalhe).toMatch(/origemInterna=\{!isComprado\}/);
  });
});
