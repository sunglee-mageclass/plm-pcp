// @vitest-environment happy-dom
// Exportar dados — prop `modo`: "exportar" = Baixar + só-leitura; "visao-geral" = sem Baixar, edição inline (produto) + Salvar.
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

import { ExportarDados } from "@/components/exportar/ExportarDados";

const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function montar(modo?: "exportar" | "visao-geral") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  montados.push({ unmount: () => root.unmount(), el: container });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ExportarDados, modo ? { modo } : {})));
  });
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return container;
}
const botao = (c: HTMLElement, re: RegExp) =>
  Array.from(c.querySelectorAll("button")).find((b) => re.test(b.textContent ?? "")) as HTMLButtonElement | undefined;

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});

beforeEach(() => {
  rpc.mockReset();
  localStorage.clear();
  const k = (chave: string) => `wish360:uipref:export:anon:integracao:${chave}`;
  localStorage.setItem(k("colecao"), JSON.stringify(["Verão"]));
  localStorage.setItem(k("colunas"), JSON.stringify(["nome", "ncm"]));
  localStorage.setItem(k("niveis"), JSON.stringify(["1"]));
  rpc.mockImplementation(async (nome: string) => {
    if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
    if (nome === "exportar_subcolecoes") return { data: [], error: null };
    if (nome === "exportar_produtos") {
      return {
        data: {
          colunas: ["nome", "ncm"],
          total: 1,
          niveis: { "1": [{ nome: "Vestido A", ncm: "6104", _modelo_id: "m1", _rev: 3, _origem: "interno", _integracao_estado: "nao_integravel" }] },
        },
        error: null,
      };
    }
    if (nome === "exportar_salvar_produtos") return { data: [{ modelo_id: "m1", status: "salvo", rev_novo: 4 }], error: null };
    return { data: null, error: null };
  });
});

function digitar(input: HTMLInputElement, valor: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const inputNcm = (c: HTMLElement) => c.querySelector('input[aria-label="NCM (editar)"]') as HTMLInputElement | null;

describe("ExportarDados › modo", () => {
  it("modo exportar (padrão): Baixar presente, nenhum campo de edição e nenhum Salvar", async () => {
    const c = await montar();
    expect(c.textContent).toContain("Vestido A");
    expect(botao(c, /baixar/i)).toBeTruthy();
    expect(c.querySelectorAll('input[aria-label$="(editar)"]').length).toBe(0);
    expect(botao(c, /^\s*salvar/i)).toBeUndefined();
  });

  it("modo visao-geral: sem Baixar; campo editável no produto; Salvar só aparece depois de editar e grava com o rev da linha", async () => {
    const c = await montar("visao-geral");
    expect(botao(c, /baixar/i)).toBeUndefined();
    expect(botao(c, /^\s*salvar/i)).toBeUndefined();
    const ncm = inputNcm(c);
    expect(ncm).toBeTruthy();
    digitar(ncm!, "6109");
    const salvar = botao(c, /^\s*salvar/i);
    expect(salvar).toBeTruthy();
    expect(salvar!.disabled).toBe(false);
    await act(async () => { salvar!.click(); await new Promise((r) => setTimeout(r, 0)); });
    const chamada = rpc.mock.calls.find((a) => a[0] === "exportar_salvar_produtos");
    expect(chamada?.[1]).toEqual({ _itens: [{ modelo_id: "m1", rev: 3, campos: { ncm: "6109" } }] });
    // salvo → sai de `sujas` (o Salvar some)
    for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(botao(c, /^\s*salvar/i)).toBeUndefined();
  });
});
