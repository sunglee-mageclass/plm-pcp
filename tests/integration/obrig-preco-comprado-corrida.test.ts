// Campos obrigatórios em 2 níveis (Deploy E), Task 9B — item 7: a ORDEM DE TRAVAS da função nova em 2 conexões REAIS na cópia local, as duas revertidas (molde: bxe-corrida.test.ts).
// `salvar_card_comprado_com_preco` pega card (advisory) -> CAD -> linha do card -> linha do produto; `salvar_produto_acabado` pega produto -> card (a ordem do `_core` dele). Em ordem OPOSTA o PostgreSQL tem de desfazer UMA das duas
// com 40P01 (deadlock detectado) e a outra tem de terminar: nunca as duas paradas. O entrelaçamento é FORÇADO (B segura a linha do produto como o 1º passo do `salvar_produto_acabado`; A, a função nova, para na linha do produto já
// segurando o card; B então chama a função REAL, que pede o card). Cards e produtos são os que já estão na loja ativa do usuário de teste na cópia (só lidos; nada é criado nem commitado). `lock_timeout` (10s) > `deadlock_timeout` (1s) para o 40P01 vir antes
// de um 55P03; `statement_timeout` (30s) é o teto: se travasse, o teste falha por 57014 em vez de pendurar.
// ⚠️ A função nova precisa estar APLICADA na cópia (`psql -f`): aplicar DDL numa das conexões seguraria travas de tabela contra a outra.
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { hasDb, ehBancoLocal, dbUrl, USER_TESTE } from "./db";

const RODA = hasDb && ehBancoLocal();
const CLAIMS = JSON.stringify({ sub: USER_TESTE, role: "authenticated" });
const NOVA = `SELECT public.salvar_card_comprado_com_preco($1::uuid, '{}'::jsonb, $2::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '{"tocar_varejo": true, "preco_varejo_fixo": 123.45}'::jsonb)`;
const SALVAR_PRODUTO = `SELECT public.salvar_produto_acabado($1::uuid, '{}'::jsonb, '[]'::jsonb, NULL::int)`;

interface Alvo { card: string; produto: string; rev: number }
const codigo = (r: PromiseSettledResult<unknown>): string => (r.status === "rejected" ? String((r.reason as { code?: string }).code) : "ok");

