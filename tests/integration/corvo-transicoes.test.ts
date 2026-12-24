// CORVO do Sheet — Fase 2, Task 3 (banco): migration `20261231460000_corvo_transicoes` — 2 colunas jsonb em `tenant_config` (`kanban_transicoes`, `revenda_kanban_transicoes`) + as 2 chaves em
// `salvar_config_loja` (por cima da 400000/loss_padrao; compare-and-set POR COLUNA). Plano: docs/superpowers/plans/2026-12-18-corvo-fase-2.md (Task 3 + decisões 3, 5, 8, 10; RF-3, RF-5).
// Rodar UM arquivo por vez, com `--no-file-parallelism`, SÓ na cópia local (ehBancoLocal); cada caso em txn revertida (withTx). A ida/volta usam o harness `corvo2-helpers.ts` (e `lossg-helpers.ts`
// para a 400000); a migration entra pelo `aplicarArquivo` (mig-txn: sem BEGIN/COMMIT, NUNCA \i). O estado "antes SEM as colunas" = `semColunasCorvo2` (o `_down_drop`, na txn).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, comoUsuario, semUsuario, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { LOSSG_REG, LOSSG_SUCESSORAS, aplicaLossg, dropLossgSePreciso } from "./lossg-helpers";
import {
  CORVO2_ARQ, CORVO2_CHECKS, CORVO2_COLUNAS, CORVO2_DROP_GUC, CORVO2_MD5_ANTES, CORVO2_MD5_DEPOIS, SIG_SALVAR_CONFIG_LOJA as SIG,
  aplicaCorvo2, corvo2Viva, corvo2VivaExato, md5Corvo2Sucessor, md5SalvarConfigLoja, semColunasCorvo2, voltaCorvo2SePreciso, voltaSucessorasDoCorvo2SePreciso,
} from "./corvo2-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const OUTRA_LOJA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979"; // Ave Rara (qualquer loja que não seja a Loja Teste)
const [COL_I, COL_R] = CORVO2_COLUNAS; // interno (kanban_transicoes) e comprados (revenda_kanban_transicoes)
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const lerArq = (rel: string) => readFileSync(ROOT + rel, "utf8");
const CHAMA = "SELECT public.salvar_config_loja($1::uuid, $2::jsonb, $3::jsonb, $4::boolean) AS r";
const A400 = LOSSG_REG["400000"]!;
const DEPOIS400 = A400.MD5[SIG].depois;

