// Lacrado (Task 2B, BANCO) — migration 20261231510000_lacrado_trava_pedido_oc (+ _down FREIO, _down_drop): com o card do produto COMPRADO (Acabado e Importado) lacrado, a grade PEDIDA
// dentro da OC não muda (nem a quantidade total); para mudar, reabre-se o lacrado. Continuam livres: recebida, defeito, recebimento, valores, status e a grade real. OC com vários
// produtos: só o item do produto lacrado trava. Plano docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md (Task 2B; D4, D6, D12, D13, D14, D15).
//
// MECANISMO sob teste (mesmo modelo simples da 480000: gatilhos DEFINER só com `auth.uid()`, auxiliares sem EXECUTE para o cliente):
//   • `trg_aab_lacrado_pedido` (BEFORE INSERT/UPDATE/DELETE por linha) em `ocs_p_acabado_itens` e `ocs_importado_itens` — `fn_lacrado_oc_item('pa'|'pi')`;
//   • `trg_aab_lacrado_produto` (BEFORE UPDATE) em `produtos_acabados`/`produtos_importados` — `fn_lacrado_produto()`: `qtd_total`, proporção da grade e o vínculo `modelo_id`;
//   • `trg_aab_lacrado_var_antes` (BEFORE) + `trg_zy_lacrado_var_depois` (CONSTRAINT TRIGGER AFTER, DEFERRABLE INITIALLY DEFERRED) em `produto_*_variantes`: retrato na 1ª
//     toque da transação e conferência no COMMIT (o Salvar do produto apaga e reinsere as variantes a cada gravação).
//
// COMMIT SIMULADO: os testes rodam várias chamadas numa transação só; o `chama` dá `SET CONSTRAINTS ALL IMMEDIATE` + `DEFERRED` DENTRO do JWT (o gatilho adiado lê `auth.uid()` na hora
// em que dispara) e antes de soltar o savepoint: falha no commit = a chamada inteira volta, como no COMMIT real do PostgREST.
//
// Usuário COMUM (`ed`) edita a OC e o produto e NÃO tem a chave do lacrado; só o `lacra` fecha/reabre. Tudo na cópia local, em transação revertida.
import { describe, it, expect } from "vitest";
import type { Client as PgClient } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicaLacrado, lacradoViva, CHAVE_FECHAR_LACRADO, LACRADO_ARQ } from "./lacrado-helpers";
import { itensEstado } from "./oc-itens-helpers";
import { comVinculoDireto, segbChaveViva } from "./seg-b-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const NOME_LACRA = "Lacrador Pedido";
const J = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
type Fam = "pa" | "pi";

const U = {
  ed: "0c0c0c0c-0000-4000-8000-0000000f0001", // COMUM: edita OC, Produto Acabado/Importado, Planejamento; NAO tem a chave do lacrado
  lacra: "0c0c0c0c-0000-4000-8000-0000000f0002", // COMUM: so a pagina Planejamento + a chave `fechar_lacrado`
  outraLoja: "0c0c0c0c-0000-4000-8000-0000000f0003", // usuario COMUM de OUTRA loja
};
const PAGINAS_ED = [
  "criacao_planejamento", "criacao_desenvolvimento", "criacao_plan_tecido", "criacao_produto_acabado", "criacao_produto_importado",
  "entrada_oc_p_acabado", "entrada_oc_p_importado", "producao_cq", "producao_terceirizados", "producao_direcionamento", "exportar_dados", "importar",
];

const F = {
  pa: { oc: "ocs_p_acabado", itens: "ocs_p_acabado_itens", pcol: "produto_acabado_id", prod: "produtos_acabados", vari: "produto_acabado_variantes", valor: "valor_unitario" },
  pi: { oc: "ocs_importado", itens: "ocs_importado_itens", pcol: "produto_importado_id", prod: "produtos_importados", vari: "produto_importado_variantes", valor: "valor_unitario_m1" },
} as const;
const FAMS: Fam[] = ["pa", "pi"];
const PROP = { "38|P": 1, "40|M": 1 };
const ETAPAS_PI = [{ ordem: 1, rotulo: "Mercadoria", base: "mercadoria", percentual: 100, cotacao: 0.8 }];

async function semeia(c: PgClient, outraLoja: string): Promise<void> {
  await semJwt(c, async () => {
    for (const [k, id] of Object.entries(U)) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome`,
        [id, k === "outraLoja" ? outraLoja : T, `${id}@teste`, k === "lacra" ? NOME_LACRA : `LP ${k}`],
      );
    }
    const perm = async (u: string, tenant: string, pagina: string) =>
      c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)
         ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver = true, pode_editar = true`,
        [u, tenant, pagina],
      );
    for (const p of PAGINAS_ED) await perm(U.ed, T, p);
    await perm(U.lacra, T, "criacao_planejamento");
    await perm(U.lacra, T, CHAVE_FECHAR_LACRADO);
    await perm(U.outraLoja, outraLoja, "criacao_planejamento");
    await c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"])]);
    for (const mod of ["criacao", "entrada_saida", "producao", "otb", "produto_acabado", "produto_importado"]) {
      await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, mod]);
    }
  });
}

/** Aplica a frente inteira (469000..510000) NESTA txn (no-op se viva) e semeia os usuarios. */
async function aplica(c: PgClient, ate: "480000" | "510000" = "510000"): Promise<string> {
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
/**
 * Chama como o PAPEL authenticated com o JWT do usuario. `commit` (padrao: sim) = COMMIT SIMULADO dentro do mesmo savepoint e do mesmo JWT: `SET CONSTRAINTS ALL IMMEDIATE`
 * dispara os gatilhos adiados (a conferencia das variantes) e `DEFERRED` volta ao modo normal. Erro (no corpo ou no commit simulado) = volta ao savepoint.
 */
async function chama(c: PgClient, user: string | null, sql: string, params: unknown[] = [], commit = true): Promise<Res> {
  await c.query("SAVEPOINT lp_chama");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    if (commit) {
      await c.query("SET CONSTRAINTS ALL IMMEDIATE");
      await c.query("SET CONSTRAINTS ALL DEFERRED");
    }
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT lp_chama");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT lp_chama");
    await c.query("RESET ROLE");
    await c.query("SET CONSTRAINTS ALL DEFERRED");
    await c.query("RELEASE SAVEPOINT lp_chama");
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
/** Recusa da PEDIDA: 42501 `lacrado_pedido_travado`, DETAIL = quem lacrou, HINT = nome do produto. */
function pedidoTravado(r: Res, produto: string, quem: string = NOME_LACRA): void {
  const e = erro(r);
  expect({ code: e.code, msg: e.msg, detail: e.detail, hint: e.hint }).toEqual({ code: "42501", msg: "lacrado_pedido_travado", detail: quem, hint: produto });
}
/** Pedido que nasceria DIFERENTE da grade lacrada: P0001 `lacrado_pedido_difere`. */
function pedidoDifere(r: Res, produto: string, quem: string = NOME_LACRA): void {
  const e = erro(r);
  expect({ code: e.code, msg: e.msg, detail: e.detail, hint: e.hint }).toEqual({ code: "P0001", msg: "lacrado_pedido_difere", detail: quem, hint: produto });
}
/** Recusa da grade/proporcao/quantidade do PRODUTO: 42501 `lacrado_grade_travada`, DETAIL = quem lacrou. */
function gradeTravada(r: Res, quem: string = NOME_LACRA): void {
  const e = erro(r);
  expect({ code: e.code, msg: e.msg, detail: e.detail }).toEqual({ code: "42501", msg: "lacrado_grade_travada", detail: quem });
}

// ───────────────────────────────────────────── palco (loja, produtos comprados com card, OC) ─────────────────────────────────────────────
type Base = { sfx: string; grupo: string; cat: string; emp: string; cor: string[]; resp: string; seq: { n: number } };
async function base(c: PgClient): Promise<Base> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const sfx = Math.random().toString(36).slice(2, 8);
    return {
      sfx,
      grupo: await id(`INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `Vestuario LP ${sfx}`]),
      cat: await id(`INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `Vestido LP ${sfx}`]),
      emp: await id(`INSERT INTO public.empresas (tenant_id, nome_fantasia, tipo) VALUES ($1, $2, 'material') RETURNING id`, [T, `Fornecedor LP ${sfx}`]),
      cor: [
        await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `LP cor A ${sfx}`]),
        await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `LP cor B ${sfx}`]),
        await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `LP cor C ${sfx}`]),
      ],
      resp: await id(`INSERT INTO public.colaboradores (tenant_id, nome, tipo) VALUES ($1, $2, 'PCP') RETURNING id`, [T, `Resp LP ${sfx}`]),
      seq: { n: 0 },
    };
  });
}

