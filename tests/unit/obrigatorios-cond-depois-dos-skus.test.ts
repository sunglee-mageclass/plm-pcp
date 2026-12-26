// @vitest-environment happy-dom
// Campos obrigatórios em 2 níveis (Deploy E, Task 15 fix, item 1) — "REF / SKU" é calculado no servidor a partir dos SKUs, e o Salvar do card só grava os SKUs DEPOIS do UPDATE do modelo
// (`aoSalvar` → `useSkusModelo`), enquanto invalida `plan-kanban-cond` ANTES (usePlanejamentoSave). `aplicar_skus_modelo` não faz UPDATE em `modelos` (sem eco Realtime), então, sem uma
// releitura DEPOIS da gravação, o "Para enviar, falta: REF / SKU" e o botão Enviar ficariam presos até outro Salvar. O pino: toda gravação de SKU (aplicar, Regerar REF, 1ª geração)
// invalida `["plan-kanban-cond", modeloId]` e `["plan-ficha-condicoes", modeloId]` DEPOIS que a RPC respondeu — nunca antes dela. RENDER de verdade (react-dom/client + happy-dom),
// supabase.rpc mockado com atraso; a ordem é medida num único registro de eventos (RPC gravou × invalidação).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useSkusAGravar, useSkusModelo } from "@/components/planejamento/planejamento-detail/codigos/useSkusModelo";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ASS = "c".repeat(32);
const matrizOk = { status: "ok", tamanho_tipo: "numero", tamanho_tipo_card: "numero", linhas: [], faltas: [], avisos: [] };
/** Card com REF e nenhum SKU gravado (deveGerarPrimeiraVez = true): o Salvar dispara a 1ª geração. */
const matrizSemSku = {
  ...matrizOk,
  linhas: [{ variante_key: "v1", variante_ordem: 1, tamanho_key: "36", tamanho_ordem: 1, id: null, sku: null, manual: false, rev: null, sku_previsto: "R1-V1-36", estado: "pendente" }],
};

// Um só registro: a RPC de gravação anota "gravou:<nome>" quando responde; a invalidação anota "inv:<chave>". A ORDEM entre eles é o que se prova.
const eventos = vi.hoisted(() => [] as string[]);
const mock = vi.hoisted(() => ({ respostas: {} as Record<string, () => Promise<{ data: unknown; error: unknown }>> }));
const rpcSpy = vi.hoisted(() => vi.fn((nome: string, _args: unknown) => mock.respostas[nome]?.() ?? Promise.resolve({ data: null, error: null })));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: rpcSpy, from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }) }) } }));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

/** Uma gravação que demora (para a invalidação "antes da RPC" ficar visível se alguém a pusesse lá) e anota quando gravou. */
const gravacaoLenta = (nome: string, data: unknown) => async () => {
  await new Promise((r) => setTimeout(r, 25));
  eventos.push(`gravou:${nome}`);
  return { data, error: null };
};

let api: { aGravar: ReturnType<typeof useSkusAGravar>; skus: ReturnType<typeof useSkusModelo> };
function Harness() {
  const aGravar = useSkusAGravar();
  const skus = useSkusModelo("m1", true, true, { refPrevia: "R1", tamanhoTipo: "numero", aGravar });
  api = { aGravar, skus };
  return null;
}
const limpezas: (() => void)[] = [];
afterEach(() => { for (const f of limpezas.splice(0)) { try { f(); } catch { /* ja desmontado */ } } });
function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const original = qc.invalidateQueries.bind(qc);
  vi.spyOn(qc, "invalidateQueries").mockImplementation(((f: { queryKey?: readonly unknown[] }) => {
    eventos.push(`inv:${(f?.queryKey ?? []).join(":")}`);
    return original(f as never);
  }) as never);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Harness))); });
  const unmount = () => { act(() => { root.unmount(); }); container.remove(); };
  limpezas.push(unmount);
  return { qc, unmount };
}
const espera = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
/** A prévia da entrada ATUAL chegou (o hook atrasa a troca da entrada em 300 ms). */
const esperaPreviaAtual = async () => { for (let i = 0; i < 40 && !api.skus.previaAtual; i++) await espera(50); await espera(50); };

