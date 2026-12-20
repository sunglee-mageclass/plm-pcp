-- Deploy C Item 2 (2/2): Tonalidade no Exportar dados e no motor de Relatorios.
--   (1) `_exportar_produtos_core` (parte do texto pos-810000, md5 ae3ee37205dd6dd3d90b5aefc02a3bf0): nova coluna
--       `tonalidade` (nivel cor/variante, somente leitura: 'Claro'/'Médio'/'Escuro' ou null).
--   (2) `_exportar_tecidos_core` e `_exportar_aviamentos_core`: nova coluna `tonalidade` no nivel variante.
--   (3) `_relatorio_catalogo`, `_relatorio_dim_sql`, `_relatorio_executar_core`, `_relatorio_opcoes_core`:
--       nova dimensao `tonalidade` (card=2, tipo='cor', rotulo 'Tonalidade', fallback '— (sem tonalidade)')
--       e novo filtro `tonalidades` ('claro', 'medio', 'escuro', '__sem__' = 'Sem tonalidade').
-- ============================== TRAVA / HORARIO ==============================
-- SO CATALOGO (CREATE OR REPLACE FUNCTION): zero trava de tabela de negocio, qualquer hora.
-- Requer `20261231810000_sku_parte_fornecedor.sql` e `20261231820000_cores_apelido_tonalidade.sql` aplicadas antes.
-- Idempotente.
-- Volta: `supabase/rollback/20261231830000_tonalidade_exportar_relatorio_down.sql` (antes do `_down` da 820000).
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
                  WHERE table_schema = 'public' AND table_name = 'cores_apelido' AND column_name = 'tonalidade'
                    AND data_type = 'text' AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'ton_exp830_dep: aplique 20261231820000_cores_apelido_tonalidade antes (cores_apelido.tonalidade ausente)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', 'ae3ee37205dd6dd3d90b5aefc02a3bf0', '9caa8824a911f9338294659677a41cdc'),
      ('public._exportar_tecidos_core(uuid,text,text[],text[],integer)', '0d5b68e68c586590ec1500196d2117f4', 'f59fbb1d419bae4def9f0d552e876a4c'),
      ('public._exportar_aviamentos_core(uuid,text,text,text[],text[],integer)', 'ca2f5e243bb24e59fa26d48965ffeadd', '70e67028f39cde6b61ffab677a3d1e1f'),
      ('public._relatorio_catalogo()', '453618c4253122b92f87182855a1ff08', 'd930a9c196c7c3fe840f0ea041ca7df2'),
      ('public._relatorio_dim_sql(text)', 'e9b91b8f360ac4cd5db72ee61e5492b1', '41d8c61cc9006b9d5aedf1f3bf5f7b62'),
      ('public._relatorio_executar_core(uuid,jsonb)', 'c31080768fa7f82a11190041fc517acf', '3b3efd8ec76484c4d1453e3f69ed528b'),
      ('public._relatorio_opcoes_core(uuid)', '26d50ea4dfac4e91091f9b99b81dbdb3', 'ff27684372a89a58775ef840a95ef34f')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'ton_exp830_dep: % ausente', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'ton_exp830_dep: % com texto desconhecido (md5 %)', r.sig, v USING ERRCODE = 'P0001';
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
$function$
;

