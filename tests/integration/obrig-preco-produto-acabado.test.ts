/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 10A (BANCO): o preço do PRODUTO ACABADO e o produto numa transação só
 * (migration 20261231999000: `salvar_produto_acabado_com_preco` + o `_core` interno; nada existente é redefinido).
 *
 * Regra LIGADA via `prepararLoja` (a regra do nível 2 vale na coluna `em_modelagem`, onde o card do produto está). Cada caso: txn nova (`withTx`, BEGIN…ROLLBACK), SÓ na cópia local; a migration entra DENTRO da txn pelo harness
 * quando ainda não está viva na cópia. O CONTROLE vem antes: cada caso de recusa prova primeiro que o `salvar_produto_acabado` SOZINHO recusa naquele palco (senão o caso não provaria nada).
 * O `rev` conferido aqui é o do PRODUTO (`produtos_acabados.rev`), que SOBE a cada gravação (até com preço igual); o do card só sobe se o preço calculado mudar.
 *
 * Os casos de "Como alguém fura?" têm nome `fura_*`. A corrida de 2 conexões (item 7 da tarefa) está em `obrig-preco-produto-acabado-corrida.test.ts`.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, um, ehBancoLocal, semJwt } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { desfazE2SePreciso } from "./e2-grade-helpers";
import {
  OBRIG_FILA, FLUXO, T, U_SUPER, U_COMUM, criarCard, criarCardComprado, entraComo, esperaRecusa, fechaPosicao, ligaModulosComprados, obrigViva, prepararLoja, produtoDoCard, rpc, salvarProduto, dadosProduto,
} from "./obrig-helpers";
import { lerArquivo } from "./audg-helpers";

const RODA = hasDb && ehBancoLocal();
const MIG = "supabase/migrations/20261231999000_obrig_preco_produto_acabado.sql";
const DROP = "supabase/rollback/20261231999000_obrig_preco_produto_acabado_down_drop.sql";
const ENTRADA = OBRIG_FILA.find((e) => e.id === "999000")!;
const A5 = "uuid,jsonb,jsonb,integer,jsonb";
const SIG_WRAP = `public.salvar_produto_acabado_com_preco(${A5})`;
const SIG_CORE = `public._salvar_produto_acabado_com_preco_core(${A5})`;
const OUTRA_LOJA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979"; // "Ave Rara" na cópia local
const j = (v: unknown): string | null => (v === undefined || v === null ? null : JSON.stringify(v));

async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}
/** A 999000 viva nesta txn (se a cópia ainda não a tem, o harness a aplica dentro da txn). */
async function garante(c: Client): Promise<void> {
  exigeBancoLocal();
  await desfazE2SePreciso(c); // a 999720 (Deploy E parte d) redefine o `_core` por cima: este arquivo testa a 999000 EXATA (sem a 720)
  if (!(await obrigViva(c, ENTRADA))) {
    await aplicarArquivo(c, MIG);
    await zeraTravas(c);
  }
}
/** Quem salva (U_COMUM) ganha a permissão de PREÇO (editar `criacao_planejamento:preco_venda`): o `prepararLoja` não a dá. */
async function darPreco(c: Client, uid = U_COMUM): Promise<void> {
  await semJwt(c, async () => {
    await c.query("DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = 'criacao_planejamento:preco_venda'", [uid]);
    await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_planejamento:preco_venda', true, true)", [uid, T]);
  });
}
/** Loja com as chaves exigidas a partir de `em_modelagem` no produto COMPRADO; com `kanbanAuto` TODAS as colunas do fluxo são automáticas (requisito `ordem_criacao_enviada`), no fluxo próprio e no do comprado. */
function lojaComprado(chaves: string[], kanbanAuto: boolean) {
  const req = Object.fromEntries(FLUXO.map((k) => [k, ["ordem_criacao_enviada"]]));
  return { permitidos: chaves, colunas: {}, colunasComprado: Object.fromEntries(chaves.map((k) => [k, "em_modelagem"])), ...(kanbanAuto ? { kanbanAuto: true, requisitos: req } : {}) };
}
interface Palco { card: string; produto: string }
/** Loja com as chaves exigidas, um card de REVENDA com o produto ligado, e quem salva com permissão de preço (ou sem). */
async function prepara(c: Client, chaves: string[], o: { comPreco?: boolean; kanbanAuto?: boolean } = {}): Promise<Palco> {
  await garante(c);
  await ligaModulosComprados(c);
  await prepararLoja(c, lojaComprado(chaves, o.kanbanAuto ?? false));
  if (o.kanbanAuto) {
    // o fluxo do comprado tem requisitos próprios (`revenda_kanban_requisitos`); `prepararLoja` só grava os do próprio
    await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
    await c.query("UPDATE public.tenant_config SET revenda_kanban_requisitos = $2::jsonb WHERE tenant_id = $1", [T, JSON.stringify(Object.fromEntries(FLUXO.map((k) => [k, ["ordem_criacao_enviada"]])))]);
    await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
  }
  const card = await criarCardComprado(c, "revenda");
  if (o.comPreco ?? true) await darPreco(c);
  return { card, produto: await produtoDoCard(c, "revenda", card) };
}
/** Outro produto da MESMA loja (mesma regra), para o controle comparar efeito e retorno. */
async function outro(c: Client): Promise<Palco> {
  const card = await criarCardComprado(c, "revenda");
  return { card, produto: await produtoDoCard(c, "revenda", card) };
}

interface Chamada { trocas?: Record<string, unknown>; dados?: Record<string, unknown>; rev?: number | null; preco?: unknown; como?: "comum" | "super"; imediato?: boolean; variantes?: unknown[] }
/**
 * `salvar_produto_acabado_com_preco` como `authenticated`, num SAVEPOINT, com o `rev` atual do produto (ou o dado; `null` = sem conferência). `_dados` = o que o produto JÁ tem mais as `trocas` (como o Sheet, que reenvia tudo);
 * `imediato` dispara os gatilhos adiados (o COMMIT da requisição: fila do kanban, custo, posição) AINDA como `authenticated`.
 */
