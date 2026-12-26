CREATE OR REPLACE FUNCTION public.salvar_produto_acabado(_id uuid, _dados jsonb, _variantes jsonb, _rev_base integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_rev int; v_obrig jsonb; v_ret uuid;
  v_e2_mdl uuid; v_e2_mdl2 uuid;  -- [e2 grade]
BEGIN
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Módulo Produto Acabado não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_acabado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_acabado', 'criacao_planejamento');
  -- [e2 grade] ordem unica de travas (card, CAD, card FOR UPDATE, produto FOR UPDATE): le o modelo_id SEM trava, trava pela base e le de novo (so produto da loja; outro modelo ou sumiu = recusa)
  IF _id IS NOT NULL AND EXISTS (SELECT 1 FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id()) THEN
    SELECT p.modelo_id INTO v_e2_mdl FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_mdl], 'pa', ARRAY[_id]);
    SELECT p.modelo_id INTO v_e2_mdl2 FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_mdl2 IS DISTINCT FROM v_e2_mdl THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  -- trava otimista (Fase 3): P0409 se outra pessoa salvou ESTE produto no meio. _rev_base null OU
  -- _id null (criação) = bypass. Bloqueia a linha p/ serializar com o UPDATE do _core.
  IF _rev_base IS NOT NULL AND _id IS NOT NULL THEN
    v_tenant := public.get_user_tenant_id();
    SELECT rev INTO v_rev FROM public.produtos_acabados
      WHERE id = _id AND tenant_id = v_tenant FOR UPDATE;
    IF v_rev IS DISTINCT FROM _rev_base THEN
      RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card (a ordem do _core: produto -> card); a foto de antes e so do card ligado ao produto DESTA loja
  PERFORM 1 FROM public.produtos_acabados WHERE id = _id AND tenant_id = public.get_user_tenant_id() FOR UPDATE;
  v_obrig := public._obrig_antes(ARRAY(SELECT p.modelo_id FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id() AND p.modelo_id IS NOT NULL));
  v_ret := public._salvar_produto_acabado_core(_id, _dados, _variantes);
  PERFORM public._obrig_depois(v_obrig);
  RETURN v_ret;
END;
$function$
