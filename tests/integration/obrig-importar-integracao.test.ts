/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 5B (banco): a TRAVA no Importar ("complementar") e na Integração (decisão R7 do dono).
 * Migration `supabase/migrations/20261231997500_obrig_importar_integracao.sql` + inverso `supabase/rollback/20261231997500_obrig_importar_integracao_down.sql` (não cria nada: não há `_down_drop`).
 * Redefine `importar_modelo_linha`, `importar_produto_linha` e `integracao_salvar`: cada uma tira a foto do card ANTES (`_obrig_antes`) e confere DEPOIS (`_obrig_depois`).
 * Plano: `docs/superpowers/plans/2026-12-24-campos-obrigatorios.md`; tarefa: `.superpowers/sdd/2026-12-24-campos-obrigatorios/task-5B-brief.md` + `task-5B-coordenador.md`.
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local, exceto o bloco de DUAS PESSOAS (COMMIT real em 2 conexões; molde `fura_duas_pessoas` da Task 5). O RPC roda como `authenticated` com o JWT de um usuário COMUM
 * da Loja Teste (ou do super admin). `criarCard` do helper roda como dono: a trava direta nem o vê.
 * Fluxo: desenho_tecnico (a), em_negociacao (b), em_modelagem (c), em_pilotagem (d), aprovado (e); NCM e Categoria (e, em alguns testes, outros) são exigidos a partir de `c`.
 * Nomes: os do brief (`importar_*`, `integracao_*`) = o contrato; `fura_*` = tentativa de furar que TEM de ser recusada; `consequencia_*` = passa (ou recusa) por decisão registrada (Step 4b).
 * `OBRIG5B_SEM_MIG=1` NÃO aplica a migration dentro da transação (a rodada "vermelha" do TDD contra uma cópia sem a 997500).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { hasDb, withTx, um, semJwt, ehBancoLocal } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { desfazE2SePreciso, MD5_720_DEPOIS } from "./e2-grade-helpers";
import { conecta, destinoDaCorrida, dispara, entra, esperaBloqueio, pidDe } from "./lacrado-corrida-helpers";
import {
  OBRIG_FILA, T, U_COMUM, U_SUPER, criarCadastros, criarCard, criarCardComprado, criarCategoriaComGrupo, criarProdutoSemCard, dropObrigSePreciso, entraComo, esperaRecusa, ligaModulosComprados, obrigViva, prepararLoja,
  produtoDoCard, rpc, salvarNucleo, tabelaProduto, type Cadastros, type CategoriaComGrupo, type OpcoesLoja, type OrigemComprada,
} from "./obrig-helpers";
import { OBRIG_5B, OBRIG_5B_DOWN, OBRIG_5B_MIG, OBRIG_CONFERENTE_MD5 } from "./obrig-5b-md5";

const RODA = hasDb && ehBancoLocal();
const ENTRADA = OBRIG_FILA.find((e) => e.id === "997500")!;
const FLUXO5 = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "aprovado"] as const;
const [sa, sb, sc, sd, se] = FLUXO5;
const NCM = "61044300";
const NCM2 = "62034200";
const TRES = [OBRIG_5B.importar_modelo_linha, OBRIG_5B.importar_produto_linha, OBRIG_5B.integracao_salvar] as const;
const ORIGENS: readonly OrigemComprada[] = ["revenda", "importado"];

/** NCM e Categoria exigidos a partir de `c` (o comprado só o NCM: Categoria do comprado mora no produto). */
const LOJA_NCM_CAT: OpcoesLoja = { permitidos: ["ncm_preenchido", "categoria_definida"], colunas: { ncm_preenchido: sc, categoria_definida: sc }, colunasComprado: { ncm_preenchido: sc }, fluxo: FLUXO5 };
/** Só o NCM exigido, no próprio e no comprado. */
const LOJA_NCM: OpcoesLoja = { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: sc }, colunasComprado: { ncm_preenchido: sc }, fluxo: FLUXO5 };
/** NCM + Preço para venda exigidos (no próprio e no comprado). */
const LOJA_NCM_PRECO: OpcoesLoja = {
  permitidos: ["ncm_preenchido", "preco_venda_preenchido"], colunas: { ncm_preenchido: sc, preco_venda_preenchido: sc }, colunasComprado: { ncm_preenchido: sc, preco_venda_preenchido: sc }, fluxo: FLUXO5,
};
/** Só o Preço para venda exigido. */
const LOJA_PRECO: OpcoesLoja = { permitidos: ["preco_venda_preenchido"], colunas: { preco_venda_preenchido: sc }, colunasComprado: { preco_venda_preenchido: sc }, fluxo: FLUXO5 };
/** NCM, Título da página e Descrição exigidos (próprio). */
const LOJA_TEXTOS: OpcoesLoja = {
  permitidos: ["ncm_preenchido", "titulo_pagina_preenchido", "descricao_produto_preenchida"],
  colunas: { ncm_preenchido: sc, titulo_pagina_preenchido: sc, descricao_produto_preenchida: sc }, colunasComprado: {}, fluxo: FLUXO5,
};
/** Chave do kanban LIGADA: `a` e `b` são automáticas (pedem só a Ordem de Criação); `c`, `d` e `e` são colunas MANUAIS (sem requisito) e o NCM é exigido a partir de `c` (própria e comprado). */
const LOJA_MANUAL: OpcoesLoja = {
  permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: sc }, colunasComprado: { ncm_preenchido: sc }, fluxo: FLUXO5, kanbanAuto: true,
  requisitos: { desenho_tecnico: ["ordem_criacao_enviada"], em_negociacao: ["ordem_criacao_enviada"] },
};
/** Nada exigido: a regra desligada. */
const LOJA_SEM_REGRA: OpcoesLoja = { permitidos: [], colunas: {}, colunasComprado: {}, fluxo: FLUXO5 };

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
const md5Vivo = async (c: Client, sig: string): Promise<string | null> => (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
const todasDepois = async (c: Client): Promise<boolean> => {
  for (const f of TRES) if ((await md5Vivo(c, f.sig)) !== f.depois) return false;
  return true;
};
/** Garante a 997500 viva (texto de DEPOIS) NESTA txn; as anteriores (994000..997000) já estão aplicadas na cópia. */
async function garante(c: Client): Promise<void> {
  await desfazE2SePreciso(c); // a 999720 (Deploy E parte d) fica por cima de `importar_produto_linha`: este arquivo testa a 997500 EXATA (sem a 720)
  for (const e of OBRIG_FILA.filter((x) => x.id < "997500")) {
    if (!(await obrigViva(c, e))) throw new Error(`a migration ${e.id} precisa estar aplicada na cópia local antes da 997500`);
  }
  if (process.env.OBRIG5B_SEM_MIG === "1") return;
  if (!(await todasDepois(c))) await aplica(c, OBRIG_5B_MIG);
}
/** Desfaz SÓ a 997500 NESTA txn (o `_down`). */
async function sem5B(c: Client): Promise<void> {
  await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "997500" || e.id === "998000" || e.id === "998500" || e.id === "998600" || e.id === "998700"));
}

/** Páginas que a pessoa de teste (U_COMUM) ganha além das 2 do Planejamento/Desenvolvimento: Importar, Integração e as 2 seções de preço. A linha `integracao*` só grava com o JWT do super admin (gatilho). */
async function daPermissoes(c: Client): Promise<void> {
  await entraComo(c, U_SUPER);
  for (const p of ["importar", "integracao", "criacao_planejamento:preco_venda", "criacao_planejamento:preco_atacado"]) {
    await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true) ON CONFLICT DO NOTHING", [U_COMUM, T, p]);
  }
  const n = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.user_permissions WHERE user_id = $1 AND pagina IN ('importar', 'integracao') AND pode_editar", [U_COMUM])).n);
  expect(n, "a pessoa de teste ganhou Importar e Integração (a trava das permissões `integracao*` exige o JWT do super admin)").toBe(2);
}
/** Monta a Loja Teste (migration viva, regra como pedido, pessoa comum com as permissões) e devolve os cadastros mínimos. */
async function montar(c: Client, loja: OpcoesLoja = LOJA_NCM_CAT): Promise<Cadastros> {
  await garante(c);
  await ligaModulosComprados(c);
  await prepararLoja(c, loja);
  await daPermissoes(c);
  return criarCadastros(c);
}

// ───────────────────────── chamadas ─────────────────────────
const IMP_M = "public.importar_modelo_linha($1::jsonb, $2::jsonb, $3::uuid, $4::boolean)";
const IMP_P = "public.importar_produto_linha($1::jsonb, $2::jsonb, $3::text, $4::uuid, $5::boolean)";
const INT = "public.integracao_salvar($1::jsonb, $2::jsonb)";
type Como = "comum" | "super";
const impM = (c: Client, cab: Record<string, unknown>, alvo: string | null = null, novo = false, como: Como = "comum") => rpc(c, IMP_M, [JSON.stringify(cab), "[]", alvo, novo], como);
const impP = (c: Client, cab: Record<string, unknown>, tipo: OrigemComprada, alvo: string | null = null, novo = false, como: Como = "comum") =>
  rpc(c, IMP_P, [JSON.stringify(cab), "[]", tipo, alvo, novo], como);
const integ = (c: Client, itens: unknown[], kw: unknown = null, como: Como = "comum") => rpc(c, INT, [JSON.stringify(itens), kw === null ? null : JSON.stringify(kw)], como);
const revDe = async (c: Client, id: string): Promise<number> => (await um<{ r: number }>(c, "SELECT rev AS r FROM public.modelos WHERE id = $1", [id])).r;
const item = async (c: Client, id: string, campos: Record<string, unknown>) => ({ modelo_id: id, rev: await revDe(c, id), campos });
const campo = async (c: Client, id: string, col: string): Promise<any> => (await um<{ v: any }>(c, `SELECT "${col}" AS v FROM public.modelos WHERE id = $1`, [id])).v;
const colProduto = async (c: Client, origem: OrigemComprada, id: string, col: string): Promise<any> => (await um<{ v: any }>(c, `SELECT "${col}" AS v FROM public.${tabelaProduto(origem)} WHERE id = $1`, [id])).v;
/** A chamada recusa com a mensagem de obrigatórios (código P0001) — sem cravar a lista. */
const recusaObrig = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/^obrigatorios_faltando: /) });

// ───────────────────────── cards ─────────────────────────
let seq = 0;
const nome5B = (rot: string): string => `ITEST 5B ${rot} ${Date.now().toString(36)}${(seq++).toString(36)}`;
/** Card PRÓPRIO "antigo" (sem marcador de criação) em `sc` (por padrão), com NCM e Categoria vazios. */
const cardA = (c: Client, campos: Record<string, unknown> = {}, extra: { status?: string | null; ordemEnviada?: boolean } = {}): Promise<string> =>
  criarCard(c, { autor: null, status: extra.status === undefined ? sc : extra.status, ordemEnviada: extra.ordemEnviada, campos: { nome: nome5B("card"), ...campos } });
/** Card PRÓPRIO com NCM e Categoria preenchidos (nada exigido vazio). */
const cardOk = (c: Client, cad: Cadastros, campos: Record<string, unknown> = {}): Promise<string> => cardA(c, { ncm: NCM, categoria_principal_id: cad.cat1, ...campos });

interface Comprado { card: string; prod: string; nome: string }
/** Card COMPRADO "antigo" com o produto ligado (grupo/categoria do produto = os do cadastro; nome único para o Importar achá-lo). */
async function comprado(c: Client, origem: OrigemComprada, cat: CategoriaComGrupo, campos: Record<string, unknown> = {}): Promise<Comprado> {
  const card = await criarCardComprado(c, origem, { nome: nome5B(origem), ...campos }, null);
  const prod = await produtoDoCard(c, origem, card);
  const nome = nome5B(`produto ${origem}`);
  await entraComo(c, null);
  await c.query(`UPDATE public.${tabelaProduto(origem)} SET nome = $2, grupo_id = $3, categoria_id = $4 WHERE id = $1`, [prod, nome, cat.grupo, cat.cat]);
  return { card, prod, nome };
}
const cabP = (x: Comprado, cat: CategoriaComGrupo, extra: Record<string, unknown> = {}) => ({ nome: x.nome, grupo_id: cat.grupo, categoria_id: cat.cat, ...extra });

