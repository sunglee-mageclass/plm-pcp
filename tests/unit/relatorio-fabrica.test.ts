import { describe, expect, it } from "vitest";
import { PRONTOS_FABRICA } from "@/lib/relatorio/fabrica";
import { EIXOS_TEMPO, validarConfig } from "@/lib/relatorio/config";

const GRUPOS = ["Mix de produtos", "Material", "Cor", "Custo e preço", "Processo e lead time", "Produção (parcial)"];

describe("prontos de fábrica", () => {
  it("todo pronto de fábrica tem config válida no catálogo", () => {
    expect(PRONTOS_FABRICA.length).toBeGreaterThan(0);
    for (const p of PRONTOS_FABRICA) {
      const r = validarConfig(p.config);
      expect(r.ok, `${p.id}: ${r.ok ? "" : r.erro}`).toBe(true);
    }
  });

  it("ids únicos, com nome e descrição", () => {
    expect(new Set(PRONTOS_FABRICA.map((p) => p.id)).size).toBe(PRONTOS_FABRICA.length);
    for (const p of PRONTOS_FABRICA) {
      expect(p.nome.trim(), p.id).not.toBe("");
      expect(p.descricao.trim(), p.id).not.toBe("");
    }
  });

  it("cobre exatamente os 6 grupos", () => {
    expect(new Set(PRONTOS_FABRICA.map((p) => p.grupo))).toEqual(new Set(GRUPOS));
  });

  it("os de reprovação ligam incluir_reprovados", () => {
    const rep = PRONTOS_FABRICA.filter((p) => p.id.startsWith("reprovacao_"));
    expect(rep.length).toBeGreaterThanOrEqual(3);
    expect(PRONTOS_FABRICA.find((p) => p.id === "reprovacao_por_categoria")!.config.filtros.incluir_reprovados).toBe(true);
    for (const p of rep) expect(p.config.filtros.incluir_reprovados, p.id).toBe(true);
  });

  it("prontos com eixo de tempo não forçam ordenação por valor", () => {
    const t = PRONTOS_FABRICA.filter((p) => p.config.eixos.some((e) => EIXOS_TEMPO.includes(e)));
    expect(t.length).toBeGreaterThan(0);
    for (const p of t) {
      expect(p.config.opcoes.ordenar_por, p.id).toBeUndefined();
      expect(p.config.opcoes.desc, p.id).toBeUndefined();
    }
  });

  it("os demais não incluem reprovados", () => {
    for (const p of PRONTOS_FABRICA.filter((p) => !p.id.startsWith("reprovacao_")))
      expect(p.config.filtros.incluir_reprovados, p.id).not.toBe(true);
  });
});
