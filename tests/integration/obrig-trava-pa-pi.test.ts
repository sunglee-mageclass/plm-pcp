/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 3B (banco): a TRAVA no Produto Acabado, no Produto Importado e na grade do comprado.
 * Migration `supabase/migrations/20261231995500_obrig_trava_pa_pi.sql` + inverso `supabase/rollback/20261231995500_obrig_trava_pa_pi_down.sql` (não cria nada: não há `_down_drop`).
 * Redefine `salvar_produto_acabado` (3 e 4 argumentos), `salvar_produto_importado` (4 e 5) e `salvar_grade_revenda`: cada uma tira a foto do card ANTES (`_obrig_antes`) e confere DEPOIS (`_obrig_depois`).
 * Plano: `docs/superpowers/plans/2026-12-24-campos-obrigatorios.md` (Task 3B e seções 7.2, 7.3, 7.6). O conferente e a trava do núcleo do Sheet são da Task 3 (`obrig-trava-rpc.test.ts`).
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local. O Salvar roda como `authenticated`, com JWT de um usuário COMUM da Loja Teste. Um `it` por nome de caso da tarefa.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, um, ehBancoLocal } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { desfazE2SePreciso } from "./e2-grade-helpers";
import {
  OBRIG_FILA, T, U_SUPER, criarCadastros, criarCardComprado, criarCategoriaComGrupo, criarProdutoSemCard, dropObrigSePreciso, entraComo, esperaRecusa, ligaModulosComprados, lerProduto, obrigViva,
  prepararLoja, produtoDoCard, salvarGradeRevenda, salvarNucleo, salvarProduto, tabelaProduto, type OrigemComprada,
} from "./obrig-helpers";
import { OBRIG_5500_MD5, md5OuSucessorS3d, voltaObrig5500SePreciso } from "./seg-s3d-helpers";
import { S3D_MD5 } from "./seg-s3d-dados";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG_995 = "supabase/migrations/20261231995000_obrig_trava_rpcs.sql";
const MIG = "supabase/migrations/20261231995500_obrig_trava_pa_pi.sql";
const DOWN = "supabase/rollback/20261231995500_obrig_trava_pa_pi_down.sql";
const RODA = hasDb && ehBancoLocal();
const NCM1 = "61044300";
const ler = (rel: string): string => readFileSync(ROOT + rel, "utf8");
const ENTRADA = OBRIG_FILA.find((e) => e.id === "995500")!;

/** As 5 RPCs que a migration redefine: assinatura, md5 do texto de ANTES (o da S3d) e a ordem do argumento do rev. */
const CINCO = [
  { sig: "public.salvar_produto_acabado(uuid,jsonb,jsonb)", antes: "b5c221a6ed46d43da732e411d523dd98", nome: "salvar_produto_acabado", core: "_salvar_produto_acabado_core" },
  { sig: "public.salvar_produto_acabado(uuid,jsonb,jsonb,integer)", antes: "0c49981e9b459662cc2c6eda97de66d1", nome: "salvar_produto_acabado", core: "_salvar_produto_acabado_core" },
  { sig: "public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb)", antes: "6fa4c5eeb72d6464d4b89a4027613c63", nome: "salvar_produto_importado", core: "_salvar_produto_importado_core" },
  { sig: "public.salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)", antes: "22232a0b47eb0a23e3b464029fc84bbe", nome: "salvar_produto_importado", core: "_salvar_produto_importado_core" },
  { sig: "public.salvar_grade_revenda(uuid,jsonb,integer)", antes: "c994305f2f9b4045a7631f4835f75602", nome: "salvar_grade_revenda", core: "_salvar_grade_revenda_core" },
] as const;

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
/** Garante a 995000 e a 995500 vivas NESTA txn (as duas migrations são idempotentes; a 995500 exige a 995000). */
async function garante(c: Client): Promise<void> {
  await desfazE2SePreciso(c); // a 999720 (Deploy E parte d) fica por cima das RPCs de produto: este arquivo testa a 995500 EXATA (sem a 720)
  if (!(await existe(c, "public._obrig_antes(uuid[])")) || (await neutra(c))) await aplica(c, MIG_995);
  if (!(await obrigViva(c, ENTRADA))) await aplica(c, MIG);
}
/** Desfaz SÓ a 995500 (o `_down` dela), para testar a 995000 sozinha ou a ida/volta da própria 995500. */
async function sem5500(c: Client): Promise<void> {
  await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "995700" || e.id === "996000" || e.id === "997000" || e.id === "997500" || e.id === "998000" || e.id === "998500" || e.id === "998600" || e.id === "998700")); // LIFO: a 995700 (Task 3C) fica por cima da 995500 e também cita os helpers
  if (await obrigViva(c, ENTRADA)) await aplica(c, DOWN);
}

