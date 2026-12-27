-- DROP opcional da tabela de backup do acerto (public._bkp_e2_grade_acerto, 20261231999760): apaga a tabela MESMO COM LINHAS (o unico registro do que o acerto gravou: so por ordem do dono). Nao depende do desfazer.
-- Rode SO depois do supabase/rollback/20261231999760_e2_grade_acerto_down.sql (as funcoes citam a tabela). Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_bkp_acerto_e2='sim'" -f supabase/rollback/20261231999760_e2_grade_acerto_down_drop.sql
-- Recusa enquanto qualquer funcao de public citar a tabela. Sem trava de tabela alem do DROP (lock_timeout 1500ms).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  n text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_bkp_acerto_e2', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'e2g99760_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_bkp_acerto_e2=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.prosrc ~ '_bkp_e2_grade_acerto';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'e2g99760_down_drop: funcoes ainda citam a tabela do backup (%) - rode antes o _down', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP TABLE IF EXISTS public._bkp_e2_grade_acerto;

DO $pos$
BEGIN
  IF to_regclass('public._bkp_e2_grade_acerto') IS NOT NULL THEN
    RAISE EXCEPTION 'e2g99760_down_drop: a tabela do backup ainda existe' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
