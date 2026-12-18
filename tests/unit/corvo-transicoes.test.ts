/**
 * corvo Fase 2, T1 — `src/lib/corvo/transicoes.ts`: a lista "depois desta coluna, pode ir para…" da Config da Loja.
 * PURA: o valor cru do banco entra, a forma que o corvo e a tela usam sai. Nada de React nem de Supabase.
 * [RF-1] lista toda órfã vira "sem configuração" · [RF-3] valor cru ruim não quebra · [RF-4] marcar/desmarcar não deixa "alterações não salvas".
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  TRANSICOES_MAX,
  TRANSICOES_MAX_TEXTO,
  alternarDestino,
  lerTransicoesCru,
  normalizarTransicoes,
  removerColunaDasTransicoes,
  transicoesDoModelo,
  type Transicoes,
} from "@/lib/corvo/transicoes";
import { igual } from "@/lib/colab/merge";

/** Congela fundo: qualquer mutação da entrada estoura (TypeError em modo estrito). */
function congelar<T>(v: T): T {
  if (v && typeof v === "object") {
    for (const x of Object.values(v as object)) congelar(x);
    Object.freeze(v);
  }
  return v;
}

describe("limites (iguais aos do servidor)", () => {
  it("60 colunas/destinos e 80 letras", () => {
    expect(TRANSICOES_MAX).toBe(60);
    expect(TRANSICOES_MAX_TEXTO).toBe(80);
  });
});

describe("lerTransicoesCru", () => {
  it("[RF-3] cru ruim: null, [], 5, 'x', {a:'b'}, {a:[1,null,'c']} → {} ou só a parte boa", () => {
    for (const r of [null, undefined, [], 5, "x", true, { a: "b" }]) expect(lerTransicoesCru(r)).toEqual({});
    expect(lerTransicoesCru({ a: [1, null, "c"] })).toEqual({ a: ["c"] });
  });

  it("[RF-3] descarta origem sem texto, destino vazio e lista que fica vazia; não normaliza o resto", () => {
    expect(lerTransicoesCru({ "": ["b"], a: ["", "  ", "b"], c: [], d: [1], e: { x: 1 } })).toEqual({ a: ["b"] });
    // não é a normalização: repetido, a própria coluna e ordem ficam como vieram (quem filtra é `normalizarTransicoes`)
    expect(lerTransicoesCru({ a: ["c", "a", "c", "zzz"] })).toEqual({ a: ["c", "a", "c", "zzz"] });
  });

  it("devolve cópia: mexer no resultado não mexe no valor cru", () => {
    const cru = { a: ["b"] };
    const lido = lerTransicoesCru(cru);
    lido.a.push("c");
    expect(cru).toEqual({ a: ["b"] });
  });
});

describe("normalizarTransicoes", () => {
  it("tira a própria coluna, repetidos e o que não está no fluxo; ordem do fluxo", () =>
    expect(normalizarTransicoes({ a: ["c", "a", "zzz", "b", "c"], zzz: ["a"] }, ["a", "b", "c"])).toEqual({ a: ["b", "c"] }));

  it("[RF-1] lista 100% órfã some (vira 'sem configuração')", () => {
    expect(normalizarTransicoes({ a: ["zzz"] }, ["a", "b"])).toEqual({});
    expect(normalizarTransicoes({ a: ["a"] }, ["a", "b"])).toEqual({}); // só a própria coluna
    expect(normalizarTransicoes({ a: [] }, ["a", "b"])).toEqual({});
  });

  it("origem fora do fluxo some; fluxo com key repetida não repete destino", () => {
    expect(normalizarTransicoes({ x: ["a"], a: ["b"] }, ["a", "b"])).toEqual({ a: ["b"] });
    expect(normalizarTransicoes({ a: ["b"] }, ["a", "b", "b"])).toEqual({ a: ["b"] });
  });

  it("não muta a entrada e aceita entrada congelada", () => {
    const entrada = congelar({ a: ["c", "b"], b: ["a"] });
    expect(normalizarTransicoes(entrada, ["a", "b", "c"])).toEqual({ a: ["b", "c"], b: ["a"] });
    expect(entrada).toEqual({ a: ["c", "b"], b: ["a"] });
  });

  it("[RF-3] valor torto escapa sem quebrar (lista que não é lista)", () => {
    const torto = { a: "b", b: null, c: ["a"] } as unknown as Transicoes;
    expect(normalizarTransicoes(torto, ["a", "b", "c"])).toEqual({ c: ["a"] });
  });
});

