CREATE OR REPLACE FUNCTION public._grade_comprado_card_para_produto(_modelo_id uuid, _antes jsonb, _motivo text, _explosao boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fam text;
  v_prod uuid;
  v_tenant uuid;
  v_grupo uuid;
  v_prop jsonb;
  v_qtd0 integer;
  v_qtd1 integer;
  v_agora jsonb;
  v_mud jsonb;
  v_diff jsonb;
  v_cores text;
  v_sil text;
  v_tab text;
  r record;
BEGIN
  -- espelha no PRODUTO a grade que o Salvar do card acabou de gravar (so as cores cuja linha mudou neste Salvar: antes x agora). Quem chama ja travou card e produto e guardou o retrato de antes
  -- ({numero da cor: grade}). Card sem produto, ou nada mudou: devolve sem gravar. Com pedido encomendado (a OC manda) ou recebimento (existe a grade real) recusa; a proporcao do produto vale so para a linha que mudou.
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF v_prod IS NULL THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  SELECT coalesce(jsonb_object_agg(mg.variante_numero::text, mg.grades), '{}'::jsonb) INTO v_agora FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('variante_numero', x.vn, 'grades', x.g1) ORDER BY x.vn), '[]'::jsonb) INTO v_mud
    FROM (SELECT k::integer AS vn, public._grade_comprado_canon(v_agora -> k) AS g1, public._grade_comprado_canon(coalesce(_antes, '{}'::jsonb) -> k) AS g0
            FROM (SELECT jsonb_object_keys(coalesce(_antes, '{}'::jsonb) || v_agora) AS k) u) x
   WHERE x.g1 IS DISTINCT FROM x.g0;
  IF v_mud = '[]'::jsonb THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  PERFORM public._grade_comprado_exige_livre(v_fam, v_prod);
  IF v_fam = 'pa' THEN
    SELECT p.tenant_id, p.grupo_id, p.grade_proporcao, p.qtd_total INTO v_tenant, v_grupo, v_prop, v_qtd0 FROM public.produtos_acabados p WHERE p.id = v_prod;
    v_tab := 'produtos_acabados';
  ELSE
    SELECT p.tenant_id, p.grupo_id, p.grade_proporcao, p.qtd_total INTO v_tenant, v_grupo, v_prop, v_qtd0 FROM public.produtos_importados p WHERE p.id = v_prod;
    v_tab := 'produtos_importados';
  END IF;
  -- linha com peca numa cor que o produto nao tem: recusa (nada se perde em silencio)
  FOR r IN SELECT (e ->> 'variante_numero')::integer AS vn FROM jsonb_array_elements(v_mud) e WHERE public._grade_comprado_canon(e -> 'grades') <> '{}'::jsonb ORDER BY 1 LOOP
    IF NOT EXISTS (SELECT 1 FROM public.produto_acabado_variantes pv WHERE v_fam = 'pa' AND pv.produto_acabado_id = v_prod AND pv.ordem = r.vn)
       AND NOT EXISTS (SELECT 1 FROM public.produto_importado_variantes pv WHERE v_fam = 'pi' AND pv.produto_importado_id = v_prod AND pv.ordem = r.vn) THEN
      RAISE EXCEPTION 'grade_cor_sem_variante: v%', r.vn USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  PERFORM public._grade_comprado_confere(v_grupo, v_prop, v_mud);
  -- a quantidade de cada cor que mudou = soma da linha de agora (linha que sumiu ou zerou = 0); peso, cor e distribuicao ficam como estao
  FOR r IN SELECT (e ->> 'variante_numero')::integer AS vn,
                  coalesce((SELECT sum((g.value #>> '{}')::numeric) FROM jsonb_each(public._grade_comprado_canon(e -> 'grades')) g), 0)::integer AS q
             FROM jsonb_array_elements(v_mud) e LOOP
    IF v_fam = 'pa' THEN
      UPDATE public.produto_acabado_variantes SET qtd = r.q WHERE produto_acabado_id = v_prod AND ordem = r.vn AND qtd IS DISTINCT FROM r.q;
    ELSE
      UPDATE public.produto_importado_variantes SET qtd = r.q WHERE produto_importado_id = v_prod AND ordem = r.vn AND qtd IS DISTINCT FROM r.q;
    END IF;
  END LOOP;
  IF v_fam = 'pa' THEN
    SELECT coalesce(sum(pv.qtd), 0)::integer INTO v_qtd1 FROM public.produto_acabado_variantes pv WHERE pv.produto_acabado_id = v_prod;
  ELSE
    SELECT coalesce(sum(pv.qtd), 0)::integer INTO v_qtd1 FROM public.produto_importado_variantes pv WHERE pv.produto_importado_id = v_prod;
  END IF;
  -- UM so UPDATE do produto, sempre que alguma cor mudou (mesmo com o total igual, para o rev subir); o registro automatico dele fica calado so em volta, e o evento proprio abaixo leva o autor
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN v_tab ELSE v_sil || ',' || v_tab END, true);
  IF v_fam = 'pa' THEN
    UPDATE public.produtos_acabados SET qtd_total = v_qtd1, updated_at = now() WHERE id = v_prod;
    PERFORM set_config('app.audit_silencio', v_sil, true);
    PERFORM public._pa_recomputar_precos_modelo(v_prod);
  ELSE
    UPDATE public.produtos_importados SET qtd_total = v_qtd1, updated_at = now() WHERE id = v_prod;
    PERFORM set_config('app.audit_silencio', v_sil, true);
    PERFORM public._imp_recomputar_precos_modelo(v_prod);
  END IF;
  IF coalesce(_explosao, false) THEN
    PERFORM public._grade_comprado_explosao(_modelo_id);
  END IF;
  -- Auditoria: autor e hora pelo registro da casa; chaves 'Grade v<n> <tamanho>' (quantidade de grade nao e dado de custo) e a quantidade total
  v_diff := public._grade_comprado_diff(
    (SELECT coalesce(jsonb_object_agg(e.key, jsonb_build_object('g', e.value)), '{}'::jsonb) FROM jsonb_each(coalesce(_antes, '{}'::jsonb)) e),
    (SELECT coalesce(jsonb_object_agg(e.key, jsonb_build_object('g', e.value)), '{}'::jsonb) FROM jsonb_each(v_agora) e));
  IF v_qtd0 IS DISTINCT FROM v_qtd1 THEN
    v_diff := v_diff || jsonb_build_object('qtd_total', jsonb_build_object('de', v_qtd0, 'para', v_qtd1));
  END IF;
  -- nome das cores que mudaram, em texto; so cor e apelido da MESMA loja do produto
  SELECT string_agg('v' || d.vn || coalesce(' ' || n.nome, ''), '; ' ORDER BY d.vn) INTO v_cores
    FROM (SELECT DISTINCT (substring(k from '^Grade v([0-9]+) '))::integer AS vn FROM jsonb_object_keys(v_diff) k WHERE k ~ '^Grade v[0-9]+ ') d
    LEFT JOIN LATERAL (
      SELECT nullif(concat_ws('/', c.nome, ap.nome), '') AS nome
        FROM (SELECT pv.cor_id, pv.cor_apelido_id FROM public.produto_acabado_variantes pv WHERE v_fam = 'pa' AND pv.produto_acabado_id = v_prod AND pv.ordem = d.vn
              UNION ALL
              SELECT pv.cor_id, pv.cor_apelido_id FROM public.produto_importado_variantes pv WHERE v_fam = 'pi' AND pv.produto_importado_id = v_prod AND pv.ordem = d.vn) q
        LEFT JOIN public.cores c ON c.id = q.cor_id AND c.tenant_id = v_tenant
        LEFT JOIN public.cores_apelido ap ON ap.id = q.cor_apelido_id AND ap.tenant_id = v_tenant) n ON true;
  IF v_cores IS NOT NULL THEN
    v_diff := v_diff || jsonb_build_object('Cores', jsonb_build_object('para', v_cores));
  END IF;
  PERFORM public._audit_acao('editou', CASE WHEN v_fam = 'pa' THEN 'Produto Acabado' ELSE 'Produto Importado' END, v_tab, v_prod, v_tenant,
                             coalesce(nullif(btrim(_motivo), ''), 'Grade espelhada do card'), v_diff);
  RETURN jsonb_build_object('mudou', true);
END
$function$
