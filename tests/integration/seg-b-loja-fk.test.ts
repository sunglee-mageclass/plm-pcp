// Segurança do Deploy E, parte (b) — Tarefa 2 (20261231999801): checagem de LOJA por chave estrangeira nas 5 tabelas de card e produto
// + (Rodada 1 da Tarefa 3, I-1 da revisão) `categorias_produto.grupo_id`, a ORIGEM do vazamento do grupo pela REF: 6 tabelas, 40 pares.
// O FURO (conferido pelo coordenador em 27/dez, cópia local, BEGIN…ROLLBACK): usuário COMUM da Delight fez UPDATE modelos.linha_id = linha da Ave Rara
// (que ele nem lê) e o gatilho DEFINER `fn_modelo_markup_congela` copiou o markup 4.84 da linha alheia para o card dele. A chave estrangeira só
// confere que o id EXISTE, não de quem é. O gatilho genérico `fn_seg_loja_fk` (BEFORE INSERT/UPDATE, 40 pares coluna:alvo gerados de pg_constraint)
// recusa `loja_diferente: <coluna>` para qualquer chamador. As 6 colunas que JÁ têm gatilho próprio (modelo_id, categoria_tecido_id e
// material_aviamento_id dos 2 produtos) ficam FORA dos pares: o texto das 3 travas antigas não muda (I-3).
// SÓ na cópia local; tudo em BEGIN…ROLLBACK. Os testes aplicam a 999801 DENTRO da transação se ela ainda não estiver viva (nunca \i).
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { withTx, um, RODA_SEGB, comoUsuarioRls } from "./seg-b-helpers";
import { TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const MIG = "supabase/migrations/20261231999801_seg_b_loja_fk.sql";
const DOWN = "supabase/rollback/20261231999801_seg_b_loja_fk_down.sql";
const DROP = "supabase/rollback/20261231999801_seg_b_loja_fk_down_drop.sql";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE; // loja A (a do usuário do teste)

/** Os 40 pares coluna → tabela-alvo do gatilho genérico, por tabela (a especificação; o drift confere contra pg_constraint). */
const PARES: Record<string, Record<string, string>> = {
  modelos: {
    ano_id: "anos", categoria_principal_id: "categorias_produto", categoria_secundaria_id: "categorias_produto", colecao_id: "colecoes",
    estilista_id: "colaboradores", linha_id: "linhas", mes_id: "meses", mix_id: "colecao_mixes", modelista_id: "colaboradores",
    modelo_base_id: "modelos", piloteiro1_id: "colaboradores", piloteiro2_id: "colaboradores", piloteiro3_id: "colaboradores",
    subcategoria1_id: "subcategorias1_produto", subcategoria2_id: "subcategorias2_produto",
  },
  produtos_acabados: {
    categoria_id: "categorias_produto", colecao_id: "colecoes", empresa_id: "empresas", grupo_id: "grupos_produto", linha_id: "linhas",
    mix_id: "colecao_mixes", representante_id: "representantes", subcategoria1_id: "subcategorias1_produto", subcategoria2_id: "subcategorias2_produto",
  },
  produtos_importados: {
    categoria_id: "categorias_produto", colecao_id: "colecoes", empresa_id: "empresas", grupo_id: "grupos_produto", linha_id: "linhas",
    mix_id: "colecao_mixes", representante_id: "representantes", subcategoria1_id: "subcategorias1_produto", subcategoria2_id: "subcategorias2_produto",
  },
  produto_acabado_variantes: { cor_apelido_id: "cores_apelido", cor_id: "cores", produto_acabado_id: "produtos_acabados" },
  produto_importado_variantes: { cor_apelido_id: "cores_apelido", cor_id: "cores", produto_importado_id: "produtos_importados" },
  categorias_produto: { grupo_id: "grupos_produto" }, // Rodada 1 (I-1): fecha a origem do grupo de outra loja na REF
};
const COBERTAS = Object.keys(PARES);
const TOTAL_PARES = Object.values(PARES).reduce((n, p) => n + Object.keys(p).length, 0);

type Ids = Record<string, string>;
type Palco = {
  A: string; B: string; ca: Ids; cb: Ids; // cadastros de A e de B (um id por tabela-alvo)
  adminA: string; comumA: string; semPermA: string;
  cardA: string; cardB: string; prodPA: string; prodPI: string; prodPAb: string; prodPIb: string;
};

/** Aplica a 999801 dentro da transação do teste se ainda não estiver viva (existindo o arquivo; sem ele os testes falham de verdade, que é o RED). */
async function prepara(c: Client): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '180s'");
  await c.query("SET LOCAL lock_timeout = '10s'");
  const viva = await um<{ v: boolean }>(
    c, `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.categorias_produto'::regclass AND tgname = 'trg_aab_loja_fk_upd' AND NOT tgisinternal) AS v`);
  if (!viva.v && existsSync(ROOT + MIG)) await aplicarArquivo(c, MIG); // idempotente: so cria o que falta (a 6a tabela, se a ida antiga estava viva)
}

async function usuario(c: Client, uid: string, tenant: string, admin: boolean, paginas: string[]): Promise<void> {
  await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
  await c.query(
    `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
     ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`, [uid, tenant, `${uid}@teste`, `Segb801 ${admin ? "admin" : "comum"}`]);
  if (admin) await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin') ON CONFLICT DO NOTHING`, [uid]);
  await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
  for (const p of paginas) {
    await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [uid, tenant, p]);
  }
}

