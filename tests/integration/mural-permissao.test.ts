// MURAL em Estilo & Engenharia, permissao PROPRIA (BANCO, Tarefa 2) — migration 20261231992000_mural_permissao_propria (plano docs/superpowers/plans/2026-12-23-mural-permissoes.md).
// Os 14 wrappers `mural_*` deixam de olhar a pagina do Planejamento e passam a conferir, nesta ordem: login · modulo `criacao` · VER `criacao_mural` · a chave da ACAO (EDITAR a secao) · e, nas escritas
// que mexem no conteudo do Planejamento, a BASE (editar `criacao_planejamento` OU `criacao_desenvolvimento`, numa chamada SEPARADA: duas chamadas = E, as chaves de uma chamada = OU).
// REFORCO DO DONO (23/dez): VER ou EDITAR a pagina do Mural NAO deixa pedir troca. Pedir, cancelar e confirmar o resultado exigem `criacao_mural:mover_lancamento`; aprovar exige
// `criacao_mural:aprovar_troca_lancamento`; NENHUMA das duas exige a BASE. Vagas, adesivos, fotos de referencia, aparencia e o Duplicar (concluir a vaga) exigem a chave E a BASE.
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); a migration entra DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i): a copia NAO a recebe de forma permanente.
// As pessoas sao criadas aqui (role `user`, sem papel, linhas EXATAS de `user_permissions`: o `concedeMural` so SOBE permissao e aqui precisamos de perfis com menos). Mensagens comparadas por IGUALDADE:
// `sem_permissao_pagina: criacao_mural` e prefixo de todas as outras, entao um `toContain` deixaria passar a pessoa sem o Ver.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { MURAL_ARQ, aplicaMural, muralViva, semeiaMural, chama, erro, sucesso, CHAVES_MURAL, CHAVE_APROVAR_ANTIGA, type CenaMural, type Res } from "./mural-helpers";
import { adesivo, criaAdesivo, salvaRef, salvaApar, jDe } from "./mural-adesivos-helpers";

const RODA = hasDb && ehBancoLocal();
const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;
const C = CHAVES_MURAL;
const M = MURAL_ARQ["992000"];

/** Os 14 wrappers: nome, assinatura, a chave da ACAO (a 1a conferida), se exige a BASE, e os md5 de ANTES (68o) e de DEPOIS (esta migration). */
const WRAPPERS = [
  { nome: "mural_cancelar_troca", args: "uuid", chave: C.mover, base: false, antes: "80013ed28517bd5f400d91015fb511b1", depois: "4b089f1abe281370d71924d6be4b9657" },
  { nome: "mural_confirmar_resultado_troca", args: "uuid", chave: C.mover, base: false, antes: "d76509100864bdc5fa2acc47796b16e5", depois: "2012e8c370fa877658f11f53d68cea47" },
  { nome: "mural_criar_vaga", args: "uuid,uuid,text,text,uuid,text", chave: C.vagas, base: true, antes: "bad18a32841436271b63f4ec08edf1d4", depois: "d5599311aae4edff2d619808a59db4c9" },
  { nome: "mural_decidir_troca", args: "uuid,boolean,text", chave: C.aprovar, base: false, antes: "b5e5bb4f387fd40ea547ccad030fa18e", depois: "41ea104766648d92a5058c9809d07221" },
  { nome: "mural_excluir_adesivo", args: "uuid", chave: C.adesivos, base: true, antes: "7ba41d4f41567e96011ebb6996d48694", depois: "56612b4875043b3fb27568a835e82562" },
  { nome: "mural_excluir_vaga", args: "uuid", chave: C.vagas, base: true, antes: "d97c066596cd5f6e0cc3801e98bb0e03", depois: "9c316b8bb24143f44911cb68f4b3f21d" },
  { nome: "mural_limpar_aparencia", args: "uuid,uuid,text,integer", chave: C.aparencia, base: true, antes: "716952aec4925e7b7cacc7ec1a90c6c0", depois: "33edeaf324ab125847a9fc92b4aced28" },
  { nome: "mural_pedir_troca", args: "uuid,uuid,uuid,text,text", chave: C.mover, base: false, antes: "4d95079eec4eebb31535c37ef0fb93fb", depois: "25beaf1f03675881ceff2ea64fe3eaa7" },
  { nome: "mural_redimensionar_adesivo", args: "uuid,numeric,numeric,integer", chave: C.adesivos, base: true, antes: "5c12cd699ecf4e1128d49886f6567b3c", depois: "a667f71c5f574bb04aaf464f49ac00d8" },
  { nome: "mural_salvar_adesivo", args: "uuid,uuid,uuid,numeric,numeric,text,text,integer", chave: C.adesivos, base: true, antes: "7365d2ee522b8a2f176a0fe4f912f7e9", depois: "ea9fc71b57b41f45edcb6f2b070971dd" },
  { nome: "mural_salvar_aparencia", args: "uuid,uuid,text,text,text,text,text,integer", chave: C.aparencia, base: true, antes: "0527a7e8a6c31bec0df4c6dfa8949ef0", depois: "2b5bbc7644b16ffaaad679424ea5869f" },
  { nome: "mural_salvar_referencias", args: "uuid,uuid,text[],text[],text[],uuid[],integer", chave: C.referencias, base: true, antes: "8171228415bbb5e37783651e21679a65", depois: "6db64b5072c7714cb13deb7944713cc1" },
  { nome: "mural_vaga_concluir", args: "uuid,uuid", chave: C.pagina, base: true, antes: "525186a0f5e02a0ab814be86f1e34102", depois: "f74174a53aea9ed04616069b766c8079" },
  { nome: "mural_vaga_virar_card", args: "uuid,uuid", chave: C.vagas, base: true, antes: "fba6f3deefe5c7809183b31cb13acb49", depois: "ae98ee11bb4779783a30b4bbed9406e1" },
] as const;
type Nome = (typeof WRAPPERS)[number]["nome"];
const NOMES: readonly Nome[] = WRAPPERS.map((w) => w.nome);
const sig = (w: { nome: string; args: string }) => `public.${w.nome}(${w.args})`;
/** `mural_vagas_plano` NAO muda (leitura do Plan. Tecido; o portao dela fica no `_core`). */
const MD5_VAGAS_PLANO = "a4d0f6175038f8cd0f4b64d03c23be3e";
/** Os 15 `_core`: nenhum EXECUTE para PUBLIC, anon nem authenticated (antes e depois). */
const CORES = [
  "_mural_cancelar_troca_core(uuid)", "_mural_confirmar_resultado_troca_core(uuid)", "_mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)", "_mural_decidir_troca_core(uuid,boolean,text)",
  "_mural_excluir_adesivo_core(uuid,uuid)", "_mural_excluir_vaga_core(uuid)", "_mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)", "_mural_pedir_troca_core(uuid,uuid,uuid,text,text)",
  "_mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)", "_mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)",
  "_mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)", "_mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)",
  "_mural_vaga_concluir_core(uuid,uuid)", "_mural_vaga_virar_card_core(uuid,uuid)", "_mural_vagas_plano_core(uuid,uuid)",
].map((s) => `public.${s}`);

const BASE_MSG = "sem_permissao_pagina: criacao_planejamento|criacao_desenvolvimento";
const SEM_VER = "sem_permissao_pagina: criacao_mural";
const negou = (chave: string) => ({ code: "42501", msg: `sem_permissao_pagina: ${chave}` });
const chaveDe = (nome: Nome): string => WRAPPERS.find((w) => w.nome === nome)!.chave;

