// Frente LOSS GERAL — Task 7 (Steps 2-3): `describe("400000 config")` — a coluna `tenant_config.loss_padrao` + o % Loss padrão em `salvar_config_loja`
// (compare-and-set POR COLUNA). Arquivo PRÓPRIO (o `loss-geral.test.ts` é compartilhado com as Tasks 1/3/4/5 de outro executor). Rodar UM arquivo por vez,
// com `--no-file-parallelism`, SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx). A ida/volta usam o harness `lossg-helpers.ts`.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, comoUsuario, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { LOSSG_ARQUIVOS, LOSSG_REG, aplicaLossg, blocoViva, dropLossgSePreciso, voltaSucessorasSePreciso } from "./lossg-helpers";

const RODA = hasDb && ehBancoLocal();
const SIG_SCL = "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)";

// ======================================================================================================================================
// T7 (Steps 2-3) — `describe("400000 config")`: coluna `tenant_config.loss_padrao` + o % entra em `salvar_config_loja` (compare-and-set POR COLUNA).
// supabase/migrations/20261231400000_loss_padrao_config.sql (+ `_down` e `_down_drop` em supabase/rollback/). Tudo em BEGIN…ROLLBACK (withTx), SÓ na cópia local;
// a migration entra pelo `aplicarArquivo` (mig-txn: sem BEGIN/COMMIT, NUNCA \i). O "antes" SEM a coluna = `dropLossgSePreciso` (desfaz a ida e apaga coluna/CHECK, na txn).
// ======================================================================================================================================
const ROOT400 = fileURLToPath(new URL("../../", import.meta.url));
const A400 = LOSSG_ARQUIVOS["400000"];
const ANTES400 = LOSSG_REG["400000"]!.MD5[SIG_SCL].antes!;
const DEPOIS400 = LOSSG_REG["400000"]!.MD5[SIG_SCL].depois;
const CHAMA400 = "SELECT public.salvar_config_loja($1::uuid, $2::jsonb, $3::jsonb, $4::boolean) AS r";
const lerArq = (rel: string) => readFileSync(ROOT400 + rel, "utf8");

describe("400000 config — arquivos (sem banco)", () => {
  it("existem a ida, o `_down` e o `_down_drop`; cada um com 1 BEGIN e 1 COMMIT em linha própria", () => {
    for (const rel of [A400.mig, A400.down, A400.drop!]) {
      expect(existsSync(ROOT400 + rel), rel).toBe(true);
      const txt = lerArq(rel);
      expect((txt.match(/^BEGIN;$/gm) ?? []).length, `${rel} BEGIN`).toBe(1);
      expect((txt.match(/^COMMIT;$/gm) ?? []).length, `${rel} COMMIT`).toBe(1);
    }
  });

  it("registro: o cabeçalho ACCEPTED-MD5 da ida diz o MESMO ANTES/DEPOIS de LOSSG_REG, e o DEPOIS aparece ≥ 2× (cabeçalho + guarda/pós)", () => {
    const txt = lerArq(A400.mig);
    const bloco = txt.slice(txt.indexOf("ACCEPTED-MD5"));
    expect(bloco).toMatch(/public\.salvar_config_loja\(uuid,jsonb,jsonb,boolean\)\n--\s+ANTES\s+([0-9a-f]{32})\n--\s+DEPOIS\s+([0-9a-f]{32})/);
    const m = bloco.match(/ANTES\s+([0-9a-f]{32})\n--\s+DEPOIS\s+([0-9a-f]{32})/)!;
    expect(m[1]).toBe(ANTES400);
    expect(m[2]).toBe(DEPOIS400);
    expect(txt.split(DEPOIS400).length - 1).toBeGreaterThanOrEqual(2);
    // o `_down` e o `_down_drop` fixam o ANTES (e o `_down` aceita também o DEPOIS)
    expect(lerArq(A400.down)).toContain(ANTES400);
    expect(lerArq(A400.down)).toContain(DEPOIS400);
    expect(lerArq(A400.drop!)).toContain(ANTES400);
    expect(lerArq(A400.drop!)).toContain(LOSSG_REG["400000"]!.dropGuc!);
  });

  it("mensagens de erro de 5xx são ASCII (P0409 `conflito_versao: config_loja`); a de P0001 pode ter acento", () => {
    const txt = lerArq(A400.mig);
    for (const m of txt.matchAll(/RAISE EXCEPTION '([^']*)'[^;]*ERRCODE = '(P0409|P0002)'/g)) expect(m[1], m[0]).toMatch(/^[\x20-\x7e]*$/);
  });
});

