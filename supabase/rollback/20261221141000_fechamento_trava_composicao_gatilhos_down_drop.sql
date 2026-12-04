-- _down_drop da Task 11.3 (fechamento — trava estrutural, gatilhos). SEPARADO e OPCIONAL: DROPA os 7 gatilhos trg_aab_custo_fechado e,
-- NO FIM, as 2 funcoes de gatilho (fn_custo_fechado_composicao e fn_custo_fechado_composicao_tecido) [Task 11.8 / Minor 5]. Nao existe
-- _down_drop da 140000: este arquivo e o unico que dropa essas 2 funcoes (o _down da 140000 so as NEUTRALIZA).
-- O freio SEM trava e o _down da 140000 (neutraliza). Os 7 gatilhos podem ser dropados ANTES ou DEPOIS dele; as 2 FUNCOES so sao dropadas
-- se (a) ja estao NEUTRAS (o _down da 140000 rodou — senao ele as recriaria neutras e orfas), (b) nenhum gatilho ainda as usa e (c)
-- nenhuma outra funcao de public as cita. Caso contrario NAO dropa e avisa (NOTICE): rode o _down da 140000 e reaplique este arquivo. Idempotente.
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

-- [Task 11.8 / Minor 5] DROP das 2 funcoes de gatilho (so catalogo, sem trava de tabela: os gatilhos ja foram dropados acima).
-- prokind='f': pg_get_functiondef/prosrc em agregada/janela/procedure nao se aplica. Idempotente (DROP IF EXISTS).
DO $drop_funcoes$
DECLARE
  v_fn text;
  v_cita int;
  v_trg int;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['fn_custo_fechado_composicao', 'fn_custo_fechado_composicao_tecido'] LOOP
    IF to_regprocedure('public.' || v_fn || '()') IS NULL THEN
      CONTINUE;
    END IF;
    -- (a) so se NEUTRA (corpo do _down da 140000, RETURN coalesce(NEW, OLD)): ainda chamando a barra de custo = a trava e a autoridade;
    -- o _down da 140000 vem antes.
    IF pg_get_functiondef(('public.' || v_fn || '()')::regprocedure) ~ '_custo_fechado_barra' THEN
      RAISE NOTICE '_down_drop 11.3: % ainda NAO esta neutra - rode o _down da 140000 e reaplique este arquivo (nada dropado)', v_fn;
      CONTINUE;
    END IF;
    -- (b) nenhum gatilho ainda usa a funcao (DROP FUNCTION recusaria; checa antes para dar mensagem clara).
    SELECT count(*) INTO v_trg FROM pg_trigger WHERE tgfoid = ('public.' || v_fn || '()')::regprocedure AND NOT tgisinternal;
    IF v_trg > 0 THEN
      RAISE NOTICE '_down_drop 11.3: % ainda e usada por % gatilho(s) - reaplique este arquivo (nada dropado)', v_fn, v_trg;
      CONTINUE;
    END IF;
    -- (c) nenhuma OUTRA funcao de public cita o nome (prosrc; \M = fim de palavra, para o prefixo nao casar com a variante _tecido).
    SELECT count(*) INTO v_cita
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.prokind = 'f'
       AND p.proname NOT IN ('fn_custo_fechado_composicao', 'fn_custo_fechado_composicao_tecido')
       AND p.prosrc ~ (v_fn || '\M');
    IF v_cita > 0 THEN
      RAISE EXCEPTION '_down_drop 11.3: % funcao(oes) ainda citam % - nao dropa', v_cita, v_fn USING ERRCODE = 'P0001';
    END IF;
    EXECUTE format('DROP FUNCTION IF EXISTS public.%I()', v_fn);
  END LOOP;
END $drop_funcoes$;
