/**
 * Reforma do Direcionamento — T1 (banco): colunas `tenant_config.direcionamento_regras` (lista ordenada de regras) e
 * `tenant_config.direcionamento_leitura` ({margem, limiar, opcao4x}) + a validação delas dentro de `salvar_config_loja`
 * (lista branca + compare-and-set POR COLUNA + recusa P0001 em PT). supabase/migrations/20261224100000_direcionamento_regras.sql
 * + inversos em supabase/rollback/.
 *
 * Tudo em BEGIN…ROLLBACK (withTx) e SÓ na cópia local. A migration é aplicada ANTES, FORA da txn, por
 * `psql -v ON_ERROR_STOP=1 -f` (nunca `\i` dentro de txn de teste — o COMMIT do arquivo vazaria). Este arquivo só LÊ o estado vivo;
 * o 1º caso confirma que a migration está aplicada (com mensagem clara se não estiver).
 *
 * O CATÁLOGO validado aqui é o MESMO da lib TS da T2 (`src/lib/direcionamento/tipos.ts`, fonte canônica): 17 tipos (T7: +percent_lojas), 9 campos de
 * condição, 6 operadores, conectores E/OU. Mexeu no catálogo = mexe nos dois lados (e na migration).
 */
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { hasDb, withTx, um, comoUsuario, ehBancoLocal, TENANT_TESTE } from "./db";

const T = TENANT_TESTE;
const CHAMA = "SELECT public.salvar_config_loja($1::uuid, $2::jsonb, $3::jsonb, $4::boolean) AS r";
const SO_ASCII = /^[\x20-\x7E]*$/;

// Catálogo EXATO (spec §3.2 + brief T1 + T7): 8 quantidade (inclui percent_lojas) + 4 limites + 1 condição + 3 ajustes de tamanho + 1 composto.
const TIPOS = [
  "minimo", "proporcao", "umportam", "cresce", "percent", "espelhar", "grademin", "percent_lojas",
  "maxtotal", "maxtam", "maxmais", "minenviar",
  "condicao",
  "substtam", "arredonda", "central",
  "blocos",
] as const;
const CAMPOS = ["total", "sobra", "peca_tamanho", "num_cores", "categoria", "linha", "colecao", "tipo_produto", "faixa_preco", "eh_repeticao"];
const OPS = [">", ">=", "<", "<=", "=", "entre"];

