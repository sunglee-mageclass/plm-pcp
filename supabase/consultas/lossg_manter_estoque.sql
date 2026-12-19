-- lossg_manter_estoque.sql - SAIDA (a) da guarda lossg_baixa_mudaria: MANTER o estoque de hoje. ESCREVE em cad_aviamentos: SO RODA COM O OK DO DONO. Nada aqui roda sozinho.
-- Contexto: a regra nova baixa SO o numero informado (0 e vazio baixam 0). Linhas de CAD ja cortado com a separar em 0 ou vazio e a planejada > 0 hoje baixam a planejada; a ida da 440000
-- recusa (lossg_baixa_mudaria) para o estoque nao mudar sozinho. Para MANTER o estoque como esta, grava-se a planejada como "a separar" nas linhas que a consulta
-- supabase/consultas/lossg_passo0_linhas.sql lista: a baixa de hoje e a baixa nova passam a ser a MESMA (ex.: planejadas 10 e 6, gravado 16 e 0 -> 16 e 6: baixa 22 antes e depois).
-- Efeito: nenhuma baixa muda e NADA entra no historico de estoque (a conta antiga ainda esta no gatilho; a contribuicao nao muda). So vale ANTES da ida da 440000: depois dela o mesmo UPDATE
-- MUDA a baixa (de 0 para a planejada) e entra no historico (estoque_mov_log). Nao e a saida de corrigir o estoque (essa e outra decisao, nao esta escrita aqui).
-- Efeitos laterais do UPDATE (gatilhos de cad_aviamentos, todos normais): sobe o rev colaborativo do CAD (quem estiver com a Explosao aberta recebe o aviso de conflito e recarrega) e
-- poe o card na fila de recalculo do kanban (a condicao `separar_enviar_preenchido`, nas lojas que a usam, pode passar a valer: o card pode avancar sozinho). Rode fora do horario de uso.
-- O que muda na tela: a Explosao e a ficha desses cards passam a mostrar a soma que o estoque ja baixou (ex.: 22 onde a pessoa digitou 16). O dono precisa saber disso antes do OK.
-- COMO USAR: NAO descomente nem rode este arquivo a mao. O caminho aprovado e o script do kit do deploy (savepoints/deploy-64-loss-lacrado-corvo/kit/manter-estoque.sh), que extrai o UPDATE abaixo SEM alterar uma virgula,
-- confere a lista com a que o dono viu, trava a tabela e grava tudo-ou-nada (so faz COMMIT se atualizou exatamente N linhas e a lista ficou vazia). Um passo por vez, so depois do OK do dono:
--   1) DIAS ANTES: ./manter-estoque.sh --lista (so leitura): salva a lista completa, mostra N e o CODIGO da lista. Leve ao dono e GUARDE.
--   2) NA JANELA DO DEPLOY, DEPOIS do ./backup.sh e ANTES da ida inteira (./ida.sh), com ninguem usando a Explosao: NAO rode dias antes.
--        ./manter-estoque.sh --aplica <CODIGO>   (para sem gravar se a lista de agora nao for a do dono; guarda a lista de antes e prepara o desfazer; o desfazer so ganha o nome final depois do COMMIT confirmado).
--      Enquanto a conta antiga vale, um Salvar na Explosao depois do UPDATE soma as linhas (16 e 6 viram 22 e 0) e a baixa sobe de 22 para 28: rode ./passo0.sh e ./ida.sh logo em seguida.
--   3) Depois: ./passo0.sh (baixa_mudaria tem de ser 0 e baixa_antiga = baixa_nova) e ./ida.sh (a 440000 vai na ida).
-- O bloco comentado no fim deste arquivo e o UPDATE aprovado que o script extrai; o kit confere o md5 deste arquivo contra o pins.txt. Nao o descomente: rodar este arquivo direto no psql so CONTA (le, nao grava).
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