const lojaComprado = (chaves: string[]) => ({ permitidos: chaves, colunas: {}, colunasComprado: Object.fromEntries(chaves.map((k) => [k, "em_modelagem"])) });
const campo = async (c: Client, id: string, col: string): Promise<any> => (await um<{ v: any }>(c, `SELECT "${col}" AS v FROM public.modelos WHERE id = $1`, [id])).v;
const colProduto = async (c: Client, origem: OrigemComprada, id: string, col: string): Promise<any> => (await um<{ v: any }>(c, `SELECT "${col}" AS v FROM public.${tabelaProduto(origem)} WHERE id = $1`, [id])).v;
const ORIGENS: readonly OrigemComprada[] = ["revenda", "importado"];
/** EXECUTE de uma função para authenticated, anon e PUBLIC (grantee 0). */
const PRIV = `SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS au, has_function_privilege('anon', $1, 'EXECUTE') AS an,
  (SELECT count(*)::int FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure($1) AND x.privilege_type = 'EXECUTE' AND x.grantee = 0) AS pu`;
const NOME_PRODUTO: Record<OrigemComprada, string> = { revenda: "Produto Acabado", importado: "Produto Importado" };

/** Loja com as chaves exigidas a partir de `em_modelagem`, um card comprado e o produto ligado. */
async function preparaCard(c: Client, origem: OrigemComprada, chaves: string[], campos: Record<string, unknown> = {}): Promise<{ card: string; produto: string }> {
  await garante(c);
  await ligaModulosComprados(c);
  await prepararLoja(c, lojaComprado(chaves));
  const card = await criarCardComprado(c, origem, campos);
  return { card, produto: await produtoDoCard(c, origem, card) };
}
async function criaFornecedor(c: Client): Promise<string> {
  await entraComo(c, U_SUPER);
  return (await um<{ id: string }>(c, "INSERT INTO public.empresas (tenant_id, nome_fantasia) VALUES ($1, 'ITEST OBR fornecedor') RETURNING id", [T])).id;
}
async function criaColecao(c: Client): Promise<string> {
  await entraComo(c, U_SUPER);
  return (await um<{ id: string }>(c, "INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'ITEST OBR colecao') RETURNING id", [T])).id;
}
/** O card e o produto ligado já estão na categoria (e no grupo) dela, com as subs dadas — como depois de uma gravação anterior (como postgres: o espelho age no UPDATE do card). */
async function poeNaCategoria(c: Client, origem: OrigemComprada, id: string, k: { grupo: string; cat: string }, sub1: string | null = null): Promise<void> {
  await entraComo(c, null);
  await c.query("UPDATE public.modelos SET categoria_principal_id = $2, subcategoria1_id = $3 WHERE id = $1", [id, k.cat, sub1]);
  await c.query(`UPDATE public.${tabelaProduto(origem)} SET grupo_id = $2, categoria_id = $3, subcategoria1_id = $4 WHERE modelo_id = $1`, [id, k.grupo, k.cat, sub1]);
}
const GRADE_UN = [{ variante_numero: 1, grades: { UN: 5 }, grade_total: 5 }];
const GRADE_UN_9 = [{ variante_numero: 1, grades: { UN: 9 }, grade_total: 9 }];
const nGrades = async (c: Client, id: string): Promise<number> => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelo_grades WHERE modelo_id = $1", [id])).n);

