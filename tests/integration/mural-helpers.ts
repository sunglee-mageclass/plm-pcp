/**
 * Frente MURAL em Estilo & Engenharia (plano docs/superpowers/plans/2026-12-21-mural-estilo-engenharia.md): as migrations de banco da Parte 2/3
 *   940000 = vagas (`mural_vagas` + 5 RPCs + 1 auxiliar), 950000 = adesivos + fotos de referencia + aparencia (4 tabelas + 5 RPCs + a `_auditoria_area` ensinada), 960000 = pedidos de troca de lancamento,
 *   970000 = o resultado da troca fica ate quem pediu confirmar (colunas visto_* + 1 RPC + 1 gatilho),
 *   980000 = ajustes do dono na troca (SO o texto de `_mural_pedir_troca_core` e `_mural_decidir_troca_core`: lacrado nao bloqueia, lancamento real bloqueia, motivo obrigatorio, destino "sem lancamento"),
 *   990000 = o tamanho do adesivo (2 colunas `largura`/`altura` em `mural_adesivos` + 1 CHECK + `mural_redimensionar_adesivo`; o `_down` APAGA a RPC, o CHECK e as colunas),
 *   991000 = a Auditoria mostra a posicao e o tamanho do adesivo, as listas das fotos e a Versao do card da Repeticao a quem nao ve custo (SO o texto de `_auditoria_numjson_ok`, da 650000; o `_down` devolve o texto da 650000; md5 em audg-sucessores-md5.ts)
 *   992000 = a permissao PROPRIA do Mural (SO o texto dos 14 wrappers `mural_*`: portao `criacao_mural` Ver + a chave da acao + a BASE do Planejamento/Desenvolvimento nas escritas, e `ALTER POLICY` nas 6 policies de leitura; o `_down` devolve os 14 wrappers ao md5 do 68o e as 6 policies ao `qual` do 68o)
 * aplicadas DENTRO da transacao do teste (mig-txn: sem BEGIN/COMMIT, nunca \i), SO na copia local. Usado pelo gancho `MURAL_TXN=1` de `db.ts` (ensaio do estado "depois" na suite
 * inteira sem tocar a copia) e por quem precisar do estado "depois"/"antes" num teste. Mesmo molde do `lacrado-helpers.ts`/`lancamento` (lanc-helpers.ts).
 *
 *   • `muralViva(c, id)`             = a migration `id` esta viva (sentinela por migration, abaixo);
 *   • `aplicaMural(c, ate?)`         = aplica NESTA txn as migrations que EXISTEM NO DISCO, em ordem (arquivo ausente = no-op; ja viva = pula); `ate` corta a cadeia;
 *   • `voltaMuralSePreciso(c, ate?)` = aplica os `_down` NESTA txn em LIFO (de 992000 ate `ate`, inclusive; default = todos), so dos que estao vivos; `ate = "992000"` desfaz SO a 992000;
 *   • `semeiaMural(c)`               = a cena dos testes (colecoes, subcolecoes, tecido, card, usuarios): tudo criado na transacao e desfeito no ROLLBACK;
 *   • `chama(c, user, sql, params)`  = roda `sql` como o PAPEL authenticated com o JWT do usuario (PostgREST real), dentro de um savepoint.
 *
 * SENTINELAS: o `_down` NEUTRALIZA os wrappers (continuam existindo, mas com o texto `mural_desativado`), entao "a funcao existe" nao basta: a sentinela e
 * "o wrapper principal existe E nao esta neutro".
 *   940000 = mural_criar_vaga(uuid,uuid,text,text,uuid,text); 950000 = mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer);
 *   960000 = mural_pedir_troca(uuid,uuid,uuid,text,text); 970000 = mural_confirmar_resultado_troca(uuid).
 *   980000 NAO cria objeto (o `_down` volta o texto da 960000, que tambem "existe e nao esta neutro"): a sentinela dela e POSITIVA no texto, `_mural_pedir_troca_core` citando `data_lancamento_real` (MARCA_VIVA).
 *   990000 = mural_redimensionar_adesivo(uuid,numeric,numeric,integer): o `_down` a APAGA (nao ha texto neutro), entao "a funcao existe" ja e "a migration esta viva".
 *   991000 NAO cria objeto (so troca o texto de `_auditoria_numjson_ok`, que existe ANTES e DEPOIS): a sentinela e POSITIVA no texto, como a da 980000 (MARCA_VIVA = a chave `mural_adesivos.x` na lista).
 *   992000 NAO cria objeto (so troca o texto dos 14 wrappers: a permissao propria do Mural): a sentinela e POSITIVA no texto de `mural_pedir_troca` (MARCA_VIVA = a chave `criacao_mural:mover_lancamento`).
 *
 * TRAVAS DO ARQUIVO: cada migration faz `SET LOCAL lock_timeout`/`transaction_timeout` (valem para a txn INTEIRA do teste): o helper devolve o `lock_timeout` de 3 s da suite ao sair.
 * ⚠️ Com `MURAL_TXN=1`, teste que abre 2a conexao tocando `colecoes`/`artigos`/`tenants` pode levar 55P03 so nesse modo (a ida pega ShareRowExclusive nelas ate o fim da txn; mesma classe do
 * `LACRADO_TXN`/`MOD_TXN`): rode UM arquivo por vez. O teste de corrida (`mural-vagas-corrida.test.ts`) precisa da migration CONFIRMADA na copia e por isso pula nesse modo.
 */
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { semJwt, um, TENANT_TESTE } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { sem999600 } from "./obrig-helpers";
import { auditoriaViva as cqPcpAuditoriaViva, voltaCqPcpSePreciso } from "./cq-pcp-helpers";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;