type Erro400 = { code?: string; message: string; detail?: string };
async function tenta400(c: Client, sql: string, params: any[] = []): Promise<{ erro: Erro400 | null; rows: any[] }> {
  await c.query("SAVEPOINT t_lg400");
  try {
    const r = await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT t_lg400");
    return { erro: null, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT t_lg400");
    return { erro: { code: e.code, message: e.message, detail: e.detail }, rows: [] };
  }
}
const salvar400 = (c: Client, mud: object, base: object, chave: boolean | null = null) =>
  tenta400(c, CHAMA400, [TENANT_TESTE, JSON.stringify(mud), JSON.stringify(base), chave]);
const linha400 = async (c: Client): Promise<Record<string, any>> =>
  (await um<{ j: Record<string, any> }>(c, "SELECT to_jsonb(tc) AS j FROM public.tenant_config tc WHERE tc.tenant_id = $1", [TENANT_TESTE])).j;
const md5Scl = async (c: Client): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [SIG_SCL])).m;
/** ACL + atributos de `salvar_config_loja` (o mesmo retrato que a guarda/pós da migration compara). */
const atributosScl = async (c: Client): Promise<string> =>
  (
    await um<{ a: string }>(
      c,
      `SELECT coalesce(p.proacl::text,'') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text,'') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) AS a
         FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
      [SIG_SCL],
    )
  ).a;
const colunaForma = async (c: Client) =>
  (
    await c.query(
      `SELECT format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS nn, a.atthasdef AS tem_default
         FROM pg_attribute a WHERE a.attrelid = 'public.tenant_config'::regclass AND a.attname = 'loss_padrao' AND NOT a.attisdropped`,
    )
  ).rows[0] as { tipo: string; nn: boolean; tem_default: boolean } | undefined;
const temColuna = async (c: Client) => (await colunaForma(c)) !== undefined;
const temCheck = async (c: Client) =>
  (
    await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass AND conname = 'tenant_config_loss_padrao_chk'`)
  ).n === 1;

/** Estado "ANTES": a 400000 desfeita e a coluna/CHECK apagados. Só a cópia local (DDL na txn do teste). */
async function estadoAntes(c: Client): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await dropLossgSePreciso(c);
  expect(await md5Scl(c), "salvar_config_loja devia estar no ANTES").toBe(ANTES400);
  expect(await temColuna(c), "a coluna devia ter sido apagada").toBe(false);
}
/**
 * Estado "DEPOIS": a 400000 viva (no-op se o gancho LOSSG_TXN=1 ou a cópia já a trouxe). A frente do corvo (460000, `LOSSG_SUCESSORAS`) redefine `salvar_config_loja` POR CIMA da 400000 e o
 * `aplicaLossg` da frente inteira também a aplica: aqui ela sai de novo (LIFO) — este arquivo testa o texto/contrato da 400000, não o da sucessora (que tem o `corvo-transicoes.test.ts`).
 */
async function estadoDepois(c: Client): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await aplicaLossg(c);
  await voltaSucessorasSePreciso(c);
  expect(await md5Scl(c), "a 400000 devia estar viva (md5 DEPOIS)").toBe(DEPOIS400);
}

