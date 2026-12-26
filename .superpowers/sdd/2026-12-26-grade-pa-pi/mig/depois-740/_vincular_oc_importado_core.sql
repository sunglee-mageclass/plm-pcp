CREATE OR REPLACE FUNCTION public._vincular_oc_importado_core(_oc_id uuid, _produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid; v_ok boolean;
  v_e2_modelo uuid;     -- [e2 grade] card do produto, lido antes da trava
  v_e2_modelo2 uuid;    -- [e2 grade] o mesmo, lido de novo depois da trava
  v_e2_achou boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant' USING ERRCODE = '42501';
  END IF;

  -- trava: cabecalho -> produto (ordem unica). O produto agora e um ITEM (ocs_importado_itens).
  -- [e2 grade] ordem unica de travas (OC, card, CAD, card, produto): o card do produto e lido SEM trava, o cabecalho da OC e travado, card e produto pela ordem unica e o vinculo e lido de novo (mudou = outra pessoa mexeu).
  -- Produto de outra loja ou inexistente segue pela recusa de hoje (nao_encontrado: produto). Desvincular (produto nulo) nao trava nada a mais.
  IF _produto_id IS NOT NULL THEN
    SELECT p.modelo_id INTO v_e2_modelo FROM public.produtos_importados p WHERE p.id = _produto_id AND p.tenant_id = v_tenant;
    v_e2_achou := FOUND;
  END IF;
  PERFORM 1 FROM public.ocs_importado WHERE id = _oc_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002'; END IF;
  IF v_e2_achou THEN
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_modelo], 'pi', ARRAY[_produto_id]);
    SELECT p.modelo_id INTO v_e2_modelo2 FROM public.produtos_importados p WHERE p.id = _produto_id AND p.tenant_id = v_tenant;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_modelo2 IS DISTINCT FROM v_e2_modelo THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
  END IF;

  IF _produto_id IS NULL THEN
    -- (c) DESVINCULAR: OC de 1 item -> item.produto = NULL (legado). 2+ itens -> recusa.
    DECLARE v_n int; v_item uuid;
    BEGIN
      SELECT count(*) INTO v_n FROM public.ocs_importado_itens WHERE oc_id = _oc_id;
      IF v_n >= 2 THEN
        RAISE EXCEPTION 'oc_varios_produtos: abra a OC para tirar o produto' USING ERRCODE = 'P0001';
      END IF;
      SELECT id INTO v_item FROM public.ocs_importado_itens WHERE oc_id = _oc_id LIMIT 1;
      IF v_item IS NOT NULL THEN
        UPDATE public.ocs_importado_itens SET produto_importado_id = NULL, updated_at = now() WHERE id = v_item;
      END IF;
    END;
    RETURN;
  END IF;

  SELECT exists(SELECT 1 FROM public.produtos_importados WHERE id = _produto_id AND tenant_id = v_tenant FOR UPDATE) INTO v_ok;
  IF NOT v_ok THEN RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002'; END IF;

  DECLARE
    v_oc record; v_n int; v_item uuid; v_vu numeric; v_dp numeric; v_peso numeric; v_tr numeric; v_item_jsonb jsonb;
  BEGIN
    SELECT empresa_id, status, numero, coalesce(moeda_compra,'RMB') AS moeda_compra, nullif(moeda_intermediaria,'') AS moeda_inter
      INTO v_oc FROM public.ocs_importado WHERE id = _oc_id;
    SELECT count(*) INTO v_n FROM public.ocs_importado_itens WHERE oc_id = _oc_id;

    IF v_n = 1 THEN
      SELECT id INTO v_item FROM public.ocs_importado_itens WHERE oc_id = _oc_id AND produto_importado_id IS NULL LIMIT 1;
    END IF;

    IF v_item IS NOT NULL THEN
      -- (a) VINCULAR item avulso legado: o unico item (sem produto) recebe o produto; o produto herda valor/peso/transporte/desconto do item.
      SELECT valor_unitario_m1, desconto_pct, peso_kg, transporte_m2 INTO v_vu, v_dp, v_peso, v_tr
        FROM public.ocs_importado_itens WHERE id = v_item;
      UPDATE public.ocs_importado_itens SET produto_importado_id = _produto_id, updated_at = now() WHERE id = v_item;
      UPDATE public.produtos_importados SET valor_unitario_m1 = coalesce(v_vu,0), desconto_pct = coalesce(v_dp,0),
        peso_kg = coalesce(v_peso,0), transporte_m2 = coalesce(v_tr,0), updated_at = now()
        WHERE id = _produto_id AND tenant_id = v_tenant;
      -- [e2 grade] vincular avulso: a grade do pedido (item) vai para o produto e para o card; fora da proporcao recusa o vinculo; custo fechado, recebido ou item sem cores vinculam sem aplicar
      PERFORM public._grade_comprado_oc_para_produto('pi', v_item, 'Grade espelhada da OC ' || coalesce(v_oc.numero, ''));
    ELSE
      -- (b) ADICIONAR o produto como item NOVO. OC encomendada + mesmo fornecedor + MESMA MOEDA + passa pelos motivos.
      IF v_oc.status = 'recebido' THEN
        RAISE EXCEPTION 'oc_recebida_nao_adiciona: OC recebida nao aceita produtos novos' USING ERRCODE = 'P0001';
      END IF;
      IF v_oc.empresa_id IS DISTINCT FROM (SELECT empresa_id FROM public.produtos_importados WHERE id = _produto_id) THEN
        RAISE EXCEPTION 'fornecedor_diferente: o produto e de outro fornecedor' USING ERRCODE = 'P0001';
      END IF;
      IF v_oc.moeda_compra IS DISTINCT FROM coalesce((SELECT moeda_compra FROM public.produtos_importados WHERE id = _produto_id),'RMB')
         OR v_oc.moeda_inter IS DISTINCT FROM nullif((SELECT moeda_intermediaria FROM public.produtos_importados WHERE id = _produto_id),'') THEN
        RAISE EXCEPTION 'moeda_diferente: o produto tem moeda diferente da OC' USING ERRCODE = 'P0001';
      END IF;
      DECLARE v_mot text[]; BEGIN
        v_mot := public._oc_produto_motivos('pi', _produto_id);
        IF array_length(v_mot, 1) IS NOT NULL THEN
          RAISE EXCEPTION 'pedido_recusado: %: %', (SELECT nome FROM public.produtos_importados WHERE id = _produto_id),
            array_to_string(v_mot, ', ') USING ERRCODE = 'P0001';
        END IF;
      END;
      v_item_jsonb := public._oci_item_de_produto(v_tenant, _produto_id);
      INSERT INTO public.ocs_importado_itens (
        tenant_id, oc_id, ordem, produto_importado_id, nome_produto, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        ref_fornecedor, composicao, grade_proporcao, grade_detalhe, variantes, qtd_total, valor_unitario_m1, peso_kg, transporte_m2,
        desconto_pct, valor_bruto, valor_total_desconto, valor_unitario_real, custo_unitario_landed_real)
      VALUES (
        v_tenant, _oc_id, coalesce((SELECT max(ordem) FROM public.ocs_importado_itens WHERE oc_id = _oc_id), 0) + 1,
        _produto_id, v_item_jsonb->>'nome_produto', nullif(v_item_jsonb->>'grupo_id','')::uuid, nullif(v_item_jsonb->>'categoria_id','')::uuid,
        nullif(v_item_jsonb->>'subcategoria1_id','')::uuid, nullif(v_item_jsonb->>'subcategoria2_id','')::uuid,
        v_item_jsonb->>'ref_fornecedor', v_item_jsonb->>'composicao', coalesce(v_item_jsonb->'grade_proporcao','{}'::jsonb),
        coalesce(v_item_jsonb->'grade_detalhe','{}'::jsonb), coalesce(v_item_jsonb->'variantes','[]'::jsonb),
        coalesce((v_item_jsonb->>'qtd_total')::int, 0), coalesce((v_item_jsonb->>'valor_unitario_m1')::numeric, 0),
        coalesce((v_item_jsonb->>'peso_kg')::numeric, 0), coalesce((v_item_jsonb->>'transporte_m2')::numeric, 0),
        coalesce((v_item_jsonb->>'desconto_pct')::numeric, 0), coalesce((v_item_jsonb->>'valor_bruto')::numeric, 0),
        coalesce((v_item_jsonb->>'valor_total_desconto')::numeric, 0), coalesce((v_item_jsonb->>'valor_unitario_real')::numeric, 0), 0);
    END IF;

    -- cambio/landed por item + UPDATE unico do cabecalho + parcelas (idempotente).
    PERFORM public._imp_recalcular_landed_real_oc(_oc_id);
    PERFORM public._oci_aplicar_derivados(_oc_id);
    PERFORM public._gerar_parcelas_importado(_oc_id);
    PERFORM public._imp_recomputar_precos_modelo(_produto_id);
  END;
END $function$
