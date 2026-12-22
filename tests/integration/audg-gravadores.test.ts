/**
 * Auditoria global — Task 2 (Deploy B): as migrations `20261231610000_auditoria_base` e `20261231620000_auditoria_gravadores` (plano docs/superpowers/plans/2026-12-18-auditoria-global.md; D1, D5–D9; RF-1, RF-5,
 * RF-6, RF-9). A 610000 SÓ ACRESCENTA (6 colunas nulas em `audit_log`, tabela `audit_falhas`, funções `_audit_*`); a 620000 troca `fn_audit` e `_audit_evento_secao` (autor por `_audit_autor`, colunas novas,
 * regra única de verbo, ficha do excluído, silêncio e o bloco EXCEPTION da D5). A volta de erro CRÍTICO × COMUM está em `audg-criticas.test.ts`.
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local. As migrations NUNCA são aplicadas de vez: `aplica` as aplica DENTRO da txn do teste (`aplicarArquivo`, sem BEGIN/COMMIT, nunca `\i`). Enquanto o arquivo
 * não existe, `aplica` não faz nada e a bateria roda contra o banco SEM elas — é o vermelho "função inexistente", não "arquivo não achado".
 * Ordem do arquivo: registro/ACL → regra de verbo (fixture) → IMMUTABLE real → autor → gravação (colunas novas) → ANTES × DEPOIS idênticos (RF-6) → seção/ação → leitores antigos → 600000 × gancho.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { hasDb, withTx, comoUsuario, um, ehBancoLocal, TENANT_TESTE as T, USER_TESTE as UT } from "./db";
import { aplicarArquivo } from "./mig-txn";
import {
  ROOT, AUDG_ARQUIVOS, AUDG_REG, AUDG_ORDEM, AUDG_FORA_DO_GANCHO, SIG, MD5_ANTES, aplicaAudg, voltaAudgSePreciso, dropAudgSePreciso, desfazAudgDepoisDe, desfazMuralAreaSePreciso, blocoViva, audgBlocos, md5AudgSucessor, zeraTravas, lerArquivo,
  viva600, reaplica600SeFaltar, UID, criaUsuario, comoLogin, comoServico, semClaims, setClaims, setHeaders, erroDe, tentaSql,
} from "./audg-helpers";
import { CASOS_VERBO, VERBOS, VERBOS_SO_POR_ACAO, TABELAS_CRITICAS_SEMPRE } from "../fixtures/audit-verbo-casos";
import { valLegivel, coletarPares, campoLabel, ACAO_META } from "@/lib/audit-legivel";

const RODA = hasDb && ehBancoLocal();
const MIG610 = AUDG_ARQUIVOS["610000"];
const MIG620 = AUDG_ARQUIVOS["620000"];
const temArquivos = () => existsSync(ROOT + MIG610.mig) && existsSync(ROOT + MIG620.mig);

const UA = UID(1); // pessoa A (loja de teste)
const UB = UID(2); // pessoa B (loja de teste)
const SV = UID(90); // id do clique (salvar_id)
const CARD = UID(500);

const md5Vivo = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
const existeFn = async (c: Client, sig: string): Promise<boolean> => (await um<{ ok: boolean }>(c, "SELECT to_regprocedure($1) IS NOT NULL AS ok", [sig])).ok;

/** Deixa a 610000 e a 620000 vivas NESTA txn (sem a 600000: a Task 1 tem teste próprio). Sem os arquivos = no-op. */
async function aplica(c: Client): Promise<void> {
  if (!temArquivos()) return;
  await aplicaAudg(c, "620000", { pular600: true });
  await zeraTravas(c);
}
/** Deixa a 610000, a 620000 e a 690000 (chave ligada) vivas NESTA txn — só a base desta frente, sem depender das migrations das outras Tasks (630 em diante). */
async function aplica690(c: Client): Promise<void> {
  await aplicaAudg(c, "620000", { pular600: true });
  await aplicarArquivo(c, AUDG_ARQUIVOS["690000"].mig);
  await zeraTravas(c);
}
/**
 * A leitura (650000, Task 4) pode estar viva sob o gancho e NÃO tem registro em `AUDG_REG`: nem `voltaAudgSePreciso` nem `desfazAudgDepoisDe` nem `dropAudgSePreciso` a desfazem, e as funções dela citam as da 610000
 * (o `_down_drop` da 610000 recusaria com `audg610x_em_uso`). Aqui ela sai pelo `_down` dela. No-op se o arquivo ou a função não existem.
 */
async function tiraLeituraSeViva(c: Client): Promise<void> {
  const a = AUDG_ARQUIVOS["650000"];
  if (!existsSync(ROOT + a.down) || !(await existeFn(c, "public.auditoria_listar(jsonb,jsonb,integer)"))) return;
  await desfazMuralAreaSePreciso(c); // o Mural (950000) redefine a `_auditoria_area` da 650000: sai ANTES dela (LIFO)
  try {
    await aplicarArquivo(c, a.down);
  } finally {
    await zeraTravas(c);
  }
}
/** Tira TUDO o que o gancho aplicou depois da 620000 (os blocos registrados e a leitura) e depois faz os `_down_drop`: o estado "sem a 610000". */
async function dropBase(c: Client): Promise<void> {
  await tiraLeituraSeViva(c);
  await dropAudgSePreciso(c);
}
/** Deixa as 2 funções no ANTES (volta o que o gancho tiver aplicado). */
async function noAntes(c: Client): Promise<void> {
  await voltaAudgSePreciso(c);
  expect(await md5Vivo(c, SIG.fnAudit)).toBe(MD5_ANTES.fnAudit);
  expect(await md5Vivo(c, SIG.eventoSecao)).toBe(MD5_ANTES.eventoSecao);
}

async function semeia(c: Client): Promise<void> {
  await semClaims(c);
  await criaUsuario(c, UA, T, "Pessoa AUDG A");
  await criaUsuario(c, UB, T, "Pessoa AUDG B");
}

/** Card interno novo (como postgres, sem claims). Gera 1 linha de auditoria `criar`. */
async function cardNovo(c: Client, nome = "AUDG card", id = CARD, limpaClaims = true): Promise<string> {
  if (limpaClaims) await semClaims(c);
  await c.query(`INSERT INTO public.modelos (id, tenant_id, nome, origem, status_planejamento) VALUES ($1, $2, $3, 'interno', 'planejado')`, [id, T, nome]);
  return id;
}

type Linha = {
  acao: string; entidade: string; tabela: string; registro_id: string | null; descricao: string | null; dados: any; tenant_id: string | null; user_id: string | null; user_nome: string | null;
  verbo?: string | null; modelo_id?: string | null; rotulo?: string | null; origem?: string | null; motivo?: string | null; salvar_id?: string | null;
};
/** As linhas de auditoria de um registro, na ordem em que foram gravadas (todas têm o mesmo `created_at` na txn: a ordem física é a de inserção). */
async function linhas(c: Client, tabela: string, rid: string | null = null, colunasNovas = true): Promise<Linha[]> {
  const extra = colunasNovas ? ", verbo, modelo_id, rotulo, origem, motivo, salvar_id" : "";
  const r = await c.query(
    `SELECT acao, entidade, tabela, registro_id, descricao, dados, tenant_id, user_id, user_nome${extra} FROM public.audit_log
      WHERE tabela = $1 AND ($2::uuid IS NULL OR registro_id = $2) ORDER BY ctid`,
    [tabela, rid],
  );
  return r.rows as Linha[];
}
const ultima = async (c: Client, tabela: string, rid: string | null = null): Promise<Linha> => {
  const l = await linhas(c, tabela, rid);
  if (l.length === 0) throw new Error(`sem linha de auditoria para ${tabela} ${rid ?? ""}`);
  return l[l.length - 1];
};

type Autor = { user_id: string | null; nome: string | null; origem: string | null; motivo: string | null; salvar_id: string | null };
const autor = async (c: Client): Promise<Autor> => um<Autor>(c, "SELECT user_id, nome, origem, motivo, salvar_id FROM public._audit_autor()");

