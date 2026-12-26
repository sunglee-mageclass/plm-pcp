-- Inverso (FREIO) de supabase/migrations/20261231999710_e2_grade_base.sql: NADA A DEVOLVER. A migration so cria 7 funcoes novas e nao redefine nenhuma existente;
-- este arquivo so confere que elas estao no texto esperado (ou ausentes) e fica de marcador na ordem LIFO (SITE -> ... -> este _down -> 999700_down -> ...).
-- As funcoes ficam inertes (so as tarefas seguintes da frente as chamam). Apagar de vez: supabase/rollback/20261231999710_e2_grade_base_down_drop.sql (depois dos _down_drop das tarefas seguintes).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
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
      ('public._grade_comprado_produto_do_card(uuid)', 'fb670e69d4b8a7079b936f185d25486a'),
      ('public._grade_comprado_dono(text,uuid)', '03b53cc325a82bf94da070af5671e03c'),
      ('public._grade_comprado_canon(jsonb)', 'b1c2a7b7b49f1c7a941891ac90952ecf'),
      ('public._grade_comprado_prop_canon(jsonb)', '838f25850400f0ea7c4d94a02ff1abf2'),
      ('public._grade_comprado_confere(uuid,jsonb,jsonb)', 'cba41b826c1d5519f3c86dcfe2c94ecc'),
      ('public._grade_comprado_linhas_do_produto(text,uuid)', '37ca44a6ed631d7598e4f21dfca7d119'),
      ('public._grade_comprado_travar(uuid[],text,uuid[])', '94c7861e896800225a44483c124ff6ba')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g9971_down: % com texto inesperado (md5 %) - outra frente mexeu por cima; desfaca-a antes', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

COMMIT;
