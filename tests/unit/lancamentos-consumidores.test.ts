// @vitest-environment happy-dom
// Lançamento configurável — os CONSUMIDORES: grade de produtos (célula só-leitura, ordenação, colar), ModeloResumoMeta, o resumo do card,
// o relatório (rótulo do eixo) e o anti-drift "nenhuma lista fixa 1..5 de lançamento sobrou em src/".
// O registro guarda o NÚMERO; a tela mostra o NOME (Cadastro › Atributos › Lançamentos).
import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readdirSync, readFileSync, statSync } from "node:fs";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));

import { ModeloResumoMeta } from "@/components/shared/ModeloResumoMeta";
import { chaveLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import { opcoesDaColuna, resolverRotulosProduto, textoDaCelula } from "@/lib/produto-grade/celulas";
import { mapearColagemProduto, type EntradaColagemProduto } from "@/lib/produto-grade/colar-tsv";
import { colunasNaOrdemDaTela, colunasVisiveis } from "@/lib/produto-grade/colunas";
import { montarLinhas, valorColuna, type ModeloGradeEntrada } from "@/lib/produto-grade/linhas";
import { ordenarLinhasProduto } from "@/lib/produto-grade/ordenar";
import { produtoParaDraft, type ProdutoDraft } from "@/lib/produto-grade/salvar";
import { opcoesLancamento, nomeLancamento, type LancamentoOpcao } from "@/lib/lancamentos-opcoes";
import type { GradeOpcoesProduto } from "@/components/planejamento/grade/useProdutosGrade";

const L = (numero: number, nome: string): LancamentoOpcao => ({ id: `id-${numero}`, numero, nome });
// 1 → "A", 2 → "Verão", 3 → "2" (um NOME que é o número de outro)
const LISTA = [L(1, "A"), L(2, "Verão"), L(3, "2")];

// ───────────────────────── grade de produtos ─────────────────────────
const tudo = () => true;
const COLS = colunasNaOrdemDaTela(colunasVisiveis(tudo, tudo));
const COL_SEMANA = COLS.find((c) => c.key === "semana")!;
const modelo = (id: string, semana: string | null): ModeloGradeEntrada =>
  ({ id, rev: 1, nome: `Modelo ${id}`, semana, origem: "interno", versao: 1 }) as unknown as ModeloGradeEntrada;
const OPCOES = { semanas: opcoesLancamento(LISTA), tamanhoTipos: [], colecoes: [], subcolecoesPorColecao: new Map(), linhas: [], meses: [], anos: [], estilistas: [], categorias: [], grupos: [], subcategorias1: [], subcategorias2: [] } as unknown as GradeOpcoesProduto;

function entrada(modelos: ModeloGradeEntrada[]): EntradaColagemProduto {
  const rasc = new Map<string, ProdutoDraft>(modelos.map((m) => [m.id, produtoParaDraft(m)]));
  return {
    linhas: montarLinhas(modelos), colunas: COLS, opcoes: OPCOES, otbOn: false, readOnly: false, integracaoPronta: true,
    canEdit: tudo, estadoDe: () => null, valorDe: (id) => rasc.get(id)!,
  };
}
const colar = (texto: string) => mapearColagemProduto({ linhaIdx: 0, colIdx: COLS.indexOf(COL_SEMANA) }, [[texto]], entrada([modelo("M1", null)]));

describe("grade de produtos — Lançamento mostra o NOME e grava o NÚMERO", () => {
  it("opções do select: id = número, nome = o configurado; valor órfão entra com o próprio número", () => {
    expect(opcoesDaColuna("semana", OPCOES, { categoriaId: null, colecaoId: null, atual: null }).map((o) => `${o.id}:${o.nome}`)).toEqual(["1:A", "2:Verão", "3:2"]);
    expect(opcoesDaColuna("semana", OPCOES, { categoriaId: null, colecaoId: null, atual: "9" }).at(-1)).toEqual({ id: "9", nome: "9" });
  });

  it("célula só-leitura e ordenação usam o nome; sem resolver, o próprio número", () => {
    const linha = montarLinhas([modelo("M1", "2")])[0];
    const resolver = resolverRotulosProduto(OPCOES);
    expect(valorColuna(linha, COL_SEMANA, resolver)).toBe("Verão");
    expect(textoDaCelula(linha, COL_SEMANA, resolver)).toBe("Verão");
    expect(valorColuna(linha, COL_SEMANA)).toBe("2");
    const sem = montarLinhas([modelo("M2", null)])[0];
    expect(valorColuna(sem, COL_SEMANA, resolver)).toBeNull();
  });

  it("ordenar pela coluna Lançamento segue o NÚMERO (a ordem da lista de Atributos e do Planejamento), não o nome mostrado (M14)", () => {
    // nomes fora de ordem alfabética de propósito: 1 → "Zeta", 2 → "Alfa", 10 → "Meio"; vazio por último
    const lista = [L(1, "Zeta"), L(2, "Alfa"), L(10, "Meio")];
    const op = { ...OPCOES, semanas: opcoesLancamento(lista) } as GradeOpcoesProduto;
    const linhas = montarLinhas([modelo("A", "10"), modelo("B", "2"), modelo("C", null), modelo("D", "1")]);
    const resolver = resolverRotulosProduto(op);
    const ids = (ls: ReturnType<typeof montarLinhas>) => ls.map((l) => l.modeloId);
    expect(ids(ordenarLinhasProduto(linhas, COL_SEMANA, "asc", resolver))).toEqual(["D", "B", "A", "C"]); // 1, 2, 10 (nome seria Alfa, Meio, Zeta)
    expect(ids(ordenarLinhasProduto(linhas, COL_SEMANA, "desc", resolver))).toEqual(["A", "B", "D", "C"]);
    // a célula continua mostrando o NOME
    expect(textoDaCelula(linhas[0], COL_SEMANA, resolver)).toBe("Meio");
  });

  it("colar por NOME grava o número; por NÚMERO também (planilha antiga); o nome vale antes do número", () => {
    expect(colar("Verão").patches[0].campos).toEqual({ semana: "2" });
    expect(colar("verao").patches[0].campos).toEqual({ semana: "2" });
    expect(colar("1").patches[0].campos).toEqual({ semana: "1" }); // nenhum nome é "1" → o número 1
    expect(colar("2").patches[0].campos).toEqual({ semana: "3" }); // o 3 se chama "2": vale o que está na tela
  });

  it("colar nome desconhecido não grava e marca a célula", () => {
    const r = colar("Outono");
    expect(r.patches).toHaveLength(0);
    expect(r.ignoradas[0].motivo).toBe("sem-correspondencia");
    expect(Object.values(r.avisos)[0]).toMatch(/Outono/);
    expect(colar("7").patches).toHaveLength(0);
  });
});

// ───────────────────────── resumos / textos ─────────────────────────
describe("ModeloResumoMeta", () => {
  // (o resumo "Verão 2027 · lanç. Verão" no cabeçalho da seção Coleção saiu junto com a seção — 11/dez/2026: os 6 campos moram na seção 1)
  it("nomeLancamento resolve o NOME do número gravado", () => {
    expect(nomeLancamento(LISTA, "2")).toBe("Verão");
  });

  function meta(lancamento: string | null, lista?: LancamentoOpcao[]) {
    const qc = new QueryClient();
    if (lista) qc.setQueryData(chaveLancamentoOpcoes("t1"), lista);
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(ModeloResumoMeta, { colecao: "Verão 27", lancamento })));
  }
  it("mostra o nome configurado no lugar do número", () => {
    expect(meta("2", LISTA)).toContain("Verão 27 · Lançamento Verão");
  });
  it("lista ainda não chegou = o próprio número (nada quebra)", () => {
    expect(meta("2")).toContain("Verão 27 · Lançamento 2");
    expect(meta(null, LISTA)).not.toContain("Lançamento");
  });
});

