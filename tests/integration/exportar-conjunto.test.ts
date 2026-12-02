/**
 * Export — agrupar por CONJUNTO no SERVIDOR + coluna opcional "Preco do conjunto" (frente "preco compartilhado do conjunto", Task 4;
 * migration 20261219160000_exportar_agrupar_conjunto + inverso em supabase/rollback/). SO na copia local (exigeBancoLocal), cada caso
 * em txn revertida (withTx). Se a copia ainda nao tem a migration, ela e aplicada DENTRO da txn pelo harness (mig-txn: sem
 * BEGIN/COMMIT, NUNCA \i). As RPCs rodam com claims do super admin da Loja Teste (o wrapper e DEFINER).
 *
 * Pinos:
 *  - SEPARADO (default): 1 linha por produto, igual a antes + a meta `_conjunto_id` (sempre) + a coluna `preco_conjunto` quando pedida
 *    (preco efetivo do conjunto repetido em cada membro; vazio nos avulsos/orfaos; `editado` vence a soma; escopo de loja);
 *  - AGRUPADO: nivel 1 = 1 linha por conjunto ("Conjunto: A + B" por REF; REF do 1o; preco = efetivo; o resto vazio; sem _modelo_id/_rev) +
 *    1 linha por avulso; orfao (conjunto de 1 no recorte) = linha normal; niveis 2/3 NAO colapsam; `total` e `_limite`/`_offset` contam
 *    UNIDADES (os membros nunca se partem entre paginas);
 *  - compat: chamada antiga (sem _agrupar) = separado; `_agrupar` NULL = separado; portao/ACL/sobrecargas intactos;
 *  - _down devolve _core (7 args, 9184788f) e wrapper (6 args, 1d19d51f); a ida e idempotente.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, comoUsuario, semUsuario, um, TENANT_TESTE as T, USER_TESTE as U } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { LOCAL } from "./integracao-helpers";

const MIG = "supabase/migrations/20261219160000_exportar_agrupar_conjunto.sql";
const DOWN = "supabase/rollback/20261219160000_exportar_agrupar_conjunto_down.sql";
const SIG_CORE8 = "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean)";
const SIG_CORE7 = "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)";
const SIG_EXP7 = "public.exportar_produtos(text,text,text[],text[],integer,integer,boolean)";
const SIG_EXP6 = "public.exportar_produtos(text,text,text[],text[],integer,integer)";
const MD5_CORE_ANTES = "9184788f33a17e15c6e97d69476f56a2";
const MD5_CORE_DEPOIS = "8fc2d7afbef22cd61937c945b1546c75";
const MD5_EXP_ANTES = "1d19d51f9c9ea2d2b45b916b4cb4b89b";
const MD5_EXP_DEPOIS = "09314059863594e7b9019aee5909baa6";
const COL = "QA-CONJ-EXP";

type Linha = Record<string, any>;
type Ret = { colunas: string[]; total: number; niveis: Record<string, Linha[]> };

/** O export novo vivo NESTA txn (se a copia ainda nao tem, a ida roda dentro da txn). */
async function viva(c: Client): Promise<void> {
  try {
    if ((await um<{ ok: boolean }>(c, `SELECT to_regprocedure('${SIG_CORE8}') IS NOT NULL AS ok`)).ok === false) await aplicarArquivo(c, MIG);
  } finally {
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
  }
}

async function modelo(c: Client, nome: string, o: { ref?: string | null; preco?: number | null; conjunto?: string | null; tenant?: string; sub?: string } = {}): Promise<string> {
  const id = (
    await um<{ id: string }>(
      c,
      `INSERT INTO public.modelos (tenant_id, nome, origem, conjunto_id, colecao, subcolecao, ref, preco_venda)
       VALUES ($1, $2, 'interno', $3, $4, $5, $6, $7) RETURNING id`,
      [o.tenant ?? T, nome, o.conjunto ?? null, COL, o.sub ?? "S1", o.ref ?? null, o.preco ?? null],
    )
  ).id;
  return id;
}
const novoConjunto = () => crypto.randomUUID();

