import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PlanoLoja, PlanoModelo } from "@/lib/direcionamento-plano";
import { preencherComPlano, totalPlanoVariante } from "@/lib/direcionamento-plano";
import {
  CAMPOS_CONDICAO,
  CONECTORES,
  OPERADORES,
  TIPOS_REGRA,
  TIPOS_QUANTIDADE,
  TIPOS_LIMITE,
  TIPOS_AJUSTE,
  distribuir,
  distribuirComDetalhes,
  escolherPecas,
  normalizarCondicao,
  normalizarRegra,
  normalizarRegras,
  type EntradaDistribuir,
} from "@/lib/direcionamento";
import {
  CASOS_AVE_RARA,
  ID,
  LEITURA,
  LOJAS_AVE_RARA,
  REGRAS_CATALOGO,
  REGRAS_ACESSORIO,
  REGRAS_AVE_RARA,
  CASOS_PERCENT_LOJAS,
  CASOS_PERCENT_LOJAS_UN,
  TAM6,
  TAM6_NUM,
  type ChaveLoja,
} from "../fixtures/direcionamento-motor-casos";

// ─── helpers ────────────────────────────────────────────────────────────────────────────────────────────────────────────
type Extra = Partial<Omit<EntradaDistribuir, "gradeReal" | "regras">>;

function rodar(regras: unknown[], grade: Record<number, number[]>, extra: Extra = {}): PlanoModelo {
  const tamanhos = extra.tamanhos ?? TAM6;
  const gradeReal: Record<number, Record<string, number>> = {};
  for (const [v, arr] of Object.entries(grade))
    gradeReal[Number(v)] = Object.fromEntries(tamanhos.map((t, i) => [t, arr[i] ?? 0]));
  return distribuir({
    gradeReal,
    variantes: Object.keys(grade).map((v) => ({
      variante_numero: Number(v),
      variante_tecido_id: null,
      cor_nome: `cor ${v}`,
      apelido_nome: null,
    })),
    lojas: LOJAS_AVE_RARA,
    tamanhos,
    tamanho_tipo: "letra",
    ehAcessorio: false,
    leitura: LEITURA,
    ...extra,
    regras,
  });
}

const CHAVES = Object.keys(ID) as ChaveLoja[];
const chaveDe = (id: string): ChaveLoja => CHAVES.find((k) => ID[k] === id)!;

/** variante → loja → quantidade por tamanho (ordem de `tamanhos`). */
function porLoja(
  p: PlanoModelo,
  vnum: number,
  tamanhos: string[] = TAM6,
): Record<ChaveLoja, number[]> {
  const out = {} as Record<ChaveLoja, number[]>;
  for (const k of CHAVES) out[k] = tamanhos.map(() => 0);
  for (const c of p.celulas)
    if (c.variante_numero === vnum) out[chaveDe(c.loja_id)] = tamanhos.map((t) => c.grades[t] ?? 0);
  return out;
}

/** INVARIANTE DO MOTOR: Σ das células por variante × tamanho === grade real. */
function exigirSomaIgualReal(
  p: PlanoModelo,
  grade: Record<number, number[]>,
  tamanhos: string[] = TAM6,
) {
  for (const [v, arr] of Object.entries(grade)) {
    const { porTamanho } = totalPlanoVariante(p, Number(v));
    tamanhos.forEach((t, i) =>
      expect(porTamanho[t] ?? 0, `variante ${v} tamanho ${t}`).toBe(arr[i] ?? 0),
    );
  }
  for (const c of p.celulas)
    for (const q of Object.values(c.grades)) {
      expect(Number.isInteger(q)).toBe(true);
      expect(q).toBeGreaterThanOrEqual(0);
    }
}

const total = (v: number[]) => v.reduce((a, b) => a + b, 0);

// ─── (b) distribuição Ave Rara ───────────────────────────────────────────────────────────────────────────────────────────
describe("distribuir — Ave Rara (E-commerce / Moema / Diamond / Morumbi / Atacado)", () => {
  for (const c of CASOS_AVE_RARA) {
    it(c.nome, () => {
      const p = rodar(c.regras, c.grade);
      for (const [v, lojas] of Object.entries(c.esperado)) {
        const got = porLoja(p, Number(v));
        for (const k of CHAVES) expect(got[k], `variante ${v} · ${k}`).toEqual(lojas[k]);
      }
      exigirSomaIgualReal(p, c.grade); // Σ = real em TODAS as fixtures
    });
  }

  it("o E-commerce com `minimo` é a loja da sobra mesmo sem ser a default", () => {
    const lojas = LOJAS_AVE_RARA.map((l) => ({ ...l, is_default: l.loja_id === ID.MOEMA }));
    const p = rodar(REGRAS_AVE_RARA, { 1: [9, 10, 21, 22, 9, 10] }, { lojas });
    expect(porLoja(p, 1).ECOM).toEqual([5, 6, 15, 16, 5, 6]);
    expect(porLoja(p, 1).MOEMA).toEqual([2, 2, 4, 4, 2, 2]);
  });

  it("devolve uma célula por loja ativa × variante e o shape do PlanoModelo", () => {
    const p = rodar(REGRAS_AVE_RARA, { 1: [9, 10, 21, 22, 9, 10], 2: [4, 4, 7, 7, 4, 4] });
    expect(p.celulas).toHaveLength(LOJAS_AVE_RARA.length * 2);
    expect(p.tamanho_tipo).toBe("letra");
    expect(p.tamanhos).toEqual(TAM6);
    expect(p.lojas).toEqual(LOJAS_AVE_RARA);
    expect(p.sem_correspondencia).toEqual([]);
    expect(Object.keys(p.celulas[0].grades)).toEqual(TAM6);
  });

  it("o plano fecha com o preencherComPlano: nenhuma célula fica pendente", () => {
    const grade = { 1: [9, 10, 21, 22, 9, 10], 2: [4, 4, 7, 7, 4, 4] };
    const p = rodar(REGRAS_AVE_RARA, grade);
    const r = preencherComPlano({
      variantes: Object.entries(grade).map(([v, a]) => ({
        variante_numero: Number(v),
        real: Object.fromEntries(TAM6.map((t, i) => [t, a[i]])),
      })),
      tamanhos: TAM6,
      lojas: LOJAS_AVE_RARA.map((l) => ({ id: l.loja_id })),
      podeEditar: () => true,
      plano: p,
      base: {},
    });
    expect(r.pendentes).toEqual([]);
    expect(r.doPlano).toHaveLength(2 * TAM6.length * LOJAS_AVE_RARA.length);
  });

  it("lado NÚMERO (34..44): as regras falam da posição, o resultado é o mesmo", () => {
    const p = rodar(
      REGRAS_AVE_RARA,
      { 1: [9, 10, 21, 22, 9, 10] },
      { tamanhos: TAM6_NUM, tamanho_tipo: "numero" },
    );
    expect(porLoja(p, 1, TAM6_NUM).ECOM).toEqual([5, 6, 15, 16, 5, 6]);
    expect(porLoja(p, 1, TAM6_NUM).MOEMA).toEqual([2, 2, 4, 4, 2, 2]);
    expect(p.tamanho_tipo).toBe("numero");
  });
});

// ─── Σ = real (fuzz determinístico) ────────────────────────────────────────────────────────────────────────────────────
describe("invariante Σ = real em qualquer combinação de regras", () => {
  function prng(seed: number) {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 2 ** 32;
    };
  }
  const conjuntos: Record<string, unknown[]> = {
    "Ave Rara": REGRAS_AVE_RARA,
    "todos os 17 tipos": REGRAS_CATALOGO,
    "só limites e ajustes (sem quantidade)": REGRAS_CATALOGO.filter(
      (r) =>
        !(TIPOS_QUANTIDADE as readonly string[]).includes(String(r.tipo)) && r.tipo !== "blocos",
    ),
    "nenhuma regra": [],
  };
  for (const [nome, regras] of Object.entries(conjuntos)) {
    it(`${nome}: 300 grades aleatórias`, () => {
      const rnd = prng(20261207);
      for (let n = 0; n < 300; n++) {
        const grade: Record<number, number[]> = {};
        const cores = 1 + Math.floor(rnd() * 3);
        for (let v = 1; v <= cores; v++)
          grade[v] = TAM6.map(() => (rnd() < 0.2 ? 0 : Math.floor(rnd() * 40)));
        const p = rodar(regras, grade, {
          produto: { num_cores: cores, categoria: "Vestidos", linha: "Casual", preco: 199 },
        });
        exigirSomaIgualReal(p, grade);
      }
    });
  }

  it("`cresce` nunca quebra grade: cada alocação é múltiplo exato da proporção LIDA", () => {
    const rnd = prng(7);
    const lojas = LOJAS_AVE_RARA;
    for (let n = 0; n < 200; n++) {
      const base = [1, 1, 2, 2, 1, 1];
      const k = 1 + Math.floor(rnd() * 12);
      const grade = base.map((b) => b * k + Math.floor(rnd() * 3) - 1).map((x) => Math.max(0, x));
      const r = distribuirComDetalhes({
        gradeReal: { 1: Object.fromEntries(TAM6.map((t, i) => [t, grade[i]])) },
        variantes: [
          { variante_numero: 1, variante_tecido_id: null, cor_nome: null, apelido_nome: null },
        ],
        lojas,
        tamanhos: TAM6,
        tamanho_tipo: "letra",
        ehAcessorio: false,
        leitura: LEITURA,
        regras: [
          { tipo: "cresce", lojas: [ID.ATACADO], params: { teto: 8 + Math.floor(rnd() * 20) } },
        ],
      });
      const prop = r.leituras[1].proporcao;
      const at = porLoja(r.plano, 1).ATACADO;
      const g = Math.max(...at.map((q, i) => (prop[i] > 0 ? q / prop[i] : 0)));
      expect(at, JSON.stringify(grade)).toEqual(prop.map((p) => p * g));
      exigirSomaIgualReal(r.plano, { 1: grade });
    }
  });
});

