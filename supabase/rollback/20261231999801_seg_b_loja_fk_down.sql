-- Inverso (FREIO) de supabase/migrations/20261231999801_seg_b_loja_fk.sql: a funcao de gatilho vira PASSA-DIRETO por CREATE OR REPLACE (sem trava de tabela);
--   os 10 gatilhos ficam ligados e inertes. Reabrir a checagem = reaplicar a ida. Apagar de vez: 20261231999801_seg_b_loja_fk_down_drop.sql.
-- Guarda: o texto vivo da funcao tem de ser o da ida ou o do passa-direto (outra frente mexeu = para). Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
BEGIN
  IF to_regprocedure('public.fn_seg_loja_fk()') IS NOT NULL
     AND (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_loja_fk()')) NOT IN ('237c956e02cba88e73a21061bb645993', '5a535cfddf9efad0e050cdb15658dbd7') THEN
    RAISE EXCEPTION 'segb801_down: fn_seg_loja_fk com texto inesperado - outra frente mexeu' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_seg_loja_fk()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
BEGIN
  -- FREIO da volta: nenhuma checagem; o gatilho segue ligado e esta funcao deixa tudo passar.
  RETURN NEW;
END
$fn$;

REVOKE EXECUTE ON FUNCTION public.fn_seg_loja_fk() FROM PUBLIC, anon, authenticated;

DO $pos$
BEGIN
  IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_loja_fk()')) IS DISTINCT FROM '5a535cfddf9efad0e050cdb15658dbd7' THEN
    RAISE EXCEPTION 'segb801_down_pos: fn_seg_loja_fk nao virou passa-direto' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('public', to_regprocedure('public.fn_seg_loja_fk()'), 'EXECUTE')
     OR has_function_privilege('anon', to_regprocedure('public.fn_seg_loja_fk()'), 'EXECUTE')
     OR has_function_privilege('authenticated', to_regprocedure('public.fn_seg_loja_fk()'), 'EXECUTE') THEN
    RAISE EXCEPTION 'segb801_down_pos: fn_seg_loja_fk ficou com EXECUTE aberto (inv. 9)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
