/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 1 (banco): catálogo, lista do super admin (nível 1) e configuração da loja (nível 2).
 * Migration `supabase/migrations/20261231993000_obrig_config.sql` + inversos `_down` / `_down_drop` em `supabase/rollback/`.
 * Plano: `docs/superpowers/plans/2026-12-24-campos-obrigatorios.md` (Task 1 e seção 7.1/7.4); desenho: `docs/superpowers/specs/2026-12-24-campos-obrigatorios-design.md`.
 *
 * O que a 993000 entrega:
 *   • `_obrig_catalogo()` = as 39 chaves de 7.4, na ordem da tabela (≡ `OBRIG_CAMPOS` do TS, Task 7); todas existem no mapa de `_avaliar_condicoes_kanban_core`;
 *   • tabela `tenant_config_obrig_permitidos` (nível 1: o que a loja PODE exigir) — só SELECT para a loja; grava só a RPC `obrig_definir_permitidos` (super admin), wrapper + `_core`;
 *   • 2 colunas em `tenant_config` (nível 2: `obrig_colunas` = {"proprio": {condição: coluna}, "comprado": {…}} e `obrig_exige_envio`), gravadas SÓ por `salvar_config_loja`.
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local. Os testes de ida/volta aplicam o arquivo DENTRO da txn (`aplicarArquivo`: sem BEGIN/COMMIT, nunca `\i`).
 * O arquivo é lido sob demanda, dentro de cada `it`: sem ele só os testes de arquivo falham (por falta do arquivo), os de banco falham por falta da função.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx as withTxBase, um, comoUsuario, semUsuario, ehBancoLocal, TENANT_TESTE as T, USER_TESTE as U } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { LOSSG_SUCESSORAS } from "./lossg-helpers";
import { dropObrigSePreciso, sem999500 } from "./obrig-helpers";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231993000_obrig_config.sql";
const DOWN = "supabase/rollback/20261231993000_obrig_config_down.sql";
const DROP = "supabase/rollback/20261231993000_obrig_config_down_drop.sql";
const GUC_DROP = "app.confirmo_apagar_obrig_config";
const SIG_SCL = "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)";
const SIG_CATALOGO = "public._obrig_catalogo()";
const SIG_CORE = "public._obrig_definir_permitidos_core(uuid,text[])";
const SIG_RPC = "public.obrig_definir_permitidos(uuid,text[])";
const TABELA = "public.tenant_config_obrig_permitidos";
/** md5 de `salvar_config_loja` ANTES desta migration = o DEPOIS da 460000 do corvo. */
const MD5_ANTES = "75dc8381110529fe3300f4d0e87c2c6f";
const SO_ASCII = /^[\x20-\x7E]+$/;
const RODA = hasDb && ehBancoLocal();

/** As 39 chaves de 7.4, NESTA ordem (a ordem da tabela do plano). Mudou o catálogo = muda aqui, na SQL e no `OBRIG_CAMPOS` do TS. */
const CATALOGO = [
  "categoria_definida", "subcategoria1_definida", "subcategoria2_definida", "estilista_definido", "linha_definida",
  "colecao_preenchida", "subcolecao_preenchida", "lancamento_semana_preenchido", "mes_definido", "ano_definido",
  "ncm_preenchido", "titulo_pagina_preenchido", "keywords_preenchidas", "descricao_produto_preenchida", "peso_preenchido",
  "dimensoes_preenchidas", "fornecedor_definido", "tecido_planejado", "preco_venda_preenchido", "preco_atacado_preenchido",
  "preco_anterior_preenchido", "data_lancamento_preenchida", "data_lancamento_real_preenchida", "servico_mo_preenchido",
  "modelista_definido", "molde_preenchido", "piloteiro_definido", "data_desenho_tecnico", "data_aprovacao",
  "grade_preenchida", "grade_todas_variantes", "tecido_com_variante", "aviamento_definido", "insumo_definido",
  "anexo_croqui", "desenho_tecnico_anexado", "anexo_modelo", "fotos_referencia_anexadas", "ficha_medida_anexada",
  // as 4 da Integração (999600), sempre no FIM
  "ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida",
];

const ler = (rel: string): string => readFileSync(ROOT + rel, "utf8");

/**
 * Toda txn desta suíte começa com a lista do nível 1 da Loja Teste VAZIA: a cópia local é compartilhada, e uma lista real gravada ali (o super admin marcando campos na tela) faria o 1º
 * `obrig_definir_permitidos` virar "editar" em vez de "criar" e mudaria a Auditoria. O DELETE roda com o autor da Loja Teste (a chave do autor obrigatório pode estar ligada na cópia) e só se a
 * tabela existe (cópia sem a 993000: os testes de arquivo a criam na própria txn). Tudo é desfeito no ROLLBACK.
 */
const withTx: typeof withTxBase = (fn) =>
  withTxBase(async (c) => {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U, role: "authenticated" })]);
    await c.query("DO $l$ BEGIN IF to_regclass('public.tenant_config_obrig_permitidos') IS NOT NULL THEN DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = '" + T + "'; END IF; END $l$");
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    await fn(c);
  });
const regDaMigration = () => {
  const r = LOSSG_SUCESSORAS.find((s) => s.id === "993000");
  if (!r) throw new Error("a 993000 não está registrada em LOSSG_SUCESSORAS (tests/integration/lossg-helpers.ts)");
  return r;
};

