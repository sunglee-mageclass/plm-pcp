// Lacrado (Task 2, BANCO) — migration 20261231480000_lacrado_trava_grade (+ _down FREIO, _down_drop): a grade PLANEJADA do card lacrado fica travada no banco por
// UM gatilho (`trg_aab_lacrado_grade` BEFORE INSERT OR DELETE OR UPDATE em `modelo_grades`, função DEFINER `fn_lacrado_grade`, criterio `auth.uid()`), uma auxiliar
// DEFINER (`_lacrado_card`, FOR KEY SHARE) e o gatilho de EXCLUSAO do card (`trg_aab_lacrado_card_excluir` BEFORE DELETE em `modelos`, `fn_lacrado_card_excluir`: com JWT
// o card lacrado nao se apaga, nem por super admin; sem JWT e no wipe da loja passa, e e so ai que a cascata para `modelo_grades` acontece). Plano: docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md (Task 2 + D1/D3/D6/D15/Review Focus 1, 2, 4, 5, 8).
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
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, TENANT_TESTE } from "./db";
import { aplicaLacrado, lacradoViva, voltaLacradoDepoisDe, CHAVE_FECHAR_LACRADO, LACRADO_ARQ } from "./lacrado-helpers";
import { aplicarArquivo } from "./mig-txn";
import { liberaConfirmarCq } from "./exp-trava-palco";
import { aplicarAoModeloAposentado } from "./e2-grade-helpers"; // E2 T5 (999750): pino "ANTES ou DEPOIS" do nucleo do Aplicar ao modelo
import { revenda } from "./integracao-helpers";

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
/** E2 mao dupla (spec 6.2/6.4): salvar a grade pelo card de REVENDA confere a PROPORCAO DO PRODUTO (`produtos_acabados.grade_proporcao`); produto sem proporcao recusa toda grade que MUDA ('grade_fora_proporcao: v1 esperado {}'). A fixture dá ao produto a proporcao com que a grade nova do teste fica coerente. */
const propProduto = (c: PgClient, produtoId: string, prop: Record<string, number>) =>
  semJwt(c, async () => { await c.query(`UPDATE public.produtos_acabados SET grade_proporcao = $2::jsonb WHERE id = $1`, [produtoId, JSON.stringify(prop)]); });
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

  // ───────────────────────────────────────────── a Programada tambem trava (520000, decisao do dono 19/dez) ─────────────────────────────────────────────
  it("3) salvar_grade_programada recusa em card lacrado (editor e super admin) e libera apos reabrir; reprovar (UPDATE direto + kanban_mover) passa e o lacre FICA", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await aplicaLacrado(c, "520000");
      const p = await palcoInterno(c, { lacrar: true });
      const antes = await gradeCard(c, p.m);
      const progAntes = await semJwt(c, async () => (await um<{ p: unknown }>(c, `SELECT grades_programada AS p FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = 2`, [p.m])).p);
      // editor comum e super admin: ambos recusados enquanto lacrado
      travada(await chama(c, U.ed, `SELECT public.salvar_grade_programada($1::uuid, $2::jsonb, null) AS r`, [p.m, J([{ variante_numero: 2, grades: { "40|M": 9 } }])]));
      travada(await chama(c, U.superAdm, `SELECT public.salvar_grade_programada($1::uuid, $2::jsonb, null) AS r`, [p.m, J([{ variante_numero: 2, grades: { "40|M": 9 } }])]));
      const prApos = await semJwt(c, async () => (await um<{ p: unknown }>(c, `SELECT grades_programada AS p FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = 2`, [p.m])).p);
      expect(prApos).toEqual(progAntes);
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
      // reabrir libera a Programada de novo
      sucesso(await chama(c, U.superAdm, `SELECT public.reabrir_lacrado($1::uuid) AS r`, [p.m]));
      const prog = sucesso(await chama(c, U.ed, `SELECT public.salvar_grade_programada($1::uuid, $2::jsonb, null) AS r`, [p.m, J([{ variante_numero: 2, grades: { "40|M": 9 } }])]));
      expect(prog.modelo_id).toBe(p.m);
      const prReaberto = await semJwt(c, async () => (await um<{ p: unknown }>(c, `SELECT grades_programada AS p FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = 2`, [p.m])).p);
      expect(prReaberto).toEqual({ "40|M": 9 });
      // idempotencia da 520000 e volta _down
      await aplicarArquivo(c, LACRADO_ARQ["520000"].mig);
      await aplicarArquivo(c, LACRADO_ARQ["520000"].down);
      expect(await lacradoViva(c, "520000")).toBe(false);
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
  it("5) reabrir: a mesma mudanca passa; fechar de novo trava de novo; SEM JWT (psql) passa; super admin TAMBEM e travado (o criterio e auth.uid()); apagar o card lacrado com JWT recusa e sem JWT (cascata) passa", async () => {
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
      // apagar o card lacrado COM JWT de usuario comum: recusado (gatilho trg_aab_lacrado_card_excluir; ver os casos 19..24); SEM JWT (psql, migration, cascata) apaga e leva a grade junto
      const sem = await palcoInterno(c, { lacrar: true, fx: p.fx, semCad: true }); // sem CAD (cad.modelo_id nao cascateia)
      expect(await semJwt(c, async () => (await c.query(`SELECT 1 FROM public.modelo_grades WHERE modelo_id = $1`, [sem.m])).rowCount)).toBe(2);
      const e = erro(await chama(c, U.ed, `DELETE FROM public.modelos WHERE id = $1 RETURNING id AS r`, [sem.m]));
      expect({ code: e.code, msg: e.msg, detail: e.detail }).toEqual({ code: "42501", msg: "lacrado_card_excluir", detail: NOME_LACRA });
      expect(await semJwt(c, async () => (await c.query(`SELECT 1 FROM public.modelo_grades WHERE modelo_id = $1`, [sem.m])).rowCount)).toBe(2);
      await semJwt(c, async () => c.query(`DELETE FROM public.modelos WHERE id = $1`, [sem.m]));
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

  it("8) registro da migration: 3 funcoes DEFINER com search_path=public, sem EXECUTE para anon/authenticated/PUBLIC (a canonica tambem), 1 assinatura por nome, gatilho trg_aab_lacrado_grade (tgtype 31, habilitado) em modelo_grades, trg_aab_lacrado_card_excluir (tgtype 11 = BEFORE DELETE por linha) em modelos na ordem certa e NENHUM gatilho em cad_grades", async () => {
    await withTx(async (c) => {
      await aplica(c);
      for (const sig of ["public._lacrado_card(uuid)", "public.fn_lacrado_grade()", "public.fn_lacrado_card_excluir()", "public._lacrado_grade_canon(jsonb,integer)"]) {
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
      for (const nome of ["_lacrado_card", "fn_lacrado_grade", "fn_lacrado_card_excluir"]) {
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
      // a exclusao do card: BEFORE DELETE por linha em `modelos`, entre a permissao da pagina (aaa) e a trava da Integracao (zz): quando os 2 se aplicam sai primeiro o lacrado
      const trgM = await c.query(
        `SELECT t.tgname, t.tgtype, t.tgenabled, p.proname FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
          WHERE t.tgrelid = 'public.modelos'::regclass AND NOT t.tgisinternal AND t.tgname LIKE 'trg\\_aab\\_lacrado\\_%' AND t.tgtype & 8 = 8`,
      );
      expect(trgM.rows).toEqual([{ tgname: "trg_aab_lacrado_card_excluir", tgtype: 11, tgenabled: "O", proname: "fn_lacrado_card_excluir" }]);
      const antesDel = (await c.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND NOT tgisinternal AND tgtype & 2 = 2 AND tgtype & 8 = 8 ORDER BY tgname`)).rows.map((r) => r.tgname as string);
      const iEx = antesDel.indexOf("trg_aab_lacrado_card_excluir");
      expect(iEx).toBeGreaterThanOrEqual(0);
      if (antesDel.includes("trg_aaa_seg_pagina")) expect(antesDel.indexOf("trg_aaa_seg_pagina")).toBeLessThan(iEx);
      if (antesDel.includes("trg_zz_integracao_trava_del")) expect(antesDel.indexOf("trg_zz_integracao_trava_del")).toBeGreaterThan(iEx);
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
      const aux = async (id: string | null, user: string = U.ed) => {
        await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, role: "authenticated" })]);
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
      // M1: o SUPER ADMIN lê o estado NORMAL do card de outra loja (a trava vale para ele, D15; antes lia 'outra_loja' e travava até o card ABERTO); o usuário COMUM segue recusado
      expect(await aux(alheio, U.superAdm)).toEqual({ estado: "lacrado", por_nome: "Fulano Alheio" });
      expect(await aux(p.m, U.superAdm)).toEqual({ estado: "aberto", por_nome: null }); // e o de sempre da loja dele não muda
      expect(await aux(lc.m, U.outraLoja), "comum de OUTRA loja nunca vê o nome nem o estado").toEqual({ estado: "outra_loja", por_nome: null });
      expect(await aux(alheio, U.outraLoja), "comum na própria loja lê normal").toEqual({ estado: "lacrado", por_nome: "Fulano Alheio" });
      // e o authenticated NAO executa a auxiliar (nem a canonica)
      for (const sql of [`SELECT * FROM public._lacrado_card($1::uuid)`, `SELECT public._lacrado_grade_canon('{}'::jsonb, 0)`]) {
        const e = erro(await chama(c, U.ed, sql, sql.includes("_lacrado_card") ? [p.m] : []));
        expect(e.code).toBe("42501");
      }
    });
  });
  it("9b) M1 ponta a ponta no gatilho da grade: super admin em card de OUTRA loja = o estado normal (card ABERTO passa, LACRADO trava com o nome de quem lacrou); usuario COMUM de outra loja = recusa sem nome, aberto ou lacrado", async () => {
    await withTx(async (c) => {
      const outra = await aplica(c);
      const cardAlheio = async (lacrado: boolean): Promise<string> =>
        semJwt(c, async () => {
          const id = (
            await um<{ id: string }>(
              c,
              `INSERT INTO public.modelos (tenant_id, nome, origem, lacrado, lacrado_em, lacrado_por_nome) VALUES ($1, 'LT alheio', 'interno', $2, ${lacrado ? "now()" : "NULL"}, ${lacrado ? "'Fulano Alheio'" : "NULL"}) RETURNING id`,
              [outra, lacrado],
            )
          ).id;
          await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
          await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{"40|M":4}', 4)`, [id]);
          return id;
        });
      // a escrita de uma RPC DEFINER em nome do usuario: o dono grava, mas auth.uid() e o do JWT (o criterio do gatilho)
      const grava = async (user: string, m: string, n: number) => {
        await c.query("SAVEPOINT lt_m1");
        try {
          await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, role: "authenticated" })]);
          await c.query(`UPDATE public.modelo_grades SET grades = $2::jsonb, grade_total = $3 WHERE modelo_id = $1 AND variante_numero = 1`, [m, JSON.stringify({ "40|M": n }), n]);
          await c.query("RELEASE SAVEPOINT lt_m1");
          return { ok: true as const };
        } catch (e) {
          await c.query("ROLLBACK TO SAVEPOINT lt_m1");
          await c.query("RELEASE SAVEPOINT lt_m1");
          const er = e as { code?: string; message?: string; detail?: string };
          return { ok: false as const, code: String(er.code), msg: String(er.message), detail: String(er.detail ?? "") };
        } finally {
          await c.query("SELECT set_config('request.jwt.claims', '', true)");
        }
      };
      const aberto = await cardAlheio(false);
      const lacrado = await cardAlheio(true);
      // super admin: card ABERTO de outra loja passa (antes da correcao recusava); LACRADO trava e o DETAIL traz o nome
      expect((await grava(U.superAdm, aberto, 5)).ok).toBe(true);
      expect(await gradeCard(c, aberto)).toEqual({ 1: { t: 5, g: { "40|M": 5 } } });
      expect(await grava(U.superAdm, lacrado, 5)).toEqual({ ok: false, code: "42501", msg: "lacrado_grade_travada", detail: "Fulano Alheio" });
      expect(await gradeCard(c, lacrado)).toEqual({ 1: { t: 4, g: { "40|M": 4 } } });
      // usuario COMUM da loja de teste (outra loja que a do card): recusado nos dois, sem nome
      for (const m of [aberto, lacrado]) expect(await grava(U.ed, m, 6)).toEqual({ ok: false, code: "42501", msg: "lacrado_grade_travada", detail: "" });
      // o comum DONO da loja do card le normal: aberto passa, lacrado trava com o nome
      expect((await grava(U.outraLoja, aberto, 7)).ok).toBe(true);
      expect(await grava(U.outraLoja, lacrado, 7)).toEqual({ ok: false, code: "42501", msg: "lacrado_grade_travada", detail: "Fulano Alheio" });
    });
  });
});

// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Os OUTROS fluxos que gravam a grade planejada (revisão do banco, resposta 9): cada um passa pelo MESMO gatilho. Controle = card aberto passa; lacrado = recusa (ou passa, nos que não mexem na planejada).
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const PROP = { "38|P": 1, "40|M": 1 };
const ETAPAS_PI = [{ ordem: 1, rotulo: "Mercadoria", base: "mercadoria", percentual: 100, cotacao: 0.8 }];
type Fam = "pa" | "pi";
type Base = { sfx: string; grupo: string; cat: string; emp: string; cor: string[]; seq: { n: number } };
async function baseComprado(c: PgClient, o: { acessorio?: boolean } = {}): Promise<Base> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const sfx = Math.random().toString(36).slice(2, 8);
    return {
      sfx,
      grupo: await id(`INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, o.acessorio ? `Acessorios LT ${sfx}` : `Vestuario LT ${sfx}`]),
      cat: await id(`INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `Vestido LT ${sfx}`]),
      emp: await id(`INSERT INTO public.empresas (tenant_id, nome_fantasia, tipo) VALUES ($1, $2, 'material') RETURNING id`, [T, `Fornecedor LT ${sfx}`]),
      cor: [
        await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `LT cor A ${sfx}`]),
        await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `LT cor B ${sfx}`]),
        await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `LT cor C ${sfx}`]),
      ],
      seq: { n: 0 },
    };
  });
}
type ProdC = { id: string; modelo: string; nome: string; dados: Record<string, unknown>; variantes: Record<string, unknown>[] };
/** Produto comprado (PA/PI) com as cores dadas (qtd 10, 6, 4...) e o card criado pela RPC real: a grade do card nasce da repartição das quantidades pela proporção. */
async function produtoComprado(c: PgClient, fam: Fam, b: Base, qtds: number[] = [10, 6], prop: Record<string, number> = PROP): Promise<ProdC> {
  const nome = `Prod LT ${++b.seq.n} ${b.sfx}`;
  const total = qtds.reduce((a, x) => a + x, 0);
  const variantes = qtds.map((q, i) => ({ ordem: i, peso: 1, qtd: q, cor_id: b.cor[i], cor_apelido_id: null }));
  const base = { nome, grupo_id: b.grupo, categoria_id: b.cat, empresa_id: b.emp, qtd_total: total, grade_proporcao: prop };
  let id: string;
  let dados: Record<string, unknown>;
  if (fam === "pa") {
    dados = { ...base, valor_unitario: 20 };
    id = sucesso(await chama(c, U.ed, `SELECT public.salvar_produto_acabado(null, $1::jsonb, $2::jsonb) AS r`, [J(dados), J(variantes)]));
  } else {
    dados = { ...base, valor_unitario_m1: 20, peso_kg: 1, transporte_m2: 2, desconto_pct: 0, moeda_compra: "RMB", moeda_intermediaria: "USD", cotacao_ref: 1, cotacao_final: 0.8 };
    id = sucesso(await chama(c, U.ed, `SELECT public.salvar_produto_importado(null, $1::jsonb, $2::jsonb, $3::jsonb) AS r`, [J(dados), J(variantes), J(ETAPAS_PI)]));
  }
  sucesso(await chama(c, U.ed, `SELECT public.${fam === "pa" ? "criar_card_produto_acabado" : "criar_card_produto_importado"}($1::uuid) AS r`, [id]));
  const tab = fam === "pa" ? "produtos_acabados" : "produtos_importados";
  const modelo = await semJwt(c, async () => (await um<{ m: string }>(c, `SELECT modelo_id AS m FROM public.${tab} WHERE id = $1`, [id])).m);
  return { id, modelo, nome, dados, variantes };
}
const salvaProduto = (c: PgClient, fam: Fam, p: ProdC, dados: Record<string, unknown>, variantes: Record<string, unknown>[]) =>
  fam === "pa"
    ? chama(c, U.ed, `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, $3::jsonb) AS r`, [p.id, J(dados), J(variantes)])
    : chama(c, U.ed, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb) AS r`, [p.id, J(dados), J(variantes), J(ETAPAS_PI)]);

describe.skipIf(!RODA)("Lacrado — fluxos do COMPRADO e do Exportar passam pela trava da grade (480000, itens que faltavam do Task 2)", () => {
  it("10) revenda: salvar_grade_revenda igual passa e diferente recusa; aplicar_produto_ao_modelo (refaz a grade do card) recusa; o card aberto passa em tudo (controle)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const aberta = await revenda(c, { nome: "LT rev aberta" });
      const lac = await revenda(c, { nome: "LT rev lacrada" });
      await propProduto(c, aberta.produtoId!, { "40|M": 1 }); // a grade nova do controle (40|M: 9) fica dentro da proporcao do produto
      await propProduto(c, lac.produtoId!, { "38|P": 2, "40|M": 3 }); // a do lacrado: coerente com o card (e a recusa que vale e a do lacre, que vem antes da conferencia)
      await lacra(c, lac.id);
      const salva = (m: string, g: Record<string, number>) =>
        chama(c, U.ed, `SELECT public.salvar_grade_revenda($1::uuid, $2::jsonb, null) AS r`, [m, J([{ variante_numero: 1, grades: g }])]);
      // controle: card ABERTO muda a grade
      sucesso(await salva(aberta.id, { "40|M": 9 }));
      expect(await gradeCard(c, aberta.id)).toEqual({ 1: { t: 9, g: { "40|M": 9 } } });
      // lacrado: a MESMA grade passa e nao escreve; outra recusa e nada muda
      const antes = await ctids(c, lac.id);
      sucesso(await salva(lac.id, { "38|P": 2, "40|M": 3 }));
      expect(await ctids(c, lac.id)).toEqual(antes);
      travada(await salva(lac.id, { "40|M": 9 }));
      travada(await salva(lac.id, { "38|P": 2, "40|M": 3, "42|G": 1 }));
      expect(await ctids(c, lac.id)).toEqual(antes);
      expect(await gradeCard(c, lac.id)).toEqual({ 1: { t: 5, g: { "38|P": 2, "40|M": 3 } } });
      // aplicar_produto_ao_modelo refaz a grade do card a partir do produto: com o card lacrado recusa SEMPRE (aberto: passa). Com a 999750 (aposentado) os dois recusam P0001 'aplicar_ao_modelo_aposentado'.
      const aplica1 = (prod: string) => chama(c, U.ed, `SELECT public.aplicar_produto_ao_modelo($1::uuid) AS r`, [prod]);
      if (await aplicarAoModeloAposentado(c)) {
        // 999750: o "Aplicar ao modelo" so recusa (aberto ou lacrado) e nada escreve; a grade do card segue pelo espelho automatico, que respeita o lacre
        for (const prod of [aberta.produtoId!, lac.produtoId!]) {
          const e = erro(await aplica1(prod));
          expect({ code: e.code, msg: e.msg }).toEqual({ code: "P0001", msg: "aplicar_ao_modelo_aposentado" });
        }
      } else {
        sucesso(await aplica1(aberta.produtoId!));
        travada(await aplica1(lac.produtoId!));
      }
      expect(await ctids(c, lac.id)).toEqual(antes);
      expect(await lacradoDe(c, lac.id)).toBe(true);
    });
  });

  for (const fam of ["pa", "pi"] as const) {
    it(`11) [${fam}] salvar_produto_*: so o nome (mesmas variantes) passa; TIRAR a variante que tem grade recusa e nada muda; o produto de card aberto passa nos dois (controle)`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await baseComprado(c);
        const aberto = await produtoComprado(c, fam, b);
        const lac = await produtoComprado(c, fam, b);
        await lacra(c, lac.modelo);
        // controle (card aberto): trocar o nome e tirar a ultima variante passam
        sucesso(await salvaProduto(c, fam, aberto, { ...aberto.dados, nome: aberto.nome + " b" }, aberto.variantes));
        sucesso(await salvaProduto(c, fam, aberto, { ...aberto.dados, nome: aberto.nome + " b", qtd_total: 10 }, aberto.variantes.slice(0, 1)));
        // lacrado: so o nome passa (as variantes e a grade ficam)
        const antes = await ctids(c, lac.modelo);
        const g0 = await gradeCard(c, lac.modelo);
        sucesso(await salvaProduto(c, fam, lac, { ...lac.dados, nome: lac.nome + " b" }, lac.variantes));
        expect(await ctids(c, lac.modelo)).toEqual(antes);
        expect(await gradeCard(c, lac.modelo)).toEqual(g0);
        // tirar a 2a variante (a cor com grade): recusa; nada muda
        travada(await salvaProduto(c, fam, lac, { ...lac.dados, nome: lac.nome + " b", qtd_total: 10 }, lac.variantes.slice(0, 1)));
        expect(await ctids(c, lac.modelo)).toEqual(antes);
        expect(await gradeCard(c, lac.modelo)).toEqual(g0);
        expect(await lacradoDe(c, lac.modelo)).toBe(true);
      });
    });
  }

  it("12) LIMITE ACEITO tambem no COMPRADO (PA, 3 cores): tirar a cor SEM grade DEPOIS das cores com grade passa e a grade fica; tirar a SEM grade ANTES de cor com grade (renumera) recusa e nada grava; o card aberto passa nos dois", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await baseComprado(c);
      // 3 cores no produto; `zera` = qual cor fica SEM linha de grade no card (a planejada nasce das 3)
      const mk = async (zera: "primeira" | "ultima", lacrar: boolean) => {
        const p = await produtoComprado(c, "pa", b, [10, 6, 4]);
        const ks = Object.keys(await gradeCard(c, p.modelo)).map(Number);
        expect(ks.length).toBe(3);
        const alvo = zera === "primeira" ? ks[0] : ks[2];
        await semJwt(c, async () => c.query(`DELETE FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = $2`, [p.modelo, alvo]));
        if (lacrar) await lacra(c, p.modelo);
        return p;
      };
      const semUltima = (p: ProdC) => p.variantes.slice(0, 2);
      const semPrimeira = (p: ProdC) => p.variantes.slice(1).map((v, i) => ({ ...v, ordem: i }));
      const dadosCom = (p: ProdC, qtd: number) => ({ ...p.dados, qtd_total: qtd });
      // Com a 510000 (trava da PEDIDA do comprado) viva, o `qtd_total` do produto lacrado TAMBEM trava, por desenho: tirar a ultima cor muda o total (20 -> 16; a soma das variantes tem de
      // bater com o total, entao nao ha como tirar uma cor com quantidade sem mexer nele) e recusa com o mesmo `lacrado_grade_travada` (DETAIL = quem lacrou); nada grava. Depois disso o FREIO da
      // 510000 (e da 500000) sai da txn (LIFO) e o resto do caso prova o limite da 480000 em si, como sempre. No banco do 63o, sem a 510000, esta parte nem roda (so ha a 480000 mesmo).
      if (await lacradoViva(c, "510000")) {
        const u510 = await mk("ultima", true);
        const g510 = await gradeCard(c, u510.modelo);
        const ct510 = await ctids(c, u510.modelo);
        travada(await salvaProduto(c, "pa", u510, dadosCom(u510, 16), semUltima(u510)));
        expect(await gradeCard(c, u510.modelo)).toEqual(g510);
        expect(await ctids(c, u510.modelo)).toEqual(ct510);
        expect(await lacradoDe(c, u510.modelo)).toBe(true);
        await voltaLacradoDepoisDe(c, "480000");
        expect(await lacradoViva(c, "510000")).toBe(false);
        expect(await lacradoViva(c, "480000")).toBe(true);
      }
      // DEPOIS: a ultima cor (sem grade) sai e nenhuma outra e renumerada = passa; a planejada das outras 2 fica igual
      const ult = await mk("ultima", true);
      const g0 = await gradeCard(c, ult.modelo);
      const ctUlt = await ctids(c, ult.modelo);
      sucesso(await salvaProduto(c, "pa", ult, dadosCom(ult, 16), semUltima(ult)));
      expect(await gradeCard(c, ult.modelo)).toEqual(g0);
      expect(await ctids(c, ult.modelo)).toEqual(ctUlt);
      // ANTES: a primeira cor (sem grade) sai e as outras 2 sobem de numero = recusa (LIMITE ACEITO); nada muda
      const pri = await mk("primeira", true);
      const gPri = await gradeCard(c, pri.modelo);
      const ctPri = await ctids(c, pri.modelo);
      travada(await salvaProduto(c, "pa", pri, dadosCom(pri, 10), semPrimeira(pri)));
      expect(await gradeCard(c, pri.modelo)).toEqual(gPri);
      expect(await ctids(c, pri.modelo)).toEqual(ctPri);
      expect(await lacradoDe(c, pri.modelo)).toBe(true);
      // controle (card ABERTO): o mesmo Salvar passa
      const ab = await mk("primeira", false);
      sucesso(await salvaProduto(c, "pa", ab, dadosCom(ab, 10), semPrimeira(ab)));
    });
  });

  it("13) Exportar (exportar_salvar_grades): 3 itens, o do MEIO lacrado e mudado = 1 e 3 'salvo', 2 'erro' com motivo `lacrado_grade_travada` e o card do meio intacto; o mesmo item com a MESMA grade salva", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const cards = [await revenda(c, { nome: "LT exp 1" }), await revenda(c, { nome: "LT exp 2" }), await revenda(c, { nome: "LT exp 3" })];
      for (const card of cards) await propProduto(c, card.produtoId!, { "40|M": 1 }); // E2: a grade nova (40|M: 9) fica dentro da proporcao do produto de cada card
      await lacra(c, cards[1].id);
      const antes = await ctids(c, cards[1].id);
      const item = async (m: string, g: Record<string, number>) => ({ modelo_id: m, rev: await revDe(c, m), grades: [{ variante_numero: 1, grades: g }] });
      const novo = { "40|M": 9 };
      const itens = [await item(cards[0].id, novo), await item(cards[1].id, novo), await item(cards[2].id, novo)];
      const r = sucesso(await chama(c, U.ed, `SELECT public.exportar_salvar_grades($1::jsonb) AS r`, [J(itens)])) as { modelo_id: string; status: string; motivo?: string }[];
      const por = (id: string) => r.find((x) => x.modelo_id === id)!; // o relato nao vem na ordem do envio
      expect(r).toHaveLength(3);
      expect([cards[0].id, cards[1].id, cards[2].id].map((id) => por(id).status)).toEqual(["salvo", "erro", "salvo"]);
      expect(String(por(cards[1].id).motivo)).toMatch(/^lacrado_grade_travada/);
      expect(await gradeCard(c, cards[0].id)).toEqual({ 1: { t: 9, g: novo } });
      expect(await gradeCard(c, cards[2].id)).toEqual({ 1: { t: 9, g: novo } });
      expect(await gradeCard(c, cards[1].id)).toEqual({ 1: { t: 5, g: { "38|P": 2, "40|M": 3 } } });
      expect(await ctids(c, cards[1].id)).toEqual(antes);
      // a MESMA grade no card lacrado nao e mudanca: 'salvo' e nada escrito
      const igual = [await item(cards[1].id, { "38|P": 2, "40|M": 3 })];
      const r2 = sucesso(await chama(c, U.ed, `SELECT public.exportar_salvar_grades($1::jsonb) AS r`, [J(igual)])) as { status: string }[];
      expect(r2[0].status).toBe("salvo");
      expect(await ctids(c, cards[1].id)).toEqual(antes);
    });
  });

  it("14) importar: complementar um card LACRADO (importar_modelo_linha com alvo; o alvo tem de ser interno) passa e a grade fica intacta (a RPC nunca escreve a grade de card existente); achar o card lacrado pelo nome (sem alvo) tambem", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await fixture(c, ["a", "b", "c"]);
      const lac = await palcoInterno(c, { lacrar: true, fx });
      const ab = await palcoInterno(c, { lacrar: false, fx });
      const cat = (await baseComprado(c)).cat; // o complemento exige a categoria do modelo
      await semJwt(c, async () => {
        await c.query(`UPDATE public.modelos SET nome = 'LT imp lacrado' WHERE id = $1`, [lac.m]);
        await c.query(`UPDATE public.modelos SET nome = 'LT imp aberto' WHERE id = $1`, [ab.m]);
      });
      const antes = await ctids(c, lac.m);
      const g0 = await gradeCard(c, lac.m);
      const MOD = `SELECT public.importar_modelo_linha($1::jsonb, $2::jsonb, $3::uuid, $4::boolean) AS r`;
      const grades = [{ variante_numero: 2, grades: { "40|M": 9 } }];
      // controle: card aberto complementa
      const rAb = sucesso(await chama(c, U.ed, MOD, [J({ nome: "LT imp aberto", categoria_principal_id: cat, keywords: "kw-a" }), J(grades), ab.m, false]));
      expect(rAb).toMatchObject({ modelo_id: ab.m, acao: "complementado" });
      // lacrado: complementa e a grade nao muda (a do arquivo nem entra)
      const rLc = sucesso(await chama(c, U.ed, MOD, [J({ nome: "LT imp lacrado", categoria_principal_id: cat, keywords: "kw-b" }), J(grades), lac.m, false]));
      expect(rLc).toMatchObject({ modelo_id: lac.m, acao: "complementado" });
      expect(await gradeCard(c, lac.m)).toEqual(g0);
      expect(await ctids(c, lac.m)).toEqual(antes);
      expect(await lacradoDe(c, lac.m)).toBe(true);
      // pelo nome, sem alvo: acha o card lacrado e tambem nao toca a grade
      const rNome = sucesso(await chama(c, U.ed, MOD, [J({ nome: "LT imp lacrado", categoria_principal_id: cat }), J(grades), null, false]));
      expect(rNome.modelo_id).toBe(lac.m);
      expect(await gradeCard(c, lac.m)).toEqual(g0);
      expect(await ctids(c, lac.m)).toEqual(antes);
    });
  });

  it("15) Enviar a Explosao (CAD): card lacrado SEM CAD passa e o cad_grades nasce igual ao card (a RPC le a planejada, nao a muda)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const lc = await palcoInterno(c, { lacrar: true, semCad: true });
      // o portao do envio olha a etapa do kanban: chave do Kanban automatico desligada (a etapa e a gravada) e o card em "Aprovado"
      await semJwt(c, async () => {
        await c.query(`SELECT set_config('app.kanban_chave', 'rpc', true)`);
        await c.query(`UPDATE public.tenant_config SET kanban_automatico = false WHERE tenant_id = $1`, [T]);
        await c.query(`SELECT set_config('app.kanban_chave', '', true)`);
        await c.query(`UPDATE public.modelos SET status_desenvolvimento = 'aprovado' WHERE id = $1`, [lc.m]);
      });
      const g0 = await gradeCard(c, lc.m);
      const antes = await ctids(c, lc.m);
      sucesso(await chama(c, U.ed, `SELECT public.enviar_modelo_para_cad($1::uuid) AS r`, [lc.m]));
      expect(await gradeCard(c, lc.m)).toEqual(g0);
      expect(await ctids(c, lc.m)).toEqual(antes);
      const cad = await cadGradesDe(c, lc.m);
      expect(Object.fromEntries(cad.map((r) => [r.v, r.g]))).toEqual(Object.fromEntries(Object.entries(g0).map(([v, x]) => [v, x.g])));
      expect(await lacradoDe(c, lc.m)).toBe(true);
    });
  });

  it("16) grade REAL livre: CQ confirma com a real DIFERENTE da planejada, desmarcar o CQ, Servicos (grade cortada), Direcionamento e Reverter o corte passam em card LACRADO e a planejada (modelo_grades) nao muda; receber a OC do comprado: ver lacrado-pedido 5", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const lc = await palcoInterno(c, { lacrar: true });
      const g0 = await gradeCard(c, lc.m);
      const ct0 = await ctids(c, lc.m);
      const cadId = await semJwt(c, async () => (await um<{ id: string }>(c, `SELECT id FROM public.cad WHERE modelo_id = $1`, [lc.m])).id);
      const reais = async () => semJwt(c, async () => Object.fromEntries((await c.query(`SELECT variante_numero AS v, grades_reais AS r, grades_planejadas AS p FROM public.cad_grades WHERE cad_id = $1 ORDER BY 1`, [cadId])).rows.map((r) => [r.v, { r: r.r, p: r.p }])));
      const intacta = async () => {
        expect(await gradeCard(c, lc.m)).toEqual(g0);
        expect(await ctids(c, lc.m)).toEqual(ct0);
        expect(await lacradoDe(c, lc.m)).toBe(true);
      };
      // Deploy F (71o): o INTERNO so confirma o CQ com o pre finalizado. Palco: 1 servico ate a costura (Bordado, que nao e a fonte de confeccao) ja entregue e recebido,
      // o card enviado e o corte enviado (`liberaConfirmarCq`). O assunto do teste (grade REAL livre no lacrado) segue o mesmo.
      await semJwt(c, async () => {
        const catPre = (await um<{ id: string }>(c, `INSERT INTO public.categorias_terceirizado (tenant_id, nome, ativo) VALUES ($1, 'LT Bordado pre', true) RETURNING id`, [T])).id;
        await c.query(`INSERT INTO public.producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo, quantidade_enviada, quantidade_recebida) VALUES ($1, $2, $3, true, 4, 3)`, [cadId, T, catPre]);
      });
      await liberaConfirmarCq(c, cadId);
      // CQ: confirma recebendo 3 onde a planejada e 4 (real != planejada)
      const rq = sucesso(await chama(c, U.ed, `SELECT public.salvar_cq($1::uuid, '{}'::jsonb, $2::jsonb, $3::jsonb, true) AS r`, [
        cadId,
        J([{ variante_numero: 2, etapa: "recebimento", grades: { "40|M": 3 }, grade_total: 3 }]),
        J([{ variante_numero: 2, grades: { "40|M": 3 }, grade_total: 3 }]),
      ]));
      expect(rq.status).toBe("confirmado");
      const r1 = await reais();
      expect(r1[2].r).toEqual({ "40|M": 3 });
      expect(r1[2].p).toEqual({ "40|M": 4 });
      await intacta();
      // desmarcar o CQ
      sucesso(await chama(c, U.ed, `SELECT public.desmarcar_cq($1::uuid) AS r`, [cadId]));
      await intacta();
      // PCP Servicos com a grade cortada destrinchada
      const cat = await semJwt(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.categorias_terceirizado (tenant_id, nome, ativo) VALUES ($1, 'LT Oficina', true) RETURNING id`, [T])).id);
      const blocos = [{ categoria_terceirizado_id: cat, ativo: true, detalhado: true, grade_detalhe: { [lc.fx.vt.b]: { "40|M": { cortada: 4, recebida: 4 } } } }];
      sucesso(await chama(c, U.ed, `SELECT public.salvar_terceirizados($1::uuid, $2::jsonb, null, null) AS r`, [cadId, J(blocos)]));
      await intacta();
      // Direcionamento (rascunho por loja)
      const loja = await semJwt(c, async () => (await um<{ id: string }>(c, `SELECT id FROM public.lojas_direcionamento WHERE tenant_id = $1 ORDER BY created_at, id LIMIT 1`, [T])).id);
      sucesso(await chama(c, U.ed, `SELECT public.salvar_direcionamento($1::uuid, $2::jsonb, '{}'::jsonb) AS r`, [cadId, J([{ loja_id: loja, variante_numero: 2, grades: { "40|M": 2 } }])]));
      await intacta();
      // Reverter o corte (o CAD ja foi enviado ao corte): so a Grade Real volta a espelhar a planejada
      await semJwt(c, async () => c.query(`UPDATE public.cad SET enviado_corte = true, data_enviado_corte = now() WHERE id = $1`, [cadId]));
      sucesso(await chama(c, U.ed, `SELECT public.reverter_corte_tecido($1::uuid) AS r`, [cadId]));
      await intacta();
    });
  });

  it("17) Duplicar (card novo + o mesmo _bom com a grade) e Replicar (replicar_cards_plan_tecido) a partir de card LACRADO: o novo nasce lacrado=false, sem autor, e GRAVA a grade; o de origem fica lacrado e intacto", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const lc = await palcoInterno(c, { lacrar: true });
      const g0 = await gradeCard(c, lc.m);
      const ct0 = await ctids(c, lc.m);
      const estado = async (m: string) => semJwt(c, async () => um<{ l: boolean | null; em: string | null; por: string | null }>(c, `SELECT lacrado AS l, lacrado_em::text AS em, lacrado_por_nome AS por FROM public.modelos WHERE id = $1`, [m]));
      // Duplicar: card novo (sem `lacrado`) + Salvar com a MESMA grade (e o Tecido 1) = grava a grade do novo
      const dup = await semJwt(c, async () => {
        const id = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem, status_planejamento, ordem_criacao_enviada) VALUES ($1, 'LT duplicado', 'interno', 'planejado', true) RETURNING id`, [T])).id;
        await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
        return id;
      });
      sucesso(await salvaCard(c, U.ed, dup, bomDe(lc.fx, lc.cores, lc.g0), cadDe(lc.fx, lc.cores, lc.g0)));
      expect(await gradeCard(c, dup)).toEqual(g0);
      expect(await estado(dup)).toEqual({ l: false, em: null, por: null });
      // Replicar para outra colecao (Plan. Tecido): o card novo nasce aberto e com a grade
      const destino = await semJwt(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome, status) VALUES ($1, 'LT destino', 'rascunho') RETURNING id`, [T])).id);
      const antesIds = await semJwt(c, async () => (await c.query(`SELECT id FROM public.modelos WHERE colecao_id = $1`, [destino])).rows.length);
      expect(antesIds).toBe(0);
      sucesso(await chama(c, U.ed, `SELECT public.replicar_cards_plan_tecido($1::uuid, null::uuid, $2::uuid[], null::int) AS r`, [destino, [lc.m]]));
      const novos = await semJwt(c, async () => (await c.query(`SELECT id FROM public.modelos WHERE colecao_id = $1`, [destino])).rows.map((r) => r.id as string));
      expect(novos).toHaveLength(1);
      expect(await estado(novos[0])).toEqual({ l: false, em: null, por: null });
      expect(await gradeCard(c, novos[0])).toEqual(g0);
      // a origem segue lacrada e intacta
      expect(await lacradoDe(c, lc.m)).toBe(true);
      expect(await gradeCard(c, lc.m)).toEqual(g0);
      expect(await ctids(c, lc.m)).toEqual(ct0);
    });
  });

  it("18) Plan. Tecido (Salvar unico, 3 cards, o do meio LACRADO): a MESMA grade passa e ninguem vai em `pulados`; mudar as pecas do lacrado recusa o Salvar INTEIRO e `modelo_grades` + `plan_tecido_variantes` dos 3 ficam intactos; o card aberto muda a vontade", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await fixture(c, ["a", "b", "c"]);
      // as 3 cores com peca (a = 4, b = 6, c = 2; proporcao 1:1): nenhuma cor sai do Tecido 1 pelo plano (cor com 0 peca sai e renumera: passa tambem, D1, mas aqui nao e o foco)
      const gAll: GradeIn[] = [
        { variante_numero: 1, grades: { "38|P": 2, "40|M": 2 }, grade_total: 4 },
        { variante_numero: 2, grades: { "38|P": 3, "40|M": 3 }, grade_total: 6 },
        { variante_numero: 3, grades: { "38|P": 1, "40|M": 1 }, grade_total: 2 },
      ];
      const cards = [await palcoInterno(c, { lacrar: false, fx, grades: gAll }), await palcoInterno(c, { lacrar: true, fx, grades: gAll }), await palcoInterno(c, { lacrar: false, fx, grades: gAll })];
      // a colecao do plano: 1 sub, 1 linha, 3 vagas (uma por card), a derivacao do plano de cada card
      const v = await semJwt(c, async () => {
        const col = (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'LT plano') RETURNING id`, [T])).id;
        const plan = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id`, [T, col])).id;
        const sub = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan])).id;
        const lin = (await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub])).id;
        const slots: string[] = [];
        for (let i = 0; i < cards.length; i++) {
          slots.push((await um<{ id: string }>(c, `INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id, proporcoes) VALUES ($1, $2, $3, $4, $5, $6::jsonb) RETURNING id`, [T, lin, i, `vaga ${i}`, cards[i].m, J({ "38|P": 1, "40|M": 1 })])).id);
          await c.query(`UPDATE public.modelos SET colecao_id = $2 WHERE id = $1`, [cards[i].m, col]);
          await c.query(`SELECT public._e1_plano_derivar($1::uuid)`, [cards[i].m]);
        }
        return { col, slots };
      });
      // as pecas por cor do Tecido 1 de cada card: a conta que o Plan. Tecido manda de volta (so a cor b varia)
      const cardPlano = (i: number, pcB: number) => ({
        slot_id: v.slots[i], modelo_id: cards[i].m, proporcoes: null, confirmar: false,
        materiais: [{ tipo: "tecido", numero: 1, artigo_id: fx.art, consumo: 1.2, loss_percent: 5, variantes: [
          { variante_tecido_id: fx.vt.a, multiplicador: 1, grade_total: 4 },
          { variante_tecido_id: fx.vt.b, multiplicador: 1, grade_total: pcB },
          { variante_tecido_id: fx.vt.c, multiplicador: 1, grade_total: 2 },
        ] }],
      });
      const seq = async <X,>(fs: (() => Promise<X>)[]): Promise<X[]> => {
        const r: X[] = [];
        for (const f of fs) r.push(await f());
        return r;
      };
      const salvaPlano = async (u: string, pcs: number[]): Promise<Res & { r?: any }> => {
        await c.query("SAVEPOINT lt_plano");
        try {
          await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u, role: "authenticated" })]);
          const arvore = (await um<{ a: unknown }>(c, `SELECT public._plan_tecido_arvore_core($1::uuid) AS a`, [v.col])).a;
          const r = await um<{ r: any }>(c, `SELECT public._salvar_plan_tecido_cards_core($1::uuid, $2::jsonb, null::int, $3::jsonb) AS r`, [v.col, J(arvore), J(pcs.map((pc, i) => cardPlano(i, pc)))]);
          await c.query("RELEASE SAVEPOINT lt_plano");
          return { ok: true, rows: [{ r: r.r }] };
        } catch (e) {
          await c.query("ROLLBACK TO SAVEPOINT lt_plano");
          await c.query("RELEASE SAVEPOINT lt_plano");
          const er = e as { code?: string; message?: string; detail?: string; hint?: string };
          return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? ""), detail: String(er.detail ?? ""), hint: String(er.hint ?? "") };
        } finally {
          await c.query("SELECT set_config('request.jwt.claims', '', true)");
        }
      };
      const snap = async () => semJwt(c, async () => ({
        grades: await seq(cards.map((k) => () => gradeCard(c, k.m))),
        ct: await seq(cards.map((k) => () => ctids(c, k.m))),
        plano: (await c.query(`SELECT pm.slot_id AS s, pv.variante_tecido_id AS v, pv.grade_total AS t FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id WHERE pm.slot_id = ANY($1::uuid[]) ORDER BY 1, 2`, [v.slots])).rows,
      }));
      const s0 = await snap();
      // 1) a MESMA grade nos 3: passa, ninguem pulado, nada escrito (nem uma linha de modelo_grades)
      const r1 = await salvaPlano(U.ed, [6, 6, 6]);
      expect(r1.ok, JSON.stringify(r1)).toBe(true);
      expect(sucesso(r1).pulados).toEqual([]);
      expect(await snap()).toEqual(s0);
      // 2) o card do MEIO com outra peca: recusa o Salvar inteiro (tambem o card aberto que vinha junto nao grava) e nada muda
      const r2 = await salvaPlano(U.ed, [8, 8, 8]);
      travada(r2);
      expect(await snap()).toEqual(s0);
      // 3) controle: SEM o lacrado no lote, os abertos mudam (so o 1o e o 3o)
      const so13 = [cardPlano(0, 8), cardPlano(2, 8)];
      await c.query("SAVEPOINT lt_plano13");
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.ed, role: "authenticated" })]);
      const arv = (await um<{ a: unknown }>(c, `SELECT public._plan_tecido_arvore_core($1::uuid) AS a`, [v.col])).a;
      await c.query(`SELECT public._salvar_plan_tecido_cards_core($1::uuid, $2::jsonb, null::int, $3::jsonb)`, [v.col, J(arv), J(so13)]);
      await c.query("SELECT set_config('request.jwt.claims', '', true)");
      await c.query("RELEASE SAVEPOINT lt_plano13");
      const g = await snap();
      expect(g.grades[0][2].t).toBe(8);
      expect(g.grades[2][2].t).toBe(8);
      expect(g.grades[1]).toEqual(s0.grades[1]);
      expect(g.ct[1]).toEqual(s0.ct[1]);
      expect(await lacradoDe(c, cards[1].m)).toBe(true);
    });
  });
});

// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Card lacrado NAO se exclui por usuario (Acrescimo 3 da rodada de correcao do banco): `trg_aab_lacrado_card_excluir` BEFORE DELETE em `modelos` (fn_lacrado_card_excluir, 480000).
// Sem JWT (psql, migration, cascata, reset_loja/excluir_loja com session_replication_role = replica) passa; com JWT recusa, super admin tambem (D15).
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
type Excl = { code: string; msg: string; detail: string; hint: string };
const recusaExcluir = (r: Res, nome: string, hint: string): void => {
  const e = erro(r);
  expect({ code: e.code, msg: e.msg, detail: e.detail, hint: e.hint } satisfies Excl).toEqual({ code: "42501", msg: "lacrado_card_excluir", detail: nome, hint });
};
const apaga = (c: PgClient, user: string | null, m: string): Promise<Res> => chama(c, user, `DELETE FROM public.modelos WHERE id = $1 RETURNING id AS r`, [m]);
const existe = async (c: PgClient, m: string): Promise<boolean> => semJwt(c, async () => (await c.query(`SELECT 1 FROM public.modelos WHERE id = $1`, [m])).rowCount === 1);
const nomeDe = async (c: PgClient, m: string): Promise<string> => semJwt(c, async () => (await um<{ nome: string }>(c, `SELECT nome FROM public.modelos WHERE id = $1`, [m])).nome);

