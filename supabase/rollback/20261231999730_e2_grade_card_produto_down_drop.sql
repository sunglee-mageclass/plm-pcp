-- DROP opcional das funcoes novas da Tarefa 3: card -> produto (20261231999730): apaga 6 funcoes. Rode SO depois do supabase/rollback/20261231999730_e2_grade_card_produto_down.sql (os nucleos de antes nao as chamam) e dos _down_drop das tarefas seguintes da frente.
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_e2_grade='sim'" -f supabase/rollback/20261231999730_e2_grade_card_produto_down_drop.sql
-- Recusa enquanto qualquer outra funcao de public citar uma delas. Apaga tambem o(s) gatilho(s) (trg_aac_e2_origem_oc) antes das funcoes (trava curta da tabela, lock_timeout 1500ms).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  f record;
  v text;
  n text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_e2_grade', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'e2g9973_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_e2_grade=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_foto_card(uuid)', 'f7af90656d38a82c34c4bbd13edebf6f'),
      ('public._grade_comprado_estado_card(uuid)', '04929fd020a551c9c232596734d2f885'),
      ('public._grade_comprado_travar_card(uuid)', 'e091c270bb729a698c24cde9974e579f'),
      ('public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)', '7fa5019d199f99eebf0016539469293e'),
      ('public._grade_comprado_exige_linhas(jsonb)', '7e6b8030af6b99ffd0115986fa75cf71'),
      ('public._grade_comprado_origem_trava()', '7748bb5daf59ccb436343ea647b7004a')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g9973_down_drop: % com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('_grade_comprado_foto_card', '_grade_comprado_estado_card', '_grade_comprado_travar_card', '_grade_comprado_card_para_produto', '_grade_comprado_exige_linhas', '_grade_comprado_origem_trava')
     AND p.prosrc ~ '(_grade_comprado_foto_card|_grade_comprado_estado_card|_grade_comprado_travar_card|_grade_comprado_card_para_produto|_grade_comprado_exige_linhas|_grade_comprado_origem_trava)';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'e2g9973_down_drop: funcoes ainda citam as novas da E2 (%) - rode antes o _down e os _down_drop das tarefas seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP TRIGGER IF EXISTS trg_aac_e2_origem_oc ON public.modelos;
DROP FUNCTION IF EXISTS public._grade_comprado_origem_trava();
DROP FUNCTION IF EXISTS public._grade_comprado_exige_linhas(jsonb);
DROP FUNCTION IF EXISTS public._grade_comprado_card_para_produto(uuid, jsonb, text, boolean);
DROP FUNCTION IF EXISTS public._grade_comprado_travar_card(uuid);
DROP FUNCTION IF EXISTS public._grade_comprado_estado_card(uuid);
DROP FUNCTION IF EXISTS public._grade_comprado_foto_card(uuid);

NOTIFY pgrst, 'reload schema';
COMMIT;
