/**
 * Frente "salvar a Explosão depois de enviada refaz a baixa" (Deploy B, Task 1): a migration `20261231700000_explosao_baixa_ao_salvar` aplicada DENTRO da transação do teste
 * (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelo gancho `BXE_TXN=1` de `db.ts` (ensaio do estado "depois" na suíte inteira, sem tocar a cópia) e por quem precisar
 * do estado "depois"/"antes" num teste. Molde do `lossg-helpers.ts` (`LOSSG_TXN`) e do `audg-helpers.ts` (`AUDG_TXN`).
 *
 * ORDEM DO DEPLOY (a mesma do gancho): 64º no ar → Auditoria 600000…620000 → ESTA (700000) → site. O gancho `BXE_TXN=1` aplica, NESTA txn e nesta ordem: a Auditoria até a 620000 (se ainda não está
 * viva), o loss até a 440000 (o padrão do `aplicaLossg`; SEM a 450000) e a 700000. A 700000 EXIGE a Auditoria (guarda `bxe_dep_auditoria`), por isso o gancho `LOSSG_TXN=1` SOZINHO não a aplica
 * (`foraDoGancho` em `LOSSG_SUCESSORAS`): quem roda só o loss não precisa da Auditoria. A 700000 está registrada em `LOSSG_SUCESSORAS` (lossg-helpers) porque redefine, POR CIMA da 420000, duas funções do
 * loss (`salvar_explosao` e `baixar_estoque_tecido_corte`): é assim que `md5LossgSucessor` (o pino antigo aceita o DEPOIS dela) e `voltaLossgDepoisDe` (o `_down` da 420000 só aceita o texto dela) a enxergam.
 * ⚠️ A 610000 (Auditoria) faz ALTER TABLE em `audit_log`: AccessExclusive até o fim da txn. Teste com 2ª conexão que escreve em tabela auditada leva 55P03/40P01 FALSOS só neste gancho: um arquivo por vez
 * (banco-b5.sh) e, nos testes de corrida (bxe-corrida), só a conexão A tem a migration — a B imita o Reverter por primitivas (advisory + UPDATE do produto), como o `urgb-r4`.
 * `BXE_VERMELHO=1` (SÓ para ver o teste vermelho antes da migration): `aplicaBxe` aplica a Auditoria e o loss, mas NÃO a 700000 — o que os testes de comportamento esperam falha com o texto do 64º.
 */
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { aplicaAudg, audgViva, ROOT, zeraTravas } from "./audg-helpers";
import { aplicaLossg, md5LossgSucessor } from "./lossg-helpers";
import { MD5_700_ANTES, MD5_700_DEPOIS, MD5_700_NOVAS } from "./bxe-md5";
import { OBRIG_998000_MD5, OBRIG_998700_MD5 } from "./obrig-envio-dados";
import { desfazE2SePreciso } from "./e2-grade-helpers";

export const BXE_ARQ = {
  mig: "supabase/migrations/20261231700000_explosao_baixa_ao_salvar.sql",
  down: "supabase/rollback/20261231700000_explosao_baixa_ao_salvar_down.sql",
  /** OPCIONAL, DEPOIS do `_down`: apaga as 5 funções NOVAS (M-5 da revisão: sem ele o `_down_drop` da 610000 da Auditoria recusa, `audg610x_em_uso`). */
  drop: "supabase/rollback/20261231700000_explosao_baixa_ao_salvar_down_drop.sql",
};
export const BXE_ANTES = MD5_700_ANTES;
export const BXE_DEPOIS = MD5_700_DEPOIS;
export const BXE_NOVAS = MD5_700_NOVAS;
export const SIG_BXE_SALVAR = "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)";
export const SIG_BXE_BAIXAR = "public.baixar_estoque_tecido_corte(uuid,integer)";
export const SIG_BXE_MET = "public.salvar_explosao_metragem(uuid,jsonb,integer)";
export const SIG_BXE_AVI = "public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)";
export const SIG_BXE_ETQ = "public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)";

/** A migration existe no disco? (sem ela `aplicaBxe` é no-op: o gancho não quebra quem roda antes de ela existir). */
export const bxeNoDisco = (): boolean => existsSync(ROOT + BXE_ARQ.mig);

const md5De = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;

// 998000 (Deploy E, Task 6): redefine `salvar_explosao` e `baixar_estoque_tecido_corte` POR CIMA da 700000 (cadeia em `LOSSG_SUCESSORAS`). Estado "700000" EXATO = a 998000 desfeita (`aplicaBxe`/`voltaBxeSePreciso`).
export const OBRIG_ENVIO_ARQ = {
  mig: "supabase/migrations/20261231998000_obrig_envio.sql",
  down: "supabase/rollback/20261231998000_obrig_envio_down.sql",
};
const TRES_998000 = [OBRIG_998000_MD5.enviar, OBRIG_998000_MD5.salvar, OBRIG_998000_MD5.baixar] as const;

/** Alguma das 3 RPCs que a 998000 redefine está no DEPOIS dela? */
export async function obrigEnvioViva(c: Client): Promise<boolean> {
  for (const f of TRES_998000) if ((await md5De(c, f.sig)) === f.depois) return true;
  return false;
}

// 998700 (Deploy E, Task 6C): redefine `salvar_explosao`, `baixar_estoque_tecido_corte`, `kanban_restaurar` e `kanban_previa_restauracao` POR CIMA da 998000 (e cria o helper `_kanban_restaurar_destinos`, que o `_down` apaga). O `_down` da 998000 só aceita o texto da 998000: a 998700 sai ANTES (LIFO).
export const OBRIG_REPROVADO_ARQ = {
  mig: "supabase/migrations/20261231998700_obrig_envio_reprovado.sql",
  down: "supabase/rollback/20261231998700_obrig_envio_reprovado_down.sql",
};
const QUATRO_998700 = [OBRIG_998700_MD5.salvar, OBRIG_998700_MD5.baixar, OBRIG_998700_MD5.restaurar, OBRIG_998700_MD5.previa] as const;

