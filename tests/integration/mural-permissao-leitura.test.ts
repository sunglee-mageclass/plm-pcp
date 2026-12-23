// MURAL em Estilo & Engenharia, permissao PROPRIA (BANCO, Tarefa 3) — migration 20261231992000_mural_permissao_propria, a parte da LEITURA (plano docs/superpowers/plans/2026-12-23-mural-permissoes.md).
// As 6 policies `<tabela>_sel` das tabelas do Mural passam a exigir, alem da loja, o VER da pagina `criacao_mural`: quem nao ve o Mural le 0 linhas das 6 tabelas e nao recebe nada ao vivo.
// A policy continua UNICA e PERMISSIVA (nada de RESTRICTIVE: a leitura do Realtime roda sem contexto de loja) e continua sem policy de escrita: quem escreve sao as RPCs DEFINER e os gatilhos DEFINER,
// que NAO sao afetados (o dono da funcao le sem RLS). Este arquivo prova: as 6 policies, o gatilho do pedido velho, o "1 pendente por card", a Auditoria (que le `audit_log`, nao as 6 tabelas) e a publicacao Realtime.
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); a migration entra DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i): a copia NAO a recebe de forma permanente.
// As pessoas sao criadas aqui (role `user`, sem papel, linhas EXATAS de `user_permissions`: o `concedeMural` so SOBE permissao e aqui precisamos de perfis com menos).
// Toda leitura "como pessoa" passa por `chama` (papel `authenticated` + JWT): `c.query` direto e o dono do banco e ignora a RLS (passaria sempre). Contagens SEMPRE pelos ids da cena.
// ATENCAO: a ida (ALTER POLICY) pega AccessExclusive nas 6 tabelas do Mural e nas 23 de auth/storage/realtime ate o ROLLBACK de cada caso: um 55P03/40P01 ocasional aqui e disputa de trava com a previa
// aberta (5190), nao erro de logica; rode de novo.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, comoUsuario, semUsuario, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { MURAL_ARQ, aplicaMural, muralViva, semeiaMural, chama, erro, sucesso, CHAVES_MURAL, CHAVE_APROVAR_ANTIGA, type CenaMural } from "./mural-helpers";
import { criaAdesivo, salvaRef, salvaApar, jDe } from "./mural-adesivos-helpers";
import { UID, criaUsuario, zeraTravas } from "./audg-helpers";

const RODA = hasDb && ehBancoLocal();
const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;
const C = CHAVES_MURAL;
const M = MURAL_ARQ["992000"];

/** As 6 tabelas do Mural, a coluna que prende cada uma a colecao da cena (nunca `count(*)` da tabela inteira: a copia pode ter dados reais) e o nome da policy. */
const TABELAS = ["mural_vagas", "mural_adesivos", "mural_referencias", "mural_referencias_arranjo", "mural_aparencia", "mural_pedidos_troca"] as const;
type Tabela = (typeof TABELAS)[number];
const ONDE: Record<Tabela, string> = {
  mural_vagas: "colecao_id = $1",
  mural_adesivos: "colecao_id = $1",
  mural_referencias: "colecao_id = $1",
  mural_referencias_arranjo: "colecao_id = $1",
  mural_aparencia: "colecao_id = $1",
  mural_pedidos_troca: "de_colecao_id = $1",
};
/** O `qual` do 68o e o do 69o, como `pg_policies` mostra (com `public.` tirado: o texto muda com o search_path de quem pergunta). */
const QUAL_ANTES = "(tenant_id = get_user_tenant_id())";
const QUAL_DEPOIS = "((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view('criacao_mural'::text) AS user_can_view))";
const norm = (q: string | null): string => (q ?? "").replace(/public\./g, "");

/** Os 14 wrappers da Tarefa 2 (so os md5 de DEPOIS: esta tarefa nao mexe neles; o snapshot prova que uma recusa nao muda nada). */
const WRAPPERS = [
  "mural_cancelar_troca(uuid)", "mural_confirmar_resultado_troca(uuid)", "mural_criar_vaga(uuid,uuid,text,text,uuid,text)", "mural_decidir_troca(uuid,boolean,text)", "mural_excluir_adesivo(uuid)",
  "mural_excluir_vaga(uuid)", "mural_limpar_aparencia(uuid,uuid,text,integer)", "mural_pedir_troca(uuid,uuid,uuid,text,text)", "mural_redimensionar_adesivo(uuid,numeric,numeric,integer)",
  "mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)", "mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)", "mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)",
  "mural_vaga_concluir(uuid,uuid)", "mural_vaga_virar_card(uuid,uuid)",
].map((s) => `public.${s}`);

