// MURAL em Estilo & Engenharia (Parte 3, Tarefa 16D, BANCO) — migration 20261231980000_mural_troca_ajustes_dono (+ _down e _down_drop em supabase/rollback/).
// Ajustes do dono depois de testar a previa, so no TEXTO de 2 funcoes da 960000 (_mural_pedir_troca_core e _mural_decidir_troca_core; wrappers, tabela e gatilhos nao mudam):
//   1) peca LACRADA deixa de bloquear (pede e aprova); 2) o LANCAMENTO REAL bloqueia (`lancado` OU `data_lancamento_real` preenchida), no pedir e no aprovar;
//   3) o motivo do PEDIDO e obrigatorio; 4) o destino "SEM LANCAMENTO" (semana vazia) vale: o card aprovado fica com semana NULL e data_lancamento NULL, o aviso e NULL, o produto espelho recebe semana NULL.
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); a 980000 entra DENTRO da txn pelo `aplica980` (mig-txn: sem BEGIN/COMMIT, NUNCA \i). Com a copia ja tendo a 980000 (ou MURAL_TXN=1) o `aplica980` pula.
// A copia tem 940000/960000/970000 aplicadas e pedidos reais da previa (de OUTRA loja): toda contagem filtra a Loja Teste. Usuario COMUM (so o `admin` e tenant_admin). Erros ASCII `prefixo: detalhe`.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { MURAL_ARQ, aplicaMural, voltaMuralSePreciso, semeiaMural, concedeMural, chama, erro, sucesso, type CenaMural, type Res } from "./mural-helpers";
import { ARQ_980, PEDIR_CORE, DECIDIR_CORE, MD5_960, MD5_980, md5Funcao, viva980, aplica980, volta980SePreciso } from "./mural-ajustes-helpers";

const RODA = hasDb && ehBancoLocal();
const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;
const M960 = MURAL_ARQ["960000"];
const M970 = MURAL_ARQ["970000"];
const MOTIVO = "motivo do teste";

/** Mais 2 pessoas da cena (as mesmas do mural-troca.test.ts): so a secao de aprovar, e quem edita E aprova. */
const U = {
  aprova: "0b0b0b0b-0000-4000-8000-000000940007",
  editaAprova: "0b0b0b0b-0000-4000-8000-000000940008",
} as const;
type K = CenaMural & { aprova: string; editaAprova: string };

/** Cada caso: txn nova, 940000/(950000)/960000/970000 e a 980000 vivas NESTA txn, a cena semeada e o `card` na colecao PV, subcolecao A, lancamento 1 (data 2027-02-18). */
async function cena(fn: (c: Client, k: K) => Promise<void>): Promise<void> {
  await withTx(async (c) => {
    await aplicaMural(c, "970000");
    await voltaMuralSePreciso(c, "992000"); // a 992000 (permissao propria) so e testada em mural-permissao*; aqui sai da txn (ela e a ultima da LIFO: com ela viva, a ida e o `_down` antigos recusam). No-op se nao esta viva
    await aplica980(c);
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
      // as chaves novas E as antigas do Mural (vale antes e depois da 992000): `aprova` SO aprova; `editaAprova` edita E aprova
      await concedeMural(c, U.aprova, T, "aprovador");
      await concedeMural(c, U.editaAprova, T, "editorCompleto");
      await concedeMural(c, U.editaAprova, T, "aprovador");
      await c.query(`UPDATE public.modelos SET subcolecao = 'A', semana = '1', data_lancamento = '2027-02-18' WHERE id = $1`, [k.card]);
    });
    await fn(c, { ...k, aprova: U.aprova, editaAprova: U.editaAprova });
  });
}

type PedirArgs = { card?: string; colecao?: string | null; sub?: string | null; semana?: string | null; motivo?: string | null };
/** Padrao: o card (A, lancamento 1) pede a subcolecao B, lancamento 2, COM motivo (o motivo agora e obrigatorio). */
const pedir = (c: Client, user: string | null, k: K, o: PedirArgs = {}): Promise<Res> =>
  chama(c, user, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS id`, [
    o.card ?? k.card,
    o.colecao === undefined ? k.colecao : o.colecao,
    o.sub === undefined ? k.subB : o.sub,
    o.semana === undefined ? "2" : o.semana,
    o.motivo === undefined ? MOTIVO : o.motivo,
  ]);
const pedido = async (c: Client, user: string, k: K, o: PedirArgs = {}): Promise<string> => sucesso<string>(await pedir(c, user, k, o));
const decidir = (c: Client, user: string | null, id: string, aprovar: boolean, motivo: string | null = null): Promise<Res> =>
  chama(c, user, `SELECT public.mural_decidir_troca($1::uuid,$2::boolean,$3::text) AS r`, [id, aprovar, motivo]);
const cancelar = (c: Client, user: string | null, id: string): Promise<Res> => chama(c, user, `SELECT public.mural_cancelar_troca($1::uuid)`, [id]);

const cardDe = (c: Client, id: string) =>
  um(c, `SELECT colecao_id, colecao, subcolecao, semana, to_char(data_lancamento, 'YYYY-MM-DD') AS data_lancamento, lacrado FROM public.modelos WHERE id = $1`, [id]);
const pedidoDe = (c: Client, id: string) => um(c, `SELECT * FROM public.mural_pedidos_troca WHERE id = $1`, [id]);
const nPedidos = async (c: Client, filtro = `tenant_id = '${T}'`, p: unknown[] = []): Promise<number> =>
  (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.mural_pedidos_troca WHERE ${filtro}`, p)).n;
