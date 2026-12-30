// @vitest-environment happy-dom
// Lupa do Plan. Tecido (T10) — render REAL do `PlanTecidoSheet` (react-dom + happy-dom, Radix de verdade) com o servidor, o
// Modo Plano e o card trocados por dublês: o que se confere é a ORQUESTRAÇÃO do foco (lupa → troca de sub guardada → filtros
// soltos → faixa aberta → destaque rearmável) e o deep-link `?focoModelo=` da OC, que passou a usar o MESMO mecanismo.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};

const F = vi.hoisted(() => ({
  modelos: [] as any[],
  plano: { props: null as any, renders: [] as { foco: string | null; seq: number | undefined; recolhidos: string[] }[] },
  toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

// ── Servidor: qualquer cadeia `.from(t).select().eq()...` resolve `{ data, error: null }` com o dado da tabela ──────────────
const SUBS = [{ id: "s1", nome: "Sub A", ordem: 0 }, { id: "s2", nome: "Sub B", ordem: 1 }];
function dadosDe(tabela: string): unknown {
  switch (tabela) {
    case "colecoes": return { id: "c1", nome: "Verão", tipo: "orcamento", plan_rev: 1 };
    case "colecao_subcolecoes": return SUBS;
    case "modelos": return F.modelos;
    case "tenant_config": return {};
    default: return [];
  }
}
function cadeia(dados: () => unknown): any {
  const c: any = new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === "then") return (res: any, rej?: any) => Promise.resolve({ data: dados(), error: null }).then(res, rej);
      return () => c;
    },
  });
  return c;
}
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => cadeia(() => dadosDe(t)),
    rpc: (nome: string) => cadeia(() => (nome === "plan_tecido_arvore" ? null : nome === "modelo_mo_resumo" || nome === "custo_unitario_modelos" || nome === "avaliar_condicoes_kanban" ? {} : [])),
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
// Preferências de UI por usuário (banco) viram estado local — o que importa aqui não é persistir.
vi.mock("@/hooks/useUiPrefs", async () => {
  const { useState } = await import("react");
  return { useUserPref: (_escopo: string, _tela: string, _chave: string, inicial: unknown) => useState(inicial) };
});
vi.mock("@/hooks/useFilterUsage", () => ({ useFilterUsage: () => ({ counts: {}, record: vi.fn() }) }));
vi.mock("@/hooks/useColabRegistro", () => ({ useColabRegistro: () => ({ presentes: [] }) }));
vi.mock("@/components/shared/ColabPresenceOverlay", () => ({ ColabPresenceOverlay: () => null }));
vi.mock("@/components/shared/CursoresDoRegistro", () => ({ CursoresDoRegistro: () => null }));   // as setas ao vivo (Deploy E) chamam `useAuth` e abrem canal de verdade; aqui só interessa a tela
vi.mock("@/components/plan-tecido/ResumoPanel", () => ({ ResumoPanel: () => null }));
vi.mock("@/components/plan-tecido/PlanTecidoDrawer", () => ({ PlanTecidoDrawer: () => null }));
vi.mock("@/components/plan-tecido/FazerPedidoWizard", () => ({ FazerPedidoWizard: () => null }));
vi.mock("@/components/plan-tecido/EditarMixDialog", () => ({ EditarMixDialog: () => null }));
vi.mock("@/components/plan-tecido/ReplicarCardsDialog", () => ({ ReplicarCardsDialog: () => null }));