async function exporta(c: Client, campos: string[], niveis: string[], o: { agrupar?: boolean | null; limite?: number | null; offset?: number; sub?: string | null } = {}): Promise<Ret> {
  await comoUsuario(c, U);
  const usaAgrupar = "agrupar" in o;
  const sql = usaAgrupar
    ? `SELECT public.exportar_produtos($1, $2, $3::text[], $4::text[], $5, $6, $7) AS j`
    : `SELECT public.exportar_produtos($1, $2, $3::text[], $4::text[], $5, $6) AS j`;
  const args: unknown[] = [COL, o.sub ?? null, campos, niveis, o.limite ?? null, o.offset ?? 0];
  if (usaAgrupar) args.push(o.agrupar);
  return (await um<{ j: Ret }>(c, sql, args)).j;
}
const porNome = (r: Ret, nivel = "1") => Object.fromEntries((r.niveis[nivel] ?? []).map((l) => [l.nome, l]));

/** Cenario base: conjunto C1 = {Blusa Z (REF ZB, 100), Saia Z (REF ZA, 80)}; avulso Vestido Y (REF ZC, 50). */
async function semeia(c: Client) {
  const c1 = novoConjunto();
  const blusa = await modelo(c, "ZZ Blusa Conj", { ref: "ZB0001", preco: 100, conjunto: c1 });
  const saia = await modelo(c, "ZZ Saia Conj", { ref: "ZA0001", preco: 80, conjunto: c1 });
  const avulso = await modelo(c, "ZZ Vestido Avulso", { ref: "ZC0001", preco: 50 });
  return { c1, blusa, saia, avulso };
}

