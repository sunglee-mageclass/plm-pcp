import { describe, it, expect } from "vitest";
import { normNomeImport } from "@/lib/import/nome-norm";
import { CASOS_NOME_NORM } from "../fixtures/import-nome-norm-casos";

describe("normNomeImport (espelho do SQL _import_nome_norm)", () => {
  it("a fixture tem pelo menos 25 casos", () => {
    expect(CASOS_NOME_NORM.length).toBeGreaterThanOrEqual(25);
  });

  for (const c of CASOS_NOME_NORM) {
    it(c.nome, () => {
      expect(normNomeImport(c.entrada)).toBe(c.esperado);
    });
  }

  it("null/undefined viram vazio (coalesce do SQL)", () => {
    expect(normNomeImport(null)).toBe("");
    expect(normNomeImport(undefined)).toBe("");
  });

  it("é idempotente", () => {
    for (const c of CASOS_NOME_NORM) {
      const uma = normNomeImport(c.entrada);
      expect(normNomeImport(uma)).toBe(uma);
    }
  });

  it("diferente do normalizeCat: junta espaços internos", () => {
    expect(normNomeImport("a   b")).toBe("a b");
  });
});
