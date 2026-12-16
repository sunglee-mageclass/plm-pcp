// E1 — grade única do card, T7 (TELA) × T1 (BANCO): o ALARME de paridade entre a conta em TS (`splitMaiorResto` / `destrincharGrade` / `destrincharMaiorResto` / `sobraDaProporcao`,
// aritmética EXATA em inteiros) e a do banco (`_split_maior_resto` / `_e1_destrinchar` / `_e1_destrinchar_mr` / `_e1_sobra`), em DADOS REAIS da cópia local. Os casos "de mesa" (as fixtures)
// estão em tests/unit/grade-unica.test.ts (o maior resto) e tests/unit/grade-sobra.test.ts (a conta NOVA da sobra, delta §13.1, D4).
//
// Por que existe: o `splitMaiorResto` antigo comparava frações em ponto flutuante e divergia do banco em ~1% dos casos (72 de 6.000 sorteios; ex.: 1000 em 1-4-7).
// A T7 o trocou por inteiros (BigInt) para o TS IGUALAR o banco. Vermelho aqui = uma proporção NOVA nos dados (ou um desvio de regra) que o TS não reproduz.
//
// REVISÃO FINAL (pré-deploy): `sobraAceita` (TS, o diálogo da sobra) ≡ `_e1_sobra_aceita` (SQL, a trava e o gravador) pela MESMA fixture (CASOS_SOBRA) + os casos de borda (valores texto, chave ausente/extra, T<S, mdc, peso fracionário…):
// os dois TÊM de concordar — divergência = o diálogo pede confirmação que o banco recusa (ou o contrário) em laço.
//
// LIMITE ACEITO (registrado em e1-grade-regra.test.ts): empate de fração de DÍZIMA entre numeradores de lados opostos de Σ (peso fracionário, ou inteiro alto com
// total pequeno) — o `numeric` do Postgres divide com escala finita e pode decidir o empate antes da chave. Nos dados reais (pesos inteiros pequenos) são 0 divergências.
//
// SÓ na cópia local (ehBancoLocal), em txn revertida (withTx): nada é gravado. Rodar com `--no-file-parallelism` e a cópia QUIETA.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx } from "./db";
import { aplicaE1 } from "./e1-helpers";
import { splitMaiorResto } from "@/lib/produto-acabado";
import { destrincharGrade, destrincharMaiorResto, sobraAceita, sobraDaProporcao, type Grade } from "@/lib/grade-proporcao";
import { CASOS_SOBRA } from "../fixtures/grade-sobra-casos";
import { GRADE_6 } from "../fixtures/grade-unica-casos";

const RODA = hasDb && ehBancoLocal();

/** O método ANTIGO (ponto flutuante), só para provar que o sorteio abaixo ENXERGA a divergência que a T7 corrigiu (o alarme não é vacuamente verde). */
function splitFloatAntigo(total: number, pesos: Record<string, number>): Record<string, number> {
  const chaves = Object.keys(pesos);
  if (chaves.length === 0) return {};
  const somaPositiva = chaves.reduce((s, k) => s + (pesos[k] > 0 ? pesos[k] : 0), 0);
  const ef: Record<string, number> = {};
  for (const k of chaves) ef[k] = somaPositiva > 0 ? pesos[k] : 1;
  const somaEf = chaves.reduce((s, k) => s + (ef[k] > 0 ? ef[k] : 0), 0);
  const base: Record<string, number> = {};
  const frac: Record<string, number> = {};
  let somaBase = 0;
  for (const k of chaves) {
    if (somaEf > 0 && ef[k] > 0) {
      const exato = (total * ef[k]) / somaEf;
      base[k] = Math.floor(exato);
      frac[k] = exato - base[k];
    } else {
      base[k] = 0;
      frac[k] = 0;
    }
    somaBase += base[k];
  }
  const resto = total - somaBase;
  const rq = [...chaves].sort((a, b) => (frac[b] !== frac[a] ? frac[b] - frac[a] : a < b ? -1 : a > b ? 1 : 0));
  const out: Record<string, number> = {};
  rq.forEach((k, i) => (out[k] = base[k] + (i < resto ? 1 : 0)));
  return out;
}

