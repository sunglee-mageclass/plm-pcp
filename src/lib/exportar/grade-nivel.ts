/**
 * Colunas de Grade (quantidade por tamanho) só se preenchem no nível 2 (Cor): a grade é por variante×tamanho.
 * Lógica pura (sem React) para a aba Exportar dados avisar quando o usuário marcou grade sem o nível Cor.
 */
export const CHAVES_GRADE_MESTRE = ["grade_qtd_planejada", "grade_qtd_real"] as const;

/** true = há mestre de grade marcado e o nível "2" (Cor) NÃO está marcado → as colunas de grade ficariam vazias. */
export function gradePrecisaNivelCor(colunasSel: string[], niveisSel: string[]): boolean {
  return colunasSel.some((k) => (CHAVES_GRADE_MESTRE as readonly string[]).includes(k)) && !niveisSel.includes("2");
}

/**
 * true = há mestre de grade marcado, o nível "2" (Cor) está marcado MAS a prévia mostra outro nível (o menor marcado, ex. "1" SKU):
 * a grade mora nas linhas de COR, então nas linhas do SKU as colunas de grade ficam vazias (e não editáveis). `niveisSel` vem na ordem do driver.
 */
export function gradeForaDoMenorNivel(colunasSel: string[], niveisSel: string[]): boolean {
  const temMestre = colunasSel.some((k) => (CHAVES_GRADE_MESTRE as readonly string[]).includes(k));
  return temMestre && niveisSel.includes("2") && niveisSel[0] !== "2";
}

/** Níveis marcados + o "2", na ordem dos níveis do driver (idempotente se o "2" já estava marcado). */
export function niveisComCor(niveisSel: string[], todos: string[]): string[] {
  return todos.filter((v) => niveisSel.includes(v) || v === "2");
}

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

/** true = coluna DINÂMICA de grade devolvida pelo servidor (`gplan__<tam>` / `greal__<tam>`). */
export function ehColunaGradeDinamica(key: string): boolean {
  return key.startsWith(PREFIXO_PLAN) || key.startsWith(PREFIXO_REAL);
}

/**
 * Colunas que a PRÉVIA mostra: as marcadas que o servidor devolveu (na ordem escolhida) + TODAS as colunas dinâmicas de grade que
 * o servidor devolveu (na ordem dele: tamanho × [plan, real]). As dinâmicas NÃO estão em `colunasSel` (lá só há os 2 mestres),
 * então filtrar só por `colunasSel` as descartava (bug do dono, 26/nov). O servidor só as devolve com o mestre marcado e o nível Cor.
 */
export function colunasDaPrevia(colunasSel: string[], colunasServidor: string[]): string[] {
  const doServidor = new Set(colunasServidor);
  const escalares = colunasSel.filter((k) => doServidor.has(k));
  const jaTem = new Set(escalares);
  const grade = colunasServidor.filter((k) => ehColunaGradeDinamica(k) && !jaTem.has(k));
  return [...escalares, ...new Set(grade)];
}
