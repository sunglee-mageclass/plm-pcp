-- Task 11.3 (fechamento — trava ESTRUTURAL do custo): GATILHOS trg_aab_custo_fechado nas 7 tabelas de composicao do card.
-- Modelo A (decisao do dono): criterio = auth.uid() (atravessa RPC DEFINER); sistema passa (sem JWT, GUC app.custo_sistema='on',
-- session_replication_role=replica do wipe, card novo/pai ausente). As 2 funcoes de gatilho vieram da 140000 (Task 11.2).
--
--   modelo_tecidos, modelo_tecido_oc_links, modelo_aviamentos, modelo_etiquetas, modelo_servico_mo -> fn_custo_fechado_composicao()
--   modelo_grades                                                                                 -> fn_custo_fechado_composicao('grades_programada')
--   modelo_tecido_variantes                                                                       -> fn_custo_fechado_composicao_tecido()
--
-- Cada gatilho: BEFORE INSERT OR UPDATE OR DELETE FOR EACH ROW (tgtype = 31, medido na copia: ROW 1 + BEFORE 2 + INSERT 4 + DELETE 8 +
-- UPDATE 16). Nome 'trg_aab_custo_fechado' fica logo depois de set_tenant_id_trg / trg_aaa_seg_pagina e antes de trg_colab_bump /
-- trg_enforce_* (ordem alfabetica; conferido em teste).
--
-- TRAVA (I1): CREATE TRIGGER pega SO ShareRowExclusive na PROPRIA tabela ate o fim da transacao (medido; nada em auth/storage/realtime).
-- NUNCA DROP TRIGGER na ida (DROP, mesmo IF EXISTS de gatilho inexistente, pega AccessExclusive em ~23 tabelas de auth/storage/realtime
-- via supautils e trava o LOGIN). Por isso este arquivo NAO tem BEGIN/COMMIT externo: cada tabela e um DO proprio (transacao
-- propria sob psql -f em autocommit) e solta o lock ao terminar, em vez de segurar as 7 ao mesmo tempo. Cada DO: guard DEFINITION-AWARE
-- em pg_trigger (pula so se ja existe ATIVO, com a MESMA funcao, tgtype 31 e os mesmos argumentos; existe divergente = RAISE ruidoso),
-- lock_timeout 1500ms e ate 3 tentativas com pg_sleep(1), restaurando o lock_timeout. 55P03 apos as 3 = rode o arquivo de novo (horario calmo).
-- Idempotente: reaplicar nao faz nada. Aplicar com `psql -v ON_ERROR_STOP=1 -f` (nunca -1, que reabriria uma transacao unica).
-- Ida: SO catalogo + 7 CREATE TRIGGER. Inverso: rollback/20261221141000_..._down_drop.sql (DROP TRIGGER, horario calmo). O NEUTRALIZAR
-- (freio sem trava) e o 20261221140000_down (as funcoes viram RETURN coalesce(NEW, OLD) e os gatilhos ficam inertes).

-- Pre-condicao: a 140000 (Task 11.2) tem de estar aplicada — as 2 funcoes existem e NAO estao neutralizadas.
DO $pre_gat$
DECLARE
  v_def text;
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.fn_custo_fechado_composicao()', 'public.fn_custo_fechado_composicao_tecido()'] LOOP
    IF to_regprocedure(f) IS NULL THEN
      RAISE EXCEPTION 'fechamento 11.3: % nao existe - aplique a 20261221140000 (Task 11.2) antes', f USING ERRCODE = 'P0001';
    END IF;
    v_def := pg_get_functiondef(to_regprocedure(f));
    IF v_def !~ '_custo_fechado_barra' THEN
      RAISE EXCEPTION 'fechamento 11.3: % esta neutralizada (o _down da 140000 rodou) - reaplique a 20261221140000 antes', f USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END $pre_gat$;

