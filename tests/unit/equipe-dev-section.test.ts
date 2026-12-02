// @vitest-environment happy-dom
// DevEquipeSection (Cronograma & Pilotos dinâmico): datas de marco fixas em cima + lista dinâmica (tipo → colaborador → data de piloteiro).
// Renderiza o componente de verdade (react-dom + act; sem testing-library neste repo) e aplica os `setDraftTracked` no rascunho.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/integrations/supabase/client", () => {
  const dados: Record<string, any[]> = {
    colaboradores: [
      { id: "c-ana", nome: "Ana", tipo: "modelista" },
      { id: "c-bia", nome: "Bia", tipo: "piloteiro" },
      { id: "c-caio", nome: "Caio", tipo: "piloteiro" },
    ],
    tipos_colaborador: [{ nome: "Bordadeira" }],
  };
  const from = (t: string) => {
    const q: any = { select: () => q, order: () => q, then: (ok: any) => Promise.resolve({ data: dados[t] ?? [], error: null }).then(ok) };
    return q;
  };
  return { supabase: { from } };
});
vi.mock("@/hooks/useFieldLabels", () => ({
  useFieldLabels: () => (k: string) => ({ estilista: "Estilista", modelista: "Modelista", piloteiro: "Piloteiro", colecao: "Coleção", ref: "REF", linha: "Linha" } as any)[k],
}));

import { DevEquipeSection } from "@/components/planejamento/planejamento-detail/ficha/secoes/DevEquipeSection";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import type { LinhaColaborador } from "@/lib/equipe/colaboradores";

const L = (id: string, tipo: string, colaborador_id: string | null = null, data: string | null = null): LinhaColaborador => ({ id, tipo, colaborador_id, data, ordem: 0 });

let draft: Draft;
let root: Root;
let el: HTMLElement;
const setDraftTracked = (upd: any) => { draft = typeof upd === "function" ? upd(draft) : upd; };

async function montar(over: { colaboradores?: LinhaColaborador[]; campoVisivel?: (k: string) => boolean; bloqueado?: boolean } = {}) {
  draft = { ...emptyDraft(), colaboradores: over.colaboradores ?? [] };
  el = document.createElement("div");
  document.body.appendChild(el);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = createRoot(el);
  const render = () => root.render(createElement(QueryClientProvider, { client: qc },
    createElement(DevEquipeSection, { draft, setDraftTracked: setDraftTracked as any, campoVisivel: over.campoVisivel ?? (() => true), bloqueado: over.bloqueado ?? false })));
  await act(async () => { render(); });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  return { rerender: () => act(async () => { render(); }) };
}
const texto = () => el.textContent ?? "";
const botao = (rotulo: RegExp) => Array.from(el.querySelectorAll("button")).find((b) => rotulo.test(b.getAttribute("aria-label") ?? b.textContent ?? ""))!;

beforeEach(() => { document.body.innerHTML = ""; });

describe("DevEquipeSection — equipe dinâmica", () => {
  it("datas de marco em cima; linhas numeradas por tipo (denso); data só nas linhas de piloteiro", async () => {
    await montar({ colaboradores: [L("1", "piloteiro", "c-bia", "2026-12-20"), L("2", "modelista", "c-ana"), L("3", "piloteiro", "c-caio")] });
    const t = texto();
    expect(t).toContain("Data Desenho Técnico");
    expect(t).toContain("Data Aprovação");
    expect(t.indexOf("Data Desenho Técnico")).toBeLessThan(t.indexOf("Piloteiro 1")); // marcos EM CIMA da lista
    expect(t).toContain("Piloteiro 1");
    expect(t).toContain("Modelista 1");
    expect(t).toContain("Piloteiro 2");
    // 2 piloteiros → 2 campos "Data" de linha (+ os 2 marcos "Data Desenho Técnico"/"Data Aprovação"); modelista não tem
    const labelsData = Array.from(el.querySelectorAll("label")).filter((l) => l.textContent === "Data");
    expect(labelsData).toHaveLength(2);
    // data-colab-path por linha
    expect(el.querySelector('[data-colab-path="colaboradores:1:data"]')).not.toBeNull();
    expect(el.querySelector('[data-colab-path="colaboradores:2:data"]')).toBeNull();
    expect(el.querySelector('[data-colab-path="colaboradores:2:tipo"]')).not.toBeNull();
    expect(el.querySelector('[data-colab-path="colaboradores:2:colaborador_id"]')).not.toBeNull();
  });

  it("Adicionar cria uma linha sem tipo (rótulo 'Nova linha'), no fim, com ordem = índice", async () => {
    const { rerender } = await montar({ colaboradores: [L("1", "modelista", "c-ana")] });
    await act(async () => { botao(/Adicionar à equipe/).click(); });
    expect(draft.colaboradores).toHaveLength(2);
    expect(draft.colaboradores[1]).toMatchObject({ tipo: "", colaborador_id: null, data: null, ordem: 1 });
    await rerender();
    expect(texto()).toContain("Nova linha");
  });

  it("remover do meio renumera: Piloteiro 1, 2, 3 → remove o 2º → Piloteiro 1, 2", async () => {
    const { rerender } = await montar({ colaboradores: [L("a", "piloteiro", "c-bia"), L("b", "piloteiro", "c-caio"), L("c", "piloteiro")] });
    expect(texto()).toContain("Piloteiro 3");
    await act(async () => { botao(/Remover Piloteiro 2/).click(); });
    expect(draft.colaboradores.map((l) => l.id)).toEqual(["a", "c"]);
    expect(draft.colaboradores.map((l) => l.ordem)).toEqual([0, 1]);
    await rerender();
    expect(texto()).toContain("Piloteiro 2");
    expect(texto()).not.toContain("Piloteiro 3");
  });

  it("2+ modelistas são permitidos (sem limite por tipo)", async () => {
    await montar({ colaboradores: [L("a", "modelista", "c-ana"), L("b", "modelista")] });
    expect(texto()).toContain("Modelista 1");
    expect(texto()).toContain("Modelista 2");
  });

  it("comprado com o bloco de equipe oculto: some a lista, ficam só as datas visíveis; tudo oculto: nem o quadro", async () => {
    await montar({ campoVisivel: (k) => k === "data_aprovacao" });
    expect(texto()).toContain("Data Aprovação");
    expect(texto()).not.toContain("Adicionar à equipe");
    document.body.innerHTML = "";
    await montar({ campoVisivel: () => false });
    expect(texto()).not.toContain("Cronograma");
    expect(texto()).toContain("Observações Técnicas");
  });

  it("bloqueado (card enviado à Explosão / sem permissão): os Selects do Radix recebem disabled", async () => {
    await montar({ colaboradores: [L("a", "modelista", "c-ana")], bloqueado: true });
    const gatilhos = Array.from(el.querySelectorAll('button[role="combobox"]'));
    expect(gatilhos.length).toBeGreaterThanOrEqual(2); // Tipo + Colaborador
    for (const g of gatilhos) expect((g as HTMLButtonElement).disabled).toBe(true);
  });
});
