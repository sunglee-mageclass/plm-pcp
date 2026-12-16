// Integração pai por cor — T1 (banco): migration `20261231300000_integracao_pai_cor_schema` (colunas `variante_key`/`tamanho_key`, CHECK do tipo com 'pai', índice único
// parcial do pai, helper `public._sku_config_sem_tamanho(jsonb)`) + o anti-drift SQL × TS do "SKU do PAI" (= Formato do SKU completo MENOS só a parte `tamanho`).
//   • o helper SQL roda os MESMOS casos de tests/fixtures/sku-ate-cor-casos.ts que o `formatoAteCor` TS (tests/unit/sku-ate-cor-formato.test.ts), com `toEqual` no `esperado` CRU;
//   • e é IDÊNTICO ao bloco "SKU ate a cor (nivel 2)" do Exportar VIVO (`_exportar_produtos_core`): o bloco é extraído do texto da função no banco e executado, não reproduzido à mão.
// Cada caso em transação revertida (withTx), SÓ na cópia local: a ida/inversos entram DENTRO da txn (mig-txn/paicor-helpers, nunca \i). Funciona nos 2 estados da cópia (com ou sem
// a migration aplicada de verdade, e sob `PAICOR_TXN=1`): os casos que precisam do "antes" (helper ausente, CHECK de 2 valores) o fabricam com o `_down` + o `_down_drop` na própria txn.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { aplicaPaiCor, paiCorViva, voltaPaiCorSePreciso, PAICOR_HELPER, PAICOR_MD5 } from "./paicor-helpers";
import { CASOS_SKU_PAI, CASOS_SKU_SEM_TAMANHO } from "../fixtures/sku-ate-cor-casos";
import { formatoAteCor } from "../../src/lib/import/fotos-cor/catalogo";
import { normalizarSkuConfig, resolverSku, SKU_PARTES, type SkuConfig, type SkuParte } from "../../src/lib/sku-montar";

const RODA = hasDb && ehBancoLocal();
const MIG = "supabase/migrations/20261231300000_integracao_pai_cor_schema.sql";
const DOWN = "supabase/rollback/20261231300000_integracao_pai_cor_schema_down.sql";
const DROP = "supabase/rollback/20261231300000_integracao_pai_cor_schema_down_drop.sql";
const SIG_EXPORTAR = "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)";

const CHECK_2 = "CHECK ((tipo = ANY (ARRAY['produto'::text, 'variante'::text])))";
const CHECK_3 = "CHECK ((tipo = ANY (ARRAY['produto'::text, 'pai'::text, 'variante'::text])))";
const IDX = "integracao_linhas_pai_unico";
const IDX_DEF = "CREATE UNIQUE INDEX integracao_linhas_pai_unico ON public.integracao_linhas USING btree (modelo_id, variante_key) WHERE (tipo = 'pai'::text)";
const ACL_HELPER = ["postgres=X/postgres", "service_role=X/postgres"];

const json = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));

/** aplicarArquivo que devolve "PASSOU" ou "<code> <message>" (o aplicarArquivo já volta ao savepoint dele); zera as travas que o arquivo deixou na txn. */
async function aplica(c: Client, rel: string): Promise<string> {
  try {
    await aplicarArquivo(c, rel);
    return "PASSOU";
  } catch (e) {
    const er = e as { code?: string; message?: string };
    return `${er.code} ${er.message}`;
  } finally {
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
  }
}

/** Roda `sql` num SAVEPOINT; erro volta ao savepoint (a txn segue usável). */
async function tenta(c: Client, sql: string, params: unknown[] = []): Promise<{ ok: true } | { ok: false; code: string; msg: string; constraint?: string }> {
  await c.query("SAVEPOINT paicor_t");
  try {
    await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT paicor_t");
    return { ok: true };
  } catch (e) {
    const er = e as { code?: string; message?: string; constraint?: string };
    await c.query("ROLLBACK TO SAVEPOINT paicor_t");
    await c.query("RELEASE SAVEPOINT paicor_t");
    return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? ""), constraint: er.constraint };
  }
}

