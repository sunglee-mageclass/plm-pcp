-- DROP das 2 funcoes da 998900 (Task 9B): salvar_card_comprado_com_preco (wrapper de 12 argumentos) e _salvar_card_comprado_com_preco_core (o interno). Nenhum dado e apagado; nenhuma funcao existente e tocada.
-- A 998900 NAO redefine nada (so cria as 2 funcoes), por isso nao ha `_down`: este e o unico inverso. Quem chama a funcao nova e so o site novo: volte o SITE antes (o site antigo nao a chama) e depois rode este arquivo.
-- A guarda abaixo recusa enquanto QUALQUER outra funcao de public ainda citar o NOME de uma das 2 seguido de abre-parenteses (o wrapper cita o interno; a guarda os exclui pelo nome).
-- Idempotente (DROP IF EXISTS; 2x = no-op). Sem trava de tabela: qualquer horario.
-- LIFO com as outras: este sai antes do `_down` de 20261211110000 (os 3 gravadores de preco) e do de 20261211100000 (recusa enquanto qualquer funcao fora da lista dele citar `_pode_editar_preco`: a funcao nova cita).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  n text;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname <> ALL (ARRAY['salvar_card_comprado_com_preco', '_salvar_card_comprado_com_preco_core'])
     AND p.prosrc ~ '\m(salvar_card_comprado_com_preco|_salvar_card_comprado_com_preco_core)\s*\(';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'obrig9989_down_drop: funcoes ainda citam as da 998900 (%) - volte antes quem as chama', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public.salvar_card_comprado_com_preco(uuid, jsonb, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb);
DROP FUNCTION IF EXISTS public._salvar_card_comprado_com_preco_core(uuid, jsonb, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb);

COMMIT;
