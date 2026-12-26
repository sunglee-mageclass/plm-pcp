-- DROP opcional das funcoes novas da Tarefa 3: card -> produto (20261231999730): apaga 4 funcoes. Rode SO depois do supabase/rollback/20261231999730_e2_grade_card_produto_down.sql (os nucleos de antes nao as chamam) e dos _down_drop das tarefas seguintes da frente.
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_e2_grade='sim'" -f supabase/rollback/20261231999730_e2_grade_card_produto_down_drop.sql
-- Recusa enquanto qualquer outra funcao de public citar uma delas. Sem trava de tabela.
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
      ('public._grade_comprado_travar_card(uuid)', '19bfb6296592719097ca42967f9e8057'),
      ('public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)', '7fa5019d199f99eebf0016539469293e')) AS t(sig, md5) LOOP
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
     AND p.proname NOT IN ('_grade_comprado_foto_card', '_grade_comprado_estado_card', '_grade_comprado_travar_card', '_grade_comprado_card_para_produto')
     AND p.prosrc ~ '(_grade_comprado_foto_card|_grade_comprado_estado_card|_grade_comprado_travar_card|_grade_comprado_card_para_produto)';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'e2g9973_down_drop: funcoes ainda citam as novas da E2 (%) - rode antes o _down e os _down_drop das tarefas seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public._grade_comprado_card_para_produto(uuid, jsonb, text, boolean);
DROP FUNCTION IF EXISTS public._grade_comprado_travar_card(uuid);
DROP FUNCTION IF EXISTS public._grade_comprado_estado_card(uuid);
DROP FUNCTION IF EXISTS public._grade_comprado_foto_card(uuid);

NOTIFY pgrst, 'reload schema';
COMMIT;
