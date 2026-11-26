import { describe, it, expect } from "vitest";
import { keywordsExibido, keywordsAoDigitar, keywordsAoSair } from "@/lib/keywords-produto";

describe("keywordsExibido", () => {
  it("o próprio do produto vence o padrão da loja", () => {
    expect(keywordsExibido("a, b", "loja")).toBe("a, b");
  });
  it("NULL herda o padrão da loja (ao vivo)", () => {
    expect(keywordsExibido(null, "moda, verão")).toBe("moda, verão");
  });
  it("sem próprio e sem padrão = vazio", () => {
    expect(keywordsExibido(null, null)).toBe("");
  });
  it("próprio vazio ('') NO RASCUNHO em edição é próprio (não herda) — a normalização para NULL é do onBlur/payload; '' vindo do BANCO já vira null em draftFromModeloRow", () => {
    expect(keywordsExibido("", "loja")).toBe("");
  });
});

describe("keywordsAoDigitar", () => {
  it("igual ao padrão da loja continua HERDADO (NULL)", () => {
    expect(keywordsAoDigitar("moda, verão", "moda, verão")).toBeNull();
  });
  it("diferente do padrão vira próprio", () => {
    expect(keywordsAoDigitar("moda, verão!", "moda, verão")).toBe("moda, verão!");
  });
  it("padrão da loja null: o digitado fica", () => {
    expect(keywordsAoDigitar("x", null)).toBe("x");
  });
});

describe("keywordsAoSair", () => {
  it("null continua null", () => {
    expect(keywordsAoSair(null, "loja")).toBeNull();
  });
  it("só espaços/vazio → NULL", () => {
    expect(keywordsAoSair("   ", "loja")).toBeNull();
    expect(keywordsAoSair("", null)).toBeNull();
  });
  it("aparado igual ao padrão da loja (aparado) → NULL (herda)", () => {
    expect(keywordsAoSair("  moda, verão ", "moda, verão")).toBeNull();
    expect(keywordsAoSair("moda", "  moda  ")).toBeNull();
  });
  it("aparado diferente do padrão → o aparado", () => {
    expect(keywordsAoSair("  a, b ", "moda")).toBe("a, b");
  });
  it("padrão da loja null: o aparado fica", () => {
    expect(keywordsAoSair(" x ", null)).toBe("x");
  });
});
