// @vitest-environment happy-dom
// Render — aba Estoque do OC Tecido com o CQ em 3 níveis (frente "CQ do tecido como estado", Task 2): a RPC `estoque_tecido`
// devolve recebido_cq_{ok,pendente,alerta}_m e a tabela mostra "CQ OK" / "CQ Pendente" / "Com Alerta" DEPOIS de "Recebido"
// (cabeçalho com SortTh + tooltip, célula desktop e linha do card mobile; kg mostra kg + m). Sem JSX (`createElement`).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.fn();
const fromSelect = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: () => ({ select: (...a: unknown[]) => fromSelect(...a) }),
  },
}));
// useFilterState lê/grava preferências no banco: aqui é só estado local.
vi.mock("@/hooks/useFilterState", async () => {
  const { useState } = await import("react");
  return { useFilterState: (_s: string, _k: string, initial: string[]) => useState<string[]>(initial) };
});
vi.mock("@/components/tecido/EnderecoEditor", async (orig) => ({
  ...((await orig()) as object),
  useEnderecosRollup: () => ({ data: undefined }),
}));

// a área de impressão (portal) precisa de AuthProvider/branding da loja; não é o assunto deste teste
vi.mock("@/components/shared/RelatorioPrint", () => ({ RelatorioPrint: () => null }));

import { useEstoqueTecidos, EstoqueTecidosTable } from "@/components/oc-tecido/EstoqueTecidosTab";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const VARIANTES = [
  { id: "v-m1", artigo_id: "a-m", nome_variante: "Azul", codigo_variante: null, cores: { nome: "Azul" }, apelido: null,
    artigos: { id: "a-m", nome: "Malha Teste", unidade_medida: "metro", rendimento: null, empresa_id: "e1", categoria_tecido_id: "c1",
               empresas: { nome_fantasia: "Forn" }, categorias_tecido: { nome: "Malha" } } },
  { id: "v-m2", artigo_id: "a-m", nome_variante: "Verde", codigo_variante: null, cores: { nome: "Verde" }, apelido: null,
    artigos: { id: "a-m", nome: "Malha Teste", unidade_medida: "metro", rendimento: null, empresa_id: "e1", categoria_tecido_id: "c1",
               empresas: { nome_fantasia: "Forn" }, categorias_tecido: { nome: "Malha" } } },
  { id: "v-kg", artigo_id: "a-kg", nome_variante: "Preto", codigo_variante: null, cores: { nome: "Preto" }, apelido: null,
    artigos: { id: "a-kg", nome: "Moletom Kg", unidade_medida: "kg", rendimento: 2, empresa_id: "e1", categoria_tecido_id: "c1",
               empresas: { nome_fantasia: "Forn" }, categorias_tecido: { nome: "Malha" } } },
];

// linhas da RPC (snake): recebido = ok + pendente + alerta
const EST = [
  { variante_tecido_id: "v-m1", artigo_id: "a-m", prev_receb_m: 0, recebido_m: 100, baixa: 0, reservado: 0, fisico: 100, previsto: 100,
    recebido_cq_ok_m: 60, recebido_cq_pendente_m: 30, recebido_cq_alerta_m: 10 },
  { variante_tecido_id: "v-m2", artigo_id: "a-m", prev_receb_m: 0, recebido_m: 50, baixa: 0, reservado: 0, fisico: 50, previsto: 50,
    recebido_cq_ok_m: 0, recebido_cq_pendente_m: 50, recebido_cq_alerta_m: 0 },
  { variante_tecido_id: "v-kg", artigo_id: "a-kg", prev_receb_m: 0, recebido_m: 40, baixa: 0, reservado: 0, fisico: 40, previsto: 40,
    recebido_cq_ok_m: 20, recebido_cq_pendente_m: 0, recebido_cq_alerta_m: 20 },
];

function Probe() {
  const state = useEstoqueTecidos(true);
  return createElement("div", null,
    createElement("pre", { id: "linhas" }, JSON.stringify(state.grouped.flatMap((g: any) => g.rows))),
    createElement(EstoqueTecidosTable, { state }));
}

