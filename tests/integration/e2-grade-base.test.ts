/**
 * E2 (grade do Produto Acabado/Importado <-> card em mao dupla, Deploy E parte d) - Tarefa 1: a BASE (`20261231999710_e2_grade_base.sql`).
 * Sete funcoes internas: produto do card, dono da grade (real | oc | livre), formas canonicas, conferencia da proporcao, linhas do produto e a trava unica.
 *
 * Na transacao do teste (BEGIN...ROLLBACK, copia local): ciclo ida -> _down -> _down_drop -> ida, EXECUTE fechado, canon, dono (incluindo o CQ confirmado, ruling P-5),
 * confere, linhas do produto, posse da trava (42501) e reentrancia. Na CORRIDA (2+ conexoes, COMMIT de verdade, marca E2G, sai tudo no fim; pula com aviso se a migration
 * nao estiver aplicada de verdade na copia): a trava recusada NAO pega advisory nem trava de linha, a ordem das travas e a mesma em qualquer ordem de pedido (sem 40P01).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, um, ehBancoLocal } from "./db";
import { conecta, dispara, esperaBloqueio, pidDe } from "./lacrado-corrida-helpers";
import {
  FUNCOES_BASE, MD5_BASE, T, aplicaE2, criaCq, criaGrupo, criaOc, criaProduto, idaVoltaE2, jwt, marcaCard, md5Fn, outraLoja, seguraAdvisory, semGatilhoUmProduto, tenta,
} from "./e2-grade-helpers";
import { randomUUID } from "node:crypto";

const RODA = hasDb && ehBancoLocal();
const ida = (c: Client) => aplicaE2(c, "999710", "ida");
const q1 = async (c: Client, sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows[0].r;
const J = (v: unknown) => JSON.stringify(v);
const confere = (c: Client, grupo: string | null, prop: unknown, linhas: unknown) =>
  c.query("SELECT public._grade_comprado_confere($1::uuid, $2::jsonb, $3::jsonb)", [grupo, J(prop), linhas === null ? null : J(linhas)]);
const dono = (c: Client, fam: string, produto: string | null) => q1(c, "SELECT public._grade_comprado_dono($1, $2::uuid) AS r", [fam, produto]);
const linhas = (c: Client, fam: string, produto: string | null) => q1(c, "SELECT public._grade_comprado_linhas_do_produto($1, $2::uuid) AS r", [fam, produto]);
const travar = (c: Client, cards: (string | null)[] | null, fam: string | null, prods: (string | null)[] | null) =>
  c.query("SELECT public._grade_comprado_travar($1::uuid[], $2, $3::uuid[])", [cards, fam, prods]);

describe.skipIf(!RODA)("e2-grade-base (999710) - base de leitura e trava unica", () => {
  it("ciclo ida -> _down -> _down_drop -> ida: md5 exatos, drop sem GUC recusa, drop recusa se outra funcao citar a base", async () => {
    await withTx(async (c) => {
      const confereMd5 = async (esperado: boolean) => {
        for (const f of FUNCOES_BASE) expect(await md5Fn(c, f), f).toBe(esperado ? MD5_BASE[f] : null);
      };
      const r = await idaVoltaE2(c, "999710", {
        depoisIda: () => confereMd5(true),
        depoisDown: () => confereMd5(true), // o _down nao tem o que devolver: so confere
        depoisDrop: () => confereMd5(false),
        depoisIdaDeNovo: () => confereMd5(true),
      });
      expect(r.semGuc?.code).toBe("P0001");
      expect(r.semGuc?.message).toContain("confirmo_apagar_e2_grade");
      // uma funcao de fora que cita a base faz o _down_drop recusar
      await c.query("CREATE FUNCTION public._e2g_cita() RETURNS int LANGUAGE sql AS $$ SELECT 1 /* _grade_comprado_dono */ $$");
      await c.query("SELECT set_config('app.confirmo_apagar_e2_grade', 'sim', true)");
      const recusa = await tenta(c, () => aplicaE2(c, "999710", "drop"));
      expect(recusa?.code).toBe("P0001");
      expect(recusa?.message).toContain("_e2g_cita");
    });
  });

  it("EXECUTE fechado para PUBLIC, anon e authenticated nas 7 (DEFINER, search_path = public); authenticated chamando recebe 42501", async () => {
    await withTx(async (c) => {
      await ida(c);
      for (const f of FUNCOES_BASE) {
        for (const papel of ["public", "anon", "authenticated"]) {
          expect((await c.query("SELECT has_function_privilege($1, to_regprocedure($2), 'EXECUTE') AS ok", [papel, f])).rows[0].ok, `${papel} ${f}`).toBe(false);
        }
        const p = (await c.query("SELECT p.prosecdef AS d, p.proconfig::text AS cfg FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [f])).rows[0];
        expect(p.d, f).toBe(true);
        expect(p.cfg, f).toBe("{search_path=public}");
      }
      await c.query("SET LOCAL ROLE authenticated");
      const e = await tenta(c, () => c.query("SELECT public._grade_comprado_canon('{}'::jsonb)"));
      await c.query("RESET ROLE");
      expect(e?.code).toBe("42501");
    });
  });

  it("canon: so inteiro > 0 (numero ou texto numerico, fracao arredoda); prop_canon: so peso > 0", async () => {
    await withTx(async (c) => {
      await ida(c);
      const canon = (v: unknown) => q1(c, "SELECT public._grade_comprado_canon($1::jsonb) AS r", [J(v)]);
      expect(await canon({ P: "25", M: 50.4, G: 0.4, GG: 0, XG: "abc", S: -3, U: null, V: true, W: [1] })).toEqual({ P: 25, M: 50 });
      expect(await canon([1, 2])).toEqual({});
      expect((await c.query("SELECT public._grade_comprado_canon(NULL) AS r")).rows[0].r).toEqual({});
      expect((await c.query(`SELECT public._grade_comprado_canon('{"P":"25.0","M":25.0}'::jsonb)::text AS r`)).rows[0].r).toBe('{"M": 25, "P": 25}'); // sem ".0"
      const prop = (v: unknown) => q1(c, "SELECT public._grade_comprado_prop_canon($1::jsonb) AS r", [J(v)]);
      expect(await prop({ P: 1, M: "2", G: 0, X: -1, Y: "zz", Z: null })).toEqual({ P: 1, M: 2 });
      expect(await prop("x")).toEqual({});
    });
  });

  it("produto_do_card: pa, pi e card sem produto (0 linhas)", async () => {
    await withTx(async (c) => {
      await ida(c);
      const pa = await criaProduto(c, { fam: "pa" });
      const pi = await criaProduto(c, { fam: "pi" });
      const solto = (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'E2G interno', 'interno') RETURNING id", [T])).id;
      const ler = async (card: string | null) => (await c.query("SELECT familia, produto_id FROM public._grade_comprado_produto_do_card($1::uuid)", [card])).rows;
      expect(await ler(pa.card)).toEqual([{ familia: "pa", produto_id: pa.produto }]);
      expect(await ler(pi.card)).toEqual([{ familia: "pi", produto_id: pi.produto }]);
      expect(await ler(solto)).toEqual([]);
      expect(await ler(null)).toEqual([]);
    });
  });

  for (const fam of ["pa", "pi"] as const) {
    it(`dono (${fam}): livre, oc, real (recebido), custo_fechado/lacrado do card, sem card, familia invalida`, async () => {
      await withTx(async (c) => {
        await ida(c);
        const livre = await criaProduto(c, { fam });
        expect(await dono(c, fam, livre.produto)).toEqual({ estado: "livre", oc_id: null, oc_numero: null, item_id: null, modelo_id: livre.card, custo_fechado: false, lacrado: false });
        const enc = await criaProduto(c, { fam });
        const oc = await criaOc(c, enc, "encomendado", `E2G-${fam}-1`);
        expect(await dono(c, fam, enc.produto)).toEqual({ estado: "oc", oc_id: oc.oc, oc_numero: `E2G-${fam}-1`, item_id: oc.item, modelo_id: enc.card, custo_fechado: false, lacrado: false });
        const rec = await criaProduto(c, { fam });
        const oc2 = await criaOc(c, rec, "recebido", `E2G-${fam}-2`);
        expect((await dono(c, fam, rec.produto)).estado).toBe("real");
        expect((await dono(c, fam, rec.produto)).item_id).toBe(oc2.item);
        // custo fechado e lacrado vem do card
        await marcaCard(c, enc.card!, { custoFechado: true });
        expect(await dono(c, fam, enc.produto)).toMatchObject({ estado: "oc", custo_fechado: true, lacrado: false });
        await marcaCard(c, enc.card!, { lacrado: true });
        expect(await dono(c, fam, enc.produto)).toMatchObject({ custo_fechado: true, lacrado: true });
        // sem card
        const semCard = await criaProduto(c, { fam, semCard: true });
        expect(await dono(c, fam, semCard.produto)).toEqual({ estado: "livre", oc_id: null, oc_numero: null, item_id: null, modelo_id: null, custo_fechado: false, lacrado: false });
        const ocSem = await criaOc(c, semCard, "encomendado", `E2G-${fam}-3`);
        expect(await dono(c, fam, semCard.produto)).toMatchObject({ estado: "oc", modelo_id: null, item_id: ocSem.item });
        // produto que nao existe: livre
        expect((await dono(c, fam, randomUUID())).estado).toBe("livre");
        const e = await tenta(c, () => dono(c, "xx", livre.produto));
        expect(e?.code).toBe("P0001");
        expect(e?.message).toContain("grade_comprado_familia");
      });
    });

    it(`dono (${fam}) - ruling P-5: CQ do card confirmado = real mesmo sem item recebido; pendente (ou so o Pos confirmado) nao`, async () => {
      await withTx(async (c) => {
        await ida(c);
        const confirmado = await criaProduto(c, { fam });
        await criaCq(c, confirmado.card!, "confirmado");
        expect(await dono(c, fam, confirmado.produto)).toMatchObject({ estado: "real", oc_id: null, item_id: null, modelo_id: confirmado.card });
        const comOc = await criaProduto(c, { fam });
        const oc = await criaOc(c, comOc, "encomendado", `E2G-${fam}-cq`);
        await criaCq(c, comOc.card!, "confirmado");
        expect(await dono(c, fam, comOc.produto)).toMatchObject({ estado: "real", oc_numero: `E2G-${fam}-cq`, item_id: oc.item });
        const pendente = await criaProduto(c, { fam });
        await criaCq(c, pendente.card!, "pendente");
        expect((await dono(c, fam, pendente.produto)).estado).toBe("livre");
        const soPos = await criaProduto(c, { fam });
        await criaCq(c, soPos.card!, "pendente", "confirmado");
        expect((await dono(c, fam, soPos.produto)).estado).toBe("livre");
      });
    });
  }

  it("confere: passa na proporcao, recusa fora dela (com o esperado), canon no que chega, soma 0, acessorio e proporcao vazia", async () => {
    await withTx(async (c) => {
      await ida(c);
      const g = await criaGrupo(c);
      const acessorio = await criaGrupo(c, true);
      const prop = { P: 1, M: 2, G: 1 };
      await confere(c, g, prop, [{ variante_numero: 1, grades: { P: 25, M: 50, G: 25 } }]);
      const fora = await tenta(c, () => confere(c, g, prop, [{ variante_numero: 1, grades: { P: 30, M: 45, G: 25 } }]));
      expect(fora?.code).toBe("P0001");
      expect(fora?.message).toBe('grade_fora_proporcao: v1 esperado {"G": 25, "M": 50, "P": 25}');
      await confere(c, g, prop, [{ variante_numero: 1, grades: { P: "25", M: 50, G: 25, GG: 0 } }]); // canon
      await confere(c, g, prop, [{ variante_numero: 1, grades: { P: 0 } }, { variante_numero: 2, grades: {} }]); // soma 0
      await confere(c, g, prop, null);
      await confere(c, g, prop, []);
      // a 1a linha errada manda no texto (v2 aqui)
      const segunda = await tenta(c, () => confere(c, g, prop, [{ variante_numero: 1, grades: { P: 1, M: 2, G: 1 } }, { variante_numero: 2, grades: { P: 4 } }]));
      expect(segunda?.message).toBe('grade_fora_proporcao: v2 esperado {"G": 1, "M": 2, "P": 1}');
      // acessorio: so a chave UN, qualquer proporcao
      await confere(c, acessorio, prop, [{ variante_numero: 1, grades: { UN: 7 } }]);
      await confere(c, acessorio, {}, [{ variante_numero: 1, grades: { UN: 7 } }]);
      const acErr = await tenta(c, () => confere(c, acessorio, prop, [{ variante_numero: 1, grades: { P: 7 } }]));
      expect(acErr?.message).toBe('grade_fora_proporcao: v1 esperado {"UN": 7}');
      // nao-acessorio sem proporcao e com pecas: esperado {} (tambem com todos os pesos 0)
      for (const semProp of [{}, { P: 0, M: 0 }]) {
        const e = await tenta(c, () => confere(c, g, semProp, [{ variante_numero: 3, grades: { P: 5 } }]));
        expect(e?.code).toBe("P0001");
        expect(e?.message).toBe("grade_fora_proporcao: v3 esperado {}");
      }
      await confere(c, null, prop, [{ variante_numero: 1, grades: { P: 25, M: 50, G: 25 } }]); // grupo nulo = nao acessorio
      const ruim = await tenta(c, () => c.query("SELECT public._grade_comprado_confere($1::uuid, $2::jsonb, '{\"a\":1}'::jsonb)", [g, J(prop)]));
      expect(ruim?.message).toContain("grade_linhas_invalidas");
      const semNum = await tenta(c, () => confere(c, g, prop, [{ grades: { P: 1 } }]));
      expect(semNum?.message).toContain("grade_linhas_invalidas");
    });
  });

  for (const fam of ["pa", "pi"] as const) {
    it(`linhas_do_produto (${fam}): cor com qtd 0 nao entra, sem tamanho 0, ordem, acessorio, sem proporcao`, async () => {
      await withTx(async (c) => {
        await ida(c);
        const g = await criaGrupo(c);
        const um1 = await criaProduto(c, { fam, grupo: g, qtds: [1] });
        expect(await linhas(c, fam, um1.produto)).toEqual([{ variante_numero: 0, grades: { M: 1 } }]); // {P:1,M:2,G:1} com qtd 1 -> so o M
        const zerada = await criaProduto(c, { fam, grupo: g, qtds: [0, 4] });
        expect(await linhas(c, fam, zerada.produto)).toEqual([{ variante_numero: 1, grades: { P: 1, M: 2, G: 1 } }]);
        const ordem = await criaProduto(c, { fam, grupo: g, qtds: [8, 0, 4] });
        expect(((await linhas(c, fam, ordem.produto)) as any[]).map((l) => l.variante_numero)).toEqual([0, 2]);
        const todasZero = await criaProduto(c, { fam, grupo: g, qtds: [0, 0] });
        expect(await linhas(c, fam, todasZero.produto)).toEqual([]);
        const semProp = await criaProduto(c, { fam, grupo: g, qtds: [5], proporcao: {} });
        const e = await tenta(c, () => linhas(c, fam, semProp.produto));
        expect(e?.code).toBe("P0001");
        expect(e?.message).toBe("grade_sem_proporcao");
        const semPropZerada = await criaProduto(c, { fam, grupo: g, qtds: [0], proporcao: {} });
        expect(await linhas(c, fam, semPropZerada.produto)).toEqual([]); // sem peca, nada a recusar
        const zeros = await criaProduto(c, { fam, grupo: g, qtds: [5], proporcao: { P: 0 } });
        expect((await tenta(c, () => linhas(c, fam, zeros.produto)))?.message).toBe("grade_sem_proporcao"); // todos os pesos 0 = sem proporcao (como o confere)
        const acessorio = await criaGrupo(c, true);
        const ac = await criaProduto(c, { fam, grupo: acessorio, qtds: [7], proporcao: {} });
        expect(await linhas(c, fam, ac.produto)).toEqual([{ variante_numero: 0, grades: { UN: 7 } }]);
        expect(await linhas(c, fam, randomUUID())).toEqual([]);
      });
    });
  }

  it("travar (posse): outra loja, produto de outra loja, id inexistente e familia ausente recusam; a propria loja, os nulos e o kit passam; reentrante e prende as travas", async () => {
    await withTx(async (c) => {
      await ida(c);
      const outra = await outraLoja(c);
      const meu = await outraLoja(c); // usuario comum da "loja do dono dos dados": cria-se um 2o tenant e leva-se o card junto
      // a semente nao pode deixar a trava consultiva dos cards presa (o gatilho de um produto por card a pega ao ligar o produto): este teste mede quem trava o card
      const [pa, pi] = await semGatilhoUmProduto(c, async () => [await criaProduto(c, { tenant: meu.tenant }), await criaProduto(c, { tenant: meu.tenant, fam: "pi" })] as const);
      await c.query("INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2)", [meu.tenant, pa.card]);
      const cadId = (await um<{ id: string }>(c, "SELECT id FROM public.cad WHERE modelo_id = $1", [pa.card])).id;
      const MSG = "grade_comprado_sem_posse";

      // sem JWT (kit): nao confere, mas trava
      await travar(c, [pa.card, null], "pa", [pa.produto, null]);
      expect(await seguraAdvisory(c, `cad:modelo_id:${pa.card}`)).toBe(true);
      expect(await seguraAdvisory(c, cadId)).toBe(true);
      expect(await seguraAdvisory(c, `cad:modelo_id:${pi.card}`)).toBe(false);
      // nulos e vazios
      await travar(c, null, null, null);
      await travar(c, [null], "pa", [null]);
      await travar(c, [], null, []);

      // a propria loja passa, 2x (reentrante), com card e produto das duas familias
      await jwt(c, meu.user);
      await travar(c, [pa.card, pi.card, pa.card], "pa", [pa.produto]);
      await travar(c, [pa.card, pi.card], "pa", [pa.produto]);
      await travar(c, [pi.card], "pi", [pi.produto]);
      // familia ausente ou invalida com produto
      for (const fam of [null, "xx"]) {
        const e = await tenta(c, () => travar(c, [pa.card], fam, [pa.produto]));
        expect(e?.code, String(fam)).toBe("P0001");
        expect(e?.message).toContain("grade_comprado_familia");
      }

      // outra loja: card, produto, mistura, inexistente - o mesmo 42501 e o mesmo texto
      await jwt(c, outra.user);
      const casos: [string, () => Promise<unknown>][] = [
        ["card alheio", () => travar(c, [pa.card], null, null)],
        ["produto alheio", () => travar(c, null, "pa", [pa.produto])],
        ["produto alheio (pi)", () => travar(c, null, "pi", [pi.produto])],
        ["mistura", () => travar(c, [pa.card, pi.card], "pa", [pa.produto])],
      ];
      for (const [nome, fn] of casos) {
        const e = await tenta(c, fn);
        expect(e?.code, nome).toBe("42501");
        expect(e?.message, nome).toContain(MSG);
      }
      await jwt(c, meu.user);
      const inex = await tenta(c, () => travar(c, [pa.card, randomUUID()], null, null));
      expect(inex?.code).toBe("42501");
      expect(inex?.message).toContain(MSG);
      const inexProd = await tenta(c, () => travar(c, [pa.card], "pa", [pa.produto, randomUUID()]));
      expect(inexProd?.code).toBe("42501");
      // familia errada para o produto: o produto 'pi' nao e achado em 'pa'
      const fam = await tenta(c, () => travar(c, [pi.card], "pa", [pi.produto]));
      expect(fam?.code).toBe("42501");
    });
  });
});

