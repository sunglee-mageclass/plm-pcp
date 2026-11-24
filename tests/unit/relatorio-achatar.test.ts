import { describe, it, expect } from "vitest";
import { montarArvore, type LinhaResultado } from "@/lib/relatorio/arvore";
import { achatarArvore } from "@/lib/relatorio/achatar";

const linhas: LinhaResultado[] = [
  { nivel: 2, chaves: [], rotulos: [], m: { qtd: 4, custo: null } },
  { nivel: 1, chaves: ["V"], rotulos: ["V"], m: { qtd: 4, custo: 10 } },
  { nivel: 0, chaves: ["V", "__sem__"], rotulos: ["V", "— (sem cor)"], m: { qtd: 1, custo: null } },
  { nivel: 0, chaves: ["V", "Azul"], rotulos: ["V", "Azul"], m: { qtd: 3, custo: 7 } },
];

describe("achatarArvore", () => {
  it("1 linha por nó, DFS (pai antes dos filhos), 1 coluna por nível + medidas", () => {
    const rows = achatarArvore(montarArvore(linhas), ["qtd", "custo"] as never);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({ eixo_1: "V", eixo_2: "", qtd: 4, custo: 10 });
    expect(rows[1]).toEqual({ eixo_1: "", eixo_2: "— (sem cor)", qtd: 1, custo: "" });
    expect(rows[2]).toEqual({ eixo_1: "", eixo_2: "Azul", qtd: 3, custo: 7 });
  });

  it("medida ausente/nula vira string vazia; vazio => []", () => {
    const rows = achatarArvore(montarArvore(linhas), ["custo", "inexistente"] as never);
    expect(rows[1].custo).toBe("");
    expect(rows[1].inexistente).toBe("");
    expect(achatarArvore([], ["qtd"] as never)).toEqual([]);
  });

  it("sem eixos: nó Total em eixo_1", () => {
    const rows = achatarArvore(
      montarArvore([{ nivel: 0, chaves: [], rotulos: [], m: { qtd: 9 } }]),
      ["qtd"] as never,
    );
    expect(rows).toEqual([{ eixo_1: "Total", qtd: 9 }]);
  });
});
