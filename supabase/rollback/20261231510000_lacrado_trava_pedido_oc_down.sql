-- Volta da 20261231510000_lacrado_trava_pedido_oc (Lacrado: trava da pedida da OC do comprado) = FREIO. NAO apaga dado, gatilho nem auxiliar:
--   * as 5 funcoes de gatilho (fn_lacrado_oc_item, fn_lacrado_produto, fn_lacrado_variantes_antes, fn_lacrado_variantes_depois, fn_lacrado_produto_excluir) viram PASSA-DIRETO (CREATE OR REPLACE:
--     nenhuma trava de tabela, qualquer hora, sem fila atras de escrita nas 6 tabelas); os 10 gatilhos FICAM, inertes - a pedida da OC, a proporcao e a quantidade por cor
--     de produto lacrado voltam a ser editaveis por todas as RPCs e o produto de card lacrado volta a poder ser excluido (o neutro do gatilho de DELETE devolve OLD, nunca NEW: NEW e nulo em DELETE
--     e cancelaria a exclusao em silencio). A GUC app.lacrado_var_antes deixa de ser lida (morre com a transacao);
--   * as 4 auxiliares ficam (o _down_drop, opcional e DEPOIS, apaga os 10 gatilhos e as 9 funcoes).
--   * Idempotente tambem sobre um banco que tem a 510000 SEM o item (D) (a funcao fn_lacrado_produto_excluir ausente: so as outras 4 viram passa-direto).
-- Ordem LIFO: SITE -> ESTE -> 20261231500000_down -> 20261231480000_down (FREIO) -> 20261231470000_down -> 20261231469000_down. Este FREIO tem de vir ANTES do _down da 480000
-- e da 470000 (sem as RPCs de reabrir nao haveria como liberar um card com a pedida travada; o _down da 470000 so recusa enquanto fn_lacrado_produto/_variantes ainda citam a
-- trava da grade, nao enxerga a da pedida). Guarda de texto: cada funcao tem de estar AUSENTE, no texto desta frente ou no NEUTRO; texto estranho = P0001
-- 'lacrado510_down: ...' e NADA muda. Idempotente (2a vez = no-op). Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Qualquer hora (so catalogo).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._lacrado_pedida_canon(jsonb)',        '5220f525fe2eda04da7eb7369b0efb12', NULL::text),
      ('public._lacrado_prop_canon(jsonb)',          'c012936393439464c2cf3ed70f0bf70b',   NULL::text),
      ('public._lacrado_card_grade_canon(uuid)',     'e51e12c49178453199b9e30cd022c8de',   NULL::text),
      ('public._lacrado_card_do_produto(text,uuid)', 'b06c5f4e7b8ad2e9d99687cb9aa4005e',    NULL::text),
      ('public.fn_lacrado_oc_item()',                'bbaadc0f2adb9300420e0699b2ff61a8',      'd2b904e0ea639afa508c5ee856f02036'),
      ('public.fn_lacrado_produto()',                'c10da222e1ac1b2ece6c3a526f289693',      'b2c6044a44f24773d2db8fdead9ed75c'),
      ('public.fn_lacrado_variantes_antes()',        '584d672e1d202e2c92197141134462ac',    '3628fbece10613bf3ed90e9590215750'),
      ('public.fn_lacrado_variantes_depois()',       '63aa0e08289361fae00d5b12ef9e391a',   '1a936a4bad501c4b54eaf4ab2ab3ebff'),
      ('public.fn_lacrado_produto_excluir()',        'cf18e6300f554cd8ddb96b5547bb23bc',    'd84f182ef564bdbb62c16d59d1df5249')
    ) AS x(sig, depois, neutro) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois AND v IS DISTINCT FROM r.neutro THEN
        RAISE EXCEPTION 'lacrado510_down: % com texto desconhecido (md5 %) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- gatilhos NEUTROS (so se a funcao existe: depois do _down_drop ela nao existe e nao deve renascer)
DO $neutro$
BEGIN
  IF to_regprocedure('public.fn_lacrado_oc_item()') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.fn_lacrado_oc_item()
     RETURNS trigger
     LANGUAGE plpgsql
     SET search_path TO 'public'
    AS $function$
BEGIN
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;
    REVOKE EXECUTE ON FUNCTION public.fn_lacrado_oc_item() FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regprocedure('public.fn_lacrado_produto()') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.fn_lacrado_produto()
     RETURNS trigger
     LANGUAGE plpgsql
     SET search_path TO 'public'
    AS $function$
BEGIN
  RETURN NEW;
END;
$function$;
    REVOKE EXECUTE ON FUNCTION public.fn_lacrado_produto() FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regprocedure('public.fn_lacrado_variantes_antes()') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.fn_lacrado_variantes_antes()
     RETURNS trigger
     LANGUAGE plpgsql
     SET search_path TO 'public'
    AS $function$
BEGIN
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;
    REVOKE EXECUTE ON FUNCTION public.fn_lacrado_variantes_antes() FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regprocedure('public.fn_lacrado_variantes_depois()') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.fn_lacrado_variantes_depois()
     RETURNS trigger
     LANGUAGE plpgsql
     SET search_path TO 'public'
    AS $function$
BEGIN
  RETURN NULL;
END;
$function$;
    REVOKE EXECUTE ON FUNCTION public.fn_lacrado_variantes_depois() FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regprocedure('public.fn_lacrado_produto_excluir()') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.fn_lacrado_produto_excluir()
     RETURNS trigger
     LANGUAGE plpgsql
     SET search_path TO 'public'
    AS $function$
BEGIN
  RETURN OLD;
END;
$function$;
    REVOKE EXECUTE ON FUNCTION public.fn_lacrado_produto_excluir() FROM PUBLIC, anon, authenticated;
  END IF;
END
$neutro$;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_lacrado_oc_item()',          'd2b904e0ea639afa508c5ee856f02036'),
      ('public.fn_lacrado_produto()',          'b2c6044a44f24773d2db8fdead9ed75c'),
      ('public.fn_lacrado_variantes_antes()',  '3628fbece10613bf3ed90e9590215750'),
      ('public.fn_lacrado_variantes_depois()', '1a936a4bad501c4b54eaf4ab2ab3ebff'),
      ('public.fn_lacrado_produto_excluir()',  'd84f182ef564bdbb62c16d59d1df5249')
    ) AS x(sig, neutro) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure(r.sig))) <> r.neutro THEN
      RAISE EXCEPTION 'lacrado510_down_pos: % nao ficou neutra', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
