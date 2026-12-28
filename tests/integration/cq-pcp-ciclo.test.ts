/**
 * CQ do PCP (Deploy F, Tarefa 1) - ciclo de vida das migrations 999900/999910: registro dos md5, ida 2x, NEUTRO e volta, ida por cima do NEUTRO,
 * volta LIFO e o portao unico da Expedicao (`_cq_liberado`, conferido DEPOIS da trava; achado I-B).
 *
 * Tudo em `withTx` (BEGIN...ROLLBACK): nada fica gravado, nem o `_down_drop`. A frente e aplicada DENTRO da transacao quando ainda nao esta viva.
 * Rodar UM arquivo por vez, com caminho literal:
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/cq-pcp-ciclo.test.ts --no-file-parallelism
 * Os 5 pares DEPOIS/NEUTRO vem do script `.superpowers/sdd/2026-12-28-deploy-f/mig/md5-cq-pcp.sh` (ele mede e imprime; este teste confere que os 5 lugares
 * do arquivo dizem a mesma coisa e que o texto vivo e o do cabecalho).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, ehBancoLocal, um } from "./db";
import {
  CQ_PCP_ARQUIVOS as A,
  CQ_PCP_FUNCOES,
  MD5_CQ_PCP,
  aplicaArquivoCq,
  aplicaCqPcp,
  comoUsuario,
  md5Fn,
  palcoCqPcp,
  voltaCqPcpSePreciso,
} from "./cq-pcp-helpers";

const RODA = hasDb && ehBancoLocal();
const T_MAX = 120_000;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const CORE = "public._salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)";
const SCL = "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)";
const NUMJSON = "public._auditoria_numjson_ok(text,text)";

const le = (rel: string) => readFileSync(ROOT + rel, "utf8");

/** O bloco ACCEPTED-MD5 do cabecalho da 999900: assinatura -> { antes?, depois, neutro? }. */
function cabecalho(): Map<string, { antes?: string; depois?: string; neutro?: string }> {
  const m = new Map<string, { antes?: string; depois?: string; neutro?: string }>();
  let atual: string | null = null;
  for (const l of le(A.ida900).split("\n")) {
    if (!l.startsWith("--")) break;
    const sig = l.match(/^--\s+(public\.[A-Za-z0-9_]+\(.*\))\s*$/);
    if (sig) {
      atual = sig[1];
      m.set(atual, {});
      continue;
    }
    const v = l.match(/^--\s+(ANTES|DEPOIS|NEUTRO)\s+([0-9a-f]{32})/);
    if (v && atual) (m.get(atual) as Record<string, string>)[v[1].toLowerCase()] = v[2];
  }
  return m;
}

