/**
 * CQ do PCP (Deploy F) - ferramentas dos testes de integracao `cq-pcp-*.test.ts`. SO na copia local: tudo roda na transacao do `withTx`
 * (BEGIN...ROLLBACK), e `aplicarArquivo` (mig-txn.ts) recusa banco que nao seja a copia. NUNCA `\i`.
 *
 * Migrations da frente (ida / volta, LIFO na volta: 999920_down -> 999910_down -> 999900_down):
 *   999900 = Config da Loja (4 interruptores) + tabela `producao_cq_pcp` + RPCs `salvar_cq_pcp` / `reabrir_cq_pcp`;
 *   999910 = so catalogo: `_auditoria_numjson_ok` mostra `linhas` e `rev` para quem nao ve custo;
 *   999920 = `fn_rebaixa_cq_pcp` + 5 gatilhos que devolvem o CQ do PCP a "pendente" quando a Expedicao e desfeita (Tarefa 5).
 * Ordem LIFO do banco inteiro (Deploy F): a 999930 (trava das etapas anteriores, `exp-trava-*`) e a MAIS NOVA e fica por cima da 999920: na volta de verdade ela sai PRIMEIRO
 * (999930_down -> 999920_down -> 999910_down -> 999900_down) e na ida entra por ULTIMO. Estes helpers nao mexem nas 6 funcoes que ela redefine (nem pinam o texto delas), entao nao a tiram da frente;
 * quem volta uma frente que as pina (S3b, S3c, Mod T1, 999730) chama `voltaExpTravaSePreciso` (exp-trava-volta.ts) antes, e a 999930 fica NEUTRA ate o fim da txn do teste.
 * Cada migration e conferida pela SUA sentinela (o estado vivo da funcao), nunca pelo numero do arquivo:
 *   999900 viva = `_salvar_cq_pcp_core` existe e NAO esta no texto NEUTRO do `_down`;
 *   999910 viva = `_auditoria_numjson_ok` no texto `0562e18f...`;
 *   999920 viva = o arquivo existe e `fn_rebaixa_cq_pcp` existe e NAO esta no texto NEUTRO do `_down` (`NEUTRO_REBAIXA`, md5 de pg_get_functiondef).
 * ATENCAO: a sentinela diz "viva", nao "igual ao arquivo de hoje". Se a frente esta viva no `postgres` e o arquivo foi editado, desfaca antes
 * (os `_down` em LIFO) e reaplique; o teste `vivo_igual_ao_arquivo` (cq-pcp-ciclo) acusa o texto velho.
 */
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { TENANT_TESTE, semJwt, um } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { comoUsuarioRls } from "./seg-b-helpers";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export const CQ_PCP_ARQUIVOS = {
  ida900: "supabase/migrations/20261231999900_cq_pcp_config_e_medidas.sql",
  down900: "supabase/rollback/20261231999900_cq_pcp_config_e_medidas_down.sql",
  drop900: "supabase/rollback/20261231999900_cq_pcp_config_e_medidas_down_drop.sql",
  ida910: "supabase/migrations/20261231999910_cq_pcp_auditoria_valores.sql",
  down910: "supabase/rollback/20261231999910_cq_pcp_auditoria_valores_down.sql",
} as const;

/** As 5 funcoes da 999900 (ordem do cabecalho ACCEPTED-MD5). */
export const CQ_PCP_FUNCOES = [
  "public._producao_cq_pcp_unico()",
  "public._salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)",
  "public.salvar_cq_pcp(uuid,jsonb,boolean,integer)",
  "public._reabrir_cq_pcp_core(uuid,uuid,integer)",
  "public.reabrir_cq_pcp(uuid,integer)",
] as const;

/** md5 de `pg_get_functiondef` que NAO mudam com a correcao da validacao (sentinelas e pinos). */
export const MD5_CQ_PCP = {
  /** `_salvar_cq_pcp_core` no texto NEUTRO do `_down` (assinatura igual => o NEUTRO nao muda). */
  coreNeutro: "ca945594a5d961e0743563fc0515f872",
  /** `_auditoria_numjson_ok` DEPOIS da 999910. */
  numjsonDepois: "0562e18ff1e07b580e26f0fa6b83721f",
  /** `_auditoria_numjson_ok` ANTES (a da 998800). */
  numjsonAntes: "9f2df31547925d63339f9a6c07c6f309",
  /** `salvar_config_loja` DEPOIS da 999700 / DEPOIS da 999900. */
  configLoja999700: "e7133f6e7e2ae345b50598ba56ace974",
  configLoja999900: "7bfbf7431d63bddab711878ce6adefb5",
} as const;

/** md5 (pg_get_functiondef) do texto NEUTRO de `fn_rebaixa_cq_pcp` = o que o `_down` da 999920 deixa. Bate com o cabecalho ACCEPTED-MD5 da migration (cq-pcp-ciclo confere). */
export const NEUTRO_REBAIXA: string | null = "a781e5ec49435577d61dac26d00c3e14";

