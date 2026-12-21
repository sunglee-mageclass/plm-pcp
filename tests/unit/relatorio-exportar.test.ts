import { describe, it, expect } from "vitest";
import type { ResultadoGerado } from "@/lib/relatorio/resultado";
import type { ConfigRelatorio } from "@/lib/relatorio/config";
import {
  slugRelatorio, nomeArquivoRelatorio, planoExport, matrizAba, matrizParaCsv, rotulosColunas, rotuloMedidaExport,
  resumoFiltros, tabelaImpressao, serieImpressao, avisosRelatorio, TOTAL_GERAL,
} from "@/lib/relatorio/exportar";

const cfg = (over: Partial<ConfigRelatorio> = {}): ConfigRelatorio => ({
  v: 1, eixos: ["categoria", "colecao"], medidas: ["n_produtos", "desvio_custo", "pct_reprovados"],
  filtros: {}, periodo: { base: "mes_ano_card" }, grafico: { tipo: "barras" }, opcoes: { subtotais: true }, ...over,
});
const res = (config: ConfigRelatorio, linhas: ResultadoGerado["dados"]["linhas"]): ResultadoGerado => ({
  config,
  dados: { colunas: [], linhas, total_base: 9, truncado: false, avisos: [], gerado_em: "x" },
});

// 2 eixos COM subtotais
const L2 = [
  { nivel: 2, chaves: [], rotulos: [], m: { n_produtos: 9, desvio_custo: -5.5, pct_reprovados: 12.5 } },
  { nivel: 1, chaves: ["Vestido"], rotulos: ["Vestido"], m: { n_produtos: 9, desvio_custo: -5.5, pct_reprovados: 12.5 } },
  { nivel: 0, chaves: ["Vestido", "A"], rotulos: ["Vestido", "=Verão"], m: { n_produtos: 4, desvio_custo: -10, pct_reprovados: null } },
  { nivel: 0, chaves: ["Vestido", "B"], rotulos: ["Vestido", "Inverno"], m: { n_produtos: 5, desvio_custo: 4.5, pct_reprovados: 25 } },
];

describe("slug / nome do arquivo", () => {
  it("sem acento, minúsculo, hífens; vazio → sem-nome", () => {
    expect(slugRelatorio("  Custo por Coleção — 2026! ")).toBe("custo-por-colecao-2026");
    expect(slugRelatorio("")).toBe("sem-nome");
    expect(slugRelatorio(undefined)).toBe("sem-nome");
    expect(slugRelatorio("???")).toBe("sem-nome");
    const agora = new Date("2026-12-21T01:15:00Z"); // 2026-12-20 22:15 em America/Sao_Paulo
    expect(nomeArquivoRelatorio("Ação", agora, "America/Sao_Paulo")).toBe("relatorio-acao-20261220-2215");
    expect(nomeArquivoRelatorio(undefined, agora, "America/Sao_Paulo")).toBe("relatorio-20261220-2215");
    expect(nomeArquivoRelatorio("???", agora, "America/Sao_Paulo")).toBe("relatorio-20261220-2215");
  });
});

describe("rótulos", () => {
  it("eixo_k vira o rótulo do eixo; medida leva a unidade (sem duplicar %)", () => {
    const m = rotulosColunas(cfg());
    expect(m.get("eixo_1")).toBe("Categoria");
    expect(m.get("eixo_2")).toBe("Coleção");
    expect(m.get("desvio_custo")).toBe("Desvio real − previsto (R$)");
    expect(m.get("pct_reprovados")).toBe("% reprovados");
    expect(rotuloMedidaExport("preco_sobre_custo")).toBe("Preço ÷ custo (×)");
  });
});

