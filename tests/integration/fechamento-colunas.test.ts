// Fechamento de custo e de preço (Task 1 — banco): 6 colunas em `modelos` (*_fechado_por_nome text SEM FK + *_fechado_em), 3 CHECKs de par,
// 2 permissões novas (criacao_planejamento:fechar_custo / :fechar_preco) com backfill, guarda de delegação e "admin não fura" no front.
// Migration aplicada DENTRO da txn do teste (aplicarArquivo: sem BEGIN/COMMIT, nunca \i) e revertida. SÓ na cópia local (DDL em txn).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { voltaLacradoSePreciso } from "./lacrado-helpers";
import { PAGES_CATALOG } from "../../src/lib/permissions-catalog";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const RODA = hasDb && ehBancoLocal();
const MIG = "supabase/migrations/20261221100000_fechamento_colunas_permissoes.sql";
const DOWN = "supabase/rollback/20261221100000_fechamento_colunas_permissoes_down.sql";
/**
 * Aplica a 100000 NESTA txn. Com a frente Lacrado viva (LACRADO_TXN=1: 469000 troca `_exige_delegacao_preco`) a guarda da 100000 (pino do md5) RECUSA:
 * LIFO — desfaz a frente ANTES (no-op sem ela).
 */
const aplicaMig = async (c: Client): Promise<void> => {
  await voltaLacradoSePreciso(c);
  await aplicarArquivo(c, MIG);
};
const T = TENANT_TESTE;
const FECHAR_CUSTO = "criacao_planejamento:fechar_custo";
const FECHAR_PRECO = "criacao_planejamento:fechar_preco";
const FECHAR_LACRADO = "criacao_planejamento:fechar_lacrado"; // 5ª chave sem bypass de admin (frente Lacrado, dez/2026)

const COLUNAS: Array<[string, string]> = [
  ["custo_fechado_por_nome", "text"],
  ["custo_fechado_em", "timestamp with time zone"],
  ["preco_varejo_fechado_por_nome", "text"],
  ["preco_varejo_fechado_em", "timestamp with time zone"],
  ["preco_atacado_fechado_por_nome", "text"],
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
    // Lacrado (dez/2026): a 3ª chave de fechamento entra logo depois de fechar_preco, com o rótulo da tela.
    expect(keys).toContain(FECHAR_LACRADO);
    expect(keys.indexOf(FECHAR_LACRADO)).toBe(keys.indexOf(FECHAR_PRECO) + 1);
    expect(rot[FECHAR_LACRADO]).toBe("Fechar/reabrir lacrado");
  });

  it("useAuth: ehPaginaSemBypassAdmin inclui as 2 chaves novas (admin não fura)", () => {
    const src = readFileSync(ROOT + "src/hooks/useAuth.tsx", "utf8");
    const bloco = src.slice(src.indexOf("const ehPaginaSemBypassAdmin"), src.indexOf("const AuthContext"));
    expect(bloco).toContain(`"${FECHAR_CUSTO}"`);
    expect(bloco).toContain(`"${FECHAR_PRECO}"`);
    expect(bloco).toContain(`"${FECHAR_LACRADO}"`); // a 5ª: Lacrado
  });
});

