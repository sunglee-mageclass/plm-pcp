// @vitest-environment happy-dom
// C-050 / C-051 (Debugger 2ª rodada, 17/dez) — render REAL do `PlanTecidoSheet` (react-dom + happy-dom) com o servidor e o card trocados por dublês (a mesma montagem do `plan-tecido-lupa-render`):
//   1) o AVISO DO REALTIME (`onMudancaServidor` do `useColabRegistro`) recarrega a árvore E a lista de cards (`plan-tecido-modelos`) — antes só a árvore: a aba de quem não mexe via o card que a OUTRA pessoa criou como
//      "o card saiu desta coleção" (C-050) até trocar de janela e voltar;
//   2) com a árvore MAIS NOVA que a lista de cards, um `modelo_id` que a lista ainda não conhece NÃO vira "o card saiu" (a vaga seguia desligada e o Salvar mandava `modelo_id: null`, o servidor gravava o NULL e o card
//      voltava numa vaga nova = peça 2×, C-051); a lista é relida e, com ela em dia, o card que de fato saiu da coleção continua virando vaga sem card (est #14);
//   3) o Salvar de uma aba que acabou de receber o card criado por outra pessoa manda a vaga AINDA ligada ao card (`_arvore` com o `modelo_id`).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};

const F = vi.hoisted(() => ({
  modelos: [] as any[],
  arvore: null as any,
  /** quantas vezes a leitura GRANDE de `modelos` (a lista de cards do Plan. Tecido) foi feita */
  getsModelos: 0,
  /** enquanto houver uma Promise aqui, a leitura da lista de cards fica PENDENTE (simula a lista ainda não relida) */
  gateModelos: null as Promise<void> | null,
  onMudanca: null as null | (() => void),
  rpcs: [] as { nome: string; args: any }[],
  toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

const SUBS = [{ id: "s1", nome: "Sub A", ordem: 0 }];
function dadosDe(tabela: string): unknown {
  switch (tabela) {
    case "colecoes": return { id: "c1", nome: "Verão", tipo: "orcamento", plan_rev: 1 };
    case "colecao_subcolecoes": return SUBS;
    case "modelos": return F.modelos;
    case "tenant_config": return {};
    default: return [];
  }
}
function cadeia(tabela: string | null, dados: () => unknown): any {
  let ehListaDeCards = false;
  const c: any = new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === "then") {
        return (res: any, rej?: any) => {
          const espera = tabela === "modelos" && ehListaDeCards && F.gateModelos ? F.gateModelos : Promise.resolve();
          if (tabela === "modelos" && ehListaDeCards) F.getsModelos++;
          return espera.then(() => ({ data: dados(), error: null })).then(res, rej);
        };
      }
      return (...args: unknown[]) => {
        if (prop === "select" && typeof args[0] === "string" && args[0].includes("modelo_grades(")) ehListaDeCards = true; // o select grande de `plan-tecido-modelos`
        return c;
      };
    },
  });
  return c;
}
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => cadeia(t, () => dadosDe(t)),
    rpc: (nome: string, args: any) =>
      cadeia(null, () => {
        F.rpcs.push({ nome, args });
        if (nome === "plan_tecido_arvore") return F.arvore;
        if (nome === "salvar_plan_tecido_cards") return { plan_rev: 2, arvore: F.arvore, pulados: [], avisos: [] };
        return nome === "modelo_mo_resumo" || nome === "custo_unitario_modelos" || nome === "avaliar_condicoes_kanban" ? {} : [];
      }),
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }), getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; }, unsubscribe() {} }),
    removeChannel() {},
  },
}));
vi.mock("sonner", () => ({ toast: F.toast }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: (p: any) => createElement("a", null, p.children),
  useNavigate: () => vi.fn(),
  useBlocker: () => ({ status: "idle" as const, proceed: vi.fn(), reset: vi.fn() }),
}));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1", useActiveTenant: () => ({ tenantId: "t1", resolvido: true, erro: false, tentarDeNovo: vi.fn() }) }));
vi.mock("@/hooks/useTenantModules", () => ({ useTenantModules: () => ({ isModuleEnabled: () => false, isFetched: true, pronto: true, isLoading: false, erro: false }) }));
vi.mock("@/hooks/useRequerModulo", () => ({ useRequerModulo: () => ({ ok: true, faltam: [], motivo: "" }) }));
vi.mock("@/hooks/useUiPrefs", async () => {
  const { useState } = await import("react");
  return { useUserPref: (_escopo: string, _tela: string, _chave: string, inicial: unknown) => useState(inicial) };
});
vi.mock("@/hooks/useFilterUsage", () => ({ useFilterUsage: () => ({ counts: {}, record: vi.fn() }) }));
// O hook de Realtime: guarda o `onMudancaServidor` que o Sheet entrega — o teste o chama como o canal faria ao receber o UPDATE de outra pessoa.
vi.mock("@/hooks/useColabRegistro", () => ({ useColabRegistro: (o: { onMudancaServidor: () => void }) => { F.onMudanca = o.onMudancaServidor; return { presentes: [] }; } }));
vi.mock("@/components/shared/ColabPresenceOverlay", () => ({ ColabPresenceOverlay: () => null }));
vi.mock("@/components/shared/CursoresDoRegistro", () => ({ CursoresDoRegistro: () => null }));   // as setas ao vivo (Deploy E) chamam `useAuth` e abrem canal de verdade; aqui só interessa a tela
vi.mock("@/components/plan-tecido/ResumoPanel", () => ({ ResumoPanel: () => null }));
vi.mock("@/components/plan-tecido/PlanTecidoDrawer", () => ({ PlanTecidoDrawer: () => null }));
vi.mock("@/components/plan-tecido/FazerPedidoWizard", () => ({ FazerPedidoWizard: () => null }));
vi.mock("@/components/plan-tecido/EditarMixDialog", () => ({ EditarMixDialog: () => null }));
vi.mock("@/components/plan-tecido/ReplicarCardsDialog", () => ({ ReplicarCardsDialog: () => null }));

