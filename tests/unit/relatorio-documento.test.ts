// tests/unit/relatorio-documento.test.ts
import { describe, it, expect } from "vitest";
import { DOCUMENTO_PADRAO, MAX_BLOCOS, novoBloco } from "@/lib/relatorio/documento";
import { CONFIG_PADRAO } from "@/lib/relatorio/config";

describe("DocumentoRelatorio — modelo", () => {
  it("MAX_BLOCOS é 20", () => {
    expect(MAX_BLOCOS).toBe(20);
  });
  it("DOCUMENTO_PADRAO tem 1 bloco herdeiro com CONFIG_PADRAO", () => {
    const d = DOCUMENTO_PADRAO;
    expect(d.v).toBe(1);
    expect(d.blocos).toHaveLength(1);
    expect(d.blocos[0].herdaFiltros).toBe(true);
    expect(d.blocos[0].config.eixos).toEqual(CONFIG_PADRAO.eixos);
  });
  it("DOCUMENTO_PADRAO é imutável (cópia funda por chamada de novoBloco)", () => {
    const b1 = novoBloco();
    const b2 = novoBloco();
    expect(b1.id).not.toBe(b2.id);
    b1.config.eixos.push("linha");
    expect(b2.config.eixos).toEqual(CONFIG_PADRAO.eixos);
  });
  it("novoBloco aceita uma config e a clona", () => {
    const cfg = { ...CONFIG_PADRAO, eixos: ["categoria", "linha"] as any };
    const b = novoBloco(cfg);
    expect(b.config.eixos).toEqual(["categoria", "linha"]);
    cfg.eixos.push("grupo" as any);
    expect(b.config.eixos).toEqual(["categoria", "linha"]); // não compartilha referência
  });
});
