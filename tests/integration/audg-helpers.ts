/**
 * Frente AUDITORIA GLOBAL (Deploy B; plano docs/superpowers/plans/2026-12-18-auditoria-global.md): as migrations `20261231600000` … `20261231690000` aplicadas DENTRO da transação do teste
 * (mig-txn: sem BEGIN/COMMIT, nunca `\i`), SÓ na cópia local. Usado pelo gancho `AUDG_TXN=1` de `db.ts` — ensaio do estado "depois" na suíte inteira sem tocar a cópia — e por quem
 * precisar do estado "depois"/"antes" num teste. Mesmo molde do `lossg-helpers.ts` (registro por migration, `*_ORDEM`, `viva`, `aplica`, `volta`, `md5…Sucessor`).
 *
 * ORDEM DO DEPLOY (spec/plano): 600000 → 610000 → 620000 → 630000 → 640000 → 650000 → 660000 (CREATE INDEX CONCURRENTLY, FORA de txn) → 670000 → SITE → 690000 (liga a chave `_audit_exige_ator`).
 *   • O gancho aplica as que EXISTEM NO DISCO, em ordem, menos `AUDG_FORA_DO_GANCHO`: a 660000 nunca entra (CONCURRENTLY não roda em txn: o harness recusaria) e a 690000 só entra
 *     PEDIDA PELO NOME (`aplicaAudg(c, "690000")` / `AUDG_TXN=690000`), porque ligar a chave faz toda gravação crítica pela chave de serviço SEM cabeçalho recusar (`auditoria_sem_autor`).
 *   • A 600000 é da Task 1 (tem teste próprio, `audg-permissao.test.ts`): AQUI ela não tem registro de md5 (de propósito: o número é dela); migration no disco sem registro é aplicada sempre
 *     (a guarda da própria migration a torna idempotente) e nunca desfeita pela volta. Quando as Tasks 3, 4 e 5 criarem as suas, é só acrescentar o registro em `AUDG_REG`.
 *   • ⚠️ 600000 × delta 7 da Integração (`INTEGRACAO_MIG_TXN=1`, 20261008100000): esse delta REGRAVA `fn_integracao_perm_user/_papel`, que a 600000 já alterou. Quem o reaplica é o `prepara` do
 *     teste da Integração, DEPOIS do gancho. Por isso (a) com `INTEGRACAO_MIG_TXN=1` o gancho NÃO aplica a 600000 (`pular600`), e (b) o teste que usa os dois chama `reaplica600SeFaltar(c)` DEPOIS do
 *     `prepara` (idempotente: só aplica se a proteção `auditoria` sumiu das 2 funções).
 *   • ⚠️ A 610000 faz ALTER TABLE em `audit_log`: AccessExclusive até o fim da txn. Teste com 2ª conexão em `audit_log` leva 55P03 FALSO só neste gancho (mesma classe do LOSSG_TXN/MOD_TXN):
 *     rode UM arquivo por vez, com --no-file-parallelism.
 *
 *   • `audgBlocos()`            = as migrations da frente que existem no disco, na ordem do deploy;
 *   • `audgViva(c, ate?)`       = os blocos COM registro até `ate` estão no md5 DEPOIS (ou num sucessor da cadeia); sem nenhum = false;
 *   • `aplicaAudg(c, ate?, o?)` = aplica NESTA txn o que ainda não está vivo (padrão: tudo menos `AUDG_FORA_DO_GANCHO`); devolve as travas da suíte;
 *   • `voltaAudgSePreciso(c)`   = desfaz NESTA txn, em LIFO, os `_down` dos blocos REGISTRADOS que têm alguma função no DEPOIS (colunas e tabela da 610000 FICAM; só o `_down_drop` as apaga);
 *   • `md5AudgSucessor(sig, pinado)` = regra da casa `md5…Sucessor`: pino ANTIGO do md5 de uma função que a frente troca aceita também o DEPOIS (ex.: `fn_audit` 63e5855f…).
 */
