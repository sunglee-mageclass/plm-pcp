-- DROP opcional das 2 funcoes da presenca privada (public.colab_nomes(uuid[]) e public._colab_nomes_core(uuid[]), 20261231999805). Nao depende do _down (as policies nao citam as funcoes).
-- Rode SO se o dono quiser limpar, depois do site voltar: nada no site antigo as chama. Exige confirmacao na mesma sessao (SET de SESSAO: o arquivo tem o proprio BEGIN, entao SET LOCAL antes dele nao vale):
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_seg_b='sim'" -f supabase/rollback/20261231999805_seg_b_presenca_privada_down_drop.sql
-- Recusa enquanto outra funcao de public citar `colab_nomes`. So catalogo (DROP FUNCTION; nenhuma trava de tabela). Qualquer hora. Idempotente.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  n text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_seg_b', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'segb805_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_seg_b=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('colab_nomes', '_colab_nomes_core')
     AND p.prosrc ~ 'colab_nomes';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'segb805_down_drop: funcoes ainda citam a presenca privada (%) - desfaca-as antes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public.colab_nomes(uuid[]);
DROP FUNCTION IF EXISTS public._colab_nomes_core(uuid[]);

DO $pos$
BEGIN
  IF to_regprocedure('public.colab_nomes(uuid[])') IS NOT NULL OR to_regprocedure('public._colab_nomes_core(uuid[])') IS NOT NULL THEN
    RAISE EXCEPTION 'segb805_down_drop: as funcoes ainda existem' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
