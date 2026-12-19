// Frente LOSS GERAL — Task 14: migration 20261231430000_explosao_gravadores (spec §12.3 R3/R4/R5 e §12.6). As 5 funções que gravam "a separar/a enviar" por FORA da Explosão:
//   _salvar_cad_completo_core (Salvar do Sheet) · _enviar_modelo_para_cad_core (envio) · _receber_oc_p_acabado_core (código MORTO desde a R13) · _receber_item_oc_p_acabado_core · _receber_item_oc_importado_core.
// TUDO atrás da chave `_explosao_semente_vazia()` (420000; nasce false, só a 450000 a liga):
//   • DESLIGADA = como hoje. Provado por comparação A/B linha a linha: o MESMO cenário roda no texto de ANTES (a 430000 ainda não aplicada) e no de DEPOIS, na MESMA txn (SAVEPOINT + ROLLBACK TO),
//     e o retrato (cad_aviamentos, cad_etiquetas, cad, enviado_cad, Auditoria, grades, CQ, estoque_mov_log) tem de sair IGUAL.
//   • LIGADA = o card chega vazio (R3/R4, P1 = A) e o Salvar do Sheet/recebimento devolvem a conferência por par (R5), com o que saiu indo para a Auditoria.
// Tudo em BEGIN…ROLLBACK (withTx), SÓ na cópia local; as migrations entram pelo `aplicarArquivo` (mig-txn: sem BEGIN/COMMIT, NUNCA \i). A cópia NÃO tem a 420000: o teste a aplica por arquivo (não usa
// `aplicaLossg`, que traria a 400000 e a trava de `tenant_config`). Rodar UM arquivo por vez, com `--no-file-parallelism` (banco.sh).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { kanbanChaveDesligada } from "./loja-fixture";
import { LOSSG_ARQUIVOS, LOSSG_ORDEM, LOSSG_ATE_PADRAO, LOSSG_REG, aplicaLossg, blocoViva, comChaveLigada, lossgViva, voltaLossgSePreciso, voltaSucessorasSePreciso } from "./lossg-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const A430 = LOSSG_ARQUIVOS["430000"];
const R430 = LOSSG_REG["430000"]!;
const A420 = LOSSG_ARQUIVOS["420000"];
const R420 = LOSSG_REG["420000"]!;
const lerArq = (rel: string) => readFileSync(ROOT + rel, "utf8");
const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");

const SIG_SHEET = "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)";
const SIG_ENVIAR = "public._enviar_modelo_para_cad_core(uuid,text,text)";
const SIG_REC_OC = "public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)";
const SIG_REC_PA = "public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)";
const SIG_REC_IMP = "public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)";
const CINCO = [SIG_SHEET, SIG_ENVIAR, SIG_REC_OC, SIG_REC_PA, SIG_REC_IMP];
/** md5 dos 3 helpers da 420000 que a 430000 CITA (ela nunca os cria nem muda). */
const HELPERS_420 = {
  "public._explosao_semente_vazia()": "c8ef4d938824285d432d758bc9187618",
  "public._explosao_exige_conferencia(uuid)": "70222ae64c9b27e090ddc01c9c5116ef",
  "public._explosao_foto(uuid)": "52f69902910b991d225a346997f8cfb1",
} as const;

