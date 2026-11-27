// Visão Geral › Salvar em massa (Task 7): montarItens / salvarProdutos / textoResultadoExport (puras + RPC mockada).
import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { montarItens, normalizarNumerico, salvarProdutos, textoResultadoExport } from "@/lib/exportar/salvar-produtos";

beforeEach(() => {
  rpc.mockReset(); // chaves: o beforeEach não pode devolver o mock (o vitest o chamaria como cleanup)
});

describe("montarItens", () => {
  it("1 item por produto tocado, com o rev da linha (inclusive de outra página já guardada)", () => {
    const sujas = new Map<string, Record<string, unknown>>([
      ["a", { ncm: "6104" }],
      ["b", { preco_venda: "10,00", nome: "X" }],
    ]);
    const revs = new Map<string, { rev: number | string }>([["a", { rev: 3 }], ["b", { rev: "7" }], ["c", { rev: 9 }]]);
    expect(montarItens(sujas, revs)).toEqual([
      { modelo_id: "a", rev: 3, campos: { ncm: "6104" } },
      { modelo_id: "b", rev: "7", campos: { preco_venda: 10, nome: "X" } },
    ]);
  });
  it("produto sem rev conhecido vai com rev null (o servidor recusa como conflito, nunca grava às cegas); entrada vazia é ignorada", () => {
    const sujas = new Map<string, Record<string, unknown>>([["z", { ncm: "1" }], ["vazio", {}]]);
    expect(montarItens(sujas, new Map())).toEqual([{ modelo_id: "z", rev: null, campos: { ncm: "1" } }]);
  });
});

// Lista fechada da RPC `exportar_salvar_produtos` (v_chaves_ok em 20261215110000_exportar_salvar_produtos.sql).
const CHAVES_ACEITAS_RPC = new Set([
  "nome", "preco_venda", "preco_atacado", "preco_anterior", "peso_kg", "ncm", "titulo_pagina", "descricao_produto",
  "comprimento_cm", "largura_cm", "altura_cm", "subcolecao", "categoria_principal_id", "subcategoria1_id",
  "subcategoria2_id", "colecao", "colecao_id", "linha_id", "keywords",
]);

describe("montarItens — chave de leitura → chave de escrita", () => {
  it("peso/comprimento/largura/altura/titulo/descricao viram a coluna de escrita (numéricos já como number)", () => {
    const sujas = new Map<string, Record<string, unknown>>([
      ["a", { peso: "0,35", comprimento: "40", largura: "30", altura: "5", titulo: "Vestido | Loja", descricao: "Texto longo" }],
    ]);
    const [item] = montarItens(sujas, new Map([["a", { rev: 1 }]]));
    expect(item.campos).toEqual({
      peso_kg: 0.35,
      comprimento_cm: 40,
      largura_cm: 30,
      altura_cm: 5,
      titulo_pagina: "Vestido | Loja",
      descricao_produto: "Texto longo",
    });
    expect(item.campos).not.toHaveProperty("peso");
    expect(item.campos).not.toHaveProperty("titulo");
    expect(item.campos).not.toHaveProperty("descricao");
  });
  it("chaves já de escrita (taxonomia *_id, nome, preços, ncm, subcolecao): texto/id por identidade, preços como number", () => {
    const campos = {
      categoria_principal_id: "cat-1",
      subcategoria1_id: "s1",
      subcategoria2_id: "s2",
      colecao_id: "col",
      linha_id: "lin",
      nome: "Vestido",
      preco_venda: "10.00",
      preco_atacado: "8.5",
      preco_anterior: "12",
      ncm: "6104",
      subcolecao: "Verão",
    };
    const [item] = montarItens(new Map([["a", { ...campos }]]), new Map());
    expect(item.campos).toEqual({ ...campos, preco_venda: 10, preco_atacado: 8.5, preco_anterior: 12 });
  });
  it("toda chave emitida (leitura editável + escrita) pertence à lista fechada da RPC", () => {
    const leitura = ["nome", "preco_venda", "preco_atacado", "preco_anterior", "peso", "comprimento", "largura", "altura", "ncm",
      "titulo", "descricao", "subcolecao", "keywords"];
    const taxonomia = ["categoria_principal_id", "subcategoria1_id", "subcategoria2_id", "colecao_id", "linha_id"];
    const campos: Record<string, unknown> = {};
    for (const k of [...leitura, ...taxonomia]) campos[k] = "x";
    const [item] = montarItens(new Map([["a", campos]]), new Map());
    const emitidas = Object.keys(item.campos);
    expect(emitidas).toHaveLength(leitura.length + taxonomia.length);
    for (const k of emitidas) expect(CHAVES_ACEITAS_RPC.has(k), `chave ${k} fora da lista da RPC`).toBe(true);
  });
});

