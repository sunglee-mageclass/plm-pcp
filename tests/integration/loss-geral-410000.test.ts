// Frente LOSS GERAL — Task 10: `describe("410000 insumos")` — os insumos criados PELO SISTEMA (lista "Insumos padrão" da loja, `_insumos_padrao_aplicar`; linhas do "Criar card"/"+ Novo",
// `salvar_insumos_iniciais`) nascem com o % Loss padrão da loja (`tenant_config.loss_padrao`, da 400000) em vez de 0. Só 2 funções mudam (CREATE OR REPLACE; nenhum dado é mexido).
// supabase/migrations/20261231410000_loss_padrao_insumos.sql (+ `_down` em supabase/rollback/; sem `_down_drop`: a migration não cria nada).
// Gerador: .superpowers/sdd/2026-12-18-loss-geral/mig/gen_410000.py. Arquivo PRÓPRIO (não depende de a 420000/430000/440000 existirem ou não). Rodar UM arquivo por vez, SÓ na cópia local
// (ehBancoLocal), cada caso em txn revertida (withTx). A ida/volta entram pelo `aplicarArquivo` (mig-txn: sem BEGIN/COMMIT, NUNCA \i).
// Conceito do dono: o padrão vale SÓ para item NOVO; item que já existe não muda quando a loja troca o %; vazio na loja = 0 (como hoje).
// DOIS ANTES (revisão do Opus, 19/dez; molde do commit 520da435): a CÓPIA local (texto sem as linhas `--` da coluna 0 do corpo, md5 21ef2312…/c174ac10…) e o texto OFICIAL de PRODUÇÃO (o da 20261103175000, com
// os comentários, md5 8e51a47d…/44da0427…). A ida aceita os dois e grava UM DEPOIS; o `_down` aceita oficial, cópia ou DEPOIS e devolve o OFICIAL (o `20261103175000_down` pina esse md5). Com o gancho
// LOSSG_TXN=1 o "antes" do teste é o OFICIAL (o `_down` o devolve); sem o gancho é o da cópia: `estadoAntes` aceita os dois.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { LOSSG_ARQUIVOS, LOSSG_REG, LOSSG_SUCESSORAS, aplicaLossg, blocoViva, voltaSucessorasSePreciso } from "./lossg-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const A = LOSSG_ARQUIVOS["410000"];
const REG = LOSSG_REG["410000"];
const SIG_APL = "public._insumos_padrao_aplicar(uuid)";
const SIG_INI = "public.salvar_insumos_iniciais(uuid,jsonb)";
const SIGS = [SIG_APL, SIG_INI];
const ANTES = (s: string) => REG!.MD5[s].antes!; // a cópia local
const OFICIAL = (s: string) => REG!.MD5[s].antesOficial!; // produção = o texto da 20261103175000
const DEPOIS = (s: string) => REG!.MD5[s].depois;
const lerArq = (rel: string) => readFileSync(ROOT + rel, "utf8");
const MIG_175000 = "supabase/migrations/20261103175000_urg_r2_insumos_iniciais.sql";
const DOWN_175000 = "supabase/rollback/20261103175000_urg_r2_insumos_iniciais_down.sql";
/** O CREATE OR REPLACE FUNCTION do texto OFICIAL, tirado da 20261103175000 (a migration que produção aplicou). */
function sqlOficial(sig: string): string {
  const nome = sig.replace(/^public\./, "").split("(")[0];
  const txt = lerArq(MIG_175000);
  const i = txt.indexOf(`CREATE OR REPLACE FUNCTION public.${nome}(`);
  expect(i, nome).toBeGreaterThan(0);
  const j = txt.indexOf("\n$function$;", txt.indexOf("AS $function$\n", i));
  return txt.slice(i, j + "\n$function$".length);
}
/** O texto da CÓPIA = o oficial sem as linhas `--` da coluna 0 (é o que o `supabase db dump` deixou na cópia local). */
const sqlCopia = (sig: string): string => sqlOficial(sig).split("\n").filter((l) => !l.startsWith("--")).join("\n");
/** Instala NESTA txn o texto de PRODUÇÃO ("oficial") ou o da CÓPIA local em cada uma das 2 funções e confere o md5. */
async function instala(c: Client, qual: "oficial" | "copia"): Promise<void> {
  for (const s of SIGS) {
    await c.query(qual === "oficial" ? sqlOficial(s) : sqlCopia(s));
    expect(await md5Fn(c, s), `${s} (${qual})`).toBe(qual === "oficial" ? OFICIAL(s) : ANTES(s));
  }
}

let seq = 0;
const suf = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

const md5Fn = async (c: Client, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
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
  await c.query("SAVEPOINT l410_ap");
  try {
    await aplicarArquivo(c, rel);
    await c.query("RELEASE SAVEPOINT l410_ap");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT l410_ap");
    await c.query("RELEASE SAVEPOINT l410_ap");
    return { code: e.code, message: String(e.message) };
  } finally {
    await zera(c);
  }
}
/**
 * A 995700 do Deploy E (campos obrigatórios) REDEFINE `salvar_insumos_iniciais` por cima da 410000 (a sucessora registrada de id "995700"): esta suíte descreve a 410000, então a sucessora sai da txn antes (LIFO; só ela, as outras
 * sucessoras não mexem nestas 2 funções). No-op se a 995700 não está viva.
 */