describe.skipIf(!RODA)("auditoria global — 610000 + 620000 (colunas, verbo, autor, falhas, gravadores)", () => {
  // ───────────────────────── registro, arquivos, ACL ─────────────────────────
  describe("registro e arquivos", () => {
    it("as migrations, os inversos e o gerador existem; cada registro bate com o cabeçalho ACCEPTED-MD5", () => {
      expect(existsSync(ROOT + MIG610.mig), MIG610.mig).toBe(true);
      expect(existsSync(ROOT + MIG610.down), MIG610.down).toBe(true);
      expect(existsSync(ROOT + MIG610.drop!), MIG610.drop).toBe(true);
      expect(existsSync(ROOT + MIG620.mig), MIG620.mig).toBe(true);
      expect(existsSync(ROOT + MIG620.down), MIG620.down).toBe(true);
      const t610 = lerArquivo(MIG610.mig);
      const t620 = lerArquivo(MIG620.mig);
      for (const [sig, m] of Object.entries(AUDG_REG["610000"]!.MD5)) expect(t610, `610000 ${sig}`).toContain(m.depois);
      for (const [sig, m] of Object.entries(AUDG_REG["620000"]!.MD5)) {
        expect(t620, `620000 ${sig} (depois)`).toContain(m.depois);
        expect(t620, `620000 ${sig} (antes)`).toContain(m.antes!);
      }
      // o `_down` devolve os 2 textos do ANTES e confere o md5 deles
      const d620 = lerArquivo(MIG620.down);
      expect(d620).toContain(MD5_ANTES.fnAudit);
      expect(d620).toContain(MD5_ANTES.eventoSecao);
    });

    it("cada arquivo: 1 BEGIN e 1 COMMIT em linha própria, lock_timeout, RAISE só ASCII, sem \\i", () => {
      for (const rel of [MIG610.mig, MIG610.down, MIG610.drop!, MIG620.mig, MIG620.down]) {
        const t = lerArquivo(rel);
        expect((t.match(/^BEGIN;$/gm) ?? []).length, `${rel} BEGIN`).toBe(1);
        expect((t.match(/^COMMIT;$/gm) ?? []).length, `${rel} COMMIT`).toBe(1);
        expect(t, `${rel} lock_timeout`).toMatch(/SET LOCAL lock_timeout/);
        expect(t, `${rel} \\i`).not.toMatch(/^\\/m);
        // mensagem de RAISE (o que o PostgREST devolve) só ASCII; os literais acentuados do corpo (ex.: 'manutenção') ficam fora dos RAISE
        for (const m of t.matchAll(/RAISE\s+EXCEPTION\s+'([^']*)'/g)) expect(m[1], `${rel} RAISE`).toMatch(/^[\x20-\x7e]*$/);
      }
    });
  });

  describe("estrutura (610000)", () => {
    it("6 colunas novas em audit_log: todas nulas, sem default, sem NOT NULL, tipos do plano; nenhum índice/constraint nova", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const r = await c.query(
          `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'audit_log' AND column_name IN ('verbo','modelo_id','rotulo','origem','motivo','salvar_id') ORDER BY column_name`,
        );
        expect(r.rows.map((x) => `${x.column_name}:${x.data_type}:${x.is_nullable}:${x.column_default}`)).toEqual([
          "modelo_id:uuid:YES:null", "motivo:text:YES:null", "origem:text:YES:null", "rotulo:text:YES:null", "salvar_id:uuid:YES:null", "verbo:text:YES:null",
        ]);
        // só acrescenta: as 4 coluna-chaves de antes seguem como estavam e nenhum CHECK/FK/índice novo na tabela
        const ix = await c.query(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'audit_log' ORDER BY 1`);
        expect(ix.rows.map((x) => x.indexname)).toEqual(["audit_log_pkey", "idx_audit_created", "idx_audit_log_registro", "idx_audit_tenant_created", "idx_audit_user"]);
        const ck = await c.query(`SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'public.audit_log'::regclass AND contype IN ('c','f','u')`);
        expect(ck.rows[0].n).toBe(0);
      });
    });

    it("audit_falhas: colunas do plano, RLS ligada SEM policy, REVOKE ALL (anon/authenticated sem nada; service_role com tudo)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const cols = await c.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_falhas' ORDER BY ordinal_position`);
        expect(cols.rows.map((x) => x.column_name)).toEqual(["id", "created_at", "tabela", "operacao", "sqlstate", "mensagem", "user_id", "tenant_id"]);
        const rls = await um<{ rls: boolean; n: number }>(c, `SELECT relrowsecurity AS rls, (SELECT count(*)::int FROM pg_policy WHERE polrelid = 'public.audit_falhas'::regclass) AS n FROM pg_class WHERE oid = 'public.audit_falhas'::regclass`);
        expect(rls).toEqual({ rls: true, n: 0 });
        for (const role of ["anon", "authenticated", "public"]) {
          for (const p of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
            const ok = role === "public"
              ? (await um<{ ok: boolean }>(c, `SELECT EXISTS (SELECT 1 FROM pg_class cl, aclexplode(coalesce(cl.relacl, acldefault('r', cl.relowner))) x WHERE cl.oid = 'public.audit_falhas'::regclass AND x.grantee = 0 AND x.privilege_type = $1) AS ok`, [p])).ok
              : (await um<{ ok: boolean }>(c, `SELECT has_table_privilege($1, 'public.audit_falhas', $2) AS ok`, [role, p])).ok;
            expect(ok, `${role} ${p}`).toBe(false);
          }
        }
        expect((await um<{ ok: boolean }>(c, `SELECT has_table_privilege('service_role', 'public.audit_falhas', 'INSERT') AS ok`)).ok).toBe(true);
        // quem não é dono não lê nem escreve (RLS sem policy + sem privilégio)
        await c.query("SAVEPOINT p");
        await c.query("SET LOCAL ROLE authenticated");
        const e = await erroDe(c, "SELECT count(*) FROM public.audit_falhas");
        await c.query("ROLLBACK TO SAVEPOINT p");
        expect(e.code).toBe("42501");
      });
    });

    it("as 7 funções da frente: 1 assinatura por nome, ACL fechada (PUBLIC/anon/authenticated sem EXECUTE; service_role com), tipos de volatilidade do plano", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const esperado: Record<string, { sig: string; vol: string; definer: boolean }> = {
          _audit_verbo: { sig: SIG.verbo, vol: "i", definer: false },
          _audit_vira: { sig: SIG.vira, vol: "i", definer: false },
          _audit_critica: { sig: SIG.critica, vol: "i", definer: false },
          _audit_ficha: { sig: SIG.ficha, vol: "i", definer: false },
          // `_audit_exige_ator` NUNCA IMMUTABLE/inlinável: a 690000 troca a constante e o planejador a congelaria
          _audit_exige_ator: { sig: SIG.exige, vol: "s", definer: false },
          _audit_autor: { sig: SIG.autor, vol: "s", definer: true },
          _audit_acao: { sig: SIG.acao, vol: "v", definer: true },
        };
        for (const [nome, e] of Object.entries(esperado)) {
          const n = await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = $1`, [nome]);
          expect(n.n, `${nome}: assinaturas`).toBe(1);
          const p = await um<{ vol: string; definer: boolean; cfg: string | null }>(c, `SELECT provolatile::text AS vol, prosecdef AS definer, proconfig::text AS cfg FROM pg_proc WHERE oid = to_regprocedure($1)`, [e.sig]);
          expect(p.vol, `${nome}: volatilidade`).toBe(e.vol);
          expect(p.definer, `${nome}: definer`).toBe(e.definer);
          expect(p.cfg, `${nome}: search_path`).toContain("search_path=public");
          const k = await um<{ a: boolean; b: boolean; p: boolean; s: boolean }>(
            c,
            `SELECT has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS a, has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS b,
                    EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure($1) AND x.grantee = 0) AS p,
                    has_function_privilege('service_role', to_regprocedure($1), 'EXECUTE') AS s`,
            [e.sig],
          );
          expect(k, `${nome}: ACL`).toEqual({ a: false, b: false, p: false, s: true });
        }
      });
    });

    it("md5 vivo das funções novas e das 2 trocadas = o registro (DEPOIS); a 620000 parte do ANTES do plano", async () => {
      await withTx(async (c) => {
        await noAntes(c);
        await aplica(c);
        for (const id of ["610000", "620000"] as const) {
          for (const [sig, m] of Object.entries(AUDG_REG[id]!.MD5)) expect(await md5Vivo(c, sig), `${id} ${sig}`).toBe(m.depois);
          expect(await blocoViva(c, AUDG_REG[id]!), id).toBe(true);
        }
      });
    });
  });

  // ───────────────────────── regra de verbo ─────────────────────────
  describe("_audit_verbo e _audit_critica × fixture", () => {
    it(`os ${CASOS_VERBO.length} casos de audit-verbo-casos.ts: verbo e criticidade como a fixture`, async () => {
      await withTx(async (c) => {
        await aplica(c);
        const erros: string[] = [];
        const vistos = new Set<string>();
        for (const k of CASOS_VERBO) {
          const dados = k.dados === null ? null : JSON.stringify(k.dados);
          const r = await um<{ v: string | null; k: boolean }>(
            c,
            `SELECT public._audit_verbo($1, $2, $3::jsonb) AS v, public._audit_critica($1, public._audit_verbo($1, $2, $3::jsonb)) AS k`,
            [k.tabela, k.op, dados],
          );
          if (r.v !== k.verbo) erros.push(`${k.id}: verbo ${r.v} (esperado ${k.verbo})`);
          if (r.k !== k.critica) erros.push(`${k.id}: crítica ${r.k} (esperado ${k.critica})`);
          if (r.v) vistos.add(r.v);
        }
        expect(erros).toEqual([]);
        // vocabulário FECHADO: nenhum verbo fora da lista, e todos os da lista são produzidos por algum caso
        for (const v of vistos) expect(VERBOS as readonly string[], `verbo fora do vocabulário: ${v}`).toContain(v);
        expect([...VERBOS].filter((v) => !vistos.has(v) && !VERBOS_SO_POR_ACAO.includes(v)), "verbos sem nenhum caso na fixture").toEqual([]);
      });
    });

    it("op em maiúsculas do gatilho (INSERT/UPDATE/DELETE) vale como criar/editar/excluir; NULL e lixo = nulo; tabela e verbo nulos não quebram", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const v = async (t: string | null, op: string | null, d: unknown) =>
          (await um<{ v: string | null }>(c, `SELECT public._audit_verbo($1, $2, $3::jsonb) AS v`, [t, op, d === null ? null : JSON.stringify(d)])).v;
        expect(await v("modelos", "INSERT", null)).toBe("criou");
        expect(await v("modelos", "UPDATE", { lancado: { de: false, para: true } })).toBe("lancou");
        expect(await v("modelos", "DELETE", { lancado: { de: true, para: null } })).toBe("excluiu");
        expect(await v("modelos", null, { lancado: { de: false, para: true } })).toBeNull();
        expect(await v(null, "editar", { lancado: { de: false, para: true } })).toBe("editou");
        expect(await v("modelos", "editar", { lancado: "x" })).toBe("editou"); // campo que não é {de,para}
        expect(await v("modelos", "editar", { status_desenvolvimento: { de: "a" } })).toBe("mudou_etapa"); // sem `para` = vira nulo
        const k = async (t: string | null, vb: string | null) => (await um<{ k: boolean }>(c, `SELECT public._audit_critica($1, $2) AS k`, [t, vb])).k;
        expect(await k(null, null)).toBe(false);
        for (const t of TABELAS_CRITICAS_SEMPRE) expect(await k(t, null), t).toBe(true); // crítica pela TABELA mesmo sem verbo (o fn_audit decide cedo, antes de calcular o verbo)
        expect(await k("parcelas", null)).toBe(false);
        expect(await k("modelos", "fechou_custo")).toBe(true);
        expect(await k("cad", "fechou_custo")).toBe(false);
      });
    });
  });

  describe("IMMUTABLE de verdade (a função não depende de configuração, hora nem sessão)", () => {
    it("o corpo das IMMUTABLE não usa nada STABLE/VOLATILE (current_setting, to_jsonb, jsonb_build_object, now, random, auth.*)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        for (const sig of [SIG.verbo, SIG.vira, SIG.critica, SIG.ficha]) {
          const src = (await um<{ s: string }>(c, `SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)`, [sig])).s;
          const sem = src.replace(/--[^\n]*/g, "");
          expect(sem, sig).not.toMatch(/current_setting|set_config|to_jsonb|jsonb_build_object|to_json\(|row_to_json|\bnow\s*\(|clock_timestamp|statement_timestamp|transaction_timestamp|random|gen_random|auth\.|txid_|pg_backend|current_user|session_user|to_char|to_timestamp|::timestamp|::date\b/i);
          // não lê tabela nenhuma (IMMUTABLE com SELECT numa tabela é mentira de volatilidade)
          expect(sem, `${sig}: lê tabela`).not.toMatch(/\bFROM\s+(public\.)?[a-z_]+\s*(WHERE|;|\)|$)/i);
        }
      });
    });

    it("o resultado não muda com timezone, datestyle, search_path nem standard_conforming_strings; 2 chamadas iguais = iguais", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const dados = JSON.stringify({ custo_fechado_em: { de: null, para: "2026-12-18T10:00:00+00:00" }, status_desenvolvimento: { de: "cad", para: "pcp" } });
        const rodada = async () => ({
          v: (await um<{ v: string }>(c, `SELECT public._audit_verbo('modelos', 'editar', $1::jsonb) AS v`, [dados])).v,
          k: (await um<{ k: boolean }>(c, `SELECT public._audit_critica('modelos', 'fechou_custo') AS k`)).k,
          f: (await um<{ f: unknown }>(c, `SELECT public._audit_ficha('{"nome":"A","valor":10,"foto_url":["x"],"vazio":null}'::jsonb) AS f`)).f,
        });
        const base = await rodada();
        expect(base).toEqual(await rodada());
        for (const sql of [
          "SET LOCAL timezone = 'Asia/Tokyo'", "SET LOCAL datestyle = 'SQL, DMY'", "SET LOCAL search_path = pg_catalog",
          "SET LOCAL standard_conforming_strings = off", "SET LOCAL intervalstyle = 'iso_8601'", "SET LOCAL extra_float_digits = 3",
        ]) {
          await c.query(sql);
          expect(await rodada(), sql).toEqual(base);
        }
        expect(base.v).toBe("fechou_custo");
      });
    });
  });

  // ───────────────────────── autor ─────────────────────────
  describe("_audit_autor (D1, RF-1)", () => {
    it("login comum: a pessoa do JWT (claims OU a GUC antiga de sub); nome = nome do cadastro; o cabeçalho NÃO vale", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoLogin(c, UA);
        expect(await autor(c)).toEqual({ user_id: UA, nome: "Pessoa AUDG A", origem: "pessoa", motivo: null, salvar_id: null });
        // a GUC antiga `request.jwt.claim.sub` (sem `claims`) também identifica
        await semClaims(c);
        await c.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [UB]);
        expect(await autor(c)).toEqual({ user_id: UB, nome: "Pessoa AUDG B", origem: "pessoa", motivo: null, salvar_id: null });
        await c.query("SELECT set_config('request.jwt.claim.sub', '', true)");
      });
    });

    it("RF-1: usuário logado que manda o cabeçalho de OUTRA pessoa sai com o auth.uid() dele; anon + cabeçalho vira sistema (cabeçalho ignorado); salvar_id também ignorado", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoLogin(c, UA);
        await setHeaders(c, { "x-sistrama-ator": UB, "x-sistrama-salvar": SV });
        expect(await autor(c)).toEqual({ user_id: UA, nome: "Pessoa AUDG A", origem: "pessoa", motivo: null, salvar_id: null });
        await setClaims(c, { role: "anon" });
        expect(await autor(c)).toEqual({ user_id: null, nome: "Sistema (não identificado)", origem: "sistema", motivo: "não identificado", salvar_id: null });
        // `role` forjado dentro de um login com sub também não promove o cabeçalho: o sub vence
        await setClaims(c, { sub: UA, role: "service_role" });
        expect((await autor(c)).user_id).toBe(UA);
      });
    });

    it("chave de serviço + cabeçalho válido: a pessoa do cabeçalho e o id do clique; sem cabeçalho: Sistema (servidor)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoServico(c, { ator: UB, salvar: SV });
        expect(await autor(c)).toEqual({ user_id: UB, nome: "Pessoa AUDG B", origem: "pessoa", motivo: null, salvar_id: SV });
        await comoServico(c, {});
        expect(await autor(c)).toEqual({ user_id: null, nome: "Sistema (servidor)", origem: "sistema", motivo: "servidor", salvar_id: null });
        // só o clique, sem ator: continua sistema, mas o clique agrupa
        await comoServico(c, { salvar: SV });
        expect(await autor(c)).toEqual({ user_id: null, nome: "Sistema (servidor)", origem: "sistema", motivo: "servidor", salvar_id: SV });
      });
    });

    it("sem claims (migration/psql/manutenção): Sistema (manutenção); app.audit_motivo declarado vira o motivo (aparado, no máx. 120); vazio = ausente", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        expect(await autor(c)).toEqual({ user_id: null, nome: "Sistema (manutenção)", origem: "sistema", motivo: "manutenção", salvar_id: null });
        await c.query("SELECT set_config('app.audit_motivo', '  Importacao de teste  ', true)");
        expect(await autor(c)).toEqual({ user_id: null, nome: "Sistema (Importacao de teste)", origem: "sistema", motivo: "Importacao de teste", salvar_id: null });
        await c.query("SELECT set_config('app.audit_motivo', $1, true)", ["x".repeat(300)]);
        expect((await autor(c)).motivo).toBe("x".repeat(120));
        await c.query("SELECT set_config('app.audit_motivo', '   ', true)");
        expect((await autor(c)).motivo).toBe("manutenção");
        await c.query("SELECT set_config('app.audit_motivo', '', true)");
        // o motivo declarado vale também para a chave de serviço sem cabeçalho, mas NUNCA tira uma pessoa identificada
        await semeia(c);
        await c.query("SELECT set_config('app.audit_motivo', 'Reprocesso', true)");
        await comoServico(c, {});
        expect((await autor(c)).motivo).toBe("Reprocesso");
        await comoLogin(c, UA);
        expect(await autor(c)).toMatchObject({ user_id: UA, origem: "pessoa", motivo: null });
        await c.query("SELECT set_config('app.audit_motivo', '', true)");
      });
    });

    it("cabeçalho ausente, vazio, não-JSON, lixo ou uuid inválido NÃO quebra e cai em Sistema (servidor); claims vazias ('' e {} e sub vazio) = ausente", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await setClaims(c, { role: "service_role" });
        for (const h of [null, "", "{}", "[]", "isto não é json", '{"x-sistrama-ator": ""}', '{"x-sistrama-ator": "nao-e-uuid"}', '{"x-sistrama-ator": 5}', '{"x-sistrama-salvar": "lixo"}', "null", '"texto"']) {
          await setHeaders(c, h);
          const a = await autor(c);
          expect(a, `header ${h}`).toEqual({ user_id: null, nome: "Sistema (servidor)", origem: "sistema", motivo: "servidor", salvar_id: null });
        }
        for (const cl of ["", "{}", "[]", '{"sub":""}', "lixo", "null"]) {
          await setHeaders(c, null);
          await setClaims(c, cl);
          const a = await autor(c);
          expect(a.origem, `claims ${cl}`).toBe("sistema");
          expect(a.user_id, `claims ${cl}`).toBeNull();
        }
        // sub inválido (não-uuid) também não derruba a gravação
        await setClaims(c, { sub: "nao-e-uuid", role: "authenticated" });
        expect((await autor(c)).origem).toBe("sistema");
      });
    });

    it("cabeçalho com pessoa que NÃO existe em users não vira autor calado: Sistema (servidor: autor desconhecido); login com sub sem linha em users segue pessoa (nome nulo, como sempre foi)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        const FANTASMA = UID(77);
        await comoServico(c, { ator: FANTASMA, salvar: SV });
        expect(await autor(c)).toEqual({ user_id: null, nome: "Sistema (servidor: autor desconhecido)", origem: "sistema", motivo: "servidor: autor desconhecido", salvar_id: SV });
        await comoLogin(c, FANTASMA);
        expect(await autor(c)).toEqual({ user_id: FANTASMA, nome: null, origem: "pessoa", motivo: null, salvar_id: null });
      });
    });
  });

  // ───────────────────────── fn_audit: o que passa a gravar ─────────────────────────
  describe("fn_audit (620000): colunas novas, ficha do excluído, silêncio", () => {
    it("INSERT/UPDATE de card: verbo, modelo_id, rótulo e autor (pessoa pelo cabeçalho) nas colunas novas; as 5 colunas de antes seguem como o fn_audit antigo gravava", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoServico(c, { ator: UA, salvar: SV });
        await cardNovo(c, "Vestido AUDG", CARD, false);
        const [criou] = await linhas(c, "modelos", CARD);
        expect(criou).toMatchObject({ acao: "criar", entidade: "Modelo", tabela: "modelos", registro_id: CARD, descricao: 'Criou Modelo "Vestido AUDG"', dados: null, tenant_id: T });
        expect(criou).toMatchObject({ verbo: "criou", modelo_id: CARD, rotulo: "Vestido AUDG", origem: "pessoa", motivo: null, user_id: UA, user_nome: "Pessoa AUDG A", salvar_id: SV });
        await c.query(`UPDATE public.modelos SET nome = 'Vestido AUDG 2' WHERE id = $1`, [CARD]);
        const e = await ultima(c, "modelos", CARD);
        expect(e).toMatchObject({ acao: "editar", verbo: "editou", descricao: 'Editou Modelo "Vestido AUDG 2"', modelo_id: CARD, rotulo: "Vestido AUDG 2" });
        expect(e.dados).toEqual({ nome: { de: "Vestido AUDG", para: "Vestido AUDG 2" } });
      });
    });

    it("sem claims a linha é do sistema (manutenção); chave de serviço sem cabeçalho = servidor; ator desconhecido = servidor: autor desconhecido; user_id E user_nome ficam NULOS nos 3 (quem diz \"Sistema (motivo)\" é a leitura, por origem + motivo)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await cardNovo(c, "Sem claims");
        expect(await ultima(c, "modelos", CARD)).toMatchObject({ origem: "sistema", motivo: "manutenção", user_id: null, user_nome: null });
        await comoServico(c, {});
        await c.query(`UPDATE public.modelos SET nome = 'Servidor' WHERE id = $1`, [CARD]);
        expect(await ultima(c, "modelos", CARD)).toMatchObject({ origem: "sistema", motivo: "servidor", user_id: null, user_nome: null });
        await comoServico(c, { ator: UID(78) });
        await c.query(`UPDATE public.modelos SET nome = 'Fantasma' WHERE id = $1`, [CARD]);
        expect(await ultima(c, "modelos", CARD)).toMatchObject({ origem: "sistema", motivo: "servidor: autor desconhecido", user_id: null, user_nome: null });
      });
    });

    it("I2(b): com origem = sistema o user_nome fica NULO também em _audit_evento_secao e _audit_acao (como as linhas de antes); com pessoa o nome vai; _audit_autor() continua devolvendo o texto \"Sistema (motivo)\"", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await cardNovo(c, "Nome nulo");
        const rid = UID(620);
        // sem claims: manutenção
        expect(await autor(c)).toMatchObject({ nome: "Sistema (manutenção)", origem: "sistema" });
        await c.query(`SELECT public._audit_evento_secao($1, $2, 'Ficha', 'modelo_bom', '{"a":{"de":1,"para":2}}'::jsonb)`, [CARD, T]);
        await c.query(`SELECT public._audit_acao('editou', 'CAD', 'cad', $1, $2, 'Editou', NULL)`, [rid, T]);
        expect(await ultima(c, "modelo_bom", CARD)).toMatchObject({ origem: "sistema", motivo: "manutenção", user_id: null, user_nome: null });
        expect(await ultima(c, "cad", rid)).toMatchObject({ origem: "sistema", motivo: "manutenção", user_id: null, user_nome: null });
        // chave de serviço sem cabeçalho
        await comoServico(c, {});
        await c.query(`SELECT public._audit_evento_secao($1, $2, 'Ficha', 'modelo_bom', '{"a":{"de":2,"para":3}}'::jsonb)`, [CARD, T]);
        await c.query(`SELECT public._audit_acao('editou', 'CAD', 'cad', $1, $2, 'Editou', NULL)`, [rid, T]);
        expect(await ultima(c, "modelo_bom", CARD)).toMatchObject({ origem: "sistema", motivo: "servidor", user_nome: null });
        expect(await ultima(c, "cad", rid)).toMatchObject({ origem: "sistema", motivo: "servidor", user_nome: null });
        // com pessoa o nome grava
        await comoServico(c, { ator: UA });
        await c.query(`SELECT public._audit_evento_secao($1, $2, 'Ficha', 'modelo_bom', '{"a":{"de":3,"para":4}}'::jsonb)`, [CARD, T]);
        await c.query(`SELECT public._audit_acao('editou', 'CAD', 'cad', $1, $2, 'Editou', NULL)`, [rid, T]);
        expect(await ultima(c, "modelo_bom", CARD)).toMatchObject({ origem: "pessoa", user_id: UA, user_nome: "Pessoa AUDG A" });
        expect(await ultima(c, "cad", rid)).toMatchObject({ origem: "pessoa", user_id: UA, user_nome: "Pessoa AUDG A" });
      });
    });

    it("verbo pela mudança de campo, em tabelas que JÁ têm o gatilho: modelos.lancado = lancou/desfez_lancamento, status = mudou_etapa; precedência (lacrado vence lancado); um UPDATE que não muda nada continua sem linha", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoServico(c, { ator: UA });
        await cardNovo(c, "Verbo AUDG", CARD, false);
        const n0 = (await linhas(c, "modelos", CARD)).length;
        await c.query(`UPDATE public.modelos SET nome = nome WHERE id = $1`, [CARD]); // nada mudou
        expect((await linhas(c, "modelos", CARD)).length).toBe(n0);
        await c.query(`UPDATE public.modelos SET lancado = true WHERE id = $1`, [CARD]);
        let l = await ultima(c, "modelos", CARD);
        expect(l).toMatchObject({ acao: "editar", verbo: "lancou", user_id: UA });
        expect(l.dados).toEqual({ lancado: { de: false, para: true } });
        await c.query(`UPDATE public.modelos SET lancado = false WHERE id = $1`, [CARD]);
        expect(await ultima(c, "modelos", CARD)).toMatchObject({ verbo: "desfez_lancamento" });
        await c.query(`UPDATE public.modelos SET status_planejamento = 'aprovado' WHERE id = $1`, [CARD]);
        expect(await ultima(c, "modelos", CARD)).toMatchObject({ verbo: "mudou_etapa" });
        await c.query(`UPDATE public.modelos SET lancado = true, lacrado = true WHERE id = $1`, [CARD]);
        l = await ultima(c, "modelos", CARD);
        expect(l.verbo).toBe("fechou_lacrado"); // vários campos de uma vez: lacrado vence lancado
      });
    });

    it("D8: excluir grava a FICHA {campo:{de:valor,para:null}} (sem id/tenant/carimbos/nulos/textos enormes); verbo excluiu; RF-9: a tela antiga abre a ficha sem quebrar", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoServico(c, { ator: UA });
        await cardNovo(c, "Excluir AUDG");
        await c.query(`DELETE FROM public.modelos WHERE id = $1`, [CARD]);
        const l = await ultima(c, "modelos", CARD);
        expect(l).toMatchObject({ acao: "excluir", verbo: "excluiu", descricao: 'Excluiu Modelo "Excluir AUDG"', modelo_id: CARD });
        const ficha = l.dados as Record<string, { de: unknown; para: unknown }>;
        expect(ficha.nome).toEqual({ de: "Excluir AUDG", para: null });
        expect(ficha.origem).toEqual({ de: "interno", para: null });
        for (const k of ["id", "tenant_id", "created_at", "updated_at", "rev", "plan_rev"]) expect(ficha, k).not.toHaveProperty(k);
        for (const [k, v] of Object.entries(ficha)) {
          expect(v.para, k).toBeNull();
          expect(v.de, `${k}: nulo na ficha`).not.toBeNull();
        }
        // RF-9: o formato `{campo:{de,para}}` é o que a tela antiga (audit-legivel / auditoria.tsx) já lê
        expect(ACAO_META.excluir).toBeTruthy();
        expect(() => coletarPares(ficha)).not.toThrow();
        for (const [k, v] of Object.entries(ficha)) {
          expect(typeof valLegivel(k, v.de, {}), k).toBe("string");
          expect(valLegivel(k, v.para, {}), `${k} para`).toBe("—");
          expect(typeof campoLabel(k)).toBe("string");
        }
      });
    });

    it("D8/M7: ficha GUARDA os 2000 primeiros caracteres de um texto maior; pula objeto/array > 2048 bytes e campos de foto/arquivo; escalares e pequenos entram", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const f = (await um<{ f: any }>(
          c,
          `SELECT public._audit_ficha(jsonb_build_object('nome','A','qtd',3,'ok',false,'longo',repeat('x',2001),'curto',repeat('y',2000),
                  'lista', (SELECT jsonb_agg(g) FROM generate_series(1,5) g), 'grande', (SELECT jsonb_agg(repeat('z',50)) FROM generate_series(1,60)),
                  'foto_url', jsonb_build_array('a.jpg'), 'anexos', jsonb_build_object('a',1), 'vazio', NULL::text, 'id', gen_random_uuid(), 'rev', 4)) AS f`,
        )).f;
        expect(Object.keys(f).sort()).toEqual(["curto", "longo", "lista", "nome", "ok", "qtd"].sort());
        expect(f.ok).toEqual({ de: false, para: null });
        expect(f.longo).toEqual({ de: "x".repeat(2000), para: null }); // texto de 2001: ficam os 2000 primeiros (a observação longa do excluído não some)
        expect(f.curto).toEqual({ de: "y".repeat(2000), para: null }); // exatamente 2000: inteiro
        // aspas, barra, quebra de linha e acento no texto longo passam inteiros até o corte (o jsonb escapa)
        const g = (await um<{ f: any }>(c, `SELECT public._audit_ficha(jsonb_build_object('obs', E'a"b\\\\c\\nd' || repeat('é', 2100))) AS f`)).f;
        expect(g.obs.de).toBe(('a"b\\c\nd' + "é".repeat(2100)).slice(0, 2000));
        expect(g.obs.de).toHaveLength(2000);
        expect(g.obs.para).toBeNull();
        expect((await um<{ f: unknown }>(c, `SELECT public._audit_ficha('{"id":"x","rev":1,"a":null}'::jsonb) AS f`)).f).toBeNull();
        expect((await um<{ f: unknown }>(c, `SELECT public._audit_ficha(NULL) AS f`)).f).toBeNull();
        expect((await um<{ f: unknown }>(c, `SELECT public._audit_ficha('[1,2]'::jsonb) AS f`)).f).toBeNull();
      });
    });

    it("app.audit_silencio cala SÓ a tabela nomeada (lista com vírgula vale; nome parecido não); crítica também pode ser calada; vazio = não cala", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoServico(c, { ator: UA });
        await cardNovo(c, "Silêncio");
        const n0 = (await linhas(c, "modelos", CARD)).length;
        await c.query("SELECT set_config('app.audit_silencio', 'modelos', true)");
        await c.query(`UPDATE public.modelos SET nome = 'S1' WHERE id = $1`, [CARD]);
        expect((await linhas(c, "modelos", CARD)).length).toBe(n0);
        // outra tabela, na mesma txn, segue gravando
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'dashboard_colecao', true, false)`, [UB, T]);
        expect((await linhas(c, "user_permissions", null)).length).toBeGreaterThan(0);
        // nome parecido não cala; lista com vírgula cala as duas
        await c.query("SELECT set_config('app.audit_silencio', 'modelo,colecoes', true)");
        await c.query(`UPDATE public.modelos SET nome = 'S2' WHERE id = $1`, [CARD]);
        expect((await linhas(c, "modelos", CARD)).length).toBe(n0 + 1);
        await c.query("SELECT set_config('app.audit_silencio', 'user_permissions,modelos', true)");
        const np = (await linhas(c, "user_permissions", null)).length;
        await c.query(`UPDATE public.user_permissions SET pode_editar = true WHERE user_id = $1 AND pagina = 'dashboard_colecao'`, [UB]);
        expect((await linhas(c, "user_permissions", null)).length).toBe(np); // crítica, mas calada de propósito (a função do servidor grava o registro dela)
        await c.query("SELECT set_config('app.audit_silencio', '', true)");
        await c.query(`UPDATE public.modelos SET nome = 'S3' WHERE id = $1`, [CARD]);
        expect((await linhas(c, "modelos", CARD)).length).toBe(n0 + 2);
      });
    });

    it("tabela crítica sem erro grava normalmente: user_permissions (qualquer verbo) e verbo editou/criou/excluiu com o autor do cabeçalho", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await comoServico(c, { ator: UA, salvar: SV });
        await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'dashboard_colecao', true, false)`, [UB, T]);
        await c.query(`UPDATE public.user_permissions SET pode_editar = true WHERE user_id = $1 AND pagina = 'dashboard_colecao'`, [UB]);
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = 'dashboard_colecao'`, [UB]);
        const ls = (await linhas(c, "user_permissions", null)).filter((x) => x.user_id === UA);
        expect(ls.map((x) => x.verbo)).toEqual(["criou", "editou", "excluiu"]);
        expect(ls.every((x) => x.origem === "pessoa" && x.salvar_id === SV)).toBe(true);
        expect(ls[2].dados).toMatchObject({ pagina: { de: "dashboard_colecao", para: null }, pode_editar: { de: true, para: null } });
      });
    });

    // Aviso 1 da revisão: a Task 3 liga o gatilho em mais tabelas; o nome legível da entidade já vem na 620000 (as 33 de hoje não mudam de texto).
    const ENTIDADES_NOVAS: [string, string][] = [
      ["colecoes", "Coleção"], ["ocs_etiqueta", "OC de Insumo"], ["ocs_p_acabado", "OC de Produto Acabado"], ["ocs_importado", "OC de Importado"],
      ["ocs_tecido_itens", "Item da OC de Tecido"], ["ocs_aviamento_itens", "Item da OC de Aviamento"], ["ocs_etiqueta_itens", "Item da OC de Insumo"],
      ["ocs_p_acabado_itens", "Item da OC de Produto Acabado"], ["ocs_importado_itens", "Item da OC de Importado"],
      ["produtos_acabados", "Produto Acabado"], ["produtos_importados", "Produto Importado"], ["papeis", "Papel"], ["papel_permissoes", "Permissões do Papel"],
      ["variantes_tecido", "Cor do Tecido"], ["variantes_aviamento", "Cor do Aviamento"], ["variantes_etiqueta", "Cor do Insumo"],
      ["modelo_servico_mo", "Mão de Obra (Serviço)"], ["cores", "Cor"], ["cores_apelido", "Apelido de Cor"],
      ["categorias_tecido", "Categoria de Tecido"], ["categorias_aviamento", "Categoria de Aviamento"], ["categorias_produto", "Categoria de Produto"],
      ["categorias_fornecedor", "Categoria de Fornecedor"], ["categorias_terceirizado", "Categoria de Serviço"],
      ["subcategorias_tecido", "Subcategoria de Tecido"], ["subcategorias_aviamento", "Subcategoria de Aviamento"],
      ["subcategorias1_produto", "Subcategoria 1 de Produto"], ["subcategorias2_produto", "Subcategoria 2 de Produto"],
      ["tipos_colaborador", "Tipo de Colaborador"], ["tipos_insumo", "Tipo de Insumo"], ["grupos_produto", "Grupo de Produto"], ["linhas", "Linha"],
      ["materiais_aviamento", "Material de Aviamento"],
    ];
    /** Tabela TEMPORÁRIA com o nome da tabela real (some no ROLLBACK): o gatilho passa a ver TG_TABLE_NAME = esse nome, sem tocar a tabela de verdade. */
    async function tabelaTemp(c: Client, nome: string, colunas: string): Promise<void> {
      await c.query(`CREATE TEMP TABLE pg_temp."${nome}" (${colunas})`);
      await c.query(`CREATE TRIGGER trg_audg_tmp AFTER INSERT OR UPDATE OR DELETE ON pg_temp."${nome}" FOR EACH ROW EXECUTE FUNCTION public.fn_audit()`);
    }
    const largaTemp = (c: Client, nome: string) => c.query(`DROP TABLE pg_temp."${nome}"`);

    it("Aviso 1: as tabelas que a Task 3 vai ligar já têm nome legível de entidade ('Coleção', 'OC de Insumo', 'Item da OC de Tecido', …); a descrição usa o mesmo nome", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        const erros: string[] = [];
        for (const [tabela, nome] of ENTIDADES_NOVAS) {
          await tabelaTemp(c, tabela, "id uuid, tenant_id uuid, nome text");
          await c.query(`INSERT INTO pg_temp."${tabela}" (id, tenant_id, nome) VALUES ($1, $2, 'Rotulo X')`, [UID(700), T]);
          const l = (await c.query(`SELECT entidade, descricao FROM public.audit_log WHERE tabela = $1 AND registro_id = $2`, [tabela, UID(700)])).rows[0];
          if (!l) erros.push(`${tabela}: sem linha`);
          else if (l.entidade !== nome || l.descricao !== `Criou ${nome} "Rotulo X"`) erros.push(`${tabela}: entidade ${l.entidade} / ${l.descricao}`);
          await largaTemp(c, tabela);
        }
        expect(erros).toEqual([]);
      });
    });

    it("Aviso 1: as 27 entidades de hoje seguem com o MESMO texto, byte a byte (cada linha `WHEN '…' THEN '…'` do fn_audit de antes está igual no novo); tabela fora da lista continua com o nome cru", async () => {
      await withTx(async (c) => {
        if (!temArquivos()) return;
        await noAntes(c);
        const antes = (await um<{ d: string }>(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [SIG.fnAudit])).d;
        const velhas = antes.split("\n").filter((l) => /^\s+WHEN '[a-z_0-9]+' THEN '.*'$/.test(l));
        expect(velhas.length).toBe(27);
        await aplica(c);
        const depois = (await um<{ d: string }>(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [SIG.fnAudit])).d.split("\n");
        for (const l of velhas) expect(depois, l).toContain(l);
        await semClaims(c);
        await tabelaTemp(c, "audg_sem_nome", "id uuid, tenant_id uuid");
        await c.query(`INSERT INTO pg_temp.audg_sem_nome (id, tenant_id) VALUES ($1, $2)`, [UID(701), T]);
        expect((await ultima(c, "audg_sem_nome")).entidade).toBe("audg_sem_nome");
      });
    });

    it("uuid protegido: id, tenant_id, modelo_id e cad_id que NÃO são uuid viram NULO (a linha grava, sem erro e sem audit_falhas) — também no ramo de user_roles e de tenants", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        await tabelaTemp(c, "audg_texto", "id text, tenant_id text, modelo_id text, cad_id text, nome text");
        await c.query(`INSERT INTO pg_temp.audg_texto VALUES ('nao-uuid', 'tambem-nao', 'x', 'y', 'Texto A')`);
        await c.query(`UPDATE pg_temp.audg_texto SET nome = 'Texto B'`);
        await c.query(`DELETE FROM pg_temp.audg_texto`);
        const ls = (await c.query(`SELECT acao, registro_id, tenant_id, modelo_id, rotulo FROM public.audit_log WHERE tabela = 'audg_texto' ORDER BY ctid`)).rows;
        expect(ls.map((l) => l.acao)).toEqual(["criar", "editar", "excluir"]);
        for (const l of ls) expect(l).toMatchObject({ registro_id: null, tenant_id: null, modelo_id: null });
        // cad_id que não é uuid (sem modelo_id na linha): a busca do card não é feita e não dá erro
        await tabelaTemp(c, "audg_texto2", "id uuid, tenant_id uuid, cad_id text");
        await c.query(`INSERT INTO pg_temp.audg_texto2 VALUES ($1, $2, 'lixo')`, [UID(702), T]);
        expect(await ultima(c, "audg_texto2", UID(702))).toMatchObject({ modelo_id: null, registro_id: UID(702), tenant_id: T });
        // user_roles (tabela CRÍTICA, resolve a loja pelo user_id) e tenants (a loja é o próprio id)
        await tabelaTemp(c, "user_roles", "user_id text, role text");
        await c.query(`INSERT INTO pg_temp.user_roles VALUES ('nao-uuid', 'user')`);
        expect(await ultima(c, "user_roles")).toMatchObject({ tenant_id: null, registro_id: null, acao: "criar" });
        await largaTemp(c, "user_roles");
        await tabelaTemp(c, "tenants", "id text, nome text");
        await c.query(`INSERT INTO pg_temp.tenants VALUES ('nao-uuid', 'Loja X')`);
        expect(await ultima(c, "tenants")).toMatchObject({ tenant_id: null, registro_id: null });
        expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public.audit_falhas`)).n).toBe(0);
      });
    });
  });

  // ───────────────────────── RF-6: o que já existe NÃO muda ─────────────────────────
  describe("RF-6: ANTES × DEPOIS — as linhas de INSERT/UPDATE e os leitores antigos ficam iguais", () => {
    /** A mesma sequência de gravações, como um super admin logado (mesmo autor nos dois lados) ou, com `semLogin`, como script de manutenção (sem claims). */
    async function sequencia(c: Client, ids: { card: string; tmp: string }, semLogin = false): Promise<void> {
      if (semLogin) await semClaims(c);
      else await comoUsuario(c, UT);
      await c.query(`INSERT INTO public.modelos (id, tenant_id, nome, origem, status_planejamento) VALUES ($1, $2, 'AUDG seq', 'interno', 'planejado')`, [ids.card, T]);
      await c.query(`UPDATE public.modelos SET nome = 'AUDG seq 2' WHERE id = $1`, [ids.card]);
      await c.query(`UPDATE public.modelos SET nome = 'AUDG seq 3' WHERE id = $1`, [ids.card]);
      await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'dashboard_colecao', true, false)`, [UB, T]);
      await c.query(`UPDATE public.user_permissions SET pode_editar = true WHERE user_id = $1 AND pagina = 'dashboard_colecao'`, [UB]);
      await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = 'dashboard_colecao'`, [UB]);
      await c.query(`INSERT INTO public.modelos (id, tenant_id, nome, origem, status_planejamento) VALUES ($1, $2, 'AUDG tmp', 'interno', 'planejado')`, [ids.tmp, T]);
      await c.query(`DELETE FROM public.modelos WHERE id = $1`, [ids.tmp]);
    }
    const ANTIGAS = "acao, entidade, tabela, registro_id, descricao, dados, tenant_id, user_id, user_nome, created_at";

    it("mesma sequência no ANTES e no DEPOIS: INSERT e UPDATE com as 9 colunas de antes byte a byte iguais; DELETE só muda o `dados` (a ficha); nada some nem aparece", async () => {
      await withTx(async (c) => {
        if (!temArquivos()) return; // sem a migration não há "depois" para comparar (o vermelho vem dos outros casos)
        await semeia(c);
        const ids = { card: UID(510), tmp: UID(511) };
        await noAntes(c);
        await aplicaAudg(c, "610000", { pular600: true }); // as colunas existem nos dois lados (só a função muda)
        await zeraTravas(c);
        await c.query("SAVEPOINT rf6");
        await sequencia(c, ids);
        const antes = (await c.query(`SELECT ${ANTIGAS} FROM public.audit_log WHERE created_at = now() AND tenant_id = $1 AND tabela IN ('modelos', 'user_permissions') ORDER BY tabela, acao, descricao, dados::text`, [T])).rows;
        await c.query("ROLLBACK TO SAVEPOINT rf6");
        await aplica(c);
        await sequencia(c, ids);
        const depois = (await c.query(`SELECT ${ANTIGAS} FROM public.audit_log WHERE created_at = now() AND tenant_id = $1 AND tabela IN ('modelos', 'user_permissions') ORDER BY tabela, acao, descricao, dados::text`, [T])).rows;
        expect(antes.length).toBeGreaterThanOrEqual(8);
        expect(depois.length).toBe(antes.length);
        const norm = (r: any) => ({ ...r, dados: r.acao === "excluir" ? "(ficha)" : r.dados, registro_id: r.tabela === "user_permissions" ? "(id sorteado)" : r.registro_id });
        expect(depois.map(norm)).toEqual(antes.map(norm));
        // o DELETE: antes `dados` nulo; depois a ficha
        for (let i = 0; i < antes.length; i++) {
          if (antes[i].acao !== "excluir") continue;
          expect(antes[i].dados, `antes ${i}`).toBeNull();
          expect(depois[i].dados, `depois ${i}`).not.toBeNull();
        }
      });
    });

    it("historico_modelo(card) devolve o MESMO resultado com o fn_audit antigo e com o novo (gêmeo por created_at e `dados ? 'status_desenvolvimento'` intactos)", async () => {
      await withTx(async (c) => {
        if (!temArquivos()) return;
        await semeia(c);
        await noAntes(c);
        await aplicaAudg(c, "610000", { pular600: true });
        await zeraTravas(c);
        const ids = { card: UID(520), tmp: UID(521) };
        const ler = async () => {
          await comoUsuario(c, UT);
          return JSON.stringify((await c.query(`SELECT public.historico_modelo($1) AS h`, [ids.card])).rows[0].h);
        };
        await c.query("SAVEPOINT h");
        await sequencia(c, ids);
        await c.query(`UPDATE public.modelos SET status_desenvolvimento = 'cad' WHERE id = $1`, [ids.card]).catch(() => undefined);
        const antes = await ler();
        await c.query("ROLLBACK TO SAVEPOINT h");
        await aplica(c);
        await sequencia(c, ids);
        await c.query(`UPDATE public.modelos SET status_desenvolvimento = 'cad' WHERE id = $1`, [ids.card]).catch(() => undefined);
        const depois = await ler();
        const ord = (j: string) => (JSON.parse(j) as unknown[]).map((x) => JSON.stringify(x)).sort();
        expect(ord(antes).length).toBeGreaterThan(3);
        expect(ord(depois)).toEqual(ord(antes)); // mesma hora (txn) em todas as linhas: a ORDEM dos empates não é contrato, o CONJUNTO é
      });
    });

    it("I2(b): SEM login (script de manutenção) o historico_modelo devolve o MESMO resultado antes e depois — `quem` continua nulo e as 9 colunas de antes (user_nome nulo) idênticas", async () => {
      await withTx(async (c) => {
        if (!temArquivos()) return;
        await semeia(c);
        await noAntes(c);
        await aplicaAudg(c, "610000", { pular600: true });
        await zeraTravas(c);
        const ids = { card: UID(525), tmp: UID(526) };
        const ler = async () => {
          const h = JSON.stringify((await c.query(`SELECT public.historico_modelo($1) AS h`, [ids.card])).rows[0].h);
          const cols = (await c.query(`SELECT ${ANTIGAS} FROM public.audit_log WHERE created_at = now() AND tenant_id = $1 AND tabela IN ('modelos', 'user_permissions') ORDER BY tabela, acao, descricao, dados::text`, [T])).rows;
          return { h, cols };
        };
        await c.query("SAVEPOINT sl");
        await sequencia(c, ids, true);
        await c.query(`UPDATE public.modelos SET status_desenvolvimento = 'cad' WHERE id = $1`, [ids.card]).catch(() => undefined);
        await comoUsuario(c, UT);
        const antes = await ler();
        await semClaims(c);
        await c.query("ROLLBACK TO SAVEPOINT sl");
        await aplica(c);
        await sequencia(c, ids, true);
        await c.query(`UPDATE public.modelos SET status_desenvolvimento = 'cad' WHERE id = $1`, [ids.card]).catch(() => undefined);
        await comoUsuario(c, UT);
        const depois = await ler();
        const ord = (j: string) => (JSON.parse(j) as unknown[]).map((x) => JSON.stringify(x)).sort();
        expect(ord(antes.h).length).toBeGreaterThan(3);
        expect(ord(depois.h)).toEqual(ord(antes.h));
        const norm = (r: any) => ({ ...r, dados: r.acao === "excluir" ? "(ficha)" : r.dados, registro_id: r.tabela === "user_permissions" ? "(id sorteado)" : r.registro_id });
        expect(antes.cols.length).toBeGreaterThanOrEqual(8);
        expect(depois.cols.map(norm)).toEqual(antes.cols.map(norm));
        expect(antes.cols.every((r) => r.user_nome === null)).toBe(true); // sem login: o nome fica nulo nos dois lados
      });
    });

    it("os 3 extratos de estoque (tecido por variantes_tecido, aviamento, insumo) devolvem o MESMO JSON antes e depois, gravando NO MEIO sem login (OC recebida, CAD enviado) — cada extrato tem linhas e o tecido mostra a responsável 'Maria Recebedora'", async () => {
      await withTx(async (c) => {
        if (!temArquivos()) return;
        await semeia(c);
        await noAntes(c);
        await aplicaAudg(c, "610000", { pular600: true });
        await zeraTravas(c);
        const ID = { art: UID(530), vt: UID(531), oct: UID(532), av: UID(533), oca: UID(534), et: UID(535), oce: UID(536), card: UID(537), cad: UID(538) };
        /** as gravações do meio, SEM login: a mesma sequência nos dois lados */
        const grava = async () => {
          await semClaims(c);
          await c.query(`INSERT INTO public.artigos (id, tenant_id, nome, unidade_medida) VALUES ($1, $2, 'AUDG ext tecido', 'metro')`, [ID.art, T]);
          await c.query(`INSERT INTO public.variantes_tecido (id, tenant_id, artigo_id, nome_variante) VALUES ($1, $2, $3, 'AUDG VT')`, [ID.vt, T, ID.art]);
          await c.query(`INSERT INTO public.ocs_tecido (id, tenant_id, status, numero_pedido, data_entrega, recebimento_responsavel_nome) VALUES ($1, $2, 'encomendado', 'AUDG-EXT-T', '2026-02-01', 'Maria Recebedora')`, [ID.oct, T]);
          await c.query(`INSERT INTO public.ocs_tecido_itens (oc_tecido_id, artigo_id, variante_tecido_id, quantidade_pedida, quantidade_recebida) VALUES ($1, $2, $3, 50, 50)`, [ID.oct, ID.art, ID.vt]);
          await c.query(`UPDATE public.ocs_tecido SET status = 'recebido' WHERE id = $1`, [ID.oct]); // <- no meio: o gravador escreve a linha `status -> recebido`
          await c.query(`INSERT INTO public.aviamentos (id, tenant_id, codigo_nome) VALUES ($1, $2, 'AUDG ext aviamento')`, [ID.av, T]);
          await c.query(`INSERT INTO public.ocs_aviamento (id, tenant_id, status, numero_pedido, data_entrega) VALUES ($1, $2, 'encomendado', 'AUDG-EXT-A', '2026-02-02')`, [ID.oca, T]);
          await c.query(`INSERT INTO public.ocs_aviamento_itens (oc_aviamento_id, aviamento_id, quantidade_pedida, quantidade_recebida) VALUES ($1, $2, 50, 50)`, [ID.oca, ID.av]);
          await c.query(`UPDATE public.ocs_aviamento SET status = 'recebido' WHERE id = $1`, [ID.oca]);
          await c.query(`INSERT INTO public.etiquetas (id, tenant_id, nome, preco) VALUES ($1, $2, 'AUDG ext insumo', 1)`, [ID.et, T]);
          await c.query(`INSERT INTO public.ocs_etiqueta (id, tenant_id, status, numero_pedido, data_entrega) VALUES ($1, $2, 'encomendado', 'AUDG-EXT-I', '2026-02-03')`, [ID.oce, T]);
          await c.query(`INSERT INTO public.ocs_etiqueta_itens (oc_etiqueta_id, etiqueta_id, quantidade_pedida, quantidade_recebida) VALUES ($1, $2, 20, 20)`, [ID.oce, ID.et]);
          await c.query(`UPDATE public.ocs_etiqueta SET status = 'recebido' WHERE id = $1`, [ID.oce]);
          await c.query(`INSERT INTO public.modelos (id, tenant_id, nome, origem, status_planejamento) VALUES ($1, $2, 'AUDG ext card', 'interno', 'planejado')`, [ID.card, T]);
          await c.query(`UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1`, [ID.card]);
          await c.query(`INSERT INTO public.cad (id, tenant_id, modelo_id, enviado_corte) VALUES ($1, $2, $3, false)`, [ID.cad, T, ID.card]);
          await c.query(`INSERT INTO public.cad_aviamentos (cad_id, aviamento_id, numero, quantidade_separar) VALUES ($1, $2, 1, 10)`, [ID.cad, ID.av]);
          await c.query(`INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, quantidade_enviar) VALUES ($1, $2, 5)`, [ID.cad, ID.et]);
          await c.query(`UPDATE public.cad SET enviado_corte = true WHERE id = $1`, [ID.cad]); // <- no meio: a linha `enviado_corte -> true` que os extratos de aviamento e insumo leem
        };
        const ler = async () => {
          await comoUsuario(c, UT);
          const out: Record<string, string[]> = { tecido: [], aviamento: [], insumo: [] };
          for (const [fam, fn, id] of [["tecido", "estoque_extrato_tecido", ID.vt], ["aviamento", "estoque_extrato_aviamento", ID.av], ["insumo", "estoque_extrato_insumo", ID.et]] as const) {
            for (const r of (await c.query(`SELECT to_jsonb(t) AS e FROM public.${fn}($1) t`, [id])).rows) out[fam].push(JSON.stringify(r.e));
            out[fam].sort();
          }
          return out;
        };
        await c.query("SAVEPOINT ex");
        await grava();
        const antes = await ler();
        await semClaims(c);
        await c.query("ROLLBACK TO SAVEPOINT ex");
        await aplica(c);
        await grava();
        const depois = await ler();
        for (const fam of ["tecido", "aviamento", "insumo"] as const) {
          expect(antes[fam].length, `${fam}: o extrato tem linhas (senão a comparação é vazia)`).toBeGreaterThan(0);
          expect(depois[fam], fam).toEqual(antes[fam]);
        }
        expect(antes.tecido.some((j) => (JSON.parse(j) as { quem: string | null }).quem === "Maria Recebedora"), "tecido: quem recebeu").toBe(true);
        expect(depois.tecido.some((j) => (JSON.parse(j) as { quem: string | null }).quem === "Maria Recebedora"), "tecido: quem recebeu (depois)").toBe(true);
        // o gravador novo escreveu mesmo: a linha de recebimento da OC de tecido existe, do sistema, com nome nulo
        expect(await ultima(c, "ocs_tecido", ID.oct)).toMatchObject({ verbo: "recebeu", origem: "sistema", user_nome: null });
      });
    });
  });

  // ───────────────────────── _audit_evento_secao e _audit_acao ─────────────────────────
  describe("_audit_evento_secao (620000) e _audit_acao (610000)", () => {
    it("evento de seção: mesma linha de antes (editar, 'Editou <entidade>', dados = o diff) + verbo salvou, modelo, rótulo e autor; diff vazio/nulo/não-objeto não grava", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await cardNovo(c, "Seção AUDG");
        await comoServico(c, { ator: UA, salvar: SV });
        const diff = { "Tecido 1 · perda (%)": { de: 5, para: 8 } };
        const n0 = (await linhas(c, "modelo_bom", CARD)).length;
        await c.query(`SELECT public._audit_evento_secao($1, $2, 'Ficha de Tecidos', 'modelo_bom', $3::jsonb)`, [CARD, T, JSON.stringify(diff)]);
        for (const d of [null, "{}", "[1]", '"x"']) await c.query(`SELECT public._audit_evento_secao($1, $2, 'Ficha de Tecidos', 'modelo_bom', $3::jsonb)`, [CARD, T, d]);
        const ls = await linhas(c, "modelo_bom", CARD);
        expect(ls.length).toBe(n0 + 1);
        expect(ls[n0]).toMatchObject({
          acao: "editar", entidade: "Ficha de Tecidos", tabela: "modelo_bom", registro_id: CARD, descricao: "Editou Ficha de Tecidos", dados: diff, tenant_id: T,
          verbo: "salvou", modelo_id: CARD, rotulo: "Seção AUDG", origem: "pessoa", user_id: UA, user_nome: "Pessoa AUDG A", salvar_id: SV,
        });
      });
    });

    it("evento de seção de modelo inexistente: grava sem modelo_id/rótulo (nunca derruba); sem claims = Sistema (manutenção)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semClaims(c);
        const fant = UID(600);
        await c.query(`SELECT public._audit_evento_secao($1, $2, 'Ficha', 'modelo_bom', '{"a":{"de":1,"para":2}}'::jsonb)`, [fant, T]);
        expect(await ultima(c, "modelo_bom", fant)).toMatchObject({ modelo_id: null, rotulo: null, origem: "sistema", motivo: "manutenção", verbo: "salvou" });
      });
    });

    it("_audit_acao: grava a ação nomeada (verbo, ação, entidade, tabela, registro, descrição, dados) com o autor; crítico por tabela+verbo ou pelo parâmetro", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await semeia(c);
        await cardNovo(c, "Ação AUDG");
        await comoServico(c, { ator: UB, salvar: SV });
        const rid = UID(610);
        await c.query(`SELECT public._audit_acao('pagou', 'Parcela (a pagar)', 'parcelas', $1, $2, 'Pagou a parcela 1', '{"status":{"de":"a_pagar","para":"pago"}}'::jsonb)`, [rid, T]);
        expect(await ultima(c, "parcelas", rid)).toMatchObject({
          acao: "editar", entidade: "Parcela (a pagar)", tabela: "parcelas", registro_id: rid, descricao: "Pagou a parcela 1", verbo: "pagou", origem: "pessoa", user_id: UB, salvar_id: SV, tenant_id: T,
          modelo_id: null,
        });
        // criar/excluir mapeiam a ação; o registro do próprio card traz modelo_id e rótulo
        await c.query(`SELECT public._audit_acao('criou', 'Modelo', 'modelos', $1, $2, 'Criou', NULL)`, [CARD, T]);
        expect(await ultima(c, "modelos", CARD)).toMatchObject({ acao: "criar", verbo: "criou", modelo_id: CARD, rotulo: "Ação AUDG" });
        await c.query(`SELECT public._audit_acao('excluiu', 'X', 'cad', $1, $2, 'Excluiu', NULL)`, [UID(611), T]);
        expect(await ultima(c, "cad", UID(611))).toMatchObject({ acao: "excluir", verbo: "excluiu" });
      });
    });
  });

  // ───────────────────────── 600000 × gancho ─────────────────────────
  describe("ordem 600000 × delta 7 da Integração (gancho AUDG_TXN)", () => {
    it("a 600000 é a primeira da faixa; 660000 e 690000 ficam fora do gancho; db.ts liga o AUDG_TXN depois do LACRADO_TXN e pula a 600000 com INTEGRACAO_MIG_TXN", () => {
      expect(AUDG_ORDEM[0]).toBe("600000");
      expect(AUDG_FORA_DO_GANCHO).toEqual(["660000", "690000"]);
      expect(AUDG_ARQUIVOS["660000"].semTxn).toBe(true);
      const db = lerArquivo("tests/integration/db.ts");
      expect(db.indexOf("AUDG_TXN")).toBeGreaterThan(db.indexOf("LACRADO_TXN"));
      expect(db).toMatch(/pular600: process\.env\.INTEGRACAO_MIG_TXN === "1"/);
      // sem registro de md5 da Task 1 (o número é dela) e sem a 660000/690000 no padrão de `aplicaAudg`
      expect(AUDG_REG["600000"]).toBeUndefined();
    });

    it("reaplica600SeFaltar: depois de o delta 7 regravar as 2 funções (simulado pelo _down da 600000) a proteção volta; já viva = no-op", async () => {
      await withTx(async (c) => {
        const a600 = AUDG_ARQUIVOS["600000"];
        if (!existsSync(ROOT + a600.mig)) return;
        await aplicarArquivo(c, a600.mig);
        await zeraTravas(c);
        expect(await viva600(c)).toBe(true);
        await reaplica600SeFaltar(c); // viva: nada a fazer
        expect(await viva600(c)).toBe(true);
        const n = await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname <> '_auditoria_pode' AND prosrc ~ '_auditoria_pode'`);
        if (n.n !== "0") return; // a RPC da Task 4 já cita a auxiliar: o _down da 600000 recusa (de propósito); nada a simular
        await aplicarArquivo(c, a600.down); // = o que o delta 7 deixaria: as 2 funções sem a chave `auditoria`
        await zeraTravas(c);
        expect(await viva600(c)).toBe(false);
        await reaplica600SeFaltar(c);
        expect(await viva600(c)).toBe(true);
      });
    });

    it("com o gancho aplicado (610000 + 620000 vivas) `aplicaAudg` de novo é no-op e md5AudgSucessor aceita o pino antigo do fn_audit (63e5855f) e o DEPOIS", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const m0 = [await md5Vivo(c, SIG.fnAudit), await md5Vivo(c, SIG.eventoSecao), await md5Vivo(c, SIG.verbo)];
        await aplica(c);
        expect([await md5Vivo(c, SIG.fnAudit), await md5Vivo(c, SIG.eventoSecao), await md5Vivo(c, SIG.verbo)]).toEqual(m0);
        expect(md5AudgSucessor("fn_audit()", MD5_ANTES.fnAudit)).toEqual([MD5_ANTES.fnAudit, AUDG_REG["620000"]!.MD5[SIG.fnAudit].depois]);
        expect(md5AudgSucessor(SIG.eventoSecao, MD5_ANTES.eventoSecao)).toContain(AUDG_REG["620000"]!.MD5[SIG.eventoSecao].depois);
        expect(md5AudgSucessor(SIG.fnAudit, "0".repeat(32))).toEqual(["0".repeat(32)]);
        expect(md5AudgSucessor(SIG.verbo, "0".repeat(32))).toEqual(["0".repeat(32)]);
        expect(audgBlocos().length).toBeGreaterThan(0);
        expect(await existeFn(c, SIG.verbo)).toBe(true);
        expect(await tentaSql(c, "SELECT 1")).toBeNull();
      });
    });
  });

  // ───────────────────────── os inversos, as guardas e a idempotência ─────────────────────────
  describe("inversos, guardas e idempotência (610000, 620000)", () => {
    const erroAoAplicar = async (c: Client, rel: string): Promise<string | null> => {
      try {
        await aplicarArquivo(c, rel);
        return null;
      } catch (e: any) {
        return e.message as string;
      } finally {
        await zeraTravas(c);
      }
    };
    const md5s = async (c: Client) => [await md5Vivo(c, SIG.fnAudit), await md5Vivo(c, SIG.eventoSecao), await md5Vivo(c, SIG.verbo), await md5Vivo(c, SIG.autor), await md5Vivo(c, SIG.exige)];
    const estranha = (c: Client, sql: string) => c.query(sql);
    const GUC = "app.confirmo_apagar_auditoria_base";

    it("reaplicar a 610000 e a 620000 pelos PRÓPRIOS arquivos é no-op (md5 igual); a guarda recusa função existente com texto desconhecido e a chave já ligada, sem mudar nada", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const m0 = await md5s(c);
        expect(await erroAoAplicar(c, MIG610.mig)).toBeNull();
        expect(await erroAoAplicar(c, MIG620.mig)).toBeNull();
        expect(await md5s(c)).toEqual(m0);
        await estranha(c, `CREATE OR REPLACE FUNCTION public._audit_vira(_dados jsonb, _campo text) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public' AS $$ BEGIN RETURN NULL; END $$`);
        expect(await erroAoAplicar(c, MIG610.mig)).toMatch(/^audg610_texto: public\._audit_vira\(jsonb,text\)/);
        expect(await erroAoAplicar(c, MIG620.mig)).toMatch(/^audg620_610: public\._audit_vira\(jsonb,text\) com md5/);
      });
      await withTx(async (c) => {
        await aplica(c);
        await estranha(c, `CREATE OR REPLACE FUNCTION public.fn_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$ BEGIN RETURN NULL; END $$`);
        const m = await md5Vivo(c, SIG.fnAudit);
        expect(await erroAoAplicar(c, MIG620.mig)).toMatch(/^audg620_texto: public\.fn_audit com texto desconhecido/);
        expect(await md5Vivo(c, SIG.fnAudit)).toBe(m); // nada mudou
      });
      await withTx(async (c) => {
        if (!existsSync(ROOT + AUDG_ARQUIVOS["690000"].mig)) return;
        await aplica690(c);
        const m = await md5Vivo(c, SIG.exige);
        expect(await erroAoAplicar(c, MIG610.mig)).toMatch(/^audg610_chave_ligada:/);
        expect(await md5Vivo(c, SIG.exige)).toBe(m); // a chave segue ligada
      });
    });

    it("620000 sem a 610000 = recusada (audg620_610); a 610000 recusa coluna existente com tipo errado (audg610_coluna) e audit_falhas com outro formato (audg610_falhas)", async () => {
      await withTx(async (c) => {
        await dropBase(c);
        expect(await existeFn(c, SIG.verbo)).toBe(false);
        expect(await erroAoAplicar(c, MIG620.mig)).toMatch(/^audg620_610: public\._audit_vira\(jsonb,text\) ausente/);
      });
      await withTx(async (c) => {
        await dropBase(c);
        await c.query(`ALTER TABLE public.audit_log ADD COLUMN verbo integer`);
        expect(await erroAoAplicar(c, MIG610.mig)).toMatch(/^audg610_coluna: audit_log\.verbo ja existe com o tipo integer/);
      });
      await withTx(async (c) => {
        await dropBase(c);
        await c.query(`CREATE TABLE public.audit_falhas (id uuid, mensagem text)`);
        expect(await erroAoAplicar(c, MIG610.mig)).toMatch(/^audg610_falhas:/);
      });
    });

    it("620000_down: devolve os 2 textos de ANTES (md5 do plano), é idempotente, deixa a base da 610000 de pé, e a 620000 volta a subir; texto desconhecido = audg620d_texto; chave ligada = audg620d_690_viva", async () => {
      await withTx(async (c) => {
        await aplica(c);
        expect(await erroAoAplicar(c, MIG620.down)).toBeNull();
        expect(await md5Vivo(c, SIG.fnAudit)).toBe(MD5_ANTES.fnAudit);
        expect(await md5Vivo(c, SIG.eventoSecao)).toBe(MD5_ANTES.eventoSecao);
        expect(await erroAoAplicar(c, MIG620.down)).toBeNull(); // 2a vez = no-op
        expect(await md5Vivo(c, SIG.fnAudit)).toBe(MD5_ANTES.fnAudit);
        expect(await existeFn(c, SIG.verbo)).toBe(true); // a base fica
        // a ACL das 2 volta/continua fechada
        for (const sig of [SIG.fnAudit, SIG.eventoSecao]) {
          const a = await um<{ anon: boolean; auth: boolean; sr: boolean }>(c, `SELECT has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon, has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth, has_function_privilege('service_role', to_regprocedure($1), 'EXECUTE') AS sr`, [sig]);
          expect(a, sig).toEqual({ anon: false, auth: false, sr: true });
        }
        await aplica(c); // sobe de novo
        expect(await md5Vivo(c, SIG.fnAudit)).toBe(AUDG_REG["620000"]!.MD5[SIG.fnAudit].depois);
      });
      await withTx(async (c) => {
        await aplica(c);
        await estranha(c, `CREATE OR REPLACE FUNCTION public._audit_evento_secao(_modelo_id uuid, _tenant uuid, _entidade text, _tabela text, _diff jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$ BEGIN RETURN; END $$`);
        expect(await erroAoAplicar(c, MIG620.down)).toMatch(/^audg620d_texto: public\._audit_evento_secao com texto desconhecido/);
      });
      await withTx(async (c) => {
        if (!existsSync(ROOT + AUDG_ARQUIVOS["690000"].mig)) return;
        await aplica690(c);
        expect(await erroAoAplicar(c, MIG620.down)).toMatch(/^audg620d_690_viva:/);
        expect(await md5Vivo(c, SIG.fnAudit)).toBe(AUDG_REG["620000"]!.MD5[SIG.fnAudit].depois);
      });
    });

    it("610000_down é SÓ guarda: recusa com a 620000 viva (audg610d_620_viva) e com a chave ligada (audg610d_690_viva); depois do 620000_down passa e NADA some (colunas, tabela e funções ficam)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        expect(await erroAoAplicar(c, MIG610.down)).toMatch(/^audg610d_620_viva:/);
        expect(await erroAoAplicar(c, MIG620.down)).toBeNull();
        expect(await erroAoAplicar(c, MIG610.down)).toBeNull();
        expect(await existeFn(c, SIG.verbo)).toBe(true);
        expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_log' AND column_name IN ('verbo','modelo_id','rotulo','origem','motivo','salvar_id')`)).n).toBe(6);
        expect((await um<{ ok: boolean }>(c, `SELECT to_regclass('public.audit_falhas') IS NOT NULL AS ok`)).ok).toBe(true);
      });
      await withTx(async (c) => {
        if (!existsSync(ROOT + AUDG_ARQUIVOS["690000"].mig)) return;
        await aplica690(c);
        // as 2 gravadoras fora do texto da 620000 (o 620000_down já correu no mundo real) mas a chave ainda ligada: a 610 não pode ser desfeita nem apagada
        await estranha(c, `CREATE OR REPLACE FUNCTION public.fn_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$ BEGIN RETURN NULL; END $$`);
        await estranha(c, `CREATE OR REPLACE FUNCTION public._audit_evento_secao(_modelo_id uuid, _tenant uuid, _entidade text, _tabela text, _diff jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$ BEGIN RETURN; END $$`);
        expect(await erroAoAplicar(c, MIG610.down)).toMatch(/^audg610d_690_viva:/);
        await c.query("SELECT set_config($1, 'sim', false)", [GUC]);
        expect(await erroAoAplicar(c, MIG610.drop!)).toMatch(/^audg610x_690_viva:/);
      });
    });

    it("610000_down_drop: pede a confirmação de sessão, recusa com a 620000 viva, com função que cita as novas, com índice nas colunas; confirmado e na ordem, APAGA 7 funções + audit_falhas + 6 colunas e a ida volta a subir", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await tiraLeituraSeViva(c);
        await desfazAudgDepoisDe(c, "620000"); // com o gancho, os blocos seguintes (a passagem do passado cita _audit_verbo...) travariam este _down_drop: saem primeiro
        expect(await erroAoAplicar(c, MIG610.drop!)).toMatch(/^audg610x_confirma:/);
        await c.query("SELECT set_config($1, 'sim', false)", [GUC]);
        expect(await erroAoAplicar(c, MIG610.drop!)).toMatch(/^audg610x_620_viva:/);
        expect(await erroAoAplicar(c, MIG620.down)).toBeNull();
        // quem cita as funções novas trava (varre o prosrc, comentário inclusive)
        await c.query(`CREATE FUNCTION public.zz_audg_cita() RETURNS int LANGUAGE sql AS $$ SELECT 1 /* usa _audit_verbo( */ $$`);
        expect(await erroAoAplicar(c, MIG610.drop!)).toMatch(/^audg610x_em_uso: 1 funcao/);
        await c.query(`DROP FUNCTION public.zz_audg_cita()`);
        await c.query(`CREATE INDEX zz_audg_idx ON public.audit_log (verbo)`);
        expect(await erroAoAplicar(c, MIG610.drop!)).toMatch(/^audg610x_indice: 1 indice/);
        await c.query(`DROP INDEX public.zz_audg_idx`);
        await c.query(`INSERT INTO public.audit_falhas (tabela, operacao) VALUES ('t', 'INSERT')`);
        expect(await erroAoAplicar(c, MIG610.drop!)).toBeNull();
        expect(await existeFn(c, SIG.verbo)).toBe(false);
        expect(await existeFn(c, SIG.acao)).toBe(false);
        expect((await um<{ ok: boolean }>(c, `SELECT to_regclass('public.audit_falhas') IS NOT NULL AS ok`)).ok).toBe(false);
        expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_log' AND column_name IN ('verbo','modelo_id','rotulo','origem','motivo','salvar_id')`)).n).toBe(0);
        expect(await md5Vivo(c, SIG.fnAudit)).toBe(MD5_ANTES.fnAudit);
        expect(await erroAoAplicar(c, MIG610.drop!)).toBeNull(); // 2a vez = no-op
        await c.query("SELECT set_config($1, '', false)", [GUC]);
        await aplica(c); // ida de novo: tudo volta
        expect(await existeFn(c, SIG.verbo)).toBe(true);
        expect(await md5Vivo(c, SIG.fnAudit)).toBe(AUDG_REG["620000"]!.MD5[SIG.fnAudit].depois);
      });
    });

    it("M3: o _down_drop da 610000 também recusa se existir a RPC de leitura `auditoria_listar` ou outra função que LÊ as colunas novas de audit_log (audg610x_leitor); as funções de hoje (extratos, historico_modelo) não acusam", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await tiraLeituraSeViva(c);
        await desfazAudgDepoisDe(c, "620000");
        expect(await erroAoAplicar(c, MIG620.down)).toBeNull();
        await c.query("SELECT set_config($1, 'sim', false)", [GUC]);
        // as funções que já existem e citam `audit_log` com colunas de MESMO NOME de outra tabela (origem/motivo dos extratos) NÃO são leitoras das colunas novas: o drop passa
        // (a verificação de que passa é feita no fim do caso 2; aqui os 3 leitores falsos)
        await c.query(`CREATE FUNCTION public.auditoria_listar() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$`);
        expect(await erroAoAplicar(c, MIG610.drop!)).toMatch(/^audg610x_leitor: 1 funcao/);
        await c.query(`DROP FUNCTION public.auditoria_listar()`);
        await c.query(`CREATE FUNCTION public.zz_audg_le() RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN RETURN (SELECT count(*) FROM public.audit_log al WHERE al.verbo = 'pagou'); END $$`);
        expect(await erroAoAplicar(c, MIG610.drop!)).toMatch(/^audg610x_leitor: 1 funcao/);
        await c.query(`DROP FUNCTION public.zz_audg_le()`);
        await c.query(`CREATE FUNCTION public.zz_audg_le2() RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN RETURN (SELECT count(*) FROM public.audit_log WHERE audit_log.motivo IS NOT NULL); END $$`);
        expect(await erroAoAplicar(c, MIG610.drop!)).toMatch(/^audg610x_leitor: 1 funcao/);
        await c.query(`DROP FUNCTION public.zz_audg_le2()`);
        expect(await erroAoAplicar(c, MIG610.drop!)).toBeNull(); // sem leitor: apaga (as funções antigas que citam audit_log e `origem`/`motivo` de OUTRA coisa não travam)
        expect(await existeFn(c, SIG.verbo)).toBe(false);
      });
    });

    it("M1: o ALTER TABLE que acrescenta as 6 colunas é o ÚLTIMO comando de DDL da 610000 (logo antes da checagem final): a trava exclusiva de audit_log dura o mínimo", () => {
      if (!existsSync(ROOT + MIG610.mig)) return;
      const t = lerArquivo(MIG610.mig);
      const alter = t.indexOf("ALTER TABLE public.audit_log\n  ADD COLUMN IF NOT EXISTS verbo text");
      const pos = t.indexOf("DO $pos$");
      expect(alter, "ALTER das 6 colunas").toBeGreaterThan(0);
      expect(pos, "checagem final").toBeGreaterThan(alter);
      const ultimaFuncao = t.lastIndexOf("CREATE OR REPLACE FUNCTION");
      const ultimoGrant = t.lastIndexOf("GRANT EXECUTE ON FUNCTION");
      const audit_falhas = t.indexOf("CREATE TABLE IF NOT EXISTS public.audit_falhas");
      for (const [nome, i] of [["última função", ultimaFuncao], ["último GRANT", ultimoGrant], ["audit_falhas", audit_falhas]] as const) expect(i, nome).toBeLessThan(alter);
      // só um ALTER TABLE em audit_log, e nada de DDL entre ele e a checagem final
      expect(t.match(/ALTER TABLE public\.audit_log\b/g)).toHaveLength(1);
      const entre = t.slice(alter, pos).replace(/--[^\n]*/g, "");
      expect(entre).not.toMatch(/\b(CREATE|DROP|GRANT|REVOKE|COMMENT)\b/);
    });

    it("M6: a guarda de versão diz `Postgres 15 ou menor` (pg_input_is_valid existe desde o 16), nunca `16 ou menor`", () => {
      if (!existsSync(ROOT + MIG610.mig)) return;
      const t = lerArquivo(MIG610.mig);
      expect(t).toMatch(/audg610_pg16: o servidor nao tem pg_input_is_valid \(Postgres 15 ou menor\)/);
      expect(t).not.toMatch(/Postgres 16 ou menor/);
    });
  });
});
