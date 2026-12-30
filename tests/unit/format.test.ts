import { describe, it, expect } from "vitest";
import { fmtNum, brl, brlOuTraco, fmtNumEdit, fmtOuVazio } from "@/lib/format";

// Normaliza o espaço (toLocaleString de moeda usa NBSP entre "R$" e o número).
const norm = (s: string) => s.replace(/ /g, " ");

describe("format — fmtNum (pt-BR, sempre 2 casas)", () => {
  it("sempre 2 casas decimais", () => {
    expect(fmtNum(3.8)).toBe("3,80");
    expect(fmtNum(0)).toBe("0,00");
  });
  it("milhar com ponto, decimal com vírgula", () => {
    expect(fmtNum(1234.5)).toBe("1.234,50");
  });
  it("vazio/null/NaN → 0,00", () => {
    expect(fmtNum("")).toBe("0,00");
    expect(fmtNum(null)).toBe("0,00");
    expect(fmtNum(undefined)).toBe("0,00");
    expect(fmtNum("abc")).toBe("0,00");
  });
  it("aceita string numérica", () => {
    expect(fmtNum("1234.5")).toBe("1.234,50");
  });
});

describe("format — brl (moeda)", () => {
  it("formata R$ pt-BR", () => {
    expect(norm(brl(1234.5))).toBe("R$ 1.234,50");
    expect(norm(brl(0))).toBe("R$ 0,00");
  });
  it("null vira zero", () => {
    expect(norm(brl(null))).toBe("R$ 0,00");
  });
});

// Placeholders claros (T4): valor VAZIO (nunca preenchido) sai "—"; zero GRAVADO continua "R$ 0,00". Só `brlOuTraco` muda de comportamento:
// `brl`, `fmtNum` (e os `fmtMoney` locais) seguem como sempre, porque a maioria das telas depende do zero.
describe("format — brlOuTraco (vazio sai '—', número sai como o brl)", () => {
  it("null / undefined / '' / NaN → '—'", () => {
    expect(brlOuTraco(null)).toBe("—");
    expect(brlOuTraco(undefined)).toBe("—");
    expect(brlOuTraco("")).toBe("—");
    expect(brlOuTraco(NaN)).toBe("—");
    expect(brlOuTraco("abc")).toBe("—");
    expect(brlOuTraco("   ")).toBe("—");
  });
  it("0 gravado continua 'R$ 0,00' (inclusive a string '0' e o -0)", () => {
    expect(brlOuTraco(0)).toBe(brl(0));
    expect(norm(brlOuTraco(0))).toBe("R$ 0,00");
    expect(brlOuTraco("0")).toBe(brl(0));
    expect(brlOuTraco(-0)).toBe(brl(-0));
  });
  it("número e string numérica saem como o brl", () => {
    expect(brlOuTraco(12.5)).toBe(brl(12.5));
    expect(norm(brlOuTraco(1234.5))).toBe("R$ 1.234,50");
    expect(brlOuTraco("12.5")).toBe(brl(12.5));
    expect(brlOuTraco(-3)).toBe(brl(-3));
  });
  it("brl, fmtNum e fmtOuVazio NÃO mudaram: o vazio deles continua como hoje", () => {
    expect(norm(brl(null))).toBe("R$ 0,00");
    expect(norm(brl(undefined))).toBe("R$ 0,00");
    expect(fmtNum(null)).toBe("0,00");
    expect(fmtNum("")).toBe("0,00");
    expect(fmtOuVazio(null)).toBe("");
  });
});

describe("format — fmtNumEdit (até 4 casas, vazio preserva vazio)", () => {
  it("mínimo 2 casas", () => {
    expect(fmtNumEdit(3.8)).toBe("3,80");
  });
  it("preserva precisão alta (até 4 casas)", () => {
    expect(fmtNumEdit(0.1234)).toBe("0,1234");
  });
  it("vazio continua vazio (não vira 0)", () => {
    expect(fmtNumEdit("")).toBe("");
    expect(fmtNumEdit(null)).toBe("");
    expect(fmtNumEdit(undefined)).toBe("");
  });
});

// Fichas impressas (loss-geral T16): "a enviar" que ninguém conferiu sai em BRANCO; 0 sai "0,00" (a pessoa conferiu: não vai nada).
describe("format — fmtOuVazio (vazio sai em branco, 0 sai 0,00)", () => {
  it("null/undefined → '' (NÃO '0,00', como o fmtNum faria)", () => {
    expect(fmtOuVazio(null)).toBe("");
    expect(fmtOuVazio(undefined)).toBe("");
    expect(fmtNum(null)).toBe("0,00");
  });
  it("0 é conferido: sai '0,00'", () => {
    expect(fmtOuVazio(0)).toBe("0,00");
  });
  it("número sai como o fmtNum (2 casas, vírgula, milhar com ponto)", () => {
    expect(fmtOuVazio(164.32)).toBe("164,32");
    expect(fmtOuVazio(1234.5)).toBe("1.234,50");
    expect(fmtOuVazio("7")).toBe("7,00");
  });
  it("texto vazio também é vazio", () => {
    expect(fmtOuVazio("")).toBe("");
  });
});
