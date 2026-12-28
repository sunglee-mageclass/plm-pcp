/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 3C (banco): M.O., BOM e equipe passam a conferir; nascem as 3 portas de criação.
 * Migration `supabase/migrations/20261231995700_obrig_portas_criacao.sql` + inversos `_down` / `_down_drop` em `supabase/rollback/`.
 * Redefine `salvar_modelo_servico_mo` (sempre confere), `salvar_modelo_bom`, `salvar_colaboradores_iniciais` e `salvar_insumos_iniciais` (o passo de criação só passa COM o marcador de criação válido) e cria
 * `salvar_modelo_servico_mo_inicial`, `salvar_grade_revenda_inicial` e `salvar_card_planejamento_inicial` (a porta do Duplicar, de uso único): só o card RECÉM-CRIADO por quem chama passa sem conferir.
 * Rodada de correção 1 (achado I-1, decisão do dono: "nada salva com obrigatório vazio, sem exceção"): o marcador de criação (`modelos.obrig_criacao_ate/por`) é escrito SÓ pelo servidor (gatilhos no INSERT e no UPDATE).
 * Plano: `docs/superpowers/plans/2026-12-24-campos-obrigatorios.md` (Task 3C e seção 7.3, C13 e C14). O conferente e a trava do núcleo são da Task 3; produtos e grade, da 3B.
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local. As RPCs rodam como `authenticated`, com JWT de um usuário COMUM da Loja Teste (ou do super admin, onde o caso é o C14).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, um, ehBancoLocal } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import {
  OBRIG_FILA, T, U_COMUM, U_SUPER, bom, criarCadastros, criarCard as criarCardBase, criarCardComprado as criarCompradoBase, criarServico, darVerCustos, dropObrigSePreciso, entraComo, esperaRecusa, ligaModulosComprados, ligarProdutoAoCard,
  obrigViva, portaDuplicar, prepararLoja, salvarBom, salvarEquipe, salvarGradeRevendaInicial, salvarInsumosIniciais, salvarMo, salvarMoInicial, salvarNucleo, vencerMarcador, type Cadastros,
} from "./obrig-helpers";
import { OBRIG_5700_MD5, md5OuSucessorS3c, s3cViva, voltaObrig5700SePreciso } from "./seg-s3c-helpers";
import { S3C_MD5 } from "./seg-s3c-dados";
import { desfazE2SePreciso } from "./e2-grade-helpers";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG_995 = "supabase/migrations/20261231995000_obrig_trava_rpcs.sql";
const MIG_5500 = "supabase/migrations/20261231995500_obrig_trava_pa_pi.sql";
const MIG = "supabase/migrations/20261231995700_obrig_portas_criacao.sql";
const DOWN = "supabase/rollback/20261231995700_obrig_portas_criacao_down.sql";
const DROP = "supabase/rollback/20261231995700_obrig_portas_criacao_down_drop.sql";
const RODA = hasDb && ehBancoLocal();
const E5500 = OBRIG_FILA.find((e) => e.id === "995500")!;
const E5700 = OBRIG_FILA.find((e) => e.id === "995700")!;
const ler = (rel: string): string => readFileSync(ROOT + rel, "utf8");

const SIG_MO = "public.salvar_modelo_servico_mo(uuid,jsonb)";
const SIG_BOM = "public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)";
const SIG_EQUIPE = "public.salvar_colaboradores_iniciais(uuid,jsonb)";
const SIG_MO_INI = "public.salvar_modelo_servico_mo_inicial(uuid,jsonb)";
const SIG_GRADE_INI = "public.salvar_grade_revenda_inicial(uuid,jsonb,integer)";
const SIG_CARD_INI = "public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)";
const SIG_INSUMOS = "public.salvar_insumos_iniciais(uuid,jsonb)";
const SIG_TRG = "public.fn_modelo_obrig_criacao()";
/** os 4 wrappers que o navegador chama e que a 995700 redefine */
const QUATRO = [SIG_MO, SIG_BOM, SIG_EQUIPE, SIG_INSUMOS] as const;
const PORTAS = [SIG_MO_INI, SIG_GRADE_INI, SIG_CARD_INI] as const;
/** md5 de ANTES (o texto vivo antes da 995700: S3c para as duas primeiras, 20261203110000 para a equipe, 20261231410000 para os insumos) */
const ANTES: Record<string, string> = {
  [SIG_MO]: "3afb7fd75fdf4c8e12751d804b2861b1", [SIG_BOM]: "42d05bcf0f41a517ab73c7beb37d5c99", [SIG_EQUIPE]: "b4c4971b9e0090994641704b34316b6c", [SIG_INSUMOS]: "fc4bfee5ccb47165b5d88116a6458c66",
};
/** md5 do texto NEUTRO da função dos gatilhos (o que o `_down` deixa): do cabeçalho da ida */
const NEUTRO_TRG = (): string => /NEUTRO \(texto do _down[^)]*\) ([0-9a-f]{32})/.exec(readFileSync(ROOT + MIG, "utf8"))![1];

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
const neutra = async (c: Client): Promise<boolean> => (await um<{ n: boolean }>(c, "SELECT pg_get_functiondef(to_regprocedure('public._obrig_antes(uuid[])')) !~ 'obrig_criacao' AS n")).n;
/** Garante a 995000, a 995500 e a 995700 vivas NESTA txn (as migrations são idempotentes e se exigem em ordem). */
async function garante(c: Client): Promise<void> {
  if (!(await existe(c, "public._obrig_antes(uuid[])")) || (await neutra(c))) await aplica(c, MIG_995);
  if (!(await obrigViva(c, E5500))) await aplica(c, MIG_5500);
  if (!(await obrigViva(c, E5700)) || (await md5Vivo(c, SIG_MO)) === ANTES[SIG_MO]) await aplica(c, MIG);
}
/** Desfaz SÓ a 996000 (Task 4) NESTA txn: o `_down_drop` da 995700 recusa enquanto o conferente dela citar o marcador de criação (LIFO). */
const sem9960 = (c: Client): Promise<void> => dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "996000" || e.id === "997000" || e.id === "997500" || e.id === "998000" || e.id === "998500" || e.id === "998600" || e.id === "998700"));
/** Desfaz a 995700 (o `_down` e o `_down_drop` dela) NESTA txn; a 996000 (Task 4) fica por cima e sai ANTES (o conferente dela cita o marcador de criação da 995700). */
const sem5700 = (c: Client): Promise<void> => dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "995700" || e.id === "996000" || e.id === "997000" || e.id === "997500" || e.id === "998000" || e.id === "998500" || e.id === "998600" || e.id === "998700"));

/** Card criado pelo usuário COMUM (quem chama as RPCs nos testes): o gatilho do servidor grava nele o marcador de criação DELE (10 minutos). O super admin usa `criarCardBase` (padrão U_SUPER). */
const criarCard = (c: Client, o: Omit<NonNullable<Parameters<typeof criarCardBase>[1]>, "autor"> = {}) => criarCardBase(c, { ...o, autor: U_COMUM });
const criarCardComprado = (c: Client, origem: Parameters<typeof criarCompradoBase>[1], campos: Record<string, unknown> = {}) => criarCompradoBase(c, origem, campos, U_COMUM);
const NCM1 = "61044300";

