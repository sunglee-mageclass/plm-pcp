-- DROP opcional da coluna tenant_config.markup_modo (Markup Avancado T1).
-- Rode SO depois do _down (salvar_config_loja ja de volta ao md5 08382539bfa5f7429ee1fd61f6032d0a, sem citar markup_modo) e com o SITE
-- ja voltado. APAGA dado (o modo escolhido por loja). Exige confirmacao: SET LOCAL app.confirmo_apagar_markup_modo='sim'.
-- Trava: AccessExclusive em public.tenant_config por ms (todo portao de modulo/RLS le esta tabela): lock_timeout 1500ms, ate 3x. HORARIO CALMO.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_markup_modo', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'markup_modo_down_drop: confirme com SET LOCAL app.confirmo_apagar_markup_modo=''sim'' (APAGA o modo escolhido por loja)' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS DISTINCT FROM '08382539bfa5f7429ee1fd61f6032d0a' THEN
    RAISE EXCEPTION 'markup_modo_down_drop: rode o _down antes (salvar_config_loja ainda cita markup_modo; md5 %)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DO $drop$
DECLARE
  i int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname = 'markup_modo' AND NOT attisdropped) THEN
    RETURN;
  END IF;
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      LOCK TABLE public.tenant_config IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE public.tenant_config DROP CONSTRAINT IF EXISTS tenant_config_markup_modo_chk;
      ALTER TABLE public.tenant_config DROP COLUMN markup_modo;
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      IF i = 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

COMMIT;
