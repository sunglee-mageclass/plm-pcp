-- _down_drop de 20261229100000_ncm_oito_digitos.sql. SEPARADO e OPCIONAL: DROPA os 3 gatilhos trg_ncm_digitos (modelos, artigos,
-- aviamentos), depois a funcao fn_ncm_oito_digitos e devolve os comentarios das colunas ncm ao que era antes da ida. Idempotente.
-- EXIGE a funcao NEUTRA (rode antes o 20261229100000_ncm_oito_digitos_down.sql): recusa funcao com texto de ida ou desconhecido.
-- Roda DEPOIS do 20261229110000_ncm_oito_digitos_limpeza_down (que usa a porta app.ncm_sistema da funcao).
-- ⚠️ HORARIO CALMO: DROP TRIGGER (mesmo IF EXISTS de gatilho inexistente) toma AccessExclusive na PROPRIA tabela + ~16 de auth + 5 de
-- storage + 1 de realtime ATE O COMMIT (supautils policy_grants; medido nesta frente) -> o login espera. Por isso cada tabela e um DO
-- PROPRIO (sem BEGIN externo: a trava de cada DROP e solta ao fim do seu DO, e nao 3 acumuladas), com lock_timeout 1500ms e 3 tentativas.
-- So dropa se o gatilho EXISTE (guarda em pg_trigger) - reaplicar nao toma trava nenhuma. 55P03 apos as 3 = rode o arquivo de novo.
-- Aplicar com `psql -v ON_ERROR_STOP=1 -f` (nunca -1).
SET client_encoding = 'UTF8';

DO $guarda$
DECLARE
  v_md5 text;
BEGIN
  IF to_regprocedure('public.fn_ncm_oito_digitos()') IS NULL THEN
    RETURN;
  END IF;
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = 'public.fn_ncm_oito_digitos()'::regprocedure;
  IF v_md5 <> '64fca3dc412ba16b3517bed52c86133c' THEN
    RAISE EXCEPTION 'ncm_oito_digitos_down_drop: a funcao fn_ncm_oito_digitos nao esta NEUTRA (md5 %) - rode antes 20261229100000_ncm_oito_digitos_down.sql', v_md5
      USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DO $drop_modelos$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_ncm_digitos' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_ncm_digitos ON public.modelos;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_modelos$;

DO $drop_artigos$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.artigos'::regclass AND tgname = 'trg_ncm_digitos' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_ncm_digitos ON public.artigos;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_artigos$;

DO $drop_aviamentos$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.aviamentos'::regclass AND tgname = 'trg_ncm_digitos' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_ncm_digitos ON public.aviamentos;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_aviamentos$;

-- DROP da funcao (so catalogo, sem trava de tabela: os gatilhos ja foram dropados acima). Nao dropa se algum gatilho ainda a usa ou se outra
-- funcao de public a cita. Idempotente.
DO $drop_funcao$
DECLARE
  v_trg int;
  v_cita int;
BEGIN
  IF to_regprocedure('public.fn_ncm_oito_digitos()') IS NULL THEN
    RETURN;
  END IF;
  SELECT count(*) INTO v_trg FROM pg_trigger WHERE tgfoid = 'public.fn_ncm_oito_digitos()'::regprocedure AND NOT tgisinternal;
  IF v_trg > 0 THEN
    RAISE NOTICE 'ncm_oito_digitos_down_drop: fn_ncm_oito_digitos ainda e usada por % gatilho(s) - reaplique este arquivo (funcao nao dropada)', v_trg;
    RETURN;
  END IF;
  SELECT count(*) INTO v_cita
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.proname <> 'fn_ncm_oito_digitos' AND p.prosrc ~ 'fn_ncm_oito_digitos\M';
  IF v_cita > 0 THEN
    RAISE EXCEPTION 'ncm_oito_digitos_down_drop: % funcao(oes) ainda citam fn_ncm_oito_digitos - nao dropa', v_cita USING ERRCODE = 'P0001';
  END IF;
  DROP FUNCTION public.fn_ncm_oito_digitos();
END
$drop_funcao$;

-- comentarios das colunas: devolve o de antes SO se ainda e o da ida (nao pisa em comentario posterior de outra frente)
DO $comentarios$
BEGIN
  IF col_description('public.modelos'::regclass, (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.modelos'::regclass AND attname = 'ncm'))
       = 'NCM: so 8 numeros (gatilho trg_ncm_digitos)' THEN
    COMMENT ON COLUMN public.modelos.ncm IS 'NCM do Produto — texto livre (dígitos e pontos, validado no cliente, sem tabela oficial nem sugestão). NULL = vazio. F3.6.';
  END IF;
  IF col_description('public.artigos'::regclass, (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.artigos'::regclass AND attname = 'ncm'))
       = 'NCM: so 8 numeros (gatilho trg_ncm_digitos)' THEN
    COMMENT ON COLUMN public.artigos.ncm IS NULL;
  END IF;
  IF col_description('public.aviamentos'::regclass, (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.aviamentos'::regclass AND attname = 'ncm'))
       = 'NCM: so 8 numeros (gatilho trg_ncm_digitos)' THEN
    COMMENT ON COLUMN public.aviamentos.ncm IS NULL;
  END IF;
END
$comentarios$;