const NCM_LOJA = { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: "em_modelagem" }, colunasComprado: { ncm_preenchido: "em_modelagem" } };
/** Loja com o NCM exigido a partir de `em_modelagem` (próprio e comprado), módulos de produto ligados e o usuário comum vendo custos. */
async function prepara(c: Client, o: Parameters<typeof prepararLoja>[1] = NCM_LOJA): Promise<void> {
  await garante(c);
  await ligaModulosComprados(c);
  await prepararLoja(c, o);
  await darVerCustos(c);
}
const SEM_REGRA = { permitidos: [], colunas: {} };
const n = async (c: Client, tabela: string, id: string): Promise<number> => Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.${tabela} WHERE modelo_id = $1`, [id])).n);
const guc = async (c: Client): Promise<string | null> => (await um<{ v: string | null }>(c, "SELECT current_setting('app.obrig_criacao', true) AS v")).v;
/** Recusa do banco: código e mensagem EXATOS (as recusas novas são só o token, sem texto depois). */
const recusa = (p: Promise<unknown>, message: string, code = "P0001") => expect(p).rejects.toMatchObject({ code, message });
const AV = (cad: Cadastros, consumo = 2) => ({ aviamento_id: cad.avi1, numero: 1, consumo, loss_percent: 0, custo_previsto: 0 });
const GR = (p = 5) => ({ variante_numero: 1, grades: { P: p }, grade_total: p });
const TEC = (cad: Cadastros) => ({ artigo_id: cad.art1, numero: 1, tipo: "tecido", consumo: 1.2, loss_percent: 5, custo_previsto: 12.5, variantes: [cad.v1a, cad.v1b] });
const GRADE_UN = [{ variante_numero: 1, grades: { UN: 5 }, grade_total: 5 }];
const INSUMO = (cad: Cadastros) => ({ etiqueta_id: cad.etq, cor_id: null, numero: 1, consumo: 3, loss_percent: 0 });
const EQUIPE = (cad: Cadastros) => [{ colaborador_id: cad.colab, tipo: "modelista", data: null }];
/** BOM completo, como o Duplicar manda: tecido (com variantes), aviamento e grade. */
const BOM_COMPLETO = (cad: Cadastros) => bom({ tecidos: [TEC(cad)], aviamentos: [AV(cad)], grades: [GR()] });
const MO = (serv: string, valor = 10) => [{ categoria_terceirizado_id: serv, valor, observacoes: null }];
const semBom = async (c: Client, id: string): Promise<void> => {
  expect(await n(c, "modelo_tecidos", id)).toBe(0);
  expect(await n(c, "modelo_aviamentos", id)).toBe(0);
  expect(await n(c, "modelo_grades", id)).toBe(0);
};
async function criaCardOutraLoja(c: Client, origem: "interno" | "revenda" = "revenda"): Promise<string> {
  await entraComo(c, U_SUPER);
  const outra = (await um<{ id: string }>(c, "SELECT id FROM public.tenants WHERE id <> $1 ORDER BY id LIMIT 1", [T])).id;
  return (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'ITEST OBR outra loja', $2) RETURNING id", [outra, origem])).id;
}

// ───────────────────────── 1) M.O. ─────────────────────────
describe.skipIf(!RODA)("obrig-portas — M.O. (salvar_modelo_servico_mo confere sempre)", () => {
  it("mo_outra_mudanca_recusa: card PA numa coluna exigida, NCM exigido vazio; mudar a M.O. (que não é exigível no comprado) recusa com ncm_preenchido e nada grava", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCardComprado(c, "revenda");
      const serv = await criarServico(c);
      await esperaRecusa(salvarMo(c, card, MO(serv)), card, ["ncm_preenchido"]);
      expect(await n(c, "modelo_servico_mo", card)).toBe(0);
    });
  });

  it("mo_exigida_salva: card interno, M.O. exigida (e o NCM também) vazia; gravar a 1ª linha com valor passa, porque a M.O. é o que se pediu", async () => {
    await withTx(async (c) => {
      await prepara(c, { permitidos: ["servico_mo_preenchido", "ncm_preenchido"], colunas: { servico_mo_preenchido: "em_modelagem", ncm_preenchido: "em_modelagem" } });
      const card = await criarCard(c);
      const serv = await criarServico(c);
      await salvarMo(c, card, MO(serv, 25));
      expect(await n(c, "modelo_servico_mo", card)).toBe(1);
    });
  });

  it("mo_sem_config_salva: loja sem a regra ligada grava a M.O. do que for", async () => {
    await withTx(async (c) => {
      await prepara(c, SEM_REGRA);
      const card = await criarCard(c);
      const serv = await criarServico(c);
      await salvarMo(c, card, MO(serv));
      expect(await n(c, "modelo_servico_mo", card)).toBe(1);
    });
  });

  it("mo_card_interno_outra_mudanca_recusa: card interno, NCM exigido vazio e M.O. não exigida; mudar a M.O. recusa (a ordem das travas está no teste do texto)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCard(c);
      const serv = await criarServico(c);
      await esperaRecusa(salvarMo(c, card, MO(serv)), card, ["ncm_preenchido"]);
      expect(await n(c, "modelo_servico_mo", card)).toBe(0);
    });
  });
});

// ───────────────────────── 2) BOM e equipe: card com linhas = edição (trava); sem linhas = criação (passa) ─────────────────────────
describe.skipIf(!RODA)("obrig-portas — BOM e equipe", () => {
  it("bom_com_linhas_trava: card com BOM, NCM exigido vazio, Aviamento não exigido; mudar o consumo recusa com ncm_preenchido e o consumo fica", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCard(c);
      const cad = await criarCadastros(c);
      await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto) VALUES ($1, $2, 1, 2, 0, 0)", [card, cad.avi1]);
      await esperaRecusa(salvarBom(c, card, { aviamentos: [AV(cad, 3)] }), card, ["ncm_preenchido"]);
      expect(Number((await um<{ v: string }>(c, "SELECT consumo AS v FROM public.modelo_aviamentos WHERE modelo_id = $1", [card])).v)).toBe(2);
    });
  });

  it("bom_so_grade_trava: card cujo BOM só tem linha na grade (nenhum tecido, nenhum aviamento) também é edição: a trava vale nas 3 tabelas", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCard(c);
      await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{\"P\": 5}'::jsonb, 5)", [card]);
      await esperaRecusa(salvarBom(c, card, { grades: [GR(9)] }), card, ["ncm_preenchido"]);
      expect(Number((await um<{ v: string }>(c, "SELECT grade_total AS v FROM public.modelo_grades WHERE modelo_id = $1", [card])).v)).toBe(5);
    });
  });

  it("bom_sem_linhas_passa: card ainda sem nenhuma linha (passo de criação) grava o BOM com o NCM exigido vazio; o seguinte, já com linhas, recusa", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCard(c);
      const cad = await criarCadastros(c);
      await salvarBom(c, card, { aviamentos: [AV(cad)] });
      expect(await n(c, "modelo_aviamentos", card)).toBe(1);
      await esperaRecusa(salvarBom(c, card, { aviamentos: [AV(cad, 7)] }), card, ["ncm_preenchido"]);
    });
  });

  it("equipe_com_linhas_trava: card com equipe, NCM exigido vazio; mudar a equipe recusa com ncm_preenchido", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCard(c);
      const cad = await criarCadastros(c);
      await entraComo(c, U_SUPER);
      await c.query("INSERT INTO public.modelo_colaboradores (tenant_id, modelo_id, colaborador_id, tipo, ordem) VALUES ($1, $2, $3, 'modelista', 0)", [T, card, cad.colab]);
      await esperaRecusa(salvarEquipe(c, card, [{ colaborador_id: cad.colab, tipo: "piloteiro", data: null }]), card, ["ncm_preenchido"]);
      expect((await um<{ t: string }>(c, "SELECT tipo AS t FROM public.modelo_colaboradores WHERE modelo_id = $1", [card])).t).toBe("modelista");
    });
  });

  it("equipe_sem_linhas_passa: card sem equipe (passo de criação) grava a equipe com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCard(c);
      const cad = await criarCadastros(c);
      await salvarEquipe(c, card, EQUIPE(cad));
      expect(await n(c, "modelo_colaboradores", card)).toBe(1);
    });
  });

  it("super_admin_nao_passa_por_cima (C14): o super admin que edita o BOM, a equipe e a M.O. de card com linhas e NCM exigido vazio é recusado como qualquer um", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCard(c);
      const cad = await criarCadastros(c);
      const serv = await criarServico(c);
      await entraComo(c, U_SUPER);
      await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto) VALUES ($1, $2, 1, 2, 0, 0)", [card, cad.avi1]);
      await c.query("INSERT INTO public.modelo_colaboradores (tenant_id, modelo_id, colaborador_id, tipo, ordem) VALUES ($1, $2, $3, 'modelista', 0)", [T, card, cad.colab]);
      await entraComo(c, null);
      await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]); // o super admin atua na loja do card (como a `comoUsuario` do harness)
      await esperaRecusa(salvarBom(c, card, { aviamentos: [AV(cad, 3)] }, "super"), card, ["ncm_preenchido"]);
      await esperaRecusa(salvarEquipe(c, card, [{ colaborador_id: cad.colab, tipo: "piloteiro", data: null }], "super"), card, ["ncm_preenchido"]);
      await esperaRecusa(salvarMo(c, card, MO(serv), "super"), card, ["ncm_preenchido"]);
    });
  });
});

// ───────────────────────── 3) criação em coluna exigida ─────────────────────────
describe.skipIf(!RODA)("obrig-portas — criação em coluna exigida (C13: criar card não passa pela trava)", () => {
  it("criacao_em_coluna_exigida: card interno e card comprado inseridos JÁ numa coluna exigida, NCM vazio: o INSERT e os passos de criação gravam; o 1º Salvar do núcleo mudando o nome é recusado", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      const serv = await criarServico(c);
      // interno: BOM, equipe, insumos e M.O.
      const interno = await criarCard(c);
      await salvarBom(c, interno, { aviamentos: [AV(cad)], grades: [GR()] });
      await salvarEquipe(c, interno, EQUIPE(cad));
      expect(await salvarInsumosIniciais(c, interno, [{ etiqueta_id: cad.etq, consumo: 1 }])).toBe(1);
      await salvarMoInicial(c, interno, MO(serv));
      expect([await n(c, "modelo_aviamentos", interno), await n(c, "modelo_colaboradores", interno), await n(c, "modelo_etiquetas", interno), await n(c, "modelo_servico_mo", interno)]).toEqual([1, 1, 1, 1]);
      await esperaRecusa(salvarNucleo(c, interno, { header: { nome: "Outro nome" } }), interno, ["ncm_preenchido"]);
      // comprado (Produto Acabado): equipe, M.O. e grade. Como no app, a grade inicial roda ANTES de o produto existir (o produto nasce ligado ao card depois); a grade do card sobrevive à ligação
      const comprado = await criarCard(c, { origem: "revenda" });
      await salvarEquipe(c, comprado, EQUIPE(cad));
      await salvarMoInicial(c, comprado, MO(serv));
      await salvarGradeRevendaInicial(c, comprado, GRADE_UN);
      await ligarProdutoAoCard(c, "revenda", comprado);
      expect([await n(c, "modelo_colaboradores", comprado), await n(c, "modelo_servico_mo", comprado), await n(c, "modelo_grades", comprado)]).toEqual([1, 1, 1]);
      await esperaRecusa(salvarNucleo(c, comprado, { header: { nome: "Outro nome" } }), comprado, ["ncm_preenchido"]);
    });
  });

  it("mo_inicial_so_sem_mo: a 1ª M.O. do card grava sem conferir; a 2ª chamada recusa com mo_inicial_ja_existe e a M.O. fica como estava", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCard(c);
      const serv = await criarServico(c);
      await salvarMoInicial(c, card, MO(serv, 10));
      await recusa(salvarMoInicial(c, card, MO(serv, 99)), "mo_inicial_ja_existe");
      expect(Number((await um<{ v: string }>(c, "SELECT valor AS v FROM public.modelo_servico_mo WHERE modelo_id = $1", [card])).v)).toBe(10);
    });
  });

  it("mo_inicial_permissoes: sem ver custos o usuário comum recebe o mesmo 42501 do wrapper; módulo Criação desligado também", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, NCM_LOJA); // sem darVerCustos
      const card = await criarCard(c);
      const serv = await criarServico(c);
      await expect(salvarMoInicial(c, card, MO(serv))).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("mao_obra_sem_permissao") });
      await expect(salvarMo(c, card, MO(serv))).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("mao_obra_sem_permissao") });
      await darVerCustos(c);
      await entraComo(c, null);
      await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\": false}'::jsonb WHERE tenant_id = $1", [T]);
      await expect(salvarMoInicial(c, card, MO(serv))).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("grade_inicial_so_sem_grade: a 1ª grade da revenda grava sem conferir; a 2ª chamada recusa com grade_inicial_ja_existe; card interno não é de revenda", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCard(c, { origem: "revenda" }); // sem produto: a grade inicial roda antes de ele existir (como no app)
      await salvarGradeRevendaInicial(c, card, GRADE_UN);
      expect(await n(c, "modelo_grades", card)).toBe(1);
      await recusa(salvarGradeRevendaInicial(c, card, [{ variante_numero: 1, grades: { UN: 9 }, grade_total: 9 }]), "grade_inicial_ja_existe");
      expect(Number((await um<{ v: string }>(c, "SELECT grade_total AS v FROM public.modelo_grades WHERE modelo_id = $1", [card])).v)).toBe(5);
      const interno = await criarCard(c);
      await expect(salvarGradeRevendaInicial(c, interno, GRADE_UN)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("Revenda") });
    });
  });

  it("iniciais_outra_loja: as 3 portas recusam card de OUTRA loja com nao_encontrado: modelo (P0002) e nada grava", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      const serv = await criarServico(c);
      const outra = await criaCardOutraLoja(c);
      await recusa(salvarMoInicial(c, outra, MO(serv)), "nao_encontrado: modelo", "P0002");
      await recusa(salvarGradeRevendaInicial(c, outra, GRADE_UN), "nao_encontrado: modelo", "P0002");
      await recusa(portaDuplicar(c, outra, { bom: BOM_COMPLETO(cad) }), "nao_encontrado: modelo", "P0002");
      expect([await n(c, "modelo_servico_mo", outra), await n(c, "modelo_grades", outra), await n(c, "modelo_tecidos", outra)]).toEqual([0, 0, 0]);
    });
  });
});

// ───────────────────────── 4) a porta do Duplicar ─────────────────────────
describe.skipIf(!RODA)("obrig-portas — salvar_card_planejamento_inicial (porta do Duplicar, de uso único)", () => {
  it("duplicar_em_coluna_exigida_passa: card novo numa coluna exigida, NCM vazio, que já tem 1 insumo e 1 equipe; a porta com _header {} e o BOM completo grava; a 2ª chamada recusa; com _header não vazio recusa; a GUC fica vazia", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      const card = await criarCard(c);
      expect(await salvarInsumosIniciais(c, card, [{ etiqueta_id: cad.etq, consumo: 1 }])).toBe(1); // o insumo padrão que o card novo recebe antes
      await salvarEquipe(c, card, EQUIPE(cad));
      const r = await portaDuplicar(c, card, { header: {}, bom: BOM_COMPLETO(cad), etiquetas: [INSUMO(cad)] });
      expect(r).toMatchObject({ modelo_id: card });
      expect([await n(c, "modelo_tecidos", card), await n(c, "modelo_aviamentos", card), await n(c, "modelo_grades", card), await n(c, "modelo_etiquetas", card)]).toEqual([1, 1, 1, 1]);
      expect(await guc(c)).toBeFalsy(); // a GUC é de transação e a porta a limpa: nada vaza para o resto da txn
      await recusa(portaDuplicar(c, card, { header: {}, bom: BOM_COMPLETO(cad) }), "card_inicial_ja_existe");
      const novo = await criarCard(c);
      await recusa(portaDuplicar(c, novo, { header: { nome: "x" }, bom: BOM_COMPLETO(cad) }), "card_inicial_so_bom");
      await semBom(c, novo);
      // e a porta não é um atalho para o 1º Salvar: o núcleo seguinte recusa
      await esperaRecusa(salvarNucleo(c, card, { header: { nome: "Outro" } }), card, ["ncm_preenchido"]);
    });
  });

  it("porta_duplicar_recusa_outros_blocos (I-B): card sem BOM; _bom válido + (um de cada vez) _mo, _cad, _grade_revenda, _revisao, _colaboradores, _flags ou _header não vazio recusa com card_inicial_so_bom e NADA grava", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      const serv = await criarServico(c);
      const card = await criarCard(c);
      const extras: Record<string, BlocosExtra> = {
        mo: { mo: MO(serv) },
        cad: { cad: { tecidos: [], grades: [], aviamentos: [], etiquetas: [] } },
        grade_revenda: { gradeRevenda: GRADE_UN },
        revisao: { revisao: { grade: true } },
        colaboradores: { colaboradores: EQUIPE(cad) },
        flags: { flags: { qualquer: true } },
        header: { header: { nome: "x" } },
      };
      for (const [nome, extra] of Object.entries(extras)) {
        await recusa(portaDuplicar(c, card, { bom: BOM_COMPLETO(cad), etiquetas: [INSUMO(cad)], ...extra }), "card_inicial_so_bom");
        await semBom(c, card);
        expect([nome, await n(c, "modelo_etiquetas", card), await n(c, "modelo_servico_mo", card), await n(c, "modelo_colaboradores", card)]).toEqual([nome, 0, 0, 0]);
      }
      // o que a porta ACEITA: _header e _flags vazios (ou nulos) e os dois blocos
      await portaDuplicar(c, card, { header: {}, flags: {}, bom: BOM_COMPLETO(cad), etiquetas: [INSUMO(cad)] });
      expect(await n(c, "modelo_aviamentos", card)).toBe(1);
    });
  });

  it("porta_duplicar_exige_bom: _bom nulo com _etiquetas, _bom com as 3 listas vazias ou sem lista recusam com card_inicial_exige_bom; os insumos não foram gravados", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      const card = await criarCard(c);
      await recusa(portaDuplicar(c, card, { etiquetas: [INSUMO(cad)] }), "card_inicial_exige_bom");
      await recusa(portaDuplicar(c, card, { bom: bom(), etiquetas: [INSUMO(cad)] }), "card_inicial_exige_bom");
      await recusa(portaDuplicar(c, card, { bom: { tecidos: "x", aviamentos: null, grades: {} }, etiquetas: [INSUMO(cad)] }), "card_inicial_exige_bom");
      await recusa(portaDuplicar(c, card, { bom: [], etiquetas: [INSUMO(cad)] }), "card_inicial_exige_bom");
      expect(await n(c, "modelo_etiquetas", card)).toBe(0);
      await semBom(c, card);
    });
  });

  it("porta_duplicar_uso_unico: depois de uma chamada aceita, a 2ª recusa com card_inicial_ja_existe (por tecido, por aviamento ou por grade); o Salvar seguinte do núcleo é recusado pela trava", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      for (const [nome, b] of [["tecidos", bom({ tecidos: [TEC(cad)] })], ["aviamentos", bom({ aviamentos: [AV(cad)] })], ["grades", bom({ grades: [GR()] })]] as const) {
        const card = await criarCard(c);
        await portaDuplicar(c, card, { header: {}, bom: b });
        expect(await guc(c), nome).toBeFalsy();
        await recusa(portaDuplicar(c, card, { header: {}, bom: BOM_COMPLETO(cad), etiquetas: [] }), "card_inicial_ja_existe");
        await esperaRecusa(salvarNucleo(c, card, { header: { nome: `Depois ${nome}` } }), card, ["ncm_preenchido"]);
      }
      // card que JÁ tinha linha numa das 3 tabelas (inserida direto) também recusa
      for (const sql of [
        "INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto) VALUES ($1, $2, 1, 2, 0, 0)",
        "INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{\"P\": 5}'::jsonb, 5)",
      ]) {
        const card = await criarCard(c);
        await c.query(sql, sql.includes("aviamentos") ? [card, cad.avi1] : [card]);
        await recusa(portaDuplicar(c, card, { header: {}, bom: BOM_COMPLETO(cad) }), "card_inicial_ja_existe");
      }
    });
  });

  it("porta_duplicar_recusa_comprado: card de Produto Acabado e card de Importado recusam com card_inicial_so_fabricado (o Duplicar de comprado não passa por esta porta)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      for (const origem of ["revenda", "importado"] as const) {
        const card = await criarCardComprado(c, origem);
        await recusa(portaDuplicar(c, card, { header: {}, bom: BOM_COMPLETO(cad) }), "card_inicial_so_fabricado");
        await semBom(c, card);
      }
    });
  });

  it("porta_duplicar_permissao: sem a página do Planejamento nem do Desenvolvimento a porta dá o mesmo 42501 do núcleo (antes de qualquer leitura do card); com o módulo Criação desligado também", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      const card = await criarCard(c);
      await entraComo(c, null);
      await c.query("DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina IN ('criacao_planejamento', 'criacao_desenvolvimento')", ["0b17a000-0000-4000-8000-0000000000a3"]);
      await expect(portaDuplicar(c, card, { header: {}, bom: BOM_COMPLETO(cad) })).rejects.toMatchObject({ code: "42501" });
      await semBom(c, card);
    });
  });

  it("super_admin_porta: o super admin também passa pela porta (criar não passa pela trava) e depois leva a trava do núcleo (C14)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      const card = await criarCardBase(c); // criado pelo próprio super admin: o marcador é dele
      await portaDuplicar(c, card, { header: {}, bom: BOM_COMPLETO(cad) }, "super");
      expect(await n(c, "modelo_tecidos", card)).toBe(1);
      await esperaRecusa(salvarNucleo(c, card, { header: { nome: "Outro" }, como: "super" }), card, ["ncm_preenchido"]);
    });
  });
});
type BlocosExtra = Parameters<typeof portaDuplicar>[2];

// ───────────────────────── 4b) o marcador de criação (achado I-1): só o card RECÉM-CRIADO por quem chama passa sem conferir ─────────────────────────
describe.skipIf(!RODA)("obrig-portas — marcador de criação escrito só pelo servidor (I-1: nada salva com obrigatório vazio, sem exceção)", () => {
  const msgDe = async (p: Promise<unknown>): Promise<string> => {
    try {
      await p;
      return "ok";
    } catch (e: any) {
      return `${e.code} ${e.message}`;
    }
  };
  const marcador = async (c: Client, id: string) => (await um<{ a: Date | null; p: string | null; agora: Date }>(c, "SELECT obrig_criacao_ate AS a, obrig_criacao_por AS p, now() AS agora FROM public.modelos WHERE id = $1", [id]));

  it("porta_card_antigo_sem_marcador_confere: card cujo marcador venceu (card antigo), NCM exigido vazio: as 3 portas, o BOM e a equipe sem linhas e os insumos recusam com ncm_preenchido (a MESMA mensagem da RPC irmã) e nada grava", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      const serv = await criarServico(c);
      // M.O.: a porta recusa com a mesma mensagem da irmã
      const mo = await criarCard(c);
      await vencerMarcador(c, mo);
      await esperaRecusa(salvarMoInicial(c, mo, MO(serv)), mo, ["ncm_preenchido"]);
      expect(await msgDe(salvarMoInicial(c, mo, MO(serv)))).toBe(await msgDe(salvarMo(c, mo, MO(serv))));
      expect(await n(c, "modelo_servico_mo", mo)).toBe(0);
      // BOM sem linhas, equipe sem linhas e insumos
      const eq = await criarCard(c);
      await vencerMarcador(c, eq);
      await esperaRecusa(salvarBom(c, eq, { aviamentos: [AV(cad)] }), eq, ["ncm_preenchido"]);
      await esperaRecusa(salvarEquipe(c, eq, EQUIPE(cad)), eq, ["ncm_preenchido"]);
      await esperaRecusa(salvarInsumosIniciais(c, eq, [{ etiqueta_id: cad.etq, consumo: 1 }]), eq, ["ncm_preenchido"]);
      expect([await n(c, "modelo_aviamentos", eq), await n(c, "modelo_colaboradores", eq), await n(c, "modelo_etiquetas", eq)]).toEqual([0, 0, 0]);
      // grade da revenda (Produto Acabado)
      const pa = await criarCard(c, { origem: "revenda" }); // sem produto (a grade inicial roda antes de ele existir)
      await vencerMarcador(c, pa);
      await esperaRecusa(salvarGradeRevendaInicial(c, pa, GRADE_UN), pa, ["ncm_preenchido"]);
      expect(await n(c, "modelo_grades", pa)).toBe(0);
      // Duplicar: sem o marcador a GUC fica vazia e o Salvar do Sheet confere o card como qualquer outro
      const dup = await criarCard(c);
      await vencerMarcador(c, dup);
      await esperaRecusa(portaDuplicar(c, dup, { header: {}, bom: BOM_COMPLETO(cad) }), dup, ["ncm_preenchido"]);
      await semBom(c, dup);
      expect(await guc(c)).toBeFalsy();
    });
  });

  it("porta_card_antigo_sem_pendencia_grava: card cujo marcador venceu mas SEM obrigatório vazio (ou numa loja sem a regra) grava normalmente nas portas, no BOM, na equipe e nos insumos", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      const serv = await criarServico(c);
      const ok = await criarCard(c, { campos: { ncm: NCM1 } });
      await vencerMarcador(c, ok);
      await salvarMoInicial(c, ok, MO(serv));
      await salvarBom(c, ok, { aviamentos: [AV(cad)] });
      await salvarEquipe(c, ok, EQUIPE(cad));
      expect(await salvarInsumosIniciais(c, ok, [{ etiqueta_id: cad.etq, consumo: 1 }])).toBe(1);
      expect([await n(c, "modelo_servico_mo", ok), await n(c, "modelo_aviamentos", ok), await n(c, "modelo_colaboradores", ok), await n(c, "modelo_etiquetas", ok)]).toEqual([1, 1, 1, 1]);
      const dup = await criarCard(c, { campos: { ncm: NCM1 } });
      await vencerMarcador(c, dup);
      await portaDuplicar(c, dup, { header: {}, bom: BOM_COMPLETO(cad), etiquetas: [INSUMO(cad)] });
      expect([await n(c, "modelo_tecidos", dup), await n(c, "modelo_etiquetas", dup)]).toEqual([1, 1]);
      const pa = await criarCard(c, { origem: "revenda", campos: { ncm: NCM1 } }); // sem produto (a grade inicial roda antes de ele existir)
      await vencerMarcador(c, pa);
      await salvarGradeRevendaInicial(c, pa, GRADE_UN);
      expect(await n(c, "modelo_grades", pa)).toBe(1);
      // loja sem a regra: o card antigo com NCM vazio também grava (a conferência devolve vazio)
      await prepararLoja(c, SEM_REGRA);
      await darVerCustos(c);
      const livre = await criarCard(c);
      await vencerMarcador(c, livre);
      await salvarMoInicial(c, livre, MO(serv));
      await salvarBom(c, livre, { aviamentos: [AV(cad)] });
      expect([await n(c, "modelo_servico_mo", livre), await n(c, "modelo_aviamentos", livre)]).toEqual([1, 1]);
    });
  });

  it("porta_outro_autor_confere: o marcador é de QUEM criou: com o marcador válido mas outra pessoa chamando (usuário comum num card do super admin e o contrário) as portas, o BOM, a equipe e os insumos conferem e recusam", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      const serv = await criarServico(c);
      const doSuper = await criarCardBase(c); // marcador válido, mas de U_SUPER; quem chama é o usuário comum
      expect((await marcador(c, doSuper)).p).toBe(U_SUPER);
      await esperaRecusa(salvarMoInicial(c, doSuper, MO(serv)), doSuper, ["ncm_preenchido"]);
      await esperaRecusa(salvarBom(c, doSuper, { aviamentos: [AV(cad)] }), doSuper, ["ncm_preenchido"]);
      await esperaRecusa(salvarEquipe(c, doSuper, EQUIPE(cad)), doSuper, ["ncm_preenchido"]);
      await esperaRecusa(salvarInsumosIniciais(c, doSuper, [{ etiqueta_id: cad.etq, consumo: 1 }]), doSuper, ["ncm_preenchido"]);
      await esperaRecusa(portaDuplicar(c, doSuper, { header: {}, bom: BOM_COMPLETO(cad) }), doSuper, ["ncm_preenchido"]);
      expect([await n(c, "modelo_servico_mo", doSuper), await n(c, "modelo_aviamentos", doSuper), await n(c, "modelo_colaboradores", doSuper), await n(c, "modelo_etiquetas", doSuper), await n(c, "modelo_tecidos", doSuper)]).toEqual([0, 0, 0, 0, 0]);
      // o contrário: card do usuário comum, quem chama é o super admin (que atua na loja do card)
      const doComum = await criarCard(c);
      expect((await marcador(c, doComum)).p).toBe(U_COMUM);
      await esperaRecusa(portaDuplicar(c, doComum, { header: {}, bom: BOM_COMPLETO(cad) }, "super"), doComum, ["ncm_preenchido"]);
      await semBom(c, doComum);
    });
  });

  it("marcador_nao_forjavel: o navegador (authenticated) não escolhe o marcador no INSERT (vale o do servidor: agora + 10 min e quem chama), não muda o de um card no UPDATE e não cria um para card antigo; INSERT sem login deixa as 2 colunas NULL", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await entraComo(c, null);
      await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]); // o super admin insere na loja de teste
      const comoNavegador = async <R>(uid: string, sql: string, args: unknown[]): Promise<R[]> => {
        await entraComo(c, uid);
        await c.query("SET LOCAL ROLE authenticated");
        try {
          return (await c.query(sql, args)).rows as R[];
        } finally {
          await c.query("RESET ROLE");
        }
      };
      type Linha = { id: string; a: Date | null; p: string | null; agora: Date };
      // INSERT mandando um marcador forjado (data distante e outra pessoa): o gatilho ignora e escreve o dele
      const [novo] = await comoNavegador<Linha>(
        U_SUPER,
        "INSERT INTO public.modelos (tenant_id, nome, origem, obrig_criacao_ate, obrig_criacao_por) VALUES ($1, 'ITEST forja', 'interno', '2099-01-01T00:00:00Z', $2) RETURNING id, obrig_criacao_ate AS a, obrig_criacao_por AS p, now() AS agora",
        [T, U_COMUM],
      );
      expect(novo.p).toBe(U_SUPER);
      expect(Math.round((novo.a!.getTime() - novo.agora.getTime()) / 1000)).toBe(600);
      // UPDATE mandando outro marcador: o gatilho devolve o antigo
      const [dep] = await comoNavegador<Linha>(
        U_SUPER,
        "UPDATE public.modelos SET obrig_criacao_ate = '2099-01-01T00:00:00Z', obrig_criacao_por = $2, nome = 'ITEST forja 2' WHERE id = $1 RETURNING id, obrig_criacao_ate AS a, obrig_criacao_por AS p, now() AS agora",
        [novo.id, U_COMUM],
      );
      expect(dep).toBeDefined();
      expect([dep.p, dep.a!.getTime()]).toEqual([U_SUPER, novo.a!.getTime()]);
      // card ANTIGO (criado sem login: as 2 colunas NULL): o UPDATE do navegador não cria marcador, e a porta continua conferindo
      const antigo = await criarCardBase(c, { autor: null });
      expect((await marcador(c, antigo)).a).toBeNull();
      expect((await marcador(c, antigo)).p).toBeNull();
      const [depAntigo] = await comoNavegador<Linha>(
        U_SUPER,
        "UPDATE public.modelos SET obrig_criacao_ate = now() + interval '1 day', obrig_criacao_por = $2 WHERE id = $1 RETURNING id, obrig_criacao_ate AS a, obrig_criacao_por AS p, now() AS agora",
        [antigo, U_COMUM],
      );
      expect(depAntigo).toBeDefined();
      expect([depAntigo.a, depAntigo.p]).toEqual([null, null]);
      const serv = await criarServico(c);
      await esperaRecusa(salvarMoInicial(c, antigo, MO(serv)), antigo, ["ncm_preenchido"]);
    });
  });

  it("duplicar_card_existente_nao_troca_insumos: a porta do Duplicar num card ANTIGO (marcador vencido ou de outra pessoa) que já tem insumos e nenhum BOM, com obrigatório vazio, é recusada e os insumos de antes ficam", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cad = await criarCadastros(c);
      const consumo = async (id: string) => Number((await um<{ v: string }>(c, "SELECT consumo AS v FROM public.modelo_etiquetas WHERE modelo_id = $1", [id])).v);
      const novos = [{ ...INSUMO(cad), consumo: 7 }];
      // 1) marcador vencido
      const vencido = await criarCard(c);
      expect(await salvarInsumosIniciais(c, vencido, [{ etiqueta_id: cad.etq, consumo: 1 }])).toBe(1); // passo de criação: grava
      await vencerMarcador(c, vencido);
      await esperaRecusa(portaDuplicar(c, vencido, { header: {}, bom: BOM_COMPLETO(cad), etiquetas: novos }), vencido, ["ncm_preenchido"]);
      expect(await consumo(vencido)).toBe(1);
      await semBom(c, vencido);
      // 2) marcador válido de OUTRA pessoa (card do super admin, quem chama é o usuário comum)
      const doSuper = await criarCardBase(c);
      await c.query("INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, numero, consumo, loss_percent, custo_previsto) VALUES ($1, $2, $3, 1, 1, 0, 0)", [T, doSuper, cad.etq]);
      await esperaRecusa(portaDuplicar(c, doSuper, { header: {}, bom: BOM_COMPLETO(cad), etiquetas: novos }), doSuper, ["ncm_preenchido"]);
      expect(await consumo(doSuper)).toBe(1);
      await semBom(c, doSuper);
      expect(await guc(c)).toBeFalsy();
    });
  });
});

// ───────────────────────── 5) anti-drift e ordem das travas ─────────────────────────
describe.skipIf(!RODA)("obrig-portas — quem chama o conferente, quem escreve a GUC, ordem das travas", () => {
  it("lista_fechada_3c: as funções que chamam o conferente são as do núcleo, da 3B, a M.O., o BOM, a equipe, os insumos e (sem o marcador válido) 2 das portas; a porta do Duplicar NÃO o chama (quem confere é o Salvar do Sheet)", async () => {
    await withTx(async (c) => {
      await garante(c);
      const chamam = (await c.query("SELECT DISTINCT p.proname AS n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.prosrc ~ '_obrig_depois\\s*\\(' AND p.proname <> '_obrig_depois' ORDER BY 1")).rows.map((x: { n: string }) => x.n);
      expect(chamam).toEqual([
        "_editar_cards_em_massa_core", "importar_modelo_linha", "importar_produto_linha", "integracao_salvar", "salvar_card_planejamento", "salvar_colaboradores_iniciais", "salvar_grade_revenda", "salvar_grade_revenda_inicial", "salvar_insumos_iniciais", "salvar_modelo_bom", "salvar_modelo_servico_mo",
        "salvar_modelo_servico_mo_inicial", "salvar_produto_acabado", "salvar_produto_importado",
      ]);
      const duplicar = (await c.query("SELECT p.prosrc AS s FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'salvar_card_planejamento_inicial'")).rows;
      expect(duplicar.length).toBe(1);
      expect(duplicar[0].s).not.toMatch(/_obrig_(antes|depois)/);
    });
  });

  it("guc_so_na_porta: só salvar_card_planejamento_inicial escreve app.obrig_criacao (liga e limpa); só o conferente de antes a lê; o navegador não tem como chamar set_config", async () => {
    await withTx(async (c) => {
      await garante(c);
      const escrevem = (await c.query("SELECT p.proname AS n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~* 'set_config\\s*\\(\\s*''app\\.obrig_criacao''' ORDER BY 1")).rows.map((x: { n: string }) => x.n);
      expect(escrevem).toEqual(["salvar_card_planejamento_inicial"]);
      const leem = (await c.query("SELECT p.proname AS n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~ 'app\\.obrig_criacao' ORDER BY 1")).rows.map((x: { n: string }) => x.n);
      expect(leem).toEqual(["_obrig_antes", "salvar_card_planejamento_inicial"]);
      const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG_CARD_INI])).s;
      expect((src.match(/set_config\s*\(\s*'app\.obrig_criacao'/g) ?? []).length).toBe(2); // liga (id do card) e limpa (texto vazio)
      expect(src).toMatch(/set_config\s*\(\s*'app\.obrig_criacao'\s*,\s*''\s*,\s*true\s*\)/);
    });
  });

  it("kanban_sistema_vazio_3c: nenhuma função do banco chama as 3 portas nem os 4 wrappers (só o navegador, numa txn própria, onde app.kanban_sistema é vazia); a porta do Duplicar chama o núcleo e os 4 wrappers não tocam nessa GUC", async () => {
    await withTx(async (c) => {
      await garante(c);
      const chamadores = (
        await c.query(
          `SELECT p.oid::regprocedure::text AS f FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
              AND p.proname NOT IN ('salvar_modelo_servico_mo', 'salvar_modelo_bom', 'salvar_colaboradores_iniciais', 'salvar_insumos_iniciais', 'salvar_modelo_servico_mo_inicial', 'salvar_grade_revenda_inicial', 'salvar_card_planejamento_inicial')
              AND p.prosrc ~ '(^|[^_a-z])(salvar_modelo_servico_mo|salvar_modelo_bom|salvar_colaboradores_iniciais|salvar_insumos_iniciais|salvar_modelo_servico_mo_inicial|salvar_grade_revenda_inicial|salvar_card_planejamento_inicial)\\s*\\('
            ORDER BY 1`,
        )
      ).rows;
      expect(chamadores).toEqual([]);
      for (const sig of [...QUATRO, ...PORTAS]) {
        const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [sig])).s;
        expect(src, sig).not.toMatch(/kanban_sistema/);
      }
    });
  });

  it("ordem_das_travas_3c (M-2): a chave do card vem ANTES de ler 'já tem linha', ANTES do marcador e ANTES da foto de antes, nos 4 wrappers e nas 3 portas (a ordem única card → CAD → linha); a conferência vem DEPOIS do núcleo da gravação", async () => {
    await withTx(async (c) => {
      await garante(c);
      const src = async (sig: string) => (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [sig])).s;
      for (const [sig, core] of [[SIG_MO, "_salvar_modelo_servico_mo_core("], [SIG_EQUIPE, "_salvar_modelo_colaboradores_core("]] as const) {
        const s = await src(sig);
        const iLock = s.indexOf("pg_advisory_xact_lock(hashtext('cad:modelo_id:'");
        expect([sig, iLock > 0, iLock < s.indexOf("_obrig_antes("), s.indexOf("_obrig_antes(") < s.indexOf(core), s.indexOf(core) < s.indexOf("_obrig_depois(")]).toEqual([sig, true, true, true, true]);
      }
      const b = await src(SIG_BOM);
      expect([b.indexOf("_obrig_antes(") < b.indexOf("_salvar_modelo_bom_core("), b.indexOf("_salvar_modelo_bom_core(") < b.indexOf("_obrig_depois(")]).toEqual([true, true]);
      // M-2: a chave do card vem antes do marcador e antes da foto, nos 2 ramos "sem linhas" (BOM e equipe) e nos insumos
      const eq = await src(SIG_EQUIPE);
      for (const [sig, txt, leLinhas] of [[SIG_BOM, b, "public.modelo_grades"], [SIG_EQUIPE, eq, "public.modelo_colaboradores WHERE"]] as const) {
        const iLock = txt.indexOf("pg_advisory_xact_lock(hashtext('cad:modelo_id:'");
        expect([sig, iLock > 0, iLock < txt.indexOf(leLinhas), iLock < txt.indexOf("obrig_criacao_ate"), iLock < txt.indexOf("_obrig_antes(")]).toEqual([sig, true, true, true, true]);
      }
      const ins = (await src(SIG_INSUMOS)).replace(/--[^\n]*/g, ""); // sem comentários: eles citam a ordem e os nomes
      const iLockIns = ins.indexOf("pg_advisory_xact_lock(hashtext('cad:modelo_id:'");
      expect([iLockIns > 0, iLockIns < ins.indexOf("FOR UPDATE"), iLockIns < ins.indexOf("public.modelo_etiquetas me"), iLockIns < ins.indexOf("obrig_criacao_ate"), iLockIns < ins.indexOf("_obrig_antes(")]).toEqual([true, true, true, true, true]);
      expect([ins.indexOf("_obrig_antes(") < ins.indexOf("INSERT INTO public.modelo_etiquetas"), ins.indexOf("INSERT INTO public.modelo_etiquetas") < ins.indexOf("_obrig_depois(")]).toEqual([true, true]);
      const p = await src(SIG_CARD_INI);
      expect(p.indexOf("pg_advisory_xact_lock(") < p.indexOf("card_inicial_ja_existe")).toBe(true);
      expect(p.indexOf("pg_advisory_xact_lock(") < p.indexOf("obrig_criacao_ate")).toBe(true);
      for (const [sig, ja, core] of [[SIG_MO_INI, "mo_inicial_ja_existe", "_salvar_modelo_servico_mo_core("], [SIG_GRADE_INI, "grade_inicial_ja_existe", "_salvar_grade_revenda_core("]] as const) {
        const m = await src(sig);
        const i = m.indexOf("pg_advisory_xact_lock(");
        expect([sig, i > 0, i < m.indexOf(ja), i < m.indexOf("obrig_criacao_ate"), i < m.indexOf("_obrig_antes("), m.indexOf("_obrig_antes(") < m.indexOf(core), m.indexOf(core) < m.indexOf("_obrig_depois(")]).toEqual([sig, true, true, true, true, true, true]);
      }
    });
  });

  it("execute_so_authenticated: os 3 wrappers e as 3 portas executam só para authenticated (nem anon nem PUBLIC); são SECURITY DEFINER com search_path = public", async () => {
    await withTx(async (c) => {
      await garante(c);
      for (const sig of [...QUATRO, ...PORTAS]) {
        const r = await um<{ au: boolean; an: boolean; pu: number; def: boolean; sp: string | null }>(
          c,
          `SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS au, has_function_privilege('anon', $1, 'EXECUTE') AS an,
                  (SELECT count(*)::int FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure($1) AND x.privilege_type = 'EXECUTE' AND x.grantee = 0) AS pu,
                  (SELECT prosecdef FROM pg_proc WHERE oid = to_regprocedure($1)) AS def,
                  (SELECT array_to_string(proconfig, ',') FROM pg_proc WHERE oid = to_regprocedure($1)) AS sp`,
          [sig],
        );
        expect({ sig, ...r }).toEqual({ sig, au: true, an: false, pu: 0, def: true, sp: "search_path=public" });
      }
    });
  });

  it("ascii_e_comentarios: as mensagens novas são só ASCII, em P0001 (ou P0002 na posse), e nenhum comentário dos 6 textos cita nome de função que o texto não chama", async () => {
    await withTx(async (c) => {
      await garante(c);
      for (const sig of [...PORTAS, SIG_INSUMOS]) {
        const s = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [sig])).s;
        for (const m of s.matchAll(/RAISE EXCEPTION\s+'([^']*)'/gi)) expect(m[1], `${sig}: ${m[1]}`).toMatch(/^[\x20-\x7e]*$/);
        expect(s, sig).not.toMatch(/P0409/);
      }
      // um nome de função que o texto NÃO chama não pode estar num comentário (os `_down_drop` varrem o texto): vale para os nomes desta família
      const NOMES = ["_obrig_antes", "_obrig_depois", "_obrig_retrato", "_obrig_posicoes", "_obrig_recusar", "salvar_card_planejamento", "salvar_grade_revenda", "salvar_modelo_servico_mo_inicial", "salvar_grade_revenda_inicial", "salvar_card_planejamento_inicial", "salvar_insumos_iniciais", "salvar_produto_acabado", "salvar_produto_importado"];
      for (const sig of [...QUATRO, ...PORTAS]) {
        const s = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [sig])).s;
        const comentarios = [...s.matchAll(/--[^\n]*/g)].map((x) => x[0]).join("\n");
        const codigo = s.replace(/--[^\n]*/g, "");
        for (const nome of NOMES) if (comentarios.includes(nome)) expect(codigo, `${sig}: o comentário cita ${nome}, que o texto não chama`).toContain(nome + "(");
      }
    });
  });
});

// ───────────────────────── 6) migration, _down e _down_drop ─────────────────────────
describe.skipIf(!RODA)("obrig-portas — migration, _down e _down_drop", () => {
  it("registro: o cabeçalho ACCEPTED-MD5 bate com o texto vivo dos 4 wrappers, das 3 portas e da função dos gatilhos, e com OBRIG_5700_MD5 (o pino da S3c)", async () => {
    await withTx(async (c) => {
      await desfazE2SePreciso(c); // o cabeçalho descreve o texto da 995700: a 999720/999730 (grade E2) redefinem `salvar_modelo_bom` e `salvar_grade_revenda_inicial` por cima (4º elo, pinado nas suítes e2-grade)
      await garante(c);
      const cab = ler(MIG).slice(0, ler(MIG).indexOf("SET client_encoding"));
      const linhas = cab.split("\n");
      for (const sig of [...QUATRO, ...PORTAS, SIG_TRG]) {
        const nome = sig.replace(/\(.*$/, "").replace("public.", "");
        const i = linhas.findIndex((l) => l.includes(`public.${nome}(`));
        const depois = linhas.slice(i + 1, i + 4).find((l) => /DEPOIS [0-9a-f]{32}/.test(l));
        expect(depois, sig).toBeDefined();
        const md5 = /DEPOIS ([0-9a-f]{32})/.exec(depois!)![1];
        expect(md5, sig).toBe(await md5Vivo(c, sig));
        if (OBRIG_5700_MD5[sig]) expect(OBRIG_5700_MD5[sig], sig).toBe(md5);
        if (ANTES[sig]) expect(new RegExp(`ANTES\\s+${ANTES[sig]}`).test(linhas.slice(i + 1, i + 4).join("\n")), sig).toBe(true);
      }
    });
  });

  it("ida 2× é idempotente; a volta (_down) devolve os 4 textos de antes (md5 literais), deixa as 3 portas recusando com porta_inicial_indisponivel e a função dos gatilhos NEUTRA; 2× é no-op; a ida sobre a volta volta ao DEPOIS; o ACL fica", async () => {
    await withTx(async (c) => {
      await desfazE2SePreciso(c); // a ida e o `_down` da 995700 só aceitam o texto da própria época: a grade E2 (999720/999730) sai antes (LIFO)
      await garante(c);
      const depois = Object.fromEntries(await Promise.all([...QUATRO, ...PORTAS, SIG_TRG].map(async (s) => [s, await md5Vivo(c, s)])));
      const acl = async () => (await c.query("SELECT proname AS n, proacl::text AS a FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = ANY($1) ORDER BY 1", [["salvar_modelo_servico_mo", "salvar_modelo_bom", "salvar_colaboradores_iniciais", "salvar_insumos_iniciais", "salvar_modelo_servico_mo_inicial", "salvar_grade_revenda_inicial", "salvar_card_planejamento_inicial", "fn_modelo_obrig_criacao"]])).rows;
      const acl0 = await acl();
      await aplica(c, MIG);
      for (const s of [...QUATRO, ...PORTAS, SIG_TRG]) expect(await md5Vivo(c, s), s).toBe(depois[s]);
      await aplica(c, DOWN);
      for (const s of QUATRO) expect(await md5Vivo(c, s), s).toBe(ANTES[s]);
      expect(await md5Vivo(c, SIG_TRG)).toBe(NEUTRO_TRG());
      expect(await acl()).toEqual(acl0);
      await aplica(c, DOWN); // 2×
      for (const s of QUATRO) expect(await md5Vivo(c, s), s).toBe(ANTES[s]);
      expect(await md5Vivo(c, SIG_TRG)).toBe(NEUTRO_TRG());
      // com os gatilhos NEUTROS a volta não emite marcador e ninguém consegue forjar um (o gatilho de UPDATE segue devolvendo o antigo)
      expect((await c.query("SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname LIKE 'trg_zz_obrig_criacao_%' ORDER BY 1")).rows.map((x: { tgname: string }) => x.tgname)).toEqual(["trg_zz_obrig_criacao_ins", "trg_zz_obrig_criacao_upd"]);
      await entraComo(c, U_SUPER);
      const semMarcador = await criarCardBase(c);
      expect((await um<{ a: string | null; p: string | null }>(c, "SELECT obrig_criacao_ate AS a, obrig_criacao_por AS p FROM public.modelos WHERE id = $1", [semMarcador]))).toEqual({ a: null, p: null });
      await c.query("UPDATE public.modelos SET obrig_criacao_ate = now() + interval '1 day', obrig_criacao_por = $2 WHERE id = $1", [semMarcador, U_COMUM]);
      expect((await um<{ a: string | null; p: string | null }>(c, "SELECT obrig_criacao_ate AS a, obrig_criacao_por AS p FROM public.modelos WHERE id = $1", [semMarcador]))).toEqual({ a: null, p: null });
      // as 3 portas ficam recusando sempre, e a trava sai dos 3 wrappers (volta ao comportamento de antes). Sem `garante`: ele reaplicaria a ida
      await ligaModulosComprados(c);
      await prepararLoja(c, NCM_LOJA);
      await darVerCustos(c);
      const card = await criarCard(c);
      const serv = await criarServico(c);
      await recusa(salvarMoInicial(c, card, MO(serv)), "porta_inicial_indisponivel");
      await recusa(salvarGradeRevendaInicial(c, card, GRADE_UN), "porta_inicial_indisponivel");
      await recusa(portaDuplicar(c, card, { header: {}, bom: bom({ aviamentos: [AV(await criarCadastros(c))] }) }), "porta_inicial_indisponivel");
      await salvarMo(c, card, MO(serv)); // sem a conferência, a M.O. com o NCM exigido vazio passa
      expect(await n(c, "modelo_servico_mo", card)).toBe(1);
      await aplica(c, MIG);
      for (const s of [...QUATRO, ...PORTAS, SIG_TRG]) expect(await md5Vivo(c, s), s).toBe(depois[s]);
      const linha = (await um<{ id: string }>(c, "SELECT id FROM public.modelo_servico_mo WHERE modelo_id = $1", [card])).id;
      await esperaRecusa(salvarMo(c, card, [{ id: linha, categoria_terceirizado_id: serv, valor: 77, observacoes: null }]), card, ["ncm_preenchido"]);
    });
  });

  it("guardas: texto estranho de qualquer dos 4 wrappers recusa a ida (obrig9957_fn) e o _down (obrig9957_down), sem mudar nada; o mesmo para a função dos gatilhos", async () => {
    await withTx(async (c) => {
      await garante(c);
      for (const [sig, cabeca] of [
        [SIG_MO, "(_modelo_id uuid, _linhas jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT 1 $f$"],
        [SIG_EQUIPE, "(_modelo_id uuid, _linhas jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT 1 $f$"],
        [SIG_BOM, "(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer DEFAULT NULL) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT 1 $f$"],
        [SIG_INSUMOS, "(_modelo_id uuid, _linhas jsonb) RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $f$ SELECT 1 $f$"],
        [SIG_TRG, "() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $f$ BEGIN RETURN NEW; END $f$"],
      ] as const) {
        const nome = sig.replace(/\(.*$/, "").replace("public.", "");
        const md5 = await md5Vivo(c, sig);
        await c.query("SAVEPOINT g1");
        await c.query(`CREATE OR REPLACE FUNCTION public.${nome}${cabeca}`);
        await expect(aplica(c, MIG), sig).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig9957_fn") });
        await expect(aplica(c, DOWN), sig).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig9957_down") });
        await c.query("ROLLBACK TO SAVEPOINT g1");
        await c.query("RELEASE SAVEPOINT g1");
        expect(await md5Vivo(c, sig)).toBe(md5);
      }
    });
  });

  const estruturaMarcador = async (c: Client): Promise<{ colunas: number; gatilhos: number; fn: boolean }> => ({
    colunas: Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name IN ('obrig_criacao_ate', 'obrig_criacao_por')")).n),
    gatilhos: Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname IN ('trg_zz_obrig_criacao_ins', 'trg_zz_obrig_criacao_upd')")).n),
    fn: await existe(c, SIG_TRG),
  });

  it("_down_drop: apaga as 3 portas, os 2 gatilhos, a função deles e as 2 colunas (2× = no-op) e mais nada; recusa enquanto outra função citar uma porta; a ida volta do zero e devolve os grants", async () => {
    await withTx(async (c) => {
      await garante(c);
      await sem9960(c); // LIFO: a 996000 (Task 4) cita o marcador de criação e sai antes de qualquer `_down_drop` da 995700
      const depois = Object.fromEntries(await Promise.all([...PORTAS, SIG_TRG].map(async (s) => [s, await md5Vivo(c, s)])));
      expect(await estruturaMarcador(c)).toEqual({ colunas: 2, gatilhos: 2, fn: true });
      // outra função citando uma porta: o _down_drop recusa
      await c.query("SAVEPOINT g2");
      await c.query("CREATE FUNCTION public.zz_cita_porta() RETURNS void LANGUAGE sql AS $f$ SELECT public.salvar_modelo_servico_mo_inicial(NULL, NULL) $f$");
      await aplica(c, DOWN);
      await expect(aplica(c, DROP)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig9957_down_drop") });
      await c.query("ROLLBACK TO SAVEPOINT g2");
      await c.query("RELEASE SAVEPOINT g2");
      await aplica(c, DOWN);
      expect(await estruturaMarcador(c)).toEqual({ colunas: 2, gatilhos: 2, fn: true }); // o _down deixa colunas e gatilhos
      await aplica(c, DROP);
      for (const s of PORTAS) expect(await existe(c, s), s).toBe(false);
      expect(await estruturaMarcador(c)).toEqual({ colunas: 0, gatilhos: 0, fn: false });
      for (const s of QUATRO) expect(await existe(c, s), s).toBe(true);
      await aplica(c, DROP); // 2×
      await aplica(c, MIG);
      expect(await estruturaMarcador(c)).toEqual({ colunas: 2, gatilhos: 2, fn: true });
      for (const s of [...PORTAS, SIG_TRG]) {
        expect(await md5Vivo(c, s), s).toBe(depois[s]);
        const r = await um<{ au: boolean; an: boolean }>(c, "SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS au, has_function_privilege('anon', $1, 'EXECUTE') AS an", [s]);
        expect({ s, ...r }).toEqual({ s, au: s !== SIG_TRG, an: false });
      }
    });
  });

  it("down_drop_recusa_antes_do_down (M-3): com a ida viva (os 4 wrappers no texto da 995700) o _down_drop recusa e NADA muda; depois do _down também recusa se outra função ainda citar o marcador", async () => {
    await withTx(async (c) => {
      await garante(c);
      await sem9960(c); // LIFO: a 996000 (Task 4) cita o marcador de criação e sai antes de qualquer `_down_drop` da 995700
      const antes = Object.fromEntries(await Promise.all([...QUATRO, ...PORTAS, SIG_TRG].map(async (s) => [s, await md5Vivo(c, s)])));
      await expect(aplica(c, DROP)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig9957_down_drop") });
      expect(await estruturaMarcador(c)).toEqual({ colunas: 2, gatilhos: 2, fn: true });
      for (const s of [...QUATRO, ...PORTAS, SIG_TRG]) expect(await md5Vivo(c, s), s).toBe(antes[s]);
      // com os 4 wrappers de volta ao ANTES (o _down), outra função que ainda cite o marcador também faz recusar
      await aplica(c, DOWN);
      await c.query("SAVEPOINT g3");
      await c.query("CREATE FUNCTION public.zz_cita_marcador() RETURNS timestamptz LANGUAGE sql AS $f$ SELECT obrig_criacao_ate FROM public.modelos LIMIT 1 $f$");
      await expect(aplica(c, DROP)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("marcador") });
      await c.query("ROLLBACK TO SAVEPOINT g3");
      await c.query("RELEASE SAVEPOINT g3");
      expect(await estruturaMarcador(c)).toEqual({ colunas: 2, gatilhos: 2, fn: true });
      // gatilho com o NOME do marcador mas apontando para outra função (de outra mudança): o _down_drop não o apaga
      await c.query("SAVEPOINT g4");
      await c.query("CREATE FUNCTION public.zz_gatilho_alheio() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$");
      await c.query("DROP TRIGGER trg_zz_obrig_criacao_upd ON public.modelos");
      await c.query("CREATE TRIGGER trg_zz_obrig_criacao_upd BEFORE UPDATE ON public.modelos FOR EACH ROW EXECUTE FUNCTION public.zz_gatilho_alheio()");
      await expect(aplica(c, DROP)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("outra funcao") });
      await c.query("ROLLBACK TO SAVEPOINT g4");
      await c.query("RELEASE SAVEPOINT g4");
      await aplica(c, DROP);
      expect(await estruturaMarcador(c)).toEqual({ colunas: 0, gatilhos: 0, fn: false });
    });
  });

  it("harness: dropObrigSePreciso aplica o _down e o _down_drop da 995700 em LIFO e a 995500 e a 995000 só saem depois; a fila toda fica desfeita", async () => {
    await withTx(async (c) => {
      await garante(c);
      await dropObrigSePreciso(c);
      expect(await obrigViva(c, E5700)).toBe(false);
      for (const s of PORTAS) expect(await existe(c, s), s).toBe(false);
      for (const s of QUATRO) expect(await md5Vivo(c, s), s).toBe(ANTES[s]);
      await dropObrigSePreciso(c); // 2× = no-op
    });
  });

  it("elo_s3c: o pino da S3c reconhece a 995700 como o 3º elo (s3cViva, md5OuSucessorS3c) e voltaObrig5700SePreciso devolve exatamente o DEPOIS da S3c nas 2 RPCs dela; 2× = no-op", async () => {
    await withTx(async (c) => {
      await desfazE2SePreciso(c); // com a 999730 viva o `salvar_modelo_bom` está no 4º elo (52dea1d7), fora desta cadeia de 3
      await garante(c);
      expect(await s3cViva(c)).toBe(true); // com a 995700 por cima, a sentinela (salvar_modelo_servico_mo) segue reconhecendo a S3c
      for (const sig of [SIG_MO, SIG_BOM]) {
        const cadeia = md5OuSucessorS3c(sig, S3C_MD5[sig].antes);
        expect(cadeia, sig).toEqual([S3C_MD5[sig].antes, S3C_MD5[sig].depois, OBRIG_5700_MD5[sig]]);
        expect(cadeia, sig).toContain(await md5Vivo(c, sig));
      }
      await voltaObrig5700SePreciso(c);
      expect(await existe(c, SIG_MO_INI)).toBe(false);
      for (const sig of [SIG_MO, SIG_BOM]) expect(await md5Vivo(c, sig), sig).toBe(S3C_MD5[sig].depois);
      expect(await s3cViva(c)).toBe(true);
      await voltaObrig5700SePreciso(c); // 2×
      for (const sig of [SIG_MO, SIG_BOM]) expect(await md5Vivo(c, sig), sig).toBe(S3C_MD5[sig].depois);
    });
  });

  it("sem5700: a volta isolada da 995700 deixa a 995500 e a 995000 vivas", async () => {
    await withTx(async (c) => {
      await garante(c);
      await sem5700(c);
      expect(await obrigViva(c, E5700)).toBe(false);
      expect(await obrigViva(c, E5500)).toBe(true);
      expect(await existe(c, "public._obrig_antes(uuid[])")).toBe(true);
    });
  });
});
