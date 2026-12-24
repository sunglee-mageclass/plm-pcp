-- DROP opcional das 5 funcoes da 995000 (foto do card, posicoes, antes, depois e recusa): _obrig_retrato, _obrig_posicoes, _obrig_antes, _obrig_depois, _obrig_recusar (todas com argumentos; nenhum dado e apagado).
-- Rode SO depois do _down da propria 995000 (que devolve salvar_card_planejamento ao texto de antes) e dos _down_drop / _down das migrations seguintes (998000, 997000, 996000, 995700, 995500): elas CITAM estas funcoes.
-- A guarda abaixo recusa enquanto QUALQUER outra funcao de public ainda citar o NOME de uma das 5 seguido de abre-parenteses.
-- Idempotente (DROP IF EXISTS; 2x = no-op). Sem trava de tabela: qualquer horario.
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
     AND p.proname <> ALL (ARRAY['_obrig_retrato', '_obrig_posicoes', '_obrig_antes', '_obrig_recusar', '_obrig_depois'])
     AND p.prosrc ~ '\m(_obrig_retrato|_obrig_posicoes|_obrig_antes|_obrig_recusar|_obrig_depois)\s*\(';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'obrig995_down_drop: funcoes ainda citam as da 995000 (%) - rode antes o _down da 995000 e os _down_drop das seguintes (LIFO)', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public._obrig_depois(jsonb, boolean);
DROP FUNCTION IF EXISTS public._obrig_recusar(jsonb, text);
DROP FUNCTION IF EXISTS public._obrig_antes(uuid[]);
DROP FUNCTION IF EXISTS public._obrig_posicoes(uuid, uuid[]);
DROP FUNCTION IF EXISTS public._obrig_retrato(uuid);

COMMIT;