async function nova(c: Client, id: string | null, b: Chamada = {}): Promise<any> {
  const rev = b.rev === undefined ? (id ? (await um<{ rev: number }>(c, "SELECT rev FROM public.produtos_acabados WHERE id = $1", [id])).rev : null) : b.rev;
  const dados = b.dados ?? (id ? await dadosProduto(c, "revenda", id, b.trocas ?? {}) : (b.trocas ?? {}));
  await entraComo(c, b.como === "super" ? U_SUPER : U_COMUM);
  await c.query("SAVEPOINT obrig_nova");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query("SELECT public.salvar_produto_acabado_com_preco($1::uuid, $2::jsonb, $3::jsonb, $4::int, $5::jsonb) AS r", [id, JSON.stringify(dados), JSON.stringify(b.variantes ?? []), rev, j(b.preco)]);
    if (b.imediato) await c.query("SET CONSTRAINTS ALL IMMEDIATE");
    await fechaPosicao(c);
    if (b.imediato) await c.query("SET CONSTRAINTS ALL DEFERRED");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT obrig_nova");
    return r.rows[0].r;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT obrig_nova");
    await c.query("RELEASE SAVEPOINT obrig_nova");
    throw e;
  }
}
/** O `salvar_produto_acabado` de 4 argumentos de hoje (o controle), pelo mesmo caminho. */
const hoje = (c: Client, id: string, trocas: Record<string, unknown> = {}, o: { rev?: number | null; imediato?: boolean } = {}) =>
  nova2(c, id, trocas, o);
async function nova2(c: Client, id: string, trocas: Record<string, unknown>, o: { rev?: number | null; imediato?: boolean }): Promise<any> {
  const rev = o.rev === undefined ? (await um<{ rev: number }>(c, "SELECT rev FROM public.produtos_acabados WHERE id = $1", [id])).rev : o.rev;
  const dados = await dadosProduto(c, "revenda", id, trocas);
  await entraComo(c, U_COMUM);
  await c.query("SAVEPOINT obrig_hoje");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query("SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb, $3::int) AS r", [id, JSON.stringify(dados), rev]);
    if (o.imediato) await c.query("SET CONSTRAINTS ALL IMMEDIATE");
    await fechaPosicao(c);
    if (o.imediato) await c.query("SET CONSTRAINTS ALL DEFERRED");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT obrig_hoje");
    return r.rows[0].r;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT obrig_hoje");
    await c.query("RELEASE SAVEPOINT obrig_hoje");
    throw e;
  }
}

interface Estado { prodRev: number; cardRev: number; composicao: string | null; mkA: string | null; mkV: string | null; fxA: string | null; fxV: string | null; pv: string | null; pa: string | null; status: string | null }
async function estado(c: Client, produto: string): Promise<Estado> {
  const r = await um<{ prod_rev: number; card_rev: number; composicao: string | null; mk_a: string | null; mk_v: string | null; fx_a: string | null; fx_v: string | null; pv: string | null; pa: string | null; status: string | null }>(
    c,
    `SELECT pa.rev AS prod_rev, m.rev AS card_rev, pa.composicao, pa.markup_atacado::text AS mk_a, pa.markup_varejo::text AS mk_v, pa.preco_atacado_fixo::text AS fx_a, pa.preco_varejo_fixo::text AS fx_v,
            m.preco_venda::text AS pv, m.preco_atacado::text AS pa, m.status_desenvolvimento AS status
       FROM public.produtos_acabados pa JOIN public.modelos m ON m.id = pa.modelo_id WHERE pa.id = $1`,
    [produto],
  );
  return { prodRev: r.prod_rev, cardRev: r.card_rev, composicao: r.composicao, mkA: r.mk_a, mkV: r.mk_v, fxA: r.fx_a, fxV: r.fx_v, pv: r.pv, pa: r.pa, status: r.status };
}
/** O estado SEM os `rev` (que dependem de quantas gravações cada caminho fez). */
const semRev = (e: Estado): Omit<Estado, "prodRev" | "cardRev"> => { const { prodRev, cardRev, ...resto } = e; void prodRev; void cardRev; return resto; };
const FIXO_VAREJO = { tocar_varejo: true, preco_varejo_fixo: 150 };
const FIXO_HOJE = "public.salvar_precos_fixo_produto_acabado($1::uuid, false, NULL::numeric, true, 150::numeric)";
const colocaValor = async (c: Client, produto: string): Promise<void> => {
  await entraComo(c, null);
  await c.query("UPDATE public.produtos_acabados SET valor_unitario = 50 WHERE id = $1", [produto]);
};

// ───────────────────────────────────────────── 1) _preco vazio = o salvar de hoje ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-produto-acabado — _preco vazio é o salvar de hoje", () => {
  it("preco_nulo_e_o_salvar: _preco NULL, {} , só tocar_* falso e valor sem tocar dão o MESMO retorno (o id do produto) e o MESMO efeito de salvar_produto_acabado de 4 argumentos", async () => {
    await withTx(async (c) => {
      const a = await prepara(c, []);
      const trocas = { composicao: "algodao" };
      const ref = await hoje(c, a.produto, trocas);
      expect(ref).toBe(a.produto);
      const eRef = await estado(c, a.produto);
      for (const preco of [null, {}, { tocar_atacado: false, tocar_varejo: false }, { tocar_varejo: null, preco_varejo_fixo: 77 }]) {
        const b = await outro(c);
        const r = await nova(c, b.produto, { trocas, preco });
        expect(r, JSON.stringify(preco)).toBe(b.produto);
        expect(await estado(c, b.produto), JSON.stringify(preco)).toEqual(eRef);
      }
    });
  });

  it("preco_nulo_json_null_e_id_nulo: o JSON null do _preco também é 'sem preço'; _id NULL sem preço delega (a criação de hoje: sem grupo e categoria recusa com a mensagem DO salvar de hoje)", async () => {
    await withTx(async (c) => {
      const a = await prepara(c, []);
      await expect(rpc(c, "public.salvar_produto_acabado_com_preco($1::uuid, '{}'::jsonb, '[]'::jsonb, NULL::int, 'null'::jsonb)", [a.produto])).resolves.toBe(a.produto);
      for (const preco of [null, {}]) {
        await expect(nova(c, null, { trocas: { nome: "Novo" }, preco }), JSON.stringify(preco)).rejects.toMatchObject({ code: "P0001", message: "Informe grupo e categoria do produto." });
      }
    });
  });
});

