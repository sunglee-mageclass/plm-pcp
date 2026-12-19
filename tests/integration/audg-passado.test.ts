/**
 * Auditoria global — Task 5 (Deploy B): a migration `20261231670000_auditoria_passado` (plano docs/superpowers/plans/2026-12-18-auditoria-global.md; Task 5; D9; RF-6).
 * Ela SÓ cria 3 funções + 1 tabela de marcas; quem preenche o passado é o kit, em lotes: `_audit_passado_rodar(_lote)` preenche `verbo`, `rotulo`, `modelo_id`, `origem` e `motivo` das linhas
 * ANTIGAS de `audit_log` (as 5 colunas todas nulas) e devolve quantas faltam; `_audit_passado_desfazer(_lote)` zera SÓ as linhas que a ida marcou; `_audit_passado_resumo()` conta.
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local; a migration entra DENTRO da txn do teste (`aplicarArquivo`, nunca `\i`). Enquanto o arquivo não existe, `aplica` falha (ENOENT): é o vermelho.
 * A maioria dos testes faz `DELETE FROM audit_log` DENTRO da txn (revertido no ROLLBACK) para só ver as linhas sintéticas; o teste da CÓPIA INTEIRA (dados reais) mede o lote de 2.000 e o total.
 *
 * Ordem do arquivo: registro/ACL → preenchimento (valores) → autor/motivo (Delight, deploy, resto) → o que NUNCA muda → lote/laço/idempotência → linhas novas e a volta → _down/_down_drop → cópia inteira + RF-6.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { hasDb, withTx, comoUsuario, um, ehBancoLocal, TENANT_TESTE as T, USER_TESTE as UT } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { ROOT, AUDG_ARQUIVOS, AUDG_REG, aplicaAudg, desfazAudgDepoisDe, zeraTravas, lerArquivo, UID, semClaims, erroDe } from "./audg-helpers";
import { MD5_670 } from "./audg-passado-md5";

const RODA = hasDb && ehBancoLocal();
const MIG = AUDG_ARQUIVOS["670000"];
const DELIGHT = "b15e377a-8d48-4a38-9609-ca92f39e9667";
const SIG_RODAR = "public._audit_passado_rodar(integer)";
const SIG_DESFAZER = "public._audit_passado_desfazer(integer)";
const SIG_RESUMO = "public._audit_passado_resumo()";
const GUC_DROP = "app.confirmo_apagar_auditoria_passado";

const PESSOA = UID(670);
const CARD = UID(671); // modelo vivo COM ref
const CARD2 = UID(672); // modelo vivo SEM ref (rótulo = nome)
const CAD = UID(673);
const CQ = UID(674);
let seq = 0;
const rid = (): string => `a0d80670-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

/** Deixa a 610000, a 620000 e a 670000 vivas NESTA txn (sem a 600000 e sem as migrations de outras tasks). */
async function aplica(c: Client): Promise<void> {
  await aplicaAudg(c, "620000", { pular600: true });
  await aplicarArquivo(c, MIG.mig);
  await zeraTravas(c);
}

/** Cartões e filhos vivos usados pelos rótulos/produtos; depois esvazia `audit_log` (só nesta txn) para ver apenas as linhas sintéticas. */
async function cenario(c: Client): Promise<void> {
  await semClaims(c);
  await c.query(`INSERT INTO public.modelos (id, tenant_id, nome, ref, origem, status_planejamento) VALUES ($1, $2, 'Card Passado', 'RP-670', 'interno', 'planejado')`, [CARD, T]);
  await c.query(`INSERT INTO public.modelos (id, tenant_id, nome, origem, status_planejamento) VALUES ($1, $2, 'Card Sem Ref 670', 'interno', 'planejado')`, [CARD2, T]);
  await c.query(`INSERT INTO public.cad (id, tenant_id, modelo_id) VALUES ($1, $2, $3)`, [CAD, T, CARD]);
  await c.query(`INSERT INTO public.controle_qualidade (id, tenant_id, cad_id) VALUES ($1, $2, $3)`, [CQ, T, CAD]);
  await c.query(`DELETE FROM public.audit_log`);
}

interface Ins {
  acao: string;
  tabela: string;
  entidade?: string;
  tenant?: string | null;
  user?: string | null;
  nome?: string | null;
  registro?: string | null;
  descricao?: string | null;
  dados?: unknown; // undefined = NULL; string = JSON cru; objeto = JSON.stringify
  em: string; // timestamptz
  id?: string;
}
/** Linha ANTIGA sintética (as 5 colunas novas nulas, como as de hoje). */
async function ins(c: Client, o: Ins): Promise<string> {
  const id = o.id ?? rid();
  const dados = o.dados === undefined ? null : typeof o.dados === "string" ? o.dados : JSON.stringify(o.dados);
  await c.query(
    `INSERT INTO public.audit_log (id, tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::timestamptz)`,
    [id, o.tenant === undefined ? T : o.tenant, o.user ?? null, o.nome ?? null, o.acao, o.entidade ?? o.tabela, o.tabela, o.registro ?? null, o.descricao ?? null, dados, o.em],
  );
  return id;
}

type Novas = { verbo: string | null; modelo_id: string | null; rotulo: string | null; origem: string | null; motivo: string | null };
const novas = async (c: Client, id: string): Promise<Novas> =>
  (await c.query(`SELECT verbo, modelo_id, rotulo, origem, motivo FROM public.audit_log WHERE id = $1`, [id])).rows[0] as Novas;
