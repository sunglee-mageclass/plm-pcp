/**
 * Frente LOSS do tecido no Plan. Tecido (Deploy A, 17/dez): a migration `20261231370000_loss_tecido_compra` aplicada DENTRO da transação do teste
 * (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local. Usado pelo gancho `LOSS_TXN=1` de `db.ts` — ensaio do estado "depois" na suíte inteira sem tocar a
 * cópia — e por quem precisar do estado "depois"/"antes" num teste. Mesmo molde do `e1-helpers.ts`/`paicor-helpers.ts`. Plano: docs/superpowers/plans/2026-12-17-loss-tecido.md (T3).
 *
 * A migration é UMA só e mexe em 3 funções (helper NOVO `_plan_tecido_metros_variante` + `_plan_tecido_nec_variante_core` + `_plan_tecido_previa_pedido_core`):
 *   • `lossViva(c)`           = as 3 funções estão no md5 DEPOIS (o sentinela é a necessidade; conferir as 3 evita tratar como "viva" uma cópia em meio-estado);
 *   • `aplicaLoss(c)`         = aplica a migration NESTA txn (no-op se viva; a guarda md5 dela recusa texto estranho; `exigeBancoLocal`; devolve as travas da suíte ao sair);
 *   • `voltaLossSePreciso(c)` = aplica o `_down` NESTA txn se alguma das 3 está no DEPOIS (as 3 voltam ao ANTES e o helper cai) — chamar ANTES de aplicar/voltar frentes antigas que pinam o md5 da
 *                               prévia/necessidade (LIFO: `20261117100000_est_reserva_outras_down`, `20261025400000_plan_tecido_reprovado_down` RECUSAM com a 370000 viva) e nos testes que
 *                               precisam do estado "antes" (a cópia de HOJE ainda não a recebeu de forma permanente, mas o gancho `LOSS_TXN=1` — e o deploy — a deixam viva);
 *   • `md5LossSucessor(sig, pinado)` = regra da casa `md5…Sucessor`: um pino ANTIGO do md5 da necessidade/prévia aceita também o DEPOIS desta frente;
 *   • `marcadoresCortadoDo(c, colecao, arvore)` = carimba `metragem_enviada` na árvore do `_plan_tecido_arvore_core` com a MESMA regra da tela (T5, [RF-2]) — fonte única dos testes de paridade.
 */
import type { Client } from "pg";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import type { PtArvore, PtVariante } from "@/lib/plan-tecido/types";

export const LOSS_MIG = "supabase/migrations/20261231370000_loss_tecido_compra.sql";
export const LOSS_DOWN = "supabase/rollback/20261231370000_loss_tecido_compra_down.sql";
/** O sentinela: a necessidade por variante (o md5 DEPOIS dela só a 370000 dá; o `_down` a devolve ao ANTES). */
export const LOSS_SENTINELA = "public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])";

/** md5 ANTES/DEPOIS de cada função da migration (ANTES null = função NOVA). Fonte: o `md5.txt` que o gerador da migration escreve (.superpowers/sdd/2026-12-17-loss-tecido/mig-370000/gen.py, fora do git); o teste "registro" de loss-tecido.test.ts confere estes valores contra o cabeçalho ACCEPTED-MD5 do arquivo — regerou a migration, atualize aqui e rode o teste. */
export const LOSS_MD5: Record<string, { antes: string | null; depois: string }> = {
  "public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)": { antes: null, depois: "05c54db352c3d4551a3bd06f57bfb682" },
  "public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])": { antes: "825a4b1b1cca8e3309f10b272fc8c76d", depois: "0e690be450a59e108ec95f8aacfac862" },
  "public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[])": { antes: "149ccb37cd945baa9665fcb2217ecc51", depois: "8375b916d7d3eaba46449dca2aae33ab" },
};

/** `SET LOCAL` das migrations vale para a txn INTEIRA do teste: devolve ao normal da suíte (como o `zeraTravas` do e1-helpers). */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

const md5De = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;

/** As 3 funções estão no DEPOIS? (a 370000 viva NESTA txn). */
export async function lossViva(c: Client): Promise<boolean> {
  for (const [sig, { depois }] of Object.entries(LOSS_MD5)) if ((await md5De(c, sig)) !== depois) return false;
  return true;
}

/** Alguma das 3 está no DEPOIS? (decide se o `_down` tem o que desfazer). */
async function lossAlgumaViva(c: Client): Promise<boolean> {
  for (const [sig, { depois }] of Object.entries(LOSS_MD5)) if ((await md5De(c, sig)) === depois) return true;
  return false;
}

/** Aplica a migration NESTA txn. No-op se já viva. A guarda md5 do arquivo recusa (P0001 `loss370_fn`) se alguma das 3 funções tiver texto que não é o ANTES nem o DEPOIS. */
export async function aplicaLoss(c: Client): Promise<void> {
  exigeBancoLocal();
  if (await lossViva(c)) return;
  try {
    await aplicarArquivo(c, LOSS_MIG);
  } finally {
    await zeraTravas(c);
  }
}

