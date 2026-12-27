/**
 * Frente E1 (grade única do card): as migrations `20261231{130000,140000,150000,160000,170000,175000,176000,180000}_e1_*` aplicadas DENTRO da transação do teste
 * (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelos ganchos `E1_TXN=1` (130000…176000) e `E1_TRAVA_TXN=1` (130000…180000, a
 * trava total = soma + unicidade do bloco, o ÚLTIMO do kit) de `db.ts` — ensaio do estado "depois" na suíte inteira sem tocar a cópia — e por
 * quem precisar do estado "depois"/"antes" num teste. Mesmo molde do `tecmes-helpers.ts`/`expobr-helpers.ts`.
 * DELTA DA SOBRA (16/dez, §13): a 175000 (`e1_sobra_regra`) e a 176000 (`e1_sobra_gravar`) entram ENTRE a 170000 e a 180000 e REDEFINEM funções que migrations
 * anteriores da frente criaram (`_e1_destrinchar`, `_e1_dist_refazer`, `_e1_correcao_card`, `_e1_correcao_lista_core`, depois `_e1_grade_gravar`…): o sentinela de uma
 * migration antiga "morre" (o md5 deixa de ser o DEPOIS dela) — `e1Viva` aceita o DEPOIS de qualquer migration POSTERIOR que redefine a mesma assinatura (md5E1Sucessor).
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
 *   • `aplicaE1(c, ate)`       = aplica, NA ORDEM, cada migration com id <= `ate` (padrão "176000") cujo arquivo existe e que ainda não está viva — a 180000 (a TRAVA) só entra
 *                                DEPOIS de `e1CoerenteParaTrava`: a ida dela recusa (`correcao_pendente`) enquanto houver linha com total ≠ Σ, e a cópia local ainda tem 119 linhas incoerentes (a BLUSA MARIENE é uma delas);
 *   • `voltaE1SePreciso(c)`    = LIFO (180000 → 130000): aplica o `_down` de cada migration viva cujo arquivo `_down` existe. O `_down` da 180000 é só o FREIO (neutraliza a função; gatilho e índice FICAM);
 *                                o `_down_drop` dela (DROP INDEX + DROP TRIGGER + DROP FUNCTION, horário calmo) NÃO entra aqui: o teste dele o aplica à mão.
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
import { desfazE2SePreciso } from "./e2-grade-helpers";
import { voltaLossgDepoisDe } from "./lossg-helpers";
import { E1_MD5 as E1_MD5_GERADO } from "./e1-dados";
import { OBRIG_5B } from "./obrig-5b-md5";

/**
 * `E1_MD5` = o GERADO (`e1-dados.ts`, nunca editado à mão) + o elo da Task 5B (Deploy E, 20261231997500): ela REDEFINE `importar_modelo_linha` POR CIMA da 140000 (o DEPOIS da 140000 `368d278e…` é o ANTES dela).
 * A 997500 não é da E1, mas entra na cadeia de md5 e na LIFO daqui (`voltaE1SePreciso` a desfaz primeiro, ANTES do `140000_down`, que pina o texto dessa função). A fonte do md5 é `obrig-5b-md5.ts`.
 */
