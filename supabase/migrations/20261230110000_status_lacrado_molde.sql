-- Status Em desenvolvimento/Aprovado + Lacrado + Molde (Task 1, BANCO). Desenho: docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md
-- GERADO por .superpowers/sdd/2026-12-11-status-lacrado-molde/mig/gen.py (troca de texto EXATA sobre o vivo; nunca editar a mao).
-- O valor gravado 'planejado' NAO muda (so o NOME na tela: "Em desenvolvimento"); entra o valor novo 'aprovado'; o card ganha Lacrado e Molde.
--
-- O QUE MUDA:
--   1) COLUNAS em public.modelos (UM ALTER TABLE): lacrado boolean NOT NULL DEFAULT false (card existente = Nao; nova versao/Replicar nascem Nao
--      pelo DEFAULT) e molde text (NULL = vazio; texto livre). ADD COLUMN com DEFAULT constante e metadata-only (PG11+): sem reescrever a tabela.
--   2) salvar_card_planejamento: 'lacrado' e 'molde' entram na lista FECHADA do _header (sem isso todo Salvar do Sheet novo quebra com
--      header_campo_invalido). 'lacrado' so aceita booleano JSON (null, texto ou numero = P0001 lacrado_invalido: esperado true ou false, e nada
--      grava); 'molde' e aparado nas pontas ([[:space:]]) e vazio vira NULL. Header sem as chaves NAO mexe nos valores gravados.
--   3) _dashboard_colecao_core / _dashboard_producao_core: o comprado (revenda/importado) SEM Ordem entra em Desenvolvimento quando o status e
--      'planejado' OU 'aprovado' (COALESCE obrigatorio: status NULL tem de seguir FORA, no balde Planejamento).
--   4) _exportar_produtos_core: 3 chaves novas (status_planejamento com o nome da tela, lacrado Sim/Nao, molde) = escalares do produto, nivel 1
--      repetido no nivel 2. _relatorio_dim_sql: o ROTULO da dimensao etapa_planejamento mostra os nomes da tela (a chave crua nao muda).
--   NAO mexe: wrapper exportar_produtos, _relatorio_catalogo, _seed_tenant_defaults, otb_excluir_colecao (conta todo card).
--
-- DEPLOY: depois da 20261230100000 (Lancamento) e ANTES do site (site novo + banco velho = o Salvar do Sheet recusa lacrado/molde).
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS: o ALTER TABLE toma AccessExclusive em public.modelos por instantes (metadata-only no PG11+) ate o COMMIT; lock_timeout 1500ms: 55P03
-- ou 40P01 = nada mudou, rodar o arquivo de novo. HORARIO CALMO (mesma janela do deploy). Sem POLICY nem TRIGGER: nada em auth/storage/realtime.
-- Idempotente (ADD COLUMN IF NOT EXISTS; CREATE OR REPLACE com guarda antes-ou-depois).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)
--     ANTES  ca8207f3b83af07fe520bd3530ed8b15   (= o texto da migration 20261221120000_fechamento_travas.sql)
--     DEPOIS a0a165eb97f9503422ccc209778f6c7a
--   public._dashboard_colecao_core(date,date,text,uuid,uuid)
--     ANTES  e216bde59e8da32b0415b1318cf9d461   (= o texto da migration 20261103120000_mod_kanban_colecao.sql)
--     DEPOIS 4811dba2771bc9ed10ac5218e391b056
--   public._dashboard_producao_core(date,date,text,uuid)
--     ANTES  2faa32104542259e36e50ff46a007eb7   (= o texto da migration 20261103120000_mod_kanban_colecao.sql)
--     DEPOIS 25c3e6b88096fd0cd8e11f78d4235f5c
--   public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)
--     ANTES  d98c7e5862b8b51cfcf6c4eaa9da29ab   (= o texto da migration 20261226100000_exportar_lancamento.sql)
--     DEPOIS 894a159441e3bfad6049488c86a03575
--   public._relatorio_dim_sql(text)
--     ANTES  6f090bc8f3b44279667605e6a95b6a79   (= o texto da migration 20261219120000_relatorio_export_colaboradores.sql)
--     DEPOIS aee3188d0a3de18534c84d529df8e911
-- ====================================================================================
-- Volta (LIFO): SITE -> supabase/rollback/20261230110000_status_lacrado_molde_down.sql (NEUTRO: devolve os 5 textos; as COLUNAS e os valores FICAM)
-- ANTES de 20261230100000_lancamento_opcoes_down.sql; _down_drop opcional DEPOIS (apaga as 2 colunas; exige a confirmacao se houver dado).
-- Enquanto esta migration estiver viva, RECUSAM (P0001, nada muda) os inversos antigos que fixam o texto dessas 5 funcoes: 20261221120000_fechamento_travas_down,
-- 20261103120000_mod_kanban_colecao_down, 20261226100000_exportar_lancamento_down e 20261219120000_relatorio_export_colaboradores_down.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

-- ======================================================================================================================================
-- 0) GUARDA: as 5 funcoes no texto de ANTES ou de DEPOIS; colunas, se ja existem, no formato certo
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
  dt text;
  nn text;
  df text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'ca8207f3b83af07fe520bd3530ed8b15', 'a0a165eb97f9503422ccc209778f6c7a'),
      ('public._dashboard_colecao_core(date,date,text,uuid,uuid)', 'e216bde59e8da32b0415b1318cf9d461', '4811dba2771bc9ed10ac5218e391b056'),
      ('public._dashboard_producao_core(date,date,text,uuid)', '2faa32104542259e36e50ff46a007eb7', '25c3e6b88096fd0cd8e11f78d4235f5c'),
      ('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', 'd98c7e5862b8b51cfcf6c4eaa9da29ab', '894a159441e3bfad6049488c86a03575'),
      ('public._relatorio_dim_sql(text)', '6f090bc8f3b44279667605e6a95b6a79', 'aee3188d0a3de18534c84d529df8e911')
    ) AS f(sig, antes, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NULL OR v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'slm_dep: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT i.data_type, i.is_nullable, i.column_default INTO dt, nn, df
    FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'modelos' AND i.column_name = 'lacrado';
  IF FOUND AND (dt <> 'boolean' OR nn <> 'NO' OR coalesce(df, '') <> 'false') THEN
    RAISE EXCEPTION 'slm_dep: modelos.lacrado ja existe fora do formato esperado (boolean NOT NULL DEFAULT false)' USING ERRCODE = 'P0001';
  END IF;
  SELECT i.data_type INTO dt
    FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'modelos' AND i.column_name = 'molde';
  IF FOUND AND dt <> 'text' THEN
    RAISE EXCEPTION 'slm_dep: modelos.molde ja existe fora do formato esperado (text)' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) COLUNAS (um ALTER TABLE so: uma tomada de AccessExclusive)
-- ======================================================================================================================================
ALTER TABLE public.modelos
  ADD COLUMN IF NOT EXISTS lacrado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS molde text;
COMMENT ON COLUMN public.modelos.lacrado IS 'Lacrado (Sim/Nao; nasce Nao): sinal para o PCP comecar a agir. Nao trava nada. Escrito pelo salvar_card_planejamento.';
COMMENT ON COLUMN public.modelos.molde IS 'Molde do produto: texto livre aparado (vazio = NULL). Escrito pelo salvar_card_planejamento.';

-- ======================================================================================================================================
-- 2) AS 5 FUNCOES (texto DEPOIS; assinatura, DEFINER/INVOKER, volatilidade, search_path e ACL preservados pelo CREATE OR REPLACE)
-- ======================================================================================================================================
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

  -- [fechamento Task 3] custos_adicionais (jsonb no header) faz parte da composicao do custo: trava com custo fechado.
  IF _header IS NOT NULL AND (_header ? 'custos_adicionais') THEN
    PERFORM public._custo_fechado_barra(_modelo_id, true);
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