// ───────────────────────────────────────────── as pessoas (linhas EXATAS de user_permissions) ─────────────────────────────────────────────
const PESSOA = {
  soVer: "0b0b0b0b-0000-4000-8000-000000943001",
  soMover: "0b0b0b0b-0000-4000-8000-000000943002",
  soPlanejamento: "0b0b0b0b-0000-4000-8000-000000943003",
  opcaoSemVer: "0b0b0b0b-0000-4000-8000-000000943004",
  porPapel: "0b0b0b0b-0000-4000-8000-000000943005",
  porPapelSemVer: "0b0b0b0b-0000-4000-8000-000000943006",
} as const;
type Pessoa = keyof typeof PESSOA;
type Linha = readonly [pagina: string, ver: boolean, editar: boolean];
const LINHAS: Record<Pessoa, Linha[]> = {
  soVer: [[C.pagina, true, false]],
  soMover: [[C.pagina, true, false], [C.mover, true, true]],
  // edita o Planejamento (e carrega a chave ANTIGA de aprovar, que nao vale mais), mas NAO tem nada do Mural
  soPlanejamento: [["criacao_planejamento", true, true], [CHAVE_APROVAR_ANTIGA, true, true]],
  // a opcao de mover SEM o Ver da pagina do Mural
  opcaoSemVer: [[C.mover, true, true]],
  porPapel: [], // o papel traz `criacao_mural` (ver) + `mover_lancamento`
  porPapelSemVer: [], // o papel traz SO `mover_lancamento`
};
type K = CenaMural & Record<Pessoa, string> & { superAdmin: string };

type Seed = { vaga: string; adesivo: string; referencia: string; arranjo: string; aparencia: string; pedido: string; refRev: number };

/** Um card interno novo, na colecao PV, subcolecao A, lancamento 1, sem pedido nenhum. */
async function novoCard(c: Client, k: K): Promise<string> {
  return semJwt(c, async () => {
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao, subcolecao, semana, data_lancamento) VALUES ($1, $2, 'interno', $3, 1, 'A', '1', '2027-02-18') RETURNING id`,
        [T, `Leitura card ${randomUUID()}`, k.colecao],
      )
    ).id;
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
    return id;
  });
}
/** Pede a troca do `card` para a subcolecao B, lancamento 2, como `user`. */
const pedirDe = (c: Client, user: string, k: K, card: string, motivo = "motivo do teste") =>
  chama(c, user, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS id`, [card, k.colecao, k.subB, "2", motivo]);

/** Cada caso: txn nova, a 992000 viva NESTA txn (a copia nao a tem), a cena, as pessoas e UMA linha em cada uma das 6 tabelas (feitas pelo admin, pelas RPCs). */
async function cena(fn: (c: Client, k: K, s: Seed) => Promise<void>): Promise<void> {
  await withTx(async (c) => {
    await aplicaMural(c);
    expect(await muralViva(c, "992000")).toBe(true);
    const k0 = await semeiaMural(c);
    await semJwt(c, async () => {
      for (const [nome, uid] of Object.entries(PESSOA)) {
        await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
        await c.query(
          `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
           ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome, papel_id = NULL`,
          [uid, T, `${uid}@teste`, `Leitura ${nome}`],
        );
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
        await c.query(`DELETE FROM public.user_roles WHERE user_id = $1 AND role IN ('tenant_admin','super_admin')`, [uid]);
        for (const [pagina, ver, editar] of LINHAS[nome as Pessoa]) {
          await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, $4, $5)`, [uid, T, pagina, ver, editar]);
        }
      }
      const papel = (await um<{ id: string }>(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `Leitura papel ${randomUUID().slice(0, 8)}`])).id;
      for (const [pagina, ver, editar] of [[C.pagina, true, false], [C.mover, true, true]] as const) {
        await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, $4, $5)`, [papel, T, pagina, ver, editar]);
      }
      await c.query(`UPDATE public.users SET papel_id = $2 WHERE id = $1`, [PESSOA.porPapel, papel]);
      const papelSoOpcao = (await um<{ id: string }>(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `Leitura papel so opcao ${randomUUID().slice(0, 8)}`])).id;
      await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [papelSoOpcao, T, C.mover]);
      await c.query(`UPDATE public.users SET papel_id = $2 WHERE id = $1`, [PESSOA.porPapelSemVer, papelSoOpcao]);
      // o super admin da copia, fixo na Loja Teste (o `comoUsuario` faz o mesmo para os testes dele)
      await c.query(`UPDATE public.users SET tenant_id = $1 WHERE id = $2`, [T, USER_TESTE]);
      await c.query(`UPDATE public.modelos SET subcolecao = 'A', semana = '1', data_lancamento = '2027-02-18' WHERE id = ANY($1::uuid[])`, [[k0.card, k0.cardV2]]);
    });
    const k: K = { ...k0, ...PESSOA, superAdmin: USER_TESTE };
    // a cena: 1 vaga, 1 adesivo, 1 foto (+ o arranjo dela), 1 aparencia e 1 pedido pendente, todos do admin
    const vaga = sucesso<string>(await chama(c, k.admin, `SELECT public.mural_criar_vaga($1::uuid,$2::uuid,$3::text,$4::text,$5::uuid,NULL) AS id`, [k.colecao, k.subA, "3", "novidade", k.artigo]));
    const adesivo = (await criaAdesivo(c, k.admin, k, { texto: "leitura", x: 10, y: 10 })).id;
    const m1 = `${T}/mural/${k.colecao}/leitura.jpg`;
    const ref = jDe<{ rev: number }>(await salvaRef(c, k.admin, k, { ordem: [m1], adicionar: [m1] }));
    jDe(await salvaApar(c, k.admin, k, { alvo: "painel", rev: 0 }));
    const pedido = sucesso<string>(await pedirDe(c, k.admin, k, k.card));
    const um1 = async (t: Tabela) => (await um<{ id: string }>(c, `SELECT id FROM public.${t} WHERE ${ONDE[t]} ORDER BY id LIMIT 1`, [k.colecao])).id;
    await fn(c, k, { vaga, adesivo, pedido, refRev: ref.rev, referencia: await um1("mural_referencias"), arranjo: await um1("mural_referencias_arranjo"), aparencia: await um1("mural_aparencia") });
  });
}

