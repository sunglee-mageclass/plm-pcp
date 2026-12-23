// MURAL em Estilo & Engenharia (Parte 3, Tarefa 16B, BANCO) — migration 20261231970000_mural_troca_resultado_visto (+ _down e _down_drop em supabase/rollback/).
// Pedido do dono (22/dez): o resultado da troca de lancamento (aprovada = verde, recusada = vermelho) e o MOTIVO ficam para quem pediu ATE ELE CONFIRMAR. A migration:
//   3 colunas em mural_pedidos_troca (visto_em, visto_por, visto_por_nome) + indice parcial plano do quadro + a RPC mural_confirmar_resultado_troca (wrapper + `_core`, so quem pediu ou o admin da loja)
//   + o gatilho BEFORE INSERT trg_mural_pedido_confirma_anterior (pedir uma NOVA troca da peca confirma sozinho o resultado anterior dela, SO o do MESMO pedidor, e deixa 1 registro na Auditoria por pedido confirmado).
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); as migrations entram DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i): a copia NAO recebe a 970000 de forma permanente.
// A 970000 exige a 960000 VIVA (o texto DEPOIS do pedir e do decidir) e nao cita, nao exige nem recusa a 950000. Usuario COMUM (so o `admin` e tenant_admin). Erros ASCII `prefixo: detalhe`.
// A corrida (2 conexoes) fica em mural-troca-corrida.test.ts (precisa da migration confirmada na copia).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { MURAL_ARQ, MARCA_NEUTRO, aplicaMural, voltaMuralSePreciso, muralViva, semeiaMural, concedeMural, chama, erro, sucesso, type CenaMural, type Res } from "./mural-helpers";
import { volta980SePreciso } from "./mural-ajustes-helpers";

const RODA = hasDb && ehBancoLocal();
const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;
const M = MURAL_ARQ["970000"];
const M960 = MURAL_ARQ["960000"];

const SIG = "public.mural_confirmar_resultado_troca(uuid)";
const CORE = "public._mural_confirmar_resultado_troca_core(uuid)";
const GAT = "public.fn_mural_pedido_confirma_anterior()";
const TODAS = [SIG, CORE, GAT];
const COLUNAS = ["visto_em", "visto_por", "visto_por_nome"];
const INDICE = "mural_pedidos_troca_nao_visto_idx";
const DESCRICAO = "Resultado da troca de lancamento confirmado";
const DESCRICAO_AUTO = "Resultado da troca de lancamento confirmado ao pedir de novo"; // a confirmacao AUTOMATICA do gatilho (texto diferente da RPC, de proposito)

/** Mais 2 pessoas da cena: so a secao de aprovar (NAO edita o Planejamento) e quem edita o Planejamento E aprova. Faixa 9400xx do Mural (as mesmas do mural-troca.test.ts). */
const U = {
  aprova: "0b0b0b0b-0000-4000-8000-000000940007",
  editaAprova: "0b0b0b0b-0000-4000-8000-000000940008",
} as const;
type K = CenaMural & { aprova: string; editaAprova: string };

/**
 * Cada caso: txn nova, as migrations do Mural vivas NESTA txn (ate a 970000; a 980000, se esta na copia ou no MURAL_TXN=1, segue viva), a cena semeada e o `card` posicionado: colecao Poder de Venda, subcolecao A, lancamento 1.
 * (a subcolecao A tem datas por lancamento: 1 = 2027-02-18, 2 = 2027-03-04; a B so tem a data da subcolecao, 2027-05-05)
 */
async function cena(fn: (c: Client, k: K) => Promise<void>): Promise<void> {
  await withTx(async (c) => {
    await aplicaMural(c, "970000"); // esta suite descreve a 970000 (a 980000 tem a suite propria: mural-troca-ajustes.test.ts; com ela viva na copia ou no MURAL_TXN=1 tudo aqui segue valendo)
    await voltaMuralSePreciso(c, "992000"); // a 992000 (permissao propria) so e testada em mural-permissao*; aqui sai da txn (ela e a ultima da LIFO: com ela viva, a ida e o `_down` antigos recusam). No-op se nao esta viva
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
      // SUJEIRA de proposito, como os pedidos reais da previa: 2 pedidos ja decididos de OUTRA loja, um JA confirmado (visto_*) e um nao. Nenhum teste daqui pode depender de a tabela so ter as linhas dele
      // (contar tudo, achar "sem dado" ou "sem nada para confirmar"): quem depender, quebra aqui e nao so depois que o dono confirmar algo na previa.
      const cardOutra = (
        await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao) VALUES ($1, 'MURAL sujeira outra loja', 'interno', $2, 1) RETURNING id`, [k.outraLojaId, k.colecaoOutraLoja])
      ).id;
      await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [cardOutra]);
      await c.query(
        `INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, status, pedido_por, pedido_por_nome, decidido_em, motivo_decisao, visto_em, visto_por, visto_por_nome) VALUES ($1, $2, 'recusado', $3, 'Sujeira', now(), 'x', now(), $3, 'Sujeira')`,
        [k.outraLojaId, cardOutra, k.outraLoja],
      );
      await c.query(`INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, status, pedido_por, pedido_por_nome, decidido_em) VALUES ($1, $2, 'aprovado', $3, 'Sujeira', now())`, [k.outraLojaId, cardOutra, k.outraLoja]);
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
const pedido = async (c: Client, user: string, k: K, o: PedirArgs = {}): Promise<string> => sucesso<string>(await pedir(c, user, k, o));
const cancelar = (c: Client, user: string | null, id: string): Promise<Res> => chama(c, user, `SELECT public.mural_cancelar_troca($1::uuid)`, [id]);
const decidir = (c: Client, user: string | null, id: string, aprovar: boolean, motivo: string | null = null): Promise<Res> =>
  chama(c, user, `SELECT public.mural_decidir_troca($1::uuid,$2::boolean,$3::text) AS r`, [id, aprovar, motivo]);
const confirmar = (c: Client, user: string | null, id: string): Promise<Res> => chama(c, user, `SELECT public.mural_confirmar_resultado_troca($1::uuid)`, [id]);

/** O editor pede (padrao A/1 -> B/2) e quem aprova RECUSA com motivo: pedido `recusado`, ainda nao visto. O card nao muda. */
async function recusado(c: Client, k: K, o: PedirArgs = {}, quem?: string, motivo = "fora do mix"): Promise<string> {
  const id = await pedido(c, quem ?? k.editor, k, o);
  sucesso(await decidir(c, k.aprova, id, false, motivo));
  return id;
}
/** O editor pede e quem aprova APROVA: pedido `aprovado`, ainda nao visto. O card vai para o destino. */
async function aprovado(c: Client, k: K, o: PedirArgs = {}, quem?: string): Promise<string> {
  const id = await pedido(c, quem ?? k.editor, k, o);
  sucesso(await decidir(c, k.aprova, id, true));
  return id;
}

const pedidoDe = (c: Client, id: string) => um(c, `SELECT * FROM public.mural_pedidos_troca WHERE id = $1`, [id]);
const auditoria = async (c: Client, card: string, descricao = DESCRICAO): Promise<any[]> =>
  (
    await c.query(
      `SELECT acao, verbo, entidade, tabela, descricao, dados, user_id, modelo_id, tenant_id, origem, motivo FROM public.audit_log
        WHERE tabela = 'mural_pedidos_troca' AND registro_id = $1 AND descricao = $2 ORDER BY ctid`,
      [card, descricao],
    )
  ).rows;
/** Escrita de PREPARACAO sem JWT (como migration/psql). */
const prepara = <R>(c: Client, fn: () => Promise<R>): Promise<R> => semJwt(c, fn);
/** Desliga um modulo da Loja Teste NESTA txn (sem JWT: com JWT so o super admin muda `modules`). */
const modulo = (c: Client, chave: string, ligado: boolean) =>
  prepara(c, () => c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, $3::boolean) WHERE tenant_id = $1`, [T, chave, ligado]));
