-- Volta da 20261231480000_lacrado_trava_grade (Lacrado: trava da grade planejada) = FREIO. NAO apaga dado, coluna, gatilho nem a auxiliar:
--   * fn_lacrado_grade vira PASSA-DIRETO (CREATE OR REPLACE: nenhuma trava de tabela, qualquer hora, sem fila atras de escrita em modelo_grades); o gatilho
--     trg_aab_lacrado_grade FICA, inerte - a grade planejada de card lacrado volta a ser editavel por todas as RPCs;
--   * _lacrado_card fica (o _down_drop, opcional e DEPOIS, apaga o gatilho e as 2 funcoes).
-- Ordem LIFO: SITE -> 20261231500000_down -> ESTE -> 20261231470000_down -> 20261231469000_down. (O _down da 470000 RECUSA enquanto a funcao do gatilho
-- ainda tiver a trava; depois deste FREIO ele passa.) Guarda de texto: cada funcao tem de estar AUSENTE, no texto desta frente ou no NEUTRO; texto estranho =
-- P0001 'lacrado480_down: ...' e NADA muda. Idempotente (2a vez = no-op). Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK
-- (o COMMIT vaza). Qualquer hora (so catalogo).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._lacrado_card(uuid)',   'd663c560adf616261381453a95f437d0', NULL::text),
      ('public.fn_lacrado_grade()',    '0ea8289d89327ca7be6f3959f9af042e', 'd92246640663c58c4aaf35056a02b5c3')
    ) AS x(sig, depois, neutro) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois AND v IS DISTINCT FROM r.neutro THEN
        RAISE EXCEPTION 'lacrado480_down: % com texto desconhecido (md5 %) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- gatilho NEUTRO (so se a funcao existe: depois do _down_drop ela nao existe e nao deve renascer)
DO $neutro$
BEGIN
  IF to_regprocedure('public.fn_lacrado_grade()') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.fn_lacrado_grade()
     RETURNS trigger
     LANGUAGE plpgsql
     SET search_path TO 'public'
    AS $function$
BEGIN
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;
    REVOKE EXECUTE ON FUNCTION public.fn_lacrado_grade() FROM PUBLIC, anon, authenticated;
  END IF;
END
$neutro$;

DO $pos$
BEGIN
  IF to_regprocedure('public.fn_lacrado_grade()') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public.fn_lacrado_grade()'))) <> 'd92246640663c58c4aaf35056a02b5c3' THEN
    RAISE EXCEPTION 'lacrado480_down_pos: fn_lacrado_grade nao ficou neutra' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
