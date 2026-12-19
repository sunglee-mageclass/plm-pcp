// Fechamento de custo e de preço (Task 2 — banco): 4 RPCs DEFINER (wrapper + _core) — fechar_custo / reabrir_custo / fechar_preco(_canal) / reabrir_preco(_canal).
// Aplica a migration da Task 1 (colunas + permissões) E a desta task DENTRO da txn do teste (aplicarArquivo: sem BEGIN/COMMIT, nunca \i), só na cópia
// local, e roda as chamadas como o PAPEL `authenticated` com JWT de usuário comum (SET LOCAL ROLE), como os testes seg-*. Tudo revertido.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { voltaLacradoSePreciso } from "./lacrado-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MIG1 = "supabase/migrations/20261221100000_fechamento_colunas_permissoes.sql";
const MIG2 = "supabase/migrations/20261221110000_fechamento_rpcs.sql";
const DOWN2 = "supabase/rollback/20261221110000_fechamento_rpcs_down.sql";
const FECHAR_CUSTO = "criacao_planejamento:fechar_custo";
const FECHAR_PRECO = "criacao_planejamento:fechar_preco";

const U = {
  tudo: "0c0c0c0c-0000-4000-8000-0000000e0001", // página Planejamento + fechar_custo + fechar_preco
  semChaves: "0c0c0c0c-0000-4000-8000-0000000e0002", // página Planejamento, SEM as 2 chaves
  soCusto: "0c0c0c0c-0000-4000-8000-0000000e0003", // página + fechar_custo (sem fechar_preco)
  soPreco: "0c0c0c0c-0000-4000-8000-0000000e0004", // página + fechar_preco (sem fechar_custo)
  soVe: "0c0c0c0c-0000-4000-8000-0000000e0005", // página + chaves só com pode_ver (sem editar)
  semPagina: "0c0c0c0c-0000-4000-8000-0000000e0006", // as 2 chaves, mas SEM a página Planejamento
  admin: "0c0c0c0c-0000-4000-8000-0000000e0007", // tenant_admin sem linha das chaves (admin NÃO fura)
  superAdm: "0c0c0c0c-0000-4000-8000-0000000e0008", // super admin (fura)
  outraLoja: "0c0c0c0c-0000-4000-8000-0000000e0009", // tem tudo, mas em OUTRA loja
};
const NOME_TUDO = "Fechador Teste";

async function semeia(c: Client, outraLoja: string): Promise<void> {
  await semJwt(c, async () => {
    for (const [k, id] of Object.entries(U)) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id, nome = excluded.nome`,
        [id, k === "outraLoja" ? outraLoja : T, `${id}@teste`, k === "tudo" ? NOME_TUDO : `FR ${k}`],
      );
    }
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'tenant_admin'::app_role) ON CONFLICT DO NOTHING`, [U.admin]);
    await c.query(`INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'super_admin'::app_role) ON CONFLICT DO NOTHING`, [U.superAdm]);
    const perm = async (u: string, tenant: string, pagina: string, ver: boolean, edt: boolean) =>
      c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver = excluded.pode_ver, pode_editar = excluded.pode_editar`,
        [u, tenant, pagina, ver, edt],
      );
    for (const u of [U.tudo, U.semChaves, U.soCusto, U.soPreco, U.soVe, U.admin, U.superAdm]) await perm(u, T, "criacao_planejamento", true, true);
    await perm(U.outraLoja, outraLoja, "criacao_planejamento", true, true);
    for (const u of [U.tudo, U.semPagina]) {
      await perm(u, T, FECHAR_CUSTO, true, true);
      await perm(u, T, FECHAR_PRECO, true, true);
    }
    await perm(U.outraLoja, outraLoja, FECHAR_CUSTO, true, true);
    await perm(U.outraLoja, outraLoja, FECHAR_PRECO, true, true);
    await perm(U.soCusto, T, FECHAR_CUSTO, true, true);
    await perm(U.soPreco, T, FECHAR_PRECO, true, true);
    await perm(U.soVe, T, FECHAR_CUSTO, true, false);
    await perm(U.soVe, T, FECHAR_PRECO, true, false);
  });
}

async function aplica(c: Client): Promise<string> {
  await voltaLacradoSePreciso(c); // frente Lacrado viva (LACRADO_TXN): a guarda da 100000 (md5 de _exige_delegacao_preco) recusa — LIFO, desfaz ANTES (no-op sem ela)
  await aplicarArquivo(c, MIG1);
  await aplicarArquivo(c, MIG2);
  const outra = (await um<{ id: string }>(c, `SELECT t.id FROM public.tenants t JOIN public.tenant_config tc ON tc.tenant_id = t.id
      WHERE t.id <> $1 AND coalesce((tc.modules->>'criacao')::boolean, true) ORDER BY t.id LIMIT 1`, [T])).id;
  await semeia(c, outra);
  return outra;
}

async function cardNovo(c: Client, tenant: string = T): Promise<string> {
  // O INSERT enfileira o card em custo_recalculo_fila; o processador adiado so roda no COMMIT (que a txn do teste nunca faz). Esvazia a fila
  // do card aqui = o estado "recalculo ja processado" - fechar_custo recusa card com linha na fila (custo_pendente).
  return semJwt(c, async () => {
    const id = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'FR card', 'interno') RETURNING id`, [tenant])).id;
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
    return id;
  });
}