/** Um cadastro de cada tabela-alvo para a loja `t` (sempre como dono do banco, sem JWT). */
async function cadastros(c: Client, t: string, sfx: string, markup: number): Promise<Ids> {
  const ins = async (sql: string, p: any[]) => (await um<{ id: string }>(c, `${sql} RETURNING id`, p)).id;
  const ids: Ids = {};
  ids.anos = await ins(`INSERT INTO public.anos (tenant_id, ano) VALUES ($1, $2)`, [t, `S${sfx}`]);
  ids.meses = await ins(`INSERT INTO public.meses (tenant_id, mes, ordem) VALUES ($1, $2, 99)`, [t, `S${sfx}`]);
  ids.categorias_produto = await ins(`INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, $2)`, [t, `SEGB801 cat ${sfx}`]);
  ids.colecoes = await ins(`INSERT INTO public.colecoes (tenant_id, nome, status) VALUES ($1, $2, 'rascunho')`, [t, `SEGB801 col ${sfx}`]);
  ids.colaboradores = await ins(`INSERT INTO public.colaboradores (tenant_id, nome, tipo) VALUES ($1, $2, 'estilista')`, [t, `SEGB801 colab ${sfx}`]);
  ids.linhas = await ins(`INSERT INTO public.linhas (tenant_id, nome, markup) VALUES ($1, $2, $3)`, [t, `SEGB801 linha ${sfx}`, markup]);
  ids.colecao_mixes = await ins(`INSERT INTO public.colecao_mixes (tenant_id, nome) VALUES ($1, $2)`, [t, `SEGB801 mix ${sfx}`]);
  ids.subcategorias1_produto = await ins(`INSERT INTO public.subcategorias1_produto (tenant_id, nome, categoria_id) VALUES ($1, $2, $3)`, [t, `SEGB801 s1 ${sfx}`, ids.categorias_produto]);
  ids.subcategorias2_produto = await ins(`INSERT INTO public.subcategorias2_produto (tenant_id, nome, categoria_id) VALUES ($1, $2, $3)`, [t, `SEGB801 s2 ${sfx}`, ids.categorias_produto]);
  ids.grupos_produto = await ins(`INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2)`, [t, `SEGB801 grupo ${sfx}`]);
  ids.empresas = await ins(`INSERT INTO public.empresas (tenant_id, nome_fantasia) VALUES ($1, $2)`, [t, `SEGB801 emp ${sfx}`]);
  ids.representantes = await ins(`INSERT INTO public.representantes (tenant_id, nome) VALUES ($1, $2)`, [t, `SEGB801 rep ${sfx}`]);
  ids.categorias_tecido = await ins(`INSERT INTO public.categorias_tecido (tenant_id, nome) VALUES ($1, $2)`, [t, `SEGB801 ctec ${sfx}`]);
  ids.materiais_aviamento = await ins(`INSERT INTO public.materiais_aviamento (tenant_id, nome) VALUES ($1, $2)`, [t, `SEGB801 mat ${sfx}`]);
  ids.cores = await ins(`INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2)`, [t, `SEGB801 cor ${sfx}`]);
  ids.cores_apelido = await ins(`INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, $2, $3, 'claro')`, [t, `SEGB801 apel ${sfx}`, ids.cores]);
  return ids;
}

/** O palco: 2 lojas (A = Loja Teste, B = outra loja ativa), cadastros nas duas, usuários da A, 1 card + 1 produto de cada família em cada loja. */
async function palco(c: Client): Promise<Palco> {
  await prepara(c);
  await c.query("SELECT set_config('request.jwt.claims', '', true)");
  const B = (await um<{ id: string }>(c, `SELECT id FROM public.tenants WHERE id <> $1 AND coalesce(ativo, true) ORDER BY nome, id LIMIT 1`, [T])).id;
  for (const m of ["criacao", "produto_acabado", "produto_importado", "entrada_saida", "financeiro", "producao", "otb"]) {
    await c.query(
      `UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [T, m]);
  }
  const ca = await cadastros(c, T, "a", 2.0); // markup da linha da loja A
  const cb = await cadastros(c, B, "b", 4.84); // markup da linha da outra loja: o que vazava
  const adminA = "b8010000-0000-4000-8000-0000000000a1";
  const comumA = "b8010000-0000-4000-8000-0000000000c1";
  const semPermA = "b8010000-0000-4000-8000-0000000000d1";
  await usuario(c, adminA, T, true, []);
  await usuario(c, comumA, T, false, ["criacao_planejamento", "criacao_desenvolvimento", "criacao_produto_acabado", "criacao_produto_importado"]);
  await usuario(c, semPermA, T, false, []);
  const card = async (t: string, ids: Ids, nome: string) =>
    (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, linha_id, colecao_id, origem) VALUES ($1, $2, $3, $4, 'interno') RETURNING id`,
      [t, nome, ids.linhas, ids.colecoes])).id;
  const cardA = await card(T, ca, "SEGB801 card A");
  const cardB = await card(B, cb, "SEGB801 card B");
  const prod = async (tab: "produtos_acabados" | "produtos_importados", t: string, ids: Ids, nome: string) =>
    (await um<{ id: string }>(c, `INSERT INTO public.${tab} (tenant_id, nome, grupo_id, categoria_id) VALUES ($1, $2, $3, $4) RETURNING id`,
      [t, nome, ids.grupos_produto, ids.categorias_produto])).id;
  return {
    A: T, B, ca, cb, adminA, comumA, semPermA, cardA, cardB,
    prodPA: await prod("produtos_acabados", T, ca, "SEGB801 PA A"), prodPI: await prod("produtos_importados", T, ca, "SEGB801 PI A"),
    prodPAb: await prod("produtos_acabados", B, cb, "SEGB801 PA B"), prodPIb: await prod("produtos_importados", B, cb, "SEGB801 PI B"),
  };
}

