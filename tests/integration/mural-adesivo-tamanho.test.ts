// MURAL em Estilo & Engenharia (Parte 2, Tarefa 12R, BANCO) — o TAMANHO do adesivo: colunas `largura`/`altura` de `mural_adesivos` + CHECK + `mural_redimensionar_adesivo`
// (migration 20261231990000_mural_adesivo_tamanho).
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); a migration entra DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i): com ou sem `MURAL_TXN=1` e com ou sem a 990000 ja na copia o
// resultado e o mesmo (`aplicaMural` pula o que ja esta vivo). Usuario COMUM (so o `admin` e tenant_admin). Erros ASCII `prefixo: detalhe`. Contagens pelos ids da cena (a copia pode ter dados reais da previa).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, um, withTx } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { MURAL_ARQ, aplicaMural, voltaMuralSePreciso, muralViva, semeiaMural, chama, erro, type CenaMural, type Res } from "./mural-helpers";
import { T, adesivo, criaAdesivo, direto, modulo, codeDe, jDe, linhas, auditoriaDe, privilegios, SIG, CORES } from "./mural-adesivos-helpers";

const RODA = hasDb && ehBancoLocal();
const M = MURAL_ARQ["990000"];
const A950 = MURAL_ARQ["950000"];

const REDIM = "public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)";
const REDIM_CORE = "public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)";
/**
 * Os textos DEPOIS da 950000 das 4 funcoes de adesivo (a 990000 NAO mexe em nenhuma; o `_down` dela volta a este estado exato).
 * A 992000 (permissao propria do Mural) troca o texto dos 2 wrappers daqui (`SIG.adesivo` e `SIG.excluir`), mas estes pinos NAO a aceitam de proposito: com a 992000 viva a ida e o `_down` da 990000
 * recusam por esse mesmo md5 (`mural_tamanho_dep`/`mural_tamanho_down`), e `cena990` desfaz a 992000 ANTES (LIFO, via `voltaMuralSePreciso`; o `_down` dela e da Tarefa 4 do plano `2026-12-23-mural-permissoes`).
 */
const MD5_950: Record<string, string> = {
  [CORES.adesivo]: "00a474c41523c52331890905486885de",
  [SIG.adesivo]: "7365d2ee522b8a2f176a0fe4f912f7e9",
  [CORES.excluir]: "f5127e62488ffd21366a4fb0ce9695b7",
  [SIG.excluir]: "7ba41d4f41567e96011ebb6996d48694",
};

type Arg = number | string | null;
/** A RPC como `user`: `l` e `a` em numero (ou texto, para a fracao exata), `rev` a versao que a tela viu. */
const redim = (c: Client, user: string | null, id: string, l: Arg, a: Arg, rev: number | null, manter = true): Promise<Res> =>
  chama(c, user, `SELECT public.mural_redimensionar_adesivo($1::uuid,$2::numeric,$3::numeric,$4::integer) AS j`, [id, l, a, rev], manter);

/**
 * Cada caso: txn nova, as migrations do Mural vivas ATE a 990000 NESTA txn e a cena semeada. A 991000 (a Auditoria mostra posicao e tamanho; o texto da funcao dela CITA `mural_adesivos`), se ja esta viva
 * (na copia ou com MURAL_TXN=1), sai ANTES: o `_down_drop` da 950000 recusa com ela viva (a suite dela prova isso: mural-auditoria.test.ts) e este arquivo e a suite da 990000, nao da 991000.
 * A 992000 (so o texto dos wrappers) tambem sai ANTES, na frente da 991000 (LIFO): a ida e o `_down` da 990000 conferem o texto do wrapper de adesivo e recusam com ela viva.
 */
async function cena990(fn: (c: Client, k: CenaMural) => Promise<void>): Promise<void> {
  await withTx(async (c) => {
    await aplicaMural(c, "990000");
    await voltaMuralSePreciso(c, "991000");
    const k = await semeiaMural(c);
    await fn(c, k);
  });
}

/** O tamanho e a versao gravados de um adesivo (largura e altura em numero; NULL fica null). */
const tam = async (c: Client, id: string) => um(c, `SELECT largura::float AS largura, altura::float AS altura, rev FROM public.mural_adesivos WHERE id = $1`, [id]);

