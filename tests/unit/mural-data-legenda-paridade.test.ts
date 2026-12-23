// Mural × aprovação da troca (revisão final, rodada 2, Ruling 4): a data que a LEGENDA do bloco mostra ("Lançamento 2 · 04/03") é a MESMA que a aprovação grava no card
// (`_mural_data_lancamento`, 940000). Antes a legenda divergia em dois casos: ORÇAMENTO com subcoleção (caía na data padrão da subcoleção, que o SQL nunca usa, em vez da
// linha SEM subcoleção) e PODER DE VENDA sem subcoleção (mostrava a data solta da coleção, que o SQL não olha). Aqui, as MESMAS linhas do banco passam por dois caminhos:
//   (esperado) a regra do helper (`dataDoLancamentoPorId`, provada igual ao SQL em `tests/integration/data-do-lancamento-paridade.test.ts`) direto nas linhas cruas;
//   (legenda)  `montarEntradaMural` → `organizarMural` → `bloco.data`, e a função `dataDoLancamento` que a vaga usa (`lugarDaVaga`).
// A prova contra o SQL de verdade (a legenda × a função do banco) está no mesmo arquivo de integração.
import { describe, expect, it } from "vitest";
import { montarEntradaMural, type BrutoMural, type LinhaSubcolecaoMural } from "@/lib/mural/consulta";
import { dataDoLancamento, organizarMural } from "@/lib/mural/organizar";
import { dataDoLancamentoPorId, type ColecaoParaData, type SemanaParaData } from "@/lib/data-do-lancamento";
import type { EntradaMural, MuralCard } from "@/lib/mural/tipos";

const PV = "c-pv";
const ORC = "c-orc";
const OUTRA = "c-outra";

// ── as linhas CRUAS do banco (o que `buscarMural` devolve) ───────────────────────────────────────────────────────────────────────────────────────
const colecoes = [
  { id: PV, nome: "PV 27", tipo: "poder_venda" },
  { id: ORC, nome: "ORC 27", tipo: "orcamento" },
  { id: OUTRA, nome: "OUTRA 27", tipo: null }, // coleção sem tipo conhecido: o SQL não dá data a ela
];
const sub = (id: string, colecao_id: string, datas_semanas: Record<string, unknown>, data_lancamento: string | null, colecao_semanas: LinhaSubcolecaoMural["colecao_semanas"] = null): LinhaSubcolecaoMural =>
  ({ id, colecao_id, nome: id.replace("s-", "").toUpperCase(), ordem: 0, semanas: [1, 2, 3, 4, 5], datas_semanas, data_lancamento, colecao_semanas });
const subcolecoes: LinhaSubcolecaoMural[] = [
  sub("s-a", PV, { "1": "2027-02-18", "2": "2027-03-04", "3": "  2027-03-18 ", "4": "abc", "5": "" }, "2027-02-01"),
  sub("s-b", PV, {}, "2027-05-05"),
  sub("s-c", PV, { "1": "2027-02-31" }, "2027-06-06"),
  sub("s-d", PV, {}, null),
  // Orçamento: o SQL nunca olha `datas_semanas` nem `data_lancamento` da subcoleção (as "2099-…" abaixo são de propósito: não podem aparecer)
  sub("s-x", ORC, { "1": "2099-01-01", "3": "2099-03-03" }, "2027-09-09", [{ semana: "1", data: "2027-04-15" }, { semana: "2", data: null }]),
  sub("s-y", ORC, {}, null, [{ semana: "3", data: "2027-06-10" }]),
  sub("s-f", OUTRA, { "1": "2027-11-11" }, "2027-11-01"),
];
const soltas = [
  { colecao_id: ORC, semana: "1", data: "2027-04-01" },
  { colecao_id: ORC, semana: "2", data: "2027-05-01" },
  { colecao_id: ORC, semana: "3", data: null },
  { colecao_id: PV, semana: "1", data: "2027-07-07" }, // linha solta numa coleção de Poder de Venda: o SQL não olha
];