// ───────────────────────────────────────── arquivos (sem banco)
describe("460000 corvo_transicoes — arquivos (sem banco)", () => {
  it("existem a ida, o `_down` e o `_down_drop`; cada um com 1 BEGIN e 1 COMMIT em linha própria; só ASCII nas mensagens das guardas (5xx)", () => {
    for (const rel of [CORVO2_ARQ.mig, CORVO2_ARQ.down, CORVO2_ARQ.drop!]) {
      expect(existsSync(ROOT + rel), rel).toBe(true);
      const txt = lerArq(rel);
      expect((txt.match(/^BEGIN;$/gm) ?? []).length, `${rel} BEGIN`).toBe(1);
      expect((txt.match(/^COMMIT;$/gm) ?? []).length, `${rel} COMMIT`).toBe(1);
      for (const m of txt.matchAll(/RAISE EXCEPTION '(corvo460_[^']*(?:''[^']*)*)'/g)) expect(m[1], `${rel}: ${m[1]}`).toMatch(/^[\x20-\x7e]*$/);
    }
  });

  it("registro: o cabeçalho ACCEPTED-MD5 diz o MESMO ANTES/DEPOIS de LOSSG_SUCESSORAS; o ANTES é o DEPOIS da 400000; o DEPOIS aparece ≥ 3× (cabeçalho + guarda + pós)", () => {
    const txt = lerArq(CORVO2_ARQ.mig);
    const bloco = txt.slice(txt.indexOf("ACCEPTED-MD5"));
    const m = bloco.match(/public\.salvar_config_loja\(uuid,jsonb,jsonb,boolean\)\n--\s+ANTES\s+([0-9a-f]{32})\n--\s+DEPOIS\s+([0-9a-f]{32})/);
    expect(m, "cabeçalho ACCEPTED-MD5").not.toBeNull();
    expect(m![1]).toBe(CORVO2_MD5_ANTES);
    expect(m![2]).toBe(CORVO2_MD5_DEPOIS);
    expect(CORVO2_MD5_ANTES, "o ANTES da 460000 é o DEPOIS da 400000").toBe(DEPOIS400);
    expect(txt.split(CORVO2_MD5_DEPOIS).length - 1).toBeGreaterThanOrEqual(3);
    // o `_down` fixa o texto da 400000 (NÃO o b8a42330…, que é o da `400000_down`) e aceita também o DEPOIS desta; o `_down_drop` fixa a GUC e o DEPOIS (para recusar com a função viva)
    const down = lerArq(CORVO2_ARQ.down);
    expect(down).toContain(CORVO2_MD5_ANTES);
    expect(down).toContain(CORVO2_MD5_DEPOIS);
    expect(down).not.toContain(A400.MD5[SIG].antes!);
    expect(lerArq(CORVO2_ARQ.drop!)).toContain(CORVO2_DROP_GUC);
    expect(lerArq(CORVO2_ARQ.drop!)).toContain(CORVO2_MD5_DEPOIS);
    // o registro do harness aponta os 3 arquivos e a GUC
    const reg = LOSSG_SUCESSORAS.find((s) => s.id === "460000")!;
    expect(reg.arq).toEqual(CORVO2_ARQ);
    expect(reg.dropGuc).toBe("app.confirmo_apagar_kanban_transicoes");
  });

  it("[decisão 3] fora do motor: `c_kanban` do texto novo NÃO cita transicoes (nem o `_down`); nenhuma chave nova aparece no WHEN de gatilho (a migration não cria gatilho)", () => {
    for (const rel of [CORVO2_ARQ.mig, CORVO2_ARQ.down]) {
      const ck = lerArq(rel).match(/c_kanban constant text\[\] := ARRAY\[([^\]]*)\]/);
      expect(ck, rel).not.toBeNull();
      expect(ck![1]).not.toMatch(/transicoes/);
    }
    expect(lerArq(CORVO2_ARQ.mig)).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?(CONSTRAINT\s+)?TRIGGER/i);
  });

  it("estrutura da ida: UM `ALTER TABLE` (dentro do laço de 3 tentativas, com LOCK TABLE), guarda ANTES de qualquer DDL, trava de 1500 ms", () => {
    const txt = lerArq(CORVO2_ARQ.mig);
    expect(txt).toMatch(/^SET client_encoding = 'UTF8';\nBEGIN;\nSET LOCAL lock_timeout = '1500ms';\nSET LOCAL transaction_timeout = '30s';\n/m);
    expect((txt.match(/ALTER TABLE public\.tenant_config'/g) ?? []).length).toBe(1);
    expect(txt.indexOf("corvo460_fn")).toBeLessThan(txt.indexOf("ALTER TABLE public.tenant_config"));
    expect(txt).toMatch(/LOCK TABLE public\.tenant_config IN ACCESS EXCLUSIVE MODE;/);
    expect(txt).toMatch(/FOR i IN 1\.\.3 LOOP/);
  });
});

// ───────────────────────────────────────── ferramentas de banco
type Erro = { code?: string; message: string; detail?: string };
async function tenta(c: Client, sql: string, params: unknown[] = []): Promise<{ erro: Erro | null; rows: any[] }> {
  await c.query("SAVEPOINT t_corvo2");
  try {
    const r = await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT t_corvo2");
    return { erro: null, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT t_corvo2");
    return { erro: { code: e.code, message: e.message, detail: e.detail }, rows: [] };
  }
}
const salvar = (c: Client, mud: object, base: object, chave: boolean | null = null, tenant: string = T) =>
  tenta(c, CHAMA, [tenant, JSON.stringify(mud), JSON.stringify(base), chave]);
const linha = async (c: Client, tenant: string = T): Promise<Record<string, any>> =>
  (await um<{ j: Record<string, any> }>(c, "SELECT to_jsonb(tc) AS j FROM public.tenant_config tc WHERE tc.tenant_id = $1", [tenant])).j;
const md5Fn = async (c: Client, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
/** ACL + atributos de `salvar_config_loja` (o mesmo retrato que a guarda/pós da migration compara). */
const atributosScl = async (c: Client): Promise<string> =>
  (
    await um<{ a: string }>(
      c,
      `SELECT coalesce(p.proacl::text,'') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text,'') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) AS a
         FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
      [SIG],
    )
  ).a;
const colunaForma = async (c: Client, col: string) =>
  (
    await c.query(
      `SELECT format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS nn, pg_get_expr(d.adbin, d.adrelid) AS def
         FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE a.attrelid = 'public.tenant_config'::regclass AND a.attname = $1 AND NOT a.attisdropped`,
      [col],
    )
  ).rows[0] as { tipo: string; nn: boolean; def: string | null } | undefined;
const temColunas = async (c: Client) => (await colunaForma(c, COL_I)) !== undefined || (await colunaForma(c, COL_R)) !== undefined;
const temChecks = async (c: Client) =>
  (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass AND conname = ANY($1)`, [CORVO2_CHECKS as unknown as string[]])).n;
const md5Texto = (s: string) => createHash("md5").update(s).digest("hex");

/** Estado "ANTES": a 400000 viva, a 460000 desfeita e as colunas/CHECK apagados. Só a cópia local (DDL na txn do teste). */
async function estadoAntes(c: Client): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await semColunasCorvo2(c);
  await aplicaLossg(c, "400000"); // só a 400000 (sem sucessoras)
  expect(await md5SalvarConfigLoja(c), "salvar_config_loja devia estar no ANTES da 460000 (= DEPOIS da 400000)").toBe(CORVO2_MD5_ANTES);
  expect(await temColunas(c), "as colunas devem ter sido apagadas").toBe(false);
  expect(await temChecks(c)).toBe(0);
}
/**
 * Estado "DEPOIS": a 460000 viva (no-op se o gancho CORVO2_TXN=1/LOSSG_TXN=1 já a trouxe) e NENHUMA sucessora por cima: com a 993000 (campos obrigatórios) viva — é o caso da cópia local — ela é desfeita NESTA txn
 * (pelo `_down` dela), porque os testes daqui conferem o texto EXATO da 460000 (`toBe(CORVO2_MD5_DEPOIS)`) e aplicam o `_down`/`_down_drop` antigo direto, que recusam um texto por cima.
 */
async function estadoDepois(c: Client): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await aplicaCorvo2(c);
  await voltaSucessorasDoCorvo2SePreciso(c);
  expect(await md5SalvarConfigLoja(c), "a 460000 devia estar viva (md5 DEPOIS)").toBe(CORVO2_MD5_DEPOIS);
}
/** A cópia CRUA (nem a 400000): o estado de produção hoje (md5 b8a42330…). */
async function estadoCru(c: Client): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await dropLossgSePreciso(c);
  expect(await md5SalvarConfigLoja(c)).toBe(A400.MD5[SIG].antes);
  expect(await temColunas(c)).toBe(false);
}

const U_COMUM = "c0f1c0f1-0000-4000-8000-0000000000c1"; // usuário SEM papel admin da Loja Teste (criado na txn)
const U_ADMIN = "c0f1c0f1-0000-4000-8000-0000000000c2"; // tenant_admin da Loja Teste (criado na txn; NÃO é super admin)
const U_ADMIN_B = "c0f1c0f1-0000-4000-8000-0000000000c3"; // tenant_admin da OUTRA loja
const U_COMUM_B = "c0f1c0f1-0000-4000-8000-0000000000c4"; // usuário comum da OUTRA loja
async function usuarioLoja(c: Client, uid: string, tenant: string, tenantAdmin: boolean): Promise<void> {
  await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
  await c.query(
    `INSERT INTO public.users (id, tenant_id, email, nome) VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
    [uid, tenant, `${uid}@teste`, `Teste corvo2 ${uid.slice(-2)}`],
  );
  if (tenantAdmin) await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin')`, [uid]);
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
}
/** Roda `fn` com o papel `authenticated` do Postgres (RLS vale) e volta ao papel da conexão. */
async function comoAuthenticated<R>(c: Client, fn: () => Promise<R>): Promise<R> {
  await c.query("SET LOCAL ROLE authenticated");
  try {
    return await fn();
  } finally {
    await c.query("RESET ROLE");
  }
}
/** Liga a chave do kanban na txn (pela porta da GUC, como a RPC oficial) e fecha a porta de novo. */
async function ligaChave(c: Client): Promise<void> {
  await c.query("SELECT set_config('app.kanban_chave', 'rpc', true)");
  await c.query("UPDATE public.tenant_config SET kanban_automatico = true WHERE tenant_id = $1", [T]);
  await c.query("SELECT set_config('app.kanban_chave', '', true)");
}
const gruda = (n: number, f: (i: number) => string) => Object.fromEntries(Array.from({ length: n }, (_, i) => [f(i), ["x"]]));

// ───────────────────────────────────────── forma, gravação, recusas, CAS, Auditoria
describe.skipIf(!RODA)("460000 corvo_transicoes — colunas + salvar_config_loja (cópia local, txn revertida)", () => {
  it("[forma] as 2 colunas existem: jsonb, NOT NULL, default '{}'::jsonb; os 2 CHECK validados; loja existente nasce {}; UPDATE cru com '[]', 'null', '\"x\"', '1' = 23514; NULL = 23502", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      for (const col of CORVO2_COLUNAS) {
        expect(await colunaForma(c, col), col).toEqual({ tipo: "jsonb", nn: true, def: "'{}'::jsonb" });
      }
      const ks = (await c.query(`SELECT conname, convalidated AS ok, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass AND conname = ANY($1) ORDER BY conname`, [CORVO2_CHECKS as unknown as string[]])).rows;
      expect(ks.map((k) => k.conname)).toEqual([...CORVO2_CHECKS].sort());
      for (const k of ks) expect(k.ok, k.conname).toBe(true);
      const l = await linha(c);
      expect(l[COL_I]).toEqual({});
      expect(l[COL_R]).toEqual({});
      for (const col of CORVO2_COLUNAS) {
        for (const v of ["[]", "null", '"x"', "1", "true"]) {
          const r = await tenta(c, `UPDATE public.tenant_config SET ${col} = $1::jsonb WHERE tenant_id = $2`, [v, T]);
          expect(r.erro?.code, `${col} = ${v}`).toBe("23514");
        }
        expect((await tenta(c, `UPDATE public.tenant_config SET ${col} = NULL WHERE tenant_id = $1`, [T])).erro?.code, `${col} = NULL`).toBe("23502");
        expect((await tenta(c, `UPDATE public.tenant_config SET ${col} = '{"a":["b"]}'::jsonb WHERE tenant_id = $1`, [T])).erro, `${col} objeto`).toBeNull();
      }
    });
  });

  it("[grava] {em_modelagem:[aprovado,stand_by]} com base {} e chave NULL grava e devolve em `valores` (interno e comprados, independentes); `{}` limpa", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const mapa = { em_modelagem: ["aprovado", "stand_by"] };
      const r1 = await salvar(c, { [COL_I]: mapa }, { [COL_I]: {} }, null);
      expect(r1.erro).toBeNull();
      expect(r1.rows[0].r).toEqual({ gravadas: [COL_I], valores: { [COL_I]: mapa }, refs_reveladas: 0, refs_travadas_integracao: 0 });
      let l = await linha(c);
      expect(l[COL_I]).toEqual(mapa);
      expect(l[COL_R], "a outra coluna não mexe").toEqual({});
      const mapaR = { novo: ["aprovado"], aprovado: ["em_producao"] };
      const r2 = await salvar(c, { [COL_R]: mapaR }, { [COL_R]: {} }, null);
      expect(r2.erro).toBeNull();
      expect(r2.rows[0].r.valores).toEqual({ [COL_R]: mapaR });
      l = await linha(c);
      expect(l[COL_R]).toEqual(mapaR);
      expect(l[COL_I], "a primeira coluna não mexe").toEqual(mapa);
      // as duas juntas, e depois limpar
      const r3 = await salvar(c, { [COL_I]: {}, [COL_R]: {} }, { [COL_I]: mapa, [COL_R]: mapaR });
      expect(r3.erro).toBeNull();
      expect(r3.rows[0].r.gravadas).toEqual([COL_I, COL_R].sort());
      l = await linha(c);
      expect(l[COL_I]).toEqual({});
      expect(l[COL_R]).toEqual({});
      // o limite exato passa: 60 colunas, 60 destinos de 80 letras, chave de 80 letras
      const limite = { ["k".repeat(80)]: Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0") + "d".repeat(78)), ...gruda(59, (i) => `col_${i}`) };
      expect((await salvar(c, { [COL_I]: limite }, { [COL_I]: {} })).erro).toBeNull();
      expect((await linha(c))[COL_I]).toEqual(limite);
      // controles positivos das recusas acima: chave/destino parecidos com `__proto__` (e nomes de Object.prototype) são texto comum e PASSAM (só a string `__proto__` é recusada)
      for (const ok of [{ proto: ["b"] }, { a: ["_proto_"] }, { __proto: ["b__"] }, { constructor: ["prototype"], toString: ["valueOf"] }]) {
        const r = await salvar(c, { [COL_R]: ok }, { [COL_R]: {} });
        expect(r.erro, JSON.stringify(ok)).toBeNull();
        expect((await linha(c))[COL_R]).toEqual(ok);
        expect((await salvar(c, { [COL_R]: {} }, { [COL_R]: ok })).erro).toBeNull();
      }
    });
  });

  it("[decisão 3] fora do motor do kanban: gatilho `trg_kanban_config` sem `transicoes`; md5 de fn_kanban_config/fn_kanban_chave_protegida iguais antes e depois; chave LIGADA: o Salvar não pede chave e nenhum card muda de status", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const FN = ["public.fn_kanban_config()", "public.fn_kanban_chave_protegida()"];
      const md5s = async (sigs: string[]) => {
        const out: Array<string | null> = [];
        for (const f of sigs) out.push(await md5Fn(c, f)); // em série: a mesma conexão
        return out;
      };
      const antes = await md5s(FN);
      await estadoDepois(c);
      expect(await md5s(FN), "funções do motor intocadas pela migration").toEqual(antes);
      const trg = (await c.query(`SELECT tgname, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgrelid = 'public.tenant_config'::regclass AND NOT tgisinternal`)).rows;
      expect(trg.length).toBeGreaterThan(0);
      for (const t of trg) expect(t.def, t.tgname).not.toMatch(/transicoes/);
      expect((trg.find((t) => t.tgname === "trg_kanban_config")!.def as string)).not.toMatch(/transicoes/);

      await comoUsuario(c);
      await ligaChave(c);
      const porStatus = async () => (await c.query("SELECT coalesce(status_desenvolvimento, '(nulo)') AS s, count(*)::int AS n FROM public.modelos WHERE tenant_id = $1 GROUP BY 1 ORDER BY 1", [T])).rows;
      const foto = await porStatus();
      const l = await linha(c);
      expect(l.kanban_automatico).toBe(true);
      const r = await salvar(c, { [COL_I]: { em_modelagem: ["aprovado"] }, [COL_R]: { novo: ["aprovado"] } }, { [COL_I]: {}, [COL_R]: {} }, null); // chave NULL: não é coluna do kanban
      expect(r.erro).toBeNull();
      expect(await porStatus(), "nenhum modelo mudou de status").toEqual(foto);
      // contraste: uma coluna do kanban EXIGE a chave (quem mexe no motor tem de saber o estado dela)
      const k = await salvar(c, { kanban_requisitos: l.kanban_requisitos }, { kanban_requisitos: l.kanban_requisitos }, null);
      expect(k.erro?.code).toBe("P0001");
    });
  });

  it("recusa P0001 em PT e NADA grava (nem a coluna boa enviada junto): null, [], \"x\", 1, true, {a:\"b\"}, {a:[1]}, {a:[null]}, {a:[[\"b\"]]}, {a:{}}, {a:[\"\"]}, {a:[\"  \"]}, {\"\":[\"b\"]}, chave só de espaços, 61 chaves, 61 destinos, chave/destino de 81 letras, __proto__ (chave e destino)", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const inicial = await linha(c);
      const ruins: Array<[string, unknown]> = [
        ["null", null], ["lista []", []], ["texto", "x"], ["número", 1], ["true", true],
        ["valor texto", { a: "b" }], ["destino número", { a: [1] }], ["destino null", { a: [null] }], ["destino lista", { a: [["b"]] }], ["valor objeto", { a: {} }], ["destino vazio", { a: [""] }],
        ["destino só espaço", { a: ["  "] }], ["chave vazia", { "": ["b"] }], ["chave só espaço", { "   ": ["b"] }],
        ["61 chaves", gruda(61, (i) => `col_${i}`)],
        ["61 destinos", { a: Array.from({ length: 61 }, (_, i) => `d${i}`) }],
        ["chave de 81 letras", { ["k".repeat(81)]: ["b"] }],
        ["destino de 81 letras", { a: ["d".repeat(81)] }],
        ["chave __proto__", JSON.parse('{"__proto__":["b"]}')],
        ["destino __proto__", { a: ["__proto__"] }],
      ];
      for (const col of CORVO2_COLUNAS) {
        for (const [rot, v] of ruins) {
          // enviada JUNTO com uma coluna boa (timezone igual ao vivo): a recusa vale para a chamada inteira
          const mud = JSON.parse(JSON.stringify({ timezone: inicial.timezone, [col]: v })); // JSON.parse mantém `__proto__` como chave PRÓPRIA (é o que chega do site)
          const r = await salvar(c, mud, { timezone: inicial.timezone, [col]: {} });
          expect(r.erro?.code, `${col}: ${rot}`).toBe("P0001");
          expect(r.erro?.message, `${col}: ${rot}`).toMatch(/inválid/);
        }
      }
      const depois = await linha(c);
      expect(depois, "nada gravou (nenhuma coluna da linha mudou)").toEqual(inicial);
      // o ramo novo tem mensagem própria para a lista malformada (não a genérica) e a do tipo errado cita o campo
      const tipo = await salvar(c, { [COL_I]: [] }, { [COL_I]: {} });
      expect(tipo.erro?.message).toContain(`Formato inválido para o campo "${COL_I}"`);
      const lista = await salvar(c, { [COL_I]: { a: "b" } }, { [COL_I]: {} });
      expect(lista.erro?.message).toContain("Lista \"pode ir para\" inválida");
    });
  });

  it("chave desconhecida em `_mudancas` continua recusada (lista branca) mesmo com uma chave nova válida junto; sem a base da chave = P0001; coluna fora do board NÃO é conferida (decisão 5: grava)", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const inicial = await linha(c);
      for (const k of ["kanban_transicoes_x", "transicoes", "revenda_transicoes", "__proto__", "kanban_transicao"]) {
        const r = await salvar(c, JSON.parse(`{"${COL_I}": {"a":["b"]}, "${k}": {"a":["b"]}}`), JSON.parse(`{"${COL_I}": {}, "${k}": {}}`));
        expect(r.erro?.code, k).toBe("P0001");
        expect(r.erro?.message, k).toContain("não pode ser salvo");
      }
      const semBase = await salvar(c, { [COL_I]: { a: ["b"] } }, {});
      expect(semBase.erro?.code).toBe("P0001");
      expect(semBase.erro?.message).toContain("Falta o valor carregado");
      expect(await linha(c)).toEqual(inicial);
      // a key não precisa existir no board desta loja (o leitor filtra): grava
      const fora = { coluna_que_nao_existe: ["outra_que_tambem_nao"] };
      expect((await salvar(c, { [COL_I]: fora }, { [COL_I]: {} })).erro).toBeNull();
      expect((await linha(c))[COL_I]).toEqual(fora);
    });
  });

  it("[RF-5] CAS: base {} com o vivo {a:[b]} e mudança {a:[c]} → P0409 `conflito_versao: config_loja` DETAIL da coluna, nada grava; convergência passa; colunas INDEPENDENTES dos requisitos", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      await c.query(`UPDATE public.tenant_config SET ${COL_I} = '{"a":["b"]}'::jsonb WHERE tenant_id = $1`, [T]);
      const r = await salvar(c, { [COL_I]: { a: ["c"] } }, { [COL_I]: {} });
      expect(r.erro?.code).toBe("P0409");
      expect(r.erro?.message).toBe("conflito_versao: config_loja");
      expect(r.erro?.detail).toBe(COL_I);
      expect((await linha(c))[COL_I]).toEqual({ a: ["b"] });
      // a coluna dos comprados tem o próprio DETAIL
      await c.query(`UPDATE public.tenant_config SET ${COL_R} = '{"a":["b"]}'::jsonb WHERE tenant_id = $1`, [T]);
      const rr = await salvar(c, { [COL_R]: { a: ["c"] } }, { [COL_R]: {} });
      expect(rr.erro?.detail).toBe(COL_R);
      // as duas em conflito: DETAIL com as duas
      const dois = await salvar(c, { [COL_I]: { a: ["c"] }, [COL_R]: { a: ["c"] } }, { [COL_I]: {}, [COL_R]: {} });
      expect(dois.erro?.code).toBe("P0409");
      expect(new Set((dois.erro?.detail ?? "").split(","))).toEqual(new Set([COL_I, COL_R]));
      // convergência: outra pessoa já gravou exatamente o que eu quero gravar; ordem das chaves não conta (jsonb)
      expect((await salvar(c, { [COL_I]: { a: ["b"] } }, { [COL_I]: {} })).erro).toBeNull();
      // base igual ao vivo (mesmo objeto com as chaves em outra ordem) = sem conflito
      await c.query(`UPDATE public.tenant_config SET ${COL_I} = '{"x":["1"],"y":["2"]}'::jsonb WHERE tenant_id = $1`, [T]);
      expect((await salvar(c, { [COL_I]: { y: ["2"], x: ["1", "3"] } }, { [COL_I]: { y: ["2"], x: ["1"] } })).erro).toBeNull();
      // mudança só nos requisitos, com as transições alteradas por OUTRA pessoa depois da carga: grava (colunas independentes)
      const a = await linha(c);
      await c.query(`UPDATE public.tenant_config SET ${COL_I} = '{"zz":["yy"]}'::jsonb WHERE tenant_id = $1`, [T]);
      const req = { ...(a.kanban_requisitos ?? {}), teste_corvo2: ["x"] };
      const ok = await salvar(c, { kanban_requisitos: req }, { kanban_requisitos: a.kanban_requisitos ?? {} }, a.kanban_automatico);
      expect(ok.erro, "kanban_requisitos × kanban_transicoes não conflitam").toBeNull();
      const l = await linha(c);
      expect(l.kanban_requisitos).toEqual(req);
      expect(l[COL_I], "a lista da outra pessoa ficou").toEqual({ zz: ["yy"] });
    });
  });

  it("Auditoria: depois do Salvar há 1 evento novo em `audit_log` (tenant_config, editar, autor = quem salvou, nome não nulo, dados com a coluna de/para); mesmo valor ou recusa = nenhum evento", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const inicial = await linha(c);
      const eventos = async (col: string) =>
        (await c.query(`SELECT user_id, user_nome, acao, entidade, tabela, tenant_id, registro_id, dados FROM public.audit_log WHERE tabela = 'tenant_config' AND tenant_id = $1 AND dados ? $2`, [T, col])).rows;
      const nome = (await um<{ n: string }>(c, "SELECT coalesce(nome, email) AS n FROM public.users WHERE id = $1", [USER_TESTE])).n;
      for (const col of CORVO2_COLUNAS) {
        const antes = (await eventos(col)).length;
        const mapa = { em_modelagem: ["aprovado", "stand_by"] };
        expect((await salvar(c, { [col]: mapa }, { [col]: {} })).erro).toBeNull();
        const evs = await eventos(col);
        expect(evs.length - antes, `${col}: 1 evento novo`).toBe(1);
        const e = evs.find((x) => JSON.stringify(x.dados[col].para) === JSON.stringify(mapa))!;
        expect(e, col).toBeDefined();
        expect(Object.keys(e.dados), "só a coluna que mudou entra no de/para").toEqual([col]);
        expect(e.dados[col]).toEqual({ de: {}, para: mapa });
        expect(e.user_id, "autor = quem salvou").toBe(USER_TESTE);
        expect(e.user_nome).toBe(nome);
        expect(e.user_nome).not.toBeNull();
        expect([e.acao, e.entidade, e.tabela, e.tenant_id, e.registro_id]).toEqual(["editar", "Configuração da Loja", "tenant_config", T, inicial.id]);
        // mesmo valor / recusa: nenhum evento novo
        expect((await salvar(c, { [col]: mapa }, { [col]: mapa })).erro).toBeNull();
        expect((await salvar(c, { [col]: [] }, { [col]: mapa })).erro?.code).toBe("P0001");
        expect((await eventos(col)).length).toBe(antes + 1);
      }
    });
  });

  it("[decisão 8] reset: `_wipe_tenant_core` e `reset_loja` NÃO citam transicoes nem kanban_requisitos, e os md5 deles são os mesmos antes e depois da migration; a linha de tenant_config sobrevive ao wipe (default {} em loja nova)", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const SIGS = ["public._wipe_tenant_core(uuid,boolean)", "public.reset_loja(uuid)", "public._seed_tenant_defaults(uuid)"];
      const md5s = async () => {
        const out: Array<string | null> = [];
        for (const s of SIGS) out.push(await md5Fn(c, s)); // em série: a mesma conexão
        return out;
      };
      const antes = await md5s();
      for (const m of antes) expect(m).not.toBeNull();
      await estadoDepois(c);
      expect(await md5s(), "a migration não mexe em reset/seed").toEqual(antes);
      for (const s of SIGS.slice(0, 2)) {
        const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [s])).d;
        expect(def, s).not.toMatch(/transicoes/);
        expect(def, s).not.toMatch(/kanban_requisitos/);
      }
      // a semente da loja nova (INSERT só com tenant_id) nasce com {} nas 2 colunas: nenhuma função insere em tenant_config SEM lista de colunas nem usa o tipo-linha (NOT NULL novo não quebra nada)
      const sem = (
        await c.query(
          `SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
              AND (p.prosrc ~* 'tenant_config\\s*%\\s*rowtype' OR p.prosrc ~* 'populate_record\\w*\\(\\s*(null::)?(public\\.)?tenant_config'
                   OR p.prosrc ~* 'insert\\s+into\\s+(public\\.)?tenant_config\\s*(select|values|default)')`,
        )
      ).rows;
      expect(sem, "funções que quebrariam com coluna NOT NULL nova").toEqual([]);
      const novo = (await um<{ a: unknown; b: unknown }>(c, `WITH n AS (INSERT INTO public.tenant_config (tenant_id) SELECT id FROM public.tenants t WHERE NOT EXISTS (SELECT 1 FROM public.tenant_config x WHERE x.tenant_id = t.id) LIMIT 1 RETURNING ${COL_I} AS a, ${COL_R} AS b) SELECT coalesce((SELECT a FROM n), '{}'::jsonb) AS a, coalesce((SELECT b FROM n), '{}'::jsonb) AS b`));
      expect(novo).toEqual({ a: {}, b: {} });
    });
  });

  it("locks: o Salvar das transições segura no máximo RowExclusive em tenant_config (nenhuma trava de tabela)", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const locks = async () => (await c.query(`SELECT mode FROM pg_locks WHERE pid = pg_backend_pid() AND locktype = 'relation' AND relation = 'public.tenant_config'::regclass`)).rows.map((r) => r.mode as string);
      const basePrev = await locks(); // com o gancho (ou a ida na própria txn) já há AccessExclusive: só vale o que o Salvar acrescenta
      expect((await salvar(c, { [COL_I]: { a: ["b"] } }, { [COL_I]: {} })).erro).toBeNull();
      const novos = (await locks()).filter((m) => !basePrev.includes(m));
      for (const m of novos) expect(["AccessShareLock", "RowShareLock", "RowExclusiveLock"]).toContain(m);
    });
  });
});

