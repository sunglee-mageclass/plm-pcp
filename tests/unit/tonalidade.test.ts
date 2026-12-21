// @vitest-environment happy-dom
// Deploy C Item 2 — Tonalidade da Cor apelido: lib pura, tradução de erro, AttributeTab (criar/editar legado/busca),
// Exportar (Produto/Tecido/Aviamento, somente leitura), Importar (export-adapter sem coluna desconhecida) e Relatórios.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const insertSpy = vi.fn();
const updateSpy = vi.fn();
const mockRows: Record<string, unknown>[] = [];
const mockCores: Record<string, unknown>[] = [{ id: "cor-1", nome: "Azul" }];

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        order: async () => ({
          data: table === "cores" ? mockCores : mockRows,
          error: null,
        }),
        eq: () => ({
          order: async () => ({ data: mockRows, error: null }),
        }),
      }),
      insert: async (payload: unknown) => {
        insertSpy(payload);
        return { error: null };
      },
      update: (payload: unknown) => ({
        eq: (_col: string, id: string) => ({
          select: async () => {
            updateSpy({ id, payload });
            return { data: [{ id }], error: null };
          },
        }),
      }),
      delete: () => ({
        eq: () => ({ select: async () => ({ data: [{ id: "1" }], error: null }) }),
      }),
    }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ isAdmin: true, isTenantAdmin: true, isSuperAdmin: false, canEdit: () => true }),
}));
vi.mock("@tanstack/react-router", () => ({
  useBlocker: () => ({ status: "idle", proceed: vi.fn(), reset: vi.fn() }),
}));
vi.mock("@/components/RequirePermission", () => ({
  useReadOnly: () => false,
}));
const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    error: (...a: unknown[]) => toastError(...a),
    success: (...a: unknown[]) => toastSuccess(...a),
  },
}));

import {
  TONALIDADES,
  rotuloTonalidade,
  rotuloFiltroTonalidade,
  mensagemTonalidade,
  MSG_TONALIDADE_OBRIGATORIA,
  MSG_TONALIDADE_NAO_LIMPAR,
} from "@/lib/tonalidade";
import { mensagemErro } from "@/lib/erro-mensagem";
import { AttributeTab, type AttributeTabConfig } from "@/components/attribute-tab";
import { CAMPO_EXPORT_BY_KEY } from "@/lib/integracao/campos-export";
import { CAMPOS_TECIDO, CAMPOS_AVIAMENTO } from "@/lib/exportar/campos-por-tipo";
import { EDITAVEL_BY_KEY, ehEditavel } from "@/lib/exportar/colunas-editaveis";
import { MAPA_EXPORT, adaptarExportProdutoDetalhado } from "@/lib/import/export-adapter";
import { DIM_BY_KEY } from "@/lib/relatorio/catalogo";
import { validarConfig } from "@/lib/relatorio/config";
import { resumoFiltros } from "@/lib/relatorio/exportar";

const CONFIG_APELIDO: AttributeTabConfig = {
  table: "cores_apelido",
  nameField: "nome",
  singular: "Cor apelido",
  plural: "Cores apelido",
  extraText: { field: "sigla_sku", label: "Sigla SKU", maxLength: 10 },
  extraEnum: { field: "tonalidade", label: "Tonalidade", options: [...TONALIDADES], requiredOnCreate: true },
  extra: { field: "cor_base_id", label: "Cor base", from: "cores", optionLabel: "nome", required: true },
  extraFirst: true,
  usage: [],
};

const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function montarTab(cfg: AttributeTabConfig = CONFIG_APELIDO) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  montados.push({ unmount: () => root.unmount(), el });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(AttributeTab, { config: cfg })));
  });
  for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return el;
}

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});
beforeEach(() => {
  insertSpy.mockReset();
  updateSpy.mockReset();
  toastError.mockReset();
  toastSuccess.mockReset();
  mockRows.splice(0, mockRows.length);
});

