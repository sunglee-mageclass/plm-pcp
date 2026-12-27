-- DROP opcional das funcoes novas da Tarefa 6, correcao F1 + F1c: vinculo produto-card travado com pedido e um produto por card (20261231999755): apaga 2 funcoes. Rode SO depois do supabase/rollback/20261231999755_e2_grade_vinculo_oc_down.sql (os nucleos de antes nao as chamam) e dos _down_drop das tarefas seguintes da frente.
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_e2_grade='sim'" -f supabase/rollback/20261231999755_e2_grade_vinculo_oc_down_drop.sql
-- Recusa enquanto qualquer outra funcao de public citar uma delas. Apaga tambem o(s) gatilho(s) (trg_aac_e2_vinculo_oc, trg_aac_e2_card_um_produto) antes das funcoes (trava curta da tabela, lock_timeout 1500ms).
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
    RAISE EXCEPTION 'e2g99755_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_e2_grade=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_vinculo_trava()', 'b52bda423fc26cc22337a380425f9b1f'),
      ('public._grade_comprado_um_produto_trava()', 'b5ea3c396281af559fcf8fc6a89974d1')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g99755_down_drop: % com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('_grade_comprado_vinculo_trava', '_grade_comprado_um_produto_trava')
     AND p.prosrc ~ '(_grade_comprado_vinculo_trava|_grade_comprado_um_produto_trava)';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'e2g99755_down_drop: funcoes ainda citam as novas da E2 (%) - rode antes o _down e os _down_drop das tarefas seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP TRIGGER IF EXISTS trg_aac_e2_vinculo_oc ON public.produtos_acabados;
DROP TRIGGER IF EXISTS trg_aac_e2_vinculo_oc ON public.produtos_importados;
DROP TRIGGER IF EXISTS trg_aac_e2_card_um_produto ON public.produtos_acabados;
DROP TRIGGER IF EXISTS trg_aac_e2_card_um_produto ON public.produtos_importados;
DROP FUNCTION IF EXISTS public._grade_comprado_um_produto_trava();
DROP FUNCTION IF EXISTS public._grade_comprado_vinculo_trava();

NOTIFY pgrst, 'reload schema';
COMMIT;
