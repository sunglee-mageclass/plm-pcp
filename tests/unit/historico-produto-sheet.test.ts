// @vitest-environment happy-dom
// Render/unit — "Histórico" do produto (F5-3 Task 6): `HistoricoProdutoSheet` + hook `useHistoricoModelo`
// (queryKey ["historico-modelo", modeloId]) + helpers puros (fuso, quem, campos visíveis).
// Sem JSX (o vitest do repo só pega `*.test.ts`): `createElement`, como `extrato-estoque-sheet.test.ts`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: vi.fn() } }));
vi.mock("@/hooks/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));
// Quem vê custos (D4 da Auditoria): `podeCustos` liga as 5 chaves que o banco confere em `_pode_ver_custos()`. O padrão é "vê" (como era antes).
let podeCustos = true;
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "u1" }, canView: (k: string) => podeCustos && ["criacao_planejamento:custos", "dashboard_custos"].includes(k) }),
}));
// O Sheet lê o board da loja (rótulo da coluna). O hook de verdade chama `supabase.from(...)`, que aqui é um `vi.fn()` vazio:
// mocka-se o hook INTEIRO, com um board EXPLÍCITO (uma coluna com rótulo igual ao padrão, outra com rótulo PRÓPRIO da loja).
vi.mock("@/hooks/useKanbanConfig", async () => {
  const { lerKanbanAutoConfig } = await import("@/lib/kanban-auto");
  const cfg = lerKanbanAutoConfig({
    status_kanban: [
      { key: "em_pilotagem", label: "Em Pilotagem" },
      { key: "prova_roupa_1", label: "Prova de Roupa (Loja)" },
      { key: "aprovado", label: "Aprovado" },
    ],
  });
  return { useKanbanConfig: () => ({ cfg, ligado: false, motorDisponivel: false, carregando: false, isError: false }) };
});

import {
  HistoricoProdutoSheet, fmtQuandoHistorico, quemDoEvento, camposVisiveis, rotuloEtapa,
} from "@/components/planejamento/HistoricoProdutoSheet";
import { boardDaLoja, lerKanbanAutoConfig } from "@/lib/kanban-auto";
import type { EventoHistorico } from "@/hooks/useHistoricoModelo";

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

/** O Sheet (Radix) renderiza em portal no body. */
const corpo = () => document.body.textContent ?? "";
const itens = () => Array.from(document.body.querySelectorAll('[data-testid="historico-item"]'));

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

const UUID_COR = "11111111-2222-3333-4444-555555555555";

// Já na ordem DESC que a RPC devolve.
const EVENTOS: EventoHistorico[] = [
  { tipo: "etapa", entidade: "Etapa", acao: "mover", quem: null, quando: "2026-03-13T15:00:00Z", dados: { status: "em_pilotagem", origem: "auto" } },
  {
    tipo: "audit", entidade: "Tecidos", acao: "editar", quem: "Ana Souza", quando: "2026-03-12T15:00:00Z",
    dados: { "Tecido 1 · consumo": { de: 1.5, para: 2 }, rev: { de: 3, para: 4 }, updated_at: { de: "a", para: "b" } },
  },
  {
    tipo: "audit", entidade: "Modelo", acao: "editar", quem: "Bia", quando: "2026-03-10T15:00:00Z",
    dados: { cor_id: { de: null, para: UUID_COR } },
  },
];

function rpcPadrao(eventos: EventoHistorico[]) {
  rpc.mockImplementation(async (fn: string) => {
    if (fn === "historico_modelo") return { data: eventos, error: null };
    if (fn === "audit_resolver_referencias") return { data: { [UUID_COR]: "Azul Petróleo" }, error: null };
    return { data: null, error: { message: `rpc inesperada ${fn}` } };
  });
}

async function abrir(eventos: EventoHistorico[] = EVENTOS) {
  rpcPadrao(eventos);
  const onOpenChange = vi.fn();
  montar(createElement(HistoricoProdutoSheet, { modeloId: "m1", open: true, onOpenChange }));
  await esperar(() => !corpo().includes("Carregando histórico"));
  return onOpenChange;
}