// ───────────────────────── infraestrutura de banco ─────────────────────────
type Erro = { code?: string; message: string; constraint?: string };
/** Roda a query num SAVEPOINT; devolve o erro (ou null) e deixa a txn usável. */
async function tenta(c: Client, sql: string, params: unknown[] = []): Promise<{ erro: Erro | null; rows: any[] }> {
  await c.query("SAVEPOINT t_obrig");
  try {
    const r = await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT t_obrig");
    return { erro: null, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT t_obrig");
    return { erro: { code: e.code, message: e.message, constraint: e.constraint }, rows: [] };
  }
}
const md5Vivo = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
const existeFuncao = async (c: Client, sig: string): Promise<boolean> =>
  (await um<{ ok: boolean }>(c, "SELECT to_regprocedure($1) IS NOT NULL AS ok", [sig])).ok;
const linhaCfg = async (c: Client): Promise<Record<string, any>> =>
  (await um<{ j: Record<string, any> }>(c, "SELECT to_jsonb(tc) AS j FROM public.tenant_config tc WHERE tc.tenant_id = $1", [T])).j;
const baseDe = (row: Record<string, any>, chaves: string[]) => Object.fromEntries(chaves.map((k) => [k, row[k] ?? null]));

const U_ADMIN = "0b179000-0000-4000-8000-0000000000a1"; // admin da loja (tenant_admin, NÃO super) — criado na txn
const U_COMUM = "0b179000-0000-4000-8000-0000000000a2"; // usuário comum da loja — criado na txn
async function criaUsuarioLoja(c: Client, uid: string, tenantAdmin: boolean): Promise<void> {
  await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [uid, `${uid}@teste`]);
  await c.query(
    `INSERT INTO public.users (id, tenant_id, email, nome) VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
    [uid, T, `${uid}@teste`, `Teste obrig ${uid.slice(-2)}`],
  );
  if (tenantAdmin) await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin')", [uid]);
}
/** Entra como `uid` (claims da sessão; `postgres`, sem trocar de papel). */
const entra = (c: Client, uid: string) => c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
/** Entra como `uid` COM o papel `authenticated` do PostgREST (RLS + privilégios de verdade). Volte com `RESET ROLE`. */
async function entraComoApi(c: Client, uid: string): Promise<void> {
  await entra(c, uid);
  await c.query("SET LOCAL ROLE authenticated");
}
/** Devolve as travas da suíte (a migration faz `SET LOCAL lock_timeout/transaction_timeout`, que valem para a txn inteira). */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}
async function aplica(c: Client, rel: string): Promise<void> {
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, rel);
  } finally {
    await zeraTravas(c);
  }
}
/** Garante a 993000 viva NESTA txn (no-op se a cópia local já a tem). */
async function garanteDepois(c: Client): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await sem999500(c); // a 999500 (Task 12) redefine salvar_config_loja por cima da 993000: parte do texto de antes dela
  if ((await md5Vivo(c, SIG_SCL)) !== regDaMigration().MD5[SIG_SCL].depois) await aplica(c, MIG);
}
const CHAMA_SCL = "SELECT public.salvar_config_loja($1::uuid, $2::jsonb, $3::jsonb, $4::boolean) AS r";
const salvarCfg = (c: Client, mud: object, base: object) => tenta(c, CHAMA_SCL, [T, JSON.stringify(mud), JSON.stringify(base), null]);
const BASE_N2 = ["obrig_colunas", "obrig_exige_envio"];

// ───────────────────────── 1) catálogo ─────────────────────────
describe.skipIf(!RODA)("obrig-config — _obrig_catalogo()", () => {
  it("catalogo_43_chaves: 43 chaves (39 + as 4 da Integração, no fim), sem repetição, na ordem do plano, e cada uma existe no mapa de _avaliar_condicoes_kanban_core", async () => {
    await withTx(async (c) => {
      const cat = (await um<{ a: string[] }>(c, "SELECT public._obrig_catalogo() AS a")).a;
      expect(cat).toHaveLength(43);
      expect(new Set(cat).size).toBe(43);
      expect(cat).toEqual(CATALOGO);
      // o mapa do avaliador: pelo texto da função (todas as chaves entram como literal) E pela chamada de verdade (uma linha de cada loja que tenha card)
      const src = (await um<{ s: string }>(c, "SELECT pg_get_functiondef('public._avaliar_condicoes_kanban_core(uuid,uuid[])'::regprocedure) AS s")).s;
      for (const k of cat) expect(src, k).toContain(`'${k}'`);
      const m = (await c.query("SELECT id, tenant_id FROM public.modelos ORDER BY created_at LIMIT 1")).rows[0];
      if (m) {
        const mapa = (await um<{ j: Record<string, Record<string, unknown>> }>(c, "SELECT public._avaliar_condicoes_kanban_core($1::uuid, ARRAY[$2::uuid]) AS j", [m.tenant_id, m.id])).j;
        const chaves = Object.keys(mapa[m.id] ?? {});
        // as 4 da Integração (999600) só entram no mapa da loja que as LIBEROU na lista do super admin (cada uma custa uma leitura por card): aqui, sem lista, ficam de fora
        const DA_INTEGRACAO = ["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida"];
        for (const k of cat.filter((x) => !DA_INTEGRACAO.includes(x))) expect(chaves, k).toContain(k);
        for (const k of DA_INTEGRACAO) expect(chaves, `${k} não entra no mapa sem a loja a liberar`).not.toContain(k);
      }
    });
  });

  it("o catálogo é IMMUTABLE e só ASCII (mesma lista do TS: OBRIG_CAMPOS na Task 7)", async () => {
    await withTx(async (c) => {
      const p = await um<{ v: string; ascii: boolean }>(
        c,
        `SELECT p.provolatile::text AS v, bool_and(k ~ '^[a-z0-9_]+$') AS ascii
           FROM pg_proc p, unnest(public._obrig_catalogo()) AS k WHERE p.oid = 'public._obrig_catalogo()'::regprocedure GROUP BY p.provolatile`,
      );
      expect(p.v).toBe("i");
      expect(p.ascii).toBe(true);
    });
  });
});

// ───────────────────────── 2) nível 1: a lista do super admin ─────────────────────────
describe.skipIf(!RODA)("obrig-config — nível 1 (obrig_definir_permitidos)", () => {
  it("super_admin_grava: devolve sem repetição e na ordem do catálogo; a linha existe; gravar de novo troca a lista (1 linha por loja)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, U);
      const r = await um<{ r: string[] }>(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['ncm_preenchido','categoria_definida','ncm_preenchido']) AS r", [T]);
      expect(r.r).toEqual(["categoria_definida", "ncm_preenchido"]);
      const l = await um<{ campos: string[] }>(c, `SELECT campos FROM ${TABELA} WHERE tenant_id = $1`, [T]);
      expect(l.campos).toEqual(["categoria_definida", "ncm_preenchido"]);
      const r2 = await um<{ r: string[] }>(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['grade_preenchida','anexo_croqui']) AS r", [T]);
      expect(r2.r).toEqual(["grade_preenchida", "anexo_croqui"]);
      const r3 = await um<{ r: string[] }>(c, "SELECT public.obrig_definir_permitidos($1, '{}') AS r", [T]); // o freio rápido de uma loja
      expect(r3.r).toEqual([]);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM ${TABELA} WHERE tenant_id = $1`, [T])).n).toBe(1);
      expect((await um<{ campos: string[] }>(c, `SELECT campos FROM ${TABELA} WHERE tenant_id = $1`, [T])).campos).toEqual([]);
    });
  });

  it("loja inexistente = P0002 'nao_encontrado: loja' (ASCII); lista NULL grava vazio", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, U);
      const x = await tenta(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['ncm_preenchido'])", ["00000000-0000-4000-8000-0000000000ff"]);
      expect(x.erro?.code).toBe("P0002");
      expect(x.erro?.message).toBe("nao_encontrado: loja");
      const nulo = await um<{ r: string[] }>(c, "SELECT public.obrig_definir_permitidos($1, NULL) AS r", [T]);
      expect(nulo.r).toEqual([]);
    });
  });

  it("admin_da_loja_nao_grava_rpc: admin da loja (não super) e quem não tem login → 42501 'obrigatorios_so_super_admin'", async () => {
    await withTx(async (c) => {
      await criaUsuarioLoja(c, U_ADMIN, true);
      await criaUsuarioLoja(c, U_COMUM, false);
      for (const quem of [U_ADMIN, U_COMUM]) {
        await entra(c, quem);
        const r = await tenta(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['ncm_preenchido'])", [T]);
        expect(r.erro?.code, quem).toBe("42501");
        expect(r.erro?.message, quem).toBe("obrigatorios_so_super_admin");
      }
      await semUsuario(c);
      const s = await tenta(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['ncm_preenchido'])", [T]);
      expect(s.erro?.code).toBe("42501");
      expect(s.erro?.message).toBe("obrigatorios_so_super_admin");
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM ${TABELA} WHERE tenant_id = $1`, [T])).n).toBe(0);
    });
  });

  it("admin_da_loja_nao_grava_direto: como authenticated, INSERT, UPDATE e DELETE na tabela → 42501 (a loja só lê a PRÓPRIA linha)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, U);
      await c.query("SELECT public.obrig_definir_permitidos($1, ARRAY['ncm_preenchido'])", [T]); // a linha existe (UPDATE/DELETE têm o que tocar)
      await criaUsuarioLoja(c, U_ADMIN, true);
      await entraComoApi(c, U_ADMIN);
      const ins = await tenta(c, `INSERT INTO ${TABELA} (tenant_id, campos) VALUES ($1, ARRAY['grade_preenchida'])`, [T]);
      const upd = await tenta(c, `UPDATE ${TABELA} SET campos = ARRAY['grade_preenchida'] WHERE tenant_id = $1`, [T]);
      const del = await tenta(c, `DELETE FROM ${TABELA} WHERE tenant_id = $1`, [T]);
      const trunc = await tenta(c, `TRUNCATE ${TABELA}`);
      expect(ins.erro?.code, "INSERT").toBe("42501");
      expect(upd.erro?.code, "UPDATE").toBe("42501");
      expect(del.erro?.code, "DELETE").toBe("42501");
      expect(trunc.erro?.code, "TRUNCATE").toBe("42501");
      const lido = await tenta(c, `SELECT campos FROM ${TABELA}`);
      expect(lido.erro).toBeNull();
      expect(lido.rows.map((r) => r.campos)).toEqual([["ncm_preenchido"]]); // SELECT por RLS: a própria loja
      await c.query("RESET ROLE");
      expect((await um<{ campos: string[] }>(c, `SELECT campos FROM ${TABELA} WHERE tenant_id = $1`, [T])).campos).toEqual(["ncm_preenchido"]);
    });
  });

  it("a RLS isola as lojas: o admin da loja não lê a lista de OUTRA loja; o super admin lê todas; anon não lê nada", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, U);
      const outra = (await um<{ id: string }>(c, "SELECT id FROM public.tenants WHERE id <> $1 ORDER BY id LIMIT 1", [T])).id;
      await c.query("SELECT public.obrig_definir_permitidos($1, ARRAY['ncm_preenchido'])", [T]);
      await c.query("SELECT public.obrig_definir_permitidos($1, ARRAY['grade_preenchida'])", [outra]);
      await criaUsuarioLoja(c, U_ADMIN, true);
      await entraComoApi(c, U_ADMIN);
      expect((await c.query(`SELECT tenant_id FROM ${TABELA}`)).rows.map((r) => r.tenant_id)).toEqual([T]);
      await c.query("RESET ROLE");
      await entraComoApi(c, U); // super admin: lê as duas
      expect((await c.query(`SELECT tenant_id FROM ${TABELA} WHERE tenant_id = ANY($1::uuid[])`, [[T, outra]])).rows).toHaveLength(2);
      await c.query("RESET ROLE");
      await c.query("SET LOCAL ROLE anon");
      const anon = await tenta(c, `SELECT 1 FROM ${TABELA}`);
      expect(anon.erro?.code).toBe("42501");
      await c.query("RESET ROLE");
    });
  });

  it("chave_desconhecida: P0001 'obrigatorios_campo_desconhecido: <chave>' (ASCII, mesmo com lixo); nada é gravado", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, U);
      const a = await tenta(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['lancado'])", [T]);
      expect(a.erro?.code).toBe("P0001");
      expect(a.erro?.message.startsWith("obrigatorios_campo_desconhecido: lancado")).toBe(true);
      const b = await tenta(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['ncm_preenchido','interno','lancado'])", [T]);
      expect(b.erro?.message).toBe("obrigatorios_campo_desconhecido: interno"); // a primeira, na ordem recebida
      const lixo = await tenta(c, "SELECT public.obrig_definir_permitidos($1, ARRAY[$2::text])", [T, "ação ✓"]);
      expect(lixo.erro?.code).toBe("P0001");
      expect(lixo.erro?.message.startsWith("obrigatorios_campo_desconhecido: ")).toBe(true);
      expect(lixo.erro?.message).toMatch(SO_ASCII);
      const nulo = await tenta(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['ncm_preenchido', NULL])", [T]);
      expect(nulo.erro?.code).toBe("P0001");
      expect(nulo.erro?.message).toMatch(SO_ASCII);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM ${TABELA} WHERE tenant_id = $1`, [T])).n).toBe(0);
    });
  });

  it("salvar_config_loja_nao_alcanca: a Configuração da Loja recusa a tabela e a coluna 'campos' (só a RPC do super admin grava a lista)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, U);
      for (const chave of ["tenant_config_obrig_permitidos", "campos"]) {
        const r = await salvarCfg(c, { [chave]: ["ncm_preenchido"] }, { [chave]: null });
        expect(r.erro?.code, chave).toBe("P0001");
        expect(r.erro?.message, chave).toContain("não pode ser salvo pela Configuração da Loja");
      }
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM ${TABELA} WHERE tenant_id = $1`, [T])).n).toBe(0);
    });
  });
});

// ───────────────────────── 3) nível 2: a configuração da loja ─────────────────────────
describe.skipIf(!RODA)("obrig-config — nível 2 (tenant_config.obrig_colunas / obrig_exige_envio por salvar_config_loja)", () => {
  it("as colunas nascem com o default certo, NOT NULL, e o CHECK de forma existe", async () => {
    await withTx(async (c) => {
      const cols = (
        await c.query(
          `SELECT a.attname, format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS nn, pg_get_expr(d.adbin, d.adrelid) AS def
             FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
            WHERE a.attrelid = 'public.tenant_config'::regclass AND a.attname IN ('obrig_colunas', 'obrig_exige_envio') AND NOT a.attisdropped ORDER BY a.attname`,
        )
      ).rows;
      expect(cols).toEqual([
        { attname: "obrig_colunas", tipo: "jsonb", nn: true, def: `'{"proprio": {}, "comprado": {}}'::jsonb` },
        { attname: "obrig_exige_envio", tipo: "boolean", nn: true, def: "true" },
      ]);
      const k = await um<{ d: string }>(c, "SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass AND conname = 'tenant_config_obrig_colunas_chk'");
      expect(k.d).toBe("CHECK ((jsonb_typeof(obrig_colunas) = 'object'::text))");
      const l = await linhaCfg(c);
      expect(l.obrig_colunas).toEqual({ proprio: {}, comprado: {} });
      expect(l.obrig_exige_envio).toBe(true);
    });
  });

  it("nivel2_grava: grava as duas colunas e devolve o gravado; só a loja dele muda", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, U);
      const antes = await linhaCfg(c);
      const mud = { obrig_colunas: { proprio: { ncm_preenchido: "aprovado" }, comprado: {} }, obrig_exige_envio: false };
      const r = await salvarCfg(c, mud, baseDe(antes, BASE_N2));
      expect(r.erro).toBeNull();
      expect(r.rows[0].r.gravadas).toEqual(["obrig_colunas", "obrig_exige_envio"]);
      expect(r.rows[0].r.valores).toEqual(mud);
      const l = await linhaCfg(c);
      expect(l.obrig_colunas).toEqual(mud.obrig_colunas);
      expect(l.obrig_exige_envio).toBe(false);
      // a escolha da loja não depende de a lista do super admin existir (a interseção é calculada na leitura): a lista segue vazia
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM ${TABELA} WHERE tenant_id = $1`, [T])).n).toBe(0);
      // forma completa e as duas colunas independentes: gravar só o liga/desliga não mexe nas colunas
      const so = await salvarCfg(c, { obrig_exige_envio: true }, baseDe(l, ["obrig_exige_envio"]));
      expect(so.erro).toBeNull();
      expect((await linhaCfg(c)).obrig_colunas).toEqual(mud.obrig_colunas);
      // só uma das chaves de nível: a outra fica faltando e é aceita (os leitores normalizam: Task 2)
      const um1 = await salvarCfg(c, { obrig_colunas: { comprado: { grade_preenchida: "em_producao" } } }, baseDe(await linhaCfg(c), ["obrig_colunas"]));
      expect(um1.erro).toBeNull();
      expect((await linhaCfg(c)).obrig_colunas).toEqual({ comprado: { grade_preenchida: "em_producao" } });
    });
  });

  it("compare-and-set: base velha = P0409 conflito_versao (as 2 chaves entram no CAS por coluna)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, U);
      const base0 = baseDe(await linhaCfg(c), BASE_N2);
      const a = await salvarCfg(c, { obrig_exige_envio: false }, base0);
      expect(a.erro).toBeNull();
      const b = await salvarCfg(c, { obrig_exige_envio: true }, base0); // base0 já não é o que está gravado
      expect(b.erro?.code).toBe("P0409");
      expect(b.erro?.message).toBe("conflito_versao: config_loja");
      const c2 = await salvarCfg(c, { obrig_colunas: { proprio: { ncm_preenchido: "novo" }, comprado: {} } }, { obrig_colunas: { proprio: { ncm_preenchido: "x" }, comprado: {} } });
      expect(c2.erro?.code).toBe("P0409");
    });
  });

  it("nivel2_invalido: P0001 'obrigatorios_config_invalida: <motivo>' (só ASCII) e NADA muda", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, U);
      const antes = await linhaCfg(c);
      const casos: { nome: string; mud: Record<string, unknown>; msg: string }[] = [
        { nome: "nível 'interno'", mud: { obrig_colunas: { interno: { ncm_preenchido: "aprovado" } } }, msg: "obrigatorios_config_invalida: nivel" },
        { nome: "nível 'proprio' + 'extra'", mud: { obrig_colunas: { proprio: {}, extra: {} } }, msg: "obrigatorios_config_invalida: nivel" },
        { nome: "valor numérico", mud: { obrig_colunas: { proprio: { ncm_preenchido: 5 } } }, msg: "obrigatorios_config_invalida: coluna" },
        { nome: "valor nulo", mud: { obrig_colunas: { proprio: { ncm_preenchido: null } } }, msg: "obrigatorios_config_invalida: coluna" },
        { nome: "valor vazio", mud: { obrig_colunas: { proprio: { ncm_preenchido: "" } } }, msg: "obrigatorios_config_invalida: coluna" },
        { nome: "valor só espaços", mud: { obrig_colunas: { comprado: { ncm_preenchido: "   " } } }, msg: "obrigatorios_config_invalida: coluna" },
        { nome: "valor objeto", mud: { obrig_colunas: { proprio: { ncm_preenchido: { a: 1 } } } }, msg: "obrigatorios_config_invalida: coluna" },
        { nome: "condição fora do catálogo (lancado)", mud: { obrig_colunas: { proprio: { lancado: "aprovado" } } }, msg: "obrigatorios_config_invalida: condicao" },
        { nome: "condição fora do catálogo (comprado)", mud: { obrig_colunas: { proprio: {}, comprado: { custo_fechado: "aprovado" } } }, msg: "obrigatorios_config_invalida: condicao" },
        { nome: "condição com lixo não ASCII", mud: { obrig_colunas: { proprio: { "ação ✓": "aprovado" } } }, msg: "obrigatorios_config_invalida: condicao" },
        { nome: "nível que não é objeto (lista)", mud: { obrig_colunas: { proprio: ["ncm_preenchido"] } }, msg: "obrigatorios_config_invalida: nivel_formato" },
        { nome: "nível que não é objeto (texto)", mud: { obrig_colunas: { proprio: "ncm_preenchido" } }, msg: "obrigatorios_config_invalida: nivel_formato" },
        { nome: "raiz é lista", mud: { obrig_colunas: [] }, msg: "obrigatorios_config_invalida: formato" },
        { nome: "raiz é texto", mud: { obrig_colunas: "x" }, msg: "obrigatorios_config_invalida: formato" },
        { nome: "raiz é nulo", mud: { obrig_colunas: null }, msg: "obrigatorios_config_invalida: formato" },
        { nome: "exige_envio = 'sim'", mud: { obrig_exige_envio: "sim" }, msg: "obrigatorios_config_invalida: exige_envio" },
        { nome: "exige_envio = 1", mud: { obrig_exige_envio: 1 }, msg: "obrigatorios_config_invalida: exige_envio" },
        { nome: "exige_envio = nulo", mud: { obrig_exige_envio: null }, msg: "obrigatorios_config_invalida: exige_envio" },
      ];
      for (const k of casos) {
        const base = baseDe(antes, Object.keys(k.mud));
        const r = await salvarCfg(c, k.mud, base);
        expect(r.erro?.code, k.nome).toBe("P0001");
        expect(r.erro?.message, k.nome).toBe(k.msg);
        expect(r.erro?.message, k.nome).toMatch(SO_ASCII);
      }
      const depois = await linhaCfg(c);
      expect(depois.obrig_colunas).toEqual(antes.obrig_colunas);
      expect(depois.obrig_exige_envio).toBe(antes.obrig_exige_envio);
    });
  });

  it("nivel2_check_cru: como authenticated, UPDATE direto com obrig_colunas fora de objeto falha pelo CHECK (23514); objeto passa", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, U);
      await criaUsuarioLoja(c, U_ADMIN, true);
      await entraComoApi(c, U_ADMIN);
      const lixos: [string, string][] = [
        ["lista", "UPDATE public.tenant_config SET obrig_colunas = '[]' WHERE tenant_id = $1"],
        ["texto", "UPDATE public.tenant_config SET obrig_colunas = to_jsonb('x'::text) WHERE tenant_id = $1"],
        ["nulo JSON", "UPDATE public.tenant_config SET obrig_colunas = 'null'::jsonb WHERE tenant_id = $1"],
      ];
      for (const [nome, sql] of lixos) {
        const r = await tenta(c, sql, [T]);
        expect(r.erro?.code, nome).toBe("23514");
        expect(r.erro?.constraint, nome).toBe("tenant_config_obrig_colunas_chk");
      }
      const ok = await tenta(c, "UPDATE public.tenant_config SET obrig_colunas = '{}' WHERE tenant_id = $1 RETURNING obrig_colunas", [T]);
      expect(ok.erro).toBeNull();
      expect(ok.rows[0].obrig_colunas).toEqual({});
      await c.query("RESET ROLE");
    });
  });
});

