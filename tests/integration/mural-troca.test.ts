// MURAL em Estilo & Engenharia (Parte 3, Tarefa 14, BANCO) — migration 20261231960000_mural_pedidos_troca (+ _down e _down_drop em supabase/rollback/).
// Arrastar a peca (card) do Mural para OUTRO lancamento nao move o card na hora: abre um PEDIDO de troca (tabela `mural_pedidos_troca`); quem tem a secao "Aprovar troca de lancamento" aprova ou recusa.
// 3 RPCs (wrapper + `_core`): mural_pedir_troca · mural_cancelar_troca · mural_decidir_troca; 2 gatilhos: trg_mural_pedido_unico (1 pendente por card) e trg_mural_pedido_velho (o card mudou por outro caminho).
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); as migrations entram DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i): a copia NAO as recebe de forma permanente.
// A 960000 exige so a 940000 viva (a 950000 nao existe ainda e nao faz falta). Usuario COMUM (so o `admin` e tenant_admin) onde o plano pede. Erros ASCII `prefixo: detalhe`; a corrida (2 conexoes) fica em
// mural-troca-corrida.test.ts.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { MURAL_ARQ, MARCA_NEUTRO, aplicaMural, voltaMuralSePreciso, muralViva, semeiaMural, concedeMural, chama, erro, sucesso, type CenaMural, type Res } from "./mural-helpers";
import { aplica980, viva980, volta980SePreciso } from "./mural-ajustes-helpers";

const RODA = hasDb && ehBancoLocal();
const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;
const M = MURAL_ARQ["960000"];

const SIG = {
  pedir: "public.mural_pedir_troca(uuid,uuid,uuid,text,text)",
  cancelar: "public.mural_cancelar_troca(uuid)",
  decidir: "public.mural_decidir_troca(uuid,boolean,text)",
} as const;
const CORES = {
  pedir: "public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)",
  cancelar: "public._mural_cancelar_troca_core(uuid)",
  decidir: "public._mural_decidir_troca_core(uuid,boolean,text)",
} as const;
const GATILHOS = { unico: "public.fn_mural_pedido_unico()", velho: "public.fn_mural_pedido_velho()" } as const;
const TODAS = [...Object.values(SIG), ...Object.values(CORES), ...Object.values(GATILHOS)];

/** Mais 2 pessoas da cena: so a secao de aprovar (NAO edita o Planejamento) e quem edita o Planejamento E aprova. Faixa 9400xx do Mural. */
const U = {
  aprova: "0b0b0b0b-0000-4000-8000-000000940007",
  editaAprova: "0b0b0b0b-0000-4000-8000-000000940008",
} as const;
type K = CenaMural & { aprova: string; editaAprova: string };

/**
 * Cada caso: txn nova, a 940000 e a 960000 vivas NESTA txn, a cena semeada e o `card` posicionado: colecao Poder de Venda, subcolecao A, lancamento 1 (data 2027-02-18).
 * (a subcolecao A tem datas por lancamento: 1 = 2027-02-18, 2 = 2027-03-04; a B so tem a data da subcolecao, 2027-05-05)
 */
async function cena(fn: (c: Client, k: K) => Promise<void>): Promise<void> {
  await withTx(async (c) => {
    await aplicaMural(c, "960000"); // esta suite descreve a 960000 (a 970000 tem a suite propria: mural-troca-resultado.test.ts; a 980000, mural-troca-ajustes.test.ts)
    await voltaMuralSePreciso(c, "992000"); // a 992000 (permissao propria) so e testada em mural-permissao*; aqui sai da txn (ela e a ultima da LIFO: com ela viva, a ida e o `_down` antigos recusam). No-op se nao esta viva
    if (process.env.MURAL_TXN === "1") await aplica980(c); // MURAL_TXN=1 = todas as migrations do Mural que existem no disco: a 980000 tambem (sem ela na copia, os casos marcados "980000" mudam de expectativa)
    const k = await semeiaMural(c);
    await semJwt(c, async () => {
      for (const [nome, uid] of Object.entries(U)) {
        await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
        await c.query(
          `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
           ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome, papel_id = NULL`,
          [uid, T, `${uid}@teste`, `Mural ${nome}`],
        );
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
      }
      // as chaves novas E as antigas do Mural (vale antes e depois da 992000): `aprova` SO aprova; `editaAprova` edita E aprova; a `outraLoja` (ja editora) tambem aprova, na loja dela
      await concedeMural(c, U.aprova, T, "aprovador");
      await concedeMural(c, U.editaAprova, T, "editorCompleto");
      await concedeMural(c, U.editaAprova, T, "aprovador");
      await concedeMural(c, k.outraLoja, k.outraLojaId, "aprovador");
      await c.query(`UPDATE public.modelos SET subcolecao = 'A', semana = '1', data_lancamento = '2027-02-18' WHERE id = $1`, [k.card]);
    });
    await fn(c, { ...k, aprova: U.aprova, editaAprova: U.editaAprova });
  });
}

type PedirArgs = { card?: string; colecao?: string | null; sub?: string | null; semana?: string | null; motivo?: string | null };
/** Padrao: o card (A, lancamento 1) pede a subcolecao B, lancamento 2, COM motivo (a 980000 o exige; a 960000 o aceita). */
const pedir = (c: Client, user: string | null, k: K, o: PedirArgs = {}): Promise<Res> =>
  chama(c, user, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS id`, [
    o.card ?? k.card,
    o.colecao === undefined ? k.colecao : o.colecao,
    o.sub === undefined ? k.subB : o.sub,
    o.semana === undefined ? "2" : o.semana,
    o.motivo === undefined ? "motivo do teste" : o.motivo,
  ]);
/** Pede como `user` e devolve o id do pedido (lanca se falhar). */
async function pedido(c: Client, user: string, k: K, o: PedirArgs = {}): Promise<string> {
  return sucesso<string>(await pedir(c, user, k, o));
}
const cancelar = (c: Client, user: string | null, id: string): Promise<Res> => chama(c, user, `SELECT public.mural_cancelar_troca($1::uuid)`, [id]);
const decidir = (c: Client, user: string | null, id: string, aprovar: boolean, motivo: string | null = null): Promise<Res> =>
  chama(c, user, `SELECT public.mural_decidir_troca($1::uuid,$2::boolean,$3::text) AS r`, [id, aprovar, motivo]);

const cardDe = (c: Client, id: string) =>
  um(
    c,
    `SELECT colecao_id, colecao, subcolecao, semana, to_char(data_lancamento, 'YYYY-MM-DD') AS data_lancamento, mes_id, ano_id, rev FROM public.modelos WHERE id = $1`,
    [id],
  );
const pedidoDe = (c: Client, id: string) => um(c, `SELECT * FROM public.mural_pedidos_troca WHERE id = $1`, [id]);
const nPedidos = async (c: Client, filtro = `tenant_id = '${T}'`, p: unknown[] = []): Promise<number> => // padrao: so a Loja Teste (a copia tem pedidos reais de outra loja, da previa)
  (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.mural_pedidos_troca WHERE ${filtro}`, p)).n;
const auditoria = async (c: Client, card: string): Promise<any[]> =>
  (
    await c.query(
      `SELECT acao, verbo, entidade, tabela, descricao, dados, user_id, modelo_id, tenant_id FROM public.audit_log WHERE tabela = 'mural_pedidos_troca' AND registro_id = $1 ORDER BY ctid`,
      [card],
    )
  ).rows;
/** Escrita de PREPARACAO sem JWT (como migration/psql): lacre, lancado, Integracao, nomes, datas… */
const prepara = <R>(c: Client, fn: () => Promise<R>): Promise<R> => semJwt(c, fn);
/** Desliga um modulo da Loja Teste NESTA txn (sem JWT: com JWT so o super admin muda `modules`). */
const modulo = (c: Client, chave: string, ligado: boolean) =>
  prepara(c, () => c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, $3::boolean) WHERE tenant_id = $1`, [T, chave, ligado]));
const fnDef = async (c: Client, sig: string): Promise<string | null> => (await um<{ d: string | null }>(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [sig])).d;
const md5Fn = async (c: Client, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m`, [sig])).m;
/** O md5 das 8 funcoes, UMA consulta por vez (uma conexao so nao corre consultas em paralelo). */
const md5Todas = async (c: Client): Promise<(string | null)[]> => {
  const out: (string | null)[] = [];
  for (const s of TODAS) out.push(await md5Fn(c, s));
  return out;
};

// ───────────────────────────────────────────── independencia da 950000 ─────────────────────────────────────────────
describe("Mural (banco): pedidos de troca — independencia da 950000 (D34)", () => {
  it("a 960000 nao depende da 950000: o SQL da ida e dos 2 inversos nao cita mural_adesivos nem mural_referencias", () => {
    for (const arq of [M.mig, M.down, M.downDrop]) {
      const texto = readFileSync(RAIZ + arq, "utf8");
      expect(texto, arq).not.toMatch(/mural_adesivos|mural_referencias/);
    }
  });
});

