/**
 * E2 (grade do Produto Acabado/Importado <-> card em mao dupla, Deploy E parte d) - material de apoio dos testes de banco da frente.
 * Tudo na transacao do teste (`withTx`), SO na copia local, escrevendo direto como o dono dos dados (sem JWT) - o que se testa sao as funcoes internas.
 * As tarefas seguintes da frente acrescentam a sua migration em `E2_ARQ` e reusam o palco.
 */
import { desfazSegB804SePreciso } from "./seg-b-804-helpers";
import { desfazSegB807SePreciso } from "./seg-b-807-helpers";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { um, TENANT_TESTE } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { voltaExpTravaSePreciso } from "./exp-trava-volta"; // LIFO: a 999930 (Deploy F, trava das etapas anteriores) fica por cima da 999730 em `salvar_modelo_bom` e `salvar_card_planejamento`

export const T = TENANT_TESTE;
export type Fam = "pa" | "pi";

export interface E2Arq {
  mig: string;
  down: string;
  drop: string | null;
  /** nome do GUC que o `_down_drop` exige (`'sim'`) */
  guc: string | null;
}
export const E2_ARQ: Record<string, E2Arq> = {
  "999710": {
    mig: "supabase/migrations/20261231999710_e2_grade_base.sql",
    down: "supabase/rollback/20261231999710_e2_grade_base_down.sql",
    drop: "supabase/rollback/20261231999710_e2_grade_base_down_drop.sql",
    guc: "app.confirmo_apagar_e2_grade",
  },
  "999720": {
    mig: "supabase/migrations/20261231999720_e2_grade_produto_card.sql",
    down: "supabase/rollback/20261231999720_e2_grade_produto_card_down.sql",
    drop: "supabase/rollback/20261231999720_e2_grade_produto_card_down_drop.sql",
    guc: "app.confirmo_apagar_e2_grade",
  },
  "999730": {
    mig: "supabase/migrations/20261231999730_e2_grade_card_produto.sql",
    down: "supabase/rollback/20261231999730_e2_grade_card_produto_down.sql",
    drop: "supabase/rollback/20261231999730_e2_grade_card_produto_down_drop.sql",
    guc: "app.confirmo_apagar_e2_grade",
  },
  "999740": {
    mig: "supabase/migrations/20261231999740_e2_grade_oc.sql",
    down: "supabase/rollback/20261231999740_e2_grade_oc_down.sql",
    drop: "supabase/rollback/20261231999740_e2_grade_oc_down_drop.sql",
    guc: "app.confirmo_apagar_e2_grade",
  },
  // T5: so redefine o nucleo do "Aplicar ao modelo" (aposenta); nao cria objeto: sem `_down_drop`
  "999750": {
    mig: "supabase/migrations/20261231999750_e2_aplicar_aposentado.sql",
    down: "supabase/rollback/20261231999750_e2_aplicar_aposentado_down.sql",
    drop: null,
    guc: null,
  },
  // T6 (correcao F1 + F1c): os gatilhos do vinculo produto-card e de um-produto-por-card (2 funcoes novas + 4 gatilhos, nenhuma funcao redefinida). Por cima da 750: sai ANTES dela (LIFO).
  "999755": {
    mig: "supabase/migrations/20261231999755_e2_grade_vinculo_oc.sql",
    down: "supabase/rollback/20261231999755_e2_grade_vinculo_oc_down.sql",
    drop: "supabase/rollback/20261231999755_e2_grade_vinculo_oc_down_drop.sql",
    guc: "app.confirmo_apagar_e2_grade",
  },
  // T7: o acerto unico da ida (5 funcoes + tabela de backup, nenhuma funcao redefinida). Por cima da 755: sai ANTES dela (LIFO). O `_down` apaga as 5 funcoes e deixa a tabela; o `_down_drop` apaga a tabela.
  "999760": {
    mig: "supabase/migrations/20261231999760_e2_grade_acerto.sql",
    down: "supabase/rollback/20261231999760_e2_grade_acerto_down.sql",
    drop: "supabase/rollback/20261231999760_e2_grade_acerto_down_drop.sql",
    guc: "app.confirmo_apagar_bkp_acerto_e2",
  },
};

