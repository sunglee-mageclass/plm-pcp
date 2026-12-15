/**
 * Urgentes R1–R3 (plan-a: .superpowers/sdd/2026-10-05-urgentes/plan-a.md) — os blocos de migration da frente, aplicados DENTRO da
 * transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i) — só na cópia local. Usado pelos testes urg-a*.test.ts, pelo gancho
 * `URG_A_TXN=1` de `db.ts` e pela cadeia LIFO (Ruling 20 do plan-b): camada → urg-a → urgb. `voltaCamadaSePreciso` chama
 * `voltaUrgASePreciso`, que tira o plan-b (`voltaUrgbSePreciso`) PRIMEIRO e depois esta frente; `md5CamadaSucessor` continua em
 * `md5UrgASucessor`, que continua em `md5UrgbSucessor`.
 *
 * Contrato do `urg-a-dados.ts` GERADO por `mig/gerar-a1.mjs`: `URG_A_BLOCOS[bloco]` com `mig`/`down`/`drop`, `sentinela` (bloco
 * vivo = md5 da sentinela = `depois`), `MD5` (antes/depois de cada função EXISTENTE redefinida — a cadeia de sucessores), `NOVAS`
 * (funções criadas pelo bloco: md5 de depois) e `volta` (o `_down` desfaz algo? false = no-op documentado, ex.: 170000, cuja
 * coluna e helpers ficam inertes). Registro por `existsSync`: um bloco só entra se o arquivo de migration dele existir.
 * Ordem do kit: 170000 → 170500 → 171000 … 178000 (a 178000 é CONCURRENTLY, fora de txn — nunca entra aqui).
 */
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { voltaE1SePreciso } from "./e1-helpers"; // [E1 T4] a 160000 redefine _plan_tecido_criar_card_core por CIMA do 175000: sai antes (LIFO)

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export type UrgAId =
  | "170000"
  | "170500"
  | "171000"
  | "172000"
  | "173000"
  | "174000"
  | "175000"
  | "176000"
  | "177000";
const ORDEM: UrgAId[] = ["170000", "170500", "171000", "172000", "173000", "174000", "175000", "176000", "177000"];

type Bloco = {
  mig: string;
  down: string;
  drop: string;
  sentinela: string;
  volta: boolean;
  MD5: Record<string, { antes: string; depois: string }>;
  NOVAS: Record<string, string>;
  NEUTRO?: Record<string, string>; // md5 do texto NEUTRO que o _down deixa (funções novas neutralizadas)
};

// Frente por CIMA desta no kit (urgentes plan-b, 180000..199000). Import dinâmico tolerante a ausência.
type Sucessora = {
  voltaSePreciso: (c: Client) => Promise<void>;
  dropSePreciso: (c: Client) => Promise<void>;
  md5Sucessor: (sig: string, pinado?: string) => string[];
};
const SUCESSORA: Sucessora | null = existsSync(`${ROOT}tests/integration/urgb-helpers.ts`)
  ? await import(/* @vite-ignore */ "./urgb-helpers.ts").then((m) => ({
      voltaSePreciso: m.voltaUrgbSePreciso as Sucessora["voltaSePreciso"],
      dropSePreciso: m.dropUrgbSePreciso as Sucessora["dropSePreciso"],
      md5Sucessor: m.md5UrgbSucessor as Sucessora["md5Sucessor"],
    }))
  : null;

const TODOS: Record<string, Bloco> = existsSync(`${ROOT}tests/integration/urg-a-dados.ts`)
  ? ((await import(/* @vite-ignore */ "./urg-a-dados.ts")) as { URG_A_BLOCOS: Record<string, Bloco> }).URG_A_BLOCOS
  : {};
for (const k of Object.keys(TODOS)) {
  if (!ORDEM.includes(k as UrgAId)) throw new Error(`urg-a-helpers: bloco desconhecido em urg-a-dados.ts: ${k}`);
}

/** Blocos cujo arquivo de migration existe no repositório, NA ORDEM do kit. */
export const URG_A_MIGS: { id: UrgAId; b: Bloco }[] = ORDEM.filter(
  (id) => TODOS[id] && existsSync(ROOT + TODOS[id].mig),
).map((id) => ({ id, b: TODOS[id] }));

async function md5Fn(c: Client, sig: string): Promise<string | null> {
  const r = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig]);
  return (r.rows[0]?.m as string | null) ?? null;
}

async function zeraTimeouts(c: Client): Promise<void> {
  // As migrations fazem SET LOCAL transaction_timeout (vale para a txn INTEIRA do teste) — devolve ao normal do teste.
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
}

