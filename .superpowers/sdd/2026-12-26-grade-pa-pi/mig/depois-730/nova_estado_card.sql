CREATE OR REPLACE FUNCTION public._grade_comprado_estado_card(_modelo_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fam text;
  v_prod uuid;
BEGIN
  -- quem manda na grade do card comprado: 'livre' | 'oc' | 'real'; NULO sem produto ligado ao card
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF v_prod IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN public._grade_comprado_dono(v_fam, v_prod) ->> 'estado';
END
$function$
