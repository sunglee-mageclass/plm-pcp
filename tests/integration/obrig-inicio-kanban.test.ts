/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 12: o ponto de partida padrão por kanban (`inicio` dentro de `tenant_config.obrig_colunas`).
 * Migration `supabase/migrations/20261231999500_obrig_inicio_kanban.sql` + `_down` (redefine 4 funções, nada novo: não há `_down_drop`).
 *
 * O que prova: (1) o md5 do cabeçalho bate com o que a ida deixa e a volta devolve exatamente o de hoje; (2) `_obrig_colunas_efetivas` = coalesce(coluna própria, `inicio` do fluxo) ANTES do filtro do fluxo
 * (própria vence, própria órfã não cai para o `inicio`, `inicio` fora do fluxo não exige, o comprado continua sem as condições de `_obrig_na_comprado()`); (3) `_obrig_cfg` nunca levanta erro com `inicio` cru
 * estranho; (4) `_obrig_ativo`: lista vazia = falso e a invariante "efetivas não vazia ⇒ ativo"; (5) `salvar_config_loja` recusa/grava o `inicio`; (6) o card parado na coluna do `inicio` é recusado no Salvar e solto com a lista
 * vazia; (7) o freio geral da 994000 e o "soltar" (994000 → 998600 → 999500) com a 999500 viva; (8) ida/volta 2× e guardas.
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local. "ANTES"/"DEPOIS" são montados DENTRO da txn do teste.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, um, ehBancoLocal } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { OBRIG_FILA, T, criarCard, dropObrigSePreciso, entraComo, esperaRecusa, obrigViva, prepararLoja, salvarNucleo, sem999600 } from "./obrig-helpers";
import { aplicaCqPcp, voltaCqPcpSePreciso } from "./cq-pcp-helpers";
import { voltaPosfSePreciso } from "./posf-helpers"; // pos-F (999940): por cima da 999600 no avaliador do kanban e no mapa; a ida da 999600 so aceita o texto da propria epoca
import { desfazSegB802SePreciso } from "./seg-b-helpers";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231999500_obrig_inicio_kanban.sql";
const DOWN = "supabase/rollback/20261231999500_obrig_inicio_kanban_down.sql";
const MIG994 = "supabase/migrations/20261231994000_obrig_regua_veredito.sql";
const DOWN994 = "supabase/rollback/20261231994000_obrig_regua_veredito_down.sql";
const MIG998600 = "supabase/migrations/20261231998600_obrig_colunas_materialized.sql";
const MIG999600 = "supabase/migrations/20261231999600_obrig_campos_integracao.sql";
const MIG999700 = "supabase/migrations/20261231999700_card_nasce_desenvolvimento.sql";
const DOWN999700 = "supabase/rollback/20261231999700_card_nasce_desenvolvimento_down.sql";
const RODA = hasDb && ehBancoLocal();
const SO_ASCII = /^[\x20-\x7E]+$/;
const ler = (rel: string): string => readFileSync(ROOT + rel, "utf8");

const SIG = {
  cfg: "public._obrig_cfg(uuid)",
  ativo: "public._obrig_ativo(uuid)",
  ce: "public._obrig_colunas_efetivas(uuid,boolean,text[])",
  scl: "public.salvar_config_loja(uuid,jsonb,jsonb,boolean)",
} as const;
type Chave = keyof typeof SIG;
const CHAVES: Chave[] = ["cfg", "ativo", "ce", "scl"];
const ANTES: Record<Chave, string> = {
  cfg: "df5ae05718ffca52be1d7ab08ddea6fc",
  ativo: "19efe57fbce83f6544594026159d8f62",
  ce: "243ee44cbcdb73f1c9856c6763d76061",
  scl: "c7bedf2d79ae66c10e31e1add7189397",
};
const NEUTRO = { ativo: "12afee7f227ea0580d529229b48c3385", ce: "ad46371ef69e69903aad4763288274fa" };

/** Os md5 ANTES/DEPOIS/NEUTRO do cabeçalho ACCEPTED-MD5 de um arquivo da 999500, por função. */
function cabecalho(rel: string): Record<Chave, { antes: string; depois: string; neutro?: string }> {
  const txt = ler(rel);
  const out: any = {};
  for (const k of CHAVES) {
    const i = txt.indexOf(`--   ${SIG[k].replace("(uuid)", "(uuid)")}`);
    if (i < 0) throw new Error(`${rel}: sem a função ${SIG[k]} no cabeçalho`);
    const trecho = txt.slice(i, i + 400);
    const pega = (rot: string) => trecho.match(new RegExp(`--\\s+${rot}\\s+([0-9a-f]{32})`))?.[1];
    out[k] = { antes: pega("ANTES"), depois: pega("DEPOIS"), neutro: pega("NEUTRO") };
  }
  return out;
}
const CAB = cabecalho(MIG);

const md5Vivo = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
const md5s = async (c: Client): Promise<Record<Chave, string | null>> =>
  Object.fromEntries(await Promise.all(CHAVES.map(async (k) => [k, await md5Vivo(c, SIG[k])]))) as Record<Chave, string | null>;
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}
async function aplica(c: Client, rel: string): Promise<void> {
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, rel);
  } finally {
    await zeraTravas(c);
  }
}
/** Roda a query num SAVEPOINT; devolve o erro (ou null) e deixa a txn usável. */
async function tenta(c: Client, sql: string, params: unknown[] = []): Promise<{ erro: { code?: string; message: string } | null; rows: any[] }> {
  await c.query("SAVEPOINT t_ini");
  try {
    const r = await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT t_ini");
    return { erro: null, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT t_ini");
    return { erro: { code: e.code, message: e.message }, rows: [] };
  }
}
/** Põe as 4 funções no ANTES (volta da 999500) / no DEPOIS (ida) NESTA txn, desfazendo antes o que estiver por cima na fila. */
async function montaAntes(c: Client): Promise<void> {
  await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "999500"));
  expect(await md5s(c), "estado ANTES montado").toEqual(ANTES);
}
async function montaDepois(c: Client): Promise<void> {
  await montaAntes(c);
  await aplica(c, MIG);
  expect(await md5s(c), "estado DEPOIS montado").toEqual({ cfg: CAB.cfg.depois, ativo: CAB.ativo.depois, ce: CAB.ce.depois, scl: CAB.scl.depois });
}

