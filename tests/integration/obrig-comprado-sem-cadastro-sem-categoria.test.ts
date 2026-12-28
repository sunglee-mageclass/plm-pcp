/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — PROVA PENDENTE da revisão final: o card COMPRADO (revenda = Produto Acabado, importado = Produto Importado) com o PREÇO obrigatório, SEM cadastro do produto e
 * com a CATEGORIA vazia. Como a pessoa sai desse caso pelo caminho REAL da tela?
 *
 * A ordem de chamadas do Salvar do Sheet (src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts, lida para escrever este teste):
 *   (1) :794-801   `salvar_card_comprado_com_preco` (núcleo + `_preco` numa transação) — recusa `card_sem_produto_comprado` (o banco confere o produto ANTES de gravar qualquer coisa);
 *   (2) :803-816   CAMINHO DE VOLTA: refaz `salvar_card_planejamento` SEM `_preco`, com o cabeçalho só do que MUDOU (`headerNucleoSemPreco`: o preço conta como NÃO cumprido);
 *   (3) :939-952   (revenda) / :1000-1013 (importado) auto-criação do cadastro (`criar_produto_no_card`) SÓ `if (grupoId && d.categoria_principal_id)`; sem Categoria o passo nem roda;
 *   (4) :1029,:1779-1788 `gravarPrecoSeparado`: importado sem cadastro lança "Crie o cadastro no Produto Importado antes de definir o preço." (`produtos_importados` vazio); revenda sem cadastro não tem `revendaCongelada`,
 *                  então `montarPrecoComprado` devolve SEM_PRECO e não há o que chamar.
 * Duas saídas (as DUAS exercitadas aqui; o Salvar sozinho NÃO sai, e nenhuma das duas é avisada pela tela):
 *   • Produto Acabado (só ele): o botão "Criar produto acabado" (`useRevendaPlanejamento.ts:122-163`, `RevendaSetores.tsx:296-306`) cria o cadastro com a Categoria do RASCUNHO (ainda não salva) e liga ao card na mesma
 *     transação (`criar_produto_no_card`); com o cadastro de pé, o Salvar seguinte é o (1) e passa. O Importado NÃO tem esse botão (o único `criarProdutoNoCard` fora do Salvar é o da revenda).
 *   • Os dois (exercitado aqui só no Importado, o que não tem botão): MOVER O CARD para uma coluna ANTES da que exige o Preço (arrastar no quadro do Desenvolvimento: `UPDATE modelos.status_desenvolvimento` com a chave do kanban desligada, ou `kanban_mover` com ela ligada; no Sheet,
 *     "Mover para…"). Lá o Preço não é exigido: o Salvar do caminho de volta passa, o cadastro nasce, o preço grava, e o card volta à coluna de origem (agora com o Preço cumprido).
 *
 * Cada caso: txn nova (`withTx`, BEGIN…ROLLBACK), SÓ na cópia local. O que cada teste afirma é o que o BANCO responde a cada chamada da ordem acima; a decisão de cada passo da tela vem do código lido (acima).
 */
import { describe, it, expect, vi } from "vitest";
import type { Client } from "pg";
// a conferência PURA da tela (`conferirCardDepoisDeCriarCadastro`) é rodada aqui com os valores que o BANCO devolveu; o módulo importa o cliente do Supabase, que não é usado por ela
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { conferirCardDepoisDeCriarCadastro } from "@/components/planejamento/planejamento-detail/cadastro-antes-do-preco";
import { hasDb, withTx, um, ehBancoLocal, semJwt } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import {
  OBRIG_FILA, T, U_COMUM, criarCard, criarCategoriaComGrupo, entraComo, fechaPosicao, ligaModulosComprados, obrigViva, prepararLoja, rpc, salvarNucleo, tabelaProduto, vencerMarcador,
  type OrigemComprada,
} from "./obrig-helpers";