// ───────────────────────────────────────────── 2) o lote recusa por OUTRO obrigatório vazio ─────────────────────────────────────────────
for (const kanbanAuto of [false, true]) {
  const AUTO = kanbanAuto ? "kanban automático LIGADO (todas as colunas automáticas) + SET CONSTRAINTS ALL IMMEDIATE como authenticated" : "kanban manual";
  describe.skipIf(!RODA)(`obrig-preco-produto-acabado — recusa do lote desfaz o preço (${AUTO})`, () => {
    it(`recusa_nao_persiste_preco: outro exigido vazio (NCM) + preço enviado junto: P0001, preço NÃO fica salvo e o rev do produto e do card não mudam (o caso que falharia em 2 chamadas)`, async () => {
      await withTx(async (c) => {
        const { card, produto } = await prepara(c, ["ncm_preenchido"], { kanbanAuto });
        const trocas = { composicao: "mudou" };
        // CONTROLE: o salvar de hoje sozinho recusa neste palco
        await esperaRecusa(hoje(c, produto, trocas, { imediato: kanbanAuto }), card, ["ncm_preenchido"]);
        const antes = await estado(c, produto);
        await esperaRecusa(nova(c, produto, { trocas, preco: FIXO_VAREJO, imediato: kanbanAuto }), card, ["ncm_preenchido"]);
        expect(await estado(c, produto), "nada gravou: nem preço, nem composição, nem rev do produto, nem rev do card, nem a coluna do kanban").toEqual(antes);
        expect(antes.fxV).toBeNull();
        // e o MESMO preço, por 2 chamadas (preço antes, lote depois), ficaria salvo: é o que a função nova evita
        await rpc(c, FIXO_HOJE, [produto], "comum");
        expect((await estado(c, produto)).fxV, "controle: pelas 2 chamadas de hoje o preço ficou").toBe("150.00");
      });
    });

    it(`preco_exigido_junto_passa: Preço de venda exigido e vazio; mudar outro campo recusa; mandar o preço junto passa e grava preço + campo na mesma transação`, async () => {
      await withTx(async (c) => {
        const { card, produto } = await prepara(c, ["preco_venda_preenchido"], { kanbanAuto });
        const trocas = { composicao: "com preco" };
        // CONTROLE: sem o preço, o salvar de hoje recusa (preço exigido vazio + outra mudança)
        await esperaRecusa(hoje(c, produto, trocas, { imediato: kanbanAuto }), card, ["preco_venda_preenchido"]);
        await esperaRecusa(nova(c, produto, { trocas, preco: null, imediato: kanbanAuto }), card, ["preco_venda_preenchido"]);
        const r = await nova(c, produto, { trocas, preco: FIXO_VAREJO, imediato: kanbanAuto });
        expect(r).toBe(produto);
        const e = await estado(c, produto);
        expect(e.fxV).toBe("150.00");
        expect(e.composicao).toBe("com preco");
        expect(Number(e.pv)).toBe(150);
        expect(e.status, kanbanAuto ? "com o kanban automático o motor leva o card adiante depois do SET CONSTRAINTS (prova que o palco é o do automático)" : "manual: a coluna fica").toBe(kanbanAuto ? "aprovado" : "em_modelagem");
      });
    });

    it(`preco_exigido_junto_e_outro_exigido_vazio: preço exigido preenchido junto, mas OUTRO exigido (NCM) ainda vazio: recusa pelo NCM e o preço NÃO fica (o preço não vale o resto)`, async () => {
      await withTx(async (c) => {
        const { card, produto } = await prepara(c, ["preco_venda_preenchido", "ncm_preenchido"], { kanbanAuto });
        const antes = await estado(c, produto);
        await esperaRecusa(nova(c, produto, { trocas: { composicao: "x" }, preco: FIXO_VAREJO, imediato: kanbanAuto }), card, ["ncm_preenchido"]);
        expect(await estado(c, produto)).toEqual(antes);
      });
    });
  });
}

