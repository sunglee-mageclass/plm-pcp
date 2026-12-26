-- DROP opcional da base da E2 (Deploy E, parte d, Tarefa 1): apaga as 7 funcoes _grade_comprado_*.
-- Rode SO depois dos _down_drop das tarefas seguintes (elas chamam estas funcoes) e em qualquer horario (sem trava de tabela).
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_e2_grade='sim'" -f supabase/rollback/20261231999710_e2_grade_base_down_drop.sql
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
    RAISE EXCEPTION 'e2g9971_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_e2_grade=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_produto_do_card(uuid)', 'fb670e69d4b8a7079b936f185d25486a'),
      ('public._grade_comprado_dono(text,uuid)', '03b53cc325a82bf94da070af5671e03c'),
      ('public._grade_comprado_canon(jsonb)', 'b1c2a7b7b49f1c7a941891ac90952ecf'),
      ('public._grade_comprado_prop_canon(jsonb)', '838f25850400f0ea7c4d94a02ff1abf2'),
      ('public._grade_comprado_confere(uuid,jsonb,jsonb)', 'cba41b826c1d5519f3c86dcfe2c94ecc'),
      ('public._grade_comprado_linhas_do_produto(text,uuid)', '37ca44a6ed631d7598e4f21dfca7d119'),
      ('public._grade_comprado_travar(uuid[],text,uuid[])', '94c7861e896800225a44483c124ff6ba')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g9971_down_drop: % com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('_grade_comprado_produto_do_card', '_grade_comprado_dono', '_grade_comprado_canon', '_grade_comprado_prop_canon',
                           '_grade_comprado_confere', '_grade_comprado_linhas_do_produto', '_grade_comprado_travar')
     AND p.prosrc ~ '_grade_comprado_';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'e2g9971_down_drop: funcoes ainda citam a base da E2 (%) - rode antes os _down_drop das tarefas seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public._grade_comprado_travar(uuid[], text, uuid[]);
DROP FUNCTION IF EXISTS public._grade_comprado_linhas_do_produto(text, uuid);
DROP FUNCTION IF EXISTS public._grade_comprado_confere(uuid, jsonb, jsonb);
DROP FUNCTION IF EXISTS public._grade_comprado_dono(text, uuid);
DROP FUNCTION IF EXISTS public._grade_comprado_prop_canon(jsonb);
DROP FUNCTION IF EXISTS public._grade_comprado_canon(jsonb);
DROP FUNCTION IF EXISTS public._grade_comprado_produto_do_card(uuid);

NOTIFY pgrst, 'reload schema';
COMMIT;
