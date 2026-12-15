/**
 * Frente E1 (grade única do card): as 6 migrations `20261231{130000,140000,150000,160000,170000,180000}_e1_*` aplicadas DENTRO da transação do teste
 * (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelos ganchos `E1_TXN=1` (130000…170000) e `E1_TRAVA_TXN=1` (130000…180000, a
 * trava total = soma + unicidade do bloco, o ÚLTIMO do kit) de `db.ts` — ensaio do estado "depois" na suíte inteira sem tocar a cópia — e por
 * quem precisar do estado "depois"/"antes" num teste. Mesmo molde do `tecmes-helpers.ts`/`expobr-helpers.ts`.
 *
 * COMO UMA TAREFA REGISTRA A MIGRATION DELA: (1) o gerador dela escreve o bloco do próprio id em `e1-dados.ts` (`E1_MD5`: md5 ANTES/DEPOIS de cada
 * função); (2) ela preenche o `sentinela` da entrada dela em `E1_MIGS` — UMA assinatura cujo md5 DEPOIS só ESSA migration dá (função nova, ou
 * redefinida que nenhuma migration posterior da frente redefina de novo). Entrada sem sentinela = "viva" nunca é detectada: `aplicaE1` reaplica o
 * arquivo (idempotente pela guarda) e `voltaE1SePreciso` não o desfaz.
 *
 * ARQUIVO AUSENTE = NO-OP: as 6 entradas já estão listadas na ordem do desenho (§10), mas só existem no repositório as das tarefas já feitas;
 * `aplicaE1`/`voltaE1SePreciso` pulam o que não existe (o gancho `E1_TXN=1` roda em árvore só com a 130000).
 *
 *   • `e1Viva(c, mig)`         = o sentinela da migration existe E o md5 dele é o DEPOIS registrado em `E1_MD5` (md5 não registrado → false);
 *   • `aplicaE1(c, ate)`       = aplica, NA ORDEM, cada migration com id <= `ate` (padrão "170000") cujo arquivo existe e que ainda não está viva;
 *   • `voltaE1SePreciso(c)`    = LIFO (180000 → 130000): aplica o `_down` de cada migration viva cujo arquivo `_down` existe. O `_down_drop` da 180000
 *                                (DROP TRIGGER, horário calmo) NÃO entra aqui: o teste dele o aplica à mão.
 *
 * TRAVAS DOS ARQUIVOS: cada ida/`_down` faz `SET LOCAL transaction_timeout`/`lock_timeout` (e, se quiser, `check_function_bodies`), que valem para a txn
 * INTEIRA do teste e vazariam para o resto dele. Por isso `aplicaE1`/`voltaE1SePreciso` terminam (só se aplicaram algo) zerando o timeout de
 * transação, devolvendo o `lock_timeout` de 3 s da suíte e religando a checagem de corpo.
 *
 * LIFO com os inversos ANTIGOS: nenhum `_down` antigo guarda as funções NOVAS `_e1_*` (a 130000 só cria). As redefinições das migrations seguintes
 * (140000…180000) trazem os pinos próprios no `E1_MD5` e quem pina o ANTES de uma função redefinida passa a aceitar o sucessor (padrão `md5…Sucessor`).
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { E1_MD5 } from "./e1-dados";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export type E1Mig = {
  /** os 6 dígitos do prefixo `20261231NN0000` ("130000"…"180000"); a ordem de comparação é a ordem de aplicação */
  id: string;
  mig: string;
  down: string;
  /** assinatura (com `public.`) que diz se a migration está viva; null = ainda não registrada pela tarefa dona */
  sentinela: string | null;
};

const entrada = (id: string, nome: string, sentinela: string | null): E1Mig => ({
  id,
  mig: `supabase/migrations/20261231${id}_${nome}.sql`,
  down: `supabase/rollback/20261231${id}_${nome}_down.sql`,
  sentinela,
});

/** As 6 migrations da frente, na ORDEM de aplicação (o `_down` de cada uma desfaz só ela). */
export const E1_MIGS: E1Mig[] = [
  entrada("130000", "e1_grade_regra", "public._e1_destrinchar(integer,jsonb,text[],text)"),
  entrada("140000", "e1_gravar_grade", "public._e1_grade_gravar(uuid,jsonb,jsonb,text)"),
  // 150000: sentinela = a `_e1_plano_derivar` (o texto que muda a cada correção da derivação; a `_e1_dist_refazer` não muda e deixaria uma cópia com derivação velha "viva")
  entrada("150000", "e1_derivar_plano", "public._e1_plano_derivar(uuid)"),
  // 160000: sentinela = o core do Salvar único (nenhuma migration posterior da frente o redefine; a 150000 pina `_e1_plano_derivar` e esta não a toca)
  entrada("160000", "e1_salvar_unico", "public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)"),
  // 170000: sentinela = a correção (_e1_correcao_rodar: nenhuma migration posterior da frente a redefine; a 180000 só cria a trava)
  entrada("170000", "e1_correcao", "public._e1_correcao_rodar(jsonb,text,integer)"),
  entrada("180000", "e1_trava", null),
];

