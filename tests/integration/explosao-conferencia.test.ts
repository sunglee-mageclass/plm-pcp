// Frente LOSS GERAL — Task 6: migration 20261231420000_explosao_conferencia (spec §12.4). A Explosão aceita linha VAZIA (NULL = ninguém conferiu; 0 = conferi e não vai), o
// ENVIO ao PCP/corte com linha sem conferência é BLOQUEADO (`explosao_sem_conferencia`) e o Salvar entra na Auditoria. Tudo em BEGIN…ROLLBACK (withTx), SÓ na cópia local;
// a migration entra pelo `aplicarArquivo` (mig-txn: sem BEGIN/COMMIT, NUNCA \i). Rodar UM arquivo por vez, com `--no-file-parallelism`.
// Chave (`_explosao_semente_vazia()` = false) e portões ficam no BANCO; aqui o usuário é COMUM com editar `producao_explosao` (papel authenticated, como o PostgREST).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { LOSSG_ARQUIVOS, LOSSG_REG, voltaLossgDepoisDe } from "./lossg-helpers";
import { CASOS_GRUPO } from "../fixtures/explosao-conferencia-casos";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const A = LOSSG_ARQUIVOS["420000"];
const REG = LOSSG_REG["420000"]!;
const lerArq = (rel: string) => readFileSync(ROOT + rel, "utf8");

const SIG_SALVAR = "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)";
const SIG_BAIXAR = "public.baixar_estoque_tecido_corte(uuid,integer)";
const SIG_CORE_AVI = "public._salvar_explosao_aviamento_separar_core(uuid,jsonb)";
const SIG_CORE_ETQ = "public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)";
const HELPERS = [
  "public._explosao_semente_vazia()",
  "public._explosao_exige_conferencia(uuid)",
  "public._explosao_foto(uuid)",
];
const GUC_DROP = REG.dropGuc!;

// ======================================================================================================================================
// Arquivos (sem banco)
// ======================================================================================================================================
describe("420000 explosao_conferencia — arquivos (sem banco)", () => {
  it("existem a ida, o `_down` e o `_down_drop`; cada um com 1 BEGIN e 1 COMMIT em linha própria", () => {
    for (const rel of [A.mig, A.down, A.drop!]) {
      expect(existsSync(ROOT + rel), rel).toBe(true);
      const txt = lerArq(rel);
      expect((txt.match(/^BEGIN;$/gm) ?? []).length, `${rel} BEGIN`).toBe(1);
      expect((txt.match(/^COMMIT;$/gm) ?? []).length, `${rel} COMMIT`).toBe(1);
    }
  });

  it("registro: o cabeçalho ACCEPTED-MD5 diz o MESMO ANTES/DEPOIS de LOSSG_REG nas 4 funções, e cada DEPOIS aparece ≥ 2× (cabeçalho + guarda/pós)", () => {
    const txt = lerArq(A.mig);
    const cab = txt.slice(txt.indexOf("ACCEPTED-MD5"), txt.indexOf("SET client_encoding"));
    expect(Object.keys(REG.MD5)).toHaveLength(4);
    for (const [sig, { antes, depois }] of Object.entries(REG.MD5)) {
      const esc = sig.replace(/[().,]/g, "\\$&");
      const m = cab.match(new RegExp(esc + "\\n--\\s+ANTES\\s+([0-9a-f]{32})\\n--\\s+DEPOIS\\s+([0-9a-f]{32})"));
      expect(m, sig).not.toBeNull();
      expect(m![1], `${sig} ANTES`).toBe(antes);
      expect(m![2], `${sig} DEPOIS`).toBe(depois);
      expect(txt.split(depois!).length - 1, `${sig} DEPOIS ≥ 2×`).toBeGreaterThanOrEqual(2);
      // o `_down` e o `_down_drop` fixam o ANTES (e o `_down` aceita também o DEPOIS)
      expect(lerArq(A.down), `${sig} no _down`).toContain(antes);
      expect(lerArq(A.down), `${sig} DEPOIS no _down`).toContain(depois);
      expect(lerArq(A.drop!), `${sig} no _down_drop`).toContain(antes);
    }
    for (const h of HELPERS) expect(cab, h).toContain(h);
    expect(lerArq(A.drop!)).toContain(GUC_DROP);
  });

  it("RAISE de P0001 em ASCII (mensagem do erro que o front traduz) e nenhum % solto fora de placeholder", () => {
    const txt = lerArq(A.mig);
    for (const m of txt.matchAll(/RAISE EXCEPTION '(explosao_[^']*)'/g)) expect(m[1], m[0]).toMatch(/^[\x20-\x7e]*$/);
  });
});