describe.skipIf(!RODA)("Mural (banco): pedidos de troca — so com a 940000 viva (sem a 950000)", () => {
  it("aplica so com a 940000 viva (sem a 950000): mural_pedir_troca responde e a volta em LIFO funciona", async () => {
    await withTx(async (c) => {
      await voltaMuralSePreciso(c); // com MURAL_TXN=1 tudo ja entrou na txn: volta ao NEUTRO para provar a ordem
      await aplicaMural(c, "940000");
      const antes950 = await muralViva(c, "950000");
      expect(await muralViva(c, "940000")).toBe(true);
      expect(await muralViva(c, "960000")).toBe(false);
      await aplicarArquivo(c, M.mig);
      expect(await muralViva(c, "960000")).toBe(true);
      expect(await muralViva(c, "950000")).toBe(antes950); // a 960000 nao liga nem desliga a 950000
      const k = await semeiaMural(c);
      await semJwt(c, () => c.query(`UPDATE public.modelos SET subcolecao = 'A', semana = '1' WHERE id = $1`, [k.card]));
      const id = sucesso<string>(await chama(c, k.editor, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,'2',NULL) AS id`, [k.card, k.colecao, k.subB]));
      expect(await pedidoDe(c, id)).toMatchObject({ status: "pendente", para_semana: "2" });
      await voltaMuralSePreciso(c);
      expect(await muralViva(c, "960000")).toBe(false);
      expect(await muralViva(c, "940000")).toBe(false);
      expect(await muralViva(c, "950000")).toBe(false);
    });
  });
});

// ───────────────────────────────────────────── pedir ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): pedidos de troca — pedir", () => {
  it("o editor pede: grava loja, card, o de/para, o autor e o nome do autor; nasce pendente", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k, { motivo: "combina com a campanha" });
      const p = await pedidoDe(c, id);
      expect(p).toMatchObject({
        tenant_id: T, modelo_id: k.card, status: "pendente",
        de_colecao_id: k.colecao, de_subcolecao_id: k.subA, de_subcolecao_nome: "A", de_semana: "1",
        para_colecao_id: k.colecao, para_subcolecao_id: k.subB, para_subcolecao_nome: "B", para_semana: "2",
        motivo: "combina com a campanha", pedido_por: k.editor, pedido_por_nome: "Mural editor",
        decidido_por: null, decidido_por_nome: null, decidido_em: null, motivo_decisao: null,
      });
      expect(p.pedido_em).toBeTruthy();
      // pedir NAO mexe no card
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "A", semana: "1", data_lancamento: "2027-02-18", colecao_id: k.colecao });
    });
  });

  it("o admin da loja e quem edita e aprova tambem pedem", async () => {
    await cena(async (c, k) => {
      expect(await pedido(c, k.admin, k)).toBeTruthy();
      expect(await pedido(c, k.editaAprova, k, { card: k.cardV2 })).toBeTruthy();
    });
  });

  it("o leitor (so VER o Planejamento) recebe 42501 sem_permissao_pagina; quem so tem a secao de aprovar tambem nao pede", async () => {
    await cena(async (c, k) => {
      for (const u of [k.leitor, k.aprova]) {
        const e = erro(await pedir(c, u, k));
        expect(e.code).toBe("42501");
        expect(e.msg).toContain("sem_permissao_pagina");
      }
      expect(await nPedidos(c)).toBe(0);
    });
  });

  it("sem login = 42501 Nao autenticado; modulo Criacao desligado = 42501 modulo_desligado: criacao (antes da checagem de pagina)", async () => {
    await cena(async (c, k) => {
      const e = erro(await pedir(c, null, k));
      expect(e.code).toBe("42501");
      expect(e.msg).toContain("Nao autenticado");
      await modulo(c, "criacao", false);
      for (const u of [k.editor, k.leitor]) {
        const d = erro(await pedir(c, u, k));
        expect(d.code).toBe("42501");
        expect(d.msg).toContain("modulo_desligado: criacao");
      }
      expect(await nPedidos(c)).toBe(0);
    });
  });

  it("NAO exige o modulo OTB (nenhuma RPC do Mural usa esse portao)", async () => {
    await cena(async (c, k) => {
      await modulo(c, "otb", false);
      expect(await pedido(c, k.editor, k)).toBeTruthy();
    });
  });

  it("outra loja nao ve: card inexistente ou de OUTRA loja = o MESMO P0002 nao_encontrado: modelo; a outra loja nao le o pedido", async () => {
    await cena(async (c, k) => {
      const inexistente = "0b0b0b0b-0000-4000-8000-0000009499ff";
      for (const [user, card] of [[k.editor, inexistente], [k.outraLoja, k.card]] as const) {
        const e = erro(await pedir(c, user, k, { card, colecao: user === k.outraLoja ? k.colecaoOutraLoja : k.colecao, sub: null }));
        expect(e, `${user} ${card}`).toEqual({ code: "P0002", msg: "nao_encontrado: modelo" });
      }
      const id = await pedido(c, k.editor, k);
      const le = (u: string) => chama(c, u, `SELECT count(*)::int AS n FROM public.mural_pedidos_troca WHERE id = $1`, [id], false);
      expect(sucesso(await le(k.editor))).toBe(1);
      expect(sucesso(await le(k.leitor))).toBe(1);
      expect(sucesso(await le(k.outraLoja))).toBe(0);
    });
  });

  it("recusa card lacrado, lancado e na Integracao (integravel e integrado): 4 casos, 3 codigos; nada e gravado (980000: o lacrado deixa de recusar, ver mural-troca-ajustes)", async () => {
    for (const [nome, prep, codigo] of [
      ["lacrado", (c: Client, k: K) => c.query(`UPDATE public.modelos SET lacrado = true WHERE id = $1`, [k.card]), "mural_troca_lacrado"],
      ["lancado", (c: Client, k: K) => c.query(`UPDATE public.modelos SET lancado = true WHERE id = $1`, [k.card]), "mural_troca_lancado"],
      ["integravel", (c: Client, k: K) => c.query(`INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado) VALUES ($1, $2, 'integravel')`, [T, k.card]), "mural_troca_integracao"],
      ["integrado", (c: Client, k: K) => c.query(`INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado) VALUES ($1, $2, 'integrado')`, [T, k.card]), "mural_troca_integracao"],
    ] as const) {
      await cena(async (c, k) => {
        await prepara(c, () => prep(c, k));
        if (nome === "lacrado" && (await viva980(c))) {
          expect(await pedido(c, k.editor, k)).toBeTruthy(); // 980000: peca lacrada pede normalmente
          return;
        }
        expect(erro(await pedir(c, k.editor, k)), nome).toEqual({ code: "P0001", msg: codigo });
        expect(await nPedidos(c), nome).toBe(0);
      });
    }
  });

  it("Integracao 'nao_integravel' NAO trava o pedido", async () => {
    await cena(async (c, k) => {
      await prepara(c, () => c.query(`INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado) VALUES ($1, $2, 'nao_integravel')`, [T, k.card]));
      expect(await pedido(c, k.editor, k)).toBeTruthy();
    });
  });

  it("recusa destino igual a origem (mesma colecao, subcolecao e lancamento); mudar so o lancamento ou so a subcolecao vale", async () => {
    await cena(async (c, k) => {
      expect(erro(await pedir(c, k.editor, k, { sub: k.subA, semana: "1" }))).toEqual({ code: "P0001", msg: "mural_troca_destino_igual" });
      expect(erro(await pedir(c, k.editor, k, { sub: k.subA, semana: " 1 " }))).toEqual({ code: "P0001", msg: "mural_troca_destino_igual" }); // espaco nas pontas nao e outro lancamento
      expect(await nPedidos(c)).toBe(0);
      expect(await pedido(c, k.editor, k, { sub: k.subA, semana: "2" })).toBeTruthy(); // so o lancamento
    });
    await cena(async (c, k) => {
      expect(await pedido(c, k.editor, k, { sub: k.subB, semana: "1" })).toBeTruthy(); // so a subcolecao
    });
  });

  it("destino igual tambem vale para o card sem subcolecao nem lancamento (colecao so com id) e para semana vazia no card ('' = NULL)", async () => {
    await cena(async (c, k) => {
      // o card nao tem lancamento: pedir a mesma colecao sem subcolecao exige lancamento (obrigatorio), entao nunca e igual
      expect(await pedido(c, k.editor, k, { card: k.cardV2, sub: null, semana: "1" })).toBeTruthy();
    });
    await cena(async (c, k) => {
      await prepara(c, () => c.query(`UPDATE public.modelos SET subcolecao = '', semana = '' WHERE id = $1`, [k.cardV2]));
      expect(await pedido(c, k.editor, k, { card: k.cardV2, sub: null, semana: "2" })).toBeTruthy();
      expect(await um(c, `SELECT de_subcolecao_nome, de_subcolecao_id, de_semana FROM public.mural_pedidos_troca WHERE modelo_id = $1`, [k.cardV2])).toEqual({
        de_subcolecao_nome: null, de_subcolecao_id: null, de_semana: null,
      });
    });
  });

  it("recusa destino invalido: colecao inexistente/nula/de OUTRA loja, subcolecao de OUTRA colecao ou inexistente, lancamento vazio ou que nao e numero (980000: vazio vale)", async () => {
    await cena(async (c, k) => {
      const nova = await viva980(c);
      const inexistente = "0b0b0b0b-0000-4000-8000-0000009499ff";
      for (const [over, nome] of [
        [{ colecao: inexistente, sub: null }, "colecao inexistente"],
        [{ colecao: null, sub: null }, "colecao nula"],
        [{ colecao: k.colecaoOutraLoja, sub: null }, "colecao de outra loja"],
        [{ sub: k.subOutra }, "subcolecao de outra colecao"],
        [{ sub: inexistente }, "subcolecao inexistente"],
        [{ semana: null }, "lancamento nulo"],
        [{ semana: "   " }, "lancamento vazio"],
        [{ semana: "abc" }, "lancamento que nao e numero"],
        [{ semana: "02" }, "lancamento com zero a esquerda"],
      ] as const) {
        // 980000: lancamento vazio/nulo = "sem lancamento" e VALE (mural-troca-ajustes); so o que nao e numero segue invalido
        if (nova && "semana" in over && (over.semana === null || over.semana === "   ")) continue;
        expect(erro(await pedir(c, k.editor, k, over as PedirArgs)), nome).toEqual({ code: "P0001", msg: "mural_troca_destino_invalido" });
      }
      expect(await nPedidos(c)).toBe(0);
    });
  });

  it("pedir grava de_colecao_nome e para_colecao_nome (card de colecao so em texto: de_colecao_id NULL e o rotulo no nome); nenhuma regra compara por nome", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      expect(await pedidoDe(c, id)).toMatchObject({ de_colecao_id: k.colecao, de_colecao_nome: expect.stringMatching(/^MURAL PV /), para_colecao_nome: expect.stringMatching(/^MURAL PV /) });
    });
    await cena(async (c, k) => {
      await prepara(c, () => c.query(`UPDATE public.modelos SET colecao_id = NULL, colecao = '  Verao em Texto  ', subcolecao = 'Sub em Texto', semana = '7' WHERE id = $1`, [k.card]));
      const id = await pedido(c, k.editor, k, { colecao: k.colecaoOrc, sub: null, semana: "1" });
      expect(await pedidoDe(c, id)).toMatchObject({
        de_colecao_id: null, de_colecao_nome: "Verao em Texto", de_subcolecao_id: null, de_subcolecao_nome: "Sub em Texto", de_semana: "7",
        para_colecao_id: k.colecaoOrc, para_colecao_nome: expect.stringMatching(/^MURAL ORC /), para_subcolecao_id: null, para_subcolecao_nome: null, para_semana: "1",
      });
      // e o card de so-texto aprova: vira o card da colecao do destino
      const r = sucesso<any>(await decidir(c, k.aprova, id, true));
      expect(r).toEqual({ status: "aprovado", aviso: null });
      expect(await cardDe(c, k.card)).toMatchObject({ colecao_id: k.colecaoOrc, subcolecao: null, semana: "1", data_lancamento: "2027-04-01" });
    });
  });

  it("card sem subcolecao e sem lancamento (de vazio) pede normalmente: de_subcolecao_* e de_semana NULL", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k, { card: k.cardV2 });
      expect(await pedidoDe(c, id)).toMatchObject({ de_colecao_id: k.colecao, de_subcolecao_id: null, de_subcolecao_nome: null, de_semana: null });
    });
  });

  it("subcolecao do card so em texto (sem linha em colecao_subcolecoes): de_subcolecao_id NULL e o texto guardado; o pedido segue pendente e aprova", async () => {
    await cena(async (c, k) => {
      await prepara(c, () => c.query(`UPDATE public.modelos SET subcolecao = 'ZZ sem linha' WHERE id = $1`, [k.card]));
      const id = await pedido(c, k.editor, k);
      expect(await pedidoDe(c, id)).toMatchObject({ de_subcolecao_id: null, de_subcolecao_nome: "ZZ sem linha" });
      expect(await decidir(c, k.aprova, id, true)).toMatchObject({ ok: true });
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "B", semana: "2" });
    });
  });

  it("pedir sem motivo grava motivo NULL (motivo so de espacos tambem; a 980000 o torna obrigatorio: P0001 mural_troca_motivo_obrigatorio); motivo com 600 letras e cortado em 500", async () => {
    await cena(async (c, k) => {
      if (await viva980(c)) {
        for (const m of [null, "", "   "]) expect(erro(await pedir(c, k.editor, k, { motivo: m })), String(m)).toEqual({ code: "P0001", msg: "mural_troca_motivo_obrigatorio" });
        expect(await nPedidos(c)).toBe(0);
      } else {
        const a = await pedido(c, k.editor, k, { motivo: null });
        expect((await pedidoDe(c, a)).motivo).toBeNull();
        await cancelar(c, k.editor, a);
        const b = await pedido(c, k.editor, k, { motivo: "   " });
        expect((await pedidoDe(c, b)).motivo).toBeNull();
        await cancelar(c, k.editor, b);
      }
      const d = await pedido(c, k.editor, k, { motivo: `  ${"x".repeat(600)}  ` });
      expect((await pedidoDe(c, d)).motivo).toBe("x".repeat(500));
    });
  });

  it("1 pendente por card: o 2o pedido = mural_troca_pendente_existe; depois de decidido ou cancelado, pode pedir de novo; outro card nao e afetado", async () => {
    await cena(async (c, k) => {
      const p1 = await pedido(c, k.editor, k);
      expect(erro(await pedir(c, k.editor, k, { sub: k.subA, semana: "2" }))).toEqual({ code: "P0001", msg: "mural_troca_pendente_existe" });
      expect(erro(await pedir(c, k.editor2, k))).toEqual({ code: "P0001", msg: "mural_troca_pendente_existe" });
      expect(await nPedidos(c, "modelo_id = $1", [k.card])).toBe(1);
      expect(await pedido(c, k.editor, k, { card: k.cardV2 })).toBeTruthy(); // outro card
      sucesso(await decidir(c, k.aprova, p1, false, "agora nao"));
      const p2 = await pedido(c, k.editor, k);
      expect(p2).not.toBe(p1);
      sucesso(await cancelar(c, k.editor, p2));
      expect(await pedido(c, k.editor, k)).toBeTruthy();
      expect(await nPedidos(c, "modelo_id = $1 AND status = 'pendente'", [k.card])).toBe(1);
    });
  });

  it("o gatilho trg_mural_pedido_unico tambem vale para INSERT direto (sem JWT) de um 2o pendente do mesmo card", async () => {
    await cena(async (c, k) => {
      await pedido(c, k.editor, k);
      let code = "", msg = "";
      // o SAVEPOINT fica DENTRO do semJwt: o erro aborta a txn e a limpeza do semJwt (RESET) so roda depois do ROLLBACK TO
      await semJwt(c, async () => {
        await c.query("SAVEPOINT dup");
        try {
          await c.query(`INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, status) VALUES ($1, $2, 'pendente')`, [T, k.card]);
        } catch (e) {
          code = String((e as { code?: string }).code);
          msg = String((e as Error).message);
        }
        await c.query("ROLLBACK TO SAVEPOINT dup");
      });
      expect({ code, msg }).toEqual({ code: "P0001", msg: "mural_troca_pendente_existe" });
      // decidido nao conta: 1 pendente + varios decididos do mesmo card e normal
      await semJwt(c, () => c.query(`INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, status) VALUES ($1, $2, 'recusado')`, [T, k.card]));
      expect(await nPedidos(c, "modelo_id = $1", [k.card])).toBe(2);
    });
  });
});

// ───────────────────────────────────────────── cancelar ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): pedidos de troca — cancelar", () => {
  it("quem pediu cancela o proprio pedido: status cancelado, quem e quando; o card nao muda", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      sucesso(await cancelar(c, k.editor, id));
      expect(await pedidoDe(c, id)).toMatchObject({ status: "cancelado", decidido_por: k.editor, decidido_por_nome: "Mural editor", motivo_decisao: null });
      expect((await pedidoDe(c, id)).decidido_em).toBeTruthy();
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "A", semana: "1" });
    });
  });

  it("o admin da loja cancela o pedido de outra pessoa", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      sucesso(await cancelar(c, k.admin, id));
      expect(await pedidoDe(c, id)).toMatchObject({ status: "cancelado", decidido_por: k.admin });
    });
  });

  it("OUTRO editor (nao admin) = 42501 mural_sem_permissao_autor e o pedido fica pendente", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      expect(erro(await cancelar(c, k.editor2, id))).toEqual({ code: "42501", msg: "mural_sem_permissao_autor" });
      expect((await pedidoDe(c, id)).status).toBe("pendente");
    });
  });

  it("quem tem so a secao de aprovar NAO cancela (a RPC exige editar o Planejamento); quem edita e aprova mas NAO e o autor tambem nao", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      const e1 = erro(await cancelar(c, k.aprova, id));
      expect(e1.code).toBe("42501");
      expect(e1.msg).toContain("sem_permissao_pagina");
      expect(erro(await cancelar(c, k.editaAprova, id))).toEqual({ code: "42501", msg: "mural_sem_permissao_autor" });
      expect((await pedidoDe(c, id)).status).toBe("pendente");
    });
  });

  it("o leitor recebe sem_permissao_pagina; sem login = 42501 Nao autenticado; modulo Criacao desligado = modulo_desligado", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      expect(erro(await cancelar(c, k.leitor, id)).msg).toContain("sem_permissao_pagina");
      expect(erro(await cancelar(c, null, id)).msg).toContain("Nao autenticado");
      await modulo(c, "criacao", false);
      expect(erro(await cancelar(c, k.editor, id)).msg).toContain("modulo_desligado: criacao");
      expect((await pedidoDe(c, id)).status).toBe("pendente");
    });
  });

  it("so pendente cancela: ja aprovado, recusado ou cancelado = P0001 mural_troca_ja_decidida (nada muda)", async () => {
    await cena(async (c, k) => {
      const a = await pedido(c, k.editor, k);
      sucesso(await decidir(c, k.aprova, a, true));
      expect(erro(await cancelar(c, k.editor, a))).toEqual({ code: "P0001", msg: "mural_troca_ja_decidida" });
      expect((await pedidoDe(c, a)).status).toBe("aprovado");
      const r = await pedido(c, k.editor, k, { sub: k.subA, semana: "2" });
      sucesso(await decidir(c, k.aprova, r, false, "nao"));
      expect(erro(await cancelar(c, k.admin, r)).msg).toBe("mural_troca_ja_decidida");
      const x = await pedido(c, k.editor, k, { sub: k.subA, semana: "1" });
      sucesso(await cancelar(c, k.editor, x));
      expect(erro(await cancelar(c, k.editor, x)).msg).toBe("mural_troca_ja_decidida");
    });
  });

  it("cancelar e decidir pedido que nao existe (ou de outra loja) = P0002 nao_encontrado: mural_pedido (o mesmo erro, sem oraculo)", async () => {
    await cena(async (c, k) => {
      const inexistente = "0b0b0b0b-0000-4000-8000-0000009499ff";
      const id = await pedido(c, k.editor, k);
      for (const [rotulo, r] of [
        ["cancelar inexistente", await cancelar(c, k.editor, inexistente)],
        ["cancelar de outra loja", await cancelar(c, k.outraLoja, id)],
        ["decidir inexistente", await decidir(c, k.aprova, inexistente, true)],
        ["decidir de outra loja", await decidir(c, k.outraLoja, id, true)],
        ["recusar de outra loja", await decidir(c, k.outraLoja, id, false, "x")],
      ] as const) {
        expect(erro(r), rotulo).toEqual({ code: "P0002", msg: "nao_encontrado: mural_pedido" });
      }
      expect((await pedidoDe(c, id)).status).toBe("pendente");
    });
  });
});

// ───────────────────────────────────────────── decidir: permissao ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): pedidos de troca — decidir (permissao)", () => {
  it("decidir: sem a secao aprovar_troca_lancamento = 42501, mesmo editando o Planejamento (aprovar e recusar); o pedido e o card ficam", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      for (const aprovar of [true, false]) {
        const e = erro(await decidir(c, k.editor, id, aprovar, "x"));
        expect(e.code).toBe("42501");
        expect(e.msg).toContain("sem_permissao_pagina");
        expect(e.msg).toContain("aprovar_troca_lancamento"); // a opcao que falta (a antiga no 68o, a do Mural depois da 992000)
      }
      // o leitor e a outra editora (sem a secao) tambem nao
      for (const u of [k.leitor, k.editor2]) expect(erro(await decidir(c, u, id, true)).code).toBe("42501");
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "A", semana: "1" });
    });
  });

  it("decidir: quem so tem a secao (sem editar a pagina) aprova e recusa; o admin da loja tambem", async () => {
    await cena(async (c, k) => {
      const a = await pedido(c, k.editor, k);
      expect(sucesso<any>(await decidir(c, k.aprova, a, true))).toMatchObject({ status: "aprovado" });
      expect(await pedidoDe(c, a)).toMatchObject({ status: "aprovado", decidido_por: k.aprova, decidido_por_nome: "Mural aprova" });
      const b = await pedido(c, k.editor, k, { sub: k.subA, semana: "2" });
      expect(sucesso<any>(await decidir(c, k.admin, b, false, "nao agora"))).toEqual({ status: "recusado", aviso: null });
      expect(await pedidoDe(c, b)).toMatchObject({ status: "recusado", decidido_por: k.admin, motivo_decisao: "nao agora" });
    });
  });

  it("decidir: sem login = 42501 Nao autenticado; modulo Criacao desligado = modulo_desligado (antes da checagem da secao)", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      expect(erro(await decidir(c, null, id, true)).msg).toContain("Nao autenticado");
      await modulo(c, "criacao", false);
      expect(erro(await decidir(c, k.aprova, id, true)).msg).toContain("modulo_desligado: criacao");
    });
  });

  it("quem pediu aprova o proprio pedido e a Auditoria marca mesma_pessoa = true; outra pessoa = false", async () => {
    await cena(async (c, k) => {
      const a = await pedido(c, k.editaAprova, k);
      sucesso(await decidir(c, k.editaAprova, a, true));
      const lA = (await auditoria(c, k.card)).find((r) => r.descricao === "Troca de lancamento aprovada");
      expect(lA.dados).toMatchObject({ mesma_pessoa: true, pedido_por_nome: "Mural editaAprova", decidido_por_nome: "Mural editaAprova" });
      const b = await pedido(c, k.editor, k, { sub: k.subA, semana: "2" });
      sucesso(await decidir(c, k.editaAprova, b, true));
      const lB = (await auditoria(c, k.card)).filter((r) => r.descricao === "Troca de lancamento aprovada").pop();
      expect(lB.dados).toMatchObject({ mesma_pessoa: false, pedido_por_nome: "Mural editor", decidido_por_nome: "Mural editaAprova" });
    });
  });

  it("recusar exige motivo (P0001 mural_troca_motivo_obrigatorio, tambem so de espacos); o card nao muda; recusar com motivo grava o motivo", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      for (const m of [null, "", "   "]) expect(erro(await decidir(c, k.aprova, id, false, m))).toEqual({ code: "P0001", msg: "mural_troca_motivo_obrigatorio" });
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      sucesso(await decidir(c, k.aprova, id, false, `  ${"y".repeat(600)} `));
      expect(await pedidoDe(c, id)).toMatchObject({ status: "recusado", motivo_decisao: "y".repeat(500), decidido_por: k.aprova });
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "A", semana: "1", data_lancamento: "2027-02-18" });
    });
  });

  it("aprovar nao exige motivo (e guarda o motivo da decisao se vier); decidir de novo = mural_troca_ja_decidida", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      sucesso(await decidir(c, k.aprova, id, true, "ok, pode"));
      expect(await pedidoDe(c, id)).toMatchObject({ status: "aprovado", motivo_decisao: "ok, pode" });
      expect(erro(await decidir(c, k.aprova, id, true)).msg).toBe("mural_troca_ja_decidida");
      expect(erro(await decidir(c, k.aprova, id, false, "tarde")).msg).toBe("mural_troca_ja_decidida");
      expect((await pedidoDe(c, id)).status).toBe("aprovado");
    });
  });

  it("_aprovar nulo nunca aprova (cai em recusar: exige motivo)", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      expect(erro(await chama(c, k.aprova, `SELECT public.mural_decidir_troca($1::uuid, NULL, NULL)`, [id])).msg).toBe("mural_troca_motivo_obrigatorio");
      expect((await pedidoDe(c, id)).status).toBe("pendente");
    });
  });
});

// ───────────────────────────────────────────── decidir: aprovar ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): pedidos de troca — aprovar move o card", () => {
  it("aprovar move o card e troca a data pela do destino (sub A / lancamento 1 -> sub B / lancamento 2 = 2027-03-04)", async () => {
    await cena(async (c, k) => {
      await prepara(c, () => c.query(`UPDATE public.colecao_subcolecoes SET datas_semanas = '{"2": "2027-03-04"}'::jsonb WHERE id = $1`, [k.subB]));
      const id = await pedido(c, k.editor, k);
      const r = sucesso<any>(await decidir(c, k.aprova, id, true));
      expect(r).toEqual({ status: "aprovado", aviso: null });
      expect(await cardDe(c, k.card)).toMatchObject({ colecao_id: k.colecao, colecao: expect.stringMatching(/^MURAL PV /), subcolecao: "B", semana: "2", data_lancamento: "2027-03-04" });
      expect(await pedidoDe(c, id)).toMatchObject({ status: "aprovado", decidido_por: k.aprova, decidido_por_nome: "Mural aprova" });
      expect((await pedidoDe(c, id)).decidido_em).toBeTruthy();
    });
  });

  it("subcolecao sem data propria do lancamento usa a data da subcolecao (B = 2027-05-05)", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      expect(sucesso<any>(await decidir(c, k.aprova, id, true)).aviso).toBeNull();
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "B", semana: "2", data_lancamento: "2027-05-05" });
    });
  });

  it("aprovar para outra colecao grava colecao_id e o nome; mes e ano so se estavam vazios", async () => {
    await cena(async (c, k) => {
      const { mes, ano, mes2, ano2 } = await prepara(c, async () => {
        const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
        const ordem = (await um<{ o: number }>(c, `SELECT coalesce(max(ordem), 0)::int + 1 AS o FROM public.meses WHERE tenant_id = $1`, [T])).o;
        const mes = await id(`INSERT INTO public.meses (tenant_id, mes, ordem) VALUES ($1, 'MURAL mes 1', $2) RETURNING id`, [T, ordem]);
        const mes2 = await id(`INSERT INTO public.meses (tenant_id, mes, ordem) VALUES ($1, 'MURAL mes 2', $2) RETURNING id`, [T, ordem + 1]);
        const ano = await id(`INSERT INTO public.anos (tenant_id, ano) VALUES ($1, 'MURAL a1') RETURNING id`, [T]);
        const ano2 = await id(`INSERT INTO public.anos (tenant_id, ano) VALUES ($1, 'MURAL a2') RETURNING id`, [T]);
        await c.query(`UPDATE public.colecoes SET mes_id = $2, ano_id = $3 WHERE id = $1`, [k.colecaoOutra, mes, ano]);
        // o cardV2 JA tem mes e ano proprios; o card nao tem
        await c.query(`UPDATE public.modelos SET mes_id = $2, ano_id = $3, subcolecao = 'A', semana = '1' WHERE id = $1`, [k.cardV2, mes2, ano2]);
        return { mes, ano, mes2, ano2 };
      });
      const a = await pedido(c, k.editor, k, { colecao: k.colecaoOutra, sub: k.subOutra, semana: "1" });
      const b = await pedido(c, k.editor, k, { card: k.cardV2, colecao: k.colecaoOutra, sub: k.subOutra, semana: "1" });
      sucesso(await decidir(c, k.aprova, a, true));
      sucesso(await decidir(c, k.aprova, b, true));
      const nome = (await um<{ nome: string }>(c, `SELECT nome FROM public.colecoes WHERE id = $1`, [k.colecaoOutra])).nome;
      expect(await cardDe(c, k.card)).toMatchObject({ colecao_id: k.colecaoOutra, colecao: nome, subcolecao: "X", semana: "1", mes_id: mes, ano_id: ano });
      expect(await cardDe(c, k.cardV2)).toMatchObject({ colecao_id: k.colecaoOutra, colecao: nome, mes_id: mes2, ano_id: ano2 });
    });
  });

  it("destino sem data: mantem a data do card e devolve aviso sem_data_no_destino", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k, { colecao: k.colecaoOutra, sub: k.subOutra, semana: "1" });
      expect(sucesso<any>(await decidir(c, k.aprova, id, true))).toEqual({ status: "aprovado", aviso: "sem_data_no_destino" });
      expect(await cardDe(c, k.card)).toMatchObject({ colecao_id: k.colecaoOutra, subcolecao: "X", semana: "1", data_lancamento: "2027-02-18" });
    });
  });

  it("destino em colecao de orcamento sem subcolecao: subcolecao NULL e data de colecao_semanas", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k, { colecao: k.colecaoOrc, sub: null, semana: "1" });
      expect(sucesso<any>(await decidir(c, k.aprova, id, true))).toEqual({ status: "aprovado", aviso: null });
      expect(await cardDe(c, k.card)).toMatchObject({ colecao_id: k.colecaoOrc, subcolecao: null, semana: "1", data_lancamento: "2027-04-01" });
    });
  });

  it.each([
    ["produtos_acabados", "revenda"],
    ["produtos_importados", "importado"],
  ] as const)("card comprado (%s): o produto espelho recebe colecao_id, subcolecao e semana do destino; o card tambem", async (tabela, origem) => {
    await cena(async (c, k) => {
      const { modelo, produto } = await prepara(c, async () => {
        const modelo = (
          await um<{ id: string }>(
            c,
            `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao, subcolecao, semana) VALUES ($1, $2, $3, $4, 1, 'A', '1') RETURNING id`,
            [T, `MURAL comprado ${origem}`, origem, k.colecao],
          )
        ).id;
        await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [modelo]);
        const produto = (
          await um<{ id: string }>(
            c,
            `INSERT INTO public.${tabela} (tenant_id, modelo_id, nome, colecao_id, subcolecao, semana) VALUES ($1, $2, 'Produto espelho', $3, 'A', '1') RETURNING id`,
            [T, modelo, k.colecao],
          )
        ).id;
        return { modelo, produto };
      });
      const id = await pedido(c, k.editor, k, { card: modelo, colecao: k.colecaoOutra, sub: k.subOutra, semana: "1" });
      sucesso(await decidir(c, k.aprova, id, true));
      expect(await um(c, `SELECT colecao_id, subcolecao, semana FROM public.${tabela} WHERE id = $1`, [produto])).toEqual({ colecao_id: k.colecaoOutra, subcolecao: "X", semana: "1" });
      expect(await cardDe(c, modelo)).toMatchObject({ colecao_id: k.colecaoOutra, subcolecao: "X", semana: "1" });
    });
  });

  it("card interno nao toca produto: um produto ligado ao card interno fica como estava", async () => {
    await cena(async (c, k) => {
      const produto = await prepara(c, async () =>
        (await um<{ id: string }>(c, `INSERT INTO public.produtos_acabados (tenant_id, modelo_id, nome, colecao_id, subcolecao, semana) VALUES ($1, $2, 'Intruso', $3, 'Q', '9') RETURNING id`, [T, k.card, k.colecao])).id,
      );
      const id = await pedido(c, k.editor, k);
      sucesso(await decidir(c, k.aprova, id, true));
      expect(await um(c, `SELECT colecao_id, subcolecao, semana FROM public.produtos_acabados WHERE id = $1`, [produto])).toEqual({ colecao_id: k.colecao, subcolecao: "Q", semana: "9" });
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "B", semana: "2" });
    });
  });

  it("se um gatilho do produto recusar, a aprovacao inteira e desfeita (o pedido segue pendente, o card nao muda) e a recusa sobe", async () => {
    await cena(async (c, k) => {
      const modelo = await prepara(c, async () => {
        const m = (
          await um<{ id: string }>(
            c,
            `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao, subcolecao, semana) VALUES ($1, 'MURAL comprado recusa', 'revenda', $2, 1, 'A', '1') RETURNING id`,
            [T, k.colecao],
          )
        ).id;
        await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [m]);
        await c.query(`INSERT INTO public.produtos_acabados (tenant_id, modelo_id, nome, colecao_id, subcolecao, semana) VALUES ($1, $2, 'Produto que recusa', $3, 'A', '1')`, [T, m, k.colecao]);
        await c.query(
          `CREATE FUNCTION public.zz_teste_produto_recusa() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'produto_recusou' USING ERRCODE = 'P0001'; END $f$`,
        );
        await c.query(`CREATE TRIGGER zz_teste_produto_recusa BEFORE UPDATE ON public.produtos_acabados FOR EACH ROW EXECUTE FUNCTION public.zz_teste_produto_recusa()`);
        return m;
      });
      const id = await pedido(c, k.editor, k, { card: modelo });
      expect(erro(await decidir(c, k.aprova, id, true))).toEqual({ code: "P0001", msg: "produto_recusou" });
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      expect(await cardDe(c, modelo)).toMatchObject({ colecao_id: k.colecao, subcolecao: "A", semana: "1" });
    });
  });

  it("aprovar reenfileira o kanban e sobe o rev do card", async () => {
    await cena(async (c, k) => {
      await prepara(c, async () => {
        await c.query(`UPDATE public.tenant_config SET kanban_automatico = true WHERE tenant_id = $1`, [T]);
        await c.query(`UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1`, [k.card]);
        await c.query(`DELETE FROM public.kanban_recalculo_fila WHERE modelo_id = $1`, [k.card]);
      });
      const id = await pedido(c, k.editor, k);
      expect(await um(c, `SELECT count(*)::int AS n FROM public.kanban_recalculo_fila WHERE modelo_id = $1`, [k.card])).toEqual({ n: 0 }); // so pedir nao mexe no card
      const antes = (await cardDe(c, k.card)).rev as number;
      sucesso(await decidir(c, k.aprova, id, true));
      expect(await um(c, `SELECT count(*)::int AS n FROM public.kanban_recalculo_fila WHERE modelo_id = $1`, [k.card])).toEqual({ n: 1 });
      expect((await cardDe(c, k.card)).rev as number).toBeGreaterThan(antes);
    });
  });

  it("aprovar recusa se o card foi lacrado, lancado ou entrou na Integracao depois do pedido (o pedido segue pendente e o card nao muda; 980000: o lacrado nao recusa)", async () => {
    for (const [nome, prep, codigo] of [
      ["lacrado", (c: Client, k: K) => c.query(`UPDATE public.modelos SET lacrado = true WHERE id = $1`, [k.card]), "mural_troca_lacrado"],
      ["lancado", (c: Client, k: K) => c.query(`UPDATE public.modelos SET lancado = true WHERE id = $1`, [k.card]), "mural_troca_lancado"],
      ["integravel", (c: Client, k: K) => c.query(`INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado) VALUES ($1, $2, 'integravel')`, [T, k.card]), "mural_troca_integracao"],
      ["integrado", (c: Client, k: K) => c.query(`INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado) VALUES ($1, $2, 'integrado')`, [T, k.card]), "mural_troca_integracao"],
    ] as const) {
      await cena(async (c, k) => {
        const id = await pedido(c, k.editor, k);
        await prepara(c, () => prep(c, k));
        if (nome === "lacrado" && (await viva980(c))) {
          expect(sucesso<any>(await decidir(c, k.aprova, id, true)).status).toBe("aprovado"); // 980000: peca lacrada aprova normalmente
          return;
        }
        expect(erro(await decidir(c, k.aprova, id, true)), nome).toEqual({ code: "P0001", msg: codigo });
        expect((await pedidoDe(c, id)).status, nome).toBe("pendente");
        expect(await cardDe(c, k.card), nome).toMatchObject({ subcolecao: "A", semana: "1", data_lancamento: "2027-02-18" });
        // recusar continua possivel: nao mexe no card
        expect(sucesso<any>(await decidir(c, k.aprova, id, false, "travado")).status).toBe("recusado");
      });
    }
  });
});

// ───────────────────────────────────────────── o card mudou por outro caminho (gatilho do pedido velho) ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): pedidos de troca — o card mudou por outro caminho", () => {
  it.each([
    ["semana", `UPDATE public.modelos SET semana = '3' WHERE id = $1`],
    ["subcolecao", `UPDATE public.modelos SET subcolecao = 'B' WHERE id = $1`],
    ["colecao_id", `UPDATE public.modelos SET colecao_id = (SELECT colecao_id FROM public.modelos WHERE nome LIKE 'MURAL card v2 outra%' LIMIT 1) WHERE id = $1`],
  ])("card mudou pelo Sheet (UPDATE direto de %s): o pedido pendente vira cancelado com o motivo e a Auditoria registra", async (_campo, sql) => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      sucesso(await chama(c, k.editor, sql, [k.card]));
      expect(await pedidoDe(c, id)).toMatchObject({ status: "cancelado", motivo_decisao: "o card mudou por outro caminho", decidido_por: null });
      expect((await pedidoDe(c, id)).decidido_em).toBeTruthy();
      const l = (await auditoria(c, k.card)).filter((r) => String(r.descricao).startsWith("Pedido de troca de lancamento cancelado"));
      expect(l).toHaveLength(1);
      expect(l[0]).toMatchObject({ entidade: "Mural", modelo_id: k.card, user_id: k.editor });
      // e a aprovacao depois e recusada como ja decidida
      expect(erro(await decidir(c, k.aprova, id, true)).msg).toBe("mural_troca_ja_decidida");
      expect(await pedido(c, k.editor, k)).toBeTruthy(); // livre para pedir de novo
    });
  });

  it("UPDATE sem mudar a colecao, a subcolecao nem o lancamento (o Salvar do Sheet que regrava o card) NAO cancela; mudar so o nome tambem nao", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      sucesso(await chama(c, k.editor, `UPDATE public.modelos SET colecao_id = colecao_id, subcolecao = subcolecao, semana = semana, nome = nome || ' (v)' WHERE id = $1`, [k.card]));
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      sucesso(await decidir(c, k.aprova, id, true));
      expect((await pedidoDe(c, id)).status).toBe("aprovado");
    });
  });

  it("lancamento vazio vs NULL no card nao e mudanca: '' e NULL contam como o mesmo 'de' (o gatilho e a aprovacao usam o MESMO predicado)", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k, { card: k.cardV2 }); // cardV2: sem subcolecao e sem lancamento (NULL)
      sucesso(await chama(c, k.editor, `UPDATE public.modelos SET semana = '', subcolecao = '  ' WHERE id = $1`, [k.cardV2]));
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      sucesso(await decidir(c, k.aprova, id, true));
      expect(await cardDe(c, k.cardV2)).toMatchObject({ subcolecao: "B", semana: "2" });
    });
  });

  it("pedido decidido nao e cancelado pelo gatilho do pedido velho: nem o proprio UPDATE da aprovacao, nem uma mudanca do card depois", async () => {
    await cena(async (c, k) => {
      const a = await pedido(c, k.editor, k);
      sucesso(await decidir(c, k.aprova, a, true)); // o UPDATE do card pela aprovacao muda colecao/subcolecao/semana e NAO toca o pedido
      expect(await pedidoDe(c, a)).toMatchObject({ status: "aprovado", motivo_decisao: null, decidido_por: k.aprova });
      sucesso(await chama(c, k.editor, `UPDATE public.modelos SET semana = '5' WHERE id = $1`, [k.card]));
      expect((await pedidoDe(c, a)).status).toBe("aprovado");
      const r = await pedido(c, k.editor, k, { sub: k.subA, semana: "1" });
      sucesso(await decidir(c, k.aprova, r, false, "nao"));
      sucesso(await chama(c, k.editor, `UPDATE public.modelos SET semana = '6' WHERE id = $1`, [k.card]));
      expect(await pedidoDe(c, r)).toMatchObject({ status: "recusado", motivo_decisao: "nao" });
      expect(await nPedidos(c, "status = 'cancelado'")).toBe(0);
    });
  });

  it("renomear a subcolecao de origem no OTB NAO cancela o pedido e atualiza de_subcolecao_nome; aprovar funciona", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      expect((await pedidoDe(c, id)).de_subcolecao_nome).toBe("A");
      await prepara(c, () => c.query(`UPDATE public.colecao_subcolecoes SET nome = 'A2' WHERE id = $1`, [k.subA])); // fn_sync_modelo_subcolecao renomeia o texto do card
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "A2" });
      expect(await pedidoDe(c, id)).toMatchObject({ status: "pendente", de_subcolecao_id: k.subA, de_subcolecao_nome: "A2" });
      sucesso(await decidir(c, k.aprova, id, true));
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "B", semana: "2" });
    });
  });

  it("de_subcolecao_nome so e gravado quando muda: um UPDATE do card que nao troca o 'de' nao reescreve o pedido", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      const antes = await um(c, `SELECT xmin::text AS x FROM public.mural_pedidos_troca WHERE id = $1`, [id]);
      sucesso(await chama(c, k.editor, `UPDATE public.modelos SET subcolecao = subcolecao, semana = '1' WHERE id = $1`, [k.card]));
      expect(await um(c, `SELECT xmin::text AS x FROM public.mural_pedidos_troca WHERE id = $1`, [id])).toEqual(antes);
    });
  });

  it("apagar a subcolecao de ORIGEM nao cancela o pedido (o texto guardado segue valendo) e aprovar funciona", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      await prepara(c, () => c.query(`DELETE FROM public.colecao_subcolecoes WHERE id = $1`, [k.subA]));
      expect(await pedidoDe(c, id)).toMatchObject({ status: "pendente", de_subcolecao_id: null, de_subcolecao_nome: "A" });
      sucesso(await decidir(c, k.aprova, id, true));
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "B", semana: "2" });
    });
  });

  it("renomear a subcolecao de destino: a aprovacao grava o nome novo no card", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      await prepara(c, () => c.query(`UPDATE public.colecao_subcolecoes SET nome = 'B2' WHERE id = $1`, [k.subB]));
      sucesso(await decidir(c, k.aprova, id, true));
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "B2", semana: "2" });
      expect((await pedidoDe(c, id)).para_subcolecao_nome).toBe("B"); // o retrato do momento do pedido nao muda
    });
  });

  it("apagar a subcolecao de destino: a aprovacao = mural_troca_destino_invalido e o card nao muda (o pedido segue pendente e pode ser recusado)", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      await prepara(c, () => c.query(`DELETE FROM public.colecao_subcolecoes WHERE id = $1`, [k.subB]));
      expect(await pedidoDe(c, id)).toMatchObject({ status: "pendente", para_subcolecao_id: null, para_subcolecao_nome: "B" });
      expect(erro(await decidir(c, k.aprova, id, true))).toEqual({ code: "P0001", msg: "mural_troca_destino_invalido" });
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "A", semana: "1", data_lancamento: "2027-02-18" });
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      sucesso(await decidir(c, k.aprova, id, false, "destino sumiu"));
    });
  });

  it("apagar a colecao de destino: a aprovacao = mural_troca_destino_invalido e o card nao muda", async () => {
    await cena(async (c, k) => {
      const vazia = await prepara(c, async () => (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, 'MURAL vazia', 'orcamento') RETURNING id`, [T])).id);
      const id = await pedido(c, k.editor, k, { colecao: vazia, sub: null, semana: "4" });
      await prepara(c, () => c.query(`DELETE FROM public.colecoes WHERE id = $1`, [vazia]));
      expect(await pedidoDe(c, id)).toMatchObject({ status: "pendente", para_colecao_id: null, para_subcolecao_id: null });
      expect(erro(await decidir(c, k.aprova, id, true)).msg).toBe("mural_troca_destino_invalido");
      expect(await cardDe(c, k.card)).toMatchObject({ colecao_id: k.colecao, subcolecao: "A", semana: "1" });
    });
  });

  it("card mudou sem o gatilho (gatilho desligado): a aprovacao confere o 'de' e recusa com mural_troca_card_mudou", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      await prepara(c, async () => {
        await c.query(`ALTER TABLE public.modelos DISABLE TRIGGER trg_mural_pedido_velho`);
        await c.query(`UPDATE public.modelos SET semana = '9' WHERE id = $1`, [k.card]);
        await c.query(`ALTER TABLE public.modelos ENABLE TRIGGER trg_mural_pedido_velho`);
      });
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      expect(erro(await decidir(c, k.aprova, id, true))).toEqual({ code: "P0001", msg: "mural_troca_card_mudou" });
      expect(await cardDe(c, k.card)).toMatchObject({ semana: "9", subcolecao: "A" });
      expect((await pedidoDe(c, id)).status).toBe("pendente");
    });
  });
});

