// @vitest-environment happy-dom
// CQ do PCP no "Histórico do produto" (Deploy F, Tarefa 12, rodada de correção 1): a RPC `historico_modelo` manda só `entidade` ("CQ do PCP"), `acao` ('editar' nas 4 ações) e `dados`;
// o Sheet mostra a frase da ação no selo ("Confirmou CQ do PCP"), o estado em texto, o motivo em texto e as medidas de → para por linha e tamanho — como a Auditoria. Outras entidades ficam IDÊNTICAS.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: vi.fn() } }));
vi.mock("@/hooks/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));
let podeCustos = true;
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "u1" }, canView: (k: string) => podeCustos && ["criacao_planejamento:custos", "dashboard_custos"].includes(k) }),
}));
vi.mock("@/hooks/useKanbanConfig", async () => {
  const { lerKanbanAutoConfig } = await import("@/lib/kanban-auto");
  const cfg = lerKanbanAutoConfig({ status_kanban: [{ key: "em_pilotagem", label: "Em Pilotagem" }, { key: "aprovado", label: "Aprovado" }] });
  return { useKanbanConfig: () => ({ cfg, ligado: false, motorDisponivel: false, carregando: false, isError: false }) };
});

import { HistoricoProdutoSheet } from "@/components/planejamento/HistoricoProdutoSheet";
import type { EventoHistorico } from "@/hooks/useHistoricoModelo";
import { TEXTO_VALOR_OCULTO } from "@/lib/audit-legivel";
import { FILTROS_HISTORICO_VAZIOS, filtrarHistorico, secoesDe } from "@/lib/historico-filtros";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let roots: Array<{ root: Root; el: HTMLElement }> = [];
let qc: QueryClient;

function montar(el: ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, el)); });
  roots.push({ root, el: container });
  return container;
}
async function esperar(cond: () => boolean, ms = 2000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error("timeout esperando a condição");
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
}
const corpo = () => document.body.textContent ?? "";
const itens = () => Array.from(document.body.querySelectorAll('[data-testid="historico-item"]'));
const contar = (texto: string, trecho: string) => texto.split(trecho).length - 1;

beforeEach(() => {
  podeCustos = true;
  rpc.mockReset();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  for (const r of roots) { act(() => { r.root.unmount(); }); r.el.remove(); }
  roots = [];
  document.body.innerHTML = "";
});

const BUSTO = (cm: number) => ({ chave: "busto", rotulo: "BUSTO", manual: false, medidas: [{ tam: "38|P", cm }] });

// Formato REAL que o banco grava (`_audit_acao` das migrations 999900/999920) e que `historico_modelo` devolve: entidade 'CQ do PCP', acao 'editar' nas 4 ações.
const cq = (quando: string, dados: EventoHistorico["dados"]): EventoHistorico => ({ tipo: "audit", entidade: "CQ do PCP", acao: "editar", quem: "cq editor", quando, dados });
const CONFIRMOU = cq("2026-12-29T01:23:00Z", { status: { de: "pendente", para: "confirmado" }, linhas: { de: [BUSTO(92)], para: [BUSTO(92.5)] } } as any);
const EXPEDICAO = cq("2026-12-29T01:22:00Z", { status: { de: "confirmado", para: "pendente" }, motivo: { de: null, para: "expedicao_desfeita" } } as any);
const REABRIU = cq("2026-12-29T01:21:00Z", { status: { de: "confirmado", para: "pendente" } } as any);
const SALVOU = cq("2026-12-29T01:20:00Z", { linhas: { de: null, para: [BUSTO(92)] } } as any);
// controle: OUTRAS entidades com `status` e `linhas` no `dados` não mudam nada
const PARCELA: EventoHistorico = { tipo: "audit", entidade: "Parcela", acao: "editar", quem: "Ana", quando: "2026-12-29T01:19:00Z", dados: { status: { de: "pendente", para: "confirmado" }, motivo: { de: null, para: "expedicao_desfeita" } } as any };
const TECIDOS: EventoHistorico = { tipo: "audit", entidade: "Tecidos", acao: "editar", quem: "Ana", quando: "2026-12-29T01:18:00Z", dados: { linhas: { de: [BUSTO(92)], para: [BUSTO(92.5)] } } as any };