/** Desfaz a migration NESTA txn se houver o que desfazer (LIFO). No-op com as 3 no ANTES. */
export async function voltaLossSePreciso(c: Client): Promise<void> {
  if (!(await lossAlgumaViva(c))) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, LOSS_DOWN);
  } finally {
    await zeraTravas(c);
  }
}

/**
 * Regra da casa `md5…Sucessor` (como `md5E1Sucessor`/`md5SlmSucessor`): um pino ANTIGO do md5 de uma função que esta frente redefine aceita também o DEPOIS dela.
 * Se o pino for o ANTES de alguma função da `LOSS_MD5`, devolve [pinado, DEPOIS]; outra função ou outro md5 = só o pinado. Aceita a assinatura com ou sem `public.`.
 */
export function md5LossSucessor(sig: string, pinado: string): string[] {
  const chave = sig.startsWith("public.") ? sig : "public." + sig;
  const par = LOSS_MD5[chave];
  return par && par.antes === pinado ? [pinado, par.depois] : [pinado];
}

/** `PtVariante` + o marcador de tela da frente (`metragem_enviada`; o tipo oficial vem da T4 — este é compatível com ele). */
type VarianteComEnviada = PtVariante & { metragem_enviada?: number | null };

/**
 * Carimba `metragem_enviada` na árvore do `_plan_tecido_arvore_core` com a MESMA regra do Sheet (T5, [RF-2] + I1): card (modelo) cujo CAD `enviado_corte` tem ALGUMA
 * `cad_tecido_variantes.metragem_enviada > 0` (com variante) → a enviada é SOMADA POR VARIANTE sobre TODAS as linhas da Explosão do card — como o `group by (artigo, variante)` do ramo (b) do servidor
 * (370000), que NÃO olha o tipo/número do bloco da Explosão — e o total vai para a 1ª ocorrência da cor nos materiais da vaga (as repetidas levam 0: o `necVivoPorVariante` soma as ocorrências); TODA outra
 * variante da vaga recebe 0 (a necessidade do servidor conta 0 para ela); demais vagas (sem card, card não cortado, cortado SEM nenhuma enviada: §9 segue pelo plano) → `null`.
 * Devolve uma árvore NOVA (não muta a de entrada). A cor que só existe na Explosão (RF-1) não está na árvore e continua de fora: a paridade ao vivo só vale nas variantes presentes nos 2 lados.
 */
export async function marcadoresCortadoDo(c: Client, colecaoId: string, arv: PtArvore): Promise<PtArvore> {
  const { rows } = await c.query(
    `SELECT cd.modelo_id AS modelo, ctv.variante_tecido_id AS v, ctv.metragem_enviada::float8 AS env
       FROM cad cd
       JOIN modelos mo ON mo.id = cd.modelo_id AND mo.colecao_id = $1
       JOIN cad_tecidos ct ON ct.cad_id = cd.id
       JOIN cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
      WHERE cd.enviado_corte`,
    [colecaoId],
  );
  const algumaEnviada = new Set<string>();
  const enviada = new Map<string, number>(); // `${modelo}|${variante}` → Σ (qualquer bloco da Explosão)
  for (const r of rows as { modelo: string; v: string | null; env: number | null }[]) {
    if (r.v == null) continue;
    if ((r.env ?? 0) > 0) {
      algumaEnviada.add(r.modelo);
      const k = `${r.modelo}|${r.v}`;
      enviada.set(k, (enviada.get(k) ?? 0) + (r.env ?? 0));
    }
  }
  return {
    ...arv,
    subcolecoes: (arv.subcolecoes ?? []).map((sub) => ({
      ...sub,
      linhas: (sub.linhas ?? []).map((ln) => ({
        ...ln,
        slots: (ln.slots ?? []).map((sl) => {
          const cortadoComEnviada = sl.modelo_id != null && algumaEnviada.has(sl.modelo_id);
          const jaEntregues = new Set<string>(); // por vaga: o total da cor vai para a 1ª ocorrência
          return {
            ...sl,
            materiais: (sl.materiais ?? []).map((mat) => ({
              ...mat,
              variantes: (mat.variantes ?? []).map((v): VarianteComEnviada => {
                if (!cortadoComEnviada) return { ...v, metragem_enviada: null };
                const vid = v.variante_tecido_id;
                if (!vid || jaEntregues.has(vid)) return { ...v, metragem_enviada: 0 };
                jaEntregues.add(vid);
                return { ...v, metragem_enviada: enviada.get(`${sl.modelo_id}|${vid}`) ?? 0 };
              }),
            })),
          };
        }),
      })),
    })),
  };
}
