// @vitest-environment happy-dom
// Exportar dados — Produto Relacionado (conjunto) com o recurso LIGADO. A frente do conjunto está ARQUIVADA (`RECURSOS.conjunto = false`), então a tela
// de hoje NÃO tem o toggle Separados/Agrupados nem a coluna "Preço do conjunto" (ver `exportar-configurar-guiado.test.ts`). Estes testes ligam o recurso
// por mock para manter coberto o caminho que volta junto com as migrations 20261219*: toggle, `_agrupar` na prévia e no Baixar, aviso e pref.
// Os 3 primeiros vieram de `exportar-dados-corpo.test.ts` sem mudar a asserção (só ganharam o mock do recurso).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/lib/exportar/recursos", () => ({ RECURSOS: { conjunto: true } }));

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
const baixarExport = vi.fn();
vi.mock("@/lib/integracao/export", () => ({ baixarExport: (...a: unknown[]) => baixarExport(...a) }));

import { ExportarDados } from "@/components/exportar/ExportarDados";

const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  montados.push({ unmount: () => root.unmount(), el: container });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ExportarDados)));
  });
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return container;
}
const botaoBaixar = (c: HTMLElement) =>
  Array.from(c.querySelectorAll("button")).find((b) => /baixar/i.test(b.textContent ?? "")) as HTMLButtonElement | undefined;

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});
beforeEach(() => {
  rpc.mockReset();
  baixarExport.mockReset();
  baixarExport.mockReturnValue(true); // o `baixarExport` real devolve se gerou arquivo (a tela só diz "Arquivo gerado" nesse caso)
  localStorage.clear();
  rpc.mockResolvedValue({ data: { colecoes: [], subcolecoes: [] }, error: null });
});

const semear = (colecao: string, colunas: string[], niveis: string[]) => {
  const k = (chave: string) => `wish360:uipref:export:anon:integracao:${chave}`;
  localStorage.setItem(k("colecao"), JSON.stringify([colecao]));
  localStorage.setItem(k("colunas"), JSON.stringify(colunas));
  localStorage.setItem(k("niveis"), JSON.stringify(niveis));
};
const respostas = (previa: unknown) => {
  rpc.mockImplementation(async (nome: string) => {
    if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
    if (nome === "exportar_subcolecoes") return { data: ["R1", "R2"], error: null };
    if (nome === "exportar_produtos") return { data: previa, error: null };
    return { data: null, error: null };
  });
};

describe("ExportarDados com o recurso do conjunto LIGADO", () => {
  // Produto Relacionado (conjunto): toggle Separados/Agrupados do driver produto. Pref `export/integracao/agrupar` = ["1"] (agrupado) ou [] (separado).
  const botaoModo = (c: HTMLElement, rotulo: RegExp) =>
    Array.from(c.querySelectorAll('[role="group"][aria-label="Conjuntos"] button')).find((b) => rotulo.test(b.textContent ?? "")) as HTMLButtonElement | undefined;

  it("conjuntos: default = Separados (a RPC NÃO leva _agrupar) e o toggle existe só no produto", async () => {
    semear("Verão", ["nome"], ["1"]);
    respostas({ colunas: ["nome"], total: 3, niveis: { "1": [{ nome: "Vestido A" }] } });
    const c = await montar();
    expect(botaoModo(c, /separados/i)?.getAttribute("aria-pressed")).toBe("true");
    expect(botaoModo(c, /agrupados/i)?.getAttribute("aria-pressed")).toBe("false");
    const chamada = rpc.mock.calls.find((a) => a[0] === "exportar_produtos");
    expect(chamada?.[1]).not.toHaveProperty("_agrupar");
    expect(c.querySelector('[data-testid="aviso-agrupado"]')).toBeNull();
  });

  it("conjuntos: clicar em Agrupados grava a pref ['1'], refaz a prévia com _agrupar true e Baixar também; voltar a Separados limpa", async () => {
    semear("Verão", ["nome"], ["1"]);
    respostas({ colunas: ["nome"], total: 3, niveis: { "1": [{ nome: "Conjunto: A + B" }] } });
    const c = await montar();
    rpc.mockClear();
    await act(async () => { botaoModo(c, /agrupados/i)!.click(); });
    for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(JSON.parse(localStorage.getItem("wish360:uipref:export:anon:integracao:agrupar") ?? "null")).toEqual(["1"]);
    const previa = rpc.mock.calls.filter((a) => a[0] === "exportar_produtos").pop();
    expect(previa?.[1]).toEqual({ _colecao: "Verão", _subcolecao: null, _campos: ["nome"], _niveis: ["1"], _limite: 50, _offset: 0, _agrupar: true });
    expect(c.querySelector('[data-testid="aviso-agrupado"]')).toBeTruthy();
    expect(c.textContent).toContain("conjuntos e produtos");
    rpc.mockClear();
    await act(async () => { botaoBaixar(c)!.click(); });
    for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const baixa = rpc.mock.calls.find((a) => a[0] === "exportar_produtos");
    expect(baixa?.[1]).toEqual({ _colecao: "Verão", _subcolecao: null, _campos: ["nome"], _niveis: ["1"], _limite: null, _offset: 0, _agrupar: true });
    rpc.mockClear();
    await act(async () => { botaoModo(c, /separados/i)!.click(); });
    for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(JSON.parse(localStorage.getItem("wish360:uipref:export:anon:integracao:agrupar") ?? "null")).toEqual([]);
    expect(rpc.mock.calls.filter((a) => a[0] === "exportar_produtos").pop()?.[1]).not.toHaveProperty("_agrupar");
  });

  it("conjuntos: pref ['1'] salva abre já Agrupados", async () => {
    localStorage.setItem("wish360:uipref:export:anon:integracao:agrupar", JSON.stringify(["1"]));
    semear("Verão", ["nome"], ["1"]);
    respostas({ colunas: ["nome"], total: 1, niveis: { "1": [{ nome: "Vestido A" }] } });
    const c = await montar();
    expect(botaoModo(c, /agrupados/i)?.getAttribute("aria-pressed")).toBe("true");
    expect(rpc.mock.calls.find((a) => a[0] === "exportar_produtos")?.[1]).toHaveProperty("_agrupar", true);
  });

  it("recurso ligado: 'Preço do conjunto' volta à lista (e 'Marcar tudo' o inclui)", async () => {
    semear("Verão", ["nome"], ["1"]);
    respostas({ colunas: ["nome"], total: 1, niveis: { "1": [{ nome: "Vestido A" }] } });
    const c = await montar();
    await act(async () => { Array.from(c.querySelectorAll("button")).find((x) => /configurar/i.test(x.textContent ?? ""))!.click(); });
    for (let i = 0; i < 2; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(document.body.querySelector("#exportar-col-preco_conjunto")).toBeTruthy();
    expect(document.body.querySelector("#exportar-col-tamanho")).toBeNull(); // nível 3 segue fora da tela
    const marcarTudo = Array.from(document.body.querySelectorAll("button")).find((x) => /^marcar tudo$/i.test(x.textContent ?? ""))!;
    await act(async () => { marcarTudo.click(); });
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const pref = JSON.parse(localStorage.getItem("wish360:uipref:export:anon:integracao:colunas")!) as string[];
    expect(pref).toContain("preco_conjunto");
    expect(pref).not.toContain("tamanho");
    expect(pref).not.toContain("cor_base"); // nível SKU
  });
});
