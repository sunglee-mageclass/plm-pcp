// Task 21 — a data de lançamento (planejada) acompanha o Lançamento trocado FORA do Mural (Sheet do Planejamento e "Definir em massa").
// Decisão do dono (23/dez): "a data deve mudar sozinha"; a regra é a da aprovação do Mural (`_mural_data_lancamento` + `coalesce` da 980000).
// Rodada 2 (coordenador): no Sheet a data segue o DESTINO inteiro: trocar a Coleção, a Subcoleção OU o Lançamento refaz a data (como o Mural).
// Rodada 3 (coordenador): o Definir em massa fica igual ao Sheet: trocar só a Coleção ou só a Subcoleção (com ou sem Lançamento) também refaz a data de cada card.
// Aqui: a regra pura, o plano do Definir em massa, a gravação por grupos, a leitura das tabelas, o tratador do Select do Sheet (com Supabase e toast falsos)
// e os portões de FONTE da ligação nas telas. A paridade com o SQL de verdade é do teste de integração `data-do-lancamento-paridade.test.ts`.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  AVISO_SEM_DATA_NO_DESTINO, carregarColecoesParaData, dataDoLancamento, dataDoLancamentoPorId, dataNaTroca, GravacaoParcialError, gravarPlano,
  lerCardsParaTroca, planejarDatasEmMassa, subcolecaoIdPorNome,
  type CardParaTroca, type ClienteDatas, type ColecaoParaData,
} from "@/lib/data-do-lancamento";

const avisos = vi.hoisted(() => ({ erro: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: avisos.erro, warning: avisos.warning, info: avisos.info, success: vi.fn() } }));
const tabelas = vi.hoisted(() => ({ dados: {} as Record<string, unknown[]>, erro: null as unknown, leituras: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => ({
      select: () => ({
        in: (_col: string, vals: readonly string[]) => {
          tabelas.leituras.push(`${t}:${vals.join(",")}`);
          return Promise.resolve({ data: tabelas.erro ? null : (tabelas.dados[t] ?? []), error: tabelas.erro });
        },
      }),
    }),
  },
}));

import { criarAoTrocarDestino, textoDataLancSemData, textoDataLancTrocou, TEXTO_DATA_LANC_ERRO } from "@/components/planejamento/planejamento-detail/dataAoTrocarDestino";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const fonte = (rel: string) => readFileSync(RAIZ + rel, "utf8");

// ───────────────────────────── a cena: Poder de Venda (A, B, C) e Orçamento (X, Y) ─────────────────────────────
const PV: ColecaoParaData = {
  id: "col-pv", tipo: "poder_venda",
  subcolecoes: [
    { id: "sub-a", nome: "A", datas_semanas: { "1": "2027-02-18", "2": "2027-03-04", "3": "  2027-03-18 ", "4": "abc", "5": "" }, data_lancamento: "2027-02-01" },
    { id: "sub-b", nome: "B", datas_semanas: {}, data_lancamento: "2027-05-05" },
    { id: "sub-c", nome: "C", datas_semanas: { "1": "2027-02-31" }, data_lancamento: "2027-06-06" },
    { id: "sub-d", nome: "D", datas_semanas: {}, data_lancamento: null },
  ],
  semanas: [],
};
const ORC: ColecaoParaData = {
  id: "col-orc", tipo: "orcamento",
  subcolecoes: [
    { id: "sub-x", nome: "X", datas_semanas: {}, data_lancamento: "2027-09-09" },
    { id: "sub-y", nome: "Y", datas_semanas: {}, data_lancamento: null },
  ],
  semanas: [
    { id: "w1", subcolecao_id: null, semana: "1", data: "2027-04-01" },
    { id: "w2", subcolecao_id: "sub-x", semana: "1", data: "2027-04-15" },
    { id: "w3", subcolecao_id: "sub-x", semana: "2", data: null },
    { id: "w4", subcolecao_id: null, semana: "2", data: "2027-05-01" },
    { id: "w5", subcolecao_id: null, semana: "3", data: null },
  ],
};
const OUTRO: ColecaoParaData = { id: "col-x", tipo: null, subcolecoes: [], semanas: [] };

describe("dataDoLancamento — a regra do `_mural_data_lancamento`", () => {
  it("Poder de Venda: a data do PRÓPRIO lançamento vale mais que a da subcoleção", () => {
    expect(dataDoLancamento(PV, "A", "1")).toBe("2027-02-18");
    expect(dataDoLancamento(PV, "A", "2")).toBe("2027-03-04");
  });
  it("Poder de Venda: lançamento sem data própria (ausente, vazia, ilegível ou dia que não existe) cai na data da subcoleção", () => {
    expect(dataDoLancamento(PV, "A", "5")).toBe("2027-02-01");
    expect(dataDoLancamento(PV, "A", "4")).toBe("2027-02-01");
    expect(dataDoLancamento(PV, "A", "9")).toBe("2027-02-01");
    expect(dataDoLancamento(PV, "B", "2")).toBe("2027-05-05");
    expect(dataDoLancamento(PV, "C", "1")).toBe("2027-06-06"); // 2027-02-31 não existe
  });
  it("Poder de Venda: o texto da data é aparado; sem subcoleção (ou subcoleção que não existe) não há data", () => {
    expect(dataDoLancamento(PV, "A", "3")).toBe("2027-03-18");
    expect(dataDoLancamento(PV, null, "1")).toBeNull();
    expect(dataDoLancamento(PV, "", "1")).toBeNull();
    expect(dataDoLancamento(PV, "Z", "1")).toBeNull();
    expect(dataDoLancamentoPorId(PV, "sub-de-outra-colecao", "1")).toBeNull();
    expect(dataDoLancamento(PV, "D", "1")).toBeNull(); // nem a subcoleção tem data
  });
  it("Orçamento: a linha da própria subcoleção ganha da linha sem subcoleção; NUNCA a data da subcoleção", () => {
    expect(dataDoLancamento(ORC, "X", "1")).toBe("2027-04-15");
    expect(dataDoLancamento(ORC, "Y", "1")).toBe("2027-04-01");
    expect(dataDoLancamento(ORC, null, "1")).toBe("2027-04-01");
    expect(dataDoLancamento(ORC, "X", "2")).toBe("2027-05-01"); // a linha da X sem data é ignorada: vale a sem subcoleção
    expect(dataDoLancamento(ORC, "X", "3")).toBeNull();
    expect(dataDoLancamento(ORC, "X", "9")).toBeNull();
  });
  it("lançamento vazio, coleção ausente (só em texto) ou de outro tipo: sem data", () => {
    for (const s of ["", "  ", null, undefined]) expect(dataDoLancamento(PV, "A", s)).toBeNull();
    expect(dataDoLancamento(null, "A", "1")).toBeNull();
    expect(dataDoLancamento(undefined, "A", "1")).toBeNull();
    expect(dataDoLancamento(OUTRO, "A", "1")).toBeNull();
  });
  it("o lançamento é comparado aparado e aceita número", () => {
    expect(dataDoLancamento(PV, "A", " 1 ")).toBe("2027-02-18");
    expect(dataDoLancamentoPorId(PV, "sub-a", 2)).toBe("2027-03-04");
  });
  it("a subcoleção é achada pelo NOME dentro da coleção", () => {
    expect(subcolecaoIdPorNome(PV, "B")).toBe("sub-b");
    expect(subcolecaoIdPorNome(PV, " B ")).toBe("sub-b");
    expect(subcolecaoIdPorNome(PV, "b")).toBeNull();
    expect(subcolecaoIdPorNome(null, "B")).toBeNull();
  });
});