/** Alguma das 4 funções que a 998700 redefine está no DEPOIS dela? */
export async function obrigReprovadoViva(c: Client): Promise<boolean> {
  for (const f of QUATRO_998700) if ((await md5De(c, f.sig)) === f.depois) return true;
  return false;
}

/** Desfaz NESTA txn a 998700 (devolve as 4 funções ao texto de ANTES e apaga o helper). No-op sem ela ou sem o arquivo no disco. */
export async function voltaObrigReprovadoSePreciso(c: Client): Promise<void> {
  await desfazE2SePreciso(c); // LIFO: a 999720 (Deploy E parte d) fica por cima da 998700 em `salvar_explosao`
  if (!existsSync(ROOT + OBRIG_REPROVADO_ARQ.down) || !(await obrigReprovadoViva(c))) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, OBRIG_REPROVADO_ARQ.down);
  } finally {
    await zeraTravas(c);
  }
}

/** Desfaz NESTA txn a 998000 (o `_down` devolve as 3 RPCs ao texto de ANTES; as 4 funções novas FICAM, inertes). No-op sem ela ou sem o arquivo no disco. Sai ANTES da 700000 (LIFO: a guarda do `_down` da 700000 exige o texto dela). */
export async function voltaObrigEnvioSePreciso(c: Client): Promise<void> {
  await voltaObrigReprovadoSePreciso(c); // LIFO: a 998700 (Task 6C) fica por cima da 998000
  if (!existsSync(ROOT + OBRIG_ENVIO_ARQ.down) || !(await obrigEnvioViva(c))) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, OBRIG_ENVIO_ARQ.down);
  } finally {
    await zeraTravas(c);
  }
}

/** As 5 funções TROCADAS estão no texto DEPOIS (ou no da 998000, sucessora por cima nas 2 da Explosão) e as 5 NOVAS existem com o texto da migration? */
export async function bxeViva(c: Client): Promise<boolean> {
  for (const [sig, m] of Object.entries(BXE_DEPOIS)) if (!md5LossgSucessor(sig, m).includes((await md5De(c, sig)) ?? "")) return false;
  for (const [sig, m] of Object.entries(BXE_NOVAS)) if ((await md5De(c, sig)) !== m) return false;
  return true;
}

/** Alguma das 5 trocadas está no DEPOIS (o `_down` tem o que desfazer)? */
export async function bxeAlgumaViva(c: Client): Promise<boolean> {
  for (const [sig, m] of Object.entries(BXE_DEPOIS)) if (md5LossgSucessor(sig, m).includes((await md5De(c, sig)) ?? "")) return true;
  return false;
}

/**
 * Ordem do deploy NESTA txn: a Auditoria até a 620000 → o loss (≤ 440000) → a 700000. Cada passo já vivo é pulado. Sem o arquivo da migration no disco = só as dependências (no-op para o resto).
 * `BXE_VERMELHO=1` deixa a 700000 de fora (ver o teste vermelho).
 */
export async function aplicaBxe(c: Client): Promise<void> {
  exigeBancoLocal();
  await voltaObrigEnvioSePreciso(c); // o estado entregue é o da 700000 EXATO (a 998000, por cima, sai antes)
  if (!(await audgViva(c, "620000"))) await aplicaAudg(c, "620000");
  await aplicaLossg(c);
  if (!bxeNoDisco() || process.env.BXE_VERMELHO === "1") return;
  if (await bxeViva(c)) return;
  try {
    await aplicarArquivo(c, BXE_ARQ.mig);
  } finally {
    await zeraTravas(c);
  }
}

/** Desfaz NESTA txn a 700000 (o `_down` devolve o texto de ANTES das 5 funções; as 5 novas FICAM, inertes). No-op se nenhuma das 5 está no DEPOIS. */
export async function voltaBxeSePreciso(c: Client): Promise<void> {
  if (!bxeNoDisco() || !(await bxeAlgumaViva(c))) return;
  exigeBancoLocal();
  await voltaObrigEnvioSePreciso(c); // LIFO: a 998000 (a mais nova, por cima da 700000 nas 2 da Explosão) sai antes — senão a guarda `bxe700_down` recusa
  try {
    await aplicarArquivo(c, BXE_ARQ.down);
  } finally {
    await zeraTravas(c);
  }
}

/** Alguma das 5 NOVAS existe no catálogo (mesmo inerte, depois do `_down`)? */
export async function bxeNovasExistem(c: Client): Promise<boolean> {
  for (const sig of Object.keys(BXE_NOVAS)) if ((await md5De(c, sig)) !== null) return true;
  return false;
}

/** Desfaz NESTA txn a 700000 por inteiro: o `_down` e depois o `_down_drop` (as 5 NOVAS saem do catálogo). No-op se o arquivo do drop não existe ou se não há nada a apagar. */
export async function dropBxeSePreciso(c: Client): Promise<void> {
  await voltaBxeSePreciso(c);
  if (!existsSync(ROOT + BXE_ARQ.drop) || !(await bxeNovasExistem(c))) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, BXE_ARQ.drop);
  } finally {
    await zeraTravas(c);
  }
}

/** Regra da casa `md5…Sucessor` para os pinos das 5 funções desta frente: o pino antigo aceita também o DEPOIS da 700000 (a cadeia mora em `LOSSG_SUCESSORAS`). */
export const md5BxeSucessor = (sig: string, pinado: string): string[] => md5LossgSucessor(sig, pinado);
