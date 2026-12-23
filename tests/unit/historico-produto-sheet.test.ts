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
import { campoLabel } from "@/lib/audit-legivel";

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

describe("HistoricoProdutoSheet — Mural (rodada 4): o pedido de troca aparece com o nome e o resto do Mural segue 'Mural' (a máscara de custo segue pela entidade crua: o teste do retrato, acima, fica vermelho se ela usar o nome da seção)", () => {
  const retrato = { Coleção: "SUMMER 27", Lançamento: "1" };
  const EV_MURAL: EventoHistorico[] = [
    { tipo: "audit", entidade: "Mural", acao: "editar", quem: "Ana", quando: "2026-03-13T15:00:00Z", dados: { de: retrato, para: { ...retrato, Lançamento: "2" }, motivo: "atraso do tecido" } as never },
    { tipo: "audit", entidade: "Mural", acao: "criar", quem: "Bia", quando: "2026-03-12T15:00:00Z", dados: { Coleção: { de: null, para: "SUMMER 27" }, Tecido: { de: null, para: "Linho" } } as never },
  ];
  it("o cabeçalho de cada linha e as opções do filtro 'Seção' dizem o mesmo nome, e o filtro pega a linha certa", async () => {
    await abrir(EV_MURAL);
    const cabecalhos = itens().map((li) => li.querySelector("span.text-sm.font-medium")?.textContent);
    expect(cabecalhos).toEqual(["Pedido de troca de lançamento", "Mural"]);
    await abrirFiltros();
    await act(async () => { gatilhoDoFiltro("Seção").click(); });
    const opcoes = Array.from(document.body.querySelectorAll("label")).map((l) => l.textContent?.trim());
    expect(opcoes).toContain("Pedido de troca de lançamento");
    expect(opcoes).toContain("Mural");
    await clicarLabel("Pedido de troca de lançamento");
    expect(itens()).toHaveLength(1);
    expect(itens()[0].textContent).toContain("Pedido de troca de lançamento");
  });
});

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

