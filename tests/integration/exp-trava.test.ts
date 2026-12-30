/**
 * Recebimento confirmado trava as etapas anteriores (Deploy F / 71o, Tarefa 1, migration 20261231999930): um caso por escritor.
 * Tudo em `withTx` (BEGIN...ROLLBACK): nada fica gravado. A 999930 e aplicada DENTRO da transacao quando ainda nao esta viva. Cada caso termina conferindo que ela esta VIVA.
 * Rodar UM arquivo por vez, com caminho literal:
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/exp-trava.test.ts --no-file-parallelism
 */
import { describe, expect, it } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, ehBancoLocal, um, USER_TESTE, TENANT_TESTE, semJwt } from "./db";
import {
  MSG_CONFIRMADO,
  MSG_PRE,
  aplicaExpTrava,
  como,
  comClaims,
  comoPostgres,
  confirma,
  contaServicos,
  desmarca,
  exigeViva,
  foto,
  linhasAtivas,
  ok,
  palcoConfirmado,
  palcoExpTrava,
  payloadDaTela,
  recusou,
  salvaCad,
  salvaBom,
  salvaCard,
  salvaServicos,
  type PalcoExp,
  type R,
} from "./exp-trava-helpers";
import { montarPayloadEdicaoRapida } from "@/lib/servicos-payload";

const RODA = hasDb && ehBancoLocal();
const T_MAX = 180_000;
type OpcPalcoLite = Parameters<typeof palcoExpTrava>[1];

/** Tentativa que a trava recusa: erro com o codigo certo E nada gravado (as linhas protegidas ficam IDENTICAS ao retrato de antes). */
async function recusada(c: Client, p: PalcoExp, fn: () => Promise<R>, re: RegExp = MSG_CONFIRMADO): Promise<void> {
  const antes = await foto(c, p);
  const e = recusou(await fn());
  expect(e.msg, `mensagem (${e.code})`).toMatch(re);
  expect(await foto(c, p), "a tentativa recusada mudou o que a trava protege").toEqual(antes);
}

const bloco = (blocos: any[], id: string | null) => blocos.find((b) => b.id === id)!;
const trocaBloco = (id: string | null, f: (b: any) => any) => (blocos: any[]) => blocos.map((b) => (b.id === id ? f(b) : b));
const revDoCad = async (c: Client, cadId: string) => Number((await um<{ rev: string }>(c, "SELECT rev FROM public.cad WHERE id = $1", [cadId])).rev);
const colunaPre = async (c: Client, id: string | null, col: string) => (await um<any>(c, `SELECT ${col} AS v FROM public.producao_terceirizados WHERE id = $1`, [id])).v;

/** A mesma grade do bloco-fonte com 1 celula mudada. */
const gradeMudada = (b: any) => ({ ...b.grade_detalhe, [Object.keys(b.grade_detalhe)[0]]: { P: { enviada: 5, recebida: 4, defeito: 1 }, M: { enviada: 5, recebida: 5, defeito: 0 } } });

// ------------------------------------------------------------------------------------------------ os escritores travados, um por entrada (usados nas recusas, na aceitacao e depois do desmarcar)
const SERVICO: Array<[string, (c: Client, p: PalcoExp) => Promise<R>]> = [
  ["excluir o bloco ate costura", (c, p) => salvaServicos(c, p, (bl) => bl.filter((b) => b.id !== p.preId))],
  ["adicionar bloco ate costura", (c, p) => salvaServicos(c, p, (bl) => [...bl, { ...bloco(bl, p.preId), id: null }])],
  ["desativar o bloco ate costura", (c, p) => salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, ativo: false })))],
  ["trocar a categoria", (c, p) => salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, categoria_terceirizado_id: p.catPre2 })))],
  ["quantidade enviada", (c, p) => salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, quantidade_enviada: b.quantidade_enviada + 1 })))],
  ["quantidade recebida", (c, p) => salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, quantidade_recebida: b.quantidade_recebida + 1 })))],
  ["quantidade defeito", (c, p) => salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, quantidade_defeito: b.quantidade_defeito + 1 })))],
  ["data enviado", (c, p) => salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, data_enviado: "2026-12-02" })))],
  ["data prevista", (c, p) => salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, data_prevista: "2026-12-11" })))],
  ["data entregue", (c, p) => salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, data_entregue: "2026-12-08" })))],
  ["detalhado", (c, p) => salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, detalhado: false })))],
  ["grade por tamanho", (c, p) => salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, grade_detalhe: gradeMudada(b) })))],
];
const TRAVA_SERVICO_E_POS: [string, (c: Client, p: PalcoExp) => Promise<R>] = [
  "bloco ate costura + mudanca no pos",
  (c, p) => salvaServicos(c, p, (bl) => bl.map((b) => (b.id === p.posId ? { ...b, observacao: "mudou o pos" } : b.id === p.preId ? { ...b, quantidade_enviada: b.quantidade_enviada + 1 } : b))),
];
/** O 3o item e a mensagem esperada: `salvar_explosao_metragem` ja recusa produto enviado por conta propria (`explosao_use_salvar:`), antes de chegar ao gancho da trava. */
const EXPLOSAO: Array<[string, (c: Client, p: PalcoExp) => Promise<R>, RegExp?]> = [
  ["reverter_corte_tecido", (c, p) => como(c, p.editor, "SELECT public.reverter_corte_tecido($1::uuid)", [p.cadId])],
  ["salvar_explosao (com _rev_base)", async (c, p) => como(c, p.editor, "SELECT public.salvar_explosao($1::uuid, '[]', '[]', '[]', $2::integer, false)", [p.cadId, await revDoCad(c, p.cadId)])],
  ["enviar_explosao_pcp (com _rev_base)", async (c, p) => como(c, p.editor, "SELECT public.enviar_explosao_pcp($1::uuid, '[]', '[]', '[]', $2::integer)", [p.cadId, await revDoCad(c, p.cadId)])],
  ["salvar_explosao_metragem (ja recusa produto enviado)", async (c, p) => como(c, p.editor, "SELECT public.salvar_explosao_metragem($1::uuid, '[]', $2::integer)", [p.cadId, await revDoCad(c, p.cadId)]), /^explosao_use_salvar:/],
  ["baixar_estoque_tecido_corte (com _rev_base)", async (c, p) => como(c, p.editor, "SELECT public.baixar_estoque_tecido_corte($1::uuid, $2::integer)", [p.cadId, await revDoCad(c, p.cadId)])],
  ["baixar_estoque_tecido_corte (sem _rev_base)", (c, p) => como(c, p.editor, "SELECT public.baixar_estoque_tecido_corte($1::uuid, NULL)", [p.cadId])],
  ["salvar_explosao_aviamento_separar (ja recusa produto enviado)", async (c, p) => comClaims(c, p.editor, "SELECT public.salvar_explosao_aviamento_separar($1::uuid, '[]', $2::integer)", [p.cadId, await revDoCad(c, p.cadId)]), /^explosao_use_salvar:/],
  ["salvar_explosao_etiqueta_enviar (ja recusa produto enviado)", async (c, p) => comClaims(c, p.editor, "SELECT public.salvar_explosao_etiqueta_enviar($1::uuid, '[]', $2::integer)", [p.cadId, await revDoCad(c, p.cadId)]), /^explosao_use_salvar:/],
];
const CARD: Array<[string, (c: Client, p: PalcoExp) => Promise<R>]> = [
  // pelo ramo _cad (o unico que chega ao CAD): um caso por tipo
  ["card _cad: tecido", (c, p) => salvaCard(c, p, (a) => { a.cad!.tecidos[0].consumo_cad = 9; }, { completo: true })],
  ["card _cad: aviamento", (c, p) => salvaCard(c, p, (a) => { a.cad!.aviamentos[0].consumo = 9; }, { completo: true })],
  ["card _cad: etiqueta", (c, p) => salvaCard(c, p, (a) => { a.cad!.etiquetas[0].quantidade_planejada = 99; }, { completo: true })],
  ["card _cad: grade planejada", (c, p) => salvaCard(c, p, (a) => { a.cad!.grades[0].grades = { P: 6, M: 5 }; a.cad!.grades[0].grade_total = 11; }, { completo: true })],
  // so do card (ramos _bom e _etiquetas, _cad nulo): o BOM e a grade do PROPRIO card
  ["card _bom: tecido do card", (c, p) => salvaCard(c, p, (a) => { a.cad = null; a.etiquetas = null; a.bom!.tecidos[0].consumo = 9; }, { completo: true })],
  ["card _bom: aviamento do card", (c, p) => salvaCard(c, p, (a) => { a.cad = null; a.etiquetas = null; a.bom!.aviamentos[0].consumo = 9; }, { completo: true })],
  ["card _bom: grade do card", (c, p) => salvaCard(c, p, (a) => { a.cad = null; a.etiquetas = null; a.bom!.grades[0].grades = { P: 6, M: 5 }; a.bom!.grades[0].grade_total = 11; }, { completo: true })],
  ["card _etiquetas: insumo do card", (c, p) => salvaCard(c, p, (a) => { a.cad = null; a.bom = null; a.etiquetas![0].consumo = 9; }, { completo: true })],
  // a RPC do BOM do card (EXECUTE do authenticated), por fora do Salvar do card
  ["salvar_modelo_bom: tecido do card", (c, p) => salvaBom(c, p, (b) => { b.tecidos[0].consumo = 9; })],
  ["salvar_modelo_bom: aviamento do card", (c, p) => salvaBom(c, p, (b) => { b.aviamentos[0].consumo = 9; })],
  ["salvar_modelo_bom: grade do card", (c, p) => salvaBom(c, p, (b) => { b.grades[0].grades = { P: 6, M: 5 }; b.grades[0].grade_total = 11; })],
  // o outro wrapper
  ["salvar_cad_completo: tecido", (c, p) => salvaCad(c, p, (cad) => { cad.tecidos[0].consumo_cad = 9; })],
  ["salvar_cad_completo: aviamento", (c, p) => salvaCad(c, p, (cad) => { cad.aviamentos[0].consumo = 9; })],
  ["salvar_cad_completo: etiqueta", (c, p) => salvaCad(c, p, (cad) => { cad.etiquetas[0].quantidade_planejada = 99; })],
  ["salvar_cad_completo: grade planejada", (c, p) => salvaCad(c, p, (cad) => { cad.grades[0].grades = { P: 6, M: 5 }; cad.grades[0].grade_total = 11; })],
];
const MODELO: Array<[string, (c: Client, p: PalcoExp) => Promise<R>]> = [
  ["trocar a origem (UPDATE direto)", (c, p) => comoPostgres(c, "UPDATE public.modelos SET origem = 'revenda' WHERE id = $1", [p.modeloId])],
  ["trocar a origem pelo Salvar do card", (c, p) => salvaCard(c, p, (a) => { a.header!.origem = "revenda"; })],
  ["Devolver ao Desenvolvimento", (c, p) => como(c, p.editor, "SELECT public.voltar_modelo_desenvolvimento($1::uuid)", [p.modeloId])],
];