// ───────────────────────────────────────────── as pessoas (linhas EXATAS de user_permissions) ─────────────────────────────────────────────
const PESSOA = {
  soVer: "0b0b0b0b-0000-4000-8000-000000942001",
  editarSemMover: "0b0b0b0b-0000-4000-8000-000000942002",
  soMover: "0b0b0b0b-0000-4000-8000-000000942003",
  soAprovar: "0b0b0b0b-0000-4000-8000-000000942004",
  opcoesSemBase: "0b0b0b0b-0000-4000-8000-000000942005",
  opcoesComDev: "0b0b0b0b-0000-4000-8000-000000942006",
  soPlanejamento: "0b0b0b0b-0000-4000-8000-000000942007",
  opcaoSemVer: "0b0b0b0b-0000-4000-8000-000000942008",
  porPapel: "0b0b0b0b-0000-4000-8000-000000942009",
  porPapelSemVer: "0b0b0b0b-0000-4000-8000-000000942010",
  vagasBaseSemEditar: "0b0b0b0b-0000-4000-8000-000000942011",
} as const;
type Pessoa = keyof typeof PESSOA;
type Linha = readonly [pagina: string, ver: boolean, editar: boolean];
const OPCOES_DE_ESCRITA: Linha[] = [[C.vagas, true, true], [C.adesivos, true, true], [C.referencias, true, true], [C.aparencia, true, true]];
const LINHAS: Record<Pessoa, Linha[]> = {
  soVer: [[C.pagina, true, false]],
  // Editar o Mural + Editar o Planejamento, NENHUMA opcao: o reforco do dono (nao pede troca; o Duplicar passa)
  editarSemMover: [[C.pagina, true, true], ["criacao_planejamento", true, true]],
  soMover: [[C.pagina, true, false], [C.mover, true, true]],
  soAprovar: [[C.pagina, true, false], [C.aprovar, true, true]],
  // as 4 opcoes de escrita + Editar o Mural (o Duplicar), mas SEM a BASE
  opcoesSemBase: [[C.pagina, true, true], ...OPCOES_DE_ESCRITA],
  opcoesComDev: [[C.pagina, true, true], ...OPCOES_DE_ESCRITA, ["criacao_desenvolvimento", true, true]],
  // so a pagina do Planejamento + a chave ANTIGA de aprovar: nada do Mural (a chave antiga nao vale mais)
  soPlanejamento: [["criacao_planejamento", true, true], [CHAVE_APROVAR_ANTIGA, true, true]],
  // a opcao de mover SEM linha da pagina do Mural (sem o Ver)
  opcaoSemVer: [[C.mover, true, true]],
  porPapel: [], // sem linha propria: o papel traz `criacao_mural` (ver) + `mover_lancamento`
  porPapelSemVer: [], // sem linha propria: o papel traz SO `mover_lancamento` (nenhuma linha de `criacao_mural`)
  // so VE o Mural (sem Editar a pagina) + a opcao Vagas + a BASE (Planejamento): tudo de Vagas, menos o Duplicar (que exige EDITAR a pagina do Mural)
  vagasBaseSemEditar: [[C.pagina, true, false], [C.vagas, true, true], ["criacao_planejamento", true, true]],
};

type K = CenaMural & Record<Pessoa, string>;

/** Cada caso: txn nova, a 992000 viva NESTA txn (a copia nao a tem), a cena semeada, as pessoas acima e os cards `card` e `cardV2` posicionados (colecao PV, subcolecao A, lancamento 1). */
async function cena(fn: (c: Client, k: K) => Promise<void>): Promise<void> {
  await withTx(async (c) => {
    await aplicaMural(c);
    expect(await muralViva(c, "992000")).toBe(true);
    const k0 = await semeiaMural(c);
    await semJwt(c, async () => {
      for (const [nome, uid] of Object.entries(PESSOA)) {
        await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
        await c.query(
          `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
           ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome, papel_id = NULL`,
          [uid, T, `${uid}@teste`, `Perm ${nome}`],
        );
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
        await c.query(`DELETE FROM public.user_roles WHERE user_id = $1 AND role IN ('tenant_admin','super_admin')`, [uid]);
        for (const [pagina, ver, editar] of LINHAS[nome as Pessoa]) {
          await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, $4, $5)`, [uid, T, pagina, ver, editar]);
        }
      }
      // o papel de `porPapel`: o Mural (so ver) + a opcao de mover
      const papel = (await um<{ id: string }>(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `Mural papel ${randomUUID().slice(0, 8)}`])).id;
      for (const [pagina, ver, editar] of [[C.pagina, true, false], [C.mover, true, true]] as const) {
        await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, $4, $5)`, [papel, T, pagina, ver, editar]);
      }
      await c.query(`UPDATE public.users SET papel_id = $2 WHERE id = $1`, [PESSOA.porPapel, papel]);
      // o papel de `porPapelSemVer`: SO a opcao de mover (a opcao herdada de papel que nao tem o Ver do Mural)
      const papelSoOpcao = (await um<{ id: string }>(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `Mural papel so opcao ${randomUUID().slice(0, 8)}`])).id;
      await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [papelSoOpcao, T, C.mover]);
      await c.query(`UPDATE public.users SET papel_id = $2 WHERE id = $1`, [PESSOA.porPapelSemVer, papelSoOpcao]);
      await c.query(`UPDATE public.modelos SET subcolecao = 'A', semana = '1', data_lancamento = '2027-02-18' WHERE id = ANY($1::uuid[])`, [[k0.card, k0.cardV2]]);
    });
    await fn(c, { ...k0, ...PESSOA });
  });
}

// ───────────────────────────────────────────── as 14 chamadas ─────────────────────────────────────────────
/** Os objetos que as chamadas usam (todos feitos por `alvos`). */
type Alvo = {
  pedidoPendente: string; // pedido pendente do `card`
  pedidoDecidido: string; // pedido APROVADO do `cardV2` (ninguem confirmou o resultado)
  vagaExcluir: string;
  vagaVirar: string;
  vagaRep: string; // vaga de Repeticao + `cardDup`: o card que o Duplicar cria
  cardDup: string;
  adesivoExcluir: string;
  adesivoRedim: { id: string; rev: number };
  refRev: number;
  aparPainelRev: number;
  aparFaixaRev: number;
};

