// Frente LOSS GERAL — Task 11: `describe("440000 estoque de aviamento")` — a baixa de aviamento passa a ser SÓ o número informado ("a separar": 0 baixa 0, vazio baixa 0,
// nunca cai na planejada) e a reserva do card passa a contar o % Loss (D2). As 3 funções mudam JUNTAS: `_estoque_aviamento_core`, `_estoque_extrato_aviamento_core`, `fn_estoque_mov_log`.
// supabase/migrations/20261231440000_loss_estoque_aviamento.sql (+ `_down` em supabase/rollback/; sem `_down_drop`: a migration não cria nada). Gerador: .superpowers/sdd/2026-12-18-loss-geral/mig/gen_440000.py.
// Arquivo PRÓPRIO (não depende da 430000 existir ou não). Rodar UM arquivo por vez, SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx). A ida/volta entram pelo `aplicarArquivo`
// (mig-txn: sem BEGIN/COMMIT, NUNCA \i). Conceito do dono: NULL = ninguém conferiu; 0 = conferi e não vai; o estoque baixa só o número informado.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { LOSSG_ARQUIVOS, LOSSG_REG, blocoViva } from "./lossg-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const A = LOSSG_ARQUIVOS["440000"];
const REG = LOSSG_REG["440000"]!;
const SIG_CORE = "public._estoque_aviamento_core(uuid)";
const SIG_EXT = "public._estoque_extrato_aviamento_core(uuid,uuid)";
const SIG_LOG = "public.fn_estoque_mov_log()";
const SIGS = [SIG_CORE, SIG_EXT, SIG_LOG];
const ANTES = (s: string) => REG.MD5[s].antes!;
const DEPOIS = (s: string) => REG.MD5[s].depois;
const GUC_VOLTA = "app.confirmo_baixa_voltar_440000";
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";
const lerArq = (rel: string) => readFileSync(ROOT + rel, "utf8");

let seq = 0;
const suf = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

const md5Fn = async (c: Client, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const md5s = async (c: Client) => Promise.all(SIGS.map((s) => md5Fn(c, s)));
/** ACL + atributos (o mesmo retrato que a guarda/pós da migration compara). */
const atributos = async (c: Client, sig: string): Promise<string> =>
  (
    await um<{ a: string }>(
      c,
      `SELECT coalesce(p.proacl::text,'') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text,'') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) AS a
         FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
      [sig],
    )
  ).a;
/** `SET LOCAL` das migrations vale para a txn INTEIRA do teste: devolve ao normal da suíte (como o `zeraTravas` do lossg-helpers). */
async function zera(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}
/** Aplica o arquivo NESTA txn; devolve o erro (a txn do teste segue usável) ou null. */
async function aplicaOuErro(c: Client, rel: string): Promise<{ code?: string; message: string } | null> {
  try {
    await aplicarArquivo(c, rel);
    return null;
  } catch (e: any) {
    return { code: e.code, message: String(e.message) };
  } finally {
    await zera(c);
  }
}
/** Estado "DEPOIS": a 440000 viva (no-op se o gancho LOSSG_TXN=1 ou a cópia já a trouxe). */
async function estadoDepois(c: Client): Promise<void> {
  if (!(await blocoViva(c, REG))) {
    const e = await aplicaOuErro(c, A.mig);
    if (e) throw new Error(`a ida da 440000 recusou: ${e.message}`);
  }
  for (const s of SIGS) expect(await md5Fn(c, s), `${s} devia estar no DEPOIS`).toBe(DEPOIS(s));
}
/** Estado "ANTES": a 440000 desfeita (a confirmação da volta é do teste — a cópia não tem linha que mude a baixa). */
async function estadoAntes(c: Client): Promise<void> {
  const algumaDepois = async () => {
    for (const s of SIGS) if ((await md5Fn(c, s)) === DEPOIS(s)) return true;
    return false;
  };
  if (await algumaDepois()) {
    await c.query("SELECT set_config($1, 'sim', true)", [GUC_VOLTA]);
    const e = await aplicaOuErro(c, A.down);
    await c.query("SELECT set_config($1, '', true)", [GUC_VOLTA]);
    if (e) throw new Error(`o _down da 440000 recusou: ${e.message}`);
  }
  for (const s of SIGS) expect(await md5Fn(c, s), `${s} devia estar no ANTES`).toBe(ANTES(s));
}

// ----- fixtures -----
async function mkAvi(c: Client): Promise<{ av: string; va: string }> {
  const s = suf();
  const av = (await um<{ id: string }>(c, `INSERT INTO public.aviamentos (tenant_id, codigo_nome) VALUES ($1, $2) RETURNING id`, [T, `L440 AV ${s}`])).id;
  const va = (await um<{ id: string }>(c, `INSERT INTO public.variantes_aviamento (tenant_id, aviamento_id, nome_variante) VALUES ($1, $2, $3) RETURNING id`, [T, av, `L440 VAR ${s}`])).id;
  return { av, va };
}
async function mkCard(c: Client): Promise<string> {
  return (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, 'interno') RETURNING id`, [T, `L440 card ${suf()}`])).id;
}
async function mkCad(c: Client, enviado: boolean): Promise<{ m: string; cad: string }> {
  const m = await mkCard(c);
  await c.query(`UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1`, [m]);
  const cad = (await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id, enviado_corte) VALUES ($1, $2, $3) RETURNING id`, [T, m, enviado])).id;
  return { m, cad };
}
async function linha(c: Client, cad: string, av: string, va: string | null, numero: number, separar: number | null, enviar: number | null): Promise<string> {
  return (
    await um<{ id: string }>(
      c,
      `INSERT INTO public.cad_aviamentos (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar, variante_aviamento_id)
       VALUES ($1, $2, $3, 1, $4, $5, $6) RETURNING id`,
      [cad, av, numero, enviar, separar, va],
    )
  ).id;
}
/** Card com 1 linha de aviamento (consumo/loss) e a grade total do Tecido; opcionalmente reprovado ou já cortado (CAD enviado ao PCP). */
async function mkReserva(c: Client, o: { consumo: number; loss: number | null; grade: number; reprovado?: boolean; cortado?: boolean }): Promise<{ av: string; va: string }> {
  const { av, va } = await mkAvi(c);
  const m = await mkCard(c);
  await c.query(`INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, variante_aviamento_id, numero, consumo, loss_percent) VALUES ($1, $2, $3, 1, $4, $5)`, [m, av, va, o.consumo, o.loss]);
  await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, $2::jsonb, $3)`, [m, JSON.stringify({ M: o.grade }), o.grade]);
  if (o.reprovado) await c.query(`UPDATE public.modelos SET status_desenvolvimento = 'reprovado' WHERE id = $1`, [m]);
  if (o.cortado) await c.query(`INSERT INTO public.cad (tenant_id, modelo_id, enviado_corte) VALUES ($1, $2, true)`, [T, m]);
  return { av, va };
}
const lerAvi = async (c: Client, av: string, va: string) =>
  um<{ recebido: string; baixa: string; prev_receb: string; reservado: string; fisico: string; previsto: string }>(
    c,
    `SELECT recebido::text, baixa::text, prev_receb::text, reservado::text, fisico::text, previsto::text
       FROM public._estoque_aviamento_core($1) WHERE id = $2 AND variante_id IS NOT DISTINCT FROM $3`,
    [T, av, va],
  );
