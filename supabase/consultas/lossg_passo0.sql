-- lossg_passo0.sql - PASSO 0 SO-LEITURA da frente LOSS GERAL (Deploy A3), ANTES da 20261231440000_loss_estoque_aviamento (e antes de ligar a 450000).
-- Regra do dono: vazio (NULL) = ninguem conferiu; 0 = conferi e nao vai; o estoque baixa SO o numero informado. A 440000 troca a baixa de aviamento de
--   COALESCE(NULLIF(quantidade_separar, 0), quantidade_enviar, 0)   (0 e vazio caiam na planejada)   para   COALESCE(quantidade_separar, 0).
-- UMA linha, o banco todo (todas as lojas):
--   nulos_aviamento                 cad_aviamentos.quantidade_separar IS NULL (qualquer CAD)                     esperado 0
--   nulos_insumo                    cad_etiquetas.quantidade_enviar IS NULL (qualquer CAD)                       esperado 0
--   nulos_em_cad_cortado            os dois acima, so em CAD enviado ao corte (cad.enviado_corte)                 PARE se > 0
--   baixa_mudaria                   linhas de aviamento de CAD CORTADO em que a baixa de hoje <> a da regra nova  PARE se > 0 (estoque mudando sozinho;
--                                   e a MESMA conta da guarda lossg_baixa_mudaria da ida: ela recusa com P0001 e nada muda). So conta linha COM aviamento_id
--                                   (o estoque ignora a sem). A LISTA dessas linhas (loja, REF, aviamento, cor, a separar, planejada, baixa de hoje, baixa nova):
--                                   supabase/consultas/lossg_passo0_linhas.sql. Saida (decisao do DONO): manter o estoque de hoje = supabase/consultas/lossg_manter_estoque.sql
--   baixa_antiga / baixa_nova       soma da baixa dos CADs cortados pelas duas contas (so linha com aviamento_id)    tem de ser IGUAIS
--   zero_com_planejada_nao_cortado  aviamento em CAD NAO cortado com quantidade_separar = 0 e quantidade_enviar (planejada) > 0, SEM contar o 0 das linhas extras de um grupo
--                                   (CAD x aviamento x variante) que tem numero > 0 em outra linha: esse e o formato que a Explosao grava (total na 1a linha, 0 nas demais),
--                                   ninguem digitou aquele 0. Cópia = 0. Se a producao tiver, sao zeros digitados quando a tela mostrava 0 como vazio e o estoque baixava a
--                                   planejada: com a regra nova baixam 0 - levar a LISTA ao dono ANTES de seguir (nao e erro da ida; e decisao dele)
--   lojas_com_requisito_separar_enviar  informativo: lojas que usam a condicao do kanban `separar_enviar_preenchido` (interno ou revenda). Ela le "a separar/a enviar" > 0
--                                   (catalogo do kanban): avisar o dono, que decide se a loja continua com esse requisito
-- Regra de parada: nulos_em_cad_cortado > 0 OU baixa_mudaria > 0 OU baixa_antiga <> baixa_nova -> PARE o deploy e leve o numero ao dono.
-- QUANDO RODAR: em producao DIAS ANTES do deploy (nao na hora: da tempo de o dono decidir) e DE NOVO logo depois da ida da 440000 (a guarda conta e troca as funcoes sem trava em
-- cad_aviamentos: um Salvar que termine entre as duas escapa; milissegundos): baixa_antiga tem de continuar igual a baixa_nova.
-- Funciona ANTES e DEPOIS da ida (so le tabelas). Regras do arquivo (embutivel pelo psql): um unico SELECT, SEM ponto e virgula, sem meta-comando. Pode rodar como postgres.
SELECT
  (SELECT count(*) FROM public.cad_aviamentos ca WHERE ca.quantidade_separar IS NULL)::int AS nulos_aviamento,
  (SELECT count(*) FROM public.cad_etiquetas ce WHERE ce.quantidade_enviar IS NULL)::int AS nulos_insumo,
  ((SELECT count(*) FROM public.cad_aviamentos ca JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte WHERE ca.quantidade_separar IS NULL)
   + (SELECT count(*) FROM public.cad_etiquetas ce JOIN public.cad c ON c.id = ce.cad_id AND c.enviado_corte WHERE ce.quantidade_enviar IS NULL))::int AS nulos_em_cad_cortado,
  (SELECT count(*) FROM public.cad_aviamentos ca JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte
    WHERE ca.aviamento_id IS NOT NULL
      AND COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0))::int AS baixa_mudaria,
  (SELECT coalesce(sum(COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0)), 0) FROM public.cad_aviamentos ca JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte
    WHERE ca.aviamento_id IS NOT NULL) AS baixa_antiga,
  (SELECT coalesce(sum(COALESCE(ca.quantidade_separar, 0)), 0) FROM public.cad_aviamentos ca JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte
    WHERE ca.aviamento_id IS NOT NULL) AS baixa_nova,
  (SELECT count(*) FROM public.cad_aviamentos ca JOIN public.cad c ON c.id = ca.cad_id AND NOT c.enviado_corte
    WHERE ca.aviamento_id IS NOT NULL AND ca.quantidade_separar = 0 AND COALESCE(ca.quantidade_enviar, 0) > 0
      AND NOT EXISTS (SELECT 1 FROM public.cad_aviamentos o
                       WHERE o.cad_id = ca.cad_id AND o.aviamento_id = ca.aviamento_id AND o.variante_aviamento_id IS NOT DISTINCT FROM ca.variante_aviamento_id
                         AND o.id <> ca.id AND o.quantidade_separar > 0))::int AS zero_com_planejada_nao_cortado,
  (SELECT count(*) FROM public.tenant_config tc
    WHERE tc.kanban_requisitos::text LIKE '%separar_enviar_preenchido%' OR tc.revenda_kanban_requisitos::text LIKE '%separar_enviar_preenchido%')::int AS lojas_com_requisito_separar_enviar
