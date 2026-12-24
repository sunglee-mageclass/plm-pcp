/**
 * Urgentes R4–R8 (plan-b: .superpowers/sdd/2026-10-05-urgentes/plan-b.md) — os blocos de migration da frente, aplicados DENTRO da
 * transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i) — só na cópia local. Usado pelos testes urgb-*.test.ts, pelo gancho
 * `URGB_TXN=1` de `db.ts` e pela cadeia LIFO da Camada (`voltaCamadaSePreciso` chama `voltaUrgbSePreciso` PRIMEIRO; `md5CamadaSucessor`
 * continua em `md5UrgbSucessor`). O plan-a (170000–179000, `urga-helpers.ts`) entra ENTRE a Camada e esta frente quando existir:
 * aí o gancho da Camada passa a chamar o do plan-a, e o do plan-a chama este (ver Ruling 20 do plan-b).
 *
 * Contrato do `urgb-dados.ts` GERADO por `mig/gerar-b.mjs` (um gerador para os 5 blocos): `URGB_BLOCOS[bloco]` com `mig`/`down`/
 * `drop`, `URGB_MD5` (antes/depois de cada função redefinida), `URGB_SENTINELA` (bloco vivo = md5 da sentinela = "depois") e
 * `URGB_ACL`. Registro por `existsSync`: um bloco só entra se o arquivo de migration dele existir. Ordem do kit: 180000 (r4a) →
 * 181000 (r4b) → 185000 (r5) → 190000 (r8a) → 191000 (r8b); volta LIFO pelos `_down` NEUTROS (a coluna nova da r4a FICA — só o
 * `_down_drop` a remove, e ele nunca roda aqui).
 * ⚠️ `URGB_TXN=1` numa cópia SEM a r4a faz o ALTER TABLE dentro da txn do teste: a AccessExclusive em modelo_servico_mo (e a
 * ShareRowExclusive em empresas) fica presa até o fim do teste. Mesma classe da nota da C1 em camada-helpers.
 * Frente por CIMA desta no kit: urgentes R9 (plan-c, 192000..199000; `urgc-helpers.ts`) — cadeia camada → urg-a → urgb → urgc.
 * `voltaUrgb`/`voltaUrgbSePreciso` tiram a R9 PRIMEIRO (LIFO), `dropUrgbSePreciso` roda o `dropUrgcSePreciso` primeiro e
 * `md5UrgbSucessor` continua a cadeia nos "depois" dela (import dinâmico tolerante: sem o arquivo, a cadeia acaba aqui).
 */
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { dropObrigSePreciso } from "./obrig-helpers";
import { voltaUrgR1bSePreciso } from "./urg-r1b-helpers";
import { voltaKeywordsLeituraSePreciso, md5KeywordsLeituraSucessor } from "./keywords-leitura-helpers"; // keywords por produto T2: por CIMA da R8a (LIFO)
import { md5PaiCorSucessor } from "./paicor-helpers"; // Integração pai por cor (T3): `integracao_listar` 5fd15e4b (o "depois" da R8a) ganha o sucessor 320000

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

// [urg R9] frente sucessora (plan-c): import dinâmico tolerante a ausência (igual camada-helpers → urg-a → urgb)
type Sucessora = {
  voltaSePreciso: (c: Client) => Promise<void>;
  dropSePreciso: (c: Client) => Promise<void>;
  md5Sucessor: (sig: string, pinado?: string) => string[];
};
const SUCESSORA: Sucessora | null = existsSync(`${ROOT}tests/integration/urgc-helpers.ts`)
  ? await import(/* @vite-ignore */ "./urgc-helpers.ts").then((m) => ({
      voltaSePreciso: m.voltaUrgcSePreciso as Sucessora["voltaSePreciso"],
      dropSePreciso: m.dropUrgcSePreciso as Sucessora["dropSePreciso"],
      md5Sucessor: m.md5UrgcSucessor as Sucessora["md5Sucessor"],
    }))
  : null;

export type UrgbId = "r4a" | "r4b" | "r5" | "r8a" | "r8b";
const ORDEM: UrgbId[] = ["r4a", "r4b", "r5", "r8a", "r8b"];

type Bloco = {
  mig: string;
  down: string;
  drop: string;
  URGB_SENTINELA: string;
  URGB_MD5: Record<string, { antes: string; depois: string }>;
  URGB_ACL: Record<string, string>;
  URGB_NOVAS?: Record<string, string>; // funções CRIADAS pelo bloco (o _down NEUTRO as deixa; só o _down_drop apaga)
  // bloco de REPROCESSO (r8b, correção única de DADOS, sem função): sentinela = a tabela de backup; `efeito` = SQL "algum
  // integrável segue com a assinatura do reprocesso" (= bloco vivo, o `_down` tem o que devolver); `pendente` = SQL "a ida
  // tem trabalho" (algum integrável com retrato v<>4)
  URGB_REPROCESSO?: { backup: string; efeito: string; pendente: string };
};

