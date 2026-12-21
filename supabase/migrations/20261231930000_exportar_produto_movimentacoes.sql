-- Deploy D Item 4 (E3): Exportar dados › Produto — nivel "4" (Movimentacoes do card por etapa) + colunas de resumo no nivel 1 (SKU).
--   `public._exportar_produtos_core`: mesma assinatura (7 args, wrapper `public.exportar_produtos` intocado):
--     - aceita nivel `'4'` (1 linha plana por passagem em `modelo_kanban_historico`, sem pai/variante/servico/grade; pronta para Tabela Dinamica);
--     - +2 colunas no nivel 1 (SKU): `tempo_total_etapas_dias` (soma das passagens em dias corridos, contando etapa aberta ate `now()`, NULL sem passagens)
--       e `qtd_movimentacoes` (contagem total de passagens em `modelo_kanban_historico`, 0 sem passagens);
--     - +7 colunas no nivel 4 (Movimentacoes): `mov_etapa` (rotulo do board da loja via `_kanban_status_rows`), `mov_entrou_em` (`DD/MM/YYYY HH24:MI` no fuso da loja),
--       `mov_saiu_em` (`DD/MM/YYYY HH24:MI` no fuso da loja ou NULL quando aberta), `mov_dias` (numerico 2 casas, dias corridos, >= 0),
--       `mov_quem_moveu` (autor do evento gemeo em `audit_log` + fallback `profiles.full_name`, senao Automático/Configuração/Restauração pela origem ou NULL),
--       `mov_tipo` (Manual/Automático/Configuração/Restauração) e `mov_em_aberto` (Sim/Não).
--     - Pre-carga em lote por `v_ids` (CTE unica em `modelo_kanban_historico` + `audit_log`, zero O(N^2), isolamento `tenant_id = _tenant`).
-- ============================== TRAVA / HORARIO ==============================
-- SO CATALOGO (CREATE OR REPLACE FUNCTION + REVOKE/GRANT): zero trava de tabela de negocio, qualquer hora.
-- Requer `20261231850000_data_lancamento_real_exportar_relatorio.sql` aplicada antes. Idempotente.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)
--     ANTES (pos-850000): eece1ea5b84634b667fde1db46251379
--     DEPOIS (930000):    c5b32435187427cea1953014b563891e
-- ===================================================================================
-- Volta (LIFO): SITE -> `supabase/rollback/20261231930000_exportar_produto_movimentacoes_down.sql` (antes da `850000_down`).
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: exatamente o corpo ANTES (pos-850000) ou ja no DEPOIS (idempotente) + dependencias presentes
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
  p regprocedure := to_regprocedure('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)');
BEGIN
  IF p IS NULL THEN
    RAISE EXCEPTION 'exportar_mov930_dep: _exportar_produtos_core ausente' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(p));
  IF v NOT IN ('eece1ea5b84634b667fde1db46251379', 'c5b32435187427cea1953014b563891e') THEN
    RAISE EXCEPTION 'exportar_mov930_dep: _exportar_produtos_core com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._kanban_status_rows(uuid)') IS NULL THEN
    RAISE EXCEPTION 'exportar_mov930_dep: public._kanban_status_rows(uuid) ausente' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) ATUALIZA public._exportar_produtos_core (7 args — mesma assinatura; wrapper exportar_produtos intocado)
