// Relatórios salvos do Relatório personalizável (Task 6) — tabela relatorios_salvos + 5 RPCs + expurgo de 6 meses + backfill.
// Migration 20261125110000_relatorios_salvos.sql. SÓ na cópia local (Docker 54422), txn revertida (withTx).
// Se a cópia ainda não tem a tabela/RPCs, a migration é aplicada DENTRO da txn pelo harness (mig-txn, nunca \i).
// Cobre (Review Focus do expurgo): salvar/abrir (renova aberto_em)/listar/excluir; 7 meses some e volta em `apagados`;
// OUTRA loja nunca aparece nem é apagada; privado de outro não aparece; compartilhado aparece p/ a loja; excluir = dono OU admin;
// teto 50; config inválida; ACL; portão; backfill de permissão.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, comoUsuario, semUsuario, um, ehBancoLocal, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const LOCAL = ehBancoLocal();
const MIG = "supabase/migrations/20261125110000_relatorios_salvos.sql";
const OUTRA_LOJA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979"; // Ave Rara (só p/ provar isolamento)
const U_DONO = "5e9a0061-0000-4000-8000-000000000001"; // comum, com dashboard_relatorios
const U_OUTRO = "5e9a0061-0000-4000-8000-000000000002"; // comum, com dashboard_relatorios
const U_ADMIN = "5e9a0061-0000-4000-8000-000000000003"; // tenant_admin da Loja Teste
const U_SEM = "5e9a0061-0000-4000-8000-000000000004"; // comum SEM dashboard_relatorios
const U_OUTRA_LOJA = "5e9a0061-0000-4000-8000-000000000005"; // comum da Ave Rara, com dashboard_relatorios

const CFG = {
  v: 1,
  eixos: ["colecao", "categoria"],
  medidas: ["n_produtos", "pecas_planejadas"],
  filtros: { colecoes: [] },
  periodo: { base: "mes_ano_card" },
  grafico: { tipo: "barras", medida: "n_produtos", top: 10 },
};

async function viva(c: Client): Promise<void> {
  const tem = (
    await um<{ ok: boolean }>(
      c,
      "SELECT to_regprocedure('public.relatorios_listar()') IS NOT NULL AND to_regclass('public.relatorios_salvos') IS NOT NULL AS ok",
    )
  ).ok;
  if (!tem) {
    try {
      await aplicarArquivo(c, MIG);
    } finally {
      await c.query("SET LOCAL transaction_timeout = 0");
      await c.query("SET LOCAL lock_timeout = '3s'");
    }
  }
}

