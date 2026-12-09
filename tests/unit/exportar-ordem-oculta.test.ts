// @vitest-environment happy-dom
// Exportar dados — reordenar colunas na PRÉVIA não apaga a posição das colunas OCULTAS (outro nível) na pref `ordem`: a prévia só conhece as
// visíveis e grava `ordem` por `mesclarOrdem`. O arraste real (dnd-kit) não roda no happy-dom: a PreviaTabela vira um botão que "arrasta" (inverte).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { tenant_id: "t1" }, error: null }),
          order: async () => ({ data: [], error: null }),
        }),
      }),
    }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, loading: false, canView: () => true, canEdit: () => true }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/integracao/export", () => ({ baixarExport: vi.fn() }));
vi.mock("@/components/exportar/PreviaTabela", () => ({
  PreviaTabela: (p: { colunas: string[]; setOrdem: (v: string[]) => void }) =>
    createElement("button", { type: "button", "data-testid": "arrastar", "data-colunas": p.colunas.join(","), onClick: () => p.setOrdem([...p.colunas].reverse()) }, "arrastar"),
}));

import { ExportarDados } from "@/components/exportar/ExportarDados";

const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function folgar(n = 4) {
  for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
async function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  montados.push({ unmount: () => root.unmount(), el: container });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ExportarDados)));
  });
  await folgar(6);
  return container;
}
afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});

const k = (chave: string) => `wish360:uipref:export:anon:integracao:${chave}`;
const lerPref = (chave: string) => JSON.parse(localStorage.getItem(k(chave)) ?? "null");

beforeEach(() => {
  rpc.mockReset();
  localStorage.clear();
  localStorage.setItem(k("colecao"), JSON.stringify(["Verão"]));
  localStorage.setItem(k("colunas"), JSON.stringify(["nome", "cor_base", "lancamento"]));
  localStorage.setItem(k("ordem"), JSON.stringify(["lancamento", "cor_base", "nome"]));
  localStorage.setItem(k("niveis"), JSON.stringify(["1"]));
  rpc.mockImplementation(async (nome: string) => {
    if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
    if (nome === "exportar_subcolecoes") return { data: [], error: null };
    if (nome === "exportar_produtos") return { data: { colunas: ["lancamento", "nome"], total: 1, niveis: { "1": [{ nome: "x", lancamento: "1" }] } }, error: null };
    return { data: null, error: null };
  });
});

describe("reordenar na prévia (nível SKU, 'Cor base' oculta)", () => {
  it("a prévia mostra só as visíveis, na ordem salva; arrastar grava `ordem` sem perder o lugar da oculta, e o nível Cor a reapresenta ali", async () => {
    const c = await montar();
    const previa = () => c.querySelector('[data-testid="arrastar"]') as HTMLButtonElement;
    expect(previa().getAttribute("data-colunas")).toBe("lancamento,nome"); // "cor_base" oculta
    await act(async () => { previa().click(); });
    await folgar(2);
    // visíveis trocaram de lugar; "cor_base" ficou no meio, onde estava
    expect(lerPref("ordem")).toEqual(["nome", "cor_base", "lancamento"]);
    // no nível Cor a coluna reaparece na posição que tinha (não vai para o fim)
    const botaoConfigurar = Array.from(c.querySelectorAll("button")).find((b) => /configurar/i.test(b.textContent ?? ""))!;
    await act(async () => { botaoConfigurar.click(); });
    await folgar(2);
    await act(async () => { (document.body.querySelector("#exportar-nivel-2") as HTMLButtonElement).click(); });
    await folgar(3);
    const ultima = rpc.mock.calls.filter((a) => a[0] === "exportar_produtos").pop()?.[1] as { _campos: string[] };
    expect(ultima._campos).toEqual(["nome", "cor_base", "lancamento"]);
  });
});

