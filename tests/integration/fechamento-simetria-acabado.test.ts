// Fechamento de custo/preco — Task 11.9 (simetria do custo fechado no Produto Acabado). Migration 20261221170500 (+ _down).
// Roda so na copia local (txn revertida; aplicarArquivo tira o BEGIN/COMMIT, nunca \i).
//  A  Barra de custo: produto ACABADO COM card e custo FECHADO -> mudar valor_unitario / desconto_pct = 42501 custo_fechado (antes passava).
//  B  Nao e custo:    so nome/foto/markup (ou o MESMO valor_unitario/desconto) com custo fechado PASSA e grava.
//  C  Custo ABERTO:   passa e grava (o custo so morde quando fechado).
//  D  Bordas:         produto NOVO (criar), produto SEM card e o aplicador de custo (app.custo_sistema='on') passam.
//  E  Meta:           o acabado agora cita _custo_fechado_barra (simetria com o importado) e traz so a barra + as 2 colunas lidas.
//  F  Formato:        ida (md5 pinado, guarda, reaplicar recusa), _down restaura o md5 de antes, ACL preservada.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const U = "0c0c0c0c-0000-4000-8000-0000000f0191";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261221170500_fechamento_simetria_custo_acabado.sql";
const DOWN = "supabase/rollback/20261221170500_fechamento_simetria_custo_acabado_down.sql";
const CORE = "public._salvar_produto_acabado_core(uuid,jsonb,jsonb)";
const ANTES = "53a0745fd4f548547485679c19c2363a";
const DEPOIS = "6ee839664aa50b7a4cf3abb987275d80";

