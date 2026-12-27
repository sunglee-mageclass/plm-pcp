/**
 * E2, Tarefa 6, passo 2: CONCORRENCIA (2+ conexoes REAIS, COMMIT real na copia local; semente apagada no fim, sem engolir erro). Nao duplica o que ja existe:
 *
 *   par do brief                                                        | onde esta
 *   ------------------------------------------------------------------- | ---------------------------------------------------------------------------
 *   OC x produto; OC x card                                             | e2-grade-oc-corrida.test.ts (T4)
 *   reabrir_custo x Salvar da OC; receber x reabrir_custo; reabrir_lacrado x OC | e2-grade-oc-corrida.test.ts (T4)
 *   Salvar do card (BOM / Sheet) x `_voltar_cq_para_servico_core` do CAD | e2-grade-card-produto-corrida.test.ts (T3)
 *   produto x card do mesmo produto                                     | AQUI (A1)
 *   receber_item_oc x Salvar do produto                                 | AQUI (A2)
 *   exportar_salvar_grades x Salvar do produto do mesmo card            | AQUI (A3)
 *   salvar_produto_acabado_com_preco x salvar_grade_revenda             | AQUI (A4)
 *   reabrir_custo x Salvar do card (T4-r)                               | AQUI (A5)
 *   vincular x Salvar do produto (T4-r)                                 | AQUI (A6)
 *   "Adicionar produto" da OC x "Fazer pedido" do mesmo produto (M-3)   | AQUI (A7): 40P01 PERMITIDO; o teste registra quem perde
 *   exportar_salvar_grades (2 cards) x Salvar dos 2 produtos invertido | AQUI (B1): 40P01 PERMITIDO (a inversao e do chamador, na mesma transacao); registra quem perde
 *   2 abas, uma em cada lado, `_rev_base` velho: a 2a recebe P0409      | AQUI (C1, C2)
 *   salvar_grade_revenda COM obrigatorios ligados x salvar_produto_acabado | NAO COBERTO: ligar campo obrigatorio e escrita COMMITADA na config da loja de teste, compartilhada
 *                                                                          com os outros arquivos; o portao de obrigatorios nao pega travas (so le campos) - ver o relatorio
 *
 * Modelo (o mesmo do e2-grade-oc-corrida): C segura o advisory do card (a 1a trava de todos os escritores da grade comprada); A comeca e para NESSA trava (segurando o que pegou antes);
 * so DEPOIS B comeca e tambem para; C solta. Se algum escritor pegasse as travas em outra ordem (AB/BA) o banco devolveria 40P01. Cada par roda nas DUAS ordens, em PA e PI quando a
 * porta existe nas duas familias. Funcoes VIVAS da copia (a 999750 tem de estar aplicada): o teste NUNCA aplica migration. So na copia local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { hasDb, ehBancoLocal, dbUrl, um } from "./db";
import { T, criaGrupo, criaProduto, md5Fn, MD5_740_DEPOIS, MD5_750_DEPOIS, type Fam } from "./e2-grade-helpers";

const RODA = hasDb && ehBancoLocal();
const J = JSON.stringify;
const PROP = { P: 1, M: 1 };
const g = (total: number) => ({ P: total / 2, M: total / 2 });
const cel = (total: number, recebida = 0) => ({ P: { pedida: total / 2, recebida: recebida / 2, defeito: 0 }, M: { pedida: total / 2, recebida: recebida / 2, defeito: 0 } });
const linha = (vn: number, total: number) => ({ variante_numero: vn, grades: g(total) });
const VARS = (a: number, b: number, ini = 0) => [{ ordem: ini, cor_id: null, cor_apelido_id: null, peso: 0, qtd: a }, { ordem: ini + 1, cor_id: null, cor_apelido_id: null, peso: 0, qtd: b }];

const tabOc = (f: Fam) => (f === "pa" ? "ocs_p_acabado" : "ocs_importado");
const tabItem = (f: Fam) => (f === "pa" ? "ocs_p_acabado_itens" : "ocs_importado_itens");
const tabPrd = (f: Fam) => (f === "pa" ? "produtos_acabados" : "produtos_importados");
const tabVar = (f: Fam) => (f === "pa" ? "produto_acabado_variantes" : "produto_importado_variantes");
const colPrd = (f: Fam) => (f === "pa" ? "produto_acabado_id" : "produto_importado_id");
const colVu = (f: Fam) => (f === "pa" ? "valor_unitario" : "valor_unitario_m1");

type Erro = { code?: string; message: string } | null;
interface Sem { fam: Fam; card: string; produto: string; grupo: string; oc: string | null; item: string | null; numero: string | null; ini: number; outro?: Sem; empresa?: string }
type Op = (c: Client, s: Sem) => Promise<unknown>;
type ModoOc = "item" | "avulso" | null;

const itemJson = (s: Sem, a: number, b: number, recebidaA = 0) => ({
  id: s.item,
  [colPrd(s.fam)]: s.produto,
  nome_produto: "E2G corrida",
  grupo_id: s.grupo,
  grade_proporcao: PROP,
  grade_detalhe: { "0": cel(a, recebidaA), "1": cel(b) },
  variantes: VARS(a, b),
  qtd_total: a + b,
  [colVu(s.fam)]: 10,
  desconto_pct: 0,
});
const dadosProduto = (s: Sem, nome: string) => ({ nome, qtd_total: 100, grade_proporcao: PROP, grupo_id: s.grupo });

const OPS: Record<string, Op> = {
  produto: (c, s) =>
    s.fam === "pa"
      ? c.query("SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, $3::jsonb)", [s.produto, J(dadosProduto(s, "E2G renomeado")), J(VARS(60, 40, s.ini))])
      : c.query("SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, $3::jsonb, '[]'::jsonb)", [s.produto, J(dadosProduto(s, "E2G renomeado")), J(VARS(60, 40, s.ini))]),
  // A1: o produto muda a grade (70/30) e o card tem de acompanhar
  produtoMuda: (c, s) =>
    s.fam === "pa"
      ? c.query("SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, $3::jsonb)", [s.produto, J(dadosProduto(s, "E2G muda")), J(VARS(70, 30))])
      : c.query("SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, $3::jsonb, '[]'::jsonb)", [s.produto, J(dadosProduto(s, "E2G muda")), J(VARS(70, 30))]),
  // o Sheet do card muda a grade (80/40) e o produto tem de acompanhar
  card: (c, s) => c.query("SELECT public.salvar_card_planejamento($1::uuid, NULL, NULL, $2::jsonb, NULL, NULL, NULL, NULL, NULL, NULL, NULL)", [s.card, J({ tecidos: [], aviamentos: [], grades: [linha(0, 80), linha(1, 40)] })]),
  lista: (c, s) => c.query("SELECT public.salvar_grade_revenda($1::uuid, $2::jsonb, NULL)", [s.card, J([linha(0, 80), linha(1, 40)])]),
  // o Exportar so manda cor de numero >= 1: a semente do Exportar numera as cores 1 e 2 (`ini` = 1)
  exportar: (c, s) => c.query("SELECT public.exportar_salvar_grades($1::jsonb)", [J([{ modelo_id: s.card, grades: [linha(s.ini, 80), linha(s.ini + 1, 40)] }])]),
  // M-3: "Adicionar produto" numa OC que ja tem outro item (o produto de `outro`) x "Fazer pedido" do mesmo produto
  adicionar: (c, s) => c.query(`SELECT public.vincular_oc_${s.fam === "pa" ? "p_acabado" : "importado"}($1::uuid, $2::uuid)`, [s.oc, s.outro!.produto]),
  fazer: (c, s) => c.query(`SELECT public.fazer_pedido_${s.fam === "pa" ? "p_acabado" : "importado"}($1::jsonb)`, [J([{ produto_ids: [s.outro!.produto], empresa_id: s.empresa }])]),
  comPreco: (c, s) => c.query("SELECT public.salvar_produto_acabado_com_preco($1::uuid, $2::jsonb, $3::jsonb, NULL, '{}'::jsonb)", [s.produto, J(dadosProduto(s, "E2G com preco")), J(VARS(60, 40))]),
  reabrir: (c, s) => c.query("SELECT public.reabrir_custo($1::uuid)", [s.card]),
  receber: (c, s) =>
    s.fam === "pa"
      ? c.query("SELECT public.receber_item_oc_p_acabado($1::uuid, $2::uuid, '{}'::jsonb, $3::jsonb, NULL)", [s.oc, s.item, J([itemJson(s, 80, 40, 78)])])
      : c.query("SELECT public.receber_item_oc_importado($1::uuid, $2::uuid, '{}'::jsonb, $3::jsonb, '[]'::jsonb, NULL)", [s.oc, s.item, J([itemJson(s, 80, 40, 78)])]),
  vincular: (c, s) => c.query(`SELECT public.vincular_oc_${s.fam === "pa" ? "p_acabado" : "importado"}($1::uuid, $2::uuid)`, [s.oc, s.produto]),
};

describe.skipIf(!RODA)("E2 Tarefa 6 (passo 2): corrida, 2 conexoes reais, COMMIT real na copia (semente apagada no fim, sem engolir erro)", () => {
  let admin: Client;
  let userLoja = "";
  let empresaId = "";
  const conectar = async (): Promise<Client> => {
    const c = new Client({ connectionString: dbUrl()!, ssl: false });
    await c.connect();
    return c;
  };
  async function abre(c: Client): Promise<number> {
    await c.query("BEGIN");
    await c.query("SET LOCAL lock_timeout = '20s'");
    await c.query("SET LOCAL statement_timeout = '60s'");
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userLoja, role: "authenticated" })]);
    return (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
  }
  async function esperaBloqueada(pid: number): Promise<void> {
    for (let i = 0; i < 100; i++) {
      const r = await um<{ n: number }>(admin, "SELECT count(*)::int AS n FROM pg_locks WHERE pid = $1 AND NOT granted", [pid]);
      if (r.n > 0) return;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error("a sessao nao ficou esperando a trava da outra");
  }
  async function fecha(...cs: Client[]): Promise<void> {
    for (const c of cs) {
      await c.query("ROLLBACK").catch(() => undefined);
      await c.end().catch(() => undefined);
    }
  }

  /** Semente committada: produto + card (grade 60/40, igual) e, se pedido, uma OC encomendada: `item` = item ligado ao produto (pedida 80/40); `avulso` = item SEM produto (legado, para o vincular). */
  async function semeia(fam: Fam, o: { oc?: ModoOc; custoFechado?: boolean; ini?: number; comOutro?: boolean; empresa?: string } = {}): Promise<Sem> {
    await admin.query("BEGIN");
    try {
      const grupo = await criaGrupo(admin);
      const p = await criaProduto(admin, { fam, grupo, qtds: [60, 40], proporcao: PROP });
      await admin.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userLoja, role: "authenticated" })]);
      await admin.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [p.card, J([linha(0, 60), linha(1, 40)])]);
      await admin.query("SELECT set_config('request.jwt.claims', '', true)");
      const s0: Sem = { fam, card: p.card as string, produto: p.produto, grupo, oc: null, item: null, numero: null, ini: o.ini ?? 0, empresa: o.empresa };
      if (o.empresa) await admin.query(`UPDATE public.${tabPrd(fam)} SET empresa_id = $2, ${colVu(fam)} = 10 WHERE id = $1`, [p.produto, o.empresa]);
      if (s0.ini) for (const d of [100, -100 + s0.ini]) {
        await admin.query(`UPDATE public.${tabVar(fam)} SET ordem = ordem + $2 WHERE ${colPrd(fam)} = $1`, [p.produto, d]);
        await admin.query("UPDATE public.modelo_grades SET variante_numero = variante_numero + $2 WHERE modelo_id = $1", [p.card, d]);
      }
      if (o.oc) {
        s0.numero = `E2C-${randomUUID().slice(0, 6)}`;
        s0.oc = (await um<{ id: string }>(admin, `INSERT INTO public.${tabOc(fam)} (tenant_id, numero, status, empresa_id) VALUES ($1, $2, 'encomendado', $3) RETURNING id`, [T, s0.numero, o.empresa ?? null])).id;
        if (o.oc === "item") {
          const it = itemJson(s0, 80, 40);
          s0.item = (
            await um<{ id: string }>(
              admin,
              `INSERT INTO public.${tabItem(fam)} (tenant_id, oc_id, ordem, ${colPrd(fam)}, nome_produto, grupo_id, grade_proporcao, grade_detalhe, variantes, qtd_total, ${colVu(fam)}, status)
               VALUES ($1, $2, 1, $3, 'E2G corrida', $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, 10, 'encomendado') RETURNING id`,
              [T, s0.oc, p.produto, grupo, J(PROP), J(it.grade_detalhe), J(it.variantes), it.qtd_total],
            )
          ).id;
        } else {
          s0.item = (await um<{ id: string }>(admin, `INSERT INTO public.${tabItem(fam)} (tenant_id, oc_id, ordem, nome_produto, qtd_total, ${colVu(fam)}, status) VALUES ($1, $2, 1, 'E2G avulso', 0, 10, 'encomendado') RETURNING id`, [T, s0.oc])).id;
        }
      }
      if (o.custoFechado) await admin.query("UPDATE public.modelos SET custo_fechado_em = now(), custo_fechado_por_nome = 'E2G' WHERE id = $1", [p.card]);
      await admin.query("COMMIT");
      if (o.comOutro) s0.outro = await semeia(fam, { empresa: o.empresa });
      return s0;
    } catch (e) {
      await admin.query("ROLLBACK");
      throw e;
    }
  }
  /** Apaga a semente; os erros NAO sao engolidos (juntados e lancados no fim) e o teste confere que nao sobrou linha. */
  async function limpa(s: Sem): Promise<void> {
    if (s.outro) {
      // o "Fazer pedido"/"Adicionar" ligou OCs ao produto `outro`: apaga os itens dele e as OCs que ficaram sem item
      const ocs = (await admin.query(`SELECT DISTINCT oc_id FROM public.${tabItem(s.fam)} WHERE ${colPrd(s.fam)} = $1`, [s.outro.produto])).rows.map((x) => x.oc_id as string);
      await admin.query(`DELETE FROM public.${tabItem(s.fam)} WHERE ${colPrd(s.fam)} = $1`, [s.outro.produto]);
      for (const oc of ocs) if (oc !== s.oc) await admin.query(`DELETE FROM public.${tabOc(s.fam)} WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM public.${tabItem(s.fam)} WHERE oc_id = $1)`, [oc]);
      await limpa(s.outro);
    }
    const erros: string[] = [];
    const qs: [string, string][] = [["DELETE FROM public.cad WHERE modelo_id = $1", s.card]];
    if (s.oc) qs.push([`DELETE FROM public.${tabItem(s.fam)} WHERE oc_id = $1`, s.oc], [`DELETE FROM public.${tabOc(s.fam)} WHERE id = $1`, s.oc]);
    qs.push([`DELETE FROM public.${tabVar(s.fam)} WHERE ${colPrd(s.fam)} = $1`, s.produto], [`DELETE FROM public.${tabPrd(s.fam)} WHERE id = $1`, s.produto], ["DELETE FROM public.modelos WHERE id = $1", s.card], ["DELETE FROM public.grupos_produto WHERE id = $1", s.grupo]);
    for (const [q, id] of qs) {
      try {
        await admin.query(q, [id]);
      } catch (e) {
        erros.push(`${q}: ${(e as Error).message}`);
      }
    }
    const sobra = await um<{ n: number }>(
      admin,
      `SELECT (SELECT count(*) FROM public.modelos WHERE id = $1) + (SELECT count(*) FROM public.${tabPrd(s.fam)} WHERE id = $2) + (SELECT count(*) FROM public.cad WHERE modelo_id = $1) + (SELECT count(*) FROM public.grupos_produto WHERE id = $4)
              + (SELECT count(*) FROM public.${tabOc(s.fam)} WHERE id = $3::uuid) + (SELECT count(*) FROM public.${tabItem(s.fam)} WHERE oc_id = $3::uuid) AS n`,
      [s.card, s.produto, s.oc, s.grupo],
    );
    if (erros.length || Number(sobra.n) !== 0) throw new Error(`limpeza da semente falhou (sobraram ${sobra.n} linhas): ${erros.join(" | ")}`);
  }

  beforeAll(async () => {
    admin = await conectar();
    for (const [sig, md5] of [...Object.entries(MD5_740_DEPOIS), ...Object.entries(MD5_750_DEPOIS)]) {
      const vivo = await md5Fn(admin, sig);
      if (vivo !== md5) throw new Error(`a 999740/999750 nao esta aplicada na copia com o texto do repositorio (${sig} ${vivo}) - aplique-a (o teste nunca aplica migration)`);
    }
    const u = await admin.query("SELECT id FROM public.users WHERE tenant_id = $1 ORDER BY created_at LIMIT 1", [T]);
    if (!u.rows[0]) throw new Error("precisa de um usuario da loja de teste em public.users");
    userLoja = u.rows[0].id as string;
    const e = await admin.query("SELECT id FROM public.empresas WHERE tenant_id = $1 ORDER BY id LIMIT 1", [T]);
    if (!e.rows[0]) throw new Error("precisa de um fornecedor (empresas) da loja de teste para o par A7");
    empresaId = e.rows[0].id as string;
  });
  afterAll(async () => {
    if (admin) await admin.end().catch(() => undefined);
  });

  /** quem falhou desfaz a propria transacao NA HORA (o 40P01 deixa a transacao abortada segurando as travas) e devolve o erro */
  const desfaz = async (c: Client, e: unknown): Promise<Erro> => {
    await c.query("ROLLBACK");
    return e as { code?: string; message: string };
  };
  /** C segura o advisory do card; `primeiro` comeca e para; `segundo` comeca e para; C solta. Devolve o erro de cada um (nulo = passou) e o estado do card e do produto no fim (lido antes de apagar). */
  async function corrida(fam: Fam, primeiro: string, segundo: string, o: { oc?: ModoOc; custoFechado?: boolean; ini?: number; comOutro?: boolean; tolerante?: boolean } = {}): Promise<{ e1: Erro; e2: Erro; card: number[]; produto: number[] }> {
    const s = await semeia(fam, o.comOutro ? { ...o, empresa: empresaId } : o);
    const cons: Client[] = [];
    let falha: unknown = null;
    let out: { e1: Erro; e2: Erro; card: number[]; produto: number[] } | null = null;
    try {
      const cc = await conectar();
      cons.push(cc);
      await cc.query("BEGIN");
      await cc.query("SELECT pg_advisory_xact_lock(hashtext($1::text))", [`cad:modelo_id:${o.comOutro ? s.outro!.card : s.card}`]);
      const a = await conectar();
      cons.push(a);
      const pidA = await abre(a);
      const ra = OPS[primeiro](a, s).then(() => null, (e) => desfaz(a, e)).then(async (e) => (e ? e : (await a.query("COMMIT"), null))); // quem passa commita NA HORA (uma sessao que termina cedo nao segura a trava da outra)
      await antes(esperaBloqueada(pidA), ra, primeiro, o.tolerante);
      const b = await conectar();
      cons.push(b);
      const pidB = await abre(b);
      const rb = OPS[segundo](b, s).then(() => null, (e) => desfaz(b, e)).then(async (e) => (e ? e : (await b.query("COMMIT"), null)));
      await antes(esperaBloqueada(pidB), rb, segundo, o.tolerante);
      await cc.query("COMMIT");
      const e1 = await ra;
      const e2 = await rb;
      out = { e1, e2, ...(await estadoFinal(s)) };
      if (o.tolerante) console.info(`[E2 T6 ${fam} ${primeiro} -> ${segundo}] ${primeiro}: ${e1 ? `${e1.code} ${e1.message}` : "passou"} | ${segundo}: ${e2 ? `${e2.code} ${e2.message}` : "passou"}`);
    } catch (e) {
      falha = e;
    } finally {
      await fecha(...cons);
      try {
        await limpa(s);
      } catch (e) {
        falha = falha ?? e;
      }
    }
    if (falha) throw falha;
    return out!;
  }
  /** total por cor do card (somando os tamanhos) e qtd por cor do produto: sem grade pela metade os dois sao iguais */
  async function estadoFinal(s: Sem): Promise<{ card: number[]; produto: number[] }> {
    const card = (await admin.query("SELECT (SELECT coalesce(sum(v::numeric), 0) FROM jsonb_each_text(grades) AS x(k, v))::int AS t FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero", [s.card])).rows.map((x) => Number(x.t));
    const produto = (await admin.query(`SELECT qtd FROM public.${tabVar(s.fam)} WHERE ${colPrd(s.fam)} = $1 ORDER BY ordem`, [s.produto])).rows.map((x) => Number(x.qtd));
    return { card, produto };
  }
  /** a sessao tem de ficar PARADA na trava; se ela terminar antes (erro de semente/porta), o teste diz o motivo em vez de so "nao ficou esperando" */
  const antes = (espera: Promise<void>, fim: Promise<Erro>, nome: string, tolerante = false): Promise<void> =>
    Promise.race([espera, fim.then((e) => { if (tolerante) return; throw new Error(`${nome} terminou SEM esperar a trava: ${e ? `${e.code} ${e.message}` : "passou"}`); })]);
  const PROIBIDOS = ["40P01", "55P03", "57014"];

  // pares: [x, y, opcoes, nome, ficha]; roda nas duas ordens e em PA/PI (`soPa`: a porta so existe no PA)
  type Par = { x: string; y: string; o: { oc?: ModoOc; custoFechado?: boolean; ini?: number }; nome: string; soPa?: boolean; iguais?: boolean; esperaPassar?: string[] };
  const PARES: Par[] = [
    { x: "produtoMuda", y: "card", o: {}, nome: "A1 produto (muda a grade) x Sheet do card (muda a grade)", iguais: true },
    { x: "receber", y: "produto", o: { oc: "item" }, nome: "A2 receber_item_oc x Salvar do produto" },
    { x: "exportar", y: "produto", o: { ini: 1 }, nome: "A3 exportar_salvar_grades x Salvar do produto do mesmo card", soPa: true, iguais: true },
    { x: "comPreco", y: "lista", o: {}, nome: "A4 salvar_produto_acabado_com_preco x salvar_grade_revenda", soPa: true, iguais: true },
    { x: "reabrir", y: "card", o: { oc: "item", custoFechado: true }, nome: "A5 reabrir_custo x Salvar do card", esperaPassar: ["reabrir"] },
    { x: "vincular", y: "produto", o: { oc: "avulso" }, nome: "A6 vincular x Salvar do produto", esperaPassar: ["vincular"] },
  ];
  for (const fam of ["pa", "pi"] as const) {
    for (const par of PARES) {
      if (par.soPa && fam === "pi") continue;
      for (const [p, q] of [[par.x, par.y], [par.y, par.x]]) {
        it(`${fam.toUpperCase()}: ${par.nome} (${p} comeca, ${q} chega depois): nenhum 40P01 nem tempo de trava; ao menos um passa${par.iguais ? "; no fim card = produto (sem grade pela metade)" : ""}; a semente some`, async () => {
          const { e1, e2, card, produto } = await corrida(fam, p, q, par.o);
          for (const [quem, e] of [[p, e1], [q, e2]] as const) {
            for (const proibido of PROIBIDOS) expect(e?.code, `${quem}: ${e?.message}`).not.toBe(proibido);
            if (par.esperaPassar?.includes(quem)) expect(e, `${quem} deveria passar: ${e?.message}`).toBeNull();
          }
          expect(e1 === null || e2 === null, `os dois falharam: ${p}: ${e1?.message} | ${q}: ${e2?.message}`).toBe(true);
          if (par.iguais) expect(card, `card (total por cor) e produto (qtd por cor) no fim: ${p}=${e1?.message ?? "ok"} | ${q}=${e2?.message ?? "ok"}`).toEqual(produto);
        }, 90_000);
      }
    }
  }


  // ───────────────────────── A7 (M-3, residuo aceito): "Adicionar produto" da OC x "Fazer pedido" do mesmo produto ─────────────────────────
  for (const fam of ["pa", "pi"] as const) {
    for (const [p, q] of [["adicionar", "fazer"], ["fazer", "adicionar"]]) {
      it(`${fam.toUpperCase()} A7 (M-3): ${p} comeca, ${q} chega depois: 40P01 e PERMITIDO (resultado registrado no log); nunca 55P03/57014; a semente some`, async () => {
        const { e1, e2 } = await corrida(fam, p, q, { oc: "item", comOutro: true, tolerante: true });
        for (const [quem, e] of [[p, e1], [q, e2]] as const) {
          expect(e?.code, `${quem}: ${e?.message}`).not.toBe("55P03");
          expect(e?.code, `${quem}: ${e?.message}`).not.toBe("57014");
        }
        expect(e1 === null || e2 === null, `os dois falharam: ${p}: ${e1?.message} | ${q}: ${e2?.message}`).toBe(true);
      }, 90_000);
    }
  }

  // ───────────────────────── B1: exportar_salvar_grades (2 cards) x Salvar dos 2 produtos em ORDEM INVERTIDA, na mesma transacao ─────────────────────────
  it("PA B1: exportar [card baixo, card alto] x (Salvar do produto ALTO e depois o BAIXO na mesma transacao): 40P01 e PERMITIDO (a inversao e do chamador); no maximo 1 perde, o outro passa; nunca 55P03/57014; cada card = seu produto no fim", async () => {
    const s1 = await semeia("pa", { ini: 1 });
    const s2 = await semeia("pa", { ini: 1 });
    const [lo, hi] = s1.card < s2.card ? [s1, s2] : [s2, s1];
    const a = await conectar();
    const b = await conectar();
    let r: { ea: Erro; eb: Erro } | null = null;
    try {
      await abre(b);
      await OPS.produto(b, hi); // B segura o card e o produto ALTOS
      const pidA = await abre(a);
      const ra = a.query("SELECT public.exportar_salvar_grades($1::jsonb)", [J([lo, hi].map((x) => ({ modelo_id: x.card, grades: [linha(1, 80), linha(2, 40)] })))]).then(() => null, (e) => desfaz(a, e));
      await antes(esperaBloqueada(pidA), ra, "exportar"); // A pegou o baixo e para no alto
      const eb = await OPS.produto(b, lo).then(() => null, (e) => desfaz(b, e)); // B pede o BAIXO, que A segura: ciclo
      if (!eb) await b.query("COMMIT");
      const ea = await ra;
      if (!ea) await a.query("COMMIT");
      r = { ea, eb };
      console.info(`[E2 T6 B1] exportar: ${ea ? `${ea.code} ${ea.message}` : "passou"} | Salvar alto->baixo: ${eb ? `${eb.code} ${eb.message}` : "passou"}`);
      expect([ea?.code, eb?.code].filter((x) => x === "40P01").length, `exportar: ${ea?.message} | produtos: ${eb?.message}`).toBeLessThanOrEqual(1);
      for (const e of [ea, eb]) {
        expect(e?.code, `${e?.message}`).not.toBe("55P03");
        expect(e?.code, `${e?.message}`).not.toBe("57014");
      }
      expect(ea === null || eb === null, "os dois falharam").toBe(true);
      for (const x of [lo, hi]) {
        const f = await estadoFinal(x);
        expect(f.card, `card = produto no fim (${x.card})`).toEqual(f.produto);
      }
    } finally {
      await fecha(a, b);
      for (const x of [s1, s2]) await limpa(x);
    }
    expect(r).not.toBeNull();
  }, 120_000);

  it("PA B1b: exportar [card baixo, card alto] x Salvar do produto ALTO e Salvar do produto BAIXO em transacoes SEPARADAS (3 conexoes): nenhum 40P01, todos passam, cada card = seu produto", async () => {
    const s1 = await semeia("pa", { ini: 1 });
    const s2 = await semeia("pa", { ini: 1 });
    const [lo, hi] = s1.card < s2.card ? [s1, s2] : [s2, s1];
    const a = await conectar();
    const b = await conectar();
    const d = await conectar();
    try {
      await abre(b);
      await OPS.produto(b, hi); // B segura o card e o produto ALTOS
      const pidA = await abre(a);
      const ra = a.query("SELECT public.exportar_salvar_grades($1::jsonb)", [J([lo, hi].map((x) => ({ modelo_id: x.card, grades: [linha(1, 80), linha(2, 40)] })))]).then(() => null, (e) => desfaz(a, e)).then(async (e) => (e ? e : (await a.query("COMMIT"), null)));
      await antes(esperaBloqueada(pidA), ra, "exportar"); // A pegou o baixo e para no alto
      const pidD = await abre(d);
      const rd = OPS.produto(d, lo).then(() => null, (e) => desfaz(d, e)).then(async (e) => (e ? e : (await d.query("COMMIT"), null)));
      await antes(esperaBloqueada(pidD), rd, "Salvar do produto baixo"); // D para no baixo, que A segura
      await b.query("COMMIT");
      const ea = await ra;
      const ed = await rd;
      for (const [quem, e] of [["exportar", ea], ["produto baixo", ed]] as const) expect(e, `${quem}: ${e?.code} ${e?.message}`).toBeNull();
      for (const x of [lo, hi]) {
        const f = await estadoFinal(x);
        expect(f.card, `card = produto no fim (${x.card})`).toEqual(f.produto);
      }
    } finally {
      await fecha(a, b, d);
      for (const x of [s1, s2]) await limpa(x);
    }
  }, 120_000);

  // ───────────────────────── C: 2 abas, uma em cada lado, `_rev_base` velho ─────────────────────────
  for (const fam of ["pa", "pi"] as const) {
    for (const primeiro of ["card", "produto"] as const) {
      it(`${fam.toUpperCase()} C: 2 abas com o rev lido ANTES: a aba do ${primeiro} salva e commita; a aba do outro lado, com o rev velho, recebe P0409 e nada grava; card = produto`, async () => {
        const s = await semeia(fam);
        const a = await conectar();
        const b = await conectar();
        try {
          // as duas abas leem os dois revs ANTES de qualquer Salvar
          const rv = await um<{ rc: number; rp: number }>(admin, `SELECT (SELECT rev FROM public.modelos WHERE id = $1) AS rc, (SELECT rev FROM public.${tabPrd(fam)} WHERE id = $2) AS rp`, [s.card, s.produto]);
          const salvaCard = (c: Client) => c.query("SELECT public.salvar_modelo_bom($1::uuid, '[]'::jsonb, '[]'::jsonb, $2::jsonb, $3::integer)", [s.card, J([linha(0, 80), linha(1, 40)]), rv.rc]);
          const salvaProduto = (c: Client) =>
            fam === "pa"
              ? c.query("SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, $3::jsonb, $4::integer)", [s.produto, J(dadosProduto(s, "E2G aba")), J(VARS(70, 30)), rv.rp])
              : c.query("SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, $3::jsonb, '[]'::jsonb, $4::integer)", [s.produto, J(dadosProduto(s, "E2G aba")), J(VARS(70, 30)), rv.rp]);
          await abre(a);
          await abre(b);
          const [fa, fb] = primeiro === "card" ? [salvaCard, salvaProduto] : [salvaProduto, salvaCard];
          await fa(a);
          await a.query("COMMIT");
          const e2 = await fb(b).then(() => null, (e) => desfaz(b, e));
          expect(e2?.code, `a 2a aba: ${e2?.message}`).toBe("P0409");
          const fim = await estadoFinal(s);
          expect(fim.card, "nada da 2a aba gravou: card = produto").toEqual(fim.produto);
          expect(fim.card, "ficou a grade da 1a aba").toEqual(primeiro === "card" ? [80, 40] : [70, 30]);
        } finally {
          await fecha(a, b);
          await limpa(s);
        }
      }, 90_000);
    }
  }
});