/** Uma linha de cada coisa que as 14 chamadas mexem, criadas pelo `admin` (passa em tudo) e, se `dono` for outra pessoa, com a autoria dela (as regras "so o autor ou o admin" de adesivo e vaga). */
async function alvos(c: Client, k: K, dono: string = k.admin): Promise<Alvo> {
  const vaga = async (grupo: string, semana: string) => sucesso<string>(await chama(c, k.admin, `SELECT public.mural_criar_vaga($1::uuid,$2::uuid,$3::text,$4::text,$5::uuid,NULL) AS id`, [k.colecao, k.subA, semana, grupo, k.artigo]));
  const vagaExcluir = await vaga("novidade", "3");
  const vagaVirar = await vaga("novidade", "3");
  const vagaRep = await vaga("repeticao", "2");
  // o card que o Duplicar cria no lugar da vaga: interno, versao 2, filho do `card`, mesma colecao, semana e subcolecao da vaga, criado DEPOIS dela
  const cardDup = await semJwt(c, async () => {
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao, modelo_base_id, semana, subcolecao) VALUES ($1, $2, 'interno', $3, 2, $4, '2', 'A') RETURNING id`,
        [T, `Perm dup ${randomUUID()}`, k.colecao, k.card],
      )
    ).id;
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
    return id;
  });
  const adesivoExcluir = (await criaAdesivo(c, k.admin, k, { texto: "para excluir", x: 10, y: 10 })).id;
  const adesivoRedim = await criaAdesivo(c, k.admin, k, { texto: "para redimensionar", x: 400, y: 400 });
  const ref = jDe<{ rev: number }>(await salvaRef(c, k.admin, k, { rev: 0 }));
  const aparPainel = jDe<{ rev: number }>(await salvaApar(c, k.admin, k, { alvo: "painel", rev: 0 }));
  const aparFaixa = jDe<{ rev: number }>(await salvaApar(c, k.admin, k, { alvo: "faixa", sub: null, rev: 0 }));
  if (dono !== k.admin) {
    await semJwt(c, async () => {
      await c.query(`UPDATE public.mural_vagas SET criado_por = $2 WHERE id = ANY($1::uuid[])`, [[vagaExcluir, vagaVirar, vagaRep], dono]);
      await c.query(`UPDATE public.mural_adesivos SET autor_id = $2 WHERE id = ANY($1::uuid[])`, [[adesivoExcluir, adesivoRedim.id], dono]);
    });
  }
  const revAdesivo = (await um<{ rev: number }>(c, `SELECT rev FROM public.mural_adesivos WHERE id = $1`, [adesivoRedim.id])).rev;
  // os 2 pedidos de troca (feitos pelo admin, que passa em tudo): um pendente (do `card`) e um aprovado, com o resultado ainda nao confirmado (do `cardV2`)
  const pedir = async (card: string) => sucesso<string>(await chama(c, k.admin, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS id`, [card, k.colecao, k.subB, "2", "motivo do teste"]));
  const pedidoPendente = await pedir(k.card);
  const pedidoDecidido = await pedir(k.cardV2);
  sucesso(await chama(c, k.admin, `SELECT public.mural_decidir_troca($1::uuid,true,NULL) AS r`, [pedidoDecidido]));
  return { pedidoPendente, pedidoDecidido, vagaExcluir, vagaVirar, vagaRep, cardDup, adesivoExcluir, adesivoRedim: { id: adesivoRedim.id, rev: revAdesivo }, refRev: ref.rev, aparPainelRev: aparPainel.rev, aparFaixaRev: aparFaixa.rev };
}

/** O SQL e os parametros de CADA wrapper, sobre os objetos de `alvos`. Pedir usa um card SEM pedido pendente (o `cardV2` ja foi aprovado e nao tem outro). */
function chamada(nome: Nome, k: K, a: Alvo): [string, unknown[]] {
  switch (nome) {
    case "mural_pedir_troca":
      return [`SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS id`, [k.cardV2, k.colecao, k.subA, "2", "outro motivo"]];
    case "mural_cancelar_troca":
      return [`SELECT public.mural_cancelar_troca($1::uuid)`, [a.pedidoPendente]];
    case "mural_confirmar_resultado_troca":
      return [`SELECT public.mural_confirmar_resultado_troca($1::uuid)`, [a.pedidoDecidido]];
    case "mural_decidir_troca":
      return [`SELECT public.mural_decidir_troca($1::uuid,$2::boolean,$3::text) AS r`, [a.pedidoPendente, true, null]];
    case "mural_criar_vaga":
      return [`SELECT public.mural_criar_vaga($1::uuid,$2::uuid,$3::text,$4::text,$5::uuid,$6::text) AS id`, [k.colecao, k.subA, "4", "novidade", k.artigo, null]];
    case "mural_excluir_vaga":
      return [`SELECT public.mural_excluir_vaga($1::uuid)`, [a.vagaExcluir]];
    case "mural_vaga_virar_card":
      return [`SELECT public.mural_vaga_virar_card($1::uuid,$2::uuid) AS id`, [a.vagaVirar, null]];
    case "mural_vaga_concluir":
      return [`SELECT public.mural_vaga_concluir($1::uuid,$2::uuid)`, [a.vagaRep, a.cardDup]];
    case "mural_salvar_adesivo":
      return [`SELECT public.mural_salvar_adesivo($1::uuid,$2::uuid,$3::uuid,$4::numeric,$5::numeric,$6::text,$7::text,$8::integer) AS j`, [null, k.colecao, k.subA, 50, 60, "novo adesivo", "amarelo", null]];
    case "mural_excluir_adesivo":
      return [`SELECT public.mural_excluir_adesivo($1::uuid)`, [a.adesivoExcluir]];
    case "mural_redimensionar_adesivo":
      return [`SELECT public.mural_redimensionar_adesivo($1::uuid,$2::numeric,$3::numeric,$4::integer) AS j`, [a.adesivoRedim.id, 200, 120, a.adesivoRedim.rev]];
    case "mural_salvar_referencias":
      return [`SELECT public.mural_salvar_referencias($1::uuid,$2::uuid,$3::text[],$4::text[],$5::text[],$6::uuid[],$7::integer) AS j`, [k.colecao, k.subA, [], [], [], [], a.refRev]];
    case "mural_salvar_aparencia":
      return [`SELECT public.mural_salvar_aparencia($1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::text,$7::text,$8::integer) AS j`, [k.colecao, k.subA, "painel", "#223344", "#ffeedd", null, null, a.aparPainelRev]];
    case "mural_limpar_aparencia":
      return [`SELECT public.mural_limpar_aparencia($1::uuid,$2::uuid,$3::text,$4::integer) AS j`, [k.colecao, null, "faixa", a.aparFaixaRev]];
  }
}
const roda = (c: Client, user: string, nome: Nome, k: K, a: Alvo): Promise<Res> => chama(c, user, ...chamada(nome, k, a));

/** As 10 que mexem no conteudo (vagas ×3 + Duplicar, adesivos ×3, fotos, aparencia ×2): exigem a opcao E a BASE. */
const DEZ: readonly Nome[] = WRAPPERS.filter((w) => w.base).map((w) => w.nome);
/** As 4 da troca: nenhuma exige a BASE. */
const QUATRO: readonly Nome[] = WRAPPERS.filter((w) => !w.base).map((w) => w.nome);

/** Um retrato das linhas que as 14 chamadas mexem (hash do texto de cada linha): prova que uma chamada RECUSADA nao mudou nada. */
async function retrato(c: Client, k: K): Promise<Record<string, string | null>> {
  const h = async (sql: string, p: unknown[]) => (await um<{ h: string | null }>(c, `SELECT md5(string_agg(t::text, '|' ORDER BY t.id::text)) AS h FROM (${sql}) t`, p)).h;
  const cards = [k.card, k.cardV2, k.cardV2Outra, k.cardRevendaV2];
  return {
    vagas: await h(`SELECT * FROM public.mural_vagas WHERE colecao_id = $1`, [k.colecao]),
    adesivos: await h(`SELECT * FROM public.mural_adesivos WHERE colecao_id = $1`, [k.colecao]),
    referencias: await h(`SELECT * FROM public.mural_referencias_arranjo WHERE colecao_id = $1`, [k.colecao]),
    aparencia: await h(`SELECT * FROM public.mural_aparencia WHERE colecao_id = $1`, [k.colecao]),
    pedidos: await h(`SELECT * FROM public.mural_pedidos_troca WHERE modelo_id = ANY($1::uuid[])`, [cards]),
    cards: await h(`SELECT id, nome, colecao_id, subcolecao, semana, data_lancamento, versao FROM public.modelos WHERE colecao_id = $1 OR id = ANY($2::uuid[])`, [k.colecao, cards]),
  };
}