const E1_MD5 = {
  ...E1_MD5_GERADO,
  "997500": { [OBRIG_5B.importar_modelo_linha.sig]: { antes: OBRIG_5B.importar_modelo_linha.antes, depois: OBRIG_5B.importar_modelo_linha.depois } },
} as typeof E1_MD5_GERADO;
/** A mesma tabela (gerada + elo da 5B) para quem confere o comprimento da cadeia de `md5E1Sucessor` (e1-gravar-grade). */
export { E1_MD5 as E1_MD5_CADEIA };

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export type E1Mig = {
  /** os 6 dígitos do prefixo `20261231NNN000` ("130000"…"180000"); a ordem de comparação é a ordem de aplicação */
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

/** As 11 migrations da frente (130000…180000, com a 175000/176000 do delta da sobra entre a 170000 e a 180000, a 330000 do Debugger O-1, a 340000 da guarda da proporção e a 350000 do plano derivado de todos os cards no fim), na ORDEM de aplicação (o `_down` de cada uma desfaz só ela). */
export const E1_MIGS: E1Mig[] = [
  entrada("130000", "e1_grade_regra", "public._e1_destrinchar(integer,jsonb,text[],text)"),
  entrada("140000", "e1_gravar_grade", "public._e1_grade_gravar(uuid,jsonb,jsonb,text)"),
  // 150000: sentinela = a `_e1_plano_derivar` (o texto que muda a cada correção da derivação; a `_e1_dist_refazer` não muda e deixaria uma cópia com derivação velha "viva")
  entrada("150000", "e1_derivar_plano", "public._e1_plano_derivar(uuid)"),
  // 160000: sentinela = o core do Salvar único (nenhuma migration posterior da frente o redefine; a 150000 pina `_e1_plano_derivar` e esta não a toca)
  entrada("160000", "e1_salvar_unico", "public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)"),
  // 170000: sentinela = a correção (_e1_correcao_rodar: nenhuma migration posterior da frente a redefine; a 180000 só cria a trava)
  entrada("170000", "e1_correcao", "public._e1_correcao_rodar(jsonb,text,integer)"),
  // 175000 (delta da sobra, D1): sentinela = `_e1_sobra_aceita` (NOVA; nenhuma migration posterior da frente a redefine)
  entrada("175000", "e1_sobra_regra", "public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)"),
  // 176000 (delta da sobra, D2): sentinela = `_e1_audit_sobra` (NOVA na 176000; o bloco "176000" de e1-dados.ts o traz quando a D2 gerar a migration; arquivo ausente = no-op)
  entrada("176000", "e1_sobra_gravar", "public._e1_audit_sobra(uuid,text,text,uuid,integer,text,integer,integer,jsonb)"),
  // 180000: sentinela = a função do gatilho da trava (só ela existe depois da 180000; o `_down` a NEUTRALIZA e o md5 deixa de ser o DEPOIS = "não viva"; o gatilho e o índice vão junto).
  entrada("180000", "e1_trava", "public.fn_modelo_grade_fecha()"),
  // 330000 (Debugger O-1, DEPOIS do pai-cor 320000 no kit; só `CREATE OR REPLACE` do replicar): sentinela = o próprio `_replicar_cards_plan_tecido_core` (nenhuma migration posterior o redefine). O padrão `aplicaE1` (<= "176000")
  // e o do `E1_TRAVA_TXN` (<= "180000") NÃO a aplicam; `voltaE1SePreciso` a desfaz primeiro (LIFO) quando viva — e `md5E1Sucessor` passa a aceitar o texto novo nos pinos antigos do replicar.
  entrada("330000", "e1_replicar_vaga_com_dados", "public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)"),
  // 340000 (re-revisão I-1, DEPOIS da 330000 no kit; CONSTRAINT TRIGGER adiado em `modelos` + a função dele): sentinela = a função nova `fn_e1_proporcao_marca` (o `_down` a NEUTRALIZA e o md5 deixa de ser o DEPOIS =
  // "não viva"; o gatilho fica). Exige a TRAVA (180000) viva: o gancho `E1_PROPORCAO_TXN` (db.ts → `aplicaE1Proporcao`) aplica a E1 até a 180000 e depois ela; o padrão `aplicaE1` e o `E1_TRAVA_TXN` NÃO a aplicam;
  // `voltaE1SePreciso` a desfaz primeiro (LIFO, antes da 330000: a 175000_down recusa com a função ativa).
  entrada("340000", "e1_proporcao_marca", "public.fn_e1_proporcao_marca()"),
  // 350000 (Debugger 2a rodada, C-054, DEPOIS da 340000 no kit; 2 `CREATE OR REPLACE` - `_e1_plano_marcas_aplicar` e `_salvar_plan_tecido_cards_core`, so catalogo, qualquer hora): sentinela = `_e1_plano_marcas_aplicar` (o md5
  // DEPOIS so a 350000 da; o `_down` devolve o da 176000 e ela deixa de estar "viva"). `_salvar_plan_tecido_cards_core` e o sentinela da 160000 e continua "viva" para ela (md5E1Sucessor: 160000 -> 176000 -> 350000). Nao exige a trava:
  // o gancho `E1_DERIVA_TXN` (db.ts -> `aplicaE1Deriva`) aplica a E1 padrao (130000..176000) e depois ela; o padrao `aplicaE1` e o `E1_TRAVA_TXN` NAO a aplicam; `voltaE1SePreciso` a desfaz primeiro (LIFO) quando viva.
  entrada("350000", "e1_plano_deriva_todos", "public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)"),
  // 375000 (Deploy A2, dono 18/dez: a "% Loss" mudada no Plan. Tecido muda junto a "% Loss CAD"; 1 `CREATE OR REPLACE`, so catalogo): nao e da E1, mas REDEFINE `_e1_card_gravar_do_plano` (176000) - entra aqui pela cadeia de
  // md5 e pela LIFO (`voltaE1SePreciso` a desfaz primeiro). Os ganchos da E1 NAO a aplicam; quem precisa dela chama `aplicarArquivo` (ver "LOSS no CAD" em e1-salvar-unico.test.ts).
  entrada("375000", "loss_plano_no_cad", "public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)"),
  // 430000 (Deploy A3, frente LOSS GERAL, Task 14: o card chega vazio à Explosão e os gravadores preservam a conferência, atrás da chave `_explosao_semente_vazia()`; 5 `CREATE OR REPLACE`, só catálogo): não é da E1, mas REDEFINE
  // `_salvar_cad_completo_core` e `_enviar_modelo_para_cad_core` (176000) — entra aqui pela cadeia de md5 e pela LIFO (`voltaE1SePreciso` a desfaz primeiro, ANTES do `176000_down` que pina o texto dessas duas). Os ganchos da E1
  // NÃO a aplicam (id > "176000"); quem precisa dela usa o harness da frente (`aplicaLossg`, lossg-helpers.ts), que exige a 420000.
  entrada("430000", "explosao_gravadores", "public._enviar_modelo_para_cad_core(uuid,text,text)"),
  // 997500 (Deploy E, Task 5B: o Importar "complementar" e a Integração conferem os campos obrigatórios; 3 `CREATE OR REPLACE`, só catálogo): não é da E1, mas REDEFINE `importar_modelo_linha` (140000) — entra aqui pela cadeia de
  // md5 e pela LIFO (`voltaE1SePreciso` a desfaz primeiro, ANTES do `140000_down`). Sentinela = a própria `importar_modelo_linha` (o `_down` a devolve ao 368d278e… e ela deixa de estar "viva"). Os ganchos da E1 NÃO a aplicam (id > "176000").
  entrada("997500", "obrig_importar_integracao", "public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)"),
];

/** Os `_down` na mesma ordem de `E1_MIGS` (a volta percorre ao contrário: LIFO). */
export const E1_DOWNS: string[] = E1_MIGS.map((m) => m.down);

const ate_padrao = "176000";

const entradaDe = (mig: string | E1Mig): E1Mig => {
  const e = typeof mig === "string" ? E1_MIGS.find((m) => m.id === mig) : mig;
  if (!e) throw new Error(`e1-helpers: migration desconhecida (${String(mig)}); ids válidos: ${E1_MIGS.map((m) => m.id).join(", ")}`);
  return e;
};

/** A BLUSA MARIENE (TPRG0827, Ave Rara, custo FECHADO — D5): a ÚNICA linha que a correção T5 NÃO toca (`custo_fechado`). O certo (pç 74 manda; recon §3): 34|PPP 8 / 36|PP 16 / 38|P 25 / 40|M 25 / 42|G 0 / 44|GG 0. */
export const E1_MARIENE = {
  modelo: "187bada1-00bf-462b-8acd-11d745cf0e91",
  total: 74,
  grades: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 } as Record<string, number>,
};

