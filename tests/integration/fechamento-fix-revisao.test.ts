// Fechamento de custo/preco — Task 11.8-BANCO (fix-wave da revisao da Task 11). Migration 20261221170000 (+ _down) e ajustes nos
// _down / _down_drop existentes. Roda so na copia local (txn revertida; aplicarArquivo tira o BEGIN/COMMIT, nunca \i).
//  A  I-1 acabado:  importar_produto_linha (COMPLEMENTAR) de produto COM card: custo fechado -> 42501 custo_fechado; so preco fechado ->
//                   42501 preco_fechado; mesma planilha passa (inalterado); card ABERTO passa e o recompute move o preco do card.
//  B  I-1 importado: idem.
//  C  I-1 bordas:   produto SEM card e CRIAR (card novo nasce aberto) continuam passando.
//  D  Minor 2:      _custo_recalcular_modelos nao mexe em card de custo FECHADO (e continua recalculando o aberto).
//  E  Meta-teste:   varredura em pg_proc: so as funcoes da allowlist fazem UPDATE de ENTRADA de custo/preco de produtos_* sem barra/recompute.
//  F  Minor 1:      _down da 120000 recusa fora da ordem LIFO (antes do _down da 140000) e passa na ordem.
//  G  Minor 5:      _down_drop da 141000/161000 dropam as 5 funcoes de gatilho neutralizadas (so quando seguro) e sao idempotentes.
//  H  Formato:      ida (md5 pinado, guarda, reaplicar recusa), _down restaura md5 de antes, ACL preservada.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo, aplicarSql } from "./mig-txn";
import { volta5BSePreciso } from "./importar-alvo-helpers"; // [obrig 5B] a 997500 (Importar/Integração) fica por cima do texto do Fechamento: sai primeiro (LIFO) para os pinos abaixo valerem
import { voltaSlmSePreciso } from "./slm-helpers"; // [slm] salvar_card_planejamento no texto de produção antes do _down da 120000 (LIFO)

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const U = "0c0c0c0c-0000-4000-8000-0000000f0181";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261221170000_fechamento_fix_revisao.sql";
const DOWN = "supabase/rollback/20261221170000_fechamento_fix_revisao_down.sql";
const DOWN120 = "supabase/rollback/20261221120000_fechamento_travas_down.sql";
const DOWN140 = "supabase/rollback/20261221140000_fechamento_trava_composicao_down.sql";
const DROP141 = "supabase/rollback/20261221141000_fechamento_trava_composicao_gatilhos_down_drop.sql";
const DOWN160 = "supabase/rollback/20261221160000_fechamento_delegacao_papel_down.sql";
const DROP161 = "supabase/rollback/20261221161000_fechamento_delegacao_papel_gatilhos_down_drop.sql";

const IPL = "public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)";
const CRM = "public._custo_recalcular_modelos(uuid,uuid[])";
const ANTES = { [IPL]: "f9519d83ec575b857dd41e63cd5a81f2", [CRM]: "89c502499b65b52964a03b0ad5856138" };
const DEPOIS = { [IPL]: "93b5aab53b2761f38d888a66517218f0", [CRM]: "293f20e759d29da89843d2cbf93ebf95" };

