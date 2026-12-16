-- DROP do gatilho, da funcao do gatilho e das 8 colunas da 175000 (E1 delta da sobra, D1) - complemento de supabase/rollback/20261231175000_e1_sobra_regra_down.sql - GERADO por
-- .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b7.py (nunca editar a mao).
-- Rodar SO depois do 20261231175000_e1_sobra_regra_down.sql (funcao do gatilho NEUTRA) e dos _down da 176000/180000, em HORARIO CALMO: ALTER TABLE ... DROP COLUMN toma AccessExclusive em public.plan_tecido_variantes e
-- public.modelo_grades e DROP TRIGGER em public.modelo_grades (transacao curtissima; lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo). ATENCAO: o DROP TRIGGER, onde o supautils esta carregado (producao e a
-- copia), prende ainda ~23 tabelas de auth/storage/realtime ate o COMMIT (o login pode esperar durante a transacao): HORARIO CALMO obrigatorio.
-- DESTRUTIVO (BEGIN...COMMIT; DROP COLUMN apaga o que as colunas guardam): se ALGUMA das 8 colunas tem valor, so roda com `SET LOCAL app.confirmo_apagar_sobra_autoria = 'sim'` (P0001 confirmacao_ausente senao).
-- Guarda (P0001 e1b7_down_drop, nada muda): a funcao do gatilho ausente ou NEUTRA (rode o _down antes); as 5 funcoes novas ausentes; o gatilho, se existe, na definicao da ida; NENHUMA outra funcao de public cita as
-- 8 colunas (a 176000/180000 e as redefinidas da 175000 as citam: desfaca-as antes). Idempotente (IF EXISTS).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  v_uso text;
  v_dados bigint := 0;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_e1_grade_marcas()')));
  IF v IS NOT NULL AND v <> '3b578c8299fa0d045d0a6edef94e4db6' THEN
    RAISE EXCEPTION 'e1b7_down_drop: rode o 20261231175000_e1_sobra_regra_down antes (public.fn_e1_grade_marcas() esta com md5 %)', v USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._e1_destrinchar_mr(integer,jsonb,text[],text)') IS NOT NULL OR to_regprocedure('public._e1_pesos_reduzidos(jsonb,text[],text)') IS NOT NULL OR to_regprocedure('public._e1_sobra(integer,jsonb,text[],text)') IS NOT NULL
     OR to_regprocedure('public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)') IS NOT NULL OR to_regprocedure('public._e1_autor_preencher_rodar()') IS NOT NULL THEN
    RAISE EXCEPTION 'e1b7_down_drop: rode o 20261231175000_e1_sobra_regra_down antes (alguma das 5 funcoes novas ainda existe)' USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_aabz_grade_marcas' AND t.tgrelid = to_regclass('public.modelo_grades') AND NOT t.tgisinternal;
  IF v IS NOT NULL AND v <> 'CREATE TRIGGER trg_aabz_grade_marcas BEFORE INSERT OR UPDATE OF grades, grade_total, grade_total_por, grade_total_em, sobra_confirmada_por, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_e1_grade_marcas()' THEN
    RAISE EXCEPTION 'e1b7_down_drop: gatilho trg_aabz_grade_marcas com definicao inesperada (%) - nao apago', v USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.proname, ', ') INTO v_uso FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname <> 'fn_e1_grade_marcas'
     AND p.prosrc ~ '\m(sobra_confirmada_por|sobra_confirmada_em|grade_total_por|grade_total_em)\M';
  IF v_uso IS NOT NULL THEN
    RAISE EXCEPTION 'e1b7_down_drop: ainda usam as colunas: % - desfaca a 20261231176000/180000 antes (LIFO)', v_uso USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.modelo_grades') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.modelo_grades'::regclass AND attname = 'grade_total_em' AND NOT attisdropped) THEN
    SELECT count(*) INTO v_dados FROM public.modelo_grades g
     WHERE g.sobra_confirmada_por IS NOT NULL OR g.sobra_confirmada_em IS NOT NULL OR g.grade_total_por IS NOT NULL OR g.grade_total_em IS NOT NULL;
  END IF;
  IF to_regclass('public.plan_tecido_variantes') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.plan_tecido_variantes'::regclass AND attname = 'grade_total_em' AND NOT attisdropped) THEN
    SELECT v_dados + count(*) INTO v_dados FROM public.plan_tecido_variantes g
     WHERE g.sobra_confirmada_por IS NOT NULL OR g.sobra_confirmada_em IS NOT NULL OR g.grade_total_por IS NOT NULL OR g.grade_total_em IS NOT NULL;
  END IF;
  IF v_dados > 0 AND coalesce(current_setting('app.confirmo_apagar_sobra_autoria', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'confirmacao_ausente: % linha(s) tem autor do total ou sobra confirmada; rode com SET LOCAL app.confirmo_apagar_sobra_autoria = sim para apagar as colunas', v_dados USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP TRIGGER IF EXISTS trg_aabz_grade_marcas ON public.modelo_grades;

DROP FUNCTION IF EXISTS public.fn_e1_grade_marcas();

ALTER TABLE public.plan_tecido_variantes DROP COLUMN IF EXISTS sobra_confirmada_por, DROP COLUMN IF EXISTS sobra_confirmada_em, DROP COLUMN IF EXISTS grade_total_por, DROP COLUMN IF EXISTS grade_total_em;
ALTER TABLE public.modelo_grades DROP COLUMN IF EXISTS sobra_confirmada_por, DROP COLUMN IF EXISTS sobra_confirmada_em, DROP COLUMN IF EXISTS grade_total_por, DROP COLUMN IF EXISTS grade_total_em;

DO $pos$
BEGIN
  IF to_regprocedure('public.fn_e1_grade_marcas()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_aabz_grade_marcas' AND t.tgrelid = to_regclass('public.modelo_grades'))
     OR EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
                 WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('modelo_grades', 'plan_tecido_variantes') AND NOT a.attisdropped
                   AND a.attname IN ('sobra_confirmada_por', 'sobra_confirmada_em', 'grade_total_por', 'grade_total_em')) THEN
    RAISE EXCEPTION 'e1b7_down_drop: pos-condicao falhou (gatilho, funcao ou coluna ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