// ───────────────────────────────────────────── 3) _rev_base do produto ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-produto-acabado — conferência do rev do PRODUTO", () => {
  it("rev_velho_p0409: rev_base velho dá P0409 com o texto do salvar de hoje e NADA grava (preço, campo, rev)", async () => {
    await withTx(async (c) => {
      const { produto } = await prepara(c, []);
      const velho = (await estado(c, produto)).prodRev;
      await entraComo(c, null);
      await c.query("UPDATE public.produtos_acabados SET ref_fornecedor = 'outra pessoa' WHERE id = $1", [produto]); // outra pessoa salvou o PRODUTO: o rev dele sobe
      const antes = await estado(c, produto);
      expect(antes.prodRev).toBeGreaterThan(velho);
      // CONTROLE: o salvar de hoje dá o mesmo código e o mesmo texto
      const eHoje = await hoje(c, produto, { composicao: "x" }, { rev: velho }).then(() => null, (e) => e);
      expect(eHoje).toMatchObject({ code: "P0409", message: "conflito_versao: o registro foi salvo por outra pessoa" });
      await expect(nova(c, produto, { trocas: { composicao: "x" }, preco: FIXO_VAREJO, rev: velho })).rejects.toMatchObject({ code: "P0409", message: eHoje.message });
      expect(await estado(c, produto)).toEqual(antes);
      // controle: o mesmo pedido com o rev atual passa
      await nova(c, produto, { trocas: { composicao: "x" }, preco: FIXO_VAREJO, rev: antes.prodRev });
      expect((await estado(c, produto)).fxV).toBe("150.00");
    });
  });

  it("rev_so_do_produto: o rev do CARD mudar não dá P0409 (quem é conferido é o do produto); o do produto subir por 2 gravações de preço dentro da mesma chamada também não", async () => {
    await withTx(async (c) => {
      const { card, produto } = await prepara(c, []);
      await colocaValor(c, produto);
      const revBase = (await estado(c, produto)).prodRev;
      await entraComo(c, null);
      await c.query("UPDATE public.modelos SET observacoes_gerais = 'card mexido' WHERE id = $1", [card]); // só o rev do card sobe
      await nova(c, produto, { rev: revBase, trocas: { markup_atacado: 2, markup_varejo: null }, preco: { markup_atacado: 2, ...FIXO_VAREJO } }); // markup + fixo = 2 gravações de preço antes do lote
      const e = await estado(c, produto);
      expect([Number(e.mkA), e.mkV, e.fxV]).toEqual([2, null, "150.00"]);
      expect(e.prodRev, "markup, fixo e lote: 3 gravações no produto").toBe(revBase + 3);
    });
  });

  it("fura_rev_nulo: _rev_base NULL = sem conferência (como o salvar de hoje e os 3 gravadores): grava mesmo com o produto tendo mudado; quem faz isso já pode salvar o produto E tem permissão de preço", async () => {
    await withTx(async (c) => {
      const { produto } = await prepara(c, []);
      await entraComo(c, null);
      await c.query("UPDATE public.produtos_acabados SET ref_fornecedor = 'outra pessoa' WHERE id = $1", [produto]);
      await nova(c, produto, { trocas: { composicao: "sem rev" }, preco: FIXO_VAREJO, rev: null });
      const e = await estado(c, produto);
      expect([e.fxV, e.composicao]).toEqual(["150.00", "sem rev"]);
    });
  });
});

// ───────────────────────────────────────────── 4) markup e fixo na mesma chamada; o lote não desfaz o preço ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-produto-acabado — markup e preço fixo numa chamada só, e o contrato com o lote", () => {
  it("markup_e_fixo_igual_ao_de_hoje: markups dos 2 canais + fixo do varejo na MESMA chamada = o mesmo preço final de markups RPC -> fixo RPC -> lote (as chamadas de hoje), com o mesmo _dados do lote", async () => {
    await withTx(async (c) => {
      const a = await prepara(c, []);
      const b = await outro(c);
      await colocaValor(c, a.produto);
      await colocaValor(c, b.produto);
      // hoje: 2 RPCs de preço (markup primeiro, depois o fixo) e depois o lote, que reenvia o que o produto JÁ tem (markups 2 e nenhum no varejo, porque o fixo limpou)
      await rpc(c, "public.salvar_markups_produto_acabado($1::uuid, 2::numeric, 3::numeric)", [b.produto], "comum");
      await rpc(c, "public.salvar_precos_fixo_produto_acabado($1::uuid, false, NULL::numeric, true, 99.9::numeric)", [b.produto], "comum");
      await salvarProduto(c, "revenda", b.produto, { composicao: "lote" });
      const eHoje = await estado(c, b.produto);
      // agora: uma só. O `_dados` do lote é o MESMO (markup_atacado 2, markup_varejo nenhum), escolhido à mão porque o produto ainda não tem o preço
      await nova(c, a.produto, { trocas: { composicao: "lote", markup_atacado: 2, markup_varejo: null }, preco: { markup_atacado: 2, markup_varejo: 3, tocar_varejo: true, preco_varejo_fixo: 99.9 } });
      const agora = await estado(c, a.produto);
      expect(semRev(agora)).toEqual(semRev(eHoje));
      expect({ mkA: Number(agora.mkA), fxV: Number(agora.fxV), mkV: agora.mkV }).toEqual({ mkA: 2, fxV: 99.9, mkV: null });
      expect(Number(agora.pa), "atacado vem do markup: 50 x 2").toBe(100);
      expect(Number(agora.pv), "varejo é o fixo").toBe(99.9);
    });
  });

  it("markup_de_um_canal_mantem_o_outro: só markup_atacado no _preco NÃO zera o markup do varejo (o _core de markup regrava os dois, o outro com o valor que tem); JSON null esvazia o canal", async () => {
    await withTx(async (c) => {
      const { produto } = await prepara(c, []);
      await colocaValor(c, produto);
      await rpc(c, "public.salvar_markups_produto_acabado($1::uuid, 2::numeric, 3::numeric)", [produto], "comum");
      await nova(c, produto, { trocas: { markup_atacado: 2.5 }, preco: { markup_atacado: 2.5 } }); // `_dados` = o que o produto tem (varejo 3) + atacado 2.5, igual ao `_preco`
      const um1 = await estado(c, produto);
      expect([Number(um1.mkA), Number(um1.mkV)]).toEqual([2.5, 3]);
      await nova(c, produto, { trocas: { markup_varejo: null }, preco: { markup_varejo: null } }); // JSON null = esvazia o markup daquele canal
      const dois = await estado(c, produto);
      expect([Number(dois.mkA), dois.mkV]).toEqual([2.5, null]);
    });
  });

  it("lote_apaga_o_preco_fixo: HAZARD provado e travado. Hoje (fixo antes do lote) um _dados.markup_varejo NÃO-nulo limpa o fixo que acabou de entrar; a função nova RECUSA esse pedido (P0001 'preco_invalido') em vez de perder o preço em silêncio, e nada grava", async () => {
    await withTx(async (c) => {
      const a = await prepara(c, []);
      const b = await outro(c);
      await colocaValor(c, a.produto);
      await colocaValor(c, b.produto);
      // o HAZARD: preço fixo e DEPOIS um lote com markup do varejo => o fixo some
      await rpc(c, FIXO_HOJE, [b.produto], "comum");
      expect((await estado(c, b.produto)).fxV).toBe("150.00");
      await salvarProduto(c, "revenda", b.produto, { markup_varejo: 3 });
      expect((await estado(c, b.produto)).fxV, "o lote com markup não-nulo limpou o preço fixo").toBeNull();
      // a função nova recusa o mesmo pedido, nada grava
      const antes = await estado(c, a.produto);
      await expect(nova(c, a.produto, { trocas: { markup_varejo: 3 }, preco: FIXO_VAREJO })).rejects.toMatchObject({ code: "P0001", message: "preco_invalido: markup_varejo do lote apagaria o preco fixo varejo (mande markup_varejo nulo)" });
      await expect(nova(c, a.produto, { trocas: { markup_atacado: 2 }, preco: { tocar_atacado: true, preco_atacado_fixo: 90 } })).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("markup_atacado do lote apagaria") });
      expect(await estado(c, a.produto)).toEqual(antes);
      // com markup NULO no lote o preço fica; e fixo NULO (destravar o canal) com markup no lote é legítimo (o markup passa a mandar)
      await nova(c, a.produto, { trocas: { markup_varejo: null }, preco: FIXO_VAREJO });
      expect((await estado(c, a.produto)).fxV).toBe("150.00");
      await nova(c, a.produto, { trocas: { markup_varejo: 3 }, preco: { tocar_varejo: true, preco_varejo_fixo: null } });
      const e = await estado(c, a.produto);
      expect([e.fxV, Number(e.mkV)]).toEqual([null, 3]);
    });
  });

  it("markup_do_preco_difere_do_lote: _preco.markup_<canal> não-nulo com _dados.markup_<canal> DIFERENTE (o lote desfaria o markup) = P0001 'preco_invalido', nada grava; iguais, passa", async () => {
    await withTx(async (c) => {
      const { produto } = await prepara(c, []);
      await colocaValor(c, produto);
      const antes = await estado(c, produto);
      await expect(nova(c, produto, { trocas: { markup_atacado: 1.5 }, preco: { markup_atacado: 2 } })).rejects.toMatchObject({ code: "P0001", message: "preco_invalido: markup_atacado do lote difere do markup_atacado do preco" });
      await expect(nova(c, produto, { preco: { markup_varejo: 3 } })).rejects.toMatchObject({ code: "P0001", message: "preco_invalido: markup_varejo do lote difere do markup_varejo do preco" }); // lote sem o markup (ausente = NULL)
      expect(await estado(c, produto)).toEqual(antes);
      await nova(c, produto, { trocas: { markup_atacado: 2 }, preco: { markup_atacado: 2 } });
      expect(Number((await estado(c, produto)).mkA)).toBe(2);
    });
  });
});