async function md5De(c: Client, fn: string): Promise<string> {
  return (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) m`, [fn])).m;
}
/** Garante a 170500 aplicada (a copia pode ja ter, persistida; senao aplica DENTRO da txn). */
async function aplica(c: Client): Promise<void> {
  if ((await md5De(c, CORE)) === ANTES) await aplicarArquivo(c, MIG);
  await semJwt(c, async () => {
    const mods = `jsonb_build_object('produto_acabado',true,'criacao',true)`;
    await c.query(
      `INSERT INTO public.tenant_config (tenant_id, modules) VALUES ($1, ${mods})
       ON CONFLICT (tenant_id) DO UPDATE SET modules = public.tenant_config.modules || ${mods}`,
      [T],
    );
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [U, `${U}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1,$2,$3,'Acabado 11.9','user')
       ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [U, T, `${U}@teste`],
    );
    for (const p of ["criacao_produto_acabado", "criacao_planejamento"])
      await c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)
         ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver=true, pode_editar=true`,
        [U, T, p],
      );
  });
}

type Res = { ok: true; rows: Record<string, unknown>[] } | { ok: false; code: string; msg: string };
/** Roda `sql` como o PAPEL authenticated com o JWT de U (RPC publica) e DESFAZ o efeito (savepoint), salvo `keep`. */
async function chama(c: Client, sql: string, params: unknown[] = [], keep = false): Promise<Res> {
  await c.query("SAVEPOINT t119");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U, role: "authenticated" })]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    if (!keep) await c.query("ROLLBACK TO SAVEPOINT t119");
    await c.query("RELEASE SAVEPOINT t119");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT t119");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT t119");
    return { ok: false, code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
  }
}
function barrado(r: Res): void {
  if (r.ok) throw new Error(`esperava erro, mas passou: ${JSON.stringify(r.rows)}`);
  expect([r.code, r.msg]).toEqual(["42501", "custo_fechado"]);
  expect(r.msg).toMatch(/^[\x20-\x7e]*$/);
}
function passa(r: Res): void {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
}

type Fx = { grupo: string; cat: string };
async function prepara(c: Client): Promise<Fx> {
  return semJwt(c, async () => {
    const grupo = (await um<{ id: string }>(c, `INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1,'T119 grupo') RETURNING id`, [T])).id;
    const cat = (await um<{ id: string }>(c, `INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1,'T119 cat') RETURNING id`, [T])).id;
    return { grupo, cat };
  });
}
/** Produto ACABADO: custo 100, markup varejo 2 / atacado 1,5 -> venda 200 / atacado 150. `semCard` = produto sem modelo_id. */
async function acabado(c: Client, fx: Fx, o: { semCard?: boolean } = {}): Promise<{ produto: string; modelo: string | null }> {
  return semJwt(c, async () => {
    const emp = (await um<{ id: string }>(c, `INSERT INTO public.empresas (tenant_id, nome_fantasia) VALUES ($1,'Forn T119') RETURNING id`, [T])).id;
    const modelo = o.semCard
      ? null
      : (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1,'T119 acabado','revenda') RETURNING id`, [T])).id;
    const produto = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.produtos_acabados (tenant_id, nome, modelo_id, empresa_id, grupo_id, categoria_id, valor_unitario, desconto_pct, markup_varejo, markup_atacado, qtd_total, grade_proporcao)
         VALUES ($1,'T119 acabado prod',$2,$3,$4,$5,100,0,2,1.5,0,'{}'::jsonb) RETURNING id`,
        [T, modelo, emp, fx.grupo, fx.cat],
      )
    ).id;
    if (modelo) {
      await c.query(`SELECT public._pa_recomputar_precos_modelo($1)`, [produto]); // como postgres sem JWT: nada barra
      await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id=$1`, [modelo]);
    }
    return { produto, modelo };
  });
}
async function fechaCusto(c: Client, modelo: string): Promise<void> {
  await semJwt(c, () =>
    c.query(`UPDATE public.modelos SET custo_fechado_em='2026-01-02T03:04:05Z'::timestamptz, custo_fechado_por_nome='Antigo C' WHERE id=$1`, [modelo]),
  );
}
async function fechaPreco(c: Client, modelo: string): Promise<void> {
  await semJwt(c, () =>
    c.query(
      `UPDATE public.modelos SET preco_varejo_fechado_em='2026-01-02T03:04:05Z'::timestamptz, preco_varejo_fechado_por_nome='Antigo V',
              preco_atacado_fechado_em='2026-01-02T03:04:05Z'::timestamptz, preco_atacado_fechado_por_nome='Antigo A' WHERE id=$1`,
      [modelo],
    ),
  );
}
async function linha(c: Client, produto: string): Promise<{ nome: string; vu: number; desc: number; foto: string | null; mk: number }> {
  const r = await semJwt(c, () =>
    um<{ nome: string; vu: string; d: string; foto: string | null; mk: string }>(
      c,
      `SELECT nome, valor_unitario::text vu, desconto_pct::text d, foto_url foto, markup_varejo::text mk FROM public.produtos_acabados WHERE id=$1`,
      [produto],
    ),
  );
  return { nome: r.nome, vu: Number(r.vu), desc: Number(r.d), foto: r.foto, mk: Number(r.mk) };
}
async function precoVenda(c: Client, modelo: string): Promise<number> {
  return Number((await semJwt(c, () => um<{ v: string }>(c, `SELECT preco_venda::text v FROM public.modelos WHERE id=$1`, [modelo]))).v);
}