// Card: nome + `data-saiu` (o selo "o card saiu desta coleção" sai quando `card_saiu`) + um botão que "edita" (chama `onChange` do Sheet).
vi.mock("@/components/plan-tecido/ModelCard", async () => {
  const { createElement: h } = await import("react");
  return {
    ModelCard: (p: any) => h("div", { "data-card": p.slot.modelo_id ?? p.slot.id, "data-saiu": String(!!p.slot.card_saiu) },
      p.slot.nome,
      h("button", { type: "button", "data-editar": p.slot.modelo_id ?? p.slot.id, onClick: () => p.onChange({ ...p.slot, nome: `${p.slot.nome}*` }) }, "editar")),
  };
});
vi.mock("@/components/plan-tecido/ModoPlanoView", async () => {
  const { createElement: h } = await import("react");
  const { achatarSlotsVisiveis } = await import("@/lib/plan-tecido/calc");
  return {
    ModoPlanoView: (p: any) => {
      const flat = achatarSlotsVisiveis(p.arvore, p.slotVisivel);
      return h("div", { "data-testid": "modo-plano" }, flat.map((f: any) => h("div", { key: f.slot.id ?? f.slot.modelo_id ?? `${f.li}-${f.sli}` }, p.renderCard(f.slot, f.li, f.sli, [], () => {}))));
    },
  };
});

