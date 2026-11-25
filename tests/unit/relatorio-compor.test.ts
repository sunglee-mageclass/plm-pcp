// tests/unit/relatorio-compor.test.ts
import { describe, it, expect } from "vitest";
import { secoesDoDocumento } from "@/lib/relatorio/compor";
import { CONFIG_PADRAO } from "@/lib/relatorio/config";
import type { ResultadoGerado } from "@/lib/relatorio/resultado";

function resultadoFake(rotulo: string): ResultadoGerado {
  return {
    config: structuredClone(CONFIG_PADRAO),
    dados: {
      colunas: [{ key: "categoria", rotulo: "Categoria", tipo: "texto", papel: "eixo" },
                { key: "n_produtos", rotulo: "Nº de produtos", tipo: "inteiro", papel: "medida" }],
      linhas: [
        { nivel: 0, chaves: [], rotulos: [], m: { n_produtos: 10 } },
        { nivel: 1, chaves: [rotulo], rotulos: [rotulo], m: { n_produtos: 10 } },
      ] as any,
      total_base: 10, truncado: false, avisos: [], gerado_em: "2026-11-25T00:00:00Z",
    },
  };
}

describe("secoesDoDocumento", () => {
  const doc = {
    v: 1 as const, titulo: "Painel", periodo: { base: "mes_ano_card" as const }, filtros: {},
    blocos: [
      { id: "a", titulo: "Primeiro", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
      { id: "b", titulo: "Segundo", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
    ],
  };
  const resultados = new Map([["a", resultadoFake("A")], ["b", resultadoFake("B")]]);

  it("concatena seções na ORDEM dos blocos, cada bloco começa por uma seção-título", () => {
    const secoes = secoesDoDocumento(doc, resultados, () => null);
    // a 1ª seção de cada bloco carrega o título do bloco
    const titulos = secoes.filter((s) => s.titulo === "Primeiro" || s.titulo === "Segundo").map((s) => s.titulo);
    expect(titulos).toEqual(["Primeiro", "Segundo"]); // ordem = a do array
  });
  it("pula bloco sem resultado gerado (não quebra)", () => {
    const parcial = new Map([["a", resultadoFake("A")]]);
    const secoes = secoesDoDocumento(doc, parcial, () => null);
    expect(secoes.some((s) => s.titulo === "Primeiro")).toBe(true);
    expect(secoes.some((s) => s.titulo === "Segundo")).toBe(false);
  });
  it("ordem segue doc.blocos, não a ordem de inserção do Map", () => {
    const invertido = new Map([["b", resultadoFake("B")], ["a", resultadoFake("A")]]);
    const secoes = secoesDoDocumento(doc, invertido, () => null);
    expect(secoes.filter((s) => s.titulo === "Primeiro" || s.titulo === "Segundo").map((s) => s.titulo)).toEqual(["Primeiro", "Segundo"]);
  });
  it("título vazio vira 'Bloco N' e o gráfico vem do callback", () => {
    const d2 = { ...doc, blocos: [{ ...doc.blocos[0], titulo: "  " }] };
    const secoes = secoesDoDocumento(d2, resultados, () => "GRAF");
    expect(secoes[0].titulo).toBe("Bloco 1");
    expect(secoes[0].grafico).toBe("GRAF");
  });
});