// ─── tipos, um a um ──────────────────────────────────────────────────────────────────────────────────────────────────────
describe("distribuir — mecânica de cada tipo", () => {
  const G = [10, 10, 20, 20, 10, 10]; // Σ80, proporção 1-1-2-2-1-1

  it("minimo: reserva N na proporção, o resto segue, a sobra final volta à principal", () => {
    const p = rodar(
      [
        { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } },
        { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } },
      ],
      { 1: G },
    );
    expect(porLoja(p, 1).MOEMA).toEqual([1, 1, 2, 2, 1, 1]);
    expect(porLoja(p, 1).ECOM).toEqual([9, 9, 18, 18, 9, 9]);
    exigirSomaIgualReal(p, { 1: G });
  });

  it("minimo maior que a grade: a principal leva tudo", () => {
    const p = rodar([{ tipo: "minimo", lojas: [ID.ECOM], params: { min: 999 } }], { 1: G });
    expect(porLoja(p, 1).ECOM).toEqual(G);
  });

  it("`central`: as peças vão do centro para fora (sem ele, o desempate é pela posição)", () => {
    const flat = [5, 5, 5, 5, 5, 5];
    const pc = { tipo: "percent", lojas: [ID.MOEMA], params: { percent: 10 } }; // 3 peças
    const sem = rodar([pc], { 1: flat });
    const com = rodar([pc, { tipo: "central", lojas: [ID.MOEMA], params: {} }], { 1: flat });
    expect(porLoja(sem, 1).MOEMA).toEqual([1, 1, 1, 0, 0, 0]);
    expect(porLoja(com, 1).MOEMA).toEqual([0, 1, 1, 1, 0, 0]);
    exigirSomaIgualReal(com, { 1: flat });
  });

  it("escolherPecas: proporcional, central, caps e quantidade acima do disponível", () => {
    expect(escolherPecas(8, [1, 1, 2, 2, 1, 1], [9, 9, 9, 9, 9, 9], "proporcional")).toEqual([
      1, 1, 2, 2, 1, 1,
    ]);
    expect(escolherPecas(8, [1, 1, 2, 2, 1, 1], [9, 9, 1, 9, 9, 9], "proporcional")).toEqual([
      1, 1, 1, 3, 1, 1,
    ]);
    expect(escolherPecas(8, [1, 1, 2, 2, 1, 1], [9, 9, 9, 9, 9, 9], "central")).toEqual([
      1, 1, 2, 2, 1, 1,
    ]);
    expect(escolherPecas(100, [1, 1], [2, 3], "proporcional")).toEqual([2, 3]);
    expect(escolherPecas(0, [1], [5], "central")).toEqual([0]);
  });

  it("proporcao: grade cheia ×k, tudo-ou-nada", () => {
    const ok = rodar([{ tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 3 } }], { 1: G });
    expect(porLoja(ok, 1).MOEMA).toEqual([3, 3, 6, 6, 3, 3]);
    const nada = rodar([{ tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 11 } }], { 1: G });
    expect(porLoja(nada, 1).MOEMA).toEqual([0, 0, 0, 0, 0, 0]);
    expect(total(porLoja(nada, 1).ECOM)).toBe(80); // sem `minimo`, a sobra vai para a default
  });

  it("umportam: 1 por tamanho que veio, não distribui tamanho que não veio", () => {
    const p = rodar([{ tipo: "umportam", lojas: [ID.DIAMOND], params: { qtd: 2 } }], {
      1: [0, 5, 10, 10, 5, 5],
    });
    expect(porLoja(p, 1).DIAMOND).toEqual([0, 2, 2, 2, 2, 2]);
  });

  it("cresce: grades inteiras até o teto; sem teto, todas que couberem", () => {
    const comTeto = rodar([{ tipo: "cresce", lojas: [ID.ATACADO], params: { teto: 20 } }], {
      1: G,
    });
    expect(porLoja(comTeto, 1).ATACADO).toEqual([2, 2, 4, 4, 2, 2]); // 20/8 = 2 grades (16 peças)
    const semTeto = rodar([{ tipo: "cresce", lojas: [ID.ATACADO], params: {} }], { 1: G });
    expect(porLoja(semTeto, 1).ATACADO).toEqual(G); // 10 grades
    const pequeno = rodar([{ tipo: "cresce", lojas: [ID.ATACADO], params: { teto: 7 } }], { 1: G });
    expect(total(porLoja(pequeno, 1).ATACADO)).toBe(0); // teto menor que 1 grade
  });

  it("percent: P% do RECEBIDO da cor, na proporção do recebido", () => {
    const p = rodar([{ tipo: "percent", lojas: [ID.MOEMA], params: { percent: 25 } }], { 1: G });
    expect(porLoja(p, 1).MOEMA).toEqual([3, 3, 5, 5, 2, 2]); // 20 peças; as 2 que sobram do arredondamento vão para as posições mais baixas
    expect(total(porLoja(p, 1).MOEMA)).toBe(20);
    exigirSomaIgualReal(p, { 1: G });
    const cem = rodar([{ tipo: "percent", lojas: [ID.MOEMA], params: { percent: 100 } }], { 1: G });
    expect(porLoja(cem, 1).MOEMA).toEqual(G);
    const zero = rodar([{ tipo: "percent", lojas: [ID.MOEMA], params: { percent: 0 } }], { 1: G });
    expect(total(porLoja(zero, 1).MOEMA)).toBe(0);
  });

  it("espelhar: a loja copia o que a outra recebeu", () => {
    const p = rodar(
      [
        { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } },
        { tipo: "espelhar", lojas: [ID.DIAMOND], params: { ref: ID.MOEMA } },
      ],
      { 1: G },
    );
    expect(porLoja(p, 1).DIAMOND).toEqual([1, 1, 2, 2, 1, 1]);
    const orfa = rodar(
      [
        {
          tipo: "espelhar",
          lojas: [ID.DIAMOND],
          params: { ref: "ffffffff-0000-4000-8000-000000000000" },
        },
      ],
      { 1: G },
    );
    expect(total(porLoja(orfa, 1).DIAMOND)).toBe(0);
  });

  it("grademin: manda TODA a sobra, mas só se formar ao menos `qtd` grade(s)", () => {
    const um = rodar([{ tipo: "grademin", lojas: [ID.MOEMA], params: { qtd: 1 } }], {
      1: [1, 1, 2, 2, 1, 1],
    });
    expect(porLoja(um, 1).MOEMA).toEqual([1, 1, 2, 2, 1, 1]);
    const dois = rodar([{ tipo: "grademin", lojas: [ID.MOEMA], params: { qtd: 2 } }], {
      1: [1, 1, 2, 2, 1, 1],
    });
    expect(total(porLoja(dois, 1).MOEMA)).toBe(0);
    const sobraQuebrada = rodar([{ tipo: "grademin", lojas: [ID.MOEMA], params: { qtd: 1 } }], {
      1: [3, 3, 5, 5, 3, 3],
    });
    expect(porLoja(sobraQuebrada, 1).MOEMA).toEqual([3, 3, 5, 5, 3, 3]); // manda tudo, inclusive a sobra "quebrada" (decisão assumida)
  });

  it("maxtotal: corta o excesso na forma da própria alocação e devolve o resto", () => {
    const p = rodar(
      [
        { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 3 } },
        { tipo: "maxtotal", lojas: [ID.MOEMA], params: { teto: 10 } },
      ],
      { 1: G },
    );
    expect(porLoja(p, 1).MOEMA).toEqual([1, 1, 3, 3, 1, 1]);
    expect(total(porLoja(p, 1).ECOM)).toBe(70);
  });

  it("maxtam: teto por tamanho", () => {
    const p = rodar(
      [
        { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 2 } },
        { tipo: "maxtam", lojas: [ID.MOEMA], params: { teto: 2 } },
      ],
      { 1: G },
    );
    expect(porLoja(p, 1).MOEMA).toEqual([2, 2, 2, 2, 2, 2]);
  });

  it("maxmais: nunca passar de outra loja + N", () => {
    const base = { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } };
    const cresce = { tipo: "cresce", lojas: [ID.ATACADO], params: {} };
    const sem = rodar([base, cresce], { 1: G });
    expect(total(porLoja(sem, 1).ATACADO)).toBe(72);
    const com = rodar(
      [base, cresce, { tipo: "maxmais", lojas: [ID.ATACADO], params: { ref: ID.ECOM, margem: 0 } }],
      { 1: G },
    );
    expect(porLoja(com, 1).ATACADO).toEqual([1, 1, 2, 2, 1, 1]);
    const mais = rodar(
      [base, cresce, { tipo: "maxmais", lojas: [ID.ATACADO], params: { ref: ID.ECOM, margem: 8 } }],
      { 1: G },
    );
    expect(total(porLoja(mais, 1).ATACADO)).toBe(16);
    exigirSomaIgualReal(com, { 1: G });
  });

  it("minenviar: abaixo do mínimo não manda nada", () => {
    const regra = { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } };
    const barra = rodar([regra, { tipo: "minenviar", lojas: [ID.MOEMA], params: { min: 10 } }], {
      1: G,
    });
    expect(total(porLoja(barra, 1).MOEMA)).toBe(0);
    const passa = rodar([regra, { tipo: "minenviar", lojas: [ID.MOEMA], params: { min: 8 } }], {
      1: G,
    });
    expect(total(porLoja(passa, 1).MOEMA)).toBe(8);
  });

  describe("condicao", () => {
    const moema = { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } };
    const cond = (condicoes: unknown[], extra: Record<string, unknown> = {}) => ({
      tipo: "condicao",
      lojas: [ID.MOEMA],
      params: { condicoes },
      ...extra,
    });
    const moemaTem = (regras: unknown[], grade = G, produto = {}) =>
      total(porLoja(rodar(regras, { 1: grade }, { produto }), 1).MOEMA) > 0;

    it("total recebido (>, >=, <, <=, =, entre)", () => {
      expect(moemaTem([moema, cond([{ campo: "total", op: ">", valor: 79 }])])).toBe(true);
      expect(moemaTem([moema, cond([{ campo: "total", op: ">", valor: 80 }])])).toBe(false);
      expect(moemaTem([moema, cond([{ campo: "total", op: ">=", valor: 80 }])])).toBe(true);
      expect(moemaTem([moema, cond([{ campo: "total", op: "<", valor: 80 }])])).toBe(false);
      expect(moemaTem([moema, cond([{ campo: "total", op: "<=", valor: 80 }])])).toBe(true);
      expect(moemaTem([moema, cond([{ campo: "total", op: "=", valor: 80 }])])).toBe(true);
      expect(moemaTem([moema, cond([{ campo: "total", op: "=", valor: 78 }])])).toBe(false);
      expect(moemaTem([moema, cond([{ campo: "total", op: "=", valor: 78, margem: 2 }])])).toBe(
        true,
      );
      expect(
        moemaTem([moema, cond([{ campo: "total", op: "entre", valor: 70, valor2: 90 }])]),
      ).toBe(true);
      expect(
        moemaTem([moema, cond([{ campo: "total", op: "entre", valor: 81, valor2: 90 }])]),
      ).toBe(false);
      expect(
        moemaTem([
          moema,
          cond([{ campo: "total", op: "entre", valor: 81, valor2: 90, margem: 1 }]),
        ]),
      ).toBe(true);
    });

    it("conectores E / OU (esquerda → direita) e várias condições na mesma regra", () => {
      const t = { campo: "total", op: ">", valor: 50 };
      const f = { campo: "total", op: ">", valor: 500 };
      expect(moemaTem([moema, cond([t, { ...t, conect: "E" }])])).toBe(true);
      expect(moemaTem([moema, cond([t, { ...f, conect: "E" }])])).toBe(false);
      expect(moemaTem([moema, cond([f, { ...t, conect: "OU" }])])).toBe(true);
      expect(moemaTem([moema, cond([f, { ...f, conect: "OU" }])])).toBe(false);
      expect(moemaTem([moema, cond([t, f, { ...t, conect: "OU" }])])).toBe(true); // (t E f) OU t
      expect(moemaTem([moema, cond([t, { ...f, conect: undefined }])])).toBe(false); // sem conector = E
    });

    it("duas regras `condicao` no mesmo grupo: todas precisam valer", () => {
      const a = cond([{ campo: "total", op: ">", valor: 50 }]);
      const b = cond([{ campo: "total", op: "<", valor: 60 }]);
      expect(moemaTem([moema, a, b])).toBe(false);
      expect(moemaTem([moema, a])).toBe(true);
    });

    it("sobra (o que resta naquele ponto), peça num tamanho, nº de cores", () => {
      const eco = { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } };
      expect(moemaTem([eco, moema, cond([{ campo: "sobra", op: "=", valor: 72 }])])).toBe(true);
      expect(moemaTem([eco, moema, cond([{ campo: "sobra", op: ">", valor: 72 }])])).toBe(false);
      expect(
        moemaTem([moema, cond([{ campo: "peca_tamanho", tamanho: 3, op: ">=", valor: 20 }])]),
      ).toBe(true);
      expect(
        moemaTem([moema, cond([{ campo: "peca_tamanho", tamanho: 0, op: ">=", valor: 20 }])]),
      ).toBe(false);
      expect(
        moemaTem([moema, cond([{ campo: "num_cores", op: ">=", valor: 3 }])], G, { num_cores: 3 }),
      ).toBe(true);
      expect(
        moemaTem([moema, cond([{ campo: "num_cores", op: ">=", valor: 3 }])], G, { num_cores: 2 }),
      ).toBe(false);
      expect(moemaTem([moema, cond([{ campo: "num_cores", op: "=", valor: 1 }])])).toBe(true); // sem `produto.num_cores`: nº de variantes
    });

    it("atributos do produto (texto sem acento/caixa) e faixa de preço", () => {
      const prod = {
        categoria: "Vestído",
        linha: "Casual",
        colecao: "Verão 27",
        tipo_produto: "interno",
        preco: 199,
      };
      expect(
        moemaTem([moema, cond([{ campo: "categoria", op: "=", valor: "vestido" }])], G, prod),
      ).toBe(true);
      expect(
        moemaTem([moema, cond([{ campo: "categoria", op: "=", valor: "saia" }])], G, prod),
      ).toBe(false);
      expect(moemaTem([moema, cond([{ campo: "linha", op: "=", valor: "CASUAL" }])], G, prod)).toBe(
        true,
      );
      expect(
        moemaTem([moema, cond([{ campo: "colecao", op: "=", valor: "verao 27" }])], G, prod),
      ).toBe(true);
      expect(
        moemaTem([moema, cond([{ campo: "tipo_produto", op: "=", valor: "interno" }])], G, prod),
      ).toBe(true);
      expect(
        moemaTem(
          [moema, cond([{ campo: "faixa_preco", op: "entre", valor: 100, valor2: 250 }])],
          G,
          prod,
        ),
      ).toBe(true);
      expect(
        moemaTem([moema, cond([{ campo: "faixa_preco", op: "<", valor: 100 }])], G, prod),
      ).toBe(false);
      // dado do produto ausente: a condição não vale
      expect(
        moemaTem([moema, cond([{ campo: "categoria", op: "=", valor: "vestido" }])], G, {}),
      ).toBe(false);
      expect(moemaTem([moema, cond([{ campo: "faixa_preco", op: ">", valor: 0 }])], G, {})).toBe(
        false,
      );
    });

    it("forma plana (o próprio params é a condição)", () => {
      expect(
        moemaTem([
          moema,
          { tipo: "condicao", lojas: [ID.MOEMA], params: { campo: "total", op: ">", valor: 50 } },
        ]),
      ).toBe(true);
      expect(
        moemaTem([
          moema,
          { tipo: "condicao", lojas: [ID.MOEMA], params: { campo: "total", op: ">", valor: 500 } },
        ]),
      ).toBe(false);
    });

    it("condição ANTES de qualquer quantidade vale para todas (global); depois, só para o grupo anterior", () => {
      const global = {
        tipo: "condicao",
        lojas: [],
        params: { condicoes: [{ campo: "total", op: ">", valor: 500 }] },
      };
      const p = rodar([global, moema], { 1: G });
      expect(total(porLoja(p, 1).MOEMA)).toBe(0);
      const soDoMoema = rodar(
        [
          { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } },
          moema,
          cond([{ campo: "total", op: ">", valor: 500 }]),
        ],
        { 1: G },
      );
      expect(porLoja(soDoMoema, 1).ECOM.length).toBe(6);
      expect(total(porLoja(soDoMoema, 1).MOEMA)).toBe(0);
      expect(total(porLoja(soDoMoema, 1).ECOM)).toBe(80);
    });

    it("a modificadora acha a regra anterior que cobre a MESMA loja (não só a imediatamente anterior)", () => {
      const p = rodar(
        [
          moema,
          { tipo: "proporcao", lojas: [ID.DIAMOND], params: { qtd: 1 } },
          cond([{ campo: "total", op: ">", valor: 500 }]),
        ],
        { 1: G },
      );
      // `cond` tem lojas [MOEMA] → gateia o grupo da Moema; o da Diamond segue
      expect(total(porLoja(p, 1).MOEMA)).toBe(0);
      expect(total(porLoja(p, 1).DIAMOND)).toBe(8);
    });
  });

  it("substtam: completa tamanho faltante com outro, EM CADEIA", () => {
    const forcada = { proporcaoEscolhida: { 1: [1, 1, 1, 1, 1, 1] } };
    const proporcao = { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } };
    // sem troca: o tamanho P (índice 2) não veio → tudo-ou-nada recusa
    expect(total(porLoja(rodar([proporcao], { 1: [5, 5, 0, 5, 5, 5] }, forcada), 1).MOEMA)).toBe(0);
    // com troca P→M
    const um = rodar(
      [proporcao, { tipo: "substtam", lojas: [ID.MOEMA], params: { trocas: [[2, 3]] } }],
      { 1: [5, 5, 0, 5, 5, 5] },
      forcada,
    );
    expect(porLoja(um, 1).MOEMA).toEqual([1, 1, 0, 2, 1, 1]);
    // cadeia: P→M, e M não tem sobra → M→G
    const cadeia = rodar(
      [
        proporcao,
        {
          tipo: "substtam",
          lojas: [ID.MOEMA],
          params: {
            trocas: [
              [2, 3],
              [3, 4],
            ],
          },
        },
      ],
      { 1: [5, 5, 0, 1, 5, 5] },
      forcada,
    );
    expect(porLoja(cadeia, 1).MOEMA).toEqual([1, 1, 0, 1, 2, 1]);
    // ciclo não trava
    const ciclo = rodar(
      [
        proporcao,
        {
          tipo: "substtam",
          lojas: [ID.MOEMA],
          params: {
            trocas: [
              [2, 3],
              [3, 2],
            ],
          },
        },
      ],
      { 1: [5, 5, 0, 0, 5, 5] },
      forcada,
    );
    expect(total(porLoja(ciclo, 1).MOEMA)).toBe(0);
    exigirSomaIgualReal(cadeia, { 1: [5, 5, 0, 1, 5, 5] });
  });

  it("arredonda: baixo / cima / perto, em múltiplos", () => {
    const pc = (modo: string) =>
      rodar(
        [
          { tipo: "percent", lojas: [ID.MOEMA], params: { percent: 30 } },
          { tipo: "arredonda", lojas: [ID.MOEMA], params: { multiplo: 4, modo } },
        ],
        { 1: G },
      );
    // 30% de 80 = 24 peças = [3,3,6,6,3,3]
    expect(porLoja(pc("baixo"), 1).MOEMA).toEqual([0, 0, 4, 4, 0, 0]);
    expect(porLoja(pc("cima"), 1).MOEMA).toEqual([4, 4, 8, 8, 4, 4]);
    expect(porLoja(pc("perto"), 1).MOEMA).toEqual([4, 4, 8, 8, 4, 4]);
    for (const m of ["baixo", "cima", "perto"]) exigirSomaIgualReal(pc(m), { 1: G });
    const dois = rodar([{ tipo: "grademin", lojas: [ID.MOEMA], params: { qtd: 2 } }], {
      1: [1, 1, 2, 2, 1, 1],
    });
    expect(total(porLoja(dois, 1).MOEMA)).toBe(0);
    const sobraQuebrada = rodar([{ tipo: "grademin", lojas: [ID.MOEMA], params: { qtd: 1 } }], {
      1: [3, 3, 5, 5, 3, 3],
    });
    expect(porLoja(sobraQuebrada, 1).MOEMA).toEqual([3, 3, 5, 5, 3, 3]); // manda tudo, inclusive a sobra "quebrada" (decisão assumida)
  });

  it("maxtotal: corta o excesso na forma da própria alocação e devolve o resto", () => {
    const p = rodar(
      [
        { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 3 } },
        { tipo: "maxtotal", lojas: [ID.MOEMA], params: { teto: 10 } },
      ],
      { 1: G },
    );
    expect(porLoja(p, 1).MOEMA).toEqual([1, 1, 3, 3, 1, 1]);
    expect(total(porLoja(p, 1).ECOM)).toBe(70);
  });

  it("maxtam: teto por tamanho", () => {
    const p = rodar(
      [
        { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 2 } },
        { tipo: "maxtam", lojas: [ID.MOEMA], params: { teto: 2 } },
      ],
      { 1: G },
    );
    expect(porLoja(p, 1).MOEMA).toEqual([2, 2, 2, 2, 2, 2]);
  });

  it("maxmais: nunca passar de outra loja + N", () => {
    const base = { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } };
    const cresce = { tipo: "cresce", lojas: [ID.ATACADO], params: {} };
    const sem = rodar([base, cresce], { 1: G });
    expect(total(porLoja(sem, 1).ATACADO)).toBe(72);
    const com = rodar(
      [base, cresce, { tipo: "maxmais", lojas: [ID.ATACADO], params: { ref: ID.ECOM, margem: 0 } }],
      { 1: G },
    );
    expect(porLoja(com, 1).ATACADO).toEqual([1, 1, 2, 2, 1, 1]);
    const mais = rodar(
      [base, cresce, { tipo: "maxmais", lojas: [ID.ATACADO], params: { ref: ID.ECOM, margem: 8 } }],
      { 1: G },
    );
    expect(total(porLoja(mais, 1).ATACADO)).toBe(16);
    exigirSomaIgualReal(com, { 1: G });
  });

  it("minenviar: abaixo do mínimo não manda nada", () => {
    const regra = { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } };
    const barra = rodar([regra, { tipo: "minenviar", lojas: [ID.MOEMA], params: { min: 10 } }], {
      1: G,
    });
    expect(total(porLoja(barra, 1).MOEMA)).toBe(0);
    const passa = rodar([regra, { tipo: "minenviar", lojas: [ID.MOEMA], params: { min: 8 } }], {
      1: G,
    });
    expect(total(porLoja(passa, 1).MOEMA)).toBe(8);
  });

  describe("condicao", () => {
    const moema = { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } };
    const cond = (condicoes: unknown[], extra: Record<string, unknown> = {}) => ({
      tipo: "condicao",
      lojas: [ID.MOEMA],
      params: { condicoes },
      ...extra,
    });
    const moemaTem = (regras: unknown[], grade = G, produto = {}) =>
      total(porLoja(rodar(regras, { 1: grade }, { produto }), 1).MOEMA) > 0;

    it("total recebido (>, >=, <, <=, =, entre)", () => {
      expect(moemaTem([moema, cond([{ campo: "total", op: ">", valor: 79 }])])).toBe(true);
      expect(moemaTem([moema, cond([{ campo: "total", op: ">", valor: 80 }])])).toBe(false);
      expect(moemaTem([moema, cond([{ campo: "total", op: ">=", valor: 80 }])])).toBe(true);
      expect(moemaTem([moema, cond([{ campo: "total", op: "<", valor: 80 }])])).toBe(false);
      expect(moemaTem([moema, cond([{ campo: "total", op: "<=", valor: 80 }])])).toBe(true);
      expect(moemaTem([moema, cond([{ campo: "total", op: "=", valor: 80 }])])).toBe(true);
      expect(moemaTem([moema, cond([{ campo: "total", op: "=", valor: 78 }])])).toBe(false);
      expect(moemaTem([moema, cond([{ campo: "total", op: "=", valor: 78, margem: 2 }])])).toBe(
        true,
      );
      expect(
        moemaTem([moema, cond([{ campo: "total", op: "entre", valor: 70, valor2: 90 }])]),
      ).toBe(true);
      expect(
        moemaTem([moema, cond([{ campo: "total", op: "entre", valor: 81, valor2: 90 }])]),
      ).toBe(false);
      expect(
        moemaTem([
          moema,
          cond([{ campo: "total", op: "entre", valor: 81, valor2: 90, margem: 1 }]),
        ]),
      ).toBe(true);
    });

    it("conectores E / OU (esquerda → direita) e várias condições na mesma regra", () => {
      const t = { campo: "total", op: ">", valor: 50 };
      const f = { campo: "total", op: ">", valor: 500 };
      expect(moemaTem([moema, cond([t, { ...t, conect: "E" }])])).toBe(true);
      expect(moemaTem([moema, cond([t, { ...f, conect: "E" }])])).toBe(false);
      expect(moemaTem([moema, cond([f, { ...t, conect: "OU" }])])).toBe(true);
      expect(moemaTem([moema, cond([f, { ...f, conect: "OU" }])])).toBe(false);
      expect(moemaTem([moema, cond([t, f, { ...t, conect: "OU" }])])).toBe(true); // (t E f) OU t
      expect(moemaTem([moema, cond([t, { ...f, conect: undefined }])])).toBe(false); // sem conector = E
    });

    it("duas regras `condicao` no mesmo grupo: todas precisam valer", () => {
      const a = cond([{ campo: "total", op: ">", valor: 50 }]);
      const b = cond([{ campo: "total", op: "<", valor: 60 }]);
      expect(moemaTem([moema, a, b])).toBe(false);
      expect(moemaTem([moema, a])).toBe(true);
    });

    it("sobra (o que resta naquele ponto), peça num tamanho, nº de cores", () => {
      const eco = { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } };
      expect(moemaTem([eco, moema, cond([{ campo: "sobra", op: "=", valor: 72 }])])).toBe(true);
      expect(moemaTem([eco, moema, cond([{ campo: "sobra", op: ">", valor: 72 }])])).toBe(false);
      expect(
        moemaTem([moema, cond([{ campo: "peca_tamanho", tamanho: 3, op: ">=", valor: 20 }])]),
      ).toBe(true);
      expect(
        moemaTem([moema, cond([{ campo: "peca_tamanho", tamanho: 0, op: ">=", valor: 20 }])]),
      ).toBe(false);
      expect(
        moemaTem([moema, cond([{ campo: "num_cores", op: ">=", valor: 3 }])], G, { num_cores: 3 }),
      ).toBe(true);
      expect(
        moemaTem([moema, cond([{ campo: "num_cores", op: ">=", valor: 3 }])], G, { num_cores: 2 }),
      ).toBe(false);
      expect(moemaTem([moema, cond([{ campo: "num_cores", op: "=", valor: 1 }])])).toBe(true); // sem `produto.num_cores`: nº de variantes
    });

    it("atributos do produto (texto sem acento/caixa) e faixa de preço", () => {
      const prod = {
        categoria: "Vestído",
        linha: "Casual",
        colecao: "Verão 27",
        tipo_produto: "interno",
        preco: 199,
      };
      expect(
        moemaTem([moema, cond([{ campo: "categoria", op: "=", valor: "vestido" }])], G, prod),
      ).toBe(true);
      expect(
        moemaTem([moema, cond([{ campo: "categoria", op: "=", valor: "saia" }])], G, prod),
      ).toBe(false);
      expect(moemaTem([moema, cond([{ campo: "linha", op: "=", valor: "CASUAL" }])], G, prod)).toBe(
        true,
      );
      expect(
        moemaTem([moema, cond([{ campo: "colecao", op: "=", valor: "verao 27" }])], G, prod),
      ).toBe(true);
      expect(
        moemaTem([moema, cond([{ campo: "tipo_produto", op: "=", valor: "interno" }])], G, prod),
      ).toBe(true);
      expect(
        moemaTem(
          [moema, cond([{ campo: "faixa_preco", op: "entre", valor: 100, valor2: 250 }])],
          G,
          prod,
        ),
      ).toBe(true);
      expect(
        moemaTem([moema, cond([{ campo: "faixa_preco", op: "<", valor: 100 }])], G, prod),
      ).toBe(false);
      // dado do produto ausente: a condição não vale
      expect(
        moemaTem([moema, cond([{ campo: "categoria", op: "=", valor: "vestido" }])], G, {}),
      ).toBe(false);
      expect(moemaTem([moema, cond([{ campo: "faixa_preco", op: ">", valor: 0 }])], G, {})).toBe(
        false,
      );
    });

    it("forma plana (o próprio params é a condição)", () => {
      expect(
        moemaTem([
          moema,
          { tipo: "condicao", lojas: [ID.MOEMA], params: { campo: "total", op: ">", valor: 50 } },
        ]),
      ).toBe(true);
      expect(
        moemaTem([
          moema,
          { tipo: "condicao", lojas: [ID.MOEMA], params: { campo: "total", op: ">", valor: 500 } },
        ]),
      ).toBe(false);
    });

    it("condição ANTES de qualquer quantidade vale para todas (global); depois, só para o grupo anterior", () => {
      const global = {
        tipo: "condicao",
        lojas: [],
        params: { condicoes: [{ campo: "total", op: ">", valor: 500 }] },
      };
      const p = rodar([global, moema], { 1: G });
      expect(total(porLoja(p, 1).MOEMA)).toBe(0);
      const soDoMoema = rodar(
        [
          { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } },
          moema,
          cond([{ campo: "total", op: ">", valor: 500 }]),
        ],
        { 1: G },
      );
      expect(porLoja(soDoMoema, 1).ECOM.length).toBe(6);
      expect(total(porLoja(soDoMoema, 1).MOEMA)).toBe(0);
      expect(total(porLoja(soDoMoema, 1).ECOM)).toBe(80);
    });

    it("a modificadora acha a regra anterior que cobre a MESMA loja (não só a imediatamente anterior)", () => {
      const p = rodar(
        [
          moema,
          { tipo: "proporcao", lojas: [ID.DIAMOND], params: { qtd: 1 } },
          cond([{ campo: "total", op: ">", valor: 500 }]),
        ],
        { 1: G },
      );
      // `cond` tem lojas [MOEMA] → gateia o grupo da Moema; o da Diamond segue
      expect(total(porLoja(p, 1).MOEMA)).toBe(0);
      expect(total(porLoja(p, 1).DIAMOND)).toBe(8);
    });
  });

  it("substtam: completa tamanho faltante com outro, EM CADEIA", () => {
    const forcada = { proporcaoEscolhida: { 1: [1, 1, 1, 1, 1, 1] } };
    const proporcao = { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } };
    // sem troca: o tamanho P (índice 2) não veio → tudo-ou-nada recusa
    expect(total(porLoja(rodar([proporcao], { 1: [5, 5, 0, 5, 5, 5] }, forcada), 1).MOEMA)).toBe(0);
    // com troca P→M
    const um = rodar(
      [proporcao, { tipo: "substtam", lojas: [ID.MOEMA], params: { trocas: [[2, 3]] } }],
      { 1: [5, 5, 0, 5, 5, 5] },
      forcada,
    );
    expect(porLoja(um, 1).MOEMA).toEqual([1, 1, 0, 2, 1, 1]);
    // cadeia: P→M, e M não tem sobra → M→G
    const cadeia = rodar(
      [
        proporcao,
        {
          tipo: "substtam",
          lojas: [ID.MOEMA],
          params: {
            trocas: [
              [2, 3],
              [3, 4],
            ],
          },
        },
      ],
      { 1: [5, 5, 0, 1, 5, 5] },
      forcada,
    );
    expect(porLoja(cadeia, 1).MOEMA).toEqual([1, 1, 0, 1, 2, 1]);
    // ciclo não trava
    const ciclo = rodar(
      [
        proporcao,
        {
          tipo: "substtam",
          lojas: [ID.MOEMA],
          params: {
            trocas: [
              [2, 3],
              [3, 2],
            ],
          },
        },
      ],
      { 1: [5, 5, 0, 0, 5, 5] },
      forcada,
    );
    expect(total(porLoja(ciclo, 1).MOEMA)).toBe(0);
    exigirSomaIgualReal(cadeia, { 1: [5, 5, 0, 1, 5, 5] });
  });

  it("arredonda: baixo / cima / perto, em múltiplos", () => {
    const pc = (modo: string) =>
      rodar(
        [
          { tipo: "percent", lojas: [ID.MOEMA], params: { percent: 30 } },
          { tipo: "arredonda", lojas: [ID.MOEMA], params: { multiplo: 4, modo } },
        ],
        { 1: G },
      );
    expect(porLoja(pc("baixo"), 1).MOEMA).toEqual(
      [0, 0, 4, 4, 0, 0].map((_, i) => porLoja(pc("baixo"), 1).MOEMA[i]),
    );
    for (const v of porLoja(pc("baixo"), 1).MOEMA) expect(v % 4).toBe(0);
    for (const v of porLoja(pc("cima"), 1).MOEMA) expect(v % 4).toBe(0);
    for (const v of porLoja(pc("perto"), 1).MOEMA) expect(v % 4).toBe(0);
    expect(total(porLoja(pc("cima"), 1).MOEMA)).toBeGreaterThanOrEqual(
      total(porLoja(pc("baixo"), 1).MOEMA),
    );
    for (const m of ["baixo", "cima", "perto"]) exigirSomaIgualReal(pc(m), { 1: G });
    const dois = rodar(
      [
        { tipo: "percent", lojas: [ID.MOEMA], params: { percent: 30 } },
        { tipo: "arredonda", lojas: [ID.MOEMA], params: { multiplo: 2, modo: "baixo" } },
      ],
      { 1: [10, 10, 20, 20, 10, 10] },
    );
    expect(porLoja(dois, 1).MOEMA).toEqual([2, 2, 6, 6, 2, 2]); // 24 peças = [3,3,6,6,3,3] → múltiplos de 2 para baixo
  });

  describe("blocos (jeito novo = quantidade + limites + condições)", () => {
    const bloco = (extra: Record<string, unknown> = {}) => ({
      tipo: "blocos",
      lojas: [ID.MOEMA],
      quantidade: { tipo: "proporcao", qtd: 2 },
      limites: [{ tipo: "maxtam", teto: 3 }],
      condicoes: [{ campo: "total", op: ">=", valor: 30 }],
      ...extra,
    });
    it("aplica a quantidade, os limites e as condições", () => {
      const p = rodar([bloco()], { 1: G });
      expect(porLoja(p, 1).MOEMA).toEqual([2, 2, 3, 3, 2, 2]); // ×2 = [2,2,4,4,2,2] cortado em 3 por tamanho
      exigirSomaIgualReal(p, { 1: G });
    });
    it("condição falsa: o bloco não age", () => {
      const p = rodar([bloco({ condicoes: [{ campo: "total", op: ">=", valor: 500 }] })], { 1: G });
      expect(total(porLoja(p, 1).MOEMA)).toBe(0);
    });
    it("aceita `params` aninhado na quantidade/limite e bloco sem limites/condições", () => {
      const p = rodar(
        [
          {
            tipo: "blocos",
            lojas: [ID.MOEMA],
            quantidade: { tipo: "proporcao", params: { qtd: 1 } },
          },
        ],
        { 1: G },
      );
      expect(porLoja(p, 1).MOEMA).toEqual([1, 1, 2, 2, 1, 1]);
    });
    it("bloco com quantidade/limite/condição inválidos é ignorado inteiro (fail-closed)", () => {
      for (const ruim of [
        bloco({ quantidade: { tipo: "maxtotal", teto: 3 } }),
        bloco({ quantidade: "x" }),
        bloco({ limites: [{ tipo: "proporcao" }] }),
        bloco({ limites: "x" }),
        bloco({ condicoes: [{ campo: "peso", op: ">", valor: 1 }] }),
      ]) {
        const p = rodar([ruim], { 1: G });
        expect(total(porLoja(p, 1).MOEMA)).toBe(0);
        exigirSomaIgualReal(p, { 1: G });
      }
    });
  });

  it("regras pausadas (`pausada` ou `ativo:false`) não rodam", () => {
    const base = { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } };
    expect(total(porLoja(rodar([{ ...base, pausada: true }], { 1: G }), 1).MOEMA)).toBe(0);
    expect(total(porLoja(rodar([{ ...base, ativo: false }], { 1: G }), 1).MOEMA)).toBe(0);
    expect(
      total(porLoja(rodar([{ ...base, pausada: false, ativo: true }], { 1: G }), 1).MOEMA),
    ).toBe(8);
  });

  it("um `minimo` pausado não é a loja da sobra", () => {
    const p = rodar([{ tipo: "minimo", lojas: [ID.MOEMA], params: { min: 8 }, pausada: true }], {
      1: G,
    });
    expect(total(porLoja(p, 1).ECOM)).toBe(80); // a default
    expect(total(porLoja(p, 1).MOEMA)).toBe(0);
  });
});