/** Comprado precificado por MARKUP (sem preço fixo): o produto tem os markups e o card já mostra o preço que eles dariam (a fixture não tem custo, então o cálculo do servidor daria vazio: grava-se o que o markup renderia, com a marca de sistema). */
async function porMarkup(c: Client, origem: OrigemComprada, x: Comprado, o: { varejo?: number; atacado?: number; precoVarejo?: number; precoAtacado?: number }): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`UPDATE public.${tabelaProduto(origem)} SET markup_varejo = $2, markup_atacado = $3, preco_varejo_fixo = NULL, preco_atacado_fixo = NULL WHERE id = $1`, [x.prod, o.varejo ?? null, o.atacado ?? null]);
    await c.query("SELECT set_config('app.preco_comprado_sistema', 'on', true)");
    await c.query("UPDATE public.modelos SET preco_venda = $2, preco_atacado = $3 WHERE id = $1", [x.card, o.precoVarejo ?? null, o.precoAtacado ?? null]);
    await c.query("SELECT set_config('app.preco_comprado_sistema', '', true)");
  });
  if (o.varejo !== undefined) expect(Number(await colProduto(c, origem, x.prod, "markup_varejo")), "antes: o produto está precificado por markup").toBe(o.varejo);
  if (o.precoVarejo !== undefined) expect(Number(await campo(c, x.card, "preco_venda")), "antes: o card tem o preço que o markup rende").toBe(o.precoVarejo);
}
/** O super admin da cópia local atua na Loja Teste (como `comoUsuario` do harness): as portas que só ele alcança (Exportar, OTB, conjunto). */
async function superNaLoja(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]);
  });
}

/** Uma loja a mais (só na txn do teste) e um card dela. */
async function cardDeOutraLoja(c: Client): Promise<string> {
  return semJwt(c, async () => {
    const loja = (await um<{ id: string }>(c, "INSERT INTO public.tenants (nome) VALUES ('ITEST 5B outra loja') RETURNING id")).id;
    return (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, 'interno') RETURNING id", [loja, nome5B("outra loja")])).id;
  });
}

// ───────────────────────────────────────── 1) Importar — modelo interno ─────────────────────────────────────────
describe.skipIf(!RODA)("obrig 5B — Importar: modelo interno (complementar)", () => {
  it("importar_modelo_complementar_recusa", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const a = await cardA(c);
      await esperaRecusa(impM(c, { nome: "x", semana: "S1" }, a), a, ["categoria_definida", "ncm_preenchido"]);
      expect(await campo(c, a, "semana"), "a recusa desfez a linha inteira").toBeNull();
      expect(cad.cat1).toBeTruthy();
    });
  });
  it("importar_modelo_so_um_recusa", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c);
      await esperaRecusa(impM(c, { nome: "x", ncm: NCM }, a), a, ["categoria_definida"]);
      expect(await campo(c, a, "ncm"), "preencher só um dos dois exigidos não grava (trava dura)").toBeNull();
    });
  });
  it("importar_modelo_preenche_todos_salva", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const a = await cardA(c);
      const r = await impM(c, { nome: "x", ncm: NCM, categoria_principal_id: cad.cat1, semana: "S1" }, a);
      expect(r).toMatchObject({ modelo_id: a, acao: "complementado" });
      expect(await campo(c, a, "ncm")).toBe(NCM);
      expect(await campo(c, a, "semana")).toBe("S1");
    });
  });
  it("importar_modelo_completo_salva", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const b = await cardOk(c, cad);
      const r = await impM(c, { nome: "x", semana: "S2", subcolecao: "Sub 2" }, b);
      expect(r).toMatchObject({ modelo_id: b, acao: "complementado" });
      expect(await campo(c, b, "semana")).toBe("S2");
    });
  });
  it("importar_modelo_antes_da_coluna_salva", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c, {}, { status: sa });
      const r = await impM(c, { nome: "x", semana: "S3" }, a);
      expect(r).toMatchObject({ modelo_id: a, acao: "complementado" });
      expect(await campo(c, a, "semana"), "antes da coluna `c` ninguém exige nada").toBe("S3");
    });
  });
  it("importar_modelo_so_preco_recusa", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c);
      await esperaRecusa(impM(c, { nome: "x", preco_venda: 99 }, a), a, ["categoria_definida", "ncm_preenchido"]);
      expect(await campo(c, a, "preco_venda"), "no card PRÓPRIO o preço é mudança como as outras (a exceção do Planejamento é só da gravação direta da lista)").toBeNull();
    });
  });
  it("importar_cria_passa", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const nome = nome5B("novo");
      const r = await impM(c, { nome, categoria_principal_id: cad.cat1 });
      expect(r.acao).toBe("criado");
      // o card novo nasce SEM Ordem de criação enviada: fica fora da trava (C13) e a criação não pede NCM
      expect(await campo(c, r.modelo_id, "ordem_criacao_enviada")).toBe(false);
      expect(await campo(c, r.modelo_id, "ncm")).toBeNull();
    });
  });
  it("importar_modelo_inalterado_passa", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const nome = nome5B("inalterado");
      const a = await cardA(c, { nome });
      const r = await impM(c, { nome, categoria_principal_id: cad.cat1, semana: "S9" });
      expect(r).toMatchObject({ modelo_id: a, acao: "inalterado" });
      expect(await campo(c, a, "semana"), "o ramo `inalterado` não grava nada e não confere").toBeNull();
    });
  });
});

// ───────────────────────────────────────── 2) Importar — comprado ─────────────────────────────────────────
describe.skipIf(!RODA)("obrig 5B — Importar: produto comprado (complementar)", () => {
  for (const origem of ORIGENS) {
    it(`importar_produto_complementar_recusa (${origem})`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_NCM);
        const cat = await criarCategoriaComGrupo(c, `5B ${origem}`);
        const x = await comprado(c, origem, cat);
        await esperaRecusa(impP(c, cabP(x, cat, { descricao_produto: "descrição nova" }), origem, x.prod), x.card, ["ncm_preenchido"]);
        expect(await campo(c, x.card, "descricao_produto"), "a recusa desfez a linha inteira").toBeNull();
      });
    });
    it(`importar_produto_pelo_nome_recusa (${origem})`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_NCM);
        const cat = await criarCategoriaComGrupo(c, `5B nome ${origem}`);
        const x = await comprado(c, origem, cat);
        // sem `_alvo_id` e sem "criar novo": a função acha o produto PELO NOME e o complementa — a trava vale igual
        await esperaRecusa(impP(c, cabP(x, cat, { titulo_pagina: "Título novo" }), origem), x.card, ["ncm_preenchido"]);
        expect(await campo(c, x.card, "titulo_pagina")).toBeNull();
      });
    });
    it(`importar_produto_preenche_salva (${origem})`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_NCM);
        const cat = await criarCategoriaComGrupo(c, `5B preenche ${origem}`);
        const x = await comprado(c, origem, cat);
        const r = await impP(c, cabP(x, cat, { ncm: NCM, descricao_produto: "descrição nova" }), origem, x.prod);
        expect(r).toMatchObject({ produto_id: x.prod, modelo_id: x.card, acao: "complementado" });
        expect(await campo(c, x.card, "ncm")).toBe(NCM);
        expect(await campo(c, x.card, "descricao_produto")).toBe("descrição nova");
      });
    });
    it(`importar_produto_sem_card_passa (${origem})`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_NCM);
        const cat = await criarCategoriaComGrupo(c, `5B sem card ${origem}`);
        const prod = await criarProdutoSemCard(c, origem);
        const nome = nome5B(`semcard ${origem}`);
        await entraComo(c, null);
        await c.query(`UPDATE public.${tabelaProduto(origem)} SET nome = $2, grupo_id = $3, categoria_id = $4 WHERE id = $1`, [prod, nome, cat.grupo, cat.cat]);
        // o card nasce nesta chamada (e sem Ordem): nada a conferir
        const r = await impP(c, { nome, grupo_id: cat.grupo, categoria_id: cat.cat, descricao_produto: "d" }, origem, prod);
        expect(r.produto_id).toBe(prod);
        expect(r.modelo_id).toBeTruthy();
      });
    });
    it(`importar_produto_novo_passa (${origem})`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_NCM);
        const cat = await criarCategoriaComGrupo(c, `5B novo ${origem}`);
        const r = await impP(c, { nome: nome5B(`novo ${origem}`), grupo_id: cat.grupo, categoria_id: cat.cat }, origem);
        expect(r.acao).toBe("criado");
        expect(r.modelo_id).toBeTruthy();
      });
    });
    it(`importar_produto_so_preco_passa (${origem})`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_NCM);
        const cat = await criarCategoriaComGrupo(c, `5B preco ${origem}`);
        const x = await comprado(c, origem, cat);
        // o card tem OUTRO obrigatório vazio (NCM): o preço FIXO do comprado não conta como "outra mudança" (D1)
        const r = await impP(c, cabP(x, cat, { preco_varejo: 120 }), origem, x.prod);
        expect(r).toMatchObject({ produto_id: x.prod, acao: "complementado" });
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(120);
        expect(await campo(c, x.card, "ncm"), "o NCM segue vazio: só o preço entrou").toBeNull();
      });
    });
    it(`importar_produto_preco_comprado_exigido_preenche_salva (${origem})`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_NCM_PRECO);
        const cat = await criarCategoriaComGrupo(c, `5B preco exigido ${origem}`);
        const x = await comprado(c, origem, cat);
        // o Preço para venda é exigido e está vazio, e o NCM (outro exigido) também: preencher só o preço salva
        const r = await impP(c, cabP(x, cat, { preco_varejo: 150 }), origem, x.prod);
        expect(r).toMatchObject({ produto_id: x.prod, acao: "complementado" });
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(150);
        // mas preço + OUTRA mudança com o NCM ainda vazio recusa: a exceção é só do preço fixo
        await recusaObrig(impP(c, cabP(x, cat, { preco_varejo: 160, descricao_produto: "outra coisa" }), origem, x.prod));
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo")), "a recusa desfez o preço da linha").toBe(150);
      });
    });
  }
  it("importar_linha_recusada_nao_derruba_as_outras", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const a = await cardA(c);
      const b = await cardOk(c, cad);
      // o front chama a RPC uma vez por linha: a recusa de uma linha volta só a ela
      await esperaRecusa(impM(c, { nome: "x", semana: "L1" }, a), a, ["categoria_definida", "ncm_preenchido"]);
      expect(await impM(c, { nome: "x", semana: "L2" }, b)).toMatchObject({ modelo_id: b, acao: "complementado" });
      const novo = await impM(c, { nome: nome5B("linha nova"), categoria_principal_id: cad.cat1 });
      expect(novo.acao).toBe("criado");
      expect(await campo(c, a, "semana")).toBeNull();
      expect(await campo(c, b, "semana")).toBe("L2");
    });
  });
});

