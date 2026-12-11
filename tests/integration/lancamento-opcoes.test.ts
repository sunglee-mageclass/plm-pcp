/**
 * Lancamento configuravel em Cadastro > Atributos (Task 1, BANCO): tabela `lancamento_opcoes` (numero interno fixo + nome editavel por loja),
 * RPCs `lancamento_opcao_salvar` / `lancamento_opcao_excluir` / `lancamento_opcoes_uso`, seed por loja (existente, nova e reset_loja).
 * supabase/migrations/20261230100000_lancamento_opcoes.sql + inversos em supabase/rollback/. Desenho:
 * docs/superpowers/specs/2026-12-11-lancamentos-atributo-design.md (secao "Banco (Task 1)").
 *
 * SO na copia local, tudo em BEGIN...ROLLBACK (withTx). A migration e aplicada DENTRO da txn de cada teste por `aplicarArquivo` (mig-txn: remove o
 * BEGIN/COMMIT do arquivo; NUNCA \i) quando a copia ainda nao a tem - depois que o controlador aplicar na copia, o `prepara` so confere.
 * Rodar com a copia QUIETA (a CREATE POLICY da migration prende ~23 tabelas de auth/storage/realtime ate o fim da txn: suites simultaneas dao
 * 55P03/40P01 falsos). Fixtures como postgres SEM JWT (`semJwt`); as chamadas das RPCs vao como o papel `authenticated` (PostgREST de verdade).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, um, comoUsuario, semUsuario, semJwt, ehBancoLocal, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { DIMENSOES, MEDIDAS } from "@/lib/relatorio/catalogo";
import { LANC_SEED_ANTES, LANC_SEED_DEPOIS, aplicaLanc, lancViva, md5LancSucessor, voltaLancamentoSePreciso } from "./lanc-helpers";
import { INVERSOS, aplica as aplicaIntegracao } from "./integracao-helpers";

const MIG = "supabase/migrations/20261230100000_lancamento_opcoes.sql";
const DOWN = "supabase/rollback/20261230100000_lancamento_opcoes_down.sql";
const DOWN_DROP = "supabase/rollback/20261230100000_lancamento_opcoes_down_drop.sql";
const SEED_ANTES = "68fa8c350f62838d7c367d0cfae89997";
const SEED_DEPOIS = "eb4068c29d4bbf3712526cbb8491019c";
const SIG = {
  salvar: "public.lancamento_opcao_salvar(uuid,text)",
  excluir: "public.lancamento_opcao_excluir(uuid)",
  uso: "public.lancamento_opcoes_uso()",
};
const MD5_RPC = {
  depois: { salvar: "3dc6fd7f53cc652ee72ccd2b7b40c7d3", excluir: "e4c2a1264cc168701a6b667ac38fb6b5", uso: "4cf392746cc022ea2419c062bbb54f69" },
  neutro: { salvar: "c356c9a89e5dd2acb14b5e98f8bf14ec", excluir: "9fdd0e681e5d73ea7d9f52191c705779", uso: "c6c4676fb346c9fc291f0ba4f453485e" },
};

// M9: _relatorio_catalogo() (so o rotulo da dimensao 'semana'; a chave nao muda). ANTES = texto da migration 20261125105000.
const CAT_SIG = "public._relatorio_catalogo()";
const CAT_ANTES = "06d88f981d36c5c85dc8b2078e552430";
const CAT_DEPOIS = "453618c4253122b92f87182855a1ff08";

const T = TENANT_TESTE;
const SUPER = USER_TESTE;
const U_COMUM = "11a2c0b0-0000-4000-8000-0000000000c1";
const U_ADMIN = "11a2c0b0-0000-4000-8000-0000000000a1";
const RAND = "00000000-11a2-4000-8000-00000000dead"; // uuid que nao existe

type Res = { ok: true; rows: any[] } | { ok: false; code: string; msg: string };
/** Roda `sql` como o papel `role` (PostgREST real) num SAVEPOINT; erro volta ao savepoint e vira { ok: false }. */
async function como(c: Client, role: "authenticated" | "anon" | null, sql: string, params: any[] = []): Promise<Res> {
  await c.query("SAVEPOINT lanc_x");
  try {
    if (role) await c.query(`SET LOCAL ROLE ${role}`);
    const r = await c.query(sql, params);
    if (role) await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT lanc_x");
    return { ok: true, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT lanc_x");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT lanc_x");
    return { ok: false, code: String(e.code ?? ""), msg: String(e.message ?? "") };
  }
}
const txt = (r: Res) => (r.ok ? "PASSOU" : `${r.code} ${r.msg}`);

const salvar = (c: Client, id: string | null, nome: string | null) =>
  como(c, "authenticated", "SELECT public.lancamento_opcao_salvar($1::uuid, $2::text) AS r", [id, nome]);
const excluir = (c: Client, id: string | null) => como(c, "authenticated", "SELECT public.lancamento_opcao_excluir($1::uuid) AS r", [id]);
const usoRpc = (c: Client) => como(c, "authenticated", "SELECT numero, qtd::int AS qtd FROM public.lancamento_opcoes_uso() ORDER BY numero");