// Revisão da Task 3 (achado IMPORTANTE): quem NUNCA arrastou tem a pref `ordem` VAZIA — o estado padrão. A posição da coluna oculta marcada tem de
// vir da ordem EFETIVA (a das marcadas, na ordem do catálogo), não da pref crua: com a pref vazia não há posição nenhuma para preservar.
describe("reordenar na prévia com a pref `ordem` VAZIA (estado padrão de quem nunca arrastou)", () => {
  it("'Cor base' (oculta no nível SKU) mantém o lugar que tinha na ordem efetiva: arrastar Nome para o fim grava [grupo, cor_base, nome]; no nível Cor ela aparece no MEIO", async () => {
    localStorage.removeItem(k("ordem")); // nunca arrastou
    localStorage.setItem(k("colunas"), JSON.stringify(["nome", "cor_base", "grupo"]));
    rpc.mockImplementation(async (nome: string, args: { _campos?: string[] }) => {
      if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
      if (nome === "exportar_subcolecoes") return { data: [], error: null };
      if (nome === "exportar_produtos") return { data: { colunas: args._campos, total: 1, niveis: { "1": [{ nome: "x", grupo: "g", cor_base: "c" }], "2": [{ nome: "x", grupo: "g", cor_base: "c" }] } }, error: null };
      return { data: null, error: null };
    });
    const c = await montar();
    const previa = () => c.querySelector('[data-testid="arrastar"]') as HTMLButtonElement;
    expect(previa().getAttribute("data-colunas")).toBe("nome,grupo"); // "cor_base" oculta: a prévia só enxerga as visíveis
    await act(async () => { previa().click(); }); // "arrasta": inverte → [grupo, nome]
    await folgar(2);
    expect(lerPref("ordem")).toEqual(["grupo", "cor_base", "nome"]); // a oculta ficou ENTRE as duas, onde estava
    // o nível Cor reapresenta a coluna nessa posição (e não no fim)
    const botaoConfigurar = Array.from(c.querySelectorAll("button")).find((b) => /configurar/i.test(b.textContent ?? ""))!;
    await act(async () => { botaoConfigurar.click(); });
    await folgar(2);
    await act(async () => { (document.body.querySelector("#exportar-nivel-2") as HTMLButtonElement).click(); });
    await folgar(3);
    const ultima = rpc.mock.calls.filter((a) => a[0] === "exportar_produtos").pop()?.[1] as { _campos: string[] };
    expect(ultima._campos).toEqual(["grupo", "cor_base", "nome"]);
  });
});

// Revisão da Task 4 (M1): a ordem também guarda o lugar da coluna DESMARCADA (a pessoa pode remarcá-la depois e ela volta ao lugar que tinha).
describe("reordenar na prévia com uma coluna DESMARCADA que tem posição na `ordem`", () => {
  it("desmarca 'Preço de venda' (1º), arrasta Nome para a frente e remarca: 'Preço de venda' volta ao 1º lugar", async () => {
    localStorage.setItem(k("colunas"), JSON.stringify(["preco_venda", "ref_sku", "nome"]));
    localStorage.setItem(k("ordem"), JSON.stringify(["preco_venda", "ref_sku", "nome"]));
    rpc.mockImplementation(async (nome: string, args: { _campos?: string[] }) => {
      if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
      if (nome === "exportar_subcolecoes") return { data: [], error: null };
      if (nome === "exportar_produtos") return { data: { colunas: args._campos, total: 1, niveis: { "1": [{ nome: "x", ref_sku: "r", preco_venda: 1 }] } }, error: null };
      return { data: null, error: null };
    });
    const c = await montar();
    const previa = () => c.querySelector('[data-testid="arrastar"]') as HTMLButtonElement;
    const botaoConfigurar = Array.from(c.querySelectorAll("button")).find((b) => /configurar/i.test(b.textContent ?? ""))!;
    await act(async () => { botaoConfigurar.click(); });
    await folgar(2);
    const caixa = (key: string) => document.body.querySelector(`#exportar-col-${key}`) as HTMLButtonElement;
    await act(async () => { caixa("preco_venda").click(); }); // desmarca o 1º
    await folgar(3);
    expect(lerPref("colunas")).toEqual(["nome", "ref_sku"]); // a pref sai na ordem do catálogo
    expect(previa().getAttribute("data-colunas")).toBe("ref_sku,nome"); // a prévia, na ordem do usuário (`ordem`)
    await act(async () => { previa().click(); }); // "arrasta": inverte → [nome, ref_sku]
    await folgar(2);
    expect(lerPref("ordem")).toEqual(["preco_venda", "nome", "ref_sku"]); // a desmarcada guardou o 1º lugar
    await act(async () => { caixa("preco_venda").click(); }); // remarca
    await folgar(3);
    expect(previa().getAttribute("data-colunas")).toBe("preco_venda,nome,ref_sku");
    const ultima = rpc.mock.calls.filter((a) => a[0] === "exportar_produtos").pop()?.[1] as { _campos: string[] };
    expect(ultima._campos).toEqual(["preco_venda", "nome", "ref_sku"]);
  });
});