/** O esperado: a regra do helper direto nas linhas cruas (sem passar pela estrutura do Mural). */
function regraCrua(colecaoId: string): ColecaoParaData {
  const c = colecoes.find((x) => x.id === colecaoId)!;
  const subs = subcolecoes.filter((s) => s.colecao_id === colecaoId);
  const semanas: SemanaParaData[] = [
    ...soltas.filter((w) => w.colecao_id === colecaoId).map((w, i) => ({ id: `solta-${i}`, subcolecao_id: null, semana: w.semana, data: w.data })),
    ...subs.flatMap((s) => (s.colecao_semanas ?? []).map((w, i) => ({ id: `${s.id}-${i}`, subcolecao_id: s.id, semana: String(w.semana), data: w.data }))),
  ];
  return { id: c.id, tipo: c.tipo, subcolecoes: subs.map((s) => ({ id: s.id, nome: s.nome, datas_semanas: s.datas_semanas, data_lancamento: s.data_lancamento })), semanas };
}

const bruto = (): BrutoMural => ({
  colecoes, textos: [], subcolecoes, semanasSoltas: soltas, modelos: [], artigos: [], lancamentos: [], pedidos: [], resultados: [], vagas: [], adesivos: [], referencias: [], arranjos: [], aparencias: [],
}) as unknown as BrutoMural;

const card = (colecaoId: string, subNome: string | null, semana: string): MuralCard => ({
  id: `card-${colecaoId}-${subNome ?? "sem"}-${semana}`, nome: "Peça", ref: null, origem: "interno", versao: 1, colecaoChave: `id:${colecaoId}`, subcolecao: subNome, semana, artigoTecido1: null,
  reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: null, dataLancamentoReal: null, dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null,
  statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: {}, fotosReferencia: [],
});

const SEMANAS = ["1", "2", "3", "4", "5", "9"];
const entrada: EntradaMural = montarEntradaMural(bruto(), false);
const subMural = (id: string) => entrada.subcolecoes.find((s) => s.id === id)!;
const colMural = (id: string) => entrada.colecoes.find((c) => c.id === id)!;

const NAO_CADASTRADA = "Nome que não está cadastrado";

/** A legenda de VERDADE: põe uma peça no lugar (coleção, subcoleção, lançamento) e lê `bloco.data` do quadro montado. `NAO_CADASTRADA` = a peça guarda um nome de subcoleção que a coleção não tem. */
function legendaDoBloco(colecaoId: string, subId: string | typeof NAO_CADASTRADA | null, semana: string): string | null {
  const nomeSub = subId === NAO_CADASTRADA ? NAO_CADASTRADA : subId ? subMural(subId).nome : null;
  const faixas = organizarMural({ ...entrada, cards: [card(colecaoId, nomeSub, semana)] });
  const achar = (p: { subcolecaoId: string | null; tipo: string }) => (subId === NAO_CADASTRADA ? p.tipo === "nao_cadastrada" : subId ? p.subcolecaoId === subId : p.tipo === "sem_subcolecao");
  const painel = faixas.find((f) => f.colecaoId === colecaoId)!.paineis.find(achar)!;
  return painel.blocos.find((b) => b.semana === semana)!.data;
}

