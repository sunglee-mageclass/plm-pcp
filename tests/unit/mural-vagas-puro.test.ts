// Mural — Task 10: a parte PURA das vagas (`@/lib/mural/vagas`): quem pode excluir, o lugar da vaga em texto e dados (para o diálogo e para o destino da Repetição),
// os cards que servem de "Card base" da Repetição (só internos; o mesmo Tecido 1 da vaga primeiro) e a vaga do plano que já vem marcada.
import { describe, it, expect } from "vitest";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { basesDaRepeticao, filtrarBases, lugarDaVaga, podeExcluirVaga, vagaDoPlanoPadrao } from "@/lib/mural/vagas";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao, MuralVaga } from "@/lib/mural/tipos";

const col = (id: string, nome: string, tipo: MuralColecao["tipo"] = "poder_venda"): MuralColecao => ({ chave: `id:${id}`, id, nome, tipo, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null });
const sub = (id: string, colecaoId: string, nome: string, datas: Record<string, string> = {}, dataPadrao: string | null = null): MuralSubcolecao =>
  ({ id, colecaoId, nome, ordem: 1, semanas: Object.keys(datas), datas, dataPadrao });
const vaga = (o: Partial<MuralVaga> = {}): MuralVaga => ({
  id: "v1", colecaoId: "c1", subcolecaoId: "s1", semana: "2", grupo: "novidade", artigoId: "art-1", nomeProvisorio: null, criadoPor: "u1", criadoPorNome: "Ana", ...o,
});
const card = (o: Partial<MuralCard> = {}): MuralCard => ({
  id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: "art-1",
  reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: null, dataLancamentoReal: null,
  dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: {}, fotosReferencia: [], ...o,
});
const entrada = (o: Partial<EntradaMural> = {}): Pick<EntradaMural, "colecoes" | "subcolecoes" | "lancamentos" | "artigos"> => ({
  colecoes: [col("c1", "FALL 27")], subcolecoes: [sub("s1", "c1", "Fall 1", { "1": "2027-01-10", "2": "2027-02-18" })],
  lancamentos: [...LANCAMENTOS_PADRAO.slice(0, 2).map((l, i) => ({ ...l, nome: i === 1 ? "Verão" : l.nome }))], artigos: { "art-1": "Algodão" }, ...o,
});

describe("podeExcluirVaga", () => {
  it("só quem criou a vaga ou o administrador (da loja ou super admin)", () => {
    expect(podeExcluirVaga(vaga({ criadoPor: "u1" }), "u1", false)).toBe(true);
    expect(podeExcluirVaga(vaga({ criadoPor: "u1" }), "u2", false)).toBe(false);
    expect(podeExcluirVaga(vaga({ criadoPor: "u1" }), "u2", true)).toBe(true);
  });
  it("sem usuário (ou vaga sem autor) ninguém comum exclui; o admin sempre", () => {
    expect(podeExcluirVaga(vaga({ criadoPor: "u1" }), null, false)).toBe(false);
    expect(podeExcluirVaga(vaga({ criadoPor: null }), "u1", false)).toBe(false);
    expect(podeExcluirVaga(vaga({ criadoPor: null }), null, true)).toBe(true);
  });
});

describe("lugarDaVaga", () => {
  it("coleção, subcoleção, lançamento (nome e data), grupo e tecido, do jeito que o diálogo escreve", () => {
    const l = lugarDaVaga(vaga(), entrada());
    expect(l).toMatchObject({ colecaoNome: "FALL 27", subcolecaoNome: "Fall 1", lancamentoTitulo: "Lançamento Verão", data: "2027-02-18", grupoNome: "Novidade", tecidoNome: "Algodão" });
    expect(l.sub?.id).toBe("s1");
    expect(l.colecao?.id).toBe("c1");
  });
  it("repetição = 'Repetição'; sem lançamento = 'Sem lançamento' e sem data; sem subcoleção = 'Sem subcoleção'", () => {
    const l = lugarDaVaga(vaga({ grupo: "repeticao", semana: null, subcolecaoId: null }), entrada());
    expect(l).toMatchObject({ grupoNome: "Repetição", lancamentoTitulo: "Sem lançamento", data: null, subcolecaoNome: "Sem subcoleção", sub: null });
  });
  it("tecido que não veio nos nomes = 'Tecido sem nome'; subcoleção ou coleção que não está na entrada não quebram", () => {
    const l = lugarDaVaga(vaga({ artigoId: "art-x", subcolecaoId: "s-sumiu", colecaoId: "c-sumiu" }), entrada());
    expect(l).toMatchObject({ tecidoNome: "Tecido sem nome", subcolecaoNome: "Sem subcoleção", colecaoNome: "", sub: null, colecao: null, data: null });
  });
  it("coleção de ORÇAMENTO sem subcoleção: a data é a do lançamento solto da coleção", () => {
    const orc: MuralColecao = { ...col("c1", "ORC", "orcamento"), datasSoltas: { "2": "2027-03-05" }, semanasSoltas: ["2"] };
    expect(lugarDaVaga(vaga({ subcolecaoId: null }), entrada({ colecoes: [orc] })).data).toBe("2027-03-05");
  });
});