export type MuralId = "940000" | "950000" | "960000" | "970000" | "980000" | "990000" | "991000" | "992000";
export const MURAL_ORDEM: readonly MuralId[] = ["940000", "950000", "960000", "970000", "980000", "990000", "991000", "992000"];

export const MURAL_ARQ: Record<MuralId, { mig: string; down: string; downDrop: string }> = {
  "940000": {
    mig: "supabase/migrations/20261231940000_mural_vagas.sql",
    down: "supabase/rollback/20261231940000_mural_vagas_down.sql",
    downDrop: "supabase/rollback/20261231940000_mural_vagas_down_drop.sql",
  },
  "950000": {
    mig: "supabase/migrations/20261231950000_mural_adesivos_referencias.sql",
    down: "supabase/rollback/20261231950000_mural_adesivos_referencias_down.sql",
    downDrop: "supabase/rollback/20261231950000_mural_adesivos_referencias_down_drop.sql",
  },
  "960000": {
    mig: "supabase/migrations/20261231960000_mural_pedidos_troca.sql",
    down: "supabase/rollback/20261231960000_mural_pedidos_troca_down.sql",
    downDrop: "supabase/rollback/20261231960000_mural_pedidos_troca_down_drop.sql",
  },
  "970000": {
    mig: "supabase/migrations/20261231970000_mural_troca_resultado_visto.sql",
    down: "supabase/rollback/20261231970000_mural_troca_resultado_visto_down.sql",
    downDrop: "supabase/rollback/20261231970000_mural_troca_resultado_visto_down_drop.sql",
  },
  "980000": {
    mig: "supabase/migrations/20261231980000_mural_troca_ajustes_dono.sql",
    down: "supabase/rollback/20261231980000_mural_troca_ajustes_dono_down.sql",
    downDrop: "supabase/rollback/20261231980000_mural_troca_ajustes_dono_down_drop.sql",
  },
  "990000": {
    mig: "supabase/migrations/20261231990000_mural_adesivo_tamanho.sql",
    down: "supabase/rollback/20261231990000_mural_adesivo_tamanho_down.sql",
    downDrop: "supabase/rollback/20261231990000_mural_adesivo_tamanho_down_drop.sql",
  },
  "991000": {
    mig: "supabase/migrations/20261231991000_mural_auditoria.sql",
    down: "supabase/rollback/20261231991000_mural_auditoria_down.sql",
    downDrop: "supabase/rollback/20261231991000_mural_auditoria_down_drop.sql",
  },
  // 992000 = a permissao PROPRIA do Mural: SO troca o texto dos 14 wrappers `mural_*` e das 6 policies de leitura (nao cria objeto, entao nao tem `_down_drop`: `downDrop` vazio; nenhum teste o le).
  // O `_down` (Tarefa 4 do plano `2026-12-23-mural-permissoes`) e o primeiro da LIFO: com a 992000 viva os `_down` da 940000/950000/960000/970000/990000 recusam, e `voltaMuralSePreciso` o aplica antes deles.
  "992000": {
    mig: "supabase/migrations/20261231992000_mural_permissao_propria.sql",
    down: "supabase/rollback/20261231992000_mural_permissao_propria_down.sql",
    downDrop: "",
  },
};

