-- Inverso (FREIO) de supabase/migrations/20261231999740_e2_grade_oc.sql - GERADO por gerar-e2.mjs (alvo 740; os textos de ANTES, lidos da copia - nunca editar a mao).
--   1. guarda: md5 das 6 funcoes redefinidas em (depois, antes). LIFO: rode ANTES dos inversos de tarefas posteriores da frente que redefinam estes nucleos e DEPOIS das que os chamam.
--   2. devolve os 6 textos de ANTES (CREATE OR REPLACE; ACL mantida). As 2 funcoes novas FICAM inertes (ninguem as chama): apagar de vez = supabase/rollback/20261231999740_e2_grade_oc_down_drop.sql.
-- Sem trava de tabela. Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  f record;
  v text;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)', 'b7965b2e1bc88602b6a0599bb7d590eb', '1b665d371106aaeb574364cb8e8d5397'),
      ('public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)', 'bb1b85d5e55e15bf62468f83ef6396c8', '83deb9b5974778bde7aa834317fcb12d'),
      ('public._vincular_oc_p_acabado_core(uuid,uuid)', '68df0a0954571d756a62f3e3c570893b', 'da612d20909589fc28b17a9a3db10e58'),
      ('public._vincular_oc_importado_core(uuid,uuid)', '191ea33250d7de6b3b9fc7610c356af6', '64210d182ed3bd7dd911a8cd37ac7337'),
      ('public._reabrir_custo_core(uuid)', '49246c02994ba431499e1a59e2a7ef5d', '2196c9f51c9a952ac090efb2afdac39b'),
      ('public._reabrir_lacrado_core(uuid)', 'f2264de02d78e2f97f0bde818ef93ba2', '1f5ffa44ac136670135e0aabc77716bd')) AS t(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS NULL OR v NOT IN (f.depois, f.antes) THEN
      RAISE EXCEPTION 'e2g9974_down: % mudou depois da ida (md5 %) - desfaca antes o que veio por cima', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  PERFORM set_config('e2g9974.acl', coalesce((SELECT string_agg(x.sig || '=' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)), ''), E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)'),
      ('public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)'),
      ('public._vincular_oc_p_acabado_core(uuid,uuid)'),
      ('public._vincular_oc_importado_core(uuid,uuid)'),
      ('public._reabrir_custo_core(uuid)'),
      ('public._reabrir_lacrado_core(uuid)')) AS x(sig)), ''), true);
END
$guarda$;

