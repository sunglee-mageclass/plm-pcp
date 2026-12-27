// Fechamento de custo/preco — Task 8 (SENSIVEL): reforco no BANCO das RPCs de preco do COMPRADO (revenda/importado) e da grade
// da revenda. O preco do comprado NAO passa por modelos.preco_venda/preco_atacado pelo caminho normal — e gravado por RPCs
// proprias que RECOMPUTAM ligando app.preco_comprado_sistema='on', entao o gate de preco (fn_modelo_preco_venda_gate) nunca morde
// nelas. Task 8: as RPCs de preco do comprado RECUSAM quando o canal (varejo/atacado) esta fechado; a grade da revenda respeita o
// custo fechado. Aplica Task1 (colunas/permissoes), Task2 (RPCs fechar/reabrir), Task3 (travas) e Task8 (reforco comprado) DENTRO
// da txn do teste (aplicarArquivo: sem BEGIN/COMMIT, nunca \i), so na copia local, revertido ao fim.
// So morde escrita de USUARIO (auth.uid() presente, sem a GUC app.preco_comprado_sistema='on'). O RECOMPUTE de sistema (receber OC
// de revenda chama _pa_/_imp_recomputar_precos_modelo, que ligam a GUC) PASSA.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
// Tasks 1-7 (colunas/permissoes 100000, RPCs fechar/reabrir 110000, travas 120000) JA estao aplicadas na copia local — as
// migrations ganham guard de md5 do "antes" e recusariam reaplicacao. Este teste aplica so a Task 8 (130000) DENTRO da txn,
// sobre o estado ja-vivo das Tasks 1-7, e reverte ao fim (withTx).
const MIG8 = "supabase/migrations/20261221130000_fechamento_reforco_comprado.sql";

// usuário comum da Loja Teste, com a página Planejamento, as 2 chaves fechar e as de preço
const U_TUDO = "0c0c0c0c-0000-4000-8000-0000000f0081";

async function semeiaUsuario(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [U_TUDO, `${U_TUDO}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1,$2,$3,'Fechador 8','user')
       ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [U_TUDO, T, `${U_TUDO}@teste`],
    );
    for (const p of [
      "criacao_planejamento",
      "criacao_desenvolvimento",
      "criacao_produto_acabado",
      "criacao_produto_importado",
      "criacao_planejamento:custos",
      "criacao_planejamento:preco_venda",
      "criacao_planejamento:preco_atacado",
      "criacao_planejamento:fechar_custo",
      "criacao_planejamento:fechar_preco",
    ])
      await c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1,$2,$3,true,true)
         ON CONFLICT (user_id, pagina) DO UPDATE SET pode_ver=true, pode_editar=true`,
        [U_TUDO, T, p],
      );
  });
}

/** garante que a loja tem os módulos produto_acabado + produto_importado ligados (sem JWT, como super/sistema). */
async function ligaModulos(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query(
      `INSERT INTO public.tenant_config (tenant_id, modules) VALUES ($1, jsonb_build_object('produto_acabado',true,'produto_importado',true,'criacao',true))
       ON CONFLICT (tenant_id) DO UPDATE SET modules = public.tenant_config.modules || jsonb_build_object('produto_acabado',true,'produto_importado',true,'criacao',true)`,
      [T],
    );
  });
}

async function aplica(c: Client): Promise<void> {
  // ANTES ou DEPOIS (como o fechamento-guarda-preco): a 130000 ja esta na copia (persistida, no ar desde o deploy do fechamento) e a guarda de md5 dela (o "antes" das 5 funcoes) recusa reaplicar;
  // so aplica DENTRO da txn se ainda nao esta. Estado vivo = a 130000 + o que veio por cima (150000, E1, Lacrado, E2...): o teste mede o texto que vai ao ar.
  const viva = (await c.query("SELECT to_regprocedure('public._preco_comprado_fechado_barra(uuid,boolean,boolean)') IS NOT NULL AS v")).rows[0].v === true;
  if (!viva) await aplicarArquivo(c, MIG8);
  await ligaModulos(c);
  await semeiaUsuario(c);
}

