// Importar dados - Fase B, Task 0 (BANCO): importar_produto_linha / importar_modelo_linha passam a GRAVAR os campos de catalogo
// (preco anterior, peso/dimensoes, titulo da pagina, descricao; NCM tambem no modelo) e, no COMPRADO, preco de venda/atacado como
// preco FIXO do produto. Migration 20261219100000_importar_campos_produto_modelo (+ _down).
// Roda SO na copia local (txn revertida), chamando as RPCs como o PAPEL `authenticated` com JWT de usuario COMUM criado na txn.
// Pre-requisito: a ida aplicada na copia (psql -v ON_ERROR_STOP=1 -f); o teste de round-trip reaplica dentro da txn.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, um, semJwt, ehBancoLocal, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import {
  IMPORTAR_CAMPOS_DOWN,
  IMPORTAR_CAMPOS_MD5,
  IMPORTAR_CAMPOS_SUCESSOR,
  IMPORTAR_5B_DEPOIS,
  baixarSucessoresCamposNaTxn,
  IMPORTAR_720_DEPOIS,
  volta5BSePreciso,
} from "./importar-alvo-helpers";

const T = TENANT_TESTE;
const MIG = "supabase/migrations/20261219100000_importar_campos_produto_modelo.sql";
const SIG_P = "public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)";
const SIG_M = "public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)";
const ANTES = { p: "f5191b6d75758dd93bd6b2aa5e27ccb0", m: "c49bef6bcbdd2135fb8490be4ca68f34" };

const U_PRECO = "b1e00000-0000-4000-8000-0000000000c1"; // Importar + preco de venda/atacado
const U_SEM_PRECO = "b1e00000-0000-4000-8000-0000000000c2"; // so Importar
const U_SO_VAREJO = "b1e00000-0000-4000-8000-0000000000c3"; // Importar + preco de venda (sem atacado)
const P_VAREJO = "criacao_planejamento:preco_venda";
const P_ATAC = "criacao_planejamento:preco_atacado";

type Res = { ok: true; rows: any[] } | { ok: false; code: string; msg: string };
async function como(c: Client, sql: string, params: any[] = []): Promise<Res> {
  await c.query("SAVEPOINT imp_cmp");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT imp_cmp");
    return { ok: true, rows: r.rows };
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT imp_cmp");
    await c.query("RELEASE SAVEPOINT imp_cmp");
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
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'IMP-CMP', 'user')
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

type Fx = { grupo: string; cat: string; cor: string };
async function prepara(c: Client): Promise<Fx> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  const fx = await semJwt(c, async () => {
    const grupo = await id(c, "INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, 'IMP-CMP grupo') RETURNING id", [T]);
    const cat = await id(c, "INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, 'IMP-CMP cat') RETURNING id", [T]);
    const cor = await id(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'IMP-CMP cor') RETURNING id", [T]);
    await c.query(
      `UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{"criacao":true,"produto_acabado":true,"produto_importado":true}'::jsonb WHERE tenant_id = $1`,
      [T],
    );
    return { grupo, cat, cor };
  });
  await usuario(c, U_PRECO, ["importar", P_VAREJO, P_ATAC]);
  await usuario(c, U_SEM_PRECO, ["importar"]);
  await usuario(c, U_SO_VAREJO, ["importar", P_VAREJO]);
  await jwt(c, U_PRECO);
  return fx;
}

const PROD = "SELECT public.importar_produto_linha($1::jsonb, $2::jsonb, $3::text, $4::uuid, $5::boolean) AS r";
const MOD = "SELECT public.importar_modelo_linha($1::jsonb, $2::jsonb, $3::uuid, $4::boolean) AS r";
const cabP = (fx: Fx, extra: Record<string, unknown> = {}) => ({ nome: "IMP-CMP produto", grupo_id: fx.grupo, categoria_id: fx.cat, ...extra });
const produto = (c: Client, cab: Record<string, unknown>, tipo: "revenda" | "importado", alvo: string | null = null) =>
  como(c, PROD, [JSON.stringify(cab), JSON.stringify([]), tipo, alvo, false]);
const modelo = (c: Client, cab: Record<string, unknown>, alvo: string | null = null) =>
  como(c, MOD, [JSON.stringify(cab), JSON.stringify([]), alvo, false]);
