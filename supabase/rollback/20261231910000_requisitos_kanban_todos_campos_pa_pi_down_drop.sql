-- Volta COMPLETA da 20261231910000_requisitos_kanban_todos_campos_pa_pi (OPCIONAL, DEPOIS do _down, em HORARIO CALMO):
-- apaga os gatilhos de fila criados em `modelos`, `modelo_skus`, `modelo_etiquetas`, `produtos_acabados` e
-- `produtos_importados`, e remove a funcao auxiliar `public._kanban_cond_na_comprado()`.
-- DROP TRIGGER pega ACCESS EXCLUSIVE breve nas 5 tabelas (+ catalogos) — rodar em horario calmo.
-- Idempotente. Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT proname, pg_get_functiondef(oid) AS def
             FROM pg_proc
            WHERE pronamespace = 'public'::regnamespace
              AND prokind = 'f'
              AND proname <> '_kanban_cond_na_comprado' LOOP
    IF r.def LIKE '%_kanban_cond_na_comprado%' THEN
      RAISE EXCEPTION 'req910_dd: rode 20261231910000_down antes (% ainda cita _kanban_cond_na_comprado)', r.proname USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

DO $drop$
DECLARE
  i int;
  tab text;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      DROP TRIGGER IF EXISTS trg_kanban_fila_upd_campos_d ON public.modelos;
      FOREACH tab IN ARRAY ARRAY['modelo_skus', 'modelo_etiquetas', 'produtos_acabados', 'produtos_importados'] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_kanban_fila_ins ON public.%I', tab);
        EXECUTE format('DROP TRIGGER IF EXISTS trg_kanban_fila_upd ON public.%I', tab);
        EXECUTE format('DROP TRIGGER IF EXISTS trg_kanban_fila_del ON public.%I', tab);
      END LOOP;
      DROP FUNCTION IF EXISTS public._kanban_cond_na_comprado();
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'req910_dd: nao consegui a trava das tabelas em 3 tentativas - nada mudou' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

DO $pos$
DECLARE
  tab text;
  tgn text;
BEGIN
  IF to_regprocedure('public._kanban_cond_na_comprado()') IS NOT NULL THEN
    RAISE EXCEPTION 'req910_dd_pos: funcao _kanban_cond_na_comprado ainda existe' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger
              WHERE tgrelid = 'public.modelos'::regclass
                AND tgname = 'trg_kanban_fila_upd_campos_d'
                AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'req910_dd_pos: gatilho trg_kanban_fila_upd_campos_d ainda existe' USING ERRCODE = 'P0001';
  END IF;
  FOREACH tab IN ARRAY ARRAY['modelo_skus', 'modelo_etiquetas', 'produtos_acabados', 'produtos_importados'] LOOP
    FOREACH tgn IN ARRAY ARRAY['trg_kanban_fila_ins', 'trg_kanban_fila_upd', 'trg_kanban_fila_del'] LOOP
      IF EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = format('public.%I', tab)::regclass
                    AND tgname = tgn
                    AND NOT tgisinternal) THEN
        RAISE EXCEPTION 'req910_dd_pos: gatilho % em public.% ainda existe', tgn, tab USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