function depoisDe(b: Bloco, sig: string): string {
  const d = b.MD5[sig]?.depois ?? b.NOVAS[sig];
  if (!d) throw new Error(`urg-a-helpers: sentinela ${sig} sem md5 de depois`);
  return d;
}

/** O bloco está vivo NESTA txn? (md5 da sentinela = "depois"). Bloco sem arquivo = false. */
export async function urgAViva(c: Client, bloco: UrgAId): Promise<boolean> {
  const e = URG_A_MIGS.find((x) => x.id === bloco);
  if (!e) return false;
  return (await md5Fn(c, e.b.sentinela)) === depoisDe(e.b, e.b.sentinela);
}

/** Aplica os blocos que existem e ainda não estão vivos, NA ORDEM (idempotente); `ate` = último bloco a aplicar. */
export async function aplicaUrgA(c: Client, ate?: UrgAId): Promise<void> {
  exigeBancoLocal();
  await voltaE1SePreciso(c, "150000"); // [E1 T4] LIFO: a E1 (160000+) vem por cima de tudo e redefine o criador do card do 175000
  // LIFO: uma frente POR CIMA (plan-b → … → R11) que REDEFINE funções desta frente (ex.: a R11c redefine _estoque_etiqueta_core
  // e os 3 extratos) deixa a sentinela desta frente com o md5 DELA, não o desta — e reaplicar aqui bateria no md5 de ANTES. Volta a
  // sucessora primeiro (na txn do teste; restaura esta frente ao próprio "depois"). Quem precisa da sucessora reaplica depois.
  if (SUCESSORA) await SUCESSORA.voltaSePreciso(c);
  for (const { id, b } of URG_A_MIGS) {
    if (!(await urgAViva(c, id))) await aplicarArquivo(c, b.mig);
    if (id === ate) break;
  }
  await zeraTimeouts(c);
}

/** Volta, LIFO, os blocos vivos cujo `_down` desfaz algo (`volta`); os no-op (170000) ficam. */
export async function voltaUrgA(c: Client): Promise<void> {
  exigeBancoLocal();
  await voltaE1SePreciso(c, "150000"); // [E1 T4] LIFO: a E1 (160000+) vem por cima de tudo e redefine o criador do card do 175000
  // LIFO: a sucessora (R11 etc.) redefine funções desta frente — sai ANTES, senão o _down desta frente bate no md5 dela.
  if (SUCESSORA) await SUCESSORA.voltaSePreciso(c);
  // o _down da 171000 faz SET LOCAL check_function_bodies = off (devolve o texto que ja estava vivo, sem trava de tabela); na txn do
  // teste o SET LOCAL vazaria para o resto do teste (re-aplicar migration antiga sem validar corpo) - devolve o valor de antes.
  const cfb = (await c.query("SELECT current_setting('check_function_bodies') AS v")).rows[0].v as string;
  for (const { id, b } of [...URG_A_MIGS].reverse()) {
    if (b.volta && (await urgAViva(c, id))) await aplicarArquivo(c, b.down);
  }
  await c.query("SELECT set_config('check_function_bodies', $1, true)", [cfb]);
  await zeraTimeouts(c);
}

/** LIFO: volta a frente POR CIMA desta (plan-b → … → R11), se viva — para quem rola o `_down`/ida de UM bloco desta frente à mão
 * (ex.: `semBloco` de urg-a1) e precisa que a sucessora que redefine funções desta frente saia antes. No-op sem sucessora. */
export async function voltaSucessoraUrgASePreciso(c: Client): Promise<void> {
  if (SUCESSORA) await SUCESSORA.voltaSePreciso(c);
}

/**
 * LIFO DENTRO desta frente: tira (pelos `_down`, na ordem inversa) os blocos POR CIMA de `bloco` que estejam vivos — quem testa o
 * `_down`/`_down_drop` de um bloco com os de cima vivos na cópia (ex.: a 174000 com a 175000, cujas funções citam
 * `insumos_padrao` e travam o `_down_drop` dela). O plan-b (por cima) não depende desta frente e fica.
 */
export async function voltaUrgAAcima(c: Client, bloco: UrgAId): Promise<void> {
  exigeBancoLocal();
  await voltaE1SePreciso(c, "150000"); // [E1 T4] LIFO: a E1 (160000+) vem por cima de tudo e redefine o criador do card do 175000
  // LIFO: a sucessora (R11 etc.) por cima de TODA esta frente sai antes (ela não distingue blocos internos desta frente).
  if (SUCESSORA) await SUCESSORA.voltaSePreciso(c);
  const cfb = (await c.query("SELECT current_setting('check_function_bodies') AS v")).rows[0].v as string;
  const limite = ORDEM.indexOf(bloco);
  for (const { id, b } of [...URG_A_MIGS].reverse()) {
    if (ORDEM.indexOf(id) <= limite) break;
    if (b.volta && (await urgAViva(c, id))) await aplicarArquivo(c, b.down);
  }
  await c.query("SELECT set_config('check_function_bodies', $1, true)", [cfb]);
  await zeraTimeouts(c);
}

