import { describe, it, expect } from "vitest";
import { DIMENSOES, MEDIDAS } from "@/lib/relatorio/catalogo";
describe("catálogo do relatório", () => {
  it("toda dimensão 1:N (card=2) é de material/cor/processo, nunca produto 1:1", () => {
    for (const d of DIMENSOES) if (d.card === 2) expect(["material","cor","processo"]).toContain(d.tipo);
  });
  it("não há chaves duplicadas", () => {
    expect(new Set(DIMENSOES.map(d=>d.key)).size).toBe(DIMENSOES.length);
    expect(new Set(MEDIDAS.map(m=>m.key)).size).toBe(MEDIDAS.length);
  });
  it("medidas de custo têm gate 'custo'; de preço têm gate de preço", () => {
    expect(MEDIDAS.find(m=>m.key==="custo_previsto_medio")!.gate).toBe("custo");
    expect(MEDIDAS.find(m=>m.key==="preco_varejo_medio")!.gate).toBe("preco_varejo");
  });
});