describe("helpers puros", () => {
  it("fmtQuandoHistorico: dd/mm/aaaa hh:mm no fuso da loja (15:00Z em São Paulo = 12:00)", () => {
    expect(fmtQuandoHistorico("2026-03-12T15:00:00Z", "America/Sao_Paulo")).toBe("12/03/2026 12:00");
    expect(fmtQuandoHistorico("2026-03-12T15:00:00Z", "UTC")).toBe("12/03/2026 15:00");
    expect(fmtQuandoHistorico("lixo", "UTC")).toBe("");
  });

  it("quemDoEvento: nome; etapa sem usuário mostra a origem; senão 'Sistema'", () => {
    expect(quemDoEvento(EVENTOS[1])).toBe("Ana Souza");
    expect(quemDoEvento(EVENTOS[0])).toBe("Sistema (automático)");
    expect(quemDoEvento({ ...EVENTOS[0], dados: { status: "x", origem: "manual" } })).toBe("Manual"); // sem `quem` (2 movimentos de 16/jun): o texto de hoje FICA
    expect(quemDoEvento({ ...EVENTOS[0], dados: { status: "x", origem: "nova" } })).toBe("Sistema");
    expect(quemDoEvento({ ...EVENTOS[1], quem: null })).toBe("Sistema");
  });

  it("quemDoEvento (T12): etapa COM `quem` — manual = o nome (não mais 'Manual'); outra origem = 'Automático — disparado por X'", () => {
    const etapa = (quem: string | null, origem: string): EventoHistorico => ({ ...EVENTOS[0], quem, dados: { status: "em_pilotagem", origem } });
    expect(quemDoEvento(etapa("Ianni", "manual"))).toBe("Ianni");
    expect(quemDoEvento(etapa("Ianni", "auto"))).toBe("Automático — disparado por Ianni");
    expect(quemDoEvento(etapa(null, "manual"))).toBe("Manual");
  });

  it("rotuloEtapa: a chave da coluna vira o rótulo que a loja vê no board; chave que SAIU do board mostra o texto gravado (nunca a 1ª coluna)", () => {
    const board = boardDaLoja(lerKanbanAutoConfig({ status_kanban: [{ key: "em_pilotagem", label: "Em Pilotagem" }, { key: "prova_roupa_1", label: "Prova de Roupa (Loja)" }] }));
    expect(rotuloEtapa("em_pilotagem", board)).toBe("Em Pilotagem");
    expect(rotuloEtapa("prova_roupa_1", board)).toBe("Prova de Roupa (Loja)"); // rótulo PRÓPRIO da loja (o padrão seria "Prova de Roupa I")
    expect(rotuloEtapa("coluna_extinta", board)).toBe("coluna_extinta"); // labelColunaKanban devolveria "Em Pilotagem" (a 1ª coluna): histórico mentiroso
    expect(rotuloEtapa("  em_pilotagem ", board)).toBe("Em Pilotagem");
    expect(rotuloEtapa(null, board)).toBe("");
    expect(rotuloEtapa("", board)).toBe("");
  });

  it("camposVisiveis: tira o ruído técnico (rev, *_at); etapa não tem diff", () => {
    expect(camposVisiveis(EVENTOS[1]).map(([k]) => k)).toEqual(["Tecido 1 · consumo"]);
    expect(camposVisiveis(EVENTOS[0])).toEqual([]);
    expect(camposVisiveis({ ...EVENTOS[1], dados: null })).toEqual([]);
  });
});

