/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 3C (banco): o que NÃO pode travar.
 * A trava só vale onde a pessoa EDITA a ficha do card (Salvar do Sheet, produto, grade da revenda, M.O., BOM, equipe). Tudo o que o sistema ou outra tela faz sobre o mesmo card segue passando,
 * mesmo com o NCM exigido vazio e o card numa coluna exigida: preço fixo e markup do comprado, Exportar, o que o sistema grava sozinho (lançar, fechar/reabrir custo e Lacrado, aprovar M.O., peça de teste,
 * grade programada, Plan. Tecido, Mural, Replicar, CAD, Explosão sem enviar, CQ).
 *
 * Duas camadas: (1) ESTRUTURAL, para TODAS as RPCs da lista — nenhuma delas chega, direta ou indiretamente (pelo texto das funções do banco), a um wrapper que confere nem aos helpers do conferente; é o que prova
 * que elas "não podem travar", sem precisar montar o cenário de cada uma; (2) FUNCIONAL, gravando de verdade com o NCM vazio: preços, Exportar, fechar/reabrir custo e Lacrado e (M-1, rodada de correção 1) as que o sistema grava sozinho
 * (aprovar M.O., grade programada, peça teste, lançar, replicar Produto Acabado e as demais que se montaram sem passar de ~40 linhas de dados; a lista das que ficaram só com a prova estrutural está no fim do arquivo).
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, um, ehBancoLocal } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { OBRIG_FILA, T, U_SUPER, criarCadastros, criarCardComprado, criarCard, criarServico, darVerCustos, entraComo, ligaModulosComprados, obrigViva, prepararLoja, produtoDoCard, rpc, tabelaProduto } from "./obrig-helpers";

const RODA = hasDb && ehBancoLocal();
const MIGS = ["supabase/migrations/20261231995000_obrig_trava_rpcs.sql", "supabase/migrations/20261231995500_obrig_trava_pa_pi.sql", "supabase/migrations/20261231995700_obrig_portas_criacao.sql"];
const E5700 = OBRIG_FILA.find((e) => e.id === "995700")!;

async function garante(c: Client): Promise<void> {
  exigeBancoLocal();
  const ok = await obrigViva(c, E5700);
  const wrapperNovo = (await um<{ v: boolean }>(c, "SELECT pg_get_functiondef(to_regprocedure('public.salvar_modelo_servico_mo(uuid,jsonb)')) ~ '_obrig_antes' AS v")).v;
  if (ok && wrapperNovo) return;
  for (const m of MIGS) await aplicarArquivo(c, m);
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
}
const NCM_LOJA = { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: "em_modelagem" }, colunasComprado: { ncm_preenchido: "em_modelagem" } };
async function prepara(c: Client): Promise<void> {
  await garante(c);
  await ligaModulosComprados(c);
  await prepararLoja(c, NCM_LOJA);
  await darVerCustos(c);
  await entraComo(c, null);
  await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]); // o super admin atua na loja do card (como a `comoUsuario` do harness)
}
const campo = async (c: Client, id: string, col: string): Promise<any> => (await um<{ v: any }>(c, `SELECT "${col}" AS v FROM public.modelos WHERE id = $1`, [id])).v;

/** As RPCs da lista "o que não pode travar" (nome simples; a assinatura mora no banco). */
const PASSA = [
  "salvar_precos_fixo_produto_acabado", "salvar_precos_fixo_produto_importado", "salvar_markups_produto_acabado", // preço do comprado
  "exportar_salvar_produtos", // Exportar (D5)
  "lancar_modelo", "fechar_custo", "reabrir_custo", "fechar_lacrado", "reabrir_lacrado", "aprovar_servico_mo", "salvar_peca_teste", "salvar_grade_programada", "salvar_plan_tecido_cards",
  "mural_decidir_troca", "replicar_produtos_acabados", "salvar_cad_completo", "salvar_explosao", "salvar_cq",
];
/** O que NENHUM deles pode alcançar: os wrappers que conferem, as portas, o núcleo e os helpers do conferente. */
const CONFEREM = [
  "salvar_card_planejamento", "salvar_card_planejamento_inicial", "salvar_produto_acabado", "salvar_produto_importado", "salvar_grade_revenda", "salvar_modelo_servico_mo", "salvar_modelo_bom", "salvar_colaboradores_iniciais",
  "salvar_insumos_iniciais", "salvar_modelo_servico_mo_inicial", "salvar_grade_revenda_inicial", // as portas de criação e os insumos iniciais conferem quando o marcador de criação não vale (rodada de correção 1, I-1)
  "_obrig_antes", "_obrig_depois",
];

