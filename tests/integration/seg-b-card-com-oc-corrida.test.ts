// Segurança do Deploy E, parte (b) — Tarefa 4 (20261231999803): CORRIDA REAL (2 conexões, COMMIT de verdade, na cópia local) entre excluir o card e criar o item de OC do produto dele.
// Molde: lacrado-corrida-excluir.test.ts. O gatilho `trg_aac_oc_card_excluir` trava o produto (FOR UPDATE) ANTES de olhar o item; quem cria o item trava o mesmo produto.
//   1) Fazer pedido (A) segura; o DELETE do card (B) ESPERA; A confirma; B recebe 42501 `card_com_oc` com o número da OC; card, produto e item ficam.
//   2) Ordem inversa: o DELETE (B) segura; o Fazer pedido (A) ESPERA o produto; B confirma; A recebe o resultado (medido e escrito aqui); o card não existe e o estado fica coerente.
//   3) e 4) o mesmo com `salvar_oc_p_acabado_itens` (item NOVO): esse caminho trava o card antes do produto e também enfileira o card no kanban (FK para `modelos`, KEY SHARE).
// Em nenhuma ordem sobra card apagado COM item de OC comitado ANTES da exclusão. `40P01` ou `P0409` num dos dois é aceito se nada gravou errado (o teste mede e registra qual saiu).
// ⚠️ Faz COMMIT de verdade: só em 127.0.0.1:54422, dados com a marca `LCORRIDA <código>` na Loja Teste, apagados no `afterAll` (a contagem por marca é conferida antes e depois).
// Exige a 999803 aplicada DE VERDADE na cópia (o teste nunca aplica migration de vez): sem ela, ou sem a frente do Lacrado, PULA com aviso `[seg-b-card-com-oc-corrida] PULADO: ...`.
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import type { Client } from "pg";
import { avaliaBancoAplicado, conecta, entra, dispara, esperaBloqueio, pidDe, Cena, SQL, J, cabecalhoPa, existeCard, type Res } from "./lacrado-corrida-helpers";

const banco = await avaliaBancoAplicado();
let temTrava = false;
if (banco.ok) {
  const c = await conecta();
  try {
    temTrava = (
      await c.query(
        `SELECT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
                         WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = 'trg_aac_oc_card_excluir' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                           AND position('''card_com_oc''' in pg_get_functiondef(p.oid)) > 0) AS ok`,
      )
    ).rows[0].ok as boolean;
  } finally {
    await c.end().catch(() => {});
  }
}
const pula = !banco.ok ? banco.motivo : !temTrava ? "a 999803 (trg_aac_oc_card_excluir) nao esta aplicada de verdade na copia - aplique (so voce, fora do teste) e rode de novo" : "";
if (pula) console.warn(`[seg-b-card-com-oc-corrida] PULADO: ${pula}`);
const descreve = describe.skipIf(pula !== "");

