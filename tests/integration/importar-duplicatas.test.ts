// Importar dados - duplicatas + Keywords, Task 1 (BANCO): importar_produto_linha / importar_modelo_linha passam a aceitar o ALVO
// escolhido (_alvo_id) e "criar novo" (_criar_novo); o Modelo existente passa a ser COMPLEMENTADO; Keywords entram; NCM e
// "Tamanho em" deixam de ser apagados por celula vazia. Migration 20261218100000_importar_produto_modelo_alvo (+ _down).
// Roda SO na copia local (txn revertida), chamando as RPCs como o PAPEL `authenticated` (PostgREST) com JWT de usuario COMUM
// criado na txn. Pre-requisito: a ida aplicada na copia (psql -v ON_ERROR_STOP=1 -f) - o teste (j) reaplica dentro da txn.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, um, semJwt, ehBancoLocal, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { IMPORTAR_5B_DEPOIS, IMPORTAR_720_DEPOIS, IMPORTAR_CAMPOS_DOWN, IMPORTAR_CAMPOS_MD5, IMPORTAR_CAMPOS_SUCESSOR, baixarSucessoresCamposNaTxn, volta5BSePreciso } from "./importar-alvo-helpers";

const T = TENANT_TESTE;
const MIG = "supabase/migrations/20261218100000_importar_produto_modelo_alvo.sql";
const DOWN = "supabase/rollback/20261218100000_importar_produto_modelo_alvo_down.sql";

const SIG_P_ANTIGA = "public.importar_produto_linha(jsonb,jsonb,text)";
const SIG_P_NOVA = "public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)";
const SIG_M_ANTIGA = "public.importar_modelo_linha(jsonb,jsonb)";
const SIG_M_NOVA = "public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)";
const MD5 = {
  pAntes: "2827cc443e0dbc2555b9d1b6e0e0ca63",
  mAntes: "4c53027d97a3b2a60108098fe8e1849a",
  pDepois: "f5191b6d75758dd93bd6b2aa5e27ccb0",
  mDepois: "c49bef6bcbdd2135fb8490be4ca68f34",
};

const U_PRECO = "b1e00000-0000-4000-8000-0000000000b1"; // Importar + preco de venda/atacado
const U_SEM_PRECO = "b1e00000-0000-4000-8000-0000000000b2"; // so Importar
const PAGINAS_PRECO = ["importar", "criacao_planejamento:preco_venda", "criacao_planejamento:preco_atacado"];

type Res = { ok: true; rows: any[] } | { ok: false; code: string; msg: string };
/** Roda `sql` como o papel `authenticated` (PostgREST) num SAVEPOINT; erro volta ao savepoint. */
async function como(c: Client, sql: string, params: any[] = []): Promise<Res> {
  await c.query("SAVEPOINT imp_dup");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT imp_dup");
    return { ok: true, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT imp_dup");
    await c.query("RELEASE SAVEPOINT imp_dup");
    return { ok: false, code: String(e.code ?? ""), msg: String(e.message ?? "") };
  }
}
const txt = (r: Res) => (r.ok ? "PASSOU" : `${r.code} ${r.msg}`);
async function jwt(c: Client, uid: string): Promise<void> {
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
}
async function usuario(c: Client, uid: string, paginas: string[]): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'IMP-DUP', 'user')
       ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [uid, T, `${uid}@teste`],
    );
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
    await c.query(
      `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar)
       SELECT $1, $2, p, true, true FROM unnest($3::text[]) p`,
      [uid, T, paginas],
    );
  });
}
const id = async (c: Client, sql: string, p: unknown[] = []) => (await um<{ id: string }>(c, sql, p)).id;

type Fx = { outra: string; grupo: string; cat: string; cat2: string; cor: string; linha: string; grupoOutra: string; catOutra: string };
async function prepara(c: Client): Promise<Fx> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  const outra = (await um<{ id: string }>(c, "SELECT id FROM public.tenants WHERE id <> $1 ORDER BY id LIMIT 1", [T])).id;
  const fx = await semJwt(c, async () => {
    const grupo = await id(c, "INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, 'IMP-DUP grupo') RETURNING id", [T]);
    const cat = await id(c, "INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, 'IMP-DUP cat') RETURNING id", [T]);
    const cat2 = await id(c, "INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, 'IMP-DUP cat2') RETURNING id", [T]);
    const cor = await id(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'IMP-DUP cor') RETURNING id", [T]);
    const linha = await id(c, "INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, 'IMP-DUP linha') RETURNING id", [T]);
    const grupoOutra = await id(c, "INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, 'IMP-DUP grupo outra') RETURNING id", [outra]);
    const catOutra = await id(c, "INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, 'IMP-DUP cat outra') RETURNING id", [outra]);
    await c.query(
      `UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{"criacao":true,"produto_acabado":true,"produto_importado":true}'::jsonb WHERE tenant_id = $1`,
      [T],
    );
    return { outra, grupo, cat, cat2, cor, linha, grupoOutra, catOutra };
  });
  await usuario(c, U_PRECO, PAGINAS_PRECO);
  await usuario(c, U_SEM_PRECO, ["importar"]);
  await jwt(c, U_PRECO);
  return fx;
}

const PROD = "SELECT public.importar_produto_linha($1::jsonb, $2::jsonb, $3::text, $4::uuid, $5::boolean) AS r";
const MOD = "SELECT public.importar_modelo_linha($1::jsonb, $2::jsonb, $3::uuid, $4::boolean) AS r";
const cabP = (fx: Fx, extra: Record<string, unknown> = {}) => ({ nome: "IMP-DUP produto", grupo_id: fx.grupo, categoria_id: fx.cat, ...extra });
const vars = (fx: Fx) => [{ cor_id: fx.cor, qtd: 3 }];
const produto = (c: Client, cab: Record<string, unknown>, tipo: "revenda" | "importado", alvo: string | null = null, novo = false, v: unknown[] = []) =>
  como(c, PROD, [JSON.stringify(cab), JSON.stringify(v), tipo, alvo, novo]);
const modelo = (c: Client, cab: Record<string, unknown>, grades: unknown[] = [], alvo: string | null = null, novo = false) =>
  como(c, MOD, [JSON.stringify(cab), JSON.stringify(grades), alvo, novo]);
const r0 = (r: Res) => {
  if (!r.ok) throw new Error(txt(r));
  return r.rows[0].r as { produto_id?: string; modelo_id: string; acao: string; variantes_novas?: number };
};
const tabela = (tipo: string) => (tipo === "revenda" ? "produtos_acabados" : "produtos_importados");
const card = (c: Client, m: string) =>
  um<{ ncm: string | null; keywords: string | null; nome: string; preco_venda: string | null; preco_atacado: string | null; subcolecao: string | null; categoria_principal_id: string | null; rev: number }>(
    c, "SELECT ncm, keywords, nome, preco_venda::text, preco_atacado::text, subcolecao, categoria_principal_id, rev FROM public.modelos WHERE id = $1", [m]);
