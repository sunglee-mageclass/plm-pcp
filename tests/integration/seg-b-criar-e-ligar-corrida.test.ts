// Segurança do Deploy E, parte (b) — Tarefa 6 (20261231999804): CORRIDAS REAIS (2 conexões, COMMIT de verdade, na cópia local).
//   1) duas pessoas criam produto para o MESMO card: 1 produto só; a outra recebe card_ja_tem_produto (ou 23505), nunca 2.
//   2) I-4 / R-8: A troca a origem do card (revenda -> interno) e B entra em OC com o produto dele, nas 3 portas (Fazer pedido, Salvar da OC com item novo, Vincular a OC),
//      nas 2 ordens. Quem chega depois ESPERA o outro (FOR SHARE do card no gatilho do item). Resultado: B recebe oc_card_interno, ou A recebe origem_com_oc. NUNCA sobra item de OC
//      em card Interno (40P01 sem gravar é aceito; se sobrar item, o teste FALHA).
//   3) (rodada 1, M-1) A troca a origem do card para Interno SEM COMMIT e B liga ao mesmo card um produto que ja esta numa OC (UPDATE direto de modelo_id): B ESPERA a troca
//      (FOR SHARE do card em fn_seg_vinculo_origem) e, depois do COMMIT de A, recebe vinculo_origem_interno; na outra ordem, A (troca) espera o ligar e recebe origem_com_oc.
//   4) (rodada 1, M-2) PI: troca de origem x Fazer pedido do Importado. 5) (rodada 1, M-2) ligar x Salvar da OC: as portas travam a linha do PRODUTO (FOR UPDATE), o UPDATE de
//      modelo_id segura essa mesma linha: um espera o outro e o gatilho seguinte relê o estado novo (oc_card_interno / vinculo_origem_interno). Nunca sobra item de OC em card Interno.
// ⚠️ Faz COMMIT de verdade: só em 127.0.0.1:54422, dados com a marca `LCORRIDA <código>` na Loja Teste, apagados no `afterAll` (contagem por marca antes e depois).
// Exige a 999804 aplicada DE VERDADE na cópia (o teste nunca aplica migration de vez): sem ela PULA com aviso `[seg-b-criar-e-ligar-corrida] PULADO: ...`.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import type { Client } from "pg";
import { avaliaBancoAplicado, conecta, entra, sai, dispara, esperaBloqueio, pidDe, Cena, SQL, J, cabecalhoPa, existeCard, T, PROP, type Res } from "./lacrado-corrida-helpers";

vi.setConfig({ testTimeout: 240000 }); // a copia e compartilhada com outras frentes
const banco = await avaliaBancoAplicado();
let temRpc = false;
if (banco.ok) {
  const c = await conecta();
  try {
    temRpc = (
      await c.query(
        `SELECT (to_regprocedure('public.criar_produto_no_card(text,uuid,jsonb)') IS NOT NULL
                 AND (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_aad_vinculo_origem', 'trg_aad_oc_card_interno') AND NOT tgisinternal AND tgenabled = 'O') = 4
                 AND position('''oc_card_interno''' in pg_get_functiondef(to_regprocedure('public.fn_seg_oc_card_interno()'))) > 0) AS ok`,
      )
    ).rows[0].ok as boolean;
  } finally {
    await c.end().catch(() => {});
  }
}
const pula = !banco.ok ? banco.motivo : !temRpc ? "a 999804 nao esta aplicada de verdade na copia - aplique (so voce, fora do teste) e rode de novo" : "";
if (pula) console.warn(`[seg-b-criar-e-ligar-corrida] PULADO: ${pula}`);
const descreve = describe.skipIf(pula !== "");