// ───────────────────────────────────────────── 5) permissão, módulo, página e loja ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-produto-acabado — permissão de preço, módulo, página e loja", () => {
  it("sem_permissao_de_preco: quem salva o produto mas NÃO edita preço leva 42501 com a mesma mensagem do gravador de hoje, e nada grava; sem preço no pedido o mesmo usuário salva o produto", async () => {
    await withTx(async (c) => {
      const { produto } = await prepara(c, [], { comPreco: false });
      const antes = await estado(c, produto);
      const eHoje = await rpc(c, FIXO_HOJE, [produto], "comum").then(() => null, (e) => e);
      expect(eHoje).toMatchObject({ code: "42501" });
      const eNova = await nova(c, produto, { trocas: { composicao: "x" }, preco: FIXO_VAREJO }).then(() => null, (e) => e);
      expect(eNova).toMatchObject({ code: "42501", message: eHoje.message });
      expect(await estado(c, produto)).toEqual(antes);
      await nova(c, produto, { trocas: { composicao: "so o produto" }, preco: null }); // sem preço: só o salvar de hoje (quem edita o produto passa)
      expect((await estado(c, produto)).composicao).toBe("so o produto");
      // markup no _preco também exige a permissão de preço
      await expect(nova(c, produto, { trocas: { markup_atacado: 2 }, preco: { markup_atacado: 2 } })).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("modulo_e_pagina: módulo Produto Acabado desligado e página sem permissão recusam com 42501 ANTES de qualquer trava, com preço a gravar; sem preço, é a recusa do salvar de hoje", async () => {
    await withTx(async (c) => {
      const { produto } = await prepara(c, []);
      const antes = await estado(c, produto);
      await semJwt(c, async () => {
        await c.query("DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina IN ('criacao_planejamento', 'criacao_produto_acabado')", [U_COMUM]);
      });
      await expect(nova(c, produto, { preco: FIXO_VAREJO })).rejects.toMatchObject({ code: "42501" }); // sem a página
      await semJwt(c, async () => {
        await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_planejamento', true, true)", [U_COMUM, T]);
        await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"produto_acabado\": false}'::jsonb WHERE tenant_id = $1", [T]);
      });
      await expect(nova(c, produto, { preco: FIXO_VAREJO })).rejects.toMatchObject({ code: "42501", message: "Modulo Produto Acabado nao habilitado para esta loja" });
      await expect(nova(c, produto, { preco: null })).rejects.toMatchObject({ code: "42501" }); // sem preço: a mensagem (com acento) é a do salvar de hoje
      expect(await estado(c, produto)).toEqual(antes);
    });
  });

  it("fura_outra_loja: produto de OUTRA loja (ou inexistente) = P0002 'nao_encontrado: produto', o mesmo com o rev certo ou errado (o rev não vira oráculo), sem tocar no preço do outro; super admin com loja ativa DIFERENTE da do produto = o mesmo (nada grava, nem na loja errada)", async () => {
    await withTx(async (c) => {
      const { produto } = await prepara(c, []);
      await entraComo(c, null);
      const alheio = (await um<{ id: string; rev: number }>(c, "INSERT INTO public.produtos_acabados (tenant_id, nome) VALUES ($1, 'ITEST produto alheio') RETURNING id, rev", [OUTRA_LOJA]));
      const SEM = "00000000-0000-4000-8000-00000000dead";
      const erro = { code: "P0002", message: "nao_encontrado: produto" };
      for (const [id, rev] of [[alheio.id, alheio.rev], [alheio.id, alheio.rev + 99], [alheio.id, null], [SEM, 1], [SEM, null]] as const) {
        await expect(nova(c, id, { dados: { nome: "x" }, rev, preco: FIXO_VAREJO }), `${id} rev ${rev}`).rejects.toMatchObject(erro);
      }
      const dele = await um<{ fx: string | null; rev: number }>(c, "SELECT preco_varejo_fixo::text AS fx, rev FROM public.produtos_acabados WHERE id = $1", [alheio.id]);
      expect(dele).toEqual({ fx: null, rev: alheio.rev });
      // super admin com a loja ativa trocada: o produto (Loja Teste) deixa de ser dele
      const antes = await estado(c, produto);
      await semJwt(c, async () => { await c.query("UPDATE public.users SET tenant_id = $2 WHERE id = $1", [U_SUPER, OUTRA_LOJA]); });
      await semJwt(c, async () => {
        await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"produto_acabado\": true, \"criacao\": true}'::jsonb WHERE tenant_id = $1", [OUTRA_LOJA]);
      });
      await expect(nova(c, produto, { como: "super", preco: FIXO_VAREJO })).rejects.toMatchObject(erro);
      await semJwt(c, async () => { await c.query("UPDATE public.users SET tenant_id = $2 WHERE id = $1", [U_SUPER, T]); }); // volta, para ler o estado
      expect(await estado(c, produto)).toEqual(antes);
    });
  });
});