async function helperExiste(c: Client): Promise<boolean> {
  return (await um<{ v: boolean }>(c, "SELECT to_regprocedure($1) IS NOT NULL AS v", [PAICOR_HELPER])).v;
}
async function md5Helper(c: Client): Promise<string | null> {
  return (await um<{ v: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS v", [PAICOR_HELPER])).v;
}
async function defCheck(c: Client): Promise<string | null> {
  return (
    await um<{ d: string | null }>(c, "SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = 'public.integracao_linhas'::regclass AND conname = 'integracao_linhas_tipo_chk'")
  )?.d ?? null;
}
async function defIdx(c: Client): Promise<string | null> {
  return (await um<{ d: string | null }>(c, `SELECT (SELECT pg_get_indexdef(i.indexrelid) FROM pg_index i WHERE i.indexrelid = to_regclass('public.${IDX}')) AS d`)).d;
}
async function colunas(c: Client): Promise<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null }[]> {
  return (
    await c.query(
      `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'integracao_linhas' AND column_name IN ('variante_key', 'tamanho_key') ORDER BY column_name`,
    )
  ).rows;
}

/** Deixa a txn no estado "ANTES" da migration, qualquer que seja o estado da cópia: `_down` (LIFO, só o que está vivo) e o `_down_drop` (colunas/índice/helper). */
async function estadoAntes(c: Client): Promise<void> {
  await voltaPaiCorSePreciso(c);
  if ((await paiCorViva(c, "300000")) || (await helperExiste(c)) || (await colunas(c)).length > 0 || (await defIdx(c))) {
    const r = await aplica(c, DROP);
    if (r !== "PASSOU") throw new Error(`estadoAntes: o _down_drop não passou (${r})`);
  }
  expect(await helperExiste(c)).toBe(false);
  expect(await colunas(c)).toEqual([]);
  expect(await defIdx(c)).toBeNull();
  expect(await defCheck(c)).toBe(CHECK_2);
}

/** Uma linha à mão em `integracao_linhas` (como postgres): o card e a loja vêm de qualquer `modelos` da cópia. */
async function linhaAMao(c: Client, tipo: string, ordem: number, extra: { variante_key?: string | null; tamanho_key?: string | null; modelo?: { id: string; tenant_id: string } } = {}) {
  const m = extra.modelo ?? (await um<{ id: string; tenant_id: string }>(c, "SELECT id, tenant_id FROM public.modelos ORDER BY id LIMIT 1"));
  await c.query(
    `INSERT INTO public.integracao_linhas (tenant_id, loja_nome, modelo_id, tipo, ordem, nome, variante_key, tamanho_key) VALUES ($1, 'Loja', $2, $3, $4, 'x', $5, $6)`,
    [m.tenant_id, m.id, tipo, ordem, extra.variante_key ?? null, extra.tamanho_key ?? null],
  );
  return m;
}

const VK_A = "11111111-1111-1111-1111-111111111111";
const VK_B = "22222222-2222-2222-2222-222222222222";

/** Toda ordem de todo subconjunto das 4 partes (65 formatos, de [] a 4!), com separadores em TODOS os pares vizinhos ou só em pares alternados, com e sem `cor_no_nome`. */
function formatosCanonicos(): SkuConfig[] {
  const perms = (xs: readonly SkuParte[]): SkuParte[][] => (xs.length <= 1 ? [[...xs]] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])));
  const subconjuntos: SkuParte[][] = [];
  for (let m = 1; m < 1 << SKU_PARTES.length; m++) subconjuntos.push(SKU_PARTES.filter((_, i) => m & (1 << i)));
  const seps = ["-", ".", "_", "/", "--", "./", "-_"];
  const out: SkuConfig[] = [];
  for (const sub of subconjuntos) {
    for (const partes of perms(sub)) {
      for (const modo of ["todos", "alternados"] as const) {
        const separadores: Record<string, string> = {};
        for (let i = 1; i < partes.length; i++) {
          if (modo === "alternados" && i % 2 === 0) continue;
          separadores[`${partes[i - 1]}|${partes[i]}`] = seps[(i + partes.length + sub.length) % seps.length];
        }
        out.push({ partes, separadores });
        if (modo === "todos") out.push({ partes, separadores, cor_no_nome: partes.includes("cor_apelido") ? "cor_apelido" : "cor_base" });
      }
    }
  }
  return out;
}