describe("linhas do registro sem permissão de custos (Auditoria global, D4: criar, editar, excluir, salvar)", () => {
  const excluido = (entidade: string, dados: Record<string, { de: unknown; para: unknown }>): EventoHistorico => ({
    tipo: "audit", entidade, acao: "excluir", quem: "Ana Souza", quando: "2026-03-14T15:00:00Z", dados,
  });
  const MAO_DE_OBRA = excluido("Mão de obra", { "Costura · adicionado": { de: 150.5, para: null }, "Costura · aprovado": { de: "sim", para: null } });
  const MODELO = excluido("Modelo", { preco_venda: { de: 199.9, para: null }, nome: { de: "Camisa Linho", para: null }, custo_total: { de: 80.25, para: null } });
  const OC = excluido("OC de Tecido", { valor_real_total: { de: 4321.5, para: null }, status: { de: "recebido", para: null } });

  /** vários eventos no mesmo teste: desmonta o Sheet e zera o cache da consulta (senão o 2º abriria com o histórico do 1º) */
  function desmontar() {
    for (const r of roots) { act(() => { r.root.unmount(); }); r.el.remove(); }
    roots = [];
    document.body.innerHTML = "";
    qc.clear();
  }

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

  it("qualquer ação do registro é mascarada (criar, editar, excluir, salvar); a linha de ETAPA segue como está", async () => {
    podeCustos = false;
    const acoes: EventoHistorico["acao"][] = ["criar", "editar", "excluir", "salvar"];
    for (const acao of acoes) {
      const ev: EventoHistorico = { tipo: "audit", entidade: "Modelo", acao, quem: "Bia", quando: "2026-03-10T15:00:00Z", dados: { preco_venda: { de: 111.5, para: 222.5 }, nome: { de: "A", para: "B" } } };
      const li = await abrirEExpandir(ev);
      expect(li, acao).toContain("sem permissão para ver valores");
      expect(li, acao).not.toContain("111.5");
      expect(li, acao).not.toContain("222.5");
      expect(li, acao).toContain("Preço de venda:"); // o nome do campo fica
      desmontar();
    }
    // etapa: sem mudança (não tem valor de custo; o status e a origem aparecem como sempre)
    await abrir([{ tipo: "etapa", entidade: "Etapa", acao: "mover", quem: "Bia", quando: "2026-03-13T15:00:00Z", dados: { status: "em_pilotagem", origem: "manual" } }]);
    expect(corpo()).toContain("Em Pilotagem");
    expect(corpo()).not.toContain("sem permissão para ver valores");
  });

  it("quem VÊ custos não nota diferença em NENHUMA ação: a edição mostra preço e custo", async () => {
    podeCustos = true;
    for (const acao of ["criar", "editar", "salvar"] as const) {
      const ev: EventoHistorico = { tipo: "audit", entidade: "Modelo", acao, quem: "Bia", quando: "2026-03-10T15:00:00Z", dados: { preco_venda: { de: 111.5, para: 222.5 }, custo_total: { de: 80.25, para: 90.5 } } };
      const li = await abrirEExpandir(ev);
      expect(li, acao).toContain("111.5");
      expect(li, acao).toContain("222.5");
      expect(li, acao).toContain("80.25");
      expect(li, acao).not.toContain("sem permissão para ver valores");
      desmontar();
    }
  });

  it("quem NÃO vê custos continua vendo os campos comuns em edição e criação: datas, REF, grade, consumo, status e texto", async () => {
    podeCustos = false;
    const edicao: EventoHistorico = {
      tipo: "audit", entidade: "Modelo", acao: "editar", quem: "Bia", quando: "2026-03-10T15:00:00Z",
      dados: {
        data_lancamento: { de: null, para: "2026-12-19" },
        ref: { de: "CA10000001", para: "CA10000002" },
        nome: { de: "Camisa Linho", para: "Camisa Linho Premium" },
        status_desenvolvimento: { de: "em_pilotagem", para: "aprovado" },
        observacoes: { de: null, para: "Conferir a costura do punho" },
        peso_kg: { de: 0.4, para: 0.45 },
        versao: { de: 1, para: 2 },
        lancado: { de: false, para: true },
      },
    };
    const li = await abrirEExpandir(edicao);
    expect(li).not.toContain("sem permissão para ver valores");
    for (const v of ["CA10000001", "CA10000002", "Camisa Linho Premium", "aprovado", "Conferir a costura do punho", "0.4", "0.45"]) expect(li, v).toContain(v);
    expect(li).toContain("2026-12-19"); // a data da ficha aparece como o histórico sempre mostrou
  });

  it("quem NÃO vê custos continua vendo a grade e o consumo das linhas de seção (rótulo em texto)", async () => {
    podeCustos = false;
    const secao: EventoHistorico = {
      tipo: "audit", entidade: "Tecidos", acao: "salvar", quem: "Ana Souza", quando: "2026-03-12T15:00:00Z",
      dados: { "Tecido 1 · consumo": { de: 1.5, para: 2.25 }, "Tecido 1 · perda (%)": { de: 5, para: 7 }, "Tecido 1 · tecido": { de: "Linho", para: "Linho Puro" } },
    };
    const li = await abrirEExpandir(secao);
    expect(li).not.toContain("sem permissão para ver valores");
    for (const v of ["1.5", "2.25", "Linho Puro"]) expect(li, v).toContain(v);
    desmontar();
    const grade: EventoHistorico = {
      tipo: "audit", entidade: "Grade", acao: "salvar", quem: "Ana Souza", quando: "2026-03-12T15:00:00Z",
      dados: { "Grade v1 PP": { de: 4, para: 6 }, "Grade v1 P": { de: 8, para: 10 } },
    };
    const li2 = await abrirEExpandir(grade);
    expect(li2).not.toContain("sem permissão para ver valores");
    expect(li2).toContain("6");
    expect(li2).toContain("10");
  });

  it("registro da baixa de estoque (Explosão, 700000): quantidade a separar/enviar, metros por cor e situação do produto ficam visíveis sem custos", async () => {
    podeCustos = false;
    const baixa: EventoHistorico = {
      tipo: "audit", entidade: "Explosão", acao: "editar", quem: "Ana Souza", quando: "2026-03-12T15:00:00Z",
      dados: {
        "Linho Puro · Azul Petróleo — enviada (m)": { de: 10, para: 12.5 },
        "Linho Puro · Azul Petróleo — baixada (m)": { de: 10, para: 12.5 },
        "Linho Puro · Azul Petróleo — falta (m)": { de: 0, para: 3 },
        "Botão 15mm · Preto — a separar": { de: 40, para: 48 },
        "Etiqueta Lavagem · Branca — a enviar": { de: null, para: 25 },
        "Situação do produto": { de: null, para: "serviço lançado, CQ Pré confirmado" },
      },
    };
    const li = await abrirEExpandir(baixa);
    expect(li).not.toContain("sem permissão para ver valores");
    for (const v of ["12,5", "48", "25", "serviço lançado, CQ Pré confirmado"]) expect(li, v).toContain(v); // número em pt-BR, como a tela sempre mostrou
  });

  it("registro dos itens da OC (Itens da OC de Tecido): preço some; status e texto ficam; a entidade é reconhecida (não cai no fail closed de entidade desconhecida)", async () => {
    podeCustos = false;
    const itens: EventoHistorico = {
      tipo: "audit", entidade: "Itens da OC de Tecido", acao: "editar", quem: "Ana Souza", quando: "2026-03-12T15:00:00Z",
      dados: { "Linho Puro · Preço": { de: 41.9, para: 44.5 }, "Linho Puro · Status": { de: "na OC", para: "tirado" }, "Linho Puro · Cancelado": { de: false, para: true } },
    };
    const li = await abrirEExpandir(itens);
    expect(li).not.toContain("41.9");
    expect(li).not.toContain("44.5");
    expect(li).toContain("sem permissão para ver valores");
    expect(li).toContain("tirado");
    expect(li).toContain("na OC");
  });

  it("a linha de seção da mão de obra: o valor some, o aprovado e o serviço ficam (em qualquer ação)", async () => {
    podeCustos = false;
    const mo: EventoHistorico = {
      tipo: "audit", entidade: "Mão de obra", acao: "editar", quem: "Ana Souza", quando: "2026-03-12T15:00:00Z",
      dados: { "Costura · valor": { de: 150.5, para: 175.75 }, "Costura · aprovado": { de: "não", para: "sim" } },
    };
    const li = await abrirEExpandir(mo);
    expect(li).not.toContain("150.5");
    expect(li).not.toContain("175.75");
    expect(li).toContain("sem permissão para ver valores");
    expect(li).toContain("sim");
  });

  // ── Rodada 1 da revisão (I-1): o BANCO esconde (marca `oculto`); o espelho local é a 2ª barreira (banco velho) e fecha mais que antes ──
  const MARCA = { de: null, para: null, oculto: true };

  it("I-1: valor que o BANCO escondeu (marca oculto) vira 'sem permissão para ver valores'; o nome do campo fica", async () => {
    podeCustos = false;
    const li = await abrirEExpandir(excluido("Modelo", { preco_venda: MARCA, nome: { de: "Camisa Linho", para: null } }));
    expect(li).toContain("Preço de venda:");
    expect(li).toContain("sem permissão para ver valores");
    expect(li).toContain("Camisa Linho");
    expect(li).not.toContain("null");
    expect(li).not.toContain("1 item(s)");
  });

  it("I-1: a marca do banco no FUNDO de `de` ou de `para` vira o aviso naquele lado (nunca '1 item(s)' nem o resto do valor); o outro lado mostra o que o banco mandou", async () => {
    podeCustos = true; // o banco só manda a marca a quem não vê custos; o site a respeita assim mesmo, em qualquer caso
    const li = await abrirEExpandir(
      excluido("Modelo", {
        observacoes: { de: { a: { b: MARCA } }, para: "texto novo" },
        descricao_produto: { de: "texto antigo", para: [{ x: MARCA }] },
        nome: { de: "Camisa Linho", para: null },
      }),
    );
    expect(li).toContain("Observações:");
    expect(li).toContain("Descricao produto:");
    expect(li.match(/sem permissão para ver valores/g)).toHaveLength(2);
    expect(li).toContain("texto novo");
    expect(li).toContain("texto antigo");
    expect(li).not.toContain("1 item(s)");
    expect(li).toContain("Camisa Linho");
  });

  it("I-1: sem permissão de custos, a marca no fundo do valor também aparece (banco novo) — e o espelho fecha o campo inteiro quando a chave aninhada é de dinheiro", async () => {
    podeCustos = false;
    const li = await abrirEExpandir(excluido("Modelo", { proporcoes: { de: [{ tam: "P", preco: MARCA }, { tam: "M", qtd: 4 }], para: null }, nome: { de: "Camisa Linho", para: null } }));
    expect(li).toContain("Proporcoes:");
    expect(li).toContain("sem permissão para ver valores");
    expect(li).not.toContain("1 item(s)");
    expect(li).not.toContain("2 item(s)");
    expect(li).toContain("Camisa Linho");
  });

  it("I-1: a marca do banco também vale numa edição (o banco manda a marca só a quem não vê custos; o site apenas a mostra)", async () => {
    podeCustos = false;
    const edicao: EventoHistorico = { tipo: "audit", entidade: "Modelo", acao: "editar", quem: "Bia", quando: "2026-03-10T15:00:00Z", dados: { preco_venda: MARCA, nome: { de: "A", para: "B" } } };
    const li = await abrirEExpandir(edicao);
    expect(li).toContain("sem permissão para ver valores");
    expect(li).toContain("A");
    expect(li).toContain("B");
  });

  it("I-1: JSON de negócio com a chave `oculto` DENTRO do valor (fora da forma exata da marca) não esconde o campo; o `oculto:true` solto no nível do campo segue escondendo (como sempre)", async () => {
    podeCustos = true;
    const aninhado: EventoHistorico = { tipo: "audit", entidade: "Modelo", acao: "editar", quem: "Bia", quando: "2026-03-10T15:00:00Z", dados: { proporcoes: { de: { a: { oculto: true, nome: "x" } }, para: null } } };
    const li = await abrirEExpandir(aninhado);
    expect(li).not.toContain("sem permissão para ver valores");
  });

  it("I-1: `oculto:true` solto no nível do campo (mesmo com valor junto) esconde o campo — falha fechado", async () => {
    podeCustos = true;
    const solto: EventoHistorico = { tipo: "audit", entidade: "Modelo", acao: "editar", quem: "Bia", quando: "2026-03-10T15:00:00Z", dados: { preco_venda: { de: 111.5, para: 222.5, oculto: true } } };
    const li = await abrirEExpandir(solto);
    expect(li).toContain("sem permissão para ver valores");
    expect(li).not.toContain("111.5");
    expect(li).not.toContain("222.5");
  });

  it("I-1 (espelho): NÚMERO em coluna fora da lista permitida some, mesmo sem palavra de dinheiro no nome (insumos_total); o da lista aparece", async () => {
    podeCustos = false;
    const li = await abrirEExpandir(excluido("Produto Acabado", { insumos_total: { de: 12.5, para: null }, qtd_total: { de: 40, para: null }, nome_produto: { de: "Camisa Linho", para: null } }));
    expect(li).not.toContain("12.5");
    expect(li).toContain("sem permissão para ver valores");
    expect(li).toContain("40"); // `produtos_acabados.qtd_total` está na lista permitida
    expect(li).toContain("Camisa Linho");
  });

  it("I-1 (espelho): número de coluna da lista permitida aparece (peso_kg) e o de coluna que o site não conhece some", async () => {
    podeCustos = false;
    const li = await abrirEExpandir(excluido("Modelo", { peso_kg: { de: 0.4, para: null }, coluna_nova_numerica: { de: 77, para: null } }));
    expect(li).toContain("0.4");
    expect(li).not.toContain("77");
    expect(li).toContain("sem permissão para ver valores");
  });

  it("I-1 (espelho): texto com dinheiro troca SÓ O TRECHO por [valor oculto]; o resto do texto, o texto comum e o booleano passam", async () => {
    podeCustos = false;
    const li = await abrirEExpandir(
      excluido("Modelo", {
        descricao_produto: { de: "Camisa linho, custo 12,50 por peça", para: null },
        observacoes: { de: "Cuidado ao lavar", para: null },
        lancado: { de: true, para: null },
      }),
    );
    expect(li).not.toContain("12,50");
    expect(li).toContain("Camisa linho, [valor oculto] por peça");
    expect(li).not.toContain("sem permissão para ver valores"); // o campo NÃO some inteiro
    expect(li).toContain("Cuidado ao lavar");
    expect(li).toContain("true"); // booleano passa, como no banco
  });

  it("I-1 (espelho): medida (cm, mm) fica; dinheiro some; texto que o banco já mascarou volta igual — em de e em para, em criar/editar/excluir", async () => {
    podeCustos = false;
    for (const acao of ["criar", "editar", "excluir"] as const) {
      const li = await abrirEExpandir({
        ...excluido("Modelo", {
          descricao_produto: { de: "margem de costura 1,5cm", para: "margem 40, costura 1,5 cm" },
          observacoes: { de: "custo [valor oculto], tamanho 38", para: "valor 12 mm e preço 12/m" },
        }),
        acao,
      });
      expect(li, acao).toContain("margem de costura 1,5cm");
      expect(li, acao).toContain("[valor oculto] costura 1,5 cm"); // o número leva a vírgula junto, como no banco
      expect(li, acao).not.toContain("margem 40");
      expect(li, acao).toContain("custo [valor oculto], tamanho 38");
      expect(li, acao).toContain("valor 12 mm e [valor oculto]");
      expect(li, acao).not.toContain("12/m");
      expect(li, acao).not.toContain("sem permissão para ver valores");
      desmontar();
    }
  });

  it("N-1: quem não vê custos AINDA vê a grade detalhada de Serviços e o item da OC de PA (grade_detalhe, variantes, aviamentos enviados) — só o dinheiro some", async () => {
    podeCustos = false;
    const grade = { "9b4e079e-e204-47ff-9d62-73665da9c5ee": { PP: { cortada: 41, recebida: 37 } } };
    const casos: [string, Record<string, { de: unknown; para: unknown }>][] = [
      ["Produção de Serviços", { grade_detalhe: { de: grade, para: null }, aviamentos_enviados: { de: null, para: [{ aviamento: "Zíper", enviada: 53 }] } }],
      ["Item da OC de Produto Acabado", { grade_detalhe: { de: null, para: grade }, variantes: { de: [{ cor: "Azul", PP: 61 }], para: null } }],
    ];
    for (const [entidade, dados] of casos) {
      const li = await abrirEExpandir({ ...excluido(entidade, dados), acao: "editar" });
      expect(li, entidade).not.toContain("sem permissão para ver valores");
      // a ficha mostra lista/objeto como "N item(s)" (o conteúdo não é aberto na tela): o que vale é o campo NÃO virar o aviso e cada um dos 2 campos aparecer com o seu resumo
      expect(li.match(/1 item\(s\)/g), entidade).toHaveLength(2);
      for (const rotulo of Object.keys(dados).map(campoLabel)) expect(li, `${entidade} ${rotulo}`).toContain(`${rotulo}:`);
      desmontar();
    }
  });

  it("N-1 (prova): preco_venda, insumos_total e 'Costura: valor' seguem escondidos, inclusive o preço DENTRO de um JSON de Serviços", async () => {
    podeCustos = false;
    const li = await abrirEExpandir(
      excluido("Produção de Serviços", {
        preco_venda: { de: 199.9, para: null },
        insumos_total: { de: 12.5, para: null },
        "Costura: valor": { de: 150.5, para: null },
        grade_detalhe: { de: { v1: { PP: 7, preco: 888.5 } }, para: null },
        status: { de: "recebido", para: null },
      }),
    );
    for (const n of ["199.9", "12.5", "150.5", "888.5"]) expect(li, n).not.toContain(n);
    expect(li.match(/sem permissão para ver valores/g)).toHaveLength(4); // os 4 campos de dinheiro; o status fica
    expect(li).toContain("recebido");
  });

  it("I-1 (espelho): chave de dinheiro dentro do JSON esconde o campo todo", async () => {
    podeCustos = false;
    const li = await abrirEExpandir(excluido("Modelo", { proporcoes: { de: [{ tam: "P", preco: 3 }], para: null } }));
    expect(li).not.toContain("preco");
    expect(li).toContain("sem permissão para ver valores");
  });

  it("I-1: quem VÊ custos não nota diferença nenhuma — a mesma ficha mostra tudo (números, texto com dinheiro, JSON)", async () => {
    podeCustos = true;
    const li = await abrirEExpandir(
      excluido("Produto Acabado", {
        insumos_total: { de: 12.5, para: null },
        descricao_produto: { de: "custo 12,50 por peça", para: null },
        proporcoes: { de: [{ tam: "P", preco: 3 }], para: null },
        nome_produto: { de: "Camisa Linho", para: null },
      }),
    );
    expect(li).toContain("12.5");
    expect(li).toContain("custo 12,50 por peça");
    expect(li).toContain("Camisa Linho");
    expect(li).not.toContain("sem permissão para ver valores");
  });

  it("I-1: ficha de permissões do excluído não esconde o nome da página (tabelas sem valor de custo)", async () => {
    podeCustos = false;
    const li = await abrirEExpandir(excluido("Permissões de Usuário", { dashboard_custos: { de: "ver", para: null } }));
    expect(li).toContain("ver");
    expect(li).not.toContain("sem permissão para ver valores");
  });
});

