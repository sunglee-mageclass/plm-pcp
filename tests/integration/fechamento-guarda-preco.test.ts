// Fechamento de custo/preco — Task 11.4 (SENSIVEL): GUARDA DE RESULTADO no recompute do preco do COMPRADO (C1) + I3 do importado.
// Migration 20261221150000. Pre-requisito: 130000 + 140000 + 141000 vivas (o helper _preco_comprado_fechado_barra e o imp_core round 4).
// Roda so na copia local. A 150000 e aplicada DENTRO da txn do teste (aplicarArquivo: sem BEGIN/COMMIT, nunca \i) se a copia ainda
// nao a tem; se ja a tem, o teste usa o estado vivo. Estado-base aceito = md5 do imp_core ANTES ou DEPOIS da 150000.
//
// Cenarios (usuario com JWT + SET LOCAL ROLE authenticated; fechamento feito como postgres):
//  A  C1 do acabado: salvar_produto_acabado com preco fechado -> preco_fechado (o furo provado: 398->796); sem fechamento passa e move;
//     so nome/resultado igual passa; canal so-varejo fechado: mexer so o atacado passa.
//  B  OC do acabado (salvar_oc_p_acabado_itens, vincular_oc_p_acabado, fazer_pedido_p_acabado): barram so se o RESULTADO difere.
//  C  RECEBER OC (3 cores) com preco fechado PASSA e o preco SE MOVE (importado ponta-a-ponta; acabado: nucleo + fonte).
//  D  I3 do importado: com custo+preco fechados, nome/foto passa; custo -> custo_fechado; markup -> preco_fechado.
//  E  Meta-teste: so os 2 _core ligam a GUC e fazem UPDATE de preco; formato (EXECUTE revogado, wrapper fail-closed); ida/_down.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { desfazE2SePreciso } from "./e2-grade-helpers";
import { md5LossgSucessor, voltaLossgSePreciso } from "./lossg-helpers"; // LOSS GERAL 430000 redefine os 3 `_receber_*` por cima da 150000 (atrás de uma chave): LIFO + pino aceita o sucessor

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MIG = "supabase/migrations/20261221150000_fechamento_guarda_preco_comprado.sql";
const DOWN = "supabase/rollback/20261221150000_fechamento_guarda_preco_comprado_down.sql";

const PA_W = "public._pa_recomputar_precos_modelo(uuid)";
const IMP_W = "public._imp_recomputar_precos_modelo(uuid)";
const PA_CORE = "public._pa_recomputar_precos_modelo_core(uuid,boolean)";
const IMP_CORE = "public._imp_recomputar_precos_modelo_core(uuid,boolean)";
const REC_OC_PA = "public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)";
const REC_IT_PA = "public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)";
const REC_IT_IMP = "public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)";
const SALVA_IMP = "public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)";

// md5 (pg_get_functiondef) das 6 funcoes alteradas: ANTES e DEPOIS da 150000.
const ANTES: Record<string, string> = {
  [PA_W]: "5ab86f9ef7abd8f11310da804aa6eb4b",
  [IMP_W]: "1c525cb7ab309240c6fec182f59d58a8",
  [REC_OC_PA]: "125a50b41e8524e0a849bb5b26a5013f",
  [REC_IT_PA]: "126d86fc9a651d3694383760362c394d",
  [REC_IT_IMP]: "64844765b895edd0c91cc244731e9c86",
  [SALVA_IMP]: "5db888613817d168285c2dc9f411ee91",
};
const DEPOIS: Record<string, string> = {
  [PA_W]: "1acba9902f78291b3774c3c25034bacd",
  [IMP_W]: "736f641d979d061d8646bb6eaca23e40",
  [REC_OC_PA]: "632059dd1005b5932e4490fb5ed11574",
  [REC_IT_PA]: "61928b34ac82136a45eb04928cb309ed",
  [REC_IT_IMP]: "c7cc50cf15d81ef673b2422d4b0698dd",
  [SALVA_IMP]: "4cd3774dc7b6e60c2435f209485fa923",
};
const CORES_DEPOIS: Record<string, string> = {
  [PA_CORE]: "f2b0090f94d79816db15869bfe3ac825",
  [IMP_CORE]: "3ad768b3b8984263cea16816a9a286a4",
};

