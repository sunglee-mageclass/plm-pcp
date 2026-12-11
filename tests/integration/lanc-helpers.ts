/**
 * Lançamento configurável em Cadastro › Atributos (migration `20261230100000_lancamento_opcoes`) aplicada DENTRO da transação do teste
 * (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelo gancho `LANC_TXN=1` de `db.ts` (ensaio do estado "depois" na suíte
 * inteira sem tocar a cópia) e por quem precisar do estado "depois"/"antes" num teste. Mesmo molde do `ncm-helpers.ts`.
 *
 * SENTINELA "viva" = o md5 de `_seed_tenant_defaults` é o DEPOIS (`eb4068c2`) — NÃO "a tabela existe": o `_down` NEUTRO deixa a tabela (e os
 * dados) no banco, então "a tabela existe" seguiria verdadeiro depois dele.
 *
 * TRAVAS DO ARQUIVO: a ida e o `_down` fazem `SET LOCAL transaction_timeout = '30s'` e `SET LOCAL lock_timeout = '1500ms'` — valem para a txn
 * INTEIRA do teste e vazariam para o resto dele. Por isso `aplicaLanc`/`voltaLancamentoSePreciso` terminam zerando o timeout de transação e
 * devolvendo o `lock_timeout` de 3 s da suíte (padrão `zeraTimeouts` de `seg-s3a-helpers`).
 *
 * LIFO — a ida redefine `_seed_tenant_defaults` (troca de texto sobre o 68fa8c35 da Integração 1) e cria 2 RPCs de escrita que CITAM
 * `_seg_exige_pagina` (da S3a). Por isso, com ela viva:
 *   (a) o inverso da Integração 1 (`20261007100000_integracao_1_tabelas_down`) RECUSA (a guarda md5 do seed só aceita o ANTES ou ANTES + o
 *       trecho da Integração) — `voltaLancamentoSePreciso` ANTES (feito em `aplica(c, INVERSOS[0])` e em `prepara` do `integracao-helpers`);
 *   (b) o `_down_drop` da S3a (`20261101100000`, DROP do helper) RECUSA enquanto alguma função o cita — `voltaS3a(c, true)` volta o Lançamento antes;
 *   (c) o `_down_drop` da Modularidade T1 (`20261103100000`) só varre `_exige_modulos`/`_tenant_modulo_ligado` (as RPCs do Lançamento não os
 *       citam: medido, 0 funções) — NÃO recusa por causa dela; os testes da Mod voltam o Lançamento antes mesmo assim (ordem do laudo: frente
 *       mais nova primeiro; custo = 1 consulta de md5).
 */
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";

export const LANC_MIG = "supabase/migrations/20261230100000_lancamento_opcoes.sql";
export const LANC_DOWN = "supabase/rollback/20261230100000_lancamento_opcoes_down.sql";
export const LANC_DOWN_DROP = "supabase/rollback/20261230100000_lancamento_opcoes_down_drop.sql";
/** md5(pg_get_functiondef) de `_seed_tenant_defaults`: o ANTES (= Integração 1 aplicada, o pino de dependência da I3b) e o DEPOIS da ida. */
export const LANC_SEED_ANTES = "68fa8c350f62838d7c367d0cfae89997";
export const LANC_SEED_DEPOIS = "eb4068c29d4bbf3712526cbb8491019c";

/**
 * Pino ANTIGO do md5 do `_seed_tenant_defaults` aceita o texto do Lançamento por cima (regra da casa `md5…Sucessor`, como `md5OuSucessorI3`):
 * um pino igual ao ANTES da frente (68fa8c35) também aceita o DEPOIS (eb4068c2). Outra função ou outro md5 = só o pinado.
 */
export function md5LancSucessor(sig: string, pinado: string): string[] {
  const k = sig.replace(/^public\./, "");
  return k === "_seed_tenant_defaults(uuid)" && pinado === LANC_SEED_ANTES ? [pinado, LANC_SEED_DEPOIS] : [pinado];
}

/**
 * Relatório personalizável × Lançamento: a ida troca SÓ o rótulo da dimensão 'semana' no `_relatorio_catalogo()` SQL ("Semana" → "Lançamento"; passo
 * 6b da migration), espelho do TS `DIMENSOES` (já "Lançamento"). Os testes do Relatório que comparam a resposta do banco com o TS (`relatorio-catalogo`,
 * `relatorio-motor`) chamam isto: se a cópia ainda tem o rótulo antigo, aplica SÓ o bloco do catálogo da migration (um CREATE OR REPLACE de função, sem a
 * trava de auth/storage da tabela/policy da migration inteira) — o texto vem do ARQUIVO da migration (é ele que é provado). Sem o Relatório na base = no-op.
 */
export async function catalogoRelatorioNoDepoisDoLancamento(c: Client): Promise<void> {
  const ok = await c.query(
    `SELECT CASE WHEN to_regprocedure('public._relatorio_catalogo()') IS NULL THEN true
                 ELSE exists (SELECT 1 FROM jsonb_array_elements(public._relatorio_catalogo() -> 'dimensoes') d
                               WHERE d ->> 'key' = 'semana' AND d ->> 'rotulo' = 'Lançamento') END AS ok`,
  );
  if (ok.rows[0]?.ok === true) return;
  exigeBancoLocal();
  const raiz = fileURLToPath(new URL("../../", import.meta.url));
  const sql = readFileSync(raiz + LANC_MIG, "utf8");
  const m = /DO \$cat\$[\s\S]*?EXECUTE \$sql\$\n([\s\S]*?)\n    \$sql\$;/.exec(sql);
  if (!m) throw new Error("passo 6b (catalogo do Relatorio) nao encontrado em " + LANC_MIG);
  await c.query(m[1]);
}

/** A ida está viva NESTA txn? (md5 do seed no DEPOIS.) */
export async function lancViva(c: Client): Promise<boolean> {
  const r = await c.query(
    "SELECT md5(pg_get_functiondef(to_regprocedure('public._seed_tenant_defaults(uuid)'))) = $1 AS ok",
    [LANC_SEED_DEPOIS],
  );
  return r.rows[0]?.ok === true;
}

/** As migrations fazem SET LOCAL de 2 travas (valem para a txn INTEIRA do teste): devolve ao normal do teste. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
}

/** Aplica a ida DENTRO da txn do teste (pula se já está viva). A guarda md5 do arquivo recusa se outra frente mexeu no seed/catálogo. */
export async function aplicaLanc(c: Client): Promise<void> {
  exigeBancoLocal();
  if (!(await lancViva(c))) {
    try {
      await aplicarArquivo(c, LANC_MIG);
    } finally {
      await zeraTravas(c);
    }
  }
}

/**
 * LIFO: se a ida está viva, aplica o `_down` NEUTRO (seed de volta ao ANTES 68fa8c35, RPCs neutras, catálogo do Relatório de volta ao rótulo
 * "Semana"; a tabela e os dados FICAM). Chamar ANTES de aplicar/voltar frentes antigas que fixam o md5 do seed (Integração 1) ou que dropam o helper
 * `_seg_exige_pagina` (S3a). Sem a ida viva é no-op.
 */
export async function voltaLancamentoSePreciso(c: Client): Promise<void> {
  if (!(await lancViva(c))) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, LANC_DOWN);
  } finally {
    await zeraTravas(c);
  }
}
