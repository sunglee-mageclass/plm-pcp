/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 5 (banco): "Editar em massa" numa transação só, respeitando a trava das Tasks 1–4.
 * Migration `supabase/migrations/20261231997000_obrig_editar_em_massa.sql` + inversos `_down` / `_down_drop` em `supabase/rollback/`.
 * Plano: `docs/superpowers/plans/2026-12-24-campos-obrigatorios.md` (Task 5); tarefa: `.superpowers/sdd/2026-12-24-campos-obrigatorios/task-5-brief.md` + `task-5-coordenador.md`.
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local, exceto o bloco de DUAS PESSOAS ao mesmo tempo (COMMIT real em 2 conexões; molde `fura_duas_pessoas` da Task 4) e a medida do Step 5.
 * A RPC roda como `authenticated` (o PostgREST) com o JWT de um usuário COMUM da Loja Teste (ou do super admin). `criarCard` do helper roda como dono: a trava direta nem o vê.
 * Fluxo: desenho_tecnico (a), em_negociacao (b), em_modelagem (c), em_pilotagem (d), aprovado (e); o Estilista (e o NCM, em alguns testes) é exigido a partir de `c`.
 * Nomes: `massa_*` = o contrato do brief; `fura_*` = tentativa de furar que TEM de ser recusada; `consequencia_*` = passa (ou recusa) por decisão registrada (Step 4b).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, um, semJwt, ehBancoLocal } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { conecta, destinoDaCorrida, dispara, entra, esperaBloqueio, pidDe } from "./lacrado-corrida-helpers";
import {
  FLUXO, OBRIG_FILA, T, U_COMUM, U_SUPER, criarCadastros, criarCard, criarCardComprado, criarCategoriaComGrupo, dropObrigSePreciso, entraComo, fechaPosicao, ligaModulosComprados, prepararLoja, rpc,
  type Cadastros, type OpcoesLoja,
} from "./obrig-helpers";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231997000_obrig_editar_em_massa.sql";
const DOWN = "supabase/rollback/20261231997000_obrig_editar_em_massa_down.sql";
const DROP = "supabase/rollback/20261231997000_obrig_editar_em_massa_down_drop.sql";
const RODA = hasDb && ehBancoLocal();
const SIG_CORE = "public._editar_cards_em_massa_core(jsonb)";
const SIG_WRAP = "public.editar_cards_em_massa(jsonb)";
const ler = (rel: string): string => readFileSync(ROOT + rel, "utf8");

/** Fluxo a..e (sem o Reprovado). */
const FLUXO5 = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "aprovado"] as const;
const [sa, sb, sc, sd, se] = FLUXO5;
/** Estilista exigido a partir de `c`. */
const LOJA: OpcoesLoja = { permitidos: ["estilista_definido"], colunas: { estilista_definido: sc }, fluxo: FLUXO5 };
/** Estilista e NCM exigidos a partir de `c`. */
const LOJA_EST_NCM: OpcoesLoja = { permitidos: ["estilista_definido", "ncm_preenchido"], colunas: { estilista_definido: sc, ncm_preenchido: sc }, fluxo: FLUXO5 };
/** Estilista exigido a partir de `c`, com o Reprovado DENTRO do fluxo (depois de d). */
const LOJA_REPROVADO: OpcoesLoja = { permitidos: ["estilista_definido"], colunas: { estilista_definido: sc }, fluxo: FLUXO };
/** O PRÓPRIO exige Estilista e Aviamento a partir de `c`; o COMPRADO só o Estilista (o Aviamento nunca é exigido do comprado). */
const LOJA_ORIGEM: OpcoesLoja = { permitidos: ["estilista_definido", "aviamento_definido"], colunas: { estilista_definido: sc, aviamento_definido: sc }, colunasComprado: { estilista_definido: sc }, fluxo: FLUXO5 };

// ───────────────────────── infraestrutura ─────────────────────────
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}
async function aplica(c: Client, rel: string): Promise<void> {
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, rel);
  } finally {
    await zeraTravas(c);
  }
}
const existe = async (c: Client, sig: string): Promise<boolean> => (await um<{ ok: boolean }>(c, "SELECT to_regprocedure($1) IS NOT NULL AS ok", [sig])).ok;
const md5Vivo = async (c: Client, sig: string): Promise<string | null> => (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
/** O `_core` está no texto do `_down` (`massa_indisponivel`)? */
const indisponivel = async (c: Client): Promise<boolean> => (await um<{ n: boolean }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) ~ 'massa_indisponivel' AS n", [SIG_CORE])).n;
/** Garante a 997000 viva (no texto de DEPOIS) NESTA txn: a migration é idempotente e aceita o texto do `_down`. */
async function garante(c: Client): Promise<void> {
  if ((await existe(c, SIG_CORE)) && (await existe(c, SIG_WRAP)) && !(await indisponivel(c))) return;
  await aplica(c, MIG);
}
/** Desfaz SÓ a 997000 NESTA txn (o `_down` e o `_down_drop`). */
async function sem997(c: Client): Promise<void> {
  await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "997000"));
}

/** Monta a Loja Teste (regra ligada) com o super admin dentro dela e devolve os cadastros mínimos. */
async function montar(c: Client, loja: OpcoesLoja = LOJA): Promise<Cadastros> {
  await garante(c);
  await prepararLoja(c, loja);
  await semJwt(c, async () => {
    await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]);
  });
  return criarCadastros(c);
}
/** Cria um colaborador a mais (outro Estilista possível). */
async function outroColab(c: Client, nome: string): Promise<string> {
  await entraComo(c, U_SUPER);
  return (await um<{ id: string }>(c, "INSERT INTO public.colaboradores (tenant_id, nome, tipo) VALUES ($1, $2, 'modelista') RETURNING id", [T, nome])).id;
}
/** Card "ANTIGO" (sem marcador de criação) da Loja Teste, por padrão em `c` com Estilista preenchido. */
const card = (c: Client, cad: Cadastros, campos: Record<string, unknown> = {}, extra: { status?: string | null; origem?: "interno" | "revenda" | "importado"; ordemEnviada?: boolean } = {}): Promise<string> =>
  criarCard(c, { autor: null, status: extra.status === undefined ? sc : extra.status, origem: extra.origem, ordemEnviada: extra.ordemEnviada, campos: { estilista_id: cad.colab, ...campos } });
/** `n` cards da Loja Teste de uma vez (como dono, sem marcador). `statusPlan` (opcional) grava o `status_planejamento` (ex.: `reprovado`); sem ele a coluna fica no padrão dela. */
async function cardsEmLote(c: Client, n: number, estilista: string | null, status: string | null = sc, statusPlan?: string): Promise<string[]> {
  return semJwt(c, async () =>
    (
      await c.query(
        `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento, estilista_id${statusPlan === undefined ? "" : ", status_planejamento"})
         SELECT $1, 'ITEST obrig massa ' || g, 'interno', true, $2, $3${statusPlan === undefined ? "" : ", $5"} FROM generate_series(1, $4) g RETURNING id`,
        statusPlan === undefined ? [T, status, estilista, n] : [T, status, estilista, n, statusPlan],
      )
    ).rows.map((r) => r.id as string),
  );
}
const campo = async (c: Client, id: string, col: string): Promise<any> => (await um<{ v: any }>(c, `SELECT "${col}" AS v FROM public.modelos WHERE id = $1`, [id])).v;
const tudoDe = async (c: Client, ids: string[]): Promise<Record<string, unknown>[]> =>
  (await c.query("SELECT to_jsonb(m) - 'rev' - 'updated_at' AS j FROM public.modelos m WHERE id = ANY($1::uuid[]) ORDER BY id", [ids])).rows.map((r) => r.j);

/** As 8 chaves do patch que apontam para cadastro da loja (o `_core` confere cada uma contra a própria tabela). */
const REFS = ["colecao_id", "categoria_principal_id", "subcategoria1_id", "subcategoria2_id", "estilista_id", "linha_id", "mes_id", "ano_id"] as const;
type Refs = Record<(typeof REFS)[number], string>;
/** Uma loja a mais (só na txn do teste). */
async function outraLoja(c: Client): Promise<string> {
  return semJwt(c, async () => (await um<{ id: string }>(c, "INSERT INTO public.tenants (nome) VALUES ('ITEST T5 outra loja refs') RETURNING id")).id);
}
/** Um cadastro de cada tipo na loja dada (`cad` = o Estilista e a Linha que a loja de teste já tem; sem ele, cria os dois). Como dono, sem login. */
async function refsDaLoja(c: Client, loja: string, cad: Cadastros | null): Promise<Refs> {
  return semJwt(c, async () => {
    const id = async (sql: string, args: unknown[]): Promise<string> => (await um<{ id: string }>(c, sql, args)).id;
    const cat = await id("INSERT INTO public.categorias_produto (tenant_id, nome) VALUES ($1, 'ITEST T5 categoria ref') RETURNING id", [loja]);
    return {
      colecao_id: await id("INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'ITEST T5 colecao ref') RETURNING id", [loja]),
      categoria_principal_id: cat,
      subcategoria1_id: await id("INSERT INTO public.subcategorias1_produto (tenant_id, nome, categoria_id) VALUES ($1, 'ITEST T5 sub1 ref', $2) RETURNING id", [loja, cat]),
      subcategoria2_id: await id("INSERT INTO public.subcategorias2_produto (tenant_id, nome, categoria_id) VALUES ($1, 'ITEST T5 sub2 ref', $2) RETURNING id", [loja, cat]),
      estilista_id: cad ? cad.colab : await id("INSERT INTO public.colaboradores (tenant_id, nome, tipo) VALUES ($1, 'ITEST T5 estilista ref', 'modelista') RETURNING id", [loja]),
      linha_id: cad ? cad.linha : await id("INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, 'ITEST T5 linha ref') RETURNING id", [loja]),
      mes_id: await id("INSERT INTO public.meses (tenant_id, mes, ordem) VALUES ($1, 'ITEST T5 mes', 99) RETURNING id", [loja]),
      ano_id: await id("INSERT INTO public.anos (tenant_id, ano) VALUES ($1, 'T5-ano') RETURNING id", [loja]),
    };
  });
}