// ───────────────────────────────────────────── 6) como alguém fura (forma do _preco, produto novo, lacuna) ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-produto-acabado — como alguém fura", () => {
  it("fura_forma_do_preco: não-objeto, chave desconhecida, tipo errado e tocar_* sem a chave do valor = P0001 'preco_invalido', nada grava; valor <= 0 volta do _core de preço", async () => {
    await withTx(async (c) => {
      const { produto } = await prepara(c, []);
      const antes = await estado(c, produto);
      const casos: Array<[unknown, string]> = [
        [[1, 2], "preco_invalido: esperado um objeto"], [7, "preco_invalido: esperado um objeto"], ["x", "preco_invalido: esperado um objeto"],
        [{ preco_venda: 10 }, "preco_invalido: chave desconhecida (preco_venda)"],
        [{ tocar_varejo: "sim", preco_varejo_fixo: 10 }, "preco_invalido: tocar_varejo deve ser verdadeiro ou falso"],
        [{ tocar_varejo: true, preco_varejo_fixo: "10" }, "preco_invalido: preco_varejo_fixo deve ser numero ou nulo"],
        [{ markup_atacado: true }, "preco_invalido: markup_atacado deve ser numero ou nulo"],
        [{ tocar_varejo: true }, "preco_invalido: preco_varejo_fixo e obrigatorio quando tocar_varejo e verdadeiro"],
        [{ tocar_atacado: true, tocar_varejo: true, preco_varejo_fixo: 10 }, "preco_invalido: preco_atacado_fixo e obrigatorio quando tocar_atacado e verdadeiro"],
      ];
      for (const [preco, msg] of casos) {
        await expect(nova(c, produto, { preco }), JSON.stringify(preco)).rejects.toMatchObject({ code: "P0001", message: msg });
      }
      expect(await estado(c, produto)).toEqual(antes);
      // valor <= 0 e arredondamento fora da coluna voltam do _core de preço, como no gravador de hoje; nada grava
      await expect(nova(c, produto, { preco: { tocar_varejo: true, preco_varejo_fixo: 0 } })).rejects.toMatchObject({ code: "P0001", message: "O preço precisa ser maior que zero." });
      await expect(nova(c, produto, { trocas: { markup_varejo: -1 }, preco: { markup_varejo: -1 } })).rejects.toMatchObject({ code: "P0001", message: "O markup precisa ser maior que zero." });
      await expect(nova(c, produto, { preco: { tocar_varejo: true, preco_varejo_fixo: 1e30 } })).rejects.toMatchObject({ code: "22003" });
      expect(await estado(c, produto)).toEqual(antes);
      // tocar_* verdadeiro com a chave do valor nula = esvaziar (legítimo, explícito)
      await nova(c, produto, { preco: FIXO_VAREJO });
      await nova(c, produto, { preco: { tocar_varejo: true, preco_varejo_fixo: null } });
      expect((await estado(c, produto)).fxV).toBeNull();
    });
  });

  it("fura_produto_novo: _id NULL com algo a gravar = P0001 'preco_invalido: produto novo ...' (a criação segue em 2 chamadas) e nada é criado; com _preco vazio é a criação de hoje", async () => {
    await withTx(async (c) => {
      await prepara(c, []);
      const n = async () => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.produtos_acabados WHERE tenant_id = $1", [T])).n);
      const antes = await n();
      await expect(nova(c, null, { trocas: { nome: "Novo", grupo_id: "00000000-0000-4000-8000-000000000001", categoria_id: "00000000-0000-4000-8000-000000000002" }, preco: FIXO_VAREJO }))
        .rejects.toMatchObject({ code: "P0001", message: "preco_invalido: produto novo nao recebe preco nesta chamada" });
      expect(await n()).toBe(antes);
    });
  });

  it("fura_lacuna_conhecida: ESVAZIAR um preço exigido pelo _preco passa SE não há outra mudança no mesmo Salvar (a foto de antes do lote já sai com o preço vazio); com outra mudança junto, o lote recusa. Mesma lacuna dos 3 gravadores de hoje e do _preco do card (estacionada p/ a revisão de segurança)", async () => {
    await withTx(async (c) => {
      const { card, produto } = await prepara(c, ["preco_venda_preenchido"]);
      await nova(c, produto, { preco: FIXO_VAREJO }); // preenche
      const cheio = await estado(c, produto);
      expect(cheio.fxV).toBe("150.00");
      // com outra mudança junto: recusa (preço exigido vazio + outra mudança) e o preço de 150 fica
      await esperaRecusa(nova(c, produto, { trocas: { composicao: "x" }, preco: { tocar_varejo: true, preco_varejo_fixo: null } }), card, ["preco_venda_preenchido"]);
      expect(await estado(c, produto)).toEqual(cheio);
      // sem outra mudança: PASSA (a lacuna)
      await nova(c, produto, { preco: { tocar_varejo: true, preco_varejo_fixo: null } });
      expect((await estado(c, produto)).fxV, "LACUNA: o preço exigido foi esvaziado e o banco aceitou").toBeNull();
    });
  });

  it("preco_fechado_desfaz_tudo: canal de preço FECHADO com preço a gravar = 42501 'preco_fechado' do _core e o lote também NÃO grava (tudo-ou-nada; a tela não deve mandar _preco de canal fechado)", async () => {
    await withTx(async (c) => {
      const { card, produto } = await prepara(c, []);
      await entraComo(c, null);
      await c.query("UPDATE public.modelos SET preco_varejo_fechado_em = now(), preco_varejo_fechado_por_nome = 'ITEST' WHERE id = $1", [card]);
      const antes = await estado(c, produto);
      const e = await nova(c, produto, { trocas: { composicao: "fechado" }, preco: FIXO_VAREJO }).then(() => null, (x) => x);
      expect(e, "o preço do varejo está fechado: recusa").toMatchObject({ code: "42501" });
      expect(await estado(c, produto)).toEqual(antes);
      await nova(c, produto, { trocas: { composicao: "sem preco" }, preco: null }); // sem preço o produto salva
      expect((await estado(c, produto)).composicao).toBe("sem preco");
    });
  });

  it("auditoria: o preço gravado pela função nova deixa AUTOR e hora (linha de edição do produto e do card), igual ao gravador de hoje, sem log novo", async () => {
    await withTx(async (c) => {
      const a = await prepara(c, []);
      const b = await outro(c);
      const edicoes = async (ids: string[]) =>
        (await c.query("SELECT tabela, user_id, origem, created_at FROM public.audit_log WHERE acao = 'editar' AND registro_id = ANY($1::uuid[]) ORDER BY tabela", [ids])).rows;
      await rpc(c, FIXO_HOJE, [b.produto], "comum");
      const eHoje = await edicoes([b.produto, b.card]);
      await nova(c, a.produto, { preco: FIXO_VAREJO });
      const agora = await edicoes([a.produto, a.card]);
      expect(agora.map((l) => l.tabela)).toEqual(["modelos", "produtos_acabados"]);
      expect(agora.map((l) => [l.tabela, l.user_id, l.origem])).toEqual(eHoje.map((l) => [l.tabela, l.user_id, l.origem]));
      for (const l of agora) {
        expect(l.user_id, `autor da linha de ${l.tabela}`).toBe(U_COMUM);
        expect(l.origem).toBe("pessoa");
        expect(l.created_at).not.toBeNull();
      }
    });
  });

  it("produto_sem_card: produto SEM card recebe o preço (não há card para travar nem espelhar) e o lote salva", async () => {
    await withTx(async (c) => {
      await garante(c);
      await ligaModulosComprados(c);
      await prepararLoja(c, lojaComprado([], false));
      await darPreco(c);
      await entraComo(c, null);
      const id = (await um<{ id: string }>(c, "INSERT INTO public.produtos_acabados (tenant_id, nome) VALUES ($1, 'ITEST produto sem card') RETURNING id", [T])).id;
      await nova(c, id, { trocas: { composicao: "sem card" }, preco: FIXO_VAREJO });
      const p = await um<{ fx: string; comp: string }>(c, "SELECT preco_varejo_fixo::text AS fx, composicao AS comp FROM public.produtos_acabados WHERE id = $1", [id]);
      expect(p).toEqual({ fx: "150.00", comp: "sem card" });
    });
  });
});