const r0 = (r: Res) => {
  if (!r.ok) throw new Error(txt(r));
  return r.rows[0].r as { produto_id?: string; modelo_id: string; acao: string };
};
const tabela = (tipo: string) => (tipo === "revenda" ? "produtos_acabados" : "produtos_importados");
type Card = {
  preco_venda: string | null; preco_atacado: string | null; preco_anterior: string | null; peso_kg: string | null; comprimento_cm: string | null;
  largura_cm: string | null; altura_cm: string | null; titulo_pagina: string | null; descricao_produto: string | null; ncm: string | null; nome: string; rev: number;
};
const card = (c: Client, m: string) =>
  um<Card>(
    c,
    `SELECT preco_venda::float8::text preco_venda, preco_atacado::float8::text preco_atacado, preco_anterior::float8::text preco_anterior, peso_kg::float8::text peso_kg,
            comprimento_cm::float8::text comprimento_cm, largura_cm::float8::text largura_cm, altura_cm::float8::text altura_cm,
            titulo_pagina, descricao_produto, ncm, nome, rev FROM public.modelos WHERE id = $1`,
    [m],
  );
const fixos = (c: Client, tipo: string, pid: string) =>
  um<{ v: string | null; a: string | null; mv: string | null }>(
    c, `SELECT preco_varejo_fixo::float8::text v, preco_atacado_fixo::float8::text a, markup_varejo::float8::text mv FROM public.${tabela(tipo)} WHERE id = $1`, [pid]);
const md5Fn = async (c: Client, sig: string) => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const acl = async (c: Client, sig: string) =>
  um<{ a: boolean; p: boolean; au: boolean; s: boolean }>(
    c, `SELECT has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') a, has_function_privilege('public', to_regprocedure($1), 'EXECUTE') p,
               has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') au, has_function_privilege('service_role', to_regprocedure($1), 'EXECUTE') s`, [sig]);
const tornaIntegravel = (c: Client, modelo_id: string, campos: string[]) =>
  semJwt(c, () =>
    c.query("INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado, campos) VALUES ($1, $2, 'integravel', $3::text[])", [T, modelo_id, campos]),
  );

const CAMPOS = {
  preco_anterior: "199.9", comprimento_cm: "30", largura_cm: "20", altura_cm: "10",
  titulo_pagina: "Vestido Teste | Loja", descricao_produto: "Descricao longa do vestido", ncm: "62044300",
};