describe("dataNaTroca — a regra da aprovação do Mural (`coalesce` da 980000)", () => {
  it("lançamento novo COM data: a data dele", () => {
    expect(dataNaTroca({ semanaNova: "2", dataDoNovo: "2027-03-04", dataAtual: "2027-02-18" })).toEqual({ data: "2027-03-04", aviso: null });
  });
  it("lançamento novo SEM data: a peça fica com a que tinha, com o aviso do Mural", () => {
    expect(dataNaTroca({ semanaNova: "2", dataDoNovo: null, dataAtual: "2027-02-18" })).toEqual({ data: "2027-02-18", aviso: AVISO_SEM_DATA_NO_DESTINO });
    expect(dataNaTroca({ semanaNova: "2", dataDoNovo: null, dataAtual: null })).toEqual({ data: null, aviso: "sem_data_no_destino" });
    expect(dataNaTroca({ semanaNova: "2", dataDoNovo: null, dataAtual: "" })).toEqual({ data: null, aviso: "sem_data_no_destino" });
  });
  it("sem lançamento: sem data e sem aviso (o destino \"Sem lançamento\" do Mural)", () => {
    expect(dataNaTroca({ semanaNova: "", dataDoNovo: null, dataAtual: "2027-02-18" })).toEqual({ data: null, aviso: null });
    expect(dataNaTroca({ semanaNova: null, dataDoNovo: "2027-03-04", dataAtual: "2027-02-18" })).toEqual({ data: null, aviso: null });
  });
});

// ───────────────────────────── Definir em massa ─────────────────────────────
const card = (id: string, o: Partial<CardParaTroca> = {}): CardParaTroca => ({ id, colecao_id: "col-pv", subcolecao: "A", semana: "1", data_lancamento: "2027-02-18", ...o });
const COLECOES = new Map<string, ColecaoParaData>([["col-pv", PV], ["col-orc", ORC]]);

