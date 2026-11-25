import { describe, it, expect } from "vitest";
import { ordenarColunas } from "@/components/exportar/ordenar-colunas";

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
