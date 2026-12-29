/**
 * Reforço de segurança — sub-release S3c "Ficha técnica, CAD, M.O. e B3" (desenho .superpowers/sdd/2026-10-03-reforco-seguranca/
 * s3-desenho.md §6). Roda POR CIMA da S3a (usa o helper _seg_exige_pagina dela); independe da S3b. Aplica as 3 migrations DENTRO da
 * transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i) — só na cópia local. Usado por `seg-s3c.test.ts` e pelo gancho
 * `S3C_TXN=1` de `db.ts`. md5/ACL exatos em `seg-s3c-dados.ts` (GERADO pelo mig/gerar-s3c.mjs).
 */
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { S3C_MD5 } from "./seg-s3c-dados";
import { EXP_TRAVA_REDEFINIDAS } from "./exp-trava-dados"; // só dados: a 999930 (Deploy F) redefine `salvar_cad_completo` por cima da S3c (eba98c3b → o DEPOIS dela)
import { voltaExpTravaSePreciso } from "./exp-trava-volta"; // LIFO: a 999930 (a mais nova do banco) sai antes — o `_down` e a ida da S3c recusam com o `salvar_cad_completo` dela

export const S3C_MIGS = [
  "supabase/migrations/20261101160000_seg_s3c_gates_ficha.sql",
  "supabase/migrations/20261101170000_seg_s3c_grants_ficha.sql",
  "supabase/migrations/20261101180000_seg_s3c_guarda_ficha.sql",
] as const;
export const S3C_DOWNS = [...S3C_MIGS].reverse().map((m) => m.replace("supabase/migrations/", "supabase/rollback/").replace(/\.sql$/, "_down.sql"));
export const S3C_DOWN_DROP = "supabase/rollback/20261101180000_seg_s3c_guarda_ficha_down_drop.sql";
/** As 2 tabelas em que o CREATE TRIGGER da S3c pega ShareRowExclusive (suítes antigas filtram com S3C_TXN=1). */
export const S3C_TABELAS_TRAVA = ["public.modelo_etiquetas", "public.modelo_observacoes"];

/**
 * Deploy E (campos obrigatórios), Task 3C — a migration 20261231995700 REDEFINE por cima da S3c `salvar_modelo_servico_mo` (a sentinela `s3cViva`) e `salvar_modelo_bom`.
 * Os md5 de DEPOIS dela (o 3º elo da cadeia: ANTES da S3c → DEPOIS da S3c → DEPOIS da 995700) NÃO ficam em `seg-s3c-dados.ts` (GERADO, nunca editar à mão). O teste `registro` de
 * `obrig-portas.test.ts` prova que são os mesmos do cabeçalho da migration.
 */
export const OBRIG_5700_MD5: Record<string, string> = {
  "public.salvar_modelo_servico_mo(uuid,jsonb)": "156375dc6288bb853c49b7cb18db186d",
  "public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)": "ecd24d9a56e543d4a9588cf68c3c248a",
};

/** LIFO: a 995700 (Deploy E, Task 3C) fica POR CIMA da S3c nas 2 RPCs dela; a ida e a volta da S3c só aceitam o texto da S3c, então ela sai antes (o `_down` e o `_down_drop` dela). No-op se não está viva. */
export async function voltaObrig5700SePreciso(c: Client): Promise<void> {
  const { OBRIG_FILA, dropObrigSePreciso } = await import("./obrig-helpers"); // import dinâmico: obrig-helpers puxa o vitest
  await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "995700" || e.id === "996000" || e.id === "997000" || e.id === "997500" || e.id === "998000" || e.id === "998500" || e.id === "998600" || e.id === "998700")); // a 996000 (Task 4) fica por cima da 995700 e sai antes (o conferente dela cita o marcador de criação)
}

async function zeraTimeouts(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
}

/** Aplica a S3c (e a S3a antes, se ainda não estiver viva — a S3c exige o helper dela). */
export async function aplicaS3c(c: Client): Promise<void> {
  exigeBancoLocal();
  await voltaExpTravaSePreciso(c); // LIFO (Deploy F, 999930): a ida da S3c só aceita o `salvar_cad_completo` de antes/depois dela
  await voltaObrig5700SePreciso(c); // LIFO: a 995700 (Deploy E) redefine 2 RPCs da S3c por cima; a ida da S3c recusa o texto dela
  const { voltaS5SePreciso } = await import("./seg-s5-helpers"); // LIFO: a S5 (grants por cima de tudo) sai antes
  await voltaS5SePreciso(c);
  const { aplicaS3a, s3aViva } = await import("./seg-s3a-helpers"); // import dinâmico: a S3a importa voltaS3cSePreciso daqui
  if (!(await s3aViva(c))) await aplicaS3a(c);
  for (const m of S3C_MIGS) await aplicarArquivo(c, m);
  await zeraTimeouts(c);
}