// ───────────────────────── anti-drift ─────────────────────────
const SRC = process.cwd() + "/src/"; // (no happy-dom `import.meta.url` não é file:) — o vitest roda na raiz do repo
function arquivos(dir: string, out: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    const p = dir + nome;
    if (statSync(p).isDirectory()) { if (nome !== "integrations") arquivos(p + "/", out); }
    else if (/\.(ts|tsx)$/.test(nome)) out.push(p);
  }
  return out;
}

describe("anti-drift — nenhuma lista fixa de Lançamento sobrou em src/", () => {
  // EXATAMENTE cinco itens "1".."5" com fechamento: a lista de Versão ["1",…,"6"] (BulkEditDialog) não é Lançamento e não casa.
  const LISTA_FIXA = /\[\s*["']1["']\s*,\s*["']2["']\s*,\s*["']3["']\s*,\s*["']4["']\s*,\s*["']5["']\s*\]/;
  it("o detector pega a lista de cinco e ignora a de seis", () => {
    expect(LISTA_FIXA.test('const a = ["1","2","3","4","5"]')).toBe(true);
    expect(LISTA_FIXA.test("const a = ['1', '2', '3', '4', '5'].map(f)")).toBe(true);
    expect(LISTA_FIXA.test('const v = ["1","2","3","4","5","6"]')).toBe(false);
  });
  it("nenhum arquivo de src/ tem a lista fixa (as opções vêm de useLancamentoOpcoes / opcoesLancamento)", () => {
    const achados = arquivos(SRC).filter((f) => LISTA_FIXA.test(readFileSync(f, "utf8"))).map((f) => f.slice(SRC.length));
    expect(achados).toEqual([]);
  });
  it("M2: os selects que GRAVAM o Lançamento (Sheet, Criar vários cards) ficam desabilitados com 'Tentar de novo' enquanto a lista da loja não chega; a grade, o lote e o Dev não oferecem o padrão", () => {
    // O select do Sheet mora em `ColecaoCampos` (11/dez/2026: a seção "Coleção" entrou em "Informações Gerais"); o hook segue no orquestrador, que o passa por props.
    for (const rel of ["components/planejamento/planejamento-detail/ColecaoCampos.tsx", "routes/_authenticated/criacao.planejamento.tsx"]) {
      const src = readFileSync(SRC + rel, "utf8");
      expect(src, rel).toMatch(/disabled=\{!lancPronto\}/);
      expect(src, rel).toMatch(/Não foi possível carregar os lançamentos\.[\s\S]{0,120}Tentar de novo/);
      expect(src, rel).toMatch(/lancRefetch/);
    }
    expect(readFileSync(SRC + "components/planejamento/grade/useProdutosGrade.ts", "utf8")).toMatch(/semanas: lancPronto \?/);
    expect(readFileSync(SRC + "components/planejamento/BulkEditDialog.tsx", "utf8")).toMatch(/lancPronto \? opcoesLancamento/);
    expect(readFileSync(SRC + "components/desenvolvimento/modelo-detail/ModeloInfoSection.tsx", "utf8")).toMatch(/lancPronto \? opcoesLancamento/);
  });
  it("M6: os 3 filtros 'Lançamento nº' unem a lista com os números presentes nos dados (opcoesLancamentoComValores)", () => {
    for (const rel of ["routes/_authenticated/criacao.planejamento.tsx", "routes/_authenticated/criacao.desenvolvimento.tsx", "routes/_authenticated/expedicao.lancamentos.tsx"]) {
      expect(readFileSync(SRC + rel, "utf8"), rel).toMatch(/label: "Lançamento nº"[^\n]*opcoesLancamentoComValores\(lancamentos, /);
    }
  });
  it("toda tela que lista Lançamento usa o hook (não a lista fixa)", () => {
    const precisam = [
      "components/planejamento/PlanejamentoDetail.tsx",
      "components/planejamento/BulkEditDialog.tsx",
      "components/desenvolvimento/modelo-detail/ModeloInfoSection.tsx",
      "components/planejamento/grade/useProdutosGrade.ts",
      "routes/_authenticated/criacao.planejamento.tsx",
      "routes/_authenticated/criacao.desenvolvimento.tsx",
      "routes/_authenticated/expedicao.lancamentos.tsx",
      "routes/_authenticated/dashboard.tsx",
      "components/shared/ModeloResumoMeta.tsx",
      "components/producao/explosao/ExplosaoDetail.tsx",
      "components/otb/ColecaoSheet.tsx",
      "components/otb/ColecaoPVSheet.tsx",
    ];
    for (const rel of precisam) expect(readFileSync(SRC + rel, "utf8"), rel).toContain("useLancamentoOpcoes");
  });
});