const RODA = hasDb && ehBancoLocal();
const MIG = "supabase/migrations/20261231998900_obrig_preco_comprado_card.sql";
const ENTRADA = OBRIG_FILA.find((e) => e.id === "998900")!;
const FIXO_VAREJO = { tocar_varejo: true, preco_varejo_fixo: 150 };
const NOME: Record<OrigemComprada, string> = { revenda: "Produto Acabado (revenda)", importado: "Produto Importado" };
const FAMILIA: Record<OrigemComprada, "pa" | "pi"> = { revenda: "pa", importado: "pi" };
const j = (v: unknown): string | null => (v === undefined || v === null ? null : JSON.stringify(v));

/** A 998900 viva nesta txn (se a cópia ainda não a tem, o harness a aplica dentro da txn — mesmo molde de `obrig-preco-comprado.test.ts`). */
async function garante(c: Client): Promise<void> {
  exigeBancoLocal();
  if (!(await obrigViva(c, ENTRADA))) {
    await aplicarArquivo(c, MIG);
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
    await c.query("SET LOCAL check_function_bodies = on");
  }
}
/** Quem salva o card (U_COMUM) ganha a permissão de PREÇO (editar `criacao_planejamento:preco_venda`): o `prepararLoja` não a dá. */
async function darPreco(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query("DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = 'criacao_planejamento:preco_venda'", [U_COMUM]);
    await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_planejamento:preco_venda', true, true)", [U_COMUM, T]);
  });
}

/** Loja com o PREÇO exigido a partir de `em_modelagem` (nível 2 do comprado) e um card comprado SEM cadastro do produto, SEM Categoria e já "antigo" (a isenção de criação só vale nas portas `_inicial`). */
async function palco(c: Client, origem: OrigemComprada, kanbanAuto = false): Promise<{ card: string; cat: { grupo: string; cat: string } }> {
  await garante(c);
  await ligaModulosComprados(c);
  await prepararLoja(c, { permitidos: ["preco_venda_preenchido"], colunas: {}, colunasComprado: { preco_venda_preenchido: "em_modelagem" }, kanbanAuto });
  await darPreco(c);
  const cat = await criarCategoriaComGrupo(c, `sem-cadastro ${origem}`);
  const card = await criarCard(c, { origem }); // sem a linha em produtos_acabados / produtos_importados e sem categoria_principal_id
  await vencerMarcador(c, card);
  return { card, cat };
}

/** (1) `salvar_card_comprado_com_preco` com o `rev` atual, como a tela chama no card existente com preço a gravar. */
async function salvarComPreco(c: Client, card: string, header: Record<string, unknown> | null, preco: unknown, revBase?: number): Promise<any> {
  const rev = revBase ?? (await um<{ rev: number }>(c, "SELECT rev FROM public.modelos WHERE id = $1", [card])).rev;
  return rpc(c, "public.salvar_card_comprado_com_preco($1::uuid, $2::jsonb, $3::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, $4::jsonb)", [card, j(header), rev, j(preco)]);
}
/** (3) `criar_produto_no_card` com os `_dados` que a tela monta (nome, grupo e categoria; `ref` só se o card já tem — aqui o card nasce sem REF). */
const criarCadastro = (c: Client, origem: OrigemComprada, card: string, dados: Record<string, unknown>): Promise<any> =>
  rpc(c, "public.criar_produto_no_card($1, $2::uuid, $3::jsonb)", [FAMILIA[origem], card, JSON.stringify(dados)]);

/** O quadro do Desenvolvimento com a chave do kanban DESLIGADA: grava `modelos.status_desenvolvimento` direto, como `authenticated` (RLS + a trava das gravações diretas), num SAVEPOINT. */
async function mudarStatusComoUsuario(c: Client, card: string, status: string): Promise<void> {
  await entraComo(c, U_COMUM);
  await c.query("SAVEPOINT obrig_status");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query("UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [card, status]);
    expect(r.rowCount, "o UPDATE do quadro achou o card").toBe(1);
    await fechaPosicao(c);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT obrig_status");
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT obrig_status");
    await c.query("RELEASE SAVEPOINT obrig_status");
    throw e;
  }
}