describe("HistoricoProdutoSheet", () => {
  it("chama a RPC com o modelo, queryKey certa, e lista os eventos NA ORDEM da RPC", async () => {
    await abrir();
    expect(rpc).toHaveBeenCalledWith("historico_modelo", { _modelo_id: "m1" });
    expect(qc.getQueryData(["historico-modelo", "m1"])).toBeTruthy();
    const c = corpo();
    expect(c).toContain("Histórico do produto");
    const ls = itens().map((li) => li.textContent ?? "");
    expect(ls).toHaveLength(3);
    expect(ls[0]).toContain("Etapa");
    expect(ls[1]).toContain("Tecidos");
    expect(ls[2]).toContain("Modelo");
  });

  it("etapa: badge Moveu, '→ rótulo da coluna', origem no lugar de quem (sem usuário), data no fuso da loja", async () => {
    await abrir();
    const li = itens()[0].textContent ?? "";
    expect(li).toContain("Moveu");
    expect(li).toContain("→ Em Pilotagem"); // o RÓTULO da coluna no board da loja…
    expect(li).not.toContain("em_pilotagem"); // …e não a chave crua
    expect(li).toContain("Sistema (automático)");
    expect(li).toContain("13/03/2026 12:00");
  });

  it("auditoria: badge da ação, quem e data; só o campo útil conta como alteração", async () => {
    await abrir();
    const li = itens()[1].textContent ?? "";
    expect(li).toContain("Editou");
    expect(li).toContain("Ana Souza");
    expect(li).toContain("12/03/2026 12:00");
    expect(li).toContain("1 alteração");
  });

  it("expandir mostra o de→para (sem os campos ocultos) e resolve UUID→nome", async () => {
    await abrir();
    expect(corpo()).not.toContain("Tecido 1 · consumo"); // fechado
    const gatilhos = Array.from(document.body.querySelectorAll('[data-testid="historico-item"] button'));
    await act(async () => { (gatilhos[0] as HTMLElement).click(); }); // Tecidos
    const li1 = itens()[1].textContent ?? "";
    expect(li1).toContain("Tecido 1 · consumo:");
    expect(li1).toContain("1.5");
    expect(li1).toContain("2");
    expect(li1).not.toContain("Rev");
    expect(itens()[1].querySelector(".line-through")?.textContent).toBe("1.5");

    await act(async () => { (gatilhos[1] as HTMLElement).click(); }); // Modelo (cor)
    await esperar(() => (itens()[2].textContent ?? "").includes("Azul Petróleo"));
    const li2 = itens()[2].textContent ?? "";
    expect(li2).toContain("Cor:");
    expect(li2).toContain("—"); // de: null
    expect(li2).not.toContain(UUID_COR);
    expect(rpc).toHaveBeenCalledWith("audit_resolver_referencias", { _pares: [{ campo: "cor_id", id: UUID_COR }] });
  });

  it("vazio = 'Sem histórico ainda'", async () => {
    await abrir([]);
    expect(corpo()).toContain("Sem histórico ainda");
    expect(corpo()).not.toContain("Tentar de novo");
  });

  it("erro = 'Não foi possível carregar o histórico' + Tentar de novo (relê; nunca vira 'sem histórico')", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom", code: "XX000" } });
    montar(createElement(HistoricoProdutoSheet, { modeloId: "m1", open: true, onOpenChange: vi.fn() }));
    await esperar(() => corpo().includes("Não foi possível carregar o histórico"));
    expect(corpo()).not.toContain("Sem histórico ainda");
    const botao = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "Tentar de novo") as HTMLElement;
    expect(botao).toBeTruthy();

    rpcPadrao(EVENTOS);
    await act(async () => { botao.click(); });
    await esperar(() => itens().length === 3);
    expect(corpo()).not.toContain("Não foi possível carregar o histórico");
  });
});

// ───────────────────────── T12: quem moveu, filtros e "Ocultar recálculos automáticos" ─────────────────────────

const TEXTO_RECALCULO = "Ocultar recálculos automáticos (custo)";

// Na ordem DESC da RPC. 4 eventos: 1 movimento (com `quem`), 1 SÓ de custo (recálculo), 1 de Tecidos, 1 de Modelo com nome + custo.
const EV_FILTRO: EventoHistorico[] = [
  { tipo: "etapa", entidade: "Etapa", acao: "mover", quem: "Ianni", quando: "2026-03-14T15:00:00Z", dados: { status: "em_pilotagem", origem: "manual" } },
  {
    tipo: "audit", entidade: "Modelo", acao: "editar", quem: "Bia", quando: "2026-03-13T15:00:00Z",
    dados: { custo_peca_previsto: { de: 10, para: 12 }, custo_tecido_total: { de: 5, para: 6 }, updated_at: { de: "a", para: "b" } },
  },
  {
    tipo: "audit", entidade: "Tecidos", acao: "editar", quem: "Ana Souza", quando: "2026-03-12T15:00:00Z",
    dados: { "Tecido 1 · consumo": { de: 1.5, para: 2 } },
  },
  {
    tipo: "audit", entidade: "Modelo", acao: "editar", quem: "Bia", quando: "2026-03-11T15:00:00Z",
    dados: { nome: { de: "A", para: "B" }, custo_peca_previsto: { de: 1, para: 2 } },
  },
];