describe("planejarDatasEmMassa — a data é POR PEÇA", () => {
  it("troca em massa muda a data de cada peça pela do lançamento novo na subcoleção dela", () => {
    const plano = planejarDatasEmMassa({
      ids: ["a", "b", "c"], colecaoPorId: COLECOES, troca: { semana: "2" },
      cards: [card("a", { subcolecao: "A" }), card("b", { subcolecao: "B", data_lancamento: "2027-01-01" }), card("c", { subcolecao: "A" })],
    });
    expect(plano.grupos).toEqual([
      { ids: ["a", "c"], data_lancamento: "2027-03-04" },
      { ids: ["b"], data_lancamento: "2027-05-05" },
    ]);
    expect(plano.acompanharam).toBe(3);
    expect(plano.semDataNoDestino).toBe(0);
  });
  it("card que JÁ está no lançamento escolhido não trocou: a data dele não é tocada (mesmo a digitada à mão)", () => {
    const plano = planejarDatasEmMassa({
      ids: ["a", "b"], colecaoPorId: COLECOES, troca: { semana: "2" },
      cards: [card("a", { semana: "2", data_lancamento: "2027-12-12" }), card("b", { semana: "1" })],
    });
    expect(plano.grupos).toEqual([{ ids: ["a"] }, { ids: ["b"], data_lancamento: "2027-03-04" }]);
    expect(plano.acompanharam).toBe(1);
  });
  it("\"já está nesse lançamento\" é o DESTINO inteiro (coleção, subcoleção e lançamento, como o \"destino igual\" do Mural): se o diálogo também troca a subcoleção, a data segue o destino", () => {
    // o diálogo manda Subcoleção = B e Lançamento = 1; um card está em (A, 1) e o outro em (A, 2): os DOIS acabam em (B, 1) e têm de ter a mesma data
    const plano = planejarDatasEmMassa({
      ids: ["a", "b"], colecaoPorId: COLECOES, troca: { semana: "1", subcolecao: "B" },
      cards: [card("a", { subcolecao: "A", semana: "1", data_lancamento: "2027-02-18" }), card("b", { subcolecao: "A", semana: "2", data_lancamento: "2027-03-04" })],
    });
    expect(plano.grupos).toEqual([{ ids: ["a", "b"], data_lancamento: "2027-05-05" }]);
    expect(plano.acompanharam).toBe(2);
    // quem já está em (B, 1) não muda; trocar a coleção também é outro destino
    const jaNoDestino = planejarDatasEmMassa({
      ids: ["a", "b"], colecaoPorId: COLECOES, troca: { semana: "1", subcolecao: "B" },
      cards: [card("a", { subcolecao: " B ", semana: "1", data_lancamento: "2027-12-12" }), card("b", { subcolecao: "A", semana: "1" })],
    });
    expect(jaNoDestino.grupos).toEqual([{ ids: ["a"] }, { ids: ["b"], data_lancamento: "2027-05-05" }]);
    const outraColecao = planejarDatasEmMassa({
      ids: ["a"], colecaoPorId: COLECOES, troca: { semana: "1", colecao_id: "col-orc", subcolecao: "X" },
      cards: [card("a", { semana: "1", data_lancamento: "2027-02-18" })],
    });
    expect(outraColecao.grupos).toEqual([{ ids: ["a"], data_lancamento: "2027-04-15" }]);
  });
  it("a data que já é a certa não gera UPDATE a mais: o caso comum é 1 grupo só", () => {
    const plano = planejarDatasEmMassa({
      ids: ["a", "b"], colecaoPorId: COLECOES, troca: { semana: "2" },
      cards: [card("a", { semana: "1", data_lancamento: "2027-03-04" }), card("b", { semana: "1", data_lancamento: "2027-03-04" })],
    });
    expect(plano.grupos).toEqual([{ ids: ["a", "b"] }]);
    expect(plano.acompanharam).toBe(0);
  });
  it("lançamento novo SEM data: o card fica com a data que tinha e entra na contagem do aviso", () => {
    const plano = planejarDatasEmMassa({
      ids: ["a", "b"], colecaoPorId: COLECOES, troca: { semana: "9" },
      cards: [card("a"), card("b", { data_lancamento: null })],
    });
    // o lançamento 9 não tem data própria na A: cai na data da subcoleção (2027-02-01) — com data, não é aviso
    expect(plano.grupos).toEqual([{ ids: ["a", "b"], data_lancamento: "2027-02-01" }]);
    const orc = planejarDatasEmMassa({
      ids: ["a", "b"], colecaoPorId: COLECOES, troca: { semana: "3" },
      cards: [card("a", { colecao_id: "col-orc", subcolecao: "X" }), card("b", { colecao_id: "col-orc", subcolecao: "Y", data_lancamento: null })],
    });
    expect(orc.grupos).toEqual([{ ids: ["a", "b"] }]);
    expect(orc.semDataNoDestino).toBe(2);
    expect(orc.acompanharam).toBe(0);
  });
  it("a coleção e a subcoleção EFETIVAS são as do diálogo, se ele também as troca", () => {
    const plano = planejarDatasEmMassa({
      ids: ["a"], colecaoPorId: COLECOES, troca: { semana: "1", colecao_id: "col-orc", subcolecao: "X" },
      cards: [card("a", { semana: "2" })],
    });
    expect(plano.grupos).toEqual([{ ids: ["a"], data_lancamento: "2027-04-15" }]);
    // só a subcoleção do diálogo (a coleção é a do card)
    const soSub = planejarDatasEmMassa({
      ids: ["a"], colecaoPorId: COLECOES, troca: { semana: "2", subcolecao: "B" },
      cards: [card("a", { semana: "1", subcolecao: "A" })],
    });
    expect(soSub.grupos).toEqual([{ ids: ["a"], data_lancamento: "2027-05-05" }]);
  });
  it("card sem coleção cadastrada (OTB desligado, coleção só em texto) ou sem leitura: a data não é tocada e não há aviso", () => {
    const plano = planejarDatasEmMassa({
      ids: ["a", "b", "sumiu"], colecaoPorId: COLECOES, troca: { semana: "2" },
      cards: [card("a", { colecao_id: null }), card("b", { colecao_id: "col-que-nao-veio" })],
    });
    expect(plano.grupos).toEqual([{ ids: ["a", "b", "sumiu"] }]);
    expect(plano.acompanharam).toBe(0);
    expect(plano.semDataNoDestino).toBe(0);
  });
  // Rodada 3: o Definir em massa fica igual ao Sheet — qualquer uma das 3 trocas (Coleção, Subcoleção, Lançamento) refaz a data pelo destino FINAL de cada card
  it("trocar SÓ a Subcoleção refaz a data pelo lançamento que o card já tem, na subcoleção nova (cada card o seu)", () => {
    const plano = planejarDatasEmMassa({
      ids: ["a", "b", "c"], colecaoPorId: COLECOES, troca: { subcolecao: "B" },
      cards: [
        card("a", { subcolecao: "A", semana: "1", data_lancamento: "2027-02-18" }),
        card("b", { subcolecao: "A", semana: "2", data_lancamento: "2027-03-04" }),
        card("c", { subcolecao: "B", semana: "1", data_lancamento: "2027-12-12" }), // já está em B/1: não trocou, a data digitada fica
      ],
    });
    // B não tem data própria por lançamento: os dois que trocaram caem na data da subcoleção B; o que já estava lá não é tocado
    expect(plano.grupos).toEqual([{ ids: ["c"] }, { ids: ["a", "b"], data_lancamento: "2027-05-05" }]);
    expect(plano.acompanharam).toBe(2);
    expect(plano.semDataNoDestino).toBe(0);
    // a data do lançamento PRÓPRIO na subcoleção nova vale mais: de B para A, o lançamento 1 e o 2 têm cada um a sua data
    const paraA = planejarDatasEmMassa({
      ids: ["a", "b"], colecaoPorId: COLECOES, troca: { subcolecao: "A" },
      cards: [card("a", { subcolecao: "B", semana: "1", data_lancamento: "2027-05-05" }), card("b", { subcolecao: "B", semana: "2", data_lancamento: "2027-05-05" })],
    });
    expect(paraA.grupos).toEqual([{ ids: ["a"], data_lancamento: "2027-02-18" }, { ids: ["b"], data_lancamento: "2027-03-04" }]);
    expect(paraA.acompanharam).toBe(2);
  });
  it("trocar SÓ a Coleção refaz a data pela subcoleção e pelo lançamento que o card já tem, lendo a coleção NOVA", () => {
    // o card está em Poder de Venda A/2 e vai para o Orçamento: a subcoleção "A" não existe lá, vale a linha SEM subcoleção do lançamento 2 (2027-05-01)
    const plano = planejarDatasEmMassa({
      ids: ["a", "b"], colecaoPorId: COLECOES, troca: { colecao_id: "col-orc" },
      cards: [card("a", { subcolecao: "A", semana: "2", data_lancamento: "2027-03-04" }), card("b", { subcolecao: "X", semana: "1", data_lancamento: "2027-12-12" })],
    });
    expect(plano.grupos).toEqual([{ ids: ["b"], data_lancamento: "2027-04-15" }, { ids: ["a"], data_lancamento: "2027-05-01" }]);
    expect(plano.acompanharam).toBe(2);
    // quem já está na coleção escolhida não trocou: a data fica
    const jaLa = planejarDatasEmMassa({
      ids: ["a"], colecaoPorId: COLECOES, troca: { colecao_id: "col-pv" },
      cards: [card("a", { semana: "2", data_lancamento: "2027-12-12" })],
    });
    expect(jaLa.grupos).toEqual([{ ids: ["a"] }]);
    expect(jaLa.acompanharam).toBe(0);
  });
  it("Coleção + Subcoleção sem Lançamento: o destino final inteiro; sem data no destino o card fica com a que tinha e entra no aviso", () => {
    const plano = planejarDatasEmMassa({
      ids: ["a", "b"], colecaoPorId: COLECOES, troca: { colecao_id: "col-orc", subcolecao: "X" },
      cards: [card("a", { semana: "1" }), card("b", { semana: "3", data_lancamento: "2027-03-04" })],
    });
    // a: Orçamento X/1 = 2027-04-15; b: o lançamento 3 não tem data no Orçamento: fica a que tinha, com aviso
    expect(plano.grupos).toEqual([{ ids: ["b"] }, { ids: ["a"], data_lancamento: "2027-04-15" }]);
    expect(plano.acompanharam).toBe(1);
    expect(plano.semDataNoDestino).toBe(1);
  });
  it("peça SEM lançamento no destino não tem a data mexida (nem aviso): o card não tinha e o diálogo não escolheu um", () => {
    const plano = planejarDatasEmMassa({
      ids: ["a", "b", "c"], colecaoPorId: COLECOES, troca: { subcolecao: "B" },
      cards: [
        card("a", { semana: null, data_lancamento: "2027-12-12" }),
        card("b", { semana: "  ", data_lancamento: null }),
        card("c", { semana: "1", subcolecao: "A", data_lancamento: "2027-02-18" }),
      ],
    });
    expect(plano.grupos).toEqual([{ ids: ["a", "b"] }, { ids: ["c"], data_lancamento: "2027-05-05" }]);
    expect(plano.acompanharam).toBe(1);
    expect(plano.semDataNoDestino).toBe(0);
    // mesma coisa trocando só a Coleção
    const soColecao = planejarDatasEmMassa({
      ids: ["a"], colecaoPorId: COLECOES, troca: { colecao_id: "col-orc" },
      cards: [card("a", { semana: null, data_lancamento: "2027-12-12" })],
    });
    expect(soColecao.grupos).toEqual([{ ids: ["a"] }]);
    expect(soColecao.acompanharam).toBe(0);
    expect(soColecao.semDataNoDestino).toBe(0);
  });
  it("o diálogo que escolhe o Lançamento dá lançamento ao card que não tinha: aí a data segue o destino (coleção, subcoleção e lançamento finais)", () => {
    const plano = planejarDatasEmMassa({
      ids: ["a"], colecaoPorId: COLECOES, troca: { semana: "2", subcolecao: "A" },
      cards: [card("a", { semana: null, subcolecao: "B", data_lancamento: null })],
    });
    expect(plano.grupos).toEqual([{ ids: ["a"], data_lancamento: "2027-03-04" }]);
    expect(plano.acompanharam).toBe(1);
  });
  it("card sem coleção cadastrada continua intocado com só Subcoleção trocada (e peça que sumiu da leitura também)", () => {
    const plano = planejarDatasEmMassa({
      ids: ["a", "sumiu"], colecaoPorId: COLECOES, troca: { subcolecao: "B" },
      cards: [card("a", { colecao_id: null })],
    });
    expect(plano.grupos).toEqual([{ ids: ["a", "sumiu"] }]);
    expect(plano.acompanharam).toBe(0);
  });
  it("todo id do lote aparece em exatamente um grupo", () => {
    const ids = ["a", "b", "c", "d", "e"];
    const plano = planejarDatasEmMassa({
      ids, colecaoPorId: COLECOES, troca: { semana: "2" },
      cards: [card("a"), card("b", { subcolecao: "B" }), card("c", { semana: "2" }), card("d", { colecao_id: null })],
    });
    expect(plano.grupos.flatMap((g) => g.ids).sort()).toEqual(ids);
  });
});

