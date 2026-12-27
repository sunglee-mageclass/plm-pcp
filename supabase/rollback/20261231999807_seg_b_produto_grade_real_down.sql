-- Inverso (FREIO) de supabase/migrations/20261231999807_seg_b_produto_grade_real.sql: a funcao do gatilho vira PASSA-DIRETO por CREATE OR REPLACE (sem trava de tabela);
--   os gatilhos trg_aac_real_produto_excluir ficam ligados e inertes nas 2 tabelas. Reabrir a trava = reaplicar a ida. Apagar de vez: 20261231999807_seg_b_produto_grade_real_down_drop.sql.
-- Guarda: o texto vivo da funcao tem de ser o da ida ou o do passa-direto (outra frente mexeu = para). Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
BEGIN
  IF to_regprocedure('public.fn_seg_produto_grade_real()') IS NOT NULL
     AND (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_produto_grade_real()')) NOT IN ('bc6964dd039f2d673cf9b0ae9f215930', '4daa49b6c1d63e6c612ba215307c44fb') THEN
    RAISE EXCEPTION 'segb807_down: fn_seg_produto_grade_real com texto inesperado - outra frente mexeu' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_seg_produto_grade_real()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
BEGIN
  -- FREIO da volta: nenhuma checagem; os gatilhos seguem ligados e esta funcao deixa tudo passar.
  RETURN OLD;
END
$fn$;

REVOKE EXECUTE ON FUNCTION public.fn_seg_produto_grade_real() FROM PUBLIC, anon, authenticated;

DO $pos$
DECLARE
  v_md5 text;
BEGIN
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_produto_grade_real()');
  IF v_md5 IS DISTINCT FROM '4daa49b6c1d63e6c612ba215307c44fb' THEN
    RAISE EXCEPTION 'segb807_down_pos: fn_seg_produto_grade_real nao virou passa-direto (md5 vivo %)', v_md5 USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('public', to_regprocedure('public.fn_seg_produto_grade_real()'), 'EXECUTE')
     OR has_function_privilege('anon', to_regprocedure('public.fn_seg_produto_grade_real()'), 'EXECUTE')
     OR has_function_privilege('authenticated', to_regprocedure('public.fn_seg_produto_grade_real()'), 'EXECUTE') THEN
    RAISE EXCEPTION 'segb807_down_pos: fn_seg_produto_grade_real ficou com EXECUTE aberto (inv. 9)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
