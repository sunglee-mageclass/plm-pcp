-- DROP opcional das funcoes novas da Tarefa 4: OC -> produto -> card e reabrir o custo (Salvar dos itens da OC, vincular, reabrir o custo com T4-c5, e as rodadas de correcao: peso nunca muda pela OC, dados forjados falham fechado e reabrir o Lacrado aplica a grade da OC) (20261231999740): apaga 2 funcoes. Rode SO depois do supabase/rollback/20261231999740_e2_grade_oc_down.sql (os nucleos de antes nao as chamam) e dos _down_drop das tarefas seguintes da frente.
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_e2_grade='sim'" -f supabase/rollback/20261231999740_e2_grade_oc_down_drop.sql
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
    RAISE EXCEPTION 'e2g9974_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_e2_grade=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_item_foto(jsonb,jsonb,jsonb,integer)', 'cf597db25b1ef389e88c6a3696430953'),
      ('public._grade_comprado_oc_para_produto(text,uuid,text,boolean)', '223211bef9699d6afc3d2e229e908a12')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g9974_down_drop: % com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('_grade_comprado_item_foto', '_grade_comprado_oc_para_produto')
     AND p.prosrc ~ '(_grade_comprado_item_foto|_grade_comprado_oc_para_produto)';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'e2g9974_down_drop: funcoes ainda citam as novas da E2 (%) - rode antes o _down e os _down_drop das tarefas seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public._grade_comprado_oc_para_produto(text, uuid, text, boolean);
DROP FUNCTION IF EXISTS public._grade_comprado_item_foto(jsonb, jsonb, jsonb, integer);

NOTIFY pgrst, 'reload schema';
COMMIT;
