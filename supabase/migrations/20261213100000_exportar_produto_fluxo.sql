-- Exportar dados > Produto: campos de FLUXO - Task 1 (BASE). Redefine _exportar_produtos_core por CREATE OR REPLACE
-- (assinatura IDENTICA; wrapper exportar_produtos e exportar_subcolecoes INTOCADOS). Spec/plano: .superpowers/sdd/2026-11-25-exportar-produto-fluxo/.
--   1. v_catalogo += 16 chaves de fluxo (depois das 28 atuais): servicos, servicos_fornecedores, servicos_status,
--      servico_status_geral, servicos_total, status_kanban, lancado, status_cq, direcionamento, data_desenho_tecnico, data_piloto,
--      data_aprovacao, data_lancamento, custo_previsto, custo_real, mao_obra_total. Todos com WHEN real (Tasks 2-5):
--      servicos* (pre-carga em lote v_servicos), custo_previsto/custo_real/mao_obra_total (mascarados), status_kanban (board da loja),
--      lancado, status_cq/direcionamento (pre-carga v_fluxo via cad+controle_qualidade) e as 4 datas (dd/mm/aaaa).
--   2. preco_custo passa a ser MASCARADO por public._pode_ver_custos() (avaliado 1x no inicio do _core; o _core e DEFINER,
--      a decisao vem do JWT do chamador): sem permissao de custos a coluna sai null em toda linha. (Antes: "sem mascara".)
--   3. DECLARE ganha v_pode_custo + os buffers das proximas tasks (v_servicos, v_mo, v_sv, v_fl, v_fluxo) para nao reeditar.
--   4. Guarda de dependencias += _pode_ver_custos(), _modelo_mo_resumo_core(uuid[]), _kanban_status_rows(uuid).
--   5. REVOKE/GRANT e pos-condicao (IDOR: _core nao executavel por anon/authenticated) copiados byte a byte da 20261122100000.
-- MD5 de pg_get_functiondef(public._exportar_produtos_core(uuid,text,text,text[],text[],integer)):
--   ANTES  = 36501a76de5616cda4a3aa59a0d71a5a   (20261122100000; a 20261201130000 trava nesse mesmo valor)
--   DEPOIS = cfc482d7dcffb0ed23faa3b0d7baf108 (FINAL, fechamento da Task 5; a guarda abaixo usa o marcador 'campos de FLUXO', nao este md5)
-- ATENCAO: a 20261201130000 (anterior a esta) recusa se o md5 do _core divergir - por isso esta migration e posterior a ela.
-- Idempotente (guarda aceita o texto de ANTES ou o ja desta migration, pelo marcador). Trava: so catalogo (CREATE OR REPLACE). Nada em auth/storage/realtime.
-- Volta: supabase/rollback/20261213100000_exportar_produto_fluxo_down.sql (devolve o corpo exato da 20261122100000). Banco ANTES do site.
-- Aplicar fora de transacao de teste: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guarda$
DECLARE
  v_md5 text;
