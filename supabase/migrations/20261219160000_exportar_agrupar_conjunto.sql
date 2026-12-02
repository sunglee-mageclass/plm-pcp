-- Export: agrupamento por CONJUNTO no SERVIDOR + coluna opcional "Preco do conjunto" (frente "preco compartilhado do conjunto", Task 4).
-- Spec: docs/superpowers/specs/2026-12-02-preco-conjunto-compartilhado-design.md. Redefine _exportar_produtos_core (8o arg _agrupar_conjunto) e o wrapper
-- exportar_produtos (7o arg _agrupar). Base = _core pos-coluna-Versao (20261219130000).
--   1. Catalogo ganha 'preco_conjunto' (WHEN proprio no CASE do pai): preco EFETIVO do conjunto do modelo (mesma regra de conjunto_preco: conjunto_precos.preco
--      se editado, senao soma viva dos preco_venda > 0 dos membros; < 2 membros = sem preco), REPETIDO em cada membro, vazio nos avulsos. Nada de mascara SQL
--      (o Export de hoje nao mascara preco de venda; gap D1 A aceito).
--   2. Meta do nivel 1 ganha '_conjunto_id' (sempre; null no avulso).
--   3. Modo AGRUPADO (_agrupar_conjunto = true; default false = comportamento de hoje + so a coluna/meta novas): colapsa o NIVEL 1 — membros do mesmo conjunto_id
--      presentes no recorte (>= 2) viram UMA linha ("Conjunto: A + B" por REF; REF do 1o membro; preco_venda e preco_conjunto = preco efetivo; colecao/subcolecao
--      do 1o; o resto vazio; sem _modelo_id/_rev = linha nao editavel; _agrupado = true). Avulso (ou unico do conjunto no recorte) = 1 linha normal. Niveis 2/3
--      NAO colapsam (cada produto segue com suas cores/tamanhos). PAGINACAO por unidade: _limite/_offset contam conjuntos+avulsos (os membros nunca se partem
--      entre paginas) e 'total' = nº de unidades (= linhas do nivel 1 agrupado). No modo separado 'total' = nº de produtos, como sempre.
-- Troca de assinatura (DROP + CREATE; sobrecarga dupla daria "function is not unique"): _core 7 args -> 8 args; wrapper 6 args -> 7 args. Chamada antiga (6/7 args)
-- segue valendo pelos DEFAULTs. ACL identica a de antes (core: so service_role; wrapper: authenticated + service_role; ninguem anon/PUBLIC).
-- MD5 de pg_get_functiondef:
--   _core    ANTES 9184788f33a17e15c6e97d69476f56a2 (7 args, 20261219130000)  DEPOIS 8fc2d7afbef22cd61937c945b1546c75 (8 args)
--   wrapper  ANTES 1d19d51f9c9ea2d2b45b916b4cb4b89b (6 args)                  DEPOIS 09314059863594e7b9019aee5909baa6 (7 args)
-- Idempotente (reaplicar sobre o texto novo e aceito). Trava: so catalogo (DROP/CREATE FUNCTION). Nada em auth/storage/realtime. Nenhum dado muda.
-- Volta: supabase/rollback/20261219160000_exportar_agrupar_conjunto_down.sql. Banco ANTES do site (site novo + banco velho: toggle/coluna dao erro de funcao/campo).
-- Aplicar fora de transacao de teste: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guarda$
DECLARE
  v_core7 text;
  v_core8 text;
  v_wrap6 text;
  v_wrap7 text;
