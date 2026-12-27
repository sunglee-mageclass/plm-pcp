-- Inverso (FREIO) de supabase/migrations/20261231999760_e2_grade_acerto.sql - GERADO por gerar-e2.mjs (alvo 760; nunca editar a mao).
--   Apaga as 5 funcoes do acerto (precedente: o inverso da correcao da E1). NAO olha dado nem backup: a tabela public._bkp_e2_grade_acerto FICA (e o unico registro do que o acerto gravou). Se o acerto foi rodado e a volta exige devolver
--   a grade, rode _e2_grade_acerto_desfazer() ANTES (so por ordem do dono; SET LOCAL app.confirmo_acerto_e2 = 'sim'); depois deste arquivo ele nao existe mais (reaplicar a ida o traz de volta; o backup continua la).
--   Guarda: cada funcao tem de estar ausente (idempotente) ou no texto desta migration; outro texto = P0001, nada muda. Remover a tabela de vez = supabase/rollback/20261231999760_e2_grade_acerto_down_drop.sql. LIFO: antes da 999755_down, da 999750_down, da 999740_down, da 999730_down, da 999720_down e da 999710_down.
-- Trava: SO catalogo (DROP FUNCTION; nenhuma trava de tabela). Qualquer hora. Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  f record;
  v text;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._e2_grade_acerto_lista_core(text,uuid)', '8633f59d015af67d7f169068bdb368e6'),
      ('public._e2_grade_acerto_lista()', 'bde96d31e8ad6271bafd6c3c02ac22ab'),
      ('public._e2_grade_acerto_foto(text,uuid)', '3182669047bdb1e7d047cd434f53f0d4'),
      ('public._e2_grade_acerto_rodar(text)', 'fbf816a26bf8f0713a992b57dcbdd17f'),
      ('public._e2_grade_acerto_desfazer()', '2dabe79a28ddc8244fc5dbab1503b6b7')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g99760_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

DROP FUNCTION IF EXISTS public._e2_grade_acerto_desfazer();
DROP FUNCTION IF EXISTS public._e2_grade_acerto_rodar(text);
DROP FUNCTION IF EXISTS public._e2_grade_acerto_foto(text, uuid);
DROP FUNCTION IF EXISTS public._e2_grade_acerto_lista();
DROP FUNCTION IF EXISTS public._e2_grade_acerto_lista_core(text, uuid);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['public._e2_grade_acerto_lista_core(text,uuid)', 'public._e2_grade_acerto_lista()', 'public._e2_grade_acerto_foto(text,uuid)', 'public._e2_grade_acerto_rodar(text)', 'public._e2_grade_acerto_desfazer()']) AS s WHERE to_regprocedure(s) IS NOT NULL) THEN
    RAISE EXCEPTION 'e2g99760_down: alguma das 5 funcoes do acerto ainda existe' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
