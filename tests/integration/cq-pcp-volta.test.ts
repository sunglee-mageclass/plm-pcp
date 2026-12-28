/**
 * CQ do PCP (Deploy F, Tarefa 7) - a VOLTA da frente dentro da cadeia da Auditoria: os helpers que desfazem a Auditoria (`voltaObrigAuditoriaSePreciso`, `desfazMuralAreaSePreciso`, `desfazAudgDepoisDe`,
 * `dropAudgSePreciso`) tem de tirar o CQ do PCP ANTES de tudo (LIFO), pelos `_down` da propria frente, sem nunca rodar um `_down` duas vezes.
 *
 * Por que: a 999910 e o 3o salto da cadeia da `_auditoria_numjson_ok` (650000 -> 991000 -> 998800 -> 999910): com ela viva o `_down` da 998800 recusa. E os 2 `_core` da 999900 CITAM a funcao de registro de acao da 610000
 * (`_audit_acao`): com eles vivos o `_down_drop` da 610000 recusa (`audg610x_em_uso`). A fila do Deploy E (`SUCESSORAS_POS_OBRIG`, obrig-helpers) tambem desfaz a 999910 e a 999900, pela sentinela de cada uma:
 * as duas formas de voltar tem de conviver (quem chegar depois ve a sentinela apagada e nao faz nada).
 *
 * Tudo em `withTx` (BEGIN...ROLLBACK), so na copia local. Rodar UM arquivo por vez, com caminho literal:
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/cq-pcp-volta.test.ts --no-file-parallelism
 */
import { describe, expect, it } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, ehBancoLocal } from "./db";
import { CQ_PCP_ARQUIVOS, NEUTRO_REBAIXA, MD5_CQ_PCP, aplicaArquivoCq, aplicaCqPcp, auditoriaViva, cqPcpViva, md5Fn, voltaCqPcpSePreciso } from "./cq-pcp-helpers";
import { obrigAuditoriaViva, voltaCqPcpAuditoriaSePreciso, voltaObrigAuditoriaSePreciso } from "./mural-helpers";
import { sem999500 } from "./obrig-helpers";
import { md5AudgSucessor } from "./audg-helpers";
import { MD5_650 } from "./audg-leitura-md5";
import { MD5_650_SUCESSORES, MD5_998800_SUCESSORES, MD5_999910_SUCESSORES } from "./audg-sucessores-md5";

const RODA = hasDb && ehBancoLocal();
const T_MAX = 180_000;
const NUMJSON = "public._auditoria_numjson_ok(text,text)";

/** Quais das 3 migrations da frente estao vivas, cada uma pela SUA sentinela. */
async function estado(c: Client): Promise<{ n900: boolean; n910: boolean; n920: boolean }> {
  const reb = await md5Fn(c, "public.fn_rebaixa_cq_pcp()");
  return { n900: await cqPcpViva(c), n910: await auditoriaViva(c), n920: reb !== null && reb !== NEUTRO_REBAIXA };
}
const TODAS = { n900: true, n910: true, n920: true };
const NENHUMA = { n900: false, n910: false, n920: false };

