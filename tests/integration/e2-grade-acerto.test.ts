/**
 * E2 (grade do Produto Acabado/Importado <-> card em mao dupla, Deploy E parte d) - Tarefa 7: ACERTO UNICO DA IDA (`20261231999760_e2_grade_acerto.sql`).
 * Lista (so leitura, com a acao de cada produto), rodar('sim') (por linha, travado, com a lista fechada de recusas), desfazer (so por ordem do dono) e a tabela de backup.
 * Palco de 15 produtos na transacao do teste (BEGIN...ROLLBACK, copia local, SEM usuario como o kit): card sem linhas, pedido que difere, recebido, lacrado, custo fechado, integrado com cor do pedido diferente,
 * nao-acessorio sem proporcao, real confirmada / real provisoria / Explosao enviada (decisao do dono E-d4 A, rulings T7-r1..r4), importado, card com 2 produtos, pedido sem cores e pedido fora da proporcao.
 * Tambem roda nas linhas REAIS da copia (a lista e conferida contra uma consulta independente, nunca contra o numero fixo da medicao). "Byte a byte" = igualdade do retrato (`_e2_grade_acerto_foto`).
 */
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { hasDb, withTx, um, ehBancoLocal } from "./db";
import { T, aplicaE2, criaCq, criaGrupo, criaOc, criaProduto, jwt, marcaCard, md5Fn, semGatilhoUmProduto, tenta, type CardProduto, type Fam } from "./e2-grade-helpers";

const RODA = hasDb && ehBancoLocal();
const J = JSON.stringify;
const PROP = { P: 1, M: 1 };
const cel = (total: number) => ({ P: { pedida: total / 2, recebida: 0, defeito: 0 }, M: { pedida: total / 2, recebida: 0, defeito: 0 } });
const gcard = (total: number) => ({ P: total / 2, M: total / 2 });

const MD5_760: Record<string, string> = {
  "public._e2_grade_acerto_lista_core(text,uuid)": "8633f59d015af67d7f169068bdb368e6",
  "public._e2_grade_acerto_lista()": "bde96d31e8ad6271bafd6c3c02ac22ab",
  "public._e2_grade_acerto_foto(text,uuid)": "3182669047bdb1e7d047cd434f53f0d4",
  "public._e2_grade_acerto_rodar(text)": "fbf816a26bf8f0713a992b57dcbdd17f",
  "public._e2_grade_acerto_desfazer()": "2dabe79a28ddc8244fc5dbab1503b6b7",
};
const SIGS = Object.keys(MD5_760);

const tabVar = (f: Fam) => (f === "pa" ? "produto_acabado_variantes" : "produto_importado_variantes");
const colVar = (f: Fam) => (f === "pa" ? "produto_acabado_id" : "produto_importado_id");
const tabItem = (f: Fam) => (f === "pa" ? "ocs_p_acabado_itens" : "ocs_importado_itens");

const foto = async (c: Client, p: CardProduto) => (await um<{ f: any }>(c, "SELECT public._e2_grade_acerto_foto($1, $2) AS f", [p.fam, p.produto])).f;
const lista = async (c: Client) => (await c.query("SELECT * FROM public._e2_grade_acerto_lista()")).rows as { familia: Fam; produto_id: string; modelo_id: string | null; acao: string; fonte: string; estado: string; muda: any }[];
const acaoDe = async (c: Client, p: CardProduto) => {
  const l = (await lista(c)).find((x) => x.produto_id === p.produto);
  return l ? { acao: l.acao, fonte: l.fonte, estado: l.estado, motivo: l.muda?.motivo as string | undefined } : null;
};
const linhasCard = async (c: Client, card: string) =>
  (await c.query("SELECT variante_numero AS vn, grades, grades_programada FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero", [card])).rows as { vn: number; grades: Record<string, number>; grades_programada: unknown }[];
const qtdsProduto = async (c: Client, p: CardProduto) =>
  (await c.query(`SELECT qtd FROM public.${tabVar(p.fam)} WHERE ${colVar(p.fam)} = $1 ORDER BY ordem`, [p.produto])).rows.map((r) => r.qtd as number);