const TODOS: Record<string, Bloco> = existsSync(`${ROOT}tests/integration/urgb-dados.ts`)
  ? ((await import(/* @vite-ignore */ "./urgb-dados.ts")) as { URGB_BLOCOS: Record<string, Bloco> }).URGB_BLOCOS
  : {};
for (const k of Object.keys(TODOS)) {
  if (!ORDEM.includes(k as UrgbId)) throw new Error(`urgb-helpers: bloco desconhecido em urgb-dados.ts: ${k}`);
}

/** Blocos cujo arquivo de migration existe no repositório, NA ORDEM do kit. */
export const URGB_MIGS: { id: UrgbId; b: Bloco }[] = ORDEM.filter(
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

async function sqlOk(c: Client, sql: string): Promise<boolean> {
  return (await c.query(sql)).rows[0]?.ok === true;
}
async function backupExiste(c: Client, rel: string): Promise<boolean> {
  return (await c.query("SELECT to_regclass($1) IS NOT NULL AS ok", [rel])).rows[0]?.ok === true;
}
/** Reprocesso (r8b): vivo = o backup existe E algum integrável segue com a assinatura do reprocesso (o `_down` tem efeito). */
async function reprocessoVivo(
  c: Client,
  r: NonNullable<Bloco["URGB_REPROCESSO"]>,
): Promise<boolean> {
  return (await backupExiste(c, r.backup)) && (await sqlOk(c, r.efeito));
}
/** Reprocesso (r8b): a ida tem o que fazer = backup ausente (nunca rodou) OU algum integrável com retrato v<>4. */
async function reprocessoPendente(
  c: Client,
  r: NonNullable<Bloco["URGB_REPROCESSO"]>,
): Promise<boolean> {
  return !(await backupExiste(c, r.backup)) || (await sqlOk(c, r.pendente));
}

/**
 * O bloco está vivo NESTA txn? (md5 da sentinela = "depois"). Bloco sem arquivo = false. Bloco de REPROCESSO (r8b): vivo =
 * algum integrável segue reprocessado (o backup sozinho não conta: depois do `_down` ele FICA, inerte).
 */
export async function urgbViva(c: Client, bloco: UrgbId): Promise<boolean> {
  const e = URGB_MIGS.find((x) => x.id === bloco);
  if (!e) return false;
  if (e.b.URGB_REPROCESSO) return reprocessoVivo(c, e.b.URGB_REPROCESSO);
  const s = e.b.URGB_SENTINELA;
  // vivo = o "depois" do bloco OU o de um bloco POSTERIOR que redefine a mesma sentinela por cima (ex.: a r4b redefine o
  // _salvar_modelo_servico_mo_core da r4a na fix round 3) — senão a r4a pareceria "fora" com a r4b viva e o aplicaUrgb a reaplicaria.
  const atual = await md5Fn(c, s);
  return atual !== null && md5UrgbSucessor(s, e.b.URGB_MD5[s].depois).includes(atual);
}

/** Aplica os blocos que existem e ainda não estão vivos, NA ORDEM (idempotente); `ate` = último bloco a aplicar. */
export async function aplicaUrgb(c: Client, ate?: UrgbId): Promise<void> {
  exigeBancoLocal();
  for (const { id, b } of URGB_MIGS) {
    // reprocesso: idempotente; só roda com trabalho pendente (senão pegaria o LOCK EXCLUSIVE da Integração à toa em toda txn)
    const aplicar = b.URGB_REPROCESSO
      ? await reprocessoPendente(c, b.URGB_REPROCESSO)
      : !(await urgbViva(c, id));
    if (aplicar) await aplicarArquivo(c, b.mig);
    if (id === ate) break;
  }
  await zeraTimeouts(c);
}

/** Volta TODOS os blocos vivos, LIFO, pelos `_down` NEUTROS. */
export async function voltaUrgb(c: Client): Promise<void> {
  exigeBancoLocal();
  await voltaKeywordsLeituraSePreciso(c); // LIFO: a leitura de keywords (20261217110000, por cima do retrato da R8a) sai antes de tudo
  await voltaUrgR1bSePreciso(c); // LIFO: a 198000 sai antes de tudo
  if (SUCESSORA) await SUCESSORA.voltaSePreciso(c); // LIFO: a R9 (por cima) sai antes
  for (const { id, b } of [...URGB_MIGS].reverse()) {
    if (await urgbViva(c, id)) await aplicarArquivo(c, b.down);
  }
  await zeraTimeouts(c);
}

/** LIFO: quem volta (ou reaplica) a Camada ou qualquer release anterior dentro da txn tira esta frente antes. */
export async function voltaUrgbSePreciso(c: Client): Promise<void> {
  await voltaKeywordsLeituraSePreciso(c); // LIFO: a leitura de keywords (por cima da R8a) sai primeiro
  // [urg R1b] LIFO: a 198000 (por cima de tudo) sai PRIMEIRO — o _down dela neutraliza as 2 funcoes que citam os helpers da 170000;
  // so desfaz o que esta presente (idempotente). Depois a R9 (urgc 192000..196000), tambem so se presente.
  await voltaUrgR1bSePreciso(c);
  if (SUCESSORA) await SUCESSORA.voltaSePreciso(c); // LIFO: a R9 (por cima desta frente) sai antes, mesmo com esta frente fora
  let viva = false;
  for (const { id } of URGB_MIGS) if (await urgbViva(c, id)) viva = true;
  if (!viva) return;
  const st = (await c.query("SELECT current_setting('statement_timeout') AS v")).rows[0].v as string;
  await voltaUrgb(c);
  await c.query("SELECT set_config('statement_timeout', $1, true)", [st]);
}

/**
 * LIFO dos `_down_drop`: o `_down` NEUTRO deixa as funções NOVAS de um bloco (URGB_NOVAS) — inertes, mas ainda citam helpers de
 * frentes antigas (ex.: `_servicos_da_mo_criar` da r4b chama `_tenant_modulo_ligado`, e o `_down_drop` da T1 da Modularidade recusa
 * enquanto alguma função o cita). Quem testa o `_down_drop` de uma frente ANTIGA roda isto antes: volta os blocos e aplica o
 * `_down_drop` de quem ainda tem função nova (DDL na txn do teste — só na cópia local).
 */
export async function dropUrgbSePreciso(c: Client): Promise<void> {
  exigeBancoLocal();
  // A fila do Deploy E (994000 …): o corpo de `_obrig_unidades` cita `modelo_servico_mo` e `empresa_id` (as unidades do plano), e o `_down_drop` da R4 recusa enquanto QUALQUER função citar os dois. As de cima saem antes (LIFO; no-op se nenhuma está viva).
  await dropObrigSePreciso(c);
  await voltaKeywordsLeituraSePreciso(c);
  await voltaUrgR1bSePreciso(c); // a 198000 (cita helpers da 170000) sai antes dos drops
  if (SUCESSORA) await SUCESSORA.dropSePreciso(c); // LIFO dos drops: os da R9 (gatilhos/tabela que dependem desta frente) antes
  await voltaUrgbSePreciso(c);
  for (const { b } of [...URGB_MIGS].reverse()) {
    if (!b.URGB_NOVAS) continue;
    let existe = false;
    for (const sig of Object.keys(b.URGB_NOVAS)) if ((await md5Fn(c, sig)) !== null) existe = true;
    if (existe) await aplicarArquivo(c, b.drop);
  }
  await zeraTimeouts(c);
}

/**
 * md5 pinado por suíte antiga: o pinado + os "depois" desta frente que o sucedem (cadeia pelos blocos, na ordem: um bloco só entra
 * se o "antes" dele já está na lista). Sem `pinado`: todos os "depois" da função nos blocos existentes.
 */
export function md5UrgbSucessor(sig: string, pinado?: string): string[] {
  const k = sig.startsWith("public.") ? sig : `public.${sig}`;
  const out: string[] = pinado ? [pinado] : [];
  for (const { b } of URGB_MIGS) {
    const s = b.URGB_MD5[k];
    if (!s) continue;
    if (!pinado || out.includes(s.antes)) out.push(s.depois);
  }
  // cadeia urgb -> urgc: o "depois" da R9 que sucede o último texto desta cadeia
  if (SUCESSORA) {
    const ultimo = out.length ? out[out.length - 1] : undefined;
    for (const m of SUCESSORA.md5Sucessor(k, ultimo)) if (!out.includes(m)) out.push(m);
  }
  // keywords por produto (T2): o retrato com keywords efetivas sucede o da R8a
  for (const m of md5KeywordsLeituraSucessor(k, out)) if (!out.includes(m)) out.push(m);
  // pai por cor (T3, 20261231320000): o listar com `pais`/'sublinhas' pelo pai sucede o 5fd15e4b (o retrato dela parte do da tecav, que esta cadeia nao conhece: la o gancho nao acrescenta nada)
  for (const m of md5PaiCorSucessor(k, out)) if (!out.includes(m)) out.push(m);
  return out;
}
