/**
 * Reforma do Direcionamento — T1b (banco): `reset_loja` (-> `_wipe_tenant_core`) ZERA as 2 colunas de regra de `tenant_config`
 * (`direcionamento_regras` -> '[]', `direcionamento_leitura` -> '{}'). Elas guardam uuids de `lojas_direcionamento` SEM FK; o wipe
 * apaga essas lojas e o `_seed_tenant_defaults` as recria com uuid novo, então sem a limpeza as regras ficariam órfãs.
 * supabase/migrations/20261224110000_direcionamento_reset_limpa_regras.sql + inverso em supabase/rollback/.
 *
 * Tudo em BEGIN…ROLLBACK (withTx) e SÓ na cópia local. A migration é aplicada ANTES, FORA da txn, por
 * `psql -v ON_ERROR_STOP=1 -f` (nunca `\i` dentro de txn de teste — o COMMIT do arquivo vazaria). Este arquivo só LÊ o estado vivo;
 * o 1º caso confirma que a migration está aplicada (com mensagem clara se não estiver).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, um, comoUsuario, semUsuario, ehBancoLocal, TENANT_TESTE } from "./db";

const T = TENANT_TESTE;

async function lojasIds(c: Client, tenant: string): Promise<string[]> {
  return (await c.query("SELECT id FROM public.lojas_direcionamento WHERE tenant_id = $1 ORDER BY created_at, id", [tenant])).rows.map((r) => r.id as string);
}
async function cfg(c: Client, tenant: string): Promise<{ direcionamento_regras: unknown; direcionamento_leitura: unknown } | null> {
  const r = await c.query("SELECT direcionamento_regras, direcionamento_leitura FROM public.tenant_config WHERE tenant_id = $1", [tenant]);
  return r.rows[0] ?? null;
}
/** Grava regras + leitura CRUAS (sem claims: passa direto) apontando para as lojas atuais da loja. */
async function gravaRegras(c: Client, tenant: string, lojas: string[]): Promise<void> {
  await c.query("UPDATE public.tenant_config SET direcionamento_regras = $2::jsonb, direcionamento_leitura = $3::jsonb WHERE tenant_id = $1", [
    tenant,
    JSON.stringify([{ tipo: "minimo", lojas, params: { min: 8 } }]),
    JSON.stringify({ margem: 4, limiar: 0.5, opcao4x: true }),
  ]);
}

describe.skipIf(!hasDb || !ehBancoLocal())("reset_loja zera direcionamento_regras/_leitura (cópia local, txn revertida)", () => {
  it("migration aplicada: _wipe_tenant_core já cita as 2 colunas", async () => {
    await withTx(async (c) => {
      const r = await um<{ n: boolean }>(
        c,
        `SELECT pg_get_functiondef('public._wipe_tenant_core(uuid,boolean)'::regprocedure) ~ 'direcionamento_regras' AS n`,
      );
      expect(r.n, "aplique a migration na cópia: psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261224110000_direcionamento_reset_limpa_regras.sql").toBe(true);
    });
  });

  it("reset_loja (super admin): as 2 colunas voltam a []/{}; a linha de tenant_config é mantida; as regras antigas não apontam mais para loja viva", async () => {
    await withTx(async (c) => {
      const antes = await lojasIds(c, T);
      expect(antes.length, "a Loja Teste precisa de lojas do Direcionamento na cópia").toBeGreaterThan(0);
      await gravaRegras(c, T, antes);
      expect((await cfg(c, T))?.direcionamento_regras).toEqual([{ tipo: "minimo", lojas: antes, params: { min: 8 } }]);

      await comoUsuario(c); // USER_TESTE = super admin (reset_loja é super-only)
      await c.query("SELECT public.reset_loja($1)", [T]);

      const depois = await cfg(c, T);
      expect(depois, "tenant_config da loja resetada continua existindo").not.toBeNull();
      expect(depois!.direcionamento_regras).toEqual([]);
      expect(depois!.direcionamento_leitura).toEqual({});
      // o seed recriou as lojas com uuid NOVO: o que estava na regra antiga seria órfão
      const novas = await lojasIds(c, T);
      expect(novas.length).toBeGreaterThan(0);
      for (const id of antes) expect(novas, "uuid antigo não pode sobreviver ao reset").not.toContain(id);
    });
  });

  it("_wipe_tenant_core direto (sem claims): zera SÓ a loja resetada; a regra de outra loja fica intacta", async () => {
    await withTx(async (c) => {
      const outra = (
        await c.query(
          `SELECT tc.tenant_id FROM public.tenant_config tc
            WHERE tc.tenant_id <> $1 AND EXISTS (SELECT 1 FROM public.lojas_direcionamento l WHERE l.tenant_id = tc.tenant_id)
            ORDER BY tc.tenant_id LIMIT 1`,
          [T],
        )
      ).rows[0]?.tenant_id as string | undefined;
      expect(outra, "a cópia precisa de OUTRA loja com config e lojas do Direcionamento").toBeTruthy();
      await gravaRegras(c, T, await lojasIds(c, T));
      await gravaRegras(c, outra!, await lojasIds(c, outra!));
      const outraAntes = await cfg(c, outra!);

      await semUsuario(c);
      await c.query("SELECT public._wipe_tenant_core($1, false)", [T]);

      expect(await cfg(c, T)).toEqual({ direcionamento_regras: [], direcionamento_leitura: {} });
      expect(await cfg(c, outra!)).toEqual(outraAntes);
    });
  });

  it("_wipe_tenant_core com _full=true (excluir loja): não quebra e a linha de tenant_config some (o UPDATE é inócuo)", async () => {
    await withTx(async (c) => {
      await gravaRegras(c, T, await lojasIds(c, T));
      await semUsuario(c);
      await c.query("SELECT public._wipe_tenant_core($1, true)", [T]);
      expect(await cfg(c, T)).toBeNull();
    });
  });
});