async function md5De(c: Client, fn: string): Promise<string> {
  return (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) m`, [fn])).m;
}
async function existe(c: Client, fn: string): Promise<boolean> {
  return (await um<{ p: boolean }>(c, `SELECT to_regprocedure($1) IS NOT NULL p`, [fn])).p;
}
/** Aplica um arquivo SEM BEGIN/COMMIT (um DO por tabela) DENTRO da txn: o harness exige 1 par. */
async function aplicaArq(c: Client, rel: string): Promise<void> {
  await aplicarSql(c, `BEGIN;\n${readFileSync(ROOT + rel, "utf8")}\nCOMMIT;`, rel);
}

/** Garante a 170000 aplicada (a copia pode ja ter, persistida; senao aplica DENTRO da txn). */
async function aplica(c: Client): Promise<void> {
  await volta5BSePreciso(c);
  if ((await md5De(c, IPL)) === ANTES[IPL]) await aplicarArquivo(c, MIG);
  await ligaModulos(c);
  await semeiaUsuario(c);
}

async function semeiaUsuario(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [U, `${U}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1,$2,$3,'Importador 11.8','user')
       ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [U, T, `${U}@teste`],
    );
    for (const p of [
      "importar",
      "criacao_planejamento",
      "criacao_desenvolvimento",
      "criacao_produto_acabado",
      "criacao_produto_importado",
      "criacao_planejamento:custos",
      "criacao_planejamento:preco_venda",
      "criacao_planejamento:preco_atacado",
    ])
      await c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)
         ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver=true, pode_editar=true`,
        [U, T, p],
      );
  });
}
async function ligaModulos(c: Client): Promise<void> {
  await semJwt(c, async () => {
    const mods = `jsonb_build_object('produto_acabado',true,'produto_importado',true,'criacao',true,'producao',true)`;
    await c.query(
      `INSERT INTO public.tenant_config (tenant_id, modules) VALUES ($1, ${mods})
       ON CONFLICT (tenant_id) DO UPDATE SET modules = public.tenant_config.modules || ${mods}`,
      [T],
    );
  });
}

type Res = { ok: true; rows: Record<string, unknown>[] } | { ok: false; code: string; msg: string };
/** Roda `sql` como o PAPEL authenticated com o JWT de U (RPC publica) e DESFAZ o efeito (savepoint), salvo `keep`. */
async function chama(c: Client, sql: string, params: unknown[] = [], keep = false): Promise<Res> {
  await c.query("SAVEPOINT t118");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U, role: "authenticated" })]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    if (!keep) await c.query("ROLLBACK TO SAVEPOINT t118");
    await c.query("RELEASE SAVEPOINT t118");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT t118");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT t118");
    return { ok: false, code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
  }
}
function erro(r: Res): { code: string; msg: string } {
  if (r.ok) throw new Error(`esperava erro, mas passou: ${JSON.stringify(r.rows)}`);
  return r;
}
function barrado(r: Res, msg: "custo_fechado" | "preco_fechado"): void {
  const e = erro(r);
  expect([e.code, e.msg]).toEqual(["42501", msg]);
  expect(e.msg).toMatch(/^[\x20-\x7e]*$/);
}
function sucesso(r: Res): Record<string, unknown> {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
  return (r.rows[0] as { importar_produto_linha: Record<string, unknown> }).importar_produto_linha;
}

async function precos(c: Client, modelo: string): Promise<{ venda: number | null; atacado: number | null }> {
  const r = await semJwt(c, () =>
    um<{ v: string | null; a: string | null }>(c, `SELECT preco_venda::text v, preco_atacado::text a FROM public.modelos WHERE id=$1`, [modelo]),
  );
  return { venda: r.v === null ? null : Number(r.v), atacado: r.a === null ? null : Number(r.a) };
}
async function fecha(c: Client, modelo: string, o: { custo?: boolean; varejo?: boolean; atacado?: boolean }): Promise<void> {
  await semJwt(c, async () => {
    if (o.custo) await c.query(`UPDATE public.modelos SET custo_fechado_em='2026-01-02T03:04:05Z'::timestamptz, custo_fechado_por_nome='Antigo C' WHERE id=$1`, [modelo]);
    if (o.varejo) await c.query(`UPDATE public.modelos SET preco_varejo_fechado_em='2026-01-02T03:04:05Z'::timestamptz, preco_varejo_fechado_por_nome='Antigo V' WHERE id=$1`, [modelo]);
    if (o.atacado) await c.query(`UPDATE public.modelos SET preco_atacado_fechado_em='2026-01-02T03:04:05Z'::timestamptz, preco_atacado_fechado_por_nome='Antigo A' WHERE id=$1`, [modelo]);
  });
}
const TUDO = { custo: true, varejo: true, atacado: true };
const SO_PRECO = { varejo: true, atacado: true };

type Fx = { grupo: string; cat: string };
async function prepara(c: Client): Promise<Fx> {
  return semJwt(c, async () => {
    const grupo = (await um<{ id: string }>(c, `INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1,'T118 grupo') RETURNING id`, [T])).id;
    const cat = (await um<{ id: string }>(c, `INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1,'T118 cat') RETURNING id`, [T])).id;
    return { grupo, cat };
  });
}
async function empresa(c: Client): Promise<string> {
  return semJwt(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.empresas (tenant_id, nome_fantasia) VALUES ($1,'Forn T118') RETURNING id`, [T])).id);
}

