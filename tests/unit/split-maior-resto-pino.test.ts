// E1 — delta da sobra (§13.1), D4: PINO do `splitMaiorResto` (src/lib/produto-acabado.ts). A conta nova da sobra mora em `destrincharGrade`; o MAIOR RESTO fica byte a byte
// igual (PA/PI, estoque, Direcionamento, `_e1_dist_refazer`, correção A, distribuição por loja seguem nele) — o espelho SQL `_split_maior_resto` tem md5 29e39014 e não muda.
// Mexer no TRECHO abaixo exige mexer no SQL, na fixture e neste valor, de propósito. O trecho vai de `export function splitMaiorResto` até o 1º `\n}\n`.
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** md5 do TRECHO de `splitMaiorResto` no HEAD de 16/dez (fixado com `git diff 55089571 -- src/lib/produto-acabado.ts` VAZIO: o arquivo inteiro está como no commit 55089571). */
const MD5_SPLIT_MAIOR_RESTO = "374a43021d0eaddfdeba1b47e69396e1";

const fonte = readFileSync(resolve(__dirname, "../../src/lib/produto-acabado.ts"), "utf8");

function trecho(src: string): string {
  const ini = src.indexOf("export function splitMaiorResto");
  if (ini < 0) return "";
  const fim = src.indexOf("\n}\n", ini);
  return fim < 0 ? "" : src.slice(ini, fim + 3);
}

describe("splitMaiorResto — pino do trecho (a conta do maior resto NÃO muda com a sobra)", () => {
  it("o trecho existe e termina na chave de fechamento da função", () => {
    const t = trecho(fonte);
    expect(t.startsWith("export function splitMaiorResto(total: number, pesos: Record<string, number>): Record<string, number> {")).toBe(true);
    expect(t.endsWith("\n}\n")).toBe(true);
    expect(t.split("\n").length).toBeGreaterThan(40);
  });
  it("md5 do trecho = o do HEAD de 16/dez", () => {
    expect(createHash("md5").update(trecho(fonte)).digest("hex")).toBe(MD5_SPLIT_MAIOR_RESTO);
  });
});
