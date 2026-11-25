// @vitest-environment happy-dom
// Exportar/Visão Geral — paginação de 50 da prévia (Task 6): cálculo puro + navegação ◀ Página N de M ▶ que muda o `_offset` e re-busca.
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
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/integracao/export", () => ({ baixarExport: vi.fn() }));

import { ExportarDados } from "@/components/exportar/ExportarDados";
import { offsetDaPagina, totalPaginas } from "@/lib/exportar/paginacao";

describe("paginação (funções puras)", () => {
  it("totalPaginas: 0 itens = 0 páginas (a navegação nem aparece); arredonda para cima", () => {
    expect(totalPaginas(0, 50)).toBe(0);
    expect(totalPaginas(1, 50)).toBe(1);
    expect(totalPaginas(50, 50)).toBe(1);
    expect(totalPaginas(51, 50)).toBe(2);
    expect(totalPaginas(100, 50)).toBe(2);
    expect(totalPaginas(321, 50)).toBe(7);
  });
  it("totalPaginas: entrada inválida = 0", () => {
    expect(totalPaginas(-3, 50)).toBe(0);
    expect(totalPaginas(10, 0)).toBe(0);
    expect(totalPaginas(Number.NaN, 50)).toBe(0);
  });
  it("offsetDaPagina: página 0-based × tamanho; inválida = 0", () => {
    expect(offsetDaPagina(0, 50)).toBe(0);
    expect(offsetDaPagina(1, 50)).toBe(50);
    expect(offsetDaPagina(2, 50)).toBe(100);
    expect(offsetDaPagina(-1, 50)).toBe(0);
    expect(offsetDaPagina(2, 0)).toBe(0);
  });
});

const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function esperar() {
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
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
  await esperar();
  return container;
}
const btn = (c: HTMLElement, rotulo: string) => c.querySelector(`button[aria-label="${rotulo}"]`) as HTMLButtonElement | null;
const chamadasProduto = () => rpc.mock.calls.filter((a) => a[0] === "exportar_produtos");
const rotuloPagina = (c: HTMLElement) => c.querySelector('[data-testid="previa-pagina"]')?.textContent;
const semear = (colecao: string) => {
  const k = (chave: string) => `wish360:uipref:export:anon:integracao:${chave}`;
  localStorage.setItem(k("colecao"), JSON.stringify([colecao]));
  localStorage.setItem(k("colunas"), JSON.stringify(["nome"]));
  localStorage.setItem(k("niveis"), JSON.stringify(["1"]));
};

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});
beforeEach(() => {
  rpc.mockReset();
  localStorage.clear();
});

describe("ExportarDados — navegação de páginas da prévia (produto)", () => {
  const responder = (total: number) => {
    rpc.mockImplementation(async (nome: string, args: any) => {
      if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
      if (nome === "exportar_subcolecoes") return { data: [], error: null };
      if (nome === "exportar_produtos") return { data: { colunas: ["nome"], total, niveis: { "1": [{ nome: `p${args._offset}` }] } }, error: null };
      return { data: null, error: null };
    });
  };

  it("120 produtos = 3 páginas: avança pedindo _offset 50 e 100, volta pedindo 50; seta anterior off na 1ª e próxima off na última", async () => {
    semear("Verão");
    responder(120);
    const c = await montar();
    expect(chamadasProduto()[0][1]).toMatchObject({ _limite: 50, _offset: 0 });
    expect(rotuloPagina(c)).toBe("Página 1 de 3");
    expect(c.textContent).toContain("Mostrando 50 produtos de 120");
    expect(btn(c, "Página anterior")!.disabled).toBe(true);
    expect(btn(c, "Próxima página")!.disabled).toBe(false);

    await act(async () => { btn(c, "Próxima página")!.click(); });
    await esperar();
    expect(chamadasProduto().at(-1)![1]).toMatchObject({ _limite: 50, _offset: 50 });
    expect(rotuloPagina(c)).toBe("Página 2 de 3");
    expect(c.textContent).toContain("p50");

    await act(async () => { btn(c, "Próxima página")!.click(); });
    await esperar();
    expect(chamadasProduto().at(-1)![1]).toMatchObject({ _offset: 100 });
    expect(rotuloPagina(c)).toBe("Página 3 de 3");
    expect(c.textContent).toContain("Mostrando 20 produtos de 120"); // última fatia: 120 - 100
    expect(btn(c, "Próxima página")!.disabled).toBe(true);

    await act(async () => { btn(c, "Página anterior")!.click(); });
    await esperar();
    expect(chamadasProduto().at(-1)![1]).toMatchObject({ _offset: 50 });
    expect(rotuloPagina(c)).toBe("Página 2 de 3");
  });

  it("até 50 produtos: sem navegação", async () => {
    semear("Verão");
    responder(50);
    const c = await montar();
    expect(rotuloPagina(c)).toBeUndefined();
    expect(btn(c, "Próxima página")).toBeNull();
  });

  it("Baixar continua sem limite e sem pular nada (_limite null, _offset 0), mesmo estando na página 2", async () => {
    semear("Verão");
    responder(120);
    const c = await montar();
    await act(async () => { btn(c, "Próxima página")!.click(); });
    await esperar();
    rpc.mockClear();
    const baixar = Array.from(c.querySelectorAll("button")).find((b) => /baixar/i.test(b.textContent ?? "")) as HTMLButtonElement;
    await act(async () => { baixar.click(); });
    await esperar();
    expect(chamadasProduto()[0][1]).toMatchObject({ _limite: null, _offset: 0 });
  });

  it("tecido (RPC sem _offset): nunca mostra navegação, mesmo com total > 50, e não manda _offset", async () => {
    localStorage.setItem("wish360:uipref:export:anon:tipo:tipo", JSON.stringify(["tecido"]));
    localStorage.setItem("wish360:uipref:export:anon:tecido:categoria", JSON.stringify(["__todos__"]));
    localStorage.setItem("wish360:uipref:export:anon:tecido:colunas", JSON.stringify(["nome"]));
    localStorage.setItem("wish360:uipref:export:anon:tecido:niveis", JSON.stringify(["1"]));
    rpc.mockImplementation(async (nome: string) =>
      nome === "exportar_tecidos" ? { data: { colunas: ["nome"], total: 80, niveis: { "1": [{ nome: "Viscose" }] } }, error: null } : { data: null, error: null });
    const c = await montar();
    const chamada = rpc.mock.calls.find((a) => a[0] === "exportar_tecidos");
    expect(chamada![1]).toEqual({ _categoria: null, _campos: ["nome"], _niveis: ["1"], _limite: 50 });
    expect(rotuloPagina(c)).toBeUndefined();
  });
});
