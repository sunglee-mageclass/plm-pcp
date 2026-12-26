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
  v_e2_r jsonb;         -- [e2 grade] T4-c5: retorno do espelho da OC, o que vai em grade_oc, e o codigo da recusa que virou aviso
  v_e2_grade jsonb;
  v_e2_st text;
  v_e2_msg text;
  v_e2_cod text;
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
  -- [e2 grade] o custo ESTAVA fechado e agora abre: a grade do pedido (OC) manda no produto e no card (E-d3), inclusive com o item recebido (a grade real nunca e tocada); sem OC fica como sempre.
  -- T4-c5: reabrir o custo NUNCA falha por causa da grade da OC. Card LACRADO (lido sob trava, mesmo criterio dos gatilhos): pula (pulou = lacrado; o gatilho adiado do lacre so rodaria no COMMIT, por isso o pulo e previo).
  -- Outra recusa do espelho: o espelho roda num sub-bloco que desfaz so ele; o custo reabre e o retorno traz grade_oc = {aplicou false, motivo <codigo>} + 1 aviso na Auditoria com o autor.
  -- So viram aviso as recusas de NEGOCIO da grade (lista fechada abaixo, SQLSTATE + codigo antes do ':'); conflito de versao (P0409), deadlock (40P01), tempo de trava, falta de posse/permissao (42501 grade_comprado_sem_posse) e qualquer outro erro SOBEM.
  IF m.custo_fechado_em IS NOT NULL AND v_e2_item IS NOT NULL THEN
    IF coalesce((v_e2_dono2 ->> 'lacrado')::boolean, false) THEN
      v_e2_grade := jsonb_build_object('aplicou', false, 'pulou', 'lacrado');
    ELSE
      BEGIN
        v_e2_r := public._grade_comprado_oc_para_produto(v_e2_fam, v_e2_item, 'Grade espelhada da OC ' || coalesce(v_e2_num, '') || ' (custo reaberto)', true);
        v_e2_grade := jsonb_build_object('aplicou', coalesce((v_e2_r ->> 'aplicou')::boolean, false), 'pulou', v_e2_r -> 'pulou');
      EXCEPTION WHEN SQLSTATE 'P0001' OR SQLSTATE '42501' THEN
        GET STACKED DIAGNOSTICS v_e2_st = RETURNED_SQLSTATE, v_e2_msg = MESSAGE_TEXT;
        v_e2_cod := btrim(split_part(v_e2_msg, ':', 1));
        IF NOT ((v_e2_st = 'P0001' AND v_e2_cod = ANY (ARRAY['grade_fora_proporcao', 'grade_grupo_diferente', 'grade_linhas_invalidas', 'grade_linha_invalida', 'grade_cor_sem_variante', 'grade_total_invalido',
                                                              'grade_nao_fecha', 'grade_pc_so_interno', 'grade_incoerente_invalido', 'sobra_nao_confirmada', 'loja_diferente']))
             OR (v_e2_st = '42501' AND v_e2_cod = ANY (ARRAY['integracao_travado', 'lacrado_grade_travada']))) THEN
          RAISE;
        END IF;
        v_e2_grade := jsonb_build_object('aplicou', false, 'motivo', v_e2_cod);
      END;
      IF v_e2_grade ? 'motivo' THEN
        -- o aviso fica FORA do sub-bloco (o desfazer nao o leva): autor e hora pelo registro da casa; a chave nao tem palavra de dinheiro e o valor e so o codigo (visivel a quem nao ve custo)
        PERFORM public._audit_acao('editou', CASE WHEN v_e2_fam = 'pa' THEN 'Produto Acabado' ELSE 'Produto Importado' END,
                                   CASE WHEN v_e2_fam = 'pa' THEN 'produtos_acabados' ELSE 'produtos_importados' END, v_e2_prod, v_tenant,
                                   'Grade da OC ' || coalesce(v_e2_num, '') || ' nao aplicada ao reabrir o custo',
                                   jsonb_build_object('Aviso grade da OC', jsonb_build_object('para', v_e2_cod)));
      END IF;
    END IF;
  END IF;
  RETURN CASE WHEN v_e2_grade IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('grade_oc', v_e2_grade) END || (SELECT jsonb_build_object(
            'custo', jsonb_build_object('em', custo_fechado_em, 'por_nome', custo_fechado_por_nome),
            'preco_varejo', jsonb_build_object('em', preco_varejo_fechado_em, 'por_nome', preco_varejo_fechado_por_nome),
            'preco_atacado', jsonb_build_object('em', preco_atacado_fechado_em, 'por_nome', preco_atacado_fechado_por_nome))
            FROM public.modelos WHERE id = m.id);
END;
$function$
