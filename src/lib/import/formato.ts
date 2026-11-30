// Importar — Fase B: detecta se a planilha subida é a do TEMPLATE da Importação (abas "Produto"/"Modelo"/"Tecido"/…)
// ou a baixada do EXPORTAR (abas "SKU"/"Até cor", cabeçalhos = rótulos de `CAMPOS_EXPORT`). PURO (sem React/Supabase).
//
// ENTRADA: aceita o workbook do SheetJS (o que `lerWorkbook` devolve) OU um objeto `{ nomeDaAba: matriz }` (1ª linha = cabeçalho),
// que é o que os testes usam (sem abrir arquivo). `abasDoWorkbook` normaliza os dois para `AbasMatriz` com a MESMA leitura do
// `parseAba` (`header:1`, `raw:false`, `defval:""` — tudo texto).
//
// REGRA (padrão seguro = "template"): qualquer aba de TEMPLATE presente → "template". Senão é "export" se existe uma aba
// "SKU"/"Até cor" cujo cabeçalho tem ≥1 âncora exclusiva do Export ("Origem" / "REF / SKU") e ≥2 rótulos de `CAMPOS_EXPORT`.
// Arquivo de UMA aba com nome qualquer (CSV baixado com 1 nível só vira "Sheet1") também é "export" se tiver as DUAS âncoras e ≥3 rótulos.
// Vazio/ambíguo → "template".

import * as XLSX from "xlsx";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";

/** Abas = nome → matriz de linhas (1ª linha = cabeçalho). Células de qualquer tipo (viram texto na leitura). */
export type AbasMatriz = Record<string, ReadonlyArray<ReadonlyArray<unknown>>>;
export type FonteAbas = XLSX.WorkBook | AbasMatriz;
export type FormatoPlanilha = "template" | "export";

/** Abas do TEMPLATE de importação (= `sheetName` dos 5 descritores). Mantidas aqui p/ não puxar os descritores (e o Supabase). */
export const ABAS_TEMPLATE = ["Produto", "Modelo", "Tecido", "Aviamento", "Insumo"] as const;
/** Abas do EXPORT de produto (= `NOME_ABA_PRODUTO`: nível 1 "SKU" = 1 linha por produto; nível 2 "Até cor" = pai + 1 linha por cor). */
export const ABA_EXPORT_SKU = "SKU";
export const ABA_EXPORT_ATE_COR = "Até cor";
export const ABAS_EXPORT = [ABA_EXPORT_ATE_COR, ABA_EXPORT_SKU] as const;
/** Cabeçalhos que só o Export tem (o template não tem "Origem" nem "REF / SKU"). */
export const ANCORAS_EXPORT = ["Origem", "REF / SKU"] as const;

/** Normaliza nome de aba/cabeçalho: sem acento, minúsculo, "*" fora (obrigatório do template), espaços colapsados, sem BOM. */
export function normRotulo(s: unknown): string {
  return String(s ?? "")
    .replace(/^﻿/, "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/\*/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const ROTULOS_EXPORT = new Set(CAMPOS_EXPORT.map((c) => normRotulo(c.rotulo)));
const ANCORAS = new Set(ANCORAS_EXPORT.map(normRotulo));
const NOMES_TEMPLATE = new Set(ABAS_TEMPLATE.map(normRotulo));
const NOMES_EXPORT = new Set(ABAS_EXPORT.map(normRotulo));

function ehWorkbook(f: FonteAbas): f is XLSX.WorkBook {
  const w = f as Partial<XLSX.WorkBook>;
  return Array.isArray(w.SheetNames) && typeof w.Sheets === "object" && w.Sheets !== null;
}

/** Workbook (ou objeto de matrizes) → `AbasMatriz`. Mesma leitura do `parseAba` (tudo texto, sem linhas em branco). */
export function abasDoWorkbook(fonte: FonteAbas): AbasMatriz {
  if (!ehWorkbook(fonte)) return fonte;
  const out: Record<string, unknown[][]> = {};
  for (const nome of fonte.SheetNames) {
    const ws = fonte.Sheets[nome];
    if (!ws) continue;
    out[nome] = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false, defval: "", raw: false });
  }
  return out;
}

export type AbaExport = {
  /** Nome da aba como está no arquivo. */
  nome: string;
  matriz: ReadonlyArray<ReadonlyArray<unknown>>;
  /** "ate_cor" = nível 2 (pai + 1 linha por cor) · "sku" = nível 1 (1 linha por produto) · "unica" = arquivo de 1 aba com outro nome (CSV). */
  nivel: "ate_cor" | "sku" | "unica";
};

function cabecalhoNorm(matriz: ReadonlyArray<ReadonlyArray<unknown>>): string[] {
  return (matriz[0] ?? []).map(normRotulo);
}

/** Cabeçalho com cara de Export? `minRotulos` rótulos de `CAMPOS_EXPORT` + (`todasAncoras` ? as DUAS : ≥1) âncora(s). */
function pareceExport(matriz: ReadonlyArray<ReadonlyArray<unknown>>, minRotulos: number, todasAncoras: boolean): boolean {
  const h = new Set(cabecalhoNorm(matriz));
  const ancoras = [...ANCORAS].filter((a) => h.has(a)).length;
  const rotulos = [...h].filter((x) => ROTULOS_EXPORT.has(x)).length;
  return (todasAncoras ? ancoras === ANCORAS.size : ancoras >= 1) && rotulos >= minRotulos;
}

/**
 * A aba do Export a usar, ou `null` se o arquivo não é um Export. "Até cor" tem preferência sobre "SKU" (traz as cores).
 * Qualquer aba de TEMPLATE presente → `null` (padrão seguro: trata como template).
 */
export function abaDoExport(fonte: FonteAbas): AbaExport | null {
  const abas = abasDoWorkbook(fonte);
  const nomes = Object.keys(abas);
  if (nomes.some((n) => NOMES_TEMPLATE.has(normRotulo(n)))) return null;

  const achar = (alvo: string) => nomes.find((n) => normRotulo(n) === normRotulo(alvo));
  const ateCor = achar(ABA_EXPORT_ATE_COR);
  if (ateCor && pareceExport(abas[ateCor], 2, false)) return { nome: ateCor, matriz: abas[ateCor], nivel: "ate_cor" };
  const sku = achar(ABA_EXPORT_SKU);
  if (sku && pareceExport(abas[sku], 2, false)) return { nome: sku, matriz: abas[sku], nivel: "sku" };

  // CSV (1 nível baixado): 1 aba só, nome qualquer ("Sheet1") — exige as 2 âncoras e mais rótulos p/ não confundir com outra planilha.
  if (nomes.length === 1 && !NOMES_EXPORT.has(normRotulo(nomes[0])) && pareceExport(abas[nomes[0]], 3, true)) {
    return { nome: nomes[0], matriz: abas[nomes[0]], nivel: "unica" };
  }
  return null;
}

/** "export" = planilha baixada do Exportar (produto); qualquer outra coisa (template, vazio, ambíguo) = "template". */
export function detectarFormato(fonte: FonteAbas): FormatoPlanilha {
  return abaDoExport(fonte) ? "export" : "template";
}
