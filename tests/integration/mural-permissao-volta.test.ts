// MURAL em Estilo & Engenharia, permissao PROPRIA (BANCO, Tarefa 4) — o INVERSO da migration 20261231992000_mural_permissao_propria (plano docs/superpowers/plans/2026-12-23-mural-permissoes.md).
// `supabase/rollback/20261231992000_mural_permissao_propria_down.sql` devolve os 14 wrappers `mural_*` ao texto EXATO do 68o (md5 da lista do plano) e as 6 policies de leitura ao `USING (tenant_id = get_user_tenant_id())`
// (ALTER POLICY, mesmo nome: o OID nao muda), sem tocar numa linha de `user_permissions`/`papel_permissoes` nem em dado do Mural. Este arquivo prova: ida -> volta -> ida de novo (md5 iguais), a guarda (recusa e nada muda),
// o estado de ANTES e o misto (no-op), a ordem LIFO (com a 992000 viva so o `_down` da 991000 e o da 980000 rodam; o da 990000 e os demais recusam), `desfazMuralAreaSePreciso` com a 992000 viva
// e, depois da volta, o comportamento do 68o (quem so edita o Planejamento volta a pedir e a aprovar troca e a ler as 6 tabelas).
// Roda SO na copia local, cada caso em `withTx` (BEGIN…ROLLBACK); a migration e o `_down` entram DENTRO da txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i): a copia NAO recebe nada de forma permanente.
// ATENCAO: a ida e o `_down` (ALTER POLICY) pegam AccessExclusive nas 6 tabelas do Mural e nas 23 de auth/storage/realtime ate o ROLLBACK de cada caso: um 55P03/40P01 ocasional aqui e disputa de trava com a previa
// aberta (5190), nao erro de logica; rode de novo. So roda com `--no-file-parallelism`.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { MURAL_ARQ, MURAL_ORDEM, MARCA_NEUTRO, aplicaMural, voltaMuralSePreciso, voltaObrigAuditoriaSePreciso, muralViva, semeiaMural, chama, erro, sucesso, CHAVES_MURAL, CHAVE_APROVAR_ANTIGA, type CenaMural, type MuralId } from "./mural-helpers";
import { desfazMuralAreaSePreciso, zeraTravas } from "./audg-helpers";
import { MD5_650 } from "./audg-leitura-md5";

const RODA = hasDb && ehBancoLocal();
const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const C = CHAVES_MURAL;
const M = MURAL_ARQ["992000"];
const T = TENANT_TESTE;

/** Os 14 wrappers: o md5 do 68o (ANTES, a lista do topo do plano) e o da ida (DEPOIS, o cabecalho da 992000). `mural_vagas_plano` nao muda. */
const WRAPPERS: ReadonlyArray<{ sig: string; antes: string; depois: string }> = [
  { sig: "mural_cancelar_troca(uuid)", antes: "80013ed28517bd5f400d91015fb511b1", depois: "4b089f1abe281370d71924d6be4b9657" },
  { sig: "mural_confirmar_resultado_troca(uuid)", antes: "d76509100864bdc5fa2acc47796b16e5", depois: "2012e8c370fa877658f11f53d68cea47" },
  { sig: "mural_criar_vaga(uuid,uuid,text,text,uuid,text)", antes: "bad18a32841436271b63f4ec08edf1d4", depois: "d5599311aae4edff2d619808a59db4c9" },
  { sig: "mural_decidir_troca(uuid,boolean,text)", antes: "b5e5bb4f387fd40ea547ccad030fa18e", depois: "41ea104766648d92a5058c9809d07221" },
  { sig: "mural_excluir_adesivo(uuid)", antes: "7ba41d4f41567e96011ebb6996d48694", depois: "56612b4875043b3fb27568a835e82562" },
  { sig: "mural_excluir_vaga(uuid)", antes: "d97c066596cd5f6e0cc3801e98bb0e03", depois: "9c316b8bb24143f44911cb68f4b3f21d" },
  { sig: "mural_limpar_aparencia(uuid,uuid,text,integer)", antes: "716952aec4925e7b7cacc7ec1a90c6c0", depois: "33edeaf324ab125847a9fc92b4aced28" },
  { sig: "mural_pedir_troca(uuid,uuid,uuid,text,text)", antes: "4d95079eec4eebb31535c37ef0fb93fb", depois: "25beaf1f03675881ceff2ea64fe3eaa7" },
  { sig: "mural_redimensionar_adesivo(uuid,numeric,numeric,integer)", antes: "5c12cd699ecf4e1128d49886f6567b3c", depois: "a667f71c5f574bb04aaf464f49ac00d8" },
  { sig: "mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)", antes: "7365d2ee522b8a2f176a0fe4f912f7e9", depois: "ea9fc71b57b41f45edcb6f2b070971dd" },
  { sig: "mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)", antes: "0527a7e8a6c31bec0df4c6dfa8949ef0", depois: "2b5bbc7644b16ffaaad679424ea5869f" },
  { sig: "mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)", antes: "8171228415bbb5e37783651e21679a65", depois: "6db64b5072c7714cb13deb7944713cc1" },
  { sig: "mural_vaga_concluir(uuid,uuid)", antes: "525186a0f5e02a0ab814be86f1e34102", depois: "f74174a53aea9ed04616069b766c8079" },
  { sig: "mural_vaga_virar_card(uuid,uuid)", antes: "fba6f3deefe5c7809183b31cb13acb49", depois: "ae98ee11bb4779783a30b4bbed9406e1" },
];
const VAGAS_PLANO = { sig: "mural_vagas_plano(uuid,uuid)", md5: "a4d0f6175038f8cd0f4b64d03c23be3e" };
/** `_auditoria_area` e `_auditoria_numjson_ok` no texto da 650000 (o `desfazMuralAreaSePreciso` os devolve). */
const SIG_AREA = "public._auditoria_area(text)";
const SIG_NUM = "public._auditoria_numjson_ok(text,text)";