BEGIN
  IF to_regclass('public.conjunto_precos') IS NULL THEN
    RAISE EXCEPTION 'export_conjunto_guard: tabela conjunto_precos nao existe (aplique a 20261219140000 antes)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._exportar_exige()') IS NULL THEN
    RAISE EXCEPTION 'export_conjunto_guard: _exportar_exige nao existe' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)') IS NOT NULL THEN
    v_core7 := md5(pg_get_functiondef('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)'::regprocedure));
  END IF;
  IF to_regprocedure('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean)') IS NOT NULL THEN
    v_core8 := md5(pg_get_functiondef('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean)'::regprocedure));
  END IF;
  IF to_regprocedure('public.exportar_produtos(text,text,text[],text[],integer,integer)') IS NOT NULL THEN
    v_wrap6 := md5(pg_get_functiondef('public.exportar_produtos(text,text,text[],text[],integer,integer)'::regprocedure));
  END IF;
  IF to_regprocedure('public.exportar_produtos(text,text,text[],text[],integer,integer,boolean)') IS NOT NULL THEN
    v_wrap7 := md5(pg_get_functiondef('public.exportar_produtos(text,text,text[],text[],integer,integer,boolean)'::regprocedure));
  END IF;
  -- aceita o texto de ANTES (7/6 args) OU o desta migration (reaplicacao idempotente); qualquer outro estado = alguem mexeu: recusa
  IF NOT ((v_core7 = '9184788f33a17e15c6e97d69476f56a2' AND v_core8 IS NULL) OR (v_core7 IS NULL AND v_core8 = '8fc2d7afbef22cd61937c945b1546c75')) THEN
    RAISE EXCEPTION 'export_conjunto_guard: _exportar_produtos_core nao esta no estado esperado (7 args=%, 8 args=%)', v_core7, v_core8 USING ERRCODE = 'P0001';
  END IF;
  IF NOT ((v_wrap6 = '1d19d51f9c9ea2d2b45b916b4cb4b89b' AND v_wrap7 IS NULL) OR (v_wrap6 IS NULL AND v_wrap7 = '09314059863594e7b9019aee5909baa6')) THEN
    RAISE EXCEPTION 'export_conjunto_guard: exportar_produtos nao esta no estado esperado (6 args=%, 7 args=%)', v_wrap6, v_wrap7 USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- a troca de assinatura exige tirar as de antes (senao chamada com 6/7 args fica ambigua)
DROP FUNCTION IF EXISTS public.exportar_produtos(text,text,text[],text[],integer,integer);
DROP FUNCTION IF EXISTS public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer);