/** Cria um produto comprado (acabado|importado) espelhado num modelo (origem revenda|importado). Retorna {produto, modelo}. */
async function produtoComprado(c: Client, fam: "acabado" | "importado"): Promise<{ produto: string; modelo: string }> {
  return semJwt(c, async () => {
    const origem = fam === "acabado" ? "revenda" : "importado";
    const modelo = (
      await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1,$2,$3) RETURNING id`, [T, `T8 ${fam}`, origem])
    ).id;
    const tab = fam === "acabado" ? "produtos_acabados" : "produtos_importados";
    const produto = (
      await um<{ id: string }>(c, `INSERT INTO public.${tab} (tenant_id, nome, modelo_id) VALUES ($1,$2,$3) RETURNING id`, [T, `T8 ${fam} prod`, modelo])
    ).id;
    // E2 (999730): o Salvar da grade do card comprado recusa peca numa cor que o produto nao tem (`grade_cor_sem_variante: v<n>`); um produto REAL tem as cores. Semente: 1 cor (ordem 0, a `variante_numero` dos casos de grade).
    if (fam === "acabado") await c.query(`INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, qtd) VALUES ($1,$2,0,0)`, [T, produto]);
    // ... e a proporcao do tamanho que a grade dos casos usa (`grade_fora_proporcao`: a linha tem de caber na proporcao do produto)
    if (fam === "acabado") await c.query(`UPDATE public.produtos_acabados SET grade_proporcao = '{"38":1}'::jsonb WHERE id = $1`, [produto]);
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id=$1`, [modelo]);
    return { produto, modelo };
  });
}

/** Fecha o preço de um canal direto (como postgres). */
async function fechaPreco(c: Client, modelo: string, canal: "varejo" | "atacado"): Promise<void> {
  await semJwt(c, async () => {
    const col = canal === "varejo" ? "preco_varejo_fechado_em" : "preco_atacado_fechado_em";
    const cnome = canal === "varejo" ? "preco_varejo_fechado_por_nome" : "preco_atacado_fechado_por_nome";
    await c.query(
      `UPDATE public.modelos SET ${col}='2026-01-02T03:04:05Z'::timestamptz, ${cnome}='Antigo P' WHERE id=$1`,
      [modelo],
    );
  });
}

/** Fecha o custo direto (como postgres). */
async function fechaCusto(c: Client, modelo: string): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`UPDATE public.modelos SET custo_fechado_em='2026-01-02T03:04:05Z'::timestamptz, custo_fechado_por_nome='Antigo C' WHERE id=$1`, [modelo]);
  });
}

type Res = { ok: true; rows: unknown[] } | { ok: false; code: string; msg: string };
async function chama(c: Client, user: string | null, sql: string, params: unknown[] = []): Promise<Res> {
  await c.query("SAVEPOINT tr8");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    await c.query("ROLLBACK TO SAVEPOINT tr8");
    await c.query("RELEASE SAVEPOINT tr8");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT tr8");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT tr8");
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

