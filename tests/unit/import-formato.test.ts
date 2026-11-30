// Importar — Fase B, Task 1: detector de formato (template × export). Fixtures = objetos `{ aba: matriz }` (sem .xlsx real);
// um caso usa o workbook do SheetJS EM MEMÓRIA p/ provar o caminho do `lerWorkbook`.
import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { abaDoExport, abasDoWorkbook, detectarFormato, normRotulo, type AbasMatriz } from "@/lib/import/formato";
import { montarMatriz } from "@/lib/integracao/export";
import { rotulosDoTipo } from "@/lib/exportar/campos-por-tipo";

const ROT = rotulosDoTipo("produto");
/** Matriz IGUAL à que o Exportar gera (`montarMatriz`): cabeçalho = rótulos de CAMPOS_EXPORT. */
const exportMatriz = (campos: string[]) =>
  montarMatriz([{ nome: "Camisa", ref_sku: "PRVE00000012", origem: "revenda", grupo: "Roupas" }], campos, ROT);
const CAMPOS = ["nome", "ref_sku", "origem", "grupo", "categoria", "preco_venda"];

const TEMPLATE: AbasMatriz = {
  Produto: [["Tipo (Revenda | Importado) *", "Nome *", "REF", "Grupo *", "Categoria *"], ["revenda", "Camisa", "", "Roupas", "Camisa"]],
};

describe("normRotulo", () => {
  it("tira acento, '*', BOM e espaços; minúsculo", () => {
    expect(normRotulo("  Até   cor ")).toBe("ate cor");
    expect(normRotulo("﻿Nome *")).toBe("nome");
    expect(normRotulo("REF / SKU")).toBe("ref / sku");
  });
});

describe("detectarFormato", () => {
  it("abas 'SKU' + 'Até cor' com cabeçalhos do Export → export", () => {
    const f: AbasMatriz = { SKU: exportMatriz(CAMPOS), "Até cor": exportMatriz(CAMPOS) };
    expect(detectarFormato(f)).toBe("export");
  });
  it("só 'Até cor' → export", () => {
    expect(detectarFormato({ "Até cor": exportMatriz(CAMPOS) })).toBe("export");
  });
  it("só 'SKU' → export", () => {
    expect(detectarFormato({ SKU: exportMatriz(CAMPOS) })).toBe("export");
  });
  it("nome da aba tolera acento/caixa ('ate cor')", () => {
    expect(detectarFormato({ "ate COR": exportMatriz(CAMPOS) })).toBe("export");
  });
  it("aba 'Produto' do template → template", () => {
    expect(detectarFormato(TEMPLATE)).toBe("template");
  });
  it.each(["Modelo", "Tecido", "Aviamento", "Insumo"])("aba '%s' do template → template", (aba) => {
    expect(detectarFormato({ [aba]: [["Nome *"], ["x"]] })).toBe("template");
  });
  it("template + abas do Export juntas = ambíguo → template (padrão seguro)", () => {
    expect(detectarFormato({ ...TEMPLATE, SKU: exportMatriz(CAMPOS) })).toBe("template");
  });
  it("vazio (sem abas, aba sem linhas) → template", () => {
    expect(detectarFormato({})).toBe("template");
    expect(detectarFormato({ SKU: [] })).toBe("template");
    expect(detectarFormato({ "Até cor": [[]] })).toBe("template");
  });
  it("aba com nome do Export mas cabeçalhos que NÃO são do Export → template", () => {
    expect(detectarFormato({ SKU: [["Codigo", "Descrição livre"], ["1", "x"]] })).toBe("template");
  });
  it("aba 'SKU' só com rótulos comuns, sem âncora exclusiva (Origem / REF / SKU) → template", () => {
    expect(detectarFormato({ SKU: exportMatriz(["nome", "grupo", "categoria"]) })).toBe("template");
  });
  it("âncora sozinha, sem outros rótulos do Export → template", () => {
    expect(detectarFormato({ SKU: [["Origem", "coluna x"], ["revenda", "1"]] })).toBe("template");
  });
  it("CSV de 1 aba com nome qualquer ('Sheet1') + as 2 âncoras → export", () => {
    expect(detectarFormato({ Sheet1: exportMatriz(CAMPOS) })).toBe("export");
  });
  it("CSV de 1 aba com UMA âncora só ('Origem' sem 'REF / SKU') → template", () => {
    expect(detectarFormato({ Sheet1: exportMatriz(["nome", "origem", "grupo", "categoria"]) })).toBe("template");
  });
  it("2 abas com nomes quaisquer → template (só vale o arquivo de 1 aba)", () => {
    expect(detectarFormato({ A: exportMatriz(CAMPOS), B: exportMatriz(CAMPOS) })).toBe("template");
  });
  it("cabeçalho com BOM no 1º rótulo (CSV do Excel) ainda casa", () => {
    const m = exportMatriz(CAMPOS).map((l) => [...l]);
    m[0][0] = "﻿" + m[0][0];
    expect(detectarFormato({ "Até cor": m })).toBe("export");
  });
});

describe("abaDoExport", () => {
  it("prefere 'Até cor' sobre 'SKU'", () => {
    const a = abaDoExport({ SKU: exportMatriz(CAMPOS), "Até cor": exportMatriz(CAMPOS) });
    expect(a?.nome).toBe("Até cor");
    expect(a?.nivel).toBe("ate_cor");
  });
  it("só 'SKU' → nível sku; CSV → unica; template → null", () => {
    expect(abaDoExport({ SKU: exportMatriz(CAMPOS) })?.nivel).toBe("sku");
    expect(abaDoExport({ Sheet1: exportMatriz(CAMPOS) })?.nivel).toBe("unica");
    expect(abaDoExport(TEMPLATE)).toBeNull();
  });
});

describe("workbook do SheetJS (o que o lerWorkbook devolve) — em memória", () => {
  const wbDe = (abas: Record<string, string[][]>) => {
    const wb = XLSX.utils.book_new();
    for (const [nome, m] of Object.entries(abas)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(m), nome);
    return wb;
  };
  it("Export → 'export'", () => {
    expect(detectarFormato(wbDe({ SKU: exportMatriz(CAMPOS), "Até cor": exportMatriz(CAMPOS) }))).toBe("export");
  });
  it("template → 'template'; workbook vazio → 'template'", () => {
    expect(detectarFormato(wbDe({ Produto: [["Tipo", "Nome"], ["revenda", "X"]] }))).toBe("template");
    expect(detectarFormato(XLSX.utils.book_new())).toBe("template");
  });
  it("abasDoWorkbook lê tudo como texto, sem linha em branco", () => {
    const wb = wbDe({ SKU: [["Nome", "Origem"], ["A", "revenda"]] });
    expect(abasDoWorkbook(wb).SKU).toEqual([["Nome", "Origem"], ["A", "revenda"]]);
  });
});