const SALVA = `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb) AS id`;
/** _dados completo do produto do fixture (o UPDATE do core grava TODAS as colunas do _dados), com sobrescritas. */
const dados = (fx: Fx, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({
    nome: "T119 acabado prod", grupo_id: fx.grupo, categoria_id: fx.cat, qtd_total: 0,
    valor_unitario: "100", desconto_pct: "0", markup_varejo: "2", markup_atacado: "1.5",
    ...extra,
  });

describe.skipIf(!RODA)("fechamento Task 11.9 — simetria do custo fechado no Produto Acabado", () => {
  // ================= A. a barra =================
  it("A1: custo FECHADO: salvar mudando valor_unitario = 42501 custo_fechado (nada gravado)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      await fechaCusto(c, modelo!);
      barrado(await chama(c, SALVA, [produto, dados(fx, { valor_unitario: "200" })], true));
      expect((await linha(c, produto)).vu).toBe(100);
      expect(await precoVenda(c, modelo!)).toBe(200);
    });
  });

  it("A2: custo FECHADO: salvar mudando desconto_pct = 42501 custo_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      await fechaCusto(c, modelo!);
      barrado(await chama(c, SALVA, [produto, dados(fx, { desconto_pct: "10" })], true));
      expect((await linha(c, produto)).desc).toBe(0);
    });
  });

  it("A3: custo + preco FECHADOS: mudar valor_unitario cai na barra de CUSTO (custo_fechado, nao preco_fechado)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      await fechaCusto(c, modelo!);
      await fechaPreco(c, modelo!);
      barrado(await chama(c, SALVA, [produto, dados(fx, { valor_unitario: "150" })]));
    });
  });

  // ================= B. o que NAO e custo passa =================
  it("B1: custo FECHADO + preco aberto: so nome/foto/markup passa e grava (markup move o preco como no importado)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      await fechaCusto(c, modelo!);
      passa(await chama(c, SALVA, [produto, dados(fx, { nome: "T119 renomeado", foto_url: "https://x/y.png", markup_varejo: "3" })], true));
      const l = await linha(c, produto);
      expect([l.nome, l.foto, l.mk]).toEqual(["T119 renomeado", "https://x/y.png", 3]);
      expect(await precoVenda(c, modelo!)).toBe(300);
    });
  });

  it("B2: custo FECHADO: reenviar o MESMO valor_unitario/desconto (inclusive formatos equivalentes e arredondamento da coluna) passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      await fechaCusto(c, modelo!);
      passa(await chama(c, SALVA, [produto, dados(fx)]));
      passa(await chama(c, SALVA, [produto, dados(fx, { valor_unitario: "100.00", desconto_pct: "0.00" })]));
      passa(await chama(c, SALVA, [produto, dados(fx, { valor_unitario: "100.004", desconto_pct: "0.004" })])); // arredonda p/ 100.00 / 0.00
      passa(await chama(c, SALVA, [produto, dados(fx, { valor_unitario: 100, desconto_pct: 0 })]));
    });
  });

  it("B3: custo + preco FECHADOS: so nome passa (a barra de custo nao morde sem mudar custo)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      await fechaCusto(c, modelo!);
      await fechaPreco(c, modelo!);
      passa(await chama(c, SALVA, [produto, dados(fx, { nome: "T119 so nome" })]));
    });
  });

  // ================= C. custo aberto =================
  it("C1: custo ABERTO: mudar valor_unitario e desconto passa e grava; o preco do card acompanha", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      passa(await chama(c, SALVA, [produto, dados(fx, { valor_unitario: "150", desconto_pct: "10" })], true));
      const l = await linha(c, produto);
      expect([l.vu, l.desc]).toEqual([150, 10]);
      expect(await precoVenda(c, modelo!)).toBe(270); // 150 x 0,9 x 2
    });
  });

  // ================= D. bordas =================
  it("D1: produto NOVO (criar) e produto SEM card passam (mesmo mudando custo)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const r = await chama(c, SALVA, [null, dados(fx, { nome: "T119 novo", valor_unitario: "80" })], true);
      passa(r);
      const novo = (r as { ok: true; rows: { id: string }[] }).rows[0].id;
      expect((await linha(c, novo)).vu).toBe(80);
      const sem = await acabado(c, fx, { semCard: true });
      passa(await chama(c, SALVA, [sem.produto, dados(fx, { valor_unitario: "250", desconto_pct: "5" })], true));
      const l = await linha(c, sem.produto);
      expect([l.vu, l.desc]).toEqual([250, 5]);
    });
  });

  it("D2: o aplicador de custo (app.custo_sistema='on') passa mesmo com custo FECHADO (so o usuario e barrado)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      await fechaCusto(c, modelo!);
      await c.query(`SELECT set_config('app.custo_sistema','on',true)`);
      try {
        passa(await chama(c, SALVA, [produto, dados(fx, { valor_unitario: "120" })], true));
        expect((await linha(c, produto)).vu).toBe(120);
      } finally {
        await c.query(`SELECT set_config('app.custo_sistema','',true)`);
      }
    });
  });

  // ================= E. meta =================
  it("E1 (meta): o acabado cita _custo_fechado_barra como o importado; a barra e condicional e fica ANTES do UPDATE", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const pa = (await um<{ d: string }>(c, `SELECT pg_get_functiondef($1::regprocedure) d`, [CORE])).d;
      const imp = (await um<{ d: string }>(c, `SELECT pg_get_functiondef(p.oid) d FROM pg_proc p WHERE p.proname='_salvar_produto_importado_core'`)).d;
      expect(imp).toMatch(/_custo_fechado_barra/);
      expect(pa).toMatch(/_custo_fechado_barra\(v_modelo_id, true\)/);
      expect(pa).toMatch(/SECURITY DEFINER/);
      const iBarra = pa.indexOf("perform public._custo_fechado_barra");
      const iUpdate = pa.indexOf("update public.produtos_acabados set");
      expect(iBarra).toBeGreaterThan(0);
      expect(iBarra).toBeLessThan(iUpdate);
      // condicional (so com card E custo que muda) e so no ramo de UPDATE (depois do INSERT)
      expect(pa.slice(Math.max(0, iBarra - 400), iBarra)).toMatch(/v_modelo_id is not null[\s\S]*is distinct from v_valor_unitario_atual[\s\S]*is distinct from v_desconto_pct_atual/);
      expect(iBarra).toBeGreaterThan(pa.indexOf("insert into public.produtos_acabados"));
    });
  });

  // ================= F. formato =================
  it("F1: md5 pinados (depois da 170500); ida reaplicada e RECUSADA pela guarda; ACL preservada", async () => {
    await withTx(async (c) => {
      await aplica(c);
      expect(await md5De(c, CORE)).toBe(DEPOIS);
      await c.query("SAVEPOINT f1");
      await expect(aplicarArquivo(c, MIG)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/md5 do vivo divergente/) });
      await c.query("ROLLBACK TO SAVEPOINT f1");
      const acl = await um<{ a: boolean; n: boolean }>(
        c,
        `SELECT has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') a, has_function_privilege('anon', $1::regprocedure, 'EXECUTE') n`,
        [CORE],
      );
      // _core nunca foi chamavel por authenticated/anon (so o wrapper publico); a migration nao pode mudar isso
      expect([acl.a, acl.n]).toEqual([false, false]);
      const pub = await um<{ a: boolean; n: boolean }>(
        c,
        `SELECT has_function_privilege('authenticated','public.salvar_produto_acabado(uuid,jsonb,jsonb)'::regprocedure,'EXECUTE') a,
                has_function_privilege('anon','public.salvar_produto_acabado(uuid,jsonb,jsonb)'::regprocedure,'EXECUTE') n`,
      );
      expect(pub.a).toBe(true);
      expect(pub.n).toBe(false);
    });
  });

  it("F2: _down restaura o md5 de antes, idempotente; a ida volta a aplicar; sem a ida o custo fechado NAO barra (prova do antes)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await aplicarArquivo(c, DOWN);
      expect(await md5De(c, CORE)).toBe(ANTES);
      await aplicarArquivo(c, DOWN); // idempotente
      expect(await md5De(c, CORE)).toBe(ANTES);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      await fechaCusto(c, modelo!);
      passa(await chama(c, SALVA, [produto, dados(fx, { valor_unitario: "200" })])); // a assimetria de antes
      await aplicarArquivo(c, MIG);
      expect(await md5De(c, CORE)).toBe(DEPOIS);
      barrado(await chama(c, SALVA, [produto, dados(fx, { valor_unitario: "200" })]));
    });
  });

  it("F3: _down recusa se alguem mexeu depois (md5 divergente)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const def = (await um<{ d: string }>(c, `SELECT pg_get_functiondef($1::regprocedure) d`, [CORE])).d;
      await c.query(def.replace("v_valor_unitario_atual numeric;", "v_valor_unitario_atual numeric; v_x int;"));
      await c.query("SAVEPOINT f3");
      await expect(aplicarArquivo(c, DOWN)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/md5 do vivo divergente/) });
      await c.query("ROLLBACK TO SAVEPOINT f3");
    });
  });
});