// ======================================================================================================================================
// Arquivos (sem banco)
// ======================================================================================================================================
/** `CREATE OR REPLACE FUNCTION public.<nome>(` … `$function$` (o `;` de fora não entra): o texto de cada função embutido no arquivo. */
function secoes(txt: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of txt.matchAll(/^CREATE OR REPLACE FUNCTION public\.(\w+)\(/gm)) {
    const resto = txt.slice(m.index!);
    out[m[1]] = resto.slice(0, resto.indexOf("$function$;") + "$function$".length);
  }
  return out;
}
/** O catálogo devolve o texto com "\n" no fim e o arquivo termina o corpo em `$function$;`: o md5 do catálogo é o do texto + "\n". */
const md5Func = (sec: string) => [md5(sec), md5(sec + "\n")];
const nomeDe = (sig: string) => sig.replace(/^public\./, "").replace(/\(.*$/, "");

describe("430000 explosao_gravadores — arquivos (sem banco)", () => {
  it("existem a ida e o `_down` (sem `_down_drop`: nada foi criado); cada um com 1 BEGIN e 1 COMMIT em linha própria", () => {
    for (const rel of [A430.mig, A430.down]) {
      expect(existsSync(ROOT + rel), rel).toBe(true);
      const txt = lerArq(rel);
      expect((txt.match(/^BEGIN;$/gm) ?? []).length, `${rel} BEGIN`).toBe(1);
      expect((txt.match(/^COMMIT;$/gm) ?? []).length, `${rel} COMMIT`).toBe(1);
    }
    expect(A430.drop).toBeUndefined();
    expect(Object.keys(R430.MD5).sort()).toEqual([...CINCO].sort());
    expect(R430.dropGuc).toBeUndefined();
  });

  it("registro: o cabeçalho ACCEPTED-MD5 diz o MESMO ANTES/DEPOIS de LOSSG_REG nas 5 funções e os 3 helpers da 420000 com o md5 dela", () => {
    const txt = lerArq(A430.mig);
    const cab = txt.slice(txt.indexOf("ACCEPTED-MD5"), txt.indexOf("SET client_encoding"));
    for (const [sig, { antes, depois }] of Object.entries(R430.MD5)) {
      const esc = sig.replace(/[().,]/g, "\\$&");
      const m = cab.match(new RegExp(esc + "\\n--\\s+ANTES\\s+([0-9a-f]{32})\\n--\\s+DEPOIS\\s+([0-9a-f]{32})"));
      expect(m, sig).not.toBeNull();
      expect(m![1], `${sig} ANTES`).toBe(antes);
      expect(m![2], `${sig} DEPOIS`).toBe(depois);
      expect(txt.split(depois).length - 1, `${sig} DEPOIS ≥ 3× (cabeçalho + guarda + pós)`).toBeGreaterThanOrEqual(3);
      expect(lerArq(A430.down), `${sig} ANTES no _down`).toContain(antes);
      expect(lerArq(A430.down), `${sig} DEPOIS no _down`).toContain(depois);
    }
    for (const [sig, m] of Object.entries(HELPERS_420)) expect(cab, sig).toContain(`${sig}\n--     420000 ${m}`);
    // os helpers são CITADOS nas 5 funções novas (a 420000_down recusa por isso: a volta é LIFO) e NUNCA aparecem no texto de ANTES
    expect(lerArq(A430.mig)).toContain("_explosao_semente_vazia()");
    for (const m of Object.values(HELPERS_420)) expect(m).toMatch(/^[0-9a-f]{32}$/);
  });

  it("o texto embutido na ida hasheia no DEPOIS e o embutido no `_down` no ANTES; o ANTES não cita nenhum helper `_explosao_*`; o DEPOIS cita a chave nas 5", () => {
    const ida = secoes(lerArq(A430.mig));
    const volta = secoes(lerArq(A430.down));
    for (const [sig, { antes, depois }] of Object.entries(R430.MD5)) {
      const n = nomeDe(sig);
      expect(md5Func(ida[n] ?? ""), `${n} ida`).toContain(depois);
      expect(md5Func(volta[n] ?? ""), `${n} volta`).toContain(antes);
      expect(volta[n], `${n} ANTES sem helper`).not.toMatch(/_explosao_(semente_vazia|exige_conferencia|foto)/);
      expect(ida[n], `${n} DEPOIS cita a chave`).toContain("public._explosao_semente_vazia()");
    }
    expect(ida["_enviar_modelo_para_cad_core"]).toContain("public._explosao_foto(");
    // a chave ligada só decide quando é LIDA: cada função a lê UMA vez, no DECLARE
    for (const sig of CINCO) expect((ida[nomeDe(sig)].match(/public\._explosao_semente_vazia\(\)/g) ?? []).length, nomeDe(sig)).toBe(1);
  });

  it("RAISE de P0001 em ASCII (guardas lossg430_*) e nenhum helper criado nem dropado (só CREATE OR REPLACE das 5)", () => {
    for (const rel of [A430.mig, A430.down]) {
      const txt = lerArq(rel);
      for (const m of txt.matchAll(/RAISE EXCEPTION '(lossg430_[^']*)'/g)) expect(m[1], m[0]).toMatch(/^[\x20-\x7e]*$/);
      expect(txt, rel).not.toMatch(/^\s*(CREATE TABLE|ALTER TABLE|DROP |CREATE (UNIQUE )?INDEX|CREATE TRIGGER)/m);
      expect((txt.match(/^CREATE OR REPLACE FUNCTION /gm) ?? []).length, rel).toBe(5);
    }
  });
});

// ======================================================================================================================================
// Harness
// ======================================================================================================================================
async function md5De(c: Client, sig: string): Promise<string | null> {
  return (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
}
async function zeraTravas(c: Client) {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}
const todasEm = async (c: Client, reg: { MD5: Record<string, { antes: string | null; depois: string }> }, qual: "antes" | "depois") => {
  for (const [sig, m] of Object.entries(reg.MD5)) if ((await md5De(c, sig)) !== m[qual]) return false;
  return true;
};
/** Aplica SÓ a 420000 (a cópia não a tem; com LOSSG_TXN=1 já vem aplicada) — nunca toca `tenant_config`. */
async function aplica420(c: Client) {
  if (await todasEm(c, R420, "depois")) return;
  try {
    await aplicarArquivo(c, A420.mig);
  } finally {
    await zeraTravas(c);
  }
}
async function aplica430(c: Client) {
  await aplica420(c);
  if (await todasEm(c, R430, "depois")) return;
  try {
    await aplicarArquivo(c, A430.mig);
  } finally {
    await zeraTravas(c);
  }
}
/** Volta a 430000 (se alguma das 5 estiver no DEPOIS) — a ordem LIFO: ela sai ANTES da 420000. */
async function desfaz430(c: Client) {
  let viva = false;
  for (const [sig, m] of Object.entries(R430.MD5)) if ((await md5De(c, sig)) === m.depois) viva = true;
  if (!viva) return;
  try {
    await aplicarArquivo(c, A430.down);
  } finally {
    await zeraTravas(c);
  }
}
async function desfaz420(c: Client) {
  try {
    await aplicarArquivo(c, A420.down);
  } finally {
    await zeraTravas(c);
  }
}
/** Estado de antes da 430000, com a 420000 viva (o ponto de partida do A/B). */
async function estadoAntes430(c: Client) {
  await aplica420(c);
  await desfaz430(c);
  for (const [sig, m] of Object.entries(R430.MD5)) expect(await md5De(c, sig), `ANTES de ${sig}`).toBe(m.antes);
}
/** Espera que `fn` falhe (a txn do teste segue usável) e devolve o erro. */
async function recusa(c: Client, fn: () => Promise<unknown>): Promise<Error & { code?: string }> {
  await c.query("SAVEPOINT gv_rc");
  try {
    await fn();
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT gv_rc");
    await c.query("RELEASE SAVEPOINT gv_rc");
    await zeraTravas(c);
    return e as Error;
  }
  await c.query("RELEASE SAVEPOINT gv_rc");
  throw new Error("esperava recusa, mas passou");
}

type Ex = { ok: true; ret: unknown } | { ok: false; code: string; msg: string };
/** Roda `fn` num SAVEPOINT: erro volta ao savepoint e vira dado; sucesso MANTÉM as mudanças. */
async function tenta(c: Client, fn: () => Promise<unknown>): Promise<Ex> {
  await c.query("SAVEPOINT gv_tt");
  try {
    const ret = await fn();
    await c.query("RELEASE SAVEPOINT gv_tt");
    return { ok: true, ret };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT gv_tt");
    await c.query("RELEASE SAVEPOINT gv_tt");
    return { ok: false, code: String(e.code ?? ""), msg: String(e.message ?? "") };
  }
}
const ok = <R = unknown>(r: Ex): R => {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
  return r.ret as R;
};

/**
 * Preparo COMO POSTGRES (sem JWT) num SAVEPOINT. A cópia é compartilhada com outros agentes: deadlock/lock de FORA (40P01/55P03) volta ao savepoint e tenta de novo (até 5×).
 */
async function preparo<R>(c: Client, fn: () => Promise<R>): Promise<R> {
  for (let t = 1; ; t++) {
    await c.query("SAVEPOINT gv_prep");
    let original: any = null;
    try {
      const r = await semJwt(c, async () => {
        try {
          return await fn();
        } catch (e) {
          original = e;
          throw e;
        }
      });
      await c.query("RELEASE SAVEPOINT gv_prep");
      return r;
    } catch (e: any) {
      const err = original ?? e;
      await c.query("ROLLBACK TO SAVEPOINT gv_prep");
      await c.query("RELEASE SAVEPOINT gv_prep");
      if (t < 5 && (err?.code === "40P01" || err?.code === "55P03")) {
        await new Promise((r) => setTimeout(r, 400 * t));
        continue;
      }
      throw err;
    }
  }
}
const idDe = async (c: Client, sql: string, p: any[]) => (await um<{ id: string }>(c, sql, p)).id;
const num = (v: any) => (v === null || v === undefined ? null : Number(v));

// ───────────────────────────────────────────────── fixture: CAD com aviamentos e insumos ─────────────────────────────────────────────────
type Vazio = number | null;
type Opc = {
  a?: [Vazio, Vazio];      // quantidade_separar das 2 linhas do aviamento A (par repetido, numero 1 e 2)
  b?: Vazio;               // a do aviamento B (numero 3)
  x?: Vazio;               // quantidade_enviar do insumo X (consumo 1)
  y?: Vazio;               // a do insumo Y (consumo 1; com "por tamanho" quando yPorTam)
  yPorTam?: boolean;
  cortado?: boolean;       // CAD enviado ao corte
  enviadoCad?: boolean;    // card já enviado à Explosão (modelos.enviado_cad)
  bom?: boolean;           // BOM do card (modelo_aviamentos + modelo_grades) — para o CAD NOVO do envio
  semCad?: boolean;
};
type Fx = {
  modelo: string; cad: string;
  aviA: string; aviB: string; aviC: string; aviANome: string; aviBNome: string;
  etqX: string; etqY: string; etqZ: string; etqXNome: string; etqYNome: string; etqZNome: string;
  linhasA: string[];
};
async function fixture(c: Client, o: Opc = {}): Promise<Fx> {
  const { a = [5, 0], b = 7, x = 100, y = 3, yPorTam = false, cortado = false, enviadoCad = false, bom = false, semCad = false } = o;
  return preparo(c, async () => {
    // o envio exige a loja SEM gate de etapa/requisitos configurados e o kanban automático desligado (como o teste do consumo zero)
    const cfg = await um<{ k: boolean | null; st: string | null; rq: any }>(c, `select kanban_automatico as k, explosao_envio_status as st, explosao_requisitos as rq from public.tenant_config where tenant_id = $1`, [T]);
    if (cfg?.k) await kanbanChaveDesligada(c); // com o kanban automático ligado a etapa do card é derivada e o gate do envio recusa
    if (cfg && (cfg.st !== null || (Array.isArray(cfg.rq) ? cfg.rq.length > 0 : cfg.rq != null && cfg.rq !== "[]"))) {
      await c.query(`update public.tenant_config set explosao_envio_status = null, explosao_requisitos = '[]'::jsonb where tenant_id = $1`, [T]);
    }
    const avis = (await c.query(`select id, codigo_nome from public.aviamentos where tenant_id = $1 order by id limit 2`, [T])).rows;
    const etqs = (await c.query(`select id, nome from public.etiquetas where tenant_id = $1 order by id limit 3`, [T])).rows;
    if (avis.length < 2 || etqs.length < 3) throw new Error("Loja Teste da cópia sem 2 aviamentos/3 insumos");
    const aviC = await idDe(c, `insert into public.aviamentos (tenant_id, codigo_nome) values ($1, 'ITEST-GRAV avi C ' || substr(md5(random()::text), 1, 8)) returning id`, [T]);
    const modelo = await idDe(
      c, `insert into public.modelos (tenant_id, nome, status_desenvolvimento, ordem_criacao_enviada) values ($1, 'ITEST-GRAV card', 'aprovado', true) returning id`, [T]);
    let cad = "";
    const linhasA: string[] = [];
    if (!semCad) {
      cad = await idDe(c, `insert into public.cad (tenant_id, modelo_id) values ($1, $2) returning id`, [T, modelo]);
      const linhaAvi = (avi: string, numero: number, q: Vazio) =>
        idDe(c, `insert into public.cad_aviamentos (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar) values ($1,$2,$3,1,4,$4) returning id`, [cad, avi, numero, q]);
      linhasA.push(await linhaAvi(avis[0].id, 1, a[0]), await linhaAvi(avis[0].id, 2, a[1]));
      await linhaAvi(avis[1].id, 3, b);
      await c.query(
        `insert into public.cad_etiquetas (cad_id, etiqueta_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho) values ($1,$2,1,5,$3,'{}'::jsonb)`, [cad, etqs[0].id, x]);
      await c.query(
        `insert into public.cad_etiquetas (cad_id, etiqueta_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho) values ($1,$2,1,5,$3,$4::jsonb)`,
        [cad, etqs[1].id, y, yPorTam ? JSON.stringify({ "40|M": 3 }) : "{}"]);
      if (cortado) await c.query(`update public.cad set enviado_corte = true, status_corte = 'enviado' where id = $1`, [cad]);
    }
    if (bom || semCad) {
      await c.query(`insert into public.modelo_grades (modelo_id, variante_numero, grades, grade_total) values ($1, 1, '{"M": 10}'::jsonb, 10)`, [modelo]);
      await c.query(`insert into public.modelo_aviamentos (modelo_id, aviamento_id, numero, consumo) values ($1, $2, 1, 2), ($1, $3, 2, 3)`, [modelo, avis[0].id, avis[1].id]);
    }
    if (enviadoCad) await c.query(`update public.modelos set enviado_cad = true where id = $1`, [modelo]); // como postgres sem JWT: a guarda de modelos só barra cliente
    // com o kanban automático desligado o gatilho de regressão devolve o card ao 1º status quando enviado_cad/enviado_corte mudam: volta ao "aprovado" por último, em UPDATE separado
    await c.query(`update public.modelos set status_desenvolvimento = 'aprovado' where id = $1`, [modelo]);
    return {
      modelo, cad, aviA: avis[0].id, aviB: avis[1].id, aviC, aviANome: avis[0].codigo_nome, aviBNome: avis[1].codigo_nome,
      etqX: etqs[0].id, etqY: etqs[1].id, etqZ: etqs[2].id, etqXNome: etqs[0].nome, etqYNome: etqs[1].nome, etqZNome: etqs[2].nome, linhasA,
    } as Fx;
  });
}

const pAvi = (avi: string, numero: number, extra: object = {}) => ({ aviamento_id: avi, numero, consumo: 1, quantidade_enviar: 4, variante_aviamento_id: null, ...extra });
const pEtq = (etq: string, extra: object = {}) => ({ etiqueta_id: etq, cor_id: null, consumo: 1, quantidade_planejada: 5, ...extra });
const sheet = (c: Client, modelo: string, avi: any[], etq: any[]) =>
  c.query(`select public._salvar_cad_completo_core($1::uuid, '[]'::jsonb, '[]'::jsonb, $2::jsonb, $3::jsonb, '{}'::jsonb, null, null) as r`, [modelo, JSON.stringify(avi), JSON.stringify(etq)]);
const enviar = async (c: Client, modelo: string) => {
  const r = await um<{ r: string }>(c, `select public._enviar_modelo_para_cad_core($1::uuid) as r`, [modelo]);
  const cad = await um<{ id: string }>(c, `select id from public.cad where modelo_id = $1`, [modelo]);
  return r.r === cad.id; // o id do CAD novo muda a cada rodada: devolve só "é o CAD do card"
};

/** O retrato COMPARÁVEL de uma rodada (sem ids que mudam a cada INSERT, sem created_at): o que o gravador deixou no banco. */
async function snap(c: Client, modelo: string) {
  const cad = "(select id from public.cad where modelo_id = $1)";
  const q = async (sql: string) => (await c.query(sql, [modelo])).rows;
  return {
    avi: await q(`select aviamento_id, variante_aviamento_id, numero, consumo::text, quantidade_enviar::text, quantidade_separar::text from public.cad_aviamentos where cad_id = ${cad}
                   order by numero, aviamento_id, quantidade_separar nulls first`),
    etq: await q(`select etiqueta_id, cor_id, consumo::text, quantidade_planejada::text, quantidade_enviar::text, enviar_por_tamanho::text from public.cad_etiquetas where cad_id = ${cad}
                   order by etiqueta_id, cor_id nulls first, consumo, quantidade_planejada, quantidade_enviar nulls first, enviar_por_tamanho::text`),
    cad: await q(`select enviado_corte, status_corte, observacoes_molde from public.cad where modelo_id = $1`),
    modelo: await q(`select enviado_cad from public.modelos where id = $1`),
    grades: await q(`select variante_numero, grades_planejadas::text gp, grades_reais::text gr, grade_total_planejada, grade_total_real from public.cad_grades where cad_id = ${cad} order by variante_numero`),
    cq: await q(`select status from public.controle_qualidade where cad_id = ${cad}`),
    aud: await q(`select entidade, acao, tabela, dados::text from public.audit_log where registro_id = $1 order by entidade, acao, dados::text`),
    mov: await q(`select familia, item_id, variante_id, antes::text, depois::text from public.estoque_mov_log where cad_id = ${cad} order by familia, item_id, variante_id nulls first, antes, depois`),
  };
}

/**
 * A/B da regra de ouro: `rodar` roda no texto de ANTES (430000 ainda não aplicada) → retrato A → ROLLBACK TO SAVEPOINT (dados E DDL voltam) → aplica a 430000 (chave desligada) → `rodar` de novo → retrato B.
 * Os dois resultados (retorno ou erro) e os dois retratos têm de ser IGUAIS.
 */
async function ab(c: Client, modelo: string, rodar: () => Promise<unknown>) {
  await c.query("SAVEPOINT gv_ab");
  const ra = await tenta(c, rodar);
  const sa = await snap(c, modelo);
  await c.query("ROLLBACK TO SAVEPOINT gv_ab");
  await c.query("RELEASE SAVEPOINT gv_ab");
  await aplica430(c);
  expect((await um<{ v: boolean }>(c, `select public._explosao_semente_vazia() v`)).v, "a chave tem de estar DESLIGADA").toBe(false);
  const rb = await tenta(c, rodar);
  const sb = await snap(c, modelo);
  return { ra, rb, sa, sb };
}

async function linhas(c: Client, cad: string) {
  const avi = (await c.query(`select aviamento_id, numero, quantidade_enviar q_env, quantidade_separar q from public.cad_aviamentos where cad_id = $1 order by numero`, [cad])).rows
    .map((r: any) => ({ avi: r.aviamento_id as string, numero: Number(r.numero), plan: num(r.q_env), q: num(r.q) }));
  const etq = (await c.query(`select etiqueta_id, consumo, quantidade_planejada qp, quantidade_enviar q, enviar_por_tamanho tam from public.cad_etiquetas where cad_id = $1 order by etiqueta_id, consumo, quantidade_enviar nulls first`, [cad])).rows
    .map((r: any) => ({ etq: r.etiqueta_id as string, consumo: num(r.consumo), qp: num(r.qp), q: num(r.q), tam: r.tam as Record<string, number> }));
  return { avi, etq };
}
const auditoria = async (c: Client, modelo: string, entidade: string) =>
  (await c.query(`select user_id, acao, entidade, tabela, registro_id, dados from public.audit_log where registro_id = $1 and entidade = $2 order by created_at, id`, [modelo, entidade])).rows;

// ======================================================================================================================================
describe.skipIf(!RODA)("430000 explosao_gravadores — ida/volta no harness (txn revertida, cópia local)", () => {
  it("ida: as 5 funções vão ao DEPOIS com o MESMO ACL/atributos; os 3 helpers da 420000 não mudam; idempotente; volta devolve o ANTES (idempotente também)", async () => {
    await withTx(async (c) => {
      await estadoAntes430(c);
      const atributos = async () =>
        (await c.query(
          `select p.oid::regprocedure::text sig, coalesce(p.proacl::text,'') acl, p.prosecdef, p.provolatile, coalesce(p.proconfig::text,'') cfg, p.prorettype::regtype::text ret, p.proowner::regrole::text dono
             from pg_proc p where p.oid = any ($1::regprocedure[]) order by 1`, [CINCO])).rows;
      const antes = await atributos();
      await aplica430(c);
      for (const [sig, m] of Object.entries(R430.MD5)) expect(await md5De(c, sig), sig).toBe(m.depois);
      expect(await atributos()).toEqual(antes); // CREATE OR REPLACE guarda ACL/dono/DEFINER/search_path
      for (const [sig, m] of Object.entries(HELPERS_420)) expect(await md5De(c, sig), sig).toBe(m);
      // idempotente: reaplicar no DEPOIS é no-op
      await aplicarArquivo(c, A430.mig);
      await zeraTravas(c);
      for (const [sig, m] of Object.entries(R430.MD5)) expect(await md5De(c, sig), sig).toBe(m.depois);
      // volta
      await aplicarArquivo(c, A430.down);
      await zeraTravas(c);
      for (const [sig, m] of Object.entries(R430.MD5)) expect(await md5De(c, sig), sig).toBe(m.antes);
      expect(await atributos()).toEqual(antes);
      await aplicarArquivo(c, A430.down); // idempotente
      await zeraTravas(c);
      for (const [sig, m] of Object.entries(R430.MD5)) expect(await md5De(c, sig), sig).toBe(m.antes);
    });
  });

  it("guardas da ida (P0001 lossg430_fn, nada muda): texto estranho; helper da 420000 ausente/diferente; chave LIGADA com função ainda no ANTES", async () => {
    await withTx(async (c) => {
      await estadoAntes430(c);
      // 1) texto estranho numa das 5 (outra frente mexeu)
      const def = (await um<{ d: string }>(c, `select pg_get_functiondef($1::regprocedure) d`, [SIG_SHEET])).d;
      await c.query("SAVEPOINT gv_e1");
      await c.query(def.replace("  IF v_user IS NULL THEN", "  -- alterado por outra frente\n  IF v_user IS NULL THEN"));
      const e1 = await recusa(c, () => aplicarArquivo(c, A430.mig));
      expect(e1.message).toMatch(/lossg430_fn: .*_salvar_cad_completo_core.* com texto inesperado/);
      expect((e1 as any).code).toBe("P0001");
      await c.query("ROLLBACK TO SAVEPOINT gv_e1");
      await c.query("RELEASE SAVEPOINT gv_e1");
      for (const [sig, m] of Object.entries(R430.MD5)) expect(await md5De(c, sig), `${sig} intacta`).toBe(m.antes);

      // 2) sem a 420000 (helper ausente) e com helper de outro texto
      await c.query("SAVEPOINT gv_e2");
      await c.query("DROP FUNCTION public._explosao_foto(uuid)");
      const e2 = await recusa(c, () => aplicarArquivo(c, A430.mig));
      expect(e2.message).toMatch(/lossg430_fn: public\._explosao_foto\(uuid\) nao existe .*aplique a 420000/);
      await c.query("ROLLBACK TO SAVEPOINT gv_e2");
      await c.query("RELEASE SAVEPOINT gv_e2");
      await c.query("SAVEPOINT gv_e3");
      await c.query("CREATE OR REPLACE FUNCTION public._explosao_exige_conferencia(_cad_id uuid) RETURNS void LANGUAGE sql AS $f$ SELECT 1 $f$");
      const e3 = await recusa(c, () => aplicarArquivo(c, A430.mig));
      expect(e3.message).toMatch(/lossg430_fn: public\._explosao_exige_conferencia\(uuid\) com texto diferente do da 420000/);
      await c.query("ROLLBACK TO SAVEPOINT gv_e3");
      await c.query("RELEASE SAVEPOINT gv_e3");

      // 3) chave já LIGADA (a 450000 entrou antes) com alguma função ainda no ANTES
      await comChaveLigada(c, async () => {
        const e4 = await recusa(c, () => aplicarArquivo(c, A430.mig));
        expect(e4.message).toMatch(/lossg430_fn: a chave _explosao_semente_vazia\(\) ja esta LIGADA/);
      });
      for (const [sig, m] of Object.entries(R430.MD5)) expect(await md5De(c, sig), `${sig} intacta`).toBe(m.antes);
      // e com tudo no lugar a ida passa
      await aplica430(c);
      for (const [sig, m] of Object.entries(R430.MD5)) expect(await md5De(c, sig), sig).toBe(m.depois);
    });
  });

  it("guardas do `_down`: texto estranho e chave LIGADA recusam (P0001 lossg430_down, nada muda)", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const e1 = await comChaveLigada(c, () => recusa(c, () => aplicarArquivo(c, A430.down)));
      expect(e1.message).toMatch(/lossg430_down: a chave _explosao_semente_vazia\(\) esta LIGADA/);
      for (const [sig, m] of Object.entries(R430.MD5)) expect(await md5De(c, sig), `${sig} segue no DEPOIS`).toBe(m.depois);
      const def = (await um<{ d: string }>(c, `select pg_get_functiondef($1::regprocedure) d`, [SIG_ENVIAR])).d;
      await c.query("SAVEPOINT gv_d1");
      await c.query(def.replace("  IF v_user IS NULL THEN", "  -- alterado por outra frente\n  IF v_user IS NULL THEN"));
      const e2 = await recusa(c, () => aplicarArquivo(c, A430.down));
      expect(e2.message).toMatch(/lossg430_down: .*_enviar_modelo_para_cad_core.* com texto inesperado/);
      await c.query("ROLLBACK TO SAVEPOINT gv_d1");
      await c.query("RELEASE SAVEPOINT gv_d1");
      await aplicarArquivo(c, A430.down);
      await zeraTravas(c);
      for (const [sig, m] of Object.entries(R430.MD5)) expect(await md5De(c, sig), sig).toBe(m.antes);
    });
  });

  it("`comChaveLigada` liga a chave só dentro do bloco e devolve o texto EXATO (md5 da 420000) — mesmo se o bloco falhar", async () => {
    await withTx(async (c) => {
      await aplica420(c);
      const chave = async () => (await um<{ v: boolean }>(c, `select public._explosao_semente_vazia() v`)).v;
      expect(await chave()).toBe(false);
      await comChaveLigada(c, async () => expect(await chave()).toBe(true));
      expect(await chave()).toBe(false);
      expect(await md5De(c, "public._explosao_semente_vazia()")).toBe(HELPERS_420["public._explosao_semente_vazia()"]);
      await expect(comChaveLigada(c, async () => { throw new Error("falha do bloco"); })).rejects.toThrow("falha do bloco");
      expect(await chave()).toBe(false);
      expect(await md5De(c, "public._explosao_semente_vazia()")).toBe(HELPERS_420["public._explosao_semente_vazia()"]);
    });
  });
});