import type { Client } from "pg";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { MD5_610, MD5_620, MD5_690 } from "./audg-md5";
import { MD5_630, MD5_640 } from "./audg3-md5";
import { MD5_650, MD5_650_ALTERADAS } from "./audg-leitura-md5";
import { MD5_650_SUCESSORES, MD5_998800_SUCESSORES, MD5_999600_SUCESSORES, MD5_999910_SUCESSORES, MD5_991_SUPERADO } from "./audg-sucessores-md5";
import { REG_670 } from "./audg-passado-md5";
import { muralViva, voltaMuralSePreciso, voltaObrigAuditoriaSePreciso } from "./mural-helpers";
import { voltaCqPcpSePreciso } from "./cq-pcp-helpers";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export type AudgId = "600000" | "610000" | "620000" | "630000" | "640000" | "650000" | "660000" | "670000" | "690000";
export const AUDG_ORDEM: readonly AudgId[] = ["600000", "610000", "620000", "630000", "640000", "650000", "660000", "670000", "690000"];
/** Nunca entram por padrão: a 660000 (CREATE INDEX CONCURRENTLY) não roda em txn; a 690000 liga a chave do autor obrigatório. */
export const AUDG_FORA_DO_GANCHO: readonly AudgId[] = ["660000", "690000"];

export interface AudgArquivos {
  mig: string;
  down: string;
  drop?: string;
  /** roda FORA de transação (CREATE INDEX CONCURRENTLY): o harness não consegue aplicá-la */
  semTxn?: boolean;
}
const arq = (id: AudgId, stem: string, o: { drop?: boolean; semTxn?: boolean } = {}): AudgArquivos => ({
  mig: `supabase/migrations/20261231${id}_${stem}.sql`,
  down: `supabase/rollback/20261231${id}_${stem}_down.sql`,
  ...(o.drop ? { drop: `supabase/rollback/20261231${id}_${stem}_down_drop.sql` } : {}),
  ...(o.semTxn ? { semTxn: true } : {}),
});
/** Nomes dos arquivos (do plano: Tasks 1–5). Existir aqui não significa existir no disco: `audgBlocos` confere. */
export const AUDG_ARQUIVOS: Record<AudgId, AudgArquivos> = {
  "600000": arq("600000", "auditoria_permissao_guarda"),
  "610000": arq("610000", "auditoria_base", { drop: true }),
  "620000": arq("620000", "auditoria_gravadores"),
  "630000": arq("630000", "auditoria_gatilhos", { drop: true }),
  "640000": arq("640000", "auditoria_acoes"),
  "650000": arq("650000", "auditoria_leitura"),
  "660000": arq("660000", "auditoria_indices", { drop: true, semTxn: true }),
  "670000": arq("670000", "auditoria_passado", { drop: true }),
  "690000": arq("690000", "auditoria_exige_ator"),
};

export interface AudgBloco {
  /** Uma das funções de `MD5` (a que diz "o bloco está vivo"). */
  sentinela: string;
  /** md5(pg_get_functiondef) ANTES (null = função NOVA, criada pelo bloco) e DEPOIS de cada função que o bloco cria/redefine (assinatura completa com `public.`). */
  MD5: Record<string, { antes: string | null; depois: string }>;
  /** GUC de confirmação do `_down_drop` (`SET <guc> = 'sim'` de SESSÃO, não LOCAL), quando o bloco tem `drop`. */
  dropGuc?: string;
}

export const SIG = {
  fnAudit: "public.fn_audit()",
  eventoSecao: "public._audit_evento_secao(uuid,uuid,text,text,jsonb)",
  verbo: "public._audit_verbo(text,text,jsonb)",
  vira: "public._audit_vira(jsonb,text)",
  critica: "public._audit_critica(text,text)",
  exige: "public._audit_exige_ator()",
  ficha: "public._audit_ficha(jsonb)",
  autor: "public._audit_autor()",
  acao: "public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)",
} as const;

/** md5 ANTES de produção (e da cópia) das 2 funções que a 620000 troca — conferidos contra o clone `deployb` (a base já tem o 64º). */
export const MD5_ANTES = {
  fnAudit: "63e5855f24d17914aef609e35ffc499b",
  eventoSecao: "b102e335029fcd1e14bdb6369ffef74a",
} as const;

