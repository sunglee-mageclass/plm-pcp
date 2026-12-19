/**
 * Status Em desenvolvimento/Aprovado + Lacrado + Molde (migration `20261230110000_status_lacrado_molde`) aplicada DENTRO da transação do teste
 * (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelo gancho `SLM_TXN=1` de `db.ts` (ensaio do estado "depois" na suíte inteira
 * sem tocar a cópia) e por quem precisar do estado "depois"/"antes" num teste. Mesmo molde do `lanc-helpers.ts`.
 *
 * SENTINELA "viva" = o md5 de `salvar_card_planejamento` é o DEPOIS — NÃO "as colunas existem": o `_down` NEUTRO deixa `modelos.lacrado`/`molde`
 * (e os valores) no banco, então "a coluna existe" seguiria verdadeiro depois dele.
 *
 * TRAVAS DO ARQUIVO: a ida e o `_down` fazem `SET LOCAL transaction_timeout = '30s'`, `SET LOCAL lock_timeout = '1500ms'` e
 * `SET LOCAL check_function_bodies = off` — valem para a txn INTEIRA do teste e vazariam para o resto dele. Por isso `aplicaSlm`/
 * `voltaSlmSePreciso` terminam zerando o timeout de transação, devolvendo o `lock_timeout` de 3 s da suíte e religando a checagem de corpo.
 * ⚠️ A ida toma AccessExclusive em `modelos` ATÉ O FIM da txn (ALTER TABLE): com `SLM_TXN=1`, teste que abre 2ª conexão tocando `modelos` leva 55P03
 * só nesse modo (mesma classe documentada do `MOD_TXN`) — compare por NOME contra a base.
 *
 * LIFO — a ida redefine 5 funções (troca de texto sobre o ANTES = produção). Com ela viva RECUSAM (P0001, nada muda) os inversos antigos que fixam o
 * md5 dessas funções: `20261221120000_fechamento_travas_down` (salvar_card_planejamento), `20261103120000_mod_kanban_colecao_down` (Dashboards),
 * `20261226100000_exportar_lancamento_down` (_exportar_produtos_core) e `20261219120000_relatorio_export_colaboradores_down` (_relatorio_dim_sql).
 * Chame `voltaSlmSePreciso` ANTES de aplicá-los.
 */
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { voltaLacradoStatusSePreciso } from "./lacrado-helpers";

export const SLM_MIG = "supabase/migrations/20261230110000_status_lacrado_molde.sql";
export const SLM_DOWN = "supabase/rollback/20261230110000_status_lacrado_molde_down.sql";
export const SLM_DOWN_DROP = "supabase/rollback/20261230110000_status_lacrado_molde_down_drop.sql";

/** md5(pg_get_functiondef) das 5 funções: o ANTES (= texto da PRODUÇÃO) e o DEPOIS da ida (gerados por `mig/gen.py`; conferidos em `status-lacrado-molde.test.ts`). */
export const SLM_MD5: Record<string, { antes: string; depois: string }> = {
  "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)": {
    antes: "ca8207f3b83af07fe520bd3530ed8b15",
    depois: "a0a165eb97f9503422ccc209778f6c7a",
  },
  "public._dashboard_colecao_core(date,date,text,uuid,uuid)": {
    antes: "e216bde59e8da32b0415b1318cf9d461",
    depois: "4811dba2771bc9ed10ac5218e391b056",
  },
  "public._dashboard_producao_core(date,date,text,uuid)": {
    antes: "2faa32104542259e36e50ff46a007eb7",
    depois: "25c3e6b88096fd0cd8e11f78d4235f5c",
  },
  "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)": {
    antes: "d98c7e5862b8b51cfcf6c4eaa9da29ab",
    depois: "894a159441e3bfad6049488c86a03575",
  },
  "public._relatorio_dim_sql(text)": {
    antes: "6f090bc8f3b44279667605e6a95b6a79",
    depois: "aee3188d0a3de18534c84d529df8e911",
  },
};

const SENTINELA = "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)";

/**
 * Pino ANTIGO do md5 de uma das 5 funções aceita o texto desta frente por cima (regra da casa `md5…Sucessor`, como `md5LancSucessor`): um pino igual
 * ao ANTES (= produção) também aceita o DEPOIS. Outra função ou outro md5 = só o pinado. Aceita a assinatura com ou sem `public.`.
 */
export function md5SlmSucessor(sig: string, pinado: string): string[] {
  const chave = sig.startsWith("public.") ? sig : "public." + sig;
  const m = SLM_MD5[chave];
  return m && pinado === m.antes ? [pinado, m.depois] : [pinado];
}

/** A ida está viva NESTA txn? (md5 de `salvar_card_planejamento` no DEPOIS.) */
export async function slmViva(c: Client): Promise<boolean> {
  const r = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) = $2 AS ok", [SENTINELA, SLM_MD5[SENTINELA].depois]);
  return r.rows[0]?.ok === true;
}

/** As migrations fazem SET LOCAL de 3 configurações (valem para a txn INTEIRA do teste): devolve ao normal do teste. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/** Aplica a ida DENTRO da txn do teste (pula se já está viva). A guarda md5 do arquivo recusa se outra frente mexeu nas 5 funções. */
export async function aplicaSlm(c: Client): Promise<void> {
  exigeBancoLocal();
  if (!(await slmViva(c))) {
    try {
      await aplicarArquivo(c, SLM_MIG);
    } finally {
      await zeraTravas(c);
    }
  }
}

/**
 * LIFO: se a ida está viva, aplica o `_down` NEUTRO (os 5 textos de volta ao ANTES; as colunas e os dados FICAM). Chamar ANTES de aplicar/voltar
 * frentes antigas que fixam o md5 dessas funções (Fechamento 50º, Mod T3, Exportar Lançamento, Relatório Colaboradores). Sem a ida viva é no-op.
 */
export async function voltaSlmSePreciso(c: Client): Promise<void> {
  if (!(await slmViva(c))) return;
  exigeBancoLocal();
  await voltaLacradoStatusSePreciso(c); // LIFO: a 500000 (Lacrado como status) troca 2 das 5 funções da SLM por cima; o `_down` da SLM recusa com ela viva
  try {
    await aplicarArquivo(c, SLM_DOWN);
  } finally {
    await zeraTravas(c);
  }
}