/** O estado da tabela de adesivos e de TODAS as funcoes `mural` de public: colunas, restricoes, indices, gatilhos, policies, ACL, comentarios e o md5 de cada funcao. */
async function estado(c: Client) {
  return {
    colunas: await linhas(c, `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_adesivos' ORDER BY ordinal_position`),
    restricoes: await linhas(c, `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.mural_adesivos'::regclass ORDER BY conname`),
    indices: await linhas(c, `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'mural_adesivos' ORDER BY indexname`),
    gatilhos: await linhas(c, `SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = 'public.mural_adesivos'::regclass AND NOT tgisinternal ORDER BY tgname`),
    policies: await linhas(c, `SELECT policyname, cmd, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_adesivos' ORDER BY policyname`),
    tabela: await um(c, `SELECT c.relacl::text AS acl, c.relrowsecurity, c.relreplident FROM pg_class c WHERE c.oid = 'public.mural_adesivos'::regclass`),
    comentarios: await linhas(c, `SELECT a.attname, col_description(a.attrelid, a.attnum) AS d FROM pg_attribute a WHERE a.attrelid = 'public.mural_adesivos'::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`),
    funcoes: await linhas(c, `SELECT p.oid::regprocedure::text AS sig, md5(pg_get_functiondef(p.oid)) AS m, p.proacl::text AS acl FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ 'mural' ORDER BY 1`),
  };
}

