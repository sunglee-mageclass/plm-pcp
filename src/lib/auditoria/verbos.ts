// Verbos da Auditoria global (Deploy B): a lista FECHADA do que o banco grava em `audit_log.verbo` e o texto de cada um para a tela.
// O banco decide o verbo (`_audit_verbo`); aqui só há o vocabulário e o texto — nada de regra de negócio (a RPC já devolve o verbo pronto).
// Verbo que o site não conhece (banco mais novo que o site) NUNCA some da lista: sai com o texto neutro "Outra ação".
// Puro: sem React, sem Supabase. Anti-drift TS ⇄ SQL em `tests/unit/auditoria-verbos-areas.test.ts` (fixture `audit-verbo-casos.ts` + a lista da 650000).
import type { StatusTone } from "@/components/shared/StatusBadge";
import { ROTULO_VERBO_BAIXA } from "@/lib/explosao-baixa";

/** Os 32 verbos de `_audit_verbo` (migration 610000), na ordem do desenho. */
export const VERBOS_BANCO = [
  "criou", "editou", "excluiu", "salvou",
  "enviou_explosao", "voltou_desenvolvimento", "enviou_pcp", "reverteu_corte",
  "lancou", "desfez_lancamento",
  "fechou_custo", "reabriu_custo", "fechou_preco_varejo", "reabriu_preco_varejo", "fechou_preco_atacado", "reabriu_preco_atacado", "fechou_lacrado", "reabriu_lacrado",
  "mudou_etapa", "aprovou", "reprovou", "recebeu", "cancelou", "desmarcou_recebimento", "pagou", "desfez_pagamento",
  "confirmou_cq", "desmarcou_cq", "confirmou_direcionamento", "confirmou_otb", "verificou", "baixou_os",
] as const;

/** Os 2 verbos que o registro da baixa de estoque grava (migration 700000). O texto sai de `ROTULO_VERBO_BAIXA` (não se repete a frase). */
export const VERBOS_DA_BAIXA = ["alterou_baixa", "refez_baixa"] as const;

/** Verbo gravado pela própria Auditoria (migration 650000, `auditoria_registrar_exportacao`, §12.1). */
export const VERBOS_DA_AUDITORIA = ["exportou"] as const;

/** Todos os verbos que a tela sabe nomear (35). */
export const VERBOS = [...VERBOS_BANCO, ...VERBOS_DA_BAIXA, ...VERBOS_DA_AUDITORIA] as const;

export type VerboBanco = (typeof VERBOS_BANCO)[number];
export type VerboDaBaixa = (typeof VERBOS_DA_BAIXA)[number];
export type VerboAuditoria = (typeof VERBOS)[number];

/** O texto neutro de um verbo que o site ainda não conhece (nunca esconde a linha). */
export const ROTULO_VERBO_DESCONHECIDO = "Outra ação";

export const ROTULO_VERBO: Record<VerboAuditoria, string> = {
  criou: "Criou", editou: "Editou", excluiu: "Excluiu", salvou: "Salvou",
  enviou_explosao: "Enviou à Explosão", voltou_desenvolvimento: "Voltou ao Desenvolvimento", enviou_pcp: "Enviou para PCP", reverteu_corte: "Reverteu o corte",
  lancou: "Lançou", desfez_lancamento: "Desfez o lançamento",
  fechou_custo: "Fechou o custo", reabriu_custo: "Reabriu o custo", fechou_preco_varejo: "Fechou o preço de varejo", reabriu_preco_varejo: "Reabriu o preço de varejo",
  fechou_preco_atacado: "Fechou o preço de atacado", reabriu_preco_atacado: "Reabriu o preço de atacado", fechou_lacrado: "Fechou o lacrado", reabriu_lacrado: "Reabriu o lacrado",
  mudou_etapa: "Mudou a etapa", aprovou: "Aprovou", reprovou: "Reprovou", recebeu: "Recebeu", cancelou: "Cancelou", desmarcou_recebimento: "Desmarcou o recebimento",
  pagou: "Pagou", desfez_pagamento: "Desfez o pagamento", confirmou_cq: "Confirmou o CQ", desmarcou_cq: "Desmarcou o CQ",
  confirmou_direcionamento: "Confirmou o Direcionamento", confirmou_otb: "Confirmou o OTB", verificou: "Verificou", baixou_os: "Baixou a OS",
  alterou_baixa: ROTULO_VERBO_BAIXA.alterou_baixa, refez_baixa: ROTULO_VERBO_BAIXA.refez_baixa,
  exportou: "Exportou",
};

const CONHECIDOS: ReadonlySet<string> = new Set(VERBOS);

export function ehVerboConhecido(v: unknown): v is VerboAuditoria {
  return typeof v === "string" && CONHECIDOS.has(v);
}

/** Texto do verbo para a tela. Desconhecido, vazio ou nulo = "Outra ação" (a linha continua na lista). */
export function rotuloVerbo(v: string | null | undefined): string {
  return ehVerboConhecido(v) ? ROTULO_VERBO[v] : ROTULO_VERBO_DESCONHECIDO;
}

const TOM_DANGER: ReadonlySet<string> = new Set(["excluiu"]);
const TOM_WARNING: ReadonlySet<string> = new Set([
  "voltou_desenvolvimento", "reverteu_corte", "desfez_lancamento", "reabriu_custo", "reabriu_preco_varejo", "reabriu_preco_atacado", "reabriu_lacrado",
  "reprovou", "cancelou", "desmarcou_recebimento", "desfez_pagamento", "desmarcou_cq", "editou", "alterou_baixa", "refez_baixa",
]);
const TOM_SUCCESS: ReadonlySet<string> = new Set([
  "criou", "enviou_explosao", "enviou_pcp", "lancou", "fechou_custo", "fechou_preco_varejo", "fechou_preco_atacado", "fechou_lacrado",
  "aprovou", "recebeu", "pagou", "confirmou_cq", "confirmou_direcionamento", "confirmou_otb", "verificou", "baixou_os",
]);
const TOM_INFO: ReadonlySet<string> = new Set(["salvou", "mudou_etapa", "exportou"]);

/** Cor do selo do verbo (os 5 tons do `StatusBadge`). Verbo desconhecido = neutro. */
export function tomDoVerbo(v: string | null | undefined): StatusTone {
  if (typeof v !== "string") return "neutral";
  if (TOM_DANGER.has(v)) return "danger";
  if (TOM_WARNING.has(v)) return "warning";
  if (TOM_SUCCESS.has(v)) return "success";
  if (TOM_INFO.has(v)) return "info";
  return "neutral";
}

/**
 * Os verbos que o filtro "Ação" pode mandar à RPC: a lista COMPLETA que a `_auditoria_where` (650000, §12.1) aceita — os 35, com `alterou_baixa`, `refez_baixa` e `exportou`.
 * Deriva de `VERBOS` (uma lista só); o teste anti-drift compara com o `ARRAY[...]` do SQL vigente e falha se o banco mudar.
 */
export const VERBOS_NO_FILTRO: readonly VerboAuditoria[] = VERBOS;

export const OPCOES_VERBO_FILTRO: ReadonlyArray<{ value: VerboAuditoria; label: string }> = VERBOS_NO_FILTRO.map((value) => ({ value, label: ROTULO_VERBO[value] }));