describe.skipIf(!hasDb || !LOCAL)("Export — conjunto (agrupar no servidor + preco_conjunto)", () => {
  it("SEPARADO: 1 linha por produto; preco_conjunto = soma viva repetida nos membros, vazio no avulso; _conjunto_id na meta SEMPRE", async () => {
    await withTx(async (c) => {
      await viva(c);
      const s = await semeia(c);
      const r = await exporta(c, ["nome", "ref_sku", "preco_venda", "preco_conjunto"], ["1"]);
      expect(r.total).toBe(3);
      expect(r.colunas).toEqual(["nome", "ref_sku", "preco_venda", "preco_conjunto"]);
      const l = porNome(r);
      expect(Object.keys(l)).toHaveLength(3);
      expect(l["ZZ Blusa Conj"]).toMatchObject({ ref_sku: "ZB0001", preco_venda: 100, preco_conjunto: 180, _conjunto_id: s.c1, _modelo_id: s.blusa });
      expect(l["ZZ Saia Conj"]).toMatchObject({ ref_sku: "ZA0001", preco_venda: 80, preco_conjunto: 180, _conjunto_id: s.c1, _modelo_id: s.saia });
      expect(l["ZZ Vestido Avulso"]).toMatchObject({ preco_venda: 50, preco_conjunto: null, _conjunto_id: null, _modelo_id: s.avulso });
      expect(l["ZZ Vestido Avulso"]._agrupado).toBeUndefined();
    });
  });

  it("SEPARADO sem a coluna pedida: nao vaza 'preco_conjunto' nas linhas (so a meta _conjunto_id)", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semeia(c);
      const r = await exporta(c, ["nome", "preco_venda"], ["1"]);
      for (const l of r.niveis["1"]) {
        expect(l).not.toHaveProperty("preco_conjunto");
        expect(l).toHaveProperty("_conjunto_id");
        expect(l).toHaveProperty("_modelo_id");
      }
    });
  });

  it("preco_conjunto: valor EDITADO vence a soma (sem alterar o preco individual); editado=false com valor gravado = soma; membro sem preco conta 0", async () => {
    await withTx(async (c) => {
      await viva(c);
      const s = await semeia(c);
      await c.query(`INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco, editado) VALUES ($1, $2, 150, true)`, [s.c1, T]);
      let l = porNome(await exporta(c, ["nome", "preco_venda", "preco_conjunto"], ["1"]));
      expect(l["ZZ Blusa Conj"]).toMatchObject({ preco_venda: 100, preco_conjunto: 150 });
      expect(l["ZZ Saia Conj"]).toMatchObject({ preco_venda: 80, preco_conjunto: 150 });
      // editado = false com um valor residual: volta a soma viva
      await c.query(`UPDATE public.conjunto_precos SET editado = false WHERE conjunto_id = $1`, [s.c1]);
      l = porNome(await exporta(c, ["nome", "preco_conjunto"], ["1"]));
      expect(l["ZZ Blusa Conj"].preco_conjunto).toBe(180);
      // membro sem preco = 0 na soma
      await c.query(`UPDATE public.modelos SET preco_venda = NULL WHERE id = $1`, [s.saia]);
      l = porNome(await exporta(c, ["nome", "preco_conjunto"], ["1"]));
      expect(l["ZZ Blusa Conj"].preco_conjunto).toBe(100);
    });
  });

  it("escopo de LOJA: membros/preco de outra loja com o MESMO conjunto_id nao entram na soma nem no preco editado", async () => {
    await withTx(async (c) => {
      await viva(c);
      const s = await semeia(c);
      const outra = (await um<{ id: string }>(c, `SELECT id FROM public.tenants WHERE id <> $1 LIMIT 1`, [T])).id;
      await modelo(c, "ZZ Intruso Outra Loja", { ref: "ZX0001", preco: 1000, conjunto: s.c1, tenant: outra });
      await c.query(`INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco, editado) VALUES ($1, $2, 7, true)`, [s.c1, outra]);
      const l = porNome(await exporta(c, ["nome", "preco_conjunto"], ["1"]));
      expect(l["ZZ Blusa Conj"].preco_conjunto).toBe(180); // soma da PROPRIA loja; o editado de outra loja nao vale
      const g = porNome(await exporta(c, ["nome", "preco_conjunto"], ["1"], { agrupar: true }));
      expect(g["Conjunto: ZZ Saia Conj + ZZ Blusa Conj"].preco_conjunto).toBe(180);
    });
  });

  it("AGRUPADO: 1 linha por conjunto ('Conjunto: A + B' por REF, REF do 1o, preco efetivo, resto vazio, sem _modelo_id/_rev) + 1 por avulso; total = unidades", async () => {
    await withTx(async (c) => {
      await viva(c);
      const s = await semeia(c);
      await c.query(`UPDATE public.modelos SET peso_kg = 0.5, titulo_pagina = 'T' WHERE id = ANY($1::uuid[])`, [[s.blusa, s.saia]]);
      const campos = ["nome", "ref_sku", "preco_venda", "preco_conjunto", "preco_anterior", "peso", "titulo", "colecao", "subcolecao", "origem", "cor_base", "tamanho", "lancado", "status_kanban"];
      const sep = await exporta(c, campos, ["1"]);
      const r = await exporta(c, campos, ["1"], { agrupar: true });
      expect(r.total).toBe(2);
      expect(sep.total).toBe(3);
      expect(r.niveis["1"]).toHaveLength(2);
      const conj = r.niveis["1"].find((l) => String(l.nome).startsWith("Conjunto:"))!;
      // REF ordena: ZA0001 (Saia) antes de ZB0001 (Blusa); o 1o membro e a Saia
      expect(conj.nome).toBe("Conjunto: ZZ Saia Conj + ZZ Blusa Conj");
      expect(conj).toMatchObject({ ref_sku: "ZA0001", preco_venda: 180, preco_conjunto: 180, colecao: COL, subcolecao: "S1", _conjunto_id: s.c1, _agrupado: true });
      // o resto da linha de conjunto fica VAZIO
      for (const k of ["preco_anterior", "peso", "titulo", "origem", "cor_base", "tamanho", "lancado", "status_kanban"]) expect(conj[k], k).toBeNull();
      expect(conj).not.toHaveProperty("_modelo_id");
      expect(conj).not.toHaveProperty("_rev");
      // o avulso sai IGUAL ao modo separado
      const av = r.niveis["1"].find((l) => l.nome === "ZZ Vestido Avulso")!;
      expect(av).toEqual(sep.niveis["1"].find((l) => l.nome === "ZZ Vestido Avulso"));
    });
  });

  it("AGRUPADO usa o preco EDITADO do conjunto; sem preco nenhum no conjunto = vazio (nao 0)", async () => {
    await withTx(async (c) => {
      await viva(c);
      const s = await semeia(c);
      await c.query(`INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco, editado) VALUES ($1, $2, 149.9, true)`, [s.c1, T]);
      let r = await exporta(c, ["nome", "preco_venda", "preco_conjunto"], ["1"], { agrupar: true });
      let conj = r.niveis["1"].find((l) => String(l.nome).startsWith("Conjunto:"))!;
      expect(conj).toMatchObject({ preco_venda: 149.9, preco_conjunto: 149.9 });
      await c.query(`DELETE FROM public.conjunto_precos WHERE conjunto_id = $1`, [s.c1]);
      await c.query(`UPDATE public.modelos SET preco_venda = NULL WHERE conjunto_id = $1`, [s.c1]);
      r = await exporta(c, ["nome", "preco_venda", "preco_conjunto"], ["1"], { agrupar: true });
      conj = r.niveis["1"].find((l) => String(l.nome).startsWith("Conjunto:"))!;
      expect(conj.preco_venda).toBeNull();
      expect(conj.preco_conjunto).toBeNull();
    });
  });

  it("conjunto de 3 membros: rotulo por REF (nulo por ultimo), REF do 1o; 2 conjuntos distintos = 2 linhas", async () => {
    await withTx(async (c) => {
      await viva(c);
      const c1 = novoConjunto();
      const c2 = novoConjunto();
      await modelo(c, "ZZ Terceira", { ref: null, preco: 10, conjunto: c1 });
      await modelo(c, "ZZ Segunda", { ref: "ZM0002", preco: 20, conjunto: c1 });
      await modelo(c, "ZZ Primeira", { ref: "ZM0001", preco: 30, conjunto: c1 });
      await modelo(c, "ZZ Par A", { ref: "ZP0001", preco: 5, conjunto: c2 });
      await modelo(c, "ZZ Par B", { ref: "ZP0002", preco: 6, conjunto: c2 });
      const r = await exporta(c, ["nome", "ref_sku", "preco_conjunto"], ["1"], { agrupar: true });
      expect(r.total).toBe(2);
      const nomes = r.niveis["1"].map((l) => l.nome).sort();
      expect(nomes).toEqual(["Conjunto: ZZ Par A + ZZ Par B", "Conjunto: ZZ Primeira + ZZ Segunda + ZZ Terceira"]);
      const tres = r.niveis["1"].find((l) => String(l.nome).includes("Terceira"))!;
      expect(tres).toMatchObject({ ref_sku: "ZM0001", preco_conjunto: 60 });
    });
  });

  it("ORFAO (conjunto_id com 1 produto so): linha normal nos dois modos, preco_conjunto vazio, nunca 'Conjunto:'", async () => {
    await withTx(async (c) => {
      await viva(c);
      await modelo(c, "ZZ Orfao", { ref: "ZO0001", preco: 40, conjunto: novoConjunto() });
      const sep = await exporta(c, ["nome", "preco_venda", "preco_conjunto"], ["1"]);
      const agr = await exporta(c, ["nome", "preco_venda", "preco_conjunto"], ["1"], { agrupar: true });
      expect(sep.niveis["1"][0]).toMatchObject({ nome: "ZZ Orfao", preco_venda: 40, preco_conjunto: null });
      expect(agr.niveis["1"][0]).toMatchObject({ nome: "ZZ Orfao", preco_venda: 40, preco_conjunto: null });
      expect(agr.total).toBe(1);
    });
  });

  it("recorte: so UM membro do conjunto na subcolecao filtrada = linha normal (nao colapsa), com o preco_conjunto do conjunto inteiro", async () => {
    await withTx(async (c) => {
      await viva(c);
      const c1 = novoConjunto();
      await modelo(c, "ZZ Dentro", { ref: "ZD0001", preco: 100, conjunto: c1, sub: "SUB-A" });
      await modelo(c, "ZZ Fora", { ref: "ZD0002", preco: 50, conjunto: c1, sub: "SUB-B" });
      const agr = await exporta(c, ["nome", "preco_venda", "preco_conjunto"], ["1"], { agrupar: true, sub: "SUB-A" });
      expect(agr.total).toBe(1);
      expect(agr.niveis["1"][0]).toMatchObject({ nome: "ZZ Dentro", preco_venda: 100, preco_conjunto: 150 });
      expect(agr.niveis["1"][0]._agrupado).toBeUndefined();
    });
  });

  it("PAGINACAO por unidade: _limite/_offset contam conjuntos+avulsos; o conjunto nunca se parte entre paginas; separado conta produtos", async () => {
    await withTx(async (c) => {
      await viva(c);
      // unidades por nome do 1o membro: "A..." (avulso), "B..." (conjunto de 2), "C..." (avulso)
      const c1 = novoConjunto();
      await modelo(c, "ZZ A Avulso", { ref: "ZA1", preco: 1 });
      await modelo(c, "ZZ B Um", { ref: "ZB1", preco: 2, conjunto: c1 });
      await modelo(c, "ZZ B Dois", { ref: "ZB2", preco: 3, conjunto: c1 });
      await modelo(c, "ZZ C Avulso", { ref: "ZC1", preco: 4 });
      const sep = await exporta(c, ["nome"], ["1"], { agrupar: false });
      expect(sep.total).toBe(4);
      const paginas: string[][] = [];
      for (let off = 0; off < 3; off++) {
        const p = await exporta(c, ["nome"], ["1"], { agrupar: true, limite: 1, offset: off });
        expect(p.total).toBe(3); // unidades do recorte inteiro, em toda pagina
        paginas.push(p.niveis["1"].map((l) => l.nome as string));
      }
      expect(paginas).toEqual([["ZZ A Avulso"], ["Conjunto: ZZ B Um + ZZ B Dois"], ["ZZ C Avulso"]]);
      // pagina de 2 unidades: conjunto + avulso na mesma pagina; alem do fim = vazia
      const p2 = await exporta(c, ["nome"], ["1"], { agrupar: true, limite: 2, offset: 1 });
      expect(p2.niveis["1"].map((l) => l.nome)).toEqual(["Conjunto: ZZ B Um + ZZ B Dois", "ZZ C Avulso"]);
      const alem = await exporta(c, ["nome"], ["1"], { agrupar: true, limite: 5, offset: 9 });
      expect(alem.niveis["1"]).toEqual([]);
      expect(alem.total).toBe(3);
    });
  });

  it("niveis 2 e 3 NAO colapsam: o agrupado so muda o nivel 1 (os outros niveis saem com os mesmos produtos)", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semeia(c);
      const sep = await exporta(c, ["nome", "ref_sku", "cor_base", "tamanho"], ["1", "2", "3"]);
      const agr = await exporta(c, ["nome", "ref_sku", "cor_base", "tamanho"], ["1", "2", "3"], { agrupar: true });
      const chave = (l: Linha) => JSON.stringify(l);
      for (const n of ["2", "3"]) {
        expect(agr.niveis[n].map(chave).sort(), `nivel ${n}`).toEqual(sep.niveis[n].map(chave).sort());
      }
      expect(sep.niveis["1"]).toHaveLength(3);
      expect(agr.niveis["1"]).toHaveLength(2);
      // so os niveis 2/3 (sem o 1) tambem funcionam no modo agrupado
      const so2 = await exporta(c, ["nome", "cor_base"], ["2"], { agrupar: true });
      expect(so2.niveis["2"].map((l) => l.nome).sort()).toEqual(["ZZ Blusa Conj", "ZZ Saia Conj", "ZZ Vestido Avulso"]);
    });
  });

  it("grade (colunas dinamicas) no agrupado: a linha de conjunto traz as colunas de grade VAZIAS", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semeia(c);
      await comoUsuario(c, U);
      const tams = (await um<{ t: string[] }>(c, `SELECT array(SELECT jsonb_array_elements_text(coalesce(tamanhos_grade,'[]'::jsonb))) AS t FROM public.tenant_config WHERE tenant_id = $1`, [T])).t;
      if (tams.length === 0) return; // loja sem tamanhos configurados: nada a conferir
      const r = await exporta(c, ["nome", "grade_qtd_planejada"], ["1", "2"], { agrupar: true });
      const conj = r.niveis["1"].find((l) => String(l.nome).startsWith("Conjunto:"))!;
      for (const t of tams) expect(conj[`gplan__${t}`], t).toBeNull();
      expect(r.colunas).toContain(`gplan__${tams[0]}`);
    });
  });

  it("compat: chamada SEM _agrupar (6 args) = separado; _agrupar NULL = separado; _agrupar false = separado (mesmo resultado)", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semeia(c);
      const campos = ["nome", "ref_sku", "preco_venda", "preco_conjunto"];
      const a = await exporta(c, campos, ["1"]);
      const b = await exporta(c, campos, ["1"], { agrupar: null });
      const f = await exporta(c, campos, ["1"], { agrupar: false });
      expect(b).toEqual(a);
      expect(f).toEqual(a);
      expect(a.total).toBe(3);
      // o _core direto (sem JWT) tambem aceita as chamadas antigas de 6/7 args
      await semUsuario(c);
      const core = (await um<{ j: Ret }>(c, `SELECT public._exportar_produtos_core($1, $2, NULL, ARRAY['nome']::text[], ARRAY['1']::text[], NULL) AS j`, [T, COL])).j;
      expect(core.total).toBe(3);
    });
  });

  it("portao e seguranca: sem login/sem exportar_dados = 42501 tambem com _agrupar; ACL do _core fechada; so 1 sobrecarga de cada", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semeia(c);
      await semUsuario(c);
      await c.query("SAVEPOINT sp_a");
      await c.query("SET LOCAL ROLE authenticated");
      let erro = "";
      try {
        await c.query(`SELECT public.exportar_produtos($1, NULL, ARRAY['nome']::text[], ARRAY['1']::text[], NULL, 0, true)`, [COL]);
      } catch (e) {
        erro = (e as { code?: string }).code ?? "?";
      }
      await c.query("ROLLBACK TO SAVEPOINT sp_a");
      await c.query("RESET ROLE");
      expect(erro).toBe("42501");
      const p = async (role: string, sig: string) => (await um<{ ok: boolean }>(c, `SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok`, [role, sig])).ok;
      for (const r of ["public", "anon", "authenticated"]) expect(await p(r, SIG_CORE8), `core ${r}`).toBe(false);
      expect(await p("service_role", SIG_CORE8)).toBe(true);
      expect(await p("anon", SIG_EXP7)).toBe(false);
      expect(await p("authenticated", SIG_EXP7)).toBe(true);
      const n = await um<{ w: number; k: number }>(c, `SELECT (SELECT count(*)::int FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='exportar_produtos') AS w, (SELECT count(*)::int FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='_exportar_produtos_core') AS k`);
      expect(n).toEqual({ w: 1, k: 1 });
      const m = await um<{ core: string; exp: string }>(c, `SELECT md5(pg_get_functiondef('${SIG_CORE8}'::regprocedure)) AS core, md5(pg_get_functiondef('${SIG_EXP7}'::regprocedure)) AS exp`);
      expect(m).toEqual({ core: MD5_CORE_DEPOIS, exp: MD5_EXP_DEPOIS });
    });
  });

  it("volta/ida: _down devolve _core 7 args (9184788f) e wrapper 6 args (1d19d51f), com a ACL de antes; a ida volta aos md5 novos; ambas idempotentes", async () => {
    await withTx(async (c) => {
      await viva(c);
      const md5 = async (sig: string) => (await um<{ m: string | null }>(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m`, [sig])).m;
      await aplicarArquivo(c, DOWN);
      await aplicarArquivo(c, DOWN); // idempotente
      expect(await md5(SIG_CORE7)).toBe(MD5_CORE_ANTES);
      expect(await md5(SIG_EXP6)).toBe(MD5_EXP_ANTES);
      expect(await md5(SIG_CORE8)).toBeNull();
      expect(await md5(SIG_EXP7)).toBeNull();
      const p = async (role: string, sig: string) => (await um<{ ok: boolean }>(c, `SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok`, [role, sig])).ok;
      for (const r of ["public", "anon", "authenticated"]) expect(await p(r, SIG_CORE7), `core ${r}`).toBe(false);
      expect(await p("authenticated", SIG_EXP6)).toBe(true);
      expect(await p("anon", SIG_EXP6)).toBe(false);
      await aplicarArquivo(c, MIG);
      await aplicarArquivo(c, MIG); // idempotente
      expect(await md5(SIG_CORE8)).toBe(MD5_CORE_DEPOIS);
      expect(await md5(SIG_EXP7)).toBe(MD5_EXP_DEPOIS);
      expect(await md5(SIG_CORE7)).toBeNull();
      expect(await md5(SIG_EXP6)).toBeNull();
    });
  });

  it("a ida RECUSA estado inesperado do _core (texto alterado por fora) e nada muda", async () => {
    await withTx(async (c) => {
      await viva(c);
      await aplicarArquivo(c, DOWN); // volta aos 7/6 args
      // adultera o _core de antes (comentario no fim do corpo): a guarda tem de recusar
      const def = (await um<{ d: string }>(c, `SELECT pg_get_functiondef('${SIG_CORE7}'::regprocedure) AS d`)).d;
      await c.query(def.replace(/\nEND\n\$function\$/, "\n-- adulterado\nEND\n$function$"));
      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/export_conjunto_guard/);
      const m = (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef('${SIG_CORE7}'::regprocedure)) AS m`)).m;
      expect(m).not.toBe(MD5_CORE_ANTES);
      expect((await um<{ ok: boolean }>(c, `SELECT to_regprocedure('${SIG_CORE8}') IS NULL AS ok`)).ok).toBe(true);
    });
  });
});
