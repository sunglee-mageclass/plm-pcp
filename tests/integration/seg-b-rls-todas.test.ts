// Segurança do Deploy E, parte (b) — Tarefa 1 (20261231999800): backups `_bkp_*` com RLS e anti-drift "toda tabela de public tem RLS".
// Furo medido em 27/dez (cópia local, em ROLLBACK): usuário comum da Delight apagou 3 linhas da Ave Rara em `_bkp_msm_dup_20261113`
// (5 tabelas `_bkp_*` sem RLS e com SELECT/DELETE para `authenticated`). SÓ na cópia local; tudo em BEGIN…ROLLBACK.
// Os testes "estado vivo" leem a cópia como ela está (depois de aplicar a 999800 ficam verdes; sem ela, vermelhos de verdade);
// os de "aplica no teste" aplicam o arquivo da migration dentro da transação (aplicarArquivo) e provam o comportamento.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { withTx, um, RODA_SEGB, comoUsuario, usuariosComunsDeDuasLojas, type UsuarioComum } from "./seg-b-helpers";
import { aplicarArquivo } from "./mig-txn";

const MIG = "supabase/migrations/20261231999800_seg_b_rls_bkp.sql";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Tabelas de `public` (comuns e particionadas) sem RLS, pelo catálogo. */
const semRls = async (c: Client): Promise<string[]> =>
  (await c.query(
    `SELECT c.relname FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') AND NOT c.relrowsecurity
      ORDER BY c.relname`,
  )).rows.map((r) => r.relname as string);

type R = { ok: true; n: number } | { ok: false; code: string };
/** Tenta `sql` como o usuário comum `uid` (authenticated). n = count(*) do SELECT ou linhas afetadas do UPDATE/DELETE. */
async function tentar(c: Client, uid: string, sql: string): Promise<R> {
  try {
    return await comoUsuario(c, uid, async () => {
      const leitura = /^\s*SELECT/i.test(sql);
      // UPDATE/DELETE de prova rodam dentro de um savepoint desfeito: o que um usuário apagaria não esconde o furo do usuário seguinte
      if (!leitura) await c.query("SAVEPOINT segb_op");
      try {
        const r = await c.query(sql);
        return { ok: true as const, n: leitura ? Number(r.rows[0].n) : (r.rowCount ?? -1) };
      } finally {
        if (!leitura) {
          await c.query("ROLLBACK TO SAVEPOINT segb_op").catch(() => undefined);
          await c.query("RELEASE SAVEPOINT segb_op").catch(() => undefined);
        }
      }
    });
  } catch (e: any) {
    return { ok: false, code: String(e.code ?? "") };
  }
}
/** Fechado = RLS devolve/afeta 0 linhas OU a tabela nem dá o privilégio (42501). Qualquer outra coisa é furo. */
const fechado = (r: R) => (r.ok ? r.n === 0 : r.code === "42501");
const txt = (r: R) => (r.ok ? `${r.n} linha(s)` : `erro ${r.code}`);