CREATE OR REPLACE FUNCTION public._exportar_produtos_core(_tenant uuid, _colecao text, _subcolecao text, _campos text[], _niveis text[], _limite integer, _offset integer DEFAULT 0, _agrupar_conjunto boolean DEFAULT false)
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
    -- preco do conjunto (Produto Relacionado): preco efetivo do conjunto do modelo, repetido em cada membro; vazio nos avulsos - NAO remover: a guarda da migration o usa
    'preco_conjunto',
    -- campos de FLUXO (16 chaves; cada uma com WHEN proprio no CASE do pai) - NAO remover este marcador: a guarda da migration o usa
    'servicos', 'servicos_fornecedores', 'servicos_status', 'servico_status_geral', 'servicos_total', 'status_kanban', 'lancado', 'status_cq',
    'direcionamento', 'data_desenho_tecnico', 'data_piloto', 'data_aprovacao', 'data_lancamento', 'custo_previsto', 'custo_real', 'mao_obra_total',
    -- 1 linha por servico (NAO remover: guarda da migration) - 4 chaves de servico (WHEN no CASE do pai)
    'servico_nome', 'servico_fornecedor', 'servico_valor', 'servico_status',
    -- 2 CAMPOS-MESTRE de grade (NAO sao coluna: expandem em gplan__<tam>/greal__<tam> no nivel cor) - NAO remover: a guarda da migration o usa
    -- grade: colunas dinamicas gplan__/greal__ (nivel cor)
    -- grade total no SKU (soma das cores por tamanho) - NAO remover: a guarda da migration o usa
    'grade_qtd_planejada', 'grade_qtd_real',
    -- tecido + shooting POR COR (Task 3) - NAO remover: a guarda da migration o usa
    'tecido', 'shooting_status', 'shooting_data'];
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
  -- conjunto (Produto Relacionado): agrupar no nivel 1 + preco efetivo do conjunto (precarga em lote)
  v_agrupar boolean := coalesce(_agrupar_conjunto, false);
  v_conj jsonb := '{}'::jsonb;   -- {conjunto_id: preco efetivo}
  v_gmap jsonb := '{}'::jsonb;   -- {modelo_id: {l: id do 1o membro (menor REF), lbl: rotulo}} so dos membros de grupo COLAPSADO (>= 2 no recorte)
  v_g jsonb;
  v_g_colapsa boolean;
  v_grp jsonb;
  v_gc text;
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

  -- RECORTE (modo AGRUPADO): a unidade de paginacao e o CONJUNTO, nao o modelo. Membros do mesmo conjunto_id presentes no recorte (>= 2) formam 1 unidade;
  -- modelo sem conjunto (ou unico do seu conjunto no recorte) = 1 unidade. Unidades ordenadas por nome/id do 1o membro (menor REF); _limite/_offset
  -- contam UNIDADES, entao os membros de um conjunto nunca se partem entre paginas. v_total = nº de unidades (= linhas do nivel 1). v_ids = todos os
  -- membros das unidades da pagina (unidade, depois REF/nome/id); v_gmap = {modelo_id: {l: 1o membro, lbl: 'Conjunto: A + B'}} dos grupos colapsados.
  IF v_agrupar THEN
    WITH rec AS (
      SELECT m.id, m.nome, nullif(btrim(coalesce(m.ref::text, '')), '') AS ref, m.conjunto_id
        FROM public.modelos m
        LEFT JOIN public.colecoes co ON co.id = m.colecao_id AND co.tenant_id = m.tenant_id
       WHERE m.tenant_id = _tenant
         AND (v_col IS NULL
              OR coalesce(co.nome::text, nullif(btrim(coalesce(m.colecao::text, '')), '')) = v_col
              OR m.colecao_id::text = lower(v_col))
         AND (v_sub IS NULL OR m.subcolecao = v_sub)
    ), g AS (
      SELECT rec.id, rec.nome, coalesce(rec.conjunto_id, rec.id) AS gid,
             count(*) OVER (PARTITION BY coalesce(rec.conjunto_id, rec.id)) AS n_rec,
             row_number() OVER (PARTITION BY coalesce(rec.conjunto_id, rec.id) ORDER BY rec.ref NULLS LAST, rec.nome, rec.id) AS rk
        FROM rec
    ), u AS (
      SELECT g.gid, row_number() OVER (ORDER BY g.nome, g.id) AS un FROM g WHERE g.rk = 1
    ), pag AS (
      SELECT u.gid, u.un FROM u ORDER BY u.un LIMIT _limite OFFSET coalesce(_offset, 0)
    ), gl AS (
      SELECT g.gid, 'Conjunto: ' || string_agg(coalesce(nullif(btrim(g.nome::text), ''), '(sem nome)'), ' + ' ORDER BY g.rk) AS lbl,
             (array_agg(g.id ORDER BY g.rk))[1] AS lid
        FROM g WHERE g.n_rec >= 2 GROUP BY g.gid
    )
    SELECT (SELECT count(*) FROM u),
           coalesce(array_agg(g.id ORDER BY pag.un, g.rk), '{}'::uuid[]),
           coalesce(jsonb_object_agg(g.id::text, jsonb_build_object('l', gl.lid, 'lbl', gl.lbl)) FILTER (WHERE gl.gid IS NOT NULL), '{}'::jsonb)
      INTO v_total, v_ids, v_gmap
      FROM pag
      JOIN g ON g.gid = pag.gid
      LEFT JOIN gl ON gl.gid = g.gid;
  ELSE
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
  END IF;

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

  -- PRECO EFETIVO DO CONJUNTO (mesma regra de conjunto_preco, escopada na loja): UMA precarga em lote -> {conjunto_id: preco}. Conjunto com < 2 membros
  -- vivos = fora do mapa (orfao: sem preco). editado + preco => o valor fixo; senao a soma viva dos preco_venda > 0 de TODOS os membros da loja.
  IF ('preco_conjunto' = ANY (v_campos) OR v_agrupar) AND cardinality(v_ids) > 0 THEN
    SELECT coalesce(jsonb_object_agg(x.cid::text, to_jsonb(public._integracao_num(x.preco, 2)::numeric)), '{}'::jsonb) INTO v_conj
      FROM (
        SELECT m2.conjunto_id AS cid,
               CASE WHEN coalesce(cp.editado, false) AND cp.preco IS NOT NULL THEN cp.preco
                    ELSE sum(CASE WHEN m2.preco_venda > 0 THEN m2.preco_venda ELSE 0 END) END AS preco
          FROM public.modelos m2
          LEFT JOIN public.conjunto_precos cp ON cp.conjunto_id = m2.conjunto_id AND cp.tenant_id = _tenant
         WHERE m2.tenant_id = _tenant
           AND m2.conjunto_id IN (SELECT m3.conjunto_id FROM public.modelos m3
                                   WHERE m3.id = ANY (v_ids) AND m3.tenant_id = _tenant AND m3.conjunto_id IS NOT NULL)
         GROUP BY m2.conjunto_id, cp.editado, cp.preco
        HAVING count(*) >= 2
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
    -- AGRUPADO: membro de grupo colapsado. So o 1o membro (menor REF) emite a linha do nivel 1; os demais so seguem se houver nivel 2/3 (que nao colapsam).
    v_g := v_gmap -> (r.mo).id::text;
    v_g_colapsa := v_g IS NOT NULL;
    IF v_g_colapsa AND NOT v_n2 AND NOT v_n3 AND (v_g ->> 'l')::uuid <> (r.mo).id THEN
      CONTINUE;
    END IF;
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
        WHEN 'preco_conjunto' THEN v_conj -> (r.mo).conjunto_id::text -- preco efetivo do conjunto (repetido em cada membro; avulso/orfao = null)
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
                                 '_keywords_proprio', nullif(btrim(coalesce((r.mo).keywords, '')), ''),
                                 '_conjunto_id', (r.mo).conjunto_id); -- keywords por produto (T2): o proprio do produto (null = herda); so reservada, fora de colunas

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
    IF v_g_colapsa THEN
      -- linha do CONJUNTO (nivel 1): so o 1o membro emite. Saem: nome = 'Conjunto: A + B' (por REF), REF do 1o membro, preco_venda/preco_conjunto = preco
      -- efetivo do conjunto, e coleção/subcoleção (o recorte, do 1o membro); TODO o resto (por variante, grade, fluxo, custo, medidas, SEO) fica vazio. Sem
      -- _modelo_id/_rev: a linha nao e de um produto (nao editavel). Servico-linha nao se expande (1 linha so).
      IF v_n1 AND (v_g ->> 'l')::uuid = (r.mo).id THEN
        v_grp := '{}'::jsonb;
        FOREACH c IN ARRAY v_campos LOOP
          v_grp := v_grp || jsonb_build_object(c, CASE c
            WHEN 'nome' THEN to_jsonb(v_g ->> 'lbl')
            WHEN 'ref_sku' THEN v_pai -> 'ref_sku'
            WHEN 'preco_venda' THEN v_conj -> (r.mo).conjunto_id::text
            WHEN 'preco_conjunto' THEN v_conj -> (r.mo).conjunto_id::text
            WHEN 'colecao' THEN v_pai -> 'colecao'
            WHEN 'subcolecao' THEN v_pai -> 'subcolecao'
            ELSE 'null'::jsonb END);
        END LOOP;
        FOREACH v_gc IN ARRAY v_gcols LOOP
          v_grp := v_grp || jsonb_build_object(v_gc, 'null'::jsonb);
        END LOOP;
        v_l1 := v_l1 || (v_grp || jsonb_build_object('_conjunto_id', (r.mo).conjunto_id, '_agrupado', true));
      END IF;
    ELSIF v_campos && ARRAY['servico_nome', 'servico_fornecedor', 'servico_valor', 'servico_status']::text[]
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

