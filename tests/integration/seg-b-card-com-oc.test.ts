// Segurança do Deploy E, parte (b) — Tarefa 4 (20261231999803): card com produto em OC (pedido de compra) NÃO se exclui.
// Decisão do dono (27/dez): bloquear a exclusão do card enquanto o produto (Acabado ou Importado) estiver numa OC, encomendada OU recebida.
// O FURO (provado pelo levantamento L1): DELETE direto em `modelos` apagava o card; o produto ficava com `modelo_id` nulo e o item da OC seguia sem card.
// A trava: gatilho BEFORE DELETE `trg_aac_oc_card_excluir` (depois do portão de página e do Lacrado, antes da Integração) -> 42501 `card_com_oc`,
// DETAIL = número da OC, HINT = nome do card (vazios para quem é de outra loja e não é super admin). Sem JWT passa (migration, servidor, cron).
// A tela lê "quais cards têm OC" pela RPC `cards_com_oc` (o embed do produto devolve vazio SEM erro com o módulo desligado).
// SÓ na cópia local; tudo em BEGIN…ROLLBACK (a corrida de 2 conexões está em seg-b-card-com-oc-corrida.test.ts). A 999803 é aplicada DENTRO da transação se ainda
// não estiver viva (nunca \i).
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { criaProduto, criaOc, marcaCard, outraLoja, type CardProduto, type Fam } from "./e2-grade-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MIG = "supabase/migrations/20261231999803_seg_b_card_com_oc.sql";
const DOWN = "supabase/rollback/20261231999803_seg_b_card_com_oc_down.sql";
const DROP = "supabase/rollback/20261231999803_seg_b_card_com_oc_down_drop.sql";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FN = "public.fn_seg_card_com_oc()";
const GATILHO = "trg_aac_oc_card_excluir";
const U = {
  ed: "b8030000-0000-4000-8000-0000000000e1", // COMUM: edita o Planejamento
  sem: "b8030000-0000-4000-8000-0000000000f1", // COMUM: nenhuma permissão de página
};

type Passo = { erro: null | { code: string; message: string; detail: string; hint: string }; n: number; rows: any[] };

/** Aplica a 999803 dentro da transação do teste se o gatilho ainda não existe (sem o arquivo os testes falham de verdade: é o RED). */
async function prepara(c: Client): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '180s'");
  await c.query("SET LOCAL lock_timeout = '10s'");
  const viva = await um<{ v: boolean }>(
    c, `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = $1 AND NOT tgisinternal) AS v`, [GATILHO]);
  if (!viva.v && existsSync(ROOT + MIG)) await aplicarArquivo(c, MIG);
  await c.query("SELECT set_config('request.jwt.claims', '', true)");
  for (const m of ["criacao", "produto_acabado", "produto_importado", "entrada_saida", "producao"]) {
    await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, m]);
  }
  await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, USER_TESTE]); // o super admin do teste fica na Loja Teste
  for (const [k, uid] of Object.entries(U)) {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [uid, T, `${uid}@teste`, `Segb803 ${k}`]);
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
  }
  await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_planejamento', true, true)`, [U.ed, T]);
}

/** Roda `sql` como `uid` num SAVEPOINT. `auth` = papel authenticated (RLS e portão de página valem); `claims` = só o JWT, como dono do banco (RLS e portão de página não valem); `uid` nulo = sem JWT. */
async function roda(c: Client, uid: string | null, modo: "auth" | "claims", sql: string, params: unknown[] = []): Promise<Passo> {
  await c.query("SAVEPOINT sp_segb803");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);
    if (modo === "auth") await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params as any[]);
    await c.query("RESET ROLE");
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    await c.query("RELEASE SAVEPOINT sp_segb803");
    return { erro: null, n: r.rowCount ?? 0, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT sp_segb803"); // desfaz papel e claims (SET LOCAL)
    await c.query("RELEASE SAVEPOINT sp_segb803");
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    return { erro: { code: String(e.code ?? ""), message: String(e.message ?? ""), detail: String(e.detail ?? ""), hint: String(e.hint ?? "") }, n: 0, rows: [] };
  }
}
const apagaCard = (c: Client, uid: string | null, modo: "auth" | "claims", card: string) => roda(c, uid, modo, "DELETE FROM public.modelos WHERE id = $1", [card]);