// Texto de `_salvar_produto_importado_core` DEPOIS da 150000 + a 20261223100000 (dist_pa_pi) por cima (md5 DEPOIS dela, registrado em lossg-helpers/e2-grade-produto-card): sucessor aceito do pino DEPOIS da 150000.
const SALVA_IMP_DIST = "cdab275333f699b98b7a1380ce780a6e";
// O inverso da dist_pa_pi (LIFO: ela fica POR CIMA da 150000 em `_salvar_produto_importado_core`). A guarda dele aceita exatamente os 2 textos (4cd3774d… ANTES, cdab2753… DEPOIS) e devolve 4cd3774d…, o que o `_down` da 150000 exige.
const DIST_PA_PI_DOWN = "supabase/rollback/20261223100000_dist_pa_pi_down.sql";

const U = "0c0c0c0c-0000-4000-8000-0000000f0114";

async function md5De(c: Client, fn: string): Promise<string> {
  return (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) m`, [fn])).m;
}

async function semeiaUsuario(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [U, `${U}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1,$2,$3,'Fechador 11.4','user')
       ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [U, T, `${U}@teste`],
    );
    for (const p of [
      "criacao_planejamento",
      "criacao_desenvolvimento",
      "criacao_produto_acabado",
      "criacao_produto_importado",
      "entrada_oc_p_acabado",
      "entrada_oc_p_importado",
      "criacao_planejamento:custos",
      "criacao_planejamento:preco_venda",
      "criacao_planejamento:preco_atacado",
      "criacao_planejamento:fechar_custo",
      "criacao_planejamento:fechar_preco",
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

/** Garante a 150000 APLICADA (a copia pode ja ter, persistida; senao aplica DENTRO da txn). Exige 130000/140000/141000 vivas. */
async function aplica(c: Client): Promise<void> {
  await desfazE2SePreciso(c); // LIFO: a 999720 (Deploy E, grade E2) redefine `_salvar_produto_importado_core` por cima da 150000 (bed58cba...); os pinos ANTES/DEPOIS abaixo sao do texto sem ela. No-op sem a cadeia E2 no ar
  const atual = await md5De(c, SALVA_IMP);
  if (atual === ANTES[SALVA_IMP]) await aplicarArquivo(c, MIG);
  else if (atual !== DEPOIS[SALVA_IMP] && atual !== SALVA_IMP_DIST) {
    throw new Error(
      `_salvar_produto_importado_core com md5 inesperado (${atual}): a 150000 exige 130000+140000+141000 aplicadas (antes esperado ${ANTES[SALVA_IMP]})`,
    );
  }
  await ligaModulos(c);
  await semeiaUsuario(c);
}

/** Estado de ANTES da 150000 (se a copia ja a tem, roda o _down DENTRO da txn). */
async function estadoAntes(c: Client): Promise<void> {
  await aplica(c);
  // as 2 `_down` da LOSS (450000/440000) PARAM com dado da copia (aviamento de CAD cortado com 0 digitado) sem a confirmacao de SESSAO, de proposito; a txn do teste e desfeita no fim (o SET volta junto)
  await c.query("SET app.confirmo_baixa_voltar_450000 = 'sim'");
  await c.query("SET app.confirmo_baixa_voltar_440000 = 'sim'");
  try {
    await voltaLossgSePreciso(c); // LIFO: a 430000 (LOSS GERAL) está por cima dos 3 `_receber_*` — o `_down` da 150000 só aceita o texto dela
  } finally {
    await c.query("RESET app.confirmo_baixa_voltar_450000");
    await c.query("RESET app.confirmo_baixa_voltar_440000");
  }
  // LIFO: com a dist_pa_pi (20261223100000) por cima da 150000 o `_down` da 150000 recusa (md5 do vivo = cdab2753…, esperado 4cd3774d…): o inverso dela sai ANTES. No-op sem ela no ar.
  if ((await md5De(c, SALVA_IMP)) === SALVA_IMP_DIST) {
    await aplicarArquivo(c, DIST_PA_PI_DOWN);
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
    await c.query("SET LOCAL check_function_bodies = on");
  }
  await aplicarArquivo(c, DOWN);
}

type Res = { ok: true; rows: Record<string, unknown>[] } | { ok: false; code: string; msg: string };
/**
 * Roda `sql` como usuario com JWT. `role` = SET LOCAL ROLE authenticated (RPC publica); sem `role` roda como postgres COM JWT
 * (auth.uid() presente) para chamar _core direto. `keep` = mantem as mudancas (default: desfaz com ROLLBACK TO SAVEPOINT).
 */
async function chama(
  c: Client,
  sql: string,
  params: unknown[] = [],
  opt: { keep?: boolean; role?: boolean; user?: string | null } = {},
): Promise<Res> {
  const { keep = false, role = true, user = U } = opt;
  await c.query("SAVEPOINT t114");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    if (role) await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    if (role) await c.query("RESET ROLE");
    if (!keep) await c.query("ROLLBACK TO SAVEPOINT t114");
    await c.query("RELEASE SAVEPOINT t114");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT t114");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT t114");
    return { ok: false, code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
  }
}
function erro(r: Res): { code: string; msg: string } {
  if (r.ok) throw new Error("esperava erro, mas passou");
  return r;
}
function sucesso(r: Res): void {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
}
function preco_fechado(r: Res): void {
  const e = erro(r);
  expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
  expect(e.msg).toMatch(/^[\x20-\x7e]*$/);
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

async function empresa(c: Client): Promise<string> {
  return semJwt(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.empresas (tenant_id, nome_fantasia) VALUES ($1,'Forn T114') RETURNING id`, [T])).id);
}

/** Produto ACABADO (revenda) com card: custo 100 (valor_unitario), markup varejo 2 / atacado 1,5 -> venda 200 / atacado 150. */
async function acabado(c: Client, o: { comPedido?: boolean } = {}): Promise<{ produto: string; modelo: string; empresa: string }> {
  const emp = await empresa(c);
  return semJwt(c, async () => {
    const modelo = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1,'T114 acabado','revenda') RETURNING id`, [T])).id;
    const produto = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.produtos_acabados (tenant_id, nome, modelo_id, empresa_id, valor_unitario, desconto_pct, markup_varejo, markup_atacado, qtd_total, grade_proporcao)
         VALUES ($1,'T114 acabado prod',$2,$3,100,0,2,1.5,$4,$5::jsonb) RETURNING id`,
        [T, modelo, emp, o.comPedido ? 10 : 0, o.comPedido ? JSON.stringify({ M: 1 }) : "{}"],
      )
    ).id;
    if (o.comPedido) {
      await c.query(`INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, peso, qtd) VALUES ($1,$2,1,1,10)`, [T, produto]);
    }
    await c.query(`SELECT public._pa_recomputar_precos_modelo($1)`, [produto]); // como postgres sem JWT: nada barra
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id=$1`, [modelo]);
    return { produto, modelo, empresa: emp };
  });
}