// ───────────────────────────────────────────── Auditoria ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): pedidos de troca — Auditoria (entidade Mural, no historico do card)", () => {
  it("Auditoria: pedido, decisao e cancelamento com autor, de e para (e o motivo)", async () => {
    await cena(async (c, k) => {
      const a = await pedido(c, k.editor, k, { motivo: "campanha" });
      sucesso(await cancelar(c, k.admin, a));
      const b = await pedido(c, k.editor, k);
      sucesso(await decidir(c, k.aprova, b, true));
      const rows = await auditoria(c, k.card);
      const por = (d: string) => rows.filter((r) => r.descricao === d);
      expect(rows.every((r) => r.entidade === "Mural" && r.tabela === "mural_pedidos_troca" && r.modelo_id === k.card && r.tenant_id === T && r.verbo === "editou")).toBe(true);
      const pedidoLinha = por("Pedido de troca de lancamento");
      expect(pedidoLinha).toHaveLength(2);
      expect(pedidoLinha[0]).toMatchObject({ user_id: k.editor });
      expect(pedidoLinha[0].dados).toEqual({
        de: { "Coleção": expect.stringMatching(/^MURAL PV /), "Subcoleção": "A", "Lançamento": "1" },
        para: { "Coleção": expect.stringMatching(/^MURAL PV /), "Subcoleção": "B", "Lançamento": "2" },
        motivo: "campanha",
      });
      expect(por("Pedido de troca de lancamento cancelado")).toHaveLength(1);
      expect(por("Pedido de troca de lancamento cancelado")[0]).toMatchObject({ user_id: k.admin });
      expect(por("Pedido de troca de lancamento cancelado")[0].dados).toMatchObject({ pedido_por_nome: "Mural editor", decidido_por_nome: "Mural admin" });
      const aprovada = por("Troca de lancamento aprovada");
      expect(aprovada).toHaveLength(1);
      expect(aprovada[0]).toMatchObject({ user_id: k.aprova });
      expect(aprovada[0].dados).toMatchObject({
        de: { "Subcoleção": "A", "Lançamento": "1" }, para: { "Subcoleção": "B", "Lançamento": "2" },
        pedido_por_nome: "Mural editor", decidido_por_nome: "Mural aprova", mesma_pessoa: false,
      });
    });
  });

  it("recusa tambem deixa o registro, com o motivo da decisao; a mudanca de campos do card (gatilho do modelo) aparece junto no historico do card", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      sucesso(await decidir(c, k.aprova, id, false, "fora do mix"));
      const l = (await auditoria(c, k.card)).find((r) => r.descricao === "Troca de lancamento recusada");
      expect(l).toMatchObject({ user_id: k.aprova });
      expect(l.dados).toMatchObject({ motivo_decisao: "fora do mix", mesma_pessoa: false, decidido_por_nome: "Mural aprova" });
      const id2 = await pedido(c, k.editor, k);
      sucesso(await decidir(c, k.aprova, id2, true));
      const campos = (await c.query(`SELECT count(*)::int AS n FROM public.audit_log WHERE tabela = 'modelos' AND registro_id = $1 AND user_id = $2`, [k.card, k.aprova])).rows[0].n;
      expect(campos).toBeGreaterThan(0); // o fn_audit do card registra o de->para dos campos que a aprovacao mexeu
    });
  });
});

