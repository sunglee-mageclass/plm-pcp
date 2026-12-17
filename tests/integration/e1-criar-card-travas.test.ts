// E1 — micro-correção N1 (Ruling 96, re-revisão da onda da revisão final): a ORDEM ÚNICA DE TRAVAS do Plan. Tecido = `colecoes` → vagas. O Salvar (`_salvar_plan_tecido_cards_core`) segura `colecoes FOR UPDATE` primeiro e depois
// apaga/regrava as vagas (cascata); o "Criar card" (`_plan_tecido_criar_card_core`), com a guarda "a vaga que já tem card não cria outro", passou a travar a VAGA (`FOR UPDATE`) ANTES de a FK `modelos.colecao_id` pegar
// `FOR KEY SHARE` em `colecoes` no INSERT = ciclo novo (40P01) "Criar card × Salvar" na mesma coleção. A correção (20261231176000, regerada): o Criar trava `colecoes … FOR KEY SHARE` ANTES da vaga.
//
// O que este arquivo prova:
//   1. por LEITURA da ordem: no texto da função (migration), `for key share` em `colecoes` vem ANTES do `for update` da vaga, que vem ANTES do INSERT em `modelos`;
//   2. COMPORTAMENTO com 2 conexões REAIS (o Salvar e o Criar card na MESMA coleção, SQL das tabelas e FKs reais): a função da migration (texto EXTRAÍDO do arquivo, com os 3 chamadores de dentro trocados por stubs — só as
//      travas importam) com a ordem NOVA não dá deadlock; a MESMA função sem o `for key share` (= a ordem ANTIGA) dá 40P01 — o alarme não é vacuamente verde.
// COMO a função roda sem a migration aplicada: o teste NUNCA aplica migration na cópia. A função de teste é criada como objeto de SESSÃO em `pg_temp` (some quando a conexão fecha) a partir do texto do arquivo; só a semente
// (coleção/plano/vaga, marcador abaixo) é COMMITADA na cópia — a 2ª sessão não enxerga txn aberta — e APAGADA no fim (cada teste no `finally`, com a semente DENTRO do `try`: falha no meio do semear também limpa; o
// `beforeAll` E o `afterAll` varrem a sobra por marcador — Ruling 98, Debugger 16/dez). Só na cópia local.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Client } from "pg";
import { hasDb, ehBancoLocal, dbUrl, um, TENANT_TESTE } from "./db";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MARCA = "ITEST-E1N1-CONC";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIGRATION = readFileSync(`${ROOT}supabase/migrations/20261231176000_e1_sobra_gravar.sql`, "utf8");

/** O texto de `_plan_tecido_criar_card_core` EXATAMENTE como a migration o cria. */
function textoDoCore(): string {
  const ini = MIGRATION.indexOf("CREATE OR REPLACE FUNCTION public._plan_tecido_criar_card_core(");
  expect(ini, "função na migration").toBeGreaterThan(0);
  const fim = MIGRATION.indexOf("$function$;", ini);
  expect(fim).toBeGreaterThan(ini);
  return MIGRATION.slice(ini, fim + "$function$;".length);
}
/** A função de teste: o texto da migration com o nome em `pg_temp` e os 3 chamadores de DENTRO (gravador do card, derivação, insumos padrão) trocados por stubs — só as TRAVAS interessam. */
function sondaDe(nome: string, semKeyShare: boolean): string {
  let t = textoDoCore();
  const troca = (a: string, b: string, n = 1) => {
    expect(t.split(a).length - 1, a).toBe(n);
    t = t.split(a).join(b);
  };
  troca("CREATE OR REPLACE FUNCTION public._plan_tecido_criar_card_core(", `CREATE FUNCTION pg_temp.${nome}(`);
  troca("public._e1_card_gravar_do_plano(", "pg_temp._sonda_stub5(");
  troca("public._insumos_padrao_aplicar(", "pg_temp._sonda_stub1(");
  troca("public._e1_plano_derivar(", "pg_temp._sonda_stub1(");
  // a ordem ANTIGA (sem a trava da colecao): a MESMA função sem o `for key share` — a 1ª trava vira a da vaga, como era no commit anterior da onda
  if (semKeyShare) troca("from colecoes where id = _colecao_id for key share;", "from colecoes where id = _colecao_id;");
  return t;
}
const J = (v: unknown) => JSON.stringify(v);

