CREATE OR REPLACE FUNCTION public.salvar_modelo_bom(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_obrig jsonb := '{}'::jsonb;
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501'; END IF;
  -- [seg s3c] permissao de PAGINA no servidor (Reforco de seguranca S3c, P-231 = D2 A; M1): exige EDITAR criacao_desenvolvimento.
  -- Excecao do BOM INICIAL (card novo e Duplicar do Planejamento): modelo SEM nenhuma linha em modelo_tecidos/modelo_aviamentos
  -- tambem aceita criacao_planejamento.
  IF EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
     OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id) THEN
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
  ELSE
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento', 'criacao_planejamento');
  END IF;
  -- [obrig 3C] campos obrigatorios: so o card DESTA loja (ou de quem administra todas, como a gravacao) entra na foto de antes. A chave do card vem ANTES de olhar as linhas e o marcador (ordem unica de travas).
  -- Card que JA tem linha em tecidos, aviamentos ou grades = edicao, leva a trava; card sem linhas = passo de criacao, passa SO com o marcador de criacao valido (criado agora, por quem chama).
  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
    -- [e2 grade] ordem unica de travas (card, CAD, card, produto) ANTES da primeira trava da linha do card; card interno: nada
    PERFORM public._grade_comprado_travar_card(_modelo_id);
    IF EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
       OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id)
       OR EXISTS (SELECT 1 FROM public.modelo_grades WHERE modelo_id = _modelo_id)
       OR NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.obrig_criacao_ate > now() AND m.obrig_criacao_por = auth.uid()) THEN
      v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
    END IF;
  END IF;
  PERFORM public._salvar_modelo_bom_core(_modelo_id, _tecidos, _aviamentos, _grades, _rev_base);
  PERFORM public._obrig_depois(v_obrig);
END $function$