/** Ordem de cima para baixo da cadeia (a mais nova primeiro): quem vem por cima sai antes (LIFO). Cada tarefa da frente acrescenta a sua migration aqui. */
export const E2_CADEIA_DESFAZER: Record<string, string[]> = { "999710": ["999720"], "999720": ["999730"], "999730": ["999740"], "999740": ["999750"], "999750": ["999755"], "999755": ["999760"] };

/** As funcoes NOVAS de cada migration (para saber se ela esta no ar e se o `_down_drop` ja apagou). */
const E2_SENTINELA: Record<string, string> = { "999720": "public._grade_comprado_explosao(uuid,boolean)", "999730": "public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)", "999740": "public._grade_comprado_oc_para_produto(text,uuid,text,boolean)", "999755": "public._grade_comprado_vinculo_trava()", "999760": "public._e2_grade_acerto_rodar(text)" };

/**
 * T2-c5: o ciclo da migration de baixo (`_down_drop` da 710) recusa com a migration de cima no ar (as funcoes dela citam a base). Desfaz NESTA txn as sucessoras no ar
 * (o `_down` e o `_down_drop` de cada uma, LIFO) para o ciclo da `id` poder ser provado; no-op sem sucessora no ar.
 */
export async function desfazSucessorasE2(c: Client, id: string): Promise<void> {
  await desfazSegB807SePreciso(c); // Deploy E parte (b), 999807: a funcao do gatilho cita `_grade_comprado_dono` (999710); mais nova que a 999804, sai ANTES dela (LIFO). No-op sem ela viva.
  await desfazSegB804SePreciso(c); // Deploy E parte (b), 999804: cita funcoes da 999710 (e fica por cima de toda a cadeia): sai ANTES (LIFO). No-op sem ela viva.
  for (const s of E2_CADEIA_DESFAZER[id] ?? []) {
    await desfazSucessorasE2(c, s);
    if (s === "999750") {
      await desfazE2_750SePreciso(c); // sem funcao nova: "no ar" = o nucleo no texto dela; sem `_down_drop`
      continue;
    }
    const a = E2_ARQ[s];
    if ((await c.query("SELECT to_regprocedure($1) IS NOT NULL AS ok", [E2_SENTINELA[s]])).rows[0].ok) {
      await aplicaE2(c, s, "down");
      if (a.drop && a.guc) {
        await c.query("SELECT set_config($1, 'sim', true)", [a.guc]);
        await aplicaE2(c, s, "drop");
        await c.query("SELECT set_config($1, '', true)", [a.guc]);
      }
    }
  }
}

export const FUNCOES_BASE = [
  "public._grade_comprado_produto_do_card(uuid)",
  "public._grade_comprado_dono(text,uuid)",
  "public._grade_comprado_canon(jsonb)",
  "public._grade_comprado_prop_canon(jsonb)",
  "public._grade_comprado_confere(uuid,jsonb,jsonb)",
  "public._grade_comprado_linhas_do_produto(text,uuid)",
  "public._grade_comprado_travar(uuid[],text,uuid[])",
] as const;

/** md5 (pg_get_functiondef) das 7 funcoes da base, congelados quando a migration 999710 foi gerada. */
export const MD5_BASE: Record<(typeof FUNCOES_BASE)[number], string> = {
  "public._grade_comprado_produto_do_card(uuid)": "fb670e69d4b8a7079b936f185d25486a",
  "public._grade_comprado_dono(text,uuid)": "03b53cc325a82bf94da070af5671e03c",
  "public._grade_comprado_canon(jsonb)": "b1c2a7b7b49f1c7a941891ac90952ecf",
  "public._grade_comprado_prop_canon(jsonb)": "838f25850400f0ea7c4d94a02ff1abf2",
  "public._grade_comprado_confere(uuid,jsonb,jsonb)": "cba41b826c1d5519f3c86dcfe2c94ecc",
  "public._grade_comprado_linhas_do_produto(text,uuid)": "37ca44a6ed631d7598e4f21dfca7d119",
  "public._grade_comprado_travar(uuid[],text,uuid[])": "94c7861e896800225a44483c124ff6ba",
};