CREATE OR REPLACE FUNCTION public._exportar_tecidos_core(_tenant uuid, _categoria text, _campos text[], _niveis text[], _limite integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_catalogo constant text[] := ARRAY['nome', 'unidade', 'composicao', 'rendimento', 'ncm', 'preco', 'preco_por_metro',
    'largura', 'fornecedor', 'mes', 'ano', 'categorias', 'subcategoria_tecido', 'tipo', 'cor_base', 'cor_apelido', 'tonalidade', 'codigo_variante',
    'oc_pedido_m', 'oc_recebido_m', 'oc_a_receber_m', 'est_fisico_m', 'est_previsto_m', 'est_reservado_m', 'cq_ok_m', 'cq_pendente_m', 'cq_alerta_m',
    'oc_qtd', 'oc_cancelado_m', 'oc_ultima_entrega', 'oc_numero_pedido', 'oc_entrada', 'oc_entrada_colecao', 'oc_entrada_subcolecao', 'oc_entrada_mes', 'oc_entrada_ano'];
  v_ruim text;
  v_campos text[];
  v_niveis text[];
  v_cat text := nullif(btrim(coalesce(_categoria, '')), '');
  v_filtro uuid;
  v_n1 boolean;
  v_n2 boolean;
  v_total integer;
  v_ids uuid[];
  v_tem_cor boolean;
  v_tem_apelido boolean;
  v_tem_tonalidade boolean;
  v_tem_cod boolean;
  v_tem_cats boolean;
  v_tem_subs boolean;
  r record;
  s record;
  c text;
  v_val jsonb;
  v_pai jsonb;
  v_fil jsonb;
  v_l1 jsonb[] := '{}'::jsonb[];
  v_l2 jsonb[] := '{}'::jsonb[];
  v_niv jsonb := '{}'::jsonb;
  -- [export-tecido-colunas 09/dez] colunas de OC / estoque / CQ / compras (12 chaves): so viram calculo quando alguma e pedida
  v_mov_chaves constant text[] := ARRAY['oc_pedido_m', 'oc_recebido_m', 'oc_a_receber_m', 'est_fisico_m', 'est_previsto_m', 'est_reservado_m', 'cq_ok_m', 'cq_pendente_m', 'cq_alerta_m', 'oc_qtd', 'oc_cancelado_m', 'oc_ultima_entrega'];
  v_tem_est boolean;
  v_tem_oc boolean;
  v_tem_mov boolean;
  v_mov jsonb := '{}'::jsonb;
  -- [exportar tecido por mes, 14/dez] chave `tipo` (v_tem_tipo) e MODO POR MES (v_mes): ver o gatilho antes do recorte
  v_tem_tipo boolean;
  v_mes boolean;
  v_tipos jsonb := '{}'::jsonb;
  v_meses jsonb := '{}'::jsonb;
  v_meses_pt constant text[] := ARRAY['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  m jsonb;
  v_lm jsonb;
  v_la jsonb;
  v_nulos jsonb;
  v_soma_rec numeric;
  v_aj numeric;
  v_rolo_der uuid[] := '{}'::uuid[];
  -- [exportar tecido por pedido, 14/dez, opcao A] MODO POR PEDIDO (v_ped): uma linha por OC; v_pedidos = mapa por variante (so nesse modo)
  v_ped boolean;
  v_pedidos jsonb := '{}'::jsonb;
  pz jsonb;
  v_lp jsonb;
  v_soma_pend numeric;
  v_aj_pend numeric;
  -- [exportar tecido, Entrada da OC, 20261231260000] as 5 colunas de Entrada: so viram calculo quando alguma e pedida (v_tem_ent); valor so nas linhas de PEDIDO de OC
  v_ent_chaves constant text[] := ARRAY['oc_entrada', 'oc_entrada_colecao', 'oc_entrada_subcolecao', 'oc_entrada_mes', 'oc_entrada_ano'];
  v_tem_ent boolean;
BEGIN
  IF _tenant IS NULL THEN
    RAISE EXCEPTION 'exportar_sem_loja' USING ERRCODE = 'P0001';
  END IF;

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

  -- niveis: '1' | '2' (tecido nao tem nivel 3)
  IF _niveis IS NULL OR cardinality(_niveis) = 0 THEN
    RAISE EXCEPTION 'exportar_niveis_vazio' USING ERRCODE = 'P0001';
  END IF;
  SELECT x INTO v_ruim FROM unnest(_niveis) AS u(x) WHERE x IS NULL OR x NOT IN ('1', '2') LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'exportar_nivel_invalido: %', coalesce(v_ruim, 'null') USING ERRCODE = 'P0001';
  END IF;
  v_niveis := ARRAY(SELECT DISTINCT u.x FROM unnest(_niveis) AS u(x) ORDER BY 1);
  v_n1 := '1' = ANY (v_niveis);
  v_n2 := '2' = ANY (v_niveis);

  IF _limite IS NOT NULL AND _limite < 1 THEN
    RAISE EXCEPTION 'exportar_limite_invalido' USING ERRCODE = 'P0001';
  END IF;

  -- filtro de categoria (N:N): id em texto; vazio/NULL = todas; nao-uuid ou de outra loja = exportar_filtro_invalido
  IF v_cat IS NOT NULL THEN
    IF v_cat !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'exportar_filtro_invalido' USING ERRCODE = 'P0001';
    END IF;
    v_filtro := v_cat::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.categorias_tecido ct WHERE ct.id = v_filtro AND ct.tenant_id = _tenant) THEN
      RAISE EXCEPTION 'exportar_filtro_invalido' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- RECORTE: artigos da loja; com filtro, EXISTS no par (NAO join => 1 linha por tecido, mesmo com a categoria em 2+ pares)
  SELECT count(*) INTO v_total
    FROM public.artigos a
   WHERE a.tenant_id = _tenant
     AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                       WHERE act.artigo_id = a.id AND act.categoria_tecido_id = v_filtro));

  -- [exportar tecido por mes, 14/dez] GATILHO do modo "por mes": nivel 2 + as colunas mes e ano + recebido e/ou a receber. So nesse modo mudam a ORDEM
  -- das linhas, a meta (_linha, _tipo) e as linhas de mes; fora dele o resultado e IDENTICO ao do core de antes. O gatilho fica aqui (antes do recorte)
  -- porque o Tipo precisa existir ANTES do LIMIT: o _limite pega os primeiros N dessa ordem.
  v_tem_tipo := 'tipo' = ANY (v_campos);
  v_mes := v_n2 AND v_campos @> ARRAY['mes', 'ano']::text[] AND (v_campos && ARRAY['oc_recebido_m', 'oc_a_receber_m']::text[]);
  -- [exportar tecido por pedido, 14/dez, opcao A] GATILHO do modo "por pedido": nivel 2 + a coluna oc_numero_pedido + recebido e/ou a receber. So nele
  -- surgem as linhas de pedido (_linha = 'pedido') e a meta (_linha/_tipo) tambem no modo SEM mes; a ORDEM das linhas e a do modo (so v_mes ordena por Tipo).
  -- Fora dele (e fora de v_mes) o resultado e IDENTICO ao do core de antes.
  v_ped := v_n2 AND 'oc_numero_pedido' = ANY (v_campos) AND (v_campos && ARRAY['oc_recebido_m', 'oc_a_receber_m']::text[]);
  -- [exportar tecido, Entrada da OC, 20261231260000] alguma das 5 colunas de Entrada marcada? Ela NAO muda o gatilho do modo por pedido (v_ped): so enche as linhas de pedido
  -- (_linha = 'pedido', com e sem Mes/Ano). Fora do modo por pedido as colunas saem vazias (nada a calcular). Nenhuma marcada = o resultado e IDENTICO ao do core de antes.
  v_tem_ent := v_campos && v_ent_chaves;

  IF v_mes THEN
    -- ordem: Tipo (papel mais usado do artigo em modelo_tecidos da loja; desempate tecido > forro > entretela; sem uso = 4o) -> Categoria -> Subcategoria
    -- (texto agregado ja exportado; sem valor por ultimo) -> nome -> id. A mesma regra do rotulo v_tipos (abaixo): um teste prova que concordam.
    v_ids := ARRAY(
      SELECT a.id
        FROM public.artigos a
       WHERE a.tenant_id = _tenant
         AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                           WHERE act.artigo_id = a.id AND act.categoria_tecido_id = v_filtro))
       ORDER BY COALESCE((SELECT CASE mt.tipo WHEN 'tecido' THEN 1 WHEN 'forro' THEN 2 ELSE 3 END
                            FROM public.modelo_tecidos mt
                            JOIN public.modelos mo ON mo.id = mt.modelo_id AND mo.tenant_id = _tenant
                           WHERE mt.artigo_id = a.id
                           GROUP BY mt.tipo
                           ORDER BY count(*) DESC, CASE mt.tipo WHEN 'tecido' THEN 1 WHEN 'forro' THEN 2 ELSE 3 END
                           LIMIT 1), 4),
                (SELECT string_agg(DISTINCT ct.nome::text, ' | ' ORDER BY ct.nome::text)
                   FROM public.artigo_categorias_tecido act
                   JOIN public.categorias_tecido ct ON ct.id = act.categoria_tecido_id AND ct.tenant_id = a.tenant_id
                  WHERE act.artigo_id = a.id) NULLS LAST,
                (SELECT string_agg(DISTINCT st.nome::text, ' | ' ORDER BY st.nome::text)
                   FROM public.artigo_categorias_tecido act
                   JOIN public.subcategorias_tecido st ON st.id = act.subcategoria_tecido_id AND st.tenant_id = a.tenant_id
                  WHERE act.artigo_id = a.id) NULLS LAST,
                a.nome, a.id
       LIMIT _limite);
  ELSE
    v_ids := ARRAY(
      SELECT a.id
        FROM public.artigos a
       WHERE a.tenant_id = _tenant
         AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                           WHERE act.artigo_id = a.id AND act.categoria_tecido_id = v_filtro))
       ORDER BY a.nome, a.id
       LIMIT _limite);
  END IF;

  v_tem_cor := 'cor_base' = ANY (v_campos);
  v_tem_apelido := 'cor_apelido' = ANY (v_campos);
  v_tem_tonalidade := 'tonalidade' = ANY (v_campos);
  v_tem_cod := 'codigo_variante' = ANY (v_campos);
  v_tem_cats := 'categorias' = ANY (v_campos);
  v_tem_subs := 'subcategoria_tecido' = ANY (v_campos);

  -- [exportar tecido por mes] Tipo de cada artigo do recorte, so para EXIBIR (coluna `tipo`) e para a meta _tipo: o papel MAIS USADO em modelo_tecidos
  -- (numero de linhas, so modelos da loja), desempate tecido > forro > entretela; artigo ausente do mapa = 'Sem uso nas fichas' (no uso, abaixo).
  IF v_tem_tipo OR v_mes OR v_ped THEN
    SELECT coalesce(jsonb_object_agg(x.aid::text, x.rotulo), '{}'::jsonb) INTO v_tipos
      FROM (
        SELECT DISTINCT ON (g.aid) g.aid, CASE g.tipo WHEN 'tecido' THEN 'Tecido' WHEN 'forro' THEN 'Forro' ELSE 'Entretela' END AS rotulo
          FROM (SELECT mt.artigo_id AS aid, mt.tipo, count(*) AS n
                  FROM public.modelo_tecidos mt
                  JOIN public.modelos mo ON mo.id = mt.modelo_id AND mo.tenant_id = _tenant
                 WHERE mt.artigo_id = ANY (v_ids)
                 GROUP BY mt.artigo_id, mt.tipo) g
         ORDER BY g.aid, g.n DESC, CASE g.tipo WHEN 'tecido' THEN 1 WHEN 'forro' THEN 2 ELSE 3 END
      ) x;
  END IF;

  -- [export-tecido-colunas 09/dez] OC / estoque / CQ / compras: UMA pre-carga, so do que foi pedido. O mapa e por uuid (variante OU artigo: coalesce(vid, aid);
  -- ids de tabelas diferentes nunca colidem). Recebido / a receber / estoque / CQ vem do _estoque_tecido_core (fonte unica da tela de Estoque, inv. #4):
  -- oc_recebido_m = recebido_m (LIQUIDO da separacao de rolo), oc_a_receber_m = prev_receb_m; 1 chamada para a loja toda, NUNCA por artigo.
  -- Pedido / cancelado / no de OCs / ultima entrega = sub-agregado de ocs_tecido_itens com a MESMA conversao kg->m do core (rendimento do artigo do item;
  -- kg sem rendimento = 0 m), sem a OC de rolo DERIVADA de separacao (tem origem OU o core a netra do item de origem, ver rolo_der; transferencia interna, nao compra);
  -- o rolo AVULSO (sem origem e sem baixa de separacao) conta como compra, coerente com o Recebido. O total do ARTIGO sai do proprio GROUPING SETS
  -- (oc_qtd e distinct e a ultima entrega e max: nao se derivam da soma das variantes).
  v_tem_est := v_campos && ARRAY['oc_recebido_m', 'oc_a_receber_m', 'est_fisico_m', 'est_previsto_m', 'est_reservado_m', 'cq_ok_m', 'cq_pendente_m', 'cq_alerta_m']::text[];
  v_tem_oc := v_campos && ARRAY['oc_pedido_m', 'oc_cancelado_m', 'oc_qtd', 'oc_ultima_entrega']::text[];
  v_tem_mov := v_tem_est OR v_tem_oc;
  -- [exportar tecido por mes] OC de rolo DERIVADA de separacao = (a) a que tem rolo_origem_item_id - inclusive a que o "Cancelar rolo" deixou SEM baixa (o item
  -- vira cancelado e a baixa e apagada, mas a origem fica; o item cancelado do rolo NAO e compra cancelada) - OU (b) a que o _estoque_tecido_core netra (baixa
  -- 'separacao_rolo' ligada ao rolo (rolo_id) cujo item de ORIGEM o core conta: nao cancelado, com variante, de OC recebida da loja). Rolo AVULSO (sem origem e
  -- sem baixa) NAO entra aqui: conta como compra. Materializada UMA vez (era o CTE rolo_der dentro do v_mov): o v_mov (pedido/cancelado/qtd/ultima) e as linhas
  -- de mes usam o MESMO conjunto. So se calcula quando alguem usa (v_tem_oc ou v_mes).
  IF v_tem_oc OR v_mes OR v_ped THEN
    v_rolo_der := ARRAY(
      SELECT ro0.id
        FROM public.ocs_tecido ro0
       WHERE ro0.tenant_id = _tenant AND ro0.is_rolo AND ro0.rolo_origem_item_id IS NOT NULL
      UNION
      SELECT b.rolo_id AS id
        FROM public.estoque_tecido_baixas b
        JOIN public.ocs_tecido_itens oi ON oi.id = b.oc_tecido_item_id AND oi.variante_tecido_id IS NOT NULL AND NOT coalesce(oi.cancelado, false)
        JOIN public.ocs_tecido oo ON oo.id = oi.oc_tecido_id AND oo.tenant_id = _tenant AND oo.status = 'recebido'
        JOIN public.ocs_tecido ro ON ro.id = b.rolo_id AND ro.tenant_id = _tenant AND ro.is_rolo
       WHERE b.origem = 'separacao_rolo');
  END IF;
  IF v_tem_mov THEN
    SELECT coalesce(jsonb_object_agg(x.k::text, x.j), '{}'::jsonb) INTO v_mov
      FROM (
        WITH est AS (
          SELECT coalesce(e.variante_tecido_id, e.artigo_id) AS k,
                 sum(e.recebido_m) AS recebido, sum(e.prev_receb_m) AS a_receber, sum(e.fisico) AS fisico, sum(e.previsto) AS previsto,
                 sum(e.reservado) AS reservado, sum(e.recebido_cq_ok_m) AS cq_ok, sum(e.recebido_cq_pendente_m) AS cq_pendente,
                 sum(e.recebido_cq_alerta_m) AS cq_alerta
            FROM public._estoque_tecido_core(_tenant) e
           WHERE v_tem_est AND e.artigo_id = ANY (v_ids)
           GROUP BY GROUPING SETS ((e.artigo_id, e.variante_tecido_id), (e.artigo_id))
        ),
        oc AS (
          SELECT coalesce(it.variante_tecido_id, vt.artigo_id) AS k,
                 sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                          ELSE coalesce(it.quantidade_pedida, 0) END) FILTER (WHERE NOT coalesce(it.cancelado, false)) AS pedido,
                 sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                          ELSE coalesce(it.quantidade_pedida, 0) END) FILTER (WHERE coalesce(it.cancelado, false)) AS cancelado,
                 count(DISTINCT o.id) FILTER (WHERE NOT coalesce(it.cancelado, false)) AS qtd,
                 max(o.data_entrega) FILTER (WHERE o.status = 'recebido' AND NOT coalesce(it.cancelado, false)) AS ultima
            FROM public.ocs_tecido_itens it
            JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
            JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
            LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
           WHERE v_tem_oc AND vt.artigo_id = ANY (v_ids) AND NOT (o.id = ANY (v_rolo_der))
           GROUP BY GROUPING SETS ((vt.artigo_id, it.variante_tecido_id), (vt.artigo_id))
        )
        SELECT coalesce(est.k, oc.k) AS k,
               jsonb_build_object(
                 'oc_pedido_m', trim_scale(round(coalesce(oc.pedido, 0), 2)),
                 'oc_recebido_m', trim_scale(round(coalesce(est.recebido, 0), 2)),
                 'oc_a_receber_m', trim_scale(round(coalesce(est.a_receber, 0), 2)),
                 'est_fisico_m', trim_scale(round(coalesce(est.fisico, 0), 2)),
                 'est_previsto_m', trim_scale(round(coalesce(est.previsto, 0), 2)),
                 'est_reservado_m', trim_scale(round(coalesce(est.reservado, 0), 2)),
                 'cq_ok_m', trim_scale(round(coalesce(est.cq_ok, 0), 2)),
                 'cq_pendente_m', trim_scale(round(coalesce(est.cq_pendente, 0), 2)),
                 'cq_alerta_m', trim_scale(round(coalesce(est.cq_alerta, 0), 2)),
                 'oc_qtd', coalesce(oc.qtd, 0),
                 'oc_cancelado_m', trim_scale(round(coalesce(oc.cancelado, 0), 2)),
                 'oc_ultima_entrega', to_char(oc.ultima, 'DD/MM/YYYY')) AS j
          FROM est FULL JOIN oc ON oc.k = est.k
      ) x;
  END IF;

  -- [exportar tecido por mes] MESES por variante (so no modo por mes): A receber = o que FALTA chegar [decisao A do dono, 14/dez: itens nao cancelados de OC 'encomendado', kg->m do artigo do ITEM;
  -- o MESMO predicado do prev_receb_m do _estoque_tecido_core = a linha da cor, entao a soma dos meses = a cor, sem tirar o rolo derivado] no mes da data_pedido da OC; Recebido = recebido do item (COALESCE(recebida, 0 se
  -- reposicao de troca, senao a pedida); kg->m) das OCs 'recebido' no mes da data_entrega. [R21, 20261231112000] SO os meses COM
  -- movimento (baldes nao nulos do pedido + da entrega da variante), em ordem cronologica, e NUNCA uma linha cujas colunas de valor MARCADAS (Recebido e/ou A receber)
  -- valem todas 0 (o filtro vale sobre o valor MOSTRADO, depois do arredondamento acumulado); 'Sem data' (mes e ano com esse texto) so com valor diferente de 0. Rolo derivado fora = chegada fisica (so a origem conta, bruta).
  -- DATA FORA DE 1900-01-01..2100-12-31 (dado antigo ou via API; a tela so aceita esse intervalo) = SEM DATA: cai na linha 'Sem data' (a soma dos meses continua
  -- batendo com a variante) e um ano digitado errado nunca vira um mes fantasma.
  -- ARREDONDAMENTO ACUMULADO: cada mes mostra round(acumulado, 2) - round(acumulado anterior, 2), entao a SOMA dos meses mostrados = round(soma exata, 2) e,
  -- sem divergencia de rolo, = o Recebido mostrado na linha da variante (arredondar mes a mes deixava ruido de 0,01 que nao e rolo).
  IF v_mes THEN
    v_nulos := (SELECT jsonb_object_agg(u.k, 'null'::jsonb) FROM unnest(v_campos) AS u(k));
    SELECT coalesce(jsonb_object_agg(z.vid::text, z.arr), '{}'::jsonb) INTO v_meses
      FROM (
        WITH ped AS (
          SELECT it.variante_tecido_id AS vid,
                 CASE WHEN o.data_pedido BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN date_trunc('month', o.data_pedido::timestamp)::date END AS b,
                 sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                          ELSE coalesce(it.quantidade_pedida, 0) END) AS v
            FROM public.ocs_tecido_itens it
            JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
            JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
            LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
           WHERE vt.artigo_id = ANY (v_ids) AND NOT coalesce(it.cancelado, false) AND o.status = 'encomendado'
           GROUP BY 1, 2
        ),
        rec AS (
          SELECT it.variante_tecido_id AS vid,
                 CASE WHEN o.data_entrega BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN date_trunc('month', o.data_entrega::timestamp)::date END AS b,
                 sum(CASE WHEN a.unidade_medida = 'kg'
                          THEN coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) * coalesce(a.rendimento, 0)
                          ELSE coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) END) AS v
            FROM public.ocs_tecido_itens it
            JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant AND o.status = 'recebido'
            JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
            LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
           WHERE vt.artigo_id = ANY (v_ids) AND NOT coalesce(it.cancelado, false) AND NOT (o.id = ANY (v_rolo_der))
           GROUP BY 1, 2
        ),
        uniao AS (
          SELECT vid, b FROM ped
          UNION
          SELECT vid, b FROM rec
        ),
        todos AS (
          SELECT vid, b FROM uniao
        ),
        lin AS (
          SELECT t.vid, t.b, coalesce(rc.v, 0) AS rv, coalesce(pd.v, 0) AS pv
            FROM todos t
            LEFT JOIN ped pd ON pd.vid = t.vid AND pd.b IS NOT DISTINCT FROM t.b
            LEFT JOIN rec rc ON rc.vid = t.vid AND rc.b IS NOT DISTINCT FROM t.b
        ),
        acum AS (
          SELECT l.vid, l.b, l.rv, l.pv,
                 sum(l.rv) OVER (PARTITION BY l.vid ORDER BY l.b NULLS LAST) AS crv,
                 sum(l.pv) OVER (PARTITION BY l.vid ORDER BY l.b NULLS LAST) AS cpv
            FROM lin l
        )
        SELECT k.vid,
               jsonb_agg(jsonb_build_object(
                 'mes', CASE WHEN k.b IS NULL THEN 'Sem data' ELSE v_meses_pt[extract(month FROM k.b)::int] END,
                 'ano', CASE WHEN k.b IS NULL THEN 'Sem data' ELSE to_char(k.b, 'YYYY') END,
                 'recebido', trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)),
                 'a_receber', trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2))) ORDER BY k.b NULLS LAST) AS arr
          FROM acum k
         WHERE ('oc_recebido_m' = ANY (v_campos) AND trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)) <> 0)
            OR ('oc_a_receber_m' = ANY (v_campos) AND trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2)) <> 0)
         GROUP BY k.vid
      ) z;
  END IF;

  -- [exportar tecido por pedido, 14/dez, opcao A] PEDIDOS por variante (so no modo por pedido): UMA linha por OC (itens nao cancelados; fora o rolo derivado,
  -- a mesma regra e os mesmos joins/escopo de loja das linhas de mes; kg->m do artigo do ITEM). O numero e nullif(btrim(numero_pedido),'') ou '(sem n.)'.
  -- ARREDONDAMENTO ACUMULADO, o MESMO das linhas de mes (cada linha = round(acumulado,2) - round(acumulado anterior,2), acumulado POR VARIANTE na ordem em que as
  -- linhas saem): assim, COM mes, a soma das linhas de pedido de um mes = a linha do mes EXATA (Recebido e A receber), e SEM mes a soma = a linha da variante.
  --  (a) COM mes (v_mes): as linhas de uma OC vao aos baldes do mes em que ela se MOVE: A receber = o que FALTA chegar da OC (so 'encomendado', como a linha de
  --      mes e a da cor; decisao A do dono) no mes da data_pedido; Recebido = recebido do item no mes da data_entrega da OC 'recebido'; a mesma OC nos dois = 1 linha so. Mesmos baldes e limites (1900..2100,
  --      fora = 'Sem data') da linha de mes; ordem: mes ('Sem data' por ultimo), data_pedido, numero, id. A linha 'Ajuste de rolo' do mes NAO tem pedidos.
  --      [R21, 20261231112000] A linha de pedido cujas colunas de valor MARCADAS (Recebido e/ou A receber) valem todas 0 (valor MOSTRADO) NAO sai (a soma do mes nao muda).
  --  (b) SEM mes: Recebido = recebido do item se a OC e 'recebido' senao 0; A receber = pedida se a OC e 'encomendado' senao 0 (a definicao da linha da variante);
  --      ordem: data_pedido (NULLS LAST), numero (NULLS LAST), id.
  --      [R21 ajuste 2, 20261231112000] A linha de pedido cujas colunas de valor MARCADAS valem todas 0 (valor MOSTRADO) NAO sai tambem aqui (a soma = a linha da variante nao muda).
  IF v_ped THEN
    v_nulos := (SELECT jsonb_object_agg(u.k, 'null'::jsonb) FROM unnest(v_campos) AS u(k));
    IF v_mes THEN
      SELECT coalesce(jsonb_object_agg(z.vid::text, z.arr), '{}'::jsonb) INTO v_pedidos
        FROM (
          WITH po AS (
            SELECT it.variante_tecido_id AS vid, o.id AS oc, o.status AS st, o.data_pedido AS dp, o.data_entrega AS de, nullif(btrim(o.numero_pedido), '') AS num,
                   sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                            ELSE coalesce(it.quantidade_pedida, 0) END) AS pv,
                   sum(CASE WHEN o.id = ANY (v_rolo_der) THEN 0::numeric
                            WHEN a.unidade_medida = 'kg'
                            THEN coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) * coalesce(a.rendimento, 0)
                            ELSE coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) END) AS rv,
                   -- [exportar tecido, Entrada da OC, 20261231260000] a Entrada DESTA OC (so quando alguma das 5 foi pedida); leva junto do pedido ate a linha: po -> (mov ->) lin -> acum -> v_pedidos
                   CASE WHEN v_tem_ent THEN jsonb_build_object(
                          'oc_entrada', nullif(btrim(o.entrada), ''),
                          'oc_entrada_colecao', public._modelo_colecao_rotulo(o.tenant_id, o.entrada_colecao_id, o.entrada_colecao),
                          'oc_entrada_subcolecao', nullif(btrim(o.entrada_subcolecao), ''),
                          'oc_entrada_mes', coalesce((SELECT me.mes::text FROM public.meses me WHERE me.tenant_id = o.tenant_id AND me.ordem = o.entrada_mes), v_meses_pt[o.entrada_mes]),
                          'oc_entrada_ano', nullif(btrim(o.entrada_ano), '')) END AS ent
              FROM public.ocs_tecido_itens it
              JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
              JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
              LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
             WHERE vt.artigo_id = ANY (v_ids) AND NOT coalesce(it.cancelado, false)
             GROUP BY it.variante_tecido_id, o.id, o.status, o.data_pedido, o.data_entrega, nullif(btrim(o.numero_pedido), '')
          ),
          mov AS (
            SELECT p.vid, p.oc, p.dp, p.num,
                   CASE WHEN p.dp BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN date_trunc('month', p.dp::timestamp)::date END AS b,
                   p.pv, 0::numeric AS rv, p.ent
              FROM po p
             WHERE p.st = 'encomendado'
            UNION ALL
            SELECT p.vid, p.oc, p.dp, p.num,
                   CASE WHEN p.de BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN date_trunc('month', p.de::timestamp)::date END,
                   0::numeric, p.rv, p.ent
              FROM po p
             WHERE p.st = 'recebido'
          ),
          lin AS (
            SELECT x.vid, x.oc, x.b, x.dp, x.num, sum(x.pv) AS pv, sum(x.rv) AS rv, x.ent
              FROM mov x
             GROUP BY x.vid, x.oc, x.b, x.dp, x.num, x.ent
          ),
          acum AS (
            SELECT l.vid, l.oc, l.b, l.dp, l.num, l.pv, l.rv, l.ent,
                   sum(l.rv) OVER w AS crv,
                   sum(l.pv) OVER w AS cpv
              FROM lin l
            WINDOW w AS (PARTITION BY l.vid ORDER BY l.b NULLS LAST, l.dp, l.num, l.oc ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
          )
          SELECT k.vid,
                 jsonb_agg(jsonb_build_object(
                   'mes', CASE WHEN k.b IS NULL THEN 'Sem data' ELSE v_meses_pt[extract(month FROM k.b)::int] END,
                   'ano', CASE WHEN k.b IS NULL THEN 'Sem data' ELSE to_char(k.b, 'YYYY') END,
                   'numero', coalesce(k.num, '(sem nº)'),
                   'ent', k.ent,
                   'recebido', trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)),
                   'a_receber', trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2))) ORDER BY k.b NULLS LAST, k.dp, k.num, k.oc) AS arr
            FROM acum k
           WHERE ('oc_recebido_m' = ANY (v_campos) AND trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)) <> 0)
              OR ('oc_a_receber_m' = ANY (v_campos) AND trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2)) <> 0)
           GROUP BY k.vid
        ) z;
    ELSE
      SELECT coalesce(jsonb_object_agg(z.vid::text, z.arr), '{}'::jsonb) INTO v_pedidos
        FROM (
          WITH po AS (
            SELECT it.variante_tecido_id AS vid, o.id AS oc, o.status AS st, o.data_pedido AS dp, nullif(btrim(o.numero_pedido), '') AS num,
                   sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                            ELSE coalesce(it.quantidade_pedida, 0) END) AS pv,
                   sum(CASE WHEN o.id = ANY (v_rolo_der) THEN 0::numeric
                            WHEN a.unidade_medida = 'kg'
                            THEN coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) * coalesce(a.rendimento, 0)
                            ELSE coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) END) AS rv,
                   -- [exportar tecido, Entrada da OC, 20261231260000] a Entrada DESTA OC (so quando alguma das 5 foi pedida); leva junto do pedido ate a linha: po -> (mov ->) lin -> acum -> v_pedidos
                   CASE WHEN v_tem_ent THEN jsonb_build_object(
                          'oc_entrada', nullif(btrim(o.entrada), ''),
                          'oc_entrada_colecao', public._modelo_colecao_rotulo(o.tenant_id, o.entrada_colecao_id, o.entrada_colecao),
                          'oc_entrada_subcolecao', nullif(btrim(o.entrada_subcolecao), ''),
                          'oc_entrada_mes', coalesce((SELECT me.mes::text FROM public.meses me WHERE me.tenant_id = o.tenant_id AND me.ordem = o.entrada_mes), v_meses_pt[o.entrada_mes]),
                          'oc_entrada_ano', nullif(btrim(o.entrada_ano), '')) END AS ent
              FROM public.ocs_tecido_itens it
              JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
              JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
              LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
             WHERE vt.artigo_id = ANY (v_ids) AND NOT coalesce(it.cancelado, false)
             GROUP BY it.variante_tecido_id, o.id, o.status, o.data_pedido, nullif(btrim(o.numero_pedido), '')
          ),
          lin AS (
            SELECT p.vid, p.oc, p.dp, p.num,
                   CASE WHEN p.st = 'encomendado' THEN p.pv ELSE 0::numeric END AS pv,
                   CASE WHEN p.st = 'recebido' THEN p.rv ELSE 0::numeric END AS rv, p.ent
              FROM po p
          ),
          acum AS (
            SELECT l.vid, l.oc, l.dp, l.num, l.pv, l.rv, l.ent,
                   sum(l.rv) OVER w AS crv,
                   sum(l.pv) OVER w AS cpv
              FROM lin l
            WINDOW w AS (PARTITION BY l.vid ORDER BY l.dp, l.num, l.oc ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
          )
          SELECT k.vid,
                 jsonb_agg(jsonb_build_object(
                   'numero', coalesce(k.num, '(sem nº)'),
                   'ent', k.ent,
                   'recebido', trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)),
                   'a_receber', trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2))) ORDER BY k.dp, k.num, k.oc) AS arr
            FROM acum k
           WHERE ('oc_recebido_m' = ANY (v_campos) AND trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)) <> 0)
              OR ('oc_a_receber_m' = ANY (v_campos) AND trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2)) <> 0)
           GROUP BY k.vid
        ) z;
    END IF;
  END IF;

  FOR r IN
    SELECT a.id, a.nome::text AS nome, a.unidade_medida::text AS unidade, a.composicao, a.rendimento, a.ncm, a.preco,
           a.preco_por_metro, a.largura_estimada,
           nullif(concat_ws(' - ', nullif(btrim(e.nome_fantasia::text), ''), nullif(btrim(rp.nome::text), '')), '') AS fornecedor,
           me.mes::text AS mes, an.ano::text AS ano,
           CASE WHEN v_tem_cats THEN
             (SELECT string_agg(DISTINCT ct.nome::text, ' | ' ORDER BY ct.nome::text)
                FROM public.artigo_categorias_tecido act
                JOIN public.categorias_tecido ct ON ct.id = act.categoria_tecido_id AND ct.tenant_id = a.tenant_id
               WHERE act.artigo_id = a.id) END AS categorias,
           CASE WHEN v_tem_subs THEN
             (SELECT string_agg(DISTINCT st.nome::text, ' | ' ORDER BY st.nome::text)
                FROM public.artigo_categorias_tecido act
                JOIN public.subcategorias_tecido st ON st.id = act.subcategoria_tecido_id AND st.tenant_id = a.tenant_id
               WHERE act.artigo_id = a.id) END AS subcategorias
      FROM unnest(v_ids) WITH ORDINALITY AS u(id, n)
      JOIN public.artigos a ON a.id = u.id AND a.tenant_id = _tenant
      LEFT JOIN public.empresas e ON e.id = a.empresa_id AND e.tenant_id = a.tenant_id
      LEFT JOIN public.representantes rp ON rp.id = a.representante_id AND rp.tenant_id = a.tenant_id
      LEFT JOIN public.meses me ON me.id = a.mes_id AND me.tenant_id = a.tenant_id
      LEFT JOIN public.anos an ON an.id = a.ano_id AND an.tenant_id = a.tenant_id
     ORDER BY u.n
  LOOP
    -- linha do PAI: os campos pedidos (cor_base/cor_apelido/codigo_variante so existem nas linhas de variante)
    v_pai := '{}'::jsonb;
    FOREACH c IN ARRAY v_campos LOOP
      v_val := CASE c
        WHEN 'nome' THEN to_jsonb(nullif(btrim(coalesce(r.nome, '')), ''))
        WHEN 'unidade' THEN to_jsonb(nullif(btrim(coalesce(r.unidade, '')), ''))
        WHEN 'composicao' THEN to_jsonb(nullif(btrim(coalesce(r.composicao, '')), ''))
        WHEN 'rendimento' THEN to_jsonb(public._integracao_num(r.rendimento, NULL)::numeric)
        WHEN 'ncm' THEN to_jsonb(nullif(btrim(coalesce(r.ncm, '')), ''))
        WHEN 'preco' THEN to_jsonb(public._integracao_num(r.preco, 2)::numeric)
        WHEN 'preco_por_metro' THEN to_jsonb(public._integracao_num(r.preco_por_metro, 2)::numeric)
        WHEN 'largura' THEN to_jsonb(public._integracao_num(r.largura_estimada, NULL)::numeric)
        WHEN 'fornecedor' THEN to_jsonb(r.fornecedor)
        WHEN 'mes' THEN to_jsonb(nullif(btrim(coalesce(r.mes, '')), ''))
        WHEN 'ano' THEN to_jsonb(nullif(btrim(coalesce(r.ano, '')), ''))
        WHEN 'categorias' THEN to_jsonb(nullif(btrim(coalesce(r.categorias, '')), ''))
        WHEN 'subcategoria_tecido' THEN to_jsonb(nullif(btrim(coalesce(r.subcategorias, '')), ''))
        WHEN 'tipo' THEN to_jsonb(coalesce(v_tipos ->> r.id::text, 'Sem uso nas fichas'))
        ELSE (CASE WHEN c = ANY (v_mov_chaves) THEN
                 -- [export-tecido-colunas] total do ARTIGO (soma das variantes; oc_qtd distinct; ultima entrega max). Sem OC/estoque = 0 (ultima entrega = null)
                 coalesce(v_mov -> r.id::text -> c, CASE WHEN c = 'oc_ultima_entrega' THEN 'null'::jsonb ELSE '0'::jsonb END)
               END)  -- cor_base / cor_apelido / codigo_variante: so nas linhas de variante (NULL)
      END;
      v_pai := v_pai || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
    END LOOP;
    -- [exportar tecido por mes] meta do modo por mes: _linha (artigo | variante | mes) e _tipo (o front agrupa/subtotaliza por Tipo mesmo com a coluna desmarcada)
    IF v_mes OR v_ped THEN
      v_pai := v_pai || jsonb_build_object('_linha', 'artigo', '_tipo', coalesce(v_tipos ->> r.id::text, 'Sem uso nas fichas'));
    END IF;
    -- [exportar tecido por mes, ajustes R21] MODO POR MES: o Mes/Ano do CADASTRO do tecido NAO sai na linha do artigo (nos 2 niveis) nem na da cor (v_fil herda de v_pai):
    -- as colunas Mes e Ano tinham 2 sentidos (cadastro na linha do artigo e da cor, mes do movimento nas linhas de baixo) e o usuario lia como mes repetido/duplicata.
    -- Agora o mes so existe nas linhas de mes. FORA do modo por mes (e no modo so por pedido) o cadastro continua.
    IF v_mes THEN
      v_pai := v_pai || jsonb_build_object('mes', 'null'::jsonb, 'ano', 'null'::jsonb);
    END IF;

    IF v_n1 THEN v_l1 := v_l1 || v_pai; END IF;
    IF v_n2 THEN
      v_l2 := v_l2 || v_pai;
      -- filhas: 1 linha por variante (cor base + apelido) do tecido, da loja
      FOR s IN
        SELECT co.nome::text AS cor_nome, ap.nome::text AS apelido_nome,
               CASE ap.tonalidade WHEN 'claro' THEN 'Claro' WHEN 'medio' THEN 'Médio' WHEN 'escuro' THEN 'Escuro' ELSE NULL END AS tonalidade,
               vt.codigo_variante::text AS codigo, vt.id AS vid
          FROM public.variantes_tecido vt
          LEFT JOIN public.cores co ON co.id = vt.cor_id AND co.tenant_id = _tenant
          LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id AND ap.tenant_id = _tenant
         WHERE vt.artigo_id = r.id AND vt.tenant_id = _tenant
         ORDER BY co.nome NULLS LAST, ap.nome NULLS LAST, vt.created_at, vt.id
      LOOP
        v_fil := v_pai;
        IF v_tem_cor THEN v_fil := v_fil || jsonb_build_object('cor_base', coalesce(to_jsonb(nullif(btrim(coalesce(s.cor_nome, '')), '')), 'null'::jsonb)); END IF;
        IF v_tem_apelido THEN v_fil := v_fil || jsonb_build_object('cor_apelido', coalesce(to_jsonb(nullif(btrim(coalesce(s.apelido_nome, '')), '')), 'null'::jsonb)); END IF;
        IF v_tem_tonalidade THEN v_fil := v_fil || jsonb_build_object('tonalidade', coalesce(to_jsonb(s.tonalidade), 'null'::jsonb)); END IF;
        IF v_tem_cod THEN v_fil := v_fil || jsonb_build_object('codigo_variante', coalesce(to_jsonb(nullif(btrim(coalesce(s.codigo, '')), '')), 'null'::jsonb)); END IF;
        IF v_tem_mov THEN
          -- [export-tecido-colunas] a filha comeca como copia do pai (total do artigo): sobrescreve cada nova com o da PROPRIA variante (sem OC/estoque = 0)
          FOREACH c IN ARRAY v_campos LOOP
            IF c = ANY (v_mov_chaves) THEN
              v_fil := v_fil || jsonb_build_object(c, coalesce(v_mov -> s.vid::text -> c, CASE WHEN c = 'oc_ultima_entrega' THEN 'null'::jsonb ELSE '0'::jsonb END));
            END IF;
          END LOOP;
        END IF;
        IF v_mes OR v_ped THEN v_fil := v_fil || jsonb_build_object('_linha', 'variante'); END IF;
        v_l2 := v_l2 || v_fil;
        IF v_ped AND NOT v_mes THEN
          -- [exportar tecido por pedido] SEM mes: uma linha por OC logo depois da variante (so oc_numero_pedido, Recebido e A receber tem valor; o resto = null).
          -- A SOMA das linhas = a linha da variante (arredondamento acumulado). D4: a linha da variante e liquida da separacao de rolo e inclui o item do rolo; as
          -- OCs sao a origem bruta (rolo derivado fora). Se nao fecham, a diferenca NAO e escondida: uma linha `Ajuste de rolo` depois das OCs (Recebido = diferenca;
          -- A receber so se tambem diferir) e a soma das linhas (com ela) = a linha da variante.
          v_soma_rec := 0;
          v_soma_pend := 0;
          FOR pz IN SELECT x.value FROM jsonb_array_elements(coalesce(v_pedidos -> s.vid::text, '[]'::jsonb)) WITH ORDINALITY AS x(value, ord) ORDER BY x.ord LOOP
            v_lp := v_nulos || jsonb_build_object('oc_numero_pedido', pz -> 'numero');
            -- [exportar tecido, Entrada da OC, 20261231260000] so as chaves de Entrada MARCADAS; o valor e o da OC desta linha (null se a OC nao tem Entrada ou se ausente)
            IF v_tem_ent THEN
              FOREACH c IN ARRAY v_ent_chaves LOOP
                IF c = ANY (v_campos) THEN v_lp := v_lp || jsonb_build_object(c, coalesce(pz -> 'ent' -> c, 'null'::jsonb)); END IF;
              END LOOP;
            END IF;
            IF 'oc_recebido_m' = ANY (v_campos) THEN v_lp := v_lp || jsonb_build_object('oc_recebido_m', pz -> 'recebido'); END IF;
            IF 'oc_a_receber_m' = ANY (v_campos) THEN v_lp := v_lp || jsonb_build_object('oc_a_receber_m', pz -> 'a_receber'); END IF;
            v_lp := v_lp || jsonb_build_object('_linha', 'pedido', '_tipo', v_pai -> '_tipo');
            v_l2 := v_l2 || v_lp;
            v_soma_rec := v_soma_rec + (pz ->> 'recebido')::numeric;
            v_soma_pend := v_soma_pend + (pz ->> 'a_receber')::numeric;
          END LOOP;
          v_aj := CASE WHEN 'oc_recebido_m' = ANY (v_campos) THEN coalesce((v_mov -> s.vid::text ->> 'oc_recebido_m')::numeric, 0) - v_soma_rec ELSE 0 END;
          v_aj_pend := CASE WHEN 'oc_a_receber_m' = ANY (v_campos) THEN coalesce((v_mov -> s.vid::text ->> 'oc_a_receber_m')::numeric, 0) - v_soma_pend ELSE 0 END;
          IF v_aj <> 0 OR v_aj_pend <> 0 THEN
            v_la := v_nulos || jsonb_build_object('oc_numero_pedido', 'Ajuste de rolo');
            IF 'oc_recebido_m' = ANY (v_campos) THEN v_la := v_la || jsonb_build_object('oc_recebido_m', trim_scale(v_aj)); END IF;
            IF 'oc_a_receber_m' = ANY (v_campos) THEN v_la := v_la || jsonb_build_object('oc_a_receber_m', trim_scale(v_aj_pend)); END IF;
            v_la := v_la || jsonb_build_object('_linha', 'pedido', '_tipo', v_pai -> '_tipo');
            v_l2 := v_l2 || v_la;
          END IF;
        END IF;
        IF v_mes THEN
          -- linhas de mes da variante, na ordem do mapa: so Mes, Ano, Recebido e A receber (se pedidos) tem valor; nome e as demais colunas = null
          v_soma_rec := 0;
          FOR m IN SELECT value FROM jsonb_array_elements(coalesce(v_meses -> s.vid::text, '[]'::jsonb)) LOOP
            v_lm := v_nulos || jsonb_build_object('mes', m -> 'mes', 'ano', m -> 'ano');
            IF 'oc_recebido_m' = ANY (v_campos) THEN v_lm := v_lm || jsonb_build_object('oc_recebido_m', m -> 'recebido'); END IF;
            IF 'oc_a_receber_m' = ANY (v_campos) THEN v_lm := v_lm || jsonb_build_object('oc_a_receber_m', m -> 'a_receber'); END IF;
            v_lm := v_lm || jsonb_build_object('_linha', 'mes', '_tipo', v_pai -> '_tipo');
            v_l2 := v_l2 || v_lm;
            IF v_ped THEN
              -- [exportar tecido por pedido] linhas de pedido DO MES (logo depois da linha dele): so as OCs que se movem naquele mes; a soma = a linha do mes
              FOR pz IN SELECT x.value FROM jsonb_array_elements(coalesce(v_pedidos -> s.vid::text, '[]'::jsonb)) WITH ORDINALITY AS x(value, ord)
                         WHERE x.value ->> 'mes' = m ->> 'mes' AND x.value ->> 'ano' = m ->> 'ano' ORDER BY x.ord LOOP
                v_lp := v_nulos || jsonb_build_object('oc_numero_pedido', pz -> 'numero');
                -- [exportar tecido, Entrada da OC, 20261231260000] so as chaves de Entrada MARCADAS; o valor e o da OC desta linha (null se a OC nao tem Entrada ou se ausente)
                IF v_tem_ent THEN
                  FOREACH c IN ARRAY v_ent_chaves LOOP
                    IF c = ANY (v_campos) THEN v_lp := v_lp || jsonb_build_object(c, coalesce(pz -> 'ent' -> c, 'null'::jsonb)); END IF;
                  END LOOP;
                END IF;
                IF 'oc_recebido_m' = ANY (v_campos) THEN v_lp := v_lp || jsonb_build_object('oc_recebido_m', pz -> 'recebido'); END IF;
                IF 'oc_a_receber_m' = ANY (v_campos) THEN v_lp := v_lp || jsonb_build_object('oc_a_receber_m', pz -> 'a_receber'); END IF;
                v_lp := v_lp || jsonb_build_object('_linha', 'pedido', '_tipo', v_pai -> '_tipo');
                v_l2 := v_l2 || v_lp;
              END LOOP;
            END IF;
            v_soma_rec := v_soma_rec + (m ->> 'recebido')::numeric;
          END LOOP;
          -- AJUSTE DE ROLO (D4): o Recebido da variante e liquido da separacao de rolo e inclui o item do rolo; os meses nao (o rolo derivado e transferencia
          -- interna). So fecham iguais quando, em todo rolo derivado, a quantidade do item do rolo = a baixa de separacao. Se nao fecham, a diferenca NAO e
          -- escondida: vira uma linha extra (mes = 'Ajuste de rolo', ano vazio, A receber 0) depois dos meses, e a soma das linhas de mes = Recebido da variante.
          IF 'oc_recebido_m' = ANY (v_campos) THEN
            v_aj := coalesce((v_mov -> s.vid::text ->> 'oc_recebido_m')::numeric, 0) - v_soma_rec;
            IF v_aj <> 0 THEN
              v_la := v_nulos || jsonb_build_object('mes', 'Ajuste de rolo', 'ano', '', 'oc_recebido_m', trim_scale(v_aj));
              IF 'oc_a_receber_m' = ANY (v_campos) THEN v_la := v_la || jsonb_build_object('oc_a_receber_m', 0); END IF;
              v_la := v_la || jsonb_build_object('_linha', 'mes', '_tipo', v_pai -> '_tipo');
              v_l2 := v_l2 || v_la;
            END IF;
          END IF;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  IF v_n1 THEN v_niv := v_niv || jsonb_build_object('1', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l1) AS x), '[]'::jsonb)); END IF;
  IF v_n2 THEN v_niv := v_niv || jsonb_build_object('2', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l2) AS x), '[]'::jsonb)); END IF;

  RETURN jsonb_build_object('colunas', to_jsonb(v_campos), 'total', v_total, 'niveis', v_niv);
