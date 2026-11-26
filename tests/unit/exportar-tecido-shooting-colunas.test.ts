import { describe, it, expect } from "vitest";
import { CAMPOS_EXPORT, CAMPO_EXPORT_BY_KEY } from "@/lib/integracao/campos-export";
import { catalogoDoTipo } from "@/lib/exportar/campos-por-tipo";
import { EDITAVEL_BY_KEY, ehEditavel, type EntradaExport, type EditavelExport } from "@/lib/exportar/colunas-editaveis";

describe("Exportar: tecido + shooting (catálogo)", () => {
  it("os 3 estão no CAMPOS_EXPORT com o grupo certo", () => {
    expect(CAMPO_EXPORT_BY_KEY.get("tecido")).toMatchObject({ rotulo: "Tecido", grupo: "Taxonomia", soVariante: false });
    expect(CAMPO_EXPORT_BY_KEY.get("shooting_status")).toMatchObject({ rotulo: "Shooting", grupo: "Shooting", soVariante: false });
    expect(CAMPO_EXPORT_BY_KEY.get("shooting_data")).toMatchObject({ rotulo: "Data de shooting", grupo: "Shooting", soVariante: false });
    for (const k of ["tecido", "shooting_status", "shooting_data"]) {
      expect(CAMPOS_EXPORT.filter((c) => c.key === k)).toHaveLength(1);
    }
  });
  it("a data de shooting escalar SAIU do catálogo e da editabilidade (shooting é por cor)", () => {
    expect(CAMPO_EXPORT_BY_KEY.has("data_shooting")).toBe(false);
    expect(EDITAVEL_BY_KEY.has("data_shooting")).toBe(false);
  });
  it("NÃO estão no catálogo de tecido/aviamento/insumo", () => {
    for (const t of ["tecido", "aviamento", "insumo"] as const) {
      const keys = catalogoDoTipo(t).map((c) => c.key);
      for (const k of ["tecido", "shooting_status", "shooting_data"]) expect(keys, `${t}:${k}`).not.toContain(k);
    }
  });
  it("EntradaExport aceita 'data' e 'simnao' (type-level)", () => {
    const a: EntradaExport = "data";
    const b: EntradaExport = "simnao";
    const o: EditavelExport = { key: "x", escopo: "variante", editavel: true, entrada: b };
    expect([a, b, o.entrada]).toEqual(["data", "simnao", "simnao"]);
  });
});

describe("Exportar: tecido + shooting (editabilidade)", () => {
  it("shooting_data: editável por variante (cor), entrada 'data' — igual ao shooting_status", () => {
    expect(EDITAVEL_BY_KEY.get("shooting_data")).toMatchObject({ escopo: "variante", editavel: true, entrada: "data" });
    expect(ehEditavel("shooting_data", "interno", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("shooting_data", "revenda", "nao_integravel", false, false)).toBe(true);
    expect(ehEditavel("shooting_data", "interno", "integrado", true, true)).toBe(false);
  });
  it("tecido: só-leitura derivado", () => {
    expect(EDITAVEL_BY_KEY.get("tecido")).toMatchObject({ escopo: "derivado", editavel: false });
    expect(ehEditavel("tecido", "interno", "nao_integravel", true, true)).toBe(false);
  });
  it("shooting_status: editável por variante, entrada 'simnao'", () => {
    const e = EDITAVEL_BY_KEY.get("shooting_status");
    expect(e?.entrada).toBe("simnao");
    expect(e?.editavel).toBe(true);
    expect(e?.escopo).toBe("variante");
    expect(ehEditavel("shooting_status", "interno", "nao_integravel", true, true)).toBe(true);
  });
  it("regressão: nome/preço/grade/categoria inalterados", () => {
    expect(ehEditavel("nome", "interno", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("nome", "interno", "integrado", true, true)).toBe(false);
    expect(ehEditavel("preco_venda", "interno", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("preco_venda", "revenda", "nao_integravel", true, true)).toBe(false);
    expect(ehEditavel("preco_venda", "interno", "nao_integravel", false, true)).toBe(false);
    expect(ehEditavel("categoria", "interno", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("categoria_tecido", "interno", "nao_integravel", true, true)).toBe(false);
    expect(ehEditavel("gplan__40|M", "revenda", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("gplan__40|M", "interno", "nao_integravel", true, true)).toBe(false);
    expect(ehEditavel("greal__40|M", "revenda", "nao_integravel", true, true)).toBe(false);
  });
});