REVOKE EXECUTE ON FUNCTION public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.exportar_produtos(_colecao text, _subcolecao text, _campos text[], _niveis text[], _limite integer DEFAULT NULL::integer, _offset integer DEFAULT 0, _agrupar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._exportar_exige();  -- login + loja ativa + permissao `exportar_dados`
BEGIN
  RETURN public._exportar_produtos_core(v_tenant, _colecao, _subcolecao, _campos, _niveis, _limite, _offset, coalesce(_agrupar, false));
END
$function$;

REVOKE EXECUTE ON FUNCTION public.exportar_produtos(text,text,text[],text[],integer,integer,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exportar_produtos(text,text,text[],text[],integer,integer,boolean) TO authenticated, service_role;

-- pos-condicoes: textos esperados + ACL (IDOR: _core nao executavel por anon/authenticated) + sem sobrecarga residual
DO $pos$
BEGIN
  IF md5(pg_get_functiondef('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean)'::regprocedure)) <> '8fc2d7afbef22cd61937c945b1546c75' THEN
    RAISE EXCEPTION 'export_conjunto_pos: md5 do _core inesperado' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef('public.exportar_produtos(text,text,text[],text[],integer,integer,boolean)'::regprocedure)) <> '09314059863594e7b9019aee5909baa6' THEN
    RAISE EXCEPTION 'export_conjunto_pos: md5 do wrapper inesperado' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'export_conjunto_pos: o _core esta executavel por anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.exportar_produtos(text,text,text[],text[],integer,integer,boolean)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.exportar_produtos(text,text,text[],text[],integer,integer,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'export_conjunto_pos: ACL do wrapper inesperada' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('exportar_produtos', '_exportar_produtos_core')) <> 2 THEN
    RAISE EXCEPTION 'export_conjunto_pos: sobrecarga residual de exportar_produtos/_exportar_produtos_core' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;

-- Recarrega o schema do PostgREST
NOTIFY pgrst, 'reload schema';
