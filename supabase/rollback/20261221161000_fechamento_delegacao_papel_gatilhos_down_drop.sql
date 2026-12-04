-- _down_drop da Task 11.5 (fechamento — I2, gatilhos). SEPARADO e OPCIONAL: DROPA os 3 gatilhos (trg_aab_preco_perm_so_rpc em
-- user_permissions e papel_permissoes; trg_aab_papel_so_rpc em users). Roda ANTES do _down da 160000 ou DEPOIS dele (as funcoes neutras
-- ficam penduradas, inertes); o freio SEM trava e o _down da 160000 (neutraliza). NAO dropa as funcoes. Idempotente.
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
