-- Volta COMPLETA da 20261231800000_empresas_sigla_sku (OPCIONAL, DEPOIS do _down, em HORARIO CALMO):
-- apaga o gatilho `trg_empresas_sigla_sku` e a coluna `public.empresas.sigla_sku`.
-- Se houver algum fornecedor com `sigla_sku` preenchido, exige SET de SESSAO (nao SET LOCAL, pois este arquivo tem BEGIN proprio):
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_empresas_sigla_sku = 'sim'" -f <este arquivo>
-- Idempotente.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
  n bigint := 0;
BEGIN
  IF to_regprocedure('public._sku_fornecedor_modelo(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'emp_sku800_dd: rode 20261231810000_sku_parte_fornecedor_down antes' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.set_empresa_categorias(jsonb,uuid[])')));
  IF v <> 'f01e1a7e9fe9a56198fd66f486ec6af2' THEN
    RAISE EXCEPTION 'emp_sku800_dd: rode 20261231800000_empresas_sigla_sku_down antes (md5 atual %)', v USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'empresas' AND column_name = 'sigla_sku') THEN
    EXECUTE 'SELECT count(*) FROM public.empresas WHERE sigla_sku IS NOT NULL' INTO n;
    IF n > 0 AND coalesce(current_setting('app.confirmo_apagar_empresas_sigla_sku', true), '') <> 'sim' THEN
      RAISE EXCEPTION 'emp_sku800_dd: % fornecedor(es) com sigla_sku gravada; use SET de sessao app.confirmo_apagar_empresas_sigla_sku = ''sim''', n USING ERRCODE = 'P0001';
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
      DROP TRIGGER IF EXISTS trg_empresas_sigla_sku ON public.empresas;
      ALTER TABLE public.empresas DROP COLUMN IF EXISTS sigla_sku;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'emp_sku800_dd: nao consegui a trava de public.empresas em 3 tentativas - nada mudou' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'empresas' AND column_name = 'sigla_sku')
     OR EXISTS (SELECT 1 FROM pg_trigger
                 WHERE tgrelid = 'public.empresas'::regclass AND tgname = 'trg_empresas_sigla_sku' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'emp_sku800_dd_pos: sobrou objeto da 800000' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
