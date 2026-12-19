-- Volta COMPLETA da 20261231480000_lacrado_trava_grade (OPCIONAL, DEPOIS do _down (FREIO) e ANTES do _down_drop da 470000, em HORARIO CALMO): apaga o gatilho
-- trg_aab_lacrado_grade (modelo_grades) e as funcoes fn_lacrado_grade e _lacrado_card. Nao mexe na ACL da _lacrado_grade_canon (a 480000 nao a alterou).
-- DROP TRIGGER pega ACCESS EXCLUSIVE em modelo_grades ate o COMMIT: lock_timeout 1500ms + 3 tentativas dentro do arquivo (55P03 = nada mudou, rodar de novo).
-- Recusas (P0001, NADA muda): o _down (FREIO) nao foi rodado (a funcao do gatilho ainda tem a trava); funcao de gatilho com texto desconhecido; gatilho de nome
-- desta frente apontando para outra funcao. Idempotente. NUNCA \i dentro de BEGIN...ROLLBACK. Sem FREIO antes, a trava da grade continuaria viva sem as RPCs de
-- reabrir; por isso a recusa.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public.fn_lacrado_grade()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_lacrado_grade()')));
    IF v <> 'd92246640663c58c4aaf35056a02b5c3' THEN
      RAISE EXCEPTION 'lacrado480_dd: fn_lacrado_grade nao esta neutra (md5 %) - rode o 20261231480000_lacrado_trava_grade_down (FREIO) antes', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname = 'trg_aab_lacrado_grade'
               AND NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = t.tgfoid AND p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_lacrado_grade')) THEN
    RAISE EXCEPTION 'lacrado480_dd: trg_aab_lacrado_grade aponta para outra funcao' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DO $drop$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER IF EXISTS trg_aab_lacrado_grade ON public.modelo_grades;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

DROP FUNCTION IF EXISTS public.fn_lacrado_grade();
DROP FUNCTION IF EXISTS public._lacrado_card(uuid);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('fn_lacrado_grade', '_lacrado_card')) THEN
    RAISE EXCEPTION 'lacrado480_dd_pos: alguma funcao desta frente ainda existe' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgname = 'trg_aab_lacrado_grade') THEN
    RAISE EXCEPTION 'lacrado480_dd_pos: o gatilho desta frente ainda existe' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