/** USER_TESTE e super admin da "Ave Rara": so o Reprocessar faltas (que olha a loja de quem chama) precisa dele na Loja Teste, DENTRO da transacao do teste. */
async function superNaLojaTeste(c: Client): Promise<void> {
  await semJwt(c, async () => c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [TENANT_TESTE, USER_TESTE]));
}
/** Os internos com o recebimento confirmado que ja existem na copia local (so leitura). */
async function internosConfirmadosDaCopia(c: Client): Promise<Array<{ cad: string; modelo: string }>> {
  return (
    await c.query(
      `SELECT c.id AS cad, c.modelo_id AS modelo FROM public.cad c JOIN public.modelos m ON m.id = c.modelo_id JOIN public.controle_qualidade q ON q.cad_id = c.id
        WHERE q.status = 'confirmado' AND coalesce(m.origem, 'interno') NOT IN ('revenda', 'importado') ORDER BY c.id`,
    )
  ).rows;
}

/**
 * As colunas do retrato do plano (material + grade planejada do CAD e do card), lidas direto das tabelas e ordenadas, SEM ids: independente da `_exp_explosao_retrato` do banco.
 * Fica de fora de proposito o que o plano exclui (Grade Real, quantidade_separar/enviar, metragem_enviada, custo_*, complementa_variante_ids, autoria da grade).
 */
async function colunasDoRetrato(c: Client, p: PalcoExp): Promise<Record<string, unknown[]>> {
  const q = async (sql: string, par: any[]) => (await c.query(sql, par)).rows.map((r) => r.r);
  return {
    cad_tecidos: await q(
      `SELECT jsonb_build_object('artigo_id', t.artigo_id, 'numero', t.numero, 'tipo', t.tipo, 'consumo_cad', t.consumo_cad, 'loss_percent_cad', t.loss_percent_cad, 'tamanho_folha', t.tamanho_folha,
              'v', (SELECT coalesce(jsonb_agg(jsonb_build_array(v.variante_tecido_id, v.ordem, v.quantidade_folhas, v.metragem_planejada, v.multiplicador) ORDER BY v.ordem), '[]') FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = t.id)) AS r
         FROM public.cad_tecidos t WHERE t.cad_id = $1 ORDER BY t.numero, t.tipo`, [p.cadId]),
    cad_aviamentos: await q(`SELECT jsonb_build_array(a.aviamento_id, a.variante_aviamento_id, a.numero, a.consumo) AS r FROM public.cad_aviamentos a WHERE a.cad_id = $1 ORDER BY a.numero, a.id`, [p.cadId]),
    cad_etiquetas: await q(`SELECT jsonb_build_array(e.etiqueta_id, e.cor_id, e.consumo, e.quantidade_planejada) AS r FROM public.cad_etiquetas e WHERE e.cad_id = $1 ORDER BY e.etiqueta_id, e.id`, [p.cadId]),
    cad_grades: await q(`SELECT jsonb_build_array(g.variante_numero, g.grades_planejadas, g.grade_total_planejada) AS r FROM public.cad_grades g WHERE g.cad_id = $1 ORDER BY g.variante_numero`, [p.cadId]),
    modelo_tecidos: await q(
      `SELECT jsonb_build_object('artigo_id', t.artigo_id, 'numero', t.numero, 'tipo', t.tipo, 'consumo', t.consumo, 'loss_percent', t.loss_percent,
              'v', (SELECT coalesce(jsonb_agg(jsonb_build_array(v.variante_tecido_id, v.ordem, v.multiplicador) ORDER BY v.ordem), '[]') FROM public.modelo_tecido_variantes v WHERE v.modelo_tecido_id = t.id)) AS r
         FROM public.modelo_tecidos t WHERE t.modelo_id = $1 ORDER BY t.numero, t.tipo`, [p.modeloId]),
    modelo_aviamentos: await q(`SELECT jsonb_build_array(a.aviamento_id, a.variante_aviamento_id, a.numero, a.consumo, a.loss_percent) AS r FROM public.modelo_aviamentos a WHERE a.modelo_id = $1 ORDER BY a.numero, a.id`, [p.modeloId]),
    modelo_etiquetas: await q(`SELECT jsonb_build_array(e.etiqueta_id, e.cor_id, e.numero, e.consumo, e.loss_percent) AS r FROM public.modelo_etiquetas e WHERE e.modelo_id = $1 ORDER BY e.numero, e.id`, [p.modeloId]),
    modelo_grades: await q(`SELECT jsonb_build_array(g.variante_numero, g.grades, g.grade_total) AS r FROM public.modelo_grades g WHERE g.modelo_id = $1 ORDER BY g.variante_numero`, [p.modeloId]),
  };
}