const cadGrades = async (c: Client, cad: string) =>
  (await c.query("SELECT variante_numero AS vn, grades_planejadas AS gp, grades_reais AS gr, grade_total_planejada AS tp, grade_total_real AS tr FROM public.cad_grades WHERE cad_id = $1 ORDER BY variante_numero", [cad])).rows;
const criaCor = async (c: Client, nome: string): Promise<string> => (await um<{ id: string }>(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `E2G ${nome} ${randomUUID().slice(0, 6)}`])).id;

interface Cor { ordem: number; qtd: number; cor?: string | null }
/** o item do pedido com as cores dadas (grade na proporcao P:M = 1:1) */
async function setaItem(c: Client, p: CardProduto, item: string, grupo: string, cores: Cor[], prop: Record<string, number> = PROP, detalhe?: Record<string, unknown>): Promise<void> {
  const gd = detalhe ?? Object.fromEntries(cores.map((x) => [String(x.ordem), cel(x.qtd)]));
  await c.query(`UPDATE public.${tabItem(p.fam)} SET grupo_id = $2, grade_proporcao = $3::jsonb, grade_detalhe = $4::jsonb, variantes = $5::jsonb, qtd_total = $6 WHERE id = $1`, [
    item, grupo, J(prop), J(gd), J(cores.map((x) => ({ ordem: x.ordem, cor_id: x.cor ?? null, cor_apelido_id: null, peso: 0, qtd: x.qtd }))), cores.reduce((a, x) => a + x.qtd, 0),
  ]);
}

interface Palco { P: Record<string, CardProduto>; grupo: string; cad: Record<string, string>; item: Record<string, string>; cores: string[] }

