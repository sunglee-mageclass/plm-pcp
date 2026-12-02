/**
 * (Task 2 no fim do arquivo: RPCs conjunto_preco / conjunto_definir_preco + limpeza na dissolucao - migration 20261219150000.)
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
import { hasDb, ehBancoLocal, withTx, comoUsuario, semUsuario, semJwt, um, TENANT_TESTE, USER_TESTE } from "./db";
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

// =====================================================================================================================================
// TASK 2 - RPCs conjunto_preco / conjunto_definir_preco + limpeza de conjunto_precos na dissolucao (conjunto_adicionar/_remover)
// Migration 20261219150000 (aplicada DENTRO da txn pelo harness; a T1 vem antes). Papel REAL `authenticated` nas chamadas.
// =====================================================================================================================================
const MIG2 = "supabase/migrations/20261219150000_conjunto_preco_rpcs.sql";
const DOWN2 = "supabase/rollback/20261219150000_conjunto_preco_rpcs_down.sql";
const PRECO_VENDA = "criacao_planejamento:preco_venda";
const PLANEJ = "criacao_planejamento";
const MD5_ADD_ANTES = "6d64744f031fe3f1bb91b108dde59b92";
const MD5_REM_ANTES = "6cc0cb5557d7947228a54a1875ecbdda";
const MD5_ADD_DEPOIS = "7a02eafbfae8bb613d9f5ebc6666dcd0";
const MD5_REM_DEPOIS = "e4ebc6f03de438761bf092dfa27f0c95";
const U_SEM = "c0a1e5c0-0000-4000-8000-0000000000c2"; // usuario comum SEM a permissao de preco de venda
const U_COM = "c0a1e5c0-0000-4000-8000-0000000000c3"; // usuario comum COM editar preco de venda + planejamento

type Res = { ok: true; rows: any[] } | { ok: false; code: string; msg: string };
const txt = (r: Res) => (r.ok ? "PASSOU" : `${r.code} ${r.msg}`);

async function prepara2(c: Client): Promise<{ outroTenant: string }> {
  const r = await prepara(c);
  await aplicarArquivo(c, MIG2);
  return r;
}
/** Usuario COMUM da Loja Teste com as paginas dadas (ver+editar; `editar=false` = so ver). Preparacao como postgres, sem JWT. */
async function usuarioComum(c: Client, uid: string, paginas: string[], editar = true): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'CP T2 comum', 'user')
       ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [uid, T, `${uid}@teste`],
    );
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
    await c.query(
      `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar)
       SELECT $1, $2, p, true, $4 FROM unnest($3::text[]) p`,
      [uid, T, paginas, editar],
    );
  });
}
async function jwt(c: Client, uid: string | null): Promise<void> {
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);
}
/** Roda `sql` como o papel PostgREST `role` com o JWT de `uid`, numa savepoint; erro volta a savepoint. */
async function como(c: Client, uid: string | null, sql: string, params: unknown[] = [], role = "authenticated"): Promise<Res> {
  await jwt(c, uid);
  await c.query("SAVEPOINT cp2");
  try {
    await c.query(`SET LOCAL ROLE ${role}`);
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT cp2");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT cp2");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT cp2");
    const er = e as { code?: string; message?: string };
    return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}
const lePreco = async (c: Client, uid: string | null, conjunto: string) => {
  const r = await como(c, uid, `SELECT public.conjunto_preco($1) AS v`, [conjunto]);
  if (!r.ok) throw new Error(`conjunto_preco falhou: ${r.code} ${r.msg}`);
  return r.rows[0].v as null | { preco_efetivo: number; soma: number; editado: boolean; membros_sem_preco: string[] };
};
const definePreco = (c: Client, uid: string | null, conjunto: string, valor: number | null) =>
  como(c, uid, `SELECT public.conjunto_definir_preco($1, $2)`, [conjunto, valor]);
