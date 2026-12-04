-- Fechamento de custo/preco — Task 11.8-BANCO (fix-wave da revisao da Task 11), CATALOGO (so CREATE OR REPLACE; nenhuma tabela/gatilho).
-- Base: Tasks 1-8 + 11.1..11.5 (130000..161000). Plano: docs/superpowers/plans/2026-12-04-fechamento-trava-estrutural.md (secoes 3 e 5).
--
-- I-1 (IMPORTANT) importar_produto_linha, ramo COMPLEMENTAR, furava o fechamento: o UPDATE de produtos_acabados (valor_unitario,
--   desconto_pct, markups) / produtos_importados (valor_unitario_m1, cotacoes, peso, transporte, desconto, moedas, qtd_total, grade,
--   markups) de produto COM card passava sem barra e sem recompute (gate so _seg_exige_pagina('importar')): o custo/preco FECHADO era
--   contornado e o card ficava "preso" (preco velho). Agora, quando o produto TEM card:
--     (1) ANTES do UPDATE, se muda ENTRADA DE CUSTO -> _custo_fechado_barra(card,true)  => 42501 custo_fechado;
--     (2) DEPOIS do UPDATE, se muda entrada de custo OU markup -> _pa_/_imp_recomputar_precos_modelo(produto): a guarda de RESULTADO
--         (150000) barra 42501 preco_fechado se o resultado muda um canal fechado; com card aberto o preco do card acompanha.
--   So morde quando o valor DE FATO muda (reimportar a mesma planilha passa). Produto SEM card e CRIACAO (card novo nasce aberto) = igual.
--   A RPC e DEFINER (postgres), mas as barras usam auth.uid() (JWT da chamada) e funcionam; a excecao desfaz a linha inteira.
-- Minor 2: _custo_recalcular_modelos filtra m.custo_fechado_em IS NULL no SELECT travado (card fechado nao recalcula custo nem pela fila).
-- Guarda md5 do VIVO de cada funcao no inicio (RECUSA se divergir) + pos-condicao. RAISE 5xx so ASCII.
-- Volta: supabase/rollback/20261221170000_fechamento_fix_revisao_down.sql (restaura os 2 corpos de antes).

BEGIN;

-- Passo 0: guarda md5 do VIVO (base = importar fase B + 150000 / fila de custo) — RECUSA se divergir.
DO $guard$
DECLARE
  g_ipl text := md5(pg_get_functiondef('public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)'::regprocedure));
  g_crm text := md5(pg_get_functiondef('public._custo_recalcular_modelos(uuid,uuid[])'::regprocedure));
BEGIN
  IF g_ipl <> 'f9519d83ec575b857dd41e63cd5a81f2' THEN
    RAISE EXCEPTION 'fechamento 11.8: md5 do vivo divergente para importar_produto_linha (vivo %, esperado f9519d83ec575b857dd41e63cd5a81f2)', g_ipl USING ERRCODE = 'P0001';
  END IF;
  IF g_crm <> '89c502499b65b52964a03b0ad5856138' THEN
    RAISE EXCEPTION 'fechamento 11.8: md5 do vivo divergente para _custo_recalcular_modelos (vivo %, esperado 89c502499b65b52964a03b0ad5856138)', g_crm USING ERRCODE = 'P0001';
  END IF;
  -- dependencias: barra de custo e recomputes COM a guarda de resultado (150000).
  IF to_regprocedure('public._custo_fechado_barra(uuid,boolean)') IS NULL
     OR to_regprocedure('public._pa_recomputar_precos_modelo_core(uuid,boolean)') IS NULL
     OR to_regprocedure('public._imp_recomputar_precos_modelo_core(uuid,boolean)') IS NULL THEN
    RAISE EXCEPTION 'fechamento 11.8: exige as migrations 120000 e 150000 aplicadas (barra de custo + guarda de preco no recompute)' USING ERRCODE = 'P0001';
  END IF;
END $guard$;