describe.skipIf(!RODA)("exp-trava: recebimento confirmado trava as etapas anteriores (999930)", () => {
  // =============================================================================================== TRAVA (Expedicao confirmada, produto interno)
  describe("TRAVA", () => {
    it("salvar_terceirizados recusa: excluir, adicionar, desativar, trocar categoria, e cada coluna travada do bloco ate costura", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        for (const [nome, f] of SERVICO) {
          await recusada(c, p, () => f(c, p)).catch((e) => {
            throw new Error(`${nome}: ${e.message}`);
          });
        }
        await exigeViva(c);
      });
    }, T_MAX);

    it("salvar_terceirizados recusa mudar o bloco ate costura mesmo mandando junto mudanca no pos", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        await recusada(c, p, () => TRAVA_SERVICO_E_POS[1](c, p));
        expect(await colunaPre(c, p.posId, "observacao"), "o pos nao pode mudar na mesma tentativa recusada").toBe("pos");
        await exigeViva(c);
      });
    }, T_MAX);

    it("edicao rapida (montarPayloadEdicaoRapida, data_enviado) recusa em bloco ate costura e passa em bloco pos", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        const edita = async (blocoId: string | null) => {
          const linhas = await linhasAtivas(c, p.cadId);
          const { _blocos, _rev_base } = montarPayloadEdicaoRapida({ linhas, blocoId: blocoId!, campo: "data_enviado", valor: "2026-12-20" });
          return como(c, p.editor, "SELECT public.salvar_terceirizados($1::uuid, $2::jsonb, NULL, $3::jsonb)", [p.cadId, JSON.stringify(_blocos), JSON.stringify(_rev_base)]);
        };
        await recusada(c, p, () => edita(p.preId));
        ok(await edita(p.posId));
        expect(String(await colunaPre(c, p.posId, "data_enviado::text"))).toBe("2026-12-20");
        await exigeViva(c);
      });
    }, T_MAX);

    it("_servicos_da_mo_criar nao cria bloco (devolve 0) e INSERT direto de bloco ate costura recusa", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        const moLinha = async (p: PalcoExp) =>
          ok(await comClaims(c, p.editor, "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) VALUES ($1, $2, $3, 10)", [p.T, p.modeloId, p.catPre]));
        // controle: sem recebimento confirmado a mesma chamada cria o bloco (se devolvesse 0 sempre, o caso nao provaria nada)
        const livre = await palcoExpTrava(c, { semServicos: true, cq: "pendente" });
        await moLinha(livre);
        expect(ok(await comoPostgres(c, "SELECT public._servicos_da_mo_criar($1::uuid, $2::uuid) AS n", [livre.modeloId, livre.cadId]))[0].n, "controle").toBe(1);
        // com o recebimento confirmado: 0 (fix B-1) e nenhum bloco nasce
        const p = await palcoExpTrava(c, { semServicos: true, cq: "confirmado" });
        await moLinha(p);
        expect(ok(await comoPostgres(c, "SELECT public._servicos_da_mo_criar($1::uuid, $2::uuid) AS n", [p.modeloId, p.cadId]))[0].n).toBe(0);
        expect((await contaServicos(c, p.cadId)).total).toBe(0);
        // INSERT direto: recusa no ate costura (e nada nasce); o pos costura (vem depois) segue livre
        await recusada(c, p, () => comoPostgres(c, "INSERT INTO public.producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo) VALUES ($1, $2, $3, true)", [p.cadId, p.T, p.catPre]));
        expect((await contaServicos(c, p.cadId)).total).toBe(0);
        ok(await comoPostgres(c, "INSERT INTO public.producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo) VALUES ($1, $2, $3, true)", [p.cadId, p.T, p.catPos]));
        expect(await contaServicos(c, p.cadId)).toEqual({ total: 1, pre: 0, pos: 1 });
        await exigeViva(c);
      });
    }, T_MAX);

    it("UPDATE e DELETE diretos (sem RPC, sem claims) em bloco ate costura recusam", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        await recusada(c, p, () => comoPostgres(c, "UPDATE public.producao_terceirizados SET data_enviado = '2026-12-05' WHERE id = $1", [p.preId]));
        await recusada(c, p, () => comoPostgres(c, "UPDATE public.producao_terceirizados SET ativo = false WHERE id = $1", [p.preId]));
        await recusada(c, p, () => comoPostgres(c, "DELETE FROM public.producao_terceirizados WHERE id = $1", [p.preId]));
        // o mesmo, sem confirmacao no meio: coluna livre passa (a trava e so das colunas travadas)
        ok(await comoPostgres(c, "UPDATE public.producao_terceirizados SET observacao = 'livre' WHERE id = $1", [p.preId]));
        await exigeViva(c);
      });
    }, T_MAX);

    it("reverter_corte_tecido recusa, com e sem servico no produto", async () => {
      await withTx(async (c) => {
        const com = await palcoConfirmado(c);
        await recusada(c, com, () => como(c, com.editor, "SELECT public.reverter_corte_tecido($1::uuid)", [com.cadId]));
        const sem = await palcoExpTrava(c, { semServicos: true, cq: "confirmado" });
        await recusada(c, sem, () => como(c, sem.editor, "SELECT public.reverter_corte_tecido($1::uuid)", [sem.cadId]));
        await exigeViva(c);
      });
    }, T_MAX);

    it("salvar_explosao e enviar_explosao_pcp (com _rev_base) e baixar_estoque_tecido_corte (com e sem _rev_base) recusam", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        for (const [nome, f, re] of EXPLOSAO.slice(1)) {
          await recusada(c, p, () => f(c, p), re).catch((e) => {
            throw new Error(`${nome}: ${e.message}`);
          });
        }
        await exigeViva(c);
      });
    }, T_MAX);

    it("salvar_explosao SEM _rev_base em produto enviado segue dando explosao_rev_obrigatoria (vem antes; nada grava)", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        await recusada(c, p, () => como(c, p.editor, "SELECT public.salvar_explosao($1::uuid, '[]', '[]', '[]', NULL, false)", [p.cadId]), /^explosao_rev_obrigatoria:/);
        await exigeViva(c);
      });
    }, T_MAX);
  });

  // =============================================================================================== CAMINHOS LEGITIMOS (Expedicao confirmada)
  describe("CAMINHOS LEGITIMOS", () => {
    it("noop_real: para CADA interno confirmado da copia, o Salvar sem mudanca montado pela tela passa", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        const alvo = await internosConfirmadosDaCopia(c);
        expect(alvo.length, "preciso de ao menos 1 interno confirmado na copia").toBeGreaterThanOrEqual(1);
        const falhas: string[] = [];
        for (const a of alvo) {
          const r = await salvaServicos(c, { editor: USER_TESTE } as PalcoExp, undefined, USER_TESTE, a.cad);
          if (!r.ok) falhas.push(`${a.cad}: ${r.code} ${r.msg}`);
        }
        console.info(`noop_real: n = ${alvo.length} internos confirmados da copia`);
        expect(falhas, "Salvar sem mudanca recusado").toEqual([]);
        await exigeViva(c);
      });
    }, T_MAX);

    it("noop_fixture: bloco ate costura NAO destrinchado com grade antiga gravada, e bloco interno, passam no Salvar sem mudanca", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c, { extras: ["grade_antiga_nao_destrinchada", "interno"] });
        ok(await salvaServicos(c, p));
        ok(await salvaServicos(c, p, trocaBloco(p.posId, (b) => ({ ...b, observacao: "outra" }))));
        await exigeViva(c);
      });
    }, T_MAX);

    it("bloco_antigo (palco com blocoAntigo): o payload cru de blocoParaPayload (soma da grade) e recusado; o mesmo payload com as colunas travadas LIDAS passa", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c, { blocoAntigo: true });
        await recusada(c, p, () => salvaServicos(c, p));
        const lidas = await linhasAtivas(c, p.cadId);
        ok(
          await salvaServicos(c, p, (bl) =>
            bl.map((b) => {
              const l = lidas.find((x) => x.id === b.id)!;
              return { ...b, quantidade_enviada: l.quantidade_enviada ?? 0, quantidade_recebida: l.quantidade_recebida ?? 0, quantidade_defeito: l.quantidade_defeito ?? 0 };
            }),
          ),
        );
        // O `comLidosSeTravado` REAL (a mesma funcao do Salvar de Serviços e da edicao rapida): o bloco travado vai com as colunas travadas LIDAS e o Salvar passa; o livre do bloco travado (observacao) grava.
        const travadasDe = async (id: string | null) =>
          um<any>(c, "SELECT categoria_terceirizado_id, ativo, detalhado, coalesce(quantidade_enviada, 0) AS e, coalesce(quantidade_recebida, 0) AS r, coalesce(quantidade_defeito, 0) AS d, data_enviado::text AS de, data_prevista::text AS dp, data_entregue::text AS dg, grade_detalhe FROM public.producao_terceirizados WHERE id = $1", [id]);
        const duas = async () => [await travadasDe(p.preId), await travadasDe(p.antigoId)];
        const antes = await duas();
        ok(await salvaServicos(c, p, (bl) => trocaBloco(p.preId, (b) => ({ ...b, observacao: "mudou so a livre" }))(bl), undefined, undefined, new Set([p.preId, p.antigoId])));
        expect(await colunaPre(c, p.preId, "observacao")).toBe("mudou so a livre");
        expect(await duas(), "o Salvar do bloco antigo mexeu nas colunas travadas").toEqual(antes);
        // a edicao rapida (so os blocos que NAO sao o editado voltam aos lidos): edita o bloco pos, o bloco antigo (ate costura) vai travado
        const linhas = await linhasAtivas(c, p.cadId);
        const { _blocos, _rev_base } = montarPayloadEdicaoRapida({ linhas, blocoId: p.posId!, campo: "data_enviado", valor: "2026-12-21", travados: new Set([p.preId!, p.antigoId!]) });
        ok(await como(c, p.editor, "SELECT public.salvar_terceirizados($1::uuid, $2::jsonb, NULL, $3::jsonb)", [p.cadId, JSON.stringify(_blocos), JSON.stringify(_rev_base)]));
        expect(String(await colunaPre(c, p.posId, "data_enviado::text"))).toBe("2026-12-21");
        expect(await duas(), "a edicao rapida mexeu nas colunas travadas").toEqual(antes);
        await exigeViva(c);
      });
    }, T_MAX);

    it("todo caso que passa excluindo (bloco pos, voltar_cq_para_servico, reverter depois de desmarcar, cascata do excluir_cad) confere que as linhas SUMIRAM", async () => {
      await withTx(async (c) => {
        // (a) excluir o bloco pos
        const a = await palcoConfirmado(c);
        expect((await contaServicos(c, a.cadId)).pos).toBe(1);
        ok(await salvaServicos(c, a, (bl) => bl.filter((b) => b.id !== a.posId)));
        expect(await contaServicos(c, a.cadId)).toEqual({ total: 1, pre: 1, pos: 0 });
        // (b) voltar_cq_para_servico
        const b = await palcoConfirmado(c);
        ok(await como(c, b.editor, "SELECT public.voltar_cq_para_servico($1::uuid)", [b.cadId]));
        expect((await um<any>(c, "SELECT count(*)::int AS n FROM public.controle_qualidade WHERE cad_id = $1", [b.cadId])).n).toBe(0);
        // (c) reverter depois de desmarcar
        const d = await palcoConfirmado(c);
        ok(await desmarca(c, d));
        ok(await como(c, d.editor, "SELECT public.reverter_corte_tecido($1::uuid)", [d.cadId]));
        expect((await contaServicos(c, d.cadId)).total, "as linhas dos servicos sumiram").toBe(0);
        // (d) cascata do excluir_cad (rascunho: corte nao enviado e sem recebimento)
        const e = await palcoExpTrava(c, { enviadoCorte: false, cq: "nenhum" });
        expect((await contaServicos(c, e.cadId)).total).toBe(2);
        ok(await como(c, e.editor, "SELECT public.excluir_cad($1::uuid)", [e.cadId]));
        expect((await contaServicos(c, e.cadId)).total, "a cascata apagou os servicos").toBe(0);
        expect((await um<any>(c, "SELECT count(*)::int AS n FROM public.cad WHERE id = $1", [e.cadId])).n).toBe(0);
        await exigeViva(c);
      });
    }, T_MAX);

    it("salvar_terceirizados passa: mudar, criar e excluir bloco POS; e mudar cada coluna LIVRE do bloco ate costura", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        ok(await salvaServicos(c, p, trocaBloco(p.posId, (b) => ({ ...b, observacao: "pos mudou", preco_metro_unidade: 7 }))));
        expect(await colunaPre(c, p.posId, "observacao")).toBe("pos mudou");
        ok(await salvaServicos(c, p, (bl) => [...bl, { ...bloco(bl, p.posId), id: null, observacao: "pos novo" }]));
        expect((await contaServicos(c, p.cadId)).pos).toBe(2);
        ok(await salvaServicos(c, p, (bl) => bl.filter((b) => b.observacao !== "pos novo")));
        expect((await contaServicos(c, p.cadId)).pos).toBe(1);
        const livres: Array<[string, any]> = [
          ["observacao", "livre"],
          ["preco_metro_unidade", 12.5],
          ["desconto_total", 1],
          ["multa_total", 2],
          ["numero_parcelas", 3],
          ["aviamentos_enviados", [{ aviamento_id: p.avi, variante_aviamento_id: null }]],
          ["tecidos_enviados", [p.v1]],
          ["nf_saida", [{ url: "u", data: "2026-12-01" }]],
          ["pt_data_saida", "2026-12-02"],
          ["pt_data_entrada", "2026-12-03"],
          ["pt_aprovacao", "aprovado"],
          ["peca_foto", true],
          ["peca_foto_previsao", "2026-12-15"],
        ];
        for (const [col, valor] of livres) {
          ok(await salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, [col]: valor }))));
          const lida = (await um<any>(c, "SELECT to_jsonb(x) AS r FROM public.producao_terceirizados x WHERE x.id = $1", [p.preId])).r[col];
          expect(lida, `coluna livre ${col} nao gravou`).toEqual(valor);
        }
        // as que a tela nao manda (escrita direta): aprovado, interno
        ok(await comoPostgres(c, "UPDATE public.producao_terceirizados SET aprovado = true, interno = false, empresa_id = NULL WHERE id = $1", [p.preId]));
        await exigeViva(c);
      });
    }, T_MAX);

    it("expedicao_edita_confirmado: salvar_cq em CQ confirmado muda recebida/defeito do bloco-fonte e a Grade Real acompanha", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        const r = await confirma(c, p, {
          variantes: [
            { variante_numero: 1, etapa: "recebimento", grades: { P: 4, M: 5 }, grade_total: 9 },
            { variante_numero: 1, etapa: "defeito", grades: { P: 1, M: 0 }, grade_total: 1 },
          ],
        });
        ok(r);
        const fonte = (await um<any>(c, "SELECT grade_detalhe, quantidade_recebida, quantidade_defeito FROM public.producao_terceirizados WHERE id = $1", [p.preId]));
        expect(fonte.grade_detalhe[p.v1].P).toMatchObject({ recebida: 4, defeito: 1 });
        expect(Number(fonte.quantidade_defeito)).toBe(1);
        const real = (await um<any>(c, "SELECT grades_reais, grade_total_real FROM public.cad_grades WHERE cad_id = $1 AND variante_numero = 1", [p.cadId]));
        expect(real.grades_reais).toEqual({ P: 3, M: 5 });
        expect(Number(real.grade_total_real)).toBe(8);
        expect((await um<any>(c, "SELECT status FROM public.controle_qualidade WHERE cad_id = $1", [p.cadId])).status).toBe("confirmado");
        expect((await um<any>(c, "SELECT coalesce(current_setting('app.exp_trava_expedicao', true), '') AS v"))?.v, "a marca de sessao volta ao que era").toBe("");
        await exigeViva(c);
      });
    }, T_MAX);

    it("a marca nao libera o resto: com app.exp_trava_expedicao='1', DELETE e troca de categoria seguem recusados", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        await c.query("SELECT set_config('app.exp_trava_expedicao', '1', true)");
        await recusada(c, p, () => comoPostgres(c, "DELETE FROM public.producao_terceirizados WHERE id = $1", [p.preId]));
        await recusada(c, p, () => comoPostgres(c, "UPDATE public.producao_terceirizados SET categoria_terceirizado_id = $2 WHERE id = $1", [p.preId, p.catPre2]));
        await recusada(c, p, () => comoPostgres(c, "UPDATE public.producao_terceirizados SET data_entregue = '2026-12-08' WHERE id = $1", [p.preId]));
        await recusada(c, p, () => comoPostgres(c, "INSERT INTO public.producao_terceirizados (cad_id, tenant_id, categoria_terceirizado_id, ativo) VALUES ($1, $2, $3, true)", [p.cadId, p.T, p.catPre]));
        // so a grade por tamanho e as 3 quantidades saem da lista (e so em UPDATE)
        ok(await comoPostgres(c, "UPDATE public.producao_terceirizados SET quantidade_recebida = 11 WHERE id = $1", [p.preId]));
        // sem a marca, a mesma quantidade volta a ser recusada
        await c.query("SELECT set_config('app.exp_trava_expedicao', '', true)");
        await recusada(c, p, () => comoPostgres(c, "UPDATE public.producao_terceirizados SET quantidade_recebida = 12 WHERE id = $1", [p.preId]));
        await exigeViva(c);
      });
    }, T_MAX);

    it("cq_set_oficina_desconto_multa passa", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        const p = await palcoExpTrava(c);
        // a RPC procura o servico de nome exato "Oficina" (ILIKE sem curinga; nome unico por loja): o bloco-fonte do palco passa para o servico "Oficina" da loja (cria se nao houver)
        await semJwt(c, async () => {
          const ja = (await c.query("SELECT id FROM public.categorias_terceirizado WHERE tenant_id = $1 AND nome ILIKE 'oficina' AND etapa = 'ate_costura' AND ativo ORDER BY nome LIMIT 1", [p.T])).rows[0];
          const ofic = ja?.id ?? (await um<{ id: string }>(c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome, etapa) VALUES ($1, 'Oficina', 'ate_costura') RETURNING id", [p.T])).id;
          await c.query("UPDATE public.producao_terceirizados SET categoria_terceirizado_id = $2 WHERE id = $1", [p.preId, ofic]);
        });
        ok(await confirma(c, p));
        ok(await como(c, p.editor, "SELECT public.cq_set_oficina_desconto_multa($1::uuid, 1.5, 2.5)", [p.cadId]));
        const l = await um<any>(c, "SELECT desconto_total, multa_total FROM public.producao_terceirizados WHERE id = $1", [p.preId]);
        expect([Number(l.desconto_total), Number(l.multa_total)]).toEqual([1.5, 2.5]);
        await exigeViva(c);
      });
    }, T_MAX);

    it("mo_livre: aprovar M.O. preenche o preco do bloco ate costura; apagar a linha de M.O. zera mo_linha_id", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        // aprovar M.O. exige a permissao de aprovacao (o editor do palco a tem): a linha ja nasce aprovada
        const linha = ok(
          await comClaims(c, p.editor, "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor, aprovado) VALUES ($1, $2, $3, 100, true) RETURNING id", [p.T, p.modeloId, p.catPre]),
        )[0].id as string;
        ok(await comoPostgres(c, "UPDATE public.producao_terceirizados SET mo_linha_id = $2 WHERE id = $1", [p.preId, linha]));
        // preencher o preco so mexe onde estava zerado (palco: sem preco) e preco e coluna livre
        expect(ok(await comoPostgres(c, "SELECT public._servico_mo_preencher_preco($1::uuid) AS n", [linha]))[0].n).toBe(1);
        expect(Number(await colunaPre(c, p.preId, "preco_metro_unidade"))).toBe(100);
        // apagar a linha da M.O. (FK ON DELETE SET NULL) zera o vinculo
        ok(await comoPostgres(c, "DELETE FROM public.modelo_servico_mo WHERE id = $1", [linha]));
        expect(await colunaPre(c, p.preId, "mo_linha_id")).toBeNull();
        await exigeViva(c);
      });
    }, T_MAX);

    it("desmarcar_cq passa e, depois dele, cada caso da TRAVA acima passa", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        ok(await desmarca(c, p));
        expect((await um<any>(c, "SELECT status FROM public.controle_qualidade WHERE cad_id = $1", [p.cadId])).status).toBe("pendente");
        const [, fServico] = SERVICO[4];
        ok(await fServico(c, p));
        ok(await salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, data_enviado: "2026-12-03" }))));
        ok(await EXPLOSAO[1][1](c, p));
        ok(await salvaCard(c, p, (a) => { a.bom!.tecidos[0].consumo = 3; a.cad = null; a.etiquetas = null; }, { completo: true }));
        ok(await comoPostgres(c, "UPDATE public.modelos SET origem = 'revenda' WHERE id = $1", [p.modeloId]));
        await exigeViva(c);
      });
    }, T_MAX);

    it("voltar_cq_para_servico passa (zera os servicos) com a Expedicao confirmada", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        ok(await como(c, p.editor, "SELECT public.voltar_cq_para_servico($1::uuid)", [p.cadId]));
        expect((await um<any>(c, "SELECT count(*)::int AS n FROM public.controle_qualidade WHERE cad_id = $1", [p.cadId])).n).toBe(0);
        const pre = await um<any>(c, "SELECT data_entregue, quantidade_recebida, quantidade_defeito FROM public.producao_terceirizados WHERE id = $1", [p.preId]);
        expect(pre.data_entregue).toBeNull();
        await exigeViva(c);
      });
    }, T_MAX);

    it("depois de desmarcar, reverter_corte_tecido passa; excluir_cad do rascunho passa", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        ok(await desmarca(c, p));
        ok(await como(c, p.editor, "SELECT public.reverter_corte_tecido($1::uuid)", [p.cadId]));
        expect((await contaServicos(c, p.cadId)).total).toBe(0);
        const r = await palcoExpTrava(c, { enviadoCorte: false, cq: "nenhum", semServicos: true });
        ok(await como(c, r.editor, "SELECT public.excluir_cad($1::uuid)", [r.cadId]));
        expect((await um<any>(c, "SELECT count(*)::int AS n FROM public.cad WHERE id = $1", [r.cadId])).n).toBe(0);
        await exigeViva(c);
      });
    }, T_MAX);
  });

  // =============================================================================================== FORA DO ALCANCE
  describe("FORA DO ALCANCE", () => {
    it("revenda e importado com CQ confirmado: nada e recusado em servico e Explosao (a origem e que nao troca: origem_trocada_recusa)", async () => {
      await withTx(async (c) => {
        for (const origem of ["revenda", "importado"] as const) {
          const p = await palcoConfirmado(c, { origem });
          ok(await SERVICO[4][1](c, p));
          ok(await salvaServicos(c, p, trocaBloco(p.preId, (b) => ({ ...b, data_enviado: "2026-12-03" }))));
          ok(await EXPLOSAO[1][1](c, p));
          ok(await EXPLOSAO[4][1](c, p));
          ok(await salvaServicos(c, p, (bl) => bl.filter((b) => b.id !== p.posId)));
          ok(await EXPLOSAO[0][1](c, p));
          expect((await contaServicos(c, p.cadId)).total, `${origem}: o reverter apaga os servicos`).toBe(0);
        }
        await exigeViva(c);
      });
    }, T_MAX);

    it("Expedicao pendente ou sem CQ: nada e recusado", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        for (const cq of ["pendente", "nenhum"] as const) {
          const p = await palcoExpTrava(c, { cq });
          ok(await SERVICO[0][1](c, p));
          const q = await palcoExpTrava(c, { cq });
          ok(await SERVICO[4][1](c, q));
          ok(await EXPLOSAO[1][1](c, q));
          ok(await salvaCard(c, q, (a) => { a.bom!.tecidos[0].consumo = 3; a.cad = null; a.etiquetas = null; }, { completo: true }));
          ok(await como(c, q.editor, "SELECT public.reverter_corte_tecido($1::uuid)", [q.cadId]));
        }
        await exigeViva(c);
      });
    }, T_MAX);

    it("Reprocessar faltas (reprocessar_faltas_corte) com CQ confirmado passa", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        await superNaLojaTeste(c);
        const antes = await foto(c, p);
        ok(await como(c, USER_TESTE, "SELECT public.reprocessar_faltas_corte($1::uuid) AS r", [p.v1]));
        expect(await foto(c, p), "o Reprocessar faltas nao mexe no que a trava protege").toEqual(antes);
        await exigeViva(c);
      });
    }, T_MAX);

    it("CAD de outra loja: _exp_trava_exigir volta calado e a RPC da o erro de permissao de sempre", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        // a auxiliar interna: com os claims da OUTRA loja volta calada (sem oraculo); com os da loja dona recusa
        ok(await comClaims(c, p.outraLoja, "SELECT public._exp_trava_exigir($1::uuid)", [p.cadId]));
        expect(recusou(await comClaims(c, p.editor, "SELECT public._exp_trava_exigir($1::uuid)", [p.cadId])).msg).toMatch(MSG_CONFIRMADO);
        // a RPC: o usuario da outra loja leva o erro dela (permissao/pagina/CAD nao encontrado), nunca o da trava, e nada muda
        const antes = await foto(c, p);
        const e = recusou(await como(c, p.outraLoja, "SELECT public.reverter_corte_tecido($1::uuid)", [p.cadId]));
        expect(e.msg).not.toMatch(MSG_CONFIRMADO);
        const e2 = recusou(await como(c, p.outraLoja, "SELECT public.salvar_explosao($1::uuid, '[]', '[]', '[]', $2::integer, false)", [p.cadId, await revDoCad(c, p.cadId)]));
        expect(e2.msg).not.toMatch(MSG_CONFIRMADO);
        expect(await foto(c, p)).toEqual(antes);
        await exigeViva(c);
      });
    }, T_MAX);
  });

  // =============================================================================================== I1, E1, E2, E3
  describe("I1, E1, E2, E3", () => {
    it("origem_trocada_recusa: com CQ confirmado, trocar a origem (UPDATE direto e pelo Salvar do card) recusa nas DUAS direcoes; Salvar do card sem trocar origem passa; sem CQ confirmado a troca passa", async () => {
      await withTx(async (c) => {
        const i = await palcoConfirmado(c);
        await recusada(c, i, () => MODELO[0][1](c, i));
        await recusada(c, i, () => MODELO[1][1](c, i));
        ok(await salvaCard(c, i, (a) => { a.header!.observacoes_gerais = "so uma observacao"; }));
        const r = await palcoConfirmado(c, { origem: "revenda" });
        await recusada(c, r, () => comoPostgres(c, "UPDATE public.modelos SET origem = 'interno' WHERE id = $1", [r.modeloId]));
        await recusada(c, r, () => comoPostgres(c, "UPDATE public.modelos SET origem = 'importado' WHERE id = $1", [r.modeloId]));
        await recusada(c, r, () => salvaCard(c, r, (a) => { a.header!.origem = "interno"; }));
        const m = await palcoConfirmado(c, { origem: "importado" });
        await recusada(c, m, () => comoPostgres(c, "UPDATE public.modelos SET origem = 'revenda' WHERE id = $1", [m.modeloId]));
        // sem recebimento confirmado a troca passa
        const s = await palcoExpTrava(c);
        ok(await comoPostgres(c, "UPDATE public.modelos SET origem = 'revenda' WHERE id = $1", [s.modeloId]));
        await exigeViva(c);
      });
    }, T_MAX);

    it("origem_ida_volta_recusa: interno sem pre finalizado -> revenda (passa), Confirmar como revenda (passa), revenda -> interno RECUSA; o produto segue revenda", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        const p = await palcoExpTrava(c, { preFinalizado: false });
        ok(await comoPostgres(c, "UPDATE public.modelos SET origem = 'revenda' WHERE id = $1", [p.modeloId]));
        ok(await confirma(c, p));
        await recusada(c, p, () => comoPostgres(c, "UPDATE public.modelos SET origem = 'interno' WHERE id = $1", [p.modeloId]));
        expect((await um<any>(c, "SELECT origem FROM public.modelos WHERE id = $1", [p.modeloId])).origem).toBe("revenda");
        await exigeViva(c);
      });
    }, T_MAX);

    it("card_material_recusa: salvar_card_planejamento e salvar_cad_completo mudando tecido, aviamento, etiqueta ou grade planejada recusam, um caso por tipo, e nada grava; cobre um material so do card e um da Explosao", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        for (const [nome, f] of CARD) {
          await recusada(c, p, () => f(c, p)).catch((e) => {
            throw new Error(`${nome}: ${e.message}`);
          });
        }
        await exigeViva(c);
      });
    }, T_MAX);

    it("bom_card_rpc_recusa: salvar_modelo_bom (RPC do BOM, por fora do Salvar do card) mudando tecido, aviamento ou grade do card recusa e nada grava; sem mudanca passa; depois de desmarcar passa e muda", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        const casos: Array<[string, (b: { tecidos: any[]; aviamentos: any[]; grades: any[] }) => void]> = [
          ["tecido", (b) => { b.tecidos[0].consumo = 9; }],
          ["aviamento", (b) => { b.aviamentos[0].consumo = 9; }],
          ["grade do card", (b) => { b.grades[0].grades = { P: 6, M: 5 }; b.grades[0].grade_total = 11; }],
        ];
        for (const [nome, f] of casos) {
          await recusada(c, p, () => salvaBom(c, p, f)).catch((e) => {
            throw new Error(`${nome}: ${e.message}`);
          });
        }
        // o mesmo BOM, sem mudanca: passa e o retrato (colunas lidas direto das tabelas) fica igual
        const f0 = await colunasDoRetrato(c, p);
        ok(await salvaBom(c, p));
        const f1 = await colunasDoRetrato(c, p);
        for (const t of Object.keys(f0)) expect(f1[t], `o Salvar do BOM sem mudanca mexeu em ${t}`).toEqual(f0[t]);
        // depois de desmarcar a confirmacao, o mesmo pedido que recusou passa e MUDA o consumo
        ok(await desmarca(c, p));
        ok(await salvaBom(c, p, (b) => { b.tecidos[0].consumo = 9; }));
        expect(Number((await um<any>(c, "SELECT consumo FROM public.modelo_tecidos WHERE modelo_id = $1 ORDER BY numero, tipo LIMIT 1", [p.modeloId])).consumo)).toBe(9);
        await exigeViva(c);
      });
    }, T_MAX);

    it("card_sem_material_passa: Salvar do card mudando so data de lancamento, preco e observacao passa; a Grade Real segue igual; no palco coerente a regravacao completa SEM mudanca passa", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        const reais = async () => (await c.query("SELECT variante_numero, grades_reais, grade_total_real FROM public.cad_grades WHERE cad_id = $1 ORDER BY variante_numero", [p.cadId])).rows;
        const antes = await reais();
        // o preco de venda e uma secao a parte: quem muda aqui e o super admin (o editor comum do palco nao a tem)
        ok(await salvaCard(c, p, (a) => { a.header!.data_lancamento = "2027-03-01"; a.header!.preco_venda = 199.9; a.header!.observacoes_gerais = "nova observacao"; }, { quem: USER_TESTE }));
        const m = await um<any>(c, "SELECT data_lancamento::text AS d, preco_venda, observacoes_gerais FROM public.modelos WHERE id = $1", [p.modeloId]);
        expect([m.d, Number(m.preco_venda), m.observacoes_gerais]).toEqual(["2027-03-01", 199.9, "nova observacao"]);
        expect(await reais()).toEqual(antes);
        // a regravacao completa sem mudanca (o palco e coerente: CAD = card): se a lista de colunas do retrato mudar sozinha, e PARE
        const f0 = await colunasDoRetrato(c, p);
        ok(await salvaCard(c, p, undefined, { completo: true, quem: USER_TESTE }));
        const f1 = await colunasDoRetrato(c, p);
        for (const t of Object.keys(f0)) expect(f1[t], `a regravacao completa sem mudanca mexeu em ${t} (coluna do retrato: PARE e avise quem coordena)`).toEqual(f0[t]);
        await exigeViva(c);
      });
    }, T_MAX);

    it("custos_adicionais_livre: Salvar do card mudando so os CUSTOS ADICIONAIS passa com o recebimento confirmado e grava (a coluna nao entra no retrato; Tarefa 3, rodada 1, I-2)", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        const custos = [{ descricao: "Frete", valor: 3.5 }, { descricao: "Lavanderia", valor: 1.25 }];
        ok(await salvaCard(c, p, (a) => { a.header!.custos_adicionais = custos; }, { quem: USER_TESTE }));
        const m = await um<any>(c, "SELECT custos_adicionais FROM public.modelos WHERE id = $1", [p.modeloId]);
        expect(m.custos_adicionais).toEqual(custos);
        await exigeViva(c);
      });
    }, T_MAX);

    it("card_noop_real: para CADA interno confirmado da copia, o Salvar do card da tela TRAVADA (cabecalho + _bom, _etiquetas e _cad nulos) passa", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        const alvo = await internosConfirmadosDaCopia(c);
        expect(alvo.length, "preciso de ao menos 1 interno confirmado na copia").toBeGreaterThanOrEqual(1);
        const falhas: string[] = [];
        for (const a of alvo) {
          const r = await salvaCard(c, { editor: USER_TESTE } as PalcoExp, undefined, { quem: USER_TESTE, modeloId: a.modelo });
          if (!r.ok) falhas.push(`${a.modelo}: ${r.code} ${r.msg}`);
        }
        console.info(`card_noop_real: n = ${alvo.length} internos confirmados da copia`);
        expect(falhas, "Salvar do card da tela travada recusado").toEqual([]);
        await exigeViva(c);
      });
    }, T_MAX);

    it("card_regrava_cad_divergente_recusa: regravacao completa de um CAD cujo cad_grades diverge de modelo_grades (caso real da copia: 'C1 Producao 01', variante 3 so no CAD) e RECUSADA e nada grava", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        const cadId = "f93c1119-f024-42ed-bf06-2283c988e4ae";
        const real = await um<any>(
          c,
          `SELECT c.modelo_id, m.nome, (SELECT status FROM public.controle_qualidade q WHERE q.cad_id = c.id) AS cq,
                  EXISTS (SELECT 1 FROM public.cad_grades g WHERE g.cad_id = c.id AND g.variante_numero = 3
                            AND NOT EXISTS (SELECT 1 FROM public.modelo_grades mg WHERE mg.modelo_id = c.modelo_id AND mg.variante_numero = 3)) AS so_no_cad
             FROM public.cad c JOIN public.modelos m ON m.id = c.modelo_id WHERE c.id = $1`,
          [cadId],
        );
        expect(real, "o CAD real do achado nao esta mais na copia").toBeTruthy();
        expect(real.nome).toBe("C1 Producao 01");
        expect(real.so_no_cad, "a variante 3 nao esta mais so no CAD").toBe(true);
        expect(real.cq).toBe("confirmado");
        const p = { cadId, modeloId: real.modelo_id, editor: USER_TESTE } as PalcoExp;
        await recusada(c, p, () => salvaCard(c, p, undefined, { completo: true, quem: USER_TESTE }));
        await exigeViva(c);
      });
    }, T_MAX);

    it("voltar_dev_recusa: voltar_modelo_desenvolvimento recusa com a Expedicao confirmada; passa depois de desmarcar; revenda passa; excluir_cad do rascunho passa", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        await recusada(c, p, () => MODELO[2][1](c, p));
        expect((await um<any>(c, "SELECT enviado_cad FROM public.modelos WHERE id = $1", [p.modeloId])).enviado_cad).toBe(true);
        ok(await desmarca(c, p));
        ok(await MODELO[2][1](c, p));
        expect((await um<any>(c, "SELECT enviado_cad FROM public.modelos WHERE id = $1", [p.modeloId])).enviado_cad).toBe(false);
        const r = await palcoConfirmado(c, { origem: "revenda" });
        ok(await MODELO[2][1](c, r));
        expect((await um<any>(c, "SELECT enviado_cad FROM public.modelos WHERE id = $1", [r.modeloId])).enviado_cad).toBe(false);
        const d = await palcoExpTrava(c, { enviadoCorte: false, cq: "nenhum", semServicos: true });
        ok(await como(c, d.editor, "SELECT public.excluir_cad($1::uuid)", [d.cadId]));
        expect((await um<any>(c, "SELECT enviado_cad FROM public.modelos WHERE id = $1", [d.modeloId])).enviado_cad).toBe(false);
        await exigeViva(c);
      });
    }, T_MAX);

    it("confirmar_sem_pre_finalizado_recusa: 1o Confirmar com servico ate costura sem data_entregue (e sem servico ate costura nenhum) recusa com exp_pre_nao_finalizado: e o CQ e os blocos ficam como antes", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        const a = await palcoExpTrava(c, { preFinalizado: false });
        await recusada(c, a, () => confirma(c, a), MSG_PRE);
        expect((await um<any>(c, "SELECT status FROM public.controle_qualidade WHERE cad_id = $1", [a.cadId])).status).toBe("pendente");
        // interno cortado SEM nenhum servico ate a costura (D3): a lista de hoje tambem o esconde
        const b = await palcoExpTrava(c, { semServicos: true });
        await recusada(c, b, () => confirma(c, b, { variantes: [{ variante_numero: 1, etapa: "recebimento", grades: { P: 5, M: 5 }, grade_total: 10 }], reais: [{ variante_numero: 1, grades: { P: 5, M: 5 }, grade_total: 10 }] }), MSG_PRE);
        expect((await um<any>(c, "SELECT status FROM public.controle_qualidade WHERE cad_id = $1", [b.cadId])).status).toBe("pendente");
        await exigeViva(c);
      });
    }, T_MAX);

    it("confirmar_sem_corte_recusa: 1o Confirmar de interno com o pre finalizado e cad.enviado_corte falso recusa com exp_pre_nao_finalizado: e nada grava", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        const p = await palcoExpTrava(c, { enviadoCorte: false });
        await recusada(c, p, () => confirma(c, p), MSG_PRE);
        expect((await um<any>(c, "SELECT status FROM public.controle_qualidade WHERE cad_id = $1", [p.cadId])).status).toBe("pendente");
        await exigeViva(c);
      });
    }, T_MAX);

    it("confirmar_devolvido_recusa: 1o Confirmar de interno com o pre finalizado e o card DEVOLVIDO ao Desenvolvimento (enviado_cad falso) recusa com exp_pre_nao_finalizado: e nada grava; reenviado, passa", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        const p = await palcoExpTrava(c);
        // a Expedicao ainda esta pendente: o Devolver ao Desenvolvimento passa pela trava (que so vale com o recebimento confirmado)
        ok(await como(c, p.editor, "SELECT public.voltar_modelo_desenvolvimento($1::uuid)", [p.modeloId]));
        expect((await um<any>(c, "SELECT enviado_cad FROM public.modelos WHERE id = $1", [p.modeloId])).enviado_cad).toBe(false);
        await recusada(c, p, () => confirma(c, p), MSG_PRE);
        expect((await um<any>(c, "SELECT status FROM public.controle_qualidade WHERE cad_id = $1", [p.cadId])).status).toBe("pendente");
        // salvar sem confirmar segue passando (so a PASSAGEM para confirmado confere)
        ok(await confirma(c, p, { confirmar: false }));
        // reenviado ao CAD: confirma
        await comoPostgres(c, "UPDATE public.modelos SET enviado_cad = true WHERE id = $1", [p.modeloId]);
        ok(await confirma(c, p));
        expect((await um<any>(c, "SELECT status FROM public.controle_qualidade WHERE cad_id = $1", [p.cadId])).status).toBe("confirmado");
        await exigeViva(c);
      });
    }, T_MAX);

    it("confirmar_com_pre_finalizado_passa: recebida vinda deste mesmo Salvar conta; revenda e importado nunca caem na conferencia", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        // a recebida chega NESTE Salvar (o bloco-fonte nasce sem recebida): a conferencia vem depois do _core, entao conta
        const p = await palcoExpTrava(c, { recebidaNoSalvar: true });
        ok(
          await confirma(c, p, {
            variantes: [
              { variante_numero: 1, etapa: "recebimento", grades: { P: 5, M: 5 }, grade_total: 10 },
              { variante_numero: 2, etapa: "recebimento", grades: { P: 5, M: 5 }, grade_total: 10 },
            ],
          }),
        );
        expect((await um<any>(c, "SELECT status FROM public.controle_qualidade WHERE cad_id = $1", [p.cadId])).status).toBe("confirmado");
        for (const origem of ["revenda", "importado"] as const) {
          const r = await palcoExpTrava(c, { origem, preFinalizado: false, enviadoCorte: false });
          ok(await confirma(c, r));
          expect((await um<any>(c, "SELECT status FROM public.controle_qualidade WHERE cad_id = $1", [r.cadId])).status, origem).toBe("confirmado");
        }
        await exigeViva(c);
      });
    }, T_MAX);

    it("editar_confirmado_antigo_passa: recebimento JA confirmado com pre nao finalizado (caso Elara) salva com _confirmar verdadeiro; Salvar sem _confirmar em CQ pendente passa; desmarcar_cq passa", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        const p = await palcoExpTrava(c, { preFinalizado: false, cq: "confirmado" });
        ok(await confirma(c, p, { confirmar: true }));
        ok(await desmarca(c, p));
        const q = await palcoExpTrava(c, { preFinalizado: false });
        ok(await confirma(c, q, { confirmar: false }));
        expect((await um<any>(c, "SELECT status FROM public.controle_qualidade WHERE cad_id = $1", [q.cadId])).status).toBe("pendente");
        await exigeViva(c);
      });
    }, T_MAX);
  });

  // =============================================================================================== D1 (correcao final B): gravacao DIRETA em modelo_etiquetas e aplicar_simulacao_modelo
  describe("D1 (correcao final B): modelo_etiquetas direto + aplicar_simulacao_modelo", () => {
    const etqDoCard = async (c: Client, modeloId: string) => (await um<{ id: string }>(c, "SELECT id FROM public.modelo_etiquetas WHERE modelo_id = $1 ORDER BY id LIMIT 1", [modeloId])).id;
    const linhaEtq = async (c: Client, id: string) => await um<any>(c, "SELECT etiqueta_id, cor_id, numero, consumo::float AS consumo, loss_percent::float AS loss, custo_previsto::float AS custo, modelo_id FROM public.modelo_etiquetas WHERE id = $1", [id]);
    /** Uma etiqueta e uma cor a mais da Loja Teste (para trocar `etiqueta_id` e `cor_id`), criadas como dono do banco. */
    const extrasDaLoja = async (c: Client, T: string) =>
      semJwt(c, async () => ({
        etq2: (await um<{ id: string }>(c, "INSERT INTO public.etiquetas (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `ITEST EXP etq2 ${Math.random().toString(36).slice(2, 8)}`])).id,
        cor: (await um<{ id: string }>(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `ITEST EXP cor ${Math.random().toString(36).slice(2, 8)}`])).id,
      }));
    /** A 999930 e a do arquivo e o gatilho existe, DEFINER, com o WHEN que o limita a quem grava como authenticated/anon (sem ele a trava nunca valeria: dentro da funcao DEFINER current_user e o dono). */
    const gatilhoDeEtiquetas = async (c: Client) =>
      um<{ def: string; secdef: boolean }>(
        c,
        `SELECT pg_get_triggerdef(t.oid) AS def, p.prosecdef AS secdef FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
          WHERE t.tgrelid = 'public.modelo_etiquetas'::regclass AND t.tgname = 'trg_zz_exp_trava_modelo_etiquetas' AND NOT t.tgisinternal AND t.tgenabled = 'O'`,
      );

    it("etiquetas_direto_recusa: authenticated, em card CONFIRMADO, recusa UPDATE de loss_percent, consumo, numero, cor_id, etiqueta_id e modelo_id (nos 2 sentidos), INSERT e DELETE; nada grava", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        const q = await palcoExpTrava(c); // 2o card da mesma loja, SEM recebimento confirmado
        const { etq2, cor } = await extrasDaLoja(c, p.T);
        const id = await etqDoCard(c, p.modeloId);
        const idQ = await etqDoCard(c, q.modeloId);
        const g = await gatilhoDeEtiquetas(c);
        expect(g?.secdef, "a funcao do gatilho e DEFINER (le o CAD e a Expedicao sem depender da RLS de quem grava)").toBe(true);
        expect(g?.def).toMatch(/WHEN \(+CURRENT_USER = ANY \(ARRAY\['authenticated'::name, 'anon'::name\]\)+ EXECUTE FUNCTION fn_exp_trava_modelo_etiquetas\(\)$/);
        const casos: Array<[string, string, any[]]> = [
          ["loss_percent", "UPDATE public.modelo_etiquetas SET loss_percent = 3 WHERE id = $1", [id]],
          ["consumo", "UPDATE public.modelo_etiquetas SET consumo = 9 WHERE id = $1", [id]],
          ["numero", "UPDATE public.modelo_etiquetas SET numero = 5 WHERE id = $1", [id]],
          ["cor_id", "UPDATE public.modelo_etiquetas SET cor_id = $2 WHERE id = $1", [id, cor]],
          ["etiqueta_id", "UPDATE public.modelo_etiquetas SET etiqueta_id = $2 WHERE id = $1", [id, etq2]],
          ["modelo_id: tirar a linha do card confirmado", "UPDATE public.modelo_etiquetas SET modelo_id = $2 WHERE id = $1", [id, q.modeloId]],
          ["modelo_id: pôr a linha de um card livre no confirmado", "UPDATE public.modelo_etiquetas SET modelo_id = $2 WHERE id = $1", [idQ, p.modeloId]],
          ["INSERT", "INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, numero, consumo, loss_percent) VALUES ($2, $1, $3, 2, 1, 0)", [p.modeloId, p.T, p.etq]],
          ["DELETE", "DELETE FROM public.modelo_etiquetas WHERE id = $1", [id]],
          ["DELETE de todas as linhas do card", "DELETE FROM public.modelo_etiquetas WHERE modelo_id = $1", [p.modeloId]],
        ];
        for (const [nome, sql, par] of casos) {
          const antesP = await foto(c, p);
          const antesQ = await foto(c, q);
          const e = recusou(await como(c, p.editor, sql, par));
          expect(e.msg, `${nome}: mensagem (${e.code})`).toMatch(MSG_CONFIRMADO);
          expect(e.code, `${nome}: codigo`).toBe("P0001");
          expect(await foto(c, p), `${nome}: mudou o card confirmado`).toEqual(antesP);
          expect(await foto(c, q), `${nome}: mudou o outro card`).toEqual(antesQ);
        }
        // a linha esta como estava, e o desmarcar libera o MESMO pedido (a trava vale so enquanto confirmado)
        expect(await linhaEtq(c, id)).toMatchObject({ numero: 1, consumo: 1, loss: 0, modelo_id: p.modeloId });
        ok(await desmarca(c, p));
        ok(await como(c, p.editor, "UPDATE public.modelo_etiquetas SET loss_percent = 3 WHERE id = $1", [id]));
        expect((await linhaEtq(c, id)).loss).toBe(3);
        await exigeViva(c);
      });
    }, T_MAX);

    it("etiquetas_custo_livre: authenticated mudando SO o custo_previsto (ou nada) numa linha de card CONFIRMADO passa e grava", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        const id = await etqDoCard(c, p.modeloId);
        ok(await como(c, p.editor, "UPDATE public.modelo_etiquetas SET custo_previsto = 12.34 WHERE id = $1", [id]));
        expect((await linhaEtq(c, id)).custo).toBe(12.34);
        // o mesmo valor nas 6 colunas travadas (o Salvar do card regrava a linha inteira): passa
        ok(await como(c, p.editor, "UPDATE public.modelo_etiquetas SET loss_percent = loss_percent, consumo = consumo, numero = numero, cor_id = cor_id, etiqueta_id = etiqueta_id, modelo_id = modelo_id, custo_previsto = 5.5 WHERE id = $1", [id]));
        expect((await linhaEtq(c, id)).custo).toBe(5.5);
        await exigeViva(c);
      });
    }, T_MAX);

    it("etiquetas_livre_sem_confirmacao: o mesmo UPDATE, INSERT e DELETE passam e gravam em card pendente, sem CQ, revenda e importado (mesmo com CQ confirmado) e depois de desmarcar", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        const estados: Array<[string, OpcPalcoLite]> = [
          ["CQ pendente", { cq: "pendente" }],
          ["sem CQ", { cq: "nenhum" }],
          ["revenda com CQ confirmado", { origem: "revenda", cq: "confirmado" }],
          ["importado com CQ confirmado", { origem: "importado", cq: "confirmado" }],
        ];
        for (const [nome, o] of estados) {
          const p = await palcoExpTrava(c, o);
          const id = await etqDoCard(c, p.modeloId);
          ok(await como(c, p.editor, "UPDATE public.modelo_etiquetas SET loss_percent = 3, consumo = 2, numero = 4 WHERE id = $1", [id]));
          expect(await linhaEtq(c, id), `${nome}: UPDATE gravou`).toMatchObject({ loss: 3, consumo: 2, numero: 4 });
          const novo = ok(await como(c, p.editor, "INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, numero, consumo, loss_percent) VALUES ($2, $1, $3, 2, 1, 0) RETURNING id", [p.modeloId, p.T, p.etq]))[0].id as string;
          expect((await linhaEtq(c, novo)).modelo_id, `${nome}: INSERT gravou`).toBe(p.modeloId);
          ok(await como(c, p.editor, "DELETE FROM public.modelo_etiquetas WHERE id = $1", [novo]));
          expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelo_etiquetas WHERE id = $1", [novo])).n), `${nome}: DELETE apagou`).toBe(0);
        }
        await exigeViva(c);
      });
    }, T_MAX);

    it("etiquetas_so_a_gravacao_direta: dono do banco (sem claims) e funcao DEFINER chamada pelo authenticated PASSAM em card CONFIRMADO (o criterio e quem grava, nao o JWT); o Salvar do card sem mudanca passa", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        const id = await etqDoCard(c, p.modeloId);
        // dono do banco, sem claims (migration, kit, servidor)
        ok(await comoPostgres(c, "UPDATE public.modelo_etiquetas SET loss_percent = 2 WHERE id = $1", [id]));
        expect((await linhaEtq(c, id)).loss).toBe(2);
        // uma funcao DEFINER (como as RPCs do dono) chamada pelo authenticated COM o JWT: o UPDATE por dentro passa, mesmo mudando o loss/consumo/numero, INSERT e DELETE. Se o criterio fosse auth.uid() ou o papel do JWT, isto recusaria.
        await c.query(`CREATE FUNCTION public._teste_exp_escreve_etq(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
          BEGIN
            UPDATE public.modelo_etiquetas SET loss_percent = 4, consumo = 3, numero = 7 WHERE id = _id;
            INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, numero, consumo, loss_percent) SELECT tenant_id, modelo_id, etiqueta_id, 9, 1, 0 FROM public.modelo_etiquetas WHERE id = _id;
            DELETE FROM public.modelo_etiquetas WHERE numero = 9 AND modelo_id = (SELECT modelo_id FROM public.modelo_etiquetas WHERE id = _id);
          END $$`);
        await c.query("GRANT EXECUTE ON FUNCTION public._teste_exp_escreve_etq(uuid) TO authenticated");
        ok(await como(c, p.editor, "SELECT public._teste_exp_escreve_etq($1::uuid)", [id]));
        expect(await linhaEtq(c, id), "a funcao DEFINER mudou a linha").toMatchObject({ loss: 4, consumo: 3, numero: 7 });
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelo_etiquetas WHERE modelo_id = $1", [p.modeloId])).n)).toBe(1);
        // o Salvar da tela travada (so o cabecalho) e a regravacao completa SEM mudanca de insumo passam (mesmo texto das linhas)
        await comoPostgres(c, "UPDATE public.modelo_etiquetas SET loss_percent = 0, consumo = 1, numero = 1 WHERE id = $1", [id]);
        ok(await salvaCard(c, p, (a) => { a.header!.observacoes_gerais = "so o cabecalho"; }, { quem: USER_TESTE }));
        ok(await salvaCard(c, p, undefined, { completo: true, quem: USER_TESTE }));
        expect(await linhaEtq(c, id)).toMatchObject({ loss: 0, consumo: 1, numero: 1 });
        await exigeViva(c);
      });
    }, T_MAX);

    it("etiquetas_salvar_do_card_livre: em card SEM recebimento confirmado o Salvar do card muda o insumo pela RPC (o escritor do card segue gravando); no confirmado a RPC que muda o insumo recusa", async () => {
      await withTx(async (c) => {
        await aplicaExpTrava(c);
        const livre = await palcoExpTrava(c);
        ok(await salvaCard(c, livre, (a) => { a.etiquetas![0].consumo = 3; a.etiquetas![0].loss_percent = 2; }, { completo: true, quem: USER_TESTE }));
        expect(await linhaEtq(c, await etqDoCard(c, livre.modeloId))).toMatchObject({ consumo: 3, loss: 2 });
        const p = await palcoConfirmado(c);
        await recusada(c, p, () => salvaCard(c, p, (a) => { a.etiquetas![0].consumo = 3; }, { completo: true, quem: USER_TESTE }));
        await exigeViva(c);
      });
    }, T_MAX);

    it("simulacao_recusa: aplicar_simulacao_modelo (OTB) em card CONFIRMADO recusa com exp_recebimento_confirmado e nada grava; passa em card livre e depois de desmarcar; CAD de outra loja nao ganha oraculo", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c);
        // o wrapper exige o modulo e a pagina OTB (a recusa da trava vem DEPOIS deles)
        await semJwt(c, async () => {
          await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object('otb', true::boolean) WHERE tenant_id = $1", [p.T]);
          await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'otb', true, true) ON CONFLICT DO NOTHING", [p.editor, p.T]);
        });
        const sim = (modeloId: string, quem: string) => como(c, quem, "SELECT public.aplicar_simulacao_modelo($1::uuid, NULL, '[]'::jsonb, '[]'::jsonb)", [modeloId]);
        await recusada(c, p, () => sim(p.modeloId, p.editor));
        const gradesAntes = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelo_grades WHERE modelo_id = $1", [p.modeloId])).n);
        expect(gradesAntes, "a grade do card segue la").toBeGreaterThan(0);
        // o card livre da mesma loja: passa (a simulacao troca a grade por uma de profundidade 0 => 0 linhas)
        const livre = await palcoExpTrava(c);
        ok(await sim(livre.modeloId, p.editor));
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelo_grades WHERE modelo_id = $1", [livre.modeloId])).n)).toBe(0);
        // revenda com CQ confirmado: a trava e so do interno (a simulacao recusa por conta propria: sim_so_card_interno)
        const rev = await palcoExpTrava(c, { origem: "revenda", cq: "confirmado" });
        expect(recusou(await sim(rev.modeloId, p.editor)).msg).toMatch(/^sim_so_card_interno/);
        // outra loja: quem chama nao e da loja do card; o erro e o de sempre (nao ha oraculo da confirmacao)
        const e = recusou(await sim(p.modeloId, p.outraLoja));
        expect(e.msg, "a pessoa de outra loja nao descobre se o card esta confirmado").not.toMatch(MSG_CONFIRMADO);
        // depois de desmarcar a confirmacao, passa e a grade e trocada de verdade
        ok(await desmarca(c, p));
        ok(await sim(p.modeloId, p.editor));
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelo_grades WHERE modelo_id = $1", [p.modeloId])).n)).toBe(0);
        await exigeViva(c);
      });
    }, T_MAX);
  });

  // =============================================================================================== ACEITACAO da spec
  describe("ACEITACAO", () => {
    it("apos cada tentativa recusada, as colunas travadas dos blocos ate costura, a Explosao, o BOM e a grade do card, a origem e enviado_cad estao identicos ao retrato de antes", async () => {
      await withTx(async (c) => {
        const p = await palcoConfirmado(c, { extras: ["interno"] });
        const todas = [...SERVICO, TRAVA_SERVICO_E_POS, ...EXPLOSAO, ...CARD, ...MODELO];
        for (const [nome, f, re] of todas as Array<[string, (c: Client, p: PalcoExp) => Promise<R>, RegExp?]>) {
          const antes = await foto(c, p);
          const r = await f(c, p);
          expect(r.ok, `${nome}: devia ter sido recusada`).toBe(false);
          expect((r as any).msg, nome).toMatch(re ?? MSG_CONFIRMADO);
          expect(await foto(c, p), `${nome}: mudou o que a trava protege`).toEqual(antes);
        }
        // e o payload da tela sem mudanca segue passando (o desenho inteiro nao pode recusar o Salvar do dia a dia)
        const { blocos } = payloadDaTela(await linhasAtivas(c, p.cadId));
        expect(blocos.length).toBeGreaterThan(0);
        ok(await salvaServicos(c, p));
        await exigeViva(c);
      });
    }, T_MAX);
  });
});
