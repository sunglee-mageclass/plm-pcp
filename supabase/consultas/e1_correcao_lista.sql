-- E1 · T5 · A LISTA da correção única da grade (SÓ LEITURA) — para o dono aprovar card a card ANTES do deploy.
-- Gera: (1) o resumo por grupo, (2) a lista por card (o que o painel mostra), (3) o ARQUIVO CANÔNICO (as linhas dos cards ELEGÍVEIS) e o HASH + n que o kit confere.
-- Nenhuma conta aqui: tudo vem de public._e1_correcao_lista() (a MESMA função que o _e1_correcao_rodar usa), então a lista que o dono vê é, por construção, a que o kit confere.
-- FUSO: não importa o fuso desta sessão. A lista (antes_md5), a foto, o rodar e o desfazer fixam timezone = UTC dentro das funções (to_jsonb de timestamptz sai no fuso da sessão e mudaria o md5):
-- aprovar com a lista gerada aqui e rodar/desfazer em outra sessão (outro fuso) NÃO faz o kit pular calado.
-- KANBAN_REGREDIR / efeitos.kanban_pode_regredir (só leitura, SEMPRE a mais): loja com kanban MANUAL + requisito configurado na coluna do card (ou numa anterior) + CAD ainda não cortado com Real = Planejada
-- que a correção regrava. A correção pode RECUAR esse card de coluna e gravar revisao_pendente.kanban (o #Erro da tela); o desfazer NÃO devolve a coluna nem o #Erro. A contagem está na seção 3 e no resumo (seção 1).
-- A função vem da migration 20261231170000_e1_correcao (aplicada ANTES; ela não muda dado nenhum). Rodar como postgres, na cópia NOVA de produção do kit:
--   PGOPTIONS='-c default_transaction_read_only=on' psql "<url>" -X -v ON_ERROR_STOP=1 -At -f supabase/consultas/e1_correcao_lista.sql
-- (uma transação BEGIN READ ONLY ... ROLLBACK: o Postgres recusa qualquer escrita). Guarde a saída: o bloco "ARQUIVO CANONICO" é o que vai para o painel; o dono aprova linha a linha
-- (pode aprovar PARTE: o kit pula o que não foi aprovado) e o kit roda:
--   BEGIN; SET LOCAL app.confirmo_correcao_grade = 'sim';
--   SELECT public._e1_correcao_rodar('<array jsonb abaixo, só com as linhas aprovadas>', public._e1_correcao_hash('<o mesmo array>'), <n>); COMMIT;
-- (o hash e o n são os DO ARRAY APROVADO — se o dono tirar linhas, recalcule com _e1_correcao_hash/jsonb_array_length do array aprovado). Se o card mudou depois da aprovação, o kit PULA e relata.
\pset pager off
\pset null '∅'
\pset format unaligned
\pset fieldsep ' | '
BEGIN READ ONLY;
SET LOCAL statement_timeout = '180s';

\echo
\echo '######## 1) RESUMO POR GRUPO (cards; `linhas` = linhas de grade em G1/G2/G3/ZERO/FORRO/FORRO_SEM_PAR/PROG_RESTAURA e CORES em SEM_PECAS = cor do Tecido 1 sem linha de grade nenhuma, que SAI do card) ########'
SELECT g AS grupo,
       count(*) AS cards,
       count(*) FILTER (WHERE elegivel) AS elegiveis,
       sum(CASE WHEN efeitos -> 'linhas' ? g THEN (efeitos -> 'linhas' ->> g)::integer END) AS linhas
  FROM public._e1_correcao_lista() l, unnest(l.grupos) AS g
 GROUP BY g ORDER BY 1;

\echo
\echo '######## 2) NAO ELEGIVEIS (motivo): ficam FORA da correção; o dono resolve à mão ########'
SELECT coalesce(motivo, '(elegivel)') AS motivo, count(*) AS cards FROM public._e1_correcao_lista() GROUP BY 1 ORDER BY 2 DESC;

\echo
\echo '######## 3) EFEITOS COLATERAIS dos elegíveis (o dono confere antes de aprovar) ########'
SELECT count(*) FILTER (WHERE (efeitos ->> 'fica_sem_cores')::boolean) AS fica_sem_cores,
       count(*) FILTER (WHERE (efeitos ->> 'kanban_pode_mover')::boolean) AS kanban_pode_mover,
       count(*) FILTER (WHERE (efeitos ->> 'kanban_pode_regredir')::boolean) AS kanban_pode_regredir,
       count(*) FILTER (WHERE (efeitos ->> 'custo_refeito')::boolean) AS custo_refeito,
       coalesce(sum((efeitos ->> 'skus_orfaos')::integer), 0) AS skus_orfaos,
       count(*) FILTER (WHERE (efeitos ->> 'reserva_muda')::boolean) AS reserva_muda,
       coalesce(sum((efeitos ->> 'cores_saem')::integer), 0) AS cores_que_saem,
       coalesce(sum((efeitos ->> 'cores_sem_linha')::integer), 0) AS cores_sem_pecas_que_saem_junto,
       count(*) FILTER (WHERE (efeitos ->> 'prog_nasce')::boolean) AS programada_nasce_do_g3
  FROM public._e1_correcao_lista() WHERE elegivel;

\echo
\echo '######## 4) A LISTA (um card por linha: loja | REF | nome | grupos | elegivel | motivo | efeitos) ########'
SELECT loja, coalesce(nullif(ref, ''), '(sem REF)') AS ref, nome, array_to_string(grupos, ',') AS grupos, elegivel, coalesce(motivo, ''), efeitos::text
  FROM public._e1_correcao_lista() ORDER BY loja, nome, modelo_id;

\echo
\echo '######## 5) ARQUIVO CANONICO (uma linha por card ELEGIVEL: tenant|modelo_id|grupos|antes_md5), ordenado ########'
SELECT linha FROM public._e1_correcao_lista() WHERE elegivel ORDER BY linha COLLATE "C";

\echo
\echo '######## 6) HASH e N da lista inteira de elegiveis (para conferir o arquivo do painel) ########'
SELECT public._e1_correcao_hash(jsonb_agg(linha ORDER BY linha COLLATE "C")) AS hash_lista, count(*) AS n
  FROM public._e1_correcao_lista() WHERE elegivel;

\echo
\echo '######## 7) O ARRAY JSONB para colar no rodar (todas as linhas elegiveis) ########'
SELECT jsonb_agg(linha ORDER BY linha COLLATE "C")::text FROM public._e1_correcao_lista() WHERE elegivel;

ROLLBACK;