describe("gravarPlano — um UPDATE por grupo", () => {
  const chamadas: Array<{ patch: Record<string, unknown>; ids: string[] }> = [];
  beforeEach(() => { chamadas.length = 0; });
  const ok = (patch: Record<string, unknown>, ids: string[]) => { chamadas.push({ patch, ids }); return Promise.resolve({ error: null }); };

  it("grupo sem data leva SÓ o patch do diálogo (nunca toca data_lancamento); grupo com data leva a data junto", async () => {
    const n = await gravarPlano({
      plano: { grupos: [{ ids: ["a"] }, { ids: ["b", "c"], data_lancamento: "2027-03-04" }], acompanharam: 2, semDataNoDestino: 0 },
      patch: { semana: "2" }, atualizar: ok,
    });
    expect(n).toBe(3);
    expect(chamadas).toEqual([{ patch: { semana: "2" }, ids: ["a"] }, { patch: { semana: "2", data_lancamento: "2027-03-04" }, ids: ["b", "c"] }]);
    expect("data_lancamento" in chamadas[0].patch).toBe(false);
  });
  it("o diálogo sem troca de lançamento grava num UPDATE só, com o patch como veio", async () => {
    await gravarPlano({ plano: { grupos: [{ ids: ["a", "b"] }], acompanharam: 0, semDataNoDestino: 0 }, patch: { estilista_id: "e1" }, atualizar: ok });
    expect(chamadas).toEqual([{ patch: { estilista_id: "e1" }, ids: ["a", "b"] }]);
  });
  it("falha no 1º grupo: o erro CRU (nada foi gravado)", async () => {
    const erroBanco = { code: "42501", message: "x" };
    await expect(gravarPlano({
      plano: { grupos: [{ ids: ["a"] }, { ids: ["b"], data_lancamento: "2027-01-01" }], acompanharam: 1, semDataNoDestino: 0 },
      patch: {}, atualizar: () => Promise.resolve({ error: erroBanco }),
    })).rejects.toBe(erroBanco);
  });
  it("falha DEPOIS de gravar algo: diz quantos já foram (nunca \"N atualizados\")", async () => {
    let vez = 0;
    const falhaNoSegundo = (patch: Record<string, unknown>, ids: string[]) => {
      chamadas.push({ patch, ids });
      return Promise.resolve({ error: ++vez === 2 ? { code: "40001" } : null });
    };
    const e = await gravarPlano({
      plano: { grupos: [{ ids: ["a", "b"] }, { ids: ["c"], data_lancamento: "2027-01-01" }, { ids: ["d"], data_lancamento: "2027-02-02" }], acompanharam: 2, semDataNoDestino: 0 },
      patch: { semana: "2" }, atualizar: falhaNoSegundo,
    }).catch((x) => x);
    expect(e).toBeInstanceOf(GravacaoParcialError);
    expect(e).toMatchObject({ gravados: 2, total: 4, causa: { code: "40001" } });
    expect(chamadas).toHaveLength(2); // parou no que falhou
  });
});

