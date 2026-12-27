// Alvo 755 do gerador `gerar-e2.mjs` (Tarefa 6, Correcao F1: o vinculo produto-card nao se desliga nem se troca com pedido, migration 20261231999755). Dados do alvo: UMA funcao nova (a do gatilho,
// corpo ASCII escrito aqui), NENHUMA funcao redefinida (primeiro alvo sem `redef`) e 2 gatilhos em 2 tabelas (produtos_acabados e produtos_importados). Nada de corpo editado a mao na migration:
// mude este arquivo e gere de novo (`node gerar-e2.mjs 755`). Rulings do coordenador (progress.md, T6-f1b): D1 = recusa so quando o produto JA tinha card e o vinculo muda (desligar ou trocar de card);
// nulo -> card passa (botao "Criar card em Planejamento" e produto novo); D3 = o criterio e o estado do produto diferente de 'livre' (o mesmo da troca de origem do card: inclui recebido e controle de
// qualidade confirmado sem pedido); D2 = excluir o card NAO e bloqueado (a chave estrangeira solta o produto com o card ja apagado: o gatilho pula).

const FN = (nome, args, ret, estavel, corpo) => `CREATE OR REPLACE FUNCTION public.${nome}(${args})
 RETURNS ${ret}
 LANGUAGE plpgsql${estavel ? "\n STABLE" : ""}
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
${corpo}$function$
`;

export const NOVAS_755 = [
  {
    nome: "vinculo_trava",
    sig: "public._grade_comprado_vinculo_trava()",
    sql: FN("_grade_comprado_vinculo_trava", "", "trigger", false, `DECLARE
  v_fam text;
BEGIN
  -- gatilho BEFORE de modelo_id nos produtos comprados (acabado e importado): produto com pedido (OC) ou recebimento nao desliga nem troca de card, por nenhum caminho (fecha o desvio desligar, trocar a origem do card, religar).
  -- SEM trava aqui dentro (a linha do produto ja esta travada por quem grava; pegar outra trava agora inverteria a ordem unica). Ligar um produto que ainda nao tem card (nulo para um card) NAO passa por aqui: e o fluxo da tela.
  IF OLD.modelo_id IS NULL OR OLD.modelo_id IS NOT DISTINCT FROM NEW.modelo_id THEN
    RETURN NEW;
  END IF;
  -- exclusao do card: a chave estrangeira solta o produto (nulo) com o card ja apagado; isso nao e desligar na mao (ja era assim antes desta regra) e nao se recusa aqui. Quem desliga na mao tem o card vivo e nao escapa.
  IF NEW.modelo_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = OLD.modelo_id) THEN
    RETURN NEW;
  END IF;
  v_fam := CASE TG_TABLE_NAME WHEN 'produtos_acabados' THEN 'pa' WHEN 'produtos_importados' THEN 'pi' ELSE NULL END;
  IF v_fam IS NULL THEN
    RAISE EXCEPTION 'vinculo_familia: use produtos_acabados ou produtos_importados' USING ERRCODE = 'P0001';
  END IF;
  -- o mesmo criterio da troca de origem do card: qualquer estado diferente de livre (pedido encomendado, recebido ou controle de qualidade confirmado)
  IF (public._grade_comprado_dono(v_fam, OLD.id) ->> 'estado') IS DISTINCT FROM 'livre' THEN
    RAISE EXCEPTION 'vinculo_com_oc' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
`),
  },
];

const gat = (tabela) => ({
  nome: "trg_aac_e2_vinculo_oc",
  tabela: `public.${tabela}`,
  fn: "public._grade_comprado_vinculo_trava()",
  // BEFORE UPDATE OF modelo_id, por linha, so quando o produto JA tinha card e o vinculo muda; o nome (aac) roda DEPOIS de trg_aaa_seg_pagina e trg_aab_lacrado_produto (o Lacrado vence quando os dois valem) e ANTES de trg_colab_rev_*, trg_pa_*/trg_pi_* e trg_zz_*
  ddl: `CREATE TRIGGER trg_aac_e2_vinculo_oc BEFORE UPDATE OF modelo_id ON public.${tabela} FOR EACH ROW WHEN (OLD.modelo_id IS NOT NULL AND OLD.modelo_id IS DISTINCT FROM NEW.modelo_id) EXECUTE FUNCTION public._grade_comprado_vinculo_trava()`,
  tgtype: 19, // ROW (1) + BEFORE (2) + UPDATE (16)
  defRe: `BEFORE UPDATE OF modelo_id ON .*${tabela} FOR EACH ROW WHEN`,
});

export const A755 = {
  ts: "20261231999755",
  nome: "e2_grade_vinculo_oc",
  tag: "e2g99755",
  guc: "app.confirmo_apagar_e2_grade",
  novas: NOVAS_755,
  gatilhos: [gat("produtos_acabados"), gat("produtos_importados")],
  redef: [],
  trocas: {},
  titulo: "Tarefa 6, correcao F1: vinculo produto-card travado com pedido",
  deps720: [],
  lifo: "LIFO: antes da 999750_down, da 999740_down, da 999730_down, da 999720_down e da 999710_down",
  oQueFaz: [
    "--   Correcao F1 (Tarefa 6): o produto comprado (acabado ou importado) que JA tem card e esta em estado de pedido (OC encomendada), de recebimento ou de controle de qualidade confirmado nao desliga nem troca de card:",
    "--     o gatilho trg_aac_e2_vinculo_oc (BEFORE UPDATE OF modelo_id, por linha, so quando o card antigo existia e o vinculo muda) recusa P0001 'vinculo_com_oc' para QUALQUER escritor (UPDATE direto, qualquer papel),",
    "--     sem trava dentro do gatilho. Fecha o desvio de 3 passos que driblava a recusa da troca de origem do card (desligar o produto, trocar a origem, religar).",
    "--   Nulo -> card passa (botao 'Criar card em Planejamento' e produto novo; ja era assim). Excluir o card NAO e bloqueado (a chave estrangeira solta o produto com o card ja apagado; o gatilho pula): comportamento de hoje, mantido por decisao do dono.",
    "--   Produto lacrado segue recusado pelo gatilho do Lacrado, que roda antes (trg_aab_lacrado_produto) e mantem o proprio codigo. Funcao nova interna (EXECUTE fechado); nenhuma funcao redefinida.",
  ].join("\n"),
};
