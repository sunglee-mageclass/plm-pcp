CREATE OR REPLACE FUNCTION public._grade_comprado_explosao_foto(_cad_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_modelo uuid;
  v_fam text;
  v_prod uuid;
BEGIN
  -- a grade planejada e a real provisoria da Explosao, achatadas por cor e tamanho ({rotulo: quantidade}), no formato plano do registro da baixa
  SELECT c.modelo_id INTO v_modelo FROM public.cad c WHERE c.id = _cad_id;
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(v_modelo) f LIMIT 1;
  RETURN coalesce((
    SELECT jsonb_object_agg(x.k, x.v)
      FROM (
        SELECT 'Grade planejada - ' || r.rot || ' - ' || t.key AS k, t.value AS v
          FROM public.cad_grades cg
         CROSS JOIN LATERAL (SELECT coalesce(
                  (SELECT nullif(concat_ws('/', c.nome, ap.nome), '') FROM public.produto_acabado_variantes pv
                     LEFT JOIN public.cores c ON c.id = pv.cor_id LEFT JOIN public.cores_apelido ap ON ap.id = pv.cor_apelido_id
                    WHERE v_fam = 'pa' AND pv.produto_acabado_id = v_prod AND pv.ordem = cg.variante_numero LIMIT 1),
                  (SELECT nullif(concat_ws('/', c.nome, ap.nome), '') FROM public.produto_importado_variantes pv
                     LEFT JOIN public.cores c ON c.id = pv.cor_id LEFT JOIN public.cores_apelido ap ON ap.id = pv.cor_apelido_id
                    WHERE v_fam = 'pi' AND pv.produto_importado_id = v_prod AND pv.ordem = cg.variante_numero LIMIT 1),
                  'v' || cg.variante_numero) AS rot) r
         CROSS JOIN LATERAL jsonb_each(public._grade_comprado_canon(cg.grades_planejadas)) t
         WHERE cg.cad_id = _cad_id
        UNION ALL
        SELECT 'Grade real provisoria - ' || r.rot || ' - ' || t.key AS k, t.value AS v
          FROM public.cad_grades cg
         CROSS JOIN LATERAL (SELECT coalesce(
                  (SELECT nullif(concat_ws('/', c.nome, ap.nome), '') FROM public.produto_acabado_variantes pv
                     LEFT JOIN public.cores c ON c.id = pv.cor_id LEFT JOIN public.cores_apelido ap ON ap.id = pv.cor_apelido_id
                    WHERE v_fam = 'pa' AND pv.produto_acabado_id = v_prod AND pv.ordem = cg.variante_numero LIMIT 1),
                  (SELECT nullif(concat_ws('/', c.nome, ap.nome), '') FROM public.produto_importado_variantes pv
                     LEFT JOIN public.cores c ON c.id = pv.cor_id LEFT JOIN public.cores_apelido ap ON ap.id = pv.cor_apelido_id
                    WHERE v_fam = 'pi' AND pv.produto_importado_id = v_prod AND pv.ordem = cg.variante_numero LIMIT 1),
                  'v' || cg.variante_numero) AS rot) r
         CROSS JOIN LATERAL jsonb_each(public._grade_comprado_canon(cg.grades_reais)) t
         WHERE cg.cad_id = _cad_id
      ) x), '{}'::jsonb);
END
$function$
