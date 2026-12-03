// Consumo zerado (Etapa 2b) — sugestão "reutilizar" do planejado do nível de cima (Plan.Tecido → BOM → CAD).
import { describe, expect, it } from "vitest";
import { sugestaoConsumo } from "@/lib/consumo-sugestao";
import { consumoPlanejadoPorBloco } from "@/components/planejamento/planejamento-detail/ficha/useFichaDados";

describe("sugestaoConsumo", () => {
  it("campo zerado + planejado de cima > 0 => sugere o planejado", () => {
    expect(sugestaoConsumo({ atual: 0, planejado: 2.05 })).toBe(2.05);
  });
  it("campo vazio (null/undefined/NaN) conta como zerado", () => {
    expect(sugestaoConsumo({ atual: null, planejado: 1.14 })).toBe(1.14);
    expect(sugestaoConsumo({ atual: undefined, planejado: 1.14 })).toBe(1.14);
    expect(sugestaoConsumo({ atual: Number.NaN, planejado: 1.14 })).toBe(1.14);
  });
  it("campo já preenchido => não sugere (nem igual, nem diferente)", () => {
    expect(sugestaoConsumo({ atual: 2.05, planejado: 2.05 })).toBeNull();
    expect(sugestaoConsumo({ atual: 1.9, planejado: 2.05 })).toBeNull();
  });
  it("sem planejado em cima (null/undefined/0/negativo/NaN) => não sugere", () => {
    expect(sugestaoConsumo({ atual: 0, planejado: null })).toBeNull();
    expect(sugestaoConsumo({ atual: 0, planejado: undefined })).toBeNull();
    expect(sugestaoConsumo({ atual: 0, planejado: 0 })).toBeNull();
    expect(sugestaoConsumo({ atual: 0, planejado: -1 })).toBeNull();
    expect(sugestaoConsumo({ atual: 0, planejado: Number.NaN })).toBeNull();
  });
  it("aceita números em texto vindos do banco (numeric)", () => {
    expect(sugestaoConsumo({ atual: "0" as unknown as number, planejado: "2.5" as unknown as number })).toBe(2.5);
  });
});

describe("consumoPlanejadoPorBloco — leitura do Plan. Tecido para a sugestão do BOM", () => {
  it("achata por tipo|numero, ignora 0/nulo e aceita numeric em texto", () => {
    expect(consumoPlanejadoPorBloco([
      { plan_tecido_materiais: [{ tipo: "tecido", numero: 1, consumo: "2.05" }, { tipo: "forro", numero: 1, consumo: 0 }, { tipo: "tecido", numero: 2, consumo: null }] },
    ])).toEqual({ "tecido|1": 2.05 });
  });
  it("sem slot / sem materiais => vazio (loja sem Plan. Tecido não sugere)", () => {
    expect(consumoPlanejadoPorBloco([])).toEqual({});
    expect(consumoPlanejadoPorBloco([{ plan_tecido_materiais: null }, {}])).toEqual({});
  });
  it("vários slots no mesmo bloco => vale o maior", () => {
    expect(consumoPlanejadoPorBloco([
      { plan_tecido_materiais: [{ tipo: "tecido", numero: 1, consumo: 1.1 }] },
      { plan_tecido_materiais: [{ tipo: "tecido", numero: 1, consumo: 1.4 }] },
    ])).toEqual({ "tecido|1": 1.4 });
  });
});
