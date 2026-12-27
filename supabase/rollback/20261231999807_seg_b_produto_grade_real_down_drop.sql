-- DROP opcional da Tarefa 12 da parte (b) (20261231999807): apaga os gatilhos trg_aac_real_produto_excluir (produtos_acabados e produtos_importados) e a funcao fn_seg_produto_grade_real.
-- Rode SO depois do _down. LIFO: este vem ANTES do _down_drop da 999710 (E2), que recusa enquanto a funcao daqui citar a dela.
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_seg_b='sim'" -f supabase/rollback/20261231999807_seg_b_produto_grade_real_down_drop.sql
-- Recusa enquanto outra funcao de public citar a da tarefa. DROP TRIGGER pega trava forte nas 2 tabelas de produto por instantes (lock_timeout 1500ms): horario calmo.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  n text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_seg_b', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'segb807_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_seg_b=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_seg_produto_grade_real()') IS NOT NULL
     AND (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_produto_grade_real()')) NOT IN ('bc6964dd039f2d673cf9b0ae9f215930', '4daa49b6c1d63e6c612ba215307c44fb') THEN
    RAISE EXCEPTION 'segb807_down_drop: fn_seg_produto_grade_real com texto inesperado' USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname <> 'fn_seg_produto_grade_real'
     AND p.prosrc ~ '\yfn_seg_produto_grade_real\y';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'segb807_down_drop: funcoes ainda citam a da tarefa 12 (%) - rode antes o _down e os _down_drop das tarefas seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP TRIGGER IF EXISTS trg_aac_real_produto_excluir ON public.produtos_acabados;
DROP TRIGGER IF EXISTS trg_aac_real_produto_excluir ON public.produtos_importados;
DROP FUNCTION IF EXISTS public.fn_seg_produto_grade_real();

NOTIFY pgrst, 'reload schema';
COMMIT;