// ======================================================================================================================================
// Ida/volta no harness
// ======================================================================================================================================
const md5De = async (c: Client, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const viva420 = async (c: Client) => {
  for (const [sig, { depois }] of Object.entries(REG.MD5)) if ((await md5De(c, sig)) !== depois) return false;
  return true;
};
async function zeraTravas(c: Client) {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}
/** Aplica SÓ a 420000 (o gancho LOSSG_TXN=1 já aplica a frente toda; sem ele, ela entra aqui) — nunca toca `tenant_config`. */
async function aplica420(c: Client) {
  await voltaLossgDepoisDe(c, "420000"); // com o gancho a 430000 (que CITA os helpers daqui) já vem viva e o `_down` desta recusa por cima dela (LIFO): ela sai primeiro; sem o gancho, no-op
  if (await viva420(c)) return;
  try {
    await aplicarArquivo(c, A.mig);
  } finally {
    await zeraTravas(c);
  }
}
async function desfaz420(c: Client) {
  try {
    await aplicarArquivo(c, A.down);
  } finally {
    await zeraTravas(c);
  }
}

type Res<R = any> = { ok: true; rows: R[] } | { ok: false; code: string; msg: string; detail: string };
/** Roda `sql` num SAVEPOINT (erro volta ao savepoint e vira dado), opcionalmente no papel `authenticated`/`anon` (o do PostgREST). */
async function chama<R = any>(c: Client, sql: string, params: any[] = [], role: "authenticated" | "anon" | null = null): Promise<Res<R>> {
  await c.query("SAVEPOINT cf_sp");
  try {
    if (role) await c.query(`SET LOCAL ROLE ${role}`);
    const r = await c.query(sql, params);
    if (role) await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT cf_sp");
    return { ok: true, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT cf_sp");
    await c.query("RELEASE SAVEPOINT cf_sp");
    return { ok: false, code: String(e.code ?? ""), msg: String(e.message ?? ""), detail: String(e.detail ?? "") };
  }
}
function falha(r: Res): { code: string; msg: string; detail: string } {
  if (r.ok) throw new Error("esperava ERRO, mas passou: " + JSON.stringify(r.rows));
  return r;
}
function ok<R = any>(r: Res<R>): R[] {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
  return r.rows;
}

// ───────────────────────────────────────────────── fixture (como postgres, sem JWT) ─────────────────────────────────────────────────
/**
 * Prepara dados COMO POSTGRES (sem JWT) dentro de um SAVEPOINT. A cópia é compartilhada com outros agentes: um deadlock/lock de FORA (40P01/55P03) volta ao
 * savepoint e tenta de novo (até 5x, com pausa). O erro de verdade sobe como veio (o `finally` do semJwt falha por cima numa txn abortada e o esconderia).
 */
async function preparo<R>(c: Client, fn: () => Promise<R>): Promise<R> {
  for (let t = 1; ; t++) {
    await c.query("SAVEPOINT cf_prep");
    let original: any = null;
    try {
      const r = await semJwt(c, async () => {
        try {
          return await fn();
        } catch (e) {
          original = e;
          throw e;
        }
      });
      await c.query("RELEASE SAVEPOINT cf_prep");
      return r;
    } catch (e: any) {
      const err = original ?? e;
      await c.query("ROLLBACK TO SAVEPOINT cf_prep");
      await c.query("RELEASE SAVEPOINT cf_prep");
      if (t < 5 && (err?.code === "40P01" || err?.code === "55P03")) {
        await new Promise((r) => setTimeout(r, 400 * t));
        continue;
      }
      throw err;
    }
  }
}
const U_COMUM = "e7a0c1d0-0000-4000-8000-0000000000c3"; // usuário comum (não-admin) da Loja Teste, criado na txn
const U_OUTRA = "174518a5-569f-4954-9010-24204b345508"; // usuário comum de OUTRA loja (existe na cópia)
type Vazio = number | null;
type Opc = { a1?: [Vazio, Vazio]; b?: Vazio; e1?: Vazio; e2?: Vazio; e2PorTamanho?: boolean; tecido?: boolean };
type Fx = {
  modelo: string; cad: string;
  aviA: string; aviB: string; aviANome: string; aviBNome: string; avA: string[]; avB: string;
  et1: string; et2: string; et1Nome: string; et2Nome: string; etq1: string; etq2: string;
  vA: string | null;
};
/**
 * CAD da Loja Teste com 2 aviamentos — A em 2 linhas (par repetido, numero 1 e 2; variante NULL) e B em 1 (numero 3) — e 2 insumos (1 linha cada).
 * `a1` = quantidade_separar das 2 linhas de A; `b` = a de B; `e1`/`e2` = quantidade_enviar dos insumos (null = vazio). Default: TUDO vazio.
 * `tecido` = 1 tecido com 7 m enviados e 30 m em estoque (o envio ao corte gera baixa de verdade).
 */
async function fixture(c: Client, o: Opc = {}): Promise<Fx> {
  const { a1 = [null, null], b = null, e1 = null, e2 = null, e2PorTamanho = false, tecido = false } = o;
  return preparo(c, async () => {
    const id = async (sql: string, p: any[]) => (await um<{ id: string }>(c, sql, p)).id;
    const avis = (await c.query(`select id, codigo_nome from public.aviamentos where tenant_id = $1 order by id limit 2`, [T])).rows;
    const etqs = (await c.query(`select id, nome from public.etiquetas where tenant_id = $1 order by id limit 2`, [T])).rows;
    if (avis.length < 2 || etqs.length < 2) throw new Error("Loja Teste da cópia sem 2 aviamentos/2 insumos");
    const modelo = await id(`insert into public.modelos (tenant_id, nome) values ($1, 'ITEST-CF card') returning id`, [T]);
    const cad = await id(`insert into public.cad (tenant_id, modelo_id) values ($1, $2) returning id`, [T, modelo]);
    const linhaAvi = (avi: string, numero: number, q: Vazio) =>
      id(`insert into public.cad_aviamentos (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar) values ($1,$2,$3,1,4,$4) returning id`, [cad, avi, numero, q]);
    const avA = [await linhaAvi(avis[0].id, 1, a1[0]), await linhaAvi(avis[0].id, 2, a1[1])];
    const avB = await linhaAvi(avis[1].id, 3, b);
    const linhaEtq = (etq: string, q: Vazio, porTam: boolean) =>
      id(`insert into public.cad_etiquetas (cad_id, etiqueta_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho)
          values ($1,$2,1,5,$3,$4::jsonb) returning id`, [cad, etq, q, porTam ? JSON.stringify({ "40|M": 3 }) : "{}"]);
    const etq1 = await linhaEtq(etqs[0].id, e1, false);
    const etq2 = await linhaEtq(etqs[1].id, e2, e2PorTamanho);
    let vA: string | null = null;
    if (tecido) {
      const art = await id(`insert into public.artigos (tenant_id, nome, unidade_medida) values ($1, 'ITEST CF tecido', 'metro') returning id`, [T]);
      vA = await id(`insert into public.variantes_tecido (tenant_id, artigo_id, nome_variante) values ($1, $2, 'CF-A') returning id`, [T, art]);
      const oc = await id(`insert into public.ocs_tecido (tenant_id, status, numero_pedido, data_pedido, data_entrega) values ($1, 'recebido', 'ITEST-CF', '2026-01-01', '2026-01-01') returning id`, [T]);
      await c.query(`insert into public.ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida) values ($1,$2,$3,30,30)`, [oc, art, vA]);
      const ct = await id(`insert into public.cad_tecidos (cad_id, artigo_id, numero, tipo) values ($1, $2, 1, 'tecido') returning id`, [cad, art]);
      await c.query(`insert into public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, metragem_enviada, quantidade_folhas) values ($1,$2,1,7,2)`, [ct, vA]);
    }
    return {
      modelo, cad, aviA: avis[0].id, aviB: avis[1].id, aviANome: avis[0].codigo_nome, aviBNome: avis[1].codigo_nome, avA, avB,
      et1: etqs[0].id, et2: etqs[1].id, et1Nome: etqs[0].nome, et2Nome: etqs[1].nome, etq1, etq2, vA,
    } as Fx;
  });
}

async function usuarioComum(c: Client): Promise<void> {
  await preparo(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [U_COMUM, `${U_COMUM}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'CF comum', 'user')
       ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`, [U_COMUM, T, `${U_COMUM}@teste`]);
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U_COMUM]);
    await c.query(
      `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'producao_explosao', true, true)`, [U_COMUM, T]);
    for (const m of ["criacao", "entrada_saida", "producao"]) {
      await c.query(
        `UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true::boolean) WHERE tenant_id = $1`, [T, m]);
    }
  });
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U_COMUM, role: "authenticated" })]);
}

const SQL_SALVAR = `select public.salvar_explosao($1::uuid, '[]'::jsonb, $2::jsonb, $3::jsonb, null::integer, $4::boolean) as r`;
type Payload = { a?: any[]; e?: any[]; enviar?: boolean };
const salva = (c: Client, cad: string, p: Payload) =>
  chama(c, SQL_SALVAR, [cad, JSON.stringify(p.a ?? []), JSON.stringify(p.e ?? []), p.enviar ?? false], "authenticated");
const baixa = (c: Client, cad: string) => chama(c, `select public.baixar_estoque_tecido_corte($1::uuid, null::integer) as r`, [cad], "authenticated");
const exige = (c: Client, cad: string) => chama(c, `select public._explosao_exige_conferencia($1::uuid)`, [cad]);

const qAvi = (fx: Fx, vazio: Vazio, a: "A" | "B" = "A", extra: object = { fmt: 2 }) =>
  ({ aviamento_id: a === "A" ? fx.aviA : fx.aviB, variante_aviamento_id: null, quantidade_separar: vazio, ...extra });
const qEtq = (id: string, v: Vazio, extra: object = { fmt: 2 }) => ({ id, quantidade_enviar: v, ...extra });

const num = (v: any) => (v === null || v === undefined ? null : Number(v));
async function linhasA(c: Client, fx: Fx): Promise<Vazio[]> {
  return (await c.query(`select quantidade_separar q from public.cad_aviamentos where cad_id = $1 and aviamento_id = $2 order by numero`, [fx.cad, fx.aviA])).rows.map((r: any) => num(r.q));
}
async function linhaB(c: Client, fx: Fx): Promise<Vazio> {
  return num((await um<{ q: any }>(c, `select quantidade_separar q from public.cad_aviamentos where id = $1`, [fx.avB])).q);
}
async function insumo(c: Client, id: string): Promise<Vazio> {
  return num((await um<{ q: any }>(c, `select quantidade_enviar q from public.cad_etiquetas where id = $1`, [id])).q);
}
async function estadoCad(c: Client, fx: Fx) {
  const k = await um<{ enviado_corte: boolean | null; status_corte: string | null }>(c, `select enviado_corte, status_corte from public.cad where id = $1`, [fx.cad]);
  const bx = await um<{ n: string }>(c, `select count(*)::text n from public.estoque_tecido_baixas where cad_id = $1`, [fx.cad]);
  return { enviado: !!k.enviado_corte, status: k.status_corte, baixas: Number(bx.n) };
}
const auditoria = async (c: Client, fx: Fx) =>
  (await c.query(`select user_id, acao, entidade, tabela, registro_id, dados from public.audit_log where registro_id = $1 and entidade = 'Explosão' order by created_at, id`, [fx.modelo])).rows;

