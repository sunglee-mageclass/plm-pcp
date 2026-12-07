/**
 * Markup Avançado — T1 (banco): coluna `tenant_config.markup_modo` + o modo entra em `salvar_config_loja`
 * (compare-and-set POR COLUNA). supabase/migrations/20261222100000_markup_modo.sql + inverso em supabase/rollback/.
 *
 * Tudo em BEGIN…ROLLBACK (withTx) e SÓ na cópia local (exigeBancoLocal): o teste aplica a migration DENTRO da txn
 * (sem as 2 travas SET LOCAL, cujo transaction_timeout de 30 s derrubaria a conexão do teste; o bloco de ADD COLUMN
 * é no-op porque a coluna já existe na cópia). NUNCA `\i`. Espelha o config-loja-salvar.test.ts.
 */
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, um, comoUsuario, ehBancoLocal, TENANT_TESTE } from "./db";
import { aplicarSql, exigeBancoLocal } from "./mig-txn";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261222100000_markup_modo.sql";
const T = TENANT_TESTE;
const CHAMA = "SELECT public.salvar_config_loja($1::uuid, $2::jsonb, $3::jsonb, $4::boolean) AS r";

const ler = (rel: string) => readFileSync(ROOT + rel, "utf8");
const RE_TRAVAS = /^SET LOCAL (lock_timeout|transaction_timeout) = '[^']*';$/gm;
function semTravas(sql: string): string {
  return sql.replace(RE_TRAVAS, "-- [teste] trava do arquivo removida (a txn do teste tem as suas)");
}
async function aplica(c: Client): Promise<void> {
  await aplicarSql(c, semTravas(ler(MIG)), MIG);
}
// md5 de salvar_config_loja que a guarda desta migration aceita (ANTES e DEPOIS). Com uma migration POSTERIOR viva por cima (ex.: Reforma
// do Direcionamento T1, 20261224100000: b8a42330…) a guarda recusaria o re-aplicar — o estado vivo é um SUPERCONJUNTO deste contrato, então
// só se confere (os casos abaixo valem igual), sem aplicar.
const MD5_ACEITOS_PELA_MIGRATION = ["08382539bfa5f7429ee1fd61f6032d0a", "ecf40291418729dec648b0e739ec85a9"];
async function prepara(c: Client): Promise<void> {
  exigeBancoLocal();
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL statement_timeout = '60s'");
  const vivo = (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))) AS m")).m;
  if (vivo && MD5_ACEITOS_PELA_MIGRATION.includes(vivo)) await aplica(c);
}