const md5Fn = async (c: Client, sig: string) =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const acl = async (c: Client, sig: string) =>
  um<{ a: boolean; p: boolean; au: boolean; s: boolean }>(
    c, `SELECT has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') a, has_function_privilege('public', to_regprocedure($1), 'EXECUTE') p,
               has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') au, has_function_privilege('service_role', to_regprocedure($1), 'EXECUTE') s`, [sig]);

describe.skipIf(!ehBancoLocal())("importar duplicatas - Produto e Modelo (Task 1)", () => {
  for (const tipo of ["revenda", "importado"] as const) {
    describe(`produto ${tipo}`, () => {
      it("(a) 2 produtos de mesmo nome: _alvo_id do 2o complementa o 2o, nao o 1o", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          const p1 = r0(await produto(c, cabP(fx), tipo));
          expect(p1.acao).toBe("criado");
          const p2 = r0(await produto(c, cabP(fx), tipo, null, true));
          expect(p2.acao).toBe("criado");
          expect(p2.produto_id).not.toBe(p1.produto_id);
          // E2 (spec 6.3): o complementar que acrescenta cor espelha a grade no card; produto comprado nao-acessorio so espelha com proporcao
          const c3 = r0(await produto(c, cabP(fx, { subcolecao: "VERAO", grade_proporcao: { P: 1, M: 2, G: 1 } }), tipo, p2.produto_id!, false, vars(fx)));
          expect(c3.produto_id).toBe(p2.produto_id);
          expect(c3.acao).toBe("complementado");
          expect(c3.variantes_novas).toBe(1);
          const sub = async (pid: string) => (await um<{ s: string | null }>(c, `SELECT subcolecao s FROM public.${tabela(tipo)} WHERE id = $1`, [pid])).s;
          expect(await sub(p2.produto_id!)).toBe("VERAO");
          expect(await sub(p1.produto_id!)).toBeNull();
        });
      });

      it("(k) complementar via _alvo_id com nome DIFERENTE mantem o nome do produto E do card (nome da planilha so vale ao criar)", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          const p = r0(await produto(c, cabP(fx, { nome: "IMP-DUP nome original" }), tipo));
          const nomes = async () => ({
            prod: (await um<{ n: string }>(c, `SELECT nome n FROM public.${tabela(tipo)} WHERE id = $1`, [p.produto_id])).n,
            card: (await card(c, p.modelo_id)).nome,
          });
          expect(await nomes()).toEqual({ prod: "IMP-DUP nome original", card: "IMP-DUP nome original" });
          const r = r0(await produto(c, cabP(fx, { nome: "NOME DA PLANILHA", subcolecao: "VERAO" }), tipo, p.produto_id!));
          expect(r.produto_id).toBe(p.produto_id);
          expect(await nomes()).toEqual({ prod: "IMP-DUP nome original", card: "IMP-DUP nome original" });
          expect((await um<{ s: string }>(c, `SELECT subcolecao s FROM public.${tabela(tipo)} WHERE id = $1`, [p.produto_id])).s).toBe("VERAO");
        });
      });

      it("(b) alvo de OUTRA loja ou inexistente: import_alvo_invalido: produto", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          const outro = await semJwt(c, () =>
            id(c, `INSERT INTO public.${tabela(tipo)} (tenant_id, nome, grupo_id, categoria_id) VALUES ($1, 'IMP-DUP de outra loja', $2, $3) RETURNING id`, [fx.outra, fx.grupoOutra, fx.catOutra]));
          const r = await produto(c, cabP(fx), tipo, outro);
          expect(txt(r)).toBe("P0001 import_alvo_invalido: produto");
          const r2 = await produto(c, cabP(fx), tipo, "00000000-0000-4000-8000-00000000dead");
          expect(txt(r2)).toBe("P0001 import_alvo_invalido: produto");
          // a outra loja nao foi tocada
          expect((await um<{ n: string }>(c, `SELECT count(*)::text n FROM public.${tabela(tipo)} WHERE id = $1 AND nome = 'IMP-DUP de outra loja'`, [outro])).n).toBe("1");
        });
      });

      it("(c) alvo do OUTRO tipo (revenda x importado) e recusado", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          const outroTipo = tipo === "revenda" ? "importado" : "revenda";
          const p = r0(await produto(c, cabP(fx, { nome: "IMP-DUP do outro tipo" }), outroTipo));
          const r = await produto(c, cabP(fx), tipo, p.produto_id!);
          expect(txt(r)).toBe("P0001 import_alvo_invalido: produto");
        });
      });

      it("(d) _criar_novo com nome igual cria um 2o produto (e card); _alvo_id + _criar_novo juntos = recusado", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          const p1 = r0(await produto(c, cabP(fx), tipo));
          // sem decisao: casa pelo nome (como hoje)
          const igual = r0(await produto(c, cabP(fx), tipo));
          expect(igual.produto_id).toBe(p1.produto_id);
          expect(igual.acao).toBe("inalterado");
          const p2 = r0(await produto(c, cabP(fx), tipo, null, true));
          expect(p2.acao).toBe("criado");
          expect(p2.produto_id).not.toBe(p1.produto_id);
          expect(p2.modelo_id).toBeTruthy();
          expect(p2.modelo_id).not.toBe(p1.modelo_id);
          const n = await um<{ n: string }>(c, `SELECT count(*)::text n FROM public.${tabela(tipo)} WHERE tenant_id = $1 AND nome = 'IMP-DUP produto'`, [T]);
          expect(n.n).toBe("2");
          const junto = await produto(c, cabP(fx), tipo, p1.produto_id!, true);
          expect(txt(junto)).toBe("P0001 import_alvo_invalido: produto");
        });
      });

      it("(e) keywords gravada no card (aparada); ausente/vazia nao mexe; texto novo troca", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          const p = r0(await produto(c, cabP(fx, { keywords: "  vestido, verao  " }), tipo));
          expect((await card(c, p.modelo_id)).keywords).toBe("vestido, verao");
          r0(await produto(c, cabP(fx), tipo, p.produto_id!)); // chave ausente
          expect((await card(c, p.modelo_id)).keywords).toBe("vestido, verao");
          r0(await produto(c, cabP(fx, { keywords: "" }), tipo, p.produto_id!));
          expect((await card(c, p.modelo_id)).keywords).toBe("vestido, verao");
          r0(await produto(c, cabP(fx, { keywords: "   " }), tipo, p.produto_id!));
          expect((await card(c, p.modelo_id)).keywords).toBe("vestido, verao");
          r0(await produto(c, cabP(fx, { keywords: null }), tipo, p.produto_id!));
          expect((await card(c, p.modelo_id)).keywords).toBe("vestido, verao");
          r0(await produto(c, cabP(fx, { keywords: "saia" }), tipo, p.produto_id!));
          expect((await card(c, p.modelo_id)).keywords).toBe("saia");
          // produto criado sem a chave: card sem keywords (herda a da loja)
          const q = r0(await produto(c, cabP(fx, { nome: "IMP-DUP sem kw" }), tipo));
          expect((await card(c, q.modelo_id)).keywords).toBeNull();
        });
      });

      it("(f) NCM do card preservado quando `ncm` vem ausente, '' ou so espacos; valor novo atualiza", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          const p = r0(await produto(c, cabP(fx, { ncm: "62044300" }), tipo));
          expect((await card(c, p.modelo_id)).ncm).toBe("62044300");
          r0(await produto(c, cabP(fx), tipo, p.produto_id!));
          expect((await card(c, p.modelo_id)).ncm).toBe("62044300");
          r0(await produto(c, cabP(fx, { ncm: "" }), tipo, p.produto_id!));
          expect((await card(c, p.modelo_id)).ncm).toBe("62044300");
          r0(await produto(c, cabP(fx, { ncm: "  " }), tipo)); // por nome, sem alvo
          expect((await card(c, p.modelo_id)).ncm).toBe("62044300");
          r0(await produto(c, cabP(fx, { ncm: "61044300" }), tipo, p.produto_id!));
          expect((await card(c, p.modelo_id)).ncm).toBe("61044300");
        });
      });

      it("(g) 'Tamanho em' preservado no complementar sem a chave; default letra no criar; valor invalido recusado", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          // o card-espelho leva o "Tamanho em" do produto na criacao e o campo do produto passa a ser NULL (fonte = card)
          const prod = async (pid: string) => (await um<{ t: string | null }>(c, `SELECT tamanho_tipo t FROM public.${tabela(tipo)} WHERE id = $1`, [pid])).t;
          const cardT = async (m: string) => (await um<{ t: string | null }>(c, "SELECT tamanho_tipo t FROM public.modelos WHERE id = $1", [m])).t;
          const d = r0(await produto(c, cabP(fx, { nome: "IMP-DUP default" }), tipo));
          expect(await cardT(d.modelo_id)).toBe("letra");
          const p = r0(await produto(c, cabP(fx, { tamanho_tipo: "numero" }), tipo));
          expect(await cardT(p.modelo_id)).toBe("numero");
          const antes = await prod(p.produto_id!);
          // complementar SEM a chave / vazia: nada muda no produto nem no card (antes, COALESCE(...,'letra') sobrescrevia o produto)
          r0(await produto(c, cabP(fx), tipo, p.produto_id!));
          r0(await produto(c, cabP(fx, { tamanho_tipo: "" }), tipo, p.produto_id!));
          expect(await prod(p.produto_id!)).toBe(antes);
          expect(await cardT(p.modelo_id)).toBe("numero");
          // com a chave valida, a escolha chega ao card (o gatilho do espelho leva o valor e zera o campo do produto)
          r0(await produto(c, cabP(fx, { tamanho_tipo: "letra" }), tipo, p.produto_id!));
          expect(await cardT(p.modelo_id)).toBe("letra");
          const ruim = await produto(c, cabP(fx, { tamanho_tipo: "xx" }), tipo, p.produto_id!);
          expect(txt(ruim)).toMatch(/^P0001 Tamanho em invalido/);
        });
      });
    });
  }

  describe("modelo", () => {
    it("(h) alvo complementa: campo ausente/vazio mantem, preco atualizado, grade intacta, acao 'complementado'", async () => {
      await withTx(async (c) => {
        const fx = await prepara(c);
        const grade = [{ variante_numero: 1, grades: { P: 2, M: 3 }, grade_total: 5 }];
        const base = r0(await modelo(c, { nome: "IMP-DUP modelo", categoria_principal_id: fx.cat, subcolecao: "INVERNO", preco_venda: 100, keywords: "kw0" }, grade));
        expect(base.acao).toBe("criado");
        expect((await card(c, base.modelo_id)).keywords).toBe("kw0");
        const g0 = (await um<{ n: string }>(c, "SELECT count(*)::text n FROM public.modelo_grades WHERE modelo_id = $1", [base.modelo_id])).n;
        expect(g0).toBe("1");
        // complementa: categoria ausente, subcolecao vazia, preco_venda novo, atacado novo, keywords vazia; grade nova NAO e escrita
        const antes = await card(c, base.modelo_id);
        const comp = r0(await modelo(c, { nome: "IMP-DUP modelo", subcolecao: "", preco_venda: 150, preco_atacado: 90, keywords: "" },
          [{ variante_numero: 1, grades: { G: 9 }, grade_total: 9 }], base.modelo_id));
        expect(comp).toMatchObject({ modelo_id: base.modelo_id, acao: "complementado" });
        const dep = await card(c, base.modelo_id);
        expect(dep.categoria_principal_id).toBe(fx.cat);
        expect(dep.subcolecao).toBe("INVERNO");
        expect(Number(dep.preco_venda)).toBe(150);
        expect(Number(dep.preco_atacado)).toBe(90);
        expect(dep.keywords).toBe("kw0");
        expect(dep.rev).toBeGreaterThan(antes.rev);
        const g = await um<{ grades: Record<string, number>; n: string }>(c, "SELECT grades, count(*) OVER ()::text n FROM public.modelo_grades WHERE modelo_id = $1", [base.modelo_id]);
        expect(g.n).toBe("1");
        expect(g.grades).toEqual({ P: 2, M: 3 });
        // categoria e keywords que vem, trocam
        r0(await modelo(c, { nome: "IMP-DUP modelo", categoria_principal_id: fx.cat2, keywords: "  kw1 " }, [], base.modelo_id));
        const dep2 = await card(c, base.modelo_id);
        expect(dep2.categoria_principal_id).toBe(fx.cat2);
        expect(dep2.keywords).toBe("kw1");
        // reimportar o MESMO conteudo nao sobe o rev (sem escrita a toa)
        const r1 = (await card(c, base.modelo_id)).rev;
        r0(await modelo(c, { nome: "IMP-DUP modelo", categoria_principal_id: fx.cat2, keywords: "kw1" }, [], base.modelo_id));
        expect((await card(c, base.modelo_id)).rev).toBe(r1);
      });
    });

    it("(h5) complementar via _alvo_id com nome DIFERENTE mantem o nome original e atualiza os outros campos enviados", async () => {
      await withTx(async (c) => {
        const fx = await prepara(c);
        const base = r0(await modelo(c, { nome: "IMP-DUP modelo nome original", categoria_principal_id: fx.cat, subcolecao: "INVERNO" }));
        const r = r0(await modelo(c, { nome: "NOME DA PLANILHA", subcolecao: "VERAO", preco_venda: 120, keywords: "kw-nome" }, [], base.modelo_id));
        expect(r).toMatchObject({ modelo_id: base.modelo_id, acao: "complementado" });
        const dep = await card(c, base.modelo_id);
        expect(dep.nome).toBe("IMP-DUP modelo nome original");
        expect(dep.subcolecao).toBe("VERAO");
        expect(Number(dep.preco_venda)).toBe(120);
        expect(dep.keywords).toBe("kw-nome");
        // so o nome diferente (nada mais a mudar): nao grava, nao sobe o rev
        const rev0 = dep.rev;
        r0(await modelo(c, { nome: "OUTRO NOME" }, [], base.modelo_id));
        const dep2 = await card(c, base.modelo_id);
        expect(dep2.nome).toBe("IMP-DUP modelo nome original");
        expect(dep2.rev).toBe(rev0);
        // criar com _criar_novo segue usando o nome da planilha
        const novo = r0(await modelo(c, { nome: "NOME NOVO NA CRIACAO", categoria_principal_id: fx.cat }, [], null, true));
        expect((await card(c, novo.modelo_id)).nome).toBe("NOME NOVO NA CRIACAO");
      });
    });

    it("(h2) complementar sem permissao de preco: 42501 e nada grava (gatilho de preco, sem GUC nova)", async () => {
      await withTx(async (c) => {
        const fx = await prepara(c);
        const base = r0(await modelo(c, { nome: "IMP-DUP preco", categoria_principal_id: fx.cat, preco_venda: 100 }));
        await jwt(c, U_SEM_PRECO);
        const r = await modelo(c, { nome: "IMP-DUP preco", preco_venda: 999 }, [], base.modelo_id);
        expect(txt(r)).toMatch(/^42501 /);
        expect(Number((await card(c, base.modelo_id)).preco_venda)).toBe(100);
        // sem mexer em preco, quem so tem Importar complementa normalmente
        const ok = await modelo(c, { nome: "IMP-DUP preco", keywords: "so kw" }, [], base.modelo_id);
        expect(txt(ok)).toBe("PASSOU");
        expect((await card(c, base.modelo_id)).keywords).toBe("so kw");
      });
    });

    it("(h3) alvo de outra loja / origem revenda / inexistente: import_alvo_invalido: modelo", async () => {
      await withTx(async (c) => {
        const fx = await prepara(c);
        const outro = await semJwt(c, () =>
          id(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'IMP-DUP modelo outra loja', 'interno') RETURNING id", [fx.outra]));
        const rev = await semJwt(c, () =>
          id(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'IMP-DUP modelo revenda', 'revenda') RETURNING id", [T]));
        for (const alvo of [outro, rev, "00000000-0000-4000-8000-00000000dead"]) {
          const r = await modelo(c, { nome: "IMP-DUP x", categoria_principal_id: fx.cat }, [], alvo);
          expect(txt(r)).toBe("P0001 import_alvo_invalido: modelo");
        }
        expect((await card(c, outro)).nome).toBe("IMP-DUP modelo outra loja");
        expect((await card(c, rev)).nome).toBe("IMP-DUP modelo revenda");
        const junto = await modelo(c, { nome: "IMP-DUP x", categoria_principal_id: fx.cat }, [], rev, true);
        expect(txt(junto)).toBe("P0001 import_alvo_invalido: modelo");
      });
    });

    it("(h4) _criar_novo cria o 2o com nome igual; sem parametros novos = 'inalterado' como hoje", async () => {
      await withTx(async (c) => {
        const fx = await prepara(c);
        const cab = { nome: "IMP-DUP modelo dup", categoria_principal_id: fx.cat, keywords: "kwn" };
        const a = r0(await modelo(c, cab));
        expect(a.acao).toBe("criado");
        const igual = r0(await modelo(c, cab));
        expect(igual).toMatchObject({ modelo_id: a.modelo_id, acao: "inalterado" });
        const b = r0(await modelo(c, cab, [], null, true));
        expect(b.acao).toBe("criado");
        expect(b.modelo_id).not.toBe(a.modelo_id);
        expect((await card(c, b.modelo_id)).keywords).toBe("kwn");
        const n = await um<{ n: string }>(c, "SELECT count(*)::text n FROM public.modelos WHERE tenant_id = $1 AND nome = 'IMP-DUP modelo dup'", [T]);
        expect(n.n).toBe("2");
        // categoria continua obrigatoria na CRIACAO
        const sem = await modelo(c, { nome: "IMP-DUP sem categoria" });
        expect(txt(sem)).toBe("P0001 Informe a categoria do modelo.");
      });
    });
  });

  it("(i) chamada no formato ANTIGO (sem _alvo_id/_criar_novo, args por nome como o PostgREST manda) funciona nas duas", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      const p = await como(c, "SELECT public.importar_produto_linha(_cabecalho => $1::jsonb, _variantes => $2::jsonb, _tipo => $3) AS r",
        [JSON.stringify(cabP(fx, { nome: "IMP-DUP antigo" })), "[]", "revenda"]);
      expect(r0(p).acao).toBe("criado");
      const p2 = await como(c, "SELECT public.importar_produto_linha($1::jsonb, $2::jsonb, $3::text) AS r", [JSON.stringify(cabP(fx, { nome: "IMP-DUP antigo" })), "[]", "revenda"]);
      expect(r0(p2).acao).toBe("inalterado");
      const m = await como(c, "SELECT public.importar_modelo_linha(_cabecalho => $1::jsonb, _grades => $2::jsonb) AS r",
        [JSON.stringify({ nome: "IMP-DUP modelo antigo", categoria_principal_id: fx.cat }), "[]"]);
      expect(r0(m).acao).toBe("criado");
      const m2 = await como(c, "SELECT public.importar_modelo_linha($1::jsonb, $2::jsonb) AS r", [JSON.stringify({ nome: "IMP-DUP modelo antigo", categoria_principal_id: fx.cat }), "[]"]);
      expect(r0(m2).acao).toBe("inalterado");
    });
  });

  it("portao e ACL: sem a pagina Importar = 42501; anon/PUBLIC sem EXECUTE; authenticated e service_role com", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      await usuario(c, U_SEM_PRECO, ["criacao_planejamento"]);
      await jwt(c, U_SEM_PRECO);
      expect(txt(await produto(c, cabP(fx), "revenda"))).toMatch(/^42501 /);
      expect(txt(await modelo(c, { nome: "IMP-DUP s", categoria_principal_id: fx.cat }))).toMatch(/^42501 /);
      for (const sig of [SIG_P_NOVA, SIG_M_NOVA]) {
        expect(await acl(c, sig)).toEqual({ a: false, p: false, au: true, s: true });
      }
    });
  });

  it("md5 do texto vivo = o DEPOIS declarado (ou sucessor Fase B / Fechamento / E1); assinaturas antigas nao existem", async () => {
    await withTx(async (c) => {
      expect([MD5.pDepois, IMPORTAR_CAMPOS_MD5.produto, IMPORTAR_CAMPOS_SUCESSOR.produto, IMPORTAR_5B_DEPOIS.produto, IMPORTAR_720_DEPOIS.produto]).toContain(await md5Fn(c, SIG_P_NOVA));
      expect([MD5.mDepois, IMPORTAR_CAMPOS_MD5.modelo, IMPORTAR_CAMPOS_SUCESSOR.modelo, IMPORTAR_5B_DEPOIS.modelo]).toContain(await md5Fn(c, SIG_M_NOVA));
      expect(await md5Fn(c, SIG_P_ANTIGA)).toBeNull();
      expect(await md5Fn(c, SIG_M_ANTIGA)).toBeNull();
    });
  });

  it("(j) round-trip: _down devolve as assinaturas/textos antigos (ACL igual); reaplicar a ida volta ao DEPOIS; ida e idempotente", async () => {
    await withTx(async (c) => {
      await volta5BSePreciso(c); // LIFO: a 997500 (Task 5B) sai antes de tudo
      if ((await md5Fn(c, SIG_P_NOVA)) === IMPORTAR_CAMPOS_SUCESSOR.produto) await baixarSucessoresCamposNaTxn(c);
      if ((await md5Fn(c, SIG_P_NOVA)) === IMPORTAR_CAMPOS_MD5.produto) await aplicarArquivo(c, IMPORTAR_CAMPOS_DOWN); // LIFO: Fase B sai antes
      await aplicarArquivo(c, DOWN);
      expect(await md5Fn(c, SIG_P_ANTIGA)).toBe(MD5.pAntes);
      expect(await md5Fn(c, SIG_M_ANTIGA)).toBe(MD5.mAntes);
      expect(await md5Fn(c, SIG_P_NOVA)).toBeNull();
      expect(await md5Fn(c, SIG_M_NOVA)).toBeNull();
      for (const sig of [SIG_P_ANTIGA, SIG_M_ANTIGA]) expect(await acl(c, sig)).toEqual({ a: false, p: false, au: true, s: true });
      // _down reaplicado (antigas ja vivas) = no-op
      await aplicarArquivo(c, DOWN);
      expect(await md5Fn(c, SIG_P_ANTIGA)).toBe(MD5.pAntes);
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_P_NOVA)).toBe(MD5.pDepois);
      expect(await md5Fn(c, SIG_M_NOVA)).toBe(MD5.mDepois);
      expect(await md5Fn(c, SIG_P_ANTIGA)).toBeNull();
      expect(await md5Fn(c, SIG_M_ANTIGA)).toBeNull();
      for (const sig of [SIG_P_NOVA, SIG_M_NOVA]) expect(await acl(c, sig)).toEqual({ a: false, p: false, au: true, s: true });
      // ida reaplicada (novas ja vivas) = no-op
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_P_NOVA)).toBe(MD5.pDepois);
    });
  });

  it("guarda: texto inesperado de ANTES recusa e nada muda", async () => {
    await withTx(async (c) => {
      await volta5BSePreciso(c); // LIFO: a 997500 (Task 5B) sai antes de tudo
      if ((await md5Fn(c, SIG_P_NOVA)) === IMPORTAR_CAMPOS_SUCESSOR.produto) await baixarSucessoresCamposNaTxn(c);
      if ((await md5Fn(c, SIG_P_NOVA)) === IMPORTAR_CAMPOS_MD5.produto) await aplicarArquivo(c, IMPORTAR_CAMPOS_DOWN);
      await aplicarArquivo(c, DOWN);
      await c.query(`CREATE OR REPLACE FUNCTION public.importar_modelo_linha(_cabecalho jsonb, _grades jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$`);
      await c.query("SAVEPOINT g");
      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/texto inesperado/);
      await c.query("ROLLBACK TO SAVEPOINT g");
      expect(await md5Fn(c, SIG_P_ANTIGA)).toBe(MD5.pAntes);
      expect(await md5Fn(c, SIG_P_NOVA)).toBeNull();
    });
  });
});