const tabPrd = (f: Fam) => (f === "pa" ? "produtos_acabados" : "produtos_importados");
const tabItem = (f: Fam) => (f === "pa" ? "ocs_p_acabado_itens" : "ocs_importado_itens");
const existeCard = async (c: Client, card: string) => (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.modelos WHERE id = $1", [card])).n === 1;
const cardDoProduto = async (c: Client, p: CardProduto) => (await um<{ m: string | null }>(c, `SELECT modelo_id AS m FROM public.${tabPrd(p.fam)} WHERE id = $1`, [p.produto])).m;
const nomeDoCard = async (c: Client, card: string) => (await um<{ nome: string }>(c, "SELECT nome FROM public.modelos WHERE id = $1", [card])).nome;
const numeroNovo = () => `SEGB803-${randomUUID().slice(0, 8)}`;

/** Card + produto (+ OC se `oc`), tudo como dono do banco; uma linha de grade no card para provar que nada some. */
async function monta(c: Client, fam: Fam, oc: "encomendado" | "recebido" | null, o: { tenant?: string } = {}): Promise<CardProduto & { numero: string | null; item: string | null; gradeId: string }> {
  const p = await criaProduto(c, { fam, tenant: o.tenant, qtds: [60, 40], proporcao: { P: 1, M: 1 } });
  const gradeId = (await um<{ id: string }>(c, `INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 0, '{"P":1,"M":1}'::jsonb, 2) RETURNING id`, [p.card])).id;
  if (!oc) return { ...p, numero: null, item: null, gradeId };
  const numero = numeroNovo();
  const r = await criaOc(c, p, oc, numero, o.tenant ?? T);
  return { ...p, numero, item: r.item, gradeId };
}
const intactos = async (c: Client, p: CardProduto & { item: string | null; gradeId: string }) => {
  expect(await existeCard(c, p.card!), "o card continua").toBe(true);
  expect(await cardDoProduto(c, p), "o produto continua ligado ao card").toBe(p.card);
  expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.modelo_grades WHERE id = $1", [p.gradeId])).n, "a grade do card continua").toBe(1);
  if (p.item) expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${tabItem(p.fam)} WHERE id = $1`, [p.item])).n, "o item da OC continua").toBe(1);
};

describe.skipIf(!RODA)("seg-b-card-com-oc (999803) - card com produto em OC nao se exclui", () => {
  for (const fam of ["pa", "pi"] as const) {
    for (const status of ["encomendado", "recebido"] as const) {
      it(`${fam.toUpperCase()}: produto em OC ${status} -> DELETE recusa 42501 card_com_oc (DETAIL = n da OC, HINT = nome do card); card, grade, produto e item intactos`, async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, status);
          // CAD do card: com item recebido a FK do CAD daria 23503; o gatilho vem ANTES e a mensagem amigavel vence
          await c.query("INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2)", [T, p.card]);
          const r = await apagaCard(c, U.ed, "auth", p.card!);
          expect(r.erro, "tem de recusar").not.toBeNull();
          expect({ code: r.erro!.code, msg: r.erro!.message, detail: r.erro!.detail, hint: r.erro!.hint }).toEqual({
            code: "42501", msg: "card_com_oc", detail: p.numero, hint: await nomeDoCard(c, p.card!),
          });
          await intactos(c, p);
        });
      });
    }
  }

  it("passam: card sem produto, card interno e card com produto SEM OC (PA e PI)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const semProduto = (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, 'revenda') RETURNING id", [T, "SEGB803 sem produto"])).id;
      const interno = (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, 'interno') RETURNING id", [T, "SEGB803 interno"])).id;
      const paLivre = await monta(c, "pa", null);
      const piLivre = await monta(c, "pi", null);
      for (const [nome, id] of [["sem produto", semProduto], ["interno", interno], ["PA sem OC", paLivre.card], ["PI sem OC", piLivre.card]] as const) {
        const r = await apagaCard(c, U.ed, "auth", id!);
        expect({ nome, erro: r.erro, n: r.n }, `${nome} exclui`).toEqual({ nome, erro: null, n: 1 });
        expect(await existeCard(c, id!)).toBe(false);
      }
    });
  });

  it("lote: 1 card com OC no meio de cards livres recusa o comando inteiro (nenhum some)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const livre = await monta(c, "pa", null);
      const comOc = await monta(c, "pi", "encomendado");
      const r = await roda(c, U.ed, "auth", "DELETE FROM public.modelos WHERE id = ANY($1::uuid[])", [[livre.card, comOc.card]]);
      expect(r.erro?.message).toBe("card_com_oc");
      expect(r.erro?.detail).toBe(comOc.numero);
      expect(await existeCard(c, livre.card!), "o card livre tambem fica (statement inteiro)").toBe(true);
      await intactos(c, comOc);
    });
  });

  it("super admin tambem e recusado (R-2); sem JWT passa (migration, servidor, cron) e o item da OC segue", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const p = await monta(c, "pa", "encomendado");
      const sup = await apagaCard(c, USER_TESTE, "auth", p.card!);
      expect({ code: sup.erro?.code, msg: sup.erro?.message, detail: sup.erro?.detail }).toEqual({ code: "42501", msg: "card_com_oc", detail: p.numero });
      await intactos(c, p);
      const semJwt = await apagaCard(c, null, "claims", p.card!);
      expect({ erro: semJwt.erro, n: semJwt.n }, "sem JWT passa").toEqual({ erro: null, n: 1 });
      expect(await existeCard(c, p.card!)).toBe(false);
      expect(await cardDoProduto(c, p), "o produto fica sem card (FK SET NULL)").toBeNull();
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${tabItem("pa")} WHERE id = $1`, [p.item])).n, "o item da OC segue").toBe(1);
    });
  });

  it("outra loja nao recebe numero nem nome (DETAIL e HINT vazios); da propria loja recebe", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const p = await monta(c, "pa", "encomendado");
      const fora = await outraLoja(c);
      // so o JWT (como dono do banco): a RLS esconderia o card de quem e de outra loja; aqui o gatilho e provado direto
      const rf = await apagaCard(c, fora.user, "claims", p.card!);
      expect({ code: rf.erro?.code, msg: rf.erro?.message, detail: rf.erro?.detail, hint: rf.erro?.hint }).toEqual({ code: "42501", msg: "card_com_oc", detail: "", hint: "" });
      const rd = await apagaCard(c, U.ed, "claims", p.card!);
      expect({ detail: rd.erro?.detail, hint: rd.erro?.hint }).toEqual({ detail: p.numero, hint: await nomeDoCard(c, p.card!) });
      await intactos(c, p);
    });
  });

  it("usuario sem EDITAR o Planejamento recebe sem_permissao_pagina (o portao de pagina vem antes)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const p = await monta(c, "pa", "encomendado");
      const r = await apagaCard(c, U.sem, "auth", p.card!);
      expect(r.erro?.code).toBe("42501");
      expect(r.erro?.message).toMatch(/^sem_permissao_pagina/);
      await intactos(c, p);
    });
  });

  it("card lacrado E com OC: vence lacrado_card_excluir (o Lacrado dispara antes)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const p = await monta(c, "pa", "encomendado");
      await marcaCard(c, p.card!, { lacrado: true });
      const r = await apagaCard(c, U.ed, "auth", p.card!);
      expect({ code: r.erro?.code, msg: r.erro?.message }).toEqual({ code: "42501", msg: "lacrado_card_excluir" });
      await intactos(c, p);
    });
  });

  for (const fam of ["pa", "pi"] as const) {
    it(`${fam.toUpperCase()}: tirar o produto da OC e excluir o card passa`, async () => {
      await withTx(async (c) => {
        await prepara(c);
        const p = await monta(c, fam, "encomendado");
        expect((await apagaCard(c, U.ed, "auth", p.card!)).erro?.message).toBe("card_com_oc");
        await c.query(`DELETE FROM public.${tabItem(fam)} WHERE id = $1`, [p.item]);
        const r = await apagaCard(c, U.ed, "auth", p.card!);
        expect({ erro: r.erro, n: r.n }).toEqual({ erro: null, n: 1 });
        expect(await existeCard(c, p.card!)).toBe(false);
      });
    });
  }

  describe("cards_com_oc (a fonte da tela)", () => {
    const CHAMA = "SELECT modelo_id::text AS m, oc_numero AS n FROM public.cards_com_oc($1::uuid[]) ORDER BY 2";

    it("devolve o numero da OC dos cards da loja (encomendada e recebida, PA e PI), nada dos livres e nada de card de outra loja; o numero e o MESMO do DETAIL da recusa", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const a = await monta(c, "pa", "encomendado");
        const b = await monta(c, "pi", "recebido");
        const livre = await monta(c, "pa", null);
        const fora = await outraLoja(c);
        const deFora = await monta(c, "pa", "encomendado", { tenant: fora.tenant });
        const ids = [a.card, b.card, livre.card, deFora.card];
        const r = await roda(c, U.ed, "auth", CHAMA, [ids]);
        expect(r.erro).toBeNull();
        expect(Object.fromEntries(r.rows.map((x) => [x.m, x.n]))).toEqual({ [a.card!]: a.numero, [b.card!]: b.numero });
        // mesma fonte do gatilho
        for (const p of [a, b]) {
          const del = await apagaCard(c, U.ed, "auth", p.card!);
          expect(del.erro?.detail, "DETAIL da recusa = numero da RPC").toBe(r.rows.find((x) => x.m === p.card)!.n);
        }
        // quem e de outra loja pergunta pelos cards da Loja Teste: nada; pelos da propria: acha
        const rf = await roda(c, fora.user, "auth", CHAMA, [ids]);
        expect(rf.erro).toBeNull();
        expect(rf.rows).toEqual([{ m: deFora.card, n: deFora.numero }]);
      });
    });

    it("sem login: recusa nao_autenticado (42501) e anon nem executa; lista vazia/nula devolve 0 linhas", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const p = await monta(c, "pa", "encomendado");
        const semLogin = await roda(c, null, "auth", CHAMA, [[p.card]]);
        expect({ code: semLogin.erro?.code, msg: semLogin.erro?.message }).toEqual({ code: "42501", msg: "nao_autenticado" });
        await c.query("SAVEPOINT sp_anon");
        await c.query("SET LOCAL ROLE anon");
        const anon = await c.query(CHAMA, [[p.card]]).then(() => null, (e) => e);
        await c.query("ROLLBACK TO SAVEPOINT sp_anon");
        expect(anon?.code, "anon: permission denied").toBe("42501");
        expect(String(anon?.message)).toMatch(/permission denied/i);
        expect((await roda(c, U.ed, "auth", CHAMA, [[]])).rows).toEqual([]);
        expect((await roda(c, U.ed, "auth", CHAMA, [null])).rows).toEqual([]);
      });
    });

    it("com o modulo Produto Acabado DESLIGADO o embed some sem erro, mas cards_com_oc ainda devolve o numero (e a razao de ela existir)", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const p = await monta(c, "pa", "encomendado");
        await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object('produto_acabado', false) WHERE tenant_id = $1", [T]);
        const embed = await roda(c, U.ed, "auth", "SELECT id FROM public.produtos_acabados WHERE id = $1", [p.produto]);
        expect({ erro: embed.erro, linhas: embed.rows.length }, "o embed devolve vazio SEM erro").toEqual({ erro: null, linhas: 0 });
        const r = await roda(c, U.ed, "auth", CHAMA, [[p.card]]);
        expect(r.erro).toBeNull();
        expect(r.rows).toEqual([{ m: p.card, n: p.numero }]);
      });
    });

    it("no maximo 2.000 ids por chamada: 2.000 passam, 2.001 = P0001 cards_com_oc_muitos", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const ids = (n: number) => Array.from({ length: n }, () => randomUUID());
        const ok = await roda(c, U.ed, "auth", CHAMA, [ids(2000)]);
        expect({ erro: ok.erro, n: ok.rows.length }).toEqual({ erro: null, n: 0 });
        const muitos = await roda(c, U.ed, "auth", CHAMA, [ids(2001)]);
        expect({ code: muitos.erro?.code, msg: muitos.erro?.message }).toEqual({ code: "P0001", msg: "cards_com_oc_muitos" });
      });
    });
  });

  it("EXECUTE: so o wrapper cards_com_oc e de authenticated; o nucleo e a funcao do gatilho nao tem EXECUTE para PUBLIC, anon nem authenticated; DEFINER com search_path = public", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const sigs = { gatilho: FN, nucleo: "public._cards_com_oc_core(uuid[])", wrapper: "public.cards_com_oc(uuid[])" };
      for (const [nome, sig] of Object.entries(sigs)) {
        const r = await um<{ pub: boolean; anon: boolean; auth: boolean; def: boolean; cfg: string }>(
          c,
          `SELECT has_function_privilege('public', to_regprocedure($1), 'EXECUTE') AS pub, has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon,
                  has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth, p.prosecdef AS def, p.proconfig::text AS cfg
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [sig]);
        expect(r, `${nome} existe`).toBeTruthy();
        expect({ nome, pub: r.pub, anon: r.anon, auth: r.auth, def: r.def, cfg: r.cfg }).toEqual({ nome, pub: false, anon: false, auth: nome === "wrapper", def: true, cfg: "{search_path=public}" });
      }
      const trg = await um<{ tgtype: number; en: string; fn: boolean }>(
        c, `SELECT t.tgtype::int AS tgtype, t.tgenabled AS en, (t.tgfoid = to_regprocedure($2)) AS fn FROM pg_trigger t WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = $1`, [GATILHO, FN]);
      expect(trg).toEqual({ tgtype: 11, en: "O", fn: true }); // 11 = ROW + BEFORE + DELETE
      // ordem: depois do portao de pagina e do Lacrado, antes da Integracao e da captura da versao
      const ord = (await c.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND NOT tgisinternal AND (tgtype & 8) = 8 ORDER BY tgname`)).rows.map((x) => x.tgname as string);
      const ix = (n: string) => ord.indexOf(n);
      expect(ix("trg_aaa_seg_pagina")).toBeLessThan(ix("trg_aab_lacrado_card_excluir"));
      expect(ix("trg_aab_lacrado_card_excluir")).toBeLessThan(ix(GATILHO));
      expect(ix(GATILHO)).toBeLessThan(ix("trg_zz_integracao_trava_del"));
      expect(ix(GATILHO)).toBeLessThan(ix("trg_modelo_versao_congelar_captura"));
    });
  });

  it("ciclo ida -> _down (FREIO: passa-direto) -> _down_drop (confirmacao + recusa se outra funcao cita) -> ida de novo", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await aplicarArquivo(c, MIG); // idempotente: a segunda ida nao muda nada
      const p = await monta(c, "pa", "encomendado");
      expect((await apagaCard(c, U.ed, "auth", p.card!)).erro?.message, "ida: recusa").toBe("card_com_oc");
      await expect(aplicarArquivo(c, DROP), "o _down_drop recusa sem confirmacao").rejects.toThrow(/confirm/i);
      await aplicarArquivo(c, DOWN);
      expect(await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = $1", [GATILHO]), "o FREIO deixa o gatilho ligado").toEqual({ n: 1 });
      const livre = await apagaCard(c, U.ed, "auth", p.card!);
      expect({ erro: livre.erro, n: livre.n }, "FREIO: passa-direto").toEqual({ erro: null, n: 1 });
      // outra funcao citando a do gatilho: o DROP recusa
      await c.query("SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)");
      await c.query("SAVEPOINT sp_cita");
      await c.query(`CREATE FUNCTION public._segb803_cita() RETURNS int LANGUAGE sql AS $f$ SELECT 1 /* fn_seg_card_com_oc */ $f$`);
      await expect(aplicarArquivo(c, DROP)).rejects.toThrow(/cita/i);
      await c.query("ROLLBACK TO SAVEPOINT sp_cita");
      await aplicarArquivo(c, DROP);
      for (const sig of [FN, "public._cards_com_oc_core(uuid[])", "public.cards_com_oc(uuid[])"]) {
        expect((await um<{ o: string | null }>(c, "SELECT to_regprocedure($1)::text AS o", [sig])).o, `${sig} apagada`).toBeNull();
      }
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = $1", [GATILHO])).n).toBe(0);
      await c.query("SELECT set_config('app.confirmo_apagar_seg_b', '', true)");
      await aplicarArquivo(c, MIG); // ida de novo
      const p2 = await monta(c, "pi", "recebido");
      expect((await apagaCard(c, U.ed, "auth", p2.card!)).erro?.message, "ida de novo: recusa").toBe("card_com_oc");
    });
  });
});
