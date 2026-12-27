// Fechamento de custo/preco — Task 8 FIX-ROUND 3 (SENSIVEL): trava DURA do Salvar amplo do Importado
// (_salvar_produto_importado_core). 2 reforcos NOVOS sobre o estado do round 2:
//  (R1) o gate de PRECO fechado passa a cobrir mudanca de CUSTO de compra (valor_unitario_m1, cotacao_ref, cotacao_final,
//       peso_kg, transporte_m2, desconto_pct e as etapas de importacao) — o custo recalcula o preco fechado por baixo via
//       _imp_recomputar_precos_modelo. Mudou custo com QUALQUER canal fechado => 42501 preco_fechado.
//  (R2) o CUSTO fechado do modelo espelho barra a edicao do Salvar amplo do Importado (grade/variante/insumo/custo entram na
//       composicao do custo) — 42501 custo_fechado, ANTES de mutar. Espelha o _salvar_grade_revenda_core.
// Aplica Task 8 (130000, JA com os 2 reforcos) DENTRO da txn do teste (aplicarArquivo: sem BEGIN/COMMIT, nunca \i), so na copia
// local, revertido ao fim. So morde escrita de USUARIO (auth.uid() presente, sem GUC de sistema). Recompute de sistema PASSA.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MIG8 = "supabase/migrations/20261221130000_fechamento_reforco_comprado.sql";

const U_TUDO = "0c0c0c0c-0000-4000-8000-0000000f0083";

async function semeiaUsuario(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [U_TUDO, `${U_TUDO}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1,$2,$3,'Fechador 8 R3','user')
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

/** Cria um produto importado espelhado num modelo (origem importado), com custo de compra e 1 etapa de mercadoria. */
async function importadoComCard(c: Client): Promise<{ produto: string; modelo: string }> {
  return semJwt(c, async () => {
    const modelo = (
      await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1,$2,'importado') RETURNING id`, [T, "T8R3 importado"])
    ).id;
    const produto = (
      await um<{ id: string }>(
        c,
        `INSERT INTO public.produtos_importados (tenant_id, nome, modelo_id, valor_unitario_m1, cotacao_ref, cotacao_final, peso_kg, transporte_m2, desconto_pct)
         VALUES ($1,$2,$3, 10, 1, 1, 0, 0, 0) RETURNING id`,
        [T, "T8R3 importado prod", modelo],
      )
    ).id;
    // 1 etapa de mercadoria 100% (para o conjunto de etapas atual ter conteudo; o Salvar que mandar _etapas tem de fechar 100%)
    await c.query(
      `INSERT INTO public.produto_importado_etapas (tenant_id, produto_importado_id, ordem, rotulo, base, percentual, cotacao)
       VALUES ($1,$2,0,'Merc','mercadoria',100,1)`,
      [T, produto],
    );
    await c.query(`DELETE FROM public.custo_recalculo_fila WHERE modelo_id=$1`, [modelo]);
    return { produto, modelo };
  });
}

async function fechaPreco(c: Client, modelo: string, canal: "varejo" | "atacado"): Promise<void> {
  await semJwt(c, async () => {
    const col = canal === "varejo" ? "preco_varejo_fechado_em" : "preco_atacado_fechado_em";
    const cnome = canal === "varejo" ? "preco_varejo_fechado_por_nome" : "preco_atacado_fechado_por_nome";
    await c.query(`UPDATE public.modelos SET ${col}='2026-01-02T03:04:05Z'::timestamptz, ${cnome}='Antigo P' WHERE id=$1`, [modelo]);
  });
}

async function fechaCusto(c: Client, modelo: string): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`UPDATE public.modelos SET custo_fechado_em='2026-01-02T03:04:05Z'::timestamptz, custo_fechado_por_nome='Antigo C' WHERE id=$1`, [modelo]);
  });
}

type Res = { ok: true; rows: unknown[] } | { ok: false; code: string; msg: string };
async function chama(c: Client, user: string | null, sql: string, params: unknown[] = []): Promise<Res> {
  await c.query("SAVEPOINT tr8r3");
  try {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [user ? JSON.stringify({ sub: user, role: "authenticated" }) : ""]);
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, params);
    await c.query("RESET ROLE");
    await c.query("ROLLBACK TO SAVEPOINT tr8r3");
    await c.query("RELEASE SAVEPOINT tr8r3");
    return { ok: true, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT tr8r3");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT tr8r3");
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

