-- Deploy C Item 4 (2/2): Data de lancamento REAL no Exportar dados e no filtro de periodo de Relatorios.
--   (1) `_exportar_produtos_core` (parte do texto pos-830000, md5 9caa8824a911f9338294659677a41cdc): nova coluna
--       `data_lancamento_real` (escalar do produto, DD/MM/YYYY, somente leitura) ao lado de `data_lancamento`.
--   (2) `_relatorio_executar_core` (parte do texto pos-830000, md5 3b3efd8ec76484c4d1453e3f69ed528b): aceita
--       `periodo.base = 'data_lancamento_real'` alem de `'mes_ano_card'`, `'data_lancamento'` e `'created_at'`.
-- ============================== TRAVA / HORARIO ==============================
-- SO CATALOGO (CREATE OR REPLACE FUNCTION): zero trava de tabela de negocio, qualquer hora.
-- Requer `20261231830000_tonalidade_exportar_relatorio.sql` e `20261231840000_modelos_data_lancamento_real.sql` aplicadas antes.
-- Idempotente.
-- Volta: `supabase/rollback/20261231850000_data_lancamento_real_exportar_relatorio_down.sql` (antes do `_down` da 840000).
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name = 'data_lancamento_real'
                    AND data_type = 'date' AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'dlr_exp850_dep: aplique 20261231840000_modelos_data_lancamento_real antes (modelos.data_lancamento_real ausente)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', '9caa8824a911f9338294659677a41cdc', 'eece1ea5b84634b667fde1db46251379'),
      ('public._relatorio_executar_core(uuid,jsonb)', '3b3efd8ec76484c4d1453e3f69ed528b', '475bdcb450ba9af36393489ebcbe46c0')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'dlr_exp850_dep: % ausente', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'dlr_exp850_dep: % com texto desconhecido (md5 %)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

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
    'cor_base', 'cor_apelido', 'tonalidade', 'tamanho',
    'versao',
    -- campos de FLUXO (16 chaves; cada uma com WHEN proprio no CASE do pai) - NAO remover este marcador: a guarda da migration o usa
    'servicos', 'servicos_fornecedores', 'servicos_status', 'servico_status_geral', 'servicos_total', 'status_kanban', 'lancado', 'lancamento', 'status_cq',
    'direcionamento', 'data_desenho_tecnico', 'data_piloto', 'data_aprovacao', 'data_lancamento', 'data_lancamento_real', 'custo_previsto', 'custo_real', 'mao_obra_total',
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
  v_tem_tonalidade boolean;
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
  v_tons_cor jsonb;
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
  v_tem_tonalidade := 'tonalidade' = ANY (v_campos);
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
        WHEN 'status_planejamento' THEN to_jsonb(CASE WHEN (r.mo).lacrado IS TRUE AND public._modelo_eh_reprovado((r.mo).status_desenvolvimento,(r.mo).status_planejamento) THEN 'Reprovado' WHEN (r.mo).lacrado IS TRUE THEN 'Lacrado' ELSE CASE coalesce(nullif(btrim(coalesce((r.mo).status_planejamento,'')),''),'em_planejamento') WHEN 'em_planejamento' THEN 'Em planejamento' WHEN 'planejado' THEN 'Em desenvolvimento' WHEN 'aprovado' THEN 'Aprovado' WHEN 'reprovado' THEN 'Reprovado' ELSE initcap(replace(btrim((r.mo).status_planejamento),'_',' ')) END END)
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
        WHEN 'data_lancamento_real' THEN to_jsonb(to_char((r.mo).data_lancamento_real, 'DD/MM/YYYY'))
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
                                 '_keywords_proprio', nullif(btrim(coalesce((r.mo).keywords, '')), '')) -- keywords por produto (T2): o proprio do produto (null = herda); so reservada, fora de colunas
              || CASE WHEN (r.mo).lacrado IS TRUE THEN jsonb_build_object('_lacrado', true) ELSE '{}'::jsonb END; -- produto FECHADO: a tela le o lacre daqui, com ou sem a coluna Lacrado; so quando e verdadeiro (a linha do aberto sai como antes)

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
                     NULL, v_tipo, NULL,
                     CASE WHEN coalesce(v_cfg2 -> 'partes', '[]'::jsonb) ? 'fornecedor' THEN public._sku_fornecedor_modelo((r.mo).id) ELSE NULL END) ->> 'sku' AS sku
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
      v_tons_cor := '{}'::jsonb;
      IF v_tem_tonalidade THEN
        SELECT coalesce(jsonb_object_agg(x.vkey::text, x.ton), '{}'::jsonb) INTO v_tons_cor
          FROM (
            SELECT DISTINCT ON (va.vkey) va.vkey,
                   CASE a2.tonalidade
                     WHEN 'claro' THEN 'Claro'
                     WHEN 'medio' THEN 'Médio'
                     WHEN 'escuro' THEN 'Escuro'
                     ELSE NULL
                   END AS ton
              FROM (
                SELECT public._sku_variante_key(vt.cor_id, vt.cor_apelido_id) AS vkey, mtv.ordem AS vordem, vt.cor_apelido_id AS vapelido
                  FROM public.modelo_tecidos mt
                  JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                  JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
                 WHERE coalesce((r.mo).origem, 'interno') = 'interno' AND mt.modelo_id = (r.mo).id AND mt.tipo = 'tecido' AND mt.numero = 1
                UNION ALL
                SELECT public._sku_variante_key(pv.cor_id, pv.cor_apelido_id), pv.ordem, pv.cor_apelido_id
                  FROM public.produtos_acabados pa
                  JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
                 WHERE coalesce((r.mo).origem, 'interno') = 'revenda' AND pa.modelo_id = (r.mo).id
                UNION ALL
                SELECT public._sku_variante_key(iv.cor_id, iv.cor_apelido_id), iv.ordem, iv.cor_apelido_id
                  FROM public.produtos_importados pi
                  JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
                 WHERE coalesce((r.mo).origem, 'interno') = 'importado' AND pi.modelo_id = (r.mo).id
              ) va
              LEFT JOIN public.cores_apelido a2 ON a2.id = va.vapelido AND a2.tenant_id = (r.mo).tenant_id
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
        IF v_tem_tonalidade THEN v_fil := v_fil || jsonb_build_object('tonalidade', coalesce(v_tons_cor -> s.variante_key::text, 'null'::jsonb)); END IF;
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

CREATE OR REPLACE FUNCTION public._relatorio_executar_core(_tenant uuid, _cfg jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '8s'
AS $function$
DECLARE
  c_max_eixos CONSTANT int := 5;
  c_teto      CONSTANT int := 2000;
  v_cat jsonb; v_dims jsonb; v_meds jsonb; v_fils jsonb;
  v_j jsonb; v_f jsonb; v_p jsonb; v_g jsonb; v_o jsonb;
  v_k text; v_i int; v_l int; v_lo int;
  v_eixos text[] := '{}'; v_medidas text[] := '{}'; v_n int;
  v_origens text[]; v_colecoes text[]; v_subcols text[]; v_linhas text[]; v_grupos text[]; v_cats text[];
  v_estilistas text[]; v_etapas text[]; v_tonalidades text[];
  v_lancado text := 'todos'; v_incluir_rep boolean := false; v_ultima boolean := false;
  v_pbase text := 'mes_ano_card'; v_de date; v_ate date;
  v_sub boolean := false; v_ord text; v_desc boolean := true; v_gtipo text;
  v_ok_custo boolean; v_ok_pv boolean; v_ok_pa boolean;
  v_avisos text[] := '{}';
  v_ids uuid[]; v_cu jsonb := '{}'::jsonb; v_lt jsonb := '{}'::jsonb;
  v_cols text[] := '{}'; v_col text; v_ms text[]; v_gate text; v_bloq boolean; v_agg text; v_medargs text := '';
  v_need_cu boolean; v_need_lt boolean; v_need_fam boolean;
  v_frag text[] := '{}'; v_sem text[] := '{}'; v_ds text[]; v_jl int;
  v_bsel text := ''; v_bjoin text := ''; v_ctes text; v_union text := ''; v_lvl text;
  v_s_sel text; v_s_join text; v_pk text; v_kl text; v_ucols text; v_xcols text; v_dist text; v_pref_k text; v_pref_x text; v_chaves text; v_rotulos text; v_grp text;
  v_tz text; v_sql text; v_linhas_j jsonb; v_cnt bigint; v_colunas jsonb;
BEGIN
  -- Os cores reusados (custo, lead time) leem a loja de get_user_tenant_id(): o _tenant TEM que ser a mesma loja.
  IF _tenant IS NULL OR _tenant IS DISTINCT FROM public.get_user_tenant_id() THEN
    RAISE EXCEPTION 'relatorio_loja_invalida' USING ERRCODE = '42501';
  END IF;

  v_cat  := public._relatorio_catalogo();
  v_dims := v_cat -> 'dimensoes';
  v_meds := v_cat -> 'medidas';
  v_fils := v_cat -> 'filtros';

  -- ===== 1. validacao (chaves contra o catalogo; nenhuma string do cliente e ecoada na mensagem) =====
  IF _cfg IS NULL OR jsonb_typeof(_cfg) <> 'object' THEN
    RAISE EXCEPTION 'relatorio_config_invalida: config' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(_cfg) k WHERE k NOT IN ('v', 'eixos', 'medidas', 'filtros', 'periodo', 'grafico', 'opcoes')) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: chave_desconhecida' USING ERRCODE = 'P0001';
  END IF;
  IF _cfg -> 'v' IS DISTINCT FROM '1'::jsonb THEN
    RAISE EXCEPTION 'relatorio_config_invalida: v' USING ERRCODE = 'P0001';
  END IF;

  -- eixos (0..5; a TS exige >=1, o motor aceita 0 = so o total)
  v_j := coalesce(_cfg -> 'eixos', '[]'::jsonb);
  IF jsonb_typeof(v_j) <> 'array' THEN
    RAISE EXCEPTION 'relatorio_config_invalida: eixos' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_j) > c_max_eixos THEN
    RAISE EXCEPTION 'relatorio_eixos_demais' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_j) e WHERE jsonb_typeof(e) <> 'string') THEN
    RAISE EXCEPTION 'relatorio_config_invalida: eixos' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(array_agg(e #>> '{}' ORDER BY o), '{}') INTO v_eixos FROM jsonb_array_elements(v_j) WITH ORDINALITY t(e, o);
  v_n := cardinality(v_eixos);
  IF EXISTS (SELECT 1 FROM unnest(v_eixos) k WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_dims) d WHERE d ->> 'key' = k))
     OR v_n <> (SELECT count(DISTINCT k) FROM unnest(v_eixos) k) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: eixos' USING ERRCODE = 'P0001';
  END IF;

  -- medidas (>=1)
  v_j := coalesce(_cfg -> 'medidas', '[]'::jsonb);
  IF jsonb_typeof(v_j) <> 'array' THEN
    RAISE EXCEPTION 'relatorio_config_invalida: medidas' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_j) = 0 THEN
    RAISE EXCEPTION 'relatorio_sem_medida' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_j) > 60 OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_j) e WHERE jsonb_typeof(e) <> 'string') THEN
    RAISE EXCEPTION 'relatorio_config_invalida: medidas' USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(e #>> '{}' ORDER BY o) INTO v_medidas FROM jsonb_array_elements(v_j) WITH ORDINALITY t(e, o);
  IF EXISTS (SELECT 1 FROM unnest(v_medidas) k WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_meds) d WHERE d ->> 'key' = k))
     OR cardinality(v_medidas) <> (SELECT count(DISTINCT k) FROM unnest(v_medidas) k) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: medidas' USING ERRCODE = 'P0001';
  END IF;

  -- filtros (chaves = as do catalogo, menos "periodo", que e objeto proprio)
  v_f := coalesce(_cfg -> 'filtros', '{}'::jsonb);
  IF jsonb_typeof(v_f) <> 'object' THEN
    RAISE EXCEPTION 'relatorio_config_invalida: filtros' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_f) k
              WHERE k = 'periodo' OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_fils) f WHERE f = k)) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: filtros' USING ERRCODE = 'P0001';
  END IF;
  v_colecoes   := public._relatorio_filtro_lista(v_f, 'colecoes');
  v_subcols    := public._relatorio_filtro_lista(v_f, 'subcolecoes');
  v_origens    := public._relatorio_filtro_lista(v_f, 'origens');
  v_linhas     := public._relatorio_filtro_lista(v_f, 'linhas');
  v_grupos     := public._relatorio_filtro_lista(v_f, 'grupos');
  v_cats       := public._relatorio_filtro_lista(v_f, 'categorias');
  v_estilistas := public._relatorio_filtro_lista(v_f, 'estilistas');
  v_etapas     := public._relatorio_filtro_lista(v_f, 'etapas');
  v_tonalidades := public._relatorio_filtro_lista(v_f, 'tonalidades');
  IF v_f ? 'lancado' THEN
    IF jsonb_typeof(v_f -> 'lancado') <> 'string' OR (v_f ->> 'lancado') NOT IN ('sim', 'nao', 'todos') THEN
      RAISE EXCEPTION 'relatorio_config_invalida: filtros.lancado' USING ERRCODE = 'P0001';
    END IF;
    v_lancado := v_f ->> 'lancado';
  END IF;
  IF v_f ? 'incluir_reprovados' THEN   -- ausente = false (padrao do dono; coerente com as 5 abas)
    IF jsonb_typeof(v_f -> 'incluir_reprovados') <> 'boolean' THEN
      RAISE EXCEPTION 'relatorio_config_invalida: filtros.incluir_reprovados' USING ERRCODE = 'P0001';
    END IF;
    v_incluir_rep := (v_f ->> 'incluir_reprovados')::boolean;
  END IF;
  IF v_f ? 'versoes' THEN
    IF jsonb_typeof(v_f -> 'versoes') <> 'string' OR (v_f ->> 'versoes') NOT IN ('todas', 'ultima') THEN
      RAISE EXCEPTION 'relatorio_config_invalida: filtros.versoes' USING ERRCODE = 'P0001';
    END IF;
    v_ultima := (v_f ->> 'versoes') = 'ultima';
  END IF;

  -- periodo
  v_p := coalesce(_cfg -> 'periodo', '{}'::jsonb);
  IF jsonb_typeof(v_p) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_p) k WHERE k NOT IN ('base', 'de', 'ate')) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: periodo' USING ERRCODE = 'P0001';
  END IF;
  IF v_p ? 'base' THEN
    IF jsonb_typeof(v_p -> 'base') <> 'string' OR (v_p ->> 'base') NOT IN ('mes_ano_card', 'data_lancamento', 'data_lancamento_real', 'created_at') THEN
      RAISE EXCEPTION 'relatorio_config_invalida: periodo.base' USING ERRCODE = 'P0001';
    END IF;
    v_pbase := v_p ->> 'base';
  END IF;
  v_de  := public._relatorio_data(v_p -> 'de', 'de');
  v_ate := public._relatorio_data(v_p -> 'ate', 'ate');
  IF v_de IS NOT NULL AND v_ate IS NOT NULL AND v_de > v_ate THEN
    RAISE EXCEPTION 'relatorio_config_invalida: periodo.de' USING ERRCODE = 'P0001';
  END IF;

  -- grafico (obrigatorio, como na TS; so e validado aqui - o motor nao desenha)
  v_g := _cfg -> 'grafico';
  IF v_g IS NULL OR jsonb_typeof(v_g) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_g) k WHERE k NOT IN ('tipo', 'medida', 'top')) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: grafico' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(v_g -> 'tipo') IS DISTINCT FROM 'string'
     OR (v_g ->> 'tipo') NOT IN ('barras', 'barras_empilhadas', 'barras_horizontais', 'pizza', 'rosca', 'linha', 'tabela') THEN
    RAISE EXCEPTION 'relatorio_config_invalida: grafico.tipo' USING ERRCODE = 'P0001';
  END IF;
  v_gtipo := v_g ->> 'tipo';
  IF v_g ? 'medida' AND (jsonb_typeof(v_g -> 'medida') <> 'string' OR NOT ((v_g ->> 'medida') = ANY (v_medidas))) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: grafico.medida' USING ERRCODE = 'P0001';
  END IF;
  IF v_g ? 'top' AND (jsonb_typeof(v_g -> 'top') <> 'number' OR (v_g ->> 'top') !~ '^[0-9]{1,3}$'
                      OR (v_g ->> 'top')::int < 1 OR (v_g ->> 'top')::int > 500) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: grafico.top' USING ERRCODE = 'P0001';
  END IF;
  IF v_gtipo = 'linha' AND NOT (v_eixos && ARRAY['mes', 'ano', 'mes_lancamento', 'semana']) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: grafico.tipo' USING ERRCODE = 'P0001';
  END IF;

  -- opcoes
  v_o := coalesce(_cfg -> 'opcoes', '{}'::jsonb);
  IF jsonb_typeof(v_o) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_o) k WHERE k NOT IN ('ordenar_por', 'desc', 'subtotais')) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: opcoes' USING ERRCODE = 'P0001';
  END IF;
  IF v_o ? 'ordenar_por' THEN
    IF jsonb_typeof(v_o -> 'ordenar_por') <> 'string' OR NOT ((v_o ->> 'ordenar_por') = ANY (v_medidas)) THEN
      RAISE EXCEPTION 'relatorio_config_invalida: opcoes.ordenar_por' USING ERRCODE = 'P0001';
    END IF;
    v_ord := v_o ->> 'ordenar_por';
  END IF;
  IF v_o ? 'desc' THEN
    IF jsonb_typeof(v_o -> 'desc') <> 'boolean' THEN
      RAISE EXCEPTION 'relatorio_config_invalida: opcoes.desc' USING ERRCODE = 'P0001';
    END IF;
    v_desc := (v_o ->> 'desc')::boolean;
  END IF;
  IF v_o ? 'subtotais' THEN
    IF jsonb_typeof(v_o -> 'subtotais') <> 'boolean' THEN
      RAISE EXCEPTION 'relatorio_config_invalida: opcoes.subtotais' USING ERRCODE = 'P0001';
    END IF;
    v_sub := (v_o ->> 'subtotais')::boolean;
  END IF;

  -- ===== 2. permissoes (mascara NO SERVIDOR) =====
  v_ok_custo := public._pode_ver_custos();
  -- Preco: mesma regra das telas (src/lib/preco-permissao.ts): admin/tenant_admin NAO furam; so o super admin passa direto,
  -- os demais precisam da chave (Leitor = pode_ver; o Editor inclui ver) - por isso NAO usa user_can_view.
  v_ok_pv := public.is_super_admin() OR EXISTS (SELECT 1 FROM public._perm_efetiva(auth.uid()) e WHERE e.pagina = 'criacao_planejamento:preco_venda' AND (e.pode_ver OR e.pode_editar));
  v_ok_pa := public.is_super_admin() OR EXISTS (SELECT 1 FROM public._perm_efetiva(auth.uid()) e WHERE e.pagina = 'criacao_planejamento:preco_atacado' AND (e.pode_ver OR e.pode_editar));

  -- ===== 3. fragmentos dos eixos (whitelist: o catalogo ja validou a chave; o fragmento e LITERAL do helper) =====
  FOR v_i IN 1 .. v_n LOOP
    v_ds := public._relatorio_dim_sql(v_eixos[v_i]);
    IF v_ds IS NULL THEN
      RAISE EXCEPTION 'relatorio_dimensao_sem_fragmento' USING ERRCODE = 'P0001';
    END IF;
    v_frag := v_frag || v_ds[1];
    v_sem  := v_sem  || v_ds[2];
  END LOOP;
  v_jl := coalesce(array_position(v_eixos, 'loja_direcionamento'), 0);

  -- ===== 4. medidas: gate + agregado + colunas-base necessarias =====
  FOREACH v_k IN ARRAY v_medidas LOOP
    SELECT d ->> 'gate' INTO v_gate FROM jsonb_array_elements(v_meds) d WHERE d ->> 'key' = v_k;
    v_bloq := false;
    IF v_gate = 'nenhum' THEN
      NULL;
    ELSIF v_gate = 'custo' THEN
      IF NOT v_ok_custo THEN v_bloq := true; v_avisos := array_append(v_avisos, 'Sem permissão para ver custo'); END IF;
    ELSIF v_gate = 'preco_varejo' THEN
      IF NOT v_ok_pv THEN v_bloq := true; v_avisos := array_append(v_avisos, 'Sem permissão para ver preço'); END IF;
    ELSIF v_gate = 'preco_atacado' THEN
      IF NOT v_ok_pa THEN v_bloq := true; v_avisos := array_append(v_avisos, 'Sem permissão para ver preço'); END IF;
    ELSIF v_gate = 'preco_ambos' THEN
      IF NOT v_ok_custo THEN v_bloq := true; v_avisos := array_append(v_avisos, 'Sem permissão para ver custo'); END IF;
      IF NOT v_ok_pv THEN v_bloq := true; v_avisos := array_append(v_avisos, 'Sem permissão para ver preço'); END IF;
    ELSE
      RAISE EXCEPTION 'relatorio_gate_desconhecido' USING ERRCODE = 'P0001';   -- falha fechada
    END IF;
    IF v_k = 'pct_reprovados' AND NOT v_incluir_rep THEN
      v_bloq := true;
      v_avisos := array_append(v_avisos, 'Para ver % de reprovados, inclua os reprovados nos filtros');
    END IF;
    v_ms := public._relatorio_medida_sql(v_k);
    IF v_ms IS NULL THEN
      RAISE EXCEPTION 'relatorio_medida_sem_fragmento' USING ERRCODE = 'P0001';
    END IF;
    IF v_bloq THEN
      v_agg := 'NULL::numeric';
    ELSIF v_k = 'pecas_direcionadas' AND v_jl > 0 THEN
      -- com a loja como eixo, as pecas sao as DAQUELA loja (pd), somadas sobre (produto, loja) distintos
      v_agg := 'round(sum(coalesce(x.pd, 0)), 2)';
    ELSE
      v_agg := v_ms[1];
      IF v_ms[2] <> '' THEN v_cols := v_cols || string_to_array(v_ms[2], ','); END IF;
    END IF;
    v_medargs := v_medargs || CASE WHEN v_medargs = '' THEN '' ELSE ', ' END || quote_literal(v_k) || ', ' || v_agg;
  END LOOP;
  v_avisos := ARRAY(SELECT DISTINCT a FROM unnest(v_avisos) a ORDER BY a);
  v_cols := ARRAY(SELECT DISTINCT c FROM unnest(v_cols) c ORDER BY c);
  v_need_cu  := v_cols && ARRAY['prev', 'real_', 'mo_prev'];
  v_need_lt  := EXISTS (SELECT 1 FROM unnest(v_cols) c WHERE c LIKE 'lt\_%');
  v_need_fam := 'n_vers' = ANY (v_cols);

  -- ===== 5. produtos (ids) apos filtros =====
  SELECT coalesce((SELECT c.timezone FROM public.tenant_config c WHERE c.tenant_id = _tenant), 'America/Sao_Paulo') INTO v_tz;
  SELECT coalesce(array_agg(s.id), '{}'::uuid[]) INTO v_ids
    FROM (
      SELECT m.id,
             row_number() OVER (PARTITION BY coalesce(m.modelo_base_id, m.id) ORDER BY m.versao DESC NULLS LAST, m.id) AS rn
        FROM public.modelos m
       WHERE m.tenant_id = _tenant
         AND (v_incluir_rep OR NOT (lower(coalesce(m.status_desenvolvimento, '')) = 'reprovado' OR lower(coalesce(m.status_planejamento, '')) = 'reprovado'))
         AND (v_origens IS NULL OR coalesce(m.origem, 'interno') = ANY (v_origens))
         AND (v_colecoes IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = ANY (v_colecoes))
         AND (v_subcols IS NULL OR m.subcolecao = ANY (v_subcols))
         AND (v_linhas IS NULL OR EXISTS (SELECT 1 FROM public.linhas x WHERE x.id = m.linha_id AND x.tenant_id = _tenant AND (x.id::text = ANY (v_linhas) OR x.nome = ANY (v_linhas))))
         AND (v_cats IS NULL OR EXISTS (SELECT 1 FROM public.categorias_produto x WHERE x.id = m.categoria_principal_id AND x.tenant_id = _tenant AND (x.id::text = ANY (v_cats) OR x.nome = ANY (v_cats))))
         AND (v_grupos IS NULL OR EXISTS (SELECT 1 FROM public.categorias_produto cp JOIN public.grupos_produto g ON g.id = cp.grupo_id AND g.tenant_id = _tenant
                                           WHERE cp.id = m.categoria_principal_id AND cp.tenant_id = _tenant AND (g.id::text = ANY (v_grupos) OR g.nome = ANY (v_grupos))))
         AND (v_estilistas IS NULL OR EXISTS (SELECT 1 FROM public.colaboradores x WHERE x.id = m.estilista_id AND x.tenant_id = _tenant AND (x.id::text = ANY (v_estilistas) OR x.nome = ANY (v_estilistas))))
         AND (v_etapas IS NULL OR m.status_desenvolvimento = ANY (v_etapas)
              OR EXISTS (SELECT 1 FROM public._kanban_status_rows(_tenant) s2 WHERE s2.key = m.status_desenvolvimento AND (s2.lbl = ANY (v_etapas) OR s2.key = ANY (v_etapas))))
         AND (v_tonalidades IS NULL OR (
              EXISTS (
                SELECT 1 FROM (
                  SELECT vt.cor_apelido_id FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mv.variante_tecido_id AND vt.tenant_id = _tenant WHERE coalesce(m.origem, 'interno') NOT IN ('revenda', 'importado') AND mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
                  UNION ALL
                  SELECT pv.cor_apelido_id FROM public.produtos_acabados pa JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id AND pv.tenant_id = _tenant WHERE m.origem = 'revenda' AND pa.modelo_id = m.id AND pa.tenant_id = _tenant
                  UNION ALL
                  SELECT pv.cor_apelido_id FROM public.produtos_importados pi JOIN public.produto_importado_variantes pv ON pv.produto_importado_id = pi.id AND pv.tenant_id = _tenant WHERE m.origem = 'importado' AND pi.modelo_id = m.id AND pi.tenant_id = _tenant
                ) sv
                LEFT JOIN public.cores_apelido ca ON ca.id = sv.cor_apelido_id AND ca.tenant_id = _tenant
                WHERE coalesce(ca.tonalidade, '__sem__') = ANY (v_tonalidades)
              )
              OR (
                '__sem__' = ANY (v_tonalidades) AND NOT EXISTS (
                  SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mv.variante_tecido_id AND vt.tenant_id = _tenant WHERE coalesce(m.origem, 'interno') NOT IN ('revenda', 'importado') AND mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
                  UNION ALL
                  SELECT 1 FROM public.produtos_acabados pa JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id AND pv.tenant_id = _tenant WHERE m.origem = 'revenda' AND pa.modelo_id = m.id AND pa.tenant_id = _tenant
                  UNION ALL
                  SELECT 1 FROM public.produtos_importados pi JOIN public.produto_importado_variantes pv ON pv.produto_importado_id = pi.id AND pv.tenant_id = _tenant WHERE m.origem = 'importado' AND pi.modelo_id = m.id AND pi.tenant_id = _tenant
                )
              )
         ))
         AND (v_lancado = 'todos' OR (v_lancado = 'sim' AND coalesce(m.lancado, false)) OR (v_lancado = 'nao' AND NOT coalesce(m.lancado, false)))
         AND (CASE v_pbase
                WHEN 'mes_ano_card'     THEN public._modelo_no_periodo(m.mes_id, m.ano_id, v_de, v_ate)
                WHEN 'data_lancamento'  THEN (v_de IS NULL OR m.data_lancamento >= v_de) AND (v_ate IS NULL OR m.data_lancamento <= v_ate)
                WHEN 'data_lancamento_real' THEN (v_de IS NULL OR m.data_lancamento_real >= v_de) AND (v_ate IS NULL OR m.data_lancamento_real <= v_ate)
                ELSE (v_de IS NULL OR (m.created_at AT TIME ZONE v_tz)::date >= v_de) AND (v_ate IS NULL OR (m.created_at AT TIME ZONE v_tz)::date <= v_ate)
              END)
    ) s
   WHERE NOT v_ultima OR s.rn = 1;

  -- cores reusados (so se alguma medida pedir E o usuario puder: as colunas-base so entram em v_cols quando liberadas)
  IF v_need_cu AND cardinality(v_ids) > 0 THEN
    v_cu := coalesce(public._custo_unitario_modelos_core(v_ids), '{}'::jsonb);
  END IF;
  IF v_need_lt AND cardinality(v_ids) > 0 THEN
    v_lt := coalesce(public._dashboard_leadtime_itens_core(NULL, NULL, NULL), '{}'::jsonb);
  END IF;

  -- ===== 6. SQL dinamico (so fragmentos LITERAIS dos helpers + nomes de coluna/alias gerados aqui) =====
  v_bsel := 'coalesce(m.modelo_base_id, m.id) AS familia_id, m.versao AS versao, '
         || '(lower(coalesce(m.status_desenvolvimento, '''')) = ''reprovado'' OR lower(coalesce(m.status_planejamento, '''')) = ''reprovado'') AS rep, '
         || 'coalesce(m.lancado, false) AS lanc';
  v_xcols := 'b.familia_id, b.versao, b.rep, b.lanc';
  FOREACH v_col IN ARRAY v_cols LOOP
    IF public._relatorio_base_sql(v_col) IS NULL THEN
      RAISE EXCEPTION 'relatorio_coluna_sem_fragmento' USING ERRCODE = 'P0001';
    END IF;
    v_bsel  := v_bsel || ', ' || public._relatorio_base_sql(v_col) || ' AS ' || quote_ident(v_col);
    v_xcols := v_xcols || ', b.' || quote_ident(v_col);
  END LOOP;
  IF v_need_fam THEN v_bjoin := v_bjoin || ' LEFT JOIN fam ON fam.fid = coalesce(m.modelo_base_id, m.id)'; END IF;
  IF v_need_lt  THEN v_bjoin := v_bjoin || ' LEFT JOIN lt ON lt.mid = m.id'; END IF;

  v_ctes := 'kb AS (SELECT s.key, s.lbl FROM public._kanban_status_rows($1) s), ';
  IF v_need_fam THEN
    v_ctes := v_ctes || 'fam AS (SELECT coalesce(f.modelo_base_id, f.id) AS fid, count(*)::int AS n FROM public.modelos f WHERE f.tenant_id = $1 GROUP BY 1), ';
  END IF;
  IF v_need_lt THEN
    v_ctes := v_ctes || 'lt AS (SELECT (i ->> ''modelo_id'')::uuid AS mid, i -> ''duracoes'' AS d FROM jsonb_array_elements(coalesce($4 -> ''itens'', ''[]''::jsonb)) i), ';
  END IF;
  v_ctes := v_ctes || 'base AS (SELECT m.id AS modelo_id, ' || v_bsel || ' FROM public.modelos m' || v_bjoin
                   || ' WHERE m.tenant_id = $1 AND m.id = ANY($2)), ';

  v_lo := CASE WHEN v_sub THEN 0 ELSE v_n END;
  FOR v_l IN REVERSE v_n .. v_lo LOOP
    -- u: DISTINCT (chaves dos v_l primeiros eixos, produto [, chave da loja se ela ficou de fora]) -> 1 linha por combinacao
    v_s_sel := 'm.id AS modelo_id'; v_s_join := ''; v_pk := ''; v_pref_k := ''; v_pref_x := ''; v_chaves := ''; v_rotulos := '';
    FOR v_i IN 1 .. v_l LOOP
      v_s_sel  := v_s_sel || format(', CASE WHEN a%1$s.k IS NULL THEN ''__sem__'' ELSE a%1$s.k END AS k%1$s, CASE WHEN a%1$s.k IS NULL THEN %2$L ELSE coalesce(a%1$s.r, a%1$s.k) END AS r%1$s', v_i, v_sem[v_i]);
      v_s_join := v_s_join || format(' LEFT JOIN LATERAL (%s) a%s ON true', v_frag[v_i], v_i);
      v_pk     := v_pk || format('s.k%s, ', v_i);
      v_pref_k := v_pref_k || format('u.k%s, ', v_i);
      v_pref_x := v_pref_x || format('x.k%s, ', v_i);
      v_chaves  := v_chaves  || CASE WHEN v_i = 1 THEN '' ELSE ', ' END || format('x.k%s', v_i);
      v_rotulos := v_rotulos || CASE WHEN v_i = 1 THEN '' ELSE ', ' END || format('min(x.r%s)', v_i);
    END LOOP;
    IF v_jl > 0 THEN
      IF v_jl <= v_l THEN
        v_s_sel := v_s_sel || format(', a%s.pd AS pd', v_jl);
        v_kl := '';
      ELSE
        v_s_sel  := v_s_sel || format(', CASE WHEN a%1$s.k IS NULL THEN ''__sem__'' ELSE a%1$s.k END AS kl, a%1$s.pd AS pd', v_jl);
        v_s_join := v_s_join || format(' LEFT JOIN LATERAL (%s) a%s ON true', v_frag[v_jl], v_jl);
        v_kl := 'kl';
      END IF;
    ELSE
      v_kl := '';
    END IF;
    v_dist := 'SELECT DISTINCT ON (' || v_pk || 's.modelo_id' || CASE WHEN v_kl = 'kl' THEN ', s.kl' ELSE '' END || ') s.* FROM (SELECT '
           || v_s_sel || ' FROM public.modelos m' || v_s_join || ' WHERE m.tenant_id = $1 AND m.id = ANY($2)) s ORDER BY '
           || v_pk || 's.modelo_id' || CASE WHEN v_kl = 'kl' THEN ', s.kl' ELSE '' END;

    v_grp := CASE WHEN v_l = 0 THEN '' ELSE ' GROUP BY ' || left(v_pref_x, length(v_pref_x) - 2) END;
    v_ucols := 'u.modelo_id';
    FOR v_i IN 1 .. v_l LOOP
      v_ucols := v_ucols || format(', u.k%1$s, u.r%1$s', v_i);
    END LOOP;
    v_ucols := v_ucols || CASE WHEN v_jl > 0 THEN ', u.pd' ELSE '' END || CASE WHEN v_kl = 'kl' THEN ', u.kl' ELSE '' END || ', ' || v_xcols;
    v_lvl := format(
      'SELECT %s AS nivel, %s AS chaves, %s AS rotulos, jsonb_build_object(%s) AS m FROM ('
      || 'SELECT %s, '
      || 'row_number() OVER (PARTITION BY %su.modelo_id ORDER BY %s) AS rn, '
      || 'row_number() OVER (PARTITION BY %sb.familia_id ORDER BY u.modelo_id%s) AS rnf '
      || 'FROM (%s) u JOIN base b ON b.modelo_id = u.modelo_id) x%s',
      v_n - v_l,
      CASE WHEN v_l = 0 THEN '''{}''::text[]' ELSE 'ARRAY[' || v_chaves || ']::text[]' END,
      CASE WHEN v_l = 0 THEN '''{}''::text[]' ELSE 'ARRAY[' || v_rotulos || ']::text[]' END,
      v_medargs,
      v_ucols,
      v_pref_k, CASE WHEN v_kl = 'kl' THEN 'u.kl' ELSE 'u.modelo_id' END,
      v_pref_k, CASE WHEN v_kl = 'kl' THEN ', u.kl' ELSE '' END,
      v_dist,
      v_grp);
    v_union := v_union || CASE WHEN v_union = '' THEN '' ELSE ' UNION ALL ' END || v_lvl;
  END LOOP;

  v_sql := 'WITH ' || v_ctes || 'lvl AS (' || v_union || ') '
        || 'SELECT coalesce(jsonb_agg(jsonb_build_object(''nivel'', q.nivel, ''chaves'', to_jsonb(q.chaves), ''rotulos'', to_jsonb(q.rotulos), ''m'', q.m) ORDER BY q.rn) FILTER (WHERE q.rn <= '
        || c_teto || '), ''[]''::jsonb), count(*) FROM ('
        || 'SELECT w.* FROM (SELECT l.nivel, l.chaves, l.rotulos, l.m, row_number() OVER (ORDER BY l.nivel DESC, '
        || '(CASE WHEN $6 THEN -1 ELSE 1 END) * (l.m ->> $5)::numeric NULLS LAST, l.chaves) AS rn FROM lvl l) w ORDER BY w.rn LIMIT '
        || (c_teto + 1) || ') q';

  EXECUTE v_sql INTO v_linhas_j, v_cnt USING _tenant, v_ids, v_cu, v_lt, v_ord, v_desc;

  -- ===== 7. retorno =====
  SELECT coalesce(jsonb_agg(jsonb_build_object('key', d ->> 'key', 'rotulo', d ->> 'rotulo', 'tipo', d ->> 'tipo', 'papel', 'eixo') ORDER BY o), '[]'::jsonb)
    INTO v_colunas
    FROM unnest(v_eixos) WITH ORDINALITY t(k, o)
    JOIN jsonb_array_elements(v_dims) d ON d ->> 'key' = t.k;
  v_colunas := v_colunas || coalesce((
    SELECT jsonb_agg(jsonb_build_object('key', d ->> 'key', 'rotulo', d ->> 'rotulo', 'tipo', 'medida', 'papel', 'medida') ORDER BY o)
      FROM unnest(v_medidas) WITH ORDINALITY t(k, o)
      JOIN jsonb_array_elements(v_meds) d ON d ->> 'key' = t.k), '[]'::jsonb);

  RETURN jsonb_build_object(
    'colunas', v_colunas,
    'linhas', v_linhas_j,
    'total_base', cardinality(v_ids),
    'truncado', v_cnt > c_teto,
    'avisos', to_jsonb(v_avisos),
    'gerado_em', now());
END
$function$;

REVOKE EXECUTE ON FUNCTION public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public._relatorio_executar_core(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._relatorio_executar_core(uuid,jsonb) TO service_role;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', 'eece1ea5b84634b667fde1db46251379'),
      ('public._relatorio_executar_core(uuid,jsonb)', '475bdcb450ba9af36393489ebcbe46c0')
    ) AS x(sig, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v <> r.depois THEN
      RAISE EXCEPTION 'dlr_exp850_pos: % md5 inesperado (%)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', r.sig, 'EXECUTE')
       OR has_function_privilege('authenticated', r.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'dlr_exp850_pos: ACL incorreta em %', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
