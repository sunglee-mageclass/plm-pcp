-- DROP do indice, do gatilho e da funcao da trava (E1 T6) - complemento de supabase/rollback/20261231180000_e1_trava_down.sql - GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b6.py (nunca editar a mao).
-- Rodar SO depois do 20261231180000_e1_trava_down.sql (funcao NEUTRA) e em HORARIO CALMO: DROP INDEX toma AccessExclusive em public.modelo_tecidos (lida o tempo todo pelos embeds) e DROP TRIGGER em public.modelo_grades
-- (transacao curtissima; lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo; a trava ja esta NEUTRA, entao repetir nao deixa nada ligado). ATENCAO: o DROP TRIGGER, onde o supautils esta carregado (producao e a copia), prende ainda ~23
-- tabelas de auth/storage/realtime ate o COMMIT (o login pode esperar durante a transacao): HORARIO CALMO obrigatorio. Ordem dos DROPs = a dos gravadores (modelo_tecidos antes de modelo_grades:
-- sem ciclo de espera com quem esta salvando). Apaga o indice modelo_tecidos_modelo_tipo_numero_uq, o gatilho trg_aac_grade_fecha e a funcao fn_modelo_grade_fecha(). Nenhum dado, tabela ou coluna de negocio e tocado:
-- NADA a perder. Idempotente (IF EXISTS).
-- Guarda: a funcao tem de estar ausente ou NEUTRA (DEPOIS = a trava ainda esta ligada: rode o _down antes = P0001 e1b6_down_drop); o gatilho e o indice (se existem) na definicao da ida; outra coisa = P0001, nada muda.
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
  IF v IS NOT NULL AND v <> '722e9a3f129aec2d6ecdf2b2c45bc8b0' THEN
    RAISE EXCEPTION 'e1b6_down_drop: rode o 20261231180000_e1_trava_down antes (public.fn_modelo_grade_fecha() esta com md5 %)', v USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_aac_grade_fecha' AND t.tgrelid = to_regclass('public.modelo_grades') AND NOT t.tgisinternal;
  IF v IS NOT NULL AND v <> 'CREATE TRIGGER trg_aac_grade_fecha BEFORE INSERT OR UPDATE OF grades, grade_total, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_modelo_grade_fecha()' THEN
    RAISE EXCEPTION 'e1b6_down_drop: gatilho trg_aac_grade_fecha com definicao inesperada (%) - nao apago', v USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_indexdef(i.indexrelid), 'public.', '') INTO v FROM pg_index i WHERE i.indexrelid = to_regclass('public.modelo_tecidos_modelo_tipo_numero_uq');
  IF v IS NOT NULL AND v <> 'CREATE UNIQUE INDEX modelo_tecidos_modelo_tipo_numero_uq ON modelo_tecidos USING btree (modelo_id, tipo, numero)' THEN
    RAISE EXCEPTION 'e1b6_down_drop: indice modelo_tecidos_modelo_tipo_numero_uq com definicao inesperada (%) - nao apago', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP INDEX IF EXISTS public.modelo_tecidos_modelo_tipo_numero_uq;

DROP TRIGGER IF EXISTS trg_aac_grade_fecha ON public.modelo_grades;

DROP FUNCTION IF EXISTS public.fn_modelo_grade_fecha();

DO $pos$
BEGIN
  IF to_regclass('public.modelo_tecidos_modelo_tipo_numero_uq') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_aac_grade_fecha' AND t.tgrelid = to_regclass('public.modelo_grades'))
     OR to_regprocedure('public.fn_modelo_grade_fecha()') IS NOT NULL THEN
    RAISE EXCEPTION 'e1b6_down_drop: pos-condicao falhou (indice, gatilho ou funcao ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