async function abrir(eventos: EventoHistorico[]) {
  rpc.mockImplementation(async (fn: string) => {
    if (fn === "historico_modelo") return { data: eventos, error: null };
    if (fn === "audit_resolver_referencias") return { data: {}, error: null };
    return { data: null, error: { message: `rpc inesperada ${fn}` } };
  });
  montar(createElement(HistoricoProdutoSheet, { modeloId: "m1", open: true, onOpenChange: vi.fn() }));
  await esperar(() => !corpo().includes("Carregando histórico"));
}
async function expandirTodos() {
  const gatilhos = Array.from(document.body.querySelectorAll('[data-testid="historico-item"] button'));
  for (const g of gatilhos) await act(async () => { (g as HTMLElement).click(); });
}
describe("historico_cq_pcp_selo: a frase da ação no selo e a seção", () => {
  it("as 4 ações do CQ mostram a própria frase (nunca 'Editou') e a seção 'CQ do PCP' sem repetir a frase", async () => {
    await abrir([CONFIRMOU, EXPEDICAO, REABRIU, SALVOU]);
    const ls = itens().map((li) => li.textContent ?? "");
    expect(ls).toHaveLength(4);
    expect(ls[0]).toContain("Confirmou CQ do PCP");
    expect(ls[1]).toContain("Reabriu CQ do PCP (Expedição desfeita)");
    expect(ls[2]).toContain("Reabriu CQ do PCP");
    expect(ls[2]).not.toContain("Expedição");
    expect(ls[3]).toContain("Salvou CQ do PCP");
    for (const l of ls) {
      expect(l, l).not.toContain("Editou");
      expect(contar(l, "CQ do PCP"), l).toBe(1); // a frase já diz "CQ do PCP": a seção não repete
      expect(l).toContain("cq editor");
    }
    expect(corpo()).not.toContain("Expedicao"); // o banco escreve sem acento; a tela com
  });

  it("a seção 'CQ do PCP' é a que o filtro 'Seção' oferece (a entidade segue sendo a seção, também no filtro por seção)", async () => {
    expect(secoesDe([CONFIRMOU, EXPEDICAO, TECIDOS])).toEqual(["CQ do PCP", "Tecidos"]);
    expect(filtrarHistorico([CONFIRMOU, TECIDOS], { ...FILTROS_HISTORICO_VAZIOS, secoes: ["CQ do PCP"] }, "America/Sao_Paulo")).toEqual([CONFIRMOU]);
  });

  it("controle: outras entidades seguem IDÊNTICAS — selo 'Editou', seção pelo nome, `status` e `motivo` crus", async () => {
    await abrir([PARCELA, TECIDOS]);
    const ls = itens().map((li) => li.textContent ?? "");
    expect(ls[0]).toContain("Editou");
    expect(ls[0]).toContain("Parcela");
    expect(ls[1]).toContain("Editou");
    expect(ls[1]).toContain("Tecidos");
    await expandirTodos();
    const p = itens()[0].textContent ?? "";
    expect(p).toContain("pendente"); // valor cru, como sempre (o texto do CQ só vale para a entidade do CQ)
    expect(p).toContain("expedicao_desfeita");
    expect(p).not.toContain("Expedição desfeita");
    expect(itens()[1].textContent ?? "").toContain("1 item(s)"); // `linhas` de OUTRA entidade segue como era
  });
});

