-- Inverso de supabase/migrations/20261231180000_e1_trava.sql (E1 T6: a trava total = soma + unicidade do bloco) - GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b6.py (nunca editar a mao).
-- O que faz: NEUTRALIZA a funcao do gatilho (fn_modelo_grade_fecha passa a so `RETURN NEW`; o gatilho trg_aac_grade_fecha FICA ligado, chamando isto - NUNCA DROP TRIGGER aqui: ele toma AccessExclusive em
-- modelo_grades e prende a gravacao da grade) e faz DROP do indice modelo_tecidos_modelo_tipo_numero_uq. NADA a perder (nenhum dado, tabela ou coluna de negocio e tocado). O gatilho e a funcao somem no
-- 20261231180000_e1_trava_down_drop.sql (horario calmo). Idempotente: funcao ausente, neutra ou no DEPOIS -> neutra; indice ausente -> nada.
-- Guarda: a funcao tem de estar ausente, NEUTRA ou no DEPOIS da ida e o indice (se existe) na definicao da ida; qualquer outro texto = P0001 e1b6_down, nada muda.
-- Trava: CREATE OR REPLACE FUNCTION nao toma trava de tabela; DROP INDEX toma AccessExclusive em public.modelo_tecidos por um instante (lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo; calmo).
-- ORDEM (LIFO): este vem ANTES do _e1_correcao_desfazer (que so roda com a trava neutralizada) e do _down da 170000; depois dele o _down_drop. Nao toca nada de auth/storage/realtime.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_modelo_grade_fecha()')));
  IF v IS NOT NULL AND v NOT IN ('3b64824284612476f0666f186fbca320', '722e9a3f129aec2d6ecdf2b2c45bc8b0') THEN
    RAISE EXCEPTION 'e1b6_down: public.fn_modelo_grade_fecha() com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', v USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_indexdef(i.indexrelid), 'public.', '') INTO v FROM pg_index i WHERE i.indexrelid = to_regclass('public.modelo_tecidos_modelo_tipo_numero_uq');
  IF v IS NOT NULL AND v <> 'CREATE UNIQUE INDEX modelo_tecidos_modelo_tipo_numero_uq ON modelo_tecidos USING btree (modelo_id, tipo, numero)' THEN
    RAISE EXCEPTION 'e1b6_down: indice modelo_tecidos_modelo_tipo_numero_uq com definicao inesperada (%) - nao apago', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_modelo_grade_fecha()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- NEUTRALIZADA pelo 20261231180000_e1_trava_down: a trava total = soma esta DESLIGADA (o gatilho trg_aac_grade_fecha segue ligado e chama so isto; DROP TRIGGER vai no
  -- _down_drop, em horario calmo). Reaplicar a 20261231180000_e1_trava religa (a guarda de dados confere a grade antes).
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION public.fn_modelo_grade_fecha() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_modelo_grade_fecha() TO service_role;

DROP INDEX IF EXISTS public.modelo_tecidos_modelo_tipo_numero_uq;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.fn_modelo_grade_fecha()'))) IS DISTINCT FROM '722e9a3f129aec2d6ecdf2b2c45bc8b0' THEN
    RAISE EXCEPTION 'e1b6_down: pos-condicao falhou (public.fn_modelo_grade_fecha() nao ficou neutra)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.oid = to_regprocedure('public.fn_modelo_grade_fecha()')
       AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]
       AND p.prosecdef AND p.provolatile = 'v' AND p.proconfig = ARRAY['search_path=public']::text[] AND p.prorettype = 'trigger'::regtype
  ) THEN
    RAISE EXCEPTION 'e1b6_down: pos-condicao falhou (ACL/atributos de public.fn_modelo_grade_fecha())' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.modelo_tecidos_modelo_tipo_numero_uq') IS NOT NULL THEN
    RAISE EXCEPTION 'e1b6_down: pos-condicao falhou (o indice modelo_tecidos_modelo_tipo_numero_uq ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
