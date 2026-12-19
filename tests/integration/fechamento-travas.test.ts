// Fechamento (Task 3 — SENSÍVEL): trava da composição com custo fechado + barra escrita direta das colunas *_fechado_* +
// gate de preço fechado + congela contra preço de catálogo. Aplica Task1 (colunas/permissões), Task2 (RPCs fechar/reabrir) e Task3
// (travas) DENTRO da txn do teste (aplicarArquivo: sem BEGIN/COMMIT, nunca \i), só na cópia local, revertido ao fim.
// As chamadas de composição rodam como o PAPEL authenticated com JWT de usuário comum (as RPCs de ficha são DEFINER mas auth.uid()
// lê o claim). As travas de "sistema" (GUC / sem JWT) e o gate são provadas separadamente.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { voltaLacradoSePreciso } from "./lacrado-helpers";
import { voltaSlmSePreciso } from "./slm-helpers"; // [slm] salvar_card_planejamento no texto de produção antes do _down da 120000 (LIFO)

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MIG1 = "supabase/migrations/20261221100000_fechamento_colunas_permissoes.sql";
const MIG2 = "supabase/migrations/20261221110000_fechamento_rpcs.sql";
const MIG3 = "supabase/migrations/20261221120000_fechamento_travas.sql";
const DOWN3 = "supabase/rollback/20261221120000_fechamento_travas_down.sql";
const DOWN3_DROP = "supabase/rollback/20261221120000_fechamento_travas_down_drop.sql";

// usuário comum da Loja Teste, com a página Planejamento e as 2 chaves fechar
const U_TUDO = "0c0c0c0c-0000-4000-8000-0000000f0001";
const U_OUTRA = "0c0c0c0c-0000-4000-8000-0000000f0002"; // outra loja