type Grupo = { ids: string[]; patch: Record<string, unknown> };
/** Chama a RPC como `authenticated` (usuário comum por padrão) num SAVEPOINT; `fechaPosicao` (dentro de `rpc`) faz o papel do COMMIT. */
const massa = (c: Client, grupos: unknown, como: "comum" | "super" = "comum"): Promise<number> => rpc(c, "public.editar_cards_em_massa($1::jsonb)", [JSON.stringify(grupos)], como);
/** Mesma chamada com o JWT de um usuário qualquer (ou sem login: `null`). */
async function massaComo(c: Client, uid: string | null, grupos: unknown): Promise<number> {
  await entraComo(c, uid);
  await c.query("SAVEPOINT massa_uid");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query("SELECT public.editar_cards_em_massa($1::jsonb) AS r", [JSON.stringify(grupos)]);
    await fechaPosicao(c);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT massa_uid");
    return r.rows[0].r;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT massa_uid");
    await c.query("RELEASE SAVEPOINT massa_uid");
    throw e;
  }
}
const recusa = (message: string) => ({ code: "P0001", message });
const faltando = (id: string, chaves: string[], prefixo = "obrigatorios_faltando"): string => `${prefixo}: ${id}=${chaves.join(",")}`;
/** Usuário da Loja Teste só com as permissões dadas (página → pode_editar). */
async function criarUsuario(c: Client, perms: Record<string, boolean>): Promise<string> {
  const uid = randomUUID();
  await semJwt(c, async () => {
    await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [uid, `${uid}@t5.teste`]);
    await c.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'T5 usuario', 'user')", [uid, T, `${uid}@t5.teste`]);
    for (const [pagina, editar] of Object.entries(perms)) {
      await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, $4)", [uid, T, pagina, editar]);
    }
  });
  return uid;
}

// ───────────────────────── 1) o contrato do brief ─────────────────────────
describe.skipIf(!RODA)("obrig-massa — o contrato (massa_*)", () => {
  it("massa_feliz: 2 grupos, 3 cards, tudo gravado, devolve 3", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const [a, b, d] = [await card(c, cad), await card(c, cad), await card(c, cad)];
      const n = await massa(c, [
        { ids: [a, b], patch: { linha_id: cad.linha, semana: "7", subcolecao: "Sub T5", versao: 2 } },
        { ids: [d], patch: { categoria_principal_id: cad.cat1, data_lancamento: "2027-03-01", data_lancamento_real: null, status_planejamento: "em_planejamento", origem: "interno" } },
      ]);
      expect(n).toBe(3);
      for (const id of [a, b]) {
        expect([await campo(c, id, "linha_id"), await campo(c, id, "semana"), await campo(c, id, "subcolecao"), await campo(c, id, "versao")]).toEqual([cad.linha, "7", "Sub T5", 2]);
      }
      expect([await campo(c, d, "categoria_principal_id"), await campo(c, d, "status_planejamento"), await campo(c, d, "linha_id")]).toEqual([cad.cat1, "em_planejamento", null]);
      expect(String(await campo(c, d, "data_lancamento")).slice(0, 10)).not.toBe("");
    });
  });

  it("massa_tudo_ou_nada: o grupo 1 está ok e o grupo 2 tem um card bloqueado → recusa e o grupo 1 NÃO ficou gravado", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const ok = await card(c, cad);
      const bloqueado = await card(c, cad, { estilista_id: null });
      const antes = await tudoDe(c, [ok, bloqueado]);
      await expect(massa(c, [{ ids: [ok], patch: { linha_id: cad.linha } }, { ids: [bloqueado], patch: { linha_id: cad.linha } }])).rejects.toMatchObject(recusa(faltando(bloqueado, ["estilista_definido"])));
      expect(await tudoDe(c, [ok, bloqueado])).toEqual(antes);
      expect(await campo(c, ok, "linha_id")).toBeNull();
    });
  });

  it("massa_muitos_bloqueados: 60 cards bloqueados → mensagem com 40 ids e ';+20', nada gravado", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const ids = await cardsEmLote(c, 60, null);
      let msg = "";
      try {
        await massa(c, [{ ids, patch: { linha_id: cad.linha } }]);
      } catch (e) {
        expect((e as { code?: string }).code).toBe("P0001");
        msg = (e as Error).message;
      }
      expect(msg.startsWith("obrigatorios_faltando: ")).toBe(true);
      const partes = msg.slice("obrigatorios_faltando: ".length).split(";");
      expect(partes).toHaveLength(41);
      expect(partes[40]).toBe("+20");
      const quarenta = partes.slice(0, 40);
      // os 40 primeiros pela ordem do id (texto), cada um com a chave que falta
      const esperados = (await c.query("SELECT id::text AS id FROM public.modelos WHERE id = ANY($1::uuid[]) ORDER BY id::text LIMIT 40", [ids])).rows.map((r) => `${r.id}=estilista_definido`);
      expect(quarenta).toEqual(esperados);
      expect((await c.query("SELECT count(*)::int AS n FROM public.modelos WHERE id = ANY($1::uuid[]) AND linha_id IS NOT NULL", [ids])).rows[0].n).toBe(0);
    });
  });

  it("massa_so_obrigatorio_passa (D8): o patch preenche o Estilista exigido em cards que também têm o NCM exigido vazio → passa", async () => {
    await withTx(async (c) => {
      const cad = await montar(c, LOJA_EST_NCM);
      const ids = [await card(c, cad, { estilista_id: null }), await card(c, cad, { estilista_id: null })];
      expect(await massa(c, [{ ids, patch: { estilista_id: cad.colab } }])).toBe(2);
      for (const id of ids) expect(await campo(c, id, "estilista_id")).toBe(cad.colab);
      // controle: mexer em outra coisa nesses cards (NCM ainda vazio) recusa
      await expect(massa(c, [{ ids: [ids[0]], patch: { semana: "9" } }])).rejects.toMatchObject(recusa(faltando(ids[0], ["ncm_preenchido"])));
    });
  });

  it("massa_corrige_obrigatorio_passa (R3): trocar o Estilista exigido que já tinha valor, com o NCM vazio, passa; esvaziá-lo recusa", async () => {
    await withTx(async (c) => {
      const cad = await montar(c, LOJA_EST_NCM);
      const outro = await outroColab(c, "ITEST T5 outro estilista");
      const x = await card(c, cad); // estilista = colab, NCM vazio
      expect(await massa(c, [{ ids: [x], patch: { estilista_id: outro } }])).toBe(1);
      expect(await campo(c, x, "estilista_id")).toBe(outro);
      await expect(massa(c, [{ ids: [x], patch: { estilista_id: null } }])).rejects.toMatchObject(recusa(faltando(x, ["estilista_definido", "ncm_preenchido"])));
      expect(await campo(c, x, "estilista_id")).toBe(outro);
    });
  });

  it("massa_categoria_zera_sub: o patch de Categoria com subcategoria1_id = null e a Subcategoria 1 exigida recusa; com a sub nova preenchida passa", async () => {
    await withTx(async (c) => {
      const cad = await montar(c, { permitidos: ["subcategoria1_definida"], colunas: { subcategoria1_definida: sc }, fluxo: FLUXO5 });
      const g1 = await criarCategoriaComGrupo(c, "T5-1");
      const g2 = await criarCategoriaComGrupo(c, "T5-2");
      const x = await card(c, cad, { categoria_principal_id: g1.cat, subcategoria1_id: g1.sub1 });
      await expect(massa(c, [{ ids: [x], patch: { categoria_principal_id: g2.cat, subcategoria1_id: null, subcategoria2_id: null } }])).rejects.toMatchObject(recusa(faltando(x, ["subcategoria1_definida"])));
      expect([await campo(c, x, "categoria_principal_id"), await campo(c, x, "subcategoria1_id")]).toEqual([g1.cat, g1.sub1]);
      expect(await massa(c, [{ ids: [x], patch: { categoria_principal_id: g2.cat, subcategoria1_id: g2.sub1, subcategoria2_id: null } }])).toBe(1);
      expect(await campo(c, x, "subcategoria1_id")).toBe(g2.sub1);
    });
  });

  it("massa_outra_loja: um id de outra loja misturado recusa com P0002 nao_encontrado: modelo e nada fica gravado", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const meu = await card(c, cad);
      const outro = await semJwt(c, async () => {
        const loja = (await um<{ id: string }>(c, "INSERT INTO public.tenants (nome) VALUES ('ITEST T5 outra loja') RETURNING id")).id;
        return (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'ITEST T5 card de outra loja', 'interno') RETURNING id", [loja])).id;
      });
      await expect(massa(c, [{ ids: [meu, outro], patch: { linha_id: cad.linha } }])).rejects.toMatchObject({ code: "P0002", message: "nao_encontrado: modelo" });
      expect(await campo(c, meu, "linha_id")).toBeNull();
      expect(await campo(c, outro, "linha_id")).toBeNull();
      // o id que não existe em loja nenhuma dá a MESMA resposta (sem oráculo)
      await expect(massa(c, [{ ids: [randomUUID()], patch: { linha_id: cad.linha } }])).rejects.toMatchObject({ code: "P0002", message: "nao_encontrado: modelo" });
    });
  });

  it("massa_campo_invalido: chave fora da lista fechada (preco_venda) recusa e nada fica gravado", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad);
      await expect(massa(c, [{ ids: [x], patch: { preco_venda: 99 } }])).rejects.toMatchObject(recusa("massa_campo_invalido: preco_venda"));
      // várias chaves ruins: a lista inteira, em ordem, sem repetir; e uma chave boa junto não salva
      await expect(massa(c, [{ ids: [x], patch: { linha_id: cad.linha, nome: "x", ncm: "1" } }, { ids: [x], patch: { ncm: "2" } }])).rejects.toMatchObject(recusa("massa_campo_invalido: ncm,nome"));
      expect(await campo(c, x, "linha_id")).toBeNull();
    });
  });

  it("massa_sem_pagina: usuário sem a página do Planejamento/Desenvolvimento recebe 42501 e nada é gravado", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad);
      const u = await criarUsuario(c, { criacao_plan_tecido: true });
      await expect(massaComo(c, u, [{ ids: [x], patch: { linha_id: cad.linha } }])).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("sem_permissao_pagina") });
      expect(await campo(c, x, "linha_id")).toBeNull();
    });
  });

  it("massa_somente_leitura: usuário que só VÊ o Planejamento (sem editar) recebe 42501; quem edita só o Desenvolvimento passa (cruzamento = OU)", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad);
      const leitor = await criarUsuario(c, { criacao_planejamento: false, criacao_desenvolvimento: false });
      await expect(massaComo(c, leitor, [{ ids: [x], patch: { linha_id: cad.linha } }])).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("sem_permissao_pagina") });
      expect(await campo(c, x, "linha_id")).toBeNull();
      const dev = await criarUsuario(c, { criacao_planejamento: false, criacao_desenvolvimento: true });
      expect(await massaComo(c, dev, [{ ids: [x], patch: { linha_id: cad.linha } }])).toBe(1);
      expect(await campo(c, x, "linha_id")).toBe(cad.linha);
    });
  });

  it("massa_loja_inativa: com a loja inativa a RPC recusa e nada é gravado", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad);
      await semJwt(c, async () => c.query("UPDATE public.tenants SET ativo = false WHERE id = $1", [T]));
      await expect(massa(c, [{ ids: [x], patch: { linha_id: cad.linha } }])).rejects.toMatchObject({ code: expect.stringMatching(/^(42501|P0002|P0001)$/) });
      await semJwt(c, async () => c.query("UPDATE public.tenants SET ativo = true WHERE id = $1", [T]));
      expect(await campo(c, x, "linha_id")).toBeNull();
    });
  });

  it("massa_modulo_desligado: com o módulo Criação desligado na loja a RPC recusa com 42501 modulo_desligado", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad);
      await semJwt(c, async () => c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\": false}'::jsonb WHERE tenant_id = $1", [T]));
      await expect(massa(c, [{ ids: [x], patch: { linha_id: cad.linha } }])).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("modulo_desligado") });
      expect(await campo(c, x, "linha_id")).toBeNull();
    });
  });

  it("massa_colunas_protegidas: lancado, custo_fechado_em, lacrado e status_desenvolvimento viram massa_campo_invalido — e TODA outra coluna de modelos também (a lista é fechada)", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad);
      for (const k of ["lancado", "custo_fechado_em", "lacrado", "status_desenvolvimento"]) {
        await expect(massa(c, [{ ids: [x], patch: { [k]: null } }]), k).rejects.toMatchObject(recusa(`massa_campo_invalido: ${k}`));
      }
      const LISTA = ["colecao_id", "colecao", "subcolecao", "categoria_principal_id", "subcategoria1_id", "subcategoria2_id", "estilista_id", "linha_id", "origem", "semana", "mes_id", "ano_id", "status_planejamento", "versao", "data_lancamento", "data_lancamento_real"];
      const cols = (await c.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' ORDER BY ordinal_position")).rows.map((r) => r.column_name as string);
      expect(cols.length).toBeGreaterThan(60);
      for (const k of cols.filter((n) => !LISTA.includes(n))) {
        await expect(massa(c, [{ ids: [x], patch: { [k]: null } }]), k).rejects.toMatchObject(recusa(`massa_campo_invalido: ${k}`));
      }
      expect(LISTA.every((k) => cols.includes(k)), "as 16 chaves existem em modelos").toBe(true);
    });
  });

  it("massa_card_lacrado_grava_e_grade_intacta: o Lacrado trava só a grade e a massa não toca a grade — card fechado aceita o patch de estilista_id e as linhas de modelo_grades ficam idênticas", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const outro = await outroColab(c, "ITEST T5 estilista lacrado");
      const x = await card(c, cad);
      await semJwt(c, async () => {
        await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{\"38|P\": 3, \"40|M\": 2}'::jsonb, 5)", [x]);
        await c.query("SELECT set_config('app.lacrado_rpc', 'on', true)");
        await c.query("UPDATE public.modelos SET lacrado = true, lacrado_em = now(), lacrado_por_nome = 'ITEST T5' WHERE id = $1", [x]);
        await c.query("SELECT set_config('app.lacrado_rpc', '', true)");
      });
      expect(await campo(c, x, "lacrado")).toBe(true);
      const grade = async () => (await c.query("SELECT to_jsonb(g) AS j FROM public.modelo_grades g WHERE modelo_id = $1 ORDER BY id", [x])).rows.map((r) => r.j);
      const antes = await grade();
      expect(antes).toHaveLength(1);
      expect(await massa(c, [{ ids: [x], patch: { estilista_id: outro, linha_id: cad.linha } }])).toBe(1);
      expect(await campo(c, x, "estilista_id")).toBe(outro);
      expect(await campo(c, x, "lacrado")).toBe(true);
      expect(await grade()).toEqual(antes);
    });
  });

  it("massa_origem_alem_do_teto_recusa (R8): o patch de origem num card além do teto da origem nova e com o obrigatório vazio é recusado e nada ficou gravado; dentro do teto passa", async () => {
    await withTx(async (c) => {
      const cad = await montar(c, LOJA_ORIGEM);
      // comprado em e (o comprado não tem teto): virar PRÓPRIO leva o teto c com o Aviamento vazio → recusa
      const alem = await card(c, cad, {}, { status: se, origem: "revenda", ordemEnviada: false });
      await expect(massa(c, [{ ids: [alem], patch: { origem: "interno" } }])).rejects.toMatchObject(recusa(faltando(alem, ["aviamento_definido"], "obrigatorios_faltando_mover")));
      expect(await campo(c, alem, "origem")).toBe("revenda");
      expect(await campo(c, alem, "status_desenvolvimento")).toBe(se);
      // dentro do teto: o card em c vira próprio (c é o teto) e passa; e o outro, em e e COM Aviamento... o Aviamento não é uma chave do card: o teto só olha onde ele está
      const dentro = await card(c, cad, {}, { status: sc, origem: "revenda", ordemEnviada: false });
      expect(await massa(c, [{ ids: [dentro], patch: { origem: "interno" } }])).toBe(1);
      expect(await campo(c, dentro, "origem")).toBe("interno");
      // tudo ou nada com um card bom no mesmo lote
      const bom = await card(c, cad, {}, { status: sb, origem: "revenda", ordemEnviada: false });
      await expect(massa(c, [{ ids: [bom, alem], patch: { origem: "interno" } }])).rejects.toMatchObject(recusa(faltando(alem, ["aviamento_definido"], "obrigatorios_faltando_mover")));
      expect(await campo(c, bom, "origem")).toBe("revenda");
    });
  });

  it("massa_sai_de_reprovado_alem_do_teto_recusa (R8): o patch de status_planejamento que tira o card do Reprovado além do teto e com o obrigatório vazio é recusado; dentro do teto passa", async () => {
    await withTx(async (c) => {
      const cad = await montar(c, LOJA_REPROVADO);
      const alem = await card(c, cad, { estilista_id: null, status_planejamento: "reprovado" }, { status: se });
      await expect(massa(c, [{ ids: [alem], patch: { status_planejamento: "em_planejamento" } }])).rejects.toMatchObject(recusa(faltando(alem, ["estilista_definido"], "obrigatorios_faltando_mover")));
      expect(await campo(c, alem, "status_planejamento")).toBe("reprovado");
      // dentro do teto (b antes de c): sair do Reprovado passa, mesmo com o Estilista vazio
      const dentro = await card(c, cad, { estilista_id: null, status_planejamento: "reprovado" }, { status: sb });
      expect(await massa(c, [{ ids: [dentro], patch: { status_planejamento: "em_planejamento" } }])).toBe(1);
      expect(await campo(c, dentro, "status_planejamento")).toBe("em_planejamento");
      // com o obrigatório preenchido, além do teto também passa
      const cheio = await card(c, cad, { status_planejamento: "reprovado" }, { status: se });
      expect(await massa(c, [{ ids: [cheio], patch: { status_planejamento: "em_planejamento" } }])).toBe(1);
    });
  });

  it("massa_deixa_autor_na_auditoria: o card gravado pela massa registra QUEM gravou (o JWT de quem chamou) e a hora", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad);
      await massa(c, [{ ids: [x], patch: { linha_id: cad.linha } }]);
      // o card nasceu como dono (sem login): o INSERT sai como `criar` sem autor; a edição da massa é a única linha `editar` do card
      const r = await c.query("SELECT user_id, created_at, dados FROM public.audit_log WHERE tabela = 'modelos' AND registro_id = $1 AND acao = 'editar'", [x]);
      expect(r.rows).toHaveLength(1);
      expect(r.rows[0].user_id).toBe(U_COMUM);
      expect(r.rows[0].created_at).toBeTruthy();
      expect(JSON.stringify(r.rows[0].dados)).toContain(cad.linha);
    });
  });
});

