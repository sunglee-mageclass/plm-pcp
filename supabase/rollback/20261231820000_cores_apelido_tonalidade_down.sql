-- Volta da 20261231820000_cores_apelido_tonalidade (FREIO, SEM trava de tabela: so catalogo).
-- Neutraliza `public.fn_cores_apelido_tonalidade()` (vira passa-direto: INSERT sem tonalidade volta a funcionar).
-- A coluna `cores_apelido.tonalidade`, a constraint e o gatilho ficam inertes (nenhum dado e apagado; use o `_down_drop`
-- opcional em horario calmo para remove-los).
-- Ordem LIFO: SITE -> 20261231830000_tonalidade_exportar_relatorio_down.sql -> ESTE. Recusa enquanto a 830000 estiver viva.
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
              AND proname IN (
                '_exportar_produtos_core', '_exportar_tecidos_core', '_exportar_aviamentos_core',
                '_relatorio_catalogo', '_relatorio_dim_sql', '_relatorio_executar_core', '_relatorio_opcoes_core'
              ) LOOP
    IF r.def LIKE '%tonalidade%' THEN
      RAISE EXCEPTION 'cor_ton820_down: rode 20261231830000_tonalidade_exportar_relatorio_down antes (% ainda cita tonalidade)', r.proname USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public.fn_cores_apelido_tonalidade()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_cores_apelido_tonalidade()')));
    IF v NOT IN ('b097368ce840b741a19498916ff22e14', 'f3ec3b4f214534098c54801bbe7774c6') THEN
      RAISE EXCEPTION 'cor_ton820_down: fn_cores_apelido_tonalidade com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_cores_apelido_tonalidade()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_cores_apelido_tonalidade() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cores_apelido_tonalidade() TO service_role;

DO $pos$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_cores_apelido_tonalidade()')));
  IF v <> 'f3ec3b4f214534098c54801bbe7774c6' THEN
    RAISE EXCEPTION 'cor_ton820_down_pos: fn_cores_apelido_tonalidade md5 inesperado (%)', v USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.fn_cores_apelido_tonalidade()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_cores_apelido_tonalidade()', 'EXECUTE') THEN
    RAISE EXCEPTION 'cor_ton820_down_pos: ACL incorreta em fn_cores_apelido_tonalidade' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