// ───────────────────────────── a leitura das tabelas ─────────────────────────────
function clienteFalso(dados: Record<string, unknown[]>, erro: Record<string, unknown> = {}): { c: ClienteDatas; pedidos: string[] } {
  const pedidos: string[] = [];
  const c: ClienteDatas = {
    from: (t) => ({
      select: (cols) => ({
        in: (col, vals) => {
          pedidos.push(`${t}|${cols}|${col}|${vals.join(",")}`);
          return Promise.resolve({ data: erro[t] ? null : (dados[t] ?? []), error: erro[t] ?? null });
        },
      }),
    }),
  };
  return { c, pedidos };
}

describe("carregarColecoesParaData / lerCardsParaTroca", () => {
  it("monta a coleção com as subcoleções e as linhas de lançamento SÓ dela", async () => {
    const { c, pedidos } = clienteFalso({
      colecoes: [{ id: "c1", tipo: "poder_venda" }, { id: "c2", tipo: "orcamento" }],
      colecao_subcolecoes: [{ id: "s1", colecao_id: "c1", nome: "A", datas_semanas: { "1": "2027-02-18" }, data_lancamento: null }, { id: "s2", colecao_id: "c2", nome: "X", datas_semanas: {}, data_lancamento: null }],
      colecao_semanas: [{ id: "w1", colecao_id: "c2", subcolecao_id: null, semana: "1", data: "2027-04-01" }],
    });
    const mapa = await carregarColecoesParaData(c, ["c1", "c2", "c1", ""]);
    expect(pedidos).toHaveLength(3);
    expect(pedidos.every((p) => p.endsWith("|c1,c2"))).toBe(true); // sem repetir e sem vazio
    expect(dataDoLancamento(mapa.get("c1"), "A", "1")).toBe("2027-02-18");
    expect(dataDoLancamento(mapa.get("c2"), "X", "1")).toBe("2027-04-01");
    expect(mapa.get("c1")?.semanas).toEqual([]);
  });
  it("muitas coleções são lidas em rodadas de 10 (3 consultas por rodada), nunca recusadas por tamanho", async () => {
    const { c, pedidos } = clienteFalso({ colecoes: [] });
    const ids = Array.from({ length: 25 }, (_, i) => `c${i}`);
    await carregarColecoesParaData(c, ids);
    expect(pedidos).toHaveLength(9);
    expect(pedidos.filter((p) => p.startsWith("colecoes|")).map((p) => p.split("|")[3].split(",").length)).toEqual([10, 10, 5]);
  });
  it("sem coleção não consulta nada", async () => {
    const { c, pedidos } = clienteFalso({});
    expect((await carregarColecoesParaData(c, [])).size).toBe(0);
    expect(pedidos).toHaveLength(0);
  });
  it("erro de consulta é LANÇADO (nunca vira coleção sem data); leitura que chega ao teto do PostgREST também", async () => {
    const { c } = clienteFalso({ colecoes: [{ id: "c1", tipo: "poder_venda" }] }, { colecao_semanas: { code: "XX000" } });
    await expect(carregarColecoesParaData(c, ["c1"])).rejects.toMatchObject({ code: "XX000" });
    const cheio = clienteFalso({ colecoes: [], colecao_subcolecoes: Array.from({ length: 1000 }, (_, i) => ({ id: String(i) })) });
    await expect(carregarColecoesParaData(cheio.c, ["c1"])).rejects.toThrow(/limite/);
    await expect(lerCardsParaTroca(clienteFalso({}, { modelos: { code: "XX000" } }).c, ["m1"])).rejects.toMatchObject({ code: "XX000" });
  });
  it("os cards do lote são lidos em pedaços de 100 (a lista de ids vai na URL)", async () => {
    const { c, pedidos } = clienteFalso({ modelos: [{ id: "m" }] });
    const ids = Array.from({ length: 250 }, (_, i) => `id${i}`);
    const lidos = await lerCardsParaTroca(c, ids);
    expect(pedidos).toHaveLength(3);
    expect(pedidos[0].split("|")[3].split(",")).toHaveLength(100);
    expect(pedidos[2].split("|")[3].split(",")).toHaveLength(50);
    expect(lidos).toHaveLength(3);
  });
});