describe("basesDaRepeticao (Card base)", () => {
  const cards = [
    card({ id: "a", nome: "Zeta", ref: "300", artigoTecido1: "art-1" }),
    card({ id: "b", nome: "Alfa", ref: "100", artigoTecido1: "art-2" }),
    card({ id: "c", nome: "Beta", ref: "20", artigoTecido1: "art-1" }),
    card({ id: "d", nome: "Revenda", origem: "revenda", artigoTecido1: "art-1" }),
    card({ id: "e", nome: "Importada", origem: "importado", artigoTecido1: "art-1" }),
    card({ id: "f", nome: "Reprovada", reprovado: true, artigoTecido1: "art-1" }),
    card({ id: "g", nome: "Sem tecido", ref: null, artigoTecido1: null }),
    card({ id: "h", nome: "Sem ref", ref: null, artigoTecido1: "art-1" }),
  ];
  it("só INTERNOS e não reprovados; o mesmo Tecido 1 da vaga primeiro, o resto depois; cada grupo por REF (ordem natural), sem REF por último, depois nome", () => {
    const r = basesDaRepeticao(cards, vaga());
    expect(r.mesmoTecido.map((c) => c.id)).toEqual(["c", "a", "h"]);   // 20 < 300; sem REF por último
    expect(r.outros.map((c) => c.id)).toEqual(["b", "g"]);
  });
  it("vaga sem tecido: tudo vai para 'outros'", () => {
    const r = basesDaRepeticao(cards, vaga({ artigoId: null }));
    expect(r.mesmoTecido).toEqual([]);
    expect(r.outros.map((c) => c.id)).toEqual(["c", "b", "a", "h", "g"]);
  });
  it("não altera a lista recebida", () => {
    const copia = cards.map((c) => c.id);
    basesDaRepeticao(cards, vaga());
    expect(cards.map((c) => c.id)).toEqual(copia);
  });
});

describe("filtrarBases", () => {
  const lista = [card({ id: "a", nome: "Vestido Açaí", ref: "AB-12" }), card({ id: "b", nome: "Blusa", ref: "7", subcolecao: "Cápsula" })];
  it("busca por nome, REF ou subcoleção, sem diferenciar maiúscula nem acento; vazio devolve tudo", () => {
    expect(filtrarBases(lista, "acai").map((c) => c.id)).toEqual(["a"]);
    expect(filtrarBases(lista, "ab-12").map((c) => c.id)).toEqual(["a"]);
    expect(filtrarBases(lista, "CAPSULA").map((c) => c.id)).toEqual(["b"]);
    expect(filtrarBases(lista, "  ").map((c) => c.id)).toEqual(["a", "b"]);
    expect(filtrarBases(lista, "xyz")).toEqual([]);
  });
});

describe("vagaDoPlanoPadrao", () => {
  const p = (slot_id: string) => ({ slot_id, nome: slot_id, subcolecao_id: null, subcolecao_nome: null, posicao: 1 });
  it("UMA vaga do plano = já marcada; nenhuma ou várias = 'criar sem usar vaga do plano' (null)", () => {
    expect(vagaDoPlanoPadrao([p("s1")])).toBe("s1");
    expect(vagaDoPlanoPadrao([])).toBeNull();
    expect(vagaDoPlanoPadrao([p("s1"), p("s2")])).toBeNull();
  });
});
