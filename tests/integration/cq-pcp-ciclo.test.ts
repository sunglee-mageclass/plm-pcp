/**
 * CQ do PCP (Deploy F, Tarefas 1 e 5) - ciclo de vida das migrations 999900/999910/999920: registro dos md5, ida 2x, NEUTRO e volta, ida por cima do NEUTRO,
 * volta LIFO (999920_down -> 999910_down -> 999900_down; o `_down_drop` da 999920 e o da 999900 por ultimo) e o portao unico da Expedicao
 * (`_cq_liberado`, conferido DEPOIS da trava; achado I-B).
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
  LINHA_OK,
  MD5_CQ_PCP,
  NEUTRO_REBAIXA,
  aplicaArquivoCq,
  aplicaCqPcp,
  arquivos999920,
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
const REBAIXA = "public.fn_rebaixa_cq_pcp()";
const CONFIRMA_DROP900 = "app.confirmo_apagar_cq_pcp";
const CONFIRMA_DROP920 = "app.confirmo_apagar_cq_pcp_rebaixa";

const le = (rel: string) => readFileSync(ROOT + rel, "utf8");

/** O bloco ACCEPTED-MD5 do cabecalho de uma migration (padrao: a 999900): assinatura -> { antes?, depois, neutro? }. */
function cabecalho(arquivo: string = A.ida900): Map<string, { antes?: string; depois?: string; neutro?: string }> {
  const m = new Map<string, { antes?: string; depois?: string; neutro?: string }>();
  let atual: string | null = null;
  for (const l of le(arquivo).split("\n")) {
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

/** A 999920 no que importa para o ciclo: texto da funcao, ACL e os 5 gatilhos (tabela, nome, estado e definicao) que a usam. */
async function retratoRebaixa(c: Client) {
  const q = async (sql: string) => (await c.query(sql)).rows;
  return {
    md5: await md5Fn(c, REBAIXA),
    funcao: await q(`SELECT p.prosecdef, coalesce(p.proconfig::text, '') AS cfg, coalesce(p.proacl::text, '') AS acl FROM pg_proc p WHERE p.oid = to_regprocedure('${REBAIXA}')`),
    gatilhos: await q(`SELECT tgrelid::regclass::text AS tabela, tgname, tgenabled::text AS h, pg_get_triggerdef(oid) AS def
                         FROM pg_trigger WHERE tgname LIKE 'trg\\_rebaixa\\_cq\\_pcp%' AND NOT tgisinternal ORDER BY 1, 2`),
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

  it("registro_999920: o cabecalho ACCEPTED-MD5 da 999920 bate com a guarda e a pos-condicao da ida, do _down e do _down_drop, e com NEUTRO_REBAIXA; os 3 arquivos so tem ASCII", () => {
    const a = arquivos999920();
    expect(a, "os 3 arquivos da 999920 (ida, _down, _down_drop)").not.toBeNull();
    const cab = cabecalho(a!.ida);
    expect([...cab.keys()]).toEqual([REBAIXA]);
    const { depois, neutro } = cab.get(REBAIXA) ?? {};
    expect(depois).toMatch(/^[0-9a-f]{32}$/);
    expect(neutro).toMatch(/^[0-9a-f]{32}$/);
    expect(depois).not.toBe(neutro);
    expect(neutro, "NEUTRO_REBAIXA (sentinela dos helpers) = o NEUTRO do cabecalho").toBe(NEUTRO_REBAIXA);
    const ida = le(a!.ida);
    const down = le(a!.down);
    const drop = le(a!.drop);
    const conta = (txt: string, x: string) => txt.split(x).length - 1;
    expect(ida, "guarda da ida").toContain(`IF v NOT IN ('${depois}', '${neutro}')`);
    expect(ida, "pos-condicao da ida").toContain(`IS DISTINCT FROM '${depois}' THEN`);
    expect(conta(ida, depois!), "DEPOIS na ida: cabecalho + guarda + pos").toBe(3);
    expect(conta(ida, neutro!), "NEUTRO na ida: cabecalho + guarda").toBe(2);
    expect(down, "guarda do _down").toContain(`IF v NOT IN ('${depois}', '${neutro}')`);
    expect(down, "pos-condicao do _down").toContain(`IS DISTINCT FROM '${neutro}' THEN`);
    expect(drop, "guarda do _down_drop").toContain(`IS DISTINCT FROM '${neutro}' THEN`);
    expect(drop, "o _down_drop so aceita o NEUTRO").not.toContain(depois!);
    for (const [nome, txt] of [["ida", ida], ["_down", down], ["_down_drop", drop]] as const) expect(/^[\x00-\x7f]*$/.test(txt), `${nome} so ASCII`).toBe(true);
    // 1 BEGIN e 1 COMMIT em linha propria, em cada arquivo (o harness mig-txn e o md5-cq-pcp.sh tiram os dois)
    for (const [nome, txt] of [["ida", ida], ["_down", down], ["_down_drop", drop]] as const) {
      expect((txt.match(/^[ \t]*BEGIN[ \t]*;[ \t]*$/gim) ?? []).length, `${nome}: BEGIN`).toBe(1);
      expect((txt.match(/^[ \t]*COMMIT[ \t]*;[ \t]*$/gim) ?? []).length, `${nome}: COMMIT`).toBe(1);
    }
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
        const a = arquivos999920();
        if (a) expect(await md5Fn(c, REBAIXA), REBAIXA).toBe(cabecalho(a.ida).get(REBAIXA)?.depois);
      }),
    T_MAX,
  );

  it(
    "rebaixa_ciclo: 999920 ida 2x sem mudar nada; _down (2x) deixa a funcao NEUTRA com os 5 gatilhos de pe e a ACL fechada; neutra nao rebaixa; ida por cima volta a rebaixar",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const a = arquivos999920()!;
        const cab = cabecalho(a.ida).get(REBAIXA);
        const viva = await retratoRebaixa(c);
        expect(viva.md5).toBe(cab?.depois);
        expect(viva.gatilhos.map((g: any) => `${g.tabela}.${g.tgname}`)).toEqual([
          "cad.trg_rebaixa_cq_pcp_cad",
          "controle_qualidade.trg_rebaixa_cq_pcp",
          "controle_qualidade.trg_rebaixa_cq_pcp_del",
          "producao_terceirizados.trg_rebaixa_cq_pcp_serv_ins",
          "producao_terceirizados.trg_rebaixa_cq_pcp_serv_upd",
        ]);
        expect(viva.gatilhos.every((g: any) => g.h === "O")).toBe(true);
        expect(viva.funcao).toHaveLength(1);
        expect(viva.funcao[0].prosecdef).toBe(true);
        expect(viva.funcao[0].cfg).toBe("{search_path=public}");
        // a ACL: nem PUBLIC, nem anon, nem authenticated (so o dono e o service_role)
        expect(viva.funcao[0].acl).not.toMatch(/(^|[{,])=|anon=|authenticated=/);
        expect(
          (await um<{ ok: boolean }>(c, "SELECT NOT (has_function_privilege('anon', $1, 'EXECUTE') OR has_function_privilege('authenticated', $1, 'EXECUTE')) AS ok", [REBAIXA])).ok,
        ).toBe(true);

        // ida 2x: nada muda
        await aplicaArquivoCq(c, a.ida);
        expect(await retratoRebaixa(c)).toEqual(viva);

        // com a funcao viva a Expedicao desfeita rebaixa; depois do _down (neutro) nao
        const p = await palcoCqPcp(c);
        await comoUsuario(c, p.editor, () => c.query("SELECT public.salvar_cq_pcp($1, $2::jsonb, true, NULL)", [p.modeloId, JSON.stringify([LINHA_OK])]));
        const status = async () => (await um<{ s: string }>(c, "SELECT status AS s FROM public.producao_cq_pcp WHERE modelo_id = $1", [p.modeloId])).s;
        expect(await status()).toBe("confirmado");

        await aplicaArquivoCq(c, a.down);
        const neutra = await retratoRebaixa(c);
        expect(neutra.md5).toBe(cab?.neutro);
        expect(neutra.md5).toBe(NEUTRO_REBAIXA);
        expect(neutra.gatilhos, "os 5 gatilhos ficam de pe").toEqual(viva.gatilhos);
        expect(neutra.funcao[0].acl).toBe(viva.funcao[0].acl);
        const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [REBAIXA])).s;
        expect(src.trim().replace(/\s+/g, " ")).toBe("BEGIN RETURN NULL; END");
        await aplicaArquivoCq(c, a.down); // _down 2x
        expect(await retratoRebaixa(c)).toEqual(neutra);

        await c.query("UPDATE public.controle_qualidade SET status = 'pendente' WHERE cad_id = $1", [p.cadId]);
        expect(await status(), "neutra: a Expedicao desfeita nao mexe no CQ do PCP").toBe("confirmado");

        // ida por cima do NEUTRO: a funcao volta ao DEPOIS e rebaixa de novo (a ida nao rebaixa retroativamente: o CQ do PCP segue confirmado ate a proxima mudanca)
        await aplicaArquivoCq(c, a.ida);
        expect(await retratoRebaixa(c)).toEqual(viva);
        expect(await status()).toBe("confirmado");
        await c.query("UPDATE public.controle_qualidade SET status = 'confirmado' WHERE cad_id = $1", [p.cadId]);
        expect(await status(), "reconfirmar a Expedicao nao mexe").toBe("confirmado");
        await c.query("UPDATE public.controle_qualidade SET status = 'pendente' WHERE cad_id = $1", [p.cadId]);
        expect(await status(), "viva de novo: a Expedicao desfeita rebaixa").toBe("pendente");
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
        if (arquivos999920()) expect(await md5Fn(c, REBAIXA), `NEUTRO de ${REBAIXA}`).toBe(NEUTRO_REBAIXA);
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
    "lifo_recusas: _down_drop da 999900 antes do _down recusa; com a 999910 viva ou com fn_rebaixa_cq_pcp viva recusa; o _down_drop da 999920 recusa sem o _down, sem confirmacao e com gatilho de outra funcao",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const a = arquivos999920()!;
        await c.query("SELECT set_config($1, 'sim', true)", [CONFIRMA_DROP900]);
        // sem o _down antes
        await falha(aplicaArquivoCq(c, A.drop900), /cqpcp999900_down_drop: rode o _down antes/);
        expect(await um(c, "SELECT to_regclass('public.producao_cq_pcp') IS NOT NULL AS ok")).toEqual({ ok: true });
        // com o _down da 999900 feito, mas a 999910 ainda viva: a guarda varre prosrc e acha a funcao da Auditoria; e a fn_rebaixa_cq_pcp (999920 ainda no DEPOIS)
        await aplicaArquivoCq(c, A.down900);
        await falha(aplicaArquivoCq(c, A.drop900), /cqpcp999900_down_drop: outras funcoes ainda citam objetos da 999900 \(.*_auditoria_numjson_ok.*\)/);
        await falha(aplicaArquivoCq(c, A.drop900), /cqpcp999900_down_drop: outras funcoes ainda citam objetos da 999900 \(.*fn_rebaixa_cq_pcp.*\)/);
        expect(await um(c, "SELECT to_regclass('public.producao_cq_pcp') IS NOT NULL AS ok")).toEqual({ ok: true });
        // sem a 999910, so a fn_rebaixa_cq_pcp (DEPOIS) barra o _down_drop da 999900
        await aplicaArquivoCq(c, A.down910);
        await falha(aplicaArquivoCq(c, A.drop900), /cqpcp999900_down_drop: outras funcoes ainda citam objetos da 999900 \(fn_rebaixa_cq_pcp\)/);

        // o _down_drop da 999920: sem a confirmacao da sessao
        await c.query("SELECT set_config($1, '', true)", [CONFIRMA_DROP920]);
        await falha(aplicaArquivoCq(c, a.drop), /cqpcp999920_down_drop: confirme na mesma sessao/);
        // com a confirmacao, mas a funcao ainda no DEPOIS
        await c.query("SELECT set_config($1, 'sim', true)", [CONFIRMA_DROP920]);
        await falha(aplicaArquivoCq(c, a.drop), /cqpcp999920_down_drop: rode o _down antes/);
        expect(await md5Fn(c, REBAIXA)).not.toBeNull();
        // depois do _down (neutra): um gatilho de OUTRA funcao com o nome de um dos 5 barra o DROP, e nada e apagado
        await aplicaArquivoCq(c, a.down);
        await c.query("DROP TRIGGER trg_rebaixa_cq_pcp_cad ON public.cad");
        await c.query("CREATE FUNCTION public._teste_outra_fn() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NULL; END $f$");
        await c.query("CREATE TRIGGER trg_rebaixa_cq_pcp_cad AFTER DELETE ON public.cad FOR EACH ROW EXECUTE FUNCTION public._teste_outra_fn()");
        await falha(aplicaArquivoCq(c, a.drop), /cqpcp999920_down_drop: o gatilho trg_rebaixa_cq_pcp_cad de cad chama outra funcao/);
        expect((await retratoRebaixa(c)).gatilhos).toHaveLength(5);
        expect(await md5Fn(c, REBAIXA)).toBe(NEUTRO_REBAIXA);
      }),
    T_MAX,
  );

  it(
    "lifo: 999920_down -> 999910_down -> 999900_down -> _down_drop da 999900 termina com 0 tabela, 0 coluna cq_pcp_*, 0 funcao da 999900; a fn_rebaixa_cq_pcp fica NEUTRA com os 5 gatilhos",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const a = arquivos999920()!;
        await c.query("SELECT set_config($1, 'sim', true)", [CONFIRMA_DROP900]);
        await aplicaArquivoCq(c, a.down);
        expect(await md5Fn(c, REBAIXA)).toBe(NEUTRO_REBAIXA);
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
        // a 999920 so sai no proprio _down_drop: a funcao neutra e os 5 gatilhos (que nao citam nada) ficam
        expect(await md5Fn(c, REBAIXA)).toBe(NEUTRO_REBAIXA);
        expect((await retratoRebaixa(c)).gatilhos).toHaveLength(5);
      }),
    T_MAX,
  );

  it(
    "lifo_com_drop920: ... -> _down_drop da 999920 (antes do da 999900) apaga os 5 gatilhos e a funcao; sem sobra; depois o da 999900 fecha tudo",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        const a = arquivos999920()!;
        await c.query("SELECT set_config($1, 'sim', true)", [CONFIRMA_DROP900]);
        await c.query("SELECT set_config($1, 'sim', true)", [CONFIRMA_DROP920]);
        await aplicaArquivoCq(c, a.down);
        await aplicaArquivoCq(c, A.down910);
        await aplicaArquivoCq(c, A.down900);
        await aplicaArquivoCq(c, a.drop);
        expect(await md5Fn(c, REBAIXA)).toBeNull();
        expect(
          Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_trigger WHERE tgname LIKE 'trg\\_rebaixa\\_cq\\_pcp%' AND NOT tgisinternal")).n),
          "0 gatilho",
        ).toBe(0);
        // o gatilho de outra frente (rebaixa do Lancado) nao foi tocado
        expect(await um(c, "SELECT to_regprocedure('public.fn_rebaixa_lancado_cq()') IS NOT NULL AS ok")).toEqual({ ok: true });
        // sem a funcao e sem os gatilhos, o _down_drop da 999920 de novo e um no-op (idempotente) e o da 999900 passa
        await aplicaArquivoCq(c, a.drop);
        await aplicaArquivoCq(c, A.drop900);
        expect(await um(c, "SELECT to_regclass('public.producao_cq_pcp') IS NULL AS ok")).toEqual({ ok: true });
        expect(await md5Fn(c, REBAIXA)).toBeNull();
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
