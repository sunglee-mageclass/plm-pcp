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
import { LOSSG_ARQUIVOS, LOSSG_ORDEM, LOSSG_ATE_PADRAO, LOSSG_REG, aplicaLossg, blocoViva, comChaveLigada, isolaLinhasQueMudariamABaixa, lossgViva, voltaLossgDepoisDe, voltaLossgSePreciso, voltaSucessorasSePreciso } from "./lossg-helpers";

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

  // I1 (revisão do Opus): a linha do CAD é travada ANTES da foto nos 4 gravadores que fotografam. A prova com 2 conexões está em explosao-gravadores-corrida.test.ts (precisa da migration aplicada na cópia);
  // aqui, por leitura do texto: (1) o `FOR UPDATE` do cad vem antes da foto; (2) entre ele e o DELETE da conferência não há OUTRA trava (a ordem card → CAD → linha do cad → … → modelos não muda);
  // (3) as 4 funções não ganharam nenhuma advisory nova; a que já tem (o envio) continua com as mesmas 2.
  it("I1: nas 4 funções que fotografam a linha do `cad` é travada (FOR UPDATE) ANTES da foto, sem outra trava no meio, e nenhuma advisory nova", () => {
    const ida = secoes(lerArq(A430.mig));
    const volta = secoes(lerArq(A430.down));
    const TRAVA = /SELECT coalesce\(cf_cd\.enviado_corte, false\) INTO v_cf_cortado FROM public\.cad cf_cd WHERE cf_cd\.id = v_cad_id FOR UPDATE;/;
    const OUTRA_TRAVA = /FOR UPDATE|FOR NO KEY UPDATE|FOR SHARE|FOR KEY SHARE|pg_advisory|LOCK TABLE|pg_try_advisory/i;
    for (const sig of [SIG_SHEET, SIG_REC_OC, SIG_REC_PA, SIG_REC_IMP]) {
      const n = nomeDe(sig);
      const f = ida[n];
      expect((f.match(new RegExp(TRAVA.source, "g")) ?? []).length, `${n}: 1 trava do cad`).toBe(1);
      const i = f.search(TRAVA);
      const foto = f.indexOf("INTO v_cf_etq FROM", i);
      expect(foto, `${n}: a foto vem DEPOIS da trava`).toBeGreaterThan(i);
      // do fim da trava até o 1º DELETE da conferência não há nenhuma outra trava (nem a foto do aviamento: o Sheet tem as duas fotos entre a trava e o DELETE)
      const fim = i + f.slice(i).match(TRAVA)![0].length;
      const del = f.slice(fim).search(/DELETE FROM public\.cad_(tecidos|etiquetas)|delete from public\.cad_etiquetas/i);
      expect(del, `${n}: DELETE depois da trava`).toBeGreaterThan(0);
      expect(f.slice(fim, fim + del), `${n}: sem outra trava entre a trava do cad e o DELETE`).not.toMatch(OUTRA_TRAVA);
      // a trava mora dentro do ramo da chave ligada (desligada = nenhum comando novo)
      const ramo = n === "_salvar_cad_completo_core" ? f.lastIndexOf("IF v_vazia THEN", i) : f.lastIndexOf("ELSE\n", i);
      expect(ramo, `${n}: a trava está no ramo da chave ligada`).toBeGreaterThan(0);
      // nenhuma advisory nova
      expect((f.match(/pg_advisory/gi) ?? []).length, `${n}: advisory`).toBe((volta[n].match(/pg_advisory/gi) ?? []).length);
    }
    const env = nomeDe(SIG_ENVIAR);
    expect((ida[env].match(/pg_advisory/gi) ?? []).length, "o envio mantém as mesmas advisory").toBe((volta[env].match(/pg_advisory/gi) ?? []).length);
    expect(ida[env], "o envio não ganhou trava").not.toMatch(TRAVA);
  });

  // Os 3 recebimentos leem o casamento pelo ID da linha do BOM (e não pela posição): se o BOM mudar entre a foto e o INSERT (2 retratos em READ COMMITTED),
  // a linha que ficou sem entrada nasce VAZIA, nunca com o valor de outra. O Sheet segue pela posição no payload (o payload é um só, vem pronto).
  it("recebimentos: o INSERT casa a conferência pelo ID da linha do BOM (me.id), sem depender da posição", () => {
    const ida = secoes(lerArq(A430.mig));
    for (const sig of [SIG_REC_OC, SIG_REC_PA, SIG_REC_IMP]) {
      const n = nomeDe(sig);
      expect(ida[n], n).toContain("(v_cf_map -> me.id::text ->> 'q')::numeric");
      expect(ida[n], n).toContain("COALESCE(v_cf_map -> me.id::text -> 't', '{}'::jsonb)");
      expect(ida[n], n).toContain("cf_me.id::text AS cf_id");
      expect(ida[n], `${n}: nada de posição no INSERT`).not.toMatch(/v_cf_map -> me\.cf_ord/);
    }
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
const todasEm = async (c: Client, reg: { MD5: Record<string, { antes: string | null; depois: string; antesOficial?: string }> }, qual: "antes" | "depois") => {
  // "antes" = o texto da CÓPIA ou o OFICIAL (o `_down` da 410000/440000 devolve o oficial, o de produção): os dois valem, lidos do registro — nunca um md5 digitado aqui
  for (const [sig, m] of Object.entries(reg.MD5)) {
    const v = await md5De(c, sig);
    const ok = qual === "depois" ? v === m.depois : v === m.antes || (m.antesOficial !== undefined && v === m.antesOficial);
    if (!ok) return false;
  }
  return true;
};
/**
 * Aplica SÓ a 420000 (a cópia não a tem; com LOSSG_TXN=1 já vem aplicada) — nunca toca `tenant_config`.
 * Com as SUCESSORAS por cima (ex.: a 700000, com BXE_TXN=1) o `salvar_explosao` não está no texto da 420000: elas saem primeiro (LIFO), senão a guarda `lossg420_fn` recusa. Sem sucessora viva: no-op.
 */
async function aplica420(c: Client) {
  await voltaSucessorasSePreciso(c);
  if (await todasEm(c, R420, "depois")) return;
  try {
    await aplicarArquivo(c, A420.mig);
  } finally {
    await zeraTravas(c);
  }
}
async function aplica430(c: Client) {
  await aplica420(c);
  if (!(await todasEm(c, R430, "depois"))) {
    try {
      await aplicarArquivo(c, A430.mig);
    } finally {
      await zeraTravas(c);
    }
  }
  // "aplica430" = o estado EXATO da 430000: a cópia tem a 440000 e a 450000 no ar (chave `_explosao_semente_vazia()` LIGADA) e os testes daqui partem da chave DESLIGADA. LIFO, com a confirmação da volta que o harness da LOSS passa
  // (as 2 linhas da Loja Debugger 64-A fazem a 450000_down/440000_down PARAREM sem ela); a txn do teste desfaz tudo no fim. No-op sem nada por cima.
  await voltaLossgDepoisDe(c, "430000");
}
/** Volta a 430000 (se alguma das 5 estiver no DEPOIS) — a ordem LIFO: ela sai ANTES da 420000. */
async function desfaz430(c: Client) {
  // LIFO: as sucessoras (ex.: a 700000) E os blocos da LOSS por cima da 430000 (440000, 450000: na cópia a 450000 está no ar, com a chave `_explosao_semente_vazia()` LIGADA) saem antes — o `_down` da 430000 recusa (`lossg430_down`) com eles vivos
  await voltaLossgDepoisDe(c, "430000");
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
  await voltaLossgDepoisDe(c, "420000"); // idem: a 420000 só desfaz sobre o texto dela (430000, 440000, 450000 e as sucessoras saem antes)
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
      await voltaLossgDepoisDe(c, "420000"); // a cópia tem a 430000, a 440000 e a 450000 por cima (chave LIGADA): o teste parte da chave DESLIGADA (estado da 420000); a txn desfaz tudo no fim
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
      // os 2 estados do core de aviamento no MESMO teste: SEM a 440000 (a linha com 0 baixa a planejada: A = 16) e COM ela (baixa só o informado: A = 12). O gancho LOSSG_TXN=1 já traz a 440000: aí só o 2º.
      for (const com440 of (await todasEm(c, R440, "depois")) ? [true] : [false, true]) {
      await c.query("SAVEPOINT gv_it440"); // cada rodada parte limpa: a ida da 440000 RECUSA (lossg_baixa_mudaria) com CAD cortado de linha 0 que a rodada anterior deixou
      if (com440) await preparo(c, () => aplica440(c));
      const fx = await fixture(c, { a: [12, 0], b: 7, x: 40, y: 80, cortado: true });
      await comoUsuario(c);
      const somas = async () => ({
        avi: (await c.query(`select aviamento_id::text k, coalesce(sum(quantidade_separar),0)::float8 v from public.cad_aviamentos where cad_id = $1 group by 1 order by 1`, [fx.cad])).rows,
        etq: (await c.query(`select etiqueta_id::text k, coalesce(sum(quantidade_enviar),0)::float8 v from public.cad_etiquetas where cad_id = $1 group by 1 order by 1`, [fx.cad])).rows,
      });
      // M4 (revisão): a BAIXA que o estoque lê (cores de verdade, como postgres) é a mesma antes e depois — e o teste não pode passar vazio.
      // A Loja Teste tem outros CADs, então o número absoluto não serve: a contribuição DESTE CAD = baixa com ele cortado − baixa com ele não cortado (savepoint revertido).
      const baixas = async (semEsteCad = false) => {
        const r = await preparo(c, async () => {
          await c.query("SAVEPOINT gv_baixa");
          if (semEsteCad) await c.query(`update public.cad set enviado_corte = false where id = $1`, [fx.cad]);
          const out = {
            avi: (await c.query(`select id::text, coalesce(variante_id::text,'') var, baixa::float8 b from public._estoque_aviamento_core($1) where id = any($2::uuid[]) order by 1, 2`, [T, [fx.aviA, fx.aviB]])).rows,
            etq: (await c.query(`select etiqueta_id::text id, coalesce(variante_id::text,'') var, coalesce(cor_nome,'') cor, baixa::float8 b from public._estoque_etiqueta_core($1) where etiqueta_id = any($2::uuid[]) order by 1, 2, 3`, [T, [fx.etqX, fx.etqY]])).rows,
          };
          await c.query("ROLLBACK TO SAVEPOINT gv_baixa");
          await c.query("RELEASE SAVEPOINT gv_baixa");
          return out;
        });
        await comoUsuario(c);
        return r;
      };
      const antes = await somas();
      const baixaAntes = await baixas();
      const baixaSem = await baixas(true);
      const delta = (k: "avi" | "etq", id: string) =>
        baixaAntes[k].filter((r: any) => (r.id ?? r.etiqueta_id) === id).reduce((n: number, r: any) => n + r.b, 0) - baixaSem[k].filter((r: any) => (r.id ?? r.etiqueta_id) === id).reduce((n: number, r: any) => n + r.b, 0);
      expect([delta("avi", fx.aviA), delta("avi", fx.aviB), delta("etq", fx.etqX), delta("etq", fx.etqY)], com440
        ? "COM a 440000 este CAD cortado baixa 12 (A: só o informado; a linha com 0 baixa 0), 7 (B), 40 (X) e 80 (Y)"
        : "SEM a 440000 este CAD cortado baixa 16 (A: 12 + a planejada 4 da linha com 0 — o core lê NULLIF(separar, 0)), 7 (B), 40 (X) e 80 (Y)").toEqual([com440 ? 12 : 16, 7, 40, 80]);
      const avi = [pAvi(fx.aviA, 1, { quantidade_separar: 1 }), pAvi(fx.aviA, 2, { quantidade_separar: 1 }), pAvi(fx.aviB, 3, { quantidade_separar: 999 })];
      const etq = [pEtq(fx.etqX, { quantidade_enviar: 999 }), pEtq(fx.etqY, { quantidade_enviar: 999 })];
      await comChaveLigada(c, async () => {
        ok(await tenta(c, () => sheet(c, fx.modelo, avi, etq)));
      });
      expect(await somas()).toEqual(antes);
      expect(await baixas(), "a baixa do estoque (_estoque_aviamento_core / _estoque_etiqueta_core) não muda").toEqual(baixaAntes);
      // o log do estoque ganha linhas (o DELETE + INSERT do Salvar), mas cada item fecha em 0: nada saiu nem entrou
      const mov = (await c.query(
        `select familia, item_id::text, coalesce(variante_id::text,'') var, sum(depois - antes)::float8 liq from public.estoque_mov_log where cad_id = $1 group by 1,2,3`, [fx.cad])).rows;
      expect(mov.length, "o log tem de ter linhas (senão o laço abaixo passa vazio)").toBeGreaterThan(0);
      for (const m of mov) expect(m.liq, JSON.stringify(m)).toBe(0);
      await c.query("ROLLBACK TO SAVEPOINT gv_it440");
      await c.query("RELEASE SAVEPOINT gv_it440");
      }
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
// Correção da revisão do Opus (I2, M3, M5): o par repetido (mesmo insumo + cor / mesmo aviamento + variante em 2+ linhas), chave LIGADA, Salvar do Sheet e recebimento do comprado.
//   (a) mesmo nº de linhas → casa por consumo igual, depois pela posição; linha que ninguém conferiu continua vazia
//   (b) nº de linhas mudou e CAD NÃO cortado → as linhas do par ficam VAZIAS; o que saiu vai à Auditoria
//   (c) nº de linhas mudou e CAD JÁ cortado → o total conferido vai na 1ª linha, as outras 0; registrado na Auditoria
// ======================================================================================================================================
type LE = [string, string | null, number, Vazio, Record<string, number>?]; // insumo, cor, consumo, a enviar, por tamanho
type LA = [string, string | null, number, Vazio];                            // aviamento, variante, consumo, a separar
/** Troca TODA a conferência do CAD da fixture (como postgres, sem Auditoria nem estoque_mov_log que atrapalhe): é o "antes" do cenário. */
async function semear(c: Client, fx: Fx, o: { etq?: LE[]; avi?: LA[] }) {
  await preparo(c, async () => {
    await c.query(`delete from public.cad_aviamentos where cad_id = $1`, [fx.cad]);
    await c.query(`delete from public.cad_etiquetas where cad_id = $1`, [fx.cad]);
    let n = 0;
    for (const [avi, vr, cons, q] of o.avi ?? []) {
      await c.query(
        `insert into public.cad_aviamentos (cad_id, aviamento_id, variante_aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar) values ($1,$2,$3,$4,$5,4,$6)`,
        [fx.cad, avi, vr, ++n, cons, q]);
    }
    for (const [etq, cor, cons, q, t] of o.etq ?? []) {
      await c.query(
        `insert into public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho) values ($1,$2,$3,$4,5,$5,$6::jsonb)`,
        [fx.cad, etq, cor, cons, q, JSON.stringify(t ?? {})]);
    }
    await c.query(`delete from public.audit_log where registro_id = $1`, [fx.modelo]);
  });
}
/** A contribuição DESTE CAD à baixa do estoque, lida com os cores de verdade (como postgres): baixa com ele cortado − baixa com ele não cortado (savepoint revertido).
 *  A Loja Teste tem outros CADs, então o número absoluto não serve. Devolve a baixa de A e B (aviamentos) e de X e Y (insumos) da fixture. */
async function baixaDoCad(c: Client, fx: Fx) {
  const ler = async (semEsteCad: boolean) => {
    const r = await preparo(c, async () => {
      await c.query("SAVEPOINT gv_baixa_cad");
      if (semEsteCad) await c.query(`update public.cad set enviado_corte = false where id = $1`, [fx.cad]);
      const avi = (await c.query(`select id::text, coalesce(sum(baixa),0)::float8 b from public._estoque_aviamento_core($1) where id = any($2::uuid[]) group by 1`, [T, [fx.aviA, fx.aviB]])).rows;
      const etq = (await c.query(`select etiqueta_id::text id, coalesce(sum(baixa),0)::float8 b from public._estoque_etiqueta_core($1) where etiqueta_id = any($2::uuid[]) group by 1`, [T, [fx.etqX, fx.etqY]])).rows;
      await c.query("ROLLBACK TO SAVEPOINT gv_baixa_cad");
      await c.query("RELEASE SAVEPOINT gv_baixa_cad");
      return { avi, etq };
    });
    await comoUsuario(c);
    return r;
  };
  const com = await ler(false);
  const sem = await ler(true);
  const dif = (a: { id: string; b: number }[], b: { id: string; b: number }[], id: string) => (a.find((r) => r.id === id)?.b ?? 0) - (b.find((r) => r.id === id)?.b ?? 0);
  return { A: dif(com.avi, sem.avi, fx.aviA), B: dif(com.avi, sem.avi, fx.aviB), X: dif(com.etq, sem.etq, fx.etqX), Y: dif(com.etq, sem.etq, fx.etqY) };
}
/** Salvar do Sheet com a chave LIGADA, como o usuário da loja; devolve as linhas que ficaram. */
async function salva(c: Client, fx: Fx, avi: any[], etq: any[]) {
  await comoUsuario(c);
  await comChaveLigada(c, async () => {
    ok(await tenta(c, () => sheet(c, fx.modelo, avi, etq)));
  });
  return linhas(c, fx.cad);
}
const so = (l: Awaited<ReturnType<typeof linhas>>, etq: string) => l.etq.filter((r) => r.etq === etq);
/** (consumo, a enviar, por tamanho) do par, ordenado por consumo e por a enviar (vazio primeiro). */
const parE = (l: Awaited<ReturnType<typeof linhas>>, etq: string, cor: string | null = null, corPorLinha?: Map<string, string | null>) =>
  so(l, etq)
    .filter((r) => (corPorLinha ? corPorLinha.get(String(r.consumo)) === cor : true))
    .map((r) => [r.consumo, r.q, r.tam] as [number, number | null, Record<string, number>])
    .sort((a, b) => a[0] - b[0] || (a[1] ?? -1) - (b[1] ?? -1));
const parA = (l: Awaited<ReturnType<typeof linhas>>, avi: string) => l.avi.filter((r) => r.avi === avi).sort((a, b) => a.numero - b.numero);
const dadosCad = async (c: Client, fx: Fx) => {
  const ev = await auditoria(c, fx.modelo, "CAD");
  expect(ev.length, JSON.stringify(ev)).toBeLessThanOrEqual(1);
  return ev.length ? (ev[0].dados as Record<string, { de: unknown; para: unknown }>) : null;
};

describe.skipIf(!RODA)("430000 explosao_gravadores — par repetido (I2/M3/M5), chave LIGADA, Salvar do Sheet", () => {
  // ─────────────── INSUMO ───────────────
  it("(a) insumo, mesmo nº de linhas: a linha NUNCA conferida continua vazia e a conferida segue o consumo (reordenar e trocar o consumo de uma linha não troca valores; a Auditoria fica quieta)", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c);
      // caso 1 da revisão: 1: 10 (com "por tamanho") e 2: vazio — a tela tira a linha de consumo 1 e acrescenta uma de consumo 3 (mesmo nº de linhas)
      await semear(c, fx, { etq: [[fx.etqX, null, 1, 10, { "40|M": 1 }], [fx.etqX, null, 2, null]] });
      let l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 2 }), pEtq(fx.etqX, { consumo: 3 })]);
      // consumo 2 casa com a linha de consumo 2 (vazia — NÃO vira "10"); a sobra (consumo 3) herda a linha que saiu (consumo 1: 10) pela posição
      expect(parE(l, fx.etqX)).toEqual([[2, null, {}], [3, 10, { "40|M": 1 }]]);
      expect(await dadosCad(c, fx), "a soma não mudou: sem Auditoria").toBeNull();
      // reordenar o payload e trocar os consumos de lugar: cada valor fica com a SUA linha (consumo igual)
      await semear(c, fx, { etq: [[fx.etqX, null, 1, 10, { "40|M": 1 }], [fx.etqX, null, 2, 20]] });
      l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 2 }), pEtq(fx.etqX, { consumo: 1 })]);
      expect(parE(l, fx.etqX)).toEqual([[1, 10, { "40|M": 1 }], [2, 20, {}]]);
      // o par com consumo IGUAL nas 2 linhas (jeito da Explosão: o total na 1ª, 0 na outra): o total continua na 1ª linha do payload
      await semear(c, fx, { etq: [[fx.etqX, null, 1, 50, { "40|M": 30, "42|G": 20 }], [fx.etqX, null, 1, 0]] });
      l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 1 }), pEtq(fx.etqX, { consumo: 1 })]);
      expect(parE(l, fx.etqX)).toEqual([[1, 0, {}], [1, 50, { "40|M": 30, "42|G": 20 }]]);
      expect(await dadosCad(c, fx)).toBeNull();
    });
  });

  it("(b) insumo, CAD NÃO cortado, o nº de linhas MUDOU: as linhas do par ficam VAZIAS (o caso 1 da revisão não vira \"10\") e o que saiu vai à Auditoria; encolher e crescer", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c);
      const rot = `${fx.etqXNome} — a enviar`;
      // caso 1 da revisão: 1: 10 e 2: vazio, a tela tira a linha de consumo 1
      await semear(c, fx, { etq: [[fx.etqX, null, 1, 10], [fx.etqX, null, 2, null]] });
      let l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 2 })]);
      expect(parE(l, fx.etqX), "a sobrevivente fica VAZIA, não herda o 10").toEqual([[2, null, {}]]);
      expect(await dadosCad(c, fx)).toEqual({ [rot]: { de: 10, para: null } });
      // encolhe 2 → 1, as duas conferidas
      await semear(c, fx, { etq: [[fx.etqX, null, 1, 10], [fx.etqX, null, 1, 20]] });
      l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 1 })]);
      expect(parE(l, fx.etqX)).toEqual([[1, null, {}]]);
      expect(await dadosCad(c, fx)).toEqual({ [rot]: { de: 30, para: null } });
      // cresce 1 → 2 (a conferida de antes não pode ficar numa só das linhas novas)
      await semear(c, fx, { etq: [[fx.etqX, null, 1, 10, { "40|M": 10 }]] });
      l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 1 }), pEtq(fx.etqX, { consumo: 1 })]);
      expect(parE(l, fx.etqX)).toEqual([[1, null, {}], [1, null, {}]]);
      expect(await dadosCad(c, fx)).toEqual({ [rot]: { de: 10, para: null } });
      // mistura (uma linha vazia, uma conferida) e o nº muda: resultado vazio
      await semear(c, fx, { etq: [[fx.etqX, null, 1, null], [fx.etqX, null, 1, 30]] });
      l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 1 })]);
      expect(parE(l, fx.etqX)).toEqual([[1, null, {}]]);
      expect(await dadosCad(c, fx)).toEqual({ [rot]: { de: 30, para: null } });
      // ninguém conferiu (as 2 vazias): continua vazio e não há o que registrar
      await semear(c, fx, { etq: [[fx.etqX, null, 1, null], [fx.etqX, null, 1, null]] });
      l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 1 })]);
      expect(parE(l, fx.etqX)).toEqual([[1, null, {}]]);
      expect(await dadosCad(c, fx)).toBeNull();
    });
  });

  it("(c) insumo, CAD JÁ cortado, o nº de linhas mudou: o total conferido vai na 1ª linha, as outras 0, o \"por tamanho\" soma na 1ª; a Auditoria registra a junção; a soma não muda", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c, { cortado: true });
      const rot = `${fx.etqXNome} — a enviar (linhas do par mudaram)`;
      // junta 2 linhas em 1 (caso 3 da revisão: 50 e 30 → 80, não 30)
      await semear(c, fx, { etq: [[fx.etqX, null, 1, 50, { "40|M": 30, "42|G": 20 }], [fx.etqX, null, 1, 30, { "40|M": 10 }]] });
      let l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 1 })]);
      expect(parE(l, fx.etqX)).toEqual([[1, 80, { "40|M": 40, "42|G": 20 }]]);
      expect(await dadosCad(c, fx)).toEqual({ [rot]: { de: "50 + 30", para: "80" } });
      // 1 linha vira 3: o total na 1ª (consumo, posição), 0 nas outras
      await semear(c, fx, { etq: [[fx.etqX, null, 1, 50, { "40|M": 50 }]] });
      l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 1 }), pEtq(fx.etqX, { consumo: 1 }), pEtq(fx.etqX, { consumo: 2 })]);
      expect(parE(l, fx.etqX)).toEqual([[1, 0, {}], [1, 50, { "40|M": 50 }], [2, 0, {}]]);
      expect(await dadosCad(c, fx)).toEqual({ [rot]: { de: "50", para: "50 + 0 + 0" } });
      // mistura (uma vazia, uma conferida): soma SÓ o que foi conferido
      await semear(c, fx, { etq: [[fx.etqX, null, 1, null], [fx.etqX, null, 1, 30]] });
      l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 1 })]);
      expect(parE(l, fx.etqX)).toEqual([[1, 30, {}]]);
      expect(await dadosCad(c, fx)).toEqual({ [rot]: { de: "30 + vazio", para: "30" } });
      // ninguém conferiu: tudo vazio, sem Auditoria
      await semear(c, fx, { etq: [[fx.etqX, null, 1, null], [fx.etqX, null, 1, null]] });
      l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 1 })]);
      expect(parE(l, fx.etqX)).toEqual([[1, null, {}]]);
      expect(await dadosCad(c, fx)).toBeNull();
      // o mesmo nº de linhas em CAD cortado segue a regra (a): nada é somado
      await semear(c, fx, { etq: [[fx.etqX, null, 1, 50], [fx.etqX, null, 2, 30]] });
      l = await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 1 }), pEtq(fx.etqX, { consumo: 2 })]);
      expect(parE(l, fx.etqX)).toEqual([[1, 50, {}], [2, 30, {}]]);
      expect(await dadosCad(c, fx)).toBeNull();
    });
  });

  it("M3 insumo: a COR faz parte do par — cada cor guarda a SUA conferência; trocar a cor de uma linha = par novo (vazio) + o par antigo vai à Auditoria; sem cor ≠ com cor", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c);
      const cores = (await c.query(`select id, nome from public.cores where tenant_id = $1 order by id limit 3`, [T])).rows as { id: string; nome: string }[];
      expect(cores.length).toBe(3);
      const [c1, c2, c3] = cores;
      // mesma cor, mesmo consumo, valores diferentes por cor: se a chave do par ignorasse a cor, os valores se trocariam (a lista do par sai do maior para o menor)
      await semear(c, fx, { etq: [[fx.etqX, c1.id, 1, 10, { "40|M": 10 }], [fx.etqX, c2.id, 1, 20, { "42|G": 20 }]] });
      const corDe = async (cad: string) =>
        new Map((await c.query(`select cor_id, quantidade_enviar q, enviar_por_tamanho t from public.cad_etiquetas where cad_id = $1`, [cad])).rows.map((r: any) => [r.cor_id as string, [num(r.q), r.t] as [number | null, object]]));
      await salva(c, fx, [], [pEtq(fx.etqX, { cor_id: c1.id }), pEtq(fx.etqX, { cor_id: c2.id })]);
      let m = await corDe(fx.cad);
      expect(m.get(c1.id), "cor 1 fica com o 10").toEqual([10, { "40|M": 10 }]);
      expect(m.get(c2.id), "cor 2 fica com o 20").toEqual([20, { "42|G": 20 }]);
      expect(await dadosCad(c, fx)).toBeNull();
      // a cor 2 vira a cor 3: a cor 3 é par NOVO (vazio), a cor 2 saiu (20 → null na Auditoria), a cor 1 não muda
      await semear(c, fx, { etq: [[fx.etqX, c1.id, 1, 10], [fx.etqX, c2.id, 1, 20]] });
      await salva(c, fx, [], [pEtq(fx.etqX, { cor_id: c1.id }), pEtq(fx.etqX, { cor_id: c3.id })]);
      m = await corDe(fx.cad);
      expect(m.get(c1.id)![0]).toBe(10);
      expect(m.get(c3.id)![0], "par novo = vazio").toBeNull();
      expect(m.has(c2.id)).toBe(false);
      expect(await dadosCad(c, fx)).toEqual({ [`${fx.etqXNome} · ${c2.nome} — a enviar`]: { de: 20, para: null } });
      // sem cor ≠ com cor: o par (X, sem cor) saiu e (X, cor 1) é novo
      await semear(c, fx, { etq: [[fx.etqX, null, 1, 7]] });
      await salva(c, fx, [], [pEtq(fx.etqX, { cor_id: c1.id })]);
      m = await corDe(fx.cad);
      expect(m.get(c1.id)![0]).toBeNull();
      expect(await dadosCad(c, fx)).toEqual({ [`${fx.etqXNome} — a enviar`]: { de: 7, para: null } });
    });
  });

  // ─────────────── AVIAMENTO ───────────────
  it("(a)(b)(c) aviamento (grupo aviamento × variante): mesmo nº de linhas casa por consumo; mudou e não cortado = vazio + Auditoria; mudou e cortado = total na 1ª linha, 0 nas outras + Auditoria", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      let fx = await fixture(c);
      const rotA = `${fx.aviANome} · Sem variante — a separar`;
      const q = (l: Awaited<ReturnType<typeof linhas>>) => parA(l, fx.aviA).map((r) => [r.numero, r.q]);
      // (a) mesmo nº: a linha vazia segue vazia, a conferida segue o consumo (a tela reordena e troca o consumo de uma linha)
      await semear(c, fx, { avi: [[fx.aviA, null, 1, 12], [fx.aviA, null, 2, null]] });
      let l = await salva(c, fx, [pAvi(fx.aviA, 1, { consumo: 2 }), pAvi(fx.aviA, 2, { consumo: 3 })], []);
      expect(q(l), "consumo 2 casa com a linha vazia; a sobra (3) herda a de consumo 1").toEqual([[1, null], [2, 12]]);
      expect(await dadosCad(c, fx)).toBeNull();
      await semear(c, fx, { avi: [[fx.aviA, null, 1, 12], [fx.aviA, null, 1, 0]] });
      l = await salva(c, fx, [pAvi(fx.aviA, 1), pAvi(fx.aviA, 2)], []);
      expect(q(l), "jeito da Explosão (total na 1ª, 0 na outra) fica como está").toEqual([[1, 12], [2, 0]]);
      expect(await dadosCad(c, fx)).toBeNull();
      // (b) CAD não cortado, nº mudou: vazio nas linhas do grupo + Auditoria
      await semear(c, fx, { avi: [[fx.aviA, null, 1, 12], [fx.aviA, null, 1, 0]] });
      l = await salva(c, fx, [pAvi(fx.aviA, 1)], []);
      expect(q(l)).toEqual([[1, null]]);
      expect(await dadosCad(c, fx)).toEqual({ [rotA]: { de: 12, para: null } });
      await semear(c, fx, { avi: [[fx.aviA, null, 1, 12]] });
      l = await salva(c, fx, [pAvi(fx.aviA, 1), pAvi(fx.aviA, 2), pAvi(fx.aviA, 3)], []);
      expect(q(l)).toEqual([[1, null], [2, null], [3, null]]);
      expect(await dadosCad(c, fx)).toEqual({ [rotA]: { de: 12, para: null } });
      await semear(c, fx, { avi: [[fx.aviA, null, 1, null], [fx.aviA, null, 1, 4]] });
      l = await salva(c, fx, [pAvi(fx.aviA, 1)], []);
      expect(q(l), "mistura vazio/conferido e o nº mudou: vazio").toEqual([[1, null]]);
      expect(await dadosCad(c, fx)).toEqual({ [rotA]: { de: 4, para: null } });
      // (c) CAD cortado, nº mudou: o total conferido na 1ª linha, 0 nas outras, Auditoria da junção
      fx = await fixture(c, { cortado: true });
      const rotC = `${fx.aviANome} · Sem variante — a separar (linhas do par mudaram)`;
      await semear(c, fx, { avi: [[fx.aviA, null, 1, 12], [fx.aviA, null, 1, 5]] });
      l = await salva(c, fx, [pAvi(fx.aviA, 1)], []);
      expect(q(l)).toEqual([[1, 17]]);
      expect(await dadosCad(c, fx)).toEqual({ [rotC]: { de: "12 + 5", para: "17" } });
      await semear(c, fx, { avi: [[fx.aviA, null, 1, 12]] });
      l = await salva(c, fx, [pAvi(fx.aviA, 1), pAvi(fx.aviA, 2)], []);
      expect(q(l)).toEqual([[1, 12], [2, 0]]);
      expect(await dadosCad(c, fx)).toEqual({ [rotC]: { de: "12", para: "12 + 0" } });
      await semear(c, fx, { avi: [[fx.aviA, null, 1, null], [fx.aviA, null, 1, 4]] });
      l = await salva(c, fx, [pAvi(fx.aviA, 1)], []);
      expect(q(l), "soma só o conferido").toEqual([[1, 4]]);
      expect(await dadosCad(c, fx)).toEqual({ [rotC]: { de: "4 + vazio", para: "4" } });
      await semear(c, fx, { avi: [[fx.aviA, null, 1, null], [fx.aviA, null, 1, null]] });
      l = await salva(c, fx, [pAvi(fx.aviA, 1)], []);
      expect(q(l), "ninguém conferiu: vazio").toEqual([[1, null]]);
      expect(await dadosCad(c, fx)).toBeNull();
    });
  });

  it("(c) × BAIXA do estoque, CAD cortado: no INSUMO a baixa não muda quando as linhas do par são juntadas ou desdobradas (COM \"por tamanho\" e SEM, 4 casos); no AVIAMENTO, SEM a 440000 o core lê o 0 como \"cai na planejada\" e a baixa muda (12 → 16, 16 → 12); COM a 440000 baixa só o informado e NÃO muda (12 → 12)", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c, { cortado: true });
      // INSUMO junta 2 linhas em 1 (com "por tamanho") e desdobra 1 em 3: a baixa de X é a mesma antes e depois
      await semear(c, fx, { etq: [[fx.etqX, null, 1, 50, { "40|M": 30, "42|G": 20 }], [fx.etqX, null, 1, 30, { "40|M": 10 }]] });
      let antes = await baixaDoCad(c, fx);
      await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 1 })]);
      let depois = await baixaDoCad(c, fx);
      expect(antes.X, "o CAD cortado baixa o \"por tamanho\" quando existe (30 + 20 da 1ª linha, 10 da 2ª; o 80 do total não conta)").toBe(60);
      expect(depois.X, "juntar as linhas do insumo não muda a baixa").toBe(antes.X);
      await semear(c, fx, { etq: [[fx.etqX, null, 1, 50, { "40|M": 50 }]] });
      antes = await baixaDoCad(c, fx);
      await salva(c, fx, [], [pEtq(fx.etqX, { consumo: 1 }), pEtq(fx.etqX, { consumo: 1 }), pEtq(fx.etqX, { consumo: 2 })]);
      depois = await baixaDoCad(c, fx);
      expect(antes.X).toBe(50);
      expect(depois.X, "desdobrar 1 linha do insumo em 3 não muda a baixa").toBe(antes.X);
      // P2 da re-revisão da 430000: o caso REAL do insumo — SEM "por tamanho" (nenhuma tela o preenche hoje): a baixa é o "a enviar" e a soma do par não muda ao juntar/desdobrar
      const semTam = async (rotulo: string, linhas: LE[], payload: any[], esperado: number) => {
        await semear(c, fx, { etq: linhas });
        const a = await baixaDoCad(c, fx);
        await salva(c, fx, [], payload);
        const d = await baixaDoCad(c, fx);
        expect([a.X, d.X], rotulo).toEqual([esperado, esperado]);
      };
      await semTam("50 + 30 juntam em 80", [[fx.etqX, null, 1, 50], [fx.etqX, null, 1, 30]], [pEtq(fx.etqX, { consumo: 1 })], 80);
      await semTam("10,5 + 10,5 juntam em 21", [[fx.etqX, null, 1, 10.5], [fx.etqX, null, 1, 10.5]], [pEtq(fx.etqX, { consumo: 1 })], 21);
      await semTam("25,75 desdobrado em 3 linhas", [[fx.etqX, null, 1, 25.75]], [pEtq(fx.etqX, { consumo: 1 }), pEtq(fx.etqX, { consumo: 1 }), pEtq(fx.etqX, { consumo: 2 })], 25.75);
      await semTam("30 + vazio juntam em 30 (o vazio não conta)", [[fx.etqX, null, 1, 30], [fx.etqX, null, 1, null]], [pEtq(fx.etqX, { consumo: 1 })], 30);
      // AVIAMENTO: desdobra 1 linha em 2 (a 2ª fica com 0, jeito da Explosão) e junta [12, 0] em [12]. Sem a 440000 o core lê NULLIF(separar, 0): a linha com 0 baixa a PLANEJADA dela (4) e a baixa muda;
      // com a 440000 baixa só o informado: não muda. Os dois estados no MESMO teste (o gancho LOSSG_TXN=1 já traz a 440000: aí só o 2º vale).
      const cenarioAvi = async () => {
        await semear(c, fx, { avi: [[fx.aviA, null, 1, 12]] });
        const a1 = await baixaDoCad(c, fx);
        await salva(c, fx, [pAvi(fx.aviA, 1), pAvi(fx.aviA, 2)], []);
        const d1 = await baixaDoCad(c, fx);
        await semear(c, fx, { avi: [[fx.aviA, null, 1, 12], [fx.aviA, null, 1, 0]] });
        const a2 = await baixaDoCad(c, fx);
        await salva(c, fx, [pAvi(fx.aviA, 1)], []);
        const d2 = await baixaDoCad(c, fx);
        return { cresce: [a1.A, d1.A], encolhe: [a2.A, d2.A] };
      };
      if (!(await todasEm(c, R440, "depois"))) {
        expect(await cenarioAvi(), "SEM a 440000: o 0 baixa a planejada (resultado medido, não é bug da 430000)").toEqual({ cresce: [12, 16], encolhe: [16, 12] });
        await preparo(c, () => aplica440(c));
      }
      expect(await todasEm(c, R440, "depois")).toBe(true);
      expect(await cenarioAvi(), "COM a 440000: baixa só o informado — desdobrar ou juntar as linhas do par não muda a baixa").toEqual({ cresce: [12, 12], encolhe: [12, 12] });
    });
  });

  it("M3 aviamento: a VARIANTE faz parte do grupo — cada variante guarda a SUA conferência; trocar a variante de uma linha = grupo novo (vazio) + o antigo vai à Auditoria; sem variante ≠ com variante", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c);
      const cores = (await c.query(`select id, nome from public.cores where tenant_id = $1 order by id limit 3`, [T])).rows as { id: string; nome: string }[];
      expect(cores.length).toBe(3);
      const vars = await preparo(c, async () => {
        const out: string[] = [];
        for (const cor of cores) {
          out.push(await idDe(c, `insert into public.variantes_aviamento (tenant_id, aviamento_id, cor_id) values ($1, $2, $3) returning id`, [T, fx.aviA, cor.id]));
        }
        return out;
      });
      const [v1, v2, v3] = vars;
      const porVar = async () => new Map((await c.query(`select variante_aviamento_id v, quantidade_separar q from public.cad_aviamentos where cad_id = $1`, [fx.cad])).rows.map((r: any) => [r.v as string | null, num(r.q)]));
      // valores diferentes por variante (v1 = 12, v2 = 30, mesmo consumo): se a chave do grupo ignorasse a variante, v1 receberia o 30 (a lista do grupo sai do maior para o menor)
      await semear(c, fx, { avi: [[fx.aviA, v1, 1, 12], [fx.aviA, v2, 1, 30]] });
      await salva(c, fx, [pAvi(fx.aviA, 1, { variante_aviamento_id: v1 }), pAvi(fx.aviA, 2, { variante_aviamento_id: v2 })], []);
      let m = await porVar();
      expect(m.get(v1), "v1 fica com o 12").toBe(12);
      expect(m.get(v2), "v2 fica com o 30").toBe(30);
      expect(await dadosCad(c, fx)).toBeNull();
      // v2 vira v3: v3 é grupo NOVO (vazio) e v2 saiu (30 → null)
      await semear(c, fx, { avi: [[fx.aviA, v1, 1, 12], [fx.aviA, v2, 1, 30]] });
      await salva(c, fx, [pAvi(fx.aviA, 1, { variante_aviamento_id: v1 }), pAvi(fx.aviA, 2, { variante_aviamento_id: v3 })], []);
      m = await porVar();
      expect(m.get(v1)).toBe(12);
      expect(m.get(v3), "grupo novo = vazio").toBeNull();
      expect(m.has(v2)).toBe(false);
      expect(await dadosCad(c, fx)).toEqual({ [`${fx.aviANome} · ${cores[1].nome} — a separar`]: { de: 30, para: null } });
      // sem variante ≠ com variante
      await semear(c, fx, { avi: [[fx.aviA, null, 1, 9]] });
      await salva(c, fx, [pAvi(fx.aviA, 1, { variante_aviamento_id: v1 })], []);
      m = await porVar();
      expect(m.get(v1)).toBeNull();
      expect(await dadosCad(c, fx)).toEqual({ [`${fx.aviANome} · Sem variante — a separar`]: { de: 9, para: null } });
    });
  });

  it("M5: 2 grupos com o MESMO rótulo na Auditoria não se sobrepõem — o 2º ganha \" (2)\" como na `_explosao_foto`", async () => {
    await withTx(async (c) => {
      await aplica430(c);
      const fx = await fixture(c);
      // 2 variantes do mesmo aviamento SEM cor nem apelido e com o MESMO nome: o rótulo é igual ("<aviamento> · Dup — a separar")
      const [va, vb] = await preparo(c, async () => [
        await idDe(c, `insert into public.variantes_aviamento (tenant_id, aviamento_id, nome_variante) values ($1, $2, 'Dup') returning id`, [T, fx.aviA]),
        await idDe(c, `insert into public.variantes_aviamento (tenant_id, aviamento_id, nome_variante) values ($1, $2, 'Dup') returning id`, [T, fx.aviA]),
      ]);
      await semear(c, fx, { avi: [[fx.aviA, va, 1, 3], [fx.aviA, vb, 1, 4]] });
      await salva(c, fx, [], []); // os dois grupos saem do BOM
      const d = (await dadosCad(c, fx))!;
      const rot = `${fx.aviANome} · Dup — a separar`;
      expect(Object.keys(d).sort(), JSON.stringify(d)).toEqual([rot, `${rot} (2)`].sort());
      expect([d[rot].de, d[`${rot} (2)`].de].sort(), "nenhum dos 2 valores se perde").toEqual([3, 4]);
      expect(d[rot].para).toBeNull();
      expect(d[`${rot} (2)`].para).toBeNull();
    });
  });
});

