/**
 * Recebimento confirmado trava as etapas anteriores (Deploy F / 71o, Tarefa 1, migration 20261231999930) - ciclo de vida: registro dos md5, ida 2x, `_down` (FREIO) com o retrato das LINHAS,
 * ida por cima do NEUTRO, `_down_drop`, ACL e "o texto vivo e o do arquivo".
 *
 * Tudo em `withTx` (BEGIN...ROLLBACK): nada fica gravado, nem o `_down_drop`. A 999930 e aplicada DENTRO da transacao quando ainda nao esta viva.
 * Rodar UM arquivo por vez, com caminho literal:
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/exp-trava-ciclo.test.ts --no-file-parallelism
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Client } from "pg";
import { hasDb, withTx, ehBancoLocal, um, dbUrl, USER_TESTE } from "./db";
import { aplicaArquivoCq, md5Fn } from "./cq-pcp-helpers";
import {
  EXP_FUNCOES_AUXILIARES,
  EXP_FUNCOES_NEUTRAVEIS,
  EXP_FUNCOES_NOVAS,
  EXP_REDEFINIDAS,
  EXP_TRAVA,
  MSG_CONFIRMADO,
  MSG_PRE,
  NEUTRO_TRAVA_SERVICO,
  aplicaExpTrava,
  comoPostgres,
  confirma,
  contaServicos,
  como,
  ok,
  palcoConfirmado,
  palcoExpTrava,
  recusou,
  salvaCard,
  salvaServicos,
} from "./exp-trava-helpers";
import { EXP_TRAVA_AUXILIARES, EXP_TRAVA_NEUTRAVEIS, EXP_TRAVA_REDEFINIDAS } from "./exp-trava-dados";

const RODA = hasDb && ehBancoLocal();
const T_MAX = 180_000;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const CONFIRMA_DROP = "app.confirmo_apagar_exp_trava";
const SIGS_REDEF = Object.keys(EXP_REDEFINIDAS);
const SIGS16 = [...SIGS_REDEF, ...EXP_FUNCOES_NOVAS];
const NOMES_GATILHOS = ["trg_zz_exp_trava_servico", "trg_zz_exp_trava_origem", "trg_zz_exp_trava_devolucao", "trg_zz_exp_trava_modelo_etiquetas"];

const le = (rel: string) => readFileSync(ROOT + rel, "utf8");
const conta = (txt: string, x: string) => txt.split(x).length - 1;

type Hash = { antes?: string; depois?: string; neutro?: string };
/** O bloco ACCEPTED-MD5 do cabecalho da ida: assinatura -> { antes?, depois, neutro? }. */
function cabecalho(): Map<string, Hash> {
  const m = new Map<string, Hash>();
  let atual: string | null = null;
  for (const l of le(EXP_TRAVA.ida).split("\n")) {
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

/** `('assinatura', 'md5', 'md5')` (triplas) e `('assinatura', 'md5')` (pares) das VALUES de um arquivo. */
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

const regprocs = (sigs: readonly string[]) => sigs.map((s) => `to_regprocedure('${s}')`).join(", ");

/** O que o ciclo precisa comparar: texto (md5), ACL, configuracao e os 4 gatilhos (tabela, estado e definicao). */
async function retrato(c: Client) {
  const q = async (sql: string) => (await c.query(sql)).rows;
  return {
    funcoes: await (async () => {
      const r: Awaited<ReturnType<typeof md5Fn>>[] = [];
      for (const s of SIGS16) r.push(await md5Fn(c, s));
      return r;
    })(),
    acl: await q(`SELECT p.oid::regprocedure::text AS f, coalesce(p.proacl::text, '') AS acl, p.prosecdef, coalesce(p.proconfig::text, '') AS cfg
                    FROM pg_proc p WHERE p.oid = ANY (ARRAY[${regprocs(SIGS16)}]) ORDER BY 1`),
    gatilhos: await q(`SELECT tgrelid::regclass::text AS tabela, tgname, tgenabled::text AS h, pg_get_triggerdef(oid) AS def
                         FROM pg_trigger WHERE tgname LIKE 'trg\\_zz\\_exp\\_trava%' AND NOT tgisinternal ORDER BY 1, 2`),
  };
}

const semExecute = async (c: Client, sig: string) =>
  (
    await um<{ ok: boolean }>(
      c,
      `SELECT NOT (has_function_privilege('anon', $1, 'EXECUTE') OR has_function_privilege('authenticated', $1, 'EXECUTE')
                   OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure($1) AND a.grantee = 0)) AS ok`,
      [sig],
    )
  ).ok;

/** As 9 novas existem? (quantas.) */
const quantasNovas = async (c: Client) => {
  let n = 0;
  for (const s of EXP_FUNCOES_NOVAS) if ((await md5Fn(c, s)) !== null) n++;
  return n;
};
const quantosGatilhos = async (c: Client) => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_trigger WHERE tgname LIKE 'trg\\_zz\\_exp\\_trava%' AND NOT tgisinternal")).n);

/**
 * O retrato das LINHAS (nao "nao deu erro"): um INSERT GRAVOU a linha, um UPDATE MUDOU o valor, um DELETE APAGOU a linha, e um UPDATE de `origem` e de `enviado_cad` em `modelos` mudou de verdade.
 * `servicoCad` = o bloco ate costura do palco. Devolve o que leu, para o chamador comparar.
 */
async function escreveEConfere(c: Client, p: Awaited<ReturnType<typeof palcoExpTrava>>) {
  const novo = ok(await comoPostgres(c, "INSERT INTO public.producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo) VALUES ($1, $2, $3, true) RETURNING id", [p.cadId, p.T, p.catPre]))[0].id as string;
  const gravou = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.producao_terceirizados WHERE id = $1", [novo])).n);
  ok(await comoPostgres(c, "UPDATE public.producao_terceirizados SET data_enviado = '2026-12-05', quantidade_enviada = 21 WHERE id = $1", [p.preId]));
  const mudou = await um<{ d: string; q: number }>(c, "SELECT data_enviado::text AS d, quantidade_enviada AS q FROM public.producao_terceirizados WHERE id = $1", [p.preId]);
  ok(await comoPostgres(c, "DELETE FROM public.producao_terceirizados WHERE id = $1", [novo]));
  const apagou = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.producao_terceirizados WHERE id = $1", [novo])).n);
  // o 4o gatilho (modelo_etiquetas, so para quem grava como authenticated): INSERT grava, UPDATE muda e DELETE apaga de verdade (o corpo NEUTRO devolve OLD no DELETE, nunca NULL)
  const etq = (await um<{ id: string }>(c, "SELECT id FROM public.modelo_etiquetas WHERE modelo_id = $1 ORDER BY id LIMIT 1", [p.modeloId])).id;
  const etqNova = ok(await como(c, p.editor, "INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, numero, consumo, loss_percent) VALUES ($1, $2, $3, 2, 1, 0) RETURNING id", [p.T, p.modeloId, p.etq]))[0].id as string;
  const etqGravou = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelo_etiquetas WHERE id = $1", [etqNova])).n);
  ok(await como(c, p.editor, "UPDATE public.modelo_etiquetas SET loss_percent = 7 WHERE id = $1", [etq]));
  const etqMudou = Number((await um<{ v: string }>(c, "SELECT loss_percent AS v FROM public.modelo_etiquetas WHERE id = $1", [etq])).v);
  ok(await como(c, p.editor, "DELETE FROM public.modelo_etiquetas WHERE id = $1", [etqNova]));
  const etqApagou = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelo_etiquetas WHERE id = $1", [etqNova])).n);
  ok(await comoPostgres(c, "UPDATE public.modelos SET origem = 'revenda' WHERE id = $1", [p.modeloId]));
  const origem = (await um<{ o: string }>(c, "SELECT origem AS o FROM public.modelos WHERE id = $1", [p.modeloId])).o;
  ok(await comoPostgres(c, "UPDATE public.modelos SET enviado_cad = false WHERE id = $1", [p.modeloId]));
  const enviado = (await um<{ e: boolean }>(c, "SELECT enviado_cad AS e FROM public.modelos WHERE id = $1", [p.modeloId])).e;
  expect({ gravou, mudou, apagou, etqGravou, etqMudou, etqApagou, origem, enviado }, "retrato das linhas: INSERT gravou, UPDATE mudou, DELETE apagou (servicos e insumos), origem e enviado_cad mudaram").toEqual({
    gravou: 1,
    mudou: { d: "2026-12-05", q: 21 },
    apagou: 0,
    etqGravou: 1,
    etqMudou: 7,
    etqApagou: 0,
    origem: "revenda",
    enviado: false,
  });
}

describe.skipIf(!RODA)("exp-trava-ciclo: registro de md5, ida 2x, _down (FREIO), ida por cima do NEUTRO, _down_drop e ACL (999930)", () => {
  it("registro: o cabecalho ACCEPTED-MD5 bate com a guarda e a pos-condicao da ida, do _down e do _down_drop, e com as sentinelas dos helpers; 1 BEGIN e 1 COMMIT por arquivo", () => {
    const cab = cabecalho();
    expect([...cab.keys()].sort()).toEqual([...SIGS16].sort());
    expect(SIGS16, "7 redefinidas + 9 novas").toHaveLength(16);
    const ida = le(EXP_TRAVA.ida);
    const down = le(EXP_TRAVA.down);
    const drop = le(EXP_TRAVA.drop);
    const vIda = valores(ida);
    const vDown = valores(down);
    const vDrop = valores(drop);
    for (const sig of SIGS_REDEF) {
      const h = cab.get(sig) ?? {};
      expect(h.antes, `ANTES de ${sig} = o do brief e do helper`).toBe(EXP_REDEFINIDAS[sig]);
      expect(h.depois, `DEPOIS de ${sig}`).toMatch(/^[0-9a-f]{32}$/);
      expect(h.depois).not.toBe(h.antes);
      expect(vIda.triplas.get(sig), `guarda da ida: ${sig}`).toEqual([h.antes, h.depois]);
      expect(vIda.pares.get(sig), `pos-condicao da ida: ${sig}`).toBe(h.depois);
      expect(vDown.triplas.get(sig), `guarda do _down: ${sig}`).toEqual([h.antes, h.depois]);
      expect(vDown.pares.get(sig), `pos-condicao do _down: ${sig}`).toBe(h.antes);
      expect(drop, "o _down_drop nao cita as 7 redefinidas").not.toContain(sig);
      // ANTES: cabecalho + guarda (ida) + guarda (_down) + pos-condicao (_down); DEPOIS: cabecalho + guarda + pos (ida) + guarda (_down)
      expect(conta(ida, h.antes!), `ANTES de ${sig} na ida: cabecalho + guarda`).toBe(2);
      expect(conta(ida, h.depois!), `DEPOIS de ${sig} na ida: cabecalho + guarda + pos`).toBe(3);
      expect(conta(down, h.antes!), `ANTES de ${sig} no _down: guarda + pos`).toBe(2);
      expect(conta(down, h.depois!), `DEPOIS de ${sig} no _down: guarda`).toBe(1);
    }
    for (const sig of EXP_FUNCOES_NEUTRAVEIS) {
      const h = cab.get(sig) ?? {};
      expect(h.depois, `DEPOIS de ${sig}`).toMatch(/^[0-9a-f]{32}$/);
      expect(h.neutro, `NEUTRO de ${sig}`).toMatch(/^[0-9a-f]{32}$/);
      expect(h.depois).not.toBe(h.neutro);
      expect(vIda.triplas.get(sig), `guarda da ida: ${sig}`).toEqual([h.depois, h.neutro]);
      expect(vIda.pares.get(sig), `pos-condicao da ida: ${sig}`).toBe(h.depois);
      expect(vDown.triplas.get(sig), `guarda do _down: ${sig}`).toEqual([h.depois, h.neutro]);
      expect(vDown.pares.get(sig), `pos-condicao do _down: ${sig}`).toBe(h.neutro);
      expect(vDrop.pares.get(sig), `guarda do _down_drop: ${sig}`).toBe(h.neutro);
      expect(conta(ida, h.depois!), `DEPOIS de ${sig} na ida: cabecalho + guarda + pos`).toBe(3);
      expect(conta(ida, h.neutro!), `NEUTRO de ${sig} na ida: cabecalho + guarda`).toBe(2);
    }
    for (const sig of EXP_FUNCOES_AUXILIARES) {
      const h = cab.get(sig) ?? {};
      expect(h.depois, `DEPOIS de ${sig}`).toMatch(/^[0-9a-f]{32}$/);
      expect(h.neutro, `${sig} nao tem NEUTRO`).toBeUndefined();
      expect(vIda.pares.get(sig), `pos-condicao da ida: ${sig}`).toBe(h.depois);
      expect(vDown.pares.get(sig), `guarda do _down: ${sig}`).toBe(h.depois);
      expect(vDrop.pares.get(sig), `guarda do _down_drop: ${sig}`).toBe(h.depois);
      expect(conta(ida, h.depois!), `DEPOIS de ${sig} na ida: cabecalho + guarda + pos`).toBe(3);
    }
    expect(cab.get("public.fn_exp_trava_servico()")?.neutro, "NEUTRO_TRAVA_SERVICO (sentinela dos helpers) = o NEUTRO do cabecalho").toBe(NEUTRO_TRAVA_SERVICO);
    // `exp-trava-dados.ts` (lido pela cadeia das suites antigas: md5ModSucessor, s3bViva, volta em LIFO) = o cabecalho, funcao por funcao
    expect(EXP_TRAVA_REDEFINIDAS.map((r) => r.sig).sort(), "as 7 redefinidas dos dados = as 7 do cabecalho").toEqual([...SIGS_REDEF].sort());
    for (const r of EXP_TRAVA_REDEFINIDAS) expect(cab.get(r.sig), `dados x cabecalho: ${r.sig}`).toEqual({ antes: r.antes, depois: r.depois });
    for (const r of EXP_TRAVA_NEUTRAVEIS) expect(cab.get(r.sig), `dados x cabecalho: ${r.sig}`).toEqual({ depois: r.depois, neutro: r.neutro });
    for (const r of EXP_TRAVA_AUXILIARES) expect(cab.get(r.sig), `dados x cabecalho: ${r.sig}`).toEqual({ depois: r.depois });
    expect(ida, "guarda da ida confere o texto das 7").toContain("exptrava999930_md5");
    expect(drop, "o _down_drop exige a confirmacao").toContain(CONFIRMA_DROP);
    // o que e novo (cabecalho e as 9 funcoes) so tem ASCII (a mensagem do RAISE vira erro 5xx: erro-mensagem.ts); as 7 redefinidas levam o texto vivo, com acento
    const iniNovas = ida.indexOf("-- 9 funcoes novas");
    const iniRedef = ida.indexOf("-- 7 funcoes redefinidas");
    expect(iniNovas).toBeGreaterThan(0);
    expect(iniRedef).toBeGreaterThan(iniNovas);
    for (const [nome, txt] of [["cabecalho e guarda da ida", ida.slice(0, iniNovas)], ["as 9 funcoes novas", ida.slice(iniNovas, iniRedef)], ["_down_drop", drop]] as const) {
      expect(/^[\x00-\x7f]*$/.test(txt), `${nome}: so ASCII`).toBe(true);
    }
    for (const [nome, txt] of [["ida", ida], ["_down", down], ["_down_drop", drop]] as const) {
      expect((txt.match(/^[ \t]*BEGIN[ \t]*;[ \t]*$/gim) ?? []).length, `${nome}: BEGIN`).toBe(1);
      expect((txt.match(/^[ \t]*COMMIT[ \t]*;[ \t]*$/gim) ?? []).length, `${nome}: COMMIT`).toBe(1);
    }
    // sem GRANT/REVOKE nas 7 redefinidas (CREATE OR REPLACE preserva a ACL)
    for (const sig of SIGS_REDEF) expect(ida, `a ida nao mexe na ACL de ${sig}`).not.toMatch(new RegExp(`(GRANT|REVOKE)\\s+\\w+\\s+ON\\s+FUNCTION\\s+${sig.replace(/[()]/g, "\\$&")}`));
  });

  it(
    "vivo_igual_ao_arquivo: depois de aplicaExpTrava, o texto vivo das 16 funcoes e o DEPOIS do cabecalho e os 4 gatilhos estao de pe (acusa frente viva com texto velho)",
    () =>
      withTx(async (c) => {
        await aplicaExpTrava(c);
        const cab = cabecalho();
        for (const sig of SIGS16) expect(await md5Fn(c, sig), sig).toBe(cab.get(sig)?.depois);
        const g = (await retrato(c)).gatilhos;
        expect(g.map((x: any) => `${x.tabela}.${x.tgname}`)).toEqual([
          "modelo_etiquetas.trg_zz_exp_trava_modelo_etiquetas",
          "modelos.trg_zz_exp_trava_devolucao",
          "modelos.trg_zz_exp_trava_origem",
          "producao_terceirizados.trg_zz_exp_trava_servico",
        ]);
        expect(g.every((x: any) => x.h === "O")).toBe(true);
        // o do modelo_etiquetas so dispara para quem grava como authenticated/anon: o criterio mora no WHEN (dentro da funcao DEFINER, current_user seria o dono e a trava nunca valeria)
        const def = (g.find((x: any) => x.tgname === "trg_zz_exp_trava_modelo_etiquetas") as any).def as string;
        expect(def).toMatch(/BEFORE INSERT OR DELETE OR UPDATE ON public\.modelo_etiquetas FOR EACH ROW WHEN \(+CURRENT_USER = ANY \(ARRAY\['authenticated'::name, 'anon'::name\]\)+ EXECUTE FUNCTION fn_exp_trava_modelo_etiquetas\(\)$/);
      }),
    T_MAX,
  );

  it(
    "ida_2x_igual: aplicar a ida duas vezes passa e nao muda nada (funcoes, ACL, gatilhos e as linhas)",
    () =>
      withTx(async (c) => {
        const p = await palcoConfirmado(c);
        const antes = await retrato(c);
        const linhas = (await c.query("SELECT * FROM public.producao_terceirizados WHERE cad_id = $1 ORDER BY id", [p.cadId])).rows;
        await aplicaArquivoCq(c, EXP_TRAVA.ida);
        expect(await retrato(c)).toEqual(antes);
        expect((await c.query("SELECT * FROM public.producao_terceirizados WHERE cad_id = $1 ORDER BY id", [p.cadId])).rows).toEqual(linhas);
        const cab = cabecalho();
        for (const sig of SIGS16) expect(await md5Fn(c, sig), sig).toBe(cab.get(sig)?.depois);
      }),
    T_MAX,
  );

  it(
    "down_freio: _down (2x) -> as 7 voltam ao ANTES, as 5 ficam NEUTRAS, as 4 auxiliares e os 4 gatilhos ficam; nada e recusado e o retrato das linhas muda de verdade",
    () =>
      withTx(async (c) => {
        const p = await palcoConfirmado(c);
        const cab = cabecalho();
        const viva = await retrato(c);
        // viva: a escrita direta e recusada
        recusou(await comoPostgres(c, "UPDATE public.producao_terceirizados SET data_enviado = '2026-12-05' WHERE id = $1", [p.preId]));

        await aplicaArquivoCq(c, EXP_TRAVA.down);
        const neutra = await retrato(c);
        for (const sig of SIGS_REDEF) expect(await md5Fn(c, sig), `ANTES de ${sig}`).toBe(EXP_REDEFINIDAS[sig]);
        for (const sig of EXP_FUNCOES_NEUTRAVEIS) expect(await md5Fn(c, sig), `NEUTRO de ${sig}`).toBe(cab.get(sig)?.neutro);
        for (const sig of EXP_FUNCOES_AUXILIARES) expect(await md5Fn(c, sig), `${sig} fica no DEPOIS (inerte)`).toBe(cab.get(sig)?.depois);
        expect(neutra.gatilhos, "os 4 gatilhos ficam de pe, como estavam").toEqual(viva.gatilhos);
        // ACL: a das 7 nao mexe; as 5 neutras seguem sem EXECUTE para anon/authenticated/PUBLIC
        const aclDe = (r: typeof viva, sigs: readonly string[]) => r.acl.filter((x: any) => sigs.some((s) => s.replace("public.", "") === x.f));
        expect(aclDe(neutra, SIGS_REDEF)).toEqual(aclDe(viva, SIGS_REDEF));
        for (const sig of EXP_FUNCOES_NEUTRAVEIS) expect(await semExecute(c, sig), `${sig}: sem EXECUTE`).toBe(true);
        // o texto NEUTRO dos 4 gatilhos devolve a linha (DELETE devolve OLD): nada de RETURN NULL
        for (const nome of ["fn_exp_trava_servico", "fn_exp_trava_origem", "fn_exp_trava_devolucao", "fn_exp_trava_modelo_etiquetas"]) {
          const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [`public.${nome}()`])).s;
          expect(src.trim().replace(/\s+/g, " "), nome).toBe("BEGIN IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW; END");
        }
        // _down 2x: nada muda
        await aplicaArquivoCq(c, EXP_TRAVA.down);
        expect(await retrato(c)).toEqual(neutra);

        // nada e recusado, e as LINHAS mudam de verdade (um DELETE que devolvesse NULL nao apagaria; um INSERT, nao gravaria)
        await escreveEConfere(c, p);
        // pelas RPCs: o Salvar do card muda o material, o 1o Confirmar sem pre finalizado passa
        const q = await palcoExpTrava(c, { cq: "confirmado" }); // (palcoConfirmado reaplicaria a ida: aqui a 999930 fica NEUTRA)
        ok(await salvaCard(c, q, (a) => { a.cad!.tecidos[0].consumo_cad = 9; }, { completo: true }));
        expect(Number((await um<{ v: string }>(c, "SELECT consumo_cad AS v FROM public.cad_tecidos WHERE cad_id = $1", [q.cadId])).v)).toBe(9);
        const r = await palcoExpTrava(c, { preFinalizado: false });
        ok(await confirma(c, r));
        expect((await um<{ s: string }>(c, "SELECT status AS s FROM public.controle_qualidade WHERE cad_id = $1", [r.cadId])).s).toBe("confirmado");
        ok(await como(c, q.editor, "SELECT public.reverter_corte_tecido($1::uuid)", [q.cadId]));
        expect((await contaServicos(c, q.cadId)).total, "o reverter apagou os servicos").toBe(0);
      }),
    T_MAX,
  );

  it(
    "ida_por_cima_do_neutro: _down -> ida de novo -> DEPOIS em tudo (igual a antes do _down); as recusas voltam; num produto sem recebimento confirmado as linhas seguem mudando",
    () =>
      withTx(async (c) => {
        await aplicaExpTrava(c);
        const viva = await retrato(c);
        await aplicaArquivoCq(c, EXP_TRAVA.down);
        expect((await retrato(c)).funcoes).not.toEqual(viva.funcoes);
        await aplicaArquivoCq(c, EXP_TRAVA.ida); // por cima do NEUTRO
        expect(await retrato(c)).toEqual(viva);
        const cab = cabecalho();
        for (const sig of SIGS16) expect(await md5Fn(c, sig), `DEPOIS de ${sig}`).toBe(cab.get(sig)?.depois);

        // as recusas voltam
        const p = await palcoConfirmado(c);
        const e1 = recusou(await comoPostgres(c, "UPDATE public.producao_terceirizados SET data_enviado = '2026-12-05' WHERE id = $1", [p.preId]));
        expect(e1.msg).toMatch(MSG_CONFIRMADO);
        expect(recusou(await comoPostgres(c, "UPDATE public.modelos SET origem = 'revenda' WHERE id = $1", [p.modeloId])).msg).toMatch(MSG_CONFIRMADO);
        expect(recusou(await comoPostgres(c, "UPDATE public.modelos SET enviado_cad = false WHERE id = $1", [p.modeloId])).msg).toMatch(MSG_CONFIRMADO);
        expect(recusou(await como(c, p.editor, "SELECT public.reverter_corte_tecido($1::uuid)", [p.cadId])).msg).toMatch(MSG_CONFIRMADO);
        expect(recusou(await salvaCard(c, p, (a) => { a.cad!.tecidos[0].consumo_cad = 9; }, { completo: true })).msg).toMatch(MSG_CONFIRMADO);
        const sem = await palcoExpTrava(c, { preFinalizado: false });
        expect(recusou(await confirma(c, sem)).msg).toMatch(MSG_PRE);

        // num produto SEM recebimento confirmado a ida nao atrapalha: o mesmo retrato de linhas
        const livre = await palcoExpTrava(c);
        await escreveEConfere(c, livre);
        ok(await salvaServicos(c, await palcoExpTrava(c)));
      }),
    T_MAX,
  );

  it(
    "lifo_b5: o _down da B5 (20261103148000) so aceita aplicar_simulacao_modelo no texto da B5; com a 999930 viva ela esta em outro texto, depois do _down da 999930 volta ao DEPOIS da B5 (e as suites da B5 tiram a 999930 antes: voltaBk)",
    () =>
      withTx(async (c) => {
        const SIM = "public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)";
        const B5_DEPOIS = EXP_REDEFINIDAS[SIM]; // o ANTES da 999930 = o DEPOIS da B5 (bk-5-dados.ts)
        // a guarda do _down da B5 pina exatamente este texto (e e por isso que a 999930, por cima, tem de sair antes)
        const b5 = le("supabase/rollback/20261103148000_bk_otb_pagina_down.sql");
        expect(b5).toContain(`('public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)', '3e44d809ad10cde058c9ce5c619295b0', '${B5_DEPOIS}')`);
        await aplicaExpTrava(c);
        const viva = await md5Fn(c, SIM);
        expect(viva, "viva: a funcao esta no texto da 999930").toBe(cabecalho().get(SIM)?.depois);
        expect(viva, "e nao no da B5: o _down da B5 recusaria").not.toBe(B5_DEPOIS);
        await aplicaArquivoCq(c, EXP_TRAVA.down);
        expect(await md5Fn(c, SIM), "o _down da 999930 devolve o DEPOIS da B5").toBe(B5_DEPOIS);
        // a ida por cima do NEUTRO parte do mesmo ANTES e volta ao texto da 999930
        await aplicaArquivoCq(c, EXP_TRAVA.ida);
        expect(await md5Fn(c, SIM)).toBe(viva);
      }),
    T_MAX,
  );

  it(
    "guarda_texto_inesperado: funcao redefinida por outra frente (md5 fora de ANTES/DEPOIS) faz a ida e o _down recusarem, sem mudar nada",
    () =>
      withTx(async (c) => {
        await aplicaExpTrava(c);
        await aplicaArquivoCq(c, EXP_TRAVA.down);
        await c.query("ALTER FUNCTION public.reverter_corte_tecido(uuid) SET statement_timeout = '77s'");
        expect(await md5Fn(c, "public.reverter_corte_tecido(uuid)")).not.toBe(EXP_REDEFINIDAS["public.reverter_corte_tecido(uuid)"]);
        const antes = await retrato(c);
        await falha(aplicaArquivoCq(c, EXP_TRAVA.ida), /exptrava999930_md5: public\.reverter_corte_tecido\(uuid\) com texto inesperado/);
        await falha(aplicaArquivoCq(c, EXP_TRAVA.down), /exptrava999930_down: public\.reverter_corte_tecido\(uuid\) com texto inesperado/);
        expect(await retrato(c), "nada mudou").toEqual(antes);
        // auxiliar mexida: tambem recusa
        await c.query("ALTER FUNCTION public.reverter_corte_tecido(uuid) RESET statement_timeout");
        await c.query("ALTER FUNCTION public._exp_pre_finalizado(uuid) SET statement_timeout = '77s'");
        await falha(aplicaArquivoCq(c, EXP_TRAVA.ida), /exptrava999930_md5: public\._exp_pre_finalizado\(uuid\) com texto inesperado/);
        await falha(aplicaArquivoCq(c, EXP_TRAVA.down), /exptrava999930_down: public\._exp_pre_finalizado\(uuid\) com texto inesperado/);
      }),
    T_MAX,
  );

  it(
    "down_drop: sem a confirmacao recusa; com a ida viva recusa; com funcao de outra frente citando as novas ou gatilho de mesmo nome em outra funcao recusa; com tudo certo some tudo (9 funcoes, 4 gatilhos) e a ida refaz do zero",
    () =>
      withTx(async (c) => {
        await aplicaExpTrava(c);
        const cab = cabecalho();
        // sem a confirmacao (mesmo com o _down feito)
        await c.query("SELECT set_config($1, '', true)", [CONFIRMA_DROP]);
        await aplicaArquivoCq(c, EXP_TRAVA.down);
        await falha(aplicaArquivoCq(c, EXP_TRAVA.drop), /exptrava999930_down_drop: confirme na mesma sessao/);
        expect(await quantasNovas(c)).toBe(9);
        expect(await quantosGatilhos(c)).toBe(4);
        await c.query("SELECT set_config($1, 'sim', true)", [CONFIRMA_DROP]);

        // com a ida viva (as 5 fora do NEUTRO): recusa
        await aplicaArquivoCq(c, EXP_TRAVA.ida);
        await falha(aplicaArquivoCq(c, EXP_TRAVA.drop), /exptrava999930_down_drop: rode o _down antes \(public\.fn_exp_trava_servico\(\) ainda nao esta no texto neutro\)/);
        expect(await quantasNovas(c)).toBe(9);
        // com o _down feito mas uma funcao de outra frente citando uma das 9: a varredura acha
        await aplicaArquivoCq(c, EXP_TRAVA.down);
        await c.query("CREATE FUNCTION public._teste_cita_exp(_c uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT public._exp_pre_finalizado(_c) $$");
        await falha(aplicaArquivoCq(c, EXP_TRAVA.drop), /exptrava999930_down_drop: outras funcoes ainda citam as da 999930 \(_teste_cita_exp\)/);
        expect(await quantasNovas(c)).toBe(9);
        // a funcao do gatilho de modelo_etiquetas tambem entra na varredura
        await c.query("DROP FUNCTION public._teste_cita_exp(uuid)");
        await c.query("CREATE FUNCTION public._teste_cita_exp(_c uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'fn_exp_trava_modelo_etiquetas'::text $$");
        await falha(aplicaArquivoCq(c, EXP_TRAVA.drop), /exptrava999930_down_drop: outras funcoes ainda citam as da 999930 \(_teste_cita_exp\)/);
        expect(await quantasNovas(c)).toBe(9);
        await c.query("DROP FUNCTION public._teste_cita_exp(uuid)");
        // gatilho de mesmo nome chamando outra funcao
        await c.query("CREATE FUNCTION public._teste_outra_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$");
        await c.query("DROP TRIGGER trg_zz_exp_trava_origem ON public.modelos");
        await c.query("CREATE TRIGGER trg_zz_exp_trava_origem BEFORE UPDATE OF origem ON public.modelos FOR EACH ROW EXECUTE FUNCTION public._teste_outra_fn()");
        await falha(aplicaArquivoCq(c, EXP_TRAVA.drop), /exptrava999930_down_drop: o gatilho trg_zz_exp_trava_origem de modelos chama outra funcao/);
        expect(await quantasNovas(c)).toBe(9);
        // a ida tambem recusa gatilho de mesmo nome com outra definicao (o gatilho de outra funcao ainda esta la)
        await falha(aplicaArquivoCq(c, EXP_TRAVA.ida), /exptrava999930_gat: o gatilho trg_zz_exp_trava_origem ja existe em modelos com outra definicao/);
        await c.query("DROP TRIGGER IF EXISTS trg_zz_exp_trava_origem ON public.modelos");
        await c.query("DROP FUNCTION public._teste_outra_fn()");
        await aplicaArquivoCq(c, EXP_TRAVA.ida); // recria o gatilho que tirei
        await aplicaArquivoCq(c, EXP_TRAVA.down);

        // tudo certo: some tudo (9 funcoes, 4 gatilhos); as 7 ficam no ANTES
        await aplicaArquivoCq(c, EXP_TRAVA.drop);
        expect(await quantasNovas(c)).toBe(0);
        expect(await quantosGatilhos(c)).toBe(0);
        for (const sig of SIGS_REDEF) expect(await md5Fn(c, sig), `ANTES de ${sig}`).toBe(EXP_REDEFINIDAS[sig]);
        // _down e _down_drop de novo (nada a fazer) passam
        await aplicaArquivoCq(c, EXP_TRAVA.down);
        await aplicaArquivoCq(c, EXP_TRAVA.drop);
        // o sistema segue gravando
        const p = await palcoExpTrava(c);
        await escreveEConfere(c, p);
        const q = await palcoExpTrava(c);
        ok(await salvaServicos(c, q));
        ok(await confirma(c, q));
        // e a ida refaz tudo do zero, igual ao arquivo
        await aplicaArquivoCq(c, EXP_TRAVA.ida);
        for (const sig of SIGS16) expect(await md5Fn(c, sig), `DEPOIS de ${sig}`).toBe(cab.get(sig)?.depois);
        expect(await quantosGatilhos(c)).toBe(4);
      }),
    T_MAX,
  );

  it(
    "acl: as 9 novas sem EXECUTE para anon/authenticated/PUBLIC; _explosao_check_rev segue sem EXECUTE para os dois; as 6 RPCs mantem a ACL de antes",
    () =>
      withTx(async (c) => {
        // a ACL de ANTES: o texto de ANTES (o _down) nao mexe nela, entao ler com o _down feito e com a ida viva tem de dar o mesmo
        await aplicaExpTrava(c);
        await aplicaArquivoCq(c, EXP_TRAVA.down);
        const antes = (await retrato(c)).acl.filter((x: any) => SIGS_REDEF.some((s) => s.replace("public.", "") === x.f));
        await aplicaArquivoCq(c, EXP_TRAVA.ida);
        const depois = (await retrato(c)).acl.filter((x: any) => SIGS_REDEF.some((s) => s.replace("public.", "") === x.f));
        expect(depois).toEqual(antes);
        expect(depois).toHaveLength(7);

        for (const sig of EXP_FUNCOES_NOVAS) expect(await semExecute(c, sig), `${sig}: nem PUBLIC, nem anon, nem authenticated`).toBe(true);
        expect(await semExecute(c, "public._explosao_check_rev(uuid,integer)"), "_explosao_check_rev segue interna").toBe(true);
        const acl = Object.fromEntries(depois.map((x: any) => [x.f, x]));
        for (const f of ["reverter_corte_tecido(uuid)", "salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)", "salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)", "salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)", "salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)", "aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)"]) {
          expect(acl[f].acl, `ACL de ${f}`).toBe("{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}");
          expect(acl[f].prosecdef).toBe(true);
          expect(acl[f].cfg).toBe("{search_path=public}");
        }
        expect(acl["_explosao_check_rev(uuid,integer)"].acl).toBe("{postgres=X/postgres,service_role=X/postgres}");
        // as 9 novas: DEFINER com search_path fixo
        for (const x of (await retrato(c)).acl.filter((y: any) => EXP_FUNCOES_NOVAS.some((s) => s.replace("public.", "") === y.f))) {
          expect(x.prosecdef, x.f).toBe(true);
          expect(x.cfg, x.f).toBe("{search_path=public}");
        }
      }),
    T_MAX,
  );
  it(
    "travas_do_confirmar: o salvar_cq pega a chave do CAD e a linha do CQ (FOR UPDATE) antes do _core e a linha do card (FOR SHARE) logo depois dele - visto por uma 2a conexao sobre linhas REAIS da copia, sem gravar nada",
    async () => {
      // Este caso usa 2 conexoes reais FORA da transacao do teste (a 2a sessao nao enxerga txn aberta): a 999930 de hoje tem de estar VIVA no banco local. Nada e semeado: a conexao A
      // chama o salvar_cq num CAD que ja existe e fica SEM commit (ROLLBACK no fim); a B so tenta travar as mesmas linhas com NOWAIT (lock + rollback, nunca grava).
      const conectar = async (): Promise<Client> => {
        const c = new Client({ connectionString: dbUrl(), ssl: false });
        await c.connect();
        return c;
      };
      const admin = await conectar();
      const a = await conectar();
      const b = await conectar();
      try {
        const sigCq = "public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)";
        expect(await md5Fn(admin, sigCq), "a 999930 de HOJE tem de estar VIVA no postgres local (psql -v ON_ERROR_STOP=1 -f na ida); este caso nao aplica nada").toBe(cabecalho().get(sigCq)?.depois);
        // um CQ PENDENTE (o Salvar dele passa sem peca recebida; num CQ confirmado a conferencia do _core o recusa e o erro SOLTA as travas, que e justamente o que nao se quer aqui)
        const alvo = await um<{ cad: string; modelo: string }>(
          admin,
          `SELECT c.id AS cad, c.modelo_id AS modelo FROM public.cad c JOIN public.controle_qualidade q ON q.cad_id = c.id WHERE q.status = 'pendente' ORDER BY c.id LIMIT 1`,
        );
        expect(alvo, "preciso de um CAD com CQ pendente na copia local").toBeTruthy();

        // B: tenta travar as 3 coisas sem esperar; devolve o codigo do erro ('livre' = conseguiu e soltou)
        const tenta = async (sql: string, par: any[]): Promise<string> => {
          await b.query("BEGIN");
          try {
            const r = await b.query(sql, par);
            return r.rows[0]?.ok === false ? "55P03" : "livre";
          } catch (e: any) {
            return e.code ?? String(e);
          } finally {
            await b.query("ROLLBACK");
          }
        };
        const QCQ = "SELECT 1 FROM public.controle_qualidade WHERE cad_id = $1 FOR UPDATE NOWAIT";
        // FOR NO KEY UPDATE: o mesmo nivel que o UPDATE de origem/enviado_cad (colunas fora de chave) toma no card; o FOR SHARE do salvar_cq conflita com ele
        const QCARD = "SELECT 1 FROM public.modelos WHERE id = $1 FOR NO KEY UPDATE NOWAIT";
        const QKEY = "SELECT pg_try_advisory_xact_lock(hashtext($1::text)) AS ok";
        const livre = async () => [await tenta(QKEY, [alvo.cad]), await tenta(QCQ, [alvo.cad]), await tenta(QCARD, [alvo.modelo])];
        expect(await livre(), "antes: ninguem segura nada (chave do CAD, linha do CQ, linha do card)").toEqual(["livre", "livre", "livre"]);

        await a.query("BEGIN");
        try {
          await a.query("SET LOCAL lock_timeout = '5s'");
          await a.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: USER_TESTE, role: "authenticated" })]);
          // o Salvar tem de PASSAR: um erro aborta a transacao e solta as travas na hora; passando, elas ficam ate o ROLLBACK
          let erroA = "";
          await a.query("SELECT public.salvar_cq($1::uuid, $2::jsonb, '[]'::jsonb, '[]'::jsonb, false, NULL)", [alvo.cad, JSON.stringify({ observacoes_cq: null })]).catch((e) => {
            erroA = e.message;
          });
          expect(erroA, "o Salvar da conexao A recusou: um erro solta as travas e o caso nao prova nada").toBe("");
          expect(await livre(), `com o salvar_cq aberto a chave do CAD, a linha do CQ e a linha do card estao seguras`).toEqual(["55P03", "55P03", "55P03"]);
        } finally {
          await a.query("ROLLBACK");
        }
        expect(await livre(), "depois do ROLLBACK da A: tudo solto de novo").toEqual(["livre", "livre", "livre"]);
      } finally {
        for (const c of [a, b, admin]) await c.end().catch(() => {});
      }
    },
    T_MAX,
  );
});
