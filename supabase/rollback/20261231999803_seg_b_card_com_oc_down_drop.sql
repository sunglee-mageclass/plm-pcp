-- DROP opcional da Tarefa 4 da parte (b) (20261231999803): apaga o gatilho trg_aac_oc_card_excluir e as 3 funcoes (fn_seg_card_com_oc, _cards_com_oc_core, cards_com_oc).
-- Rode SO depois do _down e depois de tirar do ar o site que chama cards_com_oc.
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_seg_b='sim'" -f supabase/rollback/20261231999803_seg_b_card_com_oc_down_drop.sql
-- Recusa enquanto outra funcao de public citar uma das 3. DROP TRIGGER pega trava forte em modelos por instantes (lock_timeout 1500ms).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  n text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_seg_b', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'segb803_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_seg_b=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_seg_card_com_oc()') IS NOT NULL
     AND (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_card_com_oc()')) NOT IN ('e4169028baed5fa9e6b615cab54b833c', '5c969f3d56e5800d28af838ba827d1ea') THEN
    RAISE EXCEPTION 'segb803_down_drop: fn_seg_card_com_oc com texto inesperado' USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('fn_seg_card_com_oc', '_cards_com_oc_core', 'cards_com_oc')
     AND p.prosrc ~ '\y(fn_seg_card_com_oc|_cards_com_oc_core|cards_com_oc)\y';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'segb803_down_drop: funcoes ainda citam as da tarefa 4 (%) - rode antes o _down e os _down_drop das tarefas seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP TRIGGER IF EXISTS trg_aac_oc_card_excluir ON public.modelos;
DROP FUNCTION IF EXISTS public.cards_com_oc(uuid[]);
DROP FUNCTION IF EXISTS public._cards_com_oc_core(uuid[]);
DROP FUNCTION IF EXISTS public.fn_seg_card_com_oc();

NOTIFY pgrst, 'reload schema';
COMMIT;