const auditoria = async (c: Client, card: string): Promise<any[]> =>
  (await c.query(`SELECT acao, verbo, entidade, tabela, descricao, dados, user_id, tenant_id FROM public.audit_log WHERE tabela = 'mural_pedidos_troca' AND registro_id = $1 ORDER BY ctid`, [card])).rows;
/** Escrita de PREPARACAO sem JWT (como migration/psql): lacre, lancado, data real, Integracao… */
const prepara = <R>(c: Client, fn: () => Promise<R>): Promise<R> => semJwt(c, fn);
const fnDef = async (c: Client, sig: string): Promise<string | null> => (await um<{ d: string | null }>(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [sig])).d;
const tenta = async (c: Client, arq: string): Promise<{ code: string; msg: string } | null> => {
  await c.query("SAVEPOINT inv980");
  try {
    await aplicarArquivo(c, arq);
    await c.query("RELEASE SAVEPOINT inv980");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT inv980");
    await c.query("RELEASE SAVEPOINT inv980");
    return { code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  }
};

/** Um card COMPRADO (revenda/importado) com o produto espelho, na colecao PV, subcolecao A, lancamento 1, com data. */
async function comprado(c: Client, k: K, tabela: "produtos_acabados" | "produtos_importados", origem: "revenda" | "importado"): Promise<{ modelo: string; produto: string }> {
  return prepara(c, async () => {
    const modelo = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao, subcolecao, semana, data_lancamento) VALUES ($1, $2, $3, $4, 1, 'A', '1', '2027-02-18') RETURNING id`,
        [T, `MURAL comprado ${origem} ajustes`, origem, k.colecao],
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
}

// ───────────────────────────────────────────── 1) lacrado deixa de bloquear ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): ajustes do dono — peca LACRADA deixa de bloquear", () => {
  it("card interno lacrado pede e aprova: o card muda de lugar e segue lacrado", async () => {
    await cena(async (c, k) => {
      await prepara(c, () => c.query(`UPDATE public.modelos SET lacrado = true WHERE id = $1`, [k.card]));
      const id = await pedido(c, k.editor, k);
      expect(sucesso<any>(await decidir(c, k.aprova, id, true))).toEqual({ status: "aprovado", aviso: null });
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "B", semana: "2", data_lancamento: "2027-05-05", lacrado: true });
    });
  });

  it.each([
    ["produtos_acabados", "revenda"],
    ["produtos_importados", "importado"],
  ] as const)("card comprado lacrado (%s): pede, aprova e o produto espelho acompanha (a grade fechada nao olha lugar)", async (tabela, origem) => {
    await cena(async (c, k) => {
      const { modelo, produto } = await comprado(c, k, tabela, origem);
      await prepara(c, () => c.query(`UPDATE public.modelos SET lacrado = true WHERE id = $1`, [modelo]));
      const id = await pedido(c, k.editor, k, { card: modelo, colecao: k.colecaoOutra, sub: k.subOutra, semana: "1" });
      sucesso(await decidir(c, k.aprova, id, true));
      expect(await um(c, `SELECT colecao_id, subcolecao, semana FROM public.${tabela} WHERE id = $1`, [produto])).toEqual({ colecao_id: k.colecaoOutra, subcolecao: "X", semana: "1" });
      expect(await cardDe(c, modelo)).toMatchObject({ colecao_id: k.colecaoOutra, subcolecao: "X", semana: "1", lacrado: true });
    });
  });

  it("pedido pendente de card que foi lacrado DEPOIS do pedido tambem aprova", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      await prepara(c, () => c.query(`UPDATE public.modelos SET lacrado = true WHERE id = $1`, [k.card]));
      expect(sucesso<any>(await decidir(c, k.aprova, id, true)).status).toBe("aprovado");
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "B", semana: "2", lacrado: true });
    });
  });

  it("o texto novo das 2 funcoes nao cita mais o lacre: nem o codigo de erro nem a coluna", async () => {
    await cena(async (c) => {
      for (const sig of [PEDIR_CORE, DECIDIR_CORE]) {
        const def = (await fnDef(c, sig))!;
        expect(def, sig).not.toMatch(/lacrad/i);
      }
    });
  });
});

// ───────────────────────────────────────────── 2) o lancamento real bloqueia ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): ajustes do dono — o LANCAMENTO REAL bloqueia", () => {
  it.each([
    ["lancado = true", `UPDATE public.modelos SET lancado = true WHERE id = $1`],
    ["data_lancamento_real preenchida", `UPDATE public.modelos SET data_lancamento_real = '2027-01-10' WHERE id = $1`],
    ["as duas", `UPDATE public.modelos SET lancado = true, data_lancamento_real = '2027-01-10' WHERE id = $1`],
  ])("PEDIR recusa o card com %s (mural_troca_lancado); nada e gravado", async (nome, sql) => {
    await cena(async (c, k) => {
      await prepara(c, () => c.query(sql, [k.card]));
      expect(erro(await pedir(c, k.editor, k)), nome).toEqual({ code: "P0001", msg: "mural_troca_lancado" });
      expect(await nPedidos(c)).toBe(0);
    });
  });

  it("sem lancado e sem data real o card pede normalmente (data real vazia nao trava)", async () => {
    await cena(async (c, k) => {
      await prepara(c, () => c.query(`UPDATE public.modelos SET lancado = false, data_lancamento_real = NULL WHERE id = $1`, [k.card]));
      expect(await pedido(c, k.editor, k)).toBeTruthy();
    });
  });

  it.each([
    ["lancado = true", `UPDATE public.modelos SET lancado = true WHERE id = $1`],
    ["data_lancamento_real preenchida", `UPDATE public.modelos SET data_lancamento_real = '2027-01-10' WHERE id = $1`],
  ])("APROVAR recusa o card que ficou com %s DEPOIS do pedido: o pedido segue pendente, o card nao muda; recusar continua possivel", async (nome, sql) => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      await prepara(c, () => c.query(sql, [k.card]));
      expect(erro(await decidir(c, k.aprova, id, true)), nome).toEqual({ code: "P0001", msg: "mural_troca_lancado" });
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "A", semana: "1", data_lancamento: "2027-02-18" });
      expect(sucesso<any>(await decidir(c, k.aprova, id, false, "ja lancou")).status).toBe("recusado");
    });
  });

  it("a Integracao (integravel e integrado) continua travando, no pedir e no aprovar", async () => {
    for (const estado of ["integravel", "integrado"]) {
      await cena(async (c, k) => {
        await prepara(c, () => c.query(`INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado) VALUES ($1, $2, $3)`, [T, k.card, estado]));
        expect(erro(await pedir(c, k.editor, k)), estado).toEqual({ code: "P0001", msg: "mural_troca_integracao" });
      });
      await cena(async (c, k) => {
        const id = await pedido(c, k.editor, k);
        await prepara(c, () => c.query(`INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado) VALUES ($1, $2, $3)`, [T, k.card, estado]));
        expect(erro(await decidir(c, k.aprova, id, true)), estado).toEqual({ code: "P0001", msg: "mural_troca_integracao" });
      });
    }
  });
});

// ───────────────────────────────────────────── 3) motivo do pedido obrigatorio ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): ajustes do dono — o MOTIVO do pedido e obrigatorio", () => {
  it.each([[null], [""], ["   "]])("pedir com motivo %j = P0001 mural_troca_motivo_obrigatorio; nada e gravado", async (motivo) => {
    await cena(async (c, k) => {
      expect(erro(await pedir(c, k.editor, k, { motivo }))).toEqual({ code: "P0001", msg: "mural_troca_motivo_obrigatorio" });
      expect(await nPedidos(c)).toBe(0);
    });
  });

  it("com motivo grava o motivo sem espacos nas pontas; 600 letras sao cortadas em 500; a Auditoria traz o motivo", async () => {
    await cena(async (c, k) => {
      const a = await pedido(c, k.editor, k, { motivo: "  quero B  " });
      expect((await pedidoDe(c, a)).motivo).toBe("quero B");
      sucesso(await cancelar(c, k.editor, a));
      const b = await pedido(c, k.editor, k, { motivo: `  ${"x".repeat(600)}  ` });
      expect((await pedidoDe(c, b)).motivo).toBe("x".repeat(500));
      const aud = (await auditoria(c, k.card)).filter((r) => r.descricao === "Pedido de troca de lancamento");
      expect(aud).toHaveLength(2);
      expect(aud[0].dados).toMatchObject({ motivo: "quero B" });
    });
  });

  it("ordem das recusas do pedir: card inexistente (P0002) -> lancado -> Integracao -> motivo -> destino invalido -> destino igual", async () => {
    await cena(async (c, k) => {
      const inexistente = "0b0b0b0b-0000-4000-8000-0000009499ff";
      // sem motivo e card inexistente: o P0002 vem antes (sem oraculo)
      expect(erro(await pedir(c, k.editor, k, { card: inexistente, motivo: null }))).toEqual({ code: "P0002", msg: "nao_encontrado: modelo" });
      // sem motivo e destino invalido: o motivo vem antes do destino
      expect(erro(await pedir(c, k.editor, k, { colecao: null, motivo: null })).msg).toBe("mural_troca_motivo_obrigatorio");
      // sem motivo e destino igual: o motivo vem antes
      expect(erro(await pedir(c, k.editor, k, { sub: k.subA, semana: "1", motivo: null })).msg).toBe("mural_troca_motivo_obrigatorio");
      // com motivo, o destino invalido e o igual voltam a aparecer
      expect(erro(await pedir(c, k.editor, k, { colecao: null })).msg).toBe("mural_troca_destino_invalido");
      expect(erro(await pedir(c, k.editor, k, { sub: k.subA, semana: "1" })).msg).toBe("mural_troca_destino_igual");
      // card lancado e sem motivo: o lancado vem antes do motivo
      await prepara(c, () => c.query(`UPDATE public.modelos SET lancado = true WHERE id = $1`, [k.card]));
      expect(erro(await pedir(c, k.editor, k, { motivo: null })).msg).toBe("mural_troca_lancado");
      await prepara(c, async () => {
        await c.query(`UPDATE public.modelos SET lancado = false WHERE id = $1`, [k.card]);
        await c.query(`INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado) VALUES ($1, $2, 'integravel')`, [T, k.card]);
      });
      expect(erro(await pedir(c, k.editor, k, { motivo: null })).msg).toBe("mural_troca_integracao");
      expect(await nPedidos(c)).toBe(0);
    });
  });

  it("recusar continua pedindo motivo (o mesmo codigo) e aprovar NAO pede motivo", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k);
      for (const m of [null, "", "   "]) expect(erro(await decidir(c, k.aprova, id, false, m)).msg).toBe("mural_troca_motivo_obrigatorio");
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      expect(sucesso<any>(await decidir(c, k.aprova, id, true, null)).status).toBe("aprovado");
    });
  });
});

// ───────────────────────────────────────────── 4) destino "sem lancamento" ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): ajustes do dono — destino SEM LANCAMENTO", () => {
  it.each([[null], [""], ["   "]])("pedir com lancamento %j: vale e grava para_semana NULL", async (semana) => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k, { semana });
      expect(await pedidoDe(c, id)).toMatchObject({ status: "pendente", para_colecao_id: k.colecao, para_subcolecao_id: k.subB, para_subcolecao_nome: "B", para_semana: null, de_semana: "1", motivo: MOTIVO });
    });
  });

  it("lancamento que veio e nao e inteiro positivo segue invalido (abc, 02, 0, -1, 10 digitos, decimal)", async () => {
    await cena(async (c, k) => {
      for (const semana of ["abc", "02", "0", "-1", "1234567890", "1.5", "1 2"]) {
        expect(erro(await pedir(c, k.editor, k, { semana })), semana).toEqual({ code: "P0001", msg: "mural_troca_destino_invalido" });
      }
      expect(await nPedidos(c)).toBe(0);
    });
  });

  it("a colecao do destino segue obrigatoria mesmo sem lancamento (colecao nula, inexistente ou de outra loja = destino invalido)", async () => {
    await cena(async (c, k) => {
      const inexistente = "0b0b0b0b-0000-4000-8000-0000009499ff";
      for (const colecao of [null, inexistente, k.colecaoOutraLoja]) {
        expect(erro(await pedir(c, k.editor, k, { colecao, sub: null, semana: null })).msg).toBe("mural_troca_destino_invalido");
      }
      expect(erro(await pedir(c, k.editor, k, { sub: k.subOutra, semana: null })).msg).toBe("mural_troca_destino_invalido"); // subcolecao de OUTRA colecao
    });
  });

  it("APROVAR para sem lancamento: o card fica com semana NULL e data_lancamento NULL (a data de A/1 e a da subcolecao B nao valem), aviso NULL", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k, { semana: null }); // B tem data na subcolecao (2027-05-05): provaria que a data NAO vem de la
      expect(sucesso<any>(await decidir(c, k.aprova, id, true))).toEqual({ status: "aprovado", aviso: null });
      expect(await cardDe(c, k.card)).toMatchObject({ colecao_id: k.colecao, subcolecao: "B", semana: null, data_lancamento: null });
      expect(await pedidoDe(c, id)).toMatchObject({ status: "aprovado", para_semana: null, decidido_por: k.aprova });
    });
  });

  it("sem subcolecao + sem lancamento: o card fica dentro da colecao, sem subcolecao, sem semana e sem data", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k, { sub: null, semana: "" });
      expect(await pedidoDe(c, id)).toMatchObject({ para_subcolecao_id: null, para_subcolecao_nome: null, para_semana: null });
      expect(sucesso<any>(await decidir(c, k.aprova, id, true))).toEqual({ status: "aprovado", aviso: null });
      expect(await cardDe(c, k.card)).toMatchObject({ colecao_id: k.colecao, subcolecao: null, semana: null, data_lancamento: null });
    });
  });

  it("para OUTRA colecao sem lancamento (poder de venda e orcamento): a colecao e o nome mudam, semana e data ficam NULL", async () => {
    await cena(async (c, k) => {
      const a = await pedido(c, k.editor, k, { colecao: k.colecaoOutra, sub: k.subOutra, semana: null });
      sucesso(await decidir(c, k.aprova, a, true));
      expect(await cardDe(c, k.card)).toMatchObject({ colecao_id: k.colecaoOutra, colecao: expect.stringMatching(/^MURAL OUTRA /), subcolecao: "X", semana: null, data_lancamento: null });
    });
    await cena(async (c, k) => {
      const b = await pedido(c, k.editor, k, { colecao: k.colecaoOrc, sub: null, semana: null }); // a colecao de orcamento tem data na semana 1: nao vale sem lancamento
      expect(sucesso<any>(await decidir(c, k.aprova, b, true))).toEqual({ status: "aprovado", aviso: null });
      expect(await cardDe(c, k.card)).toMatchObject({ colecao_id: k.colecaoOrc, subcolecao: null, semana: null, data_lancamento: null });
    });
  });

  it.each([
    ["produtos_acabados", "revenda"],
    ["produtos_importados", "importado"],
  ] as const)("card comprado (%s): o produto espelho recebe semana NULL junto", async (tabela, origem) => {
    await cena(async (c, k) => {
      const { modelo, produto } = await comprado(c, k, tabela, origem);
      const id = await pedido(c, k.editor, k, { card: modelo, colecao: k.colecaoOutra, sub: k.subOutra, semana: null });
      sucesso(await decidir(c, k.aprova, id, true));
      expect(await um(c, `SELECT colecao_id, subcolecao, semana FROM public.${tabela} WHERE id = $1`, [produto])).toEqual({ colecao_id: k.colecaoOutra, subcolecao: "X", semana: null });
      expect(await cardDe(c, modelo)).toMatchObject({ colecao_id: k.colecaoOutra, semana: null, data_lancamento: null });
    });
  });

  it("card interno sem lancamento (de NULL) pede um lancamento e recebe a data do destino; e volta para sem lancamento", async () => {
    await cena(async (c, k) => {
      const ida = await pedido(c, k.editor, k, { card: k.cardV2, sub: k.subA, semana: "2" });
      expect(await pedidoDe(c, ida)).toMatchObject({ de_semana: null, para_semana: "2" });
      sucesso(await decidir(c, k.aprova, ida, true));
      expect(await cardDe(c, k.cardV2)).toMatchObject({ subcolecao: "A", semana: "2", data_lancamento: "2027-03-04" });
      const volta = await pedido(c, k.editor, k, { card: k.cardV2, sub: k.subA, semana: null });
      expect(await pedidoDe(c, volta)).toMatchObject({ de_semana: "2", para_semana: null });
      sucesso(await decidir(c, k.aprova, volta, true));
      expect(await cardDe(c, k.cardV2)).toMatchObject({ subcolecao: "A", semana: null, data_lancamento: null });
    });
  });

  it("destino com lancamento segue como antes: a data do destino, ou a do card com o aviso sem_data_no_destino", async () => {
    await cena(async (c, k) => {
      const a = await pedido(c, k.editor, k); // B, lancamento 2: a subcolecao B tem data (2027-05-05)
      expect(sucesso<any>(await decidir(c, k.aprova, a, true))).toEqual({ status: "aprovado", aviso: null });
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "B", semana: "2", data_lancamento: "2027-05-05" });
    });
    await cena(async (c, k) => {
      const b = await pedido(c, k.editor, k, { colecao: k.colecaoOutra, sub: k.subOutra, semana: "1" }); // a subcolecao X nao tem data nenhuma
      expect(sucesso<any>(await decidir(c, k.aprova, b, true))).toEqual({ status: "aprovado", aviso: "sem_data_no_destino" });
      expect(await cardDe(c, k.card)).toMatchObject({ colecao_id: k.colecaoOutra, subcolecao: "X", semana: "1", data_lancamento: "2027-02-18" }); // a data do card FICA
    });
  });

  it("destino igual compara NULL com NULL: card sem lancamento pedindo 'sem lancamento' na mesma colecao e subcolecao e igual", async () => {
    await cena(async (c, k) => {
      // cardV2: colecao PV, sem subcolecao e sem lancamento
      for (const semana of [null, "", "  "]) {
        expect(erro(await pedir(c, k.editor, k, { card: k.cardV2, sub: null, semana })), String(semana)).toEqual({ code: "P0001", msg: "mural_troca_destino_igual" });
      }
      // mudar so a colecao, so a subcolecao ou so o lancamento vale
      expect(await pedido(c, k.editor, k, { card: k.cardV2, colecao: k.colecaoOutra, sub: null, semana: null })).toBeTruthy();
      sucesso(await cancelar(c, k.editor, (await um<{ id: string }>(c, `SELECT id FROM public.mural_pedidos_troca WHERE modelo_id = $1 AND status = 'pendente'`, [k.cardV2])).id));
      expect(await pedido(c, k.editor, k, { card: k.cardV2, sub: k.subB, semana: null })).toBeTruthy();
    });
    await cena(async (c, k) => {
      // card na subcolecao A, sem lancamento
      await prepara(c, () => c.query(`UPDATE public.modelos SET subcolecao = 'A', semana = NULL, data_lancamento = NULL WHERE id = $1`, [k.cardV2]));
      expect(erro(await pedir(c, k.editor, k, { card: k.cardV2, sub: k.subA, semana: null })).msg).toBe("mural_troca_destino_igual");
      expect(erro(await pedir(c, k.editor, k, { card: k.cardV2, sub: k.subA, semana: "" })).msg).toBe("mural_troca_destino_igual");
      expect(await pedido(c, k.editor, k, { card: k.cardV2, sub: k.subA, semana: "1" })).toBeTruthy(); // so o lancamento
    });
  });

  it("card COM lancamento pedindo a mesma colecao e subcolecao sem lancamento NAO e igual", async () => {
    await cena(async (c, k) => {
      expect(await pedido(c, k.editor, k, { sub: k.subA, semana: null })).toBeTruthy();
    });
  });

  it("o gatilho do pedido velho com o card sem lancamento: nada muda = o pedido segue pendente; o lancamento aparecendo por outro caminho cancela", async () => {
    await cena(async (c, k) => {
      const id = await pedido(c, k.editor, k, { card: k.cardV2, colecao: k.colecaoOutra, sub: null, semana: null });
      await prepara(c, () => c.query(`UPDATE public.modelos SET semana = NULL, subcolecao = NULL WHERE id = $1`, [k.cardV2]));
      expect((await pedidoDe(c, id)).status).toBe("pendente");
      await prepara(c, () => c.query(`UPDATE public.modelos SET semana = '3' WHERE id = $1`, [k.cardV2]));
      expect(await pedidoDe(c, id)).toMatchObject({ status: "cancelado", motivo_decisao: "o card mudou por outro caminho" });
    });
  });

  it("pedido feito ANTES da 980000 (texto da 960000: sem motivo, com lancamento) segue aprovavel com o texto novo", async () => {
    await cena(async (c, k) => {
      await volta980SePreciso(c);
      const antigo = sucesso<string>(await chama(c, k.editor, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS id`, [k.card, k.colecao, k.subB, "2", null]));
      expect((await pedidoDe(c, antigo)).motivo).toBeNull();
      await aplica980(c);
      expect(await viva980(c)).toBe(true);
      expect(sucesso<any>(await decidir(c, k.aprova, antigo, true))).toEqual({ status: "aprovado", aviso: null });
      expect(await cardDe(c, k.card)).toMatchObject({ subcolecao: "B", semana: "2", data_lancamento: "2027-05-05" });
    });
  });
});