// ───────────────────────────────────────── permissão, isolamento entre lojas, site velho × banco novo
describe.skipIf(!RODA)("460000 corvo_transicoes — permissão, isolamento entre lojas e compatibilidade com o site velho (cópia local, txn revertida)", () => {
  it("[permissão] quem não é administrador da loja (usuário comum, sem JWT) não grava: 42501 e nada muda; o admin da loja (não super) grava; super admin grava", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const inicial = await linha(c);
      const mud = { [COL_I]: { a: ["b"] } };
      await usuarioLoja(c, U_COMUM, T, false);
      const comum = await salvar(c, mud, { [COL_I]: {} });
      expect(comum.erro?.code).toBe("42501");
      await semUsuario(c);
      const anon = await salvar(c, mud, { [COL_I]: {} });
      expect(anon.erro?.code).toBe("42501");
      expect(await linha(c), "nada gravou").toEqual(inicial);
      await usuarioLoja(c, U_ADMIN, T, true);
      expect((await salvar(c, mud, { [COL_I]: {} })).erro, "admin da loja (tenant_admin)").toBeNull();
      expect((await linha(c))[COL_I]).toEqual(mud[COL_I]);
      await comoUsuario(c);
      expect((await salvar(c, { [COL_R]: { a: ["b"] } }, { [COL_R]: {} })).erro, "super admin").toBeNull();
    });
  });

  it("[permissão] caminho CRU (UPDATE como `authenticated`): usuário comum atualiza 0 linhas (RLS); o admin da loja até grava objeto válido, mas o CHECK barra o que não é objeto", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await usuarioLoja(c, U_COMUM, T, false);
      const r = await comoAuthenticated(c, () => c.query(`UPDATE public.tenant_config SET ${COL_I} = '{"a":["b"]}'::jsonb WHERE tenant_id = $1`, [T]));
      expect(r.rowCount, "RLS: não-admin não atualiza").toBe(0);
      await usuarioLoja(c, U_ADMIN, T, true);
      const ok = await comoAuthenticated(c, () => c.query(`UPDATE public.tenant_config SET ${COL_I} = '{"a":["b"]}'::jsonb WHERE tenant_id = $1`, [T]));
      expect(ok.rowCount).toBe(1);
      for (const v of ["[]", '"x"', "null"]) {
        const ruim = await comoAuthenticated(c, () => tenta(c, `UPDATE public.tenant_config SET ${COL_I} = $1::jsonb WHERE tenant_id = $2`, [v, T]));
        expect(ruim.erro?.code, v).toBe("23514");
      }
    });
  });

  it("[isolamento] admin de OUTRA loja: salvar com o código da Loja Teste é RECUSADO (P0001 'loja ativa mudou'); o usuário comum dela recebe 42501; nenhuma loja muda, nenhum evento de Auditoria", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const fotoLojas = async () => (await c.query(`SELECT tenant_id, ${COL_I}, ${COL_R} FROM public.tenant_config ORDER BY tenant_id`)).rows;
      const foto = await fotoLojas();
      expect(foto.length, "a cópia tem mais de uma loja").toBeGreaterThan(1);
      const ev = async () => (await c.query("SELECT count(*)::int AS n FROM public.audit_log WHERE tabela = 'tenant_config' AND (dados ? $1 OR dados ? $2)", [COL_I, COL_R])).rows[0].n as number;
      const evAntes = await ev();
      await usuarioLoja(c, U_ADMIN_B, OUTRA_LOJA, true);
      const r = await salvar(c, { [COL_I]: { a: ["b"] } }, { [COL_I]: {} }, null, T);
      expect(r.erro?.code).toBe("P0001");
      expect(r.erro?.message).toContain("loja ativa mudou");
      await usuarioLoja(c, U_COMUM_B, OUTRA_LOJA, false);
      expect((await salvar(c, { [COL_I]: { a: ["b"] } }, { [COL_I]: {} }, null, OUTRA_LOJA)).erro?.code).toBe("42501");
      expect((await salvar(c, { [COL_I]: { a: ["b"] } }, { [COL_I]: {} }, null, T)).erro?.code).toBe("42501");
      expect(await fotoLojas(), "nenhuma loja mudou").toEqual(foto);
      expect(await ev(), "nem evento de Auditoria").toBe(evAntes);
    });
  });

  it("[isolamento] o admin de uma loja grava SÓ a linha dela (as demais ficam idênticas) e NÃO enxerga a linha de outra loja (RLS de leitura)", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const demais = async () => (await c.query("SELECT to_jsonb(tc) AS j FROM public.tenant_config tc WHERE tenant_id <> $1 ORDER BY tenant_id", [OUTRA_LOJA])).rows;
      const foto = await demais();
      expect(foto.length).toBeGreaterThan(0);
      await usuarioLoja(c, U_ADMIN_B, OUTRA_LOJA, true);
      const mapa = { novo: ["aprovado"] };
      const r = await salvar(c, { [COL_R]: mapa }, { [COL_R]: (await linha(c, OUTRA_LOJA))[COL_R] }, null, OUTRA_LOJA);
      expect(r.erro).toBeNull();
      expect((await linha(c, OUTRA_LOJA))[COL_R]).toEqual(mapa);
      expect(await demais(), "as outras lojas ficam como estavam").toEqual(foto);
      const ve = await comoAuthenticated(c, async () => (await c.query("SELECT tenant_id FROM public.tenant_config")).rows.map((x) => x.tenant_id as string));
      expect(ve, "só a própria loja").toEqual([OUTRA_LOJA]);
      // Auditoria: o evento é da loja dela, com o autor dela
      const e = (await c.query("SELECT user_id, tenant_id FROM public.audit_log WHERE tabela = 'tenant_config' AND dados ? $1 AND tenant_id = $2", [COL_R, OUTRA_LOJA])).rows;
      expect(e.length).toBe(1);
      expect(e[0].user_id).toBe(U_ADMIN_B);
    });
  });

  it("[site velho] com a 460000 viva, Salvar SEM as chaves novas (kanban + requisitos + loss_padrao + o resto) NÃO apaga as 2 colunas e devolve só as gravadas", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const mI = { em_modelagem: ["aprovado", "stand_by"] };
      const mR = { novo: ["aprovado"] };
      await c.query(`UPDATE public.tenant_config SET ${COL_I} = $1::jsonb, ${COL_R} = $2::jsonb WHERE tenant_id = $3`, [JSON.stringify(mI), JSON.stringify(mR), T]);
      const a = await linha(c);
      // o que o site velho manda hoje: status_kanban + kanban_requisitos (com a chave), o tab_labels, o loss_padrao, o keywords
      const status = a.status_kanban ?? null;
      const r1 = await salvar(c, { status_kanban: status, kanban_requisitos: a.kanban_requisitos }, { status_kanban: status, kanban_requisitos: a.kanban_requisitos }, a.kanban_automatico);
      expect(r1.erro).toBeNull();
      expect(r1.rows[0].r.gravadas).toEqual(["kanban_requisitos", "status_kanban"]);
      expect(Object.keys(r1.rows[0].r.valores).sort()).toEqual(["kanban_requisitos", "status_kanban"]);
      const r2 = await salvar(c, { tab_labels: { ...(a.tab_labels ?? {}), teste_corvo2: "x" }, loss_padrao: 4, keywords: "kw corvo2" }, { tab_labels: a.tab_labels ?? {}, loss_padrao: a.loss_padrao ?? null, keywords: a.keywords ?? null });
      expect(r2.erro).toBeNull();
      const l = await linha(c);
      expect(l[COL_I]).toEqual(mI);
      expect(l[COL_R]).toEqual(mR);
      // e os upserts crus que o site velho ainda faz (só as colunas dele): `ON CONFLICT DO UPDATE SET <só as dele>`
      await c.query(`INSERT INTO public.tenant_config (tenant_id, tamanhos_grade) VALUES ($1, $2::jsonb) ON CONFLICT (tenant_id) DO UPDATE SET tamanhos_grade = EXCLUDED.tamanhos_grade`, [T, JSON.stringify(l.tamanhos_grade ?? ["P", "M", "G"])]);
      await c.query(`INSERT INTO public.tenant_config (tenant_id, confeccao_prioridade) VALUES ($1, $2::jsonb) ON CONFLICT (tenant_id) DO UPDATE SET confeccao_prioridade = EXCLUDED.confeccao_prioridade`, [T, JSON.stringify(l.confeccao_prioridade ?? [])]);
      await c.query(`UPDATE public.tenant_config SET sku_config = sku_config, tamanhos_sku = tamanhos_sku WHERE tenant_id = $1`, [T]);
      const l2 = await linha(c);
      expect(l2[COL_I]).toEqual(mI);
      expect(l2[COL_R]).toEqual(mR);
    });
  });

  it("[site velho] o MESMO conjunto de Salvares antigos dá o MESMO resultado (retorno, erro e linha sem as 2 colunas novas) com a 460000 viva e depois do `_down`; o site novo contra o banco velho é recusado", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const a = await linha(c);
      const casos: Array<[string, object, object, boolean | null]> = [
        ["fuso", { timezone: "America/Manaus" }, { timezone: a.timezone }, null],
        ["loss 6", { loss_padrao: 6 }, { loss_padrao: a.loss_padrao ?? null }, null],
        ["loss inválido", { loss_padrao: 150 }, { loss_padrao: a.loss_padrao ?? null }, null],
        ["loss texto", { loss_padrao: "x" }, { loss_padrao: a.loss_padrao ?? null }, null],
        ["tab_labels", { tab_labels: { ...(a.tab_labels ?? {}), teste_corvo2: "x" } }, { tab_labels: a.tab_labels ?? {} }, null],
        ["keywords", { keywords: "kw" }, { keywords: a.keywords ?? null }, null],
        ["insumos vazio", { insumos_padrao: [] }, { insumos_padrao: a.insumos_padrao ?? [] }, null],
        ["requisitos sem chave", { kanban_requisitos: a.kanban_requisitos }, { kanban_requisitos: a.kanban_requisitos }, null],
        ["requisitos com chave", { kanban_requisitos: a.kanban_requisitos }, { kanban_requisitos: a.kanban_requisitos }, a.kanban_automatico],
        ["conflito", { modo_oc_rolo: "oc" }, { modo_oc_rolo: a.modo_oc_rolo === "oc" ? "rolo" : "oc" }, null],
        ["fora da lista", { coluna_x: 1 }, { coluna_x: null }, null],
        ["vazio", {}, {}, null],
      ];
      const SEM = (l: Record<string, any>) => {
        const { [COL_I]: _i, [COL_R]: _r, ...resto } = l;
        return resto;
      };
      const roda = async () => {
        const out: Record<string, unknown> = {};
        for (const [rot, mud, base, chave] of casos) {
          await c.query("SAVEPOINT caso_velho");
          const r = await salvar(c, mud, base, chave);
          out[rot] = { erro: r.erro, retorno: r.rows[0]?.r ?? null, linha: SEM(await linha(c)) };
          await c.query("ROLLBACK TO SAVEPOINT caso_velho");
        }
        return out;
      };
      const comNova = await roda();
      await voltaCorvo2SePreciso(c);
      expect(await md5SalvarConfigLoja(c)).toBe(CORVO2_MD5_ANTES);
      const comAntiga = await roda();
      expect(comNova).toEqual(comAntiga);
      // site NOVO + banco VELHO: a chave é recusada em PT e nada grava (as colunas ficaram inertes)
      const novo = await salvar(c, { [COL_I]: { a: ["b"] } }, { [COL_I]: {} });
      expect(novo.erro?.code).toBe("P0001");
      expect(novo.erro?.message).toContain("não pode ser salvo");
    });
  });
});

