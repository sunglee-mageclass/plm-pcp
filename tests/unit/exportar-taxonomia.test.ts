// @vitest-environment happy-dom
// Exportar dados › Produto editável (Task 5): dropdowns de taxonomia gravam o ID sob a chave de ESCRITA (não a de leitura)
// e a troca de categoria pré-checa Acessórios↔outro grupo com pedido.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// Banco fake: tabela → linhas da loja.
const tabelas: Record<string, any[]> = {};
const consultas: { tabela: string; eqs: [string, unknown][] }[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => {
      const q: any = { tabela, eqs: [] as [string, unknown][] };
      const chain: any = {
        select: () => chain,
        eq: (c: string, v: unknown) => (q.eqs.push([c, v]), chain),
        order: () => {
          consultas.push({ tabela, eqs: q.eqs });
          return Promise.resolve({ data: tabelas[tabela] ?? [], error: null });
        },
      };
      return chain;
    },
  },
}));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));

const toastWarning = vi.fn();
vi.mock("sonner", () => ({ toast: { warning: (...a: unknown[]) => toastWarning(...a), error: vi.fn(), success: vi.fn() } }));

// Select Radix não abre em happy-dom: troca por <select> nativo (aria-label vem do SelectTrigger).
vi.mock("@/components/ui/select", () => {
  const React = require("react");
  const pickLabel = (children: any): string | undefined => {
    let label: string | undefined;
    React.Children.forEach(children, (ch: any) => {
      if (ch && ch.props && typeof ch.props["aria-label"] === "string") label = ch.props["aria-label"];
    });
    return label;
  };
  return {
    Select: (p: any) =>
      createElement(
        "select",
        { "aria-label": pickLabel(p.children), value: p.value, disabled: p.disabled, onChange: (e: any) => p.onValueChange(e.target.value) },
        createElement("option", { value: "" }, ""),
        p.children,
      ),
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent: (p: any) => createElement("optgroup", null, p.children),
    SelectItem: (p: any) => createElement("option", { value: p.value }, p.children),
  };
});

// A pré-checagem de categoria é a REAL (`conferirCategoriaAcessorioPedido`), mas o cliente é o fake acima, que não tem
// `modelos`/`grupos_produto`: troca só ela, mantendo o resto do módulo (textos, helpers).
const conferir = vi.fn();
vi.mock("@/lib/categoria-card-produto", async (orig) => ({
  ...(await orig<typeof import("@/lib/categoria-card-produto")>()),
  conferirCategoriaAcessorioPedido: (...a: unknown[]) => conferir(...a),
}));

import { PreviaTabela } from "@/components/exportar/PreviaTabela";
import { casarOpcaoPorNome, chaveEscritaTaxonomia, CHAVE_ESCRITA_TAXONOMIA } from "@/components/exportar/TaxonomiaDropdowns";

const rotulos = new Map([
  ["categoria", "Categoria"],
  ["subcategoria1", "Subcategoria 1"],
  ["colecao", "Coleção"],
  ["linha", "Linha"],
]);
const base = { _modelo_id: "m1", _rev: 3, _origem: "interno", _integracao_estado: "nao_integravel" };

let root: Root | null = null;
let host: HTMLDivElement | null = null;

async function montar(extra: Record<string, unknown>, linhas: Record<string, unknown>[], colunas: string[]) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root!.render(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(PreviaTabela, {
          colunas,
          linhas,
          rotulos,
          setOrdem: () => {},
          largura: [],
          setLargura: () => {},
          congeladas: [],
          setCongeladas: () => {},
          editavel: true,
          ...extra,
        } as any),
      ),
    );
  });
  // deixa as queries das opções resolverem
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return host;
}

function escolher(sel: HTMLSelectElement, valor: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
  return act(async () => {
    setter.call(sel, valor);
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
  });
}

const sel = (el: HTMLElement, rotulo: string) => el.querySelector(`select[aria-label="${rotulo} (editar)"]`) as HTMLSelectElement | null;

