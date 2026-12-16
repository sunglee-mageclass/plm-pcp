// E1 — REVISÃO FINAL (16/dez), pré-deploy: o teste CURTO dos leitores num card com sobra confirmada (74 digitados, tamanhos 8/16/24/24 = 72) — o veredito 72 × 74 da D7 (`sobra-72x74.md`) em banco de verdade:
//   74 = o que é do TOTAL da cor → reserva de tecido (`_estoque_tecido_core`), necessidade do forro/pares (`_grade_soma_pares`), kanban "grade preenchida" (`_avaliar_condicoes_kanban_core`) e o custo previsto
//        do insumo vinculado a um tamanho (`_custo_calcular`: numerador = o tamanho, 24; denominador = o total, 74);
//   72 = o que é POR TAMANHO → o mapa de tamanhos (`_grade_mapa_modelo`: insumo/SKU) e o CAD da Explosão (`cad_grades` + o consumo de aviamento = consumo × 72).
// Só leitura de regra que já existe (nenhuma migration nova); SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx); a 175000 + a 176000 são aplicadas DENTRO da txn pelo harness (aplicaE1).
import { describe, it, expect } from "vitest";
import type { Client as PgClient } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicaE1 } from "./e1-helpers";
import { GRADE_6 } from "../fixtures/grade-unica-casos";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const A = USER_TESTE;
const PROP_1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const G72 = { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 }; // a conta nova de 74 em 1-2-3-3 (soma 72, sobram 2)
const G0 = { "34|PPP": 0, "36|PP": 0, "38|P": 0, "40|M": 0, "42|G": 0, "44|GG": 0 }; // a conta nova de 5 em 1-2-3-3 (5 < S = 9: tudo 0, sobram 5)

const J = (v: unknown) => JSON.stringify(v);
type Cenario = { m: string; vt: string; art: string };

/** O cenário: card interno 1-2-3-3 com 1 cor no Tecido 1 (consumo 1, R$ 10/m), a sobra de `total` CONFIRMADA por A pelo gravador unico, 1 insumo vinculado ao tamanho 40|M (R$ 10, consumo 1) e 1 aviamento (consumo 2). */
async function cenario(c: PgClient, total: number, grades: Record<string, number>): Promise<Cenario> {
  await c.query("SET LOCAL statement_timeout = '240s'");
  await aplicaE1(c, "176000");
  const sufixo = Math.random().toString(36).slice(2, 8);
  const cen = await semJwt(c, async () => {
    await c.query(`UPDATE public.tenant_config SET tamanhos_grade = $2::jsonb WHERE tenant_id = $1`, [T, J(GRADE_6)]);
    for (const mod of ["criacao", "entrada_saida", "otb"]) await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, mod]);
    // o gate de etapa lê a posição DERIVADA quando a chave do kanban automático está ligada (a única porta de escrita da chave é a GUC da RPC): desliga ANTES de pôr o status
    await c.query("SELECT set_config('app.kanban_chave', 'rpc', true)");
    await c.query(`UPDATE public.tenant_config SET kanban_automatico = false, explosao_envio_status = NULL WHERE tenant_id = $1`, [T]);
    await c.query("SELECT set_config('app.kanban_chave', '', true)");
    const art = (await um<{ id: string }>(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `ITEST E1LEI t1 ${sufixo}`])).id;
    const cor = (await um<{ id: string }>(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `ITEST E1LEI cor ${sufixo}`])).id;
    const vt = (await um<{ id: string }>(c, `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, 'v1a', $3) RETURNING id`, [T, art, cor])).id;
    const m = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, proporcoes, tamanho_tipo) VALUES ($1, $2, 'interno', true, $3::jsonb, 'letra') RETURNING id`, [T, `ITEST-E1LEI ${sufixo}`, J(PROP_1233)])).id;
    const mt = (await um<{ id: string }>(c, `INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo) VALUES ($1, $2, 1, 'tecido', 1) RETURNING id`, [m, art])).id;
    await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, 1, 1)`, [mt, vt]);
    const et = (await um<{ id: string }>(c, `INSERT INTO public.etiquetas (tenant_id, nome, preco, formato_tamanho, tamanho_vinculado) VALUES ($1, $2, 10, 'nenhum', '40|M') RETURNING id`, [T, `ITEST E1LEI insumo ${sufixo}`])).id;
    await c.query(`INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, numero, consumo, loss_percent) VALUES ($1, $2, $3, 1, 1, 0)`, [T, m, et]);
    const avi = (await um<{ id: string }>(c, `INSERT INTO public.aviamentos (tenant_id, codigo_nome, preco) VALUES ($1, $2, 1) RETURNING id`, [T, `ITEST E1LEI avi ${sufixo}`])).id;
    await c.query(`INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero, consumo) VALUES ($1, $2, 1, 2)`, [m, avi]);
    return { m, vt, art };
  });
  // a sobra CONFIRMADA por A, pelo gravador unico (a mesma chamada que o Sheet/Plan. Tecido fazem)
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [J({ sub: A, role: "authenticated" })]);
  await c.query(`SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, null, 'recusa')`, [cen.m, J([{ variante_numero: 1, grade_total: total, grades, confirma_sobra: true }])]);
  return cen;
}
const num = (v: unknown) => Number(v);