const TABELAS = ["mural_vagas", "mural_adesivos", "mural_referencias", "mural_referencias_arranjo", "mural_aparencia", "mural_pedidos_troca"] as const;
const QUAL_ANTES = "(tenant_id = get_user_tenant_id())";
const QUAL_DEPOIS = "((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view('criacao_mural'::text) AS user_can_view))";
const norm = (q: string | null): string => (q ?? "").replace(/public\./g, "");

const SQL_DOWN = existsSync(RAIZ + M.down) ? readFileSync(RAIZ + M.down, "utf8") : "";
/** O `CREATE OR REPLACE` de um wrapper, tal como esta no `_down` (de `-- <nome>` ate o `$function$;` do fim). */
function comandoDoWrapper(nome: string): string {
  const i = SQL_DOWN.indexOf(`-- ${nome}\nCREATE OR REPLACE FUNCTION`);
  if (i < 0) throw new Error(`wrapper ${nome} nao esta no _down`);
  const j = SQL_DOWN.indexOf("$function$;", i);
  return SQL_DOWN.slice(i, j + "$function$;".length);
}

// ───────────────────────────────────────────── a foto do estado (tudo que a ida e a volta mexem, mais o que NAO podem mexer) ─────────────────────────────────────────────
type Foto = {
  wrappers: Record<string, string | null>;
  acl: Record<string, string | null>;
  vagasPlano: string | null;
  politicas: Array<{ tab: string; oid: number; nome: string; cmd: string; permissiva: boolean; papeis: string; qual: string; check: string | null }>;
  user_permissions: { n: number; h: string };
  papel_permissoes: { n: number; h: string };
};
async function foto(c: Client): Promise<Foto> {
  const wrappers: Record<string, string | null> = {};
  const acl: Record<string, string | null> = {};
  for (const w of [...WRAPPERS.map((x) => x.sig), VAGAS_PLANO.sig]) {
    const r = await c.query(`SELECT md5(pg_get_functiondef(p.oid)) AS h, p.proacl::text AS acl FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [`public.${w}`]);
    wrappers[w] = r.rows[0]?.h ?? null;
    acl[w] = r.rows[0]?.acl ?? null;
  }
  const pol = await c.query(
    `SELECT cl.relname AS tab, p.oid::bigint AS oid, p.polname AS nome, p.polcmd AS cmd, p.polpermissive AS permissiva, p.polroles::text AS papeis,
            pg_get_expr(p.polqual, p.polrelid) AS qual, pg_get_expr(p.polwithcheck, p.polrelid) AS chk
       FROM pg_policy p JOIN pg_class cl ON cl.oid = p.polrelid
      WHERE cl.oid = ANY($1::regclass[]) ORDER BY cl.relname, p.polname`,
    [TABELAS.map((t) => `public.${t}`)],
  );
  const perm = async (t: string) => {
    const r = await c.query(`SELECT count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM public.${t} x`);
    return { n: r.rows[0].n as number, h: r.rows[0].h as string };
  };
  return {
    wrappers,
    acl,
    vagasPlano: wrappers[VAGAS_PLANO.sig],
    politicas: pol.rows.map((r) => ({ tab: r.tab, oid: Number(r.oid), nome: r.nome, cmd: r.cmd, permissiva: r.permissiva, papeis: r.papeis, qual: norm(r.qual), check: r.chk })),
    user_permissions: await perm("user_permissions"),
    papel_permissoes: await perm("papel_permissoes"),
  };
}
const md5Wrappers = (_f: Foto, qual: "antes" | "depois"): Record<string, string> => Object.fromEntries(WRAPPERS.map((w) => [w.sig, w[qual]]));
const soWrappers = (f: Foto): Record<string, string | null> => Object.fromEntries(WRAPPERS.map((w) => [w.sig, f.wrappers[w.sig]]));
const quais = (f: Foto): Record<string, string> => Object.fromEntries(f.politicas.map((p) => [p.tab, p.qual]));
const quaisTodas = (q: string): Record<string, string> => Object.fromEntries(TABELAS.map((t) => [t, q]));

/** Aplica um arquivo (ida ou `_down`) na txn: o erro (mensagem) ou null. `aplicarArquivo` protege a txn com savepoint, entao da para consultar depois. As travas da migration sao devolvidas ao normal. */
async function aplica(c: Client, rel: string): Promise<string | null> {
  try {
    await aplicarArquivo(c, rel);
    return null;
  } catch (e) {
    return (e as Error).message;
  } finally {
    await zeraTravas(c);
  }
}
const aplicaOk = async (c: Client, rel: string): Promise<void> => {
  const e = await aplica(c, rel);
  if (e) throw new Error(`${rel}: ${e}`);
};

/** Cada caso: txn nova, a 992000 viva NESTA txn (a copia nao a tem; com `MURAL_TXN=1` o gancho ja a trouxe) e a cena semeada. */
async function cena(fn: (c: Client, k: CenaMural) => Promise<void>): Promise<void> {
  await withTx(async (c) => {
    await aplicaMural(c);
    await voltaObrigAuditoriaSePreciso(c); // a 998800 (campos obrigatorios) esta por cima da 991000: o estado que estes casos testam e o do 69o (sem ela); no-op se nao esta viva
    expect(await muralViva(c, "992000")).toBe(true);
    const k = await semeiaMural(c);
    await fn(c, k);
  });
}

// ───────────────────────────────────────────── as pessoas do 68o ─────────────────────────────────────────────
const PESSOA = {
  soPlanejamento: "0b0b0b0b-0000-4000-8000-000000944001", // edita o Planejamento e tem a chave ANTIGA de aprovar; nada do Mural
  soVer: "0b0b0b0b-0000-4000-8000-000000944002", // so VE o Mural
} as const;
type Linha = readonly [pagina: string, ver: boolean, editar: boolean];
const LINHAS: Record<keyof typeof PESSOA, Linha[]> = {
  soPlanejamento: [["criacao_planejamento", true, true], [CHAVE_APROVAR_ANTIGA, true, true]],
  soVer: [[C.pagina, true, false]],
};
async function criaPessoas(c: Client): Promise<void> {
  await semJwt(c, async () => {
    for (const [nome, uid] of Object.entries(PESSOA)) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome, papel_id = NULL`,
        [uid, T, `${uid}@teste`, `Volta ${nome}`],
      );
      await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
      await c.query(`DELETE FROM public.user_roles WHERE user_id = $1 AND role IN ('tenant_admin','super_admin')`, [uid]);
      for (const [pagina, ver, editar] of LINHAS[nome as keyof typeof PESSOA]) {
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, $4, $5)`, [uid, T, pagina, ver, editar]);
      }
    }
  });
}
/** Um card interno novo na colecao PV, subcolecao A, lancamento 1, sem pedido nenhum. */
async function novoCard(c: Client, k: CenaMural): Promise<string> {
  return semJwt(c, async () => {
    const id = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao, subcolecao, semana, data_lancamento) VALUES ($1, $2, 'interno', $3, 1, 'A', '1', '2027-02-18') RETURNING id`,
        [T, `Volta card ${randomUUID()}`, k.colecao],
      )
    ).id;
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
    return id;
  });
}
const pedirDe = (c: Client, user: string, k: CenaMural, card: string) =>
  chama(c, user, `SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS id`, [card, k.colecao, k.subB, "2", "motivo do teste de volta"]);
