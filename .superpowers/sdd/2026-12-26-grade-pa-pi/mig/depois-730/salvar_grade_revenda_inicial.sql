CREATE OR REPLACE FUNCTION public.salvar_grade_revenda_inicial(_modelo_id uuid, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_obrig jsonb := '{}'::jsonb;
BEGIN
  -- [obrig 3C] porta de CRIACAO da grade da revenda: a primeira gravacao da grade do card novo do Produto Acabado. So o card RECEM-CRIADO por quem chama (marcador de criacao valido) passa sem conferir campos obrigatorios;
  -- sem o marcador valido confere como a RPC irma (trava dura da Lista tipo Excel: o segundo argumento false).
  -- As mesmas conferencias de modulo, de pagina e de posse da RPC irma (a loja de quem chama, ou quem administra todas); so o card que ainda NAO tem nenhuma linha de grade.
  -- A chave do card vem antes de olhar as linhas e o marcador, e a linha do card fica travada em seguida, para duas chamadas ao mesmo tempo nao gravarem as duas.
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Modulo Produto Acabado (Revenda) nao habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  -- [e2 grade] ordem unica de travas (card, CAD, card, produto) ANTES da primeira trava da linha do card; card interno: nada
  PERFORM public._grade_comprado_travar_card(_modelo_id);
  PERFORM 1 FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo_id) THEN
    RAISE EXCEPTION 'grade_inicial_ja_existe' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.obrig_criacao_ate > now() AND m.obrig_criacao_por = auth.uid()) THEN
    v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
  END IF;
  PERFORM public._salvar_grade_revenda_core(_modelo_id, _grades, _rev_base);
  PERFORM public._obrig_depois(v_obrig, false);
END
$function$