END
$function$
;

CREATE OR REPLACE FUNCTION public._exportar_aviamentos_core(_tenant uuid, _categoria text, _material text, _campos text[], _niveis text[], _limite integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_catalogo constant text[] := ARRAY['nome', 'codigo', 'ncm', 'composicao', 'preco', 'categoria', 'subcategoria', 'material',
    'fornecedor', 'cor_base_cab', 'cor_apelido_cab', 'cor_base', 'cor_apelido', 'tonalidade', 'codigo_variante', 'preco_variante'];
  v_ruim text;
  v_campos text[];
  v_niveis text[];
  v_cat text := nullif(btrim(coalesce(_categoria, '')), '');
  v_mat text := nullif(btrim(coalesce(_material, '')), '');
  v_cat_id uuid;
  v_mat_id uuid;
  v_n1 boolean;
  v_n2 boolean;
  v_total integer;
  v_ids uuid[];
  v_tem_cor boolean;
  v_tem_apelido boolean;
  v_tem_tonalidade boolean;
  v_tem_cod boolean;
  v_tem_precov boolean;
  r record;
  s record;
  c text;
  v_val jsonb;
  v_pai jsonb;
  v_fil jsonb;
  v_l1 jsonb[] := '{}'::jsonb[];
  v_l2 jsonb[] := '{}'::jsonb[];
  v_niv jsonb := '{}'::jsonb;
BEGIN
  IF _tenant IS NULL THEN
    RAISE EXCEPTION 'exportar_sem_loja' USING ERRCODE = 'P0001';
  END IF;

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

  -- niveis: '1' | '2' (aviamento nao tem nivel 3)
  IF _niveis IS NULL OR cardinality(_niveis) = 0 THEN
    RAISE EXCEPTION 'exportar_niveis_vazio' USING ERRCODE = 'P0001';
  END IF;
  SELECT x INTO v_ruim FROM unnest(_niveis) AS u(x) WHERE x IS NULL OR x NOT IN ('1', '2') LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'exportar_nivel_invalido: %', coalesce(v_ruim, 'null') USING ERRCODE = 'P0001';
  END IF;
  v_niveis := ARRAY(SELECT DISTINCT u.x FROM unnest(_niveis) AS u(x) ORDER BY 1);
  v_n1 := '1' = ANY (v_niveis);
  v_n2 := '2' = ANY (v_niveis);

  IF _limite IS NOT NULL AND _limite < 1 THEN
    RAISE EXCEPTION 'exportar_limite_invalido' USING ERRCODE = 'P0001';
  END IF;

  -- filtro de CATEGORIA: id em texto; vazio/NULL = todas; nao-uuid ou de outra loja = exportar_filtro_invalido
  IF v_cat IS NOT NULL THEN
    IF v_cat !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'exportar_filtro_invalido' USING ERRCODE = 'P0001';
    END IF;
    v_cat_id := v_cat::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.categorias_aviamento ca WHERE ca.id = v_cat_id AND ca.tenant_id = _tenant) THEN
      RAISE EXCEPTION 'exportar_filtro_invalido' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- filtro de MATERIAL: idem
  IF v_mat IS NOT NULL THEN
    IF v_mat !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'exportar_filtro_invalido' USING ERRCODE = 'P0001';
    END IF;
    v_mat_id := v_mat::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.materiais_aviamento ma WHERE ma.id = v_mat_id AND ma.tenant_id = _tenant) THEN
      RAISE EXCEPTION 'exportar_filtro_invalido' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- RECORTE (E / AND): aviamentos da loja; cada filtro vazio = todos naquele eixo. ORDER BY codigo_nome, id.
  SELECT count(*) INTO v_total
    FROM public.aviamentos a
   WHERE a.tenant_id = _tenant
     AND (v_cat_id IS NULL OR a.categoria_aviamento_id = v_cat_id)
     AND (v_mat_id IS NULL OR a.material_aviamento_id = v_mat_id);

  v_ids := ARRAY(
    SELECT a.id
      FROM public.aviamentos a
     WHERE a.tenant_id = _tenant
       AND (v_cat_id IS NULL OR a.categoria_aviamento_id = v_cat_id)
       AND (v_mat_id IS NULL OR a.material_aviamento_id = v_mat_id)
     ORDER BY a.codigo_nome, a.id
     LIMIT _limite);

  v_tem_cor := 'cor_base' = ANY (v_campos);
  v_tem_apelido := 'cor_apelido' = ANY (v_campos);
  v_tem_tonalidade := 'tonalidade' = ANY (v_campos);
  v_tem_cod := 'codigo_variante' = ANY (v_campos);
  v_tem_precov := 'preco_variante' = ANY (v_campos);

  FOR r IN
    SELECT a.id, a.codigo_nome::text AS nome, a.codigo::text AS codigo, a.ncm, a.composicao, a.preco,
           ca.nome::text AS categoria, sa.nome::text AS subcategoria, ma.nome::text AS material,
           nullif(concat_ws(' - ', nullif(btrim(e.nome_fantasia::text), ''), nullif(btrim(rp.nome::text), '')), '') AS fornecedor,
           cc.nome::text AS cor_cab, ac.nome::text AS apelido_cab
      FROM unnest(v_ids) WITH ORDINALITY AS u(id, n)
      JOIN public.aviamentos a ON a.id = u.id AND a.tenant_id = _tenant
      LEFT JOIN public.categorias_aviamento ca ON ca.id = a.categoria_aviamento_id AND ca.tenant_id = a.tenant_id
      LEFT JOIN public.subcategorias_aviamento sa ON sa.id = a.subcategoria_aviamento_id AND sa.tenant_id = a.tenant_id
      LEFT JOIN public.materiais_aviamento ma ON ma.id = a.material_aviamento_id AND ma.tenant_id = a.tenant_id
      LEFT JOIN public.empresas e ON e.id = a.empresa_id AND e.tenant_id = a.tenant_id
      LEFT JOIN public.representantes rp ON rp.id = a.representante_id AND rp.tenant_id = a.tenant_id
      LEFT JOIN public.cores cc ON cc.id = a.cor_id AND cc.tenant_id = a.tenant_id
      LEFT JOIN public.cores_apelido ac ON ac.id = a.cor_apelido_id AND ac.tenant_id = a.tenant_id
     ORDER BY u.n
  LOOP
    -- linha do PAI: os campos pedidos (cor_base/cor_apelido/codigo_variante/preco_variante so existem nas linhas de variante)
    v_pai := '{}'::jsonb;
    FOREACH c IN ARRAY v_campos LOOP
      v_val := CASE c
        WHEN 'nome' THEN to_jsonb(nullif(btrim(coalesce(r.nome, '')), ''))
        WHEN 'codigo' THEN to_jsonb(nullif(btrim(coalesce(r.codigo, '')), ''))
        WHEN 'ncm' THEN to_jsonb(nullif(btrim(coalesce(r.ncm, '')), ''))
        WHEN 'composicao' THEN to_jsonb(nullif(btrim(coalesce(r.composicao, '')), ''))
        WHEN 'preco' THEN to_jsonb(public._integracao_num(r.preco, 2)::numeric)
        WHEN 'categoria' THEN to_jsonb(nullif(btrim(coalesce(r.categoria, '')), ''))
        WHEN 'subcategoria' THEN to_jsonb(nullif(btrim(coalesce(r.subcategoria, '')), ''))
        WHEN 'material' THEN to_jsonb(nullif(btrim(coalesce(r.material, '')), ''))
        WHEN 'fornecedor' THEN to_jsonb(r.fornecedor)
        WHEN 'cor_base_cab' THEN to_jsonb(nullif(btrim(coalesce(r.cor_cab, '')), ''))
        WHEN 'cor_apelido_cab' THEN to_jsonb(nullif(btrim(coalesce(r.apelido_cab, '')), ''))
        ELSE NULL  -- cor_base / cor_apelido / codigo_variante / preco_variante: so nas linhas de variante
      END;
      v_pai := v_pai || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
    END LOOP;

    IF v_n1 THEN v_l1 := v_l1 || v_pai; END IF;
    IF v_n2 THEN
      v_l2 := v_l2 || v_pai;
      -- filhas: 1 linha por variante (cor base + apelido) do aviamento, da loja
      FOR s IN
        SELECT co.nome::text AS cor_nome, ap.nome::text AS apelido_nome,
               CASE ap.tonalidade WHEN 'claro' THEN 'Claro' WHEN 'medio' THEN 'Médio' WHEN 'escuro' THEN 'Escuro' ELSE NULL END AS tonalidade,
               va.codigo_variante::text AS codigo, va.preco AS preco
          FROM public.variantes_aviamento va
          LEFT JOIN public.cores co ON co.id = va.cor_id AND co.tenant_id = _tenant
          LEFT JOIN public.cores_apelido ap ON ap.id = va.cor_apelido_id AND ap.tenant_id = _tenant
         WHERE va.aviamento_id = r.id AND va.tenant_id = _tenant
         ORDER BY co.nome NULLS LAST, ap.nome NULLS LAST, va.created_at, va.id
      LOOP
        v_fil := v_pai;
        IF v_tem_cor THEN v_fil := v_fil || jsonb_build_object('cor_base', coalesce(to_jsonb(nullif(btrim(coalesce(s.cor_nome, '')), '')), 'null'::jsonb)); END IF;
        IF v_tem_apelido THEN v_fil := v_fil || jsonb_build_object('cor_apelido', coalesce(to_jsonb(nullif(btrim(coalesce(s.apelido_nome, '')), '')), 'null'::jsonb)); END IF;
        IF v_tem_tonalidade THEN v_fil := v_fil || jsonb_build_object('tonalidade', coalesce(to_jsonb(s.tonalidade), 'null'::jsonb)); END IF;
        IF v_tem_cod THEN v_fil := v_fil || jsonb_build_object('codigo_variante', coalesce(to_jsonb(nullif(btrim(coalesce(s.codigo, '')), '')), 'null'::jsonb)); END IF;
        IF v_tem_precov THEN v_fil := v_fil || jsonb_build_object('preco_variante', coalesce(to_jsonb(public._integracao_num(s.preco, 2)::numeric), 'null'::jsonb)); END IF;
        v_l2 := v_l2 || v_fil;
      END LOOP;
    END IF;
  END LOOP;

  IF v_n1 THEN v_niv := v_niv || jsonb_build_object('1', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l1) AS x), '[]'::jsonb)); END IF;
  IF v_n2 THEN v_niv := v_niv || jsonb_build_object('2', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l2) AS x), '[]'::jsonb)); END IF;

  RETURN jsonb_build_object('colunas', to_jsonb(v_campos), 'total', v_total, 'niveis', v_niv);