describe.skipIf(!RODA)("Lacrado — excluir o card lacrado e recusado no banco (480000, gatilho BEFORE DELETE em modelos)", () => {
  it("19) card interno: aberto exclui (controle); lacrado = 42501 lacrado_card_excluir, DETAIL = quem fechou, HINT = nome do card, e o card e a grade ficam; reaberto exclui; sem JWT exclui; super admin TAMBEM e recusado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await fixture(c, ["a", "b", "c"]);
      const ab = await palcoInterno(c, { lacrar: false, fx, semCad: true });
      sucesso(await apaga(c, U.ed, ab.m)); // controle
      expect(await existe(c, ab.m)).toBe(false);
      const lc = await palcoInterno(c, { lacrar: true, fx, semCad: true });
      const nome = await nomeDe(c, lc.m);
      const g0 = await gradeCard(c, lc.m);
      recusaExcluir(await apaga(c, U.ed, lc.m), NOME_LACRA, nome);
      recusaExcluir(await apaga(c, U.superAdm, lc.m), NOME_LACRA, nome); // D15: super admin nao fura
      expect(await existe(c, lc.m)).toBe(true);
      expect(await gradeCard(c, lc.m)).toEqual(g0);
      // reabrir: exclui
      await reabre(c, lc.m);
      sucesso(await apaga(c, U.ed, lc.m));
      expect(await existe(c, lc.m)).toBe(false);
      // sem JWT (psql, migration): exclui o lacrado
      const l2 = await palcoInterno(c, { lacrar: true, fx, semCad: true });
      await semJwt(c, async () => c.query(`DELETE FROM public.modelos WHERE id = $1`, [l2.m]));
      expect(await existe(c, l2.m)).toBe(false);
      // service_role (sem JWT de usuario: auth.uid() nulo) tambem exclui o lacrado
      const l3 = await palcoInterno(c, { lacrar: true, fx, semCad: true });
      const n3 = await semJwt(c, async () => {
        await c.query("SET LOCAL ROLE service_role");
        try {
          return (await c.query(`DELETE FROM public.modelos WHERE id = $1`, [l3.m])).rowCount;
        } finally {
          await c.query("RESET ROLE");
        }
      });
      expect(n3).toBe(1);
      expect(await existe(c, l3.m)).toBe(false);
    });
  });

  it("20) em LOTE (DELETE ... WHERE id IN (...)): 1 lacrado recusa TUDO e nenhum card some; sem o lacrado o lote exclui os 3", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await fixture(c, ["a", "b", "c"]);
      const k = [await palcoInterno(c, { lacrar: false, fx, semCad: true }), await palcoInterno(c, { lacrar: true, fx, semCad: true }), await palcoInterno(c, { lacrar: false, fx, semCad: true })];
      const ids = k.map((x) => x.m);
      const lote = (user: string, quais: string[]) => chama(c, user, `DELETE FROM public.modelos WHERE id = ANY($1::uuid[]) RETURNING id AS r`, [quais]);
      const nomeLac = await nomeDe(c, ids[1]);
      recusaExcluir(await lote(U.ed, ids), NOME_LACRA, nomeLac);
      for (const m of ids) expect(await existe(c, m)).toBe(true);
      // sem o lacrado no lote: passa (os 2 abertos)
      const r = await lote(U.ed, [ids[0], ids[2]]);
      expect(r.ok && r.rows.length).toBe(2);
      expect(await existe(c, ids[0])).toBe(false);
      expect(await existe(c, ids[1])).toBe(true);
      // reaberto, o lote que sobrou exclui
      await reabre(c, ids[1]);
      sucesso(await lote(U.ed, [ids[1]]));
      expect(await existe(c, ids[1])).toBe(false);
    });
  });

  for (const fam of ["pa", "pi"] as const) {
    it(`21) [${fam}] card do produto COMPRADO lacrado (com card) nao se exclui: o modelo_id do produto nao e zerado pela FK e a grade fica; aberto exclui (a FK zera o vinculo); reaberto exclui`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await baseComprado(c);
        const tab = fam === "pa" ? "produtos_acabados" : "produtos_importados";
        const modeloDoProduto = async (id: string) => semJwt(c, async () => (await um<{ m: string | null }>(c, `SELECT modelo_id AS m FROM public.${tab} WHERE id = $1`, [id])).m);
        const lac = await produtoComprado(c, fam, b);
        const ab = await produtoComprado(c, fam, b);
        await lacra(c, lac.modelo);
        const g0 = await gradeCard(c, lac.modelo);
        const nomeLac = await nomeDe(c, lac.modelo);
        recusaExcluir(await apaga(c, U.ed, lac.modelo), NOME_LACRA, nomeLac);
        expect(await modeloDoProduto(lac.id)).toBe(lac.modelo);
        expect(await existe(c, lac.modelo)).toBe(true);
        expect(await gradeCard(c, lac.modelo)).toEqual(g0);
        // controle: o card do produto ABERTO exclui e a FK solta o vinculo
        sucesso(await apaga(c, U.ed, ab.modelo));
        expect(await modeloDoProduto(ab.id)).toBeNull();
        // reaberto: exclui
        await reabre(c, lac.modelo);
        sucesso(await apaga(c, U.ed, lac.modelo));
        expect(await modeloDoProduto(lac.id)).toBeNull();
      });
    });
  }

  it("22) Acessorios (grade unica UN, sem tamanho): o card lacrado do produto de grupo Acessorios tambem nao se exclui", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await baseComprado(c, { acessorio: true });
      const ac = await produtoComprado(c, "pa", b, [10, 6], { UN: 1 });
      expect(Object.keys((await gradeCard(c, ac.modelo))[0]?.g ?? (await gradeCard(c, ac.modelo))[1]?.g ?? {})).toEqual(["UN"]);
      await lacra(c, ac.modelo);
      const nomeAc = await nomeDe(c, ac.modelo);
      recusaExcluir(await apaga(c, U.ed, ac.modelo), NOME_LACRA, nomeAc);
      expect(await existe(c, ac.modelo)).toBe(true);
    });
  });

  it("23) card criado por IMPORTACAO (importar_modelo_linha) e lacrado depois: nao se exclui; reaberto exclui", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const cat = (await baseComprado(c)).cat;
      const r = sucesso(await chama(c, U.ed, `SELECT public.importar_modelo_linha($1::jsonb, $2::jsonb, null::uuid, false) AS r`, [J({ nome: "LT importado lacrado", categoria_principal_id: cat }), J([{ variante_numero: 1, grades: { "38|P": 2, "40|M": 3 } }])]));
      const m = r.modelo_id as string;
      expect(r.acao).toBe("criado");
      await lacra(c, m);
      recusaExcluir(await apaga(c, U.ed, m), NOME_LACRA, "LT importado lacrado");
      expect(await existe(c, m)).toBe(true);
      await reabre(c, m);
      sucesso(await apaga(c, U.ed, m));
      expect(await existe(c, m)).toBe(false);
    });
  });

  it("24) card de OUTRA loja: pela API o usuario nem o alcanca (RLS tenant_delete: 0 linhas, o card fica); chamado por uma funcao DEFINER no nome do usuario (o criterio e auth.uid()), o comum recusa SEM nome nem card e o super admin recusa COM o nome de quem fechou", async () => {
    await withTx(async (c) => {
      const outra = await aplica(c);
      const alheio = await semJwt(c, async () =>
        (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem, status_planejamento, lacrado, lacrado_em, lacrado_por_nome) VALUES ($1, 'LT alheio', 'interno', 'planejado', true, now(), 'Fulano Alheio') RETURNING id`, [outra])).id,
      );
      // pela API (papel authenticated): a policy tenant_delete (tenant_id = get_user_tenant_id()) esconde a linha, ate do super admin
      for (const u of [U.ed, U.superAdm]) {
        const r = await apaga(c, u, alheio);
        expect(r.ok && r.rows.length).toBe(0);
      }
      expect(await existe(c, alheio)).toBe(true);
      // funcao DEFINER apagando no nome do usuario (dono da funcao, sem RLS; claims do usuario): e para isto que o gatilho tem o ramo de outra loja
      const comoDefiner = async (user: string): Promise<Res> => {
        await c.query("SAVEPOINT lt_def");
        try {
          await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, role: "authenticated" })]);
          const r = await c.query(`DELETE FROM public.modelos WHERE id = $1 RETURNING id AS r`, [alheio]);
          await c.query("RELEASE SAVEPOINT lt_def");
          return { ok: true, rows: r.rows };
        } catch (e) {
          await c.query("ROLLBACK TO SAVEPOINT lt_def");
          await c.query("RELEASE SAVEPOINT lt_def");
          const er = e as { code?: string; message?: string; detail?: string; hint?: string };
          return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? ""), detail: String(er.detail ?? ""), hint: String(er.hint ?? "") };
        } finally {
          await c.query("SELECT set_config('request.jwt.claims', '', true)");
        }
      };
      recusaExcluir(await comoDefiner(U.ed), "", ""); // comum de outra loja: recusa fechada, sem nome de pessoa nem de card
      recusaExcluir(await comoDefiner(U.superAdm), "Fulano Alheio", "LT alheio");
      expect(await existe(c, alheio)).toBe(true);
    });
  });

  it("25) ORDEM com a trava da Integracao: card lacrado E integravel = sai primeiro o lacrado_card_excluir (nome do gatilho aab < zz); reaberto, sai integracao_travado: excluir; voltando a integracao, exclui", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await fixture(c, ["a", "b", "c"]);
      const lc = await palcoInterno(c, { lacrar: true, fx, semCad: true });
      await semJwt(c, async () => c.query(`INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado, campos) VALUES ($1, $2, 'integravel', ARRAY['nome'])`, [T, lc.m]));
      const nomeLc = await nomeDe(c, lc.m);
      recusaExcluir(await apaga(c, U.ed, lc.m), NOME_LACRA, nomeLc);
      await reabre(c, lc.m);
      const e = erro(await apaga(c, U.ed, lc.m));
      expect({ code: e.code, msg: e.msg }).toEqual({ code: "42501", msg: "integracao_travado: excluir" });
      await semJwt(c, async () => c.query(`DELETE FROM public.integracao_produtos WHERE modelo_id = $1`, [lc.m]));
      sucesso(await apaga(c, U.ed, lc.m));
      expect(await existe(c, lc.m)).toBe(false);
    });
  });

  it("26) reset_loja (super admin) NAO e barrado por card lacrado: o wipe roda com session_replication_role = replica e o card some", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fx = await fixture(c, ["a", "b", "c"]);
      const lc = await palcoInterno(c, { lacrar: true, fx, semCad: true });
      // super admin de verdade (USER_TESTE do harness) apaga a loja de teste inteira; tudo dentro da txn revertida
      await comoUsuario(c);
      await c.query("SELECT public.reset_loja($1)", [T]);
      expect(await existe(c, lc.m)).toBe(false);
    });
  });
});