type Erro = { code?: string; message: string; detail?: string };
async function tenta(c: Client, sql: string, params: any[] = []): Promise<{ erro: Erro | null; rows: any[] }> {
  await c.query("SAVEPOINT t_mk");
  try {
    const r = await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT t_mk");
    return { erro: null, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT t_mk");
    return { erro: { code: e.code, message: e.message, detail: e.detail }, rows: [] };
  }
}
async function salvar(c: Client, mud: object, base: object, chave: boolean | null = null) {
  return tenta(c, CHAMA, [T, JSON.stringify(mud), JSON.stringify(base), chave]);
}
async function linha(c: Client): Promise<Record<string, any>> {
  return (await um<{ j: Record<string, any> }>(c, "SELECT to_jsonb(tc) AS j FROM public.tenant_config tc WHERE tc.tenant_id = $1", [T])).j;
}

describe.skipIf(!hasDb || !ehBancoLocal())("markup_modo — coluna + salvar_config_loja (cópia local, txn revertida)", () => {
  it("coluna existe: text NOT NULL default 'simples' + CHECK ('simples','avancado')", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const col = await um<{ tipo: string; nn: boolean; def: string | null }>(
        c,
        `SELECT format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS nn, pg_get_expr(d.adbin, d.adrelid) AS def
           FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
          WHERE a.attrelid = 'public.tenant_config'::regclass AND a.attname = 'markup_modo' AND NOT a.attisdropped`,
      );
      expect(col.tipo).toBe("text");
      expect(col.nn).toBe(true);
      expect(col.def).toBe("'simples'::text");
      const chk = await um<{ def: string }>(
        c,
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
          WHERE conrelid = 'public.tenant_config'::regclass AND conname = 'tenant_config_markup_modo_chk'`,
      );
      expect(chk.def).toMatch(/markup_modo/);
      expect(chk.def).toMatch(/'simples'/);
      expect(chk.def).toMatch(/'avancado'/);
    });
  });

  it("default é 'simples' numa loja sem linha de config", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await c.query("DELETE FROM public.tenant_config WHERE tenant_id = $1", [T]);
      await c.query("INSERT INTO public.tenant_config (tenant_id) VALUES ($1)", [T]);
      expect((await linha(c)).markup_modo).toBe("simples");
    });
  });

  it("grava markup_modo='avancado' (CAS por coluna); retorno só da coluna gravada", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c);
      const antes = await linha(c);
      const { erro, rows } = await salvar(c, { markup_modo: "avancado" }, { markup_modo: antes.markup_modo ?? null });
      expect(erro).toBeNull();
      expect(rows[0].r).toEqual({ gravadas: ["markup_modo"], valores: { markup_modo: "avancado" }, refs_reveladas: 0, refs_travadas_integracao: 0 });
      expect((await linha(c)).markup_modo).toBe("avancado");
      // só a coluna enviada mudou
      const depois = await linha(c);
      const { markup_modo: _a, ...restoA } = antes;
      const { markup_modo: _d, ...restoD } = depois;
      expect(restoD).toEqual(restoA);
    });
  });

  it("volta a 'simples' também grava", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c);
      await c.query("UPDATE public.tenant_config SET markup_modo = 'avancado' WHERE tenant_id = $1", [T]);
      const { erro, rows } = await salvar(c, { markup_modo: "simples" }, { markup_modo: "avancado" });
      expect(erro).toBeNull();
      expect(rows[0].r.valores).toEqual({ markup_modo: "simples" });
      expect((await linha(c)).markup_modo).toBe("simples");
    });
  });

  it("valor inválido → P0001 'Modo de markup inválido' (ASCII no prefixo); nada gravado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c);
      const antes = await linha(c);
      for (const v of ["caixa", "", "SIMPLES", null]) {
        const { erro } = await salvar(c, { markup_modo: v }, { markup_modo: antes.markup_modo ?? null });
        expect(erro?.code, JSON.stringify(v)).toBe("P0001");
        expect(erro?.message, JSON.stringify(v)).toContain("Modo de markup inválido");
      }
      // tipo errado (número) também recusa
      const nNum = await tenta(c, CHAMA, [T, JSON.stringify({ markup_modo: 3 }), JSON.stringify({ markup_modo: null }), null]);
      expect(nNum.erro?.code).toBe("P0001");
      expect((await linha(c)).markup_modo).toBe(antes.markup_modo);
    });
  });

  it("CHECK do banco barra valor cru fora do domínio (defesa em profundidade)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const { erro } = await tenta(c, "UPDATE public.tenant_config SET markup_modo = 'xpto' WHERE tenant_id = $1", [T]);
      expect(erro?.code).toBe("23514"); // check_violation
    });
  });

  it("base velha → P0409 conflito_versao (DETAIL markup_modo, ASCII); nada gravado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c);
      const carregado = await linha(c); // 'simples'
      // outra pessoa mudou para 'avancado' depois da carga
      await c.query("UPDATE public.tenant_config SET markup_modo = 'avancado' WHERE tenant_id = $1", [T]);
      const servidor = await linha(c);
      // eu quero 'simples' (= o que carreguei), mas o servidor já está 'avancado' ≠ base → conflito
      const { erro } = await salvar(c, { markup_modo: "simples" }, { markup_modo: carregado.markup_modo ?? null });
      expect(erro?.code).toBe("P0409");
      expect(erro?.message).toBe("conflito_versao: config_loja");
      expect(erro?.detail).toBe("markup_modo");
      expect(/^[\x20-\x7E]*$/.test(erro!.detail!)).toBe(true);
      expect(await linha(c)).toEqual(servidor);
    });
  });
});