/**
 * A MESMA conta do gatilho `fn_modelo_grade_fecha` e da guarda da ida `correcao_pendente` da 180000 (que é a do `_e1_grade_gravar`: por valor — número ou texto numérico —, arredonda, negativo conta 0,
 * o resto 0; `grades` que não é objeto = 0). `g` = a expressão jsonb (ex.: "g.grades", "NEW.grades"). O teste da 180000 confere que o corpo do gatilho CONTÉM exatamente este texto.
 */
export const e1SomaSql = (g: string): string =>
  String.raw`coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(${g}) AS ce), 0)`;
/** O predicado "linha incoerente" (alias `g` = modelo_grades): grade_total (NULL = 0) ≠ soma dos tamanhos. */
export const E1_INCOERENTE_SQL = `coalesce(g.grade_total, 0) <> CASE WHEN jsonb_typeof(g.grades) = 'object' THEN ${e1SomaSql("g.grades")} ELSE 0 END`;

/** `session_replication_role = replica` só durante `fn` (volta ao valor de antes): o remendo do gancho não dispara gatilho de fila de custo/kanban nem sobe `rev` — fica invisível ao resto da suíte. Só na cópia local. */
async function semGatilhos<R>(c: Client, fn: () => Promise<R>): Promise<R> {
  const papel = (await c.query("SELECT current_setting('session_replication_role') AS v")).rows[0].v as string;
  if (!["origin", "replica", "local"].includes(papel)) throw new Error(`semGatilhos: session_replication_role inesperado (${papel})`);
  await c.query("SET LOCAL session_replication_role = 'replica'");
  try {
    return await fn();
  } finally {
    // `SET LOCAL` (não `set_config`: o supautils recusa o set_config deste parâmetro com "permission denied")
    await c.query(`SET LOCAL session_replication_role = '${papel}'`);
  }
}

