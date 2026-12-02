/**
 * Preco compartilhado do conjunto - Task 1 (banco): tabela `conjunto_precos` + gatilho de limpeza de orfao (migration
 * 20261219140000). BEGIN...ROLLBACK, SO na copia local (a migration e aplicada DENTRO da txn pelo harness `aplicarArquivo` - sem
 * BEGIN/COMMIT, NUNCA \i). Pinos:
 *  - ACL: authenticated so SELECT (sem INSERT/UPDATE/DELETE/TRUNCATE), anon nada; escrita do cliente = 42501;
 *  - RLS: leitura so do proprio tenant; tenant_id preenchido pelo gatilho set_tenant_id; PK = 1 linha por conjunto;
 *  - GATILHO fn_conjunto_preco_limpa_orfao: a linha some quando o conjunto cai a < 2 membros por DELETE de modelo; permanece
 *    enquanto sobram >= 2; DELETE em lote (todos os membros no mesmo comando); modelo SEM conjunto nao mexe em nada; so o
 *    conjunto afetado e limpo; a funcao do gatilho nao e executavel pelo cliente;
 *  - a migration e idempotente e o `_down` remove gatilho + funcao + tabela.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, comoUsuario, um, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();
const MIG = "supabase/migrations/20261219140000_conjunto_precos.sql";
const DOWN = "supabase/rollback/20261219140000_conjunto_precos_down.sql";
const T = TENANT_TESTE;

async function prepara(c: Client): Promise<{ outroTenant: string }> {
  await aplicarArquivo(c, MIG);
  const outroTenant = (await um<{ id: string }>(c, "SELECT id FROM public.tenants WHERE id <> $1 LIMIT 1", [T])).id;
  return { outroTenant };
}

/** Roda `sql` como o PAPEL pedido (PostgREST) numa savepoint; devolve "PASSOU" ou "<code> <message>". Sempre desfaz. */
async function tenta(c: Client, sql: string, params: unknown[] = [], papel = "authenticated"): Promise<string> {
  await c.query("SAVEPOINT cp_t");
  await c.query(`SET LOCAL ROLE ${papel}`);
  try {
    await c.query(sql, params);
    return "PASSOU";
  } catch (e) {
    const er = e as { code?: string; message?: string };
    return `${er.code} ${er.message}`;
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT cp_t");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT cp_t");
  }
}

const novoConjunto = () => crypto.randomUUID();
async function modelo(c: Client, nome: string, conjunto: string | null, tenant = T): Promise<string> {
  return (
    await um<{ id: string }>(
      c,
      `INSERT INTO public.modelos (tenant_id, nome, origem, conjunto_id) VALUES ($1, $2, 'interno', $3) RETURNING id`,
      [tenant, nome, conjunto],
    )
  ).id;
}
const preco = (c: Client, conjunto: string, valor = 199.9, tenant = T) =>
  c.query(`INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco) VALUES ($1, $2, $3)`, [conjunto, tenant, valor]);
const linhas = async (c: Client, conjunto: string) =>
  Number((await um<{ n: string }>(c, `SELECT count(*) n FROM public.conjunto_precos WHERE conjunto_id = $1`, [conjunto])).n);
const apaga = (c: Client, ...ids: string[]) => c.query(`DELETE FROM public.modelos WHERE id = ANY($1::uuid[])`, [ids]);