/** Um card interno novo, na colecao PV, subcolecao A, lancamento 1: sem nenhum pedido (os pedidos das pessoas dos testes nascem nele). */
async function novoCard(c: Client, k: K): Promise<string> {
  return semJwt(c, async () => {
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao, subcolecao, semana, data_lancamento) VALUES ($1, $2, 'interno', $3, 1, 'A', '1', '2027-02-18') RETURNING id`,
        [T, `Perm card ${randomUUID()}`, k.colecao],
      )
    ).id;
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
    return id;
  });
}
/** Pede a troca do `card` para a subcolecao B, lancamento 2, como `user`. */
const pedirDe = (c: Client, user: string, k: K, card: string, motivo = "motivo do teste"): Promise<Res> =>
  chama(c, user, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS id`, [card, k.colecao, k.subB, "2", motivo]);

const md5De = async (c: Client, s: string): Promise<string | null> => (await um<{ m: string | null }>(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m`, [s])).m;
const pedidoDe = (c: Client, id: string) => um(c, `SELECT status, pedido_por, decidido_por, visto_em, visto_por FROM public.mural_pedidos_troca WHERE id = $1`, [id]);

// ───────────────────────────────────────────── a migration (texto) ─────────────────────────────────────────────
describe("Mural (banco): permissao propria — o texto da migration", () => {
  const sql = readFileSync(RAIZ + M.mig, "utf8");
  const semComentario = sql.replace(/--[^\n]*/g, "");

  it("so ASCII (as mensagens de RAISE viram erro 5xx e a tela traduz)", () => {
    expect(/[^\x00-\x7F]/.test(sql)).toBe(false);
  });

  it("nao escreve em permissao nenhuma (sem backfill), nao cria nem apaga tabela ou funcao, e so redefine os 14 wrappers", () => {
    // as 6 policies de leitura (ALTER POLICY) entram DEPOIS neste mesmo arquivo (Tarefa 3): por isso nao se confere policy aqui
    expect(semComentario).not.toMatch(/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(public\.)?(user_permissions|papel_permissoes|papeis)\b/i);
    expect(semComentario).not.toMatch(/\b(ALTER\s+TABLE|CREATE\s+TABLE|DROP\s+TABLE|DROP\s+FUNCTION)\b/i);
    const criadas = [...semComentario.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map((m) => m[1]).sort();
    expect(criadas).toEqual([...NOMES].sort());
  });

  it("cada wrapper conserva SECURITY DEFINER e search_path fixo; nenhum corpo tem comentario; os 14 confirmam o Ver do Mural antes da chave da acao", () => {
    for (const w of WRAPPERS) {
      const ini = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${w.nome}(`);
      const fim = sql.indexOf("$function$;", sql.indexOf("AS $function$", ini));
      const corpo = sql.slice(ini, fim);
      expect(corpo, w.nome).toMatch(/SECURITY DEFINER\s+SET search_path TO 'public'/);
      expect(corpo, w.nome).not.toMatch(/--/);
      expect(corpo.indexOf("user_can_view('criacao_mural')"), w.nome).toBeGreaterThan(corpo.indexOf("_exige_modulos('criacao')"));
      expect(corpo.indexOf(`_seg_exige_pagina('${w.chave}')`), w.nome).toBeGreaterThan(corpo.indexOf("user_can_view('criacao_mural')"));
      expect(corpo.includes("_seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento')"), w.nome).toBe(w.base);
      expect(corpo, w.nome).not.toContain("_seg_exige_pagina('criacao_planejamento')");
      expect(corpo, w.nome).not.toContain("criacao_planejamento:"); // a chave antiga de aprovar deixa de ser lida
    }
  });
});

// ───────────────────────────────────────────── a ida ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): permissao propria — a ida", () => {
  it("os 14 wrappers ficam no md5 de DEPOIS; `mural_vagas_plano` segue no md5 de antes; a ACL fica como estava; a reaplicacao e no-op", async () => {
    await withTx(async (c) => {
      // com MURAL_TXN=1 a ida ja entrou na txn: o que vale aqui e o estado FINAL; `mural_vagas_plano` tem de estar no md5 pinado em todos os casos
      expect(await md5De(c, "public.mural_vagas_plano(uuid,uuid)")).toBe(MD5_VAGAS_PLANO);
      await aplicaMural(c);
      expect(await muralViva(c, "992000")).toBe(true);
      for (const w of WRAPPERS) expect(await md5De(c, sig(w)), w.nome).toBe(w.depois);
      expect(await md5De(c, "public.mural_vagas_plano(uuid,uuid)")).toBe(MD5_VAGAS_PLANO);
      const acl = async () =>
        (
          await c.query(
            `SELECT p.oid::regprocedure::text AS f, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
                    EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub, p.prosecdef, p.proconfig::text AS cfg
               FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY($1::text[]) ORDER BY 1`,
            [[...NOMES, "mural_vagas_plano"]],
          )
        ).rows;
      const antes = await acl();
      expect(antes).toHaveLength(15);
      for (const l of antes) expect(l, l.f).toMatchObject({ auth: true, anon: false, pub: false, prosecdef: true, cfg: "{search_path=public}" });
      // os 15 `_core`: nada para PUBLIC, anon nem authenticated
      for (const f of CORES) {
        const r = await um(c, `SELECT has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth, has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon, EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure($1) AND a.grantee = 0) AS pub`, [f]);
        expect(r, f).toEqual({ auth: false, anon: false, pub: false });
      }
      // reaplicar sobre o DEPOIS: no-op (md5 e ACL iguais) e nenhuma linha de permissao muda
      const perms = async () => um(c, `SELECT (SELECT count(*) FROM public.user_permissions)::int AS u, (SELECT count(*) FROM public.papel_permissoes)::int AS p, (SELECT md5(string_agg(t::text, '|' ORDER BY t.id::text)) FROM public.user_permissions t) AS mu`);
      const p0 = await perms();
      await aplicarArquivo(c, M.mig);
      expect(await perms()).toEqual(p0);
      expect(await acl()).toEqual(antes);
      for (const w of WRAPPERS) expect(await md5De(c, sig(w)), w.nome).toBe(w.depois);
    });
  });

  it("a guarda RECUSA wrapper com texto de outra frente (mural_perm: ... com texto inesperado) e nada muda; e recusa se `mural_vagas_plano` mudou", async () => {
    await withTx(async (c) => {
      await aplicaMural(c);
      const alvo = WRAPPERS.find((w) => w.nome === "mural_excluir_vaga")!;
      await c.query(`CREATE OR REPLACE FUNCTION public.mural_excluir_vaga(_vaga_id uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT NULL::void $f$`);
      const estranho = await md5De(c, sig(alvo));
      expect(estranho).not.toBe(alvo.depois);
      await expect(aplicarArquivo(c, M.mig)).rejects.toThrow(/mural_perm: public\.mural_excluir_vaga\(uuid\) com texto inesperado/);
      expect(await md5De(c, sig(alvo))).toBe(estranho); // a recusa nao mexeu em nada (nem nos outros 13)
      for (const w of WRAPPERS.filter((x) => x !== alvo)) expect(await md5De(c, sig(w)), w.nome).toBe(w.depois);
    });
    await withTx(async (c) => {
      await aplicaMural(c);
      await c.query(`CREATE OR REPLACE FUNCTION public.mural_vagas_plano(_colecao_id uuid, _artigo_id uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT '[]'::jsonb $f$`);
      await expect(aplicarArquivo(c, M.mig)).rejects.toThrow(/mural_perm: public\.mural_vagas_plano\(uuid,uuid\) ausente ou com texto inesperado/);
    });
  });
});

