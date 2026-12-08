// Casos COMPARTILHADOS do anti-drift "CQ do tecido em 3 niveis" (OK / Pendente / Alerta):
//   tests/unit/cq-tecido-estado.test.ts            -> src/lib/cq-tecido-estado.ts (TS)
//   tests/integration/... (SQL, so na copia local) -> a regra replicada no banco (Task 2)
// Sem import de codigo do app (o teste SQL importa so este arquivo). Toda entrada e serializavel em JSON.
// Mudou a regra? Mude TS, SQL e AQUI.
// Regra por item de OC de tecido (ordem de avaliacao: Alerta -> OK -> Pendente):
//  - item NAO recebido ou CANCELADO -> null (fora dos buckets);
//  - alerta EM ABERTO (cq_alerta_status em 'alertado'/'troca_pendente') -> 'alerta', mesmo com cq_ok=true;
//  - cq_ok = true (sem alerta em aberto) -> 'ok';
//  - o resto -> 'pendente'. Nada e OK sem cq_ok=true explicito: alerta resolvido (estilo_ok/trocado/cancelado)
//    com cq_ok=false continua 'pendente'.

export type ItemCq = {
  cq_ok: boolean;
  cq_alerta_status: string | null;
  recebido: boolean;
  cancelado: boolean;
};

export type CasoCqTecidoEstado = {
  nome: string;
  item: ItemCq;
  esperado: "ok" | "pendente" | "alerta" | null;
};

const rec = (cq_ok: boolean, cq_alerta_status: string | null): ItemCq => ({
  cq_ok,
  cq_alerta_status,
  recebido: true,
  cancelado: false,
});

export const CASOS_CQ_TECIDO_ESTADO: CasoCqTecidoEstado[] = [
  { nome: "recebido + cq_ok, sem alerta -> ok", item: rec(true, null), esperado: "ok" },
  { nome: "recebido + cq_ok, sem_alerta -> ok", item: rec(true, "sem_alerta"), esperado: "ok" },
  { nome: "recebido, alertado -> alerta", item: rec(false, "alertado"), esperado: "alerta" },
  { nome: "recebido, troca_pendente -> alerta", item: rec(false, "troca_pendente"), esperado: "alerta" },
  { nome: "recebido, estilo_ok, cq_ok=false -> pendente (resolvido mas nao re-marcado OK)", item: rec(false, "estilo_ok"), esperado: "pendente" },
  { nome: "recebido, estilo_ok, cq_ok=true -> ok", item: rec(true, "estilo_ok"), esperado: "ok" },
  { nome: "recebido, trocado, cq_ok=false -> pendente", item: rec(false, "trocado"), esperado: "pendente" },
  { nome: "recebido, trocado, cq_ok=true -> ok", item: rec(true, "trocado"), esperado: "ok" },
  { nome: "recebido, cancelado (alerta), cq_ok=false -> pendente", item: rec(false, "cancelado"), esperado: "pendente" },
  { nome: "recebido, sem nada (cq_ok=false) -> pendente", item: rec(false, null), esperado: "pendente" },
  { nome: "recebido, sem_alerta, cq_ok=false -> pendente", item: rec(false, "sem_alerta"), esperado: "pendente" },
  { nome: "recebido, cq_ok=true, alertado -> alerta (alerta em aberto vence o cq_ok)", item: rec(true, "alertado"), esperado: "alerta" },
  { nome: "recebido, cq_ok=true, troca_pendente -> alerta", item: rec(true, "troca_pendente"), esperado: "alerta" },
  { nome: "nao recebido -> null", item: { cq_ok: false, cq_alerta_status: null, recebido: false, cancelado: false }, esperado: null },
  { nome: "nao recebido, mesmo com cq_ok e alerta -> null", item: { cq_ok: true, cq_alerta_status: "alertado", recebido: false, cancelado: false }, esperado: null },
  { nome: "cancelado -> null", item: { cq_ok: false, cq_alerta_status: null, recebido: true, cancelado: true }, esperado: null },
  { nome: "cancelado, mesmo com cq_ok e alerta -> null", item: { cq_ok: true, cq_alerta_status: "troca_pendente", recebido: true, cancelado: true }, esperado: null },
];
