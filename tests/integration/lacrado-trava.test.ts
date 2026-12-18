// Lacrado (Task 2, BANCO) — migration 20261231480000_lacrado_trava_grade (+ _down FREIO, _down_drop): a grade PLANEJADA do card lacrado fica travada no banco por
// UM gatilho (`trg_aab_lacrado_grade` BEFORE INSERT OR DELETE OR UPDATE em `modelo_grades`, função DEFINER `fn_lacrado_grade`, criterio `auth.uid()`) e uma auxiliar
// DEFINER (`_lacrado_card`, FOR KEY SHARE). Plano: docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md (Task 2 + D1/D3/D6/D15/Review Focus 1, 2, 4, 5, 8).
//
// DECISAO (coordenador, 18/dez, opcao B): `authenticated`/`anon` NAO tem INSERT/UPDATE/DELETE em `modelo_grades` nem em `cad_grades` (S3c, 20261101170000): a escrita
// DIRETA da API e recusada pelo Postgres (42501 `permission denied for table`) ANTES de qualquer gatilho; so as RPCs DEFINER gravam essas tabelas. Por isso NAO ha gatilho
// em `cad_grades`, o gatilho nao tem ramo `current_user` e as auxiliares nao tem EXECUTE para `authenticated`. O teste prova isso (casos "porta direta" e anti-drift): se
// alguem reabrir a escrita direta (GRANT) ou criar RPC INVOKER que grave nessas tabelas, ele FALHA e manda rever a trava.
//
// A migration (e a 469000 + 470000 de que depende) e aplicada DENTRO da txn do teste (mig-txn: sem BEGIN/COMMIT, nunca \i), SÓ na cópia local; as chamadas rodam como o
// PAPEL `authenticated` com JWT de USUARIO COMUM (SET LOCAL ROLE, como os testes seg-*/fechamento-*) — nunca super admin, que fura permissão (salvo o caso "super passa
// pelo gatilho?": o gatilho olha auth.uid(), super admin TAMBEM e travado). Cada caso roda com o card ABERTO (controle: tem de passar) e LACRADO. Tudo revertido.
import { describe, it, expect } from "vitest";
import type { Client as PgClient } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicaLacrado, lacradoViva, CHAVE_FECHAR_LACRADO } from "./lacrado-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const NOME_LACRA = "Lacrador Trava";
const GRADE6 = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));

const U = {
  ed: "0c0c0c0c-0000-4000-8000-0000000e0001", // COMUM: edita o Planejamento/Desenvolvimento/PA/PI/Plan. Tecido/PCP/CQ; NAO tem a chave do lacrado
  lacra: "0c0c0c0c-0000-4000-8000-0000000e0002", // COMUM: so a pagina Planejamento + a chave `fechar_lacrado` (fecha/reabre; NAO edita o resto)
  superAdm: "0c0c0c0c-0000-4000-8000-0000000e0003", // super admin (o gatilho olha auth.uid(): super admin TAMBEM e travado)
  outraLoja: "0c0c0c0c-0000-4000-8000-0000000e0004", // usuario COMUM de OUTRA loja
};
// paginas do editor `ed` (todas editaveis): cada RPC exige as suas (ver `_seg_exige_pagina` / `user_can_edit`)
const PAGINAS_ED = [
  "criacao_planejamento", "criacao_desenvolvimento", "criacao_plan_tecido", "criacao_produto_acabado", "criacao_produto_importado",
  "entrada_oc_p_acabado", "entrada_oc_p_importado", "producao_cq", "producao_terceirizados", "producao_direcionamento", "exportar_dados", "importar",
];

