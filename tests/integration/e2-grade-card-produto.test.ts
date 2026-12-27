/**
 * E2 (grade do Produto Acabado/Importado <-> card em mao dupla, Deploy E parte d) - Tarefa 3: CARD -> PRODUTO (`20261231999730_e2_grade_card_produto.sql`).
 * Salvar a grade de um card COMPRADO (Sheet = `salvar_modelo_bom`, Lista = `salvar_grade_revenda`, Exportar = `exportar_salvar_grades`, CAD = `salvar_cad_completo`) grava a mesma grade
 * no produto: so as cores cuja linha MUDOU neste Salvar, mais a quantidade total, na mesma transacao. Com pedido (OC) recusa `grade_pela_oc`; com recebimento `grade_real_existe`;
 * fora da proporcao `grade_fora_proporcao`; cor sem variante `grade_cor_sem_variante`. Tudo na transacao do teste (BEGIN...ROLLBACK, copia local), com JWT do usuario da Loja Teste.
 */
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { hasDb, withTx, um, ehBancoLocal, comoUsuario, USER_TESTE } from "./db";
import { T, aplicaE2, criaCq, desfazSucessorasE2, criaGrupo, criaOc, criaProduto, idaVoltaE2, jwt, marcaCard, md5Fn, outraLoja, seguraAdvisory, semGatilhoUmProduto, tenta, type CardProduto, type Fam } from "./e2-grade-helpers";

const RODA = hasDb && ehBancoLocal();
const J = JSON.stringify;
const soma = (g: Record<string, number>) => Object.values(g).reduce((a, x) => a + Number(x), 0);
const PROP = { P: 1, M: 1 };
/** grade de uma cor na proporcao P:M = 1:1 para o total dado (total par) */
const g = (total: number) => ({ P: total / 2, M: total / 2 });
const linha = (vn: number, total: number) => ({ variante_numero: vn, grades: total > 0 ? g(total) : {} });

const MD5: Record<string, { antes: string; depois: string }> = {
  "public._salvar_grade_revenda_core(uuid,jsonb,integer)": { antes: "5b28bacde0a2b66db319627430892206", depois: "fd9fc52896cc4fec8072371a8edd7193" },
  "public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)": { antes: "75c452b668becb51a3e873c831ac8478", depois: "7c3c0fbc506952e1f338806a6eef1c8f" },
  "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)": { antes: "bfdc37242949bbdfe027edadad6bede9", depois: "a2770de6fd9b977e923df8ee86d8c52d" },
  "public._aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)": { antes: "8cf90aad9010a88fc10cdd60d10c221c", depois: "3b665f6b4fe47366cf785a119106541d" },
  "public.salvar_grade_revenda(uuid,jsonb,integer)": { antes: "2172a08c7047499bee90e50db9a7bb9b", depois: "14c47d17a808c6799e966a2f8690430f" },
  "public.exportar_salvar_grades(jsonb)": { antes: "164a69f858507805bdb2123c9cbaaaee", depois: "0758c950ef7cbb11d56eb94342b5d21d" },
  // rodada de correcao 1 (I1 da revisao): os 2 wrappers que travavam `modelos` antes do nucleo agora travam pela ordem unica antes de tudo
  "public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)": { antes: "ecd24d9a56e543d4a9588cf68c3c248a", depois: "52dea1d74aefeb293904fb22782ed541" },
  "public.salvar_grade_revenda_inicial(uuid,jsonb,integer)": { antes: "6aa7dcfb2bf754e404f4b0233c55bbb7", depois: "b0e134aa6f0081abd0a0053267669d97" },
  // rodada de correcao 2 (ruling T3-r1b): a troca de origem do card com produto ligado (o Sheet manda `origem` em todo Salvar)
  "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)": { antes: "c62fcd83a40dbb270cb23e7d50ce875e", depois: "16e639b95b1c66c3d6120a4b951c0256" },
};
const NOVAS: Record<string, string> = {
  "public._grade_comprado_foto_card(uuid)": "f7af90656d38a82c34c4bbd13edebf6f",
  "public._grade_comprado_estado_card(uuid)": "04929fd020a551c9c232596734d2f885",
  "public._grade_comprado_travar_card(uuid)": "e091c270bb729a698c24cde9974e579f",
  "public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)": "7fa5019d199f99eebf0016539469293e",
  // rodada de correcao 3 (ruling T3-r1c): o gatilho BEFORE UPDATE OF origem em modelos; (ruling T3-s1): a conferencia de variante_numero
  "public._grade_comprado_origem_trava()": "7748bb5daf59ccb436343ea647b7004a",
  "public._grade_comprado_exige_linhas(jsonb)": "7e6b8030af6b99ffd0115986fa75cf71",
};
const GATILHO = "trg_aac_e2_origem_oc";
/** o gatilho da troca de origem existe em modelos? */
const temGatilho = async (c: Client): Promise<boolean> =>
  (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = $1 AND NOT tgisinternal", [GATILHO])).n === 1;
/** Um comando como o papel `authenticated` (com os claims de JWT ja postos), num SAVEPOINT que e desfeito: a troca de papel e a gravacao nao passam dai. Devolve o erro (se houve) e as linhas do RETURNING. */
async function comoAuth(c: Client, sql: string, params: unknown[]): Promise<{ erro: { code?: string; message: string } | null; rows: Record<string, unknown>[] }> {
  await c.query("SAVEPOINT sp_auth");
  await c.query("SET LOCAL ROLE authenticated");
  let erro: { code?: string; message: string } | null = null;
  let rows: Record<string, unknown>[] = [];
  try {
    rows = (await c.query(sql, params)).rows;
  } catch (e: any) {
    erro = { code: e?.code, message: String(e?.message ?? "") };
  }
  await c.query("ROLLBACK TO SAVEPOINT sp_auth");
  return { erro, rows };
}

const tab = (f: Fam) => (f === "pa" ? "produtos_acabados" : "produtos_importados");
const tabVar = (f: Fam) => (f === "pa" ? "produto_acabado_variantes" : "produto_importado_variantes");
const colVar = (f: Fam) => (f === "pa" ? "produto_acabado_id" : "produto_importado_id");
const ida = async (c: Client) => {
  await aplicaE2(c, "999720", "ida");
  await aplicaE2(c, "999730", "ida");
};

/** Produto + card com as linhas do card ja iguais as do produto (proporcao P:M = 1:1), criados num SAVEPOINT liberado (o rev so sobe para linha de transacao anterior). */
async function monta(c: Client, fam: Fam, o: { qtds?: number[]; linhasDoCard?: number[] } = {}): Promise<CardProduto> {
  await ida(c);
  await comoUsuario(c);
  const grupo = await criaGrupo(c);
  const qtds = o.qtds ?? [60, 40];
  await c.query("SAVEPOINT sp_monta");
  const p = await criaProduto(c, { fam, grupo, qtds, proporcao: PROP });
  const so = o.linhasDoCard ?? qtds.map((_, i) => i);
  await c.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [p.card, J(so.map((i) => ({ variante_numero: i, grades: g(qtds[i]) })))]);
  await c.query("RELEASE SAVEPOINT sp_monta");
  return p;
}
/** Salva a grade do card pela porta de cada familia (PA = Lista; PI = Sheet/BOM). `linhas` = grade inteira do card (como as telas mandam). */
const salvaCard = (c: Client, p: CardProduto, linhas: unknown[]): Promise<unknown> =>
  p.fam === "pa"
    ? c.query("SELECT public.salvar_grade_revenda($1::uuid, $2::jsonb, NULL)", [p.card, J(linhas)])
    : c.query("SELECT public.salvar_modelo_bom($1::uuid, '[]'::jsonb, '[]'::jsonb, $2::jsonb, NULL)", [p.card, J(linhas)]);