export type E1Coerente = { modo: "rapida" | "cheia"; incoerentesAntes: number; correcao?: { corrigidos: number; pulados: number }; marieneCorrigida: boolean };

/**
 * Deixa a grade da cópia COERENTE (total = Σ em toda `modelo_grades`) DENTRO da txn, para a 180000 (a trava) poder ser aplicada — a guarda dela recusa com `correcao_pendente` senão. Só na cópia local.
 *   • modo "cheia"  = o que o kit faz: a correção T5 (`_e1_correcao_rodar`) com a lista inteira de elegíveis da cópia (170000 viva; ~5 s e 185 cards); depois a MARIENE.
 *   • modo "rapida" = só o que a trava exige, sem mexer em mais nada: `UPDATE grade_total = Σ` nas linhas incoerentes (menos a MARIENE) — ~20 ms. É o padrão do gancho `E1_TRAVA_TXN=1` porque a
 *                     correção cheia custa ~5 s POR txn e a suíte tem ~3.200 `withTx` (~4 h; e o `hookTimeout`/`testTimeout` de 30 s); `E1_TRAVA_CORRECAO=1` troca o padrão para "cheia".
 * Em AMBOS, no fim: o que sobrar incoerente FORA da MARIENE = erro (a trava recusaria; o motivo é do dono: NEEDS_CONTEXT); a MARIENE (custo fechado, D5) — se ainda incoerente — recebe a grade certa
 * (`E1_MARIENE.grades`, simula a correção do dono; se em produção/na cópia nova ela já estiver coerente, não faz nada). Roda como o kit (sem JWT).
 */
export async function e1CoerenteParaTrava(c: Client, modo: "rapida" | "cheia" = process.env.E1_TRAVA_CORRECAO === "1" ? "cheia" : "rapida"): Promise<E1Coerente> {
  exigeBancoLocal();
  const out: E1Coerente = { modo, incoerentesAntes: 0, marieneCorrigida: false };
  const prev = (await c.query("SELECT current_setting('request.jwt.claims', true) AS v")).rows[0]?.v ?? "";
  await c.query("SELECT set_config('request.jwt.claims', '', true)");
  try {
    out.incoerentesAntes = Number((await c.query(`SELECT count(*)::int AS n FROM public.modelo_grades g WHERE ${E1_INCOERENTE_SQL}`)).rows[0].n);
    if (modo === "cheia") {
      await c.query("SET LOCAL statement_timeout = '240s'");
      await aplicaE1(c, "170000");
      await c.query("SET LOCAL app.confirmo_correcao_grade = 'sim'");
      const linhas = (await c.query("SELECT linha FROM public._e1_correcao_lista() WHERE elegivel ORDER BY linha")).rows.map((r) => r.linha as string);
      const hash = (await c.query("SELECT public._e1_correcao_hash($1::jsonb) AS h", [JSON.stringify(linhas)])).rows[0].h as string;
      const r = (await c.query("SELECT public._e1_correcao_rodar($1::jsonb, $2, $3) AS r", [JSON.stringify(linhas), hash, linhas.length])).rows[0].r as { corrigidos: number; pulados: { modelo_id: string; motivo: string }[] };
      await c.query("SELECT set_config('app.confirmo_correcao_grade', '', true)"); // SET LOCAL vaza para o resto da txn do teste: o `confirmacao_ausente` do e1-correcao passaria calado
      // `ja_corrigido` = o card já foi corrigido NESTA txn (2ª chamada: o gancho E1_TRAVA_CORRECAO=1 + um aplicaE1 do teste) — não é pulo de verdade
      const pulos = r.pulados.filter((x) => x.motivo !== "ja_corrigido");
      out.correcao = { corrigidos: r.corrigidos, pulados: pulos.length };
      if (pulos.length) throw new Error(`e1CoerenteParaTrava: a correção T5 pulou ${pulos.length} card(s): ${JSON.stringify(pulos).slice(0, 400)}`);
    } else {
      await semGatilhos(c, () =>
        c.query(
          `UPDATE public.modelo_grades g SET grade_total = CASE WHEN jsonb_typeof(g.grades) = 'object' THEN ${e1SomaSql("g.grades")} ELSE 0 END
            WHERE g.modelo_id IS DISTINCT FROM $1::uuid AND ${E1_INCOERENTE_SQL}`,
          [E1_MARIENE.modelo],
        ),
      );
    }
    const resto = (await c.query(`SELECT g.modelo_id, g.variante_numero FROM public.modelo_grades g WHERE ${E1_INCOERENTE_SQL}`)).rows as { modelo_id: string | null; variante_numero: number }[];
    const fora = resto.filter((x) => x.modelo_id !== E1_MARIENE.modelo);
    if (fora.length) {
      throw new Error(`e1CoerenteParaTrava (${modo}): ${fora.length} linha(s) incoerente(s) FORA da BLUSA MARIENE depois da correção (cards: ${[...new Set(fora.map((x) => x.modelo_id))].join(", ")}) — a trava recusaria (correcao_pendente): NEEDS_CONTEXT, a decisão é do dono (D5)`);
    }
    if (resto.length) {
      // a correção do dono (simulada) — também invisível: só o dado muda
      await semGatilhos(c, () =>
        c.query(`UPDATE public.modelo_grades g SET grades = $2::jsonb, grade_total = $3 WHERE g.modelo_id = $1::uuid AND ${E1_INCOERENTE_SQL}`, [E1_MARIENE.modelo, JSON.stringify(E1_MARIENE.grades), E1_MARIENE.total]),
      );
      out.marieneCorrigida = true;
    }
    return out;
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [prev]);
  }
}