/** Tabelas `_bkp_%` de `public` que existem agora, com a 1ª coluna gravável (para o UPDATE genérico). */
async function bkps(c: Client): Promise<{ relname: string; col: string }[]> {
  return (await c.query(
    `SELECT c.relname,
            (SELECT a.attname FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' AND a.attidentity <> 'a'
              ORDER BY a.attnum LIMIT 1) AS col
       FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') AND c.relname LIKE '\\_bkp\\_%'
      ORDER BY c.relname`,
  )).rows as { relname: string; col: string }[];
}
const contar = async (c: Client, t: string) => Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public."${t}"`)).n);

/** Os dois usuários comuns (lojas diferentes) não leem, não apagam e não mudam nada em NENHUMA `_bkp_%`; o dono (postgres) segue vendo tudo. */
async function confereBkpsFechadas(c: Client, usuarios: UsuarioComum[]): Promise<{ tabelas: number; comLinhas: number }> {
  const lista = await bkps(c);
  expect(lista.length, "nenhuma _bkp_% encontrada: o padrao LIKE esta errado?").toBeGreaterThan(0);
  const furos: string[] = [];
  let comLinhas = 0;
  for (const t of lista) {
    const antes = await contar(c, t.relname);
    if (antes > 0) comLinhas++;
    for (const u of usuarios) {
      const q = `public."${t.relname}"`;
      for (const [op, sql] of [
        ["SELECT", `SELECT count(*)::int AS n FROM ${q}`],
        ["UPDATE", `UPDATE ${q} SET "${t.col}" = "${t.col}"`],
        ["DELETE", `DELETE FROM ${q}`],
      ] as const) {
        const r = await tentar(c, u.id, sql);
        if (!fechado(r)) furos.push(`${t.relname} ${op} como usuario comum de ${u.loja}: ${txt(r)}`);
      }
    }
    const depois = await contar(c, t.relname);
    if (depois !== antes) furos.push(`${t.relname}: tinha ${antes} linha(s) e ficou com ${depois} (usuario comum apagou)`);
  }
  expect(furos, `backups abertos a usuario comum:\n${furos.join("\n")}`).toEqual([]);
  return { tabelas: lista.length, comLinhas };
}

describe.skipIf(!RODA_SEGB)("seg-b 999800 — estado vivo da cópia local", () => {
  it("anti-drift: toda tabela de public tem RLS ligada (a mensagem lista as que não têm)", async () => {
    await withTx(async (c) => {
      const abertas = await semRls(c);
      expect(abertas, `tabelas de public SEM row level security: ${abertas.join(", ")}`).toEqual([]);
    });
  });

  it("usuário comum de OUTRA loja (e da mesma): SELECT = 0, UPDATE e DELETE afetam 0 em toda _bkp_% (sem grant = 42501)", async () => {
    await withTx(async (c) => {
      const [a, b] = await usuariosComunsDeDuasLojas(c);
      expect(a.tenant_id).not.toBe(b.tenant_id);
      const r = await confereBkpsFechadas(c, [a, b]);
      expect(r.comLinhas, "sem nenhum backup com linhas a prova seria vazia").toBeGreaterThan(0);
    });
  });
});

describe.skipIf(!RODA_SEGB)("seg-b 999800 — a migration aplicada dentro da transação do teste", () => {
  it("reaplicar não falha, fecha tudo e os mesmos usuários comuns continuam sem ler/apagar/mudar backup", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG);
      await aplicarArquivo(c, MIG);
      expect(await semRls(c)).toEqual([]);
      const [a, b] = await usuariosComunsDeDuasLojas(c);
      await confereBkpsFechadas(c, [a, b]);
    });
  });

  it("_bkp_teste_segb criada SEM RLS (com linhas): a migration a tranca por padrão do nome, sem policy, e o dono segue vendo", async () => {
    await withTx(async (c) => {
      const [a, b] = await usuariosComunsDeDuasLojas(c);
      await c.query(`CREATE TABLE public._bkp_teste_segb (id int, v text)`);
      await c.query(`INSERT INTO public._bkp_teste_segb VALUES (1, 'x'), (2, 'y')`);
      const rls = async () => (await um<{ r: boolean }>(c, `SELECT relrowsecurity AS r FROM pg_class WHERE oid = 'public._bkp_teste_segb'::regclass`)).r;
      expect(await rls()).toBe(false);
      // sanidade da prova: ANTES da migration o usuário comum de outra loja LÊ as 2 linhas (senão "0 depois" não provaria nada)
      expect(await tentar(c, a.id, `SELECT count(*)::int AS n FROM public._bkp_teste_segb`)).toEqual({ ok: true, n: 2 });

      await aplicarArquivo(c, MIG);

      expect(await rls()).toBe(true);
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_policy WHERE polrelid = 'public._bkp_teste_segb'::regclass`)).n).toBe("0");
      for (const u of [a, b]) {
        expect(await tentar(c, u.id, `SELECT count(*)::int AS n FROM public._bkp_teste_segb`), `SELECT ${u.loja}`).toEqual({ ok: true, n: 0 });
        expect(await tentar(c, u.id, `UPDATE public._bkp_teste_segb SET v = 'z'`), `UPDATE ${u.loja}`).toEqual({ ok: true, n: 0 });
        expect(await tentar(c, u.id, `DELETE FROM public._bkp_teste_segb`), `DELETE ${u.loja}`).toEqual({ ok: true, n: 0 });
      }
      expect(await contar(c, "_bkp_teste_segb")).toBe(2);
      expect((await um<{ v: string }>(c, `SELECT string_agg(v, ',' ORDER BY id) AS v FROM public._bkp_teste_segb`)).v).toBe("x,y");
    });
  });

  it("teste_segb_aberta (sem o prefixo) sem RLS: a migration RECUSA segb800_tabela_sem_rls e não muda nada (nem a _bkp_ ao lado)", async () => {
    await withTx(async (c) => {
      await c.query(`CREATE TABLE public._bkp_teste_segb (id int)`);
      await c.query(`CREATE TABLE public.teste_segb_aberta (id int)`);
      await expect(aplicarArquivo(c, MIG)).rejects.toMatchObject({
        code: "P0001",
        message: expect.stringMatching(/^segb800_tabela_sem_rls: teste_segb_aberta$/),
      });
      const estado = async (t: string) => (await um<{ r: boolean }>(c, `SELECT relrowsecurity AS r FROM pg_class WHERE oid = to_regclass($1)`, [`public.${t}`])).r;
      expect(await estado("teste_segb_aberta")).toBe(false);
      expect(await estado("_bkp_teste_segb")).toBe(false); // tudo-ou-nada: a recusa desfaz o ENABLE da _bkp_ também
    });
  });
});

