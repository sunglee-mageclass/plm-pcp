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
import { MSG_NCM_INVALIDO } from "@/lib/ncm";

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

  it("modo exportar: o seletor de Tipo (4 tipos) aparece no Dialog (regressão — a restrição de tipo é só da Visão Geral)", async () => {
    const c = await montar(); // exportar
    expect(document.body.querySelector("#exportar-tipo")).toBeNull();
    await act(async () => { botao(c, /configurar/i)!.click(); });
    expect(document.body.querySelector("#exportar-tipo")).toBeTruthy();
  });

  it("modo visao-geral: sem Baixar; campo editável no produto; Salvar só aparece depois de editar e grava com o rev da linha", async () => {
    const c = await montar("visao-geral");
    expect(botao(c, /baixar/i)).toBeUndefined();
    expect(botao(c, /^\s*salvar/i)).toBeUndefined();
    const ncm = inputNcm(c);
    expect(ncm).toBeTruthy();
    digitar(ncm!, "6109.10.00");
    expect(inputNcm(c)!.value).toBe("61091000"); // NCM só com 8 números: o ponto não entra
    const salvar = botao(c, /^\s*salvar/i);
    expect(salvar).toBeTruthy();
    expect(salvar!.disabled).toBe(false);
    await act(async () => { salvar!.click(); await new Promise((r) => setTimeout(r, 0)); });
    const chamada = rpc.mock.calls.find((a) => a[0] === "exportar_salvar_produtos");
    expect(chamada?.[1]).toEqual({ _itens: [{ modelo_id: "m1", rev: 3, campos: { ncm: "61091000" } }] });
    // salvo → sai de `sujas` (o Salvar some)
    for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(botao(c, /^\s*salvar/i)).toBeUndefined();
  });

  // NCM só com 8 números (dono, 11/12): NCM editado que não fecha 8 = célula em vermelho + Salvar TRAVADO com o aviso (nada vai ao servidor).
  it("modo visao-geral: NCM editado que não fecha 8 números trava o Salvar com o aviso; completar os 8 destrava", async () => {
    const c = await montar("visao-geral");
    const ncm = inputNcm(c)!;
    expect(ncm.value).toBe("6104"); // o NCM ANTIGO da linha (curto) aparece como veio e NÃO acusa nada
    expect(ncm.getAttribute("aria-invalid")).toBeNull();
    digitar(ncm, "6109");
    expect(inputNcm(c)!.getAttribute("aria-invalid")).toBe("true");
    expect(c.querySelector('[data-testid="aviso-ncm-invalido"]')?.textContent).toBe(MSG_NCM_INVALIDO);
    expect(botao(c, /^\s*salvar/i)!.disabled).toBe(true);
    await act(async () => { botao(c, /^\s*salvar/i)!.click(); await new Promise((r) => setTimeout(r, 0)); });
    expect(rpc.mock.calls.find((a) => a[0] === "exportar_salvar_produtos")).toBeUndefined();
    digitar(inputNcm(c)!, "61091000");
    expect(c.querySelector('[data-testid="aviso-ncm-invalido"]')).toBeNull();
    expect(botao(c, /^\s*salvar/i)!.disabled).toBe(false);
  });

  it("grade vira COLUNA na prévia: o servidor devolve gplan__/greal__ e a tabela as mostra (mestre marcado, nível Cor)", async () => {
    const k = (chave: string) => `wish360:uipref:export:anon:integracao:${chave}`;
    localStorage.setItem(k("colunas"), JSON.stringify(["nome", "grade_qtd_planejada", "grade_qtd_real"]));
    localStorage.setItem(k("niveis"), JSON.stringify(["1", "2"]));
    rpc.mockImplementation(async (nome: string) => {
      if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
      if (nome === "exportar_subcolecoes") return { data: [], error: null };
      if (nome === "exportar_produtos") {
        return {
          data: {
            colunas: ["nome", "gplan__40|M", "greal__40|M"],
            total: 1,
            niveis: { "1": [{ nome: "Vestido A", _modelo_id: "m1", _rev: 3, _origem: "interno", _integracao_estado: "nao_integravel" }] },
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });
    const c = await montar("visao-geral");
    const ths = Array.from(c.querySelectorAll("th")).map((t) => t.textContent ?? "");
    expect(ths.some((t) => t.includes("M (plan)"))).toBe(true);
    expect(ths.some((t) => t.includes("M (real)"))).toBe(true);
    // Grade aparece em SKU (total por tamanho) E em Cor (por variante): não há mais aviso/botão "mostrar só o nível Cor".
    expect(botao(c, /mostrar só o nível cor/i)).toBeUndefined();
  });

  it("Visão Geral: nome e preço de venda viram campo editável (input / MoneyInput) e editar acende o Salvar", async () => {
    const k = (chave: string) => `wish360:uipref:export:anon:integracao:${chave}`;
    localStorage.setItem(k("colunas"), JSON.stringify(["nome", "preco_venda"]));
    localStorage.setItem(k("niveis"), JSON.stringify(["1"]));
    rpc.mockImplementation(async (nome: string) => {
      if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
      if (nome === "exportar_subcolecoes") return { data: [], error: null };
      if (nome === "exportar_produtos") {
        return {
          data: {
            colunas: ["nome", "preco_venda"],
            total: 1,
            niveis: { "1": [{ nome: "Vestido A", preco_venda: 100, _modelo_id: "m1", _rev: 3, _origem: "interno", _integracao_estado: "nao_integravel" }] },
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });
    const c = await montar("visao-geral");
    const nome = c.querySelector('input[aria-label="Nome (editar)"]') as HTMLInputElement | null;
    expect(nome).toBeTruthy();
    expect(c.querySelector('input[aria-label="Preço de venda (editar)"]')).toBeTruthy();
    digitar(nome!, "Vestido B");
    expect(botao(c, /^\s*salvar/i)).toBeTruthy();
  });

  it("Configurar: a prévia fica no topo e os seletores só aparecem no Dialog (abre e fecha em 'Concluído')", async () => {
    const c = await montar("visao-geral");
    expect(c.querySelector("table")).toBeTruthy();
    // Visão Geral é SÓ tipo Produto: o seletor de Tipo NÃO existe (nem fora nem dentro do Dialog).
    expect(document.body.querySelector("#exportar-tipo")).toBeNull();
    expect(document.body.querySelector("#exportar-nivel-1")).toBeNull();
    await act(async () => { botao(c, /configurar/i)!.click(); });
    expect(document.body.querySelector("#exportar-tipo")).toBeNull(); // sem seletor de tipo na Visão Geral
    expect(document.body.querySelector("#exportar-nivel-1")).toBeTruthy(); // níveis/colunas/recorte moram no Dialog
    expect(document.body.querySelector("#exportar-nivel-3")).toBeNull(); // "Até tamanho" saiu
    await act(async () => { botao(document.body, /concluído/i)!.click(); });
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(document.body.querySelector("#exportar-nivel-1")).toBeNull();
    expect(c.querySelector("table")).toBeTruthy();
  });

  it("Visão Geral: níveis é ESCOLHA ÚNICA (radio) — marcar um substitui o outro", async () => {
    localStorage.setItem("wish360:uipref:export:anon:integracao:niveis", JSON.stringify(["1", "2"])); // legado com 2
    const c = await montar("visao-geral");
    await act(async () => { botao(c, /configurar/i)!.click(); });
    const r1 = document.body.querySelector("#exportar-nivel-1") as HTMLInputElement;
    const r2 = document.body.querySelector("#exportar-nivel-2") as HTMLInputElement;
    expect(r1.type).toBe("radio"); // escolha única na Visão Geral
    // pref legado com 2 níveis cai para 1 (o menor): só o SKU marcado
    expect(r1.checked).toBe(true);
    expect(r2.checked).toBe(false);
    await act(async () => { r2.click(); });
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((rz) => setTimeout(rz, 0)); });
    // marcar Cor substitui: a pref fica só com "2"
    expect(JSON.parse(localStorage.getItem("wish360:uipref:export:anon:integracao:niveis")!)).toEqual(["2"]);
  });

  it("Visão Geral: preço só-leitura aparece com VÍRGULA (sistema usa vírgula)", async () => {
    const k = (chave: string) => `wish360:uipref:export:anon:integracao:${chave}`;
    localStorage.setItem(k("colunas"), JSON.stringify(["nome", "preco_venda"]));
    localStorage.setItem(k("niveis"), JSON.stringify(["1"]));
    rpc.mockImplementation(async (nome: string) => {
      if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
      if (nome === "exportar_subcolecoes") return { data: [], error: null };
      if (nome === "exportar_produtos") {
        return {
          data: {
            colunas: ["nome", "preco_venda"],
            total: 1,
            // revenda → preço de venda é comprado/derivado = só-leitura; deve exibir com vírgula na Visão Geral
            niveis: { "1": [{ nome: "Camisa", preco_venda: 1234.5, _modelo_id: "m9", _rev: 2, _origem: "revenda", _integracao_estado: "nao_integravel" }] },
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });
    const c = await montar("visao-geral");
    expect(c.textContent).toContain("1.234,50"); // vírgula pt-BR, não "1234.5"
    expect(c.textContent).not.toContain("1234.5");
  });
});