-- I-1: importar_produto_linha (corpo vivo + o bloco do complementar).
CREATE OR REPLACE FUNCTION public.importar_produto_linha(_cabecalho jsonb, _variantes jsonb, _tipo text, _alvo_id uuid DEFAULT NULL::uuid, _criar_novo boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_id uuid;
  v_modelo_id uuid;
  v_nome text;
  v_grupo uuid;
  v_categoria uuid;
  v_sub1 uuid;
  v_sub2 uuid;
  v_empresa uuid;
  v_rep uuid;
  v_colecao uuid;
  v_linha uuid;
  v_cat_tecido uuid;
  v_material_avi uuid;
  v_tamanho_tipo text;
  v_ncm text;
  v_kw text;
  -- [importar fase B] campos de catalogo do CARD (modelos) e preco do COMPRADO.
  v_pa numeric;
  v_peso numeric;
  v_comp numeric;
  v_larg numeric;
  v_alt numeric;
  v_titulo text;
  v_desc text;
  v_preco_varejo numeric;
  v_preco_atacado numeric;
  v_card_venda numeric;
  v_card_atac numeric;
  v_tocar_v boolean;
  v_tocar_a boolean;
  v_mudou boolean := false;
  v_n int;
  v_existe_id uuid;
  v_existe_modelo uuid;
  r jsonb;
  v_cor uuid;
  v_apelido uuid;
  v_var_id uuid;
  v_max_ordem int;
  v_acao text := 'inalterado';
  v_novas int := 0;
  -- [fechamento 11.8 / I-1] complementar de produto COM card: mudou ENTRADA de custo / de preco (markup)?
  v_muda_custo boolean := false;
  v_muda_preco boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant — operação não permitida' USING errcode = '42501';
  END IF;

  IF _tipo NOT IN ('revenda', 'importado') THEN
    RAISE EXCEPTION 'Tipo de produto inválido: % (use revenda ou importado).', _tipo USING errcode = 'P0001';
  END IF;
  -- módulo por tipo (mesmo gate das telas)
  IF _tipo = 'revenda' AND NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'Módulo Produto Acabado não habilitado para esta loja' USING errcode = '42501';
  END IF;
  IF _tipo = 'importado' AND NOT public.tenant_module_enabled('produto_importado') THEN
    RAISE EXCEPTION 'Módulo Produto Importado não está ativo para esta loja.' USING errcode = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR importar.
  PERFORM public._seg_exige_pagina('importar');

  -- [importar duplicatas] alvo escolhido e "criar novo" sao excludentes.
  IF _alvo_id IS NOT NULL AND COALESCE(_criar_novo, false) THEN
    RAISE EXCEPTION 'import_alvo_invalido: produto' USING errcode = 'P0001';
  END IF;

  v_nome := NULLIF(btrim(_cabecalho->>'nome'), '');
  IF v_nome IS NULL THEN RAISE EXCEPTION 'Informe o nome do produto.' USING errcode = 'P0001'; END IF;

  v_grupo     := NULLIF(_cabecalho->>'grupo_id','')::uuid;
  v_categoria := NULLIF(_cabecalho->>'categoria_id','')::uuid;
  v_sub1      := NULLIF(_cabecalho->>'subcategoria1_id','')::uuid;
  v_sub2      := NULLIF(_cabecalho->>'subcategoria2_id','')::uuid;
  v_empresa   := NULLIF(_cabecalho->>'empresa_id','')::uuid;
  v_rep       := NULLIF(_cabecalho->>'representante_id','')::uuid;
  v_colecao   := NULLIF(_cabecalho->>'colecao_id','')::uuid;
  v_linha        := NULLIF(_cabecalho->>'linha_id','')::uuid;
  v_cat_tecido   := NULLIF(_cabecalho->>'categoria_tecido_id','')::uuid;
  v_material_avi := NULLIF(_cabecalho->>'material_aviamento_id','')::uuid;
  -- [importar duplicatas] NCM e Keywords so entram quando a chave vem com texto (celula vazia nao apaga).
  v_ncm          := NULLIF(btrim(_cabecalho->>'ncm'), '');
  v_kw           := NULLIF(btrim(_cabecalho->>'keywords'), '');
  -- [importar fase B] campos de catalogo do CARD: chave ausente/vazia = MANTEM (nunca apaga). ATENCAO: `peso_kg` no cabecalho do
  -- IMPORTADO ja e o peso do PRODUTO (produtos_importados.peso_kg, logistica) - o peso do CARD (modelos.peso_kg) vem em `modelo_peso_kg`.
  v_pa     := NULLIF(btrim(_cabecalho->>'preco_anterior'), '')::numeric;
  v_peso   := NULLIF(btrim(_cabecalho->>'modelo_peso_kg'), '')::numeric;
  v_comp   := NULLIF(btrim(_cabecalho->>'comprimento_cm'), '')::numeric;
  v_larg   := NULLIF(btrim(_cabecalho->>'largura_cm'), '')::numeric;
  v_alt    := NULLIF(btrim(_cabecalho->>'altura_cm'), '')::numeric;
  v_titulo := NULLIF(btrim(_cabecalho->>'titulo_pagina'), '');
  v_desc   := NULLIF(btrim(_cabecalho->>'descricao_produto'), '');
  -- Preco de venda/atacado do COMPRADO = preco FIXO no produto (nunca modelos.preco_venda direto: e derivado). Vazio ou 0 = nao mexe.
  v_preco_varejo  := NULLIF(NULLIF(btrim(_cabecalho->>'preco_varejo'), '')::numeric, 0);
  v_preco_atacado := NULLIF(NULLIF(btrim(_cabecalho->>'preco_atacado'), '')::numeric, 0);
  -- "Tamanho em": NULL = nao veio (no criar vale 'letra'; no complementar MANTEM o do produto); validar IN ('letra','numero')
  v_tamanho_tipo := NULLIF(_cabecalho->>'tamanho_tipo','');
  IF v_tamanho_tipo IS NOT NULL AND v_tamanho_tipo NOT IN ('letra', 'numero') THEN
    RAISE EXCEPTION 'Tamanho em invalido: % (use letra ou numero).', v_tamanho_tipo USING errcode = 'P0001';
  END IF;

  -- grupo/categoria são obrigatórios na CRIAÇÃO (as RPCs de save exigem).
  IF v_grupo IS NULL OR v_categoria IS NULL THEN
    RAISE EXCEPTION 'Informe grupo e categoria do produto.' USING errcode = 'P0001';
  END IF;

  -- IDOR: cada FK do cabeçalho tem de ser da MESMA loja (fecha payload forjado).
  IF NOT EXISTS (SELECT 1 FROM grupos_produto g WHERE g.id = v_grupo AND g.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Grupo não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM categorias_produto c WHERE c.id = v_categoria AND c.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Categoria não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_sub1 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM subcategorias1_produto s WHERE s.id = v_sub1 AND s.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Subcategoria 1 não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_sub2 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM subcategorias2_produto s WHERE s.id = v_sub2 AND s.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Subcategoria 2 não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_empresa IS NOT NULL AND NOT EXISTS (SELECT 1 FROM empresas e WHERE e.id = v_empresa AND e.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Fornecedor não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_rep IS NOT NULL AND NOT EXISTS (SELECT 1 FROM representantes rp WHERE rp.id = v_rep AND rp.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Representante não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_colecao IS NOT NULL AND NOT EXISTS (SELECT 1 FROM colecoes cc WHERE cc.id = v_colecao AND cc.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Coleção não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_linha IS NOT NULL AND NOT EXISTS (SELECT 1 FROM linhas l WHERE l.id = v_linha AND l.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Linha nao pertence a loja.' USING errcode = 'P0001';
  END IF;
  IF v_cat_tecido IS NOT NULL AND NOT EXISTS (SELECT 1 FROM categorias_tecido ct WHERE ct.id = v_cat_tecido AND ct.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Categoria do tecido nao pertence a loja.' USING errcode = 'P0001';
  END IF;
  IF v_material_avi IS NOT NULL AND NOT EXISTS (SELECT 1 FROM materiais_aviamento ma WHERE ma.id = v_material_avi AND ma.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Material do aviamento nao pertence a loja.' USING errcode = 'P0001';
  END IF;

  -- cores das variantes têm de ser da loja.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) e
    WHERE NULLIF(e->>'cor_id','') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM cores c WHERE c.id = (e->>'cor_id')::uuid AND c.tenant_id = v_tenant)
  ) THEN
    RAISE EXCEPTION 'Cor base não pertence à loja.' USING errcode = 'P0001';
  END IF;
  -- apelido (se informado) tem de pertencer à cor base escolhida E à loja.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) e
    JOIN cores_apelido ca ON ca.id = (e->>'cor_apelido_id')::uuid
    WHERE NULLIF(e->>'cor_apelido_id','') IS NOT NULL
      AND (ca.tenant_id IS DISTINCT FROM v_tenant
           OR ca.cor_base_id IS DISTINCT FROM (e->>'cor_id')::uuid)
  ) THEN
    RAISE EXCEPTION 'Cor apelido não pertence à cor base informada (ou à loja).' USING errcode = 'P0001';
  END IF;

  -- =========================================================================
  -- Resolve o ALVO do upsert por NOME normalizado (produto acabado/importado NÃO têm unique de
  -- nome; a busca é a rede contra duplicar ao reimportar). NULL = criar.
  -- =========================================================================
  IF _alvo_id IS NOT NULL THEN
    -- [importar duplicatas] alvo ESCOLHIDO: tem de existir na tabela do _tipo E ser da loja (id de outra loja, de outro tipo
    -- ou inexistente = mesma recusa, sem oraculo).
    IF _tipo = 'revenda' THEN
      SELECT id, modelo_id INTO v_existe_id, v_existe_modelo FROM produtos_acabados
        WHERE id = _alvo_id AND tenant_id = v_tenant;
    ELSE
      SELECT id, modelo_id INTO v_existe_id, v_existe_modelo FROM produtos_importados
        WHERE id = _alvo_id AND tenant_id = v_tenant;
    END IF;
    IF v_existe_id IS NULL THEN
      RAISE EXCEPTION 'import_alvo_invalido: produto' USING errcode = 'P0001';
    END IF;
  ELSIF COALESCE(_criar_novo, false) THEN
    -- [importar duplicatas] "criar novo mesmo com nome igual": nao procura pelo nome, vai direto ao INSERT.
    v_existe_id := NULL;
    v_existe_modelo := NULL;
  ELSIF _tipo = 'revenda' THEN
    SELECT id, modelo_id INTO v_existe_id, v_existe_modelo FROM produtos_acabados
      WHERE tenant_id = v_tenant AND public._import_nome_norm(nome) = public._import_nome_norm(v_nome)
      ORDER BY created_at LIMIT 1;
  ELSE
    SELECT id, modelo_id INTO v_existe_id, v_existe_modelo FROM produtos_importados
      WHERE tenant_id = v_tenant AND public._import_nome_norm(nome) = public._import_nome_norm(v_nome)
      ORDER BY created_at LIMIT 1;
  END IF;

  -- =========================================================================
  -- CRIAR (produto novo)
  -- =========================================================================
  IF v_existe_id IS NULL THEN
    IF _tipo = 'revenda' THEN
      INSERT INTO produtos_acabados (
        tenant_id, nome, ref, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        colecao_id, subcolecao, semana, empresa_id, representante_id, ref_fornecedor, composicao,
        grade_proporcao, qtd_total, valor_unitario, desconto_pct, insumos_total,
        markup_atacado, markup_varejo, foto_url,
        linha_id, categoria_tecido_id, material_aviamento_id, tamanho_tipo
      ) VALUES (
        v_tenant, v_nome, NULLIF(_cabecalho->>'ref',''), v_grupo, v_categoria, v_sub1, v_sub2,
        v_colecao, NULLIF(_cabecalho->>'subcolecao',''), NULLIF(_cabecalho->>'semana',''),
        v_empresa, v_rep, NULLIF(_cabecalho->>'ref_fornecedor',''), NULLIF(_cabecalho->>'composicao',''),
        COALESCE(_cabecalho->'grade_proporcao','{}'::jsonb),
        COALESCE(NULLIF(_cabecalho->>'qtd_total','')::int, 0),
        COALESCE(NULLIF(_cabecalho->>'valor_unitario','')::numeric, 0),
        COALESCE(NULLIF(_cabecalho->>'desconto_pct','')::numeric, 0),
        0,
        NULLIF(_cabecalho->>'markup_atacado','')::numeric,
        NULLIF(_cabecalho->>'markup_varejo','')::numeric,
        NULLIF(_cabecalho->>'foto_url',''),
        v_linha, v_cat_tecido, v_material_avi, COALESCE(v_tamanho_tipo, 'letra')
      ) RETURNING id INTO v_id;
    ELSE
      INSERT INTO produtos_importados (
        tenant_id, nome, ref, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
        colecao_id, subcolecao, semana, empresa_id, representante_id, ref_fornecedor, composicao,
        grade_proporcao, qtd_total, foto_url, data_pedido, data_prevista, data_entrega,
        moeda_compra, moeda_intermediaria, valor_unitario_m1, cotacao_ref, peso_kg, transporte_m2,
        desconto_pct, cotacao_final, markup_atacado, markup_varejo,
        linha_id, categoria_tecido_id, material_aviamento_id, tamanho_tipo
      ) VALUES (
        v_tenant, v_nome, NULLIF(_cabecalho->>'ref',''), v_grupo, v_categoria, v_sub1, v_sub2,
        v_colecao, NULLIF(_cabecalho->>'subcolecao',''), NULLIF(_cabecalho->>'semana',''),
        v_empresa, v_rep, NULLIF(_cabecalho->>'ref_fornecedor',''), NULLIF(_cabecalho->>'composicao',''),
        COALESCE(_cabecalho->'grade_proporcao','{}'::jsonb),
        COALESCE(NULLIF(_cabecalho->>'qtd_total','')::int, 0),
        NULLIF(_cabecalho->>'foto_url',''),
        NULLIF(_cabecalho->>'data_pedido','')::date, NULLIF(_cabecalho->>'data_prevista','')::date, NULLIF(_cabecalho->>'data_entrega','')::date,
        COALESCE(NULLIF(_cabecalho->>'moeda_compra',''),'RMB'), NULLIF(_cabecalho->>'moeda_intermediaria',''),
        COALESCE(NULLIF(_cabecalho->>'valor_unitario_m1','')::numeric, 0),
        COALESCE(NULLIF(_cabecalho->>'cotacao_ref','')::numeric, 0),
        COALESCE(NULLIF(_cabecalho->>'peso_kg','')::numeric, 0),
        COALESCE(NULLIF(_cabecalho->>'transporte_m2','')::numeric, 0),
        COALESCE(NULLIF(_cabecalho->>'desconto_pct','')::numeric, 0),
        COALESCE(NULLIF(_cabecalho->>'cotacao_final','')::numeric, 0),
        NULLIF(_cabecalho->>'markup_atacado','')::numeric,
        NULLIF(_cabecalho->>'markup_varejo','')::numeric,
        v_linha, v_cat_tecido, v_material_avi, COALESCE(v_tamanho_tipo, 'letra')
      ) RETURNING id INTO v_id;
    END IF;
    v_acao := 'criado';
  ELSE
    -- =======================================================================
    -- COMPLEMENTAR (produto já existe) — atualiza cabeçalho com COALESCE (não zera vazio).
    -- =======================================================================
    v_id := v_existe_id;
    -- [fechamento 11.8 / I-1] O complementar mexe em ENTRADAS de custo/preco do produto (valor_unitario, desconto, markups; importado:
    -- valor_unitario_m1, cotacoes, peso, transporte, moedas, qtd_total, grade). Se o produto JA TEM card (v_existe_modelo), isso e
    -- escrita de usuario no custo/preco do card e respeita o fechamento (mesma regra do Salvar do produto):
    --   (1) ANTES do UPDATE: se muda ENTRADA DE CUSTO -> _custo_fechado_barra(card, true) = 42501 custo_fechado (custo fechado);
    --   (2) DEPOIS do UPDATE: recompute do preco do card (a guarda de RESULTADO do 150000 barra preco_fechado se muda canal fechado;
    --       com card aberto o preco do card acompanha o produto em vez de ficar preso).
    -- So morde quando o valor DE FATO muda (reimportar a mesma planilha passa). Produto SEM card e criacao: nada aqui (card novo nasce aberto).
    IF v_existe_modelo IS NOT NULL THEN
      IF _tipo = 'revenda' THEN
        SELECT (valor_unitario IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'valor_unitario','')::numeric, valor_unitario))
            OR (desconto_pct   IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'desconto_pct','')::numeric, desconto_pct)),
               (markup_atacado IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'markup_atacado','')::numeric, markup_atacado))
            OR (markup_varejo  IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'markup_varejo','')::numeric, markup_varejo))
          INTO v_muda_custo, v_muda_preco
          FROM produtos_acabados WHERE id = v_id AND tenant_id = v_tenant;
      ELSE
        SELECT (valor_unitario_m1 IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'valor_unitario_m1','')::numeric, valor_unitario_m1))
            OR (cotacao_ref       IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'cotacao_ref','')::numeric, cotacao_ref))
            OR (cotacao_final     IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'cotacao_final','')::numeric, cotacao_final))
            OR (peso_kg           IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'peso_kg','')::numeric, peso_kg))
            OR (transporte_m2     IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'transporte_m2','')::numeric, transporte_m2))
            OR (desconto_pct      IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'desconto_pct','')::numeric, desconto_pct))
            OR (moeda_compra      IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'moeda_compra',''), moeda_compra))
            OR (moeda_intermediaria IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'moeda_intermediaria',''), moeda_intermediaria))
            OR (qtd_total         IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'qtd_total','')::int, qtd_total))
            OR (grade_proporcao   IS DISTINCT FROM (CASE WHEN _cabecalho ? 'grade_proporcao' AND _cabecalho->'grade_proporcao' <> '{}'::jsonb
                                                         THEN _cabecalho->'grade_proporcao' ELSE grade_proporcao END)),
               (markup_atacado IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'markup_atacado','')::numeric, markup_atacado))
            OR (markup_varejo  IS DISTINCT FROM COALESCE(NULLIF(_cabecalho->>'markup_varejo','')::numeric, markup_varejo))
          INTO v_muda_custo, v_muda_preco
          FROM produtos_importados WHERE id = v_id AND tenant_id = v_tenant;
      END IF;
      v_muda_custo := COALESCE(v_muda_custo, false);
      v_muda_preco := COALESCE(v_muda_preco, false);
      IF v_muda_custo THEN
        PERFORM public._custo_fechado_barra(v_existe_modelo, true);
      END IF;
    END IF;
    IF _tipo = 'revenda' THEN
      UPDATE produtos_acabados SET
        grupo_id         = COALESCE(v_grupo, grupo_id),
        categoria_id     = COALESCE(v_categoria, categoria_id),
        subcategoria1_id = COALESCE(v_sub1, subcategoria1_id),
        subcategoria2_id = COALESCE(v_sub2, subcategoria2_id),
        colecao_id       = COALESCE(v_colecao, colecao_id),
        subcolecao       = COALESCE(NULLIF(_cabecalho->>'subcolecao',''), subcolecao),
        semana           = COALESCE(NULLIF(_cabecalho->>'semana',''), semana),
        empresa_id       = COALESCE(v_empresa, empresa_id),
        representante_id = COALESCE(v_rep, representante_id),
        ref_fornecedor   = COALESCE(NULLIF(_cabecalho->>'ref_fornecedor',''), ref_fornecedor),
        composicao       = COALESCE(NULLIF(_cabecalho->>'composicao',''), composicao),
        grade_proporcao  = CASE WHEN _cabecalho ? 'grade_proporcao' AND _cabecalho->'grade_proporcao' <> '{}'::jsonb
                                THEN _cabecalho->'grade_proporcao' ELSE grade_proporcao END,
        qtd_total        = COALESCE(NULLIF(_cabecalho->>'qtd_total','')::int, qtd_total),
        valor_unitario   = COALESCE(NULLIF(_cabecalho->>'valor_unitario','')::numeric, valor_unitario),
        desconto_pct     = COALESCE(NULLIF(_cabecalho->>'desconto_pct','')::numeric, desconto_pct),
        markup_atacado   = COALESCE(NULLIF(_cabecalho->>'markup_atacado','')::numeric, markup_atacado),
        markup_varejo    = COALESCE(NULLIF(_cabecalho->>'markup_varejo','')::numeric, markup_varejo),
        foto_url         = COALESCE(NULLIF(_cabecalho->>'foto_url',''), foto_url),
        linha_id              = COALESCE(v_linha, linha_id),
        categoria_tecido_id   = COALESCE(v_cat_tecido, categoria_tecido_id),
        material_aviamento_id = COALESCE(v_material_avi, material_aviamento_id),
        tamanho_tipo          = COALESCE(v_tamanho_tipo, tamanho_tipo),
        updated_at       = now()
      WHERE id = v_id AND tenant_id = v_tenant;
    ELSE
      UPDATE produtos_importados SET
        grupo_id            = COALESCE(v_grupo, grupo_id),
        categoria_id        = COALESCE(v_categoria, categoria_id),
        subcategoria1_id    = COALESCE(v_sub1, subcategoria1_id),
        subcategoria2_id    = COALESCE(v_sub2, subcategoria2_id),
        colecao_id          = COALESCE(v_colecao, colecao_id),
        subcolecao          = COALESCE(NULLIF(_cabecalho->>'subcolecao',''), subcolecao),
        semana              = COALESCE(NULLIF(_cabecalho->>'semana',''), semana),
        empresa_id          = COALESCE(v_empresa, empresa_id),
        representante_id    = COALESCE(v_rep, representante_id),
        ref_fornecedor      = COALESCE(NULLIF(_cabecalho->>'ref_fornecedor',''), ref_fornecedor),
        composicao          = COALESCE(NULLIF(_cabecalho->>'composicao',''), composicao),
        grade_proporcao     = CASE WHEN _cabecalho ? 'grade_proporcao' AND _cabecalho->'grade_proporcao' <> '{}'::jsonb
                                   THEN _cabecalho->'grade_proporcao' ELSE grade_proporcao END,
        qtd_total           = COALESCE(NULLIF(_cabecalho->>'qtd_total','')::int, qtd_total),
        foto_url            = COALESCE(NULLIF(_cabecalho->>'foto_url',''), foto_url),
        data_pedido         = COALESCE(NULLIF(_cabecalho->>'data_pedido','')::date, data_pedido),
        data_prevista       = COALESCE(NULLIF(_cabecalho->>'data_prevista','')::date, data_prevista),
        data_entrega        = COALESCE(NULLIF(_cabecalho->>'data_entrega','')::date, data_entrega),
        moeda_compra        = COALESCE(NULLIF(_cabecalho->>'moeda_compra',''), moeda_compra),
        moeda_intermediaria = COALESCE(NULLIF(_cabecalho->>'moeda_intermediaria',''), moeda_intermediaria),
        valor_unitario_m1   = COALESCE(NULLIF(_cabecalho->>'valor_unitario_m1','')::numeric, valor_unitario_m1),
        cotacao_ref         = COALESCE(NULLIF(_cabecalho->>'cotacao_ref','')::numeric, cotacao_ref),
        peso_kg             = COALESCE(NULLIF(_cabecalho->>'peso_kg','')::numeric, peso_kg),
        transporte_m2       = COALESCE(NULLIF(_cabecalho->>'transporte_m2','')::numeric, transporte_m2),
        desconto_pct        = COALESCE(NULLIF(_cabecalho->>'desconto_pct','')::numeric, desconto_pct),
        cotacao_final       = COALESCE(NULLIF(_cabecalho->>'cotacao_final','')::numeric, cotacao_final),
        markup_atacado      = COALESCE(NULLIF(_cabecalho->>'markup_atacado','')::numeric, markup_atacado),
        markup_varejo       = COALESCE(NULLIF(_cabecalho->>'markup_varejo','')::numeric, markup_varejo),
        linha_id              = COALESCE(v_linha, linha_id),
        categoria_tecido_id   = COALESCE(v_cat_tecido, categoria_tecido_id),
        material_aviamento_id = COALESCE(v_material_avi, material_aviamento_id),
        tamanho_tipo          = COALESCE(v_tamanho_tipo, tamanho_tipo),
        updated_at          = now()
      WHERE id = v_id AND tenant_id = v_tenant;
    END IF;
    -- [fechamento 11.8 / I-1] (2) recompute do preco do card (a guarda de resultado barra preco_fechado se muda canal fechado).
    IF v_existe_modelo IS NOT NULL AND (v_muda_custo OR v_muda_preco) THEN
      IF _tipo = 'revenda' THEN
        PERFORM public._pa_recomputar_precos_modelo(v_id);
      ELSE
        PERFORM public._imp_recomputar_precos_modelo(v_id);
      END IF;
      v_mudou := true;
    END IF;
  END IF;

  -- =========================================================================
  -- Variantes: adiciona por (cor, apelido) as que faltam (não recria o que já existe).
  -- Ordem nova = max(ordem) + 1 (respeita UNIQUE(produto, ordem)).
  -- =========================================================================
  IF _tipo = 'revenda' THEN
    SELECT COALESCE(MAX(ordem), -1) INTO v_max_ordem FROM produto_acabado_variantes WHERE produto_acabado_id = v_id;
  ELSE
    SELECT COALESCE(MAX(ordem), -1) INTO v_max_ordem FROM produto_importado_variantes WHERE produto_importado_id = v_id;
  END IF;

  FOR r IN SELECT e FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) e
           WHERE NULLIF(e->>'cor_id','') IS NOT NULL
  LOOP
    v_cor := (r->>'cor_id')::uuid;
    v_apelido := NULLIF(r->>'cor_apelido_id','')::uuid;

    IF _tipo = 'revenda' THEN
      SELECT id INTO v_var_id FROM produto_acabado_variantes
        WHERE produto_acabado_id = v_id AND cor_id = v_cor AND cor_apelido_id IS NOT DISTINCT FROM v_apelido
        LIMIT 1;
    ELSE
      SELECT id INTO v_var_id FROM produto_importado_variantes
        WHERE produto_importado_id = v_id AND cor_id = v_cor AND cor_apelido_id IS NOT DISTINCT FROM v_apelido
        LIMIT 1;
    END IF;

    IF NOT FOUND THEN
      v_max_ordem := v_max_ordem + 1;
      IF _tipo = 'revenda' THEN
        INSERT INTO produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, cor_id, cor_apelido_id, peso, qtd)
        VALUES (v_tenant, v_id, v_max_ordem, v_cor, v_apelido,
                COALESCE(NULLIF(r->>'peso','')::numeric, 0), COALESCE(NULLIF(r->>'qtd','')::int, 0));
      ELSE
        INSERT INTO produto_importado_variantes (tenant_id, produto_importado_id, ordem, cor_id, cor_apelido_id, peso, qtd)
        VALUES (v_tenant, v_id, v_max_ordem, v_cor, v_apelido,
                COALESCE(NULLIF(r->>'peso','')::numeric, 0), COALESCE(NULLIF(r->>'qtd','')::int, 0));
      END IF;
      v_novas := v_novas + 1;
    END IF;
  END LOOP;

  -- =========================================================================
  -- Card-espelho em modelos (o que faz o produto aparecer no Planejamento). Só cria se ainda
  -- não existe — os _core são idempotentes (RAISE se já tem card), então guardamos aqui.
  -- A Linha ja esta gravada no produto ACIMA; _criar_card_*_core herda `linha_id` do produto.
  -- =========================================================================
  IF _tipo = 'revenda' THEN
    SELECT modelo_id INTO v_existe_modelo FROM produtos_acabados WHERE id = v_id;
    IF v_existe_modelo IS NULL THEN
      v_modelo_id := public._criar_card_produto_acabado_core(v_id);
    ELSE
      v_modelo_id := v_existe_modelo;
    END IF;
  ELSE
    SELECT modelo_id INTO v_existe_modelo FROM produtos_importados WHERE id = v_id;
    IF v_existe_modelo IS NULL THEN
      v_modelo_id := public._criar_card_produto_importado_core(v_id);
    ELSE
      v_modelo_id := v_existe_modelo;
    END IF;
  END IF;

  -- NCM, Keywords e (Fase B) preco anterior/dimensoes/titulo/descricao moram no CARD (modelos), nao nos produtos. So gravam quando a
  -- chave vem com valor: ausente/vazia = MANTEM o do card. 1 UPDATE so, e so se algo de fato muda; o UPDATE de modelos dispara os
  -- gatilhos normais - trava da Integracao (42501 integracao_travado: <campo>), gate S5 do preco anterior (42501 sem a secao
  -- criacao_planejamento:preco_venda), CHECK >= 0 das dimensoes - e NADA disso e engolido (sobe como esta; a linha vira erro no relato).
  IF v_modelo_id IS NOT NULL AND (v_ncm IS NOT NULL OR v_kw IS NOT NULL OR v_pa IS NOT NULL OR v_peso IS NOT NULL OR v_comp IS NOT NULL
                                  OR v_larg IS NOT NULL OR v_alt IS NOT NULL OR v_titulo IS NOT NULL OR v_desc IS NOT NULL) THEN
    UPDATE modelos SET
      ncm = COALESCE(v_ncm, ncm), keywords = COALESCE(v_kw, keywords),
      preco_anterior = COALESCE(v_pa, preco_anterior), peso_kg = COALESCE(v_peso, peso_kg),
      comprimento_cm = COALESCE(v_comp, comprimento_cm), largura_cm = COALESCE(v_larg, largura_cm), altura_cm = COALESCE(v_alt, altura_cm),
      titulo_pagina = COALESCE(v_titulo, titulo_pagina), descricao_produto = COALESCE(v_desc, descricao_produto)
      WHERE id = v_modelo_id AND tenant_id = v_tenant
        AND (ncm IS DISTINCT FROM COALESCE(v_ncm, ncm) OR keywords IS DISTINCT FROM COALESCE(v_kw, keywords)
             OR preco_anterior IS DISTINCT FROM COALESCE(v_pa, preco_anterior) OR peso_kg IS DISTINCT FROM COALESCE(v_peso, peso_kg)
             OR comprimento_cm IS DISTINCT FROM COALESCE(v_comp, comprimento_cm) OR largura_cm IS DISTINCT FROM COALESCE(v_larg, largura_cm)
             OR altura_cm IS DISTINCT FROM COALESCE(v_alt, altura_cm) OR titulo_pagina IS DISTINCT FROM COALESCE(v_titulo, titulo_pagina)
             OR descricao_produto IS DISTINCT FROM COALESCE(v_desc, descricao_produto));
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n > 0 THEN v_mudou := true; END IF;
  END IF;

  -- [importar fase B] PRECO do comprado = preco FIXO no produto, pelo MESMO _core do salvar_precos_fixo_produto_* (liga a GUC
  -- app.preco_comprado_sistema e recomputa o card; o card ja existe aqui). So toca o canal que veio preenchido E difere do preco
  -- atual do card (reimportar a mesma planilha nao troca markup por preco fixo calado). O _core NAO tem o portao de permissao (ele
  -- mora no wrapper): confere-se aqui, por canal (varejo = preco_venda, atacado = preco_atacado; super admin passa; 42501 sobe).
  IF v_modelo_id IS NOT NULL AND (v_preco_varejo IS NOT NULL OR v_preco_atacado IS NOT NULL) THEN
    SELECT preco_venda, preco_atacado INTO v_card_venda, v_card_atac FROM modelos WHERE id = v_modelo_id AND tenant_id = v_tenant;
    v_tocar_v := v_preco_varejo IS NOT NULL AND round(v_preco_varejo, 2) IS DISTINCT FROM round(v_card_venda, 2);
    v_tocar_a := v_preco_atacado IS NOT NULL AND round(v_preco_atacado, 2) IS DISTINCT FROM round(v_card_atac, 2);
    IF v_tocar_v AND NOT public._pode_editar_preco('criacao_planejamento:preco_venda') THEN
      RAISE EXCEPTION 'sem_permissao_pagina: criacao_planejamento:preco_venda' USING errcode = '42501';
    END IF;
    IF v_tocar_a AND NOT public._pode_editar_preco('criacao_planejamento:preco_atacado') THEN
      RAISE EXCEPTION 'sem_permissao_pagina: criacao_planejamento:preco_atacado' USING errcode = '42501';
    END IF;
    IF v_tocar_v OR v_tocar_a THEN
      IF _tipo = 'revenda' THEN
        PERFORM public._salvar_precos_fixo_produto_acabado_core(v_id, v_tocar_a, v_preco_atacado, v_tocar_v, v_preco_varejo);
      ELSE
        PERFORM public._salvar_precos_fixo_produto_importado_core(v_id, v_tocar_a, v_preco_atacado, v_tocar_v, v_preco_varejo);
      END IF;
      v_mudou := true;
    END IF;
  END IF;

  -- ação final p/ o relatório
  IF v_acao <> 'criado' THEN
    v_acao := CASE WHEN v_novas > 0 OR v_mudou THEN 'complementado' ELSE 'inalterado' END;
  END IF;

  RETURN jsonb_build_object('produto_id', v_id, 'modelo_id', v_modelo_id, 'acao', v_acao, 'variantes_novas', v_novas);