describe.skipIf(!RODA)("Preco do conjunto T1 - tabela conjunto_precos", () => {
  it("a migration e idempotente (2a aplicacao nao falha) e o formato da tabela bate com o contrato", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await aplicarArquivo(c, MIG);
      const cols = await c.query(
        `SELECT column_name, data_type, is_nullable, column_default, numeric_precision, numeric_scale
           FROM information_schema.columns WHERE table_schema='public' AND table_name='conjunto_precos' ORDER BY column_name`,
      );
      const m = Object.fromEntries(cols.rows.map((r) => [r.column_name, r]));
      expect(Object.keys(m).sort()).toEqual(["conjunto_id", "created_at", "editado", "preco", "tenant_id", "updated_at"]);
      expect(m.conjunto_id.data_type).toBe("uuid");
      expect(m.tenant_id.is_nullable).toBe("NO");
      expect(m.preco.data_type).toBe("numeric");
      expect(m.preco.numeric_precision).toBe(12);
      expect(m.preco.numeric_scale).toBe(2);
      expect(m.preco.is_nullable).toBe("YES");
      expect(m.editado.is_nullable).toBe("NO");
      expect(String(m.editado.column_default)).toBe("false");
      // PK em conjunto_id e SEM nenhuma FK (conjunto_id e valor espalhado em modelos, nao PK de ninguem)
      const pk = await c.query(
        `SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum = ANY(i.indkey)
          WHERE i.indrelid='public.conjunto_precos'::regclass AND i.indisprimary`,
      );
      expect(pk.rows.map((r) => r.attname)).toEqual(["conjunto_id"]);
      const fk = await c.query(`SELECT count(*)::int n FROM pg_constraint WHERE conrelid='public.conjunto_precos'::regclass AND contype='f'`);
      expect(fk.rows[0].n).toBe(0);
      const idx = await c.query(`SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='conjunto_precos' AND indexdef ILIKE '%(tenant_id)%'`);
      expect(idx.rows.length).toBe(1);
    });
  });

  it("a tabela FECHA a escrita do cliente: authenticated so tem SELECT, anon nada (sem INSERT/UPDATE/DELETE/TRUNCATE)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const p = await um<Record<string, boolean>>(
        c,
        `SELECT has_table_privilege('authenticated','public.conjunto_precos','SELECT') a_sel,
                has_table_privilege('authenticated','public.conjunto_precos','INSERT') a_ins,
                has_table_privilege('authenticated','public.conjunto_precos','UPDATE') a_upd,
                has_table_privilege('authenticated','public.conjunto_precos','DELETE') a_del,
                has_table_privilege('authenticated','public.conjunto_precos','TRUNCATE') a_tru,
                has_table_privilege('anon','public.conjunto_precos','SELECT') n_sel,
                has_table_privilege('anon','public.conjunto_precos','INSERT') n_ins`,
      );
      expect(p).toEqual({ a_sel: true, a_ins: false, a_upd: false, a_del: false, a_tru: false, n_sel: false, n_ins: false });

      const cj = novoConjunto();
      await preco(c, cj); // preparacao como postgres
      await comoUsuario(c);
      // o cliente nao escreve por nenhuma via
      expect(await tenta(c, `INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco) VALUES (gen_random_uuid(), $1, 1)`, [T])).toMatch(/^42501 /);
      expect(await tenta(c, `UPDATE public.conjunto_precos SET preco = 1 WHERE conjunto_id = $1`, [cj])).toMatch(/^42501 /);
      expect(await tenta(c, `DELETE FROM public.conjunto_precos WHERE conjunto_id = $1`, [cj])).toMatch(/^42501 /);
      expect(await tenta(c, `TRUNCATE public.conjunto_precos`)).toMatch(/^42501 /);
      // anon nem le
      expect(await tenta(c, `SELECT 1 FROM public.conjunto_precos`, [], "anon")).toMatch(/^42501 /);
      // a linha continua intacta
      expect(await linhas(c, cj)).toBe(1);
    });
  });

  it("RLS: o cliente le so as linhas da propria loja (a de outra loja nao aparece)", async () => {
    await withTx(async (c) => {
      const { outroTenant } = await prepara(c);
      const meu = novoConjunto();
      const alheio = novoConjunto();
      await preco(c, meu, 10, T);
      await preco(c, alheio, 20, outroTenant);
      await comoUsuario(c);
      await c.query("SET LOCAL ROLE authenticated");
      const lidos = await c.query(`SELECT conjunto_id FROM public.conjunto_precos WHERE conjunto_id = ANY($1::uuid[])`, [[meu, alheio]]);
      await c.query("RESET ROLE");
      expect(lidos.rows.map((r) => r.conjunto_id)).toEqual([meu]);
    });
  });

  it("tenant_id nulo no INSERT e preenchido pelo gatilho set_tenant_id (JWT da Loja Teste); PK barra 2a linha do mesmo conjunto", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c);
      const cj = novoConjunto();
      await c.query(`INSERT INTO public.conjunto_precos (conjunto_id, preco) VALUES ($1, 5)`, [cj]); // como postgres, JWT da Loja Teste
      const r = await um<{ tenant_id: string; editado: boolean; criado: boolean }>(
        c,
        `SELECT tenant_id, editado, (created_at IS NOT NULL AND updated_at IS NOT NULL) criado FROM public.conjunto_precos WHERE conjunto_id = $1`,
        [cj],
      );
      expect(r.tenant_id).toBe(T);
      expect(r.editado).toBe(false);
      expect(r.criado).toBe(true);
      await c.query("SAVEPOINT pk");
      await expect(c.query(`INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco) VALUES ($1, $2, 6)`, [cj, T])).rejects.toMatchObject({ code: "23505" });
      await c.query("ROLLBACK TO SAVEPOINT pk");
    });
  });
});

