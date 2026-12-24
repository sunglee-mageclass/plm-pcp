-- DROP opcional da frente "Campos obrigatorios, nivel 1 e 2" (Task 1): apaga public.obrig_definir_permitidos(uuid,text[]), public._obrig_definir_permitidos_core(uuid,text[]), a tabela public.tenant_config_obrig_permitidos
-- (com o gatilho de Auditoria e as linhas), as colunas tenant_config.obrig_colunas / obrig_exige_envio (com o CHECK tenant_config_obrig_colunas_chk) e public._obrig_catalogo().
-- Rode SO depois do _down (20261231993000_obrig_config_down.sql: salvar_config_loja sem citar as colunas) e DEPOIS do _down_drop da 994000 e das seguintes (elas citam o catalogo): a guarda abaixo recusa enquanto QUALQUER outra funcao de
-- public (fora as 3 desta migration, excluidas pelo nome) ainda citar _obrig_catalogo(, _obrig_definir_permitidos_core(, a tabela ou as colunas - isto e, enquanto o _down_drop da 994000 nao tiver rodado.
-- APAGA dado (a lista de cada loja e a coluna escolhida por cada loja). Exige confirmacao na MESMA sessao do arquivo (SET LOCAL nao vale fora de transacao):
-- Exemplo: psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_obrig_config='sim'" -f supabase/rollback/20261231993000_obrig_config_down_drop.sql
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
  IF coalesce(current_setting('app.confirmo_apagar_obrig_config', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'obrig993_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_obrig_config=''sim''" -f <arquivo> (APAGA a lista de campos obrigatorios de cada loja e a coluna escolhida por loja)' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS NOT DISTINCT FROM 'c7bedf2d79ae66c10e31e1add7189397' THEN
    RAISE EXCEPTION 'obrig993_down_drop: rode o _down antes (salvar_config_loja ainda e o texto da 993000; md5 %)', v USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('_obrig_catalogo', '_obrig_definir_permitidos_core', 'obrig_definir_permitidos')
     AND (p.prosrc ~ '_obrig_catalogo\(' OR p.prosrc ~ '_obrig_definir_permitidos_core\(' OR p.prosrc ~ 'tenant_config_obrig_permitidos' OR p.prosrc ~ 'obrig_colunas' OR p.prosrc ~ 'obrig_exige_envio');
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'obrig993_down_drop: funcoes ainda citam o catalogo, o _core, a tabela ou as colunas da 993000 (%) - rode antes o _down_drop da 994000 e das seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public.obrig_definir_permitidos(uuid, text[]);
DROP FUNCTION IF EXISTS public._obrig_definir_permitidos_core(uuid, text[]);
DROP TABLE IF EXISTS public.tenant_config_obrig_permitidos;

DO $drop$
DECLARE
  i int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname IN ('obrig_colunas', 'obrig_exige_envio') AND NOT attisdropped)
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass AND conname = 'tenant_config_obrig_colunas_chk') THEN
    RETURN;
  END IF;
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      LOCK TABLE public.tenant_config IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE public.tenant_config
        DROP CONSTRAINT IF EXISTS tenant_config_obrig_colunas_chk,
        DROP COLUMN IF EXISTS obrig_colunas,
        DROP COLUMN IF EXISTS obrig_exige_envio;
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      IF i = 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

DROP FUNCTION IF EXISTS public._obrig_catalogo();

NOTIFY pgrst, 'reload schema';

COMMIT;
