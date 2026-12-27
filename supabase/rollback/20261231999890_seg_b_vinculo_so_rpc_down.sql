-- Inverso de supabase/migrations/20261231999890_seg_b_vinculo_so_rpc.sql: devolve a `authenticated` o UPDATE de `modelo_id` em produtos_acabados e produtos_importados (GRANT de COLUNA).
--   Se a produção tinha GRANT de TABELA antes da chave, a volta devolve só o de coluna do modelo_id (o mix_id e as demais já estão por coluna): o efeito é o mesmo; coluna criada DEPOIS não entra sozinha.
-- ORDEM: é o PRIMEIRO da volta (a chave foi a ÚLTIMA da ida). Rode ANTES do site anterior e ANTES de qualquer `_down` da parte (b): o `_down` e o `_down_drop` da 999804 RECUSAM (segb804_chave_viva) com a chave viva.
-- Idempotente: sem a chave viva é no-op. Sem trava de tabela. Aplicar fora de transação: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $volta$
DECLARE
  v_tab text;
BEGIN
  FOREACH v_tab IN ARRAY ARRAY['produtos_acabados', 'produtos_importados'] LOOP
    IF to_regclass('public.' || v_tab) IS NOT NULL THEN
      EXECUTE format('GRANT UPDATE (modelo_id) ON public.%I TO authenticated', v_tab);
      IF NOT has_column_privilege('authenticated', ('public.' || v_tab)::regclass, 'modelo_id', 'UPDATE')
         OR NOT has_column_privilege('authenticated', ('public.' || v_tab)::regclass, 'mix_id', 'UPDATE') THEN
        RAISE EXCEPTION 'segb890_down_pos: authenticated sem UPDATE de modelo_id ou mix_id em public.%', v_tab USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$volta$;

NOTIFY pgrst, 'reload schema';
COMMIT;
