-- Volta COMPLETA da 20261231470000_lacrado_colunas_rpcs (OPCIONAL, DEPOIS do _down e do _down_drop da 480000, em HORARIO CALMO): apaga o gatilho
-- trg_aab_lacrado_so_rpc, o CHECK modelos_lacrado_aberto_sem_autor_chk, as colunas modelos.lacrado_em e modelos.lacrado_por_nome e as funcoes
-- fn_lacrado_so_rpc e _lacrado_grade_canon. A coluna `lacrado` (da frente anterior) FICA.
-- AccessExclusive em public.modelos ate o COMMIT (DROP TRIGGER/DROP CONSTRAINT/DROP COLUMN): lock_timeout 1500ms + 3 tentativas dentro do arquivo
-- (55P03 = nada mudou, rodar de novo). Recusas (P0001, NADA muda): (1) o _down nao foi rodado; (2) a trava da grade (480000) ainda tem funcao viva
-- que usa a grade canonica; (3) ha card com autor gravado (lacrado_em/lacrado_por_nome) e `SET app.confirmo_apagar_lacrado_autor = 'sim'` (SET de SESSAO, nao SET LOCAL: este arquivo tem o proprio BEGIN)
-- nao foi dado na mesma conexao (o nome de quem lacrou e informacao que NAO se recupera). Idempotente. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v_autor bigint := 0;
  v text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
               AND proname IN ('fechar_lacrado', 'reabrir_lacrado', '_fechar_lacrado_core', '_reabrir_lacrado_core')) THEN
    RAISE EXCEPTION 'lacrado470_dd: rode o 20261231470000_lacrado_colunas_rpcs_down antes - as RPCs de fechar/reabrir ainda existem' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_lacrado_so_rpc()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_lacrado_so_rpc()')));
    IF v NOT IN ('77cf7c8fc6649cddcabb3f873b834893', '63cf2b44b331577a374fff5e1b90e4c1') THEN
      RAISE EXCEPTION 'lacrado470_dd: fn_lacrado_so_rpc com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname <> '_lacrado_grade_canon'
                AND p.prosrc LIKE '%_lacrado_grade_canon%') THEN
    RAISE EXCEPTION 'lacrado470_dd: ha funcao que ainda usa a grade canonica (a trava da 480000) - rode o _down_drop da 480000 antes' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos'
        AND column_name IN ('lacrado_em', 'lacrado_por_nome')) = 2 THEN
    EXECUTE 'SELECT count(*) FROM public.modelos WHERE lacrado_em IS NOT NULL OR lacrado_por_nome IS NOT NULL' INTO v_autor;
    IF v_autor > 0 AND coalesce(current_setting('app.confirmo_apagar_lacrado_autor', true), '') <> 'sim' THEN
      RAISE EXCEPTION 'lacrado470_dd: % card(s) com autor/data de lacrado gravados; para apagar de vez, um SET de SESSAO (nao SET LOCAL): psql -c "SET app.confirmo_apagar_lacrado_autor=''sim''" -f <este arquivo>', v_autor USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

DO $drop$
DECLARE
  i int;
  v_lt text := current_setting('lock_timeout', true);
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER IF EXISTS trg_aab_lacrado_so_rpc ON public.modelos;
      ALTER TABLE public.modelos DROP CONSTRAINT IF EXISTS modelos_lacrado_aberto_sem_autor_chk;
      ALTER TABLE public.modelos DROP COLUMN IF EXISTS lacrado_em, DROP COLUMN IF EXISTS lacrado_por_nome;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF i = 3 THEN
        RAISE EXCEPTION 'lacrado470_dd: nao consegui a trava de public.modelos em 3 tentativas - nada mudou; rode de novo em horario calmo' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

DROP FUNCTION IF EXISTS public.fn_lacrado_so_rpc();
DROP FUNCTION IF EXISTS public._lacrado_grade_canon(jsonb, integer);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name IN ('lacrado_em', 'lacrado_por_nome'))
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_aab_lacrado_so_rpc')
     OR EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.modelos'::regclass AND conname = 'modelos_lacrado_aberto_sem_autor_chk')
     OR EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('fn_lacrado_so_rpc', '_lacrado_grade_canon')) THEN
    RAISE EXCEPTION 'lacrado470_dd_pos: sobrou objeto da 470000' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name = 'lacrado') THEN
    RAISE EXCEPTION 'lacrado470_dd_pos: a coluna lacrado (frente anterior) sumiu' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
