/**
 * Recebimento confirmado trava as etapas anteriores (Deploy F / 71o, Tarefa 2, migration 20261231999930) - a CADEIA DE SUCESSORES e a SAIDA EM LIFO que as suites antigas (S3b, S3c, Mod T1, 999730, loss geral) usam.
 *
 * As suites antigas pinam o md5 das funcoes que a 999930 redefine (`salvar_cq`, `salvar_cad_completo`, `salvar_card_planejamento`, `salvar_modelo_bom`, `reverter_corte_tecido`, `_explosao_check_rev`, `aplicar_simulacao_modelo`)
 * e rodam o `_down` das frentes de baixo, que RECUSAM com o texto novo. Este arquivo prova, em transacao revertida (BEGIN...ROLLBACK):
 *   1. a cadeia `md5ModSucessor` / `md5OuSucessorS3b` / `md5OuSucessorS3c` aceita o texto vivo da 999930 (o DEPOIS) alem do ANTES, sem trocar nenhum pino;
 *   2. `s3bViva` enxerga a S3b viva com o `salvar_cq` da 999930 por cima;
 *   3. `voltaExpTravaSePreciso` (LIFO) devolve as 7 ao ANTES e deixa os 4 gatilhos inertes (a 999930 NEUTRA ate o fim da txn do teste), e e idempotente.
 * A trava em si (recusas, concorrencia) e provada por `exp-trava*.test.ts`; aqui so o elo com as suites antigas.
 * Rodar UM arquivo por vez, com caminho literal:
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/exp-trava-cadeia.test.ts --no-file-parallelism
 */
import { describe, expect, it } from "vitest";
import { hasDb, withTx, ehBancoLocal } from "./db";
import { md5Fn } from "./cq-pcp-helpers";
import { aplicaExpTrava, expTravaViva } from "./exp-trava-helpers";
import { EXP_TRAVA_NEUTRAVEIS, EXP_TRAVA_REDEFINIDAS } from "./exp-trava-dados";
import { expTravaVivaLeve, voltaExpTravaSePreciso } from "./exp-trava-volta";
import { md5ModSucessor } from "./mod-helpers";
import { md5OuSucessorS3b, s3bViva } from "./seg-s3b-helpers";
import { md5OuSucessorS3c } from "./seg-s3c-helpers";
import { S3B_MD5 } from "./seg-s3b-dados";
import { S3C_MD5 } from "./seg-s3c-dados";

const RODA = hasDb && ehBancoLocal();
const T_MAX = 120_000;
const SIG_CQ = "public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)";
const SIG_CAD = "public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)";

describe.skipIf(!RODA)("exp-trava-cadeia: a 999930 na cadeia de sucessores e na saida LIFO das suites antigas", () => {
  it(
    "cadeia_aceita_o_depois: md5ModSucessor(sig, ANTES) traz o DEPOIS das 7; S3b e S3c aceitam o texto VIVO de salvar_cq e salvar_cad_completo; o pino de cada suite nao mudou",
    () =>
      withTx(async (c) => {
        await aplicaExpTrava(c);
        expect(await expTravaViva(c), "a 999930 esta viva").toBe(true);
        for (const r of EXP_TRAVA_REDEFINIDAS) {
          const cadeia = md5ModSucessor(r.sig, r.antes);
          expect(cadeia, `${r.sig}: ANTES + DEPOIS`).toEqual(expect.arrayContaining([r.antes, r.depois]));
          expect(await md5Fn(c, r.sig), `${r.sig}: o vivo e o DEPOIS`).toBe(r.depois);
        }
        // os pinos das suites antigas seguem os de antes da 999930 (nada foi repinado): a cadeia e que cresceu
        const vivoCq = (await md5Fn(c, SIG_CQ))!;
        expect(md5OuSucessorS3b(SIG_CQ, S3B_MD5[SIG_CQ].antes)).toContain(vivoCq);
        expect(S3B_MD5[SIG_CQ].depois).not.toBe(vivoCq);
        const vivoCad = (await md5Fn(c, SIG_CAD))!;
        expect(md5OuSucessorS3c(SIG_CAD, S3C_MD5[SIG_CAD].antes)).toContain(vivoCad);
        expect(S3C_MD5[SIG_CAD].depois).not.toBe(vivoCad);
        expect(await s3bViva(c), "a S3b conta como viva com o salvar_cq da 999930 por cima").toBe(true);
      }),
    T_MAX,
  );

  it(
    "volta_lifo_deixa_neutra: voltaExpTravaSePreciso devolve as 7 ao ANTES, os 5 neutraveis ao NEUTRO, e e idempotente; a cadeia segue aceitando o texto de antes",
    () =>
      withTx(async (c) => {
        await aplicaExpTrava(c);
        expect(await expTravaVivaLeve(c)).toBe(true);
        await voltaExpTravaSePreciso(c);
        expect(await expTravaVivaLeve(c), "neutra depois da volta").toBe(false);
        for (const r of EXP_TRAVA_REDEFINIDAS) expect(await md5Fn(c, r.sig), `${r.sig} voltou ao ANTES`).toBe(r.antes);
        for (const n of EXP_TRAVA_NEUTRAVEIS) expect(await md5Fn(c, n.sig), `${n.sig} no NEUTRO`).toBe(n.neutro);
        // idempotente: sem a 999930 viva nao faz nada (nem falha)
        await voltaExpTravaSePreciso(c);
        for (const r of EXP_TRAVA_REDEFINIDAS) expect(await md5Fn(c, r.sig)).toBe(r.antes);
        // o texto vivo DEPOIS da volta (o ANTES da 999930, o que os `_down` das frentes de baixo pinam) esta na cadeia da S3b e da S3c, e a S3b segue viva
        const vivoCq = (await md5Fn(c, SIG_CQ))!;
        expect(vivoCq).toBe(EXP_TRAVA_REDEFINIDAS.find((r) => r.sig === SIG_CQ)!.antes);
        expect(md5OuSucessorS3b(SIG_CQ, S3B_MD5[SIG_CQ].antes)).toContain(vivoCq);
        const vivoCad = (await md5Fn(c, SIG_CAD))!;
        expect(vivoCad).toBe(EXP_TRAVA_REDEFINIDAS.find((r) => r.sig === SIG_CAD)!.antes);
        expect(md5OuSucessorS3c(SIG_CAD, S3C_MD5[SIG_CAD].antes)).toContain(vivoCad);
        expect(await s3bViva(c)).toBe(true);
        // a ida por cima do NEUTRO reaplica a 999930 (a "porta de mao unica" aceita ANTES|DEPOIS|NEUTRO)
        await aplicaExpTrava(c);
        expect(await expTravaViva(c)).toBe(true);
        for (const r of EXP_TRAVA_REDEFINIDAS) expect(await md5Fn(c, r.sig)).toBe(r.depois);
      }),
    T_MAX,
  );
});
