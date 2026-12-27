-- DROP opcional da Tarefa 15 da parte (b) (20261231999808): apaga os gatilhos trg_aae_item_recebido_produto (ocs_p_acabado_itens e ocs_importado_itens) e a funcao fn_seg_item_recebido_produto.
-- Rode SO depois do _down. LIFO: a 999808 e a mais nova depois da 999807, entao este _down_drop vem ANTES do da 999807 (a funcao daqui nao cita objeto de outra tarefa: nao ha trava cruzada).
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_seg_b='sim'" -f supabase/rollback/20261231999808_seg_b_item_recebido_produto_down_drop.sql
-- Recusa enquanto outra funcao de public citar a da tarefa. DROP TRIGGER pega trava forte nas 2 tabelas de itens por instantes (lock_timeout 1500ms): horario calmo.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  n text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_seg_b', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'segb808_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_seg_b=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_seg_item_recebido_produto()') IS NOT NULL
     AND (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_item_recebido_produto()')) NOT IN ('07c570067198b3d116ffb0aa3eb5dcbd', 'b3dfd7acee88d576a2992bfedae3bd2a') THEN
    RAISE EXCEPTION 'segb808_down_drop: fn_seg_item_recebido_produto com texto inesperado' USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname <> 'fn_seg_item_recebido_produto'
     AND p.prosrc ~ '\yfn_seg_item_recebido_produto\y';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'segb808_down_drop: funcoes ainda citam a da tarefa 15 (%) - rode antes o _down e os _down_drop das tarefas seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP TRIGGER IF EXISTS trg_aae_item_recebido_produto ON public.ocs_p_acabado_itens;
DROP TRIGGER IF EXISTS trg_aae_item_recebido_produto ON public.ocs_importado_itens;
DROP FUNCTION IF EXISTS public.fn_seg_item_recebido_produto();

NOTIFY pgrst, 'reload schema';
COMMIT;