/** Quantas linhas da cena `user` le na tabela `t` (como authenticated com o JWT dele: a RLS vale). */
const le = async (c: Client, user: string, t: Tabela, k: K): Promise<number> =>
  sucesso<number>(await chama(c, user, `SELECT count(*)::int AS n FROM public.${t} WHERE ${ONDE[t]}`, [k.colecao]));
/** O mesmo, como DONO do banco (ignora a RLS): prova que o zero de quem nao ve nao e "tabela vazia". */
const donoLe = async (c: Client, t: Tabela, k: K): Promise<number> => (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.${t} WHERE ${ONDE[t]}`, [k.colecao])).n;
const veMural = async (c: Client, user: string): Promise<boolean> => sucesso<boolean>(await chama(c, user, `SELECT public.user_can_view('criacao_mural') AS v`));
/** Tenta aplicar o arquivo na txn e devolve o erro (ou null); `aplicarArquivo` protege a txn com savepoint e `zeraTravas` devolve os `SET LOCAL` da migration. */
async function tenta(c: Client, arq: string): Promise<{ code: string; message: string } | null> {
  let e: any = null;
  try {
    await aplicarArquivo(c, arq);
  } catch (x) {
    e = x;
  }
  await zeraTravas(c);
  return e ? { code: e.code, message: String(e.message) } : null;
}
/** O retrato das 6 policies (nome, comando, permissiva, papeis, `qual`, `with_check`, oid) e dos 14 wrappers (md5): tudo que a migration pode mudar. */
async function retrato(c: Client): Promise<{ policies: any[]; wrappers: Record<string, string | null> }> {
  const policies = (
    await c.query(
      `SELECT p.tablename, p.policyname, p.cmd, p.permissive, p.roles::text AS roles, p.qual, p.with_check, po.oid::text AS oid
         FROM pg_policies p JOIN pg_policy po ON po.polname = p.policyname AND po.polrelid = (quote_ident(p.schemaname) || '.' || quote_ident(p.tablename))::regclass
        WHERE p.schemaname = 'public' AND p.tablename = ANY($1::text[]) ORDER BY p.tablename, p.policyname`,
      [[...TABELAS]],
    )
  ).rows.map((r) => ({ ...r, qual: norm(r.qual) }));
  const wrappers: Record<string, string | null> = {};
  for (const s of WRAPPERS) wrappers[s] = (await um<{ m: string | null }>(c, `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m`, [s])).m;
  return { policies, wrappers };
}
/** O nome da tabela com o esquema (o que `has_table_privilege`, `regclass` e o canal de Realtime pedem). */
const tabelaDe = (t: Tabela) => `public.${t}`;

// ───────────────────────────────────────────── a migration (texto) ─────────────────────────────────────────────
describe("Mural (banco): leitura exige o Ver do Mural — o texto da migration", () => {
  const sql = readFileSync(RAIZ + M.mig, "utf8");
  const semComentario = sql.replace(/--[^\n]*/g, "");

  it("as 6 policies mudam por ALTER POLICY (nunca DROP+CREATE: a 970000 e os testes as procuram pelo nome), sem `TO`, sem RESTRICTIVE e sem policy de escrita", () => {
    expect(semComentario).not.toMatch(/\b(CREATE|DROP)\s+POLICY\b/i);
    expect(semComentario).not.toMatch(/\bRESTRICTIVE\b/i);
    expect(semComentario).not.toMatch(/\bALTER\s+POLICY\b[^;]*\bTO\b/);
    expect(semComentario).not.toMatch(/\bFOR\s+(INSERT|UPDATE|DELETE|ALL)\b/i);
    expect(semComentario).toMatch(/\bALTER POLICY\b/);
    for (const t of TABELAS) expect(semComentario, t).toContain(`'${t}'`);
    // a expressao nova, no texto exato do plano: loja E o Ver do Mural, numa unica policy permissiva
    expect(semComentario).toContain("USING (tenant_id = get_user_tenant_id() AND (SELECT public.user_can_view(''criacao_mural'')))");
  });

  it("as policies sao o ULTIMO comando antes do COMMIT (o gancho do Supabase prende auth/storage/realtime ate o COMMIT) e o cabecalho declara as travas e a hora calma", () => {
    const corpo = semComentario.trimEnd();
    expect(corpo.endsWith("COMMIT;")).toBe(true);
    const antesDoCommit = corpo.slice(0, corpo.lastIndexOf("COMMIT;")).trimEnd();
    const ultimoBloco = antesDoCommit.slice(antesDoCommit.lastIndexOf("DO $"));
    expect(ultimoBloco).toMatch(/^DO \$pol\$/);
    expect(ultimoBloco).toContain("ALTER POLICY");
    expect(antesDoCommit.endsWith("$pol$;")).toBe(true);
    // nenhum outro bloco DO nem funcao depois do primeiro ALTER POLICY
    expect(corpo.slice(corpo.indexOf("ALTER POLICY"))).not.toMatch(/\bCREATE OR REPLACE FUNCTION\b/);
    expect(sql).toContain("HORARIO CALMO");
    expect(sql).toContain("55P03");
    expect(sql).toMatch(/23 tabelas de auth\/storage\/realtime/);
  });

  it("a guarda recusa policy de outro texto, policy a mais e policy ausente, ANTES de mexer em qualquer funcao; a pos-condicao confere as 6", () => {
    const guarda = sql.slice(sql.indexOf("DO $guarda$"), sql.indexOf("$guarda$;"));
    expect(guarda).toContain("pg_policies");
    expect(guarda).toMatch(/mural_perm: policy/);
    const pol = sql.slice(sql.indexOf("DO $pol$"));
    expect(pol).toContain("mural_perm_pos: policy");
    expect(pol).toMatch(/criacao_mural/);
    // a ordem do arquivo: guarda, funcoes, pos das funcoes, e so no fim as policies
    expect(sql.indexOf("DO $guarda$")).toBeLessThan(sql.indexOf("CREATE OR REPLACE FUNCTION public.mural_cancelar_troca"));
    expect(sql.indexOf("DO $pos$")).toBeLessThan(sql.indexOf("DO $pol$"));
  });
});

// ───────────────────────────────────────────── as 6 policies ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): leitura exige o Ver do Mural — as 6 policies", () => {
  it("cada tabela fica com UMA policy `<tabela>_sel`, SELECT, permissiva, com o Ver do Mural no `qual`; o OID NAO muda (ALTER, nao DROP+CREATE); nenhuma policy de escrita", async () => {
    await withTx(async (c) => {
      await aplicaMural(c, "991000");
      const antes = await retrato(c);
      await aplicaMural(c);
      expect(await muralViva(c, "992000")).toBe(true);
      const depois = await retrato(c);
      expect(depois.policies).toHaveLength(6);
      for (const t of TABELAS) {
        const p = depois.policies.filter((x) => x.tablename === t);
        expect(p, t).toHaveLength(1);
        expect(p[0], t).toMatchObject({ policyname: `${t}_sel`, cmd: "SELECT", permissive: "PERMISSIVE", roles: "{public}", with_check: null });
        expect(p[0].qual, t).toBe(QUAL_DEPOIS);
        expect(p[0].qual, t).toContain("criacao_mural");
        // o mesmo OID do 68o (se a copia ja tinha a 992000, antes e depois sao iguais do mesmo jeito)
        const a = antes.policies.filter((x) => x.tablename === t);
        expect(a, t).toHaveLength(1);
        expect(a[0].oid, t).toBe(p[0].oid);
        expect(a[0].policyname, t).toBe(`${t}_sel`);
      }
      // se a copia esta no 68o, o ANTES era so a loja
      if (!antes.policies.some((x) => x.qual === QUAL_DEPOIS)) for (const p of antes.policies) expect(p.qual).toBe(QUAL_ANTES);
    });
  });

  it("authenticated so tem SELECT nas 6; anon nada; RLS ligada (sem FORCE: o dono das funcoes DEFINER le sem RLS); nenhuma policy de INSERT/UPDATE/DELETE", async () => {
    await withTx(async (c) => {
      await aplicaMural(c);
      for (const t of TABELAS) {
        const r = await um(
          c,
          `SELECT has_table_privilege('authenticated', $1, 'SELECT') AS a_sel,
                  has_table_privilege('authenticated', $1, 'INSERT') OR has_table_privilege('authenticated', $1, 'UPDATE') OR has_table_privilege('authenticated', $1, 'DELETE')
                    OR has_table_privilege('authenticated', $1, 'TRUNCATE') OR has_table_privilege('authenticated', $1, 'REFERENCES') OR has_table_privilege('authenticated', $1, 'TRIGGER') AS a_escreve,
                  has_table_privilege('anon', $1, 'SELECT') OR has_table_privilege('anon', $1, 'INSERT') OR has_table_privilege('anon', $1, 'UPDATE') OR has_table_privilege('anon', $1, 'DELETE') AS anon_algo,
                  c.relrowsecurity AS rls, c.relforcerowsecurity AS forca,
                  (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = $2 AND p.cmd <> 'SELECT') AS pol_escrita,
                  (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = $2 AND p.permissive <> 'PERMISSIVE') AS pol_restritiva
             FROM pg_class c WHERE c.oid = $1::regclass`,
          [tabelaDe(t), t],
        );
        expect(r, t).toEqual({ a_sel: true, a_escreve: false, anon_algo: false, rls: true, forca: false, pol_escrita: 0, pol_restritiva: 0 });
      }
    });
  });

  it("quem ve o Mural le as 6 tabelas (1 linha em cada); quem nao ve le 0 — e o dono do banco ve a linha, entao o 0 nao e tabela vazia", async () => {
    await cena(async (c, k) => {
      for (const t of TABELAS) expect(await donoLe(c, t, k), `dono ${t}`).toBe(1);
      const COM_VER: Record<string, string> = { soVer: k.soVer, soMover: k.soMover, porPapel: k.porPapel, leitor: k.leitor, editor: k.editor, semPlano: k.semPlano, admin: k.admin, superAdmin: k.superAdmin };
      const SEM_VER: Record<string, string> = { soPlanejamento: k.soPlanejamento, opcaoSemVer: k.opcaoSemVer, porPapelSemVer: k.porPapelSemVer };
      for (const [nome, uid] of Object.entries(COM_VER)) {
        expect(await veMural(c, uid), `${nome} ve o Mural`).toBe(true);
        for (const t of TABELAS) expect(await le(c, uid, t, k), `${nome} le ${t}`).toBe(1);
      }
      for (const [nome, uid] of Object.entries(SEM_VER)) {
        expect(await veMural(c, uid), `${nome} ve o Mural`).toBe(false);
        for (const t of TABELAS) expect(await le(c, uid, t, k), `${nome} le ${t}`).toBe(0);
      }
    });
  });

  it("outra loja: quem ve o Mural LA (Ver + Editar na loja dele) le 0 linhas desta loja", async () => {
    await cena(async (c, k) => {
      expect(await veMural(c, k.outraLoja), "outraLoja ve o Mural na loja dele").toBe(true);
      for (const t of TABELAS) {
        expect(await donoLe(c, t, k), `dono ${t}`).toBe(1);
        expect(await le(c, k.outraLoja, t, k), `outraLoja le ${t}`).toBe(0);
        expect(sucesso<number>(await chama(c, k.outraLoja, `SELECT count(*)::int AS n FROM public.${t} WHERE tenant_id = $1`, [T])), `outraLoja le ${t} pelo tenant`).toBe(0);
      }
    });
  });

  it("tirar o Ver fecha a leitura na hora (a linha PROPRIA vence o papel que da o Ver); devolver o Ver reabre", async () => {
    await cena(async (c, k) => {
      for (const t of TABELAS) expect(await le(c, k.porPapel, t, k), `porPapel ${t}`).toBe(1);
      await semJwt(c, () => c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, false, false)`, [k.porPapel, T, C.pagina]));
      expect(await veMural(c, k.porPapel)).toBe(false);
      for (const t of TABELAS) expect(await le(c, k.porPapel, t, k), `porPapel sem Ver ${t}`).toBe(0);
      await semJwt(c, () => c.query(`UPDATE public.user_permissions SET pode_ver = true WHERE user_id = $1 AND pagina = $2`, [k.porPapel, C.pagina]));
      for (const t of TABELAS) expect(await le(c, k.porPapel, t, k), `porPapel com o Ver de volta ${t}`).toBe(1);
    });
  });

  it("anon: 42501 nas 6 (sem privilegio nenhum, antes mesmo da policy)", async () => {
    await cena(async (c) => {
      for (const t of TABELAS) {
        await c.query("SAVEPOINT anon");
        await c.query("SET LOCAL ROLE anon");
        const r = await c.query(`SELECT count(*) FROM public.${t}`).then(() => "leu", (e: { code: string }) => e.code);
        await c.query("ROLLBACK TO SAVEPOINT anon");
        expect(r, t).toBe("42501");
      }
    });
  });

  it("escrever direto nas 6 tabelas segue recusado (42501) para todos, ate o admin da loja: a escrita e so das RPCs", async () => {
    await cena(async (c, k) => {
      for (const uid of [k.soVer, k.soMover, k.editor, k.admin, k.superAdmin]) {
        for (const t of TABELAS) {
          expect(erro(await chama(c, uid, `INSERT INTO public.${t} (tenant_id) VALUES ($1)`, [T])).code, `${uid} insert ${t}`).toBe("42501");
          expect(erro(await chama(c, uid, `UPDATE public.${t} SET tenant_id = tenant_id`)).code, `${uid} update ${t}`).toBe("42501");
          expect(erro(await chama(c, uid, `DELETE FROM public.${t}`)).code, `${uid} delete ${t}`).toBe("42501");
        }
      }
      for (const t of TABELAS) expect(await donoLe(c, t, k), t).toBe(1);
    });
  });

  it("quem escreve por dentro nao e afetado: as funcoes que leem as 6 tabelas (_core, gatilhos de unicidade e de pedido velho) seguem DEFINER e do MESMO dono das tabelas; a unica outra cita so NOMES", async () => {
    await withTx(async (c) => {
      await aplicaMural(c);
      const fora = (
        await c.query(
          `SELECT p.oid::regprocedure::text AS f, p.prosecdef FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~ 'mural_(vagas|adesivos|referencias|aparencia|pedidos_troca)' AND NOT p.prosecdef ORDER BY 1`,
        )
      ).rows.map((r) => r.f);
      // `_auditoria_numjson_ok` so cita nomes de tabela numa lista (nao le tabela); qualquer funcao NOVA que leia as 6 como INVOKER passa a falhar aqui
      expect(fora).toEqual(["_auditoria_numjson_ok(text,text)"]);
      const gatilhos = (
        await c.query(
          `SELECT c.relname, t.tgname, p.prosecdef FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc p ON p.oid = t.tgfoid
            WHERE NOT t.tgisinternal AND (c.relname = ANY($1::text[]) OR t.tgname = 'trg_mural_pedido_velho') ORDER BY 1, 2`,
          [[...TABELAS]],
        )
      ).rows;
      expect(gatilhos.length).toBeGreaterThanOrEqual(10);
      for (const g of gatilhos) expect(g.prosecdef, `${g.relname}.${g.tgname}`).toBe(true);
      // POR QUE o DEFINER le sem RLS: o dono da tabela nao e sujeito a ela (sem FORCE) e as funcoes DEFINER pertencem a ESSE MESMO dono. Se um dia o dono de uma funcao for outro papel,
      // a policy nova passa a esconder as linhas dela (pedido velho, 1 pendente por card e os `_core` deixariam de enxergar o pedido): esta igualdade e a prova que carrega para producao.
      const donoTabelas = (await c.query(`SELECT DISTINCT c.relowner::regrole::text AS d FROM pg_class c WHERE c.oid = ANY($1::regclass[])`, [TABELAS.map(tabelaDe)])).rows.map((r) => r.d);
      expect(donoTabelas).toHaveLength(1);
      const donoFuncoes = (
        await c.query(
          `SELECT DISTINCT p.proowner::regrole::text AS d FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND p.prosrc ~ 'mural_(vagas|adesivos|referencias|aparencia|pedidos_troca)'`,
        )
      ).rows.map((r) => r.d);
      expect(donoFuncoes).toEqual(donoTabelas);
      const donoGatilhos = (await c.query(`SELECT DISTINCT p.proowner::regrole::text AS d FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = ANY($1::text[])`, [["trg_mural_pedido_velho", "trg_mural_pedido_unico", "trg_mural_pedido_confirma_anterior", "trg_mural_aparencia_unica", "trg_mural_referencias_arranjo_unico"]])).rows.map((r) => r.d);
      expect(donoGatilhos).toEqual(donoTabelas);
    });
  });
});

