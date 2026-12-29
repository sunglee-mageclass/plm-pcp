/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 3C (banco): o que NÃO pode travar.
 * A trava só vale onde a pessoa EDITA a ficha do card (Salvar do Sheet, produto, grade da revenda, M.O., BOM, equipe). Tudo o que o sistema ou outra tela faz sobre o mesmo card segue passando,
 * mesmo com o NCM exigido vazio e o card numa coluna exigida: preço fixo e markup do comprado, Exportar, o que o sistema grava sozinho (lançar, fechar/reabrir custo e Lacrado, aprovar M.O., peça de teste,
 * grade programada, Plan. Tecido, Mural, Replicar, CAD, Explosão sem enviar, CQ).
 *
 * Duas camadas: (1) ESTRUTURAL, para TODAS as RPCs da lista — nenhuma delas chega, direta ou indiretamente (pelo texto das funções do banco), a um wrapper que confere nem aos helpers do conferente; é o que prova
 * que elas "não podem travar", sem precisar montar o cenário de cada uma; (2) FUNCIONAL, gravando de verdade com o NCM vazio: preços, Exportar, fechar/reabrir custo e Lacrado e (M-1, rodada de correção 1) as que o sistema grava sozinho
 * (aprovar M.O., grade programada, peça teste, lançar, replicar Produto Acabado e as demais). Na Task 4 (gatilho de gravação direta VIVO) entram as 3 que ficaram só estruturais (CQ, Plan. Tecido, troca do Mural) e o OTB e o conjunto, todas gravando de verdade.
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, um, ehBancoLocal, semJwt, TENANT_TESTE } from "./db";
import { GRADE_6 } from "../fixtures/grade-unica-casos";
import { chama, sucesso, semeiaMural } from "./mural-helpers";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { OBRIG_FILA, T, U_SUPER, criarCadastros, criarCardComprado, criarCard, criarServico, darVerCustos, entraComo, ligaModulosComprados, obrigViva, prepararLoja, produtoDoCard, rpc, tabelaProduto } from "./obrig-helpers";
import { liberaConfirmarCq } from "./exp-trava-palco";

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
  "otb_atribuir_card", "otb_salvar_colecao", "conjunto_adicionar", "conjunto_remover", // Task 4 (R7): o OTB e o conjunto seguem livres (o gatilho de gravação direta não os alcança: rodam como o dono)
];
/** O que NENHUM deles pode alcançar: os wrappers que conferem, as portas, o núcleo e os helpers do conferente. */
const CONFEREM = [
  "salvar_card_planejamento", "salvar_card_planejamento_inicial", "salvar_produto_acabado", "salvar_produto_importado", "salvar_grade_revenda", "salvar_modelo_servico_mo", "salvar_modelo_bom", "salvar_colaboradores_iniciais",
  "salvar_insumos_iniciais", "salvar_modelo_servico_mo_inicial", "salvar_grade_revenda_inicial", // as portas de criação e os insumos iniciais conferem quando o marcador de criação não vale (rodada de correção 1, I-1)
  "_obrig_antes", "_obrig_depois",
  "_obrig_conferir_direto", // o conferente das gravações diretas (996000, Task 4): nenhuma RPC da lista o chama (o gatilho dele só age em quem grava como `authenticated`)
  "editar_cards_em_massa", "_editar_cards_em_massa_core", // Editar em massa (997000, Task 5): confere como o Salvar do Sheet; nenhuma RPC da lista chega a ele
  "importar_modelo_linha", "importar_produto_linha", "integracao_salvar", // o Importar (complementar) e a Integração (997500, Task 5B): conferem; nenhuma RPC da lista chega a eles
  "salvar_card_comprado_com_preco", "_salvar_card_comprado_com_preco_core", // o preço do comprado + o card numa transação (998900, Task 9B): CHEGA ao núcleo, por isso NUNCA em PASSA (os 3 gravadores de preço de hoje seguem em PASSA)
  "salvar_produto_acabado_com_preco", "_salvar_produto_acabado_com_preco_core", // o preço do Produto Acabado + o produto numa transação (999000, Task 10A): CHEGA ao `salvar_produto_acabado` (que confere), por isso NUNCA em PASSA
];

