-- lossg_manter_estoque.sql - SAIDA (a) da guarda lossg_baixa_mudaria: MANTER o estoque de hoje. ESCREVE em cad_aviamentos: SO RODA COM O OK DO DONO. Nada aqui roda sozinho.
-- Contexto: a regra nova baixa SO o numero informado (0 e vazio baixam 0). Linhas de CAD ja cortado com a separar em 0 ou vazio e a planejada > 0 hoje baixam a planejada; a ida da 440000
-- recusa (lossg_baixa_mudaria) para o estoque nao mudar sozinho. Para MANTER o estoque como esta, grava-se a planejada como "a separar" nas linhas que a consulta
-- supabase/consultas/lossg_passo0_linhas.sql lista: a baixa de hoje e a baixa nova passam a ser a MESMA (ex.: planejadas 10 e 6, gravado 16 e 0 -> 16 e 6: baixa 22 antes e depois).
-- Efeito: nenhuma baixa muda e NADA entra no historico de estoque (a conta antiga ainda esta no gatilho; a contribuicao nao muda). So vale ANTES da ida da 440000: depois dela o mesmo UPDATE
-- MUDA a baixa (de 0 para a planejada) e entra no historico (estoque_mov_log). Nao e a saida de corrigir o estoque (essa e outra decisao, nao esta escrita aqui).
-- Efeitos laterais do UPDATE (gatilhos de cad_aviamentos, todos normais): sobe o rev colaborativo do CAD (quem estiver com a Explosao aberta recebe o aviso de conflito e recarrega) e
-- poe o card na fila de recalculo do kanban (a condicao `separar_enviar_preenchido`, nas lojas que a usam, pode passar a valer: o card pode avancar sozinho). Rode fora do horario de uso.
-- COMO USAR (so depois do OK do dono; um passo por vez):
--   1) Rode supabase/consultas/lossg_passo0_linhas.sql e leve a lista ao dono. Anote o numero de linhas (N).
--   2) Com o OK dele, DESCOMENTE o bloco abaixo (tire os "-- " das linhas do UPDATE) e rode: psql -v ON_ERROR_STOP=1 -f supabase/consultas/lossg_manter_estoque.sql
--      O bloco e UMA transacao: confira que o UPDATE devolveu N linhas e so entao o COMMIT (troque o ROLLBACK por COMMIT).
--   3) Rode supabase/consultas/lossg_passo0.sql: baixa_mudaria tem de ser 0 e baixa_antiga = baixa_nova. Depois aplique a 440000.
-- O comando abaixo, como esta no arquivo, so CONTA (le, nao grava).
SELECT count(*) AS linhas_que_o_update_gravaria
  FROM public.cad_aviamentos ca
  JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte
 WHERE ca.aviamento_id IS NOT NULL
   AND COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0);

-- BEGIN;
-- UPDATE public.cad_aviamentos ca
--    SET quantidade_separar = ca.quantidade_enviar
--   FROM public.cad c
--  WHERE c.id = ca.cad_id AND c.enviado_corte
--    AND ca.aviamento_id IS NOT NULL
--    AND COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0);
-- -- confira: o UPDATE tem de dizer "UPDATE N" com o N da lista. Se bateu: troque a linha abaixo por COMMIT;
-- ROLLBACK;
