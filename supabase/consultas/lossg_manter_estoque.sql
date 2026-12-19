-- lossg_manter_estoque.sql - SAIDA (a) da guarda lossg_baixa_mudaria: MANTER o estoque de hoje. ESCREVE em cad_aviamentos: SO RODA COM O OK DO DONO. Nada aqui roda sozinho.
-- Contexto: a regra nova baixa SO o numero informado (0 e vazio baixam 0). Linhas de CAD ja cortado com a separar em 0 ou vazio e a planejada > 0 hoje baixam a planejada; a ida da 440000
-- recusa (lossg_baixa_mudaria) para o estoque nao mudar sozinho. Para MANTER o estoque como esta, grava-se a planejada como "a separar" nas linhas que a consulta
-- supabase/consultas/lossg_passo0_linhas.sql lista: a baixa de hoje e a baixa nova passam a ser a MESMA (ex.: planejadas 10 e 6, gravado 16 e 0 -> 16 e 6: baixa 22 antes e depois).
-- Efeito: nenhuma baixa muda e NADA entra no historico de estoque (a conta antiga ainda esta no gatilho; a contribuicao nao muda). So vale ANTES da ida da 440000: depois dela o mesmo UPDATE
-- MUDA a baixa (de 0 para a planejada) e entra no historico (estoque_mov_log). Nao e a saida de corrigir o estoque (essa e outra decisao, nao esta escrita aqui).
-- Efeitos laterais do UPDATE (gatilhos de cad_aviamentos, todos normais): sobe o rev colaborativo do CAD (quem estiver com a Explosao aberta recebe o aviso de conflito e recarrega) e
-- poe o card na fila de recalculo do kanban (a condicao `separar_enviar_preenchido`, nas lojas que a usam, pode passar a valer: o card pode avancar sozinho). Rode fora do horario de uso.
-- O que muda na tela: a Explosao e a ficha desses cards passam a mostrar a soma que o estoque ja baixou (ex.: 22 onde a pessoa digitou 16). O dono precisa saber disso antes do OK.
-- COMO USAR (so depois do OK do dono; um passo por vez):
--   1) DIAS ANTES: rode supabase/consultas/lossg_passo0_linhas.sql, leve a lista ao dono e anote o numero de linhas (N). GUARDE o resultado em arquivo: linha_id e a_separar sao
--      o unico jeito de desfazer, porque o UPDATE nao registra o valor anterior.
--   2) NA MESMA JANELA DO DEPLOY e IMEDIATAMENTE ANTES da 440000, com ninguem usando a Explosao: NAO rode dias antes. Enquanto a conta antiga vale, um Salvar na Explosao depois do
--      UPDATE soma as linhas (16 e 6 viram 22 e 0) e a baixa sobe de 22 para 28.
--      Rode a lista de novo. Se N for DIFERENTE da lista aprovada, PARE e mostre a lista nova ao dono; nao rode o UPDATE.
--   3) Com N igual, DESCOMENTE o bloco abaixo (tire os "-- " das linhas do UPDATE) e rode: psql -v ON_ERROR_STOP=1 -f supabase/consultas/lossg_manter_estoque.sql
--      O bloco e UMA transacao: confira que o UPDATE devolveu N linhas e so entao o COMMIT (troque o ROLLBACK por COMMIT). UMA vez so: se a 440000 recusar depois disto, PARE e investigue.
--   4) Rode supabase/consultas/lossg_passo0.sql: baixa_mudaria tem de ser 0 e baixa_antiga = baixa_nova. Aplique a 440000 em seguida.
-- TRAVA: o UPDATE so grava enquanto a conta ANTIGA estiver no banco (confere o texto da funcao). Rodado por engano depois da ida da 440000, grava 0 linhas.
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
--    AND pg_get_functiondef('public._estoque_aviamento_core(uuid)'::regprocedure)
--        LIKE '%COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0)%'
--    AND COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0);
-- -- confira: o UPDATE tem de dizer "UPDATE N" com o N da lista. Se bateu: troque a linha abaixo por COMMIT;
-- ROLLBACK;