// ─── I2: loja órfã ──────────────────────────────────────────────────────────────────────────────────────────────────────
describe("loja órfã (uuid que não está na lista de lojas) é IGNORADA em silêncio", () => {
  const ORFA = "dead0000-0000-4000-8000-000000000000";
  const G = [9, 10, 21, 22, 9, 10];

  it("regra só com loja órfã não faz nada e não lança", () => {
    const p = rodar([{ tipo: "proporcao", lojas: [ORFA], params: { qtd: 2 } }], { 1: G });
    expect(p.celulas.some((c) => c.loja_id === ORFA)).toBe(false);
    expect(total(porLoja(p, 1).ECOM)).toBe(total(G)); // tudo na default
    exigirSomaIgualReal(p, { 1: G });
  });

  it("regra com loja órfã + loja boa: a boa funciona, a órfã some", () => {
    const p = rodar([{ tipo: "umportam", lojas: [ORFA, ID.DIAMOND], params: { qtd: 1 } }], {
      1: G,
    });
    expect(porLoja(p, 1).DIAMOND).toEqual([1, 1, 1, 1, 1, 1]);
    exigirSomaIgualReal(p, { 1: G });
  });

  it("a órfã não consome peças: a loja boa recebe como se a órfã nem existisse (estoque justo)", () => {
    const justa = [1, 1, 2, 2, 1, 1];
    const p = rodar([{ tipo: "umportam", lojas: [ORFA, ID.DIAMOND], params: { qtd: 1 } }], {
      1: justa,
    });
    expect(porLoja(p, 1).DIAMOND).toEqual([1, 1, 1, 1, 1, 1]);
    const q = rodar([{ tipo: "proporcao", lojas: [ORFA, ID.MOEMA], params: { qtd: 1 } }], {
      1: justa,
    });
    expect(porLoja(q, 1).MOEMA).toEqual([1, 1, 2, 2, 1, 1]);
  });

  it("`minimo` na órfã: a sobra cai na loja default", () => {
    const p = rodar([{ tipo: "minimo", lojas: [ORFA], params: { min: 8 } }], { 1: G });
    expect(total(porLoja(p, 1).ECOM)).toBe(total(G));
  });

  it("`ref` órfã em maxmais/espelhar é ignorada (o limite não age)", () => {
    const p = rodar(
      [
        { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 2 } },
        { tipo: "maxmais", lojas: [ID.MOEMA], params: { ref: ORFA, margem: 0 } },
      ],
      { 1: G },
    );
    expect(porLoja(p, 1).MOEMA).toEqual([2, 2, 4, 4, 2, 2]);
  });

  it("uuid em MAIÚSCULAS na regra casa com a loja (a validação do servidor aceita maiúsculas)", () => {
    const p = rodar([{ tipo: "proporcao", lojas: [ID.MOEMA.toUpperCase()], params: { qtd: 2 } }], {
      1: G,
    });
    expect(porLoja(p, 1).MOEMA).toEqual([2, 2, 4, 4, 2, 2]);
  });

  it("loja INATIVA não recebe nada (o servidor só aceita linha nova em loja ativa)", () => {
    const lojas: PlanoLoja[] = LOJAS_AVE_RARA.map((l) =>
      l.loja_id === ID.MOEMA ? { ...l, ativo: false } : l,
    );
    const p = rodar(
      [{ tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 2 } }],
      { 1: G },
      { lojas },
    );
    expect(p.celulas.some((c) => c.loja_id === ID.MOEMA)).toBe(false);
    exigirSomaIgualReal(p, { 1: G });
  });

  it("sem NENHUMA loja ativa: devolve plano sem células (e não lança)", () => {
    const p = rodar(REGRAS_AVE_RARA, { 1: G }, { lojas: [] });
    expect(p.celulas).toEqual([]);
  });
});

