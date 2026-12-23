// Mural em Estilo & Engenharia — função PURA que organiza cards + estrutura da coleção em faixas › painéis › blocos › grupos › filas.
// Desenho: docs/superpowers/specs/2026-12-21-mural-estilo-engenharia-design.md § 5.2 (hierarquia, "Casos sem dado", "Quais cards entram").
import { describe, it, expect } from "vitest";
import { chavePainel, dataDoLancamento, mesDoPainel, organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, FaixaMural, MuralCard, MuralColecao, MuralSubcolecao, MuralVaga, PainelMural } from "@/lib/mural/tipos";

const COL = "id:col-1";
const ARTIGOS = { "art-alg": "Algodão", "art-vis": "Viscose", "art-lin": "Linho" };

function card(o: Partial<MuralCard> & { id: string }): MuralCard {
  return {
    nome: `Peça ${o.id}`, ref: null, origem: "interno", versao: 1,
    colecaoChave: COL, subcolecao: "A", semana: "1", artigoTecido1: "art-alg",
    reprovado: false, lacrado: false, lacradoEm: null, lancado: false,
    dataLancamento: null, dataLancamentoReal: null,
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null,
    statusDesenvolvimento: null, statusEtapaPl: null,
    fontesFoto: {}, fotosReferencia: [],
    ...o,
  };
}
function sub(o: Partial<MuralSubcolecao> & { id: string }): MuralSubcolecao {
  return { colecaoId: "col-1", nome: o.id, ordem: 1, semanas: ["1"], datas: {}, dataPadrao: null, ...o };
}
function colecao(o: Partial<MuralColecao> = {}): MuralColecao {
  return { chave: COL, id: "col-1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null, ...o };
}
function vaga(o: Partial<MuralVaga> & { id: string }): MuralVaga {
  return {
    colecaoId: "col-1", subcolecaoId: null, semana: "1", grupo: "novidade", artigoId: "art-alg",
    nomeProvisorio: null, criadoPor: null, criadoPorNome: null, ...o,
  };
}
function entrada(o: Partial<EntradaMural> = {}): EntradaMural {
  return {
    colecoes: [colecao()], subcolecoes: [], cards: [], vagas: [],
    artigos: ARTIGOS, lancamentos: [], mostrarReprovados: false, ...o,
  };
}

const todosOsCards = (f: FaixaMural[]): MuralCard[] =>
  f.flatMap((x) => x.paineis.flatMap((p) => p.blocos.flatMap((b) => [...b.novidades.filas, ...b.repeticoes.filas].flatMap((fi) => fi.cards))));
const todasAsVagas = (f: FaixaMural[]): MuralVaga[] =>
  f.flatMap((x) => x.paineis.flatMap((p) => p.blocos.flatMap((b) => [...b.novidades.filas, ...b.repeticoes.filas].flatMap((fi) => fi.vagas))));
const painel = (f: FaixaMural[], nome: string): PainelMural => {
  const p = f[0].paineis.find((x) => x.nome === nome);
  if (!p) throw new Error(`painel ${nome} não encontrado: ${f[0].paineis.map((x) => x.nome).join(", ")}`);
  return p;
};

function congelar<T>(v: T): T {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v as object)) congelar((v as Record<string, unknown>)[k]);
  }
  return v;
}

