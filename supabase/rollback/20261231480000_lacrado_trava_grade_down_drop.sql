-- Volta COMPLETA da 20261231480000_lacrado_trava_grade (OPCIONAL, DEPOIS do _down (FREIO) e ANTES do _down_drop da 470000, em HORARIO CALMO): apaga os gatilhos
-- trg_aab_lacrado_grade (modelo_grades) e trg_aab_lacrado_card_excluir (modelos) e as funcoes fn_lacrado_grade, fn_lacrado_card_excluir e _lacrado_card. Nao mexe na ACL
-- da _lacrado_grade_canon (a 480000 nao a alterou).
-- DROP TRIGGER pega ACCESS EXCLUSIVE em modelos e em modelo_grades ate o COMMIT, NESTA ordem (primeiro `modelos`, depois `modelo_grades`: a mesma do Salvar do card, que
-- grava o card e depois a grade; na ordem contraria um Salvar no meio podia fechar um ciclo - reduz o risco de deadlock, nao zera). lock_timeout 1500ms + 3 tentativas por
-- gatilho dentro do arquivo, em 55P03 (lock_not_available) e em 40P01 (deadlock_detected: o Postgres escolheu esta volta). Esgotadas as 3, o erro sobe e o arquivo, que e UMA
-- transacao so (BEGIN...COMMIT), desfaz tudo: NADA muda, e so rodar de novo.
-- Recusas (P0001, NADA muda): o _down (FREIO) nao foi rodado (a funcao do gatilho ainda tem a trava); funcao de gatilho com texto desconhecido; gatilho de nome
-- desta frente apontando para outra funcao; OUTRA funcao do banco ainda cita _lacrado_card( (a 510000 viva: rode o 20261231510000_lacrado_trava_pedido_oc_down antes,
-- LIFO) - sem isso a funcao dela passaria a falhar com "funcao nao existe". Idempotente. NUNCA \i dentro de BEGIN...ROLLBACK. Sem FREIO antes, a trava da grade continuaria viva sem as RPCs de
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
  IF to_regprocedure('public.fn_lacrado_card_excluir()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_lacrado_card_excluir()')));
    IF v <> '46ea2586f52bee9d2dd9900caa0f08a9' THEN
      RAISE EXCEPTION 'lacrado480_dd: fn_lacrado_card_excluir nao esta neutra (md5 %) - rode o 20261231480000_lacrado_trava_grade_down (FREIO) antes', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname = 'trg_aab_lacrado_card_excluir'
               AND NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = t.tgfoid AND p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_lacrado_card_excluir')) THEN
    RAISE EXCEPTION 'lacrado480_dd: trg_aab_lacrado_card_excluir aponta para outra funcao' USING ERRCODE = 'P0001';
  END IF;
  -- LIFO: outra funcao que ainda le a auxiliar (a 510000: fn_lacrado_produto) quebraria ao perder _lacrado_card. A busca usa "_lacrado_card(" com o parenteso para nao
  -- pegar _lacrado_card_grade_canon/_lacrado_card_do_produto, e ignora as proprias funcoes desta frente.
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO v
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname NOT IN ('_lacrado_card', 'fn_lacrado_grade', 'fn_lacrado_card_excluir')
     AND p.prosrc ~ '_lacrado_card\(';
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'lacrado480_dd: ainda ha funcao que le a _lacrado_card (%) - rode o 20261231510000_lacrado_trava_pedido_oc_down (FREIO) e, se for o caso, o _down_drop dela antes (LIFO)', v USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname = 'trg_aab_lacrado_grade'
               AND NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = t.tgfoid AND p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_lacrado_grade')) THEN
    RAISE EXCEPTION 'lacrado480_dd: trg_aab_lacrado_grade aponta para outra funcao' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- 1o: o gatilho de `modelos` (a mesma ordem do Salvar do card)
DO $drop_ex$
DECLARE
  v_lt text := current_setting('lock_timeout', true);
  v_tent int := 0;
BEGIN
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER IF EXISTS trg_aab_lacrado_card_excluir ON public.modelos;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop_ex$;

-- 2o: o gatilho de `modelo_grades`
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
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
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
DROP FUNCTION IF EXISTS public.fn_lacrado_card_excluir();
DROP FUNCTION IF EXISTS public._lacrado_card(uuid);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('fn_lacrado_grade', 'fn_lacrado_card_excluir', '_lacrado_card')) THEN
    RAISE EXCEPTION 'lacrado480_dd_pos: alguma funcao desta frente ainda existe' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_aab_lacrado_grade', 'trg_aab_lacrado_card_excluir')) THEN
    RAISE EXCEPTION 'lacrado480_dd_pos: algum gatilho desta frente ainda existe' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