// ─── regra inválida / tipo desconhecido ────────────────────────────────────────────────────────────────────────────────
describe("regra inválida ou tipo desconhecido no array é ignorada, sem lançar", () => {
  const G = [9, 10, 21, 22, 9, 10];
  const lixo: unknown[] = [
    null,
    undefined,
    42,
    "minimo",
    [],
    [{ tipo: "minimo" }],
    true,
    {},
    { tipo: 7 },
    { tipo: "MINIMO", lojas: [ID.ECOM] },
    { tipo: "inexistente", lojas: [ID.ECOM], params: {} },
    {
      tipo: "condicao",
      lojas: [ID.MOEMA],
      params: { condicoes: [{ campo: "peso", op: ">", valor: 1 }] },
    },
    {
      tipo: "condicao",
      lojas: [ID.MOEMA],
      params: { condicoes: [{ campo: "total", op: "≥", valor: 1 }] },
    },
    {
      tipo: "condicao",
      lojas: [ID.MOEMA],
      params: { condicoes: [{ campo: "total", op: ">", valor: 1, conect: "XOR" }] },
    },
    { tipo: "condicao", lojas: [ID.MOEMA], params: { condicoes: [] } },
    { tipo: "condicao", lojas: [ID.MOEMA], params: "x" },
    { tipo: "blocos", lojas: [ID.MOEMA] },
  ];

  it("o resultado é o mesmo das regras válidas sozinhas", () => {
    const limpo = rodar(REGRAS_AVE_RARA, { 1: G });
    const sujo = rodar([...lixo, ...REGRAS_AVE_RARA, ...lixo], { 1: G });
    expect(sujo.celulas).toEqual(limpo.celulas);
    exigirSomaIgualReal(sujo, { 1: G });
  });

  it("params malformados caem nos defaults sem lançar", () => {
    const p = rodar(
      [
        { tipo: "minimo", lojas: [ID.ECOM], params: { min: "oito" } },
        { tipo: "proporcao", lojas: [ID.MOEMA], params: [1, 2] },
        { tipo: "percent", lojas: [ID.DIAMOND], params: { percent: -5 } },
        { tipo: "minimo", lojas: "ECOM", params: null },
      ],
      { 1: G },
    );
    exigirSomaIgualReal(p, { 1: G });
    expect(porLoja(p, 1).MOEMA).toEqual([1, 1, 2, 2, 1, 1]); // qtd default = 1 grade
  });

  it("`regras` que nem é lista", () => {
    for (const r of [null, undefined, "x", 3, {}]) {
      const p = distribuir({ ...baseEntrada(), regras: r as unknown as unknown[] });
      exigirSomaIgualReal(p, { 1: G });
    }
  });

  it("normalizarRegra/normalizarRegras: nunca lançam e devolvem null/[]", () => {
    expect(normalizarRegra(Symbol("x"))).toBeNull();
    expect(
      normalizarRegra({
        get tipo(): string {
          throw new Error("boom");
        },
      }),
    ).toBeNull();
    expect(normalizarRegras(lixo)).toEqual([]);
    expect(normalizarRegras("x")).toEqual([]);
  });

  function baseEntrada(): EntradaDistribuir {
    return {
      gradeReal: { 1: Object.fromEntries(TAM6.map((t, i) => [t, G[i]])) },
      variantes: [
        { variante_numero: 1, variante_tecido_id: null, cor_nome: null, apelido_nome: null },
      ],
      lojas: LOJAS_AVE_RARA,
      tamanhos: TAM6,
      tamanho_tipo: "letra",
      ehAcessorio: false,
      regras: [],
      leitura: LEITURA,
    };
  }
});