const lePrd = async (c: Client, p: CardProduto) => ({
  r: await um<{ qtd_total: number; rev: number }>(c, `SELECT qtd_total, rev FROM public.${tab(p.fam)} WHERE id = $1`, [p.produto]),
  v: (await c.query(`SELECT ordem, cor_id, peso, qtd, distribuicao FROM public.${tabVar(p.fam)} WHERE ${colVar(p.fam)} = $1 ORDER BY ordem`, [p.produto])).rows as { ordem: number; cor_id: string | null; peso: number | null; qtd: number; distribuicao: unknown }[],
});
const linhasCard = async (c: Client, card: string) =>
  (await c.query("SELECT variante_numero AS vn, grades FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero", [card])).rows as { vn: number; grades: Record<string, number> }[];
const aud = async (c: Client, produto: string) =>
  (await c.query("SELECT user_id, entidade, tabela, descricao, dados FROM public.audit_log WHERE registro_id = $1 AND entidade LIKE 'Produto %' AND descricao = 'Grade espelhada do card' ORDER BY created_at, id", [produto])).rows;
/** Porta do Sheet do Planejamento: os blocos que a tela manda para card comprado (`_bom.grades` e `_grade_revenda` da MESMA grade; `_cad` nunca). */
const salvaPlan = (c: Client, card: string, o: { bom?: unknown[]; grade?: unknown[]; header?: unknown; cad?: unknown[] }): Promise<unknown> =>
  c.query("SELECT public.salvar_card_planejamento($1::uuid, $2::jsonb, NULL, $3::jsonb, NULL, $5::jsonb, NULL, $4::jsonb, NULL, NULL, NULL)", [card, o.header ? J(o.header) : null, o.bom ? J({ tecidos: [], aviamentos: [], grades: o.bom }) : null, o.grade ? J(o.grade) : null, o.cad ? J({ tecidos: [], grades: o.cad, aviamentos: [], etiquetas: [] }) : null]);
const origemDe = async (c: Client, card: string): Promise<string> => (await um<{ origem: string }>(c, "SELECT origem FROM public.modelos WHERE id = $1", [card])).origem;
const cadSalva = (c: Client, card: string | null, linhas: unknown[]): Promise<unknown> =>
  c.query("SELECT public.salvar_cad_completo($1::uuid, '[]'::jsonb, $2::jsonb, '[]'::jsonb, '[]'::jsonb, $3::jsonb, NULL, NULL)", [card, J(linhas), J(PROP)]);
/** diferenca por linha (LCS): o que saiu do texto de ANTES e o que entrou no DEPOIS */
function difLinhas(a: string, b: string): { removidas: string[]; adicionadas: string[] } {
  const x = a.split("\n");
  const y = b.split("\n");
  const n = x.length;
  const m = y.length;
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const removidas: string[] = [];
  const adicionadas: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) removidas.push(x[i++]); else adicionadas.push(y[j++]);
  }
  while (i < n) removidas.push(x[i++]);
  while (j < m) adicionadas.push(y[j++]);
  return { removidas, adicionadas };
}
const marca = async (c: Client, card: string, o: { custoFechado?: boolean; lacrado?: boolean }) => {
  await jwt(c, null);
  await marcaCard(c, card, o);
  await comoUsuario(c);
};

