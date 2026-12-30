// Pós-F, Task 1 — requisito de kanban "Ajustes resolvidos" (`ajustes_prova_resolvidos`), migration 20261231999940.
// Prova, SÓ na cópia local e em txn revertida (`withTx`; a migration é aplicada/desfeita DENTRO da txn pelo `posf-helpers`, nunca `\i`; a cópia NÃO recebe a 999940):
//   (1) o predicado: card sem comentário passa; fio de TOPO aberto trava; resolvido passa; reaberto trava; resposta aberta sob fio resolvido NÃO conta; 2 fios com 1 aberto trava; comprado NÃO é "não se aplica";
//   (2) os 3 gatilhos de fila enfileiram o card em INSERT / UPDATE de `resolvido` / DELETE (por SQL direto E pelas 3 RPCs reais), e só com o kanban automático ligado e o card enviado;
//   (3) o motor do kanban automático: coluna B exige a chave; card com fio aberto para em A; resolver leva a B; reabrir devolve a A (inclusive card já enviado à Explosão);
//   (4) o mapa tem 62 chaves e o catálogo TS tem as mesmas; o mapa do corvo tem a linha da chave;
//   (5) o ciclo: ida 2×, ACL, md5 DEPOIS, `_down` (os 2 md5 ANTES; os 4 gatilhos ficam), `_down_drop` (recusa com a ida viva), re-ida; a guarda recusa gatilho de mesmo nome com outra forma e texto estranho;
//   (6) a ida e o `_down` NÃO têm `DROP TRIGGER` (só o `_down_drop`);
//   (7) rodada 1: o `_down` RECUSA enquanto uma loja exigir a chave (nas 4 colunas de requisitos, `explosao_requisitos` inclusive), salvo `app.confirmo_volta_ajustes_prova = 'sim'`;
//   (8) rodada 1: `modelo_prova_comentarios` tem o gatilho padrão de auditoria (`fn_audit`): comentar, resolver e excluir deixam autor e hora em `audit_log`;
//   (9) rodada 1: `posfViva` exige o md5 do avaliador E o do mapa; estado misto = erro claro.
// Rode com `POSF_TXN=1` como o resto do plano; este arquivo também aplica a 999940 sozinho (idempotente), então passa sem a variável.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semJwt, um, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { sem999600 } from "./obrig-helpers";
import { LOSSG_SUCESSORAS, voltaSucessorasSePreciso } from "./lossg-helpers";
import { POSF_940, POSF_FILA, aplicaDownPosf, aplicaPosf, posfGatilhos, posfViva, voltaPosfSePreciso, zeraTravas } from "./posf-helpers";
import { CONDICAO_KEYS, CONDICOES, REVENDA_COND_NA } from "@/lib/kanban-condicoes";

const RODA = hasDb && ehBancoLocal();
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;
const KEY = "ajustes_prova_resolvidos";
const { sigCore: SIG_CORE, sigMapa: SIG_MAPA } = POSF_940;