END
$function$
;

CREATE OR REPLACE FUNCTION public._relatorio_catalogo()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'dimensoes', $dims$
    [
      {"key":"grupo","rotulo":"Grupo","tipo":"produto","card":1},
      {"key":"categoria","rotulo":"Categoria","tipo":"produto","card":1},
      {"key":"subcategoria1","rotulo":"Subcategoria 1","tipo":"produto","card":1},
      {"key":"subcategoria2","rotulo":"Subcategoria 2","tipo":"produto","card":1},
      {"key":"linha","rotulo":"Linha","tipo":"produto","card":1},
      {"key":"colecao","rotulo":"Coleção","tipo":"produto","card":1},
      {"key":"subcolecao","rotulo":"Subcoleção","tipo":"produto","card":1},
      {"key":"semana","rotulo":"Lançamento","tipo":"tempo","card":1},
      {"key":"mes","rotulo":"Mês","tipo":"tempo","card":1},
      {"key":"ano","rotulo":"Ano","tipo":"tempo","card":1},
      {"key":"estilista","rotulo":"Estilista","tipo":"processo","card":1},
      {"key":"modelista","rotulo":"Modelista","tipo":"processo","card":1},
      {"key":"origem","rotulo":"Origem","tipo":"produto","card":1},
      {"key":"etapa_kanban","rotulo":"Etapa (Desenvolvimento)","tipo":"processo","card":1},
      {"key":"etapa_planejamento","rotulo":"Etapa (Planejamento)","tipo":"processo","card":1},
      {"key":"lancado","rotulo":"Lançado","tipo":"processo","card":1},
      {"key":"mes_lancamento","rotulo":"Mês de lançamento","tipo":"tempo","card":1},
      {"key":"tamanho_tipo","rotulo":"Tamanho em","tipo":"produto","card":1},
      {"key":"versao","rotulo":"Versão","tipo":"produto","card":1},
      {"key":"tecido_principal","rotulo":"Tecido principal","tipo":"material","card":1},
      {"key":"tecido_qualquer","rotulo":"Tecido/Forro/Entretela","tipo":"material","card":2},
      {"key":"categoria_tecido","rotulo":"Categoria do tecido","tipo":"material","card":1},
      {"key":"subcategoria_tecido","rotulo":"Subcategoria do tecido","tipo":"material","card":1},
      {"key":"fornecedor_tecido","rotulo":"Fornecedor do tecido","tipo":"material","card":1},
      {"key":"aviamento","rotulo":"Aviamento","tipo":"material","card":2},
      {"key":"categoria_aviamento","rotulo":"Categoria do aviamento","tipo":"material","card":2},
      {"key":"material_aviamento","rotulo":"Material do aviamento","tipo":"material","card":2},
      {"key":"cor_aviamento","rotulo":"Cor do aviamento","tipo":"cor","card":2},
      {"key":"insumo","rotulo":"Insumo","tipo":"material","card":2},
      {"key":"tipo_insumo","rotulo":"Tipo de insumo","tipo":"material","card":2},
      {"key":"cor","rotulo":"Cor do produto","tipo":"cor","card":2},
      {"key":"cor_base","rotulo":"Cor base","tipo":"cor","card":2},
      {"key":"cor_apelido","rotulo":"Cor apelido","tipo":"cor","card":2},
      {"key":"tonalidade","rotulo":"Tonalidade","tipo":"cor","card":2},
      {"key":"loja_direcionamento","rotulo":"Loja (direcionamento)","tipo":"processo","card":2}
    ]
    $dims$::jsonb,
    'medidas', $meds$
    [
      {"key":"n_produtos","rotulo":"Nº de produtos","gate":"nenhum"},
      {"key":"n_familias","rotulo":"Nº de produtos (famílias)","gate":"nenhum"},
      {"key":"pecas_planejadas","rotulo":"Peças planejadas","gate":"nenhum"},
      {"key":"pecas_reais","rotulo":"Peças reais (CQ liberado)","gate":"nenhum"},
      {"key":"pecas_direcionadas","rotulo":"Peças direcionadas","gate":"nenhum"},
      {"key":"n_cores_medio","rotulo":"Cores por produto (média)","gate":"nenhum"},
      {"key":"n_versoes_medio","rotulo":"Versões por família (média)","gate":"nenhum"},
      {"key":"consumo_tecido_previsto_m","rotulo":"Consumo previsto de tecido (m)","gate":"nenhum"},
      {"key":"custo_previsto_medio","rotulo":"Custo previsto (média)","gate":"custo"},
      {"key":"custo_real_medio","rotulo":"Custo real (média)","gate":"custo"},
      {"key":"custo_previsto_total","rotulo":"Custo previsto (total)","gate":"custo"},
      {"key":"custo_real_total","rotulo":"Custo real (total)","gate":"custo"},
      {"key":"desvio_custo","rotulo":"Desvio real − previsto","gate":"custo"},
      {"key":"custo_tecido_medio","rotulo":"Custo de tecido (média)","gate":"custo"},
      {"key":"custo_aviamento_medio","rotulo":"Custo de aviamento (média)","gate":"custo"},
      {"key":"custo_mo_medio","rotulo":"Custo de mão de obra (média)","gate":"custo"},
      {"key":"preco_varejo_medio","rotulo":"Preço de venda (média)","gate":"preco_varejo"},
      {"key":"preco_atacado_medio","rotulo":"Preço de atacado (média)","gate":"preco_atacado"},
      {"key":"preco_sobre_custo","rotulo":"Preço ÷ custo","gate":"preco_ambos"},
      {"key":"leadtime_planejamento_dias","rotulo":"Dias em Planejamento (média)","gate":"nenhum"},
      {"key":"leadtime_kanban_dias","rotulo":"Dias em Desenvolvimento (média)","gate":"nenhum"},
      {"key":"leadtime_cad_corte_dias","rotulo":"Dias em CAD/Corte (média)","gate":"nenhum"},
      {"key":"leadtime_servicos_dias","rotulo":"Dias em Serviços (média)","gate":"nenhum"},
      {"key":"leadtime_cq_dias","rotulo":"Dias em CQ (média)","gate":"nenhum"},
      {"key":"leadtime_direcionamento_dias","rotulo":"Dias em Direcionamento (média)","gate":"nenhum"},
      {"key":"leadtime_lancamento_dias","rotulo":"Dias em Lançamento (média)","gate":"nenhum"},
      {"key":"leadtime_compra_dias","rotulo":"Dias em Compra (média)","gate":"nenhum"},
      {"key":"leadtime_total_dias","rotulo":"Lead time total (média)","gate":"nenhum"},
      {"key":"pct_reprovados","rotulo":"% reprovados","gate":"nenhum"},
      {"key":"pct_lancados","rotulo":"% lançados","gate":"nenhum"}
    ]
    $meds$::jsonb,
    'filtros', $fils$["periodo","colecoes","subcolecoes","origens","linhas","grupos","categorias","estilistas","etapas","tonalidades","lancado","incluir_reprovados","versoes"]$fils$::jsonb
  );