// ───────────────────────────────────────────── quem NAO pode ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): permissao propria — quem so VE o Mural", () => {
  it("soVer: as 14 recusam com 42501 e a chave da acao (`mural_vaga_concluir`: a pagina), nada e gravado, e id inexistente da o MESMO 42501 (sem oraculo)", async () => {
    await cena(async (c, k) => {
      const a = await alvos(c, k);
      const antes = await retrato(c, k);
      for (const nome of NOMES) expect(erro(await roda(c, k.soVer, nome, k, a)), nome).toEqual(negou(chaveDe(nome)));
      expect(await retrato(c, k)).toEqual(antes);
      // sem oraculo: o pedido que nao existe (e o de outra loja) recebe o mesmo erro de permissao, nao `P0002`
      expect(erro(await chama(c, k.soVer, `SELECT public.mural_cancelar_troca($1::uuid)`, [randomUUID()]))).toEqual(negou(C.mover));
      expect(erro(await chama(c, k.soVer, `SELECT public.mural_decidir_troca($1::uuid,true,NULL)`, [randomUUID()]))).toEqual(negou(C.aprovar));
      expect(erro(await chama(c, k.soVer, `SELECT public.mural_excluir_vaga($1::uuid)`, [randomUUID()]))).toEqual(negou(C.vagas));
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): permissao propria — Editar o Mural + Editar o Planejamento NAO deixa pedir troca (reforco do dono)", () => {
  it("editarSemMover: pedir, cancelar, confirmar o resultado e aprovar recusam com 42501 e a chave da acao; nenhum pedido nasce nem muda", async () => {
    await cena(async (c, k) => {
      const a = await alvos(c, k);
      const antes = await retrato(c, k);
      const pedidosAntes = (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.mural_pedidos_troca WHERE modelo_id = ANY($1::uuid[])`, [[k.card, k.cardV2, k.cardV2Outra]])).n;
      expect(erro(await roda(c, k.editarSemMover, "mural_pedir_troca", k, a))).toEqual(negou(C.mover));
      expect(erro(await chama(c, k.editarSemMover, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text)`, [k.cardV2Outra, k.colecaoOutra, k.subOutra, "1", "x"]))).toEqual(negou(C.mover));
      expect(erro(await roda(c, k.editarSemMover, "mural_cancelar_troca", k, a))).toEqual(negou(C.mover));
      expect(erro(await roda(c, k.editarSemMover, "mural_confirmar_resultado_troca", k, a))).toEqual(negou(C.mover));
      expect(erro(await roda(c, k.editarSemMover, "mural_decidir_troca", k, a))).toEqual(negou(C.aprovar));
      expect((await pedidoDe(c, a.pedidoPendente)).status).toBe("pendente");
      expect((await pedidoDe(c, a.pedidoDecidido)).visto_em).toBeNull();
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.mural_pedidos_troca WHERE modelo_id = ANY($1::uuid[])`, [[k.card, k.cardV2, k.cardV2Outra]])).n).toBe(pedidosAntes);
      expect(await retrato(c, k)).toEqual(antes);
    });
  });

  it("editarSemMover diante de pedidos de OUTRA pessoa (a que tem `mover`): cancelar, confirmar o resultado e aprovar recusam com a chave da acao e o pedido nao muda", async () => {
    await cena(async (c, k) => {
      const pendente = sucesso<string>(await pedirDe(c, k.soMover, k, await novoCard(c, k), "pedido do soMover"));
      const aprovado = sucesso<string>(await pedirDe(c, k.soMover, k, await novoCard(c, k), "outro pedido do soMover"));
      sucesso(await chama(c, k.soAprovar, `SELECT public.mural_decidir_troca($1::uuid,true,NULL) AS r`, [aprovado]));
      const antes = [await pedidoDe(c, pendente), await pedidoDe(c, aprovado)];
      expect(erro(await chama(c, k.editarSemMover, `SELECT public.mural_cancelar_troca($1::uuid)`, [pendente]))).toEqual(negou(C.mover));
      expect(erro(await chama(c, k.editarSemMover, `SELECT public.mural_confirmar_resultado_troca($1::uuid)`, [aprovado]))).toEqual(negou(C.mover));
      expect(erro(await chama(c, k.editarSemMover, `SELECT public.mural_decidir_troca($1::uuid,true,NULL)`, [pendente]))).toEqual(negou(C.aprovar));
      expect(erro(await chama(c, k.editarSemMover, `SELECT public.mural_decidir_troca($1::uuid,false,'x')`, [pendente]))).toEqual(negou(C.aprovar));
      expect([await pedidoDe(c, pendente), await pedidoDe(c, aprovado)]).toEqual(antes);
      expect(antes[0]).toMatchObject({ status: "pendente" });
      expect(antes[1]).toMatchObject({ status: "aprovado", visto_em: null });
    });
  });

  it("editarSemMover: sem nenhuma opcao, criar vaga e as outras 9 recusam pela chave de cada uma; o Duplicar (concluir a vaga) PASSA: Editar o Mural + o Planejamento bastam", async () => {
    await cena(async (c, k) => {
      const a = await alvos(c, k);
      for (const nome of DEZ.filter((n) => n !== "mural_vaga_concluir")) expect(erro(await roda(c, k.editarSemMover, nome, k, a)), nome).toEqual(negou(chaveDe(nome)));
      // o Duplicar: a vaga de Repeticao (feita pelo admin) some e o card duplicado fica; Auditoria "Repeticao criada pela vaga do Mural" com o autor
      sucesso(await roda(c, k.editarSemMover, "mural_vaga_concluir", k, a));
      expect(await um(c, `SELECT count(*)::int AS n FROM public.mural_vagas WHERE id = $1`, [a.vagaRep])).toEqual({ n: 0 });
      expect(await um(c, `SELECT count(*)::int AS n FROM public.modelos WHERE id = $1`, [a.cardDup])).toEqual({ n: 1 });
      const l = (await c.query(`SELECT user_id FROM public.audit_log WHERE tabela = 'modelos' AND registro_id = $1 AND descricao = 'Repeticao criada pela vaga do Mural'`, [a.cardDup])).rows;
      expect(l).toEqual([{ user_id: k.editarSemMover }]);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): permissao propria — mover e aprovar sao DUAS permissoes, e nenhuma exige a BASE", () => {
  it("soMover: pede, cancela e confirma o resultado (sem BASE); NAO aprova (quem pede nao aprova so por pedir) e NAO cria vaga", async () => {
    await cena(async (c, k) => {
      const a = await alvos(c, k);
      const card = await novoCard(c, k);
      // pede e cancela o proprio pedido
      const id = sucesso<string>(await pedirDe(c, k.soMover, k, card));
      expect(await pedidoDe(c, id)).toMatchObject({ status: "pendente", pedido_por: k.soMover });
      sucesso(await chama(c, k.soMover, `SELECT public.mural_cancelar_troca($1::uuid)`, [id]));
      expect((await pedidoDe(c, id)).status).toBe("cancelado");
      // pede de novo, o admin aprova, e ele confirma o resultado
      const id2 = sucesso<string>(await pedirDe(c, k.soMover, k, card, "de novo"));
      sucesso(await chama(c, k.admin, `SELECT public.mural_decidir_troca($1::uuid,true,NULL) AS r`, [id2]));
      sucesso(await chama(c, k.soMover, `SELECT public.mural_confirmar_resultado_troca($1::uuid)`, [id2]));
      expect(await pedidoDe(c, id2)).toMatchObject({ status: "aprovado", visto_por: k.soMover });
      // NAO aprova nem o proprio pedido, e nao cria vaga
      const id3 = sucesso<string>(await pedirDe(c, k.soMover, k, await novoCard(c, k), "outro"));
      expect(erro(await chama(c, k.soMover, `SELECT public.mural_decidir_troca($1::uuid,true,NULL)`, [id3]))).toEqual(negou(C.aprovar));
      expect((await pedidoDe(c, id3)).status).toBe("pendente");
      expect(erro(await roda(c, k.soMover, "mural_criar_vaga", k, a))).toEqual(negou(C.vagas));
      // as 10 de escrita recusam pela chave de cada uma (a BASE nem chega a ser olhada)
      for (const nome of DEZ) expect(erro(await roda(c, k.soMover, nome, k, a)), nome).toEqual(negou(chaveDe(nome)));
    });
  });

  it("soAprovar: aprova e recusa pedidos de outra pessoa (sem BASE); NAO pede troca (quem aprova nao pede so por aprovar) nem cancela nem confirma", async () => {
    await cena(async (c, k) => {
      const a = await alvos(c, k);
      const p1 = sucesso<string>(await pedirDe(c, k.soMover, k, await novoCard(c, k), "p1"));
      const p2 = sucesso<string>(await pedirDe(c, k.soMover, k, await novoCard(c, k), "p2"));
      sucesso(await chama(c, k.soAprovar, `SELECT public.mural_decidir_troca($1::uuid,true,NULL) AS r`, [p1]));
      sucesso(await chama(c, k.soAprovar, `SELECT public.mural_decidir_troca($1::uuid,false,'nao agora') AS r`, [p2]));
      expect(await pedidoDe(c, p1)).toMatchObject({ status: "aprovado", decidido_por: k.soAprovar });
      expect(await pedidoDe(c, p2)).toMatchObject({ status: "recusado", decidido_por: k.soAprovar });
      expect(erro(await roda(c, k.soAprovar, "mural_pedir_troca", k, a))).toEqual(negou(C.mover));
      expect(erro(await roda(c, k.soAprovar, "mural_cancelar_troca", k, a))).toEqual(negou(C.mover));
      expect(erro(await roda(c, k.soAprovar, "mural_confirmar_resultado_troca", k, a))).toEqual(negou(C.mover));
      for (const nome of DEZ) expect(erro(await roda(c, k.soAprovar, nome, k, a)), nome).toEqual(negou(chaveDe(nome)));
    });
  });

  it("soAprovar: depois de aprovar o card MUDOU de verdade em `modelos` (subcolecao, lancamento e data; e a colecao, num pedido para outra colecao); o pedido recusado nao mexe no card", async () => {
    await cena(async (c, k) => {
      const lido = async (card: string) =>
        um<{ colecao_id: string; subcolecao: string | null; semana: string | null; data: string | null }>(c, `SELECT colecao_id, subcolecao, semana, to_char(data_lancamento, 'YYYY-MM-DD') AS data FROM public.modelos WHERE id = $1`, [card]);
      const nomeDe = async (sub: string) => (await um<{ nome: string }>(c, `SELECT nome FROM public.colecao_subcolecoes WHERE id = $1`, [sub])).nome;
      const dataB = (await um<{ d: string | null }>(c, `SELECT to_char(public._mural_data_lancamento($1, $2, '2'), 'YYYY-MM-DD') AS d`, [k.colecao, k.subB])).d;
      const aprova = new Map<string, string>();
      const c1 = await novoCard(c, k);
      const c2 = await novoCard(c, k);
      const c3 = await novoCard(c, k);
      const antes = { colecao_id: k.colecao, subcolecao: "A", semana: "1", data: "2027-02-18" };
      for (const card of [c1, c2, c3]) expect(await lido(card), "o card de partida").toEqual(antes);
      // 3 pedidos de quem so pede (soMover): c1 e c3 para a subcolecao B no lancamento 2, c2 (que sera RECUSADO) idem; c3 para OUTRA colecao
      aprova.set("c1", sucesso<string>(await pedirDe(c, k.soMover, k, c1, "p1")));
      aprova.set("c2", sucesso<string>(await pedirDe(c, k.soMover, k, c2, "p2")));
      aprova.set("c3", sucesso<string>(await chama(c, k.soMover, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS id`, [c3, k.colecaoOutra, k.subOutra, "1", "p3"])));
      // quem so aprova (soAprovar) decide: aprova c1 e c3, recusa c2
      sucesso(await chama(c, k.soAprovar, `SELECT public.mural_decidir_troca($1::uuid,true,NULL) AS r`, [aprova.get("c1")]));
      sucesso(await chama(c, k.soAprovar, `SELECT public.mural_decidir_troca($1::uuid,false,'nao agora') AS r`, [aprova.get("c2")]));
      sucesso(await chama(c, k.soAprovar, `SELECT public.mural_decidir_troca($1::uuid,true,NULL) AS r`, [aprova.get("c3")]));
      expect(await lido(c1), "aprovado: o card foi para a subcolecao B, lancamento 2").toEqual({ colecao_id: k.colecao, subcolecao: await nomeDe(k.subB), semana: "2", data: dataB ?? antes.data });
      expect(await lido(c2), "recusado: o card nao se mexeu").toEqual(antes);
      expect(await lido(c3), "aprovado para outra colecao: a colecao mudou").toEqual({ colecao_id: k.colecaoOutra, subcolecao: await nomeDe(k.subOutra), semana: "1", data: expect.anything() });
      expect(await pedidoDe(c, aprova.get("c1")!)).toMatchObject({ status: "aprovado", decidido_por: k.soAprovar });
      expect(await pedidoDe(c, aprova.get("c2")!)).toMatchObject({ status: "recusado", decidido_por: k.soAprovar });
    });
  });

  it("Auditoria: depois de soMover pedir e soAprovar aprovar, o audit_log tem as 2 linhas, cada uma com o user_id de quem fez", async () => {
    await cena(async (c, k) => {
      const id = sucesso<string>(await pedirDe(c, k.soMover, k, k.card, "auditar"));
      sucesso(await chama(c, k.soAprovar, `SELECT public.mural_decidir_troca($1::uuid,true,NULL) AS r`, [id]));
      const rows = (await c.query(`SELECT descricao, user_id, entidade, modelo_id FROM public.audit_log WHERE tabela = 'mural_pedidos_troca' AND registro_id = $1 ORDER BY ctid`, [k.card])).rows;
      const pedidoL = rows.filter((r) => r.descricao === "Pedido de troca de lancamento");
      const aprovadaL = rows.filter((r) => r.descricao === "Troca de lancamento aprovada");
      expect(pedidoL).toEqual([{ descricao: "Pedido de troca de lancamento", user_id: k.soMover, entidade: "Mural", modelo_id: k.card }]);
      expect(aprovadaL).toEqual([{ descricao: "Troca de lancamento aprovada", user_id: k.soAprovar, entidade: "Mural", modelo_id: k.card }]);
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): permissao propria — as 10 que mexem no conteudo exigem a opcao E a BASE", () => {
  it("opcoesSemBase (as 4 opcoes + Editar o Mural, SEM Planejamento nem Desenvolvimento): as 10 recusam com 42501 e a BASE; nada e gravado", async () => {
    await cena(async (c, k) => {
      const a = await alvos(c, k);
      const antes = await retrato(c, k);
      for (const nome of DEZ) expect(erro(await roda(c, k.opcoesSemBase, nome, k, a)), nome).toEqual({ code: "42501", msg: BASE_MSG });
      expect(await retrato(c, k)).toEqual(antes);
      // a troca continua fechada para ela (nenhuma das 2 opcoes): a BASE nao a abre
      for (const nome of QUATRO) expect(erro(await roda(c, k.opcoesSemBase, nome, k, a)), nome).toEqual(negou(chaveDe(nome)));
    });
  });

  it("opcoesComDev (o mesmo + Editar o Desenvolvimento): as 10 funcionam, inclusive virar card sem vaga do plano", async () => {
    await cena(async (c, k) => {
      const a = await alvos(c, k, k.opcoesComDev); // vagas e adesivos de autoria dela (as regras "so o autor ou o admin" dos `_core` seguem como estao)
      const vagasAntes = (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.mural_vagas WHERE colecao_id = $1`, [k.colecao])).n;
      const adesivosAntes = (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.mural_adesivos WHERE colecao_id = $1`, [k.colecao])).n;
      const novaVaga = sucesso<string>(await roda(c, k.opcoesComDev, "mural_criar_vaga", k, a));
      expect(await um(c, `SELECT criado_por FROM public.mural_vagas WHERE id = $1`, [novaVaga])).toEqual({ criado_por: k.opcoesComDev });
      sucesso(await roda(c, k.opcoesComDev, "mural_excluir_vaga", k, a));
      const cardNovo = sucesso<string>(await roda(c, k.opcoesComDev, "mural_vaga_virar_card", k, a));
      expect(await um(c, `SELECT count(*)::int AS n FROM public.modelos WHERE id = $1`, [cardNovo])).toEqual({ n: 1 });
      sucesso(await roda(c, k.opcoesComDev, "mural_vaga_concluir", k, a));
      const novoAdesivo = jDe<{ id: string; rev: number }>(await roda(c, k.opcoesComDev, "mural_salvar_adesivo", k, a));
      expect(novoAdesivo.rev).toBe(1);
      sucesso(await roda(c, k.opcoesComDev, "mural_excluir_adesivo", k, a));
      expect(jDe<{ rev: number }>(await roda(c, k.opcoesComDev, "mural_redimensionar_adesivo", k, a)).rev).toBe(a.adesivoRedim.rev + 1);
      expect(jDe<{ rev: number }>(await roda(c, k.opcoesComDev, "mural_salvar_referencias", k, a)).rev).toBe(a.refRev + 1);
      expect(jDe<{ rev: number }>(await roda(c, k.opcoesComDev, "mural_salvar_aparencia", k, a)).rev).toBe(a.aparPainelRev + 1);
      sucesso(await roda(c, k.opcoesComDev, "mural_limpar_aparencia", k, a));
      // efeitos: a vaga nova (menos a excluida e a virada) e o adesivo novo (menos o excluido) ficaram; o card duplicado segue
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.mural_vagas WHERE colecao_id = $1`, [k.colecao])).n).toBe(vagasAntes + 1 - 1 - 1 - 1); // +criada -excluida -virada em card -concluida
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.mural_adesivos WHERE colecao_id = $1`, [k.colecao])).n).toBe(adesivosAntes + 1 - 1);
      // a troca segue fechada para ela (nenhuma das 2 opcoes)
      for (const nome of QUATRO) expect(erro(await roda(c, k.opcoesComDev, nome, k, a)), nome).toEqual(negou(chaveDe(nome)));
    });
  });
});

