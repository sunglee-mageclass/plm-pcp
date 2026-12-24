/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 3C (banco): o que NÃO pode travar.
 * A trava só vale onde a pessoa EDITA a ficha do card (Salvar do Sheet, produto, grade da revenda, M.O., BOM, equipe). Tudo o que o sistema ou outra tela faz sobre o mesmo card segue passando,
 * mesmo com o NCM exigido vazio e o card numa coluna exigida: preço fixo e markup do comprado, Exportar, o que o sistema grava sozinho (lançar, fechar/reabrir custo e Lacrado, aprovar M.O., peça de teste,
 * grade programada, Plan. Tecido, Mural, Replicar, CAD, Explosão sem enviar, CQ).
 *
 * Duas camadas: (1) ESTRUTURAL, para TODAS as RPCs da lista — nenhuma delas chega, direta ou indiretamente (pelo texto das funções do banco), a um wrapper que confere nem aos helpers do conferente; é o que prova
 * que elas "não podem travar", sem precisar montar o cenário de cada uma; (2) FUNCIONAL, as que se montam sem cerimônia (preços, Exportar, fechar/reabrir custo e Lacrado), gravando de verdade com o NCM vazio.
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, um, ehBancoLocal } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { OBRIG_FILA, T, U_SUPER, criarCardComprado, criarCard, darVerCustos, entraComo, ligaModulosComprados, obrigViva, prepararLoja, produtoDoCard, rpc, tabelaProduto } from "./obrig-helpers";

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
      expect(new Set(r).size).toBe(7);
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