/** Cria uma opcao (como authenticated) e devolve {id, numero, nome}; falha do teste mostra o erro real. */
async function criar(c: Client, nome: string): Promise<{ id: string; numero: number; nome: string }> {
  const r = await salvar(c, null, nome);
  if (!r.ok) throw new Error(`criar "${nome}": ${txt(r)}`);
  return r.rows[0].r;
}
async function opcoes(c: Client, tenant = T): Promise<{ id: string; numero: number; nome: string }[]> {
  return (await c.query("SELECT id, numero, nome FROM public.lancamento_opcoes WHERE tenant_id = $1 ORDER BY numero", [tenant])).rows;
}
async function md5De(c: Client, sig: string): Promise<string | null> {
  return (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
}
async function outraLoja(c: Client): Promise<string> {
  return (await um<{ id: string }>(c, "SELECT id FROM public.tenants WHERE id <> $1 ORDER BY id LIMIT 1", [T])).id;
}

async function usuario(c: Client, uid: string, admin: boolean): Promise<void> {
  await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
  await c.query(
    `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
     ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
    [uid, T, `${uid}@teste`, `Lanc ${admin ? "admin" : "comum"}`],
  );
  if (admin) await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin') ON CONFLICT DO NOTHING`, [uid]);
}
/** Permissoes por pagina do usuario comum: TROCA todas as de antes pelas dadas ([pagina, editar]). */
async function perms(c: Client, uid: string, lista: [string, boolean][]): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
    for (const [pagina, editar] of lista) {
      await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, $4)`, [uid, T, pagina, editar]);
    }
  });
}

/** Garante o estado "depois" na txn (aplica a migration se a copia ainda nao a tem) e deixa o usuario comum/admin prontos. */
async function prepara(c: Client): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '120s'");
  if ((await um<{ t: string | null }>(c, "SELECT to_regclass('public.lancamento_opcoes')::text AS t")).t === null) {
    await c.query("SET LOCAL lock_timeout = '3s'");
    await aplicarArquivo(c, MIG);
  }
  await c.query("SET LOCAL lock_timeout = '3s'");
  await semUsuario(c);
  // determinismo: a Loja Teste parte de 1..5 com nome = numero, seja qual for o que a copia tem configurado (so na txn)
  await c.query("DELETE FROM public.lancamento_opcoes WHERE tenant_id = $1", [T]);
  await c.query("INSERT INTO public.lancamento_opcoes (tenant_id, numero, nome) SELECT $1, g, g::text FROM generate_series(1, 5) g", [T]);
  await usuario(c, U_COMUM, false);
  await usuario(c, U_ADMIN, true);
  await comoUsuario(c, SUPER); // super admin da Loja Teste (fixa users.tenant_id = T na txn)
}

// ---------------------------------------------------------------- fixtures de uso (como postgres, sem JWT) ----------------------------------------------------------------
const FONTES = [
  "modelos.semana",
  "produtos_acabados.semana",
  "produtos_importados.semana",
  "colecao_semanas.semana",
  "colecao_semana_categorias.semana",
  "colecao_subcolecoes.semanas",
  "colecao_subcolecoes.datas_semanas",
  "colecao_pv_itens.qtd_semanas",
] as const;
type Fonte = (typeof FONTES)[number];

/** Grava UMA ocorrencia de uso de `numero` na `fonte` da loja `tenant`. */
async function semeiaUso(c: Client, fonte: Fonte, numero: number | string, tenant = T): Promise<void> {
  const n = String(numero);
  await semJwt(c, async () => {
    const colecao = async () =>
      (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'ITEST lanc ' || gen_random_uuid()::text) RETURNING id`, [tenant])).id;
    switch (fonte) {
      case "modelos.semana":
        await c.query(`INSERT INTO public.modelos (tenant_id, nome, semana) VALUES ($1, 'ITEST lanc', $2)`, [tenant, n]);
        break;
      case "produtos_acabados.semana":
        await c.query(`INSERT INTO public.produtos_acabados (tenant_id, nome, semana) VALUES ($1, 'ITEST lanc', $2)`, [tenant, n]);
        break;
      case "produtos_importados.semana":
        await c.query(`INSERT INTO public.produtos_importados (tenant_id, nome, semana) VALUES ($1, 'ITEST lanc', $2)`, [tenant, n]);
        break;
      case "colecao_semanas.semana":
        await c.query(`INSERT INTO public.colecao_semanas (tenant_id, colecao_id, semana) VALUES ($1, $2, $3)`, [tenant, await colecao(), n]);
        break;
      case "colecao_semana_categorias.semana": {
        const cat = await um<{ id: string }>(c, `SELECT id FROM public.categorias_produto WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [tenant]);
        if (!cat) throw new Error("a loja precisa de uma categoria de produto na copia (colecao_semana_categorias.categoria_id)");
        await c.query(`INSERT INTO public.colecao_semana_categorias (tenant_id, colecao_id, semana, categoria_id) VALUES ($1, $2, $3, $4)`, [tenant, await colecao(), n, cat.id]);
        break;
      }
      case "colecao_subcolecoes.semanas":
        await c.query(`INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, semanas) VALUES ($1, $2, 'ITEST sub', ARRAY[$3::int])`, [tenant, await colecao(), n]);
        break;
      case "colecao_subcolecoes.datas_semanas":
        await c.query(
          `INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, datas_semanas) VALUES ($1, $2, 'ITEST sub', jsonb_build_object($3::text, '2026-12-01'))`,
          [tenant, await colecao(), n],
        );
        break;
      case "colecao_pv_itens.qtd_semanas": {
        const col = await colecao();
        const sub = await um<{ id: string }>(c, `INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome) VALUES ($1, $2, 'ITEST sub') RETURNING id`, [tenant, col]);
        await c.query(`INSERT INTO public.colecao_pv_itens (tenant_id, colecao_id, subcolecao_id, qtd_semanas) VALUES ($1, $2, $3, jsonb_build_object($4::text, 10))`, [tenant, col, sub.id, n]);
        break;
      }
    }
  });
}
/** Zera o uso de `numero` em TODAS as fontes da loja (so a txn do teste; volta no ROLLBACK). */
async function limpaUso(c: Client, numero: number, tenant = T): Promise<void> {
  const n = String(numero);
  await semJwt(c, async () => {
    await c.query(`DELETE FROM public.modelos WHERE tenant_id = $1 AND nome = 'ITEST lanc' AND semana = $2`, [tenant, n]);
    await c.query(`DELETE FROM public.produtos_acabados WHERE tenant_id = $1 AND nome = 'ITEST lanc' AND semana = $2`, [tenant, n]);
    await c.query(`DELETE FROM public.produtos_importados WHERE tenant_id = $1 AND nome = 'ITEST lanc' AND semana = $2`, [tenant, n]);
    await c.query(`DELETE FROM public.colecoes WHERE tenant_id = $1 AND nome LIKE 'ITEST lanc %'`, [tenant]); // cascata: semanas, categorias, subcolecoes, pv_itens
  });
}

const D = describe.skipIf(!hasDb || !ehBancoLocal());

D("Lancamento configuravel — seed e migration (copia local, txn revertida)", () => {
  it("seed: toda loja tem 1..5 com nome = numero; uso fora de 1..5 vira opcao; reaplicar nao recria opcao que a loja removeu", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const outra = await outraLoja(c);
      // refaz o seed do zero NA txn: limpa a tabela inteira e reaplica a migration (idempotente)
      await semJwt(c, () => c.query("DELETE FROM public.lancamento_opcoes"));
      await semeiaUso(c, "modelos.semana", 12);
      await semeiaUso(c, "colecao_subcolecoes.semanas", 7);
      await semeiaUso(c, "colecao_pv_itens.qtd_semanas", 9, outra);
      await aplicarArquivo(c, MIG);
      await c.query("SET LOCAL lock_timeout = '3s'");
      const lojas = (await c.query("SELECT id FROM public.tenants")).rows.map((r) => r.id as string);
      for (const t of lojas) {
        const o = await opcoes(c, t);
        const nums = o.map((x) => x.numero);
        for (const n of [1, 2, 3, 4, 5]) expect(nums, `loja ${t}: falta o numero ${n}`).toContain(n);
        for (const x of o) expect(x.nome, `loja ${t}: nome = numero`).toBe(String(x.numero));
      }
      expect((await opcoes(c, T)).map((x) => x.numero)).toEqual([1, 2, 3, 4, 5, 7, 12]);
      expect((await opcoes(c, outra)).map((x) => x.numero)).toContain(9);
      expect((await opcoes(c, outra)).map((x) => x.numero)).not.toContain(12);
      // reaplicar NAO recria o que a loja removeu (seed so para loja sem linha): loja efemera com 1..5, sem uso, perde a opcao 5
      const x = await um<{ id: string }>(c, `INSERT INTO public.tenants (nome) VALUES ('__ITEST_LANC_REAPLICA__') RETURNING id`);
      await c.query("SELECT public._seed_tenant_defaults($1)", [x.id]);
      await semJwt(c, () => c.query("DELETE FROM public.lancamento_opcoes WHERE tenant_id = $1 AND numero = 5", [x.id]));
      await aplicarArquivo(c, MIG);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect((await opcoes(c, x.id)).map((o) => o.numero)).toEqual([1, 2, 3, 4]);
      expect((await opcoes(c, T)).map((o) => o.numero)).toEqual([1, 2, 3, 4, 5, 7, 12]);
    });
  });

  it("migration RECUSA valor em uso que nao e inteiro positivo (P0001 ASCII, nada muda); vazio e so espacos nao contam", async () => {
    await withTx(async (c) => {
      await prepara(c);
      // vazio / so espacos: nao e uso -> a migration passa
      await semJwt(c, async () => {
        await c.query(`INSERT INTO public.modelos (tenant_id, nome, semana) VALUES ($1, 'ITEST lanc', '   ')`, [T]);
        await c.query(`INSERT INTO public.modelos (tenant_id, nome, semana) VALUES ($1, 'ITEST lanc', '')`, [T]);
      });
      await aplicarArquivo(c, MIG);
      await c.query("SET LOCAL lock_timeout = '3s'");
      for (const ruim of ["abc", "0", "03", " 3", "1.5", "-2", "1234567890"]) {
        await semJwt(c, async () => {
          await c.query(`DELETE FROM public.modelos WHERE tenant_id = $1 AND nome = 'ITEST lanc' AND semana = ANY($2)`, [T, ["abc", "0", "03", " 3", "1.5", "-2", "1234567890"]]);
          await c.query(`INSERT INTO public.modelos (tenant_id, nome, semana) VALUES ($1, 'ITEST lanc', $2)`, [T, ruim]);
        });
        await expect(aplicarArquivo(c, MIG), `valor "${ruim}"`).rejects.toThrow(/lancamento_valor_invalido/);
        await c.query("SET LOCAL lock_timeout = '3s'");
      }
      // jsonb (chave) e array fora do padrao tambem recusam
      await semJwt(c, async () => {
        await c.query(`DELETE FROM public.modelos WHERE tenant_id = $1 AND nome = 'ITEST lanc'`, [T]);
        const col = (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'ITEST lanc ' || gen_random_uuid()::text) RETURNING id`, [T])).id;
        await c.query(`INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, datas_semanas) VALUES ($1, $2, 'ITEST sub', '{"sem-um": "2026-12-01"}')`, [T, col]);
      });
      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/lancamento_valor_invalido.*colecao_subcolecoes\.datas_semanas=sem-um/);
      await c.query("SET LOCAL lock_timeout = '3s'");
      await semJwt(c, () => c.query(`DELETE FROM public.colecoes WHERE tenant_id = $1 AND nome LIKE 'ITEST lanc %'`, [T]));
      await semJwt(c, async () => {
        const col = (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'ITEST lanc ' || gen_random_uuid()::text) RETURNING id`, [T])).id;
        await c.query(`INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, semanas) VALUES ($1, $2, 'ITEST sub', ARRAY[0])`, [T, col]);
      });
      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/lancamento_valor_invalido.*colecao_subcolecoes\.semanas=0/);
    });
  });

  it("loja NOVA recebe o seed 1..5 do _seed_tenant_defaults (idempotente) e _seed_tenant_defaults esta no DEPOIS (md5)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      expect(await md5De(c, "public._seed_tenant_defaults(uuid)")).toBe(SEED_DEPOIS);
      const t = await um<{ id: string }>(c, `INSERT INTO public.tenants (nome) VALUES ('__ITEST_LANC__') RETURNING id`);
      await c.query("SELECT public._seed_tenant_defaults($1)", [t.id]);
      await c.query("SELECT public._seed_tenant_defaults($1)", [t.id]); // 2x: sem duplicar nem falhar
      const o = await opcoes(c, t.id);
      expect(o.map((x) => [x.numero, x.nome])).toEqual([[1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"]]);
    });
  });

  it("reset_loja (super admin) apaga o que a loja configurou e devolve 1..5 com nomes 1..5 (o _wipe_tenant_core pega a tabela pelo loop de tenant_id)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const nova = await criar(c, "Pre-colecao");
      const um1 = (await opcoes(c)).find((x) => x.numero === 1)!;
      const r = await salvar(c, um1.id, "A");
      expect(r.ok, txt(r)).toBe(true);
      expect((await opcoes(c)).length).toBeGreaterThanOrEqual(6);
      expect(nova.numero).toBeGreaterThanOrEqual(6);
      const antes = (await opcoes(c)).map((x) => x.id);
      await comoUsuario(c, SUPER);
      await c.query("SELECT public.reset_loja($1)", [T]);
      const depois = await opcoes(c);
      expect(depois.map((x) => [x.numero, x.nome])).toEqual([[1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"]]);
      for (const x of depois) expect(antes, "id antigo nao pode sobreviver ao reset").not.toContain(x.id);
    });
  });
});

D("Lancamento configuravel — RPCs (copia local, txn revertida)", () => {
  it("criar: numero = max+1 da loja, nome sem espacos/tab/quebra nas pontas, devolve {id, numero, nome}; a loja le pelo select; auditoria registra", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const max = (await opcoes(c)).reduce((m, x) => Math.max(m, x.numero), 0);
      const a = await criar(c, "  Pre-colecao  ");
      expect(a).toMatchObject({ numero: max + 1, nome: "Pre-colecao" });
      expect(a.id).toMatch(/^[0-9a-f-]{36}$/);
      const b = await criar(c, "\t Verao\n");
      expect(b).toMatchObject({ numero: max + 2, nome: "Verao" });
      // numero e inteiro e a loja le a lista pelo select direto (RLS da propria loja)
      const lista = await como(c, "authenticated", "SELECT numero, nome FROM public.lancamento_opcoes ORDER BY numero");
      expect(lista.ok && lista.rows.filter((r: any) => r.numero > max).map((r: any) => [r.numero, r.nome])).toEqual([[max + 1, "Pre-colecao"], [max + 2, "Verao"]]);
      // letra ou palavra e permitido como nome (o numero continua o identificador)
      const l = await criar(c, "A");
      expect(l).toMatchObject({ numero: max + 3, nome: "A" });
      // auditoria (fn_audit): 1 linha 'criar' por opcao criada pelo usuario
      const aud = await um<{ n: string }>(c, `SELECT count(*)::text AS n FROM public.audit_log WHERE tabela = 'lancamento_opcoes' AND acao = 'criar' AND registro_id = $1`, [a.id]);
      expect(aud.n).toBe("1");
    });
  });

  it("criar (M1): numero = 1 + o MAIOR entre as opcoes e os numeros EM USO — removido que ainda esta gravado e orfao nao sao reaproveitados", async () => {
    await withTx(async (c) => {
      await prepara(c);
      // (a) a loja criou a opcao 6 e a removeu (sem uso); depois um registro (aba velha/API) gravou '6': o proximo nasce 7, nunca 6
      //     (o '6' gravado nao adota o nome novo). A copia usa 1..5 nos registros da Loja Teste: por isso o teste parte do 6.
      const seis = await criar(c, "Seis");
      expect(seis.numero).toBe(6);
      expect((await excluir(c, seis.id)).ok).toBe(true);
      expect((await opcoes(c)).map((o) => o.numero)).toEqual([1, 2, 3, 4, 5]);
      await semeiaUso(c, "modelos.semana", 6);
      const a = await criar(c, "Depois do 6");
      expect(a.numero).toBe(7);
      // (b) orfao em OUTRA fonte e com numero alto (9, sem opcao): o proximo passa por cima dele (10)
      await semeiaUso(c, "colecao_subcolecoes.datas_semanas", 9);
      const b = await criar(c, "Depois do 9");
      expect(b.numero).toBe(10);
      // (c) sem orfao maior que o maior cadastrado, segue max+1 das opcoes (11 = 10 + 1)
      const d = await criar(c, "Seguinte");
      expect(d.numero).toBe(11);
      // uso de OUTRA loja nao conta: so a loja do usuario entra na conta
      const outra = await outraLoja(c);
      await semeiaUso(c, "modelos.semana", 40, outra);
      const e = await criar(c, "Ignora a outra loja");
      expect(e.numero).toBe(12);
    });
  });

  it("renomear: muda so o nome (numero e id iguais); maiuscula/minuscula do proprio nome vale; os registros continuam guardando o NUMERO", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const dois = (await opcoes(c)).find((x) => x.numero === 2)!;
      // um card que usa o numero 2: renomear a opcao nao pode tocar nele (nem regravar, nem subir rev)
      await semeiaUso(c, "modelos.semana", 2);
      const m = await um<{ id: string; semana: string; rev: number }>(c, `SELECT id, semana, rev FROM public.modelos WHERE tenant_id = $1 AND nome = 'ITEST lanc'`, [T]);
      const r = await salvar(c, dois.id, "  Semana B ");
      expect(r.ok, txt(r)).toBe(true);
      expect(r.ok && r.rows[0].r).toEqual({ id: dois.id, numero: 2, nome: "Semana B" });
      const m2 = await um<{ semana: string; rev: number }>(c, `SELECT semana, rev FROM public.modelos WHERE id = $1`, [m.id]);
      expect(m2).toEqual({ semana: "2", rev: m.rev });
      // so a caixa do proprio nome muda: nao e "repetido"
      const r2 = await salvar(c, dois.id, "SEMANA b");
      expect(r2.ok && r2.rows[0].r.nome).toBe("SEMANA b");
      // letra no lugar do numero
      const um1 = (await opcoes(c)).find((x) => x.numero === 1)!;
      const r3 = await salvar(c, um1.id, "A");
      expect(r3.ok && r3.rows[0].r).toMatchObject({ numero: 1, nome: "A" });
      expect((await opcoes(c)).find((x) => x.numero === 1)!.nome).toBe("A");
    });
  });

  it("nome vazio (''/espacos/tab/null) recusado: P0001 lancamento_nome_vazio — ao criar e ao renomear", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const um1 = (await opcoes(c)).find((x) => x.numero === 1)!;
      for (const ruim of ["", "   ", "\t\n ", null]) {
        for (const id of [null, um1.id]) {
          const r = await salvar(c, id, ruim);
          expect(r.ok, `${JSON.stringify(ruim)} id=${id}`).toBe(false);
          if (!r.ok) {
            expect(r.code).toBe("P0001");
            expect(r.msg).toBe("lancamento_nome_vazio");
          }
        }
      }
      expect((await opcoes(c)).find((x) => x.numero === 1)!.nome).toBe("1"); // nada mudou
    });
  });

  it("nome repetido recusado (sem diferenciar maiuscula nem espaco nas pontas): criar e renomear; mesmo nome em OUTRA loja pode", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const o = await opcoes(c);
      const tres = o.find((x) => x.numero === 3)!;
      const criada = await criar(c, "Capsula");
      for (const nome of ["capsula", "  CAPSULA ", "Capsula", "3"]) {
        const r = await salvar(c, null, nome);
        expect(r.ok, `criar "${nome}"`).toBe(false);
        if (!r.ok) {
          expect(r.code).toBe("P0001");
          expect(r.msg).toBe("lancamento_nome_repetido");
        }
      }
      // renomear a opcao 4 para o nome da 3 ("3"), ou da criada, em outra caixa
      const quatro = o.find((x) => x.numero === 4)!;
      for (const nome of [" 3 ", "CAPSULA"]) {
        const r = await salvar(c, quatro.id, nome);
        expect(r.ok, `renomear para "${nome}"`).toBe(false);
        if (!r.ok) expect(r.msg).toBe("lancamento_nome_repetido");
      }
      expect((await opcoes(c)).find((x) => x.numero === 4)!.nome).toBe("4");
      expect(criada.numero).toBeGreaterThan(5);
      // o indice unico (tenant, lower(btrim(nome))) e o ultimo recurso: INSERT cru como postgres tambem barra
      await expect(c.query(`INSERT INTO public.lancamento_opcoes (tenant_id, numero, nome) VALUES ($1, 999, ' CAPSULA')`, [T])).rejects.toThrow(/lancamento_opcoes_tenant_nome_uk/);
    });
  });

  it("nome repetido: OUTRA loja pode usar o mesmo nome (a regra e por loja)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const outra = await outraLoja(c);
      await semJwt(c, () => c.query(`UPDATE public.lancamento_opcoes SET nome = 'Capsula' WHERE tenant_id = $1 AND numero = 1`, [outra]));
      const r = await criar(c, "Capsula"); // na loja T: livre
      expect(r.nome).toBe("Capsula");
    });
  });

  it("excluir livre: remove a opcao; id inexistente = lancamento_nao_encontrado; excluir nao renumera as outras", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const x = await criar(c, "Temporaria");
      const antes = (await opcoes(c)).map((o) => o.numero);
      const r = await excluir(c, x.id);
      expect(r.ok, txt(r)).toBe(true);
      const depois = (await opcoes(c)).map((o) => o.numero);
      expect(depois).toEqual(antes.filter((n) => n !== x.numero));
      const r2 = await excluir(c, x.id); // ja nao existe
      expect(r2.ok).toBe(false);
      if (!r2.ok) expect([r2.code, r2.msg]).toEqual(["P0001", "lancamento_nao_encontrado"]);
      const r3 = await excluir(c, RAND);
      expect(r3.ok === false && r3.msg).toBe("lancamento_nao_encontrado");
      const r4 = await excluir(c, null);
      expect(r4.ok === false && r4.msg).toBe("lancamento_nao_encontrado");
      // renomear id inexistente
      const r5 = await salvar(c, RAND, "X");
      expect(r5.ok === false && r5.msg).toBe("lancamento_nao_encontrado");
    });
  });

  it("excluir a ULTIMA opcao da loja e recusado (P0001 lancamento_ultima_opcao, ASCII); com 2 opcoes a primeira sai, a que sobrou nao", async () => {
    await withTx(async (c) => {
      await prepara(c);
      // a copia usa 1..5 nos registros da Loja Teste: parte de uma loja com UMA opcao so (a 6, sem uso) tirando as outras direto (so a txn)
      const x = await criar(c, "Unica");
      expect(x.numero).toBe(6);
      await semJwt(c, () => c.query("DELETE FROM public.lancamento_opcoes WHERE tenant_id = $1 AND numero <> $2", [T, x.numero]));
      expect((await opcoes(c)).map((o) => o.id)).toEqual([x.id]);
      const r = await excluir(c, x.id);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect([r.code, r.msg]).toEqual(["P0001", "lancamento_ultima_opcao"]);
        expect(r.msg).toMatch(/^[\x20-\x7e]+$/); // ASCII puro
      }
      expect((await opcoes(c)).map((o) => o.id)).toEqual([x.id]); // nada foi apagado
      // a recusa vem ANTES da de uso (a lista nunca fica vazia, em uso ou nao)
      await semeiaUso(c, "modelos.semana", x.numero);
      const r2 = await excluir(c, x.id);
      expect(r2.ok === false && r2.msg).toBe("lancamento_ultima_opcao");
      await limpaUso(c, x.numero);
      // criando outra opcao a antiga volta a poder sair; a nova vira a ultima e fica
      const nova = await criar(c, "Nova unica");
      expect(nova.numero).toBe(7);
      const r3 = await excluir(c, x.id);
      expect(r3.ok, txt(r3)).toBe(true);
      const r4 = await excluir(c, nova.id);
      expect(r4.ok === false && r4.msg).toBe("lancamento_ultima_opcao");
      // renomear a ultima segue permitido
      const r5 = await salvar(c, nova.id, "Renomeada");
      expect(r5.ok, txt(r5)).toBe(true);
      // a conta e POR LOJA: outras lojas tem as proprias opcoes e nao mudam o que acontece na T
      const outra = await outraLoja(c);
      expect((await opcoes(c, outra)).length).toBeGreaterThanOrEqual(1);
      expect((await opcoes(c)).map((o) => o.nome)).toEqual(["Renomeada"]);
    });
  });

  for (const fonte of FONTES) {
    it(`excluir em uso recusado: ${fonte} (P0001 'lancamento_em_uso: N'); o uso aparece em lancamento_opcoes_uso; sem uso exclui`, async () => {
      await withTx(async (c) => {
        await prepara(c);
        const x = await criar(c, "Em uso");
        await semeiaUso(c, fonte, x.numero);
        const r = await excluir(c, x.id);
        expect(r.ok).toBe(false);
        if (!r.ok) expect([r.code, r.msg]).toEqual(["P0001", "lancamento_em_uso: 1"]);
        expect((await opcoes(c)).map((o) => o.id)).toContain(x.id); // nao apagou
        const u = await usoRpc(c);
        expect(u.ok && u.rows.find((row: any) => row.numero === x.numero)).toEqual({ numero: x.numero, qtd: 1 });
        // 2o uso na mesma fonte: a contagem sobe (N = quantos usam)
        await semeiaUso(c, fonte, x.numero);
        const r2 = await excluir(c, x.id);
        expect(r2.ok === false && r2.msg).toBe("lancamento_em_uso: 2");
        // sem ninguem usando, exclui
        await limpaUso(c, x.numero);
        const r3 = await excluir(c, x.id);
        expect(r3.ok, txt(r3)).toBe(true);
        expect((await opcoes(c)).map((o) => o.id)).not.toContain(x.id);
      });
    });
  }

  it("lancamento_opcoes_uso: so numero com uso (qtd > 0), soma as 8 fontes; vazio nao conta; uso de OUTRA loja nao entra", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const outra = await outraLoja(c);
      const x = await criar(c, "Somada");
      for (const f of FONTES) await semeiaUso(c, f, x.numero);
      await semeiaUso(c, "modelos.semana", x.numero, outra); // outra loja: nao conta aqui
      await semJwt(c, () => c.query(`INSERT INTO public.modelos (tenant_id, nome, semana) VALUES ($1, 'ITEST lanc', '')`, [T]));
      const u = await usoRpc(c);
      expect(u.ok, txt(u)).toBe(true);
      const mine = u.ok ? u.rows.find((row: any) => row.numero === x.numero) : null;
      expect(mine).toEqual({ numero: x.numero, qtd: FONTES.length });
      expect(u.ok && u.rows.every((row: any) => row.qtd > 0)).toBe(true);
      // a outra loja pode excluir o numero dela mesmo com uso na T? (aqui: a T tem uso -> recusa com N=8)
      const r = await excluir(c, x.id);
      expect(r.ok === false && r.msg).toBe(`lancamento_em_uso: ${FONTES.length}`);
    });
  });

  it("outra loja isolada: nao le, nao renomeia, nao exclui opcao de outra loja (mesmo erro de id inexistente); uso de outra loja nao bloqueia", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const outra = await outraLoja(c);
      const alheia = (await opcoes(c, outra)).find((o) => o.numero === 1)!;
      // RLS: authenticated enxerga so a propria loja
      const lojas = await como(c, "authenticated", "SELECT DISTINCT tenant_id FROM public.lancamento_opcoes");
      expect(lojas.ok && lojas.rows.map((r: any) => r.tenant_id)).toEqual([T]);
      const r1 = await salvar(c, alheia.id, "Invadiu");
      expect(r1.ok === false && [r1.code, r1.msg]).toEqual(["P0001", "lancamento_nao_encontrado"]);
      const r2 = await excluir(c, alheia.id);
      expect(r2.ok === false && [r2.code, r2.msg]).toEqual(["P0001", "lancamento_nao_encontrado"]);
      expect((await opcoes(c, outra)).find((o) => o.numero === 1)).toEqual(alheia); // intacta
      // numero criado na T e usado SO na outra loja: excluir na T passa
      const x = await criar(c, "So aqui");
      await semeiaUso(c, "modelos.semana", x.numero, outra);
      const r3 = await excluir(c, x.id);
      expect(r3.ok, txt(r3)).toBe(true);
    });
  });

  it("sem permissao recusado: 42501 sem_permissao_pagina: cadastro_atributos...; so ver nao basta; editar a pagina OU a secao lancamentos basta; uso() so pede login", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const um1 = (await opcoes(c)).find((x) => x.numero === 1)!;
      const NEG = /^sem_permissao_pagina: cadastro_atributos/;
      const comoU = async (uid: string) => comoUsuario(c, uid);

      // (a) usuario comum SEM nenhuma permissao de atributos
      await perms(c, U_COMUM, []);
      await comoU(U_COMUM);
      for (const r of [await salvar(c, null, "Nao pode"), await salvar(c, um1.id, "Nao pode"), await excluir(c, um1.id)]) {
        expect(r.ok, txt(r)).toBe(false);
        if (!r.ok) {
          expect(r.code).toBe("42501");
          expect(r.msg).toMatch(NEG);
        }
      }
      // so VER a pagina de atributos nao da edicao
      await perms(c, U_COMUM, [["cadastro_atributos", false]]);
      const rv = await salvar(c, null, "Nao pode");
      expect(rv.ok === false && rv.code).toBe("42501");
      // editar OUTRA secao de atributos (ex.: cores) tambem nao
      await perms(c, U_COMUM, [["cadastro_atributos:cores", true]]);
      expect((await salvar(c, null, "Nao pode")).ok).toBe(false);
      // leitura do uso so pede login + loja
      const u = await usoRpc(c);
      expect(u.ok, txt(u)).toBe(true);
      expect((await opcoes(c)).find((o) => o.id === um1.id)!.nome).toBe("1");

      // (b) editar a pagina cadastro_atributos
      await perms(c, U_COMUM, [["cadastro_atributos", true]]);
      const ok1 = await salvar(c, null, "Pela pagina");
      expect(ok1.ok, txt(ok1)).toBe(true);
      // (c) editar so a secao lancamentos
      await perms(c, U_COMUM, [["cadastro_atributos:lancamentos", true]]);
      const ok2 = await salvar(c, null, "Pela secao");
      expect(ok2.ok, txt(ok2)).toBe(true);
      const ok3 = await excluir(c, ok2.ok ? ok2.rows[0].r.id : null);
      expect(ok3.ok, txt(ok3)).toBe(true);
      // (d) admin da loja e super admin passam sem linha de permissao
      await comoU(U_ADMIN);
      expect((await salvar(c, null, "Admin")).ok).toBe(true);
      await comoU(SUPER);
      expect((await salvar(c, null, "Super")).ok).toBe(true);
    });
  });

  it("sem login / sem loja: 42501 lancamento_nao_autenticado; anon nao executa; _core nao e executavel pelo authenticated", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await semUsuario(c);
      const r = await como(c, null, "SELECT public.lancamento_opcao_salvar(NULL::uuid, 'X'::text)");
      expect(r.ok === false && [r.code, r.msg]).toEqual(["42501", "lancamento_nao_autenticado"]);
      const r2 = await como(c, null, "SELECT * FROM public.lancamento_opcoes_uso()");
      expect(r2.ok === false && r2.msg).toBe("lancamento_nao_autenticado");
      for (const sig of [SIG.salvar, SIG.excluir, SIG.uso]) {
        expect((await um<{ v: boolean }>(c, `SELECT has_function_privilege('anon', '${sig}', 'EXECUTE') AS v`)).v, `anon ${sig}`).toBe(false);
        expect((await um<{ v: boolean }>(c, `SELECT has_function_privilege('authenticated', '${sig}', 'EXECUTE') AS v`)).v, `authenticated ${sig}`).toBe(true);
      }
      for (const sig of ["public._lancamento_valores_core(uuid)", "public._lancamento_uso_core(uuid)"]) {
        for (const papel of ["anon", "authenticated"]) {
          expect((await um<{ v: boolean }>(c, `SELECT has_function_privilege('${papel}', '${sig}', 'EXECUTE') AS v`)).v, `${papel} ${sig}`).toBe(false);
        }
      }
      // PUBLIC (grantee 0) sem EXECUTE em nenhuma das 5
      const publico = await um<{ n: string }>(
        c,
        `SELECT count(*)::text AS n FROM pg_proc p, aclexplode(p.proacl) a
          WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('lancamento_opcao_salvar','lancamento_opcao_excluir','lancamento_opcoes_uso','_lancamento_uso_core','_lancamento_valores_core') AND a.grantee = 0`,
      );
      expect(publico.n).toBe("0");
    });
  });

  it("loja inativa (suspensa): 42501 lancamento_sem_loja nas 3 RPCs (admin da loja; o sentinel nil do get_user_tenant_id)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await semJwt(c, () => c.query("UPDATE public.tenants SET ativo = false WHERE id = $1", [T]));
      await comoUsuario(c, U_ADMIN);
      for (const r of [await salvar(c, null, "X"), await excluir(c, RAND), await usoRpc(c)]) {
        expect(r.ok === false && [r.code, r.msg]).toEqual(["42501", "lancamento_sem_loja"]);
      }
    });
  });

  it("escrita direta fechada: authenticated so SELECT na tabela (INSERT/UPDATE/DELETE/TRUNCATE = permission denied), anon nada", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, SUPER);
      const sel = await como(c, "authenticated", "SELECT count(*)::int AS n FROM public.lancamento_opcoes");
      expect(sel.ok && sel.rows[0].n).toBeGreaterThanOrEqual(5);
      for (const sql of [
        "INSERT INTO public.lancamento_opcoes (tenant_id, numero, nome) VALUES ($1, 99, 'Direto')",
        "UPDATE public.lancamento_opcoes SET nome = 'Direto' WHERE tenant_id = $1",
        "DELETE FROM public.lancamento_opcoes WHERE tenant_id = $1",
      ]) {
        const r = await como(c, "authenticated", sql, [T]);
        expect(r.ok === false && [r.code, /permission denied for table lancamento_opcoes/.test(r.msg)], sql).toEqual(["42501", true]);
      }
      const t = await como(c, "authenticated", "TRUNCATE public.lancamento_opcoes");
      expect(t.ok === false && t.code).toBe("42501");
      const a = await como(c, "anon", "SELECT 1 FROM public.lancamento_opcoes LIMIT 1");
      expect(a.ok === false && a.code).toBe("42501");
      expect((await opcoes(c)).length).toBeGreaterThanOrEqual(5); // nada foi tocado
    });
  });
});

D("Lancamento configuravel — volta (_down neutro / _down_drop) (copia local, txn revertida)", () => {
  it("_down: seed volta ao ANTES, RPCs recusam/no-op, tabela e dados ficam, loja nova nasce sem opcoes; reaplicar a ida restaura o DEPOIS", async () => {
    await withTx(async (c) => {
      await prepara(c);
      expect(await md5De(c, "public._seed_tenant_defaults(uuid)")).toBe(SEED_DEPOIS);
      expect(await md5De(c, SIG.salvar)).toBe(MD5_RPC.depois.salvar);
      expect(await md5De(c, SIG.excluir)).toBe(MD5_RPC.depois.excluir);
      expect(await md5De(c, SIG.uso)).toBe(MD5_RPC.depois.uso);
      expect(await md5De(c, CAT_SIG)).toBe(CAT_DEPOIS);
      const n0 = (await opcoes(c)).length;
      await aplicarArquivo(c, DOWN);
      await aplicarArquivo(c, DOWN); // idempotente
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await md5De(c, CAT_SIG)).toBe(CAT_ANTES); // o catalogo do Relatorio volta ao rotulo "Semana"
      expect(await md5De(c, "public._seed_tenant_defaults(uuid)")).toBe(SEED_ANTES);
      expect(await md5De(c, SIG.salvar)).toBe(MD5_RPC.neutro.salvar);
      expect(await md5De(c, SIG.excluir)).toBe(MD5_RPC.neutro.excluir);
      expect(await md5De(c, SIG.uso)).toBe(MD5_RPC.neutro.uso);
      expect((await opcoes(c)).length).toBe(n0); // dados ficam
      await comoUsuario(c, SUPER);
      const rs = await salvar(c, null, "X");
      expect(rs.ok === false && [rs.code, rs.msg]).toEqual(["P0001", "lancamento_opcoes_desativado"]);
      const re = await excluir(c, (await opcoes(c))[0].id);
      expect(re.ok === false && re.msg).toBe("lancamento_opcoes_desativado");
      const ru = await usoRpc(c);
      expect(ru.ok && ru.rows).toEqual([]);
      // ACL preservada
      expect((await um<{ v: boolean }>(c, `SELECT has_function_privilege('anon', '${SIG.salvar}', 'EXECUTE') AS v`)).v).toBe(false);
      expect((await um<{ v: boolean }>(c, `SELECT has_function_privilege('authenticated', '${SIG.salvar}', 'EXECUTE') AS v`)).v).toBe(true);
      // loja nova nasce SEM opcoes (seed no texto de antes)
      const t = await um<{ id: string }>(c, `INSERT INTO public.tenants (nome) VALUES ('__ITEST_LANC_DOWN__') RETURNING id`);
      await c.query("SELECT public._seed_tenant_defaults($1)", [t.id]);
      expect(await opcoes(c, t.id)).toEqual([]);
      // reaplicar a ida: tudo volta ao DEPOIS e a loja nova (sem linha) ganha o seed
      await aplicarArquivo(c, MIG);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await md5De(c, "public._seed_tenant_defaults(uuid)")).toBe(SEED_DEPOIS);
      expect(await md5De(c, SIG.salvar)).toBe(MD5_RPC.depois.salvar);
      expect(await md5De(c, CAT_SIG)).toBe(CAT_DEPOIS);
      expect((await opcoes(c, t.id)).map((o) => o.numero)).toEqual([1, 2, 3, 4, 5]);
    });
  });

  it("_down_drop: recusa sem o _down antes; depois dele apaga as 5 funcoes e a tabela FICA (sem a GUC) ou CAI (com a GUC); reset_loja segue ok", async () => {
    await withTx(async (c) => {
      await prepara(c);
      // sem o _down: as RPCs ainda nao estao neutras -> recusa, nada muda
      await expect(aplicarArquivo(c, DOWN_DROP)).rejects.toThrow(/nao esta no texto neutro/);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await md5De(c, SIG.salvar)).toBe(MD5_RPC.depois.salvar);
      // com as RPCs neutras mas o seed ainda citando a tabela (so possivel simulando): o _down normal ja volta o seed; aqui prova o caminho feliz
      await aplicarArquivo(c, DOWN);
      await c.query("SET LOCAL lock_timeout = '3s'");
      await aplicarArquivo(c, DOWN_DROP); // sem a GUC: funcoes caem, tabela fica
      await c.query("SET LOCAL lock_timeout = '3s'");
      for (const sig of [SIG.salvar, SIG.excluir, SIG.uso, "public._lancamento_uso_core(uuid)", "public._lancamento_valores_core(uuid)"]) {
        expect((await um<{ t: string | null }>(c, "SELECT to_regprocedure($1)::text AS t", [sig])).t, sig).toBeNull();
      }
      expect((await um<{ t: string | null }>(c, "SELECT to_regclass('public.lancamento_opcoes')::text AS t")).t).not.toBeNull();
      expect((await opcoes(c)).length).toBeGreaterThanOrEqual(5);
      await aplicarArquivo(c, DOWN_DROP); // idempotente
      await c.query("SET LOCAL lock_timeout = '3s'");
      // com a confirmacao a tabela cai; reset_loja (seed no ANTES + wipe generico) continua funcionando
      await c.query("SET LOCAL app.confirmo_apagar_lancamento_opcoes = 'sim'");
      await aplicarArquivo(c, DOWN_DROP);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect((await um<{ t: string | null }>(c, "SELECT to_regclass('public.lancamento_opcoes')::text AS t")).t).toBeNull();
      await comoUsuario(c, SUPER);
      await c.query("SELECT public.reset_loja($1)", [T]);
    });
  });

  it("_down_drop recusa enquanto outra funcao de public citar a tabela (nada e apagado)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await aplicarArquivo(c, DOWN); // seed no ANTES + RPCs neutras
      await c.query("SET LOCAL lock_timeout = '3s'");
      const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef('public._seed_tenant_defaults(uuid)'::regprocedure) AS d")).d;
      const comTabela = def.replace(/END;\n\$function\$\n$/, "  PERFORM 1 FROM public.lancamento_opcoes LIMIT 1;\nEND;\n$function$\n");
      expect(comTabela).not.toBe(def);
      await c.query(comTabela);
      await expect(aplicarArquivo(c, DOWN_DROP)).rejects.toThrow(/outras funcoes citam public\.lancamento_opcoes.*_seed_tenant_defaults/);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect((await um<{ t: string | null }>(c, "SELECT to_regprocedure($1)::text AS t", [SIG.salvar])).t).not.toBeNull(); // nada caiu
    });
  });
});

D("Lancamento configuravel — catalogo do Relatorio (M9; copia local, txn revertida)", () => {
  const dimSemana = async (c: Client) =>
    (await um<{ d: any }>(c, "SELECT d FROM jsonb_array_elements(public._relatorio_catalogo() -> 'dimensoes') d WHERE d ->> 'key' = 'semana'")).d;
  const aclCat = async (c: Client) =>
    (await um<{ a: string }>(c, "SELECT coalesce(proacl::text, '') AS a FROM pg_proc WHERE oid = to_regprocedure($1)", [CAT_SIG])).a;

  it("a ida troca SO o rotulo da dimensao 'semana' para \"Lancamento\" (chave, tipo, card e as demais dimensoes/medidas/filtros iguais); ACL intacta; igual ao espelho TS", async () => {
    await withTx(async (c) => {
      const catAntes = (await um<{ j: any }>(c, "SELECT public._relatorio_catalogo() j")).j;
      const aclAntes = await aclCat(c);
      const semana0 = await dimSemana(c);
      await prepara(c);
      expect(await md5De(c, CAT_SIG)).toBe(CAT_DEPOIS);
      const cat = (await um<{ j: any }>(c, "SELECT public._relatorio_catalogo() j")).j;
      expect(await dimSemana(c)).toEqual({ ...semana0, rotulo: "Lançamento" });
      expect(cat.medidas).toEqual(catAntes.medidas);
      expect(cat.filtros).toEqual(catAntes.filtros);
      expect(cat.dimensoes.map((d: any) => d.key)).toEqual(catAntes.dimensoes.map((d: any) => d.key));
      expect(cat.dimensoes.filter((d: any) => d.key !== "semana")).toEqual(catAntes.dimensoes.filter((d: any) => d.key !== "semana"));
      expect(await aclCat(c)).toBe(aclAntes);
      // espelho: SQL == TS (DIMENSOES.semana.rotulo = "Lançamento")
      expect(cat.dimensoes).toEqual(DIMENSOES.map((d) => ({ key: d.key, rotulo: d.rotulo, tipo: d.tipo, card: d.card })));
      expect(cat.medidas).toEqual(MEDIDAS.map((m) => ({ key: m.key, rotulo: m.rotulo, gate: m.gate })));
      // idempotente: reaplicar nao muda nada
      await aplicarArquivo(c, MIG);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await md5De(c, CAT_SIG)).toBe(CAT_DEPOIS);
    });
  });

  it("base SEM o Relatorio (funcao ausente): a ida passa e nao cria a funcao; o _down tambem", async () => {
    await withTx(async (c) => {
      await c.query("DROP FUNCTION public._relatorio_catalogo()"); // so a txn (volta no ROLLBACK)
      await prepara(c);
      expect(await md5De(c, SIG.salvar)).toBe(MD5_RPC.depois.salvar);
      expect((await um<{ t: string | null }>(c, "SELECT to_regprocedure($1)::text AS t", [CAT_SIG])).t).toBeNull();
      await aplicarArquivo(c, DOWN);
      await c.query("SET LOCAL lock_timeout = '3s'");
      expect(await md5De(c, SIG.salvar)).toBe(MD5_RPC.neutro.salvar);
      expect((await um<{ t: string | null }>(c, "SELECT to_regprocedure($1)::text AS t", [CAT_SIG])).t).toBeNull();
    });
  });

  it("texto DESCONHECIDO de _relatorio_catalogo (outra frente mexeu): a ida RECUSA inteira (nada muda) e o _down tambem recusa", async () => {
    await withTx(async (c) => {
      const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [CAT_SIG])).d;
      const alterada = def.replace('"rotulo":"Grupo"', '"rotulo":"Grupo2"');
      expect(alterada).not.toBe(def);
      await c.query(alterada);
      const mdAlterada = await md5De(c, CAT_SIG);
      expect([CAT_ANTES, CAT_DEPOIS]).not.toContain(mdAlterada);
      const seedAntes = await md5De(c, "public._seed_tenant_defaults(uuid)");
      const salvarAntes = await md5De(c, SIG.salvar);
      await c.query("SET LOCAL lock_timeout = '3s'");
      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/_relatorio_catalogo com texto inesperado/);
      await c.query("SET LOCAL lock_timeout = '3s'");
      // nada mudou (a copia sem a ida: nem a tabela nasceu; com ela viva: seed, RPC e catalogo no mesmo texto de antes da tentativa)
      expect(await md5De(c, "public._seed_tenant_defaults(uuid)")).toBe(seedAntes);
      expect(await md5De(c, SIG.salvar)).toBe(salvarAntes);
      expect(await md5De(c, CAT_SIG)).toBe(mdAlterada);
      // com a ida viva (aplicada antes da alteracao) o _down recusa o texto desconhecido
      await c.query("DROP FUNCTION public._relatorio_catalogo()");
      await c.query(def); // volta o texto original (ANTES)
      await prepara(c);
      await c.query(alterada);
      await expect(aplicarArquivo(c, DOWN)).rejects.toThrow(/_relatorio_catalogo com texto inesperado/);
    });
  });
});

D("Lancamento configuravel — LIFO com as frentes antigas e o gancho LANC_TXN (M8; copia local, txn revertida)", () => {
  const tx = async (c: Client, nome: string) => (await um<{ v: string }>(c, `SELECT current_setting('${nome}') AS v`)).v;
  /** Funcoes de `public` (fora o proprio helper) que citam `_seg_exige_pagina` e levam "lancamento" no nome — o que o `_down_drop` da S3a varre. */
  const citamHelper = async (c: Client) =>
    (await um<{ v: string | null }>(c,
      `SELECT string_agg(p.proname, ',' ORDER BY p.proname) AS v FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace AND p.proname <> '_seg_exige_pagina' AND p.prosrc LIKE '%_seg_exige_pagina%' AND p.proname LIKE '%lancamento%'`)).v;
  const citamModulos = async (c: Client) =>
    (await um<{ n: string }>(c,
      `SELECT count(*)::text AS n FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE '%lancamento%' AND p.prosrc ~ '\\y(_exige_modulos|_tenant_modulo_ligado)\\y'`)).n;

  it("aplicaLanc / voltaLancamentoSePreciso: viva = seed no DEPOIS (nao 'a tabela existe'); o _down deixa a tabela e a sentinela diz 'nao viva'; as travas SET LOCAL nao vazam", async () => {
    await withTx(async (c) => {
      await aplicaLanc(c);
      expect(await lancViva(c)).toBe(true);
      expect(await tx(c, "transaction_timeout")).toBe("0");
      expect(await tx(c, "lock_timeout")).toBe("3s");
      await aplicaLanc(c); // ja viva: no-op
      await voltaLancamentoSePreciso(c);
      expect(await lancViva(c)).toBe(false);
      expect(await md5De(c, "public._seed_tenant_defaults(uuid)")).toBe(LANC_SEED_ANTES);
      expect((await um<{ t: string | null }>(c, "SELECT to_regclass('public.lancamento_opcoes')::text AS t")).t).not.toBeNull(); // a tabela FICA
      expect(await tx(c, "transaction_timeout")).toBe("0");
      expect(await tx(c, "lock_timeout")).toBe("3s");
      await voltaLancamentoSePreciso(c); // ja nao viva: no-op
      await aplicaLanc(c); // reaplicar volta ao DEPOIS
      expect(await lancViva(c)).toBe(true);
      expect(await md5De(c, "public._seed_tenant_defaults(uuid)")).toBe(LANC_SEED_DEPOIS);
    });
  });

  it("S3a/Mod: com a ida viva as 2 RPCs de escrita CITAM _seg_exige_pagina (o _down_drop da S3a recusaria); a volta as neutraliza. A Modularidade T1 nao e travada (so varre _exige_modulos/_tenant_modulo_ligado)", async () => {
    await withTx(async (c) => {
      await aplicaLanc(c);
      expect(await citamHelper(c)).toBe("lancamento_opcao_excluir,lancamento_opcao_salvar");
      expect(await citamModulos(c)).toBe("0");
      await voltaLancamentoSePreciso(c);
      expect(await citamHelper(c)).toBeNull();
      expect(await citamModulos(c)).toBe("0");
    });
  });

  it("Integracao 1: `aplica` do integracao-helpers volta o Lancamento ANTES do inverso 1 (a guarda md5 do inverso so aceita o seed de antes); a guarda do seed deixa de recusar", async () => {
    await withTx(async (c) => {
      await aplicaLanc(c);
      expect(await lancViva(c)).toBe(true);
      // (o resto do inverso 1 pode recusar por outras frentes vivas na copia — p.ex. "volte a migration 2 antes" —; a guarda do SEED nao)
      try {
        await aplicaIntegracao(c, INVERSOS[0]);
      } catch (e: any) {
        expect(String(e?.message ?? e)).not.toMatch(/_seed_tenant_defaults mudou depois da migration 1/);
      }
      expect(await lancViva(c)).toBe(false); // o gancho de LIFO voltou o Lancamento
      expect(await md5De(c, "public._seed_tenant_defaults(uuid)")).toBe(LANC_SEED_ANTES);
    });
  });

  it("md5LancSucessor: pino igual ao ANTES do seed aceita o DEPOIS; outra funcao/outro md5 = so o pinado", () => {
    expect(md5LancSucessor("public._seed_tenant_defaults(uuid)", LANC_SEED_ANTES)).toEqual([LANC_SEED_ANTES, LANC_SEED_DEPOIS]);
    expect(md5LancSucessor("_seed_tenant_defaults(uuid)", LANC_SEED_ANTES)).toEqual([LANC_SEED_ANTES, LANC_SEED_DEPOIS]);
    expect(md5LancSucessor("_seed_tenant_defaults(uuid)", "01bd241680e24fdb665ca8ae81a6a1a3")).toEqual(["01bd241680e24fdb665ca8ae81a6a1a3"]);
    expect(md5LancSucessor("public.lancamento_opcao_salvar(uuid,text)", LANC_SEED_ANTES)).toEqual([LANC_SEED_ANTES]);
  });
});