/** Produto IMPORTADO com card: landed 10 (valor_unitario_m1 10, 1 etapa merc 100% cot 1, qtd 100) -> venda 20 (mk 2) / atacado 15 (mk 1,5). */
async function importado(c: Client): Promise<{ produto: string; modelo: string }> {
  return semJwt(c, async () => {
    const modelo = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1,'T114 importado','importado') RETURNING id`, [T])).id;
    const produto = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.produtos_importados (tenant_id, nome, modelo_id, valor_unitario_m1, cotacao_ref, cotacao_final, peso_kg, transporte_m2, desconto_pct, qtd_total, markup_varejo, markup_atacado)
         VALUES ($1,'T114 importado prod',$2,10,1,1,0,0,0,100,2,1.5) RETURNING id`,
        [T, modelo],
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
/** _dados do importado: o Salvar SEMPRE regrava markups a partir de _dados (ausente = NULL), entao todo save re-envia os atuais (2 / 1,5). */
const dadosImp = (extra: Record<string, string> = {}): string => JSON.stringify({ markup_varejo: "2", markup_atacado: "1.5", ...extra });
const ETAPA_IMP = JSON.stringify([{ ordem: 0, rotulo: "Merc", base: "mercadoria", percentual: 100, cotacao: 1 }]);

/** OC do acabado com 1 item. produto null = item avulso (legado). */
async function ocAcabado(c: Client, emp: string, produto: string | null, vu: number): Promise<{ oc: string; item: string }> {
  return semJwt(c, async () => {
    const oc = (await um<{ id: string }>(c, `INSERT INTO public.ocs_p_acabado (tenant_id, numero, empresa_id) VALUES ($1,'T114-OC-' || substr(md5(random()::text),1,6),$2) RETURNING id`, [T, emp])).id;
    const item = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.ocs_p_acabado_itens (tenant_id, oc_id, ordem, produto_acabado_id, nome_produto, qtd_total, valor_unitario, desconto_pct, grade_detalhe)
         VALUES ($1,$2,1,$3,'T114 item',10,$4,0,$5::jsonb) RETURNING id`,
        [T, oc, produto, vu, JSON.stringify({ "1": { M: { pedida: 10 } } })],
      )
    ).id;
    return { oc, item };
  });
}
function itemPayload(item: string, produto: string | null, vu: number): string {
  return JSON.stringify([
    { id: item, produto_acabado_id: produto, nome_produto: "T114 item", qtd_total: 10, valor_unitario: vu, desconto_pct: 0, grade_detalhe: { "1": { M: { pedida: 10 } } } },
  ]);
}

describe.skipIf(!RODA)("fechamento Task 11.4 — guarda de resultado do preco do comprado (C1) + I3", () => {
  // ================= A. C1 do acabado =================
  it("A1 (C1): salvar_produto_acabado mudando valor_unitario com PRECO fechado = 42501 preco_fechado (ASCII); preco NAO muda", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await acabado(c);
      expect(await precos(c, modelo)).toEqual({ venda: 200, atacado: 150 });
      // [11.9] so PRECO fechado: com o CUSTO fechado tambem, mudar valor_unitario cai antes na barra de custo (custo_fechado).
      await fecha(c, modelo, { varejo: true, atacado: true });
      const dados = JSON.stringify({ valor_unitario: "200", markup_varejo: "2", markup_atacado: "1.5", qtd_total: "0" });
      preco_fechado(await chama(c, `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb)`, [produto, dados], { keep: true }));
      expect(await precos(c, modelo)).toEqual({ venda: 200, atacado: 150 });
    });
  });

  it("A1b (C1): mudar o MARKUP com preco fechado = preco_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await acabado(c);
      await fecha(c, modelo, TUDO);
      const dados = JSON.stringify({ valor_unitario: "100", markup_varejo: "3", markup_atacado: "1.5", qtd_total: "0" });
      preco_fechado(await chama(c, `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb)`, [produto, dados]));
    });
  });

  it("A2: SEM fechamento o mesmo save passa e o preco MUDA (200 -> 400 / 150 -> 300)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await acabado(c);
      const dados = JSON.stringify({ valor_unitario: "200", markup_varejo: "2", markup_atacado: "1.5", qtd_total: "0" });
      sucesso(await chama(c, `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb)`, [produto, dados], { keep: true }));
      expect(await precos(c, modelo)).toEqual({ venda: 400, atacado: 300 });
    });
  });

  it("A3: com preco FECHADO, save que nao muda o RESULTADO (mesmo valor/markups, so nome) PASSA", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await acabado(c);
      await fecha(c, modelo, TUDO);
      const dados = JSON.stringify({ nome: "T114 renomeado", valor_unitario: "100", markup_varejo: "2", markup_atacado: "1.5", qtd_total: "0" });
      sucesso(await chama(c, `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb)`, [produto, dados], { keep: true }));
      expect(await precos(c, modelo)).toEqual({ venda: 200, atacado: 150 });
    });
  });

  it("A4: canal SO VAREJO fechado — mexer so o ATACADO passa (atacado move, varejo fica); mexer o varejo barra", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await acabado(c);
      await fecha(c, modelo, { varejo: true });
      const soAtacado = JSON.stringify({ valor_unitario: "100", markup_varejo: "2", markup_atacado: "2", qtd_total: "0" });
      sucesso(await chama(c, `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb)`, [produto, soAtacado], { keep: true }));
      expect(await precos(c, modelo)).toEqual({ venda: 200, atacado: 200 });
      const varejo = JSON.stringify({ valor_unitario: "100", markup_varejo: "3", markup_atacado: "2", qtd_total: "0" });
      preco_fechado(await chama(c, `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb)`, [produto, varejo]));
    });
  });

  it("A5: canal SO ATACADO fechado — mexer so o VAREJO passa; mexer o atacado barra", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await acabado(c);
      await fecha(c, modelo, { atacado: true });
      const soVarejo = JSON.stringify({ valor_unitario: "100", markup_varejo: "3", markup_atacado: "1.5", qtd_total: "0" });
      sucesso(await chama(c, `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb)`, [produto, soVarejo], { keep: true }));
      expect(await precos(c, modelo)).toEqual({ venda: 300, atacado: 150 });
      const atacado = JSON.stringify({ valor_unitario: "100", markup_varejo: "3", markup_atacado: "2", qtd_total: "0" });
      preco_fechado(await chama(c, `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb)`, [produto, atacado]));
    });
  });

  // ================= B. OC do acabado: barram so se o RESULTADO difere =================
  it("B1: salvar_oc_p_acabado_itens mudando o valor_unitario do item com preco fechado = preco_fechado; valor IGUAL passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo, empresa: emp } = await acabado(c);
      const { oc, item } = await ocAcabado(c, emp, produto, 100);
      await fecha(c, modelo, TUDO);
      preco_fechado(await chama(c, `SELECT public.salvar_oc_p_acabado_itens($1::uuid, '{}'::jsonb, $2::jsonb, NULL)`, [oc, itemPayload(item, produto, 150)]));
      sucesso(await chama(c, `SELECT public.salvar_oc_p_acabado_itens($1::uuid, '{}'::jsonb, $2::jsonb, NULL)`, [oc, itemPayload(item, produto, 100)], { keep: true }));
      expect(await precos(c, modelo)).toEqual({ venda: 200, atacado: 150 });
    });
  });

  it("B2: vincular_oc_p_acabado de item avulso com valor DIFERENTE do produto (herda 150) com preco fechado = preco_fechado; valor IGUAL passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo, empresa: emp } = await acabado(c);
      await fecha(c, modelo, TUDO);
      const dif = await ocAcabado(c, emp, null, 150);
      preco_fechado(await chama(c, `SELECT public.vincular_oc_p_acabado($1::uuid, $2::uuid)`, [dif.oc, produto]));
      const igual = await ocAcabado(c, emp, null, 100);
      sucesso(await chama(c, `SELECT public.vincular_oc_p_acabado($1::uuid, $2::uuid)`, [igual.oc, produto], { keep: true }));
      expect(await precos(c, modelo)).toEqual({ venda: 200, atacado: 150 });
    });
  });

  it("B3: fazer_pedido_p_acabado com preco fechado e estado consistente (resultado igual) PASSA; com preco DEFASADO (resultado difere) = preco_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo, empresa: emp } = await acabado(c, { comPedido: true });
      await fecha(c, modelo, TUDO);
      const pedido = JSON.stringify([{ produto_ids: [produto], empresa_id: emp }]);
      sucesso(await chama(c, `SELECT public.fazer_pedido_p_acabado($1::jsonb)`, [pedido]));
      // defasa: o produto passa a valer 200 sem recompute (como postgres); o preco do card (200/150) fica velho.
      await semJwt(c, () => c.query(`UPDATE public.produtos_acabados SET valor_unitario=200 WHERE id=$1`, [produto]));
      preco_fechado(await chama(c, `SELECT public.fazer_pedido_p_acabado($1::jsonb)`, [pedido]));
    });
  });

  // ================= C. RECEBER OC: passa e o preco se MOVE =================
  it("C1: receber_item_oc_importado com preco+custo fechados PASSA e o preco SE MOVE (20/15 -> 40/30); o recompute de USUARIO equivalente barra", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importado(c);
      expect(await precos(c, modelo)).toEqual({ venda: 20, atacado: 15 });
      const { oc, item } = await semJwt(c, async () => {
        const oc = (await um<{ id: string }>(c, `INSERT INTO public.ocs_importado (tenant_id, numero) VALUES ($1,'T114-IMP-' || substr(md5(random()::text),1,6)) RETURNING id`, [T])).id;
        const item = (
          await um<{ id: string }>(
            c,
            `INSERT INTO public.ocs_importado_itens (tenant_id, oc_id, ordem, produto_importado_id, nome_produto, qtd_total, valor_unitario_m1, desconto_pct, grade_detalhe)
             VALUES ($1,$2,1,$3,'T114 item imp',100,20,0,$4::jsonb) RETURNING id`,
            [T, oc, produto, JSON.stringify({ "1": { M: { pedida: 100 } } })],
          )
        ).id;
        // o custo de compra do produto passa a 20 sem recompute (como postgres): o preco do card (20/15) fica DEFASADO.
        await c.query(`UPDATE public.produtos_importados SET valor_unitario_m1=20 WHERE id=$1`, [produto]);
        return { oc, item };
      });
      expect(await precos(c, modelo)).toEqual({ venda: 20, atacado: 15 });
      await fecha(c, modelo, TUDO);
      // controle: o recompute de USUARIO (wrapper = core false) barra esse mesmo movimento
      preco_fechado(await chama(c, `SELECT public._imp_recomputar_precos_modelo($1::uuid)`, [produto], { role: false }));
      // receber o item: o fato fisico MOVE o preco fechado
      const itens = JSON.stringify([{ id: item, produto_importado_id: produto, nome_produto: "T114 item imp", qtd_total: 100, valor_unitario_m1: 20, desconto_pct: 0, grade_detalhe: { "1": { M: { pedida: 100 } } } }]);
      sucesso(
        await chama(c, `SELECT public.receber_item_oc_importado($1::uuid, $2::uuid, '{}'::jsonb, $3::jsonb, $4::jsonb, NULL)`, [oc, item, itens, ETAPA_IMP], { keep: true }),
      );
      expect(await precos(c, modelo)).toEqual({ venda: 40, atacado: 30 });
    });
  });

  it("C2: nucleo _core(id,true) MOVE o preco fechado; _core(id,false) e o wrapper de 1 arg BARRAM (acabado e importado)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const pa = await acabado(c);
      const imp = await importado(c);
      await semJwt(c, async () => {
        await c.query(`UPDATE public.produtos_acabados SET valor_unitario=200 WHERE id=$1`, [pa.produto]);
        await c.query(`UPDATE public.produtos_importados SET valor_unitario_m1=20 WHERE id=$1`, [imp.produto]);
      });
      await fecha(c, pa.modelo, TUDO);
      await fecha(c, imp.modelo, TUDO);
      const sem = { role: false };
      preco_fechado(await chama(c, `SELECT public._pa_recomputar_precos_modelo_core($1::uuid, false)`, [pa.produto], sem));
      preco_fechado(await chama(c, `SELECT public._pa_recomputar_precos_modelo_core($1::uuid, NULL)`, [pa.produto], sem)); // NULL = fechado (coalesce)
      preco_fechado(await chama(c, `SELECT public._pa_recomputar_precos_modelo($1::uuid)`, [pa.produto], sem));
      preco_fechado(await chama(c, `SELECT public._imp_recomputar_precos_modelo_core($1::uuid, false)`, [imp.produto], sem));
      preco_fechado(await chama(c, `SELECT public._imp_recomputar_precos_modelo($1::uuid)`, [imp.produto], sem));
      sucesso(await chama(c, `SELECT public._pa_recomputar_precos_modelo_core($1::uuid, true)`, [pa.produto], { ...sem, keep: true }));
      sucesso(await chama(c, `SELECT public._imp_recomputar_precos_modelo_core($1::uuid, true)`, [imp.produto], { ...sem, keep: true }));
      expect(await precos(c, pa.modelo)).toEqual({ venda: 400, atacado: 300 });
      expect(await precos(c, imp.modelo)).toEqual({ venda: 40, atacado: 30 });
    });
  });

  it("C3: receber_item_oc_p_acabado com preco+custo fechados PASSA (nao e barrado) e o preco consistente nao muda", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo, empresa: emp } = await acabado(c, { comPedido: true });
      const { oc, item } = await ocAcabado(c, emp, produto, 100);
      await fecha(c, modelo, TUDO);
      sucesso(
        await chama(c, `SELECT public.receber_item_oc_p_acabado($1::uuid, $2::uuid, '{}'::jsonb, $3::jsonb, NULL)`, [oc, item, itemPayload(item, produto, 100)], { keep: true }),
      );
      expect(await precos(c, modelo)).toEqual({ venda: 200, atacado: 150 });
      const st = await semJwt(c, () => um<{ s: string }>(c, `SELECT status s FROM public.ocs_p_acabado_itens WHERE id=$1`, [item]));
      expect(st.s).toBe("recebido");
    });
  });

  it("C4: fonte — os 3 caminhos de receber passam _permitir_fechado=true; _receber_oc_importado_core nao recomputa preco; ninguem mais chama o core com true", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const src = async (f: string) => (await um<{ s: string }>(c, `SELECT prosrc s FROM pg_proc WHERE oid=$1::regprocedure`, [f])).s;
      expect(await src(REC_OC_PA)).toMatch(/_pa_recomputar_precos_modelo_core\(v_produto\.id, true\)/i);
      expect(await src(REC_IT_PA)).toMatch(/_pa_recomputar_precos_modelo_core\(v_produto\.id, true\)/i);
      expect(await src(REC_IT_IMP)).toMatch(/_imp_recomputar_precos_modelo_core\(v_produto\.id, true\)/i);
      expect(await src("public._receber_oc_importado_core(uuid,jsonb,jsonb)")).not.toMatch(/recomputar_precos/i);
      // so os 3 receber citam o core com `true`; TODO outro chamador usa o wrapper (fail-closed)
      const r = await c.query<{ proname: string }>(
        `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname='public' AND p.prosrc ~* '_(pa|imp)_recomputar_precos_modelo_core\\(v_produto\\.id,\\s*true\\)' ORDER BY 1`,
      );
      expect(r.rows.map((x) => x.proname)).toEqual(["_receber_item_oc_importado_core", "_receber_item_oc_p_acabado_core", "_receber_oc_p_acabado_core"]);
    });
  });

  // ================= D. I3 do importado =================
  it("D1 (I3): com custo + preco (2 canais) fechados, editar SO nome/foto PASSA e grava", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importado(c);
      await fecha(c, modelo, TUDO);
      const dados = dadosImp({ nome: "T114 importado renomeado", foto_url: "https://x/y.png" });
      sucesso(await chama(c, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, $3::jsonb)`, [produto, dados, ETAPA_IMP], { keep: true }));
      const p = await semJwt(c, () => um<{ nome: string; foto: string }>(c, `SELECT nome, foto_url foto FROM public.produtos_importados WHERE id=$1`, [produto]));
      expect(p.nome).toBe("T114 importado renomeado");
      expect(p.foto).toBe("https://x/y.png");
      expect(await precos(c, modelo)).toEqual({ venda: 20, atacado: 15 });
    });
  });

  it("D2 (I3): com custo fechado, mudar valor_unitario_m1 = 42501 custo_fechado (precedencia sobre preco_fechado), ASCII", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importado(c);
      await fecha(c, modelo, TUDO);
      const e = erro(await chama(c, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, $3::jsonb)`, [produto, dadosImp({ valor_unitario_m1: "20" }), ETAPA_IMP]));
      expect([e.code, e.msg]).toEqual(["42501", "custo_fechado"]);
      expect(e.msg).toMatch(/^[\x20-\x7e]*$/);
    });
  });

  it("D3 (I3): com custo + preco fechados, mudar o MARKUP (custo igual) = preco_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importado(c);
      await fecha(c, modelo, TUDO);
      preco_fechado(await chama(c, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, $3::jsonb)`, [produto, dadosImp({ markup_varejo: "3" }), ETAPA_IMP]));
    });
  });

  it("D4 (I3): so o CUSTO fechado — nome passa; markup passa (preco aberto) e move; custo -> custo_fechado; etapas apagadas -> custo_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importado(c);
      await fecha(c, modelo, { custo: true });
      sucesso(await chama(c, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, $3::jsonb)`, [produto, dadosImp({ nome: "So nome" }), ETAPA_IMP]));
      const cust = erro(await chama(c, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, $3::jsonb)`, [produto, dadosImp({ valor_unitario_m1: "20" }), ETAPA_IMP]));
      expect(cust.msg).toBe("custo_fechado");
      const etapas = erro(await chama(c, `SELECT public.salvar_produto_importado($1::uuid, '{}'::jsonb, '[]'::jsonb, NULL::jsonb)`, [produto]));
      expect(etapas.msg).toBe("custo_fechado");
      sucesso(await chama(c, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, $3::jsonb)`, [produto, dadosImp({ markup_varejo: "3" }), ETAPA_IMP], { keep: true }));
      expect((await precos(c, modelo)).venda).toBe(30);
    });
  });

  it("D5 (I3): so o PRECO (varejo) fechado, custo aberto — mudar custo = preco_fechado; nome passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importado(c);
      await fecha(c, modelo, { varejo: true });
      preco_fechado(await chama(c, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, $3::jsonb)`, [produto, dadosImp({ valor_unitario_m1: "20" }), ETAPA_IMP]));
      sucesso(await chama(c, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, $3::jsonb)`, [produto, dadosImp({ nome: "So nome" }), ETAPA_IMP]));
    });
  });

  // ================= E. Meta-teste, formato, ida/_down =================
  it("E1 (meta): so {_pa_core, _imp_core} ligam app.preco_comprado_sistema E fazem UPDATE de modelos.preco_venda/atacado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const r = await c.query<{ proname: string }>(
        `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname='public'
            AND p.prosrc ~* 'set_config\\(\\s*''app\\.preco_comprado_sistema'''
            AND p.prosrc ~* 'update\\s+public\\.modelos\\s+set[^;]*preco_(venda|atacado)'
          ORDER BY 1`,
      );
      expect(r.rows.map((x) => x.proname)).toEqual(["_imp_recomputar_precos_modelo_core", "_pa_recomputar_precos_modelo_core"]);
      // e ninguem mais liga a GUC (set_config), com ou sem UPDATE
      const g = await c.query<{ proname: string }>(
        `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname='public' AND p.prosrc ~* 'set_config\\(\\s*''app\\.preco_comprado_sistema''' ORDER BY 1`,
      );
      expect(g.rows.map((x) => x.proname)).toEqual(["_imp_recomputar_precos_modelo_core", "_pa_recomputar_precos_modelo_core"]);
    });
  });

  it("E2 (formato): 2 _core DEFINER sem EXECUTE p/ PUBLIC/anon/authenticated; wrappers DEFINER delegam com false; md5 pos-150000 pinados", async () => {
    await withTx(async (c) => {
      await aplica(c);
      for (const f of [PA_CORE, IMP_CORE]) {
        const r = await um<{ def: boolean; auth: boolean; anon: boolean; pub: boolean }>(
          c,
          `SELECT p.prosecdef def, has_function_privilege('authenticated', p.oid, 'EXECUTE') auth, has_function_privilege('anon', p.oid, 'EXECUTE') anon,
                  EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') pub
             FROM pg_proc p WHERE p.oid=$1::regprocedure`,
          [f],
        );
        expect(r).toEqual({ def: true, auth: false, anon: false, pub: false });
        expect(await md5De(c, f)).toBe(CORES_DEPOIS[f]);
      }
      for (const [w, core] of [
        [PA_W, "_pa_recomputar_precos_modelo_core"],
        [IMP_W, "_imp_recomputar_precos_modelo_core"],
      ]) {
        const s = await um<{ src: string; def: boolean }>(c, `SELECT prosrc src, prosecdef def FROM pg_proc WHERE oid=$1::regprocedure`, [w]);
        expect(s.def).toBe(true);
        expect(s.src).toContain(`${core}(_produto_id, false)`);
      }
      for (const [f, m] of Object.entries(DEPOIS)) expect([...md5LossgSucessor(f, m), ...(f === SALVA_IMP ? [SALVA_IMP_DIST] : [])], f).toContain(await md5De(c, f)); // o pino da 150000 aceita o texto da 430000 (LOSS GERAL) quando viva
    });
  });

  it("E3 (I3, forma): o importado tem UM _custo_fechado_barra(v_mdl,true), condicional a v_muda_custo, ANTES do _preco_comprado_fechado_barra; guard de entrada intacto", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const s = (await um<{ s: string }>(c, `SELECT prosrc s FROM pg_proc WHERE oid=$1::regprocedure`, [SALVA_IMP])).s;
      expect(s.match(/_custo_fechado_barra\(v_mdl, true\)/g)?.length).toBe(1);
      const iCusto = s.search(/if v_muda_custo then\s+perform public\._custo_fechado_barra\(v_mdl, true\);/);
      const iPreco = s.search(/perform public\._preco_comprado_fechado_barra\(\s*v_mdl,/);
      const iCalc = s.search(/v_muda_custo := \(v_vu_novo/);
      expect(iCalc).toBeGreaterThan(0);
      expect(iCusto).toBeGreaterThan(iCalc);
      expect(iPreco).toBeGreaterThan(iCusto);
    });
  });

  it("E4: ANTES da 150000 o C1 passa (prova do furo: preco 200 -> 400 com preco FECHADO); DEPOIS barra; ida reaplica e _down restaura md5 de antes e dropa as 2 _core", async () => {
    await withTx(async (c) => {
      await estadoAntes(c); // aplica (se preciso) e roda o _down: volta ao estado de antes da 150000
      for (const [f, m] of Object.entries(ANTES)) expect(await md5De(c, f), `antes ${f}`).toBe(m);
      for (const f of [PA_CORE, IMP_CORE]) expect((await um<{ r: string | null }>(c, `SELECT to_regprocedure($1)::text r`, [f])).r).toBeNull();
      // RED: o furo C1 — preco fechado e o save de usuario MOVE o preco
      const { produto, modelo } = await acabado(c);
      await fecha(c, modelo, { varejo: true, atacado: true }); // [11.9] so PRECO fechado (com custo fechado a 170500 barra por custo)
      const dados = JSON.stringify({ valor_unitario: "200", markup_varejo: "2", markup_atacado: "1.5", qtd_total: "0" });
      sucesso(await chama(c, `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb)`, [produto, dados], { keep: true }));
      expect(await precos(c, modelo)).toEqual({ venda: 400, atacado: 300 });
      // reaplica a ida: md5 pos-150000 reproduzido e o mesmo save agora barra
      await aplicarArquivo(c, MIG);
      for (const [f, m] of Object.entries(DEPOIS)) expect(await md5De(c, f), `depois ${f}`).toBe(m);
      for (const [f, m] of Object.entries(CORES_DEPOIS)) expect(await md5De(c, f), `core ${f}`).toBe(m);
      const dados2 = JSON.stringify({ valor_unitario: "300", markup_varejo: "2", markup_atacado: "1.5", qtd_total: "0" });
      preco_fechado(await chama(c, `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb)`, [produto, dados2]));
    });
  });

  it("E5: a ida recusa reaplicar (guard de md5) e o _down recusa se o vivo divergir", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await voltaLossgSePreciso(c); // a recusa do `_down` tem de ser por ESTE comentário alterado, não pelo texto da 430000 por cima
      await c.query("SAVEPOINT e5");
      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/md5 do vivo divergente/);
      await c.query("ROLLBACK TO SAVEPOINT e5");
      // diverge um dos 6 (comentario) e o _down recusa
      await c.query("SAVEPOINT e5b");
      const def = (await um<{ d: string }>(c, `SELECT pg_get_functiondef($1::regprocedure) d`, [IMP_W])).d;
      await c.query(def.replace("[fechamento 11.4]", "[fechamento 11.4 alterado]"));
      await expect(aplicarArquivo(c, DOWN)).rejects.toThrow(/md5 do vivo divergente/);
      await c.query("ROLLBACK TO SAVEPOINT e5b");
    });
  });
});
