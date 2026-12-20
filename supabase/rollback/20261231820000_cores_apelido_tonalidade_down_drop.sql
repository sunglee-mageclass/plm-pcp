-- Volta COMPLETA da 20261231820000_cores_apelido_tonalidade (OPCIONAL, DEPOIS do _down, em HORARIO CALMO):
-- apaga o gatilho `trg_cores_apelido_tonalidade`, a funcao `fn_cores_apelido_tonalidade()`, a constraint
-- `chk_cores_apelido_tonalidade` e a coluna `public.cores_apelido.tonalidade`.
-- Se houver alguma cor apelido com `tonalidade` preenchida, exige SET de SESSAO (nao SET LOCAL, pois este arquivo tem BEGIN proprio):
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_cores_apelido_tonalidade = 'sim'" -f <este arquivo>
-- Idempotente.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
  n bigint := 0;
BEGIN
  FOR r IN SELECT proname, pg_get_functiondef(oid) AS def
             FROM pg_proc
            WHERE pronamespace = 'public'::regnamespace
              AND prokind = 'f'
              AND proname <> 'fn_cores_apelido_tonalidade' LOOP
    IF r.def LIKE '%tonalidade%' THEN
      RAISE EXCEPTION 'cor_ton820_dd: rode 20261231830000_tonalidade_exportar_relatorio_down antes (% ainda cita tonalidade)', r.proname USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public.fn_cores_apelido_tonalidade()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_cores_apelido_tonalidade()')));
    IF v <> 'f3ec3b4f214534098c54801bbe7774c6' THEN
      RAISE EXCEPTION 'cor_ton820_dd: rode 20261231820000_cores_apelido_tonalidade_down antes (md5 atual %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'cores_apelido' AND column_name = 'tonalidade') THEN
    EXECUTE 'SELECT count(*) FROM public.cores_apelido WHERE tonalidade IS NOT NULL' INTO n;
    IF n > 0 AND coalesce(current_setting('app.confirmo_apagar_cores_apelido_tonalidade', true), '') <> 'sim' THEN
      RAISE EXCEPTION 'cor_ton820_dd: % cor(es) apelido com tonalidade gravada; use SET de sessao app.confirmo_apagar_cores_apelido_tonalidade = ''sim''', n USING ERRCODE = 'P0001';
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
      DROP TRIGGER IF EXISTS trg_cores_apelido_tonalidade ON public.cores_apelido;
      DROP FUNCTION IF EXISTS public.fn_cores_apelido_tonalidade();
      ALTER TABLE public.cores_apelido DROP CONSTRAINT IF EXISTS chk_cores_apelido_tonalidade;
      ALTER TABLE public.cores_apelido DROP COLUMN IF EXISTS tonalidade;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'cor_ton820_dd: nao consegui a trava de public.cores_apelido em 3 tentativas - nada mudou' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'cores_apelido' AND column_name = 'tonalidade')
     OR EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = 'public.cores_apelido'::regclass AND conname = 'chk_cores_apelido_tonalidade')
     OR EXISTS (SELECT 1 FROM pg_trigger
                 WHERE tgrelid = 'public.cores_apelido'::regclass AND tgname = 'trg_cores_apelido_tonalidade' AND NOT tgisinternal)
     OR to_regprocedure('public.fn_cores_apelido_tonalidade()') IS NOT NULL THEN
    RAISE EXCEPTION 'cor_ton820_dd_pos: sobrou objeto da 820000' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
