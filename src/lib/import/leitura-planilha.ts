// Importar — Fase B: leitura da planilha por FORMATO. PURO (sem React/Supabase).
//
//  • "template" (abas Produto/Modelo/Tecido/…): fluxo de sempre — `parseAba` por descritor.
//  • "export" (planilha baixada do Exportar: abas "SKU"/"Até cor", sem aba "Produto"): o `adaptarExportProduto` devolve as `RawRow[]`
//    do descritor de PRODUTO (que seguem o pipeline normal: agregar → resolve → analisarBanco → importar_produto_linha); os OUTROS
//    tipos (Modelo/Tecido/Aviamento/Insumo) ficam vazios — o Export traz só produtos.
//
// `lerPlanilha(wb)` decide o formato UMA vez; `linhasDoDescritor(leitura, wb, desc)` devolve o `ParseResult` de cada descritor.

import type * as XLSX from "xlsx";
import { adaptarExportProdutoDetalhado, type ResultadoAdaptacao } from "./export-adapter";
import { detectarFormato, type FormatoPlanilha } from "./formato";
import { parseAba, type ParseResult } from "./parse";
import type { EntityImportDescriptor } from "./types";

export type LeituraPlanilha = {
  formato: FormatoPlanilha;
  /** Só no formato "export": linhas/avisos do adaptador. */
  adaptacao: ResultadoAdaptacao | null;
};

/** Aviso discreto mostrado na UI quando a planilha é a do Exportar. */
export const AVISO_PLANILHA_EXPORT = "Planilha do Exportar — atualizando produtos existentes";

export function lerPlanilha(wb: XLSX.WorkBook): LeituraPlanilha {
  const formato = detectarFormato(wb);
  return { formato, adaptacao: formato === "export" ? adaptarExportProdutoDetalhado(wb) : null };
}

/** Linhas cruas de UM descritor, conforme o formato. No Export só o PRODUTO tem linhas (as demais abas "não existem"). */
export function linhasDoDescritor(leitura: LeituraPlanilha, wb: XLSX.WorkBook, desc: EntityImportDescriptor): ParseResult {
  if (leitura.formato === "export") {
    if (desc.entidade !== "produto") return { sheetName: desc.sheetName, encontrada: false, linhas: [], headersDesconhecidos: [] };
    return { sheetName: desc.sheetName, encontrada: true, linhas: leitura.adaptacao?.linhas ?? [], headersDesconhecidos: leitura.adaptacao?.colunasDesconhecidas ?? [] };
  }
  return parseAba(wb, desc.sheetName, desc.colunas, "nome");
}