const fnDef = async (c: Client, sig: string): Promise<string | null> => (await um<{ d: string | null }>(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [sig])).d;
const md5Fn = async (c: Client, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m`, [sig])).m;
const md5Todas = async (c: Client): Promise<(string | null)[]> => {
  const out: (string | null)[] = [];
  for (const s of TODAS) out.push(await md5Fn(c, s));
  return out;
};
/** As colunas visto_* que existem na tabela (information_schema), em ordem. */
const colunas = async (c: Client): Promise<string[]> =>
  (
    await c.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_pedidos_troca' AND column_name = ANY($1::text[]) ORDER BY column_name`,
      [COLUNAS],
    )
  ).rows.map((r) => r.column_name as string);
const indiceExiste = async (c: Client): Promise<boolean> => (await um<{ x: boolean }>(c, `SELECT to_regclass('public.' || $1) IS NOT NULL AS x`, [INDICE])).x;
const nGatilhos = async (c: Client): Promise<number> =>
  (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_trigger WHERE NOT tgisinternal AND tgname = 'trg_mural_pedido_confirma_anterior'`)).n;
/** Executa UM comando que pode falhar (SAVEPOINT): devolve o erro ou null. */
const tentaSql = async (c: Client, sql: string, p: unknown[] = []): Promise<{ code: string; msg: string } | null> => {
  await c.query("SAVEPOINT tenta_sql");
  try {
    await c.query(sql, p);
    await c.query("RELEASE SAVEPOINT tenta_sql");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT tenta_sql");
    await c.query("RELEASE SAVEPOINT tenta_sql");
    return { code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  }
};
/** A consulta do quadro: o que a loja ainda tem para confirmar (a que o indice parcial atende). */
const SQL_QUADRO = `SELECT id FROM public.mural_pedidos_troca WHERE tenant_id = $1 AND status IN ('aprovado', 'recusado') AND visto_em IS NULL`;
const naoVistos = async (c: Client, user: string): Promise<string[]> => {
  const r = await chama(c, user, `${SQL_QUADRO} ORDER BY id`, [T]);
  if (!r.ok) throw new Error(`consulta do quadro falhou: ${r.code} ${r.msg}`);
  return r.rows.map((x) => x.id as string).sort();
};

// ───────────────────────────────────────────── arquivos ─────────────────────────────────────────────
describe("Mural (banco): resultado da troca — arquivos e independencia da 950000 (D34)", () => {
  it("a 970000 nao depende da 950000: o SQL da ida e dos 2 inversos nao cita mural_adesivos nem mural_referencias", () => {
    for (const arq of [M.mig, M.down, M.downDrop]) {
      const texto = readFileSync(RAIZ + arq, "utf8");
      expect(texto, arq).not.toMatch(/mural_adesivos|mural_referencias/);
    }
  });
});

// ───────────────────────────────────────────── confirmar ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): resultado da troca — confirmar", () => {
  it("quem pediu confirma o resultado (recusado e aprovado): grava visto_em, visto_por e visto_por_nome; o resto do pedido (inclusive o motivo da decisao) nao muda", async () => {
    await cena(async (c, k) => {
      const r = await recusado(c, k, {}, k.editor, "fora do mix");
      const antes = await pedidoDe(c, r);
      expect(antes).toMatchObject({ status: "recusado", visto_em: null, visto_por: null, visto_por_nome: null });
      sucesso(await confirmar(c, k.editor, r));
      const depois = await pedidoDe(c, r);
      expect(depois.visto_em).toBeInstanceOf(Date);
      expect(depois).toMatchObject({ visto_por: k.editor, visto_por_nome: "Mural editor", status: "recusado", motivo_decisao: "fora do mix" });
      expect(depois).toEqual({ ...antes, visto_em: depois.visto_em, visto_por: k.editor, visto_por_nome: "Mural editor" });
      // aprovado: o card foi para B/2; o mesmo caminho
      const a = await aprovado(c, k); // o card segue em A/1 (a recusa nao o move): o mesmo destino padrao B/2
      expect(await pedidoDe(c, a)).toMatchObject({ status: "aprovado", visto_em: null });
      sucesso(await confirmar(c, k.editor, a));
      expect(await pedidoDe(c, a)).toMatchObject({ status: "aprovado", visto_por: k.editor, visto_por_nome: "Mural editor" });
    });
  });

  it("o admin da loja confirma o resultado de outra pessoa (visto_por e o nome sao do admin); quem edita e aprova, mas nao e o autor, nao", async () => {
    await cena(async (c, k) => {
      const id = await recusado(c, k);
      const e = erro(await confirmar(c, k.editaAprova, id));
      expect(e).toMatchObject({ code: "42501", msg: "mural_sem_permissao_autor" });
      expect((await pedidoDe(c, id)).visto_em).toBeNull();
      sucesso(await confirmar(c, k.admin, id));
      expect(await pedidoDe(c, id)).toMatchObject({ visto_por: k.admin, visto_por_nome: "Mural admin" });
    });
  });

  it("OUTRO editor (nao admin) = 42501 mural_sem_permissao_autor e nada muda", async () => {
    await cena(async (c, k) => {
      const id = await aprovado(c, k);
      const e = erro(await confirmar(c, k.editor2, id));
      expect(e).toMatchObject({ code: "42501", msg: "mural_sem_permissao_autor" });
      expect(await pedidoDe(c, id)).toMatchObject({ visto_em: null, visto_por: null, visto_por_nome: null });
    });
  });

  it("o leitor (so VER o Planejamento) e quem so tem a secao de aprovar = 42501 sem_permissao_pagina (mesmo portao do cancelar); sem login = Nao autenticado; Criacao desligada = modulo_desligado", async () => {
    await cena(async (c, k) => {
      const id = await recusado(c, k);
      for (const u of [k.leitor, k.aprova]) {
        const e = erro(await confirmar(c, u, id));
        expect(e.code).toBe("42501");
        expect(e.msg).toContain("sem_permissao_pagina");
      }
      const sem = erro(await confirmar(c, null, id));
      expect(sem.code).toBe("42501");
      expect(sem.msg).toContain("Nao autenticado");
      await modulo(c, "criacao", false);
      for (const u of [k.editor, k.leitor]) {
        const d = erro(await confirmar(c, u, id));
        expect(d.code).toBe("42501");
        expect(d.msg).toContain("modulo_desligado: criacao");
      }
      expect((await pedidoDe(c, id)).visto_em).toBeNull();
    });
  });

  it("NAO exige o modulo OTB (nenhuma RPC do Mural usa esse portao)", async () => {
    await cena(async (c, k) => {
      const id = await recusado(c, k);
      await modulo(c, "otb", false);
      sucesso(await confirmar(c, k.editor, id));
    });
  });

  it("outra loja = P0002 nao_encontrado: mural_pedido (o MESMO erro de id inexistente, sem oraculo); o pedido nao muda", async () => {
    await cena(async (c, k) => {
      const id = await recusado(c, k);
      const outra = erro(await confirmar(c, k.outraLoja, id));
      const inexistente = erro(await confirmar(c, k.editor, "0b0b0b0b-0000-4000-8000-0000009499ff"));
      expect(outra).toMatchObject({ code: "P0002", msg: "nao_encontrado: mural_pedido" });
      expect(inexistente).toEqual(outra);
      expect(erro(await confirmar(c, k.admin, "0b0b0b0b-0000-4000-8000-0000009499fe"))).toEqual(outra);
      expect((await pedidoDe(c, id)).visto_em).toBeNull();
    });
  });

  it("pedido pendente ou cancelado = P0001 mural_troca_sem_resultado (quem pediu e o admin); nada e gravado", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      for (const u of [k.editor, k.admin]) expect(erro(await confirmar(c, u, id))).toMatchObject({ code: "P0001", msg: "mural_troca_sem_resultado" });
      sucesso(await cancelar(c, k.editor, id));
      for (const u of [k.editor, k.admin]) expect(erro(await confirmar(c, u, id))).toMatchObject({ code: "P0001", msg: "mural_troca_sem_resultado" });
      expect(await pedidoDe(c, id)).toMatchObject({ status: "cancelado", visto_em: null, visto_por: null, visto_por_nome: null });
      expect(await auditoria(c, k.card)).toHaveLength(0);
    });
  });

  it("confirmar 2x = sem erro, nao regrava (visto_em e visto_por ficam os da 1a vez, mesmo se for o admin) e deixa UMA so linha de Auditoria", async () => {
    await cena(async (c, k) => {
      const id = await recusado(c, k);
      sucesso(await confirmar(c, k.editor, id));
      await prepara(c, () => c.query(`UPDATE public.mural_pedidos_troca SET visto_em = '2026-01-01T10:00:00Z' WHERE id = $1`, [id])); // marca p/ provar que nao regrava
      const antes = await pedidoDe(c, id);
      sucesso(await confirmar(c, k.editor, id));
      sucesso(await confirmar(c, k.admin, id));
      expect(await pedidoDe(c, id)).toEqual(antes);
      expect(await auditoria(c, k.card)).toHaveLength(1);
    });
  });
});

// ───────────────────────────────────────────── o quadro (indice parcial) ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): resultado da troca — o que o quadro ainda tem para confirmar", () => {
  it("aprovado e recusado nao confirmados aparecem; pendente e cancelado nao; depois de confirmar, saem; a outra loja nao ve nada", async () => {
    await cena(async (c, k) => {
      const rec = await recusado(c, k); // card: recusado
      const apr = await aprovado(c, k, { card: k.cardV2 }); // cardV2: aprovado
      await pedido(c, k.editor, k, { card: k.cardRevendaV2 }); // pendente
      const can = await pedido(c, k.editor, k, { card: k.cardV2Outra, colecao: k.colecaoOutra, sub: k.subOutra, semana: "1" });
      sucesso(await cancelar(c, k.editor, can)); // cancelado
      expect(await naoVistos(c, k.editor)).toEqual([rec, apr].sort());
      expect(await naoVistos(c, k.outraLoja)).toEqual([]);
      sucesso(await confirmar(c, k.editor, rec));
      expect(await naoVistos(c, k.editor)).toEqual([apr]);
      sucesso(await confirmar(c, k.admin, apr));
      expect(await naoVistos(c, k.editor)).toEqual([]);
    });
  });

  it("o indice parcial plano (tenant_id) WHERE status IN (aprovado, recusado) AND visto_em IS NULL existe, nao e UNIQUE, e o planejador o usa nessa consulta", async () => {
    await cena(async (c, k) => {
      await recusado(c, k);
      const idx = (await c.query(`SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca' AND indexname = $1`, [INDICE])).rows;
      expect(idx).toHaveLength(1);
      expect(idx[0].indexdef).not.toMatch(/UNIQUE/i);
      expect(idx[0].indexdef).toMatch(/\(tenant_id\) WHERE .*aprovado.*recusado.*visto_em IS NULL/);
      await c.query("SET LOCAL enable_seqscan = off");
      const plano = (await c.query(`EXPLAIN ${SQL_QUADRO.replace("$1", `'${T}'`)}`)).rows.map((r) => r["QUERY PLAN"] as string).join("\n");
      expect(plano).toContain(INDICE);
    });
  });
});

