/**
 * Frente LOSS GERAL (Deploy A3: Qtd necessária com perda + "a separar/a enviar" sem pré-preenchimento + % Loss padrão da loja): as migrations
 * `20261231400000` … `20261231450000` aplicadas DENTRO da transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelo gancho
 * `LOSSG_TXN=1` de `db.ts` — ensaio do estado "depois" na suíte inteira sem tocar a cópia — e por quem precisar do estado "depois"/"antes" num teste.
 * Mesmo molde do `loss-helpers.ts` (370000) e do `urg-a-dados.ts` (registro por bloco). Plano: docs/superpowers/plans/2026-12-18-loss-planejado-e-padrao.md (T7, Step 1).
 *
 * UM REGISTRO POR MIGRATION (`LOSSG_REG`), preenchido por quem cria a migration (Tasks 7, 10, 6, 14, 11, 17 — o registro nasce junto do arquivo):
 *   • `sentinela` + `MD5` = as funções que ela cria/redefine, com o md5 ANTES (null = função NOVA) e DEPOIS (o `md5(pg_get_functiondef)` do catálogo; sai do
 *     `md5.txt` do gerador e é conferido contra o cabeçalho ACCEPTED-MD5 do arquivo pelo teste "registro" do bloco);
 *   • `dropGuc` = a GUC de confirmação do `_down_drop` (se houver `drop` em `LOSSG_ARQUIVOS`).
 * Arquivo da migration no disco SEM registro = o harness PARA com a instrução de registrar (nunca aplica às cegas); registro sem arquivo = ignorado (no-op).
 *   • `lossgBlocos()`           = os blocos da frente que existem no disco, na ordem do deploy;
 *   • `lossgViva(c)`            = TODOS esses blocos estão no md5 DEPOIS (sem nenhum bloco no disco = false);
 *   • `aplicaLossg(c, ate?)`    = aplica NESTA txn, na ordem, o que ainda não está vivo (no-op se viva; a guarda md5 de cada arquivo recusa texto estranho; devolve as travas da suíte);
 *   • `voltaLossgSePreciso(c)`  = desfaz NESTA txn, em ordem inversa (LIFO), os blocos que têm alguma função no DEPOIS (o `_down` deixa colunas/chaves inertes: a coluna `loss_padrao` FICA);
 *   • `dropLossgSePreciso(c)`   = `voltaLossgSePreciso` + os `_down_drop` (coluna/CHECK apagados) — para o teste que precisa do estado "antes" SEM a coluna;
 *   • `md5LossgSucessor(sig, pinado)` = regra da casa `md5…Sucessor`: um pino ANTIGO do md5 de uma função que esta frente redefine aceita também o DEPOIS dela
 *                               (e, em cadeia, o DEPOIS do bloco seguinte que a redefina de novo — ex.: outra coluna da Config da Loja por cima da 400000).
 * ⚠️ A 400000 faz ALTER TABLE em `tenant_config`: AccessExclusive nela até o fim da txn (teste com 2ª conexão em tenant_config, ou que meça os locks do PRÓPRIO apply, leva 55P03/lock
 * a mais SÓ neste gancho — mesma classe do `MOD_TXN`/`SLM_TXN`). Gancho ligado = rodar UM arquivo por vez, com `--no-file-parallelism`, e nada amplo (a prévia 5190 e outros agentes
 * usam a mesma cópia).
 */
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export type LossgId = "400000" | "410000" | "420000" | "430000" | "440000" | "450000";
/** Ordem do deploy (banco 1º tempo: 400000 → 440000; SITE; banco 2º tempo: 450000). A volta é a inversa (LIFO). */
export const LOSSG_ORDEM: readonly LossgId[] = ["400000", "410000", "420000", "430000", "440000", "450000"];

export interface LossgArquivos {
  mig: string;
  down: string;
  drop?: string;
}
const arq = (id: LossgId, stem: string, drop = false): LossgArquivos => ({
  mig: `supabase/migrations/20261231${id}_${stem}.sql`,
  down: `supabase/rollback/20261231${id}_${stem}_down.sql`,
  ...(drop ? { drop: `supabase/rollback/20261231${id}_${stem}_down_drop.sql` } : {}),
});
/** Nomes dos arquivos (do plano: Tasks 7, 10, 6, 14, 11, 17). Existir aqui não significa existir no disco: `lossgBlocos` confere. */
export const LOSSG_ARQUIVOS: Record<LossgId, LossgArquivos> = {
  "400000": arq("400000", "loss_padrao_config", true),
  "410000": arq("410000", "loss_padrao_insumos"),
  "420000": arq("420000", "explosao_conferencia", true),
  "430000": arq("430000", "explosao_gravadores"),
  "440000": arq("440000", "loss_estoque_aviamento"),
  "450000": arq("450000", "explosao_semente_vazia_liga"),
};

