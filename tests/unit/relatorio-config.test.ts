import { describe, it, expect } from "vitest";
import { validarConfig, CONFIG_PADRAO, MAX_EIXOS } from "@/lib/relatorio/config";

describe("relatorio/config — validarConfig", () => {
  it("aceita a config padrão", () => {
    const r = validarConfig(CONFIG_PADRAO);
    expect(r.ok).toBe(true);
  });
  it("recusa eixo desconhecido", () => {
    const r = validarConfig({ ...CONFIG_PADRAO, eixos: ["xyz"] });
    expect(r.ok).toBe(false);
  });
  it("recusa mais de 5 eixos", () => {
    const r = validarConfig({
      ...CONFIG_PADRAO,
      eixos: Array(MAX_EIXOS + 1).fill(0).map((_, i) => ["grupo", "categoria", "linha", "colecao", "origem", "versao"][i]),
    });
    expect(r.ok).toBe(false);
  });
  it("recusa eixos duplicados", () => {
    const r = validarConfig({ ...CONFIG_PADRAO, eixos: ["categoria", "categoria"] });
    expect(r.ok).toBe(false);
  });
  it("recusa sem medida", () => {
    const r = validarConfig({ ...CONFIG_PADRAO, medidas: [] });
    expect(r.ok).toBe(false);
  });
  it("gráfico linha exige o 1º eixo de tempo (não basta um eixo de tempo qualquer)", () => {
    expect(validarConfig({ ...CONFIG_PADRAO, eixos: ["categoria", "mes"], grafico: { tipo: "linha" } }).ok).toBe(false);
    expect(validarConfig({ ...CONFIG_PADRAO, eixos: ["mes", "categoria"], grafico: { tipo: "linha" } }).ok).toBe(true);
  });
  it("gráfico linha exige eixo de tempo", () => {
    const r = validarConfig({ ...CONFIG_PADRAO, eixos: ["categoria"], grafico: { tipo: "linha" } });
    expect(r.ok).toBe(false);
  });

  // --- fix round 1 ---
  it("recusa medida do gráfico fora de medidas", () => {
    const r = validarConfig({ ...CONFIG_PADRAO, grafico: { tipo: "barras", medida: "pecas_reais" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/medida do gráfico/);
  });
  it("aceita medida do gráfico dentro de medidas", () => {
    const r = validarConfig({ ...CONFIG_PADRAO, medidas: ["n_produtos", "pecas_reais"], grafico: { tipo: "barras", medida: "pecas_reais" } });
    expect(r.ok).toBe(true);
  });
  it("recusa ordenar_por fora de medidas", () => {
    const r = validarConfig({ ...CONFIG_PADRAO, opcoes: { ordenar_por: "pecas_reais" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/ordenação/);
  });
  it("recusa data impossível", () => {
    for (const de of ["2026-13-45", "2026-02-30", "2026-2-3"]) {
      expect(validarConfig({ ...CONFIG_PADRAO, periodo: { base: "mes_ano_card", de } }).ok).toBe(false);
    }
  });
  it("recusa de > ate e aceita de <= ate", () => {
    expect(validarConfig({ ...CONFIG_PADRAO, periodo: { base: "mes_ano_card", de: "2026-05-01", ate: "2026-04-30" } }).ok).toBe(false);
    expect(validarConfig({ ...CONFIG_PADRAO, periodo: { base: "mes_ano_card", de: "2026-04-30", ate: "2026-04-30" } }).ok).toBe(true);
  });
  it("recusa medidas duplicadas", () => {
    expect(validarConfig({ ...CONFIG_PADRAO, medidas: ["n_produtos", "n_produtos"] }).ok).toBe(false);
  });
  it("config enxuta (sem filtros/periodo/opcoes) vira ok com defaults", () => {
    const r = validarConfig({ v: 1, eixos: ["categoria"], medidas: ["n_produtos"], grafico: { tipo: "barras" } });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.config.filtros).toEqual({});
      expect(r.config.opcoes).toEqual({});
      expect(r.config.periodo).toEqual({ base: "mes_ano_card" });
    }
  });
  it("positivo: linha com eixo mes; 5 eixos", () => {
    expect(validarConfig({ ...CONFIG_PADRAO, eixos: ["mes"], grafico: { tipo: "linha" } }).ok).toBe(true);
    expect(validarConfig({ ...CONFIG_PADRAO, eixos: ["grupo", "categoria", "linha", "colecao", "origem"] }).ok).toBe(true);
  });
  it("mensagens do zod saem em PT-BR", () => {
    const casos: unknown[] = [null, {}, { ...CONFIG_PADRAO, extra: 1 }, { ...CONFIG_PADRAO, grafico: { tipo: "zzz" } }, { ...CONFIG_PADRAO, v: 2 }, { ...CONFIG_PADRAO, eixos: "x" }];
    for (const c of casos) {
      const r = validarConfig(c);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.erro).not.toMatch(/Required|Unrecognized|Expected|Invalid|received/);
    }
  });
});
