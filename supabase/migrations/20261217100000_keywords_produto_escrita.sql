-- Keywords por produto (SEO) - Task 1: ESCRITA.
-- Hoje Keywords existe so em tenant_config.keywords (loja). Passa a existir tambem `modelos.keywords` por produto:
-- NULL = herda AO VIVO o padrao da loja (nunca gravar o padrao como copia). A LEITURA (retrato da Integracao / Export)
-- e a migration seguinte (20261217110000), nao esta aqui.
--   * coluna nova modelos.keywords text (nullable; ADD COLUMN sem DEFAULT = so catalogo, ms)
--   * salvar_card_planejamento: 'keywords' entra na lista fechada do _header (UPDATE dinamico ja grava qualquer chave aceita;
--     `{keywords:null}` limpa via jsonb_populate_record)
--   * exportar_salvar_produtos: 'keywords' na lista fechada/texto; grava nullif(btrim(v),'') (vazio = NULL = herda)
--   * fn_integracao_trava_modelos: Keywords marcado no retrato trava a mudanca da coluna (42501 integracao_travado: keywords)
-- Cada CREATE OR REPLACE = texto vivo (pg_get_functiondef) + SO a mudanca de keywords. Guarda: aceita o md5 de ANTES ou o
-- marcador desta migration (idempotente); divergente = P0001 e nada grava. Banco ANTES do site.
-- Trava: ADD COLUMN pega AccessExclusive em `modelos` por ms (lock_timeout 1500ms; 55P03 = nada mudou, rodar de novo).
-- md5 de ANTES: salvar_card_planejamento 5e076ef3 | exportar_salvar_produtos 72a6945a | fn_integracao_trava_modelos 6e98c10d
-- md5 de DEPOIS: salvar_card_planejamento bcbfdaf9 | exportar_salvar_produtos 3b898271 | fn_integracao_trava_modelos fe1a71ca
-- Volta: supabase/rollback/20261217100000_keywords_produto_escrita_down.sql (devolve os 3 textos; a coluna FICA).
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guard$
DECLARE v_md5 text; v_def text;
BEGIN
  v_def := pg_get_functiondef('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
  v_md5 := md5(v_def);
  IF v_md5 NOT IN ('5e076ef39182f7740c622c159f01b31c') AND position('keywords por produto' in v_def) = 0 THEN
    RAISE EXCEPTION 'keywords_produto: salvar_card_planejamento divergente do esperado (md5 %) - nada foi gravado', v_md5 USING ERRCODE = 'P0001';
  END IF;
  v_def := pg_get_functiondef('public.exportar_salvar_produtos(jsonb)'::regprocedure);
  v_md5 := md5(v_def);
  IF v_md5 NOT IN ('72a6945a510e13e11d9b64fe5a42c66a') AND position('keywords por produto' in v_def) = 0 THEN
    RAISE EXCEPTION 'keywords_produto: exportar_salvar_produtos divergente do esperado (md5 %) - nada foi gravado', v_md5 USING ERRCODE = 'P0001';
  END IF;
  v_def := pg_get_functiondef('public.fn_integracao_trava_modelos()'::regprocedure);
  v_md5 := md5(v_def);
  IF v_md5 NOT IN ('6e98c10d13c469a910c778f66354aac3') AND position('keywords por produto' in v_def) = 0 THEN
    RAISE EXCEPTION 'keywords_produto: fn_integracao_trava_modelos divergente do esperado (md5 %) - nada foi gravado', v_md5 USING ERRCODE = 'P0001';
  END IF;
END
$guard$;
DROP TABLE IF EXISTS pg_temp._kw_acl;
CREATE TEMP TABLE _kw_acl ON COMMIT DROP AS
  SELECT p.proname, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authz,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_x,
         has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc, p.proacl::text AS acl
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname IN ('salvar_card_planejamento', 'exportar_salvar_produtos', 'fn_integracao_trava_modelos');

ALTER TABLE public.modelos ADD COLUMN IF NOT EXISTS keywords text;
COMMENT ON COLUMN public.modelos.keywords IS 'Keywords (SEO) do produto. NULL = usa o padrao atual da loja (tenant_config.keywords).';

CREATE OR REPLACE FUNCTION public.salvar_card_planejamento(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- Colunas de modelos que o Salvar do Sheet grava (Draft de modelo-shared.ts + tecidos_planejados). Lista FECHADA.
  c_header_ok constant text[] := ARRAY[
    'nome','ref','estilista_id','linha_id','colecao','colecao_id','subcolecao','semana','mes_id','ano_id',
    'categoria_principal_id','subcategoria1_id','subcategoria2_id','origem','preco_venda','preco_atacado',
    'markup_editado','data_lancamento','tecidos_planejados','status_planejamento','croqui_url','desenho_tecnico_url',
    'fotos_modelo','fotos_referencia','observacoes_gerais','observacoes_mao_obra','versao','modelo_base_id','custo_simulado',
    'modelista_id','piloteiro1_id','piloteiro2_id','piloteiro3_id','data_piloto1','data_piloto2','data_piloto3',
    'data_desenho_tecnico','data_aprovacao','observacoes_tecnicas','motivo_cancelamento','ficha_medida_url',
    'descricao_produto','proporcoes','custos_adicionais','tamanho_tipo','titulo_pagina','peso_kg','comprimento_cm',
    'largura_cm','altura_cm','ncm','preco_anterior',
    'keywords' -- keywords por produto (NULL = herda o padrao da loja)
  ];
  v_tenant uuid;
  v_rev integer;
  v_ruins text;
  v_sets text;
  v_bom_inicial boolean;
  v_proporcoes jsonb;
  v_marcadas jsonb := '{}'::jsonb;
BEGIN
  -- 1. login, modulo e portoes de pagina (todos ANTES de qualquer escrita; sem oraculo: id inexistente e sem permissao
  --    dao o mesmo 42501 de pagina porque o portao vem antes da busca).
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');

  -- Posse do card (sem oraculo): o id de outra loja / inexistente e recusado AQUI, antes de qualquer leitura condicional do BOM
  -- (a RPC e DEFINER: sem este check o v_bom_inicial leria o BOM de qualquer loja e a pagina exigida variaria com ele).
  -- Sem trava aqui; o FOR UPDATE (uma vez so) vem no passo 2, depois das advisory.
  SELECT m.tenant_id INTO v_tenant
    FROM public.modelos m
   WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin());
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  -- JSON null (e nao so SQL NULL) tambem significa "bloco ausente".
  _header := NULLIF(_header, 'null'::jsonb);
  _bom := NULLIF(_bom, 'null'::jsonb);
  _etiquetas := NULLIF(_etiquetas, 'null'::jsonb);
  _cad := NULLIF(_cad, 'null'::jsonb);
  _mo := NULLIF(_mo, 'null'::jsonb);
  _grade_revenda := NULLIF(_grade_revenda, 'null'::jsonb);
  _revisao := NULLIF(_revisao, 'null'::jsonb);
  _flags := NULLIF(_flags, 'null'::jsonb);

  IF _header IS NOT NULL AND jsonb_typeof(_header) <> 'object' THEN
    RAISE EXCEPTION 'header_invalido: esperado um objeto' USING ERRCODE = 'P0001';
  END IF;
  IF _flags IS NOT NULL AND jsonb_typeof(_flags) <> 'object' THEN
    RAISE EXCEPTION 'flags_invalido: esperado um objeto' USING ERRCODE = 'P0001';
  END IF;

  -- [F5] "BOM inicial" (card novo/sem ficha) = modelo SEM tecidos E SEM aviamentos. MESMO criterio de antes (o `_bom`
  -- ja usava este), agora computado tambem quando so `_etiquetas` vem, para os DOIS blocos usarem a mesma regra.
  -- ⚠️ NAO conta insumos de proposito: um card interno recem-criado nasce com os "insumos padrao" da loja (R2) mas sem
  -- tecido — contar insumos classificaria esse card normal como "nao-inicial" e exigiria Desenvolvimento para quem tem
  -- so Planejamento montar o 1o BOM/insumo (regressao). Sem tecido/aviamento = ainda em planejamento = inicial.
  IF _bom IS NOT NULL OR _etiquetas IS NOT NULL THEN
    v_bom_inicial := NOT (EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
                          OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id));
  END IF;

  -- Portoes por bloco = os dos wrappers que a tela chamava antes.
  IF _bom IS NOT NULL THEN
    IF jsonb_typeof(_bom) <> 'object'
       OR jsonb_typeof(_bom->'tecidos') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_bom->'aviamentos') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_bom->'grades') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'bom_invalido: esperado tecidos, aviamentos e grades (listas)' USING ERRCODE = 'P0001';
    END IF;
    IF v_bom_inicial THEN
      PERFORM public._seg_exige_pagina('criacao_desenvolvimento', 'criacao_planejamento');
    ELSE
      PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
    END IF;
  END IF;
  IF _etiquetas IS NOT NULL THEN
    IF jsonb_typeof(_etiquetas) <> 'array' THEN
      RAISE EXCEPTION 'etiquetas_invalidas: esperado uma lista' USING ERRCODE = 'P0001';
    END IF;
    -- [F5] insumos do card novo/vazio (Duplicar) aceitam Planejamento; card ja com ficha segue exigindo Desenvolvimento.
    IF v_bom_inicial THEN
      PERFORM public._seg_exige_pagina('criacao_desenvolvimento', 'criacao_planejamento');
    ELSE
      PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
    END IF;
  END IF;
  IF _cad IS NOT NULL THEN
    IF jsonb_typeof(_cad) <> 'object'
       OR jsonb_typeof(_cad->'tecidos') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_cad->'grades') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_cad->'aviamentos') IS DISTINCT FROM 'array'
       OR jsonb_typeof(_cad->'etiquetas') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'cad_invalido: esperado tecidos, grades, aviamentos e etiquetas (listas)' USING ERRCODE = 'P0001';
    END IF;
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
  END IF;
  IF _mo IS NOT NULL THEN
    IF jsonb_typeof(_mo) <> 'array' THEN
      RAISE EXCEPTION 'mo_invalida: esperado uma lista' USING ERRCODE = 'P0001';
    END IF;
    IF NOT (public.user_can_edit('criacao_planejamento') AND public._pode_ver_custos()) THEN
      RAISE EXCEPTION 'mao_obra_sem_permissao: editar criacao_planejamento e ver custos' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF _grade_revenda IS NOT NULL THEN
    IF jsonb_typeof(_grade_revenda) <> 'array' THEN
      RAISE EXCEPTION 'grade_invalida: esperado uma lista' USING ERRCODE = 'P0001';
    END IF;
    IF NOT public.tenant_module_enabled('produto_acabado') THEN
      RAISE EXCEPTION 'Módulo Produto Acabado (Revenda) não habilitado para esta loja' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF _revisao IS NOT NULL AND jsonb_typeof(_revisao) <> 'object' THEN
    RAISE EXCEPTION 'revisao_invalida: esperado um objeto' USING ERRCODE = 'P0001';
  END IF;

  -- Cabecalho: so colunas da lista fechada.
  IF _header IS NOT NULL THEN
    SELECT string_agg(k, ',' ORDER BY k) INTO v_ruins
      FROM jsonb_object_keys(_header) AS k
     WHERE k <> ALL (c_header_ok);
    IF v_ruins IS NOT NULL THEN
      RAISE EXCEPTION 'header_campo_invalido: %', v_ruins USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- 2. travas na ORDEM UNICA (card -> CAD -> linha de modelos) e trava otimista. A posse do card ja foi conferida no passo 1
  --    (antes de qualquer leitura de BOM), entao nao se toma trava de id alheio.
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;

  SELECT m.rev INTO v_rev FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;
  IF _rev_base IS NOT NULL AND v_rev IS DISTINCT FROM _rev_base THEN
    RAISE EXCEPTION 'conflito_versao: card' USING ERRCODE = 'P0409';
  END IF;

  -- 3. cabecalho (so as chaves presentes; o merge/omissao por permissao e decidido pela tela, como antes).
  IF _header IS NOT NULL AND _header <> '{}'::jsonb THEN
    SELECT string_agg(format('%1$I = r.%1$I', k), ', ') INTO v_sets FROM jsonb_object_keys(_header) AS k;
    EXECUTE format(
      'UPDATE public.modelos m SET %s FROM jsonb_populate_record(NULL::public.modelos, $1) r WHERE m.id = $2', v_sets)
      USING _header, _modelo_id;
  END IF;

  -- 4. BOM (rev ja conferido acima: _rev_base => NULL no _core)
  IF _bom IS NOT NULL THEN
    PERFORM public._salvar_modelo_bom_core(_modelo_id, _bom->'tecidos', _bom->'aviamentos', _bom->'grades', NULL);
  END IF;

  -- 5. insumos/etiquetas (diff do estado completo)
  IF _etiquetas IS NOT NULL THEN
    PERFORM public._salvar_etiquetas_modelo_core(_modelo_id, _etiquetas);
  END IF;

  -- 6. CAD (proporcoes ausentes = mantem as do card, nunca zera)
  IF _cad IS NOT NULL THEN
    IF jsonb_typeof(_cad->'proporcoes') = 'object' THEN
      v_proporcoes := _cad->'proporcoes';
    ELSE
      SELECT COALESCE(m.proporcoes, '{}'::jsonb) INTO v_proporcoes FROM public.modelos m WHERE m.id = _modelo_id;
    END IF;
    PERFORM public._salvar_cad_completo_core(
      _modelo_id, _cad->'tecidos', _cad->'grades', _cad->'aviamentos', _cad->'etiquetas', v_proporcoes,
      _cad->>'observacoes_molde', NULLIF(_cad->>'data_previsao_corte', '')::date);
  END IF;

  -- 7. mao de obra por servico (estado completo)
  IF _mo IS NOT NULL THEN
    PERFORM public._salvar_modelo_servico_mo_core(_modelo_id, _mo);
  END IF;

  -- 8. grade da revenda
  IF _grade_revenda IS NOT NULL THEN
    PERFORM public._salvar_grade_revenda_core(_modelo_id, _grade_revenda, NULL);
  END IF;

  -- 9. #Erro nas etapas seguintes (so o que o BOM gravado mudou)
  IF _revisao IS NOT NULL THEN
    v_marcadas := public.marcar_revisao_por_mudanca(
      _modelo_id,
      COALESCE((_revisao->>'grade')::boolean, false),
      COALESCE((_revisao->>'consumo')::boolean, false),
      COALESCE((_revisao->>'aviamentos')::boolean, false));
  END IF;

  -- 10. rev atual (o processador adiado do custo pode somar 1 no COMMIT: a tela releia se precisar do rev final)
  SELECT m.rev INTO v_rev FROM public.modelos m WHERE m.id = _modelo_id;
  RETURN jsonb_build_object('modelo_id', _modelo_id, 'rev', v_rev, 'revisao_marcada', COALESCE(v_marcadas, '{}'::jsonb));