async function usuario(c: Client, uid: string, tenant: string, opts: { admin?: boolean; perm?: boolean } = {}): Promise<void> {
  await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [uid, `${uid}@teste`]);
  await c.query(
    `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'RS teste', 'user')
     ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
    [uid, tenant, `${uid}@teste`],
  );
  if (opts.admin) await c.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin') ON CONFLICT DO NOTHING", [uid]);
  if (opts.perm) {
    await c.query(
      `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar)
       VALUES ($1, $2, 'dashboard_relatorios', true, false) ON CONFLICT (user_id, pagina) DO NOTHING`,
      [uid, tenant],
    );
  }
}

async function prepara(c: Client): Promise<void> {
  await viva(c);
  await usuario(c, U_DONO, TENANT_TESTE, { perm: true });
  await usuario(c, U_OUTRO, TENANT_TESTE, { perm: true });
  await usuario(c, U_ADMIN, TENANT_TESTE, { admin: true });
  await usuario(c, U_SEM, TENANT_TESTE);
  await usuario(c, U_OUTRA_LOJA, OUTRA_LOJA, { perm: true });
}

async function erro(c: Client, sql: string, p: unknown[] = []): Promise<{ code?: string; message: string } | null> {
  await c.query("SAVEPOINT rs_err");
  try {
    await c.query(sql, p);
    await c.query("RELEASE SAVEPOINT rs_err");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT rs_err");
    return { code: e.code, message: String(e.message) };
  }
}

const salvar = async (c: Client, nome = "Meu relatorio", comp = false, id: string | null = null, cfg: unknown = CFG, desc: string | null = "d") =>
  (await um<{ id: string }>(c, "select public.relatorio_salvar($1::uuid,$2,$3,$4::jsonb,$5) id", [id, nome, desc, JSON.stringify(cfg), comp])).id;
const listar = async (c: Client): Promise<any> => (await um(c, "select public.relatorios_listar() j")).j;
const abrir = async (c: Client, id: string): Promise<any> => (await um(c, "select public.relatorio_abrir($1) j", [id])).j;
const aberto = async (c: Client, id: string): Promise<Date> =>
  (await um<{ a: Date }>(c, "select aberto_em a from public.relatorios_salvos where id=$1", [id])).a;
const envelhece = (c: Client, id: string, meses: string) =>
  c.query("update public.relatorios_salvos set aberto_em = now() - $2::interval where id=$1", [id, meses]);
const total = async (c: Client, tenant: string) =>
  Number((await um<{ n: string }>(c, "select count(*) n from public.relatorios_salvos where tenant_id=$1", [tenant])).n);

describe.skipIf(!hasDb || !LOCAL)("relatórios salvos (Task 6)", () => {
  it("fluxo: salvar → listar → abrir (renova aberto_em) → excluir; shape dos retornos", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U_DONO);
      const vazio = await listar(c);
      expect(vazio).toEqual({ apagados: 0, meus: [], da_loja: [] });

      const id = await salvar(c, "  Colecao x Categoria  ", false, null, CFG, "  desc  ");
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      const row = await um(c, "select * from public.relatorios_salvos where id=$1", [id]);
      expect(row).toMatchObject({ tenant_id: TENANT_TESTE, user_id: U_DONO, nome: "Colecao x Categoria", descricao: "desc", compartilhado: false });

      const l = await listar(c);
      expect(l.apagados).toBe(0);
      expect(l.da_loja).toEqual([]);
      expect(l.meus).toHaveLength(1);
      expect(Object.keys(l.meus[0]).sort()).toEqual(["aberto_em", "compartilhado", "config", "descricao", "id", "nome"]);
      expect(l.meus[0]).toMatchObject({ id, nome: "Colecao x Categoria", descricao: "desc", compartilhado: false, config: CFG });

      await envelhece(c, id, "100 days");
      const antes = await aberto(c, id);
      const ab = await abrir(c, id);
      expect(Object.keys(ab).sort()).toEqual(["compartilhado", "config", "descricao", "dono", "id", "nome"]);
      expect(ab).toMatchObject({ id, nome: "Colecao x Categoria", config: CFG, dono: true, compartilhado: false });
      expect((await aberto(c, id)).getTime()).toBeGreaterThan(antes.getTime() + 90 * 86400_000);

      expect(await um(c, "select public.relatorio_excluir($1) j", [id])).toEqual({ j: "" }); // void
      expect(await listar(c)).toEqual({ apagados: 0, meus: [], da_loja: [] });
    });
  });

  it("expurgo: 7 meses some e volta em apagados; 5 meses fica; abrir renova; só a loja do usuário", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U_DONO);
      const velho = await salvar(c, "Velho");
      const quase = await salvar(c, "Quase");
      const abrirRenova = await salvar(c, "Renova");
      await envelhece(c, velho, "7 months");
      await envelhece(c, quase, "5 months");
      await envelhece(c, abrirRenova, "5 months 29 days");
      await abrir(c, abrirRenova); // renova → sobrevive
      // outro usuário, mesma loja, privado e compartilhado velhos: também expurgados (o prazo é da loja)
      await comoUsuario(c, U_OUTRO);
      const velhoPriv = await salvar(c, "Velho privado do outro", false);
      const velhoComp = await salvar(c, "Velho compartilhado do outro", true);
      await envelhece(c, velhoPriv, "8 months");
      await envelhece(c, velhoComp, "8 months");
      // OUTRA loja: velho de 9 meses NUNCA é tocado por quem lista na Loja Teste
      await comoUsuario(c, U_OUTRA_LOJA);
      const outraVelho = await salvar(c, "Outra loja velho");
      const outraNovo = await salvar(c, "Outra loja novo", true);
      await envelhece(c, outraVelho, "9 months");

      await comoUsuario(c, U_DONO);
      const l = await listar(c);
      expect(l.apagados).toBe(3); // velho + velhoPriv + velhoComp
      expect(l.meus.map((r: any) => r.nome).sort()).toEqual(["Quase", "Renova"]);
      expect(l.da_loja).toEqual([]);
      const ids = (await c.query("select id from public.relatorios_salvos where tenant_id=$1", [TENANT_TESTE])).rows.map((r) => r.id);
      expect(ids.sort()).toEqual([quase, abrirRenova].sort());
      // a outra loja segue intacta (o velho dela ainda existe)
      expect(await total(c, OUTRA_LOJA)).toBe(2);
      expect(l.meus.concat(l.da_loja).map((r: any) => r.id)).not.toContain(outraVelho);
      expect(l.meus.concat(l.da_loja).map((r: any) => r.id)).not.toContain(outraNovo);

      // 2ª listagem: nada a apagar
      expect((await listar(c)).apagados).toBe(0);

      // quem lista na outra loja apaga SÓ o velho dela
      await comoUsuario(c, U_OUTRA_LOJA);
      const lo = await listar(c);
      expect(lo.apagados).toBe(1);
      expect(lo.meus.map((r: any) => r.nome)).toEqual(["Outra loja novo"]);
      expect(await total(c, TENANT_TESTE)).toBe(2);
    });
  });

  it("expurgo: teto de 500 por chamada (o resto sai na seguinte)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await c.query(
        `INSERT INTO public.relatorios_salvos (tenant_id, user_id, nome, config, aberto_em)
         SELECT $1, $2, 'ZZ massa ' || g, '{}'::jsonb, now() - interval '7 months' FROM generate_series(1, 502) g`,
        [TENANT_TESTE, U_DONO],
      );
      await comoUsuario(c, U_OUTRO);
      expect((await listar(c)).apagados).toBe(500);
      expect((await listar(c)).apagados).toBe(2);
      expect((await listar(c)).apagados).toBe(0);
    });
  });

  it("privacidade: privado de outro não aparece nem abre; compartilhado aparece p/ a loja (não p/ outra loja)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U_DONO);
      const priv = await salvar(c, "Privado do dono", false);
      const comp = await salvar(c, "Da loja do dono", true);

      await comoUsuario(c, U_OUTRO);
      const l = await listar(c);
      expect(l.meus).toEqual([]);
      expect(l.da_loja.map((r: any) => r.id)).toEqual([comp]);
      expect(l.da_loja[0]).toMatchObject({ nome: "Da loja do dono", compartilhado: true });
      expect(await abrir(c, comp)).toMatchObject({ id: comp, dono: false, compartilhado: true });
      expect(await erro(c, "select public.relatorio_abrir($1)", [priv])).toMatchObject({ code: "P0002" });
      // o dono vê os dois em "meus" e nenhum em "da_loja"
      await comoUsuario(c, U_DONO);
      const ld = await listar(c);
      expect(ld.meus.map((r: any) => r.id).sort()).toEqual([priv, comp].sort());
      expect(ld.da_loja).toEqual([]);

      // outra loja: nem lista nem abre (mesmo erro de inexistente — sem oráculo)
      await comoUsuario(c, U_OUTRA_LOJA);
      expect(await listar(c)).toEqual({ apagados: 0, meus: [], da_loja: [] });
      const e1 = await erro(c, "select public.relatorio_abrir($1)", [comp]);
      const e2 = await erro(c, "select public.relatorio_abrir($1)", ["5e9a0061-0000-4000-8000-0000000000ff"]);
      expect(e1).toMatchObject({ code: "P0002" });
      expect(e1!.message).toBe(e2!.message);
    });
  });

  it("compartilhar: só o dono liga/desliga", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U_DONO);
      const id = await salvar(c, "Alternar", false);
      await um(c, "select public.relatorio_compartilhar($1, true) x", [id]);
      expect((await um<{ c: boolean }>(c, "select compartilhado c from public.relatorios_salvos where id=$1", [id])).c).toBe(true);

      await comoUsuario(c, U_OUTRO);
      expect(await erro(c, "select public.relatorio_compartilhar($1, false)", [id])).toMatchObject({ code: "42501", message: expect.stringMatching(/relatorio_sem_permissao/) });
      await comoUsuario(c, U_ADMIN); // nem o admin da loja
      expect(await erro(c, "select public.relatorio_compartilhar($1, false)", [id])).toMatchObject({ code: "42501" });
      await comoUsuario(c, U_OUTRA_LOJA);
      expect(await erro(c, "select public.relatorio_compartilhar($1, false)", [id])).toMatchObject({ code: "P0002" });

      await comoUsuario(c, U_DONO);
      await um(c, "select public.relatorio_compartilhar($1, false) x", [id]);
      expect((await um<{ c: boolean }>(c, "select compartilhado c from public.relatorios_salvos where id=$1", [id])).c).toBe(false);
      expect(await erro(c, "select public.relatorio_compartilhar($1, null)", [id])).toMatchObject({ code: "P0001" });
    });
  });

  it("excluir: privado só o dono; compartilhado = dono OU admin da loja; outra loja não apaga", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U_DONO);
      const priv = await salvar(c, "Priv", false);
      const comp1 = await salvar(c, "Comp1", true);
      const comp2 = await salvar(c, "Comp2", true);

      await comoUsuario(c, U_OUTRO); // comum: nem privado nem compartilhado
      for (const id of [priv, comp1]) {
        const e = await erro(c, "select public.relatorio_excluir($1)", [id]);
        expect(e).toMatchObject({ code: "42501" });
        expect(e!.message).toMatch(/relatorio_sem_permissao/);
      }
      await comoUsuario(c, U_OUTRA_LOJA); // outra loja: P0002 (não vê nem sabe que existe)
      expect(await erro(c, "select public.relatorio_excluir($1)", [comp1])).toMatchObject({ code: "P0002" });
      expect(await total(c, TENANT_TESTE)).toBe(3);

      await comoUsuario(c, U_ADMIN); // admin: compartilhado sim, privado de outro não
      expect(await erro(c, "select public.relatorio_excluir($1)", [priv])).toMatchObject({ code: "42501" });
      await c.query("select public.relatorio_excluir($1)", [comp1]);
      expect(await total(c, TENANT_TESTE)).toBe(2);

      await comoUsuario(c, U_DONO); // dono apaga os seus
      await c.query("select public.relatorio_excluir($1)", [comp2]);
      await c.query("select public.relatorio_excluir($1)", [priv]);
      expect(await total(c, TENANT_TESTE)).toBe(0);
      expect(await erro(c, "select public.relatorio_excluir($1)", [priv])).toMatchObject({ code: "P0002" });
    });
  });

  it("salvar (editar): dono edita tudo; admin edita só o conteúdo do compartilhado; comum/outra loja recusados", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U_DONO);
      const priv = await salvar(c, "Priv", false);
      const comp = await salvar(c, "Comp", true);
      await envelhece(c, priv, "3 months");
      const antes = await aberto(c, priv);
      const cfg2 = { ...CFG, medidas: ["n_produtos"], grafico: { tipo: "pizza", medida: "n_produtos" } };
      expect(await salvar(c, "Priv renomeado", true, priv, cfg2, null)).toBe(priv);
      const r = await um(c, "select * from public.relatorios_salvos where id=$1", [priv]);
      expect(r).toMatchObject({ nome: "Priv renomeado", descricao: null, compartilhado: true, config: cfg2 });
      expect(r.aberto_em.getTime()).toBeGreaterThan(antes.getTime()); // salvar também conta como uso
      expect(r.updated_at.getTime()).toBeGreaterThanOrEqual(r.created_at.getTime());
      expect(await total(c, TENANT_TESTE)).toBe(2); // atualizar não cria

      await comoUsuario(c, U_OUTRO);
      expect(await erro(c, "select public.relatorio_salvar($1,'x',null,$2::jsonb,false)", [comp, JSON.stringify(CFG)])).toMatchObject({ code: "42501" });
      await comoUsuario(c, U_OUTRA_LOJA);
      expect(await erro(c, "select public.relatorio_salvar($1,'x',null,$2::jsonb,false)", [comp, JSON.stringify(CFG)])).toMatchObject({ code: "P0002" });
      await comoUsuario(c, U_ADMIN);
      await salvar(c, "Editado pelo admin", false, comp, cfg2); // _compartilhado=false é IGNORADO (só o dono privatiza)
      expect(await um(c, "select nome, compartilhado, user_id from public.relatorios_salvos where id=$1", [comp])).toEqual({
        nome: "Editado pelo admin",
        compartilhado: true,
        user_id: U_DONO,
      });
    });
  });

  it("salvar (editar): admin NÃO edita o privado de outro", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U_DONO);
      const priv = await salvar(c, "Priv", false);
      await comoUsuario(c, U_ADMIN);
      expect(await erro(c, "select public.relatorio_salvar($1,'x',null,$2::jsonb,false)", [priv, JSON.stringify(CFG)])).toMatchObject({ code: "42501" });
    });
  });

  it("teto de 50 por usuário (P0001 relatorios_limite); excluir libera; outro usuário não é afetado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await c.query(
        `INSERT INTO public.relatorios_salvos (tenant_id, user_id, nome, config)
         SELECT $1, $2, 'ZZ teto ' || g, '{}'::jsonb FROM generate_series(1, 49) g`,
        [TENANT_TESTE, U_DONO],
      );
      await comoUsuario(c, U_DONO);
      const ultimo = await salvar(c, "O 50o"); // 50º passa
      const e = await erro(c, "select public.relatorio_salvar(null,'O 51o',null,$1::jsonb,false)", [JSON.stringify(CFG)]);
      expect(e).toMatchObject({ code: "P0001" });
      expect(e!.message).toMatch(/relatorios_limite/);
      expect(await total(c, TENANT_TESTE)).toBe(50);
      // editar um existente com o teto cheio continua permitido
      expect(await salvar(c, "O 50o renomeado", false, ultimo)).toBe(ultimo);
      await c.query("select public.relatorio_excluir($1)", [ultimo]);
      await salvar(c, "Volta a caber");
      await comoUsuario(c, U_OUTRO);
      await salvar(c, "Outro usuario segue livre");
    });
  });

  it("config/nome inválidos recusados (P0001, mensagem ASCII, sem ecoar o valor do cliente)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U_DONO);
      const tenta = async (nome: string, cfg: unknown) =>
        erro(c, "select public.relatorio_salvar(null,$1,null,$2::jsonb,false)", [nome, cfg === null ? null : JSON.stringify(cfg)]);
      const casos: [string, string, unknown, RegExp][] = [
        ["eixo fora do catálogo", "ok", { ...CFG, eixos: ["colecao", "DROP TABLE x"] }, /relatorio_config_invalida: eixos/],
        ["eixo não-string", "ok", { ...CFG, eixos: [1] }, /relatorio_config_invalida: eixos/],
        ["6 eixos", "ok", { ...CFG, eixos: ["colecao", "categoria", "grupo", "linha", "mes", "ano"] }, /relatorio_config_invalida: eixos/],
        ["medida fora do catálogo", "ok", { ...CFG, medidas: ["n_produtos", "inventada"] }, /relatorio_config_invalida: medidas/],
        ["sem medidas", "ok", { ...CFG, medidas: [] }, /relatorio_config_invalida: medidas/],
        ["filtro fora do catálogo", "ok", { ...CFG, filtros: { segredo: [1] } }, /relatorio_config_invalida: filtros/],
        ["chave de topo desconhecida", "ok", { ...CFG, extra: 1 }, /relatorio_config_invalida: chave_desconhecida/],
        ["versão errada", "ok", { ...CFG, v: 2 }, /relatorio_config_invalida: v/],
        ["config não-objeto", "ok", [1, 2], /relatorio_config_invalida: config/],
        ["config nula", "ok", null, /relatorio_config_invalida: config/],
        ["sem gráfico", "ok", { ...CFG, grafico: undefined }, /relatorio_config_invalida: grafico/],
        ["nome vazio", "   ", CFG, /relatorio_nome_invalido/],
        ["nome com 81 caracteres", "x".repeat(81), CFG, /relatorio_nome_invalido/],
      ];
      for (const [titulo, nome, cfg, re] of casos) {
        const e = await tenta(nome, cfg);
        expect(e, titulo).toMatchObject({ code: "P0001" });
        expect(e!.message, titulo).toMatch(re);
        expect(e!.message, titulo).not.toMatch(/DROP TABLE|inventada|segredo/);
        expect(e!.message, titulo).toMatch(/^[\x20-\x7e]+$/); // ASCII
      }
      expect(await tenta("x".repeat(80), CFG)).toBeNull(); // 80 cabe
      expect(await total(c, TENANT_TESTE)).toBe(1);
    });
  });

  it("portão: sem usuário → 42501; sem dashboard_relatorios → 42501 sem_permissao_pagina; admin da loja passa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await semUsuario(c);
      for (const q of ["select public.relatorios_listar()", "select public.relatorio_abrir(gen_random_uuid())", "select public.relatorio_excluir(gen_random_uuid())"]) {
        const e = await erro(c, q);
        expect(e, q).toMatchObject({ code: "42501" });
        expect(e!.message).toMatch(/relatorio_nao_autenticado/);
      }
      await comoUsuario(c, U_SEM);
      for (const q of [
        "select public.relatorios_listar()",
        "select public.relatorio_abrir(gen_random_uuid())",
        "select public.relatorio_excluir(gen_random_uuid())",
        "select public.relatorio_compartilhar(gen_random_uuid(), true)",
        `select public.relatorio_salvar(null,'x',null,'${JSON.stringify(CFG)}'::jsonb,false)`,
      ]) {
        const e = await erro(c, q);
        expect(e, q).toMatchObject({ code: "42501" });
        expect(e!.message).toMatch(/sem_permissao_pagina: dashboard_relatorios/);
      }
      await comoUsuario(c, U_ADMIN);
      expect((await listar(c)).apagados).toBe(0);
    });
  });

  it("portão de módulo: dashboard desligado na loja → recusado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await c.query(
        "UPDATE public.tenant_config SET modules = jsonb_set(modules, '{dashboard}', 'false'::jsonb) WHERE tenant_id = $1",
        [TENANT_TESTE],
      );
      await comoUsuario(c, U_DONO);
      const e = await erro(c, "select public.relatorios_listar()");
      expect(e).not.toBeNull();
      expect(e!.message).toMatch(/modulo|dashboard/i);
    });
  });

  it("ACL: 5 _core fechados; 5 wrappers do authenticated (não do anon); tabela sem acesso direto; RLS ligada; DEFINER + search_path", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cores = [
        "public._relatorios_listar_core(uuid,uuid)",
        "public._relatorio_salvar_core(uuid,uuid,uuid,text,text,jsonb,boolean)",
        "public._relatorio_abrir_core(uuid,uuid,uuid)",
        "public._relatorio_excluir_core(uuid,uuid,uuid)",
        "public._relatorio_compartilhar_core(uuid,uuid,uuid,boolean)",
      ];
      const wrappers = [
        "public.relatorios_listar()",
        "public.relatorio_salvar(uuid,text,text,jsonb,boolean)",
        "public.relatorio_abrir(uuid)",
        "public.relatorio_excluir(uuid)",
        "public.relatorio_compartilhar(uuid,boolean)",
      ];
      const prv = async (role: string, sig: string) =>
        (await um<{ ok: boolean }>(c, "select has_function_privilege($1,$2,'EXECUTE') ok", [role, sig])).ok;
      for (const s of cores) {
        for (const role of ["anon", "authenticated", "public"]) expect(await prv(role, s), `${role} em ${s}`).toBe(false);
        expect(await prv("service_role", s)).toBe(true);
      }
      for (const s of wrappers) {
        expect(await prv("anon", s), `anon em ${s}`).toBe(false);
        expect(await prv("authenticated", s), `authenticated em ${s}`).toBe(true);
      }
      const n = await c.query(
        `select proname, count(*) n, bool_and(prosecdef) def, bool_and(proconfig @> array['search_path=public']) sp
           from pg_proc where pronamespace='public'::regnamespace
            and proname in ('relatorios_listar','relatorio_salvar','relatorio_abrir','relatorio_excluir','relatorio_compartilhar',
                            '_relatorios_listar_core','_relatorio_salvar_core','_relatorio_abrir_core','_relatorio_excluir_core','_relatorio_compartilhar_core')
          group by 1 order by 1`,
      );
      expect(n.rows).toHaveLength(10);
      expect(n.rows.every((r) => Number(r.n) === 1 && r.def === true && r.sp === true)).toBe(true);
      // tabela: sem privilégio direto; RLS ligada; policy de SELECT; trigger de tenant
      for (const role of ["anon", "authenticated", "public"]) {
        expect((await um<{ ok: boolean }>(c, "select has_table_privilege($1,'public.relatorios_salvos','SELECT,INSERT,UPDATE,DELETE') ok", [role])).ok).toBe(false);
      }
      expect((await um<{ r: boolean }>(c, "select relrowsecurity r from pg_class where oid='public.relatorios_salvos'::regclass")).r).toBe(true);
      const pol = await c.query("select cmd, qual from pg_policies where tablename='relatorios_salvos'");
      expect(pol.rows).toHaveLength(1);
      expect(pol.rows[0].cmd).toBe("SELECT");
      expect(await um(c, "select count(*)::int n from pg_trigger where tgrelid='public.relatorios_salvos'::regclass and tgname='set_tenant_id_trg'")).toEqual({ n: 1 });
      // índices pedidos
      const ix = (await c.query("select indexdef from pg_indexes where tablename='relatorios_salvos'")).rows.map((r) => r.indexdef as string).join("\n");
      expect(ix).toMatch(/\(tenant_id, aberto_em\)/);
      expect(ix).toMatch(/\(tenant_id, user_id\)/);

      // como authenticated: wrapper passa; core e tabela são recusados; anon recusado
      await comoUsuario(c, U_DONO);
      await c.query("SET LOCAL ROLE authenticated");
      try {
        expect((await listar(c)).apagados).toBe(0);
        expect(await erro(c, "select public._relatorios_listar_core($1::uuid,$2::uuid)", [TENANT_TESTE, U_DONO])).toMatchObject({ code: "42501" });
        expect(await erro(c, "select count(*) from public.relatorios_salvos")).toMatchObject({ code: "42501" });
        expect(await erro(c, "insert into public.relatorios_salvos(tenant_id,user_id,nome,config) values ($1,$2,'x','{}')", [TENANT_TESTE, U_DONO])).toMatchObject({ code: "42501" });
        await c.query("SET LOCAL ROLE anon");
        expect(await erro(c, "select public.relatorios_listar()")).toMatchObject({ code: "42501" });
      } finally {
        await c.query("RESET ROLE");
      }
    });
  });

  it("backfill: quem vê alguma dashboard_* ganha dashboard_relatorios (usuário e papel); idempotente; respeita exceção existente", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const uVe = "5e9a0061-0000-4000-8000-0000000000a1";
      const uNaoVe = "5e9a0061-0000-4000-8000-0000000000a2";
      const uExc = "5e9a0061-0000-4000-8000-0000000000a3";
      for (const u of [uVe, uNaoVe, uExc]) await usuario(c, u, TENANT_TESTE);
      const perm = (u: string, p: string, ver: boolean) =>
        c.query("insert into public.user_permissions(user_id,tenant_id,pagina,pode_ver,pode_editar) values ($1,$2,$3,$4,false)", [u, TENANT_TESTE, p, ver]);
      await perm(uVe, "dashboard_leadtime", true);
      await perm(uNaoVe, "dashboard_leadtime", false);
      await perm(uNaoVe, "cadastro_atributos", true);
      await perm(uExc, "dashboard_estoque", true);
      await perm(uExc, "dashboard_relatorios", false); // exceção explícita: NÃO sobrescrever
      const papel = (await um<{ id: string }>(c, "insert into public.papeis(tenant_id,nome) values ($1,'ZZ papel rs') returning id", [TENANT_TESTE]).catch(() => null))?.id;
      await c.query(
        "insert into public.papel_permissoes(papel_id,tenant_id,pagina,pode_ver,pode_editar) values ($1,$2,'dashboard_custos',true,false)",
        [papel, TENANT_TESTE],
      );
      // reaplica a migration inteira (idempotente) DENTRO da txn
      for (let i = 0; i < 2; i++) {
        try {
          await aplicarArquivo(c, MIG);
        } finally {
          await c.query("SET LOCAL transaction_timeout = 0");
          await c.query("SET LOCAL lock_timeout = '3s'");
        }
      }
      const tem = async (u: string) =>
        (await c.query("select pode_ver, pode_editar from public.user_permissions where user_id=$1 and pagina='dashboard_relatorios'", [u])).rows;
      expect(await tem(uVe)).toEqual([{ pode_ver: true, pode_editar: false }]);
      expect(await tem(uNaoVe)).toEqual([]);
      expect(await tem(uExc)).toEqual([{ pode_ver: false, pode_editar: false }]);
      expect(
        (await c.query("select pode_ver from public.papel_permissoes where papel_id=$1 and pagina='dashboard_relatorios'", [papel])).rows,
      ).toEqual([{ pode_ver: true }]);
      // efeito real: uVe agora passa o portão
      await comoUsuario(c, uVe);
      expect((await listar(c)).apagados).toBe(0);
      await comoUsuario(c, uExc);
      expect(await erro(c, "select public.relatorios_listar()")).toMatchObject({ code: "42501" });
    });
  });
});