// ───────────────────────────────────────── 3) Integração ─────────────────────────────────────────
describe.skipIf(!RODA)("obrig 5B — Integração: integracao_salvar", () => {
  it("integracao_outra_mudanca_recusa", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c);
      await esperaRecusa(integ(c, [await item(c, a, { peso_kg: 0.3 })]), a, ["categoria_definida", "ncm_preenchido"]);
      expect(await campo(c, a, "peso_kg")).toBeNull();
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.integracao_log WHERE modelo_id = $1", [a])).n), "a recusa desfez também o log").toBe(0);
    });
  });
  it("integracao_esvaziar_ncm_recusa", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_TEXTOS);
      const casos: { col: string; chave: string; valor: string }[] = [
        { col: "ncm", chave: "ncm_preenchido", valor: NCM },
        { col: "titulo_pagina", chave: "titulo_pagina_preenchido", valor: "Título" },
        { col: "descricao_produto", chave: "descricao_produto_preenchida", valor: "Descrição" },
      ];
      for (const k of casos) {
        const card = await cardA(c, { ncm: NCM, titulo_pagina: "Título", descricao_produto: "Descrição" });
        await esperaRecusa(integ(c, [await item(c, card, { [k.col]: null })]), card, [k.chave]);
        expect(await campo(c, card, k.col), `${k.col}: esvaziar um exigido não grava`).toBe(k.valor);
      }
    });
  });
  it("integracao_corrigir_obrigatorio_salva", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      void cad;
      // NCM preenchido (exigido e cumprido) + Categoria vazia (outro exigido vazio): trocar o NCM por outro valor é "corrigir" (regra 3)
      const a = await cardA(c, { ncm: NCM });
      const r = await integ(c, [await item(c, a, { ncm: NCM2 })]);
      expect(r.salvos).toBe(1);
      expect(await campo(c, a, "ncm")).toBe(NCM2);
    });
  });
  it("integracao_preencher_obrigatorio_salva", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c);
      const r = await integ(c, [await item(c, a, { ncm: NCM })]);
      expect(r.salvos).toBe(1);
      expect(await campo(c, a, "ncm"), "preencher um exigido salva mesmo com a Categoria ainda vazia").toBe(NCM);
      expect(await campo(c, a, "categoria_principal_id")).toBeNull();
    });
  });
  it("integracao_lote_tudo_ou_nada", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const a = await cardA(c);
      const b = await cardOk(c, cad);
      // um item recusado derruba o lote INTEIRO (b teria passado sozinho)
      await esperaRecusa(integ(c, [await item(c, a, { peso_kg: 0.4 }), await item(c, b, { peso_kg: 0.5 })]), a, ["categoria_definida", "ncm_preenchido"]);
      expect(await campo(c, b, "peso_kg"), "o item bom do lote também ficou sem gravar").toBeNull();
      // os dois bons: gravam juntos
      const b2 = await cardOk(c, cad);
      const r = await integ(c, [await item(c, b, { peso_kg: 0.5 }), await item(c, b2, { peso_kg: 0.6 })]);
      expect(r.salvos).toBe(2);
      // dois recusados: UMA recusa que lista os dois
      const a2 = await cardA(c);
      await expect(integ(c, [await item(c, a, { peso_kg: 0.4 }), await item(c, a2, { peso_kg: 0.4 })])).rejects.toMatchObject({
        code: "P0001",
        message: expect.stringContaining(`${a}=categoria_definida,ncm_preenchido`),
      });
      await expect(integ(c, [await item(c, a, { peso_kg: 0.4 }), await item(c, a2, { peso_kg: 0.4 })])).rejects.toMatchObject({ message: expect.stringContaining(`${a2}=categoria_definida,ncm_preenchido`) });
    });
  });
  it("integracao_item_vazio_sem_trava", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c);
      const xmax = async (id: string): Promise<string> => (await um<{ x: string }>(c, "SELECT xmax::text AS x FROM public.modelos WHERE id = $1", [id])).x;
      const x0 = await xmax(a); // o INSERT da fixture pode ter deixado um xmax (gatilhos/FK da própria txn): o que vale é a MUDANÇA dele
      // item vazio (campos: {}) é PULADO sem lock e sem conferir
      const r = await integ(c, [{ modelo_id: a, rev: await revDe(c, a), campos: {} }]);
      expect(r.salvos).toBe(0);
      expect(await xmax(a), "o item vazio não travou a linha (xmax não mudou)").toBe(x0);
      // controle: um item com campo trava a linha (aqui a chamada é recusada, mas a trava já tinha sido tomada: o xmax muda)
      await recusaObrig(integ(c, [await item(c, a, { peso_kg: 0.3 })]));
      expect(await xmax(a), "controle: item com campo trava a linha (xmax muda)").not.toBe(x0);
    });
  });
  it("integracao_so_keywords_passa", async () => {
    await withTx(async (c) => {
      await montar(c);
      await semJwt(c, async () => {
        await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]);
      });
      const atual = (await um<{ k: string | null }>(c, "SELECT keywords AS k FROM public.tenant_config WHERE tenant_id = $1", [T])).k ?? "";
      const a = await cardA(c); // um card incompleto na loja: as Keywords nem encostam nele
      const r = await integ(c, [], { esperado: atual, valor: `kw 5B ${Date.now()}` }, "super");
      expect(r.salvos).toBe(0);
      expect(await campo(c, a, "ncm")).toBeNull();
    });
  });
  for (const origem of ORIGENS) {
    it(`integracao_preco_comprado_passa (${origem})`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_NCM);
        const cat = await criarCategoriaComGrupo(c, `5B int preco ${origem}`);
        const x = await comprado(c, origem, cat);
        // o card tem OUTRO obrigatório vazio (NCM): mexer só no preço do comprado passa (o preço grava como preço FIXO do produto; D1)
        const r = await integ(c, [await item(c, x.card, { preco_venda: 130 })]);
        expect(r.salvos).toBe(1);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(130);
        expect(await campo(c, x.card, "ncm")).toBeNull();
        // preço + OUTRA mudança com o NCM vazio: recusa
        await esperaRecusa(integ(c, [await item(c, x.card, { preco_venda: 140, peso_kg: 0.2 })]), x.card, ["ncm_preenchido"]);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(130);
      });
    });
    it(`integracao_preco_comprado_exigido_preenche_salva (${origem})`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_NCM_PRECO);
        const cat = await criarCategoriaComGrupo(c, `5B int preco exigido ${origem}`);
        const x = await comprado(c, origem, cat);
        const r = await integ(c, [await item(c, x.card, { preco_venda: 155 })]);
        expect(r.salvos).toBe(1);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo")), "preencher o preço exigido (com o NCM ainda vazio) salva").toBe(155);
      });
    });
  }
  it("integracao_preco_interno_como_o_sheet", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_PRECO);
      // o Preço para venda é o ÚNICO exigido e está vazio: preencher pela Integração salva (regra 3), como o Sheet
      const viaInt = await cardA(c);
      const viaSheet = await cardA(c);
      const r = await integ(c, [await item(c, viaInt, { preco_venda: 99 })]);
      expect(r.salvos).toBe(1);
      expect(Number(await campo(c, viaInt, "preco_venda"))).toBe(99);
      await rpc(c, "public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)", [viaSheet, JSON.stringify({ preco_venda: 99 }), await revDe(c, viaSheet)]);
      expect(Number(await campo(c, viaSheet, "preco_venda")), "o Sheet salva o mesmo caso").toBe(99);
      // com outro exigido vazio e o preço NÃO exigido, só o preço no card próprio recusa nas duas portas
      await prepararLoja(c, LOJA_NCM);
      await daPermissoes(c);
      const a1 = await cardA(c);
      const a2 = await cardA(c);
      await esperaRecusa(integ(c, [await item(c, a1, { preco_venda: 88 })]), a1, ["ncm_preenchido"]);
      await esperaRecusa(rpc(c, "public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)", [a2, JSON.stringify({ preco_venda: 88 }), await revDe(c, a2)]), a2, ["ncm_preenchido"]);
    });
  });
  it("integracao_conflito_vem_antes", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c);
      // revisão velha + mudança que a trava recusaria: o conflito de versão (P0409) vem ANTES da conferência
      await expect(integ(c, [{ modelo_id: a, rev: (await revDe(c, a)) + 5, campos: { peso_kg: 0.3 } }])).rejects.toMatchObject({ code: "P0409" });
      // sem `rev` (nenhuma base enviada) também é conflito, não furo
      await expect(integ(c, [{ modelo_id: a, campos: { peso_kg: 0.3 } }])).rejects.toMatchObject({ code: "P0409" });
    });
  });
  it("integracao_outra_loja", async () => {
    await withTx(async (c) => {
      await montar(c);
      const fora = await cardDeOutraLoja(c);
      const inexistente = randomUUID();
      const msg = async (id: string): Promise<string> => {
        try {
          await integ(c, [{ modelo_id: id, rev: 1, campos: { peso_kg: 0.3 } }]);
          return "PASSOU";
        } catch (e: any) {
          return `${e.code} ${e.message}`;
        }
      };
      expect(await msg(fora), "o card de outra loja cai no mesmo 'não encontrado' do que não existe (sem oráculo)").toBe(await msg(inexistente));
      expect(await msg(fora)).toBe("P0001 Produto não encontrado nesta loja.");
    });
  });
});

// ───────────────────────────────────────── 4) comuns ─────────────────────────────────────────
describe.skipIf(!RODA)("obrig 5B — comuns", () => {
  it("sem_config_nada_muda", async () => {
    await withTx(async (c) => {
      const cad = await montar(c, LOJA_SEM_REGRA);
      const a = await cardA(c);
      // regra desligada: as 3 portas gravam como sempre, mesmo com o card "incompleto"
      expect(await impM(c, { nome: "x", semana: "S1" }, a)).toMatchObject({ acao: "complementado" });
      expect((await integ(c, [await item(c, a, { peso_kg: 0.3 })])).salvos).toBe(1);
      const cat = await criarCategoriaComGrupo(c, "5B sem config");
      const x = await comprado(c, "revenda", cat);
      expect(await impP(c, cabP(x, cat, { descricao_produto: "d" }), "revenda", x.prod)).toMatchObject({ acao: "complementado" });
      expect(cad.cat1).toBeTruthy();
      // e a foto de antes devolve '{}' (nada tirado)
      expect(await um(c, "SELECT public._obrig_antes(ARRAY[$1::uuid]) AS r", [a]).then((r: any) => r.r)).toEqual({});
    });
  });
  it("super_admin_outra_loja_recusa", async () => {
    await withTx(async (c) => {
      await montar(c);
      // o super admin da cópia local tem a loja ATIVA trocada para a Loja Teste dentro da txn (como `comoUsuario`): nenhuma das 3 portas alcança card de OUTRA loja
      await semJwt(c, async () => {
        await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]);
      });
      const fora = await cardDeOutraLoja(c);
      await expect(impM(c, { nome: "x", semana: "S1" }, fora, false, "super")).rejects.toMatchObject({ code: "P0001", message: "import_alvo_invalido: modelo" });
      await expect(impM(c, { nome: "x", semana: "S1" }, randomUUID(), false, "super")).rejects.toMatchObject({ code: "P0001", message: "import_alvo_invalido: modelo" });
      const cat = await criarCategoriaComGrupo(c, "5B super");
      await expect(impP(c, { nome: "x", grupo_id: cat.grupo, categoria_id: cat.cat }, "revenda", fora, false, "super")).rejects.toMatchObject({ code: "P0001", message: "import_alvo_invalido: produto" });
      await expect(integ(c, [{ modelo_id: fora, rev: 1, campos: { peso_kg: 0.3 } }], null, "super")).rejects.toMatchObject({ code: "P0001", message: "Produto não encontrado nesta loja." });
      expect(await campo(c, fora, "peso_kg"), "o card de fora ficou intacto").toBeNull();
    });
  });
  it("lista_fechada", async () => {
    await withTx(async (c) => {
      await garante(c);
      const r = await c.query(
        `SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
            AND position('public._obrig_antes(' in p.prosrc) > 0 AND p.proname IN ('importar_modelo_linha', 'importar_produto_linha', 'integracao_salvar') ORDER BY 1`,
      );
      expect(r.rows.map((x) => x.proname)).toEqual(["importar_modelo_linha", "importar_produto_linha", "integracao_salvar"]);
      // cada uma cita o conferente de DEPOIS exatamente uma vez; as duas do Importar com a trava dura (false)
      for (const f of TRES) {
        const s = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [f.sig])).s;
        expect((s.match(/public\._obrig_antes\(/g) ?? []).length, `${f.sig}: 1 foto de antes`).toBe(1);
        expect((s.match(/public\._obrig_depois\(/g) ?? []).length, `${f.sig}: 1 conferência de depois`).toBe(1);
        if (f !== OBRIG_5B.integracao_salvar) expect(s, `${f.sig}: trava dura`).toContain("public._obrig_depois(v_obrig, false)");
        else expect(s, "integracao_salvar: com a regra 3 (padrão)").toContain("public._obrig_depois(v_obrig)");
      }
    });
  });
});

