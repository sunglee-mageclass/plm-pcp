CREATE OR REPLACE FUNCTION public._vincular_oc_p_acabado_core(_oc_id uuid, _produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_ok boolean;
  v_e2_modelo uuid;     -- [e2 grade] card do produto, lido antes da trava
  v_e2_modelo2 uuid;    -- [e2 grade] o mesmo, lido de novo depois da trava
  v_e2_achou boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  -- [r13] trava: cabecalho -> produto (ordem unica). O produto agora e um ITEM (ocs_p_acabado_itens).
  -- [e2 grade] ordem unica de travas (OC, card, CAD, card, produto): o card do produto e lido SEM trava, o cabecalho da OC e travado, card e produto pela ordem unica e o vinculo e lido de novo (mudou = outra pessoa mexeu).
  -- Produto de outra loja ou inexistente segue pela recusa de hoje (nao_encontrado: produto). Desvincular (produto nulo) nao trava nada a mais.
  IF _produto_id IS NOT NULL THEN
    SELECT p.modelo_id INTO v_e2_modelo FROM public.produtos_acabados p WHERE p.id = _produto_id AND p.tenant_id = v_tenant;
    v_e2_achou := FOUND;
  END IF;
  perform 1 from public.ocs_p_acabado where id = _oc_id and tenant_id = v_tenant for update;
  if not found then
    raise exception 'nao_encontrado: oc' using errcode = 'P0002';
  end if;
  IF v_e2_achou THEN
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_modelo], 'pa', ARRAY[_produto_id]);
    SELECT p.modelo_id INTO v_e2_modelo2 FROM public.produtos_acabados p WHERE p.id = _produto_id AND p.tenant_id = v_tenant;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_modelo2 IS DISTINCT FROM v_e2_modelo THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
  END IF;

  if _produto_id is null then
    -- (c) DESVINCULAR: OC de 1 item -> item.produto = NULL (legado). 2+ itens -> recusa (abra a OC para tirar o produto).
    declare v_n int; v_item uuid;
    begin
      select count(*) into v_n from public.ocs_p_acabado_itens where oc_id = _oc_id;
      if v_n >= 2 then
        raise exception 'oc_varios_produtos: abra a OC para tirar o produto' using errcode = 'P0001';
      end if;
      select id into v_item from public.ocs_p_acabado_itens where oc_id = _oc_id limit 1;
      if v_item is not null then
        update public.ocs_p_acabado_itens set produto_acabado_id = null, updated_at = now() where id = v_item;
      end if;
    end;
    return;
  end if;

  -- produto da loja
  select exists(select 1 from public.produtos_acabados where id = _produto_id and tenant_id = v_tenant for update) into v_ok;
  if not v_ok then
    raise exception 'nao_encontrado: produto' using errcode = 'P0002';
  end if;

  declare
    v_oc record; v_n int; v_item uuid; v_vu numeric; v_dp numeric; v_item_jsonb jsonb;
  begin
    select empresa_id, status, numero into v_oc from public.ocs_p_acabado where id = _oc_id;
    select count(*) into v_n from public.ocs_p_acabado_itens where oc_id = _oc_id;

    if v_n = 1 then
      select id into v_item from public.ocs_p_acabado_itens where oc_id = _oc_id and produto_acabado_id is null limit 1;
    end if;

    if v_item is not null then
      -- (a) VINCULAR item avulso legado: o unico item (sem produto) recebe o produto; o produto herda valor/desconto do item.
      select valor_unitario, desconto_pct into v_vu, v_dp from public.ocs_p_acabado_itens where id = v_item;
      update public.ocs_p_acabado_itens set produto_acabado_id = _produto_id, updated_at = now() where id = v_item;
      update public.produtos_acabados set valor_unitario = coalesce(v_vu,0), desconto_pct = coalesce(v_dp,0), updated_at = now()
        where id = _produto_id and tenant_id = v_tenant;
      -- [e2 grade] vincular avulso: a grade do pedido (item) vai para o produto e para o card; fora da proporcao recusa o vinculo; custo fechado, recebido ou item sem cores vinculam sem aplicar
      PERFORM public._grade_comprado_oc_para_produto('pa', v_item, 'Grade espelhada da OC ' || coalesce(v_oc.numero, ''));
    else
      -- (b) ADICIONAR o produto como item NOVO. OC encomendada + mesmo fornecedor + passa pelos motivos.
      if v_oc.status = 'recebido' then
        raise exception 'oc_recebida_nao_adiciona: OC recebida nao aceita produtos novos' using errcode = 'P0001';
      end if;
      if v_oc.empresa_id is distinct from (select empresa_id from public.produtos_acabados where id = _produto_id) then
        raise exception 'fornecedor_diferente: o produto e de outro fornecedor' using errcode = 'P0001';
      end if;
      declare v_mot text[]; begin
        v_mot := public._oc_produto_motivos('pa', _produto_id);
        if array_length(v_mot, 1) is not null then
          raise exception 'pedido_recusado: %: %', (select nome from public.produtos_acabados where id = _produto_id),
            array_to_string(v_mot, ', ') using errcode = 'P0001';
        end if;
      end;
      v_item_jsonb := public._ocpa_item_de_produto(v_tenant, _produto_id);
      insert into public.ocs_p_acabado_itens (
        tenant_id, oc_id, ordem, produto_acabado_id, nome_produto, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        ref_fornecedor, composicao, grade_proporcao, grade_detalhe, variantes, qtd_total, valor_unitario, desconto_pct,
        valor_bruto, valor_total_desconto, valor_unitario_real)
      values (
        v_tenant, _oc_id, coalesce((select max(ordem) from public.ocs_p_acabado_itens where oc_id = _oc_id), 0) + 1,
        _produto_id, v_item_jsonb->>'nome_produto', nullif(v_item_jsonb->>'grupo_id','')::uuid, nullif(v_item_jsonb->>'categoria_id','')::uuid,
        nullif(v_item_jsonb->>'subcategoria1_id','')::uuid, nullif(v_item_jsonb->>'subcategoria2_id','')::uuid,
        v_item_jsonb->>'ref_fornecedor', v_item_jsonb->>'composicao', coalesce(v_item_jsonb->'grade_proporcao','{}'::jsonb),
        coalesce(v_item_jsonb->'grade_detalhe','{}'::jsonb), coalesce(v_item_jsonb->'variantes','[]'::jsonb),
        coalesce((v_item_jsonb->>'qtd_total')::int, 0), coalesce((v_item_jsonb->>'valor_unitario')::numeric, 0),
        coalesce((v_item_jsonb->>'desconto_pct')::numeric, 0), coalesce((v_item_jsonb->>'valor_bruto')::numeric, 0),
        coalesce((v_item_jsonb->>'valor_total_desconto')::numeric, 0), coalesce((v_item_jsonb->>'valor_unitario_real')::numeric, 0));
    end if;

    -- UPDATE unico do cabecalho (totais derivados; o valor_total_desconto refaz as parcelas via trg_gerar_parcelas_ocpa).
    perform public._ocpa_aplicar_derivados(_oc_id);
    perform public._pa_recomputar_precos_modelo(_produto_id);
  end;
end;
$function$
