// E1 — grade única do card, T1 (BANCO): migration 20261231130000_e1_grade_regra (+ inverso em supabase/rollback/) = 6 funções NOVAS, só catálogo:
//   _e1_tamanhos_loja(uuid) STABLE · _e1_peso_tamanho(jsonb,text) · _e1_pesos(jsonb,text[],text) · _e1_destrinchar(integer,jsonb,text[],text)
//   · _e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text) · _e1_atende_auto(jsonb,jsonb) — as 5 últimas IMMUTABLE; todas INVOKER, search_path=public,
//   EXECUTE só service_role. É a CONTA ÚNICA da grade (método do maior resto sobre `_split_maior_resto`, que NÃO muda), a regra do "fora da proporção" e o
//   espelho SQL do `atendimentoDoBloco` (forro automático). Nenhuma função existente muda; ninguém chama ainda (T2 em diante).
// Desenho: docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md (5.1) · plano: docs/superpowers/plans/2026-12-15-e1-grade-unica.md (T1, R1).
// A MESMA fixture (tests/fixtures/grade-unica-casos.ts) roda no TS na T7/T9: mexeu na regra, mexe nos dois lados e nela.
//
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx). A ida é aplicada DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT,
// NUNCA \i) quando o arquivo existe e a cópia ainda não a tem (idempotente).
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, dbUrl, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { E1_MIGS, aplicaE1, voltaE1SePreciso, e1Viva, md5E1Sucessor } from "./e1-helpers";
import { E1_MD5 } from "./e1-dados";
import { CASOS_GRADE_UNICA, CASOS_FORA_DA_PROPORCAO, CASOS_ATENDE, GRADE_6, GRADE_ARK } from "../fixtures/grade-unica-casos";
import { proporcaoDoTamanho, tamanhosDoTipo, tipoDoProduto } from "@/lib/distribuicao-produto";

const RODA = hasDb && ehBancoLocal();
const M130 = E1_MIGS[0];
const MIG = M130.mig;
const DOWN = M130.down;

/** As 6 funções da migration, na ordem de criação (o `_down` as derruba ao contrário). */
const SIGS = [
  "public._e1_tamanhos_loja(uuid)",
  "public._e1_peso_tamanho(jsonb,text)",
  "public._e1_pesos(jsonb,text[],text)",
  "public._e1_destrinchar(integer,jsonb,text[],text)",
  "public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)",
  "public._e1_atende_auto(jsonb,jsonb)",
];
/** volatilidade esperada: a 1ª lê tenant_config (STABLE); as outras 5 são puras (IMMUTABLE). */
const VOLATIL: Record<string, string> = Object.fromEntries(SIGS.map((s, i) => [s, i === 0 ? "s" : "i"]));
const RET: Record<string, string> = {
  [SIGS[0]]: "text[]",
  [SIGS[1]]: "numeric",
  [SIGS[2]]: "jsonb",
  [SIGS[3]]: "jsonb",
  [SIGS[4]]: "boolean",
  [SIGS[5]]: "jsonb",
};
const ACL_ESPERADA = ["postgres=X/postgres", "service_role=X/postgres"];

// dependências que a migration NÃO pode alterar (md5 COMPLETO)
const MD5_SPLIT = "29e39014e3c099a2235452c9b8051524";
const MD5_LADOS = "5954698fe3c871589a3bbef15b638838";
const SIG_SPLIT = "public._split_maior_resto(integer,jsonb)";
const SIG_LADOS = "public._sku_tamanho_lados(text)";

const PADRAO = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];

/** As 6 funções vivas NESTA txn (a ida roda dentro da txn se a cópia ainda não a tem). */
const viva = (c: Client) => aplicaE1(c, "130000");
/**
 * DELTA DA SOBRA (16/dez, 20261231175000): a `_e1_destrinchar` de HOJE é a CONTA NOVA (74 em 1-2-3-3 = 8/16/24/24, sobram 2); o MAIOR RESTO de 15/dez (o corpo que esta migration
 * criou) mora em `_e1_destrinchar_mr`. Os testes da "conta única" abaixo (fixture, paridade, limites, dados reais, collation) são do MAIOR RESTO e rodam sobre o `_mr`, com a 175000
 * viva NESTA txn (a conta nova tem o teste próprio: e1-sobra-regra.test.ts). `_e1_fora_da_proporcao` (texto igual) passa a ler a conta nova: ver `ESPERADO_COM_A_SOBRA`.
 */
const viva175 = (c: Client) => aplicaE1(c, "175000");

const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));

