/**
 * Colunas de Grade (quantidade por tamanho): no nível SKU vêm os TOTAIS por tamanho (soma das cores, só-leitura);
 * no nível Cor vêm por variante (planejada editável só revenda). Ambos os níveis mostram grade — não há mais aviso de
 * "grade vazia" por nível (os avisos gradePrecisaNivelCor/gradeForaDoMenorNivel foram removidos quando o SKU passou a somar).
 * Aqui ficam só os helpers de chave/coluna de grade, puros (sem React).
 */

import { ladoTamanho } from "@/lib/tamanho";
import { ehColunaSlaDinamica } from "@/lib/exportar/sla-etapas";

const PREFIXO_PLAN = "gplan__";
const PREFIXO_REAL = "greal__";

/** `gplan__40|M` → `40|M`; `greal__…` idem; outra chave → null. */
export function tamanhoDaColunaGrade(key: string): string | null {
  if (key.startsWith(PREFIXO_PLAN)) return key.slice(PREFIXO_PLAN.length);
  if (key.startsWith(PREFIXO_REAL)) return key.slice(PREFIXO_REAL.length);
  return null;
}

/** Chave gravada em `sujas` para editar a planejada: carrega a VARIANTE (convenção R1) — `gplan__<variante_ordem>__<tam>`. */
export function chaveGradeSuja(varianteOrdem: unknown, tam: string): string {
  return `${PREFIXO_PLAN}${String(varianteOrdem)}__${tam}`;
}

/** Rótulo do cabeçalho de uma coluna dinâmica de grade: "<lado do tamanho> (plan|real)"; chave que não é de grade → null. */
export function rotuloColunaGrade(key: string, ladoDe: (tam: string) => string | null): string | null {
  const tam = tamanhoDaColunaGrade(key);
  if (tam === null) return null;
  const sufixo = key.startsWith(PREFIXO_PLAN) ? "plan" : "real";
  return `${ladoDe(tam) ?? tam} (${sufixo})`;
}

/**
 * Rótulo do cabeçalho de uma coluna do Exportar dados — o MESMO na prévia e no arquivo baixado: coluna dinâmica de grade (`gplan__40|M`) vira
 * "M (plan)"/"M (real)" (lado LETRA do tamanho); as demais vêm do mapa de rótulos do tipo; sem rótulo, a própria chave.
 */
export function rotuloDaColunaExport(rotulos: ReadonlyMap<string, string>, k: string): string {
  return rotuloColunaGrade(k, (tam) => ladoTamanho(tam, "letra")) ?? rotulos.get(k) ?? k;
}

/** true = coluna DINÂMICA de grade devolvida pelo servidor (`gplan__<tam>` / `greal__<tam>`). */
export function ehColunaGradeDinamica(key: string): boolean {
  return key.startsWith(PREFIXO_PLAN) || key.startsWith(PREFIXO_REAL);
}

/**
 * Colunas que a PRÉVIA mostra: as marcadas que o servidor devolveu (na ordem escolhida) + TODAS as colunas dinâmicas de grade que
 * o servidor devolveu (na ordem dele: tamanho × [plan, real]) + as colunas dinâmicas POR ETAPA do SLA (`sla__…`, nível 5) que a resposta trouxe.
 * As dinâmicas NÃO estão em `colunasSel` (lá só há os mestres), então filtrar só por `colunasSel` as descartava (bug do dono, 26/nov).
 * O servidor só devolve as de grade com o mestre marcado e o nível Cor; as de SLA são montadas pelo driver do Produto com o nível 5.
 */
export function colunasDaPrevia(colunasSel: string[], colunasServidor: string[]): string[] {
  const doServidor = new Set(colunasServidor);
  const escalares = colunasSel.filter((k) => doServidor.has(k));
  const jaTem = new Set(escalares);
  const dinamicas = colunasServidor.filter((k) => (ehColunaGradeDinamica(k) || ehColunaSlaDinamica(k)) && !jaTem.has(k));
  return [...escalares, ...new Set(dinamicas)];
}