// ============================================================================================================================
// Task 2 (BANCO): importar_tecido_linha aceita _criar_novo (artigo novo mesmo com nome+fornecedor iguais).
// Migration 20261218110000_importar_tecido_criar_novo (+ _down). Aviamento e insumo NAO mudam (nome unico no banco).
// ============================================================================================================================
const MIG_T = "supabase/migrations/20261218110000_importar_tecido_criar_novo.sql";
const DOWN_T = "supabase/rollback/20261218110000_importar_tecido_criar_novo_down.sql";
const SIG_T_ANTIGA = "public.importar_tecido_linha(jsonb,jsonb,uuid[],uuid)";
const SIG_T_NOVA = "public.importar_tecido_linha(jsonb,jsonb,uuid[],uuid,boolean)";
const MD5_T = { antes: "399a5bc3449ec1ac6d87ae20f3794d1c", depois: "10e103418822ba9e20aabf70ff7f2c1f" };
const TEC = "SELECT public.importar_tecido_linha($1::jsonb, $2::jsonb, $3::uuid[], $4::uuid, $5::boolean) AS r";
const TEC_ANTIGO = "SELECT public.importar_tecido_linha(_cabecalho => $1::jsonb, _variantes => $2::jsonb, _categoria_ids => $3::uuid[], _artigo_alvo_id => $4::uuid) AS r";