function prng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ordenado = (o: Record<string, number>) => JSON.stringify(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** Toda forma DISTINTA de proporção que existe de verdade: modelos + vagas do Plan. Tecido + Produto Acabado/Importado + OCs deles. */
async function formasReais(c: Client): Promise<{ plan: Record<string, number>[]; paPi: Record<string, number>[] }> {
  const q = async (sql: string) => ((await c.query(sql)).rows as { p: string }[]).map((r) => JSON.parse(r.p) as Record<string, number>);
  const plan = await q(
    `SELECT DISTINCT p::text AS p FROM (SELECT proporcoes AS p FROM modelos WHERE jsonb_typeof(proporcoes) = 'object'
       UNION ALL SELECT proporcoes FROM plan_tecido_slots WHERE jsonb_typeof(proporcoes) = 'object') x`,
  );
  const paPi = await q(
    `SELECT DISTINCT p::text AS p FROM (
        SELECT grade_proporcao AS p FROM produtos_acabados WHERE jsonb_typeof(grade_proporcao) = 'object'
        UNION ALL SELECT grade_proporcao FROM produtos_importados WHERE jsonb_typeof(grade_proporcao) = 'object'
        UNION ALL SELECT grade_proporcao FROM ocs_p_acabado WHERE jsonb_typeof(grade_proporcao) = 'object'
        UNION ALL SELECT grade_proporcao FROM ocs_importado WHERE jsonb_typeof(grade_proporcao) = 'object'
        UNION ALL SELECT grade_proporcao FROM ocs_p_acabado_itens WHERE jsonb_typeof(grade_proporcao) = 'object'
        UNION ALL SELECT grade_proporcao FROM ocs_importado_itens WHERE jsonb_typeof(grade_proporcao) = 'object') x`,
  );
  return { plan, paPi };
}

const pesosDe = (prop: Record<string, number>): Record<string, number> => Object.fromEntries(Object.keys(prop).map((k) => [k, Number(prop[k]) || 0]));

describe.skipIf(!RODA)("E1 T7 — o TS iguala o banco: splitMaiorResto ≡ _split_maior_resto, destrincharGrade ≡ _e1_destrinchar (conta nova), destrincharMaiorResto ≡ _e1_destrinchar_mr, sobraDaProporcao ≡ _e1_sobra (dados reais, txn revertida)", () => {
  it("ALARME dados REAIS: toda forma de proporção distinta (Plan. Tecido/modelos + PA/PI) × totais 1..400 = 0 divergências entre o TS e o banco", async () => {
    await withTx(async (c) => {
      const { plan, paPi } = await formasReais(c);
      const formas = [...plan, ...paPi].map(pesosDe).filter((p) => Object.keys(p).length > 0);
      expect(plan.length, "formas de proporção de modelos/vagas").toBeGreaterThanOrEqual(5);
      let comparados = 0;
      const divergencias: string[] = [];
      for (const pesos of formas) {
        const sql = (await c.query("SELECT t AS total, public._split_maior_resto(t, $1::jsonb) AS r FROM generate_series(1, 400) t ORDER BY t", [JSON.stringify(pesos)])).rows as {
          total: number;
          r: Record<string, number>;
        }[];
        for (const row of sql) {
          comparados++;
          const ts = splitMaiorResto(row.total, pesos);
          if (ordenado(ts) !== ordenado(row.r)) divergencias.push(JSON.stringify({ total: row.total, pesos, ts, sql: row.r }));
        }
      }
      expect(divergencias.slice(0, 3), `${divergencias.length} divergência(s) em ${comparados}`).toEqual([]);
      expect(comparados).toBeGreaterThanOrEqual(formas.length * 400);
    });
  }, 120_000);

  it("ALARME dados REAIS: destrincharGrade ≡ _e1_destrinchar (a conta NOVA da sobra), destrincharMaiorResto ≡ _e1_destrinchar_mr e sobraDaProporcao ≡ _e1_sobra — cada forma real × cada grade de loja real × Tamanho em (nulo/letra/número) × totais 1..400", async () => {
    await withTx(async (c) => {
      // a conta nova (`_e1_destrinchar`), o maior resto (`_e1_destrinchar_mr`) e `_e1_sobra` nascem na 175000 (delta da sobra): sem ela o `_e1_destrinchar` do banco ainda é o maior resto.
      await aplicaE1(c, "175000");
      const { plan, paPi } = await formasReais(c);
      const formas: (Record<string, number> | null)[] = [null, ...[...plan, ...paPi].map(pesosDe)];
      const grades = (await c.query("SELECT DISTINCT public._e1_tamanhos_loja(tenant_id) AS g FROM tenant_config")).rows.map((r) => r.g as string[]);
      expect(grades.length).toBeGreaterThanOrEqual(2);
      let comparados = 0;
      let comSobra = 0;
      const divergencias: string[] = [];
      for (const prop of formas) {
        for (const tam of grades) {
          for (const tipo of [null, "letra", "numero"] as const) {
            const sql = (
              await c.query(
                `SELECT t AS total, public._e1_destrinchar(t, $1::jsonb, $2::text[], $3::text) AS nova, public._e1_destrinchar_mr(t, $1::jsonb, $2::text[], $3::text) AS mr,
                        public._e1_sobra(t, $1::jsonb, $2::text[], $3::text) AS sobra
                   FROM generate_series(1, 400) t ORDER BY t`,
                [prop === null ? null : JSON.stringify(prop), tam, tipo],
              )
            ).rows as { total: number; nova: Record<string, number>; mr: Record<string, number>; sobra: number }[];
            for (const row of sql) {
              comparados++;
              if (row.sobra > 0) comSobra++;
              const nova = destrincharGrade(row.total, prop, tam, tipo);
              const mr = destrincharMaiorResto(row.total, prop, tam, tipo);
              const sobra = sobraDaProporcao(row.total, prop, tam, tipo);
              if (ordenado(nova) !== ordenado(row.nova) || ordenado(mr) !== ordenado(row.mr) || sobra !== row.sobra) {
                divergencias.push(JSON.stringify({ total: row.total, prop, tam, tipo, nova, sqlNova: row.nova, mr, sqlMr: row.mr, sobra, sqlSobra: row.sobra }));
              }
            }
          }
        }
      }
      expect(divergencias.slice(0, 3), `${divergencias.length} divergência(s) em ${comparados}`).toEqual([]);
      expect(comparados).toBeGreaterThanOrEqual(formas.length * grades.length * 3 * 400);
      expect(comSobra, "os dados reais têm proporção inteira com sobra (senão o alarme da conta nova não prova nada)").toBeGreaterThan(0);
    });
  }, 600_000);

  it("sorteio (semente fixa, pesos inteiros 0-7, totais 1-2000): TS = banco em TODOS; o método antigo (ponto flutuante) divergia nos MESMOS sorteios", async () => {
    await withTx(async (c) => {
      const r = prng(20261215);
      const nomes = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG", "36", "PP", "G", "GG"];
      let n = 0;
      let divTs = 0;
      let divAntigo = 0;
      const exemplos: string[] = [];
      for (let i = 0; i < 3000; i++) {
        const k = 3 + Math.floor(r() * 5);
        const pesos: Record<string, number> = {};
        for (const nome of [...nomes].sort(() => r() - 0.5).slice(0, k)) pesos[nome] = Math.floor(r() * 8);
        const total = 1 + Math.floor(r() * 2000);
        const sql = (await c.query("SELECT public._split_maior_resto($1::integer, $2::jsonb) AS r", [total, JSON.stringify(pesos)])).rows[0].r as Record<string, number>;
        n++;
        if (ordenado(splitMaiorResto(total, pesos)) !== ordenado(sql)) {
          divTs++;
          if (exemplos.length < 3) exemplos.push(JSON.stringify({ total, pesos }));
        }
        if (ordenado(splitFloatAntigo(total, pesos)) !== ordenado(sql)) divAntigo++;
      }
      expect(exemplos, `${divTs} divergência(s) do TS em ${n}`).toEqual([]);
      expect(divTs).toBe(0);
      expect(divAntigo, "o ponto flutuante antigo tem de divergir em algum sorteio (senão o alarme não prova nada)").toBeGreaterThan(0);
    });
  }, 120_000);

  // ───────────────────────────────────────────── sobraAceita (TS) ≡ _e1_sobra_aceita (SQL) ─────────────────────────────────────────────
  type CasoAceita = { nome: string; grades: unknown; total: number; prop: Grade | null; tams: string[]; tipo: "letra" | "numero" | null };
  const P1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
  const G72 = { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 };
  const base = { prop: P1233 as Grade | null, tams: GRADE_6, tipo: "letra" as "letra" | "numero" | null };
  const BORDA: CasoAceita[] = [
    { nome: "a sobra de verdade: 74 em 1-2-3-3 com 8/16/24/24", grades: G72, total: 74, ...base },
    { nome: "total menor que S (5 < 9) com tudo 0: aceita", grades: { "34|PPP": 0, "36|PP": 0, "38|P": 0, "40|M": 0, "42|G": 0, "44|GG": 0 }, total: 5, ...base },
    { nome: "total menor que S com grade VAZIA {}: tamanho ausente = 0, aceita", grades: {}, total: 5, ...base },
    { nome: "tamanho AUSENTE conta 0 (42|G e 44|GG fora do objeto)", grades: { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24 }, total: 74, ...base },
    { nome: "valores TEXTO e decimais (\"8\", 16.2, \"24\", null): leitura de célula = a do foraDaProporcao", grades: { "34|PPP": "8", "36|PP": 16.2, "38|P": "24", "40|M": 24, "42|G": null }, total: 74, ...base },
    { nome: "texto com espaços/ponto (\" 8 \", \"16.4\"): aparado e arredondado", grades: { "34|PPP": " 8 ", "36|PP": "16.4", "38|P": 24, "40|M": 24 }, total: 74, ...base },
    { nome: "texto NÃO numérico conta 0 (\"24x\") → deixa de ser a conta", grades: { "34|PPP": 8, "36|PP": 16, "38|P": "24x", "40|M": 24 }, total: 74, ...base },
    { nome: "valor negativo conta 0", grades: { "34|PPP": -8, "36|PP": 16, "38|P": 24, "40|M": 24 }, total: 74, ...base },
    { nome: "booleano/objeto na célula conta 0", grades: { "34|PPP": true, "36|PP": 16, "38|P": 24, "40|M": 24 }, total: 74, ...base },
    { nome: "chave EXTRA fora da loja com valor > 0 → não é a conta", grades: { ...G72, "99|XX": 3 }, total: 74, ...base },
    { nome: "chave EXTRA fora da loja com 0 → segue a conta", grades: { ...G72, "99|XX": 0 }, total: 74, ...base },
    { nome: "Σ = total (74 = 8/16/25/25): é o 'não se encaixa', não a sobra", grades: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 }, total: 74, ...base },
    { nome: "sem sobra (72 = 8×9)", grades: G72, total: 72, ...base },
    { nome: "falta = S (81 em 1-2-3-3 com a conta de 72): a sobra não pode ser ≥ S", grades: G72, total: 81, ...base },
    { nome: "falta = S - 1 (80)", grades: G72, total: 80, ...base },
    { nome: "mdc: 74 em 2-4-6-6 (w' 1-2-3-3) com 8/16/24/24", grades: G72, total: 74, ...base, prop: { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6, "42|G": 0, "44|GG": 0 } },
    { nome: "mdc: 81 em 2-4-6-6 com 9/18/27/27 (sobra 0)", grades: { "34|PPP": 9, "36|PP": 18, "38|P": 27, "40|M": 27, "42|G": 0, "44|GG": 0 }, total: 81, ...base, prop: { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6, "42|G": 0, "44|GG": 0 } },
    { nome: "peso FRACIONÁRIO: sem w' = false", grades: { "34|PPP": 1, "36|PP": 2, "38|P": 3 }, total: 10, ...base, prop: { "34|PPP": 0.5, "36|PP": 1, "38|P": 1.5 } },
    { nome: "sem proporção (null)", grades: G72, total: 74, ...base, prop: null },
    { nome: "proporção {} / só zeros", grades: G72, total: 74, ...base, prop: {} },
    { nome: "total 0 e negativo", grades: G72, total: 0, ...base },
    { nome: "total negativo", grades: G72, total: -3, ...base },
    { nome: "grades null", grades: null, total: 74, ...base },
    { nome: "grades que não é objeto (array)", grades: [8, 16, 24, 24], total: 74, ...base },
    { nome: "grades que não é objeto (texto)", grades: "8/16/24/24", total: 74, ...base },
    { nome: "grade da loja vazia", grades: G72, total: 74, ...base, tams: [] },
    { nome: "Tamanho em NÚMERO (sem proporção de número: peso só nos tamanhos da letra): tipo muda a conta", grades: G72, total: 74, ...base, tipo: "numero" },
    { nome: "Tamanho em nulo (legado = letra)", grades: G72, total: 74, ...base, tipo: null },
  ];
  // a MESMA fixture da conta nova (CASOS_SOBRA) em 4 variantes de gravado: a conta exata, +1 numa célula positiva, -1 nela, e vazio
  const DA_FIXTURE: CasoAceita[] = CASOS_SOBRA.flatMap((k) => {
    const pos = Object.keys(k.esperado).find((t) => Number(k.esperado[t]) > 0);
    const mexe = (d: number): Grade => (pos ? { ...k.esperado, [pos]: Number(k.esperado[pos]) + d } : { ...k.esperado });
    const mk = (suf: string, grades: unknown): CasoAceita => ({ nome: `${k.nome} [${suf}]`, grades, total: k.total, prop: k.proporcoes, tams: k.tamanhos, tipo: k.tipo });
    return [mk("conta exata", k.esperado), mk("+1", mexe(1)), mk("-1", mexe(-1)), mk("vazio", {})];
  });

  it("anti-drift: sobraAceita (TS) ≡ _e1_sobra_aceita (SQL) — a fixture CASOS_SOBRA (4 variantes de gravado cada) + os casos de borda (texto, ausente/extra, T<S, mdc, fracionário, tipo…)", async () => {
    await withTx(async (c) => {
      await aplicaE1(c, "175000"); // `_e1_sobra_aceita` nasce na 175000
      const todos = [...BORDA, ...DA_FIXTURE];
      const divergencias: string[] = [];
      let aceitos = 0;
      for (const k of todos) {
        const sql = (
          await c.query("SELECT public._e1_sobra_aceita($1::jsonb, $2::integer, $3::jsonb, $4::text[], $5::text) AS r", [
            k.grades === undefined ? null : JSON.stringify(k.grades), k.total, k.prop === null ? null : JSON.stringify(k.prop), k.tams, k.tipo,
          ])
        ).rows[0].r as boolean;
        const ts = sobraAceita(k.grades as Grade | null, k.total, k.prop, k.tams, k.tipo);
        if (ts) aceitos++;
        if (ts !== sql) divergencias.push(`${k.nome}: ts=${ts} sql=${sql}`);
      }
      expect(divergencias, `${divergencias.length} divergência(s) em ${todos.length}`).toEqual([]);
      expect(todos.length).toBeGreaterThanOrEqual(BORDA.length + CASOS_SOBRA.length * 4);
      expect(aceitos, "há casos que a trava ACEITA (senão o alarme só vê 'false')").toBeGreaterThanOrEqual(8);
      expect(todos.length - aceitos, "e casos que ela RECUSA").toBeGreaterThanOrEqual(8);
    });
  }, 120_000);
});