// ───────────────────────────────────────────── gatilhos que leem a tabela por dentro ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): leitura exige o Ver do Mural — o que roda por dentro continua enxergando", () => {
  it("pedido velho: quem edita o Planejamento mas NAO ve o Mural muda o card e o pedido pendente vira `cancelado` do mesmo jeito (gatilho DEFINER); ele segue sem ler o pedido", async () => {
    await cena(async (c, k, s) => {
      expect(await veMural(c, k.soPlanejamento)).toBe(false);
      expect(await le(c, k.soPlanejamento, "mural_pedidos_troca", k)).toBe(0);
      expect(await um(c, `SELECT status, motivo_decisao FROM public.mural_pedidos_troca WHERE id = $1`, [s.pedido])).toEqual({ status: "pendente", motivo_decisao: null });
      // o card muda por OUTRO caminho (o Sheet do Planejamento faz um UPDATE destes), como authenticated
      expect((await chama(c, k.soPlanejamento, `UPDATE public.modelos SET semana = '3' WHERE id = $1`, [k.card])).ok).toBe(true);
      // lido como dono do banco: a RLS esconde o pedido de quem nao ve o Mural
      expect(await um(c, `SELECT status, motivo_decisao FROM public.mural_pedidos_troca WHERE id = $1`, [s.pedido])).toEqual({ status: "cancelado", motivo_decisao: "o card mudou por outro caminho" });
      expect(await le(c, k.soPlanejamento, "mural_pedidos_troca", k)).toBe(0);
      // ... mas quem ve o Mural enxerga o pedido cancelado, e a Auditoria registrou o cancelamento no historico do card
      expect(sucesso<string>(await chama(c, k.soVer, `SELECT status FROM public.mural_pedidos_troca WHERE id = $1`, [s.pedido]))).toBe("cancelado");
      expect(
        (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.audit_log WHERE tabela = 'mural_pedidos_troca' AND registro_id = $1 AND descricao LIKE '%o card mudou por outro caminho%'`, [k.card])).n,
      ).toBe(1);
    });
  });

  it("um pendente por card: o 2o pedido do mesmo card e recusado (P0001 mural_troca_pendente_existe) mesmo quando o 1o e de OUTRA pessoa; o gatilho enxerga o pedido", async () => {
    await cena(async (c, k, s) => {
      const novo = await novoCard(c, k);
      sucesso(await pedirDe(c, k.soMover, k, novo));
      expect(erro(await pedirDe(c, k.soMover, k, novo))).toEqual({ code: "P0001", msg: "mural_troca_pendente_existe" });
      // o card da cena ja tem o pedido pendente do admin: um 2o, de quem so tem a opcao de mover, tambem cai
      expect(erro(await pedirDe(c, k.soMover, k, k.card))).toEqual({ code: "P0001", msg: "mural_troca_pendente_existe" });
      expect(erro(await pedirDe(c, k.admin, k, k.card))).toEqual({ code: "P0001", msg: "mural_troca_pendente_existe" });
      expect(await um(c, `SELECT count(*)::int AS n FROM public.mural_pedidos_troca WHERE modelo_id = ANY($1::uuid[]) AND status = 'pendente'`, [[novo, k.card]])).toEqual({ n: 2 });
      // cancelado o pendente, o card volta a aceitar pedido
      sucesso(await chama(c, k.admin, `SELECT public.mural_cancelar_troca($1::uuid)`, [s.pedido]));
      sucesso(await pedirDe(c, k.soMover, k, k.card));
    });
  });

  it("o ciclo da troca continua inteiro para quem so pede e quem so aprova, sem ler nada de outra pessoa: pedir (soMover), aprovar (admin), confirmar o resultado (soMover)", async () => {
    await cena(async (c, k) => {
      const novo = await novoCard(c, k);
      const p = sucesso<string>(await pedirDe(c, k.soMover, k, novo));
      expect(sucesso<{ status: string }>(await chama(c, k.admin, `SELECT public.mural_decidir_troca($1::uuid,true,NULL) AS r`, [p])).status).toBe("aprovado");
      sucesso(await chama(c, k.soMover, `SELECT public.mural_confirmar_resultado_troca($1::uuid)`, [p]));
      expect(await um(c, `SELECT status, visto_por FROM public.mural_pedidos_troca WHERE id = $1`, [p])).toEqual({ status: "aprovado", visto_por: k.soMover });
      // o resultado foi visto: soMover (que ve o Mural) le o pedido; quem nao ve nao le
      expect(sucesso<string>(await chama(c, k.soMover, `SELECT status FROM public.mural_pedidos_troca WHERE id = $1`, [p]))).toBe("aprovado");
      expect(sucesso<number>(await chama(c, k.opcaoSemVer, `SELECT count(*)::int AS n FROM public.mural_pedidos_troca WHERE id = $1`, [p]))).toBe(0);
    });
  });
});

// ───────────────────────────────────────────── a Auditoria ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): leitura exige o Ver do Mural — a Auditoria", () => {
  it("quem so tem 'Ver Auditoria' (sem o Mural, sem custo) segue vendo as linhas do Mural, area `planejamento`: a Auditoria le `audit_log`, nao as 6 tabelas", async () => {
    await cena(async (c, k, s) => {
      const VER = UID(172);
      await criaUsuario(c, VER, T, "Vera Auditora");
      await comoUsuario(c, USER_TESTE);
      await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'auditoria', true, false)`, [VER, T]);
      await semUsuario(c);
      // o editor (Mural + Planejamento) faz um adesivo, mexe nas fotos e na aparencia e pede uma troca: tudo grava no historico
      const { id } = await criaAdesivo(c, k.editor, k, { texto: "Botao da gola", x: 10, y: 20 });
      const m2 = `${T}/mural/${k.colecao}/leitura2.jpg`;
      const ref = jDe<{ rev: number }>(await salvaRef(c, k.editor, k, { ordem: [`${T}/mural/${k.colecao}/leitura.jpg`, m2], adicionar: [m2], rev: s.refRev }));
      expect(ref.rev).toBeGreaterThan(s.refRev);
      sucesso(await pedirDe(c, k.editor, k, k.cardV2));
      // a pessoa nao ve o Mural e nao le linha nenhuma das 6 tabelas...
      expect(await veMural(c, VER)).toBe(false);
      for (const t of TABELAS) expect(await le(c, VER, t, k), `Vera le ${t}`).toBe(0);
      // ... mas a Auditoria entrega as linhas do Mural, na area `planejamento`
      const filtro = { user_id: k.editor, areas: ["planejamento"], de: new Date(Date.now() - 864e5).toISOString(), ate: new Date(Date.now() + 864e5).toISOString() };
      const j = sucesso<any>(await chama(c, VER, `SELECT public.auditoria_listar($1::jsonb, NULL, 200) AS j`, [JSON.stringify(filtro)]));
      const linhas: any[] = j.grupos.flatMap((g: any) => g.linhas);
      const tabelas = new Set(linhas.map((l) => l.tabela));
      expect(tabelas.has("mural_adesivos"), `tabelas: ${[...tabelas].join(",")}`).toBe(true);
      expect(tabelas.has("mural_pedidos_troca"), `tabelas: ${[...tabelas].join(",")}`).toBe(true);
      expect(tabelas.has("mural_referencias_arranjo") || tabelas.has("mural_referencias"), `tabelas: ${[...tabelas].join(",")}`).toBe(true);
      for (const l of linhas.filter((x) => String(x.tabela).startsWith("mural_"))) {
        expect(l.area, l.tabela).toBe("planejamento");
        expect(l.user_id, l.tabela).toBe(k.editor);
      }
      expect(linhas.some((l) => l.tabela === "mural_adesivos" && l.registro_id === id)).toBe(true);
      // e a pessoa continua SEM acesso a nada do Mural pelas RPCs (a Auditoria nao e uma porta para agir)
      expect(erro(await chama(c, VER, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS id`, [k.card, k.colecao, k.subB, "2", "x"])).msg).toBe("sem_permissao_pagina: criacao_mural");
    });
  });
});

// ───────────────────────────────────────────── Realtime ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): leitura exige o Ver do Mural — Realtime", () => {
  it("as 6 tabelas seguem na publicacao supabase_realtime (INSERT, UPDATE e DELETE) e com REPLICA IDENTITY FULL", async () => {
    await withTx(async (c) => {
      await aplicaMural(c);
      const pub = await um(c, `SELECT pubinsert, pubupdate, pubdelete FROM pg_publication WHERE pubname = 'supabase_realtime'`);
      expect(pub).toEqual({ pubinsert: true, pubupdate: true, pubdelete: true });
      for (const t of TABELAS) {
        expect((await um(c, `SELECT count(*)::int AS n FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = $1`, [t])).n, t).toBe(1);
        expect((await um(c, `SELECT c.relreplident AS ri FROM pg_class c WHERE c.oid = $1::regclass`, [tabelaDe(t)])).ri, t).toBe("f");
      }
    });
  });

  it("o canal ao vivo so entrega a linha (INSERT e UPDATE) a quem ve o Mural: realtime.apply_rls, o MESMO caminho do servidor de Realtime, com so o JWT da pessoa e sem contexto de loja", async () => {
    await cena(async (c, k, s) => {
      const quem: Record<string, { uid: string; ve: boolean }> = {
        soVer: { uid: k.soVer, ve: true },
        soMover: { uid: k.soMover, ve: true },
        porPapel: { uid: k.porPapel, ve: true },
        admin: { uid: k.admin, ve: true },
        soPlanejamento: { uid: k.soPlanejamento, ve: false },
        opcaoSemVer: { uid: k.opcaoSemVer, ve: false },
        porPapelSemVer: { uid: k.porPapelSemVer, ve: false },
        outraLoja: { uid: k.outraLoja, ve: false }, // ve o Mural LA, mas a linha e desta loja
      };
      const idDe: Record<Tabela, string> = {
        mural_vagas: s.vaga, mural_adesivos: s.adesivo, mural_referencias: s.referencia, mural_referencias_arranjo: s.arranjo, mural_aparencia: s.aparencia, mural_pedidos_troca: s.pedido,
      };
      for (const t of TABELAS) {
        // uma inscricao por pessoa (como o navegador de cada uma), todas no mesmo canal da tabela
        const sub = new Map<string, string>();
        for (const [nome, p] of Object.entries(quem)) {
          const sid = randomUUID();
          sub.set(sid, nome);
          await c.query(`INSERT INTO realtime.subscription (subscription_id, entity, claims) VALUES ($1, $2::regclass, $3::jsonb)`, [sid, tabelaDe(t), JSON.stringify({ sub: p.uid, role: "authenticated" })]);
        }
        for (const action of ["I", "U"]) {
          const wal = { action, schema: "public", table: t, columns: [{ name: "id", type: "uuid", typeoid: 2950, value: idDe[t] }], pk: [{ name: "id", type: "uuid", typeoid: 2950 }] };
          const r = await c.query(`SELECT subscription_ids, errors FROM realtime.apply_rls($1::jsonb)`, [JSON.stringify(wal)]);
          const vistos = new Set<string>();
          for (const linha of r.rows) {
            expect(linha.errors ?? [], `${t} ${action}`).toEqual([]);
            // so as inscricoes DESTE caso: a copia local pode ter inscricoes reais da previa aberta (5190) no mesmo canal
            for (const sid of linha.subscription_ids ?? []) if (sub.has(sid)) vistos.add(sub.get(sid)!);
          }
          const esperado = Object.entries(quem).filter(([, p]) => p.ve).map(([nome]) => nome).sort();
          expect([...vistos].sort(), `${t} ${action}: quem recebe ao vivo`).toEqual(esperado);
        }
      }
    });
  });
});

// ───────────────────────────────────────────── a ida (guarda e idempotencia das policies) ─────────────────────────────────────────────
describe.skipIf(!RODA)("Mural (banco): leitura exige o Ver do Mural — a ida das policies", () => {
  it("reaplicar sobre o DEPOIS e no-op: as 6 policies, os OID e os 14 wrappers ficam iguais", async () => {
    await withTx(async (c) => {
      await aplicaMural(c);
      const antes = await retrato(c);
      expect(await tenta(c, M.mig)).toBeNull();
      expect(await retrato(c)).toEqual(antes);
    });
  });

  it("estado misto (3 policies ja no texto novo, 3 ainda no do 68o): a ida termina as outras 3 sem recriar nenhuma", async () => {
    await withTx(async (c) => {
      await aplicaMural(c);
      const completo = await retrato(c);
      for (const t of ["mural_vagas", "mural_referencias", "mural_pedidos_troca"] as const) {
        await c.query(`ALTER POLICY ${t}_sel ON public.${t} USING (tenant_id = get_user_tenant_id())`);
      }
      const misto = await retrato(c);
      expect(misto.policies.filter((p) => p.qual === QUAL_ANTES)).toHaveLength(3);
      expect(await tenta(c, M.mig)).toBeNull();
      expect(await retrato(c)).toEqual(completo);
    });
  });

  it("recusa, sem mudar NADA (nem as 6 policies, nem os 14 wrappers): policy de outro texto, policy a mais (permissiva ou restritiva) e policy ausente", async () => {
    await withTx(async (c) => {
      await aplicaMural(c, "991000");
      const antes = await retrato(c);
      const estados: Array<[string, string, RegExp]> = [
        ["qual de outro texto", `ALTER POLICY mural_pedidos_troca_sel ON public.mural_pedidos_troca USING (true)`, /mural_perm: policy mural_pedidos_troca_sel/],
        ["policy permissiva a mais (abriria a leitura)", `CREATE POLICY mural_vagas_extra ON public.mural_vagas FOR SELECT USING (true)`, /mural_perm: .*mural_vagas/],
        ["policy restritiva a mais", `CREATE POLICY mural_aparencia_extra ON public.mural_aparencia AS RESTRICTIVE FOR SELECT USING (true)`, /mural_perm: .*mural_aparencia/],
        ["policy ausente", `DROP POLICY mural_adesivos_sel ON public.mural_adesivos`, /mural_perm: policy mural_adesivos_sel ausente/],
      ];
      for (const [nome, estraga, msg] of estados) {
        await c.query("SAVEPOINT estado");
        await c.query(estraga);
        const estragado = await retrato(c);
        expect(estragado.policies, nome).not.toEqual(antes.policies);
        const e = await tenta(c, M.mig);
        expect(e?.code, nome).toBe("P0001");
        expect(e?.message, nome).toMatch(msg);
        expect(await retrato(c), `${nome}: a recusa nao mudou nada`).toEqual(estragado);
        await c.query("ROLLBACK TO SAVEPOINT estado");
        await c.query("RELEASE SAVEPOINT estado");
        expect(await retrato(c), `${nome}: voltou ao estado de antes`).toEqual(antes);
      }
    });
  });
});
