import { describe, it, expect } from "vitest";
import { mesclarOrdem, ordenarColunas } from "@/components/exportar/ordenar-colunas";

describe("ordenarColunas", () => {
  it("usa a ordem da pref; chaves sem posição vão ao fim na ordem do catálogo", () => {
    const cat = ["nome", "preco", "servico_nome", "servico_valor"];
    const marcadas = ["servico_valor", "nome", "preco"];
    const ordem = ["preco", "nome"];
    expect(ordenarColunas(marcadas, ordem, cat)).toEqual(["preco", "nome", "servico_valor"]);
  });

  it("ordem vazia = ordem do catálogo (comportamento de hoje)", () => {
    expect(ordenarColunas(["servico_valor", "nome"], [], ["nome", "servico_valor"])).toEqual([
      "nome",
      "servico_valor",
    ]);
  });

  it("chave na ordem que não está marcada é ignorada", () => {
    expect(ordenarColunas(["nome"], ["preco", "nome"], ["nome", "preco"])).toEqual(["nome"]);
  });

  it("chave marcada que saiu do catálogo não aparece (nem se estiver na ordem)", () => {
    expect(ordenarColunas(["nome", "velha"], [], ["nome", "preco"])).toEqual(["nome"]);
    expect(ordenarColunas(["nome", "velha"], ["velha", "nome"], ["nome", "preco"])).toEqual([
      "nome",
    ]);
  });

  it("não duplica quando a ordem repete chaves", () => {
    expect(ordenarColunas(["nome", "preco"], ["nome", "nome"], ["nome", "preco"])).toEqual([
      "nome",
      "preco",
    ]);
  });
});

// Reordenar na prévia só enxerga as colunas VISÍVEIS; a pref `ordem` também guarda a posição das OCULTAS (outro nível) — ocultar ≠ apagar.
describe("mesclarOrdem", () => {
  it("a coluna oculta fica no lugar dela; as visíveis assumem a nova ordem nos lugares das visíveis", () => {
    expect(mesclarOrdem(["a", "X", "b"], ["c", "b", "a"])).toEqual(["c", "X", "b", "a"]);
    // arrastar b para antes de a: X (oculta) segue entre os dois lugares
    expect(mesclarOrdem(["a", "X", "b"], ["b", "a"])).toEqual(["b", "X", "a"]);
  });

  it("a ordem relativa das visíveis é exatamente a pedida, e nenhuma chave oculta se perde", () => {
    const antes = ["lancamento", "cor_base", "nome", "shooting_data", "ref_sku"];
    const nova = ["ref_sku", "nome", "lancamento"]; // o que a prévia mostrava, já arrastado
    const depois = mesclarOrdem(antes, nova);
    expect(depois.filter((k) => nova.includes(k))).toEqual(nova);
    expect(depois.indexOf("cor_base")).toBe(1);
    expect(depois.indexOf("shooting_data")).toBe(3);
    expect([...depois].sort()).toEqual([...antes].sort());
  });

  it("sem ordem anterior = a nova; chave nova (que não tinha posição) vai ao fim, na ordem recebida", () => {
    expect(mesclarOrdem([], ["b", "a"])).toEqual(["b", "a"]);
    expect(mesclarOrdem(["a", "X"], ["b", "a", "c"])).toEqual(["b", "X", "a", "c"]);
  });

  it("não duplica chave (nem a repetida na pref antiga) e não muta as entradas", () => {
    const antes = ["a", "X", "a", "b"];
    const nova = ["b", "a"];
    const copia = JSON.stringify([antes, nova]);
    const r = mesclarOrdem(antes, nova);
    expect(new Set(r).size).toBe(r.length);
    expect(r).toEqual(["b", "X", "a"]);
    expect(JSON.stringify([antes, nova])).toBe(copia);
  });

  it("coluna visível que a prévia não trouxe fica onde estava", () => {
    expect(mesclarOrdem(["a", "b", "c"], ["c", "a"])).toEqual(["c", "b", "a"]);
  });
});
