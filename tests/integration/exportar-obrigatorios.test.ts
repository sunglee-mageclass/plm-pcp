// Exportar › Produto — vermelho nos OBRIGATÓRIOS vazios: BANCO (lote do 61º, T1). Migration 20261231100000_exportar_obrigatorios (+ inverso em
// supabase/rollback/): 2 funções NOVAS, só catálogo — `exportar_obrigatorios()` (wrapper: login + loja ativa + permissão `exportar_dados`) e
// `_exportar_obrigatorios_core(uuid)` (EXECUTE só service_role). Devolve as chaves da Integração DA LOJA que são obrigatórias E têm coluna no
// Exportar de produtos, na ordem do layout: campos marcados em `integracao_config` (linha ausente = padrão) − `_integracao_opcionais()` −
// {foto, aviamentos, cor_apelido, tamanho} − `preco_custo` para quem não vê custos. Desenho:
// docs/superpowers/specs/2026-12-10-exportar-obrigatorios-vermelho-design.md (seção "Banco").
//
// SÓ na cópia local (ehBancoLocal), cada caso em txn revertida (withTx). A ida é aplicada DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT,
// NUNCA \i) quando o arquivo existe e a cópia ainda não a tem (idempotente). As RPCs rodam como o PAPEL do PostgREST (SET LOCAL ROLE authenticated)
// com claims de usuário; as fixtures, como postgres sem JWT (semJwt).
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { existsSync } from "node:fs";
import { hasDb, ehBancoLocal, withTx, um, semJwt, semUsuario, comoUsuario, dbUrl, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { ROOT, comoUsuarioCom } from "./integracao-helpers";
import { EXPOBR_MIG, EXPOBR_DOWN, EXPOBR_MD5, aplicaExpobr, expobrViva } from "./expobr-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";
const SIG_WRAP = "public.exportar_obrigatorios()";
const SIG_CORE = "public._exportar_obrigatorios_core(uuid)";

const U_CUSTO = "e0b0b0b0-0000-4000-8000-00000000e001"; // comum, exportar_dados (ver) + criacao_planejamento:custos (ver)
const U_EXPORTA = "e0b0b0b0-0000-4000-8000-00000000e002"; // comum, SÓ exportar_dados (ver): não vê custos
const U_NADA = "e0b0b0b0-0000-4000-8000-00000000e003"; // comum, sem nenhuma permissão

/** As 15 chaves da configuração padrão da loja de teste que são obrigatórias e têm coluna, na ordem do layout da Integração. */
const QUINZE = [
  "nome", "ref_sku", "preco_anterior", "preco_venda", "peso", "ncm", "preco_custo", "cor_base",
  "titulo", "descricao", "keywords", "metatag", "comprimento", "largura", "altura",
];

const perm = (...p: string[]): [string, boolean, boolean][] => p.map((x) => [x, true, false]);
const COM_CUSTO = perm("exportar_dados", "criacao_planejamento:custos");
const SO_EXPORTA = perm("exportar_dados");

/** Funções vivas NESTA txn: se o arquivo da migration existe e a cópia ainda não a tem, a ida roda dentro da txn (idempotente). */
async function viva(c: Client): Promise<void> {
  if (existsSync(ROOT + EXPOBR_MIG)) await aplicaExpobr(c);
}

type Res<V> = { ok: true; v: V } | { ok: false; code: string; msg: string };

/** Roda `sql` como o PAPEL dado (PostgREST: authenticated | anon) num SAVEPOINT; erro volta ao savepoint e vem como {code,msg}. */
async function como<V = unknown>(c: Client, papel: "authenticated" | "anon", sql: string, params: unknown[] = []): Promise<Res<V>> {
  await c.query("SAVEPOINT eobr_rpc");
  try {
    await c.query(`SET LOCAL ROLE ${papel}`);
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT eobr_rpc");
    return { ok: true, v: r.rows[0]?.r as V };
  } catch (e) {
    const er = e as { code?: string; message?: string };
    await c.query("ROLLBACK TO SAVEPOINT eobr_rpc");
    await c.query("RELEASE SAVEPOINT eobr_rpc");
    return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}

/** Resultado esperado como sucesso (senão o teste cai com "<code> <mensagem>"). */
function ok<V>(r: Res<V>): V {
  if (!r.ok) throw new Error(`${r.code} ${r.msg}`);
  return r.v;
}

const obrigatorios = async (c: Client): Promise<string[]> =>
  ok(await como<string[]>(c, "authenticated", "SELECT public.exportar_obrigatorios() AS r"));

/** Grava a configuração da Integração da loja (como postgres, sem JWT): linha ausente (null) = padrão da loja; senão o conjunto de campos. */
async function configLoja(c: Client, tenant: string, campos: readonly string[] | null): Promise<void> {
  await semJwt(c, async () => {
    await c.query("DELETE FROM public.integracao_config WHERE tenant_id = $1", [tenant]);
    if (campos) await c.query("INSERT INTO public.integracao_config (tenant_id, campos) VALUES ($1, $2::text[])", [tenant, campos]);
  });
}

const md5Fn = async (c: Client, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;

async function priv(c: Client, papel: string, sig: string): Promise<boolean> {
  return (await um<{ ok: boolean }>(c, "SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok", [papel, sig])).ok;
}

describe.skipIf(!RODA)("Exportar › obrigatórios da Integração (exportar_obrigatorios)", () => {
  it("config padrão (loja sem linha em integracao_config) → as 15 chaves com coluna, na ordem do layout", async () => {
    await withTx(async (c) => {
      await viva(c);
      await configLoja(c, T, null);
      await comoUsuarioCom(c, U_CUSTO, COM_CUSTO);
      expect(await obrigatorios(c)).toEqual(QUINZE);
      // quem enxerga tudo (o super admin da cópia) também vê as 15: a lista é a mesma para quem pode ver custos
      await comoUsuario(c);
      expect(await obrigatorios(c)).toEqual(QUINZE);
    });
  });

  it("campos desmarcados saem (ncm, peso)", async () => {
    await withTx(async (c) => {
      await viva(c);
      const padrao = (await um<{ p: string[] }>(c, "SELECT public._integracao_padrao() AS p")).p;
      await configLoja(c, T, padrao.filter((k) => k !== "ncm" && k !== "peso"));
      await comoUsuarioCom(c, U_CUSTO, COM_CUSTO);
      expect(await obrigatorios(c)).toEqual(QUINZE.filter((k) => k !== "ncm" && k !== "peso"));
      // nenhum campo marcado = lista vazia (nunca NULL)
      await configLoja(c, T, []);
      expect(await obrigatorios(c)).toEqual([]);
    });
  });

  it("foto, cor_apelido, tamanho e os opcionais marcados NUNCA entram (campos = o layout inteiro → as mesmas 15)", async () => {
    await withTx(async (c) => {
      await viva(c);
      const layout = (await um<{ l: string[] }>(c, "SELECT public._integracao_layout() AS l")).l;
      expect(layout).toEqual(expect.arrayContaining(["foto", "aviamentos", "cor_apelido", "tamanho", "colecao", "categoria_tecido", "linha", "subcategoria_tecido"]));
      await configLoja(c, T, layout);
      await comoUsuarioCom(c, U_CUSTO, COM_CUSTO);
      const r = await obrigatorios(c);
      expect(r).toEqual(QUINZE);
      for (const k of ["foto", "aviamentos", "cor_apelido", "tamanho", "colecao", "categoria_tecido", "linha", "subcategoria_tecido"]) expect(r).not.toContain(k);
    });
  });

  it("sem permissão de custos → sem preco_custo (14 chaves); com a permissão de custos de OUTRA tela também volta", async () => {
    await withTx(async (c) => {
      await viva(c);
      await configLoja(c, T, null);
      await comoUsuarioCom(c, U_EXPORTA, SO_EXPORTA);
      const r = await obrigatorios(c);
      expect(r).toEqual(QUINZE.filter((k) => k !== "preco_custo"));
      expect(r).toHaveLength(14);
      // `_pode_ver_custos` aceita qualquer das 5 permissões de custo: a de Dashboard › Custos também basta
      await comoUsuarioCom(c, U_NADA, [...SO_EXPORTA, ["dashboard_custos", true, false]]);
      expect(await obrigatorios(c)).toEqual(QUINZE);
    });
  });

  it("ACL: anon/authenticated sem EXECUTE no _core; anon sem no wrapper; sem login 42501; sem exportar_dados 42501", async () => {
    await withTx(async (c) => {
      await viva(c);
      // _core: REVOKE dos 3 (PUBLIC/anon/authenticated); só service_role
      for (const papel of ["anon", "authenticated"]) expect(await priv(c, papel, SIG_CORE), `${papel} ${SIG_CORE}`).toBe(false);
      expect(await priv(c, "service_role", SIG_CORE)).toBe(true);
      const aclCore = (await um<{ a: string | null }>(c, "SELECT proacl::text AS a FROM pg_proc WHERE oid = $1::regprocedure", [SIG_CORE])).a ?? "";
      expect(aclCore).not.toMatch(/(^|[{,])=X\//); // PUBLIC: é dele que anon/authenticated herdam
      expect(aclCore).not.toMatch(/anon=/);
      expect(aclCore).not.toMatch(/authenticated=/);
      // wrapper: authenticated e service_role sim; anon e PUBLIC não
      expect(await priv(c, "anon", SIG_WRAP)).toBe(false);
      expect(await priv(c, "authenticated", SIG_WRAP)).toBe(true);
      expect(await priv(c, "service_role", SIG_WRAP)).toBe(true);
      const aclWrap = (await um<{ a: string | null }>(c, "SELECT proacl::text AS a FROM pg_proc WHERE oid = $1::regprocedure", [SIG_WRAP])).a ?? "";
      expect(aclWrap).not.toMatch(/(^|[{,])=X\//);
      expect(aclWrap).not.toMatch(/anon=/);
      // os 2: DEFINER, STABLE, search_path=public, devolvem text[]
      const at = await c.query(
        `SELECT oid::regprocedure::text AS sig, prosecdef, provolatile, proconfig, prorettype::regtype::text AS ret
           FROM pg_proc WHERE oid = ANY($1::regprocedure[]) ORDER BY 1`,
        [[SIG_WRAP, SIG_CORE]],
      );
      expect(at.rows).toHaveLength(2);
      for (const r of at.rows) {
        expect(r).toMatchObject({ prosecdef: true, provolatile: "s", proconfig: ["search_path=public"], ret: "text[]" });
      }

      // na prática (papel do PostgREST): o cliente NÃO chama o _core, nem com a loja de outro (IDOR); anon não chama o wrapper
      await comoUsuarioCom(c, U_CUSTO, COM_CUSTO);
      for (const uuid of [T, AVE_RARA]) {
        const r = await como(c, "authenticated", "SELECT public._exportar_obrigatorios_core($1::uuid) AS r", [uuid]);
        expect(r.ok === false && r.code, `core de ${uuid} como authenticated`).toBe("42501");
      }
      const anon = await como(c, "anon", "SELECT public.exportar_obrigatorios() AS r");
      expect(anon.ok === false && anon.code).toBe("42501");
      // sem login (claims vazios) = 42501 (a mensagem do portão)
      await semUsuario(c);
      const semLogin = await como(c, "authenticated", "SELECT public.exportar_obrigatorios() AS r");
      expect(semLogin.ok === false && semLogin.code).toBe("42501");
      // usuário comum SEM exportar_dados = 42501
      await comoUsuarioCom(c, U_NADA, []);
      const semPerm = await como(c, "authenticated", "SELECT public.exportar_obrigatorios() AS r");
      expect(semPerm.ok === false && semPerm.code).toBe("42501");
      expect(semPerm.ok === false && semPerm.msg).toMatch(/exportar/i);
    });
  });

  it("o _core lê a configuração da loja que recebe (nunca a de outra): config própria de outra loja é respeitada", async () => {
    await withTx(async (c) => {
      await viva(c);
      await configLoja(c, T, null);
      await configLoja(c, AVE_RARA, ["nome", "foto", "ncm", "colecao", "preco_custo"]);
      await semJwt(c, async () => {
        // postgres/service_role sem JWT: não há usuário, logo `_pode_ver_custos()` é falso (mesma decisão do core de produtos)
        const a = await um<{ r: string[] }>(c, "SELECT public._exportar_obrigatorios_core($1::uuid) AS r", [AVE_RARA]);
        expect(a.r).toEqual(["nome", "ncm"]);
        const t = await um<{ r: string[] }>(c, "SELECT public._exportar_obrigatorios_core($1::uuid) AS r", [T]);
        expect(t.r).toEqual(QUINZE.filter((k) => k !== "preco_custo"));
      });
    });
  });

  it("paridade com a Integração: toda falta do retrato que tem coluna no export está vazia na linha do produto", async () => {
    await withTx(async (c) => {
      await viva(c);
      await configLoja(c, T, null);
      // Produto interno com ALGUNS campos preenchidos e outros vazios: ncm, peso_kg, descricao_produto, altura e REF ficam vazios.
      const m = await semJwt(c, async () =>
        (await um<{ id: string }>(
          c,
          `INSERT INTO public.modelos (tenant_id, nome, colecao, preco_venda, comprimento_cm, largura_cm)
           VALUES ($1, 'EXPOBR paridade', 'EXPOBR', 100, 30, 20) RETURNING id`,
          [T],
        )).id,
      );
      const faltas = await semJwt(c, async () =>
        (await um<{ f: { campo: string; texto: string }[] }>(
          c,
          `SELECT public._integracao_retrato_core($1::uuid, (public._integracao_cfg($2::uuid)).campos, '{}'::jsonb) -> 'faltas' AS f`,
          [m, T],
        )).f,
      );
      await comoUsuarioCom(c, U_CUSTO, COM_CUSTO);
      const obrig = await obrigatorios(c);
      const exp = ok(
        await como<{ colunas: string[]; niveis: Record<string, Record<string, unknown>[]> }>(
          c,
          "authenticated",
          "SELECT public.exportar_produtos(NULL::text, NULL::text, $1::text[], ARRAY['1']::text[], NULL::integer) AS r",
          [obrig],
        ),
      );
      const linha = exp.niveis["1"].find((l) => l._modelo_id === m);
      expect(linha, "o produto semeado aparece no nível 1 do Exportar").toBeDefined();
      const vazio = (v: unknown): boolean => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

      const camposEmFalta = [...new Set(faltas.map((f) => f.campo))];
      const comColuna = camposEmFalta.filter((k) => obrig.includes(k));
      // não é vácuo: a Integração acusa estes e eles têm coluna
      expect(comColuna).toEqual(expect.arrayContaining(["ref_sku", "peso", "ncm", "descricao", "metatag", "altura"]));
      // paridade: para TODA falta cuja chave tem coluna no export, a célula da linha do produto está vazia
      for (const k of comColuna) expect(vazio(linha![k]), `${k} em falta na Integração mas preenchido no export (${String(linha![k])})`).toBe(true);
      // e o que a Integração NÃO acusa (preenchido) sai com valor no export: nome, preço, comprimento e largura
      for (const k of ["nome", "preco_venda", "comprimento", "largura"]) {
        expect(camposEmFalta).not.toContain(k);
        expect(vazio(linha![k]), `${k} preenchido: a célula não pode estar vazia`).toBe(false);
      }
      // `cor_base` não é falta na linha do produto (só nas variantes) e vem vazia: é o caso que o front trata por tipo de linha
      expect(camposEmFalta).not.toContain("cor_base");
      expect(vazio(linha!["cor_base"])).toBe(true);
    });
  });

  it("trava: só catálogo — a ida não toma nenhuma trava de relação de public (diferença de pg_locks)", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      // SEM `viva(c)`: ela aplicaria a ida ANTES do "antes" e a trava dela ficaria escondida no que já estava segurado
      const pid = (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
      // Travas vistas de FORA (2ª sessão). Compara SÓ a DIFERENÇA que o _down e a ida pegaram (receita do fix I1 da B1): os ganchos *_TXN já seguram
      // travas próprias desde o começo da txn e não contam aqui.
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
        try {
          // as 2 pontas: o _down (DROP das 2; no-op se a cópia ainda não as tem) e a ida DE VERDADE (CREATE das 2 + ACL, a partir de "ausente")
          await aplicarArquivo(c, EXPOBR_DOWN);
          await aplicarArquivo(c, EXPOBR_MIG);
        } finally {
          await c.query("SET LOCAL transaction_timeout = 0");
          await c.query("SET LOCAL lock_timeout = '3s'");
        }
        novas = (await travas()).filter((t) => !antes.has(chave(t)));
      } finally {
        await b.end();
      }
      // nenhuma relação de `public` (nem de auth/storage/realtime...): só o que for de pg_catalog (e os toasts dele)
      expect(novas.filter((t) => t.nsp !== "pg_catalog" && t.nsp !== "pg_toast")).toEqual([]);
      expect(novas.filter((t) => t.mode === "AccessExclusiveLock" && t.nsp !== "pg_catalog")).toEqual([]);
    });
  });

  it("guardas: a ida recusa dependência com outro texto e estado misto; o _down recusa função com outro texto", async () => {
    await withTx(async (c) => {
      await viva(c);
      const tenta = async (arquivo: string): Promise<string> => {
        await c.query("SAVEPOINT eobr_g");
        try {
          await aplicarArquivo(c, arquivo);
          return "PASSOU";
        } catch (e) {
          return String((e as Error).message);
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT eobr_g"); // desfaz também o que o teste adulterou
          await c.query("RELEASE SAVEPOINT eobr_g");
          await c.query("SET LOCAL transaction_timeout = 0");
          await c.query("SET LOCAL lock_timeout = '3s'");
        }
      };
      const comAdulteracao = async (sql: string, arquivo: string): Promise<string> => {
        await c.query("SAVEPOINT eobr_ext");
        try {
          await c.query(sql);
          return await tenta(arquivo);
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT eobr_ext");
          await c.query("RELEASE SAVEPOINT eobr_ext");
        }
      };
      // 1) dependência com outro texto (md5 completo): a ida PARA
      const msgDep = await comAdulteracao(
        `CREATE OR REPLACE FUNCTION public._integracao_opcionais() RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path TO 'public'
           AS $$ SELECT ARRAY['colecao']::text[] $$`,
        EXPOBR_MIG,
      );
      expect(msgDep).toMatch(/eobr_dep: .*_integracao_opcionais/);
      // 2) wrapper com outro texto: a ida PARA
      const adulterado = `CREATE OR REPLACE FUNCTION public.exportar_obrigatorios() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT ARRAY['nome']::text[] $$`;
      expect(await comAdulteracao(adulterado, EXPOBR_MIG)).toMatch(/eobr_dep: .*exportar_obrigatorios/);
      // 3) estado misto (só uma das 2 existe): a ida PARA
      expect(await comAdulteracao(`DROP FUNCTION public._exportar_obrigatorios_core(uuid)`, EXPOBR_MIG)).toMatch(/eobr_dep: /);
      // 4) o _down com a função de outro texto: PARA (não apaga o que não é nosso)
      expect(await comAdulteracao(adulterado, EXPOBR_DOWN)).toMatch(/eobr_down: .*exportar_obrigatorios/);
      // nada disso vazou: continua viva, com o md5 DEPOIS
      expect(await expobrViva(c)).toBe(true);
      expect(await md5Fn(c, SIG_CORE)).toBe(EXPOBR_MD5[SIG_CORE].depois);
    });
  });

  it("idempotente e volta: ida 2×, _down → as 2 somem (2× no-op), ida de novo → md5 DEPOIS e ACL iguais", async () => {
    await withTx(async (c) => {
      await viva(c);
      const sigs = [SIG_WRAP, SIG_CORE];
      const estado = async () => ({
        md5: await Promise.all(sigs.map((s) => md5Fn(c, s))),
        acl: (await c.query("SELECT proacl::text AS a FROM pg_proc WHERE oid = ANY($1::regprocedure[]) ORDER BY oid::regprocedure::text", [sigs])).rows.map((r) => r.a),
      });
      const zera = async () => {
        await c.query("SET LOCAL transaction_timeout = 0");
        await c.query("SET LOCAL lock_timeout = '3s'");
      };
      const vivo = await estado();
      expect(vivo.md5).toEqual(sigs.map((s) => EXPOBR_MD5[s].depois));
      await aplicaExpobr(c); // já viva: no-op
      await aplicaExpobr(c);
      expect(await estado()).toEqual(vivo);
      await aplicarArquivo(c, EXPOBR_MIG); // o ARQUIVO 2× (CREATE OR REPLACE com guarda "ambas no DEPOIS")
      await zera();
      expect(await estado()).toEqual(vivo);
      // volta: DROP das 2
      await aplicarArquivo(c, EXPOBR_DOWN);
      await zera();
      for (const s of sigs) expect((await um<{ n: string | null }>(c, "SELECT to_regprocedure($1)::text AS n", [s])).n, s).toBeNull();
      await aplicarArquivo(c, EXPOBR_DOWN); // 2ª vez: no-op (as 2 já ausentes)
      await zera();
      // ida de novo (a partir do zero): volta ao DEPOIS, com a MESMA ACL
      await aplicaExpobr(c);
      expect(await estado()).toEqual(vivo);
    });
  });
});