// ───────────────────────────── o Select do Lançamento no Sheet ─────────────────────────────
type D = { semana: string; colecao_id: string | null; subcolecao: string; data_lancamento: string | null; nome?: string };
const LANC = [{ id: "l1", numero: 1, nome: "Verão" }, { id: "l2", numero: 2, nome: "Alto verão" }];
const dadosDaColecao = {
  colecoes: [{ id: "col-pv", tipo: "poder_venda" }, { id: "col-pv2", tipo: "poder_venda" }, { id: "col-orc", tipo: "orcamento" }],
  colecao_subcolecoes: [
    { id: "sub-a", colecao_id: "col-pv", nome: "A", datas_semanas: { "1": "2027-02-18", "2": "2027-03-04" }, data_lancamento: null },
    { id: "sub-b", colecao_id: "col-pv", nome: "B", datas_semanas: { "1": "2027-05-06", "2": "2027-05-20" }, data_lancamento: null },
    { id: "sub-d", colecao_id: "col-pv", nome: "D", datas_semanas: {}, data_lancamento: null },
    // outra coleção, com a MESMA subcoleção "A" e datas próprias
    { id: "sub-a2", colecao_id: "col-pv2", nome: "A", datas_semanas: { "1": "2028-01-10", "2": "2028-01-24" }, data_lancamento: null },
    { id: "sub-x", colecao_id: "col-orc", nome: "X", datas_semanas: {}, data_lancamento: null },
  ],
  colecao_semanas: [
    { id: "w1", colecao_id: "col-orc", subcolecao_id: null, semana: "1", data: "2027-04-01" },
    { id: "w2", colecao_id: "col-orc", subcolecao_id: "sub-x", semana: "2", data: "2027-04-22" },
  ],
};
/** O rascunho vivo + um `setDraftTracked` falso que aplica o updater, como o React faria. */
function cenaSheet(inicial: D, dataTravada = false) {
  const vivo = { current: { ...inicial } as unknown as never } as { current: any };
  let setCalls = 0;
  const setDraftTracked = (upd: any) => { setCalls++; vivo.current = typeof upd === "function" ? upd(vivo.current) : upd; };
  const aoTrocar = criarAoTrocarDestino({ draftLiveRef: vivo, setDraftTracked, dataTravada, lancamentos: LANC });
  /** Como o Select do Lançamento: grava a semana no rascunho e CHAMA o tratador. */
  const trocar = (semana: string) => { vivo.current = { ...vivo.current, semana }; return aoTrocar({ semana }); };
  /** Como o Select da Subcoleção. */
  const trocarSub = (subcolecao: string) => { vivo.current = { ...vivo.current, subcolecao }; return aoTrocar({ subcolecao }); };
  /** Como o Select da Coleção (a subcoleção do card não muda sozinha). */
  const trocarColecao = (colecao_id: string) => { vivo.current = { ...vivo.current, colecao_id }; return aoTrocar({ colecao_id }); };
  return { vivo, trocar, trocarSub, trocarColecao, aoTrocar, setCalls: () => setCalls };
}