describe.skipIf(!RODA)("E1 N1 — o Criar card segue a ordem de travas do Salvar do Plan. Tecido (colecoes → vagas): 2 conexões reais, semente COMMITADA e apagada no fim", () => {
  let admin: Client;
  const conectar = async (): Promise<Client> => {
    const c = new Client({ connectionString: dbUrl()!, ssl: false });
    await c.connect();
    return c;
  };
  async function abre(c: Client): Promise<number> {
    await c.query("BEGIN");
    await c.query("SET LOCAL lock_timeout = '20s'");
    await c.query("SET LOCAL statement_timeout = '60s'");
    await c.query("SET LOCAL deadlock_timeout = '200ms'"); // o detector roda no processo que espera: nas DUAS sessões
    return (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
  }
  async function esperaBloqueada(pid: number): Promise<void> {
    for (let i = 0; i < 100; i++) {
      const r = await um<{ n: number }>(admin, "SELECT count(*)::int AS n FROM pg_locks WHERE pid = $1 AND NOT granted", [pid]);
      if (r.n > 0) return;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error("a sessão não ficou esperando a trava da outra");
  }
  /** a sonda como objeto de SESSÃO (pg_temp, autocommit: some quando a conexão fecha) + os 2 stubs */
  async function instala(c: Client, nome: string, semKeyShare: boolean): Promise<void> {
    await c.query("CREATE FUNCTION pg_temp._sonda_stub5(uuid, jsonb, jsonb, boolean, uuid) RETURNS void LANGUAGE plpgsql AS 'begin return; end'");
    await c.query("CREATE FUNCTION pg_temp._sonda_stub1(uuid) RETURNS void LANGUAGE plpgsql AS 'begin return; end'");
    await c.query(sondaDe(nome, semKeyShare));
  }
  type Semente = { col: string; plan: string; slot: string };
  async function semeia(): Promise<Semente> {
    const suf = Math.random().toString(36).slice(2, 8);
    const id = async (sql: string, p: unknown[]) => (await admin.query(sql, p)).rows[0].id as string;
    const col = await id(`INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${MARCA} col ${suf}`]);
    const plan = await id(`INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id`, [T, col]);
    const sub = await id(`INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan]);
    const lin = await id(`INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub]);
    const slot = await id(`INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome) VALUES ($1, $2, 0, $3) RETURNING id`, [T, lin, `${MARCA} vaga`]);
    return { col, plan, slot };
  }
  async function limpa(s: Semente | null): Promise<void> {
    const ig = (p: Promise<unknown>) => p.catch(() => {});
    if (s) await ig(admin.query(`DELETE FROM public.colecoes WHERE id = $1`, [s.col])); // cascata: plano, subcoleção, linha, vaga
    await ig(admin.query(`DELETE FROM public.modelos WHERE tenant_id = $1 AND nome LIKE $2`, [T, `${MARCA}%`]));
  }

  /** Varredura por MARCADOR (sobra de rodada interrompida OU de um teste que caiu no meio): coleções (cascata: plano, subcoleção, linha, vaga) e modelos criados pelo Criar card. Idempotente. */
  async function varre(): Promise<void> {
    const ig = (p: Promise<unknown>) => p.catch(() => {});
    await ig(admin.query(`DELETE FROM public.colecoes WHERE tenant_id = $1 AND nome LIKE $2`, [T, `${MARCA}%`]));
    await ig(admin.query(`DELETE FROM public.modelos WHERE tenant_id = $1 AND nome LIKE $2`, [T, `${MARCA}%`]));
  }
  beforeAll(async () => {
    admin = await conectar();
    await varre();
  });
  afterAll(async () => {
    if (admin) {
      await varre();
      await admin.end().catch(() => {});
    }
  });

  it("por leitura da ordem: no texto da função (migration) a trava da COLEÇÃO (`for key share`) vem antes do `for update` da vaga, que vem antes do INSERT em `modelos` (cuja FK pega `colecoes`)", () => {
    const t = textoDoCore();
    const iColecao = t.indexOf("from colecoes where id = _colecao_id for key share;");
    const iVaga = t.indexOf("from plan_tecido_slots sl where sl.id = (_slot->>'slot_id')::uuid and sl.tenant_id = _tenant for update;");
    const iInsert = t.indexOf("insert into modelos (");
    expect(iColecao).toBeGreaterThan(0);
    expect(iVaga).toBeGreaterThan(iColecao);
    expect(iInsert).toBeGreaterThan(iVaga);
    expect(t.split("for key share").length - 1).toBe(1);
    // e a checagem de loja da coleção continua a primeira coisa (a mesma recusa 42501 de antes)
    expect(t.indexOf("v_col_tenant is distinct from _tenant")).toBeGreaterThan(iColecao);
    expect(t.indexOf("v_col_tenant is distinct from _tenant")).toBeLessThan(iVaga);
  });

  /** Salvar (segura `colecoes FOR UPDATE` e depois apaga a árvore em cascata até a vaga) × Criar card (a sonda) na MESMA coleção. */
  async function corrida(semKeyShare: boolean): Promise<{ criar: { ok: boolean; code?: string }; salvar: { ok: boolean; code?: string } }> {
    let s: Semente | null = null;
    let c: Client | null = null;
    let sv: Client | null = null;
    try {
      s = await semeia(); // DENTRO do try: se o semear (ou a conexão) falhar no meio, o `finally` ainda apaga o que já entrou
      c = await conectar();
      sv = await conectar();
      await instala(c, "criar_card_sonda", semKeyShare);
      await abre(sv);
      await sv.query(`SELECT 1 FROM public.colecoes WHERE id = $1 FOR UPDATE`, [s.col]); // o Salvar do Plan. Tecido começa assim
      const pidC = await abre(c);
      const resultado = (p: Promise<unknown>) => p.then(() => ({ ok: true }), (e: { code?: string }) => ({ ok: false, code: String(e.code ?? "") }));
      const pc = resultado(c.query(`SELECT pg_temp.criar_card_sonda($1::uuid, $2::uuid, $3::jsonb)`, [T, s.col, J({ slot_id: s.slot, nome: `${MARCA} card`, materiais: [] })]));
      await esperaBloqueada(pidC); // o Criar parou numa trava do Salvar (a ordem NOVA: logo na coleção, sem segurar nada; a ANTIGA: já segurando a vaga, parado no INSERT)
      const ps = resultado(sv.query(`DELETE FROM public.plan_tecido_subcolecoes WHERE plan_id = $1`, [s.plan])); // a cascata do Salvar chega na vaga
      // quem terminar primeiro: o Salvar (ordem nova, nada o segura) OU o detector de deadlock derrubando um dos dois (ordem antiga)
      const primeiro = await Promise.race([pc.then((r) => ({ de: "criar" as const, r })), ps.then((r) => ({ de: "salvar" as const, r })), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("nenhum dos dois terminou em 15 s")), 15_000))]);
      // solta as travas da sessão que terminou (vítima ou não) para a outra seguir
      await (primeiro.de === "salvar" ? sv : c).query("ROLLBACK").catch(() => {});
      const [criar, salvar] = await Promise.all([pc, ps]);
      return { criar, salvar };
    } finally {
      for (const x of [c, sv]) {
        if (!x) continue;
        await x.query("ROLLBACK").catch(() => {});
        await x.end().catch(() => {});
      }
      await limpa(s);
    }
  }

  it("ordem NOVA (a da migration): o Criar espera o Salvar da mesma coleção SEM segurar nada — nenhum 40P01, os dois terminam", async () => {
    const r = await corrida(false);
    expect(r).toEqual({ criar: { ok: true }, salvar: { ok: true } });
  }, 60_000);

  it("ordem ANTIGA (a mesma função sem o `for key share`): vaga → coleção contra coleção → vaga = deadlock 40P01 (um dos dois é derrubado) — o alarme morde", async () => {
    const r = await corrida(true);
    const codigos = [r.criar.code, r.salvar.code].filter(Boolean);
    expect(codigos, JSON.stringify(r)).toEqual(["40P01"]);
  }, 60_000);
});
