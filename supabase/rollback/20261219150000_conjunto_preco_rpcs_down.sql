-- Volta do PRECO COMPARTILHADO DO CONJUNTO - Task 2: DROP das 2 RPCs novas + devolve conjunto_adicionar/conjunto_remover ao texto de antes
-- (md5 6d64744f / 6cc0cb55). Idempotente. Rodar com o SITE ja voltado (o front chama conjunto_preco/conjunto_definir_preco) e ANTES do
-- inverso da Task 1 (20261219140000_down). Os precos gravados em conjunto_precos FICAM (a tabela e da Task 1); sem as RPCs de limpeza, uma
-- linha de conjunto dissolvido por adicionar/remover pode sobrar como orfa (inofensiva: nenhuma leitura a usa sem a RPC).
-- So catalogo (DROP FUNCTION / CREATE OR REPLACE): sem trava de tabela.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE v_a text; v_r text;
BEGIN
  SELECT md5(pg_get_functiondef('public.conjunto_adicionar(uuid,uuid)'::regprocedure)) INTO v_a;
  SELECT md5(pg_get_functiondef('public.conjunto_remover(uuid)'::regprocedure)) INTO v_r;
  IF v_a NOT IN ('6d64744f031fe3f1bb91b108dde59b92', '2c68a4404b0076668b073f1b116aedad') THEN
    RAISE EXCEPTION 'cpr_down_md5: conjunto_adicionar vivo (%) nao e o texto da Task 2 nem o de antes', v_a USING ERRCODE = 'P0001';
  END IF;
  IF v_r NOT IN ('6cc0cb5557d7947228a54a1875ecbdda', '6397a9b436a636cbaadd222ef23af050') THEN
    RAISE EXCEPTION 'cpr_down_md5: conjunto_remover vivo (%) nao e o texto da Task 2 nem o de antes', v_r USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public.conjunto_definir_preco(uuid, numeric);
DROP FUNCTION IF EXISTS public.conjunto_preco(uuid);

CREATE OR REPLACE FUNCTION public.conjunto_adicionar(_modelo_id uuid, _add_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_target uuid; v_old uuid; v_a_tenant uuid; v_b_tenant uuid;
BEGIN
  -- [seg s3d] (C14) modulo Criacao (mensagem de sempre) + pagina.
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  IF _modelo_id = _add_id THEN
    RAISE EXCEPTION 'Não é possível relacionar um produto a ele mesmo.';
  END IF;
  v_tenant := get_user_tenant_id();
  SELECT tenant_id, conjunto_id INTO v_a_tenant, v_target FROM public.modelos WHERE id = _modelo_id;
  SELECT tenant_id, conjunto_id INTO v_b_tenant, v_old FROM public.modelos WHERE id = _add_id;
  IF v_a_tenant IS NULL OR v_b_tenant IS NULL THEN
    RAISE EXCEPTION 'Produto não encontrado.';
  END IF;
  IF v_a_tenant <> v_tenant OR v_b_tenant <> v_tenant THEN
    RAISE EXCEPTION 'Produto de outra loja.';
  END IF;
  IF v_target IS NULL THEN
    v_target := gen_random_uuid();
    UPDATE public.modelos SET conjunto_id = v_target WHERE id = _modelo_id;
  END IF;
  UPDATE public.modelos SET conjunto_id = v_target WHERE id = _add_id;
  IF v_old IS NOT NULL AND v_old <> v_target THEN
    UPDATE public.modelos SET conjunto_id = NULL
    WHERE conjunto_id = v_old
      AND (SELECT count(*) FROM public.modelos WHERE conjunto_id = v_old) = 1;
  END IF;
  RETURN v_target;
END; $function$;

CREATE OR REPLACE FUNCTION public.conjunto_remover(_modelo_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_old uuid; v_mt uuid;
BEGIN
  -- [seg s3d] (C14) modulo Criacao (mensagem de sempre) + pagina.
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  v_tenant := get_user_tenant_id();
  SELECT tenant_id, conjunto_id INTO v_mt, v_old FROM public.modelos WHERE id = _modelo_id;
  IF v_mt IS NULL THEN RAISE EXCEPTION 'Produto não encontrado.'; END IF;
  IF v_mt <> v_tenant THEN RAISE EXCEPTION 'Produto de outra loja.'; END IF;
  IF v_old IS NULL THEN RETURN; END IF;
  UPDATE public.modelos SET conjunto_id = NULL WHERE id = _modelo_id;
  UPDATE public.modelos SET conjunto_id = NULL
  WHERE conjunto_id = v_old
    AND (SELECT count(*) FROM public.modelos WHERE conjunto_id = v_old) = 1;
END; $function$;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef('public.conjunto_adicionar(uuid,uuid)'::regprocedure)) <> '6d64744f031fe3f1bb91b108dde59b92'
     OR md5(pg_get_functiondef('public.conjunto_remover(uuid)'::regprocedure)) <> '6cc0cb5557d7947228a54a1875ecbdda' THEN
    RAISE EXCEPTION 'cpr_down_pos: md5 de conjunto_adicionar/conjunto_remover nao voltou ao de antes' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
