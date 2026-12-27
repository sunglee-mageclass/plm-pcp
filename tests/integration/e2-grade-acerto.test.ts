/**
 * E2 (grade do Produto Acabado/Importado <-> card em mao dupla, Deploy E parte d) - Tarefa 7: ACERTO UNICO DA IDA (`20261231999760_e2_grade_acerto.sql`).
 * Lista (so leitura, com a acao de cada produto), rodar('sim') (por linha, travado, com a lista fechada de recusas), desfazer (so por ordem do dono) e a tabela de backup.
 * Palco de 15 produtos na transacao do teste (BEGIN...ROLLBACK, copia local, SEM usuario como o kit): card sem linhas, pedido que difere, recebido, lacrado, custo fechado, integrado com cor do pedido diferente,
 * nao-acessorio sem proporcao, real confirmada / real provisoria / Explosao enviada (decisao do dono E-d4 A, rulings T7-r1..r4), importado, card com 2 produtos, pedido sem cores e pedido fora da proporcao.
 * Tambem roda nas linhas REAIS da copia (a lista e conferida contra uma consulta independente, nunca contra o numero fixo da medicao). "Byte a byte" = igualdade do retrato (`_e2_grade_acerto_foto`).
 * Rodada 1 de correcao (T7-c1, T7-m): o desfazer nao toca a real recebida/confirmada nem a Explosao enviada DEPOIS do acerto; lista de cor/card/item de outra loja; recusa de negocio por linha;
 * nao_desfeitos (lacrado, custo fechado, Integracao agora); Auditoria no card; GUC propria do `_down_drop`; e a reavaliacao depois da trava com 2 conexoes reais (COMMIT real so da semente e do concorrente).
 */
import { afterAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { hasDb, withTx, um, ehBancoLocal, dbUrl } from "./db";
import { T, aplicaE2, criaCq, criaGrupo, criaOc, criaProduto, jwt, marcaCard, md5Fn, outraLoja, semGatilhoUmProduto, tenta, type CardProduto, type Fam } from "./e2-grade-helpers";

const RODA = hasDb && ehBancoLocal();
const J = JSON.stringify;
const PROP = { P: 1, M: 1 };
const cel = (total: number) => ({ P: { pedida: total / 2, recebida: 0, defeito: 0 }, M: { pedida: total / 2, recebida: 0, defeito: 0 } });
const gcard = (total: number) => ({ P: total / 2, M: total / 2 });

const MD5_760: Record<string, string> = {
  "public._e2_grade_acerto_lista_core(text,uuid)": "9fc1e8dae014c5827cf511d541a7d600",
  "public._e2_grade_acerto_lista()": "bde96d31e8ad6271bafd6c3c02ac22ab",
  "public._e2_grade_acerto_foto(text,uuid)": "3182669047bdb1e7d047cd434f53f0d4",
  "public._e2_grade_acerto_rodar(text)": "fbf816a26bf8f0713a992b57dcbdd17f",
  "public._e2_grade_acerto_desfazer()": "71f94d605364c5c5456f3f3a2db2927a",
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
      // T7-c1: a linha oc/real cujo acerto nao mexeu na Explosao (recebido, Explosao com real diferente da planejada) CONTINUA desfazendo
      const marcaRec = await um<{ pulado: string | null; desfeito: boolean }>(c, "SELECT pulado, desfeito_em IS NOT NULL AS desfeito FROM public._bkp_e2_grade_acerto WHERE produto_id = $1 AND aplicado_em IS NOT NULL", [s.P.recebido.produto]);
      expect(marcaRec).toEqual({ pulado: null, desfeito: true });
      expect(r.nao_desfeitos.map((x: any) => x.produto_id)).not.toContain(s.P.recebido.produto);
      // m-8: o CARD ganha o evento da volta, com as chaves da casa 'Grade v<n> <tamanho>' (de/para); o produto nao ganha o registro automatico solto
      const evCard = (await c.query("SELECT descricao, dados FROM public.audit_log WHERE registro_id = $1 AND descricao LIKE 'Acerto da ida E2 desfeito:%' ORDER BY created_at", [s.P.soCard.card])).rows;
      expect(evCard.map((x) => x.descricao)).toEqual(["Acerto da ida E2 desfeito: grade devolvida ao card"]);
      expect(JSON.stringify(evCard[0].dados)).toMatch(/Grade v0 P/);
      const solto = (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.audit_log WHERE registro_id = ANY($1::uuid[]) AND motivo = 'desfazer do acerto da ida E2' AND descricao <> 'Acerto da ida E2 desfeito'", [acertados.map((k) => s.P[k].produto)])).n;
      expect(solto).toBe(0);
      // Auditoria da devolucao
      const n = (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.audit_log WHERE origem = 'sistema' AND descricao = 'Acerto da ida E2 desfeito' AND registro_id = $1", [s.P.soCard.produto])).n;
      expect(n).toBeGreaterThan(0);
      const r2 = (await um<{ r: any }>(c, "SELECT public._e2_grade_acerto_desfazer() AS r")).r;
      expect(r2.restaurados).toBe(0);
      console.log(`[T7] desfazer na copia: restaurados=${r.restaurados} editados_depois=${r.editados_depois.length} nao_desfeitos=${r.nao_desfeitos.length}`);
    });
  });

  // ---------- rodada 1 de correcao (T7-c1, T7-m) ----------
  const igualaCard = (c: Client, p: CardProduto, qtds: number[]) =>
    c.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [p.card, J(qtds.map((q, i) => ({ variante_numero: i, grades: gcard(q) })))]);
  const imediato = (c: Client) => c.query("SET CONSTRAINTS ALL IMMEDIATE");
  const baseNova = async (c: Client): Promise<string> => {
    await aplicaE2(c, "999760", "ida");
    await jwt(c, null);
    return criaGrupo(c);
  };
  const comOc = async (c: Client, p: CardProduto, grupo: string, status: "encomendado" | "recebido", cores: Cor[]): Promise<string> => {
    const { item } = await criaOc(c, p, status, `E2G-${randomUUID().slice(0, 6)}`);
    await setaItem(c, p, item, grupo, cores);
    return item;
  };
  const rodaSim = async (c: Client) => {
    const r = (await um<{ r: any }>(c, "SELECT public._e2_grade_acerto_rodar('sim') AS r")).r;
    await imediato(c);
    return r;
  };
  const desfazSim = async (c: Client) => {
    await c.query("SELECT set_config('app.confirmo_acerto_e2', 'sim', true)");
    const r = (await um<{ r: any }>(c, "SELECT public._e2_grade_acerto_desfazer() AS r")).r;
    await imediato(c);
    return r;
  };
  const linhaBkp = async (c: Client, p: CardProduto) =>
    (await um<{ pulado: string | null; desfeito: boolean }>(c, "SELECT pulado, desfeito_em IS NOT NULL AS desfeito FROM public._bkp_e2_grade_acerto WHERE produto_id = $1 AND aplicado_em IS NOT NULL", [p.produto]));

  it("lista e rodar: cor, card e item de outra loja pulam sem gravar; recebido com pedido diferente do produto acerta; a recusa de negocio de UMA linha nao para as outras (m-1, m-7)", async () => {
    await withTx(async (c) => {
      const grupo = await baseNova(c);
      const outra = await outraLoja(c);
      const novoP = async (qtds = [60, 40]) => criaProduto(c, { grupo, qtds, proporcao: PROP });
      // cor do pedido de OUTRA loja (m-1): a lista ja nao diz 'acerta' (senao a linha nunca sairia da lista)
      const corOutra = (await um<{ id: string }>(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id", [outra.tenant, `E2G cor outra ${randomUUID().slice(0, 6)}`])).id;
      const co = await novoP();
      await igualaCard(c, co, [60, 40]);
      await comOc(c, co, grupo, "encomendado", [{ ordem: 0, qtd: 30, cor: corOutra }, { ordem: 1, qtd: 70 }]);
      // card de outra loja e item de outra loja
      const cardOutra = await novoP();
      await c.query("UPDATE public.modelos SET tenant_id = $1 WHERE id = $2", [outra.tenant, cardOutra.card]);
      const itemOutra = await novoP();
      await igualaCard(c, itemOutra, [60, 40]);
      const itOutra = await comOc(c, itemOutra, grupo, "encomendado", [{ ordem: 0, qtd: 30 }, { ordem: 1, qtd: 70 }]);
      // o gatilho "OC e item da mesma loja" barra a troca pelo caminho normal: so a troca de teste passa por fora dele (volta a `origin` na mesma linha)
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query(`UPDATE public.${tabItem("pa")} SET tenant_id = $1 WHERE id = $2`, [outra.tenant, itOutra]);
      await c.query("SET LOCAL session_replication_role = origin");
      // recebido (real) com pedido DIFERENTE do produto: acerta (o palco so tinha recebido com pedido = produto)
      const recDif = await novoP();
      await igualaCard(c, recDif, [60, 40]);
      await comOc(c, recDif, grupo, "recebido", [{ ordem: 0, qtd: 30 }, { ordem: 1, qtd: 70 }]);
      // a linha que o negocio recusa (gatilho de teste, desfeito no ROLLBACK) e uma que passa
      const recusa = await novoP();
      const passa = await novoP();
      await c.query(`CREATE FUNCTION public._e2g_teste_recusa() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'grade_nao_fecha: teste da recusa' USING ERRCODE = 'P0001'; END $f$`);
      await c.query(`CREATE TRIGGER e2g_teste_recusa BEFORE INSERT ON public.modelo_grades FOR EACH ROW WHEN (NEW.modelo_id = '${recusa.card}') EXECUTE FUNCTION public._e2g_teste_recusa()`);

      expect(await acaoDe(c, co)).toMatchObject({ acao: "pula_oc_invalida", motivo: "cor_de_outra_loja" });
      expect(await acaoDe(c, cardOutra)).toMatchObject({ acao: "pula_anomalia", motivo: "card_de_outra_loja" });
      expect(await acaoDe(c, itemOutra)).toMatchObject({ acao: "pula_anomalia", motivo: "item_de_outra_loja" });
      expect(await acaoDe(c, recDif)).toMatchObject({ acao: "acerta", fonte: "oc", estado: "real" });
      expect(await acaoDe(c, recusa)).toMatchObject({ acao: "acerta", fonte: "produto" });

      const pulados = [co, cardOutra, itemOutra];
      const fotos = await Promise.all(pulados.map((p) => foto(c, p)));
      const r = await rodaSim(c);
      const pulo = (p: CardProduto) => r.pulados.find((x: any) => x.produto_id === p.produto)?.pulado;
      expect(pulados.map(pulo)).toEqual(["pula_oc_invalida", "pula_anomalia", "pula_anomalia"]);
      for (let i = 0; i < pulados.length; i++) expect(await foto(c, pulados[i])).toEqual(fotos[i]);
      // a recusa de negocio: so aquela linha fica como estava, com o codigo no motivo; as outras seguem
      expect(pulo(recusa)).toBe("recusa:grade_nao_fecha");
      expect(await linhasCard(c, recusa.card!)).toEqual([]);
      expect((await linhasCard(c, passa.card!)).map((l) => l.grades)).toEqual([gcard(60), gcard(40)]);
      // recebido com pedido diferente: card e produto passam a ser o pedido
      expect(await qtdsProduto(c, recDif)).toEqual([30, 70]);
      expect((await linhasCard(c, recDif.card!)).map((l) => l.grades)).toEqual([gcard(30), gcard(70)]);
      expect(pulo(recDif)).toBeUndefined();
    });
  });

  for (const depois of ["recebido", "enviado"] as const) {
    it(`desfazer (T7-c1): ${depois === "recebido" ? "item recebido" : "Explosao enviada"} DEPOIS do acerto - a linha inteira fica como esta (nao_desfeitos), a Explosao e o Direcionamento separado ficam intactos`, async () => {
      await withTx(async (c) => {
        const grupo = await baseNova(c);
        const p = await criaProduto(c, { grupo, qtds: [60, 40], proporcao: PROP });
        await igualaCard(c, p, [60, 40]);
        const item = await comOc(c, p, grupo, "encomendado", [{ ordem: 0, qtd: 30 }, { ordem: 1, qtd: 70 }]);
        const cad = await criaCq(c, p.card!, "pendente");
        for (const [vn, q] of [[0, 60], [1, 40]]) {
          await c.query("INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, $2, $3::jsonb, $3::jsonb, $4, $4)", [cad, vn, J(gcard(q)), q]);
        }
        const cadAntes = await cadGrades(c, cad);
        const fotoAntesRodar = await foto(c, p);
        await rodaSim(c);
        // o acerto levou a planejada e a real PROVISORIA da Explosao para o pedido (30/70)
        const cadAposRodar = await cadGrades(c, cad);
        expect(cadAposRodar).not.toEqual(cadAntes);
        expect(cadAposRodar.map((x) => [x.gp, x.gr])).toEqual([[gcard(30), gcard(30)], [gcard(70), gcard(70)]]);
        // DEPOIS do acerto: o item e recebido inteiro (a real fica = planejada, o retrato fica igual) OU a Explosao e enviada
        if (depois === "recebido") await c.query(`UPDATE public.${tabItem("pa")} SET status = 'recebido' WHERE id = $1`, [item]);
        else await c.query("UPDATE public.cad SET enviado_corte = true WHERE id = $1", [cad]);
        // Direcionamento 'separado' (gate do gatilho que rebaixa quando a real muda): precisa de linha de loja para o gatilho valer
        const loja = (await um<{ id: string }>(c, "INSERT INTO public.lojas_direcionamento (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `E2G loja ${randomUUID().slice(0, 6)}`])).id;
        await c.query("INSERT INTO public.direcionamento_lojas (tenant_id, cad_id, loja_id, variante_numero, grades) VALUES ($1, $2, $3, 0, $4::jsonb)", [T, cad, loja, J(gcard(30))]);
        await c.query("UPDATE public.cad SET direcionamento_status = 'separado' WHERE id = $1", [cad]);
        const fotoAntesDesfazer = await foto(c, p);
        // o retrato de agora (o que o desfazer olha) NAO e o de antes do acerto (retrato contra retrato) e traz a Explosao do acerto: planejada e real provisoria no pedido 30/70
        expect(fotoAntesDesfazer).not.toEqual(fotoAntesRodar);
        expect((fotoAntesDesfazer.cad_grades as { grades_planejadas: unknown; grades_reais: unknown }[]).map((x) => [x.grades_planejadas, x.grades_reais])).toEqual([[gcard(30), gcard(30)], [gcard(70), gcard(70)]]);

        const r = await desfazSim(c);
        const nao = r.nao_desfeitos.find((x: any) => x.produto_id === p.produto);
        expect(nao).toMatchObject({ motivo: "real_ou_enviado_depois", pulado: "real_ou_enviado_depois", familia: "pa" });
        expect(r.editados_depois.map((x: any) => x.produto_id)).not.toContain(p.produto);
        expect(r.nao_desfeitos.filter((x: any) => x.motivo === "restauro_incoerente")).toEqual([]);
        // nada foi devolvido: produto, card e Explosao como estavam, Direcionamento separado, linha do backup ainda aberta
        expect(await foto(c, p)).toEqual(fotoAntesDesfazer);
        expect(await cadGrades(c, cad)).toEqual(cadAposRodar);
        expect(await qtdsProduto(c, p)).toEqual([30, 70]);
        expect((await um<{ s: string }>(c, "SELECT direcionamento_status AS s FROM public.cad WHERE id = $1", [cad])).s).toBe("separado");
        expect(await linhaBkp(c, p)).toEqual({ pulado: null, desfeito: false });
      });
    });
  }

  it("desfazer (M-4): CQ confirmado DEPOIS do acerto muda o estado para real - (a) o CQ mexeu na Explosao: editado_depois; (b) a Explosao do acerto difere da de antes: nao_desfeitos real_ou_enviado_depois; (c) a Explosao do acerto = a de antes: a linha e desfeita", async () => {
    await withTx(async (c) => {
      const grupo = await baseNova(c);
      const estado = async (p: CardProduto) => (await um<{ e: string }>(c, "SELECT public._grade_comprado_dono($1, $2) ->> 'estado' AS e", [p.fam, p.produto])).e;
      /** card = produto = 60/40, pedido encomendado 30/70 e um CAD com a controle de qualidade PENDENTE, com a Explosao (planejada = real provisoria) nas quantidades dadas */
      const monta = async (explosao: number[]) => {
        const p = await criaProduto(c, { grupo, qtds: [60, 40], proporcao: PROP });
        await igualaCard(c, p, [60, 40]);
        await comOc(c, p, grupo, "encomendado", [{ ordem: 0, qtd: 30 }, { ordem: 1, qtd: 70 }]);
        const cad = await criaCq(c, p.card!, "pendente");
        for (const [vn, q] of explosao.entries()) {
          await c.query("INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, $2, $3::jsonb, $3::jsonb, $4, $4)", [cad, vn, J(gcard(q)), q]);
        }
        return { p, cad };
      };
      const confirmaCq = (cad: string) => c.query("UPDATE public.controle_qualidade SET status = 'confirmado', confirmado_at = now() WHERE cad_id = $1", [cad]);
      const A = await monta([60, 40]); // a Explosao muda no acerto (60/40 -> 30/70) e o CQ ainda mexe nela depois
      const B = await monta([60, 40]); // a Explosao muda no acerto; o CQ so confirma
      const C = await monta([30, 70]); // a Explosao ja e a do pedido: o acerto muda produto e card, nao a Explosao; o CQ so confirma
      const todos = [A, B, C];
      const antes = await Promise.all(todos.map((x) => foto(c, x.p)));
      const explosaoAntes = await Promise.all(todos.map((x) => cadGrades(c, x.cad)));
      await rodaSim(c);
      const depois = await Promise.all(todos.map((x) => foto(c, x.p)));
      const explosaoDepois = await Promise.all(todos.map((x) => cadGrades(c, x.cad)));
      // premissa do palco: A e B tiveram a Explosao mudada pelo acerto; C nao (e os 3 mudaram produto e card para o pedido)
      expect(explosaoDepois[0].map((x) => [x.gp, x.gr])).toEqual([[gcard(30), gcard(30)], [gcard(70), gcard(70)]]);
      expect(explosaoDepois[1]).toEqual(explosaoDepois[0].map((x) => ({ ...x }))); // mesma Explosao do pedido (cad_id e variante a variante iguais)
      expect(explosaoDepois[2]).toEqual(explosaoAntes[2]);
      expect(depois[2].cad_grades).toEqual(antes[2].cad_grades);
      for (const i of [0, 1]) expect(depois[i].cad_grades).not.toEqual(antes[i].cad_grades);
      for (const i of [0, 1, 2]) {
        expect(depois[i]).not.toEqual(antes[i]);
        expect(await qtdsProduto(c, todos[i].p)).toEqual([30, 70]);
        expect(await estado(todos[i].p), "antes do CQ: o pedido manda (oc)").toBe("oc");
      }
      // DEPOIS do acerto o controle de qualidade e CONFIRMADO nos 3 (so isso vira estado real, sem item recebido); no A ele tambem mexe na real da Explosao
      await c.query("UPDATE public.cad_grades SET grades_reais = $2::jsonb, grade_total_real = 30 WHERE cad_id = $1 AND variante_numero = 0", [A.cad, J({ P: 12, M: 18 })]);
      for (const x of todos) await confirmaCq(x.cad);
      await imediato(c);
      for (const x of todos) expect(await estado(x.p), "depois do CQ confirmado: a real manda").toBe("real");
      const fotosAgora = await Promise.all(todos.map((x) => foto(c, x.p)));
      expect(fotosAgora[0]).not.toEqual(depois[0]); // A: o retrato mudou depois do acerto
      expect(fotosAgora[1]).toEqual(depois[1]); // B e C: so o status do CQ mudou, o retrato e o do acerto
      expect(fotosAgora[2]).toEqual(depois[2]);

      const r = await desfazSim(c);
      const em = (lista: any[], x: { p: CardProduto }) => lista.find((y: any) => y.produto_id === x.p.produto);
      expect(r.nao_desfeitos.filter((x: any) => x.motivo === "restauro_incoerente")).toEqual([]);
      // (a) o CQ mexeu no retrato: editado_depois, nada e tocado (a linha sai da lista aberta, marcada)
      expect(em(r.editados_depois, A)).toMatchObject({ pulado: "editado_depois", familia: "pa" });
      expect(em(r.nao_desfeitos, A)).toBeUndefined();
      expect(await foto(c, A.p)).toEqual(fotosAgora[0]);
      expect(await linhaBkp(c, A.p)).toEqual({ pulado: "editado_depois", desfeito: true });
      // (b) real e a Explosao do acerto difere da de antes: a linha INTEIRA fica (produto e card tambem), a Explosao nao e tocada, a linha do backup segue aberta
      expect(em(r.nao_desfeitos, B)).toMatchObject({ motivo: "real_ou_enviado_depois", pulado: "real_ou_enviado_depois", familia: "pa" });
      expect(em(r.editados_depois, B)).toBeUndefined();
      expect(await foto(c, B.p)).toEqual(fotosAgora[1]);
      expect(await cadGrades(c, B.cad)).toEqual(explosaoDepois[1]);
      expect(await qtdsProduto(c, B.p)).toEqual([30, 70]);
      expect(await linhaBkp(c, B.p)).toEqual({ pulado: null, desfeito: false });
      // (c) real, mas a Explosao do acerto = a de antes: a linha E desfeita (produto e card voltam; a Explosao ja era igual e fica)
      expect(em(r.nao_desfeitos, C)).toBeUndefined();
      expect(em(r.editados_depois, C)).toBeUndefined();
      expect(await foto(c, C.p)).toEqual(antes[2]);
      expect(await qtdsProduto(c, C.p)).toEqual([60, 40]);
      expect((await linhasCard(c, C.p.card!)).map((l) => l.grades)).toEqual([gcard(60), gcard(40)]);
      expect(await cadGrades(c, C.cad)).toEqual(explosaoAntes[2]);
      expect(await linhaBkp(c, C.p)).toEqual({ pulado: null, desfeito: true });
    });
  });

  it("desfazer: card lacrado, custo fechado ou cores da Integracao travadas AGORA ficam em nao_desfeitos (linha aberta, nada devolvido); o card ganha o evento da volta e o produto nao ganha registro solto (m-7, m-8)", async () => {
    await withTx(async (c) => {
      const grupo = await baseNova(c);
      const novoP = () => criaProduto(c, { grupo, qtds: [60, 40], proporcao: PROP });
      const lac = await novoP();
      const cus = await novoP();
      const ig = await novoP();
      const ok = await novoP();
      const antesOk = await foto(c, ok);
      await rodaSim(c);
      for (const p of [lac, cus, ig, ok]) expect((await linhasCard(c, p.card!)).map((l) => l.grades)).toEqual([gcard(60), gcard(40)]);
      // DEPOIS do acerto: lacra, fecha o custo, integra com outras cores
      await marcaCard(c, lac.card!, { lacrado: true });
      await marcaCard(c, cus.card!, { custoFechado: true });
      await c.query("INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado, campos, variantes_chaves) VALUES ($1, $2, 'integravel', ARRAY['nome'], ARRAY[gen_random_uuid()])", [T, ig.card]);
      const fotos = await Promise.all([lac, cus, ig].map((p) => foto(c, p)));

      const r = await desfazSim(c);
      const motivo = (p: CardProduto) => r.nao_desfeitos.find((x: any) => x.produto_id === p.produto)?.motivo;
      expect([lac, cus, ig].map(motivo)).toEqual(["card_lacrado_agora", "custo_fechado_agora", "integracao_travada_agora"]);
      const fotosDepois = await Promise.all([lac, cus, ig].map((p) => foto(c, p)));
      expect(fotosDepois).toEqual(fotos);
      for (const p of [lac, cus, ig]) expect(await linhaBkp(c, p)).toEqual({ pulado: null, desfeito: false });
      // a linha livre foi devolvida byte a byte, com o evento da volta NO CARD (chaves da casa) e sem registro automatico solto no produto
      expect(await foto(c, ok)).toEqual(antesOk);
      expect(await linhaBkp(c, ok)).toEqual({ pulado: null, desfeito: true });
      const ev = (await c.query("SELECT descricao, dados FROM public.audit_log WHERE registro_id = $1 AND descricao LIKE 'Acerto da ida E2 desfeito:%'", [ok.card])).rows;
      expect(ev.map((x) => x.descricao)).toEqual(["Acerto da ida E2 desfeito: grade devolvida ao card"]);
      expect(JSON.stringify(ev[0].dados)).toMatch(/Grade v0 P/);
      const doProduto = (await c.query("SELECT descricao FROM public.audit_log WHERE registro_id = $1 AND motivo = 'desfazer do acerto da ida E2'", [ok.produto])).rows.map((x) => x.descricao);
      expect(doProduto).toEqual(["Acerto da ida E2 desfeito"]);
    });
  });

  describe("reavaliacao depois da trava (2 conexoes reais)", () => {
    const abertas: Client[] = [];
    afterAll(async () => {
      for (const k of abertas) await k.end().catch(() => undefined);
    });
    const conectar = async (): Promise<Client> => {
      const k = new Client({ connectionString: dbUrl()!, ssl: false });
      await k.connect();
      abertas.push(k);
      return k;
    };
    async function esperaBloqueada(admin: Client, pid: number): Promise<void> {
      for (let i = 0; i < 100; i++) {
        const r = await um<{ n: number }>(admin, "SELECT count(*)::int AS n FROM pg_locks WHERE pid = $1 AND NOT granted", [pid]);
        if (r.n > 0) return;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      throw new Error("o rodar nao ficou esperando a trava do concorrente");
    }

    it("o rodar pega a lista, para na trava do card, o concorrente LACRA e solta: a linha e reavaliada depois da trava e fica pula_lacrado (so a semente e o concorrente dao COMMIT; a sessao do rodar nunca)", async () => {
      const admin = await conectar();
      let semente: { grupo: string; produto: string; card: string } | null = null;
      let falha: unknown = null;
      try {
        await admin.query("BEGIN");
        try {
          const grupo = await criaGrupo(admin);
          const p = await criaProduto(admin, { grupo, qtds: [60, 40], proporcao: PROP });
          await admin.query("COMMIT");
          semente = { grupo, produto: p.produto, card: p.card as string };
        } catch (e) {
          await admin.query("ROLLBACK");
          throw e;
        }
        const conc = await conectar();
        await conc.query("BEGIN");
        await conc.query("SELECT pg_advisory_xact_lock(hashtext($1::text))", [`cad:modelo_id:${semente.card}`]);
        await conc.query("UPDATE public.modelos SET lacrado = true, lacrado_em = now(), lacrado_por_nome = 'E2G' WHERE id = $1", [semente.card]);
        const a = await conectar();
        await a.query("BEGIN");
        const pidA = (await um<{ p: number }>(a, "SELECT pg_backend_pid() AS p")).p;
        const ra = a.query("SELECT public._e2_grade_acerto_rodar('sim') AS r");
        ra.catch(() => undefined);
        await esperaBloqueada(admin, pidA);
        await conc.query("COMMIT");
        const r = (await ra).rows[0].r;
        // a lista que o rodar leu no comeco dizia 'acerta'; depois da trava ele releu e viu o lacre
        const pulo = r.pulados.find((x: any) => x.produto_id === semente!.produto);
        expect(pulo?.pulado).toBe("pula_lacrado");
        expect((await a.query("SELECT 1 FROM public.modelo_grades WHERE modelo_id = $1", [semente.card])).rowCount).toBe(0);
        await a.query("ROLLBACK"); // o rodar NUNCA da COMMIT: o acerto das linhas reais da copia nao pode ficar
      } catch (e) {
        falha = e;
      } finally {
        for (const k of abertas.slice(1)) await k.query("ROLLBACK").catch(() => undefined);
        if (semente) {
          const erros: string[] = [];
          for (const q of [
            ["UPDATE public.modelos SET lacrado = false, lacrado_em = NULL, lacrado_por_nome = NULL WHERE id = $1", semente.card],
            ["DELETE FROM public.modelo_grades WHERE modelo_id = $1", semente.card],
            ["DELETE FROM public.produto_acabado_variantes WHERE produto_acabado_id = $1", semente.produto],
            ["DELETE FROM public.produtos_acabados WHERE id = $1", semente.produto],
            ["DELETE FROM public.modelos WHERE id = $1", semente.card],
            ["DELETE FROM public.grupos_produto WHERE id = $1", semente.grupo],
          ] as const) {
            try {
              await admin.query(q[0], [q[1]]);
            } catch (e) {
              erros.push(`${q[0]}: ${(e as Error).message}`);
            }
          }
          const sobra = await um<{ n: number }>(admin, "SELECT (SELECT count(*) FROM public.modelos WHERE id = $1) + (SELECT count(*) FROM public.produtos_acabados WHERE id = $2) + (SELECT count(*) FROM public.grupos_produto WHERE id = $3) AS n", [semente.card, semente.produto, semente.grupo]);
          if (erros.length || Number(sobra.n) !== 0) falha = falha ?? new Error(`limpeza da semente falhou (sobraram ${sobra.n}): ${erros.join(" | ")}`);
        }
      }
      if (falha) throw falha;
    }, 120000);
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
      // m-6: a confirmacao da cadeia E2 SOZINHA nao autoriza apagar o unico registro do acerto
      await c.query("SELECT set_config('app.confirmo_apagar_e2_grade', 'sim', true)");
      const soCadeia = await tenta(c, () => aplicaE2(c, "999760", "drop"));
      expect(soCadeia?.message).toMatch(/confirme na mesma sessao/);
      expect(soCadeia?.message).toContain("confirmo_apagar_bkp_acerto_e2");
      await c.query("SELECT set_config('app.confirmo_apagar_e2_grade', '', true)");
      await c.query("SELECT set_config('app.confirmo_apagar_bkp_acerto_e2', 'sim', true)");
      const com = await tenta(c, () => aplicaE2(c, "999760", "drop"));
      expect(com?.message).toMatch(/funcoes ainda citam a tabela/);
      await c.query("SELECT set_config('app.confirmo_apagar_bkp_acerto_e2', '', true)");
      // _down: as 5 funcoes saem, a tabela e as linhas FICAM
      await aplicaE2(c, "999760", "down");
      for (const sig of SIGS) expect((await um<{ ok: boolean }>(c, "SELECT to_regprocedure($1) IS NOT NULL AS ok", [sig])).ok).toBe(false);
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public._bkp_e2_grade_acerto WHERE aplicado_em IS NOT NULL AND desfeito_em IS NULL")).n).toBe(linhas);
      await aplicaE2(c, "999760", "down"); // idempotente
      // _down_drop: sem a confirmacao recusa; com ela remove a tabela mesmo com linhas
      const sem2 = await tenta(c, () => aplicaE2(c, "999760", "drop"));
      expect(sem2?.message).toMatch(/confirme na mesma sessao/);
      await c.query("SELECT set_config('app.confirmo_apagar_bkp_acerto_e2', 'sim', true)");
      await aplicaE2(c, "999760", "drop");
      await c.query("SELECT set_config('app.confirmo_apagar_bkp_acerto_e2', '', true)");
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