// ======================================================================================================================================
describe.skipIf(!RODA)("430000 explosao_gravadores — a VOLTA é LIFO (txn revertida, cópia local)", () => {
  it("com a 430000 viva: 420000_down e 420000_down_drop RECUSAM (ela cita os helpers); 430000_down → 420000_down passa; os inversos antigos que pinam as 5 recusam", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      // 1) a 420000_down recusa enquanto outra função citar os 3 auxiliares dela
      const e1 = await recusa(c, () => aplicarArquivo(c, A420.down));
      expect(e1.message).toMatch(/lossg420_down: .*(_explosao_|cita)/);
      expect((e1 as any).code).toBe("P0001");
      const e2 = await recusa(c, async () => {
        await c.query("SELECT set_config($1, 'sim', true)", [R420.dropGuc!]);
        try {
          await aplicarArquivo(c, A420.drop!);
        } finally {
          await c.query("SELECT set_config($1, '', true)", [R420.dropGuc!]);
        }
      });
      expect((e2 as any).code).toBe("P0001");
      // 2) os inversos ANTIGOS que fixam o texto de uma das 5 recusam com a 430000 viva
      // A cópia local NÃO está no estado de produção: estes 2 inversos recusariam aqui MESMO sem a 430000 (por outra função: `_e1_card_gravar_do_plano`, `_salvar_produto_importado_core`). Por isso a prova é a
      // MENSAGEM: a recusa tem de citar o md5 do DEPOIS da 430000 de uma das 5 funções dela (= ela é a causa; no ANTES a mensagem cita outra função).
      const e3 = await recusa(c, () => aplicarArquivo(c, "supabase/rollback/20261231176000_e1_sobra_gravar_down.sql"));
      expect(e3.message).toContain(R430.MD5[SIG_SHEET].depois);
      const e4 = await recusa(c, () => aplicarArquivo(c, "supabase/rollback/20261221150000_fechamento_guarda_preco_comprado_down.sql"));
      expect(e4.message).toMatch(/md5 do vivo divergente/);
      expect(e4.message).toContain(R430.MD5[SIG_REC_OC].depois);
      for (const [sig, m] of Object.entries(R430.MD5)) expect(await md5De(c, sig), `${sig} segue no DEPOIS`).toBe(m.depois);
      // 3) a ordem certa: 430000_down primeiro → a 420000_down passa
      await aplicarArquivo(c, A430.down);
      await zeraTravas(c);
      await desfaz420(c);
      for (const [sig, m] of Object.entries(R420.MD5)) expect(await md5De(c, sig), sig).toBe(m.antes);
      for (const [sig, m] of Object.entries(R430.MD5)) expect(await md5De(c, sig), sig).toBe(m.antes);
    });
  });
});

// ======================================================================================================================================
describe.skipIf(!RODA)("430000 explosao_gravadores — chave DESLIGADA = como hoje (A/B linha a linha, txn revertida)", () => {
  it("Salvar do Sheet: o payload manda — aviamento linha a linha (9 / 4 / sem chave = 0), insumo com enviar/por tamanho; retrato idêntico ao de ANTES", async () => {
    await withTx(async (c) => {
      await estadoAntes430(c);
      const fx = await fixture(c, { a: [5, 0], b: 7, x: 100, y: 3, yPorTam: true });
      await comoUsuario(c);
      const avi = [pAvi(fx.aviA, 1, { quantidade_separar: 9 }), pAvi(fx.aviA, 2, { quantidade_separar: 4 }), pAvi(fx.aviB, 3), pAvi(fx.aviC, 4, { quantidade_separar: 2 })];
      const etq = [pEtq(fx.etqX, { quantidade_enviar: 11, enviar_por_tamanho: { "40|M": 2 } }), pEtq(fx.etqY), pEtq(fx.etqZ, { quantidade_enviar: 6 })];
      const { ra, rb, sa, sb } = await ab(c, fx.modelo, () => sheet(c, fx.modelo, avi, etq).then((r) => r.rows[0].r === fx.cad));
      expect(ra).toEqual({ ok: true, ret: true });
      expect(rb).toEqual(ra);
      expect(sb).toEqual(sa);
      // e o que "como hoje" quer dizer: o que a tela mandou, com 0 no que não veio
      const l = await linhas(c, fx.cad);
      expect(l.avi.map((r) => [r.avi, r.numero, r.q])).toEqual([[fx.aviA, 1, 9], [fx.aviA, 2, 4], [fx.aviB, 3, 0], [fx.aviC, 4, 2]]);
      expect(l.etq.find((r) => r.etq === fx.etqX)).toMatchObject({ q: 11, tam: { "40|M": 2 } });
      expect(l.etq.find((r) => r.etq === fx.etqY)).toMatchObject({ q: 0, tam: {} });
      expect(l.etq.find((r) => r.etq === fx.etqZ)).toMatchObject({ q: 6 });
      // a Auditoria do Salvar continua igual (esta frente não a muda com a chave desligada)
      expect(sb.aud).toEqual(sa.aud);
    });
  });

  it("Salvar do Sheet com CAD já ENVIADO ao corte: mesma regra (o que a tela manda), mesmo retrato e mesmo estoque_mov_log", async () => {
    await withTx(async (c) => {
      await estadoAntes430(c);
      const fx = await fixture(c, { cortado: true });
      await comoUsuario(c);
      const avi = [pAvi(fx.aviA, 1, { quantidade_separar: 8 }), pAvi(fx.aviA, 2, { quantidade_separar: 0 }), pAvi(fx.aviB, 3, { quantidade_separar: 1 })];
      const etq = [pEtq(fx.etqX, { quantidade_enviar: 50 }), pEtq(fx.etqY, { quantidade_enviar: 7 })];
      const { ra, rb, sa, sb } = await ab(c, fx.modelo, () => sheet(c, fx.modelo, avi, etq).then((r) => r.rows[0].r === fx.cad));
      expect(ra.ok, JSON.stringify(ra)).toBe(true);
      expect(rb).toEqual(ra);
      expect(sb).toEqual(sa);
      expect(sb.mov.length, "o CAD cortado gera linhas no estoque_mov_log").toBeGreaterThan(0);
    });
  });

  it("Enviar à Explosão: CAD NOVO (planejada = separar = ROUND(consumo × grade, 4)) e CAD que JÁ existe (nada esvazia) — retrato idêntico ao de ANTES", async () => {
    await withTx(async (c) => {
      await estadoAntes430(c);
      await comoUsuario(c);
      // CAD novo
      const novo = await fixture(c, { semCad: true });
      await comoUsuario(c);
      const n = await ab(c, novo.modelo, () => enviar(c, novo.modelo));
      expect(n.ra).toEqual({ ok: true, ret: true });
      expect(n.rb).toEqual(n.ra);
      expect(n.sb).toEqual(n.sa);
      const cadNovo = (await um<{ id: string }>(c, `select id from public.cad where modelo_id = $1`, [novo.modelo])).id;
      const ln = await linhas(c, cadNovo);
      expect(ln.avi.map((r) => [r.avi, r.plan, r.q])).toEqual([[novo.aviA, 20, 20], [novo.aviB, 30, 30]]); // 2 × 10 e 3 × 10: desligada = a planejada vira "a separar" (como hoje)
      expect(n.sb.modelo).toEqual([{ enviado_cad: true }]);
      // CAD que já existe (card ainda não enviado): nada é esvaziado
      const existe = await fixture(c, { a: [5, 0], b: 7, x: 100, y: 0, yPorTam: true });
      await comoUsuario(c);
      const e = await ab(c, existe.modelo, () => enviar(c, existe.modelo));
      expect(e.ra).toEqual({ ok: true, ret: true });
      expect(e.rb).toEqual(e.ra);
      expect(e.sb).toEqual(e.sa);
      const le = await linhas(c, existe.cad);
      expect(le.avi.map((r) => r.q)).toEqual([5, 0, 7]);
      expect(le.etq.find((r) => r.etq === existe.etqY)).toMatchObject({ q: 0, tam: { "40|M": 3 } });
      expect(e.sb.aud).toEqual(e.sa.aud);
    });
  });

  it("Envio repetido e CAD cortado, chave desligada: nada muda (retrato idêntico)", async () => {
    await withTx(async (c) => {
      await estadoAntes430(c);
      const f1 = await fixture(c, { enviadoCad: true });
      const f2 = await fixture(c, { cortado: true });
      await comoUsuario(c);
      for (const f of [f1, f2]) {
        const r = await ab(c, f.modelo, () => enviar(c, f.modelo));
        expect(r.ra).toEqual({ ok: true, ret: true });
        expect(r.rb).toEqual(r.ra);
        expect(r.sb).toEqual(r.sa);
        expect((await linhas(c, f.cad)).avi.map((x) => x.q)).toEqual([5, 0, 7]);
      }
    });
  });
});