// ───────────────────────── 4) Auditoria e EXECUTE ─────────────────────────
describe.skipIf(!RODA)("obrig-config — Auditoria e privilégios", () => {
  it("auditoria: a lista do super admin e a config da loja deixam linha com o AUTOR (user_id do chamador) e a hora; a área é 'configuracoes'", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, U);
      // `audit_log.created_at` = now() = o INÍCIO desta txn (não a hora da chamada): t0 é o início da txn, e só entram linhas desta txn, desta loja e de criar/editar (a limpeza do início grava um "excluir")
      const t0 = (await um<{ t: Date }>(c, "SELECT now() AS t")).t;
      await c.query("SELECT public.obrig_definir_permitidos($1, ARRAY['ncm_preenchido','categoria_definida'])", [T]);
      const lista = (
        await c.query(
          "SELECT user_id, tenant_id, acao, registro_id, created_at, dados FROM public.audit_log WHERE tabela = 'tenant_config_obrig_permitidos' AND tenant_id = $1 AND created_at >= $2 AND acao IN ('criar', 'editar') ORDER BY created_at DESC",
          [T, t0],
        )
      ).rows;
      expect(lista).toHaveLength(1);
      expect(lista[0].user_id).toBe(U);
      expect(lista[0].tenant_id).toBe(T);
      expect(lista[0].created_at.getTime()).toBeGreaterThanOrEqual(t0.getTime() - 1000);
      expect(lista[0].acao).toBe("criar"); // o INSERT grava só a linha (sem de→para: `dados` é nulo no criar, como nas outras tabelas)
      expect(lista[0].registro_id).not.toBeNull();
      // trocar a lista (UPDATE) = outra linha, com o autor e o de→para do campo que mudou
      await c.query("SELECT public.obrig_definir_permitidos($1, ARRAY['grade_preenchida'])", [T]);
      const lista2 = (
        await c.query("SELECT user_id, acao, dados FROM public.audit_log WHERE tabela = 'tenant_config_obrig_permitidos' AND tenant_id = $1 AND created_at >= $2 AND acao IN ('criar', 'editar') ORDER BY acao", [T, t0])
      ).rows;
      expect(lista2).toHaveLength(2);
      for (const l of lista2) expect(l.user_id).toBe(U);
      expect(lista2.map((l) => l.acao)).toEqual(["criar", "editar"]);
      expect(JSON.stringify(lista2[1].dados)).toContain("grade_preenchida");
      expect(JSON.stringify(lista2[1].dados)).toContain("ncm_preenchido"); // o "de"

      const antes = await linhaCfg(c);
      const mud = { obrig_colunas: { proprio: { ncm_preenchido: "aprovado" }, comprado: {} }, obrig_exige_envio: false };
      expect((await salvarCfg(c, mud, baseDe(antes, BASE_N2))).erro).toBeNull();
      const cfg = (
        await c.query(
          `SELECT user_id, created_at, dados FROM public.audit_log
            WHERE tabela = 'tenant_config' AND tenant_id = $1 AND created_at >= $2 AND dados::text LIKE '%obrig_colunas%' ORDER BY created_at DESC`,
          [T, t0],
        )
      ).rows;
      expect(cfg.length).toBeGreaterThanOrEqual(1);
      expect(cfg[0].user_id).toBe(U);
      expect(cfg[0].created_at.getTime()).toBeGreaterThanOrEqual(t0.getTime() - 1000);
      expect((await um<{ a: string }>(c, "SELECT public._auditoria_area('tenant_config_obrig_permitidos') AS a")).a).toBe("configuracoes");
    });
  });

  it("execute_revogado: _core e catálogo sem EXECUTE para anon, authenticated e PUBLIC; wrapper só para authenticated; a tabela só dá SELECT à loja", async () => {
    await withTx(async (c) => {
      const prv = async (sig: string) =>
        um<{ anon: boolean; auth: boolean; pub: boolean }>(
          c,
          `SELECT has_function_privilege('anon', $1::regprocedure, 'EXECUTE') AS anon,
                  has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') AS auth,
                  EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = $1::regprocedure AND x.grantee = 0 AND x.privilege_type = 'EXECUTE') AS pub`,
          [sig],
        );
      expect(await prv("public._obrig_definir_permitidos_core(uuid, text[])")).toEqual({ anon: false, auth: false, pub: false });
      expect(await prv("public._obrig_catalogo()")).toEqual({ anon: false, auth: false, pub: false });
      expect(await prv("public.obrig_definir_permitidos(uuid, text[])")).toEqual({ anon: false, auth: true, pub: false });
      const t = await um<{ priv: string }>(
        c,
        `SELECT string_agg(g.grantee || ':' || g.privilege_type, ',' ORDER BY g.grantee, g.privilege_type) AS priv
           FROM information_schema.role_table_grants g WHERE g.table_schema = 'public' AND g.table_name = 'tenant_config_obrig_permitidos' AND g.grantee IN ('anon', 'authenticated', 'PUBLIC')`,
      );
      expect(t.priv).toBe("authenticated:SELECT");
      const rls = await um<{ on: boolean; pol: string }>(
        c,
        `SELECT c.relrowsecurity AS "on", (SELECT string_agg(policyname || ':' || cmd, ',' ORDER BY policyname) FROM pg_policies WHERE tablename = 'tenant_config_obrig_permitidos') AS pol
           FROM pg_class c WHERE c.oid = 'public.tenant_config_obrig_permitidos'::regclass`,
      );
      expect(rls.on).toBe(true);
      expect(rls.pol).toBe("obrig_permitidos_select:SELECT");
      for (const sig of [SIG_CATALOGO, SIG_CORE, SIG_RPC]) {
        const f = await um<{ definer: boolean; cfg: string | null }>(c, "SELECT prosecdef AS definer, proconfig::text AS cfg FROM pg_proc WHERE oid = $1::regprocedure", [sig]);
        if (sig !== SIG_CATALOGO) expect(f.definer, sig).toBe(true);
        expect(f.cfg, sig).toContain("search_path=public");
      }
      const tg = await um<{ d: string }>(
        c,
        "SELECT pg_get_triggerdef(oid) AS d FROM pg_trigger WHERE tgrelid = 'public.tenant_config_obrig_permitidos'::regclass AND tgname = 'audit_tenant_config_obrig_permitidos' AND NOT tgisinternal",
      );
      expect(tg.d).toContain("AFTER INSERT OR DELETE OR UPDATE");
      expect(tg.d).toContain("fn_audit()");
    });
  });
});

