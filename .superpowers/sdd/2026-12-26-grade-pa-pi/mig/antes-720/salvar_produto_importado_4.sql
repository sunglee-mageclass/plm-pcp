CREATE OR REPLACE FUNCTION public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_obrig jsonb;
  v_ret uuid;
begin
  if not public.tenant_module_enabled('produto_importado') then
    raise exception 'Módulo Produto Importado não está ativo para esta loja.' using errcode = '42501';
  end if;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_produto_importado OU criacao_planejamento.
  PERFORM public._seg_exige_pagina('criacao_produto_importado', 'criacao_planejamento');
  -- [obrig 3B] campos obrigatorios: o produto e travado ANTES do card (a ordem do _core: produto -> card); a foto de antes e so do card ligado ao produto DESTA loja
  PERFORM 1 FROM public.produtos_importados WHERE id = _id AND tenant_id = public.get_user_tenant_id() FOR UPDATE;
  v_obrig := public._obrig_antes(ARRAY(SELECT p.modelo_id FROM public.produtos_importados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id() AND p.modelo_id IS NOT NULL));
  v_ret := public._salvar_produto_importado_core(_id, _dados, _variantes, _etapas);
  PERFORM public._obrig_depois(v_obrig);
  return v_ret;
end $function$