describe.skipIf(!RODA)("fechamento Task 8 FIX-ROUND 3 — trava DURA do Salvar amplo do Importado", () => {
  // ---- CASO 1: preço fechado barra MUDANÇA DE CUSTO (R1) ----
  it("CASO 1: Salvar amplo mudando valor_unitario_m1 com VAREJO fechado = 42501 preco_fechado (ASCII)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importadoComCard(c);
      await fechaPreco(c, modelo, "varejo"); // só o preço do varejo fechado — nenhum preço/markup tocado neste Salvar
      // muda o custo de compra (valor_unitario_m1 10 -> 20); mexe no preço derivado dos 2 canais → recusa (varejo fechado)
      const dados = JSON.stringify({ valor_unitario_m1: "20" });
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, '[]'::jsonb)`, [produto, dados]));
      expect(e.code).toBe("42501");
      expect(e.msg).toBe("preco_fechado");
      expect(e.msg).toMatch(/^[\x20-\x7e]*$/);
    });
  });

  it("CASO 1b: Salvar amplo mudando ETAPAS (cotação da etapa) com ATACADO fechado = preco_fechado", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importadoComCard(c);
      await fechaPreco(c, modelo, "atacado");
      // mesma etapa (merc 100%) mas com cotacao DIFERENTE (1 -> 2) = conjunto de etapas mudou → custo mudou → recusa
      const etapas = JSON.stringify([{ ordem: 0, rotulo: "Merc", base: "mercadoria", percentual: 100, cotacao: 2 }]);
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, '{}'::jsonb, '[]'::jsonb, $2::jsonb)`, [produto, etapas]));
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
    });
  });

  // ---- CASO 1c-1e: FIX-ROUND 4 (achados da revisão de segurança) ----
  it("CASO 1c: _etapas NULL (nao-array) APAGA as etapas (custo) — com ATACADO fechado agora recusa preco_fechado (achado #1 HIGH)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importadoComCard(c); // tem 1 etapa de mercadoria
      await fechaPreco(c, modelo, "atacado");
      // _etapas = null: o DELETE+reinsert usa coalesce(_etapas,'[]') e APAGARIA a etapa atual (custo). Round 4: o gate normaliza
      // de coalesce(_etapas,'[]') SEMPRE (nao so quando array) → detecta o apagamento como mudanca de custo → recusa.
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, '{}'::jsonb, '[]'::jsonb, NULL::jsonb)`, [produto]));
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
    });
  });

  it("CASO 1d: Salvar amplo com VARIANTE nova e PRECO (varejo) fechado (custo ABERTO) = preco_fechado (achado #2 — variante entra no custo)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importadoComCard(c);
      await fechaPreco(c, modelo, "varejo"); // só preço; custo aberto (senão seria custo_fechado)
      // variante nova (peso/qtd entram no custo → preço derivado muda). Reenvia a MESMA etapa p/ nao disparar por etapas.
      // E2 (999720): a soma das variantes tem de bater com a quantidade total (`A soma das variantes (10) difere da quantidade total (0)`).
      // O total (10) vai na SEMENTE, nao no `dados`: `qtd_total` tambem e entrada de custo (v_muda_custo ja nasceria true com 0 -> 10 e a
      // comparacao de variantes nunca seria alcancada). Com `dados` vazio so a VARIANTE nova pode causar a recusa (revisao I-1).
      await semJwt(c, async () => {
        await c.query(`UPDATE public.produtos_importados SET qtd_total = 10 WHERE id = $1`, [produto]);
      });
      const variantes = JSON.stringify([{ ordem: 0, peso: 0, qtd: 10 }]);
      const etapas = JSON.stringify([{ ordem: 0, rotulo: "Merc", base: "mercadoria", percentual: 100, cotacao: 1 }]);
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, '{}'::jsonb, $2::jsonb, $3::jsonb)`, [produto, variantes, etapas]));
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
    });
  });

  it("CASO 1e: Salvar amplo mudando MOEDA DE COMPRA com PRECO (varejo) fechado (custo ABERTO) = preco_fechado (achado #2 — moeda entra no custo)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importadoComCard(c);
      await fechaPreco(c, modelo, "varejo");
      // moeda_compra do seed é 'RMB' (default). Mudar p/ USD = mudanca de custo (base da conversao) → recusa.
      const dados = JSON.stringify({ moeda_compra: "USD" });
      const etapas = JSON.stringify([{ ordem: 0, rotulo: "Merc", base: "mercadoria", percentual: 100, cotacao: 1 }]);
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, $3::jsonb)`, [produto, dados, etapas]));
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
    });
  });

  // ---- CASO 2: markup/fixo (round 2) não regrediu ----
  it("CASO 2: Salvar amplo mudando o MARKUP do canal VAREJO fechado ainda recusa preco_fechado (round 2 intacto)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importadoComCard(c);
      await fechaPreco(c, modelo, "varejo");
      const dados = JSON.stringify({ markup_varejo: "2.5" });
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, '[]'::jsonb)`, [produto, dados]));
      expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
    });
  });

  // ---- CASO 3: passa sem mudar custo nem preço ----
  it("CASO 3: Salvar amplo que NÃO muda custo nem preço (só nome) com os 2 PREÇOS fechados (custo ABERTO) = PASSA", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importadoComCard(c);
      await fechaPreco(c, modelo, "varejo");
      await fechaPreco(c, modelo, "atacado");
      // só nome; reenvia as MESMAS etapas (merc 100% cotacao 1) e NENHUMA chave de custo → nada muda → passa
      const dados = JSON.stringify({ nome: "Importado renomeado" });
      const etapas = JSON.stringify([{ ordem: 0, rotulo: "Merc", base: "mercadoria", percentual: 100, cotacao: 1 }]);
      sucesso(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, $3::jsonb)`, [produto, dados, etapas]));
    });
  });

  // ---- CASO 4: custo fechado barra grade/variante (R2) ----
  it("CASO 4: Salvar amplo mudando VARIANTE com CUSTO fechado = 42501 custo_fechado (ASCII); preços ABERTOS", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importadoComCard(c);
      await fechaCusto(c, modelo); // só o custo fechado — preços abertos
      // Salvar amplo com uma variante nova; o custo fechado barra a edicao inteira ANTES de mutar
      // E2 (999720): a soma das variantes tem de bater com a quantidade total (`A soma das variantes (10) difere da quantidade total (0)`).
      // Total (10) na SEMENTE e `dados` vazio; reenvia a MESMA etapa (com `'[]'` a etapa da semente seria apagada e o custo mudaria por etapas,
      // nao pela variante) — assim so a VARIANTE nova pode causar a recusa (mesmo padrao do CASO 1d, revisao I-1).
      await semJwt(c, async () => {
        await c.query(`UPDATE public.produtos_importados SET qtd_total = 10 WHERE id = $1`, [produto]);
      });
      const variantes = JSON.stringify([{ ordem: 0, peso: 0, qtd: 10 }]);
      const etapas = JSON.stringify([{ ordem: 0, rotulo: "Merc", base: "mercadoria", percentual: 100, cotacao: 1 }]);
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, '{}'::jsonb, $2::jsonb, $3::jsonb)`, [produto, variantes, etapas]));
      expect(e.code).toBe("42501");
      expect(e.msg).toBe("custo_fechado");
      expect(e.msg).toMatch(/^[\x20-\x7e]*$/);
    });
  });

  it("CASO 4b: com CUSTO fechado até um Salvar amplo só-nome é barrado (a edição inteira trava — R2)", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importadoComCard(c);
      await fechaCusto(c, modelo);
      const dados = JSON.stringify({ nome: "X" });
      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, $2::jsonb, '[]'::jsonb, '[]'::jsonb)`, [produto, dados]));
      expect([e.code, e.msg]).toEqual(["42501", "custo_fechado"]);
    });
  });

  // ---- CASO 5: sistema (receber OC → recompute direto) passa ----
  it("CASO 5: recompute de sistema (app.preco_comprado_sistema='on' + app.custo_sistema='on') NÃO é barrado mesmo com custo+preço fechados", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const { produto, modelo } = await importadoComCard(c);
      await fechaPreco(c, modelo, "varejo");
      await fechaPreco(c, modelo, "atacado");
      await fechaCusto(c, modelo);
      // o receber OC de importado chama _imp_recomputar_precos_modelo DIRETO (liga app.preco_comprado_sistema). Simula:
      // com as GUCs de sistema ligadas, nem a trava de preço nem a de custo mordem (ambos os helpers saem cedo).
      await c.query("SAVEPOINT tr8sis");
      let okSis = false;
      let msgSis = "";
      try {
        await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U_TUDO, role: "authenticated" })]);
        await c.query("SET LOCAL app.preco_comprado_sistema='on'");
        await c.query("SET LOCAL app.custo_sistema='on'");
        await c.query(`SELECT public._imp_recomputar_precos_modelo($1::uuid)`, [produto]);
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

  // ---- CASO 6: produto NOVO (_id null) não dispara barra nenhuma ----
  it("CASO 6: produto NOVO (_id null) cria normalmente — sem modelo espelho, nenhuma barra (custo/preço) dispara", async () => {
    await withTx(async (c) => {
      await aplica(c);
      // _dados completo para criar um importado novo (grupo+categoria+nome), com custo de compra preenchido
      const grupo = (await um<{ id: string }>(c, `SELECT id FROM public.grupos_produto WHERE tenant_id=$1 LIMIT 1`, [T])).id;
      const categoria = (await um<{ id: string }>(c, `SELECT id FROM public.categorias_produto WHERE tenant_id=$1 LIMIT 1`, [T])).id;
      const dados = JSON.stringify({ nome: "Novo importado", grupo_id: grupo, categoria_id: categoria, valor_unitario_m1: "15" });
      const r = await chama(c, U_TUDO, `SELECT public.salvar_produto_importado(NULL, $1::jsonb, '[]'::jsonb, '[]'::jsonb)`, [dados]);
      sucesso(r);
    });
  });
});
