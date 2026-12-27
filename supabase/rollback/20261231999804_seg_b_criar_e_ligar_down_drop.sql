-- DROP opcional da Tarefa 6 da parte (b) (20261231999804): apaga os 4 gatilhos (trg_aad_vinculo_origem em produtos_acabados e produtos_importados; trg_aad_oc_card_interno nos 2 itens de OC)
--   e as 4 funcoes (criar_produto_no_card, _criar_produto_no_card_core, fn_seg_vinculo_origem, fn_seg_oc_card_interno).
-- Rode SO depois do _down e depois de tirar do ar o site que chama criar_produto_no_card. RECUSA (segb804_chave_viva) enquanto a chave que revoga o UPDATE de modelo_id estiver viva.
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_seg_b='sim'" -f supabase/rollback/20261231999804_seg_b_criar_e_ligar_down_drop.sql
-- Recusa enquanto outra funcao de public citar uma das 4. DROP TRIGGER pega trava forte nas 4 tabelas por instantes (lock_timeout 1500ms).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  n text;
  v_tab text;
  v_sig text;
  v_md5 text;
  v_pino text;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_seg_b', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'segb804_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_seg_b=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_tab IN ARRAY ARRAY['produtos_acabados', 'produtos_importados'] LOOP
    IF to_regclass('public.' || v_tab) IS NOT NULL AND NOT has_column_privilege('authenticated', ('public.' || v_tab)::regclass, 'modelo_id', 'UPDATE') THEN
      RAISE EXCEPTION 'segb804_chave_viva: rode o _down da chave que revoga o UPDATE de modelo_id antes' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOREACH v_sig IN ARRAY ARRAY['public.fn_seg_vinculo_origem()', 'public.fn_seg_oc_card_interno()'] LOOP
    IF to_regprocedure(v_sig) IS NOT NULL THEN
      SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure(v_sig);
      IF v_md5 NOT IN ('e048b0ed4960a76512d31c10ed71bce2', '3b74e2150c38d0043c42d094c9bc57b1', '5a535cfddf9efad0e050cdb15658dbd7', 'ec88802f51426f5c940fd26fee9b268b') THEN
        RAISE EXCEPTION 'segb804_down_drop: % com texto inesperado', v_sig USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- o wrapper e o nucleo sao apagados aqui: so se tiverem o texto desta migration (outra versao = outra frente mexeu = para)
  FOREACH v_sig IN ARRAY ARRAY['public.criar_produto_no_card(text,uuid,jsonb)', 'public._criar_produto_no_card_core(text,uuid,jsonb)'] LOOP
    IF to_regprocedure(v_sig) IS NOT NULL THEN
      SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure(v_sig);
      v_pino := CASE v_sig WHEN 'public.criar_produto_no_card(text,uuid,jsonb)' THEN 'e1bae0436ea2872059ecbd121cf9b579' ELSE 'c7e94617eff3fae7c9b6f48a7089212a' END;
      IF v_md5 IS DISTINCT FROM v_pino THEN
        RAISE EXCEPTION 'segb804_down_drop: % com texto inesperado', v_sig USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('criar_produto_no_card', '_criar_produto_no_card_core', 'fn_seg_vinculo_origem', 'fn_seg_oc_card_interno')
     AND p.prosrc ~ '\y(criar_produto_no_card|_criar_produto_no_card_core|fn_seg_vinculo_origem|fn_seg_oc_card_interno)\y';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'segb804_down_drop: funcoes ainda citam as da tarefa 6 (%) - rode antes o _down e os _down_drop das tarefas seguintes', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP TRIGGER IF EXISTS trg_aad_vinculo_origem ON public.produtos_acabados;
DROP TRIGGER IF EXISTS trg_aad_vinculo_origem ON public.produtos_importados;
DROP TRIGGER IF EXISTS trg_aad_oc_card_interno ON public.ocs_p_acabado_itens;
DROP TRIGGER IF EXISTS trg_aad_oc_card_interno ON public.ocs_importado_itens;
DROP FUNCTION IF EXISTS public.criar_produto_no_card(text, uuid, jsonb);
DROP FUNCTION IF EXISTS public._criar_produto_no_card_core(text, uuid, jsonb);
DROP FUNCTION IF EXISTS public.fn_seg_vinculo_origem();
DROP FUNCTION IF EXISTS public.fn_seg_oc_card_interno();

NOTIFY pgrst, 'reload schema';
COMMIT;
