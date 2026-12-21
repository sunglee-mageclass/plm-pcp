-- Volta COMPLETA da 20261231920000_codigos_sku_auto_2chars_unicidade (OPCIONAL, DEPOIS do _down, em HORARIO CALMO):
-- apaga os 3 gatilhos (`trg_empresas_sigla_sku_regras`, `trg_cores_apelido_sigla_sku_regras`,
-- `trg_cores_sigla_sku_regras`) e as 4 funcoes novas (`fn_sigla_sku_auto_2chars`, `fn_sigla_sku_unica_cor`,
-- `_sku_proximo_codigo2`, `_sku_codigo2_por_indice`). Nenhum dado gravado e alterado ou apagado.
-- DROP TRIGGER pega ACCESS EXCLUSIVE breve nas 3 tabelas (+ catalogos) - rodar em horario calmo.
-- Idempotente. Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT proname, pg_get_functiondef(oid) AS def
             FROM pg_proc
            WHERE pronamespace = 'public'::regnamespace
              AND prokind = 'f'
              AND proname NOT IN (
                '_sku_codigo2_por_indice',
                '_sku_proximo_codigo2',
                'fn_sigla_sku_auto_2chars',
                'fn_sigla_sku_unica_cor'
              ) LOOP
    IF r.def LIKE '%_sku_codigo2_por_indice%'
       OR r.def LIKE '%_sku_proximo_codigo2%'
       OR r.def LIKE '%fn_sigla_sku_auto_2chars%'
       OR r.def LIKE '%fn_sigla_sku_unica_cor%' THEN
      RAISE EXCEPTION 'sku_cod920_dd: funcao % ainda referencia objeto da 920000', r.proname USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  IF to_regprocedure('public.fn_sigla_sku_auto_2chars()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_sigla_sku_auto_2chars()')));
    IF v <> 'de3cbe001b2dbce85c31e4e27941c9ac' THEN
      RAISE EXCEPTION 'sku_cod920_dd: rode 20261231920000_codigos_sku_auto_2chars_unicidade_down antes (fn_sigla_sku_auto_2chars md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF to_regprocedure('public.fn_sigla_sku_unica_cor()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_sigla_sku_unica_cor()')));
    IF v <> '2043154ee27bbca5a8a5a186594a2751' THEN
      RAISE EXCEPTION 'sku_cod920_dd: rode 20261231920000_codigos_sku_auto_2chars_unicidade_down antes (fn_sigla_sku_unica_cor md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

DO $drop$
DECLARE
  i int;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      DROP TRIGGER IF EXISTS trg_empresas_sigla_sku_regras ON public.empresas;
      DROP TRIGGER IF EXISTS trg_cores_apelido_sigla_sku_regras ON public.cores_apelido;
      DROP TRIGGER IF EXISTS trg_cores_sigla_sku_regras ON public.cores;
      DROP FUNCTION IF EXISTS public.fn_sigla_sku_auto_2chars();
      DROP FUNCTION IF EXISTS public.fn_sigla_sku_unica_cor();
      DROP FUNCTION IF EXISTS public._sku_proximo_codigo2(text[]);
      DROP FUNCTION IF EXISTS public._sku_codigo2_por_indice(integer);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'sku_cod920_dd: nao consegui a trava de empresas/cores_apelido/cores em 3 tentativas - nada mudou' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger
              WHERE tgrelid = 'public.empresas'::regclass AND tgname = 'trg_empresas_sigla_sku_regras' AND NOT tgisinternal)
     OR EXISTS (SELECT 1 FROM pg_trigger
                 WHERE tgrelid = 'public.cores_apelido'::regclass AND tgname = 'trg_cores_apelido_sigla_sku_regras' AND NOT tgisinternal)
     OR EXISTS (SELECT 1 FROM pg_trigger
                 WHERE tgrelid = 'public.cores'::regclass AND tgname = 'trg_cores_sigla_sku_regras' AND NOT tgisinternal)
     OR to_regprocedure('public.fn_sigla_sku_auto_2chars()') IS NOT NULL
     OR to_regprocedure('public.fn_sigla_sku_unica_cor()') IS NOT NULL
     OR to_regprocedure('public._sku_proximo_codigo2(text[])') IS NOT NULL
     OR to_regprocedure('public._sku_codigo2_por_indice(integer)') IS NOT NULL THEN
    RAISE EXCEPTION 'sku_cod920_dd_pos: sobrou objeto da 920000' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