describe("transicoesDoModelo", () => {
  it("comprado lê só a coluna da revenda; interno só a dele", () => {
    const tc = { kanban_transicoes: { a: ["b"] }, revenda_kanban_transicoes: { a: ["c"] } };
    expect(transicoesDoModelo(tc, "revenda", ["a", "b", "c"])).toEqual({ a: ["c"] });
    expect(transicoesDoModelo(tc, "importado", ["a", "b", "c"])).toEqual({ a: ["c"] });
    expect(transicoesDoModelo(tc, "interno", ["a", "b", "c"])).toEqual({ a: ["b"] });
    expect(transicoesDoModelo(tc, null, ["a", "b", "c"])).toEqual({ a: ["b"] });
    expect(transicoesDoModelo(tc, undefined, ["a", "b", "c"])).toEqual({ a: ["b"] });
    expect(transicoesDoModelo(null, null, ["a"])).toEqual({});
  });

  it("comprado NÃO herda o mapa do interno (a loja só configurou o interno)", () => {
    expect(transicoesDoModelo({ kanban_transicoes: { a: ["b"] } }, "revenda", ["a", "b"])).toEqual({});
    expect(transicoesDoModelo({ revenda_kanban_transicoes: { a: ["b"] } }, "interno", ["a", "b"])).toEqual({});
  });

  it("filtra pelo fluxo do modelo (comprado tem fluxo menor que o board)", () => {
    const tc = { revenda_kanban_transicoes: { a: ["b", "c"], b: ["c"] } };
    expect(transicoesDoModelo(tc, "revenda", ["a", "c"])).toEqual({ a: ["c"] });
    // lista que só tinha coluna fora do fluxo vira "sem configuração" (regra padrão), não "zero destinos"
    expect(transicoesDoModelo(tc, "revenda", ["a", "b"])).toEqual({ a: ["b"] });
    expect(transicoesDoModelo({ revenda_kanban_transicoes: { a: ["c"] } }, "revenda", ["a", "b"])).toEqual({});
  });

  it("[RF-3] linha torta (não-objeto, lista, colunas ausentes ou com lixo) → {}", () => {
    for (const tc of [undefined, "x", 7, [], {}, { kanban_transicoes: null }, { kanban_transicoes: [] }, { kanban_transicoes: "a" }]) {
      expect(transicoesDoModelo(tc, null, ["a", "b"]), JSON.stringify(tc)).toEqual({});
    }
  });
});

