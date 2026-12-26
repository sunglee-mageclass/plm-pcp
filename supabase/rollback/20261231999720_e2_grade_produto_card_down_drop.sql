-- DROP opcional das funcoes novas da Tarefa 2: produto -> card e Explosao (20261231999720): apaga 6 funcoes. Rode SO depois do supabase/rollback/20261231999720_e2_grade_produto_card_down.sql (os nucleos de antes nao as chamam) e dos _down_drop das tarefas seguintes da frente.
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_e2_grade='sim'" -f supabase/rollback/20261231999720_e2_grade_produto_card_down_drop.sql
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
    RAISE EXCEPTION 'e2g9972_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_e2_grade=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_explosao_difere(uuid)', '2cde629e74fe8d25b60e4ed52dda5241'),
      ('public._grade_comprado_diff(jsonb,jsonb)', 'f41be9c8af4c7209661a60226446bfe0'),
      ('public._grade_comprado_explosao(uuid,boolean)', '0e06df5333b68377e205775fa483e816'),
      ('public._grade_comprado_produto_foto(text,uuid)', 'def694a70e25f99b725d0b0aed52456f'),
      ('public._grade_comprado_exige_livre(text,uuid)', '29d0737fedaa4351c6fd3eed26edb36e'),
      ('public._grade_comprado_produto_para_card(text,uuid,text)', '035093fb821108dba483af50ff245ef2')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g9972_down_drop: % com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('_grade_comprado_explosao_difere', '_grade_comprado_diff', '_grade_comprado_explosao', '_grade_comprado_produto_foto', '_grade_comprado_exige_livre', '_grade_comprado_produto_para_card')
     AND p.prosrc ~ '(_grade_comprado_explosao_difere|_grade_comprado_diff|_grade_comprado_explosao|_grade_comprado_produto_foto|_grade_comprado_exige_livre|_grade_comprado_produto_para_card)';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'e2g9972_down_drop: funcoes ainda citam as novas da E2 (%) - rode antes o _down e os _down_drop das tarefas seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public._grade_comprado_produto_para_card(text, uuid, text);
DROP FUNCTION IF EXISTS public._grade_comprado_exige_livre(text, uuid);
DROP FUNCTION IF EXISTS public._grade_comprado_produto_foto(text, uuid);
DROP FUNCTION IF EXISTS public._grade_comprado_explosao(uuid, boolean);
DROP FUNCTION IF EXISTS public._grade_comprado_diff(jsonb, jsonb);
DROP FUNCTION IF EXISTS public._grade_comprado_explosao_difere(uuid);

NOTIFY pgrst, 'reload schema';
COMMIT;