describe("legenda do bloco do Mural × regra da aprovação (a mesma conta)", () => {
  it("toda combinação coleção × subcoleção (ou sem subcoleção) × lançamento: a legenda do quadro e `dataDoLancamento` dão o que a regra dá nas linhas cruas", () => {
    let comparados = 0;
    let comData = 0;
    for (const c of colecoes) {
      const crua = regraCrua(c.id);
      for (const subId of [...subcolecoes.filter((s) => s.colecao_id === c.id).map((s) => s.id), null, NAO_CADASTRADA]) {
        for (const semana of SEMANAS) {
          // nome que a coleção não tem = destino sem id de subcoleção: a regra dá o mesmo que a `sem subcoleção` (o card guarda o NOME; o helper do Sheet resolve por ele)
          const esperado = dataDoLancamentoPorId(crua, subId === NAO_CADASTRADA ? null : subId, semana);
          const onde = `${c.nome} / ${subId ?? "sem subcoleção"} / ${semana}`;
          expect(legendaDoBloco(c.id, subId, semana), `bloco: ${onde}`).toBe(esperado);
          if (subId !== NAO_CADASTRADA) expect(dataDoLancamento(subId ? subMural(subId) : null, semana, colMural(c.id)), `função: ${onde}`).toBe(esperado);
          comparados++;
          if (esperado) comData++;
        }
      }
    }
    expect(comparados).toBe((subcolecoes.length + 2 * colecoes.length) * SEMANAS.length); // cada subcoleção + o "sem subcoleção" e o "nome não cadastrado" de cada coleção
    expect(comData).toBeGreaterThan(12); // a matriz não é só "sem data"
  });

  it("ORÇAMENTO com subcoleção: sem linha própria vale a linha SEM subcoleção — nunca a data padrão da subcoleção nem `datas_semanas`", () => {
    expect(legendaDoBloco(ORC, "s-x", "2")).toBe("2027-05-01");              // a linha própria do lançamento 2 não tem data: vale a sem subcoleção (e NÃO 2027-09-09, a data da subcoleção)
    expect(legendaDoBloco(ORC, "s-x", "1")).toBe("2027-04-15");              // a linha própria ganha da sem subcoleção (04/01) e da `datas_semanas` (2099)
    expect(legendaDoBloco(ORC, "s-y", "1")).toBe("2027-04-01");              // sem linha própria: a sem subcoleção
    expect(legendaDoBloco(ORC, "s-y", "3")).toBe("2027-06-10");
    expect(legendaDoBloco(ORC, "s-x", "3")).toBeNull();                      // a sem subcoleção está sem data; a subcoleção tem data padrão e `datas_semanas` (2099-03-03): nada disso conta
    expect(legendaDoBloco(ORC, null, "1")).toBe("2027-04-01");
  });

  it("PODER DE VENDA sem subcoleção: sem data (a linha solta da coleção não conta); com subcoleção, a data do lançamento ou a da subcoleção", () => {
    expect(legendaDoBloco(PV, null, "1")).toBeNull();                        // há uma linha solta 2027-07-07 na coleção, e o SQL a ignora
    expect(legendaDoBloco(PV, "s-a", "1")).toBe("2027-02-18");
    expect(legendaDoBloco(PV, "s-a", "2")).toBe("2027-03-04");
    expect(legendaDoBloco(PV, "s-a", "3")).toBe("2027-03-18");               // aparada
    expect(legendaDoBloco(PV, "s-a", "4")).toBe("2027-02-01");               // data ilegível ("abc"): a da subcoleção
    expect(legendaDoBloco(PV, "s-a", "5")).toBe("2027-02-01");               // vazia: a da subcoleção
    expect(legendaDoBloco(PV, "s-c", "1")).toBe("2027-06-06");               // dia que não existe (31/02): a da subcoleção
    expect(legendaDoBloco(PV, "s-d", "1")).toBeNull();                       // nenhuma das duas
  });

  it("subcoleção só em texto (nome que a coleção não tem): Orçamento mostra a linha sem subcoleção; Poder de Venda, sem data", () => {
    expect(legendaDoBloco(ORC, NAO_CADASTRADA, "1")).toBe("2027-04-01");
    expect(legendaDoBloco(ORC, NAO_CADASTRADA, "2")).toBe("2027-05-01");
    expect(legendaDoBloco(ORC, NAO_CADASTRADA, "3")).toBeNull();
    expect(legendaDoBloco(PV, NAO_CADASTRADA, "1")).toBeNull();
  });

  it("coleção sem tipo conhecido (ou que a entrada não conhece) não tem data; sem lançamento também não", () => {
    expect(legendaDoBloco(OUTRA, "s-f", "1")).toBeNull();
    expect(dataDoLancamento(subMural("s-a"), "1", null)).toBeNull();
    expect(dataDoLancamento(subMural("s-a"), "1", undefined)).toBeNull();
    expect(dataDoLancamento(subMural("s-a"), null, colMural(PV))).toBeNull();
    expect(dataDoLancamento(subMural("s-a"), "  ", colMural(PV))).toBeNull();
  });

  it("a leitura do Orçamento não leva `datas_semanas` para a legenda (só `colecao_semanas`); a do Poder de Venda leva", () => {
    expect(subMural("s-x").datas).toEqual({ "1": "2027-04-15" }); // sem a "2099-01-01" e a "2099-03-03" do `datas_semanas`
    expect(subMural("s-a").datas).toMatchObject({ "1": "2027-02-18", "2": "2027-03-04" });
  });
});