/**
 * Registro por migration. Os números DEPOIS vêm de `audg-md5.ts`, que o gerador (`.superpowers/sdd/2026-12-18-deploy-b/mig/620-gera.py`) escreve junto com as migrations, e são CONFERIDOS contra o
 * cabeçalho ACCEPTED-MD5 de cada arquivo pelo teste "registro" de `audg-gravadores.test.ts`. Regerou a migration → o `audg-md5.ts` muda junto (nunca à mão).
 */
const bloco610 = (): AudgBloco["MD5"] => Object.fromEntries(Object.entries(MD5_610).map(([sig, depois]) => [sig, { antes: null, depois }]));
export const AUDG_REG: Partial<Record<AudgId, AudgBloco>> = {
  // 600000 (Task 1): SEM registro aqui de propósito (os md5 são dela, em `audg-permissao.test.ts`).
  "610000": {
    sentinela: SIG.verbo,
    MD5: bloco610(),
    dropGuc: "app.confirmo_apagar_auditoria_base",
  },
  "620000": {
    sentinela: SIG.fnAudit,
    MD5: {
      [SIG.fnAudit]: { antes: MD5_ANTES.fnAudit, depois: MD5_620[SIG.fnAudit] },
      [SIG.eventoSecao]: { antes: MD5_ANTES.eventoSecao, depois: MD5_620[SIG.eventoSecao] },
    },
  },
  "670000": REG_670,
  // 630000 (Task 3, gatilhos): desde a rodada 2 ela CRIA 2 funções de gatilho (`fn_audit_oc_tecido_item`, dos itens da OC de tecido, e `fn_audit_oc_excluida`, da exclusão das OCs), que citam `_audit_acao`/`_audit_verbo`/
  // `_audit_ficha`/`audit_falhas`: sem registro o `_down_drop` da 610000 recusaria (`audg610x_em_uso`) no gancho. Por isso agora TEM registro (ANTES ausente) e `dropGuc`: o `_down` dela é só guarda (os gatilhos
  // ficam); quem os apaga é o `_down_drop`. A 640000 (acoes) troca 13 funcoes e cria 5 auxiliares. Os md5 vêm de `audg3-md5.ts`, que `630-gera.py` escreve junto com as migrations (nunca à mão).
  "630000": {
    sentinela: "public.fn_audit_oc_tecido_item()",
    MD5: MD5_630,
    dropGuc: "app.confirmo_apagar_gatilhos_auditoria",
  },
  "640000": {
    sentinela: "public._audit_perms_snap(text,uuid)",
    MD5: MD5_640,
  },
  // 650000 (Task 4, leitura da Auditoria): 20 funções NOVAS (ANTES ausente) + 1 REDEFINIDA: `historico_modelo(uuid)` (já existia, da 20261231120000; ANTES = o texto dela, DEPOIS = com a máscara da ficha do excluído).
  // Os md5 vêm de `audg-leitura-md5.ts`, que `650-gera.py` escreve junto com a migration (nunca à mão). Sem `drop`: o `_down` devolve o historico_modelo ao ANTES e apaga as 20 (o `_down_drop` da 610000 e o da 250000
  // recusam enquanto elas citam `_audit_verbo`/as colunas `entrada_*`: por isso o gancho precisa saber desfazê-la). ⚠️ Com a 650000 viva o md5 do historico_modelo NÃO é o da 20261231120000: quem fixa o md5 dele
  // (`histq-helpers`) aceita o sucessor por `md5AudgSucessor` e desfaz a 650000 ANTES do `_down` do "quem moveu" (LIFO).
  "650000": {
    sentinela: "public.auditoria_listar(jsonb,jsonb,integer)",
    MD5: {
      ...Object.fromEntries(Object.entries(MD5_650).map(([sig, depois]) => [sig, { antes: null, depois }])),
      ...MD5_650_ALTERADAS,
    },
  },
  // 660000 (Task 4, 3 índices CONCURRENTLY): nenhuma função (MD5 vazio) e fora de transação — o gancho nunca a aplica (`semTxn`) e `voltaAudgSePreciso`/`dropAudgSePreciso` a ignoram (sem função, sem `dropGuc`).
  // O registro existe para o harness SABER dela (ordem do deploy); quem prova os índices é `audg-leitura.test.ts` (texto do arquivo + os mesmos índices sem CONCURRENTLY dentro da txn).
  "660000": {
    sentinela: "idx_audit_log_busca_trgm",
    MD5: {},
  },
  "690000": {
    sentinela: SIG.exige,
    MD5: {
      [SIG.exige]: { antes: MD5_610[SIG.exige], depois: MD5_690[SIG.exige] },
    },
  },
};

