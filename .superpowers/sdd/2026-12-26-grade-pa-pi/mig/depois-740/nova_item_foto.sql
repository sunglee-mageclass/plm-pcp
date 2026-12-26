CREATE OR REPLACE FUNCTION public._grade_comprado_item_foto(_prop jsonb, _grade jsonb, _variantes jsonb, _qtd integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- retrato CANONICO do que o item da OC diz da grade (proporcao canonica, quantidade total, pedida por cor sem celula zerada, cores como ordem/cor/apelido/peso): dois retratos iguais = o item nao foi tocado (formato, ordem das chaves e celula zerada nao contam)
  RETURN jsonb_build_object(
    'prop', public._grade_comprado_prop_canon(_prop),
    'qtd', coalesce(_qtd, 0),
    'pedida', coalesce((SELECT jsonb_object_agg(o.key, o.g) FROM (SELECT k.key, public._grade_comprado_canon(k.value) AS g FROM jsonb_each(public._pa_grade_pedida_only(coalesce(_grade, '{}'::jsonb))) k) o WHERE o.g <> '{}'::jsonb), '{}'::jsonb),
    'cores', coalesce((SELECT jsonb_agg(q.e ORDER BY q.e::text)
                         FROM (SELECT jsonb_build_array(x.value ->> 'ordem', x.value ->> 'cor_id', x.value ->> 'cor_apelido_id', coalesce(x.value -> 'peso', '0'::jsonb)) AS e
                                 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_variantes) = 'array' THEN _variantes ELSE '[]'::jsonb END) x) q), '[]'::jsonb));
END
$function$