/**
 * A migration está viva NESTA txn? (sentinela existe e o md5 dele é o DEPOIS registrado em `E1_MD5` — da PRÓPRIA migration OU de uma migration POSTERIOR da frente que redefine a
 * mesma assinatura, em cadeia: 130000 usa `_e1_destrinchar`, que a 175000 redefine; sem isto a 175000 "mataria" a 130000 e o `aplicaE1` reaplicaria um arquivo cuja guarda recusa.)
 */
export async function e1Viva(c: Client, mig: string | E1Mig): Promise<boolean> {
  const e = entradaDe(mig);
  if (!e.sentinela) return false;
  const esperado = E1_MD5[e.id]?.[e.sentinela]?.depois;
  if (!esperado) return false;
  const r = await c.query("SELECT to_regprocedure($1) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure($1))) = ANY($2::text[]) AS ok", [e.sentinela, md5E1Sucessor(e.sentinela, esperado)]);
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
 * recusa se outra frente mexeu nas dependências. `ate` padrão = "176000" (o `E1_TXN`: tudo menos a trava; arquivo ausente = no-op); "180000" = com a trava (o `E1_TRAVA_TXN`).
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
      if (m.id === "180000") await e1CoerenteParaTrava(c); // a trava só liga com a grade coerente (a guarda da ida recusa senão)
      await aplicarArquivo(c, m.mig);
    }
  } finally {
    if (mexeu) await zeraTravas(c);
  }
}

/**
 * Gancho `E1_REPLICAR_TXN=1` (db.ts): a E1 padrão (130000…176000; sem a trava) E a 330000 (Debugger O-1: o Replicar não reaproveita vaga com dados) vivas NESTA txn — ensaio da suíte inteira no
 * estado "depois" da 330000, sem tocar a cópia. Separada do `aplicaE1` porque a 330000 vem DEPOIS da 180000 no kit e `aplicaE1(c, "330000")` traria a trava junto. Arquivo ausente/viva = no-op.
 */
export async function aplicaE1Replicar(c: Client): Promise<void> {
  exigeBancoLocal();
  await aplicaE1(c);
  const m = entradaDe("330000");
  if (!existsSync(ROOT + m.mig) || (await e1Viva(c, m))) return;
  try {
    await aplicarArquivo(c, m.mig);
  } finally {
    await zeraTravas(c);
  }
}

/**
 * Gancho `E1_PROPORCAO_TXN=1` (db.ts): a E1 até a TRAVA (130000…180000; a 340000 exige a trava viva) E a 340000 (a guarda da proporção × marca da sobra, CONSTRAINT TRIGGER adiado em `modelos`) vivas NESTA txn — ensaio da
 * suíte inteira no estado "depois" da 340000, sem tocar a cópia. A 330000 NÃO é aplicada (a 340000 não depende dela). Como a txn do teste nunca dá COMMIT, o gatilho adiado só dispara com `SET CONSTRAINTS … IMMEDIATE`
 * (ver tests/integration/e1-proporcao-marca.test.ts). Arquivo ausente/viva = no-op. ⚠️ A ida segura ShareRowExclusive em `modelos` até o fim da txn (teste com 2ª conexão escrevendo em `modelos` leva 55P03 só neste gancho).
 */
