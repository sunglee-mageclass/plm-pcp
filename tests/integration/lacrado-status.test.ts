// Lacrado como STATUS no Exportar e no Relatório (Task 4, BANCO) — migration 20261231500000_lacrado_status_exportar_relatorio (+ _down).
// Roda SÓ na cópia local (`ehBancoLocal`), tudo em `withTx` (BEGIN…ROLLBACK): a ida/volta é aplicada DENTRO da txn pelo harness (mig-txn, sem BEGIN/COMMIT,
// NUNCA \i) — a cópia NÃO ganha a ida. A frente Status/Lacrado/Molde (20261230110000) é a base: `aplicaSlm` a deixa viva e `voltaLacradoStatusSePreciso`
// desfaz a 500000 (com `LACRADO_TXN>=500000` ela já vem viva do gancho de `db.ts`), então cada caso parte do "antes" exato e aplica a 500000 por conta própria.
// A 500000 não depende da 470000/480000 (só lê `modelos.lacrado`, que vem da SLM): aqui ela é aplicada SOZINHA, sem a cadeia.
// Regra coberta (spec 2026-12-18-lacrado-fechar-trava-grade-design.md): "Lacrado" é só EXIBIÇÃO — card lacrado e NÃO reprovado mostra "Lacrado" no Exportar
// (coluna Status) e no Relatório (eixo Etapa (Planejamento), com a chave crua `lacrado`); reprovado vence; a coluna `lacrado` do Exportar segue Sim/Não;
// nada gravado muda. Anti-drift SQL × TS contra `STATUS_EXIBIDO`/`rotuloStatusExibido` (src/lib/status-planejamento.ts).
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import type { Client as PgClient } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withTx, comoUsuario, semJwt, um, dbUrl, ehBancoLocal, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { aplicaSlm, slmViva, voltaSlmSePreciso, SLM_DOWN, SLM_MD5 } from "./slm-helpers";
import { LACRADO_ARQ, LACRADO_MD5, voltaLacradoStatusSePreciso, lacradoViva } from "./lacrado-helpers";
import { STATUS_EXIBIDO, rotuloStatusExibido, rotuloStatusPlanejamento } from "@/lib/status-planejamento";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;
const MIG = LACRADO_ARQ["500000"].mig;
const DOWN = LACRADO_ARQ["500000"].down;
const SIG_EXP = "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)";
const SIG_DIM = "public._relatorio_dim_sql(text)";
const SIGS = [SIG_EXP, SIG_DIM];
const ANTES = Object.fromEntries(SIGS.map((s) => [s, LACRADO_MD5[s].antes]));
const DEPOIS = Object.fromEntries(SIGS.map((s) => [s, LACRADO_MD5[s].depois]));

// As 4 trocas EXATAS desta migration (texto de produção -> texto novo). Escritas à mão aqui, de propósito: o teste 3 aplica-as sobre o `pg_get_functiondef`
// vivo do ANTES e exige o md5 DEPOIS — prova de que a migration muda SÓ isto (e não mais nada da função).
const EXP_VELHO =
  "WHEN 'status_planejamento' THEN to_jsonb(CASE coalesce(nullif(btrim(coalesce((r.mo).status_planejamento,'')),''),'em_planejamento') WHEN 'em_planejamento' THEN 'Em planejamento' WHEN 'planejado' THEN 'Em desenvolvimento' WHEN 'aprovado' THEN 'Aprovado' WHEN 'reprovado' THEN 'Reprovado' ELSE initcap(replace(btrim((r.mo).status_planejamento),'_',' ')) END)";
const EXP_NOVO =
  "WHEN 'status_planejamento' THEN to_jsonb(CASE WHEN (r.mo).lacrado IS TRUE AND public._modelo_eh_reprovado((r.mo).status_desenvolvimento,(r.mo).status_planejamento) THEN 'Reprovado' WHEN (r.mo).lacrado IS TRUE THEN 'Lacrado' ELSE CASE coalesce(nullif(btrim(coalesce((r.mo).status_planejamento,'')),''),'em_planejamento') WHEN 'em_planejamento' THEN 'Em planejamento' WHEN 'planejado' THEN 'Em desenvolvimento' WHEN 'aprovado' THEN 'Aprovado' WHEN 'reprovado' THEN 'Reprovado' ELSE initcap(replace(btrim((r.mo).status_planejamento),'_',' ')) END END)";
