-- DROP opcional das colunas tenant_config.direcionamento_regras / direcionamento_leitura + dos 4 helpers de validacao
-- (Reforma do Direcionamento T1). Rode SO depois do _down (salvar_config_loja ja de volta ao md5 ecf40291418729dec648b0e739ec85a9, sem citar os helpers)
-- e com o SITE ja voltado, e DEPOIS de qualquer migration posterior que use as colunas (seed das regras da Ave Rara, T6, etc.).
-- APAGA dado (as regras e os parametros de leitura de cada loja). Exige confirmacao: SET LOCAL app.confirmo_apagar_direcionamento_regras='sim'.
-- Recusa se QUALQUER funcao de public (fora dos 4 helpers) ainda citar as colunas ou os helpers (varre o prosrc, comentarios inclusive).
-- Trava: AccessExclusive em public.tenant_config por ms (todo portao de modulo/RLS le esta tabela): lock_timeout 1500ms, ate 3x. HORARIO CALMO.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_direcionamento_regras', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'direcionamento_regras_down_drop: confirme com SET LOCAL app.confirmo_apagar_direcionamento_regras=''sim'' (APAGA as regras e a leitura de cada loja)' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS DISTINCT FROM 'ecf40291418729dec648b0e739ec85a9' THEN
    RAISE EXCEPTION 'direcionamento_regras_down_drop: rode o _down antes (salvar_config_loja ainda cita as colunas/helpers; md5 %)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  FOR r IN
    SELECT p.oid::regprocedure::text AS f
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname NOT IN ('_dir_regras_motivo', '_dir_conds_motivo', '_dir_leitura_motivo', '_dir_numeros_motivo')
       AND p.prokind = 'f'
       AND p.prosrc ~ '(direcionamento_regras|direcionamento_leitura|_dir_regras_motivo|_dir_conds_motivo|_dir_leitura_motivo|_dir_numeros_motivo)'
     LIMIT 1
  LOOP
    RAISE EXCEPTION 'direcionamento_regras_down_drop: % ainda cita as colunas/helpers - desfaca-a antes', r.f USING ERRCODE = 'P0001';
  END LOOP;
END
$guarda$;

DROP FUNCTION IF EXISTS public._dir_regras_motivo(jsonb, uuid);
DROP FUNCTION IF EXISTS public._dir_conds_motivo(jsonb);
DROP FUNCTION IF EXISTS public._dir_leitura_motivo(jsonb);
DROP FUNCTION IF EXISTS public._dir_numeros_motivo(jsonb, numeric);

DO $drop$
DECLARE
  i int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname IN ('direcionamento_regras', 'direcionamento_leitura') AND NOT attisdropped) THEN
    RETURN;
  END IF;
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      LOCK TABLE public.tenant_config IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE public.tenant_config DROP CONSTRAINT IF EXISTS tenant_config_direcionamento_regras_chk;
      ALTER TABLE public.tenant_config DROP CONSTRAINT IF EXISTS tenant_config_direcionamento_leitura_chk;
      ALTER TABLE public.tenant_config DROP COLUMN IF EXISTS direcionamento_regras;
      ALTER TABLE public.tenant_config DROP COLUMN IF EXISTS direcionamento_leitura;
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      IF i = 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

COMMIT;
