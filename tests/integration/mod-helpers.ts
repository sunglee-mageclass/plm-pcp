/**
 * Frente Modularidade (plano .superpowers/sdd/2026-10-04-modularidade/plan.md §3 T1 e §13) — os 5 blocos de migration, aplicados
 * DENTRO da transação do teste (mig-txn: sem BEGIN/COMMIT, nunca \i) — só na cópia local. Usado pelos testes mod-N-*.test.ts, pelo
 * gancho `MOD_TXN=1` de `db.ts` e pela cadeia S1..S6 (`voltaS6SePreciso` chama `voltaModSePreciso` PRIMEIRO: LIFO).
 *
 * Registro por `existsSync`: cada bloco só entra se o arquivo da migration existir — T2..T5 NÃO editam este arquivo.
 * Contrato do `tests/integration/mod-N-dados.ts` GERADO por cada `gerar-modN.mjs` (T1, T2, T3, T5):
 *   export const MOD_MD5: Record<"public.f(args)", { antes: string; depois: string }>;  // funções redefinidas
 *   export const MOD_SENTINELA: string;                                                 // uma chave de MOD_MD5 (bloco vivo?)
 * A T4 (CHECK em `modelos`, à mão, sem dados gerados) é reconhecida pela constraint; o `_down` dela é no-op documentado (só o
 * `_down_drop` remove), então `voltaMod*` NÃO a desfaz dentro da txn (nenhuma guarda da cadeia S olha `modelos` CHECK).
 *
 * ⚠️ `MOD_TXN=1` numa cópia que AINDA NÃO tem a T4 aplica o ADD CONSTRAINT dentro da txn do teste: a AccessExclusive em `modelos`
 * fica presa até o fim do teste e dá 55P03 FALSO em teste com 2ª conexão real em `modelos` (`preco-titulo-versao`,
 * `modelo-descricao-produto`) e acusa lock a mais nas medições de trava de `seg-s3d`/`seg-s4`. Não é regressão da frente
 * (D1/T4-M5): aplique a T4 na cópia (janela N3) ANTES de ensaiar com `MOD_TXN=1`; com a T4 viva a suíte inteira fica igual à base.
 * (Decisão da D1: documentar em vez de o `aplicaMod` pular a T4 — pular esconderia justamente o ensaio do CHECK sobre a suíte.)
 */
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { voltaImportarAlvoSePreciso } from "./importar-alvo-helpers";
import { voltaEquipeKanbanSePreciso } from "./equipe-kanban-helpers";
import { voltaSlmSePreciso } from "./slm-helpers"; // Status/Lacrado/Molde (20261230110000): redefine os 2 _core dos Dashboards por cima da T3 — sai antes (LIFO)
import { voltaBxeSePreciso } from "./bxe-helpers"; // Salvar a Explosão enviada refaz a baixa (20261231700000): redefine `salvar_explosao`/`baixar_estoque_tecido_corte` e as 3 estreitas POR CIMA da T1 — sai antes (LIFO)
import { EXP_TRAVA_REDEFINIDAS } from "./exp-trava-dados"; // só dados (sem vitest): o elo da 999930 do Deploy F (trava das etapas anteriores) nas 6 funções que ela redefine (cadeia `md5ModSucessor`)
import { voltaExpTravaSePreciso } from "./exp-trava-volta"; // LIFO: a 999930 (a mais nova do banco) sai antes de todas — módulo leve, sem ciclo
import { OBRIG_998000_MD5 } from "./obrig-envio-dados"; // só dados (sem vitest): o elo da 998000 do Deploy E (Task 6) em `enviar_modelo_para_cad`, por cima da T1 (cadeia `md5ModSucessor`)
import { voltaEntradaSePreciso } from "./entrada-helpers"; // OC Tecido › Entrada (20261231250000/260000): a RPC de opções e o core do Exportar CITAM `_modelo_colecao_rotulo` — o `_down_drop` da T3 (montado em código aqui) recusaria com elas vivas

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

type Dados = { MOD_MD5: Record<string, { antes: string; depois: string }>; MOD_SENTINELA: string };
export type BlocoMod = {
  n: 1 | 2 | 3 | 4 | 5;
  idas: string[];
  /** inversos NEUTROS na ordem em que rodam (vazio = nada a desfazer dentro da txn). */
  downs: string[];
  /** arquivo de dados gerado (md5) — ausente na T4. */
  dados?: string;
  /** como saber se o bloco está vivo quando não há dados (T4). */
  vivaSql?: string;
};

const MIG = (id: string) => `supabase/migrations/${id}.sql`;
const DOWN = (id: string) => `supabase/rollback/${id}_down.sql`;