export interface LossgBloco {
  /** Uma das funções de `MD5` (a que diz "o bloco está vivo"). */
  sentinela: string;
  /** md5 ANTES (null = função NOVA, criada pelo bloco) e DEPOIS de cada função que o bloco cria/redefine (assinatura completa com `public.`). */
  MD5: Record<string, { antes: string | null; depois: string }>;
  /** GUC de confirmação do `_down_drop` (`SET LOCAL <guc> = 'sim'`), quando o bloco tem `drop`. */
  dropGuc?: string;
}

const SIG_SALVAR_CONFIG_LOJA = "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)";
const SIG_SALVAR_EXPLOSAO = "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)";

/** Registro por migration. A 400000: o `md5.txt` do gerador (.superpowers/sdd/2026-12-18-loss-geral/mig/gen_400000.py) e o cabeçalho ACCEPTED-MD5 do arquivo. */
export const LOSSG_REG: Partial<Record<LossgId, LossgBloco>> = {
  "400000": {
    sentinela: SIG_SALVAR_CONFIG_LOJA,
    MD5: {
      [SIG_SALVAR_CONFIG_LOJA]: { antes: "b8a42330d722be4bee5601be04b6507b", depois: "163068aa89de84c98fd1192e1ca18f35" },
    },
    dropGuc: "app.confirmo_apagar_loss_padrao",
  },
  // 420000 (Task 6): a Explosão aceita linha vazia, o envio sem conferência é bloqueado e o Salvar entra na Auditoria. Gerador: .superpowers/sdd/2026-12-18-loss-geral/mig/gen_420000.py
  // (md5.txt). SÓ as 4 funções REDEFINIDAS entram aqui: os 3 helpers NOVOS (`_explosao_semente_vazia`, `_explosao_exige_conferencia`, `_explosao_foto`) FICAM no catálogo depois do `_down`
  // (inertes), então registrá-los faria `voltaLossgSePreciso` achar o bloco "vivo" para sempre; o md5 deles é conferido pelo teste explosao-conferencia.test.ts (cabeçalho ACCEPTED-MD5).
  "420000": {
    sentinela: SIG_SALVAR_EXPLOSAO,
    MD5: {
      "public._salvar_explosao_aviamento_separar_core(uuid,jsonb)": { antes: "8a80a182942dc55f5bdf46de7aa759a0", depois: "45552a29b1fa999d3c2f0f9693928b5d" },
      "public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)": { antes: "3eae6b9b7ef286e1eef9956895b1dd25", depois: "efbd6567dff7f7d503bb1b0faa84aa45" },
      [SIG_SALVAR_EXPLOSAO]: { antes: "c64e79a7bb2fb8aafcf7e297fafa4940", depois: "0cb565695bea6617359b20c04973fe1f" },
      "public.baixar_estoque_tecido_corte(uuid,integer)": { antes: "599d3e6fee1c6876aefdbec6777fbc4b", depois: "0cefd720b078145dacf6b47c4701d2a9" },
    },
    dropGuc: "app.confirmo_apagar_explosao_conferencia",
  },
};

export interface LossgBlocoNoDisco {
  id: LossgId;
  arq: LossgArquivos;
  reg: LossgBloco;
}

/** Os blocos cuja migration existe no disco, na ordem do deploy. `existe`/`reg` injetáveis só para testar o próprio harness. */
export function lossgBlocos(
  existe: (rel: string) => boolean = (rel) => existsSync(ROOT + rel),
  reg: Partial<Record<LossgId, LossgBloco>> = LOSSG_REG,
): LossgBlocoNoDisco[] {
  const out: LossgBlocoNoDisco[] = [];
  for (const id of LOSSG_ORDEM) {
    const a = LOSSG_ARQUIVOS[id];
    if (!existe(a.mig)) continue;
    const r = reg[id];
    if (!r) {
      throw new Error(
        `lossg: a migration ${id} (${a.mig}) existe no disco mas NÃO tem registro em LOSSG_REG (tests/integration/lossg-helpers.ts) — registre as funções dela com o md5 ANTES/DEPOIS (o md5.txt do gerador)`,
      );
    }
    out.push({ id, arq: a, reg: r });
  }
  return out;
}