type RTec = { artigo_id: string; acao: string; variantes_novas: number; fotos_completadas: number };
const rt = (r: Res) => {
  if (!r.ok) throw new Error(txt(r));
  return r.rows[0].r as RTec;
};
const tecido = (c: Client, cab: Record<string, unknown>, v: unknown[], alvo: string | null = null, novo = false) =>
  como(c, TEC, [JSON.stringify(cab), JSON.stringify(v), null, alvo, novo]);
const nArtigos = async (c: Client, nome: string) =>
  Number((await um<{ n: string }>(c, "SELECT count(*)::text n FROM public.artigos WHERE tenant_id = $1 AND nome = $2", [T, nome])).n);
const nVars = async (c: Client, artigo: string) =>
  Number((await um<{ n: string }>(c, "SELECT count(*)::text n FROM public.variantes_tecido WHERE artigo_id = $1", [artigo])).n);

describe.skipIf(!ehBancoLocal())("importar duplicatas - Tecido criar novo (Task 2)", () => {
  async function fornecedor(c: Client, tenant: string, nome: string) {
    return semJwt(c, () => id(c, "INSERT INTO public.empresas (tenant_id, nome_fantasia, tipo) VALUES ($1, $2, 'material') RETURNING id", [tenant, nome]));
  }

  it("(a) _criar_novo com nome+fornecedor iguais cria um 2o artigo (acao 'criado'); o 1o fica intacto", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      const emp = await fornecedor(c, T, "IMP-DUP forn");
      const cab = { nome: "IMP-DUP tecido", empresa_id: emp, composicao: "100% algodao" };
      const t1 = rt(await tecido(c, cab, [{ cor_id: fx.cor }]));
      expect(t1.acao).toBe("criado");
      const t2 = rt(await tecido(c, { ...cab, composicao: "100% linho" }, [{ cor_id: fx.cor }], null, true));
      expect(t2.acao).toBe("criado");
      expect(t2.artigo_id).not.toBe(t1.artigo_id);
      expect(await nArtigos(c, "IMP-DUP tecido")).toBe(2);
    });
  });

  it("(b) _criar_novo: cada artigo tem as proprias variantes e o proprio cabecalho", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      const emp = await fornecedor(c, T, "IMP-DUP forn b");
      const cab = { nome: "IMP-DUP tecido b", empresa_id: emp, composicao: "100% algodao" };
      const t1 = rt(await tecido(c, cab, [{ cor_id: fx.cor }]));
      const t2 = rt(await tecido(c, { ...cab, composicao: "100% linho" }, [{ cor_id: fx.cor }], null, true));
      expect(await nVars(c, t1.artigo_id)).toBe(1);
      expect(await nVars(c, t2.artigo_id)).toBe(1);
      const comp = async (a: string) => (await um<{ c: string }>(c, "SELECT composicao c FROM public.artigos WHERE id = $1", [a])).c;
      expect(await comp(t1.artigo_id)).toBe("100% algodao");
      expect(await comp(t2.artigo_id)).toBe("100% linho");
    });
  });

  it("(c) sem _criar_novo casa/complementa como hoje (mesmo nome normalizado+fornecedor = mesmo artigo; variante nova entra; repetir = inalterado)", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      const emp = await fornecedor(c, T, "IMP-DUP forn c");
      const cab = { nome: "IMP-DUP tecido c", empresa_id: emp };
      const t1 = rt(await tecido(c, cab, [{ cor_id: fx.cor }]));
      const cor2 = await semJwt(c, () => id(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'IMP-DUP cor2') RETURNING id", [T]));
      const t2 = rt(await tecido(c, { ...cab, nome: "imp-dup  TECIDO c" }, [{ cor_id: fx.cor }, { cor_id: cor2 }]));
      expect(t2.artigo_id).toBe(t1.artigo_id);
      expect(t2.acao).toBe("complementado");
      expect(t2.variantes_novas).toBe(1);
      const t3 = rt(await tecido(c, cab, [{ cor_id: fx.cor }, { cor_id: cor2 }]));
      expect(t3.artigo_id).toBe(t1.artigo_id);
      expect(t3.acao).toBe("inalterado");
      expect(await nArtigos(c, "IMP-DUP tecido c")).toBe(1);
      const t4 = rt(await tecido(c, cab, [{ cor_id: fx.cor }], null, false)); // criar_novo = false explicito tambem casa
      expect(t4.artigo_id).toBe(t1.artigo_id);
    });
  });

  it("(d) _artigo_alvo_id + _criar_novo = P0001 import_alvo_invalido: tecido, e nada grava", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      const t1 = rt(await tecido(c, { nome: "IMP-DUP tecido d" }, [{ cor_id: fx.cor }]));
      const r = await tecido(c, { nome: "IMP-DUP tecido d novo" }, [{ cor_id: fx.cor }], t1.artigo_id, true);
      expect(r.ok).toBe(false);
      expect(txt(r)).toMatch(/^P0001 import_alvo_invalido: tecido/);
      expect(await nArtigos(c, "IMP-DUP tecido d novo")).toBe(0);
      expect(await nVars(c, t1.artigo_id)).toBe(1);
    });
  });

  it("(e) alvo explicito complementa o ESCOLHIDO (o 2o duplicado), nao o 1o; alvo de OUTRA loja ou inexistente = recusado (mesmo texto, nada grava)", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      const emp = await fornecedor(c, T, "IMP-DUP forn e");
      const cab = { nome: "IMP-DUP tecido e", empresa_id: emp };
      const t1 = rt(await tecido(c, cab, [{ cor_id: fx.cor }]));
      const t2 = rt(await tecido(c, cab, [{ cor_id: fx.cor }], null, true));
      const cor2 = await semJwt(c, () => id(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'IMP-DUP cor e2') RETURNING id", [T]));
      const t3 = rt(await tecido(c, cab, [{ cor_id: fx.cor }, { cor_id: cor2 }], t2.artigo_id));
      expect(t3.artigo_id).toBe(t2.artigo_id);
      expect(t3.acao).toBe("complementado");
      expect(await nVars(c, t2.artigo_id)).toBe(2);
      expect(await nVars(c, t1.artigo_id)).toBe(1);
      // outra loja: o artigo existe, mas nao e da loja do chamador
      const alheio = await semJwt(c, () => id(c, "INSERT INTO public.artigos (tenant_id, nome) VALUES ($1, 'IMP-DUP alheio') RETURNING id", [fx.outra]));
      const ra = await tecido(c, { nome: "IMP-DUP alheio" }, [{ cor_id: fx.cor }], alheio);
      const ri = await tecido(c, { nome: "IMP-DUP alheio" }, [{ cor_id: fx.cor }], "00000000-0000-4000-8000-00000000dead");
      expect(ra.ok).toBe(false);
      expect(ri.ok).toBe(false);
      expect(txt(ra)).toBe(txt(ri)); // sem oraculo: inexistente e de outra loja respondem igual
      expect(txt(ra)).toMatch(/^P0001 Tecido alvo não encontrado na loja\./);
      expect(await nVars(c, alheio)).toBe(0);
    });
  });

  it("(f) formato antigo (3/4 args por nome, como a importacao por planilha e a grade 'Lista tipo Excel' chamam) continua funcionando", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      const t1 = rt(await como(c, TEC_ANTIGO, [JSON.stringify({ nome: "IMP-DUP tecido f" }), JSON.stringify([{ cor_id: fx.cor }]), null, null]));
      expect(t1.acao).toBe("criado");
      const t2 = rt(await como(c, "SELECT public.importar_tecido_linha(_cabecalho => $1::jsonb, _variantes => $2::jsonb, _categoria_ids => $3::uuid[]) AS r",
        [JSON.stringify({ nome: "IMP-DUP tecido f" }), JSON.stringify([{ cor_id: fx.cor }]), null]));
      expect(t2.artigo_id).toBe(t1.artigo_id);
      expect(t2.acao).toBe("inalterado");
      expect(await nArtigos(c, "IMP-DUP tecido f")).toBe(1);
    });
  });

  it("(g) ACL (sem anon/PUBLIC; authenticated e service_role com) e md5 do texto vivo = o DEPOIS; assinatura antiga nao existe", async () => {
    await withTx(async (c) => {
      expect(await acl(c, SIG_T_NOVA)).toEqual({ a: false, p: false, au: true, s: true });
      expect(await md5Fn(c, SIG_T_NOVA)).toBe(MD5_T.depois);
      expect(await md5Fn(c, SIG_T_ANTIGA)).toBeNull();
    });
  });

  it("(h) round-trip: _down devolve a assinatura/texto antigos (ACL igual); reaplicar a ida volta ao DEPOIS; ambos idempotentes", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, DOWN_T);
      expect(await md5Fn(c, SIG_T_ANTIGA)).toBe(MD5_T.antes);
      expect(await md5Fn(c, SIG_T_NOVA)).toBeNull();
      expect(await acl(c, SIG_T_ANTIGA)).toEqual({ a: false, p: false, au: true, s: true });
      await aplicarArquivo(c, DOWN_T); // antiga ja viva = no-op
      expect(await md5Fn(c, SIG_T_ANTIGA)).toBe(MD5_T.antes);
      await aplicarArquivo(c, MIG_T);
      expect(await md5Fn(c, SIG_T_NOVA)).toBe(MD5_T.depois);
      expect(await md5Fn(c, SIG_T_ANTIGA)).toBeNull();
      expect(await acl(c, SIG_T_NOVA)).toEqual({ a: false, p: false, au: true, s: true });
      await aplicarArquivo(c, MIG_T); // nova ja viva = no-op
      expect(await md5Fn(c, SIG_T_NOVA)).toBe(MD5_T.depois);
    });
  });

  it("(i) guarda: texto inesperado de ANTES recusa e nada muda", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, DOWN_T);
      await c.query(`CREATE OR REPLACE FUNCTION public.importar_tecido_linha(_cabecalho jsonb, _variantes jsonb, _categoria_ids uuid[], _artigo_alvo_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$`);
      await c.query("SAVEPOINT g");
      await expect(aplicarArquivo(c, MIG_T)).rejects.toThrow(/texto inesperado/);
      await c.query("ROLLBACK TO SAVEPOINT g");
      expect(await md5Fn(c, SIG_T_NOVA)).toBeNull();
    });
  });
});