// ──────────────────────────────── comprado: produto acabado / importado com BOM de insumos e CAD já conferido ────────────────────────────────
type Comprado = { tipo: "pa" | "imp"; modelo: string; produto: string; oc: string; item: string; cad: string | null; empresa: string | null };
const ETAPA_IMP = JSON.stringify([{ ordem: 0, rotulo: "Merc", base: "mercadoria", percentual: 100, cotacao: 1 }]);
/**
 * Produto comprado (revenda ou importado) com 1 pedido de 10 peças, BOM com insumos e — se `cad` — CAD já com a conferência: X em 2 linhas (consumo 2: 30 e "por tamanho" {40|M:4}; consumo 3: 0),
 * Y (12; vai SAIR do BOM) — o BOM novo tem X (consumo 2 e 3) e Z (novo).
 */
async function comprado(c: Client, tipo: "pa" | "imp", fx: Fx, o: { cad: boolean }): Promise<Comprado> {
  return preparo(c, async () => {
    const modelo = fx.modelo;
    await c.query(`update public.modelos set origem = $2 where id = $1`, [modelo, tipo === "pa" ? "revenda" : "importado"]);
    let produto: string;
    let oc: string;
    let item: string;
    let empresa: string | null = null;
    if (tipo === "pa") {
      empresa = await idDe(c, `insert into public.empresas (tenant_id, nome_fantasia) values ($1, 'ITEST-GRAV forn') returning id`, [T]);
      produto = await idDe(
        c,
        `insert into public.produtos_acabados (tenant_id, nome, modelo_id, empresa_id, valor_unitario, desconto_pct, markup_varejo, markup_atacado, qtd_total, grade_proporcao)
         values ($1, 'ITEST-GRAV pa', $2, $3, 100, 0, 2, 1.5, 10, '{"M":1}'::jsonb) returning id`, [T, modelo, empresa]);
      await c.query(`insert into public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, peso, qtd) values ($1, $2, 1, 1, 10)`, [T, produto]);
      oc = await idDe(c, `insert into public.ocs_p_acabado (tenant_id, numero, empresa_id) values ($1, 'GRAV-OC-' || substr(md5(random()::text),1,6), $2) returning id`, [T, empresa]);
      item = await idDe(
        c,
        `insert into public.ocs_p_acabado_itens (tenant_id, oc_id, ordem, produto_acabado_id, nome_produto, qtd_total, valor_unitario, desconto_pct, grade_detalhe)
         values ($1, $2, 1, $3, 'ITEST-GRAV item', 10, 100, 0, $4::jsonb) returning id`, [T, oc, produto, JSON.stringify({ "1": { M: { pedida: 10 } } })]);
    } else {
      produto = await idDe(
        c,
        `insert into public.produtos_importados (tenant_id, nome, modelo_id, valor_unitario_m1, cotacao_ref, cotacao_final, peso_kg, transporte_m2, desconto_pct, qtd_total, markup_varejo, markup_atacado)
         values ($1, 'ITEST-GRAV imp', $2, 10, 1, 1, 0, 0, 0, 10, 2, 1.5) returning id`, [T, modelo]);
      await c.query(`insert into public.produto_importado_etapas (tenant_id, produto_importado_id, ordem, rotulo, base, percentual, cotacao) values ($1, $2, 0, 'Merc', 'mercadoria', 100, 1)`, [T, produto]);
      await c.query(`insert into public.produto_importado_variantes (tenant_id, produto_importado_id, ordem, peso, qtd) values ($1, $2, 1, 1, 10)`, [T, produto]);
      oc = await idDe(c, `insert into public.ocs_importado (tenant_id, numero) values ($1, 'GRAV-IMP-' || substr(md5(random()::text),1,6)) returning id`, [T]);
      item = await idDe(
        c,
        `insert into public.ocs_importado_itens (tenant_id, oc_id, ordem, produto_importado_id, nome_produto, qtd_total, valor_unitario_m1, desconto_pct, grade_detalhe)
         values ($1, $2, 1, $3, 'ITEST-GRAV item imp', 10, 10, 0, $4::jsonb) returning id`, [T, oc, produto, JSON.stringify({ "1": { M: { pedida: 10 } } })]);
    }
    // BOM de insumos do card: X (consumo 2, numero 1), X (consumo 3, numero 2) — par repetido —, Z (novo)
    await c.query(
      `insert into public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, cor_id, numero, consumo) values ($1,$2,$3,null,1,2), ($1,$2,$3,null,2,3), ($1,$2,$4,null,3,1)`,
      [T, modelo, fx.etqX, fx.etqZ]);
    let cad: string | null = null;
    if (o.cad) {
      cad = fx.cad; // o CAD da fixture (já tem aviamentos); troca os insumos pela conferência do cenário
      await c.query(`delete from public.cad_etiquetas where cad_id = $1`, [cad]);
      await c.query(
        `insert into public.cad_etiquetas (cad_id, etiqueta_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho) values
           ($1,$2,2,99,30,'{"40|M":4}'::jsonb), ($1,$2,3,99,0,'{}'::jsonb), ($1,$3,1,5,12,'{}'::jsonb)`, [cad, fx.etqX, fx.etqY]);
    }
    return { tipo, modelo, produto, oc, item, cad, empresa };
  });
}
/** O `grade_detalhe` do item: 1 variante, tamanho M, pedida 10, recebida `rec`, defeito `def` (Grade Real = rec − def). */
const gradeRec = (rec: number, def: number) => ({ "1": { M: { pedida: 10, recebida: rec, defeito: def } } });
function receber(c: Client, cp: Comprado, rec: number, def: number) {
  if (cp.tipo === "pa") {
    const itens = [{ id: cp.item, produto_acabado_id: cp.produto, nome_produto: "ITEST-GRAV item", qtd_total: 10, valor_unitario: 100, desconto_pct: 0, grade_detalhe: gradeRec(rec, def) }];
    return c.query(`select public._receber_item_oc_p_acabado_core($1::uuid, $2::uuid, '{}'::jsonb, $3::jsonb, null) as r`, [cp.oc, cp.item, JSON.stringify(itens)]);
  }
  const itens = [{ id: cp.item, produto_importado_id: cp.produto, nome_produto: "ITEST-GRAV item imp", qtd_total: 10, valor_unitario_m1: 10, desconto_pct: 0, grade_detalhe: gradeRec(rec, def) }];
  return c.query(`select public._receber_item_oc_importado_core($1::uuid, $2::uuid, '{}'::jsonb, $3::jsonb, $4::jsonb, null) as r`, [cp.oc, cp.item, JSON.stringify(itens), ETAPA_IMP]);
}

describe.skipIf(!RODA)("430000 explosao_gravadores — recebimento do comprado, chave DESLIGADA = como hoje (A/B)", () => {
  for (const tipo of ["pa", "imp"] as const) {
    it(`${tipo === "pa" ? "produto acabado" : "importado"}: 1º recebimento (CAD novo) e recebimento repetido sobre CAD conferido — retrato idêntico ao de ANTES; "a enviar" = planejada (como hoje)`, async () => {
      await withTx(async (c) => {
        await estadoAntes430(c);
        const f1 = await fixture(c, { semCad: true });
        const cp1 = await comprado(c, tipo, f1, { cad: false });
        const f2 = await fixture(c, { a: [5, 0], b: 7, x: 100, y: 3 });
        const cp2 = await comprado(c, tipo, f2, { cad: true });
        await comoUsuario(c);
        for (const cp of [cp1, cp2]) {
          const r = await ab(c, cp.modelo, () => receber(c, cp, 8, 1).then((x) => x.rows[0].r !== undefined));
          expect(r.ra, `${tipo} A: ${JSON.stringify(r.ra)}`).toEqual({ ok: true, ret: true });
          expect(r.rb).toEqual(r.ra);
          expect(r.sb).toEqual(r.sa);
          expect(r.sb.etq.length, "o BOM tem 3 linhas de insumo").toBe(3);
        }
        // "como hoje": a "a enviar" nasce IGUAL à planejada = round(consumo × peças reais, 2) (7 peças)
        const cadId = (await um<{ id: string }>(c, `select id from public.cad where modelo_id = $1`, [cp1.modelo])).id;
        const l = await linhas(c, cadId);
        expect(l.etq.map((r) => [r.consumo, r.qp, r.q]).sort()).toEqual([[1, 7, 7], [2, 14, 14], [3, 21, 21]].sort());
      });
    });
  }

  it("`_receber_oc_p_acabado_core` é código MORTO (a 1ª linha do corpo é raise versao_antiga): o MESMO erro antes e depois, e a função recebeu o texto novo", async () => {
    await withTx(async (c) => {
      await estadoAntes430(c);
      await comoUsuario(c);
      const rodar = () => c.query(`select public._receber_oc_p_acabado_core('00000000-0000-4000-8000-0000000000aa'::uuid, '{}'::jsonb, '[]'::jsonb)`);
      await c.query("SAVEPOINT gv_ab");
      const ra = await tenta(c, rodar);
      await c.query("ROLLBACK TO SAVEPOINT gv_ab");
      await c.query("RELEASE SAVEPOINT gv_ab");
      await aplica430(c);
      const rb = await tenta(c, rodar);
      expect(ra).toEqual({ ok: false, code: "P0001", msg: "versao_antiga: recarregue a pagina" });
      expect(rb).toEqual(ra);
      expect(await md5De(c, SIG_REC_OC)).toBe(R430.MD5[SIG_REC_OC].depois);
    });
  });
});