// ───────────────────────────────────────────── privilegios ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): pedidos de troca — privilegios", () => {
  it("os 3 _core e as 2 funcoes de gatilho: sem EXECUTE para PUBLIC, anon e authenticated; DEFINER com search_path=public", async () => {
    await cena(async (c) => {
      for (const sig of [...Object.values(CORES), ...Object.values(GATILHOS)]) {
        const r = await um(
          c,
          `SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [sig],
        );
        expect(r, sig).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: false, pub: false });
      }
    });
  });

  it("as 3 RPCs: authenticated e service_role executam; anon e PUBLIC nao; DEFINER com search_path=public", async () => {
    await cena(async (c) => {
      for (const sig of Object.values(SIG)) {
        const r = await um(
          c,
          `SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', p.oid, 'EXECUTE') AS srv, EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [sig],
        );
        expect(r, sig).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: true, srv: true, pub: false });
      }
    });
  });

  it("o anon chamando a RPC = 42501 permission denied; authenticated chamando o _core = 42501", async () => {
    await cena(async (c, k) => {
      await c.query("SAVEPOINT anon_rpc");
      await c.query("SET LOCAL ROLE anon");
      let code = "";
      try {
        await c.query(`SELECT public.mural_pedir_troca($1::uuid, $2::uuid, NULL, '2', NULL)`, [k.card, k.colecao]);
      } catch (e) {
        code = String((e as { code?: string }).code);
      }
      await c.query("ROLLBACK TO SAVEPOINT anon_rpc");
      await c.query("RESET ROLE");
      expect(code).toBe("42501");
      expect(erro(await chama(c, k.editor, `SELECT public._mural_pedir_troca_core($1::uuid, $2::uuid, NULL, '2', NULL)`, [k.card, k.colecao])).code).toBe("42501");
      const id = await pedido(c, k.editor, k);
      expect(erro(await chama(c, k.admin, `SELECT public._mural_cancelar_troca_core($1::uuid)`, [id])).code).toBe("42501");
      expect(erro(await chama(c, k.admin, `SELECT public._mural_decidir_troca_core($1::uuid, true, NULL)`, [id])).code).toBe("42501");
      expect((await pedidoDe(c, id)).status).toBe("pendente");
    });
  });

  it("a tabela: authenticated so le (SELECT); INSERT/UPDATE/DELETE/TRUNCATE direto = 42501 (ninguem cancela, aprova nem edita por fora das RPCs); anon nem le; RLS ligada; publicada; 1 policy permissiva", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      for (const sql of [
        `INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id) VALUES ('${T}', '${k.cardV2}')`,
        `UPDATE public.mural_pedidos_troca SET status = 'cancelado' WHERE id = '${id}'`,
        `UPDATE public.mural_pedidos_troca SET status = 'aprovado', pedido_por = '${k.admin}' WHERE id = '${id}'`,
        `DELETE FROM public.mural_pedidos_troca WHERE id = '${id}'`,
        `TRUNCATE public.mural_pedidos_troca`,
      ]) {
        for (const u of [k.admin, k.editor, k.aprova]) expect(erro(await chama(c, u, sql)).code, `${u} ${sql}`).toBe("42501");
      }
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      await c.query("SAVEPOINT anon_le");
      await c.query("SET LOCAL ROLE anon");
      let anonErro = "";
      try {
        await c.query(`SELECT 1 FROM public.mural_pedidos_troca LIMIT 1`);
      } catch (e) {
        anonErro = String((e as { code?: string }).code);
      }
      await c.query("ROLLBACK TO SAVEPOINT anon_le");
      await c.query("RESET ROLE");
      expect(anonErro).toBe("42501");
      const p = await um(
        c,
        `SELECT has_table_privilege('authenticated','public.mural_pedidos_troca','SELECT') AS s,
                (has_table_privilege('authenticated','public.mural_pedidos_troca','INSERT') OR has_table_privilege('authenticated','public.mural_pedidos_troca','UPDATE')
                 OR has_table_privilege('authenticated','public.mural_pedidos_troca','DELETE') OR has_table_privilege('authenticated','public.mural_pedidos_troca','TRUNCATE')
                 OR has_table_privilege('authenticated','public.mural_pedidos_troca','REFERENCES') OR has_table_privilege('authenticated','public.mural_pedidos_troca','TRIGGER')) AS escreve,
                (has_table_privilege('anon','public.mural_pedidos_troca','SELECT') OR has_table_privilege('anon','public.mural_pedidos_troca','INSERT')) AS anon,
                (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.mural_pedidos_troca'::regclass) AS rls,
                (SELECT relreplident::text FROM pg_class WHERE oid = 'public.mural_pedidos_troca'::regclass) AS replident,
                EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_pedidos_troca') AS rt`,
      );
      expect(p).toEqual({ s: true, escreve: false, anon: false, rls: true, replident: "f", rt: true });
      const pol = (await c.query(`SELECT policyname, cmd, permissive FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca'`)).rows;
      expect(pol).toHaveLength(1);
      expect(pol[0]).toMatchObject({ cmd: "SELECT", permissive: "PERMISSIVE" });
    });
  });

  it("a tabela: sem fn_audit (as 3 acoes gravam por _audit_acao), 2 indices planos e o gatilho do 'so 1 pendente'; o gatilho do pedido velho esta em modelos (so nas 3 colunas)", async () => {
    await cena(async (c) => {
      expect(
        await um(c, `SELECT count(*)::int AS n FROM pg_trigger t WHERE t.tgrelid = 'public.mural_pedidos_troca'::regclass AND NOT t.tgisinternal AND t.tgfoid = 'public.fn_audit()'::regprocedure`),
      ).toEqual({ n: 0 });
      const gat = (await c.query(`SELECT tgname, tgenabled, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgrelid = 'public.mural_pedidos_troca'::regclass AND NOT tgisinternal AND tgname = 'trg_mural_pedido_unico'`)).rows; // so o da 960000: a 970000 poe outro gatilho na tabela
      expect(gat).toHaveLength(1);
      expect(gat[0]).toMatchObject({ tgname: "trg_mural_pedido_unico", tgenabled: "O" });
      expect(gat[0].def).toMatch(/BEFORE INSERT ON public\.mural_pedidos_troca FOR EACH ROW EXECUTE FUNCTION fn_mural_pedido_unico\(\)/);
      const vel = (await c.query(`SELECT tgenabled, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_mural_pedido_velho' AND NOT tgisinternal`)).rows;
      expect(vel).toHaveLength(1);
      expect(vel[0].tgenabled).toBe("O");
      expect(vel[0].def).toMatch(/AFTER UPDATE OF colecao_id, subcolecao, semana ON public\.modelos FOR EACH ROW/);
      const idx = (await c.query(`SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca' AND indexname NOT IN ('mural_pedidos_troca_pkey', 'mural_pedidos_troca_nao_visto_idx') ORDER BY indexname`)).rows.map((r) => r.indexdef as string);
      expect(idx).toHaveLength(2);
      expect(idx.some((d) => /\(modelo_id\)$/.test(d))).toBe(true);
      expect(idx.some((d) => /\(tenant_id, status\)$/.test(d))).toBe(true);
      expect(idx.every((d) => !/UNIQUE/i.test(d))).toBe(true); // nada UNIQUE em modelo_id: o embed do card segue sendo lista
    });
  });

  it("as mensagens de RAISE das 8 funcoes sao SO ASCII; nenhuma funcao cita nomes que travariam o _down_drop de outras frentes (mural_vagas e os helpers de outras releases)", async () => {
    await cena(async (c) => {
      for (const sig of TODAS) {
        const def = (await fnDef(c, sig))!;
        for (const m of def.matchAll(/RAISE EXCEPTION '([^']*)'/g)) expect(m[1], `${sig}: ${m[1]}`).toMatch(/^[\x20-\x7e]*$/);
      }
      const r = await c.query(
        `SELECT p.oid::regprocedure::text AS f FROM pg_proc p
          WHERE p.oid = ANY($1::regprocedure[])
            AND p.prosrc ~ '\\y(mural_vagas|_modelo_colecao_rotulo|_modelo_eh_reprovado|lancamento_opcoes|opcoes_colecao_modelos|_lacrado_card|_kanban_cond_modulos|_kanban_cond_na)\\y'`,
        [TODAS],
      );
      expect(r.rows).toEqual([]);
    });
  });
});

