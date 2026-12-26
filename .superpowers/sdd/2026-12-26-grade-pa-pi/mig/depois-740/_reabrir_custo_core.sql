CREATE OR REPLACE FUNCTION public._reabrir_custo_core(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
  v_e2_fam text;        -- [e2 grade] familia e produto do card, o pedido e o item que manda na grade
  v_e2_prod uuid;
  v_e2_fam2 text;
  v_e2_prod2 uuid;
  v_e2_oc uuid;
  v_e2_item uuid;
  v_e2_num text;
  v_e2_dono jsonb;
  v_e2_dono2 jsonb;
BEGIN
  -- [e2 grade] card COMPRADO (revenda/importado) DA LOJA cujo produto tem item de OC: ordem unica de travas (cabecalho da OC, card, CAD, card, produto) ANTES do FOR UPDATE do card; o item e lido de novo depois da trava
  -- (mudou = outra pessoa mexeu). Card interno, sem produto ou sem OC: nada disto roda e o texto de hoje vale.
  IF EXISTS (SELECT 1 FROM public.modelos x WHERE x.id = _modelo_id AND x.tenant_id = v_tenant AND x.origem IN ('revenda', 'importado')) THEN
    SELECT f.familia, f.produto_id INTO v_e2_fam, v_e2_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
    IF v_e2_prod IS NOT NULL THEN
      v_e2_dono := public._grade_comprado_dono(v_e2_fam, v_e2_prod);
      v_e2_item := nullif(v_e2_dono ->> 'item_id', '')::uuid;
      v_e2_oc := nullif(v_e2_dono ->> 'oc_id', '')::uuid;
      IF v_e2_item IS NOT NULL THEN
        IF v_e2_fam = 'pa' THEN
          PERFORM 1 FROM public.ocs_p_acabado o WHERE o.id = v_e2_oc AND o.tenant_id = v_tenant FOR UPDATE;
        ELSE
          PERFORM 1 FROM public.ocs_importado o WHERE o.id = v_e2_oc AND o.tenant_id = v_tenant FOR UPDATE;
        END IF;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002';
        END IF;
        PERFORM public._grade_comprado_travar_card(_modelo_id);
        SELECT f.familia, f.produto_id INTO v_e2_fam2, v_e2_prod2 FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
        v_e2_dono2 := CASE WHEN v_e2_prod2 IS NOT NULL THEN public._grade_comprado_dono(v_e2_fam2, v_e2_prod2) END;
        IF (v_e2_fam2, v_e2_prod2) IS DISTINCT FROM (v_e2_fam, v_e2_prod) OR nullif(v_e2_dono2 ->> 'item_id', '')::uuid IS DISTINCT FROM v_e2_item THEN
          RAISE EXCEPTION 'conflito_versao: oc' USING ERRCODE = 'P0409';
        END IF;
        v_e2_num := v_e2_dono2 ->> 'oc_numero';
      END IF;
    END IF;
  END IF;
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
  -- [e2 grade] o custo ESTAVA fechado e agora abre: a grade do pedido (OC) manda no produto e no card (E-d3), inclusive com o item recebido (a grade real nunca e tocada); sem OC fica como sempre
  IF m.custo_fechado_em IS NOT NULL AND v_e2_item IS NOT NULL THEN
    PERFORM public._grade_comprado_oc_para_produto(v_e2_fam, v_e2_item, 'Grade espelhada da OC ' || coalesce(v_e2_num, '') || ' (custo reaberto)', true);
  END IF;
  RETURN (SELECT jsonb_build_object(
            'custo', jsonb_build_object('em', custo_fechado_em, 'por_nome', custo_fechado_por_nome),
            'preco_varejo', jsonb_build_object('em', preco_varejo_fechado_em, 'por_nome', preco_varejo_fechado_por_nome),
            'preco_atacado', jsonb_build_object('em', preco_atacado_fechado_em, 'por_nome', preco_atacado_fechado_por_nome))
            FROM public.modelos WHERE id = m.id);
END;
$function$
