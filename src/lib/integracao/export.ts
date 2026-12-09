// Geração do arquivo da tela "Exportar dados": CSV (1 nível) ou Excel (2-3 níveis, 1 aba por nível).
// `montarMatriz` é PURA (testada). `baixarExport` dispara o download no navegador (testada com o `XLSX.writeFile` capturado).
// Rótulos, nomes de aba e chaves válidas vêm POR PARÂMETRO (cada TIPO de export tem os seus) — nada fixo do produto.
//
// A ORDEM das colunas vem de `colunas` (já ordenada/deduplicada pela RPC) — jsonb não preserva a ordem
// das chaves, por isso a matriz é montada por `colunas`, nunca por Object.keys da linha.
//
// COLUNAS DO ARQUIVO (Configurar guiado, dez/2026):
// - As colunas DINÂMICAS de grade (`gplan__<tam>`/`greal__<tam>`) que o servidor expande dos 2 mestres vão no arquivo (não estão no catálogo, então o
//   filtro `keysValidas` as descartava; a prévia sempre as mostrou). O cabeçalho é o mesmo da prévia (`rotuloDaColunaExport`: "M (plan)").
// - Cada aba/nível leva SÓ as colunas que valem para ELE (`colunasDoNivel` + `opts.catalogo`): a aba SKU sem Cor base/Shooting, a aba Até cor sem as
//   4 de Serviço por linha — nada de coluna toda vazia numa aba. Aba que ficaria sem NENHUMA coluna é pulada. Sem `catalogo` (ex. Armário) as colunas
//   são as mesmas em todas as abas, como sempre foi.

import * as XLSX from "xlsx";
import { ehColunaGradeDinamica, rotuloDaColunaExport } from "@/lib/exportar/grade-nivel";
import { colunasDoNivel } from "@/lib/exportar/visibilidade";
import type { CampoExport } from "@/lib/integracao/campos-export";

export type DadosExport = {
  colunas: string[];
  niveis: Record<string, Record<string, unknown>[]>;
};

/** Neutraliza CSV/formula injection: uma célula que começa com um caractere de fórmula (= + - @, ou
 *  tab/CR, que o Excel também interpreta) ganha um apóstrofo na frente, para o Excel/Sheets tratar o
 *  conteúdo como TEXTO e não executar `=HYPERLINK(...)`/`@cmd`/etc. Vale para o corpo (dado do produto, texto
 *  livre) E para o cabeçalho: o rótulo da coluna de grade carrega o tamanho cadastrado pela loja ("M (plan)"). */