describe("organizarMural", () => {
  it("hierarquia: faixa › painel na ordem de `ordem` › bloco por lançamento › grupos › fila por tecido em ordem alfabética", () => {
    const f = organizarMural(entrada({
      subcolecoes: [
        sub({ id: "sub-a", nome: "A", ordem: 2, semanas: ["1", "2"], datas: { "1": "2027-02-18" } }),
        sub({ id: "sub-b", nome: "B", ordem: 1, semanas: ["1", "2"] }),
      ],
      cards: [
        card({ id: "v1-vis", subcolecao: "A", versao: 1, artigoTecido1: "art-vis" }),
        card({ id: "v1-alg", subcolecao: "A", versao: 1, artigoTecido1: "art-alg" }),
        card({ id: "v2-alg", subcolecao: "A", versao: 2, artigoTecido1: "art-alg" }),
      ],
    }));
    expect(f).toHaveLength(1);
    expect(f[0].nome).toBe("FALL 27");
    expect(f[0].colecaoId).toBe("col-1");
    expect(f[0].paineis.map((p) => p.nome)).toEqual(["B", "A"]);
    const a = painel(f, "A");
    expect(a.tipo).toBe("cadastrada");
    expect(a.subcolecaoId).toBe("sub-a");
    expect(a.blocos.map((b) => b.titulo)).toEqual(["Lançamento 1", "Lançamento 2"]);
    expect(a.blocos[0].data).toBe("2027-02-18");
    expect(a.blocos[0].novidades.filas.map((x) => x.nome)).toEqual(["Algodão", "Viscose"]);
    expect(a.blocos[0].novidades.filas.map((x) => x.cards.map((c) => c.id))).toEqual([["v1-alg"], ["v1-vis"]]);
    expect(a.blocos[0].repeticoes.filas.map((x) => x.nome)).toEqual(["Algodão"]);
    expect(a.blocos[0].repeticoes.filas[0].cards.map((c) => c.id)).toEqual(["v2-alg"]);
    expect(a.blocos[1].novidades.filas).toEqual([]);
  });

  it("subcoleção vazia e lançamento sem peça aparecem", () => {
    const f = organizarMural(entrada({ subcolecoes: [sub({ id: "sub-a", nome: "A", semanas: ["1", "2"] })] }));
    expect(f[0].paineis).toHaveLength(1);
    expect(f[0].paineis[0].blocos).toHaveLength(2);
    for (const b of f[0].paineis[0].blocos) {
      expect(b.tipo).toBe("normal");
      expect(b.novidades.filas).toEqual([]);
      expect(b.repeticoes.filas).toEqual([]);
    }
  });

  it("usa o nome configurável do lançamento", () => {
    const f = organizarMural(entrada({
      subcolecoes: [sub({ id: "sub-a", nome: "A", semanas: ["1", "2"] })],
      lancamentos: [{ id: "x", numero: 1, nome: "Drop A" }],
    }));
    // o número 2 não está na lista: aparece pelo próprio número
    expect(f[0].paineis[0].blocos.map((b) => b.titulo)).toEqual(["Lançamento Drop A", "Lançamento 2"]);
  });

  it("versão vazia ou 1 = novidade; 2 ou mais = repetição", () => {
    const f = organizarMural(entrada({
      subcolecoes: [sub({ id: "sub-a", nome: "A" })],
      cards: [
        card({ id: "v0", versao: 0 }), card({ id: "v1", versao: 1 }),
        card({ id: "v2", versao: 2 }), card({ id: "v5", versao: 5 }),
        card({ id: "vnan", versao: Number.NaN }),
      ],
    }));
    const b = f[0].paineis[0].blocos[0];
    expect(b.novidades.filas[0].cards.map((c) => c.id).sort()).toEqual(["v0", "v1", "vnan"]);
    expect(b.repeticoes.filas[0].cards.map((c) => c.id).sort()).toEqual(["v2", "v5"]);
  });

  it("comprados: filas Acabado e Importado depois das de tecido", () => {
    const f = organizarMural(entrada({
      subcolecoes: [sub({ id: "sub-a", nome: "A" })],
      cards: [
        card({ id: "imp", origem: "importado", artigoTecido1: null }),
        // comprado nunca tem Tecido 1, mas se tiver o dado, a origem manda
        card({ id: "pa", origem: "revenda", artigoTecido1: "art-lin" }),
        card({ id: "vis", artigoTecido1: "art-vis" }),
        card({ id: "alg", artigoTecido1: "art-alg" }),
      ],
    }));
    const filas = f[0].paineis[0].blocos[0].novidades.filas;
    expect(filas.map((x) => x.tipo)).toEqual(["tecido", "tecido", "acabado", "importado"]);
    expect(filas.map((x) => x.nome)).toEqual(["Algodão", "Viscose", "Acabado", "Importado"]);
    expect(filas[2].cards.map((c) => c.id)).toEqual(["pa"]);
    expect(filas[2].artigoId).toBeNull();
  });

  it("interno sem Tecido 1 vai para a fila Sem tecido, no fim", () => {
    const f = organizarMural(entrada({
      subcolecoes: [sub({ id: "sub-a", nome: "A" })],
      cards: [
        card({ id: "sem", artigoTecido1: null }),
        card({ id: "pa", origem: "revenda", artigoTecido1: null }),
        card({ id: "alg", artigoTecido1: "art-alg" }),
      ],
    }));
    const filas = f[0].paineis[0].blocos[0].novidades.filas;
    expect(filas.map((x) => x.tipo)).toEqual(["tecido", "acabado", "sem_tecido"]);
    expect(filas[2].nome).toBe("Sem tecido");
    expect(filas[2].cards.map((c) => c.id)).toEqual(["sem"]);
  });

  it("card sem subcoleção → painel Sem subcoleção no fim da faixa", () => {
    const f = organizarMural(entrada({
      subcolecoes: [sub({ id: "sub-a", nome: "A" })],
      cards: [card({ id: "sem", subcolecao: null }), card({ id: "vazio", subcolecao: "   " }), card({ id: "ok", subcolecao: "A" })],
    }));
    expect(f[0].paineis.map((p) => p.tipo)).toEqual(["cadastrada", "sem_subcolecao"]);
    const s = f[0].paineis[1];
    expect(s.nome).toBe("Sem subcoleção");
    expect(s.subcolecaoId).toBeNull();
    expect(s.chave).toBe("faixa:id:col-1");
    expect(s.blocos[0].novidades.filas[0].cards.map((c) => c.id).sort()).toEqual(["sem", "vazio"]);
  });

  it("subcoleção que não existe mais → painel nao_cadastrada com o nome do card", () => {
    const f = organizarMural(entrada({
      subcolecoes: [sub({ id: "sub-a", nome: "A" })],
      cards: [
        card({ id: "orf1", subcolecao: "Fantasma" }), card({ id: "orf2", subcolecao: " Fantasma " }),
        card({ id: "sem", subcolecao: null }),
      ],
    }));
    // cadastradas, depois não cadastradas, depois "Sem subcoleção"
    expect(f[0].paineis.map((p) => p.tipo)).toEqual(["cadastrada", "nao_cadastrada", "sem_subcolecao"]);
    const n = f[0].paineis[1];
    expect(n.nome).toBe("Fantasma");
    expect(n.subcolecaoId).toBeNull();
    expect(n.chave).toBe("solta:id:col-1:Fantasma");
    expect(n.mes).toBeNull();
    expect(n.blocos[0].tipo).toBe("normal"); // sem lista de lançamentos para estar "fora" dela
    expect(n.blocos[0].data).toBeNull();
    expect(n.blocos[0].novidades.filas[0].cards.map((c) => c.id).sort()).toEqual(["orf1", "orf2"]);
  });

  it("subcoleção de mesmo nome em OUTRA coleção não casa", () => {
    const f = organizarMural(entrada({
      colecoes: [colecao(), colecao({ chave: "id:col-2", id: "col-2", nome: "WINTER 27" })],
      subcolecoes: [sub({ id: "sub-w", colecaoId: "col-2", nome: "A" })],
      cards: [card({ id: "c1", subcolecao: "A" })],
    }));
    expect(f[0].paineis.map((p) => [p.tipo, p.nome])).toEqual([["nao_cadastrada", "A"]]);
    expect(f[1].paineis.map((p) => [p.tipo, p.nome, p.blocos[0].novidades.filas.length])).toEqual([["cadastrada", "A", 0]]);
  });

  it("sem lançamento → bloco sem_lancamento no fim; lançamento fora de semanas[] → bloco fora_da_lista", () => {
    const f = organizarMural(entrada({
      subcolecoes: [sub({ id: "sub-a", nome: "A", semanas: ["1", "2"], dataPadrao: "2027-03-01" })],
      cards: [
        card({ id: "sem1", semana: null }), card({ id: "sem2", semana: "  " }),
        card({ id: "fora", semana: "9" }), card({ id: "dentro", semana: " 1 " }),
      ],
    }));
    const bl = f[0].paineis[0].blocos;
    expect(bl.map((b) => b.tipo)).toEqual(["normal", "normal", "fora_da_lista", "sem_lancamento"]);
    expect(bl[2].semana).toBe("9");
    expect(bl[2].titulo).toBe("Lançamento 9");
    expect(bl[2].data).toBe("2027-03-01"); // data padrão da subcoleção vale para qualquer lançamento dela
    expect(bl[3].semana).toBeNull();
    expect(bl[3].titulo).toBe("Sem lançamento");
    expect(bl[3].data).toBeNull();
    expect(bl[3].novidades.filas[0].cards.map((c) => c.id).sort()).toEqual(["sem1", "sem2"]);
    expect(bl[0].novidades.filas[0].cards.map((c) => c.id)).toEqual(["dentro"]);
    expect(new Set(bl.map((b) => b.chave)).size).toBe(4);
  });

  it("coleção só em texto agrupa pelo rótulo e a subcoleção pelo texto do card", () => {
    const cards = [
      card({ id: "c1", colecaoChave: "txt:Verão Antigo", subcolecao: "Praia", semana: "2" }),
      card({ id: "c2", colecaoChave: "txt:Verão Antigo", subcolecao: "Praia", semana: "1" }),
      card({ id: "c3", colecaoChave: "txt:Verão Antigo", subcolecao: null, semana: null }),
    ];
    // a) a montagem não informa a coleção em texto: a faixa nasce dos cards
    const a = organizarMural(entrada({ colecoes: [], cards }));
    expect(a).toHaveLength(1);
    expect(a[0].colecaoId).toBeNull();
    expect(a[0].nome).toBe("Verão Antigo");
    expect(a[0].chave).toBe("txt:Verão Antigo");
    expect(a[0].paineis.map((p) => [p.tipo, p.nome])).toEqual([["nao_cadastrada", "Praia"], ["sem_subcolecao", "Sem subcoleção"]]);
    expect(a[0].paineis[0].blocos.map((b) => b.semana)).toEqual(["1", "2"]);
    expect(a[0].paineis[1].blocos.map((b) => b.tipo)).toEqual(["sem_lancamento"]);
    // b) informada (id null): a mesma faixa, sem duplicar
    const b = organizarMural(entrada({
      colecoes: [colecao({ chave: "txt:Verão Antigo", id: null, nome: "Verão Antigo", tipo: null })], cards,
    }));
    expect(b).toHaveLength(1);
    expect(b[0].paineis.map((p) => p.tipo)).toEqual(["nao_cadastrada", "sem_subcolecao"]);
  });

  it("coleção sem nenhuma subcoleção: painel Sem subcoleção com os blocos de semanasSoltas, mesmo sem peça", () => {
    const f = organizarMural(entrada({
      colecoes: [colecao({ tipo: "orcamento", semanasSoltas: ["2", "1"], datasSoltas: { "1": "2027-03-04", "2": "2027-04-01" } })],
    }));
    expect(f[0].paineis).toHaveLength(1);
    const p = f[0].paineis[0];
    expect(p.tipo).toBe("sem_subcolecao");
    expect(p.blocos.map((b) => [b.titulo, b.tipo, b.data])).toEqual([
      ["Lançamento 1", "normal", "2027-03-04"],
      ["Lançamento 2", "normal", "2027-04-01"],
    ]);
    expect(p.mes).toBe("MARÇO & ABRIL 2027");
    expect(p.blocos[0].novidades.filas).toEqual([]);
  });

  it("Sem subcoleção só existe quando tem peça, vaga ou lançamento solto; lançamento fora da lista solta avisa", () => {
    expect(organizarMural(entrada())[0].paineis).toEqual([]);
    expect(organizarMural(entrada({ subcolecoes: [sub({ id: "sub-a", nome: "A" })] }))[0].paineis.map((p) => p.nome)).toEqual(["A"]);
    const f = organizarMural(entrada({
      colecoes: [colecao({ tipo: "orcamento", semanasSoltas: ["1"] })],
      subcolecoes: [sub({ id: "sub-a", nome: "A" })],
      cards: [card({ id: "c", subcolecao: null, semana: "4" })],
    }));
    expect(f[0].paineis.map((p) => p.tipo)).toEqual(["cadastrada", "sem_subcolecao"]);
    expect(f[0].paineis[1].blocos.map((b) => b.tipo)).toEqual(["normal", "fora_da_lista"]);
  });

  it("Task 12B: foto de referência SUBIDA sem subcoleção faz o painel Sem subcoleção existir, mesmo sem peça, vaga ou lançamento solto (só na coleção da foto)", () => {
    const f = organizarMural(entrada({ colecoes: [colecao(), colecao({ chave: "id:col-2", id: "col-2", nome: "SPRING 28" })], colecoesComFotoSolta: ["col-1"] }));
    expect(f.map((x) => [x.nome, x.paineis.map((p) => [p.tipo, p.nome])])).toEqual([["FALL 27", [["sem_subcolecao", "Sem subcoleção"]]], ["SPRING 28", []]]);
    expect(f[0].paineis[0].blocos).toEqual([]);

    // com subcoleção cadastrada, o painel Sem subcoleção vem DEPOIS dela
    const g = organizarMural(entrada({ subcolecoes: [sub({ id: "sub-a", nome: "A" })], colecoesComFotoSolta: ["col-1"] }));
    expect(g[0].paineis.map((p) => p.tipo)).toEqual(["cadastrada", "sem_subcolecao"]);

    // sem a lista (ou vazia), nada muda; coleção só em texto (sem id) nunca ganha o painel por foto subida
    expect(organizarMural(entrada({ colecoesComFotoSolta: [] }))[0].paineis).toEqual([]);
    expect(organizarMural(entrada({ colecoes: [colecao({ chave: "txt:Verão 26", id: null, nome: "Verão 26", tipo: null })], colecoesComFotoSolta: ["col-1"] }))[0].paineis).toEqual([]);
  });

  it("subcoleção cadastrada com semanas[] vazio: a lista manda, então todo lançamento usado é fora_da_lista (diferente do Sem subcoleção sem lista)", () => {
    const f = organizarMural(entrada({
      subcolecoes: [sub({ id: "sub-a", nome: "A", semanas: [] })],
      cards: [card({ id: "c3", subcolecao: "A", semana: "3" }), card({ id: "csem", subcolecao: "A", semana: null })],
      vagas: [vaga({ id: "v3", subcolecaoId: "sub-a", semana: "3" })],
    }));
    expect(f[0].paineis.map((p) => [p.tipo, p.blocos.map((b) => b.tipo)])).toEqual([["cadastrada", ["fora_da_lista", "sem_lancamento"]]]);
    expect(f[0].paineis[0].blocos[0].novidades.filas[0].cards.map((c) => c.id)).toEqual(["c3"]);
    expect(f[0].paineis[0].blocos[0].novidades.filas[0].vagas.map((v) => v.id)).toEqual(["v3"]);
    // já o Sem subcoleção sem lançamentos soltos não tem lista: o mesmo dado sai normal
    const g = organizarMural(entrada({ cards: [card({ id: "c3", subcolecao: null, semana: "3" })] }));
    expect(g[0].paineis[0].tipo).toBe("sem_subcolecao");
    expect(g[0].paineis[0].blocos.map((b) => b.tipo)).toEqual(["normal"]);
  });

  it("reprovado some; com mostrarReprovados volta", () => {
    const cards = [card({ id: "ok" }), card({ id: "rep", reprovado: true })];
    const subs = [sub({ id: "sub-a", nome: "A" })];
    const sem = organizarMural(entrada({ subcolecoes: subs, cards }));
    expect(todosOsCards(sem).map((c) => c.id)).toEqual(["ok"]);
    const com = organizarMural(entrada({ subcolecoes: subs, cards, mostrarReprovados: true }));
    expect(todosOsCards(com).map((c) => c.id).sort()).toEqual(["ok", "rep"]);
  });

  it("peças por REF crescente, depois nome; sem REF por último", () => {
    const f = organizarMural(entrada({
      subcolecoes: [sub({ id: "sub-a", nome: "A" })],
      cards: [
        card({ id: "sem-b", ref: null, nome: "Bata" }),
        card({ id: "r10", ref: "REF 10", nome: "Saia" }),
        card({ id: "r2-z", ref: "REF 2", nome: "Zebra" }),
        card({ id: "vazia", ref: "  ", nome: "Alfa" }),
        card({ id: "r2-a", ref: "REF 2", nome: "Anágua" }),
      ],
    }));
    expect(f[0].paineis[0].blocos[0].novidades.filas[0].cards.map((c) => c.id)).toEqual(["r2-a", "r2-z", "r10", "vazia", "sem-b"]);
  });

  it("vaga entra na fila do tecido dela e cria a fila se não existir; vaga de subcoleção apagada vai para Sem subcoleção", () => {
    const f = organizarMural(entrada({
      subcolecoes: [sub({ id: "sub-a", nome: "A", semanas: ["1", "2"] })],
      cards: [card({ id: "alg", subcolecao: "A", semana: "1", artigoTecido1: "art-alg" })],
      vagas: [
        vaga({ id: "v-alg", subcolecaoId: "sub-a", semana: "1", artigoId: "art-alg" }),                    // fila que já existe
        vaga({ id: "v-vis", subcolecaoId: "sub-a", semana: "1", artigoId: "art-vis" }),                    // cria a fila
        vaga({ id: "v-rep", subcolecaoId: "sub-a", semana: "1", artigoId: "art-lin", grupo: "repeticao" }), // outro grupo
        vaga({ id: "v-sem-tec", subcolecaoId: "sub-a", semana: "2", artigoId: null }),                      // sem tecido
        vaga({ id: "v-sem-lanc", subcolecaoId: "sub-a", semana: null, artigoId: "art-alg" }),               // sem lançamento
        vaga({ id: "v-apagada", subcolecaoId: "sub-apagada", semana: "1", artigoId: "art-alg" }),           // subcoleção apagada
        vaga({ id: "v-solta", subcolecaoId: null, semana: "3", artigoId: "art-alg" }),                      // sem subcoleção
      ],
    }));
    const a = painel(f, "A");
    const n1 = a.blocos[0].novidades.filas;
    expect(n1.map((x) => x.nome)).toEqual(["Algodão", "Viscose"]);
    expect(n1[0].cards.map((c) => c.id)).toEqual(["alg"]);
    expect(n1[0].vagas.map((v) => v.id)).toEqual(["v-alg"]);
    expect(n1[1].cards).toEqual([]);
    expect(n1[1].vagas.map((v) => v.id)).toEqual(["v-vis"]);
    expect(a.blocos[0].repeticoes.filas.map((x) => [x.nome, x.vagas.map((v) => v.id)])).toEqual([["Linho", ["v-rep"]]]);
    expect(a.blocos[1].novidades.filas.map((x) => [x.tipo, x.vagas.map((v) => v.id)])).toEqual([["sem_tecido", ["v-sem-tec"]]]);
    const semLanc = a.blocos[a.blocos.length - 1];
    expect(semLanc.tipo).toBe("sem_lancamento");
    expect(semLanc.novidades.filas[0].vagas.map((v) => v.id)).toEqual(["v-sem-lanc"]);
    // sem subcoleção: a vaga da subcoleção apagada e a solta
    const s = f[0].paineis[f[0].paineis.length - 1];
    expect(s.tipo).toBe("sem_subcolecao");
    expect(s.blocos.flatMap((b) => b.novidades.filas.flatMap((x) => x.vagas.map((v) => v.id))).sort()).toEqual(["v-apagada", "v-solta"]);
    expect(todasAsVagas(f).map((v) => v.id).sort()).toEqual(
      ["v-alg", "v-apagada", "v-rep", "v-sem-lanc", "v-sem-tec", "v-solta", "v-vis"],
    );
  });

  it("faixas sem nenhuma data nem cadastro (as da entrada e as só dos cards): todas em ordem de nome (cmp), depois chave", () => {
    const f = organizarMural(entrada({
      colecoes: [colecao({ chave: "id:col-2", id: "col-2", nome: "WINTER 27" }), colecao()],
      cards: [
        card({ id: "z", colecaoChave: "txt:Zeta" }), card({ id: "a", colecaoChave: "txt:Alfa" }),
        card({ id: "u", colecaoChave: "id:col-sumiu" }),
      ],
      vagas: [vaga({ id: "vg", colecaoId: "col-outra", subcolecaoId: null })],
    }));
    expect(f.map((x) => x.nome)).toEqual(["Alfa", "Coleção sem nome", "Coleção sem nome", "FALL 27", "WINTER 27", "Zeta"]);
    expect(f.map((x) => x.chave)).toEqual(["txt:Alfa", "id:col-outra", "id:col-sumiu", "id:col-1", "id:col-2", "txt:Zeta"]);
    expect(todosOsCards(f)).toHaveLength(3);
    expect(todasAsVagas(f)).toHaveLength(1);
  });

  it("painel: mês sai das datas dos blocos; sem data, sem mês", () => {
    const f = organizarMural(entrada({
      subcolecoes: [
        sub({ id: "sub-a", nome: "A", ordem: 1, semanas: ["1", "2"], datas: { "1": "2027-02-18", "2": "2027-03-04" } }),
        sub({ id: "sub-b", nome: "B", ordem: 2, semanas: ["1"] }),
      ],
    }));
    expect(f[0].paineis.map((p) => p.mes)).toEqual(["FEVEREIRO & MARÇO 2027", null]);
  });

  it("não altera a entrada (dados de cache congelados) e é determinística", () => {
    const e = congelar(entrada({
      subcolecoes: [sub({ id: "sub-a", nome: "A", ordem: 2, semanas: ["2", "1"] }), sub({ id: "sub-b", nome: "B", ordem: 1, semanas: ["1"] })],
      cards: [
        card({ id: "c2", ref: "REF 2", artigoTecido1: "art-vis" }), card({ id: "c1", ref: "REF 1", artigoTecido1: "art-alg" }),
        card({ id: "o", subcolecao: "Órfã", semana: "7" }),
      ],
      vagas: [vaga({ id: "v1", subcolecaoId: "sub-a", artigoId: "art-lin" })],
    }));
    const antes = JSON.stringify(e);
    const r1 = organizarMural(e);
    const r2 = organizarMural(e);
    expect(JSON.stringify(e)).toBe(antes);
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
  });

  it("nada some: cada card não reprovado e cada vaga da entrada aparece uma única vez nas filas", () => {
    const e = entrada({
      colecoes: [colecao(), colecao({ chave: "id:col-2", id: "col-2", nome: "WINTER 27", tipo: "orcamento", semanasSoltas: ["1"] })],
      subcolecoes: [
        sub({ id: "sub-a", nome: "A", ordem: 1, semanas: ["1", "2"] }),
        sub({ id: "sub-w", colecaoId: "col-2", nome: "W", semanas: [] }),
      ],
      cards: [
        card({ id: "normal" }),
        card({ id: "v2", versao: 2, semana: "2" }),
        card({ id: "sub-orfa", subcolecao: "Fantasma" }),
        card({ id: "sem-sub", subcolecao: null, semana: null }),
        card({ id: "sem-semana", semana: null }),
        card({ id: "semana-solta", semana: " 9 " }),
        card({ id: "tecido-sumido", artigoTecido1: "art-que-nao-existe" }),
        card({ id: "interno-sem-tecido", artigoTecido1: null }),
        card({ id: "pa-com-tecido", origem: "revenda", artigoTecido1: "art-vis" }),
        card({ id: "pi", origem: "importado", artigoTecido1: null, semana: null, subcolecao: null }),
        card({ id: "txt", colecaoChave: "txt:Velha", subcolecao: "X", semana: "3" }),
        card({ id: "colecao-desconhecida", colecaoChave: "id:col-9" }),
        card({ id: "w1", colecaoChave: "id:col-2", subcolecao: "W", semana: "1" }),
        card({ id: "w2", colecaoChave: "id:col-2", subcolecao: null, semana: "1" }),
        card({ id: "rep", reprovado: true }),
      ],
      vagas: [
        vaga({ id: "v-ok", subcolecaoId: "sub-a" }), vaga({ id: "v-apagada", subcolecaoId: "sub-x" }),
        vaga({ id: "v-w", colecaoId: "col-2", subcolecaoId: "sub-w", semana: "5" }),
        vaga({ id: "v-sem-tecido", artigoId: null, semana: null }),
        vaga({ id: "v-colecao-desconhecida", colecaoId: "col-8" }),
      ],
    });
    const f = organizarMural(e);
    const ids = todosOsCards(f).map((c) => c.id).sort();
    const esperado = e.cards.filter((c) => !c.reprovado).map((c) => c.id).sort();
    expect(ids).toEqual(esperado); // mesmo conjunto, cada id exatamente uma vez (sem sumir nem duplicar)
    expect(todasAsVagas(f).map((v) => v.id).sort()).toEqual(e.vagas.map((v) => v.id).sort());
    // com reprovados: todos
    const todos = organizarMural({ ...e, mostrarReprovados: true });
    expect(todosOsCards(todos).map((c) => c.id).sort()).toEqual(e.cards.map((c) => c.id).sort());
    // chaves únicas em toda a árvore
    const chaves: string[] = [];
    for (const fx of f) {
      chaves.push(fx.chave);
      for (const p of fx.paineis) {
        chaves.push(p.chave);
        for (const b of p.blocos) {
          chaves.push(b.chave);
          for (const g of [b.novidades, b.repeticoes]) for (const fi of g.filas) chaves.push(fi.chave);
        }
      }
    }
    expect(new Set(chaves).size).toBe(chaves.length);
  });
});

