// Anti-drift da normalização de nome da Importação: roda CADA caso da fixture no SQL `public._import_nome_norm`
// (a referência) e compara com o espelho TS `normNomeImport` e com o `esperado` da fixture. Só SELECT, só cópia local.
// Mexeu na regra → mexe no SQL, no TS (src/lib/import/nome-norm.ts) e na fixture (tests/fixtures/import-nome-norm-casos.ts).
import { describe, it, expect } from "vitest";
import { hasDb, ehBancoLocal, withTx, um } from "./db";
import { normNomeImport } from "../../src/lib/import/nome-norm";
import { CASOS_NOME_NORM } from "../fixtures/import-nome-norm-casos";

const RODA = hasDb && ehBancoLocal();

describe.skipIf(!RODA)("normNomeImport ≡ SQL _import_nome_norm (anti-drift)", () => {
  for (const c of CASOS_NOME_NORM) {
    it(c.nome, async () => {
      await withTx(async (cx) => {
        const r = await um<{ r: string }>(cx, "SELECT public._import_nome_norm($1) AS r", [c.entrada]);
        expect(r.r).toBe(c.esperado);
        expect(normNomeImport(c.entrada)).toBe(r.r);
      });
    });
  }

  it("varredura: cada code point do BMP (entre 'a' e 'b') dá o mesmo no SQL e no TS", async () => {
    await withTx(async (cx) => {
      const cps: number[] = [];
      for (let i = 1; i < 0x10000; i++) if (i < 0xd800 || i > 0xdfff) cps.push(i);
      const entradas = cps.map((i) => "a" + String.fromCodePoint(i) + "b");
      const { rows } = await cx.query(
        "SELECT ord, public._import_nome_norm(t) AS r FROM unnest($1::text[]) WITH ORDINALITY AS u(t, ord) ORDER BY ord",
        [entradas],
      );
      const divergentes: string[] = [];
      rows.forEach((row: { r: string }, i: number) => {
        const ts = normNomeImport(entradas[i]);
        if (ts !== row.r) divergentes.push(`U+${cps[i].toString(16)}: sql=${JSON.stringify(row.r)} ts=${JSON.stringify(ts)}`);
      });
      // Tolerado e documentado (src/lib/import/nome-norm.ts): letras de versões novas do Unicode que o JS
      // conhece e o PG da cópia não (lower). Qualquer outra divergência (espaço, acento) é drift.
      const toleradas = divergentes.filter((d) => /^U\+(1c89|a7cb|a7cc|a7ce|a7d2|a7d4|a7da|a7dc):/.test(d));
      expect(divergentes.filter((d) => !toleradas.includes(d))).toEqual([]);
    });
  }, 60_000);
});