describe("historico_cq_pcp_campos: o que cada ação mostra ao expandir", () => {
  it("Confirmou: 'Status: Pendente → Confirmado' e 'BUSTO 38/P: 92 → 92,5 cm' (2 alterações), sem 'N item(s)'", async () => {
    await abrir([CONFIRMOU]);
    expect(itens()[0].textContent).toContain("2 alterações");
    await expandirTodos();
    const t = itens()[0].textContent ?? "";
    expect(t).toContain("Status:");
    expect(t).toContain("Pendente");
    expect(t).toContain("Confirmado");
    expect(t).toContain("BUSTO 38/P:");
    expect(t).toContain("92,5 cm");
    expect(t).not.toContain("item(s)");
    expect(t).not.toMatch(/pendente|confirmado\b/); // nada cru em minúscula
    expect(itens()[0].querySelector(".line-through")?.textContent).toBe("Pendente");
  });

  it("Reabriu por Expedição desfeita: 'Status: Confirmado → Pendente' e 'Motivo: — → Expedição desfeita'", async () => {
    await abrir([EXPEDICAO]);
    expect(itens()[0].textContent).toContain("2 alterações");
    await expandirTodos();
    const t = itens()[0].textContent ?? "";
    expect(t).toContain("Motivo:");
    expect(t).toContain("Expedição desfeita");
    expect(t).not.toContain("expedicao_desfeita");
  });

  it("Salvou (1º rascunho): só as medidas ('BUSTO 38/P: — → 92 cm'), 1 alteração, sem linha de status", async () => {
    await abrir([SALVOU]);
    expect(itens()[0].textContent).toContain("1 alteração");
    await expandirTodos();
    const t = itens()[0].textContent ?? "";
    expect(t).toContain("BUSTO 38/P:");
    expect(t).toContain("92 cm");
    expect(t).not.toContain("Status");
  });

  it("os ids da ficha do excluído e o `modelo_id` não aparecem", async () => {
    const ficha = cq("2026-12-29T01:30:00Z", { status: { de: "confirmado", para: null }, modelo_id: { de: "11111111-2222-3333-4444-555555555555", para: null }, confirmado_por: { de: "22222222-2222-3333-4444-555555555555", para: null }, confirmado_por_nome: { de: "Bia", para: null } } as any);
    await abrir([ficha]);
    await expandirTodos();
    const t = itens()[0].textContent ?? "";
    expect(t).not.toContain("11111111");
    expect(t).not.toContain("22222222");
    expect(t).toContain("Confirmado por:");
  });
});

describe("historico_cq_pcp_mascara: a máscara de custo segue como era", () => {
  it("quem NÃO vê custos lê as medidas do CQ (`linhas` está na lista permitida) e a frase da ação", async () => {
    podeCustos = false;
    await abrir([CONFIRMOU]);
    expect(itens()[0].textContent).toContain("Confirmou CQ do PCP");
    await expandirTodos();
    const t = itens()[0].textContent ?? "";
    expect(t).toContain("BUSTO 38/P:");
    expect(t).toContain("92,5 cm");
    expect(t).not.toContain(TEXTO_VALOR_OCULTO);
  });

  it("valor que o banco escondeu (marca `oculto`) continua escondido: o aviso, nunca '—' nem a medida", async () => {
    podeCustos = false;
    const escondido = cq("2026-12-29T01:40:00Z", { linhas: { de: null, para: null, oculto: true } } as any);
    await abrir([escondido]);
    await expandirTodos();
    const t = itens()[0].textContent ?? "";
    expect(t).toContain("Linhas:");
    expect(t).toContain(TEXTO_VALOR_OCULTO);
    expect(t).not.toContain("BUSTO");
  });

  it("evento do CQ sem nada a inferir (dados fora do desenho) cai no rótulo de sempre e não some", async () => {
    await abrir([cq("2026-12-29T01:50:00Z", { rev: { de: 1, para: 2 } } as any)]);
    expect(itens()).toHaveLength(1);
    expect(itens()[0].textContent).toContain("Editou");
    expect(itens()[0].textContent).toContain("CQ do PCP");
  });
});