END $function$;

-- Minor 2: _custo_recalcular_modelos (corpo vivo + AND m.custo_fechado_em IS NULL no SELECT travado).
CREATE OR REPLACE FUNCTION public._custo_recalcular_modelos(_tenant uuid, _ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- [custo-servidor C1] grava o custo previsto derivado dos modelos INTERNOS da loja em _ids (linhas do BOM + as 5 colunas de
-- modelos), so onde muda (IS DISTINCT FROM: modelo sem mudanca nao sobe o rev). Devolve quantos modelos mudaram.
-- R1: trava os modelos em ORDER BY id antes de escrever (dois recalculos do mesmo card nunca se cruzam em ordem diferente).
-- RC4a: liga app.custo_sistema='on' (os gatilhos da fila e o trg_modelo_custo_derivado deixam passar) e RESTAURA o valor
-- anterior no fim; se algo falhar, o rollback do sub-bloco de quem chamou desfaz a GUC junto.
DECLARE
  v_ant text := coalesce(current_setting('app.custo_sistema', true), '');
  v_ids uuid[];
  v_n integer := 0;
BEGIN
  IF _tenant IS NULL OR _ids IS NULL OR cardinality(_ids) = 0 THEN
    RETURN 0;
  END IF;
  SELECT array_agg(x.id ORDER BY x.id) INTO v_ids
    FROM (SELECT m.id FROM public.modelos m
           WHERE m.id = ANY (_ids) AND m.tenant_id = _tenant AND m.origem = 'interno'
             -- [fechamento 11.8 / Minor 2] card de custo FECHADO nao recalcula custo nem pela fila (fecha o TOCTOU: fechou depois de enfileirar).
             AND m.custo_fechado_em IS NULL
           ORDER BY m.id
             FOR NO KEY UPDATE) x;
  IF v_ids IS NULL THEN
    RETURN 0;
  END IF;
  PERFORM set_config('app.custo_sistema', 'on', true);
  WITH c AS MATERIALIZED (
    SELECT * FROM public._custo_calcular(_tenant, v_ids)
  ), ut AS (
    UPDATE public.modelo_tecidos t SET custo_previsto = c.custo
      FROM c WHERE c.tabela = 'modelo_tecidos' AND t.id = c.id AND t.custo_previsto IS DISTINCT FROM c.custo
    RETURNING t.id
  ), ua AS (
    UPDATE public.modelo_aviamentos t SET custo_previsto = c.custo
      FROM c WHERE c.tabela = 'modelo_aviamentos' AND t.id = c.id AND t.custo_previsto IS DISTINCT FROM c.custo
    RETURNING t.id
  ), ue AS (
    UPDATE public.modelo_etiquetas t SET custo_previsto = c.custo
      FROM c WHERE c.tabela = 'modelo_etiquetas' AND t.id = c.id AND t.custo_previsto IS DISTINCT FROM c.custo
    RETURNING t.id
  ), um AS (
    UPDATE public.modelos m
       SET custo_peca_previsto = round(c.custo, 2),
           custo_tecido_total = c.tecido,
           custo_forro_total = c.forro,
           custo_entretela_total = c.entretela,
           custo_aviamento_total = c.aviamento
      FROM c
     WHERE c.tabela = 'modelos' AND m.id = c.id
       AND (m.custo_peca_previsto, m.custo_tecido_total, m.custo_forro_total, m.custo_entretela_total, m.custo_aviamento_total)
           IS DISTINCT FROM (round(c.custo, 2), c.tecido, c.forro, c.entretela, c.aviamento)
    RETURNING m.id
  )
  SELECT count(*) INTO v_n FROM um;
  PERFORM set_config('app.custo_sistema', v_ant, true);
  RETURN v_n;
END;
$function$;

-- Pos-condicao: as 2 funcoes mudaram de md5, seguem DEFINER e trazem as barras/filtro.
DO $pos$
DECLARE
  d_ipl text := pg_get_functiondef('public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)'::regprocedure);
  d_crm text := pg_get_functiondef('public._custo_recalcular_modelos(uuid,uuid[])'::regprocedure);
BEGIN
  IF md5(d_ipl) = 'f9519d83ec575b857dd41e63cd5a81f2' OR md5(d_crm) = '89c502499b65b52964a03b0ad5856138' THEN
    RAISE EXCEPTION 'fechamento 11.8: alguma funcao nao mudou de md5' USING ERRCODE = 'P0001';
  END IF;
  IF d_ipl !~ '_custo_fechado_barra\(v_existe_modelo, true\)'
     OR d_ipl !~ '_pa_recomputar_precos_modelo\(v_id\)'
     OR d_ipl !~ '_imp_recomputar_precos_modelo\(v_id\)'
     OR d_ipl !~ 'SECURITY DEFINER' THEN
    RAISE EXCEPTION 'fechamento 11.8: importar_produto_linha sem as barras do complementar' USING ERRCODE = 'P0001';
  END IF;
  IF d_crm !~ 'custo_fechado_em IS NULL' OR d_crm !~ 'SECURITY DEFINER' THEN
    RAISE EXCEPTION 'fechamento 11.8: _custo_recalcular_modelos sem o filtro de custo fechado' USING ERRCODE = 'P0001';
  END IF;
END $pos$;

COMMIT;