describe.skipIf(!RODA)("400000 config — coluna + salvar_config_loja (cópia local, txn revertida)", () => {
  it("coluna `loss_padrao`: numeric(5,2), anulável, SEM default; CHECK `tenant_config_loss_padrao_chk` existe e está validado", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const f = (await colunaForma(c))!;
      expect(f.tipo).toBe("numeric(5,2)");
      expect(f.nn).toBe(false);
      expect(f.tem_default).toBe(false);
      const k = await um<{ def: string; ok: boolean }>(
        c,
        `SELECT pg_get_constraintdef(oid) AS def, convalidated AS ok FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass AND conname = 'tenant_config_loss_padrao_chk'`,
      );
      expect(k.ok).toBe(true);
      expect(k.def).toMatch(/loss_padrao/);
      // loja existente fica NULL (nada muda sozinho)
      expect((await linha400(c)).loss_padrao).toBeNull();
    });
  });

  it("[RF-8] CHECK recusa UPDATE cru de 150 e de −1 (23514); aceita NULL, 0, 100 e 5.5", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      for (const v of [150, -1, 100.01]) {
        const r = await tenta400(c, "UPDATE public.tenant_config SET loss_padrao = $1 WHERE tenant_id = $2", [v, TENANT_TESTE]);
        expect(r.erro?.code, String(v)).toBe("23514");
      }
      for (const v of [null, 0, 100, 5.5]) {
        const r = await tenta400(c, "UPDATE public.tenant_config SET loss_padrao = $1 WHERE tenant_id = $2", [v, TENANT_TESTE]);
        expect(r.erro, String(v)).toBeNull();
      }
    });
  });

  it("[RF-4] `{loss_padrao: 5}` grava 5; `null` grava NULL; `0` grava 0 (vazio ≠ 0); retorno só da coluna gravada", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const antes = await linha400(c);

      const r5 = await salvar400(c, { loss_padrao: 5 }, { loss_padrao: antes.loss_padrao ?? null });
      expect(r5.erro).toBeNull();
      expect(r5.rows[0].r).toEqual({ gravadas: ["loss_padrao"], valores: { loss_padrao: 5 }, refs_reveladas: 0, refs_travadas_integracao: 0 });
      expect(Number((await linha400(c)).loss_padrao)).toBe(5);

      const r0 = await salvar400(c, { loss_padrao: 0 }, { loss_padrao: 5 });
      expect(r0.erro).toBeNull();
      const l0 = await linha400(c);
      expect(l0.loss_padrao).not.toBeNull(); // 0 explícito NÃO é "sem padrão"
      expect(Number(l0.loss_padrao)).toBe(0);

      const rn = await salvar400(c, { loss_padrao: null }, { loss_padrao: 0 });
      expect(rn.erro).toBeNull();
      expect(rn.rows[0].r.valores).toEqual({ loss_padrao: null });
      expect((await linha400(c)).loss_padrao).toBeNull(); // vazio = NULL, nunca 0

      // faixa e casas válidas
      for (const v of [0.01, 12.34, 100]) {
        const r = await salvar400(c, { loss_padrao: v }, { loss_padrao: (await linha400(c)).loss_padrao });
        expect(r.erro, String(v)).toBeNull();
        expect(Number((await linha400(c)).loss_padrao)).toBe(v);
      }
    });
  });

  it("só a coluna enviada muda: o resto da linha da loja fica igual", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const antes = await linha400(c);
      const r = await salvar400(c, { loss_padrao: 8 }, { loss_padrao: antes.loss_padrao ?? null });
      expect(r.erro).toBeNull();
      const depois = await linha400(c);
      const { loss_padrao: _a, ...restoA } = antes;
      const { loss_padrao: _d, ...restoD } = depois;
      expect(restoD).toEqual(restoA);
      // e o inverso: salvar OUTRA coluna não mexe no loss_padrao
      await c.query("UPDATE public.tenant_config SET loss_padrao = 3 WHERE tenant_id = $1", [TENANT_TESTE]);
      const outra = await salvar400(c, { markup_modo: "simples" }, { markup_modo: (await linha400(c)).markup_modo ?? null });
      expect(outra.erro).toBeNull();
      expect(Number((await linha400(c)).loss_padrao)).toBe(3);
    });
  });

  it("valor inválido → P0001 em PT (nunca 22P02), e NADA grava: texto, \"5\", \"abc\", booleano, lista, objeto, negativo, > 100, 3 casas", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      await c.query("UPDATE public.tenant_config SET loss_padrao = 4 WHERE tenant_id = $1", [TENANT_TESTE]);
      const base = { loss_padrao: 4 };
      const casos: Array<[string, unknown]> = [
        ["texto \"5\"", "5"],
        ["texto \"abc\"", "abc"],
        ["texto vazio", ""],
        ["true", true],
        ["false", false],
        ["lista", [5]],
        ["objeto", { v: 5 }],
        ["−1", -1],
        ["100.01", 100.01],
        ["101", 101],
        ["5.123", 5.123],
        ["0.001", 0.001],
      ];
      for (const [rot, v] of casos) {
        const r = await salvar400(c, { loss_padrao: v }, base);
        expect(r.erro?.code, rot).toBe("P0001");
        expect(r.erro?.message, rot).toContain("Loss padrão inválido");
      }
      expect(Number((await linha400(c)).loss_padrao)).toBe(4); // nada gravou
    });
  });

  it("CAS: base 5 com o vivo em 7 → P0409 `conflito_versao: config_loja` com DETAIL `loss_padrao`; nada grava", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      await c.query("UPDATE public.tenant_config SET loss_padrao = 7 WHERE tenant_id = $1", [TENANT_TESTE]);
      const r = await salvar400(c, { loss_padrao: 9 }, { loss_padrao: 5 });
      expect(r.erro?.code).toBe("P0409");
      expect(r.erro?.message).toBe("conflito_versao: config_loja");
      expect(r.erro?.detail).toBe("loss_padrao");
      expect(Number((await linha400(c)).loss_padrao)).toBe(7);
    });
  });

  it("CAS: base 5 contra o gravado 5.00 NÃO dá conflito falso (jsonb compara número por valor); convergência (vivo 7, mudança 7) passa; NULL × base ausente/null passa", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      await c.query("UPDATE public.tenant_config SET loss_padrao = 5.00 WHERE tenant_id = $1", [TENANT_TESTE]);
      const igual = await salvar400(c, { loss_padrao: 6 }, { loss_padrao: 5 });
      expect(igual.erro).toBeNull();
      expect(Number((await linha400(c)).loss_padrao)).toBe(6);

      // convergência: outra pessoa já gravou o mesmo valor que eu quero gravar
      await c.query("UPDATE public.tenant_config SET loss_padrao = 7 WHERE tenant_id = $1", [TENANT_TESTE]);
      const conv = await salvar400(c, { loss_padrao: 7 }, { loss_padrao: 5 });
      expect(conv.erro).toBeNull();
      expect(Number((await linha400(c)).loss_padrao)).toBe(7);

      // vazio: vivo NULL e base null = sem conflito; vivo NULL e base 5 (alguém apagou) = conflito (eu estava editando o 5)
      await c.query("UPDATE public.tenant_config SET loss_padrao = NULL WHERE tenant_id = $1", [TENANT_TESTE]);
      const nulo = await salvar400(c, { loss_padrao: 2 }, { loss_padrao: null });
      expect(nulo.erro).toBeNull();
      await c.query("UPDATE public.tenant_config SET loss_padrao = NULL WHERE tenant_id = $1", [TENANT_TESTE]);
      const apagado = await salvar400(c, { loss_padrao: 2 }, { loss_padrao: 5 });
      expect(apagado.erro?.code).toBe("P0409");
      expect(apagado.erro?.detail).toBe("loss_padrao");
    });
  });

  it("coluna fora da lista branca continua recusada; `loss_padrao` sem base = P0001 (a tela sempre manda a base)", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const fora = await salvar400(c, { loss_padrao_x: 1 }, { loss_padrao_x: null });
      expect(fora.erro?.code).toBe("P0001");
      expect(fora.erro?.message).toContain("não pode ser salvo");
      const semBase = await salvar400(c, { loss_padrao: 1 }, {});
      expect(semBase.erro?.code).toBe("P0001");
      expect(semBase.erro?.message).toContain("Falta o valor carregado");
    });
  });

  it("quem não é administrador da loja não grava (42501) — a regra de autorização da função não mudou", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await c.query("SELECT set_config('request.jwt.claims', '', true)");
      const r = await salvar400(c, { loss_padrao: 5 }, { loss_padrao: null });
      expect(r.erro?.code).toBe("42501");
    });
  });

  it("ida de 3 estados: (a) sem coluna; (b) coluna já criada com a função no ANTES; (c) tudo vivo (2× = idempotente, mesmo texto e mesma ACL)", async () => {
    await withTx(async (c) => {
      // (a) sem a coluna
      await estadoAntes(c);
      await aplicarArquivo(c, A400.mig);
      expect(await md5Scl(c)).toBe(DEPOIS400);
      expect(await temColuna(c)).toBe(true);
      expect(await temCheck(c)).toBe(true);
      // (b) `_down` deixa a coluna e o CHECK (inertes): a ida acha a coluna e só refaz a função
      await aplicarArquivo(c, A400.down);
      expect(await md5Scl(c)).toBe(ANTES400);
      expect(await temColuna(c)).toBe(true);
      expect(await temCheck(c)).toBe(true);
      await aplicarArquivo(c, A400.mig);
      expect(await md5Scl(c)).toBe(DEPOIS400);
      // (c) tudo vivo: reaplicar não muda nada
      const atr = await atributosScl(c);
      await aplicarArquivo(c, A400.mig);
      expect(await md5Scl(c)).toBe(DEPOIS400);
      expect(await atributosScl(c)).toBe(atr);
      expect((await colunaForma(c))!.tipo).toBe("numeric(5,2)");
    });
  });

  it("ACL/atributos de `salvar_config_loja` ficam IGUAIS na ida e no `_down` (SECURITY DEFINER, search_path, dono, grants)", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const atrAntes = await atributosScl(c);
      expect(atrAntes).toMatch(/\|t/); // SECURITY DEFINER
      await aplicarArquivo(c, A400.mig);
      expect(await atributosScl(c)).toBe(atrAntes);
      await aplicarArquivo(c, A400.down);
      expect(await atributosScl(c)).toBe(atrAntes);
      // anon nunca executa; authenticated executa
      const priv = await um<{ anon: boolean; auth: boolean }>(
        c,
        `SELECT has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon, has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth`,
        [SIG_SCL],
      );
      expect(priv).toEqual({ anon: false, auth: true });
    });
  });

  it("guarda `loss400_fn`: salvar_config_loja com texto estranho (outra frente mexeu) → P0001 e NADA muda (nem a coluna)", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      await c.query(
        `DO $t$ DECLARE d text := pg_get_functiondef(to_regprocedure('${SIG_SCL}'));
         BEGIN EXECUTE replace(d, 'Recarregue a página antes de salvar o Kanban', 'Recarregue a pagina antes de salvar o Kanban'); END $t$`,
      );
      const estranho = await md5Scl(c);
      expect(estranho).not.toBe(ANTES400);
      await expect(aplicarArquivo(c, A400.mig)).rejects.toThrow(/loss400_fn/);
      expect(await md5Scl(c)).toBe(estranho);
      expect(await temColuna(c)).toBe(false);
      // o `_down` também recusa texto estranho (loss400_down)
      await expect(aplicarArquivo(c, A400.down)).rejects.toThrow(/loss400_down/);
    });
  });

  it("guarda `loss400_col`: coluna `loss_padrao` já existente com OUTRA forma → P0001 e nada muda", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      await c.query("ALTER TABLE public.tenant_config ADD COLUMN loss_padrao numeric(6,3)");
      await expect(aplicarArquivo(c, A400.mig)).rejects.toThrow(/loss400_col/);
      expect(await md5Scl(c)).toBe(ANTES400);
      expect((await colunaForma(c))!.tipo).toBe("numeric(6,3)");
    });
  });

  it("`_down` devolve o texto de ANTES (md5 b8a42330…), a Config da Loja volta a RECUSAR a chave, e a coluna FICA com o dado; 2× = idempotente", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      await c.query("UPDATE public.tenant_config SET loss_padrao = 7 WHERE tenant_id = $1", [TENANT_TESTE]);
      await aplicarArquivo(c, A400.down);
      expect(await md5Scl(c)).toBe(ANTES400);
      expect(ANTES400).toBe("b8a42330d722be4bee5601be04b6507b");
      expect(await temColuna(c)).toBe(true);
      expect(await temCheck(c)).toBe(true);
      expect(Number((await linha400(c)).loss_padrao)).toBe(7);
      const r = await salvar400(c, { loss_padrao: 8 }, { loss_padrao: 7 });
      expect(r.erro?.code).toBe("P0001");
      expect(r.erro?.message).toContain("não pode ser salvo");
      await aplicarArquivo(c, A400.down); // 2ª vez: aceita o próprio ANTES
      expect(await md5Scl(c)).toBe(ANTES400);
      // reaplicar a ida: a função volta e o dado gravado continua lá
      await aplicarArquivo(c, A400.mig);
      expect(await md5Scl(c)).toBe(DEPOIS400);
      expect(Number((await linha400(c)).loss_padrao)).toBe(7);
    });
  });

  it("`_down_drop`: exige a GUC de confirmação e o `_down` antes; com tudo certo apaga o CHECK e a coluna; recusa enquanto OUTRA função citar `loss_padrao`", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const GUC = LOSSG_REG["400000"]!.dropGuc!;
      // sem a GUC
      await expect(aplicarArquivo(c, A400.drop!)).rejects.toThrow(/loss400_down_drop.*confirme/);
      // com a GUC mas com a função ainda no DEPOIS (esqueceu o `_down`)
      await c.query("SELECT set_config($1, 'sim', true)", [GUC]);
      await expect(aplicarArquivo(c, A400.drop!)).rejects.toThrow(/loss400_down_drop.*rode o _down antes/);
      expect(await temColuna(c)).toBe(true);
      // com o `_down` feito, mas outra função cita loss_padrao (ex.: a 410000 ainda viva)
      await aplicarArquivo(c, A400.down);
      // a 410000 (insumos com o % Loss padrão) CITA `loss_padrao` e fica POR CIMA da 400000: desfaz ela antes (LIFO). Que o `_down_drop` recusa enquanto ela estiver viva é provado em loss-geral-410000.test.ts.
      const R410 = LOSSG_REG["410000"];
      if (R410 && (await blocoViva(c, R410))) await aplicarArquivo(c, LOSSG_ARQUIVOS["410000"].down);
      await c.query("CREATE FUNCTION public._t_cita_loss_padrao() RETURNS int LANGUAGE sql AS $f$ SELECT 1 /* loss_padrao */ $f$");
      await expect(aplicarArquivo(c, A400.drop!)).rejects.toThrow(/funcoes ainda citam loss_padrao \(_t_cita_loss_padrao\)/);
      expect(await temColuna(c)).toBe(true);
      await c.query("DROP FUNCTION public._t_cita_loss_padrao()");
      // agora apaga
      await aplicarArquivo(c, A400.drop!);
      expect(await temColuna(c)).toBe(false);
      expect(await temCheck(c)).toBe(false);
      expect(await md5Scl(c)).toBe(ANTES400);
      await aplicarArquivo(c, A400.drop!); // 2ª vez: coluna já não existe = no-op
      // e a ida volta a funcionar do zero
      await c.query("SELECT set_config($1, '', true)", [GUC]);
      await aplicarArquivo(c, A400.mig);
      expect(await md5Scl(c)).toBe(DEPOIS400);
      expect((await colunaForma(c))!.tipo).toBe("numeric(5,2)");
    });
  });

  it("LIFO: com a 400000 viva, os `_down` da Reforma do Direcionamento (que fixam o md5 b8a42330…) RECUSAM; desfeita a 400000, voltam a aceitar", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const downs = [
        "supabase/rollback/20261224130000_direcionamento_cond_eh_repeticao_down.sql",
        "supabase/rollback/20261224120000_direcionamento_regras_percent_lojas_down.sql",
        "supabase/rollback/20261224100000_direcionamento_regras_down.sql",
      ];
      for (const rel of downs) {
        await c.query("SAVEPOINT lifo400");
        let recusou = false;
        try {
          await aplicarArquivo(c, rel);
        } catch {
          recusou = true;
        }
        await c.query("ROLLBACK TO SAVEPOINT lifo400");
        expect(recusou, `${rel} devia recusar com a 400000 viva`).toBe(true);
      }
      // desfeita a 400000 (LIFO), o `_down` mais novo do Direcionamento volta a aceitar o b8a42330… (a txn é revertida)
      await aplicarArquivo(c, A400.down);
      expect(await md5Scl(c)).toBe(ANTES400);
      await aplicarArquivo(c, downs[0]);
    });
  });
});

