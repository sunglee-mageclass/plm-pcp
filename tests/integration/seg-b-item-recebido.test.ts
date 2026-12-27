// Segurança do Deploy E, parte (b) — Tarefa 15 (20261231999808): item de OC (Produto Acabado ou Importado) JÁ RECEBIDO não se desliga do produto.
// O furo (revisão da T13): "Desvincular OC" (`vincular_oc_*(oc, NULL)`) zerava o produto de uma OC de 1 item sem olhar o recebimento; o produto saía de `real` para `livre` e passava a se excluir
// (contornava a 999807 e a regra "depois do recebimento ou do CQ, a real nunca é tocada"). A trava: gatilho BEFORE UPDATE OF <coluna do produto> `trg_aae_item_recebido_produto` nas 2 tabelas de itens:
// com JWT, item com `status = 'recebido'` (valor ANTES do UPDATE) que tinha produto e o produto muda (nulo ou outro) → P0001 `item_recebido_produto`. Sem JWT passa.
// FICAM FORA, de propósito: ligar item avulso legado já recebido (produto nulo → produto) e regravar o MESMO produto (todo Salvar da OC faz isso). Nenhum `_core` muda.
// Como alguém fura? Wrapper, `_core`, Salvar da OC (produto trocado) e UPDATE direto, PA e PI: provados abaixo. SÓ na cópia local; tudo em BEGIN…ROLLBACK (a 999808 é aplicada DENTRO da transação).
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { criaProduto, criaOc, type CardProduto, type Fam } from "./e2-grade-helpers";
import { SEGB807_MIG, segB807Viva } from "./seg-b-807-helpers";
import { mensagemErro } from "@/lib/erro-mensagem";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231999808_seg_b_item_recebido_produto.sql";
const DOWN = "supabase/rollback/20261231999808_seg_b_item_recebido_produto_down.sql";
const DROP = "supabase/rollback/20261231999808_seg_b_item_recebido_produto_down_drop.sql";
const FN = "public.fn_seg_item_recebido_produto()";
const GATILHO = "trg_aae_item_recebido_produto";
const MD5_IDA = "07c570067198b3d116ffb0aa3eb5dcbd";
const MD5_FREIO = "b3dfd7acee88d576a2992bfedae3bd2a";
const FRASE = "Este item da OC já foi recebido e não pode ser desligado do produto.";
const U = { ed: "b8080000-0000-4000-8000-0000000000e1" }; // COMUM: edita Produto Acabado, Produto Importado e as 2 entradas de OC
const itens = (f: Fam) => (f === "pa" ? "ocs_p_acabado_itens" : "ocs_importado_itens");
const colProd = (f: Fam) => (f === "pa" ? "produto_acabado_id" : "produto_importado_id");
const tabPrd = (f: Fam) => (f === "pa" ? "produtos_acabados" : "produtos_importados");
const vincula = (f: Fam) => (f === "pa" ? "vincular_oc_p_acabado" : "vincular_oc_importado");
const nucleoVincula = (f: Fam) => (f === "pa" ? "_vincular_oc_p_acabado_core" : "_vincular_oc_importado_core");
const excluiPrd = (f: Fam) => (f === "pa" ? "excluir_produto_acabado" : "excluir_produto_importado");

type Passo = { erro: null | { code: string; message: string; detail: string; hint: string }; n: number; rows: any[] };

/** Aplica a 999808 (e a 999807, de que a prova "a 807 continua recusando" precisa) DENTRO da transação do teste se ainda não estão vivas. Sem o arquivo da 808 os testes falham de verdade: é o RED. */
async function prepara(c: Client): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '180s'");
  await c.query("SET LOCAL lock_timeout = '10s'");
  if (!(await segB807Viva(c)) && existsSync(ROOT + SEGB807_MIG)) await aplicarArquivo(c, SEGB807_MIG);
  const viva = await um<{ n: number }>(
    c, `SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = $1 AND NOT tgisinternal AND tgrelid IN ('public.ocs_p_acabado_itens'::regclass, 'public.ocs_importado_itens'::regclass)`, [GATILHO]);
  if (viva.n < 2 && existsSync(ROOT + MIG)) await aplicarArquivo(c, MIG);
  await c.query("SELECT set_config('request.jwt.claims', '', true)");
  for (const m of ["criacao", "produto_acabado", "produto_importado", "entrada_saida", "producao"]) {
    await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, m]);
  }
  await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, USER_TESTE]); // o super admin do teste fica na Loja Teste
  await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [U.ed, `${U.ed}@teste`]);
  await c.query(
    `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'Segb808 ed', 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`, [U.ed, T, `${U.ed}@teste`]);
  await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U.ed]);
  for (const pg of ["criacao_produto_acabado", "criacao_produto_importado", "entrada_oc_p_acabado", "entrada_oc_importado"]) {
    await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [U.ed, T, pg]);
  }
}

