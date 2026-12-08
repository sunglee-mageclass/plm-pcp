// @vitest-environment happy-dom
// Coluna "CQ" na lista da OC Tecido (frente "CQ do tecido como estado", Task 3):
//  (1) `cqBadgeByOc` deriva o estado por OC a partir dos itens (prioridade Alerta > Pendente > OK; null = sem selo);
//  (2) OcTecidoList mostra a coluna "CQ" SÓ na aba Recebida (desktop + linha do card mobile), ordenável, e mantém o alertaBadge.
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: () => Promise.resolve({ data: {}, error: null }) } }));
vi.mock("@/components/shared/AtrasadasBadge", () => ({ AtrasadasBadge: () => null }));
vi.mock("@/components/shared/oc-prazo-badge", () => ({ OcPrazoBadge: () => null }));
vi.mock("@/components/shared/OcImprimirLinhaButton", () => ({ OcImprimirLinhaButton: () => null }));

import { cqBadgeByOc } from "@/lib/cq-tecido-estado";
import { OcTecidoList } from "@/components/oc-tecido/OcTecidoList";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const it_ = (cq_ok: boolean, cq_alerta_status = "sem_alerta", cancelado = false) => ({ cq_ok, cq_alerta_status, cancelado });
const oc = (id: string, status: string, itens: any[]) => ({ id, status, numero_pedido: `PED-${id}`, ocs_tecido_itens: itens });

describe("cqBadgeByOc — deriva o estado de CQ por OC", () => {
  const ocs = [
    oc("alerta", "recebido", [it_(true), it_(false), it_(true, "alertado")]),
    oc("troca", "recebido", [it_(true, "troca_pendente")]),
    oc("ok", "recebido", [it_(true), it_(true, "estilo_ok")]),
    oc("pend", "recebido", [it_(true), it_(false)]),
    oc("resolvido-sem-ok", "recebido", [it_(false, "estilo_ok")]),
    oc("so-cancelado", "recebido", [it_(false, "sem_alerta", true)]),
    oc("cancelado-ignorado", "recebido", [it_(true), it_(false, "alertado", true)]),
    oc("sem-itens", "recebido", []),
    oc("encomendada", "encomendado", [it_(true), it_(false, "alertado")]),
  ];
  const m = cqBadgeByOc(ocs as any);

  it("alerta em aberto (alertado/troca_pendente) vence tudo -> 'Com Alerta' (danger)", () => {
    expect(m.alerta).toEqual({ label: "Com Alerta", tone: "danger" });
    expect(m.troca).toEqual({ label: "Com Alerta", tone: "danger" });
  });
  it("todos cq_ok (inclusive alerta resolvido com cq_ok) -> 'CQ OK' (success)", () => {
    expect(m.ok).toEqual({ label: "CQ OK", tone: "success" });
  });
  it("recebido sem cq_ok (mesmo com alerta resolvido) -> 'CQ Pendente' (neutral)", () => {
    expect(m.pend).toEqual({ label: "CQ Pendente", tone: "neutral" });
    expect(m["resolvido-sem-ok"]).toEqual({ label: "CQ Pendente", tone: "neutral" });
  });
  it("item cancelado não entra; OC sem item que entre -> sem selo (null)", () => {
    expect(m["cancelado-ignorado"]).toEqual({ label: "CQ OK", tone: "success" });
    expect(m["so-cancelado"]).toBeNull();
    expect(m["sem-itens"]).toBeNull();
  });
  it("OC encomendada (itens não recebidos) -> sem selo (null)", () => {
    expect(m.encomendada).toBeNull();
  });
  it("tolera embed ausente (aba sem o select de itens)", () => {
    expect(cqBadgeByOc([{ id: "x", status: "recebido" }] as any).x).toBeNull();
  });
});

// ---- render ----
const OCS = [
  oc("a", "recebido", [it_(true)]),
  oc("b", "recebido", [it_(false)]),
  oc("c", "recebido", [it_(true, "alertado")]),
];
const BADGES = cqBadgeByOc(OCS as any);
const ALERTA = { c: { label: "Estilo em alerta", tone: "danger" as const } };

let roots: Array<{ root: Root; el: HTMLElement }> = [];
async function montar(tab: "recebido" | "encomendado", ocs: any[], extra: Record<string, unknown> = {}) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  const qc = new QueryClient();
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc },
      createElement(OcTecidoList, {
        tab, setTab: () => {}, ocs, empresaMap: {}, onRowClick: () => {},
        estoque: {} as any, cqBadgeByOc: BADGES, alertaBadgeByOc: ALERTA, ...extra,
      } as any)));
  });
  roots.push({ root, el });
  return el;
}
afterEach(() => {
  for (const r of roots) { act(() => { r.root.unmount(); }); r.el.remove(); }
  roots = [];
  document.body.innerHTML = "";
});
const ths = () => Array.from(document.querySelectorAll("table thead th")).map((t) => (t.textContent ?? "").replace(/\s+/g, " ").trim());
const cqCells = () => Array.from(document.querySelectorAll("table tbody td[data-cq-oc]")).map((t) => (t.textContent ?? "").trim());

describe("OcTecidoList — coluna CQ", () => {
  it("aba Recebida: cabeçalho 'CQ' ordenável + célula com o selo por OC; alertaBadge segue ao lado do nº do pedido", async () => {
    await montar("recebido", OCS);
    const cab = ths();
    expect(cab).toContain("CQ");
    expect(cab.indexOf("CQ")).toBeGreaterThan(cab.indexOf("Qtd Recebida"));
    const th = Array.from(document.querySelectorAll("table thead th")).find((t) => (t.textContent ?? "").trim() === "CQ")!;
    expect(th.getAttribute("aria-sort")).toBe("none");
    expect(cqCells()).toEqual(["CQ OK", "CQ Pendente", "Com Alerta"]);
    // o alertaBadge continua onde estava (junto do nº do pedido), independente da coluna nova
    const linhaC = Array.from(document.querySelectorAll("table tbody tr")).find((tr) => (tr.textContent ?? "").includes("PED-c"))!;
    expect(linhaC.textContent).toContain("Estilo em alerta");
  });

  it("ordenar pela coluna CQ (clique) vai de OK -> Pendente -> Com Alerta", async () => {
    await montar("recebido", [OCS[2], OCS[0], OCS[1]]);
    const th = Array.from(document.querySelectorAll("table thead th")).find((t) => (t.textContent ?? "").trim() === "CQ")!;
    await act(async () => { (th.querySelector("button") as HTMLButtonElement).click(); });
    expect(cqCells()).toEqual(["CQ OK", "CQ Pendente", "Com Alerta"]);
  });

  it("OC sem selo (null) -> célula vazia (traço), sem quebrar", async () => {
    await montar("recebido", [oc("z", "recebido", [])], { cqBadgeByOc: cqBadgeByOc([oc("z", "recebido", [])] as any) });
    expect(cqCells()).toEqual(["—"]);
  });

  it("aba Encomendada: NÃO há coluna CQ", async () => {
    await montar("encomendado", [oc("e", "encomendado", [it_(false)])]);
    expect(ths()).not.toContain("CQ");
    expect(document.querySelector("td[data-cq-oc]")).toBeNull();
  });

  it("mobile (card): o selo de CQ aparece na linha da OC recebida", async () => {
    await montar("recebido", OCS);
    const cards = Array.from(document.querySelectorAll("div.md\\:hidden [data-cq-card]")).map((t) => (t.textContent ?? "").trim());
    expect(cards).toEqual(["CQ OK", "CQ Pendente", "Com Alerta"]);
  });
});