-- modelo_tecidos
DO $trg_modelo_tecidos$
DECLARE
  v_ok boolean;      -- gatilho ja existe IDENTICO (ativo, funcao certa, BEFORE INSERT OR UPDATE OR DELETE ROW, mesmos argumentos)
  v_existe boolean;  -- existe algum gatilho com esse nome (identico ou nao)
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_tecidos'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_tecidos'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_custo_fechado_composicao()'::regprocedure AND tgtype = 31
              AND tgnargs = 0)
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;  -- ja existe IDENTICO (reaplicacao): nada a fazer, sem trava.
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'fechamento 11.3: trg_aab_custo_fechado em modelo_tecidos existe divergente (desabilitado ou outra funcao/evento/argumento) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_custo_fechado
        BEFORE INSERT OR UPDATE OR DELETE ON public.modelo_tecidos
        FOR EACH ROW EXECUTE FUNCTION public.fn_custo_fechado_composicao();
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;  -- criado
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;  -- desiste: rode a migration de novo em horario calmo
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $trg_modelo_tecidos$;

-- modelo_tecido_oc_links
DO $trg_modelo_tecido_oc_links$
DECLARE
  v_ok boolean;      -- gatilho ja existe IDENTICO (ativo, funcao certa, BEFORE INSERT OR UPDATE OR DELETE ROW, mesmos argumentos)
  v_existe boolean;  -- existe algum gatilho com esse nome (identico ou nao)
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_tecido_oc_links'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_tecido_oc_links'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_custo_fechado_composicao()'::regprocedure AND tgtype = 31
              AND tgnargs = 0)
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;  -- ja existe IDENTICO (reaplicacao): nada a fazer, sem trava.
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'fechamento 11.3: trg_aab_custo_fechado em modelo_tecido_oc_links existe divergente (desabilitado ou outra funcao/evento/argumento) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_custo_fechado
        BEFORE INSERT OR UPDATE OR DELETE ON public.modelo_tecido_oc_links
        FOR EACH ROW EXECUTE FUNCTION public.fn_custo_fechado_composicao();
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;  -- criado
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;  -- desiste: rode a migration de novo em horario calmo
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $trg_modelo_tecido_oc_links$;

-- modelo_aviamentos
DO $trg_modelo_aviamentos$
DECLARE
  v_ok boolean;      -- gatilho ja existe IDENTICO (ativo, funcao certa, BEFORE INSERT OR UPDATE OR DELETE ROW, mesmos argumentos)
  v_existe boolean;  -- existe algum gatilho com esse nome (identico ou nao)
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_aviamentos'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_aviamentos'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_custo_fechado_composicao()'::regprocedure AND tgtype = 31
              AND tgnargs = 0)
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;  -- ja existe IDENTICO (reaplicacao): nada a fazer, sem trava.
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'fechamento 11.3: trg_aab_custo_fechado em modelo_aviamentos existe divergente (desabilitado ou outra funcao/evento/argumento) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_custo_fechado
        BEFORE INSERT OR UPDATE OR DELETE ON public.modelo_aviamentos
        FOR EACH ROW EXECUTE FUNCTION public.fn_custo_fechado_composicao();
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;  -- criado
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;  -- desiste: rode a migration de novo em horario calmo
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $trg_modelo_aviamentos$;

-- modelo_etiquetas
DO $trg_modelo_etiquetas$
DECLARE
  v_ok boolean;      -- gatilho ja existe IDENTICO (ativo, funcao certa, BEFORE INSERT OR UPDATE OR DELETE ROW, mesmos argumentos)
  v_existe boolean;  -- existe algum gatilho com esse nome (identico ou nao)
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_etiquetas'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_etiquetas'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_custo_fechado_composicao()'::regprocedure AND tgtype = 31
              AND tgnargs = 0)
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;  -- ja existe IDENTICO (reaplicacao): nada a fazer, sem trava.
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'fechamento 11.3: trg_aab_custo_fechado em modelo_etiquetas existe divergente (desabilitado ou outra funcao/evento/argumento) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_custo_fechado
        BEFORE INSERT OR UPDATE OR DELETE ON public.modelo_etiquetas
        FOR EACH ROW EXECUTE FUNCTION public.fn_custo_fechado_composicao();
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;  -- criado
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;  -- desiste: rode a migration de novo em horario calmo
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $trg_modelo_etiquetas$;