/** Roda `sql` como `uid` num SAVEPOINT. `auth` = papel authenticated (RLS, GRANT e portão de página valem); `claims` = só o JWT, como dono do banco; `uid` nulo = sem JWT. */
async function roda(c: Client, uid: string | null, modo: "auth" | "claims", sql: string, params: unknown[] = []): Promise<Passo> {
  await c.query("SAVEPOINT sp_segb808");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);
    if (modo === "auth") await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params as any[]);
    await c.query("RESET ROLE");
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    await c.query("RELEASE SAVEPOINT sp_segb808");
    return { erro: null, n: r.rowCount ?? 0, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT sp_segb808"); // desfaz papel e claims (SET LOCAL)
    await c.query("RELEASE SAVEPOINT sp_segb808");
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    return { erro: { code: String(e.code ?? ""), message: String(e.message ?? ""), detail: String(e.detail ?? ""), hint: String(e.hint ?? "") }, n: 0, rows: [] };
  }
}

type Montado = CardProduto & { oc: string; item: string };
/** Produto de 2 cores + card + OC de 1 item (`recebido` ou `encomendado`). */
async function monta(c: Client, fam: Fam, status: "recebido" | "encomendado"): Promise<Montado> {
  const p = await criaProduto(c, { fam, qtds: [60, 40], proporcao: { P: 1, M: 1 } });
  const o = await criaOc(c, p, status, `SEGB808-${randomUUID().slice(0, 8)}`, T);
  return { ...p, ...o };
}
const lerItem = async (c: Client, fam: Fam, item: string) =>
  um<{ prod: string | null; status: string; nf: string | null }>(c, `SELECT ${colProd(fam)} AS prod, status, nota_fiscal AS nf FROM public.${itens(fam)} WHERE id = $1`, [item]);
