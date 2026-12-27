/**
 * Reforço de segurança — sub-release S3d "Planejamento, produtos, Plan. Tecido e importação" (desenho .superpowers/sdd/2026-10-03-reforco-seguranca/
 * s3-desenho.md §6). Roda POR CIMA da S3a (usa o helper _seg_exige_pagina dela); independe da S3b/S3c. Aplica as 3 migrations DENTRO da
 * transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i) — só na cópia local. Usado por `seg-s3d.test.ts` e pelo gancho
 * `S3D_TXN=1` de `db.ts`. md5/ACL exatos em `seg-s3d-dados.ts` (GERADO pelo mig/gerar-s3d.mjs).
 */
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { S3D_MD5 } from "./seg-s3d-dados";
import { OBRIG_5B } from "./obrig-5b-md5";
import { desfazSegB890SePreciso } from "./seg-b-helpers";

export const S3D_MIGS = [
  "supabase/migrations/20261101190000_seg_s3d_gates_planejamento.sql",
  "supabase/migrations/20261101200000_seg_s3d_grants_planejamento.sql",
  "supabase/migrations/20261101210000_seg_s3d_guarda_modelos.sql",
] as const;
export const S3D_DOWNS = [...S3D_MIGS].reverse().map((m) => m.replace("supabase/migrations/", "supabase/rollback/").replace(/\.sql$/, "_down.sql"));
export const S3D_DOWN_DROP = "supabase/rollback/20261101210000_seg_s3d_guarda_modelos_down_drop.sql";
/** As 3 tabelas em que o CREATE TRIGGER da S3d pega ShareRowExclusive (suítes antigas filtram com S3D_TXN=1). */
export const S3D_TABELAS_TRAVA = ["public.modelos", "public.produtos_acabados", "public.produtos_importados"];

/**
 * Deploy E (campos obrigatórios), Task 3B — a migration 20261231995500 REDEFINE por cima da S3d as 5 RPCs de produto (salvar_produto_acabado ×2, salvar_produto_importado ×2, salvar_grade_revenda).
 * Os md5 de DEPOIS dela (o 3º elo da cadeia: ANTES da S3d → DEPOIS da S3d → DEPOIS da 995500) NÃO ficam em `seg-s3d-dados.ts` (GERADO, nunca editar à mão). O teste
 * `obrig-trava-pa-pi.test.ts` (registro) prova que são os mesmos do cabeçalho da migration.
 */
export const OBRIG_5500_MD5: Record<string, string> = {
  "public.salvar_produto_acabado(uuid,jsonb,jsonb)": "7bcc5588010aa5a69381125e1a702f47",
  "public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)": "d7ddc947bf1b6f5dac71047e9c6ac1a1",
  "public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)": "75c7c3692f3c5cc2a9401532d37c952b",
  "public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)": "4508a20893864993bbb40b9d6765b3f6",
  "public.salvar_grade_revenda(uuid,jsonb,integer)": "2172a08c7047499bee90e50db9a7bb9b",
};

/**
 * Deploy E (campos obrigatórios), Task 5B — a migration 20261231997500 REDEFINE por cima da S3d (e de tudo) `integracao_salvar`, `importar_produto_linha` e `importar_modelo_linha`. O elo novo da cadeia da
 * `integracao_salvar` (DEPOIS da S3d → DEPOIS da 997500) mora em `obrig-5b-md5.ts` (a fonte única; `seg-s3d-dados.ts` é GERADO e nunca se edita à mão).
 */
export const OBRIG_5B_S3D_MD5: Record<string, string> = { [OBRIG_5B.integracao_salvar.sig]: OBRIG_5B.integracao_salvar.depois };

/** LIFO: a 997500 (Deploy E, Task 5B) fica POR CIMA de tudo nas 3 RPCs do Importar/Integração; sai ANTES de qualquer volta das migrations de baixo. No-op se não está viva. */
export async function voltaObrig5BSePreciso(c: Client): Promise<void> {
  const { OBRIG_FILA, dropObrigSePreciso } = await import("./obrig-helpers"); // import dinâmico: obrig-helpers puxa o vitest
  await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "997500" || e.id === "998000" || e.id === "998500" || e.id === "998600" || e.id === "998700"));
}

/** LIFO: a 995500 (Deploy E, Task 3B) fica POR CIMA da S3d nas 5 RPCs de produto; a ida e a volta da S3d só aceitam o texto da S3d, então ela sai antes. No-op se não está viva. */
export async function voltaObrig5500SePreciso(c: Client): Promise<void> {
  const { OBRIG_FILA, dropObrigSePreciso } = await import("./obrig-helpers"); // import dinâmico: obrig-helpers puxa o vitest
  await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "995500"));
}

