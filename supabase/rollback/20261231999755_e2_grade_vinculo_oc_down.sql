-- Inverso (FREIO) de supabase/migrations/20261231999755_e2_grade_vinculo_oc.sql - GERADO por gerar-e2.mjs (alvo 755; os textos de ANTES, lidos da copia - nunca editar a mao).
--   1. guarda: o gatilho, se ja existe, tem de ser o desta migration (outra frente: para). LIFO: antes da 999750_down, da 999740_down, da 999730_down, da 999720_down e da 999710_down
--   2. apaga o(s) gatilho(s) (trg_aac_e2_vinculo_oc). A funcao nova FICA inerte (ninguem a chama): apagar de vez = supabase/rollback/20261231999755_e2_grade_vinculo_oc_down_drop.sql.
-- Trava SHARE ROW EXCLUSIVE de public.produtos_acabados, public.produtos_importados por milissegundos (DROP TRIGGER), lock_timeout 1500ms. Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  f record;
  v text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_acabados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal) AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_acabados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('public._grade_comprado_vinculo_trava()') AND t.tgenabled = 'O' AND t.tgtype = 19 AND pg_get_triggerdef(t.oid) ~ 'BEFORE UPDATE OF modelo_id ON .*produtos_acabados FOR EACH ROW WHEN') THEN
    RAISE EXCEPTION 'e2g99755_down: o gatilho trg_aac_e2_vinculo_oc existe com outra definicao - nao e o desta migration' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_importados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal) AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_importados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('public._grade_comprado_vinculo_trava()') AND t.tgenabled = 'O' AND t.tgtype = 19 AND pg_get_triggerdef(t.oid) ~ 'BEFORE UPDATE OF modelo_id ON .*produtos_importados FOR EACH ROW WHEN') THEN
    RAISE EXCEPTION 'e2g99755_down: o gatilho trg_aac_e2_vinculo_oc existe com outra definicao - nao e o desta migration' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP TRIGGER IF EXISTS trg_aac_e2_vinculo_oc ON public.produtos_acabados;

DROP TRIGGER IF EXISTS trg_aac_e2_vinculo_oc ON public.produtos_importados;

DO $pos$
DECLARE
  f record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_acabados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'e2g99755_down: o gatilho trg_aac_e2_vinculo_oc ainda existe' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_importados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'e2g99755_down: o gatilho trg_aac_e2_vinculo_oc ainda existe' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