// ───────────────────────────────────────── 5) Step 4b: como alguém fura? ─────────────────────────────────────────
describe.skipIf(!RODA)("obrig 5B — Step 4b (fura_* e consequencia_*)", () => {
  it("fura_alvo_de_outro_tipo", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_NCM);
      const cat = await criarCategoriaComGrupo(c, "5B alvo tipo");
      const imp = await comprado(c, "importado", cat);
      const rev = await comprado(c, "revenda", cat);
      // `_alvo_id` de um produto IMPORTADO com `_tipo = revenda` (e o inverso): "alvo inválido", a trava nem chega a ser o assunto
      await expect(impP(c, cabP(imp, cat, { descricao_produto: "z" }), "revenda", imp.prod)).rejects.toMatchObject({ code: "P0001", message: "import_alvo_invalido: produto" });
      await expect(impP(c, cabP(rev, cat, { descricao_produto: "z" }), "importado", rev.prod)).rejects.toMatchObject({ code: "P0001", message: "import_alvo_invalido: produto" });
      // o Importar do MODELO só complementa card PRÓPRIO: o card de um comprado como alvo do `importar_modelo_linha` é recusado
      await expect(impM(c, { nome: "x", ncm: NCM }, rev.card)).rejects.toMatchObject({ code: "P0001", message: "import_alvo_invalido: modelo" });
      expect(await campo(c, rev.card, "ncm")).toBeNull();
    });
  });
  it("fura_cabecalho_com_chaves_a_mais", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c);
      // chaves que a função não lê (status, origem, ordem, marcador, lançado...) são ignoradas: não mudam o card e não escondem a mudança de verdade
      await esperaRecusa(
        impM(c, { nome: "x", semana: "S1", status_desenvolvimento: "aprovado", origem: "revenda", ordem_criacao_enviada: false, lancado: true, obrig_criacao_ate: "2099-01-01", tenant_id: randomUUID() }, a),
        a, ["categoria_definida", "ncm_preenchido"],
      );
      expect(await campo(c, a, "status_desenvolvimento")).toBe(sc);
      expect(await campo(c, a, "origem")).toBe("interno");
      expect(await campo(c, a, "ordem_criacao_enviada")).toBe(true);
    });
  });
  it("fura_integracao_chave_desconhecida", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c);
      for (const k of ["status_desenvolvimento", "origem", "ordem_criacao_enviada", "tenant_id", "obrig_criacao_ate", "categoria_principal_id", "ncm_x"]) {
        await expect(integ(c, [await item(c, a, { [k]: k === "categoria_principal_id" ? randomUUID() : "x" })]), `chave ${k}`).rejects.toMatchObject({ code: "P0001", message: "Campo desconhecido na gravação da Integração." });
      }
      expect(await campo(c, a, "status_desenvolvimento")).toBe(sc);
    });
  });
  it("fura_gravacao_direta_segue_travada", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c);
      // o caminho SEM as 3 portas (UPDATE como `authenticated`) continua na trava direta da Task 4
      await entraComo(c, U_COMUM);
      await c.query("SAVEPOINT direto");
      await c.query("SET LOCAL ROLE authenticated");
      await expect(c.query("UPDATE public.modelos SET semana = 'S1' WHERE id = $1", [a])).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/^obrigatorios_faltando: / ) });
      await c.query("ROLLBACK TO SAVEPOINT direto");
      await c.query("RESET ROLE").catch(() => {});
    });
  });
  it("fura_importar_dois_passos", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const a = await cardA(c);
      // preencher UM exigido por chamada nunca grava (trava dura): nem a 1ª nem a 2ª; só as duas juntas
      await esperaRecusa(impM(c, { nome: "x", ncm: NCM }, a), a, ["categoria_definida"]);
      await esperaRecusa(impM(c, { nome: "x", categoria_principal_id: cad.cat1 }, a), a, ["ncm_preenchido"]);
      expect(await campo(c, a, "ncm")).toBeNull();
      expect(await campo(c, a, "categoria_principal_id")).toBeNull();
      expect(await impM(c, { nome: "x", ncm: NCM, categoria_principal_id: cad.cat1 }, a)).toMatchObject({ acao: "complementado" });
    });
  });
  it("fura_integracao_preenche_e_depois_esvazia", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c);
      expect((await integ(c, [await item(c, a, { ncm: NCM })])).salvos, "chamada 1: preencher salva (regra 3)").toBe(1);
      await esperaRecusa(integ(c, [await item(c, a, { ncm: null })]), a, ["categoria_definida", "ncm_preenchido"]);
      expect(await campo(c, a, "ncm"), "chamada 2: esvaziar o que acabou de preencher é recusado").toBe(NCM);
    });
  });
  it("fura_integracao_misturar_preencher_com_outra_mudanca", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c);
      // preencher o NCM (cumprido) NÃO libera uma outra mudança na mesma chamada
      await esperaRecusa(integ(c, [await item(c, a, { ncm: NCM, peso_kg: 0.3 })]), a, ["categoria_definida"]);
      expect(await campo(c, a, "ncm")).toBeNull();
      expect(await campo(c, a, "peso_kg")).toBeNull();
    });
  });
  // Preço FIXO do comprado: a neutralização do D1 só vale para preço que ficou PREENCHIDO (trocar o valor não é "outra mudança"). ESVAZIAR um preço exigido continua sendo mudança e é recusado.
  for (const origem of ORIGENS) {
    it(`fura_integracao_esvaziar_preco_comprado_exigido_recusa (${origem})`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_NCM_PRECO);
        const cat = await criarCategoriaComGrupo(c, `5B int esvazia preco ${origem}`);
        // (a) NCM preenchido: o preço é o ÚNICO exigido que pode ficar vazio
        const x = await comprado(c, origem, cat, { ncm: NCM });
        expect((await integ(c, [await item(c, x.card, { preco_venda: 155 })])).salvos, "primeiro o preço exigido é preenchido").toBe(1);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(155);
        const rev0 = await revDe(c, x.card);
        await esperaRecusa(integ(c, [await item(c, x.card, { preco_venda: null })]), x.card, ["preco_venda_preenchido"]);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo")), "a recusa desfez: o preço segue preenchido").toBe(155);
        expect(await revDe(c, x.card), "nada foi gravado no card").toBe(rev0);
        // esvaziar JUNTO de outra mudança também recusa
        await esperaRecusa(integ(c, [await item(c, x.card, { preco_venda: null, peso_kg: 0.4 })]), x.card, ["preco_venda_preenchido"]);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(155);
        expect(await campo(c, x.card, "peso_kg"), "a outra mudança da mesma chamada também não ficou").toBeNull();
        // trocar o preço por OUTRO valor segue passando (D1: não é "outra mudança")
        expect((await integ(c, [await item(c, x.card, { preco_venda: 175 })])).salvos).toBe(1);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(175);
        // sub-centavo (0 < x < 0,005): passa nas checagens de valor e o gravador do preço grava 0,00, que o retrato lê como VAZIO: é esvaziar o preço por outro caminho (m-2)
        await esperaRecusa(integ(c, [await item(c, x.card, { preco_venda: 0.004 })]), x.card, ["preco_venda_preenchido"]);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo")), "a recusa desfez: o preço segue 175").toBe(175);
        await esperaRecusa(integ(c, [await item(c, x.card, { preco_venda: 0.004, peso_kg: 0.4 })]), x.card, ["preco_venda_preenchido"]);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(175);
        // (b) NCM vazio (outro exigido vazio): com o preço preenchido, esvaziá-lo também recusa — e o NCM é listado junto
        const y = await comprado(c, origem, cat);
        expect((await integ(c, [await item(c, y.card, { preco_venda: 155 })])).salvos, "só o preço entra (D1)").toBe(1);
        await esperaRecusa(integ(c, [await item(c, y.card, { preco_venda: null })]), y.card, ["ncm_preenchido", "preco_venda_preenchido"]);
        expect(Number(await colProduto(c, origem, y.prod, "preco_varejo_fixo"))).toBe(155);
        // trocar o valor com o NCM ainda vazio passa (D1)
        expect((await integ(c, [await item(c, y.card, { preco_venda: 160 })])).salvos).toBe(1);
        expect(Number(await colProduto(c, origem, y.prod, "preco_varejo_fixo"))).toBe(160);
        // sub-centavo com o NCM vazio: recusa listando os dois, e o preço fica
        await esperaRecusa(integ(c, [await item(c, y.card, { preco_venda: 0.004 })]), y.card, ["ncm_preenchido", "preco_venda_preenchido"]);
        expect(Number(await colProduto(c, origem, y.prod, "preco_varejo_fixo"))).toBe(160);
      });
    });
    it(`fura_importar_esvaziar_preco_comprado_exigido_recusa (${origem})`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_NCM_PRECO);
        const cat = await criarCategoriaComGrupo(c, `5B imp esvazia preco ${origem}`);
        const x = await comprado(c, origem, cat);
        // o Importar só TOCA o preço quando a coluna vem com número diferente de zero (vazio, nulo e 0 = "não mexer"); a coluna vazia nunca esvazia. O ÚNICO jeito de esvaziar é o sub-centavo
        // (0 < x < 0,005: o gravador grava 0,00, que o retrato lê como vazio) — caso (5) abaixo (m-2). Provas:
        expect(await impP(c, cabP(x, cat, { preco_varejo: 150 }), origem, x.prod)).toMatchObject({ acao: "complementado" });
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(150);
        // (1) coluna vazia / nula / zero = "não mexer": o preço fica, e o NCM (outro exigido, vazio) NÃO é listado como preço vazio
        for (const vazio of ["", null, 0, "0"]) {
          const r = await impP(c, cabP(x, cat, { preco_varejo: vazio }), origem, x.prod);
          expect(r.acao, `preco_varejo=${JSON.stringify(vazio)}`).toBe("inalterado");
          expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo")), `preco_varejo=${JSON.stringify(vazio)}: o preço não foi esvaziado`).toBe(150);
        }
        // (2) coluna vazia + OUTRA mudança com o NCM vazio: recusa só pelo NCM (o preço segue preenchido, não aparece na lista)
        await esperaRecusa(impP(c, cabP(x, cat, { preco_varejo: "", descricao_produto: "outra coisa" }), origem, x.prod), x.card, ["ncm_preenchido"]);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(150);
        // (3) valor negativo: o gravador do preço recusa e nada fica
        await expect(impP(c, cabP(x, cat, { preco_varejo: -5 }), origem, x.prod)).rejects.toMatchObject({ code: "P0001" });
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(150);
        // (4) trocar o preço por OUTRO valor, com o NCM vazio, segue passando (D1)
        expect(await impP(c, cabP(x, cat, { preco_varejo: 190 }), origem, x.prod)).toMatchObject({ acao: "complementado" });
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(190);
        // (5) sub-centavo: o gravador do preço grava 0,00 (vazio pelo retrato) = esvaziar o preço exigido por outro caminho: recusa, sozinho ou junto de outra mudança, e o preço fica (m-2)
        await esperaRecusa(impP(c, cabP(x, cat, { preco_varejo: 0.004 }), origem, x.prod), x.card, ["ncm_preenchido", "preco_venda_preenchido"]);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo")), "a recusa desfez o preço da linha").toBe(190);
        await esperaRecusa(impP(c, cabP(x, cat, { preco_varejo: 0.004, descricao_produto: "outra coisa" }), origem, x.prod), x.card, ["ncm_preenchido", "preco_venda_preenchido"]);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(190);
        expect(await campo(c, x.card, "descricao_produto")).toBeNull();
      });
    });
  }
  for (const origem of ORIGENS) {
    it(`consequencia_esvaziar_preco_nao_exigido_so_com_tudo_cumprido (${origem})`, async () => {
      await withTx(async (c) => {
        // loja só com o NCM exigido (o preço NÃO é exigido): esvaziar o preço pela Integração é "outra mudança" como qualquer outra
        await montar(c, LOJA_NCM);
        const cat = await criarCategoriaComGrupo(c, `5B esvazia nao exigido ${origem}`);
        const x = await comprado(c, origem, cat);
        expect((await integ(c, [await item(c, x.card, { preco_venda: 130 })])).salvos, "preencher o preço passa (D1)").toBe(1);
        // com o NCM (exigido) vazio: esvaziar o preço recusa, pelo NCM
        await esperaRecusa(integ(c, [await item(c, x.card, { preco_venda: null })]), x.card, ["ncm_preenchido"]);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(130);
        // com tudo cumprido (NCM preenchido): não há exigido vazio, então esvaziar o preço passa
        await semJwt(c, async () => { await c.query("UPDATE public.modelos SET ncm = $2 WHERE id = $1", [x.card, NCM]); });
        expect((await integ(c, [await item(c, x.card, { preco_venda: null })])).salvos).toBe(1);
        expect(await colProduto(c, origem, x.prod, "preco_varejo_fixo")).toBeNull();
      });
    });
    it(`consequencia_comprado_com_markup_preco_fixo_com_outro_exigido_vazio_passa (${origem})`, async () => {
      await withTx(async (c) => {
        // C12 / D1 (corrigido na correção 1): o comprado precificado por MARKUP que ganha um preço FIXO continua com preço: o gravador do preço fixo zera o markup do MESMO canal, e esse
        // markup que some, com o preço fixo no lugar, NÃO é "outra mudança" (gravar só o preço sempre passa, plano :761). Preço de OUTRO canal e markup do outro canal ficam como eram.
        await montar(c, LOJA_NCM);
        const cat = await criarCategoriaComGrupo(c, `5B markup ${origem}`);
        // Integração (varejo)
        const x = await comprado(c, origem, cat);
        await porMarkup(c, origem, x, { varejo: 2, atacado: 3, precoVarejo: 100, precoAtacado: 60 });
        expect((await integ(c, [await item(c, x.card, { preco_venda: 130 })])).salvos, "o NCM (exigido) segue vazio e a gravação passa").toBe(1);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(130);
        expect(await colProduto(c, origem, x.prod, "markup_varejo"), "o gravador do preço fixo zerou o markup do canal").toBeNull();
        expect(Number(await colProduto(c, origem, x.prod, "markup_atacado")), "o markup do outro canal ficou").toBe(3);
        expect(await campo(c, x.card, "ncm"), "só o preço entrou").toBeNull();
        // preço + OUTRA mudança continua recusado (o markup que some não libera nada além do preço)
        await esperaRecusa(integ(c, [await item(c, x.card, { preco_venda: 140, peso_kg: 0.2 })]), x.card, ["ncm_preenchido"]);
        expect(Number(await colProduto(c, origem, x.prod, "preco_varejo_fixo"))).toBe(130);
        // Importar (varejo)
        const y = await comprado(c, origem, cat);
        await porMarkup(c, origem, y, { varejo: 2, atacado: 3, precoVarejo: 100, precoAtacado: 60 });
        expect(await impP(c, cabP(y, cat, { preco_varejo: 120 }), origem, y.prod)).toMatchObject({ produto_id: y.prod, acao: "complementado" });
        expect(Number(await colProduto(c, origem, y.prod, "preco_varejo_fixo"))).toBe(120);
        expect(await colProduto(c, origem, y.prod, "markup_varejo")).toBeNull();
        expect(Number(await colProduto(c, origem, y.prod, "markup_atacado"))).toBe(3);
        // Importar (atacado): o par é o preço fixo do MESMO canal
        expect(await impP(c, cabP(y, cat, { preco_atacado: 80 }), origem, y.prod)).toMatchObject({ acao: "complementado" });
        expect(Number(await colProduto(c, origem, y.prod, "preco_atacado_fixo"))).toBe(80);
        expect(await colProduto(c, origem, y.prod, "markup_atacado")).toBeNull();
        // preço + OUTRA mudança com o NCM vazio: recusa, e nada da linha fica
        const z = await comprado(c, origem, cat);
        await porMarkup(c, origem, z, { varejo: 2, precoVarejo: 100 });
        await esperaRecusa(impP(c, cabP(z, cat, { preco_varejo: 125, descricao_produto: "outra coisa" }), origem, z.prod), z.card, ["ncm_preenchido"]);
        expect(await colProduto(c, origem, z.prod, "preco_varejo_fixo"), "a recusa desfez o preço da linha").toBeNull();
        expect(Number(await colProduto(c, origem, z.prod, "markup_varejo")), "e o markup voltou").toBe(2);
      });
    });
    it(`fura_markup_some_sem_preco_fixo_recusa (${origem})`, async () => {
      await withTx(async (c) => {
        // O markup só deixa de contar quando o preço FIXO do mesmo canal fica preenchido no fim. Sub-centavo (0 < x < 0,005) grava preço fixo 0,00 (vazio pelo retrato) E o gravador zera o markup:
        // o produto fica SEM preço, e o markup que sumiu segue contando como mudança (falha fechada). O Importar ainda tem o caminho `markup_varejo: 0` (grava o markup 0 = vazio).
        // (a) preço EXIGIDO: o produto tinha preço (pelo markup) e fica sem; com o NCM cumprido o preço é o único exigido que fica vazio
        await montar(c, LOJA_NCM_PRECO);
        const cat = await criarCategoriaComGrupo(c, `5B markup some ${origem}`);
        const nova = async (): Promise<Comprado> => {
          const x = await comprado(c, origem, cat, { ncm: NCM });
          await porMarkup(c, origem, x, { varejo: 2, precoVarejo: 100 });
          return x;
        };
        const intacto = async (x: Comprado, motivo: string): Promise<void> => {
          expect(Number(await colProduto(c, origem, x.prod, "markup_varejo")), `${motivo}: o markup voltou`).toBe(2);
          expect(await colProduto(c, origem, x.prod, "preco_varejo_fixo"), `${motivo}: nenhum preço fixo ficou`).toBeNull();
          expect(Number(await campo(c, x.card, "preco_venda")), `${motivo}: o card segue com o preço do markup`).toBe(100);
        };
        const a = await nova();
        await esperaRecusa(integ(c, [await item(c, a.card, { preco_venda: 0.004 })]), a.card, ["preco_venda_preenchido"]);
        await intacto(a, "Integração, sub-centavo");
        await esperaRecusa(impP(c, cabP(a, cat, { preco_varejo: 0.004 }), origem, a.prod), a.card, ["preco_venda_preenchido"]);
        await intacto(a, "Importar, sub-centavo");
        await esperaRecusa(impP(c, cabP(a, cat, { markup_varejo: 0 }), origem, a.prod), a.card, ["preco_venda_preenchido"]);
        await intacto(a, "Importar, markup 0");
        // (b) preço NÃO exigido, NCM (outro exigido) vazio: o markup que sumiu sem preço fixo é "outra mudança" e a trava recusa pelo NCM; o contrário do caso do preço fixo que passa
        await prepararLoja(c, LOJA_NCM);
        await daPermissoes(c);
        const b = await comprado(c, origem, cat);
        await porMarkup(c, origem, b, { varejo: 2, precoVarejo: 100 });
        await esperaRecusa(integ(c, [await item(c, b.card, { preco_venda: 0.004 })]), b.card, ["ncm_preenchido"]);
        await intacto(b, "Integração, NCM vazio");
        await esperaRecusa(impP(c, cabP(b, cat, { preco_varejo: 0.004 }), origem, b.prod), b.card, ["ncm_preenchido"]);
        await intacto(b, "Importar, NCM vazio");
        await esperaRecusa(impP(c, cabP(b, cat, { markup_varejo: 0 }), origem, b.prod), b.card, ["ncm_preenchido"]);
        await intacto(b, "Importar, markup 0, NCM vazio");
        // (c) o markup de OUTRO canal não é coberto pelo preço fixo do varejo: fixar o varejo não esconde o atacado que some sozinho
        const d = await comprado(c, origem, cat);
        await porMarkup(c, origem, d, { varejo: 2, atacado: 3, precoVarejo: 100, precoAtacado: 60 });
        await esperaRecusa(impP(c, cabP(d, cat, { preco_varejo: 120, markup_atacado: 0 }), origem, d.prod), d.card, ["ncm_preenchido"]);
        expect(Number(await colProduto(c, origem, d.prod, "markup_atacado"))).toBe(3);
        expect(await colProduto(c, origem, d.prod, "preco_varejo_fixo")).toBeNull();
      });
    });
    // Os 3 casos SIMÉTRICOS do preço de ATACADO e da Integração (notas acumuladas das Tasks 5B/6: o varejo já estava coberto acima).
    it(`fura_atacado_fixo_com_markup_do_varejo_sumindo_recusa (${origem})`, async () => {
      await withTx(async (c) => {
        // espelho do (c) acima: fixar o preço de ATACADO não cobre o markup do VAREJO que some sozinho (markup 0 = vazio): é "outra mudança" e, com o NCM vazio, a trava recusa
        await montar(c, LOJA_NCM);
        const cat = await criarCategoriaComGrupo(c, `5B atacado markup ${origem}`);
        const d = await comprado(c, origem, cat);
        await porMarkup(c, origem, d, { varejo: 2, atacado: 3, precoVarejo: 100, precoAtacado: 60 });
        await esperaRecusa(impP(c, cabP(d, cat, { preco_atacado: 80, markup_varejo: 0 }), origem, d.prod), d.card, ["ncm_preenchido"]);
        expect(Number(await colProduto(c, origem, d.prod, "markup_varejo")), "o markup do varejo voltou").toBe(2);
        expect(Number(await colProduto(c, origem, d.prod, "markup_atacado")), "o markup do atacado voltou").toBe(3);
        expect(await colProduto(c, origem, d.prod, "preco_atacado_fixo"), "a recusa desfez o preço fixo do atacado").toBeNull();
        // contraste: só o preço fixo do atacado (o markup do MESMO canal some junto, o do varejo fica) passa com o NCM vazio
        expect(await impP(c, cabP(d, cat, { preco_atacado: 80 }), origem, d.prod)).toMatchObject({ acao: "complementado" });
        expect(Number(await colProduto(c, origem, d.prod, "preco_atacado_fixo"))).toBe(80);
        expect(await colProduto(c, origem, d.prod, "markup_atacado")).toBeNull();
        expect(Number(await colProduto(c, origem, d.prod, "markup_varejo")), "o markup do varejo ficou").toBe(2);
      });
    });
    it(`importar_produto_preco_atacado_exigido_preenche_salva (${origem})`, async () => {
      await withTx(async (c) => {
        // espelho de `importar_produto_preco_comprado_exigido_preenche_salva`: a loja exige o preço de ATACADO (e o NCM); preencher só o preço de atacado salva, e preço + outra mudança recusa
        await montar(c, { permitidos: ["ncm_preenchido", "preco_atacado_preenchido"], colunas: { ncm_preenchido: sc, preco_atacado_preenchido: sc }, colunasComprado: { ncm_preenchido: sc, preco_atacado_preenchido: sc }, fluxo: FLUXO5 });
        const cat = await criarCategoriaComGrupo(c, `5B atacado exigido ${origem}`);
        const x = await comprado(c, origem, cat);
        const r = await impP(c, cabP(x, cat, { preco_atacado: 90 }), origem, x.prod);
        expect(r).toMatchObject({ produto_id: x.prod, acao: "complementado" });
        expect(Number(await colProduto(c, origem, x.prod, "preco_atacado_fixo"))).toBe(90);
        expect(await campo(c, x.card, "ncm"), "só o preço de atacado entrou").toBeNull();
        await recusaObrig(impP(c, cabP(x, cat, { preco_atacado: 95, descricao_produto: "outra coisa" }), origem, x.prod));
        expect(Number(await colProduto(c, origem, x.prod, "preco_atacado_fixo")), "a recusa desfez o preço da linha").toBe(90);
      });
    });
    it(`fura_integracao_preco_venda_zero_ou_nulo_em_produto_por_markup (${origem})`, async () => {
      await withTx(async (c) => {
        // espelho do `fura_markup_some_sem_preco_fixo_recusa` na Integração: `preco_venda` 0 ou null num produto precificado por MARKUP
        await montar(c, LOJA_NCM_PRECO);
        const cat = await criarCategoriaComGrupo(c, `5B int markup zero ${origem}`);
        const intacto = async (x: Comprado, motivo: string): Promise<void> => {
          expect(Number(await colProduto(c, origem, x.prod, "markup_varejo")), `${motivo}: o markup ficou`).toBe(2);
          expect(await colProduto(c, origem, x.prod, "preco_varejo_fixo"), `${motivo}: nenhum preço fixo ficou`).toBeNull();
          expect(Number(await campo(c, x.card, "preco_venda")), `${motivo}: o card segue com o preço do markup`).toBe(100);
        };
        // (a) preço EXIGIDO, NCM cumprido: o 0 é recusado pelo gravador do preço (P0001, nada muda); o null só limpa o preço fixo (que não existe): o produto segue precificado pelo markup, então o "preço preenchido"
        // continua verdadeiro (o retrato do produto conta o markup) e passa, com o markup intacto (o preço do card na fixture, sem custo, não é lido aqui)
        const a = await comprado(c, origem, cat, { ncm: NCM });
        await porMarkup(c, origem, a, { varejo: 2, precoVarejo: 100 });
        await expect(integ(c, [await item(c, a.card, { preco_venda: 0 })])).rejects.toMatchObject({ code: "P0001", message: "O preço precisa ser maior que zero." });
        await intacto(a, "Integração, preço 0");
        expect((await integ(c, [await item(c, a.card, { preco_venda: null })])).salvos, "o produto segue com preço (markup)").toBe(1);
        expect(Number(await colProduto(c, origem, a.prod, "markup_varejo")), "o markup ficou").toBe(2);
        expect(await colProduto(c, origem, a.prod, "preco_varejo_fixo")).toBeNull();
        // (b) preço NÃO exigido, NCM (outro exigido) vazio: o 0 segue recusado pelo gravador; o null só limpa o preço fixo (que não existe) e o produto fica por markup: passa, o markup não some
        await prepararLoja(c, LOJA_NCM);
        await daPermissoes(c);
        const b = await comprado(c, origem, cat);
        await porMarkup(c, origem, b, { varejo: 2, precoVarejo: 100 });
        await expect(integ(c, [await item(c, b.card, { preco_venda: 0 })])).rejects.toMatchObject({ code: "P0001", message: "O preço precisa ser maior que zero." });
        await intacto(b, "Integração, preço 0, NCM vazio");
        expect((await integ(c, [await item(c, b.card, { preco_venda: null })])).salvos, "só o preço, o markup fica: passa").toBe(1);
        expect(Number(await colProduto(c, origem, b.prod, "markup_varejo")), "o produto segue por markup").toBe(2);
        expect(await colProduto(c, origem, b.prod, "preco_varejo_fixo")).toBeNull();
        expect(await campo(c, b.card, "ncm"), "o NCM segue vazio").toBeNull();
      });
    });
  }
  it("consequencia_criar_novo_cria_outro_card_livre", async () => {
    await withTx(async (c) => {
      const cad = await montar(c);
      const nome = nome5B("mesmo nome");
      const a = await cardA(c, { nome });
      // "criar novo" com nome igual cria OUTRO card (decisão da pessoa); o novo nasce sem Ordem: fora da trava (C13), e o antigo segue como estava
      const r = await impM(c, { nome, categoria_principal_id: cad.cat1 }, null, true);
      expect(r.acao).toBe("criado");
      expect(r.modelo_id).not.toBe(a);
      expect(await campo(c, a, "categoria_principal_id")).toBeNull();
      // e complementar o novo (sem Ordem) é livre, com exigido vazio
      expect(await impM(c, { nome: "x", semana: "N1" }, r.modelo_id)).toMatchObject({ acao: "complementado" });
    });
  });
  it("consequencia_card_sem_ordem_complementa_livre", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await cardA(c, {}, { ordemEnviada: false });
      expect(await impM(c, { nome: "x", semana: "S1" }, a)).toMatchObject({ acao: "complementado" });
      expect((await integ(c, [await item(c, a, { peso_kg: 0.3 })])).salvos).toBe(1);
    });
  });
  it("consequencia_card_reprovado_complementa_livre", async () => {
    await withTx(async (c) => {
      await montar(c, { ...LOJA_NCM_CAT, fluxo: undefined });
      const a = await cardA(c, { status_planejamento: "reprovado" }, { status: "reprovado" });
      expect(await impM(c, { nome: "x", semana: "S1" }, a), "o Reprovado fica fora da trava (7.2)").toMatchObject({ acao: "complementado" });
    });
  });
  it("consequencia_so_ref_passa", async () => {
    await withTx(async (c) => {
      await montar(c);
      // REF não é unidade do catálogo (D5): mudar SÓ a REF passa, com o NCM vazio; o nome, o peso e a foto não
      const a = await cardA(c, {}, { status: se });
      const r = await integ(c, [await item(c, a, { ref: `REF5B${Date.now().toString(36)}` })]);
      expect(r.salvos).toBe(1);
      await recusaObrig(integ(c, [await item(c, a, { nome: nome5B("renomeado") })]));
      await recusaObrig(integ(c, [await item(c, a, { fotos_modelo: [`${T}/fotos_modelo/5b.jpg`] })]));
    });
  });
  // Step 4b (7): card FIXADO numa coluna exigida, pelas 2 portas. Com a chave do kanban DESLIGADA todas as colunas são movidas à mão: a posição julgada é a gravada. Com a chave LIGADA o brief NÃO vale (as RPCs julgam pela derivação): ver o `consequencia_` abaixo, que registra o achado.
  it("fura_card_fixado_em_coluna_manual_exigida_recusa", async () => {
    await withTx(async (c) => {
      await montar(c, { ...LOJA_MANUAL, kanbanAuto: false });
      // card PRÓPRIO fixado em `c` (a coluna que exige o NCM) e em `d` (depois dela): as duas portas recusam
      for (const status of [sc, sd]) {
        const fixado = await cardA(c, {}, { status });
        await esperaRecusa(impM(c, { nome: "x", semana: "S1" }, fixado), fixado, ["ncm_preenchido"]);
        await esperaRecusa(integ(c, [await item(c, fixado, { peso_kg: 0.3 })]), fixado, ["ncm_preenchido"]);
        expect(await campo(c, fixado, "semana")).toBeNull();
        expect(await campo(c, fixado, "peso_kg")).toBeNull();
        expect(await campo(c, fixado, "status_desenvolvimento"), `o card segue fixado em ${status}`).toBe(status);
      }
      // contraste: o card ANTES da coluna exigida (a, b) se mexe livre
      for (const status of [sa, sb]) {
        const livre = await cardA(c, {}, { status });
        expect(await impM(c, { nome: "x", semana: "S1" }, livre)).toMatchObject({ acao: "complementado" });
        expect((await integ(c, [await item(c, livre, { peso_kg: 0.3 })])).salvos).toBe(1);
      }
      // o produto comprado fixado em `c`: o Importar do produto e a Integração recusam do mesmo jeito
      for (const origem of ORIGENS) {
        const cat = await criarCategoriaComGrupo(c, `5B fixado ${origem}`);
        const x = await comprado(c, origem, cat);
        await esperaRecusa(impP(c, cabP(x, cat, { descricao_produto: "descrição nova" }), origem, x.prod), x.card, ["ncm_preenchido"]);
        await esperaRecusa(integ(c, [await item(c, x.card, { peso_kg: 0.2 })]), x.card, ["ncm_preenchido"]);
        expect(await campo(c, x.card, "descricao_produto")).toBeNull();
      }
    });
  });
  it("fura_card_fixado_em_coluna_manual_com_chave_ligada_todas_as_portas_pela_gravada", async () => {
    await withTx(async (c) => {
      // DECIDIDO (Task 6B, R6/D9 do dono): com a chave LIGADA e `c`, `d`, `e` manuais, o card fixado em `c` (a coluna que exige o NCM) vale pela coluna em que ESTÁ: `_obrig_posicoes` devolve `c`, a mesma conta
      // da gravação direta (PostgREST). Antes da 998500 as RPCs julgavam pela derivação (`b`, a última automática antes do teto) e deixavam passar o que a gravação direta recusava ("aguarda decisão"). O gate do
      // kanban (REF, Integração, Explosão) segue a derivação: é outra pergunta e fica como está.
      await montar(c, LOJA_MANUAL);
      const fixado = await cardA(c, {}, { status: sc });
      expect((await um<{ p: string }>(c, "SELECT public._obrig_posicoes($1::uuid, ARRAY[$2::uuid]) ->> $2::text AS p", [T, fixado])).p, "a posição julgada pelas RPCs é a coluna gravada").toBe(sc);
      expect((await um<{ g: string }>(c, "SELECT public._kanban_status_gate($1::uuid, $2::uuid, $3::text) AS g", [T, fixado, sc])).g, "o gate do kanban segue a derivação (outra pergunta)").toBe(sb);
      // a gravação direta recusa o MESMO card (posição gravada = c); a txn volta ao savepoint
      await entraComo(c, U_COMUM);
      await c.query("SAVEPOINT direto_fixado");
      await c.query("SET LOCAL ROLE authenticated");
      await expect(c.query("UPDATE public.modelos SET semana = 'S0' WHERE id = $1", [fixado])).rejects.toMatchObject({ code: "P0001", message: `obrigatorios_faltando: ${fixado}=ncm_preenchido` });
      await c.query("ROLLBACK TO SAVEPOINT direto_fixado");
      await c.query("RESET ROLE").catch(() => {});
      // as 2 portas da 5B e o Sheet recusam o card, pela mesma conta
      await esperaRecusa(impM(c, { nome: "x", semana: "S1" }, fixado), fixado, ["ncm_preenchido"]);
      await esperaRecusa(integ(c, [await item(c, fixado, { peso_kg: 0.3 })]), fixado, ["ncm_preenchido"]);
      const sheet = await cardA(c, {}, { status: sc });
      await esperaRecusa(salvarNucleo(c, sheet, { header: { semana: "S9" } }), sheet, ["ncm_preenchido"]);
      expect(await campo(c, sheet, "semana"), "o Sheet não gravou").toBeNull();
      expect(await campo(c, fixado, "semana"), "o Importar não gravou").toBeNull();
      expect(await campo(c, fixado, "status_desenvolvimento"), "o status gravado não muda").toBe(sc);
      // contraste: o card fixado em `a`/`b` (antes da coluna exigida) segue livre pelas 2 portas
      const livre = await cardA(c, {}, { status: sb });
      expect(await impM(c, { nome: "x", semana: "S1" }, livre)).toMatchObject({ acao: "complementado" });
      expect((await integ(c, [await item(c, livre, { peso_kg: 0.3 })])).salvos).toBe(1);
    });
  });
  // O mesmo dado por OUTRA porta (R7, decisão do dono): o Exportar, o OTB e o conjunto NÃO travam. Em cada caso o controle é a Integração/Importar recusando o mesmo card (a trava está viva).
  it("consequencia_exportar_grava_o_que_a_integracao_recusa", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_NCM);
      await superNaLoja(c);
      const a = await cardA(c);
      await esperaRecusa(integ(c, [await item(c, a, { titulo_pagina: "Título A" })]), a, ["ncm_preenchido"]);
      expect(await campo(c, a, "titulo_pagina")).toBeNull();
      const r = await rpc(c, "public.exportar_salvar_produtos($1::jsonb)", [JSON.stringify([{ modelo_id: a, rev: await revDe(c, a), campos: { titulo_pagina: "Título A" } }])], "super");
      expect(r).toEqual([expect.objectContaining({ modelo_id: a, status: "salvo" })]);
      expect(await campo(c, a, "titulo_pagina"), "o Exportar gravou o mesmo campo (D5/R7: não é uma das telas da trava)").toBe("Título A");
      expect(await campo(c, a, "ncm")).toBeNull();
    });
  });
  it("consequencia_otb_grava_o_que_o_importar_recusa", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_NCM);
      await superNaLoja(c);
      await semJwt(c, async () => {
        await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\": true, \"otb\": true}'::jsonb WHERE tenant_id = $1", [T]);
      });
      const col = (await um<{ id: string }>(c, "INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'ITEST 5B otb') RETURNING id", [T])).id;
      await um(c, "INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem) VALUES ($1, $2, 'SubA', 0) RETURNING id", [T, col]);
      const subB = (await um<{ id: string }>(c, "INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem) VALUES ($1, $2, 'SubB', 1) RETURNING id", [T, col])).id;
      const a = await cardA(c, { colecao_id: col, subcolecao: "SubA", semana: "1" });
      const onde = async () => (await c.query("SELECT subcolecao, semana FROM public.modelos WHERE id = $1", [a])).rows[0];
      await esperaRecusa(impM(c, { nome: "x", subcolecao: "SubB", semana: "2" }, a), a, ["ncm_preenchido"]);
      expect(await onde()).toEqual({ subcolecao: "SubA", semana: "1" });
      await rpc(c, "public.otb_atribuir_card($1::uuid, $2::uuid, $3::text)", [a, subB, "2"], "super");
      expect(await onde(), "o OTB moveu o card para a outra subcoleção e semana, com o NCM exigido vazio (R7)").toEqual({ subcolecao: "SubB", semana: "2" });
      expect(await campo(c, a, "ncm")).toBeNull();
    });
  });
  it("consequencia_conjunto_grava_o_que_a_integracao_recusa", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_NCM);
      await superNaLoja(c);
      await semJwt(c, async () => {
        await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\": true}'::jsonb WHERE tenant_id = $1", [T]);
      });
      const a = await cardA(c);
      const b = await cardA(c);
      await esperaRecusa(integ(c, [await item(c, a, { peso_kg: 0.3 })]), a, ["ncm_preenchido"]);
      await rpc(c, "public.conjunto_adicionar($1::uuid, $2::uuid)", [a, b], "super");
      const g = await campo(c, a, "conjunto_id");
      expect(g, "o conjunto foi montado (R7: o Produto relacionado fica livre)").not.toBeNull();
      expect(await campo(c, b, "conjunto_id")).toBe(g);
      await rpc(c, "public.conjunto_remover($1::uuid)", [b], "super");
      expect([await campo(c, a, "conjunto_id"), await campo(c, b, "conjunto_id")]).toEqual([null, null]);
      for (const x of [a, b]) expect(await campo(c, x, "ncm")).toBeNull();
    });
  });
});

