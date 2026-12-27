-- Inverso (FREIO) de supabase/migrations/20261231999804_seg_b_criar_e_ligar.sql: as 2 funcoes de gatilho viram PASSA-DIRETO por CREATE OR REPLACE (sem trava de tabela);
--   os 4 gatilhos ficam ligados e inertes e a RPC criar_produto_no_card FICA (o site novo a chama; ela so cria e liga). Reabrir a trava = reaplicar a ida.
--   Apagar de vez: 20261231999804_seg_b_criar_e_ligar_down_drop.sql.
-- RECUSA (segb804_chave_viva) se a chave que tira o UPDATE direto de modelo_id ainda esta viva: sem isso nao sobraria nem a RPC nem o acesso a coluna. Volte a chave antes.
-- Guarda: o texto vivo de cada funcao de gatilho tem de ser o da ida, o da ida ANTES do FOR SHARE da rodada 1 (3b74e215, so em copias locais) ou o do passa-direto (outra frente mexeu = para).
--   O wrapper e o nucleo FICAM neste inverso (nao sao tocados): sem pino de md5 aqui; quem os apaga e o _down_drop, que confere o texto. Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v_tab text;
  v_sig text;
  v_md5 text;
BEGIN
  FOREACH v_tab IN ARRAY ARRAY['produtos_acabados', 'produtos_importados'] LOOP
    IF to_regclass('public.' || v_tab) IS NOT NULL AND NOT has_column_privilege('authenticated', ('public.' || v_tab)::regclass, 'modelo_id', 'UPDATE') THEN
      RAISE EXCEPTION 'segb804_chave_viva: rode o _down da chave que revoga o UPDATE de modelo_id antes' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOREACH v_sig IN ARRAY ARRAY['public.fn_seg_vinculo_origem()', 'public.fn_seg_oc_card_interno()'] LOOP
    IF to_regprocedure(v_sig) IS NOT NULL THEN
      SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure(v_sig);
      IF v_md5 NOT IN ('e048b0ed4960a76512d31c10ed71bce2', '3b74e2150c38d0043c42d094c9bc57b1', '5a535cfddf9efad0e050cdb15658dbd7', 'ec88802f51426f5c940fd26fee9b268b') THEN
        RAISE EXCEPTION 'segb804_down: % com texto inesperado - outra frente mexeu', v_sig USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_seg_vinculo_origem()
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

REVOKE EXECUTE ON FUNCTION public.fn_seg_vinculo_origem() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_seg_oc_card_interno()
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

REVOKE EXECUTE ON FUNCTION public.fn_seg_oc_card_interno() FROM PUBLIC, anon, authenticated;

DO $pos$
DECLARE
  v_sig text;
  v_md5 text;
BEGIN
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_vinculo_origem()');
  IF v_md5 IS DISTINCT FROM '5a535cfddf9efad0e050cdb15658dbd7' THEN
    RAISE EXCEPTION 'segb804_down_pos: fn_seg_vinculo_origem nao virou passa-direto (md5 vivo %)', v_md5 USING ERRCODE = 'P0001';
  END IF;
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_oc_card_interno()');
  IF v_md5 IS DISTINCT FROM '5a535cfddf9efad0e050cdb15658dbd7' THEN
    RAISE EXCEPTION 'segb804_down_pos: fn_seg_oc_card_interno nao virou passa-direto (md5 vivo %)', v_md5 USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_sig IN ARRAY ARRAY['public.fn_seg_vinculo_origem()', 'public.fn_seg_oc_card_interno()'] LOOP
    IF has_function_privilege('public', to_regprocedure(v_sig), 'EXECUTE') OR has_function_privilege('anon', to_regprocedure(v_sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(v_sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'segb804_down_pos: % ficou com EXECUTE aberto (inv. 9)', v_sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