beforeEach(() => {
  for (const k of Object.keys(tabelas)) delete tabelas[k];
  consultas.length = 0;
  toastWarning.mockReset();
  conferir.mockReset();
  conferir.mockResolvedValue([]);
  tabelas.categorias_produto = [
    { id: "c1", nome: "Vestido" },
    { id: "c2", nome: "Bolsa" },
  ];
  tabelas.subcategorias1_produto = [
    { id: "s1", nome: "Midi", categoria_id: "c1" },
    { id: "s2", nome: "Tote", categoria_id: "c2" },
  ];
  tabelas.linhas = [{ id: "l1", nome: "Casual" }];
  tabelas.colecoes = [{ id: "co1", nome: "Verão 27" }];
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe("mapa chave de leitura → chave de escrita (puro)", () => {
  it("as 5 colunas de taxonomia gravam o ID sob a chave da RPC, nunca sob a de leitura", () => {
    expect(chaveEscritaTaxonomia("categoria")).toBe("categoria_principal_id");
    expect(chaveEscritaTaxonomia("subcategoria1")).toBe("subcategoria1_id");
    expect(chaveEscritaTaxonomia("subcategoria2")).toBe("subcategoria2_id");
    expect(chaveEscritaTaxonomia("linha")).toBe("linha_id");
    expect(chaveEscritaTaxonomia("colecao")).toBe("colecao_id");
    for (const [leitura, escrita] of Object.entries(CHAVE_ESCRITA_TAXONOMIA)) expect(escrita).not.toBe(leitura);
  });
  it("coluna que não é taxonomia dropdown → null (inclui subcolecao, que é texto)", () => {
    expect(chaveEscritaTaxonomia("ncm")).toBeNull();
    expect(chaveEscritaTaxonomia("subcolecao")).toBeNull();
    expect(chaveEscritaTaxonomia("toString")).toBeNull();
  });
  it("casarOpcaoPorNome: só casa quando é ÚNICO (trim/caixa); duplicado ou ausente → null", () => {
    const o = [{ id: "a", nome: "Vestido" }, { id: "b", nome: "Bolsa" }, { id: "c", nome: "Bolsa" }];
    expect(casarOpcaoPorNome(o, "  vestido ")?.id).toBe("a");
    expect(casarOpcaoPorNome(o, "Bolsa")).toBeNull();
    expect(casarOpcaoPorNome(o, "Nada")).toBeNull();
    expect(casarOpcaoPorNome(o, "")).toBeNull();
  });
});

describe("PreviaTabela — dropdown de categoria", () => {
  it("(a) lista as categorias da loja (consulta filtrada pela loja) e pré-seleciona a que casa com o nome exibido", async () => {
    const el = await montar({}, [{ ...base, categoria: "Vestido" }], ["categoria"]);
    const s = sel(el, "Categoria")!;
    expect(s).not.toBeNull();
    const textos = Array.from(s.querySelectorAll("option")).map((o) => o.textContent);
    expect(textos).toEqual(expect.arrayContaining(["Vestido", "Bolsa"]));
    expect(s.value).toBe("c1");
    const q = consultas.find((c) => c.tabela === "categorias_produto")!;
    expect(q.eqs).toContainEqual(["tenant_id", "t1"]);
  });

  it("nome que não casa com nenhuma opção: nada marcado, mas escolher grava o id mesmo assim", async () => {
    const onEditarCelula = vi.fn();
    const el = await montar({ onEditarCelula }, [{ ...base, categoria: "Texto antigo" }], ["categoria"]);
    const s = sel(el, "Categoria")!;
    expect(s.value).toBe("");
    await escolher(s, "c2");
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "categoria_principal_id", "c2");
  });

  it("(b) escolher grava via onEditarCelula com a CHAVE categoria_principal_id e o ID (não o nome, não a chave 'categoria')", async () => {
    const onEditarCelula = vi.fn();
    const el = await montar({ onEditarCelula }, [{ ...base, categoria: "Vestido" }], ["categoria"]);
    await escolher(sel(el, "Categoria")!, "c2");
    expect(conferir).toHaveBeenCalledTimes(1);
    expect(conferir.mock.calls[0][1]).toEqual({ modeloIds: ["m1"], categoriaNova: "c2" });
    expect(onEditarCelula).toHaveBeenCalledTimes(1);
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "categoria_principal_id", "c2");
    expect(onEditarCelula.mock.calls.some((c) => c[1] === "categoria")).toBe(false);
  });

  it("(c) troca que cruza Acessórios↔outro grupo COM pedido avisa e NÃO grava", async () => {
    conferir.mockResolvedValue([{ modeloId: "m1", nome: "Bolsa Z", ref: null, tipo: "PA" }]);
    const onEditarCelula = vi.fn();
    const el = await montar({ onEditarCelula }, [{ ...base, categoria: "Vestido" }], ["categoria"]);
    await escolher(sel(el, "Categoria")!, "c2");
    expect(toastWarning).toHaveBeenCalledTimes(1);
    expect(String(toastWarning.mock.calls[0][0])).toContain("pedido (OC)");
    expect(onEditarCelula).not.toHaveBeenCalled();
  });

  it("falha da pré-checagem (rede) não barra: conservador, o servidor recusa se for o caso", async () => {
    conferir.mockRejectedValue(new Error("rede"));
    const onEditarCelula = vi.fn();
    const el = await montar({ onEditarCelula }, [{ ...base, categoria: "Vestido" }], ["categoria"]);
    await escolher(sel(el, "Categoria")!, "c2");
    expect(toastWarning).not.toHaveBeenCalled();
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "categoria_principal_id", "c2");
  });

  it("mostra a escolha já feita (id em sujas sob a chave de escrita) no lugar do nome da linha", async () => {
    const sujas = new Map([["m1", { categoria_principal_id: "c2" }]]);
    const el = await montar({ sujas }, [{ ...base, categoria: "Vestido" }], ["categoria"]);
    expect(sel(el, "Categoria")!.value).toBe("c2");
  });
});