const contador = () => document.body.querySelector('[data-testid="historico-contador"]')?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const abrirFiltros = async () => {
  const b = document.body.querySelector('button[aria-label="Filtros"]') as HTMLButtonElement;
  expect(b).toBeTruthy();
  await act(async () => { b.click(); });
};
/** O gatilho do dropdown multi de UM filtro (o `<label>` do filtro e o botão são irmãos dentro do mesmo `div`). */
const gatilhoDoFiltro = (rotulo: string) => {
  const lab = Array.from(document.body.querySelectorAll("label")).find((l) => l.textContent?.trim() === rotulo) as HTMLElement;
  expect(lab, `filtro ${rotulo}`).toBeTruthy();
  return lab.parentElement!.querySelector("button") as HTMLButtonElement;
};
const clicarLabel = async (texto: string) => {
  const l = Array.from(document.body.querySelectorAll("label")).find((x) => x.textContent?.trim() === texto) as HTMLElement;
  expect(l, `label ${texto}`).toBeTruthy();
  await act(async () => { l.click(); });
};
const checkboxRecalculo = () =>
  Array.from(document.body.querySelectorAll("label")).find((l) => l.textContent?.trim() === TEXTO_RECALCULO)?.querySelector('[role="checkbox"]') as HTMLElement;

describe("HistoricoProdutoSheet — quem moveu (T12)", () => {
  it("etapa com `quem` manual mostra o NOME (não 'Manual'); com origem automática, 'Automático — disparado por X'", async () => {
    const eventos: EventoHistorico[] = [
      { tipo: "etapa", entidade: "Etapa", acao: "mover", quem: "Ianni", quando: "2026-03-14T15:00:00Z", dados: { status: "em_pilotagem", origem: "manual" } },
      { tipo: "etapa", entidade: "Etapa", acao: "mover", quem: "Lara", quando: "2026-03-13T15:00:00Z", dados: { status: "prova_roupa_1", origem: "auto" } },
      { tipo: "etapa", entidade: "Etapa", acao: "mover", quem: null, quando: "2026-03-12T15:00:00Z", dados: { status: "aprovado", origem: "manual" } },
    ];
    await abrir(eventos);
    const ls = itens().map((li) => li.textContent ?? "");
    expect(ls[0]).toContain("Ianni · 14/03/2026 12:00");
    expect(ls[0]).not.toContain("Manual");
    expect(ls[0]).toContain("→ Em Pilotagem");
    expect(ls[1]).toContain("Automático — disparado por Lara");
    expect(ls[1]).toContain("→ Prova de Roupa (Loja)"); // rótulo PRÓPRIO da loja no board
    expect(ls[2]).toContain("Manual · 12/03/2026 12:00"); // sem `quem` (movimento antigo): o texto de hoje
    expect(ls[2]).toContain("→ Aprovado");
  });

  it("coluna que saiu do board da loja mostra o texto gravado (não finge ser a 1ª coluna)", async () => {
    await abrir([{ tipo: "etapa", entidade: "Etapa", acao: "mover", quem: "Ianni", quando: "2026-03-14T15:00:00Z", dados: { status: "coluna_extinta", origem: "manual" } }]);
    const li = itens()[0].textContent ?? "";
    expect(li).toContain("→ coluna_extinta");
    expect(li).not.toContain("Em Pilotagem");
  });

  it("campo de negócio `*_at` com rótulo aparece com o nome PT (a Ordem de Criação enviada não vira 'Editou Modelo' sem detalhe)", async () => {
    await abrir([{
      tipo: "audit", entidade: "Modelo", acao: "editar", quem: "Bia", quando: "2026-03-14T15:00:00Z",
      dados: { ordem_criacao_enviada_at: { de: null, para: "2026-03-14T14:00:00+00:00" }, updated_at: { de: "a", para: "b" } },
    }]);
    expect(itens()[0].textContent).toContain("1 alteração");
    const gatilho = document.body.querySelector('[data-testid="historico-item"] button') as HTMLElement;
    await act(async () => { gatilho.click(); });
    expect(itens()[0].textContent).toContain("Ordem de Criação enviada em:");
    expect(itens()[0].textContent).not.toContain("Updated");
  });

  it("I1: o `*_at` do negócio sai como data e hora NO FUSO DA LOJA (nunca o ISO cru) e a mão de obra aprovada como Sim/Não (nunca true/false)", async () => {
    await abrir([{
      tipo: "audit", entidade: "Modelo", acao: "editar", quem: "Bia", quando: "2026-11-09T18:00:00Z",
      dados: {
        ordem_criacao_enviada_at: { de: null, para: "2026-11-09T17:32:20.128+00:00" },
        custo_terceirizados_aprovado: { de: false, para: true },
      },
    }]);
    const gatilho = document.body.querySelector('[data-testid="historico-item"] button') as HTMLElement;
    await act(async () => { gatilho.click(); });
    const t = itens()[0].textContent ?? "";
    expect(t).toContain("Ordem de Criação enviada em:");
    expect(t).toContain("09/11/2026 14:32"); // 17:32Z em São Paulo (o fuso do mock do hook)
    expect(t).not.toMatch(/2026-11-09T17:32|\+00:00/);
    expect(t).toContain("Mão de obra aprovada:");
    expect(t).toMatch(/Não\s*→\s*Sim/);
    expect(t).not.toMatch(/true|false/);
  });
});