const baixaDe = async (c: Client, av: string, va: string) => Number((await lerAvi(c, av, va)).baixa);
const nMudaria = async (c: Client): Promise<number> =>
  (
    await um<{ n: number }>(
      c,
      `SELECT count(*)::int AS n FROM public.cad_aviamentos ca JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte
        WHERE COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0)`,
    )
  ).n;
const logDe = async (c: Client, cad: string) =>
  (
    await c.query(
      `SELECT familia, antes::float8 AS antes, depois::float8 AS depois FROM public.estoque_mov_log WHERE cad_id = $1 ORDER BY created_at, antes, depois`,
      [cad],
    )
  ).rows as { familia: string; antes: number; depois: number }[];

// ======================================================================================================================================
// Arquivos (sem banco)
// ======================================================================================================================================
describe("440000 estoque de aviamento — arquivos (sem banco)", () => {
  it("existem a ida e o `_down` (sem `_down_drop`: nada é criado); cada um com 1 BEGIN e 1 COMMIT em linha própria", () => {
    expect(A.drop).toBeUndefined();
    for (const rel of [A.mig, A.down]) {
      expect(existsSync(ROOT + rel), rel).toBe(true);
      const txt = lerArq(rel);
      expect((txt.match(/^BEGIN;$/gm) ?? []).length, `${rel} BEGIN`).toBe(1);
      expect((txt.match(/^COMMIT;$/gm) ?? []).length, `${rel} COMMIT`).toBe(1);
    }
  });

  it("registro: o cabeçalho ACCEPTED-MD5 da ida diz o MESMO ANTES/DEPOIS de LOSSG_REG para as 3 funções; o `_down` fixa os ANTES (e aceita os DEPOIS)", () => {
    const txt = lerArq(A.mig);
    const bloco = txt.slice(txt.indexOf("ACCEPTED-MD5"));
    for (const sig of SIGS) {
      const re = new RegExp(`${sig.replace(/[().]/g, "\\$&")}\\n--\\s+ANTES\\s+([0-9a-f]{32})\\n--\\s+DEPOIS\\s+([0-9a-f]{32})`);
      const m = bloco.match(re);
      expect(m, sig).not.toBeNull();
      expect(m![1], `${sig} ANTES`).toBe(ANTES(sig));
      expect(m![2], `${sig} DEPOIS`).toBe(DEPOIS(sig));
      expect(txt.split(DEPOIS(sig)).length - 1, `${sig}: DEPOIS aparece no cabeçalho + guarda + pós`).toBeGreaterThanOrEqual(3);
    }
    const down = lerArq(A.down);
    for (const sig of SIGS) {
      expect(down, `${sig} ANTES no _down`).toContain(ANTES(sig));
      expect(down, `${sig} DEPOIS no _down`).toContain(DEPOIS(sig));
    }
    expect(Object.keys(REG.MD5).sort()).toEqual([...SIGS].sort());
  });

  it("repino do extrato: as 3 linhas `(espelhado; exigido)` — tecido e etiqueta = os da 20261224200000 (não mudam), aviamento = o DEPOIS desta migration", () => {
    const pin = (rel: string) =>
      Object.fromEntries([...lerArq(rel).matchAll(/^--   (public\._estoque_\w+_core\(uuid\))  \(espelhado; exigido\) ([0-9a-f]{32})$/gm)].map((x) => [x[1], x[2]]));
    const eu = pin(A.mig);
    const cq = pin("supabase/migrations/20261224200000_cq_tecido_estoque_buckets.sql");
    expect(Object.keys(eu).sort()).toEqual(["public._estoque_aviamento_core(uuid)", "public._estoque_etiqueta_core(uuid)", "public._estoque_tecido_core(uuid)"]);
    expect(eu["public._estoque_tecido_core(uuid)"]).toBe(cq["public._estoque_tecido_core(uuid)"]);
    expect(eu["public._estoque_etiqueta_core(uuid)"]).toBe(cq["public._estoque_etiqueta_core(uuid)"]);
    expect(eu[SIG_CORE]).toBe(DEPOIS(SIG_CORE));
  });

  it("mensagens de erro das guardas são ASCII (`lossg440_*`, `lossg_baixa_mudaria`); nenhum `NULLIF(…quantidade_separar` sobrou nos 3 textos novos", () => {
    for (const rel of [A.mig, A.down]) {
      const txt = lerArq(rel);
      const msgs = [...txt.matchAll(/RAISE EXCEPTION '((?:[^']|'')*)'/g)].map((m) => m[1]);
      expect(msgs.length, rel).toBeGreaterThan(0);
      for (const m of msgs) expect(m, `${rel}: ${m}`).toMatch(/^[\x20-\x7e]*$/);
    }
    // o texto NOVO das funções (da ida) não tem a conta antiga; só a guarda de dados (antes do 1º CREATE) cita a expressão de antes
    const ida = lerArq(A.mig);
    const i0 = ida.search(/^CREATE OR REPLACE FUNCTION/m);
    const iPos = ida.indexOf("DO $pos$");
    expect(i0).toBeGreaterThan(0);
    expect(iPos).toBeGreaterThan(i0);
    expect(ida.slice(i0, iPos)).not.toMatch(/NULLIF\(\s*\w+\.quantidade_separar/);
    expect(ida.slice(0, i0).match(/NULLIF\(\s*\w+\.quantidade_separar/g)?.length ?? 0).toBeGreaterThan(0); // a guarda de dados
  });
});

// ======================================================================================================================================
// Banco (cópia local, txn revertida)
// ======================================================================================================================================
describe.skipIf(!RODA)("440000 estoque de aviamento — baixa só do informado, reserva com perda, extrato e log (cópia local, txn revertida)", () => {
  it("baixa só do informado: separar 12 → 12; separar 0 com planejada 20 → 0 (ANTES 20); NULL com planejada 20 → 0 (ANTES 20). A guarda de dados recusa a ida enquanto houver linha que mudaria", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const base = await nMudaria(c);
      const { cad } = await mkCad(c, true);
      const a1 = await mkAvi(c);
      const a2 = await mkAvi(c);
      const a3 = await mkAvi(c);
      await linha(c, cad, a1.av, a1.va, 1, 12, 20);
      const l2 = await linha(c, cad, a2.av, a2.va, 2, 0, 20);
      const l3 = await linha(c, cad, a3.av, a3.va, 3, null, 20);
      // ANTES: 0 e vazio caem na planejada (20) — é isto que o dono não quer mais
      expect([await baixaDe(c, a1.av, a1.va), await baixaDe(c, a2.av, a2.va), await baixaDe(c, a3.av, a3.va)]).toEqual([12, 20, 20]);
      // a guarda recusa a ida: a baixa real MUDARIA em 2 linhas (somadas às que a cópia já tivesse); nada muda
      expect(await nMudaria(c)).toBe(base + 2);
      const e = await aplicaOuErro(c, A.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toBe(`lossg_baixa_mudaria: ${base + 2} linhas`);
      expect(await md5s(c)).toEqual(SIGS.map(ANTES));
      // quem digitou 0/vazio é corrigido ANTES (aqui: tira as 2 linhas); a ida passa
      await c.query(`DELETE FROM public.cad_aviamentos WHERE id = ANY($1::uuid[])`, [[l2, l3]]);
      await estadoDepois(c);
      // DEPOIS: a baixa é só o número informado
      await linha(c, cad, a2.av, a2.va, 2, 0, 20);
      await linha(c, cad, a3.av, a3.va, 3, null, 20);
      expect([await baixaDe(c, a1.av, a1.va), await baixaDe(c, a2.av, a2.va), await baixaDe(c, a3.av, a3.va)]).toEqual([12, 0, 0]);
    });
  });

  it("CAD que NÃO foi ao corte não baixa nada (com ou sem número); só o enviado ao PCP baixa", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const { cad } = await mkCad(c, false);
      const a = await mkAvi(c);
      await linha(c, cad, a.av, a.va, 1, 9, 9);
      expect(await baixaDe(c, a.av, a.va)).toBe(0);
      await c.query(`UPDATE public.cad SET enviado_corte = true WHERE id = $1`, [cad]);
      expect(await baixaDe(c, a.av, a.va)).toBe(9);
    });
  });

  it("nada muda nos dados reais: recebido, baixa, fisico e prev_receb IGUAIS linha a linha (todas as lojas); Σ da baixa dos CADs cortados = 28.663,92; só a RESERVA sobe (D2) e o previsto cai o mesmo tanto", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '300s'");
      const FOTO = `SELECT t.id AS tenant, x.id, x.variante_id, x.recebido::text AS recebido, x.baixa::text AS baixa, x.fisico::text AS fisico, x.prev_receb::text AS prev_receb,
                           x.reservado::text AS reservado, x.previsto::text AS previsto
                      FROM public.tenants t CROSS JOIN LATERAL public._estoque_aviamento_core(t.id) x`;
      const chave = (r: any) => `${r.tenant}|${r.id}|${r.variante_id ?? ""}`;
      await estadoAntes(c);
      const antes = (await c.query(FOTO)).rows;
      const somaAntes = Number((await um<{ s: string }>(c,
        `SELECT coalesce(sum(COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0)), 0)::text AS s FROM public.cad_aviamentos ca JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte`)).s);
      await estadoDepois(c);
      const depois = (await c.query(FOTO)).rows;
      const somaDepois = Number((await um<{ s: string }>(c,
        `SELECT coalesce(sum(COALESCE(ca.quantidade_separar, 0)), 0)::text AS s FROM public.cad_aviamentos ca JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte`)).s);
      expect(somaDepois).toBe(somaAntes); // a conta nova dá o MESMO total que a antiga em todos os CADs cortados
      expect(somaDepois, "Σ baixa dos CADs cortados (cópia, 18/dez)").toBeCloseTo(28663.92, 2);
      expect(depois.length).toBe(antes.length);
      const mapaDepois = new Map(depois.map((r) => [chave(r), r]));
      let sobem = 0;
      for (const a of antes) {
        const d = mapaDepois.get(chave(a));
        expect(d, chave(a)).toBeDefined();
        expect([d.recebido, d.baixa, d.fisico, d.prev_receb], chave(a)).toEqual([a.recebido, a.baixa, a.fisico, a.prev_receb]);
        const dRes = Number(d.reservado) - Number(a.reservado);
        expect(dRes, `${chave(a)}: a reserva só sobe (perda ≥ 0)`).toBeGreaterThanOrEqual(-1e-9);
        expect(Number(d.previsto) - Number(a.previsto), `${chave(a)}: previsto cai o mesmo tanto`).toBeCloseTo(-dRes, 6);
        if (dRes > 1e-9) sobem++;
      }
      const res = (rs: any[]) => rs.filter((r) => r.tenant === AVE_RARA).reduce((s, r) => s + Number(r.reservado), 0);
      expect(res(antes), "Ave Rara Σ reservado HOJE").toBeCloseTo(338801.03, 1);
      expect(res(depois), "Ave Rara Σ reservado COM a perda (D2)").toBeCloseTo(355061.75, 1);
      expect(sobem).toBeGreaterThan(0);
    });
  }, 600_000);

  it("[D2] reserva com a perda: consumo 2 × grade 10 com loss 5% → 21 (era 20); loss vazio → 20; card reprovado e card já cortado não reservam", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const com = await mkReserva(c, { consumo: 2, loss: 5, grade: 10 });
      const sem = await mkReserva(c, { consumo: 2, loss: null, grade: 10 });
      const zero = await mkReserva(c, { consumo: 2, loss: 0, grade: 10 });
      const rep = await mkReserva(c, { consumo: 2, loss: 5, grade: 10, reprovado: true });
      const cor = await mkReserva(c, { consumo: 2, loss: 5, grade: 10, cortado: true });
      const res = async (x: { av: string; va: string }) => Number((await lerAvi(c, x.av, x.va)).reservado);
      expect([await res(com), await res(sem), await res(zero), await res(rep), await res(cor)]).toEqual([20, 20, 20, 0, 0]);
      await estadoDepois(c);
      expect([await res(com), await res(sem), await res(zero), await res(rep), await res(cor)]).toEqual([21, 20, 20, 0, 0]);
      const r = await lerAvi(c, com.av, com.va);
      expect(Number(r.previsto)).toBe(-21); // sem recebido nem OC: previsto = −reservado
    });
  });

  it("extrato: a saída do CAD cortado mostra só o informado (12); linha com 0 ou vazio não aparece; ajuste depois do envio entra pelo histórico; o saldo final do extrato = recebido − baixa do core", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const { cad } = await mkCad(c, true);
      // o envio ao corte foi há 2 h (audit); as linhas semeadas "existiam antes do log" (o log começa vazio): tira o que o gatilho registrou
      await c.query(
        `INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, created_at)
         VALUES ($1, $2, 'Quem enviou', 'editar', 'CAD', 'cad', $3, 'L440 envio', '{"enviado_corte": {"de": false, "para": true}}'::jsonb, now() - interval '2 hours')`,
        [T, USER_TESTE, cad],
      );
      const a1 = await mkAvi(c);
      const a2 = await mkAvi(c);
      const a3 = await mkAvi(c);
      const l1 = await linha(c, cad, a1.av, a1.va, 1, 12, 20);
      await linha(c, cad, a2.av, a2.va, 2, 0, 20);
      await linha(c, cad, a3.av, a3.va, 3, null, 20);
      await c.query(`DELETE FROM public.estoque_mov_log WHERE cad_id = $1`, [cad]);
      const ext = async (x: { av: string; va: string }) =>
        (
          await c.query(
            `SELECT origem, tipo, quantidade::float8 AS q, core_baixa::float8 AS cb, core_fisico::float8 AS cf, ref_id
               FROM public._estoque_extrato_aviamento_core($1, $2) WHERE bucket_variante_id = $3 ORDER BY quando NULLS FIRST, quantidade`,
            [T, x.av, x.va],
          )
        ).rows;
      const e1 = await ext(a1);
      expect(e1.map((r) => [r.origem, r.tipo, r.q])).toEqual([["explosao", "saida", -12]]);
      expect(e1[0].ref_id).toBe(cad);
      expect(e1[0].cb).toBe(12);
      expect(await ext(a2)).toEqual([]); // 0 = conferi e não vai: nada sai do estoque
      expect(await ext(a3)).toEqual([]); // vazio = ninguém conferiu: nada sai do estoque
      const core = await lerAvi(c, a1.av, a1.va);
      expect(e1.reduce((s, r) => s + r.q, 0)).toBe(Number(core.recebido) - Number(core.baixa));
      // DEPOIS do envio a pessoa muda 12 → 15: o histórico (log) explica o ajuste e o extrato continua fechando com o core
      await c.query(`UPDATE public.cad_aviamentos SET quantidade_separar = 15 WHERE id = $1`, [l1]);
      const e2 = await ext(a1);
      expect(e2.map((r) => [r.origem, r.q]).sort()).toEqual([["explosao", -12], ["explosao_ajuste", -3]]);
      const core2 = await lerAvi(c, a1.av, a1.va);
      expect(Number(core2.baixa)).toBe(15);
      expect(e2.reduce((s, r) => s + r.q, 0)).toBe(Number(core2.recebido) - Number(core2.baixa));
    });
  });

  it("varredura de reconciliação do extrato (urg_r3_extrato_varredura.sql) com a 440000 viva: os 6 contadores = 0 (tecido, aviamento, insumo)", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '500s'");
      await estadoDepois(c);
      const r = (await c.query(lerArq("supabase/consultas/urg_r3_extrato_varredura.sql"))).rows[0];
      for (const k of ["tecido_diverge", "tecido_fora", "aviamento_diverge", "aviamento_fora", "insumo_diverge", "insumo_fora"]) expect(r[k], k).toBe(0);
    });
  }, 600_000);

  it("histórico (`estoque_mov_log`) de CAD cortado: NULL→7 grava 1 linha (0→7); 7→0 grava (7→0); 0→NULL não grava; linha nova só com vazio/0 não grava", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const { cad } = await mkCad(c, true);
      const a = await mkAvi(c);
      const id = await linha(c, cad, a.av, a.va, 1, null, 20); // vazio: ninguém conferiu — não baixa, não loga
      expect(await logDe(c, cad)).toEqual([]);
      await c.query(`UPDATE public.cad_aviamentos SET quantidade_separar = 7 WHERE id = $1`, [id]);
      expect(await logDe(c, cad)).toEqual([{ familia: "aviamento", antes: 0, depois: 7 }]);
      await c.query(`DELETE FROM public.estoque_mov_log WHERE cad_id = $1`, [cad]);
      await c.query(`UPDATE public.cad_aviamentos SET quantidade_separar = 0 WHERE id = $1`, [id]);
      expect(await logDe(c, cad)).toEqual([{ familia: "aviamento", antes: 7, depois: 0 }]);
      await c.query(`DELETE FROM public.estoque_mov_log WHERE cad_id = $1`, [cad]);
      await c.query(`UPDATE public.cad_aviamentos SET quantidade_separar = NULL WHERE id = $1`, [id]); // 0 → vazio: a baixa continua 0
      expect(await logDe(c, cad)).toEqual([]);
      await linha(c, cad, a.av, a.va, 2, 0, 5);
      await linha(c, cad, a.av, a.va, 3, null, 5);
      expect(await logDe(c, cad)).toEqual([]);
    });
  });

  it("os 3 textos mudam JUNTOS: nenhum `NULLIF(…quantidade_separar` sobrou; a expressão `COALESCE(x.quantidade_separar, 0)` é a MESMA no core (1×), no extrato (1×) e no log (6×)", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const corpo = async (sig: string) => (await um<{ d: string }>(c, `SELECT prosrc AS d FROM pg_proc WHERE oid = to_regprocedure($1)`, [sig])).d;
      const RE = /COALESCE\((\w+)\.quantidade_separar, 0\)/g;
      const norm = (txt: string) => [...txt.matchAll(RE)].map((m) => m[0].split(`${m[1]}.`).join("X."));
      const [core, ext, log] = [await corpo(SIG_CORE), await corpo(SIG_EXT), await corpo(SIG_LOG)];
      for (const [n, t] of [["core", core], ["extrato", ext], ["log", log]] as const) expect(t, n).not.toMatch(/NULLIF\(\s*\w+\.quantidade_separar/);
      expect(norm(core)).toEqual(["COALESCE(X.quantidade_separar, 0)"]);
      expect(norm(ext)).toEqual(["COALESCE(X.quantidade_separar, 0)"]);
      expect(norm(log)).toEqual(Array(6).fill("COALESCE(X.quantidade_separar, 0)"));
      // a reserva usa o helper do tecido (mesma conta: consumo × (1 + loss/100) × grade)
      expect(core).toContain("public._plan_tecido_metros_variante(ma.consumo, ma.loss_percent, mg.gt, 1)");
      expect(core).not.toContain("COALESCE(ma.consumo,0)*COALESCE(mg.gt,0)");
    });
  });

  it("ida 2× é idempotente (mesmos md5, mesma ACL/atributos); um 0 digitado DEPOIS da ida num CAD cortado não trava a reaplicação; as 3 funções seguem sem EXECUTE para anon/authenticated/PUBLIC", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const attrAntes = await Promise.all(SIGS.map((s) => atributos(c, s)));
      await estadoDepois(c);
      const m1 = await md5s(c);
      const attrDepois = await Promise.all(SIGS.map((s) => atributos(c, s)));
      expect(attrDepois).toEqual(attrAntes); // ACL/DEFINER/STABLE/search_path/dono preservados
      for (const a of attrDepois) expect(a).toContain("{postgres=X/postgres,service_role=X/postgres}");
      for (const s of SIGS) {
        for (const papel of ["anon", "authenticated"]) {
          expect((await um<{ ok: boolean }>(c, `SELECT has_function_privilege($1, to_regprocedure($2), 'EXECUTE') AS ok`, [papel, s])).ok, `${papel} ${s}`).toBe(false);
        }
        expect((await um<{ ok: boolean }>(c, `SELECT has_function_privilege('service_role', to_regprocedure($1), 'EXECUTE') AS ok`, [s])).ok, `service_role ${s}`).toBe(true);
        expect((await um<{ ok: boolean }>(c, `SELECT bool_or(a.grantee = 0) AS ok FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure($1)`, [s])).ok, `PUBLIC ${s}`).toBeFalsy();
      }
      expect(await aplicaOuErro(c, A.mig)).toBeNull();
      expect(await md5s(c)).toEqual(m1);
      // a pessoa digita 0 num CAD cortado (planejada 5): com a regra nova isso é legítimo — a ida de novo NÃO pode recusar
      const { cad } = await mkCad(c, true);
      const a = await mkAvi(c);
      await linha(c, cad, a.av, a.va, 1, 0, 5);
      expect(await nMudaria(c)).toBeGreaterThan(0);
      expect(await aplicaOuErro(c, A.mig)).toBeNull();
      expect(await md5s(c)).toEqual(m1);
      expect(await baixaDe(c, a.av, a.va)).toBe(0);
    });
  });

  it("a guarda `lossg440_fn` recusa função com texto inesperado (outra frente mexeu) e sobrecarga a mais; nada muda", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      // texto estranho: um SET a mais muda o `pg_get_functiondef` (e o md5)
      await c.query(`ALTER FUNCTION public.fn_estoque_mov_log() SET work_mem = '2MB'`);
      const estranho = await md5Fn(c, SIG_LOG);
      expect(estranho).not.toBe(DEPOIS(SIG_LOG));
      const e = await aplicaOuErro(c, A.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toMatch(/^lossg440_fn: public\.fn_estoque_mov_log\(\) com texto inesperado/);
      expect(await md5Fn(c, SIG_LOG)).toBe(estranho);
      expect(await md5Fn(c, SIG_CORE)).toBe(DEPOIS(SIG_CORE));
      await c.query(`ALTER FUNCTION public.fn_estoque_mov_log() RESET work_mem`);
      expect(await md5Fn(c, SIG_LOG)).toBe(DEPOIS(SIG_LOG));
      // sobrecarga a mais de uma das 3
      await c.query(`CREATE FUNCTION public.fn_estoque_mov_log(_x int) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$`);
      const e2 = await aplicaOuErro(c, A.mig);
      expect(e2?.code).toBe("P0001");
      expect(e2?.message).toMatch(/^lossg440_fn: sobrecarga inesperada/);
    });
  });

  it("`_down` devolve os 3 md5 ANTES (ACL/atributos iguais), é idempotente 2×, e a ida volta a aplicar por cima", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const attrAntes = await Promise.all(SIGS.map((s) => atributos(c, s)));
      await estadoDepois(c);
      expect(await aplicaOuErro(c, A.down)).toBeNull();
      expect(await md5s(c)).toEqual(SIGS.map(ANTES));
      expect(await Promise.all(SIGS.map((s) => atributos(c, s)))).toEqual(attrAntes);
      expect(await aplicaOuErro(c, A.down)).toBeNull(); // 2×
      expect(await md5s(c)).toEqual(SIGS.map(ANTES));
      expect(await aplicaOuErro(c, A.mig)).toBeNull();
      expect(await md5s(c)).toEqual(SIGS.map(DEPOIS));
    });
  });

  it("`_down` RECUSA: (a) com a chave `_explosao_semente_vazia()` LIGADA; (b) com outra frente por cima (texto estranho); (c) quando a volta MUDARIA a baixa de um CAD cortado — passa com a confirmação", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      // (c) 0 digitado depois da ida, planejada 5: voltar mudaria a baixa de 0 para 5
      const { cad } = await mkCad(c, true);
      const a = await mkAvi(c);
      await linha(c, cad, a.av, a.va, 1, 0, 5);
      const base = (await nMudaria(c));
      const e = await aplicaOuErro(c, A.down);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toBe(`lossg440_down: ${base} linhas de CAD cortado mudariam a baixa de aviamento ao voltar - confirme com SET LOCAL ${GUC_VOLTA}='sim' ou corrija os dados; nada mudou`);
      expect(await md5s(c)).toEqual(SIGS.map(DEPOIS));
      // (a) a chave ligada (450000 por cima): a função só existe com a 420000 — aqui simulada; SEM a confirmação da baixa (a recusa da chave vem antes)
      await c.query(`CREATE OR REPLACE FUNCTION public._explosao_semente_vazia() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$`);
      await c.query("SELECT set_config($1, 'sim', true)", [GUC_VOLTA]);
      const e2 = await aplicaOuErro(c, A.down);
      expect(e2?.code).toBe("P0001");
      expect(e2?.message).toMatch(/^lossg440_down: a chave _explosao_semente_vazia\(\) esta LIGADA/);
      expect(await md5s(c)).toEqual(SIGS.map(DEPOIS));
      await c.query(`CREATE OR REPLACE FUNCTION public._explosao_semente_vazia() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$`);
      // (b) outra frente mexeu por cima
      await c.query(`ALTER FUNCTION public._estoque_aviamento_core(uuid) SET work_mem = '2MB'`);
      const e3 = await aplicaOuErro(c, A.down);
      expect(e3?.code).toBe("P0001");
      expect(e3?.message).toMatch(/^lossg440_down: public\._estoque_aviamento_core\(uuid\) com texto inesperado/);
      await c.query(`ALTER FUNCTION public._estoque_aviamento_core(uuid) RESET work_mem`);
      // com a confirmação e a chave desligada, volta
      expect(await aplicaOuErro(c, A.down)).toBeNull();
      expect(await md5s(c)).toEqual(SIGS.map(ANTES));
      expect(await baixaDe(c, a.av, a.va)).toBe(5); // o preço de voltar: 0 digitado cai de novo na planejada
    });
  });

  it("Passo 0 (`supabase/consultas/lossg_passo0.sql`, só leitura): na cópia nulos 0/0, baixa_mudaria 0, baixa antiga = nova; conta o que a regra nova muda (linha com 0/vazio num CAD cortado, 0 com planejada em CAD que ainda não foi ao corte)", async () => {
    await withTx(async (c) => {
      const passo0 = async () => (await c.query(lerArq("supabase/consultas/lossg_passo0.sql"))).rows[0] as Record<string, any>;
      expect(lerArq("supabase/consultas/lossg_passo0.sql")).not.toMatch(/;\s*$/); // um único SELECT, sem ponto e vírgula (embutível pelo psql)
      await estadoDepois(c);
      const b = await passo0();
      expect([b.nulos_aviamento, b.nulos_insumo, b.nulos_em_cad_cortado, b.baixa_mudaria]).toEqual([0, 0, 0, 0]);
      expect(Number(b.baixa_nova)).toBe(Number(b.baixa_antiga));
      expect(Number(b.baixa_nova)).toBeCloseTo(28663.92, 2);
      expect(Object.keys(b)).toEqual(["nulos_aviamento", "nulos_insumo", "nulos_em_cad_cortado", "baixa_mudaria", "baixa_antiga", "baixa_nova", "zero_com_planejada_nao_cortado", "lojas_com_requisito_separar_enviar"]);
      const cortado = await mkCad(c, true);
      const solto = await mkCad(c, false);
      const a = await mkAvi(c);
      await linha(c, cortado.cad, a.av, a.va, 1, 0, 5); //   0 com planejada, CAD cortado: a baixa de hoje (5) <> a nova (0)
      await linha(c, cortado.cad, a.av, a.va, 2, null, 7); // vazio com planejada, CAD cortado: idem (7 → 0) e conta como vazio em CAD cortado
      await linha(c, solto.cad, a.av, a.va, 1, 0, 3); //     0 com planejada, CAD que ainda não foi ao corte
      const d = await passo0();
      expect(d.baixa_mudaria - b.baixa_mudaria).toBe(2);
      expect(d.nulos_aviamento - b.nulos_aviamento).toBe(1);
      expect(d.nulos_em_cad_cortado - b.nulos_em_cad_cortado).toBe(1);
      expect(d.zero_com_planejada_nao_cortado - b.zero_com_planejada_nao_cortado).toBe(1);
      expect(Number(d.baixa_antiga) - Number(b.baixa_antiga)).toBe(12); // 5 + 7: o que a conta antiga baixaria
      expect(Number(d.baixa_nova) - Number(b.baixa_nova)).toBe(0); //     a nova baixa só o informado
    });
  });

  it("LIFO: com a 440000 viva, quem fixa o md5 do core RECUSA — o inverso `20261103199200_down` (urg_r11c_down) e a ida `20261103199300` (urg_r11d: dependência); o `199300_down` não confere o core — desfaça esta antes", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const e1 = await aplicaOuErro(c, "supabase/rollback/20261103199200_urg_r11_estoque_fonte_unica_down.sql");
      expect(e1?.code).toBe("P0001");
      expect(e1?.message).toMatch(/^urg_r11c_down: public\._estoque_aviamento_core\(uuid\) com texto inesperado \(md5 aaa258d9ef7969bbdf9dba9e7ca293ba\)/);
      const e2 = await aplicaOuErro(c, "supabase/migrations/20261103199300_urg_r11_regras_mini.sql");
      expect(e2?.code).toBe("P0001");
      expect(e2?.message).toMatch(/^urg_r11d: dependencia public\._estoque_aviamento_core\(uuid\) com texto inesperado \(md5 aaa258d9ef7969bbdf9dba9e7ca293ba\)/);
      expect(await md5s(c)).toEqual(SIGS.map(DEPOIS));
    });
  });
});