const SENTINELA: Record<MuralId, string> = {
  "940000": "public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)",
  "950000": "public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)",
  "960000": "public.mural_pedir_troca(uuid,uuid,uuid,text,text)",
  "970000": "public.mural_confirmar_resultado_troca(uuid)",
  "980000": "public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)",
  "990000": "public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)",
  "991000": "public._auditoria_numjson_ok(text,text)",
  "992000": "public.mural_pedir_troca(uuid,uuid,uuid,text,text)",
};

/** Sentinela POSITIVA (a migration so troca o texto de uma funcao que a anterior cria): viva = o texto da funcao CITA a marca. As demais usam "existe e nao esta neutro". */
const MARCA_VIVA: Partial<Record<MuralId, string>> = { "980000": "data_lancamento_real", "991000": "mural_adesivos\\.x", "992000": "criacao_mural:mover_lancamento" };

/** O texto que o `_down` grava no lugar do corpo dos wrappers (a sentinela olha por ele). */
export const MARCA_NEUTRO = "mural_desativado";

const noDisco = (rel: string): boolean => existsSync(RAIZ + rel);

/** `SET LOCAL` das migrations vale para a txn INTEIRA do teste: devolve ao normal da suite. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/** A migration `id` esta viva NESTA txn? (o wrapper principal existe e nao esta neutro). */
export async function muralViva(c: Client, id: MuralId): Promise<boolean> {
  const marca = MARCA_VIVA[id];
  const r = await c.query(
    marca
      ? `SELECT coalesce(to_regprocedure($1) IS NOT NULL AND pg_get_functiondef(to_regprocedure($1)) ~ $2, false) AS ok`
      : `SELECT coalesce(to_regprocedure($1) IS NOT NULL AND pg_get_functiondef(to_regprocedure($1)) !~ $2, false) AS ok`,
    [SENTINELA[id], marca ?? MARCA_NEUTRO],
  );
  return r.rows[0].ok === true;
}

/** Aplica NESTA txn as migrations do Mural que existem no disco, em ordem (ate `ate`, inclusive). Ja viva = pula; arquivo ausente = pula. */
export async function aplicaMural(c: Client, ate: MuralId = "992000"): Promise<void> {
  exigeBancoLocal();
  try {
    for (const id of MURAL_ORDEM) {
      if (noDisco(MURAL_ARQ[id].mig) && !(await muralViva(c, id))) await aplicarArquivo(c, MURAL_ARQ[id].mig);
      if (id === ate) break;
    }
  } finally {
    await zeraTravas(c);
  }
}

/**
 * A 998800 (campos obrigatorios, Task 8B) redefine a `_auditoria_numjson_ok` POR CIMA da 991000 (o texto dela + 2 chaves): com ela viva o `_down` da 991000 RECUSA (so aceita o texto da 991000/650000). Entao o `_down` da 998800
 * sai ANTES (LIFO). Sentinela POSITIVA no texto: a funcao cita `tenant_config_obrig_permitidos.campos`. Arquivo ausente ou nao viva = no-op (idempotente: o `_down` aceita o texto de antes).
 */
export const DOWN_OBRIG_AUDITORIA_998800 = "supabase/rollback/20261231998800_obrig_auditoria_valores_down.sql";
export async function obrigAuditoriaViva(c: Client): Promise<boolean> {
  const r = await c.query(`SELECT coalesce(to_regprocedure('public._auditoria_numjson_ok(text,text)') IS NOT NULL AND pg_get_functiondef(to_regprocedure('public._auditoria_numjson_ok(text,text)')) ~ 'tenant_config_obrig_permitidos\\.campos', false) AS ok`);
  return r.rows[0].ok === true;
}
/** O texto da `_auditoria_dados_mascarados` que a 999600 (Task 16) deixa: so ela o produz (a 650000 tem outro). */
const MD5_MASCARADOS_999600 = "52a47dcb819d00760aeb7edc207ca3ac";