// 3a troca (Exportar, meta da linha): o produto FECHADO ganha `_lacrado: true` no meta; o aberto nao muda
const META_VELHO =
  "'_keywords_proprio', nullif(btrim(coalesce((r.mo).keywords, '')), '')); -- keywords por produto (T2): o proprio do produto (null = herda); so reservada, fora de colunas\n";
const META_NOVO =
  "'_keywords_proprio', nullif(btrim(coalesce((r.mo).keywords, '')), '')) -- keywords por produto (T2): o proprio do produto (null = herda); so reservada, fora de colunas\n" +
  "              || CASE WHEN (r.mo).lacrado IS TRUE THEN jsonb_build_object('_lacrado', true) ELSE '{}'::jsonb END; -- produto FECHADO: a tela le o lacre daqui, com ou sem a coluna Lacrado; so quando e verdadeiro (a linha do aberto sai como antes)\n";
const DIM_VELHO_1 = "CASE x.v WHEN 'em_planejamento' THEN 'Em planejamento' WHEN 'planejado' THEN 'Em desenvolvimento'";
const DIM_NOVO_1 = "CASE x.v WHEN 'lacrado' THEN 'Lacrado' WHEN 'em_planejamento' THEN 'Em planejamento' WHEN 'planejado' THEN 'Em desenvolvimento'";
const DIM_VELHO_2 = "FROM (SELECT nullif(btrim(coalesce(m.status_planejamento, '')), '') AS v) x$$";
const DIM_NOVO_2 =
  "FROM (SELECT CASE WHEN m.lacrado IS TRUE AND public._modelo_eh_reprovado(m.status_desenvolvimento, m.status_planejamento) THEN 'reprovado' WHEN m.lacrado IS TRUE THEN 'lacrado' ELSE nullif(btrim(coalesce(m.status_planejamento, '')), '') END AS v) x$$";

type Recusa = { code: string; message: string };
/** Roda `fn` num SAVEPOINT próprio: devolve o erro do pg (e volta ao savepoint) ou null se passou (e libera o savepoint). */
async function recusa(c: PgClient, fn: () => Promise<unknown>): Promise<Recusa | null> {
  await c.query("SAVEPOINT lst_rec");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT lst_rec");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT lst_rec");
    await c.query("RELEASE SAVEPOINT lst_rec");
    return { code: String(e.code ?? ""), message: String(e.message ?? "") };
  }
}

const md5Def = async (c: PgClient, sig: string): Promise<string> =>
  (await um<{ m: string }>(c, "select md5(pg_get_functiondef(to_regprocedure($1))) as m", [sig])).m;
/** Uma consulta de cada vez (várias `c.query` ao mesmo tempo no MESMO client dão aviso de deprecação no pg 8 e quebram no pg 9). */
async function md5Defs(c: PgClient): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const s of SIGS) out[s] = await md5Def(c, s);
  return out;
}
/** Troca literal (função de substituição: o texto novo tem `$$`, que `String.replace` leria como um `$`). */
const troca = (t: string, velho: string, novo: string): string => t.replace(velho, () => novo);

/** A migration deixa `lock_timeout` curto para a txn INTEIRA do teste: devolve o de 3 s da suíte. */
async function zera(c: PgClient): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL check_function_bodies = on");
}

/** O "antes" exato: SLM viva, 500000 desfeita. */
async function parteDoAntes(c: PgClient): Promise<void> {
  await voltaLacradoStatusSePreciso(c);
  await aplicaSlm(c);
}
async function aplica500(c: PgClient): Promise<void> {
  await parteDoAntes(c);
  try {
    await aplicarArquivo(c, MIG);
  } finally {
    await zera(c);
  }
}

const unica = (p: string) => `${p}-${Math.random().toString(36).slice(2, 10)}`;
/** Card da Loja Teste (SEM JWT: desde a 470000 só a RPC liga `lacrado` com JWT; aqui é preparação), num SAVEPOINT…RELEASE. */
async function novoCard(c: PgClient, colecao: string, status: string | null, lacrado: boolean, statusDev: string | null = null): Promise<{ id: string; nome: string }> {
  const nome = `ITEST LST ${Math.random().toString(36).slice(2, 8)}`;
  await c.query("SAVEPOINT lst_card");
  const r = await semJwt(c, () =>
    um<{ id: string }>(c, "insert into public.modelos (tenant_id, nome, colecao, status_planejamento, lacrado, status_desenvolvimento) values ($1, $2, $3, $4, $5, $6) returning id", [T, nome, colecao, status, lacrado, statusDev]),
  );
  await c.query("RELEASE SAVEPOINT lst_card");
  return { id: r.id, nome };
}