// ───────────────────────── 5) a migration em si: arquivos, ida/volta, guardas ─────────────────────────
describe("obrig-config — arquivos da 993000 (fonte, sem banco)", () => {
  it("existem os 3 arquivos; estrutura (BEGIN/COMMIT únicos, 2 travas SET LOCAL, NOTIFY); mensagens novas só ASCII", () => {
    for (const rel of [MIG, DOWN, DROP]) {
      expect(existsSync(ROOT + rel), rel).toBe(true);
      const s = ler(rel);
      expect(s, rel).toMatch(/^SET client_encoding = 'UTF8';\nBEGIN;\nSET LOCAL lock_timeout = '1500ms';\nSET LOCAL transaction_timeout = '30s';\n/m);
      expect(s, rel).toMatch(/NOTIFY pgrst, 'reload schema';\n\s*COMMIT;\s*$/);
      for (const m of s.matchAll(/RAISE EXCEPTION\s+'((?:[^']|'')*)'/g)) {
        if (/^(obrigatorios_|nao_encontrado: loja|obrig993)/.test(m[1])) expect(m[1], `${rel}: ${m[1]}`).toMatch(SO_ASCII);
      }
    }
  });

  it("registro: o md5 de LOSSG_SUCESSORAS (993000) bate com o cabeçalho ACCEPTED-MD5 do arquivo; foraDoGancho; 75dc8381… é o ANTES (o DEPOIS da 460000)", () => {
    const r = regDaMigration();
    const sig = "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)";
    expect(r.foraDoGancho).toBe(true);
    expect(r.sentinela).toBe(sig);
    expect(r.MD5[sig].antes).toBe(MD5_ANTES);
    expect(LOSSG_SUCESSORAS.find((s) => s.id === "460000")!.MD5[sig].depois).toBe(MD5_ANTES);
    const cab = ler(MIG).match(/ANTES\s+([0-9a-f]{32})\s*\n--\s+DEPOIS\s+([0-9a-f]{32})/);
    expect(cab, "cabeçalho ACCEPTED-MD5").not.toBeNull();
    expect(cab![1]).toBe(MD5_ANTES);
    expect(cab![2]).toBe(r.MD5[sig].depois);
    expect(r.arq).toEqual({ mig: MIG, down: DOWN, drop: DROP });
    expect(r.dropGuc).toBe(GUC_DROP);
  });

  it("o texto novo de salvar_config_loja difere do antigo SÓ nas linhas das 2 chaves (lista branca, validação, UPDATE estático)", () => {
    const novo = ler(MIG);
    const velho = ler(DOWN);
    const corpo = (s: string) => {
      const i = s.indexOf("CREATE OR REPLACE FUNCTION public.salvar_config_loja(");
      const ini = s.indexOf("$function$", i);
      const fim = s.indexOf("$function$", ini + 10);
      return s.slice(ini + "$function$".length, fim).split("\n");
    };
    const a = corpo(velho);
    const b = corpo(novo);
    // diff de verdade (LCS por linha: `END IF;`/`DECLARE` se repetem no corpo, então um diff por conjunto de linhas erraria): o que sai de `a` e o que entra em `b`
    const n = a.length;
    const m = b.length;
    const t: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    const sairam: string[] = [];
    const entraram: string[] = [];
    for (let i = 0, j = 0; i < n || j < m; ) {
      if (i < n && j < m && a[i] === b[j]) { i++; j++; }
      else if (j < m && (i >= n || t[i][j + 1] >= t[i + 1][j])) entraram.push(b[j++]);
      else sairam.push(a[i++]);
    }
    expect(sairam.map((l) => l.trim())).toEqual(["'kanban_transicoes', 'revenda_kanban_transicoes'];", "revenda_kanban_transicoes = CASE WHEN v_m ? 'revenda_kanban_transicoes' THEN v_m -> 'revenda_kanban_transicoes' ELSE revenda_kanban_transicoes END"]);
    const novas = entraram.join("\n");
    expect(novas).toContain("'obrig_colunas', 'obrig_exige_envio'];");
    expect(novas).toContain("WHEN 'obrig_colunas' THEN");
    expect(novas).toContain("WHEN 'obrig_exige_envio' THEN");
    expect(novas).toContain("obrig_colunas = CASE WHEN v_m ? 'obrig_colunas'");
    expect(novas).toContain("obrig_exige_envio = CASE WHEN v_m ? 'obrig_exige_envio'");
    // o TAMANHO da mudança é fixo (o LCS mínimo não depende do desempate): 2 linhas saem (a lista branca e a última do UPDATE) e 36 entram = 2 (lista branca) + 31 (os 2 ramos `WHEN` de validação) + 3 (a última
    // linha do UPDATE com a vírgula e as 2 atribuições). Uma linha a mais ou a menos em QUALQUER outro ponto do corpo derruba aqui (e o md5 do registro derruba também).
    expect(sairam).toHaveLength(2);
    expect(entraram).toHaveLength(36);
  });
});