/** Os 5 blocos NA ORDEM de aplicação (plano §1/§13). */
const TODOS: BlocoMod[] = [
  {
    n: 1,
    idas: [MIG("20261103100000_mod_gates_rpcs")],
    downs: [DOWN("20261103100000_mod_gates_rpcs")],
    dados: "mod-1-dados",
  },
  {
    n: 2,
    idas: [MIG("20261103110000_mod_lancar_colecao")],
    downs: [DOWN("20261103110000_mod_lancar_colecao")],
    dados: "mod-2-dados",
  },
  {
    n: 3,
    idas: [MIG("20261103120000_mod_kanban_colecao")],
    downs: [DOWN("20261103120000_mod_kanban_colecao")],
    dados: "mod-3-dados",
  },
  {
    n: 4,
    idas: [MIG("20261103130000_mod_reprovado_check"), MIG("20261103131000_mod_reprovado_validate")],
    downs: [],
    vivaSql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.modelos'::regclass
                AND conname IN ('modelos_status_dev_normalizado_chk', 'modelos_status_plan_normalizado_chk')) AS v`,
  },
  {
    n: 5,
    idas: [MIG("20261103200000_mod_rev_uma_vez")],
    downs: [DOWN("20261103200000_mod_rev_uma_vez")],
    dados: "mod-5-dados",
  },
];

/** Blocos cujo 1º arquivo de migration existe no repositório (na ordem de aplicação). */
export const MOD_MIGS: BlocoMod[] = TODOS.filter((b) => existsSync(ROOT + b.idas[0]));

// Dados gerados de cada bloco (import dinâmico tolerante a ausência; carregados uma vez).
const DADOS: Partial<Record<number, Dados>> = {};
for (const b of MOD_MIGS) {
  if (b.dados && existsSync(`${ROOT}tests/integration/${b.dados}.ts`)) {
    DADOS[b.n] = (await import(/* @vite-ignore */ `./${b.dados}.ts`)) as Dados;
  }
}

// Frente Backend (bk-helpers): roda DEPOIS desta frente no kit (exceto a T5, que não toca funções do Backend — GC 17). Import
// dinâmico tolerante a ausência (top-level, como os dados acima): `voltaMod*` tira o Backend PRIMEIRO (LIFO) e `md5ModSucessor`
// continua a cadeia nos "depois" do Backend.
type Bk = {
  voltaBkSePreciso: (c: Client) => Promise<void>;
  md5BkSucessor: (sig: string, pinado?: string) => string[];
};
const BK: Bk | null = existsSync(`${ROOT}tests/integration/bk-helpers.ts`)
  ? ((await import(/* @vite-ignore */ "./bk-helpers.ts")) as Bk)
  : null;

async function zeraTimeouts(c: Client): Promise<void> {
  // As migrations fazem SET LOCAL transaction_timeout (vale para a txn INTEIRA do teste) — devolve ao normal do teste.
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
}

const bloco = (n: number): BlocoMod | undefined => MOD_MIGS.find((b) => b.n === n);

/** O bloco `n` está vivo NESTA txn? Pelo md5 da sentinela (ou pela constraint, na T4). Bloco sem arquivo = false. */
export async function modViva(c: Client, n: number): Promise<boolean> {
  const b = bloco(n);
  if (!b) return false;
  if (b.vivaSql) return !!(await c.query(b.vivaSql)).rows[0]?.v;
  const d = DADOS[n];
  if (!d) return false;
  const r = await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [
    d.MOD_SENTINELA,
  ]);
  const depois = d.MOD_MD5[d.MOD_SENTINELA]?.depois;
  // [urg R9 T3] o bloco segue vivo quando uma frente POR CIMA redefine a sentinela mantendo tudo dele (cadeia md5ModSucessor:
  // ex.: a 20261103194000 acrescenta 'peca_teste_aprovada' ao _avaliar_condicoes_kanban_core da T3) — senão aplicaMod tentaria
  // reaplicar a T3 e a guarda dela recusaria. voltaMod tira as frentes de cima ANTES (voltaBkSePreciso → … → urgc, LIFO).
  return !!r.rows[0]?.m && !!depois && md5ModSucessor(d.MOD_SENTINELA, depois).includes(r.rows[0].m);
}

/** Aplica os blocos 1..`ate` que existem e ainda não estão vivos, NA ORDEM (idempotente). */
export async function aplicaMod(c: Client, ate = 5): Promise<void> {
  exigeBancoLocal();
  for (const b of MOD_MIGS) {
    if (b.n > ate) break;
    if (await modViva(c, b.n)) continue;
    await voltaSlmSePreciso(c); // LIFO: a ida do Status/Lacrado/Molde (por cima dos Dashboards da T3) sai antes de reaplicar um bloco da Mod
    for (const m of b.idas) await aplicarArquivo(c, m);
  }
  await zeraTimeouts(c);
}

/** Volta TODOS os blocos vivos, LIFO, pelos `_down` neutros (a T4 fica: o `_down` dela é no-op). */
export async function voltaMod(c: Client): Promise<void> {
  exigeBancoLocal();
  await voltaExpTravaSePreciso(c); // LIFO (Deploy F, 999930): a trava das etapas anteriores, a mais nova de todas, sai antes — o `_down` da T1 recusa com as 6 funções dela vivas
  await voltaBxeSePreciso(c); // LIFO: a 700000 (a mais nova; redefine as 3 estreitas da T1) sai antes de todas — no-op sem ela
  await voltaEntradaSePreciso(c); // LIFO (E6): a Entrada da OC Tecido (250000/260000, a mais nova) sai antes de todas — mesmo padrão do `voltaSlmSePreciso` logo abaixo
  await voltaSlmSePreciso(c); // LIFO: Status/Lacrado/Molde (20261230110000, a mais nova) sai antes de todas
  await voltaImportarAlvoSePreciso(c); // LIFO: Importar dados (20261218, por cima de tudo) sai antes de todas
  await voltaEquipeKanbanSePreciso(c); // LIFO: Equipe dinâmica T3 (20261203120000, por cima da R9c no core do kanban) sai antes de todas
  if (BK) await BK.voltaBkSePreciso(c); // LIFO: o Backend (por cima desta frente) sai antes
  for (const b of [...MOD_MIGS].reverse()) {
    if (!b.downs.length || !(await modViva(c, b.n))) continue;
    for (const d of b.downs) await aplicarArquivo(c, d);
  }
  await zeraTimeouts(c);
}

/** LIFO: quem volta (ou reaplica) a S6 ou qualquer release anterior dentro da txn tira esta frente antes (voltaS6SePreciso). */
export async function voltaModSePreciso(c: Client): Promise<void> {
  await voltaExpTravaSePreciso(c); // LIFO (Deploy F, 999930): sai antes de todas, mesmo que nenhum bloco desta frente esteja vivo (no-op sem ela)
  await voltaBxeSePreciso(c); // LIFO: a 700000 sai antes de todas — no-op sem ela
  await voltaEntradaSePreciso(c); // LIFO (E6): a Entrada da OC Tecido (250000/260000, a mais nova) sai antes de todas — mesmo padrão do `voltaSlmSePreciso` logo abaixo
  await voltaSlmSePreciso(c); // LIFO: Status/Lacrado/Molde (20261230110000, a mais nova) sai antes de todas
  await voltaImportarAlvoSePreciso(c); // LIFO: Importar dados (20261218, por cima de tudo) sai antes de todas
  await voltaEquipeKanbanSePreciso(c); // LIFO: Equipe dinâmica T3 (20261203120000, por cima da R9c no core do kanban) sai antes de todas
  if (BK) await BK.voltaBkSePreciso(c); // LIFO: o Backend sai antes, mesmo que nenhum bloco desta frente esteja vivo
  let viva = false;
  for (const b of MOD_MIGS) if (b.downs.length && (await modViva(c, b.n))) viva = true;
  if (!viva) return;
  const st = (await c.query("SELECT current_setting('statement_timeout') AS v")).rows[0]
    .v as string;
  await voltaMod(c);
  await c.query("SELECT set_config('statement_timeout', $1, true)", [st]);
}

/**
 * md5 pinado por suíte antiga: devolve o pinado + os "depois" desta frente que o sucedem (cadeia pelos blocos, na ordem: um bloco
 * só entra se o "antes" dele já está na lista). Sem `pinado`: todos os "depois" da função nos blocos existentes.
 */
export function md5ModSucessor(sig: string, pinado?: string): string[] {
  const k = sig.startsWith("public.") ? sig : `public.${sig}`;
  const out: string[] = pinado ? [pinado] : [];
  for (const b of MOD_MIGS) {
    const s = DADOS[b.n]?.MOD_MD5[k];
    if (!s) continue;
    if (!pinado || out.includes(s.antes)) out.push(s.depois);
  }
  // cadeia Mod → Backend: os "depois" da frente Backend que sucedem o último texto desta cadeia
  if (BK) {
    const ultimo = out.length ? out[out.length - 1] : undefined;
    for (const m of BK.md5BkSucessor(k, ultimo)) if (!out.includes(m)) out.push(m);
  }
  // Deploy C Item 4 (20261231840000): redefine lancar_modelo por cima da T2 (3a79fd6f -> 9c7b0ac4)
  if (k === "public.lancar_modelo(uuid,date,boolean)" && out.includes("3a79fd6fa5ca7959640618057b385620") && !out.includes("9c7b0ac4760c8c121431585d87b59534")) {
    out.push("9c7b0ac4760c8c121431585d87b59534");
  }
  // Deploy E Task 6 (20261231998000): redefine enviar_modelo_para_cad por cima da T1 do Mod (55a928b7 -> o DEPOIS da 998000)
  if (k === OBRIG_998000_MD5.enviar.sig && out.includes(OBRIG_998000_MD5.enviar.antes) && !out.includes(OBRIG_998000_MD5.enviar.depois)) {
    out.push(OBRIG_998000_MD5.enviar.depois);
  }
  // Deploy F (20261231999930, trava das etapas anteriores): redefine 6 funcoes por cima de tudo (o ANTES de cada uma e o texto vivo antes dela); o DEPOIS entra se o ANTES ja esta na cadeia
  for (const r of EXP_TRAVA_REDEFINIDAS) {
    if (k === r.sig && out.includes(r.antes) && !out.includes(r.depois)) out.push(r.depois);
  }
  return out;
}
