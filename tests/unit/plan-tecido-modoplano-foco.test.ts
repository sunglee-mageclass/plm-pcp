// @vitest-environment happy-dom
// Modo Plano (T10): o ANEL e o SCROLL do foco. Render REAL do `ModoPlanoView` (o Sheet é que decide o foco; aqui se confere o
// que a view faz com ele): o destaque vale para o card (`modelo_id`) E para a vaga sem card ("vaga:<id>"); e o scroll roda UMA vez
// por pedido — mas roda DE NOVO quando o `focoSeq` sobe (escolher o MESMO card 2× seguidas na lupa), o que o antigo "uma vez só" não fazia.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PtArvore, PtSlot } from "@/lib/plan-tecido/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

function cadeia(): any {
  const c: any = new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === "then") return (res: any, rej?: any) => Promise.resolve({ data: [], error: null }).then(res, rej);
      return () => c;
    },
  });
  return c;
}
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => cadeia(), rpc: () => cadeia(), auth: { getUser: async () => ({ data: { user: null } }) }, channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {} },
}));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn(), Link: (p: any) => createElement("a", null, p.children) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1", useActiveTenant: () => ({ tenantId: "t1", resolvido: true, erro: false, tentarDeNovo: vi.fn() }) }));

import { ModoPlanoView } from "@/components/plan-tecido/ModoPlanoView";

const mat = (nome: string) => ({ tipo: "tecido", numero: 1, artigo_id: `art-${nome}`, artigo_nome: nome, consumo: 1, loss_percent: 0, ordem: 0, variantes: [] }) as any;
const card = (id: string, nome: string, tecido: string): PtSlot => ({ id: `sl-${id}`, modelo_id: id, nome, ref: `REF-${id}`, materiais: [mat(tecido)] }) as PtSlot;
const vaga = (id: string, nome: string, tecido: string): PtSlot => ({ id, modelo_id: null, nome, materiais: [mat(tecido)] }) as PtSlot;
const ARVORE: PtArvore = {
  colecao_id: "c1",
  subcolecoes: [{ subcolecao_id: "s1", ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots: [card("m1", "Vestido", "Malha"), card("m2", "Blusa", "Crepe"), vaga("v9", "Saia plissada", "Crepe")] }] }],
};

let root: Root | null = null;
let host: HTMLElement | null = null;
const scrolls: Element[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const limpar = () => { while (document.body.firstChild) document.body.removeChild(document.body.firstChild); };

function el(props: { focoDestaque?: string | null; focoSeq?: number; recolhidos?: string[] }) {
  return createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
    createElement(ModoPlanoView, {
      arvore: ARVORE, colecaoId: "c1", recolhidos: new Set(props.recolhidos ?? []), onToggleRecolhido: () => {},
      renderCard: (slot: PtSlot) => createElement("span", { "data-card": slot.modelo_id ?? slot.id }, slot.nome),
      situacaoRows: [], slotOcMap: {}, vinculoOcMap: {}, focoDestaque: props.focoDestaque, focoSeq: props.focoSeq,
    }));
}
const render = async (props: Parameters<typeof el>[0]) => {
  if (!root) { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); }
  await act(async () => { root!.render(el(props)); });
  await act(async () => { await sleep(20); });
};
/** O wrapper do card (o que leva o anel laranja) de um card/vaga, pelo `data-card` do dublê. */
const envoltorio = (chave: string) => (document.querySelector(`[data-card="${chave}"]`) as HTMLElement).parentElement as HTMLElement;
const comAnel = () => Array.from(document.querySelectorAll("[data-card]")).filter((e) => e.parentElement!.className.includes("ring-orange-500")).map((e) => e.getAttribute("data-card"));

beforeEach(() => {
  scrolls.length = 0;
  (Element.prototype as any).scrollIntoView = vi.fn(function (this: Element) { scrolls.push(this); });
});
afterEach(async () => { await act(async () => { root?.unmount(); }); root = null; host?.remove(); host = null; limpar(); });

describe("ModoPlanoView — anel e scroll do foco (T10)", () => {
  it("sem foco: nenhum card com anel e nenhum scroll", async () => {
    await render({});
    expect(comAnel()).toEqual([]);
    expect(scrolls).toHaveLength(0);
  });

  it("foco = modelo_id: só aquele card ganha o anel laranja e a tela rola até ele", async () => {
    await render({ focoDestaque: "m2", focoSeq: 1 });
    expect(comAnel()).toEqual(["m2"]);
    expect(scrolls).toEqual([envoltorio("m2")]);
  });

  it("foco = 'vaga:<id>': a vaga sem card também é destacada (a lupa a acha pelo nome)", async () => {
    await render({ focoDestaque: "vaga:v9", focoSeq: 1 });
    expect(comAnel()).toEqual(["v9"]);
    expect(scrolls).toEqual([envoltorio("v9")]);
  });

  it("o scroll roda UMA vez por pedido: re-renderizar com o mesmo (foco, seq) não puxa a tela de novo", async () => {
    await render({ focoDestaque: "m1", focoSeq: 1 });
    await render({ focoDestaque: "m1", focoSeq: 1 });
    await render({ focoDestaque: "m1", focoSeq: 1 });
    expect(scrolls).toHaveLength(1);
  });

  it("o MESMO card pedido de novo (focoSeq sobe) rola e destaca de novo — o antigo 'uma vez só' não rearmava", async () => {
    await render({ focoDestaque: "m1", focoSeq: 1 });
    await render({ focoDestaque: "m1", focoSeq: 2 });
    expect(scrolls).toHaveLength(2);
    expect(comAnel()).toEqual(["m1"]);
  });

  it("depois que o destaque some (10 s), o MESMO card pedido de novo também rola de novo", async () => {
    await render({ focoDestaque: "m1", focoSeq: 1 });
    await render({ focoDestaque: null, focoSeq: 1 });
    expect(comAnel()).toEqual([]);
    await render({ focoDestaque: "m1", focoSeq: 1 });
    expect(scrolls).toHaveLength(2);
  });

  it("trocar o alvo rola até o novo", async () => {
    await render({ focoDestaque: "m1", focoSeq: 1 });
    await render({ focoDestaque: "m2", focoSeq: 2 });
    expect(scrolls).toEqual([envoltorio("m1"), envoltorio("m2")]);
    expect(comAnel()).toEqual(["m2"]);
  });

  it("faixa recolhida não renderiza os cards (por isso o Sheet abre a faixa do alvo antes de focar)", async () => {
    await render({ focoDestaque: "m2", focoSeq: 1, recolhidos: ["Crepe"] });
    expect(document.querySelector('[data-card="m2"]')).toBeNull();
    expect(scrolls).toHaveLength(0);
    await render({ focoDestaque: "m2", focoSeq: 1, recolhidos: [] });
    expect(scrolls).toHaveLength(1);
  });
});