const md5Fn = async (c: Client, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;

/** O `_down` da 999940 como o roteiro do freio manda (com o override, e o devolvendo): não depende de alguma loja da cópia já usar o requisito. Os testes da GUARDA aplicam o arquivo direto. */
const desfaz940 = (c: Client): Promise<void> => aplicaDownPosf(c, POSF_FILA[0]);

/** Tira a chave dos requisitos de TODAS as lojas da cópia, nesta txn (os testes da guarda partem de "ninguém usa" e põem a chave só onde querem). */
const semChaveEmNenhumaLoja = (c: Client): Promise<unknown> =>
  semJwt(c, () =>
    c.query(
      `UPDATE public.tenant_config
          SET kanban_requisitos = '{}'::jsonb, revenda_kanban_requisitos = '{}'::jsonb, kanban_requisitos_excecoes = '{}'::jsonb, explosao_requisitos = '[]'::jsonb
        WHERE kanban_requisitos::text LIKE '%"ajustes_prova_resolvidos"%' OR revenda_kanban_requisitos::text LIKE '%"ajustes_prova_resolvidos"%'
           OR kanban_requisitos_excecoes::text LIKE '%"ajustes_prova_resolvidos"%' OR explosao_requisitos::text LIKE '%"ajustes_prova_resolvidos"%'`,
    ),
  );

/** A 999940 viva nesta txn (se a cópia ainda não a tem, aplica DENTRO da txn). */
async function preparo(c: Client): Promise<void> {
  await aplicaPosf(c);
  expect(await posfViva(c), "a 999940 precisa estar viva nesta txn").toBe(true);
}

/** Card da Loja Teste. `enviado`: já no Desenvolvimento (Ordem de Criação enviada). Nunca enfileira na criação (`app.kanban_sistema`). */
async function card(c: Client, o: { origem?: "interno" | "revenda" | "importado"; enviado?: boolean; status?: string | null; aprovacao?: boolean; enviadoCad?: boolean } = {}): Promise<string> {
  await c.query("SELECT set_config('app.kanban_sistema', 'teste', true)");
  try {
    return await semJwt(c, async () =>
      (
        await um<{ id: string }>(
          c,
          `INSERT INTO public.modelos (tenant_id, nome, versao, origem, ordem_criacao_enviada, status_desenvolvimento, data_aprovacao, enviado_cad)
           VALUES ($1, 'Posf ajustes', 1, $2, $3, $4, $5, $6) RETURNING id`,
          [T, o.origem ?? "interno", o.enviado ?? false, o.status ?? null, o.aprovacao ? "2026-10-01" : null, o.enviadoCad ?? false],
        )
      ).id,
    );
  } finally {
    await c.query("SELECT set_config('app.kanban_sistema', '', true)");
  }
}

/** Comentário direto como `postgres` (a escrita da API é fechada: só as 3 RPCs). Devolve o id. */
async function comentario(c: Client, modelo: string, o: { parent?: string | null; resolvido?: boolean; texto?: string } = {}): Promise<string> {
  return semJwt(c, async () =>
    (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelo_prova_comentarios (tenant_id, modelo_id, parent_id, user_id, texto, resolvido, resolvido_at)
         VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6 THEN now() END) RETURNING id`,
        [T, modelo, o.parent ?? null, USER_TESTE, o.texto ?? "ajuste", o.resolvido ?? false],
      )
    ).id,
  );
}

async function avaliar(c: Client, id: string): Promise<Record<string, boolean>> {
  return (await um<{ v: Record<string, boolean> }>(c, "SELECT public._avaliar_condicoes_kanban_core($1::uuid, ARRAY[$2::uuid]) -> $2::text AS v", [T, id])).v;
}
const chaveDe = async (c: Client, id: string): Promise<boolean> => (await avaliar(c, id))[KEY];

/** Liga/desliga o kanban automático como a RPC `kanban_definir_automatico` (GUC transação-local). */
async function chave(c: Client, ligada: boolean): Promise<void> {
  await c.query("SELECT set_config('app.kanban_chave', 'rpc', true)");
  try {
    await c.query("UPDATE public.tenant_config SET kanban_automatico = $2 WHERE tenant_id = $1", [T, ligada]);
  } finally {
    await c.query("SELECT set_config('app.kanban_chave', '', true)");
  }
}
/** Quadro sintético: Entrada (manual) · Etapa A {data_aprovacao} · Etapa B {ajustes_prova_resolvidos}. A chave do kanban fica DESLIGADA. */
async function quadro(c: Client): Promise<void> {
  await chave(c, false);
  await semJwt(c, () =>
    c.query(
      `UPDATE public.tenant_config
          SET status_kanban = $2::jsonb, kanban_requisitos = $3::jsonb, kanban_requisitos_excecoes = '{}'::jsonb,
              revenda_kanban_colunas = '[]'::jsonb, revenda_kanban_requisitos = '{}'::jsonb
        WHERE tenant_id = $1`,
      [T, JSON.stringify(["Entrada", "Etapa A", "Etapa B"]), JSON.stringify({ etapa_a: ["data_aprovacao"], etapa_b: [KEY] })],
    ),
  );
}
const naFila = async (c: Client, id: string): Promise<number> =>
  Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.kanban_recalculo_fila WHERE modelo_id = $1", [id])).n);
const limpaFila = (c: Client): Promise<unknown> => c.query("DELETE FROM public.kanban_recalculo_fila WHERE tenant_id = $1", [T]);
/** Simula o COMMIT: o processador adiado da fila roda agora. */
async function imediato(c: Client): Promise<void> {
  await c.query("SET CONSTRAINTS ALL IMMEDIATE");
  await c.query("SET CONSTRAINTS ALL DEFERRED");
}
const statusDe = async (c: Client, id: string): Promise<string | null> =>
  (await um<{ s: string | null }>(c, "SELECT status_desenvolvimento AS s FROM public.modelos WHERE id = $1", [id])).s;

/** Roda `fn` como o navegador: JWT do usuário da Loja Teste e papel `authenticated`. Em erro NÃO faz RESET (a txn está abortada): o ROLLBACK TO SAVEPOINT do `erro()` devolve o papel. */
async function autenticado<R>(c: Client, fn: () => Promise<R>): Promise<R> {
  await comoUsuario(c);
  await c.query("SET LOCAL ROLE authenticated");
  const r = await fn();
  await c.query("RESET ROLE");
  return r;
}
/** A RPC real, como o navegador chama. */
const rpc = <R = unknown>(c: Client, sql: string, params: unknown[]): Promise<R> => autenticado(c, async () => (await um<{ v: R }>(c, sql, params)).v);
/** Erro (código + mensagem) de um comando, num savepoint; null se passou. */
async function erro(c: Client, fn: () => Promise<unknown>): Promise<{ code: string; msg: string } | null> {
  await c.query("SAVEPOINT posf_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT posf_t");
    return null;
  } catch (e: unknown) {
    await c.query("ROLLBACK TO SAVEPOINT posf_t");
    await c.query("RELEASE SAVEPOINT posf_t");
    await c.query("RESET ROLE");
    const x = e as { code?: string; message?: string };
    return { code: x.code ?? "", msg: x.message ?? String(e) };
  }
}
const oidsGatilhos = async (c: Client): Promise<string[]> =>
  (
    await c.query(
      "SELECT t.oid::text AS o FROM pg_trigger t WHERE t.tgrelid = $1::regclass AND t.tgname = ANY ($2::text[]) AND NOT t.tgisinternal ORDER BY t.tgname",
      [POSF_940.tabela, [...POSF_940.gatilhos]],
    )
  ).rows.map((r) => r.o as string);

describe.skipIf(!RODA)("pós-F T1 — o predicado `ajustes_prova_resolvidos`", () => {
  it("card sem comentario = true", async () => {
    await withTx(async (c) => {
      await preparo(c);
      expect(await chaveDe(c, await card(c))).toBe(true);
    });
  });

  it("fio de topo aberto = false; resolvido = true; reaberto = false", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const m = await card(c);
      const f = await comentario(c, m);
      expect(await chaveDe(c, m), "aberto").toBe(false);
      await semJwt(c, () => c.query("UPDATE public.modelo_prova_comentarios SET resolvido = true, resolvido_at = now() WHERE id = $1", [f]));
      expect(await chaveDe(c, m), "resolvido").toBe(true);
      await semJwt(c, () => c.query("UPDATE public.modelo_prova_comentarios SET resolvido = false, resolvido_at = NULL WHERE id = $1", [f]));
      expect(await chaveDe(c, m), "reaberto").toBe(false);
    });
  });

  it("resposta aberta sob fio resolvido = true", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const m = await card(c);
      const topo = await comentario(c, m, { resolvido: true });
      await comentario(c, m, { parent: topo, resolvido: false });
      expect(await chaveDe(c, m)).toBe(true);
      // e a RPC real só resolve fio de TOPO: a resposta nunca fica "resolvida" (por isso o predicado a ignora)
      const resp = (await um<{ id: string }>(c, "SELECT id FROM public.modelo_prova_comentarios WHERE modelo_id = $1 AND parent_id IS NOT NULL", [m])).id;
      const e = await erro(c, () => autenticado(c, () => c.query("SELECT public.prova_resolver($1, true)", [resp])));
      expect(e?.msg).toMatch(/Fio não encontrado/);
    });
  });

  it("2 fios, 1 aberto = false", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const m = await card(c);
      await comentario(c, m, { resolvido: true });
      const aberto = await comentario(c, m);
      expect(await chaveDe(c, m)).toBe(false);
      await semJwt(c, () => c.query("UPDATE public.modelo_prova_comentarios SET resolvido = true WHERE id = $1", [aberto]));
      expect(await chaveDe(c, m)).toBe(true);
    });
  });

  it("fio aberto de OUTRO card não trava este (o predicado é por card)", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const a = await card(c);
      const b = await card(c);
      await comentario(c, a);
      expect(await chaveDe(c, a)).toBe(false);
      expect(await chaveDe(c, b)).toBe(true);
    });
  });

  it("comprado (revenda) com fio aberto = false (não é 'não se aplica')", async () => {
    await withTx(async (c) => {
      await preparo(c);
      for (const origem of ["revenda", "importado"] as const) {
        const m = await card(c, { origem });
        expect(await chaveDe(c, m), `${origem} sem comentário`).toBe(true);
        await comentario(c, m);
        expect(await chaveDe(c, m), `${origem} com fio aberto`).toBe(false);
      }
      const na = (await um<{ ks: string[] }>(c, "SELECT public._kanban_cond_na_comprado() AS ks")).ks;
      expect(na, "a chave NÃO é 'não se aplica' dos comprados").not.toContain(KEY);
      expect(REVENDA_COND_NA as readonly string[]).not.toContain(KEY);
    });
  });

  it("a chave não é obrigatória da Integração nem depende de módulo (sem `requer`)", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const cat = (await um<{ ks: string[] }>(c, "SELECT public._obrig_catalogo() AS ks")).ks;
      expect(cat).not.toContain(KEY);
      expect(CONDICOES.find((x) => x.key === KEY)?.requer).toBeUndefined();
      expect((await um<{ t: boolean }>(c, "SELECT public._kanban_cond_modulos() ? $1 AS t", [KEY])).t, "fora do mapa de módulos").toBe(false);
    });
  });
});

describe.skipIf(!RODA)("pós-F T1 — os gatilhos de fila", () => {
  it("INSERT, UPDATE de resolvido e DELETE enfileiram o modelo em kanban_recalculo_fila", async () => {
    await withTx(async (c) => {
      await preparo(c);
      await quadro(c);
      await chave(c, true);
      const m = await card(c, { enviado: true, status: "entrada" });
      await limpaFila(c);
      expect(await naFila(c, m), "partida limpa").toBe(0);
      // INSERT
      const f = await comentario(c, m);
      expect(await naFila(c, m), "INSERT").toBe(1);
      // UPDATE de resolvido (a fila é limpa entre os atos: o ON CONFLICT … xmin cala o 2º enfileiramento na mesma txn)
      await limpaFila(c);
      await semJwt(c, () => c.query("UPDATE public.modelo_prova_comentarios SET resolvido = true, resolvido_at = now() WHERE id = $1", [f]));
      expect(await naFila(c, m), "UPDATE resolvido").toBe(1);
      await limpaFila(c);
      await semJwt(c, () => c.query("UPDATE public.modelo_prova_comentarios SET resolvido = false, resolvido_at = NULL WHERE id = $1", [f]));
      expect(await naFila(c, m), "UPDATE reabrir").toBe(1);
      // DELETE
      await limpaFila(c);
      await semJwt(c, () => c.query("DELETE FROM public.modelo_prova_comentarios WHERE id = $1", [f]));
      expect(await naFila(c, m), "DELETE").toBe(1);
    });
  });

  it("pelas 3 RPCs reais (comentar, resolver, excluir) o modelo também é enfileirado, e a escrita direta da API é FECHADA", async () => {
    await withTx(async (c) => {
      await preparo(c);
      await quadro(c);
      await chave(c, true);
      const m = await card(c, { enviado: true, status: "entrada" });
      await limpaFila(c);
      const f = await rpc<string>(c, "SELECT public.prova_comentar($1, 'ajuste pela RPC', NULL) AS v", [m]);
      expect(await naFila(c, m), "prova_comentar").toBe(1);
      expect(await chaveDe(c, m)).toBe(false);
      await limpaFila(c);
      await rpc(c, "SELECT public.prova_resolver($1, true) AS v", [f]);
      expect(await naFila(c, m), "prova_resolver").toBe(1);
      expect(await chaveDe(c, m)).toBe(true);
      await limpaFila(c);
      await rpc(c, "SELECT public.prova_excluir($1) AS v", [f]);
      expect(await naFila(c, m), "prova_excluir").toBe(1);
      // a escrita direta (PostgREST) é negada: só SELECT para `authenticated`
      for (const sql of [
        "INSERT INTO public.modelo_prova_comentarios (tenant_id, modelo_id, texto) VALUES ($1, $2, 'x')",
        "UPDATE public.modelo_prova_comentarios SET resolvido = true WHERE modelo_id = $2 AND tenant_id = $1",
        "DELETE FROM public.modelo_prova_comentarios WHERE modelo_id = $2 AND tenant_id = $1",
      ]) {
        const e = await erro(c, () => autenticado(c, () => c.query(sql, [T, m])));
        expect(e?.code, sql).toBe("42501");
      }
    });
  });

  it("excluir o card com fio aberto (cascata do FK): os 4 gatilhos disparam sem erro e a fila não guarda linha de card que não existe mais", async () => {
    await withTx(async (c) => {
      await preparo(c);
      await quadro(c);
      await chave(c, true);
      const m = await card(c, { enviado: true, status: "entrada" });
      const f = await comentario(c, m);
      await comentario(c, m, { parent: f });
      await comentario(c, m);
      await limpaFila(c);
      const falhas = async (): Promise<number> => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_falhas")).n);
      const falhasAntes = await falhas();
      await semJwt(c, () => c.query("DELETE FROM public.modelos WHERE id = $1", [m]));
      // o gatilho de auditoria também dispara na cascata (1 `excluir` por comentário) e não cai em `audit_falhas`
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log WHERE tabela = 'modelo_prova_comentarios' AND modelo_id = $1 AND acao = 'excluir'", [m])).n), "auditoria da cascata").toBe(3);
      expect(await falhas(), "a auditoria da cascata não falhou").toBe(falhasAntes);
      expect((await c.query("SELECT 1 FROM public.modelo_prova_comentarios WHERE modelo_id = $1", [m])).rowCount, "os comentarios saíram na cascata").toBe(0);
      expect(await naFila(c, m), "sem linha órfã na fila").toBe(0);
      await imediato(c); // o COMMIT simulado: o processador adiado da fila não pode tropeçar no card que sumiu
      expect(await naFila(c, m)).toBe(0);
    });
  });

  it("sem o kanban automático ligado, ou com o card ainda no Planejamento, ou lançado: a fila não recebe nada", async () => {
    await withTx(async (c) => {
      await preparo(c);
      await quadro(c);
      const m = await card(c, { enviado: true, status: "entrada" });
      const naoEnviado = await card(c, { enviado: false });
      const lancado = await card(c, { enviado: true, status: "entrada" });
      await semJwt(c, () => c.query("UPDATE public.modelos SET lancado = true WHERE id = $1", [lancado]));
      await limpaFila(c);
      await comentario(c, m);
      expect(await naFila(c, m), "chave desligada").toBe(0);
      await chave(c, true);
      await limpaFila(c);
      await comentario(c, naoEnviado);
      expect(await naFila(c, naoEnviado), "card sem Ordem de Criação enviada").toBe(0);
      await comentario(c, lancado);
      expect(await naFila(c, lancado), "card lançado").toBe(0);
    });
  });
});

describe.skipIf(!RODA)("pós-F T1 — o motor do kanban automático", () => {
  it("kanban automatico: coluna B exige a chave; card com fio aberto para em A; resolver leva a B; reabrir devolve a A", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await preparo(c);
      await quadro(c);
      await chave(c, true);
      const m = await card(c, { enviado: true, status: "entrada", aprovacao: true });
      // sem comentário: passa por A e por B
      expect(await um<{ a: string }>(c, "SELECT alvo AS a FROM public._kanban_derivar_lote($1, ARRAY[$2]::uuid[], NULL)", [T, m]).then((r) => r.a), "sem comentário").toBe("etapa_b");
      // fio aberto (pela RPC real): o card PARA em A
      await limpaFila(c);
      const f = await rpc<string>(c, "SELECT public.prova_comentar($1, 'ajustar a barra', NULL) AS v", [m]);
      await imediato(c);
      expect(await statusDe(c, m), "com fio aberto o card para em A").toBe("etapa_a");
      // resolver leva a B
      await rpc(c, "SELECT public.prova_resolver($1, true) AS v", [f]);
      await imediato(c);
      expect(await statusDe(c, m), "resolvido: avança").toBe("etapa_b");
      // reabrir devolve a A (o recuo automático nunca acende #Erro)
      await rpc(c, "SELECT public.prova_resolver($1, false) AS v", [f]);
      await imediato(c);
      expect(await statusDe(c, m), "reaberto: recua").toBe("etapa_a");
      // e excluir o fio (o autor) também devolve o card ao avanço
      await rpc(c, "SELECT public.prova_excluir($1) AS v", [f]);
      await imediato(c);
      expect(await statusDe(c, m), "fio excluído: avança").toBe("etapa_b");
    });
  });

  it("card já enviado à Explosão: a RPC prova_resolver resolve (não olha o envio) e a chave volta a true", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const m = await card(c, { enviado: true, status: "entrada", enviadoCad: true });
      const f = await comentario(c, m);
      expect(await chaveDe(c, m)).toBe(false);
      await rpc(c, "SELECT public.prova_resolver($1, true) AS v", [f]);
      expect(await chaveDe(c, m)).toBe(true);
    });
  });
});

describe.skipIf(!RODA)("pós-F T1 — o mapa e o catálogo", () => {
  it("mapa devolve 62 chaves e CONDICOES tem as mesmas", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const m = await card(c);
      await comoUsuario(c);
      const rpcKeys = Object.keys(
        (await um<{ v: Record<string, boolean> }>(c, "SELECT public.avaliar_condicoes_kanban(ARRAY[$1::uuid]) -> $2 AS v", [m, m])).v,
      ).sort();
      expect(rpcKeys).toHaveLength(62);
      expect(rpcKeys).toEqual([...CONDICAO_KEYS].sort());
      expect(CONDICOES.map((x) => x.key).sort()).toEqual(rpcKeys);
      expect(rpcKeys).toContain(KEY);
    });
  });

  it("o catálogo tem os valores fixos do brief (label, módulo, seção, descrição e aviso)", () => {
    const k = CONDICOES.find((x) => x.key === KEY);
    expect(k).toBeDefined();
    expect(k).toEqual({
      key: KEY,
      label: "Ajustes resolvidos",
      modulo: "desenvolvimento",
      secao: "prova",
      descricao: "Não há ajuste da prova em aberto. Card sem nenhum comentário também passa.",
      aviso:
        "Card com ajuste em aberto fica parado (com o kanban automático, volta) até alguém marcar “Resolver” em Ajustes na Prova. Em card já enviado à Explosão, use “Editar” para liberar a seção. Em produto comprado, a seção pode estar escondida pelo Fluxo de Revenda: com ajuste em aberto, mostre a seção lá para resolver.",
    });
  });

  it("o mapa do corvo tem a linha da chave: quem EDITA o Desenvolvimento (e só ela)", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const l = (await c.query("SELECT variante, perna, pagina FROM public._corvo_mapa_permissao() WHERE condicao = $1", [KEY])).rows;
      expect(l).toEqual([{ variante: "", perna: "qualquer", pagina: "criacao_desenvolvimento" }]);
    });
  });
});

describe.skipIf(!RODA)("pós-F T1 — a migration 999940: ida, volta e guardas", () => {
  it("ida 2x (a 2a nao recria gatilho); ACL; md5 DEPOIS; _down devolve os 2 md5 ANTES e os 4 gatilhos ficam; _down_drop recusa com a ida viva; _down + _down_drop; re-ida", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const { core, mapa } = POSF_940.md5;
      // ida 2×: a 2ª não recria gatilho (mesmos oids) e o resultado é o mesmo
      const antes = await oidsGatilhos(c);
      expect(antes, "3 de fila + 1 de auditoria").toHaveLength(4);
      try {
        await aplicarArquivo(c, POSF_940.mig);
      } finally {
        await zeraTravas(c);
      }
      expect(await oidsGatilhos(c), "a 2ª ida não recria gatilho").toEqual(antes);
      expect(await md5Fn(c, SIG_CORE)).toBe(core.depois);
      expect(await md5Fn(c, SIG_MAPA)).toBe(mapa.depois);
      // ACL: o navegador não executa; service_role sim; ninguém por PUBLIC
      for (const sig of [SIG_CORE, SIG_MAPA]) {
        const acl = await um<{ anon: boolean; auth: boolean; svc: boolean; pub: boolean }>(
          c,
          `SELECT has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc,
                  exists(select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where x.grantee = 0) AS pub
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [sig],
        );
        expect(acl, sig).toEqual({ anon: false, auth: false, svc: true, pub: false });
      }
      // _down_drop recusa enquanto a ida está viva
      expect((await erro(c, () => aplicarArquivo(c, POSF_940.downDrop)))?.msg).toMatch(/posf9994_dd: rode 20261231999940_kanban_ajustes_prova_resolvidos_down antes/);
      expect(await posfGatilhos(c), "a recusa não apagou gatilho").toBe(4);
      // _down (2×): os 2 md5 ANTES; os gatilhos ficam
      await desfaz940(c);
      await desfaz940(c);
      expect(await md5Fn(c, SIG_CORE)).toBe(core.antes);
      expect(await md5Fn(c, SIG_MAPA)).toBe(mapa.antes);
      expect(await posfGatilhos(c), "o _down não toca gatilho").toBe(4);
      expect(await posfViva(c)).toBe(false);
      // sem a chave no mapa o card volta a ter 61 chaves
      const m = await card(c);
      expect(Object.keys(await avaliar(c, m))).not.toContain(KEY);
      // _down_drop (2×): apaga os 4 gatilhos (3 de fila + o de auditoria)
      await aplicarArquivo(c, POSF_940.downDrop);
      await aplicarArquivo(c, POSF_940.downDrop);
      expect(await posfGatilhos(c)).toBe(0);
      // re-ida: tudo de novo, com os md5 exatos e os 4 gatilhos
      try {
        await aplicarArquivo(c, POSF_940.mig);
      } finally {
        await zeraTravas(c);
      }
      expect(await md5Fn(c, SIG_CORE)).toBe(core.depois);
      expect(await md5Fn(c, SIG_MAPA)).toBe(mapa.depois);
      expect(await posfGatilhos(c)).toBe(4);
    });
  });

  it("a guarda recusa texto estranho nas 2 funções (ida e _down) sem mudar nada, e aceita o estado misto (core no ANTES, mapa no DEPOIS)", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const { core, mapa } = POSF_940.md5;
      const defMapa = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG_MAPA])).d;
      const defAv = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG_CORE])).d;
      // texto estranho no mapa: a ida e o _down recusam (P0001 posf9994_fn / posf9994_down) e nada muda
      await c.query("CREATE OR REPLACE FUNCTION public._corvo_mapa_permissao() RETURNS TABLE(condicao text, variante text, perna text, pagina text) LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $f$ SELECT 'x'::text, ''::text, 'qualquer'::text, 'y'::text $f$");
      const estranho = await md5Fn(c, SIG_MAPA);
      expect(estranho).not.toBe(mapa.depois);
      expect((await erro(c, () => aplicarArquivo(c, POSF_940.mig)))?.msg).toMatch(/posf9994_fn: public\._corvo_mapa_permissao\(\) com texto inesperado/);
      expect((await erro(c, () => aplicarArquivo(c, POSF_940.down)))?.msg).toMatch(/posf9994_down: public\._corvo_mapa_permissao\(\) com texto inesperado/);
      expect(await md5Fn(c, SIG_MAPA), "nada mudou").toBe(estranho);
      expect(await md5Fn(c, SIG_CORE), "o core também ficou como estava").toBe(core.depois);
      // volta o mapa ao DEPOIS, desfaz só o core (estado misto) e confere que a ida completa o resto
      await c.query(defMapa);
      expect(await md5Fn(c, SIG_MAPA)).toBe(mapa.depois);
      await desfaz940(c);
      await c.query(defMapa); // mapa de novo no DEPOIS, core no ANTES
      expect(await md5Fn(c, SIG_CORE)).toBe(core.antes);
      expect(await md5Fn(c, SIG_MAPA)).toBe(mapa.depois);
      // o helper nao adivinha: avaliador no ANTES + mapa no DEPOIS = erro claro (nem "viva", nem "nao viva")
      await expect(posfViva(c)).rejects.toThrow(/a 999940 esta em ESTADO MISTO nesta txn \(no DEPOIS: public\._corvo_mapa_permissao\(\); fora do DEPOIS: public\._avaliar_condicoes_kanban_core/);
      try {
        await aplicarArquivo(c, POSF_940.mig);
      } finally {
        await zeraTravas(c);
      }
      expect(await md5Fn(c, SIG_CORE)).toBe(core.depois);
      expect(await md5Fn(c, SIG_MAPA)).toBe(mapa.depois);
      expect(await posfViva(c), "a ida completou o resto: viva de novo").toBe(true);
      // o outro estado misto (avaliador no DEPOIS, mapa no ANTES) tambem e erro claro
      await desfaz940(c);
      await c.query(defAv);
      await expect(posfViva(c)).rejects.toThrow(/ESTADO MISTO nesta txn \(no DEPOIS: public\._avaliar_condicoes_kanban_core/);
      expect(await md5Fn(c, SIG_CORE)).toBe(core.depois);
      expect(await md5Fn(c, SIG_MAPA)).toBe(mapa.antes);
    });
  });

  it("gatilho de mesmo nome com OUTRA forma (desligado, ou de outra função) recusa a ida, e o _down_drop não apaga gatilho de outro dono", async () => {
    await withTx(async (c) => {
      await preparo(c);
      // desligado: a ida recusa (não finge que o requisito está enfileirando)
      await c.query("ALTER TABLE public.modelo_prova_comentarios DISABLE TRIGGER trg_kanban_fila_upd");
      expect((await erro(c, () => aplicarArquivo(c, POSF_940.mig)))?.msg).toMatch(/posf9994_gat: o gatilho trg_kanban_fila_upd .* outra forma/);
    });
    // outra função com o nome do gatilho (função criada no próprio teste, na txn): a ida recusa e o _down_drop também (nada é apagado)
    await withTx(async (c) => {
      await preparo(c);
      await desfaz940(c);
      await c.query("CREATE FUNCTION public._posf_gatilho_outro() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NULL; END $f$");
      await c.query("DROP TRIGGER trg_kanban_fila_del ON public.modelo_prova_comentarios");
      await c.query("CREATE TRIGGER trg_kanban_fila_del AFTER DELETE ON public.modelo_prova_comentarios REFERENCING OLD TABLE AS antigas FOR EACH STATEMENT EXECUTE FUNCTION public._posf_gatilho_outro()");
      expect((await erro(c, () => aplicarArquivo(c, POSF_940.mig)))?.msg).toMatch(/posf9994_gat: o gatilho trg_kanban_fila_del .* outra forma/);
      expect((await erro(c, () => aplicarArquivo(c, POSF_940.downDrop)))?.msg).toMatch(/posf9994_dd: o gatilho trg_kanban_fila_del .* nao e o desta frente \(fila do kanban ou auditoria\) - nao apago/);
      expect(await posfGatilhos(c), "nenhum gatilho foi apagado pela recusa").toBe(4);
    });
  });
});

