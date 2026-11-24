// @vitest-environment happy-dom
// [Relatório personalizável T11] Abrir um salvo × filtros persistidos da barra — RENDER real (react-dom/client + happy-dom), supabase mockado.
//   F1: abrir A (colecoes=[c1]) → editar o filtro (c2) → alternar Salvos↔Montar SEM abrir nada → a edição é PRESERVADA (a carga é consumida).
//   Abrir outro relatório depois aplica os filtros dele de novo (carga nova).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.hoisted(() => vi.fn());
const store = vi.hoisted(() => ({ m: new Map<string, string[]>(), ls: new Set<() => void>() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: rpcMock } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false, canView: () => true, canEdit: () => true }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/lib/print", () => ({ printWithImages: vi.fn() }));
// Persistido em memória (sobrevive a remontar a barra, como o `user_ui_prefs`).
vi.mock("@/hooks/useFilterState", () => ({
  useFilterState: (_s: string, key: string, initial: string[]) => {
    const v = useSyncExternalStore((cb) => { store.ls.add(cb); return () => store.ls.delete(cb); }, () => store.m.get(key) ?? initial);
    return [v, (n: string[]) => { store.m.set(key, n); store.ls.forEach((f) => f()); }] as const;
  },
}));
// Filtro mockado: um botão por filtro multi ("editar" = escolher c2) e o valor atual em texto.
vi.mock("@/components/shared/filters", () => ({
  FilterButton: ({ filters }: { filters: { label: string; value: unknown; onChange: (v: string[]) => void; single?: boolean }[] }) =>
    createElement("div", null, filters.filter((f) => !f.single).map((f) => createElement("span", { key: f.label },
      createElement("button", { "data-edit": f.label, onClick: () => f.onChange(["c2"]) }, `editar ${f.label}`),
      createElement("i", { "data-val": f.label }, (f.value as string[]).join(","))))),
}));
vi.mock("@/components/shared/PeriodoPicker", () => ({ PeriodoPicker: () => null }));

const { RelatoriosTab } = await import("@/components/dashboard/relatorio/RelatoriosTab");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

const cfg = (colecoes: string[]) => ({
  v: 1, eixos: ["categoria"], medidas: ["n_produtos"], filtros: { colecoes }, periodo: { base: "mes_ano_card" },
  grafico: { tipo: "barras" }, opcoes: { subtotais: true, desc: true },
});
const salvo = (id: string, nome: string, colecoes: string[]) => ({ id, nome, descricao: null, config: cfg(colecoes), compartilhado: false, aberto_em: "2026-11-24T00:00:00Z" });
const VAZIO = { colecoes: [], subcolecoes: [], linhas: [], grupos: [], categorias: [], estilistas: [], etapas: [], origens: [] };

let root: Root | null = null;
let host: HTMLElement | null = null;
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const botao = (txt: string) => (Array.from(document.querySelectorAll("button")) as HTMLButtonElement[]).find((b) => b.textContent?.trim().includes(txt));
const clicar = async (b: Element | null | undefined) => {
  if (!b) throw new Error("elemento não encontrado");
  await act(async () => { (b as HTMLElement).click(); });
  await tick(10);
};
const valor = (label: string) => document.querySelector(`[data-val="${label}"]`)?.textContent;
/** Clica "Gerar relatório" e devolve os filtros.colecoes que foram para a RPC `relatorio_executar`. */
async function colecoesGeradas() {
  rpcMock.mockClear();
  await clicar(botao("Gerar relatório"));
  const c = rpcMock.mock.calls.find((x) => x[0] === "relatorio_executar");
  return (c?.[1] as any)?._config?.filtros?.colecoes as string[] | undefined;
}

beforeEach(() => {
  store.m.clear();
  rpcMock.mockReset();
  rpcMock.mockImplementation(async (nome: string, args: any) => {
    if (nome === "relatorio_opcoes") return { data: { ...VAZIO, colecoes: [{ id: "c1", nome: "C1" }, { id: "c2", nome: "C2" }, { id: "c3", nome: "C3" }] }, error: null };
    if (nome === "relatorios_listar") return { data: { apagados: 0, meus: [salvo("a", "Relatório A", ["c1"]), salvo("b", "Relatório B", ["c3"])], da_loja: [] }, error: null };
    if (nome === "relatorio_abrir") {
      const s = args._id === "a" ? salvo("a", "Relatório A", ["c1"]) : salvo("b", "Relatório B", ["c3"]);
      return { data: { ...s, dono: true }, error: null };
    }
    if (nome === "relatorio_executar") return { data: { linhas: [], total_base: 0, avisos: [], truncado: false, gerado_em: "x" }, error: null };
    return { data: null, error: null };
  });
});
afterEach(async () => { if (root) await act(async () => root!.unmount()); host?.remove(); root = null; host = null; });

async function montar() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(RelatoriosTab, {}))); });
  await tick(20);
}
const abrirSalvo = async (nome: string) => {
  await clicar(botao("Salvos"));
  await tick(20);
  const li = Array.from(document.querySelectorAll("li")).find((l) => l.textContent?.includes(nome));
  await clicar(li?.querySelector("button")); // 1º botão da linha = Abrir
  await tick(20);
};

describe("[Relatório T11] abrir um salvo × filtros da barra", () => {
  it("abrir A mostra os filtros de A; editar e alternar Salvos↔Montar PRESERVA a edição (F1)", async () => {
    await montar();
    await abrirSalvo("Relatório A");
    expect(valor("Coleção")).toBe("c1");
    expect(await colecoesGeradas()).toEqual(["c1"]);

    await clicar(document.querySelector('[data-edit="Coleção"]'));
    expect(valor("Coleção")).toBe("c2");

    await clicar(botao("Salvos"));
    await clicar(botao("Montar"));
    expect(valor("Coleção")).toBe("c2"); // NÃO volta para c1
    expect(await colecoesGeradas()).toEqual(["c2"]);
  });

  it("abrir outro relatório depois aplica os filtros dele (carga nova)", async () => {
    await montar();
    await abrirSalvo("Relatório A");
    await clicar(document.querySelector('[data-edit="Coleção"]'));
    await abrirSalvo("Relatório B");
    expect(valor("Coleção")).toBe("c3");
    expect(await colecoesGeradas()).toEqual(["c3"]);
  });
});