/** Modelo com preco_venda direto (preparacao como postgres SEM JWT: o gatilho do preco nao morde sem JWT). */
async function modeloP(c: Client, nome: string, conjunto: string | null, precoVenda: number | null, tenant = T): Promise<string> {
  await semUsuario(c);
  return (
    await um<{ id: string }>(
      c,
      `INSERT INTO public.modelos (tenant_id, nome, origem, conjunto_id, preco_venda) VALUES ($1, $2, 'interno', $3, $4) RETURNING id`,
      [tenant, nome, conjunto, precoVenda],
    )
  ).id;
}
const linhaPreco = async (c: Client, conjunto: string) =>
  (await c.query(`SELECT preco::float8 preco, editado FROM public.conjunto_precos WHERE conjunto_id = $1`, [conjunto])).rows[0] as
    | { preco: number; editado: boolean }
    | undefined;
const md5Fn = async (c: Client, sig: string) =>
  (await um<{ m: string | null }>(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) m`, [sig])).m;
const cjDe = async (c: Client, id: string) => (await um<{ c: string | null }>(c, `SELECT conjunto_id c FROM public.modelos WHERE id = $1`, [id])).c;

describe.skipIf(!RODA)("Preco do conjunto T2 - conjunto_definir_preco: portao (a MESMA permissao do preco de venda)", () => {
  it("sem a secao preco_venda -> 42501 preco_conjunto_sem_permissao (mesmo com a pagina do Planejamento); so VER tambem nao basta; com EDITAR grava", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      const cj = novoConjunto();
      await modeloP(c, "CP T2 g1", cj, 100);
      await modeloP(c, "CP T2 g2", cj, 50);
      await usuarioComum(c, U_SEM, [PLANEJ]);
      await usuarioComum(c, U_COM, [PLANEJ, PRECO_VENDA]);

      expect(txt(await definePreco(c, U_SEM, cj, 99))).toBe("42501 preco_conjunto_sem_permissao");
      expect(await linhaPreco(c, cj)).toBeUndefined();

      // so VER a secao de preco (pode_editar=false) nao basta
      await usuarioComum(c, U_SEM, [PLANEJ, PRECO_VENDA], false);
      // (a pagina do Planejamento tambem fica so-ver, mas o portao do preco e que decide)
      expect(txt(await definePreco(c, U_SEM, cj, 99))).toBe("42501 preco_conjunto_sem_permissao");
      expect(await linhaPreco(c, cj)).toBeUndefined();

      // com EDITAR preco_venda: grava
      expect(txt(await definePreco(c, U_COM, cj, 129.9))).toBe("PASSOU");
      expect(await linhaPreco(c, cj)).toEqual({ preco: 129.9, editado: true });
    });
  });

  it("super admin passa; sem login (JWT vazio) -> 42501 nao_autenticado; anon nao executa; modulo Criacao desligado -> 42501 modulo_desligado", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      const cj = novoConjunto();
      await modeloP(c, "CP T2 s1", cj, 10);
      await modeloP(c, "CP T2 s2", cj, 10);
      expect(txt(await definePreco(c, USER_TESTE, cj, 25))).toBe("PASSOU"); // super admin
      expect(await linhaPreco(c, cj)).toEqual({ preco: 25, editado: true });

      expect(txt(await definePreco(c, null, cj, 26))).toBe("42501 nao_autenticado");
      expect(txt(await como(c, null, `SELECT public.conjunto_definir_preco($1, 1)`, [cj], "anon"))).toMatch(/^42501 permission denied/);
      expect(txt(await como(c, null, `SELECT public.conjunto_preco($1)`, [cj], "anon"))).toMatch(/^42501 permission denied/);
      expect(txt(await como(c, null, `SELECT public.conjunto_preco($1)`, [cj]))).toBe("42501 nao_autenticado");

      // modulo Criacao desligado: usuario COMUM (super admin fura o portao de modulo)
      await usuarioComum(c, U_COM, [PLANEJ, PRECO_VENDA]);
      await semJwt(c, () =>
        c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{"criacao": false}'::jsonb WHERE tenant_id = $1`, [T]),
      );
      expect(txt(await definePreco(c, U_COM, cj, 30))).toBe("42501 modulo_desligado: criacao");
      expect((await linhaPreco(c, cj))?.preco).toBe(25); // intacto
    });
  });

  it("valor negativo -> P0001 preco_conjunto_invalido; conjunto inexistente / de outra loja / com 1 membro -> P0001 conjunto_nao_encontrado (sem oraculo)", async () => {
    await withTx(async (c) => {
      const { outroTenant } = await prepara2(c);
      const cj = novoConjunto();
      await modeloP(c, "CP T2 v1", cj, 10);
      await modeloP(c, "CP T2 v2", cj, 10);
      expect(txt(await definePreco(c, USER_TESTE, cj, -1))).toBe("P0001 preco_conjunto_invalido");

      expect(txt(await definePreco(c, USER_TESTE, novoConjunto(), 10))).toBe("P0001 conjunto_nao_encontrado");
      const solo = novoConjunto();
      await modeloP(c, "CP T2 solo", solo, 10);
      expect(txt(await definePreco(c, USER_TESTE, solo, 10))).toBe("P0001 conjunto_nao_encontrado"); // orfao: nada a precificar
      const alheio = novoConjunto();
      await modeloP(c, "CP T2 alheio1", alheio, 10, outroTenant);
      await modeloP(c, "CP T2 alheio2", alheio, 10, outroTenant);
      expect(txt(await definePreco(c, USER_TESTE, alheio, 10))).toBe("P0001 conjunto_nao_encontrado");
      expect(await linhaPreco(c, alheio)).toBeUndefined();
      expect(await linhaPreco(c, solo)).toBeUndefined();
    });
  });
});