/** `SET LOCAL` das migrations vale para a txn INTEIRA do teste: devolve ao normal da suíte (como o `zeraTravas` do loss-helpers/e1-helpers). */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

const md5De = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;

/** Todas as funções do bloco estão no DEPOIS? */
async function blocoViva(c: Client, b: LossgBloco): Promise<boolean> {
  for (const [sig, { depois }] of Object.entries(b.MD5)) if ((await md5De(c, sig)) !== depois) return false;
  return true;
}

/** Alguma função do bloco está no DEPOIS? (decide se o `_down` tem o que desfazer). */
async function blocoAlgumaViva(c: Client, b: LossgBloco): Promise<boolean> {
  for (const [sig, { depois }] of Object.entries(b.MD5)) if ((await md5De(c, sig)) === depois) return true;
  return false;
}

/** Tudo o que existe no disco da frente (até `ate`, inclusive) está no DEPOIS? Sem nenhum bloco no disco = false. */
export async function lossgViva(c: Client, ate: LossgId = "450000"): Promise<boolean> {
  const bs = lossgBlocos().filter((b) => b.id <= ate);
  if (bs.length === 0) return false;
  for (const b of bs) if (!(await blocoViva(c, b.reg))) return false;
  return true;
}

/** Aplica NESTA txn, na ordem, as migrations da frente (até `ate`) que ainda não estão vivas. No-op se vivas. A guarda md5 de cada arquivo recusa (P0001) texto estranho. */
export async function aplicaLossg(c: Client, ate: LossgId = "450000"): Promise<void> {
  const bs = lossgBlocos().filter((b) => b.id <= ate);
  if (bs.length === 0) return;
  exigeBancoLocal();
  for (const b of bs) {
    if (await blocoViva(c, b.reg)) continue;
    try {
      await aplicarArquivo(c, b.arq.mig);
    } finally {
      await zeraTravas(c);
    }
  }
}

/** Desfaz NESTA txn, em ordem inversa (LIFO), os blocos que têm alguma função no DEPOIS. No-op se nenhum. Colunas/chaves que o `_down` deixa inertes FICAM. */
export async function voltaLossgSePreciso(c: Client): Promise<void> {
  const bs = lossgBlocos().reverse();
  for (const b of bs) {
    if (!(await blocoAlgumaViva(c, b.reg))) continue;
    exigeBancoLocal();
    try {
      await aplicarArquivo(c, b.arq.down);
    } finally {
      await zeraTravas(c);
    }
  }
}

/** `voltaLossgSePreciso` + os `_down_drop` (em ordem inversa): o estado "antes" SEM a coluna/CHECK da 400000. DDL na txn do teste — só na cópia local. */
export async function dropLossgSePreciso(c: Client): Promise<void> {
  await voltaLossgSePreciso(c);
  for (const b of lossgBlocos().reverse()) {
    if (!b.arq.drop || !b.reg.dropGuc) continue;
    exigeBancoLocal();
    await c.query("SELECT set_config($1, 'sim', true)", [b.reg.dropGuc]);
    try {
      await aplicarArquivo(c, b.arq.drop);
    } finally {
      await c.query("SELECT set_config($1, '', true)", [b.reg.dropGuc]);
      await zeraTravas(c);
    }
  }
}

/**
 * Regra da casa `md5…Sucessor` (como `md5LossSucessor`/`md5E1Sucessor`): um pino ANTIGO do md5 de uma função que esta frente redefine aceita também o DEPOIS dela
 * — e, em cadeia, o DEPOIS do bloco seguinte que redefina a mesma função (o ANTES do seguinte = o DEPOIS do anterior). Outra função ou outro md5 = só o pinado.
 * Aceita a assinatura com ou sem `public.`. NUNCA trocar o número do pino à mão: ele continua valendo para o estado "antes" (cópia de hoje, produção até o deploy).
 */
export function md5LossgSucessor(sig: string, pinado: string): string[] {
  const chave = sig.startsWith("public.") ? sig : "public." + sig;
  const out = [pinado];
  for (const id of LOSSG_ORDEM) {
    const m = LOSSG_REG[id]?.MD5[chave];
    if (m && m.antes !== null && out.includes(m.antes) && !out.includes(m.depois)) out.push(m.depois);
  }
  return out;
}