// ======================================================================================================================================
describe.skipIf(!RODA)("420000 explosao_conferencia — banco (txn revertida, cópia local)", () => {
  // ═════════════════════════════════════════ 1 · o Salvar aceita vazio (vazio ≠ 0) ═════════════════════════════════════════
  it("aviamento (grupo A em 2 linhas): null → todas NULL; 0 → 0 e 0; 12,5 → 12,5 e 0; negativo → 0; 3 casas → 2 casas; chave ausente não mexe", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [5, 0], b: 7, e1: 1, e2: 1 });
      await usuarioComum(c);

      ok(await salva(c, fx.cad, { a: [qAvi(fx, null)] }));
      expect(await linhasA(c, fx)).toEqual([null, null]); // vazio de verdade: NÃO vira 0
      expect(await linhaB(c, fx)).toBe(7); // outro grupo intacto

      ok(await salva(c, fx.cad, { a: [qAvi(fx, 0)] }));
      expect(await linhasA(c, fx)).toEqual([0, 0]); // 0 digitado = conferido (≠ vazio)

      ok(await salva(c, fx.cad, { a: [qAvi(fx, 12.5)] }));
      expect(await linhasA(c, fx)).toEqual([12.5, 0]); // cheio na 1ª linha (menor numero), 0 nas demais

      ok(await salva(c, fx.cad, { a: [qAvi(fx, -3)] }));
      expect(await linhasA(c, fx)).toEqual([0, 0]);

      ok(await salva(c, fx.cad, { a: [qAvi(fx, 172.536)] }));
      expect(await linhasA(c, fx)).toEqual([172.54, 0]); // a coluna é numeric(10,2)

      const { quantidade_separar: _q, ...semChave } = qAvi(fx, 1);
      ok(await salva(c, fx.cad, { a: [semChave] }));
      expect(await linhasA(c, fx)).toEqual([172.54, 0]); // sem a chave = não mexe (antes valia 0)
    });
  });

  it("insumo: null → NULL; 0 → 0; número grava; chave ausente não mexe", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [1, 0], b: 1, e1: 100, e2: 3 });
      await usuarioComum(c);

      ok(await salva(c, fx.cad, { e: [qEtq(fx.etq1, null)] }));
      expect(await insumo(c, fx.etq1)).toBeNull();
      expect(await insumo(c, fx.etq2)).toBe(3);
      ok(await salva(c, fx.cad, { e: [qEtq(fx.etq1, 0)] }));
      expect(await insumo(c, fx.etq1)).toBe(0);
      ok(await salva(c, fx.cad, { e: [qEtq(fx.etq1, 80)] }));
      expect(await insumo(c, fx.etq1)).toBe(80);
      ok(await salva(c, fx.cad, { e: [{ id: fx.etq1, fmt: 2 }] }));
      expect(await insumo(c, fx.etq1)).toBe(80);
    });
  });

  it("grupo que não existe no CAD e insumo de outro CAD: no-op (nada é criado nem tocado)", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [1, 0], b: 1, e1: 1, e2: 1 });
      const fx2 = await fixture(c, { a1: [9, 9], b: 9, e1: 9, e2: 9 });
      await usuarioComum(c);
      const antes = (await um<{ n: string }>(c, `select count(*)::text n from public.cad_aviamentos where cad_id = $1`, [fx.cad])).n;
      ok(await salva(c, fx.cad, { a: [{ aviamento_id: "00000000-0000-4000-8000-0000000000ff", quantidade_separar: 5, fmt: 2 }], e: [qEtq(fx2.etq1, 0)] }));
      expect((await um<{ n: string }>(c, `select count(*)::text n from public.cad_aviamentos where cad_id = $1`, [fx.cad])).n).toBe(antes);
      expect(await insumo(c, fx2.etq1)).toBe(9); // a linha de OUTRO cad não é tocada
    });
  });

  // ═════════════════════════════════════════ 2 · _explosao_exige_conferencia ═════════════════════════════════════════
  it("com 1 grupo e 1 insumo vazios: P0001 `explosao_sem_conferencia: aviamentos=1 insumos=1` e o DETAIL traz os ids", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [null, null], b: 0, e1: null, e2: 0 });
      const e = falha(await exige(c, fx.cad));
      expect(e.code).toBe("P0001");
      expect(e.msg).toBe("explosao_sem_conferencia: aviamentos=1 insumos=1");
      expect(JSON.parse(e.detail)).toEqual({
        aviamentos: [{ aviamento_id: fx.aviA, variante_aviamento_id: null }],
        insumos: [fx.etq1],
      });
    });
  });

  it("tudo vazio: conta TODOS (2 grupos, 2 insumos); tudo conferido (inclusive com 0): não levanta", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const vazio = await fixture(c);
      const e = falha(await exige(c, vazio.cad));
      expect(e.msg).toBe("explosao_sem_conferencia: aviamentos=2 insumos=2");
      const conferido = await fixture(c, { a1: [0, 0], b: 0, e1: 0, e2: 0 });
      ok(await exige(c, conferido.cad));
    });
  });

  it("grupo conferido pelo 0 estrutural: [vazio, 5] e [0, vazio] contam como CONFERIDOS; CAD sem linhas e CAD inexistente não levantam", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const f1 = await fixture(c, { a1: [null, 5], b: 1, e1: 1, e2: 1 });
      ok(await exige(c, f1.cad));
      const f2 = await fixture(c, { a1: [0, null], b: 1, e1: 1, e2: 1 });
      ok(await exige(c, f2.cad));
      await semJwt(c, async () => {
        await c.query(`delete from public.cad_aviamentos where cad_id = $1`, [f1.cad]);
        await c.query(`delete from public.cad_etiquetas where cad_id = $1`, [f1.cad]);
      });
      ok(await exige(c, f1.cad)); // CAD sem nenhuma linha (revenda de BOM vazio)
      ok(await exige(c, "00000000-0000-4000-8000-0000000000ff"));
    });
  });

  it("insumo NULL com enviar_por_tamanho preenchido NÃO conta como vazio", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [1, 0], b: 1, e1: 1, e2: null, e2PorTamanho: true });
      ok(await exige(c, fx.cad));
      await semJwt(c, () => c.query(`update public.cad_etiquetas set enviar_por_tamanho = '{}'::jsonb where id = $1`, [fx.etq2]));
      expect(falha(await exige(c, fx.cad)).msg).toBe("explosao_sem_conferencia: aviamentos=0 insumos=1");
    });
  });

  it("fixture CASOS_GRUPO (a mesma da lib TS): o grupo é vazio no servidor exatamente quando `valor === null`", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      for (const caso of CASOS_GRUPO) {
        await c.query("SAVEPOINT cf_caso");
        const fx = await preparo(c, async () => {
          const avi = (await um<{ id: string }>(c, `select id from public.aviamentos where tenant_id = $1 order by id limit 1`, [T])).id;
          const modelo = (await um<{ id: string }>(c, `insert into public.modelos (tenant_id, nome) values ($1, 'ITEST-CF caso') returning id`, [T])).id;
          const cad = (await um<{ id: string }>(c, `insert into public.cad (tenant_id, modelo_id) values ($1, $2) returning id`, [T, modelo])).id;
          for (const [i, q] of caso.linhas.entries()) {
            await c.query(`insert into public.cad_aviamentos (cad_id, aviamento_id, numero, quantidade_separar) values ($1,$2,$3,$4)`, [cad, avi, i + 1, q]);
          }
          return cad;
        });
        const r = await exige(c, fx);
        if (caso.valor === null) expect(falha(r).msg, caso.nome).toBe("explosao_sem_conferencia: aviamentos=1 insumos=0");
        else ok(r);
        await c.query("ROLLBACK TO SAVEPOINT cf_caso");
        await c.query("RELEASE SAVEPOINT cf_caso");
      }
    });
  });

  // ═════════════════════════════════════════ 3 · o ENVIO bloqueia (as 2 portas) ═════════════════════════════════════════
  it("salvar_explosao(_enviar) com linha vazia: P0001, cad.enviado_corte continua false, sem baixa nova e o payload NÃO fica gravado; conferido, envia", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [3, 0], b: null, e1: 2, e2: 4, tecido: true });
      await usuarioComum(c);
      const antes = await estadoCad(c, fx);
      expect(antes).toEqual({ enviado: false, status: null, baixas: 0 }); // o CAD de teste nasce sem envio nem baixa
      const aud0 = (await auditoria(c, fx)).length;

      // o Salvar confere A=9 e o insumo 1=0, mas B continua vazio → o envio recusa e a transação INTEIRA volta
      const e = falha(await salva(c, fx.cad, { a: [qAvi(fx, 9)], e: [qEtq(fx.etq1, 0)], enviar: true }));
      expect(e.code).toBe("P0001");
      expect(e.msg).toBe("explosao_sem_conferencia: aviamentos=1 insumos=0");
      expect(JSON.parse(e.detail).aviamentos).toEqual([{ aviamento_id: fx.aviB, variante_aviamento_id: null }]);
      expect(await estadoCad(c, fx)).toEqual(antes); // enviado_corte false, nenhuma baixa
      expect(await linhasA(c, fx)).toEqual([3, 0]); // o 9 do payload NÃO ficou
      expect(await insumo(c, fx.etq1)).toBe(2);
      expect((await auditoria(c, fx)).length).toBe(aud0); // nem a Auditoria do Salvar que voltou

      // agora tudo conferido (o 0 vale) → envia
      ok(await salva(c, fx.cad, { a: [qAvi(fx, 9), qAvi(fx, 0, "B")], e: [qEtq(fx.etq1, 0)], enviar: true }));
      const depois = await estadoCad(c, fx);
      expect(depois.enviado).toBe(true);
      expect(depois.status).toBe("enviado");
      expect(depois.baixas).toBeGreaterThanOrEqual(1); // baixou os 7 m do tecido
      expect(await linhasA(c, fx)).toEqual([9, 0]);
      expect(await linhaB(c, fx)).toBe(0);
    });
  });

  it("baixar_estoque_tecido_corte com linha vazia: o MESMO P0001 e nada baixa; conferido, envia; CAD de OUTRA loja = 'Sem permissão' (sem dizer o que falta)", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [3, 0], b: 1, e1: null, e2: 4, tecido: true });
      await usuarioComum(c);
      const antes = await estadoCad(c, fx);
      const e = falha(await baixa(c, fx.cad));
      expect(e.code).toBe("P0001");
      expect(e.msg).toBe("explosao_sem_conferencia: aviamentos=0 insumos=1");
      expect(JSON.parse(e.detail).insumos).toEqual([fx.etq1]);
      expect(await estadoCad(c, fx)).toEqual(antes);

      await semJwt(c, () => c.query(`update public.cad_etiquetas set quantidade_enviar = 0 where id = $1`, [fx.etq1]));
      ok(await baixa(c, fx.cad));
      const depois = await estadoCad(c, fx);
      expect(depois.enviado).toBe(true);
      expect(depois.baixas).toBeGreaterThanOrEqual(1);

      // usuário comum de OUTRA loja (com a página e os módulos dela): a recusa de loja vem ANTES do portão
      const outra = await fixture(c); // tudo vazio na Loja Teste
      await preparo(c, async () => {
        const loja = (await um<{ tenant_id: string }>(c, `select tenant_id from public.users where id = $1`, [U_OUTRA])).tenant_id;
        for (const m of ["criacao", "entrada_saida"]) {
          await c.query(`update public.tenant_config set modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true::boolean) where tenant_id = $1`, [loja, m]);
        }
        await c.query(`delete from public.user_permissions where user_id = $1`, [U_OUTRA]);
        await c.query(`insert into public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) values ($1,$2,'producao_explosao',true,true)`, [U_OUTRA, loja]);
      });
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U_OUTRA, role: "authenticated" })]);
      const eo = falha(await baixa(c, outra.cad));
      expect(eo.msg).toMatch(/Sem permissão para este CAD/);
      expect(eo.msg).not.toMatch(/explosao_sem_conferencia/);
      const es = falha(await salva(c, outra.cad, { enviar: true }));
      expect(es.msg).toMatch(/Sem permissao para este CAD/); // `salvar_explosao` já recusava antes de olhar as linhas
    });
  });

  // ═════════════════════════════════════════ 4 · aba velha (item SEM fmt) ═════════════════════════════════════════
  it("aba velha, AVIAMENTO: número para grupo vazio → P0001 explosao_versao_antiga (nada grava); em grupo que já tem número → grava; null/sem chave em grupo vazio → não mexe", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [null, null], b: 4, e1: 1, e2: 1 });
      await usuarioComum(c);
      const velho = (v: Vazio, a: "A" | "B" = "A") => qAvi(fx, v, a, {}); // SEM fmt

      const e = falha(await salva(c, fx.cad, { a: [velho(6)] }));
      expect(e.code).toBe("P0001");
      expect(e.msg).toMatch(/^explosao_versao_antiga:/);
      expect(await linhasA(c, fx)).toEqual([null, null]);
      expect(falha(await salva(c, fx.cad, { a: [velho(0)] })).msg).toMatch(/^explosao_versao_antiga:/); // 0 também é número

      ok(await salva(c, fx.cad, { a: [velho(null)] })); // aba velha mandando vazio: não mexe
      expect(await linhasA(c, fx)).toEqual([null, null]);
      const { quantidade_separar: _q, ...semChave } = velho(1);
      ok(await salva(c, fx.cad, { a: [semChave] }));
      expect(await linhasA(c, fx)).toEqual([null, null]);

      ok(await salva(c, fx.cad, { a: [velho(11, "B")] })); // B já tem 4 → grava como hoje
      expect(await linhaB(c, fx)).toBe(11);
      ok(await salva(c, fx.cad, { a: [velho(null, "B")] })); // vazio da aba velha NUNCA apaga o que já foi conferido
      expect(await linhaB(c, fx)).toBe(11);

      // com fmt o MESMO número é aceito
      ok(await salva(c, fx.cad, { a: [qAvi(fx, 6)] }));
      expect(await linhasA(c, fx)).toEqual([6, 0]);
    });
  });

  it("aba velha, INSUMO: número para linha vazia → P0001 explosao_versao_antiga; em linha com número → grava; null/sem chave → não mexe", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [1, 0], b: 1, e1: null, e2: 4 });
      await usuarioComum(c);

      const e = falha(await salva(c, fx.cad, { e: [qEtq(fx.etq1, 5, {})] }));
      expect(e.code).toBe("P0001");
      expect(e.msg).toMatch(/^explosao_versao_antiga:/);
      expect(await insumo(c, fx.etq1)).toBeNull();
      ok(await salva(c, fx.cad, { e: [qEtq(fx.etq1, null, {}), { id: fx.etq1 }] }));
      expect(await insumo(c, fx.etq1)).toBeNull();

      ok(await salva(c, fx.cad, { e: [qEtq(fx.etq2, 9, {})] }));
      expect(await insumo(c, fx.etq2)).toBe(9);
      ok(await salva(c, fx.cad, { e: [qEtq(fx.etq2, null, {})] }));
      expect(await insumo(c, fx.etq2)).toBe(9);

      ok(await salva(c, fx.cad, { e: [qEtq(fx.etq1, 5)] })); // com fmt: ok
      expect(await insumo(c, fx.etq1)).toBe(5);
    });
  });

  // ═════════════════════════════════════════ 5 · Auditoria ═════════════════════════════════════════
  it("Salvar que muda 1 aviamento (vazio → 0) e 1 insumo (100 → 80) grava 1 evento 'Explosão' com os 2 de/para; Salvar sem mudança não grava", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [null, null], b: 2, e1: 100, e2: 3 });
      await usuarioComum(c);
      expect(await auditoria(c, fx)).toHaveLength(0);

      ok(await salva(c, fx.cad, { a: [qAvi(fx, 0)], e: [qEtq(fx.etq1, 80)] }));
      const ev = await auditoria(c, fx);
      expect(ev).toHaveLength(1);
      expect(ev[0]).toMatchObject({ user_id: U_COMUM, acao: "editar", entidade: "Explosão", tabela: "cad", registro_id: fx.modelo });
      expect(ev[0].dados, JSON.stringify(ev)).toEqual({
        [`${fx.aviANome} · Sem variante — a separar`]: { de: null, para: 0 }, // vazio = null
        [`${fx.et1Nome} — a enviar`]: { de: 100, para: 80 },
      });

      // o MESMO payload de novo: nada mudou → nenhum evento novo (e nenhuma escrita à toa)
      ok(await salva(c, fx.cad, { a: [qAvi(fx, 0)], e: [qEtq(fx.etq1, 80)] }));
      expect(await auditoria(c, fx)).toHaveLength(1);
      // só a metragem / payload vazio: nada
      ok(await salva(c, fx.cad, {}));
      expect(await auditoria(c, fx)).toHaveLength(1);
      // apagar um valor (80 → vazio) também é mudança, e o "para" é null
      ok(await salva(c, fx.cad, { e: [qEtq(fx.etq1, null)] }));
      const ev2 = await auditoria(c, fx);
      expect(ev2).toHaveLength(2);
      // (os 2 eventos da txn do teste têm o MESMO created_at: acha o novo pelo conteúdo, não pela ordem)
      const novo = ev2.find((e: any) => !(`${fx.aviANome} · Sem variante — a separar` in e.dados));
      expect(novo?.dados, JSON.stringify(ev2)).toEqual({ [`${fx.et1Nome} — a enviar`]: { de: 80, para: null } });
    });
  });

  // ═════════════════════════════════════════ 6 · chave, ACL, anti-drift ═════════════════════════════════════════
  it("chave `_explosao_semente_vazia()` = false; os 3 helpers não são executáveis por anon/authenticated (nem PUBLIC)", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      expect((await um<{ v: boolean }>(c, `select public._explosao_semente_vazia() v`)).v).toBe(false);
      for (const sig of HELPERS) {
        const r = await um<{ a: boolean; b: boolean; p: string }>(
          c,
          `select has_function_privilege('anon', $1::regprocedure, 'EXECUTE') a, has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') b,
                  (select coalesce(proacl::text, '') from pg_proc where oid = $1::regprocedure) p`, [sig]);
        expect(r.a, `${sig} anon`).toBe(false);
        expect(r.b, `${sig} authenticated`).toBe(false);
        expect(r.p, `${sig} PUBLIC`).not.toMatch(/(^|[{,])=X/);
      }
      // e na prática: o usuário no papel authenticated NÃO chama o helper direto
      await comoUsuario(c);
      const r = await chama(c, `select public._explosao_exige_conferencia($1::uuid)`, ["00000000-0000-4000-8000-0000000000ff"], "authenticated");
      expect(falha(r).code).toBe("42501");
    });
  });

  it("anti-drift: quem CHAMA `_baixar_estoque_tecido_corte_core` chama o portão; os demais que o citam estão numa lista branca escrita aqui", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      const nomes = (await c.query(
        `select proname, prosrc ~ '_explosao_exige_conferencia' as cita from pg_proc
          where pronamespace = 'public'::regnamespace and prosrc ~ '_baixar_estoque_tecido_corte_core' order by 1`)).rows as { proname: string; cita: boolean }[];
      const CHAMAM = ["baixar_estoque_tecido_corte", "salvar_explosao"]; // chamam o core: PRECISAM do portão
      const LISTA_BRANCA = ["_peca_teste_tecido_baixar", "_plan_tecido_vinculos_detalhe_core", "_reverter_corte_tecido_core"]; // só citam o nome (texto/comentário)
      const achados = nomes.map((n) => n.proname);
      expect(achados.sort(), "nome NOVO na lista: classifique (chama o core = tem de chamar `_explosao_exige_conferencia`; senão, lista branca)").toEqual([...CHAMAM, ...LISTA_BRANCA].sort());
      for (const n of nomes.filter((x) => CHAMAM.includes(x.proname))) expect(n.cita, `${n.proname} sem o portão`).toBe(true);
    });
  });

  // ═════════════════════════════════════════ 7 · ida, guarda, volta, drop ═════════════════════════════════════════
  it("ida 2× é idempotente (mesmos md5); a guarda recusa texto estranho (`lossg420_fn`), ACL/atributos das 4 funções intactos", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      const md5s = async () => Promise.all([...Object.keys(REG.MD5), ...HELPERS].map((s) => md5De(c, s)));
      const acl = async () =>
        (await c.query(`select p.oid::regprocedure::text n, p.proacl::text a, p.prosecdef d from pg_proc p where p.pronamespace = 'public'::regnamespace
                         and p.proname = any($1) order by 1`, [["_salvar_explosao_aviamento_separar_core", "_salvar_explosao_etiqueta_enviar_core", "salvar_explosao", "baixar_estoque_tecido_corte"]])).rows;
      const m1 = await md5s();
      const a1 = await acl();
      for (const [i, sig] of [...Object.keys(REG.MD5), ...HELPERS].entries()) expect(m1[i], sig).not.toBeNull();
      await aplicarArquivo(c, A.mig);
      await zeraTravas(c);
      expect(await md5s()).toEqual(m1);
      expect(await acl()).toEqual(a1);
      for (const [sig, { depois }] of Object.entries(REG.MD5)) expect(await md5De(c, sig), sig).toBe(depois);

      // texto estranho em salvar_explosao (outra frente mexeu): a ida recusa e NADA muda
      const def = (await um<{ d: string }>(c, `select pg_get_functiondef(to_regprocedure($1)) d`, [SIG_SALVAR])).d;
      expect(def.split("\nBEGIN\n")).toHaveLength(2);
      await c.query(def.replace("\nBEGIN\n", "\nBEGIN\n  NULL;\n"));
      const estranho = await md5De(c, SIG_SALVAR);
      expect(estranho).not.toBe(REG.MD5[SIG_SALVAR].depois);
      const r = await chama(c, `select 1`);
      ok(r);
      let erro: any;
      await c.query("SAVEPOINT cf_ida");
      try {
        await aplicarArquivo(c, A.mig);
      } catch (e) {
        erro = e;
        await c.query("ROLLBACK TO SAVEPOINT cf_ida");
      }
      await c.query("RELEASE SAVEPOINT cf_ida");
      await zeraTravas(c);
      expect(erro?.code).toBe("P0001");
      expect(String(erro?.message)).toMatch(/lossg420_fn/);
      expect(await md5De(c, SIG_SALVAR)).toBe(estranho);
    });
  });

  it("a guarda também recusa helper existente com outro texto (a chave já foi ligada por cima): `lossg420_fn`", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await c.query(`create or replace function public._explosao_semente_vazia() returns boolean language sql immutable set search_path to 'public' as $$ select true $$`);
      let erro: any;
      await c.query("SAVEPOINT cf_chave");
      try {
        await aplicarArquivo(c, A.mig);
      } catch (e) {
        erro = e;
        await c.query("ROLLBACK TO SAVEPOINT cf_chave");
      }
      await c.query("RELEASE SAVEPOINT cf_chave");
      await zeraTravas(c);
      expect(erro?.code).toBe("P0001");
      expect(String(erro?.message)).toMatch(/lossg420_fn/);
      expect((await um<{ v: boolean }>(c, `select public._explosao_semente_vazia() v`)).v).toBe(true); // a chave ligada NÃO foi desligada pela ida
    });
  });

  it("`_down` devolve os 4 md5 ANTES e deixa os 3 helpers INERTES (existem, ninguém os chama); depois do `_down` o Salvar volta a gravar vazio como 0 e o envio não exige conferência", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await desfaz420(c);
      for (const [sig, { antes }] of Object.entries(REG.MD5)) expect(await md5De(c, sig), sig).toBe(antes);
      for (const h of HELPERS) expect(await md5De(c, h), `${h} segue no catálogo`).not.toBeNull();
      const citam = (await c.query(
        `select proname from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f'
            and proname not in ('_explosao_semente_vazia','_explosao_exige_conferencia','_explosao_foto')
            and prosrc ~ '_explosao_(semente_vazia|exige_conferencia|foto)'`)).rows;
      expect(citam).toEqual([]);
      await desfaz420(c); // idempotente (aceita o próprio ANTES)
      for (const [sig, { antes }] of Object.entries(REG.MD5)) expect(await md5De(c, sig), sig).toBe(antes);

      // comportamento de ANTES: vazio vira 0 e o envio não pergunta nada
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [3, 0], b: null, e1: null, e2: 4 });
      await usuarioComum(c);
      ok(await salva(c, fx.cad, { a: [qAvi(fx, null)], enviar: true }));
      expect(await linhasA(c, fx)).toEqual([0, 0]);
      expect((await estadoCad(c, fx)).enviado).toBe(true);
    });
  });

  it("`_down_drop`: exige a GUC `sim`, recusa com o `_down` por fazer ou com outra função citando um helper, e apaga os 3 helpers", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      const drop = async (guc: boolean) => {
        await c.query("SELECT set_config($1, $2, true)", [GUC_DROP, guc ? "sim" : ""]);
        await c.query("SAVEPOINT cf_drop");
        try {
          await aplicarArquivo(c, A.drop!);
          await c.query("RELEASE SAVEPOINT cf_drop");
          return null;
        } catch (e: any) {
          await c.query("ROLLBACK TO SAVEPOINT cf_drop");
          await c.query("RELEASE SAVEPOINT cf_drop");
          return e;
        } finally {
          await c.query("SELECT set_config($1, '', true)", [GUC_DROP]);
          await zeraTravas(c);
        }
      };
      // sem a GUC
      expect(String((await drop(false))?.message)).toMatch(/lossg420_down_drop: confirme/);
      // com a GUC mas SEM o _down (as 4 funções ainda no DEPOIS)
      expect(String((await drop(true))?.message)).toMatch(/lossg420_down_drop: rode o _down antes/);
      await desfaz420(c);
      // outra função (a 430000 de amanhã) citando um helper: recusa
      await c.query(`create function public._itest_cita_foto() returns jsonb language sql as $$ select public._explosao_foto(null::uuid) $$`);
      expect(String((await drop(true))?.message)).toMatch(/funcoes ainda citam um dos helpers \(_itest_cita_foto\)/);
      await c.query(`drop function public._itest_cita_foto()`);
      // limpo: apaga
      expect(await drop(true)).toBeNull();
      for (const h of HELPERS) expect(await md5De(c, h), h).toBeNull();
      for (const [sig, { antes }] of Object.entries(REG.MD5)) expect(await md5De(c, sig), sig).toBe(antes);
    });
  });
});

