// @vitest-environment happy-dom
// Produto Relacionado — bloco "Preço do conjunto" (Task 3): selo/↺, avisos âmbar, permissão (ver/editar) e gravação.
// Sem JSX (o vitest só pega `*.test.ts`): `createElement`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.fn();
let permissoes = { ver: true, editar: true };
let membrosFake: Array<{ id: string; ref: string | null; nome: string; fotos_modelo: string[] | null }> = [];
const chamadas: unknown[][] = [];
let candidatosFake: Array<{ id: string; ref: string | null; nome: string; fotos_modelo: string[] | null; conjunto_id: string | null }> = [];

// builder encadeável e "thenable": resolve pelo que foi selecionado
function builder(table: string, cols: string) {
  const b: any = {};
  for (const m of ["eq", "neq", "or", "limit", "ilike", "in", "order"]) b[m] = (...a: unknown[]) => { chamadas.push([table, m, ...a]); return b; };
  const resultado = () => {
    if (table === "modelos" && cols === "conjunto_id") return { data: { conjunto_id: "c1" }, error: null };
    if (table === "modelos" && cols === "nome") return { data: { nome: "Conjunto Guipir Saia" }, error: null };
    if (table === "modelos" && cols.includes("conjunto_id")) return { data: candidatosFake, error: null };
    if (table === "modelos") return { data: membrosFake, error: null };
    return { data: null, error: null };
  };
  b.maybeSingle = async () => resultado();
  b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(resultado()).then(res, rej);
  return b;
}
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: (t: string) => ({ select: (c: string) => builder(t, c) }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    canView: (k: string) => (k === "criacao_planejamento:preco_venda" ? permissoes.ver : true),
    canEdit: (k: string) => (k === "criacao_planejamento:preco_venda" ? permissoes.editar : true),
  }),
}));
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ProdutoRelacionadoSetor } from "@/components/planejamento/ProdutoRelacionadoSetor";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let roots: Array<{ root: Root; el: HTMLElement }> = [];
let qc: QueryClient;

function montar() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(ProdutoRelacionadoSetor, { modeloId: "m1" }))); });
  roots.push({ root, el });
  return el;
}
async function esperar(cond: () => boolean, ms = 2000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error("timeout esperando a condição");
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
}
const texto = () => document.body.textContent ?? "";
const campo = () => document.getElementById("preco-conjunto-input") as HTMLInputElement | null;
const botaoVoltar = () => Array.from(document.querySelectorAll("button")).find((b) => (b.textContent ?? "").includes("voltar à soma")) as HTMLButtonElement | undefined;

function respostaPreco(p: Record<string, unknown>) {
  rpc.mockImplementation(async (nome: string) => {
    if (nome === "conjunto_preco") return { data: p, error: null };
    return { data: null, error: null };
  });
}

beforeEach(() => {
  rpc.mockReset();
  permissoes = { ver: true, editar: true };
  membrosFake = [
    { id: "m2", ref: "R2", nome: "Conjunto Guipir Blusa", fotos_modelo: null },
    { id: "m3", ref: "R3", nome: "Conjunto Guipir Calça", fotos_modelo: null },
  ];
  candidatosFake = [];
  chamadas.length = 0;
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  for (const r of roots) { act(() => { r.root.unmount(); }); r.el.remove(); }
  roots = [];
  document.body.innerHTML = "";
});

