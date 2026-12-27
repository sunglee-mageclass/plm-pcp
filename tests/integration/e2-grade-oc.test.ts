/**
 * E2 (grade do Produto Acabado/Importado <-> card em mao dupla, Deploy E parte d) - Tarefa 4: OC -> PRODUTO -> CARD (`20261231999740_e2_grade_oc.sql`).
 * ETAPA (i): o Salvar dos itens da OC (`salvar_oc_p_acabado_itens` / `salvar_oc_importado_itens`, as portas que a tela chama) leva a grade do pedido ao produto e, por ele, ao card.
 * As etapas (ii) vincular/Tirar da OC/reabrir custo e (iii) receber/Explosao/corrida acrescentam os seus blocos neste arquivo. Tudo na transacao do teste (BEGIN...ROLLBACK, copia local), com JWT do usuario da Loja Teste.
 */
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { hasDb, withTx, um, ehBancoLocal, comoUsuario, USER_TESTE } from "./db";
import { T, aplicaE2, criaCq, criaGrupo, criaProduto, idaVoltaE2, jwt, marcaCard, md5Fn, outraLoja, tenta, type CardProduto, type Fam } from "./e2-grade-helpers";

const RODA = hasDb && ehBancoLocal();
const J = JSON.stringify;
const PROP = { P: 1, M: 1 };
const g = (total: number) => ({ P: total / 2, M: total / 2 });
const cel = (total: number) => ({ P: { pedida: total / 2, recebida: 0, defeito: 0 }, M: { pedida: total / 2, recebida: 0, defeito: 0 } });

const MD5: Record<string, { antes: string; depois: string }> = {
  "public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)": { antes: "b7965b2e1bc88602b6a0599bb7d590eb", depois: "1b665d371106aaeb574364cb8e8d5397" },
  "public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)": { antes: "bb1b85d5e55e15bf62468f83ef6396c8", depois: "83deb9b5974778bde7aa834317fcb12d" },
  // etapa (ii)
  "public._vincular_oc_p_acabado_core(uuid,uuid)": { antes: "68df0a0954571d756a62f3e3c570893b", depois: "da612d20909589fc28b17a9a3db10e58" },
  "public._vincular_oc_importado_core(uuid,uuid)": { antes: "191ea33250d7de6b3b9fc7610c356af6", depois: "64210d182ed3bd7dd911a8cd37ac7337" },
  "public._reabrir_custo_core(uuid)": { antes: "49246c02994ba431499e1a59e2a7ef5d", depois: "2196c9f51c9a952ac090efb2afdac39b" },
  // T4-p3: reabrir o Lacrado (o ANTES e o functiondef da 470000; o prosrc tem outro md5)
  "public._reabrir_lacrado_core(uuid)": { antes: "f2264de02d78e2f97f0bde818ef93ba2", depois: "1f5ffa44ac136670135e0aabc77716bd" },
};
const NOVAS: Record<string, string> = {
  "public._grade_comprado_item_foto(jsonb,jsonb,jsonb,integer)": "cf597db25b1ef389e88c6a3696430953",
  "public._grade_comprado_oc_para_produto(text,uuid,text,boolean)": "223211bef9699d6afc3d2e229e908a12",
};

const tab = (f: Fam) => (f === "pa" ? "produtos_acabados" : "produtos_importados");
const tabVar = (f: Fam) => (f === "pa" ? "produto_acabado_variantes" : "produto_importado_variantes");
const colVar = (f: Fam) => (f === "pa" ? "produto_acabado_id" : "produto_importado_id");
const tabItem = (f: Fam) => (f === "pa" ? "ocs_p_acabado_itens" : "ocs_importado_itens");
const tabOc = (f: Fam) => (f === "pa" ? "ocs_p_acabado" : "ocs_importado");
const colVu = (f: Fam) => (f === "pa" ? "valor_unitario" : "valor_unitario_m1");

const ida = async (c: Client) => {
  await aplicaE2(c, "999720", "ida");
  await aplicaE2(c, "999730", "ida");
  await aplicaE2(c, "999740", "ida");
};
const marca = async (c: Client, card: string, o: { custoFechado?: boolean; lacrado?: boolean }) => {
  await jwt(c, null);
  await marcaCard(c, card, o);
  await comoUsuario(c);
};

interface Cor { ordem: number; qtd: number; cor?: string | null; peso?: number }
interface Pedido { p: CardProduto; oc: string; item: string; numero: string; grupo: string }

/** o item como a tela o manda (estado completo): grade na proporcao P:M = 1:1, cores como ordem/cor/apelido/qtd */
function itemJson(fam: Fam, id: string | null, produto: string | null, cores: Cor[], grupo: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const gd = Object.fromEntries(cores.filter((x) => x.qtd > 0).map((x) => [String(x.ordem), cel(x.qtd)]));
  return {
    id,
    [colVar(fam)]: produto,
    nome_produto: "E2G item",
    grupo_id: grupo,
    grade_proporcao: PROP,
    grade_detalhe: gd,
    variantes: cores.map((x) => ({ ordem: x.ordem, cor_id: x.cor ?? null, cor_apelido_id: null, peso: x.peso ?? 0, qtd: x.qtd })),
    qtd_total: cores.reduce((a, x) => a + x.qtd, 0),
    [colVu(fam)]: 10,
    desconto_pct: 0,
    ...extra,
  };
}

/** Produto + card com as linhas iguais as do produto, e uma OC (encomendada) com 1 item igual ao produto. Tudo gravado como dono (sem JWT) e devolvido com o JWT do usuario da Loja Teste. */
async function monta(c: Client, fam: Fam, qtds = [60, 40], cores: (string | null)[] = []): Promise<Pedido> {
  await ida(c);
  await comoUsuario(c);
  const grupo = await criaGrupo(c);
  await c.query("SAVEPOINT sp_monta");
  const p = await criaProduto(c, { fam, grupo, qtds, proporcao: PROP });
  for (let i = 0; i < cores.length; i++) if (cores[i]) await c.query(`UPDATE public.${tabVar(fam)} SET cor_id = $1 WHERE ${colVar(fam)} = $2 AND ordem = $3`, [cores[i], p.produto, i]);
  await c.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [p.card, J(qtds.map((q, i) => ({ variante_numero: i, grades: g(q) })))]);
  const numero = `E2G-${randomUUID().slice(0, 6)}`;
  const oc = (await um<{ id: string }>(c, `INSERT INTO public.${tabOc(fam)} (tenant_id, numero, status) VALUES ($1, $2, 'encomendado') RETURNING id`, [T, numero])).id;
  const item = await insereItem(c, fam, oc, 1, p.produto, qtds.map((q, i) => ({ ordem: i, qtd: q, cor: cores[i] ?? null })), grupo);
  await c.query("RELEASE SAVEPOINT sp_monta");
  return { p, oc, item, numero, grupo };
}
async function insereItem(c: Client, fam: Fam, oc: string, ordem: number, produto: string | null, cores: Cor[], grupo: string, status = "encomendado"): Promise<string> {
  const it = itemJson(fam, null, produto, cores, grupo);
  return (
    await um<{ id: string }>(
      c,
      `INSERT INTO public.${tabItem(fam)} (tenant_id, oc_id, ordem, ${colVar(fam)}, nome_produto, grupo_id, grade_proporcao, grade_detalhe, variantes, qtd_total, ${colVu(fam)}, status)
       VALUES ($1, $2, $3, $4, 'E2G item', $5, $6::jsonb, $7::jsonb, $8::jsonb, $9, 10, $10) RETURNING id`,
      [T, oc, ordem, produto, grupo, J(PROP), J(it.grade_detalhe), J(it.variantes), it.qtd_total, status],
    )
  ).id;
}
/** Salvar dos itens pela porta da tela */
const salva = (c: Client, fam: Fam, oc: string, itens: unknown[]): Promise<unknown> =>
  fam === "pa"
    ? c.query("SELECT public.salvar_oc_p_acabado_itens($1::uuid, '{}'::jsonb, $2::jsonb, NULL)", [oc, J(itens)])
    : c.query("SELECT public.salvar_oc_importado_itens($1::uuid, '{}'::jsonb, $2::jsonb, '[]'::jsonb, NULL)", [oc, J(itens)]);
const lePrd = async (c: Client, p: CardProduto) => ({
  r: await um<{ qtd_total: number; grade_proporcao: unknown }>(c, `SELECT qtd_total, grade_proporcao FROM public.${tab(p.fam)} WHERE id = $1`, [p.produto]),
  v: (await c.query(`SELECT ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao FROM public.${tabVar(p.fam)} WHERE ${colVar(p.fam)} = $1 ORDER BY ordem`, [p.produto])).rows as { ordem: number; cor_id: string | null; peso: number; qtd: number; distribuicao: unknown }[],
});
const linhasCard = async (c: Client, card: string) =>
  (await c.query("SELECT variante_numero AS vn, grades FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero", [card])).rows as { vn: number; grades: Record<string, number> }[];
const aud = async (c: Client, produto: string, numero: string) =>
  (await c.query("SELECT user_id, entidade, tabela, descricao, dados FROM public.audit_log WHERE registro_id = $1 AND entidade LIKE 'Produto %' AND descricao = $2 ORDER BY created_at, id", [produto, `Grade espelhada da OC ${numero}`])).rows;
