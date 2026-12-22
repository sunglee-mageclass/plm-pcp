// MURAL em Estilo & Engenharia (Parte 2, Tarefa 11, BANCO) — os ADESIVOS: tabela `mural_adesivos` + `mural_salvar_adesivo` / `mural_excluir_adesivo` (migration 20261231950000_mural_adesivos_referencias).
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); a migration entra DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i): a copia NAO a recebe de forma permanente.
// Usuario COMUM (so o `admin` e tenant_admin). Erros ASCII `prefixo: detalhe`. Contagens pelos ids da cena (a copia pode ter dados reais da previa).
import { describe, it, expect } from "vitest";
import { hasDb, ehBancoLocal, um, withTx } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { MURAL_ARQ, MARCA_NEUTRO, aplicaMural, voltaMuralSePreciso, muralViva, semeiaMural, chama, erro } from "./mural-helpers";
import { T, cena950, adesivo, criaAdesivo, excluiAdesivo, direto, modulo, codeDe, jDe, linhas, nDe, auditoriaDe, privilegios, SIG, CORES } from "./mural-adesivos-helpers";

const RODA = hasDb && ehBancoLocal();
const A = MURAL_ARQ["950000"];

describe.skipIf(!RODA)("Mural (banco): adesivos - quem cria", () => {
  it("adesivo: editor cria; leitor 42501; outra loja nao le", async () => {
    await cena950(async (c, k) => {
      const r = await adesivo(c, k.editor, k, { texto: "  Lembrar do botao  ", cor: "rosa", x: 12.25, y: -3 });
      const { id, rev } = jDe<{ id: string; rev: number }>(r);
      expect(rev).toBe(1);
      const row = await um(c, `SELECT * FROM public.mural_adesivos WHERE id = $1`, [id]);
      expect(row).toMatchObject({ tenant_id: T, colecao_id: k.colecao, subcolecao_id: k.subA, texto: "Lembrar do botao", cor: "rosa", autor_id: k.editor, autor_nome: "Mural editor", rev: 1 });
      expect(Number(row.x)).toBe(12.25);
      expect(Number(row.y)).toBe(-3);
      expect(row.criado_em).toBeTruthy();
      // o leitor (so VER o Planejamento) recebe 42501 sem_permissao_pagina e nada e gravado
      const antes = await nDe(c, "mural_adesivos", [k.colecao]);
      const e = erro(await adesivo(c, k.leitor, k));
      expect(e.code).toBe("42501");
      expect(e.msg).toContain("sem_permissao_pagina");
      expect(await nDe(c, "mural_adesivos", [k.colecao])).toBe(antes);
      // sem login: 42501 Nao autenticado
      expect(erro(await adesivo(c, null, k))).toMatchObject({ code: "42501", msg: "Nao autenticado" });
      // outra loja: nao le (RLS) e nao muda o adesivo desta (mesmo P0002 de id que nao existe) nem cria nesta colecao
      const leu = await chama(c, k.outraLoja, `SELECT count(*)::int AS n FROM public.mural_adesivos WHERE colecao_id = $1`, [k.colecao]);
      expect(leu.ok && leu.rows[0].n).toBe(0);
      const viu = await chama(c, k.editor2, `SELECT count(*)::int AS n FROM public.mural_adesivos WHERE colecao_id = $1`, [k.colecao]);
      expect(viu.ok && viu.rows[0].n).toBe(1);
      expect(erro(await adesivo(c, k.outraLoja, k, { id, rev: 1, texto: "invasor" }))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_adesivo" });
      expect(erro(await excluiAdesivo(c, k.outraLoja, id))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_adesivo" });
      expect(erro(await adesivo(c, k.outraLoja, k))).toMatchObject({ code: "P0001", msg: "mural_adesivo_invalido: colecao" });
      expect(await nDe(c, "mural_adesivos", [k.colecao])).toBe(antes);
      expect((await um(c, `SELECT texto, rev FROM public.mural_adesivos WHERE id = $1`, [id]))).toEqual({ texto: "Lembrar do botao", rev: 1 });
    });
  });

  it("modulo Criacao desligado = 42501 modulo_desligado: criacao (antes da checagem de pagina)", async () => {
    await cena950(async (c, k) => {
      await modulo(c, "criacao", false);
      for (const user of [k.editor, k.leitor]) {
        const e = erro(await adesivo(c, user, k));
        expect(e.code).toBe("42501");
        expect(e.msg).toContain("modulo_desligado: criacao");
      }
      expect(await nDe(c, "mural_adesivos", [k.colecao])).toBe(0);
    });
  });

  it("o leitor tambem nao exclui; adesivo sem nome de usuario cai em 'Sem nome'", async () => {
    await cena950(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      expect((erro(await excluiAdesivo(c, k.leitor, id))).msg).toContain("sem_permissao_pagina");
      expect(await nDe(c, "mural_adesivos", [k.colecao])).toBe(1);
      await c.query(`UPDATE public.users SET nome = '   ' WHERE id = $1`, [k.editor2]);
      const novo = await criaAdesivo(c, k.editor2, k);
      expect((await um(c, `SELECT autor_nome FROM public.mural_adesivos WHERE id = $1`, [novo.id])).autor_nome).toBe("Sem nome");
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): adesivos - autor, admin e conflito de versao", () => {
  it("adesivo: so o autor ou admin edita e exclui", async () => {
    await cena950(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      // outra pessoa comum (mesma permissao de pagina): 42501 mural_sem_permissao_autor, ANTES de olhar a versao
      for (const r of [await adesivo(c, k.editor2, k, { id, rev: 1, texto: "do outro" }), await adesivo(c, k.editor2, k, { id, rev: 99, texto: "do outro" })]) {
        expect(erro(r)).toMatchObject({ code: "42501", msg: "mural_sem_permissao_autor" });
      }
      expect(erro(await excluiAdesivo(c, k.editor2, id))).toMatchObject({ code: "42501", msg: "mural_sem_permissao_autor" });
      expect(await um(c, `SELECT texto, rev FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual({ texto: "Lembrar do botao", rev: 1 });
      // o autor edita (rev 2); o admin da loja edita o de outra pessoa (rev 3) e o autor continua sendo o autor
      expect(jDe<any>(await adesivo(c, k.editor, k, { id, rev: 1, texto: "do autor" }))).toEqual({ id, rev: 2 });
      expect(jDe<any>(await adesivo(c, k.admin, k, { id, rev: 2, texto: "do admin" }))).toEqual({ id, rev: 3 });
      expect(await um(c, `SELECT texto, autor_id, rev FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual({ texto: "do admin", autor_id: k.editor, rev: 3 });
      // o admin exclui o de outra pessoa; o autor exclui o proprio; excluir de novo = P0002
      expect((await excluiAdesivo(c, k.admin, id)).ok).toBe(true);
      expect(erro(await excluiAdesivo(c, k.admin, id))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_adesivo" });
      const dele = await criaAdesivo(c, k.editor2, k);
      expect((await excluiAdesivo(c, k.editor2, dele.id)).ok).toBe(true);
      expect(await nDe(c, "mural_adesivos", [k.colecao])).toBe(0);
      // id que nunca existiu: o MESMO P0002 (sem oraculo)
      expect(erro(await adesivo(c, k.editor, k, { id: "00000000-0000-4000-8000-0000000000aa", rev: 1 }))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_adesivo" });
    });
  });

  it("adesivo: rev velho = P0409 conflito_versao: mural_adesivo; salvar certo soma 1 no rev", async () => {
    await cena950(async (c, k) => {
      const { id, rev } = await criaAdesivo(c, k.editor, k);
      expect(rev).toBe(1);
      expect(jDe<any>(await adesivo(c, k.editor, k, { id, rev: 1, texto: "v2" })).rev).toBe(2);
      expect(jDe<any>(await adesivo(c, k.editor, k, { id, rev: 2, texto: "v3" })).rev).toBe(3);
      for (const velho of [1, 2, 99, null]) {
        expect(erro(await adesivo(c, k.editor, k, { id, rev: velho, texto: "perdido" })), String(velho)).toMatchObject({ code: "P0409", msg: "conflito_versao: mural_adesivo" });
      }
      expect(await um(c, `SELECT texto, rev FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual({ texto: "v3", rev: 3 });
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): adesivos - o que e recusado", () => {
  it("adesivo: texto vazio, texto com 501 caracteres e cor fora da lista sao recusados (e nada e gravado)", async () => {
    await cena950(async (c, k) => {
      for (const t of ["", "   ", "\n\t ", null]) expect(erro(await adesivo(c, k.editor, k, { texto: t })), String(t)).toMatchObject({ code: "P0001", msg: "mural_adesivo_texto_vazio" });
      expect(erro(await adesivo(c, k.editor, k, { texto: "a".repeat(501) }))).toMatchObject({ code: "P0001", msg: "mural_adesivo_texto_longo" });
      expect(erro(await adesivo(c, k.editor, k, { texto: "  " + "a".repeat(501) + "  " }))).toMatchObject({ msg: "mural_adesivo_texto_longo" });
      for (const cor of ["preto", "Amarelo", "AMARELO", "#ffff00", "", "  ", null]) expect(erro(await adesivo(c, k.editor, k, { cor })), String(cor)).toMatchObject({ code: "P0001", msg: "mural_cor_invalida" });
      expect(await nDe(c, "mural_adesivos", [k.colecao])).toBe(0);
      // o limite e 500 (aparados): passa
      const { id } = await criaAdesivo(c, k.editor, k, { texto: "  " + "a".repeat(500) + "  " });
      expect((await um(c, `SELECT char_length(texto)::int AS n FROM public.mural_adesivos WHERE id = $1`, [id])).n).toBe(500);
      // as 5 cores da lista
      for (const cor of ["amarelo", "rosa", "azul", "verde", "laranja"]) expect((await adesivo(c, k.editor, k, { cor })).ok, cor).toBe(true);
      // a mesma recusa vale ao EDITAR (e a versao nao sobe)
      expect(erro(await adesivo(c, k.editor, k, { id, rev: 1, texto: " " }))).toMatchObject({ msg: "mural_adesivo_texto_vazio" });
      expect(erro(await adesivo(c, k.editor, k, { id, rev: 1, cor: "preto" }))).toMatchObject({ msg: "mural_cor_invalida" });
      expect((await um(c, `SELECT rev FROM public.mural_adesivos WHERE id = $1`, [id])).rev).toBe(1);
    });
  });

  it("adesivo: posicao invalida, colecao e subcolecao que nao sao daqui", async () => {
    await cena950(async (c, k) => {
      for (const [x, y] of [[null, 1], [1, null], ["NaN", 1], [1, "NaN"], [100001, 0], [0, -100001]] as const) {
        expect(erro(await adesivo(c, k.editor, k, { x, y })), `${x},${y}`).toMatchObject({ code: "P0001", msg: "mural_adesivo_invalido: posicao" });
      }
      expect((await adesivo(c, k.editor, k, { x: 100000, y: -100000 })).ok).toBe(true);
      expect(erro(await adesivo(c, k.editor, k, { sub: k.subOutra }))).toMatchObject({ msg: "mural_adesivo_invalido: subcolecao" }); // subcolecao de outra colecao
      expect(erro(await adesivo(c, k.editor, k, { colecao: k.colecaoOutraLoja }))).toMatchObject({ msg: "mural_adesivo_invalido: colecao" }); // colecao de outra loja
      expect(erro(await adesivo(c, k.editor, k, { colecao: "00000000-0000-4000-8000-0000000000bb" }))).toMatchObject({ msg: "mural_adesivo_invalido: colecao" });
      expect(erro(await adesivo(c, k.editor, k, { colecao: null }))).toMatchObject({ code: "P0001" });
      // editar nao troca de colecao
      const { id } = await criaAdesivo(c, k.editor, k);
      expect(erro(await adesivo(c, k.editor, k, { id, rev: 1, colecao: k.colecaoOutra, sub: null }))).toMatchObject({ code: "P0001", msg: "mural_adesivo_invalido: colecao" });
      expect((await um(c, `SELECT colecao_id, rev FROM public.mural_adesivos WHERE id = $1`, [id]))).toEqual({ colecao_id: k.colecao, rev: 1 });
      // so a linha deste teste e as 2 validas acima existem na colecao
      expect(await nDe(c, "mural_adesivos", [k.colecao])).toBe(2);
    });
  });

  it("adesivo: o adesivo muda de painel arrastando (editar com outra subcolecao e com nenhuma)", async () => {
    await cena950(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k, { sub: k.subA });
      expect(jDe<any>(await adesivo(c, k.editor, k, { id, rev: 1, sub: k.subB, x: 5, y: 6 })).rev).toBe(2);
      expect(await um(c, `SELECT subcolecao_id, x::float AS x, y::float AS y FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual({ subcolecao_id: k.subB, x: 5, y: 6 });
      expect(jDe<any>(await adesivo(c, k.editor, k, { id, rev: 2, sub: null })).rev).toBe(3);
      expect((await um(c, `SELECT subcolecao_id FROM public.mural_adesivos WHERE id = $1`, [id])).subcolecao_id).toBeNull();
      expect(erro(await adesivo(c, k.editor, k, { id, rev: 3, sub: k.subOutra }))).toMatchObject({ msg: "mural_adesivo_invalido: subcolecao" });
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): adesivos - a subcolecao e a colecao apagadas", () => {
  it("adesivo: apagar a subcolecao deixa a linha com subcolecao NULL (vai para a faixa); apagar a colecao leva os adesivos", async () => {
    await cena950(async (c, k) => {
      const a = await criaAdesivo(c, k.editor, k, { sub: k.subA });
      const b = await criaAdesivo(c, k.editor, k, { sub: k.subB });
      const orf = await criaAdesivo(c, k.editor, k, { sub: null });
      // como o Salvar do OTB: apaga a subcolecao (nao falha)
      expect((await direto(c, k.admin, `DELETE FROM public.colecao_subcolecoes WHERE id = $1`, [k.subA])).ok).toBe(true);
      const rows = await linhas(c, `SELECT id, subcolecao_id FROM public.mural_adesivos WHERE colecao_id = $1 ORDER BY texto, id`, [k.colecao]);
      expect(Object.fromEntries(rows.map((r) => [r.id, r.subcolecao_id]))).toEqual({ [a.id]: null, [b.id]: k.subB, [orf.id]: null });
      // o adesivo que ficou sem subcolecao ainda edita (agora mora na faixa / "Sem subcolecao")
      expect(jDe<any>(await adesivo(c, k.editor, k, { id: a.id, rev: 1, sub: null, texto: "ainda aqui" })).rev).toBe(2);
      // apagar a colecao leva os adesivos (cascata): uma colecao so deste caso (a da cena tem cards)
      const nova = (await um(c, `INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, 'MURAL adesivo cascata', 'poder_venda') RETURNING id`, [T])).id as string;
      const cascata = await criaAdesivo(c, k.editor, k, { colecao: nova, sub: null });
      expect(await nDe(c, "mural_adesivos", [nova])).toBe(1);
      const del = await direto(c, k.admin, `DELETE FROM public.colecoes WHERE id = $1`, [nova]);
      expect(del.ok ? "ok" : del.msg).toBe("ok");
      expect(await nDe(c, "mural_adesivos", [nova])).toBe(0);
      expect((await linhas(c, `SELECT 1 FROM public.mural_adesivos WHERE id = $1`, [cascata.id])).length).toBe(0);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): adesivos - auditoria", () => {
  it("adesivo: auditoria gravada com autor em criar, editar e excluir", async () => {
    await cena950(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      await adesivo(c, k.admin, k, { id, rev: 1, texto: "editado pelo admin" });
      await excluiAdesivo(c, k.admin, id);
      const rows = await auditoriaDe(c, "mural_adesivos", [id]);
      // `created_at` e o now() da txn (igual nas 3): acha cada registro pela acao
      const por = (acao: string) => rows.find((r) => r.acao === acao);
      expect(rows.map((r) => r.acao).sort()).toEqual(["criar", "editar", "excluir"]);
      expect([por("criar").user_id, por("editar").user_id, por("excluir").user_id]).toEqual([k.editor, k.admin, k.admin]);
      expect(rows.every((r) => r.registro_id === id)).toBe(true);
      expect(JSON.stringify(por("editar").dados)).toContain("editado pelo admin");
      // 1 registro por escrita (nada em dobro)
      expect(await linhas(c, `SELECT 1 FROM public.audit_log WHERE registro_id = $1`, [id])).toHaveLength(3);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): adesivos - privilegios, tabela e RLS", () => {
  it("o _core nao tem EXECUTE para PUBLIC, anon, authenticated; anon nao executa os wrappers; authenticated nao escreve direto", async () => {
    await cena950(async (c, k) => {
      for (const sig of [CORES.adesivo, CORES.excluir]) expect(await privilegios(c, sig), sig).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: false, pub: false });
      for (const sig of [SIG.adesivo, SIG.excluir]) expect(await privilegios(c, sig), sig).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: true, srv: true, pub: false });
      // chamar o _core direto como authenticated: sem permissao
      const r = await chama(c, k.editor, `SELECT public._mural_salvar_adesivo_core($1::uuid,NULL,$2::uuid,NULL,1,1,'x','rosa',NULL)`, [k.outraLojaId, k.colecaoOutraLoja]);
      expect(codeDe(r)).toBe("42501");
      // escrita direta pelo authenticated: recusada (so SELECT)
      for (const sql of [
        `INSERT INTO public.mural_adesivos (tenant_id, colecao_id, x, y, texto, cor) VALUES ($1, $2, 1, 1, 'x', 'rosa')`,
        `UPDATE public.mural_adesivos SET texto = 'x'`,
        `DELETE FROM public.mural_adesivos`,
      ]) {
        const e = erro(await chama(c, k.admin, sql, sql.startsWith("INSERT") ? [k.outraLojaId, k.colecao] : []));
        expect(e.code, sql).toBe("42501");
      }
      // anon: nem le
      await c.query("SAVEPOINT anon");
      await c.query("SET LOCAL ROLE anon");
      const anon = await c.query(`SELECT count(*) FROM public.mural_adesivos`).then(() => "leu", (e: { code: string }) => e.code);
      await c.query("ROLLBACK TO SAVEPOINT anon");
      expect(anon).toBe("42501");
    });
  });

  it("a tabela: RLS ligada com 1 policy de SELECT permissiva por loja, gatilho de auditoria, REPLICA IDENTITY FULL, no Realtime, sem UNIQUE, indices planos", async () => {
    await cena950(async (c) => {
      const t = await um(c, `SELECT c.relrowsecurity, c.relreplident FROM pg_class c WHERE c.oid = 'public.mural_adesivos'::regclass`);
      expect(t).toEqual({ relrowsecurity: true, relreplident: "f" });
      const pol = await linhas(c, `SELECT policyname, cmd, permissive, roles, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_adesivos'`);
      expect(pol).toHaveLength(1);
      expect(pol[0]).toMatchObject({ policyname: "mural_adesivos_sel", cmd: "SELECT", permissive: "PERMISSIVE" });
      expect(pol[0].qual).toContain("get_user_tenant_id()");
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_trigger g WHERE g.tgrelid = 'public.mural_adesivos'::regclass AND g.tgname = 'audit_mural_adesivos' AND NOT g.tgisinternal`)).toEqual({ n: 1 });
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'public.mural_adesivos'::regclass AND contype = 'u'`)).toEqual({ n: 0 });
      const idx = (await linhas(c, `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'mural_adesivos'`)).map((r) => r.indexdef as string).join("\n");
      expect(idx).toContain("(colecao_id)");
      expect(idx).toContain("(subcolecao_id)");
      const pub = await um(c, `SELECT count(*)::int AS n FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_adesivos'`);
      expect(pub.n).toBe(1);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): adesivos - a migration, o _down e o _down_drop", () => {
  it("aplica com a 960000 ja viva e tambem sem ela", async () => {
    // com a 960000 (e a 970000) vivas: a cadeia inteira do disco
    await withTx(async (c) => {
      await aplicaMural(c);
      expect(await muralViva(c, "950000")).toBe(true);
      if (await muralViva(c, "960000")) expect(await muralViva(c, "960000")).toBe(true);
      const k = await semeiaMural(c);
      expect((await adesivo(c, k.editor, k)).ok).toBe(true);
    });
    // sem a 960000 (e sem a 970000): volta os 2 inversos NESTA txn e aplica so ate a 950000; a 950000 nao cita a 960000
    await withTx(async (c) => {
      await voltaMuralSePreciso(c, "960000");
      expect(await muralViva(c, "960000")).toBe(false);
      expect(await muralViva(c, "970000")).toBe(false);
      await aplicaMural(c, "950000");
      expect(await muralViva(c, "940000")).toBe(true);
      expect(await muralViva(c, "950000")).toBe(true);
      expect(await muralViva(c, "960000")).toBe(false);
      const k = await semeiaMural(c);
      expect((await adesivo(c, k.editor, k)).ok).toBe(true);
    });
  });

  it("a migration e idempotente: aplicar de novo sobre ela mesma nao muda nem as 5 RPCs nem os dados", async () => {
    await cena950(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      const md = async () => (await linhas(c, `SELECT p.oid::regprocedure::text AS sig, md5(pg_get_functiondef(p.oid)) AS m FROM pg_proc p WHERE p.oid = ANY($1::regprocedure[]) ORDER BY 1`, [[...Object.values(SIG), ...Object.values(CORES)]]));
      const antes = await md();
      expect(antes).toHaveLength(Object.keys(SIG).length + Object.keys(CORES).length);
      await aplicarArquivo(c, A.mig);
      expect(await md()).toEqual(antes);
      expect(await um(c, `SELECT texto FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual({ texto: "Lembrar do botao" });
      // nao dobrou gatilho nem policy
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_trigger g WHERE g.tgrelid = 'public.mural_adesivos'::regclass AND NOT g.tgisinternal`)).toEqual({ n: 1 });
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_adesivos'`)).toEqual({ n: 1 });
    });
  });

  it("_down neutraliza as RPCs de adesivo e deixa a tabela e os dados; reaplicar a ida funciona", async () => {
    await cena950(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      await aplicarArquivo(c, A.down);
      expect(await muralViva(c, "950000")).toBe(false);
      for (const sig of [SIG.adesivo, SIG.excluir, CORES.adesivo, CORES.excluir]) {
        const def = (await um(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [sig])).d as string;
        expect(def, sig).toContain(MARCA_NEUTRO);
      }
      expect(erro(await adesivo(c, k.editor, k))).toMatchObject({ code: "P0001", msg: "mural_desativado" });
      expect(erro(await excluiAdesivo(c, k.editor, id))).toMatchObject({ code: "P0001", msg: "mural_desativado" });
      expect(await um(c, `SELECT texto FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual({ texto: "Lembrar do botao" });
      // o _down e idempotente e a ida volta a funcionar (e e idempotente sobre o NEUTRO)
      await aplicarArquivo(c, A.down);
      await aplicarArquivo(c, A.mig);
      expect(await muralViva(c, "950000")).toBe(true);
      expect(jDe<any>(await adesivo(c, k.editor, k, { id, rev: 1, texto: "de volta" })).rev).toBe(2);
    });
  });

  it("_down_drop recusa sem o _down; depois dele apaga as funcoes e, so com a confirmacao, as tabelas; reaplicar a ida funciona", async () => {
    await cena950(async (c) => {
      // sem o _down antes: recusa e nada muda
      await expect(aplicarArquivo(c, A.downDrop)).rejects.toThrow(/mural_down_drop/);
      expect(await muralViva(c, "950000")).toBe(true);
      await aplicarArquivo(c, A.down);
      // sem a confirmacao: as funcoes caem e as tabelas FICAM
      await aplicarArquivo(c, A.downDrop);
      for (const sig of [...Object.values(SIG), ...Object.values(CORES)]) expect((await um(c, `SELECT to_regprocedure($1) IS NULL AS ausente`, [sig])).ausente, sig).toBe(true);
      expect(await um(c, `SELECT to_regclass('public.mural_adesivos') IS NOT NULL AS ok`)).toEqual({ ok: true });
      // reaplicar a ida sobre as tabelas sem funcoes
      await aplicarArquivo(c, A.mig);
      expect(await muralViva(c, "950000")).toBe(true);
      await aplicarArquivo(c, A.down);
      // com a confirmacao: as 4 tabelas caem
      await c.query(`SELECT set_config('app.confirmo_apagar_mural_adesivos_referencias', 'sim', true)`);
      await aplicarArquivo(c, A.downDrop);
      await c.query(`SELECT set_config('app.confirmo_apagar_mural_adesivos_referencias', '', true)`);
      for (const t of ["mural_adesivos", "mural_referencias", "mural_referencias_arranjo", "mural_aparencia"]) expect((await um(c, `SELECT to_regclass($1) IS NULL AS ausente`, ["public." + t])).ausente, t).toBe(true);
      // e a ida recria tudo do zero
      await aplicarArquivo(c, A.mig);
      const k2 = await semeiaMural(c);
      expect((await adesivo(c, k2.editor, k2)).ok).toBe(true);
    });
  });
});