BEGIN
  -- dependencias lidas pelo _core
  IF to_regprocedure('public._integracao_exige(boolean)') IS NULL
     OR to_regprocedure('public._integracao_extras(uuid)') IS NULL
     OR to_regprocedure('public._integracao_num(numeric,integer)') IS NULL
     OR to_regprocedure('public._skus_calc_ref_tipo(uuid,text,text)') IS NULL
     OR to_regprocedure('public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb)') IS NULL
     OR to_regprocedure('public._sku_tamanho_lado(text,text)') IS NULL
     OR to_regprocedure('public._modelo_automaticos(uuid)') IS NULL
     OR to_regprocedure('public._custo_unitario_modelos_core(uuid[])') IS NULL
     OR to_regprocedure('public._pode_ver_custos()') IS NULL
     OR to_regprocedure('public._modelo_mo_resumo_core(uuid[])') IS NULL
     OR to_regprocedure('public._kanban_status_rows(uuid)') IS NULL THEN
    RAISE EXCEPTION 'exportar_dep: falta uma funcao da qual a exportacao depende' USING ERRCODE = 'P0001';
  END IF;
  -- o _core vivo tem de ser o de ANTES (20261122100000, md5 fixo) ou ja o desta migration (marcador 'campos de FLUXO' no corpo; o md5
  -- do DEPOIS muda a cada task da frente, por isso o marcador): outro texto = alguem mexeu, nao sobrescrever
  v_md5 := md5(pg_get_functiondef('public._exportar_produtos_core(uuid,text,text,text[],text[],integer)'::regprocedure));
  IF v_md5 <> '36501a76de5616cda4a3aa59a0d71a5a'
     AND position('campos de FLUXO' IN pg_get_functiondef('public._exportar_produtos_core(uuid,text,text,text[],text[],integer)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'exportar_fluxo: _exportar_produtos_core com texto inesperado (md5 %)', v_md5 USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._exportar_produtos_core(
  _tenant uuid, _colecao text, _subcolecao text, _campos text[], _niveis text[], _limite integer)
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
    -- campos de FLUXO (16 chaves; cada uma com WHEN proprio no CASE do pai) - NAO remover este marcador: a guarda da migration o usa
    'servicos', 'servicos_fornecedores', 'servicos_status', 'servico_status_geral', 'servicos_total', 'status_kanban', 'lancado', 'status_cq',
    'direcionamento', 'data_desenho_tecnico', 'data_piloto', 'data_aprovacao', 'data_lancamento', 'custo_previsto', 'custo_real', 'mao_obra_total'];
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
     LIMIT _limite);

  v_tem_ref := 'ref_sku' = ANY (v_campos);
  v_tem_cor := 'cor_base' = ANY (v_campos);
  v_tem_apelido := 'cor_apelido' = ANY (v_campos);
  v_tem_tam := 'tamanho' = ANY (v_campos);
  v_precisa_auto := v_campos && ARRAY['titulo', 'preco_anterior']::text[];
  v_precisa_extras := v_campos && ARRAY['colecao', 'categoria_tecido', 'linha']::text[];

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

  FOR r IN
    SELECT m AS mo, gp.nome::text AS g_nome, cp.nome::text AS c_nome, s1.nome::text AS s1_nome, s2.nome::text AS s2_nome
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
    v_fl := v_fluxo -> (r.mo).id::text;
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
        WHEN 'keywords' THEN to_jsonb(nullif(btrim(coalesce(v_kw, '')), ''))
        WHEN 'comprimento' THEN to_jsonb(public._integracao_num((r.mo).comprimento_cm, NULL)::numeric)
        WHEN 'largura' THEN to_jsonb(public._integracao_num((r.mo).largura_cm, NULL)::numeric)
        WHEN 'altura' THEN to_jsonb(public._integracao_num((r.mo).altura_cm, NULL)::numeric)
        WHEN 'foto' THEN to_jsonb(nullif(array_to_string(
          ARRAY(SELECT p.x FROM unnest(coalesce((r.mo).fotos_modelo, '{}'::text[])) WITH ORDINALITY AS p(x, n)
                 WHERE starts_with(p.x, v_prefixo) AND p.x !~ '(^|/)\.{1,2}(/|$)' ORDER BY p.n), ' | '), ''))
        WHEN 'colecao' THEN to_jsonb(v_extras ->> 'colecao')
        WHEN 'categoria_tecido' THEN to_jsonb(v_extras ->> 'categoria_tecido')
        WHEN 'linha' THEN to_jsonb(v_extras ->> 'linha')
        WHEN 'subcolecao' THEN to_jsonb(nullif(btrim(coalesce((r.mo).subcolecao, '')), ''))
        WHEN 'origem' THEN to_jsonb(coalesce((r.mo).origem, 'interno'))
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
        WHEN 'status_cq' THEN to_jsonb(v_fl ->> 'cq')
        WHEN 'direcionamento' THEN to_jsonb(v_fl ->> 'dir')
        -- datas do fluxo em dd/mm/aaaa (to_char de date null = null: vazio honesto)
        WHEN 'data_desenho_tecnico' THEN to_jsonb(to_char((r.mo).data_desenho_tecnico, 'DD/MM/YYYY'))
        WHEN 'data_piloto' THEN to_jsonb(to_char((r.mo).data_piloto1, 'DD/MM/YYYY'))
        WHEN 'data_aprovacao' THEN to_jsonb(to_char((r.mo).data_aprovacao, 'DD/MM/YYYY'))
        WHEN 'data_lancamento' THEN to_jsonb(to_char((r.mo).data_lancamento, 'DD/MM/YYYY'))
        WHEN 'custo_previsto' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_c ->> 'previsto')::numeric, 2)::numeric) ELSE NULL END
        WHEN 'custo_real' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_c ->> 'real')::numeric, 2)::numeric) ELSE NULL END
        WHEN 'mao_obra_total' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_sv ->> 'total_aprovado')::numeric, 2)::numeric) ELSE NULL END
        ELSE NULL  -- cor_base / cor_apelido / tamanho: so nas linhas filhas
      END;
      v_pai := v_pai || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
    END LOOP;

    IF v_n1 THEN v_l1 := v_l1 || v_pai; END IF;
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

  RETURN jsonb_build_object('colunas', to_jsonb(v_campos), 'total', v_total, 'niveis', v_niv);
END
$function$;

REVOKE EXECUTE ON FUNCTION public._exportar_produtos_core(uuid, text, text, text[], text[], integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_produtos_core(uuid, text, text, text[], text[], integer) TO service_role;

-- pos-condicoes
DO $pos$
BEGIN
  IF has_function_privilege('anon', 'public._exportar_produtos_core(uuid,text,text,text[],text[],integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._exportar_produtos_core(uuid,text,text,text[],text[],integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'exportar_pos: o _core esta executavel por anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.exportar_produtos(text,text,text[],text[],integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.exportar_subcolecoes(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'exportar_pos: o wrapper esta executavel por anon' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
