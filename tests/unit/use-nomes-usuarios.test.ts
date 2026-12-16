// @vitest-environment happy-dom
// E1 delta da sobra (D4, S6 do plano) — `useNomesUsuarios`: o nome de quem confirmou a sobra / colocou o total, lido de `public.users` (RLS "View users same tenant").
// Só os ids válidos (uuid), distintos e em ordem vão à consulta; id sem linha, nulo ou carregando = null (a tela cai no texto SEM nome).
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const inMock = vi.hoisted(() => vi.fn());
const selectMock = vi.hoisted(() => vi.fn());
const fromMock = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: fromMock } }));

const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { useNomesUsuarios, idsDeUsuarios } = await import("@/hooks/useNomesUsuarios");

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const U3 = "33333333-3333-4333-8333-333333333333";

let root: Root | null = null;
let container: HTMLElement | null = null;
beforeEach(() => {
  inMock.mockReset();
  selectMock.mockReset();
  fromMock.mockReset();
  selectMock.mockReturnValue({ in: inMock });
  fromMock.mockReturnValue({ select: selectMock });
});
afterEach(() => {
  if (root) act(() => { root!.unmount(); });
  container?.remove();
  root = null;
  container = null;
});

type NomeDe = (id: string | null | undefined) => string | null;
async function montar(ids: (string | null | undefined)[]): Promise<{ nomeDe: () => NomeDe }> {
  let atual: NomeDe = () => null;
  function Sonda() {
    atual = useNomesUsuarios(ids);
    return null;
  }
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(Sonda))); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return { nomeDe: () => atual };
}

describe("idsDeUsuarios — a chave estável da consulta", () => {
  it("tira nulo/vazio/lixo, repete uma vez, minúsculo e em ordem", () => {
    expect(idsDeUsuarios([U2, null, undefined, "", "abc", U1, U2.toUpperCase(), U1])).toEqual([U1, U2]);
    expect(idsDeUsuarios([])).toEqual([]);
  });
});

describe("useNomesUsuarios", () => {
  it("lê users por id e devolve o nome; id sem linha, nulo e indefinido = null", async () => {
    inMock.mockResolvedValue({ data: [{ id: U1, nome: "Ana Lima" }, { id: U2, nome: "  Bruno  " }], error: null });
    const { nomeDe } = await montar([U2, U1, null, U3]);
    expect(fromMock).toHaveBeenCalledWith("users");
    expect(selectMock).toHaveBeenCalledWith("id, nome");
    expect(inMock).toHaveBeenCalledTimes(1);
    expect(inMock).toHaveBeenCalledWith("id", [U1, U2, U3]); // distintos e em ordem
    expect(nomeDe()(U1)).toBe("Ana Lima");
    expect(nomeDe()(U2)).toBe("Bruno"); // aparado
    expect(nomeDe()(U3)).toBeNull(); // sem linha (usuário removido/de outra loja)
    expect(nomeDe()(null)).toBeNull();
    expect(nomeDe()(undefined)).toBeNull();
    expect(nomeDe()(U1.toUpperCase())).toBe("Ana Lima");
  });

  it("nome em branco = sem nome", async () => {
    inMock.mockResolvedValue({ data: [{ id: U1, nome: "   " }, { id: U2, nome: null }], error: null });
    const { nomeDe } = await montar([U1, U2]);
    expect(nomeDe()(U1)).toBeNull();
    expect(nomeDe()(U2)).toBeNull();
  });

  it("sem nenhum id válido: nenhuma consulta", async () => {
    const { nomeDe } = await montar([null, undefined, "nao-e-uuid"]);
    expect(fromMock).not.toHaveBeenCalled();
    expect(nomeDe()(U1)).toBeNull();
  });
});
