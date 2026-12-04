-- _down_drop da Task 3 (fechamento — travas). SEPARADO e OPCIONAL: roda DEPOIS do _down (20261221120000_fechamento_travas_down.sql)
-- e DEPOIS do _down da 140000 (LIFO), em HORARIO CALMO. DROPA o gatilho trg_aab_seg_fechamento e as funcoes
-- fn_seg_fechamento_direto / _custo_fechado_barra. ⚠️ DROP TRIGGER toma AccessExclusive em ~23 tabelas de auth/storage/realtime
-- (supautils policy_grants) ate o COMMIT -> login espera. lock_timeout + 3 tentativas.
-- RECUSA se alguma funcao de public ainda CITA o que vai dropar (como os _down_drop das Tasks anteriores).

BEGIN;

-- Pre-condicao: ninguem mais cita _custo_fechado_barra nem fn_seg_fechamento_direto (fora delas mesmas e deste arquivo).
DO $pre$
DECLARE
  v_cita int;
BEGIN
  -- a fn_seg_fechamento_direto TEM de estar NEUTRA (o _down ja rodou); senao o gatilho ainda e autoridade e nao se dropa.
  IF pg_get_functiondef('public.fn_seg_fechamento_direto()'::regprocedure) ~ 'custo_fechado_em|preco_varejo_fechado_em|preco_atacado_fechado_em' THEN
    RAISE EXCEPTION '_down_drop Task 3: rode o _down (neutraliza) ANTES deste _down_drop' USING ERRCODE = 'P0001';
  END IF;
  -- prokind='f': pg_get_functiondef falha em agregada/janela/procedure ("array_agg is an aggregate function").
  SELECT count(*) INTO v_cita
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.prokind = 'f'
     AND p.proname NOT IN ('_custo_fechado_barra', 'fn_seg_fechamento_direto')
     AND pg_get_functiondef(p.oid) ~ '_custo_fechado_barra\s*\(';
  IF v_cita > 0 THEN
    RAISE EXCEPTION '_down_drop Task 3: % funcao(oes) ainda citam _custo_fechado_barra — desfaca as migrations 130000/140000/150000 antes (LIFO)', v_cita USING ERRCODE = 'P0001';
  END IF;
END $pre$;

-- DROP do gatilho (AccessExclusive em auth/storage ate o COMMIT): lock_timeout + 3 tentativas.
DO $drop_trg$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_aab_seg_fechamento' AND NOT tgisinternal) THEN
    RETURN;
  END IF;
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER trg_aab_seg_fechamento ON public.modelos;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END $drop_trg$;

DROP FUNCTION IF EXISTS public.fn_seg_fechamento_direto();
DROP FUNCTION IF EXISTS public._custo_fechado_barra(uuid, boolean);

COMMIT;