export interface AudgBlocoNoDisco {
  id: AudgId;
  arq: AudgArquivos;
  reg: AudgBloco | undefined;
}

/** Os blocos cuja migration existe no disco, na ordem do deploy. `existe`/`reg` injetáveis só para testar o próprio harness. */
export function audgBlocos(
  existe: (rel: string) => boolean = (rel) => existsSync(ROOT + rel),
  reg: Partial<Record<AudgId, AudgBloco>> = AUDG_REG,
): AudgBlocoNoDisco[] {
  const out: AudgBlocoNoDisco[] = [];
  for (const id of AUDG_ORDEM) {
    const a = AUDG_ARQUIVOS[id];
    if (existe(a.mig)) out.push({ id, arq: a, reg: reg[id] });
  }
  return out;
}

/** `SET LOCAL` das migrations vale para a txn INTEIRA do teste: devolve ao normal da suíte (como o `zeraTravas` do lossg-helpers). */
export async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

const md5De = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;

/**
 * Regra da casa `md5…Sucessor`: um pino ANTIGO do md5 de uma função que esta frente redefine aceita também o DEPOIS dela — e, em cadeia, o DEPOIS do bloco seguinte que a redefina de novo
 * (o ANTES do seguinte = o DEPOIS do anterior; ex.: `_audit_exige_ator` 610000 → 690000). Outra função ou outro md5 = só o pinado. Aceita a assinatura com ou sem `public.`.
 * NUNCA trocar o número do pino à mão: ele continua valendo para o estado "antes" (cópia de hoje, produção até o deploy).
 */
export function md5AudgSucessor(sig: string, pinado: string, reg: Partial<Record<AudgId, AudgBloco>> = AUDG_REG): string[] {
  const chave = sig.startsWith("public.") ? sig : "public." + sig;
  const out = [pinado];
  for (const id of AUDG_ORDEM) {
    const m = reg[id]?.MD5[chave];
    if (m && m.antes !== null && out.includes(m.antes) && !out.includes(m.depois)) out.push(m.depois);
  }
  // sucessores de frentes POSTERIORES ao deploy da Auditoria (ex.: a `_auditoria_area` que o Mural redefine na 950000): o ANTES deles ja esta em `out` quando o pino e o da 650000
  const suc = MD5_650_SUCESSORES[chave];
  if (suc && out.includes(suc.antes) && !out.includes(suc.depois)) out.push(suc.depois);
  // 2o salto da cadeia (a `_auditoria_numjson_ok`: 650000 -> 991000 -> 998800): o ANTES da 998800 e o DEPOIS da 991000, ja em `out` quando o pino e o da 650000
  const suc2 = MD5_998800_SUCESSORES[chave];
  if (suc2 && out.includes(suc2.antes) && !out.includes(suc2.depois)) out.push(suc2.depois);
  // 3o salto (a `_auditoria_dados_mascarados`: 650000 -> 999600, a isencao das 4 chaves de dinheiro do catalogo no mapa da config): o ANTES da 999600 e o texto da 650000
  const suc3 = MD5_999600_SUCESSORES[chave];
  if (suc3 && out.includes(suc3.antes) && !out.includes(suc3.depois)) out.push(suc3.depois);
  // 3o salto da cadeia da `_auditoria_numjson_ok` (650000 -> 991000 -> 998800 -> 999910, as medidas em cm do CQ do PCP): o ANTES da 999910 e o DEPOIS da 998800, ja em `out` quando o pino e o da 650000
  const suc4 = MD5_999910_SUCESSORES[chave];
  if (suc4 && out.includes(suc4.antes) && !out.includes(suc4.depois)) out.push(suc4.depois);
  return out;
}