describe.skipIf(!RODA)("Integração pai por cor T1 — helper _sku_config_sem_tamanho: SQL × TS (tests/fixtures/sku-ate-cor-casos.ts)", () => {
  it.each(CASOS_SKU_SEM_TAMANHO)("SQL $nome", async (c) => {
    await withTx(async (cl) => {
      await aplicaPaiCor(cl, "300000");
      const r = await um<{ v: unknown }>(cl, "SELECT public._sku_config_sem_tamanho($1::jsonb) AS v", [json(c.cfg)]);
      expect(r.v).toEqual(c.esperado);
    });
  });

  it.each(CASOS_SKU_PAI)("pai: _sku_resolver(helper(cfg)) = SKU esperado — $nome", async (c) => {
    await withTx(async (cl) => {
      await aplicaPaiCor(cl, "300000");
      const r = await um<{ sku: string | null }>(
        cl,
        // 5º argumento NULL (sem tamanho) e 7º NULL (sem siglas de tamanho): a MESMA chamada do Exportar nível 2 e do retrato do pai
        `SELECT public._sku_resolver(public._sku_config_sem_tamanho($1::jsonb), $2, $3::jsonb, $4::jsonb, NULL, $5, NULL) ->> 'sku' AS sku`,
        [json(c.cfg), c.ref, json(c.cor), json(c.apelido), c.tipo],
      );
      expect(r.sku).toBe(c.esperadoSku);
    });
  });

  it("exaustivo: TODA ordem de TODO subconjunto das 4 partes (formato canônico, com/sem separadores): helper SQL = formatoAteCor TS, e o SKU do pai SQL = resolverSku TS", async () => {
    const formatos = formatosCanonicos();
    expect(formatos.length).toBeGreaterThan(150);
    await withTx(async (c) => {
      await aplicaPaiCor(c, "300000");
      const cor = { id: "c1", nome: "Preto", sigla: "PR" };
      const apelido = { id: "a1", nome: "Natural", sigla: "NT" };
      for (const cfg of formatos) {
        const n = normalizarSkuConfig(cfg);
        expect(n.ok && n.valor, `canônico: ${JSON.stringify(cfg)}`).toEqual(cfg); // o normalizador não muda a entrada
        const ts = formatoAteCor(cfg);
        const r = await um<{ h: unknown; sku: string | null }>(
          c,
          `SELECT public._sku_config_sem_tamanho($1::jsonb) AS h,
                  public._sku_resolver(public._sku_config_sem_tamanho($1::jsonb), 'VESU0012', $2::jsonb, $3::jsonb, NULL, 'letra', NULL) ->> 'sku' AS sku`,
          [JSON.stringify(cfg), JSON.stringify(cor), JSON.stringify(apelido)],
        );
        expect(r.h, JSON.stringify(cfg)).toEqual(ts);
        // `partes` vazio (formato só com o tamanho) = "sem formato": o TS devolve "" (sku null) como o SQL
        const sku = resolverSku({ cfg: ts, ref: "VESU0012", cor, apelido, tamanhoKey: "", tipo: "letra", tamanhosSku: null }).sku;
        expect(r.sku, JSON.stringify(cfg)).toBe(sku);
      }
    });
  });

  it("helper = Exportar nível 2 VIVO: o bloco 'SKU ate a cor' de _exportar_produtos_core, extraído do texto no banco, dá o MESMO formato (fixtures + o sku_config de toda loja da cópia)", async () => {
    await withTx(async (c) => {
      await aplicaPaiCor(c, "300000");
      const fn = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG_EXPORTAR])).d;
      const ancora = "  IF v_n2 AND v_tem_ref THEN\n    SELECT tc.sku_config INTO v_cfg FROM public.tenant_config tc WHERE tc.tenant_id = _tenant;";
      const ini = fn.indexOf(ancora);
      const fim = fn.indexOf("\n  -- custo: UMA chamada", ini);
      expect(ini, "âncora do bloco 'SKU ate a cor' sumiu de _exportar_produtos_core: o Exportar mudou — releia o bloco e este teste").toBeGreaterThan(0);
      expect(fim, "fim do bloco 'SKU ate a cor' não achado").toBeGreaterThan(ini);
      const leitura = "SELECT tc.sku_config INTO v_cfg FROM public.tenant_config tc WHERE tc.tenant_id = _tenant;";
      const bloco = fn.slice(ini, fim).replace(leitura, "v_cfg := nullif(current_setting('app.paicor_cfg_in', true), '')::jsonb;");
      expect(bloco).not.toContain(leitura);
      const exportar = `DO $paicor$
        DECLARE
          _tenant uuid := NULL; v_n2 boolean := true; v_tem_ref boolean := true;
          v_cfg jsonb; v_cfg2 jsonb; v_partes text[]; v_pos integer; v_sep jsonb; v_sep_dep text;
        BEGIN
        ${bloco}
          PERFORM set_config('app.paicor_cfg_out', coalesce(v_cfg2::text, '<SQLNULL>'), true);
        END
        $paicor$`;
      const doExportar = async (cfg: unknown): Promise<unknown> => {
        await c.query("SELECT set_config('app.paicor_cfg_in', $1, true)", [json(cfg) ?? ""]);
        await c.query(exportar);
        const out = (await um<{ v: string }>(c, "SELECT current_setting('app.paicor_cfg_out') AS v")).v;
        return out === "<SQLNULL>" ? null : JSON.parse(out);
      };
      const doHelper = async (cfg: unknown): Promise<unknown> => (await um<{ v: unknown }>(c, "SELECT public._sku_config_sem_tamanho($1::jsonb) AS v", [json(cfg)])).v;

      const lojas = (await c.query("SELECT tenant_id, sku_config FROM public.tenant_config")).rows as { tenant_id: string; sku_config: unknown }[];
      expect(lojas.filter((l) => l.sku_config !== null && Array.isArray((l.sku_config as { partes?: unknown }).partes)).length).toBeGreaterThan(0);
      const entradas: [string, unknown][] = [
        ...CASOS_SKU_SEM_TAMANHO.map((x) => [`fixture ${x.nome}`, x.cfg] as [string, unknown]),
        ...lojas.map((l) => [`loja ${l.tenant_id}`, l.sku_config] as [string, unknown]),
        ["NULL", null],
      ];
      for (const [nome, cfg] of entradas) {
        expect(await doHelper(cfg), nome).toEqual(await doExportar(cfg));
      }
    });
  });

  it("STRICT: NULL -> NULL; JSON null, objeto sem partes, partes que não é array: devolve igual", async () => {
    await withTx(async (c) => {
      await aplicaPaiCor(c, "300000");
      expect((await um<{ s: boolean; p: string }>(c, "SELECT proisstrict AS s, prokind::text AS p FROM pg_proc WHERE oid = to_regprocedure($1)", [PAICOR_HELPER])).s).toBe(true);
      expect((await um<{ v: unknown }>(c, "SELECT public._sku_config_sem_tamanho(NULL::jsonb) AS v")).v).toBeNull();
      for (const cfg of ["null", "[]", '"x"', "7", '{"partes": "tamanho"}', '{"partes": 5, "separadores": []}', "{}", '{"partes": {"a": "tamanho"}}']) {
        expect((await um<{ v: unknown }>(c, "SELECT public._sku_config_sem_tamanho($1::jsonb) AS v", [cfg])).v, cfg).toEqual(JSON.parse(cfg));
      }
      // `separadores` que não é objeto: o Exportar o trata como {} (e o helper também)
      expect((await um<{ v: unknown }>(c, `SELECT public._sku_config_sem_tamanho('{"partes": ["ref","tamanho","cor_base"], "separadores": []}'::jsonb) AS v`)).v).toEqual({
        partes: ["ref", "cor_base"],
        separadores: {},
      });
    });
  });

  it("ACL e atributos: SQL IMMUTABLE STRICT INVOKER, search_path=public, sem EXECUTE para PUBLIC/anon/authenticated, só service_role", async () => {
    await withTx(async (c) => {
      await aplicaPaiCor(c, "300000");
      const p = await um<{ lang: string; vol: string; strict: boolean; secdef: boolean; ret: string; cfg: string[]; acl: string[]; n: number }>(
        c,
        `SELECT l.lanname AS lang, p.provolatile::text AS vol, p.proisstrict AS strict, p.prosecdef AS secdef, p.prorettype::regtype::text AS ret, p.proconfig AS cfg,
                (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) AS acl,
                (SELECT count(*)::int FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND q.proname = '_sku_config_sem_tamanho') AS n
           FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure($1)`,
        [PAICOR_HELPER],
      );
      expect(p).toEqual({ lang: "sql", vol: "i", strict: true, secdef: false, ret: "jsonb", cfg: ["search_path=public"], acl: ACL_HELPER, n: 1 });
      const t = await um<{ anon: boolean; auth: boolean; svc: boolean; publico: number }>(
        c,
        `SELECT has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon, has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth,
                has_function_privilege('service_role', to_regprocedure($1), 'EXECUTE') AS svc,
                (SELECT count(*)::int FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure($1) AND x.grantee = 0) AS publico`,
        [PAICOR_HELPER],
      );
      expect(t).toEqual({ anon: false, auth: false, svc: true, publico: 0 });
    });
  });
});