// ───────────────────────── 2) Step 4b — como alguém fura esta trava? ─────────────────────────
describe.skipIf(!RODA)("obrig-massa — fura_* e consequencia_* (Step 4b)", () => {
  // (1) API direta
  it("fura_chave_repetida_em_dois_grupos: a mesma chave em dois grupos para o mesmo card grava na ORDEM dos grupos (o último vence) e o total conta as duas gravações", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const outraLinha = await semJwt(c, async () => (await um<{ id: string }>(c, "INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, 'ITEST T5 linha 2') RETURNING id", [T])).id);
      const x = await card(c, cad);
      const n = await massa(c, [{ ids: [x], patch: { linha_id: cad.linha } }, { ids: [x], patch: { linha_id: outraLinha } }]);
      expect(n).toBe(2);
      expect(await campo(c, x, "linha_id")).toBe(outraLinha);
      expect(await massa(c, [{ ids: [x], patch: { linha_id: outraLinha } }, { ids: [x], patch: { linha_id: cad.linha } }])).toBe(2);
      expect(await campo(c, x, "linha_id")).toBe(cad.linha);
    });
  });

  it("fura_mesmo_card_em_dois_grupos_esvazia: um grupo preenche e o outro esvazia o obrigatório → o veredito é do estado FINAL (recusa); na ordem inversa passa", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad, { estilista_id: null }); // vazio
      const preenche: Grupo = { ids: [x], patch: { estilista_id: cad.colab } };
      const esvazia: Grupo = { ids: [x], patch: { estilista_id: null } };
      // (3) ordem diferente: preenche → esvazia = estado final vazio: recusa (o card era vazio antes e depois: nada melhorou, e mexeu no card)
      await expect(massa(c, [preenche, { ids: [x], patch: { linha_id: cad.linha } }, esvazia])).rejects.toMatchObject(recusa(faltando(x, ["estilista_definido"])));
      expect(await campo(c, x, "estilista_id")).toBeNull();
      expect(await campo(c, x, "linha_id")).toBeNull();
      // esvazia → preenche = estado final cheio: passa
      expect(await massa(c, [esvazia, { ids: [x], patch: { linha_id: cad.linha } }, preenche])).toBe(3);
      expect(await campo(c, x, "estilista_id")).toBe(cad.colab);
      // card CHEIO: preenche e depois esvazia junto de outra mudança recusa (esvaziar o que já valia); esvazia e depois preenche passa
      const y = await card(c, cad);
      await expect(massa(c, [{ ids: [y], patch: { linha_id: cad.linha } }, esvazia.ids[0] === x ? { ids: [y], patch: { estilista_id: null } } : esvazia])).rejects.toMatchObject(recusa(faltando(y, ["estilista_definido"])));
      expect(await massa(c, [{ ids: [y], patch: { estilista_id: null } }, { ids: [y], patch: { estilista_id: cad.colab, linha_id: cad.linha } }])).toBe(2);
    });
  });

  it("fura_ids_vazio_e_patch_vazio: grupo sem ids ou sem patch é um no-op (conta 0) e NUNCA vira UPDATE sem SET; lista vazia devolve 0; mas a posse e a lista fechada valem ANTES (id alheio ou chave ruim num grupo vazio recusa)", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad);
      const antes = await tudoDe(c, [x]);
      expect(await massa(c, [])).toBe(0);
      expect(await massa(c, [{ ids: [], patch: { linha_id: cad.linha } }])).toBe(0);
      expect(await massa(c, [{ ids: [x], patch: {} }])).toBe(0);
      expect(await massa(c, [{ ids: [x], patch: {} }, { ids: [], patch: {} }])).toBe(0);
      expect(await massa(c, [{ ids: [], patch: { linha_id: cad.linha } }, { ids: [x], patch: { linha_id: cad.linha } }])).toBe(1);
      expect(await tudoDe(c, [x])).not.toEqual(antes);
      // chave ruim e id alheio recusam mesmo em grupo que não gravaria nada
      await expect(massa(c, [{ ids: [], patch: { ncm: "1" } }])).rejects.toMatchObject(recusa("massa_campo_invalido: ncm"));
      await expect(massa(c, [{ ids: [randomUUID()], patch: {} }])).rejects.toMatchObject({ code: "P0002" });
    });
  });

  it("fura_forma_e_tipo_errados: _grupos que não é lista, grupo que não é objeto, ids/patch de forma errada, valor de tipo errado (objeto, lista, texto onde é número, texto onde é uuid) recusam e nada fica gravado", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad);
      const antes = await tudoDe(c, [x]);
      const forma = async (g: unknown, esperado: Record<string, unknown>): Promise<void> => {
        await expect(massa(c, g), JSON.stringify(g)).rejects.toMatchObject(esperado);
      };
      await forma({ ids: [x], patch: { linha_id: cad.linha } }, recusa("massa_grupos_invalidos: esperado uma lista"));
      await forma(null, recusa("massa_grupos_invalidos: esperado uma lista"));
      await forma("x", recusa("massa_grupos_invalidos: esperado uma lista"));
      await forma([null], recusa("massa_grupo_invalido: 1"));
      await forma([[x]], recusa("massa_grupo_invalido: 1"));
      await forma([{ ids: [x] }], recusa("massa_grupo_invalido: 1"));
      await forma([{ patch: { linha_id: cad.linha } }], recusa("massa_grupo_invalido: 1"));
      await forma([{ ids: x, patch: { linha_id: cad.linha } }], recusa("massa_grupo_invalido: 1"));
      await forma([{ ids: [x], patch: [cad.linha] }], recusa("massa_grupo_invalido: 1"));
      await forma([{ ids: [x], patch: { linha_id: cad.linha }, extra: 1 }], recusa("massa_grupo_invalido: 1"));
      await forma([{ ids: [x], patch: { linha_id: cad.linha } }, { ids: [null], patch: {} }], recusa("massa_grupo_invalido: 2"));
      await forma([{ ids: [x, 7], patch: { linha_id: cad.linha } }], recusa("massa_grupo_invalido: 1"));
      await forma([{ ids: [x], patch: { semana: { a: 1 } } }], recusa("massa_valor_invalido: semana"));
      await forma([{ ids: [x], patch: { subcolecao: ["a"] } }], recusa("massa_valor_invalido: subcolecao"));
      await forma([{ ids: [x], patch: { versao: true } }], recusa("massa_valor_invalido: versao"));
      await forma([{ ids: ["nao-e-uuid"], patch: { linha_id: cad.linha } }], { code: "22P02" });
      await forma([{ ids: [x], patch: { versao: "abc" } }], { code: "22P02" });
      await forma([{ ids: [x], patch: { estilista_id: "nao-e-uuid" } }], { code: "22P02" });
      await forma([{ ids: [x], patch: { data_lancamento: "ontem" } }], { code: "22007" });
      await forma([{ ids: [x], patch: { versao: null } }], { code: "23502" });
      await forma([{ ids: [x], patch: { origem: null } }], { code: "23502" });
      await forma([{ ids: [x], patch: { origem: "inventada" } }], { code: "23514" });
      await forma([{ ids: [x], patch: { status_planejamento: "Reprovado " } }], { code: "23514" });
      expect(await tudoDe(c, [x])).toEqual(antes);
    });
  });

  it("fura_caminho_antigo_update_direto: o UPDATE direto por grupo (o do diálogo de hoje) cai no gatilho da Task 4 e recusa o card com obrigatório vazio; a RPC chega ao MESMO veredito", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad, { estilista_id: null });
      await entraComo(c, U_COMUM);
      await c.query("SAVEPOINT direto");
      await c.query("SET LOCAL ROLE authenticated");
      await expect(c.query("UPDATE public.modelos SET linha_id = $2 WHERE id = ANY($1::uuid[])", [[x], cad.linha])).rejects.toMatchObject(recusa(faltando(x, ["estilista_definido"])));
      await c.query("ROLLBACK TO SAVEPOINT direto");
      await c.query("RESET ROLE");
      await expect(massa(c, [{ ids: [x], patch: { linha_id: cad.linha } }])).rejects.toMatchObject(recusa(faltando(x, ["estilista_definido"])));
    });
  });

  // (2) UPDATE/INSERT direto: o _core não é chamável de fora
  it("fura_core_sem_execute: o _core não tem EXECUTE para authenticated, anon nem PUBLIC (chamá-lo direto dá 42501); o wrapper é de authenticated e não de anon/PUBLIC; as duas são DEFINER com search_path fixo", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad);
      const priv = async (papel: string, sig: string): Promise<boolean> => (await um<{ x: boolean }>(c, "SELECT has_function_privilege($1, to_regprocedure($2), 'EXECUTE') AS x", [papel, sig])).x;
      expect(await priv("authenticated", SIG_CORE)).toBe(false);
      expect(await priv("anon", SIG_CORE)).toBe(false);
      expect(await priv("authenticated", SIG_WRAP)).toBe(true);
      expect(await priv("anon", SIG_WRAP)).toBe(false);
      const publico = await c.query(
        "SELECT p.proname FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = ANY (ARRAY[to_regprocedure($1), to_regprocedure($2)]) AND a.privilege_type = 'EXECUTE' AND a.grantee = 0",
        [SIG_CORE, SIG_WRAP],
      );
      expect(publico.rows).toEqual([]);
      const p = await c.query("SELECT proname, prosecdef, provolatile, proconfig FROM pg_proc WHERE oid = ANY (ARRAY[to_regprocedure($1), to_regprocedure($2)]) ORDER BY proname", [SIG_CORE, SIG_WRAP]);
      expect(p.rows).toEqual([
        { proname: "_editar_cards_em_massa_core", prosecdef: true, provolatile: "v", proconfig: ["search_path=public"] },
        { proname: "editar_cards_em_massa", prosecdef: true, provolatile: "v", proconfig: ["search_path=public"] },
      ]);
      // chamar o _core como authenticated: sem permissão (e nada grava)
      await entraComo(c, U_COMUM);
      await c.query("SAVEPOINT core_direto");
      await c.query("SET LOCAL ROLE authenticated");
      await expect(c.query("SELECT public._editar_cards_em_massa_core($1::jsonb)", [JSON.stringify([{ ids: [x], patch: { linha_id: cad.linha } }])])).rejects.toMatchObject({ code: "42501" });
      await c.query("ROLLBACK TO SAVEPOINT core_direto");
      await c.query("RESET ROLE");
      // como anon: o wrapper também não
      await entraComo(c, null);
      await c.query("SAVEPOINT anon");
      await c.query("SET LOCAL ROLE anon");
      await expect(c.query("SELECT public.editar_cards_em_massa($1::jsonb)", [JSON.stringify([])])).rejects.toMatchObject({ code: "42501" });
      await c.query("ROLLBACK TO SAVEPOINT anon");
      await c.query("RESET ROLE");
      expect(await campo(c, x, "linha_id")).toBeNull();
    });
  });

  it("fura_sem_login: sem JWT o wrapper recusa com 42501 nao_autenticado e nada é gravado", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad);
      await expect(massaComo(c, null, [{ ids: [x], patch: { linha_id: cad.linha } }])).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("nao_autenticado") });
      expect(await campo(c, x, "linha_id")).toBeNull();
    });
  });

  // (3) ordem diferente: coberto em fura_mesmo_card_em_dois_grupos_esvazia; a posição julgada é a de ANTES
  it("fura_reprovado_com_outra_mudanca: patch de status_planejamento = reprovado junto de esvaziar o obrigatório é julgado pela posição de ANTES (recusa); reprovar sozinho passa, e depois esvaziar passa (Reprovado livre: consequência aceita, D4/D9)", async () => {
    await withTx(async (c) => {
      const cad = await montar(c, LOJA_REPROVADO);
      const x = await card(c, cad); // em c, com estilista
      await expect(massa(c, [{ ids: [x], patch: { status_planejamento: "reprovado", estilista_id: null } }])).rejects.toMatchObject(recusa(faltando(x, ["estilista_definido"])));
      expect([await campo(c, x, "status_planejamento"), await campo(c, x, "estilista_id")]).toEqual([expect.not.stringMatching(/^reprovado$/), cad.colab]);
      expect(await massa(c, [{ ids: [x], patch: { status_planejamento: "reprovado" } }])).toBe(1);
      expect(await massa(c, [{ ids: [x], patch: { estilista_id: null } }])).toBe(1); // sem posição: nada é exigido
      expect(await campo(c, x, "estilista_id")).toBeNull();
      // voltar do Reprovado com o obrigatório vazio, além do teto: é a trava de volta ao kanban (R8): recusa
      await semJwt(c, async () => c.query("UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [x, se]));
      await expect(massa(c, [{ ids: [x], patch: { status_planejamento: "em_planejamento" } }])).rejects.toMatchObject(recusa(faltando(x, ["estilista_definido"], "obrigatorios_faltando_mover")));
    });
  });

  it("fura_coluna_manual_com_chave_ligada: com o kanban automático ligado a posição julgada é a mesma do UPDATE direto da Task 4 (a derivação, já com o teto do card; o card FIXADO à mão em coluna manual vale pela coluna em que está, R6/D9) e nunca a que o chamador escolhe: a massa não move card, nem cria posição que escape", async () => {
    await withTx(async (c) => {
      // (1) derivação cai em c (c é automática): esvaziar o Estilista recusa mesmo com o card gravado na 1ª coluna
      const cad = await montar(c, { ...LOJA, kanbanAuto: true, requisitos: { desenho_tecnico: ["ordem_criacao_enviada"], em_negociacao: ["ordem_criacao_enviada"], em_modelagem: ["ordem_criacao_enviada"] } });
      const cedo = await card(c, cad, {}, { status: sa });
      await expect(massa(c, [{ ids: [cedo], patch: { estilista_id: null } }])).rejects.toMatchObject(recusa(faltando(cedo, ["estilista_definido"])));
      expect(await campo(c, cedo, "estilista_id")).toBe(cad.colab);
      const statusAntes = await campo(c, cedo, "status_desenvolvimento");
      expect(await massa(c, [{ ids: [cedo], patch: { linha_id: cad.linha } }])).toBe(1);
      expect(await campo(c, cedo, "status_desenvolvimento")).toBe(statusAntes); // a massa não move card
      // (2) c, d e e são colunas MANUAIS (a derivação para em b): o card fixado em d vale pela coluna em que ESTÁ (d, depois do teto c) — igual ao UPDATE direto (Task 6B, R6/D9; antes da 998500 a massa o julgava
      // pela derivação, b, e deixava esvaziar o que a gravação direta recusava): esvaziar recusa e o status fica; o card fixado ANTES do teto (b) segue livre
      await prepararLoja(c, { ...LOJA, kanbanAuto: true, requisitos: { desenho_tecnico: ["ordem_criacao_enviada"], em_negociacao: ["ordem_criacao_enviada"] } });
      const fixado = await card(c, cad, {}, { status: sd });
      await expect(massa(c, [{ ids: [fixado], patch: { estilista_id: null } }])).rejects.toMatchObject(recusa(faltando(fixado, ["estilista_definido"])));
      expect(await campo(c, fixado, "estilista_id")).toBe(cad.colab);
      expect(await campo(c, fixado, "status_desenvolvimento")).toBe(sd);
      const livre = await card(c, cad, {}, { status: sb });
      expect(await massa(c, [{ ids: [livre], patch: { estilista_id: null } }])).toBe(1);
      expect(await campo(c, livre, "status_desenvolvimento")).toBe(sb);
    });
  });

  // (6) ids de cadastro dentro do patch: a RPC roda como dono (a RLS não vale) e a FK não olha a loja
  it("fura_massa_referencia_outra_loja: id de cadastro de OUTRA loja (ou inexistente) no patch — colecao, categoria, subcategorias, estilista, linha, mes, ano — recusa com P0002 nao_encontrado: <chave> e nada é gravado; null limpa", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const propria = await refsDaLoja(c, T, cad);
      const outra = await refsDaLoja(c, await outraLoja(c), null);
      const x = await card(c, cad);
      const y = await card(c, cad);
      const antes = await tudoDe(c, [x, y]);
      for (const k of REFS) {
        expect(outra[k], `o cadastro da outra loja existe (${k})`).toBeTruthy();
        expect(outra[k]).not.toBe(propria[k]);
        // id de OUTRA loja e id que não existe dão a MESMA resposta (sem oráculo)
        for (const alvo of [outra[k], randomUUID()]) {
          await expect(massa(c, [{ ids: [x], patch: { [k]: alvo } }])).rejects.toMatchObject({ code: "P0002", message: `nao_encontrado: ${k}` });
        }
        // o super admin tem o mesmo tratamento (a RLS dos cadastros não tem exceção para ele)
        await expect(massa(c, [{ ids: [x], patch: { [k]: outra[k] } }], "super")).rejects.toMatchObject({ code: "P0002", message: `nao_encontrado: ${k}` });
      }
      expect(await tudoDe(c, [x, y])).toEqual(antes);
      // o grupo 1 é da loja e o grupo 2 traz id alheio: tudo ou nada (o grupo 1 NÃO fica gravado), e a mistura com chave boa idem
      await expect(massa(c, [{ ids: [x], patch: { linha_id: propria.linha_id } }, { ids: [y], patch: { linha_id: outra.linha_id, estilista_id: propria.estilista_id } }])).rejects.toMatchObject(
        { code: "P0002", message: "nao_encontrado: linha_id" },
      );
      expect(await tudoDe(c, [x, y])).toEqual(antes);
      // mais de uma chave ruim: a 1ª em ordem alfabética (mensagem estável)
      await expect(massa(c, [{ ids: [x], patch: { linha_id: outra.linha_id, estilista_id: outra.estilista_id } }])).rejects.toMatchObject({ code: "P0002", message: "nao_encontrado: estilista_id" });
      // id alheio na referência E card alheio: a posse do card vem primeiro (a mesma resposta de sempre)
      await expect(massa(c, [{ ids: [x, randomUUID()], patch: { linha_id: outra.linha_id } }])).rejects.toMatchObject({ code: "P0002", message: "nao_encontrado: modelo" });
      // texto que não é uuid: o erro do próprio tipo, sem gravar
      await expect(massa(c, [{ ids: [x], patch: { linha_id: "nao-e-uuid" } }])).rejects.toMatchObject({ code: "22P02" });
      expect(await tudoDe(c, [x, y])).toEqual(antes);
      // o que é da loja passa; null limpa
      expect(await massa(c, [{ ids: [x], patch: { linha_id: propria.linha_id } }])).toBe(1);
      expect(await massa(c, [{ ids: [x], patch: { linha_id: null } }])).toBe(1);
      expect(await campo(c, x, "linha_id")).toBeNull();
    });
  });

  it("massa_referencias_da_propria_loja: o patch com os 8 ids de cadastro da PRÓPRIA loja grava em todos os cards do grupo", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const propria = await refsDaLoja(c, T, cad);
      const [x, y] = [await card(c, cad), await card(c, cad)];
      expect(await massa(c, [{ ids: [x, y], patch: Object.fromEntries(REFS.map((k) => [k, propria[k]])) }])).toBe(2);
      for (const id of [x, y]) for (const k of REFS) expect(await campo(c, id, k), `${k} do card`).toBe(propria[k]);
      // os 3 limpáveis voltam a null (o Estilista é exigido a partir de c, então não entra)
      expect(await massa(c, [{ ids: [x, y], patch: { colecao_id: null, mes_id: null, ano_id: null, subcategoria2_id: null } }])).toBe(2);
      for (const id of [x, y]) expect([await campo(c, id, "colecao_id"), await campo(c, id, "mes_id"), await campo(c, id, "ano_id"), await campo(c, id, "subcategoria2_id")]).toEqual([null, null, null, null]);
    });
  });

  // (5) super admin
  it("fura_super_admin: na própria loja é julgado como qualquer pessoa (C14); em card de OUTRA loja recebe P0002 (a RLS não tem exceção de super admin) e nada é gravado", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad, { estilista_id: null });
      await expect(massa(c, [{ ids: [x], patch: { linha_id: cad.linha } }], "super")).rejects.toMatchObject(recusa(faltando(x, ["estilista_definido"])));
      expect(await massa(c, [{ ids: [x], patch: { estilista_id: cad.colab } }], "super")).toBe(1);
      const outro = await semJwt(c, async () => {
        const loja = (await um<{ id: string }>(c, "INSERT INTO public.tenants (nome) VALUES ('ITEST T5 outra loja 2') RETURNING id")).id;
        return (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'ITEST T5 de outra loja', 'interno') RETURNING id", [loja])).id;
      });
      await expect(massa(c, [{ ids: [outro], patch: { linha_id: cad.linha } }], "super")).rejects.toMatchObject({ code: "P0002", message: "nao_encontrado: modelo" });
      expect(await campo(c, outro, "linha_id")).toBeNull();
    });
  });

  // consequências de decisões registradas
  it("consequencia_massa_custo_fechado_recusa (decisão 1 do coordenador): o bloco 'custo fechado' da guarda de fechamento segue agindo dentro da RPC (age por login): trocar a origem de card com custo fechado recusa 42501 e desfaz o lote inteiro; trocar outra coisa passa", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const fechado = await card(c, cad);
      const livre = await card(c, cad);
      await entraComo(c, null);
      await c.query("DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])", [[fechado, livre]]); // sem custo pendente para o fechar_custo aceitar
      await rpc(c, "public.fechar_custo($1::uuid)", [fechado], "super");
      expect(await campo(c, fechado, "custo_fechado_em")).not.toBeNull();
      expect(await massa(c, [{ ids: [fechado], patch: { linha_id: cad.linha } }])).toBe(1); // o que não é origem nem custos adicionais passa
      await expect(massa(c, [{ ids: [livre, fechado], patch: { origem: "importado" } }])).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("custo_fechado") });
      expect(await campo(c, livre, "origem")).toBe("interno"); // tudo ou nada
      expect(await campo(c, fechado, "origem")).toBe("interno");
    });
  });

  it("consequencia_massa_ref_auto_integracao: card integrado com a REF marcada na Integração, numa etapa em que a REF aparece, não troca a categoria (a REF automática nasceria na coluna travada): 42501 integracao_travado e o lote todo desfaz, como o UPDATE direto de hoje; antes dessa etapa passa", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const g2 = await criarCategoriaComGrupo(c, "T5-REF");
      const integrado = async (id: string): Promise<void> => {
        await semJwt(c, async () => {
          await c.query("UPDATE public.modelos SET ref = NULL, ref_auto = NULL WHERE id = $1", [id]);
          await c.query("INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado, campos) VALUES ($1, $2, 'integrado', ARRAY['ref_sku'])", [T, id]);
        });
      };
      const cedo = await card(c, cad, {}, { status: sa });
      const tarde = await card(c, cad, {}, { status: se });
      const solto = await card(c, cad, {}, { status: se });
      await integrado(cedo);
      await integrado(tarde);
      // antes da etapa que mostra a REF: a REF automática nasce e a coluna `ref` fica vazia, então a troca passa
      expect(await massa(c, [{ ids: [cedo], patch: { categoria_principal_id: g2.cat } }])).toBe(1);
      expect(await campo(c, cedo, "ref")).toBeNull();
      // na etapa que mostra: a coluna `ref` (travada) seria preenchida, então recusa o lote inteiro
      await expect(massa(c, [{ ids: [solto, tarde], patch: { categoria_principal_id: g2.cat } }])).rejects.toMatchObject({ code: "42501", message: "integracao_travado: ref_sku" });
      expect(await campo(c, solto, "categoria_principal_id")).toBeNull(); // tudo ou nada
      expect(await campo(c, tarde, "categoria_principal_id")).toBeNull();
      // o UPDATE direto de hoje (como dono) tem o mesmo desfecho: a recusa não é da RPC
      await entraComo(c, null);
      await c.query("SAVEPOINT direto");
      await expect(c.query("UPDATE public.modelos SET categoria_principal_id = $2 WHERE id = $1", [tarde, g2.cat])).rejects.toMatchObject({ code: "42501", message: "integracao_travado: ref_sku" });
      await c.query("ROLLBACK TO SAVEPOINT direto");
    });
  });
});

