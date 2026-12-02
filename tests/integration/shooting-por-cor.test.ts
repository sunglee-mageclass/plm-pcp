// Shooting por COR, Task 1 (BANCO): coluna controle_qualidade.shooting_variantes {ordem:{foto,data}} (fonte da verdade) + backfill
// idempotente + gatilho trg_zz_shooting_sync que mantem a legada fotografado_variantes sincronizada (bidirecional).
// Roda SO na copia local (txn revertida; a migration e aplicada fora do teste com psql -f).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { withTx, um, semJwt, comoUsuario, USER_TESTE, ehBancoLocal } from "./db";
import { ROOT, T, modeloInterno } from "./integracao-helpers";

const MIG = "supabase/migrations/20261216150000_shooting_variantes.sql";

describe.skipIf(!ehBancoLocal())("shooting por cor — coluna + backfill + sincronia (gatilho)", () => {
  async function novoCq(c: Client, fv?: unknown, sv?: unknown): Promise<string> {
    const cad = await um<{ id: string }>(c, "insert into cad (tenant_id) values ($1) returning id", [T]);
    const cols = ["cad_id", "tenant_id"];
    const vals: unknown[] = [cad.id, T];
    if (fv !== undefined) { cols.push("fotografado_variantes"); vals.push(JSON.stringify(fv)); }
    if (sv !== undefined) { cols.push("shooting_variantes"); vals.push(JSON.stringify(sv)); }
    const ph = vals.map((_, i) => `$${i + 1}${i >= 2 ? "::jsonb" : ""}`).join(",");
    return (await um<{ id: string }>(c, `insert into controle_qualidade (${cols.join(",")}) values (${ph}) returning id`, vals)).id;
  }
  async function estado(c: Client, id: string): Promise<{ fv: any; sv: any }> {
    return um(c, "select fotografado_variantes as fv, shooting_variantes as sv from controle_qualidade where id = $1", [id]);
  }

  it("coluna jsonb NOT NULL default '{}', sem grant de UPDATE ao cliente; gatilho e o ULTIMO BEFORE ROW (depois da trava); funcao sem EXECUTE", async () => {
    await withTx(async (c) => {
      const col = await um<{ t: string; nul: string; def: string }>(c,
        `select data_type as t, is_nullable as nul, column_default as def from information_schema.columns
          where table_schema='public' and table_name='controle_qualidade' and column_name='shooting_variantes'`);
      expect(col.t).toBe("jsonb");
      expect(col.nul).toBe("NO");
      expect(col.def).toContain("'{}'");
      const g = await um<{ n: string }>(c,
        `select count(*)::text as n from information_schema.column_privileges
          where table_schema='public' and table_name='controle_qualidade' and column_name='shooting_variantes'
            and grantee in ('authenticated','anon') and privilege_type in ('UPDATE','INSERT')`);
      expect(g.n).toBe("0");
      const ord = await c.query(
        `select tgname from pg_trigger where tgrelid='public.controle_qualidade'::regclass and not tgisinternal
            and (tgtype & 2) > 0 and (tgtype & 1) > 0 order by tgname`);
      const nomes = ord.rows.map((r: any) => r.tgname as string);
      expect(nomes[nomes.length - 1]).toBe("trg_zz_shooting_sync");
      expect(nomes.indexOf("trg_aaa_seg_pagina")).toBeGreaterThanOrEqual(0);
      expect(nomes.indexOf("trg_aaa_seg_pagina")).toBeLessThan(nomes.indexOf("trg_zz_shooting_sync"));
      const x = await um<{ a: boolean; b: boolean }>(c,
        `select has_function_privilege('anon','public.fn_cq_shooting_sync()','EXECUTE') as a,
                has_function_privilege('authenticated','public.fn_cq_shooting_sync()','EXECUTE') as b`);
      expect(x).toEqual({ a: false, b: false });
    });
  });

  it("cliente (authenticated) NAO escreve shooting_variantes direto (so a RPC DEFINER da Task 2)", async () => {
    await withTx(async (c) => {
      const id = await semJwt(c, () => novoCq(c));
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: USER_TESTE, role: "authenticated" })]);
      await c.query("SAVEPOINT neg");
      await c.query("SET LOCAL ROLE authenticated");
      let err: any = null;
      try {
        await c.query(`update controle_qualidade set shooting_variantes = '{"1":{"foto":true}}'::jsonb where id = $1`, [id]);
      } catch (e: any) { err = e; }
      await c.query("ROLLBACK TO SAVEPOINT neg");
      expect(err?.code).toBe("42501");
    });
  });

  it("TRAVA de pagina intacta: usuario comum sem producao_lancamentos NAO grava fotografado (42501, nada muda); com a pagina grava e a sincronia projeta", async () => {
    const U_COMUM = "5e9a0054-0000-4000-8000-0000000000d1";
    await withTx(async (c) => {
      const id = await semJwt(c, async () => {
        await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [U_COMUM, `${U_COMUM}@teste`]);
        await c.query(
          `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'Shooting comum', 'user')
           ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`, [U_COMUM, T, `${U_COMUM}@teste`]);
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U_COMUM]);
        return novoCq(c);
      });
      const tenta = async (): Promise<string> => {
        await c.query("SAVEPOINT trava");
        try {
          await c.query("SET LOCAL ROLE authenticated");
          await c.query(`update controle_qualidade set fotografado_variantes = '{"1": true}'::jsonb where id = $1`, [id]);
          await c.query("RESET ROLE");
          await c.query("RELEASE SAVEPOINT trava");
          return "PASSOU";
        } catch (e: any) {
          await c.query("ROLLBACK TO SAVEPOINT trava");
          await c.query("RELEASE SAVEPOINT trava");
          return `${e.code} ${e.message}`;
        }
      };
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U_COMUM, role: "authenticated" })]);
      expect(await tenta()).toBe("42501 sem_permissao_pagina: producao_lancamentos");
      expect(await estado(c, id)).toEqual({ fv: {}, sv: {} });
      await semJwt(c, () => c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'producao_lancamentos', true, true)`,
        [U_COMUM, T]));
      expect(await tenta()).toBe("PASSOU");
      expect(await estado(c, id)).toEqual({ fv: { "1": true }, sv: { "1": { foto: true } } });
    });
  });

  it("INSERT: default {} nos dois; fotografado nao vazio projeta para shooting; shooting nao vazio projeta para fotografado", async () => {
    await withTx(async (c) => {
      await semJwt(c, async () => {
        const a = await estado(c, await novoCq(c));
        expect(a).toEqual({ fv: {}, sv: {} });
        const b = await estado(c, await novoCq(c, { "1": true, "2": false }));
        expect(b.sv).toEqual({ "1": { foto: true } });
        const d = await estado(c, await novoCq(c, undefined, { "2": { foto: true, data: "2026-12-01" }, "3": { foto: false, data: "2026-12-02" } }));
        expect(d.fv).toEqual({ "2": true });
        expect(d.sv).toEqual({ "2": { foto: true, data: "2026-12-01" }, "3": { foto: false, data: "2026-12-02" } });
      });
    });
  });

  it("sincronia A: UPDATE shooting_variantes projeta so as ordens com foto true em fotografado_variantes", async () => {
    await withTx(async (c) => {
      await semJwt(c, async () => {
        const id = await novoCq(c);
        await c.query(`update controle_qualidade set shooting_variantes = '{"2":{"foto":true,"data":"2026-12-01"},"4":{"foto":false,"data":"2026-12-05"},"5":{"foto":true}}'::jsonb where id = $1`, [id]);
        const e = await estado(c, id);
        expect(e.fv).toEqual({ "2": true, "5": true });
        expect(e.sv["4"]).toEqual({ foto: false, data: "2026-12-05" });
        // tirar a foto de 2 (mantem a data): a legada perde a ordem 2
        await c.query(`update controle_qualidade set shooting_variantes = '{"2":{"foto":false,"data":"2026-12-01"},"5":{"foto":true}}'::jsonb where id = $1`, [id]);
        expect((await estado(c, id)).fv).toEqual({ "5": true });
      });
    });
  });

  it("sincronia B: UPDATE fotografado_variantes (motor de CQ/Lancamentos) vira foto em shooting_variantes e PRESERVA a data", async () => {
    await withTx(async (c) => {
      await semJwt(c, async () => {
        const id = await novoCq(c, undefined, { "3": { foto: false, data: "2026-11-10" }, "4": { foto: true, data: "2026-11-11" } });
        await c.query(`update controle_qualidade set fotografado_variantes = '{"3":true,"4":true,"7":true}'::jsonb where id = $1`, [id]);
        const e = await estado(c, id);
        expect(e.sv).toEqual({
          "3": { foto: true, data: "2026-11-10" },
          "4": { foto: true, data: "2026-11-11" },
          "7": { foto: true },
        });
        expect(e.fv).toEqual({ "3": true, "4": true, "7": true });
      });
    });
  });

  it("sincronia B2 (desmarcar): ordem sem foto E sem data some; ordem sem foto COM data FICA como {foto:false,data}", async () => {
    await withTx(async (c) => {
      await semJwt(c, async () => {
        const id = await novoCq(c, undefined, { "3": { foto: true, data: "2026-11-10" }, "5": { foto: true } });
        await c.query(`update controle_qualidade set fotografado_variantes = '{}'::jsonb where id = $1`, [id]);
        const e = await estado(c, id);
        expect(e.sv).toEqual({ "3": { foto: false, data: "2026-11-10" } });
        expect(e.fv).toEqual({});
        // marcar de novo: a data volta junto da foto
        await c.query(`update controle_qualidade set fotografado_variantes = '{"3":true}'::jsonb where id = $1`, [id]);
        expect((await estado(c, id)).sv).toEqual({ "3": { foto: true, data: "2026-11-10" } });
      });
    });
  });

  it("as duas colunas mudam no MESMO comando: shooting_variantes vence (a legada e re-projetada dela)", async () => {
    await withTx(async (c) => {
      await semJwt(c, async () => {
        const id = await novoCq(c);
        await c.query(`update controle_qualidade set fotografado_variantes = '{"9":true}'::jsonb, shooting_variantes = '{"1":{"foto":true}}'::jsonb where id = $1`, [id]);
        const e = await estado(c, id);
        expect(e.fv).toEqual({ "1": true });
        expect(e.sv).toEqual({ "1": { foto: true } });
      });
    });
  });

  it("UPDATE de outra coluna (motor de CQ: status, observacoes) NAO mexe nas duas colunas de shooting", async () => {
    await withTx(async (c) => {
      await semJwt(c, async () => {
        const id = await novoCq(c, undefined, { "1": { foto: true, data: "2026-12-01" }, "2": { foto: false, data: "2026-12-02" } });
        const antes = await estado(c, id);
        await c.query(`update controle_qualidade set status = 'confirmado', observacoes_cq = 'x' where id = $1`, [id]);
        expect(await estado(c, id)).toEqual(antes);
      });
    });
  });

  it("backfill da migration: fotografado true -> shooting {foto:true}; idempotente; nao sobrescreve shooting ja preenchido", async () => {
    const sql = readFileSync(ROOT + MIG, "utf8");
    const ini = sql.indexOf("UPDATE public.controle_qualidade cq");
    const fim = sql.indexOf("CREATE OR REPLACE FUNCTION public.fn_cq_shooting_sync");
    expect(ini).toBeGreaterThan(0);
    expect(fim).toBeGreaterThan(ini);
    const backfill = sql.slice(ini, fim);
    await withTx(async (c) => {
      await semJwt(c, async () => {
        // estado "pre-gatilho": semeia com os gatilhos desligados (replica), como era antes da migration
        await c.query("SET LOCAL session_replication_role = replica");
        const a = await novoCq(c, { "1": true, "2": false, "3": true }, {});
        const b = await novoCq(c, { "1": true }, { "1": { foto: true, data: "2026-01-01" } });
        const v = await novoCq(c, {}, {});
        await c.query("SET LOCAL session_replication_role = origin");
        await c.query(backfill);
        expect((await estado(c, a)).sv).toEqual({ "1": { foto: true }, "3": { foto: true } });
        expect((await estado(c, b)).sv).toEqual({ "1": { foto: true, data: "2026-01-01" } });
        expect((await estado(c, v)).sv).toEqual({});
        const snap = [await estado(c, a), await estado(c, b), await estado(c, v)];
        await c.query(backfill); // reaplicar
        expect([await estado(c, a), await estado(c, b), await estado(c, v)]).toEqual(snap);
      });
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Task 2 (BANCO): RPC shooting_definir(_modelo_id, _por_variante) - escrita de foto+data por cor, gate Planejamento OU Lancamentos.
// ---------------------------------------------------------------------------------------------------------------------------------
describe.skipIf(!ehBancoLocal())("shooting_definir — foto+data por cor (RPC DEFINER)", () => {
  const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979"; // outra loja
  const U_PLAN = "5e9a0054-0000-4000-8000-0000000000e1";   // so criacao_planejamento
  const U_NADA = "5e9a0054-0000-4000-8000-0000000000e2";   // nenhuma das duas paginas
  const U_LANC = "5e9a0054-0000-4000-8000-0000000000e3";   // so producao_lancamentos
  const DEF = "select public.shooting_definir($1, $2::jsonb) as j";

  async function modeloComCq(c: Client, sv?: unknown, tenant: string = T): Promise<{ modelo: string; cq: string }> {
    return semJwt(c, async () => {
      const s = Math.random().toString(36).slice(2, 8);
      const modelo = (await um<{ id: string }>(c,
        `insert into public.modelos (tenant_id, nome, ref, origem) values ($1, $2, $3, 'interno') returning id`,
        [tenant, `ZZ Shoot ${s}`, `SHT${s}`])).id;
      const cad = (await um<{ id: string }>(c, "insert into cad (tenant_id, modelo_id) values ($1, $2) returning id", [tenant, modelo])).id;
      const cq = (await um<{ id: string }>(c,
        `insert into controle_qualidade (cad_id, tenant_id, shooting_variantes) values ($1, $2, $3::jsonb) returning id`,
        [cad, tenant, JSON.stringify(sv ?? {})])).id;
      return { modelo, cq };
    });
  }
  async function estado(c: Client, cq: string): Promise<{ fv: any; sv: any }> {
    return um(c, "select fotografado_variantes as fv, shooting_variantes as sv from controle_qualidade where id = $1", [cq]);
  }
  const def = async (c: Client, modelo: string, pv: unknown): Promise<any> =>
    (await um<{ j: any }>(c, DEF, [modelo, JSON.stringify(pv)])).j;
  async function tenta(c: Client, modelo: string, pv: unknown): Promise<string> {
    await c.query("SAVEPOINT tenta_def");
    try {
      await c.query(DEF, [modelo, JSON.stringify(pv)]);
      await c.query("RELEASE SAVEPOINT tenta_def");
      return "ok";
    } catch (e: any) {
      await c.query("ROLLBACK TO SAVEPOINT tenta_def");
      await c.query("RELEASE SAVEPOINT tenta_def");
      return `${e.code} ${e.message}`;
    }
  }
  async function semeiaUsuario(c: Client, id: string, paginas: string[]): Promise<void> {
    await semJwt(c, async () => {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'Shooting RPC', 'user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, role = 'user'`, [id, T, `${id}@teste`]);
      await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [id]);
      for (const p of paginas) {
        await c.query(
          `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`,
          [id, T, p]);
      }
    });
  }

  it("grava foto+data da cor 2 e PRESERVA a cor 1 (merge); fotografado_variantes sincronizada pelo gatilho", async () => {
    await withTx(async (c) => {
      const { modelo, cq } = await modeloComCq(c, { "1": { foto: true } });
      await comoUsuario(c, USER_TESTE);
      const r = await def(c, modelo, { "2": { foto: true, data: "2026-12-05" } });
      expect(r.status).toBe("ok");
      const e = await estado(c, cq);
      expect(e.sv).toEqual({ "1": { foto: true }, "2": { foto: true, data: "2026-12-05" } });
      expect(e.fv).toEqual({ "1": true, "2": true });
      expect(r.shooting_variantes).toEqual(e.sv);
    });
  });

  it("merge por campo: so a data de uma cor mantem a foto; so foto mantem a data; data null/'' limpa so a data", async () => {
    await withTx(async (c) => {
      const { modelo, cq } = await modeloComCq(c, { "1": { foto: true }, "2": { foto: true, data: "2026-12-05" } });
      await comoUsuario(c, USER_TESTE);
      expect((await def(c, modelo, { "1": { data: "2026-12-01" } })).status).toBe("ok");
      expect((await estado(c, cq)).sv).toEqual({ "1": { foto: true, data: "2026-12-01" }, "2": { foto: true, data: "2026-12-05" } });
      // so foto: data da cor 2 preservada (foto false + data FICA)
      expect((await def(c, modelo, { "2": { foto: false } })).status).toBe("ok");
      let e = await estado(c, cq);
      expect(e.sv).toEqual({ "1": { foto: true, data: "2026-12-01" }, "2": { foto: false, data: "2026-12-05" } });
      expect(e.fv).toEqual({ "1": true });
      // limpar a data da cor 2 (foto ja false) => ordem removida
      expect((await def(c, modelo, { "2": { data: null } })).status).toBe("ok");
      e = await estado(c, cq);
      expect(e.sv).toEqual({ "1": { foto: true, data: "2026-12-01" } });
      // '' tambem limpa; foto fica
      expect((await def(c, modelo, { "1": { data: "" } })).status).toBe("ok");
      expect((await estado(c, cq)).sv).toEqual({ "1": { foto: true } });
    });
  });

  it("desmarcar foto: sem data a ordem some; com data fica {foto:false,data}", async () => {
    await withTx(async (c) => {
      const { modelo, cq } = await modeloComCq(c, { "1": { foto: true }, "2": { foto: true, data: "2026-12-05" } });
      await comoUsuario(c, USER_TESTE);
      const r = await def(c, modelo, { "1": { foto: false }, "2": { foto: false } });
      expect(r.status).toBe("ok");
      const e = await estado(c, cq);
      expect(e.sv).toEqual({ "2": { foto: false, data: "2026-12-05" } });
      expect(e.fv).toEqual({});
    });
  });

  it("sem CQ (modelo sem cad, e cad sem CQ) = erro sem_cq e NAO cria CQ", async () => {
    await withTx(async (c) => {
      const { modelo, cad } = await semJwt(c, async () => {
        const s = Math.random().toString(36).slice(2, 8);
        const m = (await um<{ id: string }>(c,
          `insert into public.modelos (tenant_id, nome, ref, origem) values ($1, $2, $3, 'interno') returning id`, [T, `ZZ Sem ${s}`, `SEM${s}`])).id;
        const d = (await um<{ id: string }>(c, "insert into cad (tenant_id, modelo_id) values ($1, $2) returning id", [T, m])).id;
        return { modelo: m, cad: d };
      });
      await comoUsuario(c, USER_TESTE);
      expect(await def(c, modelo, { "1": { foto: true } })).toEqual({ status: "erro", motivo: "sem_cq" });
      const outro = await semJwt(c, async () => (await um<{ id: string }>(c,
        `insert into public.modelos (tenant_id, nome, ref, origem) values ($1, 'ZZ Sem cad', $2, 'interno') returning id`,
        [T, `SCD${Math.random().toString(36).slice(2, 7)}`])).id);
      expect(await def(c, outro, { "1": { foto: true } })).toEqual({ status: "erro", motivo: "sem_cq" });
      const n = await um<{ n: string }>(c, "select count(*)::text as n from controle_qualidade where cad_id = $1", [cad]);
      expect(n.n).toBe("0");
    });
  });

  it("multi-tenant: modelo de OUTRA loja (e id inexistente) = nao_encontrado_nesta_loja; nada grava na outra loja", async () => {
    await withTx(async (c) => {
      const o = await modeloComCq(c, { "1": { foto: true } }, AVE_RARA);
      await comoUsuario(c, USER_TESTE); // usuario da Loja Teste
      expect(await def(c, o.modelo, { "2": { foto: true } })).toEqual({ status: "erro", motivo: "nao_encontrado_nesta_loja" });
      expect((await estado(c, o.cq)).sv).toEqual({ "1": { foto: true } });
      expect(await def(c, "00000000-0000-4000-8000-000000000001", { "2": { foto: true } }))
        .toEqual({ status: "erro", motivo: "nao_encontrado_nesta_loja" });
    });
  });

  it("data invalida (32/13, 2026-02-31, formato BR) = erro data_invalida e NADA grava (nem as outras cores do mesmo envio)", async () => {
    await withTx(async (c) => {
      const { modelo, cq } = await modeloComCq(c, { "1": { foto: true } });
      await comoUsuario(c, USER_TESTE);
      for (const ruim of ["32/13", "2026-02-31", "05/12/2026", "2026-13-01", "abc"]) {
        const r = await def(c, modelo, { "2": { foto: true, data: "2026-12-05" }, "3": { data: ruim } });
        expect(r).toEqual({ status: "erro", motivo: "data_invalida" });
        expect((await estado(c, cq)).sv).toEqual({ "1": { foto: true } });
      }
    });
  });

  it("estrutura invalida (nao objeto, ordem nao numerica/0, foto nao boolean, data numero) = por_variante_invalido; payload vazio = ok sem mudar", async () => {
    await withTx(async (c) => {
      const { modelo, cq } = await modeloComCq(c, { "1": { foto: true } });
      await comoUsuario(c, USER_TESTE);
      for (const ruim of [[], "x", { a: { foto: true } }, { "0": { foto: true } }, { "1": "x" }, { "1": { foto: "sim" } }, { "1": { data: 20261205 } }]) {
        expect(await def(c, modelo, ruim)).toEqual({ status: "erro", motivo: "por_variante_invalido" });
      }
      expect((await estado(c, cq)).sv).toEqual({ "1": { foto: true } });
      const vazio = await def(c, modelo, {});
      expect(vazio.status).toBe("ok");
      expect((await estado(c, cq)).sv).toEqual({ "1": { foto: true } });
    });
  });

  it("GATE: so criacao_planejamento passa; so producao_lancamentos passa; nenhuma das duas = 42501 sem_permissao_pagina e nada grava", async () => {
    await withTx(async (c) => {
      const { modelo, cq } = await modeloComCq(c, { "1": { foto: true } });
      await semeiaUsuario(c, U_PLAN, ["criacao_planejamento"]);
      await semeiaUsuario(c, U_LANC, ["producao_lancamentos"]);
      await semeiaUsuario(c, U_NADA, ["criacao_desenvolvimento"]);

      await comoUsuario(c, U_PLAN);
      expect((await def(c, modelo, { "2": { foto: true, data: "2026-12-05" } })).status).toBe("ok");
      expect((await estado(c, cq)).sv).toEqual({ "1": { foto: true }, "2": { foto: true, data: "2026-12-05" } });

      await comoUsuario(c, U_LANC);
      expect((await def(c, modelo, { "3": { foto: true } })).status).toBe("ok");
      expect((await estado(c, cq)).sv["3"]).toEqual({ foto: true });

      await comoUsuario(c, U_NADA);
      const antes = await estado(c, cq);
      expect(await tenta(c, modelo, { "4": { foto: true } })).toBe("42501 sem_permissao_pagina: criacao_planejamento|producao_lancamentos");
      expect(await estado(c, cq)).toEqual(antes);
    });
  });

  it("a funcao: SECURITY DEFINER, sem EXECUTE p/ anon/PUBLIC, authenticated e service_role executam", async () => {
    await withTx(async (c) => {
      const x = await um<{ a: boolean; p: boolean; au: boolean; sr: boolean; d: boolean }>(c,
        `select has_function_privilege('anon','public.shooting_definir(uuid,jsonb)','EXECUTE') as a,
                has_function_privilege('public','public.shooting_definir(uuid,jsonb)','EXECUTE') as p,
                has_function_privilege('authenticated','public.shooting_definir(uuid,jsonb)','EXECUTE') as au,
                has_function_privilege('service_role','public.shooting_definir(uuid,jsonb)','EXECUTE') as sr,
                (select prosecdef from pg_proc where oid = 'public.shooting_definir(uuid,jsonb)'::regprocedure) as d`);
      expect(x).toEqual({ a: false, p: false, au: true, sr: true, d: true });
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Task 3 (LEITURA do Export): shooting_status / shooting_data sao NIVEL COR, lidos de controle_qualidade.shooting_variantes;
// a data escalar data_shooting (Fase 1) foi DESFEITA. Migration 20261216170000 (aplicada fora do teste com psql -f).
// ---------------------------------------------------------------------------------------------------------------------
describe.skipIf(!ehBancoLocal())("exportar_produtos — shooting por cor (leitura de shooting_variantes)", () => {
  let seq = 0;
  async function prod(c: Client): Promise<{ id: string; col: string }> {
    const col = `ZZ-SHCOR-${Date.now().toString(36)}${seq++}`;
    const f = await modeloInterno(c, { nome: `ZZ Shooting cor ${col}` });
    await c.query(`UPDATE public.modelos SET colecao = $2 WHERE id = $1`, [f.id, col]);
    return { id: f.id, col };
  }
  /** 2a variante (cor) no Tecido 1 -> a linha de cor de ordem 2 (mesmo padrao do exportar-grade). */
  async function segundaCor(c: Client, p: { id: string; col: string }): Promise<void> {
    const artigo = (await um<{ id: string }>(c, `SELECT artigo_id AS id FROM public.modelo_tecidos WHERE modelo_id = $1 AND numero = 1`, [p.id])).id;
    const mt = (await um<{ id: string }>(c, `SELECT id FROM public.modelo_tecidos WHERE modelo_id = $1 AND numero = 1`, [p.id])).id;
    const cor2 = (await um<{ id: string }>(c,
      `INSERT INTO public.cores (tenant_id, nome, sigla_sku) VALUES ($1, $2, 'ZQ') RETURNING id`, [T, `Verde ${p.col}`])).id;
    const vt2 = (await um<{ id: string }>(c,
      `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, nome_variante) VALUES ($1, $2, $3, 'Var2') RETURNING id`, [T, artigo, cor2])).id;
    await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 2)`, [mt, vt2]);
    await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 2, '{"40|M": 4}'::jsonb, 4)`, [p.id]);
  }
  async function cadCq(c: Client, modeloId: string, sv: unknown): Promise<string> {
    const cad = await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id`, [T, modeloId]);
    return (await um<{ id: string }>(c,
      `INSERT INTO public.controle_qualidade (tenant_id, cad_id, shooting_variantes) VALUES ($1, $2, $3::jsonb) RETURNING id`,
      [T, cad.id, JSON.stringify(sv)])).id;
  }
  async function exporta(c: Client, col: string, campos: string[], niveis: string[]): Promise<any> {
    return (await um<{ j: any }>(c, "select exportar_produtos($1, null, $2::text[], $3::text[], 50, 0) as j", [col, campos, niveis])).j;
  }
  const cores = (j: any): any[] => j.niveis["2"].slice(1); // 1o item do nivel 2 = linha do PAI; depois, 1 por COR

  it("nivel COR: shooting_status (foto) e shooting_data vem de shooting_variantes[ordem]; _cq_id/_variante_ordem presentes", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c);
      await segundaCor(c, p);
      const cq = await cadCq(c, p.id, { "1": { foto: true, data: "2026-12-05" }, "2": { foto: false } });
      const j = await exporta(c, p.col, ["nome", "cor_base", "shooting_status", "shooting_data"], ["2"]);
      expect(j.colunas).toEqual(["nome", "cor_base", "shooting_status", "shooting_data"]);
      expect(j.colunas).not.toContain("_cq_id");
      const cs = cores(j);
      expect(cs).toHaveLength(2);
      const v1 = cs.find((l: any) => l._variante_ordem === 1);
      const v2 = cs.find((l: any) => l._variante_ordem === 2);
      expect(v1.shooting_status).toBe("Sim");
      expect(v1.shooting_data).toBe("2026-12-05");
      expect(v1._cq_id).toBe(cq);
      expect(v2.shooting_status).toBe("Não");
      expect(v2.shooting_data).toBeNull();
      expect(v2).toHaveProperty("shooting_data");
      expect(v2._cq_id).toBe(cq);
    });
  });

  it("data sem foto: foto=false com data = Não + data; so shooting_data pedido tambem dispara a pre-carga", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c);
      await cadCq(c, p.id, { "1": { foto: false, data: "2026-12-09" } });
      const j = await exporta(c, p.col, ["nome", "shooting_data"], ["2"]);
      expect(cores(j)[0].shooting_data).toBe("2026-12-09");
      expect(cores(j)[0]._cq_id).not.toBeNull();
      const j2 = await exporta(c, p.col, ["nome", "shooting_status", "shooting_data"], ["2"]);
      expect(cores(j2)[0].shooting_status).toBe("Não");
      expect(cores(j2)[0].shooting_data).toBe("2026-12-09");
    });
  });

  it("nivel 1 (produto) NAO traz data escalar nem shooting por cor; data_shooting nao e mais campo do catalogo", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c);
      await cadCq(c, p.id, { "1": { foto: true, data: "2026-12-05" } });
      const j = await exporta(c, p.col, ["nome", "shooting_status", "shooting_data"], ["1"]);
      expect(j.niveis["1"]).toHaveLength(1);
      expect(j.niveis["1"][0]).not.toHaveProperty("data_shooting");
      expect(j.niveis["1"][0].shooting_data ?? null).toBeNull();
      expect(j.niveis["1"][0].shooting_status ?? null).toBeNull();
      expect(j.niveis["1"][0]).not.toHaveProperty("_cq_id");
      await c.query("SAVEPOINT inv_ds");
      await expect(exporta(c, p.col, ["nome", "data_shooting"], ["1"])).rejects.toThrow(/exportar_campo_invalido/);
      await c.query("ROLLBACK TO SAVEPOINT inv_ds");
    });
  });

  it("sem CQ (modelo sem cad): shooting_status = Não, shooting_data null, _cq_id null nas cores", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c);
      const j = await exporta(c, p.col, ["nome", "shooting_status", "shooting_data"], ["2"]);
      expect(cores(j)).toHaveLength(1);
      expect(cores(j)[0].shooting_status).toBe("Não");
      expect(cores(j)[0].shooting_data).toBeNull();
      expect(cores(j)[0]).toHaveProperty("_cq_id");
      expect(cores(j)[0]._cq_id).toBeNull();
    });
  });

  it("data invalida gravada a mao no jsonb vira null (so ISO yyyy-mm-dd sai); catalogo = tecido, shooting_status, shooting_data", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c);
      await cadCq(c, p.id, { "1": { foto: true, data: "05/12/2026" } });
      const j = await exporta(c, p.col, ["tecido", "shooting_status", "shooting_data"], ["2"]);
      expect(j.colunas).toEqual(["tecido", "shooting_status", "shooting_data"]);
      expect(cores(j)[0].shooting_status).toBe("Sim");
      expect(cores(j)[0].shooting_data).toBeNull();
    });
  });

  it("a funcao viva nao le mais modelos.data_shooting nem fotografado_variantes (Task 4 pode dropar a coluna)", async () => {
    await withTx(async (c) => {
      const d = await um<{ d: string }>(c,
        `select pg_get_functiondef('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean)'::regprocedure) as d`);
      expect(d.d).not.toContain("data_shooting");
      expect(d.d).not.toContain("fotografado_variantes");
      expect(d.d).toContain("shooting_variantes");
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Task 9 (VERIFICACAO ponta a ponta): shooting_definir -> _core do Export -> fotografado_variantes, e o MOTOR DE CQ REAL
// (_salvar_cq_core, que grava fotografado_variantes) NAO regride: o ramo B do gatilho projeta p/ shooting_variantes sem apagar
// nada que o shooting_definir gravou (datas preservadas). Ruling R1 (ponto de maior risco da frente).
// ---------------------------------------------------------------------------------------------------------------------
describe.skipIf(!ehBancoLocal())("shooting por cor — ponta a ponta + motor de CQ nao regride (Task 9)", () => {
  let seq = 0;
  async function prod(c: Client): Promise<{ id: string; col: string }> {
    const col = `ZZ-SHE2E-${Date.now().toString(36)}${seq++}`;
    const f = await modeloInterno(c, { nome: `ZZ Shooting e2e ${col}` });
    await c.query(`UPDATE public.modelos SET colecao = $2 WHERE id = $1`, [f.id, col]);
    return { id: f.id, col };
  }
  async function segundaCor(c: Client, p: { id: string; col: string }): Promise<void> {
    const artigo = (await um<{ id: string }>(c, `SELECT artigo_id AS id FROM public.modelo_tecidos WHERE modelo_id = $1 AND numero = 1`, [p.id])).id;
    const mt = (await um<{ id: string }>(c, `SELECT id FROM public.modelo_tecidos WHERE modelo_id = $1 AND numero = 1`, [p.id])).id;
    const cor2 = (await um<{ id: string }>(c,
      `INSERT INTO public.cores (tenant_id, nome, sigla_sku) VALUES ($1, $2, 'ZQ') RETURNING id`, [T, `Verde ${p.col}`])).id;
    const vt2 = (await um<{ id: string }>(c,
      `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, nome_variante) VALUES ($1, $2, $3, 'Var2') RETURNING id`, [T, artigo, cor2])).id;
    await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 2)`, [mt, vt2]);
    await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 2, '{"40|M": 4}'::jsonb, 4)`, [p.id]);
  }
  async function cadCq(c: Client, modeloId: string): Promise<{ cad: string; cq: string }> {
    const cad = (await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id`, [T, modeloId])).id;
    const cq = (await um<{ id: string }>(c,
      `INSERT INTO public.controle_qualidade (tenant_id, cad_id) VALUES ($1, $2) RETURNING id`, [T, cad])).id;
    return { cad, cq };
  }
  const estado = (c: Client, cq: string): Promise<{ fv: any; sv: any }> =>
    um(c, "select fotografado_variantes as fv, shooting_variantes as sv from controle_qualidade where id = $1", [cq]);
  const definir = async (c: Client, modelo: string, pv: unknown): Promise<any> =>
    (await um<{ j: any }>(c, "select public.shooting_definir($1, $2::jsonb) as j", [modelo, JSON.stringify(pv)])).j;
  const salvarCq = async (c: Client, cad: string, fotografado: unknown): Promise<any> =>
    (await um<{ j: any }>(c,
      "select public._salvar_cq_core($1, $2::jsonb, '[]'::jsonb, '[]'::jsonb, false, null) as j",
      [cad, JSON.stringify({ fotografado_variantes: fotografado })])).j;
  async function exporta(c: Client, col: string): Promise<any[]> {
    const j = (await um<{ j: any }>(c,
      "select exportar_produtos($1, null, $2::text[], $3::text[], 50, 0) as j",
      [col, ["nome", "cor_base", "shooting_status", "shooting_data"], ["2"]])).j;
    return j.niveis["2"].slice(1);
  }

  it("fluxo completo: shooting_definir({1:{foto,data}}) -> Export mostra Sim + 2026-12-05 na cor 1 (Nao/null na cor 2) -> fotografado_variantes[1]=true", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c);
      await segundaCor(c, p);
      const { cq } = await cadCq(c, p.id);
      const r = await definir(c, p.id, { "1": { foto: true, data: "2026-12-05" } });
      expect(r.status).toBe("ok");
      const e = await estado(c, cq);
      expect(e.sv).toEqual({ "1": { foto: true, data: "2026-12-05" } });
      expect(e.fv).toEqual({ "1": true });
      const cs = await exporta(c, p.col);
      const v1 = cs.find((l: any) => l._variante_ordem === 1);
      const v2 = cs.find((l: any) => l._variante_ordem === 2);
      expect(v1.shooting_status).toBe("Sim");
      expect(v1.shooting_data).toBe("2026-12-05");
      expect(v2.shooting_status).toBe("Não");
      expect(v2.shooting_data).toBeNull();
      // nivel 1 (produto): sem data escalar nem shooting
      const j1 = (await um<{ j: any }>(c,
        "select exportar_produtos($1, null, $2::text[], $3::text[], 50, 0) as j", [p.col, ["nome", "tecido"], ["1"]])).j;
      expect(JSON.stringify(j1)).not.toContain("data_shooting");
      expect(JSON.stringify(j1)).not.toContain("shooting_data");
    });
  });

  it("MOTOR DE CQ REAL (_salvar_cq_core): grava fotografado_variantes; o ramo B projeta p/ shooting_variantes e PRESERVA a data gravada por shooting_definir", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c);
      const { cad, cq } = await cadCq(c, p.id);
      await definir(c, p.id, { "1": { foto: true, data: "2026-12-05" } });
      // Lancamentos/CQ marca tambem a cor 2 (payload do motor: o mapa inteiro de fotografado_variantes)
      const r = await salvarCq(c, cad, { "1": true, "2": true });
      expect(r.cq_id).toBe(cq);
      let e = await estado(c, cq);
      expect(e.fv).toEqual({ "1": true, "2": true }); // o motor gravou o que mandou
      expect(e.sv).toEqual({ "1": { foto: true, data: "2026-12-05" }, "2": { foto: true } }); // data da cor 1 intacta
      // desmarca tudo: cor 1 (com data) fica {foto:false,data}; cor 2 (sem data) some
      await salvarCq(c, cad, {});
      e = await estado(c, cq);
      expect(e.fv).toEqual({});
      expect(e.sv).toEqual({ "1": { foto: false, data: "2026-12-05" } });
      // re-marca: a data volta junto com a foto
      await salvarCq(c, cad, { "1": true });
      e = await estado(c, cq);
      expect(e.sv).toEqual({ "1": { foto: true, data: "2026-12-05" } });
      expect(e.fv).toEqual({ "1": true });
    });
  });

  it("motor de CQ com o mesmo fotografado ja projetado NAO altera shooting_variantes; o Export le o resultado", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c);
      await segundaCor(c, p);
      const { cad, cq } = await cadCq(c, p.id);
      await definir(c, p.id, { "2": { foto: true, data: "2026-12-07" } });
      await salvarCq(c, cad, { "2": true });
      const e = await estado(c, cq);
      expect(e.sv).toEqual({ "2": { foto: true, data: "2026-12-07" } });
      const cs = await exporta(c, p.col);
      const v2 = cs.find((l: any) => l._variante_ordem === 2);
      expect(v2.shooting_status).toBe("Sim");
      expect(v2.shooting_data).toBe("2026-12-07");
    });
  });
});
