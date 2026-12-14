// Ponto de extensão de ESTILO do arquivo do Exportar dados (compartilhado pelo vermelho dos obrigatórios e pelo tecido por mês).
//
// - Este módulo reúne as CONSTANTES de cor do Excel (RGB de 6 dígitos HEXADECIMAIS, SEM `#` — são strings do arquivo, não cor de interface) e os
//   TIPOS da porta que o `baixarExport` oferece (`EstilosExport`), mais `aplicarEstilos`, que grava na planilha o que cada recurso decidiu.
// - NADA aqui sabe de recurso (produto/tecido): quem decide QUAIS células/linhas ganham estilo são funções puras de cada recurso
//   (`@/lib/exportar/obrigatorios`, …) que devolvem uma lista de `EstiloAplicado`; o `baixarExport` só repassa.
// - ZERO import da biblioteca de planilha em tempo de execução: `aplicarEstilos` recebe os `utils` do chamador (o `baixarExport` passa os do fork
//   `xlsx-js-style`, carregado sob demanda no clique). Assim este módulo — importado pelas telas e pelos recursos — NÃO puxa o fork para o pacote
//   da tela (+334 KiB gzip) nem o SheetJS inteiro; os tipos abaixo são estruturais (servem a `xlsx` e a `xlsx-js-style`).

/** Vermelho (preenchimento) da célula obrigatória que ficou vazia — "falta preencher". RGB sem `#`. */
export const COR_FALTA_OBRIGATORIO = "FFC7CE";
/** Azul claro (preenchimento) da linha de variante (cor) que tem linhas de mês logo abaixo (tecido por mês). RGB sem `#`. */
export const COR_VARIANTE_COM_MESES = "DDEBF7";
/** Cinza claro (preenchimento) das linhas de TOTAL do tecido por mês — "Total <Tipo>" e "Total geral" (o cinza padrão "Mais escuro 15%" do Excel: distinto do azul acima). RGB sem `#`. */
export const COR_LINHA_TOTAL = "D9D9D9";

/** Estilo de uma célula: preenchimento sólido (RGB sem `#`) e/ou negrito. Campo ausente = não mexe naquele aspecto. */
export type EstiloCelula = { fill?: string; bold?: boolean };

/** Uma célula a estilizar. `linha` = índice na lista de linhas DA ABA (0 = 1ª linha de dados; o cabeçalho nunca é estilizado) e `coluna` = a KEY da
 *  coluna (uma das `colunas` da aba, não o índice). */
export type EstiloAplicado = { linha: number; coluna: string; estilo: EstiloCelula };

/**
 * As duas portas que um recurso pluga no `baixarExport` (ambas por aba/nível; nenhuma é obrigatória):
 * - `linhasDaAba`: devolve as linhas que vão para a aba (ex.: o tecido por mês ACRESCENTA linhas de total). Roda ANTES de montar a matriz.
 * - `estilos`: devolve as células a estilizar, sobre as linhas FINAIS da aba (as de `linhasDaAba`) e as colunas dela.
 */
export type EstilosExport = {
  linhasDaAba?: (nivel: string, linhas: Record<string, unknown>[]) => Record<string, unknown>[];
  estilos?: (nivel: string, linhas: Record<string, unknown>[], colunas: string[]) => EstiloAplicado[];
};

/** Endereço de célula (SheetJS: `r` = linha, `c` = coluna, base 0). */
type Endereco = { r: number; c: number };
type Intervalo = { s: Endereco; e: Endereco };
/** O pedaço de `XLSX.utils` que `aplicarEstilos` usa (funções puras de endereço; iguais no `xlsx` e no `xlsx-js-style`). */
export type UtilsEndereco = {
  encode_cell(cell: Endereco): string;
  decode_range(range: string): Intervalo;
  encode_range(range: Intervalo): string;
};
/** Célula do SheetJS com o estilo do fork (`s`). */
type CelulaEstilizada = { t?: string; v?: unknown; s?: { fill?: unknown; font?: Record<string, unknown> } & Record<string, unknown> };
/** A planilha do SheetJS: endereço ("B3") → célula, mais as chaves de metadado (`!ref`, `!cols`…). Estrutural: serve a `xlsx` e a `xlsx-js-style`. */
type Planilha = Record<string, unknown>;

/**
 * Grava os estilos na planilha JÁ CRIADA (`aoa_to_sheet`). Para cada `EstiloAplicado`: a célula é `ws[encode_cell({ r: linha + 1, c })]` (+1 pula o
 * cabeçalho); se não existir (valor nulo não vira célula no SheetJS) é criada como texto vazio `{ t: "s", v: "" }` e o `!ref` cresce para cobri-la.
 * `fill` vira preenchimento sólido (`fill: { patternType: "solid", fgColor: { rgb } }`) e `bold` vira `font: { bold }`; só vai para `s` o que o estilo trouxe
 * — dois estilos na mesma célula se COMBINAM (o 2º não apaga o 1º). Tipo e valor da célula não mudam. `linha < 0` (cabeçalho) e coluna fora de `colunas`
 * são ignoradas.
 */
export function aplicarEstilos(
  ws: Planilha, aplicados: readonly EstiloAplicado[], colunas: readonly string[], utils: UtilsEndereco,
): void {
  for (const { linha, coluna, estilo } of aplicados) {
    const c = colunas.indexOf(coluna);
    if (c < 0 || linha < 0) continue;
    if (estilo.fill === undefined && estilo.bold === undefined) continue;
    const r = linha + 1; // a linha 0 da planilha é o cabeçalho
    const endereco = utils.encode_cell({ r, c });
    const cel = (ws[endereco] ??= { t: "s", v: "" }) as CelulaEstilizada;
    const s = { ...(cel.s ?? {}) };
    if (estilo.fill !== undefined) s.fill = { patternType: "solid", fgColor: { rgb: estilo.fill } };
    if (estilo.bold !== undefined) s.font = { ...(s.font ?? {}), bold: estilo.bold };
    cel.s = s;
    crescerRef(ws, r, c, utils);
  }
}

/** Faz o `!ref` da planilha cobrir (r, c). */
function crescerRef(ws: Planilha, r: number, c: number, utils: UtilsEndereco): void {
  const atual = typeof ws["!ref"] === "string" ? utils.decode_range(ws["!ref"]) : { s: { r, c }, e: { r, c } };
  if (r < atual.s.r) atual.s.r = r;
  if (c < atual.s.c) atual.s.c = c;
  if (r > atual.e.r) atual.e.r = r;
  if (c > atual.e.c) atual.e.c = c;
  ws["!ref"] = utils.encode_range(atual);
}
