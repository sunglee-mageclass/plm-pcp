-- Importar dados - Fase B (reimportar a planilha do Exportar), Task 0 (BANCO): as 2 RPCs de linha passam a GRAVAR os campos de catalogo
-- que a planilha do Export traz e a importacao ignorava. Mesma assinatura (CREATE OR REPLACE; ACL e portao `_seg_exige_pagina('importar')`
-- intactos); chamada SEM as chaves novas = comportamento do 45o (todas opcionais no jsonb do _cabecalho).
--
--   * importar_modelo_linha (interno), `_cabecalho` aceita (criar E complementar): preco_anterior, peso_kg, comprimento_cm, largura_cm,
--     altura_cm, titulo_pagina, descricao_produto, ncm (ncm tambem faltava no modelo). preco_venda/preco_atacado seguem como estao
--     (INSERT sem gate; UPDATE passa pelo fn_modelo_preco_venda_gate).
--   * importar_produto_linha (revenda/importado), `_cabecalho` aceita: preco_anterior, comprimento_cm, largura_cm, altura_cm, titulo_pagina,
--     descricao_produto (UPDATE direto no CARD espelho `modelos`; ncm/keywords ja iam) e **modelo_peso_kg** (peso do CARD; `peso_kg` no
--     cabecalho do IMPORTADO continua sendo o peso do PRODUTO, logistica - por isso a chave propria) + **preco_varejo** / **preco_atacado**
--     (PRECO FIXO no produto, via _salvar_precos_fixo_produto_acabado/importado_core; o recompute grava o preco do card).
--   Regra geral: chave ausente/vazia = MANTEM (nunca apaga). Preco do comprado: vazio ou 0 = nao mexe; igual ao preco atual do card
--   (arredondado a 2 casas) = nao mexe (reimportar a mesma planilha nao troca markup por preco fixo); o gate de permissao de preco e
--   conferido AQUI por canal (varejo = criacao_planejamento:preco_venda, atacado = criacao_planejamento:preco_atacado; o _core nao tem
--   o portao, ele mora no wrapper) - sem permissao: 42501 sem_permissao_pagina: <chave>.
--   NADA e engolido: gate S5 do preco anterior, trava da Integracao (42501 integracao_travado: <campo>), CHECK >= 0 das dimensoes (23514)
--   sobem como estao; a transacao da chamada desfaz tudo (a linha vira erro no relato).
--   `acao` do produto passa a 'complementado' tambem quando so os campos do card/preco mudam (antes so quando entravam variantes).
--
-- ============================== ACCEPTED-MD5 (guarda) ===============================================
--   public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean) ANTES f5191b6d75758dd93bd6b2aa5e27ccb0  DEPOIS f9519d83ec575b857dd41e63cd5a81f2
--   public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)      ANTES c49bef6bcbdd2135fb8490be4ca68f34  DEPOIS 11f11d747f9062fa5b6c44e5d4a6b34c
--   Outro texto de ANTES -> P0001 e nada muda. Reaplicar (DEPOIS ja vivo) = no-op.
-- ===================================================================================================
-- Trava: so catalogo (CREATE OR REPLACE de 2 funcoes; sem DDL de tabela/DROP/TRIGGER/POLICY; nada em auth/storage). lock_timeout 1500ms;
-- 55P03 = nada mudou, rodar de novo. Mesma assinatura: sem NOTIFY de schema necessario (enviado mesmo assim, inofensivo).
-- Inverso: supabase/rollback/20261219100000_importar_campos_produto_modelo_down.sql (CREATE OR REPLACE dos textos de antes).
-- Ordem LIFO: esta migration vem DEPOIS da 20261218100000 (e da 20261218110000); no inverso, rode este _down ANTES do da 20261218100000.
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo> (nunca -1). NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).

SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v_p regprocedure := to_regprocedure('public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)');
  v_m regprocedure := to_regprocedure('public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)');
  v_md5 text;
BEGIN
  IF v_p IS NULL OR v_m IS NULL THEN
    RAISE EXCEPTION 'importar_campos: importar_produto_linha/importar_modelo_linha (assinaturas da 20261218100000) nao existem - aplicar 20261218100000 antes' USING ERRCODE = 'P0001';
  END IF;
  v_md5 := md5(pg_get_functiondef(v_p));
  IF v_md5 NOT IN ('f5191b6d75758dd93bd6b2aa5e27ccb0', 'f9519d83ec575b857dd41e63cd5a81f2') THEN
    RAISE EXCEPTION 'importar_campos: importar_produto_linha com texto inesperado (md5 %) - outra frente mexeu; conferir antes de aplicar', v_md5 USING ERRCODE = 'P0001';
  END IF;
  v_md5 := md5(pg_get_functiondef(v_m));
  IF v_md5 NOT IN ('c49bef6bcbdd2135fb8490be4ca68f34', '11f11d747f9062fa5b6c44e5d4a6b34c') THEN
    RAISE EXCEPTION 'importar_campos: importar_modelo_linha com texto inesperado (md5 %) - outra frente mexeu; conferir antes de aplicar', v_md5 USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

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