/** Produto ACABADO com card: custo 100, markup varejo 2 / atacado 1,5 -> venda 200 / atacado 150. `semCard` = produto sem modelo_id. */
async function acabado(c: Client, fx: Fx, o: { semCard?: boolean } = {}): Promise<{ produto: string; modelo: string | null }> {
  const emp = await empresa(c);
  return semJwt(c, async () => {
    const modelo = o.semCard
      ? null
      : (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1,'T118 acabado','revenda') RETURNING id`, [T])).id;
    const produto = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.produtos_acabados (tenant_id, nome, modelo_id, empresa_id, grupo_id, categoria_id, valor_unitario, desconto_pct, markup_varejo, markup_atacado, qtd_total, grade_proporcao)
         VALUES ($1,'T118 acabado prod',$2,$3,$4,$5,100,0,2,1.5,0,'{}'::jsonb) RETURNING id`,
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
/** Produto IMPORTADO com card: landed 10 (valor_unitario_m1 10, 1 etapa merc 100% cot 1, qtd 100) -> venda 20 (mk 2) / atacado 15 (mk 1,5). */
async function importado(c: Client, fx: Fx): Promise<{ produto: string; modelo: string }> {
  return semJwt(c, async () => {
    const modelo = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1,'T118 importado','importado') RETURNING id`, [T])).id;
    const produto = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.produtos_importados (tenant_id, nome, modelo_id, grupo_id, categoria_id, valor_unitario_m1, cotacao_ref, cotacao_final, peso_kg, transporte_m2, desconto_pct, qtd_total, markup_varejo, markup_atacado)
         VALUES ($1,'T118 importado prod',$2,$3,$4,10,1,1,0,0,0,100,2,1.5) RETURNING id`,
        [T, modelo, fx.grupo, fx.cat],
      )
    ).id;
    await c.query(
      `INSERT INTO public.produto_importado_etapas (tenant_id, produto_importado_id, ordem, rotulo, base, percentual, cotacao) VALUES ($1,$2,0,'Merc','mercadoria',100,1)`,
      [T, produto],
    );
    await c.query(`SELECT public._imp_recomputar_precos_modelo($1)`, [produto]);
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id=$1`, [modelo]);
    return { produto, modelo };
  });
}

const IMPORTA = `SELECT public.importar_produto_linha($1::jsonb, '[]'::jsonb, $2, $3::uuid, false) AS importar_produto_linha`;
const cab = (fx: Fx, nome: string, extra: Record<string, string> = {}): string => JSON.stringify({ nome, grupo_id: fx.grupo, categoria_id: fx.cat, ...extra });

describe.skipIf(!RODA)("fechamento Task 11.8-BANCO — I-1 import complementar + minors 1/2/5", () => {
  // ================= A. I-1 acabado =================
  it("A1: acabado com CUSTO+PRECO fechados: complementar mudando valor_unitario = 42501 custo_fechado (NAO 'inalterado'); preco nao muda", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      await fecha(c, modelo!, TUDO);
      barrado(await chama(c, IMPORTA, [cab(fx, "T118 acabado prod", { valor_unitario: "200" }), "revenda", produto], true), "custo_fechado");
      expect(await precos(c, modelo!)).toEqual({ venda: 200, atacado: 150 });
      const vu = await semJwt(c, () => um<{ v: string }>(c, `SELECT valor_unitario::text v FROM public.produtos_acabados WHERE id=$1`, [produto]));
      expect(Number(vu.v)).toBe(100); // a excecao desfaz a linha inteira
      // desconto tambem e entrada de custo
      barrado(await chama(c, IMPORTA, [cab(fx, "T118 acabado prod", { desconto_pct: "10" }), "revenda", produto]), "custo_fechado");
    });
  });

  it("A2: acabado so com PRECO fechado (custo aberto): mudar valor_unitario ou markup = 42501 preco_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      await fecha(c, modelo!, SO_PRECO);
      barrado(await chama(c, IMPORTA, [cab(fx, "T118 acabado prod", { valor_unitario: "200" }), "revenda", produto], true), "preco_fechado");
      barrado(await chama(c, IMPORTA, [cab(fx, "T118 acabado prod", { markup_varejo: "3" }), "revenda", produto]), "preco_fechado");
      expect(await precos(c, modelo!)).toEqual({ venda: 200, atacado: 150 });
    });
  });

  it("A3: acabado com custo+preco fechados: reimportar a MESMA planilha (valores iguais) e campo nao-custo (nome/colecao) passam como 'inalterado'", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      await fecha(c, modelo!, TUDO);
      const r = sucesso(await chama(c, IMPORTA, [cab(fx, "T118 acabado prod", { valor_unitario: "100", desconto_pct: "0", markup_varejo: "2", markup_atacado: "1.5", subcolecao: "Verao" }), "revenda", produto], true));
      expect(r.acao).toBe("inalterado");
      expect(await precos(c, modelo!)).toEqual({ venda: 200, atacado: 150 });
    });
  });

  it("A4: acabado com card ABERTO: complementar passa ('complementado') e o RECOMPUTE move o preco do card (200/150 -> 400/300)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      const r = sucesso(await chama(c, IMPORTA, [cab(fx, "T118 acabado prod", { valor_unitario: "200" }), "revenda", produto], true));
      expect(r.acao).toBe("complementado");
      expect(await precos(c, modelo!)).toEqual({ venda: 400, atacado: 300 });
    });
  });

  it("A5: acabado com so o VAREJO fechado: mexer so o markup do ATACADO passa (atacado move, varejo fica); mexer o do varejo barra", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await acabado(c, fx);
      await fecha(c, modelo!, { varejo: true });
      sucesso(await chama(c, IMPORTA, [cab(fx, "T118 acabado prod", { markup_atacado: "2" }), "revenda", produto], true));
      expect(await precos(c, modelo!)).toEqual({ venda: 200, atacado: 200 });
      barrado(await chama(c, IMPORTA, [cab(fx, "T118 acabado prod", { markup_varejo: "3" }), "revenda", produto]), "preco_fechado");
    });
  });

  // ================= B. I-1 importado =================
  it("B1: importado com CUSTO+PRECO fechados: complementar mudando valor_unitario_m1 / peso / qtd_total = 42501 custo_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await importado(c, fx);
      await fecha(c, modelo, TUDO);
      for (const extra of [{ valor_unitario_m1: "20" }, { peso_kg: "1" }, { qtd_total: "200" }, { cotacao_final: "2" }, { desconto_pct: "10" }]) {
        barrado(await chama(c, IMPORTA, [cab(fx, "T118 importado prod", extra), "importado", produto]), "custo_fechado");
      }
      expect(await precos(c, modelo)).toEqual({ venda: 20, atacado: 15 });
    });
  });

  it("B2: importado so com PRECO fechado: mudar valor_unitario_m1 ou markup = 42501 preco_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await importado(c, fx);
      await fecha(c, modelo, SO_PRECO);
      barrado(await chama(c, IMPORTA, [cab(fx, "T118 importado prod", { valor_unitario_m1: "20" }), "importado", produto]), "preco_fechado");
      barrado(await chama(c, IMPORTA, [cab(fx, "T118 importado prod", { markup_atacado: "3" }), "importado", produto]), "preco_fechado");
      expect(await precos(c, modelo)).toEqual({ venda: 20, atacado: 15 });
    });
  });

  it("B3: importado com custo+preco fechados: mesma planilha / campo nao-custo passa ('inalterado')", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await importado(c, fx);
      await fecha(c, modelo, TUDO);
      const r = sucesso(await chama(c, IMPORTA, [cab(fx, "T118 importado prod", { valor_unitario_m1: "10", qtd_total: "100", markup_varejo: "2", subcolecao: "Inverno" }), "importado", produto]));
      expect(r.acao).toBe("inalterado");
      expect(await precos(c, modelo)).toEqual({ venda: 20, atacado: 15 });
    });
  });

  it("B4: importado com card ABERTO: passa ('complementado') e o RECOMPUTE move o preco (20/15 -> 40/30)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto, modelo } = await importado(c, fx);
      const r = sucesso(await chama(c, IMPORTA, [cab(fx, "T118 importado prod", { valor_unitario_m1: "20" }), "importado", produto], true));
      expect(r.acao).toBe("complementado");
      expect(await precos(c, modelo)).toEqual({ venda: 40, atacado: 30 });
    });
  });

  // ================= C. bordas: sem card / criar =================
  it("C1: produto SEM card: complementar mudando o custo passa (cria o card) e o card nasce ABERTO", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const { produto } = await acabado(c, fx, { semCard: true });
      const r = sucesso(await chama(c, IMPORTA, [cab(fx, "T118 acabado prod", { valor_unitario: "200" }), "revenda", produto], true));
      expect(r.produto_id).toBe(produto); // sem card: nada a barrar (nao e erro); o card e criado abaixo
      const m = await semJwt(c, () =>
        um<{ modelo_id: string | null; aberto: boolean }>(
          c,
          `SELECT p.modelo_id, (m.custo_fechado_em IS NULL AND m.preco_varejo_fechado_em IS NULL AND m.preco_atacado_fechado_em IS NULL) aberto
             FROM public.produtos_acabados p LEFT JOIN public.modelos m ON m.id = p.modelo_id WHERE p.id=$1`,
          [produto],
        ),
      );
      expect(m.modelo_id).not.toBeNull();
      expect(m.aberto).toBe(true);
    });
  });

  it("C2: CRIAR produto novo (importar nome novo, sem alvo) passa e nasce com card ABERTO (acao 'criado')", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await prepara(c);
      const r = sucesso(await chama(c, IMPORTA, [cab(fx, "T118 produto novo", { valor_unitario: "50", markup_varejo: "2" }), "revenda", null], true));
      expect(r.acao).toBe("criado");
      expect(typeof r.modelo_id).toBe("string");
      const m = await semJwt(c, () =>
        um<{ aberto: boolean }>(c, `SELECT (custo_fechado_em IS NULL AND preco_varejo_fechado_em IS NULL AND preco_atacado_fechado_em IS NULL) aberto FROM public.modelos WHERE id=$1`, [r.modelo_id]),
      );
      expect(m.aberto).toBe(true);
    });
  });

  // ================= D. Minor 2: _custo_recalcular_modelos =================
  it("D1: _custo_recalcular_modelos NAO mexe em card de custo FECHADO (custo_peca_previsto fica); o card ABERTO e recalculado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { fechado, aberto } = await semJwt(c, async () => {
        const mk = async (nome: string) => {
          const id = (
            await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem, custo_peca_previsto) VALUES ($1,$2,'interno',999) RETURNING id`, [T, nome])
          ).id;
          return id;
        };
        return { fechado: await mk("T118 fechado"), aberto: await mk("T118 aberto") };
      });
      await fecha(c, fechado, { custo: true });
      const n = await semJwt(c, () => um<{ n: number }>(c, `SELECT public._custo_recalcular_modelos($1, ARRAY[$2,$3]::uuid[]) n`, [T, fechado, aberto]));
      expect(n.n).toBe(1); // so o aberto contou
      const v = await semJwt(c, () =>
        um<{ f: string; a: string }>(
          c,
          `SELECT (SELECT custo_peca_previsto::text FROM public.modelos WHERE id=$1) f, (SELECT custo_peca_previsto::text FROM public.modelos WHERE id=$2) a`,
          [fechado, aberto],
        ),
      );
      expect(Number(v.f)).toBe(999); // fechado: intocado
      expect(Number(v.a)).not.toBe(999); // aberto: recalculado (sem composicao = 0)
      // so o fechado na lista: 0 e nada muda
      const n2 = await semJwt(c, () => um<{ n: number }>(c, `SELECT public._custo_recalcular_modelos($1, ARRAY[$2]::uuid[]) n`, [T, fechado]));
      expect(n2.n).toBe(0);
    });
  });

  // ================= E. meta-teste =================
  it("E1 (meta): so as funcoes da allowlist fazem UPDATE de ENTRADA de custo/preco de produtos_acabados/importados sem barra/recompute", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const r = await semJwt(c, () =>
        c.query<{ proname: string; prosrc: string }>(
          `SELECT p.proname, p.prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.prokind = 'f'
              AND p.prosrc ~* 'update\\s+(public\\.)?produtos_(acabados|importados)\\y'`,
        ),
      );
      // tabela com ou sem `public.` (o UPDATE do import usa SEM schema), com ou sem alias; pega o SET ate o WHERE/`;`.
      const reUpdate = /update\s+(?:public\.)?produtos_(?:acabados|importados)\b(?:\s+(?:as\s+)?[a-z_]\w*)?\s+set\b([\s\S]*?)(?:\bwhere\b|;|\bfrom\b|$)/gi;
      const reEntrada = /(?:^|[\s,(])(valor_unitario\w*|markup_\w+|cotacao\w*|peso_kg|transporte_m2|desconto_pct|qtd_total|preco_(?:atacado|varejo)_fixo)\s*=/i;
      const reGuarda = /_pa_recomputar_precos_modelo|_imp_recomputar_precos_modelo|_custo_fechado_barra|_preco_comprado_fechado_barra/;
      const ALLOW = /^(_limpar_|_p137_|fn_modelo_espelho_)/;
      const suspeitas: string[] = [];
      const vistas: string[] = [];
      for (const f of r.rows) {
        const sets = [...f.prosrc.matchAll(reUpdate)].map((m) => m[1]);
        if (!sets.some((s) => reEntrada.test(s))) continue;
        vistas.push(f.proname);
        if (ALLOW.test(f.proname)) continue;
        if (!reGuarda.test(f.prosrc)) suspeitas.push(f.proname);
      }
      // sanidade do proprio regex: tem de ENXERGAR o UPDATE sem `public.` do import (a funcao que motivou o teste) e os _core do Salvar.
      expect(vistas).toContain("importar_produto_linha");
      expect(vistas).toContain("_salvar_produto_acabado_core");
      if (process.env.T118_DEBUG) console.log("VISTAS", vistas.join(","));
      expect(suspeitas).toEqual([]);
    });
  });

  it("E2 (meta, sanidade): o regex PEGARIA o corpo antigo do import (sem barra/recompute) — a funcao de ANTES e flagada", async () => {
    // corpo de ANTES = ANTES md5: aplica o _down na txn e confere que a heuristica o acusa (prova que o meta-teste nao e vacuo).
    await withTx(async (c) => {
      await aplica(c);
      await aplicarArquivo(c, DOWN);
      const src = (await um<{ s: string }>(c, `SELECT prosrc s FROM pg_proc WHERE oid = 'public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)'::regprocedure`)).s;
      expect(/_custo_fechado_barra|_recomputar_precos_modelo|_preco_comprado_fechado_barra/.test(src)).toBe(false);
      expect(/update\s+(?:public\.)?produtos_(?:acabados|importados)\b/i.test(src)).toBe(true);
    });
  });

  // ================= F. Minor 1: _down da 120000 em ordem LIFO =================
  it("F1: _down da 120000 RECUSA fora da ordem (antes do _down da 140000) e PASSA depois dele; idempotente", async () => {
    await withTx(async (c) => {
      await aplica(c);
      // estado vivo = cadeia inteira (fn_seg e _custo_enfileirar da 140000): o _down da 120000 recusa, nada muda
      const antes = await md5De(c, "public._custo_enfileirar(uuid[],boolean)");
      await c.query("SAVEPOINT f1");
      await expect(aplicarArquivo(c, DOWN120)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/md5 do vivo divergente.*rode o _down da 140000 antes/) });
      await c.query("ROLLBACK TO SAVEPOINT f1");
      expect(await md5De(c, "public._custo_enfileirar(uuid[],boolean)")).toBe(antes);
      // na ordem: _down da 140000 primeiro, depois o da 120000 (o Status/Lacrado/Molde, por cima de salvar_card_planejamento, sai antes: LIFO)
      await voltaSlmSePreciso(c);
      await aplicarArquivo(c, DOWN140);
      await aplicarArquivo(c, DOWN120);
      expect(await md5De(c, "public._custo_enfileirar(uuid[],boolean)")).toBe("af8976a493758423d267325156f14633");
      expect(await md5De(c, "public.fn_modelo_preco_venda_gate()")).toBe("6fc5d4955a3f3d378072e82bfcf9051d");
      // rodada repetida = no-op (aceita o md5 de antes)
      await aplicarArquivo(c, DOWN120);
      expect(await md5De(c, "public._custo_enfileirar(uuid[],boolean)")).toBe("af8976a493758423d267325156f14633");
    });
  });

  // ================= G. Minor 5: _down_drop dropa as funcoes neutralizadas =================
  it("G1: _down_drop da 141000 so dropa fn_custo_fechado_composicao* quando NEUTRAS (apos o _down da 140000); idempotente", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const F1 = "public.fn_custo_fechado_composicao()";
      const F2 = "public.fn_custo_fechado_composicao_tecido()";
      expect(await existe(c, F1)).toBe(true);
      expect(await existe(c, F2)).toBe(true);
      // ainda AUTORIDADE (140000_down nao rodou): os gatilhos caem, as funcoes ficam (senao o _down da 140000 as recriaria orfas)
      await aplicaArq(c, DROP141);
      expect(await existe(c, F1)).toBe(true);
      expect(await existe(c, F2)).toBe(true);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int n FROM pg_trigger WHERE tgname='trg_aab_custo_fechado' AND NOT tgisinternal`)).n).toBe(0);
      // neutraliza e reaplica o drop: agora as 2 funcoes saem
      await aplicarArquivo(c, DOWN140);
      await aplicaArq(c, DROP141);
      expect(await existe(c, F1)).toBe(false);
      expect(await existe(c, F2)).toBe(false);
      await aplicaArq(c, DROP141); // idempotente
      expect(await existe(c, F1)).toBe(false);
    });
  });

  it("G2: _down_drop da 161000 dropa fn_preco_perm_so_rpc + fn_papel_so_por_rpc (e o _down da 160000 tolera a ausencia); idempotente", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const F1 = "public.fn_preco_perm_so_rpc()";
      const F2 = "public.fn_papel_so_por_rpc()";
      expect(await existe(c, F1)).toBe(true);
      expect(await existe(c, F2)).toBe(true);
      await aplicaArq(c, DROP161);
      expect(await existe(c, F1)).toBe(false);
      expect(await existe(c, F2)).toBe(false);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int n FROM pg_trigger WHERE tgname IN ('trg_aab_preco_perm_so_rpc','trg_aab_papel_so_rpc') AND NOT tgisinternal`)).n).toBe(0);
      await aplicaArq(c, DROP161); // idempotente
      await aplicarArquivo(c, DOWN160); // tolera a ausencia das 2 funcoes
      expect(await existe(c, F1)).toBe(false);
    });
  });

  // ================= H. formato =================
  it("H1: md5 pinados (depois da 170000); ida reaplicada e RECUSADA pela guarda; ACL preservada (authenticated executa, anon nao)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      for (const f of [IPL, CRM]) expect(await md5De(c, f), f).toBe(DEPOIS[f]);
      await c.query("SAVEPOINT h1");
      await expect(aplicarArquivo(c, MIG)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/md5 do vivo divergente/) });
      await c.query("ROLLBACK TO SAVEPOINT h1");
      const acl = await um<{ a: boolean; n: boolean }>(
        c,
        `SELECT has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') a, has_function_privilege('anon', $1::regprocedure, 'EXECUTE') n`,
        [IPL],
      );
      expect(acl.a).toBe(true);
      expect(acl.n).toBe(false);
      const def = (await um<{ d: string }>(c, `SELECT pg_get_functiondef($1::regprocedure) d`, [IPL])).d;
      expect(def).toMatch(/SECURITY DEFINER/);
    });
  });

  it("H2: _down restaura os 2 md5 de antes, idempotente; a ida volta a aplicar", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await aplicarArquivo(c, DOWN);
      for (const f of [IPL, CRM]) expect(await md5De(c, f), f).toBe(ANTES[f]);
      await aplicarArquivo(c, DOWN); // idempotente
      for (const f of [IPL, CRM]) expect(await md5De(c, f), f).toBe(ANTES[f]);
      await aplicarArquivo(c, MIG);
      for (const f of [IPL, CRM]) expect(await md5De(c, f), f).toBe(DEPOIS[f]);
    });
  });

  it("H3: _down recusa se alguem mexeu depois (md5 divergente)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await c.query(
        `CREATE OR REPLACE FUNCTION public._custo_recalcular_modelos(_tenant uuid, _ids uuid[]) RETURNS integer LANGUAGE sql AS $f$ SELECT 0 $f$`,
      );
      await c.query("SAVEPOINT h3");
      await expect(aplicarArquivo(c, DOWN)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/md5 do vivo divergente/) });
      await c.query("ROLLBACK TO SAVEPOINT h3");
    });
  });
});
