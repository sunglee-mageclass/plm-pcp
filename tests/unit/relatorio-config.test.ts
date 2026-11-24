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
  it("gráfico linha exige eixo de tempo", () => {
    const r = validarConfig({ ...CONFIG_PADRAO, eixos: ["categoria"], grafico: { tipo: "linha" } });
    expect(r.ok).toBe(false);
  });
});
