// Fechamento de custo/preço — filtros Fechado/Aberto da lista do Planejamento (dez/2026, Task 5).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { OPCOES_FILTRO_FECHAMENTO, passaFiltroFechamento, statusFechamentoDe } from "@/lib/fechamento";

const fonte = readFileSync("src/routes/_authenticated/criacao.planejamento.tsx", "utf8");

const card = {
  custo_fechado_em: "2026-12-01T10:00:00Z",
  preco_varejo_fechado_em: null,
  // preco_atacado_fechado_em ausente (linha parcial)
};

describe("statusFechamentoDe / passaFiltroFechamento", () => {
  it("fechado = *_fechado_em preenchida; null, ausente, vazio e só espaço = aberto", () => {
    expect(statusFechamentoDe(card, "custo")).toBe("fechado");
    expect(statusFechamentoDe(card, "preco_varejo")).toBe("aberto");
    expect(statusFechamentoDe(card, "preco_atacado")).toBe("aberto");
    expect(statusFechamentoDe({ custo_fechado_em: "  " }, "custo")).toBe("aberto");
    expect(statusFechamentoDe(null, "custo")).toBe("aberto");
  });
  it("seleção vazia passa tudo; cada dimensão filtra só pela própria coluna", () => {
    expect(passaFiltroFechamento([], card, "custo")).toBe(true);
    expect(passaFiltroFechamento(["fechado"], card, "custo")).toBe(true);
    expect(passaFiltroFechamento(["aberto"], card, "custo")).toBe(false);
    expect(passaFiltroFechamento(["fechado"], card, "preco_varejo")).toBe(false);
    expect(passaFiltroFechamento(["aberto"], card, "preco_atacado")).toBe(true);
    expect(passaFiltroFechamento(["fechado", "aberto"], card, "preco_varejo")).toBe(true);
  });
  it("opções: Fechado e Aberto", () => {
    expect(OPCOES_FILTRO_FECHAMENTO).toEqual([{ id: "fechado", nome: "Fechado" }, { id: "aberto", nome: "Aberto" }]);
  });
});

describe("fiação na lista do Planejamento (âncoras de fonte)", () => {
  it("select traz as 3 colunas e há 3 useFilterState + 3 FilterButton + 3 predicados", () => {
    expect(fonte).toMatch(/\.select\("[^"]*custo_fechado_em, preco_varejo_fechado_em, preco_atacado_fechado_em/);
    for (const k of ["Custo fechado", "Preço varejo fechado", "Preço atacado fechado"]) expect(fonte).toContain(`useFilterState("planejamento", "${k}", [])`);
    for (const ch of ["custo", "preco_varejo", "preco_atacado"]) expect(fonte).toContain(`passaFiltroFechamento(`) && expect(fonte).toContain(`, m, "${ch}")`);
    for (const f of ["setFCustoFechado", "setFPrecoVarejoFechado", "setFPrecoAtacadoFechado"]) expect(fonte).toContain(`guarda.proteger(${f})`);
  });
});