describe.skipIf(!RODA)("Preco do conjunto T2 - conjunto_preco (leitura) e conjunto_definir_preco (valor / null)", () => {
  it("soma dos membros; membro sem preco (NULL ou <= 0) conta 0 e o id entra em membros_sem_preco; sem linha = preco efetivo = soma", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      const cj = novoConjunto();
      const a = await modeloP(c, "CP T2 soma A", cj, 100.5);
      const b = await modeloP(c, "CP T2 soma B", cj, 49.5);
      let v = await lePreco(c, USER_TESTE, cj);
      expect(v).toEqual({ preco_efetivo: 150, soma: 150, editado: false, membros_sem_preco: [] });

      const d = await modeloP(c, "CP T2 soma sem preco", cj, null);
      const z = await modeloP(c, "CP T2 soma zero", cj, 0);
      v = await lePreco(c, USER_TESTE, cj);
      expect(v?.soma).toBe(150);
      expect(v?.preco_efetivo).toBe(150);
      expect([...(v?.membros_sem_preco ?? [])].sort()).toEqual([d, z].sort());
      expect(v?.membros_sem_preco).not.toContain(a);
      expect(v?.membros_sem_preco).not.toContain(b);

      // o usuario COMUM tambem le (leitura sem mascara no SQL; o front mascara)
      await usuarioComum(c, U_SEM, [PLANEJ]);
      expect((await lePreco(c, U_SEM, cj))?.preco_efetivo).toBe(150);
    });
  });

  it("valor = preco efetivo editado (a soma continua viva); mudar o preco dos membros muda a soma mas nao o editado; null apaga a linha e volta a soma", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      const cj = novoConjunto();
      const a = await modeloP(c, "CP T2 ed A", cj, 100);
      await modeloP(c, "CP T2 ed B", cj, 80);
      expect(txt(await definePreco(c, USER_TESTE, cj, 150))).toBe("PASSOU");
      let v = await lePreco(c, USER_TESTE, cj);
      expect(v).toEqual({ preco_efetivo: 150, soma: 180, editado: true, membros_sem_preco: [] });

      await comoUsuario(c); // super admin: passa o gatilho do preco de venda
      await c.query(`UPDATE public.modelos SET preco_venda = 120 WHERE id = $1`, [a]);
      v = await lePreco(c, USER_TESTE, cj);
      expect(v).toEqual({ preco_efetivo: 150, soma: 200, editado: true, membros_sem_preco: [] });

      // redefinir = upsert (continua 1 linha)
      expect(txt(await definePreco(c, USER_TESTE, cj, 170.25))).toBe("PASSOU");
      expect(await linhaPreco(c, cj)).toEqual({ preco: 170.25, editado: true });
      expect(Number((await um<{ n: string }>(c, `SELECT count(*) n FROM public.conjunto_precos WHERE conjunto_id = $1`, [cj])).n)).toBe(1);

      // null = volta a soma E apaga a linha
      expect(txt(await definePreco(c, USER_TESTE, cj, null))).toBe("PASSOU");
      expect(await linhaPreco(c, cj)).toBeUndefined();
      expect(await lePreco(c, USER_TESTE, cj)).toEqual({ preco_efetivo: 200, soma: 200, editado: false, membros_sem_preco: [] });
      // null sem linha = no-op
      expect(txt(await definePreco(c, USER_TESTE, cj, null))).toBe("PASSOU");
    });
  });

  it("linha com editado=false (ou preco NULL) nao vale: efetivo = soma; so o conjunto afetado muda", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      const cj = novoConjunto();
      const outro = novoConjunto();
      await modeloP(c, "CP T2 l1", cj, 10);
      await modeloP(c, "CP T2 l2", cj, 20);
      await modeloP(c, "CP T2 o1", outro, 1);
      await modeloP(c, "CP T2 o2", outro, 2);
      await c.query(`INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco, editado) VALUES ($1, $2, 999, false)`, [cj, T]);
      expect((await lePreco(c, USER_TESTE, cj))?.preco_efetivo).toBe(30);
      await c.query(`UPDATE public.conjunto_precos SET editado = true, preco = NULL WHERE conjunto_id = $1`, [cj]);
      expect(await lePreco(c, USER_TESTE, cj)).toMatchObject({ preco_efetivo: 30, editado: false });
      expect(txt(await definePreco(c, USER_TESTE, cj, 77))).toBe("PASSOU");
      expect(await linhaPreco(c, outro)).toBeUndefined();
      expect((await lePreco(c, USER_TESTE, outro))?.preco_efetivo).toBe(3);
    });
  });

  it("conjunto com < 2 membros (inexistente, orfao de 1, de outra loja) -> leitura devolve NULL", async () => {
    await withTx(async (c) => {
      const { outroTenant } = await prepara2(c);
      expect(await lePreco(c, USER_TESTE, novoConjunto())).toBeNull();
      const solo = novoConjunto();
      await modeloP(c, "CP T2 orfao", solo, 10);
      await c.query(`INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco, editado) VALUES ($1, $2, 55, true)`, [solo, T]); // linha orfa
      expect(await lePreco(c, USER_TESTE, solo)).toBeNull();
      const alheio = novoConjunto();
      await modeloP(c, "CP T2 al1", alheio, 10, outroTenant);
      await modeloP(c, "CP T2 al2", alheio, 10, outroTenant);
      expect(await lePreco(c, USER_TESTE, alheio)).toBeNull();
    });
  });

  it("FOR UPDATE: o texto de conjunto_definir_preco trava modelos (ORDER BY id FOR UPDATE) ANTES de qualquer DELETE/INSERT em conjunto_precos (ordem modelos -> conjunto_precos)", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      const src = (await um<{ s: string }>(c, `SELECT prosrc s FROM pg_proc WHERE oid = 'public.conjunto_definir_preco(uuid,numeric)'::regprocedure`)).s;
      const iLock = src.indexOf("ORDER BY id FOR UPDATE");
      expect(iLock).toBeGreaterThan(-1);
      expect(src.slice(0, iLock)).toMatch(/FROM public\.modelos/);
      expect(iLock).toBeLessThan(src.indexOf("DELETE FROM public.conjunto_precos"));
      expect(iLock).toBeLessThan(src.indexOf("INSERT INTO public.conjunto_precos"));
      // conjunto_adicionar/_remover tambem mexem em modelos ANTES de conjunto_precos (mesma ordem de travas)
      for (const sig of ["public.conjunto_adicionar(uuid,uuid)", "public.conjunto_remover(uuid)"]) {
        const f = (await um<{ s: string }>(c, `SELECT prosrc s FROM pg_proc WHERE oid = to_regprocedure($1)`, [sig])).s;
        expect(f.indexOf("UPDATE public.modelos")).toBeGreaterThan(-1);
        expect(f.indexOf("UPDATE public.modelos")).toBeLessThan(f.indexOf("DELETE FROM public.conjunto_precos"));
      }
      // a prova com 2 conexoes (FOR UPDATE NOWAIT -> 55P03 enquanto definir_preco esta aberta) esta no task-2-report.md
    });
  });
});

