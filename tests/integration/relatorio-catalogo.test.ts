// Catálogo do Relatório personalizável — anti-drift SQL == TS (Task 1). `_relatorio_catalogo()` (migration
// 20261125100000_relatorio_personalizavel.sql) tem EXECUTE revogado de PUBLIC/anon/authenticated: roda como postgres.
// SÓ na cópia local (Docker 54422), em txn revertida (withTx). Se a cópia ainda não tem a função, a migration é aplicada
// DENTRO da txn pelo harness (mig-txn, nunca \i).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { DIMENSOES, MEDIDAS } from "@/lib/relatorio/catalogo";
import { hasDb, withTx, comoUsuario, um, ehBancoLocal } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { catalogoRelatorioNoDepoisDoLancamento } from "./lanc-helpers"; // rótulo "Lançamento" da dimensão semana (20261230100000, passo 6b)

const LOCAL = ehBancoLocal();
const MIG = "supabase/migrations/20261125100000_relatorio_personalizavel.sql";
const SIG = "public._relatorio_catalogo()";

type Cat = {
  dimensoes: { key: string; rotulo: string; tipo: string; card: number }[];
  medidas: { key: string; rotulo: string; gate: string }[];
  filtros: string[];
};

async function viva(c: Client): Promise<void> {
  const tem = (await um<{ ok: boolean }>(c, `SELECT to_regprocedure('${SIG}') IS NOT NULL AS ok`)).ok;
  if (!tem) {
    try {
      await aplicarArquivo(c, MIG);
    } finally {
      // a migration faz SET LOCAL transaction_timeout (valeria para a txn INTEIRA do teste)
      await c.query("SET LOCAL transaction_timeout = 0");
      await c.query("SET LOCAL lock_timeout = '3s'");
    }
  }
  await catalogoRelatorioNoDepoisDoLancamento(c); // o rótulo de 'semana' no SQL só vira "Lançamento" com a migration do Lançamento
}

describe.skipIf(!hasDb || !LOCAL)("relatorio: catalogo SQL == TS", () => {
  it("catálogo SQL == TS (mesmas chaves, mesma ordem, mesmos rótulos/tipos/cards/gates)", async () => {
    await withTx(async (c) => {
      await viva(c);
      const cat = (await um<{ j: Cat }>(c, "select public._relatorio_catalogo() j")).j;
      expect(new Set(cat.dimensoes.map((d) => d.key))).toEqual(new Set(DIMENSOES.map((d) => d.key)));
      expect(new Set(cat.medidas.map((m) => m.key))).toEqual(new Set(MEDIDAS.map((m) => m.key)));
      expect(cat.dimensoes).toEqual(DIMENSOES.map((d) => ({ key: d.key, rotulo: d.rotulo, tipo: d.tipo, card: d.card })));
      expect(cat.medidas).toEqual(MEDIDAS.map((m) => ({ key: m.key, rotulo: m.rotulo, gate: m.gate })));
    });
  });

  it("lista os 13 filtros da spec (inclui tonalidades) e não expõe fragmentos SQL", async () => {
    await withTx(async (c) => {
      await viva(c);
      const cat = (await um<{ j: Cat }>(c, "select public._relatorio_catalogo() j")).j;
      expect(cat.filtros).toEqual([
        "periodo", "colecoes", "subcolecoes", "origens", "linhas", "grupos", "categorias", "estilistas",
        "etapas", "tonalidades", "lancado", "incluir_reprovados", "versoes",
      ]);
      for (const d of cat.dimensoes) expect(Object.keys(d).sort()).toEqual(["card", "key", "rotulo", "tipo"]);
      for (const m of cat.medidas) expect(Object.keys(m).sort()).toEqual(["gate", "key", "rotulo"]);
    });
  });

  it("EXECUTE revogado de anon/authenticated; só service_role", async () => {
    await withTx(async (c) => {
      await viva(c);
      const r = await um<{ anon: boolean; auth: boolean; svc: boolean }>(
        c,
        `select has_function_privilege('anon','${SIG}','EXECUTE') anon,
                has_function_privilege('authenticated','${SIG}','EXECUTE') auth,
                has_function_privilege('service_role','${SIG}','EXECUTE') svc`,
      );
      expect(r).toEqual({ anon: false, auth: false, svc: true });
      // logado como usuário comum, a chamada direta é negada
      await comoUsuario(c);
      await c.query("SET LOCAL ROLE authenticated");
      await c.query("SAVEPOINT s_neg");
      await expect(c.query("select public._relatorio_catalogo()")).rejects.toMatchObject({ code: "42501" });
      await c.query("ROLLBACK TO SAVEPOINT s_neg");
    });
  });
});
