-- DROP opcional da coluna tenant_config.loss_padrao (% Loss padrao da loja) e do CHECK tenant_config_loss_padrao_chk.
-- Rode SO depois do _down (20261231400000_loss_padrao_config_down.sql: salvar_config_loja ja de volta ao md5 b8a42330d722be4bee5601be04b6507b, sem citar loss_padrao), com o SITE ja
-- voltado e SEM nenhuma outra funcao citando loss_padrao (410000_down antes). APAGA dado (o % escolhido por loja). Exige confirmacao:
-- psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_loss_padrao='sim'" -f <este arquivo> (SET de SESSAO, nao SET LOCAL: este arquivo tem o proprio BEGIN).
-- Trava: AccessExclusive em public.tenant_config por ms (todo portao de modulo/RLS le esta tabela): lock_timeout 1500ms, ate 3x. HORARIO CALMO.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  n text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_loss_padrao', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'loss400_down_drop: confirme com um SET de SESSAO (nao SET LOCAL): psql -c "SET app.confirmo_apagar_loss_padrao=''sim''" -f <este arquivo> (APAGA o %% Loss padrao escolhido por loja)' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS DISTINCT FROM 'b8a42330d722be4bee5601be04b6507b' THEN
    RAISE EXCEPTION 'loss400_down_drop: rode o _down antes (salvar_config_loja ainda cita loss_padrao ou outra frente mexeu; md5 %)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.prosrc ~ 'loss_padrao';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'loss400_down_drop: funcoes ainda citam loss_padrao (%) - desfaca a 410000 antes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DO $drop$
DECLARE
  i int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname = 'loss_padrao' AND NOT attisdropped) THEN
    RETURN;
  END IF;
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      LOCK TABLE public.tenant_config IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE public.tenant_config DROP CONSTRAINT IF EXISTS tenant_config_loss_padrao_chk;
      ALTER TABLE public.tenant_config DROP COLUMN loss_padrao;
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      IF i = 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

NOTIFY pgrst, 'reload schema';

COMMIT;