describe.skipIf(!RODA)("obrig-config — ida e volta (txn revertida, só a cópia local)", () => {
  it("a ida deixa salvar_config_loja no DEPOIS do registro e é idempotente (2× = mesmo texto, mesma ACL)", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL lock_timeout = '3s'");
      await garanteDepois(c);
      const depois = regDaMigration().MD5[SIG_SCL].depois;
      expect(await md5Vivo(c, SIG_SCL)).toBe(depois);
      const acl = async () =>
        (await um<{ a: string }>(c, `SELECT string_agg(p.proname || ':' || coalesce(p.proacl::text, ''), '|' ORDER BY p.proname) AS a FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('salvar_config_loja', 'obrig_definir_permitidos', '_obrig_definir_permitidos_core', '_obrig_catalogo')`)).a;
      const a1 = await acl();
      await aplica(c, MIG);
      expect(await md5Vivo(c, SIG_SCL)).toBe(depois);
      expect(await acl()).toBe(a1);
    });
  });

  it("guarda obrig993_fn: salvar_config_loja com texto estranho → a ida recusa (P0001) e NADA muda", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL lock_timeout = '3s'");
      await garanteDepois(c);
      await aplica(c, DOWN); // volta ao 75dc8381…
      expect(await md5Vivo(c, SIG_SCL)).toBe(MD5_ANTES);
      const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef($1::regprocedure) AS d", [SIG_SCL])).d;
      await c.query(def.replace(/c_nil\b/g, "c_nil_estranho"));
      const estranho = await md5Vivo(c, SIG_SCL);
      expect(estranho).not.toBe(MD5_ANTES);
      const r = await tenta(c, "SELECT 1"); // txn ainda boa
      expect(r.erro).toBeNull();
      await c.query("SAVEPOINT g");
      let erro: any = null;
      try {
        await aplicarArquivo(c, MIG);
      } catch (e) {
        erro = e;
      }
      await c.query("ROLLBACK TO SAVEPOINT g");
      await zeraTravas(c);
      expect(erro?.code).toBe("P0001");
      expect(String(erro?.message)).toContain("obrig993_fn");
      expect(await md5Vivo(c, SIG_SCL)).toBe(estranho);
    });
  });

  it("_down: devolve o texto 75dc8381… de salvar_config_loja, o _core passa a RECUSAR (a RPC do super admin fica inerte), tabela e colunas FICAM; 2× = no-op; a ida volta a funcionar", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL lock_timeout = '3s'");
      await garanteDepois(c);
      await comoUsuario(c, U);
      await c.query("SELECT public.obrig_definir_permitidos($1, ARRAY['ncm_preenchido'])", [T]); // dado que o _down NÃO apaga
      await aplica(c, DOWN);
      expect(await md5Vivo(c, SIG_SCL)).toBe(MD5_ANTES);
      await aplica(c, DOWN); // 2×
      expect(await md5Vivo(c, SIG_SCL)).toBe(MD5_ANTES);
      // o texto de antes recusa as duas chaves (volta a regra de antes da frente)
      const rec = await salvarCfg(c, { obrig_exige_envio: false }, { obrig_exige_envio: true });
      expect(rec.erro?.code).toBe("P0001");
      expect(rec.erro?.message).toContain("não pode ser salvo pela Configuração da Loja");
      // a RPC do super admin passa a recusar; ASCII
      const x = await tenta(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['grade_preenchida'])", [T]);
      expect(x.erro?.code).toBe("P0001");
      expect(x.erro?.message).toMatch(SO_ASCII);
      expect(x.erro?.message).toMatch(/^obrigatorios_/);
      // sem DROP: tabela, linha, colunas e gatilho continuam
      expect((await um<{ campos: string[] }>(c, `SELECT campos FROM ${TABELA} WHERE tenant_id = $1`, [T])).campos).toEqual(["ncm_preenchido"]);
      expect((await linhaCfg(c)).obrig_colunas).toEqual({ proprio: {}, comprado: {} });
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'audit_tenant_config_obrig_permitidos' AND NOT tgisinternal")).n).toBe(1);
      // EXECUTE continua fechado depois do _down
      expect((await um<{ ok: boolean }>(c, "SELECT has_function_privilege('authenticated', 'public._obrig_definir_permitidos_core(uuid, text[])', 'EXECUTE') AS ok")).ok).toBe(false);
      // a ida de novo = a RPC volta a gravar e a Config volta a aceitar as chaves
      await aplica(c, MIG);
      expect(await md5Vivo(c, SIG_SCL)).toBe(regDaMigration().MD5[SIG_SCL].depois);
      const ok = await um<{ r: string[] }>(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['grade_preenchida']) AS r", [T]);
      expect(ok.r).toEqual(["grade_preenchida"]);
    });
  });

  it("guarda do _down (obrig993_down): outro texto de salvar_config_loja = P0001 e nada muda", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL lock_timeout = '3s'");
      await garanteDepois(c);
      const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef($1::regprocedure) AS d", [SIG_SCL])).d;
      await c.query(def.replace(/c_nil\b/g, "c_nil_estranho"));
      const estranho = await md5Vivo(c, SIG_SCL);
      await c.query("SAVEPOINT g");
      let erro: any = null;
      try {
        await aplicarArquivo(c, DOWN);
      } catch (e) {
        erro = e;
      }
      await c.query("ROLLBACK TO SAVEPOINT g");
      await zeraTravas(c);
      expect(erro?.code).toBe("P0001");
      expect(String(erro?.message)).toContain("obrig993_down");
      expect(await md5Vivo(c, SIG_SCL)).toBe(estranho);
    });
  });

  it("_down_drop: exige a GUC e o _down antes; recusa enquanto OUTRA função citar o catálogo ou o _core; com tudo certo apaga tabela, RPC, _core, colunas e catálogo; 2× = no-op; a ida volta do zero", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL lock_timeout = '3s'");
      await garanteDepois(c);
      const tentaDrop = async (_: string) => {
        await c.query("SAVEPOINT d");
        try {
          await aplicarArquivo(c, DROP);
          await c.query("RELEASE SAVEPOINT d");
          return null;
        } catch (e: any) {
          await c.query("ROLLBACK TO SAVEPOINT d");
          return e as { code?: string; message: string };
        } finally {
          await zeraTravas(c);
        }
      };
      // 1) sem a GUC
      let e = await tentaDrop("sem guc");
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("obrig993_down_drop");
      await c.query("SELECT set_config($1, 'sim', true)", [GUC_DROP]);
      // 2) a GUC sem o _down (salvar_config_loja ainda é o texto desta migration)
      e = await tentaDrop("sem down");
      expect(e?.code).toBe("P0001");
      expect(e?.message).toMatch(/_down|down antes|rode o _down/);
      await aplica(c, DOWN);
      // 3) outra função cita o catálogo (994000 ainda viva): recusa e nada some
      await c.query(`CREATE OR REPLACE FUNCTION public._obrig_teste_cita() RETURNS text LANGUAGE sql AS $f$ SELECT (public._obrig_catalogo())[1]::text $f$`);
      e = await tentaDrop("cita catalogo");
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("_obrig_teste_cita");
      expect(await existeFuncao(c, SIG_CATALOGO)).toBe(true);
      await c.query("CREATE OR REPLACE FUNCTION public._obrig_teste_cita() RETURNS text LANGUAGE sql AS $f$ SELECT public._obrig_definir_permitidos_core(NULL, NULL)::text $f$");
      e = await tentaDrop("cita core");
      expect(e?.code).toBe("P0001");
      expect(e?.message).toContain("_obrig_teste_cita");
      await c.query("DROP FUNCTION public._obrig_teste_cita()");
      // 3b) as migrations seguintes (994000 em diante) CITAM o catálogo: pela ordem LIFO elas saem ANTES (obrig-helpers); sem isto a guarda recusaria, e é o que ela deve fazer
      await dropObrigSePreciso(c);
      // 4) tudo certo
      e = await tentaDrop("ok");
      expect(e).toBeNull();
      for (const sig of [SIG_CATALOGO, SIG_CORE, SIG_RPC]) expect(await existeFuncao(c, sig), sig).toBe(false);
      expect((await um<{ t: string | null }>(c, `SELECT to_regclass('${TABELA}')::text AS t`)).t).toBeNull();
      expect((await linhaCfg(c)).obrig_colunas).toBeUndefined();
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_constraint WHERE conname = 'tenant_config_obrig_colunas_chk'")).n).toBe(0);
      expect(await md5Vivo(c, SIG_SCL)).toBe(MD5_ANTES);
      // 5) 2× = no-op
      e = await tentaDrop("2x");
      expect(e).toBeNull();
      // 6) a ida volta do zero
      await aplica(c, MIG);
      expect(await md5Vivo(c, SIG_SCL)).toBe(regDaMigration().MD5[SIG_SCL].depois);
      expect((await um<{ n: number }>(c, "SELECT cardinality(public._obrig_catalogo()) AS n")).n).toBe(39);
      expect((await linhaCfg(c)).obrig_exige_envio).toBe(true);
      await comoUsuario(c, U);
      expect((await um<{ r: string[] }>(c, "SELECT public.obrig_definir_permitidos($1, ARRAY['ncm_preenchido']) AS r", [T])).r).toEqual(["ncm_preenchido"]);
    });
  });

  it("guarda das colunas (obrig993_col): coluna já existente com OUTRA forma → a ida recusa (P0001) e nada muda", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL lock_timeout = '3s'");
      await garanteDepois(c);
      await aplica(c, DOWN);
      await c.query("ALTER TABLE public.tenant_config ALTER COLUMN obrig_exige_envio SET DEFAULT false");
      await c.query("SAVEPOINT g");
      let erro: any = null;
      try {
        await aplicarArquivo(c, MIG);
      } catch (e) {
        erro = e;
      }
      await c.query("ROLLBACK TO SAVEPOINT g");
      await zeraTravas(c);
      expect(erro?.code).toBe("P0001");
      expect(String(erro?.message)).toContain("obrig993_col");
      expect(await md5Vivo(c, SIG_SCL)).toBe(MD5_ANTES);
    });
  });
});
