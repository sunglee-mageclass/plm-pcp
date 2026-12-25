-- DROP opcional das 4 funcoes da 998000: _obrig_faltas_envio, _obrig_exigir_envio, _obrig_conferir_campos_envio e enviar_explosao_pcp (todas com argumentos; nenhum dado e apagado).
-- Rode SO depois do _down da propria 998000 (que devolve enviar_modelo_para_cad, salvar_explosao e baixar_estoque_tecido_corte ao texto de antes) e dos _down das migrations seguintes: elas CITAM estas funcoes.
-- A guarda abaixo recusa enquanto QUALQUER outra funcao de public ainda citar o NOME de uma das 4 seguido de abre-parenteses.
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
     AND p.proname <> ALL (ARRAY['_obrig_faltas_envio', '_obrig_exigir_envio', '_obrig_conferir_campos_envio', 'enviar_explosao_pcp'])
     AND p.prosrc ~ '\m(_obrig_faltas_envio|_obrig_exigir_envio|_obrig_conferir_campos_envio|enviar_explosao_pcp)\s*\(';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'obrig998_down_drop: funcoes ainda citam as da 998000 (%) - rode antes o _down da 998000 e os _down das seguintes (LIFO)', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public.enviar_explosao_pcp(uuid, jsonb, jsonb, jsonb, integer);
DROP FUNCTION IF EXISTS public._obrig_conferir_campos_envio(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public._obrig_exigir_envio(uuid, uuid);
DROP FUNCTION IF EXISTS public._obrig_faltas_envio(uuid, uuid);

COMMIT;
