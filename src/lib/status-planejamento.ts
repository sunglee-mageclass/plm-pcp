// Fonte ÚNICA dos 4 status do Planejamento (modelos.status_planejamento) — PURA: sem React nem Supabase.
//
// O valor GRAVADO `planejado` NÃO mudou: só o NOME de exibição ("Em desenvolvimento"). `aprovado` é o valor novo, escolhido à mão, e vale
// ONDE `planejado` vale (libera o Enviar Ordem de Criação; os 2 Dashboards contam o comprado sem Ordem). Espelho no SQL:
//   _exportar_produtos_core (coluna "Status") e _relatorio_dim_sql ('etapa_planejamento') — mesmos rótulos, mesma regra de valor
//   desconhecido (`initcap(replace(…, '_', ' '))`); anti-drift em `tests/integration/status-lacrado-molde.test.ts` (casos 10–12).
// Desenho: docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md.
//
// "LACRADO" como status (dez/2026, spec 2026-12-18-lacrado-fechar-trava-grade-design.md): é só EXIBIÇÃO. A verdade segue sendo o booleano
// `modelos.lacrado` (botão Fechar/Reabrir); `status_planejamento` NÃO ganha 5º valor — por isso reserva, OTB, dashboards, Enviar Ordem e a
// Integração continuam lendo o valor gravado. `statusExibido`/`rotuloStatusExibido` derivam o que a tela, os filtros, o Exportar e o
// Relatório mostram (espelho SQL: os 2 mesmos ramos acima, com o embrulho de `lacrado`). Reprovado vence: o lacre permanece, o rótulo é Reprovado — reprovado em QUALQUER das duas colunas (`status_planejamento` OU `status_desenvolvimento`, a regra de `_modelo_eh_reprovado`).

import { ehReprovadoNoGate } from "@/lib/reprovado";

export type StatusPlanejamento = "em_planejamento" | "planejado" | "aprovado" | "reprovado";

/** Os 4 status, NESTA ordem (a ordem do Select, dos filtros e do Exportar). */
export const STATUS_PLANEJAMENTO: readonly { value: StatusPlanejamento; label: string }[] = [
  { value: "em_planejamento", label: "Em planejamento" },
  { value: "planejado", label: "Em desenvolvimento" },
  { value: "aprovado", label: "Aprovado" },
  { value: "reprovado", label: "Reprovado" },
];

/** O que a TELA mostra: os 4 gravados + "lacrado" (derivado do booleano `modelos.lacrado`; nunca é gravado em `status_planejamento`). */
export type StatusExibido = StatusPlanejamento | "lacrado";

/** Os 5 status EXIBIDOS, NESTA ordem (filtros, Exportar, Relatório). "Lacrado" entra antes de "Reprovado". A lista do Select/BulkEdit segue com 4 (só o botão lacra). */
export const STATUS_EXIBIDO: readonly { value: StatusExibido; label: string }[] = [
  { value: "em_planejamento", label: "Em planejamento" },
  { value: "planejado", label: "Em desenvolvimento" },
  { value: "aprovado", label: "Aprovado" },
  { value: "lacrado", label: "Lacrado" },
  { value: "reprovado", label: "Reprovado" },
];

/** Texto do gate do "Enviar Ordem de Criação" quando o Status não libera. */
export const TEXTO_GATE_ORDEM = 'Defina o Status como "Em desenvolvimento" ou "Aprovado".';

/** Valor efetivo: vazio/NULL/só espaços = `em_planejamento`; senão o valor aparado (como o `coalesce(nullif(btrim(…),''),'em_planejamento')` do SQL). */
export function statusPlanejamentoEfetivo(v: string | null | undefined): string {
  const t = (v ?? "").trim();
  return t === "" ? "em_planejamento" : t;
}

/**
 * Rótulo da tela pelo valor efetivo. Valor desconhecido = cada palavra com inicial maiúscula e `_` → espaço (espelho do
 * `initcap(replace(btrim(x), '_', ' '))` do SQL: "em_revisao" → "Em Revisao").
 */
export function rotuloStatusPlanejamento(v: string | null | undefined): string {
  const ef = statusPlanejamentoEfetivo(v);
  const conhecido = STATUS_PLANEJAMENTO.find((s) => s.value === ef);
  if (conhecido) return conhecido.label;
  return ef
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/[\p{L}\p{N}]+/gu, (w) => w.charAt(0).toUpperCase() + w.slice(1));
}

/** O Status libera o "Enviar Ordem de Criação"? (`planejado` OU `aprovado`; vazio, `em_planejamento` e `reprovado` não.) */
export function statusLiberaOrdem(v: string | null | undefined): boolean {
  const ef = statusPlanejamentoEfetivo(v);
  return ef === "planejado" || ef === "aprovado";
}

/** Status que o Enviar grava no card: `aprovado` FICA `aprovado` (não rebaixa); qualquer outro vira `planejado`. */
export function statusAoEnviarOrdem(v: string | null | undefined): "planejado" | "aprovado" {
  return statusPlanejamentoEfetivo(v) === "aprovado" ? "aprovado" : "planejado";
}

/**
 * Status EXIBIDO: o valor efetivo gravado `reprovado` vence; senão `lacrado === true` (só o booleano `true`) vira "lacrado" — a MENOS que o card esteja reprovado
 * no kanban (`status_desenvolvimento`), caso em que "Reprovado" vence o lacre (a regra de `_modelo_eh_reprovado(sd, sp)` do banco: as DUAS colunas, `lower(btrim())`;
 * `ehReprovadoNoGate`); senão o efetivo. SEM lacre o resultado é só o do status gravado (o `status_desenvolvimento` não muda o que um card aberto mostra).
 * Valor gravado desconhecido passa como está (o rótulo cai no initcap, como no SQL) — por isso o retorno é um cast honesto, não uma união fechada.
 * `statusDesenvolvimento` é OBRIGATÓRIO (pode ser null/undefined): omitir era o furo do M2 — card lacrado e reprovado só no kanban aparecia "Lacrado".
 */
export function statusExibido(
  statusPlanejamento: string | null | undefined,
  lacrado: boolean | null | undefined,
  statusDesenvolvimento: string | null | undefined,
): StatusExibido {
  const ef = statusPlanejamentoEfetivo(statusPlanejamento);
  if (ef === "reprovado") return "reprovado";
  if (lacrado === true) return ehReprovadoNoGate(statusDesenvolvimento, statusPlanejamento) ? "reprovado" : "lacrado";
  return ef as StatusExibido;
}

/** Rótulo do status EXIBIDO: "Lacrado" para card lacrado não reprovado; "Reprovado" quando vence o lacre (inclusive só no kanban); senão o rótulo do status gravado. */
export function rotuloStatusExibido(
  statusPlanejamento: string | null | undefined,
  lacrado: boolean | null | undefined,
  statusDesenvolvimento: string | null | undefined,
): string {
  const ex = statusExibido(statusPlanejamento, lacrado, statusDesenvolvimento);
  if (ex === "lacrado") return "Lacrado";
  if (ex === "reprovado") return "Reprovado";
  return rotuloStatusPlanejamento(statusPlanejamento);
}