// Card: nome + um botão que "edita" (chama `onChange` do Sheet) — é o jeito de sujar o plano sem montar o ModelCard de verdade.
vi.mock("@/components/plan-tecido/ModelCard", async () => {
  const { createElement: h } = await import("react");
  return {
    ModelCard: (p: any) => h("div", { "data-card": p.slot.modelo_id ?? p.slot.id },
      p.slot.nome,
      h("button", { type: "button", "data-editar": p.slot.modelo_id, onClick: () => p.onChange({ ...p.slot, nome: `${p.slot.nome}*` }) }, "editar"),
      h("button", { type: "button", "data-sel": p.slot.modelo_id, onClick: () => p.onToggleSelect() }, "selecionar")),
  };
});
// Modo Plano: registra as props que o Sheet entrega (é o contrato da tarefa) e desenha um card por slot visível.
vi.mock("@/components/plan-tecido/ModoPlanoView", async () => {
  const { createElement: h } = await import("react");
  const { achatarSlotsVisiveis } = await import("@/lib/plan-tecido/calc");
  const nomeFaixa = (s: any) => s.materiais.find((m: any) => m.tipo === "tecido" && m.artigo_id)?.artigo_nome ?? "Sem tecido";
  return {
    ModoPlanoView: (p: any) => {
      F.plano.props = p;
      F.plano.renders.push({ foco: p.focoDestaque ?? null, seq: p.focoSeq, recolhidos: [...p.recolhidos] });
      const flat = achatarSlotsVisiveis(p.arvore, p.slotVisivel);
      const faixas = [...new Set(flat.map((f: any) => nomeFaixa(f.slot)))];
      return h("div", { "data-testid": "modo-plano" },
        faixas.map((n: any) => h("button", { key: n, type: "button", "data-faixa": n, onClick: () => p.onToggleRecolhido(n) }, `faixa ${n}`)),
        flat.map((f: any) => h("div", { key: f.slot.modelo_id ?? `${f.li}-${f.sli}` }, p.renderCard(f.slot, f.li, f.sli, [], () => {}))));
    },
  };
});

import { PlanTecidoSheet } from "@/components/plan-tecido/PlanTecidoSheet";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const MALHA = { id: "art-malha", nome: "Malha" };
const CREPE = { id: "art-crepe", nome: "Crepe" };
function modelo(id: string, nome: string, ref: string, sub: string, tecido: { id: string; nome: string }, extra: { reprovado?: boolean; linha_id?: string } = {}) {
  return {
    id, created_at: `2026-01-0${id.length}T00:00:00Z`, ref, nome, versao: 1, origem: "interno", status_desenvolvimento: null,
    status_planejamento: extra.reprovado ? "reprovado" : null, ordem_criacao_enviada: false, subcolecao: sub, linha_id: extra.linha_id ?? null,
    markup_editado: null, preco_venda: null, categoria_principal_id: null, proporcoes: null, tamanho_tipo: null, lancado: false, enviado_cad: false,
    custo_fechado_em: null, fotos_modelo: null, croqui_url: null, desenho_tecnico_url: null, fotos_referencia: null,
    modelo_tecidos: [{ id: `mt-${id}`, tipo: "tecido", numero: 1, artigo_id: tecido.id, consumo: 1, loss_percent: 0,
      artigo: { nome: tecido.nome, unidade_medida: "metro", rendimento: 1, preco_por_metro: 1, categoria_tecido_id: null }, modelo_tecido_variantes: [] }],
    modelo_aviamentos: [], modelo_grades: [], custo_tecido_total: 0, custo_forro_total: 0, custo_entretela_total: 0, custo_aviamento_total: 0, cad: [], modelo_skus: [{ count: 0 }],
  };
}
const MODELOS = () => [
  modelo("m1", "Vestido Midi", "VM0001", "Sub A", MALHA),
  modelo("m2", "Blusa Crepe", "BL0002", "Sub A", CREPE),
  modelo("m3", "Calça Reta", "CR0003", "Sub B", MALHA),
  modelo("m4", "Saia Antiga", "SA0004", "Sub A", MALHA, { reprovado: true }),
];

const limparBody = () => { while (document.body.firstChild) document.body.removeChild(document.body.firstChild); };
let root: Root | null = null;
let host: HTMLElement | null = null;
let qc: QueryClient;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const flush = (ms = 30) => act(async () => { if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(ms); else await sleep(ms); });

/** Espera (sem depender de um sleep fixo — a máquina de teste pode estar carregada) até a condição valer. */
async function esperar(cond: () => unknown, ms = 1500) {
  const fim = Date.now() + ms;
  while (!cond() && Date.now() < fim) await flush(10);
}