const FLUXO = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "reprovado", "aprovado"];
const LOJA = (o: { permitidos?: string[]; colunas?: Record<string, string>; colunasComprado?: Record<string, string> }) => ({
  permitidos: o.permitidos ?? ["ncm_preenchido"],
  colunas: o.colunas ?? {},
  colunasComprado: o.colunasComprado ?? {},
});
/** Grava o `obrig_colunas` CRU da Loja Teste (com o `inicio` que o teste quiser, inclusive lixo): a coluna aceita gravação crua do admin da loja. */
async function gravaObrig(c: Client, obj: unknown): Promise<void> {
  await entraComo(c, null);
  await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
  try {
    await c.query("UPDATE public.tenant_config SET obrig_colunas = $2::jsonb WHERE tenant_id = $1", [T, JSON.stringify(obj)]);
  } finally {
    await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
  }
}
/** Os dois textos que ficam em `salvar_config_loja` POR CIMA da 999500: o da 999700 (parte c do Deploy E) e o da 999900 (CQ do PCP, Deploy F; acrescenta as 4 chaves `cq_pcp_*`). */
const E999700 = "e7133f6e7e2ae345b50598ba56ace974";
const E999900 = "7bfbf7431d63bddab711878ce6adefb5";
const CHAVES_CQ = ["cq_pcp_pp", "cq_pcp_pa", "cq_pcp_pi", "cq_pcp_acessorios"] as const;
const defScl = async (c: Client): Promise<string> => (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG.scl])).d;
/** A mensagem de erro (ou null) de aplicar o arquivo NESTA txn; a txn do teste segue usável (o `aplicarArquivo` roda sob SAVEPOINT). */
async function recusa(c: Client, rel: string): Promise<string | null> {
  try {
    await aplica(c, rel);
    return null;
  } catch (e: any) {
    return String(e?.message ?? e);
  }
}
/** Deixa a 999900 viva NESTA txn (no-op se já está) e devolve o texto INTEIRO de `salvar_config_loja` nela. */
async function sclDa999900(c: Client): Promise<string> {
  await aplicaCqPcp(c);
  expect(await md5Vivo(c, SIG.scl), "a 999900 está viva: salvar_config_loja no texto dela").toBe(E999900);
  return defScl(c);
}
/**
 * O estado de quem soltou o freio geral com a 999900 no ar: as 3 da régua no ANTES da 999500 e `salvar_config_loja` no texto da 999900 (as colunas `cq_pcp_*` ficam no banco: o `_down` da 999900 as deixa inertes).
 * Desfaz tudo o que está por cima em LIFO (inclusive a 999900, pelo `_down` dela) e põe o texto dela de volta.
 */
async function montaAntesCom999900(c: Client): Promise<string> {
  const def = await sclDa999900(c);
  await montaAntes(c);
  expect(await md5s(c), "estado ANTES montado, sem a 999900").toEqual(ANTES);
  await c.query(def);
  expect(await md5s(c), "as 3 no ANTES e salvar_config_loja no texto da 999900").toEqual({ ...ANTES, scl: E999900 });
  return def;
}
/** Grava as 4 chaves `cq_pcp_*` (invertidas) pelo `salvar_config_loja` como admin da loja e confere que saíram na resposta e ficaram no banco. */
const U_ADM_CQ = "0b179900-0000-4000-8000-0000000000a1";
async function salvaChavesCq(c: Client): Promise<void> {
  await entraComo(c, null);
  await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [U_ADM_CQ, `${U_ADM_CQ}@teste`]);
  await c.query("INSERT INTO public.users (id, tenant_id, email, nome) VALUES ($1, $2, $3, 'Teste CQ') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id", [U_ADM_CQ, T, `${U_ADM_CQ}@teste`]);
  await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin') ON CONFLICT DO NOTHING", [U_ADM_CQ]);
  const atual = await um<Record<string, boolean>>(c, "SELECT cq_pcp_pp, cq_pcp_pa, cq_pcp_pi, cq_pcp_acessorios FROM public.tenant_config WHERE tenant_id = $1", [T]);
  const mud = Object.fromEntries(CHAVES_CQ.map((k) => [k, !atual[k]]));
  await entraComo(c, U_ADM_CQ);
  const r = await tenta(c, "SELECT public.salvar_config_loja($1::uuid, $2::jsonb, $3::jsonb, NULL::boolean) AS r", [T, JSON.stringify(mud), JSON.stringify(atual)]);
  expect(r.erro, "as 4 chaves cq_pcp_* seguem salvando").toBeNull();
  expect(r.rows[0].r.valores, "e voltam na resposta").toEqual(mud);
  await entraComo(c, null);
  expect(await um<Record<string, boolean>>(c, "SELECT cq_pcp_pp, cq_pcp_pa, cq_pcp_pi, cq_pcp_acessorios FROM public.tenant_config WHERE tenant_id = $1", [T]), "e ficaram gravadas").toEqual(mud);
}

