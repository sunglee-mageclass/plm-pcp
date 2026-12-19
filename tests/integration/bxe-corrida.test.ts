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

async function abre(): Promise<{ a: Client; b: Client; pidA: number }> {
  const a = new Client({ connectionString: dbUrl()!, ssl: false });
  const b = new Client({ connectionString: dbUrl()!, ssl: false });
  await a.connect();
  await b.connect();
  await a.query("BEGIN");
  await b.query("BEGIN");
  for (const x of [a, b]) await x.query("SET LOCAL lock_timeout = '15s'");
  const pidA = (await um<{ p: number }>(a, "SELECT pg_backend_pid() AS p")).p; // lido ANTES (a conexão ocupada enfileira consultas)
  return { a, b, pidA };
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