// ======================================================================================================================================
describe.skipIf(!RODA)("430000 explosao_gravadores — chave LIGADA (txn revertida, cópia local)", () => {
  // ═════════════════════════════════════════ R3 / R4 · o card CHEGA vazio ═════════════════════════════════════════
  it("CAD NOVO: nasce com a planejada (ROUND(consumo × grade, 4)) e \"a separar\" VAZIO (NULL); o card fica enviado à Explosão", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c, { semCad: true });
      await comoUsuario(c);
      await comChaveLigada(c, async () => {
        expect(await enviar(c, fx.modelo)).toBe(true);
      });
      const cad = (await um<{ id: string }>(c, `select id from public.cad where modelo_id = $1`, [fx.modelo])).id;
      const l = await linhas(c, cad);
      expect(l.avi.map((r) => [r.avi, r.plan, r.q])).toEqual([[fx.aviA, 20, null], [fx.aviB, 30, null]]); // planejada 2×10 e 3×10; "a separar" vazio
      expect((await um<{ e: boolean }>(c, `select enviado_cad e from public.modelos where id = $1`, [fx.modelo])).e).toBe(true);
      expect(await auditoria(c, fx.modelo, "Explosão")).toHaveLength(0); // CAD novo: não havia conferência para esvaziar
    });
  });

  it("CAD que JÁ existe, card ainda não enviado e CAD não cortado: as 2 colunas e o \"por tamanho\" ficam VAZIOS, as planejadas intactas, e o que tinha número (inclusive 0) vai para a Auditoria com o autor", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c, { a: [5, 0], b: 7, x: 100, y: 0, yPorTam: true });
      await comoUsuario(c);
      await comChaveLigada(c, async () => {
        expect(await enviar(c, fx.modelo)).toBe(true);
      });
      const l = await linhas(c, fx.cad);
      expect(l.avi.map((r) => [r.numero, r.plan, r.q])).toEqual([[1, 4, null], [2, 4, null], [3, 4, null]]); // planejada (quantidade_enviar) intacta; "a separar" vazio
      expect(l.etq.map((r) => [r.etq, r.qp, r.q, r.tam]).sort()).toEqual(
        [[fx.etqX, 5, null, {}], [fx.etqY, 5, null, {}]].sort(), // o 0 do insumo Y e o "por tamanho" dele também voltam a vazio
      );
      expect((await um<{ e: boolean }>(c, `select enviado_cad e from public.modelos where id = $1`, [fx.modelo])).e).toBe(true);
      const ev = await auditoria(c, fx.modelo, "Explosão");
      expect(ev, JSON.stringify(ev)).toHaveLength(1);
      expect(ev[0]).toMatchObject({ user_id: USER_TESTE, acao: "editar", entidade: "Explosão", tabela: "cad", registro_id: fx.modelo });
      expect(ev[0].dados, JSON.stringify(ev)).toEqual({
        [`${fx.aviANome} · Sem variante — a separar`]: { de: 5, para: null },
        [`${fx.aviBNome} · Sem variante — a separar`]: { de: 7, para: null },
        [`${fx.etqXNome} — a enviar`]: { de: 100, para: null },
        [`${fx.etqYNome} — a enviar`]: { de: 0, para: null },
      });
    });
  });

  it("a chave LIGADA na MESMA conexão vale na hora (plano em cache da função IMMUTABLE é refeito): 1º envio com a chave desligada semeia número; depois de ligar, o envio seguinte chega vazio; ao desligar, volta a semear", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const f1 = await fixture(c, { semCad: true });
      const f2 = await fixture(c, { semCad: true });
      const f3 = await fixture(c, { semCad: true });
      await comoUsuario(c);
      const q = async (f: Fx) => {
        const cad = (await um<{ id: string }>(c, `select id from public.cad where modelo_id = $1`, [f.modelo])).id;
        return (await linhas(c, cad)).avi.map((r) => r.q);
      };
      expect(await enviar(c, f1.modelo)).toBe(true);               // desligada: o plano da chave entra no cache da conexão
      expect(await q(f1)).toEqual([20, 30]);
      await comChaveLigada(c, async () => {
        expect(await enviar(c, f2.modelo)).toBe(true);             // ligada na MESMA conexão: vale já
        expect(await q(f2)).toEqual([null, null]);
      });
      expect(await enviar(c, f3.modelo)).toBe(true);               // desligada de novo: volta a semear
      expect(await q(f3)).toEqual([20, 30]);
    });
  });

  it("envio REPETIDO (enviado_cad já true) e CAD já CORTADO: nada muda e nenhuma Auditoria nova", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const f1 = await fixture(c, { enviadoCad: true });
      const f2 = await fixture(c, { cortado: true });
      await comoUsuario(c);
      for (const f of [f1, f2]) {
        const antes = await snap(c, f.modelo);
        await comChaveLigada(c, async () => {
          expect(await enviar(c, f.modelo)).toBe(true);
        });
        const depois = await snap(c, f.modelo);
        expect({ ...depois, modelo: undefined, aud: undefined }).toEqual({ ...antes, modelo: undefined, aud: undefined }); // o enviado_cad do cortado vira true (e o histórico do card, de propósito, ganha as linhas do envio): o resto é o mesmo; a Auditoria da Explosão é conferida abaixo
        expect(depois.avi).toEqual(antes.avi);
        expect(depois.etq).toEqual(antes.etq);
        expect(await auditoria(c, f.modelo, "Explosão")).toHaveLength(0);
        expect((await linhas(c, f.cad)).avi.map((x) => x.q)).toEqual([5, 0, 7]);
      }
    });
  });

  it("P1 = A: o card que VOLTA ao Desenvolvimento (enviado_cad false) e é reenviado chega vazio de novo; o que foi digitado no meio fica na Auditoria", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c, { a: [5, 0], b: 7, x: 100, y: 3 });
      await comoUsuario(c);
      await comChaveLigada(c, async () => {
        expect(await enviar(c, fx.modelo)).toBe(true);
        expect((await linhas(c, fx.cad)).avi.map((x) => x.q)).toEqual([null, null, null]);
        // a pessoa confere na Explosão (números novos) e depois o card volta ao Desenvolvimento (como a RPC faz: enviado_cad = false)
        await preparo(c, async () => {
          await c.query(`update public.cad_aviamentos set quantidade_separar = 9 where cad_id = $1 and numero = 1`, [fx.cad]);
          await c.query(`update public.cad_aviamentos set quantidade_separar = 0 where cad_id = $1 and numero <> 1`, [fx.cad]);
          await c.query(`update public.cad_etiquetas set quantidade_enviar = 60 where cad_id = $1 and etiqueta_id = $2`, [fx.cad, fx.etqX]);
          await c.query(`update public.modelos set enviado_cad = false where id = $1`, [fx.modelo]);
          await c.query(`update public.modelos set status_desenvolvimento = 'aprovado' where id = $1`, [fx.modelo]); // o gatilho de regressão mexe no status quando enviado_cad muda
        });
        await comoUsuario(c);
        expect(await enviar(c, fx.modelo)).toBe(true);
      });
      const l = await linhas(c, fx.cad);
      expect(l.avi.map((x) => x.q)).toEqual([null, null, null]);
      expect(l.etq.map((x) => x.q)).toEqual([null, null]);
      const ev = await auditoria(c, fx.modelo, "Explosão");
      expect(ev).toHaveLength(2); // 1º envio (o que tinha antes) + reenvio (o que foi digitado depois)
      expect(ev.some((e) => isDeepStrictEqual(e.dados, {
        [`${fx.aviANome} · Sem variante — a separar`]: { de: 9, para: null },
        [`${fx.aviBNome} · Sem variante — a separar`]: { de: 0, para: null },
        [`${fx.etqXNome} — a enviar`]: { de: 60, para: null },
      })), JSON.stringify(ev)).toBe(true);
    });
  });

  // ═════════════════════════════════════════ R5 · Salvar do Sheet ═════════════════════════════════════════
  it("Sheet: a conferência por par/grupo VOLTA (A=12/0, B vazio, X=0, Y=80 com por tamanho); aviamento novo e insumo novo = vazio; planejadas = payload; o que saiu (Y) vai ao diff da Auditoria do CAD", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c, { a: [12, 0], b: null, x: 0, y: 80, yPorTam: true });
      await comoUsuario(c);
      // a tela manda "sementes" diferentes na conferência (99/55/77…): TODAS ignoradas; Y não vem (saiu do BOM); C e Z são novos
      const avi = [
        pAvi(fx.aviA, 1, { quantidade_separar: 99, quantidade_enviar: 31 }), pAvi(fx.aviA, 2, { quantidade_separar: 99, quantidade_enviar: 32 }),
        pAvi(fx.aviB, 3, { quantidade_separar: 55, quantidade_enviar: 33 }), pAvi(fx.aviC, 4, { quantidade_separar: 7, quantidade_enviar: 34 }),
      ];
      const etq = [pEtq(fx.etqX, { quantidade_enviar: 77, quantidade_planejada: 9, enviar_por_tamanho: { "40|M": 1 } }), pEtq(fx.etqZ, { quantidade_enviar: 5, quantidade_planejada: 6 })];
      // 1º um Salvar com a chave DESLIGADA (planos em cache) e só depois liga: a chave é lida a cada chamada
      ok(await tenta(c, () => sheet(c, fx.modelo, avi, etq)));
      expect((await linhas(c, fx.cad)).avi.map((r) => r.q), "desligada = o que a tela manda").toEqual([99, 99, 55, 7]);
      await preparo(c, async () => {
        await c.query(`delete from public.cad_aviamentos where cad_id = $1`, [fx.cad]);
        await c.query(`delete from public.cad_etiquetas where cad_id = $1`, [fx.cad]);
        await c.query(`insert into public.cad_aviamentos (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar) values ($1,$2,1,1,4,12),($1,$2,2,1,4,0),($1,$3,3,1,4,null)`, [fx.cad, fx.aviA, fx.aviB]);
        await c.query(`insert into public.cad_etiquetas (cad_id, etiqueta_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho) values ($1,$2,1,5,0,'{}'::jsonb),($1,$3,1,5,80,'{"40|M":3}'::jsonb)`, [fx.cad, fx.etqX, fx.etqY]);
        await c.query(`delete from public.audit_log where registro_id = $1`, [fx.modelo]);
      });
      await comoUsuario(c);
      await comChaveLigada(c, async () => {
        ok(await tenta(c, () => sheet(c, fx.modelo, avi, etq)));
      });
      const l = await linhas(c, fx.cad);
      expect(l.avi.map((r) => [r.avi, r.numero, r.plan, r.q])).toEqual([
        [fx.aviA, 1, 31, 12], [fx.aviA, 2, 32, 0], // grupo A: a soma na 1ª linha, 0 nas demais; planejada do payload
        [fx.aviB, 3, 33, null],                    // grupo B vazio continua vazio (a tela mandou 55)
        [fx.aviC, 4, 34, null],                    // aviamento novo: vazio (a tela mandou 7)
      ]);
      const x = l.etq.find((r) => r.etq === fx.etqX)!;
      const z = l.etq.find((r) => r.etq === fx.etqZ)!;
      expect(x).toMatchObject({ qp: 9, q: 0, tam: {} }); // 0 = "conferi e não vai" preservado; a tela mandou 77
      expect(z).toMatchObject({ qp: 6, q: null, tam: {} }); // insumo novo: vazio
      expect(l.etq.some((r) => r.etq === fx.etqY), "Y saiu").toBe(false);
      const ev = await auditoria(c, fx.modelo, "CAD");
      expect(ev, JSON.stringify(ev)).toHaveLength(1);
      expect(ev[0].dados).toEqual({ [`${fx.etqYNome} — a enviar`]: { de: 80, para: null } }); // só o que sumiu; o que voltou igual não aparece
      expect(ev[0]).toMatchObject({ user_id: USER_TESTE, acao: "editar", tabela: "cad", registro_id: fx.modelo });
    });
  });

  it("Sheet: o \"por tamanho\" do insumo é preservado junto com a quantidade; aviamento que SAIU com número vai ao diff", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c, { a: [5, 0], b: 7, x: 100, y: 80, yPorTam: true });
      await comoUsuario(c);
      const avi = [pAvi(fx.aviA, 1), pAvi(fx.aviA, 2)]; // B saiu
      const etq = [pEtq(fx.etqX), pEtq(fx.etqY, { enviar_por_tamanho: { "42|G": 9 } })];
      await comChaveLigada(c, async () => {
        ok(await tenta(c, () => sheet(c, fx.modelo, avi, etq)));
      });
      const l = await linhas(c, fx.cad);
      expect(l.avi.map((r) => [r.avi, r.q])).toEqual([[fx.aviA, 5], [fx.aviA, 0]]);
      expect(l.etq.find((r) => r.etq === fx.etqY)).toMatchObject({ q: 80, tam: { "40|M": 3 } }); // a tela mandou {"42|G":9}: ignorado
      const ev = await auditoria(c, fx.modelo, "CAD");
      expect(ev).toHaveLength(1);
      expect(ev[0].dados).toEqual({ [`${fx.aviBNome} · Sem variante — a separar`]: { de: 7, para: null } });
    });
  });

  it("Sheet: par REPETIDO de insumo com valores diferentes — o multiconjunto se mantém em 3 Salvar seguidos (a ordem não importa, nenhum valor se perde nem se duplica)", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c);
      await preparo(c, async () => {
        await c.query(`delete from public.cad_etiquetas where cad_id = $1`, [fx.cad]);
        await c.query(
          `insert into public.cad_etiquetas (cad_id, etiqueta_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho) values
             ($1,$2,1,5,10,'{"40|M":1}'::jsonb), ($1,$2,1,5,20,'{}'::jsonb), ($1,$2,2,5,null,'{}'::jsonb)`, [fx.cad, fx.etqX]);
      });
      await comoUsuario(c);
      const etq = [pEtq(fx.etqX, { consumo: 1, quantidade_enviar: 500 }), pEtq(fx.etqX, { consumo: 1, quantidade_enviar: 600 }), pEtq(fx.etqX, { consumo: 2, quantidade_enviar: 700 })];
      await comChaveLigada(c, async () => {
        for (let i = 0; i < 3; i++) {
          ok(await tenta(c, () => sheet(c, fx.modelo, [], etq)));
          const l = (await linhas(c, fx.cad)).etq;
          expect(l.map((r) => [r.consumo, r.q]).sort(), `rodada ${i + 1}`).toEqual([[1, 10], [1, 20], [2, null]].sort());
          expect(l.find((r) => r.q === 10)!.tam).toEqual({ "40|M": 1 });
        }
      });
    });
  });

  it("Sheet em CAD já ENVIADO ao corte: a Σ de \"a separar\" por aviamento e de \"a enviar\" por insumo é a MESMA antes e depois (a baixa do estoque não muda), e o estoque_mov_log líquido é 0 por item", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c, { a: [12, 0], b: 7, x: 40, y: 80, cortado: true });
      await comoUsuario(c);
      const somas = async () => ({
        avi: (await c.query(`select aviamento_id::text k, coalesce(sum(quantidade_separar),0)::float8 v from public.cad_aviamentos where cad_id = $1 group by 1 order by 1`, [fx.cad])).rows,
        etq: (await c.query(`select etiqueta_id::text k, coalesce(sum(quantidade_enviar),0)::float8 v from public.cad_etiquetas where cad_id = $1 group by 1 order by 1`, [fx.cad])).rows,
      });
      const antes = await somas();
      const movAntes = (await um<{ n: string }>(c, `select count(*)::text n from public.estoque_mov_log where cad_id = $1`, [fx.cad])).n;
      const avi = [pAvi(fx.aviA, 1, { quantidade_separar: 1 }), pAvi(fx.aviA, 2, { quantidade_separar: 1 }), pAvi(fx.aviB, 3, { quantidade_separar: 999 })];
      const etq = [pEtq(fx.etqX, { quantidade_enviar: 999 }), pEtq(fx.etqY, { quantidade_enviar: 999 })];
      await comChaveLigada(c, async () => {
        ok(await tenta(c, () => sheet(c, fx.modelo, avi, etq)));
      });
      expect(await somas()).toEqual(antes);
      // o log do estoque ganha linhas (o DELETE + INSERT do Salvar), mas cada item fecha em 0: nada saiu nem entrou
      const mov = (await c.query(
        `select familia, item_id::text, coalesce(variante_id::text,'') var, sum(depois - antes)::float8 liq from public.estoque_mov_log where cad_id = $1 group by 1,2,3`, [fx.cad])).rows;
      expect(Number(movAntes)).toBeGreaterThanOrEqual(0);
      for (const m of mov) expect(m.liq, JSON.stringify(m)).toBe(0);
    });
  });

  // ═════════════════════════════════════════ R5 · recebimento do comprado ═════════════════════════════════════════
  for (const tipo of ["pa", "imp"] as const) {
    it(`${tipo === "pa" ? "produto acabado" : "importado"}: o "a enviar" do par VOLTA (30 com "por tamanho", 0), insumo novo = vazio, a planejada é recalculada; receber de novo com outra quantidade não mexe na conferência; o que saiu (Y) vai à Auditoria`, async () => {
      await withTx(async (c) => {
        await aplica430(c);
        const fx = await fixture(c, { a: [5, 0], b: 7 });
        const cp = await comprado(c, tipo, fx, { cad: true });
        await comoUsuario(c);
        await preparo(c, async () => c.query(`delete from public.audit_log where registro_id = $1`, [fx.modelo]));
        await comoUsuario(c);
        await comChaveLigada(c, async () => {
          ok(await tenta(c, () => receber(c, cp, 8, 1))); // 7 peças reais
        });
        let l = await linhas(c, fx.cad);
        expect(l.etq.map((r) => [r.etq === fx.etqX ? "X" : r.etq === fx.etqZ ? "Z" : "?", r.consumo, r.qp, r.q]).sort()).toEqual(
          [["X", 2, 14, 30], ["X", 3, 21, 0], ["Z", 1, 7, null]].sort(), // planejada = round(consumo × 7, 2); conferência preservada por par; Z (novo) vazio
        );
        expect(l.etq.find((r) => r.etq === fx.etqX && r.consumo === 2)!.tam).toEqual({ "40|M": 4 }); // o "por tamanho" volta junto (hoje o recebimento o apagava)
        expect(l.etq.some((r) => r.etq === fx.etqY), "Y saiu do BOM").toBe(false);
        const ev = await auditoria(c, fx.modelo, "Explosão");
        expect(ev, JSON.stringify(ev)).toHaveLength(1);
        expect(ev[0].dados).toEqual({ [`${fx.etqYNome} — a enviar`]: { de: 12, para: null } });
        expect(ev[0]).toMatchObject({ user_id: USER_TESTE, acao: "editar", tabela: "cad", registro_id: fx.modelo });

        // receber de novo, com OUTRA quantidade: a planejada acompanha (10 peças), a conferência continua a mesma, sem Auditoria nova
        await comChaveLigada(c, async () => {
          ok(await tenta(c, () => receber(c, cp, 10, 0)));
        });
        l = await linhas(c, fx.cad);
        expect(l.etq.map((r) => [r.etq === fx.etqX ? "X" : "Z", r.consumo, r.qp, r.q]).sort()).toEqual([["X", 2, 20, 30], ["X", 3, 30, 0], ["Z", 1, 10, null]].sort());
        expect(await auditoria(c, fx.modelo, "Explosão")).toHaveLength(1);
      });
    });

    it(`${tipo === "pa" ? "produto acabado" : "importado"}: 1º recebimento (CAD novo, nada conferido) — "a enviar" vazio e planejada calculada`, async () => {
      await withTx(async (c) => {
        await aplica430(c);
        const fx = await fixture(c, { semCad: true });
        const cp = await comprado(c, tipo, fx, { cad: false });
        await comoUsuario(c);
        await comChaveLigada(c, async () => {
          ok(await tenta(c, () => receber(c, cp, 8, 1)));
        });
        const cad = (await um<{ id: string }>(c, `select id from public.cad where modelo_id = $1`, [fx.modelo])).id;
        const l = await linhas(c, cad);
        expect(l.etq.map((r) => [r.consumo, r.qp, r.q, r.tam]).sort()).toEqual([[1, 7, null, {}], [2, 14, null, {}], [3, 21, null, {}]].sort());
        expect(await auditoria(c, fx.modelo, "Explosão")).toHaveLength(0); // não havia conferência para perder
      });
    });
  }
});