type Res = { ok: true } | { ok: false; code: string; msg: string };
/** Roda `fn` como o usuário `uid` (papel authenticated, RLS valendo, num savepoint); devolve o erro em vez de lançar. */
async function como(c: Client, uid: string, fn: () => Promise<unknown>): Promise<Res> {
  try {
    const r: any = await comoUsuarioRls(c, uid, fn);
    // UPDATE/DELETE que a RLS esconde "passam" com 0 linhas: isso não é um passe de verdade
    if (r && /^(UPDATE|DELETE)$/.test(String(r.command)) && r.rowCount === 0) return { ok: false, code: "0ROWS", msg: "0 linhas afetadas (RLS)" };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, code: String(e.code ?? ""), msg: String(e.message ?? "") };
  }
}
/** Como o dono do banco (sem JWT, sem troca de papel), num savepoint próprio: a recusa não derruba a transação do teste. */
async function comoDono(c: Client, fn: () => Promise<unknown>): Promise<Res> {
  await c.query("SAVEPOINT segb801_dono");
  try {
    await fn();
    await c.query("RELEASE SAVEPOINT segb801_dono");
    return { ok: true };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT segb801_dono");
    await c.query("RELEASE SAVEPOINT segb801_dono");
    return { ok: false, code: String(e.code ?? ""), msg: String(e.message ?? "") };
  }
}
const txt = (r: Res) => (r.ok ? "PASSOU" : `${r.code} ${r.msg}`);
/** A recusa certa: P0001 com o texto exato `loja_diferente: <coluna>`. */
function recusou(r: Res, coluna: string): void {
  expect(r.ok ? "PASSOU (a trava nao recusou)" : `${r.code} ${r.msg}`).toBe(`P0001 loja_diferente: ${coluna}`);
}
const J = (x: unknown) => JSON.stringify(x);
const aleatorio = "b8010000-0000-4000-8000-0000000000ff";