describe("mesDoPainel", () => {
  it("todos os meses no mesmo ano: o ano UMA vez, no fim", () => {
    expect(mesDoPainel(["2027-02-18", "2027-02-25"])).toBe("FEVEREIRO 2027");
    expect(mesDoPainel(["2027-02-18", "2027-03-04"])).toBe("FEVEREIRO & MARÇO 2027");
    expect(mesDoPainel(["2027-03-01", "2027-01-10", "2027-02-20", "2027-02-01"])).toBe("JANEIRO, FEVEREIRO & MARÇO 2027");
    expect(mesDoPainel([null])).toBeNull();
  });
  it("anos diferentes: cada mês com o seu ano, em ordem de data (não pelo número do mês)", () => {
    expect(mesDoPainel(["2027-01-10", "2026-12-20"])).toBe("DEZEMBRO 2026 & JANEIRO 2027");
    expect(mesDoPainel(["2027-01-05", "2026-11-02", "2026-12-20", "2026-12-28"])).toBe("NOVEMBRO 2026, DEZEMBRO 2026 & JANEIRO 2027");
  });
  it("o mesmo mês em anos diferentes aparece duas vezes, cada um com o ano", () => {
    expect(mesDoPainel(["2027-12-05", "2026-12-05"])).toBe("DEZEMBRO 2026 & DEZEMBRO 2027");
  });
  it("sem data válida → null; repete nada e junta 3 ou mais com vírgula", () => {
    expect(mesDoPainel([])).toBeNull();
    expect(mesDoPainel(["2027-04-01", "2027-02-01", "2027-03-01", "2027-02-20"])).toBe("FEVEREIRO, MARÇO & ABRIL 2027");
  });
  it("ignora data vazia ou que não é AAAA-MM-DD", () => {
    expect(mesDoPainel(["", "lixo", "2027-13-01", "2027-00-10", null, "2027-05-02"])).toBe("MAIO 2027");
    expect(mesDoPainel(["2027-05-02T10:00:00Z"])).toBe("MAIO 2027");
    expect(mesDoPainel(["", "lixo", "2027-13-01"])).toBeNull();
  });
});