// ───────────────────────────────────────────── 7) o arquivo, a ACL, o texto vivo e a volta ─────────────────────────────────────────────
describe.skipIf(!RODA)("obrig-preco-produto-acabado — arquivo, permissões e volta", () => {
  const PRIV = `SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS au, has_function_privilege('anon', $1, 'EXECUTE') AS an,
    (SELECT count(*)::int FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure($1) AND x.privilege_type = 'EXECUTE' AND x.grantee = 0) AS pu`;

  it("arquivos: ASCII puro, 1 BEGIN/COMMIT, cria SÓ as 2 funções (nada existente é redefinido), sem DROP/ALTER/gatilho/tabela, RAISE só ASCII, md5 do cabeçalho = o do texto vivo", async () => {
    const mig = lerArquivo(MIG);
    for (const [nome, txt] of [["ida", mig], ["_down_drop", lerArquivo(DROP)]] as const) {
      // eslint-disable-next-line no-control-regex
      expect(/[^\x00-\x7F]/.test(txt), `${nome} tem caractere fora do ASCII`).toBe(false);
      expect((txt.match(/^BEGIN;/gm) ?? []).length, nome).toBe(1);
      expect((txt.match(/^COMMIT;/gm) ?? []).length, nome).toBe(1);
      expect(txt).not.toMatch(/^\s*\\i\b/m);
    }
    const criadas = [...mig.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION public\.([a-z_0-9]+)\(/gm)].map((m) => m[1]);
    expect(criadas).toEqual(["_salvar_produto_acabado_com_preco_core", "salvar_produto_acabado_com_preco"]);
    const semComentario = mig.replace(/--[^\n]*/g, "");
    expect(semComentario).not.toMatch(/\b(DROP\s+(FUNCTION|TABLE|TRIGGER)|ALTER\s+TABLE|CREATE\s+(TABLE|TRIGGER|POLICY))\b/i);
    for (const m of mig.matchAll(/RAISE EXCEPTION '([^']*)'/g)) expect(/^[\x20-\x7E]*$/.test(m[1]), `RAISE com acento: ${m[1]}`).toBe(true);
    expect(mig, "sem marcador de md5 esquecido").not.toMatch(/MD5_(CORE|WRAP)/);
    await withTx(async (c) => {
      await garante(c);
      for (const [sig, nome] of [[SIG_CORE, "_salvar_produto_acabado_com_preco_core"], [SIG_WRAP, "salvar_produto_acabado_com_preco"]] as const) {
        const md5 = (await um<{ m: string }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
        expect(mig.split(md5).length - 1, `${nome}: o md5 vivo ${md5} aparece 3x no arquivo (cabeçalho, guarda e pós-condição)`).toBe(3);
      }
    });
  });

  it("texto_vivo: o corpo das 2 funções NÃO cita nenhum _obrig_*, o interno de recálculo de preço, a porta _inicial nem a função gêmea do card (as guardas dos _down_drop varrem o texto); cita o salvar de 4 argumentos", async () => {
    await withTx(async (c) => {
      await garante(c);
      const r = (await c.query("SELECT proname, prosrc FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('salvar_produto_acabado_com_preco', '_salvar_produto_acabado_com_preco_core')")).rows;
      expect(r.map((x) => x.proname).sort()).toEqual(["_salvar_produto_acabado_com_preco_core", "salvar_produto_acabado_com_preco"]);
      for (const f of r) {
        expect(f.prosrc, f.proname).not.toMatch(/_obrig|recomputar_precos_modelo_core|salvar_card_planejamento_inicial|salvar_card_comprado_com_preco|salvar_card_planejamento/);
        expect(f.prosrc, f.proname).toMatch(/salvar_produto_acabado\(/);
      }
      // o gêmeo do card (998900) não é citado por ela e ela não é citada por ele: nenhuma das duas guardas de _down_drop recusa a outra
      const g = (await c.query("SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc ~ '\\m(salvar_produto_acabado_com_preco|_salvar_produto_acabado_com_preco_core)\\s*\\(' AND proname NOT IN ('salvar_produto_acabado_com_preco', '_salvar_produto_acabado_com_preco_core')")).rows;
      expect(g).toEqual([]);
    });
  });

  it("acl: o wrapper só authenticated (nem anon nem PUBLIC); o _core ninguém (invariante 9); as duas DEFINER com search_path fixo; o wrapper aceita só 4 argumentos (o 5º tem padrão NULL)", async () => {
    await withTx(async (c) => {
      await garante(c);
      expect(await um(c, PRIV, [SIG_WRAP])).toEqual({ au: true, an: false, pu: 0 });
      expect(await um(c, PRIV, [SIG_CORE])).toEqual({ au: false, an: false, pu: 0 });
      const r = (await c.query("SELECT proname, prosecdef, proconfig, pronargdefaults FROM pg_proc WHERE oid IN (to_regprocedure($1), to_regprocedure($2))", [SIG_WRAP, SIG_CORE])).rows;
      for (const f of r) {
        expect(f.prosecdef, f.proname).toBe(true);
        expect(f.proconfig, f.proname).toEqual(["search_path=public"]);
      }
      expect(r.find((f) => f.proname === "salvar_produto_acabado_com_preco")?.pronargdefaults).toBe(1);
    });
  });

  it("ida_idempotente_e_volta: reaplicar a ida é no-op; o _down_drop apaga as 2 (2x = no-op) e recusa enquanto outra função citar o wrapper; a 999000 sai ANTES da 998900 e a 998900 segue viva", async () => {
    await withTx(async (c) => {
      await garante(c);
      const md5 = async (): Promise<string[]> => (await c.query("SELECT md5(pg_get_functiondef(oid)) AS m FROM pg_proc WHERE oid IN (to_regprocedure($1), to_regprocedure($2)) ORDER BY proname", [SIG_WRAP, SIG_CORE])).rows.map((x) => x.m);
      const antes = await md5();
      await aplicarArquivo(c, MIG);
      await zeraTravas(c);
      expect(await md5()).toEqual(antes);
      // uma função de fora que cita o wrapper trava a volta
      await c.query("SAVEPOINT cita");
      await c.query(`CREATE FUNCTION public.zz_cita_10a() RETURNS void LANGUAGE plpgsql AS $f$ BEGIN PERFORM public.salvar_produto_acabado_com_preco(NULL, NULL, NULL, NULL, NULL); END $f$`);
      await expect(aplicarArquivo(c, DROP)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig9990_down_drop") });
      await c.query("ROLLBACK TO SAVEPOINT cita");
      await c.query("RELEASE SAVEPOINT cita");
      expect(await obrigViva(c, ENTRADA)).toBe(true);
      const e998900 = OBRIG_FILA.find((e) => e.id === "998900")!;
      const viva998900 = await obrigViva(c, e998900);
      await aplicarArquivo(c, DROP);
      await zeraTravas(c);
      expect(await obrigViva(c, ENTRADA)).toBe(false);
      expect(await obrigViva(c, e998900), "a volta da 999000 não derruba a 998900").toBe(viva998900);
      expect((await c.query("SELECT 1 FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG_CORE])).rowCount).toBe(0);
      await aplicarArquivo(c, DROP); // 2x = no-op
      await zeraTravas(c);
      // e a ida volta a funcionar do zero
      await aplicarArquivo(c, MIG);
      await zeraTravas(c);
      expect(await md5()).toEqual(antes);
    });
  });
});

// o card e o super admin só existem para o `prepararLoja`/`entraComo` do harness
void criarCard;
void U_SUPER;
