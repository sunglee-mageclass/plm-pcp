CREATE OR REPLACE FUNCTION public._reabrir_custo_core(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
BEGIN
  SELECT id, custo_fechado_em, preco_varejo_fechado_em, preco_atacado_fechado_em INTO m
    FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  IF m.custo_fechado_em IS NOT NULL OR m.preco_varejo_fechado_em IS NOT NULL OR m.preco_atacado_fechado_em IS NOT NULL THEN
    UPDATE public.modelos SET
        custo_fechado_em = NULL, custo_fechado_por_nome = NULL,
        preco_varejo_fechado_em = NULL, preco_varejo_fechado_por_nome = NULL,
        preco_atacado_fechado_em = NULL, preco_atacado_fechado_por_nome = NULL
      WHERE id = m.id;
  END IF;
  RETURN (SELECT jsonb_build_object(
            'custo', jsonb_build_object('em', custo_fechado_em, 'por_nome', custo_fechado_por_nome),
            'preco_varejo', jsonb_build_object('em', preco_varejo_fechado_em, 'por_nome', preco_varejo_fechado_por_nome),
            'preco_atacado', jsonb_build_object('em', preco_atacado_fechado_em, 'por_nome', preco_atacado_fechado_por_nome))
            FROM public.modelos WHERE id = m.id);
END;
$function$
