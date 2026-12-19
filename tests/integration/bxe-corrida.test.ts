// "Salvar a Explosão enviada refaz a baixa" — Task 1, RF-5: a ordem das travas (D4), em 2 conexões REAIS na cópia local, as duas revertidas (molde: urgb-r4-servicos-da-mo, "fix round 1").
// Salvar confirmado (A) × Reverter o corte (B) no MESMO produto: o Reverter pega 1º a trava do corte da loja (advisory `corte_tenant:<loja>`) e depois a linha do produto; o Salvar de hoje (64º) pega 1º a
// linha do produto (a versão) e só depois a trava do corte → travamento cruzado (40P01). A 700000 inverte: trava do corte 1º, linha do produto depois.
// ⚠️ SÓ a conexão A tem a migration (e a Auditoria que ela exige: a 610000 deixa AccessExclusive em `audit_log` até o fim da txn de A): B só usa primitivas que não tocam tabela auditada (advisory + SELECT … FOR UPDATE
// do produto, o mesmo bloqueio de linha do UPDATE do Reverter). Produto = um já ENVIADO da Loja Teste da cópia, só lido; tudo revertido. `BXE_VERMELHO=1`: A sem a 700000 → estes testes têm de FALHAR (40P01 / 55P03).
// O P0409 de "mesma versão" não dá para ver com 2 txn sem commit (B não enxerga o que A grava): é provado em sequência em bxe-salvar.test.ts (RF-5).
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { hasDb, ehBancoLocal, dbUrl, um, TENANT_TESTE as T } from "./db";
import { aplicaBxe } from "./bxe-helpers";
import { usuarios } from "./bxe-fixture";

const RODA = hasDb && ehBancoLocal();

type Alvo = { cad: string; rev: number };
const ESPERA_ADVISORY = "SELECT wait_event_type AS t, wait_event AS e FROM pg_stat_activity WHERE pid = $1";