// ───────────────────────────────────────────── pedir nova troca confirma o anterior ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): resultado da troca — pedir uma nova troca da peca confirma sozinho o resultado anterior", () => {
  it("recusado nao confirmado: a MESMA pessoa pede de novo e o resultado sai sozinho (visto_por e visto_por_nome sao dela; o motivo da recusa fica)", async () => {
    await cena(async (c, k) => {
      const r1 = await recusado(c, k, {}, k.editor, "fora do mix");
      const novo = await pedido(c, k.editor, k, { sub: k.subB, semana: "1" }); // o card segue em A/1: outro destino
      expect(await pedidoDe(c, r1)).toMatchObject({ status: "recusado", visto_por: k.editor, visto_por_nome: "Mural editor", motivo_decisao: "fora do mix" });
      expect((await pedidoDe(c, r1)).visto_em).toBeInstanceOf(Date);
      expect(await pedidoDe(c, novo)).toMatchObject({ status: "pendente", visto_em: null, visto_por: null, visto_por_nome: null }); // o novo nasce sem visto
    });
  });

  it("pedido de OUTRA pessoa NAO apaga o resultado de quem pediu antes: o recusado do editor fica nao visto (com o motivo) e continua no quadro dele, sem Auditoria de confirmacao", async () => {
    await cena(async (c, k) => {
      const r1 = await recusado(c, k, {}, k.editor, "fora do mix");
      const antes = await pedidoDe(c, r1);
      const novo = await pedido(c, k.editor2, k, { sub: k.subB, semana: "1" }); // outra pessoa pede a mesma peca
      expect(await pedidoDe(c, r1)).toEqual(antes);
      expect(await pedidoDe(c, r1)).toMatchObject({ status: "recusado", visto_em: null, visto_por: null, visto_por_nome: null, motivo_decisao: "fora do mix" });
      expect(await pedidoDe(c, novo)).toMatchObject({ status: "pendente", visto_em: null });
      expect(await naoVistos(c, k.editor)).toEqual([r1]);
      expect(await auditoria(c, k.card, DESCRICAO_AUTO)).toHaveLength(0);
      expect(await auditoria(c, k.card)).toHaveLength(0);
      // o autor ainda confirma (e o admin tambem): so a RPC tira o resultado do quadro
      sucesso(await confirmar(c, k.editor, r1));
      expect(await pedidoDe(c, r1)).toMatchObject({ visto_por: k.editor, visto_por_nome: "Mural editor" });
    });
  });

  it("dois resultados de pessoas diferentes na mesma peca: o novo pedido de cada uma tira so o DELA do quadro", async () => {
    await cena(async (c, k) => {
      const r1 = await recusado(c, k, {}, k.editor, "fora do mix"); // resultado do editor
      const n2 = await pedido(c, k.editor2, k, { sub: k.subB, semana: "1" }); // o editor2 pede (nao confirma o do editor)
      sucesso(await decidir(c, k.aprova, n2, false, "de novo nao")); // resultado do editor2
      expect(await naoVistos(c, k.editor)).toEqual([r1, n2].sort());
      await pedido(c, k.editor, k); // o editor pede de novo: sai so o dele
      expect(await pedidoDe(c, r1)).toMatchObject({ visto_por: k.editor, visto_por_nome: "Mural editor" });
      expect((await pedidoDe(c, r1)).visto_em).toBeInstanceOf(Date);
      expect(await pedidoDe(c, n2)).toMatchObject({ status: "recusado", visto_em: null, visto_por: null, visto_por_nome: null, motivo_decisao: "de novo nao" });
      expect(await naoVistos(c, k.editor)).toEqual([n2]);
    });
  });

  it("aprovado nao confirmado: idem (o card ja esta no destino, a nova troca vai para outro)", async () => {
    await cena(async (c, k) => {
      const a1 = await aprovado(c, k); // card -> B/2
      const novo = await pedido(c, k.editor, k, { sub: k.subA, semana: "1" });
      expect(await pedidoDe(c, a1)).toMatchObject({ status: "aprovado", visto_por: k.editor, visto_por_nome: "Mural editor" });
      expect((await pedidoDe(c, a1)).visto_em).toBeInstanceOf(Date);
      expect((await pedidoDe(c, novo)).visto_em).toBeNull();
    });
  });

  it("resultado JA confirmado nao e reescrito (visto_em e visto_por ficam) e nao gera Auditoria automatica", async () => {
    await cena(async (c, k) => {
      const r1 = await recusado(c, k);
      sucesso(await confirmar(c, k.editor, r1));
      await prepara(c, () => c.query(`UPDATE public.mural_pedidos_troca SET visto_em = '2026-01-01T10:00:00Z' WHERE id = $1`, [r1]));
      const antes = await pedidoDe(c, r1);
      await pedido(c, k.editor, k, { sub: k.subB, semana: "1" });
      expect(await pedidoDe(c, r1)).toEqual(antes);
      expect(await auditoria(c, k.card, DESCRICAO_AUTO)).toHaveLength(0);
    });
  });

  it("de OUTRA peca nao mexe (nem de outra loja); pendente e cancelado nao sao 'resultado' e ficam como estao", async () => {
    await cena(async (c, k) => {
      const r1 = await recusado(c, k); // card
      const cancelado = await pedido(c, k.editor, k, { card: k.cardRevendaV2 });
      sucesso(await cancelar(c, k.editor, cancelado));
      await pedido(c, k.editor, k, { card: k.cardV2 }); // OUTRA peca pede
      expect(await pedidoDe(c, r1)).toMatchObject({ status: "recusado", visto_em: null, visto_por: null });
      // a peca do cancelado pede de novo: o cancelado nunca e 'resultado' (so aprovado e recusado), e o resultado da OUTRA peca segue nao visto
      const c2 = await pedido(c, k.editor, k, { card: k.cardRevendaV2 });
      expect(await pedidoDe(c, cancelado)).toMatchObject({ status: "cancelado", visto_em: null, visto_por: null });
      expect(await pedidoDe(c, c2)).toMatchObject({ status: "pendente", visto_em: null });
      expect((await pedidoDe(c, r1)).visto_em).toBeNull();
      expect(await auditoria(c, k.card, DESCRICAO_AUTO)).toHaveLength(0);
      expect(await auditoria(c, k.cardV2, DESCRICAO_AUTO)).toHaveLength(0);
      expect(await auditoria(c, k.cardRevendaV2, DESCRICAO_AUTO)).toHaveLength(0);
    });
  });

  it("a confirmacao automatica deixa UM registro na Auditoria por pedido confirmado: no historico do card, com o autor = quem fez o novo pedido, o pedido confirmado e o que acionou", async () => {
    await cena(async (c, k) => {
      const r1 = await recusado(c, k);
      const novo = await pedido(c, k.editor, k, { sub: k.subB, semana: "1" });
      expect((await pedidoDe(c, r1)).visto_em).toBeInstanceOf(Date);
      const aud = await auditoria(c, k.card, DESCRICAO_AUTO);
      expect(aud).toHaveLength(1);
      expect(aud[0]).toMatchObject({
        verbo: "editou",
        entidade: "Mural",
        tabela: "mural_pedidos_troca",
        modelo_id: k.card,
        tenant_id: T,
        user_id: k.editor,
        origem: "pessoa",
        dados: { pedido_id: r1, status: "recusado", novo_pedido: novo, automatico: true },
      });
      expect(await auditoria(c, k.card)).toHaveLength(0); // o texto da RPC ("... confirmado") e outro: a automatica nao se confunde com a confirmacao a mao
      expect((await auditoria(c, k.card, "Pedido de troca de lancamento")).length).toBeGreaterThan(0); // o pedir deixa o dele, como antes
    });
  });

  it("2 resultados nao vistos do MESMO pedidor (inseridos direto) saem juntos e deixam 2 registros, cada um com o seu pedido_id e status; sem nada para confirmar, nenhum registro", async () => {
    await cena(async (c, k) => {
      const p0 = await pedido(c, k.editor, k, { sub: k.subB, semana: "1" }); // nada para confirmar ainda
      expect(await auditoria(c, k.card, DESCRICAO_AUTO)).toHaveLength(0);
      sucesso(await cancelar(c, k.editor, p0)); // sem pendente vivo, para o proximo pedir passar
      const ins = (status: string) =>
        prepara(c, async () =>
          (
            await um<{ id: string }>(
              c,
              `INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, status, pedido_por, pedido_por_nome, decidido_em) VALUES ($1, $2, $3, $4, 'Mural editor', now()) RETURNING id`,
              [T, k.card, status, k.editor],
            )
          ).id,
        );
      const ids = { rec: await ins("recusado"), apr: await ins("aprovado") };
      const novo = await pedido(c, k.editor, k, { sub: k.subB, semana: "1" });
      for (const id of [ids.rec, ids.apr]) expect(await pedidoDe(c, id)).toMatchObject({ visto_por: k.editor, visto_por_nome: "Mural editor" });
      const aud = await auditoria(c, k.card, DESCRICAO_AUTO);
      expect(aud).toHaveLength(2);
      expect(aud.map((a) => a.dados).sort((a, b) => String(a.pedido_id).localeCompare(String(b.pedido_id)))).toEqual(
        [
          { pedido_id: ids.rec, status: "recusado", novo_pedido: novo, automatico: true },
          { pedido_id: ids.apr, status: "aprovado", novo_pedido: novo, automatico: true },
        ].sort((a, b) => a.pedido_id.localeCompare(b.pedido_id)),
      );
    });
  });

  it("gatilho BEFORE INSERT por linha, ligado, que roda ANTES do gatilho do 'so 1 pendente' (ordem alfabetica); INSERT direto de pendente (sem JWT) confirma o anterior do MESMO pedidor, com a Auditoria do sistema", async () => {
    await cena(async (c, k) => {
      const gat = (
        await c.query(
          `SELECT tgname, tgenabled, pg_get_triggerdef(oid) AS def FROM pg_trigger
            WHERE tgrelid = 'public.mural_pedidos_troca'::regclass AND NOT tgisinternal AND (tgtype & 1) = 1 AND (tgtype & 2) = 2 AND (tgtype & 4) = 4 ORDER BY tgname`,
        )
      ).rows;
      expect(gat.map((g) => g.tgname)).toEqual(["trg_mural_pedido_confirma_anterior", "trg_mural_pedido_unico"]);
      expect(gat.every((g) => g.tgenabled === "O")).toBe(true);
      expect(gat[0].def).toMatch(/BEFORE INSERT ON public\.mural_pedidos_troca FOR EACH ROW EXECUTE FUNCTION fn_mural_pedido_confirma_anterior\(\)/);
      const r1 = await recusado(c, k);
      await prepara(c, () =>
        c.query(`INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, status, pedido_por, pedido_por_nome) VALUES ($1, $2, 'pendente', $3, 'Mural editor')`, [T, k.card, k.editor]),
      );
      const p = await pedidoDe(c, r1);
      expect(p.visto_em).toBeInstanceOf(Date);
      expect(p).toMatchObject({ visto_por: k.editor, visto_por_nome: "Mural editor" });
      const aud = await auditoria(c, k.card, DESCRICAO_AUTO);
      expect(aud).toHaveLength(1); // sem login o autor e o sistema
      expect(aud[0]).toMatchObject({ user_id: null, origem: "sistema" });
    });
  });

  it("INSERT direto de pendente sem pedidor (pedido_por nulo) nao confirma nada: pedidor nulo nao e 'o mesmo pedidor' de ninguem (nem do resultado tambem sem pedidor)", async () => {
    await cena(async (c, k) => {
      const r1 = await recusado(c, k); // do editor
      const orfao = await prepara(c, async () =>
        (await um<{ id: string }>(c, `INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, status, decidido_em, motivo_decisao) VALUES ($1, $2, 'recusado', now(), 'x') RETURNING id`, [T, k.card])).id,
      );
      await prepara(c, () => c.query(`INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, status) VALUES ($1, $2, 'pendente')`, [T, k.card]));
      expect(await pedidoDe(c, r1)).toMatchObject({ visto_em: null, visto_por: null });
      expect(await pedidoDe(c, orfao)).toMatchObject({ visto_em: null, visto_por: null });
      expect(await auditoria(c, k.card, DESCRICAO_AUTO)).toHaveLength(0);
    });
  });

  it("a ordem dos gatilhos nao importa: se o 'so 1 pendente' recusa o INSERT, a confirmacao do anterior e a Auditoria dela sao desfeitas junto (o resultado segue nao visto)", async () => {
    await cena(async (c, k) => {
      // pendente ja existente + um resultado nao visto do MESMO pedidor, inserido direto (status nao-pendente nao aciona a confirmacao automatica)
      await pedido(c, k.editor, k);
      const rec = await prepara(c, async () =>
        (
          await um<{ id: string }>(
            c,
            `INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, status, pedido_por, pedido_por_nome, decidido_em, motivo_decisao) VALUES ($1, $2, 'recusado', $3, 'Mural editor', now(), 'x') RETURNING id`,
            [T, k.card, k.editor],
          )
        ).id,
      );
      expect((await pedidoDe(c, rec)).visto_em).toBeNull(); // INSERT de status nao-pendente nao confirma ninguem
      // este INSERT, se passasse, confirmaria o `rec` (mesmo pedidor): o gatilho do anterior roda primeiro e a recusa do "so 1 pendente" desfaz tudo
      const e = await prepara(c, () =>
        tentaSql(c, `INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, status, pedido_por, pedido_por_nome) VALUES ($1, $2, 'pendente', $3, 'Mural editor')`, [T, k.card, k.editor]),
      );
      expect(e).toMatchObject({ code: "P0001", msg: "mural_troca_pendente_existe" });
      expect(await pedidoDe(c, rec)).toMatchObject({ visto_em: null, visto_por: null }); // o UPDATE do gatilho anterior foi desfeito com a recusa
      expect(await auditoria(c, k.card, DESCRICAO_AUTO)).toHaveLength(0); // e a Auditoria dele tambem
    });
  });
});