async function montar(props: Partial<Parameters<typeof PlanTecidoSheet>[0]> = {}) {
  F.modelos = MODELOS();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const onSubChange = props.onSubChange ?? vi.fn();
  const onClose = vi.fn();
  const el = (p: typeof props) => createElement(QueryClientProvider, { client: qc }, createElement(PlanTecidoSheet, { colecaoId: "c1", onClose, ...p, onSubChange }));
  await act(async () => { root!.render(el(props)); });
  for (let i = 0; i < 60 && !/Sub [AB]/.test(document.body.textContent ?? ""); i++) await flush(30);
  return { onSubChange, onClose, rerender: (p: typeof props) => act(async () => { root!.render(el(p)); }) };
}
const doc = () => document.body;
async function abrirSub(nome: string) {
  const btn = Array.from(doc().querySelectorAll("button")).find((b) => b.textContent?.includes(nome) && b.className.includes("flex-col")) as HTMLElement;
  expect(btn, `card da subcoleção ${nome}`).toBeTruthy();
  await act(async () => { btn.click(); });
  await flush();
}
const planoVisivel = () => !!doc().querySelector('[data-testid="modo-plano"]');
const cardsNoPlano = () => Array.from(doc().querySelectorAll("[data-card]")).map((e) => e.getAttribute("data-card"));
const lupaBtn = () => doc().querySelector('button[aria-label="Localizar produto"]') as HTMLButtonElement;
async function escolherNaLupa(id: string, termo = "") {
  await act(async () => { lupaBtn().click(); });
  await esperar(() => document.querySelector("[cmdk-input]"));
  if (termo) {
    const input = document.querySelector("[cmdk-input]") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, termo);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  await esperar(() => document.querySelector(`[cmdk-item][data-id="${id}"]`));
  const item = document.querySelector(`[cmdk-item][data-id="${id}"]`) as HTMLElement;
  expect(item, `resultado ${id} na lupa`).toBeTruthy();
  await act(async () => { item.click(); });
  await flush();
}
const ultimo = () => F.plano.renders[F.plano.renders.length - 1];
const dialogoDescartar = () => Array.from(document.querySelectorAll('[role="alertdialog"]')).find((d) => d.textContent?.includes("Descartar alterações?")) as HTMLElement | undefined;
const sujarPlano = async (id: string) => { await act(async () => { (doc().querySelector(`[data-editar="${id}"]`) as HTMLElement).click(); }); await flush(); };

beforeEach(() => { F.plano.props = null; F.plano.renders = []; F.toast.info.mockClear(); limparBody(); });
afterEach(async () => { await act(async () => { root?.unmount(); }); root = null; host?.remove(); host = null; limparBody(); });

const botoes = (rotulo: string) => Array.from(doc().querySelectorAll("button")).filter((b) => b.textContent?.trim() === rotulo) as HTMLButtonElement[];
const clicarBotao = async (rotulo: string) => { const b = botoes(rotulo)[0]; expect(b, `botão "${rotulo}"`).toBeTruthy(); await act(async () => { b.click(); }); await flush(); };
// O AlertDialog fica em portal; "Descartar"/"Continuar editando" são os botões dele.
const botaoDoDialogo = (rotulo: string) => Array.from(dialogoDescartar()!.querySelectorAll("button")).find((b) => b.textContent?.trim() === rotulo) as HTMLButtonElement;

