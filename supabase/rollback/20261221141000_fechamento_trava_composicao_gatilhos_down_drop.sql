-- _down_drop da Task 11.3 (fechamento — trava estrutural, gatilhos). SEPARADO e OPCIONAL: DROPA os 7 gatilhos trg_aab_custo_fechado.
-- Roda ANTES do _down da 140000 (20261221140000_down) ou DEPOIS dele (as funcoes neutras ficam penduradas, inertes); o freio SEM trava e
-- o _down da 140000 (neutraliza). NAO dropa as funcoes (isso e do _down_drop da 140000/11.2, se existir). Idempotente.
-- ⚠️ HORARIO CALMO: DROP TRIGGER (mesmo IF EXISTS de gatilho inexistente) toma AccessExclusive em 1 tabela de public + ~16 de auth + 5
-- de storage + 1 de realtime ATE O COMMIT (supautils policy_grants; medido) -> o login espera. Por isso cada tabela e um DO PROPRIO
-- (sem BEGIN externo: a trava de cada DROP e solta ao fim do seu DO, e nao 7 acumuladas), com lock_timeout 1500ms e 3 tentativas.
-- So dropa se o gatilho EXISTE (guard em pg_trigger) — reaplicar nao toma trava nenhuma. 55P03 apos as 3 = rode o arquivo de novo.
-- Aplicar com `psql -v ON_ERROR_STOP=1 -f` (nunca -1).

DO $drop_modelo_tecido_variantes$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_tecido_variantes'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_aab_custo_fechado ON public.modelo_tecido_variantes;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_modelo_tecido_variantes$;

DO $drop_modelo_grades$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_grades'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_aab_custo_fechado ON public.modelo_grades;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_modelo_grades$;

DO $drop_modelo_servico_mo$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_servico_mo'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_aab_custo_fechado ON public.modelo_servico_mo;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_modelo_servico_mo$;

DO $drop_modelo_etiquetas$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_etiquetas'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_aab_custo_fechado ON public.modelo_etiquetas;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_modelo_etiquetas$;

DO $drop_modelo_aviamentos$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_aviamentos'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_aab_custo_fechado ON public.modelo_aviamentos;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_modelo_aviamentos$;

DO $drop_modelo_tecido_oc_links$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_tecido_oc_links'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_aab_custo_fechado ON public.modelo_tecido_oc_links;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_modelo_tecido_oc_links$;

DO $drop_modelo_tecidos$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_tecidos'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_aab_custo_fechado ON public.modelo_tecidos;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_modelo_tecidos$;
