// Lacrado — o produto COMPRADO (Acabado e Importado) de card LACRADO nao se exclui pela tela dele (migration 20261231510000, item D: gatilho BEFORE DELETE
// `trg_aab_lacrado_produto_excluir` em produtos_acabados e produtos_importados, funcao DEFINER `fn_lacrado_produto_excluir`). Achado no teste de navegador do 64o deploy
// (S3): o card ja era protegido (`trg_aab_lacrado_card_excluir`, 480000); a exclusao pela tela do produto (`excluir_produto_acabado/importado` -> `_excluir_produto_*_core` ->
// `DELETE FROM produtos_*`) nao consultava o lacre. Regra do dono: produto fechado nao se exclui sem reabrir, nem pelo super admin.
//
// O buraco e REPRODUZIDO aqui (caso 1, "estado antigo" = a 510000 sem o item D: a MESMA ida menos a funcao nova e os 2 gatilhos novos, com as 8 funcoes antigas conferidas por md5):
// la o produto lacrado exclui. Com a ida de hoje (o resto dos casos) a exclusao e recusada com o MESMO erro do card — 42501 `lacrado_card_excluir`, DETAIL = quem lacrou, HINT = nome
// do produto —, que a tela ja traduz (`textoRecusaLacradoDoProduto`).
//
// Tudo na copia local, em transacao revertida (mig-txn: sem BEGIN/COMMIT, nunca \i). A corrida com `fechar_lacrado` em 2 conexoes esta em `lacrado-corrida-excluir.test.ts`.
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import type { Client as PgClient } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, dbUrl, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { aplicaLacrado, desfazE2_740DoLacradoSePreciso, lacrado500PorBaixo, lacradoViva, lacradoExcluirProdutoViva, CHAVE_FECHAR_LACRADO, LACRADO_ARQ } from "./lacrado-helpers";
import { comVinculoDireto } from "./seg-b-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const NOME_LACRA = "Lacrador Excluir";
const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
type Fam = "pa" | "pi";
const FAMS: Fam[] = ["pa", "pi"];

/** md5 da funcao nova (DEPOIS) e do passa-direto (NEUTRO): os mesmos da guarda da migration e do _down. */
const MD5_NOVA = "cf18e6300f554cd8ddb96b5547bb23bc";
const MD5_NEUTRA = "d84f182ef564bdbb62c16d59d1df5249";
/** As 8 funcoes que a 510000 ja tinha ANTES do item D (md5 DEPOIS = o texto aprovado da ida antiga). O item D nao toca nenhuma. */
const MD5_ANTIGAS: Record<string, string> = {
  "public._lacrado_pedida_canon(jsonb)": "5220f525fe2eda04da7eb7369b0efb12",
  "public._lacrado_prop_canon(jsonb)": "c012936393439464c2cf3ed70f0bf70b",
  "public._lacrado_card_grade_canon(uuid)": "e51e12c49178453199b9e30cd022c8de",
  "public._lacrado_card_do_produto(text,uuid)": "b06c5f4e7b8ad2e9d99687cb9aa4005e",
  "public.fn_lacrado_oc_item()": "bbaadc0f2adb9300420e0699b2ff61a8",
  "public.fn_lacrado_produto()": "c10da222e1ac1b2ece6c3a526f289693",
  "public.fn_lacrado_variantes_antes()": "584d672e1d202e2c92197141134462ac",
  "public.fn_lacrado_variantes_depois()": "63aa0e08289361fae00d5b12ef9e391a",
};
const TRG_NOVO = "trg_aab_lacrado_produto_excluir";

const U = {
  ed: "0c0c0c0c-0000-4000-8000-0000000d0001", // COMUM: edita Produto Acabado/Importado e OC; NAO tem a chave do lacrado
  lacra: "0c0c0c0c-0000-4000-8000-0000000d0002", // COMUM: so Planejamento + a chave `fechar_lacrado` (fecha/reabre)
  edLacra: "0c0c0c0c-0000-4000-8000-0000000d0003", // COMUM: edita os produtos E tem a chave do lacrado
  superAdm: "0c0c0c0c-0000-4000-8000-0000000d0004", // super admin (o gatilho olha auth.uid(): super admin TAMBEM e barrado)
  outraLoja: "0c0c0c0c-0000-4000-8000-0000000d0005", // usuario COMUM de OUTRA loja
};
const PAGINAS_ED = [
  "criacao_planejamento", "criacao_desenvolvimento", "criacao_plan_tecido", "criacao_produto_acabado", "criacao_produto_importado",
  "entrada_oc_p_acabado", "entrada_oc_p_importado", "producao_cq", "producao_terceirizados", "producao_direcionamento", "exportar_dados", "importar",
];
const F = {
  pa: { prod: "produtos_acabados", vari: "produto_acabado_variantes", vcol: "produto_acabado_id", fk: "produto_acabado_id", exclui: "excluir_produto_acabado", limpa: "limpar_produto_acabado" },
  pi: { prod: "produtos_importados", vari: "produto_importado_variantes", vcol: "produto_importado_id", fk: "produto_importado_id", exclui: "excluir_produto_importado", limpa: "limpar_produto_importado" },
} as const;
const PROP = { "38|P": 1, "40|M": 1 };
const ETAPAS_PI = [{ ordem: 1, rotulo: "Mercadoria", base: "mercadoria", percentual: 100, cotacao: 0.8 }];