-- ======================================================================================================================================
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
    'status_planejamento', 'lacrado', 'molde',
    -- movimentacoes do kanban: resumo no nivel 1 (SKU) + 1 linha por passagem no nivel 4 (Movimentacoes)
    'tempo_total_etapas_dias', 'qtd_movimentacoes',
    'mov_etapa', 'mov_entrou_em', 'mov_saiu_em', 'mov_dias', 'mov_quem_moveu', 'mov_tipo', 'mov_em_aberto'];
  v_ruim text;
  v_campos text[];
  v_niveis text[];
  v_col text := nullif(btrim(coalesce(_colecao, '')), '');
  v_sub text := nullif(_subcolecao, '');
  v_n1 boolean;
  v_n2 boolean;
  v_n3 boolean;
  v_n4 boolean;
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
  v_l4 jsonb[] := '{}'::jsonb[];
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
  -- movimentacoes do kanban (nivel 4 + resumo no nivel 1)
  v_precisa_mov_resumo boolean;
  v_precisa_mov_quem boolean;
  v_tz text := 'America/Sao_Paulo';
  v_agora timestamptz := now();
  v_kanban_lbl jsonb := '{}'::jsonb;
  v_mov_resumo jsonb := '{}'::jsonb;
  v_mov_linhas jsonb := '{}'::jsonb;
  v_mr jsonb;
  v_ml jsonb;
  v_mrow jsonb;
  v_mov_sku jsonb;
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

  -- niveis: '1' | '2' | '3' | '4'
  IF _niveis IS NULL OR cardinality(_niveis) = 0 THEN
    RAISE EXCEPTION 'exportar_niveis_vazio' USING ERRCODE = 'P0001';
  END IF;
  SELECT x INTO v_ruim FROM unnest(_niveis) AS u(x) WHERE x IS NULL OR x NOT IN ('1', '2', '3', '4') LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'exportar_nivel_invalido: %', coalesce(v_ruim, 'null') USING ERRCODE = 'P0001';
  END IF;
  v_niveis := ARRAY(SELECT DISTINCT u.x FROM unnest(_niveis) AS u(x) ORDER BY 1);
  v_n1 := '1' = ANY (v_niveis);
  v_n2 := '2' = ANY (v_niveis);
  v_n3 := '3' = ANY (v_niveis);
  v_n4 := '4' = ANY (v_niveis);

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

  -- MOVIMENTACOES DO KANBAN (nivel 4 + resumo no nivel 1): pre-carga em lote por v_ids (zero O(N^2)).
  -- Cada passagem recebe saiu_at = proxima entrada do mesmo modelo (LEAD ordenado por entrou_at, id); etapa aberta usa v_agora.
  v_precisa_mov_resumo := v_n1 AND (v_campos && ARRAY['tempo_total_etapas_dias', 'qtd_movimentacoes']::text[]);
  v_precisa_mov_quem := v_n4 AND ('mov_quem_moveu' = ANY (v_campos));

  IF v_precisa_mov_resumo AND cardinality(v_ids) > 0 THEN
    WITH passagens AS (
      SELECT h.id,
             h.modelo_id,
             h.entrou_at,
             lead(h.entrou_at) OVER (PARTITION BY h.modelo_id ORDER BY h.entrou_at, h.id) AS saiu_at
        FROM public.modelo_kanban_historico h
       WHERE h.tenant_id = _tenant
         AND h.modelo_id = ANY (v_ids)
    ),
    calculadas AS (
      SELECT p.modelo_id,
             GREATEST(0::numeric, round((extract(epoch FROM (coalesce(p.saiu_at, v_agora) - p.entrou_at)) / 86400.0)::numeric, 2)) AS dias
        FROM passagens p
    )
    SELECT coalesce(jsonb_object_agg(x.modelo_id::text, jsonb_build_object(
             'qtd', x.qtd,
             'total_dias', x.total_dias
           )), '{}'::jsonb)
      INTO v_mov_resumo
      FROM (
        SELECT c.modelo_id,
               count(*)::integer AS qtd,
               round(sum(c.dias), 2) AS total_dias
          FROM calculadas c
         GROUP BY c.modelo_id
      ) x;
  END IF;

  IF v_n4 AND cardinality(v_ids) > 0 THEN
    SELECT coalesce(nullif(btrim(tc.timezone), ''), 'America/Sao_Paulo')
      INTO v_tz
      FROM public.tenant_config tc
     WHERE tc.tenant_id = _tenant;
    v_tz := coalesce(v_tz, 'America/Sao_Paulo');

    SELECT coalesce(jsonb_object_agg(k.key, k.lbl), '{}'::jsonb)
      INTO v_kanban_lbl
      FROM (
        SELECT DISTINCT ON (kr.key) kr.key, kr.lbl
          FROM public._kanban_status_rows(_tenant) kr
         ORDER BY kr.key, kr.ord
      ) k;

    WITH passagens AS (
      SELECT h.id,
             h.modelo_id,
             h.status,
             h.origem,
             h.entrou_at,
             lead(h.entrou_at) OVER (PARTITION BY h.modelo_id ORDER BY h.entrou_at, h.id) AS saiu_at
        FROM public.modelo_kanban_historico h
       WHERE h.tenant_id = _tenant
         AND h.modelo_id = ANY (v_ids)
    ),
    autores AS (
      SELECT DISTINCT ON (a.registro_id, a.created_at)
             a.registro_id AS modelo_id,
             a.created_at AS entrou_at,
             coalesce(
               nullif(btrim(coalesce(a.user_nome, '')), ''),
               nullif(btrim(coalesce(pr.full_name, '')), '')
             ) AS quem
        FROM public.audit_log a
        LEFT JOIN public.profiles pr ON pr.id = a.user_id
       WHERE v_precisa_mov_quem
         AND a.tenant_id = _tenant
         AND a.tabela = 'modelos'
         AND a.registro_id = ANY (v_ids)
         AND a.dados ? 'status_desenvolvimento'
       ORDER BY a.registro_id, a.created_at, a.id
    ),
    calculadas AS (
      SELECT p.id,
             p.modelo_id,
             p.status,
             p.origem,
             p.entrou_at,
             p.saiu_at,
             GREATEST(0::numeric, round((extract(epoch FROM (coalesce(p.saiu_at, v_agora) - p.entrou_at)) / 86400.0)::numeric, 2)) AS dias,
             au.quem AS autor_audit
        FROM passagens p
        LEFT JOIN autores au ON au.modelo_id = p.modelo_id AND au.entrou_at = p.entrou_at
    )
    SELECT coalesce(jsonb_object_agg(x.modelo_id::text, x.arr) FILTER (WHERE x.arr IS NOT NULL), '{}'::jsonb)
      INTO v_mov_linhas
      FROM (
        SELECT c.modelo_id,
               jsonb_agg(jsonb_build_object(
                 'etapa', CASE WHEN nullif(btrim(coalesce(c.status, '')), '') IS NULL THEN NULL
                               ELSE coalesce(v_kanban_lbl ->> btrim(c.status), initcap(replace(btrim(c.status), '_', ' '))) END,
                 'entrou_em', to_char(c.entrou_at AT TIME ZONE v_tz, 'DD/MM/YYYY HH24:MI'),
                 'saiu_em', CASE WHEN c.saiu_at IS NULL THEN NULL ELSE to_char(c.saiu_at AT TIME ZONE v_tz, 'DD/MM/YYYY HH24:MI') END,
                 'dias', c.dias,
                 'quem_moveu', coalesce(
                   c.autor_audit,
                   CASE c.origem
                     WHEN 'auto' THEN 'Automático'
                     WHEN 'config' THEN 'Configuração'
                     WHEN 'restauracao' THEN 'Restauração'
                     ELSE NULL
                   END
                 ),
                 'tipo', CASE c.origem
                   WHEN 'manual' THEN 'Manual'
                   WHEN 'auto' THEN 'Automático'
                   WHEN 'config' THEN 'Configuração'
                   WHEN 'restauracao' THEN 'Restauração'
                   ELSE initcap(replace(coalesce(c.origem, ''), '_', ' '))
                 END,
                 'em_aberto', CASE WHEN c.saiu_at IS NULL THEN 'Sim' ELSE 'Não' END
               ) ORDER BY c.entrou_at, c.id) AS arr
          FROM calculadas c
         GROUP BY c.modelo_id
      ) x;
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
    v_mr := v_mov_resumo -> (r.mo).id::text;
    v_ml := v_mov_linhas -> (r.mo).id::text;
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
        -- colunas de movimentacoes: resumo so no nivel 1 (v_mov_sku) e detalhe so no nivel 4 (v_l4)
        WHEN 'tempo_total_etapas_dias' THEN NULL
        WHEN 'qtd_movimentacoes' THEN NULL
        WHEN 'mov_etapa' THEN NULL
        WHEN 'mov_entrou_em' THEN NULL
        WHEN 'mov_saiu_em' THEN NULL
        WHEN 'mov_dias' THEN NULL
        WHEN 'mov_quem_moveu' THEN NULL
        WHEN 'mov_tipo' THEN NULL
        WHEN 'mov_em_aberto' THEN NULL
        ELSE NULL  -- cor_base / cor_apelido / tamanho: so nas linhas filhas
      END;
      v_pai := v_pai || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
    END LOOP;

    -- chaves RESERVADAS (editavel): so no nivel 1; NAO entram em v_campos (catalogo) nem em v_pai (que alimenta os niveis 2/3/4)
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

    -- resumo de movimentacoes no nivel 1 (SKU): tempo_total_etapas_dias (NULL sem passagens) e qtd_movimentacoes (0 sem passagens)
    v_mov_sku := '{}'::jsonb;
    IF v_precisa_mov_resumo THEN
      IF 'tempo_total_etapas_dias' = ANY (v_campos) THEN
        v_mov_sku := v_mov_sku || jsonb_build_object(
          'tempo_total_etapas_dias',
          CASE WHEN v_mr IS NULL THEN 'null'::jsonb ELSE to_jsonb((v_mr ->> 'total_dias')::numeric) END);
      END IF;
      IF 'qtd_movimentacoes' = ANY (v_campos) THEN
        v_mov_sku := v_mov_sku || jsonb_build_object('qtd_movimentacoes', to_jsonb(coalesce((v_mr ->> 'qtd')::integer, 0)));
      END IF;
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
          || v_meta || v_grade_sku || v_mov_sku;
        IF v_n1 THEN v_l1 := v_l1 || v_lin; END IF;
      END LOOP;
    ELSE
      IF v_n1 THEN v_l1 := v_l1 || (v_pai || v_meta || v_grade_sku || v_mov_sku); END IF;
    END IF;
    -- niveis 2/3: o pai entra UMA vez, sem multiplicar (servico_* null, WHEN inertes do CASE)
    IF v_n2 THEN v_l2 := v_l2 || v_pai; END IF;
    IF v_n3 THEN v_l3 := v_l3 || v_pai; END IF;

    -- nivel 4 (Movimentacoes): 1 linha plana por passagem do card em modelo_kanban_historico (sem pai, sem variante, sem servico, sem grade).
    IF v_n4 AND jsonb_typeof(v_ml) = 'array' AND jsonb_array_length(v_ml) > 0 THEN
      FOR v_mrow IN SELECT e.value FROM jsonb_array_elements(v_ml) AS e(value) LOOP
        v_lin := v_pai;
        IF 'mov_etapa' = ANY (v_campos) THEN v_lin := v_lin || jsonb_build_object('mov_etapa', coalesce(v_mrow -> 'etapa', 'null'::jsonb)); END IF;
        IF 'mov_entrou_em' = ANY (v_campos) THEN v_lin := v_lin || jsonb_build_object('mov_entrou_em', coalesce(v_mrow -> 'entrou_em', 'null'::jsonb)); END IF;
        IF 'mov_saiu_em' = ANY (v_campos) THEN v_lin := v_lin || jsonb_build_object('mov_saiu_em', coalesce(v_mrow -> 'saiu_em', 'null'::jsonb)); END IF;
        IF 'mov_dias' = ANY (v_campos) THEN v_lin := v_lin || jsonb_build_object('mov_dias', coalesce(v_mrow -> 'dias', 'null'::jsonb)); END IF;
        IF 'mov_quem_moveu' = ANY (v_campos) THEN v_lin := v_lin || jsonb_build_object('mov_quem_moveu', coalesce(v_mrow -> 'quem_moveu', 'null'::jsonb)); END IF;
        IF 'mov_tipo' = ANY (v_campos) THEN v_lin := v_lin || jsonb_build_object('mov_tipo', coalesce(v_mrow -> 'tipo', 'null'::jsonb)); END IF;
        IF 'mov_em_aberto' = ANY (v_campos) THEN v_lin := v_lin || jsonb_build_object('mov_em_aberto', coalesce(v_mrow -> 'em_aberto', 'null'::jsonb)); END IF;
        v_l4 := v_l4 || v_lin;
      END LOOP;
    END IF;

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
  IF v_n4 THEN v_niv := v_niv || jsonb_build_object('4', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l4) AS x), '[]'::jsonb)); END IF;

  RETURN jsonb_build_object('colunas', to_jsonb(v_campos || v_gcols), 'total', v_total, 'niveis', v_niv);
END
$function$;

REVOKE EXECUTE ON FUNCTION public._exportar_produtos_core(uuid, text, text, text[], text[], integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_produtos_core(uuid, text, text, text[], text[], integer, integer) TO service_role;

-- ======================================================================================================================================
-- 2) POS-CONDICAO: ACLs fechadas (invariante 9)
-- ======================================================================================================================================
DO $pos$
BEGIN
  IF has_function_privilege('anon', 'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'exportar_mov930_acl: _exportar_produtos_core exposto para anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