interface Foto { categoria: string | null; obs: string | null; preco: string | null; cadastros: number }
async function foto(c: Client, origem: OrigemComprada, card: string): Promise<Foto> {
  const m = await um<{ categoria: string | null; obs: string | null; preco: string | null }>(
    c, "SELECT categoria_principal_id::text AS categoria, observacoes_gerais AS obs, preco_venda::text AS preco FROM public.modelos WHERE id = $1", [card],
  );
  const n = await um<{ n: string }>(c, `SELECT count(*) AS n FROM public.${tabelaProduto(origem)} WHERE modelo_id = $1`, [card]);
  return { ...m, cadastros: Number(n.n) };
}
const SEM_NADA: Foto = { categoria: null, obs: null, preco: null, cadastros: 0 };

describe.skipIf(!RODA)("obrig-comprado-sem-cadastro-sem-categoria — Preço obrigatório, card comprado sem cadastro do produto e sem Categoria", () => {
  for (const origem of ["revenda", "importado"] as const) {
    it(`so_o_salvar_nao_sai (${NOME[origem]}): as chamadas do Salvar, na ordem da tela, dão em nada — (1) card_sem_produto_comprado; (2) o núcleo sem _preco recusa QUALQUER mudança de cabeçalho (inclusive a Categoria, também para o super admin); (3) sem Categoria a tela não cria o cadastro e o banco recusa; nada grava`, async () => {
      await withTx(async (c) => {
        const { card, cat } = await palco(c, origem);
        expect(await foto(c, origem, card)).toEqual(SEM_NADA);

        // (1) a tela manda núcleo + `_preco` (com a Categoria e uma observação junto): o banco confere o cadastro ANTES de gravar qualquer coisa
        await expect(salvarComPreco(c, card, { categoria_principal_id: cat.cat, observacoes_gerais: "x" }, FIXO_VAREJO)).rejects.toMatchObject({
          code: "P0001", message: expect.stringContaining("card_sem_produto_comprado"),
        });
        expect(await foto(c, origem, card)).toEqual(SEM_NADA);

        // (2) CAMINHO DE VOLTA: o núcleo SEM `_preco`, só com o que mudou. O Preço (exigido) continua vazio no banco: a Categoria sozinha, outra mudança qualquer e as duas juntas voltam `obrigatorios_faltando`
        const falta = { code: "P0001", message: expect.stringMatching(/^obrigatorios_faltando: .*preco_venda_preenchido/) };
        await expect(salvarNucleo(c, card, { header: { categoria_principal_id: cat.cat } })).rejects.toMatchObject(falta);
        await expect(salvarNucleo(c, card, { header: { observacoes_gerais: "x" } })).rejects.toMatchObject(falta);
        await expect(salvarNucleo(c, card, { header: { categoria_principal_id: cat.cat, observacoes_gerais: "x" } })).rejects.toMatchObject(falta);
        await expect(salvarNucleo(c, card, { header: { categoria_principal_id: cat.cat }, como: "super" })).rejects.toMatchObject(falta);
        expect(await foto(c, origem, card)).toEqual(SEM_NADA);
        // o Salvar que não muda nada do cabeçalho passa (no-op), mas aí a tela cai em (3) sem Categoria: nada a criar
        await expect(salvarNucleo(c, card, { header: {} })).resolves.toMatchObject({ modelo_id: card });

        // (3) a auto-criação só roda com Categoria (`if (grupoId && d.categoria_principal_id)`); a RPC, chamada sem ela, recusa
        await expect(criarCadastro(c, origem, card, { nome: "ITEST sem categoria" })).rejects.toMatchObject({ code: "P0001", message: "Informe grupo e categoria do produto." });
        // (4) sem cadastro não há o que `gravarPrecoSeparado` chame (importado: lança antes de qualquer RPC; revenda: SEM_PRECO)
        expect(await foto(c, origem, card)).toEqual(SEM_NADA);
      });
    });
  }

  it("saida_pa_botao_criar_produto (Produto Acabado): a pessoa escolhe a Categoria no rascunho, clica em 'Criar produto acabado' (criar_produto_no_card com a Categoria AINDA NÃO salva) e o Salvar seguinte (núcleo + _preco, Categoria junto) PASSA: Categoria, preço e cadastro ficam gravados", async () => {
    await withTx(async (c) => {
      const { card, cat } = await palco(c, "revenda");
      // o Salvar direto continua sem saída (prova de controle: sem o botão, o mesmo Salvar de depois recusa)
      await expect(salvarComPreco(c, card, { categoria_principal_id: cat.cat }, FIXO_VAREJO)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("card_sem_produto_comprado") });

      // o botão (`useRevendaPlanejamento.criarProdutoAcabado`): grupo e categoria vêm do rascunho; a RPC cria o cadastro JÁ LIGADO ao card, sem a Categoria estar salva no card
      const produto = await criarCadastro(c, "revenda", card, { nome: "ITEST sem cadastro", grupo_id: cat.grupo, categoria_id: cat.cat });
      expect(typeof produto).toBe("string");
      expect(await foto(c, "revenda", card)).toEqual({ ...SEM_NADA, cadastros: 1 }); // o botão não gravou a Categoria nem o preço no card

      // o Salvar (agora com o cadastro de pé): `salvar_card_comprado_com_preco` grava Categoria e preço NA MESMA transação; o banco julga o Preço já gravado, então não falta nada
      await expect(salvarComPreco(c, card, { categoria_principal_id: cat.cat }, FIXO_VAREJO)).resolves.toMatchObject({ modelo_id: card });
      const depois = await foto(c, "revenda", card);
      expect(depois.categoria).toBe(cat.cat);
      expect(Number(depois.preco)).toBe(150);
      expect(depois.cadastros).toBe(1);
      const fixo = await um<{ fx: string | null }>(c, "SELECT preco_varejo_fixo::text AS fx FROM public.produtos_acabados WHERE id = $1", [produto]);
      expect(Number(fixo.fx)).toBe(150);
      // e o card, com o Preço cumprido, salva outras coisas pelo núcleo comum
      await expect(salvarNucleo(c, card, { header: { observacoes_gerais: "depois do preço" } })).resolves.toMatchObject({ modelo_id: card });
    });
  });

  // O Produto Importado não tem o botão: a ordem real do Salvar acima, (1)→(2), pára no núcleo do caminho de volta (`obrigatorios_faltando: preço`) ANTES da auto-criação (3), e o preço depende do cadastro (4). A saída é
  // sair da coluna que exige o Preço: mover o card para uma coluna anterior, salvar ali (a tela refaz (1)→(4) sem recusa), e voltar. Sem o aviso de que esse é o caminho, o Salvar sozinho é um BECO para quem não souber.
  // Os dois modos do quadro: chave do kanban DESLIGADA (o quadro grava `status_desenvolvimento` direto, `criacao.desenvolvimento.tsx:671-675`) e LIGADA (`kanban_mover`).
  for (const auto of [false, true]) {
    it(`saida_pi_voltar_coluna (Produto Importado, kanban ${auto ? "automático" : "manual"}): mover o card para antes da coluna que exige o Preço destrava — Categoria salva, cadastro criado, preço gravado; e o card volta para a coluna de origem`, async () => {
      await withTx(async (c) => {
        const { card, cat } = await palco(c, "importado", auto);
        const status = async () => (await um<{ s: string }>(c, "SELECT status_desenvolvimento AS s FROM public.modelos WHERE id = $1", [card])).s;
        expect(await status()).toBe("em_modelagem");
        // na coluna que exige o Preço o Salvar não sai (as recusas da prova 1, aqui só a que a tela mostra: a Categoria sozinha)
        await expect(salvarNucleo(c, card, { header: { categoria_principal_id: cat.cat } })).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/^obrigatorios_faltando: .*preco_venda_preenchido/) });

        // mover para trás: o limite do card vale para a coluna de DESTINO, e `em_negociacao` não exige o Preço
        if (auto) await rpc(c, "public.kanban_mover($1::uuid, $2::text)", [card, "em_negociacao"]);
        else await mudarStatusComoUsuario(c, card, "em_negociacao");
        expect(await status()).toBe("em_negociacao");

        // o Salvar do Sheet, agora SEM recusa, na ordem da tela: (1) card_sem_produto_comprado; (2) núcleo sem `_preco` com a Categoria; (3) criar_produto_no_card; (4) preço pelo passo separado
        await expect(salvarComPreco(c, card, { categoria_principal_id: cat.cat }, FIXO_VAREJO)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("card_sem_produto_comprado") });
        await expect(salvarNucleo(c, card, { header: { categoria_principal_id: cat.cat } })).resolves.toMatchObject({ modelo_id: card });
        const produto = await criarCadastro(c, "importado", card, { nome: "ITEST sem cadastro", grupo_id: cat.grupo, categoria_id: cat.cat });
        await rpc(c, "public.salvar_precos_fixo_produto_importado($1::uuid, false, NULL, true, $2::numeric)", [produto, 150]); // `gravarPrecoSeparado` (importado)
        const meio = await foto(c, "importado", card);
        expect(meio.categoria).toBe(cat.cat);
        expect(Number(meio.preco)).toBe(150);
        expect(meio.cadastros).toBe(1);

        // de volta à coluna de origem: o Preço já está gravado, então o limite deixa passar
        if (auto) await rpc(c, "public.kanban_mover($1::uuid, $2::text)", [card, "em_modelagem"]);
        else await mudarStatusComoUsuario(c, card, "em_modelagem");
        expect(await status()).toBe("em_modelagem");
        await expect(salvarNucleo(c, card, { header: { observacoes_gerais: "de volta com o preço" } })).resolves.toMatchObject({ modelo_id: card });
      });
    });
  }

  // CORREÇÃO 2 (Deploy E, achado da revisão final): a tela agora CRIA O CADASTRO ANTES do Salvar (Categoria do rascunho) quando o Preço é exigido e o card comprado não tem cadastro; depois segue o caminho com preço.
  // `revAntes` = o `rev` que a tela congelou ANTES de criar o cadastro. Criar o cadastro SOBE o `rev` do card SÓ quando o vínculo escreve a REF no card (card sem REF: +1; card que já tinha REF: +0 — medido aqui, nos 3 casos);
  // com o `rev` velho o Salvar dá P0409. A tela relê o `rev` DEPOIS de criar e só o aceita se a REF do card for a do produto E o `rev` for EXATAMENTE o esperado para o caso (`conferirCardDepoisDeCriarCadastro`: +0 com REF no card, +1 sem); qualquer outro valor é
  // outra pessoa salvando no meio e volta ao P0409 de verdade.
  const refs = async (c: Client, origem: OrigemComprada, card: string) =>
    (await um<{ card: string | null; produto: string | null }>(c, `SELECT m.ref AS card, p.ref AS produto FROM public.modelos m LEFT JOIN public.${tabelaProduto(origem)} p ON p.modelo_id = m.id WHERE m.id = $1`, [card]));
  const revDe = async (c: Client, card: string): Promise<number> => (await um<{ rev: number }>(c, "SELECT rev FROM public.modelos WHERE id = $1", [card])).rev;
  /** Os 3 jeitos de a REF chegar: o card já tem uma; não tem e a pessoa nada digitou (o produto gera a dele); não tem e a pessoa digitou no rascunho (a tela manda a digitada em `criar_produto_no_card`). `delta` = quanto o `rev` sobe. */
  const CASOS_REF = [
    { id: "sem REF no card", cardRef: null, refDigitada: null, delta: 1 },
    { id: "COM REF no card", cardRef: "ITEST-REF-FIXA", refDigitada: null, delta: 0 },
    { id: "REF digitada no rascunho", cardRef: null, refDigitada: "ITEST-REF-DIGITADA", delta: 1 },
  ] as const;
  const poRef = async (c: Client, card: string, ref: string): Promise<void> => semJwt(c, async () => {
    await c.query("SET LOCAL session_replication_role = replica");
    await c.query("UPDATE public.modelos SET ref = $2 WHERE id = $1", [card, ref]);
    await c.query("SET LOCAL session_replication_role = origin");
  });
  for (const origem of ["revenda", "importado"] as const) {
    for (const k of CASOS_REF) {
      it(`nova_ordem_da_tela (${NOME[origem]}, ${k.id}): cria o cadastro pela Categoria do rascunho; o rev sobe EXATAMENTE ${k.delta}; o Salvar com o rev congelado ANTES dá P0409 (quando sobe) e com o rev relido DEPOIS passa — Categoria, preço e cadastro gravados, REF do card = REF do produto`, async () => {
        await withTx(async (c) => {
          const { card, cat } = await palco(c, origem);
          if (k.cardRef) await poRef(c, card, k.cardRef);
          const revAntes = await revDe(c, card);
          // sem cadastro, o Salvar com preço continua recusado (é o que a tela evita criando antes o cadastro)
          await expect(salvarComPreco(c, card, { categoria_principal_id: cat.cat }, FIXO_VAREJO, revAntes)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("card_sem_produto_comprado") });

          const ref = k.cardRef ?? k.refDigitada; // a tela manda a REF que o card já tem, ou a digitada
          const produto = await criarCadastro(c, origem, card, { nome: "ITEST sem cadastro", grupo_id: cat.grupo, categoria_id: cat.cat, ...(ref ? { ref } : {}) });
          expect(typeof produto).toBe("string");
          const revDepois = await revDe(c, card);
          expect(revDepois - revAntes, `o rev sobe ${k.delta} (${k.id})`).toBe(k.delta);
          if (k.delta > 0) {
            await expect(salvarComPreco(c, card, { categoria_principal_id: cat.cat }, FIXO_VAREJO, revAntes)).rejects.toMatchObject({ code: "P0409" });
          }

          // a conferência da tela (REF do card = REF do produto E rev esperado) aceita EXATAMENTE o que o banco produziu
          const lido = await refs(c, origem, card);
          expect(conferirCardDepoisDeCriarCadastro({ revCongelado: revAntes, revRelido: revDepois, cardTinhaRef: !!k.cardRef, refCard: lido.card, refProduto: lido.produto })).toBe(revDepois);
          // a tela segue com o rev RELIDO depois da criação
          await expect(salvarComPreco(c, card, { categoria_principal_id: cat.cat }, FIXO_VAREJO, revDepois)).resolves.toMatchObject({ modelo_id: card });
          const depois = await foto(c, origem, card);
          expect(depois.categoria).toBe(cat.cat);
          expect(Number(depois.preco)).toBe(150);
          expect(depois.cadastros).toBe(1);
          const r = await refs(c, origem, card);
          expect(r.card, "a REF do card é a do produto").toBe(r.produto);
          expect(r.card).not.toBeNull();
          if (ref) expect(r.card).toBe(ref);
        });
      });
    }

    // I-1 (revisão forte): OUTRA PESSOA grava a REF do card (e outro campo) ENTRE a leitura da REF e a criação do cadastro. O card já tem REF na hora da criação: o vínculo não copia nada (+0) e o "+1" dela se passaria pelo
    // da criação; o card e o produto ficam com REFs DIFERENTES. A conferência da tela (REF do card = REF do produto) recusa: P0409 de verdade, e o Salvar com o rev congelado também dá P0409.
    it(`outra_pessoa_grava_a_REF_no_meio (${NOME[origem]}): rev relido = congelado + 1 (parece o da criação), mas a REF do card ≠ a do produto — a conferência recusa (P0409) e o Salvar com o rev congelado também`, async () => {
      await withTx(async (c) => {
        const { card, cat } = await palco(c, origem);
        const revCongelado = await revDe(c, card); // a tela congelou o rev; lerRefDoCard devolveu VAZIO (o card não tinha REF)
        // a outra pessoa grava a REF e mais um campo ANTES da criação
        await semJwt(c, async () => { await c.query("UPDATE public.modelos SET ref = 'REF-DA-OUTRA', observacoes_gerais = 'da outra pessoa' WHERE id = $1", [card]); });
        // a tela cria o cadastro como leu a REF (vazia): sem `ref` nos dados
        await criarCadastro(c, origem, card, { nome: "ITEST sem cadastro", grupo_id: cat.grupo, categoria_id: cat.cat });
        const revRelido = await revDe(c, card);
        const lido = await refs(c, origem, card);
        expect(revRelido, "o rev relido PARECE o esperado (+1) — a conta de rev sozinha deixaria passar").toBe(revCongelado + 1);
        expect(lido.card).toBe("REF-DA-OUTRA");
        expect(lido.produto, "o produto gerou a REF dele").not.toBe(lido.card);
        expect(conferirCardDepoisDeCriarCadastro({ revCongelado, revRelido, cardTinhaRef: false, refCard: lido.card, refProduto: lido.produto })).toBeNull();
        // e o banco, com o rev congelado, não deixa passar por cima da gravação alheia
        await expect(salvarComPreco(c, card, { categoria_principal_id: cat.cat, observacoes_gerais: "rascunho velho" }, FIXO_VAREJO, revCongelado)).rejects.toMatchObject({ code: "P0409" });
      });
    });

    // OUTRA PESSOA grava o card ENTRE o congelamento do rev e a criação do cadastro: o rev relido não é o esperado (a tela vira P0409 de verdade). Prova no banco: o rev de depois NÃO bate com o esperado em nenhum dos 2 casos de REF,
    // e salvar com o rev congelado dá P0409 (o Salvar não passa por cima da gravação alheia).
    for (const comRef of [false, true]) {
      it(`outra_pessoa_grava_no_meio (${NOME[origem]}, card ${comRef ? "COM" : "SEM"} REF): o rev relido depois da criação NÃO é o esperado (congelado + ${comRef ? 0 : 1}) e o Salvar com o rev congelado dá P0409`, async () => {
        await withTx(async (c) => {
          const { card, cat } = await palco(c, origem);
          if (comRef) await poRef(c, card, "ITEST-REF-FIXA");
          const revCongelado = await revDe(c, card);
          const esperado = revCongelado + (comRef ? 0 : 1);
          // a outra pessoa grava o card (o rev sobe por gatilho)
          await semJwt(c, async () => { await c.query("UPDATE public.modelos SET observacoes_gerais = 'outra pessoa' WHERE id = $1", [card]); });
          expect(await revDe(c, card), "a gravação alheia sobe o rev").toBeGreaterThan(revCongelado);
          await criarCadastro(c, origem, card, { nome: "ITEST sem cadastro", grupo_id: cat.grupo, categoria_id: cat.cat, ...(comRef ? { ref: "ITEST-REF-FIXA" } : {}) });
          const relido = await revDe(c, card);
          expect(relido, "o rev relido NÃO bate com o esperado: a tela não o aceita").not.toBe(esperado);
          await expect(salvarComPreco(c, card, { categoria_principal_id: cat.cat }, FIXO_VAREJO, revCongelado)).rejects.toMatchObject({ code: "P0409" });
        });
      });
    }
  }
});