/** Todas as funções do bloco estão no DEPOIS (ou num texto de um bloco SEGUINTE da cadeia)? */
export async function blocoViva(c: Client, b: AudgBloco): Promise<boolean> {
  for (const [sig, { depois }] of Object.entries(b.MD5)) if (!md5AudgSucessor(sig, depois).includes((await md5De(c, sig)) ?? "")) return false;
  return true;
}
/** Alguma função do bloco está no DEPOIS (o `_down` tem o que desfazer)? Cadeia: só o texto DELE (o bloco seguinte já saiu antes, no LIFO). */
async function blocoAlgumaViva(c: Client, b: AudgBloco): Promise<boolean> {
  for (const [sig, { depois }] of Object.entries(b.MD5)) if ((await md5De(c, sig)) === depois) return true;
  return false;
}

/** Os blocos registrados no disco até `ate` (inclusive), sem os de `AUDG_FORA_DO_GANCHO` quando `ate` não foi pedido. */
function ateDe(ate?: AudgId): AudgId {
  return ate ?? "670000";
}

/** Tudo o que tem registro no disco (até `ate`; padrão = o gancho) está no DEPOIS? Sem nenhum bloco registrado no disco = false. */
export async function audgViva(c: Client, ate?: AudgId): Promise<boolean> {
  const lim = ateDe(ate);
  const bs = audgBlocos().filter((b) => b.reg && b.id <= lim && (ate !== undefined || !AUDG_FORA_DO_GANCHO.includes(b.id)));
  if (bs.length === 0) return false;
  for (const b of bs) if (!(await blocoViva(c, b.reg!))) return false;
  return true;
}

/** A proteção da 600000 está nas 2 funções de gatilho da Integração E a auxiliar existe? (sem fixar o md5 da Task 1: olha o texto) */
export async function viva600(c: Client): Promise<boolean> {
  const r = await c.query(
    `SELECT to_regprocedure('public._auditoria_pode()') IS NOT NULL
        AND (SELECT prosrc LIKE '%auditoria%' FROM pg_proc WHERE oid = to_regprocedure('public.fn_integracao_perm_user()'))
        AND (SELECT prosrc LIKE '%auditoria%' FROM pg_proc WHERE oid = to_regprocedure('public.fn_integracao_perm_papel()')) AS ok`,
  );
  return r.rows[0]?.ok === true;
}

/** Deixa a 600000 viva DEPOIS de o delta 7 da Integração ter regravado as 2 funções (o `prepara` do teste da Integração com `INTEGRACAO_MIG_TXN=1`). Idempotente; sem o arquivo = no-op. */
export async function reaplica600SeFaltar(c: Client): Promise<void> {
  const a = AUDG_ARQUIVOS["600000"];
  if (!existsSync(ROOT + a.mig)) return;
  if (await viva600(c)) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, a.mig);
  } finally {
    await zeraTravas(c);
  }
}

export interface AplicaOpcoes {
  /** não aplica a 600000 (gancho com `INTEGRACAO_MIG_TXN=1`: o delta 7 do teste da Integração a regravaria; quem usa os dois chama `reaplica600SeFaltar` depois do `prepara`) */
  pular600?: boolean;
  /** injetável só para testar o harness */
  aplica?: (c: Client, rel: string) => Promise<void>;
}

/**
 * Aplica NESTA txn, na ordem do deploy, as migrations da frente (até `ate`; padrão = tudo menos `AUDG_FORA_DO_GANCHO`) que ainda não estão vivas. No-op se vivas. A guarda md5 de cada arquivo recusa
 * (P0001) texto estranho. Migration no disco SEM registro (600000, 630000…) é aplicada sempre (idempotente pela guarda dela); a `semTxn` (660000) NUNCA (CONCURRENTLY não roda em txn).
 * `ate` pedido pelo nome inclui as de `AUDG_FORA_DO_GANCHO` até ele (ex.: "690000" liga a chave).
 */