const criaCor = async (c: Client, nome: string): Promise<string> => (await um<{ id: string }>(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `E2G ${nome} ${randomUUID().slice(0, 6)}`])).id;
const chamaFn = async (c: Client, fam: Fam, item: string, inclui = false) =>
  (await um<{ r: { aplicou: boolean; pulou: string | null } }>(c, "SELECT public._grade_comprado_oc_para_produto($1, $2::uuid, 'teste', $3) AS r", [fam, item, inclui])).r;

// ───────────── etapa (ii): vincular / "Tirar da OC" / reabrir o custo ─────────────
const vincula = (c: Client, fam: Fam, oc: string, produto: string | null): Promise<unknown> =>
  c.query(`SELECT public.${fam === "pa" ? "vincular_oc_p_acabado" : "vincular_oc_importado"}($1::uuid, $2::uuid)`, [oc, produto]);
const reabre = async (c: Client, card: string): Promise<{ custo: { em: string | null } }> =>
  (await um<{ r: { custo: { em: string | null } } }>(c, "SELECT public.reabrir_custo($1::uuid) AS r", [card])).r;
const audMotivo = async (c: Client, produto: string, descricao: string) =>
  (await c.query("SELECT user_id, entidade, tabela, descricao, dados FROM public.audit_log WHERE registro_id = $1 AND entidade LIKE 'Produto %' AND descricao = $2 ORDER BY created_at, id", [produto, descricao])).rows;
const custoEm = async (c: Client, card: string) => (await um<{ em: string | null }>(c, "SELECT custo_fechado_em AS em FROM public.modelos WHERE id = $1", [card])).em;
const estadoCard = async (c: Client, card: string) => (await um<{ e: string | null }>(c, "SELECT public._grade_comprado_estado_card($1::uuid) AS e", [card])).e;
/** Produto + card (linhas iguais as do produto) e uma OC encomendada cujo UNICO item e AVULSO (sem produto), com as cores/quantidades dadas: o cenario do "vincular avulso". */
async function montaAvulso(c: Client, fam: Fam, itemCores: Cor[], qtds = [60, 40]): Promise<Pedido> {
  await ida(c);
  await comoUsuario(c);
  const grupo = await criaGrupo(c);
  await c.query("SAVEPOINT sp_monta");
  const p = await criaProduto(c, { fam, grupo, qtds, proporcao: PROP });
  await c.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [p.card, J(qtds.map((q, i) => ({ variante_numero: i, grades: g(q) })))]);
  const numero = `E2G-${randomUUID().slice(0, 6)}`;
  const oc = (await um<{ id: string }>(c, `INSERT INTO public.${tabOc(fam)} (tenant_id, numero, status) VALUES ($1, $2, 'encomendado') RETURNING id`, [T, numero])).id;
  const item = await insereItem(c, fam, oc, 1, null, itemCores, grupo);
  await c.query("RELEASE SAVEPOINT sp_monta");
  return { p, oc, item, numero, grupo };
}
const estadoTudo = async (c: Client, p: CardProduto) => ({ p: await lePrd(c, p), card: await linhasCard(c, p.card!) });

// ───────────── etapa (iii): T4-c5, receber, Explosao, permissao, diferencial ─────────────
type RetReabrir = { custo: { em: string | null }; grade_oc?: Record<string, unknown> };
const reabreFull = async (c: Client, card: string): Promise<RetReabrir> => (await um<{ r: RetReabrir }>(c, "SELECT public.reabrir_custo($1::uuid) AS r", [card])).r;
const imediato = (c: Client) => c.query("SET CONSTRAINTS ALL IMMEDIATE"); // os gatilhos de variantes (Integracao, Lacrado) sao ADIADOS: so rodam no COMMIT; sem isto o teste passaria com erro pendente
const recebe = (c: Client, fam: Fam, oc: string, item: string, itens: unknown[]): Promise<unknown> =>
  fam === "pa"
    ? c.query("SELECT public.receber_item_oc_p_acabado($1::uuid, $2::uuid, '{}'::jsonb, $3::jsonb, NULL)", [oc, item, J(itens)])
    : c.query("SELECT public.receber_item_oc_importado($1::uuid, $2::uuid, '{}'::jsonb, $3::jsonb, '[]'::jsonb, NULL)", [oc, item, J(itens)]);
const cadGrades = async (c: Client, card: string) =>
  (await c.query("SELECT k.variante_numero AS vn, k.grades_planejadas AS gp, k.grades_reais AS gr, k.grade_total_planejada AS tp, k.grade_total_real AS tr FROM public.cad_grades k JOIN public.cad d ON d.id = k.cad_id WHERE d.modelo_id = $1 ORDER BY k.variante_numero", [card])).rows as { vn: number; gp: Record<string, number>; gr: Record<string, number>; tp: number; tr: number }[];
const avisoMotivo = (numero: string) => `Grade da OC ${numero} nao aplicada ao reabrir o custo`;
const mascarado = async (c: Client, fam: Fam, dados: unknown) => (await um<{ r: Record<string, unknown> }>(c, "SELECT public._auditoria_dados_mascarados($1, $2::jsonb, 0) AS r", [tab(fam), J(dados)])).r;

// ───────────── T4-p3: reabrir o LACRADO aplica a grade da OC (reabrir_lacrado) ─────────────
// USER_TESTE e super admin (fura a chave `criacao_planejamento:fechar_lacrado`): nada e concedido (nenhuma linha em user_permissions); o teste confere isso para nao passar no vazio.
type RetLacre = { lacrado: boolean; em: string | null; por_nome: string | null; rev: number; grade_oc?: Record<string, unknown> };
const reabreLacre = async (c: Client, card: string): Promise<RetLacre> => (await um<{ r: RetLacre }>(c, "SELECT public.reabrir_lacrado($1::uuid) AS r", [card])).r;
const lacradoDe = async (c: Client, card: string) => (await um<{ l: boolean }>(c, "SELECT lacrado AS l FROM public.modelos WHERE id = $1", [card])).l;
const avisoLacre = (numero: string) => `Grade da OC ${numero} nao aplicada ao reabrir o lacre`;
const podeFecharLacre = async (c: Client) => (await um<{ ok: boolean }>(c, "SELECT public._pode_editar_preco('criacao_planejamento:fechar_lacrado') AS ok")).ok;

