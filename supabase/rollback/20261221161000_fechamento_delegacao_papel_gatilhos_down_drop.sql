-- _down_drop da Task 11.5 (fechamento — I2, gatilhos). SEPARADO e OPCIONAL: DROPA os 3 gatilhos (trg_aab_preco_perm_so_rpc em
-- user_permissions e papel_permissoes; trg_aab_papel_so_rpc em users). Roda ANTES do _down da 160000 ou DEPOIS dele (as funcoes neutras
-- ficam penduradas, inertes); o freio SEM trava e o _down da 160000 (neutraliza). [Task 11.8 / Minor 5] NO FIM dropa tambem as 2 funcoes
-- de gatilho (fn_preco_perm_so_rpc e fn_papel_so_por_rpc), se nenhum gatilho as usa e nenhuma outra funcao de public as cita (o _down da
-- 160000 so as neutraliza e tolera a ausencia delas). Idempotente.
-- ⚠️ HORARIO CALMO: DROP TRIGGER (mesmo IF EXISTS de gatilho inexistente) toma AccessExclusive em 1 tabela de public + ~16 de auth + 5
-- de storage + 1 de realtime ATE O COMMIT (supautils policy_grants; medido) -> o login espera. Por isso cada tabela e um DO PROPRIO
-- (sem BEGIN externo: a trava de cada DROP e solta ao fim do seu DO, e nao 3 acumuladas), com lock_timeout 1500ms e 3 tentativas.
-- So dropa se o gatilho EXISTE (guard em pg_trigger) — reaplicar nao toma trava nenhuma. 55P03 apos as 3 = rode o arquivo de novo.
-- Aplicar com `psql -v ON_ERROR_STOP=1 -f` (nunca -1).

DO $drop_users$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.users'::regclass AND tgname = 'trg_aab_papel_so_rpc' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_aab_papel_so_rpc ON public.users;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_users$;

DO $drop_papel_permissoes$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.papel_permissoes'::regclass AND tgname = 'trg_aab_preco_perm_so_rpc' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_aab_preco_perm_so_rpc ON public.papel_permissoes;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_papel_permissoes$;

DO $drop_user_permissions$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.user_permissions'::regclass AND tgname = 'trg_aab_preco_perm_so_rpc' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_aab_preco_perm_so_rpc ON public.user_permissions;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_user_permissions$;

-- [Task 11.8 / Minor 5] DROP das 2 funcoes de gatilho (so catalogo, sem trava de tabela: os gatilhos ja foram dropados acima). O _down da
-- 160000 tolera a ausencia delas (to_regprocedure). prokind='f'. Idempotente (DROP IF EXISTS).
DO $drop_funcoes$
DECLARE
  v_fn text;
  v_cita int;
  v_trg int;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['fn_preco_perm_so_rpc', 'fn_papel_so_por_rpc'] LOOP
    IF to_regprocedure('public.' || v_fn || '()') IS NULL THEN
      CONTINUE;
    END IF;
    SELECT count(*) INTO v_trg FROM pg_trigger WHERE tgfoid = ('public.' || v_fn || '()')::regprocedure AND NOT tgisinternal;
    IF v_trg > 0 THEN
      RAISE NOTICE '_down_drop 11.5: % ainda e usada por % gatilho(s) - reaplique este arquivo (nada dropado)', v_fn, v_trg;
      CONTINUE;
    END IF;
    SELECT count(*) INTO v_cita
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.prokind = 'f'
       AND p.proname NOT IN ('fn_preco_perm_so_rpc', 'fn_papel_so_por_rpc')
       AND p.prosrc ~ (v_fn || '\M');
    IF v_cita > 0 THEN
      RAISE EXCEPTION '_down_drop 11.5: % funcao(oes) ainda citam % - nao dropa', v_cita, v_fn USING ERRCODE = 'P0001';
    END IF;
    EXECUTE format('DROP FUNCTION IF EXISTS public.%I()', v_fn);
  END LOOP;
END $drop_funcoes$;