describe("PlanTecidoSheet — lupa de produto (T10)", () => {
  it("a lupa aparece só dentro do canvas (não na etapa das subcoleções) e lista os cards da COLEÇÃO inteira (as 2 subs)", async () => {
    await montar();
    expect(lupaBtn()).toBeNull();
    await abrirSub("Sub A");
    expect(planoVisivel()).toBe(true);
    expect(lupaBtn()).toBeTruthy();
    await act(async () => { lupaBtn().click(); });
    await flush(10);
    const ids = Array.from(document.querySelectorAll("[cmdk-item]")).map((e) => e.getAttribute("data-id"));
    expect(ids).toEqual(["m1", "m2", "m4", "m3"].sort((a, b) => ids.indexOf(a) - ids.indexOf(b))); // mesmos itens (a ordem é a da árvore)
    expect(new Set(ids)).toEqual(new Set(["m1", "m2", "m3", "m4"]));
  });

  it("escolher um card da MESMA sub: o Modo Plano recebe focoDestaque = modelo_id (sem trocar de sub, sem avisar nada)", async () => {
    const t = await montar();
    await abrirSub("Sub A");
    t.onSubChange.mockClear();
    expect(ultimo().foco).toBeNull();
    await escolherNaLupa("m1");
    expect(ultimo().foco).toBe("m1");
    expect(t.onSubChange).not.toHaveBeenCalled();     // continua na Sub A
    expect(F.toast.info).not.toHaveBeenCalled();      // nenhum filtro escondia o card → nada solto, nada avisado
    expect(cardsNoPlano()).toEqual(expect.arrayContaining(["m1", "m2"]));
  });

  it("escolher o MESMO card 2× seguidas rearma: o focoSeq sobe (o Modo Plano rola e destaca de novo)", async () => {
    await montar();
    await abrirSub("Sub A");
    await escolherNaLupa("m1");
    const seq1 = ultimo().seq!;
    expect(ultimo().foco).toBe("m1");
    await escolherNaLupa("m1");
    expect(ultimo().foco).toBe("m1");
    expect(ultimo().seq!).toBeGreaterThan(seq1);
    await escolherNaLupa("m1");
    expect(ultimo().seq!).toBeGreaterThan(seq1 + 1);
  });

  it("card REPROVADO escondido pelo filtro padrão: o filtro de Status vira 'Todos' e o toast diz qual foi solto", async () => {
    await montar();
    await abrirSub("Sub A");
    expect(cardsNoPlano()).not.toContain("m4");       // 'Todos menos reprovado' é o padrão: o reprovado não aparece
    await escolherNaLupa("m4", "saia");
    expect(F.toast.info).toHaveBeenCalledTimes(1);
    expect(F.toast.info.mock.calls[0][0]).toBe("Filtro de Status solto para mostrar o card");
    expect(cardsNoPlano()).toContain("m4");           // agora aparece
    expect(ultimo().foco).toBe("m4");
  });

  it("só solta o que esconde: card que já aparece não mexe no filtro de Status (reprovado segue escondido)", async () => {
    await montar();
    await abrirSub("Sub A");
    await escolherNaLupa("m1");
    expect(cardsNoPlano()).not.toContain("m4");       // o filtro NÃO foi solto à toa
  });

  it("ao soltar um filtro a SELEÇÃO é limpa (ações em massa casam por chave na árvore completa); sem soltar nada ela fica", async () => {
    await montar();
    await abrirSub("Sub A");
    await act(async () => { (doc().querySelector('[data-sel="m1"]') as HTMLElement).click(); });
    await flush();
    expect(doc().textContent).toContain("1 selecionado(s)");
    await escolherNaLupa("m2");                        // nada escondia → a seleção continua
    expect(doc().textContent).toContain("1 selecionado(s)");
    await escolherNaLupa("m4", "saia");                // o filtro de Status foi solto → seleção zerada
    expect(doc().textContent).not.toContain("selecionado(s)");
  });

  it("card numa faixa RECOLHIDA: a faixa abre (as outras recolhem — comportamento do deep-link de sempre)", async () => {
    await montar();
    await abrirSub("Sub A");
    await clicarBotao("faixa Crepe");                  // a pessoa recolheu a faixa do Crepe
    expect(ultimo().recolhidos).toEqual(["Crepe"]);
    await escolherNaLupa("m2");                        // Blusa Crepe está nela
    expect(ultimo().recolhidos).not.toContain("Crepe");
    expect(ultimo().recolhidos).toEqual(["Malha"]);    // só a do alvo fica aberta
    expect(ultimo().foco).toBe("m2");
  });

  it("card de OUTRA sub com o plano LIMPO: troca pelo caminho guardado (sem perguntar), avisa a URL e destaca", async () => {
    const t = await montar();
    await abrirSub("Sub A");
    t.onSubChange.mockClear();
    await escolherNaLupa("m3");
    expect(dialogoDescartar()).toBeUndefined();
    expect(t.onSubChange).toHaveBeenCalledWith("s2");
    expect(cardsNoPlano()).toEqual(["m3"]);            // agora na Sub B
    expect(ultimo().foco).toBe("m3");
  });

  it("card de OUTRA sub com o plano SUJO: aparece 'Descartar alterações?' e SÓ DEPOIS de descartar troca e destaca", async () => {
    const t = await montar();
    await abrirSub("Sub A");
    await sujarPlano("m1");
    t.onSubChange.mockClear();
    await escolherNaLupa("m3");
    expect(dialogoDescartar()).toBeTruthy();
    // enquanto a pergunta está aberta: nada mudou
    expect(cardsNoPlano()).toContain("m1");
    expect(cardsNoPlano()).not.toContain("m3");
    expect(t.onSubChange).not.toHaveBeenCalled();
    expect(ultimo().foco).toBeNull();
    await act(async () => { botaoDoDialogo("Descartar").click(); });
    await esperar(() => cardsNoPlano().includes("m3"));
    expect(cardsNoPlano()).toEqual(["m3"]);
    expect(t.onSubChange).toHaveBeenCalledWith("s2");
    expect(ultimo().foco).toBe("m3");
  });

  it("plano SUJO e a pessoa mantém a edição: não troca, não destaca e NÃO deixa pedido pendurado", async () => {
    const t = await montar();
    await abrirSub("Sub A");
    await sujarPlano("m1");
    t.onSubChange.mockClear();
    await escolherNaLupa("m3");
    expect(dialogoDescartar()).toBeTruthy();
    await act(async () => { botaoDoDialogo("Continuar editando").click(); });
    await flush();
    expect(dialogoDescartar()).toBeUndefined();
    expect(cardsNoPlano()).toContain("m1");
    expect(cardsNoPlano()).not.toContain("m3");
    expect(t.onSubChange).not.toHaveBeenCalled();
    expect(ultimo().foco).toBeNull();
    await flush(50);
    expect(ultimo().foco).toBeNull();                  // nada dispara depois
  });

  it("o destaque dura 10 s e o MESMO card pedido de novo renova o prazo", async () => {
    await montar();
    await abrirSub("Sub A");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await escolherNaLupa("m1");
      expect(ultimo().foco).toBe("m1");
      await flush(6000);
      expect(ultimo().foco).toBe("m1");
      await escolherNaLupa("m1");                      // 6 s depois: renova
      await flush(6000);
      expect(ultimo().foco).toBe("m1");                // 12 s do 1º pedido, mas só 6 s do 2º
      await flush(5000);
      expect(ultimo().foco).toBeNull();
    } finally { vi.useRealTimers(); }
  });
});

