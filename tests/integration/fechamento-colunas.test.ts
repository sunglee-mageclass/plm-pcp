// Fechamento de custo e de preço (Task 1 — banco): 6 colunas em `modelos` (*_fechado_por/_em), 3 CHECKs de par, FK ON DELETE SET NULL,
// 2 permissões novas (criacao_planejamento:fechar_custo / :fechar_preco) com backfill, e "admin não fura" no front.
// Migration aplicada DENTRO da txn do teste (aplicarArquivo: sem BEGIN/COMMIT, nunca \i) e revertida. SÓ na cópia local (DDL em txn).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { PAGES_CATALOG } from "../../src/lib/permissions-catalog";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const RODA = hasDb && ehBancoLocal();
const MIG = "supabase/migrations/20261221100000_fechamento_colunas_permissoes.sql";
const DOWN = "supabase/rollback/20261221100000_fechamento_colunas_permissoes_down.sql";
const T = TENANT_TESTE;
const FECHAR_CUSTO = "criacao_planejamento:fechar_custo";
const FECHAR_PRECO = "criacao_planejamento:fechar_preco";

const COLUNAS: Array<[string, string]> = [
  ["custo_fechado_por", "uuid"],
  ["custo_fechado_em", "timestamp with time zone"],
  ["preco_varejo_fechado_por", "uuid"],
  ["preco_varejo_fechado_em", "timestamp with time zone"],
  ["preco_atacado_fechado_por", "uuid"],
  ["preco_atacado_fechado_em", "timestamp with time zone"],
];
const CHECKS = ["modelos_custo_fechado_par_chk", "modelos_preco_varejo_fechado_par_chk", "modelos_preco_atacado_fechado_par_chk"];

// UUIDs fixos dos usuários semeados (txn revertida)
const U = {
  custosPlan: "0c0c0c0c-0000-4000-8000-0000000f0001", // edita criacao_planejamento:custos
  custosDev: "0c0c0c0c-0000-4000-8000-0000000f0002", // edita criacao_desenvolvimento:custos
  precoVarejo: "0c0c0c0c-0000-4000-8000-0000000f0003", // edita preco_venda
  precoAtacado: "0c0c0c0c-0000-4000-8000-0000000f0004", // edita preco_atacado
  soVe: "0c0c0c0c-0000-4000-8000-0000000f0005", // só VÊ custos/preço (pode_editar=false)
  nada: "0c0c0c0c-0000-4000-8000-0000000f0006", // sem nada
  admin: "0c0c0c0c-0000-4000-8000-0000000f0007", // tenant_admin sem nenhuma linha
};
const PAPEL_CUSTO = "0c0c0c0c-0000-4000-8000-0000000fa001";
const PAPEL_PRECO = "0c0c0c0c-0000-4000-8000-0000000fa002";
const PAPEL_VE = "0c0c0c0c-0000-4000-8000-0000000fa003";