export async function aplicaE1Proporcao(c: Client): Promise<void> {
  exigeBancoLocal();
  await aplicaE1(c, "180000");
  const m = entradaDe("340000");
  if (!existsSync(ROOT + m.mig) || (await e1Viva(c, m))) return;
  try {
    await aplicarArquivo(c, m.mig);
  } finally {
    await zeraTravas(c);
  }
}

/**
 * Gancho `E1_DERIVA_TXN=1` (db.ts): a E1 padrão (130000…176000; sem a trava) E a 350000 (Debugger 2ª rodada, C-054: o Salvar do Plan. Tecido deriva o plano de TODO card da coleção e não carimba autor falso) vivas NESTA txn —
 * ensaio da suíte inteira no estado "depois" da 350000, sem tocar a cópia. Só catálogo (2 `CREATE OR REPLACE`), sem trava de tabela. Arquivo ausente/viva = no-op.
 */
export async function aplicaE1Deriva(c: Client): Promise<void> {
  exigeBancoLocal();
  await aplicaE1(c);
  const m = entradaDe("350000");
  if (!existsSync(ROOT + m.mig) || (await e1Viva(c, m))) return;
  try {
    await aplicarArquivo(c, m.mig);
  } finally {
    await zeraTravas(c);
  }
}

/**
 * LIFO (350000 → 130000): aplica o `_down` de cada migration viva cujo arquivo `_down` existe — as funções voltam ao ANTES (as novas somem).
 * Chamar ANTES de aplicar/voltar frentes antigas que pinam o md5 de função que esta frente redefine. Sem nenhuma viva é no-op.
 * `ate` (opcional): só volta as migrations com id MAIOR que ele (`voltaE1SePreciso(c, "130000")` tira a 140000 em diante e deixa a conta única da T1 de pé).
 */
export async function voltaE1SePreciso(c: Client, ate?: string): Promise<void> {
  let mexeu = false;
  let auditoriaVoltou = false;
  try {
    for (const m of [...E1_MIGS].reverse()) {
      if (ate !== undefined && m.id <= ate) break; // `ate`: volta só o que vem DEPOIS dele (ex.: "130000" deixa a conta única de pé)
      if (!existsSync(ROOT + m.down)) continue;
      if (!(await e1Viva(c, m))) continue;
      exigeBancoLocal();
      // Sob `AUDG_TXN` a 640000 (auditoria global) já trocou `salvar_plan_tecido_cards` POR CIMA da E1 e o `_down` da 160000 recusa texto alheio (e1b4_down): LIFO, a auditoria sai ANTES (só uma vez; no-op sem o gancho).
      if (!auditoriaVoltou && process.env.AUDG_TXN) {
        auditoriaVoltou = true;
        const { voltaAudgSePreciso } = await import("./audg-helpers");
        await voltaAudgSePreciso(c);
      }
      mexeu = true;
      // LIFO: a 999720 (Deploy E, grade E2) redefine `importar_produto_linha` POR CIMA da 997500 e o `_down` da 997500 pina o texto de ANTES (obrig9975_down); a cadeia E2 sai antes. No-op sem ela no ar.
      if (m.id === "997500") await desfazE2SePreciso(c);
      // LIFO: o `_down` da 430000 recusa com a chave `_explosao_semente_vazia()` LIGADA (a 450000 por cima, no ar na cópia desde 19/dez); os blocos da LOSS por cima dela saem antes. No-op sem eles vivos.
      if (m.id === "430000") {
        // as 2 `_down` (450000 e 440000) PARAM com dado da cópia (aviamento de CAD cortado com 0 digitado) sem a confirmação de SESSÃO, de propósito; aqui a txn do teste é desfeita no fim (o SET de sessão volta junto)
        await c.query("SET app.confirmo_baixa_voltar_450000 = 'sim'");
        await c.query("SET app.confirmo_baixa_voltar_440000 = 'sim'");
        try {
          await voltaLossgDepoisDe(c, "430000");
        } finally {
          await c.query("RESET app.confirmo_baixa_voltar_450000");
          await c.query("RESET app.confirmo_baixa_voltar_440000");
        }
      }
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
