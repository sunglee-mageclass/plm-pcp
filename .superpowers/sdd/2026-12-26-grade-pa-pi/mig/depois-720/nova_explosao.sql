CREATE OR REPLACE FUNCTION public._grade_comprado_explosao(_modelo_id uuid, _confirmado boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cad uuid;
  v_tenant uuid;
  v_env boolean;
  v_fam text;
  v_prod uuid;
  v_cq boolean;
  v_mudou boolean := false;
  v_p0 jsonb;
  v_r0 jsonb;
  v_d jsonb;
  r record;
BEGIN
  -- espelha a grade do card comprado na grade da Explosao (cad_grades): planejada = linhas do card; a real provisoria acompanha SO enquanto o controle de qualidade nao esta confirmado.
  -- Sem Explosao, sem produto ou no estado real: nao faz nada. Explosao ja enviada ao PCP: so grava com _confirmado (quem salva a Explosao confirma); o espelho comum chama sem ele.
  -- Nunca recalcula etiquetas nem aviamentos da Explosao. O que mudou na planejada e na real provisoria fica na Auditoria em DOIS registros separados (chave da casa 'Grade v<n> <tamanho>').
  SELECT c.id, coalesce(c.enviado_corte, false), c.tenant_id INTO v_cad, v_env, v_tenant FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.created_at, c.id LIMIT 1;
  IF v_cad IS NULL THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF v_prod IS NULL OR (public._grade_comprado_dono(v_fam, v_prod) ->> 'estado') = 'real' THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  IF v_env AND NOT coalesce(_confirmado, false) THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  v_cq := EXISTS (SELECT 1 FROM public.controle_qualidade q WHERE q.cad_id = v_cad AND q.status = 'confirmado');
  SELECT coalesce(jsonb_object_agg(k.variante_numero::text, jsonb_build_object('g', k.grades_planejadas)), '{}'::jsonb),
         coalesce(jsonb_object_agg(k.variante_numero::text, jsonb_build_object('g', k.grades_reais)), '{}'::jsonb)
    INTO v_p0, v_r0 FROM public.cad_grades k WHERE k.cad_id = v_cad;
  FOR r IN
    SELECT coalesce(mg.variante_numero, cg.variante_numero) AS vn, mg.grades AS g, mg.soma AS t,
           cg.id AS cg_id, cg.grades_planejadas AS gp, cg.grades_reais AS gr, cg.grade_total_planejada AS tp, cg.grade_total_real AS tr
      FROM (SELECT m.variante_numero, m.grades,
                   (SELECT coalesce(sum((e.value #>> '{}')::numeric), 0)::integer FROM jsonb_each(public._grade_comprado_canon(m.grades)) e) AS soma
              FROM public.modelo_grades m
             WHERE m.modelo_id = _modelo_id AND public._grade_comprado_canon(m.grades) <> '{}'::jsonb) mg
      FULL JOIN (SELECT k.id, k.variante_numero, k.grades_planejadas, k.grades_reais, k.grade_total_planejada, k.grade_total_real
                   FROM public.cad_grades k WHERE k.cad_id = v_cad) cg ON cg.variante_numero = mg.variante_numero
     ORDER BY 1, cg.id
  LOOP
    IF r.g IS NULL THEN
      -- cor sem linha no card
      DELETE FROM public.cad_grades WHERE id = r.cg_id;
      v_mudou := true;
    ELSIF r.cg_id IS NULL THEN
      -- cor nova no card
      INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
      VALUES (v_cad, r.vn, r.g, CASE WHEN v_cq THEN NULL ELSE r.g END, r.t, CASE WHEN v_cq THEN NULL ELSE r.t END);
      v_mudou := true;
    ELSIF public._grade_comprado_canon(r.gp) IS DISTINCT FROM public._grade_comprado_canon(r.g) OR r.tp IS DISTINCT FROM r.t
          OR (NOT v_cq AND (public._grade_comprado_canon(r.gr) IS DISTINCT FROM public._grade_comprado_canon(r.g) OR r.tr IS DISTINCT FROM r.t)) THEN
      UPDATE public.cad_grades
         SET grades_planejadas = r.g, grade_total_planejada = r.t,
             grades_reais = CASE WHEN v_cq THEN grades_reais ELSE r.g END,
             grade_total_real = CASE WHEN v_cq THEN grade_total_real ELSE r.t END
       WHERE id = r.cg_id;
      v_mudou := true;
    END IF;
  END LOOP;
  IF v_mudou THEN
    -- registro 1: a grade planejada da Explosao
    SELECT coalesce(jsonb_object_agg(k.variante_numero::text, jsonb_build_object('g', k.grades_planejadas)), '{}'::jsonb) INTO v_d FROM public.cad_grades k WHERE k.cad_id = v_cad;
    v_d := public._grade_comprado_diff(v_p0, v_d);
    IF v_d <> '{}'::jsonb THEN
      PERFORM public._audit_acao('editou', 'Grade', 'cad_grades', _modelo_id, v_tenant,
        CASE WHEN v_env THEN 'Explosao enviada: grade planejada levada ao card (confirmado ao salvar a Explosao)' ELSE 'Explosao: grade planejada acompanhou o card' END, v_d);
    END IF;
    -- registro 2: a grade real provisoria da Explosao (so muda enquanto nao ha recebimento nem controle de qualidade confirmado)
    SELECT coalesce(jsonb_object_agg(k.variante_numero::text, jsonb_build_object('g', k.grades_reais)), '{}'::jsonb) INTO v_d FROM public.cad_grades k WHERE k.cad_id = v_cad;
    v_d := public._grade_comprado_diff(v_r0, v_d);
    IF v_d <> '{}'::jsonb THEN
      PERFORM public._audit_acao('editou', 'Grade', 'cad_grades', _modelo_id, v_tenant,
        CASE WHEN v_env THEN 'Explosao enviada: grade real provisoria levada ao card (confirmado ao salvar a Explosao)' ELSE 'Explosao: grade real provisoria acompanhou o card' END, v_d);
    END IF;
  END IF;
  RETURN jsonb_build_object('mudou', v_mudou);
END
$function$