describe.skipIf(!RODA)("pós-F T1 (rodada 1) — o `_down` recusa enquanto uma loja exigir a chave", () => {
  const COLUNAS = ["kanban_requisitos", "revenda_kanban_requisitos", "kanban_requisitos_excecoes", "explosao_requisitos"] as const;
  /**
   * O texto da recusa do `_down` (R2 da revisão final): quem o lê normalmente JÁ voltou o site, e então a chave não sai mais pela Config da Loja (o editor do 71º não a mostra e a preserva ao salvar).
   * Por isso a frase manda deixar a 999940 viva ou tirar o requisito no site NOVO ANTES de voltar o site, e diz que o override só serve ao roteiro do freio dos obrigatórios, nunca a uma volta comum.
   */
  const RECUSA_DOWN_RABO =
    "deixe a 999940 viva \\(o site 71o funciona com ela\\) ou tire o requisito no site NOVO antes de voltar o site \\(depois de voltar o site a chave nao sai mais pela Config da Loja\\); " +
    "o override app\\.confirmo_volta_ajustes_prova so serve ao roteiro do freio dos obrigatorios, nunca a uma volta comum$";
  /** `explosao_requisitos` é uma LISTA de chaves; as outras 3 são objetos. */
  const comChave = (col: (typeof COLUNAS)[number]): unknown => (col === "explosao_requisitos" ? [KEY] : { etapa_b: [KEY] });
  const vazio = (col: (typeof COLUNAS)[number]): unknown => (col === "explosao_requisitos" ? [] : {});
  const poeChave = (c: Client, col: (typeof COLUNAS)[number], valor: unknown): Promise<unknown> =>
    semJwt(c, () => c.query(`UPDATE public.tenant_config SET ${col} = $2::jsonb WHERE tenant_id = $1`, [T, JSON.stringify(valor)]));
  const override = (c: Client, v: string): Promise<unknown> => c.query("SELECT set_config('app.confirmo_volta_ajustes_prova', $1, true)", [v]);
  const estado = async (c: Client): Promise<string> => `${await md5Fn(c, SIG_CORE)}|${await md5Fn(c, SIG_MAPA)}|${await posfGatilhos(c)}`;

  it("com a chave citada em qualquer das 4 colunas o _down recusa (P0001, nada muda); com a loja limpa passa", async () => {
    await withTx(async (c) => {
      await preparo(c);
      await quadro(c); // zera as colunas de requisitos da Loja Teste (a chave só entra abaixo)
      await semChaveEmNenhumaLoja(c); // e as das outras lojas da cópia (a guarda olha TODAS)
      const vivo = await estado(c);
      for (const col of COLUNAS) {
        await poeChave(c, col, comChave(col));
        const e = await erro(c, () => aplicarArquivo(c, POSF_940.down));
        expect(e?.code, col).toBe("P0001");
        expect(e?.msg, col).toMatch(new RegExp(`^posf9994_down: ajustes_prova_resolvidos em uso em .*\\(${T}\\); ${RECUSA_DOWN_RABO}`));
        expect(await estado(c), `${col}: a recusa não mudou nada`).toBe(vivo);
        await poeChave(c, col, vazio(col));
      }
      // a chave só como TEXTO de outra coisa (sem as aspas exatas) não conta: o `_down` passa
      await poeChave(c, "kanban_requisitos", { etapa_b: [`${KEY}_outra`] });
      await aplicarArquivo(c, POSF_940.down);
      expect(await posfViva(c)).toBe(false);
    });
  });

  it("o override app.confirmo_volta_ajustes_prova = 'sim' deixa o _down passar (só o 'sim' exato); o roteiro do freio reaplica a 999940 logo depois", async () => {
    await withTx(async (c) => {
      await preparo(c);
      await quadro(c);
      await semChaveEmNenhumaLoja(c);
      const { core, mapa } = POSF_940.md5;
      await poeChave(c, "kanban_requisitos", { etapa_a: ["data_aprovacao"], etapa_b: [KEY] });
      for (const v of ["", "nao", "SIM", "true"]) {
        await override(c, v);
        expect((await erro(c, () => aplicarArquivo(c, POSF_940.down)))?.msg, `override '${v}'`).toMatch(/posf9994_down: ajustes_prova_resolvidos em uso em/);
      }
      await override(c, "sim");
      try {
        await aplicarArquivo(c, POSF_940.down);
      } finally {
        await zeraTravas(c);
      }
      expect(await md5Fn(c, SIG_CORE), "o override soltou a volta: avaliador no ANTES").toBe(core.antes);
      expect(await md5Fn(c, SIG_MAPA), "mapa no ANTES").toBe(mapa.antes);
      expect(await posfGatilhos(c), "os 4 gatilhos ficam").toBe(4);
      // o dado da loja NÃO foi tocado (o requisito continua lá): a volta é só texto de função
      expect(
        (await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.tenant_config WHERE tenant_id = $1 AND kanban_requisitos::text LIKE '%\"ajustes_prova_resolvidos\"%'", [T])).n,
      ).toBe("1");
      // religar a 999940 (o roteiro: override -> 999940_down -> freio/999600 -> 999940 de novo): a ida não olha o override e volta tudo
      await override(c, "");
      try {
        await aplicarArquivo(c, POSF_940.mig);
      } finally {
        await zeraTravas(c);
      }
      expect(await md5Fn(c, SIG_CORE)).toBe(core.depois);
      expect(await md5Fn(c, SIG_MAPA)).toBe(mapa.depois);
      expect(await posfViva(c)).toBe(true);
      // sem o override o _down volta a recusar (a guarda é literal: recusa também o replay idempotente enquanto a chave estiver citada)
      expect((await erro(c, () => aplicarArquivo(c, POSF_940.down)))?.msg).toMatch(/posf9994_down: ajustes_prova_resolvidos em uso em/);
    });
  });

  it("loja com a chave SÓ em explosao_requisitos (\"Requisitos para enviar à Explosão\"): o _down recusa e nomeia a loja; com o override passa e o dado da loja fica", async () => {
    await withTx(async (c) => {
      await preparo(c);
      await quadro(c);
      await semChaveEmNenhumaLoja(c);
      const { core, mapa } = POSF_940.md5;
      const vivo = await estado(c);
      // as 3 colunas do kanban ficam SEM a chave: só o envio à Explosão a exige
      await poeChave(c, "explosao_requisitos", ["ordem_criacao_enviada", KEY]);
      const e = await erro(c, () => aplicarArquivo(c, POSF_940.down));
      expect(e?.code).toBe("P0001");
      expect(e?.msg).toMatch(new RegExp(`^posf9994_down: ajustes_prova_resolvidos em uso em .*\\(${T}\\); ${RECUSA_DOWN_RABO}`));
      expect(await estado(c), "a recusa não mudou nada").toBe(vivo);
      await override(c, "sim");
      try {
        await aplicarArquivo(c, POSF_940.down);
      } finally {
        await zeraTravas(c);
      }
      expect(await md5Fn(c, SIG_CORE)).toBe(core.antes);
      expect(await md5Fn(c, SIG_MAPA)).toBe(mapa.antes);
      expect(
        (await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.tenant_config WHERE tenant_id = $1 AND explosao_requisitos::text LIKE '%\"ajustes_prova_resolvidos\"%'", [T])).n,
        "o dado da loja não é tocado pela volta",
      ).toBe("1");
    });
  });

  it("os helpers de volta LIFO (sem999600, voltaSucessorasSePreciso) desfazem a 999940 mesmo com lojas usando o requisito, e devolvem o override ao que era", async () => {
    const ovr = async (c: Client): Promise<string> => (await um<{ v: string }>(c, "SELECT coalesce(current_setting('app.confirmo_volta_ajustes_prova', true), '') AS v")).v;
    const usandoOrequisito = async (c: Client): Promise<void> => {
      await quadro(c);
      await semChaveEmNenhumaLoja(c);
      await poeChave(c, "kanban_requisitos", { etapa_a: ["data_aprovacao"], etapa_b: [KEY] });
      const outro = await um<{ id: string }>(c, "SELECT tenant_id AS id FROM public.tenant_config WHERE tenant_id <> $1 ORDER BY tenant_id LIMIT 1", [T]);
      await semJwt(c, () => c.query("UPDATE public.tenant_config SET revenda_kanban_requisitos = $2::jsonb WHERE tenant_id = $1", [outro.id, JSON.stringify({ etapa_b: [KEY] })]));
    };
    await withTx(async (c) => {
      await preparo(c);
      await usandoOrequisito(c);
      expect((await erro(c, () => aplicarArquivo(c, POSF_940.down)))?.msg, "o arquivo cru recusa").toMatch(/posf9994_down: ajustes_prova_resolvidos em uso em/);
      await sem999600(c); // LIFO: a 999940 sai primeiro, depois a 999600 (as 2 so aceitam o texto da propria epoca)
      expect(await posfViva(c), "a 999940 saiu").toBe(false);
      expect(await ovr(c), "o override voltou ao que era").toBe("");
      expect((await um<{ v: boolean }>(c, "SELECT to_regprocedure('public._obrig_cond_ref_sku(uuid)') IS NULL AS v")).v, "a 999600 saiu").toBe(true);
    });
    await withTx(async (c) => {
      await preparo(c);
      await usandoOrequisito(c);
      await voltaSucessorasSePreciso(c); // a lista padrao inclui a 999600: a 999940 sai antes
      expect(await posfViva(c)).toBe(false);
      expect(await ovr(c)).toBe("");
    });
  });

  it("voltaSucessorasSePreciso com lista que NAO inclui a 999600 deixa a 999940 como esta (so desfaz quando a volta toca a 999600)", async () => {
    await withTx(async (c) => {
      await preparo(c);
      await voltaSucessorasSePreciso(c, LOSSG_SUCESSORAS.filter((x) => x.id === "995700" || x.id === "999730"));
      expect(await posfViva(c), "a lista filtrada nao mexe na 999940").toBe(true);
      await voltaSucessorasSePreciso(c, LOSSG_SUCESSORAS.filter((x) => x.id === "999600"));
      expect(await posfViva(c), "a lista com a 999600 desfaz a 999940 antes").toBe(false);
    });
  });

  it("outra loja (outro tenant) que cita a chave também faz o _down recusar, e a mensagem diz qual", async () => {
    await withTx(async (c) => {
      await preparo(c);
      await quadro(c);
      await semChaveEmNenhumaLoja(c);
      const outro = await um<{ id: string }>(c, "SELECT tenant_id AS id FROM public.tenant_config WHERE tenant_id <> $1 ORDER BY tenant_id LIMIT 1", [T]);
      expect(outro, "a cópia local tem mais de uma loja").toBeTruthy();
      await semJwt(c, () => c.query("UPDATE public.tenant_config SET kanban_requisitos = $2::jsonb WHERE tenant_id = $1", [outro.id, JSON.stringify({ etapa_b: [KEY] })]));
      const e = await erro(c, () => aplicarArquivo(c, POSF_940.down));
      expect(e?.msg).toContain(`(${outro.id})`);
    });
  });
});

describe.skipIf(!RODA)("pós-F T1 (rodada 1) — auditoria de `modelo_prova_comentarios` (gatilho padrão fn_audit)", () => {
  const linhas = async (c: Client, registro: string): Promise<{ acao: string; user_id: string | null; modelo_id: string | null; tabela: string | null; tenant_id: string }[]> =>
    (
      await c.query(
        "SELECT acao, user_id, modelo_id, tabela, tenant_id FROM public.audit_log WHERE tabela = 'modelo_prova_comentarios' AND registro_id = $1 ORDER BY acao",
        [registro],
      )
    ).rows;

  it("o gatilho é o padrão da casa (fn_audit, AFTER INSERT OR UPDATE OR DELETE, por linha, ligado)", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const t = await um<{ tgtype: number; fn: string; ativo: string; args: number }>(
        c,
        `SELECT t.tgtype::int AS tgtype, p.oid::regprocedure::text AS fn, t.tgenabled::text AS ativo, t.tgnargs::int AS args
           FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
          WHERE t.tgrelid = $1::regclass AND t.tgname = $2`,
        [POSF_940.tabela, POSF_940.gatilhoAuditoria],
      );
      expect(t).toEqual({ tgtype: 29, fn: "fn_audit()", ativo: "O", args: 0 });
      // a área da Auditoria (filtro "Planejamento") vem da tabela: nenhuma função nova decide isso
      expect((await um<{ a: string }>(c, "SELECT public._auditoria_area($1) AS a", ["modelo_prova_comentarios"])).a).toBe("planejamento");
      // os 2 padrões vizinhos (mural_*) têm a MESMA forma: o gatilho novo não inventa
      const vizinho = await um<{ tgtype: number }>(c, "SELECT t.tgtype::int AS tgtype FROM pg_trigger t WHERE t.tgname = 'audit_modelos' AND NOT t.tgisinternal");
      expect(vizinho.tgtype).toBe(29);
    });
  });

  it("comentar, resolver, reabrir e excluir (as 3 RPCs reais) deixam autor, hora e o card em audit_log; o excluir do fio ABERTO também", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const m = await card(c, { enviado: true, status: "entrada" });
      const f = await rpc<string>(c, "SELECT public.prova_comentar($1, 'ajuste auditado', NULL) AS v", [m]);
      let l = await linhas(c, f);
      expect(l.map((x) => x.acao), "comentar").toEqual(["criar"]);
      expect(l[0]).toMatchObject({ user_id: USER_TESTE, modelo_id: m, tabela: "modelo_prova_comentarios", tenant_id: T });
      await rpc(c, "SELECT public.prova_resolver($1, true) AS v", [f]);
      await rpc(c, "SELECT public.prova_resolver($1, false) AS v", [f]);
      l = await linhas(c, f);
      expect(l.filter((x) => x.acao === "editar"), "resolver e reabrir: 1 linha por UPDATE").toHaveLength(2);
      expect(l.filter((x) => x.acao === "editar").every((x) => x.user_id === USER_TESTE && x.modelo_id === m)).toBe(true);
      // o fio continua ABERTO: o autor o exclui e a exclusão fica no rastro (antes era invisível)
      await rpc(c, "SELECT public.prova_excluir($1) AS v", [f]);
      expect((await c.query("SELECT 1 FROM public.modelo_prova_comentarios WHERE id = $1", [f])).rowCount, "o fio saiu").toBe(0);
      l = await linhas(c, f);
      const ex = l.filter((x) => x.acao === "excluir");
      expect(ex, "excluir deixa 1 linha").toHaveLength(1);
      expect(ex[0]).toMatchObject({ user_id: USER_TESTE, modelo_id: m, tenant_id: T });
      // hora: a linha tem carimbo de agora
      const hora = await um<{ ok: boolean }>(c, "SELECT bool_and(created_at >= now() - interval '1 minute') AS ok FROM public.audit_log WHERE tabela = 'modelo_prova_comentarios' AND registro_id = $1", [f]);
      expect(hora.ok).toBe(true);
    });
  });

  it("com o _down aplicado o gatilho de auditoria continua gravando; depois do _down_drop a exclusão volta a não deixar rastro", async () => {
    await withTx(async (c) => {
      await preparo(c);
      const m = await card(c, { enviado: true, status: "entrada" });
      await desfaz940(c);
      const f1 = await rpc<string>(c, "SELECT public.prova_comentar($1, 'depois do _down', NULL) AS v", [m]);
      expect((await linhas(c, f1)).map((x) => x.acao), "o _down não toca o gatilho de auditoria").toEqual(["criar"]);
      await aplicarArquivo(c, POSF_940.downDrop);
      const f2 = await rpc<string>(c, "SELECT public.prova_comentar($1, 'depois do _down_drop', NULL) AS v", [m]);
      expect(await linhas(c, f2), "sem o gatilho, sem rastro (o estado de antes da frente)").toEqual([]);
    });
  });

  it("gatilho de auditoria DESLIGADO, ou de outra função, recusa a ida; o _down_drop não apaga o de outro dono", async () => {
    await withTx(async (c) => {
      await preparo(c);
      await c.query(`ALTER TABLE public.modelo_prova_comentarios DISABLE TRIGGER ${POSF_940.gatilhoAuditoria}`);
      expect((await erro(c, () => aplicarArquivo(c, POSF_940.mig)))?.msg).toMatch(/posf9994_gat: o gatilho audit_modelo_prova_comentarios .* outra forma/);
    });
    await withTx(async (c) => {
      await preparo(c);
      await desfaz940(c);
      await c.query("CREATE FUNCTION public._posf_audit_outro() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NULL; END $f$");
      await c.query(`DROP TRIGGER ${POSF_940.gatilhoAuditoria} ON public.modelo_prova_comentarios`);
      await c.query(`CREATE TRIGGER ${POSF_940.gatilhoAuditoria} AFTER INSERT OR DELETE OR UPDATE ON public.modelo_prova_comentarios FOR EACH ROW EXECUTE FUNCTION public._posf_audit_outro()`);
      expect((await erro(c, () => aplicarArquivo(c, POSF_940.mig)))?.msg).toMatch(/posf9994_gat: o gatilho audit_modelo_prova_comentarios .* outra forma/);
      expect((await erro(c, () => aplicarArquivo(c, POSF_940.downDrop)))?.msg).toMatch(/posf9994_dd: o gatilho audit_modelo_prova_comentarios .* nao e o desta frente \(fila do kanban ou auditoria\) - nao apago/);
      expect(await posfGatilhos(c), "nada foi apagado pela recusa").toBe(4);
    });
  });
});