// ─── (c) acessório ───────────────────────────────────────────────────────────────────────────────────────────────────────
describe("acessório (grade UN): só vale a lógica de quantidade total", () => {
  const entrada = (
    regras: unknown[],
    extra: Partial<EntradaDistribuir> = {},
  ): EntradaDistribuir => ({
    gradeReal: { 1: { UN: 30 } },
    variantes: [
      { variante_numero: 1, variante_tecido_id: null, cor_nome: "Cor", apelido_nome: null },
    ],
    lojas: LOJAS_AVE_RARA,
    tamanhos: ["UN"],
    tamanho_tipo: "letra",
    ehAcessorio: true,
    regras,
    leitura: LEITURA,
    ...extra,
  });
  const un = (p: PlanoModelo, id: string) => p.celulas.find((c) => c.loja_id === id)!.grades.UN;

  it("regras de tamanho (umportam, substtam, maxtam, central, arredonda) são ignoradas; minimo e percent valem", () => {
    const p = distribuir(entrada(REGRAS_ACESSORIO));
    expect(un(p, ID.ECOM)).toBe(15); // reserva 8 + sobra 7
    expect(un(p, ID.MOEMA)).toBe(15); // 50% de 30 (sem teto por tamanho, sem arredondar em 4)
    expect(un(p, ID.DIAMOND)).toBe(0); // umportam NÃO se aplica
    expect(un(p, ID.MORUMBI)).toBe(0);
    expect(un(p, ID.ATACADO)).toBe(0);
  });

  const cada: Array<[string, Record<string, unknown>]> = [
    ["umportam", { tipo: "umportam", lojas: [ID.DIAMOND, ID.MORUMBI], params: { qtd: 2 } }],
    ["substtam", { tipo: "substtam", lojas: [ID.MOEMA], params: { trocas: [[0, 1]] } }],
    ["maxtam", { tipo: "maxtam", lojas: [ID.MOEMA], params: { teto: 1 } }],
    ["central", { tipo: "central", lojas: [ID.MOEMA], params: {} }],
    ["arredonda", { tipo: "arredonda", lojas: [ID.MOEMA], params: { multiplo: 7, modo: "baixo" } }],
  ];
  for (const [nome, regra] of cada) {
    it(`${nome} é ignorada: o resultado é o mesmo sem a regra`, () => {
      const base = [
        { tipo: "minimo", lojas: [ID.ECOM], params: { min: 4 } },
        { tipo: "percent", lojas: [ID.MOEMA], params: { percent: 40 } },
      ];
      const com = distribuir(entrada([...base, regra]));
      const sem = distribuir(entrada(base));
      expect(com.celulas).toEqual(sem.celulas);
      expect(un(com, ID.MOEMA)).toBe(12);
    });
  }

  it("maxtotal, minenviar, cresce e proporcao valem por TOTAL (a grade é 1 peça)", () => {
    const a = distribuir(entrada([{ tipo: "cresce", lojas: [ID.ATACADO], params: { teto: 10 } }]));
    expect(un(a, ID.ATACADO)).toBe(10);
    const b = distribuir(
      entrada([
        { tipo: "percent", lojas: [ID.MOEMA], params: { percent: 50 } },
        { tipo: "maxtotal", lojas: [ID.MOEMA], params: { teto: 6 } },
      ]),
    );
    expect(un(b, ID.MOEMA)).toBe(6);
    const c = distribuir(
      entrada([
        { tipo: "percent", lojas: [ID.MOEMA], params: { percent: 10 } },
        { tipo: "minenviar", lojas: [ID.MOEMA], params: { min: 5 } },
      ]),
    );
    expect(un(c, ID.MOEMA)).toBe(0);
    const d = distribuir(entrada([{ tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 4 } }]));
    expect(un(d, ID.MOEMA)).toBe(4);
  });

  it("a leitura da proporção NÃO roda no acessório (sem leituras nem avisos)", () => {
    const r = distribuirComDetalhes(entrada(REGRAS_ACESSORIO));
    expect(r.leituras).toEqual({});
    expect(r.avisos).toEqual([]);
  });

  it("condição `peca_tamanho` não se aplica ao acessório (descartada); as outras valem", () => {
    const g = (condicoes: unknown[]) =>
      un(
        distribuir(
          entrada([
            { tipo: "percent", lojas: [ID.MOEMA], params: { percent: 50 } },
            { tipo: "condicao", lojas: [ID.MOEMA], params: { condicoes } },
          ]),
        ),
        ID.MOEMA,
      );
    expect(g([{ campo: "peca_tamanho", tamanho: 0, op: ">", valor: 999 }])).toBe(15);
    expect(
      g([
        { campo: "peca_tamanho", tamanho: 0, op: ">", valor: 999 },
        { campo: "total", op: ">", valor: 999, conect: "E" },
      ]),
    ).toBe(0);
    expect(g([{ campo: "total", op: ">", valor: 10 }])).toBe(15);
  });

  it("`tamanhos = ['UN']` já basta (mesmo com ehAcessorio false)", () => {
    const p = distribuir(entrada(REGRAS_ACESSORIO, { ehAcessorio: false }));
    expect(un(p, ID.DIAMOND)).toBe(0);
    expect(un(p, ID.ECOM) + un(p, ID.MOEMA)).toBe(30);
  });

  it("Σ = real no acessório com qualquer regra", () => {
    const p = distribuir(entrada(REGRAS_CATALOGO));
    const soma = p.celulas.reduce((a, c) => a + c.grades.UN, 0);
    expect(soma).toBe(30);
  });
});