import { PlanTecidoSheet } from "@/components/plan-tecido/PlanTecidoSheet";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const MALHA = { id: "art-malha", nome: "Malha" };
function modelo(id: string, nome: string, ref: string, sub: string) {
  return {
    id, created_at: `2026-01-0${id.length}T00:00:00Z`, ref, nome, versao: 1, origem: "interno", status_desenvolvimento: null,
    status_planejamento: null, ordem_criacao_enviada: false, subcolecao: sub, linha_id: null,
    markup_editado: null, preco_venda: null, categoria_principal_id: null, proporcoes: null, tamanho_tipo: null, lancado: false, enviado_cad: false,
    custo_fechado_em: null, fotos_modelo: null, croqui_url: null, desenho_tecnico_url: null, fotos_referencia: null,
    modelo_tecidos: [{ id: `mt-${id}`, tipo: "tecido", numero: 1, artigo_id: MALHA.id, consumo: 1, loss_percent: 0,
      artigo: { nome: MALHA.nome, unidade_medida: "metro", rendimento: 1, preco_por_metro: 1, categoria_tecido_id: null }, modelo_tecido_variantes: [] }],
    modelo_aviamentos: [], modelo_grades: [], custo_tecido_total: 0, custo_forro_total: 0, custo_entretela_total: 0, custo_aviamento_total: 0, cad: [], modelo_skus: [{ count: 0 }],
  };
}
const MODELOS = () => [modelo("m1", "Vestido Midi", "VM0001", "Sub A"), modelo("m2", "Blusa Malha", "BL0002", "Sub A")];
/** A vaga P (com materiais, por isso sobrevive ao merge) que a OUTRA pessoa transformou em card `mX`: a árvore SALVA já a liga a ele. */
const arvoreComCardNovo = () => ({
  colecao_id: "c1",
  subcolecoes: [{ id: "ps1", subcolecao_id: "s1", ordem: 0, linhas: [{ id: "ln1", linha_id: null, categoria_id: null, ordem: 0, slots: [
    { id: "slotP", modelo_id: "mX", slot_index: 0, nome: "Novo modelo (Plan. Tecido)", ref: null, materiais: [
      { artigo_id: MALHA.id, artigo_nome: MALHA.nome, tipo: "tecido", numero: 1, consumo: 1, loss_percent: 0, variantes: [] }] },
  ] }] }],
});

/** A mesma vaga P (com materiais) em estados do servidor: sem card (`modeloId` null) ou ligada ao card `mX`; `nome` muda a cada gravação alheia (é o que prova que ela NÃO foi desfeita). */
const arvoreComP = (modeloId: string | null, nome: string) => ({
  colecao_id: "c1",
  subcolecoes: [{ id: "ps1", subcolecao_id: "s1", ordem: 0, linhas: [{ id: "ln1", linha_id: null, categoria_id: null, ordem: 0, slots: [
    { id: "slot1", modelo_id: "m1", slot_index: 0, nome: "Vestido Midi", ref: "VM0001", materiais: [] },
    { id: "slot2", modelo_id: "m2", slot_index: 1, nome: "Blusa Malha", ref: "BL0002", materiais: [] },
    { id: "slotP", modelo_id: modeloId, slot_index: 2, nome, ref: null, materiais: [
      { artigo_id: MALHA.id, artigo_nome: MALHA.nome, tipo: "tecido", numero: 1, consumo: 1, loss_percent: 0, variantes: [] }] },
  ] }] }],
});

const limparBody = () => { while (document.body.firstChild) document.body.removeChild(document.body.firstChild); };
let root: Root | null = null;
let host: HTMLElement | null = null;
let qc: QueryClient;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const flush = (ms = 30) => act(async () => { await sleep(ms); });
async function esperar(cond: () => unknown, ms = 2000) {
  const fim = Date.now() + ms;
  while (!cond() && Date.now() < fim) await flush(10);
}
async function montar() {
  F.modelos = MODELOS();
  F.arvore = null;
  F.getsModelos = 0;
  F.gateModelos = null;
  F.rpcs = [];
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(PlanTecidoSheet, { colecaoId: "c1", onClose: vi.fn(), onSubChange: vi.fn() }))); });
  for (let i = 0; i < 60 && !/Sub A/.test(document.body.textContent ?? ""); i++) await flush(30);
}
const doc = () => document.body;
async function abrirSubA() {
  const btn = Array.from(doc().querySelectorAll("button")).find((b) => b.textContent?.includes("Sub A") && b.className.includes("flex-col")) as HTMLElement;
  expect(btn, "card da subcoleção Sub A").toBeTruthy();
  await act(async () => { btn.click(); });
  await flush();
}
const cardDe = (id: string) => doc().querySelector(`[data-card="${id}"]`) as HTMLElement | null;
const cardsNoPlano = () => Array.from(doc().querySelectorAll("[data-card]")).map((e) => e.getAttribute("data-card"));
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((r) => { resolve = r; }); return { promise, resolve }; };

beforeEach(() => { F.onMudanca = null; F.toast.info.mockClear(); F.toast.error.mockClear(); limparBody(); });
afterEach(async () => { await act(async () => { root?.unmount(); }); root = null; host?.remove(); host = null; limparBody(); });