describe.skipIf(!RODA)("obrig-passa — estrutural: nenhuma RPC da lista chega a um wrapper que confere", () => {
  it("passa_estrutural: as 22 RPCs existem e, seguindo as chamadas entre funções do banco, nenhuma alcança um wrapper que confere nem o conferente", async () => {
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
      expect(new Set(r).size).toBe(14); // as 10 de antes + _editar_cards_em_massa_core (Task 5) + importar_modelo_linha, importar_produto_linha e integracao_salvar (Task 5B)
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

// ───────────────────────── Task 4: com o gatilho de gravação direta VIVO, o que o sistema grava por RPC DEFINER segue passando ─────────────────────────
// O gatilho novo só olha quem escreve como `authenticated`/`anon` direto na tabela; estas RPCs rodam como o dono (SECURITY DEFINER) e nunca entram na conta. Cada caso monta o card NUMA coluna exigida com o NCM
// exigido vazio e antes prova (CONTROLE) que a mesma ficha, mexida direto como `authenticated`, é recusada: sem isso o "grava" valeria também com a armadilha desarmada.
describe.skipIf(!RODA)("obrig-passa — funcional (Task 4): CQ, Plan. Tecido, troca do Mural, OTB e conjunto gravam com o gatilho direto vivo", () => {
  /** CONTROLE: a ficha, mexida direto como `authenticated` (o super admin da loja), é recusada pela trava de gravação direta. */
  async function controleDireto(c: Client, card: string): Promise<void> {
    await entraComo(c, U_SUPER);
    await c.query("SAVEPOINT obrig_ctl");
    try {
      await c.query("SET LOCAL ROLE authenticated");
      await expect(c.query("UPDATE public.modelos SET nome = nome || ' (controle)' WHERE id = $1", [card])).rejects.toMatchObject({ message: expect.stringContaining("obrigatorios_faltando") });
    } finally {
      await c.query("ROLLBACK TO SAVEPOINT obrig_ctl");
      await c.query("RELEASE SAVEPOINT obrig_ctl");
      await entraComo(c, null);
    }
  }
  /** a ficha pendente: coluna exigida (`em_modelagem`), já enviada ao kanban, NCM vazio */
  const pendente = async (c: Client, card: string): Promise<void> => {
    await entraComo(c, null);
    await c.query("UPDATE public.modelos SET status_desenvolvimento = 'em_modelagem', ordem_criacao_enviada = true, ncm = NULL WHERE id = $1", [card]);
    expect(await campo(c, card, "ncm")).toBeNull();
  };
  /** o gatilho direto está de fato vivo nesta cópia (sem ele o controle e os "grava" não provariam nada) */
  const gatilhoVivo = async (c: Client): Promise<void> => {
    expect((await um<{ n: string }>(c, "SELECT count(*)::text AS n FROM pg_trigger WHERE tgname LIKE 'trg_zz_obrig_trava_direta%' AND NOT tgisinternal")).n, "os 7 gatilhos da trava direta").toBe("7");
  };

  it("passa_cq_real: salvar_cq confirma o CQ (CAD enviado, fonte de confecção, grade real por variante) do card com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await gatilhoVivo(c);
      await entraComo(c, U_SUPER);
      await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\": true, \"producao\": true, \"entrada_saida\": true}'::jsonb WHERE tenant_id = $1", [T]);
      // o CAD limpo da Loja Teste (tecido 1 + variante, sem serviço nem CQ): o molde de leves-l6-cq-falta / cq-c1-status-final
      const cad = await um<{ cad_id: string; modelo_id: string; vnum: number; vid: string } | undefined>(
        c,
        `SELECT c.id AS cad_id, c.modelo_id, ctv.ordem AS vnum, ctv.variante_tecido_id AS vid
           FROM public.cad c
           JOIN public.cad_tecidos ct ON ct.cad_id = c.id AND ct.tipo = 'tecido' AND ct.numero = 1
           JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
          WHERE c.tenant_id = $1 AND c.modelo_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM public.producao_terceirizados pt WHERE pt.cad_id = c.id)
            AND NOT EXISTS (SELECT 1 FROM public.controle_qualidade q WHERE q.cad_id = c.id)
            AND NOT EXISTS (SELECT 1 FROM public.direcionamento d WHERE d.cad_id = c.id)
            AND NOT EXISTS (SELECT 1 FROM public.direcionamento_lojas dl WHERE dl.cad_id = c.id)
          ORDER BY c.id, ctv.ordem LIMIT 1`,
        [T],
      );
      if (!cad) throw new Error("fixture ausente: nenhum CAD limpo (tecido principal + variante, sem servico/CQ) na Loja Teste");
      const TAM = "38";
      const cat = (await um<{ id: string }>(c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome, ativo) VALUES ($1, 'Oficina Teste OBR', true) RETURNING id", [T])).id;
      const blocos = JSON.stringify([{ categoria_terceirizado_id: cat, ativo: true, detalhado: true, grade_detalhe: { [cad.vid]: { [TAM]: { cortada: 12, enviada: 11, recebida: 10, defeito: 0 } } } }]);
      await c.query("SELECT public.salvar_terceirizados($1::uuid, $2::jsonb, NULL)", [cad.cad_id, blocos]);
      expect((await um<{ f: string | null }>(c, "SELECT public._resolver_fonte_confeccao($1::uuid) AS f", [cad.cad_id])).f, "o bloco criado virou bloco-fonte").not.toBeNull();
      await liberaConfirmarCq(c, cad.cad_id); // Deploy F (999930): a passagem para confirmado exige card enviado, corte enviado e servico ate a costura finalizado
      await pendente(c, cad.modelo_id);
      await controleDireto(c, cad.modelo_id);
      const variantes = JSON.stringify([{ variante_numero: cad.vnum, etapa: "recebimento", grades: { [TAM]: 10 }, grade_total: 10 }]);
      const reais = JSON.stringify([{ variante_numero: cad.vnum, grades: { [TAM]: 10 }, grade_total: 10 }]);
      const r = await rpc(c, "public.salvar_cq($1::uuid, '{}'::jsonb, $2::jsonb, $3::jsonb, true)", [cad.cad_id, variantes, reais], "super");
      expect(r.status).toBe("confirmado");
      expect((await um<{ n: string }>(c, "SELECT count(*)::text AS n FROM public.controle_qualidade WHERE cad_id = $1", [cad.cad_id])).n).not.toBe("0");
      expect(await campo(c, cad.modelo_id, "ncm")).toBeNull();
    });
  });

  it("passa_plan_tecido_real: salvar_plan_tecido_cards grava a grade do card (coleção com plano, vaga ligada ao card e a amarração card ↔ plano) com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await gatilhoVivo(c);
      await entraComo(c, null);
      await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\": true, \"otb\": true}'::jsonb, tamanhos_grade = $2::jsonb WHERE tenant_id = $1", [T, JSON.stringify(GRADE_6)]);
      const J = (v: unknown) => JSON.stringify(v);
      const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
      // tecido, cor e variante
      const art = await id("INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, 'ITEST OBR plan tecido', 'metro', 10) RETURNING id", [T]);
      const cor = await id("INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'ITEST OBR cor plan') RETURNING id", [T]);
      const vt = await id("INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, 'ITEST OBR vA', $3) RETURNING id", [T, art, cor]);
      // o card (BOM com a cor e a grade de 20 pç) e a coleção → plano → subcoleção → linha → vaga ligada ao card
      const PROP = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
      const card = await criarCard(c, { campos: { proporcoes: J(PROP), tamanho_tipo: "letra" } });
      await entraComo(c, null);
      const mt = await id("INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent) VALUES ($1, $2, 1, 'tecido', 1, 0) RETURNING id", [card, art]);
      await c.query("INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador) VALUES ($1, $2, 1, 1)", [mt, vt]);
      await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, $2::jsonb, 20)", [card, J({ "34|PPP": 5, "36|PP": 5, "38|P": 5, "40|M": 5 })]);
      await c.query("SAVEPOINT obr_plano"); // a cadeia inteira nasce num SAVEPOINT…RELEASE (o `rev` da coleção só conta o que é escrito fora do nível de topo: T5 do CLAUDE.md)
      const col = await id("INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'ITEST OBR col plano') RETURNING id", [T]);
      const plan = await id("INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id", [T, col]);
      const sub = await id("INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id", [T, plan]);
      const lin = await id("INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id", [T, sub]);
      const slot = await id("INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, modelo_id, proporcoes) VALUES ($1, $2, 0, 'vaga OBR', $3, $4::jsonb) RETURNING id", [T, lin, card, J(PROP)]);
      await c.query("UPDATE public.modelos SET colecao_id = $2 WHERE id = $1", [card, col]);
      await c.query("SELECT public._e1_plano_derivar($1::uuid)", [card]);
      await c.query("RELEASE SAVEPOINT obr_plano");
      await pendente(c, card);
      await controleDireto(c, card);
      // a árvore como a TELA a devolve (lida do banco; `slot_index` = a posição da vaga na linha)
      const arv = (await um<{ a: { subcolecoes: { linhas: { slots: Record<string, unknown>[] }[] }[] } }>(c, "SELECT public._plan_tecido_arvore_core($1::uuid) AS a", [col])).a;
      for (const s of arv.subcolecoes) for (const l of s.linhas) l.slots.forEach((sl, i) => { sl.slot_index = i; });
      const cards = [{ slot_id: slot, modelo_id: card, proporcoes: null, confirmar: false, materiais: [{ tipo: "tecido", numero: 1, artigo_id: art, consumo: 1, loss_percent: 0, variantes: [{ variante_tecido_id: vt, multiplicador: 1, grade_total: 50 }] }] }];
      const r = await rpc(c, "public.salvar_plan_tecido_cards($1::uuid, $2::jsonb, NULL::int, $3::jsonb)", [col, J(arv), J(cards)], "super");
      expect(r.pulados).toEqual([]);
      expect(Number((await um<{ t: string }>(c, "SELECT grade_total AS t FROM public.modelo_grades WHERE modelo_id = $1 AND variante_numero = 1", [card])).t)).toBe(50); // o card recebeu o pç novo do plano
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });

  it("passa_mural_troca_real: mural_decidir_troca aprovando grava a subcoleção e o lançamento do card com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await gatilhoVivo(c);
      const k = await semeiaMural(c);
      await pendente(c, k.card);
      await semJwt(c, () => c.query("UPDATE public.modelos SET subcolecao = 'A', semana = '1', data_lancamento = '2027-02-18' WHERE id = $1", [k.card]));
      await controleDireto(c, k.card);
      const pedido = sucesso<string>(await chama(c, k.editor, "SELECT public.mural_pedir_troca($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS id", [k.card, k.colecao, k.subB, "2", "prova obrig-passa"]));
      const r = sucesso<{ status: string }>(await chama(c, k.admin, "SELECT public.mural_decidir_troca($1::uuid,$2::boolean,$3::text) AS r", [pedido, true, null]));
      expect(r.status).toBe("aprovado");
      await entraComo(c, null);
      expect((await c.query("SELECT subcolecao, semana, to_char(data_lancamento, 'YYYY-MM-DD') AS d FROM public.modelos WHERE id = $1", [k.card])).rows[0]).toEqual({ subcolecao: "B", semana: "2", d: "2027-05-05" });
      expect(await campo(c, k.card, "ncm")).toBeNull();
    });
  });

  it("passa_otb: otb_atribuir_card (subcoleção e semana do card) e otb_salvar_colecao (renomear uma subcoleção que tem card; o gatilho de sincronia leva o nome ao card) gravam com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await gatilhoVivo(c);
      await entraComo(c, null);
      await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\": true, \"otb\": true}'::jsonb WHERE tenant_id = $1", [T]);
      const col = (await um<{ id: string }>(c, "INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'ITEST OBR otb') RETURNING id", [T])).id;
      const subA = (await um<{ id: string }>(c, "INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem) VALUES ($1, $2, 'SubA', 0) RETURNING id", [T, col])).id;
      const subB = (await um<{ id: string }>(c, "INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem) VALUES ($1, $2, 'SubB', 1) RETURNING id", [T, col])).id;
      const card = await criarCard(c, { campos: { colecao_id: col, subcolecao: "SubA", semana: "1" } });
      await pendente(c, card);
      await controleDireto(c, card);
      const onde = async () => (await c.query("SELECT subcolecao, semana FROM public.modelos WHERE id = $1", [card])).rows[0];
      await rpc(c, "public.otb_atribuir_card($1::uuid, $2::uuid, $3::text)", [card, subB, "2"], "super");
      expect(await onde()).toEqual({ subcolecao: "SubB", semana: "2" });
      const payload = { id: col, nome: "ITEST OBR otb", subs: [{ id: subA, nome: "SubA", weeks: {}, cats: {}, meta: {} }, { id: subB, nome: "SubB renomeada", weeks: {}, cats: {}, meta: {} }] };
      await rpc(c, "public.otb_salvar_colecao($1::jsonb)", [JSON.stringify(payload)], "super");
      expect(await onde()).toEqual({ subcolecao: "SubB renomeada", semana: "2" }); // fn_sync_modelo_subcolecao levou o nome novo ao card
      expect(await campo(c, card, "ncm")).toBeNull();
    });
  });

  it("passa_conjunto: conjunto_adicionar e conjunto_remover gravam o conjunto_id dos cards com o NCM exigido vazio", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await gatilhoVivo(c);
      await entraComo(c, null);
      await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\": true}'::jsonb WHERE tenant_id = $1", [T]);
      const a = await criarCard(c);
      const b = await criarCard(c);
      for (const x of [a, b]) await pendente(c, x);
      await controleDireto(c, a);
      const conj = async (x: string): Promise<string | null> => campo(c, x, "conjunto_id");
      await rpc(c, "public.conjunto_adicionar($1::uuid, $2::uuid)", [a, b], "super");
      const g = await conj(a);
      expect(g).not.toBeNull();
      expect(await conj(b)).toBe(g);
      await rpc(c, "public.conjunto_remover($1::uuid)", [b], "super");
      expect([await conj(a), await conj(b)]).toEqual([null, null]); // o conjunto de 2 se desfaz inteiro
      for (const x of [a, b]) expect(await campo(c, x, "ncm")).toBeNull();
    });
  });
});