describe.skipIf(!ehBancoLocal())("importar campos ampliados - Fase B (Task 0)", () => {
  describe("modelo interno", () => {
    it("criar grava os campos novos; complementar grava preco anterior/peso/dimensoes/titulo/descricao/NCM; vazio/ausente NAO apaga; nome nao muda", async () => {
      await withTx(async (c) => {
        const fx = await prepara(c);
        const criado = r0(await modelo(c, { nome: "IMP-CMP modelo", categoria_principal_id: fx.cat, peso_kg: "0.45", ...CAMPOS }));
        expect(criado.acao).toBe("criado");
        expect(await card(c, criado.modelo_id)).toMatchObject({
          preco_anterior: "199.9", peso_kg: "0.45", comprimento_cm: "30", largura_cm: "20", altura_cm: "10",
          titulo_pagina: "Vestido Teste | Loja", descricao_produto: "Descricao longa do vestido", ncm: "62044300",
        });
        // complementar: valores novos
        const comp = r0(await modelo(c, {
          nome: "NOME DA PLANILHA", preco_anterior: "249.5", peso_kg: "0.6", comprimento_cm: "35", largura_cm: "25", altura_cm: "12",
          titulo_pagina: "Outro titulo", descricao_produto: "Outra descricao", ncm: "61044300",
        }, criado.modelo_id));
        expect(comp.acao).toBe("complementado");
        expect(await card(c, criado.modelo_id)).toMatchObject({
          nome: "IMP-CMP modelo", preco_anterior: "249.5", peso_kg: "0.6", comprimento_cm: "35", largura_cm: "25", altura_cm: "12",
          titulo_pagina: "Outro titulo", descricao_produto: "Outra descricao", ncm: "61044300",
        });
        // vazio / so espacos / ausente = mantem
        const antes = await card(c, criado.modelo_id);
        r0(await modelo(c, {
          nome: "x", preco_anterior: "", peso_kg: "  ", comprimento_cm: "", largura_cm: "", altura_cm: "", titulo_pagina: "", descricao_produto: "   ", ncm: "",
        }, criado.modelo_id));
        r0(await modelo(c, { nome: "x" }, criado.modelo_id));
        expect(await card(c, criado.modelo_id)).toEqual(antes);
      });
    });

    it("formato do 45o (sem as chaves novas) segue funcionando: cria, complementa e nao toca nos campos novos", async () => {
      await withTx(async (c) => {
        const fx = await prepara(c);
        const a = r0(await modelo(c, { nome: "IMP-CMP legado", categoria_principal_id: fx.cat, preco_venda: "99.9", subcolecao: "VERAO" }));
        expect(a.acao).toBe("criado");
        const b = r0(await modelo(c, { nome: "IMP-CMP legado", subcolecao: "INVERNO", preco_atacado: "50" }, a.modelo_id));
        expect(b.acao).toBe("complementado");
        expect(await card(c, a.modelo_id)).toMatchObject({ preco_venda: "99.9", preco_atacado: "50", preco_anterior: null, titulo_pagina: null, peso_kg: null, ncm: null });
      });
    });

    it("sem a permissao de preco: complementar com preco_venda ou preco_anterior = 42501 e nada grava; dimensoes/titulo passam", async () => {
      await withTx(async (c) => {
        const fx = await prepara(c);
        const a = r0(await modelo(c, { nome: "IMP-CMP sem preco", categoria_principal_id: fx.cat, preco_venda: "10" }));
        const snap = await card(c, a.modelo_id);
        await jwt(c, U_SEM_PRECO);
        expect(txt(await modelo(c, { nome: "x", preco_venda: "20" }, a.modelo_id))).toMatch(/^42501 /);
        expect(txt(await modelo(c, { nome: "x", preco_anterior: "30" }, a.modelo_id))).toMatch(/^42501 preco_anterior_sem_permissao/);
        expect(await card(c, a.modelo_id)).toEqual(snap);
        expect(txt(await modelo(c, { nome: "x", comprimento_cm: "40", titulo_pagina: "T", descricao_produto: "D", peso_kg: "1" }, a.modelo_id))).toBe("PASSOU");
        expect(await card(c, a.modelo_id)).toMatchObject({ comprimento_cm: "40", titulo_pagina: "T", descricao_produto: "D", peso_kg: "1", preco_venda: "10" });
      });
    });

    it("dimensao negativa = CHECK (23514) e nada grava", async () => {
      await withTx(async (c) => {
        const fx = await prepara(c);
        const a = r0(await modelo(c, { nome: "IMP-CMP check", categoria_principal_id: fx.cat }));
        const r = await modelo(c, { nome: "x", comprimento_cm: "-1" }, a.modelo_id);
        expect(r.ok ? "PASSOU" : r.code).toBe("23514");
        expect((await card(c, a.modelo_id)).comprimento_cm).toBeNull();
      });
    });

    it("trava da Integracao: campo marcado (titulo, peso, preco anterior...) = 42501 integracao_travado; mesmo valor/vazio passa", async () => {
      await withTx(async (c) => {
        const fx = await prepara(c);
        const cab = { nome: "IMP-CMP trava m", categoria_principal_id: fx.cat, peso_kg: "0.5", ...CAMPOS };
        const a = r0(await modelo(c, cab));
        await tornaIntegravel(c, a.modelo_id, ["titulo", "peso", "preco_anterior", "comprimento", "descricao"]);
        expect(txt(await modelo(c, cab, a.modelo_id))).toBe("PASSOU"); // mesma planilha
        expect(txt(await modelo(c, { ...cab, titulo_pagina: "mudou" }, a.modelo_id))).toMatch(/^42501 integracao_travado: titulo/);
        expect(txt(await modelo(c, { ...cab, peso_kg: "0.9" }, a.modelo_id))).toMatch(/^42501 integracao_travado: peso/);
        expect(txt(await modelo(c, { ...cab, preco_anterior: "1" }, a.modelo_id))).toMatch(/^42501 integracao_travado: preco_anterior/);
        expect(txt(await modelo(c, { nome: "x", titulo_pagina: "", peso_kg: "", descricao_produto: "" }, a.modelo_id))).toBe("PASSOU"); // vazio nao e mudanca
        expect((await card(c, a.modelo_id)).titulo_pagina).toBe("Vestido Teste | Loja");
      });
    });
  });

  for (const tipo of ["revenda", "importado"] as const) {
    describe(`produto ${tipo}`, () => {
      it("grava no CARD espelho preco anterior/dimensoes/titulo/descricao/NCM (criar e complementar); vazio nao apaga; acao 'complementado' quando so isso muda", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          const a = r0(await produto(c, cabP(fx, { ...CAMPOS, modelo_peso_kg: "0.45" }), tipo));
          expect(a.acao).toBe("criado");
          expect(await card(c, a.modelo_id)).toMatchObject({
            preco_anterior: "199.9", peso_kg: "0.45", comprimento_cm: "30", largura_cm: "20", altura_cm: "10",
            titulo_pagina: "Vestido Teste | Loja", descricao_produto: "Descricao longa do vestido", ncm: "62044300",
          });
          // mesma planilha = inalterado (nada escrito, rev do card igual)
          const snap = await card(c, a.modelo_id);
          const igual = r0(await produto(c, cabP(fx, { ...CAMPOS, modelo_peso_kg: "0.45" }), tipo, a.produto_id!));
          expect(igual.acao).toBe("inalterado");
          expect(await card(c, a.modelo_id)).toEqual(snap);
          // so os campos do card mudam -> 'complementado'
          const mudou = r0(await produto(c, cabP(fx, { titulo_pagina: "Novo titulo", altura_cm: "11", preco_anterior: "210" }), tipo, a.produto_id!));
          expect(mudou.acao).toBe("complementado");
          expect(await card(c, a.modelo_id)).toMatchObject({ titulo_pagina: "Novo titulo", altura_cm: "11", preco_anterior: "210", comprimento_cm: "30", nome: "IMP-CMP produto" });
          // vazio nao apaga
          const antes = await card(c, a.modelo_id);
          r0(await produto(c, cabP(fx, { preco_anterior: "", modelo_peso_kg: "", comprimento_cm: "", largura_cm: "", altura_cm: "", titulo_pagina: "", descricao_produto: " ", ncm: "" }), tipo, a.produto_id!));
          expect(await card(c, a.modelo_id)).toEqual(antes);
        });
      });

      it("preco de venda/atacado do COMPRADO vira preco FIXO no produto e o recompute grava o card; vazio/0 nao zera nem toca; igual ao do card = nao mexe", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          const a = r0(await produto(c, cabP(fx, { preco_varejo: "129.9", preco_atacado: "79.9" }), tipo));
          expect(a.acao).toBe("criado");
          expect(await fixos(c, tipo, a.produto_id!)).toMatchObject({ v: "129.9", a: "79.9" });
          expect(await card(c, a.modelo_id)).toMatchObject({ preco_venda: "129.9", preco_atacado: "79.9" });
          // vazio / 0 / ausente = nao mexe (nao zera o fixo)
          for (const cab of [{ preco_varejo: "", preco_atacado: "" }, { preco_varejo: "0", preco_atacado: "0" }, {}]) {
            r0(await produto(c, cabP(fx, cab), tipo, a.produto_id!));
            expect(await fixos(c, tipo, a.produto_id!)).toMatchObject({ v: "129.9", a: "79.9" });
          }
          // so o varejo muda; o atacado nao e tocado
          const b = r0(await produto(c, cabP(fx, { preco_varejo: "149.9", preco_atacado: "79.9" }), tipo, a.produto_id!));
          expect(b.acao).toBe("complementado");
          expect(await fixos(c, tipo, a.produto_id!)).toMatchObject({ v: "149.9", a: "79.9" });
          expect(await card(c, a.modelo_id)).toMatchObject({ preco_venda: "149.9", preco_atacado: "79.9" });
          // mesma planilha: nada e escrito (card nao sobe de rev), acao inalterado
          const snap = await card(c, a.modelo_id);
          const c2 = r0(await produto(c, cabP(fx, { preco_varejo: "149.9", preco_atacado: "79.9" }), tipo, a.produto_id!));
          expect(c2.acao).toBe("inalterado");
          expect(await card(c, a.modelo_id)).toEqual(snap);
        });
      });

      it("sem permissao de preco = 42501 sem_permissao_pagina (por canal) e nada grava; so varejo pode so varejo", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          const a = r0(await produto(c, cabP(fx, { preco_varejo: "100", preco_atacado: "60" }), tipo));
          const snap = { f: await fixos(c, tipo, a.produto_id!), card: await card(c, a.modelo_id) };
          await jwt(c, U_SEM_PRECO);
          expect(txt(await produto(c, cabP(fx, { preco_varejo: "110" }), tipo, a.produto_id!))).toMatch(/^42501 sem_permissao_pagina: criacao_planejamento:preco_venda/);
          expect(txt(await produto(c, cabP(fx, { preco_atacado: "70" }), tipo, a.produto_id!))).toMatch(/^42501 sem_permissao_pagina: criacao_planejamento:preco_atacado/);
          // preco anterior: gate S5 do card
          expect(txt(await produto(c, cabP(fx, { preco_anterior: "5" }), tipo, a.produto_id!))).toMatch(/^42501 preco_anterior_sem_permissao/);
          expect({ f: await fixos(c, tipo, a.produto_id!), card: await card(c, a.modelo_id) }).toEqual(snap);
          // sem preco na planilha = passa (nao exige permissao de preco), campos de catalogo passam
          expect(txt(await produto(c, cabP(fx, { titulo_pagina: "T sem preco", altura_cm: "9" }), tipo, a.produto_id!))).toBe("PASSOU");
          // so varejo: varejo ok, atacado 42501
          await jwt(c, U_SO_VAREJO);
          expect(txt(await produto(c, cabP(fx, { preco_varejo: "111" }), tipo, a.produto_id!))).toBe("PASSOU");
          expect(txt(await produto(c, cabP(fx, { preco_varejo: "112", preco_atacado: "71" }), tipo, a.produto_id!))).toMatch(/^42501 sem_permissao_pagina: criacao_planejamento:preco_atacado/);
          expect(await fixos(c, tipo, a.produto_id!)).toMatchObject({ v: "111", a: "60" });
        });
      });

      it("produto integravel com campo marcado: mudar titulo/descricao/preco = 42501 integracao_travado e a linha toda desfaz; igual/vazio passa", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          const cab = cabP(fx, { ...CAMPOS, preco_varejo: "100" });
          const a = r0(await produto(c, cab, tipo));
          await tornaIntegravel(c, a.modelo_id, ["titulo", "preco_anterior", "descricao", "preco_venda", "altura"]);
          expect(txt(await produto(c, cab, tipo, a.produto_id!))).toBe("PASSOU"); // mesma planilha
          const t = await produto(c, { ...cab, titulo_pagina: "mudou" }, tipo, a.produto_id!);
          expect(txt(t)).toMatch(/^42501 integracao_travado: titulo/);
          expect(txt(await produto(c, { ...cab, altura_cm: "99" }, tipo, a.produto_id!))).toMatch(/^42501 integracao_travado: altura/);
          const p = await produto(c, { ...cab, preco_varejo: "123" }, tipo, a.produto_id!);
          expect(txt(p)).toMatch(/^42501 integracao_travado: preco_venda/);
          expect((await fixos(c, tipo, a.produto_id!)).v).toBe("100"); // a recusa desfez o UPDATE do fixo
          expect(txt(await produto(c, { ...cab, titulo_pagina: "", descricao_produto: "", preco_anterior: "" }, tipo, a.produto_id!))).toBe("PASSOU");
          expect((await card(c, a.modelo_id)).titulo_pagina).toBe("Vestido Teste | Loja");
        });
      });

      it("chamada SEM as chaves novas (formato do 45o) segue funcionando", async () => {
        await withTx(async (c) => {
          const fx = await prepara(c);
          const a = r0(await produto(c, cabP(fx, { subcolecao: "VERAO", ncm: "62044300", keywords: "a, b" }), tipo));
          expect(a.acao).toBe("criado");
          const b = r0(await produto(c, cabP(fx, { subcolecao: "INVERNO" }), tipo, a.produto_id!));
          expect(b.acao).toBe("inalterado"); // como no 45o: so variantes novas contam (subcolecao e coluna do produto, nao do card)
          expect((await um<{ s: string }>(c, `SELECT subcolecao s FROM public.${tabela(tipo)} WHERE id = $1`, [a.produto_id])).s).toBe("INVERNO");
          expect(await card(c, a.modelo_id)).toMatchObject({ ncm: "62044300", preco_anterior: null, titulo_pagina: null, peso_kg: null });
          expect(await fixos(c, tipo, a.produto_id!)).toMatchObject({ v: null, a: null });
        });
      });
    });
  }

  it("importado: `peso_kg` do cabecalho segue sendo o peso do PRODUTO (logistica); o peso do card vem em `modelo_peso_kg`", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      const a = r0(await produto(c, cabP(fx, { peso_kg: "2.5", modelo_peso_kg: "0.7" }), "importado"));
      expect((await um<{ p: string }>(c, "SELECT peso_kg::float8::text p FROM public.produtos_importados WHERE id = $1", [a.produto_id])).p).toBe("2.5");
      expect((await card(c, a.modelo_id)).peso_kg).toBe("0.7");
      const b = r0(await produto(c, cabP(fx, { peso_kg: "3" }), "importado", a.produto_id!));
      // Fechamento (20261221170000): peso_kg do importado e entrada de custo -> recomputa preco do card (acao 'complementado'), mas nao altera modelos.peso_kg.
      expect(["inalterado", "complementado"]).toContain(b.acao);
      expect((await um<{ p: string }>(c, "SELECT peso_kg::float8::text p FROM public.produtos_importados WHERE id = $1", [a.produto_id])).p).toBe("3");
      expect((await card(c, a.modelo_id)).peso_kg).toBe("0.7");
    });
  });

  it("md5/ACL: texto vivo = DEPOIS declarado (ou sucessor Fechamento/E1); guarda LIFO recusa sobre sucessor; round-trip _down e ida idempotente", async () => {
    await withTx(async (c) => {
      // o texto vivo e um dos conhecidos: o DEPOIS desta Fase B, o sucessor Fechamento/E1 ou o da 997500 (Task 5B, por cima de tudo); a 997500 sai PRIMEIRO (LIFO) e o teste segue como antes
      expect([IMPORTAR_CAMPOS_MD5.produto, IMPORTAR_CAMPOS_SUCESSOR.produto, IMPORTAR_5B_DEPOIS.produto, IMPORTAR_720_DEPOIS.produto]).toContain(await md5Fn(c, SIG_P));
      expect([IMPORTAR_CAMPOS_MD5.modelo, IMPORTAR_CAMPOS_SUCESSOR.modelo, IMPORTAR_5B_DEPOIS.modelo]).toContain(await md5Fn(c, SIG_M));
      await volta5BSePreciso(c);
      const mP = await md5Fn(c, SIG_P);
      const mM = await md5Fn(c, SIG_M);
      expect([IMPORTAR_CAMPOS_MD5.produto, IMPORTAR_CAMPOS_SUCESSOR.produto]).toContain(mP);
      expect([IMPORTAR_CAMPOS_MD5.modelo, IMPORTAR_CAMPOS_SUCESSOR.modelo]).toContain(mM);
      for (const sig of [SIG_P, SIG_M]) expect(await acl(c, sig)).toEqual({ a: false, p: false, au: true, s: true });
      if (mP === IMPORTAR_CAMPOS_SUCESSOR.produto || mM === IMPORTAR_CAMPOS_SUCESSOR.modelo) {
        // LIFO: _down da 20261219100000 recusa quando Fechamento/E1 estao por cima
        await c.query("SAVEPOINT lifo");
        await expect(aplicarArquivo(c, IMPORTAR_CAMPOS_DOWN)).rejects.toThrow(/texto inesperado/);
        await c.query("ROLLBACK TO SAVEPOINT lifo");
        await baixarSucessoresCamposNaTxn(c);
      }
      await aplicarArquivo(c, IMPORTAR_CAMPOS_DOWN);
      expect(await md5Fn(c, SIG_P)).toBe(ANTES.p);
      expect(await md5Fn(c, SIG_M)).toBe(ANTES.m);
      for (const sig of [SIG_P, SIG_M]) expect(await acl(c, sig)).toEqual({ a: false, p: false, au: true, s: true });
      await aplicarArquivo(c, IMPORTAR_CAMPOS_DOWN); // no-op
      expect(await md5Fn(c, SIG_P)).toBe(ANTES.p);
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_P)).toBe(IMPORTAR_CAMPOS_MD5.produto);
      expect(await md5Fn(c, SIG_M)).toBe(IMPORTAR_CAMPOS_MD5.modelo);
      for (const sig of [SIG_P, SIG_M]) expect(await acl(c, sig)).toEqual({ a: false, p: false, au: true, s: true });
      await aplicarArquivo(c, MIG); // ida reaplicada = no-op
      expect(await md5Fn(c, SIG_P)).toBe(IMPORTAR_CAMPOS_MD5.produto);
    });
  });

  it("guarda: texto inesperado recusa e nada muda; anon nao executa", async () => {
    await withTx(async (c) => {
      const mPAntes = await md5Fn(c, SIG_P);
      await c.query(
        `CREATE OR REPLACE FUNCTION public.importar_modelo_linha(_cabecalho jsonb, _grades jsonb, _alvo_id uuid DEFAULT NULL, _criar_novo boolean DEFAULT false) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$`,
      );
      await c.query("SAVEPOINT g");
      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/texto inesperado/);
      await c.query("ROLLBACK TO SAVEPOINT g");
      expect(await md5Fn(c, SIG_P)).toBe(mPAntes);
    });
  });
});