async function conecta(): Promise<Client> {
  const x = new Client({ connectionString: dbUrl()!, ssl: false });
  await x.connect();
  return x;
}
async function abreTxn(x: Client): Promise<void> {
  await x.query("BEGIN");
  await x.query("SET LOCAL lock_timeout = '10s'");
  await x.query("SET LOCAL statement_timeout = '30s'");
}
/** Entra como o super admin da Loja Teste, com o papel `authenticated` (as funções são DEFINER; o JWT é o que `auth.uid()` lê). */
async function comoSuper(x: Client): Promise<void> {
  await x.query("SELECT set_config('request.jwt.claims', $1, true)", [CLAIMS]);
  await x.query("SET LOCAL ROLE authenticated");
}
async function fecha(...xs: Client[]): Promise<void> {
  for (const x of xs) {
    await x.query("ROLLBACK").catch(() => {});
    await x.end().catch(() => {});
  }
}
/** Um card de revenda com produto da Loja Teste (dado da cópia, só lido). */
async function alvo(c: Client): Promise<Alvo> {
  const viva = (await c.query("SELECT to_regprocedure('public.salvar_card_comprado_com_preco(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)') IS NOT NULL AS v")).rows[0].v;
  if (!viva) throw new Error("pre-requisito: a 998900 nao esta aplicada na copia local (psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261231998900_obrig_preco_comprado_card.sql)");
  // o card tem de ser da loja ATIVA do usuario (os `_core` de preco filtram por `get_user_tenant_id()`); na copia local o super admin de teste esta na "Ave Rara"
  const r = await c.query(
    `SELECT m.id AS card, pa.id AS produto, m.rev FROM public.modelos m JOIN public.produtos_acabados pa ON pa.modelo_id = m.id JOIN public.users u ON u.tenant_id = m.tenant_id
      WHERE u.id = $1 AND m.origem = 'revenda' AND m.custo_fechado_em IS NULL AND NOT coalesce(m.lacrado, false) ORDER BY m.id LIMIT 1`, [USER_TESTE]);
  expect(r.rows[0], "a loja ativa do usuario de teste precisa de 1 card de revenda com produto").toBeTruthy();
  return { card: r.rows[0].card, produto: r.rows[0].produto, rev: Number(r.rows[0].rev) };
}
/** A conexão `pid` está parada numa trava (Lock)? Lido por uma 3ª conexão, fora de transação. */
async function esperaTrava(c: Client, pid: number): Promise<boolean> {
  for (let i = 0; i < 100; i++) {
    const w = (await c.query("SELECT wait_event_type AS t FROM pg_stat_activity WHERE pid = $1", [pid])).rows[0];
    if (w?.t === "Lock") return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}
const pidDe = async (x: Client): Promise<number> => Number((await x.query("SELECT pg_backend_pid() AS p")).rows[0].p);

describe.skipIf(!RODA)("998900 — item 7: função nova × salvar_produto_acabado em ordem oposta (2 conexões): no máximo um 40P01, nunca trava", () => {
  it("B segura o produto e depois pede o card; A (função nova) segura o card e pede o produto: o banco desfaz UMA com 40P01 e a outra termina", async () => {
    const c = await conecta();
    const a = await conecta();
    const b = await conecta();
    try {
      const al = await alvo(c);
      await abreTxn(a);
      await abreTxn(b);
      const pidA = await pidDe(a);
      await b.query("SELECT 1 FROM public.produtos_acabados WHERE id = $1 FOR UPDATE", [al.produto]); // B = 1º passo do salvar_produto_acabado: a linha do produto
      await comoSuper(a);
      const pa = a.query(NOVA, [al.card, al.rev]);
      pa.catch(() => {});
      expect(await esperaTrava(c, pidA), "A parou numa trava: a linha do produto que B segura (A já tem o card)").toBe(true);
      await comoSuper(b);
      const pb = b.query(SALVAR_PRODUTO, [al.produto]); // B = a função REAL: pede o card, que A segura
      pb.catch(() => {});
      const t0 = Date.now();
      const primeira = await Promise.race([
        pa.then(() => ({ quem: "a" as const, cod: "ok" }), (e) => ({ quem: "a" as const, cod: String(e.code), msg: String(e.message) })),
        pb.then(() => ({ quem: "b" as const, cod: "ok" }), (e) => ({ quem: "b" as const, cod: String(e.code), msg: String(e.message) })),
      ]);
      expect(`${primeira.cod} ${"msg" in primeira ? primeira.msg : ""}`.slice(0, 120), `quem: ${primeira.quem}; o primeiro a terminar foi a vítima do deadlock`).toMatch(/^40P01/);
      expect(Date.now() - t0, "o deadlock foi detectado pelo banco (deadlock_timeout de 1s), não pelo timeout").toBeLessThan(8000);
      const vitima = primeira.quem === "a" ? a : b;
      const sobrevivente = primeira.quem === "a" ? pb : pa;
      await vitima.query("ROLLBACK"); // a vítima solta as travas; a outra segue
      const rs = await Promise.allSettled([sobrevivente]);
      expect(["40P01", "55P03", "57014"], "a sobrevivente não travou nem tomou o deadlock").not.toContain(codigo(rs[0]));
    } finally {
      await fecha(a, b, c);
    }
  }, 60000);

  it("duas chamadas da função nova no MESMO card se enfileiram na trava do card (sem deadlock): a 2ª espera e passa quando a 1ª termina", async () => {
    const c = await conecta();
    const a = await conecta();
    const b = await conecta();
    try {
      const al = await alvo(c);
      await abreTxn(a);
      await abreTxn(b);
      const pidB = await pidDe(b);
      await comoSuper(a);
      await a.query(NOVA, [al.card, al.rev]); // A grava preço + card (dentro da txn dela)
      await comoSuper(b);
      const pb = b.query(NOVA, [al.card, al.rev]);
      pb.catch(() => {});
      expect(await esperaTrava(c, pidB), "B espera a trava do card de A").toBe(true);
      await a.query("ROLLBACK"); // A termina (revertida): B segue
      const rb = await Promise.allSettled([pb]);
      expect(codigo(rb[0]), "B passou depois que A soltou (o rev lido por B é o mesmo: A reverteu)").toBe("ok");
    } finally {
      await fecha(a, b, c);
    }
  }, 60000);
});
