/**
 * E2, Tarefa 4, etapa (iii): ORDEM UNICA DE TRAVAS entre o Salvar da OC, o Salvar do produto, o Salvar do card, reabrir_custo, receber_item_oc_* e (T4-p3) reabrir_lacrado.
 * 2 conexoes REAIS (+ uma 3a que so segura a trava), COMMIT real na copia local: a semente e committada e APAGADA no fim (os erros da limpeza NAO sao engolidos: o teste falha se sobrar linha).
 * Modelo (e2-grade-card-produto-corrida): C segura o advisory do card (a 1a trava de todos os escritores comprados); A comeca e para NESSA trava (A ja segura o que pegou antes dela: o cabecalho da OC,
 * no Salvar da OC e no reabrir); so DEPOIS B comeca e tambem para (no cabecalho de A ou na mesma trava). C solta: se algum escritor pegasse as travas em outra ordem (AB/BA) o banco devolveria 40P01.
 * Cada par roda nas DUAS ordens (A,B) e (B,A), em PA e PI. Usa as funcoes VIVAS da copia (a 999740 tem de estar aplicada com o texto do repositorio): o teste NUNCA aplica migration. So na copia local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { hasDb, ehBancoLocal, dbUrl, um } from "./db";
import { T, criaGrupo, criaProduto, md5Fn, MD5_740_DEPOIS, type Fam } from "./e2-grade-helpers";

const RODA = hasDb && ehBancoLocal();
const J = JSON.stringify;
const PROP = { P: 1, M: 1 };
const g = (total: number) => ({ P: total / 2, M: total / 2 });
const cel = (total: number, recebida = 0) => ({ P: { pedida: total / 2, recebida: recebida / 2, defeito: 0 }, M: { pedida: total / 2, recebida: recebida / 2, defeito: 0 } });
const linha = (vn: number, total: number) => ({ variante_numero: vn, grades: g(total) });

const tabOc = (f: Fam) => (f === "pa" ? "ocs_p_acabado" : "ocs_importado");
const tabItem = (f: Fam) => (f === "pa" ? "ocs_p_acabado_itens" : "ocs_importado_itens");
const tabPrd = (f: Fam) => (f === "pa" ? "produtos_acabados" : "produtos_importados");
const tabVar = (f: Fam) => (f === "pa" ? "produto_acabado_variantes" : "produto_importado_variantes");
const colPrd = (f: Fam) => (f === "pa" ? "produto_acabado_id" : "produto_importado_id");
const colVu = (f: Fam) => (f === "pa" ? "valor_unitario" : "valor_unitario_m1");

type Sem = { fam: Fam; card: string; produto: string; grupo: string; oc: string; item: string; numero: string };
type Erro = { code?: string; message: string } | null;
type Op = (c: Client, s: Sem) => Promise<unknown>;

/** item como a tela o manda (estado completo): 2 cores, pedida `a` e `b`, `recebida` opcional na cor 0 */
const itemJson = (s: Sem, a: number, b: number, recebidaA = 0) => ({
  id: s.item,
  [colPrd(s.fam)]: s.produto,
  nome_produto: "E2G corrida",
  grupo_id: s.grupo,
  grade_proporcao: PROP,
  grade_detalhe: { "0": cel(a, recebidaA), "1": cel(b) },
  variantes: [{ ordem: 0, cor_id: null, cor_apelido_id: null, peso: 0, qtd: a }, { ordem: 1, cor_id: null, cor_apelido_id: null, peso: 0, qtd: b }],
  qtd_total: a + b,
  [colVu(s.fam)]: 10,
  desconto_pct: 0,
});