describe.skipIf(!RODA)("E1 revisão final — os leitores de um card com sobra confirmada: 74 no que é do TOTAL, 72 no que é POR TAMANHO (veredito D7 em banco de verdade)", () => {
  it("card 74/72: reserva de tecido, forro/pares, kanban e custo do insumo por tamanho leem 74; o mapa de tamanhos e o CAD (Explosão: cad_grades + aviamento) leem 72", async () => {
    await withTx(async (c) => {
      const { m, vt } = await cenario(c, 74, G72);
      // a linha do card: total 74, tamanhos 72, sobra confirmada por A
      const l = (await c.query(`SELECT grade_total AS t, grades AS g, sobra_confirmada_por AS sp FROM public.modelo_grades WHERE modelo_id = $1`, [m])).rows[0];
      expect(l).toMatchObject({ t: 74, g: G72, sp: A });

      // 74 — a RESERVA de tecido = consumo × total (a necessidade/o pedido saem do mesmo total)
      const est = (await c.query(`SELECT reservado FROM public._estoque_tecido_core($1::uuid) WHERE variante_tecido_id = $2`, [T, vt])).rows;
      expect(est).toHaveLength(1);
      expect(num(est[0].reservado)).toBe(74);

      // 74 — o forro/pares: `_grade_soma_pares` = Σ dos TOTAIS das cores casadas
      expect(num((await um<{ r: string }>(c, `SELECT public._grade_soma_pares($1::uuid, ARRAY[$2]::uuid[]) AS r`, [m, vt])).r)).toBe(74);

      // 74 — o KANBAN lê o total ("grade preenchida" e "toda variante com grade")
      const kb = (await um<{ r: Record<string, Record<string, boolean>> }>(c, `SELECT public._avaliar_condicoes_kanban_core($1::uuid, ARRAY[$2]::uuid[]) AS r`, [T, m])).r[m];
      expect(kb).toMatchObject({ grade_preenchida: true });

      // 74 — o CUSTO previsto do insumo vinculado ao tamanho 40|M: preço × consumo × (peças do tamanho ÷ TOTAL do card) = 10 × 24/74 = 3,24 (e NÃO 24/72 = 3,33)
      const custo = (await c.query(`SELECT tabela, tipo, custo FROM public._custo_calcular($1::uuid, ARRAY[$2]::uuid[])`, [T, m])).rows as { tabela: string; tipo: string | null; custo: string }[];
      expect(num(custo.find((r) => r.tabela === "modelo_etiquetas")?.custo)).toBe(3.24);
      expect(num(custo.find((r) => r.tabela === "modelo_tecidos")?.custo)).toBe(10); // o tecido é custo POR PEÇA (consumo × preço): não depende do total

      // 72 — o MAPA de tamanhos (insumo vinculado/SKU por tamanho) = a soma das CÉLULAS
      const mapa = (await um<{ r: Record<string, number> }>(c, `SELECT public._grade_mapa_modelo($1::uuid) AS r`, [m])).r;
      expect(mapa).toEqual(G72);

      // 72 — a EXPLOSÃO (CAD): cad_grades = Σ tamanhos e o aviamento = consumo (2) × 72
      await semJwt(c, () => c.query(`UPDATE public.modelos SET status_desenvolvimento = 'aprovado', status_planejamento = 'aprovado' WHERE id = $1`, [m]));
      await comoUsuario(c, A);
      const cad = (await um<{ id: string }>(c, `SELECT public._enviar_modelo_para_cad_core($1::uuid, null, null) AS id`, [m])).id;
      const cg = (await c.query(`SELECT variante_numero AS v, grade_total_planejada AS tp, grade_total_real AS tr, grades_planejadas AS g FROM public.cad_grades WHERE cad_id = $1`, [cad])).rows;
      expect(cg).toEqual([{ v: 1, tp: 72, tr: 72, g: G72 }]);
      const av = (await c.query(`SELECT quantidade_enviar AS qe, quantidade_separar AS qs FROM public.cad_aviamentos WHERE cad_id = $1`, [cad])).rows;
      expect(av.map((r) => [num(r.qe), num(r.qs)])).toEqual([[144, 144]]); // 2 × 72, nunca 2 × 74
      // a linha do card segue 74/72 depois do Enviar (o CAD não mexe na sobra confirmada)
      expect((await c.query(`SELECT grade_total AS t, grades AS g, sobra_confirmada_por AS sp FROM public.modelo_grades WHERE modelo_id = $1`, [m])).rows[0]).toMatchObject({ t: 74, g: G72, sp: A });
    });
  });

  it("card 5 pç em 1-2-3-3 (menor que S: tamanhos todos 0, sobram 5, confirmado): o que lê o TOTAL enxerga as 5 peças (reserva 5, kanban 'grade preenchida'), o que lê TAMANHO não vê peça nenhuma", async () => {
    await withTx(async (c) => {
      const { m, vt } = await cenario(c, 5, G0);
      expect((await c.query(`SELECT grade_total AS t, grades AS g, sobra_confirmada_por AS sp FROM public.modelo_grades WHERE modelo_id = $1`, [m])).rows[0]).toMatchObject({ t: 5, g: G0, sp: A });
      // total: reserva = 5, kanban = preenchida e toda variante com grade
      expect(num((await c.query(`SELECT reservado FROM public._estoque_tecido_core($1::uuid) WHERE variante_tecido_id = $2`, [T, vt])).rows[0].reservado)).toBe(5);
      const kb = (await um<{ r: Record<string, Record<string, boolean>> }>(c, `SELECT public._avaliar_condicoes_kanban_core($1::uuid, ARRAY[$2]::uuid[]) AS r`, [T, m])).r[m];
      expect(kb).toMatchObject({ grade_preenchida: true });
      expect(kb.grade_todas_variantes).toBe(true);
      // tamanho: o mapa é todo 0 (o insumo vinculado ao 40|M tem 0 ÷ 5 = custo 0)
      expect(Object.values((await um<{ r: Record<string, number> }>(c, `SELECT public._grade_mapa_modelo($1::uuid) AS r`, [m])).r).reduce((s, v) => s + v, 0)).toBe(0);
      const custo = (await c.query(`SELECT tabela, custo FROM public._custo_calcular($1::uuid, ARRAY[$2]::uuid[])`, [T, m])).rows as { tabela: string; custo: string }[];
      expect(num(custo.find((r) => r.tabela === "modelo_etiquetas")?.custo)).toBe(0);
    });
  });
});