const STATUS_GRAVADOS: (string | null)[] = [null, "em_planejamento", "planejado", "aprovado", "reprovado", "em_revisao"];

async function exporta(c: PgClient, colecao: string, campos: string[]): Promise<any[]> {
  const j = (
    await um<{ j: any }>(c, "select public._exportar_produtos_core($1::uuid, $2, null, $3::text[], $4::text[], 500, 0) as j", [T, colecao, campos, ["1"]])
  ).j;
  return j.niveis["1"] as any[];
}

const CFG = (col: string) => ({
  v: 1,
  eixos: ["etapa_planejamento"],
  medidas: ["n_produtos"],
  filtros: { colecoes: [col], incluir_reprovados: true },
  periodo: { base: "mes_ano_card" },
  grafico: { tipo: "barras" },
  opcoes: { subtotais: false },
});
async function relatorio(c: PgClient, col: string): Promise<Record<string, { rotulo: string; n: number }>> {
  const r = (await um<{ j: any }>(c, "select public.relatorio_executar($1::jsonb) as j", [JSON.stringify(CFG(col))])).j;
  const folhas = (r.linhas as any[]).filter((l) => l.nivel === 0);
  return Object.fromEntries(folhas.map((l) => [l.chaves[0], { rotulo: l.rotulos[0], n: l.m.n_produtos }]));
}