/** `('assinatura', 'md5', 'md5')` (guarda: depois, neutro) e `('assinatura', 'md5')` (pos-condicao: um so) das VALUES de um arquivo. */
function valores(sql: string): { triplas: Map<string, [string, string]>; pares: Map<string, string> } {
  const triplas = new Map<string, [string, string]>();
  const pares = new Map<string, string>();
  for (const x of sql.matchAll(/\('(public\.[^']+)',\s*'([0-9a-f]{32})',\s*'([0-9a-f]{32})'\)/g)) triplas.set(x[1], [x[2], x[3]]);
  for (const x of sql.matchAll(/\('(public\.[^']+)',\s*'([0-9a-f]{32})'\)/g)) pares.set(x[1], x[2]);
  return { triplas, pares };
}

const falha = async (p: Promise<unknown>, re: RegExp) => {
  const e: any = await p.then(
    () => null,
    (x) => x,
  );
  expect(e, "devia ter recusado").not.toBeNull();
  expect(String(e?.message ?? e)).toMatch(re);
};

async function retrato(c: Client) {
  const q = async (sql: string) => (await c.query(sql)).rows;
  return {
    funcoes: await Promise.all([...CQ_PCP_FUNCOES, SCL, NUMJSON].map((s) => md5Fn(c, s))),
    acl: await q(`SELECT p.oid::regprocedure::text AS f, coalesce(p.proacl::text, '') AS acl, p.prosecdef, coalesce(p.proconfig::text, '') AS cfg
                    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_producao_cq_pcp_unico','_salvar_cq_pcp_core','salvar_cq_pcp','_reabrir_cq_pcp_core','reabrir_cq_pcp') ORDER BY 1`),
    gatilhos: await q(`SELECT tgname, tgenabled::text AS h FROM pg_trigger WHERE tgrelid = 'public.producao_cq_pcp'::regclass AND NOT tgisinternal ORDER BY 1`),
    policies: await q(`SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'producao_cq_pcp' ORDER BY 1`),
    colunas: await q(`SELECT attname, format_type(atttypid, atttypmod) AS tipo, attnotnull, pg_get_expr(d.adbin, d.adrelid) AS padrao
                        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                       WHERE a.attrelid IN ('public.tenant_config'::regclass, 'public.producao_cq_pcp'::regclass) AND a.attnum > 0 AND NOT a.attisdropped
                         AND (a.attrelid = 'public.producao_cq_pcp'::regclass OR a.attname LIKE 'cq\\_pcp\\_%') ORDER BY a.attrelid::text, a.attnum`),
    indices: await q(`SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'producao_cq_pcp' ORDER BY 1`),
    tabela: await q(`SELECT relacl::text AS acl, relrowsecurity, relforcerowsecurity, relreplident::text AS ri FROM pg_class WHERE oid = 'public.producao_cq_pcp'::regclass`),
    publicada: await q(`SELECT count(*)::int AS n FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'producao_cq_pcp'`),
  };
}

const colunasCq = async (c: Client) =>
  Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname LIKE 'cq\\_pcp\\_%' AND NOT attisdropped")).n);

describe.skipIf(!RODA)("cq-pcp-ciclo: registro de md5, ida 2x, NEUTRO, volta LIFO e portao unico", () => {
  it("registro: os md5 do cabecalho ACCEPTED-MD5 da 999900 batem com as VALUES da guarda, das pos-condicoes, do _down e do _down_drop", () => {
    const cab = cabecalho();
    expect([...cab.keys()].sort()).toEqual([SCL, ...CQ_PCP_FUNCOES].sort());
    expect(cab.get(SCL)).toEqual({ antes: MD5_CQ_PCP.configLoja999700, depois: MD5_CQ_PCP.configLoja999900 });
    const ida = le(A.ida900);
    const down = le(A.down900);
    const drop = le(A.drop900);
    const vIda = valores(ida);
    const vDown = valores(down);
    const vDrop = valores(drop);
    for (const sig of CQ_PCP_FUNCOES) {
      const h = cab.get(sig);
      expect(h?.depois, `cabecalho ${sig}: DEPOIS`).toMatch(/^[0-9a-f]{32}$/);
      expect(h?.neutro, `cabecalho ${sig}: NEUTRO`).toMatch(/^[0-9a-f]{32}$/);
      expect(vIda.triplas.get(sig), `guarda da ida: ${sig}`).toEqual([h?.depois, h?.neutro]);
      expect(vIda.pares.get(sig), `pos-condicao da ida: ${sig}`).toBe(h?.depois);
      expect(vDown.triplas.get(sig), `guarda do _down: ${sig}`).toEqual([h?.depois, h?.neutro]);
      expect(vDown.pares.get(sig), `pos-condicao do _down: ${sig}`).toBe(h?.neutro);
      expect(vDrop.pares.get(sig), `guarda do _down_drop: ${sig}`).toBe(h?.neutro);
    }
    expect(vIda.triplas.size).toBe(5);
    expect(vIda.pares.size).toBe(5);
    expect(vDown.triplas.size).toBe(5);
    expect(vDown.pares.size).toBe(5);
    expect(vDrop.pares.size).toBe(5);
    expect(vDrop.triplas.size).toBe(0);
    // salvar_config_loja: a ida aceita ANTES e DEPOIS, o _down aceita os dois e volta ao ANTES; o _down_drop recusa se ainda e o DEPOIS
    expect(ida.split(MD5_CQ_PCP.configLoja999900).length - 1).toBeGreaterThanOrEqual(3);
    expect(down).toContain(MD5_CQ_PCP.configLoja999900);
    expect(down).toContain(MD5_CQ_PCP.configLoja999700);
    expect(drop).toContain(MD5_CQ_PCP.configLoja999900);
    // o NEUTRO do _core nao muda com a correcao (assinatura igual) e e o que a sentinela `cqPcpViva` usa
    expect(cab.get(CORE)?.neutro).toBe(MD5_CQ_PCP.coreNeutro);
  });

  it("drop_sem_set_constraints: o _down_drop nao tem mais o `SET CONSTRAINTS ALL IMMEDIATE/DEFERRED` (nao fazia nada)", () => {
    expect(le(A.drop900)).not.toMatch(/SET CONSTRAINTS/i);
  });

  it(
    "vivo_igual_ao_arquivo: depois de aplicaCqPcp, o texto vivo das 5 funcoes e o DEPOIS do cabecalho (acusa frente viva com texto velho)",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const cab = cabecalho();
        for (const sig of CQ_PCP_FUNCOES) expect(await md5Fn(c, sig), sig).toBe(cab.get(sig)?.depois);
        expect(await md5Fn(c, SCL)).toBe(MD5_CQ_PCP.configLoja999900);
        expect(await md5Fn(c, NUMJSON)).toBe(MD5_CQ_PCP.numjsonDepois);
      }),
    T_MAX,
  );

  it(
    "ida_2x: aplicar a 999900 duas vezes passa e nao muda nada",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const p = await palcoCqPcp(c);
        await comoUsuario(c, p.editor, () => c.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, false, NULL)", [p.modeloId, JSON.stringify([{ chave: "m-x", rotulo: "X", manual: true, medidas: [] }])]));
        const antes = await retrato(c);
        const linhasAntes = (await c.query("SELECT * FROM public.producao_cq_pcp ORDER BY id")).rows;
        await aplicaArquivoCq(c, A.ida900);
        expect(await retrato(c)).toEqual(antes);
        expect((await c.query("SELECT * FROM public.producao_cq_pcp ORDER BY id")).rows).toEqual(linhasAntes);
        await aplicaArquivoCq(c, A.ida910);
        expect(await retrato(c)).toEqual(antes);
      }),
    T_MAX,
  );

  it(
    "neutro_e_volta: _down -> as 5 funcoes no NEUTRO, salvar_cq_pcp devolve 'cq_pcp_desativado', tabela e 4 colunas ficam, salvar_config_loja = e7133f6e",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const p = await palcoCqPcp(c);
        await comoUsuario(c, p.editor, () => c.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, false, NULL)", [p.modeloId, JSON.stringify([{ chave: "m-x", rotulo: "X", manual: true, medidas: [] }])]));
        await voltaCqPcpSePreciso(c);
        const cab = cabecalho();
        for (const sig of CQ_PCP_FUNCOES) expect(await md5Fn(c, sig), `NEUTRO de ${sig}`).toBe(cab.get(sig)?.neutro);
        await falha(comoUsuario(c, p.editor, () => c.query("SELECT public.salvar_cq_pcp($1, '[]'::jsonb, false, NULL)", [p.modeloId])), /^cq_pcp_desativado$/);
        await falha(comoUsuario(c, p.editor, () => c.query("SELECT public.reabrir_cq_pcp($1, NULL)", [p.modeloId])), /^cq_pcp_desativado$/);
        expect(await um(c, "SELECT to_regclass('public.producao_cq_pcp') IS NOT NULL AS ok")).toEqual({ ok: true });
        expect(await colunasCq(c)).toBe(4);
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId])).n)).toBe(1);
        expect(await md5Fn(c, SCL)).toBe(MD5_CQ_PCP.configLoja999700);
        expect(await md5Fn(c, NUMJSON)).toBe(MD5_CQ_PCP.numjsonAntes);
      }),
    T_MAX,
  );

  it(
    "ida_por_cima_do_neutro: _down -> ida de novo -> DEPOIS em tudo e as medidas salvas continuam",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const p = await palcoCqPcp(c);
        const linhas = [
          { chave: "busto", rotulo: "BUSTO", manual: false, medidas: [{ tam: "38", cm: 92.5 }] },
          { chave: "m-gola", rotulo: "GOLA", manual: true, medidas: [{ tam: "38", cm: 10 }] },
        ];
        await comoUsuario(c, p.editor, () => c.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, false, NULL)", [p.modeloId, JSON.stringify(linhas)]));
        const guardadas = (await c.query("SELECT linhas, rev, status FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId])).rows[0];
        expect(guardadas.linhas).toEqual(linhas);

        await voltaCqPcpSePreciso(c);
        const cab = cabecalho();
        expect(await md5Fn(c, CORE)).toBe(cab.get(CORE)?.neutro);
        await aplicaCqPcp(c); // por cima do NEUTRO: 999900, depois 999910
        for (const sig of CQ_PCP_FUNCOES) expect(await md5Fn(c, sig), `DEPOIS de ${sig}`).toBe(cab.get(sig)?.depois);
        expect(await md5Fn(c, SCL)).toBe(MD5_CQ_PCP.configLoja999900);
        expect(await md5Fn(c, NUMJSON)).toBe(MD5_CQ_PCP.numjsonDepois);

        const depois = (await c.query("SELECT linhas, rev, status FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId])).rows[0];
        expect(depois).toEqual(guardadas);
        // e a RPC volta a gravar sobre a linha que ja existia
        const r = await comoUsuario(c, p.editor, async () => (await c.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, true, $3) AS r", [p.modeloId, JSON.stringify(linhas), guardadas.rev])).rows[0].r);
        expect(r.status).toBe("confirmado");
        expect(r.rev).toBe(guardadas.rev + 1);
      }),
    T_MAX,
  );

  it(
    "lifo_recusas: _down_drop antes do _down recusa; com a 999910 viva recusa",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        await c.query("SELECT set_config('app.confirmo_apagar_cq_pcp', 'sim', true)");
        // sem o _down antes
        await falha(aplicaArquivoCq(c, A.drop900), /cqpcp999900_down_drop: rode o _down antes/);
        expect(await um(c, "SELECT to_regclass('public.producao_cq_pcp') IS NOT NULL AS ok")).toEqual({ ok: true });
        // com o _down da 999900 feito, mas a 999910 ainda viva: a guarda varre prosrc e acha a funcao da Auditoria
        await aplicaArquivoCq(c, A.down900);
        await falha(aplicaArquivoCq(c, A.drop900), /cqpcp999900_down_drop: outras funcoes ainda citam objetos da 999900 \(.*_auditoria_numjson_ok.*\)/);
        expect(await um(c, "SELECT to_regclass('public.producao_cq_pcp') IS NOT NULL AS ok")).toEqual({ ok: true });
      }),
    T_MAX,
  );

  it(
    "lifo: 999910_down -> 999900_down -> _down_drop termina com 0 tabela, 0 coluna cq_pcp_*, 0 funcao",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        await c.query("SELECT set_config('app.confirmo_apagar_cq_pcp', 'sim', true)");
        await aplicaArquivoCq(c, A.down910);
        expect(await md5Fn(c, NUMJSON)).toBe(MD5_CQ_PCP.numjsonAntes);
        await aplicaArquivoCq(c, A.down900);
        await aplicaArquivoCq(c, A.drop900);
        expect(await um(c, "SELECT to_regclass('public.producao_cq_pcp') IS NULL AS ok")).toEqual({ ok: true });
        expect(await colunasCq(c)).toBe(0);
        for (const sig of CQ_PCP_FUNCOES) expect(await md5Fn(c, sig), `${sig} some`).toBeNull();
        expect(
          Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('_producao_cq_pcp_unico','_salvar_cq_pcp_core','salvar_cq_pcp','_reabrir_cq_pcp_core','reabrir_cq_pcp')")).n),
        ).toBe(0);
        expect(await md5Fn(c, SCL)).toBe(MD5_CQ_PCP.configLoja999700);
      }),
    T_MAX,
  );

  it(
    "portao_unico: o texto de _salvar_cq_pcp_core chama _cq_liberado e nao repete o predicado da Expedicao",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [CORE])).d;
        expect(def).toContain("public._cq_liberado(");
        expect(def).not.toContain("categorias_terceirizado");
        expect(def).not.toContain("producao_terceirizados");
        expect(def).not.toContain("controle_qualidade");
        expect((def.match(/_cq_liberado/g) ?? []).length).toBe(1);
      }),
    T_MAX,
  );

  it(
    "portao_depois_da_trava: no texto de _salvar_cq_pcp_core, pg_advisory_xact_lock aparece ANTES de _cq_liberado (achado I-B)",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [CORE])).d;
        const trava = def.indexOf("pg_advisory_xact_lock");
        const portao = def.indexOf("_cq_liberado");
        expect(trava).toBeGreaterThan(-1);
        expect(portao).toBeGreaterThan(-1);
        expect(trava).toBeLessThan(portao);
        // a ordem dos erros nao muda: o portao vem antes de ler a linha do CQ do PCP (SELECT ... FOR UPDATE)
        expect(portao).toBeLessThan(def.indexOf("FOR UPDATE"));
      }),
    T_MAX,
  );

  it(
    "palco_origens: o palco monta interno, revenda e importado com a Expedicao liberada (a Tarefa 4 usa as 3 origens)",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        for (const origem of ["interno", "revenda", "importado"] as const) {
          const p = await palcoCqPcp(c, { origem });
          expect((await um<{ o: string }>(c, "SELECT origem AS o FROM public.modelos WHERE id = $1", [p.modeloId])).o).toBe(origem);
          expect((await um<{ l: boolean }>(c, "SELECT public._cq_liberado($1) AS l", [p.cadId])).l, `Expedicao liberada (${origem})`).toBe(true);
          const r = await comoUsuario(c, p.editor, async () => (await c.query("SELECT public.salvar_cq_pcp($1, '[]'::jsonb, false, NULL) AS r", [p.modeloId])).rows[0].r);
          expect(r.status, origem).toBe("pendente");
        }
      }),
    T_MAX,
  );

  it(
    "portao_barra_e_libera: Expedicao pendente -> cq_pcp_expedicao_pendente; confirmada -> grava (o portao unico faz o mesmo que o predicado antigo)",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const pendente = await palcoCqPcp(c, { expedicao: "pendente" });
        await falha(
          comoUsuario(c, pendente.editor, () => c.query("SELECT public.salvar_cq_pcp($1, '[]'::jsonb, false, NULL)", [pendente.modeloId])),
          /^cq_pcp_expedicao_pendente$/,
        );
        const ok = await palcoCqPcp(c, { expedicao: "confirmada" });
        const r = await comoUsuario(c, ok.editor, async () => (await c.query("SELECT public.salvar_cq_pcp($1, '[]'::jsonb, false, NULL) AS r", [ok.modeloId])).rows[0].r);
        expect(r.status).toBe("pendente");
        expect(r.rev).toBe(1);
      }),
    T_MAX,
  );
});
