// Alvo 755 do gerador `gerar-e2.mjs` (Tarefa 6, Correcao F1 + F1c: o vinculo produto-card nao se desliga nem se troca com pedido; um card tem no maximo UM produto, acabado OU importado; migration 20261231999755).
// Dados do alvo: DUAS funcoes novas (as dos gatilhos, corpo ASCII escrito aqui), NENHUMA funcao redefinida (primeiro alvo sem `redef`) e 4 gatilhos (2 por tabela: produtos_acabados e produtos_importados). Nada de corpo editado a mao na migration:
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
  -- gatilho BEFORE UPDATE de modelo_id nos produtos comprados (acabado e importado): produto com pedido (OC), recebimento ou controle de qualidade confirmado nao desliga nem troca de card por UPDATE desta coluna (qualquer papel, qualquer chamador); fecha o desvio desligar, trocar a origem do card, religar.
  -- NAO cobre: ligar um produto sem card a um card (nulo para um card: fluxo da tela; a unicidade do card e de outro gatilho) nem a exclusao do card. SEM trava aqui dentro (a linha do produto ja esta travada por quem grava; pegar outra trava agora inverteria a ordem unica).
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
  {
    nome: "um_produto_trava",
    sig: "public._grade_comprado_um_produto_trava()",
    sql: FN("_grade_comprado_um_produto_trava", "", "trigger", false, `DECLARE
  v_outro boolean;
BEGIN
  -- gatilho BEFORE de modelo_id nos produtos comprados (acabado e importado): um card tem no maximo UM produto, acabado OU importado (espelho 1:1 do card). Ligar um produto a um card que ja tem produto da OUTRA tabela e recusado (P0001 card_ja_tem_produto).
  -- Na mesma tabela quem garante a unicidade e o gatilho da propria tabela; aqui so a outra. Desligar (nulo) e repetir o mesmo card passam direto.
  IF NEW.modelo_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.modelo_id IS NOT DISTINCT FROM NEW.modelo_id THEN
      RETURN NEW;
    END IF;
  END IF;
  -- card de outra loja ou inexistente nao e assunto daqui (a conferencia de loja e a chave estrangeira recusam logo depois): esta funcao nunca revela produto de outra loja nem trava card alheio.
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = NEW.modelo_id AND m.tenant_id = NEW.tenant_id) THEN
    RETURN NEW;
  END IF;
  -- trava consultiva do card (a mesma chave que a trava unica da grade usa), solta no fim da transacao: um produto acabado e um importado ligando ao mesmo card ao mesmo tempo passam um de cada vez, e o segundo ja enxerga o primeiro.
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || NEW.modelo_id::text));
  IF TG_TABLE_NAME = 'produtos_acabados' THEN
    SELECT EXISTS (SELECT 1 FROM public.produtos_importados x WHERE x.modelo_id = NEW.modelo_id) INTO v_outro;
  ELSIF TG_TABLE_NAME = 'produtos_importados' THEN
    SELECT EXISTS (SELECT 1 FROM public.produtos_acabados x WHERE x.modelo_id = NEW.modelo_id) INTO v_outro;
  ELSE
    RAISE EXCEPTION 'card_um_produto_familia: use produtos_acabados ou produtos_importados' USING ERRCODE = 'P0001';
  END IF;
  IF v_outro THEN
    RAISE EXCEPTION 'card_ja_tem_produto' USING ERRCODE = 'P0001';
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

// F1c: um card tem no maximo UM produto (acabado OU importado). BEFORE INSERT OR UPDATE OF modelo_id, por linha, so quando modelo_id nao e nulo (o WHEN de um gatilho de INSERT nao pode citar OLD: a conferencia de "mudou" fica na funcao).
// O nome (card_um_produto) roda DEPOIS do Lacrado (aab) e ANTES do vinculo_oc (vinculo_oc), de colab_rev_*, trg_pa_*/trg_pi_* e trg_zz_*.
const gatUm = (tabela) => ({
  nome: "trg_aac_e2_card_um_produto",
  tabela: `public.${tabela}`,
  fn: "public._grade_comprado_um_produto_trava()",
  ddl: `CREATE TRIGGER trg_aac_e2_card_um_produto BEFORE INSERT OR UPDATE OF modelo_id ON public.${tabela} FOR EACH ROW WHEN (NEW.modelo_id IS NOT NULL) EXECUTE FUNCTION public._grade_comprado_um_produto_trava()`,
  tgtype: 23, // ROW (1) + BEFORE (2) + INSERT (4) + UPDATE (16)
  defRe: `BEFORE INSERT OR UPDATE OF modelo_id ON .*${tabela} FOR EACH ROW WHEN`,
});

export const A755 = {
  ts: "20261231999755",
  nome: "e2_grade_vinculo_oc",
  tag: "e2g99755",
  guc: "app.confirmo_apagar_e2_grade",
  novas: NOVAS_755,
  gatilhos: [gat("produtos_acabados"), gat("produtos_importados"), gatUm("produtos_acabados"), gatUm("produtos_importados")],
  redef: [],
  trocas: {},
  titulo: "Tarefa 6, correcao F1 + F1c: vinculo produto-card travado com pedido e um produto por card",
  deps720: [],
  lifo: "LIFO: antes da 999750_down, da 999740_down, da 999730_down, da 999720_down e da 999710_down",
  oQueFaz: [
    "--   (1) Correcao F1 (Tarefa 6): o produto comprado (acabado ou importado) que JA tem card e esta em estado de pedido (OC encomendada), de recebimento ou de controle de qualidade confirmado nao desliga nem troca de card por UPDATE de modelo_id:",
    "--     o gatilho trg_aac_e2_vinculo_oc (BEFORE UPDATE OF modelo_id, por linha, so quando o card antigo existia e o vinculo muda) recusa P0001 'vinculo_com_oc' para qualquer papel e qualquer chamador que mude modelo_id por UPDATE,",
    "--     sem trava dentro do gatilho. Fecha o desvio de 3 passos que driblava a recusa da troca de origem do card (desligar o produto, trocar a origem, religar). NAO cobre: nulo -> card (liga) nem a exclusao do card.",
    "--     Nulo -> card passa (botao 'Criar card em Planejamento' e produto novo; ja era assim). Excluir o card NAO e bloqueado (a chave estrangeira solta o produto com o card ja apagado; o gatilho pula): comportamento de hoje, mantido por decisao do dono.",
    "--     Produto lacrado segue recusado pelo gatilho do Lacrado, que roda antes (trg_aab_lacrado_produto) e mantem o proprio codigo.",
    "--   (2) Correcao F1c (Tarefa 6): UM card tem no maximo UM produto, acabado OU importado (espelho 1:1, invariante 13). O gatilho trg_aac_e2_card_um_produto (BEFORE INSERT OR UPDATE OF modelo_id, por linha, quando modelo_id nao e nulo)",
    "--     recusa P0001 'card_ja_tem_produto' ao ligar um produto a um card que ja tem produto da OUTRA tabela (na mesma tabela quem garante e o gatilho de unicidade dela). Fecha a variante do F1: um produto livre ligado ao card de um produto com pedido",
    "--     fazia o estado do card ser lido do produto livre e liberava a troca de origem. Garante so isto: nao cobre dado ja existente (0 cards com os dois na copia; contar no Passo 0) nem escrita que desligue o gatilho.",
    "--     ORDEM DE TRAVAS do gatilho novo: trava consultiva do card (a MESMA chave da trava unica da grade: hashtext('cad:modelo_id:' || id do card)) e so depois a leitura da outra tabela; solta no fim da transacao. Ordem unica da frente:",
    "--     consultiva do card -> consultiva do CAD -> linha do card -> linha do produto. No UPDATE direto a linha do produto ja esta travada ANTES do gatilho (o banco trava a linha antes dos gatilhos BEFORE), logo a ordem aqui e linha do produto -> consultiva do card.",
    "--     Isso NAO cria deadlock nos caminhos das RPCs: os criadores de card (criar card do produto, replicar) ligam a um card NOVO que so eles conhecem, e o Salvar do card/produto so trava a linha de um produto que JA esta naquele card (e ai o gatilho nao pega trava nenhuma: o card nao muda).",
    "--     Um ciclo de 2 partes exigiria uma RPC querendo a linha de um produto AINDA nao ligado ao card que ela trava; ciclo com uma 3a transacao (mover o mesmo produto entre dois cards) vira 40P01 de UMA delas e nunca grava errado.",
    "--     Card de outra loja ou inexistente: o gatilho devolve sem travar nem ler (o gatilho de loja e a chave estrangeira recusam em seguida): nenhuma loja enxerga produto de outra.",
    "--   Funcoes novas internas (EXECUTE fechado); nenhuma funcao redefinida."
  ].join("\n"),
};