/** Estado de fechamento do card (lido como postgres). */
async function estado(c: Client, id: string) {
  return semJwt(c, async () =>
    um<{
      ce: Date | null; cn: string | null; ve: Date | null; vn: string | null; ae: Date | null; an: string | null; rev: number;
    }>(
      c,
      `SELECT custo_fechado_em ce, custo_fechado_por_nome cn, preco_varejo_fechado_em ve, preco_varejo_fechado_por_nome vn,
              preco_atacado_fechado_em ae, preco_atacado_fechado_por_nome an, rev FROM public.modelos WHERE id = $1`,
      [id],
    ),
  );
}
/** Semeia fechamentos direto (como postgres). `null` = aberto. */
async function semeiaFechado(c: Client, id: string, f: { custo?: boolean; varejo?: boolean; atacado?: boolean }): Promise<void> {
  await semJwt(c, async () => {
    const ts = "2026-01-02T03:04:05Z";
    await c.query(
      `UPDATE public.modelos SET
         custo_fechado_em = $2::timestamptz, custo_fechado_por_nome = $3,
         preco_varejo_fechado_em = $4::timestamptz, preco_varejo_fechado_por_nome = $5,
         preco_atacado_fechado_em = $6::timestamptz, preco_atacado_fechado_por_nome = $7 WHERE id = $1`,
      [id, f.custo ? ts : null, f.custo ? "Antigo C" : null, f.varejo ? ts : null, f.varejo ? "Antigo V" : null, f.atacado ? ts : null, f.atacado ? "Antigo A" : null],
    );
  });
}

type Res = { ok: true; rows: unknown[] } | { ok: false; code: string; msg: string };
/** Chama como o PAPEL authenticated com o JWT do usuário (PostgREST real). Sempre volta ao savepoint — o estado só muda se `manter`. */
async function chama(c: Client, user: string | null, sql: string, params: unknown[] = [], manter = false): Promise<Res> {
  await c.query("SAVEPOINT fr_chama");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    if (!manter) await c.query("ROLLBACK TO SAVEPOINT fr_chama");
    await c.query("RELEASE SAVEPOINT fr_chama");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT fr_chama");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT fr_chama");
    return { ok: false, code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
  }
}
const fc = (user: string | null, c: Client, id: string, manter = true) => chama(c, user, `SELECT public.fechar_custo($1::uuid)`, [id], manter);
const rc = (user: string | null, c: Client, id: string, manter = true) => chama(c, user, `SELECT public.reabrir_custo($1::uuid)`, [id], manter);
const fp = (user: string | null, c: Client, id: string, canal: string, manter = true) => chama(c, user, `SELECT public.fechar_preco($1::uuid, $2::text)`, [id, canal], manter);
const rp = (user: string | null, c: Client, id: string, canal: string, manter = true) => chama(c, user, `SELECT public.reabrir_preco($1::uuid, $2::text)`, [id, canal], manter);
function erro(r: Res): { code: string; msg: string } {
  if (r.ok) throw new Error("esperava erro, mas passou");
  return r;
}
function sucesso(r: Res): void {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
}

