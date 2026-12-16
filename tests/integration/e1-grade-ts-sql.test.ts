// E1 — grade única do card, T7 (TELA) × T1 (BANCO): o ALARME de paridade entre a conta em TS (`splitMaiorResto` / `destrincharGrade`, aritmética EXATA em inteiros)
// e a do banco (`_split_maior_resto` / `_e1_destrinchar`), em DADOS REAIS da cópia local. Os casos "de mesa" (a fixture) estão em tests/unit/grade-unica.test.ts.
//
// Por que existe: o `splitMaiorResto` antigo comparava frações em ponto flutuante e divergia do banco em ~1% dos casos (72 de 6.000 sorteios; ex.: 1000 em 1-4-7).
// A T7 o trocou por inteiros (BigInt) para o TS IGUALAR o banco. Vermelho aqui = uma proporção NOVA nos dados (ou um desvio de regra) que o TS não reproduz.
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
import { destrincharGrade } from "@/lib/grade-proporcao";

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

describe.skipIf(!RODA)("E1 T7 — o TS iguala o banco: splitMaiorResto ≡ _split_maior_resto, destrincharGrade ≡ _e1_destrinchar (dados reais, txn revertida)", () => {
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

  it("ALARME dados REAIS: destrincharGrade (TS) ≡ _e1_destrinchar (banco) — cada forma real × cada grade de loja real × Tamanho em (nulo/letra/número) × totais 1..400", async () => {
    await withTx(async (c) => {
      await aplicaE1(c, "130000");
      const { plan, paPi } = await formasReais(c);
      const formas: (Record<string, number> | null)[] = [null, ...[...plan, ...paPi].map(pesosDe)];
      const grades = (await c.query("SELECT DISTINCT public._e1_tamanhos_loja(tenant_id) AS g FROM tenant_config")).rows.map((r) => r.g as string[]);
      expect(grades.length).toBeGreaterThanOrEqual(2);
      let comparados = 0;
      const divergencias: string[] = [];
      for (const prop of formas) {
        for (const tam of grades) {
          for (const tipo of [null, "letra", "numero"] as const) {
            const sql = (
              await c.query("SELECT t AS total, public._e1_destrinchar(t, $1::jsonb, $2::text[], $3::text) AS r FROM generate_series(1, 400) t ORDER BY t", [
                prop === null ? null : JSON.stringify(prop),
                tam,
                tipo,
              ])
            ).rows as { total: number; r: Record<string, number> }[];
            for (const row of sql) {
              comparados++;
              const ts = destrincharGrade(row.total, prop, tam, tipo);
              if (ordenado(ts) !== ordenado(row.r)) divergencias.push(JSON.stringify({ total: row.total, prop, tam, tipo, ts, sql: row.r }));
            }
          }
        }
      }
      expect(divergencias.slice(0, 3), `${divergencias.length} divergência(s) em ${comparados}`).toEqual([]);
      expect(comparados).toBeGreaterThanOrEqual(formas.length * grades.length * 3 * 400);
    });
  }, 300_000);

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
});