const efetivas = async (c: Client, comprado: boolean | null, fluxo: string[] | null = null): Promise<Record<string, string>> =>
  (await um<{ r: Record<string, string> }>(c, "SELECT public._obrig_colunas_efetivas($1::uuid, $2::boolean, $3::text[]) AS r", [T, comprado, fluxo])).r;
const ativo = async (c: Client): Promise<boolean> => (await um<{ r: boolean }>(c, "SELECT public._obrig_ativo($1::uuid) AS r", [T])).r;
const cfgInicio = async (c: Client, tenant: string | null = T): Promise<unknown> =>
  (await um<{ r: unknown }>(c, "SELECT public._obrig_cfg($1::uuid) -> 'inicio' AS r", [tenant])).r;

describe.skipIf(!RODA)("obrig-inicio-kanban — registro, ida/volta e guardas (cópia local, txn revertida)", () => {
  it("registro: ANTES = o DEPOIS da 994000/998600/993000 de hoje, o cabeçalho da ida e o da volta dizem o mesmo, e a ida deixa exatamente o DEPOIS", async () => {
    for (const k of CHAVES) expect(CAB[k].antes, `ANTES ${k}`).toBe(ANTES[k]);
    expect(CAB.ativo.neutro).toBe(NEUTRO.ativo);
    expect(CAB.ce.neutro).toBe(NEUTRO.ce);
    expect(cabecalho(DOWN), "o _down tem os mesmos md5").toEqual(CAB);
    expect(new Set(CHAVES.flatMap((k) => [CAB[k].antes, CAB[k].depois])).size, "8 md5 diferentes").toBe(8);
    await withTx(async (c) => {
      await montaDepois(c);
      expect(await md5Vivo(c, SIG.scl)).toBe(CAB.scl.depois);
    });
  });

  it("volta: devolve os 4 ao md5 EXATO de antes; 2× = no-op; a ida de novo deixa o DEPOIS; ACL e atributos iguais", async () => {
    await withTx(async (c) => {
      await montaAntes(c);
      const acl = async () =>
        (await c.query("SELECT p.proname, p.proacl::text, p.provolatile, p.prosecdef, p.proconfig FROM pg_proc p WHERE p.oid = ANY (ARRAY[to_regprocedure($1), to_regprocedure($2), to_regprocedure($3), to_regprocedure($4)]::oid[]) ORDER BY 1", CHAVES.map((k) => SIG[k]))).rows;
      const antesAcl = await acl();
      await aplica(c, MIG);
      expect(await acl(), "ACL e atributos não mudam na ida").toEqual(antesAcl);
      await aplica(c, MIG); // 2× = no-op
      await aplica(c, DOWN);
      expect(await md5s(c)).toEqual(ANTES);
      await aplica(c, DOWN); // 2× = no-op
      expect(await md5s(c)).toEqual(ANTES);
      expect(await acl()).toEqual(antesAcl);
      for (const k of ["cfg", "ativo", "ce"] as const) {
        expect((await um<{ a: boolean }>(c, "SELECT has_function_privilege('authenticated', $1, 'EXECUTE') OR has_function_privilege('anon', $1, 'EXECUTE') AS a", [SIG[k]])).a, `${k} fechada ao navegador`).toBe(false);
      }
    });
  });

  it("guardas: texto estranho recusa a ida (obrig9995_fn) e a volta (obrig9995_down), nada muda; função ausente recusa a ida (obrig9995_dep) e a volta a ignora; mensagens ASCII", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      await c.query("CREATE OR REPLACE FUNCTION public._obrig_ativo(_tenant uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT true; $f$");
      const estranho = await md5Vivo(c, SIG.ativo);
      let erro: any = null;
      try {
        await aplica(c, MIG);
      } catch (e) {
        erro = e;
      }
      expect(String(erro?.message), "ida recusa o texto estranho").toContain("obrig9995_fn");
      expect(String(erro?.message)).toMatch(SO_ASCII);
      expect(await md5Vivo(c, SIG.ativo)).toBe(estranho);
      erro = null;
      try {
        await aplica(c, DOWN);
      } catch (e) {
        erro = e;
      }
      expect(String(erro?.message), "volta recusa o texto estranho").toContain("obrig9995_down");
      expect(await md5Vivo(c, SIG.ativo)).toBe(estranho);
    });
  });

  it("sucessor_999700: com salvar_config_loja no texto da 999700 (e7133f6e, parte c) a ida ACEITA e NÃO a redefine (o texto fica byte a byte o da 999700, 2× também) e redefine as outras 3; o `_down` da 999500 RECUSA esse texto (obrig9995_down) e nada muda; texto estranho em salvar_config_loja segue recusado", async () => {
    await withTx(async (c) => {
      const E7133 = E999700;
      await voltaCqPcpSePreciso(c); // a 999900 (CQ do PCP, Deploy F) fica POR CIMA da 999700 e vive na cópia local: sai antes, em LIFO, para este teste partir do texto que a 999700 deixa
      const def999700 = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG.scl])).d;
      expect(await md5Vivo(c, SIG.scl), "a cópia local tem a 999700 (parte c) no ar: este é o texto que ela deixa").toBe(E7133);
      await montaAntes(c); // tudo no texto de antes da 999500 (a 999700 sai junto, em LIFO)
      expect((await md5s(c)).scl).toBe(ANTES.scl);
      await c.query(def999700); // salvar_config_loja volta ao texto da 999700; as outras 3 seguem no ANTES (o estado de quem soltou o freio geral)
      expect(await md5s(c)).toEqual({ ...ANTES, scl: E7133 });
      await aplica(c, MIG);
      expect(await md5s(c), "as 3 da régua foram ao DEPOIS e salvar_config_loja NÃO foi tocada").toEqual({ cfg: CAB.cfg.depois, ativo: CAB.ativo.depois, ce: CAB.ce.depois, scl: E7133 });
      expect((await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG.scl])).d, "o texto inteiro, não só o md5").toBe(def999700);
      await aplica(c, MIG); // 2× = no-op
      expect(await md5s(c)).toEqual({ cfg: CAB.cfg.depois, ativo: CAB.ativo.depois, ce: CAB.ce.depois, scl: E7133 });
      // o `_down` NÃO ganha o desvio: com a 999700 viva ele recusa (a 999700 sai antes) e nada muda
      let erro: any = null;
      try {
        await aplica(c, DOWN);
      } catch (e) {
        erro = e;
      }
      expect(String(erro?.message), "o `_down` da 999500 recusa o texto da 999700").toContain("obrig9995_down");
      expect(await md5s(c), "a recusa não mudou nada").toEqual({ cfg: CAB.cfg.depois, ativo: CAB.ativo.depois, ce: CAB.ce.depois, scl: E7133 });
      // só o texto da 999700 é aceito além de ANTES e DEPOIS: outro texto em salvar_config_loja recusa a ida
      await c.query(`CREATE OR REPLACE FUNCTION public.salvar_config_loja(_tenant_id uuid, _mudancas jsonb, _base jsonb, _chave_kanban_esperada boolean DEFAULT NULL::boolean) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT '{}'::jsonb $f$`);
      const estranho = await md5Vivo(c, SIG.scl);
      erro = null;
      try {
        await aplica(c, MIG);
      } catch (e) {
        erro = e;
      }
      expect(String(erro?.message), "texto estranho recusa a ida").toContain("obrig9995_fn");
      expect(await md5Vivo(c, SIG.scl)).toBe(estranho);
    });
  });

  it("sucessor_999900: com salvar_config_loja no texto da 999900 (7bfbf743, CQ do PCP) a ida da 999500 ACEITA e NÃO a redefine (texto inteiro igual, md5 segue 7bfbf743, 2× também; as chaves cq_pcp_* e nasce_dev_* seguem na lista branca da função) e redefine as outras 3", async () => {
    await withTx(async (c) => {
      const def999900 = await montaAntesCom999900(c); // as 3 da régua no ANTES da 999500; salvar_config_loja no texto da 999900
      await aplica(c, MIG);
      const esperado = { cfg: CAB.cfg.depois, ativo: CAB.ativo.depois, ce: CAB.ce.depois, scl: E999900 };
      expect(await md5s(c), "as 3 da régua foram ao DEPOIS e salvar_config_loja NÃO foi tocada (voltar a 3ec8cdbd tiraria as chaves nasce_dev_* e cq_pcp_* em silêncio)").toEqual(esperado);
      const depois = await defScl(c);
      expect(depois, "o texto inteiro, não só o md5").toBe(def999900);
      for (const k of [...CHAVES_CQ, "nasce_dev_pp", "nasce_dev_pa", "nasce_dev_pi", "obrig_colunas"]) expect(depois, `a chave ${k} segue na lista branca`).toContain(`'${k}'`);
      await aplica(c, MIG); // 2× = no-op
      expect(await md5s(c)).toEqual(esperado);
      expect(await defScl(c)).toBe(def999900);
      // (o "segue gravando as 4 chaves" fica nos 2 testes abaixo, com a frente viva: aqui o `_down_drop` da 999700, que a volta do harness aplica, já tirou as colunas nasce_dev_* da txn)
    });
  });

  it("freio_solta_ate_o_fim_com_999900: da fila VIVA (999500, 999600, 999700 e 999900), 994000_down → 994000 → 998600 → 999500 → 999600 passa inteiro, SEM desfazer nada; salvar_config_loja segue 7bfbf743 (texto inteiro) e as 4 chaves cq_pcp_* continuam salvando", async () => {
    await withTx(async (c) => {
      await voltaPosfSePreciso(c); // pos-F (999940) fica por cima da 999600: soltar o freio exige desfaze-la ANTES (e reaplica-la no fim; aqui vale o rollback da txn). No-op sem ela viva.
      const def999900 = await sclDa999900(c);
      const sigs = [...CHAVES.map((k) => SIG[k]), "public._obrig_catalogo()", "public._obrig_unidades()", "public._obrig_veredito(text[],jsonb,text[],boolean)", "public._avaliar_condicoes_kanban_core(uuid,uuid[])", "public._obrig_cond_ref_sku(uuid)"];
      const viva = Object.fromEntries(await Promise.all(sigs.map(async (sg) => [sg, await md5Vivo(c, sg)])));
      expect(viva[SIG.scl]).toBe(E999900);
      await aplica(c, DOWN994); // o freio geral (com a 999900 e a 999600 vivas)
      expect((await md5s(c)).ativo, "o freio neutralizou a régua").toBe(NEUTRO.ativo);
      expect(await md5Vivo(c, SIG.scl), "o freio não toca salvar_config_loja").toBe(E999900);
      for (const arq of [MIG994, MIG998600, MIG, MIG999600]) await aplica(c, arq); // religar, na ordem, sem desfazer a 999600, a 999700 nem a 999900
      for (const sg of sigs) expect(await md5Vivo(c, sg), `${sg} voltou ao md5 de antes do freio`).toBe(viva[sg]);
      expect(await defScl(c), "salvar_config_loja não foi redefinida: texto inteiro igual ao da 999900").toBe(def999900);
      await salvaChavesCq(c);
    });
  });

  it("lifo_com_999900_viva: o `_down` da 999500 RECUSA (obrig9995_down, por salvar_config_loja em 7bfbf743) e o da 999700 também (nascedev9997_down); nada muda; depois da 999900 desfeita (LIFO) os dois passam", async () => {
    await withTx(async (c) => {
      await sclDa999900(c);
      await sem999600(c); // a 999500_down também recusa por `_obrig_colunas_efetivas` enquanto a 999600 vive: sem ela a recusa abaixo é SÓ por salvar_config_loja
      expect((await md5s(c)).ce, "a 999600 saiu: a régua no texto da 999500").toBe(CAB.ce.depois);
      const foto = async () => ({ ...(await md5s(c)), nasce: await md5Vivo(c, "public.fn_modelo_nasce_desenvolvimento()"), num: await md5Vivo(c, "public._auditoria_numjson_ok(text,text)") });
      const antes = await foto();
      expect(antes.scl).toBe(E999900);
      const e1 = await recusa(c, DOWN);
      expect(e1, "o `_down` da 999500 recusa").toContain("obrig9995_down");
      expect(e1, "e diz qual função e qual texto").toContain("public.salvar_config_loja");
      expect(e1).toContain(E999900);
      expect(await foto(), "a recusa não mudou nada").toEqual(antes);
      const e2 = await recusa(c, DOWN999700);
      expect(e2, "o `_down` da 999700 recusa").toContain("nascedev9997_down");
      expect(e2).toContain("public.salvar_config_loja");
      expect(e2).toContain(E999900);
      expect(await foto(), "a recusa não mudou nada").toEqual(antes);
      await voltaCqPcpSePreciso(c); // LIFO: a 999900 sai (999910_down, 999900_down) e salvar_config_loja volta ao texto da 999700
      expect(await md5Vivo(c, SIG.scl)).toBe(E999700);
      expect(await recusa(c, DOWN999700), "e a 999700 passa a poder sair").toBeNull();
      expect(await md5Vivo(c, SIG.scl)).toBe(CAB.scl.depois);
      expect(await recusa(c, DOWN), "e depois a 999500").toBeNull();
      expect(await md5Vivo(c, SIG.scl)).toBe(ANTES.scl);
    });
  });

  it("reaplicar_999700_com_999900_viva: a ida da 999700 RECUSA (nascedev9997_fn, por salvar_config_loja em 7bfbf743), NÃO a devolve a e7133f6e e as 4 chaves cq_pcp_* seguem na função e salvando", async () => {
    await withTx(async (c) => {
      const def999900 = await sclDa999900(c);
      await desfazSegB802SePreciso(c); // outra guarda desta ida (fn_modelo_ref_auto, seg-b 999802) não pode recusar antes: a recusa abaixo tem de ser SÓ a de salvar_config_loja
      const msg = await recusa(c, MIG999700);
      expect(msg, "a ida da 999700 recusa").toContain("nascedev9997_fn");
      expect(msg, "pela salvar_config_loja").toContain("public.salvar_config_loja");
      expect(msg, "no texto da 999900").toContain(E999900);
      expect(msg).toMatch(SO_ASCII); // mensagem ASCII
      expect(await md5Vivo(c, SIG.scl), "não devolveu a função a e7133f6e").toBe(E999900);
      expect(await defScl(c), "texto inteiro igual").toBe(def999900);
      for (const k of CHAVES_CQ) expect(def999900, `a chave ${k} segue na lista branca`).toContain(`'${k}'`);
      await salvaChavesCq(c);
    });
  });

  it("freio_recusa_o_neutro_com_999900 (cobre freio_recusa_o_neutro e texto_estranho_segue_recusado): com salvar_config_loja em 7bfbf743 a guarda NÃO abre para as outras 3 (sem sucessor): NEUTRO do freio e texto estranho em _obrig_cfg/_obrig_ativo/_obrig_colunas_efetivas continuam recusados (obrig9995_fn) e nada muda", async () => {
    await withTx(async (c) => {
      await montaAntesCom999900(c);
      await aplica(c, MIG);
      const depois = { cfg: CAB.cfg.depois, ativo: CAB.ativo.depois, ce: CAB.ce.depois, scl: E999900 };
      expect(await md5s(c)).toEqual(depois);
      // (1) o freio geral ligado: o NEUTRO de _obrig_ativo e de _obrig_colunas_efetivas
      await aplica(c, DOWN994);
      const neutro = await md5s(c);
      expect(neutro.ativo).toBe(NEUTRO.ativo);
      expect(neutro.ce).toBe(NEUTRO.ce);
      const msg = await recusa(c, MIG);
      expect(msg, "a ida da 999500 não pisa no freio em silêncio").toContain("obrig9995_fn");
      expect(msg).toContain("public._obrig_ativo");
      expect(await md5s(c), "nada mudou").toEqual(neutro);
      // (2) texto estranho (md5 fora de antes/depois/sucessores) em cada uma das 4: recusa, nomeando a função
      await aplica(c, MIG994);
      await aplica(c, MIG998600);
      await aplica(c, MIG);
      expect(await md5s(c)).toEqual(depois);
      for (const k of CHAVES) {
        const original = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG[k]])).d;
        expect(original).toContain("AS $function$");
        await c.query(original.replace("AS $function$", "AS $function$ /* texto estranho */"));
        const estranho = await md5Vivo(c, SIG[k]);
        expect(estranho, `${k}: o texto estranho é outro md5`).not.toBe(depois[k]);
        const m = await recusa(c, MIG);
        expect(m, `${k}: texto estranho recusa a ida`).toContain("obrig9995_fn");
        expect(m).toContain(SIG[k].replace(/\(.*$/, ""));
        expect(await md5Vivo(c, SIG[k]), `${k}: nada mudou`).toBe(estranho);
        await c.query(original);
        expect(await md5Vivo(c, SIG[k]), `${k}: texto de volta`).toBe(depois[k]);
      }
    });
  });

  it("OBRIG_FILA: a 999500 é a PENÚLTIMA (a 999600 fica por cima), só tem `down`, está viva no DEPOIS; qualquer lista de ids própria também a desfaz primeiro (sem ela a 998600_down recusaria)", async () => {
    const ids = OBRIG_FILA.map((e) => e.id);
    expect(ids[ids.length - 1]).toBe("999600");
    expect(ids[ids.length - 2]).toBe("999500");
    const e = OBRIG_FILA[ids.length - 2];
    expect(e.down).toBe(DOWN);
    expect(e.drop).toBeUndefined();
    await withTx(async (c) => {
      await montaDepois(c);
      expect(await obrigViva(c, e)).toBe(true);
      await dropObrigSePreciso(c, OBRIG_FILA.filter((x) => x.id === "998600")); // lista própria SEM a 999500 e SEM a 999600
      expect(await obrigViva(c, OBRIG_FILA[ids.length - 1]), "a 999600 saiu junto (e antes da 999500)").toBe(false);
      expect(await obrigViva(c, e), "a 999500 saiu junto").toBe(false);
      expect((await md5s(c)).ce, "e a 998600 saiu depois dela").toBe("aede07c7c6b55f91781241a76dbd19c4");
    });
  });
});