describe.skipIf(!RODA)("Preco do conjunto T2 - dissolucao via conjunto_remover / conjunto_adicionar limpa a linha", () => {
  const precoDe = async (c: Client, cj: string, v = 77) => {
    await c.query(`INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco, editado) VALUES ($1, $2, $3, true)`, [cj, T, v]);
  };

  it("remover: dissolver ({A,B} -> sai B) APAGA a linha; encolher sem dissolver ({A,B,C} -> sai C) MANTEM", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      const cj = novoConjunto();
      const a = await modeloP(c, "CP T2 r A", cj, 10);
      const b = await modeloP(c, "CP T2 r B", cj, 10);
      const d = await modeloP(c, "CP T2 r C", cj, 10);
      await precoDe(c, cj);
      expect(txt(await como(c, USER_TESTE, `SELECT public.conjunto_remover($1)`, [d]))).toBe("PASSOU");
      expect(await linhaPreco(c, cj)).toEqual({ preco: 77, editado: true }); // sobraram 2: mantem
      expect(await cjDe(c, a)).toBe(cj);
      expect(txt(await como(c, USER_TESTE, `SELECT public.conjunto_remover($1)`, [b]))).toBe("PASSOU");
      expect(await linhaPreco(c, cj)).toBeUndefined(); // dissolveu
      expect(await cjDe(c, a)).toBeNull();
    });
  });

  it("adicionar: mover B de {A,B} para {D,E} dissolve o ANTIGO (apaga so a linha dele) e NUNCA toca a do ALVO", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      const velho = novoConjunto();
      const alvo = novoConjunto();
      const a = await modeloP(c, "CP T2 m A", velho, 10);
      const b = await modeloP(c, "CP T2 m B", velho, 10);
      const d = await modeloP(c, "CP T2 m D", alvo, 10);
      await modeloP(c, "CP T2 m E", alvo, 10);
      await precoDe(c, velho, 11);
      await precoDe(c, alvo, 22);
      expect(txt(await como(c, USER_TESTE, `SELECT public.conjunto_adicionar($1, $2)`, [d, b]))).toBe("PASSOU");
      expect(await cjDe(c, a)).toBeNull(); // {A} dissolveu
      expect(await cjDe(c, b)).toBe(alvo);
      expect(await linhaPreco(c, velho)).toBeUndefined();
      expect(await linhaPreco(c, alvo)).toEqual({ preco: 22, editado: true }); // alvo intacto
    });
  });

  it("adicionar: tirar C de {A,B,C} para outro conjunto NAO dissolve o antigo (linha dele MANTIDA); alvo novo nasce sem linha", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      const velho = novoConjunto();
      await modeloP(c, "CP T2 n A", velho, 10);
      await modeloP(c, "CP T2 n B", velho, 10);
      const cc = await modeloP(c, "CP T2 n C", velho, 10);
      const x = await modeloP(c, "CP T2 n X", null, 10);
      await precoDe(c, velho, 33);
      expect(txt(await como(c, USER_TESTE, `SELECT public.conjunto_adicionar($1, $2)`, [x, cc]))).toBe("PASSOU");
      const novo = await cjDe(c, x);
      expect(novo).not.toBeNull();
      expect(novo).not.toBe(velho);
      expect(await linhaPreco(c, velho)).toEqual({ preco: 33, editado: true });
      expect(await linhaPreco(c, novo!)).toBeUndefined();
    });
  });

  it("adicionar a um conjunto que ja tem preco MANTEM o preco do alvo (entrar no conjunto nao o apaga); adicionar quem ja esta no alvo e no-op", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      const alvo = novoConjunto();
      const a = await modeloP(c, "CP T2 t A", alvo, 10);
      const b = await modeloP(c, "CP T2 t B", alvo, 10);
      const novo = await modeloP(c, "CP T2 t N", null, 10);
      await precoDe(c, alvo, 44);
      expect(txt(await como(c, USER_TESTE, `SELECT public.conjunto_adicionar($1, $2)`, [a, novo]))).toBe("PASSOU");
      expect(await cjDe(c, novo)).toBe(alvo);
      expect(await linhaPreco(c, alvo)).toEqual({ preco: 44, editado: true });
      expect(txt(await como(c, USER_TESTE, `SELECT public.conjunto_adicionar($1, $2)`, [a, b]))).toBe("PASSOU");
      expect(await linhaPreco(c, alvo)).toEqual({ preco: 44, editado: true });
    });
  });

  it("adicionar: o antigo ja era orfao de 1 (so o proprio B) -> a linha orfa dele tambem some", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      const orfao = novoConjunto();
      const b = await modeloP(c, "CP T2 o B", orfao, 10);
      const a = await modeloP(c, "CP T2 o A", null, 10);
      await precoDe(c, orfao, 5);
      expect(txt(await como(c, USER_TESTE, `SELECT public.conjunto_adicionar($1, $2)`, [a, b]))).toBe("PASSOU");
      expect(await linhaPreco(c, orfao)).toBeUndefined();
    });
  });

  it("ESCOPO DE LOJA: mesmo conjunto_id em 2 lojas (colisao forcada) - dissolver numa NAO toca membros nem a linha de preco da outra (remover e adicionar)", async () => {
    await withTx(async (c) => {
      const { outroTenant } = await prepara2(c);
      // remover: loja T {A1,A2} e outra loja {B1,B2} com o MESMO conjunto_id; a linha de preco e da outra loja (PK = conjunto_id)
      const cj = novoConjunto();
      const a1 = await modeloP(c, "CP T2 esc A1", cj, 10);
      const a2 = await modeloP(c, "CP T2 esc A2", cj, 10);
      const b1 = await modeloP(c, "CP T2 esc B1", cj, 10, outroTenant);
      const b2 = await modeloP(c, "CP T2 esc B2", cj, 10, outroTenant);
      await c.query(`INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco, editado) VALUES ($1, $2, 88, true)`, [cj, outroTenant]);
      expect(txt(await como(c, USER_TESTE, `SELECT public.conjunto_remover($1)`, [a2]))).toBe("PASSOU");
      expect(await cjDe(c, a2)).toBeNull();
      expect(await cjDe(c, a1)).toBeNull(); // dissolveu SO na loja T (o count nao soma a outra loja)
      expect(await cjDe(c, b1)).toBe(cj); // outra loja intacta
      expect(await cjDe(c, b2)).toBe(cj);
      expect(await linhaPreco(c, cj)).toEqual({ preco: 88, editado: true }); // linha da outra loja intacta

      // adicionar: mover X de {X,Y} (loja T) para outro alvo; o antigo colide com um conjunto da outra loja
      const velho = novoConjunto();
      const x = await modeloP(c, "CP T2 esc X", velho, 10);
      const y = await modeloP(c, "CP T2 esc Y", velho, 10);
      const o1 = await modeloP(c, "CP T2 esc O1", velho, 10, outroTenant);
      const o2 = await modeloP(c, "CP T2 esc O2", velho, 10, outroTenant);
      await c.query(`INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco, editado) VALUES ($1, $2, 66, true)`, [velho, outroTenant]);
      const d = await modeloP(c, "CP T2 esc D", null, 10);
      expect(txt(await como(c, USER_TESTE, `SELECT public.conjunto_adicionar($1, $2)`, [d, x]))).toBe("PASSOU");
      expect(await cjDe(c, y)).toBeNull(); // {Y} dissolveu na loja T
      expect(await cjDe(c, o1)).toBe(velho);
      expect(await cjDe(c, o2)).toBe(velho);
      expect(await linhaPreco(c, velho)).toEqual({ preco: 66, editado: true });
    });
  });
});

