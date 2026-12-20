import { describe, it, expect } from "vitest";
import { particionarLancaveis, textoAvisoLancarPulados, aplicarDataLancamentoNoPatch } from "@/lib/lancar";

type M = { id: string; st: "lancado" | "pronto" | null; data: string | null };
const statusDe = (m: M) => m.st;
const dataDe = (m: M) => m.data;

describe("particionarLancaveis (Lançar selecionados)", () => {
  const sel: M[] = [
    { id: "a", st: "pronto", data: "2026-12-10" },
    { id: "b", st: "pronto", data: null },
    { id: "c", st: "pronto", data: "  " },
    { id: "d", st: "lancado", data: "2026-12-01" },
    { id: "e", st: null, data: "2026-12-10" },
  ];
  it("só pronto + com data é elegível, cada um com a SUA data", () => {
    const r = particionarLancaveis(sel, statusDe, dataDe);
    expect(r.elegiveis.map((e) => [e.item.id, e.data])).toEqual([["a", "2026-12-10"]]);
  });
  it("classifica o motivo de cada pulado", () => {
    const r = particionarLancaveis(sel, statusDe, dataDe);
    expect(r.pulados.map((p) => [p.item.id, p.motivo])).toEqual([
      ["b", "sem_data"], ["c", "sem_data"], ["d", "ja_lancado"], ["e", "sem_requisito"],
    ]);
  });
  it("já lançado nunca é re-lançado mesmo com data; lista vazia = nada", () => {
    expect(particionarLancaveis([{ id: "x", st: "lancado", data: "2026-01-01" }], statusDe, dataDe).elegiveis).toEqual([]);
    expect(particionarLancaveis([], statusDe, dataDe)).toEqual({ elegiveis: [], pulados: [] });
  });
});

describe("textoAvisoLancarPulados", () => {
  it("sem pulados = null", () => expect(textoAvisoLancarPulados([], true)).toBeNull());
  it("resume por motivo, com CQ só se a loja tem Produção", () => {
    const p = [{ motivo: "sem_requisito" as const }, { motivo: "sem_data" as const }, { motivo: "ja_lancado" as const }];
    expect(textoAvisoLancarPulados(p, true)).toBe("3 produtos não são elegíveis para lançar (1 sem CQ liberado / mão de obra aprovada; 1 sem data de lançamento real; 1 já lançado).");
    expect(textoAvisoLancarPulados([{ motivo: "sem_requisito" }], false)).toBe("1 produto não é elegível para lançar (1 sem mão de obra aprovada).");
  });
});

describe("aplicarDataLancamentoNoPatch (Definir em massa)", () => {
  it("flag desligado NUNCA toca data_lancamento, mesmo com data digitada ou vazia", () => {
    const a: Record<string, unknown> = { status_planejamento: "x" };
    aplicarDataLancamentoNoPatch(a, false, "");
    aplicarDataLancamentoNoPatch(a, false, "2026-12-10");
    expect("data_lancamento" in a).toBe(false);
    expect(Object.keys(a)).toEqual(["status_planejamento"]);
  });
  it("flag ligado define a data", () => {
    const p: Record<string, unknown> = {};
    aplicarDataLancamentoNoPatch(p, true, "2026-12-10");
    expect(p.data_lancamento).toBe("2026-12-10");
  });
  it("flag ligado + vazio LIMPA (null)", () => {
    const p: Record<string, unknown> = {};
    aplicarDataLancamentoNoPatch(p, true, "");
    expect(p).toEqual({ data_lancamento: null });
  });
});
