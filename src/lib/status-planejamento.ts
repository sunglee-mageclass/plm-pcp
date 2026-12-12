// Fonte ÚNICA dos 4 status do Planejamento (modelos.status_planejamento) — PURA: sem React nem Supabase.
//
// O valor GRAVADO `planejado` NÃO mudou: só o NOME de exibição ("Em desenvolvimento"). `aprovado` é o valor novo, escolhido à mão, e vale
// ONDE `planejado` vale (libera o Enviar Ordem de Criação; os 2 Dashboards contam o comprado sem Ordem). Espelho no SQL:
//   _exportar_produtos_core (coluna "Status") e _relatorio_dim_sql ('etapa_planejamento') — mesmos rótulos, mesma regra de valor
//   desconhecido (`initcap(replace(…, '_', ' '))`); anti-drift em `tests/integration/status-lacrado-molde.test.ts` (casos 10–12).
// Desenho: docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md.

export type StatusPlanejamento = "em_planejamento" | "planejado" | "aprovado" | "reprovado";

/** Os 4 status, NESTA ordem (a ordem do Select, dos filtros e do Exportar). */
export const STATUS_PLANEJAMENTO: readonly { value: StatusPlanejamento; label: string }[] = [
  { value: "em_planejamento", label: "Em planejamento" },
  { value: "planejado", label: "Em desenvolvimento" },
  { value: "aprovado", label: "Aprovado" },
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