describe.skipIf(!RODA)("Preco do conjunto T2 - ACL, diff-validacao e volta", () => {
  it("ACL: authenticated EXECUTA e anon/PUBLIC NAO nas 4 RPCs do conjunto (nenhum _core: DEFINER direto)", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      const sigs = [
        "public.conjunto_preco(uuid)",
        "public.conjunto_definir_preco(uuid,numeric)",
        "public.conjunto_adicionar(uuid,uuid)",
        "public.conjunto_remover(uuid)",
      ];
      for (const s of sigs) {
        const r = await um<{ a: boolean; n: boolean; pub: boolean; def: boolean; cfg: string[] }>(
          c,
          `SELECT has_function_privilege('authenticated', $1, 'EXECUTE') a, has_function_privilege('anon', $1, 'EXECUTE') n,
                  coalesce((SELECT bool_or(x.grantee = 0) FROM aclexplode(p.proacl) x), false) pub, p.prosecdef def, p.proconfig cfg
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [s],
        );
        expect({ s, ...r }).toMatchObject({ s, a: true, n: false, pub: false, def: true });
        expect(r.cfg).toContain("search_path=public");
      }
      const v = await um<{ v: string }>(c, `SELECT provolatile v FROM pg_proc WHERE oid = 'public.conjunto_preco(uuid)'::regprocedure`);
      expect(v.v).toBe("s"); // STABLE
    });
  });

  it("diff-validacao: as 2 redefinidas diferem do texto de antes SO pelas linhas de limpeza de conjunto_precos (md5 de antes/depois)", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      expect(await md5Fn(c, "public.conjunto_adicionar(uuid,uuid)")).toBe(MD5_ADD_DEPOIS);
      expect(await md5Fn(c, "public.conjunto_remover(uuid)")).toBe(MD5_REM_DEPOIS);
      // o portao S3d segue la
      for (const sig of ["public.conjunto_adicionar(uuid,uuid)", "public.conjunto_remover(uuid)"]) {
        const src = (await um<{ s: string }>(c, `SELECT prosrc s FROM pg_proc WHERE oid = to_regprocedure($1)`, [sig])).s;
        expect(src).toContain("tenant_module_enabled('criacao')");
        expect(src).toContain("_seg_exige_pagina('criacao_planejamento')");
        // retirando as linhas da limpeza, so sobra o corpo de antes (comentarios + DELETE de conjunto_precos)
        const sem = src
          .split("\n")
          .filter((l) => !/\[preco do conjunto\]/.test(l));
        expect(sem.join("\n")).not.toBe(src);
      }
      // ida idempotente (2a aplicacao aceita o texto de depois)
      await aplicarArquivo(c, MIG2);
      expect(await md5Fn(c, "public.conjunto_adicionar(uuid,uuid)")).toBe(MD5_ADD_DEPOIS);
    });
  });

  it("_down: dropa as 2 novas e devolve adicionar/remover aos md5 de antes (6d64744f / 6cc0cb55); idempotente; a ida volta a valer", async () => {
    await withTx(async (c) => {
      await prepara2(c);
      await aplicarArquivo(c, DOWN2);
      await aplicarArquivo(c, DOWN2);
      expect(await md5Fn(c, "public.conjunto_adicionar(uuid,uuid)")).toBe(MD5_ADD_ANTES);
      expect(await md5Fn(c, "public.conjunto_remover(uuid)")).toBe(MD5_REM_ANTES);
      expect(await md5Fn(c, "public.conjunto_preco(uuid)")).toBeNull();
      expect(await md5Fn(c, "public.conjunto_definir_preco(uuid,numeric)")).toBeNull();
      // sem a limpeza, a RPC de antes segue igual (a linha de preco do conjunto dissolvido sobra - inofensiva)
      const cj = novoConjunto();
      const a = await modeloP(c, "CP T2 d A", cj, 10);
      const b = await modeloP(c, "CP T2 d B", cj, 10);
      await c.query(`INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco, editado) VALUES ($1, $2, 9, true)`, [cj, T]);
      expect(txt(await como(c, USER_TESTE, `SELECT public.conjunto_remover($1)`, [b]))).toBe("PASSOU");
      expect(await cjDe(c, a)).toBeNull();
      await aplicarArquivo(c, MIG2);
      expect(await md5Fn(c, "public.conjunto_adicionar(uuid,uuid)")).toBe(MD5_ADD_DEPOIS);
      expect(await md5Fn(c, "public.conjunto_preco(uuid)")).not.toBeNull();
    });
  });
});
