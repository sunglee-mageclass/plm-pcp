-- Inverso (NEUTRO) de supabase/migrations/20261231970000_mural_troca_resultado_visto.sql (Mural: o resultado da troca de lancamento fica ate quem pediu confirmar).
-- O que faz: a RPC mural_confirmar_resultado_troca e o seu _core viram NEUTROS (assinatura, DEFINER, search_path e ACL preservados) e RECUSAM (P0001 'mural_desativado'); a funcao do gatilho
--   (fn_mural_pedido_confirma_anterior) vira PASSA-DIRETO: o gatilho trg_mural_pedido_confirma_anterior continua la, mas nao confirma mais nada. As 3 COLUNAS (visto_em, visto_por, visto_por_nome), o INDICE parcial,
--   os dados e o gatilho FICAM: quem ja confirmou nao perde nada e reaplicar a ida volta a funcionar. A tabela e a 960000 (pedir, cancelar, decidir) nao sao tocadas. O DROP e o 20261231970000_mural_troca_resultado_visto_down_drop.sql.
-- Guarda: so roda sobre o DEPOIS da ida (ou sobre o proprio NEUTRO, idempotente); recusa se outra frente mexeu no texto de uma das 3 funcoes. Ida ausente = recusa.
-- Trava: SO catalogo (CREATE OR REPLACE; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- Ordem (LIFO): SITE primeiro (o Mural chama a RPC), depois ESTE arquivo, depois o inverso da 960000, o da 950000 (se viva) e por ultimo o da 940000.
-- Site novo + banco neutro: confirmar da erro (a tela avisa) e o resultado da troca fica a mostra ate a ida voltar; os pedidos e os resultados ja gravados continuam lidos (a tabela e as colunas ficam).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_mural_pedido_confirma_anterior()', '0ab86a0d16b9b1d22428817e06d77de3', '6445c3c04dd9edbb79352b682f773fcd'),
      ('public._mural_confirmar_resultado_troca_core(uuid)', 'b469e26f1a58678fc297c64f2a932dc7', '3156313661a0ae023980cb46a0154a80'),
      ('public.mural_confirmar_resultado_troca(uuid)', 'd76509100864bdc5fa2acc47796b16e5', 'fba55bfe300bec7dec56c58e24ec3173')
    ) AS f(sig, depois, neutro)
  LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'mural_resultado_down: % ausente - a ida nao esta aplicada', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.depois, r.neutro) THEN
      RAISE EXCEPTION 'mural_resultado_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- (1) a funcao do gatilho: passa-direto
CREATE OR REPLACE FUNCTION public.fn_mural_pedido_confirma_anterior()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN NEW;
END
$function$;

-- (2) o _core neutro
CREATE OR REPLACE FUNCTION public._mural_confirmar_resultado_troca_core(_pedido_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

-- (3) o wrapper neutro
CREATE OR REPLACE FUNCTION public.mural_confirmar_resultado_troca(_pedido_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_mural_pedido_confirma_anterior()', '6445c3c04dd9edbb79352b682f773fcd'),
      ('public._mural_confirmar_resultado_troca_core(uuid)', '3156313661a0ae023980cb46a0154a80'),
      ('public.mural_confirmar_resultado_troca(uuid)', 'fba55bfe300bec7dec56c58e24ec3173')
    ) AS f(sig, neutro)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.neutro THEN
      RAISE EXCEPTION 'mural_resultado_down: pos-condicao falhou em % (texto neutro esperado)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- ACL preservada: o wrapper segue para authenticated/service_role; o _core e a funcao do gatilho so por dentro
  IF has_function_privilege('anon', 'public.mural_confirmar_resultado_troca(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_confirmar_resultado_troca(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._mural_confirmar_resultado_troca_core(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_mural_pedido_confirma_anterior()', 'EXECUTE') THEN
    RAISE EXCEPTION 'mural_resultado_down: pos-condicao falhou na ACL' USING ERRCODE = 'P0001';
  END IF;
  -- colunas, indice, dados e gatilho ficam
  IF to_regclass('public.mural_pedidos_troca') IS NULL
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_pedidos_troca' AND column_name IN ('visto_em', 'visto_por', 'visto_por_nome')) <> 3
     OR to_regclass('public.mural_pedidos_troca_nao_visto_idx') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.mural_pedidos_troca'::regclass AND t.tgname = 'trg_mural_pedido_confirma_anterior' AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'mural_resultado_down: as colunas visto_*, o indice e o gatilho nao podem sumir neste inverso' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