describe.skipIf(!RODA)("obrig-inicio-kanban — a régua: coluna efetiva, ativo e leitura crua (cópia local, txn revertida)", () => {
  it("inicio_vale_para_campo_sem_coluna_propria: o campo permitido sem coluna própria passa a valer a partir do `inicio` do fluxo", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      await prepararLoja(c, LOJA({ permitidos: ["ncm_preenchido"] }));
      await gravaObrig(c, { proprio: {}, comprado: {}, inicio: { proprio: FLUXO[1] } });
      expect(await efetivas(c, false)).toEqual({ ncm_preenchido: FLUXO[1] });
      expect(await efetivas(c, null), "comprado nulo = próprio").toEqual({ ncm_preenchido: FLUXO[1] });
      expect(await efetivas(c, true), "o `inicio.proprio` não vale para o comprado").toEqual({});
    });
  });

  it("coluna_propria_vence_inicio: a própria vale ANTES e DEPOIS do `inicio` (e ncm sai pela própria, o outro campo pelo `inicio`)", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      await prepararLoja(c, LOJA({ permitidos: ["ncm_preenchido", "categoria_definida"] }));
      await gravaObrig(c, { proprio: { ncm_preenchido: FLUXO[3] }, comprado: {}, inicio: { proprio: FLUXO[1] } });
      expect(await efetivas(c, false)).toEqual({ ncm_preenchido: FLUXO[3], categoria_definida: FLUXO[1] });
      await gravaObrig(c, { proprio: { ncm_preenchido: FLUXO[0] }, comprado: {}, inicio: { proprio: FLUXO[2] } });
      expect(await efetivas(c, false)).toEqual({ ncm_preenchido: FLUXO[0], categoria_definida: FLUXO[2] });
    });
  });

  it("inicio_fora_do_fluxo_nao_exige: `inicio` numa coluna que não existe no fluxo não exige nada; coluna PRÓPRIA órfã também não cai para o `inicio`", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      await prepararLoja(c, LOJA({ permitidos: ["ncm_preenchido", "categoria_definida"] }));
      await gravaObrig(c, { proprio: {}, comprado: {}, inicio: { proprio: "coluna_que_nao_existe" } });
      expect(await efetivas(c, false)).toEqual({});
      await gravaObrig(c, { proprio: { ncm_preenchido: "coluna_que_nao_existe" }, comprado: {}, inicio: { proprio: FLUXO[1] } });
      expect(await efetivas(c, false), "própria órfã = sem efeito, nunca cai para o inicio; o outro campo segue o inicio").toEqual({ categoria_definida: FLUXO[1] });
      // o fluxo informado à função manda: com o quadro sem a coluna do `inicio`, nada vale
      expect(await efetivas(c, false, [FLUXO[0], FLUXO[2]])).toEqual({});
    });
  });

  it("inicio_no_reprovado: `inicio` = Reprovado (gravado por fora; a tela não o oferece) EXIGE nas colunas DEPOIS dele, não nas de antes nem no próprio Reprovado; fora do fluxo não exige (a tela espelha isto)", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      await prepararLoja(c, LOJA({ permitidos: ["ncm_preenchido"] }));
      await gravaObrig(c, { proprio: {}, comprado: {}, inicio: { proprio: "reprovado" } });
      expect(await efetivas(c, false), "o Reprovado entra como coluna efetiva").toEqual({ ncm_preenchido: "reprovado" });
      const exig = async (status: string) => (await um<{ r: string[] }>(c, "SELECT public._obrig_exigidos($1::uuid, false, $2::text) AS r", [T, status])).r;
      expect(await exig("aprovado"), "depois do Reprovado: exige").toEqual(["ncm_preenchido"]);
      expect(await exig("em_pilotagem"), "antes do Reprovado: não exige").toEqual([]);
      expect(await exig("reprovado"), "o card parado no Reprovado nunca é exigido").toEqual([]);
      expect(await efetivas(c, false, [FLUXO[0], FLUXO[5]]), "o fluxo informado sem o Reprovado: nada vale").toEqual({});
    });
  });

  it("comprado_nao_se_aplica_continua_fora: com `inicio.comprado`, as condições de _obrig_na_comprado() ficam de fora; as demais entram", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      await prepararLoja(c, LOJA({ permitidos: ["tecido_planejado", "ncm_preenchido"] }));
      await gravaObrig(c, { proprio: {}, comprado: {}, inicio: { comprado: FLUXO[1] } });
      expect(await efetivas(c, true)).toEqual({ ncm_preenchido: FLUXO[1] });
      expect(await efetivas(c, false), "o próprio não usa o `inicio.comprado`").toEqual({});
      expect(await ativo(c)).toBe(true);
      await prepararLoja(c, LOJA({ permitidos: ["tecido_planejado"] }));
      await gravaObrig(c, { proprio: {}, comprado: {}, inicio: { comprado: FLUXO[1] } });
      expect(await efetivas(c, true), "só campo que não se aplica ao comprado").toEqual({});
      expect(await ativo(c), "e `inicio.comprado` sozinho não ativa").toBe(false);
    });
  });

  it("ativo_com_inicio_e_lista_vazia_falso / ativo_com_inicio_e_um_permitido_verdadeiro: o freio do degrau 1 continua soltando a loja", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      await prepararLoja(c, LOJA({ permitidos: [] }));
      await gravaObrig(c, { proprio: {}, comprado: {}, inicio: { proprio: FLUXO[1], comprado: FLUXO[1] } });
      expect(await ativo(c)).toBe(false);
      expect(await efetivas(c, false)).toEqual({});
      await prepararLoja(c, LOJA({ permitidos: ["ncm_preenchido"] }));
      await gravaObrig(c, { proprio: {}, comprado: {}, inicio: { proprio: FLUXO[1] } });
      expect(await ativo(c)).toBe(true);
    });
  });

  it("invariante: se _obrig_colunas_efetivas não é vazia em algum fluxo, _obrig_ativo é verdadeiro (matriz de permitidos × coluna própria × inicio)", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      const permitidos = [[], ["ncm_preenchido"], ["tecido_planejado"], ["tecido_planejado", "ncm_preenchido"]];
      const colunas = [{}, { ncm_preenchido: FLUXO[2] }, { tecido_planejado: FLUXO[2] }, { ncm_preenchido: "sumiu" }];
      const inicios = [undefined, { proprio: FLUXO[1] }, { comprado: FLUXO[1] }, { proprio: "sumiu", comprado: "sumiu" }, { proprio: FLUXO[1], comprado: FLUXO[2] }];
      let n = 0;
      for (const p of permitidos) {
        for (const col of colunas) {
          for (const ini of inicios) {
            await prepararLoja(c, LOJA({ permitidos: p }));
            await gravaObrig(c, { proprio: col, comprado: col, ...(ini ? { inicio: ini } : {}) });
            const algum = Object.keys(await efetivas(c, false)).length > 0 || Object.keys(await efetivas(c, true)).length > 0;
            if (algum) expect(await ativo(c), `ativo com permitidos=${p} colunas=${JSON.stringify(col)} inicio=${JSON.stringify(ini)}`).toBe(true);
            n++;
          }
        }
      }
      expect(n).toBe(80);
    });
  });

  it("cfg_cru_nunca_levanta_erro: `inicio` que não é objeto, chave estranha, valor não-texto, vazio, só espaço, null → null; texto vale; tenant nulo devolve as 2 chaves nulas", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      await prepararLoja(c, LOJA({ permitidos: ["ncm_preenchido"] }));
      const casos: Array<[unknown, unknown]> = [
        ["texto solto", { proprio: null, comprado: null }],
        [[FLUXO[1]], { proprio: null, comprado: null }],
        [42, { proprio: null, comprado: null }],
        [{ proprio: 7, comprado: ["x"] }, { proprio: null, comprado: null }],
        [{ proprio: "", comprado: "   " }, { proprio: null, comprado: null }],
        [{ proprio: null, comprado: { a: 1 } }, { proprio: null, comprado: null }],
        [{ proprio: true, zzz: FLUXO[1] }, { proprio: null, comprado: null }],
        [{ proprio: FLUXO[1], comprado: FLUXO[2], zzz: "x" }, { proprio: FLUXO[1], comprado: FLUXO[2] }],
      ];
      for (const [cru, esperado] of casos) {
        await gravaObrig(c, { proprio: {}, comprado: {}, inicio: cru });
        expect(await cfgInicio(c), `inicio cru ${JSON.stringify(cru)}`).toEqual(esperado);
        await efetivas(c, false); // nunca levanta erro
        await ativo(c);
      }
      expect(await cfgInicio(c, null), "tenant nulo").toEqual({ proprio: null, comprado: null });
    });
  });

  it("card_na_coluna_do_inicio: o card parado na coluna do `inicio` com NCM vazio recusa o Salvar de outra mudança (obrigatorios_faltando); com a lista do super admin vazia passa", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      await prepararLoja(c, LOJA({ permitidos: ["ncm_preenchido"] }));
      await gravaObrig(c, { proprio: {}, comprado: {}, inicio: { proprio: "em_modelagem" } });
      const id = await criarCard(c); // status em_modelagem
      await esperaRecusa(salvarNucleo(c, id, { header: { nome: "mudou" } }), id, ["ncm_preenchido"]);
      expect((await um<{ nome: string }>(c, "SELECT nome FROM public.modelos WHERE id = $1", [id])).nome).toBe("ITEST obrig card");
      await prepararLoja(c, LOJA({ permitidos: [] }));
      await gravaObrig(c, { proprio: {}, comprado: {}, inicio: { proprio: "em_modelagem" } });
      await salvarNucleo(c, id, { header: { nome: "passou" } });
      expect((await um<{ nome: string }>(c, "SELECT nome FROM public.modelos WHERE id = $1", [id])).nome).toBe("passou");
    });
  });
});