// ───────────────────────── 1) Produto Acabado e Produto Importado (as duas versões de cada RPC) ─────────────────────────
for (const origem of ORIGENS) {
  const P = origem === "revenda" ? "pa" : "pi";
  // 3 argumentos (Acabado) / 4 (Importado) = sem o rev de base; 4 / 5 = com ele
  const VERSOES: ReadonlyArray<{ nome: string; com: boolean }> = [{ nome: "sem rev de base", com: false }, { nome: "com rev de base", com: true }];
  const opcoes = async (c: Client, produto: string, com: boolean) =>
    com ? { revBase: (await um<{ rev: number }>(c, `SELECT rev FROM public.${tabelaProduto(origem)} WHERE id = $1`, [produto])).rev } : {};

  describe.skipIf(!RODA)(`obrig-trava-pa-pi — ${NOME_PRODUTO[origem]}`, () => {
    for (const v of VERSOES) {
      it(`${P}_fornecedor_salva (${v.nome}): Fornecedor exigido e vazio; preencher só o Fornecedor no produto passa (o NCM exigido segue vazio)`, async () => {
        await withTx(async (c) => {
          const { card, produto } = await preparaCard(c, origem, ["fornecedor_definido", "ncm_preenchido"]);
          const emp = await criaFornecedor(c);
          await salvarProduto(c, origem, produto, { empresa_id: emp }, await opcoes(c, produto, v.com));
          expect(await colProduto(c, origem, produto, "empresa_id")).toBe(emp);
          expect(await campo(c, card, "ncm")).toBeNull();
        });
      });

      it(`${P}_outra_mudanca_recusa (${v.nome}): Fornecedor exigido e vazio; mudar a composição recusa com fornecedor_definido e nada grava`, async () => {
        await withTx(async (c) => {
          const { card, produto } = await preparaCard(c, origem, ["fornecedor_definido"]);
          await esperaRecusa(salvarProduto(c, origem, produto, { composicao: "poliester" }, await opcoes(c, produto, v.com)), card, ["fornecedor_definido"]);
          expect(await colProduto(c, origem, produto, "composicao")).toBeNull();
        });
      });
    }

    it(`${P}_linha_espelho_nao_conta: Linha exigida vazia (e o NCM também); preencher a Linha no produto, que o servidor leva ao card, passa`, async () => {
      await withTx(async (c) => {
        const { card, produto } = await preparaCard(c, origem, ["linha_definida", "ncm_preenchido"]);
        const cad = await criarCadastros(c);
        await salvarProduto(c, origem, produto, { linha_id: cad.linha });
        expect(await campo(c, card, "linha_id")).toBe(cad.linha); // o espelho agiu de verdade
        expect(await colProduto(c, origem, produto, "linha_id")).toBe(cad.linha);
        expect(await campo(c, card, "ncm")).toBeNull();
      });
    });

    it(`${P}_sem_card_salva: produto sem card não tem o que conferir: qualquer mudança passa`, async () => {
      await withTx(async (c) => {
        await garante(c);
        await ligaModulosComprados(c);
        await prepararLoja(c, lojaComprado(["fornecedor_definido", "ncm_preenchido"]));
        const produto = await criarProdutoSemCard(c, origem);
        await salvarProduto(c, origem, produto, { composicao: "viscose" });
        expect(await colProduto(c, origem, produto, "composicao")).toBe("viscose");
      });
    });

    it(`${P}_nao_se_aplica: Molde exigido (não vale para o comprado) não trava o ${NOME_PRODUTO[origem]}`, async () => {
      await withTx(async (c) => {
        const { produto } = await preparaCard(c, origem, ["molde_preenchido"]);
        await salvarProduto(c, origem, produto, { composicao: "linho" });
        expect(await colProduto(c, origem, produto, "composicao")).toBe("linho");
      });
    });

    it(`${P}_loja_sem_regra_salva: loja sem a regra ligada salva o que for`, async () => {
      await withTx(async (c) => {
        const { produto } = await preparaCard(c, origem, []);
        await salvarProduto(c, origem, produto, { composicao: "seda" });
        expect(await colProduto(c, origem, produto, "composicao")).toBe("seda");
      });
    });

    it(`${P}_variantes_do_produto_sao_outra_mudanca: Grade exigida e vazia; mudar só as variantes do produto recusa com grade_preenchida e nenhuma variante grava`, async () => {
      await withTx(async (c) => {
        const { card, produto } = await preparaCard(c, origem, ["grade_preenchida"]);
        await esperaRecusa(salvarProduto(c, origem, produto, {}, { variantes: [{ ordem: 1, peso: 1, qtd: 0 }] }), card, ["grade_preenchida"]);
        const tab = origem === "revenda" ? "produto_acabado_variantes" : "produto_importado_variantes";
        const col = origem === "revenda" ? "produto_acabado_id" : "produto_importado_id";
        expect(Number((await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.${tab} WHERE ${col} = $1`, [produto])).n)).toBe(0);
      });
    });
  });
}

describe.skipIf(!RODA)("obrig-trava-pa-pi — Produto Acabado: o que o servidor copia para o card", () => {
  it("pa_espelho_nao_conta: Categoria exigida vazia; preencher só a Categoria no produto (o Grupo vai junto), que o servidor copia para o card, passa", async () => {
    await withTx(async (c) => {
      const { card, produto } = await preparaCard(c, "revenda", ["categoria_definida", "ncm_preenchido"]);
      const k = await criarCategoriaComGrupo(c, "A");
      await salvarProduto(c, "revenda", produto, { grupo_id: k.grupo, categoria_id: k.cat });
      expect(await campo(c, card, "categoria_principal_id")).toBe(k.cat); // o servidor copiou para o card
      expect(await lerProduto(c, "revenda", card)).toMatchObject({ grupo_id: k.grupo, categoria_id: k.cat });
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });

  it("pa_colecao_e_outra_mudanca: Coleção exigida vazia; mudar a coleção no produto recusa com colecao_preenchida (o produto não copia a coleção para o card)", async () => {
    await withTx(async (c) => {
      const { card, produto } = await preparaCard(c, "revenda", ["colecao_preenchida"]);
      const col = await criaColecao(c);
      await esperaRecusa(salvarProduto(c, "revenda", produto, { colecao_id: col }), card, ["colecao_preenchida"]);
      expect(await colProduto(c, "revenda", produto, "colecao_id")).toBeNull();
      expect(await campo(c, card, "colecao_id")).toBeNull();
    });
  });

  it("pa_troca_de_categoria_limpa_sub_nao_conta: trocar a Categoria no produto (o servidor limpa a sub que não cabe na categoria nova) passa", async () => {
    await withTx(async (c) => {
      const { card, produto } = await preparaCard(c, "revenda", ["ncm_preenchido", "categoria_definida"]);
      const a = await criarCategoriaComGrupo(c, "A");
      const b = await criarCategoriaComGrupo(c, "B");
      await poeNaCategoria(c, "revenda", card, a, a.sub1);
      // o produto reenvia a sub de antes (a da Categoria A) junto da Categoria B: o servidor a limpa
      await salvarProduto(c, "revenda", produto, { grupo_id: b.grupo, categoria_id: b.cat });
      expect(await lerProduto(c, "revenda", card)).toMatchObject({ grupo_id: b.grupo, categoria_id: b.cat, s1: null });
      expect(await campo(c, card, "categoria_principal_id")).toBe(b.cat);
    });
  });

  it("pa_sub_nova_com_categoria_salva: Categoria e Subcategoria 1 novas juntas, as duas copiadas para o card pelo servidor, passa", async () => {
    await withTx(async (c) => {
      const { card, produto } = await preparaCard(c, "revenda", ["categoria_definida", "subcategoria1_definida", "ncm_preenchido"]);
      const k = await criarCategoriaComGrupo(c, "A");
      await salvarProduto(c, "revenda", produto, { grupo_id: k.grupo, categoria_id: k.cat, subcategoria1_id: k.sub1 });
      expect(await campo(c, card, "subcategoria1_id")).toBe(k.sub1);
      expect(await lerProduto(c, "revenda", card)).toMatchObject({ categoria_id: k.cat, s1: k.sub1 });
    });
  });

  it("pa_sub_ja_no_card_com_categoria_recusa (nota da revisão da Task 3): o card JÁ tem a sub nova; a Categoria e a sub do produto mudam juntas; a sub (não exigida) é mudança do produto e recusa", async () => {
    await withTx(async (c) => {
      const { card, produto } = await preparaCard(c, "revenda", ["categoria_definida", "ncm_preenchido"]);
      const k = await criarCategoriaComGrupo(c, "A");
      // o card já tem a sub (gravada antes, pelo Sheet); o produto e a categoria do card ainda estão vazios
      await entraComo(c, null);
      await c.query("UPDATE public.modelos SET subcategoria1_id = $2 WHERE id = $1", [card, k.sub1]);
      await esperaRecusa(salvarProduto(c, "revenda", produto, { grupo_id: k.grupo, categoria_id: k.cat, subcategoria1_id: k.sub1 }), card, ["ncm_preenchido"]);
      expect(await campo(c, card, "categoria_principal_id")).toBeNull(); // a recusa desfez tudo
      expect(await lerProduto(c, "revenda", card)).toMatchObject({ categoria_id: null, s1: null });
    });
  });
});

describe.skipIf(!RODA)("obrig-trava-pa-pi — Produto Importado: o que o servidor NÃO copia para o card", () => {
  it("pi_categoria_e_outra_mudanca: Categoria exigida vazia; mudar a categoria no importado recusa com categoria_definida (o Importado não copia a categoria para o card)", async () => {
    await withTx(async (c) => {
      const { card, produto } = await preparaCard(c, "importado", ["categoria_definida"]);
      const k = await criarCategoriaComGrupo(c, "A");
      await esperaRecusa(salvarProduto(c, "importado", produto, { grupo_id: k.grupo, categoria_id: k.cat }), card, ["categoria_definida"]);
      expect(await campo(c, card, "categoria_principal_id")).toBeNull();
      expect(await colProduto(c, "importado", produto, "categoria_id")).toBeNull();
    });
  });
});

// ───────────────────────── 2) a grade do comprado (salvar_grade_revenda) ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-pa-pi — salvar_grade_revenda (a Lista tipo Excel: trava dura, I-C/R2)", () => {
  it("grade_revenda_salva_grade_exigida: Grade é o ÚNICO exigido vazio; salvar a grade passa, porque nada fica vazio", async () => {
    await withTx(async (c) => {
      const { card } = await preparaCard(c, "revenda", ["grade_preenchida"]);
      await salvarGradeRevenda(c, card, GRADE_UN);
      expect(await nGrades(c, card)).toBe(1);
    });
  });

  it("grade_revenda_lista_trava_dura: Grade e NCM exigidos e vazios; salvar só a grade pela Lista recusa com ncm_preenchido, e a grade NÃO fica gravada", async () => {
    await withTx(async (c) => {
      const { card } = await preparaCard(c, "revenda", ["grade_preenchida", "ncm_preenchido"]);
      await esperaRecusa(salvarGradeRevenda(c, card, GRADE_UN), card, ["ncm_preenchido"]);
      expect(await nGrades(c, card)).toBe(0);
    });
  });

  it("grade_revenda_recusa_com_outro_faltando: Grade NÃO exigida, NCM exigido vazio; mudar a grade recusa com ncm_preenchido", async () => {
    await withTx(async (c) => {
      const { card } = await preparaCard(c, "revenda", ["ncm_preenchido"]);
      await esperaRecusa(salvarGradeRevenda(c, card, GRADE_UN), card, ["ncm_preenchido"]);
      expect(await nGrades(c, card)).toBe(0);
    });
  });

  it("grade_revenda_tudo_preenchido_salva: NCM preenchido; mudar a grade passa", async () => {
    await withTx(async (c) => {
      const { card } = await preparaCard(c, "revenda", ["ncm_preenchido", "grade_preenchida"], { ncm: NCM1 });
      await salvarGradeRevenda(c, card, GRADE_UN);
      await salvarGradeRevenda(c, card, GRADE_UN_9); // e de novo, mudando
      expect(await nGrades(c, card)).toBe(1);
    });
  });

  it("grade_nucleo_segue_regra3: o MESMO card da trava dura, salvando só a grade pelo bloco da grade do Salvar do Sheet, passa (no Sheet vale a regra 3)", async () => {
    await withTx(async (c) => {
      const { card } = await preparaCard(c, "revenda", ["grade_preenchida", "ncm_preenchido"]);
      await salvarNucleo(c, card, { gradeRevenda: GRADE_UN });
      expect(await nGrades(c, card)).toBe(1);
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });

  it("grade_revenda_sem_regra_salva: loja sem a regra ligada salva a grade sem conferir nada", async () => {
    await withTx(async (c) => {
      const { card } = await preparaCard(c, "revenda", []);
      await salvarGradeRevenda(c, card, GRADE_UN);
      expect(await nGrades(c, card)).toBe(1);
    });
  });
});

// ───────────────────────── 3) outra loja, ordem das travas e quem chama ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-pa-pi — outra loja, ordem das travas, ACL e quem chama", () => {
  it("outra_loja: id de produto ou de card de OUTRA loja segue dando o mesmo erro de antes (o conferente nem enxerga o card dela)", async () => {
    await withTx(async (c) => {
      await garante(c);
      await ligaModulosComprados(c);
      await prepararLoja(c, lojaComprado(["ncm_preenchido"]));
      await entraComo(c, U_SUPER);
      const outra = (await um<{ id: string }>(c, "SELECT id FROM public.tenants WHERE id <> $1 ORDER BY id LIMIT 1", [T])).id;
      const idCard = (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, 'ITEST OBR outra loja', 'revenda') RETURNING id", [outra])).id;
      const idProd = (await um<{ id: string }>(c, "INSERT INTO public.produtos_acabados (tenant_id, nome, modelo_id) VALUES ($1, 'ITEST OBR outra loja', $2) RETURNING id", [outra, idCard])).id;
      await expect(salvarProduto(c, "revenda", idProd, { composicao: "x" })).rejects.toMatchObject({ message: expect.stringMatching(/Produto não encontrado|dados do produto/) });
      await expect(salvarGradeRevenda(c, idCard, GRADE_UN)).rejects.toMatchObject({ message: expect.stringMatching(/conflito_versao|Sem permissão para este modelo/) }); // o _core de sempre (com o rev de base, a conferência do rev vem antes)
      expect(await nGrades(c, idCard)).toBe(0);
    });
  });

  it("ordem_das_travas: nos 4 salvamentos de produto o wrapper trava o produto ANTES de tirar a foto do card (produto -> card, a ordem do _core) e a conferência vem DEPOIS do _core", async () => {
    await withTx(async (c) => {
      await garante(c);
      for (const f of CINCO.filter((x) => x.nome !== "salvar_grade_revenda")) {
        const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [f.sig])).s;
        const iLock = src.toUpperCase().lastIndexOf("FOR UPDATE"); // a trava do produto que o wrapper põe é a ÚLTIMA (a do rev de base, quando há, vem antes)
        const iAntes = src.indexOf("_obrig_antes(");
        const iCore = src.indexOf(f.core + "(");
        const iDepois = src.indexOf("_obrig_depois(");
        expect(iLock, f.sig).toBeGreaterThan(-1);
        expect(iAntes, f.sig).toBeGreaterThan(iLock);
        expect(iCore, f.sig).toBeGreaterThan(iAntes);
        expect(iDepois, f.sig).toBeGreaterThan(iCore);
        expect(src.split("_obrig_antes(").length - 1, f.sig).toBe(1);
        expect(src.split("_obrig_depois(").length - 1, f.sig).toBe(1);
        expect(src, f.sig).not.toMatch(/_obrig_depois\([^)]*,\s*false/); // só a grade da revenda passa false
      }
    });
  });

  it("grade_so_ela_passa_false: _obrig_depois(…, false) (a trava dura) só aparece em salvar_grade_revenda (e na porta salvar_grade_revenda_inicial e, Task 5B, nas 2 do Importar), e ali uma vez, depois do _core", async () => {
    await withTx(async (c) => {
      await garante(c);
      const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [CINCO[4].sig])).s;
      expect(src.match(/_obrig_depois\(v_obrig,\s*false\)/g)?.length).toBe(1);
      expect(src.indexOf("_obrig_depois(")).toBeGreaterThan(src.indexOf("_salvar_grade_revenda_core("));
      const nomes = (await c.query("SELECT DISTINCT p.proname AS n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.prosrc ~ '_obrig_depois\\([^)]*,\\s*false' AND p.proname <> '_obrig_depois' ORDER BY 1")).rows.map((x: { n: string }) => x.n);
      // a porta de criação da grade (3C, I-1) confere como a irmã, com a mesma trava dura, quando o marcador de criação não vale; o Importar do modelo e o do produto (5B, R2/R7) também: trava dura, sem a regra 3
      expect(nomes).toEqual(["importar_modelo_linha", "importar_produto_linha", "salvar_grade_revenda", "salvar_grade_revenda_inicial"]);
    });
  });

  it("kanban_sistema_vazio: nenhuma função do banco chama as 5 RPCs (só o navegador), então nenhuma delas roda sob app.kanban_sistema; o conferente não replica esse ramo do gate", async () => {
    await withTx(async (c) => {
      await garante(c);
      const chamadores = (
        await c.query(
          `SELECT p.oid::regprocedure::text AS f FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
              AND p.proname NOT IN ('salvar_produto_acabado', 'salvar_produto_importado', 'salvar_grade_revenda', 'salvar_produto_acabado_com_preco', '_salvar_produto_acabado_com_preco_core')
              AND p.prosrc ~ '(^|[^_a-z])(salvar_produto_acabado|salvar_produto_importado|salvar_grade_revenda)\\s*\\('
            ORDER BY 1`,
        )
      ).rows;
      expect(chamadores).toEqual([]);
      // a 999000 (Task 10A: o preço do Produto Acabado + o produto numa transação) CHAMA `salvar_produto_acabado` de propósito, mas só é chamada pelo navegador e não liga nem desliga a GUC do sistema
      for (const nome of ["salvar_produto_acabado_com_preco", "_salvar_produto_acabado_com_preco_core"]) {
        const r = (await c.query("SELECT prosrc FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = $1", [nome])).rows;
        for (const x of r) expect(x.prosrc, nome).not.toMatch(/kanban_sistema/);
      }
      // e o texto das 5 não liga nem desliga a GUC do sistema
      for (const f of CINCO) {
        const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [f.sig])).s;
        expect(src, f.sig).not.toMatch(/kanban_sistema/);
      }
    });
  });

  it("execute_revogado: as 5 RPCs seguem chamáveis só por authenticated (nem anon nem PUBLIC) e os helpers do conferente seguem sem EXECUTE", async () => {
    await withTx(async (c) => {
      await garante(c);
      for (const f of CINCO) {
        const r = (await c.query(PRIV, [f.sig])).rows[0];
        expect(r, f.sig).toEqual({ au: true, an: false, pu: 0 });
      }
      for (const h of ["public._obrig_antes(uuid[])", "public._obrig_depois(jsonb,boolean)"]) {
        const r = (await c.query(PRIV, [h])).rows[0];
        expect(r, h).toEqual({ au: false, an: false, pu: 0 });
      }
    });
  });
});

// ───────────────────────── 4) a migration: registro, ida, volta, guardas ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-pa-pi — a migration e o inverso", () => {
  const md5Cab = (sig: string): { antes: string; depois: string } | null => {
    const cab = ler(MIG);
    const i = cab.indexOf(`--   ${sig}`);
    if (i < 0) return null;
    const trecho = cab.slice(i, i + 400);
    const a = trecho.match(/ANTES\s+([0-9a-f]{32})/);
    const d = trecho.match(/DEPOIS\s+([0-9a-f]{32})/);
    return a && d ? { antes: a[1], depois: d[1] } : null;
  };

  it("registro: o cabeçalho ACCEPTED-MD5 tem o ANTES (o da S3d) e o DEPOIS de cada uma das 5, e o DEPOIS bate com o texto vivo", async () => {
    await withTx(async (c) => {
      await garante(c);
      for (const f of CINCO) {
        const reg = md5Cab(f.sig);
        expect(reg, `cabeçalho de ${f.sig}`).not.toBeNull();
        expect(reg!.antes, f.sig).toBe(f.antes);
        expect(await md5Vivo(c, f.sig), f.sig).toBe(reg!.depois);
        // o 3º elo da cadeia de md5 das suítes da S3d (seg-s3d-helpers) é o mesmo do cabeçalho
        expect(OBRIG_5500_MD5[f.sig], `elo da S3d para ${f.sig}`).toBe(reg!.depois);
      }
      // o conferente (_obrig_depois) também é redefinido aqui: ANTES = o texto da 995000, DEPOIS = o vivo
      const dep = md5Cab("public._obrig_depois(jsonb,boolean)");
      expect(dep, "cabeçalho de _obrig_depois").not.toBeNull();
      expect(dep!.antes).toBe("c9a772b14cc1e7cebc816eefc276cfe7");
      expect(await md5Vivo(c, "public._obrig_depois(jsonb,boolean)")).toBe(dep!.depois);
    });
  });

  it("ida 2× é idempotente; a volta (_down) devolve os 5 textos de antes (md5 da S3d), 2× é no-op; a ida sobre a volta volta ao DEPOIS; o ACL fica", async () => {
    await withTx(async (c) => {
      await garante(c);
      const depois: Record<string, string | null> = {};
      for (const f of CINCO) depois[f.sig] = await md5Vivo(c, f.sig);
      const acl = async (): Promise<unknown[]> => (await c.query("SELECT p.oid::regprocedure::text AS f, p.proacl::text AS a FROM pg_proc p WHERE p.proname IN ('salvar_produto_acabado','salvar_produto_importado','salvar_grade_revenda') AND p.pronamespace = 'public'::regnamespace ORDER BY 1")).rows;
      const aclDepois = await acl();
      await aplica(c, MIG); // 2×
      for (const f of CINCO) expect(await md5Vivo(c, f.sig), f.sig).toBe(depois[f.sig]);
      await aplica(c, DOWN);
      for (const f of CINCO) expect(await md5Vivo(c, f.sig), `${f.sig} depois da volta`).toBe(f.antes);
      expect(await obrigViva(c, ENTRADA)).toBe(false);
      await aplica(c, DOWN); // 2× = no-op
      for (const f of CINCO) expect(await md5Vivo(c, f.sig), f.sig).toBe(f.antes);
      expect(await acl()).toEqual(aclDepois);
      await aplica(c, MIG);
      for (const f of CINCO) expect(await md5Vivo(c, f.sig), `${f.sig} ida sobre a volta`).toBe(depois[f.sig]);
      expect(await acl()).toEqual(aclDepois);
    });
  });

  it("guardas: texto estranho de uma das 5 recusa a ida (obrig9955_fn) e a volta (obrig9955_down), sem mudar nada", async () => {
    await withTx(async (c) => {
      await garante(c);
      // 1) volta: troca o comentário do salvar_grade_revenda por um texto de outra frente (md5 fora do ANTES/DEPOIS)
      const sig = CINCO[4].sig;
      const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [sig])).d;
      await c.query(def.replace("PERFORM public._salvar_grade_revenda_core(", "PERFORM 1; -- outra frente\n  PERFORM public._salvar_grade_revenda_core("));
      const estranho = await md5Vivo(c, sig);
      await c.query("SAVEPOINT g1");
      await expect(aplica(c, DOWN)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig9955_down") });
      await c.query("ROLLBACK TO SAVEPOINT g1");
      expect(await md5Vivo(c, sig)).toBe(estranho);
      // 2) ida: mesma coisa sobre o texto de ANTES trocado
      await c.query("SAVEPOINT g2");
      await expect(aplica(c, MIG)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig9955_fn") });
      await c.query("ROLLBACK TO SAVEPOINT g2");
      expect(await md5Vivo(c, sig)).toBe(estranho);
    });
  });

  it("sem a 995000 a ida recusa (obrig9955_dep): a conferência não existe", async () => {
    await withTx(async (c) => {
      await garante(c);
      await dropObrigSePreciso(c); // tira 995500 e 995000 (e as de cima, se houver)
      expect(await existe(c, "public._obrig_antes(uuid[])")).toBe(false);
      await c.query("SAVEPOINT g3");
      await expect(aplica(c, MIG)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig9955_dep") });
      await c.query("ROLLBACK TO SAVEPOINT g3");
    });
  });

  it("elo_s3d: a cadeia de md5 das suítes da S3d tem o 3º elo (a 995500) e voltaObrig5500SePreciso devolve o texto da S3d (LIFO: a ida e o _down da S3d só aceitam o texto dela)", async () => {
    await withTx(async (c) => {
      await garante(c);
      for (const f of CINCO) {
        const s3d = S3D_MD5[f.sig];
        expect(s3d.depois, `o ANTES da 995500 é o DEPOIS da S3d: ${f.sig}`).toBe(f.antes);
        expect(md5OuSucessorS3d(f.sig, s3d.antes), f.sig).toEqual([s3d.antes, s3d.depois, OBRIG_5500_MD5[f.sig]]);
        expect(await md5Vivo(c, f.sig), `vivo ${f.sig}`).toBe(OBRIG_5500_MD5[f.sig]);
      }
      await voltaObrig5500SePreciso(c);
      expect(await obrigViva(c, ENTRADA)).toBe(false);
      for (const f of CINCO) expect(await md5Vivo(c, f.sig), `depois de voltar ${f.sig}`).toBe(S3D_MD5[f.sig].depois);
      await voltaObrig5500SePreciso(c); // 2× = no-op
      expect(await obrigViva(c, ENTRADA)).toBe(false);
    });
  });

  it("harness: dropObrigSePreciso desfaz a 995500 (pelo _down) ANTES do _down_drop da 995000, e a 995000 sai inteira em seguida", async () => {
    await withTx(async (c) => {
      await garante(c);
      expect(await obrigViva(c, ENTRADA)).toBe(true);
      await dropObrigSePreciso(c);
      expect(await obrigViva(c, ENTRADA)).toBe(false);
      for (const f of CINCO) expect(await md5Vivo(c, f.sig), f.sig).toBe(f.antes);
      expect(await existe(c, "public._obrig_antes(uuid[])")).toBe(false);
    });
  });

  it("_down_drop da 995000 recusa enquanto a 995500 estiver viva (as 5 citam os helpers) e passa depois do _down da 995500", async () => {
    await withTx(async (c) => {
      await garante(c);
      const drop995 = "supabase/rollback/20261231995000_obrig_trava_rpcs_down_drop.sql";
      await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "995700" || e.id === "996000" || e.id === "997000" || e.id === "997500" || e.id === "998000" || e.id === "998500" || e.id === "998600" || e.id === "998700")); // a recusa abaixo é só da 995500 (a 995700 também cita os helpers e sai antes, em LIFO)
      await aplica(c, "supabase/rollback/20261231995000_obrig_trava_rpcs_down.sql").catch(() => undefined);
      await c.query("SAVEPOINT g4");
      await expect(aplica(c, drop995)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig995_down_drop") });
      await c.query("ROLLBACK TO SAVEPOINT g4");
      await sem5500(c);
      await aplica(c, drop995);
      expect(await existe(c, "public._obrig_depois(jsonb,boolean)")).toBe(false);
    });
  });

  it("arquivos: 1 BEGIN/COMMIT, nenhum \\i, ERRCODE P0001, só ASCII nas mensagens novas, nenhum DROP, e o cabeçalho registra a trava dura da grade da revenda (a regra 3 volta por argumento novo)", () => {
    for (const rel of [MIG, DOWN]) {
      const s = ler(rel);
      expect(s.match(/^BEGIN;$/gm)?.length, rel).toBe(1);
      expect(s.match(/^COMMIT;$/gm)?.length, rel).toBe(1);
      expect(s, rel).not.toMatch(/^\\i /m);
      expect(s, rel).not.toMatch(/\bDROP\s+(FUNCTION|TRIGGER|TABLE|COLUMN)\b/i);
      for (const m of s.matchAll(/RAISE EXCEPTION '([^']*)'/g)) {
        if (!/obrig9955/.test(m[1])) continue;
        expect(/^[\x20-\x7e]*$/.test(m[1]), `${rel}: ${m[1]}`).toBe(true);
      }
    }
    const s = ler(MIG);
    expect(s).toMatch(/trava dura/i);
    expect(s).toMatch(/argumento novo/i);
    expect(s).toMatch(/Lista tipo Excel/i);
  });
});

// ───────────────────────── 5) o conferente do Sheet continua igual ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-pa-pi — o núcleo do Sheet segue com a regra 3", () => {
  it("nucleo_segue_igual: o Salvar do Sheet (salvar_card_planejamento) não mudou: o mesmo card comprado salva só a categoria com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      const { card } = await preparaCard(c, "revenda", ["categoria_definida", "ncm_preenchido"]);
      const k = await criarCategoriaComGrupo(c, "A");
      await salvarNucleo(c, card, { header: { categoria_principal_id: k.cat } });
      expect(await campo(c, card, "categoria_principal_id")).toBe(k.cat);
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });
});
