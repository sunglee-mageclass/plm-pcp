// Pós-F, Task 4 — RPC `exportar_sla_etapas()` (Exportar › nível "SLA por etapa" lê os dados do Leadtime), migration 20261231999950.
// 2 funções NOVAS, só catálogo: o wrapper (login + loja ativa + permissão `exportar_dados`; EXECUTE authenticated + service_role) e o `_core` (EXECUTE só service_role), que devolve
// `{ etapas, kanbanOrder, itens, slaServico }` = o objeto de `_dashboard_leadtime_core()` || o de `_dashboard_leadtime_itens_core(NULL, NULL, NULL)`. A loja vem da sessão.
// Decisão Q1: SÓ `exportar_dados` (sem portão do módulo Dashboard e sem a permissão de ver o Leadtime). O Dashboard não muda (os 4 md5 abaixo).
//
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx). A ida é aplicada DENTRO da txn pelo harness (`aplicaPosfEntrada`: mig-txn, sem BEGIN/COMMIT, nunca `\i`; a cópia NÃO recebe a 999950),
// SÓ ela (a 999940 não é dependência: este arquivo não pega a trava de `modelo_prova_comentarios`). Rode com `POSF_TXN=1` como o resto do plano; sem a variável também passa (idempotente).
// As RPCs rodam como o PAPEL do PostgREST (SET LOCAL ROLE authenticated/anon) com claims de usuário COMUM (o super admin passa todo portão e não provaria nada); as fixtures, como o dono da txn.
// Cada `it` tem timeout próprio de 120 s: se a cópia estiver lenta, o teste falha sozinho em vez de deixar uma txn órfã segurando trava no servidor.
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { readFileSync } from "node:fs";
import { hasDb, ehBancoLocal, withTx, um, semJwt, semUsuario, comoUsuario, dbUrl, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { ROOT, comoUsuarioCom } from "./integracao-helpers";
import { POSF_940, POSF_950, POSF_FILA, aplicaPosf, aplicaPosfEntrada, posfEntradaViva, voltaPosfSePreciso, zeraTravas } from "./posf-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";
const TEMPO = 120_000;
const { sigWrap: SIG_WRAP, sigCore: SIG_CORE, md5: MD5 } = POSF_950;
const E950 = POSF_FILA.find((e) => e.id === "999950")!;

const U_EXPORTA = "e0b0b0b0-0000-4000-8000-00000000f001"; // comum, SÓ exportar_dados (ver): NÃO vê o Leadtime do Dashboard
const U_AMBAS = "e0b0b0b0-0000-4000-8000-00000000f002"; // comum, exportar_dados + dashboard_leadtime (ver): as duas portas
const U_NADA = "e0b0b0b0-0000-4000-8000-00000000f003"; // comum, sem nenhuma permissão
const U_SO_DASH = "e0b0b0b0-0000-4000-8000-00000000f004"; // comum, SÓ dashboard_leadtime (ver): o Dashboard abre, o Exportar não
const perm = (...p: string[]): [string, boolean, boolean][] => p.map((x) => [x, true, false]);
const SO_EXPORTA = perm("exportar_dados");
const AMBAS = perm("exportar_dados", "dashboard_leadtime");
const SO_DASH = perm("dashboard_leadtime");

/** md5 (`pg_get_functiondef`) de HOJE das 4 funções do Dashboard que a Task 4 NÃO pode mexer (Global Constraints do plano). */
const MD5_DASHBOARD: Record<string, string> = {
  "public._dashboard_leadtime_core()": "520312bb84b32f35b63f056e93d51c54",
  "public._dashboard_leadtime_itens_core(uuid,text,text)": "2f563c9fcf2587abd3d5442e647f59ee",
  "public.dashboard_leadtime()": "47bef54fa70d56072403d24dd801992f",
  "public.dashboard_leadtime_itens(uuid,text,text)": "b30fe5ac56471bede81b160629a6e107",
};

type Res<V> = { ok: true; v: V } | { ok: false; code: string; msg: string };

/** Roda `sql` como o PAPEL dado (PostgREST: authenticated | anon) num SAVEPOINT; erro volta ao savepoint e vem como {code,msg}. */
async function como<V = any>(c: Client, papel: "authenticated" | "anon", sql: string, params: unknown[] = []): Promise<Res<V>> {
  await c.query("SAVEPOINT sla_rpc");
  try {
    await c.query(`SET LOCAL ROLE ${papel}`);
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT sla_rpc");
    return { ok: true, v: r.rows[0]?.r as V };
  } catch (e) {
    const er = e as { code?: string; message?: string };
    await c.query("ROLLBACK TO SAVEPOINT sla_rpc");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT sla_rpc");
    return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}
function ok<V>(r: Res<V>): V {
  if (!r.ok) throw new Error(`${r.code} ${r.msg}`);
  return r.v;
}
const falha = (r: Res<unknown>): { code: string; msg: string } => {
  if (r.ok) throw new Error("esperava recusa, mas passou");
  return { code: r.code, msg: r.msg };
};

const sla = async (c: Client): Promise<Res<any>> => como(c, "authenticated", "SELECT public.exportar_sla_etapas() AS r");

/** Erro (código + mensagem) de um comando, num savepoint; null se passou. */
async function erro(c: Client, fn: () => Promise<unknown>): Promise<{ code: string; msg: string } | null> {
  await c.query("SAVEPOINT sla_t");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT sla_t");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT sla_t");
    await c.query("RELEASE SAVEPOINT sla_t");
    await c.query("RESET ROLE");
    const x = e as { code?: string; message?: string };
    return { code: x.code ?? "", msg: x.message ?? String(e) };
  }
}