describe.skipIf(!RODA)("obrig-passa — estrutural: nenhuma RPC da lista chega a um wrapper que confere", () => {
  it("passa_estrutural: as 18 RPCs existem e, seguindo as chamadas entre funções do banco, nenhuma alcança um wrapper que confere nem o conferente", async () => {
    await withTx(async (c) => {
      await garante(c);
      const todas = (await c.query("SELECT p.proname AS n, p.prosrc AS s FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'")).rows as { n: string; s: string }[];
      const porNome = new Map<string, string[]>();
      for (const f of todas) porNome.set(f.n, [...(porNome.get(f.n) ?? []), f.s.replace(/--[^\n]*/g, "")]);
      for (const nome of PASSA) expect(porNome.has(nome), `${nome} existe`).toBe(true);
      const chama = (src: string): string[] => [...porNome.keys()].filter((n) => new RegExp(`(^|[^A-Za-z0-9_])${n}\\s*\\(`).test(src));
      const alcanca = (inicio: string): Set<string> => {
        const visto = new Set<string>([inicio]);
        const fila = [inicio];
        while (fila.length) {
          const f = fila.pop()!;
          for (const src of porNome.get(f) ?? []) for (const g of chama(src)) if (!visto.has(g)) { visto.add(g); fila.push(g); }
        }
        return visto;
      };
      for (const nome of PASSA) {
        const chegou = [...alcanca(nome)].filter((x) => CONFEREM.includes(x));
        expect(chegou, `${nome} alcança quem confere`).toEqual([]);
      }
    });
  });

  it("passa_o_que_confere_e_so_o_que_edita: o grafo de chamadas CONFIRMA que a trava existe onde deve (os wrappers chegam ao conferente), para o teste acima não passar por engano", async () => {
    await withTx(async (c) => {
      await garante(c);
      const r = (await c.query("SELECT p.proname AS n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~ '_obrig_depois\\s*\\(' AND p.proname <> '_obrig_depois' ORDER BY 1")).rows.map((x: { n: string }) => x.n);
      for (const nome of r) expect(CONFEREM, nome).toContain(nome);
      expect(new Set(r).size).toBe(10);
    });
  });
});

describe.skipIf(!RODA)("obrig-passa — funcional: grava com o NCM exigido vazio e o card numa coluna exigida", () => {
  it("passa_preco_comprado: salvar_precos_fixo_produto_acabado, salvar_precos_fixo_produto_importado e salvar_markups_produto_acabado gravam", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const pa = await criarCardComprado(c, "revenda");
      const pi = await criarCardComprado(c, "importado");
      const idPa = await produtoDoCard(c, "revenda", pa);
      const idPi = await produtoDoCard(c, "importado", pi);
      const lePa = async (col: string): Promise<number | null> => { const v = (await um<{ v: string | null }>(c, `SELECT ${col} AS v FROM public.${tabelaProduto("revenda")} WHERE id = $1`, [idPa])).v; return v === null ? null : Number(v); };
      await rpc(c, "public.salvar_precos_fixo_produto_acabado($1::uuid, true, 111.5::numeric, true, 222.5::numeric)", [idPa], "super");
      expect([await lePa("preco_atacado_fixo"), await lePa("preco_varejo_fixo")]).toEqual([111.5, 222.5]);
      await rpc(c, "public.salvar_precos_fixo_produto_importado($1::uuid, true, 33.5::numeric, true, 44.5::numeric)", [idPi], "super");
      expect(Number((await um<{ v: string }>(c, `SELECT preco_atacado_fixo AS v FROM public.${tabelaProduto("importado")} WHERE id = $1`, [idPi])).v)).toBe(33.5);
      await rpc(c, "public.salvar_markups_produto_acabado($1::uuid, 2.5::numeric, 3.5::numeric)", [idPa], "super"); // o markup volta a mandar no preço (o fixo sai)
      expect([await lePa("markup_atacado"), await lePa("markup_varejo")]).toEqual([2.5, 3.5]);
      expect(await campo(c, pa, "ncm")).toBeNull(); // o NCM exigido seguiu vazio: nada travou
    });
  });

  it("passa_exportar: exportar_salvar_produtos mudando o título grava (D5), com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCard(c);
      const rev = await campo(c, card, "rev");
      const r = await rpc(c, "public.exportar_salvar_produtos($1::jsonb)", [JSON.stringify([{ modelo_id: card, rev, campos: { titulo_pagina: "Titulo novo" } }])], "super");
      expect(r).toEqual([expect.objectContaining({ modelo_id: card, status: "salvo" })]);
      expect(await campo(c, card, "titulo_pagina")).toBe("Titulo novo");
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });

  it("passa_sistema: fechar e reabrir o custo, fechar e reabrir o Lacrado gravam com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCard(c);
      await entraComo(c, null);
      await c.query("DELETE FROM public.custo_recalculo_fila WHERE modelo_id = $1", [card]); // sem custo pendente para o fechar_custo aceitar (como o cardNovo do fechamento-travas)
      await rpc(c, "public.fechar_custo($1::uuid)", [card], "super");
      expect(await campo(c, card, "custo_fechado_em")).not.toBeNull();
      await rpc(c, "public.reabrir_custo($1::uuid)", [card], "super");
      expect(await campo(c, card, "custo_fechado_em")).toBeNull();
      await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{\"P\": 5}'::jsonb, 5)", [card]); // o Lacrado exige grade
      await rpc(c, "public.fechar_lacrado($1::uuid, $2::integer)", [card, await campo(c, card, "rev")], "super");
      expect(await campo(c, card, "lacrado")).toBe(true);
      await rpc(c, "public.reabrir_lacrado($1::uuid)", [card], "super");
      expect(await campo(c, card, "lacrado")).toBe(false);
      await entraComo(c, null);
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });
});