/** Os arquivos da 999920: ida, `_down` (FREIO: troca o corpo por RETURN NULL) e `_down_drop` (opcional, apaga os 5 gatilhos e a funcao), se existirem no repositorio. */
export function arquivos999920(): { ida: string; down: string; drop: string } | null {
  const ida = readdirSync(ROOT + "supabase/migrations").find((n) => n.startsWith("20261231999920_") && n.endsWith(".sql"));
  const down = readdirSync(ROOT + "supabase/rollback").find((n) => n.startsWith("20261231999920_") && n.endsWith("_down.sql"));
  const drop = readdirSync(ROOT + "supabase/rollback").find((n) => n.startsWith("20261231999920_") && n.endsWith("_down_drop.sql"));
  if (!ida || !down || !drop) return null;
  return { ida: `supabase/migrations/${ida}`, down: `supabase/rollback/${down}`, drop: `supabase/rollback/${drop}` };
}

/** md5(pg_get_functiondef) vivo; `null` se a funcao nao existe. */
export async function md5Fn(c: Client, sig: string): Promise<string | null> {
  return (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
}

async function zeraTravas(c: Client): Promise<void> {
  // Os arquivos fazem SET LOCAL de 3 configuracoes que valem para a transacao do teste inteira: transaction_timeout = '30s' mataria um teste longo,
  // lock_timeout = '1500ms' vira ruido e o `_down` deixa check_function_bodies = off (esconderia erro de sintaxe na ida seguinte).
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/** Aplica um arquivo dentro da transacao do teste (sem BEGIN/COMMIT dele, sob SAVEPOINT) e normaliza as travas ao sair, mesmo se falhar. */
export async function aplicaArquivoCq(c: Client, rel: string): Promise<void> {
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, rel);
  } finally {
    await zeraTravas(c);
  }
}

/** A 999900 esta viva? (`_salvar_cq_pcp_core` existe e nao esta no NEUTRO.) */
export async function cqPcpViva(c: Client): Promise<boolean> {
  const m = await md5Fn(c, "public._salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)");
  return m !== null && m !== MD5_CQ_PCP.coreNeutro;
}

/** A 999910 esta viva? (`_auditoria_numjson_ok` no texto DEPOIS dela.) Exportada: o `voltaCqPcpAuditoriaSePreciso` (mural-helpers) decide por ela. */
export async function auditoriaViva(c: Client): Promise<boolean> {
  return (await md5Fn(c, "public._auditoria_numjson_ok(text,text)")) === MD5_CQ_PCP.numjsonDepois;
}

async function rebaixaViva(c: Client): Promise<boolean> {
  if (!arquivos999920()) return false;
  const m = await md5Fn(c, "public.fn_rebaixa_cq_pcp()");
  return m !== null && m !== NEUTRO_REBAIXA;
}

/**
 * Deixa a frente VIVA nesta transacao: confere CADA migration pela sua sentinela e aplica so as que faltam, na ordem 999900 -> 999910 -> 999920.
 * Se a frente ja esta viva no banco (aplicada), nao faz nada. A txn do teste e revertida: nada fica.
 */
export async function aplicaCqPcp(c: Client): Promise<void> {
  exigeBancoLocal();
  if (!(await cqPcpViva(c))) await aplicaArquivoCq(c, CQ_PCP_ARQUIVOS.ida900);
  if (!(await auditoriaViva(c))) await aplicaArquivoCq(c, CQ_PCP_ARQUIVOS.ida910);
  const a920 = arquivos999920();
  if (a920 && !(await rebaixaViva(c))) await aplicaArquivoCq(c, a920.ida);
}

/** Desfaz a frente NESTA transacao em LIFO (999920_down -> 999910_down -> 999900_down), cada passo so se a sua sentinela diz viva. Sem efeito se nao esta viva. */
export async function voltaCqPcpSePreciso(c: Client): Promise<void> {
  exigeBancoLocal();
  const a920 = arquivos999920();
  if (a920 && (await rebaixaViva(c))) await aplicaArquivoCq(c, a920.down);
  if (await auditoriaViva(c)) await aplicaArquivoCq(c, CQ_PCP_ARQUIVOS.down910);
  if (await cqPcpViva(c)) await aplicaArquivoCq(c, CQ_PCP_ARQUIVOS.down900);
}

/**
 * Roda `fn` como o papel `authenticated` do PostgREST, com o JWT de `userId` (RLS e `auth.uid()` valem), dentro de um SAVEPOINT: se `fn` lancar,
 * a transacao do teste segue usavel e papel e claims voltam ao que eram. (O `comoUsuario` de db.ts tem outra assinatura e segue como `postgres`.)
 */
