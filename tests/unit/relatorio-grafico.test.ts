import { describe, it, expect } from "vitest";
import { montarArvore, type LinhaResultado } from "@/lib/relatorio/arvore";
import { serieGrafico } from "@/lib/relatorio/grafico";

const L = (r: string, v: number | null, k = "n_produtos"): LinhaResultado => ({
  nivel: 0, chaves: [r], rotulos: [r], m: { [k]: v },
});
const ADIT = "n_produtos" as never;
const LEAD = "leadtime_total_dias" as never;

describe("serieGrafico", () => {
  const nos = montarArvore([L("a", 5), L("b", 20), L("c", 1), L("d", 10), L("e", null)]);

  it("ordena desc e trata null (chave presente) como 0", () => {
    const s = serieGrafico(nos, ADIT);
    expect(s.map((x) => x.nome)).toEqual(["b", "d", "a", "c", "e"]);
    expect(s[4].valor).toBe(0);
  });

  it("medida ADITIVA: top N + 'Outros' somando o resto", () => {
    expect(serieGrafico(nos, ADIT, 2)).toEqual([
      { nome: "b", valor: 20 },
      { nome: "d", valor: 10 },
      { nome: "Outros", valor: 6 },
    ]);
  });

  it("medida NÃO aditiva: top N sem 'Outros' (resto descartado)", () => {
    const ns = montarArvore([L("a", 5, "leadtime_total_dias"), L("b", 20, "leadtime_total_dias"),
      L("c", 1, "leadtime_total_dias"), L("d", 10, "leadtime_total_dias")]);
    const s = serieGrafico(ns, LEAD, 2);
    expect(s).toEqual([{ nome: "b", valor: 20 }, { nome: "d", valor: 10 }]);
    expect(s.some((x) => x.nome === "Outros")).toBe(false);
  });

  it("série temporal: preserva a ordem de entrada e não agrega 'Outros'", () => {
    const meses = montarArvore([L("2026-01", 5), L("2026-02", 20), L("2026-03", 1), L("2026-04", 10)]);
    const s = serieGrafico(meses, ADIT, 2, true);
    expect(s.map((x) => x.nome)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04"]);
    expect(s.some((x) => x.nome === "Outros")).toBe(false);
  });

  it("top >= tamanho: sem Outros; lista vazia => []", () => {
    const s = serieGrafico(nos, ADIT, 10);
    expect(s).toHaveLength(5);
    expect(s.some((x) => x.nome === "Outros")).toBe(false);
    expect(serieGrafico([], ADIT, 3)).toEqual([]);
  });

  it("usa só as raízes recebidas (não desce para os filhos)", () => {
    const arv = montarArvore([
      { nivel: 0, chaves: ["A", "x"], rotulos: ["A", "x"], m: { n_produtos: 3 } },
      { nivel: 1, chaves: ["A"], rotulos: ["A"], m: { n_produtos: 3 } },
    ]);
    expect(serieGrafico(arv, ADIT)).toEqual([{ nome: "A", valor: 3 }]);
  });

  it("top: 0 — aditiva vira só 'Outros'; não aditiva vira []", () => {
    expect(serieGrafico(nos, ADIT, 0)).toEqual([{ nome: "Outros", valor: 36 }]);
    const ns = montarArvore([L("a", 5, "leadtime_total_dias")]);
    expect(serieGrafico(ns, LEAD, 0)).toEqual([]);
  });

  it("medida AUSENTE (pai sintetizado sem subtotais) fica fora; null real vira 0", () => {
    const arv = montarArvore([
      { nivel: 0, chaves: ["V", "Azul"], rotulos: ["V", "Azul"], m: { n_produtos: 3 } },
      { nivel: 0, chaves: ["W", "Rosa"], rotulos: ["W", "Rosa"], m: { n_produtos: 1 } },
    ]);
    expect(serieGrafico(arv, ADIT)).toEqual([]); // pais sintetizados: m = {}
    expect(serieGrafico(nos, ADIT).find((x) => x.nome === "e")?.valor).toBe(0);
  });
});
