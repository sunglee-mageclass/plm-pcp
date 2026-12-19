// Status Em desenvolvimento/Aprovado + Lacrado + Molde (Task 1, BANCO) — migration 20261230110000_status_lacrado_molde (+ _down, _down_drop).
// Roda SÓ na cópia local (`ehBancoLocal`), tudo em `withTx` (BEGIN…ROLLBACK): a ida/volta é aplicada DENTRO da txn pelo harness (mig-txn, sem
// BEGIN/COMMIT, NUNCA \i) — a cópia NÃO ganha a ida. Com `SLM_TXN=1` a ida já vem aplicada pelo gancho de `db.ts`; os casos que precisam do
// estado "antes" chamam `voltaSlmSePreciso` primeiro e os que precisam do "depois" chamam `aplicaSlm` (pula se já viva).
// Review Focus coberto: Aprovado conta como Em desenvolvimento no comprado sem Ordem e NULL segue no Planejamento (caso 9); header sem as chaves não
// mexe em Lacrado/Molde, `lacrado` inválido recusa e nada grava, Molde só com espaços vira NULL (casos 6–8); rótulos SQL ≡ TS (caso 12).
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import type { Client as PgClient } from "pg";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { withTx, comoUsuario, semJwt, um, dbUrl, ehBancoLocal, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { SLM_MIG, SLM_DOWN, SLM_DOWN_DROP, SLM_MD5, slmViva, aplicaSlm, voltaSlmSePreciso } from "./slm-helpers";
import { voltaE1SePreciso } from "./e1-helpers";
import { voltaLacradoSePreciso, voltaLacradoStatusSePreciso } from "./lacrado-helpers";
import { STATUS_PLANEJAMENTO, rotuloStatusPlanejamento } from "@/lib/status-planejamento";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;
const SIGS = Object.keys(SLM_MD5);
const SIG_SALVAR = SIGS[0];
const SIG_COLECAO = SIGS[1];
const SIG_PRODUCAO = SIGS[2];
const SIG_EXPORTAR = SIGS[3];
const SIG_DIM = SIGS[4];

/** Migration MAIS RECENTE do repo que define cada função (a fonte do "antes" = texto da PRODUÇÃO; provado na tarefa). */
const FONTE: Record<string, { arquivo: string; nome: string }> = {
  [SIG_SALVAR]: { arquivo: "supabase/migrations/20261221120000_fechamento_travas.sql", nome: "salvar_card_planejamento" },
  [SIG_COLECAO]: { arquivo: "supabase/migrations/20261103120000_mod_kanban_colecao.sql", nome: "_dashboard_colecao_core" },
  [SIG_PRODUCAO]: { arquivo: "supabase/migrations/20261103120000_mod_kanban_colecao.sql", nome: "_dashboard_producao_core" },
  [SIG_EXPORTAR]: { arquivo: "supabase/migrations/20261226100000_exportar_lancamento.sql", nome: "_exportar_produtos_core" },
  [SIG_DIM]: { arquivo: "supabase/migrations/20261219120000_relatorio_export_colaboradores.sql", nome: "_relatorio_dim_sql" },
};

/**
 * SLM viva e a 500000 (Lacrado como status no Exportar/Relatório; troca por cima 2 das 5 funções daqui) DESFEITA: estes casos testam a SLM sozinha
 * (rótulos, md5 DEPOIS, `_down`). Com `LACRADO_TXN>=500000` a 500000 já vem viva e mudaria o rótulo do card lacrado no Exportar/Relatório e o md5 das 2
 * funções; a 500000 tem teste próprio (`lacrado-status.test.ts`). Sem ela viva é só `aplicaSlm`.
 */
const aplicaSlmPuro = async (c: PgClient): Promise<void> => {
  await voltaLacradoStatusSePreciso(c);
  await aplicaSlm(c);
};

const md5u = (t: string) => createHash("md5").update(t, "utf8").digest("hex");

/** Corpo (`prosrc`) da ÚLTIMA definição `CREATE OR REPLACE FUNCTION public.<nome>(` do arquivo: entre `AS $tag$` e o `$tag$` seguinte. */
function corpoDaFonte(arquivo: string, nome: string): string {
  const sql = readFileSync(RAIZ + arquivo, "utf8");
  const ini = sql.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${nome}(`);
  if (ini < 0) throw new Error(`${nome} não definida em ${arquivo}`);
  const m = /\bAS\s+\$([A-Za-z_]*)\$/.exec(sql.slice(ini));
  if (!m) throw new Error(`AS $tag$ de ${nome} não encontrado em ${arquivo}`);
  const tag = `$${m[1]}$`;
  const a = ini + m.index + m[0].length;
  const b = sql.indexOf(tag, a);
  if (b < 0) throw new Error(`fim do corpo de ${nome} não encontrado em ${arquivo}`);
  return sql.slice(a, b);
}

async function md5Defs(c: PgClient): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const s of SIGS) out[s] = (await um<{ m: string }>(c, "select md5(pg_get_functiondef(to_regprocedure($1))) as m", [s])).m;
  return out;
}
const ANTES_TODOS = Object.fromEntries(SIGS.map((s) => [s, SLM_MD5[s].antes]));
const DEPOIS_TODOS = Object.fromEntries(SIGS.map((s) => [s, SLM_MD5[s].depois]));

type Recusa = { code: string; message: string };
/** Roda `fn` num SAVEPOINT próprio: devolve o erro do pg (e volta ao savepoint) ou null se passou (e libera o savepoint). */
async function recusa(c: PgClient, fn: () => Promise<unknown>): Promise<Recusa | null> {
  await c.query("SAVEPOINT slm_rec");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT slm_rec");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT slm_rec");
    await c.query("RELEASE SAVEPOINT slm_rec");
    return { code: String(e.code ?? ""), message: String(e.message ?? "") };
  }
}

/** Card de teste da Loja Teste, criado num SAVEPOINT…RELEASE (receita da T5 do `rev`). `colecao` própria isola dos 16 cards da loja. */
async function novoCard(c: PgClient, colecao: string, extra: Record<string, unknown> = {}): Promise<string> {
  const cols = ["tenant_id", "nome", "colecao", ...Object.keys(extra)];
  const vals = [T, `ITEST SLM ${Math.random().toString(36).slice(2, 8)}`, colecao, ...Object.values(extra)];
  await c.query("SAVEPOINT slm_card");
  const r = await um<{ id: string }>(
    c,
    `insert into public.modelos (${cols.join(",")}) values (${vals.map((_, i) => `$${i + 1}`).join(",")}) returning id`,
    vals,
  );
  await c.query("RELEASE SAVEPOINT slm_card");
  return r.id;
}
const unica = (p: string) => `${p}-${Math.random().toString(36).slice(2, 10)}`;

const SQL_SALVAR = "select public.salvar_card_planejamento($1::uuid, $2::jsonb, null, null, null, null, null, null, null, null) as r";
const salvaHeader = (c: PgClient, id: string, header: unknown) => c.query(SQL_SALVAR, [id, JSON.stringify(header)]);
/**
 * Liga/desliga `lacrado` SEM JWT (como migration/psql). Desde a 20261231470000 (Lacrado: botão Fechar) quem tem JWT só muda a coluna pelas RPCs
 * `fechar_lacrado`/`reabrir_lacrado` (42501 `lacrado_so_por_rpc` no cabeçalho/UPDATE direto; coberto em `lacrado-rpcs.test.ts`); estes casos testam o que o
 * `salvar_card_planejamento`/Exportar/Relatório fazem com o valor, então o estado de partida entra por aqui — vale com a 470000 viva ou não.
 */
const lacraSemJwt = (c: PgClient, id: string, v = true) => semJwt(c, () => c.query("update public.modelos set lacrado = $2 where id = $1", [id, v]));
const lerCard = async (c: PgClient, id: string) =>
  um<{ lacrado: boolean; molde: string | null; nome: string; status_planejamento: string | null }>(
    c,
    "select lacrado, molde, nome, status_planejamento from public.modelos where id = $1",
    [id],
  );

describe.skipIf(!ehBancoLocal())("Status/Lacrado/Molde (20261230110000) - banco", () => {
  it("1) ANTES = texto da migration-fonte: md5(prosrc) vivo == corpo da fonte e md5(pg_get_functiondef) == ANTES (sem a ida)", async () => {
    await withTx(async (c) => {
      await voltaSlmSePreciso(c);
      const viva = await md5Defs(c);
      expect(viva).toEqual(ANTES_TODOS);
      for (const s of SIGS) {
        const { arquivo, nome } = FONTE[s];
        const corpoVivo = (await um<{ p: string }>(c, "select prosrc as p from pg_proc where oid = to_regprocedure($1)", [s])).p;
        expect(md5u(corpoDaFonte(arquivo, nome)), `${nome}: corpo da fonte ${arquivo}`).toBe(md5u(corpoVivo));
      }
    });
  });

  it("2) ida: modelos.lacrado boolean NOT NULL DEFAULT false; modelos.molde text nulável; card existente nasce Não / sem molde", async () => {
    await withTx(async (c) => {
      const jaViva = await slmViva(c);
      if (!jaViva) {
        const antes = await c.query(
          "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'modelos' and column_name in ('lacrado', 'molde')",
        );
        // a cópia pode já ter as colunas (o _down as deixa); se não tem, a ida as cria
        expect([0, 2]).toContain(antes.rowCount);
      }
      await aplicaSlmPuro(c);
      const cols = (
        await c.query(
          `select column_name, data_type, is_nullable, column_default from information_schema.columns
            where table_schema = 'public' and table_name = 'modelos' and column_name in ('lacrado', 'molde') order by column_name`,
        )
      ).rows;
      expect(cols).toEqual([
        { column_name: "lacrado", data_type: "boolean", is_nullable: "NO", column_default: "false" },
        { column_name: "molde", data_type: "text", is_nullable: "YES", column_default: null },
      ]);
      if (!jaViva) {
        // a ida NÃO estava viva: todo card (qualquer loja) tem Lacrado = Não e sem Molde (a QA pode gravar valores quando a cópia já tem a ida)
        const r = await um<{ n: string; lac: string; mol: string }>(
          c,
          "select count(*)::text as n, count(*) filter (where lacrado is true)::text as lac, count(*) filter (where molde is not null)::text as mol from public.modelos",
        );
        expect(Number(r.n)).toBeGreaterThan(0);
        expect(r.lac).toBe("0");
        expect(r.mol).toBe("0");
      }
      // card novo (INSERT sem as colunas = como o Duplicar/Replicar/Criar card) nasce Não e sem Molde pelo DEFAULT
      const id = await novoCard(c, unica("SLM-DEF"));
      expect(await lerCard(c, id)).toMatchObject({ lacrado: false, molde: null });
    });
  });

  it("3) ida: os 5 md5 = DEPOIS e ACL/atributos iguais aos de antes; sem sobrecarga nova do _exportar_produtos_core", async () => {
    await withTx(async (c) => {
      await voltaSlmSePreciso(c);
      const attrs = async () =>
        (
          await c.query(
            `select s as sig, coalesce(p.proacl::text, '') as acl, p.prosecdef, p.provolatile, p.proconfig, p.prolang, p.proowner::regrole::text as dono
               from unnest($1::text[]) s join pg_proc p on p.oid = to_regprocedure(s) order by 1`,
            [SIGS],
          )
        ).rows;
      const nOver = async () =>
        (
          await um<{ n: number }>(
            c,
            "select count(*)::int as n from pg_proc where pronamespace = 'public'::regnamespace and proname = any($1::text[])",
            [SIGS.map((s) => s.replace(/^public\./, "").replace(/\(.*$/, ""))],
          )
        ).n;
      const antesAttrs = await attrs();
      const antesN = await nOver();
      expect(await md5Defs(c)).toEqual(ANTES_TODOS);
      await aplicaSlmPuro(c);
      expect(await md5Defs(c)).toEqual(DEPOIS_TODOS);
      expect(await attrs()).toEqual(antesAttrs);
      expect(await nOver()).toBe(antesN);
      const exp = await um<{ n: number }>(c, "select count(*)::int as n from pg_proc where pronamespace = 'public'::regnamespace and proname = '_exportar_produtos_core'");
      expect(exp.n).toBe(1);
      // a tabela do brief: ACL e atributos (DEFINER/INVOKER, volatilidade) das 5
      const porSig = Object.fromEntries(antesAttrs.map((a: any) => [a.sig, a]));
      const rw = "{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}";
      const svc = "{postgres=X/postgres,service_role=X/postgres}";
      expect(porSig[SIG_SALVAR]).toMatchObject({ acl: rw, prosecdef: true, provolatile: "v" });
      for (const s of [SIG_COLECAO, SIG_PRODUCAO, SIG_EXPORTAR]) expect(porSig[s]).toMatchObject({ acl: svc, prosecdef: true, provolatile: "s" });
      expect(porSig[SIG_DIM]).toMatchObject({ acl: svc, prosecdef: false, provolatile: "i" });
    });
  });

  it("4) ida idempotente: aplicar 2× sem erro e md5 iguais", async () => {
    await withTx(async (c) => {
      await voltaSlmSePreciso(c);
      await aplicarArquivo(c, SLM_MIG);
      const m1 = await md5Defs(c);
      await aplicarArquivo(c, SLM_MIG);
      const m2 = await md5Defs(c);
      expect(m1).toEqual(DEPOIS_TODOS);
      expect(m2).toEqual(m1);
    });
  });

  it("5) guarda: texto desconhecido de _relatorio_dim_sql => a ida recusa (slm_dep) e nada muda", async () => {
    await withTx(async (c) => {
      await voltaSlmSePreciso(c);
      const def = (await um<{ d: string }>(c, "select pg_get_functiondef(to_regprocedure($1)) as d", [SIG_DIM])).d;
      expect(def).toContain("AS $function$\n");
      await c.query("SAVEPOINT slm_tamper");
      await c.query(def.replace("AS $function$\n", "AS $function$\n  -- ITEST: 1 linha de comentario a mais\n"));
      const adulterado = await md5Defs(c);
      expect(adulterado[SIG_DIM]).not.toBe(ANTES_TODOS[SIG_DIM]);
      const temColunas = async () =>
        (await c.query("select 1 from information_schema.columns where table_schema = 'public' and table_name = 'modelos' and column_name = 'lacrado'")).rowCount;
      const colunasAntes = await temColunas();
      const e = await recusa(c, () => aplicarArquivo(c, SLM_MIG));
      expect(e, "a ida devia recusar").not.toBeNull();
      expect(e!.code).toBe("P0001");
      expect(e!.message).toMatch(/slm_dep: public\._relatorio_dim_sql/);
      // nada mudou: as outras 4 seguem no ANTES, a adulterada segue adulterada, as colunas não apareceram (se não existiam)
      const depois = await md5Defs(c);
      for (const s of SIGS.filter((x) => x !== SIG_DIM)) expect(depois[s], s).toBe(ANTES_TODOS[s]);
      expect(depois[SIG_DIM]).toBe(adulterado[SIG_DIM]);
      expect(await temColunas()).toBe(colunasAntes);
      await c.query("ROLLBACK TO SAVEPOINT slm_tamper");
      await c.query("RELEASE SAVEPOINT slm_tamper");
      expect((await md5Defs(c))[SIG_DIM]).toBe(ANTES_TODOS[SIG_DIM]);
    });
  });

  it("6) salvar_card_planejamento grava lacrado e molde (molde aparado; só espaços = NULL)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplicaSlmPuro(c);
      const id = await novoCard(c, unica("SLM-6"));
      // `lacrado` pelo cabeçalho só passa com o MESMO valor já gravado (470000: a mudança é só pelas RPCs); o molde grava sempre
      await salvaHeader(c, id, { lacrado: false, molde: "  M-123  " });
      expect(await lerCard(c, id)).toMatchObject({ lacrado: false, molde: "M-123" });
      await lacraSemJwt(c, id);
      await salvaHeader(c, id, { molde: "   " });
      expect(await lerCard(c, id)).toMatchObject({ lacrado: true, molde: null });
      await salvaHeader(c, id, { molde: "\t\n  M-9 \r\n" }); // whitespace de verdade nas pontas
      expect((await lerCard(c, id)).molde).toBe("M-9");
      await salvaHeader(c, id, { molde: null });
      expect((await lerCard(c, id)).molde).toBeNull();
      // os 2 juntos com outro campo do cabeçalho (o UPDATE único da RPC), `lacrado` igual ao gravado
      await salvaHeader(c, id, { nome: "ITEST SLM renomeado", lacrado: true, molde: "M 7" });
      expect(await lerCard(c, id)).toMatchObject({ nome: "ITEST SLM renomeado", lacrado: true, molde: "M 7" });
    });
  });

  it("7) lacrado inválido (null, texto, número): P0001 lacrado_invalido e NADA grava (nem a chave válida do mesmo header)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplicaSlmPuro(c);
      const id = await novoCard(c, unica("SLM-7"));
      await lacraSemJwt(c, id);
      await salvaHeader(c, id, { lacrado: true, molde: "M-ORIG" });
      const antes = await lerCard(c, id);
      for (const ruim of [null, "sim", 1, "true", {}, []]) {
        const e = await recusa(c, () => salvaHeader(c, id, { nome: "ITEST SLM nao pode gravar", molde: "M-NOVO", lacrado: ruim }));
        expect(e, `lacrado=${JSON.stringify(ruim)}`).not.toBeNull();
        expect(e!.code).toBe("P0001");
        expect(e!.message).toBe("lacrado_invalido: esperado true ou false");
        expect(await lerCard(c, id)).toEqual(antes);
      }
    });
  });

  it("8) header sem as chaves não mexe em lacrado/molde já gravados; chave desconhecida segue header_campo_invalido", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplicaSlmPuro(c);
      const id = await novoCard(c, unica("SLM-8"));
      await lacraSemJwt(c, id);
      await salvaHeader(c, id, { lacrado: true, molde: "M-FICA" });
      await salvaHeader(c, id, { nome: "ITEST SLM so o nome" });
      expect(await lerCard(c, id)).toMatchObject({ nome: "ITEST SLM so o nome", lacrado: true, molde: "M-FICA" });
      const e = await recusa(c, () => salvaHeader(c, id, { xpto: 1, lacrado: true }));
      expect(e).not.toBeNull();
      expect(e!.code).toBe("P0001");
      expect(e!.message).toMatch(/^header_campo_invalido: xpto$/);
      expect(await lerCard(c, id)).toMatchObject({ lacrado: true, molde: "M-FICA" });
    });
  });

  it("9) dashboards: comprado sem Ordem — planejado e aprovado contam em Desenvolvimento (MESMA contagem); em_planejamento e NULL ficam em Planejamento", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplicaSlmPuro(c);
      const col = unica("SLM-DASH");
      for (const origem of ["revenda", "importado"]) {
        const id = await novoCard(c, col, { origem, ordem_criacao_enviada: false });
        const medir = async () => {
          const k = (await um<{ j: any }>(c, "select public._dashboard_colecao_core(null, null, $1, null, null) as j", [col])).j.kpis;
          const p = (await um<{ j: any }>(c, "select public._dashboard_producao_core(null, null, $1, null) as j", [col])).j;
          const noQuadro = (p.kanbanDev as { modelos: number }[]).reduce((s, x) => s + Number(x.modelos), 0);
          return { total: k.total, planejamento: k.planejamento, desenvolvimento: k.desenvolvimento, quadroProducao: noQuadro };
        };
        const comStatus = async (s: string | null) => {
          await c.query("update public.modelos set status_planejamento = $2 where id = $1", [id, s]);
          return medir();
        };
        // baseline: o outro card (revenda ou importado) já está contado; medimos a DIFERENÇA que ESTE card faz em cada status
        const base = await comStatus(null);
        const plan = await comStatus("planejado");
        const apr = await comStatus("aprovado");
        const emPlan = await comStatus("em_planejamento");
        const nulo = await comStatus(null);
        const repr = await comStatus("reprovado");
        expect(plan.desenvolvimento - base.desenvolvimento, `${origem}: planejado entra em Desenvolvimento`).toBe(1);
        expect(plan.planejamento - base.planejamento, `${origem}: planejado sai de Planejamento`).toBe(-1);
        expect(plan.quadroProducao - base.quadroProducao, `${origem}: planejado entra no quadro da Produção`).toBe(1);
        expect(plan.total, `${origem}: total não muda`).toBe(base.total);
        expect(apr).toEqual(plan); // Aprovado conta EXATAMENTE como Em desenvolvimento
        expect(emPlan).toEqual(base);
        expect(nulo).toEqual(base);
        expect(base.planejamento, `${origem}: NULL fica em Planejamento (COALESCE)`).toBeGreaterThanOrEqual(1);
        expect(repr.desenvolvimento).toBe(base.desenvolvimento); // reprovado não entra no Desenvolvimento (balde próprio)
        expect(repr.total).toBe(base.total);
        await c.query("update public.modelos set status_planejamento = null where id = $1", [id]);
      }
    });
  });

  it("10) exportar: status_planejamento/lacrado/molde com os nomes da tela; nível 2 repete o nível 1; chave desconhecida segue recusada", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplicaSlmPuro(c);
      type Linha = Record<string, any>;
      const exporta = async (campos: string[], niveis: string[]) =>
        (await um<{ j: { colunas: string[]; niveis: Record<string, Linha[]> } }>(
          c,
          "select exportar_produtos(null, null, $1::text[], $2::text[], 500) as j",
          [campos, niveis],
        )).j;
      const base = await exporta(["nome"], ["1", "2"]);
      const n1 = base.niveis["1"] ?? [];
      const conta = (arr: Linha[]) => {
        const m = new Map<string, number>();
        for (const l of arr) m.set(l.nome, (m.get(l.nome) ?? 0) + 1);
        return m;
      };
      const c1 = conta(n1);
      const c2 = conta(base.niveis["2"] ?? []);
      const candidatos = n1.filter((l) => l.nome && l._integracao_estado === "nao_integravel" && c1.get(l.nome) === 1 && (c2.get(l.nome) ?? 0) > 0);
      expect(candidatos.length, "a Loja Teste precisa de 4 produtos com cores para o teste").toBeGreaterThanOrEqual(4);
      const quatro = candidatos.slice(0, 4);
      const status = ["em_planejamento", "planejado", "aprovado", "reprovado"];
      const rotulos = ["Em planejamento", "Em desenvolvimento", "Aprovado", "Reprovado"];
      // 4 cards (um por status) + 1 card com Lacrado = Sim e Molde = M-9 (o 5º produto, se houver; senão o último dos 4 acumula)
      const plano = quatro.map((q, i) => ({ q, status: status[i], rotulo: rotulos[i], lacrado: false, molde: null as string | null }));
      if (candidatos[4]) plano.push({ q: candidatos[4], status: "aprovado", rotulo: "Aprovado", lacrado: true, molde: "M-9" });
      else Object.assign(plano[3], { lacrado: true, molde: "M-9" });
      for (const p of plano) await semJwt(c, () => c.query("update public.modelos set status_planejamento = $2, lacrado = $3, molde = $4 where id = $1", [p.q._modelo_id, p.status, p.lacrado, p.molde]));
      const r = await exporta(["nome", "status_planejamento", "lacrado", "molde"], ["1", "2"]);
      expect(r.colunas).toEqual(["nome", "status_planejamento", "lacrado", "molde"]);
      for (const p of plano) {
        const l1 = (r.niveis["1"] ?? []).filter((l) => l.nome === p.q.nome);
        const l2 = (r.niveis["2"] ?? []).filter((l) => l.nome === p.q.nome);
        expect(l1, `nível 1 de ${p.q.nome}`).toHaveLength(1);
        expect(l1[0], `nível 1 de ${p.q.nome}`).toMatchObject({ status_planejamento: p.rotulo, lacrado: p.lacrado ? "Sim" : "Não", molde: p.molde });
        expect(l2.length, `nível 2 de ${p.q.nome}`).toBeGreaterThan(0);
        for (const l of l2) {
          expect(l.status_planejamento, `nível 2 ${p.q.nome}`).toBe(l1[0].status_planejamento);
          expect(l.lacrado, `nível 2 ${p.q.nome}`).toBe(l1[0].lacrado);
          expect(l.molde, `nível 2 ${p.q.nome}`).toBe(l1[0].molde);
        }
      }
      // status NULL = Em planejamento (nome da tela)
      await c.query("update public.modelos set status_planejamento = null where id = $1", [quatro[0]._modelo_id]);
      const rn = await exporta(["nome", "status_planejamento"], ["1"]);
      expect((rn.niveis["1"] ?? []).find((l) => l.nome === quatro[0].nome)!.status_planejamento).toBe("Em planejamento");
      // chave desconhecida segue recusada
      const e = await recusa(c, () => c.query("select exportar_produtos(null, null, $1::text[], $2::text[], 10) as j", [["nome", "xpto"], ["1"]]));
      expect(e).not.toBeNull();
      expect(e!.code).toBe("P0001");
      expect(e!.message).toMatch(/exportar_campo_invalido: xpto/);
    });
  });

  it("11) Relatório: o eixo etapa_planejamento mostra os nomes da tela (chave crua intacta); nunca 'Planejado'", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplicaSlmPuro(c);
      const tem = (await um<{ ok: boolean }>(c, "select to_regprocedure('public.relatorio_executar(jsonb)') is not null as ok")).ok;
      expect(tem, "a cópia precisa do motor do Relatório").toBe(true);
      const col = unica("SLM-REL");
      for (const s of ["em_planejamento", "planejado", "aprovado", "reprovado"]) await novoCard(c, col, { status_planejamento: s });
      const cfg = {
        v: 1,
        eixos: ["etapa_planejamento"],
        medidas: ["n_produtos"],
        filtros: { colecoes: [col], incluir_reprovados: true },
        periodo: { base: "mes_ano_card" },
        grafico: { tipo: "barras" },
        opcoes: { subtotais: false },
      };
      const r = (await um<{ j: any }>(c, "select public.relatorio_executar($1::jsonb) as j", [JSON.stringify(cfg)])).j;
      const folhas = (r.linhas as any[]).filter((l) => l.nivel === 0);
      const mapa = Object.fromEntries(folhas.map((l) => [l.chaves[0], l.rotulos[0]]));
      expect(mapa).toEqual({
        em_planejamento: "Em planejamento",
        planejado: "Em desenvolvimento",
        aprovado: "Aprovado",
        reprovado: "Reprovado",
      });
      expect(JSON.stringify(folhas)).not.toMatch(/Planejado/);
    });
  });

  it("12) anti-drift SQL × TS: os rótulos do Exportar e do Relatório == rotuloStatusPlanejamento(valor)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplicaSlmPuro(c);
      const valores = [...STATUS_PLANEJAMENTO.map((s) => s.value), "em_revisao"]; // + valor desconhecido (initcap)
      const col = unica("SLM-DRIFT");
      const ids: Record<string, string> = {};
      for (const v of valores) ids[v] = await novoCard(c, col, { status_planejamento: v });
      // Relatório (eixo etapa_planejamento): rótulo por chave crua
      const cfg = {
        v: 1,
        eixos: ["etapa_planejamento"],
        medidas: ["n_produtos"],
        filtros: { colecoes: [col], incluir_reprovados: true },
        periodo: { base: "mes_ano_card" },
        grafico: { tipo: "barras" },
        opcoes: { subtotais: false },
      };
      const r = (await um<{ j: any }>(c, "select public.relatorio_executar($1::jsonb) as j", [JSON.stringify(cfg)])).j;
      const folhas = (r.linhas as any[]).filter((l) => l.nivel === 0);
      for (const v of valores) {
        const l = folhas.find((x) => x.chaves[0] === v);
        expect(l, `Relatório: linha de ${v}`).toBeTruthy();
        expect(l.rotulos[0], `Relatório ${v}`).toBe(rotuloStatusPlanejamento(v));
      }
      // Exportar: o core com a coleção própria devolve 1 linha de nível 1 por card
      // Uma consulta de cada vez: várias `c.query` ao mesmo tempo no MESMO client (o `Promise.all` de antes) dão aviso de deprecação no pg 8 e quebram no pg 9.
      const nomes: Record<string, string> = {};
      for (const v of valores) nomes[v] = (await lerCard(c, ids[v])).nome;
      const ex = (
        await um<{ j: any }>(c, "select public._exportar_produtos_core($1::uuid, $2, null, $3::text[], $4::text[], 500, 0) as j", [
          T,
          col,
          ["nome", "status_planejamento"],
          ["1"],
        ])
      ).j;
      const linhas1 = ex.niveis["1"] as { nome: string; status_planejamento: string }[];
      for (const v of valores) {
        const l = linhas1.find((x) => x.nome === nomes[v]);
        expect(l, `Exportar: linha de ${v}`).toBeTruthy();
        expect(l!.status_planejamento, `Exportar ${v}`).toBe(rotuloStatusPlanejamento(v));
      }
      // NULL e vazio = Em planejamento no Exportar (e o TS concorda)
      await c.query("update public.modelos set status_planejamento = null where id = $1", [ids["reprovado"]]);
      const ex2 = (
        await um<{ j: any }>(c, "select public._exportar_produtos_core($1::uuid, $2, null, $3::text[], $4::text[], 500, 0) as j", [T, col, ["nome", "status_planejamento"], ["1"]])
      ).j;
      expect((ex2.niveis["1"] as any[]).find((x) => x.nome === nomes["reprovado"]).status_planejamento).toBe(rotuloStatusPlanejamento(null));
    });
  });

  it("13) Replicar / Criar card do Plan. Tecido não citam lacrado nem molde (nascem pelo DEFAULT)", async () => {
    await withTx(async (c) => {
      await aplicaSlmPuro(c);
      for (const s of ["public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)", "public._plan_tecido_criar_card_core(uuid,uuid,jsonb)"]) {
        const def = (await um<{ d: string }>(c, "select pg_get_functiondef(to_regprocedure($1)) as d", [s])).d;
        expect(def, s).toBeTruthy();
        expect(def, s).not.toMatch(/\ylacrado\y/i);
        expect(def, s).not.toMatch(/\ymolde\y/i);
      }
    });
  });

  it("14) travas da ida (diferença de pg_locks): nada em auth/storage/realtime; AccessExclusive em modelos", async () => {
    await withTx(async (c) => {
      await voltaSlmSePreciso(c);
      await c.query("SET LOCAL statement_timeout = '120s'");
      const pid = (await um<{ p: number }>(c, "select pg_backend_pid() as p")).p;
      type Trava = { rel: string | null; nsp: string | null; mode: string };
      const b = new Client({ connectionString: dbUrl()!, ssl: false });
      await b.connect();
      const travas = async (): Promise<Trava[]> =>
        (
          await b.query(
            `select c.relname as rel, n.nspname as nsp, l.mode from pg_locks l left join pg_class c on c.oid = l.relation left join pg_namespace n on n.oid = c.relnamespace
              where l.pid = $1 and l.granted and l.locktype = 'relation'`,
            [pid],
          )
        ).rows;
      const chave = (t: Trava) => `${t.nsp}.${t.rel}|${t.mode}`;
      let novas: Trava[] = [];
      let antes = new Set<string>();
      try {
        antes = new Set((await travas()).map(chave));
        await aplicarArquivo(c, SLM_MIG);
        novas = (await travas()).filter((t) => !antes.has(chave(t)));
      } finally {
        await b.end();
      }
      expect(novas.filter((t) => /^(auth|storage|realtime|supabase_functions|graphql|vault)$/.test(t.nsp ?? ""))).toEqual([]);
      const modelosAe = "public.modelos|AccessExclusiveLock";
      // com SLM_TXN=1 o gancho já segurou o AccessExclusive de modelos antes (não aparece como NOVA): o que vale é que a txn o segura
      expect(antes.has(modelosAe) || novas.map(chave).includes(modelosAe), "modelos em AccessExclusiveLock").toBe(true);
      // fora o ALTER TABLE em modelos, a ida não pega mais nenhuma trava forte em relação de public
      expect(novas.filter((t) => t.nsp === "public" && t.mode === "AccessExclusiveLock" && t.rel !== "modelos" && !/^(modelos_|pg_)/.test(t.rel ?? ""))).toEqual([]);
    });
  });

  it("15) _down: devolve os 5 ANTES; lacrado/molde gravados FICAM; 2ª vez = no-op; texto desconhecido = recusa slm_down", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplicaSlmPuro(c);
      const id = await novoCard(c, unica("SLM-15"));
      await lacraSemJwt(c, id);
      await salvaHeader(c, id, { lacrado: true, molde: "M-15" });
      await aplicarArquivo(c, SLM_DOWN);
      expect(await md5Defs(c)).toEqual(ANTES_TODOS);
      expect(await lerCard(c, id)).toMatchObject({ lacrado: true, molde: "M-15" }); // as colunas e os valores FICAM
      expect(await slmViva(c)).toBe(false);
      await aplicarArquivo(c, SLM_DOWN); // no-op
      expect(await md5Defs(c)).toEqual(ANTES_TODOS);
      // com o neutro, o Salvar do Sheet novo recusa as chaves (a lista fechada voltou): é o que o cabeçalho do _down avisa
      const e0 = await recusa(c, () => salvaHeader(c, id, { lacrado: false }));
      expect(e0!.message).toMatch(/header_campo_invalido: lacrado/);
      // texto desconhecido (outra frente mexeu) = recusa e nada muda
      await aplicaSlmPuro(c);
      const def = (await um<{ d: string }>(c, "select pg_get_functiondef(to_regprocedure($1)) as d", [SIG_DIM])).d;
      await c.query("SAVEPOINT slm_tamper15");
      await c.query(def.replace("AS $function$\n", "AS $function$\n  -- ITEST\n"));
      const e = await recusa(c, () => aplicarArquivo(c, SLM_DOWN));
      expect(e).not.toBeNull();
      expect(e!.code).toBe("P0001");
      expect(e!.message).toMatch(/slm_down: public\._relatorio_dim_sql/);
      const depois = await md5Defs(c);
      for (const s of SIGS.filter((x) => x !== SIG_DIM)) expect(depois[s], s).toBe(DEPOIS_TODOS[s]);
      await c.query("ROLLBACK TO SAVEPOINT slm_tamper15");
      await c.query("RELEASE SAVEPOINT slm_tamper15");
    });
  });

  it("16) _down_drop: sem o _down recusa; com dado recusa sem a GUC; com a GUC as 2 colunas somem", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplicaSlmPuro(c);
      // LIFO: com a 470000 (Lacrado) viva, o _down dela vem ANTES (sem ele, o gatilho dela ficaria apontando para uma coluna que sumiu)
      await voltaLacradoSePreciso(c);
      const existem = async () =>
        (await c.query("select column_name from information_schema.columns where table_schema = 'public' and table_name = 'modelos' and column_name in ('lacrado', 'molde')")).rowCount;
      // 1) sem o _down: recusa
      const e1 = await recusa(c, () => aplicarArquivo(c, SLM_DOWN_DROP));
      expect(e1).not.toBeNull();
      expect(e1!.code).toBe("P0001");
      expect(e1!.message).toMatch(/rode o 20261230110000_status_lacrado_molde_down antes/);
      expect(await existem()).toBe(2);
      // 2) depois do _down, com Lacrado = Sim em algum card: recusa sem a GUC
      await aplicarArquivo(c, SLM_DOWN);
      const id = await novoCard(c, unica("SLM-16"));
      await lacraSemJwt(c, id);
      const e2 = await recusa(c, () => aplicarArquivo(c, SLM_DOWN_DROP));
      expect(e2).not.toBeNull();
      expect(e2!.code).toBe("P0001");
      expect(e2!.message).toMatch(/app\.confirmo_apagar_lacrado_molde/);
      expect(await existem()).toBe(2);
      // 3) com a GUC: as 2 colunas somem
      await c.query("SET LOCAL app.confirmo_apagar_lacrado_molde = 'sim'");
      await aplicarArquivo(c, SLM_DOWN_DROP);
      expect(await existem()).toBe(0);
      await c.query("SET LOCAL transaction_timeout = 0");
      await c.query("SET LOCAL lock_timeout = '3s'");
    });
  });

  it("17) LIFO: com a ida viva, os 4 inversos antigos recusam (P0001, nada muda) e o md5 DEPOIS não está entre os que a guarda aceita", async () => {
    await withTx(async (c) => {
      await voltaE1SePreciso(c, "130000"); // LIFO: a E1 T2 (140000+) vem DEPOIS desta frente e tambem faz o fechamento_travas_down recusar (por outra funcao)
      await aplicaSlmPuro(c);
      const casos: { arquivo: string; sigs: string[] }[] = [
        { arquivo: "supabase/rollback/20261221120000_fechamento_travas_down.sql", sigs: [SIG_SALVAR] },
        { arquivo: "supabase/rollback/20261103120000_mod_kanban_colecao_down.sql", sigs: [SIG_COLECAO, SIG_PRODUCAO] },
        { arquivo: "supabase/rollback/20261226100000_exportar_lancamento_down.sql", sigs: [SIG_EXPORTAR] },
        { arquivo: "supabase/rollback/20261219120000_relatorio_export_colaboradores_down.sql", sigs: [SIG_DIM] },
      ];
      for (const k of casos) {
        const e = await recusa(c, () => aplicarArquivo(c, k.arquivo));
        expect(e, `${k.arquivo} devia recusar com a ida viva`).not.toBeNull();
        expect(e!.code, k.arquivo).toBe("P0001");
        expect(await md5Defs(c), `${k.arquivo}: nada muda`).toEqual(DEPOIS_TODOS);
        // prova de NÃO vacuidade: a guarda do inverso antigo fixa o ANTES (= produção) da função e o DEPOIS desta frente fica de fora do que ela aceita
        const texto = readFileSync(RAIZ + k.arquivo, "utf8");
        for (const sig of k.sigs) {
          expect(texto, `${k.arquivo}: pino do ANTES de ${sig}`).toContain(SLM_MD5[sig].antes);
          expect(texto, `${k.arquivo}: o DEPOIS de ${sig} não pode estar entre os aceitos`).not.toContain(SLM_MD5[sig].depois);
        }
      }
      // as 3 guardas que checam a função desta frente ANTES de qualquer outra citam o md5 DEPOIS no erro (a do Mod T3 tropeça antes em outra função
      // da cópia, que está à frente dela: a prova dela é a estática acima)
      for (const [arquivo, sig] of [
        ["supabase/rollback/20261221120000_fechamento_travas_down.sql", SIG_SALVAR],
        ["supabase/rollback/20261226100000_exportar_lancamento_down.sql", SIG_EXPORTAR],
        ["supabase/rollback/20261219120000_relatorio_export_colaboradores_down.sql", SIG_DIM],
      ] as const) {
        const e = await recusa(c, () => aplicarArquivo(c, arquivo));
        expect(e!.message, arquivo).toContain(SLM_MD5[sig].depois);
      }
      // controle: SEM a ida viva (texto de produção) a guarda de cada um desses 3 NÃO cita mais o md5 DEPOIS (a ida é o que faz recusar)
      await voltaSlmSePreciso(c);
      for (const [arquivo, sig] of [
        ["supabase/rollback/20261221120000_fechamento_travas_down.sql", SIG_SALVAR],
        ["supabase/rollback/20261226100000_exportar_lancamento_down.sql", SIG_EXPORTAR],
        ["supabase/rollback/20261219120000_relatorio_export_colaboradores_down.sql", SIG_DIM],
      ] as const) {
        const e = await recusa(c, async () => {
          await c.query("SAVEPOINT slm_ctrl");
          try {
            await aplicarArquivo(c, arquivo);
          } finally {
            await c.query("ROLLBACK TO SAVEPOINT slm_ctrl");
          }
        });
        if (e) expect(e.message, `${arquivo} sem a ida`).not.toContain(SLM_MD5[sig].depois);
      }
    });
  });
});
