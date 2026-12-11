// Ordenação por coluna da grade "Lista" do Planejamento de Produto (PURA). 1 linha por modelo: ordena linha a linha, sempre pelo valor
// SALVO (o do servidor), nunca pelo rascunho — a linha não pode pular enquanto a pessoa digita. Vazio por último; empate mantém a ordem
// de entrada (a ordem que a TELA entregou). Mesma regra do `useSort` (`compararValores`).
import { compararValores, type SortDir } from "@/lib/comparar-valores";
import type { ColunaProduto } from "./colunas";
import { valorColuna, type LinhaProduto, type ResolverRotulo } from "./linhas";

/** Toda coluna ordena (inclusive as só-leitura: ordenar por Status/Versão/Origem é útil). */
export function colunaOrdenavel(_col: Pick<ColunaProduto, "key">): boolean {
  return true;
}

/**
 * Valor de ORDENAÇÃO da coluna. O Lançamento ordena pelo NÚMERO gravado (a ordem da lista de Cadastro › Atributos e da lista do Planejamento,
 * que também ordena pelo número), não pelo NOME que a célula mostra: renomear o 1 de "A" para "Verão" não pode embaralhar a grade. O resto = o
 * que a célula mostra (`valorColuna`).
 */
function valorOrdem(linha: LinhaProduto, col: ColunaProduto, resolver?: ResolverRotulo): string | number | null {
  if (col.key === "semana") return linha.modelo.semana ?? null;
  return valorColuna(linha, col, resolver);
}

/** Devolve as linhas na nova ordem (lista nova; a de entrada não muda). */
export function ordenarLinhasProduto(
  linhas: readonly LinhaProduto[],
  col: ColunaProduto,
  dir: SortDir,
  resolver?: ResolverRotulo,
): LinhaProduto[] {
  return [...linhas].sort((a, b) =>
    compararValores(valorOrdem(a, col, resolver), valorOrdem(b, col, resolver), dir),
  );
}
