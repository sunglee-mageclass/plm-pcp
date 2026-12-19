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

// ── revisão do desenho, item 9: marcar e desmarcar um destino volta ao valor ORIGINAL ────────────────────────────────────────────
describe("alternarDestino — volta ao valor original (lista em outra ordem, coluna que não existe mais, só órfã)", () => {
  const k = ["a", "b", "c", "d"];
  /** Bases que a página pode receber do banco: o editor só grava lista na ordem do board, mas o banco aceita qualquer coisa (e o board muda depois de salvar). */
  const BASES: Array<[string, Transicoes]> = [
    ["lista em OUTRA ordem (a coluna foi reordenada depois de salvar)", { a: ["c", "b"] }],
    ["com coluna que NÃO existe mais, no meio", { a: ["b", "zzz", "c"] }],
    ["com órfãs no começo e no fim", { a: ["zzz", "b", "yyy"] }],
    ["SÓ órfã", { a: ["zzz"] }],
    ["destino repetido", { a: ["b", "b"] }],
    ["a própria origem dentro da lista", { a: ["a", "c"] }],
    ["a origem nem existe no mapa", { b: ["c"] }],
    ["mapa vazio", {}],
    ["várias origens, uma órfã inteira", { a: ["c", "b"], velha: ["x"], c: ["a"] }],
  ];
  const cru = (m: Transicoes): Transicoes => JSON.parse(JSON.stringify(m));

  it("marcar um destino NOVO e desmarcar: o mapa volta EXATAMENTE ao de antes (mesma ordem, mesmas órfãs) — com o `igual` real da página", () => {
    for (const [nome, base] of BASES) {
      for (const d of ["b", "c", "d"]) {
        if ((base.a ?? []).includes(d)) continue;
        const entrada = congelar(cru(base));
        const marcado = alternarDestino(entrada, "a", d, true, k);
        expect(igual(marcado, base), `${nome} · +${d} muda de verdade`).toBe(false);
        const volta = alternarDestino(marcado, "a", d, false, k);
        expect(volta, `${nome} · +${d} −${d}`).toEqual(base);
        expect(igual(volta, base), `${nome} · +${d} −${d} (igual)`).toBe(true);
        expect(JSON.stringify(volta.a), `${nome} · ordem de a`).toBe(JSON.stringify(base.a)); // `toEqual` em lista já confere ordem; aqui também o "existe ou não"
      }
    }
  });

  it("desmarcar o que ESTAVA marcado e marcar de novo: volta ao original quando o chamador passa o mapa salvo (6º parâmetro) — em qualquer base", () => {
    for (const [nome, base] of BASES) {
      for (const d of base.a ?? []) {
        if (!k.includes(d) || d === "a") continue;
        const sem = alternarDestino(base, "a", d, false, k, base);
        expect(sem.a ?? [], `${nome} · −${d}`).not.toContain(d);
        const volta = alternarDestino(sem, "a", d, true, k, base);
        expect(volta, `${nome} · −${d} +${d}`).toEqual(base);
        expect(igual(volta, base), `${nome} · −${d} +${d} (igual)`).toBe(true);
      }
    }
  });

  it("sem o mapa salvo, desmarcar+remarcar mantém os MESMOS destinos, as órfãs e a ordem relativa de todos os outros (só o tocado pode mudar de posição)", () => {
    for (const [nome, base] of BASES) {
      for (const d of (base.a ?? []).filter((x) => k.includes(x) && x !== "a")) {
        const volta = alternarDestino(alternarDestino(base, "a", d, false, k), "a", d, true, k);
        const antes = base.a!, depois = volta.a!;
        expect([...new Set(depois)].sort(), nome).toEqual([...new Set(antes)].sort());
        expect(depois.filter((x) => x !== d), nome).toEqual(antes.filter((x, i) => x !== d && antes.indexOf(x) === i));
        expect(volta.velha, nome).toEqual(base.velha);
      }
    }
  });

  it("lista na ordem do board (o que o próprio editor grava), com ou sem órfã nas pontas: desmarcar+remarcar volta exato mesmo SEM o mapa salvo", () => {
    for (const base of [{ a: ["b", "c", "d"] }, { a: ["b", "c"] }, { a: ["zzz", "b", "c"] }, { a: ["b", "c", "zzz"] }, { a: ["c"] }] as Transicoes[]) {
      for (const d of base.a!.filter((x) => k.includes(x))) {
        const volta = alternarDestino(alternarDestino(base, "a", d, false, k), "a", d, true, k);
        expect(volta, `${JSON.stringify(base)} ${d}`).toEqual(base);
      }
    }
  });

  it("marcar o que já está marcado e desmarcar o que não está devolvem o MESMO objeto — nada de 'alterações não salvas' à toa, nem com a lista em outra ordem", () => {
    const base = { a: ["c", "zzz", "b"], x: ["y"] };
    expect(alternarDestino(base, "a", "b", true, k)).toBe(base);
    expect(alternarDestino(base, "a", "d", false, k)).toBe(base);
    expect(alternarDestino({}, "a", "c", false, k)).toEqual({});
  });

  it("só mexe no destino tocado: não reordena os outros, não tira órfã, repetido nem a própria origem da lista", () => {
    expect(alternarDestino({ a: ["c", "zzz", "b", "b", "a"] }, "a", "d", true, k).a).toEqual(["c", "zzz", "b", "b", "a", "d"]);
    expect(alternarDestino({ a: ["c", "zzz", "b", "b", "a"] }, "a", "c", false, k).a).toEqual(["zzz", "b", "b", "a"]);
    expect(alternarDestino({ a: ["b", "b"] }, "a", "b", false, k)).toEqual({}); // os dois repetidos saem juntos e a lista vazia some
  });

  it("onde o destino novo entra: depois do último que vem antes dele no board; sem nenhum, antes do 1º que vem depois; sem nenhum dos dois, no fim", () => {
    expect(alternarDestino({ a: ["b", "d"] }, "a", "c", true, k).a).toEqual(["b", "c", "d"]);
    expect(alternarDestino({ a: ["c", "d"] }, "a", "b", true, k).a).toEqual(["b", "c", "d"]);
    expect(alternarDestino({ a: ["zzz"] }, "a", "b", true, k).a).toEqual(["zzz", "b"]);
    expect(alternarDestino({ a: ["d", "c"] }, "a", "b", true, k).a).toEqual(["b", "d", "c"]); // lista em outra ordem: ninguém é reordenado
  });

  it("o mapa salvo só vale se der o MESMO conjunto: uma edição de verdade não é desfeita por ele", () => {
    const salvo = { a: ["c", "b"] };
    expect(alternarDestino(salvo, "a", "d", true, k, salvo).a).toEqual(["c", "b", "d"]);
    expect(alternarDestino(salvo, "a", "b", false, k, salvo).a).toEqual(["c"]);
    expect(alternarDestino({ a: ["c"] }, "a", "d", true, k, salvo).a).toEqual(["c", "d"]);
    // outra origem tem o mesmo cuidado
    expect(alternarDestino({ a: ["c", "b"], b: [] as string[] }, "b", "d", true, k, { a: ["c", "b"], b: ["d"] }).b).toEqual(["d"]);
  });
});

