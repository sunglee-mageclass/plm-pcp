-- PRECO COMPARTILHADO DO CONJUNTO (Produto Relacionado) - Task 2: RPCs de leitura/escrita do preco + limpeza na dissolucao.
-- Plano: .superpowers/sdd/2026-12-02-preco-conjunto-compartilhado/ (task-2-brief.md). Depende da Task 1 (20261219140000: conjunto_precos).
--
--   1) conjunto_adicionar / conjunto_remover REDEFINIDAS (texto vivo + UMA mudanca): quando um conjunto DISSOLVE (< 2 membros), a linha de
--      conjunto_precos dele e apagada. O gatilho da Task 1 so cobre DELETE de modelo; desvincular e UPDATE de conjunto_id (e o que estas
--      duas RPCs fazem), entao elas mesmas limpam. Em conjunto_adicionar so o conjunto ANTIGO (v_old) pode ser apagado; o ALVO (v_target)
--      nunca. Portao S3d (modulo criacao + pagina criacao_planejamento) e ACL INTACTOS (CREATE OR REPLACE preserva o ACL).
--   2) conjunto_preco(_conjunto_id) -> jsonb {preco_efetivo, soma, editado, membros_sem_preco}; NULL se < 2 membros. STABLE DEFINER, login +
--      loja. SEM mascara SQL: quem esconde o valor de quem nao pode VER preco de venda e o front (nao existe helper SQL de "ver preco").
--   3) conjunto_definir_preco(_conjunto_id, _preco) -> void; exige a MESMA permissao de editar o preco de venda (_pode_editar_preco
--      'criacao_planejamento:preco_venda'; super admin passa) -> 42501 preco_conjunto_sem_permissao. FOR UPDATE nas linhas de modelos
--      do conjunto ANTES de tocar conjunto_precos (ordem de travas: modelos -> conjunto_precos, igual a adicionar/remover). _preco NULL
--      apaga a linha (volta a soma); valor grava editado=true.
--
-- Trava: so CREATE OR REPLACE FUNCTION / GRANT (catalogo; sem trava de tabela, sem policy/trigger novos). Idempotente (a guarda aceita o
-- texto de antes OU o de depois). Aplicar: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <arquivo>  (NUNCA \i dentro de BEGIN...ROLLBACK).
-- Volta: supabase/rollback/20261219150000_conjunto_preco_rpcs_down.sql
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE v_a text; v_r text;
BEGIN
  IF to_regclass('public.conjunto_precos') IS NULL THEN
    RAISE EXCEPTION 'cpr_dep: conjunto_precos ausente (aplicar a 20261219140000 antes)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._pode_editar_preco(text)') IS NULL
     OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.tenant_module_enabled(text)') IS NULL
     OR to_regprocedure('public.get_user_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'cpr_dep: helper ausente (_pode_editar_preco/_seg_exige_pagina/tenant_module_enabled/get_user_tenant_id)' USING ERRCODE = 'P0001';
  END IF;
  SELECT md5(pg_get_functiondef('public.conjunto_adicionar(uuid,uuid)'::regprocedure)) INTO v_a;
  SELECT md5(pg_get_functiondef('public.conjunto_remover(uuid)'::regprocedure)) INTO v_r;
  IF v_a NOT IN ('6d64744f031fe3f1bb91b108dde59b92', '7a02eafbfae8bb613d9f5ebc6666dcd0') THEN
    RAISE EXCEPTION 'cpr_md5: conjunto_adicionar vivo (%) nao e o texto de antes nem o de depois', v_a USING ERRCODE = 'P0001';
  END IF;
  IF v_r NOT IN ('6cc0cb5557d7947228a54a1875ecbdda', 'e4ebc6f03de438761bf092dfa27f0c95') THEN
    RAISE EXCEPTION 'cpr_md5: conjunto_remover vivo (%) nao e o texto de antes nem o de depois', v_r USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) conjunto_adicionar / conjunto_remover: limpam a linha de preco do conjunto que DISSOLVE
-- ======================================================================================================================================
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
    -- [preco do conjunto] escopo da loja (tenant_id = v_tenant) no UPDATE, no count e no DELETE (defesa em profundidade multi-tenant).
    UPDATE public.modelos SET conjunto_id = NULL
    WHERE conjunto_id = v_old AND tenant_id = v_tenant
      AND (SELECT count(*) FROM public.modelos WHERE conjunto_id = v_old AND tenant_id = v_tenant) = 1;
    -- [preco do conjunto] o conjunto ANTIGO que dissolveu (< 2 membros) perde a linha de preco; o ALVO (v_target) nunca e apagado.
    DELETE FROM public.conjunto_precos
    WHERE conjunto_id = v_old AND tenant_id = v_tenant
      AND (SELECT count(*) FROM public.modelos WHERE conjunto_id = v_old AND tenant_id = v_tenant) < 2;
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
  -- [preco do conjunto] escopo da loja (tenant_id = v_tenant) no UPDATE, no count e no DELETE (defesa em profundidade multi-tenant).
  UPDATE public.modelos SET conjunto_id = NULL
  WHERE conjunto_id = v_old AND tenant_id = v_tenant
    AND (SELECT count(*) FROM public.modelos WHERE conjunto_id = v_old AND tenant_id = v_tenant) = 1;
  -- [preco do conjunto] se o conjunto dissolveu (< 2 membros), a linha de preco some junto.
  DELETE FROM public.conjunto_precos
  WHERE conjunto_id = v_old AND tenant_id = v_tenant
    AND (SELECT count(*) FROM public.modelos WHERE conjunto_id = v_old AND tenant_id = v_tenant) < 2;
