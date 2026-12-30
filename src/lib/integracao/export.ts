// Geração do arquivo da tela "Exportar dados": CSV (1 nível) ou Excel (2-3 níveis, 1 aba por nível; ou 1 aba quando o recurso força o Excel).
// `montarMatriz` é PURA (testada). `baixarExport` dispara o download no navegador (testada com o `XLSX.writeFile` capturado).
// Rótulos, nomes de aba e chaves válidas vêm POR PARÂMETRO (cada TIPO de export tem os seus) — nada fixo do produto.
//
// A ORDEM das colunas vem de `colunas` (já ordenada/deduplicada pela RPC) — jsonb não preserva a ordem
// das chaves, por isso a matriz é montada por `colunas`, nunca por Object.keys da linha.
//
// COLUNAS DO ARQUIVO (Configurar guiado, dez/2026):
// - As colunas DINÂMICAS de grade (`gplan__<tam>`/`greal__<tam>`) que o servidor expande dos 2 mestres vão no arquivo (não estão no catálogo, então o
//   filtro `keysValidas` as descartava; a prévia sempre as mostrou). O cabeçalho é o mesmo da prévia (`rotuloDaColunaExport`: "M (plan)").
//   O mesmo vale para as colunas por etapa do SLA (`sla__<etapa>__<parte>`, pos-f): só na aba do nível "5"; o cabeçalho vem de `opts.rotulos` (o driver devolve `rotulosExtras`).
// - Cada aba/nível leva SÓ as colunas que valem para ELE (`colunasDoNivel` + `opts.catalogo`): a aba SKU sem Cor base/Shooting, a aba Até cor sem as
//   4 de Serviço por linha — nada de coluna toda vazia numa aba. Aba que ficaria sem NENHUMA coluna é pulada. Sem `catalogo` (ex. Armário) as colunas
//   são as mesmas em todas as abas, como sempre foi.
//
// ESTILO DE CÉLULA (T5 do lote Exportar): este é o ÚNICO arquivo (com `export-estilo.ts`, que só recebe a planilha pronta) que importa `xlsx-js-style` — o fork
// do SheetJS 0.18.5 que sabe gravar cor/negrito. Ele é vulnerável na LEITURA (CVE-2023-30533, CVE-2024-22363), por isso só serve para ESCREVER o que nós
// montamos e nunca lê arquivo do usuário; toda leitura (Importar) e as demais escritas usam o `xlsx` oficial 0.20.3 (anti-drift:
// tests/unit/xlsx-js-style-so-no-export.test.ts). O fork é carregado SOB DEMANDA (`import()` no clique de Baixar): ~+334 KiB gzip que não entram no pacote da
// tela. Cada recurso decide os estilos por funções puras (`opts.estilos`); nenhum estilo é decidido aqui por tipo de recurso.

import type * as XLSXTipos from "xlsx-js-style";
import { ehColunaGradeDinamica, rotuloDaColunaExport } from "@/lib/exportar/grade-nivel";
import { colunasDoNivel } from "@/lib/exportar/visibilidade";
import { ehColunaSlaDinamica } from "@/lib/exportar/sla-etapas";
import type { CampoExport } from "@/lib/integracao/campos-export";
import { aplicarEstilos, type EstilosExport } from "@/lib/integracao/export-estilo";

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

/** O fork é CJS: o `import()` entrega o `module.exports` em `default` (e o namespace, conforme o empacotador). */
async function carregarXlsxComEstilo(): Promise<typeof XLSXTipos> {
  const m = (await import("xlsx-js-style")) as typeof XLSXTipos & { default?: typeof XLSXTipos };
  return m.default ?? m;
}

/**
 * Baixa o arquivo. 1 aba escrita = `<nomeBase>.csv`; 2-3 abas = `<nomeBase>.xlsx` (1 aba por nível); `opts.forcarXlsx` sai `.xlsx` mesmo com 1 aba
 * (CSV não tem cor). Usa só os níveis de `niveisSel` que existem em `dados.niveis`, na ordem de `opts.nomeAba` (1→2→3).
 * `opts` traz, do TIPO ativo: o mapa de rótulos, o nome da aba por nível, as chaves válidas do catálogo e (opcional) o catálogo, que liga o filtro
 * de colunas por nível; e, do RECURSO, as duas portas de `estilos` (`linhasDaAba` troca as linhas da aba antes de montar; `estilos` devolve as células a
 * pintar/negritar depois) — sem `estilos` o arquivo sai como sempre (sem estilo algum).
 * É ASSÍNCRONA porque carrega o fork de estilo só na hora de gerar o arquivo. Devolve `true` se gerou arquivo e `false` se NÃO havia o que escrever
 * (nenhum nível pedido veio na resposta, ou nenhuma coluna vale para eles; nesse caso a biblioteca nem é carregada) — a tela só diz "Arquivo gerado"
 * no primeiro caso.
 */
export async function baixarExport(
  dados: DadosExport, niveisSel: string[], nomeBase: string,
  opts: {
    rotulos: Map<string, string>; nomeAba: Record<string, string>; keysValidas: Set<string>; catalogo?: readonly CampoExport[];
    estilos?: EstilosExport; forcarXlsx?: boolean;
  },
): Promise<boolean> {
  // Segurança: só colunas do catálogo (a RPC já valida; aqui é cinto-e-suspensório) + as dinâmicas de grade (o servidor as devolve no lugar dos mestres) + as dinâmicas
  // por etapa do SLA (`sla__…`: o driver do Produto as monta para o nível 5; `colunasDoNivel` as deixa só nessa aba).
  const colunas = dados.colunas.filter((k) => opts.keysValidas.has(k) || ehColunaGradeDinamica(k) || ehColunaSlaDinamica(k));
  const abas = Object.keys(opts.nomeAba)
    .filter((n) => niveisSel.includes(n) && dados.niveis[n])
    .map((n) => ({ nivel: n, colunas: opts.catalogo ? colunasDoNivel(colunas, n, opts.catalogo) : colunas }))
    .filter((a) => a.colunas.length > 0);
  if (abas.length === 0) return false;

  const XLSX = await carregarXlsxComEstilo();
  const wb = XLSX.utils.book_new();
  for (const a of abas) {
    // Porta 1: o recurso pode trocar as linhas da aba (ex.: acrescentar totais). Porta 2: estilos sobre ESSAS linhas finais e as colunas da aba.
    const linhas = opts.estilos?.linhasDaAba?.(a.nivel, dados.niveis[a.nivel]) ?? dados.niveis[a.nivel];
    const ws = XLSX.utils.aoa_to_sheet(montarMatriz(linhas, a.colunas, opts.rotulos));
    aplicarEstilos(ws, opts.estilos?.estilos?.(a.nivel, linhas, a.colunas) ?? [], a.colunas, XLSX.utils);
    XLSX.utils.book_append_sheet(wb, ws, opts.nomeAba[a.nivel]);
  }
  // `rawNumbers` (só vale para CSV; o .xlsx sai byte a byte igual): sem ele o formato General do SheetJS trunca número longo no CSV
  // (123456789.12 → 123456789.1; 9999999999.99 → 1E+10). Com ele o número sai exato, como o `String(v)` de antes.
  const opcoes: XLSXTipos.WritingOptions & XLSXTipos.Sheet2CSVOpts = { rawNumbers: true };
  XLSX.writeFile(wb, abas.length > 1 || opts.forcarXlsx ? `${nomeBase}.xlsx` : `${nomeBase}.csv`, opcoes);
  return true;
}
