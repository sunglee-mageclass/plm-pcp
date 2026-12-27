CREATE OR REPLACE FUNCTION public._e2_grade_acerto_foto(_familia text, _produto_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'UTC'
AS $function$
DECLARE
  v_modelo uuid;
  v_prod jsonb;
  v_var jsonb;
  v_mg jsonb;
  v_cg jsonb;
BEGIN
  -- retrato do que o acerto pode mudar: a proporcao e a quantidade total do produto, as variantes (linha inteira), as linhas do card e as linhas da Explosao (linha inteira). Fuso fixo: o texto de data e igual em qualquer sessao.
  IF _familia = 'pa' THEN
    SELECT p.modelo_id, jsonb_build_object('grade_proporcao', p.grade_proporcao, 'qtd_total', p.qtd_total) INTO v_modelo, v_prod FROM public.produtos_acabados p WHERE p.id = _produto_id;
    SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.ordem, v.id), '[]'::jsonb) INTO v_var FROM public.produto_acabado_variantes v WHERE v.produto_acabado_id = _produto_id;
  ELSIF _familia = 'pi' THEN
    SELECT p.modelo_id, jsonb_build_object('grade_proporcao', p.grade_proporcao, 'qtd_total', p.qtd_total) INTO v_modelo, v_prod FROM public.produtos_importados p WHERE p.id = _produto_id;
    SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.ordem, v.id), '[]'::jsonb) INTO v_var FROM public.produto_importado_variantes v WHERE v.produto_importado_id = _produto_id;
  ELSE
    RAISE EXCEPTION 'acerto_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  v_mg := '[]'::jsonb;
  v_cg := '[]'::jsonb;
  IF v_modelo IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY g.variante_numero, g.id), '[]'::jsonb) INTO v_mg FROM public.modelo_grades g WHERE g.modelo_id = v_modelo;
    SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY g.variante_numero, g.id), '[]'::jsonb) INTO v_cg FROM public.cad_grades g JOIN public.cad c ON c.id = g.cad_id WHERE c.modelo_id = v_modelo;
  END IF;
  RETURN jsonb_build_object('produto', coalesce(v_prod, '{}'::jsonb), 'variantes', v_var, 'modelo_grades', v_mg, 'cad_grades', v_cg);
END
$function$