const OPS: Record<string, Op> = {
  oc: (c, s) =>
    s.fam === "pa"
      ? c.query("SELECT public.salvar_oc_p_acabado_itens($1::uuid, '{}'::jsonb, $2::jsonb, NULL)", [s.oc, J([itemJson(s, 100, 40)])])
      : c.query("SELECT public.salvar_oc_importado_itens($1::uuid, '{}'::jsonb, $2::jsonb, '[]'::jsonb, NULL)", [s.oc, J([itemJson(s, 100, 40)])]),
  produto: (c, s) => {
    const dados = { nome: "E2G renomeado", qtd_total: 100, grade_proporcao: PROP, grupo_id: s.grupo };
    const vars = [{ ordem: 0, cor_id: null, cor_apelido_id: null, peso: 0, qtd: 60 }, { ordem: 1, cor_id: null, cor_apelido_id: null, peso: 0, qtd: 40 }];
    return s.fam === "pa"
      ? c.query("SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, $3::jsonb)", [s.produto, J(dados), J(vars)])
      : c.query("SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, $3::jsonb, '[]'::jsonb)", [s.produto, J(dados), J(vars)]);
  },
  card: (c, s) => c.query("SELECT public.salvar_card_planejamento($1::uuid, NULL, NULL, $2::jsonb, NULL, NULL, NULL, NULL, NULL, NULL, NULL)", [s.card, J({ tecidos: [], aviamentos: [], grades: [linha(0, 80), linha(1, 40)] })]),
  // CONTROLE NEGATIVO (so o teste usa): pega as travas na ordem INVERTIDA (advisory do card e depois o cabecalho da OC); o harness tem de enxergar o 40P01 que a ordem certa nunca da
  invertido: async (c, s) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1::text))", [`cad:modelo_id:${s.card}`]);
    await c.query(`SELECT 1 FROM public.${tabOc(s.fam)} WHERE id = $1 FOR UPDATE`, [s.oc]);
  },
  reabrir: (c, s) => c.query("SELECT public.reabrir_custo($1::uuid)", [s.card]),
  // T4-p3: o NUCLEO de reabrir o lacre. O wrapper `reabrir_lacrado` so confere modulo, pagina e a chave `criacao_planejamento:fechar_lacrado` (sem trava nenhuma) e a conexao de teste nao tem papel `authenticated`
  // nem a chave gravada (nao se grava permissao em usuario da copia): todas as travas ficam no nucleo, que e o que a corrida mede.
  reabrirLacre: (c, s) => c.query("SELECT public._reabrir_lacrado_core($1::uuid)", [s.card]),
  receber: (c, s) =>
    s.fam === "pa"
      ? c.query("SELECT public.receber_item_oc_p_acabado($1::uuid, $2::uuid, '{}'::jsonb, $3::jsonb, NULL)", [s.oc, s.item, J([itemJson(s, 80, 40, 78)])])
      : c.query("SELECT public.receber_item_oc_importado($1::uuid, $2::uuid, '{}'::jsonb, $3::jsonb, '[]'::jsonb, NULL)", [s.oc, s.item, J([itemJson(s, 80, 40, 78)])]),
};

