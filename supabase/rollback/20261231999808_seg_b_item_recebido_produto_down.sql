-- Inverso (FREIO) de supabase/migrations/20261231999808_seg_b_item_recebido_produto.sql: a funcao do gatilho vira PASSA-DIRETO por CREATE OR REPLACE (sem trava de tabela);
--   os gatilhos trg_aae_item_recebido_produto ficam ligados e inertes nas 2 tabelas de itens. Reabrir a trava = reaplicar a ida. Apagar de vez: 20261231999808_seg_b_item_recebido_produto_down_drop.sql.
-- Guarda: o texto vivo da funcao tem de ser o da ida ou o do passa-direto (outra frente mexeu = para). Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
BEGIN
  IF to_regprocedure('public.fn_seg_item_recebido_produto()') IS NOT NULL
     AND (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_item_recebido_produto()')) NOT IN ('07c570067198b3d116ffb0aa3eb5dcbd', 'b3dfd7acee88d576a2992bfedae3bd2a') THEN
    RAISE EXCEPTION 'segb808_down: fn_seg_item_recebido_produto com texto inesperado - outra frente mexeu' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_seg_item_recebido_produto()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
BEGIN
  -- FREIO da volta: nenhuma checagem; os gatilhos seguem ligados e esta funcao deixa a gravacao passar (a linha NOVA, nunca a antiga).
  RETURN NEW;
END
$fn$;

REVOKE EXECUTE ON FUNCTION public.fn_seg_item_recebido_produto() FROM PUBLIC, anon, authenticated;

DO $pos$
DECLARE
  v_md5 text;
BEGIN
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_item_recebido_produto()');
  IF v_md5 IS DISTINCT FROM 'b3dfd7acee88d576a2992bfedae3bd2a' THEN
    RAISE EXCEPTION 'segb808_down_pos: fn_seg_item_recebido_produto nao virou passa-direto (md5 vivo %)', v_md5 USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('public', to_regprocedure('public.fn_seg_item_recebido_produto()'), 'EXECUTE')
     OR has_function_privilege('anon', to_regprocedure('public.fn_seg_item_recebido_produto()'), 'EXECUTE')
     OR has_function_privilege('authenticated', to_regprocedure('public.fn_seg_item_recebido_produto()'), 'EXECUTE') THEN
    RAISE EXCEPTION 'segb808_down_pos: fn_seg_item_recebido_produto ficou com EXECUTE aberto (inv. 9)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
