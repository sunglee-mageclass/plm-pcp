CREATE OR REPLACE FUNCTION public.salvar_grade_revenda(_modelo_id uuid, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_obrig jsonb;
BEGIN
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Módulo Produto Acabado (Revenda) não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_planejamento OU criacao_desenvolvimento.
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  -- [e2 grade] ordem unica de travas ANTES da trava do card da foto de obrigatorios (card comprado da loja de quem chama)
  PERFORM public._grade_comprado_travar_card(_modelo_id);
  -- [obrig 3B] campos obrigatorios: a gravacao da Lista tipo Excel e TRAVA DURA (o segundo argumento false: nenhuma mudanca passa com algum exigido ainda vazio, nem a do proprio exigido);
  -- o Salvar do Sheet grava a grade pelo proprio _core e segue a regra 3. A foto de antes e so do card DESTA loja (ou de quem administra todas, como o _core)
  v_obrig := public._obrig_antes(ARRAY(SELECT m.id FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())));
  PERFORM public._salvar_grade_revenda_core(_modelo_id, _grades, _rev_base);
  PERFORM public._obrig_depois(v_obrig, false);
END
$function$