CREATE OR REPLACE FUNCTION public._dashboard_colecao_core(p_inicio date DEFAULT NULL::date, p_fim date DEFAULT NULL::date, p_colecao text DEFAULT NULL::text, p_estilista uuid DEFAULT NULL::uuid, p_linha uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_total int := 0; v_planej int := 0; v_desenv int := 0; v_prod int := 0; v_lanc int := 0; v_reprov int := 0;
  v_reach_dev int := 0; v_reach_prod int := 0; v_pie jsonb;
  v_por_linha jsonb;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sem tenant'; END IF;

  -- [medios R12, prod #2] "Lancado" = modelos.lancado SOZINHO (inv. #6, fonte unica). O comprado (revenda/importado)
  -- nunca vai a Explosao por enviado_cad: conta como "Em Producao" quando ja tem CAD (o receber materializa o CAD) e,
  -- lancado, sai de Planejamento/Desenvolvimento/Producao e entra em Lancados (ruling do controlador, plan.md).
  -- [leves L4, prod #10] "chegou ao Desenvolvimento" (inv. #11) = ordem_criacao_enviada, em qualquer origem. O
  -- comprado (revenda/importado) SEM a ordem segue pelo status_planejamento, como antes.
  -- [leves L4 round 3, P-215 A] balde proprio "Reprovados": card reprovado no Dev OU no Planejamento (predicado da
  -- P-213 A) e NAO lancado sai de Planejamento/Desenvolvimento/Producao. Lancado + reprovado fica em Lancados
  -- (lancado e final - modelos.lancado, inv. #6 - e so acontece com CQ liberado). Os 5 baldes
  -- (Planejamento/Desenvolvimento/Producao/Lancados/Reprovados) sao uma particao: somam o total. O funil
  -- (Desenvolvimento/Producao) tambem tira o reprovado nao lancado e ganha a linha "Reprovados".
  WITH mods AS (
    SELECT mo.id, mo.status_planejamento AS sp,
           (COALESCE(mo.enviado_cad, false)
             OR (mo.origem IN ('revenda','importado') AND EXISTS (SELECT 1 FROM cad c WHERE c.modelo_id = mo.id))) AS ec,
           (mo.ordem_criacao_enviada
             OR (mo.origem IN ('revenda','importado') AND COALESCE(mo.status_planejamento, '') IN ('planejado', 'aprovado'))) AS dev,
           mo.categoria_principal_id AS cat,
           (lower(COALESCE(mo.status_desenvolvimento,'')) = 'reprovado'
             OR lower(COALESCE(mo.status_planejamento,'')) = 'reprovado') AS rep,
           COALESCE(mo.lancado, false) AS lanc
    FROM modelos mo
    WHERE mo.tenant_id = v_tenant
      AND (p_colecao IS NULL OR public._modelo_colecao_rotulo(mo.tenant_id, mo.colecao_id, mo.colecao) = p_colecao)
      AND (p_estilista IS NULL OR mo.estilista_id = p_estilista)
      AND (p_linha IS NULL OR mo.linha_id = p_linha)
      AND public._modelo_no_periodo(mo.mes_id, mo.ano_id, p_inicio, p_fim)
  )
  SELECT
    count(*),
    count(*) FILTER (WHERE NOT ec AND NOT lanc AND NOT rep AND NOT dev),
    count(*) FILTER (WHERE NOT ec AND NOT lanc AND NOT rep AND dev),
    count(*) FILTER (WHERE ec AND NOT lanc AND NOT rep),
    count(*) FILTER (WHERE lanc),
    count(*) FILTER (WHERE rep AND NOT lanc),
    count(*) FILTER (WHERE (ec OR lanc OR dev) AND NOT (rep AND NOT lanc)),
    count(*) FILTER (WHERE (ec OR lanc) AND NOT (rep AND NOT lanc)),
    COALESCE((SELECT jsonb_agg(jsonb_build_object('name', nome, 'value', total))
              FROM (SELECT COALESCE(cp.nome,'Sem categoria') AS nome, count(*) AS total
                    FROM mods LEFT JOIN categorias_produto cp ON cp.id = mods.cat GROUP BY 1) x), '[]'::jsonb)
  INTO v_total, v_planej, v_desenv, v_prod, v_lanc, v_reprov, v_reach_dev, v_reach_prod, v_pie
  FROM mods;

  -- Destrinche por LINHA — MESMAS 5 métricas dos KPIs, por linha_id (NULL => "Sem linha").
  WITH mods AS (
    SELECT mo.linha_id AS linha_id, mo.status_planejamento AS sp,
           (COALESCE(mo.enviado_cad, false)
             OR (mo.origem IN ('revenda','importado') AND EXISTS (SELECT 1 FROM cad c WHERE c.modelo_id = mo.id))) AS ec,
           (mo.ordem_criacao_enviada
             OR (mo.origem IN ('revenda','importado') AND COALESCE(mo.status_planejamento, '') IN ('planejado', 'aprovado'))) AS dev,
           (lower(COALESCE(mo.status_desenvolvimento,'')) = 'reprovado'
             OR lower(COALESCE(mo.status_planejamento,'')) = 'reprovado') AS rep,
           COALESCE(mo.lancado, false) AS lanc
    FROM modelos mo
    WHERE mo.tenant_id = v_tenant
      AND (p_colecao IS NULL OR public._modelo_colecao_rotulo(mo.tenant_id, mo.colecao_id, mo.colecao) = p_colecao)
      AND (p_estilista IS NULL OR mo.estilista_id = p_estilista)
      AND (p_linha IS NULL OR mo.linha_id = p_linha)
      AND public._modelo_no_periodo(mo.mes_id, mo.ano_id, p_inicio, p_fim)
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'linha_id', linha_id, 'nome', nome,
           'total', total, 'planejamento', planejamento, 'desenvolvimento', desenvolvimento,
           'producao', producao, 'lancados', lancados, 'reprovados', reprovados
         ) ORDER BY (linha_id IS NULL), nome), '[]'::jsonb)
  INTO v_por_linha
  FROM (
    SELECT mods.linha_id AS linha_id, COALESCE(l.nome,'Sem linha') AS nome,
      count(*) AS total,
      count(*) FILTER (WHERE NOT mods.ec AND NOT mods.lanc AND NOT mods.rep AND NOT mods.dev) AS planejamento,
      count(*) FILTER (WHERE NOT mods.ec AND NOT mods.lanc AND NOT mods.rep AND mods.dev) AS desenvolvimento,
      count(*) FILTER (WHERE mods.ec AND NOT mods.lanc AND NOT mods.rep) AS producao,
      count(*) FILTER (WHERE mods.lanc) AS lancados,
      count(*) FILTER (WHERE mods.rep AND NOT mods.lanc) AS reprovados
    FROM mods LEFT JOIN linhas l ON l.id = mods.linha_id
    GROUP BY mods.linha_id, COALESCE(l.nome,'Sem linha')
  ) x;

  RETURN jsonb_build_object(
    'kpis', jsonb_build_object('total', v_total, 'planejamento', v_planej, 'desenvolvimento', v_desenv, 'producao', v_prod, 'lancados', v_lanc, 'reprovados', v_reprov),
    'funnel', jsonb_build_array(
      jsonb_build_object('name','Total','value', v_total),
      jsonb_build_object('name','Desenvolvimento','value', v_reach_dev),
      jsonb_build_object('name','Produção','value', v_reach_prod),
      jsonb_build_object('name','Lançados','value', v_lanc),
      jsonb_build_object('name','Reprovados','value', v_reprov)
    ),
    'pie', v_pie,
    'porLinha', v_por_linha,
    'filtros', jsonb_build_object(
      'estilistas', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'nome',nome) ORDER BY nome) FROM colaboradores WHERE tenant_id = v_tenant AND tipo = 'estilista'), '[]'::jsonb),
      'linhas', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'nome',nome) ORDER BY nome) FROM linhas WHERE tenant_id = v_tenant), '[]'::jsonb),
      'colecoes', COALESCE((SELECT jsonb_agg(DISTINCT x.r) FROM (SELECT public._modelo_colecao_rotulo(m2.tenant_id, m2.colecao_id, m2.colecao) AS r FROM modelos m2 WHERE m2.tenant_id = v_tenant) x WHERE x.r IS NOT NULL), '[]'::jsonb)
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public._dashboard_producao_core(p_inicio date DEFAULT NULL::date, p_fim date DEFAULT NULL::date, p_colecao text DEFAULT NULL::text, p_linha uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_timeline jsonb; v_kanban jsonb; v_sla jsonb; v_cortes jsonb; v_finalizadas jsonb; v_defeito_mes jsonb; v_por_colecao jsonb; v_por_linha jsonb;
  v_no_prazo int := 0; v_atrasos int := 0; v_total int := 0;
  v_usa_corte boolean := false;
  v_aprov_nao_lanc int := 0;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sem tenant'; END IF;

  -- A loja usa o SERVIÇO "Corte" (terceirizado)? Se não (só PL, corte incluso), os
  -- cards "Modelos cortados / Grade cortada" são redundantes e ficam escondidos.
  SELECT EXISTS(
    SELECT 1 FROM producao_terceirizados t
      JOIN cad c ON c.id = t.cad_id AND c.tenant_id = v_tenant
      JOIN categorias_terceirizado ct ON ct.id = t.categoria_terceirizado_id
     WHERE ct.nome ILIKE 'corte' AND COALESCE(t.ativo, true)
  ) INTO v_usa_corte;

  -- Timeline (etapa de produção atual) com versão
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'ref', ref, 'nome', nome, 'versao', versao, 'etapa', etapa) ORDER BY ref), '[]'::jsonb)
  INTO v_timeline
  FROM (
    SELECT cd.id, m.ref, m.nome, m.versao,
      CASE
        WHEN m.lancado THEN 'Lançado'
        WHEN EXISTS(SELECT 1 FROM direcionamento d WHERE d.cad_id = cd.id)
          OR EXISTS(SELECT 1 FROM direcionamento_lojas dl WHERE dl.cad_id = cd.id) THEN 'Direcionamento'
        WHEN EXISTS(SELECT 1 FROM controle_qualidade q WHERE q.cad_id = cd.id) THEN 'Controle de Qualidade'
        WHEN EXISTS(SELECT 1 FROM producao_oficina o WHERE o.cad_id = cd.id AND o.data_enviado IS NOT NULL) THEN 'Oficina'
        WHEN EXISTS(SELECT 1 FROM producao_terceirizados t WHERE t.cad_id = cd.id AND t.ativo) THEN 'Serviço'
        ELSE 'CAD'
      END AS etapa
    FROM cad cd JOIN modelos m ON m.id = cd.modelo_id
    WHERE cd.tenant_id = v_tenant
      AND (p_colecao IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = p_colecao)
      AND (p_linha IS NULL OR m.linha_id = p_linha)
      AND public._modelo_no_periodo(m.mes_id, m.ano_id, p_inicio, p_fim)
    ORDER BY m.ref LIMIT 200
  ) t;

  -- Kanban do DESENVOLVIMENTO (config de tenant_config.status_kanban; fallback DEFAULT)
  WITH defmap(dkey, dlabel) AS (VALUES
    ('em_modelagem','Em Modelagem'), ('corte_piloto_1','Corte de Piloto I'),
    ('corte_piloto_2','Corte de Piloto II'), ('corte_piloto_3','Corte de Piloto III'),
    ('em_pilotagem','Em Pilotagem'), ('prova_roupa_1','Prova de Roupa I'),
    ('prova_roupa_2','Prova de Roupa II'), ('prova_roupa_3','Prova de Roupa III'),
    ('prova_roupa_4','Prova de Roupa IV'), ('prova_roupa_5','Prova de Roupa V'),
    ('em_ajuste','Em Ajuste'), ('stand_by','Stand By'),
    ('reprovado','Reprovado'), ('aprovado','Aprovado')
  ),
  sk AS (
    SELECT COALESCE(
      (SELECT tc.status_kanban FROM tenant_config tc
         WHERE tc.tenant_id = v_tenant AND jsonb_typeof(tc.status_kanban) = 'array' AND jsonb_array_length(tc.status_kanban) > 0),
      (SELECT jsonb_agg(jsonb_build_object('key',dkey,'label',dlabel)) FROM defmap)
    ) AS arr
  ),
  cols AS (
    -- FIX: coluna-STRING → key via _kanban_resolve_key (slug/label→slug), NÃO a string crua. Assim
    -- "PCP"→"pcp" casa com modelos.status_desenvolvimento. Coluna-objeto usa key/id/value/slug e,
    -- na falta, resolve a partir do label (mesmo critério do _kanban_status_rows).
    SELECT t.ord,
      CASE jsonb_typeof(t.e) WHEN 'string' THEN public._kanban_resolve_key(t.e #>> '{}')
        ELSE COALESCE(t.e->>'key', t.e->>'id', t.e->>'value', t.e->>'slug',
                      public._kanban_resolve_key(COALESCE(t.e->>'label', t.e->>'nome', t.e->>'name', 's'||t.ord::text))) END AS key,
      CASE jsonb_typeof(t.e) WHEN 'string' THEN (t.e #>> '{}')
        ELSE COALESCE(t.e->>'label', t.e->>'nome', t.e->>'name', t.e->>'key', 's'||t.ord::text) END AS label
    FROM sk, LATERAL jsonb_array_elements(sk.arr) WITH ORDINALITY AS t(e, ord)
  ),
  cols2 AS (
    SELECT c.ord, c.key, c.label, (SELECT d.dkey FROM defmap d WHERE d.dlabel = c.label LIMIT 1) AS alias_key FROM cols c
  ),
  firstcol AS (SELECT key FROM cols2 ORDER BY ord LIMIT 1),
  -- [leves L4 round 3, P-215 A] card reprovado (Dev OU Planejamento, predicado da P-213 A) e nao lancado vai para a
  -- coluna Reprovado do quadro (a mesma do balde "Reprovados" de _dashboard_colecao_core); sem essa coluna no quadro,
  -- fica onde esta. Assim nao conta em "Aprovado" (aprovadoNaoLancado). O total do grafico nao muda.
  repcol AS (SELECT c.key FROM cols2 c WHERE c.key = 'reprovado' OR c.alias_key = 'reprovado' ORDER BY c.ord LIMIT 1),
  mods AS (
    SELECT m.id,
      COALESCE(CASE WHEN (lower(COALESCE(m.status_desenvolvimento,'')) = 'reprovado'
                          OR lower(COALESCE(m.status_planejamento,'')) = 'reprovado')
                     AND NOT COALESCE(m.lancado, false)
                    THEN (SELECT key FROM repcol) END,
               (SELECT c.key FROM cols2 c WHERE c.key = m.status_desenvolvimento OR c.alias_key = m.status_desenvolvimento ORDER BY c.ord LIMIT 1),
               (SELECT key FROM firstcol)) AS bucket,
      COALESCE((SELECT SUM(COALESCE(mg.grade_total,0)) FROM modelo_grades mg WHERE mg.modelo_id = m.id), 0) AS grade,
      COALESCE(m.lancado, false) AS lanc,
      (lower(COALESCE(m.status_desenvolvimento,'')) = 'reprovado'
       OR lower(COALESCE(m.status_planejamento,'')) = 'reprovado') AS rep
    FROM modelos m
    -- [leves L4, prod #10] mesmo criterio do KPI Desenvolvimento de _dashboard_colecao_core: chega ao Dev pela
    -- ordem_criacao_enviada (inv. #11); comprado (revenda/importado) sem a ordem segue pelo status_planejamento.
    WHERE m.tenant_id = v_tenant
      AND (m.ordem_criacao_enviada
           OR (m.origem IN ('revenda','importado') AND COALESCE(m.status_planejamento, '') IN ('planejado', 'aprovado')))
      AND (p_colecao IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = p_colecao)
      AND (p_linha IS NULL OR m.linha_id = p_linha)
      AND public._modelo_no_periodo(m.mes_id, m.ano_id, p_inicio, p_fim)
  ),
  agg AS (SELECT bucket, count(*) AS modelos, SUM(grade) AS grade FROM mods GROUP BY bucket),
  -- [medios R12, prod #6] coluna "Aprovado" = a de key exata 'aprovado'; senao a 1a cujo label contem "aprovad"
  -- (mesmo criterio do front). aprovadoNaoLancado = modelos nessa coluna que AINDA nao foram lancados.
  ap AS (SELECT c.key FROM cols2 c WHERE c.key = 'aprovado' OR c.label ~* 'aprovad'
          ORDER BY (c.key = 'aprovado') DESC, c.ord LIMIT 1)
  SELECT COALESCE(jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'modelos', COALESCE(a.modelos,0), 'grade', COALESCE(a.grade,0)) ORDER BY c.ord), '[]'::jsonb),
         -- [leves L4 round 4, B1] reprovado nunca conta como "aprovado, nao lancado" (quadro sem coluna Reprovado).
         (SELECT count(*) FROM mods WHERE mods.bucket = (SELECT ap.key FROM ap) AND NOT mods.lanc AND NOT mods.rep)
  INTO v_kanban, v_aprov_nao_lanc
  FROM cols2 c LEFT JOIN agg a ON a.bucket = c.key;

  -- Cortes por mês = data de entrega dos Serviços (producao_terceirizados.data_entregue)
  WITH cortes AS (
    SELECT c.modelo_id,
      (SELECT max(t.data_entregue) FROM producao_terceirizados t WHERE t.cad_id = c.id AND t.data_entregue IS NOT NULL) AS dt,
      COALESCE((SELECT SUM(COALESCE(g.grade_total_real, g.grade_total_planejada, 0)) FROM cad_grades g WHERE g.cad_id = c.id), 0) AS grade
    FROM cad c JOIN modelos m ON m.id = c.modelo_id
    WHERE c.tenant_id = v_tenant AND c.enviado_corte
      AND EXISTS(SELECT 1 FROM producao_terceirizados t WHERE t.cad_id = c.id AND t.data_entregue IS NOT NULL)
      AND (p_colecao IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = p_colecao)
      AND (p_linha IS NULL OR m.linha_id = p_linha)
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('mes', mes, 'modelos', modelos, 'grade', grade) ORDER BY k), '[]'::jsonb)
  INTO v_cortes
  FROM (
    SELECT to_char(dt,'YYYY-MM') AS k, to_char(dt,'Mon/YY') AS mes,
           count(DISTINCT modelo_id) AS modelos, SUM(grade) AS grade
    FROM cortes
    WHERE dt IS NOT NULL AND (p_inicio IS NULL OR dt >= p_inicio) AND (p_fim IS NULL OR dt <= p_fim)
    GROUP BY 1, 2
  ) x;

  -- Produção finalizada por mês = Serviços com status finalizado
  WITH fin AS (
    SELECT c.modelo_id,
      (SELECT max(t.data_entregue) FROM producao_terceirizados t WHERE t.cad_id = c.id AND t.status = 'finalizado' AND t.data_entregue IS NOT NULL) AS dt,
      COALESCE((SELECT SUM(COALESCE(g.grade_total_real, g.grade_total_planejada, 0)) FROM cad_grades g WHERE g.cad_id = c.id), 0) AS grade
    FROM cad c JOIN modelos m ON m.id = c.modelo_id
    WHERE c.tenant_id = v_tenant
      AND EXISTS(SELECT 1 FROM producao_terceirizados t WHERE t.cad_id = c.id AND t.status = 'finalizado')
      AND (p_colecao IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = p_colecao)
      AND (p_linha IS NULL OR m.linha_id = p_linha)
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('mes', mes, 'modelos', modelos, 'grade', grade) ORDER BY k), '[]'::jsonb)
  INTO v_finalizadas
  FROM (
    SELECT to_char(dt,'YYYY-MM') AS k, to_char(dt,'Mon/YY') AS mes,
           count(DISTINCT modelo_id) AS modelos, SUM(grade) AS grade
    FROM fin
    WHERE dt IS NOT NULL AND (p_inicio IS NULL OR dt >= p_inicio) AND (p_fim IS NULL OR dt <= p_fim)
    GROUP BY 1, 2
  ) y;

  -- SLA por terceirizado
  WITH entregas AS (
    -- Fornecedor = empresa, senão representante, senão colaborador — senão o serviço
    -- (via rep/colaborador ou sem fornecedor) some do "SLA por serviço".
    SELECT COALESCE(emp.nome_fantasia, rep.nome, col.nome, '—') AS nome,
           COALESCE(ct.nome, 'Serviço') AS tipo, t.data_enviado, t.data_prevista, t.data_entregue,
           COALESCE(t.quantidade_recebida,0) AS qrec, COALESCE(t.quantidade_defeito,0) AS qdef
    FROM producao_terceirizados t JOIN cad c ON c.id = t.cad_id AND c.tenant_id = v_tenant JOIN modelos m ON m.id = c.modelo_id
      LEFT JOIN categorias_terceirizado ct ON ct.id = t.categoria_terceirizado_id
      LEFT JOIN empresas emp ON emp.id = t.empresa_id
      LEFT JOIN representantes rep ON rep.id = t.representante_id
      LEFT JOIN colaboradores col ON col.id = t.colaborador_id
    WHERE (p_colecao IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = p_colecao) AND (p_linha IS NULL OR m.linha_id = p_linha)
      AND public._modelo_no_periodo(m.mes_id, m.ano_id, p_inicio, p_fim)
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'nome', nome, 'tipo', tipo, 'slaMedio', slaMedio, 'atrasos', atrasos, 'total', total,
      'pecasProduzidas', pecasProduzidas, 'pecasDefeito', pecasDefeito,
      'taxaDefeito', CASE WHEN pecasProduzidas > 0 THEN ROUND((pecasDefeito::numeric / pecasProduzidas) * 100, 2) ELSE 0 END
    )), '[]'::jsonb)
  INTO v_sla
  FROM (
    SELECT e.nome AS nome, e.tipo AS tipo,
      AVG(EXTRACT(EPOCH FROM (e.data_entregue::timestamp - e.data_enviado::timestamp))/86400)
        FILTER (WHERE e.data_enviado IS NOT NULL AND e.data_entregue IS NOT NULL) AS slaMedio,
      COUNT(*) FILTER (WHERE e.data_entregue IS NOT NULL AND e.data_prevista IS NOT NULL AND e.data_entregue > e.data_prevista) AS atrasos,
      COUNT(*) FILTER (WHERE e.data_enviado IS NOT NULL AND e.data_entregue IS NOT NULL) AS total,
      SUM(e.qrec) AS pecasProduzidas, SUM(e.qdef) AS pecasDefeito
    FROM entregas e
    GROUP BY e.nome, e.tipo
  ) s;

  -- KPI prazo
  WITH entregas2 AS (
    SELECT t.data_prevista, t.data_entregue
    FROM producao_terceirizados t JOIN cad c ON c.id=t.cad_id AND c.tenant_id=v_tenant JOIN modelos m ON m.id=c.modelo_id
    WHERE t.data_entregue IS NOT NULL AND t.data_prevista IS NOT NULL
      AND (p_colecao IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = p_colecao) AND (p_linha IS NULL OR m.linha_id = p_linha)
      AND public._modelo_no_periodo(m.mes_id, m.ano_id, p_inicio, p_fim)
  )
  SELECT count(*) FILTER (WHERE data_entregue <= data_prevista), count(*) FILTER (WHERE data_entregue > data_prevista), count(*)
  INTO v_no_prazo, v_atrasos, v_total FROM entregas2;

    -- Taxa de defeito por mês (entregas de Serviços): Σ defeito / Σ recebido * 100.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('mes', mes, 'taxa', taxa) ORDER BY k), '[]'::jsonb)
  INTO v_defeito_mes
  FROM (
    SELECT to_char(t.data_entregue,'YYYY-MM') AS k, to_char(t.data_entregue,'Mon/YY') AS mes,
           CASE WHEN SUM(COALESCE(t.quantidade_recebida,0)) > 0
                THEN ROUND(SUM(COALESCE(t.quantidade_defeito,0))::numeric / SUM(COALESCE(t.quantidade_recebida,0)) * 100, 2)
                ELSE 0 END AS taxa
    FROM producao_terceirizados t
    JOIN cad c ON c.id = t.cad_id AND c.tenant_id = v_tenant
    JOIN modelos m ON m.id = c.modelo_id
    WHERE t.data_entregue IS NOT NULL
      AND (p_colecao IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = p_colecao)
      AND (p_linha   IS NULL OR m.linha_id = p_linha)
    GROUP BY 1, 2
  ) d;

  WITH g AS (
    SELECT public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) AS nome, count(*) AS modelos,
           SUM(COALESCE((SELECT SUM(COALESCE(mg.grade_total,0)) FROM modelo_grades mg WHERE mg.modelo_id = m.id),0)) AS grade
    FROM modelos m
    WHERE m.tenant_id = v_tenant AND public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) IS NOT NULL
      AND (p_colecao IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = p_colecao)
      AND (p_linha IS NULL OR m.linha_id = p_linha)
    GROUP BY public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao)
  ), d AS (
    SELECT public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) AS nome,
           CASE WHEN SUM(COALESCE(t.quantidade_recebida,0)) > 0
                THEN ROUND(SUM(COALESCE(t.quantidade_defeito,0))::numeric / SUM(COALESCE(t.quantidade_recebida,0)) * 100, 2)
                ELSE 0 END AS defeito
    FROM producao_terceirizados t
    JOIN cad c ON c.id = t.cad_id AND c.tenant_id = v_tenant
    JOIN modelos m ON m.id = c.modelo_id
    WHERE t.data_entregue IS NOT NULL AND public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) IS NOT NULL
      AND (p_colecao IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = p_colecao)
      AND (p_linha IS NULL OR m.linha_id = p_linha)
    GROUP BY public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao)
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('nome', g.nome, 'modelos', g.modelos, 'grade', g.grade, 'defeito', COALESCE(d.defeito,0)) ORDER BY g.grade DESC), '[]'::jsonb)
  INTO v_por_colecao
  FROM g LEFT JOIN d ON d.nome = g.nome;

  WITH g AS (
    SELECT l.nome AS nome, count(*) AS modelos,
           SUM(COALESCE((SELECT SUM(COALESCE(mg.grade_total,0)) FROM modelo_grades mg WHERE mg.modelo_id = m.id),0)) AS grade
    FROM modelos m JOIN linhas l ON l.id = m.linha_id
    WHERE m.tenant_id = v_tenant
      AND (p_colecao IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = p_colecao)
      AND (p_linha IS NULL OR m.linha_id = p_linha)
    GROUP BY l.nome
  ), d AS (
    SELECT l.nome AS nome,
           CASE WHEN SUM(COALESCE(t.quantidade_recebida,0)) > 0
                THEN ROUND(SUM(COALESCE(t.quantidade_defeito,0))::numeric / SUM(COALESCE(t.quantidade_recebida,0)) * 100, 2)
                ELSE 0 END AS defeito
    FROM producao_terceirizados t
    JOIN cad c ON c.id = t.cad_id AND c.tenant_id = v_tenant
    JOIN modelos m ON m.id = c.modelo_id
    JOIN linhas l ON l.id = m.linha_id
    WHERE t.data_entregue IS NOT NULL
      AND (p_colecao IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = p_colecao)
      AND (p_linha IS NULL OR m.linha_id = p_linha)
    GROUP BY l.nome
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('nome', g.nome, 'modelos', g.modelos, 'grade', g.grade, 'defeito', COALESCE(d.defeito,0)) ORDER BY g.grade DESC), '[]'::jsonb)
  INTO v_por_linha
  FROM g LEFT JOIN d ON d.nome = g.nome;

