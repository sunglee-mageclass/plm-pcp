import { describe, it, expect } from "vitest";
import { DOCUMENTOS_FABRICA, ITENS_FABRICA, PRONTOS_FABRICA } from "@/lib/relatorio/fabrica";
import { validarDocumento, migrarParaDocumento, MAX_BLOCOS } from "@/lib/relatorio/documento";

describe("documentos de fábrica", () => {
  it("todo documento de fábrica é válido e tem ≤20 blocos", () => {
    for (const d of DOCUMENTOS_FABRICA) {
      const r = validarDocumento(d);
      expect(r.ok, `${d.titulo}: ${r.ok ? "" : r.erro}`).toBe(true);
      expect(d.blocos.length).toBeLessThanOrEqual(MAX_BLOCOS);
    }
  });

  it("existem os 3 documentos multi-bloco nomeados, com 3+ blocos", () => {
    const titulos = DOCUMENTOS_FABRICA.map((d) => d.titulo);
    expect(titulos).toEqual(expect.arrayContaining(["Panorama da coleção", "Saúde de custo", "Produção & prazo"]));
    for (const t of ["Panorama da coleção", "Saúde de custo", "Produção & prazo"]) {
      expect(DOCUMENTOS_FABRICA.find((d) => d.titulo === t)!.blocos.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("os prontos de 1 bloco continuam presentes como documentos", () => {
    expect(PRONTOS_FABRICA.length).toBe(53);
    expect(DOCUMENTOS_FABRICA.length).toBe(PRONTOS_FABRICA.length + 3);
    expect(DOCUMENTOS_FABRICA.filter((d) => d.blocos.length === 1).length).toBe(53);
    for (const p of PRONTOS_FABRICA) {
      const d = DOCUMENTOS_FABRICA.find((x) => x.blocos[0].id === `${p.id}-b0`)!;
      expect(d.titulo).toBe(p.nome);
      expect(d.blocos[0].herdaFiltros).toBe(true);
      expect(d.blocos[0].config).toEqual(p.config);
    }
  });

  it("ids de bloco são únicos dentro de cada documento", () => {
    for (const d of DOCUMENTOS_FABRICA) {
      const ids = d.blocos.map((b) => b.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("bloco com filtro próprio não herda os filtros do documento (reprovação mantém incluir_reprovados)", () => {
    const d = DOCUMENTOS_FABRICA.find((x) => x.titulo === "Produção & prazo")!;
    const rep = d.blocos.find((b) => b.config.filtros.incluir_reprovados)!;
    expect(rep.herdaFiltros).toBe(false);
  });

  it("itens da UI: abrir via migrarParaDocumento entrega documento válido", () => {
    expect(ITENS_FABRICA.length).toBe(56);
    for (const i of ITENS_FABRICA) {
      const r = migrarParaDocumento(structuredClone(i.documento));
      expect(r.ok, i.id).toBe(true);
      expect(i.grupo.length).toBeGreaterThan(0);
    }
  });
});
