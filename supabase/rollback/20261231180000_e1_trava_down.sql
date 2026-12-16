-- Inverso de supabase/migrations/20261231180000_e1_trava.sql (E1 T6, v2 do delta da sobra: a trava total = soma, ou a sobra confirmada, + unicidade do bloco) - GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b6.py (nunca editar a mao).
-- O QUE FAZ (o FREIO, Ruling 46): SO NEUTRALIZA a funcao do gatilho (fn_modelo_grade_fecha passa a so `RETURN NEW`). O gatilho trg_aac_grade_fecha e o indice UNIQUE modelo_tecidos_modelo_tipo_numero_uq FICAM
-- (o indice continua recusando bloco repetido com 23505). NENHUMA trava de tabela (CREATE OR REPLACE FUNCTION so mexe no catalogo): instantaneo, qualquer hora, nao prende nem leitura nem escrita.
-- NUNCA DROP TRIGGER / DROP INDEX aqui: DROP TRIGGER toma AccessExclusive em modelo_grades e DROP INDEX em modelo_tecidos (lido o tempo todo pelos embeds) - com 55P03 a neutralizacao voltaria junto e a trava seguiria
-- ligada. O gatilho, o indice e a funcao somem no 20261231180000_e1_trava_down_drop.sql (horario calmo). NADA a perder (nenhum dado, tabela ou coluna de negocio e tocado).
-- Idempotente: funcao ausente, neutra ou no DEPOIS -> neutra.
-- Guarda: a funcao tem de estar ausente, NEUTRA ou no DEPOIS da ida; qualquer outro texto = P0001 e1b6_down, nada muda. Pos-condicao: funcao NEUTRA com a ACL/atributos da ida e o indice (se existia) SEGUE vivo.
-- ORDEM (LIFO): este vem ANTES do _e1_correcao_desfazer (que so roda com a trava neutralizada) e dos _down da 176000, 175000 e 170000; depois dele o _down_drop. Nao toca nada de auth/storage/realtime.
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
  IF v IS NOT NULL AND v NOT IN ('8397351af4e47187bfabe6f19ffd6554', '722e9a3f129aec2d6ecdf2b2c45bc8b0') THEN
    RAISE EXCEPTION 'e1b6_down: public.fn_modelo_grade_fecha() com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', v USING ERRCODE = 'P0001';
  END IF;
  -- o indice NAO e tocado aqui: so anota se existia, para a pos-condicao provar que segue vivo
  PERFORM set_config('app.e1b6_indice_antes', (to_regclass('public.modelo_tecidos_modelo_tipo_numero_uq') IS NOT NULL)::text, true);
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
  IF current_setting('app.e1b6_indice_antes', true) = 'true' AND to_regclass('public.modelo_tecidos_modelo_tipo_numero_uq') IS NULL THEN
    RAISE EXCEPTION 'e1b6_down: pos-condicao falhou (o indice modelo_tecidos_modelo_tipo_numero_uq tinha de seguir vivo)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