RETURN jsonb_build_object(
    'defeitoPorMes', v_defeito_mes,
    'porColecao', v_por_colecao, 'porLinha', v_por_linha,
    'timeline', v_timeline, 'kanbanDev', v_kanban, 'aprovadoNaoLancado', v_aprov_nao_lanc, 'cortesPorMes', v_cortes, 'usaCorte', v_usa_corte, 'finalizadasPorMes', v_finalizadas, 'slaPorTerc', v_sla,
    'kpiPrazo', jsonb_build_object('noPrazo', v_no_prazo, 'atrasadas', v_atrasos,
      'pct', CASE WHEN v_total > 0 THEN ROUND((v_no_prazo::numeric/v_total)*100) ELSE 0 END),
    'filtros', jsonb_build_object(
      'colecoes', COALESCE((SELECT jsonb_agg(DISTINCT x.r) FROM (SELECT public._modelo_colecao_rotulo(m2.tenant_id, m2.colecao_id, m2.colecao) AS r FROM modelos m2 WHERE m2.tenant_id = v_tenant) x WHERE x.r IS NOT NULL), '[]'::jsonb),
      'linhas', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'nome',nome) ORDER BY nome) FROM linhas WHERE tenant_id = v_tenant), '[]'::jsonb)
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public._exportar_produtos_core(_tenant uuid, _colecao text, _subcolecao text, _campos text[], _niveis text[], _limite integer, _offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_catalogo constant text[] := ARRAY['nome', 'ref_sku', 'preco_anterior', 'preco_venda', 'preco_atacado', 'preco_custo',
    'peso', 'ncm', 'titulo', 'descricao', 'keywords', 'metatag', 'comprimento', 'largura', 'altura', 'foto', 'colecao',
    'categoria_tecido', 'linha', 'subcolecao', 'origem', 'grupo', 'categoria', 'subcategoria1', 'subcategoria2',
    'cor_base', 'cor_apelido', 'tamanho',
    'versao',
    -- campos de FLUXO (16 chaves; cada uma com WHEN proprio no CASE do pai) - NAO remover este marcador: a guarda da migration o usa
    'servicos', 'servicos_fornecedores', 'servicos_status', 'servico_status_geral', 'servicos_total', 'status_kanban', 'lancado', 'lancamento', 'status_cq',
    'direcionamento', 'data_desenho_tecnico', 'data_piloto', 'data_aprovacao', 'data_lancamento', 'custo_previsto', 'custo_real', 'mao_obra_total',
    -- 1 linha por servico (NAO remover: guarda da migration) - 4 chaves de servico (WHEN no CASE do pai)
    'servico_nome', 'servico_fornecedor', 'servico_valor', 'servico_status',
    -- 2 CAMPOS-MESTRE de grade (NAO sao coluna: expandem em gplan__<tam>/greal__<tam> no nivel cor) - NAO remover: a guarda da migration o usa
    -- grade: colunas dinamicas gplan__/greal__ (nivel cor)
    -- grade total no SKU (soma das cores por tamanho) - NAO remover: a guarda da migration o usa
    'grade_qtd_planejada', 'grade_qtd_real',
    -- tecido + shooting POR COR (Task 3) - NAO remover: a guarda da migration o usa
    'tecido', 'shooting_status', 'shooting_data',
    -- status do planejamento com o nome da tela, lacrado Sim ou Nao e molde: escalares do produto (niveis 1 e 2)
    'status_planejamento', 'lacrado', 'molde'];
  v_ruim text;
  v_campos text[];
  v_niveis text[];
  v_col text := nullif(btrim(coalesce(_colecao, '')), '');
  v_sub text := nullif(_subcolecao, '');
  v_n1 boolean;
  v_n2 boolean;
  v_n3 boolean;
  v_total integer;
  v_ids uuid[];
  v_custos jsonb := '{}'::jsonb;
  v_kw text;
  v_prefixo text;
  v_precisa_auto boolean;
  v_precisa_extras boolean;
  v_tem_cor boolean;
  v_tem_apelido boolean;
  v_tem_tam boolean;
  v_tem_ref boolean;
  r record;
  s record;
  c text;
  v_val jsonb;
  v_pai jsonb;
  v_meta jsonb;
  v_fil jsonb;
  v_c jsonb;
  v_custo numeric;
  v_titulo_auto text;
  v_preco_auto numeric;
  v_extras jsonb;
  v_tipo text;
  v_tam text;
  v_var_atual uuid;
  v_cfg jsonb;
  v_cfg2 jsonb;
  v_partes text[];
  v_pos integer;
  v_sep jsonb;
  v_sep_dep text;
  v_skus_cor jsonb;
  v_fil2 jsonb;
  v_l1 jsonb[] := '{}'::jsonb[];
  v_l2 jsonb[] := '{}'::jsonb[];
  v_l3 jsonb[] := '{}'::jsonb[];
  v_niv jsonb := '{}'::jsonb;
  v_pode_custo boolean;
  -- buffers/pre-cargas dos campos de fluxo (usados pelas Tasks 2-5; declarados aqui para nao reeditar o DECLARE)
  v_servicos jsonb := '{}'::jsonb;
  v_mo jsonb := '{}'::jsonb;
  v_sv jsonb;
  v_fl jsonb;
  v_fluxo jsonb := '{}'::jsonb;
  -- expansao 1 linha por servico (Task 2 preenche; declarados aqui para nao reeditar o DECLARE)
  v_servico_linhas jsonb := '{}'::jsonb;
  v_svl jsonb;
  v_lin jsonb;
  v_srow jsonb;
  -- grade como colunas (nivel cor): flags dos 2 mestres, tamanhos da loja (na ordem), colunas dinamicas e pre-cargas por produto
  v_tem_gplan boolean;
  v_tem_greal boolean;
  v_grade_on boolean := false;
  v_tamanhos jsonb;
  v_tams text[] := '{}'::text[];
  v_gcols text[] := '{}'::text[];
  v_gt text;
  v_gp jsonb;
  v_gr jsonb;
  v_gcad uuid;
  v_gx jsonb;
  v_gq numeric;
  v_grade_sku jsonb;
  -- shooting_status / shooting_data (por variante, nivel cor): pre-carga {modelo_id: {cq_id, sv}} e o do modelo corrente
  v_shoot jsonb := '{}'::jsonb;
  v_sh jsonb;
  v_shsv jsonb;
  v_shx jsonb;
  v_shdata text;
BEGIN
  IF _tenant IS NULL THEN
    RAISE EXCEPTION 'exportar_sem_loja' USING ERRCODE = 'P0001';
  END IF;

  -- custo so para quem pode ver custos (mesmo portao do resto do app); o _core roda como DEFINER, entao a decisao vem do JWT do chamador
  v_pode_custo := public._pode_ver_custos();

  -- campos: so chaves do catalogo, sem repetir, na ORDEM pedida
  IF _campos IS NULL OR cardinality(_campos) = 0 THEN
    RAISE EXCEPTION 'exportar_campos_vazio' USING ERRCODE = 'P0001';
  END IF;
  SELECT x INTO v_ruim FROM unnest(_campos) AS u(x) WHERE x IS NULL OR NOT (x = ANY (v_catalogo)) LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'exportar_campo_invalido: %', coalesce(v_ruim, 'null') USING ERRCODE = 'P0001';
  END IF;
  v_campos := ARRAY(SELECT d.x FROM (SELECT DISTINCT ON (u.x) u.x, u.n FROM unnest(_campos) WITH ORDINALITY AS u(x, n)
                                      ORDER BY u.x, u.n) d ORDER BY d.n);

  -- os 2 mestres de grade NAO sao coluna: viram flags e saem de v_campos (nao entram em 'colunas' nem no CASE do pai)
  v_tem_gplan := 'grade_qtd_planejada' = ANY (v_campos);
  v_tem_greal := 'grade_qtd_real' = ANY (v_campos);
  v_campos := array_remove(array_remove(v_campos, 'grade_qtd_planejada'), 'grade_qtd_real');

  -- niveis: '1' | '2' | '3'
  IF _niveis IS NULL OR cardinality(_niveis) = 0 THEN
    RAISE EXCEPTION 'exportar_niveis_vazio' USING ERRCODE = 'P0001';
  END IF;
  SELECT x INTO v_ruim FROM unnest(_niveis) AS u(x) WHERE x IS NULL OR x NOT IN ('1', '2', '3') LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'exportar_nivel_invalido: %', coalesce(v_ruim, 'null') USING ERRCODE = 'P0001';
  END IF;
  v_niveis := ARRAY(SELECT DISTINCT u.x FROM unnest(_niveis) AS u(x) ORDER BY 1);
  v_n1 := '1' = ANY (v_niveis);
  v_n2 := '2' = ANY (v_niveis);
  v_n3 := '3' = ANY (v_niveis);

  IF _limite IS NOT NULL AND _limite < 1 THEN
    RAISE EXCEPTION 'exportar_limite_invalido' USING ERRCODE = 'P0001';
  END IF;

  -- RECORTE: todos os modelos da loja (as 3 origens), reprovados INCLUIDOS; colecao = nome do OTB senao o texto livre.
  SELECT count(*) INTO v_total
    FROM public.modelos m
    LEFT JOIN public.colecoes co ON co.id = m.colecao_id AND co.tenant_id = m.tenant_id
   WHERE m.tenant_id = _tenant
     AND (v_col IS NULL
          OR coalesce(co.nome::text, nullif(btrim(coalesce(m.colecao::text, '')), '')) = v_col
          OR m.colecao_id::text = lower(v_col))
     AND (v_sub IS NULL OR m.subcolecao = v_sub);

  v_ids := ARRAY(
    SELECT m.id
      FROM public.modelos m
      LEFT JOIN public.colecoes co ON co.id = m.colecao_id AND co.tenant_id = m.tenant_id
     WHERE m.tenant_id = _tenant
       AND (v_col IS NULL
            OR coalesce(co.nome::text, nullif(btrim(coalesce(m.colecao::text, '')), '')) = v_col
            OR m.colecao_id::text = lower(v_col))
       AND (v_sub IS NULL OR m.subcolecao = v_sub)
     ORDER BY m.nome, m.id
     LIMIT _limite
    OFFSET coalesce(_offset, 0));

  v_tem_ref := 'ref_sku' = ANY (v_campos);
  v_tem_cor := 'cor_base' = ANY (v_campos);
  v_tem_apelido := 'cor_apelido' = ANY (v_campos);
  v_tem_tam := 'tamanho' = ANY (v_campos);
  v_precisa_auto := v_campos && ARRAY['titulo', 'preco_anterior']::text[];
  v_precisa_extras := v_campos && ARRAY['colecao', 'categoria_tecido', 'linha', 'tecido']::text[];

  -- GRADE COMO COLUNAS: nos niveis SKU (v_n1: soma das cores) e cor (v_n2: por variante), com algum mestre. Tamanhos = tenant_config.tamanhos_grade NA ORDEM (sem repetir). Emite-se a coluna
  -- de TODO tamanho da loja (conjunto estavel entre paginas do _offset), vazia onde o produto nao tem; 'colunas' lista a expansao DEPOIS das normais,
  -- na ordem tamanho x [planejada, real]. Sem nivel SKU nem cor: nenhuma coluna de grade (o front avisa).
  IF (v_n1 OR v_n2) AND (v_tem_gplan OR v_tem_greal) THEN
    SELECT coalesce(tc.tamanhos_grade, '[]'::jsonb) INTO v_tamanhos FROM public.tenant_config tc WHERE tc.tenant_id = _tenant;
    IF jsonb_typeof(v_tamanhos) = 'array' THEN
      v_tams := ARRAY(SELECT d.x FROM (SELECT DISTINCT ON (e.value) e.value AS x, e.n FROM jsonb_array_elements_text(v_tamanhos) WITH ORDINALITY AS e(value, n)
                                        ORDER BY e.value, e.n) d ORDER BY d.n);
    END IF;
    IF cardinality(v_tams) > 0 THEN
      v_grade_on := true;
      FOREACH v_gt IN ARRAY v_tams LOOP
        IF v_tem_gplan THEN v_gcols := v_gcols || ('gplan__' || v_gt); END IF;
        IF v_tem_greal THEN v_gcols := v_gcols || ('greal__' || v_gt); END IF;
      END LOOP;
    END IF;
  END IF;

  IF 'keywords' = ANY (v_campos) THEN
    SELECT tc.keywords INTO v_kw FROM public.tenant_config tc WHERE tc.tenant_id = _tenant;
  END IF;
  v_prefixo := _tenant::text || '/';

  -- SKU ate a cor (nivel 2): o formato da loja SEM a parte 'tamanho' (UMA leitura; o mesmo para todos os produtos)
  IF v_n2 AND v_tem_ref THEN
    SELECT tc.sku_config INTO v_cfg FROM public.tenant_config tc WHERE tc.tenant_id = _tenant;
    v_cfg2 := v_cfg;
    IF v_cfg IS NOT NULL AND jsonb_typeof(v_cfg -> 'partes') = 'array' THEN
      v_partes := ARRAY(SELECT e.value FROM jsonb_array_elements_text(v_cfg -> 'partes') WITH ORDINALITY AS e(value, n) ORDER BY e.n);
      v_pos := array_position(v_partes, 'tamanho');
      IF v_pos IS NOT NULL THEN
        v_sep := CASE WHEN jsonb_typeof(v_cfg -> 'separadores') = 'object' THEN v_cfg -> 'separadores' ELSE '{}'::jsonb END;
        -- o separador anda com a parte que vem DEPOIS dele: tirado o tamanho, o "tamanho|prox" liga a parte anterior a prox
        IF v_pos > 1 AND v_pos < cardinality(v_partes) THEN
          v_sep_dep := v_sep ->> ('tamanho|' || v_partes[v_pos + 1]);
          IF v_sep_dep IS NOT NULL THEN
            v_sep := v_sep || jsonb_build_object(v_partes[v_pos - 1] || '|' || v_partes[v_pos + 1], v_sep_dep);
          END IF;
        END IF;
        v_cfg2 := jsonb_set(jsonb_set(v_cfg, '{partes}', to_jsonb(array_remove(v_partes, 'tamanho'))), '{separadores}', v_sep);
      END IF;
    END IF;
  END IF;

  -- custo: UMA chamada para todos os produtos do recorte (so com a coluna pedida); a mascara de permissao e aplicada nos WHEN de preco_custo/custo_previsto/custo_real
  IF v_campos && ARRAY['preco_custo', 'custo_previsto', 'custo_real']::text[] AND cardinality(v_ids) > 0 THEN
    v_custos := coalesce(public._custo_unitario_modelos_core(v_ids), '{}'::jsonb);
  END IF;

  -- SERVICOS (Task 2; alias 'sm' porque 's' e a variavel record do loop): UMA pre-carga em lote -> {modelo_id: {nomes, fornecedores, status_por, estado, total}} (so com alguma chave
  -- de servico pedida; 'mao_obra_total' tambem dispara para a Task 3 reaproveitar o total). Linha sem categoria = 'Geral (legado)'.
  IF v_campos && ARRAY['servicos', 'servicos_fornecedores', 'servicos_status', 'servico_status_geral', 'servicos_total', 'mao_obra_total']::text[]
     AND cardinality(v_ids) > 0 THEN
    SELECT coalesce(jsonb_object_agg(x.modelo_id::text, x.obj), '{}'::jsonb) INTO v_servicos
      FROM (
        SELECT m.id AS modelo_id, jsonb_build_object(
          'nomes', (SELECT string_agg(coalesce(ct.nome, 'Geral (legado)'), '; ' ORDER BY coalesce(ct.nome, 'Geral (legado)'))
                      FROM public.modelo_servico_mo sm
                      LEFT JOIN public.categorias_terceirizado ct ON ct.id = sm.categoria_terceirizado_id
                     WHERE sm.modelo_id = m.id),
          'fornecedores', (SELECT string_agg(coalesce(ct.nome, 'Geral (legado)') || ': ' || coalesce(e.nome_fantasia, '—'), '; '
                                             ORDER BY coalesce(ct.nome, 'Geral (legado)'))
                             FROM public.modelo_servico_mo sm
                             LEFT JOIN public.categorias_terceirizado ct ON ct.id = sm.categoria_terceirizado_id
                             LEFT JOIN public.empresas e ON e.id = sm.empresa_id AND e.tenant_id = sm.tenant_id
                            WHERE sm.modelo_id = m.id),
          'status_por', (SELECT string_agg(coalesce(ct.nome, 'Geral (legado)') || ': ' ||
                                           CASE WHEN sm.aprovado IS TRUE THEN 'aprovado' WHEN sm.aprovado IS FALSE THEN 'reprovado' ELSE 'pendente' END,
                                           '; ' ORDER BY coalesce(ct.nome, 'Geral (legado)'))
                           FROM public.modelo_servico_mo sm
                           LEFT JOIN public.categorias_terceirizado ct ON ct.id = sm.categoria_terceirizado_id
                          WHERE sm.modelo_id = m.id),
          'estado', CASE
              WHEN NOT EXISTS (SELECT 1 FROM public.modelo_servico_mo sm WHERE sm.modelo_id = m.id) THEN 'sem_servico'
              WHEN EXISTS (SELECT 1 FROM public.modelo_servico_mo sm WHERE sm.modelo_id = m.id AND sm.aprovado = false) THEN 'reprovada'
              WHEN EXISTS (SELECT 1 FROM public.modelo_servico_mo sm WHERE sm.modelo_id = m.id AND sm.aprovado IS NULL) THEN 'pendente'
              ELSE 'aprovada' END,
          'total', (SELECT sum(sm.valor) FROM public.modelo_servico_mo sm WHERE sm.modelo_id = m.id),
          -- mao de obra = so os servicos APROVADOS (aprovado = true); servicos_total (acima) = todos
          'total_aprovado', (SELECT sum(sm.valor) FROM public.modelo_servico_mo sm WHERE sm.modelo_id = m.id AND sm.aprovado = true)
        ) AS obj
          FROM unnest(v_ids) AS u(id)
          JOIN public.modelos m ON m.id = u.id AND m.tenant_id = _tenant
      ) x;
  END IF;

  -- 1 LINHA POR SERVICO: pre-carga em lote -> {modelo_id: [{nome, fornecedor, valor, status}]} (so com alguma chave de servico pedida).
  -- Mesmos joins/rotulos de v_servicos ('Geral (legado)' sem categoria; fornecedor '—' sem empresa); ordem por nome do servico e sm.id.
  -- Modelo sem servico fica fora do mapa (jsonb_agg de zero linhas = null) -> 1 linha com servico_* null.
  IF v_campos && ARRAY['servico_nome', 'servico_fornecedor', 'servico_valor', 'servico_status']::text[]
     AND cardinality(v_ids) > 0 THEN
    SELECT coalesce(jsonb_object_agg(x.modelo_id::text, x.arr) FILTER (WHERE x.arr IS NOT NULL), '{}'::jsonb) INTO v_servico_linhas
      FROM (
        SELECT m.id AS modelo_id, (
          SELECT jsonb_agg(jsonb_build_object(
                   'nome', coalesce(ct.nome, 'Geral (legado)'),
                   'fornecedor', coalesce(e.nome_fantasia, '—'),
                   'valor', sm.valor,
                   'status', CASE WHEN sm.aprovado IS TRUE THEN 'aprovado' WHEN sm.aprovado IS FALSE THEN 'reprovado' ELSE 'pendente' END
                 ) ORDER BY coalesce(ct.nome, 'Geral (legado)'), sm.id)
            FROM public.modelo_servico_mo sm
            LEFT JOIN public.categorias_terceirizado ct ON ct.id = sm.categoria_terceirizado_id
            LEFT JOIN public.empresas e ON e.id = sm.empresa_id AND e.tenant_id = sm.tenant_id
           WHERE sm.modelo_id = m.id
        ) AS arr
          FROM unnest(v_ids) AS u(id)
          JOIN public.modelos m ON m.id = u.id AND m.tenant_id = _tenant
      ) x;
  END IF;

  -- CQ + DIRECIONAMENTO (Task 5): UMA pre-carga em lote -> {modelo_id: {cq, dir}} a partir do cad do modelo (+ controle_qualidade).
  -- cad/controle_qualidade nao tem UNIQUE por modelo/cad: com mais de um, vale o cad MAIS RECENTE e o CQ mais recente (determinístico).
  -- Sem CQ gravado = 'pendente' nos dois lados; cad sem acabamento nao tem etapa Pos.
  IF v_campos && ARRAY['status_cq', 'direcionamento']::text[] AND cardinality(v_ids) > 0 THEN
    SELECT coalesce(jsonb_object_agg(cd.modelo_id::text, jsonb_build_object(
             'cq', CASE WHEN cd.sem_acabamento THEN 'Pré: ' || coalesce(cd.status, 'pendente') || '; sem acabamento'
                        ELSE 'Pré: ' || coalesce(cd.status, 'pendente') || '; Pós: ' || coalesce(cd.status_pos, 'pendente') END,
             'dir', nullif(cd.direcionamento_status, ''))), '{}'::jsonb)
      INTO v_fluxo
      FROM (
        SELECT DISTINCT ON (cad.modelo_id) cad.modelo_id, cad.sem_acabamento, cad.direcionamento_status, cq.status, cq.status_pos
          FROM unnest(v_ids) AS u(id)
          JOIN public.cad cad ON cad.modelo_id = u.id AND cad.tenant_id = _tenant
          LEFT JOIN public.controle_qualidade cq ON cq.cad_id = cad.id
         ORDER BY cad.modelo_id, cad.created_at DESC NULLS LAST, cad.id DESC, cq.created_at DESC NULLS LAST, cq.id DESC
      ) cd;
  END IF;

  -- shooting_status / shooting_data (por variante, nivel cor): UMA pre-carga em lote -> {modelo_id: {cq_id, sv}} do CQ mais recente do cad mais recente
  -- (mesmo criterio de v_fluxo). sv = controle_qualidade.shooting_variantes (jsonb {"<variante_ordem>": {"foto": bool, "data": "yyyy-mm-dd"}}) = FONTE DA
  -- VERDADE do shooting por cor; sem CQ = fora do mapa.
  IF ('shooting_status' = ANY (v_campos) OR 'shooting_data' = ANY (v_campos)) AND cardinality(v_ids) > 0 THEN
    SELECT coalesce(jsonb_object_agg(cd.modelo_id::text, jsonb_build_object('cq_id', cd.cq_id, 'sv', coalesce(cd.sv, '{}'::jsonb))), '{}'::jsonb)
      INTO v_shoot
      FROM (
        SELECT DISTINCT ON (cad.modelo_id) cad.modelo_id, cq.id AS cq_id, cq.shooting_variantes AS sv
          FROM unnest(v_ids) AS u(id)
          JOIN public.cad cad ON cad.modelo_id = u.id AND cad.tenant_id = _tenant
          JOIN public.controle_qualidade cq ON cq.cad_id = cad.id
         ORDER BY cad.modelo_id, cad.created_at DESC NULLS LAST, cad.id DESC, cq.created_at DESC NULLS LAST, cq.id DESC
      ) cd;
  END IF;

  FOR r IN
    SELECT m AS mo,
           coalesce((SELECT ip.estado FROM public.integracao_produtos ip WHERE ip.modelo_id = m.id AND ip.tenant_id = m.tenant_id
                      ORDER BY ip.atualizado_em DESC NULLS LAST, ip.id LIMIT 1), 'nao_integravel')::text AS ie,
           gp.nome::text AS g_nome, cp.nome::text AS c_nome, s1.nome::text AS s1_nome, s2.nome::text AS s2_nome
      FROM unnest(v_ids) WITH ORDINALITY AS u(id, n)
      JOIN public.modelos m ON m.id = u.id AND m.tenant_id = _tenant
      LEFT JOIN public.categorias_produto cp ON cp.id = m.categoria_principal_id AND cp.tenant_id = m.tenant_id
      LEFT JOIN public.grupos_produto gp ON gp.id = cp.grupo_id AND gp.tenant_id = m.tenant_id
      LEFT JOIN public.subcategorias1_produto s1 ON s1.id = m.subcategoria1_id AND s1.tenant_id = m.tenant_id
      LEFT JOIN public.subcategorias2_produto s2 ON s2.id = m.subcategoria2_id AND s2.tenant_id = m.tenant_id
     ORDER BY u.n
  LOOP
    v_c := v_custos -> (r.mo).id::text;
    v_custo := CASE WHEN coalesce((v_c ->> 'confirmado')::boolean, false) THEN (v_c ->> 'real')::numeric
                    ELSE (v_c ->> 'previsto')::numeric END;
    v_sv := v_servicos -> (r.mo).id::text;
    v_svl := v_servico_linhas -> (r.mo).id::text;
    v_fl := v_fluxo -> (r.mo).id::text;
    v_sh := v_shoot -> (r.mo).id::text;
    v_shsv := CASE WHEN jsonb_typeof(v_sh -> 'sv') = 'object' THEN v_sh -> 'sv' ELSE '{}'::jsonb END;
    v_titulo_auto := NULL;
    v_preco_auto := NULL;
    IF v_precisa_auto THEN
      SELECT a.titulo_auto, a.preco_auto INTO v_titulo_auto, v_preco_auto FROM public._modelo_automaticos((r.mo).id) a;
    END IF;
    v_extras := CASE WHEN v_precisa_extras THEN public._integracao_extras((r.mo).id) ELSE NULL END;

    -- linha do PAI: os campos pedidos (cor/tamanho so existem nas linhas filhas)
    v_pai := '{}'::jsonb;
    FOREACH c IN ARRAY v_campos LOOP
      v_val := CASE c
        WHEN 'nome' THEN to_jsonb(nullif(btrim((r.mo).nome::text), ''))
        WHEN 'ref_sku' THEN to_jsonb(nullif(btrim(coalesce((r.mo).ref::text, '')), ''))
        WHEN 'preco_anterior' THEN to_jsonb(public._integracao_num(coalesce((r.mo).preco_anterior, v_preco_auto), 2)::numeric)
        WHEN 'preco_venda' THEN to_jsonb(public._integracao_num((r.mo).preco_venda, 2)::numeric)
        WHEN 'preco_atacado' THEN to_jsonb(public._integracao_num((r.mo).preco_atacado, 2)::numeric)
        WHEN 'preco_custo' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num(v_custo, 2)::numeric) ELSE NULL END
        WHEN 'peso' THEN to_jsonb(public._integracao_num((r.mo).peso_kg, 3)::numeric)
        WHEN 'ncm' THEN to_jsonb(nullif(btrim(coalesce((r.mo).ncm, '')), ''))
        WHEN 'titulo' THEN to_jsonb(coalesce(nullif(btrim(coalesce((r.mo).titulo_pagina, '')), ''), v_titulo_auto))
        WHEN 'descricao' THEN to_jsonb(nullif(btrim(coalesce((r.mo).descricao_produto, '')), ''))
        WHEN 'metatag' THEN to_jsonb(nullif(btrim(coalesce((r.mo).descricao_produto, '')), ''))
        WHEN 'keywords' THEN to_jsonb(coalesce(nullif(btrim(coalesce((r.mo).keywords, '')), ''), nullif(btrim(coalesce(v_kw, '')), ''))) -- keywords por produto (T2): efetivo POR PRODUTO (proprio, senao o padrao da loja)
        WHEN 'comprimento' THEN to_jsonb(public._integracao_num((r.mo).comprimento_cm, NULL)::numeric)
        WHEN 'largura' THEN to_jsonb(public._integracao_num((r.mo).largura_cm, NULL)::numeric)
        WHEN 'altura' THEN to_jsonb(public._integracao_num((r.mo).altura_cm, NULL)::numeric)
        WHEN 'foto' THEN to_jsonb(nullif(array_to_string(
          ARRAY(SELECT p.x FROM unnest(coalesce((r.mo).fotos_modelo, '{}'::text[])) WITH ORDINALITY AS p(x, n)
                 WHERE starts_with(p.x, v_prefixo) AND p.x !~ '(^|/)\.{1,2}(/|$)' ORDER BY p.n), ' | '), ''))
        WHEN 'colecao' THEN to_jsonb(v_extras ->> 'colecao')
        WHEN 'categoria_tecido' THEN to_jsonb(v_extras ->> 'categoria_tecido')
        WHEN 'tecido' THEN to_jsonb(v_extras ->> 'tecido')
        WHEN 'linha' THEN to_jsonb(v_extras ->> 'linha')
        WHEN 'subcolecao' THEN to_jsonb(nullif(btrim(coalesce((r.mo).subcolecao, '')), ''))
        WHEN 'origem' THEN to_jsonb(coalesce((r.mo).origem, 'interno'))
        WHEN 'versao' THEN to_jsonb((r.mo).versao)
        WHEN 'grupo' THEN to_jsonb(nullif(btrim(coalesce(r.g_nome, '')), ''))
        WHEN 'categoria' THEN to_jsonb(nullif(btrim(coalesce(r.c_nome, '')), ''))
        WHEN 'subcategoria1' THEN to_jsonb(nullif(btrim(coalesce(r.s1_nome, '')), ''))
        WHEN 'subcategoria2' THEN to_jsonb(nullif(btrim(coalesce(r.s2_nome, '')), ''))
        -- campos de fluxo: servicos/MO vem da pre-carga v_servicos; custo previsto/real de v_custos; CQ/direcionamento de v_fluxo
        WHEN 'servicos' THEN to_jsonb(nullif(v_sv ->> 'nomes', ''))
        WHEN 'servicos_fornecedores' THEN to_jsonb(nullif(v_sv ->> 'fornecedores', ''))
        WHEN 'servicos_status' THEN to_jsonb(nullif(v_sv ->> 'status_por', ''))
        WHEN 'servico_status_geral' THEN to_jsonb(coalesce(v_sv ->> 'estado', 'sem_servico'))
        WHEN 'servicos_total' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_sv ->> 'total')::numeric, 2)::numeric) ELSE NULL END
        -- etapa do kanban: rotulo do board da loja (chave fora do board = initcap da chave); sem etapa = vazio
        WHEN 'status_kanban' THEN to_jsonb(
          CASE WHEN nullif(btrim(coalesce((r.mo).status_desenvolvimento, '')), '') IS NULL THEN NULL
               ELSE coalesce(
                 (SELECT k.lbl FROM public._kanban_status_rows(_tenant) k WHERE k.key = btrim((r.mo).status_desenvolvimento) LIMIT 1),
                 initcap(replace(btrim((r.mo).status_desenvolvimento), '_', ' '))) END)
        WHEN 'lancado' THEN to_jsonb(CASE WHEN (r.mo).lancado IS TRUE THEN 'Sim' ELSE 'Não' END)
        WHEN 'lancamento' THEN to_jsonb(nullif(btrim(coalesce((r.mo).semana, '')), ''))
        -- status do planejamento com o nome da tela (valor fora da lista = initcap), lacrado Sim ou Nao, molde aparado (vazio = null)
        WHEN 'status_planejamento' THEN to_jsonb(CASE coalesce(nullif(btrim(coalesce((r.mo).status_planejamento,'')),''),'em_planejamento') WHEN 'em_planejamento' THEN 'Em planejamento' WHEN 'planejado' THEN 'Em desenvolvimento' WHEN 'aprovado' THEN 'Aprovado' WHEN 'reprovado' THEN 'Reprovado' ELSE initcap(replace(btrim((r.mo).status_planejamento),'_',' ')) END)
        WHEN 'lacrado' THEN to_jsonb(CASE WHEN (r.mo).lacrado IS TRUE THEN 'Sim' ELSE 'Não' END)
        WHEN 'molde' THEN to_jsonb(nullif(btrim(coalesce((r.mo).molde, '')), ''))
        WHEN 'status_cq' THEN to_jsonb(v_fl ->> 'cq')
        WHEN 'direcionamento' THEN to_jsonb(v_fl ->> 'dir')
        -- datas do fluxo em dd/mm/aaaa (to_char de date null = null: vazio honesto)
        WHEN 'data_desenho_tecnico' THEN to_jsonb(to_char((r.mo).data_desenho_tecnico, 'DD/MM/YYYY'))
        -- [equipe dinamica] data_piloto = data da 1a linha tipo='piloteiro' COM data (ordem, created_at, id); nenhuma com data = null. NAO exige colaborador_id (o legado data_piloto1 ja era independente de piloteiro1_id)
        WHEN 'data_piloto' THEN to_jsonb(to_char((SELECT mc.data FROM public.modelo_colaboradores mc WHERE mc.modelo_id = (r.mo).id AND mc.tenant_id = _tenant AND mc.tipo = 'piloteiro' AND mc.data IS NOT NULL ORDER BY mc.ordem, mc.created_at, mc.id LIMIT 1), 'DD/MM/YYYY'))
        WHEN 'data_aprovacao' THEN to_jsonb(to_char((r.mo).data_aprovacao, 'DD/MM/YYYY'))
        WHEN 'data_lancamento' THEN to_jsonb(to_char((r.mo).data_lancamento, 'DD/MM/YYYY'))
        WHEN 'custo_previsto' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_c ->> 'previsto')::numeric, 2)::numeric) ELSE NULL END
        WHEN 'custo_real' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_c ->> 'real')::numeric, 2)::numeric) ELSE NULL END
        WHEN 'mao_obra_total' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_sv ->> 'total_aprovado')::numeric, 2)::numeric) ELSE NULL END
        -- colunas por servico (Task 1: inertes; a Task 2 expande 1 linha por servico)
        WHEN 'servico_nome' THEN NULL
        WHEN 'servico_fornecedor' THEN NULL
        WHEN 'servico_valor' THEN NULL
        WHEN 'servico_status' THEN NULL
        ELSE NULL  -- cor_base / cor_apelido / tamanho: so nas linhas filhas
      END;
      v_pai := v_pai || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
    END LOOP;

    -- chaves RESERVADAS (editavel): so no nivel 1; NAO entram em v_campos (catalogo) nem em v_pai (que alimenta os niveis 2/3)
    v_meta := jsonb_build_object('_modelo_id', (r.mo).id, '_rev', (r.mo).rev,
                                 '_origem', coalesce((r.mo).origem, 'interno'), '_integracao_estado', r.ie,
                                 '_keywords_proprio', nullif(btrim(coalesce((r.mo).keywords, '')), '')); -- keywords por produto (T2): o proprio do produto (null = herda); so reservada, fora de colunas

    -- grade (niveis SKU e cor): UMA leitura por produto -> {variante_numero: {tamanho: qtd}}. Planejada = modelo_grades.grades; real = cad_grades.grades_reais
    -- do CAD MAIS RECENTE do modelo (cad nao tem UNIQUE por modelo; mesmo criterio de v_fluxo). variante_numero = ordem da variante (= variante_ordem).
    -- Lida ANTES do nivel 1 (que soma as cores) e usada tambem pelas filhas do nivel 2 (por variante).
    v_gp := '{}'::jsonb;
    v_gr := '{}'::jsonb;
    v_gcad := NULL;
    IF v_grade_on AND (v_n1 OR v_n2) THEN
      IF v_tem_gplan THEN
        SELECT coalesce(jsonb_object_agg(g.variante_numero::text, g.grades ORDER BY g.created_at NULLS FIRST, g.id)
                        FILTER (WHERE jsonb_typeof(g.grades) = 'object'), '{}'::jsonb)
          INTO v_gp FROM public.modelo_grades g WHERE g.modelo_id = (r.mo).id;
      END IF;
      IF v_tem_greal THEN
        SELECT cad.id INTO v_gcad FROM public.cad cad WHERE cad.modelo_id = (r.mo).id AND cad.tenant_id = _tenant
         ORDER BY cad.created_at DESC NULLS LAST, cad.id DESC LIMIT 1;
        IF v_gcad IS NOT NULL THEN
          SELECT coalesce(jsonb_object_agg(cg.variante_numero::text, cg.grades_reais ORDER BY cg.created_at NULLS FIRST, cg.id)
                          FILTER (WHERE jsonb_typeof(cg.grades_reais) = 'object'), '{}'::jsonb)
            INTO v_gr FROM public.cad_grades cg WHERE cg.cad_id = v_gcad;
        END IF;
      END IF;
    END IF;

    -- GRADE TOTAL DO SKU (nivel 1): por tamanho da loja, a SOMA das quantidades de TODAS as cores (variantes) do produto. Mesma coercao do nivel cor
    -- (numero ou string numerica; o resto ignora). sum() de zero linhas / so nulos = NULL: nenhuma cor tem o tamanho = vazio honesto (NAO zero).
    -- Sem '_variante_ordem' na linha do SKU (nao existe soma de variante): o front deixa gplan__/greal__ SO LEITURA nesse nivel.
    v_grade_sku := '{}'::jsonb;
    IF v_grade_on AND v_n1 THEN
      FOREACH v_gt IN ARRAY v_tams LOOP
        IF v_tem_gplan THEN
          SELECT sum(CASE WHEN jsonb_typeof(e.value -> v_gt) = 'number' THEN ((e.value -> v_gt) #>> '{}')::numeric
                          WHEN jsonb_typeof(e.value -> v_gt) = 'string' AND btrim((e.value -> v_gt) #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$'
                            THEN btrim((e.value -> v_gt) #>> '{}')::numeric
                          ELSE NULL END)
            INTO v_gq FROM jsonb_each(v_gp) AS e(key, value) WHERE jsonb_typeof(e.value) = 'object';
          v_grade_sku := v_grade_sku || jsonb_build_object('gplan__' || v_gt, coalesce(to_jsonb(v_gq), 'null'::jsonb));
        END IF;
        IF v_tem_greal THEN
          SELECT sum(CASE WHEN jsonb_typeof(e.value -> v_gt) = 'number' THEN ((e.value -> v_gt) #>> '{}')::numeric
                          WHEN jsonb_typeof(e.value -> v_gt) = 'string' AND btrim((e.value -> v_gt) #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$'
                            THEN btrim((e.value -> v_gt) #>> '{}')::numeric
                          ELSE NULL END)
            INTO v_gq FROM jsonb_each(v_gr) AS e(key, value) WHERE jsonb_typeof(e.value) = 'object';
          v_grade_sku := v_grade_sku || jsonb_build_object('greal__' || v_gt, coalesce(to_jsonb(v_gq), 'null'::jsonb));
        END IF;
      END LOOP;
    END IF;

    -- nivel 1: com chave de servico marcada e o produto COM servicos, o PAI vira 1 linha por servico (dados do pai repetidos;
    -- valor mascarado por _pode_ver_custos()). Sem servico marcado, ou produto sem servico: 1 linha como sempre (servico_* null).
    IF v_campos && ARRAY['servico_nome', 'servico_fornecedor', 'servico_valor', 'servico_status']::text[]
       AND jsonb_typeof(v_svl) = 'array' AND jsonb_array_length(v_svl) > 0 THEN
      FOR v_srow IN SELECT e.value FROM jsonb_array_elements(v_svl) AS e(value) LOOP
        v_lin := v_pai
          || jsonb_build_object('servico_nome', coalesce(to_jsonb(v_srow ->> 'nome'), 'null'::jsonb))
          || jsonb_build_object('servico_fornecedor', coalesce(to_jsonb(v_srow ->> 'fornecedor'), 'null'::jsonb))
          || jsonb_build_object('servico_status', coalesce(to_jsonb(v_srow ->> 'status'), 'null'::jsonb))
          || jsonb_build_object('servico_valor', CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_srow ->> 'valor')::numeric, 2)::numeric) ELSE 'null'::jsonb END)
          || v_meta || v_grade_sku;
        IF v_n1 THEN v_l1 := v_l1 || v_lin; END IF;
      END LOOP;
    ELSE
      IF v_n1 THEN v_l1 := v_l1 || (v_pai || v_meta || v_grade_sku); END IF;
    END IF;
    -- niveis 2/3: o pai entra UMA vez, sem multiplicar (servico_* null, WHEN inertes do CASE)
    IF v_n2 THEN v_l2 := v_l2 || v_pai; END IF;
    IF v_n3 THEN v_l3 := v_l3 || v_pai; END IF;

    -- filhas: variante (cor) x tamanho com grade > 0 + SKU gravado, agrupadas por variante (a ordem da grade)
    IF v_n2 OR v_n3 THEN
      v_tipo := coalesce((r.mo).tamanho_tipo, 'letra');
      v_var_atual := NULL;
      -- nivel 2: SKU ate a cor por variante (variante_key -> sku), pelo resolvedor do SKU com o formato sem tamanho. As variantes
      -- vem das mesmas 3 origens de _skus_calc_ref_tipo (interno: Tecido 1; revenda; importado).
      v_skus_cor := '{}'::jsonb;
      IF v_n2 AND v_tem_ref THEN
        SELECT coalesce(jsonb_object_agg(x.vkey::text, x.sku), '{}'::jsonb) INTO v_skus_cor
          FROM (
            SELECT DISTINCT ON (va.vkey) va.vkey,
                   public._sku_resolver(
                     v_cfg2, (r.mo).ref::text,
                     CASE WHEN c2.id IS NULL THEN NULL ELSE jsonb_build_object('id', c2.id, 'nome', c2.nome, 'sigla', c2.sigla_sku) END,
                     CASE WHEN a2.id IS NULL THEN NULL ELSE jsonb_build_object('id', a2.id, 'nome', a2.nome, 'sigla', a2.sigla_sku) END,
                     NULL, v_tipo, NULL) ->> 'sku' AS sku
              FROM (
                SELECT public._sku_variante_key(vt.cor_id, vt.cor_apelido_id) AS vkey, mtv.ordem AS vordem, vt.cor_id AS vcor, vt.cor_apelido_id AS vapelido
                  FROM public.modelo_tecidos mt
                  JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                  JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
                 WHERE coalesce((r.mo).origem, 'interno') = 'interno' AND mt.modelo_id = (r.mo).id AND mt.tipo = 'tecido' AND mt.numero = 1
                UNION ALL
                SELECT public._sku_variante_key(pv.cor_id, pv.cor_apelido_id), pv.ordem, pv.cor_id, pv.cor_apelido_id
                  FROM public.produtos_acabados pa
                  JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
                 WHERE coalesce((r.mo).origem, 'interno') = 'revenda' AND pa.modelo_id = (r.mo).id
                UNION ALL
                SELECT public._sku_variante_key(iv.cor_id, iv.cor_apelido_id), iv.ordem, iv.cor_id, iv.cor_apelido_id
                  FROM public.produtos_importados pi
                  JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
                 WHERE coalesce((r.mo).origem, 'interno') = 'importado' AND pi.modelo_id = (r.mo).id
              ) va
              LEFT JOIN public.cores c2 ON c2.id = va.vcor
              LEFT JOIN public.cores_apelido a2 ON a2.id = va.vapelido
             ORDER BY va.vkey, va.vordem
          ) x;
      END IF;
      FOR s IN
        SELECT k.variante_key, k.variante_ordem, k.cor_nome, k.apelido_nome, k.tamanho_key, k.tamanho_ordem, sk.sku AS sku_gravado, k.sku AS sku_previsto
          FROM public._skus_calc_ref_tipo((r.mo).id, (r.mo).ref::text, v_tipo) k
          LEFT JOIN public.modelo_skus sk
            ON sk.modelo_id = (r.mo).id AND sk.tenant_id = (r.mo).tenant_id
           AND sk.variante_key = k.variante_key AND sk.tamanho_key = k.tamanho_key
         ORDER BY k.variante_ordem NULLS LAST, k.variante_key, k.tamanho_ordem NULLS LAST, k.tamanho_key
      LOOP
        v_fil := v_pai;
        IF v_tem_cor THEN v_fil := v_fil || jsonb_build_object('cor_base', coalesce(to_jsonb(s.cor_nome), 'null'::jsonb)); END IF;
        IF v_tem_apelido THEN v_fil := v_fil || jsonb_build_object('cor_apelido', coalesce(to_jsonb(s.apelido_nome), 'null'::jsonb)); END IF;
        -- nivel 2: 1 linha por variante de cor (na 1a vez que a variante aparece); tamanho fica vazio
        IF v_n2 AND v_var_atual IS DISTINCT FROM s.variante_key THEN
          v_fil2 := v_fil;
          IF v_tem_ref THEN
            v_fil2 := v_fil2 || jsonb_build_object('ref_sku', coalesce(to_jsonb(nullif(btrim(coalesce(v_skus_cor ->> s.variante_key::text, '')), '')), 'null'::jsonb));
          END IF;
          -- grade: 1 chave por tamanho da loja (na ordem), vazia (null, NAO zero) onde o produto/variante nao tem a quantidade
          IF v_grade_on THEN
            FOREACH v_gt IN ARRAY v_tams LOOP
              IF v_tem_gplan THEN
                v_gx := (v_gp -> s.variante_ordem::text) -> v_gt;
                v_gq := CASE WHEN jsonb_typeof(v_gx) = 'number' THEN (v_gx #>> '{}')::numeric
                             WHEN jsonb_typeof(v_gx) = 'string' AND btrim(v_gx #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$' THEN btrim(v_gx #>> '{}')::numeric
                             ELSE NULL END;
                v_fil2 := v_fil2 || jsonb_build_object('gplan__' || v_gt, coalesce(to_jsonb(v_gq), 'null'::jsonb));
              END IF;
              IF v_tem_greal THEN
                v_gx := (v_gr -> s.variante_ordem::text) -> v_gt;
                v_gq := CASE WHEN jsonb_typeof(v_gx) = 'number' THEN (v_gx #>> '{}')::numeric
                             WHEN jsonb_typeof(v_gx) = 'string' AND btrim(v_gx #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$' THEN btrim(v_gx #>> '{}')::numeric
                             ELSE NULL END;
                v_fil2 := v_fil2 || jsonb_build_object('greal__' || v_gt, coalesce(to_jsonb(v_gq), 'null'::jsonb));
              END IF;
            END LOOP;
          END IF;
          -- identidade da linha de cor (editavel): chaves RESERVADAS (_*), fora de v_campos/colunas; so a linha de cor, nao o pai do nivel 2
          -- shooting_status (por variante, nivel cor): 'Sim' se shooting_variantes[variante_ordem].foto = true, senao 'Não' (sem CQ / sem par = 'Não')
          -- shooting_data (por variante, nivel cor): shooting_variantes[variante_ordem].data (ISO yyyy-mm-dd; ausente/invalida = null)
          v_shx := CASE WHEN jsonb_typeof(v_shsv -> s.variante_ordem::text) = 'object' THEN v_shsv -> s.variante_ordem::text ELSE '{}'::jsonb END;
          IF 'shooting_status' = ANY (v_campos) THEN
            v_fil2 := v_fil2 || jsonb_build_object('shooting_status',
              to_jsonb(CASE WHEN (v_shx ->> 'foto') = 'true' THEN 'Sim' ELSE 'Não' END));
          END IF;
          IF 'shooting_data' = ANY (v_campos) THEN
            v_shdata := CASE WHEN (v_shx ->> 'data') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN v_shx ->> 'data' ELSE NULL END;
            v_fil2 := v_fil2 || jsonb_build_object('shooting_data', coalesce(to_jsonb(v_shdata), 'null'::jsonb));
          END IF;
          v_fil2 := v_fil2 || v_meta || jsonb_build_object('_variante_ordem', s.variante_ordem, '_cq_id', coalesce(to_jsonb(v_sh ->> 'cq_id'), 'null'::jsonb));
          v_l2 := v_l2 || v_fil2;
        END IF;
        v_var_atual := s.variante_key;
        -- nivel 3: 1 linha por SKU cor x tamanho
        IF v_n3 THEN
          IF v_tem_tam THEN
            v_tam := nullif(coalesce(public._sku_tamanho_lado(s.tamanho_key, v_tipo), s.tamanho_key), '');
            v_fil := v_fil || jsonb_build_object('tamanho', coalesce(to_jsonb(v_tam), 'null'::jsonb));
          END IF;
          IF v_tem_ref THEN
            v_fil := v_fil || jsonb_build_object('ref_sku', coalesce(to_jsonb(coalesce(nullif(btrim(coalesce(s.sku_gravado, '')), ''), nullif(btrim(coalesce(s.sku_previsto, '')), ''))), 'null'::jsonb));
          END IF;
          v_l3 := v_l3 || v_fil;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  IF v_n1 THEN v_niv := v_niv || jsonb_build_object('1', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l1) AS x), '[]'::jsonb)); END IF;
  IF v_n2 THEN v_niv := v_niv || jsonb_build_object('2', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l2) AS x), '[]'::jsonb)); END IF;
  IF v_n3 THEN v_niv := v_niv || jsonb_build_object('3', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l3) AS x), '[]'::jsonb)); END IF;

  RETURN jsonb_build_object('colunas', to_jsonb(v_campos || v_gcols), 'total', v_total, 'niveis', v_niv);