async function semeia(c: PgClient, outraLoja: string): Promise<void> {
  await semJwt(c, async () => {
    for (const [k, id] of Object.entries(U)) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome`,
        [id, k === "outraLoja" ? outraLoja : T, `${id}@teste`, k === "lacra" ? NOME_LACRA : `LX ${k}`],
      );
    }
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'super_admin'::app_role) ON CONFLICT DO NOTHING`, [U.superAdm]);
    const perm = async (u: string, tenant: string, pagina: string) =>
      c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)
         ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver = true, pode_editar = true`,
        [u, tenant, pagina],
      );
    for (const p of PAGINAS_ED) {
      await perm(U.ed, T, p);
      await perm(U.edLacra, T, p);
    }
    await perm(U.lacra, T, "criacao_planejamento");
    await perm(U.lacra, T, CHAVE_FECHAR_LACRADO);
    await perm(U.edLacra, T, CHAVE_FECHAR_LACRADO);
    await perm(U.superAdm, T, "criacao_planejamento");
    await perm(U.outraLoja, outraLoja, "criacao_planejamento");
    await c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"])]);
    for (const mod of ["criacao", "entrada_saida", "producao", "otb", "produto_acabado", "produto_importado"]) {
      await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, mod]);
    }
  });
}

/** Aplica a frente inteira (469000..510000, com o item D) NESTA txn (reaplica a 510000 se o banco so tem a antiga) e semeia os usuarios. Devolve uma outra loja. */
async function aplica(c: PgClient): Promise<string> {
  await aplicaLacrado(c);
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

/**
 * O estado ANTIGO da 510000 (sem o item D): a ida de hoje MENOS a funcao nova e os 2 gatilhos novos. As 8 funcoes e os 8 gatilhos de antes ficam byte a byte como estao (conferido por md5 no caso 1),
 * entao isto e exatamente o que um banco com a 510000 antiga tem. DROP TRIGGER aqui e so em transacao revertida da copia local.
 */
async function aplicaEstadoAntigo(c: PgClient): Promise<string> {
  const outra = await aplica(c);
  for (const f of FAMS) await c.query(`DROP TRIGGER ${TRG_NOVO} ON public.${F[f].prod}`);
  await c.query("DROP FUNCTION public.fn_lacrado_produto_excluir()");
  await c.query("SET LOCAL lock_timeout = '3s'");
  expect(await lacradoExcluirProdutoViva(c)).toBe(false);
  expect(await lacradoViva(c, "510000")).toBe(true);
  return outra;
}

type Res = { ok: true; rows: any[] } | { ok: false; code: string; msg: string; detail: string; hint: string };
/** Chama como o PAPEL authenticated com o JWT do usuario (sem JWT se `user` e null); erro volta ao savepoint. */
async function chama(c: PgClient, user: string | null, sql: string, params: unknown[] = []): Promise<Res> {
  await c.query("SAVEPOINT lx_chama");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("SET CONSTRAINTS ALL IMMEDIATE");
    await c.query("SET CONSTRAINTS ALL DEFERRED");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT lx_chama");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT lx_chama");
    await c.query("RESET ROLE");
    await c.query("SET CONSTRAINTS ALL DEFERRED");
    await c.query("RELEASE SAVEPOINT lx_chama");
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
/** A recusa do lacre: 42501 `lacrado_card_excluir`, DETAIL = quem lacrou, HINT = nome do produto (os mesmos campos do gatilho do card). */
function lacreRecusa(r: Res, produto: string, quem: string = NOME_LACRA): void {
  const e = erro(r);
  expect({ code: e.code, msg: e.msg, detail: e.detail, hint: e.hint }).toEqual({ code: "42501", msg: "lacrado_card_excluir", detail: quem, hint: produto });
}

// ───────────────────────────────────────────── palco ─────────────────────────────────────────────
type Base = { sfx: string; grupo: string; cat: string; emp: string; cor: string[]; seq: { n: number } };
async function base(c: PgClient): Promise<Base> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const sfx = Math.random().toString(36).slice(2, 8);
    return {
      sfx,
      grupo: await id(`INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `Vestuario LX ${sfx}`]),
      cat: await id(`INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `Vestido LX ${sfx}`]),
      emp: await id(`INSERT INTO public.empresas (tenant_id, nome_fantasia, tipo) VALUES ($1, $2, 'material') RETURNING id`, [T, `Fornecedor LX ${sfx}`]),
      cor: [
        await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `LX cor A ${sfx}`]),
        await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `LX cor B ${sfx}`]),
      ],
      seq: { n: 0 },
    };
  });
}
type Prod = { id: string; modelo: string | null; nome: string; fam: Fam };
/** Produto comprado ELEGIVEL a pedido (2 cores, 1:1). `card: false` = produto SEM card. */
async function criaProduto(c: PgClient, fam: Fam, b: Base, o: { card?: boolean } = {}): Promise<Prod> {
  const nome = `Prod LX ${++b.seq.n} ${b.sfx}`;
  const qtds = [10, 6];
  const variantes = qtds.map((q, i) => ({ ordem: i, peso: 1, qtd: q, cor_id: b.cor[i], cor_apelido_id: null }));
  const dados0 = { nome, grupo_id: b.grupo, categoria_id: b.cat, empresa_id: b.emp, qtd_total: 16, grade_proporcao: PROP };
  let id: string;
  if (fam === "pa") {
    id = sucesso(await chama(c, U.ed, `SELECT public.salvar_produto_acabado(null, $1::jsonb, $2::jsonb) AS r`, [J({ ...dados0, valor_unitario: 20 }), J(variantes)]));
  } else {
    const dados = { ...dados0, valor_unitario_m1: 20, peso_kg: 1, transporte_m2: 2, desconto_pct: 0, moeda_compra: "RMB", moeda_intermediaria: "USD", cotacao_ref: 1, cotacao_final: 0.8 };
    id = sucesso(await chama(c, U.ed, `SELECT public.salvar_produto_importado(null, $1::jsonb, $2::jsonb, $3::jsonb) AS r`, [J(dados), J(variantes), J(ETAPAS_PI)]));
  }
  let modelo: string | null = null;
  if (o.card !== false) {
    sucesso(await chama(c, U.ed, `SELECT public.${fam === "pa" ? "criar_card_produto_acabado" : "criar_card_produto_importado"}($1::uuid) AS r`, [id]));
    modelo = await semJwt(c, async () => (await um<{ m: string | null }>(c, `SELECT modelo_id AS m FROM public.${F[fam].prod} WHERE id = $1`, [id])).m);
  }
  return { id, modelo, nome, fam };
}
const revDe = async (c: PgClient, m: string) => semJwt(c, async () => (await um<{ rev: number }>(c, `SELECT rev FROM public.modelos WHERE id = $1`, [m])).rev);
const lacradoDe = async (c: PgClient, m: string) => semJwt(c, async () => (await um<{ lacrado: boolean }>(c, `SELECT lacrado FROM public.modelos WHERE id = $1`, [m])).lacrado);
async function lacra(c: PgClient, p: Prod): Promise<void> {
  sucesso(await chama(c, U.lacra, `SELECT public.fechar_lacrado($1::uuid, $2::integer) AS r`, [p.modelo, await revDe(c, p.modelo!)]));
  expect(await lacradoDe(c, p.modelo!)).toBe(true);
}
async function reabre(c: PgClient, p: Prod): Promise<void> {
  sucesso(await chama(c, U.lacra, `SELECT public.reabrir_lacrado($1::uuid) AS r`, [p.modelo]));
  expect(await lacradoDe(c, p.modelo!)).toBe(false);
}
const exclui = (c: PgClient, user: string | null, p: Prod): Promise<Res> => chama(c, user, `SELECT public.${F[p.fam].exclui}($1::uuid) AS r`, [p.id]);
const existeProd = async (c: PgClient, p: Prod): Promise<boolean> =>
  semJwt(c, async () => (await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.${F[p.fam].prod} WHERE id = $1`, [p.id])).n === "1");
