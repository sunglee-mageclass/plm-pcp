import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { destinoDuasLinhas } from "@/lib/direcionamento/destino-rotulo";

describe("destinoDuasLinhas — destino do romaneio sempre em 2 linhas", () => {
  it("nome simples: linha 1 = nome, linha 2 reservada (vazia)", () => {
    expect(destinoDuasLinhas("E-commerce")).toEqual(["E-commerce", ""]);
    expect(destinoDuasLinhas("Loja Moema")).toEqual(["Loja Moema", ""]);
    expect(destinoDuasLinhas("Grade Real")).toEqual(["Grade Real", ""]);
  });

  it("contagem numérica no fim vira a 2ª linha", () => {
    expect(destinoDuasLinhas("Lojas Físicas (3)")).toEqual(["Lojas Físicas", "(3)"]);
    expect(destinoDuasLinhas("Lojas Físicas(12)")).toEqual(["Lojas Físicas", "(12)"]);
    expect(destinoDuasLinhas("  Lojas Físicas   (3)  ")).toEqual(["Lojas Físicas", "(3)"]);
  });

  it("parêntese que NÃO é contagem numérica fica no nome", () => {
    expect(destinoDuasLinhas("Loja (Centro)")).toEqual(["Loja (Centro)", ""]);
    expect(destinoDuasLinhas("Loja (3) Centro")).toEqual(["Loja (3) Centro", ""]);
  });

  it("vazio/undefined/só espaços não quebram", () => {
    expect(destinoDuasLinhas("")).toEqual(["", ""]);
    expect(destinoDuasLinhas(undefined)).toEqual(["", ""]);
    expect(destinoDuasLinhas(null)).toEqual(["", ""]);
    expect(destinoDuasLinhas("   ")).toEqual(["", ""]);
  });

  it("nome que é só '(3)' não vira linha 1 vazia", () => {
    expect(destinoDuasLinhas("(3)")).toEqual(["(3)", ""]);
  });
});

describe("RomaneioDirecionamento — destino em 2 linhas (anti-drift de fonte)", () => {
  const fonte = readFileSync(resolve(__dirname, "../../src/components/producao/RomaneioDirecionamento.tsx"), "utf8");

  it("usa o helper e reserva a altura de 2 linhas em TODAS as linhas da tabela", () => {
    expect(fonte).toContain("destinoDuasLinhas");
    expect(fonte).toMatch(/minHeight:\s*"2\.5em"/);
  });
  it("a linha vazia é preservada por espaço inseparável (senão a altura colapsa)", () => {
    expect(fonte).toContain("String.fromCharCode(160)");
    expect(fonte).toMatch(/linha1 \|\| NBSP/);
  });
});
