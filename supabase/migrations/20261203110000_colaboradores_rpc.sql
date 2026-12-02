-- Equipe do modelo DINAMICA (Cronograma & Pilotos) - Task 2: o Salvar do card grava `_colaboradores` + helper do card NOVO.
--   * _salvar_modelo_colaboradores_core(_modelo_id, _linhas): estado COMPLETO da equipe do card (modelo_colaboradores). Trava o card
--     (advisory 'cad:modelo_id:', a 1a chave da ordem unica de travas, como o _core da M.O.), valida tudo ANTES de escrever
--     (tipo nao vazio = P0001 'tipo_vazio'; colaborador de outra loja = P0001 'colaborador_loja_diferente'; ASCII), e grava
--     `ordem` = indice no array (0-based). So escreve se mudou (mesmos valores e ordem 0..n-1) - salvar sem mudanca nao sobe o rev.
--     EXECUTE revogado de PUBLIC/anon/authenticated (inv. 9).
--   * salvar_colaboradores_iniciais(_modelo_id, _linhas): wrapper DEFINER p/ card NOVO (login + modulo criacao + pagina Planejamento OU
--     Desenvolvimento + _core). EXECUTE p/ authenticated/service_role.
--   * salvar_card_planejamento ganha o 11o arg `_colaboradores jsonb DEFAULT NULL` (mesma mecanica do `_mo`: NULLIF 'null', checagem de
--     lista, PERFORM do _core) e as 7 chaves de equipe (modelista_id, piloteiro1..3_id, data_piloto1..3) SAEM da lista fechada do
--     header (data_desenho_tecnico/data_aprovacao/observacoes_tecnicas FICAM). Assinatura nova = a de 10 args e DROPADA (senao a chamada de
--     10 args ficaria ambigua com a de 11 que tem DEFAULT); o ACL volta igual (authenticated + service_role, sem PUBLIC/anon).
-- Texto novo = pg_get_functiondef VIVO + SO: assinatura (+1 arg), 7 itens do c_header_ok, NULLIF/checagem de lista/bloco 7b do _colaboradores.
-- md5 de ANTES (10 args): bcbfdaf96e665f8fb3f019f277ce3d1a | md5 de DEPOIS (11 args): d3df4b2fb98307a8d55f7e4544dcfb20
-- Banco ANTES do site: site velho + banco novo = Salvar que mande modelista/piloteiro no header leva P0001 header_campo_invalido.
-- Volta: supabase/rollback/20261203110000_colaboradores_rpc_down.sql (devolve a RPC de 10 args e dropa as 2 funcoes novas).
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guard$
DECLARE v_md5 text;
BEGIN
  IF to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)') IS NOT NULL THEN
    v_md5 := md5(pg_get_functiondef('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure));
    IF v_md5 <> 'bcbfdaf96e665f8fb3f019f277ce3d1a' THEN
      RAISE EXCEPTION 'colaboradores_rpc: salvar_card_planejamento (10 args) divergente do esperado (md5 %) - nada foi gravado', v_md5 USING ERRCODE = 'P0001';
    END IF;
  ELSIF to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'colaboradores_rpc: salvar_card_planejamento nao encontrada' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.modelo_colaboradores') IS NULL THEN
    RAISE EXCEPTION 'colaboradores_rpc: tabela modelo_colaboradores ausente (aplique 20261203100000 antes)' USING ERRCODE = 'P0001';
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION public._salvar_modelo_colaboradores_core(_modelo_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  r jsonb;
  v_i integer := 0;
  v_cid_txt text;
  v_cid uuid;
  v_tipo text;
  v_data_txt text;
  v_cids uuid[] := ARRAY[]::uuid[];
  v_tipos text[] := ARRAY[]::text[];
  v_datas date[] := ARRAY[]::date[];
  v_cids_old uuid[];
  v_tipos_old text[];
  v_datas_old date[];
  v_ords_old integer[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado: login' USING ERRCODE = '42501';
  END IF;
  -- Posse do card: a loja do usuario (o super admin atua na loja do card). Sem oraculo: inexistente e de outra loja = mesma recusa.
  SELECT m.tenant_id INTO v_tenant
    FROM public.modelos m
   WHERE m.id = _modelo_id
     AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin());
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  -- Chave do card ANTES de tocar as linhas (a mesma 1a chave da ordem unica de travas: serializa com o Salvar/Enviar a Explosao).
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  IF jsonb_typeof(_linhas) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'colaboradores_invalidos: esperado uma lista' USING ERRCODE = 'P0001';
  END IF;

  -- 1) valida e le o payload inteiro ANTES de escrever (ordem = posicao no array, 0-based)
  FOR r IN SELECT x FROM jsonb_array_elements(_linhas) AS e(x) LOOP
    IF jsonb_typeof(r) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'colaboradores_invalidos: linha % com formato invalido', v_i USING ERRCODE = 'P0001';
    END IF;
    v_tipo := btrim(COALESCE(r->>'tipo', ''));
    IF v_tipo = '' THEN
      RAISE EXCEPTION 'tipo_vazio' USING ERRCODE = 'P0001';
    END IF;
    v_cid := NULL;
    v_cid_txt := NULLIF(btrim(COALESCE(r->>'colaborador_id', '')), '');
    IF v_cid_txt IS NOT NULL THEN
      IF v_cid_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'colaborador_invalido' USING ERRCODE = 'P0001';
      END IF;
      v_cid := v_cid_txt::uuid;
      IF NOT EXISTS (SELECT 1 FROM public.colaboradores c WHERE c.id = v_cid AND c.tenant_id = v_tenant) THEN
        RAISE EXCEPTION 'colaborador_loja_diferente' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    v_data_txt := NULLIF(btrim(COALESCE(r->>'data', '')), '');
    v_cids := array_append(v_cids, v_cid);
    v_tipos := array_append(v_tipos, v_tipo);
    v_datas := array_append(v_datas, v_data_txt::date);
    v_i := v_i + 1;
  END LOOP;

  -- 2) estado completo, mas SO escreve se mudou (mesmos valores E ordem 0..n-1: salvar sem mudanca nao sobe o rev nem recria as linhas)
  SELECT COALESCE(array_agg(mc.colaborador_id ORDER BY mc.ordem, mc.id), ARRAY[]::uuid[]),
         COALESCE(array_agg(mc.tipo ORDER BY mc.ordem, mc.id), ARRAY[]::text[]),
         COALESCE(array_agg(mc.data ORDER BY mc.ordem, mc.id), ARRAY[]::date[]),
         COALESCE(array_agg(mc.ordem ORDER BY mc.ordem, mc.id), ARRAY[]::integer[])
    INTO v_cids_old, v_tipos_old, v_datas_old, v_ords_old
    FROM public.modelo_colaboradores mc
   WHERE mc.modelo_id = _modelo_id;
  IF v_cids_old IS NOT DISTINCT FROM v_cids
     AND v_tipos_old IS NOT DISTINCT FROM v_tipos
     AND v_datas_old IS NOT DISTINCT FROM v_datas
     AND v_ords_old IS NOT DISTINCT FROM ARRAY(SELECT g FROM generate_series(0, cardinality(v_cids) - 1) AS g) THEN
    RETURN;
  END IF;

  DELETE FROM public.modelo_colaboradores WHERE modelo_id = _modelo_id;
  INSERT INTO public.modelo_colaboradores (tenant_id, modelo_id, colaborador_id, tipo, data, ordem)
  SELECT v_tenant, _modelo_id, u.c, u.t, u.d, (u.o - 1)::integer
    FROM unnest(v_cids, v_tipos, v_datas) WITH ORDINALITY AS u(c, t, d, o)
   ORDER BY u.o;
END
$function$;

REVOKE EXECUTE ON FUNCTION public._salvar_modelo_colaboradores_core(uuid,jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.salvar_colaboradores_iniciais(_modelo_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado: login' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  -- posse do card, validacao e gravacao ficam no _core (mesmo caminho do Salvar do card)
  PERFORM public._salvar_modelo_colaboradores_core(_modelo_id, _linhas);
END
$function$;

REVOKE EXECUTE ON FUNCTION public.salvar_colaboradores_iniciais(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_colaboradores_iniciais(uuid,jsonb) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb);

CREATE OR REPLACE FUNCTION public.salvar_card_planejamento(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb DEFAULT NULL::jsonb)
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
  _colaboradores := NULLIF(_colaboradores, 'null'::jsonb);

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
  IF _colaboradores IS NOT NULL AND jsonb_typeof(_colaboradores) <> 'array' THEN
    RAISE EXCEPTION 'colaboradores_invalidos: esperado uma lista' USING ERRCODE = 'P0001';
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

  -- 7b. equipe do card (colaborador + tipo + data; estado completo). Ausente/null = mantem; lista vazia = esvazia a equipe.
  IF _colaboradores IS NOT NULL THEN
    PERFORM public._salvar_modelo_colaboradores_core(_modelo_id, _colaboradores);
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
$function$;
REVOKE EXECUTE ON FUNCTION public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb) TO authenticated, service_role;

DO $post$
BEGIN
  IF md5(pg_get_functiondef('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure)) <> 'd3df4b2fb98307a8d55f7e4544dcfb20' THEN
    RAISE EXCEPTION 'colaboradores_rpc: salvar_card_planejamento nao ficou com o texto esperado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'colaboradores_rpc: a assinatura de 10 args ainda existe' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('anon', 'public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.salvar_colaboradores_iniciais(uuid,jsonb)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('anon', 'public.salvar_colaboradores_iniciais(uuid,jsonb)'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'colaboradores_rpc: grants de authenticated/anon fora do esperado' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._salvar_modelo_colaboradores_core(uuid,jsonb)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._salvar_modelo_colaboradores_core(uuid,jsonb)'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'colaboradores_rpc: _salvar_modelo_colaboradores_core executavel por anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
END
$post$;

NOTIFY pgrst, 'reload schema';
COMMIT;