END
$function$
;
CREATE OR REPLACE FUNCTION public.exportar_salvar_produtos(_itens jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_itens jsonb := coalesce(_itens, '[]'::jsonb);
  -- lista fechada: colunas de modelos que a grade pode gravar (qualquer outra = campo desconhecido)
  v_chaves_ok text[] := ARRAY['nome', 'preco_venda', 'preco_atacado', 'preco_anterior', 'peso_kg', 'ncm', 'titulo_pagina',
                              'descricao_produto', 'comprimento_cm', 'largura_cm', 'altura_cm', 'subcolecao',
                              'categoria_principal_id', 'subcategoria1_id', 'subcategoria2_id', 'colecao', 'colecao_id', 'linha_id',
                              'keywords'];  -- keywords por produto
  v_txt text[] := ARRAY['nome', 'ncm', 'titulo_pagina', 'descricao_produto', 'subcolecao', 'colecao', 'keywords'];
  v_num text[] := ARRAY['preco_venda', 'preco_atacado', 'preco_anterior', 'peso_kg', 'comprimento_cm', 'largura_cm', 'altura_cm'];
  v_ids text[] := ARRAY['categoria_principal_id', 'subcategoria1_id', 'subcategoria2_id', 'colecao_id', 'linha_id'];
  m public.modelos%ROWTYPE;
  r record;
  v_c jsonb;
  v_k text;
  v_v text;
  v_ok boolean;
  v_out jsonb := '[]'::jsonb;
  v_rev integer;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'exportar_sem_loja' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._seg_exige_pagina('exportar_dados', 'criacao_planejamento', 'criacao_desenvolvimento');

  IF jsonb_typeof(v_itens) <> 'array' OR jsonb_array_length(v_itens) > 50 THEN
    RAISE EXCEPTION 'Envie no maximo 50 produtos por vez.' USING ERRCODE = 'P0001';
  END IF;
  -- modelo_id de cada item: string com cara de uuid (o MESMO formato que o cast ::uuid aceita), ANTES de qualquer cast
  IF jsonb_array_length(v_itens) > 0
     AND (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'modelo_id') IS DISTINCT FROM 'string'
                                       OR NOT (e.x ->> 'modelo_id' ~* '^(\{[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}|[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})$'))
            FROM jsonb_array_elements(v_itens) AS e(x)) > 0 THEN
    RAISE EXCEPTION 'Envie o modelo_id de cada produto.' USING ERRCODE = 'P0001';
  END IF;
  -- produto repetido (comparado por ::uuid): o DISTINCT ON abaixo tornaria o recorte nao-deterministico
  IF jsonb_array_length(v_itens) > 0 AND (SELECT count(*) FROM jsonb_array_elements(v_itens) AS e(x)) <>
     (SELECT count(DISTINCT (e.x ->> 'modelo_id')::uuid) FROM jsonb_array_elements(v_itens) AS e(x)) THEN
    RAISE EXCEPTION 'Produto repetido na lista - envie cada produto uma vez so.' USING ERRCODE = 'P0001';
  END IF;
  -- rev, quando presente e nao-null: numero inteiro dentro do range de int32 (sem 22P02/22003 cru)
  IF (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'rev') NOT IN ('null')
                                  AND (jsonb_typeof(e.x -> 'rev') <> 'number'
                                       OR (e.x -> 'rev')::text::numeric NOT BETWEEN -2147483648 AND 2147483647
                                       OR trunc((e.x -> 'rev')::text::numeric) <> (e.x -> 'rev')::text::numeric))
        FROM jsonb_array_elements(v_itens) AS e(x)
       WHERE e.x ? 'rev') > 0 THEN
    RAISE EXCEPTION 'A revisao (rev) precisa ser um numero inteiro.' USING ERRCODE = 'P0001';
  END IF;
  -- LISTA FECHADA para TODOS os itens, antes de qualquer escrita: campos tem de ser objeto e so com chaves da lista
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_itens) AS e(x)
              WHERE e.x ? 'campos'
                AND (jsonb_typeof(e.x -> 'campos') <> 'object'
                     OR EXISTS (SELECT 1 FROM jsonb_object_keys(e.x -> 'campos') AS k(k) WHERE k.k <> ALL(v_chaves_ok)))) THEN
    RAISE EXCEPTION 'exportar_campo_desconhecido' USING ERRCODE = 'P0001';
  END IF;

  FOR r IN
    SELECT DISTINCT ON ((e.x ->> 'modelo_id')::uuid) (e.x ->> 'modelo_id')::uuid AS modelo_id,
           (e.x ->> 'rev')::numeric::integer AS rev_base, coalesce(e.x -> 'campos', '{}'::jsonb) AS campos
      FROM jsonb_array_elements(v_itens) AS e(x)
     ORDER BY (e.x ->> 'modelo_id')::uuid
  LOOP
    v_c := r.campos;
    IF NOT EXISTS (SELECT 1 FROM jsonb_object_keys(v_c)) THEN
      CONTINUE;  -- item sem campo nenhum: pulado por inteiro (sem lock, sem rev, sem linha no relato)
    END IF;

    SELECT * INTO m FROM public.modelos x WHERE x.id = r.modelo_id AND x.tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', 'nao_encontrado_nesta_loja');
      CONTINUE;
    END IF;
    IF m.rev IS DISTINCT FROM r.rev_base THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'conflito');
      CONTINUE;
    END IF;

    BEGIN  -- sub-savepoint por item: uma trava/validacao recusa SO este item (relato parcial)
      -- ---- validacoes de valor (como integracao_salvar), tudo P0001 em PT-ASCII ANTES do UPDATE ----
      IF EXISTS (SELECT 1 FROM jsonb_each(v_c) AS e(key, value)
                  WHERE e.key = ANY(v_txt) AND jsonb_typeof(e.value) NOT IN ('string', 'null')) THEN
        RAISE EXCEPTION 'Valor de texto invalido.' USING ERRCODE = 'P0001';
      END IF;
      IF v_c ? 'nome' AND nullif(btrim(coalesce(v_c ->> 'nome', '')), '') IS NULL THEN
        RAISE EXCEPTION 'O nome nao pode ficar vazio.' USING ERRCODE = 'P0001';
      END IF;
      IF (v_c ? 'nome' AND length(btrim(v_c ->> 'nome')) > 255) OR (v_c ? 'colecao' AND length(btrim(coalesce(v_c ->> 'colecao', ''))) > 255) THEN
        RAISE EXCEPTION 'Texto muito longo (maximo 255 caracteres).' USING ERRCODE = 'P0001';
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_each(v_c) AS e(key, value) WHERE e.key = ANY(v_num)
                  AND NOT CASE WHEN jsonb_typeof(e.value) = 'null' THEN true
                               WHEN jsonb_typeof(e.value) = 'number' THEN (e.value #>> '{}')::numeric >= 0
                               ELSE false END) THEN
        RAISE EXCEPTION 'Valor numerico invalido (use numero maior ou igual a zero).' USING ERRCODE = 'P0001';
      END IF;
      -- numero fora da escala da coluna (numeric(10,3) peso; (10,2) medidas; (12,2) preco anterior/atacado) = P0001, nunca 22003 cru;
      -- preco_venda nao tem escala fixa: mesma faixa de negocio do molde (10^10)
      IF EXISTS (SELECT 1 FROM jsonb_each(v_c) AS e(key, value)
                  WHERE jsonb_typeof(e.value) = 'number'
                    AND ((e.key = 'peso_kg' AND abs(round((e.value #>> '{}')::numeric, 3)) >= 10.0 ^ (10 - 3))
                      OR (e.key IN ('comprimento_cm', 'largura_cm', 'altura_cm')
                          AND abs(round((e.value #>> '{}')::numeric, 2)) >= 10.0 ^ (10 - 2))
                      OR (e.key IN ('preco_anterior', 'preco_atacado', 'preco_venda')
                          AND abs(round((e.value #>> '{}')::numeric, 2)) >= 10.0 ^ (12 - 2)))) THEN
        RAISE EXCEPTION 'Valor numerico fora da faixa permitida para este campo.' USING ERRCODE = 'P0001';
      END IF;
      -- ids de taxonomia/colecao/linha: null/'' limpa; senao uuid valido E DESTA loja (a FK nao garante o tenant)
      FOR v_k IN SELECT k.k FROM jsonb_object_keys(v_c) AS k(k) WHERE k.k = ANY(v_ids) ORDER BY 1 LOOP
        IF jsonb_typeof(v_c -> v_k) = 'null' OR (v_c ->> v_k) = '' THEN
          CONTINUE;
        END IF;
        IF jsonb_typeof(v_c -> v_k) <> 'string'
           OR NOT ((v_c ->> v_k) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN
          RAISE EXCEPTION 'Identificador invalido em %.', v_k USING ERRCODE = 'P0001';
        END IF;
        v_v := v_c ->> v_k;
        v_ok := CASE v_k
          WHEN 'categoria_principal_id' THEN EXISTS (SELECT 1 FROM public.categorias_produto t WHERE t.id = v_v::uuid AND t.tenant_id = v_tenant)
          WHEN 'subcategoria1_id' THEN EXISTS (SELECT 1 FROM public.subcategorias1_produto t WHERE t.id = v_v::uuid AND t.tenant_id = v_tenant)
          WHEN 'subcategoria2_id' THEN EXISTS (SELECT 1 FROM public.subcategorias2_produto t WHERE t.id = v_v::uuid AND t.tenant_id = v_tenant)
          WHEN 'colecao_id' THEN EXISTS (SELECT 1 FROM public.colecoes t WHERE t.id = v_v::uuid AND t.tenant_id = v_tenant)
          WHEN 'linha_id' THEN EXISTS (SELECT 1 FROM public.linhas t WHERE t.id = v_v::uuid AND t.tenant_id = v_tenant)
          ELSE false END;
        IF NOT v_ok THEN
          RAISE EXCEPTION 'Valor nao encontrado nesta loja em %.', v_k USING ERRCODE = 'P0001';
        END IF;
      END LOOP;

      -- ---- UPDATE: so as chaves enviadas (CASE WHEN v_c ? 'col'); as TRAVAS do servidor (gatilhos) recusam sozinhas ----
      UPDATE public.modelos SET
        nome = CASE WHEN v_c ? 'nome' THEN btrim(v_c ->> 'nome') ELSE nome END,
        preco_venda = CASE WHEN v_c ? 'preco_venda' THEN (v_c ->> 'preco_venda')::numeric ELSE preco_venda END,
        preco_atacado = CASE WHEN v_c ? 'preco_atacado' THEN (v_c ->> 'preco_atacado')::numeric ELSE preco_atacado END,
        preco_anterior = CASE WHEN v_c ? 'preco_anterior' THEN (v_c ->> 'preco_anterior')::numeric ELSE preco_anterior END,
        peso_kg = CASE WHEN v_c ? 'peso_kg' THEN (v_c ->> 'peso_kg')::numeric ELSE peso_kg END,
        ncm = CASE WHEN v_c ? 'ncm' THEN nullif(btrim(coalesce(v_c ->> 'ncm', '')), '') ELSE ncm END,
        titulo_pagina = CASE WHEN v_c ? 'titulo_pagina' THEN nullif(btrim(coalesce(v_c ->> 'titulo_pagina', '')), '') ELSE titulo_pagina END,
        descricao_produto = CASE WHEN v_c ? 'descricao_produto' THEN nullif(btrim(coalesce(v_c ->> 'descricao_produto', '')), '') ELSE descricao_produto END,
        -- keywords por produto: vazio/espacos = NULL (volta a herdar o padrao da loja)
        keywords = CASE WHEN v_c ? 'keywords' THEN nullif(btrim(coalesce(v_c ->> 'keywords', '')), '') ELSE keywords END,
        comprimento_cm = CASE WHEN v_c ? 'comprimento_cm' THEN (v_c ->> 'comprimento_cm')::numeric ELSE comprimento_cm END,
        largura_cm = CASE WHEN v_c ? 'largura_cm' THEN (v_c ->> 'largura_cm')::numeric ELSE largura_cm END,
        altura_cm = CASE WHEN v_c ? 'altura_cm' THEN (v_c ->> 'altura_cm')::numeric ELSE altura_cm END,
        subcolecao = CASE WHEN v_c ? 'subcolecao' THEN nullif(btrim(coalesce(v_c ->> 'subcolecao', '')), '') ELSE subcolecao END,
        categoria_principal_id = CASE WHEN v_c ? 'categoria_principal_id' THEN nullif(v_c ->> 'categoria_principal_id', '')::uuid ELSE categoria_principal_id END,
        subcategoria1_id = CASE WHEN v_c ? 'subcategoria1_id' THEN nullif(v_c ->> 'subcategoria1_id', '')::uuid ELSE subcategoria1_id END,
        subcategoria2_id = CASE WHEN v_c ? 'subcategoria2_id' THEN nullif(v_c ->> 'subcategoria2_id', '')::uuid ELSE subcategoria2_id END,
        colecao = CASE WHEN v_c ? 'colecao' THEN nullif(btrim(coalesce(v_c ->> 'colecao', '')), '') ELSE colecao END,
        colecao_id = CASE WHEN v_c ? 'colecao_id' THEN nullif(v_c ->> 'colecao_id', '')::uuid ELSE colecao_id END,
        linha_id = CASE WHEN v_c ? 'linha_id' THEN nullif(v_c ->> 'linha_id', '')::uuid ELSE linha_id END
      WHERE id = r.modelo_id AND tenant_id = v_tenant;
      SELECT x.rev INTO v_rev FROM public.modelos x WHERE x.id = r.modelo_id;
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'salvo', 'rev_novo', v_rev);
    EXCEPTION
      -- SO as travas/validacoes esperadas (42501 permissao/trava; P0001 validacao/trava de negocio). Nada de WHEN OTHERS:
      -- erro de infra (55P03, 40P01, 23xxx, 53xxx...) propaga e aborta a chamada em vez de virar "erro do item".
      WHEN SQLSTATE '42501' OR SQLSTATE 'P0001' THEN
        v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', left(SQLERRM, 200));
    END;
  END LOOP;
  RETURN v_out;
END
$function$
;
CREATE OR REPLACE FUNCTION public.fn_integracao_trava_modelos()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_campos text[];
BEGIN
  SELECT ip.campos INTO v_campos FROM public.integracao_produtos ip
   WHERE ip.modelo_id = OLD.id AND ip.estado IN ('integravel', 'integrado');
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  -- B2 / m085: o "Tamanho em" forma as sublinhas — trava SEMPRE
  IF NEW.tamanho_tipo IS DISTINCT FROM OLD.tamanho_tipo THEN
    RAISE EXCEPTION 'integracao_travado: tamanho_tipo' USING ERRCODE = '42501';
  END IF;
  IF 'nome' = ANY(v_campos) AND NEW.nome IS DISTINCT FROM OLD.nome THEN
    RAISE EXCEPTION 'integracao_travado: nome' USING ERRCODE = '42501';
  END IF;
  IF 'ref_sku' = ANY(v_campos) AND NEW.ref IS DISTINCT FROM OLD.ref THEN
    RAISE EXCEPTION 'integracao_travado: ref_sku' USING ERRCODE = '42501';
  END IF;
  IF 'preco_anterior' = ANY(v_campos) AND NEW.preco_anterior IS DISTINCT FROM OLD.preco_anterior THEN
    RAISE EXCEPTION 'integracao_travado: preco_anterior' USING ERRCODE = '42501';
  END IF;
  IF 'preco_venda' = ANY(v_campos) AND NEW.preco_venda IS DISTINCT FROM OLD.preco_venda THEN
    RAISE EXCEPTION 'integracao_travado: preco_venda' USING ERRCODE = '42501';
  END IF;
  IF 'peso' = ANY(v_campos) AND NEW.peso_kg IS DISTINCT FROM OLD.peso_kg THEN
    RAISE EXCEPTION 'integracao_travado: peso' USING ERRCODE = '42501';
  END IF;
  IF 'ncm' = ANY(v_campos) AND NEW.ncm IS DISTINCT FROM OLD.ncm THEN
    RAISE EXCEPTION 'integracao_travado: ncm' USING ERRCODE = '42501';
  END IF;
  IF 'titulo' = ANY(v_campos) AND NEW.titulo_pagina IS DISTINCT FROM OLD.titulo_pagina THEN
    RAISE EXCEPTION 'integracao_travado: titulo' USING ERRCODE = '42501';
  END IF;
  -- keywords por produto: Keywords marcado no retrato trava a coluna propria do produto
  IF 'keywords' = ANY(v_campos) AND NEW.keywords IS DISTINCT FROM OLD.keywords THEN
    RAISE EXCEPTION 'integracao_travado: keywords' USING ERRCODE = '42501';
  END IF;
  IF ('descricao' = ANY(v_campos) OR 'metatag' = ANY(v_campos)) AND NEW.descricao_produto IS DISTINCT FROM OLD.descricao_produto THEN
    RAISE EXCEPTION 'integracao_travado: descricao' USING ERRCODE = '42501';
  END IF;
  IF 'comprimento' = ANY(v_campos) AND NEW.comprimento_cm IS DISTINCT FROM OLD.comprimento_cm THEN
    RAISE EXCEPTION 'integracao_travado: comprimento' USING ERRCODE = '42501';
  END IF;
  IF 'largura' = ANY(v_campos) AND NEW.largura_cm IS DISTINCT FROM OLD.largura_cm THEN
    RAISE EXCEPTION 'integracao_travado: largura' USING ERRCODE = '42501';
  END IF;
  IF 'altura' = ANY(v_campos) AND NEW.altura_cm IS DISTINCT FROM OLD.altura_cm THEN
    RAISE EXCEPTION 'integracao_travado: altura' USING ERRCODE = '42501';
  END IF;
  IF 'foto' = ANY(v_campos) AND NEW.fotos_modelo IS DISTINCT FROM OLD.fotos_modelo THEN
    RAISE EXCEPTION 'integracao_travado: foto' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$function$
;

-- pos-condicoes
DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos'
                    AND column_name = 'keywords' AND data_type = 'text' AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'keywords_produto: coluna modelos.keywords ausente' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure)) <> 'bcbfdaf96e665f8fb3f019f277ce3d1a' THEN
    RAISE EXCEPTION 'keywords_produto: salvar_card_planejamento nao ficou com o texto esperado' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef('public.exportar_salvar_produtos(jsonb)'::regprocedure)) <> '3b8982712d3af485bc4718fd3e7d013c' THEN
    RAISE EXCEPTION 'keywords_produto: exportar_salvar_produtos nao ficou com o texto esperado' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef('public.fn_integracao_trava_modelos()'::regprocedure)) <> 'fe1a71cad4d112c7b5cad403dea4d098' THEN
    RAISE EXCEPTION 'keywords_produto: fn_integracao_trava_modelos nao ficou com o texto esperado' USING ERRCODE = 'P0001';
  END IF;
END
$post$;
DO $post$
BEGIN
  IF (SELECT count(*) FROM _kw_acl) <> 3 THEN RAISE EXCEPTION 'keywords_produto: ACL de antes nao capturada' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM _kw_acl a JOIN pg_proc p ON p.proname = a.proname JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
              WHERE p.proacl::text IS DISTINCT FROM a.acl) THEN
    RAISE EXCEPTION 'keywords_produto: ACL mudou' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.exportar_salvar_produtos(jsonb)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('anon', 'public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('anon', 'public.exportar_salvar_produtos(jsonb)'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'keywords_produto: grants de authenticated/anon fora do esperado' USING ERRCODE = 'P0001';
  END IF;
END
$post$;
DROP TABLE pg_temp._kw_acl;

NOTIFY pgrst, 'reload schema';
COMMIT;