// ───────────────────────── 3) fura_duas_pessoas: 2 conexões, COMMIT de verdade ─────────────────────────
const PAGINAS_T5 = ["criacao_planejamento", "criacao_desenvolvimento"];
describe.skipIf(!RODA)("obrig-massa — fura_duas_pessoas (2 conexões, COMMIT real, cópia local)", () => {
  it("duas pessoas ao mesmo tempo, com a regra LIGADA e DESLIGADA: massa × massa com os grupos em ordens INVERTIDAS nunca dá impasse (40P01) e termina uniforme; massa × Sheet nas duas ordens de chegada espera e segue", async (ctx) => {
    const d = destinoDaCorrida();
    if (!d.ok) ctx.skip();
    const adm = await conecta();
    const pronto = (
      await adm.query(
        `SELECT to_regprocedure($1) IS NOT NULL AND pg_get_functiondef(to_regprocedure($2)) !~ 'massa_indisponivel'
                AND (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_zz_obrig_zz_posicao_fim' AND NOT tgisinternal AND tgenabled = 'O') = 1 AS ok`,
        [SIG_WRAP, SIG_CORE],
      )
    ).rows[0].ok as boolean;
    if (!pronto) {
      await adm.end();
      ctx.skip(); // a migration não está aplicada DE VERDADE na cópia: só quem aplica é o dono / o executor, fora do teste
    }
    const marca = `T5CORRIDA ${Date.now().toString(36)}`;
    const u1 = randomUUID();
    const u2 = randomUUID();
    const cards: string[] = [];
    const linhas: string[] = [];
    let c1: Client | null = null;
    let c2: Client | null = null;
    // a Loja Teste: o estado de antes (devolvido no finally e CONFERIDO)
    const COLS = "status_kanban, revenda_kanban_colunas, kanban_automatico, kanban_requisitos, obrig_colunas, obrig_exige_envio, modules";
    const cfgAntes = (await adm.query(`SELECT ${COLS} FROM public.tenant_config WHERE tenant_id = $1`, [T])).rows[0];
    const permAntes = (await adm.query("SELECT campos FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T])).rows[0] ?? null;
    const guc = (on: boolean) => adm.query("SELECT set_config('app.kanban_chave', $1, false), set_config('app.kanban_sistema', $2, false)", [on ? "rpc" : "", on ? "teste" : ""]);
    const novos = async (n: number, nome: string): Promise<string[]> => {
      const ids = (
        await adm.query(
          `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento, estilista_id)
           SELECT $1, $2 || ' ' || g, 'interno', true, $3, $4 FROM generate_series(1, $5) g RETURNING id`,
          [T, `${marca} ${nome}`, sc, estilista, n],
        )
      ).rows.map((r) => r.id as string);
      cards.push(...ids);
      return ids.sort();
    };
    let estilista = "";
    const regra = async (ligada: boolean) => {
      await adm.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
      if (ligada) await adm.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, ["estilista_definido"]]);
      const ativa = (await adm.query("SELECT public._obrig_ativo($1) AS a", [T])).rows[0].a as boolean;
      expect(ativa, `a regra ficou ${ligada ? "ligada" : "desligada"}`).toBe(ligada);
    };
    const linhaUnica = async (ids: string[]): Promise<number> => Number((await adm.query("SELECT count(DISTINCT linha_id) AS n FROM public.modelos WHERE id = ANY($1::uuid[])", [ids])).rows[0].n);
    const grupos = (a: string[], b: string[], linha: string, invertido: boolean): string =>
      JSON.stringify(invertido ? [{ ids: b, patch: { linha_id: linha } }, { ids: a, patch: { linha_id: linha } }] : [{ ids: a, patch: { linha_id: linha } }, { ids: b, patch: { linha_id: linha } }]);
    const SQL_MASSA = "SELECT public.editar_cards_em_massa($1::jsonb) AS r";
    const SQL_SHEET = "SELECT public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL) AS r";
    const rev = async (id: string): Promise<number> => Number((await adm.query("SELECT rev FROM public.modelos WHERE id = $1", [id])).rows[0].rev);
    try {
      // --- a cena (tudo COMMITADO e marcado) ---
      for (const u of [u1, u2]) {
        await adm.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [u, `${u}@t5corrida.teste`]);
        await adm.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')", [u, T, `${u}@t5corrida.teste`, `${marca} ${u.slice(0, 4)}`]);
        for (const pg of PAGINAS_T5) await adm.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [u, T, pg]);
      }
      estilista = (await adm.query("INSERT INTO public.colaboradores (tenant_id, nome, tipo) VALUES ($1, $2, 'modelista') RETURNING id", [T, `${marca} colab`])).rows[0].id;
      for (const n of [1, 2]) linhas.push((await adm.query("INSERT INTO public.linhas (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `${marca} linha ${n}`])).rows[0].id);
      await guc(true);
      await adm.query(
        `UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = '[]'::jsonb, kanban_automatico = false, kanban_requisitos = '{}'::jsonb,
                obrig_colunas = $3::jsonb, obrig_exige_envio = true, modules = coalesce(modules, '{}'::jsonb) || '{"criacao": true}'::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify(FLUXO5.map((k) => ({ key: k, label: k.toUpperCase() }))), JSON.stringify({ proprio: { estilista_definido: sc }, comprado: {} })],
      );
      await guc(false);
      c1 = await conecta();
      c2 = await conecta();
      await c1.query("SET statement_timeout = '30s'");
      await c2.query("SET statement_timeout = '30s'");
      await entra(c1, u1);
      await entra(c2, u2);
      const pid1 = await pidDe(c1);
      const pid2 = await pidDe(c2);
      const G = 60;
      const RODADAS = 10;

      for (const ligada of [true, false]) {
        await regra(ligada);
        const rotulo = ligada ? "regra LIGADA" : "regra DESLIGADA";
        // --- massa × massa: cada pessoa edita os DOIS grupos, mas em ordens INVERTIDAS (A,B × B,A); sem a ordem única das travas isto cai em impasse ---
        const A = await novos(G, `A ${rotulo}`);
        const B = await novos(G, `B ${rotulo}`);
        for (let i = 0; i < RODADAS; i++) {
          const [r1, r2] = await Promise.all([dispara(c1, SQL_MASSA, [grupos(A, B, linhas[0], false)]), dispara(c2, SQL_MASSA, [grupos(A, B, linhas[1], true)])]);
          expect({ rodada: i, r1: r1.ok ? "ok" : `${r1.code} ${r1.msg}`, r2: r2.ok ? "ok" : `${r2.code} ${r2.msg}` }, `${rotulo}: duas massas com grupos invertidos`).toEqual({ rodada: i, r1: "ok", r2: "ok" });
          expect(await linhaUnica([...A, ...B]), `${rotulo} (rodada ${i}): os ${2 * G} cards terminam todos com a MESMA linha (uma chamada inteira vence a outra)`).toBe(1);
        }

        // --- massa × Sheet, nas duas ordens de chegada ---
        const [x, y, z] = await novos(3, `S ${rotulo}`);
        // ordem 1: a massa (pessoa 1) está no meio da transação em x e y; o Sheet (pessoa 2) salva y e ESPERA; a massa commita; o Sheet segue (com a revisão velha: conflito P0409, a conferência de sempre, ou salva)
        const revY = await rev(y);
        await c1.query("BEGIN");
        expect((await dispara(c1, SQL_MASSA, [JSON.stringify([{ ids: [x, y], patch: { linha_id: linhas[0] } }])])).ok, `${rotulo}: a massa em x e y passa`).toBe(true);
        await c2.query("BEGIN");
        const ps = dispara(c2, SQL_SHEET, [y, JSON.stringify({ nome: `${marca} sheet 1` }), revY]);
        expect(await esperaBloqueio(adm, pid2), `${rotulo}: o Sheet espera a massa`).toBe(true);
        await c1.query("COMMIT");
        const rs = await ps;
        expect(rs.ok || rs.code === "P0409", `${rotulo}: o Sheet segue sem impasse: ${rs.ok ? "ok" : `${rs.code} ${rs.msg}`}`).toBe(true);
        await c2.query("ROLLBACK");
        // ordem 2: o Sheet (pessoa 2) salva z e ainda não commitou; a massa (pessoa 1) edita [z, x] e ESPERA; o Sheet commita; a massa segue
        const revZ = await rev(z);
        await c2.query("BEGIN");
        const rz = await dispara(c2, SQL_SHEET, [z, JSON.stringify({ nome: `${marca} sheet 2` }), revZ]);
        expect(rz.ok, `${rotulo}: o Sheet em z passa: ${rz.ok ? "ok" : `${rz.code} ${rz.msg}`}`).toBe(true);
        await c1.query("BEGIN");
        const pm = dispara(c1, SQL_MASSA, [JSON.stringify([{ ids: [z], patch: { linha_id: linhas[1] } }, { ids: [x], patch: { linha_id: linhas[1] } }])]);
        expect(await esperaBloqueio(adm, pid1), `${rotulo}: a massa espera o Sheet`).toBe(true);
        await c2.query("COMMIT");
        const rm = await pm;
        expect(rm.ok, `${rotulo}: a massa segue depois do Sheet: ${rm.ok ? "ok" : `${rm.code} ${rm.msg}`}`).toBe(true);
        await c1.query("COMMIT");
        expect(await linhaUnica([x, z]), `${rotulo}: z e x ficam com a linha da massa`).toBe(1);
        expect((await adm.query("SELECT linha_id FROM public.modelos WHERE id = $1", [z])).rows[0].linha_id).toBe(linhas[1]);
      }
    } finally {
      const falhas: string[] = [];
      for (const c of [c1, c2]) {
        if (!c) continue;
        await c.query("ROLLBACK").catch(() => {});
        await c.end().catch(() => {});
      }
      const passo = async (nome: string, sql: string, p: unknown[] = []) => adm.query(sql, p as any[]).catch((e: Error) => falhas.push(`${nome}: ${e.message}`));
      await adm.query("SELECT set_config('request.jwt.claims', '', false)").catch(() => {});
      await passo("cards", "DELETE FROM public.modelos WHERE id = ANY($1::uuid[])", [cards]);
      await passo("filas custo", "DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("filas kanban", "DELETE FROM public.kanban_recalculo_fila WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("linhas", "DELETE FROM public.linhas WHERE id = ANY($1::uuid[])", [linhas]);
      await passo("colaborador", "DELETE FROM public.colaboradores WHERE tenant_id = $1 AND nome = $2", [T, `${marca} colab`]);
      await passo("permissoes", "DELETE FROM public.user_permissions WHERE user_id = ANY($1::uuid[])", [[u1, u2]]);
      await passo("users", "DELETE FROM public.users WHERE id = ANY($1::uuid[])", [[u1, u2]]);
      await passo("auth.users", "DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [[u1, u2]]);
      // a Loja Teste volta ao que era
      await guc(true).catch(() => {});
      await passo(
        "tenant_config",
        `UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = $3::jsonb, kanban_automatico = $4, kanban_requisitos = $5::jsonb, obrig_colunas = $6::jsonb, obrig_exige_envio = $7, modules = $8::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify(cfgAntes.status_kanban), JSON.stringify(cfgAntes.revenda_kanban_colunas), cfgAntes.kanban_automatico, JSON.stringify(cfgAntes.kanban_requisitos), JSON.stringify(cfgAntes.obrig_colunas), cfgAntes.obrig_exige_envio, JSON.stringify(cfgAntes.modules)],
      );
      await guc(false).catch(() => {});
      await passo("permitidos", "DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
      if (permAntes) await passo("permitidos (volta)", "INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, permAntes.campos]);
      await passo("auditoria", "DELETE FROM public.audit_log WHERE tenant_id = $1 AND (user_id = ANY($2::uuid[]) OR registro_id = ANY($3::uuid[]) OR coalesce(descricao, '') LIKE $4 OR dados::text LIKE $4)", [T, [u1, u2], [...cards, ...linhas, u1, u2], `%${marca}%`]);
      // conferência: a Loja Teste ficou IGUAL ao que era e não sobrou dado da corrida
      const cfgDepois = (await adm.query(`SELECT ${COLS} FROM public.tenant_config WHERE tenant_id = $1`, [T]).catch(() => ({ rows: [null] }))).rows[0];
      const permDepois = (await adm.query("SELECT campos FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]).catch(() => ({ rows: [] }))).rows[0] ?? null;
      if (JSON.stringify(cfgDepois) !== JSON.stringify(cfgAntes)) falhas.push(`a configuracao da Loja Teste NAO voltou ao que era: antes=${JSON.stringify(cfgAntes)} depois=${JSON.stringify(cfgDepois)}`);
      if (JSON.stringify(permDepois) !== JSON.stringify(permAntes)) falhas.push(`a lista do nivel 1 da Loja Teste NAO voltou ao que era: antes=${JSON.stringify(permAntes)} depois=${JSON.stringify(permDepois)}`);
      const sobrou = Number((await adm.query("SELECT count(*) AS n FROM public.modelos WHERE tenant_id = $1 AND nome LIKE $2", [T, `${marca}%`]).catch(() => ({ rows: [{ n: -1 }] }))).rows[0].n);
      if (sobrou !== 0) falhas.push(`sobraram ${sobrou} cards da corrida`);
      await adm.end().catch(() => {});
      if (falhas.length > 0) throw new Error(`limpeza da corrida incompleta (marca ${marca}): ${falhas.join(" | ")}`);
    }
  }, 180_000);
});

// ───────────────────────── 4) a migration e os inversos ─────────────────────────
/** Os 3 textos registrados no cabeçalho `ACCEPTED-MD5` da migration e dos inversos (pg_get_functiondef). */
/** `v1` = a 1ª versão do `_core` (commit 4ea059d7, só na cópia local, sem a conferência das referências do patch) e `v2` = a 2ª (commit c263dfa7, só na cópia local; o texto de DEPOIS só tirou um comentário do corpo): a ida e o `_down` as aceitam como ponto de partida. */
const MD5 = { core: "c7502bd07b1583fe528f8c03e14a47e9", wrap: "b967a1df0231dfdfb4418c1d7fab06ea", stub: "7cbd37cd159cf81ed3e1f4511147821d", v1: "126d64bd1e3b634869c1410138ed164e", v2: "ad16041d2d501d881d1f2e9f9bf17b36" } as const;
const fnSrc = async (c: Client, sig: string): Promise<string> => (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [sig])).s;

describe.skipIf(!RODA)("obrig-massa — migration, _down e _down_drop", () => {
  it("registro: os md5 do cabeçalho ACCEPTED-MD5 da ida e dos 2 inversos batem com o texto vivo (DEPOIS) e com o texto de recusa do _down", async () => {
    for (const [arq, md5s] of [[MIG, [MD5.core, MD5.stub, MD5.wrap, MD5.v1, MD5.v2]], [DOWN, [MD5.core, MD5.stub, MD5.wrap, MD5.v1, MD5.v2]], [DROP, [MD5.stub, MD5.wrap]]] as const) {
      const cab = ler(arq).split("SET client_encoding")[0];
      for (const m of md5s) expect(cab, `${arq} cita ${m}`).toContain(m);
    }
    await withTx(async (c) => {
      await garante(c);
      expect([await md5Vivo(c, SIG_CORE), await md5Vivo(c, SIG_WRAP)]).toEqual([MD5.core, MD5.wrap]);
      await aplica(c, DOWN);
      expect([await md5Vivo(c, SIG_CORE), await md5Vivo(c, SIG_WRAP)]).toEqual([MD5.stub, MD5.wrap]);
    });
  });

  it("ida_idempotente: aplicar a ida de novo com tudo no lugar não muda nada (mesmos md5 e mesma ACL)", async () => {
    await withTx(async (c) => {
      await garante(c);
      const acl = async (): Promise<string> =>
        (await um<{ a: string }>(c, "SELECT string_agg(p.proname || ':' || coalesce(p.proacl::text, 'null'), ' | ' ORDER BY p.proname) AS a FROM pg_proc p WHERE p.proname IN ('editar_cards_em_massa', '_editar_cards_em_massa_core')")).a;
      const antes = [await md5Vivo(c, SIG_CORE), await md5Vivo(c, SIG_WRAP), await acl()];
      await aplica(c, MIG);
      expect([await md5Vivo(c, SIG_CORE), await md5Vivo(c, SIG_WRAP), await acl()]).toEqual(antes);
    });
  });

  it("down_freio: o _down deixa o _core recusando (massa_indisponivel, nada grava), mantém a ACL e roda 2x sem mudar nada; a ida volta a gravar", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const x = await card(c, cad);
      expect(await massa(c, [{ ids: [x], patch: { linha_id: cad.linha } }])).toBe(1);
      await aplica(c, DOWN);
      await aplica(c, DOWN); // 2x
      expect(await md5Vivo(c, SIG_CORE)).toBe(MD5.stub);
      expect(await md5Vivo(c, SIG_WRAP)).toBe(MD5.wrap);
      await semJwt(c, async () => c.query("UPDATE public.modelos SET linha_id = NULL WHERE id = $1", [x]));
      await expect(massa(c, [{ ids: [x], patch: { linha_id: cad.linha } }])).rejects.toMatchObject(recusa("massa_indisponivel"));
      expect(await campo(c, x, "linha_id")).toBeNull();
      const priv = await um<{ a: boolean; n: boolean; w: boolean }>(
        c,
        "SELECT has_function_privilege('anon', $1, 'EXECUTE') AS a, has_function_privilege('authenticated', $1, 'EXECUTE') AS n, has_function_privilege('authenticated', $2, 'EXECUTE') AS w",
        [SIG_CORE, SIG_WRAP],
      );
      expect(priv).toEqual({ a: false, n: false, w: true });
      await aplica(c, MIG); // a ida aceita o texto de recusa
      expect(await massa(c, [{ ids: [x], patch: { linha_id: cad.linha } }])).toBe(1);
      expect(await campo(c, x, "linha_id")).toBe(cad.linha);
    });
  });

  it("down_drop: recusa sem o _down antes; recusa enquanto OUTRA função citar o wrapper; depois apaga as 2 funções; 2x é no-op; a ida recria as duas", async () => {
    await withTx(async (c) => {
      await garante(c);
      await expect(aplicarArquivo(c, DROP)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig997_down_drop") });
    });
    await withTx(async (c) => {
      await garante(c);
      await aplica(c, DOWN);
      // outra função citando o wrapper: recusa (LIFO com as seguintes)
      await c.query("CREATE FUNCTION public.zz_t5_cita() RETURNS integer LANGUAGE sql AS $$ SELECT public.editar_cards_em_massa('[]'::jsonb) $$");
      await c.query("SAVEPOINT cita");
      await expect(aplicarArquivo(c, DROP)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("outra funcao ainda cita") });
      await c.query("ROLLBACK TO SAVEPOINT cita");
      await c.query("DROP FUNCTION public.zz_t5_cita()");
      await aplica(c, DROP);
      await aplica(c, DROP); // 2x
      expect(await existe(c, SIG_CORE)).toBe(false);
      expect(await existe(c, SIG_WRAP)).toBe(false);
      await aplica(c, MIG);
      expect([await md5Vivo(c, SIG_CORE), await md5Vivo(c, SIG_WRAP)]).toEqual([MD5.core, MD5.wrap]);
    });
  });

  it("guarda: a ida recusa se o _core ou o wrapper tem texto estranho, se há sobrecarga, se faltam a 995000 ou a 996000 (nada muda)", async () => {
    await withTx(async (c) => {
      await garante(c);
      const tenta = async (pre: () => Promise<unknown>, msg: string): Promise<void> => {
        await c.query("SAVEPOINT g");
        await pre();
        await expect(aplicarArquivo(c, MIG)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining(msg) });
        await c.query("ROLLBACK TO SAVEPOINT g");
        await c.query("RELEASE SAVEPOINT g");
      };
      await tenta(() => c.query("CREATE OR REPLACE FUNCTION public._editar_cards_em_massa_core(_grupos jsonb) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$"), "_editar_cards_em_massa_core com texto inesperado");
      await tenta(() => c.query("CREATE OR REPLACE FUNCTION public.editar_cards_em_massa(_grupos jsonb) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$"), "editar_cards_em_massa com texto inesperado");
      await tenta(() => c.query("CREATE FUNCTION public.editar_cards_em_massa(_x text) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$"), "sobrecarga estranha");
      await tenta(() => c.query("DROP FUNCTION public._obrig_depois(jsonb, boolean)"), "obrig997_dep");
      await tenta(() => c.query("ALTER TABLE public.modelos DISABLE TRIGGER trg_zz_obrig_zz_posicao_fim"), "obrig997_dep");
      await tenta(() => c.query("DROP FUNCTION public._obrig_conferir_direto(text, jsonb, jsonb)"), "obrig997_dep");
    });
  });

  it("ordem_lifo: a 997000 vem antes da 997500 (Task 5B), da 998000 (Task 6), da 998500 e da 998600 (Task 6B), que ficam por cima, e sai ANTES de todas as de baixo (sem ela, o _down_drop da 995000 passa); o harness a desfaz sozinho", async () => {
    const ids = OBRIG_FILA.map((e) => e.id);
    expect(ids[ids.length - 11]).toBe("997000");
    expect(ids[ids.length - 10]).toBe("997500");
    expect(ids[ids.length - 9]).toBe("998000");
    expect(ids[ids.length - 8]).toBe("998500");
    expect(ids[ids.length - 7]).toBe("998600");
    expect(ids[ids.length - 6]).toBe("998700"); // Task 6C
    expect(ids[ids.length - 5]).toBe("998800"); // Task 8B
    expect(ids[ids.length - 4]).toBe("998900"); // Task 9B
    expect(ids[ids.length - 3]).toBe("999000"); // Task 10A
    expect(ids[ids.length - 2]).toBe("999500"); // Task 12
    expect(ids[ids.length - 1]).toBe("999600"); // Task 14b: por cima de tudo
    await withTx(async (c) => {
      await garante(c);
      await dropObrigSePreciso(c);
      expect(await existe(c, SIG_CORE)).toBe(false);
      expect(await existe(c, SIG_WRAP)).toBe(false);
      expect(await existe(c, "public._obrig_antes(uuid[])")).toBe(false);
    });
  });

  it("anatomia: o wrapper só confere login/módulo/página e repassa; o _core grava só ele, trava antes de fotografar, fotografa e confere UMA vez, não usa SET CONSTRAINTS nem cita nomes da 996000; ACL e search_path fixos", async () => {
    await withTx(async (c) => {
      await garante(c);
      const wrap = await fnSrc(c, SIG_WRAP);
      const core = await fnSrc(c, SIG_CORE);
      // wrapper
      expect(wrap).toMatch(/auth\.uid\(\) IS NULL/);
      expect(wrap).toContain("_exige_modulos('criacao')");
      expect(wrap).toContain("_seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento')");
      expect(wrap).not.toMatch(/_obrig_/);
      expect(wrap).not.toMatch(/update\s+(public\.)?modelos/i);
      expect(wrap).not.toMatch(/set\s+constraints/i);
      // núcleo: a foto de antes e a conferência de depois, uma vez cada, e a de depois sem o argumento "false" (regra da grade da revenda)
      expect(core.match(/public\._obrig_antes\(/g)).toHaveLength(1);
      expect(core.match(/public\._obrig_depois\(/g)).toHaveLength(1);
      expect(core).toMatch(/_obrig_depois\(v_obrig\)/);
      expect(core.match(/EXECUTE format\('UPDATE public\.modelos/g)).toHaveLength(1);
      expect(core).not.toMatch(/set\s+constraints/i);
      expect(core).not.toMatch(/_obrig_conferir_direto|fn_obrig_trava_direta|fn_obrig_ganha_posicao|obrig_criacao_(ate|por)/);
      // a ordem única das travas: posse dos cards → posse das referências do patch → chave advisory de cada card → linhas em ordem de id → foto de antes → gravação → conferência de depois
      const pos = ["nao_encontrado: modelo", "nao_encontrado: %", "pg_advisory_xact_lock", "FOR UPDATE", "_obrig_antes(", "EXECUTE format('UPDATE", "_obrig_depois("].map((t) => core.indexOf(t));
      expect(pos.every((p) => p >= 0)).toBe(true);
      expect([...pos].sort((a, b) => a - b)).toEqual(pos);
      // DEFINER com search_path fixo; ACL: o núcleo não tem EXECUTE para ninguém de fora; o wrapper só para quem está logado
      const m = (await c.query("SELECT p.proname AS n, p.prosecdef AS d, p.proconfig AS cfg FROM pg_proc p WHERE p.proname IN ('editar_cards_em_massa', '_editar_cards_em_massa_core') ORDER BY 1")).rows;
      expect(m.map((r: { n: string; d: boolean; cfg: string[] }) => [r.n, r.d, r.cfg])).toEqual([["_editar_cards_em_massa_core", true, ["search_path=public"]], ["editar_cards_em_massa", true, ["search_path=public"]]]);
      const priv = (sig: string, quem: string): Promise<boolean> => um<{ x: boolean }>(c, "SELECT has_function_privilege($1, $2, 'EXECUTE') AS x", [quem, sig]).then((r) => r.x);
      expect([await priv(SIG_CORE, "anon"), await priv(SIG_CORE, "authenticated"), await priv(SIG_WRAP, "anon"), await priv(SIG_WRAP, "authenticated")]).toEqual([false, false, false, true]);
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.proname IN ('editar_cards_em_massa', '_editar_cards_em_massa_core') AND a.privilege_type = 'EXECUTE' AND a.grantee = 0")).n)).toBe(0);
      // a RPC fica só no anti-drift certo: nenhuma OUTRA função grava modelos pelo mesmo texto
      expect((await c.query("SELECT p.proname AS n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~ 'EXECUTE format\\(''UPDATE public\\.modelos m SET %s FROM jsonb_populate_record'")).rows.map((r: { n: string }) => r.n)).toEqual(["_editar_cards_em_massa_core"]);
    });
  });
});

// ───────────────────────── 5) Step 5: o tempo de 300 cards de uma vez ─────────────────────────
describe.skipIf(!RODA)("obrig-massa — tempo (Step 5): 300 cards num grupo só, pelo wrapper como authenticated, incluindo a conferência do COMMIT", () => {
  for (const auto of [false, true]) {
    it(`tempo_300_cards (kanban automático ${auto ? "LIGADO" : "DESLIGADO"}): menos de 6,5 s (o critério de 5 s do plano é lido no relatório), com a regra ligada, 1 campo exigido e todos os cards completos`, async () => {
      await withTx(async (c) => {
        const cad = await montar(c, auto ? { ...LOJA, kanbanAuto: true, requisitos: { desenho_tecnico: ["ordem_criacao_enviada"], em_negociacao: ["ordem_criacao_enviada"], em_modelagem: ["ordem_criacao_enviada"] } } : LOJA);
        const outro = await outroColab(c, "T5 outro estilista");
        const ids = await cardsEmLote(c, 300, cad.colab);
        // descarrega o que a CRIAÇÃO dos 300 cards deixou na fila do kanban e no julgamento adiado: a janela medida é só a da massa
        await c.query("SET CONSTRAINTS ALL IMMEDIATE");
        await c.query("SET CONSTRAINTS ALL DEFERRED");
        await entraComo(c, U_COMUM);
        await c.query("SAVEPOINT tempo");
        await c.query("SET LOCAL ROLE authenticated");
        const t0 = performance.now();
        const r = await c.query("SELECT public.editar_cards_em_massa($1::jsonb) AS r", [JSON.stringify([{ ids, patch: { estilista_id: outro } }])]);
        await c.query("SET CONSTRAINTS ALL IMMEDIATE"); // o que o COMMIT faria: fila do kanban + julgamento de posição
        const ms = performance.now() - t0;
        await c.query("SET CONSTRAINTS ALL DEFERRED");
        await c.query("RESET ROLE");
        await c.query("RELEASE SAVEPOINT tempo");
        expect(r.rows[0].r).toBe(300);
        expect(await campo(c, ids[0], "estilista_id")).toBe(outro);
        const linha = `tempo_300_cards kanban_automatico=${auto ? "ligado" : "desligado"} ms=${Math.round(ms)}\n`;
        if (process.env.T5_TEMPOS) appendFileSync(process.env.T5_TEMPOS, linha);
        // Critério do plano: parar e relatar se passar de 5 s (medido, janela limpa: ~2,6 s com o kanban desligado e ~3,7 s ligado; o custo é quase todo da conferência de depois, 300 × ~7 ms, mais os gatilhos do kanban).
        // Como o tempo de parede varia com a máquina, o teto que FALHA o teste é folgado, mas FICA ABAIXO do statement_timeout de 8 s do papel authenticated (o SET LOCAL ROLE deste teste não aplica o timeout do papel):
        // uma regressão que levasse os 300 cards a 8 s ou mais daria 57014 em produção e não pode passar verde aqui. Os números vão no relatório da Task 5.
        expect(ms, linha).toBeLessThan(6_500);
      });
    }, 60_000);
  }
});

// ───────────────────────── 5b) o caso que a revisão não pôde medir: 300 cards SAINDO do Reprovado ─────────────────────────
describe.skipIf(!RODA)("obrig-massa — tempo (correção 1): 300 cards em Reprovado voltando ao kanban num grupo só, com o julgamento de posição do COMMIT dentro da janela", () => {
  for (const auto of [false, true]) {
    it(`massa_300_saindo_do_reprovado_tempo (kanban automático ${auto ? "LIGADO" : "DESLIGADO"}): menos de 6,5 s, com a regra ligada e todos os cards completos além do teto (o R8 julga os 300)`, async () => {
      await withTx(async (c) => {
        const loja: OpcoesLoja = auto ? { ...LOJA_REPROVADO, kanbanAuto: true, requisitos: { desenho_tecnico: ["ordem_criacao_enviada"], em_negociacao: ["ordem_criacao_enviada"], em_modelagem: ["ordem_criacao_enviada"] } } : LOJA_REPROVADO;
        const cad = await montar(c, loja);
        // 300 cards em Reprovado, com o Estilista (completos), na coluna `aprovado` (além do teto: ao sair do Reprovado o veredito exige o Estilista de cada um)
        const ids = await cardsEmLote(c, 300, cad.colab, se, "reprovado");
        // descarrega o que a CRIAÇÃO dos 300 cards deixou na fila do kanban e no julgamento adiado: a janela medida é só a da massa
        await c.query("SET CONSTRAINTS ALL IMMEDIATE");
        await c.query("SET CONSTRAINTS ALL DEFERRED");
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelos WHERE id = ANY($1::uuid[]) AND status_planejamento = 'reprovado'", [ids])).n)).toBe(300);
        await entraComo(c, U_COMUM);
        await c.query("SAVEPOINT tempo");
        await c.query("SET LOCAL ROLE authenticated");
        const t0 = performance.now();
        const r = await c.query("SELECT public.editar_cards_em_massa($1::jsonb) AS r", [JSON.stringify([{ ids, patch: { status_planejamento: "em_planejamento" } }])]);
        await fechaPosicao(c); // o julgamento de posição que o COMMIT faria (a saída do Reprovado)
        await c.query("SET CONSTRAINTS ALL IMMEDIATE"); // e o resto da fila do COMMIT (kanban)
        const ms = performance.now() - t0;
        await c.query("SET CONSTRAINTS ALL DEFERRED");
        await c.query("RESET ROLE");
        await c.query("RELEASE SAVEPOINT tempo");
        expect(r.rows[0].r).toBe(300);
        expect(await campo(c, ids[0], "status_planejamento")).toBe("em_planejamento");
        expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelos WHERE id = ANY($1::uuid[]) AND status_planejamento = 'em_planejamento'", [ids])).n)).toBe(300);
        const linha = `massa_300_saindo_do_reprovado_tempo kanban_automatico=${auto ? "ligado" : "desligado"} ms=${Math.round(ms)}\n`;
        if (process.env.T5_TEMPOS) appendFileSync(process.env.T5_TEMPOS, linha);
        // Mesmo teto do tempo_300_cards: abaixo do statement_timeout de 8 s do authenticated (o SET LOCAL ROLE deste teste não aplica o timeout do papel). Critério do plano: parar e relatar se passar de 5 s.
        expect(ms, linha).toBeLessThan(6_500);
        // Prova de que a janela mediu o julgamento DE VERDADE (não um caso vazio): os MESMOS 300 cards, na mesma loja e com a mesma regra, mas com o Estilista vazio, são recusados na saída do Reprovado (40 ids e ";+260": o julgamento alcança os 300).
        await semJwt(c, async () => c.query("UPDATE public.modelos SET status_planejamento = 'reprovado', estilista_id = NULL WHERE id = ANY($1::uuid[])", [ids]));
        let msg = "";
        try {
          await massa(c, [{ ids, patch: { status_planejamento: "em_planejamento" } }]);
        } catch (e) {
          expect((e as { code?: string }).code).toBe("P0001");
          msg = (e as Error).message;
        }
        expect(msg.startsWith("obrigatorios_faltando_mover: ")).toBe(true);
        expect(msg.endsWith(";+260")).toBe(true);
      });
    }, 60_000);
  }
});