// ======================================================================================================================================
// 450000 explosao_semente_vazia_liga (Task 17; spec 12.8) — o 2º TEMPO do deploy: DEPOIS do site, `_explosao_semente_vazia()` passa de `SELECT false` para `SELECT true` (uma função só).
//   • guarda `lossg450_dep`: a frente toda viva (420000: 4 funções + 2 helpers por md5; 430000: as 5 funções CITAM a chave; 440000: `_estoque_aviamento_core` com a baixa só do informado) — senão recusa dizendo QUAL migration aplicar;
//   • `_down` volta `SELECT false` SEM apagar dado e avisa por NOTICE quantas linhas NULL ficam; a volta é LIFO (450000_down ANTES de qualquer _down da 420000/430000/440000, que recusam com a chave ligada);
//   • ponta a ponta: banco (1º tempo, chave desligada) → site (fmt 2) → chave: card novo chega vazio, o envio bloqueia, conferido envia e a baixa é só o digitado; a aba velha é recusada/inofensiva.
// Os md5 vêm de LOSSG_REG (nada digitado aqui). Tudo em BEGIN…ROLLBACK, SÓ na cópia local; a 400000 (que trava `tenant_config`) só entra no teste "ordem completa".
// ======================================================================================================================================
const A440 = LOSSG_ARQUIVOS["440000"];
const R440 = LOSSG_REG["440000"]!;
const A450 = LOSSG_ARQUIVOS["450000"];
const R450 = LOSSG_REG["450000"]!;
const SIG_CHAVE = "public._explosao_semente_vazia()";
const SIG_CORE_AVI = "public._estoque_aviamento_core(uuid)";
const CHAVE_DESLIGADA = R450.MD5[SIG_CHAVE].antes!;
const CHAVE_LIGADA = R450.MD5[SIG_CHAVE].depois;

describe("450000 explosao_semente_vazia_liga — arquivos e registro (sem banco)", () => {
  it("existem a ida e o `_down` (sem `_down_drop`: nada foi criado), cada um com 1 BEGIN e 1 COMMIT em linha própria; a 450000 é a ÚLTIMA da ordem e o padrão do harness para antes dela", () => {
    for (const rel of [A450.mig, A450.down]) {
      expect(existsSync(ROOT + rel), rel).toBe(true);
      const txt = lerArq(rel);
      expect((txt.match(/^BEGIN;$/gm) ?? []).length, `${rel} BEGIN`).toBe(1);
      expect((txt.match(/^COMMIT;$/gm) ?? []).length, `${rel} COMMIT`).toBe(1);
    }
    expect(A450.drop).toBeUndefined();
    expect(R450.dropGuc).toBeUndefined();
    expect(Object.keys(R450.MD5)).toEqual([SIG_CHAVE]);
    expect(R450.sentinela).toBe(SIG_CHAVE);
    expect(LOSSG_ORDEM[LOSSG_ORDEM.length - 1]).toBe("450000");
    expect(LOSSG_ATE_PADRAO).toBe("440000"); // o padrão (e o gancho LOSSG_TXN=1) para na 440000: a chave só liga pedida pelo nome
    expect(R450.MD5[SIG_CHAVE].antes).toBe(HELPERS_420[SIG_CHAVE]); // o ANTES da 450000 = o texto que a 420000 criou
  });

  it("registro: o cabeçalho ACCEPTED-MD5 diz o MESMO ANTES/DEPOIS de LOSSG_REG; o texto embutido hasheia no DEPOIS (ida) e no ANTES (`_down`); 1 só CREATE OR REPLACE em cada", () => {
    const txt = lerArq(A450.mig);
    const cab = txt.slice(txt.indexOf("ACCEPTED-MD5"), txt.indexOf("SET client_encoding"));
    const m = cab.match(/public\._explosao_semente_vazia\(\)\n--\s+ANTES\s+([0-9a-f]{32})\n--\s+DEPOIS\s+([0-9a-f]{32})/);
    expect(m, "cabeçalho").not.toBeNull();
    expect(m![1]).toBe(CHAVE_DESLIGADA);
    expect(m![2]).toBe(CHAVE_LIGADA);
    const ida = secoes(txt);
    const volta = secoes(lerArq(A450.down));
    expect(Object.keys(ida)).toEqual(["_explosao_semente_vazia"]);
    expect(Object.keys(volta)).toEqual(["_explosao_semente_vazia"]);
    expect(md5Func(ida["_explosao_semente_vazia"])).toContain(CHAVE_LIGADA);
    expect(md5Func(volta["_explosao_semente_vazia"])).toContain(CHAVE_DESLIGADA);
    expect(ida["_explosao_semente_vazia"]).toContain("SELECT true");
    expect(volta["_explosao_semente_vazia"]).toContain("SELECT false");
    // a guarda e a pós-condição da ida pinam os md5 do que NÃO foi corrigido por outra frente (a 420000), lidos de LOSSG_REG
    const R420md5 = Object.values(LOSSG_REG["420000"]!.MD5).flatMap((x) => [x.antes!, x.depois]);
    for (const h of [...R420md5, HELPERS_420["public._explosao_exige_conferencia(uuid)"], HELPERS_420["public._explosao_foto(uuid)"]]) expect(txt, h).toContain(h);
    for (const x of [CHAVE_DESLIGADA, CHAVE_LIGADA]) expect(lerArq(A450.down), x).toContain(x);
    // 430000/440000: reconhecidas pelo que elas FAZEM (a chamada à chave no corpo; a baixa só do informado), não pelo md5 inteiro (as 2 estão sendo corrigidas em outra branch)
    expect(txt).toContain("_explosao_semente_vazia");
    for (const x of Object.values(R440.MD5).concat(Object.values(LOSSG_REG["430000"]!.MD5))) expect(txt, "não fixa o md5 da 430000/440000").not.toContain(x.depois);
  });

  it("RAISE de P0001 em ASCII (lossg450_*), a ordem de volta e a causa certa da 430000 estão ditas no cabeçalho; o `_down` diz que a volta é inteira, sem pausa", () => {
    for (const rel of [A450.mig, A450.down]) {
      const txt = lerArq(rel);
      for (const m of txt.matchAll(/RAISE (EXCEPTION|NOTICE) '(lossg450[^']*)'/g)) expect(m[2], m[0]).toMatch(/^[\x20-\x7e]*$/);
      expect(txt, rel).not.toMatch(/^\s*(CREATE TABLE|ALTER TABLE|DROP |CREATE (UNIQUE )?INDEX|CREATE TRIGGER|INSERT |UPDATE |DELETE )/m);
      expect((txt.match(/^CREATE OR REPLACE FUNCTION /gm) ?? []).length, rel).toBe(1);
    }
    const ida = lerArq(A450.mig);
    expect(ida).toMatch(/ORDEM DE VOLTA[\s\S]*450000_down[\s\S]*ANTES de voltar o SITE/);
    expect(ida).toMatch(/430000_down/);
    expect(ida).toMatch(/reaplicar a 430000 com a chave ligada recusa com "aplique a 420000"/);
    expect(ida).toMatch(/lossg450_dep/);
    const volta = lerArq(A450.down);
    expect(volta).toMatch(/sem pausa/);
    expect(volta).toMatch(/site antigo n[aã]o salva a Explosao/i);
    expect(volta).toMatch(/NOTICE/);
  });
});

// ───────────────────────────────────────────────── harness da 450000 (por arquivo, sem `tenant_config`) ─────────────────────────────────────────────────
const chaveValor = async (c: Client) => (await um<{ v: boolean }>(c, `select public._explosao_semente_vazia() v`)).v;
async function aplica440(c: Client) {
  await aplica430(c);
  if (await todasEm(c, R440, "depois")) return;
  try {
    await aplicarArquivo(c, A440.mig);
  } finally {
    await zeraTravas(c);
  }
}
async function aplica450(c: Client) {
  await aplica440(c);
  if ((await md5De(c, SIG_CHAVE)) === CHAVE_LIGADA) return;
  try {
    await aplicarArquivo(c, A450.mig);
  } finally {
    await zeraTravas(c);
  }
}
async function desfaz450(c: Client) {
  if ((await md5De(c, SIG_CHAVE)) !== CHAVE_LIGADA) return;
  try {
    await aplicarArquivo(c, A450.down);
  } finally {
    await zeraTravas(c);
  }
}
async function desfaz440(c: Client) {
  let viva = false;
  for (const [sig, m] of Object.entries(R440.MD5)) if ((await md5De(c, sig)) === m.depois) viva = true;
  if (!viva) return;
  try {
    await aplicarArquivo(c, A440.down);
  } finally {
    await zeraTravas(c);
  }
}
/** Roda `fn` e devolve também os NOTICE que o servidor mandou enquanto ela rodava. */
async function comAvisos<R>(c: Client, fn: () => Promise<R>): Promise<{ r: R; avisos: string[] }> {
  const avisos: string[] = [];
  const h = (n: { message?: string }) => { avisos.push(String(n.message ?? "")); };
  c.on("notice", h);
  try {
    const r = await fn();
    return { r, avisos };
  } finally {
    c.off("notice", h);
  }
}
const SQL_SALVAR_EXP = `select public.salvar_explosao($1::uuid, '[]'::jsonb, $2::jsonb, $3::jsonb, null::integer, $4::boolean) as r`;
/** `salvar_explosao` COMO `authenticated` (o papel do PostgREST), num SAVEPOINT: o erro vira dado e o papel volta com o savepoint. */
const salvarExplosao = (c: Client, cad: string, avi: any[], etq: any[], enviarAoPcp: boolean) =>
  tenta(c, async () => {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(SQL_SALVAR_EXP, [cad, JSON.stringify(avi), JSON.stringify(etq), enviarAoPcp]);
    await c.query("RESET ROLE");
    return r.rows[0].r;
  });