describe.skipIf(!RODA)("fechamento — RPCs fechar/reabrir custo e preço (cópia local, txn revertida, papel authenticated)", () => {
  it("fechar_custo grava em + nome de quem fechou (par completo, nome vem de users)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      expect((await estado(c, id)).ce).toBeNull();
      sucesso(await fc(U.tudo, c, id));
      const e = await estado(c, id);
      expect(e.ce).not.toBeNull();
      expect(e.cn).toBe(NOME_TUDO);
      // preços intocados
      expect(e.ve).toBeNull();
      expect(e.vn).toBeNull();
      expect(e.ae).toBeNull();
      expect(e.an).toBeNull();
    });
  });

  it("fechar_custo sem a permissão fechar_custo = 42501 fechar_sem_permissao: custo (e nada grava) — inclui admin, só-ver, só-fechar_preco", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      for (const [k, u] of [["semChaves", U.semChaves], ["soPreco", U.soPreco], ["soVe", U.soVe], ["admin(nao fura)", U.admin]] as const) {
        const e = erro(await fc(u, c, id));
        expect(e.code, k).toBe("42501");
        expect(e.msg, k).toBe("fechar_sem_permissao: custo");
        expect(e.msg).toMatch(/^[\x20-\x7e]*$/); // ASCII
      }
      expect((await estado(c, id)).ce).toBeNull();
      // super admin fura
      sucesso(await fc(U.superAdm, c, id));
      expect((await estado(c, id)).ce).not.toBeNull();
    });
  });

  it("portão comum: sem login, sem a página Planejamento, módulo Criação desligado, modelo inexistente / de outra loja", async () => {
    await withTx(async (c) => {
      const outra = await aplica(c);
      const id = await cardNovo(c);
      const idOutra = await cardNovo(c, outra);
      // sem login
      let e = erro(await fc(null, c, id));
      expect(e.code).toBe("42501");
      expect(e.msg).toBe("Nao autenticado");
      // tem as chaves, mas sem a página
      e = erro(await fc(U.semPagina, c, id));
      expect(e.code).toBe("42501");
      expect(e.msg).toMatch(/^sem_permissao_pagina: criacao_planejamento/);
      // modelo inexistente
      e = erro(await fc(U.tudo, c, "00000000-0000-4000-8000-00000000dead"));
      expect(e.code).toBe("P0002");
      expect(e.msg).toBe("nao_encontrado: modelo");
      // modelo de OUTRA loja (para quem tem tudo na loja teste) = mesmo erro, nada grava
      e = erro(await fc(U.tudo, c, idOutra));
      expect(e.code).toBe("P0002");
      expect(e.msg).toBe("nao_encontrado: modelo");
      for (const r of [await rc(U.tudo, c, idOutra), await fp(U.tudo, c, idOutra, "varejo"), await rp(U.tudo, c, idOutra, "atacado")]) {
        expect(erro(r).msg).toBe("nao_encontrado: modelo");
      }
      expect((await estado(c, idOutra)).ce).toBeNull();
      // o usuário da outra loja fecha o card DELE, mas não o da loja teste
      sucesso(await fc(U.outraLoja, c, idOutra));
      expect(erro(await fc(U.outraLoja, c, id)).msg).toBe("nao_encontrado: modelo");
      // módulo Criação desligado (usuário comum, módulo desligado SEM claims na txn — MOD-1)
      await semJwt(c, async () => {
        await c.query(`UPDATE public.tenant_config SET modules = jsonb_set(coalesce(modules,'{}'::jsonb), '{criacao}', 'false') WHERE tenant_id = $1`, [T]);
      });
      e = erro(await fc(U.tudo, c, id));
      expect(e.code).toBe("42501");
      expect(e.msg).toBe("modulo_desligado: criacao");
    });
  });

  it("fechar_custo é idempotente: fechar já fechado = no-op (mantém quando/quem originais, não sobe o rev)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await semeiaFechado(c, id, { custo: true });
      const antes = await estado(c, id);
      sucesso(await fc(U.tudo, c, id));
      const depois = await estado(c, id);
      expect(depois.ce?.toISOString()).toBe(antes.ce?.toISOString());
      expect(depois.cn).toBe("Antigo C");
      expect(depois.rev).toBe(antes.rev);
      // e fechar duas vezes seguidas dá o mesmo estado
      const id2 = await cardNovo(c);
      sucesso(await fc(U.tudo, c, id2));
      const a = await estado(c, id2);
      sucesso(await fc(U.tudo, c, id2));
      const b = await estado(c, id2);
      expect(b).toEqual(a);
    });
  });

  it("reabrir_custo limpa o custo E os 2 preços, juntos (na mesma chamada)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await semeiaFechado(c, id, { custo: true, varejo: true, atacado: true });
      sucesso(await rc(U.tudo, c, id));
      const e = await estado(c, id);
      expect([e.ce, e.cn, e.ve, e.vn, e.ae, e.an]).toEqual([null, null, null, null, null, null]);
      // só o custo + varejo fechados: reabrir custo limpa os dois
      const id2 = await cardNovo(c);
      await semeiaFechado(c, id2, { custo: true, varejo: true });
      sucesso(await rc(U.tudo, c, id2));
      const e2 = await estado(c, id2);
      expect([e2.ce, e2.ve, e2.ae]).toEqual([null, null, null]);
    });
  });

  it("reabrir_custo exige fechar_custo (quem só tem fechar_preco não reabre e nada muda); com a permissão reabre mesmo custo já aberto (no-op)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await semeiaFechado(c, id, { custo: true, varejo: true });
      const e = erro(await rc(U.soPreco, c, id));
      expect(e.code).toBe("42501");
      expect(e.msg).toBe("fechar_sem_permissao: custo");
      const s = await estado(c, id);
      expect(s.ce).not.toBeNull();
      expect(s.ve).not.toBeNull();
      // custo já aberto: reabrir = no-op sem erro, rev não sobe
      const id2 = await cardNovo(c);
      const r0 = (await estado(c, id2)).rev;
      sucesso(await rc(U.tudo, c, id2));
      expect((await estado(c, id2)).rev).toBe(r0);
    });
  });

  it("fechar_preco com o custo ABERTO = P0001 custo_nao_fechado (ASCII); nada grava", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      for (const canal of ["varejo", "atacado"]) {
        const e = erro(await fp(U.tudo, c, id, canal));
        expect(e.code).toBe("P0001");
        expect(e.msg).toBe("custo_nao_fechado");
      }
      const s = await estado(c, id);
      expect([s.ve, s.vn, s.ae, s.an]).toEqual([null, null, null, null]);
    });
  });

  it("fechar_preco com o custo fechado grava SÓ o par do canal (varejo e atacado independentes); idempotente", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      sucesso(await fc(U.tudo, c, id));
      sucesso(await fp(U.tudo, c, id, "varejo"));
      let e = await estado(c, id);
      expect(e.ve).not.toBeNull();
      expect(e.vn).toBe(NOME_TUDO);
      expect(e.ae).toBeNull();
      expect(e.an).toBeNull();
      expect(e.ce).not.toBeNull(); // custo segue fechado
      sucesso(await fp(U.tudo, c, id, "atacado"));
      e = await estado(c, id);
      expect(e.ae).not.toBeNull();
      expect(e.an).toBe(NOME_TUDO);
      // idempotente: fechar de novo não muda quando/quem nem sobe o rev
      await semeiaFechado(c, id, { custo: true, varejo: true, atacado: true });
      const antes = await estado(c, id);
      sucesso(await fp(U.tudo, c, id, "varejo"));
      sucesso(await fp(U.tudo, c, id, "atacado"));
      const depois = await estado(c, id);
      expect(depois).toEqual(antes);
      expect(depois.vn).toBe("Antigo V");
      expect(depois.an).toBe("Antigo A");
    });
  });

  it("canal inválido (fechar e reabrir) = P0001 canal_invalido, antes de olhar o card", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      sucesso(await fc(U.tudo, c, id));
      for (const canal of ["", "VAREJO", "varejo ", "ambos", "x"]) {
        const e1 = erro(await fp(U.tudo, c, id, canal));
        expect([e1.code, e1.msg], `fechar ${canal}`).toEqual(["P0001", "canal_invalido"]);
        const e2 = erro(await rp(U.tudo, c, id, canal));
        expect([e2.code, e2.msg], `reabrir ${canal}`).toEqual(["P0001", "canal_invalido"]);
      }
      expect(erro(await chama(c, U.tudo, `SELECT public.fechar_preco($1::uuid, NULL)`, [id])).msg).toBe("canal_invalido");
      expect(erro(await chama(c, U.tudo, `SELECT public.reabrir_preco($1::uuid, NULL)`, [id])).msg).toBe("canal_invalido");
    });
  });

  it("fechar_preco / reabrir_preco exigem fechar_preco (não fechar_custo)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await semeiaFechado(c, id, { custo: true });
      for (const u of [U.semChaves, U.soCusto, U.soVe, U.admin]) {
        const e = erro(await fp(u, c, id, "varejo"));
        expect([e.code, e.msg]).toEqual(["42501", "fechar_sem_permissao: preco"]);
      }
      expect((await estado(c, id)).ve).toBeNull();
      // quem tem só fechar_preco fecha o preço (com custo já fechado por outro) e reabre o preço, mas NÃO mexe no custo
      sucesso(await fp(U.soPreco, c, id, "atacado"));
      expect((await estado(c, id)).ae).not.toBeNull();
      for (const u of [U.semChaves, U.soCusto, U.soVe, U.admin]) {
        const e = erro(await rp(u, c, id, "atacado"));
        expect([e.code, e.msg]).toEqual(["42501", "fechar_sem_permissao: preco"]);
      }
      sucesso(await rp(U.soPreco, c, id, "atacado"));
      expect((await estado(c, id)).ae).toBeNull();
      expect((await estado(c, id)).ce).not.toBeNull();
      expect(erro(await rc(U.soPreco, c, id)).msg).toBe("fechar_sem_permissao: custo");
      // super admin fura
      sucesso(await fp(U.superAdm, c, id, "varejo"));
      expect((await estado(c, id)).ve).not.toBeNull();
    });
  });

  it("reabrir_preco limpa SÓ o par do canal (o outro preço e o custo ficam fechados)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await semeiaFechado(c, id, { custo: true, varejo: true, atacado: true });
      sucesso(await rp(U.tudo, c, id, "varejo"));
      let e = await estado(c, id);
      expect([e.ve, e.vn]).toEqual([null, null]);
      expect(e.ae).not.toBeNull();
      expect(e.an).toBe("Antigo A");
      expect(e.ce).not.toBeNull();
      sucesso(await rp(U.tudo, c, id, "atacado"));
      e = await estado(c, id);
      expect([e.ae, e.an]).toEqual([null, null]);
      expect(e.ce).not.toBeNull();
      // reabrir preço já aberto = no-op, rev não sobe
      const r0 = e.rev;
      sucesso(await rp(U.tudo, c, id, "atacado"));
      expect((await estado(c, id)).rev).toBe(r0);
    });
  });

  it("o UPDATE de modelos feito pela RPC passa pelos gatilhos (rev sobe 1x ao fechar de verdade; cliente comum sem a página não fecha mesmo com as chaves)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      const r0 = (await estado(c, id)).rev;
      sucesso(await fc(U.tudo, c, id));
      const r1 = (await estado(c, id)).rev;
      expect(r1).toBe(r0 + 1);
      sucesso(await fp(U.tudo, c, id, "varejo"));
      expect((await estado(c, id)).rev).toBe(r1 + 1);
      // reabrir custo (reabre custo + preço no MESMO UPDATE): 1 só incremento
      sucesso(await rc(U.tudo, c, id));
      expect((await estado(c, id)).rev).toBe(r1 + 2);
      // sem a página: nada grava
      const id2 = await cardNovo(c);
      expect(erro(await fc(U.semPagina, c, id2)).code).toBe("42501");
      expect((await estado(c, id2)).ce).toBeNull();
    });
  });

  it("fechar_custo com o card na fila de recálculo de custo = P0001 custo_pendente (ASCII), nada grava; fila vazia fecha normal; card já fechado segue no-op", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      // a fila nasce vazia para o card novo (o gatilho adiado só roda no COMMIT, que aqui nunca acontece)
      await semJwt(c, async () => {
        await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [id]);
      });
      // caminho feliz: fila vazia -> fecha
      sucesso(await fc(U.tudo, c, id, false));
      // com o card na fila -> recusa
      await semJwt(c, async () => {
        await c.query(`INSERT INTO public.custo_recalculo_fila (modelo_id, tenant_id) VALUES ($1, $2) ON CONFLICT (modelo_id) DO NOTHING`, [id, T]);
      });
      const e = erro(await fc(U.tudo, c, id));
      expect([e.code, e.msg]).toEqual(["P0001", "custo_pendente"]);
      expect(e.msg).toMatch(/^[\x20-\x7e]*$/);
      expect((await estado(c, id)).ce).toBeNull();
      expect((await estado(c, id)).cn).toBeNull();
      // a fila de OUTRO card não atrapalha
      const outro = await cardNovo(c);
      await semJwt(c, async () => {
        await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1`, [outro]);
      });
      sucesso(await fc(U.tudo, c, outro));
      expect((await estado(c, outro)).ce).not.toBeNull();
      // card JÁ fechado com linha na fila: no-op, sem recusa e sem mexer
      await semeiaFechado(c, outro, { custo: true });
      await semJwt(c, async () => {
        await c.query(`INSERT INTO public.custo_recalculo_fila (modelo_id, tenant_id) VALUES ($1, $2) ON CONFLICT (modelo_id) DO NOTHING`, [outro, T]);
      });
      sucesso(await fc(U.tudo, c, outro));
      expect((await estado(c, outro)).cn).toBe("Antigo C");
      // fechar_preco e reabrir não olham a fila
      sucesso(await fp(U.tudo, c, outro, "varejo"));
      sucesso(await rc(U.tudo, c, outro));
    });
  });

  it("segurança: os 4 _core sem EXECUTE para anon/authenticated/PUBLIC; wrappers DEFINER, anon sem EXECUTE, authenticated com; o _core chamado direto = 42501", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      const wr = ["fechar_custo(uuid)", "reabrir_custo(uuid)", "fechar_preco(uuid,text)", "reabrir_preco(uuid,text)"];
      const priv = async (fn: string, role: string) => (await um<{ p: boolean }>(c, `SELECT has_function_privilege($1, $2::regprocedure, 'EXECUTE') AS p`, [role, fn])).p;
      for (const w of wr) {
        const f = `public.${w}`;
        const core = `public._${w.replace("(", "_core(")}`;
        expect(await priv(f, "anon"), `${f} anon`).toBe(false);
        expect(await priv(f, "authenticated"), `${f} authenticated`).toBe(true);
        expect(await priv(f, "service_role"), `${f} service_role`).toBe(true);
        expect(await priv(core, "anon"), `${core} anon`).toBe(false);
        expect(await priv(core, "authenticated"), `${core} authenticated`).toBe(false);
        const pub = await c.query(
          `SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = $1::regprocedure AND x.grantee = 0`,
          [core],
        );
        expect(pub.rowCount, `${core} PUBLIC`).toBe(0);
        const d = await um<{ sd: boolean; cfg: string[] | null }>(c, `SELECT prosecdef sd, proconfig cfg FROM pg_proc WHERE oid = $1::regprocedure`, [f]);
        expect(d.sd, f).toBe(true);
        expect(d.cfg, f).toEqual(["search_path=public"]);
      }
      // _core direto como authenticated: sem EXECUTE (42501 permission denied)
      const e = erro(await chama(c, U.tudo, `SELECT public._fechar_custo_core($1::uuid)`, [id]));
      expect(e.code).toBe("42501");
    });
  });

  it("_down: remove os 8 objetos (wrappers e _core) e é idempotente", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const n = async () =>
        (await um<{ n: number }>(c, `SELECT count(*)::int n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname ~ '^_?(fechar|reabrir)_(custo|preco)(_core)?$'`)).n;
      expect(await n()).toBe(8);
      await aplicarArquivo(c, DOWN2);
      expect(await n()).toBe(0);
      await aplicarArquivo(c, DOWN2);
      expect(await n()).toBe(0);
    });
  });
});