async function semeia(c: PgClient, outraLoja: string): Promise<void> {
  await semJwt(c, async () => {
    for (const [k, id] of Object.entries(U)) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome`,
        [id, k === "outraLoja" ? outraLoja : T, `${id}@teste`, k === "lacra" ? NOME_LACRA : `LT ${k}`],
      );
    }
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'super_admin'::app_role) ON CONFLICT DO NOTHING`, [U.superAdm]);
    const perm = async (u: string, tenant: string, pagina: string, ver: boolean, edt: boolean) =>
      c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver = excluded.pode_ver, pode_editar = excluded.pode_editar`,
        [u, tenant, pagina, ver, edt],
      );
    for (const p of PAGINAS_ED) await perm(U.ed, T, p, true, true);
    await perm(U.lacra, T, "criacao_planejamento", true, true);
    await perm(U.lacra, T, CHAVE_FECHAR_LACRADO, true, true);
    await perm(U.superAdm, T, "criacao_planejamento", true, true);
    await perm(U.outraLoja, outraLoja, "criacao_planejamento", true, true);
    // a loja do teste: grade de tamanhos fixa e os modulos da frente ligados (a conta unica da grade le tenant_config.tamanhos_grade)
    await c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(GRADE6)]);
    for (const mod of ["criacao", "entrada_saida", "producao", "otb", "produto_acabado", "produto_importado"]) {
      await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, mod]);
    }
  });
}

/** Aplica a 469000 + 470000 + 480000 NESTA txn (no-op se vivas — gancho LACRADO_TXN=1) e semeia os usuarios. Devolve o id de OUTRA loja. */
async function aplica(c: PgClient, ate: "470000" | "480000" = "480000"): Promise<string> {
  await aplicaLacrado(c, ate);
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL statement_timeout = '180s'");
  const outra = (
    await um<{ id: string }>(
      c,
      `SELECT t.id FROM public.tenants t JOIN public.tenant_config tc ON tc.tenant_id = t.id
        WHERE t.id <> $1 AND coalesce((tc.modules->>'criacao')::boolean, true) ORDER BY t.id LIMIT 1`,
      [T],
    )
  ).id;
  await semeia(c, outra);
  return outra;
}

type Res = { ok: true; rows: any[] } | { ok: false; code: string; msg: string; detail: string; hint: string };
/** Chama como o PAPEL authenticated com o JWT do usuario (PostgREST real). Volta ao savepoint se der erro (ou se `manter` = false). */
async function chama(c: PgClient, user: string | null, sql: string, params: unknown[] = [], manter = true): Promise<Res> {
  await c.query("SAVEPOINT lt_chama");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    if (!manter) await c.query("ROLLBACK TO SAVEPOINT lt_chama");
    await c.query("RELEASE SAVEPOINT lt_chama");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT lt_chama");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT lt_chama");
    const er = e as { code?: string; message?: string; detail?: string; hint?: string };
    return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? ""), detail: String(er.detail ?? ""), hint: String(er.hint ?? "") };
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
  }
}
function erro(r: Res): Extract<Res, { ok: false }> {
  if (r.ok) throw new Error("esperava erro, mas passou");
  return r;
}
function sucesso(r: Res): any {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg} | ${r.detail} | ${r.hint}`);
  return r.rows[0]?.r;
}
/** O erro de TRAVA: 42501 `lacrado_grade_travada` e o DETAIL com o nome de quem lacrou. */
function travada(r: Res, nome: string = NOME_LACRA): void {
  const e = erro(r);
  expect({ code: e.code, msg: e.msg, detail: e.detail }).toEqual({ code: "42501", msg: "lacrado_grade_travada", detail: nome });
}

const revDe = async (c: PgClient, m: string) => semJwt(c, async () => (await um<{ rev: number }>(c, `SELECT rev FROM public.modelos WHERE id = $1`, [m])).rev);
const lacradoDe = async (c: PgClient, m: string) => semJwt(c, async () => (await um<{ lacrado: boolean }>(c, `SELECT lacrado FROM public.modelos WHERE id = $1`, [m])).lacrado);
async function lacra(c: PgClient, m: string): Promise<void> {
  const rev = await revDe(c, m);
  sucesso(await chama(c, U.lacra, `SELECT public.fechar_lacrado($1::uuid, $2::integer) AS r`, [m, rev]));
  expect(await lacradoDe(c, m)).toBe(true);
}
async function reabre(c: PgClient, m: string): Promise<void> {
  sucesso(await chama(c, U.lacra, `SELECT public.reabrir_lacrado($1::uuid) AS r`, [m]));
  expect(await lacradoDe(c, m)).toBe(false);
}
/** A grade PLANEJADA do card: {variante_numero: {t, g (tamanhos > 0)}} (como postgres, sem JWT). A Programada (meta) fica de fora: nao e a planejada. */
async function gradeCard(c: PgClient, m: string): Promise<Record<number, { t: number | null; g: Record<string, number> }>> {
  return semJwt(c, async () => {
    const r = await c.query(`SELECT variante_numero AS v, grade_total AS t, grades AS g FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY 1`, [m]);
    return Object.fromEntries(r.rows.map((x) => [x.v, { t: x.t, g: Object.fromEntries(Object.entries(x.g as Record<string, number>).filter(([, n]) => n > 0)) }]));
  });
}
/** ctid de cada linha de modelo_grades: prova "nada foi escrito" (UPDATE/INSERT/DELETE mudam o ctid). */
const ctids = async (c: PgClient, m: string): Promise<string[]> =>
  semJwt(c, async () => (await c.query(`SELECT variante_numero || ':' || ctid::text AS x FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero`, [m])).rows.map((r) => r.x));