export async function aplicaAudg(c: Client, ate?: AudgId, o: AplicaOpcoes = {}): Promise<void> {
  const lim = ateDe(ate);
  const aplica = o.aplica ?? aplicarArquivo;
  const bs = audgBlocos().filter((b) => b.id <= lim || b.id === ate);
  if (bs.length === 0) return;
  exigeBancoLocal();
  for (const b of bs) {
    if (b.arq.semTxn) continue;
    if (ate === undefined && AUDG_FORA_DO_GANCHO.includes(b.id)) continue;
    if (b.id === "600000" && o.pular600) continue;
    // a leitura (650000) exige a `_auditoria_pode` da 600000 (a guarda dela recusa sem ela, `audg650_dep`): com a 600000 pulada pelo gancho (INTEGRACAO_MIG_TXN) a leitura também fica de fora
    if (b.id === "650000" && o.pular600 && !(await c.query("SELECT to_regprocedure('public._auditoria_pode()') IS NOT NULL AS ok")).rows[0].ok) continue;
    if (b.reg && (await blocoViva(c, b.reg))) continue;
    try {
      await aplica(c, b.arq.mig);
    } finally {
      await zeraTravas(c);
    }
  }
}

/** O `_down` do Mural 950000 (adesivos/fotos/aparencia), que devolve a `_auditoria_area` ao texto da 650000. Lido do disco: ausente = no-op. */
const DOWN_MURAL_950 = "supabase/rollback/20261231950000_mural_adesivos_referencias_down.sql";
/** O `_down` do Mural 991000 (a Auditoria mostra posicao/tamanho do adesivo e as listas das fotos), que devolve a `_auditoria_numjson_ok` ao texto da 650000. Lido do disco: ausente = no-op. */
const DOWN_MURAL_991 = "supabase/rollback/20261231991000_mural_auditoria_down.sql";

/**
 * LIFO com o Mural: a 950000 redefine a `_auditoria_area` e a 991000 redefine a `_auditoria_numjson_ok` da 650000 (`MD5_650_SUCESSORES`), e a 650000 so reaplica/desfaz sobre o texto dela (`audg650_texto` /
 * `audg650_down_texto`). Se alguma das duas esta no texto do Mural (a migration viva, ex.: `MURAL_TXN=1` ou a copia ja com ela), aplica NESTA txn o `_down` dela antes de a Auditoria ser mexida: PRIMEIRO o da 991000
 * (a ultima a entrar), DEPOIS o da 950000 (SO ela: as 960000/970000 nao tocam a Auditoria). Cada uma decide pelo md5 da PROPRIA funcao (uma nao esconde a outra). No-op se nenhuma esta viva.
 * LIFO inteiro: a 992000 (a permissao propria do Mural) troca o texto de wrappers que o `_down` da 950000 fixa por md5 e RECUSA com ela viva. Entao, SO se um dos dois `_down` acima vai rodar, a 992000 sai ANTES
 * (`voltaMuralSePreciso(c, "992000")`, pela mesma sentinela `muralViva` do `mural-helpers.ts`; ausente o arquivo do `_down` ou nao viva = no-op). Nao desfaz a 992000 a quem nao precisa mexer na Auditoria.
 */
