// Mural — Task 12B: a parte PURA das fotos de referência (`@/lib/mural/referencias`): a junção das duas fontes (fotos dos cards + subidas no Mural), a ordem do arranjo, o que a janela faz com o rascunho
// e o corpo que o Salvar manda. Sem React e sem banco.
import { describe, it, expect } from "vitest";
import {
  aplicarNoRascunho, chaveEscopoReferencias, escoposDeReferencias, moverReferencia, montarSalvar, ordenarReferencias, rascunhoInicial, rascunhoMudou,
  SEM_ESCOPOS_REFERENCIAS, soAMouse, type FotoReferencia, type RascunhoReferencias,
} from "@/lib/mural/referencias";
import type { MuralArranjoReferencias, MuralReferencia } from "@/lib/mural/tipos";

const mural = (path: string, criadoEm: string, id = `id-${path}`, over: Partial<MuralReferencia> = {}): MuralReferencia =>
  ({ id, colecaoId: "c1", subcolecaoId: "s1", path, enviadoPorNome: "Maria", criadoEm, ...over });
const caminhos = (l: readonly { path: string }[]) => l.map((f) => f.path);

describe("ordenarReferencias — a junção das fontes", () => {
  it("sem arranjo: tudo visível, os cards primeiro (na ordem dos cards), depois as subidas por criadoEm", () => {
    const r = ordenarReferencias(
      [{ path: "c2", ref: "11" }, { path: "c1", ref: "10" }],
      [mural("m2", "2027-01-02T10:00:00+00:00"), mural("m1", "2027-01-01T10:00:00+00:00")],
      null,
    );
    expect(caminhos(r.visiveis)).toEqual(["c2", "c1", "m1", "m2"]);
    expect(r.escondidas).toEqual([]);
    expect(r.visiveis.map((f) => f.origem)).toEqual(["card", "card", "mural", "mural"]);
    expect(r.visiveis[0]).toEqual({ path: "c2", origem: "card", id: null, ref: "11", enviadoPorNome: null });
    expect(r.visiveis[2]).toEqual({ path: "m1", origem: "mural", id: "id-m1", ref: null, enviadoPorNome: "Maria" });
  });

  it("subidas com o mesmo criadoEm: desempata pelo id (ordem estável)", () => {
    const r = ordenarReferencias([], [mural("mb", "2027-01-01T10:00:00+00:00", "b"), mural("ma", "2027-01-01T10:00:00+00:00", "a")], null);
    expect(caminhos(r.visiveis)).toEqual(["ma", "mb"]);
  });

  it("com arranjo: as duas fontes misturadas na ordem gravada; quem não tem posição vai para o fim, na ordem atual", () => {
    const r = ordenarReferencias(
      [{ path: "c1", ref: "10" }, { path: "c2", ref: "11" }, { path: "c3", ref: null }],
      [mural("m1", "2027-01-02"), mural("m2", "2027-01-01")],
      { ordem: ["m1", "c2"], escondidas: [] },
    );
    expect(caminhos(r.visiveis)).toEqual(["m1", "c2", "c1", "c3", "m2"]);
  });

  it("escondida sai das visíveis e vai para escondidas; só foto de card pode estar escondida", () => {
    const r = ordenarReferencias(
      [{ path: "c1", ref: "10" }, { path: "c2", ref: "11" }],
      [mural("m1", "2027-01-01")],
      { ordem: ["c2", "c1"], escondidas: ["c1", "m1"] },   // `m1` é subida: escondê-la não vale (o servidor também não deixa)
    );
    expect(caminhos(r.visiveis)).toEqual(["c2", "m1"]);
    expect(caminhos(r.escondidas)).toEqual(["c1"]);
  });

  it("foto que saiu do card: o caminho do arranjo (em ordem ou em escondidas) é ignorado, sem erro", () => {
    expect(ordenarReferencias([{ path: "c1", ref: null }], [], { ordem: ["sumiu", "c1"], escondidas: ["sumiu2"] })).toEqual({
      visiveis: [expect.objectContaining({ path: "c1" })],
      escondidas: [],
    });
  });

  it("caminho comparado aparado; o mesmo caminho nas duas fontes aparece uma vez (a do card)", () => {
    const r = ordenarReferencias(
      [{ path: " c1 ", ref: "10" }, { path: "c1", ref: "99" }, { path: "", ref: "1" }],
      [mural("c1", "2027-01-01"), mural(" m1 ", "2027-01-02")],
      { ordem: [" m1", "c1 "], escondidas: [] },
    );
    expect(r.visiveis.map((f) => [f.path, f.origem, f.ref])).toEqual([["m1", "mural", null], ["c1", "card", "10"]]);
  });

  it("não altera as listas que recebe (podem ser dado de cache)", () => {
    const doCard = Object.freeze([Object.freeze({ path: "c1", ref: "1" })]);
    const doMural = Object.freeze([Object.freeze(mural("m1", "2027-01-01"))]);
    const arranjo = Object.freeze({ ordem: Object.freeze(["m1", "c1"]), escondidas: Object.freeze([]) });
    expect(() => ordenarReferencias(doCard, doMural, arranjo as never)).not.toThrow();
  });
});