describe.skipIf(!RODA_SEGB)("seg-b 999801 — card (modelos): UPDATE direto como usuário da loja A com cadastro da loja B", () => {
  it("o furo do coordenador: usuário COMUM faz UPDATE linha_id = linha da outra loja → recusa e o markup NÃO é copiado", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      // card SEM linha e sem markup próprio: é o caso em que o gatilho de markup carimba o da linha nova (o vazamento)
      const livre = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome) VALUES ($1, 'SEGB801 sem linha') RETURNING id`, [T])).id;
      const estado = () => um<{ linha_id: string | null; markup_editado: string | null }>(c, `SELECT linha_id, markup_editado FROM public.modelos WHERE id = $1`, [livre]);
      const antes = await estado();
      expect(antes).toEqual({ linha_id: null, markup_editado: null });
      expect(Number((await um<{ m: string }>(c, `SELECT markup AS m FROM public.linhas WHERE id = $1`, [p.cb.linhas])).m), "markup da linha alheia").toBe(4.84);
      const r = await como(c, p.comumA, () => c.query(`UPDATE public.modelos SET linha_id = $2 WHERE id = $1`, [livre, p.cb.linhas]));
      recusou(r, "linha_id");
      expect(await estado(), "o card ficou como estava: sem linha e SEM o markup 4.84 da outra loja").toEqual(antes);
      // controle: a linha da PRÓPRIA loja continua carimbando o markup dela (a trava não desligou o auto-preenchimento)
      const ok = await como(c, p.comumA, () => c.query(`UPDATE public.modelos SET linha_id = $2 WHERE id = $1`, [livre, p.ca.linhas]));
      expect(txt(ok)).toBe("PASSOU");
      expect(Number((await estado()).markup_editado)).toBe(2.0);
    });
  });

  it("admin da loja A: UPDATE de CADA uma das 15 colunas com o id da loja B recusa `loja_diferente: <coluna>` e a coluna não muda", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      const col = Object.entries(PARES.modelos);
      expect(col.length).toBe(15);
      for (const [coluna, alvo] of col) {
        const idB = alvo === "modelos" ? p.cardB : p.cb[alvo];
        const antes = (await um<{ v: string | null }>(c, `SELECT ${coluna}::text AS v FROM public.modelos WHERE id = $1`, [p.cardA])).v;
        const r = await como(c, p.adminA, () => c.query(`UPDATE public.modelos SET ${coluna} = $2 WHERE id = $1`, [p.cardA, idB]));
        recusou(r, coluna);
        expect((await um<{ v: string | null }>(c, `SELECT ${coluna}::text AS v FROM public.modelos WHERE id = $1`, [p.cardA])).v, `${coluna} nao pode mudar`).toBe(antes);
      }
    });
  });

  it("id da PRÓPRIA loja passa (as 15 colunas) e id que não existe dá o MESMO texto do id de outra loja", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      for (const [coluna, alvo] of Object.entries(PARES.modelos)) {
        const idA = alvo === "modelos" ? (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome) VALUES ($1, 'SEGB801 base') RETURNING id`, [T])).id : p.ca[alvo];
        const ok = await como(c, p.adminA, () => c.query(`UPDATE public.modelos SET ${coluna} = $2 WHERE id = $1`, [p.cardA, idA]));
        expect(txt(ok), `${coluna} com id da propria loja`).toBe("PASSOU");
        const inex = await como(c, p.adminA, () => c.query(`UPDATE public.modelos SET ${coluna} = $2 WHERE id = $1`, [p.cardA, aleatorio]));
        recusou(inex, coluna); // sem oraculo: inexistente e de outra loja = o mesmo texto
      }
    });
  });

  it("INSERT de card com linha_id (e colecao_id) da outra loja recusa; com id da própria loja passa", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      recusou(await como(c, p.adminA, () => c.query(`INSERT INTO public.modelos (tenant_id, nome, linha_id) VALUES ($1, 'SEGB801 novo', $2)`, [T, p.cb.linhas])), "linha_id");
      recusou(await como(c, p.adminA, () => c.query(`INSERT INTO public.modelos (tenant_id, nome, colecao_id) VALUES ($1, 'SEGB801 novo', $2)`, [T, p.cb.colecoes])), "colecao_id");
      expect(txt(await como(c, p.adminA, () => c.query(`INSERT INTO public.modelos (tenant_id, nome, linha_id) VALUES ($1, 'SEGB801 novo', $2)`, [T, p.ca.linhas])))).toBe("PASSOU");
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.modelos WHERE nome = 'SEGB801 novo'`)).n).toBe("1");
    });
  });

  it("o portão de página vence (sem oráculo): usuário sem EDITAR Planejamento/Desenvolvimento recebe 42501 sem_permissao_pagina, não loja_diferente", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      for (const alvo of [p.cb.linhas, aleatorio]) {
        const r = await como(c, p.semPermA, () => c.query(`UPDATE public.modelos SET linha_id = $2 WHERE id = $1`, [p.cardA, alvo]));
        expect(r.ok).toBe(false);
        if (!r.ok) {
          expect(r.code).toBe("42501");
          expect(r.msg).toMatch(/^sem_permissao_pagina/);
        }
      }
    });
  });

  it("UPDATE que não toca em FK passa e o gatilho de atualização NÃO é chamado; mudar uma FK chama 1 vez (EXPLAIN ANALYZE)", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      const linhas = async (sql: string, params: any[]) => (await c.query(`EXPLAIN (ANALYZE) ${sql}`, params)).rows.map((r) => String(r["QUERY PLAN"]));
      const semFk = await linhas(`UPDATE public.modelos SET observacoes_tecnicas = 'x' WHERE id = $1`, [p.cardA]);
      expect(semFk.some((l) => /^Trigger trg_aaa_seg_pagina/.test(l)), "o EXPLAIN mostra os gatilhos que dispararam (prova de que a leitura funciona)").toBe(true);
      expect(semFk.filter((l) => /trg_aab_loja_fk_upd/.test(l)), "sem FK mudada o gatilho de loja nao dispara (0 chamadas)").toEqual([]);
      const comFk = await linhas(`UPDATE public.modelos SET estilista_id = $2 WHERE id = $1`, [p.cardA, p.ca.colaboradores]); // coluna nula no card: muda de verdade (o WHEN abre)
      const l = comFk.filter((x) => /^Trigger trg_aab_loja_fk_upd/.test(x));
      expect(l.length, "mudando a FK o gatilho dispara").toBe(1);
      expect(l[0]).toMatch(/calls=1\b/);
    });
  });
});

describe.skipIf(!RODA_SEGB)("seg-b 999801 — produtos e variantes: UPDATE/INSERT direto (vale para todo chamador, dono do banco inclusive)", () => {
  for (const tab of ["produtos_acabados", "produtos_importados"] as const) {
    it(`${tab}: as 9 colunas com o id da loja B recusam no UPDATE e no INSERT; a própria loja passa`, async () => {
      await withTx(async (c) => {
        const p = await palco(c);
        const prod = tab === "produtos_acabados" ? p.prodPA : p.prodPI;
        for (const [coluna, alvo] of Object.entries(PARES[tab])) {
          recusou(await comoDono(c, () => c.query(`UPDATE public.${tab} SET ${coluna} = $2 WHERE id = $1`, [prod, p.cb[alvo]])), coluna);
          // INSERT: grupo e categoria da própria loja, e a coluna sob teste (troca a base quando é uma delas) com o id da outra loja
          const base: Record<string, string> = { grupo_id: p.ca.grupos_produto, categoria_id: p.ca.categorias_produto, [coluna]: p.cb[alvo] };
          const cols = Object.keys(base);
          recusou(await comoDono(c, () => c.query(`INSERT INTO public.${tab} (tenant_id, nome, ${cols.join(", ")}) VALUES ($1, 'SEGB801 novo', ${cols.map((_, i) => `$${i + 2}`).join(", ")})`,
            [T, ...cols.map((k) => base[k])])), coluna);
          expect(txt(await comoDono(c, () => c.query(`UPDATE public.${tab} SET ${coluna} = $2 WHERE id = $1`, [prod, p.ca[alvo]]))), `${coluna} da propria loja`).toBe("PASSOU");
          const inex = await comoDono(c, () => c.query(`UPDATE public.${tab} SET ${coluna} = $2 WHERE id = $1`, [prod, aleatorio]));
          recusou(inex, coluna);
        }
      });
    });
  }

  it("variantes: cor_id, cor_apelido_id e o produto-pai de outra loja recusam (INSERT e UPDATE), nas duas famílias", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      const fam = [
        { tab: "produto_acabado_variantes", pai: "produto_acabado_id", prod: p.prodPA, prodB: p.prodPAb },
        { tab: "produto_importado_variantes", pai: "produto_importado_id", prod: p.prodPI, prodB: p.prodPIb },
      ];
      for (const f of fam) {
        recusou(await comoDono(c, () => c.query(`INSERT INTO public.${f.tab} (tenant_id, ${f.pai}, ordem, cor_id) VALUES ($1, $2, 0, $3)`, [T, f.prod, p.cb.cores])), "cor_id");
        recusou(await comoDono(c, () => c.query(`INSERT INTO public.${f.tab} (tenant_id, ${f.pai}, ordem, cor_apelido_id) VALUES ($1, $2, 0, $3)`, [T, f.prod, p.cb.cores_apelido])), "cor_apelido_id");
        recusou(await comoDono(c, () => c.query(`INSERT INTO public.${f.tab} (tenant_id, ${f.pai}, ordem) VALUES ($1, $2, 0)`, [T, f.prodB])), f.pai);
        const id = (await um<{ id: string }>(c, `INSERT INTO public.${f.tab} (tenant_id, ${f.pai}, ordem, cor_id, cor_apelido_id) VALUES ($1, $2, 0, $3, $4) RETURNING id`, [T, f.prod, p.ca.cores, p.ca.cores_apelido])).id;
        recusou(await comoDono(c, () => c.query(`UPDATE public.${f.tab} SET cor_id = $2 WHERE id = $1`, [id, p.cb.cores])), "cor_id");
        recusou(await comoDono(c, () => c.query(`UPDATE public.${f.tab} SET cor_apelido_id = $2 WHERE id = $1`, [id, p.cb.cores_apelido])), "cor_apelido_id");
      }
    });
  });
});

describe.skipIf(!RODA_SEGB)("seg-b 999801 — pela RPC (R-1): o gatilho dispara dentro do núcleo e desfaz a transação inteira", () => {
  const dadosPA = (p: Palco, troca: Record<string, string>) => ({
    nome: "SEGB801 via RPC", grupo_id: p.ca.grupos_produto, categoria_id: p.ca.categorias_produto, qtd_total: 40, grade_proporcao: { P: 1, M: 1 },
    ...troca,
  });
  const VARS = [{ ordem: 0, peso: 1, qtd: 40 }];
  const COLUNAS_RPC = ["grupo_id", "categoria_id", "empresa_id", "colecao_id", "representante_id", "subcategoria1_id", "subcategoria2_id"];
  const ALVO_RPC: Record<string, string> = Object.fromEntries(COLUNAS_RPC.map((k) => [k, PARES.produtos_acabados[k]]));

  it("salvar_produto_acabado(NULL, …): cada cadastro da loja B (um por vez) recusa e NÃO sobra produto nem variante", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      for (const coluna of COLUNAS_RPC) {
        const r = await como(c, p.adminA, () => c.query(`SELECT public.salvar_produto_acabado(NULL, $1::jsonb, $2::jsonb)`, [J(dadosPA(p, { [coluna]: p.cb[ALVO_RPC[coluna]] })), J(VARS)]));
        recusou(r, coluna);
        expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.produtos_acabados WHERE nome = 'SEGB801 via RPC'`)).n, `sobrou produto apos recusa de ${coluna}`).toBe("0");
      }
      // o controle: com tudo da própria loja o Salvar passa (a trava não derrubou o fluxo normal)
      const ok = await como(c, p.adminA, () => c.query(`SELECT public.salvar_produto_acabado(NULL, $1::jsonb, $2::jsonb)`, [J(dadosPA(p, { empresa_id: p.ca.empresas, colecao_id: p.ca.colecoes, representante_id: p.ca.representantes })), J(VARS)]));
      expect(txt(ok)).toBe("PASSOU");
    });
  });

  it("salvar_produto_acabado: variante com cor_id / cor_apelido_id da loja B recusa e não sobra produto", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      const r1 = await como(c, p.adminA, () => c.query(`SELECT public.salvar_produto_acabado(NULL, $1::jsonb, $2::jsonb)`, [J(dadosPA(p, {})), J([{ ...VARS[0], cor_id: p.cb.cores }])]));
      recusou(r1, "cor_id");
      const r2 = await como(c, p.adminA, () => c.query(`SELECT public.salvar_produto_acabado(NULL, $1::jsonb, $2::jsonb)`, [J(dadosPA(p, {})), J([{ ...VARS[0], cor_apelido_id: p.cb.cores_apelido }])]));
      recusou(r2, "cor_apelido_id");
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.produtos_acabados WHERE nome = 'SEGB801 via RPC'`)).n).toBe("0");
      const ok = await como(c, p.adminA, () => c.query(`SELECT public.salvar_produto_acabado(NULL, $1::jsonb, $2::jsonb)`, [J(dadosPA(p, {})), J([{ ...VARS[0], cor_id: p.ca.cores, cor_apelido_id: p.ca.cores_apelido }])]));
      expect(txt(ok)).toBe("PASSOU");
    });
  });

  it("salvar_produto_importado(NULL, …): o mesmo, campo a campo e nas variantes", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      const dados = (troca: Record<string, string>) => ({
        nome: "SEGB801 via RPC imp", grupo_id: p.ca.grupos_produto, categoria_id: p.ca.categorias_produto, qtd_total: 40, grade_proporcao: { P: 1, M: 1 }, ...troca,
      });
      const chama = (d: unknown, v: unknown) => () => c.query(`SELECT public.salvar_produto_importado(NULL, $1::jsonb, $2::jsonb, '[]'::jsonb)`, [J(d), J(v)]);
      for (const coluna of COLUNAS_RPC) {
        recusou(await como(c, p.adminA, chama(dados({ [coluna]: p.cb[ALVO_RPC[coluna]] }), VARS)), coluna);
      }
      recusou(await como(c, p.adminA, chama(dados({}), [{ ...VARS[0], cor_id: p.cb.cores }])), "cor_id");
      recusou(await como(c, p.adminA, chama(dados({}), [{ ...VARS[0], cor_apelido_id: p.cb.cores_apelido }])), "cor_apelido_id");
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.produtos_importados WHERE nome = 'SEGB801 via RPC imp'`)).n, "nao sobra produto").toBe("0");
      expect(txt(await como(c, p.adminA, chama(dados({ empresa_id: p.ca.empresas }), [{ ...VARS[0], cor_id: p.ca.cores }])))).toBe("PASSOU");
    });
  });

  it("usuário sem EDITAR Planejamento/Produto: o portão da RPC vence (42501 sem_permissao_pagina), sem oráculo do cadastro", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      for (const idB of [p.cb.grupos_produto, aleatorio]) {
        const r = await como(c, p.semPermA, () => c.query(`SELECT public.salvar_produto_acabado(NULL, $1::jsonb, $2::jsonb)`, [J(dadosPA(p, { grupo_id: idB })), J(VARS)]));
        expect(r.ok).toBe(false);
        if (!r.ok) {
          expect(r.code).toBe("42501");
          expect(r.msg).toMatch(/^sem_permissao_pagina/);
        }
      }
    });
  });
});