/** Baixa de aviamento (a MESMA do core do estoque) de UM aviamento, somando as variantes. */
const baixaAviamento = async (c: Client, avi: string) =>
  Number((await um<{ b: string }>(c, `select coalesce(sum(baixa), 0)::text b from public._estoque_aviamento_core($1::uuid) where id = $2`, [T, avi])).b);
const cadDe = async (c: Client, modelo: string) => (await um<{ id: string }>(c, `select id from public.cad where modelo_id = $1`, [modelo])).id;
const qAviLinhas = async (c: Client, cad: string) => (await linhas(c, cad)).avi.map((r) => r.q);

describe.skipIf(!RODA)("450000 explosao_semente_vazia_liga — ida/volta no harness (txn revertida, cópia local)", () => {
  it("ida: só a chave muda (`SELECT false` → `SELECT true`, md5 do registro), com a MESMA ACL/atributos e sem EXECUTE de anon/authenticated/PUBLIC; as 12 dependências não mudam; idempotente; `_down` devolve o texto EXATO da 420000", async () => {
    await withTx(async (c) => {
      await aplica440(c);
      expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_DESLIGADA);
      expect(await chaveValor(c)).toBe(false);
      const atributos = async () =>
        (await c.query(
          `select p.oid::regprocedure::text sig, coalesce(p.proacl::text,'') acl, p.prosecdef, p.provolatile, coalesce(p.proconfig::text,'') cfg, p.prorettype::regtype::text ret, p.proowner::regrole::text dono
             from pg_proc p where p.oid = $1::regprocedure`, [SIG_CHAVE])).rows;
      const deps = [...Object.keys(LOSSG_REG["420000"]!.MD5), ...Object.keys(LOSSG_REG["430000"]!.MD5), ...Object.keys(R440.MD5)];
      const mds = async () => Promise.all(deps.map((sig) => md5De(c, sig)));
      const attrAntes = await atributos();
      const mdAntes = await mds();
      await aplicarArquivo(c, A450.mig);
      await zeraTravas(c);
      expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_LIGADA);
      expect(await chaveValor(c)).toBe(true);
      expect(await atributos()).toEqual(attrAntes);
      expect(await mds()).toEqual(mdAntes);
      const priv = await um<{ a: boolean; u: boolean; p: boolean }>(
        c, `select has_function_privilege('anon', $1::regprocedure, 'EXECUTE') a, has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') u,
                   exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where p.oid = $1::regprocedure and x.grantee = 0) p`, [SIG_CHAVE]);
      expect(priv).toEqual({ a: false, u: false, p: false });
      // idempotente: reaplicar com a chave ligada é no-op
      await aplicarArquivo(c, A450.mig);
      await zeraTravas(c);
      expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_LIGADA);
      // `_down`: texto EXATO de antes (o `420000_down` confere esse md5), mesma ACL; idempotente também
      await aplicarArquivo(c, A450.down);
      await zeraTravas(c);
      expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_DESLIGADA);
      expect(await chaveValor(c)).toBe(false);
      expect(await atributos()).toEqual(attrAntes);
      expect(await mds()).toEqual(mdAntes);
      await aplicarArquivo(c, A450.down);
      await zeraTravas(c);
      expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_DESLIGADA);
    });
  });

  it("guardas da ida (P0001, nada muda): a chave ausente ou com texto estranho; 420000 (as 4 funções, mesmo com os helpers no catálogo), 430000 e 440000 ainda não aplicadas — cada recusa diz QUAL migration aplicar", async () => {
    await withTx(async (c) => {
      await aplica440(c);
      const intacta = async () => {
        expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_DESLIGADA);
        expect(await chaveValor(c)).toBe(false);
      };
      // 1) chave ausente (420000 nem rodou)
      await c.query("SAVEPOINT gv_450a");
      await c.query("DROP FUNCTION public._explosao_semente_vazia()");
      const e1 = await recusa(c, () => aplicarArquivo(c, A450.mig));
      expect(e1.message).toMatch(/lossg450_dep: public\._explosao_semente_vazia\(\) nao existe - aplique a 420000/);
      expect((e1 as any).code).toBe("P0001");
      await c.query("ROLLBACK TO SAVEPOINT gv_450a");
      await c.query("RELEASE SAVEPOINT gv_450a");
      // 2) chave com texto que nao e nem o da 420000 nem o da 450000
      await c.query("SAVEPOINT gv_450b");
      await c.query("CREATE OR REPLACE FUNCTION public._explosao_semente_vazia() RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $f$ SELECT false AND true $f$");
      const e2 = await recusa(c, () => aplicarArquivo(c, A450.mig));
      expect(e2.message).toMatch(/lossg450_fn: a chave _explosao_semente_vazia\(\) com texto inesperado/);
      await c.query("ROLLBACK TO SAVEPOINT gv_450b");
      await c.query("RELEASE SAVEPOINT gv_450b");
      // 3) texto estranho numa das 4 funcoes da 420000 (outra frente mexeu por cima)
      const def = (await um<{ d: string }>(c, `select pg_get_functiondef($1::regprocedure) d`, [LOSSG_REG["420000"]!.sentinela])).d;
      await c.query("SAVEPOINT gv_450c");
      await c.query(def.replace("  IF auth.uid() IS NULL THEN", "  -- alterado por outra frente\n  IF auth.uid() IS NULL THEN"));
      const e3 = await recusa(c, () => aplicarArquivo(c, A450.mig));
      expect(e3.message).toMatch(/lossg450_dep: public\.salvar_explosao\(.*\) com texto inesperado .*420000/);
      await c.query("ROLLBACK TO SAVEPOINT gv_450c");
      await c.query("RELEASE SAVEPOINT gv_450c");
      await intacta();

      // 4) 440000 desfeita (o `_down` dela passa com a chave desligada): o core volta a baixar a planejada
      await desfaz440(c);
      const e4 = await recusa(c, () => aplicarArquivo(c, A450.mig));
      expect(e4.message).toMatch(/lossg450_dep: public\._estoque_aviamento_core\(uuid\) ainda esta no texto de antes \(a baixa cairia na planejada\) - aplique a 440000 antes/);
      await intacta();
      // 5) 430000 desfeita: as 5 funcoes voltam a nao citar a chave
      await desfaz430(c);
      const e5 = await recusa(c, () => aplicarArquivo(c, A450.mig));
      expect(e5.message).toMatch(/lossg450_dep: public\._salvar_cad_completo_core\(.*\) .*aplique a 430000/);
      await intacta();
      // 6) 420000 desfeita: os 3 helpers FICAM no catalogo (a chave existe com o texto dela), mas as 4 funcoes voltam ao texto de antes - so o helper nao prova a 420000
      await desfaz420(c);
      expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_DESLIGADA);
      const e6 = await recusa(c, () => aplicarArquivo(c, A450.mig));
      expect(e6.message).toMatch(/lossg450_dep: public\._salvar_explosao_aviamento_separar_core\(.*\) ainda esta no texto de antes - aplique a 420000/);
      expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_DESLIGADA);
      // e com a frente toda no lugar a ida passa
      await aplica450(c);
      expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_LIGADA);
    });
  });

  it("guardas do `_down`: a chave ausente ou com texto estranho recusa (P0001 lossg450_down, nada muda); a chave já desligada é no-op; o `_down` NÃO tem guarda de dependência (é o primeiro freio)", async () => {
    await withTx(async (c) => {
      await aplica450(c);
      await c.query("SAVEPOINT gv_450d");
      await c.query("CREATE OR REPLACE FUNCTION public._explosao_semente_vazia() RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $f$ SELECT true AND true $f$");
      const e1 = await recusa(c, () => aplicarArquivo(c, A450.down));
      expect(e1.message).toMatch(/lossg450_down: a chave _explosao_semente_vazia\(\) com texto inesperado/);
      expect((e1 as any).code).toBe("P0001");
      await c.query("ROLLBACK TO SAVEPOINT gv_450d");
      await c.query("RELEASE SAVEPOINT gv_450d");
      await c.query("SAVEPOINT gv_450e");
      await c.query("DROP FUNCTION public._explosao_semente_vazia()");
      const e2 = await recusa(c, () => aplicarArquivo(c, A450.down));
      expect(e2.message).toMatch(/lossg450_down: public\._explosao_semente_vazia\(\) nao existe/);
      await c.query("ROLLBACK TO SAVEPOINT gv_450e");
      await c.query("RELEASE SAVEPOINT gv_450e");
      expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_LIGADA);
      // sem guarda de dependencia: com uma funcao da 430000/440000 alterada por outra frente o freio ainda funciona
      const def = (await um<{ d: string }>(c, `select pg_get_functiondef($1::regprocedure) d`, [SIG_CORE_AVI])).d;
      await c.query("SAVEPOINT gv_450f");
      await c.query(def.replace("  WITH", "  -- alterado por outra frente\n  WITH"));
      await aplicarArquivo(c, A450.down);
      await zeraTravas(c);
      expect(await chaveValor(c)).toBe(false);
      await c.query("ROLLBACK TO SAVEPOINT gv_450f");
      await c.query("RELEASE SAVEPOINT gv_450f");
      // desligada de novo: no-op
      await desfaz450(c);
      await aplicarArquivo(c, A450.down);
      await zeraTravas(c);
      expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_DESLIGADA);
    });
  });

  it("`_down` conta as linhas NULL que ficam e avisa por NOTICE (separando CAD já cortado); não apaga nem muda NENHUMA linha", async () => {
    await withTx(async (c) => {
      await aplica450(c);
      // A: CAD não cortado — grupo A (2 linhas) vazio, B = 7, insumo X vazio, Y = 3. B: CAD cortado — A (2 linhas) e B vazios, X vazio, Y vazio mas com "por tamanho" (NÃO conta como vazio)
      const fa = await fixture(c, { a: [null, null], b: 7, x: null, y: 3 });
      const fb = await fixture(c, { a: [null, null], b: null, x: null, y: null, yPorTam: true, cortado: true });
      const cont = async () =>
        um<{ lin: string; lin_c: string; grp: string; etq: string; etq_c: string }>(
          c, `select
                (select count(*) from public.cad_aviamentos where aviamento_id is not null and quantidade_separar is null)::text lin,
                (select count(*) from public.cad_aviamentos ca join public.cad k on k.id = ca.cad_id where ca.aviamento_id is not null and ca.quantidade_separar is null and k.enviado_corte)::text lin_c,
                (select count(*) from (select 1 from public.cad_aviamentos where aviamento_id is not null group by cad_id, aviamento_id, variante_aviamento_id having count(quantidade_separar) = 0) g)::text grp,
                (select count(*) from public.cad_etiquetas where quantidade_enviar is null and coalesce(enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb)::text etq,
                (select count(*) from public.cad_etiquetas ce join public.cad k on k.id = ce.cad_id where ce.quantidade_enviar is null and coalesce(ce.enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb and k.enviado_corte)::text etq_c`);
      const antes = await cont();
      const n = (x: string) => Number(x);
      expect(n(antes.lin)).toBeGreaterThanOrEqual(5);   // A: 2 + B: 3
      expect(n(antes.lin_c)).toBeGreaterThanOrEqual(3); // só as do CAD cortado
      expect(n(antes.grp)).toBeGreaterThanOrEqual(3);   // A: 1 grupo; B: 2 grupos
      expect(n(antes.etq)).toBeGreaterThanOrEqual(2);   // X de A e X de B (Y de B tem "por tamanho")
      expect(n(antes.etq_c)).toBeGreaterThanOrEqual(1);
      const retrato = async () => ({
        avi: (await c.query(`select id, quantidade_separar::text q, quantidade_enviar::text p from public.cad_aviamentos where cad_id = any ($1::uuid[]) order by id`, [[fa.cad, fb.cad]])).rows,
        etq: (await c.query(`select id, quantidade_enviar::text q, enviar_por_tamanho::text t from public.cad_etiquetas where cad_id = any ($1::uuid[]) order by id`, [[fa.cad, fb.cad]])).rows,
      });
      const rAntes = await retrato();
      const { avisos } = await comAvisos(c, async () => {
        await aplicarArquivo(c, A450.down);
        await zeraTravas(c);
      });
      const aviso = avisos.find((a) => a.includes("lossg450_down"));
      expect(aviso, JSON.stringify(avisos)).toBeDefined();
      expect(aviso).toMatch(/^[\x20-\x7e]*$/);
      const m = aviso!.match(/aviamento=(\d+) linha\(s\) em (\d+) grupo\(s\) \[(\d+) em CAD ja cortado\], insumo=(\d+) linha\(s\) \[(\d+) em CAD ja cortado\]/);
      expect(m, aviso).not.toBeNull();
      expect(m!.slice(1).map(Number)).toEqual([n(antes.lin), n(antes.grp), n(antes.lin_c), n(antes.etq), n(antes.etq_c)]);
      expect(await retrato()).toEqual(rAntes);          // nada apagado, nada mudado: as linhas seguem NULL
      expect(await cont()).toEqual(antes);
      expect(await chaveValor(c)).toBe(false);
    });
  });
});

