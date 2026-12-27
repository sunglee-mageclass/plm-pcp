// Segurança do Deploy E, parte (b) — Tarefa 12 (20261231999807): produto (Acabado ou Importado) com GRADE REAL não se exclui.
// Decisão do dono (27/dez): bloquear com item recebido OU CQ confirmado, mesmo sem OC ("a grade real manda", a mesma regra que já trava a troca de origem).
// A trava: gatilho BEFORE DELETE `trg_aac_real_produto_excluir` nas 2 tabelas de produto (depois do Lacrado, antes da Integração): `_grade_comprado_dono(...) ->> 'estado' = 'real'`
// -> P0001 `produto_com_grade_real`, HINT = nome do produto (vazio para quem é de outra loja e não é super admin). Sem JWT passa. Os `_excluir_produto_*_core` NÃO mudam (R-6).
// Como alguém fura? Pelo wrapper, pelo `_core` e por DELETE direto (3 caminhos, PA e PI): provados abaixo, sempre com o produto SÓ com CQ confirmado e SEM OC.
// SÓ na cópia local; tudo em BEGIN…ROLLBACK. A 999807 é aplicada DENTRO da transação se ainda não estiver viva (nunca \i). Resíduo M-5 (corrida confirmar CQ × excluir): nota, sem teste.
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { criaProduto, criaOc, criaCq, outraLoja, marcaCard, type CardProduto, type Fam } from "./e2-grade-helpers";
import { SEGB807_MIG as MIG, SEGB807_DOWN as DOWN, SEGB807_DROP as DROP, SEGB807_FN as FN } from "./seg-b-807-helpers";
import { mensagemErro } from "@/lib/erro-mensagem";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const GATILHO = "trg_aac_real_produto_excluir";
const FRASE = "Este produto já tem grade real (recebido ou com CQ confirmado) e não pode ser excluído.";
const U = {
  ed: "b8070000-0000-4000-8000-0000000000e1", // COMUM: edita Produto Acabado e Produto Importado
  sem: "b8070000-0000-4000-8000-0000000000f1", // COMUM: nenhuma permissão de página
};
const tabPrd = (f: Fam) => (f === "pa" ? "produtos_acabados" : "produtos_importados");
const tabVar = (f: Fam) => (f === "pa" ? "produto_acabado_variantes" : "produto_importado_variantes");
const colVar = (f: Fam) => (f === "pa" ? "produto_acabado_id" : "produto_importado_id");
const wrapper = (f: Fam) => (f === "pa" ? "excluir_produto_acabado" : "excluir_produto_importado");
const nucleo = (f: Fam) => (f === "pa" ? "_excluir_produto_acabado_core" : "_excluir_produto_importado_core");

type Passo = { erro: null | { code: string; message: string; detail: string; hint: string }; n: number; rows: any[] };
type Montado = CardProduto & { nome: string };

/** Aplica a 999807 dentro da transação do teste se o gatilho ainda não existe nas 2 tabelas (sem o arquivo os testes falham de verdade: é o RED). */
async function prepara(c: Client): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '180s'");
  await c.query("SET LOCAL lock_timeout = '10s'");
  const viva = await um<{ n: number }>(
    c, `SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = $1 AND NOT tgisinternal AND tgrelid IN ('public.produtos_acabados'::regclass, 'public.produtos_importados'::regclass)`, [GATILHO]);
  if (viva.n < 2 && existsSync(ROOT + MIG)) await aplicarArquivo(c, MIG);
  await c.query("SELECT set_config('request.jwt.claims', '', true)");
  for (const m of ["criacao", "produto_acabado", "produto_importado", "entrada_saida", "producao"]) {
    await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, m]);
  }
  await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, USER_TESTE]); // o super admin do teste fica na Loja Teste
  for (const [k, uid] of Object.entries(U)) {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [uid, T, `${uid}@teste`, `Segb807 ${k}`]);
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
  }
  for (const pg of ["criacao_produto_acabado", "criacao_produto_importado"]) {
    await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [U.ed, T, pg]);
  }
}