describe.skipIf(!RODA)("Integração pai por cor T1 — schema da migration 20261231300000", () => {
  it("colunas variante_key uuid / tamanho_key text nullable sem default; CHECK com os 3 valores; índice parcial do pai com a definição esperada; md5 do helper = o registrado", async () => {
    await withTx(async (c) => {
      await aplicaPaiCor(c, "300000");
      expect(await colunas(c)).toEqual([
        { column_name: "tamanho_key", data_type: "text", is_nullable: "YES", column_default: null },
        { column_name: "variante_key", data_type: "uuid", is_nullable: "YES", column_default: null },
      ]);
      expect(await defCheck(c)).toBe(CHECK_3);
      expect(await defIdx(c)).toBe(IDX_DEF);
      expect(
        (await um<{ v: boolean }>(c, `SELECT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid = to_regclass('public.${IDX}') AND indrelid = 'public.integracao_linhas'::regclass AND indisunique AND indisvalid AND indisready) AS v`)).v,
      ).toBe(true);
      expect(await md5Helper(c)).toBe(PAICOR_MD5["300000"][PAICOR_HELPER].depois);
      // os objetos de antes seguem: o índice do produto e a UNIQUE (modelo_id, ordem)
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'integracao_linhas' AND indexname IN ('integracao_linhas_produto_unico', 'integracao_linhas_modelo_ordem_key')")).n).toBe(2);
    });
  });

  it("comportamento: 'pai' passa no CHECK, outro tipo não; 1 pai por (card, cor) = 23505 no índice; a mesma cor em outro card, pais de outras cores, variantes e produto NÃO colidem; o índice é parcial", async () => {
    await withTx(async (c) => {
      await aplicaPaiCor(c, "300000");
      const [m1, m2] = (await c.query("SELECT id, tenant_id FROM public.modelos ORDER BY id LIMIT 2")).rows as { id: string; tenant_id: string }[];
      await linhaAMao(c, "produto", 0, { modelo: m1 });
      await linhaAMao(c, "pai", 1, { modelo: m1, variante_key: VK_A });
      const dup = await tenta(c, `INSERT INTO public.integracao_linhas (tenant_id, loja_nome, modelo_id, tipo, ordem, variante_key) VALUES ($1, 'Loja', $2, 'pai', 50, $3)`, [m1.tenant_id, m1.id, VK_A]);
      expect(dup.ok ? "PASSOU" : `${dup.code} ${dup.constraint}`).toBe(`23505 ${IDX}`);
      // outra cor no mesmo card / a mesma cor em outro card / filhas da cor com a mesma variante_key (várias por tamanho) / 'variante' sem chave (legado): passam
      await linhaAMao(c, "pai", 2, { modelo: m1, variante_key: VK_B });
      await linhaAMao(c, "pai", 1, { modelo: m2, variante_key: VK_A });
      await linhaAMao(c, "variante", 3, { modelo: m1, variante_key: VK_A, tamanho_key: "P" });
      await linhaAMao(c, "variante", 4, { modelo: m1, variante_key: VK_A, tamanho_key: "M" });
      await linhaAMao(c, "variante", 5, { modelo: m1 });
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.integracao_linhas WHERE modelo_id = $1", [m1.id])).n).toBe(6);
      // o CHECK segue fechado para qualquer outro tipo
      const ruim = await tenta(c, `INSERT INTO public.integracao_linhas (tenant_id, loja_nome, modelo_id, tipo, ordem) VALUES ($1, 'Loja', $2, 'pais', 60)`, [m1.tenant_id, m1.id]);
      expect(ruim.ok ? "PASSOU" : `${ruim.code} ${ruim.constraint}`).toBe("23514 integracao_linhas_tipo_chk");
    });
  });

  it("idempotente: aplicar a ida 2x deixa o mesmo md5, o mesmo CHECK, o mesmo índice, as mesmas colunas (e nada de erro)", async () => {
    await withTx(async (c) => {
      await aplicaPaiCor(c, "300000");
      const antes = { md5: await md5Helper(c), chk: await defCheck(c), idx: await defIdx(c), cols: await colunas(c) };
      expect(await aplica(c, MIG)).toBe("PASSOU");
      expect(await aplica(c, MIG)).toBe("PASSOU");
      expect({ md5: await md5Helper(c), chk: await defCheck(c), idx: await defIdx(c), cols: await colunas(c) }).toEqual(antes);
      expect(await paiCorViva(c, "300000")).toBe(true);
    });
  });

  it("ida a partir do 'antes' real (helper ausente, CHECK de 2 valores): cria tudo; depois do _down a ida volta a valer (a sentinela 'viva' olha o CHECK, não só o helper)", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      expect(await paiCorViva(c, "300000")).toBe(false);
      expect(await aplica(c, MIG)).toBe("PASSOU");
      expect(await paiCorViva(c, "300000")).toBe(true);
      expect(await defCheck(c)).toBe(CHECK_3);
      // `_down`: só o CHECK volta; helper/colunas/índice ficam inertes — e a migration NÃO está mais "viva"
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      expect(await defCheck(c)).toBe(CHECK_2);
      expect(await helperExiste(c)).toBe(true);
      expect((await colunas(c)).length).toBe(2);
      expect(await defIdx(c)).toBe(IDX_DEF);
      expect(await paiCorViva(c, "300000")).toBe(false);
      // `aplicaPaiCor` a repõe (o CHECK volta aos 3 valores)
      await aplicaPaiCor(c, "300000");
      expect(await paiCorViva(c, "300000")).toBe(true);
      expect(await defCheck(c)).toBe(CHECK_3);
    });
  });

  it("guardas da ida: CHECK com definição inesperada / helper com outro texto / índice homônimo com outra definição / coluna com outro tipo = P0001 e nada muda", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      // CHECK que não é nem o de 2 nem o de 3 valores
      await c.query("ALTER TABLE public.integracao_linhas DROP CONSTRAINT integracao_linhas_tipo_chk, ADD CONSTRAINT integracao_linhas_tipo_chk CHECK (tipo IN ('produto', 'variante', 'outro'))");
      let r = await aplica(c, MIG);
      expect(r).toMatch(/^P0001 paicor1_chk: definicao inesperada/);
      expect(await helperExiste(c)).toBe(false);
      expect(await colunas(c)).toEqual([]);
      await c.query("ALTER TABLE public.integracao_linhas DROP CONSTRAINT integracao_linhas_tipo_chk, ADD CONSTRAINT integracao_linhas_tipo_chk CHECK (tipo IN ('produto', 'variante'))");
      expect(await defCheck(c)).toBe(CHECK_2);
      // helper com o mesmo nome e outro texto
      await c.query("CREATE FUNCTION public._sku_config_sem_tamanho(_cfg jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS 'SELECT _cfg'");
      r = await aplica(c, MIG);
      expect(r).toMatch(/^P0001 paicor1_fn: /);
      expect(await colunas(c)).toEqual([]);
      await c.query("DROP FUNCTION public._sku_config_sem_tamanho(jsonb)");
      // índice homônimo com outra definição
      await c.query(`CREATE INDEX ${IDX} ON public.integracao_linhas (modelo_id)`);
      r = await aplica(c, MIG);
      expect(r).toMatch(/^P0001 paicor1_idx: /);
      expect(await helperExiste(c)).toBe(false);
      await c.query(`DROP INDEX public.${IDX}`);
      // coluna homônima com outro tipo
      await c.query("ALTER TABLE public.integracao_linhas ADD COLUMN variante_key text");
      r = await aplica(c, MIG);
      expect(r).toMatch(/^P0001 paicor1_col: /);
      expect(await helperExiste(c)).toBe(false);
      await c.query("ALTER TABLE public.integracao_linhas DROP COLUMN variante_key");
      // tudo limpo de novo: a ida passa
      expect(await aplica(c, MIG)).toBe("PASSOU");
      expect(await paiCorViva(c, "300000")).toBe(true);
    });
  });

  it("travas: a ida (e o _down) só tomam trava em integracao_linhas e nos índices dela; nada em outra tabela de public nem em auth/storage/realtime", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const travas = async () =>
        new Set(
          (
            await c.query(
              `SELECT n.nspname || '.' || c.relname || ':' || l.mode AS t FROM pg_locks l JOIN pg_class c ON c.oid = l.relation JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation' AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')`,
            )
          ).rows.map((r) => r.t as string),
        );
      const novas = (a: Set<string>, b: Set<string>) => [...b].filter((x) => !a.has(x));
      const permitida = (t: string) => /^public\.(integracao_linhas|integracao_linhas_[a-z_]+|idx_integracao_linhas_tenant):/.test(t);
      const a0 = await travas();
      expect(await aplica(c, MIG)).toBe("PASSOU");
      const a1 = await travas();
      const naIda = novas(a0, a1);
      expect(naIda.filter((t) => !permitida(t)), `a ida tocou outra tabela: ${naIda.join(", ")}`).toEqual([]);
      // ABSOLUTO (não a diferença): sob PAICOR_TXN=1 o gancho já a tomou antes do `estadoAntes`
      expect(a1.has("public.integracao_linhas:AccessExclusiveLock"), "a ida toma AccessExclusive em integracao_linhas").toBe(true);
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      const a2 = await travas();
      expect(novas(a1, a2).filter((t) => !permitida(t))).toEqual([]);
    });
  });
});

