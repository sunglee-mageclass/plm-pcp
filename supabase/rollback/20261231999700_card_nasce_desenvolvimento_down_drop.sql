-- DROP opcional da frente "Card nasce direto no Desenvolvimento" (Deploy E, parte c / E4):
--   apaga os gatilhos trg_modelo_00_nasce_dev e trg_grade_programada_nasce_dev, as funcoes fn_modelo_nasce_desenvolvimento() e fn_grade_programada_nasce_dev(),
--   e as 3 colunas tenant_config.nasce_dev_pp / nasce_dev_pa / nasce_dev_pi.
-- Rode SO depois do _down (20261231999700_card_nasce_desenvolvimento_down.sql) e em HORARIO CALMO (DROP TRIGGER e ALTER TABLE tenant_config).
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_nasce_dev='sim'" -f supabase/rollback/20261231999700_card_nasce_desenvolvimento_down_drop.sql
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  n text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_nasce_dev', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'nascedev9997_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_nasce_dev=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS NOT DISTINCT FROM 'e7133f6e7e2ae345b50598ba56ace974' THEN
    RAISE EXCEPTION 'nascedev9997_down_drop: rode o _down antes (salvar_config_loja ainda e o texto da 999700)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_modelo_nasce_desenvolvimento()') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public.fn_modelo_nasce_desenvolvimento()'))) IS DISTINCT FROM '3a055122a48f91b72d970b61374198be' THEN
    RAISE EXCEPTION 'nascedev9997_down_drop: rode o _down antes (fn_modelo_nasce_desenvolvimento ainda nao esta neutra)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_grade_programada_nasce_dev()') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public.fn_grade_programada_nasce_dev()'))) IS DISTINCT FROM '528fb74aa53047e6201c5ee620379070' THEN
    RAISE EXCEPTION 'nascedev9997_down_drop: rode o _down antes (fn_grade_programada_nasce_dev ainda nao esta neutra)' USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('fn_modelo_nasce_desenvolvimento', 'fn_grade_programada_nasce_dev')
     AND p.prosrc ~ '(fn_modelo_nasce_desenvolvimento|fn_grade_programada_nasce_dev|nasce_dev_pp|nasce_dev_pa|nasce_dev_pi)';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'nascedev9997_down_drop: funcoes ainda citam objetos da 999700 (%)', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;

DROP TRIGGER IF EXISTS trg_modelo_00_nasce_dev ON public.modelos;
DROP TRIGGER IF EXISTS trg_grade_programada_nasce_dev ON public.modelo_grades;
DROP FUNCTION IF EXISTS public.fn_modelo_nasce_desenvolvimento();
DROP FUNCTION IF EXISTS public.fn_grade_programada_nasce_dev();

DO $drop$
DECLARE
  i int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname IN ('nasce_dev_pp', 'nasce_dev_pa', 'nasce_dev_pi') AND NOT attisdropped) THEN
    RETURN;
  END IF;
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      LOCK TABLE public.tenant_config IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE public.tenant_config
        DROP COLUMN IF EXISTS nasce_dev_pp,
        DROP COLUMN IF EXISTS nasce_dev_pa,
        DROP COLUMN IF EXISTS nasce_dev_pi;
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      IF i = 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

NOTIFY pgrst, 'reload schema';
COMMIT;