/** Os `_down` na mesma ordem de `E1_MIGS` (a volta percorre ao contrário: LIFO). */
export const E1_DOWNS: string[] = E1_MIGS.map((m) => m.down);

const ate_padrao = "170000";

const entradaDe = (mig: string | E1Mig): E1Mig => {
  const e = typeof mig === "string" ? E1_MIGS.find((m) => m.id === mig) : mig;
  if (!e) throw new Error(`e1-helpers: migration desconhecida (${String(mig)}); ids válidos: ${E1_MIGS.map((m) => m.id).join(", ")}`);
  return e;
};

/** A migration está viva NESTA txn? (sentinela existe e o md5 dele é o DEPOIS registrado em `E1_MD5`.) */
export async function e1Viva(c: Client, mig: string | E1Mig): Promise<boolean> {
  const e = entradaDe(mig);
  if (!e.sentinela) return false;
  const esperado = E1_MD5[e.id]?.[e.sentinela]?.depois;
  if (!esperado) return false;
  const r = await c.query("SELECT to_regprocedure($1) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure($1))) = $2 AS ok", [e.sentinela, esperado]);
  return r.rows[0]?.ok === true;
}

/** As migrations fazem SET LOCAL de 3 configurações (valem para a txn INTEIRA do teste): devolve ao normal do teste. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/**
 * Aplica DENTRO da txn do teste, na ordem, cada migration com id <= `ate` cujo arquivo existe e que ainda não está viva. A guarda md5 de cada arquivo
 * recusa se outra frente mexeu nas dependências. `ate` padrão = "170000" (o `E1_TXN`); "180000" = com a trava (o `E1_TRAVA_TXN`).
 */
export async function aplicaE1(c: Client, ate: string = ate_padrao): Promise<void> {
  exigeBancoLocal();
  let mexeu = false;
  try {
    for (const m of E1_MIGS) {
      if (m.id > ate) break;
      if (!existsSync(ROOT + m.mig)) continue;
      if (await e1Viva(c, m)) continue;
      mexeu = true;
      await aplicarArquivo(c, m.mig);
    }
  } finally {
    if (mexeu) await zeraTravas(c);
  }
}

/**
 * LIFO (180000 → 130000): aplica o `_down` de cada migration viva cujo arquivo `_down` existe — as funções voltam ao ANTES (as novas somem).
 * Chamar ANTES de aplicar/voltar frentes antigas que pinam o md5 de função que esta frente redefine. Sem nenhuma viva é no-op.
 * `ate` (opcional): só volta as migrations com id MAIOR que ele (`voltaE1SePreciso(c, "130000")` tira a 140000 em diante e deixa a conta única da T1 de pé).
 */
export async function voltaE1SePreciso(c: Client, ate?: string): Promise<void> {
  let mexeu = false;
  try {
    for (const m of [...E1_MIGS].reverse()) {
      if (ate !== undefined && m.id <= ate) break; // `ate`: volta só o que vem DEPOIS dele (ex.: "130000" deixa a conta única de pé)
      if (!existsSync(ROOT + m.down)) continue;
      if (!(await e1Viva(c, m))) continue;
      exigeBancoLocal();
      mexeu = true;
      await aplicarArquivo(c, m.down);
    }
  } finally {
    if (mexeu) await zeraTravas(c);
  }
}

/**
 * Regra da casa `md5…Sucessor` (como `md5SlmSucessor`/`md5LancSucessor`): um pino ANTIGO do md5 de uma função que esta frente redefine aceita também o texto
 * posterior. Se o pino for o ANTES de alguma migration da frente (E1_MD5), aceita o DEPOIS dela, e assim em cadeia (140000 → 150000 …) na ordem de `E1_MIGS`.
 * Outra função ou outro md5 = só o pinado. Aceita a assinatura com ou sem `public.`.
 * Quem pina o md5 de uma função redefinida por esta frente e roda com ela viva (E1_TXN=1, ou a migration aplicada na cópia) usa isto — e chama
 * `voltaE1SePreciso` ANTES de aplicar/voltar a migration ANTIGA que a fixa (LIFO).
 */
export function md5E1Sucessor(sig: string, pinado: string): string[] {
  const chave = sig.startsWith("public.") ? sig : "public." + sig;
  const out = [pinado];
  let atual = pinado;
  for (const m of E1_MIGS) {
    const par = E1_MD5[m.id]?.[chave];
    if (par && par.antes === atual && !out.includes(par.depois)) {
      out.push(par.depois);
      atual = par.depois;
    }
  }
  return out;
}