describe("PlanTecidoSheet — Realtime e a lista de cards (C-050 / C-051)", () => {
  it("o aviso do Realtime recarrega a LISTA DE CARDS (não só a árvore) e o card que a outra pessoa criou aparece LIGADO, sem o selo 'o card saiu'", async () => {
    await montar();
    await abrirSubA();
    expect(cardsNoPlano()).toEqual(expect.arrayContaining(["m1", "m2"]));
    expect(cardDe("mX")).toBeNull();
    expect(F.onMudanca, "o Sheet entrega o onMudancaServidor ao useColabRegistro").toBeTruthy();
    const antes = F.getsModelos;
    // a OUTRA pessoa cria o card mX na vaga P e salva: o servidor passa a servir a árvore com a vaga ligada E a lista com o card
    F.modelos = [...MODELOS(), modelo("mX", "Novo modelo (Plan. Tecido)", "NM0003", "Sub A")];
    F.arvore = arvoreComCardNovo();
    await act(async () => { F.onMudanca!(); });
    await esperar(() => F.getsModelos > antes && cardDe("mX"));
    expect(F.getsModelos, "a lista de cards foi lida de novo").toBeGreaterThan(antes);
    expect(cardDe("mX"), "o card novo aparece").toBeTruthy();
    expect(cardDe("mX")!.getAttribute("data-saiu")).toBe("false");
    expect(doc().querySelector('[data-saiu="true"]')).toBeNull(); // nenhuma vaga marcada "o card saiu"
  });

  it("árvore mais NOVA que a lista (a lista ainda não foi relida): o card desconhecido segue LIGADO na vaga — não vira 'o card saiu'; a lista é relida e, em dia, o card que de fato saiu da coleção vira vaga sem card (est #14)", async () => {
    await montar();
    await abrirSubA();
    // só a ÁRVORE é relida (o aviso antigo do Realtime) e a leitura da lista fica pendente: a árvore salva liga a vaga ao card mX que a lista não traz
    const gate = deferred();
    F.gateModelos = gate.promise;
    F.arvore = arvoreComCardNovo();
    await act(async () => { await qc.invalidateQueries({ queryKey: ["plan-tecido-arvore", "c1"] }); });
    await esperar(() => cardDe("mX"));
    expect(cardDe("mX"), "a vaga continua ligada ao card mX").toBeTruthy();
    expect(cardDe("mX")!.getAttribute("data-saiu")).toBe("false");
    expect(doc().querySelector('[data-saiu="true"]')).toBeNull();
    // a lista chega SEM o mX (ele de fato não está mais na coleção): agora ela está em dia e o "saiu" vale
    await act(async () => { gate.resolve(); });
    await esperar(() => doc().querySelector('[data-saiu="true"]'));
    const saiu = doc().querySelector('[data-saiu="true"]') as HTMLElement | null;
    expect(saiu, "com a lista em dia o card que saiu vira vaga sem card").toBeTruthy();
    expect(saiu!.getAttribute("data-card")).toBe("slotP"); // sem modelo_id: o dublê mostra o id da vaga
  });

  it("Salvar de uma aba que recebeu o card criado por outra pessoa SÓ pela árvore (a lista de cards ainda velha): a vaga vai ao banco AINDA ligada ao card (`modelo_id` no `_arvore`), não NULL", async () => {
    await montar();
    await abrirSubA();
    // o servidor já tem o card mX na lista e na árvore; a aba só relê a ÁRVORE (como o aviso antigo do Realtime) — a lista dela, no cache, é a de antes
    F.modelos = [...MODELOS(), modelo("mX", "Novo modelo (Plan. Tecido)", "NM0003", "Sub A")];
    F.arvore = arvoreComCardNovo();
    await act(async () => { await qc.invalidateQueries({ queryKey: ["plan-tecido-arvore", "c1"] }); });
    await flush(150);
    // a pessoa mexe em OUTRA vaga (m1) e salva
    await act(async () => { (doc().querySelector('[data-editar="m1"]') as HTMLElement).click(); });
    await flush();
    const salvar = Array.from(doc().querySelectorAll("button")).find((b) => b.textContent?.trim() === "Salvar" && !(b as HTMLButtonElement).disabled) as HTMLButtonElement | undefined;
    expect(salvar, "botão Salvar habilitado").toBeTruthy();
    await act(async () => { salvar!.click(); });
    await esperar(() => F.rpcs.some((r) => r.nome === "salvar_plan_tecido_cards"));
    const chamada = F.rpcs.find((r) => r.nome === "salvar_plan_tecido_cards");
    expect(chamada, "o Salvar único foi chamado").toBeTruthy();
    const slots = (chamada!.args._arvore.subcolecoes as any[]).flatMap((s) => s.linhas.flatMap((l: any) => l.slots));
    const p = slots.find((s: any) => s.id === "slotP");
    expect(p, "a vaga P vai no payload").toBeTruthy();
    expect(p.modelo_id).toBe("mX");
    expect(p.card_saiu).toBeFalsy();
  });
  it("I-1 (re-revisão): aba com RASCUNHO recebe 2 gravações alheias seguidas (a 1ª mexe num card e muda a lista; a 2ª cria o card na vaga P): a árvore nova é MESCLADA nas duas — o Salvar não desfaz a 2ª gravação e P vai ligada ao card", async () => {
    await montar();
    F.arvore = arvoreComP(null, "Vaga P"); // a vaga P ainda SEM card, salva
    await act(async () => { await qc.invalidateQueries({ queryKey: ["plan-tecido-arvore", "c1"] }); });
    await abrirSubA();
    await esperar(() => cardDe("slotP"));
    expect(cardDe("slotP"), "a vaga P (sem card) aparece").toBeTruthy();
    // A edita a vaga m1 e NÃO salva (rascunho aberto)
    await act(async () => { (doc().querySelector('[data-editar="m1"]') as HTMLElement).click(); });
    await flush();
    // gravação alheia nº 1: B edita um card (a lista de cards muda de verdade) e a vaga P
    const gets0 = F.getsModelos;
    F.modelos = [modelo("m1", "Vestido Midi", "VM0001", "Sub A"), { ...modelo("m2", "Blusa Malha", "BL0002", "Sub A"), nome: "Blusa Malha B1" }];
    F.arvore = arvoreComP(null, "Vaga P (B1)");
    await act(async () => { F.onMudanca!(); });
    await esperar(() => F.getsModelos > gets0 && /Vaga P \(B1\)/.test(doc().textContent ?? ""));
    await flush(100);
    // gravação alheia nº 2: B cria o card mX na vaga P (árvore E lista novas chegam juntas pelo aviso)
    const gets1 = F.getsModelos;
    F.modelos = [...F.modelos, modelo("mX", "Novo modelo (Plan. Tecido)", "NM0003", "Sub A")];
    F.arvore = arvoreComP("mX", "Novo modelo (B2)");
    await act(async () => { F.onMudanca!(); });
    await esperar(() => F.getsModelos > gets1);
    await flush(200);
    // A salva o rascunho
    const salvar = Array.from(doc().querySelectorAll("button")).find((b) => b.textContent?.trim() === "Salvar" && !(b as HTMLButtonElement).disabled) as HTMLButtonElement | undefined;
    expect(salvar, "botão Salvar habilitado (sem conflito pendente)").toBeTruthy();
    await act(async () => { salvar!.click(); });
    await esperar(() => F.rpcs.some((r) => r.nome === "salvar_plan_tecido_cards"));
    const chamada = F.rpcs.find((r) => r.nome === "salvar_plan_tecido_cards");
    expect(chamada, "o Salvar único foi chamado").toBeTruthy();
    const slots = (chamada!.args._arvore.subcolecoes as any[]).flatMap((s) => s.linhas.flatMap((l: any) => l.slots));
    const p = slots.find((s: any) => s.id === "slotP");
    expect(p, "a vaga P vai no payload").toBeTruthy();
    expect(p.modelo_id, "o vínculo vaga↔card criado pela outra pessoa continua").toBe("mX");
    expect(p.nome, "a 2ª gravação alheia não é desfeita").toBe("Novo modelo (B2)");
    expect(p.card_saiu).toBeFalsy();
  });
});