describe.skipIf(!ehBancoLocal())("Lacrado como status no Exportar e no Relatório (500000) - banco", () => {
  it("1) registro: os 2 pares ANTES/DEPOIS de LACRADO_MD5 batem com o cabeçalho da migration e do _down; o ANTES é o DEPOIS da SLM", async () => {
    for (const s of SIGS) {
      expect(LACRADO_MD5[s].depois, `${s}: preencha o DEPOIS em lacrado-helpers`).toMatch(/^[0-9a-f]{32}$/);
      expect(LACRADO_MD5[s].antes).toMatch(/^[0-9a-f]{32}$/);
    }
    const mig = readFileSync(RAIZ + MIG, "utf8");
    const down = readFileSync(RAIZ + DOWN, "utf8");
    for (const s of SIGS) {
      expect(mig, `${s} ANTES na migration`).toContain(LACRADO_MD5[s].antes);
      expect(mig, `${s} DEPOIS na migration`).toContain(LACRADO_MD5[s].depois);
      expect(down, `${s} ANTES no _down`).toContain(LACRADO_MD5[s].antes);
      expect(down, `${s} DEPOIS no _down`).toContain(LACRADO_MD5[s].depois);
    }
    // o ANTES desta frente é exatamente o DEPOIS da SLM (a 500000 é construída POR CIMA dela)
    for (const s of SIGS) expect(LACRADO_MD5[s].antes, `${s}: ANTES = DEPOIS da SLM`).toBe(SLM_MD5[s].depois);
  });

  it("2) ida: os 2 md5 = DEPOIS, ACL/atributos iguais, 1 assinatura por nome, sem sobrecarga; as outras 3 funções da SLM intactas", async () => {
    await withTx(async (c) => {
      await parteDoAntes(c);
      const attrs = async () =>
        (
          await c.query(
            `select s as sig, coalesce(p.proacl::text, '') as acl, p.prosecdef, p.provolatile, p.proconfig, p.prolang, p.proowner::regrole::text as dono
               from unnest($1::text[]) s join pg_proc p on p.oid = to_regprocedure(s) order by 1`,
            [SIGS],
          )
        ).rows;
      const nAssin = async () =>
        (await um<{ n: number }>(c, "select count(*)::int as n from pg_proc where pronamespace = 'public'::regnamespace and proname in ('_exportar_produtos_core', '_relatorio_dim_sql')")).n;
      const outras = async () =>
        (
          await c.query(
            `select md5(pg_get_functiondef(p.oid)) as m from pg_proc p where pronamespace = 'public'::regnamespace
               and proname in ('salvar_card_planejamento', '_dashboard_colecao_core', '_dashboard_producao_core') order by proname`,
          )
        ).rows.map((r: any) => r.m);
      const a0 = await attrs();
      const n0 = await nAssin();
      const o0 = await outras();
      expect(await md5Defs(c)).toEqual(ANTES);
      await aplicarArquivo(c, MIG);
      await zera(c);
      expect(await md5Defs(c)).toEqual(DEPOIS);
      expect(await attrs()).toEqual(a0);
      expect(await nAssin()).toBe(n0);
      expect(await outras()).toEqual(o0);
      // invariante 9: sem EXECUTE para PUBLIC/anon/authenticated (service_role mantém)
      for (const s of SIGS) {
        const r = await um<{ pub: boolean; anon: boolean; auth: boolean; svc: boolean }>(
          c,
          `select exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where p.oid = to_regprocedure($1) and x.grantee = 0) as pub,
                  has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') as anon, has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') as auth,
                  has_function_privilege('service_role', to_regprocedure($1), 'EXECUTE') as svc`,
          [s],
        );
        expect(r, s).toEqual({ pub: false, anon: false, auth: false, svc: true });
      }
      expect(await lacradoViva(c, "500000")).toBe(true);
    });
  });

  it("3) troca EXATA: o texto vivo do ANTES com SÓ as trocas esperadas dá o md5 DEPOIS (a migration não muda mais nada)", async () => {
    await withTx(async (c) => {
      await parteDoAntes(c);
      const exp = (await um<{ d: string }>(c, "select pg_get_functiondef(to_regprocedure($1)) as d", [SIG_EXP])).d;
      const dim = (await um<{ d: string }>(c, "select pg_get_functiondef(to_regprocedure($1)) as d", [SIG_DIM])).d;
      for (const [nome, t, v] of [
        ["exportar", exp, EXP_VELHO],
        ["exportar meta", exp, META_VELHO],
        ["dim 1", dim, DIM_VELHO_1],
        ["dim 2", dim, DIM_VELHO_2],
      ] as const) expect(t.split(v).length - 1, `${nome}: o trecho de produção aparece UMA vez`).toBe(1);
      const md5u = async (t: string) => (await um<{ m: string }>(c, "select md5($1::text) as m", [t])).m;
      // md5(pg_get_functiondef) = md5 do texto completo; recompõe o texto esperado e compara pelo md5 do TEXTO (o `md5Def` é o mesmo cálculo)
      expect(await md5u(troca(troca(exp, EXP_VELHO, EXP_NOVO), META_VELHO, META_NOVO))).toBe(DEPOIS[SIG_EXP]);
      expect(await md5u(troca(troca(dim, DIM_VELHO_1, DIM_NOVO_1), DIM_VELHO_2, DIM_NOVO_2))).toBe(DEPOIS[SIG_DIM]);
    });
  });

  it("4) Exportar: card lacrado e NÃO reprovado = 'Lacrado' em qualquer status gravado; reprovado vence; coluna lacrado segue Sim/Não; sem lacre nada muda", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplica500(c);
      const col = unica("LST-EXP");
      const cards: { id: string; nome: string; st: string | null; lac: boolean }[] = [];
      for (const st of STATUS_GRAVADOS) for (const lac of [false, true]) cards.push({ ...(await novoCard(c, col, st, lac)), st, lac });
      const linhas = await exporta(c, col, ["nome", "status_planejamento", "lacrado"]);
      expect(linhas).toHaveLength(cards.length);
      for (const k of cards) {
        const l = linhas.find((x) => x.nome === k.nome);
        expect(l, `linha de ${k.st}/${k.lac}`).toBeTruthy();
        // espelho TS: lacrado não reprovado = Lacrado; senão o rótulo do status gravado (NULL = Em planejamento; desconhecido = initcap)
        expect(l.status_planejamento, `status ${k.st} lacrado=${k.lac}`).toBe(rotuloStatusExibido(k.st, k.lac, null));
        expect(l.lacrado, `coluna lacrado ${k.st}/${k.lac}`).toBe(k.lac ? "Sim" : "Não");
      }
      // pontos-chave, sem depender do espelho TS
      const rot = (st: string | null, lac: boolean) => linhas.find((x) => x.nome === cards.find((k) => k.st === st && k.lac === lac)!.nome).status_planejamento;
      expect(rot("aprovado", true)).toBe("Lacrado");
      expect(rot(null, true)).toBe("Lacrado");
      expect(rot("reprovado", true)).toBe("Reprovado");
      expect(rot("aprovado", false)).toBe("Aprovado");
      expect(rot(null, false)).toBe("Em planejamento");
      // nada gravado mudou: o status gravado do card lacrado segue o do banco
      const g = await um<{ s: string | null }>(c, "select status_planejamento as s from public.modelos where id = $1", [cards.find((k) => k.st === "aprovado" && k.lac)!.id]);
      expect(g.s).toBe("aprovado");
    });
  });

  it("5) Exportar (função pública, níveis 1 e 2): o produto lacrado mostra 'Lacrado' nos dois níveis; o status não lacrado do mesmo nível 2 não muda", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplica500(c);
      type Linha = Record<string, any>;
      const exp = async (campos: string[]) =>
        (await um<{ j: { niveis: Record<string, Linha[]> } }>(c, "select public.exportar_produtos(null, null, $1::text[], $2::text[], 500) as j", [campos, ["1", "2"]])).j;
      const base = await exp(["nome"]);
      const n1 = base.niveis["1"] ?? [];
      const cont = (arr: Linha[]) => arr.reduce((m, l) => m.set(l.nome, (m.get(l.nome) ?? 0) + 1), new Map<string, number>());
      const c1 = cont(n1);
      const c2 = cont(base.niveis["2"] ?? []);
      const cand = n1.filter((l) => l.nome && l._integracao_estado === "nao_integravel" && c1.get(l.nome) === 1 && (c2.get(l.nome) ?? 0) > 0).slice(0, 2);
      expect(cand.length, "a Loja Teste precisa de 2 produtos com cores para o teste").toBe(2);
      const [lacrado, comum] = cand;
      await semJwt(c, () => c.query("update public.modelos set status_planejamento = 'aprovado', lacrado = true where id = $1", [lacrado._modelo_id]));
      await semJwt(c, () => c.query("update public.modelos set status_planejamento = 'aprovado', lacrado = false where id = $1", [comum._modelo_id]));
      const r = await exp(["nome", "status_planejamento", "lacrado"]);
      for (const nivel of ["1", "2"]) {
        const dele = (r.niveis[nivel] ?? []).filter((l) => l.nome === lacrado.nome);
        const dou = (r.niveis[nivel] ?? []).filter((l) => l.nome === comum.nome);
        expect(dele.length, `nível ${nivel} do lacrado`).toBeGreaterThan(0);
        for (const l of dele) expect(l, `nível ${nivel} lacrado`).toMatchObject({ status_planejamento: "Lacrado", lacrado: "Sim" });
        for (const l of dou) expect(l, `nível ${nivel} comum`).toMatchObject({ status_planejamento: "Aprovado", lacrado: "Não" });
      }
    });
  });

  it("6) Relatório (eixo Etapa (Planejamento)): lacrado não reprovado agrupa em 'Lacrado' (chave crua lacrado); reprovado vence; os demais iguais a antes", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      expect((await um<{ ok: boolean }>(c, "select to_regprocedure('public.relatorio_executar(jsonb)') is not null as ok")).ok, "a cópia precisa do motor do Relatório").toBe(true);
      await aplica500(c);
      const col = unica("LST-REL");
      for (const st of STATUS_GRAVADOS) for (const lac of [false, true]) await novoCard(c, col, st, lac);
      const g = await relatorio(c, col);
      // 6 status × (sem lacre, lacrado) = 12 cards -> grupos: sem etapa(1), em_planejamento(1), planejado(1), aprovado(1), reprovado(2: com e sem lacre), em_revisao(1), lacrado(5)
      expect(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.n]))).toEqual({
        __sem__: 1,
        em_planejamento: 1,
        planejado: 1,
        aprovado: 1,
        reprovado: 2,
        em_revisao: 1,
        lacrado: 5,
      });
      expect(g.lacrado.rotulo).toBe("Lacrado");
      expect(g.aprovado.rotulo).toBe("Aprovado");
      expect(g.reprovado.rotulo).toBe("Reprovado");
      expect(g.planejado.rotulo).toBe("Em desenvolvimento");
      expect(JSON.stringify(g)).not.toMatch(/Planejado/);
    });
  });

  it("7) anti-drift SQL × TS: os 5 status exibidos de STATUS_EXIBIDO == o que o Exportar e o Relatório mostram (rótulo e chave crua)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplica500(c);
      const col = unica("LST-DRIFT");
      const nomes: Record<string, string> = {};
      for (const s of STATUS_EXIBIDO) {
        // "lacrado" não é gravável em status_planejamento: nasce de lacrado = true (com um status qualquer não reprovado)
        const card = s.value === "lacrado" ? await novoCard(c, col, "aprovado", true) : await novoCard(c, col, s.value, false);
        nomes[s.value] = card.nome;
      }
      const linhas = await exporta(c, col, ["nome", "status_planejamento"]);
      const rel = await relatorio(c, col);
      for (const s of STATUS_EXIBIDO) {
        expect(linhas.find((x) => x.nome === nomes[s.value])?.status_planejamento, `Exportar ${s.value}`).toBe(s.label);
        expect(rel[s.value]?.rotulo, `Relatório ${s.value}`).toBe(s.label);
        expect(rel[s.value]?.n, `Relatório ${s.value}: 1 card`).toBe(1);
      }
      // e o que o TS calcula para o par (status gravado, lacrado) é o mesmo rótulo
      expect(rotuloStatusExibido("aprovado", true, null)).toBe("Lacrado");
      expect(rotuloStatusExibido("reprovado", true, null)).toBe(rotuloStatusPlanejamento("reprovado"));
    });
  });

  it("7b) 'reprovado vence' pelas DUAS colunas: lacrado + reprovado SÓ no kanban (status_desenvolvimento) = 'Reprovado' no Exportar e no Relatório; sem lacre o rótulo não muda; SQL × TS; também como authenticated", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplica500(c);
      const col = unica("LST-KB");
      // (status do kanban, status gravado do Planejamento, lacrado) -> rótulo e chave crua esperados (literais, sem depender do espelho TS)
      const casos = [
        { id: "A", sd: "reprovado", sp: "aprovado", lac: true, rotulo: "Reprovado", chave: "reprovado" }, // o caso do achado M2: reprovado só no kanban
        { id: "B", sd: "reprovado", sp: "aprovado", lac: false, rotulo: "Aprovado", chave: "aprovado" }, // sem lacre o rótulo NÃO muda (só o lacre ganha a regra nova)
        { id: "C", sd: null, sp: "reprovado", lac: true, rotulo: "Reprovado", chave: "reprovado" }, // reprovado só no Planejamento (já valia)
        { id: "D", sd: "aprovado", sp: "aprovado", lac: true, rotulo: "Lacrado", chave: "lacrado" },
        { id: "E", sd: null, sp: "planejado", lac: true, rotulo: "Lacrado", chave: "lacrado" },
        { id: "F", sd: "reprovado", sp: null, lac: true, rotulo: "Reprovado", chave: "reprovado" }, // status do Planejamento vazio
      ];
      const cards: Record<string, { id: string; nome: string }> = {};
      for (const k of casos) cards[k.id] = await novoCard(c, col, k.sp, k.lac, k.sd);
      const confere = (linhas: any[], rel: Record<string, { rotulo: string; n: number }>, onde: string) => {
        for (const k of casos) {
          const l = linhas.find((x) => x.nome === cards[k.id].nome);
          expect(l?.status_planejamento, `${onde}: Exportar caso ${k.id}`).toBe(k.rotulo);
          // espelho TS (passa a 3ª coluna): o mesmo rótulo que o SQL
          expect(rotuloStatusExibido(k.sp, k.lac, k.sd), `${onde}: TS caso ${k.id}`).toBe(k.rotulo);
        }
        // Relatório: a chave crua de cada caso (A, C, F = reprovado; B = aprovado; D, E = lacrado) e nenhum grupo a mais
        const esperado: Record<string, number> = {};
        for (const k of casos) esperado[k.chave] = (esperado[k.chave] ?? 0) + 1;
        expect(Object.fromEntries(Object.entries(rel).map(([ch, v]) => [ch, v.n])), `${onde}: Relatório por chave crua`).toEqual(esperado);
        expect(esperado).toEqual({ reprovado: 3, aprovado: 1, lacrado: 2 });
        expect(rel.reprovado.rotulo).toBe("Reprovado");
        expect(rel.lacrado.rotulo).toBe("Lacrado");
        expect(rel.aprovado.rotulo).toBe("Aprovado");
      };
      confere(await exporta(c, col, ["nome", "status_planejamento", "lacrado"]), await relatorio(c, col), "dono");
      // nada gravado mudou: o card A segue 'aprovado' + lacrado + kanban 'reprovado'
      expect(await um(c, "select status_planejamento as sp, lacrado as l, status_desenvolvimento as sd from public.modelos where id = $1", [cards.A.id])).toEqual({ sp: "aprovado", l: true, sd: "reprovado" });
      // o helper _modelo_eh_reprovado só é chamável por função DEFINER (EXECUTE revogado de authenticated): as duas funções do servidor têm de funcionar COMO authenticated
      await c.query("SET LOCAL ROLE authenticated");
      try {
        const j = (await um<{ j: { niveis: Record<string, any[]> } }>(c, "select public.exportar_produtos($1, null, $2::text[], $3::text[], 500) as j", [col, ["nome", "status_planejamento", "lacrado"], ["1"]])).j;
        confere(j.niveis["1"], await relatorio(c, col), "authenticated");
      } finally {
        await c.query("RESET ROLE");
      }
    });
  });

  it("7c) meta da linha do Exportar: o produto FECHADO leva `_lacrado: true` na linha com OU sem a coluna Lacrado escolhida; o aberto NAO ganha a chave (saida igual a de hoje); a chave nao vira coluna (`colunas` da resposta)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplica500(c);
      const col = unica("LST-META");
      const fechado = await novoCard(c, col, "aprovado", true);
      const aberto = await novoCard(c, col, "aprovado", false);
      const reprovado = await novoCard(c, col, "aprovado", true, "reprovado"); // fechado e reprovado so no kanban: o rotulo e Reprovado, mas o produto SEGUE fechado
      for (const campos of [["nome"], ["nome", "status_planejamento"], ["nome", "lacrado"], ["nome", "status_planejamento", "lacrado"]]) {
        const j = (await um<{ j: { colunas: string[]; niveis: Record<string, any[]> } }>(c, "select public._exportar_produtos_core($1::uuid, $2, null, $3::text[], $4::text[], 500, 0) as j", [T, col, campos, ["1"]])).j;
        const por = (nome: string) => j.niveis["1"].find((x) => x.nome === nome);
        expect(por(fechado.nome)._lacrado, `fechado, colunas ${campos}`).toBe(true);
        expect(por(reprovado.nome)._lacrado, `fechado+reprovado, colunas ${campos}`).toBe(true);
        expect(Object.prototype.hasOwnProperty.call(por(aberto.nome), "_lacrado"), `aberto, colunas ${campos}`).toBe(false);
        // o meta nao e coluna: nem na lista de colunas da resposta (que o Excel/CSV usa) nem pedida por engano
        expect(j.colunas.filter((k) => k.startsWith("_"))).toEqual([]);
        expect(j.colunas).toEqual(campos);
        // a linha do aberto tem exatamente as MESMAS chaves de antes (as colunas + o meta que ja existia)
        expect(Object.keys(por(aberto.nome)).sort()).toEqual([...campos, "_modelo_id", "_rev", "_origem", "_integracao_estado", "_keywords_proprio"].sort());
      }
      // a funcao publica (como authenticated) devolve o mesmo
      await c.query("SET LOCAL ROLE authenticated");
      try {
        const j = (await um<{ j: { niveis: Record<string, any[]> } }>(c, "select public.exportar_produtos($1, null, $2::text[], $3::text[], 500) as j", [col, ["nome"], ["1"]])).j;
        expect(j.niveis["1"].find((x) => x.nome === fechado.nome)._lacrado).toBe(true);
        expect("_lacrado" in j.niveis["1"].find((x) => x.nome === aberto.nome)).toBe(false);
      } finally {
        await c.query("RESET ROLE");
      }
    });
  });

  it("8) ida idempotente: aplicar 2× sem erro e md5 iguais", async () => {
    await withTx(async (c) => {
      await aplica500(c);
      const m1 = await md5Defs(c);
      await aplicarArquivo(c, MIG);
      await zera(c);
      expect(m1).toEqual(DEPOIS);
      expect(await md5Defs(c)).toEqual(m1);
    });
  });

  it("9) guarda: texto desconhecido de _relatorio_dim_sql => a ida recusa (lacrado500_dep) e NADA muda (nem a outra função)", async () => {
    await withTx(async (c) => {
      await parteDoAntes(c);
      const def = (await um<{ d: string }>(c, "select pg_get_functiondef(to_regprocedure($1)) as d", [SIG_DIM])).d;
      expect(def).toContain("AS $function$\n");
      await c.query("SAVEPOINT lst_tamper");
      await c.query(def.replace("AS $function$\n", "AS $function$\n  -- ITEST: 1 linha de comentario a mais\n"));
      const adulterado = await md5Def(c, SIG_DIM);
      expect(adulterado).not.toBe(ANTES[SIG_DIM]);
      const e = await recusa(c, () => aplicarArquivo(c, MIG));
      await zera(c);
      expect(e, "a ida devia recusar").not.toBeNull();
      expect(e!.code).toBe("P0001");
      expect(e!.message).toMatch(/lacrado500_dep: public\._relatorio_dim_sql/);
      expect(await md5Def(c, SIG_EXP)).toBe(ANTES[SIG_EXP]); // a outra função NÃO foi trocada
      expect(await md5Def(c, SIG_DIM)).toBe(adulterado);
      await c.query("ROLLBACK TO SAVEPOINT lst_tamper");
      await c.query("RELEASE SAVEPOINT lst_tamper");
      expect(await md5Def(c, SIG_DIM)).toBe(ANTES[SIG_DIM]);
    });
  });

  it("10) _down: devolve os 2 ANTES; lacrado e status gravados FICAM; 2ª vez = no-op; texto desconhecido = recusa lacrado500_down", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await aplica500(c);
      const col = unica("LST-DOWN");
      const k = await novoCard(c, col, "aprovado", true);
      await aplicarArquivo(c, DOWN);
      await zera(c);
      expect(await md5Defs(c)).toEqual(ANTES);
      expect(await lacradoViva(c, "500000")).toBe(false);
      const g = await um<{ s: string; l: boolean }>(c, "select status_planejamento as s, lacrado as l from public.modelos where id = $1", [k.id]);
      expect(g).toEqual({ s: "aprovado", l: true });
      // sem a ida, o card lacrado volta a mostrar o status gravado
      expect((await exporta(c, col, ["nome", "status_planejamento", "lacrado"])).find((x) => x.nome === k.nome)).toMatchObject({ status_planejamento: "Aprovado", lacrado: "Sim" });
      await aplicarArquivo(c, DOWN); // no-op
      await zera(c);
      expect(await md5Defs(c)).toEqual(ANTES);
      // texto desconhecido (outra frente mexeu): recusa e nada muda
      await aplica500(c);
      const def = (await um<{ d: string }>(c, "select pg_get_functiondef(to_regprocedure($1)) as d", [SIG_EXP])).d;
      await c.query("SAVEPOINT lst_tamper_down");
      await c.query(def.replace("AS $function$\n", "AS $function$\n  -- ITEST\n"));
      const e = await recusa(c, () => aplicarArquivo(c, DOWN));
      await zera(c);
      expect(e).not.toBeNull();
      expect(e!.code).toBe("P0001");
      expect(e!.message).toMatch(/lacrado500_down: public\._exportar_produtos_core/);
      expect(await md5Def(c, SIG_DIM)).toBe(DEPOIS[SIG_DIM]); // a outra função segue no DEPOIS
      await c.query("ROLLBACK TO SAVEPOINT lst_tamper_down");
      await c.query("RELEASE SAVEPOINT lst_tamper_down");
    });
  });

  it("11) LIFO com a SLM: com a 500000 viva o _down da SLM RECUSA (P0001, nada muda); voltaSlmSePreciso desfaz a 500000 antes e a SLM volta ao ANTES dela", async () => {
    await withTx(async (c) => {
      await aplica500(c);
      expect(await slmViva(c)).toBe(true);
      const e = await recusa(c, () => aplicarArquivo(c, SLM_DOWN));
      await zera(c);
      expect(e, "o _down da SLM devia recusar com a 500000 viva").not.toBeNull();
      expect(e!.code).toBe("P0001");
      expect(e!.message).toMatch(/slm_down/);
      expect(await md5Defs(c)).toEqual(DEPOIS); // nada mudou
      await voltaSlmSePreciso(c); // desfaz a 500000 e depois a SLM
      expect(await slmViva(c)).toBe(false);
      expect(await lacradoViva(c, "500000")).toBe(false);
    });
  });

  it("12) travas da ida: só catálogo — nenhuma trava forte em tabela de public e nada em auth/storage/realtime (diferença de pg_locks)", async () => {
    await withTx(async (c) => {
      await parteDoAntes(c);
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
      try {
        const antes = new Set((await travas()).map(chave));
        await aplicarArquivo(c, MIG);
        novas = (await travas()).filter((t) => !antes.has(chave(t)));
      } finally {
        await b.end();
        await zera(c);
      }
      expect(novas.filter((t) => /^(auth|storage|realtime|supabase_functions|graphql|vault)$/.test(t.nsp ?? ""))).toEqual([]);
      const fortes = novas.filter((t) => t.nsp === "public" && /^(AccessExclusiveLock|ExclusiveLock|ShareRowExclusiveLock|ShareLock|ShareUpdateExclusiveLock)$/.test(t.mode));
      expect(fortes, "a 500000 só troca 2 funções: nenhuma trava forte em tabela de public").toEqual([]);
    });
  });
});