/** 15 produtos, todos com card; o card de cada um e montado como o caso pede. Tudo gravado como dono (sem usuario). */
async function palco(c: Client): Promise<Palco> {
  await aplicaE2(c, "999760", "ida");
  await jwt(c, null);
  const grupo = await criaGrupo(c);
  const P: Record<string, CardProduto> = {};
  const cad: Record<string, string> = {};
  const item: Record<string, string> = {};
  const igualaCard = async (p: CardProduto, qtds: number[]) => {
    await c.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [p.card, J(qtds.map((q, i) => ({ variante_numero: i, grades: gcard(q) })))]);
  };
  const novo = async (nome: string, o: { fam?: Fam; qtds?: number[]; prop?: Record<string, number> } = {}) => {
    P[nome] = await criaProduto(c, { fam: o.fam ?? "pa", grupo, qtds: o.qtds ?? [60, 40], proporcao: o.prop ?? PROP });
    return P[nome];
  };
  const comOc = async (nome: string, status: "encomendado" | "recebido", cores: Cor[], p: CardProduto) => {
    const { item: it } = await criaOc(c, p, status, `E2G-${randomUUID().slice(0, 6)}`);
    item[nome] = it;
    await setaItem(c, p, it, grupo, cores);
  };
  const cores = [await criaCor(c, "A"), await criaCor(c, "B"), await criaCor(c, "C")];
  const grade = (nome: string) => ({ gp: { P: 10, M: 10 }, gr: { P: 7, M: 13 }, nome });

  // 1. card sem linhas, sem pedido (fonte produto)
  await novo("soCard");
  // 2. pedido encomendado que difere do produto (card = produto): fonte oc; com Programada no card
  const b = await novo("oc");
  await igualaCard(b, [60, 40]);
  await c.query("UPDATE public.modelo_grades SET grades_programada = $2::jsonb WHERE modelo_id = $1 AND variante_numero = 0", [b.card, J({ P: 5, M: 5 })]);
  await comOc("oc", "encomendado", [{ ordem: 0, qtd: 30 }, { ordem: 1, qtd: 70 }], b);
  // 3. recebido (real): o pedido = produto, o card sem linhas; Explosao com real diferente da planejada
  const rc = await novo("recebido");
  await comOc("recebido", "recebido", [{ ordem: 0, qtd: 60 }, { ordem: 1, qtd: 40 }], rc);
  cad.recebido = await criaCq(c, rc.card!, "pendente");
  // 4. lacrado e 5. custo fechado (card sem linhas)
  const lac = await novo("lacrado");
  await marcaCard(c, lac.card!, { lacrado: true });
  const cus = await novo("custoFechado");
  await marcaCard(c, cus.card!, { custoFechado: true });
  // 6. integrado: as cores do pedido (A, C) diferem das do produto (A, B); recebido
  const ig = await novo("integrado");
  await c.query(`UPDATE public.${tabVar("pa")} SET cor_id = $1 WHERE ${colVar("pa")} = $2 AND ordem = 0`, [cores[0], ig.produto]);
  await c.query(`UPDATE public.${tabVar("pa")} SET cor_id = $1 WHERE ${colVar("pa")} = $2 AND ordem = 1`, [cores[1], ig.produto]);
  await comOc("integrado", "recebido", [{ ordem: 0, qtd: 60, cor: cores[0] }, { ordem: 1, qtd: 40, cor: cores[2] }], ig);
  await c.query(
    `INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado, campos, variantes_chaves)
     VALUES ($1, $2, 'integravel', ARRAY['nome'], ARRAY(SELECT DISTINCT public._sku_variante_key(v.cor_id, v.cor_apelido_id) FROM public.${tabVar("pa")} v WHERE v.${colVar("pa")} = $3 ORDER BY 1))`,
    [T, ig.card, ig.produto],
  );
  // 7. nao-acessorio sem proporcao (com pecas)
  // (so entra na lista se o card tem grade que o produto, sem proporcao, nao sabe gerar)
  const sp = await novo("semProp", { prop: {} });
  await igualaCard(sp, [60, 40]);
  // 8..10. a real da Explosao: confirmada (CQ), provisoria (CAD nao enviado) e enviada
  const h1 = await novo("cqConfirmado");
  cad.cqConfirmado = await criaCq(c, h1.card!, "confirmado");
  const h2 = await novo("provisoria");
  cad.provisoria = await criaCq(c, h2.card!, "pendente");
  const h3 = await novo("enviado");
  cad.enviado = await criaCq(c, h3.card!, "pendente");
  await c.query("UPDATE public.cad SET enviado_corte = true WHERE id = $1", [cad.enviado]);
  for (const k of ["recebido", "cqConfirmado", "provisoria", "enviado"]) {
    const g = grade(k);
    await c.query("INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, 0, $2::jsonb, $3::jsonb, 20, 20)", [cad[k], J(g.gp), J(g.gr)]);
  }
  // provisoria: real = planejada (a real acompanha a planejada enquanto nao ha recebimento nem CQ)
  await c.query("UPDATE public.cad_grades SET grades_reais = grades_planejadas WHERE cad_id = $1", [cad.provisoria]);
  // 11. importado com pedido que difere
  const pi = await novo("importado", { fam: "pi" });
  await igualaCard(pi, [60, 40]);
  await comOc("importado", "encomendado", [{ ordem: 0, qtd: 30 }, { ordem: 1, qtd: 70 }], pi);
  // 12. card com 2 produtos (acabado e importado no mesmo card): anomalia
  const dois = await novo("doisA");
  const outro = await semGatilhoUmProduto(c, () =>
    um<{ id: string }>(c, "INSERT INTO public.produtos_importados (tenant_id, nome, modelo_id, grupo_id, grade_proporcao, qtd_total) VALUES ($1, 'E2G dois', $2, $3, $4::jsonb, 0) RETURNING id", [T, dois.card, grupo, J(PROP)]),
  );
  P.doisB = { card: dois.card, produto: outro.id, fam: "pi" };
  // 13. pedido sem cores e 14. pedido fora da proporcao
  const sc = await novo("semCores");
  await comOc("semCores", "encomendado", [], sc);
  await c.query(`UPDATE public.${tabItem("pa")} SET qtd_total = 100 WHERE id = $1`, [item.semCores]);
  const fp = await novo("foraProp");
  await igualaCard(fp, [60, 40]);
  await comOc("foraProp", "encomendado", [{ ordem: 0, qtd: 60 }], fp);
  await setaItem(c, fp, item.foraProp, grupo, [{ ordem: 0, qtd: 60 }], PROP, { "0": { P: { pedida: 10, recebida: 0, defeito: 0 }, M: { pedida: 50, recebida: 0, defeito: 0 } } });
  return { P, grupo, cad, item, cores };
}