// ======================================================================================================================================
// Revisão do banco (Opus): Auditoria do % Loss padrão (autor + de/para, inclusive os 3 vazios: null→5, 5→0, 0→null) e isolamento entre lojas.
// A Auditoria da Config da Loja é o gatilho genérico `audit_tenant_config` (fn_audit: UPDATE grava só as colunas que mudaram, `{coluna: {de, para}}`, autor = auth.uid()).
// Os eventos criados na MESMA txn compartilham `created_at` (now()): a ordem entre eles é indefinida — acha-se cada um pelo CONTEÚDO (de/para), nunca por posição.
// ======================================================================================================================================
const OUTRA_LOJA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979"; // Ave Rara (as demais lojas da cópia não mudam o resultado; só precisa ser OUTRA que a ativa do USER_TESTE)
type Evento = { user_id: string | null; user_nome: string | null; acao: string; entidade: string; tabela: string; tenant_id: string; registro_id: string | null; dados: Record<string, { de: unknown; para: unknown }> };
const eventosLoss = async (c: Client): Promise<Evento[]> =>
  (
    await c.query(
      `SELECT a.user_id, a.user_nome, a.acao, a.entidade, a.tabela, a.tenant_id, a.registro_id, a.dados
         FROM public.audit_log a
        WHERE a.tabela = 'tenant_config' AND a.tenant_id = $1 AND a.dados ? 'loss_padrao'`,
      [TENANT_TESTE],
    )
  ).rows as Evento[];
