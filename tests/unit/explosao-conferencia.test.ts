// Explosão — "a separar" (aviamento) e "a enviar" (insumo): VAZIO é vazio, 0 é 0 (frente loss-geral, T5; desenho §12.3, decisões E1–E4).
// NULL = ninguém conferiu; número, inclusive 0 = conferido. Os casos do GRUPO vêm da fixture compartilhada com o SQL
// (tests/fixtures/explosao-conferencia-casos.ts ⇄ `_explosao_exige_conferencia`): mexeu na regra, mexe no TS, no SQL e na fixture.
import { describe, it, expect } from "vitest";
import { mergeDraft } from "@/lib/colab/merge";
import { conferidoDeTexto, semConferencia, somaConferidos, valorDoGrupo } from "@/lib/explosao-conferencia";
import { CASOS_GRUPO } from "../fixtures/explosao-conferencia-casos";

describe("valorDoGrupo — fixture compartilhada com o SQL", () => {
  for (const c of CASOS_GRUPO) {
    it(c.nome, () => {
      expect(valorDoGrupo(c.linhas)).toBe(c.valor);
    });
  }

  it("grupo sem nenhuma linha (lista vazia) é vazio", () => {
    expect(valorDoGrupo([])).toBeNull();
  });

  it("aceita o numeric do banco em texto e trata undefined como vazio", () => {
    expect(valorDoGrupo(["164.32"])).toBe(164.32);
    expect(valorDoGrupo(["0"])).toBe(0);
    expect(valorDoGrupo([undefined, null])).toBeNull();
    expect(valorDoGrupo([undefined, 3])).toBe(3);
  });
});

describe("conferidoDeTexto — o que a pessoa digitou", () => {
  it("texto vazio = vazio (NÃO é 0)", () => {
    expect(conferidoDeTexto("")).toBeNull();
    expect(conferidoDeTexto("   ")).toBeNull();
  });
  it("'0' = conferido 0", () => {
    expect(conferidoDeTexto("0")).toBe(0);
    expect(conferidoDeTexto("0,00")).toBe(0);
  });
  it("número com vírgula ou ponto", () => {
    expect(conferidoDeTexto("12,5")).toBe(12.5);
    expect(conferidoDeTexto("12.5")).toBe(12.5);
    expect(conferidoDeTexto("164,32")).toBe(164.32);
  });
  it("negativo vira 0 (o campo nunca guarda negativo; mesmo piso de antes)", () => {
    expect(conferidoDeTexto("-3")).toBe(0);
  });
  it("texto que não é número (digitação pela metade) = vazio, nunca NaN", () => {
    expect(conferidoDeTexto("abc")).toBeNull();
    expect(conferidoDeTexto("-")).toBeNull();
    expect(conferidoDeTexto(".")).toBeNull();
  });
});

describe("somaConferidos — total da seção (vazio conta 0 na soma)", () => {
  it("soma os conferidos e conta vazio como 0", () => {
    expect(somaConferidos([null, 5, 0, 2.5])).toBe(7.5);
    expect(somaConferidos([null, null])).toBe(0);
    expect(somaConferidos([])).toBe(0);
  });
});

describe("semConferencia — quem ainda está vazio", () => {
  it("devolve só as linhas conferíveis com valor vazio; 0 e preenchido ficam de fora", () => {
    const a = { id: "a", valor: null as number | null };
    const b = { id: "b", valor: 0 };
    const c = { id: "c", valor: 4 };
    expect(semConferencia([a, b, c])).toEqual([a]);
  });
  it("linha NÃO conferível (ex.: grupo sem linha no CAD) não conta como pendente", () => {
    const a = { id: "a", valor: null as number | null, conferivel: false };
    const b = { id: "b", valor: null as number | null, conferivel: true };
    const c = { id: "c", valor: null as number | null };
    expect(semConferencia([a, b, c]).map((x) => x.id)).toEqual(["b", "c"]);
  });
  it("tudo conferido = lista vazia", () => {
    expect(semConferencia([{ valor: 1 }, { valor: 0 }])).toEqual([]);
  });
});

// O 3-vias da Explosão (blobs `aviBlob`/`etiBlob`: mapa chave → número | null): vazio e 0 são valores DIFERENTES; vazio e chave ausente são o mesmo.
describe("mergeDraft com vazio (null) × 0 — blobs do 3-vias da Explosão", () => {
  const merge = (base: Record<string, number | null>, draft: Record<string, number | null>, fresh: Record<string, number | null>, tocou: boolean) =>
    mergeDraft({ base: { avi: base }, draft: { avi: draft }, fresh: { avi: fresh }, touched: new Set(tocou ? ["avi"] : []) });

  it("seção NÃO tocada: alguém conferiu com 0 (base vazio, fresh 0) → adota o 0", () => {
    const r = merge({ a: null }, { a: null }, { a: 0 }, false);
    expect(r.atualizados).toEqual(["avi"]);
    expect(r.valor.avi).toEqual({ a: 0 });
    expect(r.conflitos).toEqual([]);
  });

  it("seção TOCADA com o meu 5, e alguém conferiu 0 → conflito (vazio e 0 são diferentes), mantém o meu", () => {
    const r = merge({ a: null }, { a: 5 }, { a: 0 }, true);
    expect(r.conflitos).toHaveLength(1);
    expect(r.conflitos[0]).toMatchObject({ path: "avi", meu: { a: 5 }, dele: { a: 0 } });
    expect(r.valor.avi).toEqual({ a: 5 });
  });

  it("alguém APAGOU o valor (base 3, fresh null) → seção não tocada adota o vazio", () => {
    const r = merge({ a: 3 }, { a: 3 }, { a: null }, false);
    expect(r.atualizados).toEqual(["avi"]);
    expect(r.valor.avi).toEqual({ a: null });
  });

  it("vazio ≈ chave ausente (nada mudou): não vira atualização nem conflito, mesmo com a seção tocada", () => {
    expect(merge({ a: null }, { a: null }, {}, false).atualizados).toEqual([]);
    const r = merge({}, { a: 5 }, { a: null }, true);
    expect(r.conflitos).toEqual([]);
  });

  it("convergência: eu digitei 0 e o servidor também ficou 0 → sem conflito", () => {
    const r = merge({ a: null }, { a: 0 }, { a: 0 }, true);
    expect(r.conflitos).toEqual([]);
  });
});