export async function desfazMuralAreaSePreciso(c: Client): Promise<void> {
  await voltaObrigAuditoriaSePreciso(c); // a 998800 (campos obrigatorios) redefine a `_auditoria_numjson_ok` por cima da 991000: sai ANTES dela (LIFO); no-op se nao esta viva
  const num = MD5_650_SUCESSORES["public._auditoria_numjson_ok(text,text)"];
  // o DEPOIS atual da 991000 OU o texto superado dela (a copia local o teve antes da correcao da revisao final; o `_down` aceita os dois)
  const mdNum = await md5De(c, "public._auditoria_numjson_ok(text,text)");
  const desfaz991 = (mdNum === num.depois || mdNum === MD5_991_SUPERADO) && existsSync(ROOT + DOWN_MURAL_991);
  const suc = MD5_650_SUCESSORES["public._auditoria_area(text)"];
  const desfaz950 = (await md5De(c, "public._auditoria_area(text)")) === suc.depois && existsSync(ROOT + DOWN_MURAL_950);
  // a 992000 (a ultima do Mural) sai primeiro: com ela viva o `_down` da 950000 recusa (os wrappers dela estao no texto da 992000)
  if ((desfaz991 || desfaz950) && (await muralViva(c, "992000"))) await voltaMuralSePreciso(c, "992000");
  if (desfaz991) {
    exigeBancoLocal();
    try {
      await aplicarArquivo(c, DOWN_MURAL_991);
    } finally {
      await zeraTravas(c);
    }
  }
  if (!desfaz950) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, DOWN_MURAL_950);
  } finally {
    await zeraTravas(c);
  }
}

/** Desfaz NESTA txn, em LIFO, os blocos REGISTRADOS que têm alguma função no DEPOIS. No-op se nenhum. Colunas e tabela da 610000 FICAM (o `_down` dela é só guarda). A 600000 nunca é desfeita. */
export async function voltaAudgSePreciso(c: Client): Promise<void> {
  await desfazMuralAreaSePreciso(c);
  for (const b of audgBlocos().reverse()) {
    if (!b.reg || !(await blocoAlgumaViva(c, b.reg))) continue;
    exigeBancoLocal();
    try {
      await aplicarArquivo(c, b.arq.down);
    } finally {
      await zeraTravas(c);
    }
  }
}

/** Ordem (LIFO) dos `_down_drop`: o que foi aplicado POR ÚLTIMO sai primeiro. Pura. */
export function ordemDropAudg(blocos: readonly AudgBlocoNoDisco[]): AudgBlocoNoDisco[] {
  return [...blocos].reverse().filter((b) => b.arq.drop);
}

/** `voltaAudgSePreciso` + os `_down_drop` (em ordem inversa) dos registrados: o estado "antes" SEM colunas/tabela. DDL na txn do teste — só na cópia local. A confirmação é GUC de SESSÃO (commit d0942270). */
export async function dropAudgSePreciso(c: Client): Promise<void> {
  await voltaCqPcpSePreciso(c); // o CQ do PCP (999900) esta POR CIMA da Auditoria e os 2 `_core` dele citam `_audit_acao` (610000): o `_down_drop` da 610000 recusa com eles vivos. Sai primeiro (LIFO); no-op se nao esta
  await voltaAudgSePreciso(c);
  for (const b of ordemDropAudg(audgBlocos())) {
    if (!b.reg?.dropGuc) continue;
    exigeBancoLocal();
    await c.query("SELECT set_config($1, 'sim', false)", [b.reg.dropGuc]);
    try {
      await aplicarArquivo(c, b.arq.drop!);
    } finally {
      await c.query("SELECT set_config($1, '', false)", [b.reg.dropGuc]);
      await zeraTravas(c);
    }
  }
}

/**
 * Desfaz NESTA txn só os blocos REGISTRADOS DEPOIS de `depoisDe` (LIFO: o `_down`, e o `_down_drop` quando o bloco tem um), deixando `depoisDe` e os anteriores vivos. Serve ao teste do `_down_drop` de um bloco
 * mais antigo (ex.: 610000): ele recusa (`audg610x_em_uso`) enquanto uma função de um bloco SEGUINTE citar as dele (a passagem do passado cita `_audit_verbo`), então o teste tira os seguintes primeiro.
 */