/** Consulta independente (so SQL de conjunto, sem `_e2_grade_acerto_lista*`): produtos cujo card difere do produto OU cujo item de pedido difere. */
const INDEPENDENTE = `
WITH prod AS (
  SELECT 'pa'::text fam, p.id, p.modelo_id, p.grupo_id, public._grade_comprado_prop_canon(p.grade_proporcao) prop, p.qtd_total FROM public.produtos_acabados p
  UNION ALL SELECT 'pi', p.id, p.modelo_id, p.grupo_id, public._grade_comprado_prop_canon(p.grade_proporcao), p.qtd_total FROM public.produtos_importados p),
vars AS (
  SELECT 'pa'::text fam, produto_acabado_id pid, ordem, cor_id, cor_apelido_id, qtd FROM public.produto_acabado_variantes
  UNION ALL SELECT 'pi', produto_importado_id, ordem, cor_id, cor_apelido_id, qtd FROM public.produto_importado_variantes),
pg AS (
  SELECT pr.fam, pr.id, coalesce((SELECT jsonb_object_agg(x.ordem::text, x.g)
      FROM (SELECT v.ordem, public._grade_comprado_canon(public._pa_grade_variante(pr.grupo_id, pr.prop, v.qtd)) g FROM vars v
             WHERE v.fam = pr.fam AND v.pid = pr.id AND v.qtd > 0 AND (public._grupo_eh_acessorio(pr.grupo_id) OR pr.prop <> '{}'::jsonb)) x WHERE x.g <> '{}'::jsonb), '{}'::jsonb) g
    FROM prod pr),
cg AS (
  SELECT pr.fam, pr.id, coalesce((SELECT jsonb_object_agg(m.variante_numero::text, public._grade_comprado_canon(m.grades)) FROM public.modelo_grades m
      WHERE m.modelo_id = pr.modelo_id AND public._grade_comprado_canon(m.grades) <> '{}'::jsonb), '{}'::jsonb) g
    FROM prod pr WHERE pr.modelo_id IS NOT NULL),
card_dif AS (SELECT pg.fam, pg.id FROM pg JOIN cg ON cg.fam = pg.fam AND cg.id = pg.id WHERE pg.g <> cg.g),
itens AS (
  SELECT 'pa'::text fam, i.id, i.grade_proporcao, i.grade_detalhe, i.variantes, i.qtd_total FROM public.ocs_p_acabado_itens i
  UNION ALL SELECT 'pi', i.id, i.grade_proporcao, i.grade_detalhe, i.variantes, i.qtd_total FROM public.ocs_importado_itens i),
oc_dif AS (
  SELECT pr.fam, pr.id
    FROM prod pr
    JOIN itens it ON it.fam = pr.fam AND it.id = (public._grade_comprado_dono(pr.fam, pr.id) ->> 'item_id')::uuid
   WHERE public._grade_comprado_prop_canon(it.grade_proporcao) <> pr.prop
      OR it.qtd_total <> pr.qtd_total
      OR (SELECT coalesce(jsonb_agg(jsonb_build_array((e ->> 'ordem')::integer, lower(nullif(e ->> 'cor_id', '')), lower(nullif(e ->> 'cor_apelido_id', '')),
                 (SELECT coalesce(sum((g.value #>> '{}')::numeric), 0) FROM jsonb_each(public._pa_grade_pedida_only(it.grade_detalhe) -> (e ->> 'ordem')) g)) ORDER BY (e ->> 'ordem')::integer), '[]'::jsonb)
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(it.variantes) = 'array' THEN it.variantes ELSE '[]'::jsonb END) e)
         <> (SELECT coalesce(jsonb_agg(jsonb_build_array(v.ordem, lower(v.cor_id::text), lower(v.cor_apelido_id::text), v.qtd::numeric) ORDER BY v.ordem), '[]'::jsonb) FROM vars v WHERE v.fam = pr.fam AND v.pid = pr.id))
SELECT fam, id FROM card_dif UNION SELECT fam, id FROM oc_dif ORDER BY 1, 2`;