const md5Fn = async (c: Client, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;

/** O MAIOR RESTO (a conta de 15/dez) = `_e1_destrinchar_mr` (a `_e1_destrinchar` é a conta nova desde a 175000). */
async function destrinchar(c: Client, total: number | null, prop: unknown, tam: string[] | null, tipo: string | null): Promise<Record<string, number>> {
  return (
    await um<{ r: Record<string, number> }>(c, "SELECT public._e1_destrinchar_mr($1::integer, $2::jsonb, $3::text[], $4::text) AS r", [total, J(prop), tam, tipo])
  ).r;
}
async function foraDaProporcao(c: Client, grades: unknown, total: number | null, prop: unknown, tam: string[] | null, tipo: string | null): Promise<boolean | null> {
  return (
    await um<{ r: boolean | null }>(c, "SELECT public._e1_fora_da_proporcao($1::jsonb, $2::integer, $3::jsonb, $4::text[], $5::text) AS r", [J(grades), total, J(prop), tam, tipo])
  ).r;
}
async function atende(c: Client, t1: unknown, bloco: unknown): Promise<Record<string, string[]>> {
  return (await um<{ r: Record<string, string[]> }>(c, "SELECT public._e1_atende_auto($1::jsonb, $2::jsonb) AS r", [J(t1), J(bloco)])).r;
}
async function peso(c: Client, prop: unknown, t: string | null): Promise<number> {
  return Number((await um<{ r: string }>(c, "SELECT public._e1_peso_tamanho($1::jsonb, $2::text) AS r", [J(prop), t])).r);
}
async function pesos(c: Client, prop: unknown, tam: string[] | null, tipo: string | null): Promise<Record<string, number>> {
  return (await um<{ r: Record<string, number> }>(c, "SELECT public._e1_pesos($1::jsonb, $2::text[], $3::text) AS r", [J(prop), tam, tipo])).r;
}

async function qtdPresentes(c: Client): Promise<number> {
  return (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM unnest($1::text[]) s WHERE to_regprocedure(s) IS NOT NULL", [SIGS])).n;
}
const qtdFuncoesPublic = async (c: Client): Promise<number> =>
  (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace")).n;

// ---------------------------------------------------------------------------------------------------------------------------------
// REFERÊNCIAS TS para a paridade (determinísticas: PRNG com semente — falha reproduz).
function prng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const GRADES_LOJA = [GRADE_6, ["36|PP", "38|P", "40|M", "42|G", "44|GG"], GRADE_ARK, ["PP", "P", "M", "G", "GG"], ["34", "36", "38", "40"], ["UN"]];
const TIPOS: (string | null)[] = [null, "letra", "numero", "x"];

/** Pesos pelas funções TS que a E1 espelha (proporcaoDoTamanho + tamanhosDoTipo/tipoDoProduto), regra R1 do plano. */
function pesosTs(prop: Record<string, number> | null, tamanhos: string[], tipo: string | null): Record<string, number> {
  const pesos: Record<string, number> = {};
  for (const t of tamanhos) pesos[t] = proporcaoDoTamanho(prop, t);
  if (Object.values(pesos).reduce((x, y) => x + y, 0) <= 0) {
    const lado = new Set(tamanhosDoTipo(tamanhos, tipoDoProduto(tipo)));
    for (const t of tamanhos) pesos[t] = lado.has(t) ? 1 : 0;
  }
  return pesos;
}

/** Maior resto EXATO (pesos inteiros): fração = (total × peso) mod Σ sobre Σ, comparada por multiplicação cruzada (sem ponto flutuante); desempate = chave asc por code unit. */
function maiorRestoExato(total: number, pesos: Record<string, number>): Record<string, number> {
  const ks = Object.keys(pesos);
  const soma = ks.reduce((x, k) => x + pesos[k], 0);
  if (!(total > 0) || ks.length === 0) return {};
  const base: Record<string, number> = {};
  const resto_: Record<string, number> = {};
  let usado = 0;
  for (const k of ks) {
    const n = total * pesos[k];
    base[k] = Math.floor(n / soma);
    resto_[k] = n % soma;
    usado += base[k];
  }
  const sobra = total - usado;
  const ordem = [...ks].sort((x, y) => resto_[y] - resto_[x] || (x < y ? -1 : x > y ? 1 : 0));
  const out: Record<string, number> = {};
  ordem.forEach((k, i) => (out[k] = base[k] + (i < sobra ? 1 : 0)));
  return out;
}

/** proporções aleatórias nos formatos que existem de verdade: chave cheia, legada só-letra, legada só-número, parcial, zerada, fora da grade. */
function proporcaoAleatoria(r: () => number, tamanhos: string[], inteiros: boolean): Record<string, number> | null {
  const modo = Math.floor(r() * 7);
  if (modo === 0) return null;
  const peso = () => (inteiros ? Math.floor(r() * 8) : [0, 1, 2, 3, 0.5, 2.5, 7][Math.floor(r() * 7)]);
  const lados = (t: string) => ({ n: t.includes("|") ? t.split("|")[0] : /^[0-9]+$/.test(t) ? t : "", l: t.includes("|") ? t.split("|")[1] : /^[0-9]+$/.test(t) ? "" : t });
  const out: Record<string, number> = {};
  for (const t of tamanhos) {
    if (r() < 0.2) continue; // tamanho sem proporção
    const k = modo === 1 || modo === 4 ? t : modo === 2 ? lados(t).l : modo === 3 ? lados(t).n : r() < 0.5 ? t : lados(t).l;
    if (k) out[k] = peso();
  }
  if (modo === 5) for (const k of Object.keys(out)) out[k] = 0; // tudo zero
  if (modo === 6) return { "99|XX": 5 }; // só chave fora da grade
  return out;
}

describe.skipIf(!RODA)("E1 T1 — conta única da grade, fora da proporção, forro automático (20261231130000)", () => {
  // -------------------------------------------------------------------------------------------------------------------------------
  // _e1_destrinchar_mr (o maior resto de 15/dez) = a fixture (a mesma que o TS roda na T7)
  it.each(CASOS_GRADE_UNICA)("_e1_destrinchar_mr: $nome", async (caso) => {
    await withTx(async (c) => {
      await viva175(c);
      const r = await destrinchar(c, caso.total, caso.proporcoes, caso.tamanhos, caso.tipo);
      expect(r).toEqual(caso.esperado);
      // invariantes: a soma fecha com o total e o resultado traz TODOS os tamanhos da loja (os de peso 0 com 0)
      if (caso.total > 0 && caso.tamanhos.length > 0) {
        expect(Object.values(r).reduce((a, b) => a + b, 0)).toBe(caso.total);
        expect(Object.keys(r).sort()).toEqual([...new Set(caso.tamanhos)].sort());
      }
    });
  });

  it("_e1_destrinchar_mr: argumentos nulos não quebram (total nulo = {}, grade nula = {}, proporção nula = regra do Tamanho em)", async () => {
    await withTx(async (c) => {
      await viva175(c);
      expect(await destrinchar(c, null, null, GRADE_6, "letra")).toEqual({});
      expect(await destrinchar(c, 10, null, null, "letra")).toEqual({});
      expect(await destrinchar(c, 10, null, [], null)).toEqual({});
      expect(await destrinchar(c, 7, null, GRADE_ARK, null)).toEqual({ "36": 0, "38": 0, "40": 0, "42": 0, "44": 0, PP: 1, P: 1, M: 1, G: 2, GG: 2 });
    });
  });

  // -------------------------------------------------------------------------------------------------------------------------------
  // _e1_peso_tamanho (espelho de proporcaoDoTamanho) e _e1_pesos (R1)
  it("_e1_peso_tamanho: chave cheia → só-letra → só-número; a chave cheia com 0 NÃO cai na legada; valor torto = 0", async () => {
    await withTx(async (c) => {
      await viva(c);
      expect(await peso(c, { "34|PPP": 3 }, "34|PPP")).toBe(3);
      expect(await peso(c, { PPP: 2 }, "34|PPP")).toBe(2); // legada só-letra
      expect(await peso(c, { "34": 4 }, "34|PPP")).toBe(4); // legada só-número
      expect(await peso(c, { PPP: 2, "34": 4 }, "34|PPP")).toBe(2); // letra antes do número
      expect(await peso(c, { "34|PPP": 0, PPP: 9, "34": 9 }, "34|PPP")).toBe(0); // a chave existe: não cai
      expect(await peso(c, { "34|PPP": null, PPP: 9 }, "34|PPP")).toBe(0); // JSON null = 0 e NÃO cai na legada (Number(null)=0)
      expect(await peso(c, { PPP: 0, "34": 9 }, "34|PPP")).toBe(0); // letra existe com 0: não cai no número
      expect(await peso(c, { "34|PPP": -1 }, "34|PPP")).toBe(0); // negativo = 0
      expect(await peso(c, { "34|PPP": "3" }, "34|PPP")).toBe(3); // texto numérico (Number("3"))
      expect(await peso(c, { "34|PPP": " 2,5 " }, "34|PPP")).toBe(0); // vírgula não é número JS: Number("2,5") = NaN → 0
      expect(await peso(c, { "34|PPP": "abc" }, "34|PPP")).toBe(0);
      expect(await peso(c, { "34|PPP": 2.5 }, "34|PPP")).toBe(2.5);
      expect(await peso(c, { "34|PPP": { a: 1 } }, "34|PPP")).toBe(0);
      expect(await peso(c, { PP: 2 }, "PP")).toBe(2); // item solto
      expect(await peso(c, { "36": 4 }, "36")).toBe(4);
      expect(await peso(c, { "36|PP": 4 }, "36")).toBe(0); // a chave cheia de OUTRO tamanho não vale
      expect(await peso(c, { "PPP|34": 1 }, "PPP|34")).toBe(1); // par invertido: chave cheia igual
      expect(await peso(c, { "34|PPP": 3 }, "PPP|34")).toBe(0); // …mas é outra chave
      expect(await peso(c, [1, 2], "34|PPP")).toBe(0); // proporção que não é objeto
      expect(await peso(c, null, "34|PPP")).toBe(0);
      expect(await peso(c, { "34|PPP": 3 }, null)).toBe(0);
      expect(await peso(c, { "34|PPP": 3 }, "")).toBe(0);
    });
  });

  it("_e1_pesos: Σ > 0 → o peso de TODO tamanho da loja (0 incluso); Σ = 0 → 1 só no lado do Tamanho em; Σ conta só os tamanhos da loja", async () => {
    await withTx(async (c) => {
      await viva(c);
      // Σ > 0: peso de cada tamanho (os de proporção ausente = 0); o tipo não interfere
      expect(await pesos(c, { "34|PPP": 1, "36|PP": 2, "38|P": 3 }, GRADE_6, "numero")).toEqual({ "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 0, "42|G": 0, "44|GG": 0 });
      // Σ = 0 por proporção ausente/zerada: peso 1 no lado do tipo, 0 nos demais (Ark: letra e número diferem)
      const so = (ks: string[]) => Object.fromEntries(GRADE_ARK.map((k) => [k, ks.includes(k) ? 1 : 0]));
      expect(await pesos(c, null, GRADE_ARK, "letra")).toEqual(so(["PP", "P", "M", "G", "GG"]));
      expect(await pesos(c, {}, GRADE_ARK, "numero")).toEqual(so(["36", "38", "40", "42", "44"]));
      expect(await pesos(c, { PP: 0 }, GRADE_ARK, null)).toEqual(so(["PP", "P", "M", "G", "GG"])); // tipo nulo = letra
      expect(await pesos(c, { PP: 0 }, GRADE_ARK, "qualquer")).toEqual(so(["PP", "P", "M", "G", "GG"])); // só 'numero' vale como número
      // Σ sobre os tamanhos da loja: proporção em chave fora da grade NÃO conta (senão o split igualitário degenerado repartiria entre TODOS)
      expect(await pesos(c, { "99|XX": 5 }, GRADE_ARK, "numero")).toEqual(so(["36", "38", "40", "42", "44"]));
      // grade sem nenhum item do lado pedido: devolve TODOS (nunca esconde a grade inteira)
      expect(await pesos(c, null, ["PP", "P", "M"], "numero")).toEqual({ PP: 1, P: 1, M: 1 });
      expect(await pesos(c, null, ["34", "36"], "letra")).toEqual({ "34": 1, "36": 1 });
      // sem tamanhos
      expect(await pesos(c, { "34|PPP": 1 }, [], "letra")).toEqual({});
      expect(await pesos(c, { "34|PPP": 1 }, null, "letra")).toEqual({});
    });
  });

  // -------------------------------------------------------------------------------------------------------------------------------
  // _e1_tamanhos_loja
  it("_e1_tamanhos_loja: a grade da loja na ordem gravada; nulo/vazio/não-array/loja sem linha = o padrão (useFichaDados.ts:33,345-348)", async () => {
    await withTx(async (c) => {
      await viva(c);
      const lojas = (await c.query("SELECT tenant_id, tamanhos_grade AS g FROM tenant_config WHERE jsonb_typeof(tamanhos_grade) = 'array' AND jsonb_array_length(tamanhos_grade) > 0")).rows as {
        tenant_id: string;
        g: unknown[];
      }[];
      expect(lojas.length).toBeGreaterThanOrEqual(2);
      for (const l of lojas) {
        const r = (await um<{ r: string[] }>(c, "SELECT public._e1_tamanhos_loja($1::uuid) AS r", [l.tenant_id])).r;
        expect(r).toEqual(l.g.map((x) => (typeof x === "string" ? x : String(x)))); // mesma ORDEM do jsonb
      }
      const t = (await um<{ r: string[] }>(c, "SELECT public._e1_tamanhos_loja($1::uuid) AS r", [TENANT_TESTE])).r;
      expect(t).toEqual(PADRAO);
      const set = async (g: string) => {
        await c.query(`UPDATE tenant_config SET tamanhos_grade = ${g} WHERE tenant_id = $1`, [TENANT_TESTE]);
        return (await um<{ r: string[] }>(c, "SELECT public._e1_tamanhos_loja($1::uuid) AS r", [TENANT_TESTE])).r;
      };
      expect(await set(`'["36","38","PP","P"]'::jsonb`)).toEqual(["36", "38", "PP", "P"]); // ordem gravada, sem reordenar
      expect(await set("NULL")).toEqual(PADRAO);
      expect(await set(`'[]'::jsonb`)).toEqual(PADRAO);
      expect(await set(`'{"a":1}'::jsonb`)).toEqual(PADRAO); // não-array
      expect(await set(`'"34|PPP"'::jsonb`)).toEqual(PADRAO);
      // elementos objeto: nome, senão label, senão o texto do elemento (mesmo `x?.nome ?? x?.label ?? String(x)` do front)
      expect(await set(`'[{"nome":"34|PPP"},{"label":"36|PP"},{"nome":null,"label":"38|P"},40]'::jsonb`)).toEqual(["34|PPP", "36|PP", "38|P", "40"]);
      const sem = (await um<{ r: string[] }>(c, "SELECT public._e1_tamanhos_loja($1::uuid) AS r", ["00000000-0000-4000-8000-0000000000ee"])).r;
      expect(sem).toEqual(PADRAO); // loja sem linha em tenant_config
      expect((await um<{ r: string[] }>(c, "SELECT public._e1_tamanhos_loja(NULL::uuid) AS r")).r).toEqual(PADRAO);
    });
  });

  // -------------------------------------------------------------------------------------------------------------------------------
  // _e1_fora_da_proporcao
  // DELTA DA SOBRA: o `_e1_fora_da_proporcao` (texto igual) lê a `_e1_destrinchar` = a conta NOVA. A fixture (compartilhada com o TS, que só muda na D4) segue a conta de 15/dez;
  // os casos cuja resposta MUDA com a sobra (o gravado era o maior resto, que agora é "fora") ficam aqui, pelo nome, com o valor novo — mudança de propósito (§13.5).
  const ESPERADO_COM_A_SOBRA: Record<string, boolean> = {
    "10/20/31/30 em 1-2-3-3 (a conta certa de 91): dentro": true, // 91 = 10×9 + 1: a conta nova é 10/20/30/30 (sobra 1); o maior resto 10/20/31/30 passa a ser "fora"
    "MARIENE corrigida (8/16/25/25/0/0 de 74): dentro": true, // a conta nova de 74 é 8/16/24/24 (sobram 2)
    "tamanho de peso 0 AUSENTE no gravado = 0: dentro": true, // idem (8/16/25/25 com 42|G e 44|GG ausentes)
  };
  it.each(CASOS_FORA_DA_PROPORCAO)("_e1_fora_da_proporcao: $nome", async (caso) => {
    await withTx(async (c) => {
      await viva175(c);
      expect(await foraDaProporcao(c, caso.grades, caso.total, caso.proporcoes, caso.tamanhos, caso.tipo)).toBe(ESPERADO_COM_A_SOBRA[caso.nome] ?? caso.esperado);
    });
  });

  it("fora da proporção: 10/20/30/31 em 1-2-3-3 → true; MARIENE 8/16/25/25 em 74 → AGORA true (a conta nova é 8/16/24/24; muda de propósito, §13.5); total 0 → false + defensivos", async () => {
    await withTx(async (c) => {
      await viva175(c);
      const P = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
      expect(await foraDaProporcao(c, { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 }, 91, P, GRADE_6, "letra")).toBe(true);
      expect(await foraDaProporcao(c, { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 }, 74, P, GRADE_6, "letra")).toBe(true); // era false (maior resto de 15/dez)
      expect(await foraDaProporcao(c, { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 }, 74, P, GRADE_6, "letra")).toBe(false); // a conta nova (72) é "dentro"
      expect(await foraDaProporcao(c, { "34|PPP": 10 }, 0, P, GRADE_6, "letra")).toBe(false);
      // defensivos: nulos, texto numérico igual ao número, valor torto
      expect(await foraDaProporcao(c, { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25 }, null, P, GRADE_6, "letra")).toBe(false);
      expect(await foraDaProporcao(c, { "34|PPP": "8", "36|PP": 16.2, "38|P": 24, "40|M": "24", "42|G": null }, 74, P, GRADE_6, "letra")).toBe(false); // "8"=8, 16.2→16, null=0 (a conta nova: 8/16/24/24)
      expect(await foraDaProporcao(c, [1, 2], 74, P, GRADE_6, "letra")).toBe(true); // gravado que não é objeto = nada gravado
      expect(await foraDaProporcao(c, {}, 10, P, [], "letra")).toBe(false); // sem tamanhos a conta é {} e o gravado é {}
    });
  });

  // -------------------------------------------------------------------------------------------------------------------------------
  // _e1_atende_auto
  it.each(CASOS_ATENDE)("_e1_atende_auto: $nome", async (caso) => {
    await withTx(async (c) => {
      await viva(c);
      expect(await atende(c, caso.t1, caso.bloco)).toEqual(caso.esperado);
    });
  });

  it("_e1_atende_auto: chave `plan:cor|apelido` à mão é re-casada com a cor real do T1 por cor + apelido (cor_apelido_id OPCIONAL no T1); nulos e lixo", async () => {
    await withTx(async (c) => {
      await viva(c);
      const t1 = [
        { k: "v1", cor_id: "azul", cor_apelido_id: "claro" },
        { k: "v2", cor_id: "azul", cor_apelido_id: "escuro" },
        { k: "v3", cor_id: "verde" },
      ];
      // a cor planejada virou variante real: casa por cor + apelido (a 1ª do T1 que bate)
      expect(await atende(c, t1, [{ k: "f1", cor_id: "preto", atende: ["plan:azul|escuro"] }])).toEqual({ f1: ["v2"] });
      expect(await atende(c, t1, [{ k: "f1", cor_id: "preto", atende: ["plan:verde|"] }])).toEqual({ f1: ["v3"] }); // sem apelido = vazio
      expect(await atende(c, t1, [{ k: "f1", cor_id: "preto", atende: ["plan:azul|nenhum"] }])).toEqual({ f1: [] });
      expect(await atende(c, t1, [{ k: "f1", cor_id: "preto", atende: ["plan:roxo|"] }])).toEqual({ f1: [] });
      // chave exata vence a re-casada; as duas apontando a mesma cor: serve uma vez só
      expect(await atende(c, t1, [{ k: "f1", cor_id: "preto", atende: ["v1", "plan:azul|claro", "v3"] }])).toEqual({ f1: ["v1", "v3"] });
      // sem `cor_apelido_id` no T1 (formato mínimo do brief) a re-casada só vale para apelido vazio
      expect(await atende(c, [{ k: "v1", cor_id: "azul" }], [{ k: "f1", cor_id: "x", atende: ["plan:azul|"] }])).toEqual({ f1: ["v1"] });
      expect(await atende(c, [{ k: "v1", cor_id: "azul" }], [{ k: "f1", cor_id: "x", atende: ["plan:azul|claro"] }])).toEqual({ f1: [] });
      // entradas nulas / que não são lista → {}
      expect(await atende(c, null, null)).toEqual({});
      expect(await atende(c, { a: 1 }, "x")).toEqual({});
      expect(await atende(c, [{ k: "v1", cor_id: "azul" }], null)).toEqual({});
      // elemento nulo/torto dentro de `atende` é ignorado; elementos sem `k` são ignorados
      expect(await atende(c, [{ k: "v1", cor_id: "azul" }, { cor_id: "azul" }], [{ k: "f1", cor_id: "x", atende: [null, 7, { a: 1 }, "v1"] }, { cor_id: "azul" }])).toEqual({ f1: ["v1"] });
    });
  });

  // -------------------------------------------------------------------------------------------------------------------------------
  // PARIDADE com o TS (as funções que a E1 espelha) sobre 600 casos aleatórios determinísticos
  it("paridade: _e1_pesos ≡ proporcaoDoTamanho/tamanhosDoTipo/tipoDoProduto (chave cheia, legada letra/número, parcial, zerada, fora da grade; Ark; tipo nulo)", async () => {
    await withTx(async (c) => {
      await viva(c);
      const r = prng(20261215);
      for (let i = 0; i < 600; i++) {
        const tam = GRADES_LOJA[Math.floor(r() * GRADES_LOJA.length)];
        const tipo = TIPOS[Math.floor(r() * TIPOS.length)];
        const prop = proporcaoAleatoria(r, tam, false);
        const esperado = pesosTs(prop, tam, tipo);
        const got = await pesos(c, prop, tam, tipo);
        expect(Object.keys(got).sort(), JSON.stringify({ tam, tipo, prop })).toEqual(Object.keys(esperado).sort());
        for (const t of tam) expect(Number(got[t]), JSON.stringify({ t, tam, tipo, prop })).toBe(esperado[t]);
      }
    });
  });

  it("paridade: _e1_destrinchar_mr ≡ maior resto EXATO em inteiros (fração por multiplicação cruzada, desempate = chave asc por code unit); soma fecha com o total", async () => {
    await withTx(async (c) => {
      await viva175(c);
      const r = prng(1215);
      let comEmpate = 0;
      for (let i = 0; i < 600; i++) {
        const tam = GRADES_LOJA[Math.floor(r() * GRADES_LOJA.length)];
        const tipo = TIPOS[Math.floor(r() * TIPOS.length)];
        const prop = proporcaoAleatoria(r, tam, true);
        const total = 1 + Math.floor(r() * 2000);
        const pesosRef = pesosTs(prop, tam, tipo);
        const esperado = maiorRestoExato(total, pesosRef);
        const got = await destrinchar(c, total, prop, tam, tipo);
        expect(got, JSON.stringify({ total, tam, tipo, prop })).toEqual(esperado);
        expect(Object.values(got).reduce((x, y) => x + y, 0)).toBe(total);
        if (new Set(Object.values(pesosRef).filter((v) => v > 0)).size < Object.values(pesosRef).filter((v) => v > 0).length) comEmpate++;
      }
      expect(comEmpate).toBeGreaterThan(50); // o sorteio exercita bastante empate de peso igual (o desempate pela chave)
    });
  });

  it("LIMITE REGISTRADO: empate de fração de dízima entre numeradores dos dois lados de Σ (peso fracionário OU inteiro alto com total pequeno) — o numeric do _split_maior_resto pode decidir o empate antes da chave; a soma sempre fecha", async () => {
    await withTx(async (c) => {
      await viva175(c);
      // (a) fracionário: 10 peças em PP 1,5 · P 2 · G 0,5 · GG 5 (Σ 9): G e GG empatam em 5/9 — pela chave "G" < "GG" G levaria a sobra, mas o quociente de G
      // (5/9) sai numa escala mais fina que o de GG (50/9) e o banco dá a sobra a GG. Pino SÓ o que vale nos dois resultados: soma e 1 peça de diferença.
      const r = await destrinchar(c, 10, { PP: 1.5, P: 2, G: 0.5, GG: 5 }, ["PP", "P", "M", "G", "GG"], "letra");
      expect(Object.values(r).reduce((x, y) => x + y, 0)).toBe(10);
      expect(r.G + r.GG).toBe(6);
      expect([0, 1]).toContain(r.G);
      // (b) inteiro: 4 peças em 0-7-1-4 (Σ 12): b, c e d têm a MESMA fração (4/12 = 1/3, empate exato de 3) e sobra 1 peça — a conta exata dá a sobra à menor chave (b3 c0 d1);
      // o banco, pela escala do quociente de cada um, dá b2 c1 d1. Mesma regra: soma fecha e
      // nenhum tamanho se afasta mais de 1 peça da conta exata.
      const w = { a: 0, b: 7, c: 1, d: 4 };
      const rb = await destrinchar(c, 4, w, ["a", "b", "c", "d"], "letra");
      const exato = maiorRestoExato(4, w);
      expect(Object.values(rb).reduce((x, y) => x + y, 0)).toBe(4);
      for (const k of Object.keys(w)) expect(Math.abs(rb[k] - exato[k]), k).toBeLessThanOrEqual(1);
    });
  });

  it("dados REAIS: toda forma de proporção distinta de modelos/plan_tecido_slots × totais 1..150 = a conta exata do MAIOR RESTO (o limite registrado acima NÃO aparece nos dados de hoje; vermelho aqui = proporção nova que o TS não vai reproduzir)", async () => {
    await withTx(async (c) => {
      await viva175(c);
      const rows = (
        await c.query(
          `SELECT DISTINCT p::text AS p FROM (SELECT proporcoes AS p FROM modelos WHERE jsonb_typeof(proporcoes) = 'object'
             UNION ALL SELECT proporcoes FROM plan_tecido_slots WHERE jsonb_typeof(proporcoes) = 'object') x`,
        )
      ).rows as { p: string }[];
      expect(rows.length).toBeGreaterThanOrEqual(5);
      let comparados = 0;
      for (const { p } of rows) {
        const prop = JSON.parse(p) as Record<string, number>;
        const ks = Object.keys(prop);
        const pesosReais = Object.fromEntries(ks.map((k) => [k, Number(prop[k]) || 0]));
        if (ks.length === 0 || Object.values(pesosReais).every((v) => v <= 0)) continue;
        for (let total = 1; total <= 150; total++) {
          expect(await destrinchar(c, total, pesosReais, ks, "letra"), JSON.stringify({ total, pesosReais })).toEqual(maiorRestoExato(total, pesosReais));
          comparados++;
        }
      }
      expect(comparados).toBeGreaterThan(1000);
    });
  });

  // -------------------------------------------------------------------------------------------------------------------------------
  // collation — o desempate do maior resto é "fração desc, CHAVE asc" e a chave ordena pelo collation do BANCO (ICU en_US na cópia/produção)
  // enquanto o TS e a fixture ordenam por code unit (= COLLATE "C" para ASCII). Se uma chave REAL ordenasse diferente, o card mostraria uma
  // grade e o banco gravaria outra → PARE e relate ao coordenador (Review Focus 2 do plano).
  it('collation: as chaves REAIS (tenant_config.tamanhos_grade + modelos.proporcoes + plan_tecido_slots.proporcoes) ordenam igual em ORDER BY k e ORDER BY k COLLATE "C"', async () => {
    await withTx(async (c) => {
      await viva(c);
      const r = await um<{ icu: string[]; c: string[]; n: number; ascii: boolean; n_tg: number; n_mod: number; n_slot: number; n_fn: number }>(
        c,
        `WITH k AS (
           SELECT jsonb_array_elements_text(tamanhos_grade) AS k, 'tg' AS src FROM tenant_config WHERE jsonb_typeof(tamanhos_grade) = 'array'
           UNION ALL SELECT jsonb_object_keys(proporcoes), 'mod' FROM modelos WHERE jsonb_typeof(proporcoes) = 'object'
           UNION ALL SELECT jsonb_object_keys(proporcoes), 'slot' FROM plan_tecido_slots WHERE jsonb_typeof(proporcoes) = 'object'
           UNION ALL SELECT unnest(public._e1_tamanhos_loja(tenant_id)), 'fn' FROM tenant_config
         ), d AS (SELECT DISTINCT k FROM k)
         SELECT (SELECT array_agg(k ORDER BY k) FROM d) AS icu,
                (SELECT array_agg(k ORDER BY k COLLATE "C") FROM d) AS c,
                (SELECT count(*)::int FROM d) AS n,
                (SELECT bool_and(k ~ '^[ -~]+$') FROM d) AS ascii,
                (SELECT count(DISTINCT k)::int FROM k WHERE src = 'tg') AS n_tg,
                (SELECT count(DISTINCT k)::int FROM k WHERE src = 'mod') AS n_mod,
                (SELECT count(DISTINCT k)::int FROM k WHERE src = 'slot') AS n_slot,
                (SELECT count(DISTINCT k)::int FROM k WHERE src = 'fn') AS n_fn`,
      );
      expect(r.n).toBeGreaterThanOrEqual(6); // não é um "passou" vazio: a cópia traz as grades das 6 lojas
      expect(r.n_tg).toBeGreaterThanOrEqual(6);
      expect(r.n_fn).toBeGreaterThanOrEqual(6);
      expect(r.ascii).toBe(true); // ASCII: C ≡ code unit do JS
      expect(r.icu).toEqual(r.c);
      // …e cada grade de loja (a ordem de desempate acontece DENTRO de uma grade) ordena igual nas duas
      const lojas = (await c.query("SELECT tenant_id FROM tenant_config")).rows as { tenant_id: string }[];
      for (const l of lojas) {
        const g = await um<{ a: string[]; b: string[] }>(
          c,
          `SELECT array_agg(k ORDER BY k) AS a, array_agg(k ORDER BY k COLLATE "C") AS b FROM unnest(public._e1_tamanhos_loja($1::uuid)) k`,
          [l.tenant_id],
        );
        expect(g.a).toEqual(g.b);
      }
    });
  });

  it("collation: LIMITE REGISTRADO — chave sintética que o collation do banco ordena diferente de C faz o desempate seguir o BANCO (a chave real nunca diverge)", async () => {
    await withTx(async (c) => {
      await viva175(c);
      // "a" × "B": em C "B" < "a"; no ICU en_US "a" < "B". Os dois pesam 1 (sem proporção, letra); 3 peças → 1,5 cada → a sobra vai ao menor pela CHAVE.
      const sint = ["a", "B"];
      const o = await um<{ icu: string[]; c: string[] }>(c, `SELECT array_agg(k ORDER BY k) AS icu, array_agg(k ORDER BY k COLLATE "C") AS c FROM unnest($1::text[]) k`, [sint]);
      const r = await destrinchar(c, 3, null, sint, "letra");
      const primeiro = o.icu[0]; // o desempate vem do collation do banco (não do JS)
      const outro = o.icu[1];
      expect(r[primeiro]).toBe(2);
      expect(r[outro]).toBe(1);
      // documenta o limite: onde icu ≠ c o TS (code unit) daria a sobra à OUTRA chave. Nenhuma chave real está nesse caso (teste acima).
      if (o.icu[0] !== o.c[0]) expect(o.c[0]).toBe(outro);
    });
  });

  // -------------------------------------------------------------------------------------------------------------------------------
  it("_split_maior_resto e _sku_tamanho_lados INTOCADOS (md5 completo), com a ida aplicada", async () => {
    await withTx(async (c) => {
      await viva(c);
      expect(await md5Fn(c, SIG_SPLIT)).toBe(MD5_SPLIT);
      expect(await md5Fn(c, SIG_LADOS)).toBe(MD5_LADOS);
    });
  });

  it("ACL e atributos: INVOKER, search_path=public, STABLE só a 1ª; anon/authenticated SEM EXECUTE nas 6; service_role com; nenhuma sobrecarga; md5 = E1_MD5", async () => {
    await withTx(async (c) => {
      await viva(c);
      const reg = E1_MD5["130000"] ?? {};
      expect(Object.keys(reg).sort()).toEqual([...SIGS].sort());
      for (const sig of SIGS) {
        const p = await um<{ acl: string[]; sd: boolean; vol: string; cfg: string[] | null; ret: string; anon: boolean; auth: boolean; sr: boolean; publico: boolean }>(
          c,
          `SELECT ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS acl, p.prosecdef AS sd, p.provolatile::text AS vol, p.proconfig AS cfg,
                  p.prorettype::regtype::text AS ret,
                  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr,
                  EXISTS (SELECT 1 FROM unnest(p.proacl) a WHERE a::text LIKE '=%') AS publico
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [sig],
        );
        expect(p, sig).toEqual({ acl: ACL_ESPERADA, sd: false, vol: VOLATIL[sig], cfg: ["search_path=public"], ret: RET[sig], anon: false, auth: false, sr: true, publico: false });
        // o md5 vivo é o da 130000 OU o de uma migration POSTERIOR da frente que redefine a mesma assinatura (a 175000 redefine `_e1_destrinchar`: delta da sobra)
        expect(md5E1Sucessor(sig, reg[sig].depois), sig).toContain(await md5Fn(c, sig));
        expect(reg[sig].antes, sig).toBeNull(); // função NOVA: não há "antes"
      }
      // as 6 `_e1_*` desta migration estao todas presentes e toda `_e1_*` viva e CONHECIDA (as 6 + as das migrations POSTERIORES da frente, E1_MD5): sem sobrecarga nem
      // funcao esquecida (T2, 20261231140000: com ela viva ha mais 4 `_e1_*` — as dela; T3, 20261231150000: mais 1)
      const todas = (await c.query("SELECT p.oid::regprocedure::text AS s FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE E'\\\\_e1\\\\_%' ORDER BY 1")).rows.map((r) => r.s);
      const conhecidas = new Set(Object.values(E1_MD5).flatMap((m) => Object.keys(m)).filter((s) => /\._e1_/.test(s)).map((s) => s.replace("public.", "")));
      for (const s of todas) expect(conhecidas.has(s), `${s} nao esta em E1_MD5`).toBe(true);
      for (const sig of SIGS) expect(todas).toContain(sig.replace("public.", ""));
      // T3 (20261231150000): com ela viva ha mais 1 (a `_e1_dist_refazer`; a `_e1_plano_derivar` ja contava na 140000, so troca de texto)
      // T4 (20261231160000): com ela viva ha mais 2 (`_e1_card_vinculos_oc` e `_e1_card_gravar_do_plano`; as outras 2 `_e1_*` dela sao `_salvar_plan_tecido_cards_core` e o wrapper, sem o prefixo)
      // T5 (20261231170000): com ela viva ha mais 8 (as `_e1_correcao_*`: foto, prog_foto, lista_core, lista, hash, card, rodar, desfazer)
      // D1 (20261231175000, delta da sobra): com ela viva ha mais 5 `_e1_*` (_e1_destrinchar_mr, _e1_pesos_reduzidos, _e1_sobra, _e1_sobra_aceita, _e1_autor_preencher_rodar; `fn_e1_grade_marcas` nao tem o prefixo)
      // D2 (20261231176000, gravação da sobra): com ela viva ha mais 2 `_e1_*` (_e1_audit_sobra e _e1_plano_marcas_aplicar) — Ruling 91: sob os ganchos E1_TXN/E1_TRAVA_TXN ela ja esta viva e a conta certa e 28 (6+4+1+2+8+5+2)
      const m175 = E1_MIGS.find((m) => m.id === "175000")!;
      const m176 = E1_MIGS.find((m) => m.id === "176000")!;
      expect(todas.length).toBe(6 + (await e1Viva(c, E1_MIGS[1]) ? 4 : 0) + (await e1Viva(c, E1_MIGS[2]) ? 1 : 0) + (await e1Viva(c, E1_MIGS[3]) ? 2 : 0) + (await e1Viva(c, E1_MIGS[4]) ? 8 : 0) + (await e1Viva(c, m175) ? 5 : 0) + (await e1Viva(c, m176) ? 2 : 0));
    });
  });

  // -------------------------------------------------------------------------------------------------------------------------------
  it("trava: SÓ catálogo (nenhuma trava de tabela de public além de AccessShare, nada em auth/storage/realtime, nenhum AccessExclusive)", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await voltaE1SePreciso(c); // parte do estado de ANTES (as 6 ausentes) para a ida ter o que criar
      const pid = (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
      // Travas vistas de FORA (2ª sessão) e só a DIFERENÇA que o aplicarArquivo pegou (receita do bk-1-lancado.test.ts): os ganchos *_TXN já seguram
      // travas próprias desde o começo da txn e não contam aqui.
      type Trava = { rel: string | null; nsp: string | null; mode: string; locktype: string };
      const b = new Client({ connectionString: dbUrl()!, ssl: false });
      await b.connect();
      const travas = async (): Promise<Trava[]> =>
        (
          await b.query(
            `SELECT c.relname AS rel, n.nspname AS nsp, l.mode, l.locktype
               FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation LEFT JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE l.pid = $1 AND l.granted AND l.locktype = 'relation'`,
            [pid],
          )
        ).rows;
      const chave = (t: Trava) => `${t.nsp}.${t.rel}|${t.mode}`;
      let novas: Trava[] = [];
      try {
        const antes = new Set((await travas()).map(chave));
        await aplicarArquivo(c, MIG);
        novas = (await travas()).filter((t) => !antes.has(chave(t)));
      } finally {
        await b.end();
      }
      expect(await qtdPresentes(c)).toBe(6);
      expect(novas.filter((t) => /^(auth|storage|realtime|supabase_functions|graphql|vault)$/.test(t.nsp ?? ""))).toEqual([]);
      expect(novas.filter((t) => t.nsp === "public" && t.mode !== "AccessShareLock")).toEqual([]);
      expect(novas.filter((t) => t.mode === "AccessExclusiveLock")).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------------------------------------------------------------
  it("idempotente e volta: ida 2× / _down 2× / ida; o _down tira exatamente as 6 (nenhuma outra função do public muda)", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await voltaE1SePreciso(c);
      expect(await qtdPresentes(c)).toBe(0);
      const base = await qtdFuncoesPublic(c);
      const md5Antes = await md5Fn(c, SIG_SPLIT);
      await aplicarArquivo(c, MIG);
      expect(await qtdPresentes(c)).toBe(6);
      expect(await qtdFuncoesPublic(c)).toBe(base + 6);
      const reg = E1_MD5["130000"];
      for (const sig of SIGS) expect(await md5Fn(c, sig), sig).toBe(reg[sig].depois);
      await aplicarArquivo(c, MIG); // idempotente: todas no DEPOIS → nada muda
      expect(await qtdPresentes(c)).toBe(6);
      expect(await qtdFuncoesPublic(c)).toBe(base + 6);
      await aplicarArquivo(c, DOWN);
      expect(await qtdPresentes(c)).toBe(0);
      expect(await qtdFuncoesPublic(c)).toBe(base);
      await aplicarArquivo(c, DOWN); // idempotente: ausentes = no-op
      expect(await qtdPresentes(c)).toBe(0);
      await aplicarArquivo(c, MIG);
      expect(await qtdPresentes(c)).toBe(6);
      for (const sig of SIGS) expect(await md5Fn(c, sig), sig).toBe(reg[sig].depois);
      expect(await md5Fn(c, SIG_SPLIT)).toBe(md5Antes); // a dependência não foi tocada em nenhum passo
    });
  });

  it("guarda: texto inesperado numa das 6, estado misto (5 de 6) e dependência mexida → P0001 e1_dep (nada muda); o _down também recusa texto alheio", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await voltaE1SePreciso(c, "170000"); // a 175000 (delta da sobra) redefine `_e1_destrinchar`: aqui a guarda da 130000 tem de ver o texto da 130000
      await viva(c);
      const reg = E1_MD5["130000"];
      const tentar = async (arq: string): Promise<{ code: string; msg: string } | null> => {
        try {
          await aplicarArquivo(c, arq);
          return null;
        } catch (e) {
          const er = e as { code?: string; message?: string };
          return { code: String(er.code ?? ""), msg: String(er.message ?? "") };
        }
      };
      // (1) uma das 6 com outro texto: recusa e NÃO sobrescreve
      const defPesos = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIGS[2]])).d;
      await c.query(defPesos.replace("AS $function$", "AS $function$ /* alterado por outra frente */"));
      const alterada = await md5Fn(c, SIGS[2]);
      expect(alterada).not.toBe(reg[SIGS[2]].depois);
      const e1 = await tentar(MIG);
      expect(e1?.code).toBe("P0001");
      expect(e1?.msg).toMatch(/e1_dep/);
      expect(await md5Fn(c, SIGS[2])).toBe(alterada);
      const e1d = await tentar(DOWN); // o _down não derruba o que não é dele
      expect(e1d?.code).toBe("P0001");
      expect(e1d?.msg).toMatch(/e1_down/);
      expect(await qtdPresentes(c)).toBe(6);
      await c.query(defPesos); // devolve o texto
      expect(await md5Fn(c, SIGS[2])).toBe(reg[SIGS[2]].depois);
      // (2) estado misto: 5 presentes e 1 ausente
      await c.query("DROP FUNCTION public._e1_atende_auto(jsonb,jsonb)");
      const e2 = await tentar(MIG);
      expect(e2?.code).toBe("P0001");
      expect(e2?.msg).toMatch(/e1_dep.*misto/);
      expect(await qtdPresentes(c)).toBe(5);
      await aplicarArquivo(c, DOWN); // o _down aceita o estado misto (derruba o que existe)
      expect(await qtdPresentes(c)).toBe(0);
      // (3) dependência mexida (`_split_maior_resto` com outro texto): a ida recusa
      const defSplit = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG_SPLIT])).d;
      await c.query(defSplit.replace("AS $function$", "AS $function$ /* alterado */"));
      expect(await md5Fn(c, SIG_SPLIT)).not.toBe(MD5_SPLIT);
      const e3 = await tentar(MIG);
      expect(e3?.code).toBe("P0001");
      expect(e3?.msg).toMatch(/e1_dep/);
      expect(await qtdPresentes(c)).toBe(0);
    });
  });
});