describe("tonalidade: lib pura e tradução de erros", () => {
  it("opções fixas e rótulos Claro / Médio / Escuro", () => {
    expect(TONALIDADES).toEqual([
      { value: "claro", label: "Claro" },
      { value: "medio", label: "Médio" },
      { value: "escuro", label: "Escuro" },
    ]);
    expect(rotuloTonalidade("claro")).toBe("Claro");
    expect(rotuloTonalidade("medio")).toBe("Médio");
    expect(rotuloTonalidade("escuro")).toBe("Escuro");
    expect(rotuloTonalidade(null)).toBe("");
    expect(rotuloTonalidade(undefined)).toBe("");
    expect(rotuloTonalidade("invalido")).toBe("");
    expect(rotuloFiltroTonalidade("__sem__")).toBe("Sem tonalidade");
    expect(rotuloFiltroTonalidade("medio")).toBe("Médio");
  });

  it("mensagemErro traduz P0001 tonalidade_obrigatoria (criar e limpar)", () => {
    expect(mensagemTonalidade("P0001", "tonalidade_obrigatoria: informe claro, medio ou escuro")).toBe(MSG_TONALIDADE_OBRIGATORIA);
    expect(mensagemTonalidade("P0001", "tonalidade_obrigatoria: nao pode limpar tonalidade ja preenchida")).toBe(MSG_TONALIDADE_NAO_LIMPAR);
    expect(mensagemErro({ code: "P0001", message: "tonalidade_obrigatoria: informe claro, medio ou escuro" }, "fallback")).toBe(MSG_TONALIDADE_OBRIGATORIA);
    expect(mensagemErro({ code: "P0001", message: "tonalidade_obrigatoria: nao pode limpar tonalidade ja preenchida" }, "fallback")).toBe(MSG_TONALIDADE_NAO_LIMPAR);
  });
});

describe("AttributeTab — Cor apelido com Tonalidade", () => {
  it("exibe Claro / Médio / Escuro / — (legado NULL) na tabela e filtra por tonalidade na busca sem acento", async () => {
    mockRows.push(
      { id: "a1", nome: "Bebê", cor_base_id: "cor-1", tonalidade: "claro", sigla_sku: "BB" },
      { id: "a2", nome: "Royal", cor_base_id: "cor-1", tonalidade: "medio", sigla_sku: "RY" },
      { id: "a3", nome: "Marinho", cor_base_id: "cor-1", tonalidade: "escuro", sigla_sku: "MR" },
      { id: "a4", nome: "Legado", cor_base_id: "cor-1", tonalidade: null, sigla_sku: null },
    );
    const el = await montarTab();
    expect(el.textContent).toContain("Tonalidade");
    expect(el.textContent).toContain("Claro");
    expect(el.textContent).toContain("Médio");
    expect(el.textContent).toContain("Escuro");
    expect(el.textContent).toContain("Legado");

    // Busca sem acento ("medio") casa "Médio" (Royal)
    const busca = el.querySelector('input[placeholder*="Buscar"]') as HTMLInputElement;
    expect(busca).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(busca, "medio");
      busca.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(el.textContent).toContain("Royal");
    expect(el.textContent).not.toContain("Marinho");
    expect(el.textContent).not.toContain("Legado");
  });

  it("edição inline de registro antigo com tonalidade NULL permite salvar nome sem preencher tonalidade", async () => {
    mockRows.push({ id: "a-old", nome: "Antigo", cor_base_id: "cor-1", tonalidade: null, sigla_sku: null });
    const el = await montarTab();
    // clica no lápis da linha desktop (último botão com ícone de lápis na tabela)
    const linhas = el.querySelectorAll("tbody tr");
    expect(linhas).toHaveLength(1);
    const botoes = Array.from(linhas[0].querySelectorAll("td:last-child button")) as HTMLButtonElement[];
    await act(async () => { botoes[0].click(); });
    // muda o nome e clica ✓
    const inputNome = linhas[0].querySelector('input[data-colab-path="nome:a-old"]') as HTMLInputElement;
    expect(inputNome).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(inputNome, "Antigo Renomeado");
      inputNome.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const botoesEd = Array.from(linhas[0].querySelectorAll("td:last-child button")) as HTMLButtonElement[];
    await act(async () => { botoesEd[0].click(); });
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(updateSpy).toHaveBeenCalledTimes(1);
    const { payload } = updateSpy.mock.calls[0][0];
    expect(payload.nome).toBe("Antigo Renomeado");
    expect(payload).not.toHaveProperty("tonalidade");
  });

  it("criar novo sem tonalidade recusa na tela ('Selecione Tonalidade.') e não chama insert", async () => {
    const el = await montarTab({ ...CONFIG_APELIDO, extra: { ...CONFIG_APELIDO.extra!, required: false } });
    const btnNovo = Array.from(el.querySelectorAll("button")).find((b) => /novo/i.test(b.textContent ?? "")) as HTMLButtonElement;
    expect(btnNovo).toBeTruthy();
    await act(async () => { btnNovo.click(); });
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain("Tonalidade");
    const inputNome = dialog.querySelector("input") as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(inputNome, "Azul Novo");
      inputNome.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const btnSalvar = Array.from(dialog.querySelectorAll("button")).find((b) => /salvar/i.test(b.textContent ?? "")) as HTMLButtonElement;
    await act(async () => { btnSalvar.click(); });
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(insertSpy).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith("Selecione Tonalidade (obrigatório).");
  });
});