let roots: Array<{ root: Root; el: HTMLElement }> = [];
let qc: QueryClient;

async function montar() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe))); });
  roots.push({ root, el: container });
  await esperar(() => !!document.querySelector("table"));
  return container;
}

async function esperar(cond: () => boolean, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error("timeout esperando a condição");
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
}

beforeEach(() => {
  rpc.mockReset();
  fromSelect.mockReset();
  fromSelect.mockResolvedValue({ data: VARIANTES, error: null });
  rpc.mockImplementation((nome: string) => Promise.resolve(nome === "estoque_tecido" ? { data: EST, error: null } : { data: [], error: null }));
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  for (const r of roots) { act(() => { r.root.unmount(); }); r.el.remove(); }
  roots = [];
  document.body.innerHTML = "";
});

const cabecalhos = () => Array.from(document.querySelectorAll("table thead th")).map((th) => (th.textContent ?? "").trim());
const linhasDesktop = () => Array.from(document.querySelectorAll("table tbody tr")).filter((tr) => tr.querySelector("td[data-cq]"));
const celula = (tr: Element, nivel: string) => (tr.querySelector(`td[data-cq="${nivel}"]`)?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("EstoqueTecidosTab — CQ em 3 níveis (render)", () => {
  it("mapeia as 3 chaves da RPC para a linha (m e kg) sem mexer nas colunas de antes", async () => {
    await montar();
    const linhas = JSON.parse(document.getElementById("linhas")!.textContent!) as any[];
    const m1 = linhas.find((r) => r.varId === "v-m1");
    expect(m1).toMatchObject({ cqOkM: 60, cqPendenteM: 30, cqAlertaM: 10, recebidoM: 100, fisico: 100, previsto: 100 });
    expect(m1.cqOkM + m1.cqPendenteM + m1.cqAlertaM).toBe(m1.recebidoM);
    const kg = linhas.find((r) => r.varId === "v-kg");
    expect(kg).toMatchObject({ isKg: true, cqOkM: 20, cqAlertaM: 20, cqOkKg: 10, cqAlertaKg: 10, cqPendenteKg: 0 });
  });

  it("cabeçalho: CQ OK, CQ Pendente e Com Alerta aparecem logo DEPOIS de Recebido, antes de Físico Real", async () => {
    await montar();
    const ths = cabecalhos();
    const i = ths.findIndex((t) => t.startsWith("Recebido"));
    expect(i).toBeGreaterThan(-1);
    expect(ths.slice(i, i + 5).map((t) => t.replace(/\s+/g, " "))).toEqual(
      ["Recebido", "CQ OK", "CQ Pendente", "Com Alerta", "Físico Real"]);
    // cada coluna nova é ordenável e tem o ⓘ (tooltip) como as outras
    for (const rot of ["CQ OK", "CQ Pendente", "Com Alerta"]) {
      const th = Array.from(document.querySelectorAll("table thead th")).find((x) => (x.textContent ?? "").trim() === rot)!;
      expect(th.getAttribute("aria-sort")).toBe("none");
      expect(th.querySelector('button[aria-label="O que é esta coluna"]')).toBeTruthy();
    }
  });

  it("células desktop mostram os valores (m; kg com m embaixo) e as colunas casam com o cabeçalho (colSpan do detalhe = 10)", async () => {
    await montar();
    const trs = linhasDesktop();
    expect(trs.length).toBe(3);
    const tr = (nome: string) => trs.find((t) => (t.textContent ?? "").includes(nome))!;
    expect(celula(tr("Azul"), "ok")).toBe("60,00 m");
    expect(celula(tr("Azul"), "pendente")).toBe("30,00 m");
    expect(celula(tr("Azul"), "alerta")).toBe("10,00 m");
    expect(celula(tr("Verde"), "ok")).toBe("0,00 m");
    expect(celula(tr("Verde"), "pendente")).toBe("50,00 m");
    expect(celula(tr("Preto"), "ok")).toBe("10,00 kg20,00 m")  // kg em cima, m embaixo (2 linhas, como o Recebido);
    expect(celula(tr("Preto"), "alerta")).toBe("10,00 kg20,00 m")  // kg em cima, m embaixo (2 linhas, como o Recebido);
    // mesma quantidade de colunas no cabeçalho e na linha (1 checkbox + variante + 8 números + histórico = 11)
    expect(document.querySelector("table thead tr")!.children.length).toBe(11);   // 1ª tabela (1 por tecido)
    expect(tr("Azul").querySelectorAll("td").length).toBe(11);
    expect(document.querySelector("table colgroup")!.children.length).toBe(11);
  });

  it("tons: alerta > 0 em vermelho, OK > 0 em verde, zero e pendente neutros", async () => {
    await montar();
    const trs = linhasDesktop();
    const azul = trs.find((t) => (t.textContent ?? "").includes("Azul"))!;
    const verde = trs.find((t) => (t.textContent ?? "").includes("Verde"))!;
    expect(azul.querySelector('td[data-cq="alerta"]')!.className).toContain("--tone-danger-fg");
    expect(azul.querySelector('td[data-cq="ok"]')!.className).toContain("--tone-success-fg");
    expect(azul.querySelector('td[data-cq="pendente"]')!.className).not.toContain("--tone-");
    expect(verde.querySelector('td[data-cq="ok"]')!.className).not.toContain("--tone-");
  });

  it("mobile: o card da variante traz as 3 linhas de CQ (rótulo + valor)", async () => {
    await montar();
    const cards = Array.from(document.querySelectorAll("div.md\\:hidden div.rounded-lg"));
    const azul = cards.find((c) => (c.textContent ?? "").includes("Azul"))!;
    const linhas = Array.from(azul.querySelectorAll("div[data-cq]")).map((d) => (d.textContent ?? "").replace(/\s+/g, " ").trim());
    expect(linhas).toEqual(["CQ OK60,00 m", "CQ Pendente30,00 m", "Com Alerta10,00 m"]);
    const preto = cards.find((c) => (c.textContent ?? "").includes("Preto"))!;
    expect(Array.from(preto.querySelectorAll("div[data-cq]")).map((d) => (d.textContent ?? "").replace(/\s+/g, " ").trim()))
      .toEqual(["CQ OK10,00 kg", "CQ Pendente0,00 kg", "Com Alerta10,00 kg"]);
    // e o seletor de ordenação do mobile ganhou as 3 opções (Radix Select só lista aberto; basta o gatilho existir)
    expect(document.querySelector("div.md\\:hidden button[role=combobox]")).toBeTruthy();
  });

  it("clicar em 'CQ Pendente' ordena as variantes do tecido pela coluna (asc e depois desc)", async () => {
    await montar();
    const ordem = () => linhasDesktop().filter((t) => /Azul|Verde/.test(t.textContent ?? "")).map((t) => /Azul/.test(t.textContent ?? "") ? "Azul" : "Verde");
    const btn = () => Array.from(document.querySelectorAll("table thead th button"))
      .find((b) => (b.textContent ?? "").trim() === "CQ Pendente") as HTMLButtonElement;
    await act(async () => { btn().click(); });
    expect(ordem()).toEqual(["Azul", "Verde"]);   // asc: 30 < 50
    await act(async () => { btn().click(); });
    expect(ordem()).toEqual(["Verde", "Azul"]);   // desc: 50 > 30
  });

  it("sem as chaves novas (banco antigo) a linha mostra 0 — não quebra", async () => {
    rpc.mockImplementation((nome: string) => Promise.resolve(nome === "estoque_tecido"
      ? { data: EST.map(({ recebido_cq_ok_m, recebido_cq_pendente_m, recebido_cq_alerta_m, ...resto }) => resto), error: null }
      : { data: [], error: null }));
    await montar();
    const tr = linhasDesktop().find((t) => (t.textContent ?? "").includes("Azul"))!;
    expect(celula(tr, "ok")).toBe("0,00 m");
    expect(celula(tr, "pendente")).toBe("0,00 m");
    expect(celula(tr, "alerta")).toBe("0,00 m");
  });
});