async function zeraTimeouts(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
}

/** Aplica a S3d (e a S3a antes, se ainda não estiver viva — a S3d exige o helper dela). */
export async function aplicaS3d(c: Client): Promise<void> {
  exigeBancoLocal();
  await desfazSegB890SePreciso(c); // LIFO: a chave 999890 (Deploy E, parte b, a ULTIMA da ida) fica por cima da S3d: a ida da S3d devolve o GRANT UPDATE (mix_id, modelo_id) e confere a ACL exata. No-op sem a chave viva.
  await voltaObrig5BSePreciso(c); // LIFO: a 997500 (Deploy E, Task 5B) fica por cima de tudo (importar_* e integracao_salvar)
  await voltaObrig5500SePreciso(c); // LIFO: a 995500 (Deploy E) redefine 5 RPCs da S3d por cima; a ida da S3d recusa o texto dela
  const { voltaS5SePreciso } = await import("./seg-s5-helpers"); // LIFO: a S5 (grants por cima de tudo) sai antes
  await voltaS5SePreciso(c);
  const { aplicaS3a, s3aViva } = await import("./seg-s3a-helpers"); // import dinâmico: a S3a importa voltaS3dSePreciso daqui
  if (!(await s3aViva(c))) await aplicaS3a(c);
  for (const m of S3D_MIGS) await aplicarArquivo(c, m);
  await zeraTimeouts(c);
}

export async function voltaS3d(c: Client, comDrop = false): Promise<void> {
  exigeBancoLocal();
  await desfazSegB890SePreciso(c); // LIFO: a chave 999890 sai antes da S3d (ver aplicaS3d). No-op sem a chave viva.
  await voltaObrig5BSePreciso(c); // LIFO: a 997500 (Deploy E, Task 5B) sai antes de tudo
  await voltaObrig5500SePreciso(c); // LIFO: a 995500 (Deploy E) sai antes (o _down da S3d só aceita o texto da S3d nas 5 RPCs de produto)
  const { voltaS5SePreciso } = await import("./seg-s5-helpers"); // LIFO: a S5 (20261101240000, grants por cima de tudo) sai antes
  await voltaS5SePreciso(c);
  const { voltaS4SePreciso } = await import("./seg-s4-helpers"); // LIFO: a S4 (20261101220000..230000) sai antes
  await voltaS4SePreciso(c);
  for (const m of S3D_DOWNS) await aplicarArquivo(c, m);
  if (comDrop) await aplicarArquivo(c, S3D_DOWN_DROP);
  await zeraTimeouts(c);
}

/**
 * A S3d está viva NESTA txn? Pelo wrapper-sentinela lancar_modelo — o texto da S3d OU o de um sucessor da frente Modularidade
 * (a T2 redefine lancar_modelo POR CIMA da S3d; voltaS3d tira a frente antes, via voltaS5SePreciso → voltaS6SePreciso).
 */
export async function s3dViva(c: Client): Promise<boolean> {
  const sig = "public.lancar_modelo(uuid,date,boolean)";
  const r = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig]);
  const { md5ModSucessor } = await import("./mod-helpers");
  return md5ModSucessor(sig, S3D_MD5[sig].depois).includes(r.rows[0]?.m);
}

/** LIFO: quem volta/reaplica a S3a, a S1 (ou algo mais antigo que guarde as mesmas funções) dentro da txn tira a S3d antes. */
export async function voltaS3dSePreciso(c: Client): Promise<void> {
  if (!(await s3dViva(c))) return;
  const st = (await c.query("SELECT current_setting('statement_timeout') AS v")).rows[0].v as string;
  await voltaS3d(c);
  await c.query("SELECT set_config('statement_timeout', $1, true)", [st]);
}

/** md5 pinado por suíte antiga: aceita o texto de antes OU o da S3d (e, nas 5 RPCs de produto, o da 995500 do Deploy E, por cima da S3d; na `integracao_salvar`, o da 997500, Task 5B). */
export function md5OuSucessorS3d(sig: string, md5Antes: string): string[] {
  const k = sig.startsWith("public.") ? sig : `public.${sig}`;
  const s = S3D_MD5[k];
  if (!s || s.antes !== md5Antes) return [md5Antes];
  const sucessores = [OBRIG_5500_MD5[k], OBRIG_5B_S3D_MD5[k]].filter((x): x is string => !!x);
  return [md5Antes, s.depois, ...sucessores];
}