describe("Sheet: trocar a Coleção, a Subcoleção ou o Lançamento troca a data planejada do rascunho (o destino inteiro)", () => {
  beforeEach(() => {
    avisos.erro.mockClear(); avisos.warning.mockClear(); avisos.info.mockClear();
    tabelas.dados = dadosDaColecao; tabelas.erro = null; tabelas.leituras = [];
  });

  it("a data nova aparece no formulário (rascunho) e a pessoa é avisada; nada grava aqui", async () => {
    const s = cenaSheet({ semana: "1", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-02-18" });
    await s.trocar("2");
    expect(s.vivo.current).toMatchObject({ semana: "2", data_lancamento: "2027-03-04" });
    expect(avisos.info).toHaveBeenCalledWith(textoDataLancTrocou("2027-03-04", "Alto verão"));
    expect(textoDataLancTrocou("2027-03-04", "Alto verão")).toContain("04/03/2027");
    expect(tabelas.leituras.every((l) => l.includes("col-pv"))).toBe(true);
  });
  it("lançamento novo SEM data: a data que o card tinha continua, com o aviso do Mural", async () => {
    const s = cenaSheet({ semana: "1", colecao_id: "col-pv", subcolecao: "D", data_lancamento: "2027-02-18" });
    await s.trocar("2");
    expect(s.vivo.current).toMatchObject({ semana: "2", data_lancamento: "2027-02-18" });
    expect(s.setCalls()).toBe(0);
    expect(avisos.warning).toHaveBeenCalledWith(textoDataLancSemData("Alto verão", true, "D"));
    expect(textoDataLancSemData("2", false)).toContain("continua vazia");
  });
  it("trocar o Lançamento para 2 e DEPOIS a Subcoleção para B deixa a data de B/2 (não a de A/2)", async () => {
    const s = cenaSheet({ semana: "1", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-02-18" });
    await s.trocar("2");
    expect(s.vivo.current.data_lancamento).toBe("2027-03-04"); // A/2
    await s.trocarSub("B");
    expect(s.vivo.current).toMatchObject({ semana: "2", subcolecao: "B", data_lancamento: "2027-05-20" }); // B/2
    expect(avisos.info).toHaveBeenLastCalledWith(textoDataLancTrocou("2027-05-20", "Alto verão"));
  });
  it("na ordem REAL da tela: o tratador começa ENQUANTO o rascunho vivo ainda é o velho (o React só reflete a troca no próximo render) e o destino vem do que o Select trocou", async () => {
    const s = cenaSheet({ semana: "2", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-03-04" });
    const p = s.aoTrocar({ subcolecao: "B" });                       // o Select chama o tratador logo depois do `setDraftTracked`…
    s.vivo.current = { ...s.vivo.current, subcolecao: "B" };         // …e o rascunho vivo só muda no render seguinte, ANTES de a consulta voltar
    await p;
    expect(s.vivo.current).toMatchObject({ subcolecao: "B", semana: "2", data_lancamento: "2027-05-20" });
    const q = s.aoTrocar({ colecao_id: "col-pv2" });
    s.vivo.current = { ...s.vivo.current, colecao_id: "col-pv2" };
    await q;                                                          // "B" não existe na outra coleção: sem data no destino = a que tinha, com aviso
    expect(s.vivo.current).toMatchObject({ colecao_id: "col-pv2", subcolecao: "B", data_lancamento: "2027-05-20" });
    expect(avisos.warning).toHaveBeenLastCalledWith(textoDataLancSemData("Alto verão", true, "B"));
  });
  it("na ordem inversa (Subcoleção B, depois Lançamento 2) dá a mesma data: B/2", async () => {
    const s = cenaSheet({ semana: "1", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-02-18" });
    await s.trocarSub("B");
    expect(s.vivo.current.data_lancamento).toBe("2027-05-06"); // B/1: o lançamento que o card já tinha
    await s.trocar("2");
    expect(s.vivo.current).toMatchObject({ semana: "2", subcolecao: "B", data_lancamento: "2027-05-20" });
  });
  it("trocar só a Coleção refaz a data pelo lançamento e pela subcoleção que o card já tem (a subcoleção A da outra coleção)", async () => {
    const s = cenaSheet({ semana: "2", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-03-04" });
    await s.trocarColecao("col-pv2");
    expect(s.vivo.current).toMatchObject({ colecao_id: "col-pv2", subcolecao: "A", semana: "2", data_lancamento: "2028-01-24" });
    expect(avisos.info).toHaveBeenCalledWith(textoDataLancTrocou("2028-01-24", "Alto verão"));
    expect(tabelas.leituras.every((l) => l.includes("col-pv2"))).toBe(true); // lê a coleção NOVA (a do destino), não a que o card tinha
  });
  it("trocar a Subcoleção para uma sem data para esse lançamento: a data que o card tinha continua, com o aviso do Mural", async () => {
    const s = cenaSheet({ semana: "2", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-03-04" });
    await s.trocarSub("D");
    expect(s.vivo.current).toMatchObject({ subcolecao: "D", data_lancamento: "2027-03-04" });
    expect(s.setCalls()).toBe(0);
    expect(avisos.warning).toHaveBeenCalledWith(textoDataLancSemData("Alto verão", true, "D"));
  });
  it("trocar SÓ a Coleção com uma subcoleção que a coleção nova não tem: o aviso diz a causa certa (a coleção não tem data para esse lançamento NESSA subcoleção), não culpa só o lançamento", async () => {
    const s = cenaSheet({ semana: "2", colecao_id: "col-pv", subcolecao: "B", data_lancamento: "2027-05-20" });
    await s.trocarColecao("col-pv2");
    expect(s.vivo.current).toMatchObject({ colecao_id: "col-pv2", subcolecao: "B", semana: "2", data_lancamento: "2027-05-20" }); // a data não muda
    expect(s.setCalls()).toBe(0);
    expect(avisos.warning).toHaveBeenCalledTimes(1);
    const texto = String(avisos.warning.mock.calls[0][0]);
    expect(texto).toBe("Esta coleção não tem data cadastrada para o lançamento Alto verão na subcoleção B: a data de lançamento (planejada) continua como estava.");
    expect(texto).not.toMatch(/^O lançamento/);
  });
  it("o aviso sem subcoleção no card fala só do lançamento e, sem data no card, diz que a data continua vazia", () => {
    expect(textoDataLancSemData("Alto verão", false)).toBe("Esta coleção não tem data cadastrada para o lançamento Alto verão: a data de lançamento (planejada) continua vazia.");
    expect(textoDataLancSemData("Alto verão", true, "  ")).toBe("Esta coleção não tem data cadastrada para o lançamento Alto verão: a data de lançamento (planejada) continua como estava.");
    expect(textoDataLancSemData("Alto verão", true, "Vestidos")).toContain("na subcoleção Vestidos");
  });
  it("coleção de Orçamento: a data é a da linha do lançamento na subcoleção (ou a da linha sem subcoleção)", async () => {
    const s = cenaSheet({ semana: "1", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-02-18" });
    await s.trocarColecao("col-orc");
    expect(s.vivo.current).toMatchObject({ colecao_id: "col-orc", subcolecao: "A", data_lancamento: "2027-04-01" }); // "A" não existe lá: vale a linha sem subcoleção
    await s.trocarSub("X");
    expect(s.vivo.current).toMatchObject({ subcolecao: "X", data_lancamento: "2027-04-01" }); // X/1 não tem linha própria: a sem subcoleção
    await s.trocar("2");
    expect(s.vivo.current).toMatchObject({ semana: "2", data_lancamento: "2027-04-22" }); // X/2 tem linha própria
  });
  it("sem lançamento escolhido no card não há data a seguir: trocar a Subcoleção/Coleção nem consulta e a data (inclusive a digitada à mão) fica", async () => {
    const s = cenaSheet({ semana: "", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-12-25" });
    await s.trocarSub("B");
    await s.trocarColecao("col-pv2");
    expect(s.vivo.current.data_lancamento).toBe("2027-12-25");
    expect(tabelas.leituras).toHaveLength(0);
    expect(avisos.warning).not.toHaveBeenCalled();
    expect(avisos.info).not.toHaveBeenCalled();
  });
  it("data travada: trocar Coleção ou Subcoleção também não muda a data nem consulta", async () => {
    const s = cenaSheet({ semana: "2", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-03-04" }, true);
    await s.trocarSub("B");
    await s.trocarColecao("col-pv2");
    expect(s.vivo.current).toMatchObject({ subcolecao: "B", colecao_id: "col-pv2", data_lancamento: "2027-03-04" });
    expect(tabelas.leituras).toHaveLength(0);
  });
  it("a data digitada à mão DEPOIS da troca vale: nada refaz a data sozinho, e uma nova troca de destino a refaz", async () => {
    const s = cenaSheet({ semana: "1", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-02-18" });
    await s.trocar("2");
    s.vivo.current = { ...s.vivo.current, data_lancamento: "2027-12-25" }; // digitada à mão
    expect(s.vivo.current.data_lancamento).toBe("2027-12-25");           // o tratador não roda sozinho: nada a refazer
    await s.trocar("1");                                                  // trocar o lançamento de novo refaz a data
    expect(s.vivo.current.data_lancamento).toBe("2027-02-18");
    s.vivo.current = { ...s.vivo.current, data_lancamento: "2027-12-25" }; // digitada de novo
    await s.trocarSub("B");                                               // trocar a subcoleção também refaz
    expect(s.vivo.current.data_lancamento).toBe("2027-05-06");
  });
  it("data travada (sem a chave do Planejamento): não muda e nem consulta", async () => {
    const s = cenaSheet({ semana: "1", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-02-18" }, true);
    await s.trocar("2");
    expect(s.vivo.current).toMatchObject({ semana: "2", data_lancamento: "2027-02-18" });
    expect(tabelas.leituras).toHaveLength(0);
  });
  it("coleção só em texto (sem cadastro): não há data para seguir, nada é lido nem avisado", async () => {
    const s = cenaSheet({ semana: "1", colecao_id: null, subcolecao: "", data_lancamento: "2027-02-18" });
    await s.trocar("2");
    expect(s.vivo.current.data_lancamento).toBe("2027-02-18");
    expect(tabelas.leituras).toHaveLength(0);
    expect(avisos.warning).not.toHaveBeenCalled();
    expect(avisos.info).not.toHaveBeenCalled();
  });
  it("a data já é a do lançamento novo: nada muda e nada é avisado", async () => {
    const s = cenaSheet({ semana: "1", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-03-04" });
    await s.trocar("2");
    expect(s.setCalls()).toBe(0);
    expect(avisos.info).not.toHaveBeenCalled();
  });
  it("erro ao consultar: a data NÃO muda (nunca decide \"sem data\" com a consulta que falhou) e a pessoa é avisada", async () => {
    tabelas.erro = { code: "XX000", message: "caiu" };
    const s = cenaSheet({ semana: "1", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-02-18" });
    await s.trocar("2");
    expect(s.vivo.current).toMatchObject({ semana: "2", data_lancamento: "2027-02-18" });
    expect(avisos.erro).toHaveBeenCalledWith(TEXTO_DATA_LANC_ERRO);
  });
  it("a pessoa mexeu enquanto a consulta rodava (outro lançamento, outra subcoleção ou a data digitada): o resultado velho é descartado", async () => {
    for (const mexida of [{ semana: "1" }, { subcolecao: "D" }, { data_lancamento: "2027-12-25" }, { colecao_id: "outra" }]) {
      const s = cenaSheet({ semana: "1", colecao_id: "col-pv", subcolecao: "A", data_lancamento: "2027-02-18" });
      s.vivo.current = { ...s.vivo.current, semana: "2" };
      const p = s.aoTrocar({ semana: "2" });                       // a consulta começa…
      s.vivo.current = { ...s.vivo.current, ...mexida };           // …e a pessoa mexe antes de ela voltar
      await p;
      expect(s.setCalls(), JSON.stringify(mexida)).toBe(0);
    }
  });
  it("sem nome cadastrado para o lançamento, o aviso usa o número", async () => {
    const s = cenaSheet({ semana: "1", colecao_id: "col-pv", subcolecao: "D", data_lancamento: null });
    await s.trocar("7");
    expect(avisos.warning).toHaveBeenCalledWith(textoDataLancSemData("7", false, "D"));
  });
});

// ───────────────────────────── portões de fonte ─────────────────────────────
describe("ligação nas telas (fonte)", () => {
  it("os Selects de Coleção, Subcoleção e Lançamento chamam o tratador do destino (cada um com o que trocou); texto livre e outros campos não; o tratador NÃO roda por efeito sobre o rascunho", () => {
    const campos = fonte("src/components/planejamento/planejamento-detail/ColecaoCampos.tsx");
    expect(campos).toContain("onTrocarDestino?: (mudou: MudouNoDestino) => void | Promise<void>;");
    expect(campos).toContain("void onTrocarDestino?.({ colecao_id: v });");
    expect(campos).toContain("onChange={(v) => { setDraftTracked((d) => ({ ...d, subcolecao: v })); void onTrocarDestino?.({ subcolecao: v }); }}");
    expect(campos).toMatch(/onValueChange=\{\(v\) => \{ setDraftTracked\(\(d\) => \(\{ \.\.\.d, semana: v \}\)\); void onTrocarDestino\?\.\(\{ semana: v \}\); \}\}/);
    expect(campos.split("onTrocarDestino?.(").length - 1).toBe(3); // só os 3 Selects: Coleção/Subcoleção em texto livre (sem OTB; um clique por letra), Linha, Mês e Ano não mexem na data
    expect(campos).toContain('<FieldText label="Subcoleção" value={draft.subcolecao ?? ""} onChange={(v) => setDraftTracked((d) => ({ ...d, subcolecao: v }))}');
    const tratador = fonte("src/components/planejamento/planejamento-detail/dataAoTrocarDestino.ts");
    expect(tratador).not.toMatch(/useEffect|useLayoutEffect/);
    expect(tratador).toContain("if (o.dataTravada) return;");
    const sheet = fonte("src/components/planejamento/PlanejamentoDetail.tsx");
    expect(sheet).toContain("criarAoTrocarDestino({ draftLiveRef, setDraftTracked, dataTravada: perm.planBloqueado, lancamentos })");
    expect(sheet).toContain("onTrocarDestino={aoTrocarDestino}");
  });
  it("o Definir em massa segue a data quando o diálogo troca Coleção, Subcoleção e/ou Lançamento e SEM \"Aplicar data de lançamento (planejada)\"; lê antes de gravar", () => {
    const b = fonte("src/components/planejamento/BulkEditDialog.tsx");
    expect(b).toContain("const trocaDestino = semana !== NONE || (otbOn && (colecaoId !== NONE || subcolecao !== NONE));");
    expect(b).toContain("const dataAcompanha = otbOn && trocaDestino && !aplicarData;"); // o MESMO valor liga o aviso da tela e a gravação por data
    expect(b).toContain("if (dataAcompanha) {");
    // Deploy E, Task 10 parte I: os cards são lidos UMA vez (`lerLinhasMassa`, a data e a prévia dos obrigatórios usam a mesma leitura) ANTES da gravação, e a gravação é UMA chamada
    // `editar_cards_em_massa` com um grupo por data (tudo ou nada): saíram o UPDATE por grupo, o `gravarPlano` e a "gravação parcial" (as funções seguem no helper, sem uso no diálogo)
    expect(b.indexOf("await lerLinhasMassa(cliente, ids)")).toBeLessThan(b.indexOf('supabase.rpc("editar_cards_em_massa" as any'));
    expect(b).toContain("planejarDatasEmMassa({");
    expect(b).toContain("gruposParaServidor(plano, patch)");
    expect(b).not.toContain('supabase.from("modelos").update(patch');
    expect(b).not.toMatch(/gravarPlano|GravacaoParcialError/);
    // o `onError` de sempre: o texto próprio do Editar em massa (40P01/57014) e, senão, `mensagemErro`
    expect(b).toContain('toast.error(textoErroEditarEmMassa(e) ?? mensagemErro(e, "Erro ao atualizar cards"));');
    expect(b).toContain("dataAcompanha");
  });
  it("o helper é puro: não importa a legenda do Mural (`organizar.ts`: é ELA que importa o helper), só os tipos do Mural, nem o cliente do Supabase", () => {
    const h = fonte("src/lib/data-do-lancamento.ts");
    expect(h).not.toMatch(/from "@\/lib\/mural\/organizar"/);
    expect([...h.matchAll(/^import .* from "@\/lib\/mural\/[^"]+";$/gm)].map((m) => m[0])).toEqual(['import type { MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";']);
    expect(h).not.toMatch(/from "@\/integrations\/supabase\/client"/);
    // a legenda do bloco do Mural usa a MESMA conta (rodada 2): nenhuma regra própria de data em `organizar.ts`
    const l = fonte("src/lib/mural/organizar.ts");
    expect(l).toContain('import { colecaoDoMural, dataDoLancamentoPorId } from "@/lib/data-do-lancamento";');
    expect(l).not.toMatch(/proprio\(sub\.datas|sub\.dataPadrao|proprio\(colecao\.datasSoltas/);
  });
});