/** Aplica um arquivo (ida ou `_down`) e devolve as travas ao normal da suíte (a migration faz SET LOCAL de lock_timeout e transaction_timeout: valeriam para a txn inteira). */
async function aplica(c: Client, rel: string): Promise<void> {
  try {
    await aplicarArquivo(c, rel);
  } finally {
    await zeraTravas(c);
  }
}

/** A ida da 999950 viva NESTA txn (se a cópia ainda não a tem, aplica DENTRO da txn). Só ela: nada da 999940. */
async function viva(c: Client): Promise<void> {
  await aplicaPosfEntrada(c, E950);
  expect(await posfEntradaViva(c, E950), "a 999950 precisa estar viva nesta txn").toBe(true);
}

const md5Fn = async (c: Client, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const priv = async (c: Client, papel: string, sig: string): Promise<boolean> =>
  (await um<{ ok: boolean }>(c, "SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok", [papel, sig])).ok;

/**
 * Card com trechos de kanban na loja de teste (e outro numa loja de fora): o Leadtime tem de ter etapas E itens, senão o `toEqual` com o Dashboard passaria vazio.
 * Como o dono da txn com o JWT do usuário-dono (como o teste do Dashboard), antes de trocar para o usuário comum.
 */
async function semeia(c: Client): Promise<{ modelo: string; modeloDeFora: string }> {
  await comoUsuario(c);
  const quadro = (await c.query("SELECT key FROM public._kanban_status_rows($1) ORDER BY ord", [T])).rows.map((r) => r.key as string);
  if (quadro.length < 3) throw new Error("fixture ausente: o quadro da Loja Teste precisa de 3 ou mais colunas");
  const novo = async (tenant: string, nome: string): Promise<string> => {
    const m = (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, colecao, subcolecao) VALUES ($1, $2, 'ITEST-SLA', 'ITEST-SLA-SUB') RETURNING id", [tenant, nome])).id;
    await c.query("DELETE FROM public.modelo_kanban_historico WHERE modelo_id = $1", [m]);
    await c.query("INSERT INTO public.modelo_kanban_historico (tenant_id, modelo_id, status, entrou_at) VALUES ($1, $2, $3, now() - interval '30 days')", [tenant, m, quadro[0]]);
    await c.query("INSERT INTO public.modelo_kanban_historico (tenant_id, modelo_id, status, entrou_at) VALUES ($1, $2, $3, now() - interval '12 days')", [tenant, m, quadro[1]]);
    return m;
  };
  const modelo = await novo(T, "ITEST-SLA-dentro");
  const modeloDeFora = await semJwt(c, () => novo(AVE_RARA, "ITEST-SLA-fora"));
  return { modelo, modeloDeFora };
}

describe.skipIf(!RODA)("Exportar › SLA por etapa (exportar_sla_etapas)", () => {
  it(
    "quem tem exportar_dados recebe { etapas, kanbanOrder, itens, slaServico } da PRÓPRIA loja (a de fora não aparece)",
    async () => {
      await withTx(async (c) => {
        await viva(c);
        const { modelo, modeloDeFora } = await semeia(c);
        await comoUsuarioCom(c, U_EXPORTA, SO_EXPORTA);
        const r = ok(await sla(c));
        expect(Object.keys(r).sort()).toEqual(["etapas", "itens", "kanbanOrder", "slaServico"]);
        expect(Array.isArray(r.etapas)).toBe(true);
        expect(Array.isArray(r.itens)).toBe(true);
        expect(r.etapas.length).toBeGreaterThan(0);
        expect(r.itens.length).toBeGreaterThan(0);
        const ids = (r.itens as { modelo_id: string }[]).map((i) => i.modelo_id);
        expect(ids, "o card semeado na loja entra").toContain(modelo);
        expect(ids, "o card de OUTRA loja nunca entra").not.toContain(modeloDeFora);
        const item = (r.itens as { modelo_id: string; duracoes: Record<string, unknown> }[]).find((i) => i.modelo_id === modelo)!;
        expect(Object.keys(item.duracoes).length, "o card semeado tem trecho de kanban medido").toBeGreaterThan(0);
      });
    },
    TEMPO,
  );

  // Chaves que a porta do Exportar deixa SAIR (pos-f Task 6, da revisão da Task 4 — M1). `_dashboard_leadtime_itens_core` e `_dashboard_leadtime_core` são montados com `jsonb_build_object`: se alguém
  // acrescentar um campo lá (ex.: um valor em R$ ou um dado de fornecedor), ele passaria SOZINHO pelo `exportar_dados`, que é mais fraco que a permissão do Leadtime. Este teste falha nesse caso
  // e obriga a decidir: ou o campo é inofensivo (entra nesta lista) ou a porta do Exportar tem que filtrá-lo.
  const CHAVES_ITEM = ["colecao", "colecao_id", "duracoes", "modelo_id", "nome", "origem", "ref", "semana", "sub1", "sub1_id", "sub1_sla", "subcolecao", "versao"];
  const CHAVES_ETAPA = ["duracaoMedia", "etapa", "foraSla", "idealDias", "label", "nModelos", "pctNoPrazo", "sub", "tipo"];

  it(
    "as chaves de cada item e de cada etapa são EXATAMENTE as permitidas (campo novo nos _core do Leadtime não passa sem decisão)",
    async () => {
      await withTx(async (c) => {
        await viva(c);
        await semeia(c);
        await comoUsuarioCom(c, U_EXPORTA, SO_EXPORTA);
        const r = ok(await sla(c));
        expect(r.itens.length).toBeGreaterThan(0);
        expect(r.etapas.length).toBeGreaterThan(0);
        for (const item of r.itens as Record<string, unknown>[]) {
          const fora = Object.keys(item).filter((k) => !CHAVES_ITEM.includes(k));
          expect(fora, `chave nova em itens[] (${JSON.stringify(fora)}): decida se pode sair pelo Exportar e atualize CHAVES_ITEM`).toEqual([]);
        }
        for (const etapa of r.etapas as Record<string, unknown>[]) {
          const fora = Object.keys(etapa).filter((k) => !CHAVES_ETAPA.includes(k));
          expect(fora, `chave nova em etapas[] (${JSON.stringify(fora)}): decida se pode sair pelo Exportar e atualize CHAVES_ETAPA`).toEqual([]);
        }
        // e a lista não envelhece sozinha: toda chave permitida aparece em pelo menos um elemento (senão a chave saiu do _core e a lista está sobrando)
        const vistasItem = new Set((r.itens as Record<string, unknown>[]).flatMap((i) => Object.keys(i)));
        const vistasEtapa = new Set((r.etapas as Record<string, unknown>[]).flatMap((e) => Object.keys(e)));
        expect(CHAVES_ITEM.filter((k) => !vistasItem.has(k)), "chave permitida que nenhum item traz mais").toEqual([]);
        expect(CHAVES_ETAPA.filter((k) => !vistasEtapa.has(k)), "chave permitida que nenhuma etapa traz mais").toEqual([]);
      });
    },
    TEMPO,
  );

  it(
    "loja INATIVA: 42501 (o portão do Exportar exige loja ativa), mesmo para quem tem exportar_dados",
    async () => {
      await withTx(async (c) => {
        await viva(c);
        await semeia(c);
        await comoUsuarioCom(c, U_EXPORTA, SO_EXPORTA);
        expect(ok(await sla(c)).etapas).toBeDefined(); // antes de inativar, responde
        const inativou = await semJwt(c, () => c.query("UPDATE public.tenants SET ativo = false WHERE id = $1", [T]));
        expect(inativou.rowCount, "a loja de teste existe").toBe(1);
        const r = falha(await sla(c)); // o JWT do usuário volta sozinho depois do `semJwt`
        expect(r.code).toBe("42501");
      });
    },
    TEMPO,
  );

  it(
    "mesmos dados do Dashboard: itens e etapas == dashboard_leadtime_itens() e dashboard_leadtime() para um usuário com as duas permissões",
    async () => {
      await withTx(async (c) => {
        await viva(c);
        const { modelo } = await semeia(c);
        await comoUsuarioCom(c, U_AMBAS, AMBAS);
        const exp = ok(await sla(c));
        const lead = ok(await como(c, "authenticated", "SELECT public.dashboard_leadtime() AS r"));
        const itens = ok(await como(c, "authenticated", "SELECT public.dashboard_leadtime_itens() AS r"));
        // não é vácuo: o card semeado e as etapas dele estão na resposta do Dashboard
        expect(lead.etapas.length).toBeGreaterThan(0);
        expect(itens.itens.length).toBeGreaterThan(0);
        expect((itens.itens as { modelo_id: string }[]).some((i) => i.modelo_id === modelo)).toBe(true);
        expect(Object.keys(lead).sort()).toEqual(["etapas", "kanbanOrder"]);
        expect(Object.keys(itens).sort()).toEqual(["itens", "slaServico"]);
        // comparação do jsonb inteiro (ordem das listas incluída)
        expect(exp.etapas).toEqual(lead.etapas);
        expect(exp.kanbanOrder).toEqual(lead.kanbanOrder);
        expect(exp.itens).toEqual(itens.itens);
        expect(exp.slaServico).toEqual(itens.slaServico);
        expect(exp).toEqual({ ...lead, ...itens });
        // com a configuração de SLA da loja (etapas escolhidas + prazo do serviço) o resultado continua igual ao do Dashboard
        const primeira = (await c.query("SELECT key FROM public._kanban_status_rows($1) ORDER BY ord LIMIT 1", [T])).rows[0].key as string;
        await semJwt(c, () =>
          c.query(
            `UPDATE public.tenant_config SET leadtime = jsonb_build_object('slaServico', 'servicos', 'etapas', jsonb_build_array(
               jsonb_build_object('key', 'planejamento', 'tipo', 'macro', 'idealDias', 3),
               jsonb_build_object('key', 'kanban:' || $2::text, 'tipo', 'kanban', 'idealDias', 4))) WHERE tenant_id = $1`,
            [T, primeira],
          ),
        );
        const exp2 = ok(await sla(c));
        const lead2 = ok(await como(c, "authenticated", "SELECT public.dashboard_leadtime() AS r"));
        const itens2 = ok(await como(c, "authenticated", "SELECT public.dashboard_leadtime_itens() AS r"));
        expect(exp2).toEqual({ ...lead2, ...itens2 });
        expect(exp2.slaServico).toBe("servicos");
      });
    },
    TEMPO,
  );

  it(
    "com exportar_dados e SEM dashboard_leadtime: responde (o Dashboard recusa esse usuário); com o módulo Dashboard desligado: responde (o Dashboard recusa)",
    async () => {
      await withTx(async (c) => {
        await viva(c);
        await semeia(c);
        // 1) sem a permissão de ver o Leadtime
        await comoUsuarioCom(c, U_EXPORTA, SO_EXPORTA);
        const dash = falha(await como(c, "authenticated", "SELECT public.dashboard_leadtime() AS r"));
        expect(dash.code).toBe("42501");
        expect(dash.msg).toMatch(/Sem permiss/);
        const dashItens = falha(await como(c, "authenticated", "SELECT public.dashboard_leadtime_itens() AS r"));
        expect(dashItens.code).toBe("42501");
        const r = ok(await sla(c));
        expect(r.etapas.length).toBeGreaterThan(0);
        expect(r.itens.length).toBeGreaterThan(0);
        // 2) com as duas permissões, mas o módulo Dashboard DESLIGADO na loja
        const lig = await semJwt(c, () =>
          c.query(`UPDATE public.tenant_config SET modules = COALESCE(modules, '{}'::jsonb) || '{"dashboard": false}'::jsonb WHERE tenant_id = $1`, [T]),
        );
        expect(lig.rowCount, "a loja de teste tem tenant_config").toBe(1);
        await comoUsuarioCom(c, U_AMBAS, AMBAS);
        const off = falha(await como(c, "authenticated", "SELECT public.dashboard_leadtime() AS r"));
        expect(off.code).toBe("42501");
        expect(off.msg).toMatch(/modulo_desligado: dashboard/);
        const r2 = ok(await sla(c));
        expect(r2).toEqual(r);
      });
    },
    TEMPO,
  );

  it(
    "sem exportar_dados: 42501 (até com a permissão do Dashboard); sem login 42501; anon: sem EXECUTE; authenticated não executa o _core",
    async () => {
      await withTx(async (c) => {
        await viva(c);
        // sem nenhuma permissão
        await comoUsuarioCom(c, U_NADA, []);
        const nada = falha(await sla(c));
        expect(nada.code).toBe("42501");
        expect(nada.msg).toMatch(/exportar/i);
        // só o Dashboard: o Dashboard abre, o Exportar NÃO (a porta nova é a do Exportar, nunca a do Leadtime)
        await comoUsuarioCom(c, U_SO_DASH, SO_DASH);
        expect(ok(await como(c, "authenticated", "SELECT public.dashboard_leadtime() AS r")).etapas).toBeDefined();
        const soDash = falha(await sla(c));
        expect(soDash.code).toBe("42501");
        expect(soDash.msg).toMatch(/exportar/i);
        // sem login
        await semUsuario(c);
        expect(falha(await sla(c)).code).toBe("42501");
        // anon: sem EXECUTE no wrapper nem no _core
        const anon = falha(await como(c, "anon", "SELECT public.exportar_sla_etapas() AS r"));
        expect(anon.code).toBe("42501");
        expect(falha(await como(c, "anon", "SELECT public._exportar_sla_etapas_core() AS r")).code).toBe("42501");
        // authenticated não chama o _core (nem com o exportar_dados): só o wrapper
        await comoUsuarioCom(c, U_EXPORTA, SO_EXPORTA);
        const core = falha(await como(c, "authenticated", "SELECT public._exportar_sla_etapas_core() AS r"));
        expect(core.code).toBe("42501");
        expect(core.msg).toMatch(/permission denied/i);
        // e ainda assim o wrapper responde ao mesmo usuário
        expect(ok(await sla(c)).etapas).toBeDefined();
      });
    },
    TEMPO,
  );

  it(
    "ACL e atributos: o _core só service_role (REVOKE dos 3); o wrapper authenticated + service_role, nunca PUBLIC/anon; os 2 DEFINER, STABLE, search_path=public, jsonb",
    async () => {
      await withTx(async (c) => {
        await viva(c);
        for (const papel of ["anon", "authenticated"]) expect(await priv(c, papel, SIG_CORE), `${papel} ${SIG_CORE}`).toBe(false);
        expect(await priv(c, "service_role", SIG_CORE)).toBe(true);
        const acl = async (sig: string): Promise<string> => (await um<{ a: string | null }>(c, "SELECT proacl::text AS a FROM pg_proc WHERE oid = $1::regprocedure", [sig])).a ?? "";
        const aclCore = await acl(SIG_CORE);
        expect(aclCore).not.toMatch(/(^|[{,])=X\//); // PUBLIC: é dele que anon/authenticated herdam
        expect(aclCore).not.toMatch(/anon=/);
        expect(aclCore).not.toMatch(/authenticated=/);
        expect(await priv(c, "anon", SIG_WRAP)).toBe(false);
        expect(await priv(c, "authenticated", SIG_WRAP)).toBe(true);
        expect(await priv(c, "service_role", SIG_WRAP)).toBe(true);
        const aclWrap = await acl(SIG_WRAP);
        expect(aclWrap).not.toMatch(/(^|[{,])=X\//);
        expect(aclWrap).not.toMatch(/anon=/);
        const at = await c.query(
          `SELECT p.oid::regprocedure::text AS sig, p.prosecdef, p.provolatile, p.proconfig, p.prorettype::regtype::text AS ret, l.lanname
             FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = ANY($1::regprocedure[]) ORDER BY 1`,
          [[SIG_WRAP, SIG_CORE]],
        );
        expect(at.rows).toHaveLength(2);
        for (const r of at.rows) expect(r).toMatchObject({ prosecdef: true, provolatile: "s", proconfig: ["search_path=public"], ret: "jsonb" });
        // `regprocedure::text` omite `public.` (o search_path do teste o inclui): acha pelo nome
        expect(at.rows.find((r) => String(r.sig).includes("_exportar_sla_etapas_core"))?.lanname).toBe("sql");
        expect(at.rows.find((r) => !String(r.sig).includes("_exportar_sla_etapas_core"))?.lanname).toBe("plpgsql");
        // 1 assinatura de cada nome (nenhuma sobrecarga)
        const n = (await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('exportar_sla_etapas', '_exportar_sla_etapas_core')")).n;
        expect(n).toBe(2);
      });
    },
    TEMPO,
  );

  it(
    "as 4 funções do Dashboard seguem com o md5 de antes; as 2 novas têm o md5 DEPOIS (o do cabeçalho da migration e o do helper)",
    async () => {
      await withTx(async (c) => {
        // as 4 do Dashboard: lidas ANTES e DEPOIS de a ida existir nesta txn
        for (const [sig, esperado] of Object.entries(MD5_DASHBOARD)) expect(await md5Fn(c, sig), `${sig} antes`).toBe(esperado);
        await viva(c);
        for (const [sig, esperado] of Object.entries(MD5_DASHBOARD)) expect(await md5Fn(c, sig), `${sig} depois`).toBe(esperado);
        expect(await md5Fn(c, SIG_WRAP)).toBe(MD5.wrap);
        expect(await md5Fn(c, SIG_CORE)).toBe(MD5.core);
        // o cabeçalho e as guardas da migration dizem o mesmo (nada de md5 divergente entre o arquivo e o helper)
        const mig = readFileSync(ROOT + POSF_950.mig, "utf8");
        const down = readFileSync(ROOT + POSF_950.down, "utf8");
        for (const m of Object.values(MD5)) {
          expect(mig.split(m).length - 1, `o md5 ${m} aparece na migration (cabeçalho, guarda e pós-condição)`).toBeGreaterThanOrEqual(3);
          expect(down.split(m).length - 1, `o md5 ${m} aparece no _down`).toBeGreaterThanOrEqual(1);
        }
        for (const m of Object.values(MD5_DASHBOARD)) expect(mig, "o cabeçalho cita o md5 de hoje do Dashboard").toContain(m);
      });
    },
    TEMPO,
  );

  it(
    "ciclo: ida 2×; _down apaga as 2 (e 2× não falha); re-ida volta ao mesmo texto e à mesma ACL",
    async () => {
      await withTx(async (c) => {
        await viva(c);
        const retrato = async () => ({
          wrap: await md5Fn(c, SIG_WRAP),
          core: await md5Fn(c, SIG_CORE),
          aclWrap: (await um<{ a: string }>(c, "SELECT proacl::text AS a FROM pg_proc WHERE oid = $1::regprocedure", [SIG_WRAP])).a,
          aclCore: (await um<{ a: string }>(c, "SELECT proacl::text AS a FROM pg_proc WHERE oid = $1::regprocedure", [SIG_CORE])).a,
        });
        const base = await retrato();
        expect(base).toMatchObject({ wrap: MD5.wrap, core: MD5.core });
        // 2ª ida por cima (a guarda aceita as 2 no DEPOIS)
        await aplica(c, POSF_950.mig);
        expect(await retrato()).toEqual(base);
        // _down: some tudo, e roda de novo sem erro
        await aplica(c, POSF_950.down);
        expect(await md5Fn(c, SIG_WRAP)).toBeNull();
        expect(await md5Fn(c, SIG_CORE)).toBeNull();
        expect(await posfEntradaViva(c, E950)).toBe(false);
        await aplica(c, POSF_950.down);
        // re-ida
        await aplica(c, POSF_950.mig);
        expect(await retrato()).toEqual(base);
        expect(await posfEntradaViva(c, E950)).toBe(true);
        // a RPC volta a responder
        await semeia(c);
        await comoUsuarioCom(c, U_EXPORTA, SO_EXPORTA);
        expect(ok(await sla(c)).itens.length).toBeGreaterThan(0);
        // o Dashboard continua intacto depois de ida/volta
        for (const [sig, esperado] of Object.entries(MD5_DASHBOARD)) expect(await md5Fn(c, sig), sig).toBe(esperado);
      });
    },
    TEMPO,
  );

  it(
    "guardas da ida: dependência ausente, função com outro texto, estado misto e sobrecarga estranha recusam (P0001) e nada muda",
    async () => {
      await withTx(async (c) => {
        await viva(c);
        // (a) dependência ausente: o Leadtime e o portão do Exportar (renomeados só nesta txn)
        await aplica(c, POSF_950.down);
        for (const [dep, nome] of [
          ["public._dashboard_leadtime_core()", "_dashboard_leadtime_core"],
          ["public._dashboard_leadtime_itens_core(uuid,text,text)", "_dashboard_leadtime_itens_core"],
          ["public._exportar_exige()", "_exportar_exige"],
        ] as const) {
          await c.query(`ALTER FUNCTION ${dep} RENAME TO ${nome}_ausente`);
          const e = await erro(c, () => aplica(c, POSF_950.mig));
          expect(e?.code, `${dep} ausente`).toBe("P0001");
          expect(e?.msg).toMatch(new RegExp(`posf9995_dep: ${dep.replace(/[().,]/g, "\\$&")} nao existe`));
          await c.query(`ALTER FUNCTION public.${nome}_ausente${dep.slice(dep.indexOf("("))} RENAME TO ${nome}`);
          expect(await md5Fn(c, SIG_WRAP), "nada foi criado").toBeNull();
        }
        // (b) o _core do Leadtime com outro tipo de retorno (aqui: text) não serve para o `||`: recusa
        await c.query("ALTER FUNCTION public._dashboard_leadtime_core() RENAME TO _dashboard_leadtime_core_orig");
        await c.query("CREATE FUNCTION public._dashboard_leadtime_core() RETURNS text LANGUAGE sql AS $f$ SELECT 'x'::text $f$");
        const ret = await erro(c, () => aplica(c, POSF_950.mig));
        expect(ret?.msg).toMatch(/posf9995_dep: os 2 _core do Leadtime do Dashboard nao devolvem jsonb/);
        await c.query("DROP FUNCTION public._dashboard_leadtime_core()");
        await c.query("ALTER FUNCTION public._dashboard_leadtime_core_orig() RENAME TO _dashboard_leadtime_core");
        expect(await md5Fn(c, "public._dashboard_leadtime_core()")).toBe(MD5_DASHBOARD["public._dashboard_leadtime_core()"]);
        // (c) o _core já existe com OUTRO texto: não sobrescreve
        await c.query("CREATE FUNCTION public._exportar_sla_etapas_core() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT '{}'::jsonb $f$");
        const txt = await erro(c, () => aplica(c, POSF_950.mig));
        expect(txt?.code).toBe("P0001");
        expect(txt?.msg).toMatch(/posf9995_fn: public\._exportar_sla_etapas_core\(\) com texto inesperado/);
        // ... e o _down também recusa apagar o que não é o dele
        const txtDown = await erro(c, () => aplica(c, POSF_950.down));
        expect(txtDown?.msg).toMatch(/posf9995_down: public\._exportar_sla_etapas_core\(\) com texto inesperado/);
        expect(await md5Fn(c, SIG_CORE), "o texto alheio ficou como estava").not.toBe(MD5.core);
        // (d) estado misto: só o _core de antes no lugar errado sai; com só o wrapper (core ausente) a guarda recusa
        await c.query("DROP FUNCTION public._exportar_sla_etapas_core()");
        await c.query("CREATE FUNCTION public.exportar_sla_etapas() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT '{}'::jsonb $f$");
        const wrapAlheio = await erro(c, () => aplica(c, POSF_950.mig));
        expect(wrapAlheio?.msg).toMatch(/posf9995_fn: public\.exportar_sla_etapas\(\) com texto inesperado/);
        await c.query("DROP FUNCTION public.exportar_sla_etapas()");
        // (e) estado misto de verdade: o wrapper no DEPOIS e o _core ausente
        await aplica(c, POSF_950.mig);
        await c.query("DROP FUNCTION public._exportar_sla_etapas_core()");
        const misto = await erro(c, () => aplica(c, POSF_950.mig));
        expect(misto?.msg).toMatch(/posf9995_fn: estado misto/);
        await expect(posfEntradaViva(c, E950)).rejects.toThrow(/ESTADO MISTO/);
        await aplica(c, POSF_950.down); // o _down limpa o estado misto (o wrapper está no DEPOIS; o core já não existe)
        expect(await md5Fn(c, SIG_WRAP)).toBeNull();
        // (f) sobrecarga estranha do nome
        await c.query("CREATE FUNCTION public.exportar_sla_etapas(_x integer) RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT '{}'::jsonb $f$");
        const sobrecarga = await erro(c, () => aplica(c, POSF_950.mig));
        expect(sobrecarga?.msg).toMatch(/posf9995_fn: ha sobrecarga estranha de exportar_sla_etapas/);
      });
    },
    TEMPO,
  );

  it(
    "o _down RECUSA se outra função de public citar exportar_sla_etapas (até em comentário); sem a citação, passa",
    async () => {
      await withTx(async (c) => {
        await viva(c);
        await c.query("CREATE FUNCTION public._itest_cita_sla() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 /* depende de exportar_sla_etapas */ $f$");
        const recusa = await erro(c, () => aplica(c, POSF_950.down));
        expect(recusa?.code).toBe("P0001");
        expect(recusa?.msg).toMatch(/posf9995_down: _itest_cita_sla ainda cita exportar_sla_etapas/);
        expect(await md5Fn(c, SIG_WRAP), "nada foi apagado").toBe(MD5.wrap);
        expect(await md5Fn(c, SIG_CORE)).toBe(MD5.core);
        // quem cita o nome do _core também conta
        await c.query("DROP FUNCTION public._itest_cita_sla()");
        await c.query("CREATE FUNCTION public._itest_cita_core() RETURNS jsonb LANGUAGE sql AS $f$ SELECT public._exportar_sla_etapas_core() $f$");
        const recusa2 = await erro(c, () => aplica(c, POSF_950.down));
        expect(recusa2?.msg).toMatch(/posf9995_down: _itest_cita_core ainda cita exportar_sla_etapas/);
        // sem citação: o _down passa (as 2 funções da própria frente não contam)
        await c.query("DROP FUNCTION public._itest_cita_core()");
        await aplica(c, POSF_950.down);
        expect(await md5Fn(c, SIG_WRAP)).toBeNull();
        expect(await md5Fn(c, SIG_CORE)).toBeNull();
      });
    },
    TEMPO,
  );

  it(
    "hoje nenhuma outra função de public cita o nome (o _down passa na cópia como está) e os 2 arquivos são só catálogo, em ASCII, sem DROP TRIGGER",
    async () => {
      await withTx(async (c) => {
        await viva(c);
        const citam = (
          await c.query(
            `SELECT p.proname FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.proname NOT IN ('exportar_sla_etapas', '_exportar_sla_etapas_core')
                AND strpos(pg_get_functiondef(p.oid), 'exportar_sla_etapas') > 0`,
          )
        ).rows;
        expect(citam).toEqual([]);
      });
      for (const rel of [POSF_950.mig, POSF_950.down]) {
        const src = readFileSync(ROOT + rel, "utf8");
        expect(src.match(/[^\x00-\x7F]/g) ?? [], `${rel}: só ASCII (RAISE e comentários)`).toEqual([]);
        // o texto fora dos comentários de linha: nada de gatilho, tabela, coluna, policy ou dado
        const codigo = src.replace(/--[^\n]*/g, "");
        expect(codigo, rel).not.toMatch(/\b(DROP\s+TRIGGER|CREATE\s+TRIGGER|CREATE\s+TABLE|DROP\s+TABLE|ALTER\s+TABLE|CREATE\s+POLICY|INSERT\s+INTO|UPDATE\s+public|DELETE\s+FROM|TRUNCATE)\b/i);
        expect(codigo, rel).not.toMatch(/^\s*\\/m); // nenhum meta-comando do psql (\i, \set...) fora de comentário
        // `RAISE` com ERRCODE explícito e mensagem ASCII
        for (const m of src.matchAll(/RAISE EXCEPTION '([^']*)'/g)) expect(m[1], rel).toMatch(/^posf9995_/);
      }
    },
    TEMPO,
  );

  it(
    "trava: só catálogo — a ida e o _down não tomam nenhuma trava de relação de public (diferença de pg_locks)",
    async () => {
      await withTx(async (c) => {
        await c.query("SET LOCAL statement_timeout = '180s'");
        // SEM `viva(c)`: ela aplicaria a ida ANTES do "antes", e a trava dela ficaria escondida no que já estava segurado
        const pid = (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
        type Trava = { rel: string | null; nsp: string | null; mode: string };
        const b = new Client({ connectionString: dbUrl()!, ssl: false });
        await b.connect();
        const travas = async (): Promise<Trava[]> =>
          (
            await b.query(
              `SELECT c.relname AS rel, n.nspname AS nsp, l.mode
                 FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation LEFT JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE l.pid = $1 AND l.granted AND l.locktype = 'relation'`,
              [pid],
            )
          ).rows;
        const chave = (t: Trava) => `${t.nsp}.${t.rel}|${t.mode}`;
        let novas: Trava[] = [];
        try {
          const antes = new Set((await travas()).map(chave));
          // as 2 pontas: o _down (no-op se a cópia ainda não tem as funções) e a ida DE VERDADE (CREATE das 2 + ACL, a partir de "ausente")
          await aplica(c, POSF_950.down);
          await aplica(c, POSF_950.mig);
          novas = (await travas()).filter((t) => !antes.has(chave(t)));
        } finally {
          await b.end();
        }
        expect(novas.filter((t) => t.nsp !== "pg_catalog" && t.nsp !== "pg_toast")).toEqual([]);
        expect(novas.filter((t) => t.mode === "AccessExclusiveLock" && t.nsp !== "pg_catalog")).toEqual([]);
      });
    },
    TEMPO,
  );

  it(
    "LIFO do helper: com as 2 viva(s), voltaPosfSePreciso desfaz a 999950 ANTES da 999940 (as 2 funções somem e o avaliador volta ao texto da 999600)",
    async () => {
      await withTx(async (c) => {
        await aplicaPosf(c); // 999940 e 999950, nesta ordem
        expect(POSF_FILA.map((e) => e.id)).toEqual(["999940", "999950"]);
        expect(await posfEntradaViva(c, POSF_FILA[0])).toBe(true);
        expect(await posfEntradaViva(c, E950)).toBe(true);
        expect(await md5Fn(c, POSF_940.sigCore)).toBe(POSF_940.md5.core.depois);
        await voltaPosfSePreciso(c);
        expect(await md5Fn(c, SIG_WRAP)).toBeNull();
        expect(await md5Fn(c, SIG_CORE)).toBeNull();
        expect(await md5Fn(c, POSF_940.sigCore)).toBe(POSF_940.md5.core.antes);
        expect(await md5Fn(c, POSF_940.sigMapa)).toBe(POSF_940.md5.mapa.antes);
        // de novo: no-op (nada vivo)
        await voltaPosfSePreciso(c);
        // e a ida refaz as duas, na ordem
        await aplicaPosf(c);
        expect(await posfEntradaViva(c, POSF_FILA[0])).toBe(true);
        expect(await posfEntradaViva(c, E950)).toBe(true);
      });
    },
    TEMPO,
  );
});