type Erro = { code?: string; message: string; detail?: string };
async function tenta(c: Client, sql: string, params: any[] = []): Promise<{ erro: Erro | null; rows: any[] }> {
  await c.query("SAVEPOINT t_dir");
  try {
    const r = await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT t_dir");
    return { erro: null, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT t_dir");
    return { erro: { code: e.code, message: e.message, detail: e.detail }, rows: [] };
  }
}
async function salvar(c: Client, mud: object, base: object, tenant: string = T) {
  return tenta(c, CHAMA, [tenant, JSON.stringify(mud), JSON.stringify(base), null]);
}
async function linha(c: Client, tenant: string = T): Promise<Record<string, any>> {
  return (await um<{ j: Record<string, any> }>(c, "SELECT to_jsonb(tc) AS j FROM public.tenant_config tc WHERE tc.tenant_id = $1", [tenant])).j;
}
/** 2 lojas do Direcionamento DA Loja Teste + 1 de OUTRA loja (a cópia tem várias). */
async function lojas(c: Client): Promise<{ a: string; b: string; outra: string; outraTenant: string }> {
  const minhas = (
    await c.query("SELECT id FROM public.lojas_direcionamento WHERE tenant_id = $1 ORDER BY created_at, id LIMIT 2", [T])
  ).rows.map((r) => r.id as string);
  const o = await um<{ id: string; tenant_id: string }>(
    c,
    "SELECT id, tenant_id FROM public.lojas_direcionamento WHERE tenant_id <> $1 ORDER BY created_at, id LIMIT 1",
    [T],
  );
  expect(minhas.length, "a Loja Teste precisa de 2 lojas do Direcionamento na cópia").toBe(2);
  return { a: minhas[0], b: minhas[1], outra: o.id, outraTenant: o.tenant_id };
}
const base = (l: Record<string, any>) => ({ direcionamento_regras: l.direcionamento_regras ?? null, direcionamento_leitura: l.direcionamento_leitura ?? null });

/** Uma regra de CADA um dos 17 tipos (params plausíveis; só números em faixa). */
function umDeCada(a: string, b: string) {
  return [
    { tipo: "minimo", lojas: [a], params: { min: 8, resto: true } },
    { tipo: "proporcao", lojas: [a, b], params: {} },
    { tipo: "umportam", lojas: [a, b], params: { por_tamanho: 1, so_se_todas: true } },
    { tipo: "cresce", lojas: [b], params: { teto: 16, pausada: true } },
    { tipo: "percent", lojas: [a], params: { pct: 30 } },
    { tipo: "espelhar", lojas: [b], params: { origem: a, mais: 2 } },
    { tipo: "grademin", lojas: [b], params: { grades: 1 } },
    { tipo: "percent_lojas", lojas: [a, b], params: { modo: "simples", pesos: [{ loja: a, percent: 60 }, { loja: b, percent: 40 }] } },
    { tipo: "maxtotal", lojas: [a], params: { max: 99999 } },
    { tipo: "maxtam", lojas: [a], params: { max: 6 } },
    { tipo: "maxmais", lojas: [a], params: { outra: b, mais: 2 } },
    { tipo: "minenviar", lojas: [b], params: { min: 4 } },
    { tipo: "condicao", lojas: [a], params: { condicoes: [{ campo: "total", op: ">=", valor: 50 }, { conect: "E", campo: "num_cores", op: "entre", min: 2, max: 5 }] } },
    { tipo: "substtam", lojas: [], params: { de: "PP", para: "P" } },
    { tipo: "arredonda", lojas: [], params: { modo: "baixo" } },
    { tipo: "central", lojas: [], params: { tamanhos: ["P", "M"] } },
    {
      tipo: "blocos",
      lojas: [a, b],
      quantidade: { tipo: "percent", pct: 100 },
      limites: [{ tipo: "maxtotal", max: 40 }, { tipo: "minenviar", min: 2 }],
      condicoes: [{ campo: "categoria", op: "=", valor: "Vestido" }, { conect: "OU", campo: "faixa_preco", op: "<", valor: 12000 }],
    },
  ];
}

describe.skipIf(!hasDb || !ehBancoLocal())("direcionamento_regras/_leitura — colunas + salvar_config_loja (cópia local, txn revertida)", () => {
  it("migration aplicada: colunas jsonb NOT NULL ('[]' e '{}') com CHECK de forma; helpers sem EXECUTE para anon/authenticated", async () => {
    await withTx(async (c) => {
      const cols = (
        await c.query(
          `SELECT a.attname AS nome, format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS nn, pg_get_expr(d.adbin, d.adrelid) AS def
             FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
            WHERE a.attrelid = 'public.tenant_config'::regclass AND a.attname IN ('direcionamento_regras', 'direcionamento_leitura') AND NOT a.attisdropped
            ORDER BY a.attname`,
        )
      ).rows;
      expect(cols.length, "aplique a migration na cópia: psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261224100000_direcionamento_regras.sql (e a 20261224120000_direcionamento_regras_percent_lojas.sql)").toBe(2);
      expect(cols[0]).toMatchObject({ nome: "direcionamento_leitura", tipo: "jsonb", nn: true, def: "'{}'::jsonb" });
      expect(cols[1]).toMatchObject({ nome: "direcionamento_regras", tipo: "jsonb", nn: true, def: "'[]'::jsonb" });
      // CHECK de forma (defesa em profundidade contra gravação crua pela API): regras = lista, leitura = objeto
      const e1 = await tenta(c, "UPDATE public.tenant_config SET direcionamento_regras = '{}'::jsonb WHERE tenant_id = $1", [T]);
      expect(e1.erro?.code).toBe("23514");
      const e2 = await tenta(c, "UPDATE public.tenant_config SET direcionamento_leitura = '[]'::jsonb WHERE tenant_id = $1", [T]);
      expect(e2.erro?.code).toBe("23514");
      // helpers: só o servidor chama (a salvar_config_loja é DEFINER)
      const fns = (
        await c.query(
          `SELECT p.proname,
                  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
             FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('_dir_regras_motivo', '_dir_leitura_motivo', '_dir_conds_motivo', '_dir_numeros_motivo', '_dir_percent_lojas_motivo')`,
        )
      ).rows;
      expect(fns.map((f) => f.proname).sort()).toEqual(["_dir_conds_motivo", "_dir_leitura_motivo", "_dir_numeros_motivo", "_dir_percent_lojas_motivo", "_dir_regras_motivo"]);
      for (const f of fns) expect(f, f.proname).toMatchObject({ anon: false, auth: false });
    });
  });

  it("default numa loja sem linha de config: regras = [] e leitura = {}", async () => {
    await withTx(async (c) => {
      await c.query("DELETE FROM public.tenant_config WHERE tenant_id = $1", [T]);
      await c.query("INSERT INTO public.tenant_config (tenant_id) VALUES ($1)", [T]);
      const l = await linha(c);
      expect(l.direcionamento_regras).toEqual([]);
      expect(l.direcionamento_leitura).toEqual({});
    });
  });

  it("grava uma regra de CADA um dos 17 tipos + leitura e RELÊ igual; retorno só das colunas gravadas; as outras colunas intactas", async () => {
    await withTx(async (c) => {
      const { a, b } = await lojas(c);
      await comoUsuario(c);
      const antes = await linha(c);
      const regras = umDeCada(a, b);
      expect(regras.map((r) => r.tipo)).toEqual([...TIPOS]);
      const leitura = { margem: 3, limiar: 0.08, opcao4x: true };
      const { erro, rows } = await salvar(c, { direcionamento_regras: regras, direcionamento_leitura: leitura }, base(antes));
      expect(erro).toBeNull();
      expect(rows[0].r.gravadas).toEqual(["direcionamento_leitura", "direcionamento_regras"]);
      expect(rows[0].r.valores).toEqual({ direcionamento_regras: regras, direcionamento_leitura: leitura });
      const depois = await linha(c);
      expect(depois.direcionamento_regras).toEqual(regras);
      expect(depois.direcionamento_leitura).toEqual(leitura);
      const { direcionamento_regras: _r1, direcionamento_leitura: _l1, ...restoA } = antes;
      const { direcionamento_regras: _r2, direcionamento_leitura: _l2, ...restoD } = depois;
      expect(restoD).toEqual(restoA);
      // a ORDEM da lista é a prioridade: reordenar grava reordenado
      const inv = [...regras].reverse();
      const r2 = await salvar(c, { direcionamento_regras: inv }, { direcionamento_regras: regras });
      expect(r2.erro).toBeNull();
      expect((await linha(c)).direcionamento_regras.map((r: any) => r.tipo)).toEqual([...TIPOS].reverse());
    });
  });

  it("T7 percent_lojas: aceita simples / detalhado / dentro de blocos (bordas 0 e 100; soma ≠ 100 é válida) e RELÊ igual", async () => {
    await withTx(async (c) => {
      const { a, b } = await lojas(c);
      await comoUsuario(c);
      const antes = await linha(c);
      const regras = [
        { tipo: "percent_lojas", lojas: [a, b], params: { modo: "simples", pesos: [{ loja: a, percent: 50 }, { loja: b, percent: 50 }] } },
        { tipo: "percent_lojas", lojas: [a, b], params: { modo: "simples", pesos: [{ loja: a, percent: 100 }, { loja: b, percent: 0 }] } },
        { tipo: "percent_lojas", lojas: [], params: { modo: "simples", pesos: [{ loja: a, percent: 33.3 }] } }, // soma ≠ 100: relativo
        {
          tipo: "percent_lojas",
          lojas: [a, b],
          params: { modo: "detalhado", pesos: [{ loja: a, porTamanho: { P: 40, M: 60, "38": 0 } }, { loja: b, porTamanho: { P: 60, M: 40, UN: 100 } }] },
        },
        { tipo: "percent_lojas", lojas: [a], params: { modo: "detalhado", pesos: [{ loja: a, porTamanho: {} }] } },
        { tipo: "blocos", lojas: [a, b], quantidade: { tipo: "percent_lojas", modo: "simples", pesos: [{ loja: a, percent: 70 }, { loja: b, percent: 30 }] }, limites: [], condicoes: [] },
      ];
      const r = await salvar(c, { direcionamento_regras: regras }, base(antes));
      expect(r.erro).toBeNull();
      expect((await linha(c)).direcionamento_regras).toEqual(regras);
    });
  });

  it("T7 percent_lojas: recusa modo inválido/ausente, pesos vazios/ausentes, loja inválida/alheia/repetida e percentuais fora de 0..100 (P0001, nada gravado)", async () => {
    await withTx(async (c) => {
      const { a, b, outra } = await lojas(c);
      await comoUsuario(c);
      const antes = await linha(c);
      const ok = [{ loja: a, percent: 50 }, { loja: b, percent: 50 }];
      const r = (params: unknown) => ({ tipo: "percent_lojas", lojas: [a, b], params });
      const casos: Array<[string, unknown, RegExp]> = [
        ["sem params", undefined, /modo/],
        ["params que não é objeto", [1, 2], /params|objeto/],
        ["sem modo", { pesos: ok }, /modo/],
        ["modo desconhecido", { modo: "xyz", pesos: ok }, /modo/],
        ["modo com caixa errada", { modo: "Simples", pesos: ok }, /modo/],
        ["modo não-texto", { modo: 1, pesos: ok }, /modo/],
        ["sem pesos", { modo: "simples" }, /pesos/],
        ["pesos vazio", { modo: "simples", pesos: [] }, /pesos/],
        ["pesos não-lista", { modo: "simples", pesos: { a: 1 } }, /pesos/],
        ["peso que não é objeto", { modo: "simples", pesos: [42] }, /peso 1/],
        ["loja ausente", { modo: "simples", pesos: [{ percent: 50 }] }, /loja/],
        ["loja não-uuid", { modo: "simples", pesos: [{ loja: "abc", percent: 50 }] }, /loja/],
        ["loja inexistente", { modo: "simples", pesos: [{ loja: "e0000000-0000-4000-8000-0000000000ff", percent: 50 }] }, /não existe/],
        ["loja de OUTRA loja", { modo: "simples", pesos: [{ loja: outra, percent: 50 }] }, /não existe/],
        ["loja repetida", { modo: "simples", pesos: [{ loja: a, percent: 50 }, { loja: a.toUpperCase(), percent: 50 }] }, /duas vezes/],
        ["percent acima de 100", { modo: "simples", pesos: [{ loja: a, percent: 101 }] }, /fora da faixa|100/],
        ["percent negativo", { modo: "simples", pesos: [{ loja: a, percent: -1 }] }, /fora da faixa|100/],
        ["percent em texto", { modo: "simples", pesos: [{ loja: a, percent: "50" }] }, /percent/],
        ["percent ausente", { modo: "simples", pesos: [{ loja: a }] }, /percent/],
        ["percent null", { modo: "simples", pesos: [{ loja: a, percent: null }] }, /percent/],
        ["detalhado sem porTamanho", { modo: "detalhado", pesos: [{ loja: a }] }, /porTamanho/],
        ["detalhado com porTamanho lista", { modo: "detalhado", pesos: [{ loja: a, porTamanho: [50] }] }, /porTamanho/],
        ["detalhado: tamanho acima de 100 (chave de tamanho NÃO cai na regex de nome)", { modo: "detalhado", pesos: [{ loja: a, porTamanho: { M: 150 } }] }, /fora da faixa/],
        ["detalhado: tamanho negativo", { modo: "detalhado", pesos: [{ loja: a, porTamanho: { M: -5 } }] }, /fora da faixa/],
        ["detalhado: tamanho em texto", { modo: "detalhado", pesos: [{ loja: a, porTamanho: { M: "60" } }] }, /número/],
        ["detalhado: nome de tamanho vazio", { modo: "detalhado", pesos: [{ loja: a, porTamanho: { "": 10 } }] }, /tamanho/],
        ["detalhado: nome de tamanho enorme", { modo: "detalhado", pesos: [{ loja: a, porTamanho: { ["X".repeat(21)]: 10 } }] }, /tamanho/],
        ["detalhado em modo simples (percent ausente)", { modo: "simples", pesos: [{ loja: a, porTamanho: { M: 10 } }] }, /percent/],
      ];
      for (const [nome, params, re] of casos) {
        const regra = params === undefined ? { tipo: "percent_lojas", lojas: [a, b] } : r(params);
        const { erro } = await salvar(c, { direcionamento_regras: [regra] }, base(antes));
        expect(erro?.code, nome).toBe("P0001");
        expect(erro?.message, nome).toContain("Regras de direcionamento inválidas");
        expect(erro?.message, nome).toMatch(re);
      }
      // dentro do composto: a quantidade percent_lojas também é validada
      const blocoRuim = { tipo: "blocos", lojas: [a], quantidade: { tipo: "percent_lojas", modo: "simples", pesos: [{ loja: a, percent: 150 }] }, limites: [], condicoes: [] };
      const e = await salvar(c, { direcionamento_regras: [blocoRuim] }, base(antes));
      expect(e.erro?.code).toBe("P0001");
      expect(e.erro?.message).toContain("regra 1");
      // 101 lojas / pesos demais
      const muitos = Array.from({ length: 101 }, () => ({ loja: a, percent: 1 }));
      expect((await salvar(c, { direcionamento_regras: [r({ modo: "simples", pesos: muitos })] }, base(antes))).erro?.code).toBe("P0001");
      expect((await linha(c)).direcionamento_regras).toEqual(antes.direcionamento_regras);
    });
  });

  it("lista vazia e leitura {} (ou parcial) são válidas; chave ausente na leitura = default implícito (não recusa)", async () => {
    await withTx(async (c) => {
      const { a } = await lojas(c);
      await comoUsuario(c);
      await c.query("UPDATE public.tenant_config SET direcionamento_regras = $2::jsonb WHERE tenant_id = $1", [T, JSON.stringify([{ tipo: "minimo", lojas: [a], params: { min: 8 } }])]);
      let l = await linha(c);
      expect((await salvar(c, { direcionamento_regras: [] }, base(l))).erro).toBeNull();
      expect((await linha(c)).direcionamento_regras).toEqual([]);
      for (const leitura of [{}, { margem: 0 }, { margem: 50 }, { limiar: 0 }, { limiar: 1 }, { opcao4x: false }, { margem: 3, limiar: 0.08 }]) {
        l = await linha(c);
        const r = await salvar(c, { direcionamento_leitura: leitura }, base(l));
        expect(r.erro, JSON.stringify(leitura)).toBeNull();
        expect((await linha(c)).direcionamento_leitura).toEqual(leitura);
      }
    });
  });

  it("recusa tipo desconhecido / sem tipo / tipo não-texto → P0001 'Regras de direcionamento inválidas'; nada gravado", async () => {
    await withTx(async (c) => {
      const { a } = await lojas(c);
      await comoUsuario(c);
      const antes = await linha(c);
      for (const regra of [
        { tipo: "xpto", lojas: [a], params: {} },
        { tipo: "MINIMO", lojas: [a], params: {} },
        { lojas: [a], params: {} },
        { tipo: 7, lojas: [a], params: {} },
        { tipo: null, lojas: [a], params: {} },
      ]) {
        const { erro } = await salvar(c, { direcionamento_regras: [regra] }, base(antes));
        expect(erro?.code, JSON.stringify(regra)).toBe("P0001");
        expect(erro?.message, JSON.stringify(regra)).toContain("Regras de direcionamento inválidas");
        expect(erro?.message, JSON.stringify(regra)).toContain("tipo");
      }
      // a 2ª regra inválida derruba a lista inteira (nada é gravado pela metade) e o motivo cita a posição
      const { erro } = await salvar(c, { direcionamento_regras: [{ tipo: "minimo", lojas: [a], params: { min: 8 } }, { tipo: "nada", lojas: [] }] }, base(antes));
      expect(erro?.code).toBe("P0001");
      expect(erro?.message).toContain("regra 2");
      expect(await linha(c)).toEqual(antes);
    });
  });

  it("recusa item que não é objeto, lista que não é lista, null e mais de 50 regras; aceita exatamente 50", async () => {
    await withTx(async (c) => {
      const { a } = await lojas(c);
      await comoUsuario(c);
      const antes = await linha(c);
      for (const v of [null, {}, "x", 3, true, [1], ["minimo"], [null], [[]]]) {
        const { erro } = await salvar(c, { direcionamento_regras: v }, base(antes));
        expect(erro?.code, JSON.stringify(v)).toBe("P0001");
        expect(erro?.message, JSON.stringify(v)).toContain("Regras de direcionamento inválidas");
      }
      const central = { tipo: "central", lojas: [], params: {} };
      const r51 = await salvar(c, { direcionamento_regras: Array.from({ length: 51 }, () => central) }, base(antes));
      expect(r51.erro?.code).toBe("P0001");
      expect(r51.erro?.message).toContain("50");
      expect(await linha(c)).toEqual(antes);
      const r50 = await salvar(c, { direcionamento_regras: Array.from({ length: 50 }, () => ({ tipo: "minimo", lojas: [a], params: { min: 1 } })) }, base(antes));
      expect(r50.erro).toBeNull();
      expect((await linha(c)).direcionamento_regras).toHaveLength(50);
    });
  });

  it("recusa loja de OUTRA loja, uuid inexistente, não-uuid e 'lojas' que não é lista; loja do tipo sem loja pode ser vazia", async () => {
    await withTx(async (c) => {
      const { a, outra } = await lojas(c);
      await comoUsuario(c);
      const antes = await linha(c);
      const inexistente = "00000000-0000-4000-8000-000000000abc";
      for (const lojasRuins of [[outra], [a, outra], [inexistente], ["abc"], [3], [null], "x", {}, null]) {
        const { erro } = await salvar(c, { direcionamento_regras: [{ tipo: "minimo", lojas: lojasRuins, params: { min: 8 } }] }, base(antes));
        expect(erro?.code, JSON.stringify(lojasRuins)).toBe("P0001");
        expect(erro?.message, JSON.stringify(lojasRuins)).toContain("Regras de direcionamento inválidas");
        expect(erro?.message, JSON.stringify(lojasRuins)).toContain("loja");
      }
      // também dentro do composto (blocos)
      const bl = await salvar(c, { direcionamento_regras: [{ tipo: "blocos", lojas: [outra], quantidade: { tipo: "percent", pct: 10 }, limites: [], condicoes: [] }] }, base(antes));
      expect(bl.erro?.code).toBe("P0001");
      expect(await linha(c)).toEqual(antes);
      // uuid em MAIÚSCULAS da loja certa vale (compara como uuid); tipos de ajuste de tamanho aceitam lojas vazio
      const ok = await salvar(
        c,
        { direcionamento_regras: [{ tipo: "minimo", lojas: [a.toUpperCase()], params: { min: 8 } }, { tipo: "substtam", lojas: [], params: {} }] },
        base(antes),
      );
      expect(ok.erro).toBeNull();
    });
  });

  it("recusa params que não é objeto; números fora de faixa (percentual 0..100, quantidade 0..9999, teto 0..99999) e negativos; aceita as bordas", async () => {
    await withTx(async (c) => {
      const { a } = await lojas(c);
      await comoUsuario(c);
      const antes = await linha(c);
      const ruins: Array<[string, any]> = [
        ["params array", { tipo: "minimo", lojas: [a], params: [] }],
        ["params texto", { tipo: "minimo", lojas: [a], params: "8" }],
        ["params null", { tipo: "minimo", lojas: [a], params: null }],
        ["percentual 101", { tipo: "percent", lojas: [a], params: { pct: 101 } }],
        ["percentual negativo", { tipo: "percent", lojas: [a], params: { pct: -1 } }],
        ["percentual em texto", { tipo: "percent", lojas: [a], params: { pct: "30" } }],
        ["quantidade 10000", { tipo: "minimo", lojas: [a], params: { min: 10000 } }],
        ["quantidade negativa", { tipo: "minimo", lojas: [a], params: { min: -3 } }],
        ["quantidade em texto", { tipo: "minimo", lojas: [a], params: { min: "oito" } }],
        ["quantidade booleana", { tipo: "minimo", lojas: [a], params: { min: true } }],
        ["teto 100000", { tipo: "maxtotal", lojas: [a], params: { max: 100000 } }],
        ["número fora de faixa aninhado", { tipo: "central", lojas: [], params: { pesos: { P: 2, M: 123456 } } }],
        ["número fora de faixa em lista", { tipo: "central", lojas: [], params: { ordem: [1, 2, 100000] } }],
        ["composto: percentual 101", { tipo: "blocos", lojas: [a], quantidade: { tipo: "percent", pct: 101 }, limites: [], condicoes: [] }],
        ["composto: teto 100000", { tipo: "blocos", lojas: [a], quantidade: { tipo: "minimo", min: 8 }, limites: [{ tipo: "maxtotal", max: 100000 }], condicoes: [] }],
        ["composto: quantidade 10000", { tipo: "blocos", lojas: [a], quantidade: { tipo: "minimo", min: 10000 }, limites: [], condicoes: [] }],
        ["composto: quantidade não é objeto", { tipo: "blocos", lojas: [a], quantidade: [], limites: [], condicoes: [] }],
        ["composto: sem quantidade", { tipo: "blocos", lojas: [a], limites: [], condicoes: [] }],
        ["composto: limites não é lista", { tipo: "blocos", lojas: [a], quantidade: { tipo: "minimo", min: 8 }, limites: {}, condicoes: [] }],
        ["composto: quantidade com tipo de limite", { tipo: "blocos", lojas: [a], quantidade: { tipo: "maxtotal", max: 8 }, limites: [], condicoes: [] }],
        ["composto: limite com tipo de quantidade", { tipo: "blocos", lojas: [a], quantidade: { tipo: "minimo", min: 8 }, limites: [{ tipo: "minimo", min: 1 }], condicoes: [] }],
      ];
      for (const [nome, regra] of ruins) {
        const { erro } = await salvar(c, { direcionamento_regras: [regra] }, base(antes));
        expect(erro?.code, nome).toBe("P0001");
        expect(erro?.message, nome).toContain("Regras de direcionamento inválidas");
      }
      expect(await linha(c)).toEqual(antes);
      // bordas aceitas
      const bordas = [
        { tipo: "percent", lojas: [a], params: { pct: 0 } },
        { tipo: "percent", lojas: [a], params: { pct: 100 } },
        { tipo: "minimo", lojas: [a], params: { min: 0 } },
        { tipo: "minimo", lojas: [a], params: { min: 9999 } },
        { tipo: "maxtotal", lojas: [a], params: { max: 99999 } },
        { tipo: "maxtam", lojas: [a], params: { max: null } },
        { tipo: "percent", lojas: [a], params: { pct: 33.5 } },
        { tipo: "blocos", lojas: [a], quantidade: { tipo: "minimo", min: 9999 }, limites: [{ tipo: "maxtotal", max: 99999 }], condicoes: [{ campo: "total", op: ">", valor: 99999 }] },
      ];
      const ok = await salvar(c, { direcionamento_regras: bordas }, base(antes));
      expect(ok.erro).toBeNull();
      expect((await linha(c)).direcionamento_regras).toEqual(bordas);
    });
  });

  it("condição: campo / operador / conector fora do catálogo → P0001 (tipo 'condicao' e dentro do composto); aceita TODOS os campos e operadores do catálogo", async () => {
    await withTx(async (c) => {
      const { a } = await lojas(c);
      await comoUsuario(c);
      const antes = await linha(c);
      const cond = (cs: any) => ({ tipo: "condicao", lojas: [a], params: { condicoes: cs } });
      const bloco = (cs: any) => ({ tipo: "blocos", lojas: [a], quantidade: { tipo: "minimo", min: 8 }, limites: [], condicoes: cs });
      const ruins: Array<[string, any, string]> = [
        ["campo desconhecido", cond([{ campo: "preco", op: ">", valor: 1 }]), "campo"],
        ["campo sem acento errado", cond([{ campo: "Total", op: ">", valor: 1 }]), "campo"],
        ["campo ausente", cond([{ op: ">", valor: 1 }]), "campo"],
        ["campo não-texto", cond([{ campo: 3, op: ">", valor: 1 }]), "campo"],
        ["operador desconhecido", cond([{ campo: "total", op: "!=", valor: 1 }]), "operador"],
        ["operador unicode", cond([{ campo: "total", op: "≥", valor: 1 }]), "operador"],
        ["operador ausente", cond([{ campo: "total", valor: 1 }]), "operador"],
        ["conector desconhecido", cond([{ campo: "total", op: ">", valor: 1 }, { conect: "XOR", campo: "sobra", op: "<", valor: 5 }]), "conector"],
        ["conector minúsculo", cond([{ campo: "total", op: ">", valor: 1 }, { conect: "e", campo: "sobra", op: "<", valor: 5 }]), "conector"],
        ["condicoes não é lista", cond({}), "condic"],
        ["condição não é objeto", cond([3]), "condição"],
        ["condição vazia (tipo condicao sem critério)", cond([]), "condição"],
        ["2ª condição inválida", cond([{ campo: "total", op: ">", valor: 1 }, { campo: "zzz", op: ">", valor: 1 }]), "condição 2"],
        ["composto: campo desconhecido", bloco([{ campo: "preco", op: ">", valor: 1 }]), "campo"],
        ["composto: operador desconhecido", bloco([{ campo: "total", op: "<>", valor: 1 }]), "operador"],
        ["composto: conector desconhecido", bloco([{ conect: "OR", campo: "total", op: ">", valor: 1 }]), "conector"],
        ["composto: condicoes não é lista", bloco("x"), "condic"],
        ["composto: valor numérico fora de faixa", bloco([{ campo: "total", op: ">", valor: 100000 }]), "faixa"],
      ];
      for (const [nome, regra, trecho] of ruins) {
        const { erro } = await salvar(c, { direcionamento_regras: [regra] }, base(antes));
        expect(erro?.code, nome).toBe("P0001");
        expect(erro?.message, nome).toContain("Regras de direcionamento inválidas");
        expect(erro?.message, nome).toContain(trecho);
      }
      expect(await linha(c)).toEqual(antes);
      // todos os 9 campos × 6 operadores × os 2 conectores valem; a forma plana do 'condicao' (params = a própria condição) também
      const todas = CAMPOS.filter((campo) => campo !== "eh_repeticao").flatMap((campo) => OPS.map((op, i) => ({ ...(i % 2 ? { conect: i % 4 === 1 ? "E" : "OU" } : {}), campo, op, valor: 1 })));
      const ok = await salvar(
        c,
        {
          direcionamento_regras: [
            cond(todas),
            bloco(todas),
            { tipo: "condicao", lojas: [a], params: { campo: "linha", op: "=", valor: "Verão" } },
            cond([{ campo: "total", op: ">", conect: null, valor: 1 }]),
          ],
        },
        base(antes),
      );
      expect(ok.erro).toBeNull();
    });
  });

  it("condição eh_repeticao (decisão do dono 08/dez): aceita {op '=', valor boolean} (condicao e blocos, com E/OU); recusa valor não-booleano, operador ≠ '=' e campo fora do catálogo", async () => {
    await withTx(async (c) => {
      const { a, b } = await lojas(c);
      await comoUsuario(c);
      const antes = await linha(c);
      const cond = (condicoes: unknown) => ({ tipo: "condicao", lojas: [a], params: { condicoes } });
      const bloco = (condicoes: unknown) => ({
        tipo: "blocos", lojas: [a], quantidade: { tipo: "proporcao", qtd: 1 }, limites: [], condicoes,
      });
      const SIM = { campo: "eh_repeticao", op: "=", valor: true };
      const NAO = { campo: "eh_repeticao", op: "=", valor: false };
      const ruins: Array<[string, any, string]> = [
        ["valor em texto", cond([{ ...SIM, valor: "sim" }]), "eh_repeticao"],
        ["valor numérico", cond([{ ...SIM, valor: 1 }]), "eh_repeticao"],
        ["valor ausente", cond([{ campo: "eh_repeticao", op: "=" }]), "eh_repeticao"],
        ["valor null", cond([{ ...SIM, valor: null }]), "eh_repeticao"],
        ["operador > ", cond([{ ...SIM, op: ">" }]), "eh_repeticao"],
        ["operador entre", cond([{ ...SIM, op: "entre", valor2: 2 }]), "eh_repeticao"],
        ["composto: valor em texto", bloco([{ ...SIM, valor: "nao" }]), "eh_repeticao"],
        ["campo fora do catálogo (grafia)", cond([{ campo: "e_repeticao", op: "=", valor: true }]), "fora do catálogo"],
        ["campo fora do catálogo (outro)", cond([{ campo: "eh_novo", op: "=", valor: true }]), "fora do catálogo"],
      ];
      for (const [nome, regra, trecho] of ruins) {
        const { erro } = await salvar(c, { direcionamento_regras: [regra] }, base(antes));
        expect(erro?.code, nome).toBe("P0001");
        expect(erro?.message, nome).toContain("Regras de direcionamento inválidas");
        expect(erro?.message, nome).toContain(trecho);
      }
      expect(await linha(c)).toEqual(antes);
      const ok = await salvar(
        c,
        {
          direcionamento_regras: [
            cond([SIM]),
            cond([NAO]),
            cond([SIM, { campo: "categoria", op: "=", valor: "Vestido", conect: "E" }, { ...NAO, conect: "OU" }]),
            bloco([SIM, { campo: "faixa_preco", op: "<", valor: 100, conect: "OU" }]),
            { tipo: "condicao", lojas: [b], params: NAO }, // forma plana
          ],
        },
        base(antes),
      );
      expect(ok.erro).toBeNull();
    });
  });

  it("direcionamento_leitura: valores válidos gravam; fora de {margem int 0..50, limiar 0..1, opcao4x bool} → P0001 'Parâmetros de leitura inválidos'", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const antes = await linha(c);
      const ruins: Array<[string, any]> = [
        ["margem 51", { margem: 51 }],
        ["margem -1", { margem: -1 }],
        ["margem decimal", { margem: 2.5 }],
        ["margem em texto", { margem: "3" }],
        ["margem null", { margem: null }],
        ["limiar 1.01", { limiar: 1.01 }],
        ["limiar negativo", { limiar: -0.01 }],
        ["limiar em texto", { limiar: "0.08" }],
        ["opcao4x em texto", { opcao4x: "sim" }],
        ["opcao4x numérico", { opcao4x: 1 }],
        ["chave desconhecida", { margem: 3, limite: 1 }],
        ["array", []],
        ["texto", "x"],
        ["null", null],
        ["número", 3],
      ];
      for (const [nome, v] of ruins) {
        const { erro } = await salvar(c, { direcionamento_leitura: v }, base(antes));
        expect(erro?.code, nome).toBe("P0001");
        expect(erro?.message, nome).toContain("Parâmetros de leitura inválidos");
      }
      expect(await linha(c)).toEqual(antes);
      const ok = await salvar(c, { direcionamento_leitura: { margem: 50, limiar: 1, opcao4x: false } }, base(antes));
      expect(ok.erro).toBeNull();
      expect((await linha(c)).direcionamento_leitura).toEqual({ margem: 50, limiar: 1, opcao4x: false });
      // margem 3.0 (inteiro escrito com casa) vale
      const ok2 = await salvar(c, { direcionamento_leitura: { margem: 3.0 } }, { direcionamento_leitura: { margem: 50, limiar: 1, opcao4x: false } });
      expect(ok2.erro).toBeNull();
    });
  });

  it("CAS por coluna: base velha → P0409 conflito_versao: config_loja (DETAIL = a coluna, ASCII); base convergida passa; uma coluna não conflita com a outra", async () => {
    await withTx(async (c) => {
      const { a, b } = await lojas(c);
      await comoUsuario(c);
      const carregado = await linha(c); // regras [] / leitura {}
      // outra pessoa mudou as DUAS colunas depois da minha carga
      const deles = [{ tipo: "minimo", lojas: [b], params: { min: 4 } }];
      await c.query("UPDATE public.tenant_config SET direcionamento_regras = $2::jsonb, direcionamento_leitura = $3::jsonb WHERE tenant_id = $1", [
        T, JSON.stringify(deles), JSON.stringify({ margem: 2 }),
      ]);
      const servidor = await linha(c);
      const minhas = [{ tipo: "minimo", lojas: [a], params: { min: 8 } }];

      const c1 = await salvar(c, { direcionamento_regras: minhas }, base(carregado));
      expect(c1.erro?.code).toBe("P0409");
      expect(c1.erro?.message).toBe("conflito_versao: config_loja");
      expect(c1.erro?.detail).toBe("direcionamento_regras");
      expect(SO_ASCII.test(c1.erro!.detail!) && SO_ASCII.test(c1.erro!.message)).toBe(true);

      const c2 = await salvar(c, { direcionamento_leitura: { margem: 3 } }, base(carregado));
      expect(c2.erro?.code).toBe("P0409");
      expect(c2.erro?.detail).toBe("direcionamento_leitura");

      const c3 = await salvar(c, { direcionamento_regras: minhas, direcionamento_leitura: { margem: 3 } }, base(carregado));
      expect(c3.erro?.code).toBe("P0409");
      expect(c3.erro?.detail?.split(",").sort()).toEqual(["direcionamento_leitura", "direcionamento_regras"]);
      expect(await linha(c)).toEqual(servidor); // nada gravado nos 3

      // conflito só numa coluna não trava a outra quando só a OUTRA é enviada (CAS é POR COLUNA)
      const soUma = await salvar(c, { direcionamento_regras: minhas }, { direcionamento_regras: deles });
      expect(soUma.erro).toBeNull();
      // convergido: o servidor já tem o valor que eu ia gravar → passa mesmo com a base velha
      const conv = await salvar(c, { direcionamento_regras: minhas }, base(carregado));
      expect(conv.erro).toBeNull();
      // a validação roda ANTES do CAS: valor inválido com base velha dá P0001 (não P0409)
      const inv = await salvar(c, { direcionamento_leitura: { margem: 99 } }, base(carregado));
      expect(inv.erro?.code).toBe("P0001");
    });
  });

  it("base ausente da coluna → P0001 'Falta o valor carregado'; coluna fora da lista branca continua recusada", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const l = await linha(c);
      const sem = await salvar(c, { direcionamento_leitura: { margem: 3 } }, {});
      expect(sem.erro?.code).toBe("P0001");
      expect(sem.erro?.message).toContain("Falta o valor carregado");
      expect(sem.erro?.message).toContain("direcionamento_leitura");
      const fora = await salvar(c, { direcionamento_regras_x: [] }, { direcionamento_regras_x: null });
      expect(fora.erro?.code).toBe("P0001");
      expect(await linha(c)).toEqual(l);
    });
  });

  it("multi-tenant: loja de outra loja é recusada nos DOIS sentidos; salvar uma loja não toca a config das outras; _tenant_id alheio não passa", async () => {
    await withTx(async (c) => {
      const { a, b, outra, outraTenant } = await lojas(c);
      const outrasAntes = (await c.query("SELECT to_jsonb(tc) AS j FROM public.tenant_config tc WHERE tc.tenant_id <> $1 ORDER BY tc.tenant_id", [T])).rows.map((r) => r.j);
      expect(outrasAntes.length).toBeGreaterThan(0);
      await comoUsuario(c);
      const antes = await linha(c);

      // (1) Loja Teste (super admin): a loja do Direcionamento de OUTRA loja não serve, nem sozinha nem junto das minhas
      const r1 = await salvar(c, { direcionamento_regras: [{ tipo: "minimo", lojas: [a, outra], params: { min: 8 } }] }, base(antes));
      expect(r1.erro?.code).toBe("P0001");
      expect(r1.erro?.message).toContain("Regras de direcionamento inválidas");

      // (2) o JWT amarra a loja: chamar com o _tenant_id de OUTRA loja não passa (nada é gravado lá)
      const r2 = await salvar(c, { direcionamento_leitura: { margem: 3 } }, { direcionamento_leitura: {} }, outraTenant);
      expect(r2.erro?.code).toBe("P0001");
      expect(r2.erro?.message).toContain("loja ativa mudou");

      // (3) gravação válida na Loja Teste: só a SUA linha muda, as outras ficam byte a byte
      const ok = await salvar(c, { direcionamento_regras: [{ tipo: "minimo", lojas: [a, b], params: { min: 8 } }], direcionamento_leitura: { margem: 4 } }, base(antes));
      expect(ok.erro).toBeNull();
      expect((await linha(c)).direcionamento_leitura).toEqual({ margem: 4 });
      const outrasDepois = (await c.query("SELECT to_jsonb(tc) AS j FROM public.tenant_config tc WHERE tc.tenant_id <> $1 ORDER BY tc.tenant_id", [T])).rows.map((r) => r.j);
      expect(outrasDepois).toEqual(outrasAntes);

      // (4) o OUTRO sentido, com um admin DA OUTRA loja (não super): a loja da Loja Teste (a) não vale na config dele; as próprias valem
      const adm = await c.query(
        `SELECT u.id, u.tenant_id FROM public.users u
          WHERE EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id AND r.role = 'tenant_admin')
            AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id AND r.role = 'super_admin')
            AND u.tenant_id <> $1 ORDER BY u.id LIMIT 1`,
        [T],
      );
      expect(adm.rows.length, "a cópia precisa de um tenant_admin (não super) de outra loja").toBe(1);
      const { id: admId, tenant_id: admTenant } = adm.rows[0] as { id: string; tenant_id: string };
      const proprias = (await c.query("SELECT id FROM public.lojas_direcionamento WHERE tenant_id = $1 ORDER BY created_at, id LIMIT 2", [admTenant])).rows.map((r) => r.id as string);
      expect(proprias.length).toBeGreaterThan(0);
      await comoUsuario(c, admId);
      const dele = await linha(c, admTenant);
      const r4 = await salvar(c, { direcionamento_regras: [{ tipo: "minimo", lojas: [a], params: { min: 8 } }] }, base(dele), admTenant);
      expect(r4.erro?.code).toBe("P0001");
      expect(r4.erro?.message).toContain("Regras de direcionamento inválidas");
      const r5 = await salvar(c, { direcionamento_regras: [{ tipo: "minimo", lojas: proprias, params: { min: 8 } }] }, base(dele), admTenant);
      expect(r5.erro).toBeNull();
      expect((await linha(c, admTenant)).direcionamento_regras).toEqual([{ tipo: "minimo", lojas: proprias, params: { min: 8 } }]);
      // ... e a Loja Teste continua como estava depois do passo (3)
      expect((await linha(c, T)).direcionamento_leitura).toEqual({ margem: 4 });
    });
  });

  it("salvar OUTRA coluna não toca nem valida as 2 do Direcionamento (e dado cru inválido legado não derruba)", async () => {
    await withTx(async (c) => {
      const { a } = await lojas(c);
      await comoUsuario(c);
      await c.query("UPDATE public.tenant_config SET direcionamento_regras = $2::jsonb WHERE tenant_id = $1", [T, JSON.stringify([{ tipo: "legado_morto", lojas: [], params: {} }])]);
      const l = await linha(c);
      const r = await salvar(c, { markup_modo: l.markup_modo }, { markup_modo: l.markup_modo });
      expect(r.erro).toBeNull();
      expect((await linha(c)).direcionamento_regras).toEqual([{ tipo: "legado_morto", lojas: [], params: {} }]);
      void a;
    });
  });
});