describe.skipIf(!RODA)("430000 explosao_gravadores — par repetido, chave LIGADA, recebimento do comprado (BOM do produto = linhas novas)", () => {
  for (const tipo of ["pa", "imp"] as const) {
    const nome = tipo === "pa" ? "produto acabado" : "importado";
    it(`${nome}: (b) CAD não cortado e o BOM do par ENCOLHEU (X: 2 → 1 linha) — o par fica VAZIO, X e Y (saiu) vão à Auditoria`, async () => {
      await withTx(async (c) => {
        await aplica430(c);
        const fx = await fixture(c, { a: [5, 0], b: 7 });
        const cp = await comprado(c, tipo, fx, { cad: true }); // CAD: X c2 = 30 (por tamanho 40|M:4), X c3 = 0, Y c1 = 12; BOM: X c2, X c3, Z
        await preparo(c, async () => {
          await c.query(`delete from public.modelo_etiquetas where modelo_id = $1 and numero = 2`, [fx.modelo]); // tira a linha X de consumo 3
          await c.query(`delete from public.audit_log where registro_id = $1`, [fx.modelo]);
        });
        await comoUsuario(c);
        await comChaveLigada(c, async () => {
          ok(await tenta(c, () => receber(c, cp, 8, 1)));
        });
        const l = await linhas(c, fx.cad);
        expect(parE(l, fx.etqX), "X ficou com 1 linha: VAZIA (não herda o 30)").toEqual([[2, null, {}]]);
        expect(so(l, fx.etqZ).map((r) => [r.q, r.tam])).toEqual([[null, {}]]);
        const ev = await auditoria(c, fx.modelo, "Explosão");
        expect(ev, JSON.stringify(ev)).toHaveLength(1);
        expect(ev[0].dados).toEqual({
          [`${fx.etqXNome} — a enviar`]: { de: 30, para: null },
          [`${fx.etqYNome} — a enviar`]: { de: 12, para: null },
        });
      });
    });

    it(`${nome}: (c) CAD JÁ cortado e o BOM do par encolheu — o total (30) vai na linha que ficou, com o "por tamanho" somado; Auditoria registra a junção`, async () => {
      await withTx(async (c) => {
        await aplica430(c);
        const fx = await fixture(c, { a: [5, 0], b: 7, cortado: true });
        const cp = await comprado(c, tipo, fx, { cad: true });
        await preparo(c, async () => {
          await c.query(`delete from public.modelo_etiquetas where modelo_id = $1 and numero = 2`, [fx.modelo]);
          await c.query(`delete from public.audit_log where registro_id = $1`, [fx.modelo]);
        });
        await comoUsuario(c);
        await comChaveLigada(c, async () => {
          ok(await tenta(c, () => receber(c, cp, 8, 1)));
        });
        const l = await linhas(c, fx.cad);
        expect(parE(l, fx.etqX)).toEqual([[2, 30, { "40|M": 4 }]]);
        const ev = await auditoria(c, fx.modelo, "Explosão");
        expect(ev, JSON.stringify(ev)).toHaveLength(1);
        expect(ev[0].dados).toEqual({
          [`${fx.etqXNome} — a enviar (linhas do par mudaram)`]: { de: "30 + 0", para: "30" },
          [`${fx.etqYNome} — a enviar`]: { de: 12, para: null },
        });
      });
    });

    it(`${nome}: (a) o BOM do par com o MESMO nº de linhas e o consumo da 2ª linha trocado (3 → 4): a linha de consumo 2 segue com o 30, a nova herda o 0 pela posição; sem Auditoria do X`, async () => {
      await withTx(async (c) => {
        await aplica430(c);
        const fx = await fixture(c, { a: [5, 0], b: 7 });
        const cp = await comprado(c, tipo, fx, { cad: true });
        await preparo(c, async () => {
          await c.query(`update public.modelo_etiquetas set consumo = 4 where modelo_id = $1 and numero = 2`, [fx.modelo]);
          await c.query(`delete from public.audit_log where registro_id = $1`, [fx.modelo]);
        });
        await comoUsuario(c);
        await comChaveLigada(c, async () => {
          ok(await tenta(c, () => receber(c, cp, 8, 1)));
        });
        const l = await linhas(c, fx.cad);
        expect(parE(l, fx.etqX)).toEqual([[2, 30, { "40|M": 4 }], [4, 0, {}]]);
        const ev = await auditoria(c, fx.modelo, "Explosão");
        expect(ev, JSON.stringify(ev)).toHaveLength(1);
        expect(ev[0].dados, "só o Y saiu").toEqual({ [`${fx.etqYNome} — a enviar`]: { de: 12, para: null } });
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
    // 430000: md5 EXATO das 5 funções (a versão fechada, c68132c4), lidos de LOSSG_REG: o ANTES (recusa "aplique a 430000") e o DEPOIS (exigido) estão na guarda, na pós-condição e no cabeçalho
    for (const [sig, m] of Object.entries(R430.MD5)) {
      expect(txt, `ANTES de ${sig}`).toContain(m.antes!);
      expect(txt, `DEPOIS de ${sig}`).toContain(m.depois);
    }
    // 440000: reconhecida pelo que ela FAZ (a baixa só do informado, no core), NÃO pelo md5 (extrato e fn_estoque_mov_log ainda podem ser regerados): nenhum md5 dela entra
    for (const x of Object.values(R440.MD5)) {
      expect(txt, "não fixa o md5 da 440000").not.toContain(x.depois);
      expect(txt, "não fixa o md5 da 440000").not.toContain(x.antes!);
    }
    expect(txt).toContain("SUM(COALESCE(ca.quantidade_separar, 0))");
  });

  it("RAISE de P0001 em ASCII (lossg450_*), a ordem de volta e a causa certa da 430000 estão ditas no cabeçalho; o `_down` diz que a volta é inteira, sem pausa", () => {
    for (const rel of [A450.mig, A450.down]) {
      const txt = lerArq(rel);
      for (const m of txt.matchAll(/RAISE (EXCEPTION|NOTICE) '(lossg450[^']*)'/g)) expect(m[2], m[0]).toMatch(/^[\x20-\x7e]*$/);
      expect(txt, rel).not.toMatch(/^\s*(CREATE TABLE|ALTER TABLE|DROP |CREATE (UNIQUE )?INDEX|CREATE TRIGGER|INSERT |UPDATE |DELETE )/m);
      expect((txt.match(/^CREATE OR REPLACE FUNCTION /gm) ?? []).length, rel).toBe(1);
    }
    const plano = (rel: string) => lerArq(rel).replace(/\n--\s*/g, " "); // o cabeçalho com as quebras de linha dos comentários desfeitas
    const ida = lerArq(A450.mig);
    expect(ida).toMatch(/ORDEM DE VOLTA[\s\S]*450000_down[\s\S]*ANTES de voltar o SITE/);
    expect(ida).toMatch(/430000_down/);
    expect(ida).toMatch(/reaplicar a 430000 com a chave ligada recusa com "aplique a 420000"/);
    expect(ida).toMatch(/lossg450_dep/);
    const volta = lerArq(A450.down);
    expect(volta).toMatch(/sem pausa/);
    expect(volta).toMatch(/site antigo n[aã]o salva a Explosao/i);
    expect(volta).toMatch(/NOTICE/);
    // M2: a ordem COMPLETA da frente (a 450000 não segue a ordem do número) e a volta ao contrário, com a 450000_down primeiro e o SITE logo depois
    const ORDEM_IDA = "380000 -> 400000 -> 410000 -> 420000 -> 430000 -> 440000 -> 460000 -> 469000 -> 470000 -> 480000 -> 500000 -> 510000 -> SITE -> 450000";
    const ORDEM_VOLTA = "510000_down -> 500000_down -> 480000_down -> 470000_down -> 469000_down -> 460000_down -> 440000_down -> 430000_down -> 420000_down -> 410000_down -> 400000_down -> 380000_down";
    expect(plano(A450.mig)).toContain(ORDEM_IDA);
    expect(plano(A450.mig)).toContain(ORDEM_VOLTA);
    expect(plano(A450.mig)).toMatch(/450000_down \(esta\) PRIMEIRO - ANTES de voltar o SITE/);
    expect(plano(A450.down)).toContain(ORDEM_VOLTA);
    expect(plano(A450.down)).toMatch(/450000_down \(este\) PRIMEIRO, o SITE logo depois/);
    // 430000 por md5 exato: a mensagem de "texto inesperado" diz que as 2 versões anteriores NÃO servem
    expect(plano(A450.mig)).toMatch(/versao FECHADA do commit c68132c4/);
    expect(plano(A450.mig)).toMatch(/as 2 versoes anteriores da 430000/);
    // I1: a volta decide a baixa ANTES do site; I2: o conferido também se perde; M1: card do Desenvolvimento
    const dn = plano(A450.down);
    expect(dn).toMatch(/DECIDA ANTES DE VOLTAR O SITE/);
    expect(dn).toMatch(/MESMA CONTA da guarda \(c\) da 440000_down/);
    expect(dn).toMatch(/SET de SESSAO com nome proprio \(NAO SET LOCAL/);
    expect(dn).toContain("app.confirmo_baixa_voltar_450000");
    expect(dn).not.toContain("SET LOCAL app.confirmo_baixa_voltar"); // SET LOCAL dado antes do arquivo (que tem o próprio BEGIN) chega vazio: só o SET de sessão vale
    expect(dn).toMatch(/O NUMERO CONFERIDO TAMBEM SE PERDE/);
    expect(dn).toContain("lossg_conferidos_antes_da_volta.sql");
    expect(dn).toMatch(/CARD AINDA NO DESENVOLVIMENTO COM LINHA VAZIA[\s\S]*enviado_cad falso/);
  });

  it("consulta `lossg_conferidos_antes_da_volta.sql`: SÓ LEITURA, um único SELECT (sem ponto e vírgula, sem meta-comando), com as colunas loja, ref, produto, tipo, item, variante/cor, conferido, planejada e cortado", () => {
    const q = lerArq("supabase/consultas/lossg_conferidos_antes_da_volta.sql");
    const corpo = q.split("\n").filter((l) => !l.startsWith("--")).join("\n");
    expect(corpo.trim().toLowerCase().startsWith("select")).toBe(true);
    expect(corpo, "um único comando: sem ponto e vírgula").not.toContain(";");
    expect(corpo, "sem meta-comando do psql").not.toMatch(/^\s*\\/m);
    expect(corpo, "só leitura").not.toMatch(/\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy)\b/i);
    for (const col of ["loja", "ref", "produto", "card_na_explosao", "cad_cortado", "tipo", "item", "variante_ou_cor", "conferido", "planejada_gravada", "por_tamanho", "difere_da_planejada", "cad_id"]) {
      expect(corpo, col).toMatch(new RegExp(`\\b${col}\\b`));
    }
    expect(q).toMatch(/GUARDAR ANTES de voltar/);
  });
});

// ───────────────────────────────────────────────── harness da 450000 (por arquivo, sem `tenant_config`) ─────────────────────────────────────────────────
const chaveValor = async (c: Client) => (await um<{ v: boolean }>(c, `select public._explosao_semente_vazia() v`)).v;
async function aplica440(c: Client) {
  await aplica430(c);
  if (await todasEm(c, R440, "depois")) return;
  await isolaLinhasQueMudariamABaixa(c); // a ida da 440000 recusa (`lossg_baixa_mudaria`) com as 2 linhas da Loja Debugger 64-A da cópia; isoladas NA txn do teste (nada é apagado da cópia)
  try {
    await aplicarArquivo(c, A440.mig);
  } finally {
    await zeraTravas(c);
  }
}
async function aplica450(c: Client) {
  await aplica440(c);
  await isolaLinhasQueMudariamABaixa(c); // idem: as guardas de dados do `_down` da 450000 (2 linhas da Loja Debugger 64-A) não preemptam as guardas de chave que estes testes provam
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
/**
 * Quantas linhas de aviamento de CAD JÁ cortado fariam a 440000_down PARAR (conferido 0 ou vazio, com planejada diferente de 0). Escrita de OUTRO jeito que a da guarda (que usa
 * `COALESCE(NULLIF(q,0), enviar, 0) <> COALESCE(q,0)`): linha com `q` vazio ou 0 e planejada ≠ 0 — a conta que os dois lados têm de dar igual.
 */
const nParam = async (c: Client) =>
  Number((await um<{ n: string }>(c,
    `select count(*)::text n from public.cad_aviamentos ca
      where ca.aviamento_id is not null
        and exists (select 1 from public.cad k where k.id = ca.cad_id and k.enviado_corte)
        and coalesce(ca.quantidade_separar, 0) = 0
        and coalesce(ca.quantidade_enviar, 0) <> 0`)).n);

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
      // 3b) texto que NAO e o de antes nem o da versao FECHADA da 430000 (uma das 2 versoes anteriores, ou outra frente por cima): recusa como inesperado e diz qual versao aplicar - em cada uma das 5
      for (const sig of CINCO) {
        const def430 = (await um<{ d: string }>(c, `select pg_get_functiondef($1::regprocedure) d`, [sig])).d;
        const alterada = def430.replace("AS $function$\n", "AS $function$\n-- versao anterior da 430000\n");
        expect(alterada, `${sig}: o texto de teste tem de diferir`).not.toBe(def430);
        await c.query("SAVEPOINT gv_450g");
        await c.query(alterada);
        const e3b = await recusa(c, () => aplicarArquivo(c, A450.mig));
        expect((e3b as any).code).toBe("P0001");
        expect(e3b.message, sig).toContain(`lossg450_dep: ${sig} com texto inesperado (md5 `);
        expect(e3b.message).toMatch(/pode ser uma versao ANTERIOR da 430000 .*aplique a versao fechada \(c68132c4\) da 430000 antes; nada mudou$/);
        expect(e3b.message).toMatch(/^[\x20-\x7e]*$/);
        await c.query("ROLLBACK TO SAVEPOINT gv_450g");
        await c.query("RELEASE SAVEPOINT gv_450g");
      }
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

  it("`_down` conta as linhas NULL que ficam e avisa por NOTICE (separando CAD já cortado e card ainda no Desenvolvimento, e dizendo o que fica CONFERIDO exposto); não apaga nem muda NENHUMA linha", async () => {
    await withTx(async (c) => {
      await aplica450(c);
      // A: card AINDA NO DESENVOLVIMENTO (modelos.enviado_cad falso), CAD não cortado — grupo A (2 linhas) vazio, B = 7 (conferido), insumo X vazio, Y = 3 (conferido).
      // B: card na Explosão, CAD cortado — A (2 linhas) e B vazios, X vazio, Y vazio mas com "por tamanho" (NÃO conta como vazio; conta como conferido)
      const fa = await fixture(c, { a: [null, null], b: 7, x: null, y: 3 });
      const fb = await fixture(c, { a: [null, null], b: null, x: null, y: null, yPorTam: true, cortado: true, enviadoCad: true });
      const cont = async () =>
        um<Record<"lin" | "lin_c" | "grp" | "etq" | "etq_c" | "lin_d" | "etq_d" | "c_grp" | "c_grp_c" | "c_etq" | "c_etq_c", string>>(
          c, `select
                (select count(*) from public.cad_aviamentos where aviamento_id is not null and quantidade_separar is null)::text lin,
                (select count(*) from public.cad_aviamentos ca join public.cad k on k.id = ca.cad_id where ca.aviamento_id is not null and ca.quantidade_separar is null and k.enviado_corte)::text lin_c,
                (select count(*) from (select 1 from public.cad_aviamentos where aviamento_id is not null group by cad_id, aviamento_id, variante_aviamento_id having count(quantidade_separar) = 0) g)::text grp,
                (select count(*) from public.cad_etiquetas where quantidade_enviar is null and coalesce(enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb)::text etq,
                (select count(*) from public.cad_etiquetas ce join public.cad k on k.id = ce.cad_id where ce.quantidade_enviar is null and coalesce(ce.enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb and k.enviado_corte)::text etq_c,
                (select count(*) from public.cad_aviamentos ca where ca.aviamento_id is not null and ca.quantidade_separar is null
                    and exists (select 1 from public.cad k join public.modelos m on m.id = k.modelo_id where k.id = ca.cad_id and m.enviado_cad is not true))::text lin_d,
                (select count(*) from public.cad_etiquetas ce where ce.quantidade_enviar is null and coalesce(ce.enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb
                    and exists (select 1 from public.cad k join public.modelos m on m.id = k.modelo_id where k.id = ce.cad_id and m.enviado_cad is not true))::text etq_d,
                (select count(*) from (select 1 from public.cad_aviamentos where aviamento_id is not null group by cad_id, aviamento_id, variante_aviamento_id having count(quantidade_separar) > 0) g)::text c_grp,
                (select count(*) from (select 1 from public.cad_aviamentos ca join public.cad k on k.id = ca.cad_id where ca.aviamento_id is not null
                    group by ca.cad_id, ca.aviamento_id, ca.variante_aviamento_id having count(ca.quantidade_separar) > 0 and bool_or(k.enviado_corte)) g)::text c_grp_c,
                (select count(*) from public.cad_etiquetas where quantidade_enviar is not null or coalesce(enviar_por_tamanho, '{}'::jsonb) <> '{}'::jsonb)::text c_etq,
                (select count(*) from public.cad_etiquetas ce join public.cad k on k.id = ce.cad_id where (ce.quantidade_enviar is not null or coalesce(ce.enviar_por_tamanho, '{}'::jsonb) <> '{}'::jsonb) and k.enviado_corte)::text c_etq_c`);
      const antes = await cont();
      const n = (x: string) => Number(x);
      expect(n(antes.lin)).toBeGreaterThanOrEqual(5);   // A: 2 + B: 3
      expect(n(antes.lin_c)).toBeGreaterThanOrEqual(3); // só as do CAD cortado
      expect(n(antes.grp)).toBeGreaterThanOrEqual(3);   // A: 1 grupo; B: 2 grupos
      expect(n(antes.etq)).toBeGreaterThanOrEqual(2);   // X de A e X de B (Y de B tem "por tamanho")
      expect(n(antes.etq_c)).toBeGreaterThanOrEqual(1);
      expect(n(antes.lin_d)).toBeGreaterThanOrEqual(2); // só as do card A (Desenvolvimento)
      expect(n(antes.etq_d)).toBeGreaterThanOrEqual(1);
      expect(n(antes.c_grp)).toBeGreaterThanOrEqual(1); // o grupo B do card A (7)
      expect(n(antes.c_etq)).toBeGreaterThanOrEqual(2); // Y de A (3) e Y de B ("por tamanho")
      expect(n(antes.c_etq_c)).toBeGreaterThanOrEqual(1);
      const nPara = await nParam(c);
      expect(nPara).toBeGreaterThanOrEqual(3);          // as 3 linhas vazias do CAD cortado de B: a 440000_down pararia nelas
      const retrato = async () => ({
        avi: (await c.query(`select id, quantidade_separar::text q, quantidade_enviar::text p from public.cad_aviamentos where cad_id = any ($1::uuid[]) order by id`, [[fa.cad, fb.cad]])).rows,
        etq: (await c.query(`select id, quantidade_enviar::text q, enviar_por_tamanho::text t from public.cad_etiquetas where cad_id = any ($1::uuid[]) order by id`, [[fa.cad, fb.cad]])).rows,
      });
      const rAntes = await retrato();
      // com linha que faz a 440000_down parar o `_down` só segue com a confirmação de SESSÃO (o teste da parada está logo abaixo)
      await c.query("SET app.confirmo_baixa_voltar_450000 = 'sim'");
      const { avisos } = await comAvisos(c, async () => {
        await aplicarArquivo(c, A450.down);
        await zeraTravas(c);
      });
      for (const a of avisos.filter((x) => x.includes("lossg450_down"))) expect(a).toMatch(/^[\x20-\x7e]*$/);
      // NOTICE 1: as linhas vazias que FICAM (formato original)
      const aviso = avisos.find((a) => a.includes("lossg450_down: chave DESLIGADA"));
      expect(aviso, JSON.stringify(avisos)).toBeDefined();
      const m = aviso!.match(/aviamento=(\d+) linha\(s\) em (\d+) grupo\(s\) \[(\d+) em CAD ja cortado\], insumo=(\d+) linha\(s\) \[(\d+) em CAD ja cortado\]/);
      expect(m, aviso).not.toBeNull();
      expect(m!.slice(1).map(Number)).toEqual([n(antes.lin), n(antes.grp), n(antes.lin_c), n(antes.etq), n(antes.etq_c)]);
      // NOTICE 2 (M1): as vazias de card que AINDA está no Desenvolvimento — o envio depois da volta não refaz o CAD, elas chegam vazias do mesmo jeito
      const aviso2 = avisos.find((a) => a.includes("card do Desenvolvimento"));
      expect(aviso2, JSON.stringify(avisos)).toBeDefined();
      const m2 = aviso2!.match(/card do Desenvolvimento \(modelos\.enviado_cad falso\) com linha vazia: aviamento=(\d+) linha\(s\), insumo=(\d+) linha\(s\)/);
      expect(m2, aviso2).not.toBeNull();
      expect(m2!.slice(1).map(Number)).toEqual([n(antes.lin_d), n(antes.etq_d)]);
      expect(aviso2).toMatch(/NAO o refaz/);
      // NOTICE 3 (I2): o que está CONFERIDO e fica exposto à troca pelo planejado (grupos de aviamento, linhas de insumo, cada um com os de CAD cortado)
      const aviso3 = avisos.find((a) => a.includes("CONFERIDO que fica exposto"));
      expect(aviso3, JSON.stringify(avisos)).toBeDefined();
      const m3 = aviso3!.match(/CONFERIDO que fica exposto: aviamento=(\d+) grupo\(s\) \[(\d+) em CAD ja cortado\], insumo=(\d+) linha\(s\) \[(\d+) em CAD ja cortado\]/);
      expect(m3, aviso3).not.toBeNull();
      expect(m3!.slice(1).map(Number)).toEqual([n(antes.c_grp), n(antes.c_grp_c), n(antes.c_etq), n(antes.c_etq_c)]);
      expect(aviso3).toContain("supabase/consultas/lossg_conferidos_antes_da_volta.sql");
      // NOTICE 4 (I1): passou com a confirmação, e diz quantas linhas a 440000_down vai parar
      const aviso4 = avisos.find((a) => a.includes("a 440000_down vai parar em"));
      expect(aviso4, JSON.stringify(avisos)).toBeDefined();
      expect(Number(aviso4!.match(/vai parar em (\d+) linha\(s\)/)![1])).toBe(nPara);
      expect(await retrato()).toEqual(rAntes);          // nada apagado, nada mudado: as linhas seguem NULL
      expect(await cont()).toEqual(antes);
      expect(await chaveValor(c)).toBe(false);
    });
  });

  it("I1: com a 440000 viva e linha de aviamento de CAD JÁ cortado com 0 digitado (ou vazio) e planejada > 0, a `450000_down` PARA antes de mudar qualquer coisa — o N é o MESMO da guarda (c) da 440000_down; só segue com o SET de SESSÃO; a 440000_down pede a confirmação DELA e a baixa então muda; sem linha que pare, passa sem confirmar", async () => {
    await withTx(async (c) => {
      await aplica450(c);
      const n0 = await nParam(c); // o que a cópia já tem (0 na cópia limpa)
      // (1) CAD cortado SEM linha que pare (conferido 5, 6 e 7 — nenhum zero) e CAD NÃO cortado com zeros: nenhum dos dois entra na conta
      await fixture(c, { a: [5, 6], b: 7, cortado: true, enviadoCad: true });
      await fixture(c, { a: [0, 0], b: 7, enviadoCad: true });
      expect(await nParam(c)).toBe(n0);
      // (2) CAD cortado conferido com 2 linhas em 0 (planejada 4): são 2 linhas a mais, e a baixa de aviamento A mudaria ao voltar
      const fd = await fixture(c, { a: [0, 0], b: 7, cortado: true, enviadoCad: true });
      const n1 = await nParam(c);
      expect(n1).toBe(n0 + 2);
      const estado = async () => ({
        chave: await md5De(c, SIG_CHAVE),
        core: await md5De(c, SIG_CORE_AVI),
        avi: (await c.query(`select id, quantidade_separar::text q, quantidade_enviar::text p from public.cad_aviamentos where cad_id = $1 order by id`, [fd.cad])).rows,
      });
      const e0 = await estado();
      expect(e0.chave).toBe(CHAVE_LIGADA);
      // a 450000_down PARA: P0001, o N da mensagem = o N independente, e diz as 2 saídas + o SET de sessão + a confirmação da 440000_down; nada mudou
      const parou = await recusa(c, () => aplicarArquivo(c, A450.down));
      expect((parou as any).code).toBe("P0001");
      expect(parou.message).toMatch(/^lossg450_down: (\d+) linha\(s\) de aviamento de CAD ja cortado/);
      expect(Number(parou.message.match(/^lossg450_down: (\d+) linha/)![1])).toBe(n1);
      expect(parou.message).toMatch(/decida ANTES de voltar o site: \(a\) .* ou \(b\) /);
      expect(parou.message).toContain("SET de SESSAO (nao SET LOCAL)");
      expect(parou.message).toContain("app.confirmo_baixa_voltar_450000='sim'");
      expect(parou.message).toContain("app.confirmo_baixa_voltar_440000");
      expect(parou.message).toMatch(/nada mudou$/);
      expect(parou.message).toMatch(/^[\x20-\x7e]*$/);
      expect(await estado()).toEqual(e0);
      // com outro valor que não "sim" (inclusive a confirmação da 440000_down, que é de OUTRO nome) continua parando
      await c.query("SET app.confirmo_baixa_voltar_450000 = 'nao'");
      await c.query("SET app.confirmo_baixa_voltar_440000 = 'sim'");
      expect((await recusa(c, () => aplicarArquivo(c, A450.down))).message).toMatch(/^lossg450_down: /);
      expect(await estado()).toEqual(e0);
      await c.query("RESET app.confirmo_baixa_voltar_440000");
      // com a confirmação de SESSÃO passa: a chave desliga e o NOTICE diz que a 440000_down vai parar no MESMO N
      await c.query("SET app.confirmo_baixa_voltar_450000 = 'sim'");
      const { avisos } = await comAvisos(c, async () => {
        await aplicarArquivo(c, A450.down);
        await zeraTravas(c);
      });
      expect(await chaveValor(c)).toBe(false);
      expect(await md5De(c, SIG_CORE_AVI), "a 450000_down não mexe na 440000").toBe(e0.core);
      expect((await estado()).avi, "nenhuma linha mudou").toEqual(e0.avi);
      expect(Number(avisos.find((a) => a.includes("a 440000_down vai parar em"))!.match(/vai parar em (\d+) linha\(s\)/)![1])).toBe(n1);
      // a 440000_down PARA no MESMO N (a guarda dela e a desta são a mesma conta) e pede a confirmação dela
      const e440 = await recusa(c, () => aplicarArquivo(c, A440.down));
      expect((e440 as any).code).toBe("P0001");
      expect(Number(e440.message.match(/^lossg440_down: (\d+) linhas de CAD cortado mudariam a baixa de aviamento ao voltar/)![1])).toBe(n1);
      expect(e440.message).toContain("app.confirmo_baixa_voltar_440000");
      expect(await todasEm(c, R440, "depois")).toBe(true);
      // a baixa que mudaria: Σ (planejada trocando o 0) nas linhas de CAD cortado do aviamento A, a mesma que a guarda contou
      const esperado = Number((await um<{ d: string | null }>(c,
        `select coalesce(sum(coalesce(nullif(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) - coalesce(ca.quantidade_separar, 0)), 0)::text d
           from public.cad_aviamentos ca join public.cad k on k.id = ca.cad_id
          where k.enviado_corte and k.tenant_id = $1 and ca.aviamento_id = $2`, [T, fd.aviA])).d);
      expect(esperado).toBeGreaterThanOrEqual(8); // as 2 linhas de fd (4 + 4)
      const baixaAntes = await baixaAviamento(c, fd.aviA);
      await c.query("SET app.confirmo_baixa_voltar_440000 = 'sim'");
      await aplicarArquivo(c, A440.down);
      await zeraTravas(c);
      expect(await todasEm(c, R440, "antes")).toBe(true);
      expect(await baixaAviamento(c, fd.aviA) - baixaAntes, "a baixa do aviamento A subiu o que a guarda avisou").toBeCloseTo(esperado, 4);
      expect((await estado()).avi, "os números conferidos seguem como estavam: só o núcleo da baixa voltou").toEqual(e0.avi);
      // idempotente: com a chave desligada a 450000_down de novo é no-op (sem pedir confirmação)
      await c.query("RESET app.confirmo_baixa_voltar_450000");
      await aplicarArquivo(c, A450.down);
      await zeraTravas(c);
      expect(await chaveValor(c)).toBe(false);
    });
  });

  it("I1, sem parada: se não há linha de aviamento de CAD cortado com 0/vazio e planejada > 0, a `450000_down` passa SEM confirmação; e com linha assim mas a 440000 NÃO viva (core no texto de antes) ela também passa — a parada só existe quando a 440000_down existe para parar", async () => {
    await withTx(async (c) => {
      await aplica450(c);
      const n0 = await nParam(c);
      await fixture(c, { a: [5, 6], b: 7, cortado: true, enviadoCad: true }); // cortado, tudo conferido com número: não entra na conta
      expect(await nParam(c)).toBe(n0);
      await c.query("RESET app.confirmo_baixa_voltar_450000");
      // (a) sem linha que pare
      await c.query("SAVEPOINT gv_i1a");
      if (n0 === 0) {
        const { avisos } = await comAvisos(c, async () => {
          await aplicarArquivo(c, A450.down); // sem confirmação
          await zeraTravas(c);
        });
        expect(await chaveValor(c)).toBe(false);
        expect(avisos.some((a) => a.includes("a 440000_down vai parar em")), "nada a avisar").toBe(false);
      } else {
        // a cópia local tem linhas assim (de outro teste): o `_down` também para, no N delas — a conta é a mesma, só não dá para provar o "passa sem confirmar" aqui
        const e = await recusa(c, () => aplicarArquivo(c, A450.down));
        expect(Number(e.message.match(/^lossg450_down: (\d+) linha/)![1])).toBe(n0);
      }
      await c.query("ROLLBACK TO SAVEPOINT gv_i1a");
      await c.query("RELEASE SAVEPOINT gv_i1a");
      expect(await chaveValor(c)).toBe(true);
      // (b) linha que pararia (cortado, 0 digitado, planejada 4) MAS o core de aviamento no texto de ANTES (a 440000 não está viva): não há 440000_down para parar, a 450000_down passa sem confirmar
      await fixture(c, { a: [0, 0], b: 7, cortado: true, enviadoCad: true });
      expect(await nParam(c)).toBe(n0 + 2);
      const e440 = await recusa(c, () => aplicarArquivo(c, A450.down)); // com a 440000 viva ela PARA (a prova de que a linha conta)
      expect(e440.message).toMatch(/^lossg450_down: /);
      const def = (await um<{ d: string }>(c, `select pg_get_functiondef($1::regprocedure) d`, [SIG_CORE_AVI])).d;
      const velho = def.split("SUM(COALESCE(ca.quantidade_separar, 0))").join("SUM(COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0))");
      expect(velho, "o core de teste tem de diferir (o texto de antes da 440000)").not.toBe(def);
      await c.query("SAVEPOINT gv_i1b");
      await c.query(velho);
      const { avisos } = await comAvisos(c, async () => {
        await aplicarArquivo(c, A450.down); // sem confirmação
        await zeraTravas(c);
      });
      expect(await chaveValor(c)).toBe(false);
      expect(avisos.some((a) => a.includes("a 440000_down vai parar em")), "sem 440000 viva não há o que avisar").toBe(false);
      await c.query("ROLLBACK TO SAVEPOINT gv_i1b");
      await c.query("RELEASE SAVEPOINT gv_i1b");
      expect(await chaveValor(c)).toBe(true);
    });
  });

  it("consulta `lossg_conferidos_antes_da_volta.sql` no banco: lista SÓ o que está conferido (loja, produto, item, conferido × planejada, cortado ou não, card na Explosão ou não) e não muda nada", async () => {
    await withTx(async (c) => {
      await aplica450(c);
      // A: card no Desenvolvimento, CAD não cortado — grupo A vazio (FORA da lista), B = 7 (planejada 4), insumo X vazio (FORA), Y = 3 (planejada 5)
      // B: card na Explosão, CAD cortado — grupo A conferido 9 + 0 (planejada 4 + 4), B vazio (FORA), X vazio (FORA), Y vazio mas COM "por tamanho" (conta como conferido)
      const fa = await fixture(c, { a: [null, null], b: 7, x: null, y: 3 });
      const fb = await fixture(c, { a: [9, 0], b: null, x: null, y: null, yPorTam: true, cortado: true, enviadoCad: true });
      const sql = lerArq("supabase/consultas/lossg_conferidos_antes_da_volta.sql");
      const antesEstado = await c.query(`select (select count(*) from public.cad_aviamentos) a, (select count(*) from public.cad_etiquetas) e`);
      const r = (await c.query(`select * from (\n${sql}\n) q where q.cad_id = any ($1::uuid[])`, [[fa.cad, fb.cad]])).rows;
      expect(Object.keys(r[0] ?? {}).sort()).toEqual(["cad_cortado", "cad_id", "card_na_explosao", "conferido", "difere_da_planejada", "item", "loja", "planejada_gravada", "por_tamanho", "produto", "ref", "tipo", "variante_ou_cor"]);
      const chave = (x: any) => `${x.cad_id === fa.cad ? "A" : "B"}|${x.tipo}|${x.item}`;
      const porChave = Object.fromEntries(r.map((x: any) => [chave(x), x]));
      expect(Object.keys(porChave).sort(), "só o que está conferido").toEqual([`A|aviamento|${fa.aviBNome}`, `A|insumo|${fa.etqYNome}`, `B|aviamento|${fb.aviANome}`, `B|insumo|${fb.etqYNome}`].sort());
      expect(r.length).toBe(4);
      const aB = porChave[`A|aviamento|${fa.aviBNome}`];
      expect([aB.card_na_explosao, aB.cad_cortado, Number(aB.conferido), Number(aB.planejada_gravada), aB.difere_da_planejada, aB.variante_ou_cor]).toEqual([false, false, 7, 4, true, null]);
      const aY = porChave[`A|insumo|${fa.etqYNome}`];
      expect([aY.card_na_explosao, aY.cad_cortado, Number(aY.conferido), Number(aY.planejada_gravada), aY.difere_da_planejada, aY.por_tamanho]).toEqual([false, false, 3, 5, true, null]);
      const bA = porChave[`B|aviamento|${fb.aviANome}`];
      expect([bA.card_na_explosao, bA.cad_cortado, Number(bA.conferido), Number(bA.planejada_gravada), bA.difere_da_planejada]).toEqual([true, true, 9, 8, true]);
      const bY = porChave[`B|insumo|${fb.etqYNome}`];
      expect([bY.card_na_explosao, bY.cad_cortado, bY.conferido, Number(bY.planejada_gravada), bY.difere_da_planejada]).toEqual([true, true, null, 5, true]);
      expect(JSON.parse(bY.por_tamanho)).toEqual({ "40|M": 3 });
      for (const x of r) {
        expect(x.loja, "a loja aparece").toBeTruthy();
        expect(x.produto).toBe("ITEST-GRAV card");
      }
      const depoisEstado = await c.query(`select (select count(*) from public.cad_aviamentos) a, (select count(*) from public.cad_etiquetas) e`);
      expect(depoisEstado.rows).toEqual(antesEstado.rows); // só leitura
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

      // ── volta: o card 2 está CONFERIDO e JÁ CORTADO com o 0 digitado em B (planejada 30): a 440000_down pararia nessa linha, então a 450000_down PARA ANTES de mudar a chave (I1) — a decisão é antes do SITE
      const nParaE2E = await nParam(c);
      expect(nParaE2E, "a linha B do card 2 (0 digitado, planejada 30, CAD cortado)").toBeGreaterThanOrEqual(1);
      const parou = await recusa(c, () => aplicarArquivo(c, A450.down));
      expect(Number(parou.message.match(/^lossg450_down: (\d+) linha\(s\) de aviamento de CAD ja cortado/)![1])).toBe(nParaE2E);
      expect(await chaveValor(c), "parou: a chave segue ligada").toBe(true);
      expect(await qAviLinhas(c, cad2)).toEqual([9, 0]);
      // quem decide aceitar confirma por SET de SESSAO (nome proprio): 450000_down → o envio volta a semear; as linhas NULL que JÁ existem (card 1: a do aviamento A) ficam NULL
      await c.query("SET app.confirmo_baixa_voltar_450000 = 'sim'");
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