/**
 * CQ do PCP (Deploy F): a 999910 redefine a `_auditoria_numjson_ok` POR CIMA da 998800 (3o salto da cadeia 650000 -> 991000 -> 998800 -> 999910, `MD5_999910_SUCESSORES`): com ela viva o `_down` da 998800 RECUSA
 * (so aceita o texto dela). Entao a frente do CQ do PCP sai ANTES de tudo (LIFO), pelos `_down` dela em ordem (`voltaCqPcpSePreciso`: 999920 -> 999910 -> 999900; cada passo so se a SUA sentinela diz viva).
 * Decide pela sentinela da 999910 (o texto vivo da `_auditoria_numjson_ok`), nunca pelo numero do arquivo: se o `dropObrigSePreciso` (obrig-helpers, `SUCESSORAS_POS_OBRIG`) ja a desfez, o texto nao e mais o dela e isto e no-op;
 * se foi esta a desfazer, aquela fila ve a 999910 e a 999900 fora e pula. Nenhum `_down` roda duas vezes. No-op sem a 999910 viva.
 */
export async function voltaCqPcpAuditoriaSePreciso(c: Client): Promise<void> {
  if (!(await cqPcpAuditoriaViva(c))) return;
  await voltaCqPcpSePreciso(c);
}

/** `voltaCqPcpAuditoriaSePreciso` entra PRIMEIRO (a frente do CQ do PCP e a ultima a entrar na `_auditoria_numjson_ok`), depois a 999600 e a 998800 (obrigatorios). */
export async function voltaObrigAuditoriaSePreciso(c: Client): Promise<void> {
  await voltaCqPcpAuditoriaSePreciso(c);
  // a 999600 (campos da Integracao + isencao das 4 chaves na Auditoria) redefine `_auditoria_dados_mascarados` POR CIMA da 650000: com ela viva o `_down` da 650000 RECUSA. Sai ANTES de tudo (LIFO); no-op se nao esta viva.
  const m = (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure('public._auditoria_dados_mascarados(text,jsonb,integer)'))) AS m")).rows[0]?.m;
  if (m === MD5_MASCARADOS_999600) await sem999600(c);
  if (!noDisco(DOWN_OBRIG_AUDITORIA_998800) || !(await obrigAuditoriaViva(c))) return;
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, DOWN_OBRIG_AUDITORIA_998800);
  } finally {
    await zeraTravas(c);
  }
}

/** Desfaz NESTA txn, em LIFO, os `_down` dos que estao vivos (de 992000 ate `ate`, inclusive; default = TODOS). No-op se nenhum esta vivo. */
export async function voltaMuralSePreciso(c: Client, ate: MuralId = "940000"): Promise<void> {
  exigeBancoLocal();
  try {
    for (const id of [...MURAL_ORDEM].reverse()) {
      if (id === "991000") await voltaObrigAuditoriaSePreciso(c); // a 998800 e a ultima a entrar na `_auditoria_numjson_ok`: sai antes do `_down` da 991000
      if (noDisco(MURAL_ARQ[id].down) && (await muralViva(c, id))) await aplicarArquivo(c, MURAL_ARQ[id].down);
      if (id === ate) break;
    }
  } finally {
    await zeraTravas(c);
  }
}

// ───────────────────────────────────────────── chamadas como um usuario ─────────────────────────────────────────────
export type Res = { ok: true; rows: any[] } | { ok: false; code: string; msg: string };

/**
 * Chama como o PAPEL authenticated com o JWT do usuario (PostgREST real), dentro de um SAVEPOINT. `manter` = false desfaz o efeito (so le/valida);
 * true (padrao) deixa o efeito na txn do teste. Erro devolve `{ ok: false, code, msg }` e volta ao savepoint. `user` nulo = sem JWT (auth.uid() nulo).
 */
export async function chama(c: Client, user: string | null, sql: string, params: unknown[] = [], manter = true): Promise<Res> {
  await c.query("SAVEPOINT mural_chama");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    if (!manter) await c.query("ROLLBACK TO SAVEPOINT mural_chama");
    await c.query("RELEASE SAVEPOINT mural_chama");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT mural_chama");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT mural_chama");
    return { ok: false, code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
  }
}
/** O erro de uma chamada que DEVE falhar (lanca se passou). */
export function erro(r: Res): { code: string; msg: string } {
  if (r.ok) throw new Error("esperava erro, mas passou");
  return { code: r.code, msg: r.msg };
}
/** O 1o valor da 1a linha de uma chamada que DEVE passar (lanca com o erro se falhou). */
export function sucesso<T = any>(r: Res): T {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
  const linha = r.rows[0] ?? {};
  return linha[Object.keys(linha)[0]] as T;
}

