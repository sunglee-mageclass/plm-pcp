-- Inverso (FREIO sem trava de tabela) de supabase/migrations/20261231999930_exp_trava_etapas_anteriores.sql:
--   as 7 funcoes redefinidas (_explosao_check_rev, reverter_corte_tecido, salvar_cq, salvar_card_planejamento, salvar_cad_completo, salvar_modelo_bom, aplicar_simulacao_modelo) voltam ao texto de ANTES (md5 no cabecalho da ida);
--   fn_exp_trava_servico, fn_exp_trava_origem, fn_exp_trava_devolucao, fn_exp_trava_modelo_etiquetas e _exp_trava_exigir ficam no texto NEUTRO (nao recusam nada; os gatilhos devolvem a linha - DELETE devolve OLD, nunca NULL);
--   os 4 gatilhos e as outras 4 funcoes FICAM (inertes: ninguem mais as chama). Nenhum dado muda; o que ja foi gravado fica como esta.
-- PORTA DE MAO UNICA: as 4 auxiliares ficam no texto DEPOIS; se alguem mudar uma delas, a ida (e este arquivo) passam a recusar - gere de novo.
-- Guarda: as 7 no texto de ANTES ou no DEPOIS (idempotente), as 5 neutralizaveis no DEPOIS ou NEUTRO ou ausentes, as 4 auxiliares no DEPOIS ou ausentes; outro texto = recusa (P0001 exptrava999930_down).
-- Trava: nenhuma de tabela (CREATE OR REPLACE FUNCTION so mexe no catalogo). Qualquer hora.
-- Ordem (LIFO): SITE primeiro, depois ESTE, depois os inversos das outras frentes (S3b, Mod T1, S3c, 999730 e B5 (20261103148000) recusam enquanto a 999930 esta viva).
-- Limpeza completa (opcional, horario calmo): 20261231999930_exp_trava_etapas_anteriores_down_drop.sql (DROP TRIGGER x4 + DROP FUNCTION x9).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  g record;
BEGIN
  FOR g IN SELECT * FROM (VALUES
      ('public._explosao_check_rev(uuid,integer)', '8ebef8fdeafdc55fcb6d8616cd9b58c7', '1bd0939e819ce56b20e0293c0c0fff41'),
      ('public.reverter_corte_tecido(uuid)', '4d396d24df2de754981e39eac12a64ac', 'e9b3a66b51f9577375ae8ea3bfb61e1b'),
      ('public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)', 'a8a4e3897521959ed703a3ed3334d2a1', '39f735a448ccb699eb45eaa91e7dbeff'),
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', '16e639b95b1c66c3d6120a4b951c0256', 'd16a2ec820a573aef6733206c234a98f'),
      ('public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', 'eba98c3bed577eedfdb5aad91a8a9b50', '88d3b04bbe4202faa879cbf067e0f06e'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '52dea1d74aefeb293904fb22782ed541', '938a4ee6b9bf021f3452247481858931'),
      ('public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)', '6c8c12d01dcc19b38c2a81c25c895c45', 'ccb7fcd2da333d659ed5aaa910081c43')
    ) AS t(sig, antes, depois) LOOP
    IF to_regprocedure(g.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(g.sig)));
      IF v NOT IN (g.antes, g.depois) THEN
        RAISE EXCEPTION 'exptrava999930_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes (nada foi mudado)', g.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  FOR g IN SELECT * FROM (VALUES
      ('public.fn_exp_trava_servico()', '2d851747dc2690a3ec146203be7ce557', '8691626bedca81cf94f26edf42fb9092'),
      ('public.fn_exp_trava_origem()', 'ecdf55da2a3749234a2e73b4a508b6ca', '390b298625c9051c7cac20cdb6b81747'),
      ('public.fn_exp_trava_devolucao()', '2b31e4aa78a12595ffe26bf3c9dc1e7c', '873153c64011cceee12e2af91af18cf9'),
      ('public._exp_trava_exigir(uuid)', '2178200d3c0f53ad3a010f10db0e0965', '0494e9904fbcca6ffcb07497d0b65d9b'),
      ('public.fn_exp_trava_modelo_etiquetas()', 'a4983f012c4b4240e17c9661ec6bcf92', '5556c47548ddb903a69ee9ed1f296cc6')
    ) AS t(sig, depois, neutro) LOOP
    IF to_regprocedure(g.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(g.sig)));
      IF v NOT IN (g.depois, g.neutro) THEN
        RAISE EXCEPTION 'exptrava999930_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes (nada foi mudado)', g.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  FOR g IN SELECT * FROM (VALUES
      ('public._exp_recebimento_confirmado_origem(uuid,text)', '58beddd1940403be95449d803ea38e4c'),
      ('public._exp_recebimento_confirmado(uuid)', '65ab9d9c61926309322768c8827fb248'),
      ('public._exp_pre_finalizado(uuid)', 'a4aa46ed1655062c1d5357ce7a7f3939'),
      ('public._exp_explosao_retrato(uuid)', '085e667ea022ba1f8eba489db2ad778f')
    ) AS t(sig, depois) LOOP
    IF to_regprocedure(g.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(g.sig)));
      IF v <> g.depois THEN
        RAISE EXCEPTION 'exptrava999930_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes (nada foi mudado)', g.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- a ACL das 7, para conferir no fim
  PERFORM set_config('app.exp_trava_acl_antes', (SELECT coalesce(jsonb_object_agg(p.oid::regprocedure::text, coalesce(p.proacl::text, '')), '{}'::jsonb)::text FROM pg_proc p WHERE p.oid = ANY (ARRAY[to_regprocedure('public._explosao_check_rev(uuid,integer)'), to_regprocedure('public.reverter_corte_tecido(uuid)'), to_regprocedure('public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)'), to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'), to_regprocedure('public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)'), to_regprocedure('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)'), to_regprocedure('public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)')])), true);
END
$guarda$;

DO $volta$
BEGIN
  IF to_regprocedure('public._explosao_check_rev(uuid,integer)') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public._explosao_check_rev(_cad_id uuid, _rev_base integer)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE v_rev int;
BEGIN
  IF _rev_base IS NULL THEN RETURN; END IF;
  SELECT rev INTO v_rev FROM public.cad WHERE id = _cad_id FOR UPDATE;
  IF v_rev IS DISTINCT FROM _rev_base THEN
    RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE='P0409';
  END IF;
END $function$$texto$;
  END IF;
  IF to_regprocedure('public.reverter_corte_tecido(uuid)') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public.reverter_corte_tecido(_cad_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_terceirizados OU producao_explosao.
  PERFORM public._seg_exige_pagina('producao_terceirizados', 'producao_explosao');
  PERFORM public._reverter_corte_tecido_core(_cad_id);
END $function$$texto$;
  END IF;
  IF to_regprocedure('public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public.salvar_cq(_cad_id uuid, _cq jsonb, _variantes jsonb, _reais jsonb, _confirmar boolean DEFAULT false, _rev_base jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('producao') THEN RAISE EXCEPTION 'Módulo producao não habilitado para esta loja' USING ERRCODE='42501'; END IF;
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_cq.
  PERFORM public._seg_exige_pagina('producao_cq');
  RETURN public._salvar_cq_core(_cad_id, _cq, _variantes, _reais, _confirmar, _rev_base);
END $function$$texto$;
  END IF;
  IF to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public.salvar_card_planejamento(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb DEFAULT NULL::jsonb)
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
    'markup_editado','data_lancamento','data_lancamento_real','tecidos_planejados','status_planejamento','croqui_url','desenho_tecnico_url',
    'fotos_modelo','fotos_referencia','observacoes_gerais','observacoes_mao_obra','versao','modelo_base_id','custo_simulado',
    'data_desenho_tecnico','data_aprovacao','observacoes_tecnicas','motivo_cancelamento','ficha_medida_url',
    'descricao_produto','proporcoes','custos_adicionais','tamanho_tipo','titulo_pagina','peso_kg','comprimento_cm',
    'largura_cm','altura_cm','ncm','preco_anterior',
    'keywords', -- keywords por produto (NULL = herda o padrao da loja)
    'lacrado', 'molde' -- status lacrado molde: Lacrado (boolean NOT NULL) e Molde (texto livre; vazio = NULL)
  ];
  v_tenant uuid;
  v_rev integer;
  v_ruins text;
  v_sets text;
  v_bom_inicial boolean;
  v_proporcoes jsonb;
  v_marcadas jsonb := '{}'::jsonb;
  v_obrig jsonb;
  v_e2_estado text;     -- [e2 grade] estado do produto ligado ao card: livre | oc | real (nulo = sem produto)
  v_e2_muda boolean;    -- [e2 grade] a grade enviada difere da grade de agora do card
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

  -- status lacrado molde: Lacrado so aceita booleano JSON (a coluna e NOT NULL: null, texto ou numero = recusa, e nada grava porque a
  -- recusa vem antes de qualquer escrita); Molde e aparado nas pontas ([[:space:]]; vazio = NULL, que e o JSON null para o UPDATE
  -- abaixo). So age quando a chave veio no cabecalho: header sem elas nao mexe nos valores ja gravados.
  IF _header IS NOT NULL AND _header ? 'lacrado' AND jsonb_typeof(_header -> 'lacrado') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'lacrado_invalido: esperado true ou false' USING ERRCODE = 'P0001';
  END IF;
  IF _header IS NOT NULL AND _header ? 'molde' THEN
    _header := jsonb_set(_header, '{molde}',
      coalesce(to_jsonb(nullif(btrim(regexp_replace(coalesce(_header ->> 'molde', ''), '^[[:space:]]+|[[:space:]]+$', '', 'g')), '')), 'null'::jsonb));
  END IF;

  -- 2. travas na ORDEM UNICA (card -> CAD -> linha de modelos) e trava otimista. A posse do card ja foi conferida no passo 1
  --    (antes de qualquer leitura de BOM), entao nao se toma trava de id alheio.
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;

  SELECT m.rev INTO v_rev FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;
  IF _rev_base IS NOT NULL AND v_rev IS DISTINCT FROM _rev_base THEN
    RAISE EXCEPTION 'conflito_versao: card' USING ERRCODE = 'P0409';
  END IF;

  -- [campos obrigatorios] foto do card ANTES de qualquer escrita ('{}' = loja sem a regra ligada: nada mais custa)
  v_obrig := public._obrig_antes(ARRAY[_modelo_id]);

  -- [fechamento Task 3] custos_adicionais (jsonb no header) faz parte da composicao do custo: trava com custo fechado.
  IF _header IS NOT NULL AND (_header ? 'custos_adicionais') THEN
    PERFORM public._custo_fechado_barra(_modelo_id, true);
  END IF;

  -- [e2 grade] troca de origem de card com produto ligado: (1) so sem pedido nem recebimento (a regra "sem OC" do dono, que antes so a tela garantia); (2) de comprado para interno nunca junto de uma mudanca da grade
  --   (o card interno nao espelha no produto: o Salvar so da origem passa; o Salvar que muda a origem E a grade recusa e nada grava). Grade enviada = estado completo de cada bloco; o CAD so conta com lista nao vazia
  IF _header IS NOT NULL AND _header ? 'origem'
     AND (_header ->> 'origem') IS DISTINCT FROM (SELECT m.origem FROM public.modelos m WHERE m.id = _modelo_id) THEN
    PERFORM public._grade_comprado_travar_card(_modelo_id);
    v_e2_estado := public._grade_comprado_estado_card(_modelo_id);
    IF v_e2_estado IS NOT NULL AND v_e2_estado <> 'livre' THEN
      RAISE EXCEPTION 'origem_com_oc' USING ERRCODE = 'P0001';
    END IF;
    IF (_header ->> 'origem') = 'interno' AND EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.origem IN ('revenda', 'importado')) THEN
      -- [e2 grade] falha FECHADO: linha com variante_numero fora de ^[0-9]{1,9}$ recusa antes de comparar (o ::integer do gravador aceitaria ' 2' e '+2', que um filtro pularia)
      PERFORM public._grade_comprado_exige_linhas(_bom -> 'grades');
      PERFORM public._grade_comprado_exige_linhas(_grade_revenda);
      PERFORM public._grade_comprado_exige_linhas(CASE WHEN jsonb_typeof(_cad -> 'grades') = 'array' THEN _cad -> 'grades' END);
      SELECT EXISTS (
        SELECT 1
          FROM (VALUES (_bom -> 'grades'), (_grade_revenda), (CASE WHEN jsonb_typeof(_cad -> 'grades') = 'array' AND jsonb_array_length(_cad -> 'grades') > 0 THEN _cad -> 'grades' END)) AS b(linhas)
         WHERE jsonb_typeof(b.linhas) = 'array'
           AND coalesce((SELECT jsonb_object_agg(((e.value ->> 'variante_numero')::integer)::text, public._grade_comprado_canon(e.value -> 'grades'))
                           FROM jsonb_array_elements(b.linhas) AS e(value)
                          WHERE public._grade_comprado_canon(e.value -> 'grades') <> '{}'::jsonb), '{}'::jsonb)
               IS DISTINCT FROM
               coalesce((SELECT jsonb_object_agg(mg.variante_numero::text, public._grade_comprado_canon(mg.grades))
                           FROM public.modelo_grades mg
                          WHERE mg.modelo_id = _modelo_id AND public._grade_comprado_canon(mg.grades) <> '{}'::jsonb), '{}'::jsonb)) INTO v_e2_muda;
      IF v_e2_muda THEN
        RAISE EXCEPTION 'origem_e_grade_juntas' USING ERRCODE = 'P0001';
      END IF;
    END IF;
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
  -- [campos obrigatorios] confere o estado de DEPOIS contra a foto de antes; a recusa desfaz a chamada inteira
  PERFORM public._obrig_depois(v_obrig);

  RETURN jsonb_build_object('modelo_id', _modelo_id, 'rev', v_rev, 'revisao_marcada', COALESCE(v_marcadas, '{}'::jsonb));
END
$function$$texto$;
  END IF;
  IF to_regprocedure('public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public.salvar_cad_completo(_modelo_id uuid, _tecidos jsonb, _grades jsonb, _aviamentos jsonb, _etiquetas jsonb, _proporcoes jsonb, _observacoes_molde text, _data_previsao_corte date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501'; END IF;
  -- [seg s3c] permissao de PAGINA no servidor (Reforco de seguranca S3c, P-231 = D2 A): exige EDITAR criacao_desenvolvimento.
  PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
  RETURN public._salvar_cad_completo_core(_modelo_id, _tecidos, _grades, _aviamentos, _etiquetas, _proporcoes, _observacoes_molde, _data_previsao_corte);
END $function$$texto$;
  END IF;
  IF to_regprocedure('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public.salvar_modelo_bom(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_obrig jsonb := '{}'::jsonb;
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501'; END IF;
  -- [seg s3c] permissao de PAGINA no servidor (Reforco de seguranca S3c, P-231 = D2 A; M1): exige EDITAR criacao_desenvolvimento.
  -- Excecao do BOM INICIAL (card novo e Duplicar do Planejamento): modelo SEM nenhuma linha em modelo_tecidos/modelo_aviamentos
  -- tambem aceita criacao_planejamento.
  IF EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
     OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id) THEN
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento');
  ELSE
    PERFORM public._seg_exige_pagina('criacao_desenvolvimento', 'criacao_planejamento');
  END IF;
  -- [obrig 3C] campos obrigatorios: so o card DESTA loja (ou de quem administra todas, como a gravacao) entra na foto de antes. A chave do card vem ANTES de olhar as linhas e o marcador (ordem unica de travas).
  -- Card que JA tem linha em tecidos, aviamentos ou grades = edicao, leva a trava; card sem linhas = passo de criacao, passa SO com o marcador de criacao valido (criado agora, por quem chama).
  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
    -- [e2 grade] ordem unica de travas (card, CAD, card, produto) ANTES da primeira trava da linha do card; card interno: nada
    PERFORM public._grade_comprado_travar_card(_modelo_id);
    IF EXISTS (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id = _modelo_id)
       OR EXISTS (SELECT 1 FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id)
       OR EXISTS (SELECT 1 FROM public.modelo_grades WHERE modelo_id = _modelo_id)
       OR NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.obrig_criacao_ate > now() AND m.obrig_criacao_por = auth.uid()) THEN
      v_obrig := public._obrig_antes(ARRAY[_modelo_id]);
    END IF;
  END IF;
  PERFORM public._salvar_modelo_bom_core(_modelo_id, _tecidos, _aviamentos, _grades, _rev_base);
  PERFORM public._obrig_depois(v_obrig);
END $function$$texto$;
  END IF;
  IF to_regprocedure('public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public.aplicar_simulacao_modelo(_modelo_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('otb') THEN
    RAISE EXCEPTION 'Módulo otb não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('otb');  -- [backend B5 / P-258 A] gravar o OTB exige EDITAR a pagina OTB
  IF (SELECT status_desenvolvimento FROM public.modelos WHERE id = _modelo_id) = 'aprovado' THEN
    RAISE EXCEPTION 'Modelo aprovado — não é possível sobrescrever pela simulação.' USING ERRCODE = '42501';
  END IF;
  PERFORM public._aplicar_sim_no_modelo_core(_modelo_id, _oc_id, _variantes, _grade);
END;
$function$$texto$;
  END IF;
  IF to_regprocedure('public.fn_exp_trava_servico()') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public.fn_exp_trava_servico()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$function$$texto$;
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.fn_exp_trava_servico() FROM PUBLIC, anon, authenticated';
  END IF;
  IF to_regprocedure('public.fn_exp_trava_origem()') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public.fn_exp_trava_origem()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$function$$texto$;
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.fn_exp_trava_origem() FROM PUBLIC, anon, authenticated';
  END IF;
  IF to_regprocedure('public.fn_exp_trava_devolucao()') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public.fn_exp_trava_devolucao()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$function$$texto$;
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.fn_exp_trava_devolucao() FROM PUBLIC, anon, authenticated';
  END IF;
  IF to_regprocedure('public.fn_exp_trava_modelo_etiquetas()') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public.fn_exp_trava_modelo_etiquetas()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$function$$texto$;
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.fn_exp_trava_modelo_etiquetas() FROM PUBLIC, anon, authenticated';
  END IF;
  IF to_regprocedure('public._exp_trava_exigir(uuid)') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public._exp_trava_exigir(_cad_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN RETURN; END
$function$$texto$;
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public._exp_trava_exigir(uuid) FROM PUBLIC, anon, authenticated';
  END IF;
END
$volta$;

DO $pos$
DECLARE
  g record;
  v_antes jsonb := coalesce(nullif(current_setting('app.exp_trava_acl_antes', true), ''), '{}')::jsonb;
BEGIN
  FOR g IN SELECT * FROM (VALUES
      ('public._explosao_check_rev(uuid,integer)', '8ebef8fdeafdc55fcb6d8616cd9b58c7'),
      ('public.reverter_corte_tecido(uuid)', '4d396d24df2de754981e39eac12a64ac'),
      ('public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)', 'a8a4e3897521959ed703a3ed3334d2a1'),
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', '16e639b95b1c66c3d6120a4b951c0256'),
      ('public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', 'eba98c3bed577eedfdb5aad91a8a9b50'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '52dea1d74aefeb293904fb22782ed541'),
      ('public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)', '6c8c12d01dcc19b38c2a81c25c895c45'),
      ('public.fn_exp_trava_servico()', '8691626bedca81cf94f26edf42fb9092'),
      ('public.fn_exp_trava_origem()', '390b298625c9051c7cac20cdb6b81747'),
      ('public.fn_exp_trava_devolucao()', '873153c64011cceee12e2af91af18cf9'),
      ('public._exp_trava_exigir(uuid)', '0494e9904fbcca6ffcb07497d0b65d9b'),
      ('public.fn_exp_trava_modelo_etiquetas()', '5556c47548ddb903a69ee9ed1f296cc6')
    ) AS t(sig, esperado) LOOP
    IF to_regprocedure(g.sig) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure(g.sig))) IS DISTINCT FROM g.esperado THEN
      RAISE EXCEPTION 'exptrava999930_down_pos: % nao ficou no texto esperado', g.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = ANY (ARRAY[to_regprocedure('public._explosao_check_rev(uuid,integer)'), to_regprocedure('public.reverter_corte_tecido(uuid)'), to_regprocedure('public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)'), to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'), to_regprocedure('public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)'), to_regprocedure('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)'), to_regprocedure('public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)')])
                AND coalesce(p.proacl::text, '') IS DISTINCT FROM coalesce(v_antes ->> (p.oid::regprocedure::text), '#sem-snapshot#')) THEN
    RAISE EXCEPTION 'exptrava999930_down_pos: a ACL de uma das 7 funcoes mudou' USING ERRCODE = 'P0001';
  END IF;
  FOR g IN SELECT * FROM (VALUES
      ('public.fn_exp_trava_servico()'),
      ('public.fn_exp_trava_origem()'),
      ('public.fn_exp_trava_devolucao()'),
      ('public._exp_trava_exigir(uuid)'),
      ('public.fn_exp_trava_modelo_etiquetas()')
    ) AS t(sig) LOOP
    IF to_regprocedure(g.sig) IS NOT NULL AND (has_function_privilege('anon', g.sig, 'EXECUTE') OR has_function_privilege('authenticated', g.sig, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure(g.sig) AND a.grantee = 0)) THEN
      RAISE EXCEPTION 'exptrava999930_down_pos: ACL da funcao neutra fora do esperado (%)', g.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

COMMIT;
