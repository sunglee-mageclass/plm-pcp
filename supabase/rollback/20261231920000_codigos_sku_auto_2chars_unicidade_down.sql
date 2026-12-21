-- Volta da 20261231920000_codigos_sku_auto_2chars_unicidade (FREIO, SEM trava de tabela: so catalogo).
-- Neutraliza `public.fn_sigla_sku_auto_2chars()` e `public.fn_sigla_sku_unica_cor()` (viram passa-direto;
-- `fn_sigla_sku_normaliza()` nos gatilhos anteriores segue ativa normalmente).
-- Os 3 gatilhos e os helpers `_sku_codigo2_por_indice` / `_sku_proximo_codigo2` ficam inertes (nenhum dado
-- e apagado; use o `_down_drop` opcional em horario calmo para remove-los).
-- Ordem LIFO: SITE -> ESTE -> (opcional `_down_drop` em horario calmo, ANTES de `20261231800000_down_drop`).
-- Idempotente. Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public.fn_sigla_sku_auto_2chars()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_sigla_sku_auto_2chars()')));
    IF v NOT IN ('39f8eb15c43d20df7f1e328caba13170', 'de3cbe001b2dbce85c31e4e27941c9ac') THEN
      RAISE EXCEPTION 'sku_cod920_down: fn_sigla_sku_auto_2chars com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF to_regprocedure('public.fn_sigla_sku_unica_cor()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_sigla_sku_unica_cor()')));
    IF v NOT IN ('65324bc09fc1604ed8f2f59e413c727d', '2043154ee27bbca5a8a5a186594a2751') THEN
      RAISE EXCEPTION 'sku_cod920_down: fn_sigla_sku_unica_cor com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_sigla_sku_auto_2chars()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_sigla_sku_auto_2chars() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_sigla_sku_auto_2chars() TO service_role;

CREATE OR REPLACE FUNCTION public.fn_sigla_sku_unica_cor()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_sigla_sku_unica_cor() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_sigla_sku_unica_cor() TO service_role;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_sigla_sku_auto_2chars()', 'de3cbe001b2dbce85c31e4e27941c9ac'),
      ('public.fn_sigla_sku_unica_cor()',   '2043154ee27bbca5a8a5a186594a2751')
    ) AS x(sig, esperado) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v <> r.esperado THEN
      RAISE EXCEPTION 'sku_cod920_down_pos: % md5 inesperado (%)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', r.sig, 'EXECUTE')
       OR has_function_privilege('authenticated', r.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'sku_cod920_down_pos: ACL incorreta em %', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