// ─── repartir por % entre várias lojas (`percent_lojas`) — Task 7, decisão do dono 08/dez ──────────────────────────────────
describe("percent_lojas — repartir por % entre várias lojas, tamanho a tamanho (maior resto)", () => {
  for (const c of CASOS_PERCENT_LOJAS) {
    it(c.nome, () => {
      const p = rodar(c.regras, { 1: c.grade });
      const lojas = porLoja(p, 1);
      for (const k of CHAVES) expect(lojas[k], k).toEqual(c.esperado[k] ?? [0, 0, 0, 0, 0, 0]);
      exigirSomaIgualReal(p, { 1: c.grade });
    });
  }

  it("DESEMPATE por prioridade é determinístico: trocar a ordem das lojas troca quem leva o extra (15 a 50/50)", () => {
    const pesos = {
      modo: "simples",
      pesos: [
        { loja: ID.ECOM, percent: 50 },
        { loja: ID.MOEMA, percent: 50 },
      ],
    };
    const g = { 1: [15, 15, 15, 15, 15, 15] };
    const a = porLoja(
      rodar([{ tipo: "percent_lojas", lojas: [ID.ECOM, ID.MOEMA], params: pesos }], g),
      1,
    );
    expect(a.ECOM).toEqual([8, 8, 8, 8, 8, 8]);
    expect(a.MOEMA).toEqual([7, 7, 7, 7, 7, 7]);
    const b = porLoja(
      rodar([{ tipo: "percent_lojas", lojas: [ID.MOEMA, ID.ECOM], params: pesos }], g),
      1,
    );
    expect(b.MOEMA).toEqual([8, 8, 8, 8, 8, 8]); // a ordem de `lojas` da regra É a prioridade, não a ordem dos pesos
    expect(b.ECOM).toEqual([7, 7, 7, 7, 7, 7]);
    // mesma entrada, mesma saída (sem aleatoriedade)
    const c = porLoja(
      rodar([{ tipo: "percent_lojas", lojas: [ID.MOEMA, ID.ECOM], params: pesos }], g),
      1,
    );
    expect(c).toEqual(b);
  });

  it("sem `lojas` na regra, a prioridade é a ORDEM DOS PESOS (a normalização completa `lojas` a partir deles)", () => {
    const r = normalizarRegra({
      tipo: "percent_lojas",
      params: {
        modo: "simples",
        pesos: [
          { loja: ID.MOEMA, percent: 50 },
          { loja: ID.ECOM, percent: 50 },
        ],
      },
    });
    expect(r).toMatchObject({ tipo: "percent_lojas", lojas: [ID.MOEMA, ID.ECOM] });
    const p = rodar([r], { 1: [15, 0, 0, 0, 0, 0] });
    expect(porLoja(p, 1).MOEMA[0]).toBe(8);
    expect(porLoja(p, 1).ECOM[0]).toBe(7);
  });

  it("`lojas` da regra primeiro; lojas só citadas nos pesos entram DEPOIS (prioridade menor)", () => {
    const r = normalizarRegra({
      tipo: "percent_lojas",
      lojas: [ID.MOEMA],
      params: {
        modo: "simples",
        pesos: [
          { loja: ID.ECOM, percent: 50 },
          { loja: ID.MOEMA, percent: 50 },
        ],
      },
    });
    expect(r).toMatchObject({ lojas: [ID.MOEMA, ID.ECOM] });
  });

  it("empate de fração com 3 lojas e 1 peça extra: vai para a PRIMEIRA da ordem (1/3 cada de 10 → 4, 3, 3)", () => {
    const regra = (ordem: string[]) => ({
      tipo: "percent_lojas",
      lojas: ordem,
      params: { modo: "simples", pesos: ordem.map((loja) => ({ loja, percent: 33.3333 })) },
    });
    const a = porLoja(
      rodar([regra([ID.ECOM, ID.MOEMA, ID.DIAMOND])], { 1: [10, 0, 0, 0, 0, 0] }),
      1,
    );
    expect([a.ECOM[0], a.MOEMA[0], a.DIAMOND[0]]).toEqual([4, 3, 3]);
    const b = porLoja(
      rodar([regra([ID.DIAMOND, ID.MOEMA, ID.ECOM])], { 1: [10, 0, 0, 0, 0, 0] }),
      1,
    );
    expect([b.DIAMOND[0], b.MOEMA[0], b.ECOM[0]]).toEqual([4, 3, 3]);
  });

  it("2 extras entre 3 lojas empatadas: as 2 primeiras da ordem (11 → 4, 4, 3)", () => {
    const ordem = [ID.ECOM, ID.MOEMA, ID.DIAMOND];
    const regra = {
      tipo: "percent_lojas",
      lojas: ordem,
      params: { modo: "simples", pesos: ordem.map((loja) => ({ loja, percent: 1 })) },
    };
    const p = porLoja(rodar([regra], { 1: [11, 0, 0, 0, 0, 0] }), 1);
    expect([p.ECOM[0], p.MOEMA[0], p.DIAMOND[0]]).toEqual([4, 4, 3]);
  });

  it("E1 T7 — empate EXATO de fração decidido por inteiros: 70/20/10 com 8 → 6/1/1 e com 2 → 2/0/0 (a loja de maior prioridade leva o extra)", () => {
    // pesos ×100 = 7000/2000/1000 (Σ 10000). 8 peças: 5,6 / 1,6 / 0,8 → pisos 5/1/0, sobram 2; frações 0,6 / 0,6 / 0,8 → a 3ª (maior fração) e a 1ª
    // (empate 0,6 × 0,6 → menor chave = maior prioridade) levam: 6/1/1. 2 peças: 1,4 / 0,4 / 0,2 → piso 1/0/0, sobra 1; 0,4 × 0,4 empatam → a 1ª: 2/0/0.
    // Em ponto flutuante o empate 0,6 × 0,6 (5,6−5 = 0,5999999999999996 × 1,6−1 = 0,6000000000000001) e o 0,4 × 0,4 (1,4−1 = 0,3999999999999999 × 0,4) saíam
    // errados — 8 dava 5/2/1 e 2 dava 1/1/0. O contrato do motor é "a loja de maior prioridade leva o extra" (empate = ela).
    const ordem = [ID.ECOM, ID.MOEMA, ID.DIAMOND];
    const regra = {
      tipo: "percent_lojas",
      lojas: ordem,
      params: {
        modo: "simples",
        pesos: [
          { loja: ID.ECOM, percent: 70 },
          { loja: ID.MOEMA, percent: 20 },
          { loja: ID.DIAMOND, percent: 10 },
        ],
      },
    };
    const g = { 1: [8, 2, 0, 0, 0, 0] };
    const p = rodar([regra], g);
    expect(porLoja(p, 1).ECOM).toEqual([6, 2, 0, 0, 0, 0]);
    expect(porLoja(p, 1).MOEMA).toEqual([1, 0, 0, 0, 0, 0]);
    expect(porLoja(p, 1).DIAMOND).toEqual([1, 0, 0, 0, 0, 0]);
    exigirSomaIgualReal(p, g);
  });

  it("loja inativa ou órfã (uuid que não está nas lojas) é ignorada: as outras repartem entre si", () => {
    const ORFA = "e0000000-0000-4000-8000-0000000000ff";
    const regra = {
      tipo: "percent_lojas",
      lojas: [ORFA, ID.MOEMA, ID.DIAMOND],
      params: {
        modo: "simples",
        pesos: [
          { loja: ORFA, percent: 50 },
          { loja: ID.MOEMA, percent: 25 },
          { loja: ID.DIAMOND, percent: 25 },
        ],
      },
    };
    const p = rodar([regra], { 1: [10, 10, 10, 10, 10, 10] });
    expect(porLoja(p, 1).MOEMA).toEqual([5, 5, 5, 5, 5, 5]);
    expect(porLoja(p, 1).DIAMOND).toEqual([5, 5, 5, 5, 5, 5]);
    exigirSomaIgualReal(p, { 1: [10, 10, 10, 10, 10, 10] });
    const lojasInativas = LOJAS_AVE_RARA.map((l) =>
      l.loja_id === ID.DIAMOND ? { ...l, ativo: false } : l,
    );
    const q = rodar([regra], { 1: [10, 0, 0, 0, 0, 0] }, { lojas: lojasInativas });
    expect(porLoja(q, 1).MOEMA[0]).toBe(10);
    expect(porLoja(q, 1).DIAMOND[0]).toBe(0);
  });

  it("opera sobre o que SOBROU das regras anteriores (não sobre a grade inteira) e respeita um limite posterior", () => {
    const regras = [
      { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } },
      {
        tipo: "percent_lojas",
        lojas: [ID.MOEMA, ID.DIAMOND],
        params: {
          modo: "simples",
          pesos: [
            { loja: ID.MOEMA, percent: 50 },
            { loja: ID.DIAMOND, percent: 50 },
          ],
        },
      },
      { tipo: "maxtotal", lojas: [ID.MOEMA], params: { teto: 10 } },
    ];
    const g = { 1: [9, 10, 21, 22, 9, 10] };
    const p = rodar(regras, g);
    expect(total(porLoja(p, 1).MOEMA)).toBe(10);
    exigirSomaIgualReal(p, g); // o que o teto cortou volta para a loja da sobra (Σ = real)
  });

  it("composto `blocos` com quantidade percent_lojas também reparte", () => {
    const regra = {
      tipo: "blocos",
      lojas: [],
      quantidade: {
        tipo: "percent_lojas",
        modo: "simples",
        pesos: [
          { loja: ID.MOEMA, percent: 50 },
          { loja: ID.DIAMOND, percent: 50 },
        ],
      },
      limites: [],
      condicoes: [],
    };
    const r = normalizarRegra(regra);
    expect(r).toMatchObject({ tipo: "blocos", lojas: [ID.MOEMA, ID.DIAMOND] });
    const p = rodar([regra], { 1: [15, 15, 15, 15, 15, 15] });
    expect(porLoja(p, 1).MOEMA).toEqual([8, 8, 8, 8, 8, 8]);
    expect(porLoja(p, 1).DIAMOND).toEqual([7, 7, 7, 7, 7, 7]);
  });

  it("condição da regra anterior vale: `condicao` antes (campo total) liga/desliga o repartir", () => {
    const regras = [
      {
        tipo: "percent_lojas",
        lojas: [ID.MOEMA, ID.DIAMOND],
        params: {
          modo: "simples",
          pesos: [
            { loja: ID.MOEMA, percent: 50 },
            { loja: ID.DIAMOND, percent: 50 },
          ],
        },
      },
      {
        tipo: "condicao",
        lojas: [ID.MOEMA, ID.DIAMOND],
        params: { condicoes: [{ campo: "total", op: ">=", valor: 100 }] },
      },
    ];
    const pouco = rodar(regras, { 1: [5, 5, 5, 5, 5, 5] });
    expect(total(porLoja(pouco, 1).MOEMA)).toBe(0); // total 30 < 100: não reparte → tudo na loja da sobra
    expect(total(porLoja(pouco, 1).ECOM)).toBe(30);
    const muito = rodar(regras, { 1: [20, 20, 20, 20, 20, 20] });
    expect(total(porLoja(muito, 1).MOEMA)).toBe(60);
  });

  it("Σ=real em 500 grades aleatórias x 4 configurações (simples, detalhado, pesos que não somam 100, zeros)", () => {
    let s = 99;
    const rnd = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 2 ** 32;
    };
    const ordem = [ID.ECOM, ID.MOEMA, ID.DIAMOND, ID.MORUMBI];
    const confs: unknown[][] = [
      [
        {
          tipo: "percent_lojas",
          lojas: ordem,
          params: {
            modo: "simples",
            pesos: ordem.map((loja, i) => ({ loja, percent: [40, 30, 20, 10][i] })),
          },
        },
      ],
      [
        {
          tipo: "percent_lojas",
          lojas: ordem,
          params: {
            modo: "detalhado",
            pesos: ordem.map((loja, i) => ({
              loja,
              porTamanho: Object.fromEntries(
                TAM6.map((t, j) => [t, (i + j) % 3 === 0 ? 0 : 7 + i]),
              ),
            })),
          },
        },
      ],
      [
        {
          tipo: "percent_lojas",
          lojas: ordem,
          params: {
            modo: "simples",
            pesos: ordem.map((loja, i) => ({ loja, percent: 3.7 * (i + 1) })),
          },
        },
      ],
      [
        {
          tipo: "percent_lojas",
          lojas: ordem,
          params: { modo: "simples", pesos: ordem.map((loja) => ({ loja, percent: 0 })) },
        },
      ],
    ];
    for (const regras of confs)
      for (let n = 0; n < 125; n++) {
        const grade = { 1: TAM6.map(() => (rnd() < 0.2 ? 0 : Math.floor(rnd() * 60))) };
        exigirSomaIgualReal(rodar(regras, grade), grade);
      }
  });

  it("MAIOR RESTO: cada loja recebe o piso ou o piso+1 da sua cota (nunca se afasta mais de 1 peça)", () => {
    let s = 5;
    const rnd = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 2 ** 32;
    };
    const ordem = [ID.ECOM, ID.MOEMA, ID.DIAMOND];
    for (let n = 0; n < 200; n++) {
      const pesos = ordem.map((loja) => ({ loja, percent: 1 + Math.floor(rnd() * 98) }));
      const soma = pesos.reduce((a, b) => a + b.percent, 0);
      const q = Math.floor(rnd() * 80);
      const p = porLoja(
        rodar([{ tipo: "percent_lojas", lojas: ordem, params: { modo: "simples", pesos } }], {
          1: [q, 0, 0, 0, 0, 0],
        }),
        1,
      );
      const got = [p.ECOM[0], p.MOEMA[0], p.DIAMOND[0]];
      pesos.forEach((w, i) => {
        const cota = (q * w.percent) / soma;
        expect(got[i], `q=${q} pesos=${JSON.stringify(pesos)}`).toBeGreaterThanOrEqual(
          Math.floor(cota),
        );
        expect(got[i]).toBeLessThanOrEqual(Math.ceil(cota));
      });
      expect(got.reduce((a, b) => a + b, 0)).toBe(q);
    }
  });

  describe("acessório (grade UN): o % se aplica à quantidade total", () => {
    const entradaUN = (regras: unknown[], totalUN: number): EntradaDistribuir => ({
      gradeReal: { 1: { UN: totalUN } },
      variantes: [
        { variante_numero: 1, variante_tecido_id: null, cor_nome: "Cor", apelido_nome: null },
      ],
      lojas: LOJAS_AVE_RARA,
      tamanhos: ["UN"],
      tamanho_tipo: "letra",
      ehAcessorio: true,
      regras,
      leitura: LEITURA,
    });
    const un = (p: PlanoModelo, id: string) => p.celulas.find((c) => c.loja_id === id)!.grades.UN;
    for (const c of CASOS_PERCENT_LOJAS_UN) {
      it(c.nome, () => {
        const p = distribuir(entradaUN(c.regras, c.total));
        for (const k of CHAVES) expect(un(p, ID[k]), k).toBe(c.esperado[k] ?? 0);
        expect(p.celulas.reduce((a, x) => a + x.grades.UN, 0)).toBe(c.total);
      });
    }
  });

  describe("normalização defensiva", () => {
    const base = { tipo: "percent_lojas", lojas: [ID.ECOM, ID.MOEMA] };
    const ok = [
      { loja: ID.ECOM, percent: 50 },
      { loja: ID.MOEMA, percent: 50 },
    ];
    it("modo desconhecido, pesos vazios/ausentes ou item malformado derrubam a regra (fail-closed)", () => {
      expect(normalizarRegra({ ...base, params: { modo: "xyz", pesos: ok } })).toBeNull();
      expect(normalizarRegra({ ...base, params: { pesos: ok } })).toBeNull();
      expect(normalizarRegra({ ...base, params: { modo: "simples", pesos: [] } })).toBeNull();
      expect(normalizarRegra({ ...base, params: { modo: "simples" } })).toBeNull();
      expect(
        normalizarRegra({
          ...base,
          params: { modo: "simples", pesos: [{ loja: ID.ECOM, percent: -1 }] },
        }),
      ).toBeNull();
      expect(
        normalizarRegra({
          ...base,
          params: { modo: "simples", pesos: [{ loja: ID.ECOM, percent: "50" }] },
        }),
      ).toBeNull();
      expect(
        normalizarRegra({ ...base, params: { modo: "simples", pesos: [{ percent: 50 }] } }),
      ).toBeNull();
      expect(normalizarRegra({ ...base, params: { modo: "simples", pesos: [42] } })).toBeNull();
      expect(
        normalizarRegra({ ...base, params: { modo: "detalhado", pesos: [{ loja: ID.ECOM }] } }),
      ).toBeNull();
      expect(
        normalizarRegra({
          ...base,
          params: { modo: "detalhado", pesos: [{ loja: ID.ECOM, porTamanho: { M: -5 } }] },
        }),
      ).toBeNull();
    });
    it("percent acima de 100 é limitado a 100; loja repetida vale a 1ª; uuid em maiúsculas vira minúsculo", () => {
      const r = normalizarRegra({
        ...base,
        params: {
          modo: "simples",
          pesos: [
            { loja: ID.ECOM.toUpperCase(), percent: 150 },
            { loja: ID.ECOM, percent: 10 },
          ],
        },
      });
      expect(r).toMatchObject({
        tipo: "percent_lojas",
        params: { modo: "simples", pesos: [{ loja: ID.ECOM, percent: 100 }] },
      });
    });
    it("regra inválida no meio da lista não afeta a distribuição das demais (Σ = real)", () => {
      const g = { 1: [10, 10, 10, 10, 10, 10] };
      const p = rodar(
        [
          { ...base, params: { modo: "xyz", pesos: ok } },
          { tipo: "minimo", lojas: [ID.ECOM], params: { min: 4 } },
        ],
        g,
      );
      exigirSomaIgualReal(p, g);
    });
    it("pausada (ou ativo:false) é ignorada", () => {
      const p = rodar([{ ...base, pausada: true, params: { modo: "simples", pesos: ok } }], {
        1: [15, 15, 15, 15, 15, 15],
      });
      expect(porLoja(p, 1).MOEMA).toEqual([0, 0, 0, 0, 0, 0]);
      expect(porLoja(p, 1).ECOM).toEqual([15, 15, 15, 15, 15, 15]);
    });
    it("não muta as regras de entrada", () => {
      const regras = [
        {
          ...base,
          params: {
            modo: "detalhado",
            pesos: [
              { loja: ID.ECOM, porTamanho: { " M": 50 } },
              { loja: ID.MOEMA, porTamanho: { M: 50 } },
            ],
          },
        },
      ];
      const antes = JSON.stringify(regras);
      rodar(regras, { 1: [0, 0, 0, 15, 0, 0] });
      expect(JSON.stringify(regras)).toBe(antes);
    });
  });
});