describe("planoExport", () => {
  it("2 eixos com subtotais → XLSX Resumo (subtotais + Total geral) e Detalhe (só folhas, sem total)", () => {
    const p = planoExport(res(cfg(), L2));
    expect(p.formato).toBe("xlsx");
    expect(p.abas.map((a) => a.nome)).toEqual(["Resumo", "Detalhe"]);
    const [resumo, det] = p.abas;
    expect(resumo.colunas).toEqual(["eixo_1", "n_produtos", "desvio_custo", "pct_reprovados"]);
    expect(resumo.linhas).toEqual([
      { eixo_1: "Vestido", n_produtos: 9, desvio_custo: -5.5, pct_reprovados: 12.5 },
      { eixo_1: TOTAL_GERAL, n_produtos: 9, desvio_custo: -5.5, pct_reprovados: 12.5 },
    ]);
    expect(det.colunas).toEqual(["eixo_1", "eixo_2", "n_produtos", "desvio_custo", "pct_reprovados"]);
    expect(det.linhas).toHaveLength(2);
    expect(det.linhas[0]).toEqual({ eixo_1: "Vestido", eixo_2: "=Verão", n_produtos: 4, desvio_custo: -10, pct_reprovados: "" });
    // a soma da coluna de Detalhe = total (não dobra com subtotal)
    expect(det.linhas.reduce((s, l) => s + (l.n_produtos as number), 0)).toBe(9);
  });

  it("1 eixo → CSV de 1 aba com folhas + Total geral", () => {
    const l1 = [
      { nivel: 1, chaves: [], rotulos: [], m: { n_produtos: 3 } },
      { nivel: 0, chaves: ["A"], rotulos: ["A"], m: { n_produtos: 1 } },
      { nivel: 0, chaves: ["B"], rotulos: ["B"], m: { n_produtos: 2 } },
    ];
    const p = planoExport(res(cfg({ eixos: ["categoria"], medidas: ["n_produtos"] }), l1));
    expect(p.formato).toBe("csv");
    expect(p.abas).toHaveLength(1);
    expect(p.abas[0].linhas.map((l) => l.eixo_1)).toEqual(["A", "B", TOTAL_GERAL]);
  });

  it("2 eixos SEM subtotais (só folhas) → CSV com caminho completo, sem Resumo", () => {
    const folhas = L2.filter((l) => l.nivel === 0);
    const p = planoExport(res(cfg({ opcoes: { subtotais: false } }), folhas));
    expect(p.formato).toBe("csv");
    expect(p.abas[0].linhas).toHaveLength(2);
    expect(p.abas[0].linhas[1]).toMatchObject({ eixo_1: "Vestido", eixo_2: "Inverno", n_produtos: 5 });
  });
});