describe("organizarMural: faixas em ordem cronológica", () => {
  /** Uma coleção (cadastrada) com uma subcoleção cujo lançamento 1 tem a data dada (ou nenhuma). */
  const comData = (id: string, nome: string, data: string | null, extra: Partial<MuralColecao> = {}) => ({
    colecao: colecao({ chave: `id:${id}`, id, nome, ...extra }),
    sub: sub({ id: `sub-${id}`, colecaoId: id, nome: "A", semanas: ["1"], datas: data ? { "1": data } : {} }),
  });
  const nomes = (f: FaixaMural[]) => f.map((x) => x.nome);

  it("a coleção com a 1ª data mais cedo vem antes, mesmo com o nome depois no alfabeto", () => {
    const a = comData("a", "ALFA 27", "2027-03-10");
    const b = comData("b", "BETA 26", "2026-12-05");
    const f = organizarMural(entrada({ colecoes: [a.colecao, b.colecao], subcolecoes: [a.sub, b.sub] }));
    expect(nomes(f)).toEqual(["BETA 26", "ALFA 27"]);
  });

  it("a chave é a MENOR data entre todos os blocos de todos os painéis da faixa", () => {
    const x = comData("x", "X", "2027-05-01");
    const x2 = sub({ id: "sub-x2", colecaoId: "x", nome: "B", ordem: 2, semanas: ["1", "2"], datas: { "1": "2027-09-01", "2": "2027-01-20" } });
    const y = comData("y", "Y", "2027-03-01");
    const f = organizarMural(entrada({ colecoes: [y.colecao, x.colecao], subcolecoes: [y.sub, x.sub, x2] }));
    expect(nomes(f)).toEqual(["X", "Y"]);   // X tem 2027-01 (painel B), Y tem 2027-03
  });

  it("a data de um bloco 'fora da lista' também conta (é a mesma data que alimenta o mês do painel)", () => {
    const x = comData("x", "X", "2027-08-01");
    const y = comData("y", "Y", "2027-06-01");
    const f = organizarMural(entrada({
      colecoes: [y.colecao, x.colecao], subcolecoes: [{ ...x.sub, dataPadrao: "2027-02-01" }, y.sub],
      cards: [card({ id: "c1", colecaoChave: "id:x", subcolecao: "A", semana: "9" })],   // lançamento 9 fora da lista: data padrão 2027-02
    }));
    expect(nomes(f)).toEqual(["X", "Y"]);
  });

  it("sem nenhuma data: vale o ano e mês do cadastro; só o ano, sem mês, é 'AAAA-00' (antes de janeiro)", () => {
    const sem = comData("sem", "SEM DATA", null, { anoMesCadastro: "2027-02" });
    const com = comData("com", "COM DATA", "2027-03-04");
    const soAno = comData("ano", "SO ANO", null, { anoMesCadastro: "2027-00" });
    const jan = comData("jan", "JANEIRO", null, { anoMesCadastro: "2027-01" });
    const f = organizarMural(entrada({
      colecoes: [com.colecao, jan.colecao, sem.colecao, soAno.colecao], subcolecoes: [com.sub, jan.sub, sem.sub, soAno.sub],
    }));
    expect(nomes(f)).toEqual(["SO ANO", "JANEIRO", "SEM DATA", "COM DATA"]);
  });

  it("a data vence o cadastro quando as duas existem", () => {
    const x = comData("x", "X", "2027-06-01", { anoMesCadastro: "2025-01" });
    const y = comData("y", "Y", "2027-03-01", { anoMesCadastro: "2030-01" });
    const f = organizarMural(entrada({ colecoes: [x.colecao, y.colecao], subcolecoes: [x.sub, y.sub] }));
    expect(nomes(f)).toEqual(["Y", "X"]);
  });

  it("sem data e sem cadastro: vai para o fim, em ordem de nome; empate de chave também desempata pelo nome", () => {
    const a = comData("a", "ZEBRA", null);
    const b = comData("b", "ALFA", null);
    const c = comData("c", "MEIO", "2027-04-01");
    const d = comData("d", "BETA", "2027-04-20");   // mesmo mês de MEIO: empate → nome
    const f = organizarMural(entrada({ colecoes: [a.colecao, b.colecao, c.colecao, d.colecao], subcolecoes: [a.sub, b.sub, c.sub, d.sub] }));
    expect(nomes(f)).toEqual(["BETA", "MEIO", "ALFA", "ZEBRA"]);
  });

  it("faixa só em texto (id null) entra pela data como as outras; as derivadas dos cards (sem cadastro) vão para o fim", () => {
    const antiga = colecao({ chave: "txt:Verão antigo", id: null, nome: "Verão antigo", tipo: "orcamento", semanasSoltas: ["1"], datasSoltas: { "1": "2026-11-05" } });
    const nova = comData("n", "NOVA 27", "2027-01-10");
    const f = organizarMural(entrada({
      colecoes: [nova.colecao, antiga], subcolecoes: [nova.sub],
      cards: [card({ id: "z", colecaoChave: "txt:Alfa solta", subcolecao: null, semana: null })],
    }));
    expect(nomes(f)).toEqual(["Verão antigo", "NOVA 27", "Alfa solta"]);
  });

  it("não altera a entrada (colecoes congeladas) e é determinística", () => {
    const a = comData("a", "A", "2027-03-10");
    const b = comData("b", "B", "2026-12-05");
    const e = congelar(entrada({ colecoes: [a.colecao, b.colecao], subcolecoes: [a.sub, b.sub] }));
    const antes = JSON.stringify(e);
    expect(JSON.stringify(organizarMural(e))).toBe(JSON.stringify(organizarMural(e)));
    expect(JSON.stringify(e)).toBe(antes);
    expect(e.colecoes.map((c) => c.nome)).toEqual(["A", "B"]);
  });
});

