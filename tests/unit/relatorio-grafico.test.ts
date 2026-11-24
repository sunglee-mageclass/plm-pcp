import { describe, it, expect } from "vitest";
import { montarArvore, type LinhaResultado } from "@/lib/relatorio/arvore";
import { serieGrafico } from "@/lib/relatorio/grafico";

const L = (r: string, n: number | null): LinhaResultado => ({
  nivel: 0, chaves: [r], rotulos: [r], m: { n },
});

describe("serieGrafico", () => {
  const nos = montarArvore([L("a", 5), L("b", 20), L("c", 1), L("d", 10), L("e", null)]);

  it("ordena desc e trata null como 0", () => {
    const s = serieGrafico(nos, "n" as never);
    expect(s.map((x) => x.nome)).toEqual(["b", "d", "a", "c", "e"]);
    expect(s[4].valor).toBe(0);
  });

  it("top N + 'Outros' somando o resto", () => {
    expect(serieGrafico(nos, "n" as never, 2)).toEqual([
      { nome: "b", valor: 20 },
      { nome: "d", valor: 10 },
      { nome: "Outros", valor: 6 },
    ]);
  });

  it("top >= tamanho: sem Outros; só usa o 1º nível", () => {
    const s = serieGrafico(nos, "n" as never, 10);
    expect(s).toHaveLength(5);
    expect(s.some((x) => x.nome === "Outros")).toBe(false);
    expect(serieGrafico([], "n" as never, 3)).toEqual([]);
  });
});