describe.skipIf(!RODA)("fechamento — colunas, CHECKs de par, FK e backfill (cópia local, txn revertida)", () => {
  it("6 colunas em modelos com o tipo certo, nullable, sem default", async () => {
    await withTx(async (c) => {
      await aplicaMig(c);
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

  it("SEM FK nas colunas de fechamento (o fechador é só texto)", async () => {
    await withTx(async (c) => {
      await aplicaMig(c);
      const r = await c.query(
        `SELECT conname FROM pg_constraint f
          WHERE f.contype = 'f' AND f.conrelid = 'public.modelos'::regclass
            AND f.conkey && ARRAY(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.modelos'::regclass AND attname LIKE '%\\_fechado\\_%')`,
      );
      expect(r.rowCount).toBe(0);
    });
  });

  it("os 3 CHECKs de par existem e rejeitam *_por sem *_em (e o inverso); par completo e par vazio passam", async () => {
    await withTx(async (c) => {
      await aplicaMig(c);
      for (const nome of CHECKS) {
        const r = await c.query(`SELECT 1 FROM pg_constraint WHERE conrelid='public.modelos'::regclass AND conname=$1 AND contype='c'`, [nome]);
        expect(r.rowCount, nome).toBe(1);
      }
      const id = await cardNovo(c);
      const pares: Array<[string, string]> = [
        ["custo_fechado_por_nome", "custo_fechado_em"],
        ["preco_varejo_fechado_por_nome", "preco_varejo_fechado_em"],
        ["preco_atacado_fechado_por_nome", "preco_atacado_fechado_em"],
      ];
      for (const [por, em] of pares) {
        expect(await tenta(c, `UPDATE public.modelos SET ${por} = $2 WHERE id = $1`, [id, "Maria"]), `${por} sem ${em}`).toBe("23514");
        expect(await tenta(c, `UPDATE public.modelos SET ${em} = now() WHERE id = $1`, [id]), `${em} sem ${por}`).toBe("23514");
        expect(await tenta(c, `UPDATE public.modelos SET ${por} = $2, ${em} = now() WHERE id = $1`, [id, "Maria"]), `par ${por}`).toBe("PASSOU");
        expect(await tenta(c, `UPDATE public.modelos SET ${por} = NULL, ${em} = NULL WHERE id = $1`, [id]), `par vazio ${por}`).toBe("PASSOU");
      }
      // card novo nasce sem nenhum fechamento
      const n = await um<{ n: number }>(
        c,
        `SELECT count(*)::int n FROM public.modelos WHERE id = $1 AND custo_fechado_em IS NULL AND preco_varejo_fechado_em IS NULL AND preco_atacado_fechado_em IS NULL`,
        [id],
      );
      expect(n.n).toBe(1);
    });
  });

  it("backfill: quem EDITA custos ganha fechar_custo; quem EDITA preço ganha fechar_preco; quem só vê / não tem nada não ganha", async () => {
    await withTx(async (c) => {
      await semeia(c);
      await aplicaMig(c);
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
      await aplicaMig(c);
      expect(await perm(c, U.admin, FECHAR_CUSTO)).toEqual({ pode_ver: true, pode_editar: true });
      expect(await perm(c, U.admin, FECHAR_PRECO)).toEqual({ pode_ver: true, pode_editar: true });
    });
  });

  it("idempotente: reaplicar não duplica nem desfaz o que a pessoa ajustou depois", async () => {
    await withTx(async (c) => {
      await semeia(c);
      await aplicaMig(c);
      // a pessoa retirou o editar do fechar_custo depois do deploy
      await semJwt(c, async () => {
        await c.query(`UPDATE public.user_permissions SET pode_editar = false WHERE user_id = $1 AND pagina = $2`, [U.custosPlan, FECHAR_CUSTO]);
      });
      await aplicaMig(c);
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

  it("excluir um usuário que fechou um card NÃO falha; o card continua fechado (data e nome permanecem)", async () => {
    await withTx(async (c) => {
      await semeia(c);
      await aplicaMig(c);
      const id = await cardNovo(c);
      await c.query(
        `UPDATE public.modelos SET custo_fechado_por_nome = $2, custo_fechado_em = '2026-12-01T10:00:00Z',
                preco_varejo_fechado_por_nome = $2, preco_varejo_fechado_em = '2026-12-01T10:00:00Z' WHERE id = $1`,
        [id, "FC fechador"],
      );
      await semJwt(c, async () => {
        await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U.nada]);
        await c.query(`DELETE FROM public.users WHERE id = $1`, [U.nada]); // o caminho real de excluir usuário (DELETE direto, sem replica)
      });
      const r = await um<{ cn: string; ce: Date; pn: string; pe: Date }>(
        c,
        `SELECT custo_fechado_por_nome cn, custo_fechado_em ce, preco_varejo_fechado_por_nome pn, preco_varejo_fechado_em pe FROM public.modelos WHERE id = $1`,
        [id],
      );
      expect(r.cn).toBe("FC fechador");
      expect(r.pn).toBe("FC fechador");
      expect(r.ce).not.toBeNull();
      expect(r.pe).not.toBeNull();
    });
  });

  it("_down: remove CHECKs, colunas e as linhas das 2 chaves; recusa se há fechamento gravado sem a confirmação", async () => {
    await withTx(async (c) => {
      await semeia(c);
      await aplicaMig(c);
      // com fechamento gravado: recusa
      const id = await cardNovo(c);
      await c.query(`UPDATE public.modelos SET custo_fechado_por_nome = $2, custo_fechado_em = now() WHERE id = $1`, [id, "Maria"]);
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

// ---- Delegação das 2 chaves novas (admin não fura: só quem TEM EDITAR da chave concede/retira) ----
const U_ADM = "0c0c0c0c-0000-4000-8000-0000000f0101"; // tenant_admin criado DEPOIS do backfill: sem linha de fechar_*
const U_ALVO = "0c0c0c0c-0000-4000-8000-0000000f0102";
const SET_PERMS = `SELECT public.set_user_permissions($1::uuid, $2::uuid, $3::jsonb)`;
const SALVAR_PAPEL = `SELECT public.salvar_papel(NULL::uuid, $1::uuid, 'FC papel deleg', NULL, $2::jsonb)`;
const linhas = (...pg: string[]) => JSON.stringify(pg.map((pagina) => ({ pagina, pode_ver: true, pode_editar: true })));

async function criaAdminEAlvo(c: Client, papel: "tenant_admin" | "super_admin", fechar: string[]): Promise<void> {
  await semJwt(c, async () => {
    for (const id of [U_ADM, U_ALVO]) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'FC deleg', 'user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, papel_id = null`,
        [id, T, `${id}@teste`],
      );
    }
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = ANY($1::uuid[])`, [[U_ADM, U_ALVO]]);
    await c.query(`DELETE FROM public.user_roles WHERE user_id = $1 AND role IN ('tenant_admin','super_admin')`, [U_ADM]);
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, $2::app_role) ON CONFLICT DO NOTHING`, [U_ADM, papel]);
    for (const pagina of fechar) {
      await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`, [U_ADM, T, pagina]);
    }
  });
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U_ADM, role: "authenticated" })]);
}

describe.skipIf(!RODA)("fechamento — delegação das chaves fechar_custo/fechar_preco (não dá o que não tem)", () => {
  it("tenant_admin SEM a chave: conceder (ou retirar) fechar_custo/fechar_preco é recusado (42501 preco_sem_delegacao) — set_user_permissions e salvar_papel", async () => {
    await withTx(async (c) => {
      await aplicaMig(c);
      await criaAdminEAlvo(c, "tenant_admin", []);
      for (const k of [FECHAR_CUSTO, FECHAR_PRECO]) {
        const r = await tenta(c, SET_PERMS, [U_ALVO, T, linhas("criacao_planejamento", k)]);
        expect(r, k).toBe("42501");
        const rp = await tenta(c, SALVAR_PAPEL, [T, linhas(k)]);
        expect(rp, `papel ${k}`).toBe("42501");
      }
      // outra tela sem mexer nas chaves: passa
      expect(await tenta(c, SET_PERMS, [U_ALVO, T, linhas("criacao_planejamento")])).toBe("PASSOU");
      // retirar: alvo que JÁ tem a chave (dada pelo super) — admin sem ela não consegue tirar, mas reenviar inalterada passa
      await semJwt(c, () => c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)`, [U_ALVO, T, FECHAR_CUSTO]));
      expect(await tenta(c, SET_PERMS, [U_ALVO, T, linhas(FECHAR_CUSTO)])).toBe("PASSOU");
      expect(await tenta(c, SET_PERMS, [U_ALVO, T, linhas("criacao_planejamento")])).toBe("42501");
    });
  });

  it("mensagem cita a chave; quem TEM EDITAR de fechar_custo concede fechar_custo, mas não fechar_preco", async () => {
    await withTx(async (c) => {
      await aplicaMig(c);
      await criaAdminEAlvo(c, "tenant_admin", [FECHAR_CUSTO]);
      await c.query("SAVEPOINT fc_m");
      let msg = "";
      try {
        await c.query(SET_PERMS, [U_ALVO, T, linhas(FECHAR_PRECO)]);
      } catch (e) {
        msg = (e as Error).message;
        await c.query("ROLLBACK TO SAVEPOINT fc_m");
      }
      await c.query("RELEASE SAVEPOINT fc_m");
      expect(msg).toMatch(/preco_sem_delegacao: criacao_planejamento:fechar_preco/);
      expect(await tenta(c, SET_PERMS, [U_ALVO, T, linhas(FECHAR_CUSTO)])).toBe("PASSOU");
      expect(await tenta(c, SALVAR_PAPEL, [T, linhas(FECHAR_CUSTO)])).toBe("PASSOU");
      expect(await tenta(c, SALVAR_PAPEL, [T, linhas(FECHAR_PRECO)])).toBe("42501");
    });
  });

  it("super admin concede qualquer uma sempre; tenant_admin do backfill (tem as 2) concede as 2", async () => {
    await withTx(async (c) => {
      await semeia(c); // U.admin = tenant_admin ANTES da migration -> o backfill dá as 2 chaves
      await aplicaMig(c);
      await criaAdminEAlvo(c, "super_admin", []);
      expect(await tenta(c, SET_PERMS, [U_ALVO, T, linhas(FECHAR_CUSTO, FECHAR_PRECO)])).toBe("PASSOU");
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.admin, role: "authenticated" })]);
      expect(await tenta(c, SET_PERMS, [U_ALVO, T, linhas(FECHAR_CUSTO, FECHAR_PRECO)])).toBe("PASSOU");
    });
  });

  it("_exige_delegacao_preco: texto de antes (409b4cf8) -> depois (fd8ea531) -> _down devolve o de antes; EXECUTE revogado; 2 chaves de preço seguem valendo", async () => {
    await withTx(async (c) => {
      const md5Fn = async () => (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef('public._exige_delegacao_preco(jsonb,jsonb)'::regprocedure)) m`)).m;
      const antes = await md5Fn();
      await aplicaMig(c);
      expect(await md5Fn()).toBe("fd8ea531be3a4a7d18ac8323885f3c66");
      const r = await um<{ a: boolean; b: boolean }>(c, `SELECT has_function_privilege('anon','public._exige_delegacao_preco(jsonb,jsonb)','EXECUTE') a, has_function_privilege('authenticated','public._exige_delegacao_preco(jsonb,jsonb)','EXECUTE') b`);
      expect(r).toEqual({ a: false, b: false });
      await criaAdminEAlvo(c, "tenant_admin", []);
      expect(await tenta(c, SET_PERMS, [U_ALVO, T, linhas("criacao_planejamento:preco_venda")])).toBe("42501"); // preço segue guardado
      await semJwt(c, () => aplicarArquivo(c, DOWN));
      if (antes === "409b4cf8b14718504215e13e1c0d1e28") expect(await md5Fn()).toBe(antes);
    });
  });
});