// A 999730 (E2 card -> produto) redefine por cima `salvar_modelo_bom` (uma das funcoes que o `_down` da 995700 pina): sai antes dela (LIFO); no-op sem ela no ar.
const sai995700 = (c: Client): Promise<void> => voltaSucessorasSePreciso(c, LOSSG_SUCESSORAS.filter((s) => s.id === "995700" || s.id === "999730"));
/** Estado "DEPOIS": a 400000 (a coluna) + a 410000 vivas (no-op se o gancho LOSSG_TXN=1 ou a cópia já as trouxe). */
async function estadoDepois(c: Client): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await sai995700(c);
  await aplicaLossg(c, "410000");
  for (const s of SIGS) expect(await md5Fn(c, s), `${s} devia estar no DEPOIS`).toBe(DEPOIS(s));
}
/** Estado "ANTES": a 410000 desfeita pelo `_down` dela (a 400000 e a coluna FICAM; as outras migrations da frente não mexem nestas 2 funções). */
async function estadoAntes(c: Client): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await aplicaLossg(c, "400000"); // a coluna `loss_padrao` (e a Config da Loja) — a 410000 depende dela; no-op se já viva
  await sai995700(c);
  const algumaDepois = async () => {
    for (const s of SIGS) if ((await md5Fn(c, s)) === DEPOIS(s)) return true;
    return false;
  };
  if (await algumaDepois()) {
    const e = await aplicaOuErro(c, A.down);
    if (e) throw new Error(`o _down da 410000 recusou: ${e.message}`);
  }
  for (const s of SIGS) expect([ANTES(s), OFICIAL(s)], `${s} devia estar num dos 2 ANTES`).toContain(await md5Fn(c, s));
}
/** Chama como o PostgREST chamaria: erro num SAVEPOINT (a txn segue usável). */
async function tenta(c: Client, sql: string, params: unknown[] = []): Promise<{ erro: { code?: string; message: string } | null; rows: any[] }> {
  await c.query("SAVEPOINT l410_t");
  try {
    const r = await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT l410_t");
    return { erro: null, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT l410_t");
    await c.query("RELEASE SAVEPOINT l410_t");
    return { erro: { code: e.code, message: String(e.message) }, rows: [] };
  }
}

// ----- fixtures -----
const idDe = async (c: Client, sql: string, p: unknown[] = []) => (await um<{ id: string }>(c, sql, p)).id;
const mkEtiqueta = (c: Client) => semJwt(c, () => idDe(c, "INSERT INTO public.etiquetas (tenant_id, nome, preco) VALUES ($1, $2, 1) RETURNING id", [T, `L410 etq ${suf()}`]));
const mkCard = (c: Client, origem = "interno") =>
  semJwt(c, () => idDe(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, $3) RETURNING id", [T, `L410 card ${suf()}`, origem]));
/** A loja: % Loss padrão (null = a loja não definiu) e a lista "Insumos padrão" (CRUA, como o `UPDATE` direto do admin; `[]` = sem lista). */
async function loja(c: Client, padrao: number | null, lista: unknown[] = []): Promise<void> {
  await semJwt(c, () =>
    c.query("UPDATE public.tenant_config SET loss_padrao = $2, insumos_padrao = $3::jsonb WHERE tenant_id = $1", [T, padrao, JSON.stringify(lista)]),
  );
}
const lerLoss = async (c: Client, modelo: string): Promise<number[]> =>
  (await c.query("SELECT loss_percent::float8 AS l FROM public.modelo_etiquetas WHERE modelo_id = $1 ORDER BY numero, created_at", [modelo])).rows.map((r) => r.l as number);
const aplicar = async (c: Client, m: string): Promise<number> => (await um<{ n: number }>(c, "SELECT public._insumos_padrao_aplicar($1) AS n", [m])).n;
const CHAMA_INI = "SELECT public.salvar_insumos_iniciais($1::uuid, $2::jsonb) AS n";
const iniciais = async (c: Client, m: string, linhas: unknown) => {
  await comoUsuario(c);
  return tenta(c, CHAMA_INI, [m, JSON.stringify(linhas)]);
};
/** A foto das 4 tabelas que guardam o % Loss: `loss_percent × quantidade de linhas` (a cópia inteira: as linhas reais também entram). */
async function foto(c: Client): Promise<string> {
  const tabelas = ["modelo_tecidos", "modelo_aviamentos", "modelo_etiquetas", "plan_tecido_materiais"];
  const out: Record<string, unknown> = {};
  for (const t of tabelas) {
    out[t] = (await c.query(`SELECT loss_percent::text AS l, count(*)::int AS n FROM public.${t} GROUP BY loss_percent ORDER BY loss_percent NULLS FIRST`)).rows;
  }
  return JSON.stringify(out);
}

// ======================================================================================================================================
// Arquivos (sem banco)
// ======================================================================================================================================
describe("410000 insumos — arquivos (sem banco)", () => {
  it("existem a ida e o `_down` (sem `_down_drop`: nada é criado); cada um com 1 BEGIN e 1 COMMIT em linha própria", () => {
    expect(A.drop).toBeUndefined();
    expect(REG, "LOSSG_REG['410000'] ausente").toBeDefined();
    for (const rel of [A.mig, A.down]) {
      expect(existsSync(ROOT + rel), rel).toBe(true);
      const txt = lerArq(rel);
      expect((txt.match(/^BEGIN;$/gm) ?? []).length, `${rel} BEGIN`).toBe(1);
      expect((txt.match(/^COMMIT;$/gm) ?? []).length, `${rel} COMMIT`).toBe(1);
    }
  });

  it("registro: o cabeçalho ACCEPTED-MD5 da ida diz os MESMOS 2 ANTES (cópia + oficial) e o DEPOIS de LOSSG_REG para as 2 funções; o `_down` fixa os 3 md5; o oficial é o que a 20261103175000 pina", () => {
    const txt = lerArq(A.mig);
    const bloco = txt.slice(txt.indexOf("ACCEPTED-MD5"));
    for (const sig of SIGS) {
      const re = new RegExp(`${sig.replace(/[().]/g, "\\$&")}\\n--\\s+ANTES\\s+([0-9a-f]{32})[^\\n]*\\n--\\s+ANTES\\s+([0-9a-f]{32})[^\\n]*\\n--\\s+DEPOIS\\s+([0-9a-f]{32})\\n`);
      const m = bloco.match(re);
      expect(m, sig).not.toBeNull();
      expect(m![1], `${sig} ANTES (cópia)`).toBe(ANTES(sig));
      expect(m![2], `${sig} ANTES (oficial)`).toBe(OFICIAL(sig));
      expect(m![3], `${sig} DEPOIS`).toBe(DEPOIS(sig));
      expect(txt.split(DEPOIS(sig)).length - 1, `${sig}: DEPOIS aparece no cabeçalho + guarda + pós`).toBeGreaterThanOrEqual(3);
      expect(txt.split(OFICIAL(sig)).length - 1, `${sig}: o ANTES oficial aparece no cabeçalho + guarda + pós`).toBeGreaterThanOrEqual(2);
    }
    const down = lerArq(A.down);
    for (const sig of SIGS) {
      expect(down, `${sig} ANTES (cópia) no _down`).toContain(ANTES(sig));
      expect(down, `${sig} ANTES (oficial) no _down`).toContain(OFICIAL(sig));
      expect(down, `${sig} DEPOIS no _down`).toContain(DEPOIS(sig));
    }
    expect(Object.keys(REG!.MD5).sort()).toEqual([...SIGS].sort());
    // o ANTES da cópia é o de hoje; o OFICIAL é o que a migration antiga PINA (nunca digitado à mão no registro): a 20261103175000 e o inverso dela
    expect(ANTES(SIG_APL)).toBe("21ef2312ed1e7ac86c6fa931ae5b25d5");
    expect(ANTES(SIG_INI)).toBe("c174ac10e95c1902354d18a2ef80b5e7");
    for (const sig of SIGS) {
      expect(lerArq(MIG_175000), `${sig} pinado na 20261103175000`).toContain(OFICIAL(sig));
      expect(lerArq(DOWN_175000), `${sig} pinado no 20261103175000_down (o inverso antigo que a volta tem de satisfazer)`).toContain(OFICIAL(sig));
    }
  });

  it("os 2 textos de ANTES: o oficial (da 20261103175000) tem as linhas `--` da coluna 0; a cópia é o MESMO texto sem elas; o DEPOIS leva o comentário do topo RECUADO (nenhuma linha `--` na coluna 0 no corpo novo)", () => {
    for (const sig of SIGS) {
      const of = sqlOficial(sig);
      expect(of.split("\n").filter((l) => l.startsWith("--")).length, `${sig} comentários da coluna 0 do oficial`).toBeGreaterThan(5);
      expect(sqlCopia(sig).split("\n").filter((l) => l.startsWith("--")).length).toBe(0);
    }
    const ida = lerArq(A.mig);
    const corpos = ida.slice(ida.search(/^CREATE OR REPLACE FUNCTION/m), ida.indexOf("DO $pos$"));
    expect(corpos.split("\n").filter((l) => l.startsWith("--")), "o corpo novo não pode ter linha `--` na coluna 0 (uma cópia do banco a apagaria e o md5 mudaria)").toEqual([]);
    expect(corpos).toContain("  -- [urg R2] lista \"Insumos padrao\" da loja");
    expect(corpos).toContain("  -- [urg R2] BOM INICIAL de insumo");
    expect(corpos).toContain("perda = % Loss padrao da loja");
    expect(corpos).toContain("ausente/null = % Loss padrao da loja");
  });

  it("mensagens de erro das guardas são ASCII (`lossg410_coluna`, `lossg410_fn`, `lossg410_down`...); a ida exige a coluna `loss_padrao` ANTES de trocar qualquer função", () => {
    for (const rel of [A.mig, A.down]) {
      const txt = lerArq(rel);
      const msgs = [...txt.matchAll(/RAISE EXCEPTION '((?:[^']|'')*)'/g)].map((m) => m[1]);
      expect(msgs.length, rel).toBeGreaterThan(0);
      for (const m of msgs) expect(m, `${rel}: ${m}`).toMatch(/^[\x20-\x7e]*$/);
    }
    const ida = lerArq(A.mig);
    expect(ida).toMatch(/lossg410_coluna/);
    expect(ida.indexOf("lossg410_coluna")).toBeLessThan(ida.search(/^CREATE OR REPLACE FUNCTION/m));
    expect(lerArq(A.down)).toMatch(/lossg410_down/);
  });

  it("o texto novo lê o padrão da loja (limitado a 0..100, 0 se a loja não definiu) nos 2 lugares e não deixou `0, 0` fixo no INSERT do helper", () => {
    const ida = lerArq(A.mig);
    const i0 = ida.search(/^CREATE OR REPLACE FUNCTION/m);
    const iPos = ida.indexOf("DO $pos$");
    const funcs = ida.slice(i0, iPos);
    const padrao = "coalesce((SELECT least(100, greatest(0, tc.loss_padrao)) FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant), 0)";
    expect(funcs.split(padrao).length - 1, "o padrão lido nas 2 funções").toBe(2);
    expect(funcs).not.toMatch(/u\.q, 0, 0\n/);
    expect(funcs).not.toMatch(/v_l := 0;/);
  });
});

// ======================================================================================================================================
// Banco (cópia local, txn revertida)
// ======================================================================================================================================
describe.skipIf(!RODA)("410000 insumos — o insumo criado pelo sistema nasce com o % Loss padrão (cópia local, txn revertida)", () => {
  it("lista padrão da loja: com padrão 5 o insumo nasce com 5 (ANTES nascia 0); loja SEM padrão (NULL) = 0, como hoje; padrão 0 = 0; 12,5 = 12,5", async () => {
    await withTx(async (c) => {
      const e = await mkEtiqueta(c);
      const lista = [{ etiqueta_id: e, cor_id: null, consumo: 2 }];
      // ANTES: mesmo com padrão 5 nasce 0
      await estadoAntes(c);
      await loja(c, 5, lista);
      const m0 = await mkCard(c);
      expect(await aplicar(c, m0)).toBe(1);
      expect(await lerLoss(c, m0)).toEqual([0]);
      // DEPOIS
      await estadoDepois(c);
      const m1 = await mkCard(c);
      expect(await aplicar(c, m1)).toBe(1);
      expect(await lerLoss(c, m1)).toEqual([5]);
      // a loja não definiu (NULL) = 0
      await loja(c, null, lista);
      const m2 = await mkCard(c);
      expect(await aplicar(c, m2)).toBe(1);
      expect(await lerLoss(c, m2)).toEqual([0]);
      // 0 explícito = 0
      await loja(c, 0, lista);
      const m3 = await mkCard(c);
      expect(await aplicar(c, m3)).toBe(1);
      expect(await lerLoss(c, m3)).toEqual([0]);
      // 2 casas (a coluna é numeric(5,2))
      await loja(c, 12.5, lista);
      const m4 = await mkCard(c);
      expect(await aplicar(c, m4)).toBe(1);
      expect(await lerLoss(c, m4)).toEqual([12.5]);
    });
  });

  it("lista com VÁRIOS insumos: todos nascem com o padrão; consumo, cor, ordem e quantidade de linhas ficam como antes", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const e1 = await mkEtiqueta(c);
      const e2 = await mkEtiqueta(c);
      const e3 = await mkEtiqueta(c);
      await loja(c, 7.25, [
        { etiqueta_id: e1, consumo: 1.5 },
        { etiqueta_id: e2, consumo: 0 },
        { etiqueta_id: e3, consumo: 3 },
      ]);
      const m = await mkCard(c);
      expect(await aplicar(c, m)).toBe(3);
      const { rows } = await c.query("SELECT etiqueta_id::text AS e, numero, consumo::float8 AS q, loss_percent::float8 AS l, custo_previsto::float8 AS cp FROM public.modelo_etiquetas WHERE modelo_id = $1 ORDER BY numero", [m]);
      expect(rows.map((r) => [r.e, r.numero, r.q, r.l])).toEqual([
        [e1, 1, 1.5, 7.25],
        [e2, 2, 0, 7.25],
        [e3, 3, 3, 7.25],
      ]);
      expect(rows.every((r) => r.cp === 0)).toBe(true); // o custo continua nascendo 0 (o processador do custo recalcula no COMMIT)
    });
  });

  it("`salvar_insumos_iniciais`: linha SEM `loss_percent` = padrão (5); `0` = 0; `12.5` = 12.5; JSON null = padrão; loja sem padrão = 0", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const e = await mkEtiqueta(c);
      await loja(c, 5, []);
      const m = await mkCard(c);
      const r = await iniciais(c, m, [
        { etiqueta_id: e, consumo: 1 }, // chave ausente
        { etiqueta_id: e, consumo: 1, loss_percent: 0 }, // 0 digitado vale 0
        { etiqueta_id: e, consumo: 1, loss_percent: 12.5 },
        { etiqueta_id: e, consumo: 1, loss_percent: null }, // JSON null = ausente (mudou: antes era 0)
        { etiqueta_id: e, consumo: 1, loss_percent: 100 },
      ]);
      expect(r.erro).toBeNull();
      expect(r.rows[0].n).toBe(5);
      expect(await lerLoss(c, m)).toEqual([5, 0, 12.5, 5, 100]);
      // loja sem padrão: tudo como hoje
      await loja(c, null, []);
      const m2 = await mkCard(c);
      expect((await iniciais(c, m2, [{ etiqueta_id: e, consumo: 1 }, { etiqueta_id: e, consumo: 1, loss_percent: 3 }])).erro).toBeNull();
      expect(await lerLoss(c, m2)).toEqual([0, 3]);
    });
  });

  it("`salvar_insumos_iniciais` ANTES: a linha sem a chave nascia 0 mesmo com padrão 5 (o que o teste anterior corrige)", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const e = await mkEtiqueta(c);
      await loja(c, 5, []);
      const m = await mkCard(c);
      const r = await iniciais(c, m, [{ etiqueta_id: e, consumo: 1 }, { etiqueta_id: e, consumo: 1, loss_percent: null }, { etiqueta_id: e, consumo: 1, loss_percent: 2 }]);
      expect(r.erro).toBeNull();
      expect(await lerLoss(c, m)).toEqual([0, 0, 2]);
    });
  });

  it("`salvar_insumos_iniciais`: as recusas de sempre continuam iguais (perda fora de 0..100, texto, 3 casas) e NADA grava", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const e = await mkEtiqueta(c);
      await loja(c, 5, []);
      const m = await mkCard(c);
      const casos: [unknown, RegExp][] = [
        [101, /perda precisa ser um numero de 0 a 100/],
        [-1, /perda precisa ser um numero de 0 a 100/],
        ["5", /perda precisa ser um numero de 0 a 100/],
        [true, /perda precisa ser um numero de 0 a 100/],
        [1.234, /perda com no maximo 2 casas decimais/],
      ];
      for (const [v, re] of casos) {
        const r = await iniciais(c, m, [{ etiqueta_id: e, consumo: 1 }, { etiqueta_id: e, consumo: 1, loss_percent: v }]);
        expect(r.erro?.code, JSON.stringify(v)).toBe("P0001");
        expect(r.erro?.message, JSON.stringify(v)).toMatch(re);
      }
      expect(await lerLoss(c, m)).toEqual([]);
      // a recusa de card que já tem insumo também segue valendo
      expect((await iniciais(c, m, [{ etiqueta_id: e, consumo: 1 }])).erro).toBeNull();
      const dup = await iniciais(c, m, [{ etiqueta_id: e, consumo: 1 }]);
      expect(dup.erro?.message).toMatch(/insumos_iniciais_ja_existem/);
    });
  });

  it("os criadores de card do SERVIDOR herdam: `_plan_tecido_criar_card_core` (Plan. Tecido) e `importar_modelo_linha` (Importar dados) nascem com o padrão (5)", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const e = await mkEtiqueta(c);
      await loja(c, 5, [{ etiqueta_id: e, consumo: 2 }]);
      const col = await semJwt(c, () => idDe(c, "INSERT INTO public.colecoes (tenant_id, nome, status) VALUES ($1, $2, 'rascunho') RETURNING id", [T, `L410 col ${suf()}`]));
      const cat = await semJwt(c, () => idDe(c, "INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `L410 cat ${suf()}`]));
      await comoUsuario(c);
      const mid = (await um<{ m: string }>(c, "SELECT public._plan_tecido_criar_card_core($1::uuid, $2::uuid, $3::jsonb) AS m", [T, col, JSON.stringify({ nome: `L410 PT ${suf()}`, materiais: [] })])).m;
      expect(await lerLoss(c, mid)).toEqual([5]);
      const r = await tenta(c, "SELECT public.importar_modelo_linha($1::jsonb, '[]'::jsonb) AS r", [JSON.stringify({ nome: `L410 imp ${suf()}`, categoria_principal_id: cat })]);
      expect(r.erro).toBeNull();
      const res = r.rows[0].r as { modelo_id: string; acao: string };
      expect(res.acao).toBe("criado");
      expect(await lerLoss(c, res.modelo_id)).toEqual([5]);
      // sem padrão na loja, o card novo nasce com 0 (como hoje)
      await loja(c, null, [{ etiqueta_id: e, consumo: 2 }]);
      const mid2 = (await um<{ m: string }>(c, "SELECT public._plan_tecido_criar_card_core($1::uuid, $2::uuid, $3::jsonb) AS m", [T, col, JSON.stringify({ nome: `L410 PT ${suf()}`, materiais: [] })])).m;
      expect(await lerLoss(c, mid2)).toEqual([0]);
    });
  });

  it("linhas que JÁ existem não mudam: a ida da 410000 e depois trocar o padrão para 7 pela Config da Loja deixam a foto de `loss_percent × linhas` das 4 tabelas idêntica; o card antigo segue com o dele", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const e = await mkEtiqueta(c);
      await loja(c, 5, [{ etiqueta_id: e, consumo: 2 }]);
      // um card antigo (nasceu com 0 antes da 410000) + uma linha com perda própria
      const velho = await mkCard(c);
      expect(await aplicar(c, velho)).toBe(1);
      await c.query("INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, numero, consumo, loss_percent) VALUES ($1, $2, $3, 2, 1, 9)", [T, velho, e]);
      const f0 = await foto(c);
      expect(await lerLoss(c, velho)).toEqual([0, 9]);
      await estadoDepois(c); // a ida: só catálogo
      expect(await foto(c)).toBe(f0);
      await comoUsuario(c);
      const base = (await um<{ v: string | null }>(c, "SELECT loss_padrao::text AS v FROM public.tenant_config WHERE tenant_id = $1", [T])).v;
      const r = await tenta(c, "SELECT public.salvar_config_loja($1::uuid, $2::jsonb, $3::jsonb, NULL::boolean) AS r", [T, JSON.stringify({ loss_padrao: 7 }), JSON.stringify({ loss_padrao: base === null ? null : Number(base) })]);
      expect(r.erro).toBeNull();
      expect(Number((await um<{ v: string }>(c, "SELECT loss_padrao::text AS v FROM public.tenant_config WHERE tenant_id = $1", [T])).v)).toBe(7);
      expect(await foto(c)).toBe(f0);
      expect(await lerLoss(c, velho)).toEqual([0, 9]);
      // e o card NOVO, depois da troca, nasce com 7
      const novo = await mkCard(c);
      expect(await aplicar(c, novo)).toBe(1);
      expect(await lerLoss(c, novo)).toEqual([7]);
    });
  });

  it("[RF-7] Replicar card: com o padrão da loja em 7 e a origem em 5, o card novo leva o 5 da ORIGEM (tecido, aviamento, insumo e o material da vaga) — o padrão não entra", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const s = suf();
      const dados = await semJwt(c, async () => {
        const col = await idDe(c, "INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `L410 rep ${s}`]);
        const art = await idDe(c, "INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id", [T, `L410 art ${s}`]);
        const avi = await idDe(c, "INSERT INTO public.aviamentos (tenant_id, codigo_nome) VALUES ($1, $2) RETURNING id", [T, `L410 avi ${s}`]);
        const etq = await idDe(c, "INSERT INTO public.etiquetas (tenant_id, nome, preco) VALUES ($1, $2, 1) RETURNING id", [T, `L410 etq ${s}`]);
        const origem = await idDe(c, "INSERT INTO public.modelos (tenant_id, nome, origem, tamanho_tipo) VALUES ($1, $2, 'interno', 'letra') RETURNING id", [T, `L410 origem ${s}`]);
        await c.query("INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, 1, 'tecido', 1.2, 5)", [origem, art]);
        await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero, consumo, loss_percent) VALUES ($1, $2, 1, 2, 5)", [origem, avi]);
        await c.query("INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, numero, consumo, loss_percent) VALUES ($1, $2, $3, 1, 1, 5)", [T, origem, etq]);
        // a vaga da origem (com o material do plano a 5%)
        const plan = await idDe(c, "INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id", [T, col]);
        const sub = await idDe(c, "INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 0) RETURNING id", [T, plan]);
        const lin = await idDe(c, "INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 0) RETURNING id", [T, sub]);
        const slot = await idDe(c, "INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, modelo_id) VALUES ($1, $2, 0, $3) RETURNING id", [T, lin, origem]);
        await c.query("INSERT INTO public.plan_tecido_materiais (tenant_id, slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem) VALUES ($1, $2, $3, 'tecido', 1, 1.2, 5, 0)", [T, slot, art]);
        return { col, origem, etq };
      });
      await loja(c, 7, [{ etiqueta_id: dados.etq, consumo: 9 }]); // a lista da loja existe e o padrão é 7: o Replicar NÃO a aplica (copia a origem)
      await comoUsuario(c);
      const r = (await um<{ r: { novo_modelo_id: string; slot_id: string }[] }>(c, "SELECT public._replicar_cards_plan_tecido_core($1, $2, NULL::uuid, ARRAY[$3]::uuid[], NULL::integer) AS r", [T, dados.col, dados.origem])).r;
      expect(r).toHaveLength(1);
      const novo = r[0].novo_modelo_id;
      const l = async (tabela: string, onde: string, id: string) => (await c.query(`SELECT loss_percent::float8 AS l FROM public.${tabela} WHERE ${onde} = $1 ORDER BY 1`, [id])).rows.map((x) => x.l);
      expect(await l("modelo_tecidos", "modelo_id", novo), "tecido").toEqual([5]);
      expect(await l("modelo_aviamentos", "modelo_id", novo), "aviamento").toEqual([5]);
      expect(await l("modelo_etiquetas", "modelo_id", novo), "insumo").toEqual([5]);
      expect(await l("plan_tecido_materiais", "slot_id", r[0].slot_id), "material da vaga").toEqual([5]);
    });
  });

  it("ACL/atributos das 2 funções ficam IGUAIS na ida e no `_down` (DEFINER, search_path, dono, grants): o helper só do servidor; a RPC só authenticated/service_role", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const a0 = await Promise.all(SIGS.map((s) => atributos(c, s)));
      expect(a0[0]).toContain("{postgres=X/postgres,service_role=X/postgres}");
      expect(a0[1]).toContain("{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}");
      await estadoDepois(c);
      expect(await Promise.all(SIGS.map((s) => atributos(c, s)))).toEqual(a0);
      for (const s of SIGS) {
        const p = await um<{ anon: boolean; pub: boolean; svc: boolean; auth: boolean }>(
          c,
          `SELECT has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
                  EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE x.grantee = 0) AS pub,
                  has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc,
                  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [s],
        );
        expect(p, s).toEqual({ anon: false, pub: false, svc: true, auth: s === SIG_INI });
      }
      await estadoAntes(c);
      expect(await Promise.all(SIGS.map((s) => atributos(c, s)))).toEqual(a0);
    });
  });

  it("ida de 2 estados: (a) funções no ANTES; (c) tudo vivo (2× = idempotente, mesmo texto e mesma ACL); a 2ª vez NÃO recusa", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const e1 = await aplicaOuErro(c, A.mig);
      expect(e1, "1ª ida").toBeNull();
      const m1 = await Promise.all(SIGS.map((s) => md5Fn(c, s)));
      expect(m1).toEqual(SIGS.map(DEPOIS));
      const a1 = await Promise.all(SIGS.map((s) => atributos(c, s)));
      const e2 = await aplicaOuErro(c, A.mig);
      expect(e2, "2ª ida").toBeNull();
      expect(await Promise.all(SIGS.map((s) => md5Fn(c, s)))).toEqual(m1);
      expect(await Promise.all(SIGS.map((s) => atributos(c, s)))).toEqual(a1);
    });
  });

  it("guarda `lossg410_coluna`: sem a coluna `tenant_config.loss_padrao` a ida RECUSA (P0001) e NADA muda — o helper engoliria o erro e o insumo nasceria 0 calado", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      await c.query("SET LOCAL lock_timeout = '3s'");
      await c.query("ALTER TABLE public.tenant_config RENAME COLUMN loss_padrao TO loss_padrao_tmp");
      const antes = await Promise.all(SIGS.map((s) => md5Fn(c, s)));
      const e = await aplicaOuErro(c, A.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toMatch(/lossg410_coluna/);
      expect(await Promise.all(SIGS.map((s) => md5Fn(c, s)))).toEqual(antes);
      // com a coluna de volta, a ida passa
      await c.query("ALTER TABLE public.tenant_config RENAME COLUMN loss_padrao_tmp TO loss_padrao");
      expect(await aplicaOuErro(c, A.mig)).toBeNull();
      expect(await Promise.all(SIGS.map((s) => md5Fn(c, s)))).toEqual(SIGS.map(DEPOIS));
    });
  });

  it("guarda `lossg410_fn`: uma das 2 funções com texto estranho (outra frente mexeu) → P0001 e NADA muda (a outra também fica)", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const iniAntes = await md5Fn(c, SIG_INI);
      // muda 1 letra do corpo do helper (mesma assinatura/ACL): é "texto de outra frente"
      const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG_APL])).d;
      expect(def).toContain("EXIT WHEN cardinality(v_es) >= 20;");
      await c.query(def.replace("EXIT WHEN cardinality(v_es) >= 20;", "EXIT WHEN cardinality(v_es) >= 19;"));
      const estranho = await md5Fn(c, SIG_APL);
      expect([ANTES(SIG_APL), OFICIAL(SIG_APL), DEPOIS(SIG_APL)]).not.toContain(estranho);
      const e = await aplicaOuErro(c, A.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toMatch(/lossg410_fn: public\._insumos_padrao_aplicar\(uuid\) com texto inesperado/);
      expect(await md5Fn(c, SIG_APL)).toBe(estranho);
      expect(await md5Fn(c, SIG_INI)).toBe(iniAntes); // a outra função não foi trocada
      // e o `_down` também recusa o texto estranho (ele só aceita o DEPOIS ou o ANTES)
      const d = await aplicaOuErro(c, A.down);
      expect(d?.message).toMatch(/lossg410_down: public\._insumos_padrao_aplicar\(uuid\) com texto inesperado/);
      expect(await md5Fn(c, SIG_APL)).toBe(estranho);
    });
  });

  it("`_down` devolve o texto OFICIAL de produção (8e51a47d… / 44da0427…, o que o 20261103175000_down pina), o insumo volta a nascer 0, e 2× = idempotente (mesma ACL)", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const a1 = await Promise.all(SIGS.map((s) => atributos(c, s)));
      expect(await aplicaOuErro(c, A.down)).toBeNull();
      expect(await md5Fn(c, SIG_APL)).toBe(OFICIAL(SIG_APL));
      expect(await md5Fn(c, SIG_INI)).toBe(OFICIAL(SIG_INI));
      expect(await Promise.all(SIGS.map((s) => atributos(c, s)))).toEqual(a1);
      expect(await aplicaOuErro(c, A.down)).toBeNull(); // 2ª vez
      expect(await md5Fn(c, SIG_APL)).toBe(OFICIAL(SIG_APL));
      const e = await mkEtiqueta(c);
      await loja(c, 5, [{ etiqueta_id: e, consumo: 1 }]);
      const m = await mkCard(c);
      expect(await aplicar(c, m)).toBe(1);
      expect(await lerLoss(c, m)).toEqual([0]);
    });
  });

  it("LIFO com a 400000: com a 410000 viva o `_down_drop` da 400000 RECUSA citando as 2 funções; desfeita a 410000 (`_down`), elas saem da lista", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const A400 = LOSSG_ARQUIVOS["400000"];
      const GUC = LOSSG_REG["400000"]!.dropGuc!;
      expect(await blocoViva(c, REG!)).toBe(true);
      await voltaSucessorasSePreciso(c); // LIFO: com o 64º aplicado o corvo (460000) está por cima de `salvar_config_loja` e o `_down` da 400000 só aceita o texto do próprio DEPOIS; sem sucessora viva é no-op
      expect(await aplicaOuErro(c, A400.down), "o `_down` da 400000 (a Config da Loja volta ao ANTES)").toBeNull();
      await c.query("SELECT set_config($1, 'sim', true)", [GUC]);
      const tentaDrop = async (): Promise<string> => {
        await c.query("SAVEPOINT l410_lifo");
        let msg = "";
        try {
          await aplicarArquivo(c, A400.drop!);
        } catch (e: any) {
          msg = String(e.message);
        }
        await c.query("ROLLBACK TO SAVEPOINT l410_lifo");
        await zera(c);
        return msg;
      };
      const m1 = await tentaDrop();
      expect(m1, "o `_down_drop` da 400000 devia recusar com a 410000 viva").toMatch(/funcoes ainda citam loss_padrao/);
      expect(m1).toContain("_insumos_padrao_aplicar");
      expect(m1).toContain("salvar_insumos_iniciais");
      expect(await aplicaOuErro(c, A.down)).toBeNull(); // LIFO: a 410000 sai antes
      const m2 = await tentaDrop(); // (outra função da frente, se existir no disco, pode ainda citar a coluna — só as 2 desta migration têm de ter saído)
      expect(m2).not.toContain("_insumos_padrao_aplicar");
      expect(m2).not.toContain("salvar_insumos_iniciais");
    });
  });
  it("[I1] os 2 ANTES: a ida parte do texto OFICIAL de produção e do da CÓPIA e grava o MESMO DEPOIS; o `_down` aceita oficial, cópia e DEPOIS e devolve SEMPRE o oficial; a ida de novo volta ao DEPOIS", async () => {
    await withTx(async (c) => {
      await estadoAntes(c); // a 400000 (a coluna) viva
      for (const qual of ["oficial", "copia"] as const) {
        await instala(c, qual);
        const a0 = await Promise.all(SIGS.map((s) => atributos(c, s)));
        // a ida (antes dela, produção recusava o texto oficial: `lossg410_fn ... texto inesperado (md5 8e51a47d…)`)
        expect(await aplicaOuErro(c, A.mig), `ida a partir do texto ${qual}`).toBeNull();
        expect(await Promise.all(SIGS.map((s) => md5Fn(c, s))), `DEPOIS (a partir do ${qual})`).toEqual(SIGS.map(DEPOIS));
        expect(await Promise.all(SIGS.map((s) => atributos(c, s)))).toEqual(a0);
        // o `_down` devolve o OFICIAL
        expect(await aplicaOuErro(c, A.down), `_down (de ${qual})`).toBeNull();
        expect(await Promise.all(SIGS.map((s) => md5Fn(c, s)))).toEqual(SIGS.map(OFICIAL));
        // ida, `_down` e ida de novo
        expect(await aplicaOuErro(c, A.mig)).toBeNull();
        expect(await Promise.all(SIGS.map((s) => md5Fn(c, s)))).toEqual(SIGS.map(DEPOIS));
      }
      // o `_down` também aceita, na ENTRADA, o texto da cópia (sem ter passado pela ida) e o devolve oficial
      await instala(c, "copia");
      expect(await aplicaOuErro(c, A.down)).toBeNull();
      expect(await Promise.all(SIGS.map((s) => md5Fn(c, s)))).toEqual(SIGS.map(OFICIAL));
      // e o texto oficial não é o mesmo da cópia: a diferença é só comentário (md5 diferente, lógica igual)
      for (const s of SIGS) expect(OFICIAL(s)).not.toBe(ANTES(s));
    });
  });

  it("[I1] a mistura de textos: uma função no oficial e a outra na cópia também passa na ida (cada uma é conferida sozinha)", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      await c.query(sqlOficial(SIG_APL));
      await c.query(sqlCopia(SIG_INI));
      expect(await md5Fn(c, SIG_APL)).toBe(OFICIAL(SIG_APL));
      expect(await md5Fn(c, SIG_INI)).toBe(ANTES(SIG_INI));
      expect(await aplicaOuErro(c, A.mig)).toBeNull();
      expect(await Promise.all(SIGS.map((s) => md5Fn(c, s)))).toEqual(SIGS.map(DEPOIS));
    });
  });

  it("[M6] isolamento entre lojas: com OUTRAS lojas em padrões diferentes (9 e 1) o card da loja de teste nasce com o padrão DELA (5) — e com o dela vazio nasce 0 —, nos 2 caminhos (lista padrão e `salvar_insumos_iniciais`)", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      const outras = await semJwt(c, async () => {
        const ids: string[] = [];
        for (const [nome, p] of [["L410 loja A", 9], ["L410 loja B", 1]] as const) {
          const id = await idDe(c, "INSERT INTO public.tenants (nome) VALUES ($1) RETURNING id", [`${nome} ${suf()}`]);
          await c.query("UPDATE public.tenant_config SET loss_padrao = $2 WHERE tenant_id = $1", [id, p]);
          ids.push(id);
        }
        return ids;
      });
      const lidos = (await c.query("SELECT loss_padrao::float8 AS p FROM public.tenant_config WHERE tenant_id = ANY($1::uuid[]) ORDER BY loss_padrao DESC", [outras])).rows.map((r) => r.p);
      expect(lidos, "as outras 2 lojas têm padrões próprios").toEqual([9, 1]);
      const e = await mkEtiqueta(c);
      await loja(c, 5, [{ etiqueta_id: e, consumo: 2 }]);
      const m1 = await mkCard(c);
      expect(await aplicar(c, m1)).toBe(1);
      expect(await lerLoss(c, m1), "lista padrão: o 5 da loja, não o 9 nem o 1 das outras").toEqual([5]);
      const m2 = await mkCard(c);
      expect((await iniciais(c, m2, [{ etiqueta_id: e, consumo: 1 }])).erro).toBeNull();
      expect(await lerLoss(c, m2), "salvar_insumos_iniciais: o 5 da loja").toEqual([5]);
      // a loja de teste sem padrão (NULL) com as outras em 9 e 1: nasce 0 (não herda de outra loja)
      await loja(c, null, [{ etiqueta_id: e, consumo: 2 }]);
      const m3 = await mkCard(c);
      expect(await aplicar(c, m3)).toBe(1);
      expect(await lerLoss(c, m3)).toEqual([0]);
      const m4 = await mkCard(c);
      expect((await iniciais(c, m4, [{ etiqueta_id: e, consumo: 1 }])).erro).toBeNull();
      expect(await lerLoss(c, m4)).toEqual([0]);
    });
  });
});