// ======================================================================================================================================
// Correções da revisão da Task 6 (task-6-review.md): I1 · I2 · I3 · reenviar card já enviado · rótulos da Auditoria · M2
// ======================================================================================================================================
const VELHAS = [
  "public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)",
  "public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)",
];
const ACL_ORIG = "{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}";
const ACL_FECHADA = "{postgres=X/postgres,service_role=X/postgres}";
const aclDe = async (c: Client, sig: string): Promise<string> =>
  (await um<{ a: string }>(c, `select coalesce(proacl::text, '') a from pg_proc where oid = to_regprocedure($1)`, [sig])).a;
const privDe = (c: Client, sig: string) =>
  um<{ anon: boolean; auth: boolean; svc: boolean; pub: boolean; def: boolean }>(
    c,
    `select has_function_privilege('anon', p.oid, 'EXECUTE') anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') auth,
            has_function_privilege('service_role', p.oid, 'EXECUTE') svc,
            exists(select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where x.grantee = 0) pub, p.prosecdef def
       from pg_proc p where p.oid = to_regprocedure($1)`,
    [sig],
  );
/** Aplica um arquivo num SAVEPOINT: devolve o erro (e desfaz) ou null. */
async function tenta(c: Client, rel: string): Promise<any | null> {
  await c.query("SAVEPOINT cf_tenta");
  try {
    await aplicarArquivo(c, rel);
    await c.query("RELEASE SAVEPOINT cf_tenta");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT cf_tenta");
    await c.query("RELEASE SAVEPOINT cf_tenta");
    return e;
  } finally {
    await zeraTravas(c);
  }
}
const marcaEnviado = (c: Client, fx: Fx) =>
  preparo(c, () => c.query(`update public.cad set enviado_corte = true, status_corte = 'enviado' where id = $1`, [fx.cad]));