describe.skipIf(!RODA)("Mural (banco): tamanho do adesivo - quem pode redimensionar", () => {
  it("o autor redimensiona: grava o valor, sobe rev e atualizado_em, e mexe so nas duas colunas", async () => {
    await cena990(async (c, k) => {
      const { id, rev } = await criaAdesivo(c, k.editor, k, { texto: "  Botao da gola  ", cor: "azul", x: 12.5, y: -3 });
      expect(rev).toBe(1);
      // o adesivo nasce no tamanho padrao (as duas colunas nulas)
      expect(await tam(c, id)).toEqual({ largura: null, altura: null, rev: 1 });
      const antes = await um(c, `SELECT subcolecao_id, x::float AS x, y::float AS y, texto, cor, autor_id, autor_nome, criado_em FROM public.mural_adesivos WHERE id = $1`, [id]);
      // um atualizado_em bem velho (escrita direta de teste) para provar que a RPC o renova
      expect((await direto(c, k.admin, `UPDATE public.mural_adesivos SET atualizado_em = now() - interval '1 day' WHERE id = $1`, [id])).ok).toBe(true);
      const r = await redim(c, k.editor, id, 200, 120, 1);
      expect(jDe<any>(r)).toEqual({ id, rev: 2 });
      expect(await tam(c, id)).toEqual({ largura: 200, altura: 120, rev: 2 });
      expect(await um(c, `SELECT atualizado_em = now() AS renovado FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual({ renovado: true });
      // o resto do adesivo ficou como estava
      expect(await um(c, `SELECT subcolecao_id, x::float AS x, y::float AS y, texto, cor, autor_id, autor_nome, criado_em FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual(antes);
      // outra pessoa da loja ve o MESMO tamanho (le pela RLS) e o campo vem como numero
      const viu = await chama(c, k.editor2, `SELECT largura::float AS largura, altura::float AS altura, rev FROM public.mural_adesivos WHERE id = $1`, [id]);
      expect(viu.ok && viu.rows[0]).toEqual({ largura: 200, altura: 120, rev: 2 });
    });
  });

  it("o admin da loja redimensiona o adesivo de outra pessoa e o autor continua sendo o autor", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      expect(jDe<any>(await redim(c, k.admin, id, 300, 200, 1))).toEqual({ id, rev: 2 });
      expect(await um(c, `SELECT largura::float AS largura, altura::float AS altura, autor_id, autor_nome, rev FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual({ largura: 300, altura: 200, autor_id: k.editor, autor_nome: "Mural editor", rev: 2 });
      // o autor redimensiona de novo o proprio (rev 3)
      expect(jDe<any>(await redim(c, k.editor, id, 150, 100, 2)).rev).toBe(3);
      expect(await tam(c, id)).toEqual({ largura: 150, altura: 100, rev: 3 });
    });
  });

  it("outro editor comum recusa (42501 mural_sem_permissao_autor, ANTES de olhar a versao e o tamanho) e nada muda", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      await redim(c, k.editor, id, 200, 120, 1);
      for (const r of [await redim(c, k.editor2, id, 250, 150, 2), await redim(c, k.editor2, id, 250, 150, 99), await redim(c, k.editor2, id, 1, 1, null), await redim(c, k.editor2, id, null, null, 2)]) {
        expect(erro(r)).toMatchObject({ code: "42501", msg: "mural_sem_permissao_autor" });
      }
      expect(await tam(c, id)).toEqual({ largura: 200, altura: 120, rev: 2 });
    });
  });

  it("o leitor (so VER o Planejamento) recusa; sem login e modulo Criacao desligado tambem", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      const e = erro(await redim(c, k.leitor, id, 200, 120, 1));
      expect(e.code).toBe("42501");
      expect(e.msg).toContain("sem_permissao_pagina");
      expect(erro(await redim(c, null, id, 200, 120, 1))).toMatchObject({ code: "42501", msg: "Nao autenticado" });
      await modulo(c, "criacao", false);
      for (const user of [k.editor, k.leitor]) {
        const m = erro(await redim(c, user, id, 200, 120, 1));
        expect(m.code).toBe("42501");
        expect(m.msg).toContain("modulo_desligado: criacao");
      }
      expect(await tam(c, id)).toEqual({ largura: null, altura: null, rev: 1 });
    });
  });

  it("outra loja e id inexistente dao o MESMO P0002 (sem oraculo) e nada muda", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      expect(erro(await redim(c, k.outraLoja, id, 200, 120, 1))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_adesivo" });
      expect(erro(await redim(c, k.outraLoja, id, 1, 1, 99))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_adesivo" }); // nem a versao nem o tamanho vazam
      expect(erro(await redim(c, k.editor, "00000000-0000-4000-8000-0000000000aa", 200, 120, 1))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_adesivo" });
      expect(erro(await redim(c, k.admin, "00000000-0000-4000-8000-0000000000aa", 1, 1, 1))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_adesivo" });
      expect(await tam(c, id)).toEqual({ largura: null, altura: null, rev: 1 });
    });
  });

  it("apagar a colecao leva o adesivo: redimensionar depois e P0002", async () => {
    await cena990(async (c, k) => {
      const nova = (await um(c, `INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, 'MURAL tamanho cascata', 'poder_venda') RETURNING id`, [T])).id as string;
      const { id } = await criaAdesivo(c, k.editor, k, { colecao: nova, sub: null });
      expect((await direto(c, k.admin, `DELETE FROM public.colecoes WHERE id = $1`, [nova])).ok).toBe(true);
      expect(erro(await redim(c, k.editor, id, 200, 120, 1))).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_adesivo" });
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): tamanho do adesivo - versao e ordem das recusas", () => {
  it("rev velho (ou nulo) = P0409 conflito_versao: mural_adesivo; certo soma 1", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      expect(jDe<any>(await redim(c, k.editor, id, 200, 120, 1)).rev).toBe(2);
      expect(jDe<any>(await redim(c, k.editor, id, 210, 130, 2)).rev).toBe(3);
      for (const velho of [1, 2, 99, null]) {
        expect(erro(await redim(c, k.editor, id, 300, 300, velho)), String(velho)).toMatchObject({ code: "P0409", msg: "conflito_versao: mural_adesivo" });
      }
      expect(await tam(c, id)).toEqual({ largura: 210, altura: 130, rev: 3 });
      // salvar o texto tambem sobe a versao: quem redimensionou com a versao antiga da P0409 (a mesma regra do salvar)
      await adesivo(c, k.editor, k, { id, rev: 3, texto: "novo texto" });
      expect(erro(await redim(c, k.editor, id, 220, 140, 3))).toMatchObject({ code: "P0409", msg: "conflito_versao: mural_adesivo" });
      expect(jDe<any>(await redim(c, k.editor, id, 220, 140, 4)).rev).toBe(5);
    });
  });

  it("a ordem: adesivo da loja (P0002) -> autor ou admin (42501) -> versao (P0409) -> tamanho (P0001)", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      // outro editor com versao velha E tamanho invalido: 42501 (a permissao vem antes)
      expect(erro(await redim(c, k.editor2, id, 1, 1, 99))).toMatchObject({ code: "42501", msg: "mural_sem_permissao_autor" });
      // o autor com versao velha E tamanho invalido: P0409 (a versao vem antes do tamanho)
      expect(erro(await redim(c, k.editor, id, 1, 1, 99))).toMatchObject({ code: "P0409", msg: "conflito_versao: mural_adesivo" });
      expect(erro(await redim(c, k.editor, id, 200, null, 99))).toMatchObject({ code: "P0409", msg: "conflito_versao: mural_adesivo" });
      // versao certa e tamanho invalido: P0001
      expect(erro(await redim(c, k.editor, id, 1, 1, 1))).toMatchObject({ code: "P0001", msg: "mural_adesivo_invalido: tamanho" });
      // id inexistente com tamanho invalido: P0002 (a posse vem antes de tudo)
      expect(erro(await redim(c, k.editor, "00000000-0000-4000-8000-0000000000aa", 1, 1, 1))).toMatchObject({ code: "P0002" });
      expect(await tam(c, id)).toEqual({ largura: null, altura: null, rev: 1 });
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): tamanho do adesivo - os limites e o arredondamento", () => {
  it("largura 128..480 e altura 96..480: os de dentro passam (inclusive os extremos), os de fora sao recusados e nada e gravado", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      let rev = 1;
      // fora: largura 127 e 481, altura 95 e 481 (o outro lado valido)
      for (const [l, a] of [[127, 200], [481, 200], [200, 95], [200, 481]] as const) {
        expect(erro(await redim(c, k.editor, id, l, a, rev)), `${l}x${a}`).toMatchObject({ code: "P0001", msg: "mural_adesivo_invalido: tamanho" });
      }
      expect(await tam(c, id)).toEqual({ largura: null, altura: null, rev: 1 });
      // dentro: os 4 extremos (128, 480, 96, 480) e um do meio
      for (const [l, a] of [[128, 96], [480, 480], [128, 480], [480, 96], [200, 120]] as const) {
        const r = jDe<any>(await redim(c, k.editor, id, l, a, rev));
        rev = r.rev;
        expect(await tam(c, id), `${l}x${a}`).toEqual({ largura: l, altura: a, rev });
      }
      // lixo: zero, negativo, NaN e infinito tambem sao recusados (e a ultima gravacao boa fica)
      for (const [l, a] of [[0, 0], [-200, 120], [200, -120], ["NaN", 120], [200, "NaN"], ["Infinity", 120], [200, "Infinity"], [100000, 100000]] as const) {
        expect(erro(await redim(c, k.editor, id, l, a, rev)), `${l}x${a}`).toMatchObject({ code: "P0001", msg: "mural_adesivo_invalido: tamanho" });
      }
      expect(await tam(c, id)).toEqual({ largura: 200, altura: 120, rev });
    });
  });

  it("fracao: arredonda para inteiro ANTES de conferir os limites e grava o inteiro", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      let rev = 1;
      // 127.4 -> 127 (fora); 127.5 -> 128 (dentro); 480.4 -> 480 (dentro); 480.5 -> 481 (fora); idem para a altura (95.4 fora, 95.5 -> 96 dentro, 480.4 dentro, 480.5 fora)
      for (const [l, a] of [["127.4", "200"], ["200", "95.4"], ["480.5", "200"], ["200", "480.5"]] as const) {
        expect(erro(await redim(c, k.editor, id, l, a, rev)), `${l}x${a}`).toMatchObject({ code: "P0001", msg: "mural_adesivo_invalido: tamanho" });
      }
      const casos: Array<[string, string, number, number]> = [
        ["127.5", "95.5", 128, 96],
        ["480.4", "480.4", 480, 480],
        ["200.6", "150.2", 201, 150],
        ["333.5", "222.49", 334, 222],
        ["128.0", "96.0", 128, 96],
      ];
      for (const [l, a, el, ea] of casos) {
        const r = jDe<any>(await redim(c, k.editor, id, l, a, rev));
        rev = r.rev;
        expect(await tam(c, id), `${l}x${a}`).toEqual({ largura: el, altura: ea, rev });
      }
      // o gravado e inteiro de verdade (numeric sem casas)
      expect(await um(c, `SELECT (largura = trunc(largura) AND altura = trunc(altura)) AS inteiro FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual({ inteiro: true });
    });
  });

  it("so um dos dois nulo = recusa (mesmo com o outro valido); os dois nulos = volta ao tamanho padrao", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      expect(jDe<any>(await redim(c, k.editor, id, 250, 150, 1)).rev).toBe(2);
      expect(erro(await redim(c, k.editor, id, 250, null, 2))).toMatchObject({ code: "P0001", msg: "mural_adesivo_invalido: tamanho" });
      expect(erro(await redim(c, k.editor, id, null, 150, 2))).toMatchObject({ code: "P0001", msg: "mural_adesivo_invalido: tamanho" });
      expect(await tam(c, id)).toEqual({ largura: 250, altura: 150, rev: 2 });
      // os dois nulos: volta ao padrao, sobe a versao e o autor/texto/posicao nao mudam
      expect(jDe<any>(await redim(c, k.editor, id, null, null, 2))).toEqual({ id, rev: 3 });
      expect(await tam(c, id)).toEqual({ largura: null, altura: null, rev: 3 });
      expect((await um(c, `SELECT texto, cor, autor_id FROM public.mural_adesivos WHERE id = $1`, [id]))).toEqual({ texto: "Lembrar do botao", cor: "amarelo", autor_id: k.editor });
      // o admin tambem volta ao padrao o de outra pessoa; voltar ao padrao de quem ja esta no padrao tambem passa (so sobe a versao)
      await redim(c, k.editor, id, 300, 200, 3);
      expect(jDe<any>(await redim(c, k.admin, id, null, null, 4)).rev).toBe(5);
      expect(jDe<any>(await redim(c, k.admin, id, null, null, 5)).rev).toBe(6);
      expect(await tam(c, id)).toEqual({ largura: null, altura: null, rev: 6 });
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): tamanho do adesivo - o salvar preserva e a Auditoria registra", () => {
  it("editar texto, cor, posicao e subcolecao (mural_salvar_adesivo) PRESERVA o tamanho; redimensionar preserva o resto", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k, { sub: k.subA });
      expect(jDe<any>(await redim(c, k.editor, id, 260, 140, 1)).rev).toBe(2);
      // o admin edita o texto e a cor; o autor arrasta para outra subcolecao e para a faixa
      expect(jDe<any>(await adesivo(c, k.admin, k, { id, rev: 2, texto: "do admin", cor: "verde", sub: k.subA })).rev).toBe(3);
      expect(await tam(c, id)).toEqual({ largura: 260, altura: 140, rev: 3 });
      expect(jDe<any>(await adesivo(c, k.editor, k, { id, rev: 3, x: 7, y: 9, sub: k.subB })).rev).toBe(4);
      expect(jDe<any>(await adesivo(c, k.editor, k, { id, rev: 4, x: 8, y: 10, sub: null })).rev).toBe(5);
      expect(await um(c, `SELECT largura::float AS largura, altura::float AS altura, texto, cor, subcolecao_id, x::float AS x, y::float AS y FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual({
        largura: 260, altura: 140, texto: "Lembrar do botao", cor: "amarelo", subcolecao_id: null, x: 8, y: 10,
      });
      // e redimensionar nao mexe no resto
      expect(jDe<any>(await redim(c, k.editor, id, 300, 180, 5)).rev).toBe(6);
      expect(await um(c, `SELECT texto, cor, subcolecao_id, x::float AS x, y::float AS y FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual({ texto: "Lembrar do botao", cor: "amarelo", subcolecao_id: null, x: 8, y: 10 });
    });
  });

  it("a Auditoria registra o redimensionar com o AUTOR (de -> para de largura e altura), 1 registro por escrita", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      await redim(c, k.editor, id, 200, 120, 1);
      await redim(c, k.admin, id, 300, 220, 2);
      await redim(c, k.admin, id, null, null, 3);
      const rows = await auditoriaDe(c, "mural_adesivos", [id]);
      const edits = rows.filter((r) => r.acao === "editar");
      expect(rows.filter((r) => r.acao === "criar")).toHaveLength(1);
      expect(edits).toHaveLength(3); // nada em dobro: 1 registro por escrita
      expect(edits.every((r) => r.registro_id === id && r.tabela === "mural_adesivos")).toBe(true);
      // `created_at` e o now() da txn (igual nas 3): acha cada registro pelo `para` da largura e confere o autor de cada um
      const por = (para: number | null) => edits.find((r) => r.dados.largura.para === para);
      expect([por(200), por(300), por(null)].every(Boolean)).toBe(true);
      expect(por(200)).toMatchObject({ user_id: k.editor, dados: { largura: { de: null, para: 200 }, altura: { de: null, para: 120 } } });
      expect(por(300)).toMatchObject({ user_id: k.admin, dados: { largura: { de: 200, para: 300 }, altura: { de: 120, para: 220 } } });
      expect(por(null)).toMatchObject({ user_id: k.admin, dados: { largura: { de: 300, para: null }, altura: { de: 220, para: null } } });
      // o contador de versao e o resto do adesivo nao entram no de->para (so o que mudou de verdade; `atualizado_em` so aparece quando o relogio andou: dentro da txn do teste o now() e o mesmo)
      for (const r of edits) {
        const chaves = Object.keys(r.dados).sort();
        expect(chaves).toEqual(expect.arrayContaining(["altura", "largura"]));
        expect(chaves.filter((k2) => !["altura", "largura", "atualizado_em"].includes(k2))).toEqual([]);
      }
      expect(await linhas(c, `SELECT 1 FROM public.audit_log WHERE registro_id = $1`, [id])).toHaveLength(4);
    });
  });

  it("a recusa nao grava nada na Auditoria", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      await redim(c, k.editor2, id, 200, 120, 1); // 42501
      await redim(c, k.editor, id, 1, 1, 1); // P0001
      await redim(c, k.editor, id, 200, 120, 9); // P0409
      expect(await linhas(c, `SELECT 1 FROM public.audit_log WHERE registro_id = $1`, [id])).toHaveLength(1); // so o "criar"
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): tamanho do adesivo - privilegios, tabela e CHECK", () => {
  it("o _core nao tem EXECUTE para PUBLIC, anon, authenticated; o wrapper e DEFINER, sem anon, com authenticated e service_role; texto so ASCII", async () => {
    await cena990(async (c, k) => {
      expect(await privilegios(c, REDIM_CORE)).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: false, pub: false });
      expect(await privilegios(c, REDIM)).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: true, srv: true, pub: false });
      // o _core chamado direto como authenticated: sem permissao (nao chega nem a abrir a linha)
      const { id } = await criaAdesivo(c, k.editor, k);
      expect(codeDe(await chama(c, k.editor, `SELECT public._mural_redimensionar_adesivo_core($1::uuid,$2::uuid,200,120,1)`, [T, id]))).toBe("42501");
      // RAISE de erro 5xx e SO ASCII (a tela traduz): o texto inteiro das 2 funcoes nao tem caractere fora de ASCII
      for (const sig of [REDIM, REDIM_CORE]) {
        expect((await um(c, `SELECT pg_get_functiondef(to_regprocedure($1)) ~ '[^\\x01-\\x7f]' AS nao_ascii`, [sig])).nao_ascii, sig).toBe(false);
      }
    });
  });

  it("as colunas: numeric, anulaveis, sem default; authenticated le e NAO escreve; anon nada; o gatilho, a RLS, o Realtime e o indice seguem", async () => {
    await cena990(async (c, k) => {
      const cols = await linhas(c, `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_adesivos' AND column_name IN ('largura', 'altura') ORDER BY 1`);
      expect(cols).toEqual([
        { column_name: "altura", data_type: "numeric", is_nullable: "YES", column_default: null },
        { column_name: "largura", data_type: "numeric", is_nullable: "YES", column_default: null },
      ]);
      const { id } = await criaAdesivo(c, k.editor, k);
      await redim(c, k.editor, id, 200, 120, 1);
      // authenticated escrevendo as colunas direto: recusado (so SELECT); anon nem le
      for (const sql of [`UPDATE public.mural_adesivos SET largura = 300, altura = 200 WHERE id = $1`, `UPDATE public.mural_adesivos SET largura = NULL, altura = NULL WHERE id = $1`]) {
        expect(erro(await chama(c, k.admin, sql, [id])).code, sql).toBe("42501");
      }
      expect(await tam(c, id)).toEqual({ largura: 200, altura: 120, rev: 2 });
      await c.query("SAVEPOINT anon");
      await c.query("SET LOCAL ROLE anon");
      const anon = await c.query(`SELECT largura FROM public.mural_adesivos`).then(() => "leu", (e: { code: string }) => e.code);
      await c.query("ROLLBACK TO SAVEPOINT anon");
      expect(anon).toBe("42501");
      // o resto da tabela nao mudou
      expect(await um(c, `SELECT c.relrowsecurity, c.relreplident FROM pg_class c WHERE c.oid = 'public.mural_adesivos'::regclass`)).toEqual({ relrowsecurity: true, relreplident: "f" });
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_trigger g WHERE g.tgrelid = 'public.mural_adesivos'::regclass AND g.tgname = 'audit_mural_adesivos' AND NOT g.tgisinternal`)).toEqual({ n: 1 });
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_adesivos'`)).toEqual({ n: 1 });
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_adesivos'`)).toEqual({ n: 1 });
      // e a linha inteira (com as colunas novas) segue no Realtime (REPLICA IDENTITY FULL)
      expect((await um(c, `SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'public.mural_adesivos'::regclass AND contype = 'u'`)).n).toBe(0); // sem UNIQUE (regra do embed)
    });
  });

  it("o CHECK vale mesmo para quem escreve por fora da RPC: so as duas nulas ou as duas dentro dos limites", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'public.mural_adesivos'::regclass AND conname = 'mural_adesivos_tamanho_valido' AND contype = 'c'`)).toEqual({ n: 1 });
      const grava = (l: string, a: string) => direto(c, k.admin, `UPDATE public.mural_adesivos SET largura = ${l}, altura = ${a} WHERE id = $1`, [id]);
      // so um dos dois, fora dos limites e NaN: recusa 23514 (a linha fica como estava)
      for (const [l, a] of [["200", "NULL"], ["NULL", "120"], ["127", "120"], ["481", "120"], ["200", "95"], ["200", "481"], ["'NaN'", "120"], ["200", "'NaN'"], ["0", "0"], ["-200", "120"]]) {
        const r = await grava(l, a);
        expect(r.ok ? "passou" : r.code, `${l}x${a}`).toBe("23514");
      }
      expect(await tam(c, id)).toEqual({ largura: null, altura: null, rev: 1 });
      // dentro dos limites e as duas nulas passam
      for (const [l, a] of [["128", "96"], ["480", "480"], ["200.5", "120.5"], ["NULL", "NULL"]]) expect((await grava(l, a)).ok, `${l}x${a}`).toBe(true);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): tamanho do adesivo - a migration, o _down e o _down_drop", () => {
  it("a ida sobre uma tabela que JA tem adesivos deixa todos no tamanho padrao e nao mexe em nada do adesivo", async () => {
    await withTx(async (c) => {
      await aplicaMural(c, "980000");
      await voltaMuralSePreciso(c, "990000"); // a 990000 viva na copia (ou no MURAL_TXN=1) sai nesta txn: o estado e o da 950000
      expect(await muralViva(c, "990000")).toBe(false);
      expect((await um(c, `SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_adesivos' AND column_name IN ('largura', 'altura')`)).n).toBe(0);
      const k = await semeiaMural(c);
      const a = await criaAdesivo(c, k.editor, k, { texto: "de antes" });
      const b = await criaAdesivo(c, k.editor2, k, { texto: "de antes 2", cor: "rosa" });
      const antes = await linhas(c, `SELECT id, texto, cor, x::float AS x, y::float AS y, autor_id, rev FROM public.mural_adesivos WHERE id = ANY($1::uuid[]) ORDER BY id`, [[a.id, b.id]]);
      await aplicarArquivo(c, M.mig);
      expect(await muralViva(c, "990000")).toBe(true);
      expect(await linhas(c, `SELECT id, texto, cor, x::float AS x, y::float AS y, autor_id, rev FROM public.mural_adesivos WHERE id = ANY($1::uuid[]) ORDER BY id`, [[a.id, b.id]])).toEqual(antes);
      expect(await tam(c, a.id)).toEqual({ largura: null, altura: null, rev: 1 });
      expect(await tam(c, b.id)).toEqual({ largura: null, altura: null, rev: 1 });
      expect(jDe<any>(await redim(c, k.editor, a.id, 200, 120, 1)).rev).toBe(2);
    });
  });

  it("a migration e idempotente: aplicar de novo mantem o texto das funcoes, os tamanhos gravados e 1 so CHECK", async () => {
    await cena990(async (c, k) => {
      const { id } = await criaAdesivo(c, k.editor, k);
      await redim(c, k.editor, id, 222, 111, 1);
      const antes = await estado(c);
      await aplicarArquivo(c, M.mig);
      expect(await estado(c)).toEqual(antes);
      expect(await tam(c, id)).toEqual({ largura: 222, altura: 111, rev: 2 });
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'public.mural_adesivos'::regclass AND conname = 'mural_adesivos_tamanho_valido'`)).toEqual({ n: 1 });
      // as 4 funcoes de adesivo da 950000 seguem no texto dela (a 990000 nao mexe em nenhuma)
      for (const [sig, md] of Object.entries(MD5_950)) expect((await um(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m`, [sig])).m, sig).toBe(md);
    });
  });

  it("_down: apaga a RPC, o CHECK e as 2 colunas e devolve a tabela e as funcoes ao estado EXATO da 950000; o salvar segue funcionando; e idempotente", async () => {
    await withTx(async (c) => {
      await aplicaMural(c, "980000");
      await voltaMuralSePreciso(c, "990000");
      const estado950 = await estado(c); // o estado "antes": a cadeia ate a 980000, sem a 990000
      await aplicarArquivo(c, M.mig);
      expect(await estado(c)).not.toEqual(estado950);
      const k = await semeiaMural(c);
      const { id } = await criaAdesivo(c, k.editor, k, { texto: "fica" });
      await redim(c, k.editor, id, 200, 120, 1);
      await aplicarArquivo(c, M.down);
      expect(await muralViva(c, "990000")).toBe(false);
      for (const sig of [REDIM, REDIM_CORE]) expect((await um(c, `SELECT to_regprocedure($1) IS NULL AS ausente`, [sig])).ausente, sig).toBe(true);
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_constraint WHERE conname = 'mural_adesivos_tamanho_valido'`)).toEqual({ n: 0 });
      expect(await estado(c)).toEqual(estado950);
      for (const [sig, md] of Object.entries(MD5_950)) expect((await um(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m`, [sig])).m, sig).toBe(md);
      // a RPC sumiu (como se nunca tivesse existido) e o resto do adesivo ficou; o salvar edita e cria normalmente
      expect(codeDe(await chama(c, k.editor, `SELECT public.mural_redimensionar_adesivo($1::uuid,200,120,2)`, [id]))).toBe("42883");
      expect(await um(c, `SELECT texto, cor, autor_id, rev FROM public.mural_adesivos WHERE id = $1`, [id])).toEqual({ texto: "fica", cor: "amarelo", autor_id: k.editor, rev: 2 });
      expect(jDe<any>(await adesivo(c, k.editor, k, { id, rev: 2, texto: "editado depois do _down" })).rev).toBe(3);
      expect((await criaAdesivo(c, k.editor2, k)).rev).toBe(1);
      // idempotente (tudo ja desfeito) e a ida volta a funcionar, com os adesivos no padrao (o tamanho antigo se perdeu)
      await aplicarArquivo(c, M.down);
      expect(await estado(c)).toEqual(estado950);
      await aplicarArquivo(c, M.mig);
      expect(await muralViva(c, "990000")).toBe(true);
      expect(await tam(c, id)).toEqual({ largura: null, altura: null, rev: 3 });
      expect(jDe<any>(await redim(c, k.editor, id, 210, 130, 3)).rev).toBe(4);
    });
  });

  it("_down_drop so confere: recusa enquanto a ida esta viva e passa depois do _down", async () => {
    await cena990(async (c) => {
      await expect(aplicarArquivo(c, M.downDrop)).rejects.toThrow(/mural_tamanho_down_drop/);
      expect(await muralViva(c, "990000")).toBe(true);
      await aplicarArquivo(c, M.down);
      await aplicarArquivo(c, M.downDrop);
      await aplicarArquivo(c, M.downDrop); // idempotente
      expect(await muralViva(c, "990000")).toBe(false);
    });
  });

  it("guardas: a ida recusa com a 950000 neutra (mural_tamanho_dep); o _down recusa funcao com texto de outra frente (mural_tamanho_down); nada muda", async () => {
    // 950000 neutralizada (o _down dela) com a 990000 ainda de fora: a ida recusa
    await withTx(async (c) => {
      await aplicaMural(c, "980000");
      await voltaMuralSePreciso(c, "990000");
      await aplicarArquivo(c, A950.down);
      await expect(aplicarArquivo(c, M.mig)).rejects.toThrow(/mural_tamanho_dep/);
      expect(await muralViva(c, "990000")).toBe(false);
      expect((await um(c, `SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_adesivos' AND column_name IN ('largura', 'altura')`)).n).toBe(0);
    });
    // funcao da ida com texto estranho: o _down recusa e a ida tambem
    await cena990(async (c) => {
      await c.query(`CREATE OR REPLACE FUNCTION public.mural_redimensionar_adesivo(_id uuid, _largura numeric, _altura numeric, _rev_base integer) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT '{}'::jsonb $f$`);
      await expect(aplicarArquivo(c, M.down)).rejects.toThrow(/mural_tamanho_down: .* com texto inesperado/);
      await expect(aplicarArquivo(c, M.mig)).rejects.toThrow(/mural_tamanho_dep: .* ja existe com texto inesperado/);
      expect(await um(c, `SELECT to_regprocedure($1) IS NOT NULL AS existe`, [REDIM_CORE])).toEqual({ existe: true });
    });
  });

  it("LIFO com a 950000: com a ida viva o _down_drop da 950000 RECUSA (o _core cita mural_adesivos); depois do _down daqui ele passa", async () => {
    await cena990(async (c) => {
      await aplicarArquivo(c, A950.down); // a 950000 neutra (o _down dela nao olha esta migration)
      await expect(aplicarArquivo(c, A950.downDrop)).rejects.toThrow(/mural_down_drop: outras funcoes citam as tabelas do Mural/);
      await aplicarArquivo(c, M.down);
      await aplicarArquivo(c, A950.downDrop); // sem a ida, as funcoes da 950000 caem (as tabelas ficam: sem a confirmacao)
      expect(await um(c, `SELECT to_regprocedure($1) IS NULL AS ausente`, [SIG.adesivo])).toEqual({ ausente: true });
      expect(await um(c, `SELECT to_regclass('public.mural_adesivos') IS NOT NULL AS ok`)).toEqual({ ok: true });
      // refazer a cadeia: a 950000 volta, depois a 990000
      await aplicaMural(c, "990000");
      expect(await muralViva(c, "950000")).toBe(true);
      expect(await muralViva(c, "990000")).toBe(true);
    });
  });
});