$function$
;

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
      $$SELECT x.v AS k, CASE x.v WHEN 'lacrado' THEN 'Lacrado' WHEN 'em_planejamento' THEN 'Em planejamento' WHEN 'planejado' THEN 'Em desenvolvimento' WHEN 'aprovado' THEN 'Aprovado' WHEN 'reprovado' THEN 'Reprovado' ELSE initcap(replace(x.v, '_', ' ')) END AS r, NULL::numeric AS pd FROM (SELECT CASE WHEN m.lacrado IS TRUE AND public._modelo_eh_reprovado(m.status_desenvolvimento, m.status_planejamento) THEN 'reprovado' WHEN m.lacrado IS TRUE THEN 'lacrado' ELSE nullif(btrim(coalesce(m.status_planejamento, '')), '') END AS v) x$$,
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
    WHEN 'tonalidade' THEN ARRAY[
      $$SELECT ca.tonalidade::text AS k, CASE ca.tonalidade WHEN 'claro' THEN 'Claro' WHEN 'medio' THEN 'Médio' WHEN 'escuro' THEN 'Escuro' END AS r, NULL::numeric AS pd FROM (
          SELECT vt.cor_id, vt.cor_apelido_id FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mv.variante_tecido_id AND vt.tenant_id = $1 WHERE coalesce(m.origem, 'interno') NOT IN ('revenda', 'importado') AND mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_acabados pa JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id AND pv.tenant_id = $1 WHERE m.origem = 'revenda' AND pa.modelo_id = m.id AND pa.tenant_id = $1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_importados pi JOIN public.produto_importado_variantes pv ON pv.produto_importado_id = pi.id AND pv.tenant_id = $1 WHERE m.origem = 'importado' AND pi.modelo_id = m.id AND pi.tenant_id = $1
        ) s LEFT JOIN public.cores_apelido ca ON ca.id = s.cor_apelido_id AND ca.tenant_id = $1$$,
      $$— (sem tonalidade)$$]
    WHEN 'loja_direcionamento' THEN ARRAY[
      $$SELECT l.nome::text AS k, l.nome::text AS r, sum((SELECT coalesce(sum(CASE WHEN e.value ~ '^-?[0-9]+(\.[0-9]+)?$' THEN e.value::numeric END), 0) FROM jsonb_each_text(CASE WHEN jsonb_typeof(dl.grades) = 'object' THEN dl.grades ELSE '{}'::jsonb END) e))::numeric AS pd FROM public.cad c JOIN public.direcionamento_lojas dl ON dl.cad_id = c.id AND dl.tenant_id = $1 JOIN public.lojas_direcionamento l ON l.id = dl.loja_id AND l.tenant_id = $1 WHERE c.modelo_id = m.id AND c.tenant_id = $1 GROUP BY l.nome$$,
      $$— (sem direcionamento)$$]
    ELSE NULL
  END;