function escaparCelula(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

/** Célula do arquivo: texto ou NÚMERO (célula numérica do SheetJS, tipo `n`; no .csv o número vai escrito por extenso). */
export type CelulaExport = string | number;

/**
 * Célula do CORPO. Um NÚMERO JS finito vindo do servidor (preço, peso, metros, estoque, nº de OCs, grade, versão…) vai como NÚMERO: no .xlsx (2+ níveis)
 * é CÉLULA NUMÉRICA — o SOMA do Excel a enxerga e o Excel PT-BR lê o decimal pela configuração regional (como TEXTO "113.09" ficava fora do SOMA e o
 * ponto não era decimal). Nem escape nem formatação: o sinal de menos de -113.09 não é fórmula (o Estoque previsto pode ser negativo); 0 é valor real.
 * Só TEXTO passa por `escaparCelula` (a string "-2" continua escapada); null/undefined sai vazio.
 *
 * ⚠️ No .csv (1 nível; o Armário é sempre CSV) NÃO existe tipo de célula: o arquivo é texto puro ("113.09", "00112233") e QUEM DECIDE o tipo é o Excel ao
 * abrir — um NCM "00112233" tende a virar 112233 e o ponto decimal com vírgula de separador é mal lido no Excel PT-BR. Para somar/preservar zeros: 2
 * níveis (.xlsx) ou importar o CSV como texto/dados. O número do CSV sai exato (`rawNumbers`, ver `baixarExport`).
 *
 * CÓDIGO nunca vira número NO NOSSO LADO: NCM, REF/SKU, código da aviamento/variante, Mês/Ano e Lançamento são colunas de TEXTO no banco e o servidor as
 * devolve como STRING JSON ("01234567" mantém o zero à esquerda no .xlsx); só quem o servidor manda como número JSON (numeric/integer do `to_jsonb`)
 * chega aqui como `number`. A regra é por TIPO do valor, não por chave: não há lista de colunas "texto" para manter. (Lançamento: o servidor devolve
 * '1'..'5' como texto; fica texto.)
 */
function celulaDoCorpo(v: unknown): CelulaExport {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return escaparCelula(String(v ?? ""));
}

/** Matriz (array de arrays): 1ª linha = rótulos em TEXTO (do mapa `rotulos` recebido; coluna dinâmica de grade vira "M (plan)"; sem rótulo cai na própria
 *  key; escapados); depois 1 linha por item, na ordem de `campos` — número do servidor como número, o resto como texto. */
export function montarMatriz(
  linhas: Record<string, unknown>[], campos: string[], rotulos: Map<string, string>,
): CelulaExport[][] {
  const cabecalho: CelulaExport[] = campos.map((k) => escaparCelula(rotuloDaColunaExport(rotulos, k)));
  const corpo = linhas.map((l) => campos.map((k) => celulaDoCorpo(l[k])));
  return [cabecalho, ...corpo];
}

/**
 * Baixa o arquivo. 1 aba escrita = `<nomeBase>.csv`; 2-3 abas = `<nomeBase>.xlsx` (1 aba por nível).
 * Usa só os níveis de `niveisSel` que existem em `dados.niveis`, na ordem de `opts.nomeAba` (1→2→3).
 * `opts` traz, do TIPO ativo: o mapa de rótulos, o nome da aba por nível, as chaves válidas do catálogo e (opcional) o catálogo, que liga o filtro
 * de colunas por nível.
 * Devolve `true` se gerou arquivo e `false` se NÃO havia o que escrever (nenhum nível pedido veio na resposta, ou nenhuma coluna vale para eles) —
 * a tela só diz "Arquivo gerado" no primeiro caso.
 */
export function baixarExport(
  dados: DadosExport, niveisSel: string[], nomeBase: string,
  opts: { rotulos: Map<string, string>; nomeAba: Record<string, string>; keysValidas: Set<string>; catalogo?: readonly CampoExport[] },
): boolean {
  // Segurança: só colunas do catálogo (a RPC já valida; aqui é cinto-e-suspensório) + as dinâmicas de grade (o servidor as devolve no lugar dos mestres).
  const colunas = dados.colunas.filter((k) => opts.keysValidas.has(k) || ehColunaGradeDinamica(k));
  const abas = Object.keys(opts.nomeAba)
    .filter((n) => niveisSel.includes(n) && dados.niveis[n])
    .map((n) => ({ nivel: n, colunas: opts.catalogo ? colunasDoNivel(colunas, n, opts.catalogo) : colunas }))
    .filter((a) => a.colunas.length > 0);
  if (abas.length === 0) return false;

  const wb = XLSX.utils.book_new();
  for (const a of abas) {
    const ws = XLSX.utils.aoa_to_sheet(montarMatriz(dados.niveis[a.nivel], a.colunas, opts.rotulos));
    XLSX.utils.book_append_sheet(wb, ws, opts.nomeAba[a.nivel]);
  }
  // `rawNumbers` (só vale para CSV; o .xlsx sai byte a byte igual): sem ele o formato General do SheetJS trunca número longo no CSV
  // (123456789.12 → 123456789.1; 9999999999.99 → 1E+10). Com ele o número sai exato, como o `String(v)` de antes.
  const opcoes: XLSX.WritingOptions & XLSX.Sheet2CSVOpts = { rawNumbers: true };
  XLSX.writeFile(wb, abas.length === 1 ? `${nomeBase}.csv` : `${nomeBase}.xlsx`, opcoes);
  return true;
}