describe("alternarDestino", () => {
  const k = ["a", "b", "c"];

  it("[RF-4] marcar e desmarcar volta ao mapa de antes; ordem dos cliques não muda o resultado", () => {
    expect(alternarDestino(alternarDestino({}, "a", "c", true, k), "a", "c", false, k)).toEqual({});
    expect(alternarDestino(alternarDestino({}, "a", "c", true, k), "a", "b", true, k))
      .toEqual(alternarDestino(alternarDestino({}, "a", "b", true, k), "a", "c", true, k));
    // órfão na base não é tocado: marcar e desmarcar devolve a base (a página não fica "com alterações")
    const base = { velha: ["zzz"] };
    expect(alternarDestino(alternarDestino(base, "a", "b", true, k), "a", "b", false, k)).toEqual(base);
  });

  it("a lista sai sempre na ordem do board, qualquer que seja a ordem dos cliques", () => {
    expect(alternarDestino(alternarDestino({}, "a", "c", true, k), "a", "b", true, k)).toEqual({ a: ["b", "c"] });
  });

  it("[RF-4] com o `igual` REAL da página: desmarcar o último destino some a chave (não deixa `a: []`) e remarcar volta ao base", () => {
    const base: Transicoes = { a: ["b"], c: ["a"] };
    const desmarcado = alternarDestino(base, "a", "b", false, k);
    expect(desmarcado).toEqual({ c: ["a"] });
    expect("a" in desmarcado).toBe(false);
    expect(igual(desmarcado, base)).toBe(false); // mudou de verdade: a tela mostra "alterações não salvas"
    expect(igual({ a: [] }, { })).toBe(false);   // por isso a lista vazia NÃO pode ficar como `a: []`
    const remarcado = alternarDestino(desmarcado, "a", "b", true, k);
    expect(igual(remarcado, base)).toBe(true);   // voltou: some o "alterações não salvas" (chaves em outra ordem não importam)
    // base vazia: marcar e desmarcar não deixa rastro
    expect(igual(alternarDestino(alternarDestino({}, "b", "c", true, k), "b", "c", false, k), {})).toBe(true);
  });

  it("só canoniza a lista da origem tocada; as outras (inclusive órfãs e fora de ordem) ficam como estavam", () => {
    const base = { a: ["c", "b"], b: ["zzz", "a"], velha: ["x"] };
    const novo = alternarDestino(base, "c", "a", true, k);
    expect(novo).toEqual({ a: ["c", "b"], b: ["zzz", "a"], velha: ["x"], c: ["a"] });
  });

  it("não deixa marcar a própria coluna, coluna fora do board nem origem fora do board", () => {
    expect(alternarDestino({}, "a", "a", true, k)).toEqual({});
    expect(alternarDestino({}, "a", "zzz", true, k)).toEqual({});
    expect(alternarDestino({}, "zzz", "a", true, k)).toEqual({});
  });

  it("desmarcar o que não estava marcado não muda nada", () => {
    expect(alternarDestino({ a: ["b"] }, "a", "c", false, k)).toEqual({ a: ["b"] });
    expect(alternarDestino({}, "a", "c", false, k)).toEqual({});
  });

  it("não muta a entrada e aceita entrada congelada", () => {
    const base = congelar({ a: ["b"], velha: ["zzz"] });
    expect(alternarDestino(base, "a", "c", true, k)).toEqual({ a: ["b", "c"], velha: ["zzz"] });
    expect(base).toEqual({ a: ["b"], velha: ["zzz"] });
  });
});

describe("removerColunaDasTransicoes", () => {
  it("sai como origem e como destino; o resto fica", () =>
    expect(removerColunaDasTransicoes({ a: ["b", "c"], b: ["c"], c: ["a"] }, "b")).toEqual({ a: ["c"], c: ["a"] }));

  it("lista que só tinha a coluna removida some (nada de `a: []`)", () => {
    const r = removerColunaDasTransicoes({ a: ["b"], c: ["a"] }, "b");
    expect(r).toEqual({ c: ["a"] });
    expect("a" in r).toBe(false);
  });

  it("NÃO apaga órfão alheio nem reordena o que não toca; coluna que não existe no mapa = nada muda", () => {
    const base = { a: ["c", "b"], velha: ["zzz"] };
    expect(removerColunaDasTransicoes(base, "x")).toEqual(base);
    expect(removerColunaDasTransicoes(base, "b")).toEqual({ a: ["c"], velha: ["zzz"] });
  });

  it("não muta a entrada e aceita entrada congelada", () => {
    const base = congelar({ a: ["b", "c"], b: ["c"] });
    expect(removerColunaDasTransicoes(base, "c")).toEqual({ a: ["b"] });
    expect(base).toEqual({ a: ["b", "c"], b: ["c"] });
  });
});

describe("a lib é pura", () => {
  it("não importa React, Supabase nem o motor do kanban (só tipos, se for o caso)", () => {
    const fonte = readFileSync("src/lib/corvo/transicoes.ts", "utf8");
    const imports = [...fonte.matchAll(/^\s*import\s[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
    expect(imports.filter((i) => /^react|supabase|tanstack/.test(i))).toEqual([]);
    expect(imports.filter((i) => /kanban-auto|etapa-kanban|kanban-condicoes/.test(i))).toEqual([]);
    expect(imports).toContain("@/lib/origem");
  });
});