// ───────────────────────────────────────────── motivo ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): resultado da troca — o motivo da recusa continua la", () => {
  it("depois de confirmar, motivo_decisao, decidido_por_nome e decidido_em seguem no pedido (o quadro deixa de mostrar, o dado nao some)", async () => {
    await cena(async (c, k) => {
      const id = await recusado(c, k, {}, k.editor, "fora do mix da estacao");
      const antes = await pedidoDe(c, id);
      sucesso(await confirmar(c, k.editor, id));
      const depois = await pedidoDe(c, id);
      expect(depois).toMatchObject({ motivo_decisao: "fora do mix da estacao", decidido_por: k.aprova, decidido_por_nome: "Mural aprova", status: "recusado" });
      expect(depois.decidido_em).toEqual(antes.decidido_em);
      // a leitura do proprio usuario (RLS) traz as 3 colunas novas
      const r = await chama(c, k.editor, `SELECT status, motivo_decisao, visto_em, visto_por, visto_por_nome FROM public.mural_pedidos_troca WHERE id = $1`, [id]);
      expect(r.ok && r.rows[0]).toMatchObject({ status: "recusado", motivo_decisao: "fora do mix da estacao", visto_por: k.editor, visto_por_nome: "Mural editor" });
    });
  });
});

// ───────────────────────────────────────────── Auditoria ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): resultado da troca — Auditoria (entidade Mural, no historico do card)", () => {
  it("confirmar deixa o registro com o autor (quem confirmou), o texto e os dados; mesma_pessoa = true para quem pediu, false para o admin", async () => {
    await cena(async (c, k) => {
      const a = await recusado(c, k);
      sucesso(await confirmar(c, k.editor, a));
      const b = await aprovado(c, k);
      sucesso(await confirmar(c, k.admin, b));
      const rows = await auditoria(c, k.card);
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r.entidade === "Mural" && r.tabela === "mural_pedidos_troca" && r.modelo_id === k.card && r.tenant_id === T && r.verbo === "editou" && r.descricao === DESCRICAO)).toBe(true);
      expect(rows[0]).toMatchObject({ user_id: k.editor });
      expect(rows[0].dados).toEqual({ pedido_id: a, status: "recusado", mesma_pessoa: true });
      expect(rows[1]).toMatchObject({ user_id: k.admin });
      expect(rows[1].dados).toEqual({ pedido_id: b, status: "aprovado", mesma_pessoa: false });
    });
  });

  it("recusa de confirmar (sem permissao, sem resultado, inexistente) nao deixa registro", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      expect(erro(await confirmar(c, k.editor, id)).msg).toBe("mural_troca_sem_resultado"); // pendente
      sucesso(await decidir(c, k.aprova, id, false, "nao"));
      expect(erro(await confirmar(c, k.editor2, id)).msg).toBe("mural_sem_permissao_autor"); // outro editor
      expect(erro(await confirmar(c, k.leitor, id)).msg).toContain("sem_permissao_pagina"); // leitor
      expect(erro(await confirmar(c, k.outraLoja, id)).msg).toBe("nao_encontrado: mural_pedido"); // outra loja
      expect(await auditoria(c, k.card)).toHaveLength(0);
    });
  });
});

