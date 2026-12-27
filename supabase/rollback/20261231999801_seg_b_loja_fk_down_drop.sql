-- DROP opcional da Tarefa 2 da parte (b) (20261231999801): apaga os 12 gatilhos de loja e a funcao fn_seg_loja_fk. Rode SO depois do _down e dos _down_drop das tarefas seguintes.
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_seg_b='sim'" -f supabase/rollback/20261231999801_seg_b_loja_fk_down_drop.sql
-- Recusa enquanto outra funcao de public citar a funcao. DROP TRIGGER pega trava curta das 6 tabelas (lock_timeout 1500ms).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  n text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_seg_b', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'segb801_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_seg_b=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_seg_loja_fk()') IS NOT NULL
     AND (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_loja_fk()')) NOT IN ('237c956e02cba88e73a21061bb645993', '5a535cfddf9efad0e050cdb15658dbd7') THEN
    RAISE EXCEPTION 'segb801_down_drop: fn_seg_loja_fk com texto inesperado' USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.proname <> 'fn_seg_loja_fk' AND p.prosrc ~ 'fn_seg_loja_fk';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'segb801_down_drop: funcoes ainda citam fn_seg_loja_fk (%) - rode antes o _down e os _down_drop das tarefas seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DO $drop$
DECLARE
  v_tab text;
BEGIN
  FOREACH v_tab IN ARRAY ARRAY['modelos','produtos_acabados','produtos_importados','produto_acabado_variantes','produto_importado_variantes','categorias_produto'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'trg_aab_loja_fk_ins', v_tab);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'trg_aab_loja_fk_upd', v_tab);
  END LOOP;
END
$drop$;

DROP FUNCTION IF EXISTS public.fn_seg_loja_fk();

NOTIFY pgrst, 'reload schema';
COMMIT;