type Prod = { id: string; modelo: string | null; nome: string };
/** Produto comprado ELEGIVEL a pedido (2 cores: qtd 10 e 6, proporcao 1:1 em 2 tamanhos). `card` = cria o card pela RPC real (a grade do card nasce da repartição do produto). */
async function criaProduto(c: PgClient, fam: Fam, b: Base, o: { nome?: string; card?: boolean; qtds?: number[]; prop?: Record<string, number> } = {}): Promise<Prod> {
  const nome = o.nome ?? `Prod LP ${++b.seq.n} ${b.sfx}`;
  const qtds = o.qtds ?? [10, 6];
  const total = qtds.reduce((a, x) => a + x, 0);
  const variantes = qtds.map((q, i) => ({ ordem: i, peso: 1, qtd: q, cor_id: b.cor[i], cor_apelido_id: null }));
  const base = { nome, grupo_id: b.grupo, categoria_id: b.cat, empresa_id: b.emp, qtd_total: total, grade_proporcao: o.prop ?? PROP };
  let id: string;
  if (fam === "pa") {
    id = sucesso(await chama(c, U.ed, `SELECT public.salvar_produto_acabado(null, $1::jsonb, $2::jsonb) AS r`, [J({ ...base, valor_unitario: 20 }), J(variantes)]));
  } else {
    const dados = { ...base, valor_unitario_m1: 20, peso_kg: 1, transporte_m2: 2, desconto_pct: 0, moeda_compra: "RMB", moeda_intermediaria: "USD", cotacao_ref: 1, cotacao_final: 0.8 };
    id = sucesso(await chama(c, U.ed, `SELECT public.salvar_produto_importado(null, $1::jsonb, $2::jsonb, $3::jsonb) AS r`, [J(dados), J(variantes), J(ETAPAS_PI)]));
  }
  let modelo: string | null = null;
  if (o.card !== false) {
    sucesso(await chama(c, U.ed, `SELECT public.${fam === "pa" ? "criar_card_produto_acabado" : "criar_card_produto_importado"}($1::uuid) AS r`, [id]));
    modelo = await modeloDe(c, fam, id);
  }
  return { id, modelo, nome };
}
const modeloDe = async (c: PgClient, fam: Fam, prod: string): Promise<string | null> =>
  semJwt(c, async () => (await um<{ m: string | null }>(c, `SELECT modelo_id AS m FROM public.${F[fam].prod} WHERE id = $1`, [prod])).m);

const revDe = async (c: PgClient, m: string) => semJwt(c, async () => (await um<{ rev: number }>(c, `SELECT rev FROM public.modelos WHERE id = $1`, [m])).rev);
const lacradoDe = async (c: PgClient, m: string) => semJwt(c, async () => (await um<{ lacrado: boolean }>(c, `SELECT lacrado FROM public.modelos WHERE id = $1`, [m])).lacrado);
async function lacra(c: PgClient, m: string | null): Promise<void> {
  if (!m) throw new Error("produto sem card");
  sucesso(await chama(c, U.lacra, `SELECT public.fechar_lacrado($1::uuid, $2::integer) AS r`, [m, await revDe(c, m)]));
  expect(await lacradoDe(c, m)).toBe(true);
}
async function reabre(c: PgClient, m: string | null): Promise<void> {
  if (!m) throw new Error("produto sem card");
  sucesso(await chama(c, U.lacra, `SELECT public.reabrir_lacrado($1::uuid) AS r`, [m]));
  expect(await lacradoDe(c, m)).toBe(false);
}

/** Pedido em lote (RPC real): 1 OC com os produtos dados. Devolve o id da OC. */
async function fazerPedido(c: PgClient, fam: Fam, b: Base, prods: Prod[]): Promise<Res> {
  const ped: Record<string, unknown> = { empresa_id: b.emp, data_pedido: "2026-02-01", data_prevista: "2026-03-01", prazo_pagamento: "30", produto_ids: prods.map((p) => p.id) };
  if (fam === "pi") Object.assign(ped, { moeda_compra: "RMB", moeda_intermediaria: "USD" });
  return chama(c, U.ed, `SELECT public.${fam === "pa" ? "fazer_pedido_p_acabado" : "fazer_pedido_importado"}($1::jsonb) AS r`, [J([ped])]);
}
const ocDoPedido = (r: Res): string => sucesso(r)[0].oc_id as string;

type Palco = { fam: Fam; b: Base; oc: string; prods: Prod[] };
/** OC de N produtos (3), cada um com card e 2 cores. `lacrar` = indices dos produtos cujo card e lacrado depois do pedido. */
async function palco(c: PgClient, fam: Fam, b: Base, lacrar: number[] = [], n = 3): Promise<Palco> {
  const prods: Prod[] = [];
  for (let i = 0; i < n; i++) prods.push(await criaProduto(c, fam, b));
  const oc = ocDoPedido(await fazerPedido(c, fam, b, prods));
  for (const i of lacrar) await lacra(c, prods[i].modelo);
  return { fam, b, oc, prods };
}

type Item = Record<string, any>;
const estado = async (c: PgClient, p: Palco): Promise<Item[]> => semJwt(c, async () => itensEstado(c, p.fam, p.oc));
const itemDe = (est: Item[], p: Palco, i: number): Item => est.find((x) => x[F[p.fam].pcol] === p.prods[i].id)!;
async function cabecalho(c: PgClient, p: Palco): Promise<Record<string, any>> {
  const f = F[p.fam];
  const cols = p.fam === "pa"
    ? "empresa_id, representante_id, data_pedido::text AS data_pedido, data_prevista::text AS data_prevista, prazo_pagamento, parcelas_entrega, data_nota_entrada::text AS data_nota_entrada, anexo_pedido_url"
    : "empresa_id, representante_id, data_pedido::text AS data_pedido, data_prevista::text AS data_prevista, data_nota_entrada::text AS data_nota_entrada, anexo_pedido_url, moeda_compra, moeda_intermediaria, cotacao_ref, cotacao_final";
  return semJwt(c, async () => ({ ...(await um<any>(c, `SELECT ${cols} FROM public.${f.oc} WHERE id = $1`, [p.oc])) }));
}
/** Salvar da OC pelo contrato real (estado COMPLETO dos itens). */
async function salvaOc(c: PgClient, p: Palco, itens: Item[], user: string = U.ed): Promise<Res> {
  const h = await cabecalho(c, p);
  if (p.fam === "pa") return chama(c, user, `SELECT public.salvar_oc_p_acabado_itens($1::uuid, $2::jsonb, $3::jsonb, $4::int) AS r`, [p.oc, J(h), J(itens), null]);
  return chama(c, user, `SELECT public.salvar_oc_importado_itens($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb, $5::int) AS r`, [p.oc, J(h), J(itens), null, null]);
}
/** Foto do que esta gravado nos itens da OC (para provar "nada gravou"). */
const foto = async (c: PgClient, p: Palco): Promise<string> =>
  semJwt(c, async () =>
    JSON.stringify(
      (await c.query(`SELECT id, ordem, ${F[p.fam].pcol} AS prod, qtd_total, ${F[p.fam].valor} AS valor, grade_detalhe, status FROM public.${F[p.fam].itens} WHERE oc_id = $1 ORDER BY id`, [p.oc])).rows,
    ),
  );
const nItens = async (c: PgClient, p: Palco): Promise<number> =>
  semJwt(c, async () => Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.${F[p.fam].itens} WHERE oc_id = $1`, [p.oc])).n));

/** Muda a pedida de uma celula (ordem, tamanho) do item e acerta o qtd_total (o Salvar confere soma = total). */
function comCelula(it: Item, ordem: string, tam: string, pedida: number): Item {
  const g = structuredClone(it.grade_detalhe);
  const antes = Number(g[ordem][tam].pedida);
  g[ordem][tam] = { ...g[ordem][tam], pedida };
  return { ...it, grade_detalhe: g, qtd_total: Number(it.qtd_total) + (pedida - antes) };
}
const troca = (est: Item[], alvo: Item, novo: Item): Item[] => est.map((x) => (x.id === alvo.id ? novo : x));
const semItem = (est: Item[], alvo: Item): Item[] => est.filter((x) => x.id !== alvo.id);
const grade = async (c: PgClient, p: Palco, i: number) =>
  semJwt(c, async () => (await um<any>(c, `SELECT grade_detalhe, qtd_total, ${F[p.fam].valor} AS valor FROM public.${F[p.fam].itens} WHERE oc_id = $1 AND ${F[p.fam].pcol} = $2`, [p.oc, p.prods[i].id])));
const existeOc = async (c: PgClient, fam: Fam, oc: string): Promise<boolean> =>
  semJwt(c, async () => (await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.${F[fam].oc} WHERE id = $1`, [oc])).n === "1");