CREATE OR REPLACE FUNCTION public.importar_modelo_linha(_cabecalho jsonb, _grades jsonb, _alvo_id uuid DEFAULT NULL::uuid, _criar_novo boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_id uuid;
  v_nome text;
  v_categoria uuid;
  v_sub1 uuid;
  v_sub2 uuid;
  v_colecao uuid;
  v_linha uuid;
  v_mes uuid;
  v_ano uuid;
  v_existe_id uuid;
  v_kw text;
  -- [importar fase B] campos de catalogo (chave ausente/vazia = MANTEM; no INSERT, ausente = NULL).
  v_ncm text;
  v_pa numeric;
  v_peso numeric;
  v_comp numeric;
  v_larg numeric;
  v_alt numeric;
  v_titulo text;
  v_desc text;
  g jsonb;
  v_grades jsonb;
  v_grade_total numeric;
  v_has_value boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant — operação não permitida' USING errcode = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo Criação não habilitado para esta loja' USING errcode = '42501';
  END IF;
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR importar.
  PERFORM public._seg_exige_pagina('importar');

  -- [importar duplicatas] alvo escolhido e "criar novo" sao excludentes.
  IF _alvo_id IS NOT NULL AND COALESCE(_criar_novo, false) THEN
    RAISE EXCEPTION 'import_alvo_invalido: modelo' USING errcode = 'P0001';
  END IF;

  v_nome := NULLIF(btrim(_cabecalho->>'nome'), '');
  IF v_nome IS NULL THEN RAISE EXCEPTION 'Informe o nome do modelo.' USING errcode = 'P0001'; END IF;

  v_categoria := NULLIF(_cabecalho->>'categoria_principal_id','')::uuid;
  v_sub1      := NULLIF(_cabecalho->>'subcategoria1_id','')::uuid;
  v_sub2      := NULLIF(_cabecalho->>'subcategoria2_id','')::uuid;
  v_colecao   := NULLIF(_cabecalho->>'colecao_id','')::uuid;
  v_linha     := NULLIF(_cabecalho->>'linha_id','')::uuid;
  v_mes       := NULLIF(_cabecalho->>'mes_id','')::uuid;
  v_ano       := NULLIF(_cabecalho->>'ano_id','')::uuid;
  v_kw        := NULLIF(btrim(_cabecalho->>'keywords'), '');
  v_ncm       := NULLIF(btrim(_cabecalho->>'ncm'), '');
  v_pa        := NULLIF(btrim(_cabecalho->>'preco_anterior'), '')::numeric;
  v_peso      := NULLIF(btrim(_cabecalho->>'peso_kg'), '')::numeric;
  v_comp      := NULLIF(btrim(_cabecalho->>'comprimento_cm'), '')::numeric;
  v_larg      := NULLIF(btrim(_cabecalho->>'largura_cm'), '')::numeric;
  v_alt       := NULLIF(btrim(_cabecalho->>'altura_cm'), '')::numeric;
  v_titulo    := NULLIF(btrim(_cabecalho->>'titulo_pagina'), '');
  v_desc      := NULLIF(btrim(_cabecalho->>'descricao_produto'), '');

  -- [importar duplicatas] no COMPLEMENTAR (_alvo_id) a categoria e opcional: celula vazia nao apaga.
  IF _alvo_id IS NULL AND v_categoria IS NULL THEN
    RAISE EXCEPTION 'Informe a categoria do modelo.' USING errcode = 'P0001';
  END IF;

  -- IDOR do cabeçalho: cada FK tem de ser da MESMA loja.
  IF v_categoria IS NOT NULL AND NOT EXISTS (SELECT 1 FROM categorias_produto c WHERE c.id = v_categoria AND c.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Categoria não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_sub1 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM subcategorias1_produto s WHERE s.id = v_sub1 AND s.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Subcategoria 1 não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_sub2 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM subcategorias2_produto s WHERE s.id = v_sub2 AND s.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Subcategoria 2 não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_colecao IS NOT NULL AND NOT EXISTS (SELECT 1 FROM colecoes cc WHERE cc.id = v_colecao AND cc.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Coleção não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_linha IS NOT NULL AND NOT EXISTS (SELECT 1 FROM linhas l WHERE l.id = v_linha AND l.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Linha não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_mes IS NOT NULL AND NOT EXISTS (SELECT 1 FROM meses m WHERE m.id = v_mes AND m.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Mês não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_ano IS NOT NULL AND NOT EXISTS (SELECT 1 FROM anos a WHERE a.id = v_ano AND a.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Ano não pertence à loja.' USING errcode = 'P0001';
  END IF;

  IF _alvo_id IS NOT NULL THEN
    -- [importar duplicatas] COMPLEMENTA o modelo escolhido: so interno e da loja (outra loja/origem/inexistente = mesma recusa).
    SELECT id INTO v_existe_id FROM modelos
      WHERE id = _alvo_id AND tenant_id = v_tenant AND origem = 'interno';
    IF v_existe_id IS NULL THEN
      RAISE EXCEPTION 'import_alvo_invalido: modelo' USING errcode = 'P0001';
    END IF;
    -- So as chaves PRESENTES e NAO VAZIAS mudam (celula vazia nao apaga). O NOME NAO muda nunca no complementar (Ruling R3:
    -- o nome da planilha so vale ao CRIAR; o item existente mantem o seu). A grade NAO e reescrita e os insumos padrao da loja
    -- NAO sao reaplicados (o card ja existe). Sem GUC nova: o UPDATE passa pelos gatilhos normais de modelos (preco de venda/
    -- atacado exigem a permissao de preco do chamador - 42501 sobe como esta; trava da Integracao idem). So grava se algo
    -- de fato muda (evita subir o rev/updated_at a toa ao reimportar a mesma planilha).
    UPDATE modelos SET
      categoria_principal_id = COALESCE(v_categoria, categoria_principal_id),
      subcategoria1_id       = COALESCE(v_sub1, subcategoria1_id),
      subcategoria2_id       = COALESCE(v_sub2, subcategoria2_id),
      colecao_id             = COALESCE(v_colecao, colecao_id),
      subcolecao             = COALESCE(NULLIF(btrim(_cabecalho->>'subcolecao'), ''), subcolecao),
      semana                 = COALESCE(NULLIF(btrim(_cabecalho->>'semana'), ''), semana),
      mes_id                 = COALESCE(v_mes, mes_id),
      ano_id                 = COALESCE(v_ano, ano_id),
      linha_id               = COALESCE(v_linha, linha_id),
      preco_venda            = COALESCE(NULLIF(_cabecalho->>'preco_venda','')::numeric, preco_venda),
      preco_atacado          = COALESCE(NULLIF(_cabecalho->>'preco_atacado','')::numeric, preco_atacado),
      keywords               = COALESCE(v_kw, keywords),
      ncm                    = COALESCE(v_ncm, ncm),
      preco_anterior         = COALESCE(v_pa, preco_anterior),
      peso_kg                = COALESCE(v_peso, peso_kg),
      comprimento_cm         = COALESCE(v_comp, comprimento_cm),
      largura_cm             = COALESCE(v_larg, largura_cm),
      altura_cm              = COALESCE(v_alt, altura_cm),
      titulo_pagina          = COALESCE(v_titulo, titulo_pagina),
      descricao_produto      = COALESCE(v_desc, descricao_produto)
    WHERE id = v_existe_id AND tenant_id = v_tenant
      AND (categoria_principal_id, subcategoria1_id, subcategoria2_id, colecao_id, subcolecao, semana, mes_id, ano_id,
           linha_id, preco_venda, preco_atacado, keywords, ncm, preco_anterior, peso_kg, comprimento_cm, largura_cm, altura_cm,
           titulo_pagina, descricao_produto)
          IS DISTINCT FROM
          (COALESCE(v_categoria, categoria_principal_id), COALESCE(v_sub1, subcategoria1_id),
           COALESCE(v_sub2, subcategoria2_id), COALESCE(v_colecao, colecao_id),
           COALESCE(NULLIF(btrim(_cabecalho->>'subcolecao'), ''), subcolecao),
           COALESCE(NULLIF(btrim(_cabecalho->>'semana'), ''), semana),
           COALESCE(v_mes, mes_id), COALESCE(v_ano, ano_id), COALESCE(v_linha, linha_id),
           COALESCE(NULLIF(_cabecalho->>'preco_venda','')::numeric, preco_venda),
           COALESCE(NULLIF(_cabecalho->>'preco_atacado','')::numeric, preco_atacado),
           COALESCE(v_kw, keywords), COALESCE(v_ncm, ncm), COALESCE(v_pa, preco_anterior), COALESCE(v_peso, peso_kg),
           COALESCE(v_comp, comprimento_cm), COALESCE(v_larg, largura_cm), COALESCE(v_alt, altura_cm),
           COALESCE(v_titulo, titulo_pagina), COALESCE(v_desc, descricao_produto));
    RETURN jsonb_build_object('modelo_id', v_existe_id, 'acao', 'complementado');
  END IF;

  -- Sem alvo e sem "criar novo": so cria NOVOS - se ja existe modelo interno de mesmo nome, PULA (como antes).
  -- Com "criar novo" (decisao da pessoa) o INSERT vem mesmo com nome igual.
  IF NOT COALESCE(_criar_novo, false) THEN
    SELECT id INTO v_existe_id FROM modelos
      WHERE tenant_id = v_tenant AND origem = 'interno'
        AND public._import_nome_norm(nome) = public._import_nome_norm(v_nome)
      ORDER BY created_at LIMIT 1;
    IF v_existe_id IS NOT NULL THEN
      RETURN jsonb_build_object('modelo_id', v_existe_id, 'acao', 'inalterado');
    END IF;
  END IF;

  -- CRIAR o card (INSERT direto; origem interno; fica no Planejamento — ordem_criacao_enviada=false).
  INSERT INTO modelos (
    tenant_id, nome, origem, categoria_principal_id, subcategoria1_id, subcategoria2_id,
    colecao_id, subcolecao, semana, mes_id, ano_id, linha_id,
    preco_venda, preco_atacado, keywords,
    ncm, preco_anterior, peso_kg, comprimento_cm, largura_cm, altura_cm, titulo_pagina, descricao_produto
  ) VALUES (
    v_tenant, v_nome, 'interno', v_categoria, v_sub1, v_sub2,
    v_colecao, NULLIF(_cabecalho->>'subcolecao',''), NULLIF(_cabecalho->>'semana',''),
    v_mes, v_ano, v_linha,
    NULLIF(_cabecalho->>'preco_venda','')::numeric,
    NULLIF(_cabecalho->>'preco_atacado','')::numeric,
    v_kw,
    v_ncm, v_pa, v_peso, v_comp, v_larg, v_alt, v_titulo, v_desc
  ) RETURNING id INTO v_id;

  -- Grade (opcional): materializa em modelo_grades (variante 1). Mesma regra do BOM core: só grava
  -- quando grade_total>0 ou algum valor>0. O resto do BOM o usuário monta no Desenvolvimento.
  IF jsonb_typeof(_grades) = 'array' THEN
    FOR g IN SELECT value FROM jsonb_array_elements(_grades) LOOP
      v_grades := COALESCE(g->'grades', '{}'::jsonb);
      v_grade_total := COALESCE((g->>'grade_total')::numeric, 0);
      v_has_value := false;
      IF v_grade_total > 0 THEN
        v_has_value := true;
      ELSIF jsonb_typeof(v_grades) = 'object' THEN
        SELECT EXISTS(SELECT 1 FROM jsonb_each_text(v_grades) WHERE NULLIF(value,'')::numeric > 0) INTO v_has_value;
      END IF;
      IF v_has_value THEN
        INSERT INTO modelo_grades (modelo_id, variante_numero, grades, grade_total)
        VALUES (v_id, COALESCE((g->>'variante_numero')::int, 1), v_grades, v_grade_total);
      END IF;
    END LOOP;
  END IF;

  -- [urg R2] insumos padrao da loja (P-306 B): o card interno criado pela importacao nasce com a lista da Config da Loja na
  -- secao Insumos (re-validada; nunca derruba a importacao - ver _insumos_padrao_aplicar).
  PERFORM public._insumos_padrao_aplicar(v_id);

  RETURN jsonb_build_object('modelo_id', v_id, 'acao', 'criado');
END $function$;

-- ACL (invariante 9): CREATE OR REPLACE mantem o ACL (mesma assinatura); reafirma por seguranca: sem PUBLIC/anon; authenticated + service_role.
REVOKE ALL ON FUNCTION public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.importar_modelo_linha(jsonb,jsonb,uuid,boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.importar_modelo_linha(jsonb,jsonb,uuid,boolean) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.importar_modelo_linha(jsonb,jsonb,uuid,boolean) TO authenticated, service_role;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid, p.proname FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)'), to_regprocedure('public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)')) LOOP
    IF has_function_privilege('anon', r.oid, 'EXECUTE') OR has_function_privilege('public', r.oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'importar_campos: pos-condicao - anon/PUBLIC executa %', r.proname USING ERRCODE = 'P0001';
    END IF;
    IF NOT (has_function_privilege('authenticated', r.oid, 'EXECUTE') AND has_function_privilege('service_role', r.oid, 'EXECUTE')) THEN
      RAISE EXCEPTION 'importar_campos: pos-condicao - authenticated/service_role sem EXECUTE em %', r.proname USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF md5(pg_get_functiondef(to_regprocedure('public.importar_produto_linha(jsonb,jsonb,text,uuid,boolean)'))) <> 'f9519d83ec575b857dd41e63cd5a81f2'
     OR md5(pg_get_functiondef(to_regprocedure('public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)'))) <> '11f11d747f9062fa5b6c44e5d4a6b34c' THEN
    RAISE EXCEPTION 'importar_campos: pos-condicao - md5 do texto gravado diverge do esperado' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