// ============================================================================================================================
// Task 7 (PONTA A PONTA, Review Focus 2/3): REIMPORTAR a mesma planilha ja importada - o front manda `_alvo_id` do item que a
// identificacao achou; nada duplica, nada que a planilha deixou vazio e apagado, e a trava da Integracao vale na importacao.
// Cada caso abaixo repete o que a tela faz (1a passada cria; 2a passada, com a MESMA planilha, complementa pelo alvo).
// Casos ja cobertos nas Tasks 1-2 (nao repetidos): alvo explicito grava no item certo entre 2 de mesmo nome (produto (a), tecido (e)),
// alvo de outra loja/tipo (b)/(c)/(h3)/(e), criar novo (d)/(h4)/(a-tecido), complementar nunca troca o nome (k)/(h5).
// ============================================================================================================================
describe.skipIf(!ehBancoLocal())("importar duplicatas - reimportar a mesma planilha (Task 7, ponta a ponta)", () => {
  const nProd = async (c: Client, tipo: string, nome: string) =>
    Number((await um<{ n: string }>(c, `SELECT count(*)::text n FROM public.${tabela(tipo)} WHERE tenant_id = $1 AND nome = $2`, [T, nome])).n);
  const nCards = async (c: Client, nome: string) =>
    Number((await um<{ n: string }>(c, "SELECT count(*)::text n FROM public.modelos WHERE tenant_id = $1 AND nome = $2", [T, nome])).n);
  const nVarProd = async (c: Client, tipo: string, pid: string) =>
    Number(
      (
        await um<{ n: string }>(
          c,
          `SELECT count(*)::text n FROM public.${tipo === "revenda" ? "produto_acabado_variantes" : "produto_importado_variantes"} WHERE ${tipo === "revenda" ? "produto_acabado_id" : "produto_importado_id"} = $1`,
          [pid],
        )
      ).n,
    );
  const tamCard = async (c: Client, m: string) => (await um<{ t: string | null }>(c, "SELECT tamanho_tipo t FROM public.modelos WHERE id = $1", [m])).t;
  const tornaIntegravel = (c: Client, modelo_id: string, campos: string[]) =>
    semJwt(c, () =>
      c.query("INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado, campos) VALUES ($1, $2, 'integravel', $3::text[])", [T, modelo_id, campos]),
    );

  for (const tipo of ["revenda", "importado"] as const) {
    it(`produto ${tipo}: a 2a passada da MESMA planilha (pelo alvo) = 'inalterado', nada duplica; celulas vazias/ausentes preservam NCM, 'Tamanho em' e Keywords`, async () => {
      await withTx(async (c) => {
        const fx = await prepara(c);
        const cab = cabP(fx, { nome: "IMP-DUP reimport", ncm: "62044300", tamanho_tipo: "numero", keywords: "vestido, verao", subcolecao: "VERAO" });
        const v = vars(fx);
        const a = r0(await produto(c, cab, tipo, null, false, v));
        expect(a.acao).toBe("criado");
        const snap = async () => ({
          card: await card(c, a.modelo_id),
          nv: await nVarProd(c, tipo, a.produto_id!),
          np: await nProd(c, tipo, "IMP-DUP reimport"),
          nc: await nCards(c, "IMP-DUP reimport"),
        });
        const s0 = await snap();
        expect(s0).toMatchObject({ nv: 1, np: 1, nc: 1 });
        expect(s0.card.keywords).toBe("vestido, verao");
        // 2a passada, planilha IDENTICA, mandando o alvo que a tela identificou
        const b = r0(await produto(c, cab, tipo, a.produto_id!, false, v));
        expect(b).toMatchObject({ produto_id: a.produto_id, modelo_id: a.modelo_id, acao: "inalterado" });
        expect(b.variantes_novas ?? 0).toBe(0);
        expect(await snap()).toEqual(s0); // inclusive o rev do card: nenhuma escrita a toa
        // 3a passada: a planilha foi reeditada e as celulas opcionais ficaram VAZIAS (ncm, Tamanho em, Keywords) - nada some
        const vazio = cabP(fx, { nome: "IMP-DUP reimport", ncm: "", tamanho_tipo: "", keywords: "", subcolecao: "VERAO" });
        const d = r0(await produto(c, vazio, tipo, a.produto_id!, false, v));
        expect(d.produto_id).toBe(a.produto_id);
        const s2 = await snap();
        expect(s2.card.ncm).toBe("62044300");
        expect(s2.card.keywords).toBe("vestido, verao");
        expect(await tamCard(c, a.modelo_id)).toBe("numero");
        expect(s2).toMatchObject({ nv: 1, np: 1, nc: 1 });
        // sem alvo (so por nome, como a tela antiga) tambem nao duplica
        const e = r0(await produto(c, cab, tipo, null, false, v));
        expect(e.produto_id).toBe(a.produto_id);
        expect(await nProd(c, tipo, "IMP-DUP reimport")).toBe(1);
        // Keywords nova na planilha reeditada = grava
        r0(await produto(c, cabP(fx, { nome: "IMP-DUP reimport", keywords: "saia" }), tipo, a.produto_id!, false, v));
        expect((await card(c, a.modelo_id)).keywords).toBe("saia");
      });
    });
  }

  it("modelo: reimportar a MESMA planilha (pelo alvo = 'complementado' sem escrever; so pelo nome = 'inalterado'), 1 card so; vazios preservam Keywords/Subcolecao; keywords nova grava", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      const cab = { nome: "IMP-DUP modelo reimport", categoria_principal_id: fx.cat, keywords: "kw-a", subcolecao: "INVERNO" };
      const a = r0(await modelo(c, cab));
      expect(a.acao).toBe("criado");
      const s0 = await card(c, a.modelo_id);
      expect(s0).toMatchObject({ keywords: "kw-a", subcolecao: "INVERNO" });
      const b = r0(await modelo(c, cab, [], a.modelo_id));
      expect(b).toMatchObject({ modelo_id: a.modelo_id, acao: "complementado" }); // com alvo o Modelo sempre complementa...
      expect(await card(c, a.modelo_id)).toEqual(s0); // ...mas sem mudanca real nao grava (rev igual)
      const d = r0(await modelo(c, { nome: "IMP-DUP modelo reimport", categoria_principal_id: fx.cat, subcolecao: "", keywords: "  " }, [], a.modelo_id));
      expect(d.modelo_id).toBe(a.modelo_id);
      expect(await card(c, a.modelo_id)).toMatchObject({ keywords: "kw-a", subcolecao: "INVERNO" }); // o Modelo nao tem NCM/Tamanho em na planilha
      const e = r0(await modelo(c, cab)); // so por nome (planilha antiga)
      expect(e).toMatchObject({ modelo_id: a.modelo_id, acao: "inalterado" });
      expect(await nCards(c, "IMP-DUP modelo reimport")).toBe(1);
      r0(await modelo(c, { nome: "IMP-DUP modelo reimport", keywords: "kw-b" }, [], a.modelo_id));
      expect((await card(c, a.modelo_id)).keywords).toBe("kw-b");
    });
  });

  it("tecido: reimportar a MESMA planilha (pelo alvo e so pelo nome+fornecedor) = 'inalterado', 1 artigo, variantes iguais; 'criar novo' nao desvia a reimportacao seguinte", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      const emp = await semJwt(c, () => id(c, "INSERT INTO public.empresas (tenant_id, nome_fantasia, tipo) VALUES ($1, 'IMP-DUP forn reimport', 'material') RETURNING id", [T]));
      const cab = { nome: "IMP-DUP tecido reimport", empresa_id: emp, composicao: "100% algodao" };
      const cor2 = await semJwt(c, () => id(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'IMP-DUP cor reimport 2') RETURNING id", [T]));
      const v = [{ cor_id: fx.cor }, { cor_id: cor2 }];
      const a = rt(await tecido(c, cab, v));
      expect(a.acao).toBe("criado");
      expect(await nVars(c, a.artigo_id)).toBe(2);
      const b = rt(await tecido(c, cab, v, a.artigo_id));
      expect(b).toMatchObject({ artigo_id: a.artigo_id, acao: "inalterado", variantes_novas: 0 });
      const e = rt(await tecido(c, cab, v)); // so por nome+fornecedor
      expect(e).toMatchObject({ artigo_id: a.artigo_id, acao: "inalterado" });
      const n = rt(await tecido(c, cab, v, null, true));
      expect(n.artigo_id).not.toBe(a.artigo_id);
      const b2 = rt(await tecido(c, cab, v, n.artigo_id));
      expect(b2).toMatchObject({ artigo_id: n.artigo_id, acao: "inalterado" });
      expect(await nArtigos(c, "IMP-DUP tecido reimport")).toBe(2);
      expect(await nVars(c, a.artigo_id)).toBe(2);
      expect(await nVars(c, n.artigo_id)).toBe(2);
    });
  });

  it("trava da Integracao vale na importacao: produto/modelo integravel com Keywords/NCM marcados recusa o complemento que MUDA o campo (42501 integracao_travado); igual ou vazio passa", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      for (const tipo of ["revenda", "importado"] as const) {
        const cab = cabP(fx, { nome: `IMP-DUP travado ${tipo}`, ncm: "62044300", keywords: "kw-travada" });
        const a = r0(await produto(c, cab, tipo));
        await tornaIntegravel(c, a.modelo_id, ["keywords", "ncm"]);
        expect(txt(await produto(c, cab, tipo, a.produto_id!))).toBe("PASSOU"); // mesma planilha
        const k = await produto(c, { ...cab, keywords: "outra" }, tipo, a.produto_id!);
        expect(txt(k)).toMatch(/^42501 integracao_travado: keywords/);
        expect((await card(c, a.modelo_id)).keywords).toBe("kw-travada");
        const n = await produto(c, { ...cab, ncm: "61044300" }, tipo, a.produto_id!);
        expect(txt(n)).toMatch(/^42501 integracao_travado: ncm/);
        expect((await card(c, a.modelo_id)).ncm).toBe("62044300");
        expect(txt(await produto(c, { ...cab, keywords: "", ncm: "" }, tipo, a.produto_id!))).toBe("PASSOU"); // vazio nao e mudanca
      }
      const m = r0(await modelo(c, { nome: "IMP-DUP modelo travado", categoria_principal_id: fx.cat, keywords: "kw-m" }));
      await tornaIntegravel(c, m.modelo_id, ["keywords"]);
      expect(txt(await modelo(c, { nome: "IMP-DUP modelo travado", keywords: "kw-m" }, [], m.modelo_id))).toBe("PASSOU");
      expect(txt(await modelo(c, { nome: "IMP-DUP modelo travado", keywords: "mudou" }, [], m.modelo_id))).toMatch(/^42501 integracao_travado: keywords/);
      expect((await card(c, m.modelo_id)).keywords).toBe("kw-m");
    });
  });
});