-- modelo_servico_mo
DO $trg_modelo_servico_mo$
DECLARE
  v_ok boolean;      -- gatilho ja existe IDENTICO (ativo, funcao certa, BEFORE INSERT OR UPDATE OR DELETE ROW, mesmos argumentos)
  v_existe boolean;  -- existe algum gatilho com esse nome (identico ou nao)
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_servico_mo'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_servico_mo'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_custo_fechado_composicao()'::regprocedure AND tgtype = 31
              AND tgnargs = 0)
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;  -- ja existe IDENTICO (reaplicacao): nada a fazer, sem trava.
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'fechamento 11.3: trg_aab_custo_fechado em modelo_servico_mo existe divergente (desabilitado ou outra funcao/evento/argumento) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_custo_fechado
        BEFORE INSERT OR UPDATE OR DELETE ON public.modelo_servico_mo
        FOR EACH ROW EXECUTE FUNCTION public.fn_custo_fechado_composicao();
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;  -- criado
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;  -- desiste: rode a migration de novo em horario calmo
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $trg_modelo_servico_mo$;

-- modelo_grades
DO $trg_modelo_grades$
DECLARE
  v_ok boolean;      -- gatilho ja existe IDENTICO (ativo, funcao certa, BEFORE INSERT OR UPDATE OR DELETE ROW, mesmos argumentos)
  v_existe boolean;  -- existe algum gatilho com esse nome (identico ou nao)
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_grades'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_grades'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_custo_fechado_composicao()'::regprocedure AND tgtype = 31
              AND tgnargs = 1 AND tgargs = (convert_to('grades_programada', 'UTF8') || '\x00'::bytea))
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;  -- ja existe IDENTICO (reaplicacao): nada a fazer, sem trava.
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'fechamento 11.3: trg_aab_custo_fechado em modelo_grades existe divergente (desabilitado ou outra funcao/evento/argumento) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_custo_fechado
        BEFORE INSERT OR UPDATE OR DELETE ON public.modelo_grades
        FOR EACH ROW EXECUTE FUNCTION public.fn_custo_fechado_composicao('grades_programada');
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;  -- criado
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;  -- desiste: rode a migration de novo em horario calmo
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $trg_modelo_grades$;

-- modelo_tecido_variantes
DO $trg_modelo_tecido_variantes$
DECLARE
  v_ok boolean;      -- gatilho ja existe IDENTICO (ativo, funcao certa, BEFORE INSERT OR UPDATE OR DELETE ROW, mesmos argumentos)
  v_existe boolean;  -- existe algum gatilho com esse nome (identico ou nao)
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_tecido_variantes'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_tecido_variantes'::regclass AND tgname = 'trg_aab_custo_fechado' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_custo_fechado_composicao_tecido()'::regprocedure AND tgtype = 31
              AND tgnargs = 0)
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;  -- ja existe IDENTICO (reaplicacao): nada a fazer, sem trava.
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'fechamento 11.3: trg_aab_custo_fechado em modelo_tecido_variantes existe divergente (desabilitado ou outra funcao/evento/argumento) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_custo_fechado
        BEFORE INSERT OR UPDATE OR DELETE ON public.modelo_tecido_variantes
        FOR EACH ROW EXECUTE FUNCTION public.fn_custo_fechado_composicao_tecido();
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;  -- criado
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;  -- desiste: rode a migration de novo em horario calmo
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $trg_modelo_tecido_variantes$;