async function semeia(c: Client): Promise<void> {
  await semJwt(c, async () => {
    for (const [k, id] of Object.entries(U)) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
        [id, T, `${id}@teste`, `FC ${k}`],
      );
    }
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin'::app_role) ON CONFLICT DO NOTHING`, [U.admin]);
    const perm = async (u: string, pagina: string, ver: boolean, edt: boolean) =>
      c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver = excluded.pode_ver, pode_editar = excluded.pode_editar`,
        [u, T, pagina, ver, edt],
      );
    await perm(U.custosPlan, "criacao_planejamento:custos", true, true);
    await perm(U.custosDev, "criacao_desenvolvimento:custos", true, true);
    await perm(U.precoVarejo, "criacao_planejamento:preco_venda", true, true);
    await perm(U.precoAtacado, "criacao_planejamento:preco_atacado", true, true);
    await perm(U.soVe, "criacao_planejamento:custos", true, false);
    await perm(U.soVe, "criacao_planejamento:preco_venda", true, false);
    // papéis: o backfill também cobre papel_permissoes
    for (const [id, nome] of [[PAPEL_CUSTO, "FC custo"], [PAPEL_PRECO, "FC preco"], [PAPEL_VE, "FC ve"]]) {
      await c.query(`INSERT INTO public.papeis (id, tenant_id, nome) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING`, [id, T, nome]);
    }
    const pp = async (p: string, pagina: string, ver: boolean, edt: boolean) =>
      c.query(
        `INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (papel_id, pagina) DO UPDATE SET pode_ver = excluded.pode_ver, pode_editar = excluded.pode_editar`,
        [p, T, pagina, ver, edt],
      );
    await pp(PAPEL_CUSTO, "criacao_desenvolvimento:custos", true, true);
    await pp(PAPEL_PRECO, "criacao_planejamento:preco_atacado", true, true);
    await pp(PAPEL_VE, "criacao_planejamento:custos", true, false);
    await pp(PAPEL_VE, "criacao_planejamento:preco_venda", true, false);
  });
}

async function perm(c: Client, user: string, pagina: string): Promise<{ pode_ver: boolean; pode_editar: boolean } | null> {
  const r = await c.query(`SELECT pode_ver, pode_editar FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [user, pagina]);
  return (r.rows[0] as { pode_ver: boolean; pode_editar: boolean } | undefined) ?? null;
}
async function permPapel(c: Client, papel: string, pagina: string): Promise<{ pode_ver: boolean; pode_editar: boolean } | null> {
  const r = await c.query(`SELECT pode_ver, pode_editar FROM public.papel_permissoes WHERE papel_id = $1 AND pagina = $2`, [papel, pagina]);
  return (r.rows[0] as { pode_ver: boolean; pode_editar: boolean } | undefined) ?? null;
}
async function tenta(c: Client, sql: string, params: unknown[] = []): Promise<string> {
  await c.query("SAVEPOINT fc_t");
  try {
    await c.query(sql, params);
    return "PASSOU";
  } catch (e) {
    return `${(e as { code?: string }).code}`;
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT fc_t");
    await c.query("RELEASE SAVEPOINT fc_t");
  }
}
async function cardNovo(c: Client): Promise<string> {
  return (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'FC card', 'interno') RETURNING id`, [T])).id;
}

describe("fechamento — catálogo de permissões e admin não fura (sem banco)", () => {
  it("criacao_planejamento.sections tem fechar_custo e fechar_preco, logo após preco_atacado", () => {
    const pag = PAGES_CATALOG.flatMap((m) => m.pages).find((p) => p.key === "criacao_planejamento");
    const keys = (pag?.sections ?? []).map((s) => s.key);
    expect(keys).toContain(FECHAR_CUSTO);
    expect(keys).toContain(FECHAR_PRECO);
    expect(keys.indexOf(FECHAR_CUSTO)).toBe(keys.indexOf("criacao_planejamento:preco_atacado") + 1);
    expect(keys.indexOf(FECHAR_PRECO)).toBe(keys.indexOf(FECHAR_CUSTO) + 1);
    const rot = Object.fromEntries((pag?.sections ?? []).map((s) => [s.key, s.label]));
    expect(rot[FECHAR_CUSTO]).toBe("Fechar custo");
    expect(rot[FECHAR_PRECO]).toBe("Fechar preço");
  });

  it("useAuth: ehPaginaSemBypassAdmin inclui as 2 chaves novas (admin não fura)", () => {
    const src = readFileSync(ROOT + "src/hooks/useAuth.tsx", "utf8");
    const bloco = src.slice(src.indexOf("const ehPaginaSemBypassAdmin"), src.indexOf("const AuthContext"));
    expect(bloco).toContain(`"${FECHAR_CUSTO}"`);
    expect(bloco).toContain(`"${FECHAR_PRECO}"`);
  });
});

describe.skipIf(!RODA)("fechamento — colunas, CHECKs de par, FK e backfill (cópia local, txn revertida)", () => {
  it("6 colunas em modelos com o tipo certo, nullable, sem default", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG);
      for (const [col, tipo] of COLUNAS) {
        const r = await um<{ data_type: string; is_nullable: string; column_default: string | null }>(
          c,
          `SELECT data_type, is_nullable, column_default FROM information_schema.columns
            WHERE table_schema='public' AND table_name='modelos' AND column_name=$1`,
          [col],
        );
        expect(r, col).toBeTruthy();
        expect(r.data_type, col).toBe(tipo);
        expect(r.is_nullable, col).toBe("YES");
        expect(r.column_default, col).toBeNull();
      }
    });
  });

  it("FK dos 3 *_fechado_por → public.users(id) ON DELETE SET NULL", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG);
      const r = await c.query(
        `SELECT a.attname, f.confdeltype, f.confrelid::regclass::text AS alvo
           FROM pg_constraint f
           JOIN pg_attribute a ON a.attrelid = f.conrelid AND a.attnum = ANY (f.conkey)
          WHERE f.contype = 'f' AND f.conrelid = 'public.modelos'::regclass
            AND a.attname = ANY ($1::text[])
          ORDER BY a.attname`,
        [["custo_fechado_por", "preco_varejo_fechado_por", "preco_atacado_fechado_por"]],
      );
      expect(r.rows.map((x) => x.attname)).toEqual(["custo_fechado_por", "preco_atacado_fechado_por", "preco_varejo_fechado_por"]);
      for (const x of r.rows) {
        expect(x.confdeltype).toBe("n"); // n = SET NULL
        expect(x.alvo).toBe("users");
      }
    });
  });

  it("os 3 CHECKs de par existem e rejeitam *_por sem *_em (e o inverso); par completo e par vazio passam", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG);
      for (const nome of CHECKS) {
        const r = await c.query(`SELECT 1 FROM pg_constraint WHERE conrelid='public.modelos'::regclass AND conname=$1 AND contype='c'`, [nome]);
        expect(r.rowCount, nome).toBe(1);
      }
      const id = await cardNovo(c);
      const pares: Array<[string, string]> = [
        ["custo_fechado_por", "custo_fechado_em"],
        ["preco_varejo_fechado_por", "preco_varejo_fechado_em"],
        ["preco_atacado_fechado_por", "preco_atacado_fechado_em"],
      ];
      for (const [por, em] of pares) {
        expect(await tenta(c, `UPDATE public.modelos SET ${por} = $2 WHERE id = $1`, [id, USER_TESTE]), `${por} sem ${em}`).toBe("23514");
        expect(await tenta(c, `UPDATE public.modelos SET ${em} = now() WHERE id = $1`, [id]), `${em} sem ${por}`).toBe("23514");
        expect(await tenta(c, `UPDATE public.modelos SET ${por} = $2, ${em} = now() WHERE id = $1`, [id, USER_TESTE]), `par ${por}`).toBe("PASSOU");
        expect(await tenta(c, `UPDATE public.modelos SET ${por} = NULL, ${em} = NULL WHERE id = $1`, [id]), `par vazio ${por}`).toBe("PASSOU");
      }
      // card novo nasce sem nenhum fechamento
      const n = await um<{ n: number }>(
        c,
        `SELECT count(*)::int n FROM public.modelos WHERE id = $1 AND custo_fechado_por IS NULL AND preco_varejo_fechado_por IS NULL AND preco_atacado_fechado_por IS NULL`,
        [id],
      );
      expect(n.n).toBe(1);
    });
  });

  it("backfill: quem EDITA custos ganha fechar_custo; quem EDITA preço ganha fechar_preco; quem só vê / não tem nada não ganha", async () => {
    await withTx(async (c) => {
      await semeia(c);
      await aplicarArquivo(c, MIG);
      const ok = { pode_ver: true, pode_editar: true };
      // custos
      expect(await perm(c, U.custosPlan, FECHAR_CUSTO)).toEqual(ok);
      expect(await perm(c, U.custosDev, FECHAR_CUSTO)).toEqual(ok);
      expect(await perm(c, U.custosPlan, FECHAR_PRECO)).toBeNull();
      expect(await perm(c, U.custosDev, FECHAR_PRECO)).toBeNull();
      // preço (varejo OU atacado)
      expect(await perm(c, U.precoVarejo, FECHAR_PRECO)).toEqual(ok);
      expect(await perm(c, U.precoAtacado, FECHAR_PRECO)).toEqual(ok);
      expect(await perm(c, U.precoVarejo, FECHAR_CUSTO)).toBeNull();
      expect(await perm(c, U.precoAtacado, FECHAR_CUSTO)).toBeNull();
      // só vê → nada; sem nada → nada
      expect(await perm(c, U.soVe, FECHAR_CUSTO)).toBeNull();
      expect(await perm(c, U.soVe, FECHAR_PRECO)).toBeNull();
      expect(await perm(c, U.nada, FECHAR_CUSTO)).toBeNull();
      expect(await perm(c, U.nada, FECHAR_PRECO)).toBeNull();
      // papéis
      expect(await permPapel(c, PAPEL_CUSTO, FECHAR_CUSTO)).toEqual(ok);
      expect(await permPapel(c, PAPEL_CUSTO, FECHAR_PRECO)).toBeNull();
      expect(await permPapel(c, PAPEL_PRECO, FECHAR_PRECO)).toEqual(ok);
      expect(await permPapel(c, PAPEL_PRECO, FECHAR_CUSTO)).toBeNull();
      expect(await permPapel(c, PAPEL_VE, FECHAR_CUSTO)).toBeNull();
      expect(await permPapel(c, PAPEL_VE, FECHAR_PRECO)).toBeNull();
    });
  });

  it("admin NÃO fura: tenant_admin ganha as 2 chaves por linha explícita (ver+editar), como o preço", async () => {
    await withTx(async (c) => {
      await semeia(c);
      await aplicarArquivo(c, MIG);
      expect(await perm(c, U.admin, FECHAR_CUSTO)).toEqual({ pode_ver: true, pode_editar: true });
      expect(await perm(c, U.admin, FECHAR_PRECO)).toEqual({ pode_ver: true, pode_editar: true });
    });
  });

  it("idempotente: reaplicar não duplica nem desfaz o que a pessoa ajustou depois", async () => {
    await withTx(async (c) => {
      await semeia(c);
      await aplicarArquivo(c, MIG);
      // a pessoa retirou o editar do fechar_custo depois do deploy
      await semJwt(c, async () => {
        await c.query(`UPDATE public.user_permissions SET pode_editar = false WHERE user_id = $1 AND pagina = $2`, [U.custosPlan, FECHAR_CUSTO]);
      });
      await aplicarArquivo(c, MIG);
      expect(await perm(c, U.custosPlan, FECHAR_CUSTO)).toEqual({ pode_ver: true, pode_editar: false });
      const n = await um<{ n: number }>(c, `SELECT count(*)::int n FROM public.user_permissions WHERE user_id = $1 AND pagina = $2`, [U.custosPlan, FECHAR_CUSTO]);
      expect(n.n).toBe(1);
      const cols = await um<{ n: number }>(
        c,
        `SELECT count(*)::int n FROM information_schema.columns WHERE table_schema='public' AND table_name='modelos' AND column_name LIKE '%\\_fechado\\_%'`,
      );
      expect(cols.n).toBe(6);
    });
  });

  it("_down: remove CHECKs, colunas e as linhas das 2 chaves; recusa se há fechamento gravado sem a confirmação", async () => {
    await withTx(async (c) => {
      await semeia(c);
      await aplicarArquivo(c, MIG);
      // com fechamento gravado: recusa
      const id = await cardNovo(c);
      await c.query(`UPDATE public.modelos SET custo_fechado_por = $2, custo_fechado_em = now() WHERE id = $1`, [id, USER_TESTE]);
      await c.query("SAVEPOINT fc_down");
      let recusou = false;
      try {
        await aplicarArquivo(c, DOWN);
      } catch (e) {
        recusou = /fechamento_down/.test(String((e as Error).message));
        await c.query("ROLLBACK TO SAVEPOINT fc_down");
      }
      await c.query("RELEASE SAVEPOINT fc_down");
      expect(recusou).toBe(true);
      // com a confirmação do dono: volta mesmo com fechamento gravado
      await c.query("SET LOCAL app.confirmo_apagar_fechamento = 'sim'");
      await aplicarArquivo(c, DOWN);
      const cols = await um<{ n: number }>(
        c,
        `SELECT count(*)::int n FROM information_schema.columns WHERE table_schema='public' AND table_name='modelos' AND column_name LIKE '%\\_fechado\\_%'`,
      );
      expect(cols.n).toBe(0);
      const ch = await um<{ n: number }>(c, `SELECT count(*)::int n FROM pg_constraint WHERE conrelid='public.modelos'::regclass AND conname = ANY($1::text[])`, [CHECKS]);
      expect(ch.n).toBe(0);
      const lin = await um<{ n: number }>(
        c,
        `SELECT (SELECT count(*) FROM public.user_permissions WHERE pagina = ANY($1::text[])) + (SELECT count(*) FROM public.papel_permissoes WHERE pagina = ANY($1::text[])) AS n`,
        [[FECHAR_CUSTO, FECHAR_PRECO]],
      );
      expect(Number(lin.n)).toBe(0);
    });
  });
});