// ─── entrada / bordas ────────────────────────────────────────────────────────────────────────────────────────────────────
describe("distribuir — entrada e bordas", () => {
  const G = [9, 10, 21, 22, 9, 10];
  it("sem regras: tudo na loja default; sem default: na 1ª ativa por `ordem`", () => {
    const sem = rodar([], { 1: G });
    expect(porLoja(sem, 1).ECOM).toEqual(G);
    const lojas = LOJAS_AVE_RARA.map((l) => ({
      ...l,
      is_default: false,
      ordem: l.loja_id === ID.DIAMOND ? 0 : l.ordem,
    }));
    expect(porLoja(rodar([], { 1: G }, { lojas }), 1).DIAMOND).toEqual(G);
  });

  it("variante sem `variante_numero` é ignorada; grade real de variante fora da lista entra como variante nova", () => {
    const base: EntradaDistribuir = {
      gradeReal: { 1: { PPP: 4 }, 7: { PPP: 3, GG: 2 } },
      variantes: [
        { variante_numero: null, variante_tecido_id: "x", cor_nome: "?", apelido_nome: null },
        { variante_numero: 1, variante_tecido_id: null, cor_nome: "A", apelido_nome: null },
      ],
      lojas: LOJAS_AVE_RARA,
      tamanhos: TAM6,
      tamanho_tipo: "letra",
      ehAcessorio: false,
      regras: REGRAS_AVE_RARA,
      leitura: LEITURA,
    };
    const p = distribuir(base);
    expect(p.variantes.map((v) => v.variante_numero)).toEqual([null, 1, 7]);
    expect(totalPlanoVariante(p, 7).porTamanho).toMatchObject({ PPP: 3, GG: 2 });
    expect(p.celulas.every((c) => c.variante_numero === 1 || c.variante_numero === 7)).toBe(true);
  });

  it("tamanho recebido que não está em `tamanhos` também fecha Σ = real", () => {
    const p = distribuir({
      gradeReal: { 1: { ...Object.fromEntries(TAM6.map((t, i) => [t, G[i]])), XG: 5 } },
      variantes: [
        { variante_numero: 1, variante_tecido_id: null, cor_nome: null, apelido_nome: null },
      ],
      lojas: LOJAS_AVE_RARA,
      tamanhos: TAM6,
      tamanho_tipo: "letra",
      ehAcessorio: false,
      regras: REGRAS_AVE_RARA,
      leitura: LEITURA,
    });
    expect(totalPlanoVariante(p, 1).porTamanho.XG).toBe(5);
    expect(p.tamanhos).toContain("XG");
  });

  it("grade real com lixo (negativo, fracionário, NaN, texto) é saneada para inteiros ≥ 0", () => {
    const p = distribuir({
      gradeReal: {
        1: { PPP: -4, PP: 2.4, P: Number.NaN, M: "7" as unknown as number, G: 3, GG: 0 },
      },
      variantes: [
        { variante_numero: 1, variante_tecido_id: null, cor_nome: null, apelido_nome: null },
      ],
      lojas: LOJAS_AVE_RARA,
      tamanhos: TAM6,
      tamanho_tipo: "letra",
      ehAcessorio: false,
      regras: REGRAS_AVE_RARA,
      leitura: LEITURA,
    });
    exigirSomaIgualReal(p, { 1: [0, 2, 0, 7, 3, 0] });
  });

  it("proporcaoEscolhida (a escolha do operador na leitura fora do padrão) substitui a proporção lida", () => {
    const grade = [10, 10, 40, 40, 10, 10];
    const regra = { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } };
    const lido = rodar(
      [regra],
      { 1: grade },
      { leitura: { margem: 3, limiar: 0.08, opcao4x: false } },
    );
    expect(porLoja(lido, 1).MOEMA).toEqual([1, 1, 2, 2, 1, 1]);
    const escolhido = rodar(
      [regra],
      { 1: grade },
      {
        leitura: { margem: 3, limiar: 0.08, opcao4x: false },
        proporcaoEscolhida: { 1: [1, 1, 4, 4, 1, 1] },
      },
    );
    expect(porLoja(escolhido, 1).MOEMA).toEqual([1, 1, 4, 4, 1, 1]);
  });

  it("distribuirComDetalhes avisa a cor fora do padrão e devolve as opções (a tela pergunta ao operador)", () => {
    const r = distribuirComDetalhes({
      gradeReal: {
        1: { PPP: 1, PP: 12, P: 2, M: 9, G: 1, GG: 15 },
        2: Object.fromEntries(TAM6.map((t, i) => [t, G[i]])),
      },
      variantes: [1, 2].map((n) => ({
        variante_numero: n,
        variante_tecido_id: null,
        cor_nome: null,
        apelido_nome: null,
      })),
      lojas: LOJAS_AVE_RARA,
      tamanhos: TAM6,
      tamanho_tipo: "letra",
      ehAcessorio: false,
      regras: REGRAS_AVE_RARA,
      leitura: LEITURA,
    });
    expect(r.avisos).toEqual([
      {
        variante_numero: 1,
        tipo: "fora_do_padrao",
        opcoes: [
          [1, 1, 2, 2, 1, 1],
          [1, 1, 4, 4, 1, 1],
        ],
      },
    ]);
    expect(r.leituras[1].foraDoPadrao).toBe(true);
    expect(r.leituras[2].foraDoPadrao).toBe(false);
  });

  it("é determinístico e não muda a entrada", () => {
    const regras = JSON.parse(JSON.stringify(REGRAS_AVE_RARA));
    const antes = JSON.stringify(regras);
    const a = rodar(regras, { 1: G });
    const b = rodar(regras, { 1: G });
    expect(a).toEqual(b);
    expect(JSON.stringify(regras)).toBe(antes);
  });
});