describe("matrizAba / CSV", () => {
  it("número cru (negativo não vira texto), texto de fórmula escapado, cabeçalho com rótulos, vazio → ''", () => {
    const p = planoExport(res(cfg(), L2));
    const m = matrizAba(p.abas[1], p.rotulos, p.keysValidas);
    expect(m[0]).toEqual(["Categoria", "Coleção", "Nº de produtos", "Desvio real − previsto (R$)", "% reprovados"]);
    expect(m[1]).toEqual(["Vestido", "'=Verão", 4, -10, ""]);
    expect(typeof m[2][3]).toBe("number");
  });
  it("ignora colunas fora de keysValidas", () => {
    const p = planoExport(res(cfg(), L2));
    const m = matrizAba({ nome: "x", colunas: ["eixo_1", "intrusa"], linhas: [{ eixo_1: "a", intrusa: "b" }] }, p.rotulos, p.keysValidas);
    expect(m).toEqual([["Categoria"], ["a"]]);
  });
  it("CSV pt-BR: BOM, ';' , vírgula decimal, aspas quando preciso", () => {
    const csv = matrizParaCsv([["A;B", "n"], ['x"y', 1234.5], ["z", -2]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toBe('﻿"A;B";n\r\n"x""y";1234,5\r\nz;-2\r\n');
  });
});

describe("impressão", () => {
  it("tabelaImpressao: formata medidas, marca subtotais/total em negrito, indenta por coluna de eixo", () => {
    const t = tabelaImpressao(res(cfg(), L2));
    expect(t.colunas.map((c) => c.label)).toEqual(["Categoria", "Coleção", "Nº de produtos", "Desvio real − previsto (R$)", "% reprovados"]);
    expect(t.linhas).toHaveLength(4); // Vestido, A, B, Total
    expect(t.linhas.map((l) => l.negrito)).toEqual([true, false, false, true]);
    expect(t.linhas[1].cel.eixo_1).toBe("");
    expect(t.linhas[1].cel.eixo_2).toBe("=Verão");
    expect(t.linhas[1].cel.pct_reprovados).toBe("—");
    expect(t.linhas[3].cel.eixo_1).toBe(TOTAL_GERAL);
  });
  it("serieImpressao: null em 'tabela'; usa Top e a medida do gráfico", () => {
    expect(serieImpressao(res(cfg({ grafico: { tipo: "tabela" } }), L2))).toBeNull();
    const s = serieImpressao(res(cfg({ grafico: { tipo: "barras_horizontais", medida: "n_produtos" } }), L2));
    expect(s?.horizontal).toBe(true);
    expect(s?.dados).toEqual([{ nome: "Vestido", valor: 9 }]);
  });
  it("resumoFiltros: eixos, período e filtros curtos", () => {
    const t = resumoFiltros(cfg({
      periodo: { base: "data_lancamento", de: "2026-01-05", ate: "2026-03-31" },
      filtros: { colecoes: ["A", "B", "C", "D"], lancado: "sim", incluir_reprovados: true },
    }));
    expect(t).toBe("Agrupado por Categoria › Coleção · Data de lançamento (planejada) de 05/01/2026 a 31/03/2026 · Coleção: A, B, C +1 · Só lançados · Inclui reprovados");
    expect(resumoFiltros(cfg())).toContain("Mês/ano do card: todo o período");
  });
});

describe("escape de fórmula (folha e subtotal) + quoting", () => {
  const PERIGOSOS = ["=a", "+a", "-a", "@a", "\ta", "\ra"];
  for (const t of PERIGOSOS) {
    it(`prefixa ' em ${JSON.stringify(t)} na FOLHA e no SUBTOTAL`, () => {
      const linhas = [
        { nivel: 2, chaves: [], rotulos: [], m: { n_produtos: 1 } },
        { nivel: 1, chaves: [t], rotulos: [t], m: { n_produtos: 1 } },
        { nivel: 0, chaves: [t, "x"], rotulos: [t, t], m: { n_produtos: 1 } },
      ];
      const p = planoExport(res(cfg({ medidas: ["n_produtos"] }), linhas));
      const [resumo, det] = p.abas;
      expect(matrizAba(resumo, p.rotulos, p.keysValidas)[1][0]).toBe(`'${t}`); // subtotal
      const f = matrizAba(det, p.rotulos, p.keysValidas)[1];
      expect(f[0]).toBe(`'${t}`); // folha, eixo_1
      expect(f[1]).toBe(`'${t}`); // folha, eixo_2
    });
  }
  it("escape + quoting: =a;b → \"'=a;b\"", () => {
    const m = matrizAba({ nome: "x", colunas: ["eixo_1"], linhas: [{ eixo_1: "=a;b" }] }, new Map([["eixo_1", "E"]]), new Set(["eixo_1"]));
    expect(m[1][0]).toBe("'=a;b");
    expect(matrizParaCsv(m)).toBe('\uFEFFE\r\n"\'=a;b"\r\n');
  });
  it("arredonda a 6 casas no CSV (sem dízima/notação científica)", () => {
    expect(matrizParaCsv([["n"], [100 / 3], [1e-7], [-2.5]])).toBe("\uFEFFn\r\n33,333333\r\n0\r\n-2,5\r\n");
  });
});

describe("resultado TRUNCADO", () => {
  // O teto cortou as folhas de "Saia": o subtotal ficou sem filhos (nível 1, órfão).
  const LT = [
    { nivel: 2, chaves: [], rotulos: [], m: { n_produtos: 9 } },
    { nivel: 1, chaves: ["Vestido"], rotulos: ["Vestido"], m: { n_produtos: 4 } },
    { nivel: 1, chaves: ["Saia"], rotulos: ["Saia"], m: { n_produtos: 5 } },
    { nivel: 0, chaves: ["Vestido", "A"], rotulos: ["Vestido", "Verão"], m: { n_produtos: 4 } },
  ];
  const r = (): ResultadoGerado => {
    const x = res(cfg({ medidas: ["n_produtos"] }), LT);
    x.dados.truncado = true; x.dados.avisos = ["Medida X incompleta"];
    return x;
  };
  it("pai órfão NÃO entra no Detalhe (soma não dobra); entra no Resumo; avisos viram aba Avisos", () => {
    const p = planoExport(r());
    expect(p.formato).toBe("xlsx");
    const det = p.abas.find((a) => a.nome === "Detalhe")!;
    expect(det.linhas).toEqual([{ eixo_1: "Vestido", eixo_2: "Verão", n_produtos: 4 }]);
    const resumo = p.abas.find((a) => a.nome === "Resumo")!;
    expect(resumo.linhas.map((l) => l.eixo_1)).toEqual(["Vestido", "Saia", TOTAL_GERAL]);
    const av = p.abas.find((a) => a.nome === "Avisos")!;
    expect(av.linhas.map((l) => l.aviso)).toEqual(avisosRelatorio(r()));
    expect(av.linhas).toHaveLength(2);
    expect(matrizAba(av, p.rotulos, p.keysValidas)[0]).toEqual(["Aviso"]);
  });
  it("CSV (sem subtotais): linhas 'Aviso: …' no fim, 1ª coluna", () => {
    const x = res(cfg({ eixos: ["categoria"], medidas: ["n_produtos"] }), [
      { nivel: 1, chaves: [], rotulos: [], m: { n_produtos: 1 } },
      { nivel: 0, chaves: ["A"], rotulos: ["A"], m: { n_produtos: 1 } },
    ]);
    x.dados.truncado = true; x.dados.avisos = ["Y"];
    const p = planoExport(x);
    expect(p.formato).toBe("csv");
    const m = matrizAba(p.abas[0], p.rotulos, p.keysValidas);
    expect(m.slice(-2).map((l) => l[0])).toEqual([expect.stringMatching(/^Aviso: Mostrando as primeiras 2\.000 linhas/), "Aviso: Y"]);
    expect(m.slice(-2)[1][1]).toBe("");
  });
  it("sem truncamento/avisos: nada de Avisos", () => {
    expect(planoExport(res(cfg(), L2)).abas.map((a) => a.nome)).toEqual(["Resumo", "Detalhe"]);
  });
  it("impressão: pai órfão em negrito", () => {
    const t = tabelaImpressao(r());
    expect(t.linhas.map((l) => l.cel.eixo_1)).toEqual(["Vestido", "", "Saia", TOTAL_GERAL]);
    expect(t.linhas.map((l) => l.negrito)).toEqual([true, false, true, true]);
  });
});