describe.skipIf(!RODA)("cq-pcp-volta: o CQ do PCP sai primeiro da cadeia da Auditoria (LIFO), sem _down dobrado", () => {
  it(
    "volta_pela_cadeia_da_auditoria: voltaObrigAuditoriaSePreciso tira 999920, 999910 e 999900, depois a 998800; a `_auditoria_numjson_ok` sai do texto da 999910 e da 998800; repetir e no-op",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        expect(await estado(c)).toEqual(TODAS);
        expect(await md5Fn(c, NUMJSON)).toBe(MD5_CQ_PCP.numjsonDepois);
        expect(await obrigAuditoriaViva(c), "com a 999910 viva o texto cita as chaves dos campos obrigatorios").toBe(true);

        await voltaObrigAuditoriaSePreciso(c);
        expect(await estado(c), "a frente inteira saiu (cada uma pelo seu _down)").toEqual(NENHUMA);
        expect(await obrigAuditoriaViva(c), "a 998800 tambem saiu (o _down dela so aceita o texto proprio, que so existe sem a 999910)").toBe(false);
        const md5 = await md5Fn(c, NUMJSON);
        expect(md5).not.toBe(MD5_CQ_PCP.numjsonDepois);
        expect(md5).not.toBe(MD5_CQ_PCP.numjsonAntes);

        await voltaObrigAuditoriaSePreciso(c); // de novo: nenhuma sentinela viva, nada roda
        await voltaCqPcpAuditoriaSePreciso(c);
        expect(await estado(c)).toEqual(NENHUMA);
        expect(await md5Fn(c, NUMJSON)).toBe(md5);
      }),
    T_MAX,
  );

  it(
    "so_a_999910_decide: com a 999910 FORA e a 999900 e a 999920 vivas, voltaCqPcpAuditoriaSePreciso nao toca em nada (a sentinela da `_auditoria_numjson_ok` e o que vale)",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        // a 999910 so troca o texto de uma funcao de leitura: o `_down` dela roda sozinho (a 999900 e a 999920 ficam)
        await aplicaArquivoCq(c, CQ_PCP_ARQUIVOS.down910);
        expect(await estado(c)).toEqual({ n900: true, n910: false, n920: true });
        await voltaCqPcpAuditoriaSePreciso(c);
        expect(await estado(c), "nada saiu: a Auditoria nao esta mais no texto da frente").toEqual({ n900: true, n910: false, n920: true });
        // quem quer a frente inteira fora chama o helper geral, e ele tira so o que falta
        await voltaCqPcpSePreciso(c);
        expect(await estado(c)).toEqual(NENHUMA);
      }),
    T_MAX,
  );

  it(
    "convive_com_a_fila_do_deploy_e (fila primeiro): a fila `SUCESSORAS_POS_OBRIG` (sem999500) ja desfez a 999910 e a 999900 -> os helpers do CQ nao repetem o _down e so terminam de tirar a 999920",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        expect(await estado(c)).toEqual(TODAS);
        await sem999500(c);
        const depoisDaFila = await estado(c);
        expect(depoisDaFila.n910, "a fila desfez a 999910 pela sentinela").toBe(false);
        expect(depoisDaFila.n900, "a fila desfez a 999900 pela sentinela").toBe(false);
        await voltaCqPcpAuditoriaSePreciso(c); // a 999910 ja nao esta viva: no-op, sem erro
        await voltaCqPcpSePreciso(c); // so a 999920 (se a fila a deixou) sai agora
        expect(await estado(c)).toEqual(NENHUMA);
      }),
    T_MAX,
  );

  it(
    "convive_com_a_fila_do_deploy_e (helper do CQ primeiro): a frente ja saiu inteira -> a fila ve as sentinelas apagadas e pula, sem erro",
    () =>
      withTx(async (c) => {
        await aplicaCqPcp(c);
        await voltaCqPcpAuditoriaSePreciso(c);
        expect(await estado(c)).toEqual(NENHUMA);
        await sem999500(c);
        expect(await estado(c)).toEqual(NENHUMA);
      }),
    T_MAX,
  );

  it(
    "cita_audit_acao: os 2 _core da 999900 e a fn_rebaixa_cq_pcp da 999920 citam `_audit_acao` (por isso o `_down_drop` da 610000 recusa com a frente viva); a volta da frente os deixa sem citar",
    () =>
      withTx(async (c) => {
        // a MESMA varredura do guarda `audg610x_em_uso` do `_down_drop` da 610000 (prosrc, comentario inclusive), so para as funcoes do CQ do PCP
        const cita = async (): Promise<string[]> =>
          (
            await c.query(
              `SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE '%cq_pcp%'
                  AND prosrc ~ '(_audit_(vira|verbo|critica|ficha|exige_ator|autor|acao)|audit_falhas)\\y' ORDER BY proname`,
            )
          ).rows.map((r) => r.proname as string);
        await aplicaCqPcp(c);
        // os 2 `_core` da 999900 e a `fn_rebaixa_cq_pcp` da 999920 (os 3 gravam a linha de acao pela funcao de registro da Auditoria)
        expect(await cita()).toEqual(["_reabrir_cq_pcp_core", "_salvar_cq_pcp_core", "fn_rebaixa_cq_pcp"]);
        await voltaCqPcpSePreciso(c);
        expect(await cita(), "o texto NEUTRO do `_down` nao cita nada").toEqual([]);
      }),
    T_MAX,
  );

  it(
    "sucessor_999910: a cadeia de pinos da `_auditoria_numjson_ok` tem 4 saltos (650000 -> 991000 -> 998800 -> 999910) e o texto vivo, com a frente viva ou voltada, esta na lista",
    () =>
      withTx(async (c) => {
        const pino650 = MD5_650[NUMJSON];
        expect(pino650, "o pino da 650000 para a funcao existe").toBeTruthy();
        const cadeia = md5AudgSucessor(NUMJSON, pino650);
        expect(cadeia, "650000 -> 991000 -> 998800 -> 999910, nessa ordem").toEqual([
          pino650,
          MD5_650_SUCESSORES[NUMJSON].depois,
          MD5_998800_SUCESSORES[NUMJSON].depois,
          MD5_999910_SUCESSORES[NUMJSON].depois,
        ]);
        expect(cadeia[3], "o ultimo salto e o texto da 999910").toBe(MD5_CQ_PCP.numjsonDepois);
        await aplicaCqPcp(c);
        expect(cadeia, "com a 999910 viva o texto vivo e o ultimo salto").toContain(await md5Fn(c, NUMJSON));
        await voltaCqPcpSePreciso(c);
        expect(cadeia, "sem a 999910 o texto vivo e o salto anterior (998800)").toContain(await md5Fn(c, NUMJSON));
      }),
    T_MAX,
  );
});