const existeCard = async (c: PgClient, m: string | null): Promise<boolean> =>
  semJwt(c, async () => (await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.modelos WHERE id = $1`, [m])).n === "1");
const nVariantes = async (c: PgClient, p: Prod): Promise<number> =>
  semJwt(c, async () => Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.${F[p.fam].vari} WHERE ${F[p.fam].vcol} = $1`, [p.id])).n));
async function fazerPedido(c: PgClient, fam: Fam, b: Base, prods: Prod[]): Promise<string> {
  const ped: Record<string, unknown> = { empresa_id: b.emp, data_pedido: "2026-02-01", data_prevista: "2026-03-01", prazo_pagamento: "30", produto_ids: prods.map((p) => p.id) };
  if (fam === "pi") Object.assign(ped, { moeda_compra: "RMB", moeda_intermediaria: "USD" });
  const r = sucesso(await chama(c, U.ed, `SELECT public.${fam === "pa" ? "fazer_pedido_p_acabado" : "fazer_pedido_importado"}($1::jsonb) AS r`, [J([ped])]));
  return r[0].oc_id as string;
}
const md5De = async (c: PgClient, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m`, [sig])).m;

const descreve = describe.skipIf(!RODA);
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
descreve("Lacrado — produto comprado de card lacrado nao se exclui (510000, item D) - banco", () => {
  // ───────────────────────────────────────────── 1. o buraco (estado antigo) ─────────────────────────────────────────────
  for (const fam of FAMS) {
    it(`1) [${fam}] O BURACO: na 510000 SEM o item D (estado antigo, 8 funcoes conferidas por md5) o produto de card LACRADO e sem OC e EXCLUIDO pela RPC da tela dele; a ida de hoje fecha`, async () => {
      await withTx(async (c) => {
        await aplicaEstadoAntigo(c);
        // o estado antigo e mesmo o da ida antiga: as 8 funcoes no md5 aprovado, os 8 gatilhos no lugar, nenhum gatilho de exclusao do produto
        for (const [sig, md5] of Object.entries(MD5_ANTIGAS)) expect(await md5De(c, sig), sig).toBe(md5);
        expect(await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_trigger WHERE NOT tgisinternal AND tgname = $1`, [TRG_NOVO])).toEqual({ n: "0" });
        const b = await base(c);
        const p = await criaProduto(c, fam, b);
        await lacra(c, p);
        // o buraco: nenhuma recusa, o produto some com o card lacrado
        sucesso(await exclui(c, U.ed, p));
        expect(await existeProd(c, p)).toBe(false);
      });
    });
  }

  // ───────────────────────────────────────────── 2. RPCs de exclusao: comum, com a chave, super admin ─────────────────────────────────────────────
  for (const fam of FAMS) {
    it(`2) [${fam}] produto de card lacrado sem OC: comum, comum COM a chave do lacrado e super admin = 42501 lacrado_card_excluir (DETAIL quem lacrou, HINT o produto); produto, variantes e card ficam`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await base(c);
        const p = await criaProduto(c, fam, b);
        const outro = await criaProduto(c, fam, b); // controle: o produto de OUTRO card aberto exclui
        const v0 = await nVariantes(c, p);
        expect(v0).toBe(2);
        await lacra(c, p);
        for (const u of [U.ed, U.edLacra, U.superAdm]) {
          lacreRecusa(await exclui(c, u, p), p.nome);
          expect(await existeProd(c, p), `produto some para ${u}`).toBe(true);
          expect(await nVariantes(c, p)).toBe(v0);
          expect(await existeCard(c, p.modelo)).toBe(true);
          expect(await lacradoDe(c, p.modelo!)).toBe(true);
        }
        sucesso(await exclui(c, U.ed, outro)); // card aberto: exclui
        expect(await existeProd(c, outro)).toBe(false);
      });
    });
  }

  // ───────────────────────────────────────────── 3. sem card, aberto, reaberto ─────────────────────────────────────────────
  for (const fam of FAMS) {
    it(`3) [${fam}] produto SEM card exclui; card ABERTO exclui; fechado recusa; REABERTO volta a excluir; fechado de novo recusa de novo`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await base(c);
        const semCard = await criaProduto(c, fam, b, { card: false });
        expect(semCard.modelo).toBeNull();
        sucesso(await exclui(c, U.ed, semCard));
        expect(await existeProd(c, semCard)).toBe(false);

        const aberto = await criaProduto(c, fam, b);
        sucesso(await exclui(c, U.ed, aberto));
        expect(await existeProd(c, aberto)).toBe(false);

        const ciclo = await criaProduto(c, fam, b);
        await lacra(c, ciclo);
        lacreRecusa(await exclui(c, U.ed, ciclo), ciclo.nome);
        await reabre(c, ciclo);
        // aberto de novo: o gatilho enxerga o card na hora (nao ha cache); a exclusao de um produto reaberto e a do aberto
        await lacra(c, ciclo);
        lacreRecusa(await exclui(c, U.superAdm, ciclo), ciclo.nome);
        await reabre(c, ciclo);
        sucesso(await exclui(c, U.ed, ciclo));
        expect(await existeProd(c, ciclo)).toBe(false);
      });
    });
  }

  // ───────────────────────────────────────────── 4. com OC, Integracao, lacrado antigo ─────────────────────────────────────────────
  for (const fam of FAMS) {
    it(`4) [${fam}] produto lacrado COM OC segue pedindo para desvincular a OC (a checagem de antes vem primeiro); lacrado ANTIGO (sem nome de quem fechou) recusa com DETAIL vazio; lacre vem ANTES da trava da Integracao`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await base(c);
        const comOc = await criaProduto(c, fam, b);
        await fazerPedido(c, fam, b, [comOc]);
        await lacra(c, comOc);
        const e = erro(await exclui(c, U.ed, comOc));
        expect(e.msg).toMatch(/Desvincule a OC/);
        expect(await existeProd(c, comOc)).toBe(true);

        const antigo = await criaProduto(c, fam, b);
        await lacra(c, antigo);
        await semJwt(c, async () => c.query(`UPDATE public.modelos SET lacrado_por_nome = NULL WHERE id = $1`, [antigo.modelo]));
        lacreRecusa(await exclui(c, U.ed, antigo), antigo.nome, "");

        // Integracao: card lacrado E integravel = sai o lacre (nome do gatilho aab < zz); reaberto, sai integracao_travado: excluir; sem a integracao exclui
        const integ = await criaProduto(c, fam, b);
        await lacra(c, integ);
        await semJwt(c, async () => c.query(`INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado, campos) VALUES ($1, $2, 'integravel', ARRAY['nome'])`, [T, integ.modelo]));
        lacreRecusa(await exclui(c, U.ed, integ), integ.nome);
        await reabre(c, integ);
        const ei = erro(await exclui(c, U.ed, integ));
        expect({ code: ei.code, msg: ei.msg }).toEqual({ code: "42501", msg: "integracao_travado: excluir" });
        await semJwt(c, async () => c.query(`DELETE FROM public.integracao_produtos WHERE modelo_id = $1`, [integ.modelo]));
        sucesso(await exclui(c, U.ed, integ));
        expect(await existeProd(c, integ)).toBe(false);
      });
    });
  }

  // ───────────────────────────────────────────── 5. outra loja, sem JWT ─────────────────────────────────────────────
  for (const fam of FAMS) {
    it(`5) [${fam}] usuario de OUTRA loja nunca ve nome de pessoa nem de produto (recusa fechada: DETAIL e HINT vazios); super admin ve; sem JWT (migration, psql, service_role) o DELETE passa`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await base(c);
        const p = await criaProduto(c, fam, b);
        await lacra(c, p);
        // pela API o usuario de outra loja nem alcanca o produto (o wrapper responde nao_encontrado); o ramo de "outra loja" do gatilho existe para quem chama por uma funcao DEFINER
        // no nome do usuario (o criterio e auth.uid(), que atravessa DEFINER): aqui o DELETE roda como o dono, com os claims do usuario
        const comoDefiner = async (user: string | null): Promise<Res> => {
          await c.query("SAVEPOINT lx_def");
          try {
            await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
            const r = await c.query(`DELETE FROM public.${F[fam].prod} WHERE id = $1 RETURNING id AS r`, [p.id]);
            await c.query("RELEASE SAVEPOINT lx_def");
            return { ok: true, rows: r.rows };
          } catch (e) {
            await c.query("ROLLBACK TO SAVEPOINT lx_def");
            await c.query("RELEASE SAVEPOINT lx_def");
            const er = e as { code?: string; message?: string; detail?: string; hint?: string };
            return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? ""), detail: String(er.detail ?? ""), hint: String(er.hint ?? "") };
          } finally {
            await c.query("SELECT set_config('request.jwt.claims', '', true)");
          }
        };
        lacreRecusa(await comoDefiner(U.outraLoja), "", "");
        lacreRecusa(await comoDefiner(U.superAdm), p.nome);
        lacreRecusa(await comoDefiner(U.ed), p.nome);
        expect(await existeProd(c, p)).toBe(true);
        // sem claims: passa (e o card e o resto ficam como estao: o DELETE e so do produto)
        const r = await comoDefiner(null);
        expect(r.ok).toBe(true);
        expect(await existeProd(c, p)).toBe(false);
      });
    });
  }

  // ───────────────────────────────────────────── 6. os outros caminhos (ja fechados; o item D nao os muda) ─────────────────────────────────────────────
  for (const fam of FAMS) {
    it(`6) [${fam}] outros caminhos de tirar o produto lacrado: limpar o produto (ja tem card), desligar/trocar o card pelo UPDATE direto e excluir o CARD seguem recusados; nada some`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await base(c);
        const p = await criaProduto(c, fam, b);
        await lacra(c, p);
        const el = erro(await chama(c, U.ed, `SELECT public.${F[fam].limpa}($1::uuid) AS r`, [p.id]));
        expect(el.msg).toMatch(/card/i);
        // a porta direta do cliente em produtos_* era o UPDATE de mix_id/modelo_id (hoje so o de mix_id: o de modelo_id a chave 999890 fechou): soltar o card lacrado = lacrado_grade_travada
        // com a chave 999890 viva o UPDATE de modelo_id da 42501 (privilegio); aqui o que se prova e o GATILHO do lacre, a 2a barreira: devolve o GRANT so nesta txn
        await comVinculoDireto(c);
        const eu = erro(await chama(c, U.ed, `UPDATE public.${F[fam].prod} SET modelo_id = NULL WHERE id = $1 RETURNING id AS r`, [p.id]));
        expect({ code: eu.code, msg: eu.msg }).toEqual({ code: "42501", msg: "lacrado_grade_travada" });
        // apagar o card (lacrado) pela API
        const ec = erro(await chama(c, U.ed, `DELETE FROM public.modelos WHERE id = $1 RETURNING id AS r`, [p.modelo]));
        expect({ code: ec.code, msg: ec.msg, detail: ec.detail }).toEqual({ code: "42501", msg: "lacrado_card_excluir", detail: NOME_LACRA });
        // DELETE direto em produtos_*: o cliente nao tem o privilegio (a porta nao existe)
        const ed = erro(await chama(c, U.superAdm, `DELETE FROM public.${F[fam].prod} WHERE id = $1 RETURNING id AS r`, [p.id]));
        expect(ed.code).toBe("42501");
        expect(await existeProd(c, p)).toBe(true);
        expect(await existeCard(c, p.modelo)).toBe(true);
        expect(await nVariantes(c, p)).toBe(2);
      });
    });
  }

  // ───────────────────────────────────────────── 7. wipe da loja ─────────────────────────────────────────────
  it("7) reset_loja (super admin) NAO e barrado por produto de card lacrado: o wipe roda com session_replication_role = replica (nao dispara gatilho de usuario) e o produto e o card somem", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const pa = await criaProduto(c, "pa", b);
      const pi = await criaProduto(c, "pi", b);
      await lacra(c, pa);
      await lacra(c, pi);
      await comoUsuario(c); // super admin de verdade (USER_TESTE) apaga a Loja Teste inteira; tudo dentro da txn revertida
      await c.query("SELECT public.reset_loja($1)", [T]);
      expect(await existeProd(c, pa)).toBe(false);
      expect(await existeProd(c, pi)).toBe(false);
      expect(await existeCard(c, pa.modelo)).toBe(false);
      expect(await existeCard(c, pi.modelo)).toBe(false);
    });
  });

  // ───────────────────────────────────────────── 8. registro ─────────────────────────────────────────────
  it("8) registro: 1 assinatura DEFINER com search_path=public e sem EXECUTE para anon/authenticated/PUBLIC, no md5 da guarda; 2 gatilhos BEFORE DELETE por linha, ligados, antes do gatilho da Integracao", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const oid = (await um<{ o: number | null }>(c, `SELECT to_regprocedure('public.fn_lacrado_produto_excluir()')::oid AS o`)).o;
      expect(oid).not.toBeNull();
      const r = (
        await c.query(
          `SELECT p.provolatile AS vol, p.prosecdef AS def, p.proconfig AS cfg, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE x.grantee = 0) AS pub,
                  (SELECT count(*) FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND q.proname = 'fn_lacrado_produto_excluir') AS n,
                  md5(pg_get_functiondef(p.oid)) AS md5
             FROM pg_proc p WHERE p.oid = $1::oid`,
          [oid],
        )
      ).rows[0];
      expect({ vol: r.vol, def: r.def, cfg: r.cfg, anon: r.anon, auth: r.auth, pub: r.pub, n: Number(r.n), md5: r.md5 }).toEqual({ vol: "v", def: true, cfg: ["search_path=public"], anon: false, auth: false, pub: false, n: 1, md5: MD5_NOVA });
      // o texto cita a recusa e a leitura com a trava do card, e nao cita outras funcoes da frente (as guardas dos _down_drop antigos varrem o prosrc)
      const src = (await um<{ s: string }>(c, `SELECT prosrc AS s FROM pg_proc WHERE oid = $1::oid`, [oid])).s;
      expect(src).toMatch(/_lacrado_card\(OLD\.modelo_id\)/);
      expect(src).toMatch(/lacrado_card_excluir/);
      expect(src).not.toMatch(/lacrado_grade_travada|lacrado_pedido_travado|fn_lacrado_grade|fechar_lacrado|reset_loja|excluir_loja/);
      const trg = (
        await c.query(
          `SELECT c.relname AS t, g.tgname AS n, g.tgtype AS ty, g.tgenabled AS en, g.tgdeferrable AS dfr, f.proname AS fn, g.tgnargs AS nargs
             FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid JOIN pg_proc f ON f.oid = g.tgfoid
            WHERE NOT g.tgisinternal AND g.tgname = $1 ORDER BY 1`,
          [TRG_NOVO],
        )
      ).rows;
      expect(trg.map((x) => `${x.t}|${x.fn}|${x.ty}|${x.en}|${x.dfr}|${x.nargs}`)).toEqual([
        "produtos_acabados|fn_lacrado_produto_excluir|11|O|false|0",
        "produtos_importados|fn_lacrado_produto_excluir|11|O|false|0",
      ]);
      // a ordem dos BEFORE DELETE por linha: o lacre (aab) sai antes do gatilho da Integracao (zz)
      for (const f of FAMS) {
        const ordem = (
          await c.query(
            `SELECT g.tgname FROM pg_trigger g WHERE g.tgrelid = $1::regclass AND NOT g.tgisinternal AND (g.tgtype & 1) = 1 AND (g.tgtype & 2) = 2 AND (g.tgtype & 8) = 8 ORDER BY g.tgname`,
            [`public.${F[f].prod}`],
          )
        ).rows.map((x) => x.tgname as string);
        expect(ordem[0]).toBe(TRG_NOVO);
        expect(ordem.indexOf(TRG_NOVO)).toBeLessThan(ordem.indexOf("trg_zz_integracao_trava"));
      }
      expect(await lacradoExcluirProdutoViva(c)).toBe(true);
    });
  });

  // ───────────────────────────────────────────── 9. reaplicacao sobre a 510000 antiga ─────────────────────────────────────────────
  it("9) reaplicar a ida sobre a 510000 ANTIGA so ACRESCENTA o que falta (a funcao nova e os 2 gatilhos): as 8 funcoes no mesmo md5, os 8 gatilhos antigos com o mesmo oid; reaplicar de novo e no-op", async () => {
    await withTx(async (c) => {
      await aplicaEstadoAntigo(c);
      const oidsDosGatilhos = async (): Promise<string[]> =>
        (
          await c.query(
            `SELECT c.relname || '|' || g.tgname || '|' || g.oid::text AS k
               FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid
              WHERE NOT g.tgisinternal AND (g.tgname LIKE 'trg\\_aab\\_lacrado\\_%' OR g.tgname LIKE 'trg\\_zy\\_lacrado\\_%') AND g.tgname <> $1 AND c.relname <> 'modelos' AND c.relname <> 'modelo_grades' ORDER BY 1`,
            [TRG_NOVO],
          )
        ).rows.map((x) => x.k as string);
      const antes = await oidsDosGatilhos();
      expect(antes.length).toBe(8);
      await aplicarArquivo(c, LACRADO_ARQ["510000"].mig);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await lacradoExcluirProdutoViva(c)).toBe(true);
      expect(await md5De(c, "public.fn_lacrado_produto_excluir()")).toBe(MD5_NOVA);
      for (const [sig, md5] of Object.entries(MD5_ANTIGAS)) expect(await md5De(c, sig), sig).toBe(md5);
      expect(await oidsDosGatilhos()).toEqual(antes); // nenhum gatilho antigo foi recriado
      const novos = (await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_trigger WHERE NOT tgisinternal AND tgname = $1`, [TRG_NOVO])).n;
      expect(novos).toBe("2");
      const oidsNovos = (await c.query(`SELECT oid::text AS o FROM pg_trigger WHERE NOT tgisinternal AND tgname = $1 ORDER BY 1`, [TRG_NOVO])).rows.map((x) => x.o as string);
      // reaplicar com tudo no lugar: nada muda (nem os gatilhos novos sao recriados)
      await aplicarArquivo(c, LACRADO_ARQ["510000"].mig);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await oidsDosGatilhos()).toEqual(antes);
      expect((await c.query(`SELECT oid::text AS o FROM pg_trigger WHERE NOT tgisinternal AND tgname = $1 ORDER BY 1`, [TRG_NOVO])).rows.map((x) => x.o as string)).toEqual(oidsNovos);
      // e agora recusa
      const b = await base(c);
      for (const fam of FAMS) {
        const p = await criaProduto(c, fam, b);
        await lacra(c, p);
        lacreRecusa(await exclui(c, U.ed, p), p.nome);
      }
    });
  });

  it("10) travas da reaplicacao sobre a 510000 antiga (diferenca de pg_locks): SHARE ROW EXCLUSIVE so em produtos_acabados e produtos_importados; nada em auth/storage/realtime; nenhum AccessExclusive novo", async (ctx) => {
    await withTx(async (c) => {
      // Parte do banco SEM aplicar o item D nesta txn (senao o SHARE ROW EXCLUSIVE ja estaria na conta do "antes"): a frente ate a 500000; a 510000 tem de ja estar viva (banco com a ida antiga).
      await aplicaLacrado(c, "500000");
      if (!(await lacradoViva(c, "510000"))) return ctx.skip("a 510000 nao esta viva na copia: nao ha 'ida antiga' para medir a reaplicacao");
      if (await lacradoExcluirProdutoViva(c)) {
        // banco que ja tem o item D: tira so o D (DROP TRIGGER = AccessExclusive, outro modo de trava; o SHARE ROW EXCLUSIVE da reaplicacao continua novo)
        for (const f of FAMS) await c.query(`DROP TRIGGER ${TRG_NOVO} ON public.${F[f].prod}`);
        await c.query("DROP FUNCTION public.fn_lacrado_produto_excluir()");
      }
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await lacradoExcluirProdutoViva(c)).toBe(false);
      const pid = (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
      type Trava = { rel: string | null; nsp: string | null; mode: string };
      const obs = new Client({ connectionString: dbUrl()!, ssl: false });
      await obs.connect();
      const travas = async (): Promise<Trava[]> =>
        (
          await obs.query(
            `SELECT c.relname AS rel, n.nspname AS nsp, l.mode FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation LEFT JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE l.pid = $1 AND l.granted AND l.locktype = 'relation'`,
            [pid],
          )
        ).rows;
      const chave = (t: Trava) => `${t.nsp}.${t.rel}|${t.mode}`;
      let novas: Trava[] = [];
      try {
        const antes = new Set((await travas()).map(chave));
        await aplicarArquivo(c, LACRADO_ARQ["510000"].mig);
        novas = (await travas()).filter((t) => !antes.has(chave(t)));
      } finally {
        await obs.end();
        await c.query("SET LOCAL lock_timeout = '3s'");
      }
      expect(novas.filter((t) => /^(auth|storage|realtime|supabase_functions|graphql|vault)$/.test(t.nsp ?? ""))).toEqual([]);
      expect(novas.filter((t) => t.mode === "AccessExclusiveLock" && t.nsp === "public")).toEqual([]);
      const fortes = novas.filter((t) => t.nsp === "public" && t.mode === "ShareRowExclusiveLock" && !/_pkey$|_idx$|_key$|_fkey$/.test(t.rel ?? ""));
      expect(fortes.map((t) => t.rel).sort()).toEqual(["produtos_acabados", "produtos_importados"]);
    });
  });

  // ───────────────────────────────────────────── 11. ida -> volta -> ida ─────────────────────────────────────────────
  it("11) ida -> volta -> ida: o FREIO deixa a funcao PASSA-DIRETO (md5 neutro, devolve OLD: o DELETE acontece de verdade) e libera a exclusao; a ida de novo trava; _down_drop apaga funcao e gatilhos novos", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const p = await criaProduto(c, "pa", b);
      await lacra(c, p);
      lacreRecusa(await exclui(c, U.ed, p), p.nome);
      // FREIO: a funcao vira passa-direto; os gatilhos ficam, inertes
      await aplicarArquivo(c, LACRADO_ARQ["510000"].down);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await md5De(c, "public.fn_lacrado_produto_excluir()")).toBe(MD5_NEUTRA);
      expect(await lacradoExcluirProdutoViva(c)).toBe(false);
      expect(await lacradoViva(c, "510000")).toBe(false);
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_trigger WHERE NOT tgisinternal AND tgname = $1`, [TRG_NOVO])).n).toBe("2");
      // o passa-direto devolve OLD: o produto SAI de verdade (NEW e nulo em DELETE e cancelaria a exclusao em silencio)
      const r = await exclui(c, U.ed, p);
      sucesso(r);
      expect(await existeProd(c, p), "o neutro tem de devolver OLD, nao NEW").toBe(false);
      // FREIO idempotente
      await aplicarArquivo(c, LACRADO_ARQ["510000"].down);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await md5De(c, "public.fn_lacrado_produto_excluir()")).toBe(MD5_NEUTRA);
      // ida de novo (sobre o FREIO): volta a travar
      await aplicarArquivo(c, LACRADO_ARQ["510000"].mig);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await md5De(c, "public.fn_lacrado_produto_excluir()")).toBe(MD5_NOVA);
      expect(await lacradoExcluirProdutoViva(c)).toBe(true);
      const p2 = await criaProduto(c, "pi", b);
      await lacra(c, p2);
      lacreRecusa(await exclui(c, U.ed, p2), p2.nome);
      // o _down_drop sem o FREIO recusa e NADA muda
      await c.query("SAVEPOINT lx_dd");
      let recusou = "";
      try {
        await aplicarArquivo(c, LACRADO_ARQ["510000"].downDrop!);
      } catch (e) {
        recusou = String((e as { message?: string }).message ?? "");
      }
      await c.query("ROLLBACK TO SAVEPOINT lx_dd");
      expect(recusou).toMatch(/lacrado510_dd/);
      expect(await lacradoExcluirProdutoViva(c)).toBe(true);
      // FREIO + _down_drop: funcao e gatilhos do item D somem
      await aplicarArquivo(c, LACRADO_ARQ["510000"].down);
      await aplicarArquivo(c, LACRADO_ARQ["510000"].downDrop!);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'fn_lacrado_produto_excluir'`)).n).toBe("0");
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_trigger WHERE NOT tgisinternal AND tgname = $1`, [TRG_NOVO])).n).toBe("0");
      sucesso(await exclui(c, U.ed, p2)); // sem gatilho: exclui
      expect(await existeProd(c, p2)).toBe(false);
    });
  });

  it("13) o _down da 470000 RECUSA com SO o item D vivo: a guarda enxerga `lacrado_card_excluir` na funcao do gatilho trg_aab_lacrado_produto_excluir; LIFO (o FREIO da 510000 primeiro) libera", async () => {
    await withTx(async (c) => {
      await aplica(c);
      // Deploy E (d, 999740): a guarda do _down da 470000 confere `_reabrir_lacrado_core` ANTES da frase do item D e RECUSA o texto novo (md5 1f5ffa44, `lacrado470_down ... texto desconhecido`).
      // Ordem de volta do Deploy E (docs/regras/deploys-e-volta.md): a 999740_down sai ANTES da 470000_down; o teste de PALCO segue provando a guarda do item D, so que depois dela.
      await desfazE2_740DoLacradoSePreciso(c);
      const tenta = async (arq: string) => {
        await c.query("SAVEPOINT lx_470");
        try {
          await aplicarArquivo(c, arq);
          await c.query("RELEASE SAVEPOINT lx_470");
          return null;
        } catch (e) {
          await c.query("ROLLBACK TO SAVEPOINT lx_470");
          await c.query("RELEASE SAVEPOINT lx_470");
          return { code: String((e as { code?: string }).code), msg: String((e as Error).message) };
        }
      };
      // palco: tudo passa-direto MENOS a funcao do item D (480000 em FREIO; fn_lacrado_oc_item e fn_lacrado_produto trocadas por passa-direto)
      await c.query("SAVEPOINT lx_palco");
      await aplicarArquivo(c, LACRADO_ARQ["480000"].down);
      await c.query(`CREATE OR REPLACE FUNCTION public.fn_lacrado_produto() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $f$ BEGIN RETURN NEW; END; $f$`);
      await c.query(`CREATE OR REPLACE FUNCTION public.fn_lacrado_oc_item() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $f$ BEGIN RETURN COALESCE(NEW, OLD); END; $f$`);
      const viva = await um<{ so_card_excluir: boolean; sem_pedido: boolean; sem_grade: boolean }>(
        c,
        `SELECT (SELECT bool_or(p.prosrc LIKE '%lacrado_card_excluir%') FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE NOT t.tgisinternal AND t.tgname LIKE 'trg\\_aab\\_lacrado\\_%') AS so_card_excluir,
                NOT coalesce((SELECT bool_or(p.prosrc LIKE '%lacrado_pedido_travado%') FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE NOT t.tgisinternal AND t.tgname LIKE 'trg\\_aab\\_lacrado\\_%'), false) AS sem_pedido,
                NOT coalesce((SELECT bool_or(p.prosrc LIKE '%lacrado_grade_travada%') FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
                               WHERE NOT t.tgisinternal AND t.tgname LIKE 'trg\\_aab\\_lacrado\\_%' AND t.tgname <> 'trg_aab_lacrado_so_rpc'), false) AS sem_grade`,
      );
      expect(viva, "palco: so a exclusao do produto segue travando").toEqual({ so_card_excluir: true, sem_pedido: true, sem_grade: true });
      const e1 = await tenta(LACRADO_ARQ["470000"].down);
      expect(e1, "a guarda tem de enxergar fn_lacrado_produto_excluir").not.toBeNull();
      expect(e1!.code).toBe("P0001");
      // a guarda ANTIGA da 470000 acusa pela frase `lacrado_card_excluir` (o texto dela manda o FREIO da 480000, que ja foi dado; na ordem LIFO ninguem chega aqui, o FREIO da 510000 vem antes)
      expect(e1!.msg).toMatch(/^lacrado470_down: .*exclusao do card/);
      expect(await lacradoViva(c, "470000"), "nada mudou").toBe(true);
      await c.query("ROLLBACK TO SAVEPOINT lx_palco");
      await c.query("RELEASE SAVEPOINT lx_palco");
      // LIFO de verdade: o FREIO da 510000 (e o da 500000/480000) primeiro, depois o da 470000 passa
      await aplicarArquivo(c, LACRADO_ARQ["510000"].down);
      // Deploy C/D por cima da 500000 (`_exportar_produtos_core` em eece1ea5/c5b32435): o `_down` dela recusa o texto dos sucessores (certo: a volta deles sai antes, `deploys-e-volta.md`); aqui so interessa a 470000
      if (!(await lacrado500PorBaixo(c))) await aplicarArquivo(c, LACRADO_ARQ["500000"].down);
      await aplicarArquivo(c, LACRADO_ARQ["480000"].down);
      expect(await tenta(LACRADO_ARQ["470000"].down)).toBeNull();
      await c.query("SET LOCAL lock_timeout = '3s'");
    });
  });

  it("12) o FREIO sobre a 510000 ANTIGA (sem a funcao nova) nao quebra: as 4 funcoes antigas viram passa-direto e o resto fica; a ida de hoje depois traz a funcao nova", async () => {
    await withTx(async (c) => {
      await aplicaEstadoAntigo(c);
      await aplicarArquivo(c, LACRADO_ARQ["510000"].down);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await lacradoViva(c, "510000")).toBe(false);
      expect(await md5De(c, "public.fn_lacrado_produto_excluir()")).toBeNull();
      await aplicarArquivo(c, LACRADO_ARQ["510000"].mig);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await lacradoViva(c, "510000")).toBe(true);
      expect(await lacradoExcluirProdutoViva(c)).toBe(true);
      expect(await md5De(c, "public.fn_lacrado_produto_excluir()")).toBe(MD5_NOVA);
    });
  });
});