describe.skipIf(!RODA_SEGB)("seg-b 999801 — as 3 colunas com gatilho próprio seguem com o texto de hoje (I-3) e a ORDEM dos gatilhos", () => {
  const TEXTOS: [string, string, RegExp][] = [
    ["modelo_id", "modelos", /^Modelo de outra loja/],
    ["categoria_tecido_id", "categorias_tecido", /^Categoria do tecido de outra loja/],
    ["material_aviamento_id", "materiais_aviamento", /^Material do aviamento de outra loja/],
  ];
  for (const tab of ["produtos_acabados", "produtos_importados"] as const) {
    it(`${tab}: modelo_id, categoria_tecido_id e material_aviamento_id de outra loja → o texto ANTIGO (o genérico não troca a mensagem)`, async () => {
      await withTx(async (c) => {
        const p = await palco(c);
        const prod = tab === "produtos_acabados" ? p.prodPA : p.prodPI;
        for (const [coluna, alvo, re] of TEXTOS) {
          const idB = alvo === "modelos" ? p.cardB : p.cb[alvo];
          for (const r of [
            await comoDono(c, () => c.query(`UPDATE public.${tab} SET ${coluna} = $2 WHERE id = $1`, [prod, idB])),
            await comoDono(c, () => c.query(`INSERT INTO public.${tab} (tenant_id, nome, grupo_id, categoria_id, ${coluna}) VALUES ($1, 'SEGB801 novo', $2, $3, $4)`,
              [T, p.ca.grupos_produto, p.ca.categorias_produto, idB])),
          ]) {
            expect(r.ok, `${coluna}: a recusa antiga tem de continuar`).toBe(false);
            if (!r.ok) {
              expect(r.code).toBe("P0001");
              expect(r.msg, `${coluna}: o texto da trava antiga nao pode virar loja_diferente`).toMatch(re);
            }
          }
        }
      });
    });
  }

  it("ordem de disparo (alfabética): set_tenant_id < seg_pagina < loja_fk < gatilhos que leem cadastro; nenhum gatilho BEFORE posterior grava FK", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const ordem = async (tab: string) =>
        (await c.query(
          `SELECT t.tgname FROM pg_trigger t WHERE t.tgrelid = $1::regclass AND NOT t.tgisinternal AND (t.tgtype & 2) = 2 AND (t.tgtype & 1) = 1 ORDER BY t.tgname COLLATE "C"`,
          [`public.${tab}`])).rows.map((r) => r.tgname as string);
      const antes = (lista: string[], a: string, b: string) => {
        expect(lista, `${a} existe`).toContain(a);
        expect(lista, `${b} existe`).toContain(b);
        expect(lista.indexOf(a), `${a} deve disparar antes de ${b}`).toBeLessThan(lista.indexOf(b));
      };
      const m = await ordem("modelos");
      for (const leitor of ["trg_modelo_00_nasce_dev", "trg_modelo_markup_congela", "trg_modelo_ref_auto"]) {
        for (const loja of ["trg_aab_loja_fk_ins", "trg_aab_loja_fk_upd"]) antes(m, loja, leitor);
      }
      antes(m, "set_tenant_id_trg", "trg_aab_loja_fk_ins");
      antes(m, "trg_aaa_seg_pagina", "trg_aab_loja_fk_ins");
      antes(m, "trg_aaa_seg_pagina", "trg_aab_loja_fk_upd");
      for (const [tab, ref] of [["produtos_acabados", "trg_pa_ref"], ["produtos_importados", "trg_pi_ref"]] as const) {
        const l = await ordem(tab);
        for (const loja of ["trg_aab_loja_fk_ins", "trg_aab_loja_fk_upd"]) antes(l, loja, ref);
        antes(l, "set_tenant_id_trg", "trg_aab_loja_fk_ins");
        antes(l, "trg_aaa_seg_pagina", "trg_aab_loja_fk_upd"); // nos produtos o portão de página só existe no UPDATE
      }
      // nenhum gatilho BEFORE que dispara DEPOIS do de loja grava coluna de FK em NEW (senão a checagem olharia o valor antigo)
      const gravam = (await c.query(
        `SELECT c.relname, t.tgname, p.proname, (regexp_matches(p.prosrc, 'NEW\\.([a-z0-9_]*_id)\\s*:=', 'gi'))[1] AS coluna
           FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc p ON p.oid = t.tgfoid
          WHERE c.relname = ANY($1) AND NOT t.tgisinternal AND (t.tgtype & 2) = 2 AND t.tgname COLLATE "C" > 'trg_aab_loja_fk_zzz' COLLATE "C"`,
        [COBERTAS])).rows;
      expect(gravam, "gatilho posterior grava coluna de FK: a checagem de loja teria de vir depois dele").toEqual([]);
    });
  });
});