describe.skipIf(!RODA)("e2-grade-oc (999740) - OC -> produto -> card (etapa i: Salvar dos itens)", () => {
  for (const fam of ["pa", "pi"] as const) {
    describe(fam.toUpperCase(), () => {
      it("pedida na proporcao com outro total: produto (qtd por cor, qtd_total) e card acompanham; Auditoria com autor, motivo e chaves da casa; quem nao ve custo continua vendo os numeros", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo)]);
          const d = await lePrd(c, m.p);
          expect(d.v.map((x) => x.qtd)).toEqual([80, 40]);
          expect(d.r.qtd_total).toBe(120);
          expect(await linhasCard(c, m.p.card!)).toEqual([{ vn: 0, grades: g(80) }, { vn: 1, grades: g(40) }]);
          const ev = await aud(c, m.p.produto, m.numero);
          expect(ev).toHaveLength(1);
          expect(ev[0].user_id).toBe(USER_TESTE);
          expect(ev[0].tabela).toBe(tab(fam));
          expect(Object.keys(ev[0].dados)).toEqual(expect.arrayContaining(["Grade v0 P", "Grade v0 M", "qtd_total", "Cores"]));
          expect(ev[0].dados["qtd_total"]).toEqual({ de: 100, para: 120 });
          const mk = (await um<{ r: Record<string, unknown> }>(c, "SELECT public._auditoria_dados_mascarados($1, $2::jsonb, 0) AS r", [tab(fam), J(ev[0].dados)])).r;
          expect(Object.keys(mk)).toEqual(expect.arrayContaining(["Grade v0 P", "qtd_total"]));
        });
      });

      it("fora da proporcao: grade_fora_proporcao e nada gravado (produto, card e item como estavam)", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          const a = await lePrd(c, m.p);
          const ruim = itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo, {
            grade_detalhe: { "0": { P: { pedida: 50, recebida: 0, defeito: 0 }, M: { pedida: 30, recebida: 0, defeito: 0 } }, "1": cel(40) },
          });
          const e = await tenta(c, () => salva(c, fam, m.oc, [ruim]));
          expect(e?.message).toMatch(/grade_fora_proporcao/);
          expect(await lePrd(c, m.p)).toEqual(a);
          expect((await um<{ qtd_total: number }>(c, `SELECT qtd_total FROM public.${tabItem(fam)} WHERE id = $1`, [m.item])).qtd_total).toBe(100);
        });
      });

      it("OC com 2 produtos: mudar o item A nao toca no produto B nem no card dele", async () => {
        await withTx(async (c) => {
          const a = await monta(c, fam);
          const b = await criaProduto(c, { fam, grupo: a.grupo, qtds: [20, 20], proporcao: PROP });
          await c.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [b.card, J([{ variante_numero: 0, grades: g(20) }, { variante_numero: 1, grades: g(20) }])]);
          const itemB = await insereItem(c, fam, a.oc, 2, b.produto, [{ ordem: 0, qtd: 20 }, { ordem: 1, qtd: 20 }], a.grupo);
          const antesB = { p: await lePrd(c, b), card: await linhasCard(c, b.card!) };
          await salva(c, fam, a.oc, [
            itemJson(fam, a.item, a.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], a.grupo),
            itemJson(fam, itemB, b.produto, [{ ordem: 0, qtd: 20 }, { ordem: 1, qtd: 20 }], a.grupo),
          ]);
          expect((await lePrd(c, a.p)).r.qtd_total).toBe(120);
          expect({ p: await lePrd(c, b), card: await linhasCard(c, b.card!) }).toEqual(antesB);
          expect(await aud(c, b.produto, a.numero)).toHaveLength(0);
        });
      });

      it("E-d2: cor acrescentada vira variante (sem SKU novo em modelo_skus) e linha no card; cor trocada troca; cor tirada sai com a linha", async () => {
        await withTx(async (c) => {
          const [ca, cb, cc, cd] = [await criaCor(c, "A"), await criaCor(c, "B"), await criaCor(c, "C"), await criaCor(c, "D")];
          const m = await monta(c, fam, [60, 40], [ca, cb]);
          const skus = async () => (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.modelo_skus WHERE modelo_id = $1", [m.p.card])).n;
          const s0 = await skus();
          // acrescenta a cor 2
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 60, cor: ca }, { ordem: 1, qtd: 40, cor: cb }, { ordem: 2, qtd: 20, cor: cc }], m.grupo)]);
          let d = await lePrd(c, m.p);
          expect(d.v.map((x) => [x.ordem, x.cor_id, x.qtd])).toEqual([[0, ca, 60], [1, cb, 40], [2, cc, 20]]);
          expect(Number(d.v[2].peso)).toBe(0);
          expect(d.v[2].distribuicao).toEqual({});
          expect(d.r.qtd_total).toBe(120);
          expect((await linhasCard(c, m.p.card!)).map((x) => x.vn)).toEqual([0, 1, 2]);
          expect(await skus()).toBe(s0);
          // troca a cor 1 (B -> D), mesma quantidade
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 60, cor: ca }, { ordem: 1, qtd: 40, cor: cd }, { ordem: 2, qtd: 20, cor: cc }], m.grupo)]);
          d = await lePrd(c, m.p);
          expect(d.v.map((x) => x.cor_id)).toEqual([ca, cd, cc]);
          // tira a cor 1 e a 2
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 60, cor: ca }], m.grupo)]);
          d = await lePrd(c, m.p);
          expect(d.v.map((x) => [x.ordem, x.qtd])).toEqual([[0, 60]]);
          expect(d.r.qtd_total).toBe(60);
          expect((await linhasCard(c, m.p.card!)).map((x) => x.vn)).toEqual([0]);
          const ev = await aud(c, m.p.produto, m.numero);
          expect(ev.length).toBeGreaterThanOrEqual(3);
          expect(JSON.stringify(ev.map((x) => x.dados["Cores"]))).toContain("(saiu)");
        });
      });

      it("produto integravel: mudar quantidade passa; mudar cor recusa 42501 integracao_travado: variantes (antes do custo fechado)", async () => {
        await withTx(async (c) => {
          const [ca, cb, cc] = [await criaCor(c, "A"), await criaCor(c, "B"), await criaCor(c, "C")];
          const m = await monta(c, fam, [60, 40], [ca, cb]);
          await jwt(c, null);
          await c.query(
            `INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado, campos, variantes_chaves)
             VALUES ($1, $2, 'integravel', ARRAY['nome'], ARRAY(SELECT DISTINCT public._sku_variante_key(v.cor_id, v.cor_apelido_id) FROM public.${tabVar(fam)} v WHERE v.${colVar(fam)} = $3 ORDER BY 1))`,
            [T, m.p.card, m.p.produto],
          );
          await comoUsuario(c);
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80, cor: ca }, { ordem: 1, qtd: 40, cor: cb }], m.grupo)]);
          expect((await lePrd(c, m.p)).r.qtd_total).toBe(120);
          const trocada = itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80, cor: ca }, { ordem: 1, qtd: 40, cor: cc }], m.grupo);
          const e = await tenta(c, () => salva(c, fam, m.oc, [trocada]));
          expect(e?.code).toBe("42501");
          expect(e?.message).toMatch(/integracao_travado: variantes/);
          // com o custo fechado a recusa de cor continua vindo primeiro (M-4)
          await marca(c, m.p.card!, { custoFechado: true });
          const e2 = await tenta(c, () => salva(c, fam, m.oc, [trocada]));
          expect(e2?.message).toMatch(/integracao_travado: variantes/);
        });
      });

      it("produto lacrado: mudar a pedida recusa lacrado_pedido_travado (como antes)", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await marca(c, m.p.card!, { lacrado: true });
          const e = await tenta(c, () => salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo)]));
          expect(e?.message).toMatch(/lacrado_pedido_travado/);
        });
      });

      it("E-d3 custo fechado: a OC salva, produto e card ficam intactos e o retorno e pulou = custo_fechado", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await marca(c, m.p.card!, { custoFechado: true });
          const a = { p: await lePrd(c, m.p), card: await linhasCard(c, m.p.card!) };
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo)]);
          expect((await um<{ qtd_total: number }>(c, `SELECT qtd_total FROM public.${tabItem(fam)} WHERE id = $1`, [m.item])).qtd_total).toBe(120);
          expect({ p: await lePrd(c, m.p), card: await linhasCard(c, m.p.card!) }).toEqual(a);
          expect(await aud(c, m.p.produto, m.numero)).toHaveLength(0);
          expect(await chamaFn(c, fam, m.item)).toEqual({ aplicou: false, pulou: "custo_fechado" });
        });
      });

      it("pulou: sem_produto, recebido (so com _inclui_recebido aplica) e item sem cores nao grava", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          const avulso = await insereItem(c, fam, m.oc, 2, null, [{ ordem: 0, qtd: 10 }], m.grupo);
          expect(await chamaFn(c, fam, avulso)).toEqual({ aplicou: false, pulou: "sem_produto" });
          await jwt(c, null);
          await c.query(`UPDATE public.${tabItem(fam)} SET status = 'recebido', grade_detalhe = $2::jsonb, variantes = $3::jsonb, qtd_total = 120 WHERE id = $1`, [m.item, J({ "0": cel(80), "1": cel(40) }), J([{ ordem: 0, cor_id: null, cor_apelido_id: null, peso: 0, qtd: 80 }, { ordem: 1, cor_id: null, cor_apelido_id: null, peso: 0, qtd: 40 }])]);
          await comoUsuario(c);
          const a = await lePrd(c, m.p);
          expect(await chamaFn(c, fam, m.item)).toEqual({ aplicou: false, pulou: "recebido" });
          expect(await lePrd(c, m.p)).toEqual(a);
          expect(await chamaFn(c, fam, m.item, true)).toEqual({ aplicou: true, pulou: null });
          expect((await lePrd(c, m.p)).v.map((x) => x.qtd)).toEqual([80, 40]);
          // item sem nenhuma cor: nao ha grade a espelhar (nao apaga as cores do produto)
          const vazio = await insereItem(c, fam, m.oc, 3, null, [], m.grupo);
          await jwt(c, null);
          await c.query(`UPDATE public.${tabItem(fam)} SET ${colVar(fam)} = NULL WHERE id = $1`, [m.item]);
          await c.query(`UPDATE public.${tabItem(fam)} SET ${colVar(fam)} = $2 WHERE id = $1`, [vazio, m.p.produto]);
          await comoUsuario(c);
          const b = await lePrd(c, m.p);
          expect(await chamaFn(c, fam, vazio)).toEqual({ aplicou: false, pulou: null });
          expect(await lePrd(c, m.p)).toEqual(b);
        });
      });

      it("item NAO tocado com divergencia antiga: o Salvar da OC (so o valor mudou) nao mexe no produto nem no card", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await jwt(c, null);
          await c.query(`UPDATE public.${tabVar(fam)} SET qtd = 66 WHERE ${colVar(fam)} = $1 AND ordem = 0`, [m.p.produto]);
          await comoUsuario(c);
          const a = { p: await lePrd(c, m.p), card: await linhasCard(c, m.p.card!) };
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 60 }, { ordem: 1, qtd: 40 }], m.grupo, { [colVu(fam)]: 25 })]);
          expect({ p: await lePrd(c, m.p), card: await linhasCard(c, m.p.card!) }).toEqual(a);
          expect(await aud(c, m.p.produto, m.numero)).toHaveLength(0);
        });
      });

      it("item novo digitado COM produto conta como tocado; item sem produto salva como sempre", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          const b = await criaProduto(c, { fam, grupo: m.grupo, qtds: [20, 20], proporcao: PROP });
          await c.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [b.card, J([{ variante_numero: 0, grades: g(20) }, { variante_numero: 1, grades: g(20) }])]);
          await salva(c, fam, m.oc, [
            itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 60 }, { ordem: 1, qtd: 40 }], m.grupo),
            itemJson(fam, null, b.produto, [{ ordem: 0, qtd: 40 }, { ordem: 1, qtd: 20 }], m.grupo),
            itemJson(fam, null, null, [{ ordem: 0, qtd: 10 }], m.grupo),
          ]);
          expect((await lePrd(c, b)).v.map((x) => x.qtd)).toEqual([40, 20]);
          expect((await lePrd(c, b)).r.qtd_total).toBe(60);
          expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${tabItem(fam)} WHERE oc_id = $1`, [m.oc])).n).toBe(3);
        });
      });

      it("T4-s1 grade REAL (controle de qualidade confirmado, item nao recebido): o Salvar da OC nao grava nada (pulou = real); so a reabertura do custo (_inclui_recebido) aplica", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await jwt(c, null);
          await criaCq(c, m.p.card!, "confirmado");
          await comoUsuario(c);
          const a = { p: await lePrd(c, m.p), card: await linhasCard(c, m.p.card!) };
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo)]);
          expect((await um<{ qtd_total: number }>(c, `SELECT qtd_total FROM public.${tabItem(fam)} WHERE id = $1`, [m.item])).qtd_total).toBe(120);
          expect({ p: await lePrd(c, m.p), card: await linhasCard(c, m.p.card!) }).toEqual(a);
          expect(await aud(c, m.p.produto, m.numero)).toHaveLength(0);
          expect(await chamaFn(c, fam, m.item)).toEqual({ aplicou: false, pulou: "real" });
          expect(await chamaFn(c, fam, m.item, true)).toEqual({ aplicou: true, pulou: null });
          expect((await lePrd(c, m.p)).v.map((x) => x.qtd)).toEqual([80, 40]);
        });
      });

      it("T4-s2 cor ou apelido de OUTRA loja no pedido: P0001 loja_diferente e nada gravado", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          const o = await outraLoja(c);
          const corFora = (await um<{ id: string }>(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id", [o.tenant, `E2G fora ${randomUUID().slice(0, 6)}`])).id;
          const apFora = (await um<{ id: string }>(c, "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, $2, $3, 'claro') RETURNING id", [o.tenant, `E2G ap ${randomUUID().slice(0, 6)}`, corFora])).id;
          const a = { p: await lePrd(c, m.p), card: await linhasCard(c, m.p.card!) };
          const comCor = itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80, cor: corFora }, { ordem: 1, qtd: 40 }], m.grupo);
          const e1 = await tenta(c, () => salva(c, fam, m.oc, [comCor]));
          expect(e1?.message).toMatch(/loja_diferente/);
          const comAp = itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo);
          (comAp.variantes as Record<string, unknown>[])[0].cor_apelido_id = apFora;
          const e2 = await tenta(c, () => salva(c, fam, m.oc, [comAp]));
          expect(e2?.message).toMatch(/loja_diferente/);
          expect({ p: await lePrd(c, m.p), card: await linhasCard(c, m.p.card!) }).toEqual(a);
        });
      });

      it("T4-s3 grupo do pedido diferente do grupo do produto: grade_grupo_diferente e nada gravado", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          const outro = await criaGrupo(c, true);
          const a = { p: await lePrd(c, m.p), card: await linhasCard(c, m.p.card!) };
          const e = await tenta(c, () => salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], outro)]));
          expect(e?.message).toMatch(/grade_grupo_diferente/);
          expect({ p: await lePrd(c, m.p), card: await linhasCard(c, m.p.card!) }).toEqual(a);
        });
      });

      it("T4-s4 total do pedido diferente da soma da pedida (inclusive total 0 com pedida, que o Salvar da OC deixa passar): grade_total_invalido e nada gravado", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          const a = { p: await lePrd(c, m.p), card: await linhasCard(c, m.p.card!) };
          const zero = itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo, { qtd_total: 0 });
          const e = await tenta(c, () => salva(c, fam, m.oc, [zero]));
          expect(e?.message).toMatch(/grade_total_invalido/);
          expect({ p: await lePrd(c, m.p), card: await linhasCard(c, m.p.card!) }).toEqual(a);
          // item guardado com total que nao fecha com a soma: a funcao recusa
          await jwt(c, null);
          await c.query(`UPDATE public.${tabItem(fam)} SET qtd_total = 999 WHERE id = $1`, [m.item]);
          await comoUsuario(c);
          const e2 = await tenta(c, async () => c.query("SELECT public._grade_comprado_oc_para_produto($1, $2::uuid, 'teste', false)", [fam, m.item]));
          expect(e2?.message).toMatch(/grade_total_invalido/);
        });
      });

      // ───────── etapa (ii) ─────────
      it("(ii) vincular avulso NA proporcao: o produto e o card recebem a grade do pedido, com 1 evento (autor, motivo, chaves da casa)", async () => {
        await withTx(async (c) => {
          const m = await montaAvulso(c, fam, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }]);
          await vincula(c, fam, m.oc, m.p.produto);
          expect((await um<{ p: string | null }>(c, `SELECT ${colVar(fam)} AS p FROM public.${tabItem(fam)} WHERE id = $1`, [m.item])).p).toBe(m.p.produto);
          const d = await lePrd(c, m.p);
          expect(d.v.map((x) => x.qtd)).toEqual([80, 40]);
          expect(d.r.qtd_total).toBe(120);
          expect(await linhasCard(c, m.p.card!)).toEqual([{ vn: 0, grades: g(80) }, { vn: 1, grades: g(40) }]);
          const ev = await aud(c, m.p.produto, m.numero);
          expect(ev).toHaveLength(1);
          expect(ev[0].user_id).toBe(USER_TESTE);
          expect(Object.keys(ev[0].dados)).toEqual(expect.arrayContaining(["Grade v0 P", "qtd_total"]));
        });
      });

      it("(ii) vincular avulso FORA da proporcao: recusa o vinculo (grade_fora_proporcao); item, produto e card como estavam", async () => {
        await withTx(async (c) => {
          const m = await montaAvulso(c, fam, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }]);
          await jwt(c, null);
          await c.query(`UPDATE public.${tabItem(fam)} SET grade_detalhe = $2::jsonb WHERE id = $1`, [m.item, J({ "0": { P: { pedida: 50, recebida: 0, defeito: 0 }, M: { pedida: 30, recebida: 0, defeito: 0 } }, "1": cel(40) })]);
          await comoUsuario(c);
          const a = await estadoTudo(c, m.p);
          const e = await tenta(c, () => vincula(c, fam, m.oc, m.p.produto));
          expect(e?.message).toMatch(/grade_fora_proporcao/);
          expect((await um<{ p: string | null }>(c, `SELECT ${colVar(fam)} AS p FROM public.${tabItem(fam)} WHERE id = $1`, [m.item])).p).toBeNull();
          expect(await estadoTudo(c, m.p)).toEqual(a);
          expect(await aud(c, m.p.produto, m.numero)).toHaveLength(0);
        });
      });

      it("(ii) vincular avulso com o custo FECHADO: vincula sem aplicar (produto e card intactos, 0 eventos); item sem cores tambem vincula sem aplicar", async () => {
        await withTx(async (c) => {
          const m = await montaAvulso(c, fam, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }]);
          await marca(c, m.p.card!, { custoFechado: true });
          const a = await estadoTudo(c, m.p);
          await vincula(c, fam, m.oc, m.p.produto);
          expect((await um<{ p: string | null }>(c, `SELECT ${colVar(fam)} AS p FROM public.${tabItem(fam)} WHERE id = $1`, [m.item])).p).toBe(m.p.produto);
          expect(await estadoTudo(c, m.p)).toEqual(a);
          expect(await aud(c, m.p.produto, m.numero)).toHaveLength(0);
          // o item sem nenhuma cor (legado) tambem so vincula
          const v = await montaAvulso(c, fam, []);
          const b = await estadoTudo(c, v.p);
          await vincula(c, fam, v.oc, v.p.produto);
          expect(await estadoTudo(c, v.p)).toEqual(b);
        });
      });

      it("(ii) 'Tirar da OC': desvincular (OC de 1 item) e tirar o item pelo Salvar deixam o produto LIVRE com a grade que tinha, sem evento novo", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo)]);
          expect(await estadoCard(c, m.p.card!)).toBe("oc");
          const a = await estadoTudo(c, m.p);
          const n0 = (await aud(c, m.p.produto, m.numero)).length;
          await vincula(c, fam, m.oc, null);
          expect(await estadoCard(c, m.p.card!)).toBe("livre");
          expect(await estadoTudo(c, m.p)).toEqual(a);
          expect((await aud(c, m.p.produto, m.numero)).length).toBe(n0);
          // pelo Salvar: OC com 2 itens, o item do produto sai do pedido
          const m2 = await monta(c, fam);
          const b = await criaProduto(c, { fam, grupo: m2.grupo, qtds: [20, 20], proporcao: PROP });
          await c.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [b.card, J([{ variante_numero: 0, grades: g(20) }, { variante_numero: 1, grades: g(20) }])]);
          const itemB = await insereItem(c, fam, m2.oc, 2, b.produto, [{ ordem: 0, qtd: 20 }, { ordem: 1, qtd: 20 }], m2.grupo);
          const a2 = await estadoTudo(c, m2.p);
          await salva(c, fam, m2.oc, [itemJson(fam, itemB, b.produto, [{ ordem: 0, qtd: 20 }, { ordem: 1, qtd: 20 }], m2.grupo)]);
          expect(await estadoCard(c, m2.p.card!)).toBe("livre");
          expect(await estadoTudo(c, m2.p)).toEqual(a2);
        });
      });

      it("(ii) reabrir_custo de card com OC: o custo abre e o produto e o card recebem a grade da OC (a OC salva com o custo fechado nao tinha chegado), com evento na Auditoria visivel a quem nao ve custo", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await marca(c, m.p.card!, { custoFechado: true });
          const a = await estadoTudo(c, m.p);
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo)]);
          expect(await estadoTudo(c, m.p)).toEqual(a);
          expect(await custoEm(c, m.p.card!)).not.toBeNull();
          const r = await reabre(c, m.p.card!);
          expect(r.custo.em).toBeNull();
          expect(await custoEm(c, m.p.card!)).toBeNull();
          const d = await lePrd(c, m.p);
          expect(d.v.map((x) => x.qtd)).toEqual([80, 40]);
          expect(d.r.qtd_total).toBe(120);
          expect(await linhasCard(c, m.p.card!)).toEqual([{ vn: 0, grades: g(80) }, { vn: 1, grades: g(40) }]);
          const ev = await audMotivo(c, m.p.produto, `Grade espelhada da OC ${m.numero} (custo reaberto)`);
          expect(ev).toHaveLength(1);
          expect(ev[0].user_id).toBe(USER_TESTE);
          const mk = (await um<{ r: Record<string, unknown> }>(c, "SELECT public._auditoria_dados_mascarados($1, $2::jsonb, 0) AS r", [tab(fam), J(ev[0].dados)])).r;
          expect(Object.keys(mk)).toEqual(expect.arrayContaining(["Grade v0 P", "qtd_total"]));
          // reabrir de novo (custo ja aberto): nada muda e nenhum evento novo
          await reabre(c, m.p.card!);
          expect((await audMotivo(c, m.p.produto, `Grade espelhada da OC ${m.numero} (custo reaberto)`)).length).toBe(1);
        });
      });

      it("(ii) reabrir_custo SEM OC e igual a antes: custo abre, produto e card intactos, 0 eventos; mesmo resultado sob o texto de ANTES (_down) e o de DEPOIS", async () => {
        await withTx(async (c) => {
          await ida(c);
          await comoUsuario(c);
          const grupo = await criaGrupo(c);
          await c.query("SAVEPOINT sp_monta");
          const p = await criaProduto(c, { fam, grupo, qtds: [60, 40], proporcao: PROP });
          await c.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [p.card, J([{ variante_numero: 0, grades: g(60) }, { variante_numero: 1, grades: g(40) }])]);
          await c.query("RELEASE SAVEPOINT sp_monta");
          await marca(c, p.card!, { custoFechado: true });
          const antes = await estadoTudo(c, p);
          const roda = async () => {
            await c.query("SAVEPOINT sp_dif");
            const r = await reabre(c, p.card!);
            const out = { r, custo: await custoEm(c, p.card!), e: await estadoTudo(c, p), ev: (await c.query("SELECT count(*)::int AS n FROM public.audit_log WHERE registro_id = $1 AND descricao LIKE 'Grade espelhada%'", [p.produto])).rows[0].n };
            await c.query("ROLLBACK TO SAVEPOINT sp_dif");
            return out;
          };
          const depois = await roda();
          expect(depois.custo).toBeNull();
          expect(depois.e).toEqual(antes);
          expect(depois.ev).toBe(0);
          await jwt(c, null);
          await aplicaE2(c, "999740", "down");
          expect(await md5Fn(c, "public._reabrir_custo_core(uuid)")).toBe(MD5["public._reabrir_custo_core(uuid)"].antes);
          await comoUsuario(c);
          expect(await roda()).toEqual(depois);
        });
      });

      it("(ii) item RECEBIDO + reabrir_custo: aplica a pedida no planejado (produto e card) e a grade REAL do CAD fica intacta", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await jwt(c, null);
          const cad = await criaCq(c, m.p.card!, "pendente");
          await c.query("INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, 0, $2::jsonb, '{\"P\": 1, \"M\": 2}'::jsonb, 60, 3)", [cad, J(g(60))]);
          await c.query(`UPDATE public.${tabItem(fam)} SET status = 'recebido', grade_detalhe = $2::jsonb, variantes = $3::jsonb, qtd_total = 120 WHERE id = $1`, [
            m.item, J({ "0": cel(80), "1": cel(40) }), J([{ ordem: 0, cor_id: null, cor_apelido_id: null, peso: 0, qtd: 80 }, { ordem: 1, cor_id: null, cor_apelido_id: null, peso: 0, qtd: 40 }]),
          ]);
          await marca(c, m.p.card!, { custoFechado: true });
          await comoUsuario(c);
          expect(await estadoCard(c, m.p.card!)).toBe("real");
          const real = async () => (await c.query("SELECT variante_numero AS vn, grades_reais AS gr, grade_total_real AS tr FROM public.cad_grades WHERE cad_id = $1 ORDER BY variante_numero", [cad])).rows;
          const r0 = await real();
          await reabre(c, m.p.card!);
          expect(await custoEm(c, m.p.card!)).toBeNull();
          const d = await lePrd(c, m.p);
          expect(d.v.map((x) => x.qtd)).toEqual([80, 40]);
          expect(d.r.qtd_total).toBe(120);
          expect(await linhasCard(c, m.p.card!)).toEqual([{ vn: 0, grades: g(80) }, { vn: 1, grades: g(40) }]);
          expect(await real()).toEqual(r0);
          expect(await audMotivo(c, m.p.produto, `Grade espelhada da OC ${m.numero} (custo reaberto)`)).toHaveLength(1);
        });
      });

      // ───────────── etapa (iii) ─────────────
      it("(iii) T4-c5 fora da proporcao (legado): reabrir_custo NAO falha; o custo abre, produto e card intactos, grade_oc.motivo e 1 aviso na Auditoria com o autor, visivel a quem nao ve custo", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await jwt(c, null);
          await c.query(`UPDATE public.${tabItem(fam)} SET grade_detalhe = $2::jsonb, qtd_total = 120 WHERE id = $1`, [m.item, J({ "0": { P: { pedida: 50, recebida: 0, defeito: 0 }, M: { pedida: 30, recebida: 0, defeito: 0 } }, "1": cel(40) })]);
          await marca(c, m.p.card!, { custoFechado: true });
          const a = await estadoTudo(c, m.p);
          const r = await reabreFull(c, m.p.card!);
          await imediato(c);
          expect(r.custo.em).toBeNull();
          expect(await custoEm(c, m.p.card!)).toBeNull();
          expect(r.grade_oc).toEqual({ aplicou: false, motivo: "grade_fora_proporcao" });
          expect(await estadoTudo(c, m.p)).toEqual(a);
          expect(await audMotivo(c, m.p.produto, `Grade espelhada da OC ${m.numero} (custo reaberto)`)).toHaveLength(0);
          const ev = await audMotivo(c, m.p.produto, avisoMotivo(m.numero));
          expect(ev).toHaveLength(1);
          expect(ev[0].user_id).toBe(USER_TESTE);
          expect(JSON.stringify(await mascarado(c, fam, ev[0].dados))).toContain("grade_fora_proporcao");
        });
      });

      it("(iii) T4-c5 cor travada pela Integracao: reabrir_custo NAO falha (motivo integracao_travado); produto e card intactos; o gatilho adiado nao reclama; 1 aviso", async () => {
        await withTx(async (c) => {
          const [ca, cb, cc] = [await criaCor(c, "A"), await criaCor(c, "B"), await criaCor(c, "C")];
          const m = await monta(c, fam, [60, 40], [ca, cb]);
          await jwt(c, null);
          await c.query(
            `INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado, campos, variantes_chaves)
             VALUES ($1, $2, 'integravel', ARRAY['nome'], ARRAY(SELECT DISTINCT public._sku_variante_key(v.cor_id, v.cor_apelido_id) FROM public.${tabVar(fam)} v WHERE v.${colVar(fam)} = $3 ORDER BY 1))`,
            [T, m.p.card, m.p.produto],
          );
          await c.query(`UPDATE public.${tabItem(fam)} SET variantes = $2::jsonb WHERE id = $1`, [m.item, J([{ ordem: 0, cor_id: ca, cor_apelido_id: null, peso: 0, qtd: 60 }, { ordem: 1, cor_id: cc, cor_apelido_id: null, peso: 0, qtd: 40 }])]);
          await marca(c, m.p.card!, { custoFechado: true });
          const a = await estadoTudo(c, m.p);
          const r = await reabreFull(c, m.p.card!);
          await imediato(c);
          expect(await custoEm(c, m.p.card!)).toBeNull();
          expect(r.grade_oc).toEqual({ aplicou: false, motivo: "integracao_travado" });
          expect(await estadoTudo(c, m.p)).toEqual(a);
          expect(await audMotivo(c, m.p.produto, avisoMotivo(m.numero))).toHaveLength(1);
        });
      });

      it("(iii) T4-c5 card LACRADO: reabrir_custo pula o espelho (grade_oc.pulou = lacrado), sem erro e sem evento; o custo abre; produto e card intactos", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await marca(c, m.p.card!, { custoFechado: true });
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo)]); // com o custo fechado a OC salva e a grade nao chega
          await marca(c, m.p.card!, { lacrado: true });
          const a = await estadoTudo(c, m.p);
          const r = await reabreFull(c, m.p.card!);
          await imediato(c);
          expect(await custoEm(c, m.p.card!)).toBeNull();
          expect(r.grade_oc).toEqual({ aplicou: false, pulou: "lacrado" });
          expect(await estadoTudo(c, m.p)).toEqual(a);
          expect(await audMotivo(c, m.p.produto, `Grade espelhada da OC ${m.numero} (custo reaberto)`)).toHaveLength(0);
          expect(await audMotivo(c, m.p.produto, avisoMotivo(m.numero))).toHaveLength(0);
        });
      });

      it("(iii) T4-c5 erro que NAO e recusa de negocio SOBE: item de outra loja (42501 grade_comprado_sem_posse) derruba o reabrir e o custo segue fechado", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          const o = await outraLoja(c);
          await jwt(c, null);
          await c.query("SET LOCAL session_replication_role = 'replica'");
          await c.query(`UPDATE public.${tabItem(fam)} SET tenant_id = $2 WHERE id = $1`, [m.item, o.tenant]);
          await c.query("SET LOCAL session_replication_role = 'origin'");
          await marca(c, m.p.card!, { custoFechado: true });
          const e = await tenta(c, () => reabre(c, m.p.card!));
          expect(e?.code).toBe("42501");
          expect(e?.message).toMatch(/grade_comprado_sem_posse/);
          expect(await custoEm(c, m.p.card!)).not.toBeNull();
        });
      });

      it("(iii) receber_item_oc com a pedida mudada no mesmo ato: a grade da OC chega ao produto e ao card ANTES de receber (planejada = pedida nova) e a real nasce como sempre (recebida - defeito)", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          const gd = { "0": { P: { pedida: 40, recebida: 39, defeito: 1 }, M: { pedida: 40, recebida: 40, defeito: 0 } }, "1": cel(40) };
          await recebe(c, fam, m.oc, m.item, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo, { grade_detalhe: gd })]);
          expect((await um<{ s: string }>(c, `SELECT status AS s FROM public.${tabItem(fam)} WHERE id = $1`, [m.item])).s).toBe("recebido");
          const d = await lePrd(c, m.p);
          expect(d.v.map((x) => x.qtd)).toEqual([80, 40]);
          expect(d.r.qtd_total).toBe(120);
          expect(await linhasCard(c, m.p.card!)).toEqual([{ vn: 0, grades: g(80) }, { vn: 1, grades: g(40) }]);
          const k = await cadGrades(c, m.p.card!);
          expect(k.map((x) => [x.vn, x.gp, x.gr, x.tp, x.tr])).toEqual([[0, { P: 40, M: 40 }, { P: 38, M: 40 }, 80, 78], [1, { P: 20, M: 20 }, { P: 0, M: 0 }, 40, 0]]);
          expect(await aud(c, m.p.produto, m.numero)).toHaveLength(1);
        });
      });

      it("(iii) Explosao: Explosao NAO enviada e produto nao recebido acompanha a OC (planejada e real provisoria); ENVIADA ao PCP fica como esta (produto e card mudam)", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await jwt(c, null);
          const cad = await criaCq(c, m.p.card!, "pendente");
          for (const [i, q] of [[0, 60], [1, 40]]) await c.query("INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, $2, $3::jsonb, $3::jsonb, $4, $4)", [cad, i, J(g(q)), q]);
          await comoUsuario(c);
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo)]);
          expect((await cadGrades(c, m.p.card!)).map((x) => [x.vn, x.gp, x.gr, x.tp, x.tr])).toEqual([[0, g(80), g(80), 80, 80], [1, g(40), g(40), 40, 40]]);
          // Explosao ENVIADA ao PCP (E-d5): produto e card mudam, a Explosao fica como esta
          await jwt(c, null);
          await c.query("UPDATE public.cad SET enviado_corte = true WHERE id = $1", [cad]);
          await comoUsuario(c);
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 100 }, { ordem: 1, qtd: 40 }], m.grupo)]);
          expect((await lePrd(c, m.p)).v.map((x) => x.qtd)).toEqual([100, 40]);
          expect(await linhasCard(c, m.p.card!)).toEqual([{ vn: 0, grades: g(100) }, { vn: 1, grades: g(40) }]);
          expect((await cadGrades(c, m.p.card!)).map((x) => [x.vn, x.gp, x.gr, x.tp, x.tr])).toEqual([[0, g(80), g(80), 80, 80], [1, g(40), g(40), 40, 40]]);
        });
      });

      it("(iii) usuario com a pagina da OC e SEM a do produto: o Salvar da OC espelha no produto e no card (funcoes DEFINER); o Salvar do produto, nao", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          const paginasDe = async (fn: string) => {
            const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE proname = $1 ORDER BY oid LIMIT 1", [fn])).s;
            const mt = /_seg_exige_pagina\(([^)]*)\)/.exec(src);
            return mt ? (mt[1].match(/'([^']+)'/g) ?? []).map((x) => x.slice(1, -1)) : [];
          };
          const pOc = await paginasDe(fam === "pa" ? "salvar_oc_p_acabado_itens" : "salvar_oc_importado_itens");
          const pPr = await paginasDe(fam === "pa" ? "salvar_produto_acabado" : "salvar_produto_importado");
          expect(pOc.length).toBeGreaterThan(0);
          expect(pPr.length).toBeGreaterThan(0);
          await jwt(c, null);
          await c.query("DELETE FROM public.user_roles WHERE user_id = $1", [USER_TESTE]);
          await c.query("DELETE FROM public.user_permissions WHERE user_id = $1", [USER_TESTE]);
          for (const pg of pOc.filter((x) => !pPr.includes(x))) await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [USER_TESTE, T, pg]);
          await comoUsuario(c);
          // nao e vacuo: o usuario NAO edita a(s) pagina(s) do produto e edita a da OC
          for (const pg of pPr) expect((await um<{ ok: boolean }>(c, "SELECT public.user_can_edit($1) AS ok", [pg])).ok, `produto: ${pg}`).toBe(false);
          expect((await um<{ ok: boolean }>(c, "SELECT public.user_can_edit($1) AS ok", [pOc.filter((x) => !pPr.includes(x))[0]])).ok).toBe(true);
          const e = await tenta(c, () => c.query(fam === "pa" ? "SELECT public.salvar_produto_acabado($1::uuid, '{}'::jsonb, '[]'::jsonb)" : "SELECT public.salvar_produto_importado($1::uuid, '{}'::jsonb, '[]'::jsonb, '[]'::jsonb)", [m.p.produto]));
          expect(e?.code).toBe("42501");
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo)]);
          expect((await lePrd(c, m.p)).v.map((x) => x.qtd)).toEqual([80, 40]);
          expect(await linhasCard(c, m.p.card!)).toEqual([{ vn: 0, grades: g(80) }, { vn: 1, grades: g(40) }]);
        });
      });

      it("(iii) Salvar da OC de item SEM produto e igual a antes: mesmo retorno, mesmas linhas e mesmos eventos sob o texto de ANTES (_down) e o de DEPOIS", async () => {
        await withTx(async (c) => {
          await ida(c);
          await comoUsuario(c);
          const grupo = await criaGrupo(c);
          const numero = `E2G-${randomUUID().slice(0, 6)}`;
          const oc = (await um<{ id: string }>(c, `INSERT INTO public.${tabOc(fam)} (tenant_id, numero, status) VALUES ($1, $2, 'encomendado') RETURNING id`, [T, numero])).id;
          const item = await insereItem(c, fam, oc, 1, null, [{ ordem: 0, qtd: 60 }, { ordem: 1, qtd: 40 }], grupo);
          const novo = itemJson(fam, item, null, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], grupo);
          const extra = itemJson(fam, null, null, [{ ordem: 0, qtd: 10 }], grupo);
          const roda = async () => {
            await c.query("SAVEPOINT sp_dif");
            const r = await salva(c, fam, oc, [novo, extra]);
            const out = {
              r: (r as { rows: unknown[] }).rows,
              itens: (await c.query(`SELECT to_jsonb(i) - 'id' - 'created_at' - 'updated_at' AS j FROM public.${tabItem(fam)} i WHERE oc_id = $1 ORDER BY ordem`, [oc])).rows,
              oc: (await c.query(`SELECT to_jsonb(o) - 'updated_at' AS j FROM public.${tabOc(fam)} o WHERE id = $1`, [oc])).rows,
              ev: (await c.query("SELECT descricao, entidade, tabela FROM public.audit_log WHERE registro_id = $1 OR registro_id IN (SELECT id FROM public." + tabItem(fam) + " WHERE oc_id = $1) ORDER BY descricao, entidade, tabela", [oc])).rows,
            };
            await c.query("ROLLBACK TO SAVEPOINT sp_dif");
            return out;
          };
          const depois = await roda();
          expect(depois.itens).toHaveLength(2);
          await jwt(c, null);
          await aplicaE2(c, "999740", "down");
          expect(await md5Fn(c, `public._salvar_oc_${fam === "pa" ? "p_acabado" : "importado"}_itens_core(${fam === "pa" ? "uuid,jsonb,jsonb,integer" : "uuid,jsonb,jsonb,jsonb,integer"})`)).toBe(
            Object.entries(MD5).find(([k]) => k.includes(fam === "pa" ? "_salvar_oc_p_acabado_itens_core" : "_salvar_oc_importado_itens_core"))![1].antes,
          );
          await comoUsuario(c);
          expect(await roda()).toEqual(depois);
        });
      });

      // ───────── rodada de correcao 1 / T4-c4b (I-1): a OC NUNCA muda o peso de cor que o produto ja tem ─────────
      it("T4-c4b peso: item com peso diferente para cor que o produto JA tem nao muda o peso do produto (so o peso; e junto com a quantidade); sem evento so por peso", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await jwt(c, null);
          await c.query(`UPDATE public.${tabVar(fam)} SET peso = 2 WHERE ${colVar(fam)} = $1`, [m.p.produto]);
          await comoUsuario(c);
          const pesos = async () => (await lePrd(c, m.p)).v.map((x) => Number(x.peso));
          expect(await pesos()).toEqual([2, 2]);
          // so o peso muda no item (2 -> 3, 5): o item conta como tocado, o produto fica como esta e nao ha evento
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 60, peso: 3 }, { ordem: 1, qtd: 40, peso: 5 }], m.grupo)]);
          expect(await pesos()).toEqual([2, 2]);
          expect(await aud(c, m.p.produto, m.numero)).toHaveLength(0);
          // peso e quantidade juntos: a quantidade chega, o peso continua o do produto, e o evento nao traz Pesos (nenhuma cor nova)
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80, peso: 9 }, { ordem: 1, qtd: 40, peso: 0 }], m.grupo)]);
          const d = await lePrd(c, m.p);
          expect(d.v.map((x) => [x.qtd, Number(x.peso)])).toEqual([[80, 2], [40, 2]]);
          const ev = await aud(c, m.p.produto, m.numero);
          expect(ev).toHaveLength(1);
          expect(Object.keys(ev[0].dados)).not.toContain("Pesos");
          // idem pela funcao, com a chave de peso presente
          expect((await chamaFn(c, fam, m.item)).aplicou).toBe(false);
          expect(await pesos()).toEqual([2, 2]);
        });
      });

      it("T4-c4b peso: cor NOVA nasce com o peso do item (ou 0) e o evento traz a chave de texto Pesos (nome da cor da loja); quem nao ve custo continua vendo a chave", async () => {
        await withTx(async (c) => {
          const [ca, cb, cc, cd] = [await criaCor(c, "A"), await criaCor(c, "B"), await criaCor(c, "C"), await criaCor(c, "D")];
          const m = await monta(c, fam, [60, 40], [ca, cb]);
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 60, cor: ca, peso: 7 }, { ordem: 1, qtd: 40, cor: cb }, { ordem: 2, qtd: 20, cor: cc, peso: 1.5 }, { ordem: 3, qtd: 20, cor: cd }], m.grupo)]);
          const d = await lePrd(c, m.p);
          expect(d.v.map((x) => [x.ordem, Number(x.peso), x.qtd])).toEqual([[0, 0, 60], [1, 0, 40], [2, 1.5, 20], [3, 0, 20]]);
          const ev = await aud(c, m.p.produto, m.numero);
          expect(ev).toHaveLength(1);
          const pesos = (ev[0].dados as Record<string, { para?: string }>)["Pesos"]?.para ?? "";
          expect(pesos).toMatch(/^v2 E2G C [0-9a-f]{6}: 1\.5; v3 E2G D [0-9a-f]{6}: 0$/);
          expect(pesos).not.toMatch(/v0|v1/);
          const mk = (await mascarado(c, fam, ev[0].dados)) as Record<string, { para?: string }>;
          expect(mk["Pesos"]?.para).toBe(pesos);
        });
      });

      // ───────── rodada de correcao 1 / T4-m1: dados forjados falham FECHADO ─────────
      const leItem = async (c: Client, item: string) => (await um<{ variantes: unknown; qtd_total: number; grade_detalhe: unknown }>(c, `SELECT variantes, qtd_total, grade_detalhe FROM public.${tabItem(fam)} WHERE id = $1`, [item]));

      it("T4-m1 cor_id ou cor_apelido_id que nao e uuid (\"x\", numero, objeto): o Salvar da OC recusa grade_linhas_invalidas e NADA grava; null e vazio passam", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          const a = { ...(await estadoTudo(c, m.p)), item: await leItem(c, m.item) };
          for (const ruim of ["x", 123, { a: 1 }, "11111111-1111-1111-1111-11111111111", "{11111111-1111-1111-1111-111111111111}"]) {
            for (const campo of ["cor_id", "cor_apelido_id"] as const) {
              const it = itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo);
              (it.variantes as Record<string, unknown>[])[0][campo] = ruim;
              const e = await tenta(c, () => salva(c, fam, m.oc, [it]));
              expect(e?.message, `${campo}=${J(ruim)}`).toMatch(/grade_linhas_invalidas/);
              expect({ ...(await estadoTudo(c, m.p)), item: await leItem(c, m.item) }, `${campo}=${J(ruim)}`).toEqual(a);
            }
          }
          // sem cor (null e "") continua valendo: o Salvar passa e o espelho acontece
          const ok = itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo);
          (ok.variantes as Record<string, unknown>[])[0].cor_apelido_id = "";
          await salva(c, fam, m.oc, [ok]);
          expect((await lePrd(c, m.p)).r.qtd_total).toBe(120);
        });
      });

      it("T4-m1 quantidade pedida acima do inteiro (total 0 com pedida enorme, que o Salvar deixava gravar): recusa grade_linhas_invalidas no Salvar e, gravada por fora, na funcao (sem 22003); nada grava", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          const a = { ...(await estadoTudo(c, m.p)), item: await leItem(c, m.item) };
          const enorme = itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo, {
            qtd_total: 0,
            grade_detalhe: { "0": { P: { pedida: 3000000000, recebida: 0, defeito: 0 }, M: { pedida: 3000000000, recebida: 0, defeito: 0 } }, "1": cel(40) },
          });
          const e = await tenta(c, () => salva(c, fam, m.oc, [enorme]));
          expect(e?.message).toMatch(/grade_linhas_invalidas/);
          expect({ ...(await estadoTudo(c, m.p)), item: await leItem(c, m.item) }).toEqual(a);
          // gravada por fora do Salvar (legado/forjada): a funcao recusa com o codigo da casa, nao com 22003
          await jwt(c, null);
          await c.query(`UPDATE public.${tabItem(fam)} SET grade_detalhe = $2::jsonb, qtd_total = 0 WHERE id = $1`, [m.item, J(enorme.grade_detalhe)]);
          await comoUsuario(c);
          const e2 = await tenta(c, async () => c.query("SELECT public._grade_comprado_oc_para_produto($1, $2::uuid, 'teste', false)", [fam, m.item]));
          expect(e2?.message).toMatch(/grade_linhas_invalidas/);
          expect(e2?.code).toBe("P0001");
          expect(await estadoTudo(c, m.p)).toEqual({ p: a.p, card: a.card });
        });
      });

      it("T4-m1 item LEGADO ja gravado com uuid ruim: reabrir_custo NAO falha (sem 22P02): o custo abre, grade_oc.motivo = grade_linhas_invalidas, produto e card intactos e 1 aviso com o autor", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await jwt(c, null);
          const var0 = itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 60 }, { ordem: 1, qtd: 40 }], m.grupo).variantes as Record<string, unknown>[];
          var0[0].cor_id = "x";
          await c.query(`UPDATE public.${tabItem(fam)} SET variantes = $2::jsonb WHERE id = $1`, [m.item, J(var0)]);
          await marca(c, m.p.card!, { custoFechado: true });
          const a = await estadoTudo(c, m.p);
          const r = await reabreFull(c, m.p.card!);
          await imediato(c);
          expect(r.custo.em).toBeNull();
          expect(await custoEm(c, m.p.card!)).toBeNull();
          expect(r.grade_oc).toEqual({ aplicou: false, motivo: "grade_linhas_invalidas" });
          expect(await estadoTudo(c, m.p)).toEqual(a);
          const ev = await audMotivo(c, m.p.produto, avisoMotivo(m.numero));
          expect(ev).toHaveLength(1);
          expect(ev[0].user_id).toBe(USER_TESTE);
        });
      });

      // ───────────── T4-p3: reabrir o Lacrado ganha o espelho da OC ─────────────
      it("(T4-p3) custo fechado + OC editada + lacrado: reabrir o custo PULA (lacrado); reabrir o lacre APLICA a grade da OC (produto e card), 1 evento '(lacre reaberto)' com o autor", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await marca(c, m.p.card!, { custoFechado: true });
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo)]); // com o custo fechado a OC salva e a grade nao chega
          await marca(c, m.p.card!, { lacrado: true });
          expect(await podeFecharLacre(c)).toBe(true);
          const a = await estadoTudo(c, m.p);
          const r1 = await reabreFull(c, m.p.card!);
          await imediato(c);
          expect(r1.grade_oc).toEqual({ aplicou: false, pulou: "lacrado" });
          expect(await custoEm(c, m.p.card!)).toBeNull();
          expect(await lacradoDe(c, m.p.card!)).toBe(true);
          expect(await estadoTudo(c, m.p)).toEqual(a);
          const r2 = await reabreLacre(c, m.p.card!);
          await imediato(c);
          expect(r2).toMatchObject({ lacrado: false, em: null, por_nome: null });
          expect(r2.grade_oc).toMatchObject({ aplicou: true });
          expect(await lacradoDe(c, m.p.card!)).toBe(false);
          const d = await lePrd(c, m.p);
          expect(d.v.map((x) => x.qtd)).toEqual([80, 40]);
          expect(d.r.qtd_total).toBe(120);
          expect(await linhasCard(c, m.p.card!)).toEqual([{ vn: 0, grades: g(80) }, { vn: 1, grades: g(40) }]);
          const ev = await audMotivo(c, m.p.produto, `Grade espelhada da OC ${m.numero} (lacre reaberto)`);
          expect(ev).toHaveLength(1);
          expect(ev[0].user_id).toBe(USER_TESTE);
          expect(await audMotivo(c, m.p.produto, avisoLacre(m.numero))).toHaveLength(0);
          // reabrir de novo (lacre ja aberto): nada muda e nenhum evento novo
          const r3 = await reabreLacre(c, m.p.card!);
          expect(r3.grade_oc).toBeUndefined();
          expect((await audMotivo(c, m.p.produto, `Grade espelhada da OC ${m.numero} (lacre reaberto)`)).length).toBe(1);
        });
      });

      it("(T4-p3) lacre reaberto com item LEGADO fora da proporcao: o lacre ABRE, produto e card intactos, grade_oc.motivo e 1 aviso na Auditoria com o autor, visivel a quem nao ve custo", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await jwt(c, null);
          await c.query(`UPDATE public.${tabItem(fam)} SET grade_detalhe = $2::jsonb, qtd_total = 120 WHERE id = $1`, [m.item, J({ "0": { P: { pedida: 50, recebida: 0, defeito: 0 }, M: { pedida: 30, recebida: 0, defeito: 0 } }, "1": cel(40) })]);
          await marca(c, m.p.card!, { lacrado: true });
          const a = await estadoTudo(c, m.p);
          const r = await reabreLacre(c, m.p.card!);
          await imediato(c);
          expect(r).toMatchObject({ lacrado: false, em: null, por_nome: null });
          expect(await lacradoDe(c, m.p.card!)).toBe(false);
          expect(r.grade_oc).toEqual({ aplicou: false, motivo: "grade_fora_proporcao" });
          expect(await estadoTudo(c, m.p)).toEqual(a);
          expect(await audMotivo(c, m.p.produto, `Grade espelhada da OC ${m.numero} (lacre reaberto)`)).toHaveLength(0);
          const ev = await audMotivo(c, m.p.produto, avisoLacre(m.numero));
          expect(ev).toHaveLength(1);
          expect(ev[0].user_id).toBe(USER_TESTE);
          expect(JSON.stringify(await mascarado(c, fam, ev[0].dados))).toContain("grade_fora_proporcao");
        });
      });

      it("(T4-p3) lacre reaberto com o CUSTO FECHADO nao chama o espelho (sem grade_oc, sem evento); o reabrir_custo seguinte e que aplica a OC", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await marca(c, m.p.card!, { custoFechado: true });
          await salva(c, fam, m.oc, [itemJson(fam, m.item, m.p.produto, [{ ordem: 0, qtd: 80 }, { ordem: 1, qtd: 40 }], m.grupo)]);
          await marca(c, m.p.card!, { lacrado: true });
          const a = await estadoTudo(c, m.p);
          const r = await reabreLacre(c, m.p.card!);
          await imediato(c);
          expect(r).toMatchObject({ lacrado: false });
          expect(r.grade_oc).toBeUndefined();
          expect(await custoEm(c, m.p.card!)).not.toBeNull();
          expect(await estadoTudo(c, m.p)).toEqual(a);
          expect(await audMotivo(c, m.p.produto, `Grade espelhada da OC ${m.numero} (lacre reaberto)`)).toHaveLength(0);
          const r2 = await reabreFull(c, m.p.card!);
          await imediato(c);
          expect(r2.grade_oc).toMatchObject({ aplicou: true });
          expect((await lePrd(c, m.p)).v.map((x) => x.qtd)).toEqual([80, 40]);
          expect(await audMotivo(c, m.p.produto, `Grade espelhada da OC ${m.numero} (custo reaberto)`)).toHaveLength(1);
        });
      });

      it("(T4-p3) reabrir um card que JA esta aberto nao chama o espelho: a divergencia antiga da OC fica como esta (sem grade_oc, sem evento)", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          await jwt(c, null);
          await c.query(`UPDATE public.${tabItem(fam)} SET grade_detalhe = $2::jsonb, variantes = $3::jsonb, qtd_total = 120 WHERE id = $1`, [
            m.item, J({ "0": cel(80), "1": cel(40) }), J([{ ordem: 0, cor_id: null, cor_apelido_id: null, peso: 0, qtd: 80 }, { ordem: 1, cor_id: null, cor_apelido_id: null, peso: 0, qtd: 40 }]),
          ]);
          await comoUsuario(c);
          const a = await estadoTudo(c, m.p);
          const r = await reabreLacre(c, m.p.card!);
          await imediato(c);
          expect(r.lacrado).toBe(false);
          expect(r.grade_oc).toBeUndefined();
          expect(await estadoTudo(c, m.p)).toEqual(a);
          expect(await audMotivo(c, m.p.produto, `Grade espelhada da OC ${m.numero} (lacre reaberto)`)).toHaveLength(0);
          expect(await audMotivo(c, m.p.produto, avisoLacre(m.numero))).toHaveLength(0);
        });
      });

      it("(T4-p3) erro que NAO e recusa de negocio SOBE: item de outra loja (42501 grade_comprado_sem_posse) derruba o reabrir_lacrado e o lacre segue fechado", async () => {
        await withTx(async (c) => {
          const m = await monta(c, fam);
          const o = await outraLoja(c);
          await jwt(c, null);
          await c.query("SET LOCAL session_replication_role = 'replica'");
          await c.query(`UPDATE public.${tabItem(fam)} SET tenant_id = $2 WHERE id = $1`, [m.item, o.tenant]);
          await c.query("SET LOCAL session_replication_role = 'origin'");
          await marca(c, m.p.card!, { lacrado: true });
          const e = await tenta(c, () => reabreLacre(c, m.p.card!));
          expect(e?.code).toBe("42501");
          expect(e?.message).toMatch(/grade_comprado_sem_posse/);
          expect(await lacradoDe(c, m.p.card!)).toBe(true);
        });
      });

      it("(T4-p3) reabrir_lacrado SEM OC (card comprado sem pedido) e de card INTERNO e igual a antes: mesmo retorno, mesmo estado e 0 eventos sob o texto de ANTES (_down) e o de DEPOIS", async () => {
        await withTx(async (c) => {
          await ida(c);
          await comoUsuario(c);
          const grupo = await criaGrupo(c);
          await c.query("SAVEPOINT sp_monta");
          const p = await criaProduto(c, { fam, grupo, qtds: [60, 40], proporcao: PROP });
          await c.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [p.card, J([{ variante_numero: 0, grades: g(60) }, { variante_numero: 1, grades: g(40) }])]);
          const interno = (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem, status_planejamento) VALUES ($1, 'E2G interno', 'interno', 'planejado') RETURNING id", [T])).id;
          await c.query("RELEASE SAVEPOINT sp_monta");
          await marca(c, p.card!, { lacrado: true });
          await marca(c, interno, { lacrado: true });
          const antes = await estadoTudo(c, p);
          const roda = async () => {
            await c.query("SAVEPOINT sp_dif");
            const rc = await reabreLacre(c, p.card!);
            const ri = await reabreLacre(c, interno);
            const out = {
              rc, ri, lc: await lacradoDe(c, p.card!), li: await lacradoDe(c, interno), e: await estadoTudo(c, p),
              ev: (await c.query("SELECT count(*)::int AS n FROM public.audit_log WHERE registro_id = $1 AND (descricao LIKE 'Grade espelhada%' OR descricao LIKE 'Grade da OC%')", [p.produto])).rows[0].n,
            };
            await c.query("ROLLBACK TO SAVEPOINT sp_dif");
            return out;
          };
          const depois = await roda();
          expect([depois.lc, depois.li, depois.ev]).toEqual([false, false, 0]);
          expect(depois.e).toEqual(antes);
          expect(depois.rc.grade_oc).toBeUndefined();
          expect(depois.ri.grade_oc).toBeUndefined();
          await jwt(c, null);
          await aplicaE2(c, "999740", "down");
          expect(await md5Fn(c, "public._reabrir_lacrado_core(uuid)")).toBe(MD5["public._reabrir_lacrado_core(uuid)"].antes);
          await comoUsuario(c);
          expect(await roda()).toEqual(depois);
        });
      });

      it("md5 das redefinidas e das novas; EXECUTE fechado nas novas; ciclo ida/_down/_down_drop/ida", async () => {
        await withTx(async (c) => {
          await ida(c);
          for (const [sig, v] of Object.entries(MD5)) expect(await md5Fn(c, sig), sig).toBe(v.depois);
          for (const [sig, v] of Object.entries(NOVAS)) {
            expect(await md5Fn(c, sig), sig).toBe(v);
            const x = (await um<{ pub: boolean; anon: boolean; auth: boolean; def: boolean }>(c, "SELECT has_function_privilege('public', to_regprocedure($1), 'EXECUTE') AS pub, has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon, has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth, (SELECT prosecdef FROM pg_proc WHERE oid = to_regprocedure($1)) AS def", [sig]));
            expect([x.pub, x.anon, x.auth, x.def], sig).toEqual([false, false, false, true]);
          }
          await idaVoltaE2(c, "999740", {
            depoisDown: async () => {
              for (const [sig, v] of Object.entries(MD5)) expect(await md5Fn(c, sig), `down ${sig}`).toBe(v.antes);
            },
            depoisDrop: async () => {
              for (const sig of Object.keys(NOVAS)) expect(await md5Fn(c, sig), `drop ${sig}`).toBeNull();
            },
            depoisIdaDeNovo: async () => {
              for (const [sig, v] of Object.entries(MD5)) expect(await md5Fn(c, sig), `ida ${sig}`).toBe(v.depois);
            },
          });
        });
      });
    });
  }
});
