// Segurança do Deploy E, parte (b) — Tarefa 6 (20261231999804): "criar e ligar" o produto ao card numa RPC só + recusa de produto em OC em card INTERNO.
// RPC `criar_produto_no_card(_familia, _modelo_id, _dados)` (wrapper + núcleo): cria o produto (núcleo existente de salvar_produto_*) e o liga ao card na MESMA transação;
// qualquer recusa desfaz tudo (não existe mais produto novo sem card). Refaz as guardas que o DEFINER desligaria: módulo da família, página, obrigatórios.
// Gatilho `trg_aad_vinculo_origem` (produtos_*): produto com OC/real não liga a card INTERNO (todo chamador). Gatilho `trg_aad_oc_card_interno` (itens de OC): produto de card
// INTERNO não entra em OC (I-4, R-8; trava o card com FOR SHARE). A troca revenda -> interno com produto LIVRE segue permitida (regra da E2).
// SÓ na cópia local; tudo em BEGIN…ROLLBACK (as corridas de 2 conexões estão em seg-b-criar-e-ligar-corrida.test.ts). A 999804 é aplicada DENTRO da transação (nunca \i).
import { describe, it, expect, vi } from "vitest";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { desfazSegB890SePreciso } from "./seg-b-helpers";
import { criaProduto, criaOc, outraLoja, type Fam } from "./e2-grade-helpers";
import { mensagemErro } from "../../src/lib/erro-mensagem";

vi.setConfig({ testTimeout: 240000 }); // a copia e compartilhada com outras frentes: espera de trava pode demorar
const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MIG = "supabase/migrations/20261231999804_seg_b_criar_e_ligar.sql";
const DOWN = "supabase/rollback/20261231999804_seg_b_criar_e_ligar_down.sql";
const DROP = "supabase/rollback/20261231999804_seg_b_criar_e_ligar_down_drop.sql";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const NUCLEO = "public._criar_produto_no_card_core(text,uuid,jsonb)";
const WRAPPER = "public.criar_produto_no_card(text,uuid,jsonb)";
const FN_VINC = "public.fn_seg_vinculo_origem()";
const FN_OC = "public.fn_seg_oc_card_interno()";
const U = {
  ed: "b8040000-0000-4000-8000-0000000000e1", // COMUM: edita o Planejamento
  sem: "b8040000-0000-4000-8000-0000000000f1", // COMUM: nenhuma permissão de página
  soPa: "b8040000-0000-4000-8000-0000000000a1", // COMUM: edita só Produto Acabado (nem o Planejamento nem o Produto Importado)
  oc: "b8040000-0000-4000-8000-0000000000c1", // COMUM: edita Planejamento, Produto Acabado e Entrada OC P. Acabado (as 3 portas de entrada em OC)
};
const tabPrd = (f: Fam) => (f === "pa" ? "produtos_acabados" : "produtos_importados");
const tabItem = (f: Fam) => (f === "pa" ? "ocs_p_acabado_itens" : "ocs_importado_itens");
const colItem = (f: Fam) => (f === "pa" ? "produto_acabado_id" : "produto_importado_id");
const origemDa = (f: Fam) => (f === "pa" ? "revenda" : "importado");

type Passo = { erro: null | { code: string; message: string; detail: string; hint: string }; n: number; rows: any[] };
type Base = { grupo: string; cat: string };