// ───────────────────────────────────────── 6) a migration e o inverso ─────────────────────────────────────────
const PRIV = `SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS au, has_function_privilege('anon', $1, 'EXECUTE') AS an,
  (SELECT count(*)::int FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure($1) AND x.privilege_type = 'EXECUTE' AND x.grantee = 0) AS pu`;
describe.skipIf(!RODA)("obrig 5B — a migration e o inverso", () => {
  it("ida_md5_e_acl_e_conferente_intacto", async () => {
    await withTx(async (c) => {
      for (const e of OBRIG_FILA.filter((x) => x.id < "997500")) expect(await obrigViva(c, e), `a ${e.id} está aplicada`).toBe(true);
      await sem5B(c);
      for (const f of TRES) expect(await md5Vivo(c, f.sig), `${f.sig}: texto de antes`).toBe(f.antes);
      const privAntes: unknown[] = [];
      for (const f of TRES) privAntes.push((await c.query(PRIV, [f.sig])).rows[0]);
      const conf = [await md5Vivo(c, "public._obrig_antes(uuid[])"), await md5Vivo(c, "public._obrig_depois(jsonb,boolean)")];
      expect(conf).toEqual([OBRIG_CONFERENTE_MD5.antes, OBRIG_CONFERENTE_MD5.depois]);
      await aplica(c, OBRIG_5B_MIG);
      for (const f of TRES) expect(await md5Vivo(c, f.sig), `${f.sig}: texto de depois`).toBe(f.depois);
      const privDepois: unknown[] = [];
      for (const f of TRES) privDepois.push((await c.query(PRIV, [f.sig])).rows[0]);
      expect(privDepois, "a ACL das 3 não mudou").toEqual(privAntes);
      expect([await md5Vivo(c, "public._obrig_antes(uuid[])"), await md5Vivo(c, "public._obrig_depois(jsonb,boolean)")], "o conferente não mudou").toEqual(conf);
      // idempotente: de novo, o mesmo texto
      await aplica(c, OBRIG_5B_MIG);
      for (const f of TRES) expect(await md5Vivo(c, f.sig)).toBe(f.depois);
    });
  });
  it("down_devolve_o_texto_de_antes_e_e_idempotente", async () => {
    await withTx(async (c) => {
      await garante(c);
      const privAntes: unknown[] = [];
      for (const f of TRES) privAntes.push((await c.query(PRIV, [f.sig])).rows[0]);
      await aplica(c, OBRIG_5B_DOWN);
      for (const f of TRES) expect(await md5Vivo(c, f.sig), `${f.sig}: voltou ao antes`).toBe(f.antes);
      expect(await obrigViva(c, ENTRADA)).toBe(false);
      await aplica(c, OBRIG_5B_DOWN); // 2x = no-op
      for (const f of TRES) expect(await md5Vivo(c, f.sig)).toBe(f.antes);
      const privDepois: unknown[] = [];
      for (const f of TRES) privDepois.push((await c.query(PRIV, [f.sig])).rows[0]);
      expect(privDepois, "a ACL das 3 não mudou na volta").toEqual(privAntes);
      await aplica(c, OBRIG_5B_MIG); // e a ida de novo
      for (const f of TRES) expect(await md5Vivo(c, f.sig)).toBe(f.depois);
    });
  });
  it("rebase_dos_precos_igual_nas_2_funcoes_e_so_com_chaves_do_catalogo", async () => {
    await withTx(async (c) => {
      await garante(c);
      // m-1: o bloco do rebase mora em DUAS funções. Uma correção feita numa só deixaria a trava aberta na outra (foi o caso do ddfe9b45): o texto vivo tem de ser igual, e toda chave que ele cita tem de ser unidade do catálogo
      const bloco = async (sig: string): Promise<string> => {
        const s = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [sig])).s;
        expect((s.match(/-- \[obrig 5B rebase\]/g) ?? []).length, `${sig}: o início do bloco aparece uma vez`).toBe(1);
        expect((s.match(/-- \[obrig 5B rebase fim\]/g) ?? []).length, `${sig}: o fim do bloco aparece uma vez`).toBe(1);
        const m = s.match(/-- \[obrig 5B rebase\][\s\S]*?-- \[obrig 5B rebase fim\]/);
        expect(m, `${sig}: o bloco do rebase está no texto vivo`).not.toBeNull();
        return m![0];
      };
      const doProduto = await bloco(OBRIG_5B.importar_produto_linha.sig);
      const daIntegracao = await bloco(OBRIG_5B.integracao_salvar.sig);
      expect(doProduto.length, "o bloco não é vazio").toBeGreaterThan(800);
      expect(daIntegracao, "o bloco é IGUAL, byte a byte, nas duas funções").toBe(doProduto);
      const citadas = [...new Set([...doProduto.matchAll(/'(p[ai]:[a-z0-9_]+)'/g)].map((x) => x[1]))].sort();
      const unidades = (await c.query("SELECT k FROM jsonb_object_keys(public._obrig_unidades()) AS k")).rows.map((r) => r.k as string);
      for (const k of citadas) expect(unidades, `${k}: toda chave citada existe como unidade do catálogo (se o catálogo mudar, isto fica vermelho)`).toContain(k);
      const doPadrao = unidades.filter((k) => /^p[ai]:(preco_(varejo|atacado)_fixo|markup_(varejo|atacado))$/.test(k)).sort();
      expect(citadas, "o bloco cita TODAS as unidades de preço fixo e de markup do comprado, e só elas").toEqual(doPadrao);
      expect(citadas).toHaveLength(8);
    });
  });
  it("guarda_recusa_texto_estranho_e_nada_muda", async () => {
    await withTx(async (c) => {
      await sem5B(c);
      for (const f of TRES) {
        await c.query("SAVEPOINT g");
        // `ALTER FUNCTION ... SET` muda o texto do `pg_get_functiondef`: o md5 deixa de ser o do antes
        await c.query(`ALTER FUNCTION ${f.sig} SET statement_timeout = '77s'`);
        await expect(aplica(c, OBRIG_5B_MIG), `${f.sig}: texto estranho`).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/^obrig9975_fn: / ) });
        await c.query("ROLLBACK TO SAVEPOINT g");
        await c.query("RELEASE SAVEPOINT g");
        expect(await md5Vivo(c, f.sig), `${f.sig}: nada mudou`).toBe(f.antes);
      }
    });
  });
});

