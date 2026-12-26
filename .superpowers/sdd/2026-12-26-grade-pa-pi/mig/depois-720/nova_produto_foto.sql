CREATE OR REPLACE FUNCTION public._grade_comprado_produto_foto(_familia text, _produto_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_q integer;
  v_p jsonb;
  v_v jsonb;
BEGIN
  -- retrato da grade gravada do produto: quantidade total, proporcao canonica e as variantes (ordem, cor, apelido, peso, quantidade); comparar dois retratos diz se a grade mudou
  IF _familia = 'pa' THEN
    SELECT p.qtd_total, p.grade_proporcao INTO v_q, v_p FROM public.produtos_acabados p WHERE p.id = _produto_id;
    SELECT coalesce(jsonb_agg(jsonb_build_array(pv.ordem, pv.cor_id, pv.cor_apelido_id, coalesce(pv.peso, 0), coalesce(pv.qtd, 0)) ORDER BY pv.ordem, pv.id), '[]'::jsonb)
      INTO v_v FROM public.produto_acabado_variantes pv WHERE pv.produto_acabado_id = _produto_id;
  ELSIF _familia = 'pi' THEN
    SELECT p.qtd_total, p.grade_proporcao INTO v_q, v_p FROM public.produtos_importados p WHERE p.id = _produto_id;
    SELECT coalesce(jsonb_agg(jsonb_build_array(pv.ordem, pv.cor_id, pv.cor_apelido_id, coalesce(pv.peso, 0), coalesce(pv.qtd, 0)) ORDER BY pv.ordem, pv.id), '[]'::jsonb)
      INTO v_v FROM public.produto_importado_variantes pv WHERE pv.produto_importado_id = _produto_id;
  ELSE
    RAISE EXCEPTION 'grade_comprado_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  RETURN jsonb_build_object('qtd_total', v_q, 'proporcao', public._grade_comprado_prop_canon(v_p), 'variantes', v_v);
END
$function$