describe("HistoricoProdutoSheet — filtros (T12)", () => {
  it("por padrão NADA some: os 4 eventos, interruptor desligado, contador '4 de 4 eventos'", async () => {
    await abrir(EV_FILTRO);
    expect(itens()).toHaveLength(4);
    expect(contador()).toBe("4 de 4 eventos");
    expect(checkboxRecalculo().getAttribute("aria-checked")).toBe("false");
    expect(corpo()).toContain(TEXTO_RECALCULO);
  });

  it("ligar 'Ocultar recálculos automáticos (custo)' some SÓ o evento em que só mudou custo; custo + nome fica; desligar traz de volta", async () => {
    await abrir(EV_FILTRO);
    await clicarLabel(TEXTO_RECALCULO);
    expect(checkboxRecalculo().getAttribute("aria-checked")).toBe("true");
    const ls = itens().map((li) => li.textContent ?? "");
    expect(ls).toHaveLength(3);
    expect(ls.some((t) => t.includes("13/03/2026 12:00"))).toBe(false); // o só-custo (13/03) saiu
    expect(ls.some((t) => t.includes("11/03/2026 12:00"))).toBe(true); // custo + nome (11/03) ficou
    expect(contador()).toBe("3 de 4 eventos");

    await clicarLabel(TEXTO_RECALCULO);
    expect(itens()).toHaveLength(4);
    expect(contador()).toBe("4 de 4 eventos");
  });

  it("filtro por PESSOA esconde os outros (e o contador acompanha); 'Limpar filtros' traz tudo de volta", async () => {
    await abrir(EV_FILTRO);
    await abrirFiltros();
    await act(async () => { gatilhoDoFiltro("Pessoa").click(); });
    await clicarLabel("Bia");
    const ls = itens().map((li) => li.textContent ?? "");
    expect(ls).toHaveLength(2);
    expect(ls.every((t) => t.includes("Bia"))).toBe(true);
    expect(contador()).toBe("2 de 4 eventos");

    const limpar = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Limpar filtros") as HTMLElement;
    expect(limpar).toBeTruthy();
    await act(async () => { limpar.click(); });
    expect(itens()).toHaveLength(4);
    expect(contador()).toBe("4 de 4 eventos");
  });

  it("as opções de pessoa vêm do histórico (nome do movimento incluso) e as de seção também", async () => {
    await abrir(EV_FILTRO);
    await abrirFiltros();
    await act(async () => { gatilhoDoFiltro("Pessoa").click(); });
    const nomes = Array.from(document.body.querySelectorAll("label")).map((l) => l.textContent?.trim());
    for (const n of ["Ana Souza", "Bia", "Ianni"]) expect(nomes).toContain(n);
    await act(async () => { gatilhoDoFiltro("Seção").click(); });
    const nomes2 = Array.from(document.body.querySelectorAll("label")).map((l) => l.textContent?.trim());
    for (const n of ["Etapa", "Modelo", "Tecidos"]) expect(nomes2).toContain(n);
  });

  it("a pessoa é o NOME: 'Ianni' é UMA opção (sem 'Automático — disparado por…') e pega os movimentos manuais E os automáticos; a linha segue dizendo 'Automático — disparado por Ianni'", async () => {
    await abrir([
      { tipo: "etapa", entidade: "Etapa", acao: "mover", quem: "Ianni", quando: "2026-03-14T15:00:00Z", dados: { status: "em_pilotagem", origem: "manual" } },
      { tipo: "etapa", entidade: "Etapa", acao: "mover", quem: "Ianni", quando: "2026-03-13T15:00:00Z", dados: { status: "aprovado", origem: "auto" } },
      EV_FILTRO[2], // Ana Souza · Tecidos
    ]);
    await abrirFiltros();
    await act(async () => { gatilhoDoFiltro("Pessoa").click(); });
    const opcoes = Array.from(document.body.querySelectorAll("label")).map((l) => l.textContent?.trim());
    expect(opcoes.filter((n) => n === "Ianni")).toHaveLength(1);
    expect(opcoes.some((n) => n?.startsWith("Automático"))).toBe(false);
    await clicarLabel("Ianni");
    const ls = itens().map((li) => li.textContent ?? "");
    expect(ls).toHaveLength(2);
    expect(ls[0]).toContain("Ianni · 14/03/2026 12:00");
    expect(ls[1]).toContain("Automático — disparado por Ianni · 13/03/2026 12:00"); // o texto da linha NÃO muda
    expect(contador()).toBe("2 de 3 eventos");
  });

  // Bug conhecido do Radix (primitives#1159): popover DENTRO de Sheet/Dialog não rola — o `react-remove-scroll` do Sheet come wheel/touch.
  // Conserto (modelo: MoverEtapaMenu): na lista rolável `overscroll-contain touch-pan-y` + `onWheel`/`onTouchMove` com `stopPropagation` + teto de altura.
  // O happy-dom não rola, então prova-se (a) as classes e (b) que o evento NÃO chega ao `document` (onde o remove-scroll escuta) vindo da lista.
  it("popovers do filtro (Pessoa, Seção e o painel de Filtros) rolam dentro do Sheet: classes do conserto do Radix + wheel/touch não sobem ao document", async () => {
    await abrir(EV_FILTRO);
    await abrirFiltros();
    const painel = gatilhoDoFiltro("Pessoa").closest('[role="dialog"]') as HTMLElement; // o PopoverContent do botão "Filtros"
    expect(painel).toBeTruthy();
    for (const c of ["overflow-y-auto", "overscroll-contain", "touch-pan-y", "max-h-[min(75vh,var(--radix-popover-content-available-height,75vh))]"]) {
      expect(painel.className, `painel: ${c}`).toContain(c);
    }

    await act(async () => { gatilhoDoFiltro("Pessoa").click(); });
    const labelPessoa = Array.from(document.body.querySelectorAll("label")).find((l) => l.textContent?.trim() === "Ana Souza") as HTMLElement;
    const listaPessoa = labelPessoa.parentElement as HTMLElement; // a lista rolável do multi-filtro
    await act(async () => { gatilhoDoFiltro("Seção").click(); });
    const labelSecao = Array.from(document.body.querySelectorAll("label")).find((l) => l.textContent?.trim() === "Tecidos") as HTMLElement;
    const listaSecao = labelSecao.parentElement as HTMLElement;

    const noDocument = vi.fn();
    document.addEventListener("wheel", noDocument);
    document.addEventListener("touchmove", noDocument);
    try {
      for (const [nome, el] of [["painel", painel], ["Pessoa", listaPessoa], ["Seção", listaSecao]] as const) {
        if (nome !== "painel") {
          for (const c of ["overflow-y-auto", "overscroll-contain", "touch-pan-y", "max-h-[min(60vh,var(--radix-popover-content-available-height,60vh))]"]) {
            expect(el.className, `${nome}: ${c}`).toContain(c);
          }
        }
        await act(async () => {
          el.dispatchEvent(new Event("wheel", { bubbles: true, cancelable: true }));
          el.dispatchEvent(new Event("touchmove", { bubbles: true, cancelable: true }));
        });
        expect(noDocument, `${nome}: wheel/touchmove subiram ao document (o remove-scroll do Sheet os comeria)`).not.toHaveBeenCalled();
      }
      // controle: a lista do histórico em si (sem os handlers) DEIXA o evento subir — prova que o teste enxerga a diferença
      const lista = document.body.querySelector('[data-testid="historico-lista"]') as HTMLElement;
      await act(async () => { lista.dispatchEvent(new Event("wheel", { bubbles: true, cancelable: true })); });
      expect(noDocument).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener("wheel", noDocument);
      document.removeEventListener("touchmove", noDocument);
    }
  });

  it("filtro por seção mostra só aquela seção", async () => {
    await abrir(EV_FILTRO);
    await abrirFiltros();
    await act(async () => { gatilhoDoFiltro("Seção").click(); });
    await clicarLabel("Tecidos");
    expect(itens()).toHaveLength(1);
    expect(itens()[0].textContent).toContain("Ana Souza");
    expect(contador()).toBe("1 de 4 eventos");
  });

  it("período De/Até (DateField): digitar a data filtra pelo dia da loja, inclusivo; o selo de Filtros conta o período", async () => {
    await abrir(EV_FILTRO); // 14/03, 13/03, 12/03 e 11/03 (todos às 12:00 no fuso da loja)
    await abrirFiltros();
    const digitar = async (rotulo: string, texto: string) => {
      const input = document.body.querySelector(`input[aria-label="${rotulo}"]`) as HTMLInputElement;
      expect(input, rotulo).toBeTruthy();
      await act(async () => {
        input.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, texto);
        input.setSelectionRange(texto.length, texto.length);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await digitar("Data inicial", "12/03/2026");
    expect(itens()).toHaveLength(3); // 14, 13 e 12 (o 12/03 entra: inclusivo)
    await digitar("Data final", "13/03/2026");
    expect(itens()).toHaveLength(2); // 13 e 12
    expect(contador()).toBe("2 de 4 eventos");
    expect(document.body.querySelector('button[aria-label="Filtros"]')?.textContent).toContain("2"); // De + Até = 2 filtros ativos
  });

  it("filtros dão lista vazia = 'Nenhum evento com esses filtros' (a barra continua; NUNCA 'Sem histórico ainda'); o botão limpa tudo, interruptor incluso", async () => {
    await abrir([EV_FILTRO[1]]); // só o recálculo
    await clicarLabel(TEXTO_RECALCULO);
    expect(itens()).toHaveLength(0);
    expect(corpo()).toContain("Nenhum evento com esses filtros");
    expect(corpo()).not.toContain("Sem histórico ainda");
    expect(contador()).toBe("0 de 1 evento");
    expect(corpo()).toContain(TEXTO_RECALCULO); // a barra segue na tela
    const limpar = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Limpar filtros") as HTMLElement;
    await act(async () => { limpar.click(); });
    expect(itens()).toHaveLength(1);
    expect(checkboxRecalculo().getAttribute("aria-checked")).toBe("false");
  });

  it("a lista continua com a chave estável: expandir um item não 'pula' para outro quando um filtro muda a lista", async () => {
    await abrir(EV_FILTRO);
    // expande o item de Tecidos (3º da lista = 1º com diff visível que não é o só-custo… aqui: o de Tecidos)
    const gatilhos = Array.from(document.body.querySelectorAll('[data-testid="historico-item"] button'));
    await act(async () => { (gatilhos[1] as HTMLElement).click(); }); // Tecidos (o só-custo é gatilhos[0]; a etapa não tem botão)
    expect(itens()[2].textContent).toContain("Tecido 1 · consumo:");
    await clicarLabel(TEXTO_RECALCULO); // o só-custo sai; o de Tecidos sobe uma posição
    const tecidos = itens().find((li) => (li.textContent ?? "").includes("Ana Souza"))!;
    expect(tecidos.textContent).toContain("Tecido 1 · consumo:"); // continua expandido
  });

  it("os filtros são estado LOCAL do Sheet: reabrir (desmontar e montar) nasce limpo, e nada vai para o armazenamento do navegador", async () => {
    const antes = Object.keys(localStorage).length;
    await abrir(EV_FILTRO);
    await clicarLabel(TEXTO_RECALCULO);
    expect(itens()).toHaveLength(3);
    for (const r of roots) { act(() => { r.root.unmount(); }); r.el.remove(); }
    roots = [];
    document.body.innerHTML = "";
    await abrir(EV_FILTRO);
    expect(itens()).toHaveLength(4);
    expect(checkboxRecalculo().getAttribute("aria-checked")).toBe("false");
    expect(Object.keys(localStorage).length).toBe(antes);
  });

  it("a RPC de nomes (UUID→nome) continua usando a lista COMPLETA, mesmo com filtro ligado", async () => {
    const comCor: EventoHistorico[] = [...EV_FILTRO, EVENTOS[2]]; // EVENTOS[2] = Bia mexeu em cor_id (UUID)
    await abrir(comCor);
    await clicarLabel(TEXTO_RECALCULO);
    expect(rpc).toHaveBeenCalledWith("audit_resolver_referencias", { _pares: [{ campo: "cor_id", id: UUID_COR }] });
  });
});

describe("ficha do EXCLUÍDO sem permissão de custos (Auditoria global, D4)", () => {
  const excluido = (entidade: string, dados: Record<string, { de: unknown; para: unknown }>): EventoHistorico => ({
    tipo: "audit", entidade, acao: "excluir", quem: "Ana Souza", quando: "2026-03-14T15:00:00Z", dados,
  });
  const MAO_DE_OBRA = excluido("Mão de obra", { "Costura · adicionado": { de: 150.5, para: null }, "Costura · aprovado": { de: "sim", para: null } });
  const MODELO = excluido("Modelo", { preco_venda: { de: 199.9, para: null }, nome: { de: "Camisa Linho", para: null }, custo_total: { de: 80.25, para: null } });
  const OC = excluido("OC de Tecido", { valor_real_total: { de: 4321.5, para: null }, status: { de: "recebido", para: null } });

  async function abrirEExpandir(ev: EventoHistorico) {
    await abrir([ev]);
    const gatilho = document.body.querySelector('[data-testid="historico-item"] button') as HTMLElement;
    await act(async () => { gatilho.click(); });
    return itens()[0].textContent ?? "";
  }

  it("quem NÃO vê custos: o valor sensível vira 'sem permissão para ver valores'; o nome do campo e o resto ficam", async () => {
    podeCustos = false;
    const li = await abrirEExpandir(MODELO);
    expect(li).toContain("Excluiu");
    expect(li).toContain("Preço de venda:");
    expect(li).toContain("Custo total:"); // o NOME do campo segue visível
    expect(li).toContain("sem permissão para ver valores");
    expect(li).not.toContain("199.9");
    expect(li).not.toContain("80.25");
    expect(li).toContain("Camisa Linho"); // campo que não é de dinheiro aparece normal
  });

  it("quem VÊ custos (ou é admin): a ficha mostra os valores como sempre", async () => {
    podeCustos = true;
    const li = await abrirEExpandir(MODELO);
    expect(li).toContain("199.9");
    expect(li).toContain("80.25");
    expect(li).not.toContain("sem permissão para ver valores");
  });

  it("linha de seção (rótulo em texto): decide pelo final do rótulo — 'adicionado' é valor, 'aprovado' não", async () => {
    podeCustos = false;
    const li = await abrirEExpandir(MAO_DE_OBRA);
    expect(li).not.toContain("150.5");
    expect(li).toContain("sem permissão para ver valores");
    expect(li).toContain("sim"); // 'Costura · aprovado' não é valor
  });

  it("OC de Tecido: o total some, o status fica (tabela de dinheiro de lista fechada)", async () => {
    podeCustos = false;
    const li = await abrirEExpandir(OC);
    expect(li).not.toContain("4321.5");
    expect(li).toContain("recebido");
  });

  it("entidade que o site não conhece: falha fechado (esconde o que não está na lista segura)", async () => {
    podeCustos = false;
    const li = await abrirEExpandir(excluido("Coisa Nova", { nome: { de: "Segredo", para: null }, status: { de: "ativo", para: null } }));
    expect(li).not.toContain("Segredo");
    expect(li).toContain("ativo");
    expect(li).toContain("sem permissão para ver valores");
  });

  it("só a ficha de EXCLUSÃO é mascarada: edições seguem como o histórico do produto sempre mostrou", async () => {
    podeCustos = false;
    const edicao: EventoHistorico = { tipo: "audit", entidade: "Modelo", acao: "editar", quem: "Bia", quando: "2026-03-10T15:00:00Z", dados: { preco_venda: { de: 10, para: 20 } } };
    const li = await abrirEExpandir(edicao);
    expect(li).toContain("10");
    expect(li).toContain("20");
    expect(li).not.toContain("sem permissão para ver valores");
  });
});
