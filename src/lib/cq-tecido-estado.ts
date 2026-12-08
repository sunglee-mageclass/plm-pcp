// CQ do tecido como estado em 3 niveis (OK / Pendente / Alerta) — regra PURA, fonte unica no TS.
// Espelhada no SQL (anti-drift pela fixture tests/fixtures/cq-tecido-estado-casos.ts): mexeu na regra,
// mexe no SQL e na fixture.
//
// Por item de OC de tecido (ordem de avaliacao: Alerta -> OK -> Pendente):
//  - nao recebido ou cancelado -> null (fora dos buckets);
//  - alerta EM ABERTO (`ALERTAS_ABERTOS`) -> 'alerta', mesmo com cq_ok=true;
//  - cq_ok=true (sem alerta em aberto) -> 'ok';
//  - o resto -> 'pendente'. Nada e OK sem cq_ok=true explicito (alerta resolvido com cq_ok=false = pendente).
// Por OC: prioridade alerta > pendente > ok; null se nenhum item entra.

export type EstadoCq = "ok" | "pendente" | "alerta";

/** Status de `cq_alerta_status` que contam como alerta em aberto (espelha PENDENTES de CqTecido.tsx). */
export const ALERTAS_ABERTOS: readonly string[] = ["alertado", "troca_pendente"];

export type ItemCqEntrada = {
  cq_ok: boolean;
  cq_alerta_status: string | null;
  recebido: boolean;
  cancelado: boolean;
};

export function estadoCqItem(it: ItemCqEntrada): EstadoCq | null {
  if (!it.recebido || it.cancelado) return null;
  if (it.cq_alerta_status != null && ALERTAS_ABERTOS.includes(it.cq_alerta_status)) return "alerta";
  if (it.cq_ok) return "ok";
  return "pendente";
}

export function estadoCqOc(itens: ReadonlyArray<ItemCqEntrada>): EstadoCq | null {
  let temPendente = false;
  let temOk = false;
  for (const it of itens) {
    const e = estadoCqItem(it);
    if (e === "alerta") return "alerta";
    if (e === "pendente") temPendente = true;
    else if (e === "ok") temOk = true;
  }
  if (temPendente) return "pendente";
  return temOk ? "ok" : null;
}

/** Rotulo + tom (mesma taxonomia do StatusBadge: success / neutral / danger). */
export function rotuloCq(e: EstadoCq): { label: string; tone: "success" | "neutral" | "danger" } {
  switch (e) {
    case "ok":
      return { label: "CQ OK", tone: "success" };
    case "pendente":
      return { label: "CQ Pendente", tone: "neutral" };
    case "alerta":
      return { label: "Com Alerta", tone: "danger" };
  }
}

/** Selo (rotulo + tom) de CQ de uma OC; null = sem selo (nenhum item entra). */
export type CqBadge = { label: string; tone: "success" | "neutral" | "danger" };

/** Item cru do embed `ocs_tecido_itens` da lista de OCs (so o que a regra precisa). */
type ItemEmbedOc = { cq_ok?: boolean | null; cq_alerta_status?: string | null; cancelado?: boolean | null };

/**
 * Selo de CQ por OC para a coluna "CQ" da lista (aba Recebida). `recebido` por item = a OC esta `status='recebido'`
 * (mesmo criterio do `_estoque_tecido_core`: item de OC recebida, nao cancelado). OC encomendada -> null (sem selo).
 */
export function cqBadgeByOc(
  ocs: ReadonlyArray<{ id: string; status?: string | null; ocs_tecido_itens?: ReadonlyArray<ItemEmbedOc> | null }>,
): Record<string, CqBadge | null> {
  const m: Record<string, CqBadge | null> = {};
  for (const oc of ocs) {
    const recebido = oc.status === "recebido";
    const e = estadoCqOc(
      (oc.ocs_tecido_itens ?? []).map((it) => ({
        cq_ok: !!it.cq_ok,
        cq_alerta_status: it.cq_alerta_status ?? null,
        recebido,
        cancelado: !!it.cancelado,
      })),
    );
    m[oc.id] = e ? rotuloCq(e) : null;
  }
  return m;
}