async function prepara(c: Client): Promise<Base> {
  await c.query("SET LOCAL statement_timeout = '180s'");
  await c.query("SET LOCAL lock_timeout = '120s'");
  // Deploy E (b), 999890: a chave (a ULTIMA da ida) tira o UPDATE direto de modelo_id e faria o _down/_down_drop desta migration recusarem (segb804_chave_viva). Estes casos provam a 999804 SEM a chave
  // (o caminho antigo ainda existe nela): desfaz a chave so dentro da txn do teste (revertida). A prova com a chave real viva esta em seg-b-vinculo-so-rpc.test.ts. No-op sem a chave viva.
  await desfazSegB890SePreciso(c);
  const viva = await um<{ v: boolean }>(c, "SELECT to_regprocedure($1) IS NOT NULL AS v", [NUCLEO]);
  if (!viva.v && existsSync(ROOT + MIG)) await aplicarArquivo(c, MIG);
  await c.query("SELECT set_config('request.jwt.claims', '', true)");
  for (const m of ["criacao", "produto_acabado", "produto_importado", "entrada_saida", "producao"]) {
    await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, m]);
  }
  await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, USER_TESTE]);
  for (const [k, uid] of Object.entries(U)) {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
    await c.query(`INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`, [uid, T, `${uid}@teste`, `Segb804 ${k}`]);
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
  }
  await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_planejamento', true, true)`, [U.ed, T]);
  await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_produto_acabado', true, true)`, [U.soPa, T]);
  for (const pg of ["criacao_planejamento", "criacao_produto_acabado", "entrada_oc_p_acabado"]) {
    await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [U.oc, T, pg]);
  }
  const grupo = (await um<{ id: string }>(c, "INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `SEGB804 grupo ${randomUUID().slice(0, 6)}`])).id;
  const cat = (await um<{ id: string }>(c, "INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `SEGB804 cat ${randomUUID().slice(0, 6)}`])).id;
  return { grupo, cat };
}

/** Roda `sql` como `uid` num SAVEPOINT. `auth` = papel authenticated; `claims` = só o JWT (dono do banco); `uid` nulo = sem JWT. */
async function roda(c: Client, uid: string | null, modo: "auth" | "claims", sql: string, params: unknown[] = []): Promise<Passo> {
  await c.query("SAVEPOINT sp_segb804");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);
    if (modo === "auth") await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params as any[]);
    await c.query("RESET ROLE");
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    await c.query("RELEASE SAVEPOINT sp_segb804");
    return { erro: null, n: r.rowCount ?? 0, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT sp_segb804");
    await c.query("RELEASE SAVEPOINT sp_segb804");
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    return { erro: { code: String(e.code ?? ""), message: String(e.message ?? ""), detail: String(e.detail ?? ""), hint: String(e.hint ?? "") }, n: 0, rows: [] };
  }
}
const CRIA = "SELECT public.criar_produto_no_card($1, $2::uuid, $3::jsonb) AS id";
const criar = (c: Client, uid: string | null, fam: string, card: string, dados: object, modo: "auth" | "claims" = "auth") => roda(c, uid, modo, CRIA, [fam, card, JSON.stringify(dados)]);
const dadosDe = (b: Base, nome = `SEGB804 produto ${randomUUID().slice(0, 8)}`, extra: object = {}) => ({ nome, grupo_id: b.grupo, categoria_id: b.cat, ...extra });
const cardSem = async (c: Client, origem: string, tenant: string = T) =>
  (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, $3) RETURNING id", [tenant, `SEGB804 card ${origem} ${randomUUID().slice(0, 6)}`, origem])).id;
const nProdutos = async (c: Client, fam: Fam, nome: string) => (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${tabPrd(fam)} WHERE nome = $1`, [nome])).n;
const nDoCard = async (c: Client, card: string) =>
  (await um<{ n: number }>(c, `SELECT ((SELECT count(*) FROM public.produtos_acabados WHERE modelo_id = $1) + (SELECT count(*) FROM public.produtos_importados WHERE modelo_id = $1))::int AS n`, [card])).n;
const rec = (r: Passo) => ({ code: r.erro?.code, msg: r.erro?.message });

describe.skipIf(!RODA)("seg-b-criar-e-ligar (999804) - criar produto ja ligado ao card; produto de card Interno nao entra em OC", () => {
  for (const fam of ["pa", "pi"] as const) {
    it(`${fam.toUpperCase()}: caminho feliz - 1 produto novo LIGADO ao card, REF do card copiada como hoje, Auditoria com o autor do JWT`, async () => {
      await withTx(async (c) => {
        const b = await prepara(c);
        const card = await cardSem(c, origemDa(fam));
        const nome = `SEGB804 feliz ${fam} ${randomUUID().slice(0, 6)}`;
        const audAntes = new Set((await c.query("SELECT id::text AS i FROM public.audit_log WHERE registro_id = ANY($1::uuid[])", [[card]])).rows.map((x) => x.i));
        const r = await criar(c, U.ed, fam, card, dadosDe(b, nome));
        expect(r.erro, "tem de criar").toBeNull();
        const id = r.rows[0].id as string;
        const p = await um<{ modelo_id: string; ref: string | null; nome: string }>(c, `SELECT modelo_id, ref, nome FROM public.${tabPrd(fam)} WHERE id = $1`, [id]);
        expect({ modelo: p.modelo_id, nome: p.nome }).toEqual({ modelo: card, nome });
        expect(await nProdutos(c, fam, nome)).toBe(1);
        expect(await nDoCard(c, card)).toBe(1);
        const m = await um<{ ref: string | null }>(c, "SELECT ref FROM public.modelos WHERE id = $1", [card]);
        expect(p.ref, "o produto nasce com REF").toBeTruthy();
        expect(m.ref, "a REF do produto foi copiada para o card (espelho, como hoje)").toBe(p.ref);
        const aud = (await c.query("SELECT id::text AS i, user_id::text AS u, registro_id::text AS r, acao, entidade FROM public.audit_log WHERE registro_id = ANY($1::uuid[])", [[id, card]])).rows.filter((x) => !audAntes.has(x.i));
        console.info(`[seg-b-criar-e-ligar] ${fam} auditoria: ${JSON.stringify(aud)}`);
        console.info(`[seg-b-criar-e-ligar] ${fam}: linhas na Auditoria (produto + card) = ${aud.length}`);
        expect(aud.length, "2 linhas novas: o INSERT do produto e a REF copiada para o card").toBe(2);
        expect(aud.every((x) => x.u === U.ed), "toda linha da Auditoria leva o autor do JWT").toBe(true);
        expect(aud.some((x) => x.r === id), "o INSERT do produto esta na Auditoria").toBe(true);
      });
    });

    it(`${fam.toUpperCase()}: card que JA tem produto (da mesma e da OUTRA familia) = card_ja_tem_produto e 0 produtos novos`, async () => {
      await withTx(async (c) => {
        const b = await prepara(c);
        const outra: Fam = fam === "pa" ? "pi" : "pa";
        for (const dele of [fam, outra] as const) {
          const card = await cardSem(c, origemDa(fam));
          await c.query(`INSERT INTO public.${tabPrd(dele)} (tenant_id, nome, modelo_id, grupo_id) VALUES ($1, $2, $3, $4)`, [T, `SEGB804 ja ${dele} ${randomUUID().slice(0, 6)}`, card, b.grupo]);
          const nome = `SEGB804 novo ${randomUUID().slice(0, 6)}`;
          const r = await criar(c, U.ed, fam, card, dadosDe(b, nome));
          expect({ dele, ...rec(r) }).toEqual({ dele, code: "P0001", msg: "card_ja_tem_produto" });
          expect(await nProdutos(c, fam, nome), "nenhum produto novo").toBe(0);
          expect(await nDoCard(c, card), "o card segue com o produto de antes").toBe(1);
        }
      });
    });

    it(`${fam.toUpperCase()}: card de outra loja e id inexistente dao a MESMA recusa nao_encontrado: modelo; dados com grupo de outra loja = loja_diferente: grupo_id e 0 produtos novos`, async () => {
      await withTx(async (c) => {
        const b = await prepara(c);
        const fora = await outraLoja(c);
        const cardFora = await cardSem(c, origemDa(fam), fora.tenant);
        const nome = `SEGB804 fora ${randomUUID().slice(0, 6)}`;
        const rf = await criar(c, U.ed, fam, cardFora, dadosDe(b, nome));
        const rx = await criar(c, U.ed, fam, randomUUID(), dadosDe(b, nome));
        expect(rec(rf)).toEqual({ code: "P0002", msg: "nao_encontrado: modelo" });
        expect(rec(rx), "sem oraculo: id inexistente e igual").toEqual(rec(rf));
        expect(await nProdutos(c, fam, nome)).toBe(0);
        const grupoFora = (await um<{ id: string }>(c, "INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, 'SEGB804 grupo fora') RETURNING id", [fora.tenant])).id;
        const card = await cardSem(c, origemDa(fam));
        const nome2 = `SEGB804 grupo fora ${randomUUID().slice(0, 6)}`;
        const rg = await criar(c, U.ed, fam, card, { nome: nome2, grupo_id: grupoFora, categoria_id: b.cat });
        expect(rg.erro?.message).toMatch(/^loja_diferente: grupo_id/);
        expect(await nProdutos(c, fam, nome2), "0 produtos novos").toBe(0);
        expect(await nDoCard(c, card)).toBe(0);
      });
    });

    it(`${fam.toUpperCase()}: origem do card incoerente com a familia = vinculo_origem (card interno e card da outra familia); 0 produtos novos`, async () => {
      await withTx(async (c) => {
        const b = await prepara(c);
        const outraOrigem = fam === "pa" ? "importado" : "revenda";
        for (const origem of ["interno", outraOrigem]) {
          const card = await cardSem(c, origem);
          const nome = `SEGB804 origem ${origem} ${randomUUID().slice(0, 6)}`;
          const r = await criar(c, U.ed, fam, card, dadosDe(b, nome));
          expect({ origem, ...rec(r) }).toEqual({ origem, code: "P0001", msg: "vinculo_origem" });
          expect(await nProdutos(c, fam, nome)).toBe(0);
        }
      });
    });
  }

  it("guardas que o DEFINER desligaria: sem EDITAR pagina = 42501 sem_permissao_pagina ANTES de qualquer busca (card inexistente da o mesmo); so Produto Acabado nao cria Importado; modulo desligado = 42501 em portugues; sem login = 42501", async () => {
    await withTx(async (c) => {
      const b = await prepara(c);
      const card = await cardSem(c, "revenda");
      const cardPi = await cardSem(c, "importado");
      const semPag = await criar(c, U.sem, "pa", randomUUID(), dadosDe(b));
      expect({ code: semPag.erro?.code, msg: semPag.erro?.message }).toEqual({ code: "42501", msg: "sem_permissao_pagina: criacao_produto_acabado|criacao_planejamento" });
      const semPagReal = await criar(c, U.sem, "pa", card, dadosDe(b));
      expect(rec(semPagReal), "mesmo erro com card real e com id que nao existe").toEqual(rec(semPag));
      expect(await nDoCard(c, card)).toBe(0);
      expect((await criar(c, U.soPa, "pa", card, dadosDe(b))).erro, "so Produto Acabado cria o PA").toBeNull();
      const piSo = await criar(c, U.soPa, "pi", cardPi, dadosDe(b));
      expect(piSo.erro?.message).toMatch(/^sem_permissao_pagina: criacao_produto_importado\|criacao_planejamento/);
      // modulo da familia desligado
      for (const [fam, chave, cd] of [["pa", "produto_acabado", await cardSem(c, "revenda")], ["pi", "produto_importado", cardPi]] as const) {
        await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, false) WHERE tenant_id = $1", [T, chave]);
        const r = await criar(c, U.ed, fam, cd, dadosDe(b));
        expect({ fam, code: r.erro?.code, msg: r.erro?.message }).toEqual({ fam, code: "42501", msg: `Modulo ${chave} nao habilitado para esta loja` });
        const pt = mensagemErro({ code: r.erro!.code, message: r.erro!.message });
        expect(pt, "a tela traduz para portugues").toMatch(/m[oó]dulo/i);
        expect(pt, "nao e o texto cru do banco").not.toBe(r.erro!.message);
        await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1", [T, chave]);
      }
      const semLogin = await criar(c, null, "pa", card, dadosDe(b));
      expect({ code: semLogin.erro?.code, msg: semLogin.erro?.message }).toEqual({ code: "42501", msg: "nao_autenticado" });
      const famRuim = await criar(c, U.ed, "xx", card, dadosDe(b));
      expect(rec(famRuim)).toEqual({ code: "P0001", msg: "criar_produto_familia: use pa ou pi" });
    });
  });

  it("obrigatorios: com a regra da loja ligada, criar e ligar pela RPC da o MESMO resultado do caminho antigo (criar + UPDATE direto de modelo_id) para o mesmo card", async () => {
    await withTx(async (c) => {
      const b = await prepara(c);
      const FLUXO = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "aprovado"];
      await c.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[]) ON CONFLICT (tenant_id) DO UPDATE SET campos = excluded.campos", [T, ["ncm_preenchido"]]);
      await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
      await c.query(
        "UPDATE public.tenant_config SET status_kanban = $2::jsonb, obrig_colunas = $3::jsonb, obrig_exige_envio = true WHERE tenant_id = $1",
        [T, JSON.stringify(FLUXO.map((k) => ({ key: k, label: k.toUpperCase() }))), JSON.stringify({ proprio: {}, comprado: { ncm_preenchido: "em_modelagem" } })],
      );
      await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
      const card = (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento) VALUES ($1, $2, 'revenda', true, 'em_modelagem') RETURNING id", [T, `SEGB804 obrig ${randomUUID().slice(0, 6)}`])).id;
      // caminho ANTIGO: cria pela RPC de hoje e liga por UPDATE direto (palco comVinculoDireto: authenticated, um SAVEPOINT)
      await c.query("SAVEPOINT antigo");
      const nomeAntigo = `SEGB804 antigo ${randomUUID().slice(0, 6)}`;
      const criouAntigo = await roda(c, U.ed, "auth", "SELECT public.salvar_produto_acabado(NULL, $1::jsonb, '[]'::jsonb) AS id", [JSON.stringify(dadosDe(b, nomeAntigo))]);
      expect(criouAntigo.erro).toBeNull();
      const ligouAntigo = await roda(c, U.ed, "auth", "UPDATE public.produtos_acabados SET modelo_id = $2 WHERE id = $1", [criouAntigo.rows[0].id, card]);
      await c.query("ROLLBACK TO SAVEPOINT antigo");
      const novo = await criar(c, U.ed, "pa", card, dadosDe(b));
      console.info(`[seg-b-criar-e-ligar] obrigatorios: caminho antigo = ${ligouAntigo.erro ? ligouAntigo.erro.message.slice(0, 80) : "passou"}; RPC = ${novo.erro ? novo.erro.message.slice(0, 80) : "passou"}`);
      expect(Boolean(novo.erro), "RPC e caminho antigo: ambos passam ou ambos recusam").toBe(Boolean(ligouAntigo.erro));
      if (ligouAntigo.erro) expect(novo.erro!.message.split(":")[0]).toBe(ligouAntigo.erro.message.split(":")[0]);
      if (novo.erro) expect(await nDoCard(c, card), "recusou: nada ligado").toBe(0);
    });
  });

  describe("gatilho do vinculo (produtos_*): produto com OC nao liga a card INTERNO", () => {
    for (const fam of ["pa", "pi"] as const) {
      it(`${fam.toUpperCase()}: como dono do banco, ligar produto COM OC a card interno = vinculo_origem_interno; a card ${origemDa(fam)} passa; produto livre a card interno passa`, async () => {
        await withTx(async (c) => {
          await prepara(c);
          const livre = await criaProduto(c, { fam, semCard: true });
          const comOc = await criaProduto(c, { fam, semCard: true });
          await criaOc(c, comOc, "encomendado", `SEGB804-${randomUUID().slice(0, 8)}`);
          const interno = await cardSem(c, "interno");
          const interno2 = await cardSem(c, "interno");
          const certo = await cardSem(c, origemDa(fam));
          const tab = tabPrd(fam);
          const rOc = await roda(c, null, "claims", `UPDATE public.${tab} SET modelo_id = $2 WHERE id = $1`, [comOc.produto, interno]);
          expect({ code: rOc.erro?.code, msg: rOc.erro?.message }, "dono do banco tambem").toEqual({ code: "P0001", msg: "vinculo_origem_interno" });
          const rJwt = await roda(c, U.ed, "auth", `UPDATE public.${tab} SET modelo_id = $2 WHERE id = $1`, [comOc.produto, interno]);
          expect(rJwt.erro?.message, "com JWT tambem (ou a permissao de coluna, se ja revogada)").toMatch(/vinculo_origem_interno|permission denied/);
          const rOk = await roda(c, null, "claims", `UPDATE public.${tab} SET modelo_id = $2 WHERE id = $1`, [comOc.produto, certo]);
          expect(rOk.erro, `a card ${origemDa(fam)} passa`).toBeNull();
          const rLivre = await roda(c, null, "claims", `UPDATE public.${tab} SET modelo_id = $2 WHERE id = $1`, [livre.produto, interno2]);
          expect(rLivre.erro, "produto livre a card interno passa (resíduo conhecido: nao entra em OC)").toBeNull();
        });
      });
    }

    it("criar_card_produto_acabado de produto COM OC segue funcionando (o card nasce revenda)", async () => {
      await withTx(async (c) => {
        await prepara(c);
        const p = await criaProduto(c, { fam: "pa", semCard: true });
        await criaOc(c, p, "encomendado", `SEGB804-${randomUUID().slice(0, 8)}`);
        const r = await roda(c, U.soPa, "auth", "SELECT public.criar_card_produto_acabado($1::uuid) AS id", [p.produto]);
        expect(JSON.stringify(r.erro), "criar o card de produto com OC").toBe("null");
        const m = await um<{ origem: string }>(c, "SELECT m.origem FROM public.produtos_acabados p JOIN public.modelos m ON m.id = p.modelo_id WHERE p.id = $1", [p.produto]);
        expect(m.origem).toBe("revenda");
      });
    });
  });

  describe("revenda -> interno -> pedido (I-4, R-8): produto de card INTERNO nao entra em OC", () => {
    for (const fam of ["pa", "pi"] as const) {
      it(`${fam.toUpperCase()}: troca de origem com produto LIVRE PASSA (regra da E2); com JWT o item novo e o troca de produto recusam oc_card_interno; voltar a origem libera; sem JWT passa`, async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await criaProduto(c, { fam });
          const outro = await criaProduto(c, { fam });
          const oc = await criaOc(c, outro, "encomendado", `SEGB804-${randomUUID().slice(0, 8)}`); // uma OC valida para receber o item
          const troca = await roda(c, null, "claims", "UPDATE public.modelos SET origem = 'interno' WHERE id = $1", [p.card]);
          expect({ erro: troca.erro, n: troca.n }, "a troca revenda/importado -> interno com produto livre passa").toEqual({ erro: null, n: 1 });
          const cab = fam === "pa" ? "ocs_p_acabado" : "ocs_importado";
          const itensAntes = (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${tabItem(fam)} WHERE oc_id = $1`, [oc.oc])).n;
          const ins = (uid: string | null) =>
            roda(c, uid, "claims", `INSERT INTO public.${tabItem(fam)} (tenant_id, oc_id, ordem, ${colItem(fam)}, nome_produto, status) VALUES ($1, $2, 2, $3, 'SEGB804 item', 'encomendado')`, [T, oc.oc, p.produto]);
          const r = await ins(U.ed);
          expect({ code: r.erro?.code, msg: r.erro?.message }, "INSERT do item de produto de card interno").toEqual({ code: "P0001", msg: "oc_card_interno" });
          // UPDATE do produto do item (o item de `outro` passa a apontar para `p`)
          const up = await roda(c, U.ed, "claims", `UPDATE public.${tabItem(fam)} SET ${colItem(fam)} = $2 WHERE id = $1`, [oc.item, p.produto]);
          expect({ code: up.erro?.code, msg: up.erro?.message }, "UPDATE trocando o produto").toEqual({ code: "P0001", msg: "oc_card_interno" });
          expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${tabItem(fam)} WHERE oc_id = $1`, [oc.oc])).n, "0 itens novos").toBe(itensAntes);
          expect((await um<{ p: string }>(c, `SELECT ${colItem(fam)}::text AS p FROM public.${tabItem(fam)} WHERE id = $1`, [oc.item])).p, "o item ficou com o produto de antes").toBe(outro.produto);
          expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${cab} WHERE id = $1`, [oc.oc])).n, "OC intacta").toBe(1);
          expect((await um<{ m: string }>(c, `SELECT modelo_id::text AS m FROM public.${tabPrd(fam)} WHERE id = $1`, [p.produto])).m, "produto intacto").toBe(p.card);
          // sem JWT passa (palco da E2); voltar a origem libera tambem com JWT
          expect((await ins(null)).erro, "sem JWT passa").toBeNull();
          await c.query(`DELETE FROM public.${tabItem(fam)} WHERE oc_id = $1 AND ordem = 2`, [oc.oc]);
          await c.query("UPDATE public.modelos SET origem = $2 WHERE id = $1", [p.card, origemDa(fam)]);
          expect((await ins(U.ed)).erro, "origem de volta: o item entra").toBeNull();
        });
      });

      it(`${fam.toUpperCase()}: produto de card ${origemDa(fam)} passa; UPDATE do item SEM trocar o produto passa mesmo em card interno; produto de outra loja = recusa do gatilho de loja do item (texto de hoje)`, async () => {
        await withTx(async (c) => {
          await prepara(c);
          const p = await criaProduto(c, { fam });
          const oc = await criaOc(c, p, "encomendado", `SEGB804-${randomUUID().slice(0, 8)}`, T); // card revenda/importado: o item entrou
          expect(oc.item).toBeTruthy();
          await c.query("SET LOCAL session_replication_role = replica"); // so para montar o caso LEGADO (card interno com o item ja la): a E2 recusa a troca com OC
          await c.query("UPDATE public.modelos SET origem = 'interno' WHERE id = $1", [p.card]);
          await c.query("SET LOCAL session_replication_role = origin");
          const up = await roda(c, U.ed, "claims", `UPDATE public.${tabItem(fam)} SET nome_produto = 'SEGB804 outro nome', ${colItem(fam)} = ${colItem(fam)} WHERE id = $1`, [oc.item]);
          expect(up.erro, "UPDATE sem trocar o produto (nem a coluna do produto muda de valor)").toBeNull();
          const up2 = await roda(c, U.ed, "claims", `UPDATE public.${tabItem(fam)} SET nome_produto = 'SEGB804 de novo' WHERE id = $1`, [oc.item]);
          expect(up2.erro).toBeNull();
          const fora = await outraLoja(c);
          const pFora = await criaProduto(c, { fam, tenant: fora.tenant });
          const r = await roda(c, U.ed, "claims", `INSERT INTO public.${tabItem(fam)} (tenant_id, oc_id, ordem, ${colItem(fam)}, nome_produto, status) VALUES ($1, $2, 3, $3, 'SEGB804 fora', 'encomendado')`, [T, oc.oc, pFora.produto]);
          console.info(`[seg-b-criar-e-ligar] produto de outra loja no item: ${r.erro?.message}`);
          expect(r.erro?.message, "produto de outra loja: recusa pelos gatilhos de hoje (Lacrado/loja do item), nunca pelo gatilho novo (que nem le produto de outra loja)").toMatch(/lacrado_pedido_difere|item_oc_loja_diferente/);
        });
      });
    }

    it("as 3 portas de entrada em OC com JWT (PA): Fazer pedido, Salvar da OC (item novo) e Vincular a OC recusam oc_card_interno; 0 itens novos; OC e produto intactos; origem de volta, passam", async () => {
      await withTx(async (c) => {
        const b = await prepara(c);
        const emp = (await um<{ id: string }>(c, "INSERT INTO public.empresas (tenant_id, nome_fantasia, tipo) VALUES ($1, 'SEGB804 forn', 'material') RETURNING id", [T])).id;
        const p0 = await criaProduto(c, { fam: "pa" });
        const p1 = await criaProduto(c, { fam: "pa" });
        const p2 = await criaProduto(c, { fam: "pa" });
        await c.query("UPDATE public.produtos_acabados SET empresa_id = $2, valor_unitario = 20 WHERE id = ANY($1::uuid[])", [[p0.produto, p1.produto, p2.produto], emp]);
        const oc0 = await criaOc(c, p0, "encomendado", `SEGB804-${randomUUID().slice(0, 8)}`);
        await c.query("UPDATE public.modelos SET origem = 'interno' WHERE id = ANY($1::uuid[])", [[p1.card, p2.card]]); // revenda -> interno com produto livre: passa
        const itens = async () => (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.ocs_p_acabado_itens WHERE produto_acabado_id = ANY($1::uuid[])", [[p1.produto, p2.produto]])).n;
        // 1) Fazer pedido
        const ped = { empresa_id: emp, data_pedido: "2026-02-01", data_prevista: "2026-03-01", prazo_pagamento: "30", produto_ids: [p1.produto] };
        const fp = await roda(c, U.oc, "auth", "SELECT public.fazer_pedido_p_acabado($1::jsonb) AS r", [JSON.stringify([ped])]);
        expect({ code: fp.erro?.code, msg: fp.erro?.message }, "Fazer pedido").toEqual({ code: "P0001", msg: "oc_card_interno" });
        // 2) Salvar da OC com item novo
        const cab = (await um<{ j: any }>(c, "SELECT to_jsonb(o) AS j FROM public.ocs_p_acabado o WHERE id = $1", [oc0.oc])).j;
        const est = (await c.query("SELECT to_jsonb(i) AS j FROM public.ocs_p_acabado_itens i WHERE oc_id = $1 ORDER BY ordem", [oc0.oc])).rows.map((x) => x.j);
        const novo = { ...(await um<{ r: any }>(c, "SELECT public._ocpa_item_de_produto($1::uuid, $2::uuid) AS r", [T, p2.produto])).r, produto_acabado_id: p2.produto };
        const so = await roda(c, U.oc, "auth", "SELECT public.salvar_oc_p_acabado_itens($1::uuid, $2::jsonb, $3::jsonb, NULL) AS r", [oc0.oc, JSON.stringify(cab), JSON.stringify([...est, novo])]);
        expect({ code: so.erro?.code, msg: so.erro?.message }, "Salvar da OC").toEqual({ code: "P0001", msg: "oc_card_interno" });
        // 3) Vincular a OC (OC de 1 item sem produto)
        await c.query("UPDATE public.ocs_p_acabado_itens SET produto_acabado_id = NULL WHERE id = $1", [oc0.item]);
        const vi = await roda(c, U.oc, "auth", "SELECT public.vincular_oc_p_acabado($1::uuid, $2::uuid)", [oc0.oc, p1.produto]);
        expect({ code: vi.erro?.code, msg: vi.erro?.message }, "Vincular a OC").toEqual({ code: "P0001", msg: "oc_card_interno" });
        expect(await itens(), "0 itens novos de produto de card interno").toBe(0);
        expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.ocs_p_acabado WHERE id = $1", [oc0.oc])).n).toBe(1);
        // origem de volta: Fazer pedido e Vincular passam
        await c.query("UPDATE public.modelos SET origem = 'revenda' WHERE id = ANY($1::uuid[])", [[p1.card, p2.card]]);
        const fp2 = await roda(c, U.oc, "auth", "SELECT public.fazer_pedido_p_acabado($1::jsonb) AS r", [JSON.stringify([ped])]);
        expect(fp2.erro, "origem de volta: o pedido passa").toBeNull();
        const vi2 = await roda(c, U.oc, "auth", "SELECT public.vincular_oc_p_acabado($1::uuid, $2::uuid)", [oc0.oc, p0.produto]);
        expect(vi2.erro, "vincular o produto de card revenda passa").toBeNull();
        void b;
      });
    });
  });

  it("EXECUTE: so o wrapper criar_produto_no_card e de authenticated; nucleo e funcoes de gatilho sem EXECUTE para PUBLIC, anon e authenticated; DEFINER com search_path = public; 4 gatilhos ligados e na ordem certa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      for (const [nome, sig] of Object.entries({ nucleo: NUCLEO, wrapper: WRAPPER, vinculo: FN_VINC, ocCard: FN_OC })) {
        const r = await um<{ pub: boolean; anon: boolean; auth: boolean; def: boolean; cfg: string }>(
          c,
          `SELECT has_function_privilege('public', to_regprocedure($1), 'EXECUTE') AS pub, has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon,
                  has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth, p.prosecdef AS def, p.proconfig::text AS cfg
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [sig]);
        expect(r, `${nome} existe`).toBeTruthy();
        expect({ nome, pub: r.pub, anon: r.anon, auth: r.auth, def: r.def, cfg: r.cfg }).toEqual({ nome, pub: false, anon: false, auth: nome === "wrapper", def: true, cfg: "{search_path=public}" });
      }
      const gat = async (tab: string, nome: string, fn: string) =>
        um<{ tgtype: number; en: string; fn: boolean }>(c, `SELECT t.tgtype::int AS tgtype, t.tgenabled AS en, (t.tgfoid = to_regprocedure($3)) AS fn FROM pg_trigger t WHERE t.tgrelid = $1::regclass AND t.tgname = $2 AND NOT t.tgisinternal`, [`public.${tab}`, nome, fn]);
      for (const t of ["produtos_acabados", "produtos_importados"]) expect(await gat(t, "trg_aad_vinculo_origem", FN_VINC), t).toEqual({ tgtype: 23, en: "O", fn: true }); // ROW + BEFORE + INSERT + UPDATE
      for (const t of ["ocs_p_acabado_itens", "ocs_importado_itens"]) expect(await gat(t, "trg_aad_oc_card_interno", FN_OC), t).toEqual({ tgtype: 23, en: "O", fn: true });
      // ordem dos BEFORE de INSERT/UPDATE nos itens: Lacrado (aab) < o novo (aad) < loja/unicidade (ocpa/oci)
      for (const [tab, loja, unico] of [["ocs_p_acabado_itens", "trg_ocpa_item_tenant", "trg_ocpa_item_produto_unico"], ["ocs_importado_itens", "trg_oci_item_tenant", "trg_oci_item_produto_unico"]]) {
        const ord = (await c.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = $1::regclass AND NOT tgisinternal AND (tgtype & 2) = 2 AND (tgtype & 4) = 4 ORDER BY tgname`, [`public.${tab}`])).rows.map((x) => x.tgname as string);
        const ix = (n: string) => ord.indexOf(n);
        expect(ix("trg_aab_lacrado_pedido")).toBeGreaterThanOrEqual(0);
        expect(ix("trg_aab_lacrado_pedido")).toBeLessThan(ix("trg_aad_oc_card_interno"));
        expect(ix("trg_aad_oc_card_interno")).toBeLessThan(ix(loja));
        expect(ix("trg_aad_oc_card_interno")).toBeLessThan(ix(unico));
      }
      // o vinculo dispara DEPOIS do gatilho de uma-coisa-por-card da E2 e antes do gatilho de loja do modelo
      const ordP = (await c.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.produtos_acabados'::regclass AND NOT tgisinternal AND (tgtype & 2) = 2 AND (tgtype & 16) = 16 ORDER BY tgname`)).rows.map((x) => x.tgname as string);
      expect(ordP.indexOf("trg_aac_e2_vinculo_oc")).toBeLessThan(ordP.indexOf("trg_aad_vinculo_origem"));
      expect(ordP.indexOf("trg_aad_vinculo_origem")).toBeLessThan(ordP.indexOf("trg_pa_modelo_tenant"));
      // anon nem executa o wrapper
      await c.query("SAVEPOINT sp_anon");
      await c.query("SET LOCAL ROLE anon");
      const anon = await c.query(CRIA, ["pa", randomUUID(), "{}"]).then(() => null, (e) => e);
      await c.query("ROLLBACK TO SAVEPOINT sp_anon");
      expect(anon?.code).toBe("42501");
      expect(String(anon?.message)).toMatch(/permission denied/i);
    });
  });

  it("volta com a chave VIVA (M-2): com REVOKE UPDATE (modelo_id) simulado, o _down e o _down_drop RECUSAM segb804_chave_viva; devolvido o GRANT, passam", async () => {
    for (const tab of ["produtos_acabados", "produtos_importados"]) {
      await withTx(async (c) => {
        await prepara(c);
        await c.query(`REVOKE UPDATE (modelo_id) ON public.${tab} FROM authenticated`);
        expect((await um<{ v: boolean }>(c, `SELECT has_column_privilege('authenticated', 'public.${tab}', 'modelo_id', 'UPDATE') AS v`)).v, "a chave simulada esta viva").toBe(false);
        await c.query("SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)");
        await c.query("SAVEPOINT sp_v1");
        await expect(aplicarArquivo(c, DOWN), `_down recusa (${tab})`).rejects.toThrow(/segb804_chave_viva/);
        await c.query("ROLLBACK TO SAVEPOINT sp_v1");
        await c.query("SAVEPOINT sp_v2");
        await expect(aplicarArquivo(c, DROP), `_down_drop recusa (${tab})`).rejects.toThrow(/segb804_chave_viva/);
        await c.query("ROLLBACK TO SAVEPOINT sp_v2");
        await c.query(`GRANT UPDATE (modelo_id) ON public.${tab} TO authenticated`);
        await aplicarArquivo(c, DOWN);
        await aplicarArquivo(c, DROP);
        expect((await um<{ o: string | null }>(c, "SELECT to_regprocedure($1)::text AS o", [NUCLEO])).o, "com o GRANT de volta o _down_drop apagou").toBeNull();
      });
    }
  });

  // M-3 (rodada 1): o pino de md5 das 4 funcoes. Mudou o texto de uma delas na ida = atualizar aqui E nas listas da migration, do _down e do _down_drop.
  const PINO_MD5: Record<string, string> = {
    [WRAPPER]: "e1bae0436ea2872059ecbd121cf9b579",
    [NUCLEO]: "c7e94617eff3fae7c9b6f48a7089212a",
    [FN_VINC]: "e048b0ed4960a76512d31c10ed71bce2", // com o FOR SHARE do card antes de ler a origem (M-1)
    [FN_OC]: "ec88802f51426f5c940fd26fee9b268b",
  };
  const OUTRO_TEXTO: Record<string, string> = {
    [WRAPPER]: "CREATE OR REPLACE FUNCTION public.criar_produto_no_card(_familia text, _modelo_id uuid, _dados jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$ BEGIN RETURN NULL; END $f$",
    [NUCLEO]: "CREATE OR REPLACE FUNCTION public._criar_produto_no_card_core(_familia text, _modelo_id uuid, _dados jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$ BEGIN RETURN NULL; END $f$",
    [FN_VINC]: "CREATE OR REPLACE FUNCTION public.fn_seg_vinculo_origem() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$ BEGIN RETURN NEW; /* outra frente */ END $f$",
    [FN_OC]: "CREATE OR REPLACE FUNCTION public.fn_seg_oc_card_interno() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$ BEGIN RETURN NEW; /* outra frente */ END $f$",
  };
  it("M-3: o texto vivo das 4 funcoes e o pino de md5; a ida RECUSA reaplicar sobre outro texto de qualquer uma (wrapper e nucleo inclusive) e o _down_drop recusa apagar outro texto do wrapper e do nucleo", async () => {
    await withTx(async (c) => {
      await prepara(c);
      for (const [sig, md5] of Object.entries(PINO_MD5)) {
        expect((await um<{ m: string }>(c, "SELECT md5(prosrc) AS m FROM pg_proc WHERE oid = to_regprocedure($1)", [sig])).m, `${sig}: texto vivo = pino`).toBe(md5);
      }
      await c.query("SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)");
      for (const sig of Object.keys(PINO_MD5)) {
        await c.query("SAVEPOINT sp_m3");
        await c.query(OUTRO_TEXTO[sig]);
        await expect(aplicarArquivo(c, MIG), `ida sobre outro texto de ${sig}`).rejects.toThrow(/segb804_guarda/);
        if (sig === WRAPPER || sig === NUCLEO) await expect(aplicarArquivo(c, DROP), `_down_drop sobre outro texto de ${sig}`).rejects.toThrow(/segb804_down_drop/);
        await c.query("ROLLBACK TO SAVEPOINT sp_m3");
        await c.query("RELEASE SAVEPOINT sp_m3");
      }
      await aplicarArquivo(c, MIG); // sem adulteracao: a ida segue idempotente
      for (const [sig, md5] of Object.entries(PINO_MD5)) expect((await um<{ m: string }>(c, "SELECT md5(prosrc) AS m FROM pg_proc WHERE oid = to_regprocedure($1)", [sig])).m).toBe(md5);
    });
  });

  it("ciclo ida -> _down (FREIO: gatilhos passa-direto, a RPC fica) -> _down_drop (confirmacao + recusa se outra funcao cita) -> ida de novo", async () => {
    await withTx(async (c) => {
      const b = await prepara(c);
      await aplicarArquivo(c, MIG); // idempotente: a segunda ida nao muda nada
      const p = await criaProduto(c, { fam: "pa", semCard: true });
      await criaOc(c, p, "encomendado", `SEGB804-${randomUUID().slice(0, 8)}`);
      const interno = await cardSem(c, "interno");
      const sql = "UPDATE public.produtos_acabados SET modelo_id = $2 WHERE id = $1";
      expect((await roda(c, null, "claims", sql, [p.produto, interno])).erro?.message, "ida: recusa").toBe("vinculo_origem_interno");
      await expect(aplicarArquivo(c, DROP), "o _down_drop recusa sem confirmacao").rejects.toThrow(/confirm/i);
      await aplicarArquivo(c, DOWN);
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgname IN ('trg_aad_vinculo_origem', 'trg_aad_oc_card_interno') AND NOT tgisinternal")).n, "o FREIO deixa os 4 gatilhos ligados").toBe(4);
      expect((await roda(c, null, "claims", sql, [p.produto, interno])).erro, "FREIO: passa-direto").toBeNull();
      expect((await criar(c, U.ed, "pa", await cardSem(c, "revenda"), dadosDe(b))).erro, "a RPC segue funcionando depois do FREIO").toBeNull();
      await c.query("SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)");
      await c.query("SAVEPOINT sp_cita");
      await c.query(`CREATE FUNCTION public._segb804_cita() RETURNS int LANGUAGE sql AS $f$ SELECT 1 /* fn_seg_oc_card_interno */ $f$`);
      await expect(aplicarArquivo(c, DROP)).rejects.toThrow(/cita/i);
      await c.query("ROLLBACK TO SAVEPOINT sp_cita");
      await aplicarArquivo(c, DROP);
      for (const sig of [NUCLEO, WRAPPER, FN_VINC, FN_OC]) expect((await um<{ o: string | null }>(c, "SELECT to_regprocedure($1)::text AS o", [sig])).o, `${sig} apagada`).toBeNull();
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_trigger WHERE tgname IN ('trg_aad_vinculo_origem', 'trg_aad_oc_card_interno') AND NOT tgisinternal")).n).toBe(0);
      await c.query("SELECT set_config('app.confirmo_apagar_seg_b', '', true)");
      await aplicarArquivo(c, MIG); // ida de novo
      const p2 = await criaProduto(c, { fam: "pa", semCard: true });
      await criaOc(c, p2, "encomendado", `SEGB804-${randomUUID().slice(0, 8)}`);
      expect((await roda(c, null, "claims", sql, [p2.produto, interno])).erro?.message, "ida de novo: recusa").toBe("vinculo_origem_interno");
    });
  });
});
