import { describe, it, expect } from "vitest";
import { montarArvore, type LinhaResultado } from "@/lib/relatorio/arvore";
import { serieEmpilhada } from "@/lib/relatorio/grafico";
import { MEDIDAS } from "@/lib/relatorio/catalogo";
import { formatarMedida, formatarPctDoPai } from "@/lib/relatorio/formatar";

const N = "n_produtos" as never;
const LEAD = "leadtime_total_dias" as never;
const leaf = (a: string, b: string, v: number, k = "n_produtos"): LinhaResultado => ({ nivel: 0, chaves: [a, b], rotulos: [a, b], m: { [k]: v } });
const sub = (a: string, v: number, k = "n_produtos"): LinhaResultado => ({ nivel: 1, chaves: [a], rotulos: [a], m: { [k]: v } });
const tot = (v: number, k = "n_produtos"): LinhaResultado => ({ nivel: 2, chaves: [], rotulos: [], m: { [k]: v } });

describe("serieEmpilhada", () => {
  const linhas = [leaf("A", "x", 3), leaf("A", "y", 2), leaf("B", "x", 4), sub("A", 5), sub("B", 4), tot(9)];
  const nos = montarArvore(linhas);

  it("empilha os filhos (2º eixo) por raiz, na ordem da série", () => {
    const s = serieEmpilhada(nos, N);
    expect(s.chaves).toEqual(["x", "y"]);
    expect(s.linhas).toEqual([{ nome: "A", x: 3, y: 2 }, { nome: "B", x: 4 }]);
  });

  it("sem filhos (1 eixo) devolve vazio", () => {
    const um = montarArvore([sub("A", 5), sub("B", 4)]);
    expect(serieEmpilhada(um, N)).toEqual({ linhas: [], chaves: [] });
  });

  it("limita as chaves e agrega o resto em 'Outros' só se aditiva", () => {
    const l = [leaf("A", "x", 5), leaf("A", "y", 3), leaf("A", "z", 1), sub("A", 9), tot(9)];
    const ad = serieEmpilhada(montarArvore(l), N, undefined, false, 2);
    expect(ad.chaves).toEqual(["x", "y", "Outros"]);
    expect(ad.linhas[0]).toEqual({ nome: "A", x: 5, y: 3, Outros: 1 });
    const l2 = [leaf("A", "x", 5, "leadtime_total_dias"), leaf("A", "y", 3, "leadtime_total_dias"), leaf("A", "z", 1, "leadtime_total_dias"),
      sub("A", 9, "leadtime_total_dias"), tot(9, "leadtime_total_dias")];
    const na = serieEmpilhada(montarArvore(l2), LEAD, undefined, false, 2);
    expect(na.chaves).toEqual(["x", "y"]);
    expect(na.linhas[0]).toEqual({ nome: "A", x: 5, y: 3 });
  });
});

describe("serieEmpilhada — agregado Outros e rótulos duplicados", () => {
  it("raiz agregada 'Outros' do top entra com o valor inteiro (a soma cortada não some)", () => {
    const l = [leaf("A", "x", 10), leaf("B", "x", 5), leaf("C", "x", 2), leaf("D", "x", 1), sub("A", 10), sub("B", 5), sub("C", 2), sub("D", 1), tot(18)];
    const s = serieEmpilhada(montarArvore(l), N, 2);
    expect(s.linhas.map((x) => x.nome)).toEqual(["A", "B", "Outros"]);
    expect(s.linhas[2]).toEqual({ nome: "Outros", Outros: 3 });
    expect(s.chaves).toEqual(["x", "Outros"]);
  });

  it("dois filhos de rótulo igual na mesma raiz são somados, não sobrescritos", () => {
    const dup = (a: string, c: string, v: number): LinhaResultado => ({ nivel: 0, chaves: [a, c], rotulos: [a, "Azul"], m: { n_produtos: v } });
    const l = [dup("A", "c1", 3), dup("A", "c2", 4), sub("A", 7), tot(7)];
    const s = serieEmpilhada(montarArvore(l), N);
    expect(s.chaves).toEqual(["Azul"]);
    expect(s.linhas).toEqual([{ nome: "A", Azul: 7 }]);
  });

  it("raízes de rótulo igual não se confundem", () => {
    const r = (c: string, f: string, v: number): LinhaResultado => ({ nivel: 0, chaves: [c, f], rotulos: ["Preto", f], m: { n_produtos: v } });
    const rs = (c: string, v: number): LinhaResultado => ({ nivel: 1, chaves: [c], rotulos: ["Preto"], m: { n_produtos: v } });
    const l = [r("p1", "x", 5), r("p2", "y", 3), rs("p1", 5), rs("p2", 3), tot(8)];
    const s = serieEmpilhada(montarArvore(l), N);
    expect(s.linhas).toEqual([{ nome: "Preto", x: 5 }, { nome: "Preto", y: 3 }]);
  });
});

describe("formatarMedida", () => {
  it("toda medida de custo/preço formata como moeda (exceto a razão Preço ÷ custo)", () => {
    for (const m of MEDIDAS.filter((x) => x.gate !== "nenhum" && x.key !== "preco_sobre_custo")) {
      expect(formatarMedida(m.key, 10), m.key).toMatch(/R\$/);
    }
  });
  it("null → traço; unidades por chave", () => {
    expect(formatarMedida("n_produtos", null)).toBe("—");
    expect(formatarMedida("n_produtos", 1234)).toBe("1.234");
    expect(formatarMedida("pct_lancados", 12.5)).toBe("12,5%");
    expect(formatarMedida("preco_sobre_custo", 2.5)).toBe("2,50×");
    expect(formatarMedida("custo_previsto_total", 10)).toMatch(/R\$\s?10,00/);
    expect(formatarMedida("leadtime_total_dias", 3.456)).toBe("3,46");
  });
  it("% do pai", () => {
    expect(formatarPctDoPai(null)).toBe("");
    expect(formatarPctDoPai(0.25)).toBe("25,0%");
  });
});