describe.skipIf(!RODA)("450000 explosao_semente_vazia_liga — a ordem do deploy e a VOLTA LIFO (txn revertida, cópia local)", () => {
  it("com a chave LIGADA a 440000_down, a 430000_down e a 420000_down RECUSAM (nada muda); reaplicar a 430000 recusa (a causa real é a 450000 por cima); a 450000 reaplicada é no-op; 450000_down → 440000_down → 430000_down → 420000_down passa", async () => {
    await withTx(async (c) => {
      await aplica450(c);
      const depoisTodas = async () => {
        for (const reg of [LOSSG_REG["420000"]!, LOSSG_REG["430000"]!, R440]) expect(await todasEm(c, reg, "depois")).toBe(true);
        expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_LIGADA);
      };
      const e440 = await recusa(c, () => aplicarArquivo(c, A440.down));
      expect(e440.message).toMatch(/lossg440_down: a chave _explosao_semente_vazia\(\) esta LIGADA .*desfaca a 450000 antes/);
      const e430 = await recusa(c, () => aplicarArquivo(c, A430.down));
      expect(e430.message).toMatch(/lossg430_down: a chave _explosao_semente_vazia\(\) esta LIGADA .*desfaca a 450000 antes/);
      const e420 = await recusa(c, () => aplicarArquivo(c, A420.down));
      expect(e420.message).toMatch(/lossg420_down: a chave _explosao_semente_vazia\(\) esta LIGADA .*desfaca a 450000 antes/);
      for (const e of [e440, e430, e420]) expect((e as any).code).toBe("P0001");
      await depoisTodas();
      // reaplicar a 430000 por cima da chave ligada: recusa (P0001, nada muda). A mensagem dela fala da 420000 (compara o texto da chave com o da 420000): e a causa ERRADA — a causa real é a 450000
      // por cima. Fica documentado aqui (a 450000 não edita a 430000); se a 430000 passar a dizer a causa certa, este teste continua valendo (só olha o prefixo e a chave).
      const r430 = await recusa(c, () => aplicarArquivo(c, A430.mig));
      expect((r430 as any).code).toBe("P0001");
      expect(r430.message).toMatch(/lossg430_fn: .*_explosao_semente_vazia\(\)/);
      await depoisTodas();
      // a 450000 reaplicada: no-op
      await aplicarArquivo(c, A450.mig);
      await zeraTravas(c);
      await depoisTodas();
      // a volta certa: LIFO
      await aplicarArquivo(c, A450.down);
      await zeraTravas(c);
      expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_DESLIGADA);
      await aplicarArquivo(c, A440.down);
      await zeraTravas(c);
      expect(await todasEm(c, R440, "antes")).toBe(true);
      await aplicarArquivo(c, A430.down);
      await zeraTravas(c);
      expect(await todasEm(c, LOSSG_REG["430000"]!, "antes")).toBe(true);
      await aplicarArquivo(c, A420.down);
      await zeraTravas(c);
      expect(await todasEm(c, LOSSG_REG["420000"]!, "antes")).toBe(true);
      expect(await md5De(c, SIG_CHAVE)).toBe(CHAVE_DESLIGADA); // os 3 helpers FICAM (inertes), com o texto da 420000
    });
  });

  it("ordem COMPLETA do deploy 400000 → 410000 → 420000 → 430000 → 440000 → 450000 e a volta 450000 → … → 400000 (harness `aplicaLossg`; a chave só liga na 450000)", async () => {
    await withTx(async (c) => {
      await voltaLossgSePreciso(c); // sem o gancho LOSSG_TXN=1: no-op (a cópia está no "antes")
      expect(await lossgViva(c, "450000")).toBe(false);
      for (const id of ["400000", "410000", "420000", "430000", "440000"] as const) {
        await aplicaLossg(c, id);
        expect(await blocoViva(c, LOSSG_REG[id]!), `${id} viva`).toBe(true);
        if (id >= "420000") expect(await chaveValor(c), `a chave segue desligada depois da ${id}`).toBe(false);
      }
      expect(await lossgViva(c)).toBe(true); // o padrão = o 1º tempo
      expect(await lossgViva(c, "450000"), "a chave ainda não ligou").toBe(false);
      await aplicaLossg(c, "450000");
      expect(await lossgViva(c, "450000")).toBe(true);
      expect(await chaveValor(c)).toBe(true);
      // a volta, uma a uma e na ordem inversa: cada `_down` passa SÓ porque o de cima já saiu
      await voltaSucessorasSePreciso(c);
      for (const id of [...LOSSG_ORDEM].reverse()) {
        try {
          await aplicarArquivo(c, LOSSG_ARQUIVOS[id].down);
        } finally {
          await zeraTravas(c);
        }
        expect(await blocoViva(c, LOSSG_REG[id]!, []), `${id} desfeita`).toBe(false);
        if (id === "450000") expect(await chaveValor(c)).toBe(false);
      }
      expect(await lossgViva(c, "450000")).toBe(false);
    });
  });
});

describe.skipIf(!RODA)("450000 explosao_semente_vazia_liga — ensaio do deploy: banco (1º tempo) → SITE → chave (txn revertida, cópia local)", () => {
  it("ponta a ponta: 1º tempo semeia como hoje; depois da 450000 o card chega vazio, o envio ao PCP bloqueia (explosao_sem_conferencia), conferido envia e a baixa é SÓ o digitado (0 baixa 0); a aba velha é recusada; o `_down` volta a semear e não apaga as linhas NULL", async () => {
    await withTx(async (c) => {
      // ── 1º tempo do banco (…440000), chave DESLIGADA: o card chega SEMEADO, como hoje; o site novo (fmt 2) já grava vazio e número
      await aplica440(c);
      expect(await chaveValor(c)).toBe(false);
      const f1 = await fixture(c, { semCad: true });
      await comoUsuario(c);
      expect(await enviar(c, f1.modelo)).toBe(true);
      const cad1 = await cadDe(c, f1.modelo);
      expect(await qAviLinhas(c, cad1), "chave desligada: a planejada vira o 'a separar' (o 1º tempo não muda nada)").toEqual([20, 30]);
      ok(await salvarExplosao(c, cad1, [{ aviamento_id: f1.aviA, variante_aviamento_id: null, quantidade_separar: null, fmt: 2 }], [], false));
      expect(await qAviLinhas(c, cad1), "o site novo já grava VAZIO no 1º tempo").toEqual([null, 30]);

      // ── SITE novo no ar → 2º tempo: LIGA a chave
      await aplica450(c);
      expect(await chaveValor(c)).toBe(true);

      // ── card NOVO: chega vazio (a planejada fica), o Sheet acrescenta um insumo (também vazio) e as "sementes" que a tela manda são ignoradas
      const f2 = await fixture(c, { semCad: true });
      await comoUsuario(c);
      expect(await enviar(c, f2.modelo)).toBe(true);
      const cad2 = await cadDe(c, f2.modelo);
      expect((await linhas(c, cad2)).avi.map((r) => [r.avi, r.plan, r.q])).toEqual([[f2.aviA, 20, null], [f2.aviB, 30, null]]);
      ok(await tenta(c, () => sheet(c, f2.modelo, [pAvi(f2.aviA, 1, { consumo: 2, quantidade_enviar: 20, quantidade_separar: 20 }), pAvi(f2.aviB, 2, { consumo: 3, quantidade_enviar: 30, quantidade_separar: 30 })],
        [pEtq(f2.etqX, { quantidade_enviar: 5 })])));
      const etq2 = (await linhas(c, cad2)).etq;
      expect(etq2.map((r) => [r.etq, r.q])).toEqual([[f2.etqX, null]]);
      expect(await qAviLinhas(c, cad2)).toEqual([null, null]);

      // ── o envio ao PCP BLOQUEIA: nada grava, nada baixa
      const baixaA0 = await baixaAviamento(c, f2.aviA);
      const baixaB0 = await baixaAviamento(c, f2.aviB);
      const cortadoAntes = (await um<{ e: boolean }>(c, `select coalesce(enviado_corte, false) e from public.cad where id = $1`, [cad2])).e;
      expect(cortadoAntes).toBe(false);
      const bloq = await salvarExplosao(c, cad2, [], [], true);
      expect(bloq.ok).toBe(false);
      if (!bloq.ok) {
        expect(bloq.code).toBe("P0001");
        expect(bloq.msg).toBe("explosao_sem_conferencia: aviamentos=2 insumos=1");
      }
      expect((await um<{ e: boolean }>(c, `select coalesce(enviado_corte, false) e from public.cad where id = $1`, [cad2])).e).toBe(false);
      expect(await qAviLinhas(c, cad2)).toEqual([null, null]);
      expect(await baixaAviamento(c, f2.aviA)).toBe(baixaA0);

      // ── aba velha da Explosão (itens SEM fmt) com números em card novo: recusada, e NADA grava
      const rev0 = (await um<{ r: number }>(c, `select rev r from public.cad where id = $1`, [cad2])).r;
      const aud0 = (await auditoria(c, f2.modelo, "Explosão")).length;
      const velhaAvi = await salvarExplosao(c, cad2, [{ aviamento_id: f2.aviA, variante_aviamento_id: null, quantidade_separar: 20 }], [], false);
      expect(velhaAvi.ok).toBe(false);
      if (!velhaAvi.ok) {
        expect(velhaAvi.code).toBe("P0001");
        expect(velhaAvi.msg).toMatch(/^explosao_versao_antiga: /);
      }
      const idEtq = (await um<{ id: string }>(c, `select id from public.cad_etiquetas where cad_id = $1`, [cad2])).id;
      const velhaEtq = await salvarExplosao(c, cad2, [], [{ id: idEtq, quantidade_enviar: 5 }], false);
      expect(velhaEtq.ok).toBe(false);
      if (!velhaEtq.ok) expect(velhaEtq.msg).toMatch(/^explosao_versao_antiga: /);
      expect(await qAviLinhas(c, cad2)).toEqual([null, null]);
      expect((await linhas(c, cad2)).etq.map((r) => r.q)).toEqual([null]);
      expect((await um<{ r: number }>(c, `select rev r from public.cad where id = $1`, [cad2])).r).toBe(rev0);
      expect((await auditoria(c, f2.modelo, "Explosão")).length).toBe(aud0);

      // ── o site NOVO confere tudo (o 0 vale: "conferi e não vai") e envia: baixa = só o digitado
      ok(await salvarExplosao(c, cad2,
        [{ aviamento_id: f2.aviA, variante_aviamento_id: null, quantidade_separar: 9, fmt: 2 }, { aviamento_id: f2.aviB, variante_aviamento_id: null, quantidade_separar: 0, fmt: 2 }],
        [{ id: idEtq, quantidade_enviar: 0, fmt: 2 }], true));
      const k = await um<{ enviado_corte: boolean; status_corte: string }>(c, `select enviado_corte, status_corte from public.cad where id = $1`, [cad2]);
      expect(k).toEqual({ enviado_corte: true, status_corte: "enviado" });
      expect(await qAviLinhas(c, cad2)).toEqual([9, 0]);
      expect(await baixaAviamento(c, f2.aviA)).toBeCloseTo(baixaA0 + 9, 4);
      expect(await baixaAviamento(c, f2.aviB), "0 digitado baixa 0 (a planejada era 30)").toBeCloseTo(baixaB0 + 0, 4);

      // ── aba velha do SHEET (ainda aberta) num CAD conferido e já enviado: as sementes que ela manda NÃO trocam a conferência (nem a baixa)
      ok(await tenta(c, () => sheet(c, f2.modelo, [pAvi(f2.aviA, 1, { consumo: 2, quantidade_enviar: 20, quantidade_separar: 20 }), pAvi(f2.aviB, 2, { consumo: 3, quantidade_enviar: 30, quantidade_separar: 30 })],
        [pEtq(f2.etqX, { quantidade_enviar: 5, enviar_por_tamanho: { "40|M": 5 } })])));
      expect(await qAviLinhas(c, cad2), "conferência intacta").toEqual([9, 0]);
      expect((await linhas(c, cad2)).etq.map((r) => [r.q, r.tam])).toEqual([[0, {}]]);
      expect(await baixaAviamento(c, f2.aviA)).toBeCloseTo(baixaA0 + 9, 4);
      expect(await baixaAviamento(c, f2.aviB)).toBeCloseTo(baixaB0 + 0, 4);

      // ── volta: 450000_down → o envio volta a semear; as linhas NULL que JÁ existem (card 1: a do aviamento A) ficam NULL
      await aplicarArquivo(c, A450.down);
      await zeraTravas(c);
      expect(await chaveValor(c)).toBe(false);
      expect((await linhas(c, cad1)).avi.map((r) => r.q), "o NULL do card 1 não foi apagado").toEqual([null, 30]);
      const f3 = await fixture(c, { semCad: true });
      await comoUsuario(c);
      expect(await enviar(c, f3.modelo)).toBe(true);
      expect(await qAviLinhas(c, await cadDe(c, f3.modelo)), "chave desligada: volta a semear").toEqual([20, 30]);
    });
  });
});
