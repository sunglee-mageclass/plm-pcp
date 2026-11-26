import { describe, it, expect } from "vitest";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";
import { catalogoDoTipo } from "@/lib/exportar/campos-por-tipo";
import {
  ehColunaGradePlan, ehColunaGradeReal, ehEditavel, motivoGradeTravada, EDITAVEL_BY_KEY,
} from "@/lib/exportar/colunas-editaveis";

describe("grade — catalogo e editabilidade", () => {
  it("os 2 mestres estao no grupo Grade do produto", () => {
    const g = CAMPOS_EXPORT.filter((c) => c.grupo === "Grade");
    expect(g.map((c) => c.key)).toEqual(["grade_qtd_planejada", "grade_qtd_real"]);
    expect(g.map((c) => c.rotulo)).toEqual(["Quantidade planejada (por tamanho)", "Quantidade real (por tamanho)"]);
    expect(g.every((c) => c.soVariante === false)).toBe(true);
  });
  it("os mestres NAO estao nos catalogos de tecido/aviamento/insumo", () => {
    for (const t of ["tecido", "aviamento", "insumo"] as const) {
      const keys = catalogoDoTipo(t).map((c) => c.key);
      expect(keys).not.toContain("grade_qtd_planejada");
      expect(keys).not.toContain("grade_qtd_real");
    }
    expect(catalogoDoTipo("produto").map((c) => c.key)).toContain("grade_qtd_planejada");
  });
  it("detectores por prefixo", () => {
    expect(ehColunaGradePlan("gplan__40|M")).toBe(true);
    expect(ehColunaGradeReal("greal__40|M")).toBe(true);
    expect(ehColunaGradePlan("nome")).toBe(false);
    expect(ehColunaGradeReal("nome")).toBe(false);
    expect(ehColunaGradePlan("greal__40|M")).toBe(false);
    expect(EDITAVEL_BY_KEY.has("gplan__40|M")).toBe(false);
  });
  it("gplan editavel so em revenda nao travada; greal nunca", () => {
    expect(ehEditavel("gplan__40|M", "revenda", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("gplan__40|M", "interno", "nao_integravel", true, true)).toBe(false);
    expect(ehEditavel("gplan__40|M", "importado", "nao_integravel", true, true)).toBe(false);
    expect(ehEditavel("gplan__40|M", "revenda", "integrado", true, true)).toBe(false);
    expect(ehEditavel("gplan__40|M", "revenda", "integravel", true, true)).toBe(false);
    expect(ehEditavel("greal__40|M", "revenda", "nao_integravel", true, true)).toBe(false);
  });
  it("motivoGradeTravada", () => {
    expect(motivoGradeTravada("gplan__40|M", "interno", "nao_integravel")).toBe("Edição de grade só para revenda");
    expect(motivoGradeTravada("gplan__40|M", "revenda", "integrado")).toBe("Produto na Integração (bloqueado)");
    expect(motivoGradeTravada("gplan__40|M", "revenda", "nao_integravel")).toBeNull();
    expect(motivoGradeTravada("greal__40|M", "interno", "nao_integravel")).toBeNull();
    expect(motivoGradeTravada("nome", "interno", "integrado")).toBeNull();
  });
  it("regressao: escalares inalterados", () => {
    expect(ehEditavel("nome", "interno", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("nome", "interno", "integrado", true, true)).toBe(false);
    expect(ehEditavel("preco_venda", "interno", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("preco_venda", "revenda", "nao_integravel", true, true)).toBe(false);
    expect(ehEditavel("preco_venda", "interno", "nao_integravel", false, true)).toBe(false);
    expect(ehEditavel("categoria", "interno", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("ref_sku", "interno", "nao_integravel", true, true)).toBe(false);
    expect(ehEditavel("chave_desconhecida", "interno", "nao_integravel", true, true)).toBe(false);
    expect(ehEditavel("grade_qtd_planejada", "revenda", "nao_integravel", true, true)).toBe(false);
  });
});