/** Destrava o que a migration (`transaction_timeout`, `lock_timeout`) deixou na transacao do teste. */
export async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

export async function aplicaE2(c: Client, id: string, qual: "ida" | "down" | "drop"): Promise<void> {
  exigeBancoLocal();
  if (id === "999730") await voltaExpTravaSePreciso(c); // Deploy F (999930): a ida e a volta da 999730 recusam o texto que a 999930 deixa em `salvar_modelo_bom` e `salvar_card_planejamento`; ela fica NEUTRA ate o fim da txn do teste
  const a = E2_ARQ[id];
  const rel = qual === "ida" ? a.mig : qual === "down" ? a.down : a.drop;
  if (!rel) throw new Error(`E2 ${id}: sem arquivo ${qual}`);
  try {
    await aplicarArquivo(c, rel);
  } finally {
    await zeraTravas(c);
  }
}

export const md5Fn = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;

export async function tenta(c: Client, fn: () => Promise<unknown>): Promise<{ code?: string; message: string } | null> {
  await c.query("SAVEPOINT sp_e2");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT sp_e2");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT sp_e2");
    return { code: e?.code, message: String(e?.message ?? "") };
  }
}

/** Claims de JWT da transacao (sem usuario = como o kit/psql). Nunca `SET ROLE`: o EXECUTE revogado daria um 42501 que nao e o testado. */
export const jwt = (c: Client, uid: string | null): Promise<unknown> =>
  c.query("SELECT set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);

/**
 * Ciclo da ida e volta de UMA migration da E2: ida (e de novo, idempotente) -> `_down_drop` antes do `_down`? (so confere se `recusaAntes`) -> `_down`
 * -> `_down_drop` sem GUC (recusa) -> `_down_drop` com GUC -> ida de novo. `quando` recebe cada fase para o teste conferir md5/ACL no ponto certo.
 */
export async function idaVoltaE2(
  c: Client,
  id: string,
  quando: Partial<Record<"depoisIda" | "depoisDown" | "depoisDrop" | "depoisIdaDeNovo", () => Promise<void>>> = {},
): Promise<{ semGuc: { code?: string; message: string } | null }> {
  const a = E2_ARQ[id];
  await aplicaE2(c, id, "ida");
  await aplicaE2(c, id, "ida");
  await quando.depoisIda?.();
  await desfazSucessorasE2(c, id);
  await aplicaE2(c, id, "down");
  await quando.depoisDown?.();
  let semGuc: { code?: string; message: string } | null = null;
  if (a.drop && a.guc) {
    await c.query("SELECT set_config($1, '', true)", [a.guc]);
    semGuc = await tenta(c, () => aplicaE2(c, id, "drop"));
    await c.query("SELECT set_config($1, 'sim', true)", [a.guc]);
    await aplicaE2(c, id, "drop");
    await c.query("SELECT set_config($1, '', true)", [a.guc]);
    await quando.depoisDrop?.();
  }
  await aplicaE2(c, id, "ida");
  await quando.depoisIdaDeNovo?.();
  return { semGuc };
}

// ───────────────────────────────────────────── palco (dados na transacao do teste) ─────────────────────────────────────────────
/** Grupo de produto; `acessorio` o faz casar com `_grupo_eh_acessorio` (o nome tem "acessor"). */
export async function criaGrupo(c: Client, acessorio = false, tenant: string = T): Promise<string> {
  return (await um<{ id: string }>(c, "INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [tenant, `E2G ${acessorio ? "Acessorios" : "Roupas"} ${randomUUID().slice(0, 8)}`])).id;
}

/** Outra loja (nasce na transacao) com 1 usuario COMUM; devolve {tenant, user}. */
export async function outraLoja(c: Client): Promise<{ tenant: string; user: string }> {
  const tenant = (await um<{ id: string }>(c, "INSERT INTO public.tenants (nome) VALUES ($1) RETURNING id", [`E2G outra loja ${randomUUID().slice(0, 8)}`])).id;
  const user = randomUUID();
  await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [user, `${user}@e2g.teste`]);
  await c.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'E2G comum', 'user')", [user, tenant, `${user}@e2g.teste`]);
  return { tenant, user };
}

export interface OpcoesCardProduto {
  fam?: Fam;
  tenant?: string;
  grupo?: string | null;
  proporcao?: Record<string, unknown>;
  /** quantidades por cor (ordem 0, 1, ...); `qtd_total` do produto = soma */
  qtds?: number[];
  semCard?: boolean;
}
export interface CardProduto { card: string | null; produto: string; fam: Fam }

/** Produto PA/PI com as cores dadas e (salvo `semCard`) o card ligado a ele. Escrita direta (sem JWT). */
export async function criaProduto(c: Client, o: OpcoesCardProduto = {}): Promise<CardProduto> {
  const fam: Fam = o.fam ?? "pa";
  const tenant = o.tenant ?? T;
  const qtds = o.qtds ?? [60, 40];
  const card = o.semCard ? null : (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, $3) RETURNING id", [tenant, `E2G card ${randomUUID().slice(0, 8)}`, fam === "pa" ? "revenda" : "importado"])).id;
  const tab = fam === "pa" ? "produtos_acabados" : "produtos_importados";
  const tabVar = fam === "pa" ? "produto_acabado_variantes" : "produto_importado_variantes";
  const colVar = fam === "pa" ? "produto_acabado_id" : "produto_importado_id";
  const produto = (
    await um<{ id: string }>(
      c,
      `INSERT INTO public.${tab} (tenant_id, nome, modelo_id, grupo_id, grade_proporcao, qtd_total) VALUES ($1, $2, $3, $4, $5::jsonb, $6) RETURNING id`,
      [tenant, `E2G produto ${randomUUID().slice(0, 8)}`, card, o.grupo === undefined ? null : o.grupo, JSON.stringify(o.proporcao ?? { P: 1, M: 2, G: 1 }), qtds.reduce((a, x) => a + x, 0)],
    )
  ).id;
  for (let i = 0; i < qtds.length; i++) {
    await c.query(`INSERT INTO public.${tabVar} (tenant_id, ${colVar}, ordem, qtd) VALUES ($1, $2, $3, $4)`, [tenant, produto, i, qtds[i]]);
  }
  return { card, produto, fam };
}

/** OC com 1 item do produto (`status` do item = encomendado | recebido). Devolve {oc, item}. */
export async function criaOc(c: Client, p: CardProduto, status: "encomendado" | "recebido", numero: string, tenant: string = T): Promise<{ oc: string; item: string }> {
  const cab = p.fam === "pa" ? "ocs_p_acabado" : "ocs_importado";
  const it = `${cab}_itens`;
  const col = p.fam === "pa" ? "produto_acabado_id" : "produto_importado_id";
  const oc = (await um<{ id: string }>(c, `INSERT INTO public.${cab} (tenant_id, numero, status) VALUES ($1, $2, $3) RETURNING id`, [tenant, numero, status])).id;
  const item = (await um<{ id: string }>(c, `INSERT INTO public.${it} (tenant_id, oc_id, ordem, ${col}, nome_produto, status) VALUES ($1, $2, 1, $3, 'E2G item', $4) RETURNING id`, [tenant, oc, p.produto, status])).id;
  return { oc, item };
}

/** Fecha o custo e/ou lacra o card (colunas do card; os gatilhos de quem edita so olham quem tem JWT). */
export async function marcaCard(c: Client, card: string, o: { custoFechado?: boolean; lacrado?: boolean }): Promise<void> {
  if (o.custoFechado) await c.query("UPDATE public.modelos SET custo_fechado_em = now(), custo_fechado_por_nome = 'E2G' WHERE id = $1", [card]);
  if (o.lacrado) await c.query("UPDATE public.modelos SET lacrado = true, lacrado_em = now(), lacrado_por_nome = 'E2G' WHERE id = $1", [card]);
}

/** Cria o CAD do card e o seu controle de qualidade (`status` do Pre; `statusPos` opcional). */
export async function criaCq(c: Client, card: string, status: "pendente" | "confirmado", statusPos: "pendente" | "confirmado" = "pendente"): Promise<string> {
  const cad = (await um<{ id: string }>(c, "INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id", [T, card])).id;
  await c.query(
    "INSERT INTO public.controle_qualidade (tenant_id, cad_id, status, confirmado_at, status_pos, confirmado_pos_at) VALUES ($1, $2, $3, $4, $5, $6)",
    [T, cad, status, status === "confirmado" ? new Date() : null, statusPos, statusPos === "confirmado" ? new Date() : null],
  );
  return cad;
}

/** O advisory de transacao que esta sessao segura para a chave texto (hashtext, como as funcoes de trava). */
export async function seguraAdvisory(c: Client, chave: string): Promise<boolean> {
  return (
    await c.query(
      `SELECT EXISTS (SELECT 1 FROM pg_locks l WHERE l.locktype = 'advisory' AND l.pid = pg_backend_pid() AND l.granted
                         AND l.classid = ((hashtext($1)::bigint >> 32) & 4294967295)::oid AND l.objid = (hashtext($1)::bigint & 4294967295)::oid) AS ok`,
      [chave],
    )
  ).rows[0].ok as boolean;
}

/** md5 DEPOIS da 999720 nas funcoes que ela redefine e que os testes antigos fixam (a 720 esta no ar nesta txn se alguma delas esta no DEPOIS). */
export const MD5_720_DEPOIS: Record<string, string> = {
  "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)": "5ae9379a08a446a1c13ad3a1f6c2a3c6",
  "public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)": "dcf34d609f5c62dc5706981e026243ac",
  "public._salvar_produto_acabado_core(uuid,jsonb,jsonb)": "56b6973824abe1deced20d8b023d5442",
  "public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)": "bed58cba6d0781a23d6803d4e2163535",
};

/** md5 DEPOIS da 999730 (card -> produto) nas 9 funcoes que ela redefine; a 730 esta no ar nesta txn se alguma esta no DEPOIS. */
export const MD5_730_DEPOIS: Record<string, string> = {
  "public._salvar_grade_revenda_core(uuid,jsonb,integer)": "fd9fc52896cc4fec8072371a8edd7193",
  "public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)": "7c3c0fbc506952e1f338806a6eef1c8f",
  "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)": "a2770de6fd9b977e923df8ee86d8c52d",
  "public._aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)": "3b665f6b4fe47366cf785a119106541d",
  "public.salvar_grade_revenda(uuid,jsonb,integer)": "14c47d17a808c6799e966a2f8690430f",
  "public.exportar_salvar_grades(jsonb)": "0758c950ef7cbb11d56eb94342b5d21d",
  // rodada de correcao 1: os 2 wrappers que travam o card pela ordem unica (I1)
  "public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)": "52dea1d74aefeb293904fb22782ed541",
  "public.salvar_grade_revenda_inicial(uuid,jsonb,integer)": "b0e134aa6f0081abd0a0053267669d97",
  // rodada de correcao 2 (ruling T3-r1b): a troca de origem do Sheet (antes c62fcd83, o texto da 995000)
  "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)": "16e639b95b1c66c3d6120a4b951c0256",
};

/** md5 DEPOIS da 999740 (OC -> produto -> card) nas funcoes que ela redefine (etapa i: os 2 nucleos do Salvar dos itens da OC; as etapas ii e iii acrescentam as suas); a 740 esta no ar nesta txn se alguma esta no DEPOIS. */
export const MD5_740_DEPOIS: Record<string, string> = {
  "public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)": "1b665d371106aaeb574364cb8e8d5397",
  "public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)": "83deb9b5974778bde7aa834317fcb12d",
  "public._vincular_oc_p_acabado_core(uuid,uuid)": "da612d20909589fc28b17a9a3db10e58",
  "public._vincular_oc_importado_core(uuid,uuid)": "64210d182ed3bd7dd911a8cd37ac7337",
  "public._reabrir_custo_core(uuid)": "2196c9f51c9a952ac090efb2afdac39b",
  // T4-p3: reabrir o Lacrado (470000 -> 740). Pino "ANTES ou DEPOIS": quem anda a cadeia do Lacrado desfaz a 740 antes do `_down` da 470000 (lacrado-helpers)
  "public._reabrir_lacrado_core(uuid)": "1f5ffa44ac136670135e0aabc77716bd",
};

/**
 * md5 do nucleo `_aplicar_produto_ao_modelo_core(uuid)` ANTES (o texto que apagava e refazia a grade do card) e DEPOIS da 999750 (so o RAISE `aplicar_ao_modelo_aposentado`). Pino "ANTES ou DEPOIS":
 * os testes que chamam a RPC `aplicar_produto_ao_modelo` perguntam `aplicarAoModeloAposentado(c)` e esperam a recusa (999750 no ar) ou o comportamento antigo (nao esta).
 */
export const MD5_750_ANTES = "24c3488391ac79b8d9646517eaf97b44";
export const MD5_750_DEPOIS: Record<string, string> = { "public._aplicar_produto_ao_modelo_core(uuid)": "e390be31844a06aa20e3ea92f2710567" };

/** A 999750 esta no ar NESTA txn? (o nucleo do "Aplicar ao modelo" esta no texto dela) */
export async function aplicarAoModeloAposentado(c: Client): Promise<boolean> {
  for (const [sig, depois] of Object.entries(MD5_750_DEPOIS)) if ((await md5Fn(c, sig)) === depois) return true;
  return false;
}

/** md5 das 2 funcoes de gatilho da 999755 (NOVAS: sem texto de ANTES): `_grade_comprado_vinculo_trava` (vinculo com pedido) e `_grade_comprado_um_produto_trava` (F1c: um produto por card). Gatilhos: 2 de cada, nas 2 tabelas do produto. */
export const MD5_755 = "b52bda423fc26cc22337a380425f9b1f";
export const SIG_755 = "public._grade_comprado_vinculo_trava()";
export const MD5_755_UM = "b5ea3c396281af559fcf8fc6a89974d1";
export const SIG_755_UM = "public._grade_comprado_um_produto_trava()";

/**
 * Roda `fn` com o gatilho `trg_aac_e2_card_um_produto` (999755, F1c) DESLIGADO nesta txn. Para a SEMENTE de testes que medem quem trava o card (`seguraAdvisory`): ligar um produto a um card
 * pega a trava consultiva do card ate o fim da transacao (e o desenho do gatilho), e isso mascararia o "nada travado". Nao e atalho para testar a regra: so a semente passa por aqui. No-op sem o gatilho.
 */
export async function semGatilhoUmProduto<R>(c: Client, fn: () => Promise<R>): Promise<R> {
  const tabs = ["produtos_acabados", "produtos_importados"];
  const existe = (await c.query("SELECT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_aac_e2_card_um_produto' AND NOT t.tgisinternal) AS v")).rows[0].v === true;
  if (existe) for (const t of tabs) await c.query(`ALTER TABLE public.${t} DISABLE TRIGGER trg_aac_e2_card_um_produto`);
  try {
    return await fn();
  } finally {
    if (existe) for (const t of tabs) await c.query(`ALTER TABLE public.${t} ENABLE TRIGGER trg_aac_e2_card_um_produto`);
  }
}

/** A 999755 esta no ar NESTA txn? (o gatilho `trg_aac_e2_vinculo_oc` existe em alguma das 2 tabelas do produto) */
export async function vinculoOcNoAr(c: Client): Promise<boolean> {
  return (
    await c.query("SELECT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal AND t.tgrelid IN ('public.produtos_acabados'::regclass, 'public.produtos_importados'::regclass)) AS v")
  ).rows[0].v === true;
}

/** A 999760 (acerto da ida) esta no ar NESTA txn? (a funcao que grava existe) */
export async function acertoNoAr(c: Client): Promise<boolean> {
  return (await c.query("SELECT to_regprocedure('public._e2_grade_acerto_rodar(text)') IS NOT NULL AS v")).rows[0].v === true;
}

/** Desfaz NESTA txn a 999760 (o `_down` apaga as 5 funcoes; a tabela de backup fica, o `_down_drop` e do ciclo). LIFO: a 760 fica por cima da 755 (sai primeiro). No-op sem ela no ar. */
export async function desfazE2_760SePreciso(c: Client): Promise<void> {
  await desfazSegB807SePreciso(c); // Deploy E parte (b), 999807: a funcao do gatilho cita `_grade_comprado_dono` (999710); mais nova que a 999804, sai ANTES dela (LIFO). No-op sem ela viva.
  await desfazSegB804SePreciso(c); // Deploy E parte (b), 999804: por cima da cadeia da E2, sai ANTES da 999760 (LIFO). No-op sem ela viva.
  if (await acertoNoAr(c)) await aplicaE2(c, "999760", "down");
}

/** Desfaz NESTA txn a 999755 (o `_down` apaga os 2 gatilhos; a funcao fica inerte, o `_down_drop` e do ciclo). LIFO: a 755 fica por cima da 750. No-op sem ela no ar. */
export async function desfazE2_755SePreciso(c: Client): Promise<void> {
  await desfazE2_760SePreciso(c); // LIFO: a 999760 sai antes da 999755
  if (await vinculoOcNoAr(c)) await aplicaE2(c, "999755", "down");
}

/** Desfaz NESTA txn a 999750 (o `_down` devolve o texto de ANTES; nao ha `_down_drop`). LIFO: a 750 fica por cima da 740 e a 755 por cima dela (sai primeiro). No-op sem ela no ar. */
export async function desfazE2_750SePreciso(c: Client): Promise<void> {
  await desfazE2_755SePreciso(c); // LIFO: a 999755 sai antes da 999750
  if (await aplicarAoModeloAposentado(c)) await aplicaE2(c, "999750", "down");
}

/** Desfaz NESTA txn a 999740 (o `_down` devolve os textos de ANTES; as funcoes novas ficam inertes). LIFO: a 740 fica por cima da 730. No-op sem ela no ar. */
export async function desfazE2_740SePreciso(c: Client): Promise<void> {
  await desfazE2_750SePreciso(c); // LIFO: a 999750 sai antes da 999740
  for (const [sig, depois] of Object.entries(MD5_740_DEPOIS)) {
    if ((await md5Fn(c, sig)) === depois) {
      await aplicaE2(c, "999740", "down");
      return;
    }
  }
}

/** Desfaz NESTA txn a 999730 (o `_down` devolve os 9 textos de ANTES; as 4 novas ficam inertes). LIFO: a 730 fica por cima da 720 e de E1/Explosao/S3d/995500. No-op sem ela no ar. */
export async function desfazE2_730SePreciso(c: Client): Promise<void> {
  await voltaExpTravaSePreciso(c); // LIFO (Deploy F, 999930): a mais nova do banco sai primeiro (as 6 funcoes dela voltam ao DEPOIS da 999730; no-op sem ela)
  await desfazE2_740SePreciso(c); // LIFO: a 999740 sai antes da 999730
  for (const [sig, depois] of Object.entries(MD5_730_DEPOIS)) {
    if ((await md5Fn(c, sig)) === depois) {
      await aplicaE2(c, "999730", "down");
      return;
    }
  }
}

/**
 * Desfaz NESTA txn a 999720 (o `_down` devolve os 9 textos de ANTES; as 6 novas ficam inertes). A 998700/998000 (Explosao), a 5b (importar) e os testes de produto/Explosao antigos so
 * enxergam o texto da propria epoca: quem os usa chama isto ANTES de desfazer a cadeia (LIFO, a 720 e a mais nova). No-op sem a 720 no ar.
 */
export async function desfazE2SePreciso(c: Client): Promise<void> {
  await desfazE2_730SePreciso(c); // LIFO: a 999730 sai antes da 999720
  for (const [sig, depois] of Object.entries(MD5_720_DEPOIS)) {
    if ((await md5Fn(c, sig)) === depois) {
      await aplicaE2(c, "999720", "down");
      return;
    }
  }
}