// ───────────────────────────────────────────── Auditoria, privilegios e ordem de travas ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): ajustes do dono — Auditoria, privilegios e texto", () => {
  it("a Auditoria continua gravando: o pedido (com o motivo), a aprovacao e a recusa, com autor; sem lancamento nao grava a chave Lancamento no 'para'", async () => {
    await cena(async (c, k) => {
      const a = await pedido(c, k.editor, k, { semana: null, motivo: "preciso sem data" });
      sucesso(await decidir(c, k.aprova, a, true));
      const aud = await auditoria(c, k.card);
      expect(aud.map((r) => r.descricao)).toEqual(["Pedido de troca de lancamento", "Troca de lancamento aprovada"]);
      expect(aud[0].dados).toMatchObject({ de: { Coleção: expect.any(String), Subcoleção: "A", Lançamento: "1" }, para: { Subcoleção: "B" }, motivo: "preciso sem data" });
      expect(aud[0].dados.para).not.toHaveProperty("Lançamento");
      expect(aud[1].dados).toMatchObject({ de: { Subcoleção: "A", Lançamento: "1" }, para: { Subcoleção: "B" }, mesma_pessoa: false, decidido_por_nome: "Mural aprova" });
      expect(aud[1].dados.para).not.toHaveProperty("Lançamento");
      expect(aud.every((r) => r.verbo === "editou" && r.entidade === "Mural" && r.tenant_id === T)).toBe(true);
      expect(aud.map((r) => r.user_id)).toEqual([k.editor, k.aprova]); // o autor de cada acao
    });
    await cena(async (c, k) => {
      const b = await pedido(c, k.editor, k); // com lancamento: a chave aparece
      sucesso(await decidir(c, k.aprova, b, false, "nao quero"));
      const aud = await auditoria(c, k.card);
      expect(aud.map((r) => r.descricao)).toEqual(["Pedido de troca de lancamento", "Troca de lancamento recusada"]);
      expect(aud[0].dados.para).toMatchObject({ Subcoleção: "B", Lançamento: "2" });
      expect(aud[1].dados).toMatchObject({ motivo_decisao: "nao quero" });
    });
  });

  it("aprovar com lancamento grava 'Lancamento' no 'para' da Auditoria", async () => {
    await cena(async (c, k) => {
      const a = await pedido(c, k.editor, k);
      sucesso(await decidir(c, k.aprova, a, true));
      const aud = await auditoria(c, k.card);
      expect(aud[1].dados.para).toMatchObject({ Subcoleção: "B", Lançamento: "2" });
    });
  });

  it("os 2 _core seguem fechados (nem anon nem authenticated), DEFINER com search_path=public, os wrappers seguem para authenticated; mensagens de RAISE so ASCII", async () => {
    await cena(async (c) => {
      for (const sig of [PEDIR_CORE, DECIDIR_CORE]) {
        for (const papel of ["anon", "authenticated"]) {
          expect(await um(c, `SELECT has_function_privilege($1, $2::regprocedure, 'EXECUTE') AS x`, [papel, sig]), `${papel} ${sig}`).toEqual({ x: false });
        }
        expect(await um(c, `SELECT p.prosecdef AS definer, p.proconfig::text AS cfg, EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS publico FROM pg_proc p WHERE p.oid = $1::regprocedure`, [sig])).toEqual({ definer: true, cfg: "{search_path=public}", publico: false });
        const def = (await fnDef(c, sig))!;
        for (const m of def.matchAll(/RAISE EXCEPTION '([^']*)'/g)) expect(m[1], `${sig}: ${m[1]}`).toMatch(/^[\x20-\x7e]*$/);
      }
      for (const sig of ["public.mural_pedir_troca(uuid,uuid,uuid,text,text)", "public.mural_decidir_troca(uuid,boolean,text)"]) {
        expect(await um(c, `SELECT has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') AS a, has_function_privilege('anon', $1::regprocedure, 'EXECUTE') AS n`, [sig])).toEqual({ a: true, n: false });
      }
    });
  });

  it("as 2 funcoes nao citam nomes que travariam o _down_drop de outras frentes (mural_vagas e os helpers de outras releases)", async () => {
    await cena(async (c) => {
      const r = await c.query(
        `SELECT p.oid::regprocedure::text AS f FROM pg_proc p
          WHERE p.oid = ANY($1::regprocedure[])
            AND p.prosrc ~ '\\y(mural_vagas|_modelo_colecao_rotulo|_modelo_eh_reprovado|lancamento_opcoes|opcoes_colecao_modelos|_lacrado_card|_kanban_cond_modulos|_kanban_cond_na)\\y'`,
        [[PEDIR_CORE, DECIDIR_CORE]],
      );
      expect(r.rows).toEqual([]);
    });
  });

  it("a ordem de travas nao mudou: o texto novo trava colecao -> subcolecoes -> card (FOR UPDATE) -> pedido, como o da 960000", async () => {
    await cena(async (c) => {
      const novo = (await fnDef(c, DECIDIR_CORE))!;
      const iColecao = novo.indexOf("FROM public.colecoes c WHERE c.id = v_pcol AND c.tenant_id = v_tenant FOR KEY SHARE");
      const iSub = novo.indexOf("FROM public.colecao_subcolecoes s WHERE s.tenant_id = v_tenant AND s.id IN (v_osub, v_psub) ORDER BY s.id FOR KEY SHARE");
      const iCard = novo.indexOf("FROM public.modelos m WHERE m.id = v_modelo AND m.tenant_id = v_tenant FOR UPDATE");
      const iPedido = novo.indexOf("FROM public.mural_pedidos_troca t WHERE t.id = _pedido_id AND t.tenant_id = v_tenant FOR UPDATE");
      expect([iColecao, iSub, iCard, iPedido].every((i) => i > 0)).toBe(true);
      expect(iColecao).toBeLessThan(iSub);
      expect(iSub).toBeLessThan(iCard);
      expect(iCard).toBeLessThan(iPedido);
      const pedirNovo = (await fnDef(c, PEDIR_CORE))!;
      expect(pedirNovo.indexOf("FOR KEY SHARE")).toBeGreaterThan(0);
      expect(pedirNovo.indexOf("FOR KEY SHARE")).toBeLessThan(pedirNovo.indexOf("FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = v_tenant FOR UPDATE"));
    });
  });
});