/** Roda `sql` como `uid` num SAVEPOINT. `auth` = papel authenticated (RLS, GRANT e portão de página valem); `claims` = só o JWT, como dono do banco; `uid` nulo = sem JWT. */
async function roda(c: Client, uid: string | null, modo: "auth" | "claims", sql: string, params: unknown[] = []): Promise<Passo> {
  await c.query("SAVEPOINT sp_segb807");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);
    if (modo === "auth") await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params as any[]);
    await c.query("RESET ROLE");
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    await c.query("RELEASE SAVEPOINT sp_segb807");
    return { erro: null, n: r.rowCount ?? 0, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT sp_segb807"); // desfaz papel e claims (SET LOCAL)
    await c.query("RELEASE SAVEPOINT sp_segb807");
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    return { erro: { code: String(e.code ?? ""), message: String(e.message ?? ""), detail: String(e.detail ?? ""), hint: String(e.hint ?? "") }, n: 0, rows: [] };
  }
}

type Cena = "cq" | "recebido" | "provisoria" | "livre" | "semcard";
/** Produto de 2 cores + (salvo `semcard`) o card. `cq` = CQ CONFIRMADO e SEM OC; `recebido` = item de OC recebido; `provisoria` = só a real provisória da Explosão (CAD com grade real, CQ pendente, sem item recebido). */
async function monta(c: Client, fam: Fam, cena: Cena): Promise<Montado> {
  const p = await criaProduto(c, { fam, qtds: [60, 40], proporcao: { P: 1, M: 1 }, semCard: cena === "semcard" });
  const nome = (await um<{ nome: string }>(c, `SELECT nome FROM public.${tabPrd(fam)} WHERE id = $1`, [p.produto])).nome;
  if (cena === "cq") await criaCq(c, p.card!, "confirmado");
  if (cena === "recebido") await criaOc(c, p, "recebido", `SEGB807-${randomUUID().slice(0, 8)}`, T);
  if (cena === "provisoria") {
    const cad = await criaCq(c, p.card!, "pendente");
    await c.query(`INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real) VALUES ($1, 0, '{"P":1,"M":1}'::jsonb, '{"P":3,"M":4}'::jsonb, 2, 7)`, [cad]);
  }
  return { ...p, nome };
}
const estado = async (c: Client, p: CardProduto) => (await um<{ e: string }>(c, "SELECT public._grade_comprado_dono($1, $2) ->> 'estado' AS e", [p.fam, p.produto])).e;
const existe = async (c: Client, p: CardProduto) => (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${tabPrd(p.fam)} WHERE id = $1`, [p.produto])).n === 1;
const nVariantes = async (c: Client, p: CardProduto) => (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${tabVar(p.fam)} WHERE ${colVar(p.fam)} = $1`, [p.produto])).n;
const intacto = async (c: Client, p: Montado) => {
  expect(await existe(c, p), "o produto continua").toBe(true);
  expect(await nVariantes(c, p), "as variantes continuam").toBe(2);
  expect((await um<{ m: string | null }>(c, `SELECT modelo_id AS m FROM public.${tabPrd(p.fam)} WHERE id = $1`, [p.produto])).m, "o produto continua ligado ao card").toBe(p.card);
};
const recusa = (nome: string) => ({ code: "P0001", msg: "produto_com_grade_real", hint: nome });
const lerRecusa = (r: Passo) => ({ code: r.erro?.code, msg: r.erro?.message, hint: r.erro?.hint });