// Como alguém fura esta trava? Criando outra tabela de backup por script de consulta, sem RLS. O anti-drift acima pega na cópia;
// este pega o script antes de rodar: todo `CREATE TABLE … _bkp_x` em supabase/consultas/ tem de trancar `_bkp_x` na mesma transação.
describe("seg-b 999800 — scripts de consulta que criam _bkp_*", () => {
  const dir = ROOT + "supabase/consultas/";
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?("?)(_bkp_[A-Za-z0-9_]+)\1/gi;
  const achados = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .flatMap((f) => [...readFileSync(dir + f, "utf8").matchAll(re)].map((m) => ({ f, t: m[2] })));

  it("o script do Passo 3 das Etapas PL cria a _bkp_ e está na lista (a regra vale para ele)", () => {
    expect(achados).toContainEqual({ f: "etapas_pl_passo3_limpar_dup_mo.sql", t: "_bkp_msm_dup_20261113" });
  });

  it.each(achados.map((a) => [a.f, a.t]))("%s: %s nasce com ENABLE ROW LEVEL SECURITY e REVOKE ALL de PUBLIC, anon e authenticated", (f, t) => {
    const sql = readFileSync(dir + f, "utf8").replace(/--[^\n]*/g, "");
    const rls = new RegExp(`ALTER\\s+TABLE\\s+(?:public\\.)?"?${t}"?\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, "i");
    const rev = new RegExp(`REVOKE\\s+ALL\\s+ON\\s+(?:TABLE\\s+)?(?:public\\.)?"?${t}"?\\s+FROM\\s+PUBLIC\\s*,\\s*anon\\s*,\\s*authenticated`, "i");
    expect(sql).toMatch(rls);
    expect(sql).toMatch(rev);
    // na ordem certa: tranca ANTES de o script gravar qualquer linha no backup
    const criou = sql.search(new RegExp(`CREATE\\s+TABLE`, "i"));
    const trancou = sql.search(rls);
    const gravou = sql.search(new RegExp(`INSERT\\s+INTO\\s+(?:public\\.)?"?${t}"?`, "i"));
    expect(trancou).toBeGreaterThan(criou);
    if (gravou >= 0) expect(trancou).toBeLessThan(gravou);
  });
});