// ───────────────────────────────────────────── a cena ─────────────────────────────────────────────
/** Ids fixos dos usuarios da cena (faixa 0b0b0b0b-…-0000009400xx; nao colidem com os de outros testes). */
export const USR = {
  editor: "0b0b0b0b-0000-4000-8000-000000940001", // perfil `editorCompleto` (Mural + Planejamento, editar) + Plan. Tecido (editar); NAO aprova troca
  editor2: "0b0b0b0b-0000-4000-8000-000000940002", // idem, outra pessoa
  leitor: "0b0b0b0b-0000-4000-8000-000000940003", // perfil `leitor` (Mural e Planejamento so VER)
  admin: "0b0b0b0b-0000-4000-8000-000000940004", // tenant_admin
  semPlano: "0b0b0b0b-0000-4000-8000-000000940005", // `editorCompleto` SEM Plan. Tecido
  outraLoja: "0b0b0b0b-0000-4000-8000-000000940006", // `editorCompleto` + Plan. Tecido, mas em OUTRA loja
} as const;

export type CenaMural = {
  /** colecao `poder_venda` com as 2 subcolecoes A e B */
  colecao: string;
  subA: string;
  subB: string;
  /** colecao `orcamento` SEM subcolecao, com `colecao_semanas` {semana "1", data 2027-04-01} */
  colecaoOrc: string;
  /** outra colecao `poder_venda` (para provar "subcolecao de outra colecao") e a subcolecao dela */
  colecaoOutra: string;
  subOutra: string;
  /** tecido da loja (Tecido 1 das vagas) e um tecido de OUTRA loja */
  artigo: string;
  artigoOutraLoja: string;
  /** card interno v1, v2 (mesma colecao) e v2 de OUTRA colecao; e um card de revenda v2 da mesma colecao */
  card: string;
  cardV2: string;
  cardV2Outra: string;
  cardRevendaV2: string;
  /** a outra loja (id do tenant) e uma colecao dela */
  outraLojaId: string;
  colecaoOutraLoja: string;
  /** usuarios (ids) */
  editor: string;
  editor2: string;
  leitor: string;
  admin: string;
  semPlano: string;
  outraLoja: string;
};

// ───────────────────────────────────────────── as permissões do Mural (as chaves novas E as antigas) ─────────────────────────────────────────────
/**
 * As chaves da permissão PRÓPRIA do Mural (migration 992000; plano `2026-12-23-mural-permissoes`): a página `criacao_mural` (Ver/Editar) e as 6 seções `soEdicao`.
 * Antes da 992000 o banco NÃO lê nenhuma delas (as RPCs do Mural olham `criacao_planejamento`); depois, lê só elas (mais o Ver do Mural e a BASE do Planejamento/Desenvolvimento).
 */
export const CHAVES_MURAL = {
  pagina: "criacao_mural",
  mover: "criacao_mural:mover_lancamento",
  aprovar: "criacao_mural:aprovar_troca_lancamento",
  vagas: "criacao_mural:vagas",
  adesivos: "criacao_mural:adesivos",
  referencias: "criacao_mural:referencias",
  aparencia: "criacao_mural:aparencia",
} as const;
/** A seção ANTIGA de aprovar a troca (a que o 68º lê). Fica concedida junto da nova: as suítes passam nos dois estados do banco. */
export const CHAVE_APROVAR_ANTIGA = "criacao_planejamento:aprovar_troca_lancamento";

/**
 * Os perfis das cenas (cada um vale nos DOIS estados do banco, antes e depois da 992000):
 *   • `editorCompleto` = Ver+Editar do Mural, as 5 opções que NÃO são aprovar (mover, vagas, adesivos, fotos, aparência) e Ver+Editar do Planejamento (a BASE; é a do 68º);
 *   • `leitor`         = só VER o Mural e só VER o Planejamento (não faz nenhuma ação);
 *   • `aprovador`      = só VER o Mural + a opção de aprovar (a nova e a antiga); NÃO edita o Planejamento nem move peça.
 */
export type PerfilMural = "editorCompleto" | "leitor" | "aprovador";

