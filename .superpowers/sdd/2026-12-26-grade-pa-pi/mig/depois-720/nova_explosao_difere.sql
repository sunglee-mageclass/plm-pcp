CREATE OR REPLACE FUNCTION public._grade_comprado_explosao_difere(_cad_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_modelo uuid;
  v_env boolean;
  v_fam text;
  v_prod uuid;
BEGIN
  -- verdadeiro so em card comprado, com a Explosao ja enviada ao PCP, fora do estado real, quando a grade planejada da Explosao difere da do card (formas canonicas)
  SELECT c.modelo_id, coalesce(c.enviado_corte, false) INTO v_modelo, v_env FROM public.cad c WHERE c.id = _cad_id;
  IF v_modelo IS NULL OR NOT v_env THEN
    RETURN false;
  END IF;
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(v_modelo) f LIMIT 1;
  IF v_prod IS NULL OR (public._grade_comprado_dono(v_fam, v_prod) ->> 'estado') = 'real' THEN
    RETURN false;
  END IF;
  RETURN coalesce((SELECT jsonb_object_agg(x.vn::text, x.g)
                     FROM (SELECT cg.variante_numero AS vn, public._grade_comprado_canon(cg.grades_planejadas) AS g FROM public.cad_grades cg WHERE cg.cad_id = _cad_id) x
                    WHERE x.g <> '{}'::jsonb), '{}'::jsonb)
         IS DISTINCT FROM
         coalesce((SELECT jsonb_object_agg(y.vn::text, y.g)
                     FROM (SELECT mg.variante_numero AS vn, public._grade_comprado_canon(mg.grades) AS g FROM public.modelo_grades mg WHERE mg.modelo_id = v_modelo) y
                    WHERE y.g <> '{}'::jsonb), '{}'::jsonb);
END
$function$