/** LIFO: quem volta (ou reaplica) a Camada ou qualquer release anterior dentro da txn tira esta frente antes (e o plan-b antes dela). */
export async function voltaUrgASePreciso(c: Client): Promise<void> {
  await voltaE1SePreciso(c, "150000"); // [E1 T4] LIFO: a E1 (160000+) sai antes de qualquer volta desta frente
  if (SUCESSORA) await SUCESSORA.voltaSePreciso(c); // LIFO: o plan-b (por cima) sai antes, mesmo com esta frente fora
  let viva = false;
  for (const { id, b } of URG_A_MIGS) if (b.volta && (await urgAViva(c, id))) viva = true;
  if (!viva) return;
  const st = (await c.query("SELECT current_setting('statement_timeout') AS v")).rows[0].v as string;
  await voltaUrgA(c);
  await c.query("SELECT set_config('statement_timeout', $1, true)", [st]);
}

/**
 * md5 pinado por suíte antiga: o pinado + os "depois" desta frente que o sucedem (cadeia pelos blocos, na ordem: um bloco só entra
 * se o "antes" dele já está na lista) e, por fim, os do plan-b que sucedem o último texto desta cadeia.
 */
export function md5UrgASucessor(sig: string, pinado?: string): string[] {
  const k = sig.startsWith("public.") ? sig : `public.${sig}`;
  const out: string[] = pinado ? [pinado] : [];
  for (const { b } of URG_A_MIGS) {
    const s = b.MD5[k];
    if (!s) continue;
    if (!pinado || out.includes(s.antes)) out.push(s.depois);
  }
  if (SUCESSORA) {
    const ultimo = out.length ? out[out.length - 1] : undefined;
    for (const m of SUCESSORA.md5Sucessor(k, ultimo)) if (!out.includes(m)) out.push(m);
  }
  return out;
}

// ======================== INICIO secao R3 T14 (extrato 177000) ========================
/**
 * LIFO para os `_down_drop` ANTIGOS que recusam enquanto alguma função de `public` cita os helpers deles (Modularidade T1:
 * `_exige_modulos`; urg R1 170000: `_insumo_pecas`/`_insumo_tamanho_de`/`_grade_mapa_cad`): o extrato da 177000 (6 funções só
 * leitura com `_down` no-op — nunca sai por `voltaUrgA`) cita esses helpers, então o `_down_drop` DELE vem antes. Idempotente;
 * DDL na txn do teste — só na cópia local.
 */
export async function dropUrgAExtratoSePreciso(c: Client): Promise<void> {
  exigeBancoLocal();
  // LIFO: a R11c (199200) REDEFINE os 3 extratos da 177000 — o _down_drop da 177000 confere o md5 deles e recusa com a R11c viva.
  // Volta/dropa a sucessora primeiro (restaura os extratos ao "depois" da 177000, o que o _down_drop exige).
  if (SUCESSORA) await SUCESSORA.dropSePreciso(c);
  const e = URG_A_MIGS.find((x) => x.id === "177000");
  if (!e) return;
  let existe = false;
  for (const sig of Object.keys(e.b.NOVAS)) if ((await md5Fn(c, sig)) !== null) existe = true;
  if (existe) await aplicarArquivo(c, e.b.drop);
  await zeraTimeouts(c);
}
// ======================== FIM secao R3 T14 (extrato 177000) ========================

/**
 * Insumos com vínculo de tamanho JÁ gravados na cópia (ex.: criados pela QA de navegador) viram "sem vínculo" DENTRO da txn
 * revertida do teste — os testes da R1 que medem "insumo sem vínculo = idêntico" e o `_down_drop` da 170000 (que recusa com
 * vínculo gravado) ficam independentes do dado da cópia. Nada sai da txn; só na cópia local.
 */
export async function zeraVinculosTamanhoNaTxn(c: Client): Promise<void> {
  exigeBancoLocal();
  const col = await c.query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'etiquetas' AND column_name = 'tamanho_vinculado'`,
  );
  if (col.rowCount === 0) return;
  await c.query(
    `UPDATE public.etiquetas SET tamanho_vinculado = NULL WHERE nullif(btrim(tamanho_vinculado), '') IS NOT NULL`,
  );
}
