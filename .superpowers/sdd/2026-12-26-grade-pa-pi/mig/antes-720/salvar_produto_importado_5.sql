CREATE OR REPLACE FUNCTION public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb, _rev_base integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_rev int; v_obrig jsonb; v_ret uuid;
BEGIN
  IF NOT public.tenant_module_enabled('produto_importado') THEN
    RAISE EXCEPTION 'Módulo Produto Importado não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_importado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_importado', 'criacao_planejamento');
  IF _rev_base IS NOT NULL AND _id IS NOT NULL THEN
    v_tenant := public.get_user_tenant_id();
    SELECT rev INTO v_rev FROM public.produtos_importados
      WHERE id = _id AND tenant_id = v_tenant FOR UPDATE;
    IF v_rev IS DISTINCT FROM _rev_base THEN
      RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card (a ordem do _core: produto -> card); a foto de antes e so do card ligado ao produto DESTA loja
  PERFORM 1 FROM public.produtos_importados WHERE id = _id AND tenant_id = public.get_user_tenant_id() FOR UPDATE;
  v_obrig := public._obrig_antes(ARRAY(SELECT p.modelo_id FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id() AND p.modelo_id IS NOT NULL));
  v_ret := public._salvar_produto_importado_core(_id, _dados, _variantes, _etapas);
  PERFORM public._obrig_depois(v_obrig);
  RETURN v_ret;
END;
$function$