describe.skipIf(!RODA)("fechamento Task 8 — RPCs de preço/grade do comprado respeitam o fechamento", () => {
  // ---- RPC de preço fixo (acabado) ----
  it("salvar_precos_fixo_produto_acabado mudando VAREJO com varejo fechado = 42501 preco_fechado (ASCII); mexer só ATACADO passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "acabado");
      await fechaPreco(c, modelo, "varejo"); // só varejo fechado; atacado aberto

      // mexer o VAREJO (tocar_varejo=true) = recusa
      const e = erro(
        await chama(c, U_TUDO, `SELECT public.salvar_precos_fixo_produto_acabado($1::uuid, false, NULL, true, 99.9)`, [produto]),
      );
      expect(e.code).toBe("42501");
      expect(e.msg).toBe("preco_fechado");
      expect(e.msg).toMatch(/^[\x20-\x7e]*$/);

      // mexer só o ATACADO (varejo fechado, atacado aberto) = passa
      sucesso(await chama(c, U_TUDO, `SELECT public.salvar_precos_fixo_produto_acabado($1::uuid, true, 55.5, false, NULL)`, [produto]));
    });
  });

  it("salvar_precos_fixo_produto_acabado mudando ATACADO com atacado fechado = preco_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "acabado");
      await fechaPreco(c, modelo, "atacado");
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_precos_fixo_produto_acabado($1::uuid, true, 33.3, false, NULL)`, [produto]));
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
      // mexer só o varejo (atacado fechado) passa
      sucesso(await chama(c, U_TUDO, `SELECT public.salvar_precos_fixo_produto_acabado($1::uuid, false, NULL, true, 44.4)`, [produto]));
    });
  });

  // ---- RPC de markup (acabado) — "tocado" = mudança REAL vs o valor atual (inclusive zerar/limpar) ----
  it("salvar_markups_produto_acabado DEFININDO markup num canal VAREJO fechado = recusa; mexer só atacado passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "acabado");
      await fechaPreco(c, modelo, "varejo");
      // mudar markup do varejo (de NULL para 2.5) = recusa
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_markups_produto_acabado($1::uuid, NULL, 2.5)`, [produto]));
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
      // mexer só o markup do atacado (varejo = NULL, igual ao atual) passa
      sucesso(await chama(c, U_TUDO, `SELECT public.salvar_markups_produto_acabado($1::uuid, 2.2, NULL)`, [produto]));
    });
  });

  it("salvar_markups_produto_acabado ZERANDO (NULL) o markup de um canal VAREJO fechado = recusa (HIGH da revisão: NULL também é mudança)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "acabado");
      // primeiro define um markup no varejo (canal ABERTO), depois fecha
      await semJwt(c, async () => {
        await c.query(`UPDATE public.produtos_acabados SET markup_varejo=2.5 WHERE id=$1`, [produto]);
      });
      await fechaPreco(c, modelo, "varejo");
      // tentar ZERAR o markup do varejo fechado (2.5 -> NULL) = recusa (antes do fix, passava calado)
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_markups_produto_acabado($1::uuid, NULL, NULL)`, [produto]));
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
      // o markup do varejo CONTINUA 2.5 (nada foi gravado)
      const row = await um<{ markup_varejo: string }>(c, `SELECT markup_varejo FROM public.produtos_acabados WHERE id=$1`, [produto]);
      expect(Number(row.markup_varejo)).toBe(2.5);
    });
  });

  it("salvar_markups_produto_acabado REENVIANDO o MESMO markup do canal fechado (sem mudança real) = passa; o outro canal segue livre", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "acabado");
      await semJwt(c, async () => {
        await c.query(`UPDATE public.produtos_acabados SET markup_varejo=2.5 WHERE id=$1`, [produto]);
      });
      await fechaPreco(c, modelo, "varejo");
      // reenviar o MESMO 2.5 no varejo fechado (igual ao atual) + mexer o atacado = passa (IS DISTINCT FROM: não mudou o canal fechado)
      sucesso(await chama(c, U_TUDO, `SELECT public.salvar_markups_produto_acabado($1::uuid, 3.0, 2.5)`, [produto]));
    });
  });

  it("salvar_markups_produto_acabado DEFININDO markup num canal ATACADO fechado = recusa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "acabado");
      await fechaPreco(c, modelo, "atacado");
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_markups_produto_acabado($1::uuid, 3.0, NULL)`, [produto]));
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
    });
  });

  // ---- HIGH round 2: mandar markup LIMPA o preço fixo daquele canal; limpar um fixo setado num canal fechado tem de barrar ----
  it("salvar_markups_produto_acabado com canal VAREJO fechado + preço fixo setado: mandar o MESMO markup (que limparia o fixo) = recusa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "acabado");
      // varejo com markup 2.5 E preço fixo 80 setado (estado possível: fixo "ganha" na exibição, markup fica guardado)
      await semJwt(c, async () => {
        await c.query(`UPDATE public.produtos_acabados SET markup_varejo=2.5, preco_varejo_fixo=80 WHERE id=$1`, [produto]);
      });
      await fechaPreco(c, modelo, "varejo");
      // mandar o MESMO markup 2.5 (markup não muda, mas o UPDATE do markup LIMPARIA preco_varejo_fixo) = recusa (HIGH round 2)
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_markups_produto_acabado($1::uuid, NULL, 2.5)`, [produto]));
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
      // o preço fixo do varejo CONTINUA 80 (nada foi gravado)
      const row = await um<{ preco_varejo_fixo: string }>(c, `SELECT preco_varejo_fixo FROM public.produtos_acabados WHERE id=$1`, [produto]);
      expect(Number(row.preco_varejo_fixo)).toBe(80);
    });
  });

  it("salvar_markups_produto_acabado: canal fechado SEM mudança nenhuma (mesmo markup, mesmo fixo null) passa; outro canal livre", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "acabado");
      await semJwt(c, async () => {
        await c.query(`UPDATE public.produtos_acabados SET markup_varejo=2.5, preco_varejo_fixo=NULL WHERE id=$1`, [produto]);
      });
      await fechaPreco(c, modelo, "varejo");
      // mesmo markup 2.5 no varejo fechado (fixo já é null, nada muda) + mexer o atacado = passa
      sucesso(await chama(c, U_TUDO, `SELECT public.salvar_markups_produto_acabado($1::uuid, 3.0, 2.5)`, [produto]));
    });
  });

  // ---- TASK 9: Salvar amplo do importado (_salvar_produto_importado_core) respeita o preço fechado ----
  it("salvar_produto_importado (Salvar amplo) mudando o preço FIXO do canal VAREJO fechado = recusa preco_fechado; atacado passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "importado");
      await fechaPreco(c, modelo, "varejo");
      // sobrecarga de 4 args (sem _rev_base): foca no barra do canal fechado, sem a trava otimista.
      // _dados com preco_varejo_fixo novo = muda o canal varejo fechado → recusa
      const dadosVarejo = JSON.stringify({ preco_varejo_fixo: "77.7" });
      const e = erro(
        await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, '[]'::jsonb)`, [produto, dadosVarejo]),
      );
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
      // mexer só o ATACADO (varejo fechado) passa
      const dadosAtacado = JSON.stringify({ preco_atacado_fixo: "66.6" });
      sucesso(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, '[]'::jsonb)`, [produto, dadosAtacado]));
    });
  });

  it("salvar_produto_importado (Salvar amplo) mudando o MARKUP do canal ATACADO fechado = recusa preco_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "importado");
      await fechaPreco(c, modelo, "atacado");
      const dados = JSON.stringify({ markup_atacado: "3.0" });
      const e = erro(
        await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, '[]'::jsonb)`, [produto, dados]),
      );
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
    });
  });

  it("salvar_produto_importado (Salvar amplo) que NÃO toca preço/markup (só nome) com os 2 canais fechados = passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "importado");
      await fechaPreco(c, modelo, "varejo");
      await fechaPreco(c, modelo, "atacado");
      // _dados sem nenhuma chave de preço/markup → não toca os canais → passa mesmo com tudo fechado
      const dados = JSON.stringify({ nome: "Importado renomeado com preço fechado" });
      sucesso(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, '[]'::jsonb)`, [produto, dados]));
    });
  });

  // ---- RPC de preço fixo (importado) ----
  it("salvar_precos_fixo_produto_importado mudando VAREJO com varejo fechado = preco_fechado; só atacado passa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "importado");
      await fechaPreco(c, modelo, "varejo");
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_precos_fixo_produto_importado($1::uuid, false, NULL, true, 77.7)`, [produto]));
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
      sucesso(await chama(c, U_TUDO, `SELECT public.salvar_precos_fixo_produto_importado($1::uuid, true, 66.6, false, NULL)`, [produto]));
    });
  });

  // ---- Grade da revenda ----
  it("_salvar_grade_revenda_core (salvar_grade_revenda) com CUSTO fechado = 42501 custo_fechado (ASCII); card aberto grava", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { modelo } = await produtoComprado(c, "acabado");
      const rev = (await um<{ rev: number }>(c, `SELECT rev FROM public.modelos WHERE id=$1`, [modelo])).rev;
      // aberto grava
      sucesso(
        await chama(c, U_TUDO, `SELECT public.salvar_grade_revenda($1::uuid, $2::jsonb, $3)`, [
          modelo,
          JSON.stringify([{ variante_numero: 0, grades: { "38": 5 }, grade_total: 5 }]),
          rev,
        ]),
      );
      // fecha o custo e tenta de novo (rev null = bypassa a trava otimista para focar no custo)
      await fechaCusto(c, modelo);
      const e = erro(
        await chama(c, U_TUDO, `SELECT public.salvar_grade_revenda($1::uuid, $2::jsonb, NULL)`, [
          modelo,
          JSON.stringify([{ variante_numero: 0, grades: { "38": 9 }, grade_total: 9 }]),
        ]),
      );
      expect(e.code).toBe("42501");
      expect(e.msg).toBe("custo_fechado");
      expect(e.msg).toMatch(/^[\x20-\x7e]*$/);
    });
  });

  // ---- RECOMPUTE de sistema (GUC) com preço fechado PASSA ----
  it("recompute de sistema (app.preco_comprado_sistema='on') muda modelos.preco_venda/atacado mesmo com preço fechado — PASSA (não quebra o receber OC)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { modelo } = await produtoComprado(c, "acabado");
      await fechaPreco(c, modelo, "varejo");
      await fechaPreco(c, modelo, "atacado");
      // simula o recompute do servidor: liga a GUC (como _pa_recomputar_precos_modelo faz) e grava o preço direto em modelos.
      // Com a GUC on, nem o gate de preço (fn_modelo_preco_venda_gate) nem a trava do comprado mordem.
      await semJwt(c, async () => {
        await c.query("SET LOCAL app.preco_comprado_sistema='on'");
        await c.query(`UPDATE public.modelos SET preco_venda=111.1, preco_atacado=88.8 WHERE id=$1`, [modelo]);
        await c.query("SET LOCAL app.preco_comprado_sistema='off'");
      });
      const m = await um<{ preco_venda: string; preco_atacado: string }>(c, `SELECT preco_venda, preco_atacado FROM public.modelos WHERE id=$1`, [modelo]);
      expect(Number(m.preco_venda)).toBe(111.1);
      expect(Number(m.preco_atacado)).toBe(88.8);
    });
  });

  it("recompute de sistema via os _core de preço com a GUC ligada (caminho do receber OC) PASSA mesmo com canal fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await produtoComprado(c, "acabado");
      await fechaPreco(c, modelo, "varejo");
      // chama o _core de preço fixo como postgres (tem EXECUTE) com claim de usuário + a GUC do sistema ligada: a trava do
      // comprado deixa passar (permite_sistema via app.preco_comprado_sistema='on'), espelhando o recompute.
      await c.query("SAVEPOINT tr8sis");
      let okSis = false;
      let msgSis = "";
      try {
        await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U_TUDO, role: "authenticated" })]);
        await c.query("SET LOCAL app.preco_comprado_sistema='on'");
        await c.query(`SELECT public._salvar_precos_fixo_produto_acabado_core($1::uuid, false, NULL, true, 123.4)`, [produto]);
        okSis = true;
      } catch (e) {
        msgSis = String((e as Error).message);
      } finally {
        await c.query("ROLLBACK TO SAVEPOINT tr8sis");
        await c.query("RELEASE SAVEPOINT tr8sis");
        await c.query("SELECT set_config('request.jwt.claims', '', true)");
      }
      expect(okSis, `recompute de sistema não deveria ser barrado: ${msgSis}`).toBe(true);
    });
  });
});