$function$
;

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
    IF jsonb_typeof(v_p -> 'base') <> 'string' OR (v_p ->> 'base') NOT IN ('mes_ano_card', 'data_lancamento', 'created_at') THEN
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
$function$
;

CREATE OR REPLACE FUNCTION public._relatorio_opcoes_core(_tenant uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- NOTA: colecoes/subcolecoes vem de opcoes_colecao_modelos(), que le a loja ATIVA da sessao; o unico chamador e o wrapper,
  -- que passa exatamente essa loja. As demais listas usam _tenant.
  SELECT jsonb_build_object(
    'colecoes', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', e.v, 'nome', e.v) ORDER BY lower(e.v), e.v)
        FROM jsonb_array_elements_text(public.opcoes_colecao_modelos() -> 'colecoes') e(v)), '[]'::jsonb),
    'subcolecoes', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', e.v, 'nome', e.v) ORDER BY lower(e.v), e.v)
        FROM jsonb_array_elements_text(public.opcoes_colecao_modelos() -> 'subcolecoes') e(v)), '[]'::jsonb),
    'linhas', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome) ORDER BY lower(x.nome), x.id)
        FROM public.linhas x WHERE x.tenant_id = _tenant), '[]'::jsonb),
    'grupos', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome) ORDER BY lower(x.nome), x.id)
        FROM public.grupos_produto x WHERE x.tenant_id = _tenant), '[]'::jsonb),
    'categorias', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome) ORDER BY lower(x.nome), x.id)
        FROM public.categorias_produto x WHERE x.tenant_id = _tenant), '[]'::jsonb),
    'estilistas', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome) ORDER BY lower(x.nome), x.id)
        FROM public.colaboradores x WHERE x.tenant_id = _tenant AND x.tipo = 'estilista'), '[]'::jsonb),
    'etapas', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', s.key, 'nome', s.lbl) ORDER BY s.ord, s.key)
        FROM public._kanban_status_rows(_tenant) s), '[]'::jsonb),
    'origens', jsonb_build_array(
      jsonb_build_object('id', 'interno',   'nome', 'Interno'),
      jsonb_build_object('id', 'revenda',   'nome', 'Revenda'),
      jsonb_build_object('id', 'importado', 'nome', 'Importado')),
    'tonalidades', jsonb_build_array(
      jsonb_build_object('id', 'claro',   'nome', 'Claro'),
      jsonb_build_object('id', 'medio',   'nome', 'Médio'),
      jsonb_build_object('id', 'escuro',  'nome', 'Escuro'),
      jsonb_build_object('id', '__sem__', 'nome', 'Sem tonalidade')));