export async function desfazAudgDepoisDe(c: Client, depoisDe: AudgId): Promise<void> {
  // O CQ do PCP (999900/999910/999920, Deploy F) fica POR CIMA de toda a Auditoria: os 2 `_core` dele citam `_audit_acao` (610000), entao o `_down_drop` da 610000 (`audg610x_em_uso`) recusa com eles vivos, e a 999910 e o 3o salto da
  // `_auditoria_numjson_ok`. Sai PRIMEIRO (LIFO), pelos `_down` dela, cada passo pela sentinela propria; no-op se a frente nao esta viva.
  await voltaCqPcpSePreciso(c);
  if (depoisDe < "650000") await desfazMuralAreaSePreciso(c); // a 650000 vai ser desfeita: o Mural (950000) sai antes
  for (const b of audgBlocos().reverse()) {
    if (b.id <= depoisDe) break;
    if (!b.reg) continue;
    exigeBancoLocal();
    if (await blocoAlgumaViva(c, b.reg)) {
      try {
        await aplicarArquivo(c, b.arq.down);
      } finally {
        await zeraTravas(c);
      }
    }
    if (!b.arq.drop || !b.reg.dropGuc) continue;
    await c.query("SELECT set_config($1, 'sim', false)", [b.reg.dropGuc]);
    try {
      await aplicarArquivo(c, b.arq.drop);
    } finally {
      await c.query("SELECT set_config($1, '', false)", [b.reg.dropGuc]);
      await zeraTravas(c);
    }
  }
}

/** Texto do arquivo (para os testes de "registro": cabeçalho ACCEPTED-MD5, ASCII, etc.). */
export const lerArquivo = (rel: string): string => readFileSync(ROOT + rel, "utf8");

// ─────────────────────────── utilidades dos testes da frente ───────────────────────────
export const UID = (n: number): string => `a0d80000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Usuário de teste na loja `tenant` (auth.users + public.users). Sem JWT (preparação como postgres). */
export async function criaUsuario(c: Client, uid: string, tenant: string, nome: string): Promise<void> {
  await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
  await c.query(
    `INSERT INTO public.users (id, tenant_id, email, nome) VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome`,
    [uid, tenant, `${uid}@teste`, nome],
  );
}
export const setClaims = (c: Client, claims: Record<string, unknown> | string | null) =>
  c.query("SELECT set_config('request.jwt.claims', $1, true)", [claims === null ? "" : typeof claims === "string" ? claims : JSON.stringify(claims)]);
/** Login comum (o JWT do navegador). */
export const comoLogin = (c: Client, uid: string) => setClaims(c, { sub: uid, role: "authenticated" });
/** A chave de serviço do servidor: role `service_role`, SEM sub; o ator/o clique vão nos cabeçalhos (só valem aqui). */
export async function comoServico(c: Client, h: { ator?: string | null; salvar?: string | null } = {}): Promise<void> {
  await setClaims(c, { role: "service_role" });
  await setHeaders(c, h.ator || h.salvar ? { ...(h.ator ? { "x-sistrama-ator": h.ator } : {}), ...(h.salvar ? { "x-sistrama-salvar": h.salvar } : {}) } : null);
}
export const setHeaders = (c: Client, h: Record<string, unknown> | string | null) =>
  c.query("SELECT set_config('request.headers', $1, true)", [h === null ? "" : typeof h === "string" ? h : JSON.stringify(h)]);
/** Sem claims nem cabeçalhos (migration/psql/manutenção). */
export async function semClaims(c: Client): Promise<void> {
  await setClaims(c, null);
  await setHeaders(c, null);
}

/** Roda `sql` e devolve o erro (código + mensagem) sem derrubar a txn; passou = lança. */
export async function erroDe(c: Client, sql: string, params: unknown[] = []): Promise<{ code: string; message: string }> {
  await c.query("SAVEPOINT audg_e");
  try {
    await c.query(sql, params);
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT audg_e");
    await c.query("RELEASE SAVEPOINT audg_e");
    return { code: e.code, message: e.message };
  }
  await c.query("RELEASE SAVEPOINT audg_e");
  throw new Error(`esperava erro em: ${sql}`);
}
/** Roda `sql`; passando devolve null, falhando devolve o erro (sem derrubar a txn). */
export async function tentaSql(c: Client, sql: string, params: unknown[] = []): Promise<{ code: string; message: string } | null> {
  await c.query("SAVEPOINT audg_t");
  try {
    await c.query(sql, params);
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT audg_t");
    await c.query("RELEASE SAVEPOINT audg_t");
    return { code: e.code, message: e.message };
  }
  await c.query("RELEASE SAVEPOINT audg_t");
  return null;
}