CREATE OR REPLACE FUNCTION public._salvar_oc_p_acabado_itens_core(_id uuid, _dados jsonb, _itens jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_oc_id uuid;
  v_status text;
  v_rev int;
  it jsonb;
  v_item_id uuid;
  v_ids_mantidos uuid[] := ARRAY[]::uuid[];
  v_ordem int := 0;
  v_prod_id uuid;
  v_montado jsonb;
  v_mot text[];
  v_empresa uuid;
  v_oc_status text;
  v_atual record;
  v_bruto numeric; v_vtd numeric; v_vur numeric;
  v_qtd int; v_vu numeric; v_dp numeric;
  v_soma_pedida numeric; v_tem_neg boolean;
  v_sig text; v_itens_sigla jsonb;
  v_resp uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant' USING ERRCODE = '42501';
  END IF;

  IF _id IS NULL THEN
    -- OC avulsa nova (tela "Novo pedido"): numero pelo helper, cabecalho em branco (produtos vem nos itens).
    v_empresa := nullif(_dados->>'empresa_id','')::uuid;
    v_sig := public._oc_lote_sigla(v_empresa, '[]'::jsonb);
    INSERT INTO public.ocs_p_acabado (
      tenant_id, numero, nome_produto, empresa_id, representante_id,
      data_pedido, data_prevista, prazo_pagamento, parcelas_entrega, data_nota_entrada, anexo_pedido_url,
      qtd_total, valor_bruto, valor_total_desconto, valor_unitario_real
    ) VALUES (
      v_tenant, coalesce(nullif(btrim(_dados->>'numero'),''), public._oc_numero_proximo('ocs_p_acabado', v_tenant, v_sig)), NULL, v_empresa, nullif(_dados->>'representante_id','')::uuid,
      coalesce(nullif(_dados->>'data_pedido','')::date, current_date), nullif(_dados->>'data_prevista','')::date,
      coalesce(nullif(_dados->>'prazo_pagamento',''), '30'), coalesce(nullif(_dados->>'parcelas_entrega','')::int, 1),
      nullif(_dados->>'data_nota_entrada','')::date, _dados->>'anexo_pedido_url', 0, 0, 0, 0
    ) RETURNING id INTO v_oc_id;
  ELSE
    -- trava otimista + cabecalho FOR UPDATE (ordem unica de travas)
    SELECT rev, status INTO v_rev, v_oc_status FROM public.ocs_p_acabado WHERE id = _id AND tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002'; END IF;
    IF _rev_base IS NOT NULL AND v_rev IS DISTINCT FROM _rev_base THEN
      RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
    END IF;
    v_oc_id := _id;
    UPDATE public.ocs_p_acabado SET
      numero = coalesce(nullif(btrim(_dados->>'numero'),''), numero),
      empresa_id = nullif(_dados->>'empresa_id','')::uuid,
      representante_id = nullif(_dados->>'representante_id','')::uuid,
      data_pedido = coalesce(nullif(_dados->>'data_pedido','')::date, data_pedido),
      data_prevista = nullif(_dados->>'data_prevista','')::date,
      prazo_pagamento = coalesce(nullif(_dados->>'prazo_pagamento',''), prazo_pagamento),
      parcelas_entrega = coalesce(nullif(_dados->>'parcelas_entrega','')::int, parcelas_entrega),
      anexo_pedido_url = _dados->>'anexo_pedido_url',
      data_nota_entrada = CASE WHEN _dados ? 'data_nota_entrada' THEN nullif(_dados->>'data_nota_entrada','')::date ELSE data_nota_entrada END,
      updated_at = now()
    WHERE id = v_oc_id;
  END IF;

  SELECT empresa_id INTO v_empresa FROM public.ocs_p_acabado WHERE id = v_oc_id;

  -- Evita colisao do UNIQUE(oc_id, ordem) ao renumerar na ordem do payload: desloca os itens existentes para uma faixa alta
  -- (os finais serao 1..N dentro do loop). Itens novos recebem v_ordem 1..N direto (fora da faixa alta).
  UPDATE public.ocs_p_acabado_itens SET ordem = ordem + 1000000 WHERE oc_id = v_oc_id;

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
      -- item EXISTENTE: atualiza. Recebido trava valor/qtd/grade pedida.
      SELECT status, valor_unitario, desconto_pct, qtd_total, grade_detalhe, produto_acabado_id
        INTO v_atual FROM public.ocs_p_acabado_itens WHERE id = v_item_id AND oc_id = v_oc_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: item' USING ERRCODE = 'P0002'; END IF;

      -- trocar o produto de um item avulso = "vincular" legado (sem exigir mesmo fornecedor)
      v_prod_id := coalesce(nullif(it->>'produto_acabado_id','')::uuid, v_atual.produto_acabado_id);
      v_qtd := coalesce(nullif(it->>'qtd_total','')::int, 0);
      v_vu := coalesce(nullif(it->>'valor_unitario','')::numeric, 0);
      v_dp := coalesce(nullif(it->>'desconto_pct','')::numeric, 0);

      IF v_atual.status = 'recebido' THEN
        IF v_vu IS DISTINCT FROM v_atual.valor_unitario OR v_dp IS DISTINCT FROM v_atual.desconto_pct
           OR v_qtd IS DISTINCT FROM v_atual.qtd_total
           OR public._pa_grade_pedida_only(coalesce(it->'grade_detalhe','{}'::jsonb)) IS DISTINCT FROM public._pa_grade_pedida_only(v_atual.grade_detalhe) THEN
          raise exception 'Item recebido - desfaca o recebimento para alterar valores.' using errcode = 'P0001';
        END IF;
      END IF;

      -- grade negativa / Σ pedida <> qtd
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

      UPDATE public.ocs_p_acabado_itens SET
        ordem = v_ordem,
        produto_acabado_id = v_prod_id,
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
        qtd_total = v_qtd, valor_unitario = v_vu, desconto_pct = v_dp,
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

    ELSIF coalesce((it->>'do_produto')::boolean, false) AND nullif(it->>'produto_acabado_id','') IS NOT NULL THEN
      -- "Adicionar produto" (P-358): monta do produto no servidor. OC recebida recusa; fornecedor igual; motivos.
      v_prod_id := (it->>'produto_acabado_id')::uuid;
      SELECT status INTO v_oc_status FROM public.ocs_p_acabado WHERE id = v_oc_id;
      IF v_oc_status = 'recebido' THEN
        RAISE EXCEPTION 'oc_recebida_nao_adiciona: OC recebida nao aceita produtos novos' USING ERRCODE = 'P0001';
      END IF;
      PERFORM 1 FROM public.produtos_acabados WHERE id = v_prod_id AND tenant_id = v_tenant FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002'; END IF;
      IF v_empresa IS DISTINCT FROM (SELECT empresa_id FROM public.produtos_acabados WHERE id = v_prod_id) THEN
        RAISE EXCEPTION 'fornecedor_diferente: o produto e de outro fornecedor' USING ERRCODE = 'P0001';
      END IF;
      v_mot := public._oc_produto_motivos('pa', v_prod_id);
      IF array_length(v_mot, 1) IS NOT NULL THEN
        RAISE EXCEPTION 'pedido_recusado: %: %', (SELECT nome FROM public.produtos_acabados WHERE id = v_prod_id),
          array_to_string(v_mot, ', ') USING ERRCODE = 'P0001';
      END IF;
      v_montado := public._ocpa_item_de_produto(v_tenant, v_prod_id);
      INSERT INTO public.ocs_p_acabado_itens (
        tenant_id, oc_id, ordem, produto_acabado_id, nome_produto, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        ref_fornecedor, composicao, grade_proporcao, grade_detalhe, variantes, qtd_total, valor_unitario, desconto_pct,
        valor_bruto, valor_total_desconto, valor_unitario_real,
        data_entrega, nota_fiscal, anexo_nf_url, responsavel_recebimento_id, devolucao, revisao)
      VALUES (
        v_tenant, v_oc_id, v_ordem, v_prod_id, v_montado->>'nome_produto', nullif(v_montado->>'grupo_id','')::uuid, nullif(v_montado->>'categoria_id','')::uuid,
        nullif(v_montado->>'subcategoria1_id','')::uuid, nullif(v_montado->>'subcategoria2_id','')::uuid,
        v_montado->>'ref_fornecedor', v_montado->>'composicao', coalesce(v_montado->'grade_proporcao','{}'::jsonb),
        coalesce(v_montado->'grade_detalhe','{}'::jsonb), coalesce(v_montado->'variantes','[]'::jsonb),
        coalesce((v_montado->>'qtd_total')::int, 0), coalesce((v_montado->>'valor_unitario')::numeric, 0),
        coalesce((v_montado->>'desconto_pct')::numeric, 0), coalesce((v_montado->>'valor_bruto')::numeric, 0),
        coalesce((v_montado->>'valor_total_desconto')::numeric, 0), coalesce((v_montado->>'valor_unitario_real')::numeric, 0),
        nullif(it->>'data_entrega','')::date, nullif(it->>'nota_fiscal',''), nullif(it->>'anexo_nf_url',''), v_resp, nullif(it->>'devolucao',''), nullif(it->>'revisao',''))
      RETURNING id INTO v_item_id;
      v_ids_mantidos := v_ids_mantidos || v_item_id;

    ELSE
      -- item avulso digitado (sem id, sem do_produto)
      v_qtd := coalesce(nullif(it->>'qtd_total','')::int, 0);
      v_vu := coalesce(nullif(it->>'valor_unitario','')::numeric, 0);
      v_dp := coalesce(nullif(it->>'desconto_pct','')::numeric, 0);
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
      INSERT INTO public.ocs_p_acabado_itens (
        tenant_id, oc_id, ordem, produto_acabado_id, nome_produto, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        ref_fornecedor, composicao, grade_proporcao, grade_detalhe, variantes, qtd_total, valor_unitario, desconto_pct,
        valor_bruto, valor_total_desconto, valor_unitario_real,
        data_entrega, nota_fiscal, anexo_nf_url, responsavel_recebimento_id, devolucao, revisao)
      VALUES (
        v_tenant, v_oc_id, v_ordem, nullif(it->>'produto_acabado_id','')::uuid, coalesce(nullif(it->>'nome_produto',''), ''),
        nullif(it->>'grupo_id','')::uuid, nullif(it->>'categoria_id','')::uuid, nullif(it->>'subcategoria1_id','')::uuid,
        nullif(it->>'subcategoria2_id','')::uuid, it->>'ref_fornecedor', it->>'composicao', coalesce(it->'grade_proporcao','{}'::jsonb),
        coalesce(it->'grade_detalhe','{}'::jsonb), coalesce(it->'variantes','[]'::jsonb), v_qtd, v_vu, v_dp, v_bruto, v_vtd, v_vur,
        nullif(it->>'data_entrega','')::date, nullif(it->>'nota_fiscal',''), nullif(it->>'anexo_nf_url',''), v_resp, nullif(it->>'devolucao',''), nullif(it->>'revisao',''))
      RETURNING id INTO v_item_id;
      v_ids_mantidos := v_ids_mantidos || v_item_id;
    END IF;
  END LOOP;

  -- itens AUSENTES = tirar. Item recebido nao sai; lista final vazia com itens no servidor recusa.
  IF EXISTS (SELECT 1 FROM public.ocs_p_acabado_itens WHERE oc_id = v_oc_id AND status = 'recebido'
             AND NOT (id = ANY(v_ids_mantidos))) THEN
    RAISE EXCEPTION 'item_recebido_nao_sai: ha produto recebido que nao pode ser tirado' USING ERRCODE = 'P0001';
  END IF;
  IF array_length(v_ids_mantidos, 1) IS NULL AND EXISTS (SELECT 1 FROM public.ocs_p_acabado_itens WHERE oc_id = v_oc_id) THEN
    RAISE EXCEPTION 'oc_sem_produtos: exclua a OC' USING ERRCODE = 'P0001';
  END IF;
  DELETE FROM public.ocs_p_acabado_itens WHERE oc_id = v_oc_id AND NOT (id = ANY(v_ids_mantidos));

  -- UPDATE unico do cabecalho (derivados; refaz parcelas) + sincroniza preco do produto POR item
  PERFORM public._ocpa_aplicar_derivados(v_oc_id);
  FOR v_prod_id IN
    SELECT DISTINCT produto_acabado_id FROM public.ocs_p_acabado_itens WHERE oc_id = v_oc_id AND produto_acabado_id IS NOT NULL
  LOOP
    UPDATE public.produtos_acabados pa SET
      valor_unitario = it2.valor_unitario, desconto_pct = it2.desconto_pct, updated_at = now()
      FROM public.ocs_p_acabado_itens it2
      WHERE pa.id = v_prod_id AND pa.tenant_id = v_tenant AND it2.oc_id = v_oc_id AND it2.produto_acabado_id = v_prod_id;
    PERFORM public._pa_recomputar_precos_modelo(v_prod_id);
  END LOOP;

  RETURN v_oc_id;
END $function$;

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

  SELECT empresa_id INTO v_empresa FROM public.ocs_importado WHERE id = v_oc_id;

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
      SELECT status, valor_unitario_m1, desconto_pct, qtd_total, grade_detalhe, produto_importado_id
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
END $function$;

CREATE OR REPLACE FUNCTION public._vincular_oc_p_acabado_core(_oc_id uuid, _produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_ok boolean;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  -- [r13] trava: cabecalho -> produto (ordem unica). O produto agora e um ITEM (ocs_p_acabado_itens).
  perform 1 from public.ocs_p_acabado where id = _oc_id and tenant_id = v_tenant for update;
  if not found then
    raise exception 'nao_encontrado: oc' using errcode = 'P0002';
  end if;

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
$function$;

CREATE OR REPLACE FUNCTION public._vincular_oc_importado_core(_oc_id uuid, _produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid; v_ok boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant' USING ERRCODE = '42501';
  END IF;

  -- trava: cabecalho -> produto (ordem unica). O produto agora e um ITEM (ocs_importado_itens).
  PERFORM 1 FROM public.ocs_importado WHERE id = _oc_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002'; END IF;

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
END $function$;

CREATE OR REPLACE FUNCTION public._reabrir_custo_core(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
BEGIN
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
  RETURN (SELECT jsonb_build_object(
            'custo', jsonb_build_object('em', custo_fechado_em, 'por_nome', custo_fechado_por_nome),
            'preco_varejo', jsonb_build_object('em', preco_varejo_fechado_em, 'por_nome', preco_varejo_fechado_por_nome),
            'preco_atacado', jsonb_build_object('em', preco_atacado_fechado_em, 'por_nome', preco_atacado_fechado_por_nome))
            FROM public.modelos WHERE id = m.id);
END;
$function$;

CREATE OR REPLACE FUNCTION public._reabrir_lacrado_core(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
  v_ant text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;
  SELECT id, lacrado INTO m FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  IF m.lacrado THEN
    v_ant := current_setting('app.lacrado_rpc', true);
    PERFORM set_config('app.lacrado_rpc', 'on', true);
    UPDATE public.modelos SET lacrado = false, lacrado_em = NULL, lacrado_por_nome = NULL WHERE id = m.id;
    PERFORM set_config('app.lacrado_rpc', coalesce(v_ant, ''), true);
  END IF;
  RETURN (SELECT jsonb_build_object('lacrado', lacrado, 'em', lacrado_em, 'por_nome', lacrado_por_nome, 'rev', rev)
            FROM public.modelos WHERE id = m.id);
END;
$function$;

DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)', 'b7965b2e1bc88602b6a0599bb7d590eb'),
      ('public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)', 'bb1b85d5e55e15bf62468f83ef6396c8'),
      ('public._vincular_oc_p_acabado_core(uuid,uuid)', '68df0a0954571d756a62f3e3c570893b'),
      ('public._vincular_oc_importado_core(uuid,uuid)', '191ea33250d7de6b3b9fc7610c356af6'),
      ('public._reabrir_custo_core(uuid)', '49246c02994ba431499e1a59e2a7ef5d'),
      ('public._reabrir_lacrado_core(uuid)', 'f2264de02d78e2f97f0bde818ef93ba2')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9974_down: % nao voltou ao texto de antes', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((SELECT string_agg(x.sig || '=' || coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)), ''), E'\n' ORDER BY x.sig)
         FROM (VALUES
      ('public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)'),
      ('public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)'),
      ('public._vincular_oc_p_acabado_core(uuid,uuid)'),
      ('public._vincular_oc_importado_core(uuid,uuid)'),
      ('public._reabrir_custo_core(uuid)'),
      ('public._reabrir_lacrado_core(uuid)')) AS x(sig)), '') IS DISTINCT FROM coalesce(current_setting('e2g9974.acl', true), '') THEN
    RAISE EXCEPTION 'e2g9974_down: a ACL das funcoes redefinidas mudou' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