describe.skipIf(!RODA)("Mural (banco): permissao propria — a chave antiga, a opcao sem o Ver, o papel e quem nao pode nada", () => {
  it("soPlanejamento (Editar o Planejamento + a chave ANTIGA de aprovar, nada do Mural): as 14 recusam com `sem_permissao_pagina: criacao_mural`, inclusive aprovar", async () => {
    await cena(async (c, k) => {
      const a = await alvos(c, k);
      const antes = await retrato(c, k);
      for (const nome of NOMES) expect(erro(await roda(c, k.soPlanejamento, nome, k, a)), nome).toEqual({ code: "42501", msg: SEM_VER });
      expect(await retrato(c, k)).toEqual(antes);
    });
  });

  it("opcaoSemVer (a opcao de mover, SEM linha da pagina do Mural): as 14 recusam com `sem_permissao_pagina: criacao_mural` (opcao sem o Ver nao faz nada)", async () => {
    await cena(async (c, k) => {
      const a = await alvos(c, k);
      expect(erro(await roda(c, k.opcaoSemVer, "mural_pedir_troca", k, a))).toEqual({ code: "42501", msg: SEM_VER });
      for (const nome of NOMES) expect(erro(await roda(c, k.opcaoSemVer, nome, k, a)), nome).toEqual({ code: "42501", msg: SEM_VER });
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.mural_pedidos_troca WHERE modelo_id = $1`, [k.cardV2])).n).toBe(1); // so o do admin
    });
  });

  it("porPapel (sem linha propria; o papel traz o Ver do Mural + mover): pede troca e cancela como a linha propria; a opcao que o papel nao traz recusa", async () => {
    await cena(async (c, k) => {
      const id = sucesso<string>(await pedirDe(c, k.porPapel, k, k.card, "pelo papel"));
      expect(await pedidoDe(c, id)).toMatchObject({ status: "pendente", pedido_por: k.porPapel });
      sucesso(await chama(c, k.porPapel, `SELECT public.mural_cancelar_troca($1::uuid)`, [id]));
      expect(erro(await chama(c, k.porPapel, `SELECT public.mural_decidir_troca($1::uuid,true,NULL)`, [id]))).toEqual(negou(C.aprovar));
      // a linha PROPRIA vence o papel: com `mover` desligado na pessoa, o papel nao a salva e ela perde a opcao
      await semJwt(c, () => c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, false, false)`, [k.porPapel, T, C.mover]));
      expect(erro(await pedirDe(c, k.porPapel, k, k.card, "sem a opcao"))).toEqual(negou(C.mover));
    });
  });

  it("Review Focus 1: opcao herdada de PAPEL sem linha de `criacao_mural` (porPapelSemVer) e Ver tirado pela linha PROPRIA enquanto o papel da Ver + mover: as 14 recusam com `sem_permissao_pagina: criacao_mural`", async () => {
    await cena(async (c, k) => {
      const a = await alvos(c, k);
      // 1) o papel so traz a opcao `mover_lancamento`: sem o Ver do Mural ela nao vale, nem herdada
      const antes1 = await retrato(c, k);
      for (const nome of NOMES) expect(erro(await roda(c, k.porPapelSemVer, nome, k, a)), `porPapelSemVer ${nome}`).toEqual({ code: "42501", msg: SEM_VER });
      expect(await retrato(c, k)).toEqual(antes1);
      // 2) `porPapel` (papel com Ver + mover) pede troca; depois a linha PROPRIA tira o Ver (pode_ver = false) e o papel nao a salva: as 14 recusam igual
      sucesso(await pedirDe(c, k.porPapel, k, await novoCard(c, k), "antes de tirar o Ver"));
      await semJwt(c, () => c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, false, false)`, [k.porPapel, T, C.pagina]));
      const antes2 = await retrato(c, k);
      for (const nome of NOMES) expect(erro(await roda(c, k.porPapel, nome, k, a)), `porPapel sem Ver ${nome}`).toEqual({ code: "42501", msg: SEM_VER });
      expect(await retrato(c, k)).toEqual(antes2);
    });
  });

  it("admin da loja: as 14 funcionam sem linha nenhuma; a outra loja (editor completo LA) nao alcanca o card desta loja (P0002)", async () => {
    await cena(async (c, k) => {
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.user_permissions WHERE user_id = $1`, [k.admin])).n).toBe(0);
      const a = await alvos(c, k);
      // as 4 da troca (o `alvos` ja pediu e aprovou como admin); as 10 sobre os objetos dele
      sucesso(await roda(c, k.admin, "mural_pedir_troca", k, a));
      sucesso(await roda(c, k.admin, "mural_cancelar_troca", k, a));
      sucesso(await roda(c, k.admin, "mural_confirmar_resultado_troca", k, a));
      const p = sucesso<string>(await pedirDe(c, k.admin, k, await novoCard(c, k), "x"));
      expect(sucesso<{ status: string }>(await chama(c, k.admin, `SELECT public.mural_decidir_troca($1::uuid,true,NULL) AS r`, [p])).status).toBe("aprovado");
      for (const nome of DEZ) expect((await roda(c, k.admin, nome, k, a)).ok, nome).toBe(true);
      // a pessoa da outra loja tem Ver + Editar + mover na LOJA DELA: nao mexe no card desta
      const e = erro(await chama(c, k.outraLoja, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text)`, [k.card, k.colecaoOutraLoja, null, null, "x"]));
      expect(e.code).toBe("P0002");
    });
  });

  it("super admin (sem NENHUMA linha de permissao do Mural, do Planejamento ou do Desenvolvimento): as 14 funcionam; passa pelo bypass, nao por linha", async () => {
    await cena(async (c, k) => {
      await semJwt(c, async () => {
        await c.query(`UPDATE public.users SET tenant_id = $1 WHERE id = $2`, [T, USER_TESTE]); // fixo na Loja Teste (o `comoUsuario` faz o mesmo)
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1 AND (pagina LIKE 'criacao_mural%' OR pagina IN ('criacao_planejamento', 'criacao_desenvolvimento'))`, [USER_TESTE]);
      });
      expect(sucesso<boolean>(await chama(c, USER_TESTE, `SELECT public.is_super_admin() AS s`))).toBe(true);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.user_roles WHERE user_id = $1 AND role = 'super_admin'`, [USER_TESTE])).n).toBe(1);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.user_permissions WHERE user_id = $1 AND pagina LIKE 'criacao_%'`, [USER_TESTE])).n).toBe(0);
      const a = await alvos(c, k);
      // as 4 da troca (o `alvos` ja pediu e aprovou como admin)
      sucesso(await roda(c, USER_TESTE, "mural_pedir_troca", k, a));
      sucesso(await roda(c, USER_TESTE, "mural_cancelar_troca", k, a));
      sucesso(await roda(c, USER_TESTE, "mural_confirmar_resultado_troca", k, a));
      const p = sucesso<string>(await pedirDe(c, USER_TESTE, k, await novoCard(c, k), "x"));
      expect(sucesso<{ status: string }>(await chama(c, USER_TESTE, `SELECT public.mural_decidir_troca($1::uuid,true,NULL) AS r`, [p])).status).toBe("aprovado");
      // as 10 sobre os objetos do admin
      for (const nome of DEZ) expect((await roda(c, USER_TESTE, nome, k, a)).ok, nome).toBe(true);
      // e nenhuma das 14 foi recusada por falta de linha: ainda nao ha linha nenhuma
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.user_permissions WHERE user_id = $1 AND pagina LIKE 'criacao_%'`, [USER_TESTE])).n).toBe(0);
    });
  });

  it("Vagas + BASE, mas SO VER o Mural (sem Editar a pagina): cria e exclui vaga, mas o Duplicar (`mural_vaga_concluir`) recusa com 42501 `criacao_mural`; com o Editar da pagina devolvido o MESMO chamado passa", async () => {
    await cena(async (c, k) => {
      const a = await alvos(c, k, k.vagasBaseSemEditar); // as vagas dela (as regras "so o autor ou o admin" dos `_core` seguem como estao)
      // ve o Mural e a BASE/Vagas funcionam: a recusa abaixo nao e por falta do Ver, da opcao nem da BASE
      expect(sucesso<boolean>(await chama(c, k.vagasBaseSemEditar, `SELECT public.user_can_view('criacao_mural') AS v`))).toBe(true);
      expect(sucesso<boolean>(await chama(c, k.vagasBaseSemEditar, `SELECT public.user_can_edit('criacao_mural') AS e`))).toBe(false);
      const nova = sucesso<string>(await roda(c, k.vagasBaseSemEditar, "mural_criar_vaga", k, a));
      expect(nova).toMatch(/^[0-9a-f-]{36}$/);
      sucesso(await roda(c, k.vagasBaseSemEditar, "mural_excluir_vaga", k, a));
      const antes = await retrato(c, k);
      expect(erro(await roda(c, k.vagasBaseSemEditar, "mural_vaga_concluir", k, a))).toEqual(negou(C.pagina));
      expect(await retrato(c, k), "a recusa nao concluiu a vaga nem mexeu em card").toEqual(antes);
      expect(await um(c, `SELECT count(*)::int AS n FROM public.mural_vagas WHERE id = $1`, [a.vagaRep])).toEqual({ n: 1 });
      // a mesma pessoa, com o Editar da pagina do Mural: o Duplicar passa (a vaga de Repeticao some)
      await semJwt(c, () => c.query(`UPDATE public.user_permissions SET pode_editar = true WHERE user_id = $1 AND pagina = $2`, [k.vagasBaseSemEditar, C.pagina]));
      sucesso(await roda(c, k.vagasBaseSemEditar, "mural_vaga_concluir", k, a));
      expect(await um(c, `SELECT count(*)::int AS n FROM public.mural_vagas WHERE id = $1`, [a.vagaRep])).toEqual({ n: 0 });
    });
  });

  it("sem login = 42501 Nao autenticado nas 14", async () => {
    await cena(async (c, k) => {
      const a = await alvos(c, k);
      for (const nome of NOMES) {
        const [sql, params] = chamada(nome, k, a);
        expect(erro(await chama(c, null, sql, params)), nome).toEqual({ code: "42501", msg: "Nao autenticado" });
      }
    });
  });
});