describe("ProdutoRelacionadoSetor — Preço do conjunto", () => {
  it("soma automática: selo, valor da soma, sem ↺ e sem aviso", async () => {
    respostaPreco({ preco_efetivo: 300, soma: 300, editado: false, membros_sem_preco: [] });
    montar();
    await esperar(() => !!campo());
    expect(texto()).toContain("Preço do conjunto");
    expect(texto()).toContain("soma automática");
    expect(campo()!.value).toBe("300,00");
    expect(botaoVoltar()).toBeUndefined();
    expect(document.querySelector('[data-testid="preco-conjunto-sem-preco"]')).toBeNull();
    expect(document.querySelector('[data-testid="preco-conjunto-composicao"]')).toBeNull();
  });

  it("editado e diferente da soma: ↺ + aviso de composição; ↺ chama conjunto_definir_preco(null)", async () => {
    respostaPreco({ preco_efetivo: 250, soma: 300, editado: true, membros_sem_preco: [] });
    montar();
    await esperar(() => !!botaoVoltar());
    expect(texto()).not.toContain("soma automática");
    expect(document.querySelector('[data-testid="preco-conjunto-composicao"]')).not.toBeNull();
    expect(campo()!.value).toBe("250,00");
    await act(async () => { botaoVoltar()!.click(); });
    expect(rpc).toHaveBeenCalledWith("conjunto_definir_preco", { _conjunto_id: "c1", _preco: null });
  });

  it("aviso âmbar nomeia os membros sem preço (inclusive o modelo atual)", async () => {
    respostaPreco({ preco_efetivo: 100, soma: 100, editado: false, membros_sem_preco: ["m2", "m1"] });
    montar();
    await esperar(() => !!document.querySelector('[data-testid="preco-conjunto-sem-preco"]'));
    const aviso = document.querySelector('[data-testid="preco-conjunto-sem-preco"]')!.textContent!;
    expect(aviso).toContain("Conjunto Guipir Blusa");
    expect(aviso).toContain("Conjunto Guipir Saia");
    expect(aviso).not.toContain("Conjunto Guipir Calça");
  });

  it("sem VER preço de venda: mostra só '—', sem campo e sem chamar a RPC de preço", async () => {
    permissoes = { ver: false, editar: false };
    respostaPreco({ preco_efetivo: 300, soma: 300, editado: false, membros_sem_preco: [] });
    montar();
    await esperar(() => !!document.querySelector('[data-testid="preco-conjunto-oculto"]'));
    expect(campo()).toBeNull();
    expect(texto()).not.toContain("300");
    expect(rpc).not.toHaveBeenCalledWith("conjunto_preco", expect.anything());
  });

  it("vê mas NÃO edita: campo e ↺ desabilitados", async () => {
    permissoes = { ver: true, editar: false };
    respostaPreco({ preco_efetivo: 250, soma: 300, editado: true, membros_sem_preco: [] });
    montar();
    await esperar(() => !!botaoVoltar());
    expect(campo()!.disabled).toBe(true);
    expect(botaoVoltar()!.disabled).toBe(true);
  });

  it("digitar outro valor e sair do campo grava conjunto_definir_preco(valor)", async () => {
    respostaPreco({ preco_efetivo: 300, soma: 300, editado: false, membros_sem_preco: [] });
    montar();
    await esperar(() => !!campo());
    const input = campo()!;
    await act(async () => {
      input.focus();
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "280,00");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { input.blur(); });
    expect(rpc).toHaveBeenCalledWith("conjunto_definir_preco", { _conjunto_id: "c1", _preco: 280 });
  });

  it("sem outros membros (conjunto de 1): o bloco de preço não aparece", async () => {
    membrosFake = [];
    respostaPreco({ preco_efetivo: 0, soma: 0, editado: false, membros_sem_preco: [] });
    montar();
    await esperar(() => texto().includes("Nenhum produto relacionado"));
    expect(document.querySelector('[data-testid="preco-conjunto"]')).toBeNull();
  });

  it("picker: com a busca vazia lista 'Sugeridos' por nome parecido (sem os que já são do conjunto nem os sem palavra em comum)", async () => {
    respostaPreco({ preco_efetivo: 300, soma: 300, editado: false, membros_sem_preco: [] });
    candidatosFake = [
      { id: "x1", ref: "X1", nome: "Vestido Saia Guipir", fotos_modelo: null, conjunto_id: null },
      { id: "x2", ref: "X2", nome: "Conjunto Guipir Blusa Longa", fotos_modelo: null, conjunto_id: "outro" },
      { id: "m2", ref: "R2", nome: "Conjunto Guipir Blusa", fotos_modelo: null, conjunto_id: "c1" }, // já é membro
      { id: "x3", ref: "X3", nome: "Calça Jeans", fotos_modelo: null, conjunto_id: null }, // nada em comum
    ];
    montar();
    await esperar(() => !!campo());
    const abrir = Array.from(document.querySelectorAll("button")).find((b) => (b.textContent ?? "").includes("Adicionar produto"))!;
    await act(async () => { abrir.click(); });
    await esperar(() => texto().includes("Sugeridos"));
    const itens = Array.from(document.querySelectorAll("li button")).map((b) => b.textContent ?? "");
    expect(itens.some((t) => t.includes("Conjunto Guipir Blusa Longa"))).toBe(true);
    expect(itens.some((t) => t.includes("Vestido Saia Guipir"))).toBe(true);
    expect(itens.some((t) => t.includes("Calça Jeans"))).toBe(false);
    expect(itens.some((t) => /R2\s*Conjunto Guipir Blusa$/.test(t))).toBe(false); // R2 já é membro
  });

  it("sugestões: pede até 500 candidatos ordenados por nome e mostra só os 8 melhores", async () => {
    respostaPreco({ preco_efetivo: 300, soma: 300, editado: false, membros_sem_preco: [] });
    candidatosFake = Array.from({ length: 30 }, (_, i) => ({
      id: `c${i}`, ref: `C${i}`, nome: `Conjunto Modelo${i}`, fotos_modelo: null, conjunto_id: null,
    }));
    candidatosFake.push({ id: "raro", ref: "RR", nome: "Conjunto Guipir Blusa Longa", fotos_modelo: null, conjunto_id: null });
    montar();
    await esperar(() => !!campo());
    const abrir = Array.from(document.querySelectorAll("button")).find((b) => (b.textContent ?? "").includes("Adicionar produto"))!;
    await act(async () => { abrir.click(); });
    await esperar(() => texto().includes("Sugeridos"));
    expect(chamadas).toContainEqual(["modelos", "limit", 500]);
    expect(chamadas).toContainEqual(["modelos", "order", "nome"]);
    const itens = Array.from(document.querySelectorAll("[role=dialog] li button")).map((b) => b.textContent ?? "");
    expect(itens).toHaveLength(8);
    expect(itens[0]).toContain("Guipir"); // o par que divide a palavra rara vem primeiro
  });
});
