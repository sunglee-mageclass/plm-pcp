import { describe, it, expect } from "vitest";
import { aplicarMarcacao, todasMarcadas } from "@/components/exportar/marcar-colunas";

describe("aplicarMarcacao", () => {
  it("marca o alvo sem duplicar e preserva as demais", () => {
    expect(aplicarMarcacao(["a", "b"], ["b", "c", "d"], true)).toEqual(["a", "b", "c", "d"]);
  });
  it("desmarca só o alvo e preserva as outras", () => {
    expect(aplicarMarcacao(["a", "b", "c"], ["b", "x"], false)).toEqual(["a", "c"]);
  });
  it("alvo vazio é no-op (marcar e desmarcar)", () => {
    expect(aplicarMarcacao(["a", "b"], [], true)).toEqual(["a", "b"]);
    expect(aplicarMarcacao(["a", "b"], [], false)).toEqual(["a", "b"]);
  });
  it("não muta a entrada", () => {
    const sel = ["a"];
    aplicarMarcacao(sel, ["b"], true);
    aplicarMarcacao(sel, ["a"], false);
    expect(sel).toEqual(["a"]);
  });
  it("marcar duas vezes é idempotente", () => {
    const uma = aplicarMarcacao(["a"], ["b", "c"], true);
    expect(aplicarMarcacao(uma, ["b", "c"], true)).toEqual(uma);
  });
});

describe("todasMarcadas", () => {
  it("true quando todas as keys do alvo estão marcadas", () => {
    expect(todasMarcadas(["a", "b", "c"], ["a", "c"])).toBe(true);
  });
  it("false se falta uma", () => {
    expect(todasMarcadas(["a", "b"], ["a", "c"])).toBe(false);
  });
  it("false com alvo vazio", () => {
    expect(todasMarcadas(["a"], [])).toBe(false);
    expect(todasMarcadas([], [])).toBe(false);
  });
});