export async function voltaS3c(c: Client, comDrop = false): Promise<void> {
  exigeBancoLocal();
  await voltaExpTravaSePreciso(c); // LIFO (Deploy F, 999930): o `_down` da S3c recusa com o `salvar_cad_completo` da 999930 (a 999930 fica NEUTRA até o fim da txn do teste)
  await voltaObrig5700SePreciso(c); // LIFO: a 995700 (Deploy E) sai antes (o _down da S3c só aceita o texto da S3c nas 2 RPCs)
  const { voltaS5SePreciso } = await import("./seg-s5-helpers"); // LIFO: a S5 (20261101240000, grants por cima de tudo) sai antes
  await voltaS5SePreciso(c);
  for (const m of S3C_DOWNS) await aplicarArquivo(c, m);
  if (comDrop) await aplicarArquivo(c, S3C_DOWN_DROP);
  await zeraTimeouts(c);
}

/** A S3c está viva NESTA txn? Pelo wrapper-sentinela salvar_modelo_servico_mo: o texto da S3c OU o da 995700 (Deploy E), que fica por cima dela (a volta tira a 995700 antes). */
export async function s3cViva(c: Client): Promise<boolean> {
  const sig = "public.salvar_modelo_servico_mo(uuid,jsonb)";
  const r = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig]);
  return r.rows[0]?.m === S3C_MD5[sig].depois || r.rows[0]?.m === OBRIG_5700_MD5[sig];
}

/** LIFO: quem volta/reaplica a S3a, a S1 (ou algo mais antigo que guarde as mesmas funções) dentro da txn tira a S3c antes. */
export async function voltaS3cSePreciso(c: Client): Promise<void> {
  if (!(await s3cViva(c))) return;
  const st = (await c.query("SELECT current_setting('statement_timeout') AS v")).rows[0].v as string;
  await voltaS3c(c);
  await c.query("SELECT set_config('statement_timeout', $1, true)", [st]);
}

/** md5 pinado por suíte antiga: aceita o texto de antes OU o da S3c (e, nas 2 RPCs que a 995700 do Deploy E redefine por cima, o dela). */
export function md5OuSucessorS3c(sig: string, md5Antes: string): string[] {
  const k = sig.startsWith("public.") ? sig : `public.${sig}`;
  const s = S3C_MD5[k];
  if (!s || s.antes !== md5Antes) return [md5Antes];
  const base = OBRIG_5700_MD5[k] ? [md5Antes, s.depois, OBRIG_5700_MD5[k]] : [md5Antes, s.depois];
  // Deploy F (999930): redefine `salvar_cad_completo` por cima da S3c (o DEPOIS da S3c é o ANTES dela)
  for (const r of EXP_TRAVA_REDEFINIDAS) if (r.sig === k && base.includes(r.antes) && !base.includes(r.depois)) base.push(r.depois);
  return base;
}

/**
 * Suítes antigas que semeiam DE PROPÓSITO um vínculo de OUTRA loja (dado legado, de antes do B3 — a cópia tem 0 linhas assim)
 * para provar que o servidor não vaza o preço dele: com a S3c viva, o B3 do gatilho recusaria a semente (P0001 loja_diferente).
 * Desliga o gatilho SÓ durante a semente, dentro da txn revertida (cópia local), e religa.
 */
export async function semeiaLegadoSemB3<R>(c: Client, tabela: "modelo_etiquetas" | "modelo_observacoes", fn: () => Promise<R>): Promise<R> {
  exigeBancoLocal();
  const { rows } = await c.query(
    `SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.' || $1) AND tgname = 'trg_aaa_seg_pagina' AND tgenabled = 'O'`, [tabela]);
  if (!rows.length) return fn();
  await c.query(`ALTER TABLE public.${tabela} DISABLE TRIGGER trg_aaa_seg_pagina`);
  try {
    return await fn();
  } finally {
    await c.query(`ALTER TABLE public.${tabela} ENABLE TRIGGER trg_aaa_seg_pagina`);
  }
}