// ───────────────────────────────────────── a migration: ida, `_down`, `_down_drop`, guardas, LIFO, troca exata
describe.skipIf(!RODA)("460000 corvo_transicoes — migration (ida 2×, guardas, `_down`, `_down_drop`, LIFO; cópia local, txn revertida)", () => {
  it("ida de 3 estados: (a) sem colunas; (b) colunas já criadas com a função no ANTES (depois do `_down`); (c) tudo vivo (2× = no-op: mesmo texto, mesma ACL, mesmas colunas)", async () => {
    await withTx(async (c) => {
      await estadoAntes(c); // (a)
      const atr = await atributosScl(c);
      await aplicarArquivo(c, CORVO2_ARQ.mig);
      expect(await md5SalvarConfigLoja(c)).toBe(CORVO2_MD5_DEPOIS);
      for (const col of CORVO2_COLUNAS) expect(await colunaForma(c, col), col).toEqual({ tipo: "jsonb", nn: true, def: "'{}'::jsonb" });
      expect(await temChecks(c)).toBe(2);
      expect(await atributosScl(c), "ACL/atributos iguais na ida").toBe(atr);
      // (b) `_down` deixa as colunas e os CHECK (inertes); a ida acha tudo e só refaz a função
      await aplicarArquivo(c, CORVO2_ARQ.down);
      expect(await md5SalvarConfigLoja(c), "o `_down` devolve o texto da 400000, não o b8a42330…").toBe(CORVO2_MD5_ANTES);
      expect(await atributosScl(c), "ACL/atributos iguais no `_down`").toBe(atr);
      expect(await temColunas(c)).toBe(true);
      expect(await temChecks(c)).toBe(2);
      await aplicarArquivo(c, CORVO2_ARQ.mig);
      expect(await md5SalvarConfigLoja(c)).toBe(CORVO2_MD5_DEPOIS);
      // (c) tudo vivo: reaplicar não muda nada
      const def1 = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG])).d;
      await aplicarArquivo(c, CORVO2_ARQ.mig);
      const def2 = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG])).d;
      expect(def2).toBe(def1);
      expect(await atributosScl(c)).toBe(atr);
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'salvar_config_loja'")).n).toBe(1);
      // anon nunca executa; authenticated executa
      const priv = await um<{ anon: boolean; auth: boolean; pub: boolean }>(c, `SELECT has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon, has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth, has_function_privilege('public', to_regprocedure($1), 'EXECUTE') AS pub`, [SIG]);
      expect(priv).toEqual({ anon: false, auth: true, pub: false });
      const d = await um<{ sd: boolean; cfg: string[] }>(c, "SELECT prosecdef AS sd, proconfig AS cfg FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG]);
      expect(d).toEqual({ sd: true, cfg: ["search_path=public"] });
    });
  });

  it("[troca exata] o texto novo = o da 400000 + SÓ as 3 inserções (desfazendo-as na mão volta ao md5 DEPOIS da 400000); nada em `c_kanban`; ramo novo ANTES do `ELSE` genérico", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const d = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG])).d;
      expect(md5Texto(d), "o md5 do texto do catálogo bate com o do registro").toBe(CORVO2_MD5_DEPOIS);
      const iRamo = d.indexOf("      WHEN 'kanban_transicoes', 'revenda_kanban_transicoes' THEN\n");
      const iElse = d.indexOf("      ELSE\n        -- revenda_campos, kanban_requisitos,");
      expect(iRamo).toBeGreaterThan(0);
      expect(iElse).toBeGreaterThan(iRamo);
      expect(d.indexOf("WHEN 'loss_padrao' THEN")).toBeLessThan(iRamo); // o ramo novo vem depois dos ramos de antes
      let rev = d.slice(0, iRamo) + d.slice(iElse); // (1) sem o ramo da validação
      rev = rev.replace(",\n    'kanban_transicoes', 'revenda_kanban_transicoes'];", "];"); // (2) sem as 2 chaves da lista branca
      rev = rev.replace(/ELSE loss_padrao END,\n {4}kanban_transicoes = CASE[^\n]*\n {4}revenda_kanban_transicoes = CASE[^\n]*\n {2}WHERE/, "ELSE loss_padrao END\n  WHERE"); // (3) sem as 2 linhas do UPDATE
      expect(md5Texto(rev), "desfeitas as 3 inserções, volta EXATAMENTE ao texto da 400000").toBe(DEPOIS400);
      const ck = d.match(/c_kanban constant text\[\] := ARRAY\[([^\]]*)\]/)!;
      expect(ck[1]).not.toMatch(/transicoes/);
      const pm = d.match(/c_permitidas constant text\[\] := ARRAY\[([^\]]*)\]/)!;
      expect(pm[1]).toMatch(/'loss_padrao',\s+'kanban_transicoes', 'revenda_kanban_transicoes'$/);
    });
  });

  it("guarda `corvo460_fn`: na cópia CRUA (sem a 400000, md5 b8a42330…) e com texto estranho a ida RECUSA (P0001) e NADA muda — nem as colunas", async () => {
    await withTx(async (c) => {
      await estadoCru(c);
      const cru = await md5SalvarConfigLoja(c);
      await expect(aplicarArquivo(c, CORVO2_ARQ.mig)).rejects.toThrow(/corvo460_fn/);
      expect(await md5SalvarConfigLoja(c)).toBe(cru);
      expect(await temColunas(c), "a guarda vem ANTES do ALTER").toBe(false);
      // com a 400000 viva mas OUTRA frente por cima (texto estranho)
      await aplicaLossg(c, "400000");
      await c.query(
        `DO $t$ DECLARE d text := pg_get_functiondef(to_regprocedure('${SIG}'));
         BEGIN EXECUTE replace(d, 'Recarregue a página antes de salvar o Kanban', 'Recarregue a pagina antes de salvar o Kanban'); END $t$`,
      );
      const estranho = await md5SalvarConfigLoja(c);
      expect(estranho).not.toBe(CORVO2_MD5_ANTES);
      await expect(aplicarArquivo(c, CORVO2_ARQ.mig)).rejects.toThrow(/corvo460_fn/);
      expect(await md5SalvarConfigLoja(c)).toBe(estranho);
      expect(await temColunas(c)).toBe(false);
      // o `_down` também recusa texto estranho (corvo460_down)
      await expect(aplicarArquivo(c, CORVO2_ARQ.down)).rejects.toThrow(/corvo460_down/);
    });
  });

  it("guarda `corvo460_col`: coluna já existente com OUTRA forma (tipo, anulável, default) ou CHECK com outra definição → P0001 e nada muda", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const tenta1 = async (ddl: string[], campo: RegExp) => {
        await c.query("SAVEPOINT col_ruim");
        for (const s of ddl) await c.query(s);
        await expect(aplicarArquivo(c, CORVO2_ARQ.mig)).rejects.toThrow(campo);
        expect(await md5SalvarConfigLoja(c)).toBe(CORVO2_MD5_ANTES);
        await c.query("ROLLBACK TO SAVEPOINT col_ruim");
      };
      await tenta1([`ALTER TABLE public.tenant_config ADD COLUMN ${COL_I} text`], /corvo460_col/); // tipo
      await tenta1([`ALTER TABLE public.tenant_config ADD COLUMN ${COL_R} jsonb`], /corvo460_col/); // anulável e sem default
      await tenta1([`ALTER TABLE public.tenant_config ADD COLUMN ${COL_R} jsonb NOT NULL DEFAULT '[]'::jsonb`], /corvo460_col/); // default errado
      await tenta1(
        [
          `ALTER TABLE public.tenant_config ADD COLUMN ${COL_I} jsonb NOT NULL DEFAULT '{}'::jsonb`,
          `ALTER TABLE public.tenant_config ADD CONSTRAINT ${CORVO2_CHECKS[0]} CHECK (jsonb_typeof(${COL_I}) IN ('object', 'array'))`,
        ],
        /corvo460_col/,
      ); // CHECK frouxo
    });
  });

  it("pós-condição `corvo460_pos`: se o texto gravado não for o esperado a ida levanta P0001 e volta tudo (a txn do arquivo é atômica)", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const txt = lerArq(CORVO2_ARQ.mig);
      const i = txt.indexOf("DO $pos$");
      expect(i).toBeGreaterThan(0);
      const adulterada = txt.slice(0, i) + txt.slice(i).replace(CORVO2_MD5_DEPOIS, "0".repeat(32));
      const { aplicarSql } = await import("./mig-txn");
      await expect(aplicarSql(c, adulterada, "460000 adulterada")).rejects.toThrow(/corvo460_pos/);
      expect(await md5SalvarConfigLoja(c), "o SAVEPOINT do harness desfez a função").toBe(CORVO2_MD5_ANTES);
      expect(await temColunas(c), "e as colunas").toBe(false);
    });
  });

  it("`_down`: devolve o texto da 400000 (md5 163068aa…, com loss_padrao), a Config da Loja volta a RECUSAR as chaves novas, as colunas FICAM com o dado; 2× = idempotente; reaplicar a ida mantém o dado", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await comoUsuario(c);
      const mapa = { em_modelagem: ["aprovado"] };
      await c.query(`UPDATE public.tenant_config SET ${COL_I} = $1::jsonb WHERE tenant_id = $2`, [JSON.stringify(mapa), T]);
      await aplicarArquivo(c, CORVO2_ARQ.down);
      expect(await md5SalvarConfigLoja(c)).toBe(CORVO2_MD5_ANTES);
      expect(CORVO2_MD5_ANTES).toBe("163068aa89de84c98fd1192e1ca18f35");
      expect(await temColunas(c)).toBe(true);
      expect(await temChecks(c)).toBe(2);
      expect((await linha(c))[COL_I]).toEqual(mapa);
      const r = await salvar(c, { [COL_I]: {} }, { [COL_I]: mapa });
      expect(r.erro?.code).toBe("P0001");
      expect(r.erro?.message).toContain("não pode ser salvo");
      // a 400000 continua funcionando por cima do `_down` (o loss_padrao não se perde)
      expect((await salvar(c, { loss_padrao: 4 }, { loss_padrao: (await linha(c)).loss_padrao ?? null })).erro).toBeNull();
      await aplicarArquivo(c, CORVO2_ARQ.down); // 2ª vez: aceita o próprio ANTES
      expect(await md5SalvarConfigLoja(c)).toBe(CORVO2_MD5_ANTES);
      await aplicarArquivo(c, CORVO2_ARQ.mig);
      expect(await md5SalvarConfigLoja(c)).toBe(CORVO2_MD5_DEPOIS);
      expect((await linha(c))[COL_I]).toEqual(mapa);
    });
  });

  it("`_down_drop`: exige a GUC e o `_down` antes; recusa enquanto OUTRA função citar kanban_transicoes; com tudo certo apaga CHECK e colunas; 2× = no-op; a ida volta a funcionar do zero", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      // sem a GUC
      await expect(aplicarArquivo(c, CORVO2_ARQ.drop!)).rejects.toThrow(/corvo460_down_drop.*confirme/);
      // com a GUC mas com a função ainda no DEPOIS (esqueceu o `_down`)
      await c.query("SELECT set_config($1, 'sim', true)", [CORVO2_DROP_GUC]);
      await expect(aplicarArquivo(c, CORVO2_ARQ.drop!)).rejects.toThrow(/corvo460_down_drop.*rode o _down antes/);
      expect(await temColunas(c)).toBe(true);
      // com o `_down` feito, mas outra função cita (ex.: um leitor futuro)
      await aplicarArquivo(c, CORVO2_ARQ.down);
      await c.query("CREATE FUNCTION public._t_cita_transicoes() RETURNS int LANGUAGE sql AS $f$ SELECT 1 /* revenda_kanban_transicoes */ $f$");
      await expect(aplicarArquivo(c, CORVO2_ARQ.drop!)).rejects.toThrow(/funcoes ainda citam kanban_transicoes \(_t_cita_transicoes\)/);
      expect(await temColunas(c)).toBe(true);
      await c.query("DROP FUNCTION public._t_cita_transicoes()");
      // apaga (num ALTER só): CHECK e colunas
      await aplicarArquivo(c, CORVO2_ARQ.drop!);
      expect(await temColunas(c)).toBe(false);
      expect(await temChecks(c)).toBe(0);
      expect(await md5SalvarConfigLoja(c)).toBe(CORVO2_MD5_ANTES);
      await aplicarArquivo(c, CORVO2_ARQ.drop!); // 2ª vez: nada a apagar
      await c.query("SELECT set_config($1, '', true)", [CORVO2_DROP_GUC]);
      await aplicarArquivo(c, CORVO2_ARQ.mig);
      expect(await md5SalvarConfigLoja(c)).toBe(CORVO2_MD5_DEPOIS);
      expect(await temChecks(c)).toBe(2);
    });
  });

  it("`_down_drop` roda também com a função na ORDEM do harness (depois do `400000_down`, no b8a42330…) — é o caso do `dropLossgSePreciso`", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await dropLossgSePreciso(c); // 460000_down → blocos do loss `_down` → os `_down_drop` na ordem LIFO (a sucessora primeiro)
      expect(await md5SalvarConfigLoja(c)).toBe(A400.MD5[SIG].antes);
      expect(await temColunas(c)).toBe(false);
      expect(await temChecks(c)).toBe(0);
    });
  });

  it("LIFO com a 400000: com a 460000 viva, o `_down` e o `_down_drop` da 400000 RECUSAM; desfeita a 460000, o `_down` da 400000 aceita e devolve o b8a42330…", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const A = (await import("./lossg-helpers")).LOSSG_ARQUIVOS["400000"];
      await expect(aplicarArquivo(c, A.down)).rejects.toThrow(/loss400_down/);
      await c.query("SELECT set_config($1, 'sim', true)", [A400.dropGuc!]);
      await expect(aplicarArquivo(c, A.drop!)).rejects.toThrow(/loss400_down_drop/);
      await c.query("SELECT set_config($1, '', true)", [A400.dropGuc!]);
      expect(await md5SalvarConfigLoja(c), "as recusas não mudaram nada").toBe(CORVO2_MD5_DEPOIS);
      await aplicarArquivo(c, CORVO2_ARQ.down);
      await aplicarArquivo(c, A.down);
      expect(await md5SalvarConfigLoja(c)).toBe(A400.MD5[SIG].antes);
    });
  });

  it("harness: `corvo2Viva` só com o DEPOIS; `aplicaCorvo2` 2× = no-op; `voltaCorvo2SePreciso` desfaz só a 460000; `md5Corvo2Sucessor` aceita o DEPOIS da 400000 e o da 460000 para um pino antigo", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      expect(await corvo2Viva(c)).toBe(false);
      await aplicaCorvo2(c);
      expect(await corvo2Viva(c)).toBe(true);
      await aplicaCorvo2(c); // no-op
      expect(await corvo2Viva(c)).toBe(true);
      await voltaCorvo2SePreciso(c);
      expect(await corvo2Viva(c)).toBe(false);
      expect(await md5SalvarConfigLoja(c), "a 400000 continua viva").toBe(DEPOIS400);
      await voltaCorvo2SePreciso(c); // no-op
      // a cadeia: antes da 400000 → DEPOIS da 400000 → DEPOIS da 460000 → DEPOIS da 993000 (campos obrigatórios, a sucessora registrada por cima da 460000; lida do registro, nunca escrita à mão)
      const DEPOIS993 = LOSSG_SUCESSORAS.find((x) => x.id === "993000")!.MD5[SIG].depois;
      expect(md5Corvo2Sucessor(SIG, A400.MD5[SIG].antes!)).toEqual([A400.MD5[SIG].antes, DEPOIS400, CORVO2_MD5_DEPOIS, DEPOIS993]);
      expect(md5Corvo2Sucessor("salvar_config_loja(uuid,jsonb,jsonb,boolean)", A400.MD5[SIG].antes!)).toEqual([A400.MD5[SIG].antes, DEPOIS400, CORVO2_MD5_DEPOIS, DEPOIS993]);
      expect(md5Corvo2Sucessor(SIG, "0".repeat(32))).toEqual(["0".repeat(32)]);
      expect(md5Corvo2Sucessor("public.outra_funcao()", A400.MD5[SIG].antes!)).toEqual([A400.MD5[SIG].antes]);
    });
  });

  it("harness com a 993000 (campos obrigatórios) viva por cima da 460000: `corvo2Viva` = true (cadeia) mas não é o texto EXATO; `aplicaCorvo2` é no-op (não reaplica a 460000 por cima); `voltaCorvo2SePreciso` desfaz a 993000 e depois a 460000 e chega ao DEPOIS da 400000", async () => {
    await withTx(async (c) => {
      const S993 = LOSSG_SUCESSORAS.find((x) => x.id === "993000")!;
      await c.query("SET LOCAL lock_timeout = '3s'");
      await voltaCorvo2SePreciso(c); // cópia local com a 993000 viva: ela sai primeiro, depois a 460000 (as colunas FICAM)
      expect(await md5SalvarConfigLoja(c), "a 400000 continua viva").toBe(DEPOIS400);
      await aplicaCorvo2(c);
      expect(await corvo2VivaExato(c)).toBe(true);
      await aplicarArquivo(c, S993.arq.mig); // a 993000 por cima da 460000, dentro da txn
      await c.query("SET LOCAL transaction_timeout = 0");
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await md5SalvarConfigLoja(c)).toBe(S993.MD5[SIG].depois);
      expect(await corvo2Viva(c), "viva pela cadeia").toBe(true);
      expect(await corvo2VivaExato(c), "mas o texto não é o da 460000").toBe(false);
      await aplicaCorvo2(c); // no-op: sem a cadeia ele tentaria a 460000 e a guarda `corvo460_fn` recusaria
      expect(await md5SalvarConfigLoja(c)).toBe(S993.MD5[SIG].depois);
      await voltaSucessorasDoCorvo2SePreciso(c); // só a sucessora: volta ao texto EXATO da 460000
      expect(await md5SalvarConfigLoja(c)).toBe(CORVO2_MD5_DEPOIS);
      await aplicarArquivo(c, S993.arq.mig);
      await c.query("SET LOCAL transaction_timeout = 0");
      await c.query("SET LOCAL lock_timeout = '3s'");
      await voltaCorvo2SePreciso(c); // LIFO: 993000 e, depois, 460000
      expect(await corvo2Viva(c)).toBe(false);
      expect(await md5SalvarConfigLoja(c), "chega ao DEPOIS da 400000").toBe(DEPOIS400);
      await voltaCorvo2SePreciso(c); // no-op
      expect(await md5SalvarConfigLoja(c)).toBe(DEPOIS400);
    });
  });
});
