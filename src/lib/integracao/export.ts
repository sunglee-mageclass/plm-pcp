// Geração do arquivo da tela "Exportar dados": CSV (1 nível) ou Excel (2-3 níveis, 1 aba por nível).
// `montarMatriz` é PURA (testada). `baixarExport` dispara o download no navegador (não roda em happy-dom).
// Rótulos, nomes de aba e chaves válidas vêm POR PARÂMETRO (cada TIPO de export tem os seus) — nada fixo do produto.
//
// O arquivo tem de BATER com a prévia: mesmas colunas (inclusive as DINÂMICAS de grade `gplan__/greal__<tam>`, que não estão
// no catálogo), mesma ordem (`colunasDaPrevia`) e mesmos rótulos (`rotuloColunaGrade`). CSV (1 nível) usa `;` (Excel pt-BR).
//
// A ORDEM das colunas vem de `colunas` (já ordenada/deduplicada pela RPC) — jsonb não preserva a ordem
// das chaves, por isso a matriz é montada por `colunas`, nunca por Object.keys da linha.

import * as XLSX from "xlsx";
import { colunasDaPrevia, ehColunaGradeDinamica, rotuloColunaGrade } from "@/lib/exportar/grade-nivel";

export type DadosExport = {
  colunas: string[];
  niveis: Record<string, Record<string, unknown>[]>;
};

/** Neutraliza CSV/formula injection: uma célula que começa com um caractere de fórmula (= + - @, ou
 *  tab/CR, que o Excel também interpreta) ganha um apóstrofo na frente, para o Excel/Sheets tratar o
 *  conteúdo como TEXTO e não executar `=HYPERLINK(...)`/`@cmd`/etc. Rótulos (cabeçalho) são nossos,
 *  fixos — não precisam. Só o corpo (dado do produto, texto livre) é escapado. */
function escaparCelula(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

/** Matriz (array de arrays): 1ª linha = rótulos (do mapa `rotulos` recebido; sem rótulo cai na própria key);
 *  depois 1 linha por item, na ordem de `campos`. */
export function montarMatriz(
  linhas: Record<string, unknown>[], campos: string[], rotulos: Map<string, string>,
): string[][] {
  const cabecalho = campos.map((k) => rotulos.get(k) ?? k);
  const corpo = linhas.map((l) => campos.map((k) => escaparCelula(String(l[k] ?? ""))));
  return [cabecalho, ...corpo];
}

/** Escapa uma célula para CSV com separador `;` (RFC-4180 adaptado): aspas quando tem `;`, `"`, CR ou LF; `"` interno duplicado.
 *  Roda DEPOIS do `escaparCelula` (anti-injection), nunca no lugar dele. */
function citarCsv(v: string): string {
  return /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** CSV (texto) de uma matriz: separador `;`, linhas em CRLF, células citadas quando preciso e BOM UTF-8 no início
 *  (o Excel pt-BR só abre os acentos certo com o BOM). PURA. A matriz já vem com o anti-injection do `montarMatriz`. */
export function montarCsv(matriz: string[][]): string {
  return "\uFEFF" + matriz.map((linha) => linha.map(citarCsv).join(";")).join("\r\n");
}

export type OpcoesExport = {
  rotulos: Map<string, string>;
  nomeAba: Record<string, string>;
  keysValidas: Set<string>;
  /** Colunas marcadas, na ordem do usuário (as mesmas da prévia). Com ela, o arquivo = `colunasDaPrevia(colunasSel, dados.colunas)`
   *  (escalares marcados + colunas dinâmicas de grade). Sem ela, vale `dados.colunas` (ordem do servidor). */
  colunasSel?: string[];
  /** Lado do tamanho para o cabeçalho das colunas de grade (o MESMO da prévia); sem ele a coluna sai com o tamanho cru. */
  ladoDe?: (tam: string) => string | null;
};

export type ArquivoExport = {
  /** `csv` = 1 nível (`<nomeBase>.csv`, texto em `csv`); `xlsx` = 2-3 níveis (`<nomeBase>.xlsx`, 1 aba por nível em `abas`). */
  tipo: "csv" | "xlsx";
  nome: string;
  abas: { nome: string; matriz: string[][] }[];
  csv?: string;
};

/** Monta (sem I/O) o que será gravado: colunas == prévia, rótulos de grade resolvidos, matriz por nível. `null` = nenhum nível a exportar. */
export function montarArquivo(
  dados: DadosExport, niveisSel: string[], nomeBase: string, opts: OpcoesExport,
): ArquivoExport | null {
  const ordem = opts.colunasSel ? colunasDaPrevia(opts.colunasSel, dados.colunas) : dados.colunas;
  // Segurança: só colunas do catálogo OU dinâmicas de grade (a RPC já valida; aqui é cinto-e-suspensório).
  const colunas = ordem.filter((k) => opts.keysValidas.has(k) || ehColunaGradeDinamica(k));
  const ladoDe = opts.ladoDe ?? ((tam: string) => tam);
  const rotulos = new Map(opts.rotulos);
  for (const k of colunas) {
    const r = rotuloColunaGrade(k, ladoDe);
    if (r !== null) rotulos.set(k, r);
  }
  const niveis = Object.keys(opts.nomeAba).filter((n) => niveisSel.includes(n) && dados.niveis[n]);
  if (niveis.length === 0) return null;
  const abas = niveis.map((n) => ({ nome: opts.nomeAba[n], matriz: montarMatriz(dados.niveis[n], colunas, rotulos) }));
  if (abas.length === 1) return { tipo: "csv", nome: `${nomeBase}.csv`, abas, csv: montarCsv(abas[0].matriz) };
  return { tipo: "xlsx", nome: `${nomeBase}.xlsx`, abas };
}

/**
 * Baixa o arquivo. 1 nível selecionado = `<nomeBase>.csv` (separado por `;`, UTF-8 com BOM); 2-3 níveis = `<nomeBase>.xlsx`
 * (1 aba por nível). Usa só os níveis de `niveisSel` que existem em `dados.niveis`, na ordem de `opts.nomeAba` (1→2→3).
 * `opts` traz, do TIPO ativo: o mapa de rótulos, o nome da aba por nível, as chaves válidas do catálogo e (para bater com a prévia)
 * `colunasSel` + `ladoDe`.
 */
export function baixarExport(
  dados: DadosExport, niveisSel: string[], nomeBase: string, opts: OpcoesExport,
): void {
  const arq = montarArquivo(dados, niveisSel, nomeBase, opts);
  if (!arq) return;
  if (arq.tipo === "csv") {
    // Download por Blob (o `XLSX.writeFile` de .csv usa vírgula como separador).
    const url = URL.createObjectURL(new Blob([arq.csv ?? ""], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = arq.nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return;
  }
  const wb = XLSX.utils.book_new();
  for (const aba of arq.abas) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aba.matriz), aba.nome);
  XLSX.writeFile(wb, arq.nome);
}