describe("montarItens — keywords por produto (vazio/só espaços → null = volta a herdar o padrão da loja)", () => {
  const um = (campos: Record<string, unknown>) => montarItens(new Map([["a", campos]]), new Map([["a", { rev: 1 }]]))[0].campos;
  it("texto vai como está, pela chave `keywords` (sem tradução)", () => {
    expect(um({ keywords: "verao, linho" })).toEqual({ keywords: "verao, linho" });
  });
  it("'' e só espaços → null; null segue null", () => {
    expect(um({ keywords: "" }).keywords).toBeNull();
    expect(um({ keywords: "   " }).keywords).toBeNull();
    expect(um({ keywords: null }).keywords).toBeNull();
  });
  it("não é tratado como numérico e não vaza para outras chaves", () => {
    expect(Object.keys(um({ keywords: "a", ncm: "6104" })).sort()).toEqual(["keywords", "ncm"]);
  });
});

describe("montarItens — campos numéricos vão como JSON number (a RPC recusa string)", () => {
  const um = (campos: Record<string, unknown>) => montarItens(new Map([["a", campos]]), new Map([["a", { rev: 1 }]]))[0].campos;
  it("preço do MoneyInput (\"1234.5\") → number 1234.5", () => {
    const c = um({ preco_venda: "1234.5" });
    expect(typeof c.preco_venda).toBe("number");
    expect(c.preco_venda).toBe(1234.5);
  });
  it("peso do Input texto com vírgula (\"0,35\") → number 0.35", () => {
    const c = um({ peso: "0,35" });
    expect(typeof c.peso_kg).toBe("number");
    expect(c.peso_kg).toBe(0.35);
  });
  it("preço vazio → null (limpa o campo)", () => {
    expect(um({ preco_venda: "" }).preco_venda).toBeNull();
    expect(um({ preco_anterior: "  " }).preco_anterior).toBeNull();
  });
  it("texto não-numérico NÃO vira null/0: segue como está para a RPC recusar com motivo", () => {
    expect(um({ peso: "abc" }).peso_kg).toBe("abc");
    expect(um({ preco_venda: "1.234,56" }).preco_venda).toBe("1.234,56");
  });
  it("item misto: numéricos number, título string, categoria (id) string, ncm texto", () => {
    const c = um({ preco_venda: "99.9", peso: "0,5", titulo: "Vestido | Loja", categoria_principal_id: "cat-1", ncm: "6104" });
    expect(typeof c.preco_venda).toBe("number");
    expect(typeof c.peso_kg).toBe("number");
    expect(typeof c.titulo_pagina).toBe("string");
    expect(typeof c.categoria_principal_id).toBe("string");
    expect(c.ncm).toBe("6104");
  });
});