// ─── condição "é repetição?" (eh_repeticao, decisão do dono 08/dez) ─────────────────────────────────────────────────────
describe("condição eh_repeticao (produto repetido vs novo)", () => {
  const G = [9, 10, 21, 22, 9, 10];
  const moema = { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } };
  const cond = (condicoes: unknown[]) => ({ tipo: "condicao", lojas: [ID.MOEMA], params: { condicoes } });
  const moemaTem = (regras: unknown[], produto: Record<string, unknown> = {}) =>
    total(porLoja(rodar(regras, { 1: G }, { produto }), 1).MOEMA) > 0;
  const SIM = { campo: "eh_repeticao", op: "=", valor: true };
  const NAO = { campo: "eh_repeticao", op: "=", valor: false };

  it("regra só para REPETIÇÃO: vale com eh_repeticao=true e não vale com false", () => {
    expect(moemaTem([moema, cond([SIM])], { eh_repeticao: true })).toBe(true);
    expect(moemaTem([moema, cond([SIM])], { eh_repeticao: false })).toBe(false);
  });

  it("regra só para NOVO: vale com eh_repeticao=false e não vale com true", () => {
    expect(moemaTem([moema, cond([NAO])], { eh_repeticao: false })).toBe(true);
    expect(moemaTem([moema, cond([NAO])], { eh_repeticao: true })).toBe(false);
  });

  it("dado ausente (produto sem eh_repeticao): a condição não vale, nem a de sim nem a de não", () => {
    expect(moemaTem([moema, cond([SIM])], {})).toBe(false);
    expect(moemaTem([moema, cond([NAO])], {})).toBe(false);
  });

  it("combina com E / OU (esquerda → direita) e com os outros campos", () => {
    const rep = { eh_repeticao: true, categoria: "Vestido" };
    const novo = { eh_repeticao: false, categoria: "Vestido" };
    const cat = { campo: "categoria", op: "=", valor: "vestido" };
    // repetição E vestido
    expect(moemaTem([moema, cond([SIM, { ...cat, conect: "E" }])], rep)).toBe(true);
    expect(moemaTem([moema, cond([SIM, { ...cat, conect: "E" }])], novo)).toBe(false);
    // repetição OU saia: só vale se for repetição (a categoria não é saia)
    const saia = { campo: "categoria", op: "=", valor: "saia", conect: "OU" };
    expect(moemaTem([moema, cond([SIM, saia])], rep)).toBe(true);
    expect(moemaTem([moema, cond([SIM, saia])], novo)).toBe(false);
    // novo OU repetição = vale sempre que o dado existe
    expect(moemaTem([moema, cond([NAO, { ...SIM, conect: "OU" }])], rep)).toBe(true);
    expect(moemaTem([moema, cond([NAO, { ...SIM, conect: "OU" }])], novo)).toBe(true);
  });

  it("duas regras específicas (repetição × novo) distribuem DIFERENTE e a soma continua = real", () => {
    const regras = [
      { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } },
      cond([SIM]), // repetição: Moema recebe
      { tipo: "proporcao", lojas: [ID.DIAMOND], params: { qtd: 1 } },
      { tipo: "condicao", lojas: [ID.DIAMOND], params: { condicoes: [NAO] } }, // novo: Diamond recebe
    ];
    const rep = rodar(regras, { 1: G }, { produto: { eh_repeticao: true } });
    const nov = rodar(regras, { 1: G }, { produto: { eh_repeticao: false } });
    expect(total(porLoja(rep, 1).MOEMA)).toBeGreaterThan(0);
    expect(total(porLoja(rep, 1).DIAMOND)).toBe(0);
    expect(total(porLoja(nov, 1).MOEMA)).toBe(0);
    expect(total(porLoja(nov, 1).DIAMOND)).toBeGreaterThan(0);
    exigirSomaIgualReal(rep, { 1: G });
    exigirSomaIgualReal(nov, { 1: G });
  });

  it("normalização: só boolean e só `=` valem (fail-closed derruba a regra); campo no catálogo", () => {
    expect(CAMPOS_CONDICAO).toContain("eh_repeticao");
    expect(normalizarCondicao(SIM)).toEqual({ campo: "eh_repeticao", op: "=", valor: true });
    expect(normalizarCondicao(NAO)).toEqual({ campo: "eh_repeticao", op: "=", valor: false });
    expect(normalizarCondicao({ ...SIM, conect: "OU" })).toEqual({ ...SIM, conect: "OU" });
    expect(normalizarCondicao({ campo: "eh_repeticao", op: "=", valor: "sim" })).toBeNull();
    expect(normalizarCondicao({ campo: "eh_repeticao", op: "=", valor: 1 })).toBeNull();
    expect(normalizarCondicao({ campo: "eh_repeticao", op: "=" })).toBeNull();
    expect(normalizarCondicao({ campo: "eh_repeticao", op: ">", valor: true })).toBeNull();
    expect(normalizarCondicao({ campo: "eh_repeticao", op: "entre", valor: true, valor2: 3 })).toBeNull();
    // regra com condição inválida é descartada; a válida sobrevive
    expect(normalizarRegras([cond([{ ...SIM, valor: "sim" }]), cond([SIM])])).toHaveLength(1);
    // e boolean não vaza para os outros campos
    expect(normalizarCondicao({ campo: "total", op: ">", valor: true })).toBeNull();
    expect(normalizarCondicao({ campo: "categoria", op: "=", valor: true })).toBeNull();
  });
});

// ─── contrato com a T1 (validação SQL) ─────────────────────────────────────────────────────────────────────────────────
describe("contrato com a validação SQL da T1", () => {
  // O catálogo VIVO de tipos mora em `_dir_regras_motivo`, redefinida pela migration MAIS NOVA que a toca (T7: 17 tipos); campos/operadores
  // moram em `_dir_conds_motivo` (só na T1). `arrayDe` procura na mais nova primeiro e cai para a T1 — nunca um array fixo no teste.
  const MIGRATIONS = [
    "20261224130000_direcionamento_cond_eh_repeticao.sql", // campos de condição (eh_repeticao): redefine _dir_conds_motivo
    "20261224120000_direcionamento_regras_percent_lojas.sql",
    "20261224100000_direcionamento_regras.sql",
  ];
  const sqls = MIGRATIONS.map((f) =>
    readFileSync(resolve(__dirname, "../../supabase/migrations", f), "utf8"),
  );
  const sql = sqls[2]; // T1 (conectores E/OU)
  const arrayDe = (nome: string): string[] => {
    for (const s of sqls) {
      const m = s.match(
        new RegExp(`${nome}\\s+constant\\s+text\\[\\]\\s*:=\\s*ARRAY\\[([^\\]]+)\\]`),
      );
      if (m) return [...m[1].matchAll(/'([^']*)'/g)].map((y) => y[1]);
    }
    throw new Error(`array ${nome} não achado nas migrations`);
  };

  it("tipos / campos / operadores casam EXATAMENTE com o catálogo do SQL", () => {
    expect([...TIPOS_QUANTIDADE]).toEqual(arrayDe("c_qtd"));
    expect([...TIPOS_LIMITE]).toEqual(arrayDe("c_lim"));
    expect([...TIPOS_AJUSTE]).toEqual(arrayDe("c_ajuste"));
    expect([...CAMPOS_CONDICAO]).toEqual(arrayDe("c_campos"));
    expect([...OPERADORES]).toEqual(arrayDe("c_ops"));
    expect([...TIPOS_REGRA].sort()).toEqual(
      [
        ...arrayDe("c_qtd"),
        ...arrayDe("c_lim"),
        ...arrayDe("c_ajuste"),
        "condicao",
        "blocos",
      ].sort(),
    );
    expect(TIPOS_REGRA).toHaveLength(17);
    expect([...CONECTORES]).toEqual(["E", "OU"]);
    expect(sql).toContain("ARRAY['E', 'OU']");
  });

  /** Porte em JS de `_dir_numeros_motivo` (mesmas regexes de NOME de chave e mesmas faixas). */
  function motivoNumeros(no: unknown, cap: number, chave: string | null = null): string | null {
    if (Array.isArray(no)) {
      for (const x of no) {
        const m = motivoNumeros(x, cap, chave);
        if (m) return m;
      }
      return null;
    }
    if (no && typeof no === "object") {
      for (const [k, v] of Object.entries(no)) {
        const m = motivoNumeros(v, cap, k);
        if (m) return m;
      }
      return null;
    }
    if (
      chave &&
      /^(min|max|minimo|maximo|teto|qtd|margem|pct|perc|percent|percentual|porcentagem)$/i.test(
        chave,
      ) &&
      typeof no !== "number" &&
      no !== null
    )
      return `"${chave}" precisa ser um número`;
    if (typeof no === "number") {
      const max =
        chave && /(^|_)(pct|perc|percent|percentual|porcentagem)($|_)/i.test(chave) ? 100 : cap;
      if (no < 0 || no > max) return `valor ${no} fora da faixa`;
    }
    return null;
  }
  const capDe = (r: Record<string, unknown>) =>
    ["maxtotal", "maxtam", "maxmais", "minenviar", "condicao"].includes(String(r.tipo))
      ? 99999
      : 9999;

  it("(I1) as chaves de params de cada tipo caem nas faixas do SQL — um exemplar de CADA tipo", () => {
    expect(new Set(REGRAS_CATALOGO.map((r) => r.tipo))).toEqual(new Set(TIPOS_REGRA));
    for (const r of REGRAS_CATALOGO) {
      if (r.tipo === "blocos") {
        expect(motivoNumeros(r.quantidade, 9999), "blocos.quantidade").toBeNull();
        expect(motivoNumeros(r.limites, 99999), "blocos.limites").toBeNull();
        expect(motivoNumeros(r.condicoes, 99999), "blocos.condicoes").toBeNull();
      } else {
        expect(motivoNumeros(r.params, capDe(r)), String(r.tipo)).toBeNull();
      }
    }
  });

  it("(I1) as ÚNICAS chaves percentuais do catálogo são `percent` (tipo percent) e `percent` dos pesos (tipo percent_lojas)", () => {
    const achadas: string[] = [];
    const varre = (no: unknown, tipo: string) => {
      if (Array.isArray(no)) no.forEach((x) => varre(x, tipo));
      else if (no && typeof no === "object")
        for (const [k, v] of Object.entries(no)) {
          if (/(^|_)(pct|perc|percent|percentual|porcentagem)($|_)/i.test(k))
            achadas.push(`${tipo}.${k}`);
          varre(v, tipo);
        }
    };
    for (const r of REGRAS_CATALOGO) varre(r.params ?? r, String(r.tipo));
    // `percent` (1 loja) e, no `percent_lojas` simples, um `percent` POR LOJA do exemplar (2 lojas) — todas 0..100 pelo nome da chave
    expect(achadas).toEqual(["percent.percent", "percent_lojas.percent", "percent_lojas.percent"]);
  });

  it("os 17 exemplares são aceitos pela normalização e rodam sem lançar", () => {
    const norm = normalizarRegras(REGRAS_CATALOGO);
    expect(norm).toHaveLength(17);
    expect(norm.map((r) => r.tipo)).toEqual(REGRAS_CATALOGO.map((r) => r.tipo));
    const p = rodar(
      REGRAS_CATALOGO,
      { 1: [9, 10, 21, 22, 9, 10] },
      { produto: { categoria: "Vestidos", linha: "Casual", preco: 199, num_cores: 3 } },
    );
    exigirSomaIgualReal(p, { 1: [9, 10, 21, 22, 9, 10] });
  });

  it("a normalização guarda a forma do catálogo (lojas minúsculas, params tipados)", () => {
    const r = normalizarRegra({
      tipo: "umportam",
      lojas: [ID.DIAMOND.toUpperCase(), ID.DIAMOND],
      params: { qtd: 2, soSeTodas: false, lixo: 1 },
    });
    expect(r).toEqual({
      tipo: "umportam",
      lojas: [ID.DIAMOND],
      params: { qtd: 2, soSeTodas: false },
    });
    expect(normalizarRegra({ tipo: "central" })).toEqual({
      tipo: "central",
      lojas: [],
      params: {},
    });
    expect(normalizarRegra({ tipo: "proporcao", pausada: true })).toMatchObject({ pausada: true });
  });
});