const SQL_VELHA_AVI = `select public.salvar_explosao_aviamento_separar($1::uuid, '[]'::jsonb, null::integer)`;
const SQL_VELHA_ETQ = `select public.salvar_explosao_etiqueta_enviar($1::uuid, '[]'::jsonb, null::integer)`;

describe.skipIf(!RODA)("420000 explosao_conferencia — correções da revisão (I1, I2, I3, reenviar, Auditoria; txn revertida, cópia local)", () => {
  // ═════════════════════════════════════════ I1 · as 2 funções antigas ═════════════════════════════════════════
  it("I1: as 2 funções antigas perdem o EXECUTE de authenticated/anon/PUBLIC (texto e service_role intactos); o `_down` devolve a ACL EXATA; ida e volta 2× idempotentes; a guarda recusa ACL estranha", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      const m0 = await Promise.all(VELHAS.map((s) => md5De(c, s)));
      for (const s of VELHAS) {
        expect(await aclDe(c, s), s).toBe(ACL_FECHADA);
        expect(await privDe(c, s), s).toEqual({ anon: false, auth: false, svc: true, pub: false, def: true });
      }
      // na prática: o usuário COM a página e os módulos toma "permission denied" nas duas
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [1, 0], b: 1, e1: 1, e2: 1 });
      await usuarioComum(c);
      for (const [sql, nome] of [[SQL_VELHA_AVI, "salvar_explosao_aviamento_separar"], [SQL_VELHA_ETQ, "salvar_explosao_etiqueta_enviar"]] as const) {
        const e = falha(await chama(c, sql, [fx.cad], "authenticated"));
        expect(e.code, nome).toBe("42501");
        expect(e.msg, nome).toMatch(new RegExp(`permission denied for function ${nome}`));
        const ea = falha(await chama(c, sql, [fx.cad], "anon"));
        expect(ea.code, `${nome} anon`).toBe("42501");
      }
      // a RPC única segue sendo a porta
      ok(await salva(c, fx.cad, { a: [qAvi(fx, 2)] }));

      // ida 2×: nada muda
      await aplicarArquivo(c, A.mig);
      await zeraTravas(c);
      for (const s of VELHAS) expect(await aclDe(c, s), s).toBe(ACL_FECHADA);
      expect(await Promise.all(VELHAS.map((s) => md5De(c, s)))).toEqual(m0);

      // a volta: ACL EXATA de antes (o texto do proacl, na mesma ordem), texto igual, authenticated volta a chamar
      await desfaz420(c);
      for (const s of VELHAS) {
        expect(await aclDe(c, s), s).toBe(ACL_ORIG);
        expect(await privDe(c, s), s).toEqual({ anon: false, auth: true, svc: true, pub: false, def: true });
      }
      expect(await Promise.all(VELHAS.map((s) => md5De(c, s)))).toEqual(m0);
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U_COMUM, role: "authenticated" })]);
      ok(await chama(c, SQL_VELHA_AVI, [fx.cad], "authenticated"));
      ok(await chama(c, SQL_VELHA_ETQ, [fx.cad], "authenticated"));
      await desfaz420(c); // 2×
      for (const s of VELHAS) expect(await aclDe(c, s), s).toBe(ACL_ORIG);

      // ida de novo fecha de novo
      await aplica420(c);
      for (const s of VELHAS) expect(await aclDe(c, s), s).toBe(ACL_FECHADA);

      // ACL estranha (alguém deu GRANT a anon): a ida e a volta RECUSAM e nada muda
      await c.query(`grant execute on function ${VELHAS[0]} to anon`);
      const estranha = await aclDe(c, VELHAS[0]);
      const ei = await tenta(c, A.mig);
      expect(ei?.code).toBe("P0001");
      expect(String(ei?.message)).toMatch(/lossg420_fn: .* com ACL inesperada/);
      const ev = await tenta(c, A.down);
      expect(ev?.code).toBe("P0001");
      expect(String(ev?.message)).toMatch(/lossg420_down: .* com ACL inesperada/);
      expect(await aclDe(c, VELHAS[0])).toBe(estranha);
    });
  });

  // ═════════════════════════════════════════ I2 · o `_down` recusa por cima da chave ═════════════════════════════════════════
  it("I2: o `_down` RECUSA (P0001, ASCII, nada muda) com a chave ligada e com outra função citando um helper; limpo, desfaz; roda de novo depois do `_down_drop` (helpers apagados) sem 42883", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      const estado = async () => ({
        md5: await Promise.all(Object.keys(REG.MD5).map((s) => md5De(c, s))),
        acl: await Promise.all(VELHAS.map((s) => aclDe(c, s))),
      });
      const depois = await estado();
      expect(depois.md5).toEqual(Object.values(REG.MD5).map((x) => x.depois));
      const chave = (v: boolean) =>
        c.query(`create or replace function public._explosao_semente_vazia() returns boolean language sql immutable set search_path to 'public' as $$ select ${v} $$`);

      // 1) a chave ligada (a 450000 por cima)
      await chave(true);
      const e1 = await tenta(c, A.down);
      expect(e1?.code).toBe("P0001");
      expect(String(e1?.message)).toMatch(/^lossg420_down: a chave _explosao_semente_vazia\(\) esta LIGADA/);
      expect(String(e1?.message)).toMatch(/^[\x20-\x7e]*$/); // ASCII
      expect(await estado()).toEqual(depois);

      // 2) chave desligada, mas outra função (a 430000/440000 de amanhã) cita um helper
      await chave(false);
      await c.query(`create function public._itest_cita_chave() returns boolean language sql as $$ select public._explosao_semente_vazia() $$`);
      const e2 = await tenta(c, A.down);
      expect(e2?.code).toBe("P0001");
      expect(String(e2?.message)).toMatch(/^lossg420_down: funcoes ainda citam um dos helpers da Explosao \(_itest_cita_chave\)/);
      expect(String(e2?.message)).toMatch(/^[\x20-\x7e]*$/);
      expect(await estado()).toEqual(depois);
      await c.query(`drop function public._itest_cita_chave()`);

      // 3) limpo: desfaz (as 4 funções voltam ao ANTES; a ACL das antigas volta à original)
      expect(await tenta(c, A.down)).toBeNull();
      for (const [sig, { antes }] of Object.entries(REG.MD5)) expect(await md5De(c, sig), sig).toBe(antes);
      for (const s of VELHAS) expect(await aclDe(c, s), s).toBe(ACL_ORIG);

      // 4) depois do `_down_drop` os helpers não existem: o `_down` de novo não pode morrer com 42883
      await c.query("SELECT set_config($1, 'sim', true)", [GUC_DROP]);
      expect(await tenta(c, A.drop!)).toBeNull();
      await c.query("SELECT set_config($1, '', true)", [GUC_DROP]);
      for (const h of HELPERS) expect(await md5De(c, h), h).toBeNull();
      expect(await tenta(c, A.down)).toBeNull();
    });
  });

  // ═════════════════════════════════════════ I3 · card JÁ enviado: Salvar sem enviar não esvazia número ═════════════════════════════════════════
  it("I3: card JÁ enviado — o Salvar sem enviar recusa trocar número por vazio (`explosao_esvaziar_enviado`, DETAIL no formato do portão); 0, vazio que já era vazio e insumo por tamanho passam; nada fica gravado", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [3, 0], b: 1, e1: 2, e2: 4, e2PorTamanho: true });
      await marcaEnviado(c, fx);
      await usuarioComum(c);
      const aud0 = (await auditoria(c, fx)).length;
      const intacto = async () => {
        expect(await linhasA(c, fx)).toEqual([3, 0]);
        expect(await linhaB(c, fx)).toBe(1);
        expect(await insumo(c, fx.etq1)).toBe(2);
        expect(await insumo(c, fx.etq2)).toBe(4);
        expect((await auditoria(c, fx)).length).toBe(aud0);
      };

      // grupo A: número → vazio
      const e1 = falha(await salva(c, fx.cad, { a: [qAvi(fx, null)] }));
      expect(e1.code).toBe("P0001");
      expect(e1.msg).toBe("explosao_esvaziar_enviado: aviamentos=1 insumos=0");
      expect(e1.msg).toMatch(/^[\x20-\x7e]*$/);
      expect(JSON.parse(e1.detail)).toEqual({ aviamentos: [{ aviamento_id: fx.aviA, variante_aviamento_id: null }], insumos: [] });
      await intacto();

      // insumo 1: número → vazio
      const e2 = falha(await salva(c, fx.cad, { e: [qEtq(fx.etq1, null)] }));
      expect(e2.msg).toBe("explosao_esvaziar_enviado: aviamentos=0 insumos=1");
      expect(JSON.parse(e2.detail)).toEqual({ aviamentos: [], insumos: [fx.etq1] });
      await intacto();

      // os dois juntos + um valor válido no MESMO Salvar (B = 8): volta TUDO (o 8 não fica)
      const e3 = falha(await salva(c, fx.cad, { a: [qAvi(fx, null), qAvi(fx, 8, "B")], e: [qEtq(fx.etq1, null)] }));
      expect(e3.msg).toBe("explosao_esvaziar_enviado: aviamentos=1 insumos=1");
      expect(JSON.parse(e3.detail)).toEqual({ aviamentos: [{ aviamento_id: fx.aviA, variante_aviamento_id: null }], insumos: [fx.etq1] });
      await intacto();

      // insumo com enviar_por_tamanho preenchido: quantidade_enviar → vazio NÃO é esvaziar (o portão não o conta como vazio)
      ok(await salva(c, fx.cad, { e: [qEtq(fx.etq2, null)] }));
      expect(await insumo(c, fx.etq2)).toBeNull();

      // 0 passa (conferi e não vai); número → número passa
      ok(await salva(c, fx.cad, { a: [qAvi(fx, 0)], e: [qEtq(fx.etq1, 0)] }));
      expect(await linhasA(c, fx)).toEqual([0, 0]);
      expect(await insumo(c, fx.etq1)).toBe(0);
      ok(await salva(c, fx.cad, { a: [qAvi(fx, 12), qAvi(fx, 5, "B")] }));
      expect(await linhasA(c, fx)).toEqual([12, 0]);
      expect(await linhaB(c, fx)).toBe(5);
    });
  });

  it("I3: vazio que JÁ era vazio segue aceito no card enviado (conferir aos poucos); aba velha (sem fmt) que manda vazio não mexe; card NÃO enviado segue livre para esvaziar", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [null, null], b: 1, e1: null, e2: 4 });
      await marcaEnviado(c, fx);
      await usuarioComum(c);

      // reenvia o vazio de A e de insumo 1 (não mudou) + muda B e o insumo 2: passa
      ok(await salva(c, fx.cad, { a: [qAvi(fx, null), qAvi(fx, 9, "B")], e: [qEtq(fx.etq1, null), qEtq(fx.etq2, 6)] }));
      expect(await linhasA(c, fx)).toEqual([null, null]);
      expect(await linhaB(c, fx)).toBe(9);
      expect(await insumo(c, fx.etq2)).toBe(6);
      // aba velha mandando vazio em linha com número: não mexe e não recusa
      ok(await salva(c, fx.cad, { a: [qAvi(fx, null, "B", {})], e: [qEtq(fx.etq2, null, {})] }));
      expect(await linhaB(c, fx)).toBe(9);
      expect(await insumo(c, fx.etq2)).toBe(6);
      // conferiu A (5) → depois voltar a esvaziar é recusado
      ok(await salva(c, fx.cad, { a: [qAvi(fx, 5)] }));
      expect(await linhasA(c, fx)).toEqual([5, 0]);
      const e = falha(await salva(c, fx.cad, { a: [qAvi(fx, null)], e: [qEtq(fx.etq2, null)] }));
      expect(e.msg).toBe("explosao_esvaziar_enviado: aviamentos=1 insumos=1");
      expect(await linhasA(c, fx)).toEqual([5, 0]);

      // card que NÃO foi enviado: livre para esvaziar (a regra é só para o já enviado)
      const livre = await fixture(c, { a1: [3, 0], b: 1, e1: 2, e2: 4 });
      await usuarioComum(c);
      ok(await salva(c, livre.cad, { a: [qAvi(livre, null)], e: [qEtq(livre.etq1, null)] }));
      expect(await linhasA(c, livre)).toEqual([null, null]);
      expect(await insumo(c, livre.etq1)).toBeNull();
    });
  });

  // ═════════════════════════════════════════ Reenviar um card JÁ enviado ═════════════════════════════════════════
  it("Reenviar card já enviado: com tudo conferido reenvia (baixa refeita, mesma contagem); linha esvaziada por fora BLOQUEIA com `explosao_sem_conferencia` (vence o I3) e a baixa antiga fica; baixar_estoque_tecido_corte idem", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [3, 0], b: 1, e1: 2, e2: 4, tecido: true });
      await usuarioComum(c);

      ok(await salva(c, fx.cad, { enviar: true })); // 1º envio
      const env1 = await estadoCad(c, fx);
      expect(env1.enviado).toBe(true);
      expect(env1.baixas).toBeGreaterThanOrEqual(1);

      // Reenviar com um número novo: passa, refaz a baixa (mesma contagem) e grava o número
      ok(await salva(c, fx.cad, { a: [qAvi(fx, 9)], enviar: true }));
      expect(await linhasA(c, fx)).toEqual([9, 0]);
      expect(await estadoCad(c, fx)).toEqual(env1);

      // alguém esvazia B por fora (API/SQL): o Reenviar recusa e a txn inteira volta (a baixa antiga NÃO é apagada)
      await preparo(c, () => c.query(`update public.cad_aviamentos set quantidade_separar = null where id = $1`, [fx.avB]));
      const e = falha(await salva(c, fx.cad, { a: [qAvi(fx, 7)], enviar: true }));
      expect(e.code).toBe("P0001");
      expect(e.msg).toBe("explosao_sem_conferencia: aviamentos=1 insumos=0"); // o portão do envio vence o I3
      expect(JSON.parse(e.detail).aviamentos).toEqual([{ aviamento_id: fx.aviB, variante_aviamento_id: null }]);
      expect(await estadoCad(c, fx)).toEqual(env1);
      expect(await linhasA(c, fx)).toEqual([9, 0]); // o 7 não ficou
      const eb = falha(await baixa(c, fx.cad));
      expect(eb.msg).toBe("explosao_sem_conferencia: aviamentos=1 insumos=0");
      expect(await estadoCad(c, fx)).toEqual(env1);

      // Reenviar esvaziando uma linha conferida no próprio payload: também o portão do envio (não o I3)
      await preparo(c, () => c.query(`update public.cad_aviamentos set quantidade_separar = 2 where id = $1`, [fx.avB]));
      const e2 = falha(await salva(c, fx.cad, { e: [qEtq(fx.etq1, null)], enviar: true }));
      expect(e2.msg).toBe("explosao_sem_conferencia: aviamentos=0 insumos=1");
      expect(await estadoCad(c, fx)).toEqual(env1);
      expect(await insumo(c, fx.etq1)).toBe(2);
    });
  });

  // ═════════════════════════════════════════ Auditoria: rótulo com variante, cor e repetidos ═════════════════════════════════════════
  it("Auditoria: o rótulo traz a VARIANTE e a COR do aviamento e a COR do insumo", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [1, 0], b: 2, e1: 100, e2: 3 });
      const { vid, cor } = await preparo(c, async () => {
        const cor = await um<{ id: string; nome: string }>(
          c,
          `select c.id, c.nome from public.cores c where c.tenant_id = $1 and c.nome is not null
              and not exists (select 1 from public.variantes_aviamento v where v.aviamento_id = $2 and v.cor_id = c.id and v.cor_apelido_id is null)
            order by c.id limit 1`, [T, fx.aviA]);
        const v = await um<{ id: string }>(
          c,
          `insert into public.variantes_aviamento (tenant_id, aviamento_id, cor_id, nome_variante) values ($1, $2, $3, 'Fio 40') returning id`, [T, fx.aviA, cor.id]);
        await c.query(`update public.cad_aviamentos set variante_aviamento_id = $2 where cad_id = $1 and aviamento_id = $3`, [fx.cad, v.id, fx.aviA]);
        await c.query(`update public.cad_etiquetas set cor_id = $2 where id = $1`, [fx.etq1, cor.id]);
        return { vid: v.id, cor };
      });
      await usuarioComum(c);
      ok(await salva(c, fx.cad, { a: [{ ...qAvi(fx, 5), variante_aviamento_id: vid }], e: [qEtq(fx.etq1, 80)] }));
      const ev = await auditoria(c, fx);
      expect(ev).toHaveLength(1);
      expect(ev[0].dados, JSON.stringify(ev)).toEqual({
        [`${fx.aviANome} · Fio 40 - ${cor.nome} — a separar`]: { de: 1, para: 5 }, // grupo = soma das linhas (1 + 0)
        [`${fx.et1Nome} · ${cor.nome} — a enviar`]: { de: 100, para: 80 },
      });
    });
  });

  it("Auditoria: grupo de aviamento e insumo REPETIDOS (mesmo rótulo) ganham ' (2)' na ordem estável — o antes/depois casa linha a linha", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [1, 0], b: 2, e1: 100, e2: 3 });
      const v = await preparo(c, async () => {
        // 2 variantes SEM cor e com o MESMO nome → 2 grupos do mesmo aviamento com o mesmo rótulo
        const v1 = (await um<{ id: string }>(c, `insert into public.variantes_aviamento (tenant_id, aviamento_id, nome_variante) values ($1, $2, 'Dup') returning id`, [T, fx.aviA])).id;
        const v2 = (await um<{ id: string }>(c, `insert into public.variantes_aviamento (tenant_id, aviamento_id, nome_variante) values ($1, $2, 'Dup') returning id`, [T, fx.aviA])).id;
        await c.query(`update public.cad_aviamentos set variante_aviamento_id = $2 where id = $1`, [fx.avA[0], v1]);
        await c.query(`update public.cad_aviamentos set variante_aviamento_id = $2 where id = $1`, [fx.avA[1], v2]);
        // os 2 insumos viram o MESMO insumo (mesmo nome, sem cor); a ordem estável é o consumo (1 e 2)
        await c.query(`update public.cad_etiquetas set etiqueta_id = $2, consumo = 1, cor_id = null where id = $1`, [fx.etq1, fx.et1]);
        await c.query(`update public.cad_etiquetas set etiqueta_id = $2, consumo = 2, cor_id = null where id = $1`, [fx.etq2, fx.et1]);
        return { v1, v2 };
      });
      await usuarioComum(c);
      ok(await salva(c, fx.cad, {
        a: [{ ...qAvi(fx, 5), variante_aviamento_id: v.v1 }, { ...qAvi(fx, 7), variante_aviamento_id: v.v2 }],
        e: [qEtq(fx.etq1, 80), qEtq(fx.etq2, 9)],
      }));
      const ev = await auditoria(c, fx);
      expect(ev).toHaveLength(1);
      // a ordem estável do grupo é "aviamento|variante" (texto): o menor id fica com o rótulo puro
      const [primeiro, segundo] = [v.v1, v.v2].sort();
      const de = { [v.v1]: 1, [v.v2]: 0 };
      const para = { [v.v1]: 5, [v.v2]: 7 };
      const base = `${fx.aviANome} · Dup — a separar`;
      expect(ev[0].dados, JSON.stringify(ev)).toEqual({
        [base]: { de: de[primeiro], para: para[primeiro] },
        [`${base} (2)`]: { de: de[segundo], para: para[segundo] },
        [`${fx.et1Nome} — a enviar`]: { de: 100, para: 80 },
        [`${fx.et1Nome} — a enviar (2)`]: { de: 3, para: 9 },
      });
    });
  });

  // ═════════════════════════════════════════ M2 · a foto de antes falhar não derruba o Salvar ═════════════════════════════════════════
  it("M2: se a foto de ANTES falhar, o Salvar grava normalmente (sem o evento da Auditoria)", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      await comoUsuario(c);
      const fx = await fixture(c, { a1: [1, 0], b: 2, e1: 100, e2: 3 });
      await usuarioComum(c);
      await preparo(c, () => c.query(`create or replace function public._explosao_foto(_cad_id uuid) returns jsonb language plpgsql set search_path to 'public' as $$ begin raise exception 'boom'; end $$`));
      ok(await salva(c, fx.cad, { a: [qAvi(fx, 5)], e: [qEtq(fx.etq1, 80)] }));
      expect(await linhasA(c, fx)).toEqual([5, 0]);
      expect(await insumo(c, fx.etq1)).toBe(80);
      expect(await auditoria(c, fx)).toHaveLength(0);
    });
  });
});