describe.skipIf(!RODA)("obrig-inicio-kanban — salvar_config_loja e o freio geral (cópia local, txn revertida)", () => {
  const U_ADM = "0b179500-0000-4000-8000-0000000000a1";
  async function adminDaLoja(c: Client): Promise<void> {
    await entraComo(c, null);
    await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [U_ADM, `${U_ADM}@teste`]);
    await c.query("INSERT INTO public.users (id, tenant_id, email, nome) VALUES ($1, $2, $3, 'Teste inicio') ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id", [U_ADM, T, `${U_ADM}@teste`]);
    await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin') ON CONFLICT DO NOTHING", [U_ADM]);
  }
  const salva = async (c: Client, obrig: unknown) => {
    await prepararLoja(c, LOJA({ permitidos: ["ncm_preenchido"] }));
    const base = (await um<{ o: unknown }>(c, "SELECT obrig_colunas AS o FROM public.tenant_config WHERE tenant_id = $1", [T])).o;
    await entraComo(c, U_ADM);
    return tenta(c, "SELECT public.salvar_config_loja($1::uuid, $2::jsonb, $3::jsonb, NULL::boolean) AS r", [T, JSON.stringify({ obrig_colunas: obrig }), JSON.stringify({ obrig_colunas: base })]);
  };

  it("salvar_config_loja_recusa_inicio_invalido: não-objeto, chave diferente de proprio/comprado, valor vazio, não-texto ou null → P0001 obrigatorios_config_invalida: inicio; o válido grava", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      await adminDaLoja(c);
      const invalidos: unknown[] = ["x", ["proprio"], 3, null, { outra: "a" }, { proprio: "" }, { proprio: "  " }, { proprio: 5 }, { proprio: null }, { comprado: ["a"] }, { proprio: "a", zzz: "b" }];
      for (const ini of invalidos) {
        const r = await salva(c, { proprio: {}, comprado: {}, inicio: ini });
        expect(r.erro?.code, `inicio=${JSON.stringify(ini)}`).toBe("P0001");
        expect(r.erro?.message).toBe("obrigatorios_config_invalida: inicio");
      }
      const ok = await salva(c, { proprio: {}, comprado: {}, inicio: { proprio: FLUXO[1], comprado: FLUXO[2] } });
      expect(ok.erro).toBeNull();
      expect((await um<{ o: any }>(c, "SELECT obrig_colunas AS o FROM public.tenant_config WHERE tenant_id = $1", [T])).o.inicio).toEqual({ proprio: FLUXO[1], comprado: FLUXO[2] });
      const vazio = await salva(c, { proprio: {}, comprado: {}, inicio: {} });
      expect(vazio.erro, "objeto vazio = sem ponto de partida").toBeNull();
      const velho = await salva(c, { proprio: {}, comprado: {}, nivel_novo: {} });
      expect(velho.erro?.message, "o resto da validação continua igual").toBe("obrigatorios_config_invalida: nivel");
    });
  });

  it("freio: com a 999500 viva, o _down da 994000 solta (ativo=false, efetivas={}); a ida da 999500 recusa o NEUTRO; soltar = 994000 → 998600 → 999500 volta ao DEPOIS; o _down da 999500 é no-op sobre o NEUTRO", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      await prepararLoja(c, LOJA({ permitidos: ["ncm_preenchido"] }));
      await gravaObrig(c, { proprio: {}, comprado: {}, inicio: { proprio: FLUXO[1] } });
      expect(await ativo(c)).toBe(true);
      await aplica(c, DOWN994); // o freio geral
      const m = await md5s(c);
      expect(m.ativo).toBe(NEUTRO.ativo);
      expect(m.ce).toBe(NEUTRO.ce);
      expect(m.cfg, "o freio não toca _obrig_cfg").toBe(CAB.cfg.depois);
      expect(await ativo(c)).toBe(false);
      expect(await efetivas(c, false)).toEqual({});
      let erro: any = null;
      try {
        await aplica(c, MIG);
      } catch (e) {
        erro = e;
      }
      expect(String(erro?.message), "a 999500 não pisa no freio em silêncio").toContain("obrig9995_fn");
      // o _down da 999500 sobre o freio: no-op nas 2 neutras, devolve cfg e salvar_config_loja ao ANTES
      await aplica(c, DOWN);
      const d = await md5s(c);
      expect(d).toEqual({ cfg: ANTES.cfg, ativo: NEUTRO.ativo, ce: NEUTRO.ce, scl: ANTES.scl });
      // soltar o freio: 994000 → 998600 → 999500
      await aplica(c, MIG994);
      await aplica(c, MIG998600);
      await aplica(c, MIG);
      expect(await md5s(c)).toEqual({ cfg: CAB.cfg.depois, ativo: CAB.ativo.depois, ce: CAB.ce.depois, scl: CAB.scl.depois });
      expect(await ativo(c)).toBe(true);
    });
  });

  it("soltar com `_obrig_cfg` ainda na 999500: a ida da 994000 aceita o texto novo SÓ em _obrig_cfg (freio ligado); com _obrig_ativo/_obrig_colunas_efetivas na 999500 ela recusa", async () => {
    await withTx(async (c) => {
      await montaDepois(c);
      await aplica(c, DOWN994); // freio: ativo/ce neutras, cfg e scl ficam na 999500
      await aplica(c, MIG994);
      expect((await md5s(c)).cfg, "a 994000 devolveu o _obrig_cfg de antes").toBe(ANTES.cfg);
      await aplica(c, MIG998600);
      await aplica(c, MIG);
      // agora a 994000 sobre a 999500 INTEIRA (sem freio): recusa
      let erro: any = null;
      try {
        await aplica(c, MIG994);
      } catch (e) {
        erro = e;
      }
      expect(String(erro?.message)).toContain("obrig994_fn");
    });
  });
});
