// @vitest-environment happy-dom
// Campos obrigatórios em 2 níveis (Deploy E, Task 9, turno 4, item C) — o hook REAL `useEnviarExplosao` (o "Enviar à Explosão" do Sheet) com o servidor falso:
// a recusa `obrigatorios_faltando_envio` do banco vira o toast "Para enviar, preencha: …" (do `mensagemErro`) e relê as condições do card; outro erro não relê.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement, createRef } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  erro: null as null | { code?: string; message: string },
  chamadas: [] as { nome: string; args: any }[],
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (nome: string, args: any) => { h.chamadas.push({ nome, args }); return Promise.resolve({ data: null, error: h.erro }); } },
}));

import { useEnviarExplosao } from "@/components/planejamento/planejamento-detail/useEnviarExplosao";
import { emptyDraft } from "@/components/planejamento/modelo-shared";

let envio: ReturnType<typeof useEnviarExplosao>;
let qc: QueryClient;
let invalidadas: unknown[][];
const salvarAntes = vi.fn(async () => {});
const onEnviado = vi.fn();

async function montar() {
  qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const orig = qc.invalidateQueries.bind(qc);
  invalidadas = [];
  qc.invalidateQueries = ((f: any) => { invalidadas.push(f?.queryKey ?? ["(predicate)"]); return orig(f); }) as typeof qc.invalidateQueries;
  const draftLiveRef = createRef<any>() as any;
  draftLiveRef.current = { ...emptyDraft(), observacoes_tecnicas: "", ficha_medida_url: "" };
  function Sonda() { envio = useEnviarExplosao({ modeloId: "m1", qc, salvarAntes, draftLiveRef, onEnviado }); return null; }
  await act(async () => { createRoot(document.createElement("div")).render(createElement(QueryClientProvider, { client: qc }, createElement(Sonda))); });
}
const enviar = async () => { await act(async () => { await envio.mutateAsync(undefined as never).catch(() => {}); }); await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); };

beforeEach(() => { h.erro = null; h.chamadas.length = 0; Object.values(h.toast).forEach((f) => f.mockClear()); salvarAntes.mockClear(); onEnviado.mockClear(); });

describe("useEnviarExplosao — a recusa do banco por campo obrigatório no envio", () => {
  it("obrigatorios_faltando_envio: toast 'Para enviar, preencha: NCM, Categoria.' e as condições do card são relidas", async () => {
    await montar();
    h.erro = { code: "P0001", message: "obrigatorios_faltando_envio: m1=categoria_definida,ncm_preenchido" };
    await enviar();
    expect(h.chamadas.map((c) => c.nome)).toEqual(["enviar_modelo_para_cad"]);
    expect(h.toast.error).toHaveBeenCalledWith("Para enviar, preencha: Categoria, NCM.");
    for (const k of ["plan-kanban-cond", "plan-ficha-condicoes", "modelo-condicoes-kanban"]) expect(invalidadas).toContainEqual([k, "m1"]);
    expect(onEnviado).not.toHaveBeenCalled();
  });

  it("outro erro do banco: o toast de sempre e as condições NÃO são relidas", async () => {
    await montar();
    h.erro = { code: "P0001", message: "card_reprovado_pcp: x" };
    await enviar();
    expect(h.toast.error).toHaveBeenCalledTimes(1);
    expect(invalidadas).not.toContainEqual(["plan-kanban-cond", "m1"]);
  });

  it("o Salvar de antes recusado (salvarFalhou): nada é chamado ao servidor e nenhum toast de envio", async () => {
    await montar();
    salvarAntes.mockRejectedValueOnce(Object.assign(new Error("x"), { salvarFalhou: true }));
    await enviar();
    expect(h.chamadas).toHaveLength(0);
    expect(h.toast.error).not.toHaveBeenCalled();
  });
});