const ACEITOS = ["40P01", "P0409"];
const CRIA = `SELECT public.criar_produto_no_card('pa', $1::uuid, $2::jsonb) AS r`;
const PEDIDO = `SELECT public.fazer_pedido_p_acabado($1::jsonb) AS r`;
const VINCULAR = `SELECT public.vincular_oc_p_acabado($1::uuid, $2::uuid) AS r`;
const TROCA = `UPDATE public.modelos SET origem = 'interno' WHERE id = $1 RETURNING id AS r`;
const itensDoProduto = async (c: Client, prod: string): Promise<number> => (await c.query(`SELECT count(*)::int AS n FROM public.ocs_p_acabado_itens WHERE produto_acabado_id = $1`, [prod])).rows[0].n as number;
const origemDe = async (c: Client, m: string): Promise<string> => (await c.query(`SELECT origem FROM public.modelos WHERE id = $1`, [m])).rows[0].origem as string;
const itemEmCardInterno = async (c: Client, marca: string): Promise<number> =>
  (await c.query(
    `SELECT count(*)::int AS n FROM public.ocs_p_acabado_itens i JOIN public.produtos_acabados p ON p.id = i.produto_acabado_id JOIN public.modelos m ON m.id = p.modelo_id
      WHERE m.origem = 'interno' AND m.nome LIKE $1`, [`%${marca}%`])).rows[0].n as number;
const erroDe = (r: Res): Extract<Res, { ok: false }> => {
  if (r.ok) throw new Error("esperava erro, mas passou");
  return r;
};

async function contaMarca(c: Client, marca: string, ids: string[]): Promise<Record<string, number>> {
  const like = `%${marca}%`;
  const n = async (sql: string, p: unknown[] = [like]): Promise<number> => Number((await c.query(sql, p as any[])).rows[0].n);
  return {
    modelos: await n(`SELECT count(*) AS n FROM public.modelos WHERE nome LIKE $1`),
    produtos: await n(`SELECT count(*) AS n FROM public.produtos_acabados WHERE nome LIKE $1`),
    produtos_pi: await n(`SELECT count(*) AS n FROM public.produtos_importados WHERE nome LIKE $1`),
    itens_de_oc_pi: await n(`SELECT count(*) AS n FROM public.ocs_importado_itens WHERE produto_importado_id IN (SELECT id FROM public.produtos_importados WHERE nome LIKE $1)`),
    itens_de_oc: await n(`SELECT count(*) AS n FROM public.ocs_p_acabado_itens WHERE nome_produto LIKE $1`),
    usuarios: await n(`SELECT count(*) AS n FROM public.users WHERE nome LIKE $1 OR id = ANY($2::uuid[])`, [like, ids]),
    auth_users: await n(`SELECT count(*) AS n FROM auth.users WHERE id = ANY($1::uuid[])`, [ids]),
    permissoes: await n(`SELECT count(*) AS n FROM public.user_permissions WHERE user_id = ANY($1::uuid[])`, [ids]),
    grupos: await n(`SELECT count(*) AS n FROM public.grupos_produto WHERE nome LIKE $1`),
    categorias: await n(`SELECT count(*) AS n FROM public.categorias_produto WHERE nome LIKE $1`),
    empresas: await n(`SELECT count(*) AS n FROM public.empresas WHERE nome_fantasia LIKE $1`),
    cores: await n(`SELECT count(*) AS n FROM public.cores WHERE nome LIKE $1`),
  };
}