const APAGAR = SQL.apagarCard;
const PEDIDO = `SELECT public.fazer_pedido_p_acabado($1::jsonb) AS r`;
const sucessoDe = (r: Res): any => {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg} | ${r.detail} | ${r.hint}`);
  return r.rows;
};
const erroDe = (r: Res): Extract<Res, { ok: false }> => {
  if (r.ok) throw new Error("esperava erro, mas passou");
  return r;
};
/** O que e aceito como resultado do perdedor da corrida (nada gravou errado): deadlock desfeito pelo Postgres ou conflito de versao. */
const ACEITOS = ["40P01", "P0409"];

const itensDoProduto = async (c: Client, prod: string): Promise<number> => (await c.query(`SELECT count(*)::int AS n FROM public.ocs_p_acabado_itens WHERE produto_acabado_id = $1`, [prod])).rows[0].n as number;
const cardDoProduto = async (c: Client, prod: string): Promise<string | null> => (await c.query(`SELECT modelo_id AS m FROM public.produtos_acabados WHERE id = $1`, [prod])).rows[0].m as string | null;
const numeroDaOc = async (c: Client, oc: string): Promise<string> => (await c.query(`SELECT numero FROM public.ocs_p_acabado WHERE id = $1`, [oc])).rows[0].numero as string;
const itensEstado = async (c: Client, oc: string): Promise<Array<Record<string, any>>> =>
  (await c.query(`SELECT to_jsonb(i) AS r FROM public.ocs_p_acabado_itens i WHERE i.oc_id = $1 ORDER BY i.ordem`, [oc])).rows.map((x) => x.r);

/** Quantas linhas com a marca da rodada existem (tudo o que a cena cria; depois do `limpa` TUDO tem de dar 0). */
async function contaMarca(c: Client, marca: string, ids: string[]): Promise<Record<string, number>> {
  const like = `%${marca}%`;
  const n = async (sql: string, p: unknown[] = [like]): Promise<number> => Number((await c.query(sql, p as any[])).rows[0].n);
  return {
    modelos: await n(`SELECT count(*) AS n FROM public.modelos WHERE nome LIKE $1`),
    produtos: await n(`SELECT count(*) AS n FROM public.produtos_acabados WHERE nome LIKE $1`),
    itens_de_oc: await n(`SELECT count(*) AS n FROM public.ocs_p_acabado_itens WHERE nome_produto LIKE $1`),
    ocs: await n(`SELECT count(*) AS n FROM public.ocs_p_acabado o WHERE EXISTS (SELECT 1 FROM public.ocs_p_acabado_itens i WHERE i.oc_id = o.id AND i.nome_produto LIKE $1)`),
    cad: await n(`SELECT count(*) AS n FROM public.cad c JOIN public.modelos m ON m.id = c.modelo_id WHERE m.nome LIKE $1`),
    usuarios: await n(`SELECT count(*) AS n FROM public.users WHERE nome LIKE $1 OR id = ANY($2::uuid[])`, [like, ids]),
    auth_users: await n(`SELECT count(*) AS n FROM auth.users WHERE id = ANY($1::uuid[])`, [ids]),
    permissoes: await n(`SELECT count(*) AS n FROM public.user_permissions WHERE user_id = ANY($1::uuid[])`, [ids]),
    grupos: await n(`SELECT count(*) AS n FROM public.grupos_produto WHERE nome LIKE $1`),
    categorias: await n(`SELECT count(*) AS n FROM public.categorias_produto WHERE nome LIKE $1`),
    empresas: await n(`SELECT count(*) AS n FROM public.empresas WHERE nome_fantasia LIKE $1`),
    cores: await n(`SELECT count(*) AS n FROM public.cores WHERE nome LIKE $1`),
    auditoria: await n(`SELECT count(*) AS n FROM public.audit_log WHERE coalesce(descricao, '') LIKE $1 OR dados::text LIKE $1`),
  };
}

descreve(`seg-b-card-com-oc-corrida (999803) - excluir o card x criar o item da OC, 2 conexoes${pula ? ` - PULADO: ${pula}` : ""}`, () => {
  const cena = new Cena();
  let dono: Client; // SEM JWT: prepara, le o resultado e observa quem espera
  let A: Client; // o editor (`ed`): cria o item de OC
  let B: Client; // o editor (`ed`): exclui o card
  let semMarcaAntes = true;

  beforeAll(async () => {
    dono = await conecta();
    const antes = await contaMarca(dono, cena.marca, Object.values(cena.u));
    semMarcaAntes = Object.values(antes).every((x) => x === 0);
    await cena.prepara(dono);
    A = await conecta();
    B = await conecta();
    for (const c of [A, B]) await c.query("SET lock_timeout = '20s'"); // rede de seguranca: um caso que travar nao pendura a rodada
    await entra(A, cena.u.ed);
    await entra(B, cena.u.ed);
  }, 60000);

  afterEach(async () => {
    for (const c of [A, B]) await c?.query("ROLLBACK").catch(() => {});
  });

  afterAll(async () => {
    for (const c of [A, B]) await c?.query("ROLLBACK").catch(() => {});
    try {
      if (dono) await cena.limpa(dono);
    } finally {
      for (const c of [A, B, dono]) await c?.end().catch(() => {});
    }
  }, 120000);

  /** Item NOVO (do produto `p`) no formato do Salvar da OC: o mesmo que o Fazer pedido grava, sem id. */
  const itemNovo = async (p: { id: string }): Promise<Record<string, any>> => {
    const r = await dono.query(`SELECT public._ocpa_item_de_produto($1::uuid, $2::uuid) AS r`, [(await dono.query(`SELECT tenant_id FROM public.produtos_acabados WHERE id = $1`, [p.id])).rows[0].tenant_id, p.id]);
    return { ...(r.rows[0].r as Record<string, any>), produto_acabado_id: p.id };
  };

  it("1) Fazer pedido (A) segura; o DELETE do card (B) ESPERA; A confirma; B recebe card_com_oc com o numero da OC; card, produto e item ficam", async () => {
    const p = await cena.criaProdutoPa(dono, "corrida oc1");
    const ped = { empresa_id: (await dono.query(`SELECT empresa_id AS e FROM public.produtos_acabados WHERE id = $1`, [p.id])).rows[0].e, data_pedido: "2026-02-01", data_prevista: "2026-03-01", prazo_pagamento: "30", produto_ids: [p.id] };
    await A.query("BEGIN");
    const oc = sucessoDe(await dispara(A, PEDIDO, [J([ped])]))[0].r[0].oc_id as string; // A cria o pedido e segura (sem COMMIT)
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, APAGAR, [p.modelo]);
    expect(await esperaBloqueio(dono, pidB), "o DELETE do card tem de ESPERAR o pedido de A").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    const e = erroDe(rB);
    expect({ code: e.code, msg: e.msg, detail: e.detail, hint: e.hint }, "sem deadlock: card e produto sao travados na mesma ordem").toEqual({
      code: "42501", msg: "card_com_oc", detail: await numeroDaOc(dono, oc), hint: p.nome,
    });
    await B.query("ROLLBACK");
    expect(await existeCard(dono, p.modelo)).toBe(true);
    expect(await cardDoProduto(dono, p.id)).toBe(p.modelo);
    expect(await itensDoProduto(dono, p.id)).toBe(1);
  }, 60000);

  it("2) ordem inversa: o DELETE (B) segura; o Fazer pedido (A) ESPERA o produto; B confirma; o card nao existe e NAO sobra item comitado de card apagado por engano", async () => {
    const p = await cena.criaProdutoPa(dono, "corrida oc2");
    const ped = { empresa_id: (await dono.query(`SELECT empresa_id AS e FROM public.produtos_acabados WHERE id = $1`, [p.id])).rows[0].e, data_pedido: "2026-02-01", data_prevista: "2026-03-01", prazo_pagamento: "30", produto_ids: [p.id] };
    await B.query("BEGIN");
    expect((await dispara(B, APAGAR, [p.modelo])).ok, "sem OC ainda: o DELETE do card passa (B segura)").toBe(true);
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, PEDIDO, [J([ped])]);
    expect(await esperaBloqueio(dono, pidA), "o Fazer pedido tem de ESPERAR o produto (travado pelo gatilho)").toBe(true);
    await B.query("COMMIT");
    const rA = await pA;
    // MEDIDO: depois do COMMIT de B o pedido e criado num produto SEM card (o card ja nao existia quando o item nasceu). Se vier outra coisa, o teste registra.
    const resultadoA = rA.ok ? "ok" : rA.code;
    console.info(`[seg-b-card-com-oc-corrida] ordem inversa (Fazer pedido): A recebeu ${resultadoA}${rA.ok ? "" : ` (${rA.msg})`}`);
    if (rA.ok) await A.query("COMMIT");
    else {
      expect(ACEITOS, `A recebeu ${rA.code}: ${rA.msg}`).toContain(rA.code);
      await A.query("ROLLBACK");
    }
    expect(await existeCard(dono, p.modelo), "o card foi apagado por B").toBe(false);
    expect(await cardDoProduto(dono, p.id), "o produto ficou sem card").toBeNull();
    expect(await itensDoProduto(dono, p.id), "o item existe so se A teve sucesso").toBe(rA.ok ? 1 : 0);
  }, 60000);

  it("3) item NOVO pelo Salvar da OC (A) segura; o DELETE do card (B) ESPERA; A confirma; B recebe card_com_oc", async () => {
    const p0 = await cena.criaProdutoPa(dono, "corrida oc3a");
    const p1 = await cena.criaProdutoPa(dono, "corrida oc3b");
    const oc = await cena.fazPedidoPa(dono, [p0]);
    const cab = await cabecalhoPa(dono, oc);
    const est = await itensEstado(dono, oc);
    const novo = await itemNovo(p1);
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.salvarOcPa, [oc, J(cab), J([...est, novo]), null])); // A cria o item de p1 e segura (sem COMMIT)
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, APAGAR, [p1.modelo]);
    expect(await esperaBloqueio(dono, pidB), "o DELETE do card tem de ESPERAR o Salvar da OC").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    if (!rB.ok && ACEITOS.includes(rB.code)) {
      console.info(`[seg-b-card-com-oc-corrida] item novo, DELETE perdeu a corrida com ${rB.code}`);
    } else {
      const e = erroDe(rB);
      expect({ code: e.code, msg: e.msg, detail: e.detail, hint: e.hint }).toEqual({ code: "42501", msg: "card_com_oc", detail: await numeroDaOc(dono, oc), hint: p1.nome });
    }
    await B.query("ROLLBACK");
    expect(await existeCard(dono, p1.modelo)).toBe(true);
    expect(await itensDoProduto(dono, p1.id)).toBe(1);
  }, 60000);

  it("4) item NOVO, ordem inversa: o DELETE (B) segura; o Salvar da OC (A) ESPERA o card; B confirma; A recebe P0409 (ou 40P01) e NENHUM item e gravado; o card nao existe", async () => {
    const p0 = await cena.criaProdutoPa(dono, "corrida oc4a");
    const p1 = await cena.criaProdutoPa(dono, "corrida oc4b");
    const oc = await cena.fazPedidoPa(dono, [p0]);
    const cab = await cabecalhoPa(dono, oc);
    const est = await itensEstado(dono, oc);
    const novo = await itemNovo(p1);
    await B.query("BEGIN");
    expect((await dispara(B, APAGAR, [p1.modelo])).ok, "p1 ainda sem OC: o DELETE passa (B segura)").toBe(true);
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.salvarOcPa, [oc, J(cab), J([...est, novo]), null]);
    expect(await esperaBloqueio(dono, pidA), "o Salvar da OC tem de ESPERAR o card (travado por B)").toBe(true);
    await B.query("COMMIT");
    const rA = await pA;
    console.info(`[seg-b-card-com-oc-corrida] item novo, ordem inversa: A recebeu ${rA.ok ? "ok" : `${rA.code} (${rA.msg})`}`);
    if (rA.ok) await A.query("COMMIT");
    else {
      expect(ACEITOS, `A recebeu ${rA.code}: ${rA.msg}`).toContain(rA.code);
      await A.query("ROLLBACK");
    }
    expect(await existeCard(dono, p1.modelo), "o card foi apagado por B").toBe(false);
    expect(await itensDoProduto(dono, p1.id), "o item existe so se A teve sucesso").toBe(rA.ok ? 1 : 0);
    expect(await itensDoProduto(dono, p0.id), "o item de p0 segue").toBe(1);
  }, 60000);

  it("limpeza: a rodada comecou sem nenhuma linha com a marca e, depois do limpa, nao sobra NENHUMA (contagem por marca)", async () => {
    expect(semMarcaAntes, "a marca da rodada e unica: nada com ela antes de comecar").toBe(true);
    await cena.limpa(dono);
    const depois = await contaMarca(dono, cena.marca, Object.values(cena.u));
    expect(depois, "nada sobra com a marca depois da limpeza").toEqual(Object.fromEntries(Object.keys(depois).map((k) => [k, 0])));
  }, 120000);
});
