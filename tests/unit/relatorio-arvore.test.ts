import { describe, it, expect } from "vitest";
import { montarArvore, type LinhaResultado } from "@/lib/relatorio/arvore";

describe("montarArvore", () => {
  it("reconstrói a árvore e calcula % do pai", () => {
    const linhas: LinhaResultado[] = [
      { nivel: 0, chaves: ["Vestido", "Azul"], rotulos: ["Vestido", "Azul"], m: { n: 3 } },
      { nivel: 0, chaves: ["Vestido", "Rosa"], rotulos: ["Vestido", "Rosa"], m: { n: 1 } },
      { nivel: 1, chaves: ["Vestido"], rotulos: ["Vestido"], m: { n: 4 } },
      { nivel: 2, chaves: [], rotulos: [], m: { n: 4 } },
    ];
    const arv = montarArvore(linhas);
    expect(arv).toHaveLength(1);
    expect(arv[0].rotulo).toBe("Vestido");
    expect(arv[0].m.n).toBe(4);
    expect(arv[0].filhos.map((f) => f.rotulo)).toEqual(["Azul", "Rosa"]);
    expect(arv[0].filhos[0].pctDoPai.n).toBeCloseTo(0.75);
    expect(arv[0].filhos[1].pctDoPai.n).toBeCloseTo(0.25);
    // raiz usa o total geral
    expect(arv[0].pctDoPai.n).toBeCloseTo(1);
  });

  it("ordem do motor (nivel DESC): ordena irmãos pela ordem de chegada", () => {
    const linhas: LinhaResultado[] = [
      { nivel: 2, chaves: [], rotulos: [], m: { n: 10 } },
      { nivel: 1, chaves: ["B"], rotulos: ["B"], m: { n: 7 } },
      { nivel: 1, chaves: ["A"], rotulos: ["A"], m: { n: 3 } },
      { nivel: 0, chaves: ["B", "x"], rotulos: ["B", "x"], m: { n: 7 } },
      { nivel: 0, chaves: ["A", "y"], rotulos: ["A", "y"], m: { n: 3 } },
    ];
    const arv = montarArvore(linhas);
    expect(arv.map((n) => n.rotulo)).toEqual(["B", "A"]);
    expect(arv[0].pctDoPai.n).toBeCloseTo(0.7);
    expect(arv[0].filhos[0].pctDoPai.n).toBeCloseTo(1);
  });

  it("'__sem__' é nó comum, exibido pelo rótulo", () => {
    const linhas: LinhaResultado[] = [
      { nivel: 0, chaves: ["Vestido", "__sem__"], rotulos: ["Vestido", "— (sem cor)"], m: { n: 2 } },
      { nivel: 0, chaves: ["Vestido", "Azul"], rotulos: ["Vestido", "Azul"], m: { n: 2 } },
      { nivel: 1, chaves: ["Vestido"], rotulos: ["Vestido"], m: { n: 4 } },
    ];
    const arv = montarArvore(linhas);
    const sem = arv[0].filhos[0];
    expect(sem.rotulo).toBe("— (sem cor)");
    expect(sem.chave).toBe("__sem__");
    expect(sem.pctDoPai.n).toBeCloseTo(0.5);
  });

  it("sem subtotais (só nível 0): sintetiza os pais; pct nulo e m vazio", () => {
    const linhas: LinhaResultado[] = [
      { nivel: 0, chaves: ["V", "Azul"], rotulos: ["V", "Azul"], m: { n: 3 } },
      { nivel: 0, chaves: ["V", "Rosa"], rotulos: ["V", "Rosa"], m: { n: 1 } },
    ];
    const arv = montarArvore(linhas);
    expect(arv).toHaveLength(1);
    expect(arv[0].rotulo).toBe("V");
    expect(arv[0].m).toEqual({});
    expect(arv[0].pctDoPai).toEqual({});
    expect(arv[0].filhos.map((f) => f.rotulo)).toEqual(["Azul", "Rosa"]);
    expect(arv[0].filhos[0].pctDoPai.n).toBeNull();
  });

  it("sem eixos: 1 linha nível 0 vira um único nó Total", () => {
    const arv = montarArvore([{ nivel: 0, chaves: [], rotulos: [], m: { n: 9 } }]);
    expect(arv).toHaveLength(1);
    expect(arv[0].rotulo).toBe("Total");
    expect(arv[0].m.n).toBe(9);
    expect(arv[0].filhos).toEqual([]);
  });

  it("pai zero ou medida nula: pct nulo; entrada vazia: []", () => {
    const linhas: LinhaResultado[] = [
      { nivel: 0, chaves: ["A"], rotulos: ["A"], m: { n: 0, p: null } },
      { nivel: 1, chaves: [], rotulos: [], m: { n: 0, p: 5 } },
    ];
    const [a] = montarArvore(linhas);
    expect(a.pctDoPai.n).toBeNull();
    expect(a.pctDoPai.p).toBeNull();
    expect(montarArvore([])).toEqual([]);
  });

  it("pai com VALOR null: pctDoPai dos filhos é null", () => {
    const linhas: LinhaResultado[] = [
      { nivel: 0, chaves: ["A", "x"], rotulos: ["A", "x"], m: { n: 2 } },
      { nivel: 1, chaves: ["A"], rotulos: ["A"], m: { n: null } },
    ];
    const [a] = montarArvore(linhas);
    expect(a.filhos[0].pctDoPai.n).toBeNull();
  });

  it("não vaza a referência do objeto m da entrada", () => {
    const m = { n: 1 };
    const [a] = montarArvore([{ nivel: 0, chaves: ["A"], rotulos: ["A"], m }]);
    a.m.n = 99;
    expect(m.n).toBe(1);
  });
});