// ───────────────────────────────────────────── palco do card INTERNO ─────────────────────────────────────────────
type Fx = { art: string; avi: string; cor: Record<string, string>; vt: Record<string, string> };
async function fixture(c: PgClient, cores: string[]): Promise<Fx> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const sfx = Math.random().toString(36).slice(2, 8);
    const art = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `ITEST LT t1 ${sfx}`]);
    const avi = await id(`INSERT INTO public.aviamentos (tenant_id, codigo_nome, preco) VALUES ($1, $2, 2) RETURNING id`, [T, `ITEST LT avi ${sfx}`]);
    const cor: Record<string, string> = {};
    const vt: Record<string, string> = {};
    for (const n of cores) {
      cor[n] = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST LT cor ${n} ${sfx}`]);
      vt[n] = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, `v${n}`, cor[n]]);
    }
    return { art, avi, cor, vt };
  });
}
type GradeIn = { variante_numero: number; grades: Record<string, number>; grade_total: number };
/** O payload `_bom` do Salvar (Tecido 1 com as variantes dadas + 1 aviamento + a grade). */
const bomDe = (fx: Fx, cores: string[], grades: GradeIn[], consumoAvi = 1) => ({
  tecidos: [{ artigo_id: fx.art, numero: 1, tipo: "tecido", consumo: 1.2, loss_percent: 5, custo_previsto: 12, variantes: cores.map((n) => fx.vt[n]) }],
  aviamentos: [{ aviamento_id: fx.avi, numero: 1, consumo: consumoAvi, loss_percent: 0, custo_previsto: 2 }],
  grades,
});
/** O payload `_cad` (Explosao): o mesmo Tecido 1 e as MESMAS grades (o Salvar do Planejamento manda os dois). */
const cadDe = (fx: Fx, cores: string[], grades: GradeIn[]) => ({
  tecidos: [
    {
      artigo_id: fx.art, numero: 1, tipo: "tecido", consumo_cad: 1.4, loss_percent_cad: 6, custo_cad: 14, tamanho_folha: 1.8,
      variantes: cores.map((n, i) => ({ variante_tecido_id: fx.vt[n], ordem: i + 1, multiplicador: 1, quantidade_folhas: 1, metragem_planejada: 1, metragem_enviada: 0 })),
    },
  ],
  grades, aviamentos: [], etiquetas: [], proporcoes: { "38|P": 1, "40|M": 1 }, observacoes_molde: null, data_previsao_corte: null,
});
const SQL_SALVAR_CARD = `select public.salvar_card_planejamento($1::uuid, null::jsonb, null::int, $2::jsonb, null::jsonb, $3::jsonb, null::jsonb, null::jsonb, null::jsonb, null::jsonb) as r`;
const salvaCard = (c: PgClient, user: string | null, m: string, bom: unknown, cad: unknown = null) => chama(c, user, SQL_SALVAR_CARD, [m, J(bom), J(cad)]);

/** Card interno com o Tecido 1 [a, b, c], aviamento (consumo 1) e a grade: cor 1 SEM grade, cor 2 = 4 pç, cor 3 = 6 pç; CAD gravado junto. Lacrado se `lacrar`. */
type Palco = { m: string; fx: Fx; cores: string[]; g0: GradeIn[] };
async function palcoInterno(c: PgClient, o: { lacrar: boolean; fx?: Fx; grades?: GradeIn[]; semCad?: boolean }): Promise<Palco> {
  const fx = o.fx ?? (await fixture(c, ["a", "b", "c"]));
  const cores = ["a", "b", "c"];
  const m = await semJwt(c, async () => {
    const id = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem, status_planejamento, ordem_criacao_enviada) VALUES ($1, 'LT card', 'interno', 'planejado', true) RETURNING id`, [T])).id;
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
    return id;
  });
  const g0: GradeIn[] = o.grades ?? [
    { variante_numero: 2, grades: { "40|M": 4 }, grade_total: 4 },
    { variante_numero: 3, grades: { "38|P": 6 }, grade_total: 6 },
  ];
  sucesso(await salvaCard(c, U.ed, m, bomDe(fx, cores, g0), o.semCad ? null : cadDe(fx, cores, g0)));
  if (o.lacrar) await lacra(c, m);
  return { m, fx, cores, g0 };
}
const consumoAvi = async (c: PgClient, m: string): Promise<number> =>
  semJwt(c, async () => Number((await um<{ c: string }>(c, `SELECT consumo AS c FROM public.modelo_aviamentos WHERE modelo_id = $1`, [m])).c));
const cadGradesDe = async (c: PgClient, m: string) =>
  semJwt(c, async () => (await c.query(`SELECT g.variante_numero AS v, g.grade_total_planejada AS t, g.grades_planejadas AS g FROM public.cad_grades g JOIN public.cad ON cad.id = g.cad_id WHERE cad.modelo_id = $1 ORDER BY 1`, [m])).rows);

// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe.skipIf(!RODA)("Lacrado — trava da grade planejada (480000) - banco", () => {
  // ───────────────────────────────────────────── salvar_card_planejamento (Review Focus 1 e 2) ─────────────────────────────────────────────
  it("1) Salvar do Planejamento: MESMA grade passa (consumo grava, cad_grades regravadas iguais); mudar 1 celula / acrescentar peca / trocar tamanho = lacrado_grade_travada e NADA grava (nem o consumo)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await fixture(c, ["a", "b", "c"]);
      const ab = await palcoInterno(c, { lacrar: false, fx });
      const lc = await palcoInterno(c, { lacrar: true, fx });
      const mudancas: [string, (p: Palco) => GradeIn[]][] = [
        ["1 celula (4 -> 5 na cor 2, total junto)", (p) => [{ variante_numero: 2, grades: { "40|M": 5 }, grade_total: 5 }, p.g0[1]]],
        ["acrescentar peca a cor SEM grade (cor 1)", (p) => [{ variante_numero: 1, grades: { "34|PPP": 3 }, grade_total: 3 }, ...p.g0]],
        ["troca de tamanho (6 pç de P para G na cor 3)", (p) => [p.g0[0], { variante_numero: 3, grades: { "42|G": 6 }, grade_total: 6 }]],
      ];
      // CONTROLE (card aberto): a MESMA grade e o consumo novo passam
      const igual = await salvaCard(c, U.ed, ab.m, bomDe(fx, ab.cores, ab.g0, 2.5), cadDe(fx, ab.cores, ab.g0));
      sucesso(igual);
      expect(await consumoAvi(c, ab.m)).toBe(2.5);
      // LACRADO: a MESMA grade passa, o consumo grava e a cad_grades fica igual ao card
      sucesso(await salvaCard(c, U.ed, lc.m, bomDe(fx, lc.cores, lc.g0, 2.5), cadDe(fx, lc.cores, lc.g0)));
      expect(await consumoAvi(c, lc.m)).toBe(2.5);
      expect(await gradeCard(c, lc.m)).toEqual({ 2: { t: 4, g: { "40|M": 4 } }, 3: { t: 6, g: { "38|P": 6 } } });
      expect((await cadGradesDe(c, lc.m)).map((x) => [x.v, x.t])).toEqual([[2, 4], [3, 6]]);
      for (const [rotulo, f] of mudancas) {
        // controle: o MESMO Salvar num card ABERTO passa (se nao passar, o caso nao prova nada)
        const aberto = await palcoInterno(c, { lacrar: false, fx });
        const r0 = await salvaCard(c, U.ed, aberto.m, bomDe(fx, aberto.cores, f(aberto), 9), cadDe(fx, aberto.cores, f(aberto)));
        sucesso(r0);
        expect(await consumoAvi(c, aberto.m), rotulo).toBe(9);
        const lacrado = await palcoInterno(c, { lacrar: true, fx });
        const antes = await ctids(c, lacrado.m);
        const rev0 = await revDe(c, lacrado.m);
        travada(await salvaCard(c, U.ed, lacrado.m, bomDe(fx, lacrado.cores, f(lacrado), 9), cadDe(fx, lacrado.cores, f(lacrado))));
        expect(await ctids(c, lacrado.m), rotulo).toEqual(antes);
        expect(await consumoAvi(c, lacrado.m), `${rotulo}: nem o consumo grava`).toBe(1);
        expect(await revDe(c, lacrado.m)).toBe(rev0);
      }
      // o card aberto e o lacrado de antes seguem como estavam
      expect(await lacradoDe(c, lc.m)).toBe(true);
    });
  });

  it("2) tirar cor: a que TEM grade = recusa; a SEM grade DEPOIS das cores com grade = passa; a SEM grade ANTES de cor com grade (o Salvar renumera sem `de`) = recusa (LIMITE ACEITO, ver o cabecalho do caso) [Review Focus 2]", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await fixture(c, ["a", "b", "c"]);
      const semC: GradeIn[] = [{ variante_numero: 2, grades: { "40|M": 4 }, grade_total: 4 }];
      // controle aberto: tirar a cor 3 (com grade) passa
      const ab = await palcoInterno(c, { lacrar: false, fx });
      sucesso(await salvaCard(c, U.ed, ab.m, bomDe(fx, ["a", "b"], semC), cadDe(fx, ["a", "b"], semC)));
      expect(await gradeCard(c, ab.m)).toEqual({ 2: { t: 4, g: { "40|M": 4 } } });
      // lacrado: tirar a cor 3 (6 pç) = recusa; nada muda
      const lc = await palcoInterno(c, { lacrar: true, fx });
      const antes = await ctids(c, lc.m);
      travada(await salvaCard(c, U.ed, lc.m, bomDe(fx, ["a", "b"], semC), cadDe(fx, ["a", "b"], semC)));
      expect(await ctids(c, lc.m)).toEqual(antes);

      // lacrado: grade nas cores 1 e 2, a 3 SEM grade: tirar a 3 nao renumera ninguem = passa e a grade fica intacta
      const g12: GradeIn[] = [
        { variante_numero: 1, grades: { "34|PPP": 3 }, grade_total: 3 },
        { variante_numero: 2, grades: { "40|M": 4 }, grade_total: 4 },
      ];
      const ult = await palcoInterno(c, { lacrar: true, fx, grades: g12 });
      sucesso(await salvaCard(c, U.ed, ult.m, bomDe(fx, ["a", "b"], g12, 7), cadDe(fx, ["a", "b"], g12)));
      expect(await gradeCard(c, ult.m)).toEqual({ 1: { t: 3, g: { "34|PPP": 3 } }, 2: { t: 4, g: { "40|M": 4 } } });
      expect(await consumoAvi(c, ult.m)).toBe(7);

      // LIMITE ACEITO (fato medido; o plano previa "passa"): tirar a cor 1 (SEM grade) ANTES das cores com grade faz a tela mandar a grade renumerada
      // {1: b, 2: c}; o `_salvar_modelo_bom_core` grava SEM `de` (nao renumera: reescreve a linha 2 com a grade da c e apaga a 3) e o gatilho, por linha, ve
      // mudanca de peca = recusa (a tela ja barra isso: useFichaBom.ts). Com o card ABERTO o mesmo Salvar passa e a grade SEGUE a cor.
      const renum: GradeIn[] = [
        { variante_numero: 1, grades: { "40|M": 4 }, grade_total: 4 },
        { variante_numero: 2, grades: { "38|P": 6 }, grade_total: 6 },
      ];
      const ab2 = await palcoInterno(c, { lacrar: false, fx });
      sucesso(await salvaCard(c, U.ed, ab2.m, bomDe(fx, ["b", "c"], renum), cadDe(fx, ["b", "c"], renum)));
      expect(await gradeCard(c, ab2.m)).toEqual({ 1: { t: 4, g: { "40|M": 4 } }, 2: { t: 6, g: { "38|P": 6 } } });
      const lc2 = await palcoInterno(c, { lacrar: true, fx });
      const antes2 = await ctids(c, lc2.m);
      travada(await salvaCard(c, U.ed, lc2.m, bomDe(fx, ["b", "c"], renum, 3), cadDe(fx, ["b", "c"], renum)));
      expect(await ctids(c, lc2.m)).toEqual(antes2);
      expect(await consumoAvi(c, lc2.m)).toBe(1);
      expect(await lacradoDe(c, lc2.m)).toBe(true);
    });
  });

  // ───────────────────────────────────────────── a Programada nao e a planejada ─────────────────────────────────────────────
  it("3) salvar_grade_programada passa em card lacrado (a meta nao e a planejada) e a planejada fica intacta; reprovar (UPDATE direto + kanban_mover) passa e o lacre FICA", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const p = await palcoInterno(c, { lacrar: true });
      const antes = await gradeCard(c, p.m);
      const prog = sucesso(await chama(c, U.ed, `SELECT public.salvar_grade_programada($1::uuid, $2::jsonb, null) AS r`, [p.m, J([{ variante_numero: 2, grades: { "40|M": 9 } }])]));
      expect(prog.modelo_id).toBe(p.m);
      const pr = await semJwt(c, async () => (await um<{ p: unknown }>(c, `SELECT grades_programada AS p FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = 2`, [p.m])).p);
      expect(pr).toEqual({ "40|M": 9 });
      expect(await gradeCard(c, p.m)).toEqual(antes);
      // reprovar: UPDATE direto de status_planejamento (como o BulkEditDialog) e o movimento de kanban para "reprovado": passam; o lacre e a grade ficam
      const up = await chama(c, U.ed, `UPDATE public.modelos SET status_planejamento = 'reprovado' WHERE id = $1 RETURNING id AS r`, [p.m]);
      sucesso(up);
      expect(await lacradoDe(c, p.m)).toBe(true);
      const mv = await chama(c, U.ed, `SELECT public.kanban_mover($1::uuid, 'reprovado') AS r`, [p.m]);
      if (!mv.ok) throw new Error(`kanban_mover: ${mv.code} ${mv.msg}`);
      expect(await lacradoDe(c, p.m)).toBe(true);
      expect(await gradeCard(c, p.m)).toEqual(antes);
      // a grade segue travada no card reprovado
      travada(await salvaCard(c, U.ed, p.m, bomDe(p.fx, p.cores, [{ variante_numero: 2, grades: { "40|M": 5 }, grade_total: 5 }, p.g0[1]]), null));
    });
  });

  // ───────────────────────────────────────────── sobra confirmada e linha legada ─────────────────────────────────────────────
  it("4) linha com SOBRA confirmada (total 74, tamanhos somam 72): o Salvar com a MESMA grade passa; outro total/celula recusa; linha legada com total NULO documentada (nao existe)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await fixture(c, ["a"]);
      const PROP = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
      const SOBRA: GradeIn & { confirma_sobra: boolean } = { variante_numero: 1, grades: { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24 }, grade_total: 74, confirma_sobra: true };
      const card = async (lacrar: boolean): Promise<string> => {
        const m = await semJwt(c, async () => {
          const id = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem, proporcoes, ordem_criacao_enviada) VALUES ($1, 'LT sobra', 'interno', $2::jsonb, true) RETURNING id`, [T, J(PROP)])).id;
          await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
          return id;
        });
        sucesso(await salvaCard(c, U.ed, m, bomDe(fx, ["a"], [SOBRA as GradeIn]), null));
        if (lacrar) await lacra(c, m);
        return m;
      };
      const ab = await card(false);
      expect((await gradeCard(c, ab))[1]).toEqual({ t: 74, g: SOBRA.grades });
      const lc = await card(true);
      expect((await gradeCard(c, lc))[1]).toEqual({ t: 74, g: SOBRA.grades });
      const antes = await ctids(c, lc);
      // a MESMA grade (com ou sem a confirmacao) passa e nao escreve nada
      sucesso(await salvaCard(c, U.ed, lc, bomDe(fx, ["a"], [SOBRA as GradeIn], 4), null));
      sucesso(await salvaCard(c, U.ed, lc, bomDe(fx, ["a"], [{ variante_numero: 1, grades: SOBRA.grades, grade_total: 74 }], 5), null));
      expect(await ctids(c, lc)).toEqual(antes);
      expect(await consumoAvi(c, lc)).toBe(5);
      // outro total (so a sobra muda: 74 -> 73) ou outra celula = recusa
      travada(await salvaCard(c, U.ed, lc, bomDe(fx, ["a"], [{ ...SOBRA, grade_total: 73 } as GradeIn]), null));
      travada(await salvaCard(c, U.ed, lc, bomDe(fx, ["a"], [{ ...SOBRA, grades: { ...SOBRA.grades, "40|M": 25 }, grade_total: 73, confirma_sobra: false } as GradeIn]), null));
      expect(await ctids(c, lc)).toEqual(antes);
      // LEGADO (documentado): linha com grade_total NULO e PECAS nos tamanhos NAO existe e nem da para criar: o gatilho de fechamento da propria tabela (trg_aac_grade_fecha,
      // NULL conta 0) recusa grade_nao_fecha ate para o INSERT sem JWT (hoje 0 linhas assim na copia). Linha com total NULO e SEM peca ({}), essa pode existir: nao e grade (canon t=0,
      // g={}), entao o gatilho do lacrado a deixa passar em qualquer direcao.
      const leg = await semJwt(c, async () => {
        const id = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada) VALUES ($1, 'LT legado', 'interno', true) RETURNING id`, [T])).id;
        await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
        await c.query("SAVEPOINT lt_leg");
        let msg = "";
        try {
          await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{"38|P":10,"40|M":20}', NULL)`, [id]);
        } catch (e) {
          msg = String((e as Error).message);
          await c.query("ROLLBACK TO SAVEPOINT lt_leg");
        }
        await c.query("RELEASE SAVEPOINT lt_leg");
        expect(msg).toMatch(/^grade_nao_fecha: /);
        await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{}', NULL)`, [id]);
        return id;
      });
      // e card sem NENHUMA peca nem lacra (Task 1: lacrado_sem_grade): a linha legada sem peca nao chega a ficar sob a trava
      const e = erro(await chama(c, U.lacra, `SELECT public.fechar_lacrado($1::uuid, $2::integer) AS r`, [leg, await revDe(c, leg)]));
      expect({ code: e.code, msg: e.msg }).toEqual({ code: "P0001", msg: "lacrado_sem_grade" });
    });
  });

  // ───────────────────────────────────────────── reabrir / fechar de novo / sem JWT / super admin / exclusao ─────────────────────────────────────────────
  it("5) reabrir: a mesma mudanca passa; fechar de novo trava de novo; SEM JWT (psql) passa; super admin TAMBEM e travado (o criterio e auth.uid()); apagar o card lacrado (cascata) passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const p = await palcoInterno(c, { lacrar: true });
      const mudada: GradeIn[] = [{ variante_numero: 2, grades: { "40|M": 5 }, grade_total: 5 }, p.g0[1]];
      travada(await salvaCard(c, U.ed, p.m, bomDe(p.fx, p.cores, mudada), null));
      travada(await salvaCard(c, U.superAdm, p.m, bomDe(p.fx, p.cores, mudada), null)); // super admin NAO fura a trava
      // sem JWT (migration, psql, service_role): passa — o gatilho so olha auth.uid()
      await semJwt(c, async () => c.query(`UPDATE public.modelo_grades SET grades = '{"40|M":5}'::jsonb, grade_total = 5 WHERE modelo_id = $1 AND variante_numero = 2`, [p.m]));
      expect((await gradeCard(c, p.m))[2]).toEqual({ t: 5, g: { "40|M": 5 } });
      await semJwt(c, async () => c.query(`UPDATE public.modelo_grades SET grades = '{"40|M":4}'::jsonb, grade_total = 4 WHERE modelo_id = $1 AND variante_numero = 2`, [p.m]));
      // reabrir: a mudanca passa; fechar de novo: trava de novo
      await reabre(c, p.m);
      sucesso(await salvaCard(c, U.ed, p.m, bomDe(p.fx, p.cores, mudada), null));
      expect((await gradeCard(c, p.m))[2]).toEqual({ t: 5, g: { "40|M": 5 } });
      await lacra(c, p.m);
      travada(await salvaCard(c, U.ed, p.m, bomDe(p.fx, p.cores, p.g0), null)); // voltar a 4 tambem e mudar
      // apagar o card lacrado (cascata para modelo_grades, com JWT de usuario comum): o card ja nao existe quando o gatilho olha = 'ausente' = passa
      const sem = await palcoInterno(c, { lacrar: true, fx: p.fx, semCad: true }); // sem CAD (cad.modelo_id nao cascateia)
      expect(await semJwt(c, async () => (await c.query(`SELECT 1 FROM public.modelo_grades WHERE modelo_id = $1`, [sem.m])).rowCount)).toBe(2);
      sucesso(await chama(c, U.ed, `DELETE FROM public.modelos WHERE id = $1 RETURNING id AS r`, [sem.m]));
      expect(await semJwt(c, async () => (await c.query(`SELECT 1 FROM public.modelo_grades WHERE modelo_id = $1`, [sem.m])).rowCount)).toBe(0);
    });
  });

  // ───────────────────────────────────────────── a porta direta esta FECHADA no Postgres (opcao B) + anti-drift ─────────────────────────────────────────────
  it("6) PORTA DIRETA: como authenticated, INSERT/UPDATE/DELETE em modelo_grades e cad_grades = 42501 `permission denied for table` (card aberto E lacrado) — a recusa e do GRANT, nao do gatilho", async () => {
    await withTx(async (c) => {
      await aplica(c);
      for (const lacrar of [false, true]) {
        const p = await palcoInterno(c, { lacrar });
        const cad = await semJwt(c, async () => (await um<{ id: string }>(c, `SELECT id FROM public.cad WHERE modelo_id = $1`, [p.m])).id);
        const sqls: [string, string, unknown[]][] = [
          ["modelo_grades", `UPDATE public.modelo_grades SET grades = '{"40|M":5}'::jsonb, grade_total = 5 WHERE modelo_id = $1 AND variante_numero = 2`, [p.m]],
          ["modelo_grades", `UPDATE public.modelo_grades SET variante_numero = 9 WHERE modelo_id = $1 AND variante_numero = 2`, [p.m]],
          ["modelo_grades", `UPDATE public.modelo_grades SET grades_programada = '{"40|M":1}'::jsonb WHERE modelo_id = $1 AND variante_numero = 2`, [p.m]],
          ["modelo_grades", `INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 8, '{"40|M":1}', 1)`, [p.m]],
          ["modelo_grades", `DELETE FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = 2`, [p.m]],
          ["cad_grades", `UPDATE public.cad_grades SET grades_planejadas = '{"40|M":5}'::jsonb, grade_total_planejada = 5 WHERE cad_id = $1`, [cad]],
          ["cad_grades", `UPDATE public.cad_grades SET grades_reais = '{"40|M":5}'::jsonb WHERE cad_id = $1`, [cad]],
          ["cad_grades", `INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grade_total_planejada) VALUES ($1, 8, '{"40|M":1}', 1)`, [cad]],
          ["cad_grades", `DELETE FROM public.cad_grades WHERE cad_id = $1`, [cad]],
        ];
        for (const [tabela, sql, par] of sqls) {
          const e = erro(await chama(c, U.ed, sql, par));
          expect({ tabela, lacrar, code: e.code, msg: e.msg }, sql).toEqual({ tabela, lacrar, code: "42501", msg: `permission denied for table ${tabela}` });
        }
      }
    });
  });

  it("7) ANTI-DRIFT da porta: authenticated/anon SEM INSERT/UPDATE/DELETE (nem por coluna) em modelo_grades e cad_grades, e NENHUMA funcao SECURITY INVOKER de public grava nelas — se isto falhar, REVEJA a trava (480000)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const porta: string[] = [];
      for (const papel of ["authenticated", "anon"]) {
        for (const t of ["public.modelo_grades", "public.cad_grades"]) {
          for (const op of ["INSERT", "UPDATE", "DELETE"]) {
            const r = await um<{ tabela: boolean; coluna: boolean | null }>(
              c,
              `SELECT has_table_privilege($1, $2, $3) AS tabela, ${op === "DELETE" ? "NULL::boolean" : `has_any_column_privilege($1, $2, $3)`} AS coluna`,
              [papel, t, op],
            );
            if (r.tabela || r.coluna) porta.push(`${papel} ${op} ${t} (tabela=${r.tabela}, coluna=${r.coluna})`);
          }
        }
      }
      expect(
        porta,
        "A escrita DIRETA em modelo_grades/cad_grades foi REABERTA para authenticated/anon. A trava do lacrado (480000, opcao B) so cobre as RPCs: REVEJA o plano (D1/D3/D15) e a 480000 (precisa de gatilho INVOKER/current_user e de gatilho em cad_grades) ANTES de aceitar este GRANT.",
      ).toEqual([]);
      const invoker = await c.query(
        `SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS f
           FROM pg_proc p
          WHERE p.pronamespace = 'public'::regnamespace AND NOT p.prosecdef AND p.prokind = 'f'
            AND p.prosrc ~* '(insert\\s+into|update|delete\\s+from)\\s+(public\\.)?(modelo_grades|cad_grades)\\y'
          ORDER BY 1`,
      );
      expect(
        invoker.rows.map((r) => r.f),
        "Ha funcao SECURITY INVOKER que grava modelo_grades/cad_grades: chamada direto pelo cliente ela passaria por cima da trava da 480000 (que olha auth.uid() mas so existe porque a porta direta e fechada). Decida antes: torne-a DEFINER ou reabra o desenho da trava.",
      ).toEqual([]);
    });
  });

  it("8) registro da migration: 2 funcoes DEFINER com search_path=public, sem EXECUTE para anon/authenticated/PUBLIC (a canonica tambem), 1 assinatura por nome, gatilho trg_aab_lacrado_grade (tgtype 31, habilitado) e NENHUM gatilho em cad_grades", async () => {
    await withTx(async (c) => {
      await aplica(c);
      for (const sig of ["public._lacrado_card(uuid)", "public.fn_lacrado_grade()", "public._lacrado_grade_canon(jsonb,integer)"]) {
        const f = await um<{ definer: boolean; cfg: string[] | null; anon: boolean; auth: boolean; publico: boolean }>(
          c,
          `SELECT p.prosecdef AS definer, p.proconfig AS cfg, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE x.grantee = 0) AS publico
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [sig],
        );
        expect({ sig, anon: f.anon, auth: f.auth, publico: f.publico }, sig).toEqual({ sig, anon: false, auth: false, publico: false });
        if (!sig.includes("canon")) expect({ sig, definer: f.definer, cfg: f.cfg }).toEqual({ sig, definer: true, cfg: ["search_path=public"] });
      }
      for (const nome of ["_lacrado_card", "fn_lacrado_grade"]) {
        expect((await um<{ n: string }>(c, `SELECT count(*)::text AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = $1`, [nome])).n).toBe("1");
      }
      const trg = await c.query(
        `SELECT t.tgname, t.tgtype, t.tgenabled, p.proname FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
          WHERE t.tgrelid = 'public.modelo_grades'::regclass AND NOT t.tgisinternal AND t.tgname LIKE 'trg\\_aab\\_lacrado\\_%'`,
      );
      expect(trg.rows).toEqual([{ tgname: "trg_aab_lacrado_grade", tgtype: 31, tgenabled: "O", proname: "fn_lacrado_grade" }]);
      // a ordem alfabetica: depois do trg_aab_custo_fechado e antes do trg_aabz_grade_marcas/trg_aac_grade_fecha (a normalizacao do total nao roda antes da trava)
      const ordem = (await c.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.modelo_grades'::regclass AND NOT tgisinternal AND tgtype & 2 = 2 ORDER BY tgname`)).rows.map((r) => r.tgname as string);
      expect(ordem.indexOf("trg_aab_lacrado_grade")).toBeGreaterThan(ordem.indexOf("trg_aab_custo_fechado"));
      for (const dep of ["trg_aabz_grade_marcas", "trg_aac_grade_fecha"]) if (ordem.includes(dep)) expect(ordem.indexOf("trg_aab_lacrado_grade")).toBeLessThan(ordem.indexOf(dep));
      // cad_grades: SEM gatilho desta frente (decisao B)
      expect((await c.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.cad_grades'::regclass AND NOT tgisinternal AND tgname ILIKE '%lacrado%'`)).rows).toEqual([]);
    });
  });

  it("9) _lacrado_card (auxiliar DEFINER): id nulo/inexistente = ausente; card da loja aberto = aberto; lacrado = lacrado + nome; card de OUTRA loja = outra_loja SEM nome e SEM trava de linha; so o proprio card toma FOR KEY SHARE", async () => {
    await withTx(async (c) => {
      const outra = await aplica(c);
      const p = await palcoInterno(c, { lacrar: false });
      const lc = await palcoInterno(c, { lacrar: true, fx: p.fx });
      const alheio = await semJwt(c, async () => {
        const id = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem, lacrado, lacrado_em, lacrado_por_nome) VALUES ($1, 'LT alheio', 'interno', true, now(), 'Fulano Alheio') RETURNING id`, [outra])).id;
        await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
        return id;
      });
      const xmax = async (id: string) => semJwt(c, async () => (await um<{ x: string }>(c, `SELECT xmax::text AS x FROM public.modelos WHERE id = $1`, [id])).x);
      // como o usuario comum (claims) mas no papel do dono do teste: a auxiliar nao tem EXECUTE para authenticated (so o gatilho DEFINER a chama)
      const aux = async (id: string | null) => {
        await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.ed, role: "authenticated" })]);
        try {
          return (await c.query(`SELECT estado, por_nome FROM public._lacrado_card($1::uuid)`, [id])).rows[0] as { estado: string; por_nome: string | null };
        } finally {
          await c.query("SELECT set_config('request.jwt.claims', '', true)");
        }
      };
      expect(await aux(null)).toEqual({ estado: "ausente", por_nome: null });
      expect(await aux("00000000-0000-4000-8000-00000000dead")).toEqual({ estado: "ausente", por_nome: null });
      const x0 = await xmax(alheio);
      expect(await aux(alheio)).toEqual({ estado: "outra_loja", por_nome: null });
      expect(await xmax(alheio), "card de outra loja: nenhuma trava de linha").toBe(x0);
      expect(await aux(p.m)).toEqual({ estado: "aberto", por_nome: null });
      expect(await aux(lc.m)).toEqual({ estado: "lacrado", por_nome: NOME_LACRA });
      // e o authenticated NAO executa a auxiliar (nem a canonica)
      for (const sql of [`SELECT * FROM public._lacrado_card($1::uuid)`, `SELECT public._lacrado_grade_canon('{}'::jsonb, 0)`]) {
        const e = erro(await chama(c, U.ed, sql, sql.includes("_lacrado_card") ? [p.m] : []));
        expect(e.code).toBe("42501");
      }
    });
  });
});