async function semeiaUsuarios(c: Client, outra: string): Promise<void> {
  await semJwt(c, async () => {
    for (const [id, tenant] of [
      [U_TUDO, T],
      [U_OUTRA, outra],
    ] as const) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [id, `${id}@teste`]);
      await c.query(
        `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1,$2,$3,'Fechador','user')
         ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
        [id, tenant, `${id}@teste`],
      );
      const perm = async (pagina: string) =>
        c.query(
          `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)
           ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver=true, pode_editar=true`,
          [id, tenant, pagina],
        );
      for (const p of ["criacao_planejamento", "criacao_desenvolvimento", "producao_servico_aprovacao", "criacao_planejamento:custos", "criacao_planejamento:preco_venda", "criacao_planejamento:preco_atacado", "criacao_planejamento:fechar_custo", "criacao_planejamento:fechar_preco"])
        await perm(p);
    }
  });
}

async function aplica(c: Client): Promise<string> {
  await voltaLacradoSePreciso(c); // frente Lacrado viva (LACRADO_TXN): a guarda da 100000 (md5 de _exige_delegacao_preco) recusa — LIFO, desfaz ANTES (no-op sem ela)
  await aplicarArquivo(c, MIG1);
  await aplicarArquivo(c, MIG2);
  await aplicarArquivo(c, MIG3);
  const outra = (
    await um<{ id: string }>(
      c,
      `SELECT t.id FROM public.tenants t JOIN public.tenant_config tc ON tc.tenant_id=t.id
        WHERE t.id<>$1 AND coalesce((tc.modules->>'criacao')::boolean,true) ORDER BY t.id LIMIT 1`,
      [T],
    )
  ).id;
  await semeiaUsuarios(c, outra);
  return outra;
}

/** Card interno novo, fila de custo esvaziada. */
async function cardNovo(c: Client, tenant: string = T): Promise<string> {
  return semJwt(c, async () => {
    const id = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1,'TRAVA card','interno') RETURNING id`, [tenant])).id;
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id=$1`, [id]);
    return id;
  });
}

/** Fecha o custo direto (como postgres, sem passar pela RPC). */
async function fechaCustoDireto(c: Client, id: string): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`UPDATE public.modelos SET custo_fechado_em='2026-01-02T03:04:05Z'::timestamptz, custo_fechado_por_nome='Antigo C' WHERE id=$1`, [id]);
  });
}

type Res = { ok: true; rows: unknown[] } | { ok: false; code: string; msg: string };
async function chama(c: Client, user: string | null, sql: string, params: unknown[] = []): Promise<Res> {
  await c.query("SAVEPOINT tr_chama");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    await c.query("ROLLBACK TO SAVEPOINT tr_chama");
    await c.query("RELEASE SAVEPOINT tr_chama");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT tr_chama");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT tr_chama");
    return { ok: false, code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
  }
}
function erro(r: Res): { code: string; msg: string } {
  if (r.ok) throw new Error("esperava erro, mas passou");
  return r;
}
function sucesso(r: Res): void {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
}
const bomVazio = JSON.stringify({ tecidos: [], aviamentos: [], grades: [] });

describe.skipIf(!RODA)("fechamento — trava da composição + gate de preço fechado + congela contra preço de catálogo", () => {
  // ---- A) Trava da composição com custo fechado ----
  it("salvar_modelo_bom com custo fechado = 42501 custo_fechado (ASCII); card aberto grava normal", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const aberto = await cardNovo(c);
      sucesso(await chama(c, U_TUDO, `SELECT public.salvar_modelo_bom($1::uuid, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb)`, [aberto]));
      const fechado = await cardNovo(c);
      await fechaCustoDireto(c, fechado);
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_modelo_bom($1::uuid, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb)`, [fechado]));
      expect(e.code).toBe("42501");
      expect(e.msg).toBe("custo_fechado");
      expect(e.msg).toMatch(/^[\x20-\x7e]*$/);
    });
  });

  it("salvar_modelo_servico_mo com custo fechado = custo_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await fechaCustoDireto(c, id);
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_modelo_servico_mo($1::uuid, '[]'::jsonb)`, [id]));
      expect([e.code, e.msg]).toEqual(["42501", "custo_fechado"]);
    });
  });

  it("_salvar_etiquetas_modelo_core com custo fechado = custo_fechado (não há wrapper público; chamado via salvar_card e direto)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await fechaCustoDireto(c, id);
      // chamamos o _core como postgres (tem EXECUTE) com o claim de usuário (auth.uid() não-nulo): o guard dentro barra.
      await c.query("SAVEPOINT tr_etq");
      let msg = "";
      try {
        await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U_TUDO, role: "authenticated" })]);
        await c.query(`SELECT public._salvar_etiquetas_modelo_core($1::uuid, '[]'::jsonb)`, [id]);
      } catch (e) {
        msg = String((e as Error).message);
      } finally {
        await c.query("ROLLBACK TO SAVEPOINT tr_etq");
        await c.query("RELEASE SAVEPOINT tr_etq");
        await c.query("SELECT set_config('request.jwt.claims', '', true)");
      }
      expect(msg).toContain("custo_fechado");
    });
  });

  it("salvar_card_planejamento que grava BOM / M.O. / etiquetas / custos_adicionais com custo fechado = custo_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      // BOM via orquestrador
      const idBom = await cardNovo(c);
      await fechaCustoDireto(c, idBom);
      const e1 = erro(
        await chama(c, U_TUDO, `SELECT public.salvar_card_planejamento($1::uuid, NULL, NULL, $2::jsonb, NULL, NULL, NULL, NULL, NULL, NULL, NULL)`, [idBom, bomVazio]),
      );
      expect([e1.code, e1.msg]).toEqual(["42501", "custo_fechado"]);
      // M.O.
      const idMo = await cardNovo(c);
      await fechaCustoDireto(c, idMo);
      const e2 = erro(
        await chama(c, U_TUDO, `SELECT public.salvar_card_planejamento($1::uuid, NULL, NULL, NULL, NULL, NULL, '[]'::jsonb, NULL, NULL, NULL, NULL)`, [idMo]),
      );
      expect([e2.code, e2.msg]).toEqual(["42501", "custo_fechado"]);
      // etiquetas
      const idEtq = await cardNovo(c);
      await fechaCustoDireto(c, idEtq);
      const e3 = erro(
        await chama(c, U_TUDO, `SELECT public.salvar_card_planejamento($1::uuid, NULL, NULL, NULL, '[]'::jsonb, NULL, NULL, NULL, NULL, NULL, NULL)`, [idEtq]),
      );
      expect([e3.code, e3.msg]).toEqual(["42501", "custo_fechado"]);
      // custos_adicionais no header
      const idCa = await cardNovo(c);
      await fechaCustoDireto(c, idCa);
      const header = JSON.stringify({ custos_adicionais: [{ nome: "x", valor: 5 }] });
      const e4 = erro(
        await chama(c, U_TUDO, `SELECT public.salvar_card_planejamento($1::uuid, $2::jsonb, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)`, [idCa, header]),
      );
      expect([e4.code, e4.msg]).toEqual(["42501", "custo_fechado"]);
    });
  });

  it("salvar_card_planejamento SEM tocar a composição (só nome) passa mesmo com custo fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await fechaCustoDireto(c, id);
      const header = JSON.stringify({ nome: "Novo nome com custo fechado" });
      sucesso(await chama(c, U_TUDO, `SELECT public.salvar_card_planejamento($1::uuid, $2::jsonb, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)`, [id, header]));
    });
  });

  it("_salvar_cad_completo_core e _enviar_modelo_para_cad_core recusam com custo fechado (barra o CAD) — SEM bypass de app.explosao_sistema", async () => {
    await withTx(async (c) => {
      await aplica(c);
      // CAD completo via salvar_card_planejamento (_cad)
      const idCad = await cardNovo(c);
      await fechaCustoDireto(c, idCad);
      const cad = JSON.stringify({ tecidos: [], grades: [], aviamentos: [], etiquetas: [] });
      const e1 = erro(await chama(c, U_TUDO, `SELECT public.salvar_card_planejamento($1::uuid, NULL, NULL, NULL, NULL, $2::jsonb, NULL, NULL, NULL, NULL, NULL)`, [idCad, cad]));
      expect([e1.code, e1.msg]).toEqual(["42501", "custo_fechado"]);
      // Enviar à Explosão
      const idEnv = await cardNovo(c);
      await fechaCustoDireto(c, idEnv);
      const e2 = erro(await chama(c, U_TUDO, `SELECT public.enviar_modelo_para_cad($1::uuid)`, [idEnv]));
      expect([e2.code, e2.msg]).toEqual(["42501", "custo_fechado"]);
      // o sistema (app.explosao_sistema='on') NÃO fura o custo fechado no CAD. Chamamos o _core como postgres (que tem
      // EXECUTE) com o CLAIM de usuário setado (auth.uid() não-nulo) + a GUC do sistema ligada: o guard BARRA mesmo assim.
      const idSis = await cardNovo(c);
      await fechaCustoDireto(c, idSis);
      await c.query("SAVEPOINT tr_sis");
      let sisMsg = "";
      let sisOk = false;
      try {
        await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U_TUDO, role: "authenticated" })]);
        await c.query("SET LOCAL app.explosao_sistema='on'");
        await c.query(`SELECT public._enviar_modelo_para_cad_core($1::uuid)`, [idSis]);
        sisOk = true;
      } catch (e) {
        sisMsg = String((e as Error).message);
      } finally {
        await c.query("ROLLBACK TO SAVEPOINT tr_sis");
        await c.query("RELEASE SAVEPOINT tr_sis");
        await c.query("SELECT set_config('request.jwt.claims', '', true)");
      }
      expect(sisOk).toBe(false);
      expect(sisMsg).toContain("custo_fechado"); // barrado pelo custo fechado, não pelo gate de etapa
    });
  });

  it("a GUC app.custo_sistema='on' PASSA no guard da composição; com a GUC desligada e claim de usuário, BARRA", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await fechaCustoDireto(c, id);
      // Chamamos o guard DEFINER como postgres (tem EXECUTE) com o claim de usuário setado (auth.uid() não-nulo):
      //  - GUC ligada (app.custo_sistema='on') + _permite_sistema=true -> PASSA (aplicador de custo não é travado).
      //  - GUC desligada -> RAISE custo_fechado.
      await c.query("SAVEPOINT tr_guc");
      let passaComGuc = false;
      let barraSemGuc = "";
      try {
        await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U_TUDO, role: "authenticated" })]);
        await c.query("SET LOCAL app.custo_sistema='on'");
        await c.query(`SELECT public._custo_fechado_barra($1::uuid, true)`, [id]);
        passaComGuc = true;
      } finally {
        await c.query("ROLLBACK TO SAVEPOINT tr_guc");
        await c.query("RELEASE SAVEPOINT tr_guc");
        await c.query("SELECT set_config('request.jwt.claims', '', true)");
      }
      expect(passaComGuc).toBe(true);

      await c.query("SAVEPOINT tr_guc2");
      try {
        await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U_TUDO, role: "authenticated" })]);
        await c.query("SET LOCAL app.custo_sistema='off'");
        await c.query(`SELECT public._custo_fechado_barra($1::uuid, true)`, [id]);
      } catch (e) {
        barraSemGuc = String((e as Error).message);
      } finally {
        await c.query("ROLLBACK TO SAVEPOINT tr_guc2");
        await c.query("RELEASE SAVEPOINT tr_guc2");
        await c.query("SELECT set_config('request.jwt.claims', '', true)");
      }
      expect(barraSemGuc).toContain("custo_fechado");
    });
  });

  // ---- B) Barra escrita DIRETA das colunas *_fechado_* por cliente ----
  it("UPDATE direto de custo_fechado_em por authenticated = fechamento_so_por_rpc (ASCII); nada grava", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      const e = erro(await chama(c, U_TUDO, `UPDATE public.modelos SET custo_fechado_em=now(), custo_fechado_por_nome='hack' WHERE id=$1`, [id]));
      expect(e.code).toBe("42501");
      expect(e.msg).toBe("fechamento_so_por_rpc");
      expect(e.msg).toMatch(/^[\x20-\x7e]*$/);
      expect((await um<{ ce: Date | null }>(c, `SELECT custo_fechado_em ce FROM public.modelos WHERE id=$1`, [id])).ce).toBeNull();
    });
  });

  it("UPDATE direto dos pares de PREÇO fechado e INSERT com *_fechado_* por authenticated também = fechamento_so_por_rpc", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      for (const col of ["preco_varejo_fechado_em", "preco_atacado_fechado_em"]) {
        const nome = col.replace("_em", "_por_nome");
        const e = erro(await chama(c, U_TUDO, `UPDATE public.modelos SET ${col}=now(), ${nome}='hack' WHERE id=$1`, [id]));
        expect([e.code, e.msg], col).toEqual(["42501", "fechamento_so_por_rpc"]);
      }
      // INSERT nascendo fechado
      const eIns = erro(
        await chama(c, U_TUDO, `INSERT INTO public.modelos (tenant_id, nome, origem, custo_fechado_em, custo_fechado_por_nome) VALUES ($1,'x','interno',now(),'hack')`, [T]),
      );
      expect([eIns.code, eIns.msg]).toEqual(["42501", "fechamento_so_por_rpc"]);
    });
  });

  it("as RPCs fechar_custo / reabrir_custo passam pelo gatilho novo (postgres/DEFINER não é barrado); reabrir_custo com só fechar_custo funciona", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      sucesso(await chamaManter(c, U_TUDO, `SELECT public.fechar_custo($1::uuid)`, [id]));
      expect((await um<{ ce: Date | null }>(c, `SELECT custo_fechado_em ce FROM public.modelos WHERE id=$1`, [id])).ce).not.toBeNull();
      // reabrir_custo zera os pares de preço também — provado que o gatilho novo NÃO barra reabrir por quem só tem fechar_custo
      await semJwt(c, async () => {
        await c.query(`UPDATE public.modelos SET preco_varejo_fechado_em='2026-01-01'::timestamptz, preco_varejo_fechado_por_nome='V' WHERE id=$1`, [id]);
      });
      sucesso(await chamaManter(c, U_TUDO, `SELECT public.reabrir_custo($1::uuid)`, [id]));
      const e = await um<{ ce: Date | null; ve: Date | null }>(c, `SELECT custo_fechado_em ce, preco_varejo_fechado_em ve FROM public.modelos WHERE id=$1`, [id]);
      expect([e.ce, e.ve]).toEqual([null, null]);
    });
  });

  it("sem JWT (migration/psql) e INSERT do servidor podem escrever as colunas de fechamento (o gatilho só morde authenticated/anon)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await semJwt(c, async () => {
        await c.query(`UPDATE public.modelos SET custo_fechado_em=now(), custo_fechado_por_nome='sys' WHERE id=$1`, [id]);
      });
      expect((await um<{ ce: Date | null }>(c, `SELECT custo_fechado_em ce FROM public.modelos WHERE id=$1`, [id])).ce).not.toBeNull();
    });
  });

  // ---- C) Gate de preço fechado ----
  it("preço varejo fechado: mudar preco_venda = 42501 preco_fechado (ASCII); atacado idem", async () => {
    await withTx(async (c) => {
      await aplica(c);
      // varejo
      const idV = await cardNovo(c);
      await semJwt(c, async () => {
        await c.query(`UPDATE public.modelos SET custo_fechado_em=now(), custo_fechado_por_nome='C', preco_varejo_fechado_em=now(), preco_varejo_fechado_por_nome='V' WHERE id=$1`, [idV]);
      });
      const eV = erro(await chama(c, U_TUDO, `UPDATE public.modelos SET preco_venda=99 WHERE id=$1`, [idV]));
      expect(eV.code).toBe("42501");
      expect(eV.msg).toBe("preco_fechado");
      expect(eV.msg).toMatch(/^[\x20-\x7e]*$/);
      // atacado
      const idA = await cardNovo(c);
      await semJwt(c, async () => {
        await c.query(`UPDATE public.modelos SET custo_fechado_em=now(), custo_fechado_por_nome='C', preco_atacado_fechado_em=now(), preco_atacado_fechado_por_nome='A' WHERE id=$1`, [idA]);
      });
      const eA = erro(await chama(c, U_TUDO, `UPDATE public.modelos SET preco_atacado=99 WHERE id=$1`, [idA]));
      expect([eA.code, eA.msg]).toEqual(["42501", "preco_fechado"]);
    });
  });

  it("preço varejo fechado NÃO barra mudar o atacado (e vice-versa); preço aberto muda normal", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const id = await cardNovo(c);
      await semJwt(c, async () => {
        await c.query(`UPDATE public.modelos SET custo_fechado_em=now(), custo_fechado_por_nome='C', preco_varejo_fechado_em=now(), preco_varejo_fechado_por_nome='V' WHERE id=$1`, [id]);
      });
      // varejo fechado, atacado aberto: muda atacado ok
      sucesso(await chamaManter(c, U_TUDO, `UPDATE public.modelos SET preco_atacado=50 WHERE id=$1`, [id]));
      // preço não fechado em card novo: muda varejo ok
      const aberto = await cardNovo(c);
      sucesso(await chamaManter(c, U_TUDO, `UPDATE public.modelos SET preco_venda=12 WHERE id=$1`, [aberto]));
    });
  });

  // ---- D) Congela contra preço de catálogo ----
  it("mudança de preço de catálogo com card de custo fechado NÃO entra em custo_recalculo_fila; card aberto entra", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const fechado = await cardNovo(c);
      const aberto = await cardNovo(c);
      await fechaCustoDireto(c, fechado);
      // limpa a fila dos dois e chama _custo_enfileirar(respeitar_congelado=true) direto como postgres
      await semJwt(c, async () => {
        await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [[fechado, aberto]]);
        await c.query(`SELECT public._custo_enfileirar($1::uuid[], true)`, [[fechado, aberto]]);
        const r = await c.query(`SELECT modelo_id FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [[fechado, aberto]]);
        const ids = r.rows.map((x: { modelo_id: string }) => x.modelo_id);
        expect(ids).toContain(aberto);
        expect(ids).not.toContain(fechado);
      });
    });
  });

  it("[11.2] custo FECHADO nunca entra na fila: nem com respeitar_congelado=false (fecha o minor 'reverter corte ignora congelamento'); card aberto enfileira", async () => {
    await withTx(async (c) => {
      await aplica(c);
      // a 11.2 (140000) torna `m.custo_fechado_em IS NULL` INCONDICIONAL em _custo_enfileirar (antes so no ramo respeitar=true).
      await aplicarArquivo(c, "supabase/migrations/20261221140000_fechamento_trava_composicao.sql");
      const fechado = await cardNovo(c);
      const aberto = await cardNovo(c);
      await fechaCustoDireto(c, fechado);
      await semJwt(c, async () => {
        await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [[fechado, aberto]]);
        await c.query(`SELECT public._custo_enfileirar($1::uuid[], false)`, [[fechado, aberto]]);
        const ids = (await c.query(`SELECT modelo_id FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [[fechado, aberto]])).rows.map(
          (x: { modelo_id: string }) => x.modelo_id,
        );
        expect(ids).toEqual([aberto]);
      });
    });
  });

  // ---- md5 reencadeado + _down ----
  it("md5 reencadeado: as 4 funções redefinidas têm md5 NOVO (!= o vivo de antes); o gatilho e o helper existem", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const antes: Record<string, string> = {
        "public.fn_modelo_preco_venda_gate()": "6fc5d4955a3f3d378072e82bfcf9051d",
        "public._custo_enfileirar(uuid[],boolean)": "af8976a493758423d267325156f14633",
        "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)": "d3df4b2fb98307a8d55f7e4544dcfb20",
      };
      for (const [fn, md5Antes] of Object.entries(antes)) {
        const d = (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) m`, [fn])).m;
        expect(d, fn).not.toBe(md5Antes);
      }
      // gatilho novo + helper — [I1] definition-aware: ativo (tgenabled='O'), fn_seg_fechamento_direto, BEFORE INSERT OR UPDATE ROW (tgtype=23).
      expect((await um<{ n: number }>(c, `SELECT count(*)::int n FROM pg_trigger WHERE tgrelid='public.modelos'::regclass AND tgname='trg_aab_seg_fechamento' AND NOT tgisinternal AND tgenabled='O' AND tgfoid='public.fn_seg_fechamento_direto()'::regprocedure AND tgtype=23`)).n).toBe(1);
      expect(await um<{ p: boolean }>(c, `SELECT to_regprocedure('public._custo_fechado_barra(uuid,boolean)') IS NOT NULL p`)).toMatchObject({ p: true });
    });
  });

  it("_down [I1]: NEUTRALIZA o gatilho (permanece, vira RETURN NEW), MANTEM o helper, devolve os corpos de antes; idempotente", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await voltaSlmSePreciso(c);
      await aplicarArquivo(c, DOWN3);
      // [I1] o gatilho PERMANECE (DROP TRIGGER travaria auth/storage; o DROP e do _down_drop separado).
      expect((await um<{ n: number }>(c, `SELECT count(*)::int n FROM pg_trigger WHERE tgrelid='public.modelos'::regclass AND tgname='trg_aab_seg_fechamento'`)).n).toBe(1);
      // helper MANTIDO.
      expect(await um<{ p: boolean }>(c, `SELECT to_regprocedure('public._custo_fechado_barra(uuid,boolean)') IS NOT NULL p`)).toMatchObject({ p: true });
      // fn_seg_fechamento_direto NEUTRA: nao cita mais colunas de fechamento (RETURN NEW).
      expect(await um<{ p: boolean }>(c, `SELECT (pg_get_functiondef('public.fn_seg_fechamento_direto()'::regprocedure) ~ 'custo_fechado_em|preco_varejo_fechado_em|preco_atacado_fechado_em') p`)).toMatchObject({ p: false });
      // os 2 corpos reencadeados voltaram ao md5 vivo de antes
      expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef('public.fn_modelo_preco_venda_gate()'::regprocedure)) m`)).m).toBe("6fc5d4955a3f3d378072e82bfcf9051d");
      expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef('public._custo_enfileirar(uuid[],boolean)'::regprocedure)) m`)).m).toBe("af8976a493758423d267325156f14633");
      // idempotente (re-neutralizar nao quebra)
      await aplicarArquivo(c, DOWN3);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int n FROM pg_trigger WHERE tgrelid='public.modelos'::regclass AND tgname='trg_aab_seg_fechamento'`)).n).toBe(1);
    });
  });

  it("_down_drop [I1]: DEPOIS do _down (gatilho neutralizado, RPCs de ficha ja sem a barra), dropa gatilho + helper", async () => {
    await withTx(async (c) => {
      await aplica(c);
      await voltaSlmSePreciso(c);
      await aplicarArquivo(c, DOWN3);       // neutraliza + devolve as RPCs de ficha (deixam de citar o helper)
      await aplicarArquivo(c, DOWN3_DROP);  // agora o DROP e seguro
      expect((await um<{ n: number }>(c, `SELECT count(*)::int n FROM pg_trigger WHERE tgrelid='public.modelos'::regclass AND tgname='trg_aab_seg_fechamento'`)).n).toBe(0);
      expect(await um<{ p: boolean }>(c, `SELECT to_regprocedure('public._custo_fechado_barra(uuid,boolean)') IS NULL p`)).toMatchObject({ p: true });
    });
  });
});

/** Variante de `chama` que PERSISTE o efeito (não volta ao savepoint) — para asserts de estado após a chamada. */
async function chamaManter(c: Client, user: string | null, sql: string, params: unknown[] = []): Promise<Res> {
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("RESET ROLE");
    return { ok: false, code: String((e as { code?: string }).code), msg: String((e as Error).message) };
  } finally {
    await c.query("SELECT set_config('request.jwt.claims', '', true)");
  }
}