describe("normalizarNumerico", () => {
  it("vírgula/ponto decimal, vazio, espaços, número", () => {
    expect(normalizarNumerico("10,50")).toBe(10.5);
    expect(normalizarNumerico("1234.5")).toBe(1234.5);
    expect(normalizarNumerico("40")).toBe(40);
    expect(normalizarNumerico(" 0,35 ")).toBe(0.35);
    expect(normalizarNumerico("")).toBeNull();
    expect(normalizarNumerico("   ")).toBeNull();
    expect(normalizarNumerico(null)).toBeNull();
    expect(normalizarNumerico(undefined)).toBeNull();
    expect(normalizarNumerico(7.25)).toBe(7.25);
    expect(normalizarNumerico(0)).toBe(0);
  });
  it("não-numérico e formato ambíguo/milhar voltam como estão (a RPC recusa)", () => {
    expect(normalizarNumerico("abc")).toBe("abc");
    expect(normalizarNumerico("1.234,56")).toBe("1.234,56");
    expect(normalizarNumerico("1,2,3")).toBe("1,2,3");
    expect(normalizarNumerico("12abc")).toBe("12abc");
  });
});

describe("textoResultadoExport", () => {
  it("2 salvos + 1 conflito", () => {
    expect(textoResultadoExport({ salvos: 2, conflito: 1, erro: 0 })).toBe("2 salvos, 1 com conflito");
  });
  it("singular, parcelas zeradas somem e tudo zero = nada", () => {
    expect(textoResultadoExport({ salvos: 1, conflito: 0, erro: 0 })).toBe("1 salvo");
    expect(textoResultadoExport({ salvos: 0, conflito: 0, erro: 3 })).toBe("3 com erro");
    expect(textoResultadoExport({ salvos: 2, conflito: 1, erro: 1 })).toBe("2 salvos, 1 com conflito, 1 com erro");
    expect(textoResultadoExport({ salvos: 0, conflito: 0, erro: 0 })).toBe("Nada para salvar");
  });
});

describe("salvarProdutos", () => {
  it("conta por status e indexa por modelo_id", async () => {
    rpc.mockResolvedValue({ data: [{ modelo_id: "a", status: "salvo", rev_novo: 3 }, { modelo_id: "b", status: "conflito" }], error: null });
    const itens = [{ modelo_id: "a", rev: 2, campos: { ncm: "1" } }, { modelo_id: "b", rev: 1, campos: { ncm: "2" } }];
    const r = await salvarProdutos(itens);
    expect(rpc).toHaveBeenCalledWith("exportar_salvar_produtos", { _itens: itens });
    expect([r.salvos, r.conflito, r.erro]).toEqual([1, 1, 0]);
    expect(r.porLinha.get("a")).toMatchObject({ status: "salvo", rev_novo: 3 });
    expect(r.porLinha.get("b")?.status).toBe("conflito");
  });
  it("fatia em blocos de 50 (a RPC recusa mais que isso) e junta o relato", async () => {
    const itens = Array.from({ length: 120 }, (_, i) => ({ modelo_id: `m${i}`, rev: 1, campos: { ncm: "1" } }));
    rpc.mockImplementation(async (...args: unknown[]) => {
      const { _itens } = args[1] as { _itens: { modelo_id: string }[] };
      return { data: _itens.map((x) => ({ modelo_id: x.modelo_id, status: "salvo", rev_novo: 2 })), error: null };
    });
    const r = await salvarProdutos(itens);
    expect(rpc.mock.calls.map((c) => (c[1] as { _itens: unknown[] })._itens.length)).toEqual([50, 50, 20]);
    expect(r.salvos).toBe(120);
  });
  it("bloco que falha vira erro nos seus itens e os outros blocos seguem; item não devolvido não conta como salvo", async () => {
    const itens = Array.from({ length: 51 }, (_, i) => ({ modelo_id: `m${i}`, rev: 1, campos: { ncm: "1" } }));
    rpc.mockResolvedValueOnce({ data: null, error: { message: "boom", code: "XX000" } });
    rpc.mockResolvedValueOnce({ data: [], error: null });
    const r = await salvarProdutos(itens);
    expect([r.salvos, r.conflito, r.erro]).toEqual([0, 0, 51]);
    expect(r.porLinha.get("m50")?.motivo).toBe("sem_resposta");
  });
});