describe("moverReferencia", () => {
  it("leva `de` para o lugar de `para`; chave desconhecida ou a mesma devolve a mesma lista", () => {
    expect(moverReferencia(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(moverReferencia(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"]);
    expect(moverReferencia(["a", "b", "c"], "a", "b")).toEqual(["b", "a", "c"]);
    expect(moverReferencia(["a", "b", "c"], "x", "a")).toEqual(["a", "b", "c"]);
    expect(moverReferencia(["a", "b", "c"], "a", "x")).toEqual(["a", "b", "c"]);
    expect(moverReferencia(["a", "b", "c"], "b", "b")).toEqual(["a", "b", "c"]);
  });
  it("devolve uma cópia (nunca a mesma lista)", () => {
    const l = ["a", "b"];
    expect(moverReferencia(l, "a", "a")).not.toBe(l);
  });
});

const foto = (path: string, origem: "card" | "mural" = "card", id: string | null = origem === "mural" ? `id-${path}` : null): FotoReferencia =>
  ({ path, origem, id, ref: null, enviadoPorNome: null });
const inicial = (): RascunhoReferencias => rascunhoInicial([foto("c1"), foto("m1", "mural"), foto("c2")], [foto("c3")]);

describe("rascunho da janela", () => {
  it("rascunhoInicial: a ordem são as visíveis; as escondidas, as de card escondidas; nada a remover nem a subir", () => {
    expect(inicial()).toEqual({ ordem: ["c1", "m1", "c2"], escondidas: ["c3"], remover: [], novas: [] });
  });

  it("mover usa moverReferencia na ordem", () => {
    expect(aplicarNoRascunho(inicial(), { tipo: "mover", de: "c2", para: "c1" }).ordem).toEqual(["c2", "c1", "m1"]);
  });

  it("esconder tira da ordem e põe em escondidas; mostrar devolve ao FIM da ordem", () => {
    const e = aplicarNoRascunho(inicial(), { tipo: "esconder", path: "c1" });
    expect(e).toMatchObject({ ordem: ["m1", "c2"], escondidas: ["c3", "c1"] });
    const m = aplicarNoRascunho(e, { tipo: "mostrar", path: "c3" });
    expect(m).toMatchObject({ ordem: ["m1", "c2", "c3"], escondidas: ["c1"] });
    // esconder/mostrar duas vezes não repete
    expect(aplicarNoRascunho(e, { tipo: "esconder", path: "c1" }).escondidas).toEqual(["c3", "c1"]);
    expect(aplicarNoRascunho(m, { tipo: "mostrar", path: "c3" }).ordem).toEqual(["m1", "c2", "c3"]);
  });

  it("remover (foto subida) tira da ordem e põe o id em remover; desfazerRemover o devolve ao fim", () => {
    const r = aplicarNoRascunho(inicial(), { tipo: "remover", foto: foto("m1", "mural") });
    expect(r).toMatchObject({ ordem: ["c1", "c2"], remover: ["id-m1"] });
    expect(aplicarNoRascunho(r, { tipo: "remover", foto: foto("m1", "mural") }).remover).toEqual(["id-m1"]);   // duas vezes = uma
    const d = aplicarNoRascunho(r, { tipo: "desfazerRemover", foto: foto("m1", "mural") });
    expect(d).toMatchObject({ ordem: ["c1", "c2", "m1"], remover: [] });
  });

  it("remover foto sem id (de card) não marca nada para excluir", () => {
    expect(aplicarNoRascunho(inicial(), { tipo: "remover", foto: foto("c1") }).remover).toEqual([]);
  });

  it("adicionar põe as chaves novas no fim da ordem e em novas (sem repetir); tirarNova as tira dos dois", () => {
    const a = aplicarNoRascunho(inicial(), { tipo: "adicionar", chaves: ["nova:1", "nova:2"] });
    expect(a).toMatchObject({ ordem: ["c1", "m1", "c2", "nova:1", "nova:2"], novas: ["nova:1", "nova:2"] });
    expect(aplicarNoRascunho(a, { tipo: "adicionar", chaves: ["nova:2", "nova:3"] }).novas).toEqual(["nova:1", "nova:2", "nova:3"]);
    const t = aplicarNoRascunho(a, { tipo: "tirarNova", chave: "nova:1" });
    expect(t).toMatchObject({ ordem: ["c1", "m1", "c2", "nova:2"], novas: ["nova:2"] });
  });

  it("a ação não altera o rascunho que recebe", () => {
    const r = inicial();
    const copia = JSON.parse(JSON.stringify(r));
    aplicarNoRascunho(r, { tipo: "esconder", path: "c1" });
    aplicarNoRascunho(r, { tipo: "adicionar", chaves: ["nova:1"] });
    expect(r).toEqual(copia);
  });

  it("rascunhoMudou: falso para o inicial; verdadeiro depois de mover, esconder, marcar remoção ou adicionar; mover e voltar não é mudança", () => {
    const i = inicial();
    expect(rascunhoMudou(i, i)).toBe(false);
    expect(rascunhoMudou(i, aplicarNoRascunho(i, { tipo: "mover", de: "c2", para: "c1" }))).toBe(true);
    expect(rascunhoMudou(i, aplicarNoRascunho(i, { tipo: "esconder", path: "c1" }))).toBe(true);
    expect(rascunhoMudou(i, aplicarNoRascunho(i, { tipo: "remover", foto: foto("m1", "mural") }))).toBe(true);
    expect(rascunhoMudou(i, aplicarNoRascunho(i, { tipo: "adicionar", chaves: ["nova:1"] }))).toBe(true);
    const volta = aplicarNoRascunho(aplicarNoRascunho(i, { tipo: "mover", de: "c2", para: "c1" }), { tipo: "mover", de: "c2", para: "m1" });
    expect(volta.ordem).toEqual(["c1", "m1", "c2"]);
    expect(rascunhoMudou(i, volta)).toBe(false);
    // foto nova tirada = como se nunca tivesse entrado
    expect(rascunhoMudou(i, aplicarNoRascunho(aplicarNoRascunho(i, { tipo: "adicionar", chaves: ["nova:1"] }), { tipo: "tirarNova", chave: "nova:1" }))).toBe(false);
  });
});

describe("montarSalvar", () => {
  it("troca cada chave nova:<n> pelo caminho subido, em ordem e em adicionar; remover leva os ids", () => {
    expect(montarSalvar({ ordem: ["nova:1", "c1"], escondidas: ["c2"], remover: ["id9"], novas: ["nova:1"] }, { "nova:1": "t/mural/col/u-a.webp" }))
      .toEqual({ ordem: ["t/mural/col/u-a.webp", "c1"], escondidas: ["c2"], adicionar: ["t/mural/col/u-a.webp"], remover: ["id9"] });
  });

  it("várias novas: `adicionar` na ordem em que foram escolhidas, `ordem` na da grade", () => {
    const r = montarSalvar({ ordem: ["nova:2", "c1", "nova:1"], escondidas: [], remover: [], novas: ["nova:1", "nova:2"] }, { "nova:1": "p1", "nova:2": "p2" });
    expect(r).toEqual({ ordem: ["p2", "c1", "p1"], escondidas: [], adicionar: ["p1", "p2"], remover: [] });
  });

  it("foto nova sem caminho é erro de quem chama (o upload dela não rodou): lança em vez de mandar a chave como caminho", () => {
    expect(() => montarSalvar({ ordem: ["nova:1"], escondidas: [], remover: [], novas: ["nova:1"] }, {})).toThrow(/nova:1/);
  });

  it("devolve cópias das listas do rascunho", () => {
    const r: RascunhoReferencias = { ordem: ["c1"], escondidas: ["c2"], remover: ["i"], novas: [] };
    const s = montarSalvar(r, {});
    expect(s.escondidas).not.toBe(r.escondidas);
    expect(s.remover).not.toBe(r.remover);
  });
});

describe("escoposDeReferencias (o mapa por painel do quadro)", () => {
  const arr = (over: Partial<MuralArranjoReferencias> = {}): MuralArranjoReferencias => ({ colecaoId: "c1", subcolecaoId: "s1", ordem: [], escondidas: [], rev: 1, ...over });

  it("agrupa as subidas e o arranjo por coleção + subcoleção (vazia = o painel Sem subcoleção)", () => {
    const mapa = escoposDeReferencias(
      [mural("m1", "2027-01-01"), mural("m2", "2027-01-02", "id2", { subcolecaoId: null }), mural("m3", "2027-01-03", "id3", { colecaoId: "c2" })],
      [arr({ rev: 4 }), arr({ subcolecaoId: null, rev: 2 })],
    );
    expect(chaveEscopoReferencias("c1", "s1")).toBe("c1:s1");
    expect(chaveEscopoReferencias("c1", null)).toBe("c1:");
    expect(mapa.get("c1:s1")!.doMural.map((r) => r.path)).toEqual(["m1"]);
    expect(mapa.get("c1:s1")!.arranjo!.rev).toBe(4);
    expect(mapa.get("c1:")!.doMural.map((r) => r.path)).toEqual(["m2"]);
    expect(mapa.get("c1:")!.arranjo!.rev).toBe(2);
    expect(mapa.get("c2:s1")!.arranjo).toBeNull();
    expect(mapa.get("c9:s1")).toBeUndefined();
  });

  it("sem fotos nem arranjos devolve SEMPRE o mesmo mapa vazio (o contexto do quadro depende da referência)", () => {
    expect(escoposDeReferencias([], [])).toBe(SEM_ESCOPOS_REFERENCIAS);
    expect(escoposDeReferencias([], []).size).toBe(0);
  });

  it("arranjo repetido no mesmo painel fica o de maior rev", () => {
    expect(escoposDeReferencias([], [arr({ rev: 2 }), arr({ rev: 5 }), arr({ rev: 3 })]).get("c1:s1")!.arranjo!.rev).toBe(5);
  });
});

// Correção 1 (M3): o arrasto da foto é só do mouse; o dedo rola a janela e arrasta pela alça do canto.
describe("soAMouse — o onPointerDown do arrasto só para o mouse", () => {
  it("mouse e tipo vazio chamam o tratador; toque e caneta não", () => {
    const chamadas: string[] = [];
    const filtrado = soAMouse((e: { pointerType?: string }) => { chamadas.push(e.pointerType ?? "(vazio)"); })!;
    filtrado({ pointerType: "mouse" });
    filtrado({ pointerType: "" });
    filtrado({});
    filtrado({ pointerType: "touch" });
    filtrado({ pointerType: "pen" });
    expect(chamadas).toEqual(["mouse", "", "(vazio)"]);
  });
  it("sem tratador devolve undefined", () => {
    expect(soAMouse(undefined)).toBeUndefined();
  });
});