END; $function$;

-- ======================================================================================================================================
-- 2/3) RPCs novas
-- ======================================================================================================================================
-- ======================================================================================================================================
-- 3) conjunto_preco: leitura do preco efetivo (SEM mascara: quem mascara por permissao de VER preco de venda e o front)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.conjunto_preco(_conjunto_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_n integer; v_soma numeric; v_sem uuid[]; v_ed boolean; v_p numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  -- membros VIVOS da loja do usuario (conjunto de outra loja = sem membros = NULL, sem oraculo).
  SELECT count(*),
         coalesce(sum(CASE WHEN m.preco_venda > 0 THEN m.preco_venda ELSE 0 END), 0),
         coalesce(array_agg(m.id ORDER BY m.id) FILTER (WHERE m.preco_venda IS NULL OR m.preco_venda <= 0), ARRAY[]::uuid[])
    INTO v_n, v_soma, v_sem
    FROM public.modelos m
   WHERE m.conjunto_id = _conjunto_id AND m.tenant_id = v_tenant;
  IF v_n < 2 THEN
    RETURN NULL; -- defesa de orfao: conjunto com < 2 membros nao tem preco
  END IF;
  SELECT cp.editado, cp.preco INTO v_ed, v_p
    FROM public.conjunto_precos cp
   WHERE cp.conjunto_id = _conjunto_id AND cp.tenant_id = v_tenant;
  v_ed := coalesce(v_ed, false) AND v_p IS NOT NULL;
  RETURN jsonb_build_object(
    'preco_efetivo', CASE WHEN v_ed THEN v_p ELSE v_soma END,
    'soma', v_soma,
    'editado', v_ed,
    'membros_sem_preco', to_jsonb(v_sem)
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.conjunto_preco(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.conjunto_preco(uuid) TO authenticated, service_role;

-- ======================================================================================================================================
-- 4) conjunto_definir_preco: escrita GATED pela MESMA permissao do preco de venda
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.conjunto_definir_preco(_conjunto_id uuid, _preco numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_n integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'modulo_desligado: criacao' USING ERRCODE = '42501';
  END IF;
  -- portao: a MESMA permissao de editar o preco de venda (secao criacao_planejamento:preco_venda; super admin passa).
  IF NOT public._pode_editar_preco('criacao_planejamento:preco_venda') THEN
    RAISE EXCEPTION 'preco_conjunto_sem_permissao' USING ERRCODE = '42501';
  END IF;
  IF _preco IS NOT NULL AND _preco < 0 THEN
    RAISE EXCEPTION 'preco_conjunto_invalido' USING ERRCODE = 'P0001';
  END IF;
  v_tenant := public.get_user_tenant_id();
  -- ORDEM DE TRAVAS (corrida com conjunto_adicionar/conjunto_remover): modelos PRIMEIRO, conjunto_precos depois.
  SELECT count(*) INTO v_n
    FROM (SELECT 1 FROM public.modelos
           WHERE conjunto_id = _conjunto_id AND tenant_id = v_tenant
           ORDER BY id FOR UPDATE) s;
  IF v_n < 2 THEN
    RAISE EXCEPTION 'conjunto_nao_encontrado' USING ERRCODE = 'P0001'; -- inexistente, de outra loja ou com < 2 membros
  END IF;
  IF _preco IS NULL THEN
    DELETE FROM public.conjunto_precos WHERE conjunto_id = _conjunto_id AND tenant_id = v_tenant;
  ELSE
    INSERT INTO public.conjunto_precos (conjunto_id, tenant_id, preco, editado)
    VALUES (_conjunto_id, v_tenant, _preco, true)
    ON CONFLICT (conjunto_id) DO UPDATE
      SET preco = EXCLUDED.preco, editado = true, updated_at = now()
      WHERE public.conjunto_precos.tenant_id = v_tenant;
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.conjunto_definir_preco(uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.conjunto_definir_preco(uuid, numeric) TO authenticated, service_role;


-- Pos-condicao: md5 das 2 redefinidas = depois; ACL: authenticated executa, anon NAO, nas 4.
DO $pos$
BEGIN
  IF md5(pg_get_functiondef('public.conjunto_adicionar(uuid,uuid)'::regprocedure)) <> '7a02eafbfae8bb613d9f5ebc6666dcd0'
     OR md5(pg_get_functiondef('public.conjunto_remover(uuid)'::regprocedure)) <> 'e4ebc6f03de438761bf092dfa27f0c95' THEN
    RAISE EXCEPTION 'cpr_pos: md5 de conjunto_adicionar/conjunto_remover fora do esperado' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.conjunto_adicionar(uuid,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.conjunto_remover(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.conjunto_preco(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.conjunto_definir_preco(uuid,numeric)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.conjunto_adicionar(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.conjunto_remover(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.conjunto_preco(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.conjunto_definir_preco(uuid,numeric)', 'EXECUTE') THEN
    RAISE EXCEPTION 'cpr_pos: ACL das RPCs do conjunto fora do esperado' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
