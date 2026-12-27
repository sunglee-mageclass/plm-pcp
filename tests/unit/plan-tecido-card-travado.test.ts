// @vitest-environment happy-dom
// E1 T9 — o ModelCard TRAVADO (lançado / na Explosão / custo fechado) fica SÓ LEITURA no Plan. Tecido, com o MOTIVO à vista; o "Aplicar ao modelo" saiu
// (o Salvar do Plan. Tecido já grava o plano E o card numa gravação só). RENDER real do `ModelCard` (molde: model-card-copiar.test.ts).
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ModelCard } from "@/components/plan-tecido/ModelCard";
import type { PtSlot } from "@/lib/plan-tecido/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/integrations/supabase/client", () => {
  const chain: any = new Proxy(() => chain, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => void) => res({ data: [], error: null }) : chain),
    apply: () => chain,
  });
  return { supabase: { from: () => chain, rpc: () => Promise.resolve({ data: null, error: null }) } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/hooks/useIntegracaoEstado", () => ({ useIntegracaoEstado: () => null, useIntegracaoEstados: () => ({}) }));
vi.mock("@/hooks/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));
const SEM_OC_EM_DIA = { porId: new Map<string, string>(), pronto: true, erro: false, recarregando: false, recarregar: async () => undefined }; // a leitura dos pedidos de compra (Deploy E b) chega ao card por PROP; não é o assunto deste teste: sem OC e em dia

const slot = (): PtSlot => ({
  id: "s1", slot_index: 0, modelo_id: "m1", nome: "VESTIDO X", ref: "VX1", proporcoes: null, tamanho_tipo: "letra",
  materiais: [{
    id: "mat1", tipo: "tecido", numero: 1, artigo_id: "art1", artigo_nome: "Crepe", consumo: 1.4, loss_percent: 0, ordem: 0,
    variantes: [{ variante_tecido_id: "vt1", cor_id: "c1", cor_apelido_id: null, ordem: 1, multiplicador: 1, grades: {}, grade_total: 40, label: "Azul", cor_nome: "Azul" }],
  }],
});

let desmontar: Array<() => void> = [];
function renderCard(props: Record<string, unknown>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ModelCard, { onChange: () => {}, cardsComOc: SEM_OC_EM_DIA, slot: slot(), colecaoId: "c1", open: true, onToggleOpen: () => {}, tamanhos: [], ...props } as any)));
  });
  desmontar.push(() => { act(() => { root.unmount(); }); container.remove(); });
  return container;
}
afterEach(() => { desmontar.forEach((f) => f()); desmontar = []; });

const textoDoBotao = (c: HTMLElement) => [...c.querySelectorAll("button")].map((b) => b.textContent ?? "");
const faixaSoLeitura = (c: HTMLElement) => [...c.querySelectorAll("div")].find((d) => d.textContent?.startsWith("Só leitura"))?.textContent ?? null;

describe("ModelCard — travado = só leitura com o motivo (E1 T9)", () => {
  it("sem trava: editável, sem faixa 'Só leitura', com + tecido / + forro", () => {
    const c = renderCard({});
    expect(faixaSoLeitura(c)).toBeNull();
    expect(textoDoBotao(c).some((t) => t.includes("+ tecido"))).toBe(true);
    expect(textoDoBotao(c).some((t) => t.includes("+ forro"))).toBe(true);
  });
  it.each([
    ["lancado", { lancado: true }, "Só leitura — lançado"],
    ["enviado à Explosão", { travado: true }, "Só leitura — na Explosão"],
    ["custo fechado", { custoFechado: true }, "Só leitura — custo fechado"],
  ])("%s: faixa com o motivo, pç e consumo desabilitados, sem + tecido/+ forro", (_n, props, faixa) => {
    const c = renderCard(props);
    expect(faixaSoLeitura(c)).toBe(faixa);
    const inputs = [...c.querySelectorAll("input")] as HTMLInputElement[];
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs.filter((i) => i.value === "40").every((i) => i.disabled)).toBe(true); // o pç da cor
    expect(textoDoBotao(c).some((t) => t.includes("+ tecido") || t.includes("+ forro"))).toBe(false);
  });
  it("precedência do motivo: lançado > na Explosão > custo fechado", () => {
    expect(faixaSoLeitura(renderCard({ lancado: true, travado: true, custoFechado: true }))).toBe("Só leitura — lançado");
    expect(faixaSoLeitura(renderCard({ travado: true, custoFechado: true }))).toBe("Só leitura — na Explosão");
  });
  it("o botão 'Aplicar ao modelo' SAIU (travado ou não): o Salvar já grava o card", () => {
    for (const props of [{}, { lancado: true }, { travado: true }, { custoFechado: true }]) {
      expect(textoDoBotao(renderCard(props)).some((t) => t.includes("Aplicar ao modelo"))).toBe(false);
    }
  });
});