describe.skipIf(!RODA)("Preco do conjunto T1 - gatilho fn_conjunto_preco_limpa_orfao", () => {
  it("a linha SOME quando o conjunto cai a < 2 membros por DELETE de modelo (e PERMANECE enquanto sobram >= 2)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cj = novoConjunto();
      const a = await modelo(c, "CP T1 A", cj);
      const b = await modelo(c, "CP T1 B", cj);
      const d = await modelo(c, "CP T1 C", cj);
      await preco(c, cj);
      expect(await linhas(c, cj)).toBe(1);

      await apaga(c, d); // sobram 2 -> conjunto ainda valido
      expect(await linhas(c, cj)).toBe(1);

      await apaga(c, b); // sobra 1 (< 2) -> orfao
      expect(await linhas(c, cj)).toBe(0);
      // o membro que sobrou segue vivo (so a linha de preco sai)
      expect(Number((await um<{ n: string }>(c, `SELECT count(*) n FROM public.modelos WHERE id = $1`, [a])).n)).toBe(1);
    });
  });

  it("conjunto de 2: excluir 1 membro limpa na hora; excluir TODOS no mesmo comando tambem", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const um2 = novoConjunto();
      const x = await modelo(c, "CP T1 X", um2);
      await modelo(c, "CP T1 Y", um2);
      await preco(c, um2);
      await apaga(c, x);
      expect(await linhas(c, um2)).toBe(0);

      const lote = novoConjunto();
      await modelo(c, "CP T1 L1", lote);
      await modelo(c, "CP T1 L2", lote);
      await preco(c, lote);
      await c.query(`DELETE FROM public.modelos WHERE conjunto_id = $1`, [lote]); // 2 de 2 no MESMO comando
      expect(await linhas(c, lote)).toBe(0);
    });
  });

  it("so o conjunto afetado e limpo; modelo SEM conjunto nao mexe em nenhuma linha de preco", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cA = novoConjunto();
      const cB = novoConjunto();
      const a1 = await modelo(c, "CP T1 A1", cA);
      await modelo(c, "CP T1 A2", cA);
      await modelo(c, "CP T1 B1", cB);
      await modelo(c, "CP T1 B2", cB);
      await preco(c, cA);
      await preco(c, cB);
      const solto = await modelo(c, "CP T1 solto", null);
      await apaga(c, solto);
      expect(await linhas(c, cA)).toBe(1);
      expect(await linhas(c, cB)).toBe(1);
      await apaga(c, a1);
      expect(await linhas(c, cA)).toBe(0);
      expect(await linhas(c, cB)).toBe(1); // B intacto
    });
  });

  it("o cliente que exclui o proprio modelo (RLS/RPC de cliente) tambem dispara a limpeza - gatilho DEFINER, funcao nao executavel pelo cliente", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cj = novoConjunto();
      const a = await modelo(c, "CP T1 R1", cj);
      await modelo(c, "CP T1 R2", cj);
      await preco(c, cj);
      const f = await um<{ definer: boolean; cfg: string[]; a: boolean; n: boolean }>(
        c,
        `SELECT prosecdef definer, proconfig cfg,
                has_function_privilege('authenticated','public.fn_conjunto_preco_limpa_orfao()','EXECUTE') a,
                has_function_privilege('anon','public.fn_conjunto_preco_limpa_orfao()','EXECUTE') n
           FROM pg_proc WHERE oid = 'public.fn_conjunto_preco_limpa_orfao()'::regprocedure`,
      );
      expect(f.definer).toBe(true);
      expect(f.cfg).toContain("search_path=public");
      expect(f.a).toBe(false);
      expect(f.n).toBe(false);
      // como authenticated NAO ha DELETE direto em conjunto_precos, mas o DELETE do gatilho (DEFINER) funciona
      await comoUsuario(c);
      await c.query("SET LOCAL ROLE authenticated");
      await c.query(`DELETE FROM public.modelos WHERE id = $1`, [a]);
      await c.query("RESET ROLE");
      expect(await linhas(c, cj)).toBe(0);
    });
  });
});

describe.skipIf(!RODA)("Preco do conjunto T1 - volta (_down)", () => {
  it("o _down remove gatilho + funcao + tabela (e e idempotente)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await aplicarArquivo(c, DOWN);
      await aplicarArquivo(c, DOWN);
      const r = await um<{ t: string | null; f: string | null; g: string }>(
        c,
        `SELECT to_regclass('public.conjunto_precos')::text t,
                to_regprocedure('public.fn_conjunto_preco_limpa_orfao()')::text f,
                (SELECT count(*) FROM pg_trigger WHERE tgname='trg_conjunto_preco_limpa_orfao' AND NOT tgisinternal)::text g`,
      );
      expect(r.t).toBeNull();
      expect(r.f).toBeNull();
      expect(r.g).toBe("0");
    });
  });
});