describe.skipIf(!RODA)("E2 T7 - acerto unico da ida (999760)", () => {
  it("lista: as acoes certas no palco, so leitura, EXECUTE fechado e o conjunto = a consulta independente (numero real, nao o 29 fixo)", async () => {
    await withTx(async (c) => {
      const s = await palco(c);
      // texto e privilegios
      for (const [sig, m] of Object.entries(MD5_760)) expect(await md5Fn(c, sig)).toBe(m);
      const meta = (await c.query(`SELECT p.proname, p.prosecdef, p.provolatile, p.proconfig::text AS cfg, has_function_privilege('anon', p.oid, 'EXECUTE') AS an, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS au, has_function_privilege('public', p.oid, 'EXECUTE') AS pu
                                      FROM pg_proc p WHERE p.proname LIKE '\\_e2\\_grade\\_acerto%' ORDER BY 1`)).rows;
      expect(meta.map((m) => m.proname)).toEqual(["_e2_grade_acerto_desfazer", "_e2_grade_acerto_foto", "_e2_grade_acerto_lista", "_e2_grade_acerto_lista_core", "_e2_grade_acerto_rodar"]);
      for (const m of meta) {
        expect(m.prosecdef).toBe(true);
        expect([m.an, m.au, m.pu]).toEqual([false, false, false]);
        expect(m.cfg).toMatch(/^\{search_path=public/);
      }
      expect(meta.filter((m) => m.provolatile === "s").map((m) => m.proname)).toEqual(["_e2_grade_acerto_foto", "_e2_grade_acerto_lista", "_e2_grade_acerto_lista_core"]);
      // a tabela de backup: RLS ligada, sem policy, sem acesso a ninguem de fora
      const tb = await um<{ rls: boolean; pol: number; acc: boolean }>(c, `SELECT c.relrowsecurity AS rls, (SELECT count(*)::int FROM pg_policy WHERE polrelid = c.oid) AS pol,
        (has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT') OR has_table_privilege('public', c.oid, 'SELECT')) AS acc FROM pg_class c WHERE c.oid = 'public._bkp_e2_grade_acerto'::regclass`);
      expect(tb).toEqual({ rls: true, pol: 0, acc: false });
      // as acoes do palco
      const esperado: Record<string, [string, string]> = {
        soCard: ["acerta", "produto"], oc: ["acerta", "oc"], recebido: ["acerta", "oc"], lacrado: ["pula_lacrado", "produto"], custoFechado: ["pula_custo_fechado", "produto"],
        integrado: ["pula_integrado_cor", "oc"], semProp: ["pula_sem_proporcao", "produto"], cqConfirmado: ["acerta", "produto"], provisoria: ["acerta", "produto"], enviado: ["acerta", "produto"],
        importado: ["acerta", "oc"], doisA: ["pula_anomalia", "produto"], semCores: ["pula_oc_invalida", "oc"], foraProp: ["pula_oc_fora_proporcao", "oc"],
      };
      for (const [nome, [acao, fonte]] of Object.entries(esperado)) {
        const a = await acaoDe(c, s.P[nome]);
        expect({ nome, acao: a?.acao, fonte: a?.fonte }).toEqual({ nome, acao, fonte });
      }
      expect((await acaoDe(c, s.P.doisA))?.motivo).toBe("card_com_dois_produtos");
      expect((await acaoDe(c, s.P.semCores))?.motivo).toBe("sem_cores");
      expect((await acaoDe(c, s.P.integrado))?.estado).toBe("real");
      // a lista nao grava: nada novo na tabela de backup
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public._bkp_e2_grade_acerto")).n).toBe(0);
      // conjunto = consulta independente
      const indep = (await c.query(INDEPENDENTE)).rows.map((r) => `${r.fam}:${r.id}`).sort();
      const nossa = (await lista(c)).map((r) => `${r.familia}:${r.produto_id}`).sort();
      expect(nossa).toEqual(indep);
      expect(nossa.length).toBeGreaterThanOrEqual(15);
      console.log(`[T7] lista na copia hoje (palco de 15 + linhas reais): ${nossa.length} produtos; acoes: ${JSON.stringify((await lista(c)).reduce((m: Record<string, number>, r) => ((m[r.acao] = (m[r.acao] ?? 0) + 1), m), {}))}`);
    });
  });

  it("rodar: 'nao' recusa; 'sim' deixa card = produto = pedido nos casos acerta, pulados intactos, Programada e real confirmada intactas, Auditoria do sistema; 2a rodada nao muda", async () => {
    await withTx(async (c) => {
      const s = await palco(c);
      const erro = await tenta(c, () => c.query("SELECT public._e2_grade_acerto_rodar('nao')"));
      expect(erro?.code).toBe("P0001");
      expect(erro?.message).toMatch(/confirmacao_ausente/);
      const erro2 = await tenta(c, () => c.query("SELECT public._e2_grade_acerto_rodar(NULL)"));
      expect(erro2?.code).toBe("P0001");

      const pulados = ["lacrado", "custoFechado", "integrado", "semProp", "doisA", "semCores", "foraProp"];
      const fotosPulados: Record<string, unknown> = {};
      for (const k of pulados) fotosPulados[k] = await foto(c, s.P[k]);
      const progAntes = (await linhasCard(c, s.P.oc.card!)).map((l) => l.grades_programada);
      const cadAntes: Record<string, unknown> = {};
      for (const k of ["recebido", "cqConfirmado", "enviado"]) cadAntes[k] = await cadGrades(c, s.cad[k]);

      const r = (await um<{ r: any }>(c, "SELECT public._e2_grade_acerto_rodar('sim') AS r")).r;
      await c.query("SET CONSTRAINTS ALL IMMEDIATE");
      expect(r.acertados).toBeGreaterThanOrEqual(7);

      // card = produto = pedido
      expect(await qtdsProduto(c, s.P.oc)).toEqual([30, 70]);
      expect((await linhasCard(c, s.P.oc.card!)).map((l) => l.grades)).toEqual([gcard(30), gcard(70)]);
      expect((await linhasCard(c, s.P.soCard.card!)).map((l) => l.grades)).toEqual([gcard(60), gcard(40)]);
      expect((await linhasCard(c, s.P.recebido.card!)).map((l) => l.grades)).toEqual([gcard(60), gcard(40)]);
      expect((await linhasCard(c, s.P.importado.card!)).map((l) => l.grades)).toEqual([gcard(30), gcard(70)]);
      expect(await qtdsProduto(c, s.P.importado)).toEqual([30, 70]);
      // Programada intacta
      expect((await linhasCard(c, s.P.oc.card!)).map((l) => l.grades_programada)).toEqual(progAntes);
      // pulados: retrato byte a byte igual
      for (const k of pulados) expect(await foto(c, s.P[k])).toEqual(fotosPulados[k]);
      // T7-r1: real confirmada (recebimento, CQ) e Explosao enviada: a Explosao nao e tocada; real provisoria acompanha a planejada
      for (const k of ["recebido", "cqConfirmado", "enviado"]) expect(await cadGrades(c, s.cad[k])).toEqual(cadAntes[k]);
      const prov = await cadGrades(c, s.cad.provisoria);
      expect(prov.map((x) => [x.vn, x.gp, x.gr, x.tp, x.tr])).toEqual([[0, gcard(60), gcard(60), 60, 60], [1, gcard(40), gcard(40), 40, 40]]);
      // os cards do pulados seguem como estavam (lacrado e custo fechado: sem linhas)
      expect(await linhasCard(c, s.P.lacrado.card!)).toEqual([]);
      expect(await linhasCard(c, s.P.custoFechado.card!)).toEqual([]);
      // Auditoria: origem sistema, motivo declarado, descricao "Acerto da ida E2", para cada produto acertado (produto ou card)
      for (const k of ["soCard", "oc", "recebido", "cqConfirmado", "provisoria", "enviado", "importado"]) {
        const ids = [s.P[k].produto, s.P[k].card];
        const n = (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.audit_log WHERE origem = 'sistema' AND motivo = 'acerto da ida E2' AND descricao = 'Acerto da ida E2' AND registro_id = ANY($1::uuid[])", [ids])).n;
        expect({ k, ok: n > 0 }).toEqual({ k, ok: true });
      }
      // nenhum 'acerta' sobra (nem nas linhas reais da copia); a 2a rodada nao muda nada e nao duplica o backup
      expect((await lista(c)).filter((x) => x.acao === "acerta")).toEqual([]);
      const antesBkp = (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public._bkp_e2_grade_acerto")).n;
      const r2 = (await um<{ r: any }>(c, "SELECT public._e2_grade_acerto_rodar('sim') AS r")).r;
      expect(r2.acertados).toBe(0);
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public._bkp_e2_grade_acerto")).n).toBe(antesBkp);
      // cada pulo do palco guardou 1 linha com o motivo; os acertados guardaram antes/depois
      const pul = (await c.query("SELECT familia, produto_id, pulado FROM public._bkp_e2_grade_acerto WHERE aplicado_em IS NULL AND produto_id = ANY($1::uuid[])", [pulados.map((k) => s.P[k].produto)])).rows;
      expect(pul.map((x) => x.pulado).sort()).toEqual(["pula_anomalia", "pula_custo_fechado", "pula_integrado_cor", "pula_lacrado", "pula_oc_fora_proporcao", "pula_oc_invalida", "pula_sem_proporcao"].sort());
      console.log(`[T7] rodar na copia: acertados=${r.acertados} ja_iguais=${r.ja_iguais} na_lista=${r.na_lista} pulados=${r.pulados.length} (${JSON.stringify(r.pulados.reduce((m: Record<string, number>, x: any) => ((m[x.pulado] = (m[x.pulado] ?? 0) + 1), m), {}))})`);
    });
  });

  it("desfazer: so com a confirmacao do dono; devolve o retrato de antes byte a byte, poupa o produto editado depois e o marca; 2a vez nao muda", async () => {
    await withTx(async (c) => {
      const s = await palco(c);
      const acertados = ["soCard", "oc", "recebido", "cqConfirmado", "provisoria", "enviado", "importado"];
      const antes: Record<string, unknown> = {};
      for (const k of acertados) antes[k] = await foto(c, s.P[k]);
      await c.query("SELECT public._e2_grade_acerto_rodar('sim')");
      await c.query("SET CONSTRAINTS ALL IMMEDIATE");
      for (const k of acertados) expect(await foto(c, s.P[k])).not.toEqual(antes[k]);
      // sem a confirmacao: recusa
      const e = await tenta(c, () => c.query("SELECT public._e2_grade_acerto_desfazer()"));
      expect(e?.code).toBe("P0001");
      expect(e?.message).toMatch(/confirmacao_ausente/);
      // o produto "oc" e editado depois do acerto (mais uma peca na primeira cor)
      await c.query(`UPDATE public.${tabVar("pa")} SET qtd = qtd + 1 WHERE ${colVar("pa")} = $1 AND ordem = 0`, [s.P.oc.produto]);
      const editado = await foto(c, s.P.oc);
      await c.query("SELECT set_config('app.confirmo_acerto_e2', 'sim', true)");
      const r = (await um<{ r: any }>(c, "SELECT public._e2_grade_acerto_desfazer() AS r")).r;
      await c.query("SET CONSTRAINTS ALL IMMEDIATE");
      expect(r.nao_desfeitos.filter((x: any) => x.motivo === "restauro_incoerente")).toEqual([]);
      expect(r.editados_depois.map((x: any) => x.produto_id)).toEqual([s.P.oc.produto]);
      for (const k of acertados.filter((x) => x !== "oc")) expect(await foto(c, s.P[k])).toEqual(antes[k]);
      expect(await foto(c, s.P.oc)).toEqual(editado);
      const marca = await um<{ pulado: string; desfeito: boolean }>(c, "SELECT pulado, desfeito_em IS NOT NULL AS desfeito FROM public._bkp_e2_grade_acerto WHERE produto_id = $1 AND aplicado_em IS NOT NULL", [s.P.oc.produto]);
      expect(marca).toEqual({ pulado: "editado_depois", desfeito: true });
      // Auditoria da devolucao
      const n = (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.audit_log WHERE origem = 'sistema' AND descricao = 'Acerto da ida E2 desfeito' AND registro_id = $1", [s.P.soCard.produto])).n;
      expect(n).toBeGreaterThan(0);
      const r2 = (await um<{ r: any }>(c, "SELECT public._e2_grade_acerto_desfazer() AS r")).r;
      expect(r2.restaurados).toBe(0);
      console.log(`[T7] desfazer na copia: restaurados=${r.restaurados} editados_depois=${r.editados_depois.length} nao_desfeitos=${r.nao_desfeitos.length}`);
    });
  });

  it("volta: o _down (FREIO) passa com a backup aplicada e NAO desfeita, nao olha dado; o _down_drop exige a confirmacao e remove a tabela com linhas; ciclo ida -> _down -> _down_drop -> ida", async () => {
    await withTx(async (c) => {
      await palco(c);
      await c.query("SELECT public._e2_grade_acerto_rodar('sim')");
      await c.query("SET CONSTRAINTS ALL IMMEDIATE");
      const linhas = (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public._bkp_e2_grade_acerto WHERE aplicado_em IS NOT NULL AND desfeito_em IS NULL")).n;
      expect(linhas).toBeGreaterThan(0);
      // o _down_drop recusa sem a confirmacao e com as funcoes no ar
      const sem = await tenta(c, () => aplicaE2(c, "999760", "drop"));
      expect(sem?.code).toBe("P0001");
      await c.query("SELECT set_config('app.confirmo_apagar_e2_grade', 'sim', true)");
      const com = await tenta(c, () => aplicaE2(c, "999760", "drop"));
      expect(com?.message).toMatch(/funcoes ainda citam a tabela/);
      await c.query("SELECT set_config('app.confirmo_apagar_e2_grade', '', true)");
      // _down: as 5 funcoes saem, a tabela e as linhas FICAM
      await aplicaE2(c, "999760", "down");
      for (const sig of SIGS) expect((await um<{ ok: boolean }>(c, "SELECT to_regprocedure($1) IS NOT NULL AS ok", [sig])).ok).toBe(false);
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public._bkp_e2_grade_acerto WHERE aplicado_em IS NOT NULL AND desfeito_em IS NULL")).n).toBe(linhas);
      await aplicaE2(c, "999760", "down"); // idempotente
      // _down_drop: sem a confirmacao recusa; com ela remove a tabela mesmo com linhas
      const sem2 = await tenta(c, () => aplicaE2(c, "999760", "drop"));
      expect(sem2?.message).toMatch(/confirme na mesma sessao/);
      await c.query("SELECT set_config('app.confirmo_apagar_e2_grade', 'sim', true)");
      await aplicaE2(c, "999760", "drop");
      await c.query("SELECT set_config('app.confirmo_apagar_e2_grade', '', true)");
      expect((await um<{ ok: boolean }>(c, "SELECT to_regclass('public._bkp_e2_grade_acerto') IS NOT NULL AS ok")).ok).toBe(false);
      // ida de novo: tudo volta no mesmo texto, tabela vazia
      await aplicaE2(c, "999760", "ida");
      for (const [sig, m] of Object.entries(MD5_760)) expect(await md5Fn(c, sig)).toBe(m);
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public._bkp_e2_grade_acerto")).n).toBe(0);
      // a ida aceita a tabela ja criada, com linhas (2a ida)
      await c.query("INSERT INTO public._bkp_e2_grade_acerto (tenant_id, familia, produto_id, pulado) VALUES ($1, 'pa', $2, 'x')", [T, randomUUID()]);
      await aplicaE2(c, "999760", "ida");
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public._bkp_e2_grade_acerto")).n).toBe(1);
    });
  });
});