describe.skipIf(!RODA_SEGB)("seg-b 999801 (Rodada 1 da Tarefa 3, I-1) — categorias_produto.grupo_id: a origem do grupo de outra loja na REF", () => {
  it("admin da loja A: UPDATE da categoria PRÓPRIA com o grupo da loja B recusa `loja_diferente: grupo_id` e o grupo não muda; o grupo da própria loja passa", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      const grupoAtual = () => um<{ g: string | null }>(c, `SELECT grupo_id::text AS g FROM public.categorias_produto WHERE id = $1`, [p.ca.categorias_produto]).then((r) => r.g);
      expect(await grupoAtual(), "o palco nasce sem grupo na categoria").toBeNull();
      const r = await como(c, p.adminA, () => c.query(`UPDATE public.categorias_produto SET grupo_id = $2 WHERE id = $1`, [p.ca.categorias_produto, p.cb.grupos_produto]));
      recusou(r, "grupo_id");
      expect(await grupoAtual(), "o grupo de B não pode entrar").toBeNull();
      // sem oráculo: id que não existe dá o MESMO texto
      recusou(await como(c, p.adminA, () => c.query(`UPDATE public.categorias_produto SET grupo_id = $2 WHERE id = $1`, [p.ca.categorias_produto, aleatorio])), "grupo_id");
      // controle: o grupo da PRÓPRIA loja passa, e tirar o grupo (nulo) também
      const ok = await como(c, p.adminA, () => c.query(`UPDATE public.categorias_produto SET grupo_id = $2 WHERE id = $1`, [p.ca.categorias_produto, p.ca.grupos_produto]));
      expect(txt(ok), "grupo da propria loja").toBe("PASSOU");
      expect(await grupoAtual()).toBe(p.ca.grupos_produto);
      const nulo = await como(c, p.adminA, () => c.query(`UPDATE public.categorias_produto SET grupo_id = NULL WHERE id = $1`, [p.ca.categorias_produto]));
      expect(txt(nulo), "limpar o grupo").toBe("PASSOU");
      expect(await grupoAtual()).toBeNull();
    });
  });

  it("INSERT de categoria com o grupo da loja B recusa; com o da própria loja (ou sem grupo) passa; o dono do banco, sem JWT, também é conferido", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      recusou(await como(c, p.adminA, () => c.query(`INSERT INTO public.categorias_produto (tenant_id, nome, grupo_id) VALUES ($1, 'SEGB801 cat nova', $2)`, [T, p.cb.grupos_produto])), "grupo_id");
      recusou(await comoDono(c, () => c.query(`INSERT INTO public.categorias_produto (tenant_id, nome, grupo_id) VALUES ($1, 'SEGB801 cat nova', $2)`, [T, p.cb.grupos_produto])), "grupo_id");
      recusou(await comoDono(c, () => c.query(`UPDATE public.categorias_produto SET grupo_id = $2 WHERE id = $1`, [p.ca.categorias_produto, p.cb.grupos_produto])), "grupo_id");
      expect(txt(await como(c, p.adminA, () => c.query(`INSERT INTO public.categorias_produto (tenant_id, nome, grupo_id) VALUES ($1, 'SEGB801 cat nova a', $2)`, [T, p.ca.grupos_produto])))).toBe("PASSOU");
      expect(txt(await como(c, p.adminA, () => c.query(`INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, 'SEGB801 cat nova b')`, [T])))).toBe("PASSOU");
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.categorias_produto WHERE nome = 'SEGB801 cat nova'`)).n).toBe("0");
    });
  });

  it("mudar o tenant_id da categoria com o grupo antigo recusa; UPDATE que não toca em grupo_id passa e NÃO chama o gatilho de loja (EXPLAIN ANALYZE)", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      await c.query(`UPDATE public.categorias_produto SET grupo_id = $2 WHERE id = $1`, [p.ca.categorias_produto, p.ca.grupos_produto]);
      const r = await comoDono(c, () => c.query(`UPDATE public.categorias_produto SET tenant_id = $2 WHERE id = $1`, [p.ca.categorias_produto, p.B]));
      expect(r.ok ? "PASSOU" : r.msg).toMatch(/^loja_diferente: grupo_id/);
      const plano = async (sql: string, params: unknown[]) => (await c.query(`EXPLAIN (ANALYZE) ${sql}`, params)).rows.map((x) => String(x["QUERY PLAN"]));
      const semFk = await plano(`UPDATE public.categorias_produto SET nome = nome || 'x' WHERE id = $1`, [p.ca.categorias_produto]);
      expect(semFk.some((l) => /^Trigger audit_categorias_produto/.test(l)), "o EXPLAIN mostra os gatilhos que dispararam (prova de que a leitura funciona)").toBe(true);
      expect(semFk.filter((l) => /trg_aab_loja_fk_upd/.test(l)), "sem grupo_id mudado o gatilho de loja nao dispara").toEqual([]);
      const comFk = await plano(`UPDATE public.categorias_produto SET grupo_id = NULL WHERE id = $1`, [p.ca.categorias_produto]);
      expect(comFk.filter((l) => /^Trigger trg_aab_loja_fk_upd/.test(l)).length, "mudando o grupo o gatilho dispara").toBe(1);
    });
  });
});

describe.skipIf(!RODA_SEGB)("seg-b 999801 — tenant_id, EXECUTE e o ciclo ida → _down → _down_drop → ida", () => {
  it("mudar o tenant_id da linha (como dono do banco) com FKs antigas (das 40) recusa; nos 4 tipos de linha", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      // card com FKs da loja A passado para a loja B: as FKs antigas (linha, coleção) ficam em A → recusa
      const r = await comoDono(c, () => c.query(`UPDATE public.modelos SET tenant_id = $2 WHERE id = $1`, [p.cardA, p.B]));
      expect(r.ok ? "PASSOU" : r.msg).toMatch(/^loja_diferente: /);
      for (const [tab, prod] of [["produtos_acabados", p.prodPA], ["produtos_importados", p.prodPI]] as const) {
        const rp = await comoDono(c, () => c.query(`UPDATE public.${tab} SET tenant_id = $2 WHERE id = $1`, [prod, p.B]));
        expect(rp.ok ? "PASSOU" : rp.msg, tab).toMatch(/^loja_diferente: /);
      }
      // sem FK preenchida não há o que conferir: só o tenant_id muda e passa (a recusa é por FK antiga, não por tenant_id em si)
      const livre = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome) VALUES ($1, 'SEGB801 livre') RETURNING id`, [T])).id;
      expect(txt(await comoDono(c, () => c.query(`UPDATE public.modelos SET tenant_id = $2 WHERE id = $1`, [livre, p.B])))).toBe("PASSOU");
    });
  });

  it("tenant_id nulo com FK preenchida recusa (falha fechado); o dono do banco, sem JWT, também é conferido", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      // tenant_id de modelos aceita nulo; com FK no card a checagem não tem de qual loja comparar → recusa
      const r = await comoDono(c, () => c.query(`UPDATE public.modelos SET tenant_id = NULL WHERE id = $1`, [p.cardA]));
      expect(r.ok ? "PASSOU" : r.msg).toMatch(/^loja_diferente: /);
      const ins = await comoDono(c, () => c.query(`INSERT INTO public.modelos (tenant_id, nome, linha_id) VALUES (NULL, 'SEGB801 sem loja', $1)`, [p.ca.linhas]));
      expect(ins.ok ? "PASSOU" : ins.msg).toMatch(/^(loja_diferente: |Loja inativa)/);
    });
  });

  it("EXECUTE de fn_seg_loja_fk fechado para PUBLIC, anon e authenticated; DEFINER com search_path = public; 12 gatilhos (2 por tabela, 6 tabelas)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const f = await um<{ definer: boolean; cfg: string | null; pub: boolean; anon: boolean; auth: boolean }>(c,
        `SELECT p.prosecdef AS definer, p.proconfig::text AS cfg,
                has_function_privilege('public', p.oid, 'EXECUTE') AS pub, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
           FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_seg_loja_fk'`);
      expect(f).toEqual({ definer: true, cfg: "{search_path=public}", pub: false, anon: false, auth: false });
      const g = (await c.query(
        `SELECT c.relname, t.tgname, t.tgenabled, t.tgtype, t.tgfoid::regproc::text AS fn
           FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
          WHERE t.tgname IN ('trg_aab_loja_fk_ins', 'trg_aab_loja_fk_upd') AND NOT t.tgisinternal
            AND c.relname = ANY($1) ORDER BY 1, 2`, [COBERTAS])).rows; // so as 6 tabelas desta especificacao: a 7a (producao_cq_pcp, Deploy F) e conferida no drift e no cq-pcp-acesso
      expect(g.length).toBe(12);
      for (const r of g) {
        expect(r.tgenabled).toBe("O");
        expect(r.fn).toBe("fn_seg_loja_fk");
        expect(r.tgtype & 1, "por linha").toBe(1);
        expect(r.tgtype & 2, "BEFORE").toBe(2);
        expect(r.tgname === "trg_aab_loja_fk_ins" ? r.tgtype & 4 : r.tgtype & 16, "evento").toBeGreaterThan(0);
      }
      expect(g.map((r) => r.relname).sort()).toEqual(COBERTAS.flatMap((t) => [t, t]).sort());
    });
  });

  it("pós-condição: 0 linhas cruzadas nas 40 colunas (a contagem usa IS DISTINCT FROM, alvo com loja nula conta como cruzado)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      let cruzadas = 0;
      let colunas = 0;
      for (const [tab, pares] of Object.entries(PARES)) {
        for (const [col, alvo] of Object.entries(pares)) {
          colunas++;
          cruzadas += Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.${tab} o JOIN public.${alvo} a ON a.id = o.${col} WHERE a.tenant_id IS DISTINCT FROM o.tenant_id`)).n);
        }
      }
      expect(colunas).toBe(TOTAL_PARES);
      expect(TOTAL_PARES).toBe(40);
      expect(cruzadas, "linhas que apontam para cadastro de outra loja (ou de loja nula)").toBe(0);
    });
  });

  it("ciclo ida → _down (passa-direto) → _down_drop → ida; a ida reaplicada não falha", async () => {
    await withTx(async (c) => {
      const p = await palco(c);
      const furo = () => comoDono(c, () => c.query(`UPDATE public.modelos SET linha_id = $2 WHERE id = $1`, [p.cardA, p.cb.linhas]));
      recusou(await furo(), "linha_id");
      await aplicarArquivo(c, MIG); // idempotente: reaplicar não falha nem muda nada
      recusou(await furo(), "linha_id");
      await aplicarArquivo(c, DOWN); // FREIO: a função vira passa-direto, os gatilhos ficam
      expect(txt(await furo()), "com o _down a trava solta (o furo volta: e o que a volta quer)").toBe("PASSOU");
      await c.query(`UPDATE public.modelos SET linha_id = $2 WHERE id = $1`, [p.cardA, p.ca.linhas]); // desfaz o furo: a ida reaplicada confere 0 linhas cruzadas
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_trigger t JOIN pg_class k ON k.oid = t.tgrelid WHERE t.tgname LIKE 'trg\\_aab\\_loja\\_fk\\_%' AND NOT t.tgisinternal AND k.relname = ANY($1)`, [COBERTAS])).n).toBe("12");
      // a 7a tabela (Deploy F, producao_cq_pcp) tambem usa fn_seg_loja_fk: na volta real o `_down_drop` da 999900 apaga a tabela (e os 2 gatilhos dela) ANTES
      // deste (LIFO). Aqui, nesta txn revertida, so soltamos os 2 gatilhos dela para o `_down_drop` da 999801 poder apagar a funcao.
      await c.query(`DO $f$ BEGIN
        IF to_regclass('public.producao_cq_pcp') IS NOT NULL THEN
          DROP TRIGGER IF EXISTS trg_aab_loja_fk_ins ON public.producao_cq_pcp;
          DROP TRIGGER IF EXISTS trg_aab_loja_fk_upd ON public.producao_cq_pcp;
        END IF; END $f$`);
      // o _down_drop recusa sem a confirmação
      await c.query("SAVEPOINT segb801_drop");
      await expect(aplicarArquivo(c, DROP)).rejects.toThrow(/confirm/i);
      await c.query("ROLLBACK TO SAVEPOINT segb801_drop");
      await c.query("RELEASE SAVEPOINT segb801_drop");
      await c.query("SELECT set_config('app.confirmo_apagar_seg_b', 'sim', true)");
      await aplicarArquivo(c, DROP);
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_trigger WHERE tgname LIKE 'trg\\_aab\\_loja\\_fk\\_%' AND NOT tgisinternal`)).n).toBe("0");
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_proc WHERE proname = 'fn_seg_loja_fk'`)).n).toBe("0");
      await aplicarArquivo(c, MIG); // ida de novo, do zero
      recusou(await furo(), "linha_id");
      expect((await um<{ n: string }>(c, `SELECT count(*) AS n FROM pg_trigger t JOIN pg_class k ON k.oid = t.tgrelid WHERE t.tgname LIKE 'trg\\_aab\\_loja\\_fk\\_%' AND NOT t.tgisinternal AND k.relname = ANY($1)`, [COBERTAS])).n).toBe("12");
    });
  });
});