// ───────────────────────────────────────────── a migration: guarda, reaplicar, _down, _down_drop, irmas ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): ajustes do dono — a migration (guarda, reaplicar, _down e _down_drop)", () => {
  it("a sentinela viva980: falsa so com a 960000 (e a 970000), verdadeira depois da ida, falsa depois do _down", async () => {
    await cena(async (c) => {
      await volta980SePreciso(c);
      expect(await viva980(c)).toBe(false);
      expect(await md5Funcao(c, PEDIR_CORE)).toBe(MD5_960.pedir);
      await aplicarArquivo(c, ARQ_980.mig);
      expect(await viva980(c)).toBe(true);
      expect(await md5Funcao(c, PEDIR_CORE)).toBe(MD5_980.pedir);
      await aplicarArquivo(c, ARQ_980.down);
      expect(await viva980(c)).toBe(false);
    });
  });

  it("a ida deixa o md5 DEPOIS esperado nos 2 _core; reaplicar a ida 2x nao muda nada (md5, ACL)", async () => {
    await cena(async (c) => {
      const retrato = async () =>
        um(c, `SELECT string_agg(p.oid::regprocedure::text || '=' || md5(pg_get_functiondef(p.oid)) || '=' || coalesce(p.proacl::text, ''), ';' ORDER BY p.oid::regprocedure::text) AS f
                 FROM pg_proc p WHERE p.oid = ANY($1::regprocedure[])`, [[PEDIR_CORE, DECIDIR_CORE, "public.mural_pedir_troca(uuid,uuid,uuid,text,text)", "public.mural_decidir_troca(uuid,boolean,text)"]]);
      expect(await md5Funcao(c, PEDIR_CORE)).toBe(MD5_980.pedir);
      expect(await md5Funcao(c, DECIDIR_CORE)).toBe(MD5_980.decidir);
      const antes = await retrato();
      await aplicarArquivo(c, ARQ_980.mig);
      await aplicarArquivo(c, ARQ_980.mig);
      expect(await retrato()).toEqual(antes);
    });
  });

  it("a ida so aceita a 960000 viva: recusa 'mural_ajustes_dep' com pedir NEUTRO, com texto inesperado ou sem a 960000", async () => {
    await cena(async (c) => {
      await volta980SePreciso(c);
      await aplicarArquivo(c, M960.down); // 960000 neutra
      const e = await tenta(c, ARQ_980.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_ajustes_dep: public\._mural_pedir_troca_core.*texto inesperado/);
    });
    await cena(async (c) => {
      const def = (await fnDef(c, DECIDIR_CORE))!;
      const fim = def.lastIndexOf("$function$");
      await c.query(`${def.slice(0, fim)}\n-- mexida por outra frente\n${def.slice(fim)}`);
      const e = await tenta(c, ARQ_980.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_ajustes_dep: public\._mural_decidir_troca_core.*texto inesperado/);
    });
    await cena(async (c) => {
      await c.query(`DROP FUNCTION ${PEDIR_CORE} CASCADE`);
      const e = await tenta(c, ARQ_980.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_ajustes_dep: .* ausente/);
    });
  });

  it("a ida recusa se a coluna da data de lancamento real nao existe (o corpo novo a le)", async () => {
    await cena(async (c) => {
      await volta980SePreciso(c);
      // a coluna tem dependencias (gatilho, funcoes): em vez de a apagar, esconde-a do information_schema renomeando-a nesta txn
      await c.query(`ALTER TABLE public.modelos RENAME COLUMN data_lancamento_real TO data_lancamento_real_x`);
      const e = await tenta(c, ARQ_980.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_ajustes_dep: faltam colunas de public\.modelos/);
    });
  });

  it("_down volta EXATAMENTE o texto da 960000 (md5), idempotente (2x), e reaplicar a ida revive o texto novo", async () => {
    await cena(async (c) => {
      await aplicarArquivo(c, ARQ_980.down);
      expect(await md5Funcao(c, PEDIR_CORE)).toBe(MD5_960.pedir);
      expect(await md5Funcao(c, DECIDIR_CORE)).toBe(MD5_960.decidir);
      await aplicarArquivo(c, ARQ_980.down);
      expect(await md5Funcao(c, PEDIR_CORE)).toBe(MD5_960.pedir);
      await aplicarArquivo(c, ARQ_980.mig);
      expect(await md5Funcao(c, PEDIR_CORE)).toBe(MD5_980.pedir);
      expect(await md5Funcao(c, DECIDIR_CORE)).toBe(MD5_980.decidir);
    });
  });

  it("com o texto da 960000 de volta, os comportamentos antigos voltam (lacrado bloqueia, motivo opcional, lancamento obrigatorio)", async () => {
    await cena(async (c, k) => {
      await volta980SePreciso(c);
      const sem = await pedir(c, k.editor, k, { motivo: null });
      expect(sem.ok).toBe(true); // motivo opcional
      sucesso(await cancelar(c, k.editor, sucesso<string>(sem)));
      expect(erro(await pedir(c, k.editor, k, { semana: null })).msg).toBe("mural_troca_destino_invalido"); // lancamento obrigatorio
      await prepara(c, () => c.query(`UPDATE public.modelos SET lacrado = true WHERE id = $1`, [k.card]));
      expect(erro(await pedir(c, k.editor, k)).msg).toBe("mural_troca_lacrado"); // lacrado bloqueia
    });
  });

  it("_down recusa texto inesperado e funcao neutra ('mural_ajustes_down'); o pos-down ja nao e o texto da 980000", async () => {
    await cena(async (c) => {
      const def = (await fnDef(c, PEDIR_CORE))!;
      const fim = def.lastIndexOf("$function$");
      await c.query(`${def.slice(0, fim)}\n-- mexida pelo teste\n${def.slice(fim)}`);
      const e = await tenta(c, ARQ_980.down);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_ajustes_down: public\._mural_pedir_troca_core/);
    });
    await cena(async (c) => {
      await volta980SePreciso(c);
      await aplicarArquivo(c, M960.down); // 960000 neutra
      const e = await tenta(c, ARQ_980.down);
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(/^mural_ajustes_down: .*texto inesperado/);
    });
  });

  it("_down_drop nao apaga nada: RECUSA com a ida viva e passa (no-op) depois do _down; as funcoes seguem la", async () => {
    await cena(async (c) => {
      const vivo = await tenta(c, ARQ_980.downDrop);
      expect(vivo?.code).toBe("P0001");
      expect(vivo?.msg).toMatch(/^mural_ajustes_down_drop: public\._mural_pedir_troca_core/);
      await aplicarArquivo(c, ARQ_980.down);
      await aplicarArquivo(c, ARQ_980.downDrop);
      await aplicarArquivo(c, ARQ_980.downDrop); // idempotente
      expect(await md5Funcao(c, PEDIR_CORE)).toBe(MD5_960.pedir);
      expect(await md5Funcao(c, DECIDIR_CORE)).toBe(MD5_960.decidir);
      expect(await um(c, `SELECT to_regclass('public.mural_pedidos_troca') IS NOT NULL AS t`)).toEqual({ t: true });
    });
  });

  it("LIFO com as irmas: com a 980000 viva, o _down e a ida da 960000 e a ida da 970000 RECUSAM; depois do _down da 980000 passam", async () => {
    await cena(async (c) => {
      const down960 = await tenta(c, M960.down);
      expect(down960?.code).toBe("P0001");
      expect(down960?.msg).toMatch(/^mural_down: public\._mural_pedir_troca_core.*texto inesperado/);
      const ida960 = await tenta(c, M960.mig);
      expect(ida960?.code).toBe("P0001");
      expect(ida960?.msg).toMatch(/^mural_troca_dep: public\._mural_pedir_troca_core/);
      const ida970 = await tenta(c, M970.mig);
      expect(ida970?.code).toBe("P0001");
      expect(ida970?.msg).toMatch(/^mural_resultado_dep: public\._mural_pedir_troca_core/);
      // a ordem certa: _down da 980000, e so entao as irmas
      await aplicarArquivo(c, ARQ_980.down);
      expect(await tenta(c, M970.mig)).toBeNull();
      expect(await tenta(c, M960.mig)).toBeNull();
      await aplicarArquivo(c, M960.down);
      await aplicarArquivo(c, M960.mig);
      await aplica980(c);
      expect(await viva980(c)).toBe(true);
    });
  });

  it("o _down_drop mais antigo da data real (840000) varre o texto das funcoes: com a ida viva o texto novo cita a coluna; com o _down nao", async () => {
    await cena(async (c) => {
      const cita = async (): Promise<string[]> =>
        (await c.query(`SELECT p.oid::regprocedure::text AS f FROM pg_proc p WHERE p.oid = ANY($1::regprocedure[]) AND pg_get_functiondef(p.oid) LIKE '%data_lancamento_real%'`, [[PEDIR_CORE, DECIDIR_CORE]])).rows.map((r) => r.f);
      expect(await cita()).toHaveLength(2);
      await aplicarArquivo(c, ARQ_980.down);
      expect(await cita()).toEqual([]);
    });
  });

  it("o cabecalho da ida, do _down e do _down_drop nomeia os md5 e a ordem LIFO; a ida nao cita a 950000 nem os adesivos", () => {
    const ida = readFileSync(RAIZ + ARQ_980.mig, "utf8");
    for (const arq of [ARQ_980.mig, ARQ_980.down, ARQ_980.downDrop]) {
      const texto = readFileSync(RAIZ + arq, "utf8");
      expect(texto, arq).not.toMatch(/mural_adesivos|mural_referencias/);
      expect(texto, arq).toContain(MD5_960.pedir);
    }
    expect(ida).toContain(MD5_980.pedir);
    expect(ida).toContain(MD5_980.decidir);
    expect(ida).toMatch(/Ordem LIFO/);
  });
});
