// Catálogo do Relatório personalizável — anti-drift SQL == TS (Task 1). `_relatorio_catalogo()` (migration
// 20261125100000_relatorio_personalizavel.sql) tem EXECUTE revogado de PUBLIC/anon/authenticated: roda como postgres.
// SÓ na cópia local (Docker 54422), em txn revertida (withTx). Se a cópia ainda não tem a função, a migration é aplicada
// DENTRO da txn pelo harness (mig-txn, nunca \i).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { DIMENSOES, MEDIDAS } from "@/lib/relatorio/catalogo";
import { hasDb, withTx, comoUsuario, um, ehBancoLocal } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const LOCAL = ehBancoLocal();
const MIG = "supabase/migrations/20261125100000_relatorio_personalizavel.sql";
// Lançamento configurável (20261230100000, passo 6b): troca SÓ o rótulo da dimensão 'semana' ("Semana" → "Lançamento") neste catálogo; o espelho TS
// (DIMENSOES.semana.rotulo) já é o novo. A cópia local pode ainda não ter essa migration: o teste aplica SÓ o bloco do catálogo dela (um CREATE OR
// REPLACE de função, sem a trava de auth/storage da tabela/policy da migration inteira) — o texto vem do ARQUIVO da migration (é ele que é provado).
const MIG_LANC = "supabase/migrations/20261230100000_lancamento_opcoes.sql";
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
  await catalogoNoDepoisDoLancamento(c);
}

/** O bloco `EXECUTE $sql$ … $sql$` do passo 6b da migration do Lançamento (o CREATE OR REPLACE do catálogo no DEPOIS). */
function blocoCatalogoLancamento(): string {
  const raiz = fileURLToPath(new URL("../../", import.meta.url));
  const sql = readFileSync(raiz + MIG_LANC, "utf8");
  const m = /DO \$cat\$[\s\S]*?EXECUTE \$sql\$\n([\s\S]*?)\n    \$sql\$;/.exec(sql);
  if (!m) throw new Error("passo 6b (catalogo do Relatorio) nao encontrado em " + MIG_LANC);
  return m[1];
}

async function catalogoNoDepoisDoLancamento(c: Client): Promise<void> {
  const j = (await um<{ j: Cat }>(c, "select public._relatorio_catalogo() j")).j;
  if (j.dimensoes.find((d) => d.key === "semana")?.rotulo === "Lançamento") return;
  await c.query(blocoCatalogoLancamento());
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

  it("lista os 12 filtros da spec e não expõe fragmentos SQL", async () => {
    await withTx(async (c) => {
      await viva(c);
      const cat = (await um<{ j: Cat }>(c, "select public._relatorio_catalogo() j")).j;
      expect(cat.filtros).toEqual([
        "periodo", "colecoes", "subcolecoes", "origens", "linhas", "grupos", "categorias", "estilistas",
        "etapas", "lancado", "incluir_reprovados", "versoes",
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