describe("PlanTecidoSheet — deep-link ?focoModelo= (dialog da OC) usa o MESMO mecanismo", () => {
  it("abrindo já com o foco: vai para a sub do modelo, liga o Modo Plano, destaca e CONSOME o foco da URL (a sub fica)", async () => {
    const t = await montar({ subInicial: "s2", modoInicial: "plano", focoModelo: "m3" });
    await esperar(planoVisivel);
    expect(planoVisivel()).toBe(true);
    expect(cardsNoPlano()).toEqual(["m3"]);
    expect(ultimo().foco).toBe("m3");
    expect(t.onSubChange).toHaveBeenCalledWith("s2");
  });

  it("o `?sub=` da URL faltando ou discordando não impede: o foco vai para a sub em que o modelo REALMENTE está", async () => {
    await montar({ subInicial: "s1", focoModelo: "m3" });
    await esperar(planoVisivel);
    expect(cardsNoPlano()).toEqual(["m3"]);
    expect(ultimo().foco).toBe("m3");
  });

  it("o MESMO link da OC clicado de novo (a URL perdeu o foco e ele voltou) rearma: focoSeq sobe", async () => {
    const t = await montar({ subInicial: "s2", focoModelo: "m3" });
    await esperar(planoVisivel);
    const seq1 = ultimo().seq!;
    await t.rerender({ subInicial: "s2" });            // o Sheet limpou ?focoModelo= (consumido)
    await t.rerender({ subInicial: "s2", focoModelo: "m3" }); // a pessoa clica no mesmo link da OC
    await flush();
    expect(ultimo().foco).toBe("m3");
    expect(ultimo().seq!).toBeGreaterThan(seq1);
  });

  it("outro modelo, em outra sub, com o Sheet já aberto: troca de sub e destaca o novo", async () => {
    const t = await montar({ subInicial: "s2", focoModelo: "m3" });
    await esperar(planoVisivel);
    await t.rerender({ subInicial: "s2" });
    await t.rerender({ subInicial: "s1", focoModelo: "m2" });
    await flush();
    expect(ultimo().foco).toBe("m2");
    expect(cardsNoPlano()).toEqual(expect.arrayContaining(["m1", "m2"]));
    expect(cardsNoPlano()).not.toContain("m3");
  });

  it("modelo reprovado no deep-link também solta o filtro e avisa (antes ficava calado: o foco era 'aplicado' e nada aparecia)", async () => {
    await montar({ subInicial: "s1", focoModelo: "m4" });
    await esperar(planoVisivel);
    expect(cardsNoPlano()).toContain("m4");
    expect(ultimo().foco).toBe("m4");
    expect(F.toast.info).toHaveBeenCalledWith("Filtro de Status solto para mostrar o card");
  });

  it("M2 — modelo que NÃO está na árvore (apagado, de outra coleção, comprado): avisa com toast.warning (como o PA/PI), consome o foco da URL (mantém a sub) e não fica pendurado", async () => {
    F.toast.warning.mockClear();
    const t = await montar({ subInicial: "s2", focoModelo: "m-fantasma" });
    await esperar(() => F.toast.warning.mock.calls.length > 0);
    expect(F.toast.warning).toHaveBeenCalledTimes(1);
    expect(F.toast.warning).toHaveBeenCalledWith("Este produto não está mais nesta coleção.");
    expect(t.onSubChange).toHaveBeenCalledWith("s2");           // limpa ?focoModelo=&modo= e MANTÉM o ?sub= (null derrubaria a sub)
    expect(ultimo()?.foco ?? null).toBeNull();                  // nenhum destaque aplicado
    expect(cardsNoPlano()).not.toContain("m-fantasma");
    // re-render com as MESMAS props (a árvore re-semeia, etc.) não avisa de novo: o foco já foi consumido
    await t.rerender({ subInicial: "s2", focoModelo: "m-fantasma" });
    await flush(60);
    expect(F.toast.warning).toHaveBeenCalledTimes(1);
    // a URL perdeu o foco e a pessoa clica no MESMO link da OC de novo: avisa de novo (rearma como o foco normal)
    await t.rerender({ subInicial: "s2" });
    await t.rerender({ subInicial: "s2", focoModelo: "m-fantasma" });
    await flush(60);
    expect(F.toast.warning).toHaveBeenCalledTimes(2);
  });

  it("M2 — trocar ?colecao= com o Sheet aberto: a árvore da coleção ANTERIOR não gera aviso falso; o foco vale na árvore da coleção nova (a guarda `arvore.colecao_id`)", async () => {
    F.toast.warning.mockClear();
    const t = await montar({ colecaoId: "c1", subInicial: "s2", modoInicial: "plano" });
    await esperar(planoVisivel);
    expect(F.plano.props.arvore.colecao_id).toBe("c1"); // a árvore carrega o id da coleção (é o que a guarda compara)
    // a coleção nova tem um modelo (m9, na Sub B) que a anterior NÃO tinha; o Sheet não remonta
    F.modelos = [...MODELOS(), modelo("m9", "Colete Novo", "CN0009", "Sub B", MALHA)];
    await t.rerender({ colecaoId: "c2", subInicial: "s2", modoInicial: "plano", focoModelo: "m9" });
    await esperar(() => ultimo()?.foco === "m9");
    expect(F.toast.warning).not.toHaveBeenCalled();   // sem a guarda, a árvore velha (sem m9) avisava "não está mais nesta coleção" e consumia o foco
    expect(ultimo().foco).toBe("m9");
    expect(cardsNoPlano()).toContain("m9");
  });

  it("M2 — modelo que ESTÁ na árvore não avisa nada (o caminho de sempre segue calado de aviso)", async () => {
    F.toast.warning.mockClear();
    await montar({ subInicial: "s2", focoModelo: "m3" });
    await esperar(planoVisivel);
    expect(ultimo().foco).toBe("m3");
    expect(F.toast.warning).not.toHaveBeenCalled();
  });

  it("deep-link com o plano SUJO troca de sub sem perguntar (sempre foi assim: nada é descartado)", async () => {
    const t = await montar();
    await abrirSub("Sub A");
    await sujarPlano("m1");
    await t.rerender({ focoModelo: "m3" });
    await flush();
    expect(dialogoDescartar()).toBeUndefined();
    expect(ultimo().foco).toBe("m3");
    expect(cardsNoPlano()).toEqual(["m3"]);
  });
});