$function$
;

REVOKE EXECUTE ON FUNCTION public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public._exportar_tecidos_core(uuid,text,text[],text[],integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_tecidos_core(uuid,text,text[],text[],integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public._exportar_aviamentos_core(uuid,text,text,text[],text[],integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_aviamentos_core(uuid,text,text,text[],text[],integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public._relatorio_catalogo() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._relatorio_catalogo() TO service_role;
REVOKE EXECUTE ON FUNCTION public._relatorio_dim_sql(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._relatorio_dim_sql(text) TO service_role;
REVOKE EXECUTE ON FUNCTION public._relatorio_executar_core(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._relatorio_executar_core(uuid,jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public._relatorio_opcoes_core(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._relatorio_opcoes_core(uuid) TO service_role;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', 'ae3ee37205dd6dd3d90b5aefc02a3bf0', '9caa8824a911f9338294659677a41cdc'),
      ('public._exportar_tecidos_core(uuid,text,text[],text[],integer)', '0d5b68e68c586590ec1500196d2117f4', 'f59fbb1d419bae4def9f0d552e876a4c'),
      ('public._exportar_aviamentos_core(uuid,text,text,text[],text[],integer)', 'ca2f5e243bb24e59fa26d48965ffeadd', '70e67028f39cde6b61ffab677a3d1e1f'),
      ('public._relatorio_catalogo()', '453618c4253122b92f87182855a1ff08', 'd930a9c196c7c3fe840f0ea041ca7df2'),
      ('public._relatorio_dim_sql(text)', 'e9b91b8f360ac4cd5db72ee61e5492b1', '41d8c61cc9006b9d5aedf1f3bf5f7b62'),
      ('public._relatorio_executar_core(uuid,jsonb)', 'c31080768fa7f82a11190041fc517acf', '3b3efd8ec76484c4d1453e3f69ed528b'),
      ('public._relatorio_opcoes_core(uuid)', '26d50ea4dfac4e91091f9b99b81dbdb3', 'ff27684372a89a58775ef840a95ef34f')
    ) AS x(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v <> r.depois THEN
      RAISE EXCEPTION 'ton_exp830_pos: % md5 inesperado (%)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', r.sig, 'EXECUTE')
       OR has_function_privilege('authenticated', r.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'ton_exp830_pos: ACL incorreta em %', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