describe("Exportar e Importar — Tonalidade", () => {
  it("tonalidade existe em Produto, Tecido e Aviamento como soVariante / nível 2 / somente leitura", () => {
    const p = CAMPO_EXPORT_BY_KEY.get("tonalidade")!;
    expect(p).toMatchObject({ key: "tonalidade", rotulo: "Tonalidade", soVariante: true, grupo: "Cor", niveis: ["2"] });
    expect(CAMPOS_TECIDO.find((c) => c.key === "tonalidade")).toMatchObject({ rotulo: "Tonalidade", soVariante: true, grupo: "Cadastro", niveis: ["2", "3"] });
    expect(CAMPOS_AVIAMENTO.find((c) => c.key === "tonalidade")).toMatchObject({ rotulo: "Tonalidade", soVariante: true, niveis: ["2"] });
    expect(EDITAVEL_BY_KEY.get("tonalidade")).toMatchObject({ escopo: "variante", editavel: false });
    expect(ehEditavel("tonalidade", "revenda", "nao_integravel", true, true)).toBe(false);
  });

  it("MAPA_EXPORT mapeia 'Tonalidade' como somente leitura (null) e reimportar planilha do Exportar não gera coluna desconhecida", () => {
    expect(MAPA_EXPORT["Tonalidade"]).toBeNull();
    const res = adaptarExportProdutoDetalhado({
      "Até cor": [
        ["Nome", "REF / SKU", "Origem", "Cor base", "Cor apelido", "Tonalidade"],
        ["Vestido Sol", "REF01", "revenda", "", "", ""],
        ["Vestido Sol", "REF01AZBB", "revenda", "Azul", "Bebê", "Claro"],
      ],
    });
    expect(res.colunasDesconhecidas).toEqual([]);
    expect(res.linhas).toHaveLength(1);
    expect(res.linhas[0]._exportSoLeitura?.["Tonalidade"]).toBe("Claro");
  });
});

describe("Relatórios — Tonalidade", () => {
  it("catálogo, validarConfig e resumoFiltros aceitam eixo e filtro de tonalidade", () => {
    expect(DIM_BY_KEY.tonalidade).toEqual({ key: "tonalidade", rotulo: "Tonalidade", tipo: "cor", card: 2 });
    const v = validarConfig({
      v: 1,
      eixos: ["tonalidade"],
      medidas: ["n_produtos"],
      filtros: { tonalidades: ["claro", "medio", "__sem__"] },
      periodo: { base: "mes_ano_card" },
      grafico: { tipo: "barras" },
      opcoes: { subtotais: true, desc: true },
    });
    expect(v.ok).toBe(true);
    if (v.ok) {
      const resumo = resumoFiltros(v.config);
      expect(resumo).toContain("Agrupado por Tonalidade");
      expect(resumo).toContain("Tonalidade: Claro, Médio, Sem tonalidade");
    }
  });
});