describe("dataDoLancamento", () => {
  // A conta é a da aprovação da troca (`_mural_data_lancamento`, via `@/lib/data-do-lancamento`); a paridade completa com as linhas do banco está em `mural-data-legenda-paridade.test.ts`.
  it("Poder de Venda: a data do lançamento vence a data padrão da subcoleção", () => {
    const s = sub({ id: "s", datas: { "1": "2027-02-18" }, dataPadrao: "2027-02-01" });
    expect(dataDoLancamento(s, "1", colecao())).toBe("2027-02-18");
    expect(dataDoLancamento(s, "2", colecao())).toBe("2027-02-01"); // sem data própria: a padrão
    expect(dataDoLancamento(sub({ id: "s2" }), "1", colecao())).toBeNull();
  });
  it("Poder de Venda sem subcoleção não tem data (a linha solta da coleção não conta); sem coleção, sem lançamento ou sem data, nulo", () => {
    const c = colecao({ datasSoltas: { "1": "2027-03-04" } });
    expect(dataDoLancamento(null, "1", c)).toBeNull();
    expect(dataDoLancamento(null, "2", c)).toBeNull();
    expect(dataDoLancamento(sub({ id: "s", dataPadrao: "2027-02-01" }), "1", null)).toBeNull(); // o tipo da coleção decide a regra: sem ela, sem data
    expect(dataDoLancamento(sub({ id: "s", dataPadrao: "2027-02-01" }), null, colecao())).toBeNull();
    expect(dataDoLancamento(null, null, c)).toBeNull();
  });
  it("Orçamento: a linha da subcoleção, senão a linha sem subcoleção (a data padrão da subcoleção nunca conta)", () => {
    const c = colecao({ tipo: "orcamento", datasSoltas: { "1": "2027-03-04" } });
    expect(dataDoLancamento(null, "1", c)).toBe("2027-03-04");
    expect(dataDoLancamento(null, "2", c)).toBeNull();
    const s = sub({ id: "s", datas: { "2": "2027-04-20" }, dataPadrao: "2027-02-01" });
    expect(dataDoLancamento(s, "2", c)).toBe("2027-04-20");   // a própria
    expect(dataDoLancamento(s, "1", c)).toBe("2027-03-04");   // a sem subcoleção
    expect(dataDoLancamento(s, "3", c)).toBeNull();           // nenhuma: NÃO a data padrão 2027-02-01
  });
});

describe("chavePainel", () => {
  it("sub:<uuid> | faixa:<colecaoChave> | solta:<colecaoChave>:<nome>", () => {
    expect(chavePainel("id:col-1", "abc")).toBe("sub:abc");
    expect(chavePainel("id:col-1", null)).toBe("faixa:id:col-1");
    expect(chavePainel("id:col-1", null, "")).toBe("faixa:id:col-1");
    expect(chavePainel("txt:Velha", null, "Praia")).toBe("solta:txt:Velha:Praia");
  });
});