const PERFIS: Record<PerfilMural, ReadonlyArray<readonly [pagina: string, ver: boolean, editar: boolean]>> = {
  editorCompleto: [
    [CHAVES_MURAL.pagina, true, true],
    [CHAVES_MURAL.mover, true, true],
    [CHAVES_MURAL.vagas, true, true],
    [CHAVES_MURAL.adesivos, true, true],
    [CHAVES_MURAL.referencias, true, true],
    [CHAVES_MURAL.aparencia, true, true],
    ["criacao_planejamento", true, true],
  ],
  leitor: [
    [CHAVES_MURAL.pagina, true, false],
    ["criacao_planejamento", true, false],
  ],
  aprovador: [
    [CHAVES_MURAL.pagina, true, false],
    [CHAVES_MURAL.aprovar, true, true],
    [CHAVE_APROVAR_ANTIGA, true, true],
  ],
};

/**
 * Concede um perfil a uma pessoa NA txn/conexão do chamador: INSERT puro (sem `semJwt`, sem transação própria: serve também às conexões em autocommit das corridas).
 * ADITIVO: se a linha já existe (UNIQUE `user_id, pagina`), o Ver e o Editar só SOBEM (OR), nunca descem; então os perfis se combinam em qualquer ordem
 * (quem edita e aprova = `editorCompleto` + `aprovador`: o Editar do Mural de um não é apagado pelo Ver-só do outro). Para tirar permissão, apague a linha antes.
 */
export async function concedeMural(c: Client, userId: string, tenantId: string, perfil: PerfilMural): Promise<void> {
  for (const [pagina, ver, editar] of PERFIS[perfil]) {
    await c.query(
      `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, pagina) DO UPDATE
         SET pode_ver = coalesce(public.user_permissions.pode_ver, false) OR excluded.pode_ver,
             pode_editar = coalesce(public.user_permissions.pode_editar, false) OR excluded.pode_editar`,
      [userId, tenantId, pagina, ver, editar],
    );
  }
}

let seq = 0;
/**
 * Semeia a cena do Mural na txn do teste (SEM JWT, como migration/psql): modulos criacao+otb ligados na Loja Teste, 6 usuarios COMUNS (so o `admin` e tenant_admin),
 * colecoes, subcolecoes, tecido e cards. As permissoes saem de `concedeMural` (chaves novas E antigas do Mural). Nada vai ao banco de verdade: o `withTx` faz ROLLBACK.
 */
