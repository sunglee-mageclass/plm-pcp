// Relatório personalizável × Lançamento configurável: o eixo `semana` do motor devolve o NÚMERO gravado (`chaves[i]`) e, em `rotulos[i]`, o mesmo número
// em texto. A tela e os arquivos (árvore, gráfico, CSV/PDF — todos leem `linhas[].rotulos`) mostram o NOME do Cadastro › Atributos › Lançamentos.
// Puro: o catálogo (`DIMENSOES`, espelho do SQL) NÃO muda — só o rótulo de cada valor do eixo. Chave `__sem__` (sem lançamento) fica como o motor mandou.
import type { ResultadoRelatorio } from "@/lib/relatorio/resultado";
import { nomeLancamento, type LancamentoOpcao } from "@/lib/lancamentos-opcoes";

/** Índices (na ordem dos EIXOS) em que a dimensão é `semana`. */
function indicesDoEixoLancamento(r: Pick<ResultadoRelatorio, "colunas">): number[] {
  return r.colunas.filter((c) => c.papel === "eixo").flatMap((c, i) => (c.key === "semana" ? [i] : []));
}

/** O resultado tem o eixo Lançamento (semana)? (só então vale buscar a lista de nomes). */
export const temEixoLancamento = (r: Pick<ResultadoRelatorio, "colunas">): boolean => indicesDoEixoLancamento(r).length > 0;

/** Cópia do resultado com o NOME no rótulo de cada valor do eixo `semana`; sem esse eixo devolve o MESMO objeto. */
export function aplicarNomesLancamento(r: ResultadoRelatorio, lista: readonly LancamentoOpcao[]): ResultadoRelatorio {
  const idx = indicesDoEixoLancamento(r);
  if (idx.length === 0) return r;
  const linhas = r.linhas.map((l) => {
    if (!idx.some((i) => i < l.chaves.length && l.chaves[i] !== "__sem__")) return l;
    const rotulos = [...l.rotulos];
    for (const i of idx) {
      if (i >= l.chaves.length || l.chaves[i] === "__sem__") continue;
      const nome = nomeLancamento(lista, l.chaves[i]);
      if (nome) rotulos[i] = nome;
    }
    return { ...l, rotulos };
  });
  return { ...r, linhas };
}