// ── a chave `__proto__` é uma chave comum: nunca vira o protótipo do mapa ─────────────────────────────────────────────────────
describe("`__proto__` não vira protótipo", () => {
  // JSON.parse cria "__proto__" como PROPRIEDADE do objeto (um literal `{ __proto__: … }` trocaria o protótipo e não testaria nada)
  const cruPerigoso = () => JSON.parse('{"__proto__":["a","b"],"a":["__proto__","b"]}') as unknown;
  const protoLimpo = (o: object) => {
    expect(Object.getPrototypeOf(o)).toBe(Object.prototype);
    expect(Array.isArray(o)).toBe(false);
    expect((o as { length?: unknown }).length).toBeUndefined(); // viraria 2 se o protótipo fosse a lista
    expect(Object.keys(Object.prototype)).toEqual([]);
  };
  const propria = (o: object, chave: string) => Object.getOwnPropertyDescriptor(o, chave)?.value;

  it("lerTransicoesCru: `__proto__` fica como chave comum (órfã como qualquer outra) e o protótipo continua sendo Object.prototype", () => {
    const r = lerTransicoesCru(cruPerigoso());
    protoLimpo(r);
    expect(Object.keys(r).sort()).toEqual(["__proto__", "a"]);
    expect(propria(r, "__proto__")).toEqual(["a", "b"]);
    expect(r.a).toEqual(["__proto__", "b"]);
  });

  it("normalizarTransicoes: com `__proto__` fora do fluxo some; como coluna do fluxo é origem e destino como outra qualquer", () => {
    const cr = lerTransicoesCru(cruPerigoso());
    const fora = normalizarTransicoes(cr, ["a", "b"]);
    protoLimpo(fora);
    expect(Object.keys(fora)).toEqual(["a"]); // a origem `__proto__` não é coluna do fluxo: sai; `a` perde o destino `__proto__` e fica com `b`
    expect(fora.a).toEqual(["b"]);
  });

  it("normalizarTransicoes (fluxo com a coluna `__proto__`): a lista dela é gravada como propriedade e `a` aponta para ela", () => {
    const r = normalizarTransicoes(lerTransicoesCru(cruPerigoso()), ["__proto__", "a", "b"]);
    protoLimpo(r);
    expect(propria(r, "__proto__")).toEqual(["a", "b"]);
    expect(r.a).toEqual(["__proto__", "b"]);
  });

  it("alternarDestino: origem `__proto__` grava a lista como propriedade (não troca o protótipo) e desmarcar volta ao mapa de antes", () => {
    const keys = ["__proto__", "a", "b"];
    const marcado = alternarDestino({}, "__proto__", "b", true, keys);
    protoLimpo(marcado);
    expect(Object.keys(marcado)).toEqual(["__proto__"]);
    expect(propria(marcado, "__proto__")).toEqual(["b"]);
    const mais = alternarDestino(marcado, "__proto__", "a", true, keys);
    protoLimpo(mais);
    expect(propria(mais, "__proto__")).toEqual(["a", "b"]);
    const volta = alternarDestino(alternarDestino(mais, "__proto__", "a", false, keys), "__proto__", "b", false, keys);
    protoLimpo(volta);
    expect(Object.keys(volta)).toEqual([]);
    expect(igual(volta, {})).toBe(true);
    // destino `__proto__` numa origem comum
    const d = alternarDestino({}, "a", "__proto__", true, keys);
    protoLimpo(d);
    expect(d.a).toEqual(["__proto__"]);
  });

  it("removerColunaDasTransicoes: a chave `__proto__` que veio do banco passa como propriedade e some quando é a coluna removida", () => {
    const cr = lerTransicoesCru(cruPerigoso());
    const outra = removerColunaDasTransicoes(cr, "b");
    protoLimpo(outra);
    expect(propria(outra, "__proto__")).toEqual(["a"]);
    expect(outra.a).toEqual(["__proto__"]);
    const sem = removerColunaDasTransicoes(cr, "__proto__");
    protoLimpo(sem);
    expect(Object.keys(sem)).toEqual(["a"]);
    expect(sem.a).toEqual(["b"]);
  });

  it("transicoesDoModelo: a linha crua do banco com `__proto__` dentro do mapa não contamina o resultado nem o Object.prototype", () => {
    const linha = JSON.parse('{"kanban_transicoes":{"__proto__":["a","b"],"a":["b"]},"revenda_kanban_transicoes":{"__proto__":["a"]}}');
    const r = transicoesDoModelo(linha, null, ["a", "b"]);
    protoLimpo(r);
    expect(r).toEqual({ a: ["b"] });
    protoLimpo(transicoesDoModelo(linha, "revenda", ["__proto__", "a"]));
    expect(({} as { a?: unknown }).a).toBeUndefined();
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