/** Todas as 5 colunas novas de todas as linhas, por id (para comparar estados). */
const mapaNovas = async (c: Client): Promise<Record<string, string>> => {
  const r = await c.query(`SELECT id, concat_ws('|', verbo, modelo_id::text, rotulo, origem, motivo) AS s FROM public.audit_log ORDER BY id`);
  return Object.fromEntries(r.rows.map((x) => [x.id, x.s]));
};
const IMUT = "tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, created_at, salvar_id";
/** md5 por linha das colunas que a ida NUNCA pode mexer. */
const mapaImutaveis = async (c: Client): Promise<Record<string, string>> => {
  const r = await c.query(`SELECT id, md5(row(${IMUT})::text) AS h FROM public.audit_log ORDER BY id`);
  return Object.fromEntries(r.rows.map((x) => [x.id, x.h]));
};
const faltam = async (c: Client): Promise<number> =>
  Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_log WHERE verbo IS NULL AND modelo_id IS NULL AND rotulo IS NULL AND origem IS NULL AND motivo IS NULL`)).n);
const rodar = async (c: Client, lote?: number): Promise<number> =>
  Number((await um<{ f: string }>(c, lote === undefined ? `SELECT public._audit_passado_rodar() AS f` : `SELECT public._audit_passado_rodar($1) AS f`, lote === undefined ? [] : [lote])).f);
/** Roda até 0 (com teto de chamadas e prova de progresso); devolve o nº de chamadas. */
async function ateZero(c: Client, lote: number, teto = 500): Promise<number> {
  let antes = await faltam(c);
  for (let i = 1; i <= teto; i++) {
    const f = await rodar(c, lote);
    if (f === 0) return i;
    if (f >= antes) throw new Error(`sem progresso: faltavam ${antes}, depois ${f}`);
    antes = f;
  }
  throw new Error("não terminou no teto de chamadas");
}

const md5Vivo = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;

const D = (de: unknown, para: unknown) => ({ de, para });

describe.skipIf(!RODA)("auditoria global — Task 5: preencher o passado (670000)", () => {
  // ───────────────────────── registro, ACL, forma da migration ─────────────────────────
  describe("registro, permissões e forma dos arquivos", () => {
    it("os 4 arquivos existem; ida e volta com 1 BEGIN/1 COMMIT, encoding, lock_timeout; mensagens de erro SÓ ASCII; sem \\i", () => {
      expect(existsSync(ROOT + MIG.mig), MIG.mig).toBe(true);
      expect(existsSync(ROOT + MIG.down), MIG.down).toBe(true);
      expect(existsSync(ROOT + MIG.drop!), MIG.drop).toBe(true);
      for (const rel of [MIG.mig, MIG.down, MIG.drop!]) {
        const s = lerArquivo(rel);
        expect(s, rel).toMatch(/^SET client_encoding = 'UTF8';$/m);
        expect((s.match(/^BEGIN;$/gm) ?? []).length, `${rel} BEGIN`).toBe(1);
        expect((s.match(/^COMMIT;$/gm) ?? []).length, `${rel} COMMIT`).toBe(1);
        expect(s, rel).toMatch(/SET LOCAL lock_timeout = '1500ms';/);
        expect(s, rel).not.toMatch(/^\s*\\i\b/m);
        for (const m of s.matchAll(/RAISE (?:EXCEPTION|NOTICE|WARNING)\s+'([^']*(?:''[^']*)*)'/g)) {
          expect(/^[\x20-\x7e]*$/.test(m[1]), `${rel}: mensagem com caractere fora do ASCII: ${m[1]}`).toBe(true);
        }
      }
    });

    it("o cabeçalho ACCEPTED-MD5 da ida bate com o texto VIVO das 3 funções e com o registro do harness", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const cab = lerArquivo(MIG.mig);
        for (const [sig, md5] of Object.entries(MD5_670)) {
          expect(cab, `cabeçalho cita ${sig}`).toContain(sig);
          expect(cab, `cabeçalho cita o md5 de ${sig}`).toContain(md5);
          expect(await md5Vivo(c, sig), sig).toBe(md5);
        }
        expect(AUDG_REG["670000"]?.MD5, "registro do harness").toBeDefined();
        expect(Object.keys(AUDG_REG["670000"]!.MD5).sort()).toEqual(Object.keys(MD5_670).sort());
      });
    });

    it("EXECUTE só para service_role (as 3 funções); tabela de marcas com RLS, sem policy e sem privilégio para anon/authenticated; 1 assinatura por nome", async () => {
      await withTx(async (c) => {
        await aplica(c);
        for (const sig of [SIG_RODAR, SIG_DESFAZER, SIG_RESUMO]) {
          const r = await um<Record<string, boolean>>(
            c,
            `SELECT has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon, has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth,
                    has_function_privilege('service_role', to_regprocedure($1), 'EXECUTE') AS srv,
                    EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure($1) AND x.grantee = 0) AS publico`,
            [sig],
          );
          expect(r, sig).toEqual({ anon: false, auth: false, srv: true, publico: false });
        }
        for (const nome of ["_audit_passado_rodar", "_audit_passado_desfazer", "_audit_passado_resumo"]) {
          expect(Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = $1`, [nome])).n), nome).toBe(1);
        }
        const t = await um<Record<string, unknown>>(
          c,
          `SELECT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.audit_passado_marca'::regclass) AS rls,
                  (SELECT count(*)::int FROM pg_policy WHERE polrelid = 'public.audit_passado_marca'::regclass) AS pol,
                  has_table_privilege('anon', 'public.audit_passado_marca', 'SELECT,INSERT,UPDATE,DELETE') AS anon,
                  has_table_privilege('authenticated', 'public.audit_passado_marca', 'SELECT') AS auth_sel,
                  has_table_privilege('authenticated', 'public.audit_passado_marca', 'INSERT') AS auth_ins,
                  has_table_privilege('authenticated', 'public.audit_passado_marca', 'UPDATE') AS auth_upd,
                  has_table_privilege('authenticated', 'public.audit_passado_marca', 'DELETE') AS auth_del`,
        );
        expect(t).toEqual({ rls: true, pol: 0, anon: false, auth_sel: false, auth_ins: false, auth_upd: false, auth_del: false });
      });
    });

    it("idempotente: aplicar a ida 2× é no-op; texto desconhecido de uma das funções = P0001 audg670_texto e NADA muda", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const m1 = await md5Vivo(c, SIG_RODAR);
        await aplicarArquivo(c, MIG.mig);
        await zeraTravas(c);
        expect(await md5Vivo(c, SIG_RODAR)).toBe(m1);
        await c.query(`CREATE OR REPLACE FUNCTION public._audit_passado_resumo() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$`);
        let msg = "";
        try {
          await aplicarArquivo(c, MIG.mig);
        } catch (err: any) {
          msg = `${err.code}|${err.message}`;
        }
        expect(msg).toMatch(/^P0001\|audg670_texto/);
        expect((await um<{ r: string }>(c, `SELECT prosrc AS r FROM pg_proc WHERE oid = to_regprocedure('public._audit_passado_resumo()')`)).r).toContain("'{}'::jsonb");
      });
    });

    it("a ida exige a 620000 (os gravadores já gravam verbo): sem ela = P0001 audg670_620 e NADA muda (a ordem não depende só do kit)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const md5s = async () => Promise.all([SIG_RODAR, SIG_DESFAZER, SIG_RESUMO].map((sig) => md5Vivo(c, sig)));
        const antes = await md5s();
        // cada gravador da 620000, um de cada vez, volta ao texto de ANTES (sem citar a _audit_verbo): a ida recusa
        for (const sig of ["public.fn_audit()", "public._audit_evento_secao(uuid,uuid,text,text,jsonb)"]) {
          await c.query("SAVEPOINT g620");
          const def = (await um<{ d: string }>(c, `SELECT pg_get_functiondef(to_regprocedure($1)) AS d`, [sig])).d;
          expect(def, `${sig} cita a _audit_verbo`).toContain("_audit_verbo");
          await c.query(def.replaceAll("_audit_verbo", "_audit_verb0"));
          let msg = "";
          try {
            await aplicarArquivo(c, MIG.mig);
          } catch (err: any) {
            msg = `${err.code}|${err.message}`;
          }
          expect(msg, sig).toMatch(/^P0001\|audg670_620/);
          expect(await md5s(), `${sig}: nada mudou`).toEqual(antes);
          await c.query("ROLLBACK TO SAVEPOINT g620");
          await c.query("RELEASE SAVEPOINT g620");
        }
      });
    });

    // sem o gancho AUDG_TXN (que deixa tudo vivo em cada txn): só a 610000 viva, a ida recusa e não cria a tabela nem as funções
    it.skipIf(!!process.env.AUDG_TXN)("só com a 610000 viva (sem a 620000) a ida recusa com audg670_620 e não cria a tabela de marcas nem as 3 funções", async () => {
      await withTx(async (c) => {
        await aplicaAudg(c, "610000", { pular600: true });
        let msg = "";
        try {
          await aplicarArquivo(c, MIG.mig);
        } catch (err: any) {
          msg = `${err.code}|${err.message}`;
        }
        expect(msg).toMatch(/^P0001\|audg670_620/);
        expect(await um(c, `SELECT to_regclass('public.audit_passado_marca') IS NULL AS vazio`)).toEqual({ vazio: true });
        for (const sig of [SIG_RODAR, SIG_DESFAZER, SIG_RESUMO]) expect(await md5Vivo(c, sig), sig).toBeNull();
      });
    });

    it("anti-drift: toda tabela que PODE ter linha antiga (tinha gatilho de auditoria no 64º, ou aparece no audit_log) e tem modelo_id/cad_id está na regra de produto da função; FOR UPDATE SKIP LOCKED e contagem simples de 'faltam'", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const src = (await um<{ s: string }>(c, `SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG_RODAR])).s;
        // tabelas com gatilho de auditoria ANTES da 630000 (as raízes novas dela nunca têm linha antiga) + tudo o que já aparece no audit_log da cópia
        const GATILHO_64 = ["cad", "controle_qualidade", "direcionamento", "direcionamento_lojas", "estoque_peca_teste_baixas", "estoque_tecido_baixas", "lancamentos", "modelo_peca_teste_mini", "modelo_peca_teste_tentativas", "producao_oficina", "producao_terceirizados"];
        const tabs = await c.query(
          `SELECT DISTINCT t.table_name FROM information_schema.columns t
            WHERE t.table_schema = 'public' AND t.column_name IN ('modelo_id', 'cad_id')
              AND t.table_name IN (SELECT unnest($1::text[]) UNION SELECT tabela FROM public.audit_log)
              AND t.table_name NOT IN ('modelos')`,
          [GATILHO_64],
        );
        const faltando = tabs.rows.map((r) => r.table_name as string).filter((n) => !src.includes(`'${n}'`) && !src.includes(` ${n} `));
        // as tabelas de SEÇÃO (modelo_tecidos etc.) têm o produto pelo registro_id; cobertas pela regra de seção
        // modelo_peca_teste_mini não tem coluna id (a linha de auditoria dela nasce com registro_id nulo): não há o que procurar
        const secao = ["modelo_tecidos", "modelo_aviamentos", "modelo_etiquetas", "modelo_servico_mo", "modelo_grades", "modelo_skus", "modelo_peca_teste_mini_linhas", "modelo_peca_teste_mini"];
        expect(faltando.filter((n) => !secao.includes(n)), "tabela com elo ao produto fora da regra do passado").toEqual([]);
        expect(src).toMatch(/FOR UPDATE OF a SKIP LOCKED/);
        expect(src).toMatch(/AS MATERIALIZED/);
        // o resumo conta "sem produto" para as MESMAS tabelas que a ida procura
        const resumo = (await um<{ s: string }>(c, `SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG_RESUMO])).s;
        const doResumo = [...(resumo.match(/a\.tabela IN \(([^)]*)\)/s)?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
        const daIda = [...src.matchAll(/WHEN '([a-z_]+)' THEN \(SELECT/g)].map((m) => m[1]).sort();
        expect(doResumo.length).toBeGreaterThan(5);
        expect(doResumo, "resumo e ida falam das mesmas tabelas").toEqual(daIda);
      });
    });
  });

  // ───────────────────────── preenchimento: valores ─────────────────────────
  describe("verbo, rótulo, produto e origem (linha a linha)", () => {
    it("pessoa: o verbo vem da MESMA regra de _audit_verbo; origem 'pessoa', motivo nulo; produto e rótulo do card vivo (REF, senão nome)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        const fecha = await ins(c, { acao: "editar", tabela: "modelos", entidade: "Modelo", user: PESSOA, nome: "Fulana", registro: CARD, descricao: 'Editou Modelo "Card Passado"', dados: { custo_fechado_em: D(null, "2026-12-01T10:00:00+00:00") }, em: "2026-12-01 13:00:00+00" });
        const semRef = await ins(c, { acao: "editar", tabela: "modelos", entidade: "Modelo", user: PESSOA, nome: "Fulana", registro: CARD2, descricao: 'Editou Modelo "Card Sem Ref 670"', dados: { nome: D("a", "b") }, em: "2026-12-02 13:00:00+00" });
        const paga = await ins(c, { acao: "editar", tabela: "parcelas", entidade: "Parcela (a pagar)", user: PESSOA, nome: "Fulana", registro: rid(), descricao: 'Editou Parcela (a pagar) "123"', dados: { status: D("aberto", "pago") }, em: "2026-12-03 13:00:00+00" });
        const recebe = await ins(c, { acao: "editar", tabela: "ocs_tecido", entidade: "OC de Tecido", user: PESSOA, nome: "Fulana", registro: rid(), descricao: 'Editou OC de Tecido "OC-77"', dados: { status: D("encomendado", "recebido") }, em: "2026-12-04 13:00:00+00" });
        await rodar(c);
        expect(await novas(c, fecha)).toEqual({ verbo: "fechou_custo", modelo_id: CARD, rotulo: "RP-670", origem: "pessoa", motivo: null });
        expect(await novas(c, semRef)).toEqual({ verbo: "editou", modelo_id: CARD2, rotulo: "Card Sem Ref 670", origem: "pessoa", motivo: null });
        expect(await novas(c, paga)).toEqual({ verbo: "pagou", modelo_id: null, rotulo: "123", origem: "pessoa", motivo: null });
        expect(await novas(c, recebe)).toEqual({ verbo: "recebeu", modelo_id: null, rotulo: "OC-77", origem: "pessoa", motivo: null });
      });
    });

    it("criar/excluir: dados nulo (como todas as linhas antigas) = criou/excluiu; rótulo tirado do prefixo conhecido e da aspa final (nome com aspas dentro, sem aspas = nulo); card apagado ainda fica no produto", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        const apagado = rid();
        const cria = await ins(c, { acao: "criar", tabela: "modelos", entidade: "Modelo", user: PESSOA, registro: apagado, descricao: 'Criou Modelo "Vestido "Gala" azul"', em: "2026-11-01 10:00:00+00" });
        const exclui = await ins(c, { acao: "excluir", tabela: "modelos", entidade: "Modelo", user: PESSOA, registro: apagado, descricao: 'Excluiu Modelo "Vestido "Gala" azul"', em: "2026-11-02 10:00:00+00" });
        const semAspas = await ins(c, { acao: "criar", tabela: "cad", entidade: "CAD", user: PESSOA, registro: rid(), descricao: "Criou CAD", em: "2026-11-03 10:00:00+00" });
        const outraEntidade = await ins(c, { acao: "criar", tabela: "empresas", entidade: "Empresa", user: PESSOA, registro: rid(), descricao: 'Criou Empresa "Têxtil Nahas"', em: "2026-11-04 10:00:00+00" });
        const textoLivre = await ins(c, { acao: "editar", tabela: "produtos_acabados", entidade: "Produto Acabado", user: null, nome: "Sistema", registro: rid(), descricao: "Sistema: categoria alinhada ao card (P-137) — BRINCO", dados: { categoria_id: D("a", "b") }, em: "2026-09-30 16:27:03+00" });
        await rodar(c);
        expect(await novas(c, cria)).toMatchObject({ verbo: "criou", modelo_id: apagado, rotulo: 'Vestido "Gala" azul' });
        expect(await novas(c, exclui)).toMatchObject({ verbo: "excluiu", modelo_id: apagado, rotulo: 'Vestido "Gala" azul' });
        expect(await novas(c, semAspas)).toMatchObject({ verbo: "criou", rotulo: null });
        expect(await novas(c, outraEntidade)).toMatchObject({ verbo: "criou", rotulo: "Têxtil Nahas", modelo_id: null });
        expect(await novas(c, textoLivre)).toMatchObject({ verbo: "editou", rotulo: null });
      });
    });

    it("seção (Tecidos, Grade, CAD com chaves em texto, Explosão): verbo 'salvou' como o gravador de hoje; o produto é o registro_id e o rótulo o do card vivo; CAD de gatilho (chaves de coluna) segue a regra de campo", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        const sec = (tabela: string, entidade: string, dados: unknown, em: string, reg = CARD) =>
          ins(c, { acao: "editar", tabela, entidade, user: PESSOA, nome: "Fulana", registro: reg, descricao: `Editou ${entidade}`, dados, em });
        const tec = await sec("modelo_tecidos", "Tecidos", { "Tecido 1 · perda (%)": D(5, 8) }, "2026-12-01 10:00:00+00");
        const gra = await sec("modelo_grades", "Grade", { "Grade v1 G": D(null, 4) }, "2026-12-01 10:01:00+00", CARD2);
        const cadSec = await sec("cad", "CAD", { "Tecido 1 v1 · qtd folhas": D(1, 2) }, "2026-12-01 10:02:00+00");
        const cadExp = await sec("cad", "Explosão", { qualquer: D(1, 2) }, "2026-12-01 10:03:00+00");
        const secApagado = await sec("modelo_servico_mo", "Mão de obra", { "PL: aprovado": D(null, true) }, "2026-12-01 10:04:00+00", rid());
        const cadTrig = await ins(c, { acao: "editar", tabela: "cad", entidade: "CAD", user: PESSOA, nome: "Fulana", registro: CAD, descricao: "Editou CAD", dados: { enviado_corte: D(false, true) }, em: "2026-12-01 10:05:00+00" });
        await rodar(c);
        expect(await novas(c, tec)).toEqual({ verbo: "salvou", modelo_id: CARD, rotulo: "RP-670", origem: "pessoa", motivo: null });
        expect(await novas(c, gra)).toMatchObject({ verbo: "salvou", modelo_id: CARD2, rotulo: "Card Sem Ref 670" });
        expect(await novas(c, cadSec)).toMatchObject({ verbo: "salvou", modelo_id: CARD, rotulo: "RP-670" });
        expect(await novas(c, cadExp)).toMatchObject({ verbo: "salvou", modelo_id: CARD });
        const ap = await novas(c, secApagado);
        expect(ap.verbo).toBe("salvou");
        expect(ap.modelo_id, "o produto era o registro_id da seção, mesmo apagado depois").not.toBeNull();
        expect(ap.rotulo, "card apagado: a seção não traz o nome").toBeNull();
        expect(await novas(c, cadTrig)).toMatchObject({ verbo: "enviou_pcp", modelo_id: CARD });
      });
    });

    it("produto pelas tabelas com elo (cad, controle_qualidade via cad_id): linha viva = produto achado; filho APAGADO sem pista fica sem produto (nunca adivinha)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        const cad = await ins(c, { acao: "criar", tabela: "cad", entidade: "CAD", user: PESSOA, registro: CAD, descricao: "Criou CAD", em: "2026-12-01 09:00:00+00" });
        const cq = await ins(c, { acao: "editar", tabela: "controle_qualidade", entidade: "Controle de Qualidade", user: PESSOA, registro: CQ, descricao: "Editou Controle de Qualidade", dados: { confirmado_at: D(null, "2026-12-01T10:00:00+00:00") }, em: "2026-12-01 09:01:00+00" });
        const cqApagado = await ins(c, { acao: "excluir", tabela: "controle_qualidade", entidade: "Controle de Qualidade", user: PESSOA, registro: rid(), descricao: "Excluiu Controle de Qualidade", em: "2026-12-01 09:02:00+00" });
        const cadApagado = await ins(c, { acao: "excluir", tabela: "cad", entidade: "CAD", user: PESSOA, registro: rid(), descricao: "Excluiu CAD", em: "2026-12-01 09:03:00+00" });
        await rodar(c);
        expect(await novas(c, cad)).toMatchObject({ verbo: "criou", modelo_id: CARD });
        expect(await novas(c, cq)).toMatchObject({ verbo: "confirmou_cq", modelo_id: CARD });
        expect(await novas(c, cqApagado)).toMatchObject({ verbo: "excluiu", modelo_id: null });
        expect(await novas(c, cadApagado)).toMatchObject({ verbo: "excluiu", modelo_id: null });
        const r = JSON.parse(JSON.stringify((await um<{ r: unknown }>(c, `SELECT public._audit_passado_resumo() AS r`)).r));
        expect(r.sem_produto, "o resumo conta as linhas de tabela com elo que ficaram sem produto").toBe(2);
      });
    });

    it("ação desconhecida (regerar_skus_loja, resetar) e 'editar' sem dados utilizáveis: verbo genérico 'editou', contados como 'generico' (nunca ficam de fora)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        const regera = await ins(c, { acao: "regerar_skus_loja", tabela: "modelo_skus", entidade: "SKU", user: PESSOA, registro: null, descricao: "Regerou os SKUs de 1 produto(s) (lote da loja)", em: "2026-11-16 17:18:43+00" });
        const reset = await ins(c, { acao: "resetar", tabela: "tenants", entidade: "Loja", tenant: null, user: PESSOA, registro: rid(), descricao: 'Resetou Loja "X"', em: "2026-11-17 17:18:43+00" });
        const dadosArray = await ins(c, { acao: "editar", tabela: "artigos", entidade: "Tecido", user: PESSOA, registro: rid(), descricao: 'Editou Tecido "A"', dados: "[1,2]", em: "2026-11-18 17:18:43+00" });
        const dadosEscalar = await ins(c, { acao: "editar", tabela: "artigos", entidade: "Tecido", user: PESSOA, registro: rid(), descricao: 'Editou Tecido "B"', dados: '"x"', em: "2026-11-19 17:18:43+00" });
        const dadosNulo = await ins(c, { acao: "editar", tabela: "artigos", entidade: "Tecido", user: PESSOA, registro: rid(), descricao: 'Editou Tecido "C"', em: "2026-11-20 17:18:43+00" });
        const normal = await ins(c, { acao: "editar", tabela: "artigos", entidade: "Tecido", user: PESSOA, registro: rid(), descricao: 'Editou Tecido "D"', dados: { nome: D("a", "b") }, em: "2026-11-21 17:18:43+00" });
        await rodar(c);
        for (const id of [regera, reset, dadosArray, dadosEscalar, dadosNulo, normal]) expect((await novas(c, id)).verbo, id).toBe("editou");
        expect((await novas(c, regera)).origem).toBe("pessoa");
        const r = JSON.parse(JSON.stringify((await um<{ r: unknown }>(c, `SELECT public._audit_passado_resumo() AS r`)).r));
        expect(r.por_regra).toEqual({ generico: 5, regra: 1 });
        expect(r.marcadas).toBe(6);
        expect(r.faltam).toBe(0);
      });
    });
  });

  // ───────────────────────── autor e motivo ─────────────────────────
  describe("sem pessoa: migração Delight, lote de deploy na mesma transação, e o resto", () => {
    it("Delight (loja da migração, de 30/nov a 01/dez) sem autor = 'migração de dados'; fora da janela e tabelas de acesso NÃO", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        const dentro = await ins(c, { acao: "editar", tabela: "modelos", entidade: "Modelo", tenant: DELIGHT, registro: rid(), descricao: 'Editou Modelo "Vestido"', dados: { nome: D("a", "b") }, em: "2026-12-01 15:00:00+00" });
        const base30 = [0, 1, 2].map((i) => `2026-11-30 19:48:17.${i}+00`);
        const ids30 = [];
        for (const em of base30) ids30.push(await ins(c, { acao: "criar", tabela: "empresas", entidade: "Empresa", tenant: DELIGHT, registro: rid(), descricao: 'Criou Empresa "F"', em: `${em}` }));
        const fimDoDia = await ins(c, { acao: "editar", tabela: "aviamentos", entidade: "Aviamento", tenant: DELIGHT, registro: rid(), descricao: 'Editou Aviamento "Z"', dados: { nome: D("a", "b") }, em: "2026-12-02 02:59:59+00" }); // 01/dez 23:59:59 BRT
        const depois = await ins(c, { acao: "editar", tabela: "modelos", entidade: "Modelo", tenant: DELIGHT, registro: rid(), descricao: 'Editou Modelo "Vestido"', dados: { nome: D("a", "b") }, em: "2026-12-02 03:00:00+00" });
        const acesso = await ins(c, { acao: "editar", tabela: "users", entidade: "Usuário", tenant: DELIGHT, registro: rid(), descricao: 'Editou Usuário "Sung Lee"', dados: { tenant_id: D("a", "b") }, em: "2026-12-01 13:20:25+00" });
        const outraLoja = await ins(c, { acao: "editar", tabela: "modelos", entidade: "Modelo", tenant: T, registro: rid(), descricao: 'Editou Modelo "Vestido"', dados: { nome: D("a", "b") }, em: "2026-12-01 15:30:00+00" });
        await rodar(c);
        for (const id of [dentro, fimDoDia, ...ids30]) expect(await novas(c, id), id).toMatchObject({ origem: "sistema", motivo: "migração de dados" });
        for (const id of [depois, acesso, outraLoja]) expect(await novas(c, id), id).toMatchObject({ origem: "sistema", motivo: "não identificado" });
      });
    });

    it("lote de deploy: 3+ linhas sem autor na MESMA transação (mesmo created_at; não só exclusões) = 'deploy'; 2 linhas, só exclusões, tabelas de acesso, o mesmo segundo em transações DIFERENTES e instantes vizinhos NÃO; só linhas SEM autor contam", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        const mk = (em: string, o: Partial<Ins> = {}) =>
          ins(c, { acao: "editar", tabela: "modelos", entidade: "Modelo", tenant: T, registro: rid(), descricao: 'Editou Modelo "X"', dados: { nome: D("a", "b") }, em, ...o });
        // (a) 3 linhas na mesma transação (created_at IGUAL, com fração de segundo), 2 lojas, uma delas com user_nome 'Sistema' (como o P-137) = deploy
        const a = [await mk("2026-09-30 16:27:03.123456+00"), await mk("2026-09-30 16:27:03.123456+00", { tenant: DELIGHT, nome: "Sistema" }), await mk("2026-09-30 16:27:03.123456+00")];
        // (b) só 2 linhas na mesma transação = não é lote
        const b = [await mk("2026-10-01 10:00:00.1+00"), await mk("2026-10-01 10:00:00.1+00")];
        // (c) 4 exclusões na mesma transação (cascata de apagar produto) = não identificado
        const cc = [] as string[];
        for (let i = 0; i < 4; i++) cc.push(await mk("2026-10-02 10:00:00.5+00", { acao: "excluir", dados: undefined, descricao: 'Excluiu Modelo "X"' }));
        // (d) 3 linhas na mesma transação com 2 exclusões e 1 criação = deploy
        const d = [await mk("2026-10-03 10:00:00.1+00", { acao: "excluir", dados: undefined }), await mk("2026-10-03 10:00:00.1+00", { acao: "excluir", dados: undefined }), await mk("2026-10-03 10:00:00.1+00", { acao: "criar", dados: undefined })];
        // (e) 2 + 2 em instantes vizinhos (…59.1 e …00.1): dois grupos de 2 = não identificado
        const e = [await mk("2026-10-04 10:00:59.1+00"), await mk("2026-10-04 10:00:59.1+00"), await mk("2026-10-04 10:01:00.1+00"), await mk("2026-10-04 10:01:00.1+00")];
        // (f) tabelas de acesso, 5 no mesmo instante (permissões regravadas pelo servidor) = não identificado, nunca deploy
        const f = [] as string[];
        for (let i = 0; i < 5; i++) f.push(await mk("2026-10-05 10:00:00+00", { tabela: "user_permissions", entidade: "Permissões de Usuário", acao: "criar", dados: undefined }));
        // (g) 2 sem autor + 1 COM autor no mesmo instante = 2 só = não identificado (quem tem pessoa não entra na conta)
        const g = [await mk("2026-10-06 10:00:00.1+00"), await mk("2026-10-06 10:00:00.1+00")];
        await mk("2026-10-06 10:00:00.1+00", { user: PESSOA, nome: "Fulana" });
        // (h) 3 linhas no MESMO SEGUNDO mas em transações DIFERENTES (created_at diferente, como os testes automáticos rodados em seguida) = não identificado (I1 da revisão)
        const h = [await mk("2026-10-07 10:00:00.100+00"), await mk("2026-10-07 10:00:00.500+00"), await mk("2026-10-07 10:00:00.900+00")];
        // (i) 2 transações no mesmo segundo, uma com 3 linhas e outra com 2: só a de 3 é deploy
        const i3 = [await mk("2026-10-08 10:00:00.200+00"), await mk("2026-10-08 10:00:00.200+00"), await mk("2026-10-08 10:00:00.200+00")];
        const i2 = [await mk("2026-10-08 10:00:00.700+00"), await mk("2026-10-08 10:00:00.700+00")];
        await rodar(c);
        for (const id of [...a, ...d, ...i3]) expect(await novas(c, id), `deploy ${id}`).toMatchObject({ origem: "sistema", motivo: "deploy" });
        for (const id of [...b, ...cc, ...e, ...f, ...g, ...h, ...i2]) expect(await novas(c, id), `não identificado ${id}`).toMatchObject({ origem: "sistema", motivo: "não identificado" });
      });
    });

    it("o resto sem autor = 'não identificado'; NUNCA inventa pessoa: user_id e user_nome seguem como estavam; só quem já tinha user_id vira 'pessoa'", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        const solta = await ins(c, { acao: "editar", tabela: "parcelas", entidade: "Parcela (a pagar)", registro: rid(), descricao: 'Editou Parcela (a pagar) "9"', dados: { status: D("aberto", "pago") }, em: "2026-08-20 14:09:26+00" });
        const nomeSemId = await ins(c, { acao: "editar", tabela: "tenant_config", entidade: "Configuração da Loja", nome: "Sistema", registro: rid(), descricao: "Editou Configuração da Loja", dados: { x: D(1, 2) }, em: "2026-12-08 14:39:43+00" });
        const pessoa = await ins(c, { acao: "criar", tabela: "empresas", entidade: "Empresa", user: PESSOA, nome: "Fulana", registro: rid(), descricao: 'Criou Empresa "E"', em: "2026-12-09 10:00:00+00" });
        const removida = await ins(c, { acao: "criar", tabela: "empresas", entidade: "Empresa", user: UID(999999), nome: "Pessoa Removida", registro: rid(), descricao: 'Criou Empresa "E2"', em: "2026-12-09 11:00:00+00" });
        const antes = await mapaImutaveis(c);
        await rodar(c);
        expect(await novas(c, solta)).toMatchObject({ verbo: "pagou", origem: "sistema", motivo: "não identificado" });
        expect(await novas(c, nomeSemId)).toMatchObject({ origem: "sistema", motivo: "não identificado" });
        expect(await novas(c, pessoa)).toMatchObject({ origem: "pessoa", motivo: null });
        expect(await novas(c, removida), "pessoa removida segue 'pessoa' (a tela mostra '(removida)')").toMatchObject({ origem: "pessoa", motivo: null });
        const r = await c.query(`SELECT id, user_id, user_nome FROM public.audit_log WHERE id = ANY($1)`, [[solta, nomeSemId, pessoa, removida]]);
        const por = Object.fromEntries(r.rows.map((x) => [x.id, x]));
        expect(por[solta].user_id).toBeNull();
        expect(por[solta].user_nome).toBeNull();
        expect(por[nomeSemId].user_id).toBeNull();
        expect(por[nomeSemId].user_nome, "user_nome fica como estava").toBe("Sistema");
        expect(por[removida].user_id).toBe(UID(999999));
        expect(await mapaImutaveis(c)).toEqual(antes);
      });
    });
  });

  // ───────────────────────── o que NUNCA muda; lote; laço; idempotência ─────────────────────────
  /** Mistura sintética com de tudo (inclusive grupos maiores que um lote). */
  async function mistura(c: Client): Promise<void> {
    const mk = (o: Ins) => ins(c, o);
    for (let i = 0; i < 7; i++) await mk({ acao: "editar", tabela: "modelos", entidade: "Modelo", registro: rid(), descricao: 'Editou Modelo "Lote"', dados: { nome: D("a", "b") }, em: "2026-07-22 14:17:09.250+00" });
    for (let i = 0; i < 4; i++) await mk({ acao: "criar", tabela: "empresas", entidade: "Empresa", tenant: DELIGHT, registro: rid(), descricao: 'Criou Empresa "D"', em: `2026-11-30 12:00:00.${i}+00` });
    await mk({ acao: "editar", tabela: "modelos", entidade: "Modelo", user: PESSOA, nome: "Fulana", registro: CARD, descricao: 'Editou Modelo "Card Passado"', dados: { custo_fechado_em: D(null, "x") }, em: "2026-12-01 13:00:00+00" });
    await mk({ acao: "editar", tabela: "modelo_tecidos", entidade: "Tecidos", user: PESSOA, nome: "Fulana", registro: CARD, descricao: "Editou Tecidos", dados: { "Tecido 1 · perda (%)": D(5, 8) }, em: "2026-12-01 13:01:00+00" });
    await mk({ acao: "regerar_skus_loja", tabela: "modelo_skus", entidade: "SKU", user: PESSOA, descricao: "Regerou os SKUs", em: "2026-11-16 17:18:43+00" });
    await mk({ acao: "editar", tabela: "artigos", entidade: "Tecido", user: PESSOA, registro: rid(), descricao: null, dados: "[1]", em: "2026-11-18 17:18:43+00" });
    await mk({ acao: "excluir", tabela: "tabela_que_nao_existe", entidade: "tabela_que_nao_existe", registro: null, descricao: null, em: "2026-11-19 17:18:43+00" });
    await mk({ acao: "criar", tabela: "cad", entidade: "CAD", user: PESSOA, registro: CAD, descricao: "Criou CAD", em: "2026-12-01 09:00:00+00" });
    for (let i = 0; i < 3; i++) await mk({ acao: "criar", tabela: "user_permissions", entidade: "Permissões de Usuário", registro: rid(), em: "2026-10-05 10:00:00+00" });
  }

  describe("nunca muda o que já existe; lote; laço; idempotência", () => {
    it("dados, descricao, user_id, user_nome, created_at, tabela, acao, entidade, registro_id, tenant_id e salvar_id ficam byte a byte iguais; nenhuma linha nova; nada em audit_falhas", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        await mistura(c);
        const antes = await mapaImutaveis(c);
        const n0 = Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_log`)).n);
        const f0 = Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_falhas`)).n);
        await ateZero(c, 5);
        expect(await mapaImutaveis(c)).toEqual(antes);
        expect(Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_log`)).n), "o lote não grava auditoria de si mesmo").toBe(n0);
        expect(Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_falhas`)).n)).toBe(f0);
      });
    });

    it("devolve quantas faltam (a conta é de toda a tabela, não do lote); rodar de novo não muda nada; o resultado NÃO depende do tamanho do lote (grupo maior que o lote incluído)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        await mistura(c);
        const total = await faltam(c);
        expect(total).toBeGreaterThan(15);
        await c.query("SAVEPOINT a");
        expect(await rodar(c, 3)).toBe(total - 3);
        expect(await faltam(c)).toBe(total - 3);
        const chamadas1 = await ateZero(c, 1);
        const comLote1 = await mapaNovas(c);
        await c.query("ROLLBACK TO SAVEPOINT a");
        const chamadas2 = await ateZero(c, 2000);
        const comLote2000 = await mapaNovas(c);
        expect(chamadas2).toBe(1);
        expect(chamadas1).toBeGreaterThan(total - 5);
        expect(comLote1).toEqual(comLote2000);
        // 2ª rodada: nada muda
        await c.query("SAVEPOINT b");
        const fim = await mapaNovas(c);
        expect(await rodar(c)).toBe(0);
        expect(await rodar(c, 1)).toBe(0);
        expect(await mapaNovas(c)).toEqual(fim);
        await c.query("RELEASE SAVEPOINT b");
        // o lote que termina fecha o grupo da mesma transação igual (7 linhas com o mesmo created_at, lote 1): todas 'deploy'
        const g = await c.query(`SELECT DISTINCT motivo FROM public.audit_log WHERE created_at >= '2026-07-22 14:17:09+00' AND created_at < '2026-07-22 14:17:10+00'`);
        expect(g.rows.map((r) => r.motivo)).toEqual(["deploy"]);
      });
    });

    it("TERMINA em 0 mesmo com linha que não dá para classificar (dados array/escalar, descrição nula, tabela desconhecida, ação desconhecida, registro nulo): toda linha ganha verbo e origem", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        await mistura(c);
        const chamadas = await ateZero(c, 4);
        expect(chamadas).toBeGreaterThan(1);
        expect(await faltam(c)).toBe(0);
        const r = await um<{ n: string; sem: string }>(c, `SELECT count(*) AS n, count(*) FILTER (WHERE verbo IS NULL OR origem IS NULL) AS sem FROM public.audit_log`);
        expect(Number(r.sem)).toBe(0);
        expect(Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_passado_marca`)).n)).toBe(Number(r.n));
      });
    });

    it("lote inválido (0, negativo, nulo, enorme) = P0001 audg670_lote e nada muda; a conta de 'faltam' ignora linha que já tem QUALQUER das 5 colunas (não a devolve para sempre)", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        await mistura(c);
        const total = await faltam(c);
        for (const v of ["0", "-1", "NULL", "20001"]) {
          const e = await erroDe(c, `SELECT public._audit_passado_rodar(${v})`);
          expect(e.code, v).toBe("P0001");
          expect(e.message, v).toMatch(/^audg670_lote/);
        }
        expect(await faltam(c)).toBe(total);
        // uma linha com só UMA coluna preenchida por outro escritor não é candidata (nem contada): nada a devolver
        const meio = await ins(c, { acao: "editar", tabela: "modelos", entidade: "Modelo", user: PESSOA, registro: CARD, descricao: 'Editou Modelo "x"', dados: { nome: D("a", "b") }, em: "2026-12-05 10:00:00+00" });
        await c.query(`UPDATE public.audit_log SET origem = 'pessoa' WHERE id = $1`, [meio]);
        expect(await faltam(c)).toBe(total);
        await ateZero(c, 50);
        expect(await novas(c, meio)).toEqual({ verbo: null, modelo_id: null, rotulo: null, origem: "pessoa", motivo: null });
      });
    });

    it("o lote recusa rodar se audit_log tem gatilho próprio (não dispara gatilho, não grava auditoria de si mesmo): P0001 audg670_gatilho, nada muda", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        await mistura(c);
        await c.query(`CREATE FUNCTION public._audg670_gatilho() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$`);
        await c.query(`CREATE TRIGGER trg_audg670 BEFORE UPDATE ON public.audit_log FOR EACH ROW EXECUTE FUNCTION public._audg670_gatilho()`);
        const total = await faltam(c);
        for (const sql of [`SELECT public._audit_passado_rodar(10)`, `SELECT public._audit_passado_desfazer(10)`]) {
          const e = await erroDe(c, sql);
          expect(e.code).toBe("P0001");
          expect(e.message).toMatch(/^audg670_gatilho/);
        }
        expect(await faltam(c)).toBe(total);
      });
    });
  });

  // ───────────────────────── linhas novas e a volta ─────────────────────────
  describe("a volta zera SÓ o que a ida marcou", () => {
    /** Uma linha NOVA, como a fn_audit grava hoje (verbo + origem preenchidos). */
    const nova = (c: Client, em: string) =>
      c.query(
        `INSERT INTO public.audit_log (id, tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, created_at, verbo, modelo_id, rotulo, origem, motivo)
         VALUES ($1, $2, $3, 'Fulana', 'editar', 'Modelo', 'modelos', $4, 'Editou Modelo "N"', '{"nome":{"de":"a","para":"b"}}', $5, 'editou', $4, 'N', 'pessoa', NULL)`,
        [rid(), T, PESSOA, CARD, em],
      );

    it("ida marca; a volta zera as 5 colunas SÓ das marcadas e apaga as marcas; linha nova (gravada com verbo) nunca é tocada pela ida nem pela volta; linha legada gravada DEPOIS da ida fica como está; ida de novo = mesmo estado", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        await mistura(c);
        const originais = await mapaNovas(c); // tudo nulo
        const imut = await mapaImutaveis(c);
        await ateZero(c, 6);
        const feito = await mapaNovas(c);
        expect(Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_passado_marca`)).n)).toBe(Object.keys(feito).length);
        // depois da ida: uma linha NOVA e uma legada (sem verbo) chegam
        await nova(c, "2026-12-19 10:00:00+00");
        const legada = await ins(c, { acao: "editar", tabela: "tenants", entidade: "Loja", tenant: null, registro: rid(), descricao: 'Editou Loja "L"', dados: { nome: D("a", "b") }, em: "2026-12-19 10:01:00+00" });
        const novaNovas = await mapaNovas(c);
        const idNova = Object.keys(novaNovas).find((k) => !(k in feito) && k !== legada)!;
        // a ida de novo só enxerga a legada (a nova já tem verbo); a nova não muda
        const antesNova = (await c.query(`SELECT verbo, modelo_id, rotulo, origem, motivo FROM public.audit_log WHERE id = $1`, [idNova])).rows[0];
        await ateZero(c, 6);
        expect((await c.query(`SELECT verbo, modelo_id, rotulo, origem, motivo FROM public.audit_log WHERE id = $1`, [idNova])).rows[0]).toEqual(antesNova);
        expect((await novas(c, legada)).verbo).toBe("editou");
        // a VOLTA, em lotes
        let restam = await um<{ f: string }>(c, `SELECT public._audit_passado_desfazer(4) AS f`);
        expect(Number(restam.f)).toBe(Object.keys(feito).length + 1 - 4);
        for (let i = 0; i < 200 && Number(restam.f) > 0; i++) restam = await um<{ f: string }>(c, `SELECT public._audit_passado_desfazer(4) AS f`);
        expect(Number(restam.f)).toBe(0);
        const depois = await mapaNovas(c);
        for (const [id, s] of Object.entries(depois)) {
          if (id === idNova) expect(s, "linha nova intocada").toBe(novaNovas[id]);
          else expect(s, `linha antiga ${id} volta a nula`).toBe(originais[id] ?? "");
        }
        expect(Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_passado_marca`)).n)).toBe(0);
        expect(await mapaImutaveis(c), "a volta também não mexe nas outras colunas").toMatchObject(imut);
        // ida outra vez: o mesmo resultado de antes para as linhas antigas
        await ateZero(c, 2000);
        const outra = await mapaNovas(c);
        for (const id of Object.keys(feito)) expect(outra[id], id).toBe(feito[id]);
        // volta sem nada marcado (as marcas foram refeitas pela 2ª ida; zera, e zera de novo = no-op)
        await um(c, `SELECT public._audit_passado_desfazer(20000)`);
        expect(Number((await um<{ f: string }>(c, `SELECT public._audit_passado_desfazer(20000) AS f`)).f)).toBe(0);
        expect(await mapaNovas(c)).toEqual(depois);
      });
    });

    it("resumo: faltam, marcadas, por regra/verbo/motivo e linhas sem produto; vazio devolve zeros", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        const vazio = (await um<{ r: any }>(c, `SELECT public._audit_passado_resumo() AS r`)).r;
        expect(vazio).toMatchObject({ faltam: 0, marcadas: 0, por_regra: {}, por_verbo: {}, por_motivo: {}, sem_produto: 0 });
        await mistura(c);
        await ateZero(c, 100);
        const r = (await um<{ r: any }>(c, `SELECT public._audit_passado_resumo() AS r`)).r;
        const total = Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_log`)).n);
        expect(r.faltam).toBe(0);
        expect(r.marcadas).toBe(total);
        const soma = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
        expect(soma(r.por_regra)).toBe(total);
        expect(soma(r.por_verbo)).toBe(total);
        expect(Object.keys(r.por_motivo).sort()).toEqual(["deploy", "migração de dados", "não identificado"]);
        expect(r.por_regra.secao).toBe(1);
      });
    });
  });

  // ───────────────────────── _down e _down_drop ─────────────────────────
  describe("volta: _down e _down_drop", () => {
    it("_down zera tudo o que a ida marcou (e só isso), é no-op sem marcas e não precisa de confirmação; idempotente", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        await mistura(c);
        const originais = await mapaNovas(c);
        await ateZero(c, 5);
        await nova(c);
        const novaDepois = await mapaNovas(c);
        await aplicarArquivo(c, MIG.down);
        await zeraTravas(c);
        const d = await mapaNovas(c);
        for (const [id, s] of Object.entries(d)) {
          if (id in originais) expect(s, id).toBe(originais[id]);
          else expect(s, "linha nova intocada").toBe(novaDepois[id]);
        }
        expect(Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_passado_marca`)).n)).toBe(0);
        await aplicarArquivo(c, MIG.down); // no-op
        await zeraTravas(c);
        expect(await mapaNovas(c)).toEqual(d);
        // as funções FICAM (inertes): rodar a ida de novo continua possível
        expect(await md5Vivo(c, SIG_RODAR)).toBe(MD5_670[SIG_RODAR]);
      });

      async function nova(c: Client): Promise<void> {
        await c.query(
          `INSERT INTO public.audit_log (id, tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, created_at, verbo, modelo_id, rotulo, origem)
           VALUES ($1, $2, $3, 'Fulana', 'editar', 'Modelo', 'modelos', $4, 'Editou Modelo "N"', '{"nome":{"de":"a","para":"b"}}', now(), 'editou', $4, 'N', 'pessoa')`,
          [rid(), T, PESSOA, CARD],
        );
      }
    });

    it("_down_drop: recusa sem a confirmação (GUC de sessão) e recusa com marcas vivas; confirmado e sem marcas, apaga as 3 funções e a tabela; a ida volta a criar tudo", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await cenario(c);
        await mistura(c);
        await ateZero(c, 100);
        const drop = async () => {
          try {
            await aplicarArquivo(c, MIG.drop!);
            return null;
          } catch (e: any) {
            return `${e.code}|${e.message}`;
          } finally {
            await zeraTravas(c);
          }
        };
        expect(await drop()).toMatch(/^P0001\|audg670x_confirma/);
        await c.query(`SELECT set_config($1, 'sim', false)`, [GUC_DROP]);
        expect(await drop(), "com marcas vivas").toMatch(/^P0001\|audg670x_marcas/);
        await um(c, `SELECT public._audit_passado_desfazer(20000)`);
        expect(await drop()).toBeNull();
        await c.query(`SELECT set_config($1, '', false)`, [GUC_DROP]);
        expect(await um<{ a: boolean; b: boolean; t: boolean }>(c, `SELECT to_regprocedure($1) IS NULL AS a, to_regprocedure($2) IS NULL AS b, to_regclass('public.audit_passado_marca') IS NULL AS t`, [SIG_RODAR, SIG_RESUMO])).toEqual({ a: true, b: true, t: true });
        await aplica(c);
        expect(await md5Vivo(c, SIG_RODAR)).toBe(MD5_670[SIG_RODAR]);
      });
    });
  });

  describe("ordem entre os _down_drop", () => {
    // Com o gancho AUDG_TXN os blocos das outras tasks já nascem vivos (e o _down da 620000 pode recusar por causa deles): este teste é da ORDEM entre a 670000 e a 610000, roda sem o gancho.
    it.skipIf(!!process.env.AUDG_TXN)("com as funções da passagem vivas o _down_drop da 610000 recusa (audg610x_em_uso, só 1 função cita _audit_verbo); depois do _down_drop DESTA ele passa", async () => {
      await withTx(async (c) => {
        await aplica(c);
        const A610 = AUDG_ARQUIVOS["610000"];
        const tenta = async (rel: string): Promise<string | null> => {
          try {
            await aplicarArquivo(c, rel);
            return null;
          } catch (e: any) {
            return `${e.code}|${e.message}`;
          } finally {
            await zeraTravas(c);
          }
        };
        expect(await tenta(AUDG_ARQUIVOS["620000"].down)).toBeNull();
        await c.query(`SELECT set_config($1, 'sim', false)`, [AUDG_REG["610000"]!.dropGuc!]);
        expect(await tenta(A610.drop!)).toMatch(/^P0001\|audg610x_em_uso: 1 funcao/);
        await desfazAudgDepoisDe(c, "620000"); // o _down e o _down_drop da 670000 (e dos blocos seguintes que tenham registro)
        expect(await md5Vivo(c, SIG_RODAR)).toBeNull();
        expect(await tenta(A610.drop!)).toBeNull();
        await c.query(`SELECT set_config($1, '', false)`, [AUDG_REG["610000"]!.dropGuc!]);
      });
    });
  });

  // ───────────────────────── a cópia inteira (dados reais) + RF-6 ─────────────────────────
  describe("a cópia inteira: tempo, total, contagens e RF-6", () => {
    it("preenche TODAS as linhas antigas em lotes de 2.000 até 0 (mede o lote e o total); as colunas antigas ficam byte a byte iguais; historico_modelo e os 3 extratos devolvem o mesmo resultado", async () => {
      await withTx(async (c) => {
        await aplica(c);
        await comoUsuario(c, UT);
        const lista = async (q: string, p: unknown[] = [T]): Promise<string[]> => (await c.query(q, p)).rows.map((r) => r.id);
        const cards = await lista(
          `SELECT registro_id AS id FROM public.audit_log WHERE tenant_id = $1 AND tabela = 'modelos' AND registro_id IS NOT NULL GROUP BY registro_id ORDER BY count(*) DESC, registro_id LIMIT 2`,
        );
        // cada extrato recebe o id da SUA entidade (o de tecido pede o id da VARIANTE `variantes_tecido`, não o do artigo: com o id errado volta 0 linhas e o teste não compara nada)
        const alvos: [string, string[]][] = [
          ["estoque_extrato_tecido", await lista(`SELECT v.id FROM public.variantes_tecido v WHERE v.tenant_id = $1 AND EXISTS (SELECT 1 FROM public.ocs_tecido_itens i WHERE i.variante_tecido_id = v.id) ORDER BY v.id LIMIT 3`)],
          ["estoque_extrato_aviamento", await lista(`SELECT id FROM public.aviamentos WHERE tenant_id = $1 ORDER BY id LIMIT 3`)],
          ["estoque_extrato_insumo", await lista(`SELECT id FROM public.etiquetas WHERE tenant_id = $1 ORDER BY id LIMIT 3`)],
        ];
        // linhas lidas por leitor (histórico + os 3 extratos): TODOS têm de ter linha antes de comparar (comparar 0 com 0 não prova nada)
        const linhas: Record<string, number> = {};
        const ler = async (): Promise<string[]> => {
          await comoUsuario(c, UT);
          const out: string[] = [];
          linhas.historico = 0;
          for (const [fn] of alvos) linhas[fn] = 0;
          for (const id of cards) {
            const h = (await c.query(`SELECT public.historico_modelo($1) AS h`, [id])).rows[0].h as unknown[];
            linhas.historico += h.length;
            out.push(`historico:${id}:${JSON.stringify(h.map((x) => JSON.stringify(x)).sort())}`);
          }
          for (const [fn, ids] of alvos)
            for (const id of ids)
              for (const r of (await c.query(`SELECT to_jsonb(t) AS e FROM public.${fn}($1) t`, [id])).rows) {
                linhas[fn]++;
                out.push(`${fn}:${id}:${JSON.stringify(r.e)}`);
              }
          return out.sort();
        };
        const leitoresAntes = await ler();
        const linhasAntes = { ...linhas };
        process.stderr.write(`[audg-passado] RF-6, linhas por leitor: ${JSON.stringify(linhasAntes)}\n`);
        for (const nome of ["historico", "estoque_extrato_tecido", "estoque_extrato_aviamento", "estoque_extrato_insumo"]) expect(linhasAntes[nome], `${nome} tem linhas para comparar`).toBeGreaterThan(0);
        await semClaims(c);
        const totalAntes = Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_log`)).n);
        const candidatas = await faltam(c);
        const imut = await mapaImutaveis(c);

        const t0 = Date.now();
        const f1 = await rodar(c, 2000);
        const msLote = Date.now() - t0;
        expect(f1).toBe(candidatas - Math.min(2000, candidatas));
        const t1 = Date.now();
        const chamadas = 1 + (f1 === 0 ? 0 : await ateZero(c, 2000));
        const msTotal = msLote + (Date.now() - t1);
        process.stderr.write(`[audg-passado] cópia: ${totalAntes} linhas, ${candidatas} candidatas; lote de 2.000 ≈ ${msLote} ms (1º); total ${msTotal} ms em ${chamadas} chamada(s)\n`);

        expect(await faltam(c)).toBe(0);
        expect(Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_log`)).n)).toBe(totalAntes);
        expect(await mapaImutaveis(c)).toEqual(imut);
        const r = (await um<{ r: any }>(c, `SELECT public._audit_passado_resumo() AS r`)).r;
        process.stderr.write(`[audg-passado] resumo: ${JSON.stringify(r)}\n`);
        if (process.env.AUDG_PASSADO_DISTRIBUICAO) {
          const d = await c.query(`SELECT tabela, acao, verbo, origem, coalesce(motivo, '-') AS motivo, count(*)::int AS n FROM public.audit_log GROUP BY 1, 2, 3, 4, 5 ORDER BY 6 DESC`);
          process.stderr.write(`[audg-passado] distribuição (tabela|acao|verbo|origem|motivo|n):\n${d.rows.map((x) => [x.tabela, x.acao, x.verbo, x.origem, x.motivo, x.n].join("|")).join("\n")}\n`);
          const sp = await c.query(
            `SELECT a.tabela, a.acao, count(*)::int AS n FROM public.audit_log a JOIN public.audit_passado_marca m ON m.id = a.id
              WHERE a.modelo_id IS NULL AND m.regra = 'regra'
                AND a.tabela IN ('cad', 'estoque_peca_teste_baixas', 'lancamentos', 'modelo_peca_teste_tentativas', 'produtos_acabados', 'controle_qualidade', 'direcionamento', 'direcionamento_lojas', 'estoque_tecido_baixas', 'producao_oficina', 'producao_terceirizados')
              GROUP BY 1, 2 ORDER BY 3 DESC`,
          );
          process.stderr.write(`[audg-passado] sem produto (tabela|acao|n):\n${sp.rows.map((x) => [x.tabela, x.acao, x.n].join("|")).join("\n")}\n`);
          const pv = await c.query(`SELECT count(*)::int AS n FROM public.audit_log WHERE modelo_id IS NOT NULL`);
          process.stderr.write(`[audg-passado] com produto: ${pv.rows[0].n}\n`);
        }
        expect(r.marcadas).toBe(candidatas);
        expect(r.por_regra.regra, "quase tudo vem da regra").toBeGreaterThan(0);
        const semVerbo = Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_log WHERE verbo IS NULL OR origem IS NULL`)).n);
        expect(semVerbo).toBe(0);
        // ninguém ganhou autor: linhas sem user_id continuam sem user_id e viram 'sistema'
        const a = await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.audit_log WHERE (user_id IS NULL) <> (origem = 'sistema')`);
        expect(Number(a.n)).toBe(0);
        // RF-6
        expect(await ler()).toEqual(leitoresAntes);
        expect(linhas, "o mesmo número de linhas depois").toEqual(linhasAntes);
      });
    }, 300000);
  });
});