export function comoUsuario<T>(c: Client, userId: string, fn: () => Promise<T>): Promise<T> {
  return comoUsuarioRls(c, userId, fn);
}

/** A linha padrao minima valida do formato `[{chave, rotulo, manual, medidas:[{tam, cm}]}]`. */
export const LINHA_OK = { chave: "busto", rotulo: "BUSTO", manual: false, medidas: [{ tam: "38", cm: 92.5 }] };

export interface PalcoCqPcp {
  modeloId: string;
  cadId: string;
  /** usuario COMUM da Loja Teste com Ver + Editar em `producao_cq_pcp` */
  editor: string;
  /** usuario COMUM da Loja Teste so com Ver */
  leitor: string;
  /** usuario COMUM da Loja Teste sem nenhuma permissao em `producao_cq_pcp` */
  semPermissao: string;
  /** usuario COMUM de OUTRA loja ativa, com Ver + Editar la */
  outraLoja: string;
}

/**
 * Palco do CQ do PCP na Loja Teste, dentro da transacao do teste: 1 modelo (`origem`) + 1 CAD + o CQ da Expedicao (`confirmada` = status 'confirmado',
 * sem servico pos-costura, entao `_cq_liberado` = true; `pendente` = o CQ da Expedicao ainda pendente) + 4 usuarios COMUNS (o unico usuario da Loja Teste
 * da copia e super admin, que passa em tudo). Gravacao direta como dono do banco, sem JWT.
 * `categoria`: `"acessorio"` poe o produto numa categoria cujo grupo e de Acessorios (o `_core` trata o rotulo das linhas manuais de outro jeito);
 * `"roupa"` numa categoria de um grupo comum; sem a opcao o produto fica sem categoria (= roupa).
 */
export async function palcoCqPcp(
  c: Client,
  o: { origem?: "interno" | "revenda" | "importado"; expedicao?: "confirmada" | "pendente"; categoria?: "acessorio" | "roupa" } = {},
): Promise<PalcoCqPcp> {
  exigeBancoLocal();
  const origem = o.origem ?? "interno";
  const expedicao = o.expedicao ?? "confirmada";
  const T = TENANT_TESTE;
  const outra = await um<{ id: string } | undefined>(
    c,
    "SELECT id FROM public.tenants WHERE id <> $1 AND coalesce(ativo, true) ORDER BY nome, id LIMIT 1",
    [T],
  );
  if (!outra) throw new Error("palcoCqPcp: preciso de uma 2a loja ativa na copia local");

  const ids = { editor: randomUUID(), leitor: randomUUID(), semPermissao: randomUUID(), outraLoja: randomUUID() };
  await semJwt(c, async () => {
    const quem: Array<[string, string, string]> = [
      [ids.editor, T, "cq editor"],
      [ids.leitor, T, "cq leitor"],
      [ids.semPermissao, T, "cq sem permissao"],
      [ids.outraLoja, outra.id, "cq outra loja"],
    ];
    for (const [id, tenant, nome] of quem) {
      await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [id, `${id}@teste`]);
      await c.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')", [id, tenant, `${id}@teste`, nome]);
    }
    const perm = async (id: string, tenant: string, editar: boolean) =>
      c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'producao_cq_pcp', true, $3)", [id, tenant, editar]);
    await perm(ids.editor, T, true);
    await perm(ids.leitor, T, false);
    await perm(ids.outraLoja, outra.id, true);
  });

  // `categoria`: o produto nasce numa categoria cujo grupo e "Acessorios" (o nome tem "acessor") ou de roupa; sem a opcao, sem categoria (= roupa)
  let categoriaId: string | null = null;
  if (o.categoria) {
    const sufixo = randomUUID().slice(0, 8);
    const grupoId = (
      await um<{ id: string }>(c, "INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, o.categoria === "acessorio" ? `ITEST Acessorios ${sufixo}` : `ITEST Vestuario ${sufixo}`])
    ).id;
    categoriaId = (
      await um<{ id: string }>(c, "INSERT INTO public.categorias_produto (tenant_id, nome, grupo_id) VALUES ($1, $2, $3) RETURNING id", [T, `ITEST categoria ${sufixo}`, grupoId])
    ).id;
  }
  const modeloId = (
    await um<{ id: string }>(
      c,
      "INSERT INTO public.modelos (tenant_id, nome, origem, categoria_principal_id) VALUES ($1, $3, $2, $4) RETURNING id",
      [T, origem, `ITEST CQ PCP ${randomUUID().slice(0, 8)}`, categoriaId],
    )
  ).id;
  const cadId = (await um<{ id: string }>(c, "INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id", [T, modeloId])).id;
  await c.query("INSERT INTO public.controle_qualidade (tenant_id, cad_id, status) VALUES ($1, $2, $3)", [
    T,
    cadId,
    expedicao === "confirmada" ? "confirmado" : "pendente",
  ]);
  return { modeloId, cadId, ...ids };
}