// ───────────────────────────────────────────── inversos ─────────────────────────────────────────────
/** Como `cena`, mas com a 980000 DESFEITA (se esta viva): os inversos testados aqui sao os da 960000, que RECUSAM enquanto a 980000 esta viva (LIFO: o `_down` dela vem antes; mural-troca-ajustes.test.ts prova a recusa). */
async function cenaInv(fn: (c: Client, k: K) => Promise<void>): Promise<void> {
  await cena(async (c, k) => {
    await volta980SePreciso(c);
    await fn(c, k);
  });
}

describe.skipIf(!RODA)("Mural (banco): pedidos de troca — inversos (_down neutraliza; _down_drop apaga)", () => {
  const tabela = async (c: Client): Promise<boolean> => (await um<{ t: boolean }>(c, `SELECT to_regclass('public.mural_pedidos_troca') IS NOT NULL AS t`)).t;
  const nGat = async (c: Client): Promise<number> =>
    (
      await um<{ n: number }>(
        c,
        `SELECT count(*)::int AS n FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_mural_pedido_unico', 'trg_mural_pedido_velho')`,
      )
    ).n;
  const confirma = (c: Client) => c.query(`SET LOCAL app.confirmo_apagar_mural_pedidos_troca = 'sim'`);
  const tenta = async (c: Client, arq: string): Promise<{ code: string; msg: string } | null> => {
    await c.query("SAVEPOINT inv");
    try {
      await aplicarArquivo(c, arq);
      await c.query("RELEASE SAVEPOINT inv");
      return null;
    } catch (e) {
      await c.query("ROLLBACK TO SAVEPOINT inv");
      await c.query("RELEASE SAVEPOINT inv");
      return { code: String((e as { code?: string }).code), msg: String((e as Error).message) };
    }
  };

  it("_down NEUTRALIZA: as 3 RPCs recusam (mural_desativado), os 2 gatilhos viram passa-direto, a tabela e as linhas FICAM; reaplicar a ida revive", async () => {
    await cenaInv(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      expect(await muralViva(c, "960000")).toBe(true);
      await aplicarArquivo(c, M.down);
      expect(await muralViva(c, "960000")).toBe(false);
      for (const sig of Object.values(SIG)) expect(await fnDef(c, sig), sig).toContain(MARCA_NEUTRO);
      for (const sig of Object.values(CORES)) expect(await fnDef(c, sig), sig).toContain(MARCA_NEUTRO);
      for (const sig of Object.values(GATILHOS)) expect(await fnDef(c, sig), sig).not.toContain("mural_troca");
      expect(await tabela(c)).toBe(true);
      expect(await nPedidos(c, "id = $1", [id])).toBe(1);
      expect(await nGat(c)).toBe(2); // o gatilho em si FICA (so a funcao vira passa-direto)
      expect(erro(await pedir(c, k.editor, k))).toMatchObject({ code: "P0001", msg: "mural_desativado" });
      expect(erro(await cancelar(c, k.editor, id)).msg).toBe("mural_desativado");
      expect(erro(await decidir(c, k.aprova, id, true)).msg).toBe("mural_desativado");
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      // as funcoes internas seguem fechadas
      for (const sig of [...Object.values(CORES), ...Object.values(GATILHOS)]) {
        expect(await um(c, `SELECT has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') AS x`, [sig])).toEqual({ x: false });
      }
      // passa-direto: o card muda por outro caminho e o gatilho nao cancela; um 2o pendente entra
      await prepara(c, async () => {
        await c.query(`UPDATE public.modelos SET semana = '5' WHERE id = $1`, [k.card]);
        await c.query(`INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, status) VALUES ($1, $2, 'pendente')`, [T, k.card]);
      });
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      expect(await nPedidos(c, "modelo_id = $1 AND status = 'pendente'", [k.card])).toBe(2);
      // reaplicar a ida revive (a tabela ja existe: nada se perde); a rede de seguranca da aprovacao pega o card que mudou
      await prepara(c, () => c.query(`DELETE FROM public.mural_pedidos_troca WHERE modelo_id = $1 AND id <> $2`, [k.card, id]));
      await aplicarArquivo(c, M.mig);
      expect(await muralViva(c, "960000")).toBe(true);
      expect(await nPedidos(c, "id = $1", [id])).toBe(1);
      expect(erro(await decidir(c, k.aprova, id, true)).msg).toBe("mural_troca_card_mudou");
      expect(erro(await pedir(c, k.editor, k)).msg).toBe("mural_troca_pendente_existe");
    });
  });

  it("_down e idempotente (2x) e recusa texto inesperado de uma das funcoes (outra frente mexeu)", async () => {
    await cenaInv(async (c) => {
      await aplicarArquivo(c, M.down);
      await aplicarArquivo(c, M.down);
      await aplicarArquivo(c, M.mig);
      const def = (await fnDef(c, GATILHOS.unico))!;
      const fim = def.lastIndexOf("$function$");
      await c.query(`${def.slice(0, fim)}\n-- mexida pelo teste\n${def.slice(fim)}`);
      const e = await tenta(c, M.down);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_down/);
    });
  });

  it("reaplicar a ida 2x nao muda nada: mesmo md5 das 8 funcoes, mesma ACL, 2 gatilhos, 1 policy, 1 publicacao, linhas intactas", async () => {
    await cenaInv(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      const retrato = async (): Promise<unknown> =>
        um(
          c,
          `SELECT (SELECT string_agg(p.oid::regprocedure::text || '=' || md5(pg_get_functiondef(p.oid)) || '=' || coalesce(p.proacl::text, ''), ';' ORDER BY p.oid::regprocedure::text)
                     FROM pg_proc p WHERE p.oid = ANY($1::regprocedure[])) AS fns,
                  (SELECT count(*)::int FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_mural_pedido_unico', 'trg_mural_pedido_velho')) AS gatilhos,
                  (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca') AS policies,
                  (SELECT count(*)::int FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_pedidos_troca') AS pub,
                  (SELECT relacl::text FROM pg_class WHERE oid = 'public.mural_pedidos_troca'::regclass) AS acl,
                  (SELECT relreplident::text FROM pg_class WHERE oid = 'public.mural_pedidos_troca'::regclass) AS replident,
                  (SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca' AND indexname <> 'mural_pedidos_troca_nao_visto_idx') AS indices,
                  (SELECT count(*)::int FROM public.mural_pedidos_troca WHERE tenant_id = '${T}') AS linhas`,
          [TODAS],
        );
      const antes = await retrato();
      expect(antes).toMatchObject({ gatilhos: 2, policies: 1, pub: 1, replident: "f", indices: 3, linhas: 1 });
      await aplicarArquivo(c, M.mig);
      await aplicarArquivo(c, M.mig);
      expect(await retrato()).toEqual(antes);
      expect(await nPedidos(c, "id = $1", [id])).toBe(1);
    });
  });

  it("reaplicar a ida sobre o NEUTRO do _down tambem passa e deixa o mesmo md5 do DEPOIS", async () => {
    await cenaInv(async (c) => {
      const antes = await md5Todas(c);
      await aplicarArquivo(c, M.down);
      expect(await md5Todas(c)).not.toEqual(antes);
      await aplicarArquivo(c, M.mig);
      expect(await md5Todas(c)).toEqual(antes);
    });
  });

  it("a ida RECUSA (mural_troca_dep) se o auxiliar da data do lancamento (940000) sumiu ou mudou, ou se uma funcao da 960000 ja existe com texto inesperado", async () => {
    await cenaInv(async (c) => {
      await c.query(`CREATE OR REPLACE FUNCTION public._mural_data_lancamento(_colecao_id uuid, _subcolecao_id uuid, _semana text) RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT NULL::date $f$`);
      const e1 = await tenta(c, M.mig);
      expect(e1?.code).toBe("P0001");
      expect(e1?.msg).toMatch(/^mural_troca_dep: .*_mural_data_lancamento/);
    });
    await cenaInv(async (c) => {
      await c.query(`DROP FUNCTION public._mural_data_lancamento(uuid, uuid, text) CASCADE`);
      const e2 = await tenta(c, M.mig);
      expect(e2?.code).toBe("P0001");
      expect(e2?.msg).toMatch(/^mural_troca_dep/);
    });
    await cenaInv(async (c) => {
      const def = (await fnDef(c, CORES.decidir))!;
      const fim = def.lastIndexOf("$function$");
      await c.query(`${def.slice(0, fim)}\n-- mexida por outra frente\n${def.slice(fim)}`);
      const e3 = await tenta(c, M.mig);
      expect(e3?.code).toBe("P0001");
      expect(e3?.msg).toMatch(/^mural_troca_dep: public\._mural_decidir_troca_core/);
    });
  });

  it("_down_drop RECUSA enquanto as funcoes nao estao neutras (a ida viva) e enquanto outra funcao citar a tabela", async () => {
    await cenaInv(async (c) => {
      // LIFO: com a 970000 viva na copia (ou no MURAL_TXN=1) as funcoes dela JA citam a tabela e fariam a recusa sozinhas; neutralizadas, so a funcao de teste abaixo pode causar a ultima recusa (no-op se a 970000 nao esta)
      await voltaMuralSePreciso(c, "970000");
      await confirma(c);
      const vivo = await tenta(c, M.downDrop);
      expect(vivo?.code).toBe("P0001");
      expect(vivo?.msg).toMatch(/^mural_down_drop/);
      await aplicarArquivo(c, M.down);
      await c.query(`CREATE FUNCTION public._mural_teste_cita() RETURNS bigint LANGUAGE sql AS $f$ SELECT count(*) FROM public.mural_pedidos_troca $f$`);
      await confirma(c);
      const cita = await tenta(c, M.downDrop);
      expect(cita?.code).toBe("P0001");
      expect(cita?.msg).toMatch(/^mural_down_drop: outras funcoes citam public\.mural_pedidos_troca/);
      expect(cita?.msg).toContain("_mural_teste_cita");
      expect(await tabela(c)).toBe(true);
      expect(await nGat(c)).toBe(2);
    });
  });

  it("_down_drop (depois do _down): apaga as 8 funcoes e os 2 gatilhos; a tabela so cai com a confirmacao; a 940000 fica; reaplicar a ida funciona", async () => {
    await cenaInv(async (c, k) => {
      await voltaMuralSePreciso(c, "970000"); // LIFO: se a 970000 esta viva na copia, o inverso dela vem antes (neutras, as funcoes dela deixam de citar a tabela); no-op se nao esta
      await aplicarArquivo(c, M.down);
      // sem a confirmacao: funcoes e gatilhos caem, a tabela FICA
      await aplicarArquivo(c, M.downDrop);
      for (const sig of TODAS) expect(await fnDef(c, sig), sig).toBeNull();
      expect(await nGat(c)).toBe(0);
      expect(await tabela(c)).toBe(true);
      // a 940000 nao foi tocada (LIFO: o inverso da 960000 vem antes)
      expect(await muralViva(c, "940000")).toBe(true);
      // com a confirmacao: a tabela cai
      await confirma(c);
      await aplicarArquivo(c, M.downDrop);
      expect(await tabela(c)).toBe(false);
      // a ida volta limpa
      await aplicarArquivo(c, M.mig);
      expect(await muralViva(c, "960000")).toBe(true);
      expect(await tabela(c)).toBe(true);
      expect(await nGat(c)).toBe(2);
      expect((await pedir(c, k.editor, k)).ok).toBe(true);
    });
  });
});