// ───────────────────────── M-1: o que o sistema grava sozinho, de verdade, com o NCM exigido vazio ─────────────────────────
describe.skipIf(!RODA)("obrig-passa — funcional (M-1): aprovar M.O., grade programada, peça teste, lançar, replicar", () => {
  /** card interno já numa coluna exigida (em_modelagem) com o NCM exigido vazio */
  const cardPendente = async (c: Client, campos: Record<string, unknown> = {}): Promise<string> => {
    const card = await criarCard(c, { campos });
    expect(await campo(c, card, "ncm")).toBeNull();
    return card;
  };

  it("passa_aprovar_mo: aprovar_servico_mo aprova e reprova a linha de M.O. do card com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await cardPendente(c);
      const serv = await criarServico(c);
      await entraComo(c, null);
      const linha = (await um<{ id: string }>(c, "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) VALUES ($1, $2, $3, 10) RETURNING id", [T, card, serv])).id;
      const aprovado = async () => (await um<{ v: boolean | null }>(c, "SELECT aprovado AS v FROM public.modelo_servico_mo WHERE id = $1", [linha])).v;
      await rpc(c, "public.aprovar_servico_mo($1::uuid, $2::uuid, true, NULL::text)", [card, linha], "super");
      expect(await aprovado()).toBe(true);
      await rpc(c, "public.aprovar_servico_mo($1::uuid, $2::uuid, false, $3::text)", [card, linha, "valor alto"], "super");
      expect(await aprovado()).toBe(false);
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });

  it("passa_grade_programada: salvar_grade_programada grava a grade Programada do card com o NCM exigido vazio (a grade atual não muda)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await cardPendente(c);
      await entraComo(c, null);
      await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{\"P\": 5, \"M\": 5}'::jsonb, 10)", [card]);
      await rpc(c, "public.salvar_grade_programada($1::uuid, $2::jsonb, $3::int)", [card, JSON.stringify([{ variante_numero: 1, grades: { P: 7, M: 8 } }]), await campo(c, card, "rev")], "super");
      const l = (await c.query("SELECT grades, grades_programada AS p FROM public.modelo_grades WHERE modelo_id = $1", [card])).rows[0];
      expect([l.grades, l.p]).toEqual([{ P: 5, M: 5 }, { P: 7, M: 8 }]);
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });

  it("passa_peca_teste: salvar_peca_teste grava a tentativa da peça teste do card com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await cardPendente(c);
      const serv = await criarServico(c);
      await entraComo(c, null);
      await c.query("UPDATE public.categorias_terceirizado SET exige_peca_teste = true WHERE id = $1", [serv]);
      const linha = (await um<{ id: string }>(c, "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) VALUES ($1, $2, $3, 10) RETURNING id", [T, card, serv])).id;
      await rpc(
        c,
        "public.salvar_peca_teste($1::uuid, $2::jsonb, $3::jsonb)",
        [card, JSON.stringify([{ mo_linha_id: linha, categoria_id: serv, tentativas: [{ id: null, numero: 1, data_saida: "2026-12-01" }] }]), JSON.stringify({ tentativas: {}, fornecedor: { [linha]: null } })],
        "super",
      );
      const t = (await c.query("SELECT numero, data_saida::text AS saida FROM public.modelo_peca_teste_tentativas WHERE modelo_id = $1", [card])).rows;
      expect(t).toEqual([{ numero: 1, saida: "2026-12-01" }]);
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });

  it("passa_lancar: lancar_modelo lança (com a M.O. aprovada e a loja sem o módulo Produção) e desfaz o lançamento do card com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await cardPendente(c);
      await entraComo(c, null);
      await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"producao\": false}'::jsonb WHERE tenant_id = $1", [T]); // sem Produção o Lançar não exige o CQ
      await c.query("UPDATE public.modelos SET custo_terceirizados_aprovado = true WHERE id = $1", [card]);
      await rpc(c, "public.lancar_modelo($1::uuid, $2::date, true)", [card, "2026-12-20"], "super");
      expect((await c.query("SELECT lancado, data_lancamento_real::text AS d FROM public.modelos WHERE id = $1", [card])).rows[0]).toEqual({ lancado: true, d: "2026-12-20" });
      await rpc(c, "public.lancar_modelo($1::uuid, NULL::date, false)", [card], "super");
      expect(await campo(c, card, "lancado")).toBe(false);
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });

  it("passa_cad: salvar_cad_completo grava o CAD (as observações do molde) do card com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await cardPendente(c);
      await rpc(c, "public.salvar_cad_completo($1::uuid, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, $2::text, NULL::date)", [card, "Molde conferido"], "super");
      expect((await um<{ v: string }>(c, "SELECT observacoes_molde AS v FROM public.cad WHERE modelo_id = $1", [card])).v).toBe("Molde conferido");
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });

  it("passa_explosao: salvar_explosao grava o 'a separar' do aviamento (Explosão sem enviar) do card com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await cardPendente(c);
      const cad = await criarCadastros(c);
      await entraComo(c, null);
      await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"entrada_saida\": true}'::jsonb WHERE tenant_id = $1", [T]);
      const avi = JSON.stringify([{ aviamento_id: cad.avi1, numero: 1, consumo: 1, quantidade_enviar: 5, quantidade_separar: 10 }]);
      await rpc(c, "public.salvar_cad_completo($1::uuid, '[]'::jsonb, '[]'::jsonb, $2::jsonb, '[]'::jsonb, '{}'::jsonb, NULL::text, NULL::date)", [card, avi], "super");
      const cadId = (await um<{ id: string }>(c, "SELECT id FROM public.cad WHERE modelo_id = $1", [card])).id;
      const r = await rpc(
        c,
        "public.salvar_explosao($1::uuid, '[]'::jsonb, $2::jsonb, '[]'::jsonb, NULL::int, false)",
        [cadId, JSON.stringify([{ aviamento_id: cad.avi1, quantidade_separar: 7, fmt: 1 }])],
        "super",
      );
      expect(r).toMatchObject({ cad_id: cadId });
      expect(Number((await um<{ v: string }>(c, "SELECT quantidade_separar AS v FROM public.cad_aviamentos WHERE cad_id = $1", [cadId])).v)).toBe(7);
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });

  it("passa_replicar: replicar_produtos_acabados replica o Produto Acabado (card numa coluna exigida, NCM vazio) para outra coleção", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const card = await criarCardComprado(c, "revenda");
      const idPa = await produtoDoCard(c, "revenda", card);
      await entraComo(c, null);
      const colecao = (await um<{ id: string }>(c, "INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'ITEST OBR colecao replica') RETURNING id", [T])).id;
      const r = await rpc(c, "public.replicar_produtos_acabados($1::uuid, NULL::uuid, ARRAY[$2]::uuid[])", [colecao, idPa], "super");
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ origem_produto_id: idPa });
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });
});

/*
 * M-1 — o que ficou só com a prova ESTRUTURAL (o grafo de chamadas de cima: nenhuma alcança um wrapper que confere nem o conferente), porque montar a cena passa de ~40 linhas de dados:
 *   • salvar_cq (a CQ confirmada pede o CAD enviado, a fonte de confecção em producao_terceirizados e a grade real por variante);
 *   • salvar_plan_tecido_cards (pede a coleção com OTB, o plano de tecido e a amarração card ↔ plano);
 *   • mural_decidir_troca (pede coleção, 2 subcoleções com data de lançamento, o pedido de troca e a permissão própria do Mural; os testes mural-troca*.test.ts já cobrem a gravação do card).
 * As 7 acima (aprovar M.O., grade programada, peça teste, lançar, CAD, Explosão e replicar) e os preços/Exportar/fechar-reabrir gravam de verdade neste arquivo.
 */
