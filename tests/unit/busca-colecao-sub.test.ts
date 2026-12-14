// @vitest-environment happy-dom
// `useBuscaColecaoSub` (T9): além de casar coleção por nome da coleção OU da subcoleção (`matchColecao`, sem mudança), passa a trazer o `id`
// das subcoleções e a devolver `subIdDe(colecaoId, nome)` — o uuid que o deep-link `?sub=` do Plan. Tecido espera ("none" = sem subcoleção).
// Mesma regra do Sheet do Plan. Tecido (`PlanTecidoSheet`: `subIdPorNome.get(m.subcolecao)`): nome EXATO dentro da MESMA coleção.
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  tabelas: [] as string[],
  selects: [] as string[],
  linhas: [] as { id: string; colecao_id: string; nome: string }[],
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => {
      h.tabelas.push(t);
      return { select: (s: string) => { h.selects.push(s); return Promise.resolve({ data: h.linhas, error: null }); } };
    },
  },
}));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useBuscaColecaoSub } from "@/hooks/useBuscaColecaoSub";

const out = { atual: null as null | ReturnType<typeof useBuscaColecaoSub> };
function Probe() { out.atual = useBuscaColecaoSub(); return null; }

let root: Root | null = null;
let host: HTMLElement | null = null;
async function montar() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe))); });
  await act(async () => { await new Promise((r) => setTimeout(r, 15)); });
}
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  h.tabelas.length = 0; h.selects.length = 0; h.linhas = [];
});

const SUBS = [
  { id: "s-a1", colecao_id: "c1", nome: "Verão A" },
  { id: "s-b1", colecao_id: "c1", nome: "Verão B" },
  { id: "s-a2", colecao_id: "c2", nome: "Verão A" }, // mesmo nome, OUTRA coleção
  { id: "s-ac", colecao_id: "c2", nome: "Acessórios" },
];

describe("useBuscaColecaoSub — id da subcoleção", () => {
  it("a consulta traz id, colecao_id e nome de colecao_subcolecoes", async () => {
    h.linhas = SUBS;
    await montar();
    expect(h.tabelas).toEqual(["colecao_subcolecoes"]);
    expect(h.selects).toEqual(["id, colecao_id, nome"]);
  });

  it("subIdDe resolve o uuid pelo nome EXATO dentro da MESMA coleção (mesmo nome em outra coleção = outro id)", async () => {
    h.linhas = SUBS;
    await montar();
    const { subIdDe } = out.atual!;
    expect(subIdDe("c1", "Verão A")).toBe("s-a1");
    expect(subIdDe("c2", "Verão A")).toBe("s-a2");
    expect(subIdDe("c1", "Verão B")).toBe("s-b1");
    expect(subIdDe("c2", "Acessórios")).toBe("s-ac");
  });

  it("sem subcoleção / nome que não existe na coleção / coleção desconhecida = 'none' (a vaga sem subcoleção do Plan. Tecido)", async () => {
    h.linhas = SUBS;
    await montar();
    const { subIdDe } = out.atual!;
    expect(subIdDe("c1", null)).toBe("none");
    expect(subIdDe("c1", "")).toBe("none");
    expect(subIdDe("c1", "Acessórios")).toBe("none"); // existe só na c2
    expect(subIdDe("c1", "verão a")).toBe("none"); // exato, como o Sheet (não normaliza)
    expect(subIdDe("c9", "Verão A")).toBe("none");
  });

  it("antes de carregar, subIdDe devolve 'none' (sem quebrar)", async () => {
    h.linhas = [];
    await montar();
    expect(out.atual!.subIdDe("c1", "Verão A")).toBe("none");
  });

  it("matchColecao continua igual: nome da coleção OU de uma subcoleção, sem acento/caixa; termo vazio = true", async () => {
    h.linhas = SUBS;
    await montar();
    const { matchColecao } = out.atual!;
    expect(matchColecao("c1", "Alta Costura", "alta")).toBe(true);
    expect(matchColecao("c1", "Alta Costura", "verao b")).toBe(true); // pela subcoleção, sem acento
    expect(matchColecao("c1", "Alta Costura", "acessorios")).toBe(false); // só na c2
    expect(matchColecao("c2", "Outra", "acessorios")).toBe(true);
    expect(matchColecao("c1", "Alta Costura", "")).toBe(true);
    expect(matchColecao("c1", "Alta Costura", "   ")).toBe(true);
  });
});
