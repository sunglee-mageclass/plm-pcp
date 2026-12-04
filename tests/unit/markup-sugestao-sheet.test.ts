// T8 (Markup avançado no Sheet) — testes da função pura `acharCombinacao` (casa a combinação do card
// na matriz pelas dims que o Sheet conhece: linha/grupo/categoria/sub1; cat.tecido/sub.tecido ficam de
// fora). Lógica em src/components/planejamento/planejamento-detail/useSugestaoMarkup.ts.
import { describe, it, expect } from "vitest";
import { acharCombinacao, type DimsModelo } from "@/components/planejamento/planejamento-detail/useSugestaoMarkup";
import type { ComboMatriz } from "@/components/cadastro/markup/markup-data";

function combo(p: Partial<ComboMatriz>): ComboMatriz {
  return {
    linha_id: null, linha_nome: null,
    grupo_id: null, grupo_nome: null,
    categoria_id: null, categoria_nome: null,
    subcategoria1_id: null, subcategoria1_nome: null,
    categoria_tecido_id: null, categoria_tecido_nome: null,
    subcategoria_tecido_id: null, subcategoria_tecido_nome: null,
    qtd: 1, precos: [], custos: [],
    markup: null, preco_min: null, preco_max: null, modelos_alvo: null, ocasiao: null,
    modelos: [],
    ...p,
  };
}

const DIMS: DimsModelo = { linhaId: "L1", grupoId: "G1", categoriaId: "C1", subcategoria1Id: "S1" };

describe("acharCombinacao", () => {
  it("casa pela chave de 4 dims (linha/grupo/categoria/sub1)", () => {
    const c = combo({ linha_id: "L1", grupo_id: "G1", categoria_id: "C1", subcategoria1_id: "S1", markup: 5.3 });
    const outra = combo({ linha_id: "L9", grupo_id: "G1", categoria_id: "C1", subcategoria1_id: "S1", markup: 2.0 });
    expect(acharCombinacao([outra, c], DIMS)?.markup).toBe(5.3);
  });

  it("casa null do card com null da combinação (COALESCE-sentinela)", () => {
    const c = combo({ linha_id: null, grupo_id: "G1", categoria_id: "C1", subcategoria1_id: "S1", markup: 4 });
    const dims: DimsModelo = { ...DIMS, linhaId: null };
    expect(acharCombinacao([c], dims)?.markup).toBe(4);
  });

  it("devolve null quando nenhuma combinação casa", () => {
    const c = combo({ linha_id: "OUTRA", grupo_id: "G1", categoria_id: "C1", subcategoria1_id: "S1" });
    expect(acharCombinacao([c], DIMS)).toBeNull();
  });

  it("empate por cat.tecido (derivada, fora do casamento) → escolhe a de MAIOR qtd", () => {
    const menor = combo({ linha_id: "L1", grupo_id: "G1", categoria_id: "C1", subcategoria1_id: "S1", categoria_tecido_id: "T1", qtd: 2, markup: 3 });
    const maior = combo({ linha_id: "L1", grupo_id: "G1", categoria_id: "C1", subcategoria1_id: "S1", categoria_tecido_id: "T2", qtd: 5, markup: 7 });
    expect(acharCombinacao([menor, maior], DIMS)?.markup).toBe(7);
  });

  it("lista vazia → null", () => {
    expect(acharCombinacao([], DIMS)).toBeNull();
  });
});
