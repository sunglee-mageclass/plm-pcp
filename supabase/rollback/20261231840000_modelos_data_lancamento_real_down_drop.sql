-- Volta COMPLETA da 20261231840000_modelos_data_lancamento_real (OPCIONAL, DEPOIS do _down, em HORARIO CALMO):
-- apaga o gatilho `trg_kanban_fila_upd_dlr` e a coluna `public.modelos.data_lancamento_real`.
-- Se houver algum modelo com `data_lancamento_real` preenchida, exige SET de SESSAO (nao SET LOCAL, pois este arquivo tem BEGIN proprio):
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_data_lancamento_real = 'sim'" -f <este arquivo>
-- Idempotente.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  n bigint := 0;
BEGIN
  FOR r IN SELECT proname, pg_get_functiondef(oid) AS def
             FROM pg_proc
            WHERE pronamespace = 'public'::regnamespace
              AND prokind = 'f' LOOP
    IF r.def LIKE '%data_lancamento_real%' THEN
      RAISE EXCEPTION 'dlr840_dd: rode os _down de 850000 e 840000 antes (% ainda cita data_lancamento_real)', r.proname USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name = 'data_lancamento_real') THEN
    EXECUTE 'SELECT count(*) FROM public.modelos WHERE data_lancamento_real IS NOT NULL' INTO n;
    IF n > 0 AND coalesce(current_setting('app.confirmo_apagar_data_lancamento_real', true), '') <> 'sim' THEN
      RAISE EXCEPTION 'dlr840_dd: % modelo(s) com data_lancamento_real gravada; use SET de sessao app.confirmo_apagar_data_lancamento_real = ''sim''', n USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

DO $drop$
DECLARE
  i int;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      DROP TRIGGER IF EXISTS trg_kanban_fila_upd_dlr ON public.modelos;
      ALTER TABLE public.modelos DROP COLUMN IF EXISTS data_lancamento_real;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'dlr840_dd: nao consegui a trava de public.modelos em 3 tentativas - nada mudou' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name = 'data_lancamento_real')
     OR EXISTS (SELECT 1 FROM pg_trigger
                 WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_kanban_fila_upd_dlr' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'dlr840_dd_pos: sobrou objeto da 840000' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