describe.skipIf(!RODA)("Integração pai por cor T1 — inversos (_down e _down_drop)", () => {
  it("_down: RECUSA com 1 linha 'pai' (paicor_down, nada muda); sem pai o CHECK volta a 2 valores e colunas/índice/helper FICAM; idempotente", async () => {
    await withTx(async (c) => {
      await aplicaPaiCor(c, "300000");
      await voltaPaiCorSePreciso(c, "300000"); // só o que vem DEPOIS da 300000 (T2/T3), se existir
      const m = await linhaAMao(c, "pai", 1, { variante_key: VK_A });
      const r = await aplica(c, DOWN);
      expect(r).toMatch(/^P0001 paicor_down: 1 linhas pai vivas/);
      expect(await defCheck(c)).toBe(CHECK_3);
      // a linha de variante (com chave) não conta como pai; sem o pai o _down passa
      await linhaAMao(c, "variante", 2, { modelo: m, variante_key: VK_A, tamanho_key: "P" });
      await c.query("DELETE FROM public.integracao_linhas WHERE tipo = 'pai'");
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      expect(await defCheck(c)).toBe(CHECK_2);
      expect(await helperExiste(c)).toBe(true);
      expect(await md5Helper(c)).toBe(PAICOR_MD5["300000"][PAICOR_HELPER].depois);
      expect((await colunas(c)).length).toBe(2);
      expect(await defIdx(c)).toBe(IDX_DEF);
      // 2x = o mesmo; e o CHECK de 2 valores volta a recusar 'pai'
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      const ruim = await tenta(c, `INSERT INTO public.integracao_linhas (tenant_id, loja_nome, modelo_id, tipo, ordem) VALUES ($1, 'Loja', $2, 'pai', 77)`, [m.tenant_id, m.id]);
      expect(ruim.ok ? "PASSOU" : `${ruim.code} ${ruim.constraint}`).toBe("23514 integracao_linhas_tipo_chk");
    });
  });

  it("_down: guarda — helper com outro texto ou CHECK inesperado = P0001 paicor_down (nada muda)", async () => {
    await withTx(async (c) => {
      await aplicaPaiCor(c, "300000");
      await voltaPaiCorSePreciso(c, "300000");
      await c.query("CREATE OR REPLACE FUNCTION public._sku_config_sem_tamanho(_cfg jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT SET search_path TO 'public' AS 'SELECT _cfg'");
      expect(await aplica(c, DOWN)).toMatch(/^P0001 paicor_down: /);
      expect(await defCheck(c)).toBe(CHECK_3);
    });
    await withTx(async (c) => {
      await aplicaPaiCor(c, "300000");
      await voltaPaiCorSePreciso(c, "300000");
      await c.query("ALTER TABLE public.integracao_linhas DROP CONSTRAINT integracao_linhas_tipo_chk, ADD CONSTRAINT integracao_linhas_tipo_chk CHECK (tipo IN ('produto', 'variante', 'outro'))");
      expect(await aplica(c, DOWN)).toMatch(/^P0001 paicor_down: /);
    });
  });

  it("_down_drop: depois do _down some o índice, as colunas e o helper; recusa antes do _down (CHECK com 3 valores), com linha 'pai', com função citando o helper e com dado nas colunas sem a confirmação", async () => {
    await withTx(async (c) => {
      await aplicaPaiCor(c, "300000");
      await voltaPaiCorSePreciso(c, "300000");
      // 1) antes do _down: o CHECK ainda tem 'pai'
      expect(await aplica(c, DROP)).toMatch(/^P0001 paicor_down_drop: /);
      expect(await helperExiste(c)).toBe(true);
      // 2) o _down roda, mas sobra uma linha 'pai' (cinto: só dá para existir com o CHECK adulterado, aqui NOT VALID): recusa a contagem
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      await c.query("ALTER TABLE public.integracao_linhas DROP CONSTRAINT integracao_linhas_tipo_chk");
      await linhaAMao(c, "pai", 1, { variante_key: VK_A });
      await c.query("ALTER TABLE public.integracao_linhas ADD CONSTRAINT integracao_linhas_tipo_chk CHECK (tipo IN ('produto', 'variante')) NOT VALID");
      expect(await aplica(c, DROP)).toMatch(/^P0001 paicor_down_drop: 1 linhas pai/);
      await c.query("DELETE FROM public.integracao_linhas WHERE tipo = 'pai'");
      await c.query("ALTER TABLE public.integracao_linhas DROP CONSTRAINT integracao_linhas_tipo_chk, ADD CONSTRAINT integracao_linhas_tipo_chk CHECK (tipo IN ('produto', 'variante'))");
      expect(await defCheck(c)).toBe(CHECK_2);
      // 3) função que CITA o helper (a retrato_core da T2 vai citar): recusa
      await c.query("CREATE FUNCTION public._paicor_cita() RETURNS jsonb LANGUAGE sql AS $f$ SELECT public._sku_config_sem_tamanho('{}'::jsonb) $f$");
      expect(await aplica(c, DROP)).toMatch(/^P0001 paicor_down_drop: .*_paicor_cita/);
      await c.query("DROP FUNCTION public._paicor_cita()");
      // 4) dado nas colunas (filha de uma cor) sem a confirmação: recusa; com `SET LOCAL app.confirmo_apagar_pai_cor = 'sim'` passa
      await linhaAMao(c, "variante", 2, { variante_key: VK_A, tamanho_key: "P" });
      expect(await aplica(c, DROP)).toMatch(/^P0001 paicor_down_drop: .*app\.confirmo_apagar_pai_cor/);
      expect(await helperExiste(c)).toBe(true);
      await c.query("SET LOCAL app.confirmo_apagar_pai_cor = 'sim'");
      expect(await aplica(c, DROP)).toBe("PASSOU");
      expect(await helperExiste(c)).toBe(false);
      expect(await colunas(c)).toEqual([]);
      expect(await defIdx(c)).toBeNull();
      expect(await defCheck(c)).toBe(CHECK_2);
      // idempotente (IF EXISTS)
      expect(await aplica(c, DROP)).toBe("PASSOU");
      // e a ida volta a aplicar do zero (LIFO inverso): tudo de novo no ar
      expect(await aplica(c, MIG)).toBe("PASSOU");
      expect(await paiCorViva(c, "300000")).toBe(true);
    });
  });

  it("_down_drop sem dado nenhum nas colunas passa SEM a confirmação (o caso normal do kit)", async () => {
    await withTx(async (c) => {
      await aplicaPaiCor(c, "300000");
      await voltaPaiCorSePreciso(c, "300000");
      expect(await aplica(c, DOWN)).toBe("PASSOU");
      expect(await aplica(c, DROP)).toBe("PASSOU");
      expect(await helperExiste(c)).toBe(false);
      expect(await colunas(c)).toEqual([]);
      expect(await defIdx(c)).toBeNull();
    });
  });
});