descreve(`seg-b-criar-e-ligar-corrida (999804) - 2 conexoes${pula ? ` - PULADO: ${pula}` : ""}`, () => {
  const cena = new Cena();
  const priv = cena as any;
  let dono: Client;
  let A: Client;
  let B: Client;
  let semMarcaAntes = true;
  const meus = { piProds: [] as string[] };
  let piModulo: { mudou: boolean; valor: unknown } = { mudou: false, valor: null }; // a Cena liga produto_acabado e nao produto_importado: o caso 4 liga e devolve
  let seq = 0;
  /** Apaga o que so este arquivo cria (Importado: OCs, produtos); os cards entram em `priv.r.modelos` e saem na limpeza da Cena. ANTES da Cena (as FKs de grupo/empresa). */
  const limpaMeus = async (): Promise<void> => {
    await sai(dono).catch(() => {});
    await dono.query(`DELETE FROM public.ocs_importado WHERE id IN (SELECT oc_id FROM public.ocs_importado_itens WHERE produto_importado_id = ANY($1::uuid[]))`, [meus.piProds]);
    await dono.query(`DELETE FROM public.produtos_importados WHERE id = ANY($1::uuid[])`, [meus.piProds]);
  };
  const comoEd = async <R,>(fn: () => Promise<R>): Promise<R> => {
    await entra(dono, cena.u.ed);
    try {
      return await fn();
    } finally {
      await sai(dono);
    }
  };

  beforeAll(async () => {
    dono = await conecta();
    const antes = await contaMarca(dono, cena.marca, Object.values(cena.u));
    semMarcaAntes = Object.values(antes).every((x) => x === 0);
    await cena.prepara(dono);
    const modPi = (await dono.query(`SELECT modules->'produto_importado' AS v FROM public.tenant_config WHERE tenant_id = $1`, [T])).rows[0].v as unknown;
    if (modPi !== true) {
      piModulo = { mudou: true, valor: modPi };
      await dono.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{"produto_importado": true}'::jsonb WHERE tenant_id = $1`, [T]);
    }
    A = await conecta();
    B = await conecta();
    for (const c of [A, B]) await c.query("SET lock_timeout = '40s'");
    await entra(A, cena.u.ed);
    await entra(B, cena.u.ed);
  }, 120000);

  afterEach(async () => {
    for (const c of [A, B]) await c?.query("ROLLBACK").catch(() => {});
  });

  afterAll(async () => {
    for (const c of [A, B]) await c?.query("ROLLBACK").catch(() => {});
    try {
      if (dono) {
        await limpaMeus();
        await cena.limpa(dono);
        if (piModulo.mudou) {
          await dono.query(
            piModulo.valor === null || piModulo.valor === undefined
              ? `UPDATE public.tenant_config SET modules = modules - 'produto_importado' WHERE tenant_id = $1`
              : `UPDATE public.tenant_config SET modules = modules || jsonb_build_object('produto_importado', $2::jsonb) WHERE tenant_id = $1`,
            piModulo.valor === null || piModulo.valor === undefined ? [T] : [T, JSON.stringify(piModulo.valor)],
          );
        }
      }
    } finally {
      for (const c of [A, B, dono]) await c?.end().catch(() => {});
    }
  }, 240000);

  const dadosProduto = (rotulo: string) => ({ nome: `${cena.marca} ${rotulo}`, grupo_id: priv.base.grupo, categoria_id: priv.base.cat });

  it("1) duas pessoas criam produto para o MESMO card: A segura, B ESPERA, A confirma, B recebe card_ja_tem_produto; 1 produto so", async () => {
    const card = (await dono.query(`INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, 'revenda') RETURNING id`, [T, `${cena.marca} card c1`])).rows[0].id as string;
    priv.r.modelos.push(card);
    await A.query("BEGIN");
    const rA = await dispara(A, CRIA, [card, J(dadosProduto("prod c1 A"))]);
    if (!rA.ok) throw new Error(`A deveria criar: ${rA.code} ${rA.msg}`);
    const idA = rA.rows[0].r as string;
    priv.r.prods.push(idA);
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, CRIA, [card, J(dadosProduto("prod c1 B"))]);
    expect(await esperaBloqueio(dono, pidB), "B tem de ESPERAR A (card travado)").toBe(true);
    await A.query("COMMIT");
    const e = erroDe(await pB);
    expect(["card_ja_tem_produto", "23505"].includes(e.code === "23505" ? "23505" : e.msg), `B recebeu ${e.code}: ${e.msg}`).toBe(true);
    await B.query("ROLLBACK");
    const lig = (await dono.query(`SELECT id FROM public.produtos_acabados WHERE modelo_id = $1`, [card])).rows;
    expect(lig.map((x) => x.id), "1 produto so, o de A").toEqual([idA]);
    expect((await dono.query(`SELECT count(*)::int AS n FROM public.produtos_acabados WHERE nome = $1`, [`${cena.marca} prod c1 B`])).rows[0].n, "o de B nao existe").toBe(0);
  });

  type Porta = "pedido" | "salvar" | "vincular";
  /** Monta o card revenda com produto LIVRE e devolve o SQL da porta + o que precisa saber. */
  async function monta(porta: Porta, rotulo: string) {
    const p = await cena.criaProdutoPa(dono, `${rotulo} p`);
    if (porta === "pedido") {
      const ped = { empresa_id: priv.base.emp, data_pedido: "2026-02-01", data_prevista: "2026-03-01", prazo_pagamento: "30", produto_ids: [p.id] };
      return { p, sql: PEDIDO, params: [J([ped])] as unknown[] };
    }
    const p0 = await cena.criaProdutoPa(dono, `${rotulo} p0`);
    const oc = await cena.fazPedidoPa(dono, [p0]);
    if (porta === "vincular") {
      await dono.query(`UPDATE public.ocs_p_acabado_itens SET produto_acabado_id = NULL WHERE oc_id = $1`, [oc]);
      return { p, sql: VINCULAR, params: [oc, p.id] as unknown[] };
    }
    const cab = await cabecalhoPa(dono, oc);
    const est = (await dono.query(`SELECT to_jsonb(i) AS r FROM public.ocs_p_acabado_itens i WHERE i.oc_id = $1 ORDER BY i.ordem`, [oc])).rows.map((x) => x.r);
    const tenant = (await dono.query(`SELECT tenant_id FROM public.produtos_acabados WHERE id = $1`, [p.id])).rows[0].tenant_id;
    const novo = { ...((await dono.query(`SELECT public._ocpa_item_de_produto($1::uuid, $2::uuid) AS r`, [tenant, p.id])).rows[0].r as Record<string, any>), produto_acabado_id: p.id };
    return { p, sql: SQL.salvarOcPa, params: [oc, J(cab), J([...est, novo]), null] as unknown[] };
  }

  for (const porta of ["pedido", "salvar", "vincular"] as const) {
    it(`2a) ${porta}: A troca a origem para interno e SEGURA; B (${porta}) ESPERA; A confirma; B recebe oc_card_interno; 0 itens do produto; nunca item em card interno`, async () => {
      const { p, sql, params } = await monta(porta, `i4 ${porta} a`);
      await A.query("BEGIN");
      expect((await dispara(A, TROCA, [p.modelo])).ok, "a troca com produto LIVRE passa (regra da E2)").toBe(true);
      const pidB = await pidDe(B);
      await B.query("BEGIN");
      const pB = dispara(B, sql, params);
      expect(await esperaBloqueio(dono, pidB), `${porta} tem de ESPERAR a troca de origem`).toBe(true);
      await A.query("COMMIT");
      const rB = await pB;
      if (!rB.ok && ACEITOS.includes(rB.code)) console.info(`[seg-b-criar-e-ligar-corrida] ${porta} (A segura): B perdeu com ${rB.code}`);
      else {
        const e = erroDe(rB);
        expect({ code: e.code, msg: e.msg }, "B vê a origem NOVA (interno) depois de esperar").toEqual({ code: "P0001", msg: "oc_card_interno" });
      }
      await B.query("ROLLBACK");
      expect(await origemDe(dono, p.modelo)).toBe("interno");
      expect(await itensDoProduto(dono, p.id), "nenhum item do produto em card interno").toBe(0);
      expect(await itemEmCardInterno(dono, cena.marca), "nunca sobra item de OC em card interno").toBe(0);
    });

    it(`2b) ${porta}: B (${porta}) segura; A troca a origem e ESPERA; B confirma; A recebe origem_com_oc (a origem fica); o item de B segue em card nao-interno`, async () => {
      const { p, sql, params } = await monta(porta, `i4 ${porta} b`);
      await B.query("BEGIN");
      const rB = await dispara(B, sql, params);
      if (!rB.ok) throw new Error(`B deveria entrar na OC (card ainda revenda): ${rB.code} ${rB.msg}`);
      const pidA = await pidDe(A);
      await A.query("BEGIN");
      const pA = dispara(A, TROCA, [p.modelo]);
      expect(await esperaBloqueio(dono, pidA), "a troca de origem tem de ESPERAR a porta de B").toBe(true);
      await B.query("COMMIT");
      const rA = await pA;
      if (!rA.ok && ACEITOS.includes(rA.code)) console.info(`[seg-b-criar-e-ligar-corrida] ${porta} (B segura): A perdeu com ${rA.code}`);
      else {
        const e = erroDe(rA);
        expect(e.msg, "A recusa: o produto ja esta numa OC").toMatch(/origem_com_oc/);
      }
      await A.query("ROLLBACK");
      expect(await origemDe(dono, p.modelo), "a origem nao mudou").toBe("revenda");
      expect(await itensDoProduto(dono, p.id), "o item de B existe").toBe(1);
      expect(await itemEmCardInterno(dono, cena.marca)).toBe(0);
    });
  }

  // ───────────────────────────── rodada 1 (M-1, M-2): ligar x troca de origem, PI, ligar x Salvar da OC ─────────────────────────────
  const LIGA = `UPDATE public.produtos_acabados SET modelo_id = $2 WHERE id = $1 RETURNING id AS r`;
  // Deploy E (b), 999890: as sessoes A e B sao `authenticated` e, com a chave viva, o UPDATE direto de modelo_id e negado antes de chegar ao gatilho. Estes casos provam a ORDEM DAS TRAVAS do gatilho
  // (FOR SHARE do card, linha do produto), que vale para qualquer caminho que ligue: a LIGA roda como DONO do banco (RESET ROLE, JWT da sessao mantido) e a sessao volta a `authenticated` depois.
  const disparaLiga = async (S: Client, sql: string, params: unknown[]) => {
    await S.query("RESET ROLE");
    try {
      return await dispara(S, sql, params);
    } finally {
      await S.query("SET ROLE authenticated").catch(() => undefined); // txn abortada: o proximo entra() poe de volta
    }
  };
  const modeloDe = async (c: Client, prod: string): Promise<string | null> => (await c.query(`SELECT modelo_id FROM public.produtos_acabados WHERE id = $1`, [prod])).rows[0].modelo_id as string | null;
  const cardSemProduto = async (origem: "revenda" | "interno", rotulo: string): Promise<string> => {
    const card = (await dono.query(`INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, $3) RETURNING id`, [T, `${cena.marca} card ${rotulo} ${++seq}`, origem])).rows[0].id as string;
    priv.r.modelos.push(card);
    return card;
  };
  const dadosPadrao = (rotulo: string) => {
    const b = priv.base;
    return {
      dados: { nome: `${cena.marca} ${rotulo} ${++seq}`, grupo_id: b.grupo, categoria_id: b.cat, empresa_id: b.emp, qtd_total: 16, grade_proporcao: PROP, valor_unitario: 20 },
      variantes: [10, 6].map((q, i) => ({ ordem: i, peso: 1, qtd: q, cor_id: b.cor[i], cor_apelido_id: null })),
    };
  };
  /** Produto PA SEM card (como o da tela antes do ligar), pela RPC real. */
  const criaPaSemCard = async (rotulo: string): Promise<{ id: string; modelo: string }> => {
    const { dados, variantes } = dadosPadrao(rotulo);
    const id = await comoEd(async () => (await dono.query(`SELECT public.salvar_produto_acabado(null, $1::jsonb, $2::jsonb) AS r`, [J(dados), J(variantes)])).rows[0].r as string);
    priv.r.prods.push(id);
    return { id, modelo: "" };
  };
  /** Produto Importado COM card (criar_card_produto_importado), pelas RPCs reais. */
  const criaPiComCard = async (rotulo: string): Promise<{ id: string; modelo: string }> => {
    const { dados: d0, variantes } = dadosPadrao(rotulo);
    const dados = { ...d0, valor_unitario_m1: 20 }; // o Importado paga por valor_unitario_m1 (o PA, por valor_unitario)
    const id = await comoEd(async () => (await dono.query(`SELECT public.salvar_produto_importado(null, $1::jsonb, $2::jsonb, '[]'::jsonb) AS r`, [J(dados), J(variantes)])).rows[0].r as string);
    meus.piProds.push(id);
    await comoEd(() => dono.query(`SELECT public.criar_card_produto_importado($1::uuid) AS r`, [id]));
    const modelo = (await dono.query(`SELECT modelo_id AS m FROM public.produtos_importados WHERE id = $1`, [id])).rows[0].m as string;
    priv.r.modelos.push(modelo);
    return { id, modelo };
  };

  it("3a) M-1: A troca a origem do card para interno (SEM COMMIT); B liga um produto que esta numa OC ao mesmo card e ESPERA; A confirma; B recebe vinculo_origem_interno; o produto fica solto", async () => {
    const p = await criaPaSemCard("m1a");
    await cena.fazPedidoPa(dono, [{ ...p, nome: "" }]);
    expect(await itensDoProduto(dono, p.id), "o produto esta numa OC").toBe(1);
    const card = await cardSemProduto("revenda", "m1a");
    await A.query("BEGIN");
    expect((await dispara(A, TROCA, [card])).ok, "a troca de um card SEM produto passa").toBe(true);
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = disparaLiga(B, LIGA, [p.id, card]);
    expect(await esperaBloqueio(dono, pidB), "o ligar tem de ESPERAR a troca de origem (FOR SHARE do card)").toBe(true);
    await A.query("COMMIT");
    const e = erroDe(await pB);
    expect({ code: e.code, msg: e.msg }, "B le a origem NOVA (interno) depois de esperar").toEqual({ code: "P0001", msg: "vinculo_origem_interno" });
    await B.query("ROLLBACK");
    expect(await origemDe(dono, card)).toBe("interno");
    expect(await modeloDe(dono, p.id), "o produto com OC NAO foi ligado ao card interno").toBeNull();
    expect(await itemEmCardInterno(dono, cena.marca), "nunca sobra item de OC em card interno").toBe(0);
  });

  it("3b) M-1: B liga o produto com OC (card ainda revenda) e SEGURA; A troca a origem e ESPERA; B confirma; A recebe origem_com_oc; a origem fica", async () => {
    const p = await criaPaSemCard("m1b");
    await cena.fazPedidoPa(dono, [{ ...p, nome: "" }]);
    const card = await cardSemProduto("revenda", "m1b");
    await B.query("BEGIN");
    const rB = await disparaLiga(B, LIGA, [p.id, card]);
    if (!rB.ok) throw new Error(`B deveria ligar (card ainda revenda): ${rB.code} ${rB.msg}`);
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, TROCA, [card]);
    expect(await esperaBloqueio(dono, pidA), "a troca de origem tem de ESPERAR o ligar (card travado)").toBe(true);
    await B.query("COMMIT");
    const rA = await pA;
    if (!rA.ok && ACEITOS.includes(rA.code)) console.info(`[seg-b-criar-e-ligar-corrida] 3b: A perdeu com ${rA.code}`);
    else expect(erroDe(rA).msg, "A recusa: o produto ligado ja esta numa OC").toMatch(/origem_com_oc/);
    await A.query("ROLLBACK");
    expect(await origemDe(dono, card), "a origem nao mudou").toBe("revenda");
    expect(await modeloDe(dono, p.id)).toBe(card);
    expect(await itemEmCardInterno(dono, cena.marca)).toBe(0);
  });

  it("4) M-2 PI: A troca a origem do card (importado -> interno) e SEGURA; B (Fazer pedido do Importado) ESPERA; A confirma; B recebe oc_card_interno; 0 itens", async () => {
    const p = await criaPiComCard("m2pi");
    const ped = { empresa_id: priv.base.emp, data_pedido: "2026-02-01", data_prevista: "2026-03-01", prazo_pagamento: "30", produto_ids: [p.id] };
    await A.query("BEGIN");
    expect((await dispara(A, TROCA, [p.modelo])).ok, "a troca com produto LIVRE passa (regra da E2)").toBe(true);
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, `SELECT public.fazer_pedido_importado($1::jsonb) AS r`, [J([ped])]);
    const esperou = await esperaBloqueio(dono, pidB);
    expect(esperou, `o Fazer pedido do Importado tem de ESPERAR a troca de origem (B ja respondeu: ${esperou ? "-" : JSON.stringify(await pB)})`).toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    if (!rB.ok && ACEITOS.includes(rB.code)) console.info(`[seg-b-criar-e-ligar-corrida] PI: B perdeu com ${rB.code}`);
    else expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }, "B ve a origem NOVA (interno)").toEqual({ code: "P0001", msg: "oc_card_interno" });
    await B.query("ROLLBACK");
    expect(await origemDe(dono, p.modelo)).toBe("interno");
    const n = (await dono.query(`SELECT count(*)::int AS n FROM public.ocs_importado_itens WHERE produto_importado_id = $1`, [p.id])).rows[0].n as number;
    expect(n, "nenhum item do produto em card interno").toBe(0);
  });

  /** Produto LIVRE sem card + uma OC de outro produto (p0): o SQL do Salvar da OC com o item NOVO do produto. */
  async function montaSalvar(rotulo: string) {
    const p = await criaPaSemCard(`${rotulo} p`);
    const p0 = await cena.criaProdutoPa(dono, `${rotulo} p0`);
    const oc = await cena.fazPedidoPa(dono, [p0]);
    const cab = await cabecalhoPa(dono, oc);
    const est = (await dono.query(`SELECT to_jsonb(i) AS r FROM public.ocs_p_acabado_itens i WHERE i.oc_id = $1 ORDER BY i.ordem`, [oc])).rows.map((x) => x.r);
    const tenant = (await dono.query(`SELECT tenant_id FROM public.produtos_acabados WHERE id = $1`, [p.id])).rows[0].tenant_id;
    const novo = { ...((await dono.query(`SELECT public._ocpa_item_de_produto($1::uuid, $2::uuid) AS r`, [tenant, p.id])).rows[0].r as Record<string, any>), produto_acabado_id: p.id };
    return { p, params: [oc, J(cab), J([...est, novo]), null] as unknown[] };
  }

  it("5a) M-2 ligar x Salvar da OC: A liga o produto LIVRE a um card interno (passa) e SEGURA; B (Salvar da OC com o item novo) ESPERA a linha do produto; A confirma; B recebe oc_card_interno", async () => {
    const { p, params } = await montaSalvar("m2a");
    const card = await cardSemProduto("interno", "m2a");
    await A.query("BEGIN");
    expect((await disparaLiga(A, LIGA, [p.id, card])).ok, "produto LIVRE liga a card interno (residuo conhecido ate a chave)").toBe(true);
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.salvarOcPa, params);
    expect(await esperaBloqueio(dono, pidB), "o Salvar da OC tem de ESPERAR o ligar (linha do produto travada)").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    if (!rB.ok && ACEITOS.includes(rB.code)) console.info(`[seg-b-criar-e-ligar-corrida] 5a: B perdeu com ${rB.code}`);
    else expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }, "B ve o card NOVO do produto (interno)").toEqual({ code: "P0001", msg: "oc_card_interno" });
    await B.query("ROLLBACK");
    expect(await modeloDe(dono, p.id)).toBe(card);
    expect(await itensDoProduto(dono, p.id), "nenhum item do produto em card interno").toBe(0);
    expect(await itemEmCardInterno(dono, cena.marca)).toBe(0);
  });

  it("5b) M-2 ligar x Salvar da OC: B (Salvar da OC) SEGURA com o item novo; A tenta ligar o produto a um card interno e ESPERA; B confirma; A recebe vinculo_origem_interno", async () => {
    const { p, params } = await montaSalvar("m2b");
    const card = await cardSemProduto("interno", "m2b");
    await B.query("BEGIN");
    const rB = await dispara(B, SQL.salvarOcPa, params);
    if (!rB.ok) throw new Error(`B deveria salvar a OC (produto solto): ${rB.code} ${rB.msg}`);
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = disparaLiga(A, LIGA, [p.id, card]);
    expect(await esperaBloqueio(dono, pidA), "o ligar tem de ESPERAR o Salvar da OC (linha do produto travada)").toBe(true);
    await B.query("COMMIT");
    const rA = await pA;
    if (!rA.ok && ACEITOS.includes(rA.code)) console.info(`[seg-b-criar-e-ligar-corrida] 5b: A perdeu com ${rA.code}`);
    else expect({ code: erroDe(rA).code, msg: erroDe(rA).msg }, "A ve o produto ja em OC").toEqual({ code: "P0001", msg: "vinculo_origem_interno" });
    await A.query("ROLLBACK");
    expect(await modeloDe(dono, p.id), "o produto com OC segue solto").toBeNull();
    expect(await itensDoProduto(dono, p.id), "o item de B existe").toBe(1);
    expect(await itemEmCardInterno(dono, cena.marca)).toBe(0);
  });

  it("limpeza: a rodada comecou sem nenhuma linha com a marca e, depois do limpa, nao sobra NENHUMA (contagem por marca)", async () => {
    expect(semMarcaAntes, "a marca da rodada e unica: nada com ela antes de comecar").toBe(true);
    await limpaMeus();
    await cena.limpa(dono);
    const depois = await contaMarca(dono, cena.marca, Object.values(cena.u));
    expect(depois, "nada sobra com a marca depois da limpeza").toEqual(Object.fromEntries(Object.keys(depois).map((k) => [k, 0])));
    void existeCard;
  });
});
