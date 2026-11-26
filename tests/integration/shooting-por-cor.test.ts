// Shooting por COR, Task 1 (BANCO): coluna controle_qualidade.shooting_variantes {ordem:{foto,data}} (fonte da verdade) + backfill
// idempotente + gatilho trg_zz_shooting_sync que mantem a legada fotografado_variantes sincronizada (bidirecional).
// Roda SO na copia local (txn revertida; a migration e aplicada fora do teste com psql -f).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { withTx, um, semJwt, USER_TESTE, ehBancoLocal } from "./db";
import { ROOT, T } from "./integracao-helpers";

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
