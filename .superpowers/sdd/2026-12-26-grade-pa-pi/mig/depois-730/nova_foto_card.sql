CREATE OR REPLACE FUNCTION public._grade_comprado_foto_card(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- retrato da grade do card ANTES da gravacao ({numero da cor: grade por tamanho}); NULO quando o card nao e comprado (revenda ou importado): quem chama usa o nulo para nao fazer nada
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.origem IN ('revenda', 'importado')) THEN
    RETURN NULL;
  END IF;
  RETURN coalesce((SELECT jsonb_object_agg(mg.variante_numero::text, mg.grades) FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id), '{}'::jsonb);
END
$function$
