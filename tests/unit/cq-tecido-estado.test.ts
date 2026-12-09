// CQ do tecido em 3 niveis (OK / Pendente / Alerta) — regra pura TS + anti-drift pela fixture compartilhada com o SQL.
import { describe, it, expect } from "vitest";
import {
  ALERTAS_ABERTOS,
  estadoCqItem,
  estadoCqOc,
  rotuloCq,
} from "@/lib/cq-tecido-estado";
import { CASOS_CQ_TECIDO_ESTADO, type ItemCq } from "../fixtures/cq-tecido-estado-casos";

const ok: ItemCq = { cq_ok: true, cq_alerta_status: null, recebido: true, cancelado: false };
const pendente: ItemCq = { cq_ok: false, cq_alerta_status: null, recebido: true, cancelado: false };
const alerta: ItemCq = { cq_ok: false, cq_alerta_status: "alertado", recebido: true, cancelado: false };
const naoRecebido: ItemCq = { cq_ok: true, cq_alerta_status: null, recebido: false, cancelado: false };
const cancelado: ItemCq = { cq_ok: true, cq_alerta_status: null, recebido: true, cancelado: true };

describe("estadoCqItem", () => {
  it.each(CASOS_CQ_TECIDO_ESTADO)("$nome", (c) => {
    expect(estadoCqItem(c.item)).toBe(c.esperado);
  });

  it("ALERTAS_ABERTOS = alertado + troca_pendente", () => {
    expect([...ALERTAS_ABERTOS]).toEqual(["alertado", "troca_pendente"]);
  });
});

describe("estadoCqOc", () => {
  it("prioriza alerta > pendente > ok", () => {
    expect(estadoCqOc([{ ...ok }, { ...pendente }, { ...alerta }])).toBe("alerta");
    expect(estadoCqOc([{ ...ok }, { ...pendente }])).toBe("pendente");
    expect(estadoCqOc([{ ...ok }, { ...ok }])).toBe("ok");
  });

  it("ignora item nao recebido ou cancelado", () => {
    expect(estadoCqOc([{ ...naoRecebido }])).toBeNull();
    expect(estadoCqOc([{ ...cancelado }, { ...naoRecebido }])).toBeNull();
    expect(estadoCqOc([{ ...ok }, { ...naoRecebido }, { ...cancelado }])).toBe("ok");
  });

  it("OC sem itens = null", () => {
    expect(estadoCqOc([])).toBeNull();
  });
});

describe("rotuloCq", () => {
  it("devolve label + tom coerentes com o StatusBadge", () => {
    expect(rotuloCq("ok")).toEqual({ label: "CQ OK", tone: "success" });
    expect(rotuloCq("pendente")).toEqual({ label: "CQ Pendente", tone: "neutral" });
    expect(rotuloCq("alerta")).toEqual({ label: "Com Alerta", tone: "danger" });
  });
});