describe("PreviaTabela — demais dropdowns de taxonomia", () => {
  it("linha → linha_id; subcategoria1 → subcategoria1_id, filtrada pela categoria da linha", async () => {
    const onEditarCelula = vi.fn();
    const el = await montar(
      { onEditarCelula },
      [{ ...base, categoria: "Vestido", subcategoria1: "Midi", linha: "Casual" }],
      ["categoria", "subcategoria1", "linha"],
    );
    const sub = sel(el, "Subcategoria 1")!;
    const nomes = Array.from(sub.querySelectorAll("option")).map((o) => o.textContent).filter(Boolean);
    expect(nomes).toEqual(["Midi"]); // "Tote" é de outra categoria
    expect(sub.value).toBe("s1");
    await escolher(sel(el, "Linha")!, "l1");
    expect(onEditarCelula).toHaveBeenLastCalledWith("m1", "linha_id", "l1");
  });

  it("coleção COM coleções cadastradas (OTB) → dropdown que grava colecao_id", async () => {
    const onEditarCelula = vi.fn();
    const el = await montar({ onEditarCelula }, [{ ...base, colecao: "Verão 27" }], ["colecao"]);
    const s = sel(el, "Coleção")!;
    expect(s).not.toBeNull();
    expect(s.value).toBe("co1");
    expect(el.querySelector("input")).toBeNull();
    await escolher(s, "co1");
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "colecao_id", "co1");
  });

  it("coleção SEM coleções cadastradas (sem OTB) → input de texto que grava a chave `colecao`", async () => {
    tabelas.colecoes = [];
    const onEditarCelula = vi.fn();
    const el = await montar({ onEditarCelula }, [{ ...base, colecao: "Inverno" }], ["colecao"]);
    expect(sel(el, "Coleção")).toBeNull();
    const input = el.querySelector("td input") as HTMLInputElement;
    expect(input.value).toBe("Inverno");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "Outono");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "colecao", "Outono");
  });
});

describe("estados da célula de taxonomia", () => {
  it("travada (integrado): sem dropdown, esmaecida com o motivo; editavel=false ou sem _modelo_id: texto puro", async () => {
    const el = await montar({}, [{ ...base, _integracao_estado: "integrado", categoria: "Vestido" }], ["categoria"]);
    const td = el.querySelector("td") as HTMLElement;
    expect(el.querySelector("select")).toBeNull();
    expect(td.textContent).toBe("Vestido");
    expect(td.getAttribute("title")).toBe("Produto na Integração (bloqueado)");
    expect(td.className).toContain("opacity-60");
    act(() => root?.unmount());
    host?.remove();

    const ro = await montar({ editavel: false }, [{ ...base, categoria: "Vestido" }], ["categoria"]);
    expect(ro.querySelector("select")).toBeNull();
    expect(ro.querySelector("td")!.textContent).toBe("Vestido");
    act(() => root?.unmount());
    host?.remove();

    const semId = await montar({}, [{ categoria: "Vestido" }], ["categoria"]);
    expect(semId.querySelector("select")).toBeNull();
    expect(semId.querySelector("td")!.textContent).toBe("Vestido");
  });
});