describe.skipIf(!RODA)("E2 Tarefa 4 (iii): ordem unica de travas, 2 conexoes reais, COMMIT real na copia (semente apagada no fim, sem engolir erro)", () => {
  let admin: Client;
  let userLoja = "";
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
      await c.query("ROLLBACK").catch(() => undefined); // sessao sem transacao aberta: nada a desfazer (o COMMIT real ja foi dado nos casos de sucesso)
      await c.end().catch(() => undefined);
    }
  }

  /** Semente committada: produto + card (grade 60/40), OC encomendada com 1 item ligado (pedida 80/40, ou seja, DIVERGENTE do produto: o reabrir tem o que aplicar) e, se pedido, o custo do card fechado. */
  async function semeia(fam: Fam, custoFechado: boolean, lacrado = false): Promise<Sem> {
    await admin.query("BEGIN");
    try {
      const grupo = await criaGrupo(admin);
      const p = await criaProduto(admin, { fam, grupo, qtds: [60, 40], proporcao: PROP });
      await admin.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userLoja, role: "authenticated" })]);
      await admin.query("SELECT public._e1_grade_gravar($1::uuid, $2::jsonb, NULL, 'recusa')", [p.card, J([linha(0, 60), linha(1, 40)])]);
      await admin.query("SELECT set_config('request.jwt.claims', '', true)");
      const numero = `E2C-${randomUUID().slice(0, 6)}`;
      const oc = (await um<{ id: string }>(admin, `INSERT INTO public.${tabOc(fam)} (tenant_id, numero, status) VALUES ($1, $2, 'encomendado') RETURNING id`, [T, numero])).id;
      const s0: Sem = { fam, card: p.card as string, produto: p.produto, grupo, oc, item: "", numero };
      const it = itemJson(s0, 80, 40);
      s0.item = (
        await um<{ id: string }>(
          admin,
          `INSERT INTO public.${tabItem(fam)} (tenant_id, oc_id, ordem, ${colPrd(fam)}, nome_produto, grupo_id, grade_proporcao, grade_detalhe, variantes, qtd_total, ${colVu(fam)}, status)
           VALUES ($1, $2, 1, $3, 'E2G corrida', $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, 10, 'encomendado') RETURNING id`,
          [T, oc, p.produto, grupo, J(PROP), J(it.grade_detalhe), J(it.variantes), it.qtd_total],
        )
      ).id;
      if (custoFechado) await admin.query("UPDATE public.modelos SET custo_fechado_em = now(), custo_fechado_por_nome = 'E2G' WHERE id = $1", [p.card]);
      // lacre DEPOIS do item (a OC de 80/40 nasce antes dele: o lacre congela a divergencia que o reabrir_lacrado tem de aplicar); sem JWT o gatilho "so pela RPC" deixa passar
      if (lacrado) await admin.query("UPDATE public.modelos SET lacrado = true, lacrado_em = now(), lacrado_por_nome = 'E2G' WHERE id = $1", [p.card]);
      await admin.query("COMMIT");
      return s0;
    } catch (e) {
      await admin.query("ROLLBACK");
      throw e;
    }
  }
  /** Apaga a semente; os erros NAO sao engolidos: juntados e lancados no fim, e o teste confere que nao sobrou linha. */
  async function limpa(s: Sem): Promise<void> {
    const erros: string[] = [];
    for (const q of [
      ["DELETE FROM public.cad WHERE modelo_id = $1", s.card],
      [`DELETE FROM public.${tabItem(s.fam)} WHERE oc_id = $1`, s.oc],
      [`DELETE FROM public.${tabOc(s.fam)} WHERE id = $1`, s.oc],
      [`DELETE FROM public.${tabVar(s.fam)} WHERE ${colPrd(s.fam)} = $1`, s.produto],
      [`DELETE FROM public.${tabPrd(s.fam)} WHERE id = $1`, s.produto],
      ["DELETE FROM public.modelos WHERE id = $1", s.card],
      ["DELETE FROM public.grupos_produto WHERE id = $1", s.grupo],
    ] as const) {
      try {
        await admin.query(q[0], [q[1]]);
      } catch (e) {
        erros.push(`${q[0]}: ${(e as Error).message}`);
      }
    }
    const sobra = await um<{ n: number }>(
      admin,
      `SELECT (SELECT count(*) FROM public.modelos WHERE id = $1) + (SELECT count(*) FROM public.${tabPrd(s.fam)} WHERE id = $2) + (SELECT count(*) FROM public.${tabOc(s.fam)} WHERE id = $3)
              + (SELECT count(*) FROM public.${tabItem(s.fam)} WHERE oc_id = $3) + (SELECT count(*) FROM public.cad WHERE modelo_id = $1) + (SELECT count(*) FROM public.grupos_produto WHERE id = $4) AS n`,
      [s.card, s.produto, s.oc, s.grupo],
    );
    if (erros.length || Number(sobra.n) !== 0) throw new Error(`limpeza da semente falhou (sobraram ${sobra.n} linhas): ${erros.join(" | ")}`);
  }

  beforeAll(async () => {
    admin = await conectar();
    for (const [sig, md5] of Object.entries(MD5_740_DEPOIS)) {
      const vivo = await md5Fn(admin, sig);
      if (vivo !== md5) throw new Error(`a 20261231999740 nao esta aplicada na copia com o texto do repositorio (${sig} ${vivo}) - aplique-a (o teste nunca aplica migration)`);
    }
    const u = await admin.query("SELECT id FROM public.users WHERE tenant_id = $1 ORDER BY created_at LIMIT 1", [T]);
    if (!u.rows[0]) throw new Error("precisa de um usuario da loja de teste em public.users");
    userLoja = u.rows[0].id as string;
  });
  afterAll(async () => {
    if (admin) await admin.end().catch(() => undefined);
  });

  /** quem falhou desfaz a propria transacao NA HORA (o 40P01 deixa a transacao abortada segurando as travas: a outra so anda depois do ROLLBACK) e devolve o erro */
  const desfaz = async (c: Client, e: unknown): Promise<Erro> => {
    await c.query("ROLLBACK");
    return e as { code?: string; message: string };
  };
  /** C segura o advisory do card; `primeiro` comeca e para; `segundo` comeca e para; C solta. Devolve o erro de cada um (nulo = passou) e conclui cada transacao (COMMIT real se passou). */
  async function corrida(fam: Fam, primeiro: string, segundo: string, custoFechado: boolean, lacrado = false): Promise<{ e1: Erro; e2: Erro }> {
    const s = await semeia(fam, custoFechado, lacrado);
    const cons: Client[] = [];
    let falha: unknown = null;
    let out: { e1: Erro; e2: Erro } | null = null;
    try {
      const cc = await conectar();
      cons.push(cc);
      await cc.query("BEGIN");
      await cc.query("SELECT pg_advisory_xact_lock(hashtext($1::text))", [`cad:modelo_id:${s.card}`]);
      const a = await conectar();
      cons.push(a);
      const pidA = await abre(a);
      const ra = OPS[primeiro](a, s).then(() => null, (e) => desfaz(a, e));
      await esperaBloqueada(pidA);
      const b = await conectar();
      cons.push(b);
      const pidB = await abre(b);
      const rb = OPS[segundo](b, s).then(() => null, (e) => desfaz(b, e));
      await esperaBloqueada(pidB);
      await cc.query("COMMIT");
      const e1 = await ra;
      if (!e1) await a.query("COMMIT");
      const e2 = await rb;
      if (!e2) await b.query("COMMIT");
      out = { e1, e2 };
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

  it("CONTROLE NEGATIVO: uma ordem de travas invertida (advisory do card e depois o cabecalho da OC) contra o Salvar da OC da 40P01 - o harness enxerga o deadlock", async () => {
    const { e1, e2 } = await corrida("pa", "invertido", "oc", false);
    expect([e1?.code, e2?.code].filter((x) => x === "40P01"), `invertido: ${e1?.message} | oc: ${e2?.message}`).toHaveLength(1);
  }, 90_000);

  // pares (a ordem dentro do par nao importa: roda-se nas duas) e se o custo do card fica fechado
  const PARES: [string, string, boolean, string, boolean?][] = [
    ["oc", "produto", false, "Salvar da OC x Salvar do produto"],
    ["oc", "card", false, "Salvar da OC x Salvar do card"],
    ["reabrir", "oc", true, "reabrir_custo x Salvar da OC"],
    ["receber", "reabrir", true, "receber_item_oc x reabrir_custo"],
    // T4-p3: o card nasce LACRADO (custo aberto, OC 80/40 x produto 60/40): reabrir o lacre aplica a OC e disputa as mesmas travas do Salvar da OC (cabecalho da OC, card, CAD, produto)
    ["reabrirLacre", "oc", false, "reabrir_lacrado x Salvar da OC", true],
  ];
  for (const fam of ["pa", "pi"] as const) {
    for (const [x, y, fechado, nome, lacrado] of PARES) {
      for (const [p, q] of [[x, y], [y, x]]) {
        it(`${fam.toUpperCase()}: ${nome} (${p} comeca, ${q} chega depois): nenhum 40P01 nem tempo de trava; ao menos um passa; a semente some`, async () => {
          const { e1, e2 } = await corrida(fam, p, q, fechado, lacrado === true);
          for (const [quem, e] of [[p, e1], [q, e2]] as const) {
            expect(e?.code, `${quem}: ${e?.message}`).not.toBe("40P01");
            expect(e?.code, `${quem}: ${e?.message}`).not.toBe("55P03");
            expect(e?.code, `${quem}: ${e?.message}`).not.toBe("57014");
            // T4-p3: reabrir o lacre PASSA nas duas ordens (o Salvar da OC que chega com o lacre fechado e que pode recusar com lacrado_pedido_travado)
            if (quem === "reabrirLacre") expect(e, `reabrir_lacrado falhou: ${e?.message}`).toBeNull();
          }
          expect(e1 === null || e2 === null, `os dois falharam: ${p}: ${e1?.message} | ${q}: ${e2?.message}`).toBe(true);
        }, 90_000);
      }
    }
  }
});
