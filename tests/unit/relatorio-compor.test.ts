// tests/unit/relatorio-compor.test.ts
import { describe, it, expect } from "vitest";
import { secoesDoDocumento, abasDoDocumento, podeCsv } from "@/lib/relatorio/compor";
import { planoExport } from "@/lib/relatorio/exportar";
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

describe("abasDoDocumento", () => {
  const doc = {
    v: 1 as const, titulo: "Painel", periodo: { base: "mes_ano_card" as const }, filtros: {},
    blocos: [
      { id: "a", titulo: "Mix por categoria", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
      { id: "b", titulo: "Cores por coleção", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
    ],
  };
  const resultados = new Map([["a", resultadoFake("A")], ["b", resultadoFake("B")]]);

  it("gera abas na ordem dos blocos, nomes ≤31 chars e únicos", () => {
    const abas = abasDoDocumento(doc, resultados);
    expect(abas.length).toBeGreaterThanOrEqual(2);
    const nomes = abas.map((x) => x.nome);
    expect(nomes.every((n) => n.length <= 31)).toBe(true);
    expect(new Set(nomes).size).toBe(nomes.length);
    expect(nomes[0].startsWith("B1")).toBe(true);
  });
  it("cada aba tem matriz com cabeçalho (1+ linhas)", () => {
    const abas = abasDoDocumento(doc, resultados);
    expect(abas[0].matriz.length).toBeGreaterThanOrEqual(1);
  });
  it("pula bloco sem resultado e remove caracteres proibidos do nome", () => {
    const d = { ...doc, blocos: [
      { id: "a", titulo: "Mix: a/b?[x]*\\", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
      { id: "z", titulo: "Sem resultado", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
    ] };
    const abas = abasDoDocumento(d, new Map([["a", resultadoFake("A")]]));
    expect(abas.length).toBeGreaterThanOrEqual(1);
    expect(abas.every((x) => !/[:\\/?*[\]]/.test(x.nome))).toBe(true);
    expect(abas.every((x) => !x.nome.startsWith("B2"))).toBe(true);
  });
  it("títulos longos idênticos continuam únicos e ≤31 chars", () => {
    const longo = "T".repeat(60);
    const d = { ...doc, blocos: [
      { id: "a", titulo: longo, herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
      { id: "b", titulo: longo, herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
    ] };
    const nomes = abasDoDocumento(d, resultados).map((x) => x.nome);
    expect(nomes.every((n) => n.length <= 31)).toBe(true);
    expect(new Set(nomes).size).toBe(nomes.length);
  });
});

describe("podeCsv", () => {
  it("documento de 2+ blocos NÃO permite CSV", () => {
    const doc2 = { v: 1 as const, titulo: "d", periodo: { base: "mes_ano_card" as const }, filtros: {},
      blocos: [
        { id: "a", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
        { id: "b", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
      ] };
    const r = new Map([["a", resultadoFake("A")], ["b", resultadoFake("B")]]);
    expect(podeCsv(doc2, r)).toBe(false);
  });
  it("1 bloco: segue o formato do planoExport; sem resultado → false", () => {
    const doc1 = { v: 1 as const, titulo: "d", periodo: { base: "mes_ano_card" as const }, filtros: {},
      blocos: [{ id: "a", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) }] };
    const r = resultadoFake("A");
    expect(podeCsv(doc1, new Map([["a", r]]))).toBe(planoExport(r).formato === "csv");
    expect(podeCsv(doc1, new Map())).toBe(false);
  });
});
