-- Inverso (FREIO) de supabase/migrations/20261231999803_seg_b_card_com_oc.sql: a funcao do gatilho vira PASSA-DIRETO por CREATE OR REPLACE (sem trava de tabela);
--   o gatilho trg_aac_oc_card_excluir fica ligado e inerte, e a RPC de leitura cards_com_oc fica como esta (so le). Reabrir a trava = reaplicar a ida.
--   Apagar de vez: 20261231999803_seg_b_card_com_oc_down_drop.sql.
-- Guarda: o texto vivo da funcao tem de ser o da ida ou o do passa-direto (outra frente mexeu = para). Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
BEGIN
  IF to_regprocedure('public.fn_seg_card_com_oc()') IS NOT NULL
     AND (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_card_com_oc()')) NOT IN ('e4169028baed5fa9e6b615cab54b833c', '5c969f3d56e5800d28af838ba827d1ea') THEN
    RAISE EXCEPTION 'segb803_down: fn_seg_card_com_oc com texto inesperado - outra frente mexeu' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_seg_card_com_oc()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
BEGIN
  -- FREIO da volta: nenhuma checagem; o gatilho segue ligado e esta funcao deixa tudo passar.
  RETURN OLD;
END
$fn$;

REVOKE EXECUTE ON FUNCTION public.fn_seg_card_com_oc() FROM PUBLIC, anon, authenticated;

DO $pos$
DECLARE
  v_md5 text;
BEGIN
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_card_com_oc()');
  IF v_md5 IS DISTINCT FROM '5c969f3d56e5800d28af838ba827d1ea' THEN
    RAISE EXCEPTION 'segb803_down_pos: fn_seg_card_com_oc nao virou passa-direto (md5 vivo %)', v_md5 USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('public', to_regprocedure('public.fn_seg_card_com_oc()'), 'EXECUTE')
     OR has_function_privilege('anon', to_regprocedure('public.fn_seg_card_com_oc()'), 'EXECUTE')
     OR has_function_privilege('authenticated', to_regprocedure('public.fn_seg_card_com_oc()'), 'EXECUTE') THEN
    RAISE EXCEPTION 'segb803_down_pos: fn_seg_card_com_oc ficou com EXECUTE aberto (inv. 9)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
