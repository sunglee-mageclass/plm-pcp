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