// ───────────────────────────────────────────── corrida (2+ conexoes, COMMIT de verdade) ─────────────────────────────────────────────
type Cena = { cards: string[]; prods: string[]; cads: string[]; usuario: string; users: string[] };
const lowerHigher = (cena: Cena) => {
  const idx = [0, 1].sort((a, b) => (cena.cards[a] < cena.cards[b] ? -1 : 1));
  return { lo: idx[0], hi: idx[1] };
};

describe.skipIf(!RODA)("e2-grade-base (999710) - corrida: a trava recusada nao toma trava; a ordem das travas nao cruza (sem 40P01)", () => {
  let admin: Client | null = null;
  let cena: Cena | null = null;
  let motivoPulo = "";

  beforeAll(async () => {
    try {
      admin = await conecta();
    } catch (e) {
      motivoPulo = `sem conexao na copia local: ${(e as Error).message}`;
      return;
    }
    for (const f of FUNCOES_BASE) {
      if ((await md5Fn(admin, f)) !== MD5_BASE[f]) {
        motivoPulo = `a migration 20261231999710 nao esta aplicada de verdade na copia (${f}): aplique com psql -v ON_ERROR_STOP=1 -f e rode de novo`;
        return;
      }
    }
    const outraLojaId = (await um<{ id: string }>(admin, "SELECT id FROM public.tenants WHERE id <> $1 ORDER BY id LIMIT 1", [T])).id;
    const c: Cena = { cards: [], prods: [], cads: [], usuario: randomUUID(), users: [] };
    cena = c;
    for (let i = 0; i < 2; i++) {
      const p = await criaProduto(admin, { fam: "pa", qtds: [4] });
      c.cards.push(p.card!);
      c.prods.push(p.produto);
      c.cads.push(await criaCq(admin, p.card!, "pendente"));
    }
    await admin.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [c.usuario, `${c.usuario}@e2g.teste`]);
    c.users.push(c.usuario);
    await admin.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'E2G corrida', 'user')", [c.usuario, outraLojaId, `${c.usuario}@e2g.teste`]);
  });

  afterAll(async () => {
    if (!admin) return;
    const falhas: string[] = [];
    if (cena) {
      const passos: [string, string, unknown[]][] = [
        ["cq", "DELETE FROM public.controle_qualidade WHERE cad_id = ANY($1::uuid[])", [cena.cads]],
        ["cad", "DELETE FROM public.cad WHERE modelo_id = ANY($1::uuid[])", [cena.cards]],
        ["variantes", "DELETE FROM public.produto_acabado_variantes WHERE produto_acabado_id = ANY($1::uuid[])", [cena.prods]],
        ["produtos", "DELETE FROM public.produtos_acabados WHERE id = ANY($1::uuid[])", [cena.prods]],
        ["cards", "DELETE FROM public.modelos WHERE id = ANY($1::uuid[])", [cena.cards]],
        ["users", "DELETE FROM public.users WHERE id = ANY($1::uuid[])", [cena.users]],
        ["auth", "DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [cena.users]],
        ["auditoria", "DELETE FROM public.audit_log WHERE registro_id = ANY($1::uuid[]) OR user_id = ANY($2::uuid[])", [[...cena.cards, ...cena.prods, ...cena.cads, ...cena.users], cena.users]],
      ];
      for (const [nome, sql, p] of passos) await admin.query(sql, p as any[]).catch((e) => falhas.push(`${nome}: ${(e as Error).message}`));
    }
    await admin.end().catch(() => {});
    if (falhas.length > 0) throw new Error(`limpeza da corrida E2G incompleta: ${falhas.join(" | ")}`);
  });

  const SQL_TRAVAR = "SELECT public._grade_comprado_travar($1::uuid[], 'pa', $2::uuid[]) AS r";
  const pulaSe = (ctx: { skip: () => void }) => {
    if (motivoPulo || !cena) {
      console.warn(`[e2-grade-base] corrida PULADA: ${motivoPulo || "sem cena"}`);
      ctx.skip();
    }
  };

  it("loja: com o JWT de outra loja a trava recusa 42501 SEM esperar nem tomar trava (mesmo com tudo travado por outra conexao); controle: sem JWT ela espera", async (ctx) => {
    pulaSe(ctx);
    const c = cena!;
    const B = await conecta();
    const A = await conecta();
    try {
      // B segura todas as travas dos 2 cards e 2 produtos
      await B.query("BEGIN");
      for (const id of c.cards) await B.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`cad:modelo_id:${id}`]);
      for (const id of c.cads) await B.query("SELECT pg_advisory_xact_lock(hashtext($1))", [id]);
      await B.query("SELECT 1 FROM public.modelos WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE", [c.cards]);
      await B.query("SELECT 1 FROM public.produtos_acabados WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE", [c.prods]);

      await A.query("BEGIN");
      await A.query("SELECT set_config('request.jwt.claims', $1, true)", [J({ sub: c.usuario, role: "authenticated" })]);
      await A.query("SET LOCAL lock_timeout = '3s'");
      const t0 = Date.now();
      const r = await dispara(A, SQL_TRAVAR, [c.cards, c.prods]);
      const ms = Date.now() - t0;
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.code).toBe("42501");
        expect(r.msg).toContain("grade_comprado_sem_posse");
      }
      expect(ms, "recusou sem esperar nenhuma trava").toBeLessThan(1500);
      await A.query("ROLLBACK");

      // controle: sem JWT a MESMA chamada espera a trava do B (55P03 pelo lock_timeout) - prova que o B realmente segura tudo
      await A.query("BEGIN");
      await A.query("SET LOCAL lock_timeout = '400ms'");
      const ctrl = await dispara(A, SQL_TRAVAR, [c.cards, c.prods]);
      expect(ctrl.ok).toBe(false);
      if (!ctrl.ok) expect(ctrl.code).toBe("55P03");
      await A.query("ROLLBACK");
    } finally {
      await B.query("ROLLBACK").catch(() => {});
      await A.query("ROLLBACK").catch(() => {});
      await A.end().catch(() => {});
      await B.end().catch(() => {});
    }
  });

  it("ordem: pedida na ordem inversa, a trava comeca pelo MENOR id (bloqueada, 0 advisory na mao); no fim prende advisory do card e do CAD, linha do card e do produto", async (ctx) => {
    pulaSe(ctx);
    const c = cena!;
    const { lo, hi } = lowerHigher(c);
    const A = await conecta();
    const B = await conecta();
    const O = await conecta();
    try {
      await A.query("BEGIN");
      await A.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`cad:modelo_id:${c.cards[lo]}`]);
      await B.query("BEGIN");
      const pidB = await pidDe(B);
      const pB = dispara(B, SQL_TRAVAR, [[c.cards[hi], c.cards[lo]], [c.prods[hi], c.prods[lo]]]);
      expect(await esperaBloqueio(O, pidB), "B ficou bloqueado no card de MENOR id").toBe(true);
      const granted = (await O.query("SELECT count(*)::int AS n FROM pg_locks WHERE pid = $1 AND locktype = 'advisory' AND granted", [pidB])).rows[0].n;
      expect(granted, "B nao pegou o card de maior id antes de esperar o menor").toBe(0);
      await A.query("COMMIT");
      const rB = await pB;
      expect(rB.ok, rB.ok ? "" : `${rB.code} ${rB.msg}`).toBe(true);
      // B segue na transacao: as 4 camadas estao presas
      for (const id of c.cards) expect(await seguraAdvisory(B, `cad:modelo_id:${id}`)).toBe(true);
      for (const id of c.cads) expect(await seguraAdvisory(B, id)).toBe(true);
      const nowait = async (sql: string, ids: string[]) => {
        await O.query("BEGIN");
        try {
          const e = await tenta(O, () => O.query(`${sql} FOR UPDATE NOWAIT`, [ids]));
          return e?.code;
        } finally {
          await O.query("ROLLBACK");
        }
      };
      expect(await nowait("SELECT 1 FROM public.modelos WHERE id = ANY($1::uuid[])", c.cards)).toBe("55P03");
      expect(await nowait("SELECT 1 FROM public.produtos_acabados WHERE id = ANY($1::uuid[])", c.prods)).toBe("55P03");
      await B.query("COMMIT");
      // solta tudo no commit
      expect(await nowait("SELECT 1 FROM public.modelos WHERE id = ANY($1::uuid[])", c.cards)).toBeUndefined();
    } finally {
      for (const x of [A, B]) await x.query("ROLLBACK").catch(() => {});
      for (const x of [A, B, O]) await x.end().catch(() => {});
    }
  });

  it("40P01: duas conexoes pedindo os mesmos 2 cards em ordem invertida, 20 vezes, nunca dao deadlock; o controle (ordem ingenua) da 40P01", async (ctx) => {
    pulaSe(ctx);
    const c = cena!;
    const A = await conecta();
    const B = await conecta();
    try {
      for (const x of [A, B]) await x.query("SET deadlock_timeout = '100ms'");
      for (let i = 0; i < 20; i++) {
        await A.query("BEGIN");
        await B.query("BEGIN");
        const roda = (x: Client, ordem: number[]) =>
          dispara(x, SQL_TRAVAR, [ordem.map((k) => c.cards[k]), ordem.map((k) => c.prods[k])]).then(async (r) => {
            await x.query(r.ok ? "COMMIT" : "ROLLBACK");
            return r;
          });
        const [rA, rB] = await Promise.all([roda(A, [0, 1]), roda(B, [1, 0])]);
        expect(rA.ok, rA.ok ? "" : `${rA.code} ${rA.msg}`).toBe(true);
        expect(rB.ok, rB.ok ? "" : `${rB.code} ${rB.msg}`).toBe(true);
      }
      // controle: a ordem "como veio" cruza e a deteccao pega (prova que o teste teria visto)
      await A.query("BEGIN");
      await B.query("BEGIN");
      const naive = (x: Client, a: string, b: string) =>
        dispara(x, "SELECT pg_advisory_xact_lock(hashtext($1)), pg_sleep(0.4), pg_advisory_xact_lock(hashtext($2))", [`cad:modelo_id:${a}`, `cad:modelo_id:${b}`]).then(async (r) => {
          await x.query("ROLLBACK");
          return r;
        });
      const rs = await Promise.all([naive(A, c.cards[0], c.cards[1]), naive(B, c.cards[1], c.cards[0])]);
      expect(rs.filter((r) => !r.ok && r.code === "40P01").length, "uma das duas morreu por deadlock").toBe(1);
    } finally {
      for (const x of [A, B]) await x.query("ROLLBACK").catch(() => {});
      for (const x of [A, B]) await x.end().catch(() => {});
    }
  });
});