describe.skipIf(!RODA)("seg-b-produto-grade-real (999807) - produto com grade real nao se exclui", () => {
  for (const fam of ["pa", "pi"] as const) {
    describe(`${fam.toUpperCase()}: produto SO com CQ confirmado e SEM OC`, () => {
      it("o palco e verdadeiro: o estado da grade e `real` e nao existe item de OC (passo 1: CQ confirmado sem item vale real)", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "cq");
          expect(await estado(c, p)).toBe("real");
          const itens = await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${fam === "pa" ? "ocs_p_acabado_itens" : "ocs_importado_itens"} WHERE ${colVar(fam)} = $1`, [p.produto]);
          expect(itens.n).toBe(0);
        });
      });

      it("caminho (a) WRAPPER como usuario da loja: recusa P0001 produto_com_grade_real (HINT = nome); produto e variantes intactos; a tela mostra a frase em portugues", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "cq");
          const r = await roda(c, U.ed, "auth", `SELECT public.${wrapper(fam)}($1)`, [p.produto]);
          expect(lerRecusa(r)).toEqual(recusa(p.nome));
          await intacto(c, p);
          // o que a tela mostra no Excluir (`mensagemErro`): o nome do produto na frente da frase
          expect(mensagemErro({ code: r.erro!.code, message: r.erro!.message, details: r.erro!.detail, hint: r.erro!.hint }, "Erro ao excluir.")).toBe(`${p.nome}: ${FRASE}`);
        });
      });

      it("caminho (b) _CORE: authenticated nao executa (42501); como dono do banco COM o JWT da pessoa nas claims, a mesma recusa; intactos", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "cq");
          const semExec = await roda(c, U.ed, "auth", `SELECT public.${nucleo(fam)}($1)`, [p.produto]);
          expect(semExec.erro?.code).toBe("42501");
          expect(semExec.erro?.message).toMatch(/permission denied/i);
          const r = await roda(c, U.ed, "claims", `SELECT public.${nucleo(fam)}($1)`, [p.produto]);
          expect(lerRecusa(r)).toEqual(recusa(p.nome));
          await intacto(c, p);
        });
      });

      it("caminho (c) DELETE direto: authenticated nao tem DELETE na tabela (42501); como dono do banco COM o JWT nas claims, a mesma recusa; intactos", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "cq");
          const semGrant = await roda(c, U.ed, "auth", `DELETE FROM public.${tabPrd(fam)} WHERE id = $1`, [p.produto]);
          expect(semGrant.erro?.code).toBe("42501");
          expect(semGrant.erro?.message).toMatch(/permission denied for table/i);
          const r = await roda(c, U.ed, "claims", `DELETE FROM public.${tabPrd(fam)} WHERE id = $1`, [p.produto]);
          expect(lerRecusa(r)).toEqual(recusa(p.nome));
          await intacto(c, p);
        });
      });

      it("super admin tambem e recusado; sem JWT passa (migration, servidor, cron) e leva as variantes junto (CASCADE de sempre)", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "cq");
          const sup = await roda(c, USER_TESTE, "auth", `SELECT public.${wrapper(fam)}($1)`, [p.produto]);
          expect(lerRecusa(sup)).toEqual(recusa(p.nome));
          await intacto(c, p);
          const semJwt = await roda(c, null, "claims", `DELETE FROM public.${tabPrd(fam)} WHERE id = $1`, [p.produto]);
          expect({ erro: semJwt.erro, n: semJwt.n }, "sem JWT passa").toEqual({ erro: null, n: 1 });
          expect(await existe(c, p)).toBe(false);
          expect(await nVariantes(c, p), "as variantes saem junto").toBe(0);
        });
      });

      it("quem e de OUTRA loja nao recebe o nome (HINT vazio); da propria loja recebe", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "cq");
          const fora = await outraLoja(c);
          // ordem natural: o gatilho do Lacrado dispara ANTES (aab < aac) e ja recusa quem e de outra loja, sem nome (nada vaza e nao ha oraculo); o produto fica
          const natural = await roda(c, fora.user, "claims", `DELETE FROM public.${tabPrd(fam)} WHERE id = $1`, [p.produto]);
          expect(natural.erro, "outra loja e recusada").not.toBeNull();
          expect(natural.erro!.hint, "sem o nome do produto").toBe("");
          await intacto(c, p);
          // a funcao desta tarefa sozinha (Lacrado desligado so nesta transacao, o ROLLBACK o devolve) tambem esconde o nome de quem e de outra loja
          await c.query(`ALTER TABLE public.${tabPrd(fam)} DISABLE TRIGGER trg_aab_lacrado_produto_excluir`);
          const rf = await roda(c, fora.user, "claims", `DELETE FROM public.${tabPrd(fam)} WHERE id = $1`, [p.produto]);
          expect(lerRecusa(rf)).toEqual({ code: "P0001", msg: "produto_com_grade_real", hint: "" });
          const rd = await roda(c, U.ed, "claims", `DELETE FROM public.${tabPrd(fam)} WHERE id = $1`, [p.produto]);
          expect(rd.erro?.hint).toBe(p.nome);
          await intacto(c, p);
        });
      });

      it("furos 3 e 4: desligar o produto do card antes recusa vinculo_com_oc; excluir o CARD antes recusa pela FK do CAD (23503); o produto segue protegido", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "cq");
          const desliga = await roda(c, U.ed, "claims", `UPDATE public.${tabPrd(fam)} SET modelo_id = NULL WHERE id = $1`, [p.produto]);
          expect(desliga.erro?.message, "estado diferente de livre: o vinculo nao se desfaz").toBe("vinculo_com_oc");
          const apagaCard = await roda(c, U.ed, "claims", "DELETE FROM public.modelos WHERE id = $1", [p.card]);
          expect(apagaCard.erro?.code, "CQ confirmado implica CAD, e o CAD segura o card").toBe("23503");
          await intacto(c, p);
          const r = await roda(c, U.ed, "auth", `SELECT public.${wrapper(fam)}($1)`, [p.produto]);
          expect(lerRecusa(r)).toEqual(recusa(p.nome));
        });
      });

      it("sem EDITAR a pagina do produto vence o portao de permissao (sem_permissao_pagina), nao a grade real", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "cq");
          const r = await roda(c, U.sem, "auth", `SELECT public.${wrapper(fam)}($1)`, [p.produto]);
          expect(r.erro?.code).toBe("42501");
          expect(r.erro?.message).toMatch(/^sem_permissao_pagina/);
          await intacto(c, p);
        });
      });
    });

    describe(`${fam.toUpperCase()}: o que NAO muda`, () => {
      it("item recebido: vence a recusa de sempre (\"Desvincule a OC ...\"), o gatilho nem e alcancado", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "recebido");
          expect(await estado(c, p)).toBe("real");
          const r = await roda(c, U.ed, "auth", `SELECT public.${wrapper(fam)}($1)`, [p.produto]);
          expect(r.erro?.code).toBe("P0001");
          expect(r.erro?.message).toMatch(/^Desvincule a OC/);
          await intacto(c, p);
        });
      });

      it("grade real so PROVISORIA da Explosao (CAD com grade real, CQ pendente, sem recebimento): exclui como hoje", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "provisoria");
          expect(await estado(c, p)).toBe("livre");
          const r = await roda(c, U.ed, "auth", `SELECT public.${wrapper(fam)}($1)`, [p.produto]);
          expect(r.erro).toBeNull();
          expect(await existe(c, p)).toBe(false);
        });
      });

      it("produto sem card e produto livre (sem OC, sem CQ) excluem como hoje", async () => {
        await withTx(async (c) => {
          await prepara(c);
          for (const cena of ["semcard", "livre"] as const) {
            const p = await monta(c, fam, cena);
            const r = await roda(c, U.ed, "auth", `SELECT public.${wrapper(fam)}($1)`, [p.produto]);
            expect({ cena, erro: r.erro }, `${cena} exclui`).toEqual({ cena, erro: null });
            expect(await existe(c, p)).toBe(false);
          }
        });
      });

      it("CQ so PENDENTE (sem item recebido) nao e grade real: exclui; confirmar o CQ depois passa a recusar (o caminho legitimo e desfazer o CQ primeiro)", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "livre");
          const cad = await criaCq(c, p.card!, "pendente");
          expect(await estado(c, p)).toBe("livre");
          await c.query("UPDATE public.controle_qualidade SET status = 'confirmado', confirmado_at = now() WHERE cad_id = $1", [cad]);
          expect(await estado(c, p)).toBe("real");
          expect(lerRecusa(await roda(c, U.ed, "auth", `SELECT public.${wrapper(fam)}($1)`, [p.produto]))).toEqual(recusa(p.nome));
          await c.query("UPDATE public.controle_qualidade SET status = 'pendente', confirmado_at = NULL WHERE cad_id = $1", [cad]);
          expect((await roda(c, U.ed, "auth", `SELECT public.${wrapper(fam)}($1)`, [p.produto])).erro).toBeNull();
          expect(await existe(c, p)).toBe(false);
        });
      });
    });
  }

  it("card lacrado E produto com grade real: vence o Lacrado (ele dispara antes: aab < aac)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const p = await monta(c, "pa", "cq");
      await marcaCard(c, p.card!, { lacrado: true });
      const r = await roda(c, U.ed, "auth", `SELECT public.${wrapper("pa")}($1)`, [p.produto]);
      expect(r.erro?.code).toBe("42501");
      expect(r.erro?.message).toBe("lacrado_card_excluir");
      await intacto(c, p);
    });
  });

  it("EXECUTE e desenho: a funcao do gatilho e DEFINER com search_path = public e sem EXECUTE para PUBLIC, anon nem authenticated; gatilho BEFORE DELETE por linha, ligado, nas 2 tabelas, depois do Lacrado e antes da Integracao", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const r = await um<{ pub: boolean; anon: boolean; auth: boolean; def: boolean; cfg: string }>(
        c,
        `SELECT has_function_privilege('public', to_regprocedure($1), 'EXECUTE') AS pub, has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon,
                has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth, p.prosecdef AS def, p.proconfig::text AS cfg
           FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [FN]);
      expect(r, "a funcao existe").toBeTruthy();
      expect(r).toEqual({ pub: false, anon: false, auth: false, def: true, cfg: "{search_path=public}" });
      for (const tab of ["produtos_acabados", "produtos_importados"]) {
        const trg = await um<{ tgtype: number; en: string; fn: boolean }>(
          c, `SELECT t.tgtype::int AS tgtype, t.tgenabled AS en, (t.tgfoid = to_regprocedure($3)) AS fn FROM pg_trigger t WHERE t.tgrelid = ('public.' || $1)::regclass AND t.tgname = $2`, [tab, GATILHO, FN]);
        expect(trg, tab).toEqual({ tgtype: 11, en: "O", fn: true }); // 11 = ROW + BEFORE + DELETE
        const ord = (await c.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = ('public.' || $1)::regclass AND NOT tgisinternal AND (tgtype & 8) = 8 AND (tgtype & 2) = 2 ORDER BY tgname`, [tab])).rows.map((x) => x.tgname as string);
        const ix = (n: string) => ord.indexOf(n);
        expect(ix("trg_aab_lacrado_produto_excluir"), `${tab}: o Lacrado roda antes`).toBeGreaterThanOrEqual(0);
        expect(ix("trg_aab_lacrado_produto_excluir")).toBeLessThan(ix(GATILHO));
        expect(ix(GATILHO)).toBeLessThan(ix("trg_zz_integracao_trava"));
      }
    });
  });

  it("os _core de excluir NAO mudaram (R-6): o texto vivo e o de antes (md5 fixado por urg-r13)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = async (sig: string) => (await um<{ m: string }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
      expect((await m("public._excluir_produto_acabado_core(uuid)")).startsWith("d70fee66")).toBe(true);
      expect((await m("public._excluir_produto_importado_core(uuid)")).startsWith("44472997")).toBe(true);
    });
  });

  it("ciclo ida -> _down (FREIO: passa-direto) -> _down_drop (confirmacao + recusa se outra funcao cita) -> ida de novo", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await aplicarArquivo(c, MIG); // idempotente: a segunda ida nao muda nada
      const p = await monta(c, "pa", "cq");
      expect(lerRecusa(await roda(c, U.ed, "auth", `SELECT public.${wrapper("pa")}($1)`, [p.produto])), "ida: recusa").toEqual(recusa(p.nome));
      await expect(aplicarArquivo(c, DROP), "o _down_drop recusa sem confirmacao").rejects.toThrow(/confirm/i);
      await aplicarArquivo(c, DOWN);
      for (const tab of ["produtos_acabados", "produtos_importados"]) {
        expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid = ('public.' || $1)::regclass AND tgname = $2", [tab, GATILHO])).n, `o FREIO deixa o gatilho ligado em ${tab}`).toBe(1);
      }
      const livre = await roda(c, U.ed, "auth", `SELECT public.${wrapper("pa")}($1)`, [p.produto]);
      expect(livre.erro, "FREIO: passa-direto").toBeNull();
      expect(await existe(c, p)).toBe(false);
      // outra funcao citando a do gatilho: o DROP recusa
      await c.query("SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)");
      await c.query("SAVEPOINT sp_cita");
      await c.query(`CREATE FUNCTION public._segb807_cita() RETURNS int LANGUAGE sql AS $f$ SELECT 1 /* fn_seg_produto_grade_real */ $f$`);
      await expect(aplicarArquivo(c, DROP)).rejects.toThrow(/cita/i);
      await c.query("ROLLBACK TO SAVEPOINT sp_cita");
      await aplicarArquivo(c, DROP);
      expect((await um<{ o: string | null }>(c, "SELECT to_regprocedure($1)::text AS o", [FN])).o, "funcao apagada").toBeNull();
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = $1 AND NOT tgisinternal", [GATILHO])).n, "gatilhos apagados").toBe(0);
      await c.query("SELECT set_config('app.confirmo_apagar_seg_b', '', true)");
      await aplicarArquivo(c, MIG); // ida de novo
      const p2 = await monta(c, "pi", "cq");
      expect(lerRecusa(await roda(c, U.ed, "auth", `SELECT public.${wrapper("pi")}($1)`, [p2.produto])), "ida de novo: recusa").toEqual(recusa(p2.nome));
    });
  });
});