describe.skipIf(!RODA)("pós-F T1 — arquivos", () => {
  const le = (rel: string): string => readFileSync(ROOT + rel, "utf8");
  it("o arquivo da ida e o _down nao tem DROP TRIGGER (so o _down_drop tem)", () => {
    expect(le(POSF_940.mig)).not.toMatch(/DROP\s+TRIGGER/i);
    expect(le(POSF_940.down)).not.toMatch(/DROP\s+TRIGGER/i);
    expect(le(POSF_940.downDrop)).toMatch(/DROP\s+TRIGGER\s+IF\s+EXISTS\s+trg_kanban_fila_ins/);
  });

  it("o cabeçalho ACCEPTED-MD5 da ida e as constantes do helper dizem o mesmo; mensagens de erro e comentários em ASCII", () => {
    const ida = le(POSF_940.mig);
    const { core, mapa } = POSF_940.md5;
    for (const h of [core.antes, core.depois, mapa.antes, mapa.depois]) expect(ida, h).toContain(h);
    // `RAISE` que vira erro de API é só ASCII (o corpo do core guarda 1 travessão antigo, num comentário, que o md5 de hoje exige); vale para os 3 arquivos
    for (const rel of [POSF_940.mig, POSF_940.down, POSF_940.downDrop]) {
      const msgs = [...le(rel).matchAll(/RAISE EXCEPTION\s+'((?:[^']|'')*)'/g)];
      expect(msgs.length, rel).toBeGreaterThan(0);
      for (const m of msgs) expect(/^[\x20-\x7e]*$/.test(m[1]), `${rel}: ${m[1]}`).toBe(true);
    }
  });

  it("o gatilho de auditoria: criado na ida (sem DROP), e só o _down_drop o apaga; o _down cita o override e o texto não diz que o gatilho/requisito fica 'inerte'", () => {
    expect(le(POSF_940.mig)).toMatch(/CREATE TRIGGER audit_modelo_prova_comentarios AFTER INSERT OR DELETE OR UPDATE ON public\.modelo_prova_comentarios FOR EACH ROW EXECUTE FUNCTION public\.fn_audit\(\)/);
    expect(le(POSF_940.downDrop)).toMatch(/DROP\s+TRIGGER\s+IF\s+EXISTS\s+audit_modelo_prova_comentarios/);
    const down = le(POSF_940.down);
    expect(down).toContain("app.confirmo_volta_ajustes_prova");
    for (const rel of [POSF_940.mig, POSF_940.down, POSF_940.downDrop]) expect(le(rel), rel).not.toMatch(/inerte/i);
  });

  it("R2 (revisão final): ida e _down dizem a ORDEM da volta comum (tirar o requisito no site NOVO ANTES de voltar o site, ou deixar a 999940 viva) e que o override nunca serve a uma volta comum", () => {
    for (const rel of [POSF_940.mig, POSF_940.down]) {
      const t = le(rel);
      expect(t, rel).toMatch(/Passo 0 da volta CONTA as lojas que citam a chave nessas 4 colunas/);
      expect(t, rel).toMatch(/ANTES de voltar o SITE, tire o requisito no site NOVO \(Config da Loja\)/);
      expect(t, rel).toMatch(/Depois de voltar o SITE nao da mais para tirar/);
      expect(t, rel).toMatch(/NUNCA serve para uma volta comum/);
      // a instrucao antiga ("tire o requisito na Config da Loja antes") nao da para cumprir depois de voltar o site: nao pode voltar
      expect(t, rel).not.toMatch(/tir(e|ar) o requisito na Config da Loja antes/);
    }
  });
});
