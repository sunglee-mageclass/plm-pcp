// tests/unit/relatorio-documento.test.ts
import { describe, it, expect } from "vitest";
import { DOCUMENTO_PADRAO, MAX_BLOCOS, novoBloco, validarDocumento, configEfetiva, migrarParaDocumento } from "@/lib/relatorio/documento";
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

const cfgOk = () => structuredClone(CONFIG_PADRAO);
const docOk = () => ({
  v: 1, titulo: "Meu doc",
  periodo: { base: "mes_ano_card" },
  filtros: { linhas: ["x"] },
  blocos: [{ id: "a", herdaFiltros: true, config: cfgOk() }],
});

describe("validarDocumento", () => {
  it("aceita documento válido", () => {
    const r = validarDocumento(docOk());
    expect(r.ok).toBe(true);
  });
  it("recusa titulo vazio e >120", () => {
    expect(validarDocumento({ ...docOk(), titulo: "" }).ok).toBe(false);
    expect(validarDocumento({ ...docOk(), titulo: "a".repeat(121) }).ok).toBe(false);
  });
  it("recusa 0 blocos e >20 blocos", () => {
    expect(validarDocumento({ ...docOk(), blocos: [] }).ok).toBe(false);
    const muitos = Array.from({ length: 21 }, (_, i) => ({ id: `b${i}`, herdaFiltros: true, config: cfgOk() }));
    expect(validarDocumento({ ...docOk(), blocos: muitos }).ok).toBe(false);
  });
  it("recusa ids de bloco repetidos", () => {
    const r = validarDocumento({ ...docOk(), blocos: [
      { id: "x", herdaFiltros: true, config: cfgOk() },
      { id: "x", herdaFiltros: false, config: cfgOk() },
    ]});
    expect(r.ok).toBe(false);
  });
  it("recusa bloco com config inválida (reusa validarConfig)", () => {
    const r = validarDocumento({ ...docOk(), blocos: [
      { id: "x", herdaFiltros: true, config: { ...cfgOk(), medidas: [] } },
    ]});
    expect(r.ok).toBe(false);
  });
});

describe("configEfetiva", () => {
  it("herda periodo/filtros do documento quando herdaFiltros=true", () => {
    const doc = { v: 1 as const, titulo: "d", periodo: { base: "data_lancamento" as const }, filtros: { grupos: ["G"] },
      blocos: [{ id: "a", herdaFiltros: true, config: { ...cfgOk(), periodo: { base: "created_at" as const }, filtros: { linhas: ["L"] } } }] };
    const eff = configEfetiva(doc, doc.blocos[0]);
    expect(eff.periodo).toEqual({ base: "data_lancamento" });
    expect(eff.filtros).toEqual({ grupos: ["G"] });
  });
  it("usa os próprios quando herdaFiltros=false", () => {
    const doc = { v: 1 as const, titulo: "d", periodo: { base: "data_lancamento" as const }, filtros: { grupos: ["G"] },
      blocos: [{ id: "a", herdaFiltros: false, config: { ...cfgOk(), periodo: { base: "created_at" as const }, filtros: { linhas: ["L"] } } }] };
    const eff = configEfetiva(doc, doc.blocos[0]);
    expect(eff.periodo).toEqual({ base: "created_at" });
    expect(eff.filtros).toEqual({ linhas: ["L"] });
  });
});

describe("migrarParaDocumento", () => {
  it("embrulha uma ConfigRelatorio antiga em documento de 1 bloco", () => {
    const r = migrarParaDocumento(cfgOk());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.doc.blocos).toHaveLength(1);
      expect(r.doc.blocos[0].herdaFiltros).toBe(true);
      expect(r.doc.periodo).toEqual(CONFIG_PADRAO.periodo);
    }
  });
  it("aceita um documento já no formato novo", () => {
    const r = migrarParaDocumento(docOk());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.doc.titulo).toBe("Meu doc");
  });
});