const contaOcs = async (c: PgClient, fam: Fam): Promise<number> =>
  semJwt(c, async () => Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.${F[fam].oc} WHERE tenant_id = $1`, [T])).n));

/** Muda a grade do card (como postgres, sem JWT): o produto 'sem pedido' passa a ter uma grade do card DIFERENTE da repartição das quantidades. */
async function editaGradeDoCard(c: PgClient, modelo: string | null): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`UPDATE public.modelo_grades SET grades = '{"38|P": 7, "40|M": 3}'::jsonb, grade_total = 10 WHERE modelo_id = $1 AND variante_numero = 0`, [modelo]);
  });
}

const descreve = describe.skipIf(!RODA);
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
descreve("Lacrado — trava da PEDIDA da OC do comprado (510000) - banco", () => {
  // ───────────────────────────────────────────── 1. o Salvar da OC (Review Focus 6) ─────────────────────────────────────────────
  for (const fam of FAMS) {
    it(`1) [${fam}] Salvar com a MESMA pedida do produto lacrado passa: o valor dele e a pedida do produto aberto gravam (cards abertos: controle)`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await base(c);
        for (const lacrar of [[], [1]]) {
          const p = await palco(c, fam, b, lacrar);
          const est = await estado(c, p);
          let novo = troca(est, itemDe(est, p, 0), comCelula(itemDe(est, p, 0), "0", "38|P", 6));
          novo = troca(novo, itemDe(est, p, 1), { ...itemDe(est, p, 1), [F[fam].valor]: 25 });
          sucesso(await salvaOc(c, p, novo));
          expect(Number((await grade(c, p, 0)).qtd_total)).toBe(17);
          expect((await grade(c, p, 0)).grade_detalhe["0"]["38|P"].pedida).toBe(6);
          expect(Number((await grade(c, p, 1)).valor)).toBe(25);
          expect(await lacradoDe(c, p.prods[1].modelo!)).toBe(lacrar.length === 1);
        }
      });
    });

    it(`2) [${fam}] mudar 1 celula da pedida do produto lacrado, ou so o qtd_total dele, = lacrado_pedido_travado (DETAIL quem lacrou, HINT o produto); nada grava, nem a mudanca do outro produto`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await base(c);
        const aberto = await palco(c, fam, b, []);
        const lac = await palco(c, fam, b, [1]);
        // Deploy E (d, 999740; docs/regras/produto-acabado-importado.md "Proporcao" e oc-varios-produtos.md): o Salvar da OC confere, antes de levar a pedida ao produto e ao card, que cada cor esta NA PROPORCAO do item
        // (`grade_fora_proporcao`) e que o total e a soma da pedida (`grade_total_invalido`). As mudancas de controle (card aberto) tem de ser, portanto, validas: cor na proporcao 1:1 (4/3 para soma 7, 6/5 para soma 11),
        // e o "tamanho novo" vem junto de uma proporcao nova do item (38|P e 42|G, 1:1, no lugar de 40|M). O 3o argumento, quando existe, e o codigo com que o card ABERTO recusa a mudanca (o lacrado recusa antes, na trava da pedida).
        const mudancas: [string, (p: Palco, est: Item[]) => Item[], string?][] = [
          ["1 celula do produto 2 (+ a pedida do produto 1)", (p, est) => troca(troca(est, itemDe(est, p, 1), comCelula(itemDe(est, p, 1), "1", "38|P", 4)), itemDe(est, p, 0), comCelula(itemDe(est, p, 0), "0", "38|P", 6))],
          // qtd_total sozinho (a pedida nao acompanha): nao salva em nenhum card; o aberto recusa `grade_total_invalido` (o lacrado segue recusando pela trava da pedida)
          ["so o qtd_total do produto 2 (para 0)", (p, est) => troca(est, itemDe(est, p, 1), { ...itemDe(est, p, 1), qtd_total: 0 }), "grade_total_invalido"],
          ["tamanho novo no produto 2 (a pedida soma a mesma, mas num tamanho diferente: 40|M vira 42|G, proporcao 38|P:42|G)", (p, est) => {
            const it = itemDe(est, p, 1);
            const g = structuredClone(it.grade_detalhe);
            for (const o of Object.keys(g)) {
              g[o]["42|G"] = g[o]["40|M"];
              delete g[o]["40|M"];
            }
            return troca(est, it, { ...it, grade_proporcao: { "38|P": 1, "42|G": 1 }, grade_detalhe: g });
          }],
        ];
        for (const [rotulo, f, recusaControle] of mudancas) {
          // controle: a MESMA mudanca num OC com os cards abertos passa (senao o caso nao prova nada); a que a regra da E2 recusa tambem no aberto fica registrada com o codigo dela e nada grava
          const e0 = await estado(c, aberto);
          const f0 = await foto(c, aberto);
          if (recusaControle) {
            const re = erro(await salvaOc(c, aberto, f(aberto, e0)));
            expect({ code: re.code, codigo: re.msg.split(":")[0] }, rotulo).toEqual({ code: "P0001", codigo: recusaControle });
            expect(await foto(c, aberto), rotulo).toEqual(f0);
          } else {
            sucesso(await salvaOc(c, aberto, f(aberto, e0)));
            expect(await foto(c, aberto), rotulo).not.toEqual(f0);
          }
          // lacrado: recusa e nada grava
          const antes = await foto(c, lac);
          const e1 = await estado(c, lac);
          pedidoTravado(await salvaOc(c, lac, f(lac, e1)), lac.prods[1].nome);
          expect(await foto(c, lac), rotulo).toEqual(antes);
          // volta ao estado original do palco aberto para o proximo controle
          await semJwt(c, async () => {
            await c.query(`DELETE FROM public.${F[fam].oc} WHERE id = $1`, [aberto.oc]);
          });
          const nova = ocDoPedido(await fazerPedido(c, fam, b, await recriaProdutos(c, fam, b, aberto)));
          aberto.oc = nova;
          aberto.prods = await produtosDaOc(c, fam, nova, aberto.prods);
        }
        expect(await lacradoDe(c, lac.prods[1].modelo!)).toBe(true);
      });
    });
  }

  it("3) [pa] a MESMA pedida escrita de outro jeito (tamanho com pedida 0 a mais, numero como texto) passa: o canon e so as pecas", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const p = await palco(c, "pa", b, [1]);
      const est = await estado(c, p);
      const it = itemDe(est, p, 1);
      const g = structuredClone(it.grade_detalhe);
      g["0"]["42|G"] = { pedida: 0, recebida: 0, defeito: 0 }; // tamanho com pedida 0 a mais
      g["0"]["40|M"] = { ...g["0"]["40|M"], pedida: String(g["0"]["40|M"].pedida) }; // numero como texto
      sucesso(await salvaOc(c, p, troca(est, it, { ...it, grade_detalhe: g })));
    });
  });

  it("4) [pa] recebida, defeito, data de entrega, NF e responsavel do produto lacrado gravam pelo Salvar (a pedida nao muda)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const p = await palco(c, "pa", b, [1]);
      const est = await estado(c, p);
      const it = itemDe(est, p, 1);
      const g = structuredClone(it.grade_detalhe);
      g["0"]["38|P"] = { ...g["0"]["38|P"], recebida: 4, defeito: 1 };
      g["1"]["40|M"] = { ...g["1"]["40|M"], recebida: 3 };
      sucesso(await salvaOc(c, p, troca(est, it, { ...it, grade_detalhe: g, data_entrega: "2026-03-05", nota_fiscal: "NF-123", responsavel_recebimento_id: b.resp })));
      const dep = await semJwt(c, async () => um<any>(c, `SELECT grade_detalhe, data_entrega::text AS de, nota_fiscal, responsavel_recebimento_id AS r FROM public.ocs_p_acabado_itens WHERE oc_id = $1 AND produto_acabado_id = $2`, [p.oc, p.prods[1].id]));
      expect(dep.grade_detalhe["0"]["38|P"]).toEqual({ pedida: 5, recebida: 4, defeito: 1 });
      expect({ de: dep.de, nf: dep.nota_fiscal, r: dep.r }).toEqual({ de: "2026-03-05", nf: "NF-123", r: b.resp });
    });
  });

  // ───────────────────────────────────────────── 5. receber / marcar como recebido ─────────────────────────────────────────────
  for (const fam of FAMS) {
    it(`5) [${fam}] recebimento parcial e total do produto lacrado passa: item 'recebido', cad_grades = pedida, CQ pendente, status do cabecalho derivado; o ultimo item deixa a OC 'recebido'`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await base(c);
        const p = await palco(c, fam, b, [1]);
        const receber = async (i: number, parcial: boolean): Promise<Res> => {
          const est = await estado(c, p);
          const it = itemDe(est, p, i);
          const g = structuredClone(it.grade_detalhe);
          for (const o of Object.keys(g)) for (const t of Object.keys(g[o])) g[o][t] = { ...g[o][t], recebida: parcial ? Math.floor(Number(g[o][t].pedida) / 2) : Number(g[o][t].pedida), defeito: parcial ? 0 : 1 };
          const itens = troca(est, it, { ...it, grade_detalhe: g });
          const h = await cabecalho(c, p);
          if (fam === "pa") return chama(c, U.ed, `SELECT public.receber_item_oc_p_acabado($1::uuid, $2::uuid, $3::jsonb, $4::jsonb, $5::int) AS r`, [p.oc, it.id, J(h), J(itens), null]);
          return chama(c, U.ed, `SELECT public.receber_item_oc_importado($1::uuid, $2::uuid, $3::jsonb, $4::jsonb, $5::jsonb, $6::int) AS r`, [p.oc, it.id, J(h), J(itens), null, null]);
        };
        // produto 2 (lacrado), "marcar como recebido" com a recebida diferente da pedida (recebimento parcial) e depois o resto
        sucesso(await receber(1, true));
        const it1 = await semJwt(c, async () => um<any>(c, `SELECT i.status, i.grade_detalhe FROM public.${F[fam].itens} i WHERE i.oc_id = $1 AND i.${F[fam].pcol} = $2`, [p.oc, p.prods[1].id]));
        expect(it1.status).toBe("recebido");
        expect(it1.grade_detalhe["0"]["38|P"]).toEqual({ pedida: 5, recebida: 2, defeito: 0 }); // a pedida segue 5
        const cad = await semJwt(c, async () => c.query(`SELECT g.variante_numero AS v, g.grades_planejadas AS pl FROM public.cad_grades g JOIN public.cad ON cad.id = g.cad_id WHERE cad.modelo_id = $1 ORDER BY 1`, [p.prods[1].modelo]));
        expect(cad.rows.map((r) => [r.v, r.pl])).toEqual([[0, { "38|P": 5, "40|M": 5 }], [1, { "38|P": 3, "40|M": 3 }]]); // cad_grades = pedida
        const cq = await semJwt(c, async () => um<{ n: string }>(c, `SELECT count(*) AS n FROM public.controle_qualidade q JOIN public.cad ON cad.id = q.cad_id WHERE cad.modelo_id = $1 AND q.status = 'pendente'`, [p.prods[1].modelo]));
        expect(Number(cq.n)).toBe(1);
        const cab1 = await semJwt(c, async () => um<{ status: string }>(c, `SELECT status FROM public.${F[fam].oc} WHERE id = $1`, [p.oc]));
        expect(cab1.status).toBe("encomendado"); // os outros itens ainda nao chegaram: status derivado
        // os outros 2 itens (abertos) e o recebimento total: a OC fecha
        sucesso(await receber(0, false));
        sucesso(await receber(2, false));
        const cab2 = await semJwt(c, async () => um<{ status: string }>(c, `SELECT status FROM public.${F[fam].oc} WHERE id = $1`, [p.oc]));
        expect(cab2.status).toBe("recebido");
        if (fam === "pi") {
          const semLanded = await semJwt(c, async () => um<{ n: string }>(c, `SELECT count(*) AS n FROM public.ocs_importado_itens WHERE oc_id = $1 AND coalesce(custo_unitario_landed_real, 0) <= 0`, [p.oc]));
          expect(Number(semLanded.n)).toBe(0); // o landed recalculado
        }
        // a pedida do produto lacrado continua a de antes, e o card continua lacrado
        expect((await grade(c, p, 1)).grade_detalhe["0"]["38|P"].pedida).toBe(5);
        expect(await lacradoDe(c, p.prods[1].modelo!)).toBe(true);
      });
    });
  }

  // ───────────────────────────────────────────── 6. tirar da OC, excluir a OC, desvincular (D14) ─────────────────────────────────────────────
  for (const fam of FAMS) {
  it(`6) [${fam}] tirar o produto lacrado da OC = recusa; tirar o produto aberto = passa (controle: com o card aberto o produto 2 tambem sai)`, async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const ab = await palco(c, fam, b, []);
      const lc = await palco(c, fam, b, [1]);
      // controle: card aberto, tirar o produto 2 passa
      const e0 = await estado(c, ab);
      sucesso(await salvaOc(c, ab, semItem(e0, itemDe(e0, ab, 1))));
      expect(await nItens(c, ab)).toBe(2);
      // lacrado: tirar o 2 recusa e nada sai
      const antes = await foto(c, lc);
      const e1 = await estado(c, lc);
      pedidoTravado(await salvaOc(c, lc, semItem(e1, itemDe(e1, lc, 1))), lc.prods[1].nome);
      expect(await foto(c, lc)).toEqual(antes);
      // lacrado: tirar o produto 3 (aberto) passa e o 2 continua
      sucesso(await salvaOc(c, lc, semItem(e1, itemDe(e1, lc, 2))));
      expect(await nItens(c, lc)).toBe(2);
      expect((await grade(c, lc, 1)).grade_detalhe["0"]["38|P"].pedida).toBe(5);
    });
  });
  }

  for (const fam of FAMS) {
    it(`7) [${fam}] excluir a OC que tem produto lacrado = recusa e a OC fica inteira; com o produto reaberto a OC exclui`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await base(c);
        const p = await palco(c, fam, b, [1]);
        const antes = await foto(c, p);
        const sql = `SELECT public.${fam === "pa" ? "excluir_oc_p_acabado" : "excluir_oc_importado"}($1::uuid) AS r`;
        pedidoTravado(await chama(c, U.ed, sql, [p.oc]), p.prods[1].nome);
        expect(await existeOc(c, fam, p.oc)).toBe(true);
        expect(await foto(c, p)).toEqual(antes);
        await reabre(c, p.prods[1].modelo);
        sucesso(await chama(c, U.ed, sql, [p.oc]));
        expect(await existeOc(c, fam, p.oc)).toBe(false);
      });
    });
  }

  for (const fam of FAMS) {
  it(`8) [${fam}] desvincular (vincular_oc(oc, NULL)) numa OC de 1 produto lacrado = recusa; com o card aberto (controle) desvincula`, async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const ab = await palco(c, fam, b, [], 1);
      const lc = await palco(c, fam, b, [0], 1);
      const sql = `SELECT public.${fam === "pa" ? "vincular_oc_p_acabado" : "vincular_oc_importado"}($1::uuid, NULL::uuid) AS r`;
      sucesso(await chama(c, U.ed, sql, [ab.oc]));
      expect(await semJwt(c, async () => (await um<{ p: string | null }>(c, `SELECT ${F[fam].pcol} AS p FROM public.${F[fam].itens} WHERE oc_id = $1`, [ab.oc])).p)).toBeNull();
      const antes = await foto(c, lc);
      pedidoTravado(await chama(c, U.ed, sql, [lc.oc]), lc.prods[0].nome);
      expect(await foto(c, lc)).toEqual(antes);
    });
  });
  }

  // ───────────────────────────────────────────── 9. o pedido que NASCE (D14) ─────────────────────────────────────────────
  for (const fam of FAMS) {
    it(`9) [${fam}] produto lacrado cujo pedido nasce IGUAL a grade do card: Fazer pedido cria a OC, "Adicionar produto" e vincular entram`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await base(c);
        const a = await criaProduto(c, fam, b);
        const adic = await criaProduto(c, fam, b);
        const vinc = await criaProduto(c, fam, b);
        for (const x of [a, adic, vinc]) await lacra(c, x.modelo);
        // Fazer pedido
        const oc = ocDoPedido(await fazerPedido(c, fam, b, [a]));
        expect(await existeOc(c, fam, oc)).toBe(true);
        // uma OC aberta (3 produtos sem lacre) para receber os outros dois
        const p = await palco(c, fam, b, []);
        // "Adicionar produto" pelo Salvar (do_produto)
        const est = await estado(c, p);
        sucesso(await salvaOc(c, p, [...est, { [F[fam].pcol]: adic.id, do_produto: true }]));
        expect(await nItens(c, p)).toBe(4);
        // vincular (adiciona como item novo, porque a OC tem 3 itens)
        sucesso(await chama(c, U.ed, `SELECT public.${fam === "pa" ? "vincular_oc_p_acabado" : "vincular_oc_importado"}($1::uuid, $2::uuid) AS r`, [p.oc, vinc.id]));
        expect(await nItens(c, p)).toBe(5);
      });
    });
  }

  it("10) [pa] pedido que nasceria DIFERENTE da grade lacrada (card editado a mao) = lacrado_pedido_difere em Fazer pedido, Adicionar produto, vincular e item avulso digitado; com pedida igual a grade entra", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const dif = await criaProduto(c, "pa", b);
      await editaGradeDoCard(c, dif.modelo);
      await lacra(c, dif.modelo);
      const outro = await criaProduto(c, "pa", b);
      // Fazer pedido: o lote inteiro cai (a OC do outro produto tambem nao nasce)
      const ocsAntes = await contaOcs(c, "pa");
      pedidoDifere(await fazerPedido(c, "pa", b, [outro, dif]), dif.nome);
      expect(await contaOcs(c, "pa")).toBe(ocsAntes);
      // Adicionar produto, vincular
      const p = await palco(c, "pa", b, []);
      const est = await estado(c, p);
      const antes = await foto(c, p);
      pedidoDifere(await salvaOc(c, p, [...est, { produto_acabado_id: dif.id, do_produto: true }]), dif.nome);
      pedidoDifere(await chama(c, U.ed, `SELECT public.vincular_oc_p_acabado($1::uuid, $2::uuid) AS r`, [p.oc, dif.id]), dif.nome);
      expect(await foto(c, p)).toEqual(antes);
      // item avulso digitado com o produto: pedida diferente da grade = recusa; igual = entra
      const avulso = (g: Record<string, any>, qtd: number): Item => ({ produto_acabado_id: dif.id, nome_produto: dif.nome, qtd_total: qtd, valor_unitario: 20, desconto_pct: 0, grade_proporcao: PROP, grade_detalhe: g, variantes: [] });
      const cel = (n: number) => ({ pedida: n, recebida: 0, defeito: 0 });
      pedidoDifere(await salvaOc(c, p, [...est, avulso({ "0": { "38|P": cel(5), "40|M": cel(5) }, "1": { "38|P": cel(3), "40|M": cel(3) } }, 16)]), dif.nome);
      sucesso(await salvaOc(c, p, [...est, avulso({ "0": { "38|P": cel(7), "40|M": cel(3) }, "1": { "38|P": cel(3), "40|M": cel(3) } }, 16)]));
      expect(await nItens(c, p)).toBe(4);
    });
  });

  it("10b) [pa] trocar o produto de um item pelo Salvar e vincular o item avulso legado: entrar num produto lacrado exige pedida IGUAL a grade; sair de um produto lacrado com pedida e recusado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const lac = await criaProduto(c, "pa", b); // lacrado, sem OC; grade do card = a repartição do produto (igual a dos produtos do palco)
      await lacra(c, lac.modelo);
      const dif = await criaProduto(c, "pa", b); // lacrado, com a grade do card editada a mao
      await editaGradeDoCard(c, dif.modelo);
      await lacra(c, dif.modelo);
      const livre = await criaProduto(c, "pa", b); // aberto, sem OC
      const p = await palco(c, "pa", b, []);
      const est = await estado(c, p);
      const it0 = itemDe(est, p, 0);
      // entrada: o item 0 passa a ser do produto lacrado `dif`, com a pedida que ele tinha (diferente da grade lacrada de `dif`) = difere; o card de `dif` nao muda
      pedidoDifere(await salvaOc(c, p, troca(est, it0, { ...it0, produto_acabado_id: dif.id })), dif.nome);
      // entrada com a pedida IGUAL a grade lacrada de `lac` (a mesma do item) = passa
      sucesso(await salvaOc(c, p, troca(est, it0, { ...it0, produto_acabado_id: lac.id })));
      expect((await semJwt(c, async () => um<{ n: string }>(c, `SELECT count(*) AS n FROM public.ocs_p_acabado_itens WHERE oc_id = $1 AND produto_acabado_id = $2`, [p.oc, lac.id]))).n).toBe("1");
      // saida: o mesmo item sai de `lac` (lacrado, com pedida) para um produto aberto = lacrado_pedido_travado, HINT = o produto que SAI
      const est2 = await semJwt(c, async () => itensEstado(c, "pa", p.oc));
      const itL = est2.find((x) => x.produto_acabado_id === lac.id)!;
      pedidoTravado(await salvaOc(c, p, troca(est2, itL, { ...itL, produto_acabado_id: livre.id })), lac.nome);
      // vincular o item avulso legado (OC de 1 item sem produto): pedida diferente da grade lacrada = difere; igual = vincula
      const lac2 = await criaProduto(c, "pa", b); // outro lacrado, ainda sem OC (o `lac` ja entrou na OC acima)
      await lacra(c, lac2.modelo);
      const semCard = await criaProduto(c, "pa", b, { card: false });
      const oc = ocDoPedido(await fazerPedido(c, "pa", b, [semCard]));
      const q: Palco = { fam: "pa", b, oc, prods: [semCard] };
      const cel = (n: number) => ({ pedida: n, recebida: 0, defeito: 0 });
      const avulso = (g: Record<string, any>): Item => ({ nome_produto: "Avulso LP", qtd_total: 16, valor_unitario: 9, desconto_pct: 0, grade_proporcao: {}, grade_detalhe: g, variantes: [] });
      sucesso(await salvaOc(c, q, [avulso({ "0": { "38|P": cel(7), "40|M": cel(3) }, "1": { "38|P": cel(3), "40|M": cel(3) } })])); // troca o item do produto por 1 avulso
      expect(await semJwt(c, async () => (await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.ocs_p_acabado_itens WHERE oc_id = $1 AND produto_acabado_id IS NULL`, [oc])).n)).toBe("1");
      pedidoDifere(await chama(c, U.ed, `SELECT public.vincular_oc_p_acabado($1::uuid, $2::uuid) AS r`, [oc, lac2.id]), lac2.nome);
      const ia = (await semJwt(c, async () => itensEstado(c, "pa", oc)))[0];
      sucesso(await salvaOc(c, q, [{ ...ia, grade_detalhe: { "0": { "38|P": cel(5), "40|M": cel(5) }, "1": { "38|P": cel(3), "40|M": cel(3) } } }]));
      sucesso(await chama(c, U.ed, `SELECT public.vincular_oc_p_acabado($1::uuid, $2::uuid) AS r`, [oc, lac2.id]));
      expect(await semJwt(c, async () => (await um<{ p: string }>(c, `SELECT produto_acabado_id AS p FROM public.ocs_p_acabado_itens WHERE oc_id = $1`, [oc])).p)).toBe(lac2.id);
    });
  });

  it("11) [pa] item avulso (sem produto) e item de produto SEM card seguem livres: mudar pedida, tirar e excluir a OC passam", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const semCard = await criaProduto(c, "pa", b, { card: false });
      const lacr = await criaProduto(c, "pa", b); // existe um card lacrado na loja, que nao tem nada a ver com a OC abaixo
      await lacra(c, lacr.modelo);
      const oc = ocDoPedido(await fazerPedido(c, "pa", b, [semCard]));
      const p: Palco = { fam: "pa", b, oc, prods: [semCard] };
      let est = await estado(c, p);
      const avulso: Item = { nome_produto: "Avulso LP", qtd_total: 4, valor_unitario: 9, desconto_pct: 0, grade_proporcao: {}, grade_detalhe: { "0": { UN: { pedida: 4, recebida: 0, defeito: 0 } } }, variantes: [] };
      sucesso(await salvaOc(c, p, [...est, avulso]));
      est = await estado(c, p);
      expect(est.length).toBe(2);
      // muda a pedida dos dois
      const a = est.find((x) => !x.produto_acabado_id)!;
      const s = itemDe(est, p, 0);
      sucesso(await salvaOc(c, p, troca(troca(est, a, { ...a, qtd_total: 7, grade_detalhe: { "0": { UN: { pedida: 7, recebida: 0, defeito: 0 } } } }), s, comCelula(s, "0", "38|P", 6))));
      // tira o avulso, depois exclui a OC
      est = await estado(c, p);
      sucesso(await salvaOc(c, p, est.filter((x) => x.produto_acabado_id)));
      expect(await nItens(c, p)).toBe(1);
      sucesso(await chama(c, U.ed, `SELECT public.excluir_oc_p_acabado($1::uuid) AS r`, [oc]));
      expect(await existeOc(c, "pa", oc)).toBe(false);
    });
  });

  // ───────────────────────────────────────────── 12. o PRODUTO (D13) ─────────────────────────────────────────────
  for (const fam of FAMS) {
    it(`12) [${fam}] Salvar do produto lacrado: so o nome (variantes apagadas e reinseridas) passa, 2o Salvar igual passa; qtd por cor mudando (mesmo total) = lacrado_grade_travada no commit; reabrir libera e fechar de novo trava; qtd_total ou peso da proporcao = recusa na hora; peso/cor da variante passam`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await base(c);
        const pr = await criaProduto(c, fam, b);
        await lacra(c, pr.modelo);
        const dadosBase = async (): Promise<Record<string, any>> =>
          semJwt(c, async () => {
            const x = await um<any>(c, `SELECT nome, grupo_id, categoria_id, empresa_id, qtd_total, grade_proporcao${fam === "pa" ? ", valor_unitario" : ", valor_unitario_m1, peso_kg, transporte_m2, desconto_pct, moeda_compra, moeda_intermediaria, cotacao_ref, cotacao_final"} FROM public.${F[fam].prod} WHERE id = $1`, [pr.id]);
            return { ...x };
          });
        const vars = (qtds: number[], extra: (i: number) => Record<string, unknown> = () => ({})) => qtds.map((q, i) => ({ ordem: i, peso: 1, qtd: q, cor_id: b.cor[i], cor_apelido_id: null, ...extra(i) }));
        const salva = async (dados: Record<string, any>, variantes: unknown[]): Promise<Res> =>
          fam === "pa"
            ? chama(c, U.ed, `SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, $3::jsonb) AS r`, [pr.id, J(dados), J(variantes)])
            : chama(c, U.ed, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb) AS r`, [pr.id, J(dados), J(variantes), J(ETAPAS_PI)]);
        const qtdsDb = async (): Promise<number[]> =>
          semJwt(c, async () => (await c.query(`SELECT qtd FROM public.${F[fam].vari} WHERE ${F[fam].pcol} = $1 ORDER BY ordem`, [pr.id])).rows.map((r) => Number(r.qtd)));
        const d0 = await dadosBase();
        // (a) so o nome, mesmas variantes (apaga e reinsere): passa no commit simulado; um 2o Salvar igual tambem
        sucesso(await salva({ ...d0, nome: d0.nome + " v2" }, vars([10, 6])));
        sucesso(await salva({ ...d0, nome: d0.nome + " v2" }, vars([10, 6])));
        expect(await qtdsDb()).toEqual([10, 6]);
        const d1 = await dadosBase();
        // (b) mudar a qtd por cor MANTENDO o total: recusa no commit; nada grava
        gradeTravada(await salva(d1, vars([8, 8])));
        expect(await qtdsDb()).toEqual([10, 6]);
        // acrescentar uma 3a cor com quantidade (o total sobe junto) tambem recusa: na hora (qtd_total)
        gradeTravada(await salva({ ...d1, qtd_total: 20 }, vars([10, 6, 4])));
        // (c) qtd_total / peso da proporcao: recusa na hora
        gradeTravada(await salva({ ...d1, qtd_total: 18 }, vars([12, 6])));
        gradeTravada(await salva({ ...d1, grade_proporcao: { "38|P": 1, "40|M": 2 } }, vars([10, 6])));
        gradeTravada(await salva({ ...d1, grade_proporcao: { "38|P": 1 } }, vars([10, 6])));
        // (d) peso da variante e cor: neutros
        sucesso(await salva(d1, vars([10, 6], (i) => ({ peso: 2 + i, cor_id: b.cor[i === 0 ? 2 : i] }))));
        expect(await qtdsDb()).toEqual([10, 6]);
        // (e) reabrir: a mesma mudanca de qtd passa e o retrato NAO ficou preso
        await reabre(c, pr.modelo);
        sucesso(await salva(d1, vars([8, 8])));
        expect(await qtdsDb()).toEqual([8, 8]);
        // (f) fechar de novo: a qtd por cor trava de novo
        await lacra(c, pr.modelo);
        gradeTravada(await salva(d1, vars([10, 6])));
        expect(await qtdsDb()).toEqual([8, 8]);
        sucesso(await salva({ ...d1, nome: d1.nome + " v3" }, vars([8, 8]))); // e o mesmo Salvar sem mudar a quantidade passa
      });
    });
  }

  it("13) [pa] limpar_produto de produto com card (lacrado ou aberto) ja era recusado: 'ja tem card' - a 510000 nao muda isso", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const ab = await criaProduto(c, "pa", b);
      const lc = await criaProduto(c, "pa", b);
      await lacra(c, lc.modelo);
      for (const x of [ab, lc]) {
        const e = erro(await chama(c, U.ed, `SELECT public.limpar_produto_acabado($1::uuid) AS r`, [x.id]));
        expect(e.code).toBe("P0001");
        expect(e.msg).toMatch(/j. tem card/);
      }
    });
  });

  it("14) [pa] UPDATE direto de produtos_acabados (a unica porta do cliente): soltar o card lacrado = lacrado_grade_travada; mix_id passa; ligar produto novo a um card (nulo -> card) passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await comVinculoDireto(c); // Deploy E (b), 999890: com a chave viva `authenticated` nao atualiza modelo_id; este caso prova o GATILHO do Lacrado (2a barreira), entao devolve o GRANT so dentro da txn do teste
      const b = await base(c);
      const lc = await criaProduto(c, "pa", b);
      await lacra(c, lc.modelo);
      gradeTravada(await chama(c, U.ed, `UPDATE public.produtos_acabados SET modelo_id = NULL WHERE id = $1 RETURNING id AS r`, [lc.id]));
      expect(await modeloDe(c, "pa", lc.id)).toBe(lc.modelo);
      // trocar por outro card tambem e soltar o lacrado
      const outroCard = await semJwt(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'LP outro card', 'revenda') RETURNING id`, [T])).id);
      gradeTravada(await chama(c, U.ed, `UPDATE public.produtos_acabados SET modelo_id = $2 WHERE id = $1 RETURNING id AS r`, [lc.id, outroCard]));
      // mix_id passa (a familia da colecao)
      const mix = await semJwt(c, async () => {
        const col = (await um<{ id: string }>(c, `INSERT INTO public.colecoes (nome, tenant_id) VALUES ($1, $2) RETURNING id`, [`LP col ${b.sfx}`, T])).id;
        return (await um<{ id: string }>(c, `INSERT INTO public.colecao_mixes (tenant_id, colecao_id, nome) VALUES ($1, $2, 'LP mix') RETURNING id`, [T, col])).id;
      });
      sucesso(await chama(c, U.ed, `UPDATE public.produtos_acabados SET mix_id = $2 WHERE id = $1 RETURNING id AS r`, [lc.id, mix]));
      // produto SEM card: ligar a um card (nulo -> card) passa
      const novo = await criaProduto(c, "pa", b, { card: false });
      sucesso(await chama(c, U.ed, `UPDATE public.produtos_acabados SET modelo_id = $2 WHERE id = $1 RETURNING id AS r`, [novo.id, outroCard]));
      expect(await modeloDe(c, "pa", novo.id)).toBe(outroCard);
    });
  });

  // ───────────────────────────────────────────── 15. a porta direta esta fechada (anti-drift de privilegio) ─────────────────────────────────────────────
  it("15) porta direta: authenticated nao grava as 6 tabelas (42501 permission denied) e em produtos_* so mexe em mix_id (modelo_id so ate a chave 999890: com ela viva e 42501); anon nao grava nada - se a porta abrir, revisar D12 e D15", async () => {
    await withTx(async (c) => {
      const chaveViva = await segbChaveViva(c); // Deploy E (b), 999890: estado REAL, lido antes de qualquer GRANT do teste (o pino nunca usa comVinculoDireto)
      await aplica(c);
      const b = await base(c);
      const p = await palco(c, "pa", b, [1]);
      const tabelas = ["ocs_p_acabado_itens", "ocs_importado_itens", "ocs_p_acabado", "ocs_importado", "produto_acabado_variantes", "produto_importado_variantes"];
      for (const papel of ["authenticated", "anon"]) {
        for (const t of tabelas) {
          for (const priv of ["INSERT", "UPDATE", "DELETE"]) {
            // DELETE nao existe em nivel de coluna: so a tabela
            const sql = priv === "DELETE" ? `SELECT has_table_privilege($1, $2, $3) AS ok, false AS col` : `SELECT has_table_privilege($1, $2, $3) AS ok, has_any_column_privilege($1, $2, $3) AS col`;
            const r = (await c.query(sql, [papel, `public.${t}`, priv])).rows[0];
            expect({ papel, t, priv, ok: r.ok, col: r.col }).toEqual({ papel, t, priv, ok: false, col: false });
          }
        }
        for (const t of ["produtos_acabados", "produtos_importados"]) {
          for (const priv of ["INSERT", "DELETE"]) {
            expect({ papel, t, priv, ok: (await c.query(`SELECT has_table_privilege($1, $2, $3) AS ok`, [papel, `public.${t}`, priv])).rows[0].ok }).toEqual({ papel, t, priv, ok: false });
          }
          expect({ papel, t, tabela: (await c.query(`SELECT has_table_privilege($1, $2, 'UPDATE') AS ok`, [papel, `public.${t}`])).rows[0].ok }).toEqual({ papel, t, tabela: false });
          const cols = (await c.query(`SELECT column_name FROM information_schema.column_privileges WHERE table_schema = 'public' AND table_name = $1 AND grantee = $2 AND privilege_type = 'UPDATE' ORDER BY 1`, [t, papel])).rows.map((r) => r.column_name);
          expect({ papel, t, cols }).toEqual({ papel, t, cols: papel === "authenticated" ? (chaveViva ? ["mix_id"] : ["mix_id", "modelo_id"]) : [] });
        }
      }
      // e a escrita direta de verdade cai no privilegio de tabela, ANTES de qualquer gatilho
      const it = (await estado(c, p))[0];
      for (const sql of [
        `UPDATE public.ocs_p_acabado_itens SET grade_detalhe = '{}'::jsonb WHERE id = '${it.id}'`,
        `DELETE FROM public.ocs_p_acabado_itens WHERE id = '${it.id}'`,
        `INSERT INTO public.ocs_p_acabado_itens (tenant_id, oc_id, ordem, qtd_total) VALUES ('${T}', '${p.oc}', 99, 1)`,
        `UPDATE public.produto_acabado_variantes SET qtd = 99 WHERE produto_acabado_id = '${p.prods[1].id}'`,
        `DELETE FROM public.produto_acabado_variantes WHERE produto_acabado_id = '${p.prods[1].id}'`,
        `INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, qtd) VALUES ('${T}', '${p.prods[1].id}', 9, 1)`,
        `UPDATE public.produtos_acabados SET qtd_total = 99 WHERE id = '${p.prods[1].id}'`,
      ]) {
        const e = erro(await chama(c, U.ed, sql));
        expect({ sql, code: e.code, msg: e.msg }).toEqual({ sql, code: "42501", msg: expect.stringMatching(/^permission denied for table /) });
      }
    });
  });

  it("16) reabrir o produto libera a mesma mudanca de pedida; fechar de novo trava de novo; sem JWT (psql, migration, service_role) a mudanca passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const p = await palco(c, "pa", b, [1]);
      const muda = async (): Promise<Res> => {
        const est = await estado(c, p);
        return salvaOc(c, p, troca(est, itemDe(est, p, 1), comCelula(itemDe(est, p, 1), "0", "38|P", 6)));
      };
      pedidoTravado(await muda(), p.prods[1].nome);
      await reabre(c, p.prods[1].modelo);
      sucesso(await muda());
      expect(Number((await grade(c, p, 1)).qtd_total)).toBe(17);
      await lacra(c, p.prods[1].modelo);
      // fechado de novo: a pedida (agora 6) e a que fica travada
      const est = await estado(c, p);
      pedidoTravado(await salvaOc(c, p, troca(est, itemDe(est, p, 1), comCelula(itemDe(est, p, 1), "0", "38|P", 7))), p.prods[1].nome);
      // sem JWT: passa (migration, psql, service_role, cron)
      await semJwt(c, async () => {
        await c.query(`UPDATE public.ocs_p_acabado_itens SET qtd_total = 40, grade_detalhe = '{}'::jsonb WHERE oc_id = $1 AND produto_acabado_id = $2`, [p.oc, p.prods[1].id]);
        await c.query(`UPDATE public.produtos_acabados SET qtd_total = 99 WHERE id = $1`, [p.prods[1].id]);
      });
      expect(Number((await grade(c, p, 1)).qtd_total)).toBe(40);
    });
  });

  it("17) usuario de OUTRA loja nunca ve nome nem produto: o gatilho recusa de forma fechada (DETAIL e HINT vazios), nunca 'passa'", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const p = await palco(c, "pa", b, [1]);
      // como `postgres` com o JWT de um usuario de outra loja (a escrita direta pela API nem chega aqui; isto prova a auxiliar sozinha)
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.outraLoja, role: "authenticated" })]);
      try {
        await c.query("SAVEPOINT lp_outra");
        let e: { code?: string; message?: string; detail?: string; hint?: string } = {};
        try {
          await c.query(`UPDATE public.ocs_p_acabado_itens SET qtd_total = qtd_total + 1 WHERE oc_id = $1 AND produto_acabado_id = $2`, [p.oc, p.prods[1].id]);
        } catch (x) {
          e = x as typeof e;
        }
        await c.query("ROLLBACK TO SAVEPOINT lp_outra");
        expect({ code: e.code, msg: e.message, detail: e.detail ?? "", hint: e.hint ?? "" }).toEqual({ code: "42501", msg: "lacrado_pedido_travado", detail: "", hint: "" });
      } finally {
        await c.query("SELECT set_config('request.jwt.claims', '', true)");
      }
    });
  });

  // ───────────────────────────────────────────── 18. registro: ACL, DEFINER, volatilidade, 8 gatilhos ─────────────────────────────────────────────
  it("18) registro: 9 funcoes sem EXECUTE para anon/authenticated/PUBLIC, 5 gatilhos DEFINER, auxiliares com search_path=public, 10 gatilhos nas 6 tabelas (2 deles, de exclusao, no item D), 1 assinatura por nome", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const funcoes: [string, string, boolean, string][] = [
        ["public._lacrado_pedida_canon(jsonb)", "i", false, "_lacrado_pedida_canon"],
        ["public._lacrado_prop_canon(jsonb)", "i", false, "_lacrado_prop_canon"],
        ["public._lacrado_card_grade_canon(uuid)", "s", true, "_lacrado_card_grade_canon"],
        ["public._lacrado_card_do_produto(text,uuid)", "v", true, "_lacrado_card_do_produto"],
        ["public.fn_lacrado_oc_item()", "v", true, "fn_lacrado_oc_item"],
        ["public.fn_lacrado_produto()", "v", true, "fn_lacrado_produto"],
        ["public.fn_lacrado_variantes_antes()", "v", true, "fn_lacrado_variantes_antes"],
        ["public.fn_lacrado_variantes_depois()", "v", true, "fn_lacrado_variantes_depois"],
        ["public.fn_lacrado_produto_excluir()", "v", true, "fn_lacrado_produto_excluir"], // item D: exclusao do produto comprado de card lacrado (lacrado-excluir-comprado.test.ts)
      ];
      for (const [sig, vol, definer, nome] of funcoes) {
        const oid = (await um<{ o: number | null }>(c, `SELECT to_regprocedure($1)::oid AS o`, [sig])).o;
        expect(oid, sig).not.toBeNull();
        const r = (await c.query(
          `SELECT p.provolatile AS vol, p.prosecdef AS def, p.proconfig AS cfg, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE x.grantee = 0) AS pub,
                  (SELECT count(*) FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND q.proname = $2) AS n
             FROM pg_proc p WHERE p.oid = $1::oid`,
          [oid, nome],
        )).rows[0];
        expect({ sig, vol: r.vol, def: r.def, cfg: r.cfg, anon: r.anon, auth: r.auth, pub: r.pub, n: Number(r.n) }).toEqual({ sig, vol, def: definer, cfg: ["search_path=public"], anon: false, auth: false, pub: false, n: 1 });
      }
      const trg = (await c.query(
        `SELECT c.relname AS t, g.tgname AS n, g.tgtype AS ty, g.tgenabled AS en, g.tgdeferrable AS dfr, g.tginitdeferred AS ini, f.proname AS fn
           FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid JOIN pg_proc f ON f.oid = g.tgfoid
          WHERE NOT g.tgisinternal AND (g.tgname LIKE 'trg\\_aab\\_lacrado\\_%' OR g.tgname LIKE 'trg\\_zy\\_lacrado\\_%') ORDER BY 1, 2`,
      )).rows.filter((r) => /pedido|produto|var_/.test(r.n));
      expect(trg.map((r) => `${r.t}|${r.n}|${r.fn}|${r.en}`)).toEqual([
        "ocs_importado_itens|trg_aab_lacrado_pedido|fn_lacrado_oc_item|O",
        "ocs_p_acabado_itens|trg_aab_lacrado_pedido|fn_lacrado_oc_item|O",
        "produto_acabado_variantes|trg_aab_lacrado_var_antes|fn_lacrado_variantes_antes|O",
        "produto_acabado_variantes|trg_zy_lacrado_var_depois|fn_lacrado_variantes_depois|O",
        "produto_importado_variantes|trg_aab_lacrado_var_antes|fn_lacrado_variantes_antes|O",
        "produto_importado_variantes|trg_zy_lacrado_var_depois|fn_lacrado_variantes_depois|O",
        "produtos_acabados|trg_aab_lacrado_produto|fn_lacrado_produto|O",
        "produtos_acabados|trg_aab_lacrado_produto_excluir|fn_lacrado_produto_excluir|O",
        "produtos_importados|trg_aab_lacrado_produto|fn_lacrado_produto|O",
        "produtos_importados|trg_aab_lacrado_produto_excluir|fn_lacrado_produto_excluir|O",
      ]);
      // o gatilho adiado: DEFERRABLE INITIALLY DEFERRED; os outros nao
      for (const r of trg) expect({ n: r.n, dfr: r.dfr, ini: r.ini }).toEqual({ n: r.n, dfr: r.n === "trg_zy_lacrado_var_depois", ini: r.n === "trg_zy_lacrado_var_depois" });
      // a 510000 viva = sentinela do helper
      expect(await lacradoViva(c, "510000")).toBe(true);
    });
  });

  it("19) canons: a pedida e a proporcao leem so as PECAS (numero, texto, 0, lixo, formato), e o canon do card e o da pedida coincidem no vazio", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const canon = async (g: unknown) => (await um<{ r: unknown }>(c, `SELECT public._lacrado_pedida_canon($1::jsonb) AS r`, [J(g)])).r;
      const cel = (n: unknown) => ({ pedida: n, recebida: 9, defeito: 9 });
      expect(await canon({ "0": { "38|P": cel(5), "40|M": cel("3"), "42|G": cel(0) }, "1": { "38|P": cel(0) }, "2": {} })).toEqual({ "0": { "38|P": 5, "40|M": 3 } });
      expect(await canon({ "0": { "38|P": cel("abc"), "40|M": cel(null), "42|G": cel(-4), "44|GG": 7, "34|PPP": "x" }, "1": "lixo", "2": [1, 2] })).toEqual({});
      expect(await canon({ "0": { "38|P": { pedida: 2.6 } } })).toEqual({ "0": { "38|P": 3 } });
      expect(await canon(null)).toEqual({});
      expect(await canon([])).toEqual({});
      expect(await canon({ "0": { "38|P": { recebida: 5 } } })).toEqual({}); // sem a chave pedida
      const prop = async (g: unknown) => (await um<{ r: unknown }>(c, `SELECT public._lacrado_prop_canon($1::jsonb) AS r`, [J(g)])).r;
      expect(await prop({ "38|P": 1, "40|M": "2", "42|G": 0, "44|GG": -1, "34|PPP": "x" })).toEqual({ "38|P": 1, "40|M": 2 });
      expect(await prop(null)).toEqual({});
      // o canon do card: linha sem peca some (nao vira {"1": {}})
      const b = await base(c);
      const pr = await criaProduto(c, "pa", b);
      await semJwt(c, async () => {
        await c.query(`UPDATE public.modelo_grades SET grades = '{"38|P": 0}'::jsonb, grade_total = 0 WHERE modelo_id = $1 AND variante_numero = 1`, [pr.modelo]);
      });
      const cg = (await um<{ r: unknown }>(c, `SELECT public._lacrado_card_grade_canon($1::uuid) AS r`, [pr.modelo])).r;
      expect(cg).toEqual({ "0": { "38|P": 5, "40|M": 5 } });
      const semGrade = (await um<{ r: unknown }>(c, `SELECT public._lacrado_card_grade_canon($1::uuid) AS r`, [null])).r;
      expect(semGrade).toEqual({});
    });
  });

  it("20) os 3 arquivos da 510000 existem (migration, _down FREIO, _down_drop) e o _down e o _down_drop fecham a ida e volta: FREIO libera a trava da pedida (o card lacrado segue com a da grade, 480000: mao dupla da 999740), _down_drop apaga tudo", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { aplicarArquivo } = await import("./mig-txn");
      const b = await base(c);
      const p = await palco(c, "pa", b, [1]);
      const muda = async (): Promise<Res> => {
        const est = await estado(c, p);
        return salvaOc(c, p, troca(est, itemDe(est, p, 1), comCelula(itemDe(est, p, 1), "0", "38|P", 6)));
      };
      pedidoTravado(await muda(), p.prods[1].nome);
      // FREIO: as 5 funcoes de gatilho viram passa-direto; os gatilhos ficam, inertes
      await aplicarArquivo(c, LACRADO_ARQ["510000"].down);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await lacradoViva(c, "510000")).toBe(false);
      // Deploy E (d, 999740; docs/regras/produto-acabado-importado.md "Grade do PA/PI <-> card em mao dupla"; docs/regras/lacrado.md, paragrafo "Produto->card e card->produto passam por `_e1_grade_gravar`": `fn_lacrado_grade`
      // dispara em cima do espelho e, com o card lacrado e a grade MUDANDO, o Salvar inteiro e recusado com `lacrado_grade_travada`): a pedida do item vai ao PRODUTO e ao CARD; o FREIO da 510000 solta so a trava da PEDIDA
      // (e a do produto), e o card lacrado segue com a trava da GRADE (480000): a mesma mudanca agora recusa com `lacrado_grade_travada` (42501, DETAIL = quem lacrou), nao passa. Na volta do 64o o FREIO da 480000 vem logo
      // depois (deploys-e-volta.md: 510000_down -> 500000_down -> 480000_down): quem faz a volta inteira solta as duas, so a 510000 nao basta.
      gradeTravada(await muda());
      // soltando tambem a 480000 (so dentro deste savepoint; a 480000 segue de pe no fim do teste) a pedida grava
      await c.query("SAVEPOINT lp_480_freio");
      await aplicarArquivo(c, LACRADO_ARQ["480000"].down);
      await c.query("SET LOCAL lock_timeout = '3s'");
      sucesso(await muda());
      await c.query("ROLLBACK TO SAVEPOINT lp_480_freio");
      await c.query("RELEASE SAVEPOINT lp_480_freio");
      // idempotente: 2a vez = no-op
      await aplicarArquivo(c, LACRADO_ARQ["510000"].down);
      // ida de novo (volta a travar) depois do FREIO: ida -> volta -> ida
      await aplicarArquivo(c, LACRADO_ARQ["510000"].mig);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await lacradoViva(c, "510000")).toBe(true);
      // reaplicar com tudo no lugar: no-op
      await aplicarArquivo(c, LACRADO_ARQ["510000"].mig);
      await c.query("SET LOCAL lock_timeout = '3s'");
      // _down_drop sem o FREIO antes recusa (P0001) e NADA muda
      await c.query("SAVEPOINT lp_dd");
      let recusou = "";
      try {
        await aplicarArquivo(c, LACRADO_ARQ["510000"].downDrop!);
      } catch (e) {
        recusou = String((e as { message?: string }).message ?? "");
      }
      await c.query("ROLLBACK TO SAVEPOINT lp_dd");
      expect(recusou).toMatch(/lacrado510_dd/);
      expect(await lacradoViva(c, "510000")).toBe(true);
      // FREIO + _down_drop: tudo some
      await aplicarArquivo(c, LACRADO_ARQ["510000"].down);
      await aplicarArquivo(c, LACRADO_ARQ["510000"].downDrop!);
      await c.query("SET LOCAL lock_timeout = '3s'");
      const sobra = (await um<{ n: string }>(c,
        `SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('_lacrado_pedida_canon', '_lacrado_prop_canon', '_lacrado_card_grade_canon', '_lacrado_card_do_produto',
                  'fn_lacrado_oc_item', 'fn_lacrado_produto', 'fn_lacrado_produto_excluir', 'fn_lacrado_variantes_antes', 'fn_lacrado_variantes_depois'))
              + (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_aab_lacrado_pedido', 'trg_aab_lacrado_produto', 'trg_aab_lacrado_produto_excluir', 'trg_aab_lacrado_var_antes', 'trg_zy_lacrado_var_depois')) AS n`)).n;
      expect(Number(sobra)).toBe(0);
      // a 480000 segue de pe (a 510000 nao mexe nela)
      expect(await lacradoViva(c, "480000")).toBe(true);
    });
  });

  it("10c) [pa] item de produto lacrado so ENTRA com qtd_total = soma da pedida (M4): avulso com a pedida igual a grade do card mas qtd_total 0 = lacrado_pedido_difere; com a soma certa entra", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const b = await base(c);
      const lac = await criaProduto(c, "pa", b); // card: 5+5 / 3+3 = 16 pecas
      await lacra(c, lac.modelo);
      const p = await palco(c, "pa", b, []);
      const est = await estado(c, p);
      const antes = await foto(c, p);
      const cel = (n: number) => ({ pedida: n, recebida: 0, defeito: 0 });
      const g = { "0": { "38|P": cel(5), "40|M": cel(5) }, "1": { "38|P": cel(3), "40|M": cel(3) } };
      const avulso = (qtd: number): Item => ({ produto_acabado_id: lac.id, nome_produto: lac.nome, qtd_total: qtd, valor_unitario: 20, desconto_pct: 0, grade_proporcao: PROP, grade_detalhe: g, variantes: [] });
      // o Salvar so confere soma = total quando o total e > 0: total 0 com a grade cheia passava; a trava fecha esse furo
      pedidoDifere(await salvaOc(c, p, [...est, avulso(0)]), lac.nome);
      expect(await foto(c, p)).toEqual(antes);
      expect(await nItens(c, p)).toBe(3);
      sucesso(await salvaOc(c, p, [...est, avulso(16)]));
      expect(await nItens(c, p)).toBe(4);
    });
  });

  for (const fam of FAMS) {
    it(`21) [${fam}] excluir o CARD de produto lacrado que esta numa OC = 42501 lacrado_card_excluir (o modelo_id do produto e o item da OC ficam); lote com 1 lacrado recusa tudo; card aberto/reaberto COM OC = 42501 card_com_oc (999803); card sem OC exclui; sem JWT exclui`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const b = await base(c);
        const p = await palco(c, fam, b, [1]); // 3 produtos na OC; so o card do 2o lacrado
        const livre = await criaProduto(c, fam, b); // card aberto com produto FORA de qualquer OC
        const apaga = (user: string, ids: (string | null)[]) => chama(c, user, `DELETE FROM public.modelos WHERE id = ANY($1::uuid[]) RETURNING id AS r`, [ids]);
        const cardExiste = async (m: string | null) => semJwt(c, async () => (await c.query(`SELECT 1 FROM public.modelos WHERE id = $1`, [m])).rowCount === 1);
        const nomeDe = async (m: string | null) => semJwt(c, async () => (await um<{ nome: string }>(c, `SELECT nome FROM public.modelos WHERE id = $1`, [m])).nome);
        const nomeCard = await nomeDe(p.prods[1].modelo);
        const numeroOc = await semJwt(c, async () => (await um<{ n: string }>(c, `SELECT numero::text AS n FROM public.${F[fam].oc} WHERE id = $1`, [p.oc])).n);
        const itens0 = await foto(c, p);
        const recusa = (r: Res) => {
          const e = erro(r);
          expect({ code: e.code, msg: e.msg, detail: e.detail, hint: e.hint }).toEqual({ code: "42501", msg: "lacrado_card_excluir", detail: NOME_LACRA, hint: nomeCard });
        };
        // card ABERTO (ou reaberto) com o produto na OC: a 999803 (seg-b) recusa; DETAIL = numero da OC, HINT = nome do card; o vinculo e o item da OC ficam
        const recusaOc = async (r: Res, m: string | null) => {
          const e = erro(r);
          expect({ code: e.code, msg: e.msg, detail: e.detail, hint: e.hint }).toEqual({ code: "42501", msg: "card_com_oc", detail: numeroOc, hint: await nomeDe(m) });
          expect(await cardExiste(m)).toBe(true);
          expect(await foto(c, p)).toEqual(itens0);
        };
        // 1 lacrado: recusa (o Lacrado vence o card_com_oc: gatilho anterior); o vinculo do produto NAO e zerado pela FK e o item da OC fica
        recusa(await apaga(U.ed, [p.prods[1].modelo]));
        expect(await cardExiste(p.prods[1].modelo)).toBe(true);
        expect(await modeloDe(c, fam, p.prods[1].id)).toBe(p.prods[1].modelo);
        expect(await foto(c, p)).toEqual(itens0);
        // lote: o card livre (sem OC, passaria sozinho) + o lacrado (1) = recusa tudo; o livre tambem fica
        recusa(await apaga(U.ed, [livre.modelo, p.prods[1].modelo]));
        expect(await cardExiste(livre.modelo)).toBe(true);
        expect(await modeloDe(c, fam, livre.id)).toBe(livre.modelo);
        // card ABERTO com o produto na OC: recusa card_com_oc (era "exclui sozinho" antes da 999803)
        await recusaOc(await apaga(U.ed, [p.prods[2].modelo]), p.prods[2].modelo);
        expect(await modeloDe(c, fam, p.prods[2].id)).toBe(p.prods[2].modelo);
        // controle: o card SEM produto em OC exclui sozinho (a FK solta o vinculo): a recusa acima e da OC, nao de excluir card em geral
        const ra = await apaga(U.ed, [livre.modelo]);
        expect(ra.ok && ra.rows.length).toBe(1);
        expect(await cardExiste(livre.modelo)).toBe(false);
        expect(await modeloDe(c, fam, livre.id)).toBeNull();
        // reaberto (produto ainda na OC): o Lacrado nao barra mais, mas o card_com_oc barra
        await reabre(c, p.prods[1].modelo);
        await recusaOc(await apaga(U.ed, [p.prods[1].modelo]), p.prods[1].modelo);
        expect(await modeloDe(c, fam, p.prods[1].id)).toBe(p.prods[1].modelo);
        // sem JWT (psql, migration): exclui ate o card com OC e o lacrado; a FK solta o vinculo e o item da OC fica
        await semJwt(c, async () => c.query(`DELETE FROM public.modelos WHERE id = $1`, [p.prods[2].modelo]));
        expect(await cardExiste(p.prods[2].modelo)).toBe(false);
        expect(await modeloDe(c, fam, p.prods[2].id)).toBeNull();
        expect(await foto(c, p)).toEqual(itens0);
        await lacra(c, p.prods[0].modelo);
        await semJwt(c, async () => c.query(`DELETE FROM public.modelos WHERE id = $1`, [p.prods[0].modelo]));
        expect(await cardExiste(p.prods[0].modelo)).toBe(false);
        expect(await modeloDe(c, fam, p.prods[0].id)).toBeNull();
      });
    });
  }
});

// ─── apoio dos casos que repetem o mesmo palco (cada controle gasta o palco aberto) ───
async function recriaProdutos(c: PgClient, fam: Fam, b: Base, p: Palco): Promise<Prod[]> {
  void p;
  const out: Prod[] = [];
  for (let i = 0; i < 3; i++) out.push(await criaProduto(c, fam, b));
  return out;
}
async function produtosDaOc(c: PgClient, fam: Fam, oc: string, modelo: Prod[]): Promise<Prod[]> {
  void modelo;
  const rows = await semJwt(c, async () => (await c.query(`SELECT i.${F[fam].pcol} AS id, pr.modelo_id AS modelo, pr.nome FROM public.${F[fam].itens} i JOIN public.${F[fam].prod} pr ON pr.id = i.${F[fam].pcol} WHERE i.oc_id = $1 ORDER BY i.ordem`, [oc])).rows);
  return rows.map((r) => ({ id: r.id, modelo: r.modelo, nome: r.nome }));
}