describe.skipIf(!RODA)("e2-grade-card-produto (999730) - card -> produto", () => {
  for (const fam of ["pa", "pi"] as const) {
    describe(fam.toUpperCase(), () => {
      it("linha na proporcao com outro total: qtd da cor e qtd_total mudam; peso, cor e distribuicao iguais; rev do produto sobe exatamente 1; Auditoria com autor, motivo e chaves da casa", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          await c.query(`UPDATE public.${tabVar(fam)} SET peso = 7 WHERE ${colVar(fam)} = $1 AND ordem = 0`, [p.produto]);
          const a = await lePrd(c, p);
          await salvaCard(c, p, [linha(0, 80), linha(1, 40)]);
          const d = await lePrd(c, p);
          expect(d.v[0].qtd).toBe(80);
          expect(d.v[1].qtd).toBe(40);
          expect(d.r.qtd_total).toBe(120);
          expect(Number(d.v[0].peso)).toBe(7);
          expect(d.v.map((x) => [x.cor_id, x.distribuicao])).toEqual(a.v.map((x) => [x.cor_id, x.distribuicao]));
          expect(d.r.rev - a.r.rev, "rev do produto sobe exatamente 1 (um UPDATE do produto)").toBe(1);
          const ev = await aud(c, p.produto);
          expect(ev).toHaveLength(1);
          expect(ev[0].user_id).toBe(USER_TESTE);
          expect(ev[0].descricao).toBe("Grade espelhada do card");
          expect(ev[0].tabela).toBe(tab(fam));
          expect(Object.keys(ev[0].dados)).toEqual(expect.arrayContaining(["Grade v0 P", "Grade v0 M", "qtd_total", "Cores"]));
          expect(ev[0].dados["qtd_total"]).toEqual({ de: 100, para: 120 });
          // quem nao ve custo continua vendo as quantidades (chave da casa + qtd_total na lista permitida)
          const m = (await um<{ r: Record<string, unknown> }>(c, "SELECT public._auditoria_dados_mascarados($1, $2::jsonb, 0) AS r", [tab(fam), J(ev[0].dados)])).r;
          expect(Object.keys(m)).toEqual(expect.arrayContaining(["Grade v0 P", "qtd_total"]));
          // nada mudou: nada grava (rev do produto igual)
          const r0 = (await lePrd(c, p)).r.rev;
          await salvaCard(c, p, [linha(0, 80), linha(1, 40)]);
          expect((await lePrd(c, p)).r.rev).toBe(r0);
        });
      });

      it("tirar 10 de uma cor e por 10 em outra (total igual): as 2 variantes mudam e o rev do produto sobe 1", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const a = await lePrd(c, p);
          await salvaCard(c, p, [linha(0, 50), linha(1, 50)]);
          const d = await lePrd(c, p);
          expect([d.v[0].qtd, d.v[1].qtd, d.r.qtd_total]).toEqual([50, 50, 100]);
          expect(d.r.rev - a.r.rev).toBe(1);
        });
      });

      it("cor do produto sem linha no card (divergencia antiga): mudar OUTRA cor no card nao zera a dela; linha antiga fora da proporcao, nao tocada, passa", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam, { qtds: [60, 40, 20], linhasDoCard: [0, 1] });
          await c.query("UPDATE public.modelo_grades SET grades = '{\"P\": 5, \"M\": 35}'::jsonb WHERE modelo_id = $1 AND variante_numero = 1", [p.card]); // legado fora da proporcao
          await salvaCard(c, p, [linha(0, 80), { variante_numero: 1, grades: { P: 5, M: 35 } }]);
          const d = await lePrd(c, p);
          expect(d.v.map((x) => x.qtd)).toEqual([80, 40, 20]);
          expect(d.r.qtd_total).toBe(140);
        });
      });

      it("cor zerada ou ausente = qtd 0; linha em cor sem variante = grade_cor_sem_variante: v9; fora da proporcao recusa e nada grava", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          await salvaCard(c, p, [linha(0, 60), linha(1, 0)]);
          let d = await lePrd(c, p);
          expect(d.v.map((x) => x.qtd)).toEqual([60, 0]);
          expect(d.r.qtd_total).toBe(60);
          await salvaCard(c, p, [linha(0, 60), linha(1, 40)]);
          await salvaCard(c, p, [linha(0, 60)]); // cor 1 ausente
          expect((await lePrd(c, p)).v.map((x) => x.qtd)).toEqual([60, 0]);
          const antes = await linhasCard(c, p.card as string);
          const e1 = await tenta(c, () => salvaCard(c, p, [linha(0, 60), linha(9, 20)]));
          expect(e1?.message).toContain("grade_cor_sem_variante: v9");
          const e2 = await tenta(c, () => salvaCard(c, p, [{ variante_numero: 0, grades: { P: 10, M: 50 } }]));
          expect(e2?.message).toContain("grade_fora_proporcao: v0 esperado");
          expect(await linhasCard(c, p.card as string), "card intacto").toEqual(antes);
          d = await lePrd(c, p);
          expect(d.v.map((x) => x.qtd)).toEqual([60, 0]);
        });
      });

      it("Review Focus 2: com OC, o Sheet com a MESMA grade passa; grade diferente recusa grade_pela_oc: <numero>; recebido = grade_real_existe; custo fechado e lacrado recusam sem deixar nada pela metade", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          await jwt(c, null);
          const oc = await criaOc(c, p, "encomendado", "OC-E2G-3");
          await comoUsuario(c);
          await salvaCard(c, p, [linha(0, 60), linha(1, 40)]);
          const e = await tenta(c, () => salvaCard(c, p, [linha(0, 80), linha(1, 40)]));
          expect(e?.message).toContain("grade_pela_oc: OC-E2G-3");
          await jwt(c, null);
          await c.query(`UPDATE public.${fam === "pa" ? "ocs_p_acabado_itens" : "ocs_importado_itens"} SET status = 'recebido' WHERE id = $1`, [oc.item]);
          await comoUsuario(c);
          await salvaCard(c, p, [linha(0, 60), linha(1, 40)]);
          const r = await tenta(c, () => salvaCard(c, p, [linha(0, 80), linha(1, 40)]));
          expect(r?.message).toContain("grade_real_existe");
          expect((await lePrd(c, p)).v.map((x) => x.qtd)).toEqual([60, 40]);
          expect(await aud(c, p.produto)).toHaveLength(0);
        });
        for (const m of [{ custoFechado: true }, { lacrado: true }]) {
          await withTx(async (c) => {
            const p = await monta(c, fam);
            await marca(c, p.card as string, m);
            const e = await tenta(c, () => salvaCard(c, p, [linha(0, 80), linha(1, 40)]));
            expect(e?.message ?? "").toMatch(/custo_fechado|lacrad/i);
            expect((await lePrd(c, p)).v.map((x) => x.qtd)).toEqual([60, 40]);
            expect((await linhasCard(c, p.card as string)).map((x) => soma(x.grades))).toEqual([60, 40]);
          });
        }
      });

      it("CAD: salvar_cad_completo em card comprado nao poda nem apaga (Review Focus 3); card = produto no fim; Explosao nao enviada acompanha, enviada fica como esta (P2) e o recebido preserva a real", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const cad = await criaCq(c, p.card as string, "pendente");
          await comoUsuario(c);
          const cadSave = (linhas: unknown[]) => c.query("SELECT public.salvar_cad_completo($1::uuid, '[]'::jsonb, $2::jsonb, '[]'::jsonb, '[]'::jsonb, $3::jsonb, NULL, NULL)", [p.card, J(linhas), J(PROP)]);
          const cg = async () => (await c.query("SELECT variante_numero AS vn, grades_planejadas AS gp, grades_reais AS gr, grade_total_planejada AS tp, grade_total_real AS tr FROM public.cad_grades WHERE cad_id = $1 ORDER BY variante_numero", [cad])).rows;
          await cadSave([linha(0, 80), linha(1, 40)]); // sem erro de chave duplicada
          expect((await cg()).map((x) => [x.vn, x.tp, x.tr])).toEqual([[0, 80, 80], [1, 40, 40]]);
          expect((await linhasCard(c, p.card as string)).map((x) => soma(x.grades))).toEqual([80, 40]);
          expect((await lePrd(c, p)).v.map((x) => x.qtd)).toEqual([80, 40]);
          // Enviada ao PCP e sem recebimento: as linhas da Explosao ficam como estao (planejada E real); o card e o produto mudam
          await c.query("UPDATE public.cad SET enviado_corte = true WHERE id = $1", [cad]);
          const fotoCad = await cg();
          await cadSave([linha(0, 60), linha(1, 40)]);
          expect(await cg(), "P2: planejada e real intactas").toEqual(fotoCad);
          expect((await linhasCard(c, p.card as string)).map((x) => soma(x.grades))).toEqual([60, 40]);
          expect((await lePrd(c, p)).v.map((x) => x.qtd)).toEqual([60, 40]);
          // recebido (estado real): a grade real da Explosao e preservada
          await jwt(c, null);
          await c.query("UPDATE public.cad_grades SET grades_reais = '{\"P\": 1, \"M\": 2}'::jsonb, grade_total_real = 3 WHERE cad_id = $1 AND variante_numero = 0", [cad]);
          await criaOc(c, p, "recebido", "OC-E2G-REC");
          await comoUsuario(c);
          await cadSave([linha(0, 60), linha(1, 40)]);
          const real = (await cg()).find((x) => x.vn === 0)!;
          expect([real.gr, real.tr]).toEqual([{ P: 1, M: 2 }, 3]);
        });
      });

      it("I2a: salvar_card_planejamento (porta do Sheet) com _bom.grades e _grade_revenda da MESMA grade: livre acompanha uma vez so, sem passar por zero; oc igual passa sem tocar no produto, oc diferente recusa e nada grava", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const a = await lePrd(c, p);
          await salvaPlan(c, p.card as string, { bom: [linha(0, 80), linha(1, 40)], grade: fam === "pa" ? [linha(0, 80), linha(1, 40)] : undefined }); // o Importado so manda _bom.grades (_grade_revenda e do Produto Acabado)
          const d = await lePrd(c, p);
          expect(d.v.map((x) => x.qtd)).toEqual([80, 40]);
          expect(d.r.qtd_total).toBe(120);
          expect(d.r.rev - a.r.rev, "um UPDATE so do produto").toBe(1);
          const ev = await aud(c, p.produto);
          expect(ev, "um evento so: o 2o bloco, com a mesma grade, nao regrava").toHaveLength(1);
          expect(ev[0].dados["qtd_total"], "nunca passou por zero").toEqual({ de: 100, para: 120 });
          expect(Object.entries(ev[0].dados).filter(([k, v]) => k.startsWith("Grade v") && (v as { para?: number }).para === 0)).toEqual([]);
        });
        await withTx(async (c) => {
          const p = await monta(c, fam);
          await jwt(c, null);
          await criaOc(c, p, "encomendado", "OC-E2G-PLAN");
          await comoUsuario(c);
          const r0 = (await lePrd(c, p)).r.rev;
          await salvaPlan(c, p.card as string, { bom: [linha(0, 60), linha(1, 40)], grade: fam === "pa" ? [linha(0, 60), linha(1, 40)] : undefined });
          expect((await lePrd(c, p)).r.rev, "com OC e a mesma grade o produto nao e tocado").toBe(r0);
          expect(await aud(c, p.produto)).toHaveLength(0);
          const antes = await linhasCard(c, p.card as string);
          const e = await tenta(c, () => salvaPlan(c, p.card as string, { bom: [linha(0, 80), linha(1, 40)], grade: fam === "pa" ? [linha(0, 80), linha(1, 40)] : undefined }));
          expect(e?.message).toContain("grade_pela_oc: OC-E2G-PLAN");
          expect(await linhasCard(c, p.card as string), "card intacto").toEqual(antes);
          expect((await lePrd(c, p)).v.map((x) => x.qtd)).toEqual([60, 40]);
        });
      });

      it.skipIf(fam === "pi")("I2b: salvar_grade_revenda_inicial (primeira grade do card novo, so Produto Acabado) espelha no produto, com Auditoria", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam, { linhasDoCard: [] });
          expect(await linhasCard(c, p.card as string)).toEqual([]);
          await c.query("SELECT public.salvar_grade_revenda_inicial($1::uuid, $2::jsonb, NULL)", [p.card, J([linha(0, 80), linha(1, 40)])]);
          const d = await lePrd(c, p);
          expect(d.v.map((x) => x.qtd)).toEqual([80, 40]);
          expect(d.r.qtd_total).toBe(120);
          expect(await aud(c, p.produto)).toHaveLength(1);
        });
      });

      it("I2d: o Salvar do CAD de card comprado deixa direcionamento, direcionamento_lojas e cq_variantes intactos (antes = depois)", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const cad = await criaCq(c, p.card as string, "pendente");
          const cq = (await um<{ id: string }>(c, "SELECT id FROM public.controle_qualidade WHERE cad_id = $1", [cad])).id;
          await jwt(c, null);
          await c.query("INSERT INTO public.direcionamento (cad_id, tenant_id, variante_numero) VALUES ($1, $2, 0)", [cad, T]);
          await c.query("INSERT INTO public.cq_variantes (controle_qualidade_id, variante_numero, etapa, grades) VALUES ($1, 0, 'pre', '{\"P\": 1}'::jsonb)", [cq]);
          const loja = (await c.query("SELECT id FROM public.lojas_direcionamento WHERE tenant_id = $1 LIMIT 1", [T])).rows[0]?.id as string | undefined;
          if (loja) await c.query("INSERT INTO public.direcionamento_lojas (tenant_id, cad_id, loja_id, variante_numero) VALUES ($1, $2, $3, 0)", [T, cad, loja]);
          await comoUsuario(c);
          const foto = async () =>
            J([
              (await c.query("SELECT to_jsonb(t) AS r FROM public.direcionamento t WHERE cad_id = $1 ORDER BY id", [cad])).rows,
              (await c.query("SELECT to_jsonb(t) AS r FROM public.direcionamento_lojas t WHERE cad_id = $1 ORDER BY id", [cad])).rows,
              (await c.query("SELECT to_jsonb(t) AS r FROM public.cq_variantes t WHERE controle_qualidade_id = $1 ORDER BY id", [cq])).rows,
            ]);
          const antes = await foto();
          expect(JSON.parse(antes)[0], "a semente existe").toHaveLength(1);
          await cadSalva(c, p.card, [linha(0, 80), linha(1, 40)]);
          expect(await foto()).toBe(antes);
        });
      });

      // ---- rodada de correcao 2 (ruling T3-r1b): a troca de origem do card com produto ligado, pelo Salvar do Sheet ----
      it("T3-r1b (a): a troca so da origem (comprado -> Interno, produto ligado, sem OC, mesma grade) passa como a tela faz: so o cabecalho, ou o cabecalho com a MESMA grade no BOM; a origem muda e o produto fica como esta", async () => {
        for (const comBom of [false, true]) {
          await withTx(async (c) => {
            const p = await monta(c, fam);
            const antes = await lePrd(c, p);
            const grade0 = await linhasCard(c, p.card as string);
            expect(["revenda", "importado"], "o card nasce comprado").toContain(await origemDe(c, p.card as string));
            await salvaPlan(c, p.card as string, { header: { origem: "interno" }, bom: comBom ? [linha(0, 60), linha(1, 40)] : undefined });
            expect(await origemDe(c, p.card as string), `origem muda (BOM ${comBom ? "com a mesma grade" : "ausente"})`).toBe("interno");
            expect(await linhasCard(c, p.card as string), "a grade do card nao muda").toEqual(grade0);
            const d = await lePrd(c, p);
            expect(d.v.map((x) => x.qtd)).toEqual(antes.v.map((x) => x.qtd));
            expect(d.r.qtd_total).toBe(antes.r.qtd_total);
            expect(await aud(c, p.produto), "sem evento de produto").toHaveLength(0);
          });
        }
      });

      it("T3-r1b (b): com pedido (OC) ou recebimento, trocar a origem do card pelo Sheet recusa origem_com_oc e nada grava (card, origem e produto intactos)", async () => {
        for (const st of ["encomendado", "recebido"] as const) {
          await withTx(async (c) => {
            const p = await monta(c, fam);
            await jwt(c, null);
            await criaOc(c, p, st, `OC-E2G-OR-${st}`);
            await comoUsuario(c);
            const origem0 = await origemDe(c, p.card as string);
            const grade0 = await linhasCard(c, p.card as string);
            const prd0 = await lePrd(c, p);
            for (const para of ["interno", fam === "pa" ? "importado" : "revenda"]) {
              const e = await tenta(c, () => salvaPlan(c, p.card as string, { header: { origem: para, nome: "NAO GRAVA" } }));
              expect(e?.message, `${st} -> ${para}`).toContain("origem_com_oc");
            }
            expect(await origemDe(c, p.card as string)).toBe(origem0);
            expect((await um<{ nome: string }>(c, "SELECT nome FROM public.modelos WHERE id = $1", [p.card])).nome, "o cabecalho tambem nao gravou").not.toBe("NAO GRAVA");
            expect(await linhasCard(c, p.card as string)).toEqual(grade0);
            expect(await lePrd(c, p)).toEqual(prd0);
          });
        }
      });

      it("T3-r1b (c): chamada direta que troca a origem para Interno E manda uma grade diferente (BOM, BOM vazio, grade da revenda ou CAD) recusa origem_e_grade_juntas; card e produto intactos", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const origem0 = await origemDe(c, p.card as string);
          const grade0 = await linhasCard(c, p.card as string);
          const prd0 = await lePrd(c, p);
          const casos: { nome: string; o: { bom?: unknown[]; grade?: unknown[]; cad?: unknown[] } }[] = [
            { nome: "BOM com outra quantidade", o: { bom: [linha(0, 80), linha(1, 40)] } },
            { nome: "BOM sem uma das cores", o: { bom: [linha(0, 60)] } },
            { nome: "BOM com cor nova", o: { bom: [linha(0, 60), linha(1, 40), linha(2, 20)] } },
            { nome: "BOM vazio (apagaria a grade)", o: { bom: [] } },
            { nome: "CAD com outra quantidade", o: { cad: [linha(0, 80), linha(1, 40)] } },
            ...(fam === "pa" ? [{ nome: "grade da revenda diferente", o: { grade: [linha(0, 80), linha(1, 40)] } }] : []),
          ];
          for (const k of casos) {
            const e = await tenta(c, () => salvaPlan(c, p.card as string, { header: { origem: "interno", nome: "NAO GRAVA" }, ...k.o }));
            expect(e?.message, k.nome).toContain("origem_e_grade_juntas");
            expect(await origemDe(c, p.card as string), `${k.nome}: origem`).toBe(origem0);
            expect(await linhasCard(c, p.card as string), `${k.nome}: grade do card`).toEqual(grade0);
            expect(await lePrd(c, p), `${k.nome}: produto`).toEqual(prd0);
          }
          expect((await um<{ nome: string }>(c, "SELECT nome FROM public.modelos WHERE id = $1", [p.card])).nome, "o cabecalho tambem nao gravou").not.toBe("NAO GRAVA");
          expect(await aud(c, p.produto)).toHaveLength(0);
        });
      });

      it("T3-r1b (d): a origem igual a de agora no cabecalho (a tela manda em todo Salvar) mantem o comportamento de hoje: livre = o produto acompanha e fora da proporcao recusa; com OC a mesma grade passa e outra recusa grade_pela_oc", async () => {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const cur = await origemDe(c, p.card as string);
          await salvaPlan(c, p.card as string, { header: { origem: cur }, bom: [linha(0, 80), linha(1, 40)], grade: fam === "pa" ? [linha(0, 80), linha(1, 40)] : undefined });
          expect(await origemDe(c, p.card as string)).toBe(cur);
          const d = await lePrd(c, p);
          expect(d.v.map((x) => x.qtd)).toEqual([80, 40]);
          expect(d.r.qtd_total).toBe(120);
          expect(await aud(c, p.produto)).toHaveLength(1);
          const fora = [{ variante_numero: 0, grades: { P: 50, M: 31 } }, linha(1, 40)];
          const e = await tenta(c, () => salvaPlan(c, p.card as string, { header: { origem: cur }, bom: fora, grade: fam === "pa" ? fora : undefined }));
          expect(e?.message).toContain("grade_fora_proporcao");
          expect((await lePrd(c, p)).v.map((x) => x.qtd), "fora da proporcao: produto intacto").toEqual([80, 40]);
        });
        await withTx(async (c) => {
          const p = await monta(c, fam);
          const cur = await origemDe(c, p.card as string);
          await jwt(c, null);
          await criaOc(c, p, "encomendado", "OC-E2G-OR-IGUAL");
          await comoUsuario(c);
          const r0 = (await lePrd(c, p)).r.rev;
          await salvaPlan(c, p.card as string, { header: { origem: cur }, bom: [linha(0, 60), linha(1, 40)], grade: fam === "pa" ? [linha(0, 60), linha(1, 40)] : undefined });
          expect((await lePrd(c, p)).r.rev, "com OC e a mesma grade o produto nao e tocado").toBe(r0);
          const grade0 = await linhasCard(c, p.card as string);
          const e = await tenta(c, () => salvaPlan(c, p.card as string, { header: { origem: cur }, bom: [linha(0, 80), linha(1, 40)], grade: fam === "pa" ? [linha(0, 80), linha(1, 40)] : undefined }));
          expect(e?.message).toContain("grade_pela_oc: OC-E2G-OR-IGUAL");
          expect(await linhasCard(c, p.card as string)).toEqual(grade0);
        });
      });
    });
  }

  for (const fam of ["pa", "pi"] as const) {
    it(`T3-r1c (${fam.toUpperCase()}): o gatilho recusa origem_com_oc em TODO escritor de modelos.origem (Editar em massa e UPDATE direto como authenticated) com pedido ou recebimento; sem pedido passa; UPDATE que nao troca a origem nao e atrapalhado`, async () => {
      for (const estado of ["encomendado", "recebido"] as const) {
        await withTx(async (c) => {
          const p = await monta(c, fam);
          expect(await temGatilho(c), "gatilho no ar depois da ida").toBe(true);
          const cur = await origemDe(c, p.card as string);
          const outra = cur === "revenda" ? "importado" : "revenda";
          await jwt(c, null);
          await criaOc(c, p, estado, `OC-E2G-GAT-${estado}`);
          await comoUsuario(c);
          const sub0 = (await um<{ s: string | null }>(c, "SELECT subcolecao AS s FROM public.modelos WHERE id = $1", [p.card])).s;
          for (const para of ["interno", outra]) {
            // (1) a RPC publica Editar em massa: a recusa vem do gatilho e NADA do patch e gravado (nem a subcolecao do mesmo UPDATE)
            const e = await tenta(c, () => c.query("SELECT public.editar_cards_em_massa($1::jsonb)", [J([{ ids: [p.card], patch: { origem: para, subcolecao: "NAO GRAVA" } }])]));
            expect(e?.message, `${estado}: Editar em massa ${cur} -> ${para}`).toContain("origem_com_oc");
            expect(await origemDe(c, p.card as string), `${estado}: origem apos Editar em massa -> ${para}`).toBe(cur);
            expect((await um<{ s: string | null }>(c, "SELECT subcolecao AS s FROM public.modelos WHERE id = $1", [p.card])).s, `${estado}: o patch nao gravou nada`).toBe(sub0);
            // (2) UPDATE direto como `authenticated` (com os claims do usuario): recusado (pelo gatilho; se a RLS barrasse antes, nenhuma linha muda); a origem guardada nao muda
            const d = await comoAuth(c, "UPDATE public.modelos SET origem = $2 WHERE id = $1 RETURNING origem", [p.card, para]);
            expect(d.erro?.message ?? "", `${estado}: UPDATE direto authenticated -> ${para}`).toContain("origem_com_oc");
            expect(await origemDe(c, p.card as string), `${estado}: origem apos UPDATE direto -> ${para}`).toBe(cur);
            // o mesmo UPDATE direto como dono dos dados (a conexao do teste e `postgres`): o gatilho nao tem desvio
            const e3 = await tenta(c, () => c.query("UPDATE public.modelos SET origem = $2 WHERE id = $1", [p.card, para]));
            expect(e3?.message, `${estado}: UPDATE direto como dono -> ${para}`).toContain("origem_com_oc");
          }
          // o que NAO troca a origem passa: outra coluna, e a propria origem (SET origem = origem: o gatilho ve "nao mudou")
          expect(await tenta(c, () => c.query("UPDATE public.modelos SET nome = 'E2G renomeado' WHERE id = $1", [p.card]))).toBeNull();
          expect(await tenta(c, () => c.query("UPDATE public.modelos SET origem = origem WHERE id = $1", [p.card]))).toBeNull();
          expect(await tenta(c, () => c.query("UPDATE public.modelos SET origem = $2 WHERE id = $1", [p.card, cur]))).toBeNull();
          expect(await tenta(c, () => c.query("SELECT public.editar_cards_em_massa($1::jsonb)", [J([{ ids: [p.card], patch: { origem: cur, subcolecao: "GRAVA" } }])]))).toBeNull();
          expect((await um<{ s: string }>(c, "SELECT subcolecao AS s FROM public.modelos WHERE id = $1", [p.card])).s, "Editar em massa sem trocar a origem grava o resto").toBe("GRAVA");
        });
      }
      // sem pedido nem recebimento (produto livre): a troca passa pelos dois escritores
      await withTx(async (c) => {
        const p = await monta(c, fam);
        await comoUsuario(c);
        const n = (await um<{ n: number }>(c, "SELECT public.editar_cards_em_massa($1::jsonb) AS n", [J([{ ids: [p.card], patch: { origem: "interno" } }])])).n;
        expect(n, "Editar em massa com produto livre").toBe(1);
        expect(await origemDe(c, p.card as string)).toBe("interno");
        const d = await comoAuth(c, "UPDATE public.modelos SET origem = $2 WHERE id = $1 RETURNING origem", [p.card, "revenda"]);
        // o UPDATE valeu de verdade (o savepoint do `comoAuth` desfaz a gravacao, entao a prova e o RETURNING): sem erro nenhum (nem 42501 de RLS/pagina) e 1 linha com a origem trocada
        expect(d.erro, "UPDATE direto authenticated com produto livre: sem erro algum").toBeNull();
        expect(d.rows, "UPDATE direto authenticated com produto livre: a origem foi trocada (interno -> revenda)").toEqual([{ origem: "revenda" }]);
        expect(await tenta(c, () => c.query("UPDATE public.modelos SET origem = 'importado' WHERE id = $1", [p.card])), "como dono").toBeNull();
      });
      // card sem produto ligado: o gatilho nao tem o que olhar
      await withTx(async (c) => {
        await ida(c);
        const card = (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'E2G sem produto', 'revenda') RETURNING id", [T])).id;
        expect(await tenta(c, () => c.query("UPDATE public.modelos SET origem = 'interno' WHERE id = $1", [card]))).toBeNull();
      });
    });
  }

  for (const fam of ["pa", "pi"] as const) {
    it(`T3-s1 (${fam.toUpperCase()}): variante_numero fora de ^[0-9]{1,9}$ (' 0', '+0', nulo, decimal...) recusa grade_linhas_invalidas em TODA porta do card comprado, sem gravar nada; "0" e 0 continuam passando`, async () => {
      await withTx(async (c) => {
        // o card so tem a cor 1 (a cor 0 so existe no produto): a linha " 0" nao e vista por um filtro de inteiro puro, mas o ::integer do gravador a leria como a cor 0
        const p = await monta(c, fam, { linhasDoCard: [1] });
        const card = p.card as string;
        const cur = await origemDe(c, card);
        const grade0 = await linhasCard(c, card);
        const prd0 = await lePrd(c, p);
        const ruins: unknown[] = [" 0", "+0", "0 ", null, "", "1.0", "9999999999", 0.5];
        const portas: { nome: string; vai: (linhas: unknown[]) => Promise<unknown> }[] = [
          { nome: "Sheet BOM (salvar_modelo_bom)", vai: (l) => c.query("SELECT public.salvar_modelo_bom($1::uuid, '[]'::jsonb, '[]'::jsonb, $2::jsonb, NULL)", [card, J(l)]) },
          { nome: "CAD (salvar_cad_completo)", vai: (l) => cadSalva(c, card, l) },
          { nome: "Sheet do Planejamento, mesma origem", vai: (l) => salvaPlan(c, card, { header: { origem: cur }, bom: l }) },
          { nome: "Sheet do Planejamento trocando a origem para interno", vai: (l) => salvaPlan(c, card, { header: { origem: "interno" }, bom: l }) },
          ...(fam === "pa"
            ? [
                { nome: "Lista (salvar_grade_revenda)", vai: (l: unknown[]) => c.query("SELECT public.salvar_grade_revenda($1::uuid, $2::jsonb, NULL)", [card, J(l)]) },
                { nome: "Sheet: grade da revenda + troca para interno", vai: (l: unknown[]) => salvaPlan(c, card, { header: { origem: "interno" }, grade: l }) },
              ]
            : []),
        ];
        for (const porta of portas) {
          for (const ruim of ruins) {
            const e = await tenta(c, () => porta.vai([linha(1, 40), { variante_numero: ruim, grades: g(60) }]));
            expect(e?.message, `${porta.nome}: variante_numero ${J(ruim)}`).toContain("grade_linhas_invalidas");
            expect(await origemDe(c, card), `${porta.nome} ${J(ruim)}: origem`).toBe(cur);
            expect(await linhasCard(c, card), `${porta.nome} ${J(ruim)}: grade do card`).toEqual(grade0);
            expect(await lePrd(c, p), `${porta.nome} ${J(ruim)}: produto`).toEqual(prd0);
          }
        }
        expect(await aud(c, p.produto), "nada recusado deixou evento").toHaveLength(0);
        // linha valida passa (inteiro puro como texto ou numero) e o produto acompanha
        await salvaPlan(c, card, { header: { origem: cur }, bom: [{ variante_numero: "0", grades: g(80) }, linha(1, 40)] });
        expect((await lePrd(c, p)).v.map((x) => x.qtd)).toEqual([80, 40]);
        expect(await aud(c, p.produto)).toHaveLength(1);
      });
    });
  }

  it("T3-s1: card INTERNO segue como antes: linha com variante_numero ' 2' e aceita pelo gravador igual com e sem a 730 (mesmo resultado)", async () => {
    const roda = async (antes: boolean) => {
      let out: unknown = null;
      await withTx(async (c) => {
        await ida(c);
        const card = (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'E2G interno vn', 'interno') RETURNING id", [T])).id;
        if (antes) await aplicaE2(c, "999730", "down");
        await comoUsuario(c);
        const r = await tenta(c, () => c.query("SELECT public.salvar_modelo_bom($1::uuid, '[]'::jsonb, '[]'::jsonb, $2::jsonb, NULL)", [card, J([{ variante_numero: " 2", grade_total: 5, grades: {} }])]));
        out = { erro: r?.message ?? null, linhas: (await c.query("SELECT variante_numero AS vn, grade_total AS t FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero", [card])).rows };
      });
      return out;
    };
    const depois = await roda(false);
    const antes = await roda(true);
    expect(depois, "card interno: o mesmo resultado do texto de antes").toEqual(antes);
    expect((depois as { erro: string | null }).erro ?? "").not.toContain("grade_linhas_invalidas");
  });

  it("T3-s1: o Exportar ja recusa variante_numero que nao e numero (' 1', '+1') com exportar_grades_invalidas, antes de qualquer gravacao", async () => {
    await withTx(async (c) => {
      const p = await monta(c, "pa");
      const rev = (await um<{ rev: number }>(c, "SELECT rev FROM public.modelos WHERE id = $1", [p.card])).rev;
      const grade0 = await linhasCard(c, p.card as string);
      for (const ruim of [" 1", "+1", "1"]) {
        const e = await tenta(c, () => c.query("SELECT public.exportar_salvar_grades($1::jsonb)", [J([{ modelo_id: p.card, rev, grades: [{ variante_numero: ruim, grades: { P: 40, M: 40 } }] }])]));
        expect(e?.message, `variante_numero ${J(ruim)}`).toContain("exportar_grades_invalidas");
      }
      expect(await linhasCard(c, p.card as string)).toEqual(grade0);
    });
  });

  it("Exportar: item de card comprado com a grade na proporcao salva e o produto acompanha; item com OC volta como erro do item (grade_pela_oc), sem derrubar o lote", async () => {
    await withTx(async (c) => {
      const p = await monta(c, "pa");
      const q = await monta(c, "pa");
      for (const x of [p, q]) {
        // o Exportar so manda cor de numero >= 1: as cores deste produto passam a 1 e 2
        for (const d of [100, -99]) {
          await c.query("UPDATE public.produto_acabado_variantes SET ordem = ordem + $2 WHERE produto_acabado_id = $1", [x.produto, d]);
          await c.query("UPDATE public.modelo_grades SET variante_numero = variante_numero + $2 WHERE modelo_id = $1", [x.card, d]);
        }
      }
      await jwt(c, null);
      await criaOc(c, q, "encomendado", "OC-E2G-EXP");
      await comoUsuario(c);
      const rev = async (id: string) => (await um<{ rev: number }>(c, "SELECT rev FROM public.modelos WHERE id = $1", [id])).rev;
      const itens = [
        { modelo_id: p.card, rev: await rev(p.card as string), grades: [linha(1, 80), linha(2, 40)] },
        { modelo_id: q.card, rev: await rev(q.card as string), grades: [linha(1, 80), linha(2, 40)] },
      ].sort((a, b) => String(a.modelo_id).localeCompare(String(b.modelo_id)));
      const out = (await um<{ r: { modelo_id: string; status: string; motivo?: string }[] }>(c, "SELECT public.exportar_salvar_grades($1::jsonb) AS r", [J(itens)])).r;
      expect(out.find((x) => x.modelo_id === p.card)?.status).toBe("salvo");
      const bad = out.find((x) => x.modelo_id === q.card);
      expect(bad?.status).toBe("erro");
      expect(bad?.motivo).toContain("grade_pela_oc");
      expect((await lePrd(c, p)).r.qtd_total).toBe(120);
      expect((await lePrd(c, q)).r.qtd_total).toBe(100);
    });
  });

  it("aplicar simulacao de tecido recusa card comprado (sim_so_card_interno); card interno segue como antes", async () => {
    await withTx(async (c) => {
      const p = await monta(c, "pa");
      const e = await tenta(c, () => c.query("SELECT public._aplicar_sim_no_modelo_core($1::uuid, NULL, '[]'::jsonb, '[]'::jsonb)", [p.card]));
      expect(e?.message).toContain("sim_so_card_interno");
      const interno = (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'E2G interno', 'interno') RETURNING id", [T])).id;
      expect(await tenta(c, () => c.query("SELECT public._aplicar_sim_no_modelo_core($1::uuid, NULL, '[]'::jsonb, '[]'::jsonb)", [interno]))).toBeNull();
    });
  });

  it("card interno: salvar pelo Sheet nao toca em produto nenhum e nao deixa evento de produto", async () => {
    await withTx(async (c) => {
      await ida(c);
      await comoUsuario(c);
      const interno = (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'E2G interno 2', 'interno') RETURNING id", [T])).id;
      expect(await um(c, "SELECT public._grade_comprado_foto_card($1::uuid) AS r", [interno]).then((x: any) => x.r)).toBeNull();
      const antes = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log WHERE entidade LIKE 'Produto %'")).n);
      await c.query("SELECT public._grade_comprado_travar_card($1::uuid)", [interno]);
      await c.query("SELECT public.salvar_modelo_bom($1::uuid, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, NULL)", [interno]);
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log WHERE entidade LIKE 'Produto %'")).n)).toBe(antes);
    });
  });

  it("I2c: quem so edita o Planejamento (sem a pagina do produto) salva a grade do card comprado livre pelo Sheet e o produto acompanha", async () => {
    await withTx(async (c) => {
      const p = await monta(c, "pa");
      const u = randomUUID();
      await jwt(c, null);
      await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [u, `${u}@e2g.teste`]);
      await c.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'E2G so planejamento', 'user')", [u, T, `${u}@e2g.teste`]);
      await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_planejamento', true, true)", [u, T]);
      await comoUsuario(c, u);
      expect((await um<{ a: boolean; b: boolean }>(c, "SELECT public.user_can_edit('criacao_produto_acabado') AS a, public.user_can_edit('criacao_planejamento') AS b")), "so o Planejamento").toEqual({ a: false, b: true });
      await salvaPlan(c, p.card as string, { grade: [linha(0, 80), linha(1, 40)] });
      const d = await lePrd(c, p);
      expect(d.v.map((x) => x.qtd)).toEqual([80, 40]);
      expect(d.r.qtd_total).toBe(120);
      const ev = await aud(c, p.produto);
      expect(ev).toHaveLength(1);
      expect(ev[0].user_id).toBe(u);
    });
  });

  it("I2e (diff-validar): os 3 nucleos e os 2 wrappers novos diferem do texto de ANTES so nos trechos da troca (linhas tiradas e acrescentadas)", async () => {
    await withTx(async (c) => {
      await aplicaE2(c, "999720", "ida");
      await desfazSucessorasE2(c, "999720");
      const sigs = {
        grade: "public._salvar_grade_revenda_core(uuid,jsonb,integer)",
        bom: "public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)",
        cad: "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)",
        wbom: "public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)",
        wini: "public.salvar_grade_revenda_inicial(uuid,jsonb,integer)",
      } as const;
      const def = async (sig: string) => (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;
      const antes: Record<string, string> = {};
      for (const [k, sig] of Object.entries(sigs)) antes[k] = await def(sig);
      const sigScp = "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)";
      const scpAntes = await def(sigScp);
      await aplicaE2(c, "999730", "ida");
      // salvar_card_planejamento (ruling T3-r1b): o DEPOIS menos as 2 declaracoes e o bloco da troca de origem (que fecha antes do passo 3) e IGUAL ao ANTES, linha a linha
      {
        const dep = await def(sigScp);
        const ini = dep.indexOf("  -- [e2 grade] troca de origem");
        const fim = dep.indexOf("  -- 3. cabecalho");
        expect(ini, "bloco da troca de origem no texto vivo").toBeGreaterThan(-1);
        expect(fim, "passo 3 depois do bloco").toBeGreaterThan(ini);
        const semBloco = (dep.slice(0, ini) + dep.slice(fim)).replace(/^  v_e2_(estado|muda) .*\n/gm, "");
        expect(semBloco, "ANTES = DEPOIS sem as 2 declaracoes e sem o bloco").toBe(scpAntes);
        const bloco = dep.slice(ini, fim);
        expect(/[^\x00-\x7F]/.test(bloco), "o bloco acrescentado e ASCII").toBe(false);
        const d = difLinhas(scpAntes, dep);
        expect(d.removidas.length, "scp: linhas tiradas").toBe(0);
        expect(d.adicionadas.length, "scp: linhas acrescentadas = 2 declaracoes + o bloco").toBe(2 + bloco.split("\n").length - 1);
      }
      // as 3 linhas do nucleo do CAD que a troca reescreve (DELETE, LOOP, poda) voltam como acrescentadas, re-indentadas ou com o filtro novo
      const marca = /e2|_grade_comprado_|DELETE FROM public\.cad_grades WHERE cad_id = v_cad_id;|_poda_variantes_cad|FOR v_mg IN SELECT mg\.variante_numero/i;
      const esperado: Record<string, { rem: number; add: number }> = { grade: { rem: 0, add: 13 }, bom: { rem: 0, add: 13 }, cad: { rem: 3, add: 31 }, wbom: { rem: 0, add: 2 }, wini: { rem: 0, add: 2 } };
      for (const [k, sig] of Object.entries(sigs)) {
        const d = difLinhas(antes[k], await def(sig));
        expect(d.removidas.length, `${k}: linhas tiradas`).toBe(esperado[k].rem);
        expect(d.adicionadas.length, `${k}: linhas acrescentadas`).toBe(esperado[k].add);
        // toda linha acrescentada e da troca (marca [e2 grade], chamada das funcoes novas) ou fecha um bloco dela
        for (const l of d.adicionadas) expect(marca.test(l) || /^\s*(END IF;|ELSE|v_cq_confirmado := true;)?\s*$/.test(l), `${k}: linha fora da troca: ${l}`).toBe(true);
        if (k === "cad") {
          expect(d.removidas.map((l) => l.trim().slice(0, 40))).toEqual(["DELETE FROM public.cad_grades WHERE cad_", "FOR v_mg IN SELECT mg.variante_numero, m", "PERFORM public._poda_variantes_cad(v_cad"]);
        }
      }
    });
  });

  it("T3-r2: quem administra todas as lojas trava o card comprado de OUTRA loja (sem 42501); usuario comum de outra loja nao trava nada", async () => {
    await withTx(async (c) => {
      const p = await semGatilhoUmProduto(c, () => monta(c, "pa")); // a semente nao pode deixar a trava consultiva do card presa (este teste mede quem a pega)
      await jwt(c, null);
      const comum = await outraLoja(c);
      const adm = await outraLoja(c);
      await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'super_admin')", [adm.user]);
      const chave = `cad:modelo_id:${p.card}`;
      await comoUsuario(c, comum.user);
      expect(await tenta(c, () => c.query("SELECT public._grade_comprado_travar_card($1::uuid)", [p.card]))).toBeNull();
      expect(await seguraAdvisory(c, chave), "comum de outra loja: nada travado").toBe(false);
      await comoUsuario(c, adm.user);
      expect(await tenta(c, () => c.query("SELECT public._grade_comprado_travar_card($1::uuid)", [p.card]))).toBeNull();
      expect(await seguraAdvisory(c, chave), "super admin: o card (e o produto) ficam travados").toBe(true);
    });
  });

  it("T3-r3: card INTERNO com produto ligado (estado real) segue como antes no Salvar do CAD (a grade real da Explosao NAO e preservada): mesmo resultado do texto de ANTES", async () => {
    const roda = async (antes: boolean) => {
      let out: unknown = null;
      await withTx(async (c) => {
        const p = await monta(c, "pa");
        await jwt(c, null);
        await c.query("UPDATE public.modelos SET origem = 'interno' WHERE id = $1", [p.card]);
        const cad = await criaCq(c, p.card as string, "pendente");
        await criaOc(c, p, "recebido", "OC-E2G-R3");
        await c.query("INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, 0, '{\"P\": 30, \"M\": 30}'::jsonb, '{\"P\": 1, \"M\": 2}'::jsonb, 60, 3)", [cad]);
        if (antes) await aplicaE2(c, "999730", "down");
        // a premissa do caso (nos DOIS ramos, com e sem a 999730): o produto esta ligado ao card e o recebimento faz o estado ser real (o `_grade_comprado_dono` e da base 999710, existe sem a 730)
        const dono = await um<{ estado: string; modelo: string }>(c, "SELECT public._grade_comprado_dono($1, $2) ->> 'estado' AS estado, public._grade_comprado_dono($1, $2) ->> 'modelo_id' AS modelo", [p.fam, p.produto]);
        expect(dono, "o caso existe: produto ligado ao card com recebimento").toEqual({ estado: "real", modelo: p.card });
        // a funcao nova so existe no ramo de DEPOIS (o `_down` da 730 a apaga): la o estado do card tem de ser o mesmo
        if (!antes) expect(await um<{ e: string }>(c, "SELECT public._grade_comprado_estado_card($1::uuid) AS e", [p.card]), "estado do card (999730 no ar)").toEqual({ e: "real" });
        await comoUsuario(c);
        const r = await tenta(c, () => cadSalva(c, p.card, [linha(0, 80), linha(1, 40)]));
        expect(r, "o Salvar do CAD do card interno roda sem erro nas duas versoes").toBeNull();
        out = { erro: r?.message ?? null, cg: (await c.query("SELECT variante_numero AS vn, grades_planejadas AS gp, grades_reais AS gr, grade_total_planejada AS tp, grade_total_real AS tr FROM public.cad_grades WHERE cad_id = $1 ORDER BY variante_numero", [cad])).rows };
      });
      return out;
    };
    const depois = await roda(false);
    const antes = await roda(true);
    expect(depois, "card interno: o mesmo resultado do texto de antes").toEqual(antes);
  });

  it("md5 das 9 funcoes redefinidas e das 6 novas, ACL fechada nas internas, gatilho (existe na ida, some no _down); ida e volta (_down, _down_drop com e sem GUC, ida de novo)", async () => {
    await withTx(async (c) => {
      await aplicaE2(c, "999720", "ida");
      await desfazSucessorasE2(c, "999720"); // a copia local pode ja ter a 730 no ar: o ciclo parte do ANTES
      for (const [sig, m] of Object.entries(MD5)) expect(await md5Fn(c, sig), sig).toBe(m.antes);
      const r = await idaVoltaE2(c, "999730", {
        depoisIda: async () => {
          expect(await temGatilho(c), "ida: o gatilho existe").toBe(true);
          for (const [sig, m] of Object.entries(MD5)) expect(await md5Fn(c, sig), sig).toBe(m.depois);
          for (const [sig, m] of Object.entries(NOVAS)) {
            expect(await md5Fn(c, sig), sig).toBe(m);
            const ac = await um<{ a: boolean; b: boolean; d: boolean }>(c, "SELECT has_function_privilege('public', to_regprocedure($1), 'EXECUTE') AS a, has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS b, has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS d", [sig]);
            expect([ac.a, ac.b, ac.d], sig).toEqual([false, false, false]);
          }
        },
        depoisDown: async () => {
          expect(await temGatilho(c), "_down: o gatilho some (freio)").toBe(false);
          for (const [sig, m] of Object.entries(MD5)) expect(await md5Fn(c, sig), sig).toBe(m.antes);
        },
        depoisDrop: async () => {
          expect(await temGatilho(c), "_down_drop: sem gatilho").toBe(false);
          for (const sig of Object.keys(NOVAS)) expect(await md5Fn(c, sig), sig).toBeNull();
        },
        depoisIdaDeNovo: async () => {
          expect(await temGatilho(c), "ida de novo: o gatilho volta").toBe(true);
          for (const [sig, m] of Object.entries(MD5)) expect(await md5Fn(c, sig), sig).toBe(m.depois);
        },
      });
      expect(r.semGuc?.message).toContain("confirme");
    });
  });
});
