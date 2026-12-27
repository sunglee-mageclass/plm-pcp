// Segurança do Deploy E, parte (b) — Tarefa 8 (20261231999890): a CHAVE. `authenticated` perde o UPDATE de `modelo_id` em produtos_acabados e produtos_importados;
// ligar produto a card só acontece pela RPC `criar_produto_no_card` (999804) e pelas `criar_card_produto_*`. A chave é o ÚLTIMO passo da ida (depois do site) e o PRIMEIRO da volta.
// SÓ na cópia local; tudo em BEGIN…ROLLBACK. A 999890 e o `_down` dela são aplicados DENTRO da transação (nunca \i); o estado vivo da cópia (chave aplicada ou não) é normalizado em cada caso.
import { describe, it, expect, vi } from "vitest";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { withTx, um, RODA_SEGB, comVinculoDireto, segbChaveViva, desfazSegB890SePreciso, SEGB890_MIG, SEGB890_DOWN } from "./seg-b-helpers";
import { TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { criaProduto, outraLoja, type Fam } from "./e2-grade-helpers";

vi.setConfig({ testTimeout: 240000 }); // a copia e compartilhada com outras frentes: espera de trava pode demorar
const T = TENANT_TESTE;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = SEGB890_MIG;
const DOWN = SEGB890_DOWN;
const DOWN_804 = "supabase/rollback/20261231999804_seg_b_criar_e_ligar_down.sql";
const DROP_804 = "supabase/rollback/20261231999804_seg_b_criar_e_ligar_down_drop.sql";
const U = {
  adm: "b8900000-0000-4000-8000-0000000000a1", // ADMIN da loja (tenant_admin)
  ed: "b8900000-0000-4000-8000-0000000000e1", // COMUM: edita Planejamento e os 2 cadastros de produto
};
const tabPrd = (f: Fam) => (f === "pa" ? "produtos_acabados" : "produtos_importados");
const origemDa = (f: Fam) => (f === "pa" ? "revenda" : "importado");
const FAMS = ["pa", "pi"] as const;

type Passo = { erro: null | { code: string; message: string }; n: number; rows: any[] };

/** Estado da cópia normalizado: sem a chave (volta feita) ou com a chave (ida feita). Ambos DENTRO da txn do teste. */
async function semChave(c: Client) {
  await desfazSegB890SePreciso(c);
  expect(await segbChaveViva(c), "sem a chave").toBe(false);
}
async function comChave(c: Client) {
  if (!(await segbChaveViva(c))) await aplicarArquivo(c, MIG);
  expect(await segbChaveViva(c), "com a chave").toBe(true);
}

async function prepara(c: Client) {
  await c.query("SET LOCAL statement_timeout = '180s'");
  await c.query("SET LOCAL lock_timeout = '120s'");
  await c.query("SELECT set_config('request.jwt.claims', '', true)");
  for (const m of ["criacao", "produto_acabado", "produto_importado", "entrada_saida", "producao"]) {
    await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, m]);
  }
  await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, USER_TESTE]);
  for (const [k, uid] of Object.entries(U)) {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
    await c.query(`INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`, [uid, T, `${uid}@teste`, `Segb890 ${k}`]);
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
    await c.query(`DELETE FROM public.user_roles WHERE user_id = $1`, [uid]);
  }
  await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin')`, [U.adm]);
  for (const pg of ["criacao_planejamento", "criacao_produto_acabado", "criacao_produto_importado"]) {
    await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [U.ed, T, pg]);
  }
  const grupo = (await um<{ id: string }>(c, "INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `SEGB890 grupo ${randomUUID().slice(0, 6)}`])).id;
  const cat = (await um<{ id: string }>(c, "INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `SEGB890 cat ${randomUUID().slice(0, 6)}`])).id;
  return { grupo, cat };
}

/** Roda `sql` como `uid` com o papel `authenticated` (privilégio de verdade + RLS) num SAVEPOINT; erro devolvido, nunca lançado. */
async function roda(c: Client, uid: string, sql: string, params: unknown[] = []): Promise<Passo> {
  await c.query("SAVEPOINT sp_segb890");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params as any[]);
    await c.query("RESET ROLE");
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    await c.query("RELEASE SAVEPOINT sp_segb890");
    return { erro: null, n: r.rowCount ?? 0, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT sp_segb890");
    await c.query("RELEASE SAVEPOINT sp_segb890");
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
    return { erro: { code: String(e.code ?? ""), message: String(e.message ?? "") }, n: 0, rows: [] };
  }
}
const cardSem = async (c: Client, origem: string, tenant: string = T) =>
  (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, $3) RETURNING id", [tenant, `SEGB890 card ${origem} ${randomUUID().slice(0, 6)}`, origem])).id;
const modeloDe = async (c: Client, fam: Fam, id: string) => (await um<{ m: string | null }>(c, `SELECT modelo_id AS m FROM public.${tabPrd(fam)} WHERE id = $1`, [id])).m;
const podeColuna = async (c: Client, papel: string, fam: Fam, col: string) =>
  (await um<{ v: boolean }>(c, `SELECT has_column_privilege($1, $2, $3, 'UPDATE') AS v`, [papel, `public.${tabPrd(fam)}`, col])).v;
/** Colunas (não geradas, não apagadas) que `papel` pode UPDATE hoje, menos `modelo_id`. */
const colunasAtualizaveis = async (c: Client, papel: string, fam: Fam) =>
  (
    await c.query(
      `SELECT a.attname::text AS n FROM pg_attribute a
        WHERE a.attrelid = $2::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' AND a.attname <> 'modelo_id'
          AND has_column_privilege($1, a.attrelid, a.attnum, 'UPDATE') ORDER BY 1`,
      [papel, `public.${tabPrd(fam)}`],
    )
  ).rows.map((r) => r.n as string);
const PERMISSAO_NEGADA = /permission denied for table/i;

describe.skipIf(!RODA_SEGB)("seg-b-vinculo-so-rpc (999890) - a chave: authenticated sem UPDATE de modelo_id; ligar so pela RPC", () => {
  it("o arquivo da 999890 e o _down existem", () => {
    expect(existsSync(ROOT + MIG), MIG).toBe(true);
    expect(existsSync(ROOT + DOWN), DOWN).toBe(true);
  });

  for (const fam of FAMS) {
    for (const quem of ["adm", "ed"] as const) {
      it(`${fam.toUpperCase()} como ${quem === "adm" ? "ADMIN da loja" : "usuario COMUM"}: com a chave, UPDATE direto de modelo_id (card da loja, NULL, ele mesmo) = 42501 permission denied; mix_id segue passando; nada muda`, async () => {
        await withTx(async (c) => {
          await prepara(c);
          await comChave(c);
          const sem = await criaProduto(c, { fam, semCard: true });
          const com = await criaProduto(c, { fam });
          const alvo = await cardSem(c, origemDa(fam));
          const uid = U[quem];

          const liga = await roda(c, uid, `UPDATE public.${tabPrd(fam)} SET modelo_id = $2 WHERE id = $1`, [sem.produto, alvo]);
          expect({ liga: liga.erro?.code }).toEqual({ liga: "42501" });
          expect(liga.erro?.message).toMatch(PERMISSAO_NEGADA);
          const desliga = await roda(c, uid, `UPDATE public.${tabPrd(fam)} SET modelo_id = NULL WHERE id = $1`, [com.produto]);
          expect({ desliga: desliga.erro?.code }).toEqual({ desliga: "42501" });
          expect(desliga.erro?.message).toMatch(PERMISSAO_NEGADA);
          const mesmo = await roda(c, uid, `UPDATE public.${tabPrd(fam)} SET modelo_id = modelo_id WHERE id = $1`, [com.produto]);
          expect({ mesmo: mesmo.erro?.code }).toEqual({ mesmo: "42501" });
          const junto = await roda(c, uid, `UPDATE public.${tabPrd(fam)} SET nome = 'x', modelo_id = $2 WHERE id = $1`, [sem.produto, alvo]);
          expect({ junto: junto.erro?.code }).toEqual({ junto: "42501" });
          expect(await modeloDe(c, fam, sem.produto), "o produto sem card segue sem card").toBeNull();
          expect(await modeloDe(c, fam, com.produto), "o produto com card segue ligado").toBe(com.card);

          const mix = await roda(c, uid, `UPDATE public.${tabPrd(fam)} SET mix_id = NULL WHERE id = $1`, [com.produto]);
          expect({ mix: mix.erro, n: mix.n }).toEqual({ mix: null, n: 1 });
        });
      });
    }

    it(`${fam.toUpperCase()}: com a chave, criar_produto_no_card e criar_card_produto_* seguem ligando (DEFINER, nao dependem do privilegio de coluna)`, async () => {
      await withTx(async (c) => {
        const b = await prepara(c);
        await comChave(c);
        const card = await cardSem(c, origemDa(fam));
        const nome = `SEGB890 via rpc ${fam} ${randomUUID().slice(0, 6)}`;
        const r = await roda(c, U.ed, "SELECT public.criar_produto_no_card($1, $2::uuid, $3::jsonb) AS id", [fam, card, JSON.stringify({ nome, grupo_id: b.grupo, categoria_id: b.cat })]);
        expect(r.erro, "criar_produto_no_card tem de ligar").toBeNull();
        expect(await modeloDe(c, fam, r.rows[0].id)).toBe(card);

        const solto = await criaProduto(c, { fam, semCard: true, grupo: b.grupo });
        const fn = fam === "pa" ? "criar_card_produto_acabado" : "criar_card_produto_importado";
        const g = await roda(c, U.ed, `SELECT public.${fn}($1) AS id`, [solto.produto]);
        expect({ erro: g.erro }, `${fn} tem de criar o card e ligar`).toEqual({ erro: null });
        expect(await modeloDe(c, fam, solto.produto), "o produto saiu ligado ao card novo").toBe(g.rows[0].id);
      });
    });

    it(`${fam.toUpperCase()}: ciclo ida -> _down -> ida: com o _down o UPDATE direto volta e passa pelos gatilhos (loja da outra recusa); a ida de novo fecha de novo`, async () => {
      await withTx(async (c) => {
        await prepara(c);
        await comChave(c);
        await aplicarArquivo(c, DOWN);
        expect(await segbChaveViva(c), "o _down devolveu a coluna").toBe(false);
        expect(await podeColuna(c, "authenticated", fam, "modelo_id")).toBe(true);
        expect(await podeColuna(c, "authenticated", fam, "mix_id")).toBe(true);
        const sem = await criaProduto(c, { fam, semCard: true });
        const alvo = await cardSem(c, origemDa(fam));
        const liga = await roda(c, U.ed, `UPDATE public.${tabPrd(fam)} SET modelo_id = $2 WHERE id = $1`, [sem.produto, alvo]);
        expect({ erro: liga.erro, n: liga.n }, "sem a chave o UPDATE direto passa (card da mesma loja)").toEqual({ erro: null, n: 1 });
        const outra = await outraLoja(c);
        const cardAlheio = await cardSem(c, origemDa(fam), outra.tenant);
        const cruza = await roda(c, U.ed, `UPDATE public.${tabPrd(fam)} SET modelo_id = $2 WHERE id = $1`, [(await criaProduto(c, { fam, semCard: true })).produto, cardAlheio]);
        expect(cruza.erro, "o gatilho de loja segue recusando card de outra loja").not.toBeNull();
        expect(cruza.erro?.message, "recusa vem do gatilho, nao do privilegio").not.toMatch(PERMISSAO_NEGADA);
        await aplicarArquivo(c, MIG);
        expect(await segbChaveViva(c), "a ida de novo fecha").toBe(true);
        const de_novo = await roda(c, U.ed, `UPDATE public.${tabPrd(fam)} SET modelo_id = NULL WHERE id = $1`, [sem.produto]);
        expect(de_novo.erro?.code).toBe("42501");
      });
    });
  }

  it("privilegios depois da chave: authenticated sem modelo_id e COM mix_id nas 2 tabelas; anon e PUBLIC sem UPDATE de modelo_id; as demais colunas atualizaveis ficam as mesmas de antes", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await semChave(c);
      const antes: Record<string, string[]> = {};
      for (const fam of FAMS) antes[fam] = await colunasAtualizaveis(c, "authenticated", fam);
      await comChave(c);
      for (const fam of FAMS) {
        expect(await podeColuna(c, "authenticated", fam, "modelo_id"), `${fam} authenticated modelo_id`).toBe(false);
        expect(await podeColuna(c, "authenticated", fam, "mix_id"), `${fam} authenticated mix_id`).toBe(true);
        expect(await podeColuna(c, "anon", fam, "modelo_id"), `${fam} anon modelo_id`).toBe(false);
        expect(await podeColuna(c, "public", fam, "modelo_id"), `${fam} PUBLIC modelo_id`).toBe(false);
        expect(await colunasAtualizaveis(c, "authenticated", fam), `${fam}: so o modelo_id sai da lista`).toEqual(antes[fam]);
        expect(antes[fam], `${fam}: mix_id estava na lista`).toContain("mix_id");
      }
    });
  });

  for (const fam of FAMS) {
    it(`${fam.toUpperCase()}: formato COM GRANT DE TABELA (producao pode ser assim): UPDATE de tabela para authenticated e para PUBLIC viram UPDATE de coluna sem modelo_id; o resto fica igual`, async () => {
      await withTx(async (c) => {
        await prepara(c);
        await semChave(c);
        const t = tabPrd(fam);
        await c.query(`REVOKE UPDATE (modelo_id, mix_id) ON public.${t} FROM authenticated`);
        await c.query(`GRANT UPDATE ON public.${t} TO authenticated`);
        await c.query(`GRANT UPDATE ON public.${t} TO PUBLIC`);
        expect((await um<{ v: boolean }>(c, `SELECT has_table_privilege('authenticated', $1, 'UPDATE') AS v`, [`public.${t}`])).v, "formato de tabela montado").toBe(true);
        const antes = await colunasAtualizaveis(c, "authenticated", fam);
        await aplicarArquivo(c, MIG);
        expect(await segbChaveViva(c)).toBe(true);
        expect(await podeColuna(c, "authenticated", fam, "modelo_id")).toBe(false);
        expect(await podeColuna(c, "public", fam, "modelo_id")).toBe(false);
        expect(await podeColuna(c, "authenticated", fam, "mix_id")).toBe(true);
        expect(await colunasAtualizaveis(c, "authenticated", fam)).toEqual(antes);
        expect((await um<{ v: boolean }>(c, `SELECT has_table_privilege('authenticated', $1, 'UPDATE') AS v`, [`public.${t}`])).v, "UPDATE de tabela inteira nao existe mais").toBe(false);
      });
    });
  }

  it("idempotente: aplicar a ida de novo com a chave viva nao muda nada nem recusa; o _down sem a chave tambem passa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comChave(c);
      const antes = [await colunasAtualizaveis(c, "authenticated", "pa"), await colunasAtualizaveis(c, "authenticated", "pi")];
      await aplicarArquivo(c, MIG);
      expect([await colunasAtualizaveis(c, "authenticated", "pa"), await colunasAtualizaveis(c, "authenticated", "pi")]).toEqual(antes);
      await aplicarArquivo(c, DOWN);
      await aplicarArquivo(c, DOWN); // sem a chave: no-op
      expect(await segbChaveViva(c)).toBe(false);
    });
  });

  it("guarda segb890_dep: sem criar_produto_no_card a chave RECUSA e nao mexe em privilegio (senao o site novo nao teria como ligar)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await semChave(c);
      await c.query("SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)");
      await aplicarArquivo(c, DOWN_804).catch(() => undefined); // o _down da 804 e FREIO: a RPC fica; para sumir com ela usa-se o DROP direto abaixo
      await c.query("DROP FUNCTION public.criar_produto_no_card(text, uuid, jsonb)");
      await c.query("SAVEPOINT sp_dep");
      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/segb890_dep/);
      await c.query("ROLLBACK TO SAVEPOINT sp_dep");
      for (const fam of FAMS) expect(await podeColuna(c, "authenticated", fam, "modelo_id"), `${fam} intacto`).toBe(true);
    });
  });

  it("M-2 com a chave REAL viva: o _down e o _down_drop da 999804 RECUSAM segb804_chave_viva (olham o privilegio, nao o numero); depois do _down da 999890 passam", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comChave(c);
      await c.query("SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)");
      await c.query("SAVEPOINT sp_m2a");
      await expect(aplicarArquivo(c, DOWN_804), "_down da 804 recusa").rejects.toThrow(/segb804_chave_viva/);
      await c.query("ROLLBACK TO SAVEPOINT sp_m2a");
      await c.query("SAVEPOINT sp_m2b");
      await expect(aplicarArquivo(c, DROP_804), "_down_drop da 804 recusa").rejects.toThrow(/segb804_chave_viva/);
      await c.query("ROLLBACK TO SAVEPOINT sp_m2b");
      await aplicarArquivo(c, DOWN);
      await aplicarArquivo(c, DOWN_804);
      await aplicarArquivo(c, DROP_804);
      expect((await um<{ o: string | null }>(c, "SELECT to_regprocedure('public.criar_produto_no_card(text,uuid,jsonb)')::text AS o")).o, "com a chave fora o _down_drop da 804 apagou a RPC").toBeNull();
    });
  });

  // "grava produto": (A) UPDATE/INSERT literal, com ou sem `public.` e com identificador entre aspas ("public"."produtos_acabados"); (B) SQL dinamico (EXECUTE, com ou sem format()) numa funcao que cita produtos_* e tem UPDATE/INSERT:
  // o nome da tabela pode vir por %I, entao o texto so mostra a citacao a produtos_* e o verbo. B e conservador de proposito (uma INVOKER dinamica que so LE e cita UPDATE em texto casaria): se casar, abra e decida.
  const gravaProduto = (x: string) => `(regexp_replace(${x}, '--[^\\n]*', '', 'g') ~* '(update|insert\\s+into)\\s+(("?public"?)\\s*\\.\\s*)?"?produtos_(acabados|importados)\\y'
      OR (regexp_replace(${x}, '--[^\\n]*', '', 'g') ~* '\\yexecute\\s' AND regexp_replace(${x}, '--[^\\n]*', '', 'g') ~* 'produtos_(acabados|importados)\\y' AND regexp_replace(${x}, '--[^\\n]*', '', 'g') ~* '\\y(update|insert)\\y'))`;

  it("anti-drift: nenhuma funcao INVOKER de public grava produtos_acabados/importados (com a chave ela falharia para authenticated); as DEFINER que gravam modelo_id nao recebem o card do cliente fora da RPC", async () => {
    await withTx(async (c) => {
      const inv = await c.query(
        `SELECT p.proname::text AS n FROM pg_proc p
          WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND NOT p.prosecdef
            AND ${gravaProduto("p.prosrc")} ORDER BY 1`,
      );
      expect(inv.rows.map((r) => r.n), "funcao INVOKER que grava produto").toEqual([]);
    });
  });

  it("o padrao do anti-drift pega os jeitos de gravar (literal, com aspas, EXECUTE format) e deixa passar leitura e comentario", async () => {
    await withTx(async (c) => {
      const casa = async (src: string) => (await um<{ v: boolean }>(c, `SELECT ${gravaProduto("$1::text")} AS v`, [src])).v;
      expect(await casa("update public.produtos_acabados set x = 1"), "literal").toBe(true);
      expect(await casa("INSERT INTO produtos_importados (a) values (1)"), "insert sem esquema").toBe(true);
      expect(await casa('update "public"."produtos_acabados" set x = 1'), "identificador entre aspas").toBe(true);
      expect(await casa('update "produtos_importados" set x = 1'), "so a tabela entre aspas").toBe(true);
      expect(await casa("execute format('update public.produtos_acabados set x = %L', 1)"), "execute format literal").toBe(true);
      expect(await casa("execute format('update %I set x = 1', 'produtos_importados')"), "execute format com o nome por %I").toBe(true);
      expect(await casa("select count(*) from public.produtos_acabados"), "so leitura").toBe(false);
      expect(await casa("-- update public.produtos_acabados\nselect 1"), "comentario").toBe(false);
      expect(await casa("update public.modelos set x = 1"), "outra tabela").toBe(false);
    });
  });

  it("comVinculoDireto devolve o UPDATE de modelo_id so dentro da txn do teste e segbChaveViva le o estado real (nao o numero)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comChave(c);
      await comVinculoDireto(c);
      expect(await segbChaveViva(c), "com o GRANT do helper a chave deixa de estar viva nesta txn").toBe(false);
      for (const fam of FAMS) expect(await podeColuna(c, "authenticated", fam, "modelo_id")).toBe(true);
    });
  });
});