END
$function$;

CREATE OR REPLACE FUNCTION public._relatorio_dim_sql(_key text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE _key
    WHEN 'grupo' THEN ARRAY[
      $$SELECT g.nome::text AS k, g.nome::text AS r, NULL::numeric AS pd FROM public.categorias_produto cp JOIN public.grupos_produto g ON g.id = cp.grupo_id AND g.tenant_id = $1 WHERE cp.id = m.categoria_principal_id AND cp.tenant_id = $1$$,
      $$— (sem grupo)$$]
    WHEN 'categoria' THEN ARRAY[
      $$SELECT cp.nome::text AS k, cp.nome::text AS r, NULL::numeric AS pd FROM public.categorias_produto cp WHERE cp.id = m.categoria_principal_id AND cp.tenant_id = $1$$,
      $$— (sem categoria)$$]
    WHEN 'subcategoria1' THEN ARRAY[
      $$SELECT s.nome::text AS k, s.nome::text AS r, NULL::numeric AS pd FROM public.subcategorias1_produto s WHERE s.id = m.subcategoria1_id AND s.tenant_id = $1$$,
      $$— (sem subcategoria 1)$$]
    WHEN 'subcategoria2' THEN ARRAY[
      $$SELECT s.nome::text AS k, s.nome::text AS r, NULL::numeric AS pd FROM public.subcategorias2_produto s WHERE s.id = m.subcategoria2_id AND s.tenant_id = $1$$,
      $$— (sem subcategoria 2)$$]
    WHEN 'linha' THEN ARRAY[
      $$SELECT l.nome::text AS k, l.nome::text AS r, NULL::numeric AS pd FROM public.linhas l WHERE l.id = m.linha_id AND l.tenant_id = $1$$,
      $$— (sem linha)$$]
    WHEN 'colecao' THEN ARRAY[
      $$SELECT x.v AS k, x.v AS r, NULL::numeric AS pd FROM (SELECT public._modelo_colecao_rotulo($1, m.colecao_id, m.colecao) AS v) x$$,
      $$— (sem coleção)$$]
    WHEN 'subcolecao' THEN ARRAY[
      $$SELECT x.v AS k, x.v AS r, NULL::numeric AS pd FROM (SELECT nullif(btrim(coalesce(m.subcolecao, '')), '') AS v) x$$,
      $$— (sem subcoleção)$$]
    WHEN 'semana' THEN ARRAY[
      $$SELECT x.v AS k, x.v AS r, NULL::numeric AS pd FROM (SELECT nullif(btrim(coalesce(m.semana, '')), '') AS v) x$$,
      $$— (sem semana)$$]
    WHEN 'mes' THEN ARRAY[
      $$SELECT lpad(me.ordem::text, 2, '0') AS k, me.mes::text AS r, NULL::numeric AS pd FROM public.meses me WHERE me.id = m.mes_id AND me.tenant_id = $1$$,
      $$— (sem mês)$$]
    WHEN 'ano' THEN ARRAY[
      $$SELECT an.ano::text AS k, an.ano::text AS r, NULL::numeric AS pd FROM public.anos an WHERE an.id = m.ano_id AND an.tenant_id = $1$$,
      $$— (sem ano)$$]
    WHEN 'estilista' THEN ARRAY[
      $$SELECT co.nome::text AS k, co.nome::text AS r, NULL::numeric AS pd FROM public.colaboradores co WHERE co.id = m.estilista_id AND co.tenant_id = $1$$,
      $$— (sem estilista)$$]
    WHEN 'modelista' THEN ARRAY[
      $$SELECT co.nome::text AS k, co.nome::text AS r, NULL::numeric AS pd FROM public.colaboradores co WHERE co.tenant_id = $1 AND co.id = (SELECT mc.colaborador_id FROM public.modelo_colaboradores mc WHERE mc.modelo_id = m.id AND mc.tenant_id = $1 AND mc.tipo = 'modelista' AND mc.colaborador_id IS NOT NULL ORDER BY mc.ordem, mc.created_at, mc.id LIMIT 1)$$,
      $$— (sem modelista)$$]
    WHEN 'origem' THEN ARRAY[
      $$SELECT x.v AS k, CASE x.v WHEN 'interno' THEN 'Interno' WHEN 'revenda' THEN 'Revenda' WHEN 'importado' THEN 'Importado' ELSE x.v END AS r, NULL::numeric AS pd FROM (SELECT coalesce(nullif(btrim(m.origem), ''), 'interno') AS v) x$$,
      $$— (sem origem)$$]
    WHEN 'etapa_kanban' THEN ARRAY[
      $$SELECT x.v AS k, coalesce((SELECT s.lbl FROM kb s WHERE s.key = x.v LIMIT 1), initcap(replace(x.v, '_', ' '))) AS r, NULL::numeric AS pd FROM (SELECT nullif(btrim(coalesce(m.status_desenvolvimento, '')), '') AS v) x$$,
      $$— (sem etapa)$$]
    WHEN 'etapa_planejamento' THEN ARRAY[
      $$SELECT x.v AS k, CASE x.v WHEN 'em_planejamento' THEN 'Em planejamento' WHEN 'planejado' THEN 'Em desenvolvimento' WHEN 'aprovado' THEN 'Aprovado' WHEN 'reprovado' THEN 'Reprovado' ELSE initcap(replace(x.v, '_', ' ')) END AS r, NULL::numeric AS pd FROM (SELECT nullif(btrim(coalesce(m.status_planejamento, '')), '') AS v) x$$,
      $$— (sem etapa)$$]
    WHEN 'lancado' THEN ARRAY[
      $$SELECT CASE WHEN coalesce(m.lancado, false) THEN 'sim' ELSE 'nao' END AS k, CASE WHEN coalesce(m.lancado, false) THEN 'Sim' ELSE 'Não' END AS r, NULL::numeric AS pd$$,
      $$— (sem lançamento)$$]
    WHEN 'mes_lancamento' THEN ARRAY[
      $$SELECT to_char(m.data_lancamento, 'YYYY-MM') AS k, to_char(m.data_lancamento, 'MM/YYYY') AS r, NULL::numeric AS pd WHERE m.data_lancamento IS NOT NULL$$,
      $$— (sem lançamento)$$]
    WHEN 'tamanho_tipo' THEN ARRAY[
      $$SELECT x.v AS k, x.v AS r, NULL::numeric AS pd FROM (SELECT nullif(btrim(coalesce(m.tamanho_tipo, '')), '') AS v) x$$,
      $$— (sem tamanho)$$]
    WHEN 'versao' THEN ARRAY[
      $$SELECT lpad(m.versao::text, 4, '0') AS k, 'v' || m.versao::text AS r, NULL::numeric AS pd WHERE m.versao IS NOT NULL$$,
      $$— (sem versão)$$]
    WHEN 'tecido_principal' THEN ARRAY[
      $$SELECT a.nome::text AS k, a.nome::text AS r, NULL::numeric AS pd FROM public.modelo_tecidos mt JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = $1 WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1$$,
      $$— (sem tecido)$$]
    WHEN 'tecido_qualquer' THEN ARRAY[
      $$SELECT a.nome::text AS k, a.nome::text AS r, NULL::numeric AS pd FROM public.modelo_tecidos mt JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = $1 WHERE mt.modelo_id = m.id$$,
      $$— (sem tecido)$$]
    WHEN 'categoria_tecido' THEN ARRAY[
      $$SELECT coalesce(ct.nome, '— (sem categoria)')::text AS k, coalesce(ct.nome, '— (sem categoria)')::text AS r, NULL::numeric AS pd FROM public.modelo_tecidos mt JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = $1 LEFT JOIN public.categorias_tecido ct ON ct.tenant_id = $1 AND ct.id = coalesce(a.categoria_tecido_id, (SELECT x.categoria_tecido_id FROM public.artigo_categorias_tecido x WHERE x.artigo_id = a.id AND x.tenant_id = $1 ORDER BY x.created_at, x.id LIMIT 1)) WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1$$,
      $$— (sem tecido)$$]
    WHEN 'subcategoria_tecido' THEN ARRAY[
      $$SELECT coalesce(sc.nome, '— (sem subcategoria)')::text AS k, coalesce(sc.nome, '— (sem subcategoria)')::text AS r, NULL::numeric AS pd FROM public.modelo_tecidos mt JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = $1 LEFT JOIN public.subcategorias_tecido sc ON sc.tenant_id = $1 AND sc.id = (SELECT x.subcategoria_tecido_id FROM public.artigo_categorias_tecido x WHERE x.artigo_id = a.id AND x.tenant_id = $1 AND x.subcategoria_tecido_id IS NOT NULL ORDER BY (x.categoria_tecido_id IS NOT DISTINCT FROM a.categoria_tecido_id) DESC, x.created_at, x.id LIMIT 1) WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1$$,
      $$— (sem tecido)$$]
    WHEN 'fornecedor_tecido' THEN ARRAY[
      $$SELECT coalesce(e.nome_fantasia, '— (sem fornecedor)')::text AS k, coalesce(e.nome_fantasia, '— (sem fornecedor)')::text AS r, NULL::numeric AS pd FROM public.modelo_tecidos mt JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = $1 LEFT JOIN public.empresas e ON e.id = a.empresa_id AND e.tenant_id = $1 WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1$$,
      $$— (sem tecido)$$]
    WHEN 'aviamento' THEN ARRAY[
      $$SELECT av.codigo_nome::text AS k, av.codigo_nome::text AS r, NULL::numeric AS pd FROM public.modelo_aviamentos ma JOIN public.aviamentos av ON av.id = ma.aviamento_id AND av.tenant_id = $1 WHERE ma.modelo_id = m.id$$,
      $$— (sem aviamento)$$]
    WHEN 'categoria_aviamento' THEN ARRAY[
      $$SELECT coalesce(c2.nome, '— (sem categoria)')::text AS k, coalesce(c2.nome, '— (sem categoria)')::text AS r, NULL::numeric AS pd FROM public.modelo_aviamentos ma JOIN public.aviamentos av ON av.id = ma.aviamento_id AND av.tenant_id = $1 LEFT JOIN public.categorias_aviamento c2 ON c2.id = av.categoria_aviamento_id AND c2.tenant_id = $1 WHERE ma.modelo_id = m.id$$,
      $$— (sem aviamento)$$]
    WHEN 'material_aviamento' THEN ARRAY[
      $$SELECT coalesce(m2.nome, '— (sem material)')::text AS k, coalesce(m2.nome, '— (sem material)')::text AS r, NULL::numeric AS pd FROM public.modelo_aviamentos ma JOIN public.aviamentos av ON av.id = ma.aviamento_id AND av.tenant_id = $1 LEFT JOIN public.materiais_aviamento m2 ON m2.id = av.material_aviamento_id AND m2.tenant_id = $1 WHERE ma.modelo_id = m.id$$,
      $$— (sem aviamento)$$]
    WHEN 'cor_aviamento' THEN ARRAY[
      $$SELECT coalesce(nullif(ca.nome, ''), c.nome, '— (sem cor)')::text AS k, coalesce(nullif(ca.nome, ''), c.nome, '— (sem cor)')::text AS r, NULL::numeric AS pd FROM public.modelo_aviamentos ma JOIN public.aviamentos av ON av.id = ma.aviamento_id AND av.tenant_id = $1 LEFT JOIN public.variantes_aviamento va ON va.id = ma.variante_aviamento_id AND va.tenant_id = $1 LEFT JOIN public.cores c ON c.tenant_id = $1 AND c.id = CASE WHEN va.id IS NOT NULL THEN va.cor_id ELSE av.cor_id END LEFT JOIN public.cores_apelido ca ON ca.tenant_id = $1 AND ca.id = CASE WHEN va.id IS NOT NULL THEN va.cor_apelido_id ELSE av.cor_apelido_id END WHERE ma.modelo_id = m.id$$,
      $$— (sem aviamento)$$]
    WHEN 'insumo' THEN ARRAY[
      $$SELECT e.nome::text AS k, e.nome::text AS r, NULL::numeric AS pd FROM public.modelo_etiquetas me JOIN public.etiquetas e ON e.id = me.etiqueta_id AND e.tenant_id = $1 WHERE me.modelo_id = m.id AND me.tenant_id = $1$$,
      $$— (sem insumo)$$]
    WHEN 'tipo_insumo' THEN ARRAY[
      $$SELECT coalesce(ti.nome, '— (sem tipo)')::text AS k, coalesce(ti.nome, '— (sem tipo)')::text AS r, NULL::numeric AS pd FROM public.modelo_etiquetas me JOIN public.etiquetas e ON e.id = me.etiqueta_id AND e.tenant_id = $1 LEFT JOIN public.tipos_insumo ti ON ti.id = e.tipo_insumo_id AND ti.tenant_id = $1 WHERE me.modelo_id = m.id AND me.tenant_id = $1$$,
      $$— (sem insumo)$$]
    WHEN 'cor' THEN ARRAY[
      $$SELECT coalesce(nullif(ca.nome, ''), c.nome)::text AS k, coalesce(nullif(ca.nome, ''), c.nome)::text AS r, NULL::numeric AS pd FROM (
          SELECT vt.cor_id, vt.cor_apelido_id FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mv.variante_tecido_id AND vt.tenant_id = $1 WHERE coalesce(m.origem, 'interno') NOT IN ('revenda', 'importado') AND mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_acabados pa JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id AND pv.tenant_id = $1 WHERE m.origem = 'revenda' AND pa.modelo_id = m.id AND pa.tenant_id = $1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_importados pi JOIN public.produto_importado_variantes pv ON pv.produto_importado_id = pi.id AND pv.tenant_id = $1 WHERE m.origem = 'importado' AND pi.modelo_id = m.id AND pi.tenant_id = $1
        ) s LEFT JOIN public.cores c ON c.id = s.cor_id AND c.tenant_id = $1 LEFT JOIN public.cores_apelido ca ON ca.id = s.cor_apelido_id AND ca.tenant_id = $1$$,
      $$— (sem cor)$$]
    WHEN 'cor_base' THEN ARRAY[
      $$SELECT coalesce(cb.nome, c.nome)::text AS k, coalesce(cb.nome, c.nome)::text AS r, NULL::numeric AS pd FROM (
          SELECT vt.cor_id, vt.cor_apelido_id FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mv.variante_tecido_id AND vt.tenant_id = $1 WHERE coalesce(m.origem, 'interno') NOT IN ('revenda', 'importado') AND mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_acabados pa JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id AND pv.tenant_id = $1 WHERE m.origem = 'revenda' AND pa.modelo_id = m.id AND pa.tenant_id = $1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_importados pi JOIN public.produto_importado_variantes pv ON pv.produto_importado_id = pi.id AND pv.tenant_id = $1 WHERE m.origem = 'importado' AND pi.modelo_id = m.id AND pi.tenant_id = $1
        ) s LEFT JOIN public.cores c ON c.id = s.cor_id AND c.tenant_id = $1 LEFT JOIN public.cores_apelido ca ON ca.id = s.cor_apelido_id AND ca.tenant_id = $1 LEFT JOIN public.cores cb ON cb.id = ca.cor_base_id AND cb.tenant_id = $1$$,
      $$— (sem cor)$$]
    WHEN 'cor_apelido' THEN ARRAY[
      $$SELECT nullif(ca.nome, '')::text AS k, nullif(ca.nome, '')::text AS r, NULL::numeric AS pd FROM (
          SELECT vt.cor_id, vt.cor_apelido_id FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mv.variante_tecido_id AND vt.tenant_id = $1 WHERE coalesce(m.origem, 'interno') NOT IN ('revenda', 'importado') AND mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_acabados pa JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id AND pv.tenant_id = $1 WHERE m.origem = 'revenda' AND pa.modelo_id = m.id AND pa.tenant_id = $1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_importados pi JOIN public.produto_importado_variantes pv ON pv.produto_importado_id = pi.id AND pv.tenant_id = $1 WHERE m.origem = 'importado' AND pi.modelo_id = m.id AND pi.tenant_id = $1
        ) s LEFT JOIN public.cores_apelido ca ON ca.id = s.cor_apelido_id AND ca.tenant_id = $1$$,
      $$— (sem apelido)$$]
    WHEN 'loja_direcionamento' THEN ARRAY[
      $$SELECT l.nome::text AS k, l.nome::text AS r, sum((SELECT coalesce(sum(CASE WHEN e.value ~ '^-?[0-9]+(\.[0-9]+)?$' THEN e.value::numeric END), 0) FROM jsonb_each_text(CASE WHEN jsonb_typeof(dl.grades) = 'object' THEN dl.grades ELSE '{}'::jsonb END) e))::numeric AS pd FROM public.cad c JOIN public.direcionamento_lojas dl ON dl.cad_id = c.id AND dl.tenant_id = $1 JOIN public.lojas_direcionamento l ON l.id = dl.loja_id AND l.tenant_id = $1 WHERE c.modelo_id = m.id AND c.tenant_id = $1 GROUP BY l.nome$$,
      $$— (sem direcionamento)$$]
    ELSE NULL
  END;
$function$;

-- ======================================================================================================================================
-- 3) POS-CONDICOES
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
  dt text;
  nn text;
  df text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'a0a165eb97f9503422ccc209778f6c7a', '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}', true, 'v'),
      ('public._dashboard_colecao_core(date,date,text,uuid,uuid)', '4811dba2771bc9ed10ac5218e391b056', '{postgres=X/postgres,service_role=X/postgres}', true, 's'),
      ('public._dashboard_producao_core(date,date,text,uuid)', '25c3e6b88096fd0cd8e11f78d4235f5c', '{postgres=X/postgres,service_role=X/postgres}', true, 's'),
      ('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', '894a159441e3bfad6049488c86a03575', '{postgres=X/postgres,service_role=X/postgres}', true, 's'),
      ('public._relatorio_dim_sql(text)', 'aee3188d0a3de18534c84d529df8e911', '{postgres=X/postgres,service_role=X/postgres}', false, 'i')
    ) AS f(sig, md5esp, acl, secdef, vol)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'slm_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig) AND coalesce(p.proacl::text, '') = r.acl
                      AND p.prosecdef = r.secdef AND p.provolatile = r.vol::"char" AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'slm_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT i.data_type, i.is_nullable, i.column_default INTO dt, nn, df
    FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'modelos' AND i.column_name = 'lacrado';
  IF NOT FOUND OR dt <> 'boolean' OR nn <> 'NO' OR coalesce(df, '') <> 'false' THEN
    RAISE EXCEPTION 'slm_pos: modelos.lacrado ausente ou fora do formato (boolean NOT NULL DEFAULT false)' USING ERRCODE = 'P0001';
  END IF;
  SELECT i.data_type INTO dt
    FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'modelos' AND i.column_name = 'molde';
  IF NOT FOUND OR dt <> 'text' THEN
    RAISE EXCEPTION 'slm_pos: modelos.molde ausente ou fora do formato (text)' USING ERRCODE = 'P0001';
  END IF;
  -- sem sobrecarga nova do _exportar_produtos_core (o CREATE OR REPLACE tem de ter trocado a MESMA funcao)
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_exportar_produtos_core') <> 1 THEN
    RAISE EXCEPTION 'slm_pos: _exportar_produtos_core com mais de uma assinatura' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