async function abre(): Promise<{ a: Client; b: Client; pidA: number; pidB: number }> {
  const a = new Client({ connectionString: dbUrl()!, ssl: false });
  const b = new Client({ connectionString: dbUrl()!, ssl: false });
  await a.connect();
  await b.connect();
  await a.query("BEGIN");
  await b.query("BEGIN");
  for (const x of [a, b]) await x.query("SET LOCAL lock_timeout = '15s'");
  const pidA = (await um<{ p: number }>(a, "SELECT pg_backend_pid() AS p")).p; // lido ANTES (a conexão ocupada enfileira consultas)
  const pidB = (await um<{ p: number }>(b, "SELECT pg_backend_pid() AS p")).p;
  return { a, b, pidA, pidB };
}
async function fecha(...xs: Client[]) {
  for (const x of xs) {
    await x.query("ROLLBACK").catch(() => {});
    await x.end().catch(() => {});
  }
}
/** Um produto JÁ enviado da Loja Teste, com tudo conferido (o envio confirmado passa), lido por A (dado da cópia, nada gravado). */
async function alvo(a: Client): Promise<Alvo> {
  const r = await a.query(
    `select k.id, k.rev from public.cad k
      where k.tenant_id = $1 and k.enviado_corte
        and not exists (select 1 from public.cad_aviamentos ca where ca.cad_id = k.id and ca.aviamento_id is not null group by ca.aviamento_id, ca.variante_aviamento_id having count(ca.quantidade_separar) = 0)
        and not exists (select 1 from public.cad_etiquetas ce where ce.cad_id = k.id and ce.quantidade_enviar is null and coalesce(ce.enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb)
      order by k.id limit 1`, [T]);
  expect(r.rows[0], "a Loja Teste da cópia precisa de 1 produto enviado com tudo conferido").toBeTruthy();
  return { cad: r.rows[0].id, rev: Number(r.rows[0].rev) };
}
const codigo = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? String((r.reason as { code?: string }).code) : "ok");
async function esperaAdvisory(b: Client, pidA: number): Promise<boolean> {
  for (let i = 0; i < 100; i++) {
    const w = (await b.query(ESPERA_ADVISORY, [pidA])).rows[0];
    if (w?.t === "Lock") return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

/**
 * B segura a trava do corte da loja (o 1º passo do Reverter). A chama `sql` (que no texto novo para JÁ na trava do corte, ANTES de tocar a linha do produto). Devolve o que A e B viram.
 * `nowait` = B pede a linha do produto SEM esperar (FOR UPDATE NOWAIT: se A a segura, 55P03); senão B espera pela linha (o 2º passo do Reverter: o UPDATE do produto) — com A segurando a linha e B a trava, é deadlock.
 */
async function rodada(sql: string, nowait: boolean) {
  const { a, b, pidA } = await abre();
  try {
    await aplicaBxe(a); // só A (ver o cabeçalho); respeita BXE_VERMELHO
    await a.query("SET LOCAL lock_timeout = '15s'");
    await usuarios(a);
    const al = await alvo(a);
    await b.query("SELECT pg_advisory_xact_lock(hashtext('corte_tenant:' || $1::text))", [T]); // B = Reverter (1º passo)
    const pa = a.query(sql, [al.cad, al.rev]);
    pa.catch(() => {});
    const esperou = await esperaAdvisory(b, pidA);
    // B = Reverter (2º passo): a linha do produto
    const t0 = Date.now();
    const pb = b.query(`SELECT 1 FROM public.cad WHERE id = $1 FOR UPDATE${nowait ? " NOWAIT" : ""}`, [al.cad]);
    pb.catch(() => {});
    const rb = await Promise.allSettled([pb]);
    const bMs = Date.now() - t0;
    await b.query("ROLLBACK").catch(() => {}); // solta a trava do corte: A prossegue
    const ra = await Promise.allSettled([pa]);
    return { a: ra[0], b: rb[0], esperou, bMs };
  } finally {
    await fecha(a, b);
  }
}

const SALVAR = `select public.salvar_explosao($1::uuid, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, $2::integer, true)`;
const SALVAR_SEM_CONFIRMAR = `select public.salvar_explosao($1::uuid, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, $2::integer, false)`;
const REENVIAR = `select public.baixar_estoque_tecido_corte($1::uuid, $2::integer)`;

describe.skipIf(!RODA)("700000 — RF-5 Salvar confirmado × Reverter o corte (2 conexões): sem travamento cruzado", () => {
  it("Salvar confirmado: A espera a trava do corte SEM segurar a linha do produto — B (Reverter) passa na hora e A termina depois que B solta (sem 40P01)", async () => {
    const r = await rodada(SALVAR, false);
    expect(r.esperou, "A parou numa trava (a do corte da loja que B segura)").toBe(true);
    expect(codigo(r.b), "B pegou a linha do produto").toBe("ok");
    expect(r.bMs, "B não esperou por A").toBeLessThan(900);
    expect(codigo(r.a), "A terminou depois que B soltou").toBe("ok");
  }, 60000);

  it("diagnóstico: enquanto A espera a trava do corte, a linha do produto está LIVRE (FOR UPDATE NOWAIT de B passa; no texto do 64º A já segurava a linha: 55P03)", async () => {
    const r = await rodada(SALVAR, true);
    expect(r.esperou).toBe(true);
    expect(codigo(r.b)).toBe("ok");
    expect(codigo(r.a)).toBe("ok");
  }, 60000);

  it("Reenviar antigo (`baixar_estoque_tecido_corte`): a mesma ordem — trava do corte 1º, versão do produto depois", async () => {
    const r = await rodada(REENVIAR, false);
    expect(r.esperou).toBe(true);
    expect(codigo(r.b)).toBe("ok");
    expect(r.bMs).toBeLessThan(900);
    expect(codigo(r.a)).toBe("ok");
  }, 60000);

  it("o Salvar de produto já enviado SEM confirmar (`_enviar = false`) também respeita a ordem: pega a trava do corte antes da linha", async () => {
    const r = await rodada(SALVAR_SEM_CONFIRMAR, false);
    expect(r.esperou).toBe(true);
    expect(codigo(r.b)).toBe("ok");
    expect(codigo(r.a)).toBe("ok");
  }, 60000);
});

// ======================================================================================================================================
// RODADA 1 da revisão · M-3: o Salvar SEM versão (`_rev_base` nulo) também tranca a linha do produto
// ======================================================================================================================================
// Sem versão o 64º não trancava a linha (`_explosao_check_rev` sai na hora): um envio de outra pessoa que terminasse DEPOIS da leitura do `enviado_corte` deixava este Salvar gravar quantidade sem refazer a baixa.
// Agora a linha do produto é trancada (FOR UPDATE) mesmo sem versão, e a leitura que decide vem DEPOIS da trava (o envio que terminou vira P0409 `conflito_versao`).
// ORDEM ÚNICA DE TRAVAS (CLAUDE.md, inv. 8: card → CAD → linha do cad → …): `salvar_explosao` NÃO pega a chave do card nem a do CAD; pega só a trava do corte da loja (quando enviado ou `_enviar`) e DEPOIS a linha do
// produto — a mesma posição da linha com versão. Nenhuma espera dele vai da linha para uma chave: sem ciclo com o envio (card → CAD → linha), o Reverter (corte → CAD → linha) nem o Reenviar (corte → linha).
/** Um produto NÃO enviado da Loja Teste (dado da cópia, só lido): o que o envio de outra pessoa está para enviar. */
async function alvoNaoEnviado(a: Client): Promise<Alvo> {
  const r = await a.query(`select k.id, k.rev from public.cad k where k.tenant_id = $1 and not coalesce(k.enviado_corte, false) order by k.id limit 1`, [T]);
  expect(r.rows[0], "a Loja Teste da cópia precisa de 1 produto NÃO enviado").toBeTruthy();
  return { cad: r.rows[0].id, rev: Number(r.rows[0].rev) };
}
const SALVAR_SEM_VERSAO = `select public.salvar_explosao($1::uuid, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, null::integer, false)`;
const SALVAR_SEM_VERSAO_ENVIANDO = `select public.salvar_explosao($1::uuid, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, null::integer, true)`;
const FUNDO_ABERTO = (cad: string) => ["SELECT 1 FROM public.cad WHERE id = $1 FOR UPDATE", [cad]] as const;

describe.skipIf(!RODA)("700000 · rodada 1 — M-3: Salvar sem versão tranca a linha do produto (2 conexões)", () => {
  it("B segura a linha do produto (o envio de outra pessoa no meio): o Salvar SEM versão de A ESPERA a linha e termina quando B solta; sem a trava, A passaria por cima do envio", async () => {
    const { a, b, pidA } = await abre();
    try {
      await aplicaBxe(a);
      await a.query("SET LOCAL lock_timeout = '15s'");
      await usuarios(a);
      const al = await alvoNaoEnviado(a);
      await b.query(...FUNDO_ABERTO(al.cad)); // B = o envio de outra pessoa (a linha do produto trancada)
      const pa = a.query(SALVAR_SEM_VERSAO, [al.cad]);
      pa.catch(() => {});
      const esperou = await esperaAdvisory(b, pidA);
      await b.query("ROLLBACK"); // o envio termina: A segue
      const ra = await Promise.allSettled([pa]);
      expect(esperou, "A parou numa trava (a linha do produto que B segura)").toBe(true);
      expect(codigo(ra[0]), "A terminou depois que B soltou").toBe("ok");
    } finally {
      await fecha(a, b);
    }
  }, 60000);

  it("controle: COM versão A também espera a linha (a trava de sempre); o P0409 `conflito_versao` aparece quando a versão não confere", async () => {
    const { a, b, pidA } = await abre();
    try {
      await aplicaBxe(a);
      await a.query("SET LOCAL lock_timeout = '15s'");
      await usuarios(a);
      const al = await alvoNaoEnviado(a);
      await b.query(...FUNDO_ABERTO(al.cad));
      const pa = a.query(`select public.salvar_explosao($1::uuid, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, $2::integer, false)`, [al.cad, al.rev + 1000]);
      pa.catch(() => {});
      const esperou = await esperaAdvisory(b, pidA);
      await b.query("ROLLBACK");
      const ra = await Promise.allSettled([pa]);
      expect(esperou).toBe(true);
      expect(codigo(ra[0]), "versão que não confere").toBe("P0409");
    } finally {
      await fecha(a, b);
    }
  }, 60000);

  it("ordem de travas: o envio (card → CAD → linha) e o Reverter/Reenviar (corte → linha) NÃO travam em ciclo com o Salvar sem versão — nenhum 40P01/55P03, nas duas ordens", async () => {
    // (1) A (Salvar sem versão, não enviado) termina PRIMEIRO e segura a linha; B = o envio (chave do card → chave do CAD → linha) espera a linha e passa quando A solta
    {
      const { a, b, pidB } = await abre();
      try {
        await aplicaBxe(a);
        await a.query("SET LOCAL lock_timeout = '15s'");
        await usuarios(a);
        const al = await alvoNaoEnviado(a);
        await um(a, SALVAR_SEM_VERSAO, [al.cad]); // A passou e segura a linha até o fim da txn
        await b.query("SELECT pg_advisory_xact_lock(hashtext('cad:modelo_id:' || $1::text))", [al.cad]);
        await b.query("SELECT pg_advisory_xact_lock(hashtext($1::text))", [al.cad]);
        const pb = b.query(...FUNDO_ABERTO(al.cad));
        pb.catch(() => {});
        const esperou = await esperaAdvisory(a, pidB);
        await a.query("ROLLBACK");
        const rb = await Promise.allSettled([pb]);
        expect(esperou, "B (o envio) esperou a linha que A segura").toBe(true);
        expect(codigo(rb[0]), "B passou depois que A soltou").toBe("ok");
      } finally {
        await fecha(a, b);
      }
    }
    // (2) B = Reverter/Reenviar: segura a trava do corte e pede a linha; A = Salvar sem versão que CONFIRMA (trava do corte 1º): A espera o corte, B passa na hora, A termina — sem 40P01
    {
      const { a, b, pidA } = await abre();
      try {
        await aplicaBxe(a);
        await a.query("SET LOCAL lock_timeout = '15s'");
        await usuarios(a);
        const al = await alvoNaoEnviado(a);
        await b.query("SELECT pg_advisory_xact_lock(hashtext('corte_tenant:' || $1::text))", [T]);
        const pa = a.query(SALVAR_SEM_VERSAO_ENVIANDO, [al.cad]);
        pa.catch(() => {});
        const esperou = await esperaAdvisory(b, pidA);
        const t0 = Date.now();
        const rb = await Promise.allSettled([b.query(...FUNDO_ABERTO(al.cad))]);
        const bMs = Date.now() - t0;
        await b.query("ROLLBACK");
        const ra = await Promise.allSettled([pa]);
        expect(esperou, "A esperou a trava do corte").toBe(true);
        expect(codigo(rb[0]), "B pegou a linha na hora (A ainda não a tinha)").toBe("ok");
        expect(bMs).toBeLessThan(900);
        expect(["40P01", "55P03"], "A não pode travar em ciclo").not.toContain(codigo(ra[0]));
      } finally {
        await fecha(a, b);
      }
    }
  }, 90000);
});
