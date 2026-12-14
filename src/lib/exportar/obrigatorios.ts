// Exportar dados — vermelho dos OBRIGATÓRIOS da Integração: a decisão de QUAIS células do arquivo pintar (pura, testada).
//
// A lista de chaves obrigatórias vem do servidor (RPC `exportar_obrigatorios`: o que a Integração da loja cobra, já sem o que não tem coluna aqui nem o
// que o usuário não pode ver). Aqui só se olha o que JÁ está na linha: célula obrigatória vazia = vermelho. Cabeçalho nunca é pintado (o `baixarExport`
// só estiliza o corpo; `linha` = índice no corpo). O estilo em si (cor, como gravar na planilha) mora em `@/lib/integracao/export-estilo`.

import { COR_FALTA_OBRIGATORIO, type EstiloAplicado, type EstilosExport } from "@/lib/integracao/export-estilo";

/**
 * Chaves da Integração que NÃO viram vermelho no Exportar de produtos — espelho do `v_sem_coluna` da função de banco `_exportar_obrigatorios_core`:
 * `foto` e `aviamentos` (sem coluna no Exportar), `cor_apelido` (a Integração nunca cobra) e `tamanho` (só existe no nível 3, que a tela não oferece).
 * A tela usa a lista (`lerObrigatorios`) para tirar essas chaves do conjunto de obrigatórios que recebe do servidor, por segurança (cinto e suspensório).
 * Anti-drift SQL ≡ TS: `tests/unit/exportar-obrigatorios-antidrift.test.ts` lê a migration e exige os MESMOS itens.
 */
export const CHAVES_INTEGRACAO_SEM_VERMELHO = ["foto", "aviamentos", "cor_apelido", "tamanho"] as const;

const SEM_VERMELHO: ReadonlySet<string> = new Set<string>(CHAVES_INTEGRACAO_SEM_VERMELHO);

/**
 * Lê o retorno de `exportar_obrigatorios` (text[] → JSON array) como o conjunto de chaves a pintar. Cinto e suspensório: tira as de
 * `CHAVES_INTEGRACAO_SEM_VERMELHO` mesmo que o servidor as mande. `[]` é resposta VÁLIDA (a loja não cobra nada que tenha coluna aqui = ninguém é pintado);
 * qualquer coisa que não seja lista de textos (ex.: nulo) é resposta INVÁLIDA → `null`, e quem chama NÃO baixa em vez de fingir que está tudo certo.
 */
export function lerObrigatorios(data: unknown): Set<string> | null {
  if (!Array.isArray(data) || !data.every((k) => typeof k === "string")) return null;
  return new Set((data as string[]).filter((k) => !SEM_VERMELHO.has(k)));
}

/** Célula vazia: `null`, `undefined`, `""` ou só espaços. Número (inclusive 0) e o texto "0" são VALOR, não vazio. */
export function celulaVazia(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  return typeof v === "string" && v.trim() === "";
}

/** A linha é de COR (variante) do nível 2? O servidor marca só ela com `_variante_ordem` (0 = a 1ª variante, por isso `!= null`, nunca "truthy"). */
function ehLinhaDeCor(linha: Record<string, unknown>): boolean {
  return linha._variante_ordem != null;
}

/**
 * Posições (linha no corpo, key da coluna) a pintar: coluna OBRIGATÓRIA presente nos `campos` do arquivo e com a célula vazia. Percorre linha a linha e,
 * dentro dela, as colunas na ordem de `campos`. Regras por tipo de linha:
 * - `cor_base` só conta na linha de COR (a linha-pai e o nível 1 vêm sem cor por construção);
 * - `ref_sku` só conta FORA da linha de cor (nível 1 e linha-pai; na linha de cor o SKU até a cor é calculado ao vivo e pode ficar vazio sem que a
 *   Integração cobre nada — ela confere os SKUs gravados por tamanho);
 * - as demais contam em toda linha.
 */
export function celulasEmFalta(
  linhas: readonly Record<string, unknown>[], campos: readonly string[], obrigatorios: ReadonlySet<string>,
): { linha: number; coluna: string }[] {
  const colunas = campos.filter((k) => obrigatorios.has(k));
  if (colunas.length === 0) return [];
  const falta: { linha: number; coluna: string }[] = [];
  linhas.forEach((l, linha) => {
    const cor = ehLinhaDeCor(l);
    for (const coluna of colunas) {
      if (coluna === "cor_base" && !cor) continue;
      if (coluna === "ref_sku" && cor) continue;
      if (celulaVazia(l[coluna])) falta.push({ linha, coluna });
    }
  });
  return falta;
}

/** Porta `estilos` do `baixarExport` para o vermelho: pinta de `COR_FALTA_OBRIGATORIO` cada célula de `celulasEmFalta`. Não mexe nas linhas da aba. */
export function estilosVermelho(obrigatorios: ReadonlySet<string>): EstilosExport {
  return {
    estilos: (_nivel, linhas, colunas): EstiloAplicado[] =>
      celulasEmFalta(linhas, colunas, obrigatorios).map(({ linha, coluna }) => ({ linha, coluna, estilo: { fill: COR_FALTA_OBRIGATORIO } })),
  };
}