export async function semeiaMural(c: Client): Promise<CenaMural> {
  return semJwt(c, async () => {
    const suf = `${Date.now().toString(36)}${(seq++).toString(36)}`;
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    // módulos da Loja Teste (sem JWT o gatilho de `modules` deixa passar; a txn é revertida)
    const outraLojaId = (
      await um<{ id: string }>(c, `SELECT t.id FROM public.tenants t WHERE t.id <> $1 ORDER BY t.id LIMIT 1`, [T])
    ).id;
    for (const t of [T, outraLojaId]) {
      await c.query(
        `INSERT INTO public.tenant_config (tenant_id, modules) VALUES ($1, '{"criacao": true, "otb": true}'::jsonb)
         ON CONFLICT (tenant_id) DO UPDATE SET modules = coalesce(public.tenant_config.modules, '{}'::jsonb) || '{"criacao": true, "otb": true}'::jsonb`,
        [t],
      );
    }

    // usuários
    for (const [k, uid] of Object.entries(USR)) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome, papel_id = NULL`,
        [uid, k === "outraLoja" ? outraLojaId : T, `${uid}@teste`, `Mural ${k}`],
      );
      await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
      await c.query(`DELETE FROM public.user_roles WHERE user_id = $1 AND role IN ('tenant_admin','super_admin')`, [uid]);
    }
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin'::app_role) ON CONFLICT DO NOTHING`, [USR.admin]);
    const perm = (u: string, tenant: string, pagina: string, ver: boolean, edt: boolean) =>
      c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,$4,$5)`, [u, tenant, pagina, ver, edt]);
    for (const u of [USR.editor, USR.editor2, USR.semPlano]) await concedeMural(c, u, T, "editorCompleto");
    for (const u of [USR.editor, USR.editor2]) await perm(u, T, "criacao_plan_tecido", true, true);
    await concedeMural(c, USR.leitor, T, "leitor");
    await concedeMural(c, USR.outraLoja, outraLojaId, "editorCompleto");
    await perm(USR.outraLoja, outraLojaId, "criacao_plan_tecido", true, true);

    // coleção Poder de Venda com as subcoleções A (datas por lançamento) e B (só a data da subcoleção)
    const colecao = await id(`INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, $2, 'poder_venda') RETURNING id`, [T, `MURAL PV ${suf}`]);
    const subA = await id(
      `INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem, semanas, datas_semanas, data_lancamento)
       VALUES ($1, $2, 'A', 0, '{1,2}', '{"1": "2027-02-18", "2": "2027-03-04"}'::jsonb, '2027-02-01') RETURNING id`,
      [T, colecao],
    );
    const subB = await id(
      `INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem, semanas, datas_semanas, data_lancamento)
       VALUES ($1, $2, 'B', 1, '{1,2}', '{}'::jsonb, '2027-05-05') RETURNING id`,
      [T, colecao],
    );
    // coleção de orçamento sem subcoleção
    const colecaoOrc = await id(`INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, $2, 'orcamento') RETURNING id`, [T, `MURAL ORC ${suf}`]);
    await c.query(`INSERT INTO public.colecao_semanas (tenant_id, colecao_id, semana, qtd_planejada, subcolecao_id, data) VALUES ($1, $2, '1', 10, NULL, '2027-04-01')`, [T, colecaoOrc]);
    // outra coleção (e a subcoleção dela)
    const colecaoOutra = await id(`INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, $2, 'poder_venda') RETURNING id`, [T, `MURAL OUTRA ${suf}`]);
    const subOutra = await id(
      `INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem, semanas, datas_semanas) VALUES ($1, $2, 'X', 0, '{1}', '{}'::jsonb) RETURNING id`,
      [T, colecaoOutra],
    );
    // outra loja: uma coleção e um tecido
    const colecaoOutraLoja = await id(`INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, $2, 'poder_venda') RETURNING id`, [outraLojaId, `MURAL OUTRA LOJA ${suf}`]);
    const artigoOutraLoja = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [outraLojaId, `MURAL tecido outra loja ${suf}`]);
    // tecido da loja
    const artigo = await id(`INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `MURAL Crepe ${suf}`]);

    // cards
    const card = (nome: string, col: string, versao: number, origem = "interno") =>
      id(`INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [T, `${nome} ${suf}`, origem, col, versao]);
    const c1 = await card("MURAL card v1", colecao, 1);
    const c2 = await card("MURAL card v2", colecao, 2);
    const c2o = await card("MURAL card v2 outra", colecaoOutra, 2);
    const c2r = await card("MURAL card revenda v2", colecao, 2, "revenda");
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [[c1, c2, c2o, c2r]]);

    return {
      colecao, subA, subB, colecaoOrc, colecaoOutra, subOutra, artigo, artigoOutraLoja,
      card: c1, cardV2: c2, cardV2Outra: c2o, cardRevendaV2: c2r, outraLojaId, colecaoOutraLoja,
      editor: USR.editor, editor2: USR.editor2, leitor: USR.leitor, admin: USR.admin, semPlano: USR.semPlano, outraLoja: USR.outraLoja,
    };
  });
}

// ───────────────────────────────────────────── a vaga do Plan. Tecido ─────────────────────────────────────────────
export type CorPlano = { grade_total: number; semVariante?: boolean; distribuicao?: Record<string, unknown>; oculta?: boolean };
export type VagaPlanoOpts = {
  /** coleção do plano (padrão: a `colecao` da cena) e subcoleção onde a vaga mora (padrão: `subA`; `null` = "sem subcoleção") */
  colecao?: string;
  sub?: string | null;
  artigo?: string;
  nome?: string;
  cores?: CorPlano[];
  /** vínculo de OC (esconde a vaga) */
  comOc?: boolean;
  /** a vaga já tem este card (some da lista) */
  modelo?: string | null;
  status?: "pendente" | "reprovado";
  /** proporção da vaga (os tamanhos da grade) */
  proporcoes?: Record<string, number> | null;
  /** posição da vaga na linha (slot_index) */
  indice?: number;
  forro?: boolean;
  preco?: number | null;
};
export type VagaPlano = { slot: string; material: string; variantes: string[]; vts: string[]; plano: string; linha: string };

/**
 * Semeia 1 vaga do Plan. Tecido (plano → subcoleção do plano → linha → vaga → Tecido 1 + cores). `cores`: uma entrada por cor, cada uma com a variante de tecido real (criada aqui);
 * `semVariante` deixa `variante_tecido_id` nulo. Reusa o plano/subcoleção/linha se já existirem para a coleção.
 */
export async function semeiaVagaPlano(c: Client, k: CenaMural, o: VagaPlanoOpts = {}): Promise<VagaPlano> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const col = o.colecao ?? k.colecao;
    const sub = o.sub === undefined ? k.subA : o.sub;
    const art = o.artigo ?? k.artigo;
    const suf = `${Date.now().toString(36)}${(seq++).toString(36)}`;
    const plano =
      (await c.query(`SELECT id FROM public.plan_tecido WHERE colecao_id = $1`, [col])).rows[0]?.id ??
      (await id(`INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id`, [T, col]));
    const ps =
      (await c.query(`SELECT id FROM public.plan_tecido_subcolecoes WHERE plan_id = $1 AND subcolecao_id IS NOT DISTINCT FROM $2`, [plano, sub])).rows[0]?.id ??
      (await id(`INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, subcolecao_id, ordem) VALUES ($1, $2, $3, $4) RETURNING id`, [T, plano, sub, sub === k.subB ? 1 : 0]));
    const linha =
      (await c.query(`SELECT id FROM public.plan_tecido_linhas WHERE sub_id = $1 ORDER BY ordem LIMIT 1`, [ps])).rows[0]?.id ??
      (await id(`INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 0) RETURNING id`, [T, ps]));
    const slot = await id(
      `INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id, status, proporcoes, preco_venda)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8) RETURNING id`,
      [T, linha, o.indice ?? 0, o.nome ?? `Vaga plano ${suf}`, o.modelo ?? null, o.status ?? "pendente", o.proporcoes === null ? null : JSON.stringify(o.proporcoes ?? {}), o.preco ?? null],
    );
    const material = await id(
      `INSERT INTO public.plan_tecido_materiais (tenant_id, slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem) VALUES ($1, $2, $3, 'tecido', 1, 1.2, 5, 0) RETURNING id`,
      [T, slot, art],
    );
    const cores = o.cores ?? [{ grade_total: 30 }, { grade_total: 20 }];
    const variantes: string[] = [];
    const vts: string[] = [];
    let ordem = 1;
    for (const cor of cores) {
      let vt: string | null = null;
      if (!cor.semVariante) {
        const corId = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `MURAL cor ${suf} ${ordem}`]);
        vt = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, `v${ordem}`, corId]);
        vts.push(vt);
      }
      variantes.push(
        await id(
          `INSERT INTO public.plan_tecido_variantes (tenant_id, material_id, variante_tecido_id, ordem, multiplicador, grade_total, distribuicao, oculta)
           VALUES ($1, $2, $3, $4, 1, $5, $6::jsonb, $7) RETURNING id`,
          [T, material, vt, ordem, cor.grade_total, JSON.stringify(cor.distribuicao ?? {}), cor.oculta ?? false],
        ),
      );
      ordem++;
    }
    if (o.forro) {
      const forro = await id(`INSERT INTO public.plan_tecido_materiais (tenant_id, slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem) VALUES ($1, $2, $3, 'forro', 1, 0.5, 0, 1) RETURNING id`, [T, slot, art]);
      const corId = await id(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `MURAL cor forro ${suf}`]);
      const vt = await id(`INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, art, `f1`, corId]);
      await c.query(`INSERT INTO public.plan_tecido_variantes (tenant_id, material_id, variante_tecido_id, ordem, multiplicador, grade_total) VALUES ($1, $2, $3, 1, 1, 0)`, [T, forro, vt]);
    }
    if (o.comOc) {
      const oc = await id(`INSERT INTO public.ocs_tecido (tenant_id, numero_pedido) VALUES ($1, $2) RETURNING id`, [T, `MURAL-OC-${suf}`]);
      await c.query(`INSERT INTO public.plan_tecido_slot_oc (tenant_id, colecao_id, slot_id, oc_tecido_id) VALUES ($1, $2, $3, $4)`, [T, col, slot, oc]);
    }
    return { slot, material, variantes, vts, plano, linha };
  });
}