const decidirDe = (c: Client, user: string, pedido: string) => chama(c, user, `SELECT public.mural_decidir_troca($1::uuid,true,NULL) AS r`, [pedido]);
const leDe = async (c: Client, user: string, k: CenaMural): Promise<number> => sucesso<number>(await chama(c, user, `SELECT count(*)::int AS n FROM public.mural_pedidos_troca WHERE de_colecao_id = $1`, [k.colecao], false));

describe.skipIf(!RODA)("Mural — o inverso da 992000 (permissao propria)", () => {
  // ─────────────── texto do arquivo (sem banco) ───────────────
  describe("texto do `_down`", () => {
    it("existe no caminho do helper, e ASCII puro, 1 BEGIN e 1 COMMIT, travas e prefixo das recusas", () => {
      expect(existsSync(RAIZ + M.down)).toBe(true);
      expect(M.down).toBe("supabase/rollback/20261231992000_mural_permissao_propria_down.sql");
      expect([...SQL_DOWN].every((ch) => ch.charCodeAt(0) < 128)).toBe(true);
      expect(SQL_DOWN.match(/^BEGIN;$/gm)).toHaveLength(1);
      expect(SQL_DOWN.match(/^COMMIT;$/gm)).toHaveLength(1);
      expect(SQL_DOWN).toContain("SET LOCAL lock_timeout = '1500ms'");
      expect(SQL_DOWN).toContain("SET LOCAL transaction_timeout = '30s'");
      const foraDosCorpos = SQL_DOWN.replace(/\$function\$[\s\S]*?\$function\$/g, ""); // os corpos dos wrappers tem o `Nao autenticado` do 68o
      const raises = [...foraDosCorpos.matchAll(/RAISE EXCEPTION '([^']*)'/g)];
      expect(raises.length).toBeGreaterThan(10);
      for (const m of raises) expect(m[1]).toMatch(/^mural_perm_down(_pos)?: /);
    });
    it("so troca texto de funcao e ALTER POLICY: nada de DML, de DROP, de CREATE POLICY nem de tabela; as 6 policies sao o ULTIMO bloco antes do COMMIT", () => {
      const sem = SQL_DOWN.replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, "").replace(/--[^\n]*/g, "");
      expect(sem).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER\s+TABLE|CREATE\s+(TABLE|POLICY|TRIGGER))\b/i);
      expect(SQL_DOWN.match(/^CREATE OR REPLACE FUNCTION public\.mural_/gm)).toHaveLength(14);
      const dentroDeBlocos = [...SQL_DOWN.matchAll(/\$pol\$[\s\S]*?\$pol\$/g)].map((m) => m[0]).join("\n");
      expect(dentroDeBlocos).toContain("ALTER POLICY %I ON public.%I USING (tenant_id = get_user_tenant_id())");
      expect(SQL_DOWN.indexOf("$pol$")).toBeGreaterThan(SQL_DOWN.lastIndexOf("CREATE OR REPLACE FUNCTION"));
      expect(SQL_DOWN.trimEnd().endsWith("$pol$;\n\nCOMMIT;")).toBe(true);
      expect(SQL_DOWN).not.toMatch(/^(?!--).*\b(user_permissions|papel_permissoes)\b/m); // so os comentarios do cabecalho os citam
    });
    it("o `qual` e comparado por IGUALDADE (nenhum LIKE nem filtro por `OR`); a guarda NAO confere dono nem FORCE ROW LEVEL SECURITY (so a ida confere: a volta nao depende do dono); as travas das 6 vem ANTES do 1o ALTER, so se houver ALTER a fazer", () => {
      const semComentario = SQL_DOWN.replace(/--[^\n]*/g, "");
      const guarda = semComentario.slice(semComentario.indexOf("DO $guarda$"), semComentario.indexOf("$guarda$;"));
      const pol = semComentario.slice(semComentario.indexOf("DO $pol$"));
      expect(semComentario).not.toMatch(/\bLIKE\b/i);
      expect(SQL_DOWN).toContain("'((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view(''criacao_mural''::text) AS user_can_view))'");
      expect(SQL_DOWN).toContain("'(tenant_id = get_user_tenant_id())'");
      expect(guarda).toMatch(/v_antes|v_depois/);
      // a volta so devolve o texto do 68o, que nao depende do dono: recusa-la numa emergencia custaria mais (a ida e quem confere dono e FORCE)
      for (const palavra of ["relforcerowsecurity", "relowner", "proowner", "prosecdef"]) expect(guarda, palavra).not.toContain(palavra); // (o `proowner` do bloco `$pos$` e so o dono padrao da ACL)
      expect(semComentario).not.toMatch(/FORCE ROW LEVEL SECURITY|donos diferentes|dono diferente/);
      const alter = pol.indexOf("ALTER POLICY");
      const lock = pol.indexOf("LOCK TABLE");
      expect(lock).toBeGreaterThan(0);
      expect(lock).toBeLessThan(alter);
      expect(pol.slice(0, lock)).toMatch(/IF [a-z_]+ IS NOT NULL THEN\s+SET LOCAL lock_timeout = '1s';\s+EXECUTE format\('$/);
      expect(semComentario.indexOf("SET LOCAL lock_timeout = '1500ms'")).toBeLessThan(semComentario.indexOf("DO $guarda$"));
    });
    it("os 14 corpos sao os do 68o: sem a chave nova, sem o Ver do Mural, sem comentario, com o portao antigo; cada um fixa o md5 de ANTES e de DEPOIS na guarda", () => {
      for (const w of WRAPPERS) {
        const nome = w.sig.split("(")[0];
        const cmd = comandoDoWrapper(nome);
        expect(cmd).not.toContain("criacao_mural");
        expect(cmd).not.toContain("user_can_view");
        expect(cmd.slice(cmd.indexOf("CREATE OR REPLACE"))).not.toMatch(/--/);
        expect(cmd).toContain("SECURITY DEFINER");
        expect(cmd).toContain("SET search_path TO 'public'");
        expect(cmd).toMatch(/_seg_exige_pagina\('criacao_planejamento(:aprovar_troca_lancamento)?'\)/);
        expect(SQL_DOWN).toContain(`'public.${w.sig}', '${w.antes}', '${w.depois}'`);
      }
      expect(SQL_DOWN).toContain(VAGAS_PLANO.md5);
    });
  });

  // ─────────────── ida -> volta -> ida ───────────────
  describe("ida -> `_down` -> ida de novo", () => {
    it("os 14 voltam EXATAMENTE aos md5 do 68o, `mural_vagas_plano` segue a4d0f617, as 6 policies voltam (mesmo OID), ACL e permissoes intactas; a ida de novo reproduz o DEPOIS da 1a ida", async () => {
      await cena(async (c) => {
        const depois1 = await foto(c);
        expect(soWrappers(depois1)).toEqual(md5Wrappers(depois1, "depois"));
        expect(quais(depois1)).toEqual(quaisTodas(QUAL_DEPOIS));
        expect(depois1.vagasPlano).toBe(VAGAS_PLANO.md5);

        await aplicaOk(c, M.down);
        const antes = await foto(c);
        expect(soWrappers(antes)).toEqual(md5Wrappers(antes, "antes"));
        expect(antes.vagasPlano).toBe(VAGAS_PLANO.md5);
        expect(quais(antes)).toEqual(quaisTodas(QUAL_ANTES));
        expect(antes.politicas.map((p) => [p.tab, p.oid, p.nome, p.cmd, p.permissiva, p.papeis, p.check])).toEqual(depois1.politicas.map((p) => [p.tab, p.oid, p.nome, p.cmd, p.permissiva, p.papeis, p.check]));
        expect(antes.politicas).toHaveLength(6);
        expect(antes.acl).toEqual(depois1.acl);
        expect(antes.user_permissions).toEqual(depois1.user_permissions);
        expect(antes.papel_permissoes).toEqual(depois1.papel_permissoes);
        expect(await muralViva(c, "992000")).toBe(false);

        await aplicaOk(c, MURAL_ARQ["992000"].mig);
        const depois2 = await foto(c);
        expect(depois2).toEqual(depois1);
        expect(await muralViva(c, "992000")).toBe(true);
      });
    });
    it("reaplicar o `_down` (estado misto de wrappers e de policies): termina o resto; e 2 vezes seguidas e no-op", async () => {
      await cena(async (c) => {
        const depois = await foto(c);
        // 5 wrappers ja desfeitos, pelo texto do proprio `_down`, e 3 policies ja no `qual` do 68o
        for (const nome of ["mural_pedir_troca", "mural_decidir_troca", "mural_salvar_adesivo", "mural_vaga_concluir", "mural_limpar_aparencia"]) {
          await c.query(comandoDoWrapper(nome));
          const w = WRAPPERS.find((x) => x.sig.startsWith(nome + "("))!;
          expect((await foto(c)).wrappers[w.sig]).toBe(w.antes);
        }
        for (const t of ["mural_vagas", "mural_aparencia", "mural_pedidos_troca"]) await c.query(`ALTER POLICY ${t}_sel ON public.${t} USING (tenant_id = get_user_tenant_id())`);
        await aplicaOk(c, M.down);
        const antes = await foto(c);
        expect(soWrappers(antes)).toEqual(md5Wrappers(antes, "antes"));
        expect(quais(antes)).toEqual(quaisTodas(QUAL_ANTES));
        expect(antes.politicas.map((p) => p.oid)).toEqual(depois.politicas.map((p) => p.oid));
        await aplicaOk(c, M.down);
        expect(await foto(c)).toEqual(antes);
      });
    });
    it("o `_down` sobre o estado de ANTES e no-op sem erro (e, sem a ida na txn, nao pega trava de tabela nenhuma)", async () => {
      await withTx(async (c) => {
        const limpo = !(await muralViva(c, "992000")); // sem MURAL_TXN a copia ainda e o 68o; com ele a ida ja entrou na txn pelo gancho (e as travas dela tambem)
        if (!limpo) await aplicaOk(c, M.down);
        const antes = await foto(c);
        expect(soWrappers(antes)).toEqual(md5Wrappers(antes, "antes"));
        expect(quais(antes)).toEqual(quaisTodas(QUAL_ANTES));
        await aplicaOk(c, M.down);
        expect(await foto(c)).toEqual(antes);
        if (limpo) {
          const t = await c.query(
            `SELECT count(*)::int AS n FROM pg_locks l JOIN pg_class cl ON cl.oid = l.relation JOIN pg_namespace ns ON ns.oid = cl.relnamespace
              WHERE l.pid = pg_backend_pid() AND l.mode = 'AccessExclusiveLock' AND l.locktype = 'relation' AND (ns.nspname IN ('auth', 'storage', 'realtime') OR cl.relname = ANY($1::text[]))`,
            [[...TABELAS]],
          );
          expect(t.rows[0].n).toBe(0);
        }
      });
    });
    it("nenhuma linha de `user_permissions`/`papel_permissoes` muda na ida nem na volta, mesmo com permissao propria e de papel na cena", async () => {
      await withTx(async (c) => {
        if (await muralViva(c, "992000")) await aplicaOk(c, M.down);
        const k = await semeiaMural(c);
        await criaPessoas(c);
        const papel = (await um<{ id: string }>(c, `INSERT INTO public.papeis (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `Volta papel ${randomUUID().slice(0, 8)}`])).id;
        await c.query(`INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true), ($1, $2, $4, true, false)`, [papel, T, C.mover, C.pagina]);
        await c.query(`UPDATE public.users SET papel_id = $2 WHERE id = $1`, [k.leitor, papel]);
        const a = await foto(c);
        await aplicaOk(c, MURAL_ARQ["992000"].mig);
        const b = await foto(c);
        await aplicaOk(c, M.down);
        const d = await foto(c);
        for (const f of [b, d]) {
          expect(f.user_permissions).toEqual(a.user_permissions);
          expect(f.papel_permissoes).toEqual(a.papel_permissoes);
        }
        expect(a.user_permissions.n).toBeGreaterThan(0);
        expect(a.papel_permissoes.n).toBeGreaterThan(0);
      });
    });
  });

  // ─────────────── a guarda ───────────────
  describe("guarda: recusa e nada muda", () => {
    const trocaCorpo = (c: Client, assinatura: string, args: string, retorno: string) =>
      c.query(
        `CREATE OR REPLACE FUNCTION public.${assinatura}(${args}) RETURNS ${retorno} LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$ BEGIN RAISE EXCEPTION 'outra frente' USING ERRCODE = 'P0001'; END $f$`,
      );
    it("wrapper em texto desconhecido = `mural_perm_down: ... texto inesperado`, e NADA muda (nem os outros 13, nem as policies)", async () => {
      await cena(async (c) => {
        await trocaCorpo(c, "mural_cancelar_troca", "_pedido_id uuid", "void");
        const antes = await foto(c);
        const e = await aplica(c, M.down);
        expect(e).toMatch(/^mural_perm_down: public\.mural_cancelar_troca\(uuid\) com texto inesperado \(md5 [0-9a-f]{32}\)/);
        expect(await foto(c)).toEqual(antes);
        expect(quais(await foto(c))).toEqual(quaisTodas(QUAL_DEPOIS));
      });
    });
    it("wrapper ausente = recusa; `mural_vagas_plano` mudada = recusa; nada muda", async () => {
      await cena(async (c) => {
        await c.query(`DROP FUNCTION public.mural_excluir_vaga(uuid)`);
        let antes = await foto(c);
        expect(await aplica(c, M.down)).toMatch(/^mural_perm_down: public\.mural_excluir_vaga\(uuid\) ausente/);
        expect(await foto(c)).toEqual(antes);
      });
      await cena(async (c) => {
        await c.query(`ALTER FUNCTION public.mural_vagas_plano(uuid,uuid) SET search_path TO 'public', 'pg_temp'`); // muda o texto (e o md5) sem mexer no corpo
        const antes = await foto(c);
        expect(await aplica(c, M.down)).toMatch(/^mural_perm_down: public\.mural_vagas_plano\(uuid,uuid\) ausente ou com texto inesperado/);
        expect(await foto(c)).toEqual(antes);
      });
    });
    it("policy a mais (permissiva ou restritiva), ausente, ou de outro texto = recusa; nada muda", async () => {
      const casos: Array<[string, string, RegExp]> = [
        ["permissiva a mais", `CREATE POLICY extra_leitura ON public.mural_vagas FOR SELECT USING (true)`, /^mural_perm_down: policy a mais em public\.mural_vagas /],
        ["restritiva a mais", `CREATE POLICY extra_restritiva ON public.mural_pedidos_troca AS RESTRICTIVE FOR SELECT USING (true)`, /^mural_perm_down: policy a mais em public\.mural_pedidos_troca /],
        ["ausente", `DROP POLICY mural_adesivos_sel ON public.mural_adesivos`, /^mural_perm_down: policy mural_adesivos_sel ausente/],
        ["de outro texto", `ALTER POLICY mural_aparencia_sel ON public.mural_aparencia USING (true)`, /^mural_perm_down: policy mural_aparencia_sel com texto ou formato inesperado/],
        ["com OR (qual alargado)", `ALTER POLICY mural_referencias_sel ON public.mural_referencias USING (tenant_id = get_user_tenant_id() OR (SELECT public.user_can_view('criacao_mural')))`, /^mural_perm_down: policy mural_referencias_sel com texto ou formato inesperado/],
        ["com o Ver negado (NOT)", `ALTER POLICY mural_referencias_sel ON public.mural_referencias USING (tenant_id = get_user_tenant_id() AND NOT (SELECT public.user_can_view('criacao_mural')))`, /^mural_perm_down: policy mural_referencias_sel com texto ou formato inesperado/],
        ["com IS NOT FALSE (um NULL passaria)", `ALTER POLICY mural_referencias_sel ON public.mural_referencias USING (tenant_id = get_user_tenant_id() AND (SELECT public.user_can_view('criacao_mural')) IS NOT FALSE)`, /^mural_perm_down: policy mural_referencias_sel com texto ou formato inesperado/],
        ["com OR true no fim", `ALTER POLICY mural_referencias_sel ON public.mural_referencias USING (tenant_id = get_user_tenant_id() AND (SELECT public.user_can_view('criacao_mural')) OR true)`, /^mural_perm_down: policy mural_referencias_sel com texto ou formato inesperado/],
      ];
      for (const [, sql, esperado] of casos) {
        await cena(async (c) => {
          await c.query(sql);
          const antes = await foto(c);
          expect(await aplica(c, M.down)).toMatch(esperado);
          expect(await foto(c)).toEqual(antes);
        });
      }
    });
    it("dono das 6 tabelas que nao e um so, FORCE ROW LEVEL SECURITY ou funcao DEFINER que as le com outro dono: a volta NAO recusa (so a ida confere isso) e devolve o 68o por inteiro", async () => {
      const outroDono = async (c: Client): Promise<string> => {
        const nome = `zz_dono_${randomUUID().slice(0, 8)}`;
        await c.query(`CREATE ROLE ${nome} NOLOGIN`);
        // o nome do papel e dito por extenso: `GRANT ... TO CURRENT_USER` derruba o servidor (SIGSEGV) na copia local com o gancho do Supabase
        await c.query(`GRANT ${nome} TO postgres WITH SET TRUE`);
        await c.query(`GRANT CREATE ON SCHEMA public TO ${nome}`);
        return nome;
      };
      const casos: Array<[string, (o: string) => string]> = [
        ["FORCE ROW LEVEL SECURITY", () => `ALTER TABLE public.mural_adesivos FORCE ROW LEVEL SECURITY`],
        ["uma das 6 com outro dono", (o) => `ALTER TABLE public.mural_aparencia OWNER TO ${o}`],
        ["um _core que le as tabelas com outro dono", (o) => `ALTER FUNCTION public._mural_decidir_troca_core(uuid,boolean,text) OWNER TO ${o}`],
        ["a funcao do gatilho do pedido unico com outro dono", (o) => `ALTER FUNCTION public.fn_mural_pedido_unico() OWNER TO ${o}`],
      ];
      for (const [nome, estraga] of casos) {
        await cena(async (c) => {
          await c.query(estraga(await outroDono(c)));
          expect(await aplica(c, M.down), nome).toBeNull();
          const antes = await foto(c);
          expect(soWrappers(antes), nome).toEqual(md5Wrappers(antes, "antes"));
          expect(quais(antes), nome).toEqual(quaisTodas(QUAL_ANTES));
          expect(antes.vagasPlano, nome).toBe(VAGAS_PLANO.md5);
          expect(await muralViva(c, "992000"), nome).toBe(false);
        });
      }
    });
    it("a guarda vale tambem sobre o estado de ANTES (policy a mais no 68o = recusa; nada muda)", async () => {
      await cena(async (c) => {
        await aplicaOk(c, M.down);
        await c.query(`CREATE POLICY extra_leitura ON public.mural_vagas FOR SELECT USING (true)`);
        const antes = await foto(c);
        expect(await aplica(c, M.down)).toMatch(/^mural_perm_down: policy a mais em public\.mural_vagas /);
        expect(await foto(c)).toEqual(antes);
      });
    });
  });

  // ─────────────── a ordem LIFO ───────────────
  describe("LIFO", () => {
    it("com a 992000 viva: o `_down` da 991000 roda, o da 980000 roda, e o da 990000 (e os de 970000, 960000, 950000 e 940000) RECUSAM sem mudar nada; depois do `_down` da 992000 a volta desfaz as 8 em ordem", async () => {
      await cena(async (c) => {
        const base = await foto(c);
        // os que RECUSAM (o texto dos wrappers e o da 992000): a mensagem e a do proprio inverso; o savepoint do harness deixa a txn intacta
        const recusam: Array<[MuralId, RegExp]> = [
          ["990000", /^mural_tamanho_down: .* com texto inesperado \(md5 [0-9a-f]{32}\)/],
          ["970000", /^mural_resultado_down: .*inesperado/],
          ["960000", /inesperado/],
          ["950000", /^mural_down: .* com texto inesperado/],
          ["940000", /^mural_down: .* com texto inesperado/],
        ];
        for (const [id, esperado] of recusam) {
          const e = await aplica(c, MURAL_ARQ[id].down);
          expect(e, `o _down da ${id} tinha de recusar com a 992000 viva`).toMatch(esperado);
          expect(await foto(c)).toEqual(base);
        }
        // a 991000 e a 980000 nao tocam os wrappers: rodam com a 992000 viva
        expect(await aplica(c, MURAL_ARQ["991000"].down)).toBeNull();
        expect(await muralViva(c, "991000")).toBe(false);
        expect(await muralViva(c, "980000")).toBe(true);
        expect(await aplica(c, MURAL_ARQ["980000"].down)).toBeNull();
        expect(await muralViva(c, "980000")).toBe(false);
        expect(await muralViva(c, "992000")).toBe(true);
        expect(await foto(c)).toEqual(base);

        await aplicaOk(c, M.down);
        expect(await muralViva(c, "992000")).toBe(false);
        await voltaMuralSePreciso(c);
        for (const id of MURAL_ORDEM) expect(await muralViva(c, id), `a ${id} tinha de estar desfeita`).toBe(false);
        // as 8 foram desfeitas de verdade: sem a RPC de tamanho (990000) e os wrappers neutros (940000..970000)
        expect((await c.query(`SELECT to_regprocedure('public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)') AS f`)).rows[0].f).toBeNull();
        expect((await c.query(`SELECT pg_get_functiondef(to_regprocedure('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)')) ~ $1 AS neutro`, [MARCA_NEUTRO])).rows[0].neutro).toBe(true);
      });
    });
    it("`voltaMuralSePreciso(c, \"992000\")` desfaz SO a 992000 (a 991000 e as outras seguem vivas)", async () => {
      await cena(async (c) => {
        await voltaMuralSePreciso(c, "992000");
        expect(await muralViva(c, "992000")).toBe(false);
        for (const id of MURAL_ORDEM.filter((x) => x !== "992000")) expect(await muralViva(c, id), `a ${id} tinha de seguir viva`).toBe(true);
        const f = await foto(c);
        expect(soWrappers(f)).toEqual(md5Wrappers(f, "antes"));
        expect(quais(f)).toEqual(quaisTodas(QUAL_ANTES));
      });
    });
    it("`desfazMuralAreaSePreciso` com a 992000 viva termina sem erro e deixa `_auditoria_area` no md5 da 650000 (e a `_auditoria_numjson_ok` tambem); a 2a chamada e no-op", async () => {
      await cena(async (c) => {
        await desfazMuralAreaSePreciso(c);
        expect(await muralViva(c, "992000")).toBe(false);
        const md = async (sig: string) => (await c.query(`SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS h`, [sig])).rows[0].h as string;
        expect(await md(SIG_AREA)).toBe(MD5_650[SIG_AREA]);
        expect(await md(SIG_AREA)).toMatch(/^e961103c/);
        expect(await md(SIG_NUM)).toBe(MD5_650[SIG_NUM]);
        const f = await foto(c);
        await desfazMuralAreaSePreciso(c);
        expect(await foto(c)).toEqual(f);
      });
    });
  });

  // ─────────────── depois da volta: o comportamento do 68o ───────────────
  describe("depois do `_down`: o 68o de volta", () => {
    it("quem so edita o Planejamento (com a chave ANTIGA de aprovar) volta a pedir e a aprovar troca, e a ler as 6 tabelas; com a 992000 viva ele nao faz nada disso (e nao le nada)", async () => {
      await cena(async (c, k) => {
        await criaPessoas(c);
        const card = await novoCard(c, k);
        // com a 992000 viva: recusa o pedido (nao ve o Mural) e le 0 linhas
        const recusado = erro(await pedirDe(c, PESSOA.soPlanejamento, k, card));
        expect(recusado.code).toBe("42501");
        expect(recusado.msg).toBe("sem_permissao_pagina: criacao_mural");
        const doAdmin = sucesso<string>(await pedirDe(c, k.admin, k, await novoCard(c, k)));
        expect(erro(await decidirDe(c, PESSOA.soPlanejamento, doAdmin)).msg).toBe("sem_permissao_pagina: criacao_mural");
        expect(await leDe(c, PESSOA.soPlanejamento, k)).toBe(0);
        expect(await leDe(c, k.admin, k)).toBeGreaterThan(0);

        await aplicaOk(c, M.down);
        // agora o portao e o do 68o: editar o Planejamento basta para pedir; a chave antiga basta para aprovar
        const pedido = sucesso<string>(await pedirDe(c, PESSOA.soPlanejamento, k, card));
        expect(pedido).toMatch(/^[0-9a-f-]{36}$/);
        expect(await leDe(c, PESSOA.soPlanejamento, k)).toBeGreaterThan(0); // a policy voltou a ser so a loja
        sucesso(await decidirDe(c, PESSOA.soPlanejamento, pedido));
        const p = await um<{ status: string }>(c, `SELECT status FROM public.mural_pedidos_troca WHERE id = $1`, [pedido]);
        expect(p.status).toBe("aprovado");

        // quem so VE o Mural nao pede (o 68o exige editar o Planejamento) mas LE
        const outro = await novoCard(c, k);
        expect(erro(await pedirDe(c, PESSOA.soVer, k, outro)).msg).toBe("sem_permissao_pagina: criacao_planejamento");
        expect(await leDe(c, PESSOA.soVer, k)).toBeGreaterThan(0);

        // a ida de novo fecha tudo outra vez
        await aplicaOk(c, MURAL_ARQ["992000"].mig);
        expect(erro(await pedirDe(c, PESSOA.soPlanejamento, k, await novoCard(c, k))).msg).toBe("sem_permissao_pagina: criacao_mural");
        expect(await leDe(c, PESSOA.soPlanejamento, k)).toBe(0);
      });
    });
  });
});
