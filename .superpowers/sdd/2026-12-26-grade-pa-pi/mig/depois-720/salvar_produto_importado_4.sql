CREATE OR REPLACE FUNCTION public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_obrig jsonb;
  v_ret uuid;
  v_e2_mdl uuid;   -- [e2 grade]
  v_e2_mdl2 uuid;  -- [e2 grade]
begin
  if not public.tenant_module_enabled('produto_importado') then
    raise exception 'Módulo Produto Importado não está ativo para esta loja.' using errcode = '42501';
  end if;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_importado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_importado', 'criacao_planejamento');
  -- [e2 grade] ordem unica de travas (card, CAD, card FOR UPDATE, produto FOR UPDATE): le o modelo_id SEM trava, trava pela base e le de novo (so produto da loja; outro modelo ou sumiu = recusa)
  IF _id IS NOT NULL AND EXISTS (SELECT 1 FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id()) THEN
    SELECT p.modelo_id INTO v_e2_mdl FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_mdl], 'pi', ARRAY[_id]);
    SELECT p.modelo_id INTO v_e2_mdl2 FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_mdl2 IS DISTINCT FROM v_e2_mdl THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card (a ordem do _core: produto -> card); a foto de antes e so do card ligado ao produto DESTA loja
  PERFORM 1 FROM public.produtos_importados WHERE id = _id AND tenant_id = public.get_user_tenant_id() FOR UPDATE;
  v_obrig := public._obrig_antes(ARRAY(SELECT p.modelo_id FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id() AND p.modelo_id IS NOT NULL));
  v_ret := public._salvar_produto_importado_core(_id, _dados, _variantes, _etapas);
  PERFORM public._obrig_depois(v_obrig);
  return v_ret;
end $function$