// ───────────────────────── Mural (Task 17, correção 1, I-2): troca de lançamento legível no Histórico do produto ─────────────────────────
// As linhas da troca (`_audit_acao('editou', 'Mural', 'mural_pedidos_troca', …)`) guardam o CARD como registro e `dados = {de: {Coleção, Subcoleção, Lançamento}, para: {…}, motivo}`: o
// "de" e o "para" são RETRATOS (objeto chato), não um valor. Sem tratamento, `valLegivel` os resume em "3 item(s)". O Histórico usa o MESMO desdobramento da Auditoria (`paresDaLinha`).
describe("HistoricoProdutoSheet — troca de lançamento do Mural (retrato legível)", () => {
  const TROCA = (dados: Record<string, unknown>): EventoHistorico => ({
    tipo: "audit", entidade: "Mural", acao: "editar", quem: "Bia", quando: "2026-03-14T15:00:00Z", dados: dados as unknown as EventoHistorico["dados"],
  });
  const PEDIDO = TROCA({
    de: { Coleção: "SUMMER 27", Subcoleção: "Vestidos", Lançamento: "3" },
    para: { Coleção: "SUMMER 27", Subcoleção: "Saias", Lançamento: "5" },
    motivo: "Atraso do tecido",
  });

  async function abrirEExpandir(ev: EventoHistorico) {
    await abrir([ev]);
    const gatilho = document.body.querySelector('[data-testid="historico-item"] button') as HTMLElement;
    await act(async () => { gatilho.click(); });
    return itens()[0];
  }
  /** "Rótulo: antes → depois" de cada linha da lista aberta (o antes é o texto riscado) */
  const linhasDoItem = (li: Element) =>
    Array.from(li.querySelectorAll("ul li")).map((l) => {
      const riscado = l.querySelector(".line-through")?.textContent;
      const rotulo = l.querySelector(".font-medium")?.textContent ?? "";
      const ultimo = l.lastElementChild?.textContent ?? "";
      return riscado === undefined ? `${rotulo} ${ultimo}` : `${rotulo} ${riscado} → ${ultimo}`;
    });

  it("o 'de' e o 'para' viram um campo por chave (antes → depois), no lugar de 'De: 3 item(s)'", async () => {
    const li = await abrirEExpandir(PEDIDO);
    const t = li.textContent ?? "";
    expect(t).not.toMatch(/item\(s\)/);
    expect(t).not.toMatch(/\bDe:|\bPara:/);
    expect(linhasDoItem(li)).toEqual([
      "Coleção: SUMMER 27 → SUMMER 27",
      "Subcoleção: Vestidos → Saias",
      "Lançamento: 3 → 5",
      "Motivo: Atraso do tecido",
    ]);
    expect(t).toContain("4 alterações"); // o contador conta o que a lista mostra
  });

  it("'sem lançamento': o banco tira a chave vazia do retrato — o lado sem a chave sai '—' (nunca some a linha)", async () => {
    const li = await abrirEExpandir(TROCA({
      de: { Coleção: "SUMMER 27", Subcoleção: "Vestidos", Lançamento: "1" },
      para: { Coleção: "SUMMER 27", Subcoleção: "Vestidos" },
    }));
    expect(linhasDoItem(li)).toContain("Lançamento: 1 → —");
  });

  it("valor escondido pelo banco continua escondido: o retrato inteiro vira o aviso, sem desdobrar", async () => {
    const li = await abrirEExpandir(TROCA({
      de: { de: null, para: null, oculto: true },
      para: { de: null, para: null, oculto: true },
    }));
    const t = li.textContent ?? "";
    expect(t.match(/sem permissão para ver valores/g)).toHaveLength(2);
    expect(t).not.toMatch(/item\(s\)/);
  });

  it("a linha comum (campo → {de, para}) não muda: nenhum desdobramento, mesmo texto de antes", async () => {
    const li = await abrirEExpandir({
      tipo: "audit", entidade: "Modelo", acao: "editar", quem: "Bia", quando: "2026-03-14T15:00:00Z",
      dados: { nome: { de: "A", para: "B" }, observacoes: "texto solto" } as unknown as EventoHistorico["dados"],
    });
    expect(linhasDoItem(li)).toEqual(["Nome: A → B", "Observações: texto solto"]);
  });

  it("quem NÃO vê custos: o retrato só se desdobra se o espelho local não o esconderia inteiro (falha fechado)", async () => {
    podeCustos = false;
    // texto puro: desdobra (como o banco, que esconde por chave)
    const liTexto = await abrirEExpandir(PEDIDO);
    expect(linhasDoItem(liTexto)).toContain("Lançamento: 3 → 5");
    desmontarTudo();
    // um número dentro do retrato: o espelho esconde o retrato todo, e ele continua escondido (não vira 4 linhas soltas)
    const liNumero = await abrirEExpandir(TROCA({
      de: { Coleção: "SUMMER 27", Lançamento: "3", extra: { folga: 2 } },
      para: { Coleção: "SUMMER 27", Lançamento: "5" },
    }));
    const t = liNumero.textContent ?? "";
    expect(t).toContain("sem permissão para ver valores");
    expect(t).not.toContain("SUMMER 27");
    expect(linhasDoItem(liNumero).some((l) => l.startsWith("Lançamento:"))).toBe(false);
  });

  function desmontarTudo() {
    for (const r of roots) { act(() => { r.root.unmount(); }); r.el.remove(); }
    roots = [];
    document.body.innerHTML = "";
    qc.clear();
  }
});
