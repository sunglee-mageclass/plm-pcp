CREATE OR REPLACE FUNCTION public._salvar_oc_importado_itens_core(_id uuid, _dados jsonb, _itens jsonb, _etapas jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_oc_id uuid;
  v_rev int;
  v_oc_status text;
  it jsonb;
  v_item_id uuid;
  v_ids_mantidos uuid[] := ARRAY[]::uuid[];
  v_ordem int := 0;
  v_prod_id uuid;
  v_montado jsonb;
  v_mot text[];
  v_empresa uuid;
  v_atual record;
  v_bruto numeric; v_vtd numeric; v_vur numeric;
  v_qtd int; v_vu numeric; v_dp numeric; v_peso numeric; v_tr numeric;
  v_soma_pedida numeric; v_tem_neg boolean;
  v_sig text;
  v_etapas jsonb; rec jsonb; v_soma_merc numeric; v_soma_frete numeric;
  v_resp uuid;
  v_e2_prods uuid[];    -- [e2 grade] produtos do pedido (itens gravados + payload) desta loja
  v_e2_cards uuid[];    -- [e2 grade] cards desses produtos
  v_e2_cards2 uuid[];   -- [e2 grade] os mesmos, lidos de novo depois da trava
  v_e2_num text;        -- [e2 grade] numero da OC (motivo da Auditoria)
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant' USING ERRCODE = '42501';
  END IF;

  IF _id IS NULL THEN
    -- OC avulsa nova: numero pelo helper; cabecalho em branco (produtos vem nos itens; moeda/cotacoes vem em _dados).
    v_empresa := nullif(_dados->>'empresa_id','')::uuid;
    v_sig := public._oc_lote_sigla(v_empresa, '[]'::jsonb);
    INSERT INTO public.ocs_importado (
      tenant_id, numero, nome_produto, empresa_id, representante_id, data_pedido, data_prevista, data_nota_entrada,
      anexo_pedido_url, moeda_compra, moeda_intermediaria, cotacao_ref, cotacao_final,
      qtd_total, valor_bruto, valor_total_desconto, valor_unitario_real, custo_unitario_landed_real
    ) VALUES (
      v_tenant, coalesce(nullif(btrim(_dados->>'numero'),''), public._oc_numero_proximo('ocs_importado', v_tenant, v_sig)), NULL, v_empresa, nullif(_dados->>'representante_id','')::uuid,
      coalesce(nullif(_dados->>'data_pedido','')::date, current_date), nullif(_dados->>'data_prevista','')::date,
      nullif(_dados->>'data_nota_entrada','')::date, _dados->>'anexo_pedido_url',
      coalesce(nullif(_dados->>'moeda_compra',''), 'RMB'), nullif(_dados->>'moeda_intermediaria',''),
      coalesce(nullif(_dados->>'cotacao_ref','')::numeric, 0), coalesce(nullif(_dados->>'cotacao_final','')::numeric, 0),
      0, 0, 0, 0, 0
    ) RETURNING id INTO v_oc_id;
  ELSE
    SELECT rev, status INTO v_rev, v_oc_status FROM public.ocs_importado WHERE id = _id AND tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002'; END IF;
    IF _rev_base IS NOT NULL AND v_rev IS DISTINCT FROM _rev_base THEN
      RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
    END IF;
    v_oc_id := _id;
    UPDATE public.ocs_importado SET
      numero = coalesce(nullif(btrim(_dados->>'numero'),''), numero),
      empresa_id = nullif(_dados->>'empresa_id','')::uuid,
      representante_id = nullif(_dados->>'representante_id','')::uuid,
      data_pedido = coalesce(nullif(_dados->>'data_pedido','')::date, data_pedido),
      data_prevista = nullif(_dados->>'data_prevista','')::date,
      anexo_pedido_url = _dados->>'anexo_pedido_url',
      -- moeda/cotacoes sao do cabecalho (OC inteira): so sobrescreve quando a chave vem em _dados (chave ausente = mantem).
      moeda_compra = CASE WHEN _dados ? 'moeda_compra' THEN coalesce(nullif(_dados->>'moeda_compra',''), moeda_compra) ELSE moeda_compra END,
      moeda_intermediaria = CASE WHEN _dados ? 'moeda_intermediaria' THEN nullif(_dados->>'moeda_intermediaria','') ELSE moeda_intermediaria END,
      cotacao_ref = CASE WHEN _dados ? 'cotacao_ref' THEN coalesce(nullif(_dados->>'cotacao_ref','')::numeric, 0) ELSE cotacao_ref END,
      cotacao_final = CASE WHEN _dados ? 'cotacao_final' THEN coalesce(nullif(_dados->>'cotacao_final','')::numeric, 0) ELSE cotacao_final END,
      data_nota_entrada = CASE WHEN _dados ? 'data_nota_entrada' THEN nullif(_dados->>'data_nota_entrada','')::date ELSE data_nota_entrada END,
      updated_at = now()
    WHERE id = v_oc_id;
  END IF;

  SELECT empresa_id, numero INTO v_empresa, v_e2_num FROM public.ocs_importado WHERE id = v_oc_id;
  -- [e2 grade] ordem unica de travas (card, CAD, card, produto) ANTES de qualquer produto do pedido (o gatilho do item trava o produto a cada item e o espelho trava o card): os produtos dos itens gravados e do payload que sao DESTA loja
  -- (os de fora seguem como antes: a trava de loja do item recusa). Depois da trava le o vinculo de novo: se algum produto trocou de card no meio, outra pessoa mexeu.
  -- T4-m1 (dados forjados, falha FECHADA antes de gravar item ou grade): cor/apelido que nao e identificador (uuid) em texto canonico e quantidade pedida acima do inteiro; so olha lista/objeto bem formados (nada de 22023 aqui)
  IF jsonb_typeof(_itens) = 'array' AND EXISTS (
       SELECT 1 FROM jsonb_array_elements(_itens) x
        WHERE jsonb_typeof(x) = 'object'
          AND (EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(x -> 'variantes') = 'array' THEN x -> 'variantes' ELSE '[]'::jsonb END) e
                        WHERE jsonb_typeof(e) = 'object'
                          AND (nullif(e ->> 'cor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                               OR nullif(e ->> 'cor_apelido_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
               OR (SELECT coalesce(sum(CASE WHEN jsonb_typeof(t.value) = 'object' AND (t.value ->> 'pedida') ~ '^[0-9]+([.][0-9]+)?$' THEN (t.value ->> 'pedida')::numeric ELSE 0 END), 0)
                     FROM jsonb_each(CASE WHEN jsonb_typeof(x -> 'grade_detalhe') = 'object' THEN x -> 'grade_detalhe' ELSE '{}'::jsonb END) o
                          CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(o.value) = 'object' THEN o.value ELSE '{}'::jsonb END) t) > 2147483647)) THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cor do pedido invalida ou quantidade pedida acima do limite' USING ERRCODE = 'P0001';
  END IF;
  v_e2_prods := ARRAY(SELECT DISTINCT x.p FROM (SELECT i.produto_importado_id AS p FROM public.ocs_importado_itens i WHERE i.oc_id = v_oc_id
                                                   UNION
                                                   SELECT nullif(e ->> 'produto_importado_id', '')::uuid FROM jsonb_array_elements(coalesce(_itens, '[]'::jsonb)) e) x
                        JOIN public.produtos_importados pr ON pr.id = x.p AND pr.tenant_id = v_tenant WHERE x.p IS NOT NULL ORDER BY x.p);
  v_e2_cards := ARRAY(SELECT DISTINCT pr.modelo_id FROM public.produtos_importados pr WHERE pr.id = ANY (v_e2_prods) AND pr.modelo_id IS NOT NULL ORDER BY 1);
  PERFORM public._grade_comprado_travar(v_e2_cards, 'pi', v_e2_prods);
  v_e2_cards2 := ARRAY(SELECT DISTINCT pr.modelo_id FROM public.produtos_importados pr WHERE pr.id = ANY (v_e2_prods) AND pr.modelo_id IS NOT NULL ORDER BY 1);
  IF v_e2_cards2 IS DISTINCT FROM v_e2_cards THEN
    RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
  END IF;

  -- Evita colisao do UNIQUE(oc_id, ordem) ao renumerar na ordem do payload (faixa alta antes do loop; igual PA).
  UPDATE public.ocs_importado_itens SET ordem = ordem + 1000000 WHERE oc_id = v_oc_id;

  -- diff por id: percorre os itens enviados (estado completo)
  FOR it IN SELECT jsonb_array_elements(coalesce(_itens, '[]'::jsonb)) LOOP
    v_ordem := v_ordem + 1;
    v_item_id := nullif(it->>'id','')::uuid;
    -- [#16] responsavel do recebimento: mesma loja (a FK so garante que o colaborador existe). Chave ausente = nada a conferir.
    v_resp := CASE WHEN it ? 'responsavel_recebimento_id' THEN nullif(it->>'responsavel_recebimento_id','')::uuid END;
    IF v_resp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.colaboradores WHERE id = v_resp AND tenant_id = v_tenant) THEN
      RAISE EXCEPTION 'responsavel_loja_diferente: o responsavel pelo recebimento e de outra loja' USING ERRCODE = 'P0001';
    END IF;

    IF v_item_id IS NOT NULL THEN
      SELECT status, valor_unitario_m1, desconto_pct, qtd_total, grade_detalhe, produto_importado_id, grade_proporcao, variantes
        INTO v_atual FROM public.ocs_importado_itens WHERE id = v_item_id AND oc_id = v_oc_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: item' USING ERRCODE = 'P0002'; END IF;

      v_prod_id := coalesce(nullif(it->>'produto_importado_id','')::uuid, v_atual.produto_importado_id);
      v_qtd := coalesce(nullif(it->>'qtd_total','')::int, 0);
      v_vu := coalesce(nullif(it->>'valor_unitario_m1','')::numeric, 0);
      v_dp := coalesce(nullif(it->>'desconto_pct','')::numeric, 0);
      v_peso := coalesce(nullif(it->>'peso_kg','')::numeric, 0);
      v_tr := coalesce(nullif(it->>'transporte_m2','')::numeric, 0);

      IF v_atual.status = 'recebido' THEN
        IF v_vu IS DISTINCT FROM v_atual.valor_unitario_m1 OR v_dp IS DISTINCT FROM v_atual.desconto_pct
           OR v_qtd IS DISTINCT FROM v_atual.qtd_total
           OR public._pa_grade_pedida_only(coalesce(it->'grade_detalhe','{}'::jsonb)) IS DISTINCT FROM public._pa_grade_pedida_only(v_atual.grade_detalhe) THEN
          raise exception 'Item recebido - desfaca o recebimento para alterar valores.' using errcode = 'P0001';
        END IF;
      END IF;

      SELECT coalesce(bool_or(coalesce(nullif(t.value->>'pedida','')::numeric,0) < 0
             or coalesce(nullif(t.value->>'recebida','')::numeric,0) < 0 or coalesce(nullif(t.value->>'defeito','')::numeric,0) < 0), false),
             coalesce(sum(coalesce(nullif(t.value->>'pedida','')::numeric,0)),0)
        INTO v_tem_neg, v_soma_pedida
        FROM jsonb_each(coalesce(it->'grade_detalhe','{}'::jsonb)) o CROSS JOIN LATERAL jsonb_each(o.value) t;
      IF v_tem_neg THEN raise exception 'As quantidades da grade nao podem ser negativas.' using errcode = 'P0001'; END IF;
      IF v_qtd > 0 AND v_soma_pedida <> v_qtd THEN
        raise exception 'A soma da grade pedida (%) difere da quantidade total (%)', v_soma_pedida, v_qtd using errcode = 'P0001';
      END IF;

      v_bruto := round(v_qtd * v_vu, 2);
      v_vtd := round(v_bruto * (1 - v_dp / 100.0), 2);
      v_vur := CASE WHEN v_qtd > 0 THEN round(v_vtd / v_qtd, 2) ELSE 0 END;

      UPDATE public.ocs_importado_itens SET
        ordem = v_ordem,
        produto_importado_id = v_prod_id,
        nome_produto = coalesce(nullif(it->>'nome_produto',''), nome_produto),
        grupo_id = nullif(it->>'grupo_id','')::uuid,
        categoria_id = nullif(it->>'categoria_id','')::uuid,
        subcategoria1_id = nullif(it->>'subcategoria1_id','')::uuid,
        subcategoria2_id = nullif(it->>'subcategoria2_id','')::uuid,
        ref_fornecedor = it->>'ref_fornecedor',
        composicao = it->>'composicao',
        grade_proporcao = coalesce(it->'grade_proporcao','{}'::jsonb),
        grade_detalhe = coalesce(it->'grade_detalhe','{}'::jsonb),
        variantes = coalesce(it->'variantes','[]'::jsonb),
        qtd_total = v_qtd, valor_unitario_m1 = v_vu, desconto_pct = v_dp, peso_kg = v_peso, transporte_m2 = v_tr,
        valor_bruto = v_bruto, valor_total_desconto = v_vtd, valor_unitario_real = v_vur,
        -- [#16] recebimento do produto grava no Salvar (chave AUSENTE = mantem; vazio/null = limpa). NAO muda status nem materializa CAD/CQ.
        data_entrega = CASE WHEN it ? 'data_entrega' THEN nullif(it->>'data_entrega','')::date ELSE data_entrega END,
        nota_fiscal = CASE WHEN it ? 'nota_fiscal' THEN nullif(it->>'nota_fiscal','') ELSE nota_fiscal END,
        anexo_nf_url = CASE WHEN it ? 'anexo_nf_url' THEN nullif(it->>'anexo_nf_url','') ELSE anexo_nf_url END,
        responsavel_recebimento_id = CASE WHEN it ? 'responsavel_recebimento_id' THEN v_resp ELSE responsavel_recebimento_id END,
        devolucao = CASE WHEN it ? 'devolucao' THEN nullif(it->>'devolucao','') ELSE devolucao END,
        revisao = CASE WHEN it ? 'revisao' THEN nullif(it->>'revisao','') ELSE revisao END,
        updated_at = now()
      WHERE id = v_item_id AND oc_id = v_oc_id;
      v_ids_mantidos := v_ids_mantidos || v_item_id;
      -- [e2 grade] item TOCADO (pedida, total, proporcao, cores ou produto diferentes do gravado; formato e celula zerada nao contam) com produto: a grade do pedido vai para o produto e para o card
      -- (recebido, custo fechado e item sem cores nao gravam; devolve o motivo). Item nao tocado nao e processado (divergencia antiga fica para o acerto da ida).
      IF v_prod_id IS NOT NULL AND (v_prod_id IS DISTINCT FROM v_atual.produto_importado_id
           OR public._grade_comprado_item_foto(it->'grade_proporcao', it->'grade_detalhe', it->'variantes', v_qtd)
              IS DISTINCT FROM public._grade_comprado_item_foto(v_atual.grade_proporcao, v_atual.grade_detalhe, v_atual.variantes, v_atual.qtd_total)) THEN
        PERFORM public._grade_comprado_oc_para_produto('pi', v_item_id, 'Grade espelhada da OC ' || coalesce(v_e2_num, ''));
      END IF;

    ELSIF coalesce((it->>'do_produto')::boolean, false) AND nullif(it->>'produto_importado_id','') IS NOT NULL THEN
      v_prod_id := (it->>'produto_importado_id')::uuid;
      SELECT status INTO v_oc_status FROM public.ocs_importado WHERE id = v_oc_id;
      IF v_oc_status = 'recebido' THEN
        RAISE EXCEPTION 'oc_recebida_nao_adiciona: OC recebida nao aceita produtos novos' USING ERRCODE = 'P0001';
      END IF;
      PERFORM 1 FROM public.produtos_importados WHERE id = v_prod_id AND tenant_id = v_tenant FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002'; END IF;
      IF v_empresa IS DISTINCT FROM (SELECT empresa_id FROM public.produtos_importados WHERE id = v_prod_id) THEN
        RAISE EXCEPTION 'fornecedor_diferente: o produto e de outro fornecedor' USING ERRCODE = 'P0001';
      END IF;
      IF coalesce((SELECT moeda_compra FROM public.produtos_importados WHERE id = v_prod_id),'RMB')
           IS DISTINCT FROM (SELECT coalesce(moeda_compra,'RMB') FROM public.ocs_importado WHERE id = v_oc_id)
         OR nullif((SELECT moeda_intermediaria FROM public.produtos_importados WHERE id = v_prod_id),'')
           IS DISTINCT FROM (SELECT nullif(moeda_intermediaria,'') FROM public.ocs_importado WHERE id = v_oc_id) THEN
        RAISE EXCEPTION 'moeda_diferente: o produto tem moeda diferente da OC' USING ERRCODE = 'P0001';
      END IF;
      v_mot := public._oc_produto_motivos('pi', v_prod_id);
      IF array_length(v_mot, 1) IS NOT NULL THEN
        RAISE EXCEPTION 'pedido_recusado: %: %', (SELECT nome FROM public.produtos_importados WHERE id = v_prod_id),
          array_to_string(v_mot, ', ') USING ERRCODE = 'P0001';
      END IF;
      v_montado := public._oci_item_de_produto(v_tenant, v_prod_id);
      INSERT INTO public.ocs_importado_itens (
        tenant_id, oc_id, ordem, produto_importado_id, nome_produto, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        ref_fornecedor, composicao, grade_proporcao, grade_detalhe, variantes, qtd_total, valor_unitario_m1, peso_kg, transporte_m2,
        desconto_pct, valor_bruto, valor_total_desconto, valor_unitario_real, custo_unitario_landed_real,
        data_entrega, nota_fiscal, anexo_nf_url, responsavel_recebimento_id, devolucao, revisao)
      VALUES (
        v_tenant, v_oc_id, v_ordem, v_prod_id, v_montado->>'nome_produto', nullif(v_montado->>'grupo_id','')::uuid, nullif(v_montado->>'categoria_id','')::uuid,
        nullif(v_montado->>'subcategoria1_id','')::uuid, nullif(v_montado->>'subcategoria2_id','')::uuid,
        v_montado->>'ref_fornecedor', v_montado->>'composicao', coalesce(v_montado->'grade_proporcao','{}'::jsonb),
        coalesce(v_montado->'grade_detalhe','{}'::jsonb), coalesce(v_montado->'variantes','[]'::jsonb),
        coalesce((v_montado->>'qtd_total')::int, 0), coalesce((v_montado->>'valor_unitario_m1')::numeric, 0),
        coalesce((v_montado->>'peso_kg')::numeric, 0), coalesce((v_montado->>'transporte_m2')::numeric, 0),
        coalesce((v_montado->>'desconto_pct')::numeric, 0), coalesce((v_montado->>'valor_bruto')::numeric, 0),
        coalesce((v_montado->>'valor_total_desconto')::numeric, 0), coalesce((v_montado->>'valor_unitario_real')::numeric, 0), 0,
        nullif(it->>'data_entrega','')::date, nullif(it->>'nota_fiscal',''), nullif(it->>'anexo_nf_url',''), v_resp, nullif(it->>'devolucao',''), nullif(it->>'revisao',''))
      RETURNING id INTO v_item_id;
      v_ids_mantidos := v_ids_mantidos || v_item_id;

    ELSE
      -- item avulso digitado (sem id, sem do_produto)
      v_qtd := coalesce(nullif(it->>'qtd_total','')::int, 0);
      v_vu := coalesce(nullif(it->>'valor_unitario_m1','')::numeric, 0);
      v_dp := coalesce(nullif(it->>'desconto_pct','')::numeric, 0);
      v_peso := coalesce(nullif(it->>'peso_kg','')::numeric, 0);
      v_tr := coalesce(nullif(it->>'transporte_m2','')::numeric, 0);
      -- [P-382 #3] mesma validacao do item existente (grade negativa / soma pedida <> qtd) tambem no avulso novo
      SELECT coalesce(bool_or(coalesce(nullif(t.value->>'pedida','')::numeric,0) < 0
             or coalesce(nullif(t.value->>'recebida','')::numeric,0) < 0 or coalesce(nullif(t.value->>'defeito','')::numeric,0) < 0), false),
             coalesce(sum(coalesce(nullif(t.value->>'pedida','')::numeric,0)),0)
        INTO v_tem_neg, v_soma_pedida
        FROM jsonb_each(coalesce(it->'grade_detalhe','{}'::jsonb)) o CROSS JOIN LATERAL jsonb_each(o.value) t;
      IF v_tem_neg THEN raise exception 'As quantidades da grade nao podem ser negativas.' using errcode = 'P0001'; END IF;
      IF v_qtd > 0 AND v_soma_pedida <> v_qtd THEN
        raise exception 'A soma da grade pedida (%) difere da quantidade total (%)', v_soma_pedida, v_qtd using errcode = 'P0001';
      END IF;
      v_bruto := round(v_qtd * v_vu, 2); v_vtd := round(v_bruto * (1 - v_dp / 100.0), 2);
      v_vur := CASE WHEN v_qtd > 0 THEN round(v_vtd / v_qtd, 2) ELSE 0 END;
      INSERT INTO public.ocs_importado_itens (
        tenant_id, oc_id, ordem, produto_importado_id, nome_produto, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        ref_fornecedor, composicao, grade_proporcao, grade_detalhe, variantes, qtd_total, valor_unitario_m1, peso_kg, transporte_m2,
        desconto_pct, valor_bruto, valor_total_desconto, valor_unitario_real, custo_unitario_landed_real,
        data_entrega, nota_fiscal, anexo_nf_url, responsavel_recebimento_id, devolucao, revisao)
      VALUES (
        v_tenant, v_oc_id, v_ordem, nullif(it->>'produto_importado_id','')::uuid, coalesce(nullif(it->>'nome_produto',''), ''),
        nullif(it->>'grupo_id','')::uuid, nullif(it->>'categoria_id','')::uuid, nullif(it->>'subcategoria1_id','')::uuid,
        nullif(it->>'subcategoria2_id','')::uuid, it->>'ref_fornecedor', it->>'composicao', coalesce(it->'grade_proporcao','{}'::jsonb),
        coalesce(it->'grade_detalhe','{}'::jsonb), coalesce(it->'variantes','[]'::jsonb), v_qtd, v_vu, v_peso, v_tr, v_dp, v_bruto, v_vtd, v_vur, 0,
        nullif(it->>'data_entrega','')::date, nullif(it->>'nota_fiscal',''), nullif(it->>'anexo_nf_url',''), v_resp, nullif(it->>'devolucao',''), nullif(it->>'revisao',''))
      RETURNING id INTO v_item_id;
      v_ids_mantidos := v_ids_mantidos || v_item_id;
      -- [e2 grade] item novo digitado COM produto conta como tocado (o item nascido de "Adicionar produto" nasce igual ao produto: nao chama)
      IF nullif(it->>'produto_importado_id', '') IS NOT NULL THEN
        PERFORM public._grade_comprado_oc_para_produto('pi', v_item_id, 'Grade espelhada da OC ' || coalesce(v_e2_num, ''));
      END IF;
    END IF;
  END LOOP;

  -- itens AUSENTES = tirar. Item recebido nao sai; lista final vazia com itens no servidor recusa.
  IF EXISTS (SELECT 1 FROM public.ocs_importado_itens WHERE oc_id = v_oc_id AND status = 'recebido'
             AND NOT (id = ANY(v_ids_mantidos))) THEN
    RAISE EXCEPTION 'item_recebido_nao_sai: ha produto recebido que nao pode ser tirado' USING ERRCODE = 'P0001';
  END IF;
  IF array_length(v_ids_mantidos, 1) IS NULL AND EXISTS (SELECT 1 FROM public.ocs_importado_itens WHERE oc_id = v_oc_id) THEN
    RAISE EXCEPTION 'oc_sem_produtos: exclua a OC' USING ERRCODE = 'P0001';
  END IF;
  DELETE FROM public.ocs_importado_itens WHERE oc_id = v_oc_id AND NOT (id = ANY(v_ids_mantidos));

  -- Etapas: estado completo (delete+reinsere), como _salvar_oc_importado_core. Σ%=100 por base (quando ha etapa daquela base);
  -- etapa de mercadoria com % > 0 e cotacao <= 0 recusa (so quando ha valor de compra = ha item com valor_unitario_m1 > 0).
  IF _etapas IS NOT NULL THEN
    v_etapas := coalesce(_etapas, '[]'::jsonb);
    SELECT coalesce(sum((e->>'percentual')::numeric),0) INTO v_soma_merc
      FROM jsonb_array_elements(v_etapas) e WHERE e->>'base' = 'mercadoria';
    SELECT coalesce(sum((e->>'percentual')::numeric),0) INTO v_soma_frete
      FROM jsonb_array_elements(v_etapas) e WHERE e->>'base' = 'frete';
    IF exists(select 1 from jsonb_array_elements(v_etapas) e where e->>'base'='mercadoria') AND round(v_soma_merc,2) <> 100 THEN
      RAISE EXCEPTION 'A soma das etapas de mercadoria (%) precisa fechar 100%%.', round(v_soma_merc,2) USING ERRCODE = 'P0001';
    END IF;
    IF exists(select 1 from jsonb_array_elements(v_etapas) e where e->>'base'='frete') AND round(v_soma_frete,2) <> 100 THEN
      RAISE EXCEPTION 'A soma das etapas de frete (%) precisa fechar 100%%.', round(v_soma_frete,2) USING ERRCODE = 'P0001';
    END IF;
    IF exists(select 1 from public.ocs_importado_itens where oc_id = v_oc_id and coalesce(valor_unitario_m1,0) > 0)
       AND exists(select 1 from jsonb_array_elements(v_etapas) e
                  where coalesce(nullif(e->>'base',''),'mercadoria') = 'mercadoria'
                    and coalesce(nullif(e->>'percentual','')::numeric, 0) > 0
                    and coalesce(nullif(e->>'cotacao','')::numeric, 0) <= 0) THEN
      RAISE EXCEPTION 'Informe a cotacao da etapa de mercadoria (percentual maior que zero e cotacao zerada).' USING ERRCODE = 'P0001';
    END IF;
    DELETE FROM public.ocs_importado_etapas WHERE oc_importado_id = v_oc_id;
    FOR rec IN SELECT * FROM jsonb_array_elements(v_etapas) LOOP
      INSERT INTO public.ocs_importado_etapas (tenant_id, oc_importado_id, ordem, rotulo, base, percentual, data_vencimento, cotacao)
      VALUES (v_tenant, v_oc_id, coalesce((rec->>'ordem')::int,0), nullif(rec->>'rotulo',''),
        coalesce(nullif(rec->>'base',''),'mercadoria'), coalesce((rec->>'percentual')::numeric,0),
        nullif(rec->>'data_vencimento','')::date, coalesce((rec->>'cotacao')::numeric,0));
    END LOOP;
  END IF;

  -- cambio/landed por item + UPDATE unico do cabecalho + parcelas EXPLICITAS (idempotente; o gatilho nao escuta estas colunas).
  PERFORM public._imp_recalcular_landed_real_oc(v_oc_id);
  PERFORM public._oci_aplicar_derivados(v_oc_id);
  PERFORM public._gerar_parcelas_importado(v_oc_id);

  RETURN v_oc_id;
END $function$