// ───────────────────────────────────────────── privilegios ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): resultado da troca — privilegios", () => {
  it("o _core e a funcao do gatilho: sem EXECUTE para PUBLIC, anon e authenticated; DEFINER com search_path=public", async () => {
    await cena(async (c) => {
      for (const sig of [CORE, GAT]) {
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

  it("a RPC: authenticated e service_role executam; anon e PUBLIC nao; DEFINER com search_path=public", async () => {
    await cena(async (c) => {
      const r = await um(
        c,
        `SELECT p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                has_function_privilege('service_role', p.oid, 'EXECUTE') AS srv, EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub
           FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
        [SIG],
      );
      expect(r).toMatchObject({ prosecdef: true, proconfig: ["search_path=public"], anon: false, auth: true, srv: true, pub: false });
    });
  });

  it("o anon chamando a RPC = 42501 permission denied; authenticated chamando o _core = 42501; o pedido nao muda", async () => {
    await cena(async (c, k) => {
      const id = await recusado(c, k);
      await c.query("SAVEPOINT anon_rpc");
      await c.query("SET LOCAL ROLE anon");
      let code = "";
      try {
        await c.query(`SELECT public.mural_confirmar_resultado_troca($1::uuid)`, [id]);
      } catch (e) {
        code = String((e as { code?: string }).code);
      }
      await c.query("ROLLBACK TO SAVEPOINT anon_rpc");
      await c.query("RESET ROLE");
      expect(code).toBe("42501");
      for (const u of [k.editor, k.admin]) expect(erro(await chama(c, u, `SELECT public._mural_confirmar_resultado_troca_core($1::uuid)`, [id])).code).toBe("42501");
      expect((await pedidoDe(c, id)).visto_em).toBeNull();
    });
  });

  it("a tabela segue como na 960000: authenticated so le (SELECT, as 3 colunas novas inclusive); gravar visto_* direto = 42501; anon nada; RLS ligada; REPLICA IDENTITY FULL; publicada; 1 policy permissiva", async () => {
    await cena(async (c, k) => {
      const id = await recusado(c, k);
      for (const u of [k.editor, k.admin]) {
        expect(erro(await chama(c, u, `UPDATE public.mural_pedidos_troca SET visto_em = now(), visto_por = '${u}' WHERE id = '${id}'`)).code, u).toBe("42501");
      }
      expect((await pedidoDe(c, id)).visto_em).toBeNull();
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

  it("as 3 colunas: visto_em timestamptz, visto_por uuid, visto_por_nome text, todas anulaveis e sem DEFAULT; a tabela segue sem gatilho de auditoria (fn_audit)", async () => {
    await cena(async (c) => {
      const cols = (
        await c.query(
          `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'mural_pedidos_troca' AND column_name = ANY($1::text[]) ORDER BY column_name`,
          [COLUNAS],
        )
      ).rows;
      expect(cols).toEqual([
        { column_name: "visto_em", data_type: "timestamp with time zone", is_nullable: "YES", column_default: null },
        { column_name: "visto_por", data_type: "uuid", is_nullable: "YES", column_default: null },
        { column_name: "visto_por_nome", data_type: "text", is_nullable: "YES", column_default: null },
      ]);
      expect(await um(c, `SELECT count(*)::int AS n FROM pg_trigger t WHERE t.tgrelid = 'public.mural_pedidos_troca'::regclass AND NOT t.tgisinternal AND t.tgfoid = 'public.fn_audit()'::regprocedure`)).toEqual({ n: 0 });
    });
  });

  it("as mensagens de RAISE das 3 funcoes sao SO ASCII; nenhuma cita nomes que travariam o _down_drop de outras frentes (mural_vagas e os helpers de outras releases)", async () => {
    await cena(async (c) => {
      for (const sig of TODAS) {
        const def = (await fnDef(c, sig))!;
        for (const m of def.matchAll(/RAISE EXCEPTION '([^']*)'/g)) expect(m[1], `${sig}: ${m[1]}`).toMatch(/^[\x20-\x7e]*$/);
      }
      const r = await c.query(
        `SELECT p.oid::regprocedure::text AS f FROM pg_proc p
          WHERE p.oid = ANY($1::regprocedure[])
            AND p.prosrc ~ '\\y(mural_vagas|_modelo_colecao_rotulo|_modelo_eh_reprovado|lancamento_opcoes|opcoes_colecao_modelos|_lacrado_card|_kanban_cond_modulos|_kanban_cond_na|audit_log|modelos)\\y'`,
        [TODAS],
      );
      expect(r.rows).toEqual([]);
    });
  });
});

// ───────────────────────────────────────────── inversos ─────────────────────────────────────────────
/** Como `cena`, mas com a 980000 DESFEITA (se esta viva): os inversos testados aqui sao os da 970000/960000, que RECUSAM enquanto a 980000 esta viva (LIFO: o `_down` dela vem antes; mural-troca-ajustes.test.ts prova a recusa). */
async function cenaInv(fn: (c: Client, k: K) => Promise<void>): Promise<void> {
  await cena(async (c, k) => {
    await volta980SePreciso(c);
    await fn(c, k);
  });
}

describe.skipIf(!RODA)("Mural (banco): resultado da troca — inversos (_down neutraliza; _down_drop apaga)", () => {
  const confirma = (c: Client) => c.query(`SET LOCAL app.confirmo_apagar_mural_troca_visto = 'sim'`);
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

  it("_down NEUTRALIZA: a RPC e o _core recusam (mural_desativado), o gatilho vira passa-direto; colunas, indice, dados e o gatilho FICAM; a 960000 segue; reaplicar a ida revive", async () => {
    await cenaInv(async (c, k) => {
      const r1 = await recusado(c, k);
      sucesso(await confirmar(c, k.editor, r1)); // um dado em visto_*
      const r2 = await recusado(c, k, { sub: k.subB, semana: "1" }); // um nao visto
      expect(await muralViva(c, "970000")).toBe(true);
      await aplicarArquivo(c, M.down);
      expect(await muralViva(c, "970000")).toBe(false);
      expect(await muralViva(c, "960000")).toBe(true);
      expect(await fnDef(c, SIG)).toContain(MARCA_NEUTRO);
      expect(await fnDef(c, CORE)).toContain(MARCA_NEUTRO);
      expect(await fnDef(c, GAT)).not.toContain("visto");
      expect(await colunas(c)).toEqual(COLUNAS.slice().sort());
      expect(await indiceExiste(c)).toBe(true);
      expect(await nGatilhos(c)).toBe(1); // o gatilho em si FICA (so a funcao vira passa-direto)
      expect((await pedidoDe(c, r1)).visto_por).toBe(k.editor);
      for (const sig of [CORE, GAT]) expect(await um(c, `SELECT has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') AS x`, [sig])).toEqual({ x: false });
      expect(erro(await confirmar(c, k.editor, r2))).toMatchObject({ code: "P0001", msg: "mural_desativado" });
      expect((await pedidoDe(c, r2)).visto_em).toBeNull();
      // passa-direto: um novo pedido (a 960000 segue viva) NAO confirma o anterior
      await pedido(c, k.editor, k, { sub: k.subB, semana: "2" });
      expect((await pedidoDe(c, r2)).visto_em).toBeNull();
      // reaplicar a ida revive: a RPC volta a confirmar (o nao visto sai do quadro)
      await aplicarArquivo(c, M.mig);
      expect(await muralViva(c, "970000")).toBe(true);
      sucesso(await confirmar(c, k.editor, r2));
      expect((await pedidoDe(c, r2)).visto_por).toBe(k.editor);
    });
  });

  it("_down e idempotente (2x) e recusa texto inesperado de uma das funcoes (outra frente mexeu)", async () => {
    await cenaInv(async (c) => {
      await aplicarArquivo(c, M.down);
      await aplicarArquivo(c, M.down);
      await aplicarArquivo(c, M.mig);
      const def = (await fnDef(c, GAT))!;
      const fim = def.lastIndexOf("$function$");
      await c.query(`${def.slice(0, fim)}\n-- mexida pelo teste\n${def.slice(fim)}`);
      const e = await tenta(c, M.down);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_resultado_down/);
    });
  });

  it("_down recusa se a ida nao esta aplicada (funcao ausente)", async () => {
    await cenaInv(async (c) => {
      await aplicarArquivo(c, M.down);
      await confirma(c);
      await aplicarArquivo(c, M.downDrop);
      const e = await tenta(c, M.down);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_resultado_down/);
    });
  });

  it("reaplicar a ida 2x nao muda nada: mesmo md5 das 3 funcoes, mesma ACL, mesmo gatilho, mesmas colunas e indices, 1 policy, 1 publicacao, linhas intactas", async () => {
    await cenaInv(async (c, k) => {
      const id = await recusado(c, k);
      sucesso(await confirmar(c, k.editor, id));
      const retrato = async (): Promise<unknown> =>
        um(
          c,
          `SELECT (SELECT string_agg(p.oid::regprocedure::text || '=' || md5(pg_get_functiondef(p.oid)) || '=' || coalesce(p.proacl::text, ''), ';' ORDER BY p.oid::regprocedure::text)
                     FROM pg_proc p WHERE p.oid = ANY($1::regprocedure[])) AS fns,
                  (SELECT string_agg(tgname || '=' || pg_get_triggerdef(oid), ';' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.mural_pedidos_troca'::regclass AND NOT tgisinternal) AS gatilhos,
                  (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca') AS policies,
                  (SELECT count(*)::int FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_pedidos_troca') AS pub,
                  (SELECT relacl::text FROM pg_class WHERE oid = 'public.mural_pedidos_troca'::regclass) AS acl,
                  (SELECT relreplident::text FROM pg_class WHERE oid = 'public.mural_pedidos_troca'::regclass) AS replident,
                  (SELECT string_agg(indexname || '=' || indexdef, ';' ORDER BY indexname) FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca') AS indices,
                  (SELECT string_agg(column_name || ':' || data_type, ';' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_pedidos_troca') AS cols,
                  (SELECT count(*)::int FROM public.mural_pedidos_troca WHERE visto_por IS NOT NULL AND modelo_id = $2) AS vistos,
                  (SELECT count(*)::int FROM public.mural_pedidos_troca WHERE modelo_id = $2) AS linhas`,
          [TODAS, k.card],
        );
      const antes = await retrato();
      expect(antes).toMatchObject({ policies: 1, pub: 1, replident: "f", vistos: 1, linhas: 1 });
      await aplicarArquivo(c, M.mig);
      await aplicarArquivo(c, M.mig);
      expect(await retrato()).toEqual(antes);
      expect((await pedidoDe(c, id)).visto_por).toBe(k.editor);
    });
  });

  it("reaplicar a ida sobre o NEUTRO do _down tambem passa e deixa o mesmo md5 do DEPOIS", async () => {
    await cenaInv(async (c) => {
      const antes = await md5Todas(c);
      expect(antes.every((m) => m)).toBe(true);
      await aplicarArquivo(c, M.down);
      expect(await md5Todas(c)).not.toEqual(antes);
      await aplicarArquivo(c, M.mig);
      expect(await md5Todas(c)).toEqual(antes);
    });
  });

  it("a ida RECUSA (mural_resultado_dep) se a 960000 esta neutralizada, se o pedir ou o decidir da 960000 mudaram, se a tabela sumiu, ou se uma funcao da 970000 ja existe com texto inesperado", async () => {
    // 960000 neutralizada (o _down dela): o pedir e o decidir viram o texto NEUTRO
    await cenaInv(async (c) => {
      await aplicarArquivo(c, M.down);
      await aplicarArquivo(c, M960.down);
      const e = await tenta(c, M.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_resultado_dep/);
      expect(await muralViva(c, "970000")).toBe(false);
    });
    // o pedir e o decidir mudados por outra frente
    for (const [sig, nome] of [
      ["public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)", "_mural_pedir_troca_core"],
      ["public._mural_decidir_troca_core(uuid,boolean,text)", "_mural_decidir_troca_core"],
    ] as const) {
      await cenaInv(async (c) => {
        const def = (await fnDef(c, sig))!;
        const fim = def.lastIndexOf("$function$");
        await c.query(`${def.slice(0, fim)}\n-- mexida por outra frente\n${def.slice(fim)}`);
        const e = await tenta(c, M.mig);
        expect(e?.code, nome).toBe("P0001");
        expect(e?.msg, nome).toMatch(new RegExp(`^mural_resultado_dep: .*${nome}`));
      });
    }
    // a tabela sumiu (a 960000 inteira foi desinstalada, LIFO)
    await cenaInv(async (c) => {
      await aplicarArquivo(c, M.down);
      await confirma(c); // a tabela tem pedidos ja confirmados (de outra loja): apagar as colunas exige a confirmacao
      await aplicarArquivo(c, M.downDrop);
      await aplicarArquivo(c, M960.down);
      await c.query(`SET LOCAL app.confirmo_apagar_mural_pedidos_troca = 'sim'`);
      await aplicarArquivo(c, M960.downDrop);
      expect((await um<{ t: boolean }>(c, `SELECT to_regclass('public.mural_pedidos_troca') IS NOT NULL AS t`)).t).toBe(false);
      const e = await tenta(c, M.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_resultado_dep/);
    });
    // uma funcao da 970000 com texto inesperado
    await cenaInv(async (c) => {
      const def = (await fnDef(c, CORE))!;
      const fim = def.lastIndexOf("$function$");
      await c.query(`${def.slice(0, fim)}\n-- mexida por outra frente\n${def.slice(fim)}`);
      const e = await tenta(c, M.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_resultado_dep: public\._mural_confirmar_resultado_troca_core/);
    });
  });

  it("_down_drop RECUSA enquanto a ida esta viva (funcoes nao neutras) e enquanto outra funcao citar o pedido e as colunas novas", async () => {
    await cenaInv(async (c) => {
      const vivo = await tenta(c, M.downDrop);
      expect(vivo?.code).toBe("P0001");
      expect(vivo?.msg).toMatch(/^mural_resultado_down_drop/);
      await aplicarArquivo(c, M.down);
      await c.query(`CREATE FUNCTION public._mural_teste_cita() RETURNS bigint LANGUAGE sql AS $f$ SELECT count(*) FROM public.mural_pedidos_troca WHERE visto_em IS NULL $f$`);
      await confirma(c);
      const cita = await tenta(c, M.downDrop);
      expect(cita?.code).toBe("P0001");
      expect(cita?.msg).toMatch(/^mural_resultado_down_drop/);
      expect(await colunas(c)).toEqual(COLUNAS.slice().sort());
      expect(await nGatilhos(c)).toBe(1);
    });
  });

  it("_down_drop com DADO gravado nas colunas e SEM a confirmacao recusa tudo (nada e apagado); com a confirmacao apaga gatilho, 3 funcoes, indice e as 3 colunas; a tabela, os pedidos e a 960000 ficam", async () => {
    await cenaInv(async (c, k) => {
      const r1 = await recusado(c, k);
      sucesso(await confirmar(c, k.editor, r1)); // dado em visto_*
      await aplicarArquivo(c, M.down);
      // sem a confirmacao: recusa ANTES de apagar qualquer coisa
      const sem = await tenta(c, M.downDrop);
      expect(sem?.code).toBe("P0001");
      expect(sem?.msg).toMatch(/^mural_resultado_down_drop/);
      expect(sem?.msg).toContain("app.confirmo_apagar_mural_troca_visto");
      for (const sig of TODAS) expect(await fnDef(c, sig), sig).not.toBeNull();
      expect(await colunas(c)).toEqual(COLUNAS.slice().sort());
      expect(await indiceExiste(c)).toBe(true);
      expect(await nGatilhos(c)).toBe(1);
      // com a confirmacao
      await confirma(c);
      await aplicarArquivo(c, M.downDrop);
      for (const sig of TODAS) expect(await fnDef(c, sig), sig).toBeNull();
      expect(await colunas(c)).toEqual([]);
      expect(await indiceExiste(c)).toBe(false);
      expect(await nGatilhos(c)).toBe(0);
      expect(await pedidoDe(c, r1)).toMatchObject({ status: "recusado", motivo_decisao: "fora do mix" }); // a tabela e os pedidos ficam
      // a 960000 segue inteira: pedir, cancelar e decidir funcionam
      const novo = await pedido(c, k.editor, k, { sub: k.subB, semana: "1" });
      sucesso(await cancelar(c, k.editor, novo));
      expect(await muralViva(c, "960000")).toBe(true);
      expect(await muralViva(c, "970000")).toBe(false);
      // idempotente: de novo (sem nada para apagar) passa
      await aplicarArquivo(c, M.downDrop);
    });
  });

  it("_down_drop SEM dado nas colunas apaga sem a confirmacao (nada se perde); depois dele a ida volta limpa, com as colunas vazias", async () => {
    await cenaInv(async (c, k) => {
      const r1 = await recusado(c, k); // nao visto
      // a cena tem um pedido ja confirmado de OUTRA loja (como a previa): zera os visto_* de TODAS as linhas, nesta txn, para as 3 colunas so terem NULL
      await prepara(c, () => c.query(`UPDATE public.mural_pedidos_troca SET visto_em = NULL, visto_por = NULL, visto_por_nome = NULL`));
      await aplicarArquivo(c, M.down);
      await aplicarArquivo(c, M.downDrop);
      expect(await colunas(c)).toEqual([]);
      expect(await indiceExiste(c)).toBe(false);
      await aplicarArquivo(c, M.mig);
      expect(await muralViva(c, "970000")).toBe(true);
      expect(await colunas(c)).toEqual(COLUNAS.slice().sort());
      expect(await indiceExiste(c)).toBe(true);
      expect(await nGatilhos(c)).toBe(1);
      sucesso(await confirmar(c, k.editor, r1));
      expect((await pedidoDe(c, r1)).visto_por).toBe(k.editor);
    });
  });

  it("se a tabela dos pedidos cair (a 960000 inteira, com a confirmacao dela) as colunas visto_* vao junto, e o _down_drop da 970000 ainda roda (sem tabela, so tira o que sobrou)", async () => {
    await cenaInv(async (c) => {
      await aplicarArquivo(c, M.down);
      await aplicarArquivo(c, M960.down);
      await c.query(`SET LOCAL app.confirmo_apagar_mural_pedidos_troca = 'sim'`);
      await aplicarArquivo(c, M960.downDrop);
      expect((await um<{ t: boolean }>(c, `SELECT to_regclass('public.mural_pedidos_troca') IS NOT NULL AS t`)).t).toBe(false);
      expect(await nGatilhos(c)).toBe(0);
      await aplicarArquivo(c, M.downDrop); // sem tabela e sem a confirmacao das colunas: nao ha dado para perder
      for (const sig of TODAS) expect(await fnDef(c, sig), sig).toBeNull();
    });
  });

  it("ordem LIFO: o _down_drop da 960000 RECUSA enquanto as funcoes da 970000 estao vivas (citam o pedido); depois do _down da 970000 ele passa, e o _down_drop da 970000 ainda roda", async () => {
    await cenaInv(async (c) => {
      await aplicarArquivo(c, M960.down); // errado: o inverso da 960000 antes do da 970000
      const preso = await tenta(c, M960.downDrop);
      expect(preso?.code).toBe("P0001");
      expect(preso?.msg).toMatch(/^mural_down_drop: outras funcoes citam public\.mural_pedidos_troca/);
      expect(preso?.msg).toContain("mural_confirmar_resultado_troca");
      await aplicarArquivo(c, M.down); // certo: o da 970000 primeiro
      await aplicarArquivo(c, M960.downDrop);
      expect(await fnDef(c, "public.mural_pedir_troca(uuid,uuid,uuid,text,text)")).toBeNull();
      await confirma(c); // a tabela tem pedidos ja confirmados (de outra loja)
      await aplicarArquivo(c, M.downDrop); // sem a 960000: segue passando
      for (const sig of TODAS) expect(await fnDef(c, sig), sig).toBeNull();
      expect(await colunas(c)).toEqual([]);
    });
  });
});