beforeEach(() => {
  rpcSpy.mockClear();
  eventos.length = 0;
  Object.values(toastMock).forEach((f) => f.mockClear());
  mock.respostas = {
    skus_modelo: async () => ({ data: matrizOk, error: null }),
    skus_previa: async () => ({ data: { ...matrizOk, modo: "regerar", assinatura: ASS, erros: [], conflitos: [] }, error: null }),
    aplicar_skus_modelo: gravacaoLenta("aplicar_skus_modelo", matrizOk),
    regerar_ref_card: gravacaoLenta("regerar_ref_card", { ref: "NOVA", ref_auto: "NOVA", rev: 5, skus: matrizOk, criados: 0, atualizados: 4, removidos: 0, manuais: 0, conflitos: [] }),
    gerar_skus_modelo: gravacaoLenta("gerar_skus_modelo", { criados: 1, atualizados: 0, removidos: 0, conflitos: [] }),
  };
});

const CONDICOES = ["inv:plan-kanban-cond:m1", "inv:plan-ficha-condicoes:m1"];
/** Cada chave de condição foi invalidada pelo menos uma vez e TODAS as vezes depois da gravação (a que veio antes seria a releitura velha do Salvar). */
function depoisDaGravacao(gravou: string) {
  const i = eventos.indexOf(gravou);
  expect(i, `a RPC ${gravou} respondeu (eventos: ${eventos.join(" | ")})`).toBeGreaterThanOrEqual(0);
  for (const c of CONDICOES) {
    const todas = eventos.map((e, n) => (e === c ? n : -1)).filter((n) => n >= 0);
    expect(todas.length, `${c} invalidada (eventos: ${eventos.join(" | ")})`).toBeGreaterThan(0);
    expect(Math.min(...todas), `${c} só DEPOIS de ${gravou} (eventos: ${eventos.join(" | ")})`).toBeGreaterThan(i);
  }
}

describe("o Salvar relê as condições do card DEPOIS de gravar os SKUs (REF / SKU é calculado no servidor)", () => {
  it("aplicarAGravar: `plan-kanban-cond` e `plan-ficha-condicoes` são invalidadas só depois de `aplicar_skus_modelo` responder", async () => {
    const v = montar();
    act(() => { api.aGravar.pedirRegerar(); });
    await esperaPreviaAtual();
    eventos.length = 0; // só o que acontece a partir do clique em Salvar
    let r: string = "";
    await act(async () => { r = await api.skus.aplicarAGravar(); });
    expect(r).toBe("ok");
    depoisDaGravacao("gravou:aplicar_skus_modelo");
    v.unmount();
  });

  it("aplicarRegerarRef: idem depois de `regerar_ref_card` (a RPC atômica no lugar do aplicar)", async () => {
    const v = montar();
    act(() => { api.aGravar.pedirRegerar(); });
    await esperaPreviaAtual();
    eventos.length = 0;
    let r: string = "";
    await act(async () => { r = await api.skus.aplicarRegerarRef({ refNova: "NOVA", confirmaManual: false }); });
    expect(r).toBe("ok");
    depoisDaGravacao("gravou:regerar_ref_card");
    v.unmount();
  });

  it("gerarSeFaltar (1ª geração, card com REF e sem SKU): idem depois de `gerar_skus_modelo`", async () => {
    mock.respostas.skus_modelo = async () => ({ data: matrizSemSku, error: null });
    const v = montar();
    await espera(50);
    eventos.length = 0;
    await act(async () => { await api.skus.gerarSeFaltar(); });
    expect(rpcSpy.mock.calls.filter(([n]) => n === "gerar_skus_modelo")).toHaveLength(1);
    depoisDaGravacao("gravou:gerar_skus_modelo");
    v.unmount();
  });

  it("a matriz e a prévia dos SKUs continuam sendo invalidadas (o que o `invalidar()` já fazia não saiu)", async () => {
    const v = montar();
    act(() => { api.aGravar.pedirRegerar(); });
    await esperaPreviaAtual();
    eventos.length = 0;
    await act(async () => { await api.skus.aplicarAGravar(); });
    expect(eventos).toContain("inv:plan-skus:m1");
    expect(eventos).toContain("inv:plan-skus-previa:m1");
    v.unmount();
  });
});