// ───────────────────────────────────────── 7) duas pessoas: 2 conexões, COMMIT real ─────────────────────────────────────────
describe.skipIf(!RODA)("obrig 5B — fura_duas_pessoas (2 conexões, COMMIT real, cópia local)", () => {
  it("Importar × salvar_produto_acabado (as duas ordens), Importar × Sheet e Integração × Integração (ordens invertidas): esperam e seguem, sem impasse (40P01)", async (ctx) => {
    const d = destinoDaCorrida();
    if (!d.ok) ctx.skip();
    const adm = await conecta();
    // pronto = a 997500 viva DE VERDADE na cópia, no texto dela OU no da 999720 (Deploy E parte d: por cima do `importar_produto_linha`; a cópia local fica com a 720 aplicada)
    const pronto = (await adm.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) = ANY ($2::text[]) AS ok", [OBRIG_5B.importar_produto_linha.sig, [OBRIG_5B.importar_produto_linha.depois, MD5_720_DEPOIS[OBRIG_5B.importar_produto_linha.sig]]])).rows[0].ok as boolean;
    if (!pronto) {
      await adm.end();
      ctx.skip(); // a migration não está aplicada DE VERDADE na cópia: só quem aplica é o executor, fora do teste
    }
    const marca = `T5BCORRIDA ${Date.now().toString(36)}`;
    const u1 = randomUUID();
    const u2 = randomUUID();
    const cards: string[] = [];
    const produtos: string[] = [];
    const grupos: string[] = [];
    const cats: string[] = [];
    let c1: Client | null = null;
    let c2: Client | null = null;
    const COLS = "status_kanban, revenda_kanban_colunas, kanban_automatico, kanban_requisitos, obrig_colunas, obrig_exige_envio, modules";
    const cfgAntes = (await adm.query(`SELECT ${COLS} FROM public.tenant_config WHERE tenant_id = $1`, [T])).rows[0];
    const permAntes = (await adm.query("SELECT campos FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T])).rows[0] ?? null;
    const guc = (on: boolean) => adm.query("SELECT set_config('app.kanban_chave', $1, false), set_config('app.kanban_sistema', $2, false)", [on ? "rpc" : "", on ? "teste" : ""]);
    const SQL_IMP_P = "SELECT public.importar_produto_linha($1::jsonb, '[]'::jsonb, 'revenda', $2::uuid, false) AS r";
    const SQL_IMP_M = "SELECT public.importar_modelo_linha($1::jsonb, '[]'::jsonb, $2::uuid, false) AS r";
    const SQL_PROD = "SELECT public.salvar_produto_acabado($1::uuid, $2::jsonb, '[]'::jsonb) AS r";
    const SQL_SHEET = "SELECT public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL) AS r";
    const SQL_INT = "SELECT public.integracao_salvar($1::jsonb, NULL) AS r";
    const rev = async (id: string): Promise<number> => Number((await adm.query("SELECT rev FROM public.modelos WHERE id = $1", [id])).rows[0].rev);
    const sem40P01 = (r: { ok: boolean; code?: string; msg?: string }, quem: string) => expect(r.ok ? "ok" : `${r.code} ${r.msg}`, `${quem}: sem impasse`).not.toMatch(/^40P01/);
    try {
      // --- a cena (tudo COMMITADO e marcado) ---
      for (const u of [u1, u2]) {
        await adm.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [u, `${u}@t5bcorrida.teste`]);
        await adm.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')", [u, T, `${u}@t5bcorrida.teste`, `${marca} ${u.slice(0, 4)}`]);
        for (const pg of ["criacao_planejamento", "criacao_desenvolvimento", "criacao_produto_acabado", "importar"]) {
          await adm.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [u, T, pg]);
        }
        // a linha `integracao*` só grava com o JWT do super admin (gatilho)
        await adm.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: U_SUPER, role: "authenticated" })]);
        await adm.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'integracao', true, true)", [u, T]);
        await adm.query("SELECT set_config('request.jwt.claims', '', false)");
      }
      await guc(true);
      await adm.query(
        `UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = '[]'::jsonb, kanban_automatico = false, kanban_requisitos = '{}'::jsonb,
                obrig_colunas = $3::jsonb, obrig_exige_envio = true,
                modules = coalesce(modules, '{}'::jsonb) || '{"criacao": true, "produto_acabado": true}'::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify(FLUXO5.map((k) => ({ key: k, label: k.toUpperCase() }))), JSON.stringify({ proprio: { ncm_preenchido: sc }, comprado: { ncm_preenchido: sc } })],
      );
      await guc(false);
      await adm.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
      await adm.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, ["ncm_preenchido"]]);
      expect((await adm.query("SELECT public._obrig_ativo($1) AS a", [T])).rows[0].a, "a regra ficou ligada").toBe(true);
      const grupo = (await adm.query("INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, `${marca} grupo`])).rows[0].id as string;
      grupos.push(grupo);
      const cat = (await adm.query("INSERT INTO public.categorias_produto (tenant_id, nome, grupo_id) VALUES ($1, $2, $3) RETURNING id", [T, `${marca} categoria`, grupo])).rows[0].id as string;
      cats.push(cat);
      const novoCard = async (nome: string, origem: "interno" | "revenda"): Promise<string> => {
        const id = (
          await adm.query(
            `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento, ncm) VALUES ($1, $2, $3, true, $4, $5) RETURNING id`,
            [T, `${marca} ${nome}`, origem, sc, NCM],
          )
        ).rows[0].id as string;
        cards.push(id);
        return id;
      };
      const cardP = await novoCard("revenda", "revenda");
      const prod = (await adm.query("INSERT INTO public.produtos_acabados (tenant_id, modelo_id, nome, grupo_id, categoria_id) VALUES ($1, $2, $3, $4, $5) RETURNING id", [T, cardP, `${marca} produto`, grupo, cat])).rows[0].id as string;
      produtos.push(prod);
      const cardX = await novoCard("X", "interno");
      const cardY = await novoCard("Y", "interno");
      c1 = await conecta();
      c2 = await conecta();
      await c1.query("SET statement_timeout = '30s'");
      await c2.query("SET statement_timeout = '30s'");
      await entra(c1, u1);
      await entra(c2, u2);
      const pid1 = await pidDe(c1);
      const pid2 = await pidDe(c2);
      const cabProd = (extra: Record<string, unknown>) => JSON.stringify({ nome: `${marca} produto`, grupo_id: grupo, categoria_id: cat, ...extra });

      // --- S1a: o Importar (pessoa 1) está no meio da transação no produto; o Salvar do produto (pessoa 2) ESPERA; o Importar commita; o Salvar segue ---
      await c1.query("BEGIN");
      const i1 = await dispara(c1, SQL_IMP_P, [cabProd({ descricao_produto: "importado 1" }), prod]);
      expect(i1.ok, `o Importar passa: ${i1.ok ? "ok" : `${(i1 as any).code} ${(i1 as any).msg}`}`).toBe(true);
      await c2.query("BEGIN");
      const s1 = dispara(c2, SQL_PROD, [prod, JSON.stringify({ nome: `${marca} produto`, grupo_id: grupo, categoria_id: cat })]);
      expect(await esperaBloqueio(adm, pid2), "S1a: o Salvar do produto espera o Importar").toBe(true);
      await c1.query("COMMIT");
      const r1 = await s1;
      expect(r1.ok, `S1a: o Salvar segue depois do Importar: ${r1.ok ? "ok" : `${(r1 as any).code} ${(r1 as any).msg}`}`).toBe(true);
      await c2.query("COMMIT");

      // --- S1b: o Salvar do produto (pessoa 2) está no meio; o Importar (pessoa 1) ESPERA no PRODUTO (D3: produto -> card); o Salvar commita; o Importar segue ---
      await c2.query("BEGIN");
      const p2 = await dispara(c2, SQL_PROD, [prod, JSON.stringify({ nome: `${marca} produto`, grupo_id: grupo, categoria_id: cat })]);
      expect(p2.ok, `o Salvar passa: ${p2.ok ? "ok" : `${(p2 as any).code} ${(p2 as any).msg}`}`).toBe(true);
      await c1.query("BEGIN");
      const s2 = dispara(c1, SQL_IMP_P, [cabProd({ descricao_produto: "importado 2" }), prod]);
      expect(await esperaBloqueio(adm, pid1), "S1b: o Importar espera o Salvar do produto").toBe(true);
      await c2.query("COMMIT");
      const r2 = await s2;
      expect(r2.ok, `S1b: o Importar segue depois do Salvar, sem impasse: ${r2.ok ? "ok" : `${(r2 as any).code} ${(r2 as any).msg}`}`).toBe(true);
      await c1.query("COMMIT");

      // --- S2: o Importar do modelo (pessoa 1) está no meio no card X; o Sheet (pessoa 2) salva X e ESPERA; o Importar commita; o Sheet segue (revisão velha: conflito P0409, ou salva) ---
      const revX = await rev(cardX);
      await c1.query("BEGIN");
      const i3 = await dispara(c1, SQL_IMP_M, [JSON.stringify({ nome: "x", semana: "S5B" }), cardX]);
      expect(i3.ok, `o Importar do modelo passa: ${i3.ok ? "ok" : `${(i3 as any).code} ${(i3 as any).msg}`}`).toBe(true);
      await c2.query("BEGIN");
      const s3 = dispara(c2, SQL_SHEET, [cardX, JSON.stringify({ nome: `${marca} X sheet` }), revX]);
      expect(await esperaBloqueio(adm, pid2), "S2: o Sheet espera o Importar").toBe(true);
      await c1.query("COMMIT");
      const r3 = await s3;
      sem40P01(r3, "S2");
      expect(r3.ok || (r3 as any).code === "P0409", `S2: o Sheet segue (ok ou conflito de versão): ${r3.ok ? "ok" : `${(r3 as any).code} ${(r3 as any).msg}`}`).toBe(true);
      await c2.query("ROLLBACK");

      // --- S3: duas chamadas da Integração com os MESMOS 2 cards em ordens invertidas: a mesma ordem de trava (id) => uma espera a outra, nunca impasse ---
      const itens = async (ordem: string[], peso: number) => JSON.stringify(await Promise.all(ordem.map(async (id) => ({ modelo_id: id, rev: await rev(id), campos: { peso_kg: peso } }))));
      await c1.query("BEGIN");
      const g1 = await dispara(c1, SQL_INT, [await itens([cardX, cardY], 0.31)]);
      expect(g1.ok, `a Integração 1 passa: ${g1.ok ? "ok" : `${(g1 as any).code} ${(g1 as any).msg}`}`).toBe(true);
      await c2.query("BEGIN");
      const g2 = dispara(c2, SQL_INT, [await itens([cardY, cardX], 0.32)]);
      expect(await esperaBloqueio(adm, pid2), "S3: a Integração 2 espera a 1").toBe(true);
      await c1.query("COMMIT");
      const r4 = await g2;
      sem40P01(r4, "S3");
      expect(r4.ok || (r4 as any).code === "P0409", `S3: a 2ª segue (ok ou conflito de versão, nunca impasse): ${r4.ok ? "ok" : `${(r4 as any).code} ${(r4 as any).msg}`}`).toBe(true);
      await c2.query("ROLLBACK");
    } finally {
      const falhas: string[] = [];
      for (const c of [c1, c2]) {
        if (!c) continue;
        await c.query("ROLLBACK").catch(() => {});
        await c.end().catch(() => {});
      }
      const passo = async (nome: string, sql: string, p: unknown[] = []) => adm.query(sql, p as any[]).catch((e: Error) => falhas.push(`${nome}: ${e.message}`));
      await adm.query("SELECT set_config('request.jwt.claims', '', false)").catch(() => {});
      await passo("integracao_log", "DELETE FROM public.integracao_log WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("produtos", "DELETE FROM public.produtos_acabados WHERE id = ANY($1::uuid[])", [produtos]);
      await passo("cards", "DELETE FROM public.modelos WHERE id = ANY($1::uuid[])", [cards]);
      await passo("filas custo", "DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("filas kanban", "DELETE FROM public.kanban_recalculo_fila WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("categorias", "DELETE FROM public.categorias_produto WHERE id = ANY($1::uuid[])", [cats]);
      await passo("grupos", "DELETE FROM public.grupos_produto WHERE id = ANY($1::uuid[])", [grupos]);
      await passo("permissoes", "DELETE FROM public.user_permissions WHERE user_id = ANY($1::uuid[])", [[u1, u2]]);
      await passo("users", "DELETE FROM public.users WHERE id = ANY($1::uuid[])", [[u1, u2]]);
      await passo("auth.users", "DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [[u1, u2]]);
      await guc(true).catch(() => {});
      await passo(
        "tenant_config",
        `UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = $3::jsonb, kanban_automatico = $4, kanban_requisitos = $5::jsonb, obrig_colunas = $6::jsonb, obrig_exige_envio = $7, modules = $8::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify(cfgAntes.status_kanban), JSON.stringify(cfgAntes.revenda_kanban_colunas), cfgAntes.kanban_automatico, JSON.stringify(cfgAntes.kanban_requisitos), JSON.stringify(cfgAntes.obrig_colunas), cfgAntes.obrig_exige_envio, JSON.stringify(cfgAntes.modules)],
      );
      await guc(false).catch(() => {});
      await passo("permitidos", "DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
      if (permAntes) await passo("permitidos (volta)", "INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, permAntes.campos]);
      await passo("auditoria", "DELETE FROM public.audit_log WHERE tenant_id = $1 AND (user_id = ANY($2::uuid[]) OR registro_id = ANY($3::uuid[]) OR coalesce(descricao, '') LIKE $4 OR dados::text LIKE $4)", [T, [u1, u2], [...cards, ...produtos, ...cats, ...grupos, u1, u2], `%${marca}%`]);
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