const acha = (evs: Evento[], de: unknown, para: unknown) => evs.filter((e) => e.dados.loss_padrao.de === de && e.dados.loss_padrao.para === para);

describe.skipIf(!RODA)("400000 config — Auditoria (autor + de/para) e isolamento entre lojas (cópia local, txn revertida)", () => {
  it("Auditoria: cada mudança do % grava 1 evento com o AUTOR e o de/para — null→5, 5→0 e 0→null (o `para: null` e o `de: null` NÃO somem)", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const inicial = await linha400(c);
      await c.query("UPDATE public.tenant_config SET loss_padrao = NULL WHERE tenant_id = $1", [TENANT_TESTE]); // ponto de partida sem padrão (o evento desta preparação é descontado abaixo)
      const nome = (await um<{ n: string }>(c, "SELECT coalesce(nome, email) AS n FROM public.users WHERE id = $1", [USER_TESTE])).n;
      const antes = (await eventosLoss(c)).length;

      expect((await salvar400(c, { loss_padrao: 5 }, { loss_padrao: null })).erro).toBeNull();
      expect((await salvar400(c, { loss_padrao: 0 }, { loss_padrao: 5 })).erro).toBeNull();
      expect((await salvar400(c, { loss_padrao: null }, { loss_padrao: 0 })).erro).toBeNull();

      const evs = await eventosLoss(c);
      expect(evs.length - antes, "3 mudanças = 3 eventos").toBe(3);
      for (const [de, para] of [[null, 5], [5, 0], [0, null]] as const) {
        const achados = acha(evs, de, para);
        expect(achados.length, `evento ${de} → ${para}`).toBe(1);
        const e = achados[0];
        // as chaves `de`/`para` EXISTEM mesmo quando o valor é null (jsonb_strip_nulls não pode ter passado por aqui)
        expect(Object.keys(e.dados.loss_padrao).sort(), `${de} → ${para}`).toEqual(["de", "para"]);
        expect(Object.keys(e.dados), "só a coluna que mudou entra no de/para").toEqual(["loss_padrao"]);
        expect(e.user_id, "autor = quem salvou").toBe(USER_TESTE);
        expect(e.user_nome).toBe(nome);
        expect([e.acao, e.entidade, e.tabela, e.tenant_id]).toEqual(["editar", "Configuração da Loja", "tenant_config", TENANT_TESTE]);
        expect(e.registro_id, "o registro auditado é a linha de config da loja").toBe(inicial.id);
      }
      // 0 explícito ≠ vazio: o evento 5→0 tem `para` 0 (número), não null
      expect(acha(evs, 5, 0)[0].dados.loss_padrao.para).toBe(0);
    });
  });

  it("Auditoria: regravar o MESMO valor não gera evento; valor inválido (recusado) também não", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      expect((await salvar400(c, { loss_padrao: 7 }, { loss_padrao: (await linha400(c)).loss_padrao ?? null })).erro).toBeNull();
      const antes = (await eventosLoss(c)).length;
      expect((await salvar400(c, { loss_padrao: 7 }, { loss_padrao: 7 })).erro).toBeNull(); // mesmo valor
      expect((await salvar400(c, { loss_padrao: 150 }, { loss_padrao: 7 })).erro?.code).toBe("P0001"); // inválido
      expect((await eventosLoss(c)).length, "nenhum evento novo").toBe(antes);
    });
  });

  it("outra loja: salvar com o código de OUTRA loja é RECUSADO (P0001 'loja ativa mudou') e NADA grava em nenhuma loja", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const fotoLojas = async () => (await c.query("SELECT tenant_id, loss_padrao FROM public.tenant_config ORDER BY tenant_id")).rows;
      const foto = await fotoLojas();
      expect(foto.length, "a cópia tem mais de uma loja").toBeGreaterThan(1);
      const evAntes = (await c.query("SELECT count(*)::int AS n FROM public.audit_log WHERE dados ? 'loss_padrao'")).rows[0].n;
      const r = await tenta400(c, CHAMA400, [OUTRA_LOJA, JSON.stringify({ loss_padrao: 9 }), JSON.stringify({ loss_padrao: null }), null]);
      expect(r.erro?.code).toBe("P0001");
      expect(r.erro?.message).toContain("loja ativa mudou");
      expect(await fotoLojas(), "nenhuma loja mudou (nem a ativa, nem a outra)").toEqual(foto);
      expect((await c.query("SELECT count(*)::int AS n FROM public.audit_log WHERE dados ? 'loss_padrao'")).rows[0].n, "nem evento de Auditoria").toBe(evAntes);
    });
  });

  it("outra loja: salvar o % da loja ativa NÃO muda o % das demais lojas (foto antes/depois idêntica fora da ativa)", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const demais = async () => (await c.query("SELECT tenant_id, loss_padrao FROM public.tenant_config WHERE tenant_id <> $1 ORDER BY tenant_id", [TENANT_TESTE])).rows;
      const foto = await demais();
      expect(foto.length).toBeGreaterThan(0);
      expect((await salvar400(c, { loss_padrao: 12.34 }, { loss_padrao: (await linha400(c)).loss_padrao ?? null })).erro).toBeNull();
      expect(Number((await linha400(c)).loss_padrao)).toBe(12.34);
      expect(await demais(), "as outras lojas ficam como estavam").toEqual(foto);
    });
  });

  it("outra loja: o administrador de UMA loja não grava o % de outra — usuário comum da Ave Rara (loja diferente da ativa do teste) recebe 42501 e a loja dele não muda", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const U_OUTRA = "174518a5-569f-4954-9010-24204b345508"; // usuário comum (role user) da Ave Rara
      await comoUsuario(c, U_OUTRA);
      const antes = (await c.query("SELECT tenant_id, loss_padrao FROM public.tenant_config ORDER BY tenant_id")).rows;
      const r = await tenta400(c, CHAMA400, [OUTRA_LOJA, JSON.stringify({ loss_padrao: 9 }), JSON.stringify({ loss_padrao: null }), null]);
      expect(r.erro?.code).toBe("42501");
      expect((await c.query("SELECT tenant_id, loss_padrao FROM public.tenant_config ORDER BY tenant_id")).rows).toEqual(antes);
    });
  });
});