const estado = async (c: Client, p: CardProduto) => (await um<{ e: string }>(c, "SELECT public._grade_comprado_dono($1, $2) ->> 'estado' AS e", [p.fam, p.produto])).e;
const existe = async (c: Client, p: CardProduto) => (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${tabPrd(p.fam)} WHERE id = $1`, [p.produto])).n === 1;
/** Depois de uma recusa nada mudou: item ligado ao produto de antes, ainda recebido, produto existe e a grade segue `real`. */
async function intacto(c: Client, p: Montado, nf: string | null = null) {
  expect(await lerItem(c, p.fam, p.item), "o item continua ligado ao produto e recebido").toEqual({ prod: p.produto, status: "recebido", nf });
  expect(await existe(c, p), "o produto continua").toBe(true);
  expect(await estado(c, p), "a grade continua real").toBe("real");
}
const recusa = { code: "P0001", msg: "item_recebido_produto" };
const lerRecusa = (r: Passo) => ({ code: r.erro?.code, msg: r.erro?.message });
const tela = (r: Passo) => mensagemErro({ code: r.erro!.code, message: r.erro!.message, details: r.erro!.detail, hint: r.erro!.hint }, "Erro.");
const salvar = (f: Fam, oc: string, lista: unknown[]): [string, unknown[]] =>
  f === "pa"
    ? ["SELECT public.salvar_oc_p_acabado_itens($1::uuid, '{}'::jsonb, $2::jsonb, NULL)", [oc, JSON.stringify(lista)]]
    : ["SELECT public.salvar_oc_importado_itens($1::uuid, '{}'::jsonb, $2::jsonb, '[]'::jsonb, NULL)", [oc, JSON.stringify(lista)]];
const itemJson = (p: Montado, produto: string, extra: Record<string, unknown> = {}) => ({
  id: p.item, [colProd(p.fam)]: produto, nome_produto: "E2G item", qtd_total: 0, valor_unitario: 0, desconto_pct: 0, grade_detalhe: {}, ...extra,
});

describe.skipIf(!RODA)("seg-b-item-recebido (999808) - item de OC ja recebido nao se desliga do produto", () => {
  for (const fam of ["pa", "pi"] as const) {
    describe(`${fam.toUpperCase()}: OC de 1 item JA RECEBIDO`, () => {
      it("o palco e verdadeiro: item recebido, ligado ao produto, grade `real`", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "recebido");
          await intacto(c, p);
        });
      });

      it("WRAPPER `Desvincular OC` (oc, NULL) como usuario da loja: recusa P0001 item_recebido_produto; tudo intacto; a tela mostra a frase; a 999807 segue recusando excluir o produto", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "recebido");
          const r = await roda(c, U.ed, "auth", `SELECT public.${vincula(fam)}($1::uuid, NULL)`, [p.oc]);
          expect(lerRecusa(r)).toEqual(recusa);
          expect(tela(r)).toBe(FRASE);
          await intacto(c, p);
          // o produto nao virou `livre`: continua sem poder ser excluido (pelo nucleo, "Desvincule a OC ..."; pelo gatilho da 999807, produto_com_grade_real)
          const ex = await roda(c, U.ed, "auth", `SELECT public.${excluiPrd(fam)}($1)`, [p.produto]);
          expect(ex.erro?.code, "excluir recusado").toBe("P0001");
          await intacto(c, p);
          const del = await roda(c, U.ed, "claims", `DELETE FROM public.${tabPrd(fam)} WHERE id = $1`, [p.produto]);
          expect(lerRecusa(del), "o gatilho da 999807 segue de pe").toEqual({ code: "P0001", msg: "produto_com_grade_real" });
          await intacto(c, p);
        });
      });

      it("_CORE: authenticated nao executa (42501); como dono do banco COM o JWT nas claims, a mesma recusa", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "recebido");
          const semExec = await roda(c, U.ed, "auth", `SELECT public.${nucleoVincula(fam)}($1::uuid, NULL)`, [p.oc]);
          expect(semExec.erro?.code).toBe("42501");
          const r = await roda(c, U.ed, "claims", `SELECT public.${nucleoVincula(fam)}($1::uuid, NULL)`, [p.oc]);
          expect(lerRecusa(r)).toEqual(recusa);
          await intacto(c, p);
        });
      });

      it("UPDATE direto (claims): zerar o produto, trocar por OUTRO produto e trocar status+produto juntos recusam; intactos", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "recebido");
          const outro = await criaProduto(c, { fam, qtds: [10, 10], proporcao: { P: 1, M: 1 } });
          const zera = await roda(c, U.ed, "claims", `UPDATE public.${itens(fam)} SET ${colProd(fam)} = NULL WHERE id = $1`, [p.item]);
          expect(lerRecusa(zera)).toEqual(recusa);
          const troca = await roda(c, U.ed, "claims", `UPDATE public.${itens(fam)} SET ${colProd(fam)} = $2 WHERE id = $1`, [p.item, outro.produto]);
          expect(lerRecusa(troca)).toEqual(recusa);
          const junto = await roda(c, U.ed, "claims", `UPDATE public.${itens(fam)} SET status = 'encomendado', ${colProd(fam)} = NULL WHERE id = $1`, [p.item]);
          expect(lerRecusa(junto), "o status ANTES do UPDATE e que vale").toEqual(recusa);
          await intacto(c, p);
        });
      });

      it("Salvar da OC (`salvar_oc_*_itens`) com OUTRO produto no item recebido: recusa; com o MESMO produto passa e GRAVA (nota fiscal ficou); produto igual nao e desligamento", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "recebido");
          const outro = await criaProduto(c, { fam, qtds: [10, 10], proporcao: { P: 1, M: 1 } });
          const [sqlT, parT] = salvar(fam, p.oc, [itemJson(p, outro.produto)]);
          const troca = await roda(c, U.ed, "auth", sqlT, parT);
          expect(lerRecusa(troca), JSON.stringify(troca.erro)).toEqual(recusa);
          await intacto(c, p);
          const [sqlM, parM] = salvar(fam, p.oc, [itemJson(p, p.produto, { nota_fiscal: "NF-808" })]);
          const mesmo = await roda(c, U.ed, "auth", sqlM, parM);
          expect(mesmo.erro, `o Salvar de sempre passa: ${JSON.stringify(mesmo.erro)}`).toBeNull();
          await intacto(c, p, "NF-808"); // gravou o valor NOVO (o gatilho devolve a linha nova)
        });
      });

      it("super admin tambem e recusado (wrapper); sem JWT passa e GRAVA (migration, servidor, cron)", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "recebido");
          const sup = await roda(c, USER_TESTE, "auth", `SELECT public.${vincula(fam)}($1::uuid, NULL)`, [p.oc]);
          expect(lerRecusa(sup)).toEqual(recusa);
          await intacto(c, p);
          const semJwt = await roda(c, null, "claims", `UPDATE public.${itens(fam)} SET ${colProd(fam)} = NULL, nota_fiscal = 'SEM-JWT' WHERE id = $1`, [p.item]);
          expect({ erro: semJwt.erro, n: semJwt.n }, "sem JWT passa").toEqual({ erro: null, n: 1 });
          expect(await lerItem(c, fam, p.item), "a linha NOVA foi gravada").toEqual({ prod: null, status: "recebido", nf: "SEM-JWT" });
        });
      });

      it("item avulso legado JA RECEBIDO (sem produto): ligar a um produto segue passando (nao e desligar) e grava", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "recebido");
          await c.query(`UPDATE public.${itens(fam)} SET ${colProd(fam)} = NULL WHERE id = $1`, [p.item]); // legado: dono do banco, sem JWT
          const liga = await roda(c, U.ed, "claims", `UPDATE public.${itens(fam)} SET ${colProd(fam)} = $2 WHERE id = $1`, [p.item, p.produto]);
          expect(liga.erro, "ligar avulso passa").toBeNull();
          expect(await lerItem(c, fam, p.item)).toEqual({ prod: p.produto, status: "recebido", nf: null });
        });
      });
    });

    describe(`${fam.toUpperCase()}: OC de 1 item NAO recebido (encomendado)`, () => {
      it("`Desvincular OC` segue desligando como hoje (produto nulo e grava); trocar o produto por UPDATE tambem passa", async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await monta(c, fam, "encomendado");
          const outro = await criaProduto(c, { fam, qtds: [10, 10], proporcao: { P: 1, M: 1 } });
          const troca = await roda(c, U.ed, "claims", `UPDATE public.${itens(fam)} SET ${colProd(fam)} = $2 WHERE id = $1`, [p.item, outro.produto]);
          expect(troca.erro, "item encomendado troca de produto").toBeNull();
          expect((await lerItem(c, fam, p.item)).prod).toBe(outro.produto);
          await c.query(`UPDATE public.${itens(fam)} SET ${colProd(fam)} = $2 WHERE id = $1`, [p.item, p.produto]);
          const r = await roda(c, U.ed, "auth", `SELECT public.${vincula(fam)}($1::uuid, NULL)`, [p.oc]);
          expect(r.erro, JSON.stringify(r.erro)).toBeNull();
          expect(await lerItem(c, fam, p.item), "desligou e o produto ficou livre").toEqual({ prod: null, status: "encomendado", nf: null });
          expect(await estado(c, p)).toBe("livre");
        });
      });
    });
  }

  it("EXECUTE e desenho: funcao DEFINER, search_path = public, sem EXECUTE para PUBLIC/anon/authenticated; gatilho BEFORE UPDATE OF <coluna do produto> por linha, ligado, nas 2 tabelas, depois do oc_card_interno e antes do produto unico", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const r = await um<{ pub: boolean; anon: boolean; auth: boolean; def: boolean; cfg: string; md5: string }>(
        c,
        `SELECT has_function_privilege('public', to_regprocedure($1), 'EXECUTE') AS pub, has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon,
                has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth, p.prosecdef AS def, p.proconfig::text AS cfg, md5(p.prosrc) AS md5
           FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [FN]);
      expect(r, "a funcao existe").toBeTruthy();
      expect(r).toEqual({ pub: false, anon: false, auth: false, def: true, cfg: "{search_path=public}", md5: MD5_IDA });
      for (const f of ["pa", "pi"] as const) {
        const trg = await um<{ tgtype: number; en: string; fn: boolean; cols: string[] }>(
          c,
          `SELECT t.tgtype::int AS tgtype, t.tgenabled AS en, (t.tgfoid = to_regprocedure($3)) AS fn,
                  (SELECT array_agg(a.attname::text) FROM unnest(t.tgattr::int2[]) k JOIN pg_attribute a ON a.attrelid = t.tgrelid AND a.attnum = k) AS cols
             FROM pg_trigger t WHERE t.tgrelid = ('public.' || $1)::regclass AND t.tgname = $2`, [itens(f), GATILHO, FN]);
        expect(trg, itens(f)).toEqual({ tgtype: 19, en: "O", fn: true, cols: [colProd(f)] }); // 19 = ROW + BEFORE + UPDATE, so da coluna do produto
        const ord = (await c.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = ('public.' || $1)::regclass AND NOT tgisinternal AND (tgtype & 16) = 16 AND (tgtype & 2) = 2 ORDER BY tgname`, [itens(f)])).rows.map((x) => x.tgname as string);
        const ix = (n: string) => ord.indexOf(n);
        expect(ix("trg_aad_oc_card_interno"), `${itens(f)}: o oc_card_interno roda antes`).toBeGreaterThanOrEqual(0);
        expect(ix("trg_aad_oc_card_interno")).toBeLessThan(ix(GATILHO));
        expect(ix(GATILHO)).toBeLessThan(ix(f === "pa" ? "trg_ocpa_item_produto_unico" : "trg_oci_item_produto_unico"));
      }
    });
  });

  it("os _core de vincular e de salvar itens NAO mudaram (R-6): o texto vivo e o de antes (md5 fixados)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const m = async (sig: string) => (await um<{ m: string }>(c, "SELECT md5(p.prosrc) AS m FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [sig])).m;
      expect(await m("public._vincular_oc_p_acabado_core(uuid,uuid)")).toBe("e2d5f3058ed0d154d45692c827433008");
      expect(await m("public._vincular_oc_importado_core(uuid,uuid)")).toBe("ea407e7deec2ed3e06c73ab080155d26");
      expect(await m("public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)")).toBe("9f0b8905214e4ad106cdfc0a8659fef0");
      expect(await m("public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)")).toBe("703de68324405c4e100e1a59692652d0");
    });
  });

  it("ciclo ida -> ida (idempotente) -> _down (FREIO: passa-direto, grava a linha NOVA) -> _down_drop (confirmacao + recusa se outra funcao cita) -> ida de novo", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await aplicarArquivo(c, MIG); // idempotente: a segunda ida nao muda nada
      const p = await monta(c, "pa", "recebido");
      expect(lerRecusa(await roda(c, U.ed, "auth", `SELECT public.vincular_oc_p_acabado($1::uuid, NULL)`, [p.oc])), "ida: recusa").toEqual(recusa);
      await expect(aplicarArquivo(c, DROP), "o _down_drop recusa sem confirmacao").rejects.toThrow(/confirm/i);
      await aplicarArquivo(c, DOWN);
      await aplicarArquivo(c, DOWN); // idempotente
      expect((await um<{ m: string }>(c, "SELECT md5(prosrc) AS m FROM pg_proc WHERE oid = to_regprocedure($1)", [FN])).m, "passa-direto").toBe(MD5_FREIO);
      for (const f of ["pa", "pi"] as const) {
        expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid = ('public.' || $1)::regclass AND tgname = $2", [itens(f), GATILHO])).n, `o FREIO deixa o gatilho ligado em ${itens(f)}`).toBe(1);
      }
      const livre = await roda(c, U.ed, "auth", `SELECT public.vincular_oc_p_acabado($1::uuid, NULL)`, [p.oc]);
      expect(livre.erro, "FREIO: passa").toBeNull();
      expect((await lerItem(c, "pa", p.item)).prod, "FREIO grava a linha NOVA (produto nulo)").toBeNull();
      // outra funcao citando a do gatilho: o DROP recusa
      await c.query("SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)");
      await c.query("SAVEPOINT sp_cita");
      await c.query(`CREATE FUNCTION public._segb808_cita() RETURNS int LANGUAGE sql AS $f$ SELECT 1 /* fn_seg_item_recebido_produto */ $f$`);
      await expect(aplicarArquivo(c, DROP)).rejects.toThrow(/cita/i);
      await c.query("ROLLBACK TO SAVEPOINT sp_cita");
      await aplicarArquivo(c, DROP);
      expect((await um<{ o: string | null }>(c, "SELECT to_regprocedure($1)::text AS o", [FN])).o, "funcao apagada").toBeNull();
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = $1 AND NOT tgisinternal", [GATILHO])).n, "gatilhos apagados").toBe(0);
      await c.query("SELECT set_config('app.confirmo_apagar_seg_b', '', true)");
      await aplicarArquivo(c, MIG); // ida de novo
      const p2 = await monta(c, "pi", "recebido");
      expect(lerRecusa(await roda(c, U.ed, "auth", `SELECT public.vincular_oc_importado($1::uuid, NULL)`, [p2.oc])), "ida de novo: recusa").toEqual(recusa);
    });
  });
});
