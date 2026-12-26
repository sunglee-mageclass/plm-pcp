-- DESFAZ a 20261231999600_obrig_campos_integracao (Deploy E, item a, Task 14b): devolve as 7 funcoes ao texto de ANTES (as 5 de antes + a mascara da Auditoria e o mapa do corvo) (md5 no cabecalho da migration: o catalogo volta a 39 chaves, as unidades e as colunas efetivas
-- sem as 4, o avaliador do kanban sem as 4 chaves, o veredito D8 sem a regra que tira as 2 condicoes derivadas do Salvar) e apaga as 3 funcoes novas (_obrig_cond_*), que so o avaliador citava e que nao guardam dado. NADA de dado muda: a lista do super admin e as colunas dos cards ficam como estao.
-- Chave das 4 ja marcada na lista de uma loja: depois da volta ela fica inerte na tabela do nivel 1 (o catalogo de 39 a ignora) e na coluna obrig_colunas (o leitor re-filtra pelo catalogo).
-- Idempotente (aceita o texto DEPOIS ou o de ANTES e, em _obrig_colunas_efetivas, tambem o NEUTRO do freio geral da 994000, que ela deixa como esta, e o mesmo em _obrig_veredito; funcao nova que ja nao existe e ignorada); outro texto = P0001 obrig9996_down, nada muda. LIFO: roda ANTES do _down da 999500 (que fixa o md5 de _obrig_colunas_efetivas).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public._obrig_catalogo()', '574aed8ca45f1c9de307cdc6f08c54ba', 'fc4331d75a61e2de4fc4aede4bc9746c'),
      ('public._obrig_unidades()', '823fddb198294f5bbbc21665b22b400a', '7177f0b4d5ac582d2095535f6730c778'),
      ('public._obrig_colunas_efetivas(uuid,boolean,text[])', '58cb369a1e737cc06bd27a8431dbd018', 'b7553bb9aabdc9d9fe94463775c54145'),
      ('public._avaliar_condicoes_kanban_core(uuid,uuid[])', '02b58368012eb56952b701029363ecfa', 'bd6b4dcc35ccde8e0d3981f97f341f93'),
      ('public._obrig_veredito(text[],jsonb,text[],boolean)', '8d3aea7ad9693b0d671a9e07fb5b2bb2', '775581463c28d54c8da2eb73afdc14e9'),
      ('public._auditoria_dados_mascarados(text,jsonb,integer)', '178a44acc89ac8fa82e41a2b1d8ea017', '52a47dcb819d00760aeb7edc207ca3ac'),
      ('public._corvo_mapa_permissao()', 'a87d9ea9b4394d0d127f048595b61a4e', 'e898ff8e56a713f43c57f321d782c492')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'obrig9996_down: % nao existe - a 999600 nao foi aplicada sobre o estado esperado', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois AND NOT ((r.sig = 'public._obrig_colunas_efetivas(uuid,boolean,text[])' AND v = 'ad46371ef69e69903aad4763288274fa')
                                                                                   OR (r.sig = 'public._obrig_veredito(text[],jsonb,text[],boolean)' AND v = '5f5df9b1948b347bdc75b36f5031e89e')) THEN
      RAISE EXCEPTION 'obrig9996_down: % com texto inesperado (md5 %) - outra mudanca por cima; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- public._obrig_catalogo() (texto de ANTES, md5 574aed8ca45f1c9de307cdc6f08c54ba)
CREATE OR REPLACE FUNCTION public._obrig_catalogo()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT ARRAY[
    'categoria_definida', 'subcategoria1_definida', 'subcategoria2_definida', 'estilista_definido',
    'linha_definida', 'colecao_preenchida', 'subcolecao_preenchida', 'lancamento_semana_preenchido',
    'mes_definido', 'ano_definido', 'ncm_preenchido', 'titulo_pagina_preenchido',
    'keywords_preenchidas', 'descricao_produto_preenchida', 'peso_preenchido', 'dimensoes_preenchidas',
    'fornecedor_definido', 'tecido_planejado', 'preco_venda_preenchido', 'preco_atacado_preenchido',
    'preco_anterior_preenchido', 'data_lancamento_preenchida', 'data_lancamento_real_preenchida', 'servico_mo_preenchido',
    'modelista_definido', 'molde_preenchido', 'piloteiro_definido', 'data_desenho_tecnico',
    'data_aprovacao', 'grade_preenchida', 'grade_todas_variantes', 'tecido_com_variante',
    'aviamento_definido', 'insumo_definido', 'anexo_croqui', 'desenho_tecnico_anexado',
    'anexo_modelo', 'fotos_referencia_anexadas', 'ficha_medida_anexada'
  ]::text[];
$function$;

-- public._obrig_unidades() (texto de ANTES, md5 823fddb198294f5bbbc21665b22b400a)
CREATE OR REPLACE FUNCTION public._obrig_unidades()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(jsonb_object_agg(g.u, g.conds), '{}'::jsonb)
    FROM (
      SELECT v.u,
             coalesce(to_jsonb(array_agg(v.c ORDER BY array_position(public._obrig_catalogo(), v.c)) FILTER (WHERE v.c IS NOT NULL)), '[]'::jsonb) AS conds
        FROM (VALUES
          ('col:altura_cm', 'dimensoes_preenchidas'),
          ('col:ano_id', 'ano_definido'),
          ('col:categoria_principal_id', 'categoria_definida'),
          ('col:colecao', 'colecao_preenchida'),
          ('col:colecao_id', 'colecao_preenchida'),
          ('col:comprimento_cm', 'dimensoes_preenchidas'),
          ('col:conjunto_id', NULL),
          ('col:croqui_url', 'anexo_croqui'),
          ('col:custos_adicionais', NULL),
          ('col:data_aprovacao', 'data_aprovacao'),
          ('col:data_desenho_tecnico', 'data_desenho_tecnico'),
          ('col:data_lancamento', 'colecao_preenchida'),
          ('col:data_lancamento', 'subcolecao_preenchida'),
          ('col:data_lancamento', 'lancamento_semana_preenchido'),
          ('col:data_lancamento', 'data_lancamento_preenchida'),
          ('col:data_lancamento_real', 'data_lancamento_real_preenchida'),
          ('col:descricao_produto', 'descricao_produto_preenchida'),
          ('col:desenho_tecnico_url', 'desenho_tecnico_anexado'),
          ('col:estilista_id', 'estilista_definido'),
          ('col:ficha_medida_url', 'ficha_medida_anexada'),
          ('col:fotos_modelo', 'anexo_modelo'),
          ('col:fotos_referencia', 'fotos_referencia_anexadas'),
          ('col:keywords', 'keywords_preenchidas'),
          ('col:largura_cm', 'dimensoes_preenchidas'),
          ('col:linha_id', 'linha_definida'),
          ('col:mes_id', 'mes_definido'),
          ('col:molde', 'molde_preenchido'),
          ('col:ncm', 'ncm_preenchido'),
          ('col:nome', NULL),
          ('col:observacoes_gerais', NULL),
          ('col:observacoes_mao_obra', NULL),
          ('col:observacoes_tecnicas', NULL),
          ('col:origem', NULL),
          ('col:peso_kg', 'peso_preenchido'),
          ('col:preco_anterior', 'preco_anterior_preenchido'),
          ('col:preco_atacado', 'preco_atacado_preenchido'),
          ('col:preco_venda', 'preco_venda_preenchido'),
          ('col:semana', 'lancamento_semana_preenchido'),
          ('col:subcategoria1_id', 'subcategoria1_definida'),
          ('col:subcategoria2_id', 'subcategoria2_definida'),
          ('col:subcolecao', 'subcolecao_preenchida'),
          ('col:tamanho_tipo', NULL),
          ('col:tecidos_planejados', 'fornecedor_definido'),
          ('col:tecidos_planejados', 'tecido_planejado'),
          ('col:tecidos_planejados', 'grade_todas_variantes'),
          ('col:tecidos_planejados', 'tecido_com_variante'),
          ('col:titulo_pagina', 'titulo_pagina_preenchido'),
          ('col:versao', NULL),
          ('pa:categoria_id', 'categoria_definida'),
          ('pa:categoria_tecido_id', NULL),
          ('pa:colecao_id', NULL),
          ('pa:composicao', NULL),
          ('pa:desconto_pct', NULL),
          ('pa:empresa_id', 'fornecedor_definido'),
          ('pa:foto_url', 'anexo_modelo'),
          ('pa:grade_proporcao', NULL),
          ('pa:grupo_id', NULL),
          ('pa:linha_id', 'linha_definida'),
          ('pa:markup_atacado', 'preco_atacado_preenchido'),
          ('pa:markup_varejo', 'preco_venda_preenchido'),
          ('pa:material_aviamento_id', NULL),
          ('pa:nome', NULL),
          ('pa:preco_atacado_fixo', 'preco_atacado_preenchido'),
          ('pa:preco_varejo_fixo', 'preco_venda_preenchido'),
          ('pa:ref_fornecedor', NULL),
          ('pa:representante_id', NULL),
          ('pa:semana', NULL),
          ('pa:subcategoria1_id', 'subcategoria1_definida'),
          ('pa:subcategoria2_id', 'subcategoria2_definida'),
          ('pa:subcolecao', NULL),
          ('pa:tamanho_tipo', NULL),
          ('pa:valor_unitario', NULL),
          ('pi:categoria_id', NULL),
          ('pi:categoria_tecido_id', NULL),
          ('pi:colecao_id', NULL),
          ('pi:composicao', NULL),
          ('pi:cotacao_final', NULL),
          ('pi:cotacao_ref', NULL),
          ('pi:data_entrega', NULL),
          ('pi:data_pedido', NULL),
          ('pi:data_prevista', NULL),
          ('pi:desconto_pct', NULL),
          ('pi:empresa_id', 'fornecedor_definido'),
          ('pi:foto_url', 'anexo_modelo'),
          ('pi:grade_proporcao', NULL),
          ('pi:grupo_id', NULL),
          ('pi:linha_id', 'linha_definida'),
          ('pi:markup_atacado', 'preco_atacado_preenchido'),
          ('pi:markup_varejo', 'preco_venda_preenchido'),
          ('pi:material_aviamento_id', NULL),
          ('pi:moeda_compra', NULL),
          ('pi:moeda_intermediaria', NULL),
          ('pi:nome', NULL),
          ('pi:peso_kg', NULL),
          ('pi:preco_atacado_fixo', 'preco_atacado_preenchido'),
          ('pi:preco_varejo_fixo', 'preco_venda_preenchido'),
          ('pi:ref_fornecedor', NULL),
          ('pi:representante_id', NULL),
          ('pi:semana', NULL),
          ('pi:subcategoria1_id', NULL),
          ('pi:subcategoria2_id', NULL),
          ('pi:subcolecao', NULL),
          ('pi:tamanho_tipo', NULL),
          ('pi:transporte_m2', NULL),
          ('pi:valor_unitario', NULL),
          ('pi:valor_unitario_m1', NULL),
          ('tab:modelo_aviamentos', 'aviamento_definido'),
          ('tab:modelo_colaboradores', 'modelista_definido'),
          ('tab:modelo_colaboradores', 'piloteiro_definido'),
          ('tab:modelo_etiquetas', 'insumo_definido'),
          ('tab:modelo_grades', 'grade_preenchida'),
          ('tab:modelo_grades', 'grade_todas_variantes'),
          ('tab:modelo_servico_mo', 'servico_mo_preenchido'),
          ('tab:modelo_tecidos', 'fornecedor_definido'),
          ('tab:modelo_tecidos', 'tecido_planejado'),
          ('tab:modelo_tecidos', 'grade_todas_variantes'),
          ('tab:modelo_tecidos', 'tecido_com_variante'),
          ('tab:produto_acabado_variantes', NULL),
          ('tab:produto_importado_variantes', NULL)
        ) AS v(u, c)
       GROUP BY v.u
    ) g;
$function$;

-- public._obrig_colunas_efetivas(uuid,boolean,text[]) (texto de ANTES, md5 58cb369a1e737cc06bd27a8431dbd018)
DO $ce$
BEGIN
  -- freio geral ligado (texto NEUTRO do _down da 994000): a volta da 999600 NAO o desliga; a funcao segue neutra e o freio se solta como sempre (994000 -> 998600 -> 999500)
  IF md5(pg_get_functiondef(to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])'))) IS DISTINCT FROM 'ad46371ef69e69903aad4763288274fa' THEN
    EXECUTE $ce_fn$
CREATE OR REPLACE FUNCTION public._obrig_colunas_efetivas(_tenant uuid, _comprado boolean, _fluxo text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH cfg AS MATERIALIZED (
    SELECT public._obrig_cfg(_tenant) AS j
  ), fl AS (
    SELECT coalesce(_fluxo, public._kanban_fluxo(
             jsonb_build_object('status_kanban', tc.status_kanban, 'revenda_kanban_colunas', tc.revenda_kanban_colunas),
             coalesce(_comprado, false))) AS f
      FROM (SELECT 1) AS um
      LEFT JOIN public.tenant_config tc ON tc.tenant_id = _tenant
  )
  SELECT coalesce(jsonb_object_agg(k.k, to_jsonb(public._kanban_norm(e.v))), '{}'::jsonb)
    FROM cfg, fl, unnest(public._obrig_catalogo()) AS k(k),
         LATERAL (SELECT coalesce(cfg.j -> 'colunas' -> CASE WHEN coalesce(_comprado, false) THEN 'comprado' ELSE 'proprio' END ->> k.k,
                                  cfg.j -> 'inicio' ->> CASE WHEN coalesce(_comprado, false) THEN 'comprado' ELSE 'proprio' END) AS v) e
   WHERE (cfg.j -> 'permitidos') ? k.k
     AND e.v IS NOT NULL
     AND (NOT coalesce(_comprado, false) OR k.k <> ALL (public._obrig_na_comprado()))
     AND public._kanban_norm(e.v) = ANY (fl.f);
$function$;
    $ce_fn$;
  END IF;
END
$ce$;

-- public._obrig_veredito(text[],jsonb,text[],boolean) (texto de ANTES, md5 8d3aea7ad9693b0d671a9e07fb5b2bb2)
DO $vd$
BEGIN
  -- freio geral ligado (texto NEUTRO do _down da 994000): a volta da 999600 NAO o desliga; a funcao segue neutra e o freio se solta como sempre (994000 -> 998600 -> 999500)
  IF md5(pg_get_functiondef(to_regprocedure('public._obrig_veredito(text[],jsonb,text[],boolean)'))) IS DISTINCT FROM '5f5df9b1948b347bdc75b36f5031e89e' THEN
    EXECUTE $vd_fn$
CREATE OR REPLACE FUNCTION public._obrig_veredito(_exigidos text[], _depois jsonb, _unidades text[], _regra3 boolean)
 RETURNS text[]
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_dep    jsonb := CASE WHEN jsonb_typeof(_depois) = 'object' THEN _depois ELSE '{}'::jsonb END;
  v_un     jsonb := public._obrig_unidades();
  v_vazios text[];
BEGIN
  v_vazios := ARRAY(
    SELECT x.k
      FROM (SELECT DISTINCT e.k FROM unnest(coalesce(_exigidos, '{}'::text[])) AS e(k) WHERE e.k IS NOT NULL) x
     WHERE (v_dep -> x.k) IS DISTINCT FROM 'true'::jsonb
     ORDER BY array_position(public._obrig_catalogo(), x.k), x.k);
  -- 1. nenhum exigido vazio depois: passa
  IF cardinality(v_vazios) = 0 THEN
    RETURN '{}'::text[];
  END IF;
  -- 2. nada de dado do produto mudou: passa
  IF cardinality(coalesce(_unidades, '{}'::text[])) = 0 THEN
    RETURN '{}'::text[];
  END IF;
  -- 3. (so com a regra 3) toda unidade mudada pertence a alguma condicao EXIGIDA e CUMPRIDA depois: passa.
  --    Unidade desconhecida ou de "outra mudanca" ([]) nao pertence a nenhuma: recusa.
  IF coalesce(_regra3, false) AND NOT EXISTS (
       SELECT 1
         FROM unnest(_unidades) AS u(u)
        WHERE NOT EXISTS (
                SELECT 1
                  FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(v_un -> u.u) = 'array' THEN v_un -> u.u ELSE '[]'::jsonb END) AS c(c)
                 WHERE c.c = ANY (_exigidos) AND (v_dep -> c.c) = 'true'::jsonb)) THEN
    RETURN '{}'::text[];
  END IF;
  -- 4. senao: recusa, com todos os exigidos vazios
  RETURN v_vazios;
END
$function$;
    $vd_fn$;
  END IF;
END
$vd$;

-- public._avaliar_condicoes_kanban_core(uuid,uuid[]) (texto de ANTES, md5 02b58368012eb56952b701029363ecfa)
CREATE OR REPLACE FUNCTION public._avaliar_condicoes_kanban_core(_tenant uuid, _ids uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_object_agg(m.id::text, (jsonb_build_object(
    -- Planejamento (35 chaves = 70 args)
    'categoria_definida', m.categoria_principal_id is not null,
    'subcategoria1_definida', m.subcategoria1_id is not null,
    'subcategoria2_definida', m.subcategoria2_id is not null,
    'estilista_definido', m.estilista_id is not null,
    'linha_definida', m.linha_id is not null,
    'colecao_preenchida', (coalesce(btrim(m.colecao),'') <> '' OR m.colecao_id IS NOT NULL),  -- [modularidade P12] texto OU colecao do OTB
    'subcolecao_preenchida', btrim(coalesce(m.subcolecao, '')) <> '',
    'lancamento_semana_preenchido', btrim(coalesce(m.semana, '')) <> '',
    'mes_definido', m.mes_id is not null,
    'ano_definido', m.ano_id is not null,
    'ncm_preenchido', btrim(coalesce(m.ncm, '')) <> '',
    'titulo_pagina_preenchido', btrim(coalesce(m.titulo_pagina, '')) <> '',
    'keywords_preenchidas', btrim(coalesce(m.keywords, '')) <> '',
    'descricao_produto_preenchida', btrim(coalesce(m.descricao_produto, '')) <> '',
    'peso_preenchido', coalesce(m.peso_kg, 0) > 0,
    'dimensoes_preenchidas', (coalesce(m.comprimento_cm, 0) > 0 and coalesce(m.largura_cm, 0) > 0 and coalesce(m.altura_cm, 0) > 0),
    'lacrado_fechado', coalesce(m.lacrado, false),
    'fornecedor_definido', public._sku_fornecedor_modelo(m.id) is not null,
    'ref_preenchida', btrim(coalesce(m.ref, '')) <> '',
    'skus_gerados', exists (select 1 from public.modelo_skus ms where ms.modelo_id = m.id and btrim(coalesce(ms.sku, '')) <> ''),
    'tecido_planejado', coalesce(array_length(m.tecidos_planejados, 1), 0) > 0,
    'ordem_criacao_enviada', coalesce(m.ordem_criacao_enviada, false),
    'preco_venda_preenchido', coalesce(m.preco_venda, 0) > 0,
    'preco_atacado_preenchido', coalesce(m.preco_atacado, 0) > 0,
    'preco_anterior_preenchido', coalesce(m.preco_anterior, 0) > 0,
    'custo_fechado', m.custo_fechado_em is not null,
    'preco_varejo_fechado', m.preco_varejo_fechado_em is not null,
    'preco_atacado_fechado', m.preco_atacado_fechado_em is not null,
    'data_lancamento_preenchida', m.data_lancamento is not null,
    'data_lancamento_real_preenchida', m.data_lancamento_real is not null,
    'lancado', coalesce(m.lancado, false),
    -- Producao / Servicos (Aprovacao de custo & Peca teste — modulo Planejamento)
    'servico_aprovado', coalesce(m.custo_terceirizados_aprovado, false),
    -- Variantes de gatilho de "Aprovacao de custo" (Fase 3B): olham DIRETO modelo_servico_mo.
    -- DECIDIDO: nenhuma linha pendente (aprovado IS NULL). Vacuosamente true sem linhas
    -- (paridade com servico_aprovado). PREENCHIDO: >=1 linha com valor > 0 (false sem linhas).
    'servico_mo_decidido', not exists (
      select 1 from modelo_servico_mo mm where mm.modelo_id = m.id and mm.aprovado is null),
    'servico_mo_preenchido', exists (
      select 1 from modelo_servico_mo mm where mm.modelo_id = m.id and coalesce(mm.valor, 0) > 0),
    -- [urg r9c] Peca teste aprovada (P-310 A + P-319 A): TODA linha de M.O. cujo tipo (da loja) exige peca teste tem a M.O. APROVADA
    -- e a peca teste APROVADA pelo predicado unico _peca_teste_aprovada (193000: tentativa ATUAL aprovada E fornecedor congelado na
    -- decisao = o fornecedor ATUAL da linha). Sem linha exigindo = cumprido (vacuo). Nao exige modulo; revenda/importado: disponivel.
    'peca_teste_aprovada', not exists (
      select 1 from modelo_servico_mo pm
      join categorias_terceirizado pc on pc.id = pm.categoria_terceirizado_id and pc.tenant_id = m.tenant_id and pc.exige_peca_teste
      where pm.modelo_id = m.id
        and (pm.aprovado is not true
             or not public._peca_teste_aprovada(pm.id, pm.categoria_terceirizado_id, pm.empresa_id)))
  ) || jsonb_build_object(
    -- Desenvolvimento (17 chaves) + CAD (1) + Explosao (2) + Servicos (2) + CQ (3) + Direcionamento (1) = 26 chaves (52 args)
    'modelista_definido', exists (select 1 from public.modelo_colaboradores mc where mc.modelo_id = m.id and mc.tipo = 'modelista'),  -- [equipe dinamica] conta pelo TIPO, sem exigir colaborador
    'molde_preenchido', btrim(coalesce(m.molde, '')) <> '',
    'piloteiro_definido', exists (select 1 from public.modelo_colaboradores mc where mc.modelo_id = m.id and mc.tipo = 'piloteiro'),  -- [equipe dinamica] conta pelo TIPO, sem exigir colaborador
    'data_desenho_tecnico', m.data_desenho_tecnico is not null,
    'data_aprovacao', m.data_aprovacao is not null,
    'grade_preenchida', coalesce((select sum(g.grade_total) from modelo_grades g where g.modelo_id = m.id), 0) > 0,
    'grade_todas_variantes', (
      with vc as (
        select count(*) as n
        from modelo_tecidos mt
        join modelo_tecido_variantes mtv on mtv.modelo_tecido_id = mt.id
        where mt.modelo_id = m.id and mt.tipo = 'tecido' and mt.numero = 1
          and mtv.variante_tecido_id is not null
      )
      select vc.n > 0 and vc.n = (
        select count(distinct g.variante_numero)
        from modelo_grades g
        where g.modelo_id = m.id and coalesce(g.grade_total,0) > 0
          and g.variante_numero between 1 and vc.n
      )
      from vc),
    'tecido_com_variante', exists (
      select 1 from modelo_tecidos mt
      join modelo_tecido_variantes mtv on mtv.modelo_tecido_id = mt.id
      where mt.modelo_id = m.id and mt.tipo = 'tecido'),
    'aviamento_definido', exists (select 1 from modelo_aviamentos ma where ma.modelo_id = m.id and ma.aviamento_id is not null),
    'insumo_definido', exists (select 1 from public.modelo_etiquetas me where me.modelo_id = m.id),
    'anexo_croqui', coalesce(m.croqui_url, '') <> '',
    'desenho_tecnico_anexado', coalesce(m.desenho_tecnico_url, '') <> '',
    'anexo_modelo', coalesce(array_length(m.fotos_modelo, 1), 0) > 0,
    'fotos_referencia_anexadas', coalesce(array_length(m.fotos_referencia, 1), 0) > 0,
    'ficha_medida_anexada', coalesce(m.ficha_medida_url, '') <> '',
    'shooting_feito', exists (
      select 1 from public.cad cd
      join public.controle_qualidade cq on cq.cad_id = cd.id
      where cd.modelo_id = m.id
        and jsonb_typeof(cq.shooting_variantes) = 'object'
        and exists (
          select 1 from jsonb_each(cq.shooting_variantes) kv
          where jsonb_typeof(kv.value) = 'object'
            and (kv.value -> 'foto') = 'true'::jsonb
        )),
    'enviado_cad', coalesce(m.enviado_cad, false),
    -- CAD
    'cad_preenchido', exists (
      select 1
      from cad c
      join cad_tecidos ct on ct.cad_id = c.id
      join cad_tecido_variantes ctv on ctv.cad_tecido_id = ct.id
      where c.modelo_id = m.id
        and (coalesce(ct.tamanho_folha, 0) > 0
             or coalesce(ctv.quantidade_folhas, 0) > 0
             or coalesce(ctv.metragem_planejada, 0) > 0)
    ),
    -- Enviado para PCP = saiu da Explosao (cad.enviado_corte). Revenda satisfaz ao Enviar para PCP.
    'enviado_para_pcp', exists (select 1 from cad c where c.modelo_id = m.id and coalesce(c.enviado_corte, false)),
    -- Separar/Enviar preenchido: metragem (tecido) OU qtd a separar (aviamento) OU qtd a enviar
    -- (etiqueta/insumo) > 0 na Explosao. Revenda tem etiqueta (cad_etiquetas) -> satisfaz por ela.
    'separar_enviar_preenchido', (
      exists (
        select 1 from cad c
        join cad_tecidos ct on ct.cad_id = c.id
        join cad_tecido_variantes ctv on ctv.cad_tecido_id = ct.id
        where c.modelo_id = m.id and coalesce(ctv.metragem_enviada, 0) > 0)
      or exists (
        select 1 from cad c
        join cad_aviamentos ca on ca.cad_id = c.id
        where c.modelo_id = m.id and coalesce(ca.quantidade_separar, 0) > 0)
      or exists (
        select 1 from cad c
        join cad_etiquetas ce on ce.cad_id = c.id
        where c.modelo_id = m.id and coalesce(ce.quantidade_enviar, 0) > 0)
    ),
    -- Servicos
    'servico_finalizado', (
      select count(*) filter (where coalesce(pt.ativo, true)) > 0
         and count(*) filter (where coalesce(pt.ativo, true) and not (
              pt.data_entregue is not null and coalesce(pt.quantidade_enviada, 0) > 0
              and (coalesce(pt.quantidade_recebida, 0) > 0 or coalesce(pt.quantidade_defeito, 0) > 0)
            )) = 0
      from producao_terceirizados pt join cad c on c.id = pt.cad_id
      where c.modelo_id = m.id),
    'grade_cortada_lancada', exists (
      select 1
      from cad c
      join producao_terceirizados pt on pt.id = public._resolver_fonte_confeccao(c.id)
      join lateral jsonb_path_query(coalesce(pt.grade_detalhe, '{}'::jsonb), '$.*.*') cell on true
      where c.modelo_id = m.id
        and coalesce((cell->>'cortada')::numeric, 0) > 0
    ),
    'direcionamento_feito', exists (select 1 from cad c where c.modelo_id = m.id and c.direcionamento_confirmado_at is not null),
    -- CQ
    'cq_confirmado', exists (select 1 from cad c join controle_qualidade cq on cq.cad_id = c.id where c.modelo_id = m.id and cq.status = 'confirmado'),
    'cq_pos_confirmado', exists (select 1 from cad c join controle_qualidade cq on cq.cad_id = c.id where c.modelo_id = m.id and cq.status_pos = 'confirmado'),
    -- leves L3 kanban #11: bool_or (agregado) - modelo com 2+ CADs (legado) nao derruba mais o lote inteiro.
    'cq_liberado', coalesce((select bool_or(public._cq_liberado(c.id)) from cad c where c.modelo_id = m.id), false)
  ) || z.na || case when coalesce(m.origem, 'interno') in ('revenda', 'importado') then c_na.na else '{}'::jsonb end)), '{}'::jsonb)
  from modelos m
  -- [modularidade P-254 A] condicao cujo modulo a LOJA nao tem "nao se aplica" = satisfeita (derivacao, cascata, guarda,
  -- previa e a tela leem este mapa). Mapa: _kanban_cond_modulos() (espelho de `requer` no catalogo TS).
  cross join (select public._kanban_cond_na(_tenant) as na) z
  -- [deploy-d item 3] condicao inexistente em produtos comprados (PA/PI) "nao se aplica" = satisfeita.
  cross join (select coalesce(jsonb_object_agg(k, true), '{}'::jsonb) as na from unnest(public._kanban_cond_na_comprado()) as k) c_na
  where m.tenant_id = _tenant and m.id = any(_ids);
$function$;

-- as 3 novas: so o avaliador de ANTES (acima) deixou de cita-las; confere antes de apagar
DO $apaga$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT x.n FROM (VALUES ('_obrig_cond_ref_sku'), ('_obrig_cond_preco_custo'), ('_obrig_cond_cor')) AS x(n) LOOP
    IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~ ('\m' || r.n || '\M') AND p.proname <> ALL (ARRAY['_obrig_cond_ref_sku', '_obrig_cond_preco_custo', '_obrig_cond_cor'])) THEN
      RAISE EXCEPTION 'obrig9996_down: alguma funcao ainda cita % - desfaca-a antes', r.n USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$apaga$;
DROP FUNCTION IF EXISTS public._obrig_cond_ref_sku(uuid);
DROP FUNCTION IF EXISTS public._obrig_cond_preco_custo(uuid);
DROP FUNCTION IF EXISTS public._obrig_cond_cor(uuid, boolean);

-- public._auditoria_dados_mascarados(text,jsonb,integer) (texto de ANTES = o da 650000, md5 178a44acc89ac8fa82e41a2b1d8ea017)
CREATE OR REPLACE FUNCTION public._auditoria_dados_mascarados(_tabela text, _dados jsonb, _nivel integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_out jsonb := '{}'::jsonb;
  v_k text;
  v_v jsonb;
  v_x jsonb;
  v_oc constant jsonb := '{"de":null,"para":null,"oculto":true}'::jsonb;
  v_t text;
BEGIN
  -- Esconde os VALORES sensiveis do de->para (e da ficha do excluido: mesmo formato). A chave fica; o valor vira {"de":null,"para":null,"oculto":true}. Tres crivos:
  --   1. NOME (_auditoria_campo_sensivel): palavra de dinheiro na chave, em qualquer nivel;
  --   2. NUMERO e JSON no 1o nivel (a chave do registro): so passam se a chave esta na LISTA PERMITIDA (_auditoria_numjson_ok); numero ou JSON de chave desconhecida = some;
  --   3. TEXTO (qualquer nivel): o dinheiro escrito dentro do texto sai (_auditoria_sem_valor).
  -- Objetos e listas aninhados passam pelo mesmo crivo (o par {"de":..,"para":..} nao e chave de negocio). Forma desconhecida = some (fail closed). Pura.
  -- A LISTA FECHADA das tabelas de dinheiro vale so para a chave do registro (1o nivel): uma coluna JSON que esta na lista permitida (grade_detalhe, parcelas de entrega, NFs, plano de rolos) ja foi aprovada
  -- por inteiro, e as chaves de DENTRO dela (id de variante, tamanho, enviada, recebida, url) nao sao colunas. Dentro, so a palavra de dinheiro no nome esconde (preco, valor, custo...).
  IF _dados IS NULL THEN
    RETURN NULL;
  END IF;
  IF _nivel >= 6 THEN
    RETURN v_oc;
  END IF;
  v_t := CASE WHEN _nivel > 0 AND (_tabela IN ('parcelas', 'parcelas_servico', 'modelo_servico_mo', 'producao_terceirizados') OR starts_with(_tabela, 'ocs_')) THEN '_json' ELSE _tabela END;
  IF jsonb_typeof(_dados) = 'array' THEN
    SELECT coalesce(jsonb_agg(CASE jsonb_typeof(e.v)
                                WHEN 'object' THEN public._auditoria_dados_mascarados(_tabela, e.v, _nivel + 1)
                                WHEN 'array' THEN public._auditoria_dados_mascarados(_tabela, e.v, _nivel + 1)
                                WHEN 'string' THEN to_jsonb(public._auditoria_sem_valor(e.v #>> '{}'))
                                ELSE e.v END ORDER BY e.o), '[]'::jsonb)
      INTO v_out
      FROM jsonb_array_elements(_dados) WITH ORDINALITY AS e(v, o);
    RETURN v_out;
  END IF;
  IF jsonb_typeof(_dados) <> 'object' THEN
    RETURN v_oc;
  END IF;
  FOR v_k, v_v IN SELECT j.key, j.value FROM jsonb_each(_dados) AS j LOOP
    IF public._auditoria_campo_sensivel(v_t, v_k) THEN
      v_out := v_out || jsonb_build_object(v_k, v_oc);
    ELSIF _nivel = 0
          AND (jsonb_path_exists(v_v, 'strict $.** ? (@.type() == "number")')
               OR jsonb_typeof(v_v) = 'array'
               OR (jsonb_typeof(v_v) = 'object' AND EXISTS (SELECT 1 FROM jsonb_each(v_v) AS e WHERE jsonb_typeof(e.value) IN ('object', 'array'))))
          AND NOT public._auditoria_numjson_ok(_tabela, v_k) THEN
      v_out := v_out || jsonb_build_object(v_k, v_oc);
    ELSIF jsonb_typeof(v_v) = 'object' THEN
      IF v_v <> '{}'::jsonb AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys(v_v) AS k WHERE k NOT IN ('de', 'para')) THEN
        v_x := '{}'::jsonb;
        IF v_v ? 'de' THEN
          v_x := v_x || jsonb_build_object('de', CASE jsonb_typeof(v_v -> 'de')
                                                    WHEN 'object' THEN public._auditoria_dados_mascarados(_tabela, v_v -> 'de', _nivel + 1)
                                                    WHEN 'array' THEN public._auditoria_dados_mascarados(_tabela, v_v -> 'de', _nivel + 1)
                                                    WHEN 'string' THEN to_jsonb(public._auditoria_sem_valor(v_v ->> 'de'))
                                                    ELSE v_v -> 'de' END);
        END IF;
        IF v_v ? 'para' THEN
          v_x := v_x || jsonb_build_object('para', CASE jsonb_typeof(v_v -> 'para')
                                                      WHEN 'object' THEN public._auditoria_dados_mascarados(_tabela, v_v -> 'para', _nivel + 1)
                                                      WHEN 'array' THEN public._auditoria_dados_mascarados(_tabela, v_v -> 'para', _nivel + 1)
                                                      WHEN 'string' THEN to_jsonb(public._auditoria_sem_valor(v_v ->> 'para'))
                                                      ELSE v_v -> 'para' END);
        END IF;
        v_out := v_out || jsonb_build_object(v_k, v_x);
      ELSE
        v_out := v_out || jsonb_build_object(v_k, public._auditoria_dados_mascarados(_tabela, v_v, _nivel + 1));
      END IF;
    ELSIF jsonb_typeof(v_v) = 'array' THEN
      v_out := v_out || jsonb_build_object(v_k, public._auditoria_dados_mascarados(_tabela, v_v, _nivel + 1));
    ELSIF jsonb_typeof(v_v) = 'string' THEN
      v_out := v_out || jsonb_build_object(v_k, to_jsonb(public._auditoria_sem_valor(v_v #>> '{}')));
    ELSE
      v_out := v_out || jsonb_build_object(v_k, v_v);
    END IF;
  END LOOP;
  RETURN v_out;
END
$function$;

-- public._corvo_mapa_permissao() (texto de ANTES = o da 910000, md5 a87d9ea9b4394d0d127f048595b61a4e)
CREATE OR REPLACE FUNCTION public._corvo_mapa_permissao()
 RETURNS TABLE(condicao text, variante text, perna text, pagina text)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT v.condicao, v.variante, v.perna, v.pagina
    FROM (VALUES
      ('categoria_definida', '', 'qualquer', 'criacao_planejamento'),
      ('categoria_definida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('subcategoria1_definida', '', 'qualquer', 'criacao_planejamento'),
      ('subcategoria1_definida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('subcategoria2_definida', '', 'qualquer', 'criacao_planejamento'),
      ('subcategoria2_definida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('estilista_definido', '', 'qualquer', 'criacao_planejamento'),
      ('estilista_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('linha_definida', '', 'qualquer', 'criacao_planejamento'),
      ('linha_definida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('colecao_preenchida', '', 'qualquer', 'criacao_planejamento'),
      ('colecao_preenchida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('subcolecao_preenchida', '', 'qualquer', 'criacao_planejamento'),
      ('subcolecao_preenchida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('lancamento_semana_preenchido', '', 'qualquer', 'criacao_planejamento'),
      ('lancamento_semana_preenchido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('mes_definido', '', 'qualquer', 'criacao_planejamento'),
      ('mes_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('ano_definido', '', 'qualquer', 'criacao_planejamento'),
      ('ano_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('keywords_preenchidas', '', 'qualquer', 'criacao_planejamento'),
      ('keywords_preenchidas', '', 'qualquer', 'criacao_desenvolvimento'),
      ('fornecedor_definido', '', 'qualquer', 'criacao_planejamento'),
      ('fornecedor_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('anexo_croqui', '', 'qualquer', 'criacao_planejamento'),
      ('anexo_croqui', '', 'qualquer', 'criacao_desenvolvimento'),
      ('desenho_tecnico_anexado', '', 'qualquer', 'criacao_planejamento'),
      ('desenho_tecnico_anexado', '', 'qualquer', 'criacao_desenvolvimento'),
      ('anexo_modelo', '', 'qualquer', 'criacao_planejamento'),
      ('anexo_modelo', '', 'qualquer', 'criacao_desenvolvimento'),
      ('fotos_referencia_anexadas', '', 'qualquer', 'criacao_planejamento'),
      ('fotos_referencia_anexadas', '', 'qualquer', 'criacao_desenvolvimento'),
      ('__sheet_compartilhado', '', 'qualquer', 'criacao_planejamento'),
      ('__sheet_compartilhado', '', 'qualquer', 'criacao_desenvolvimento'),
      ('tecido_planejado', '', 'qualquer', 'criacao_desenvolvimento'),
      ('tecido_com_variante', '', 'qualquer', 'criacao_desenvolvimento'),
      ('aviamento_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('insumo_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('grade_preenchida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('grade_todas_variantes', '', 'qualquer', 'criacao_desenvolvimento'),
      ('cad_preenchido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('modelista_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('molde_preenchido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('ref_preenchida', '', 'qualquer', 'criacao_desenvolvimento'),
      ('piloteiro_definido', '', 'qualquer', 'criacao_desenvolvimento'),
      ('data_desenho_tecnico', '', 'qualquer', 'criacao_desenvolvimento'),
      ('data_aprovacao', '', 'qualquer', 'criacao_desenvolvimento'),
      ('ficha_medida_anexada', '', 'qualquer', 'criacao_desenvolvimento'),
      ('enviado_cad', '', 'qualquer', 'criacao_desenvolvimento'),
      ('__sheet_dev', '', 'qualquer', 'criacao_desenvolvimento'),
      ('ordem_criacao_enviada', '', 'qualquer', 'criacao_planejamento'),
      ('data_lancamento_preenchida', '', 'qualquer', 'criacao_planejamento'),
      ('data_lancamento_real_preenchida', '', 'qualquer', 'criacao_planejamento'),
      ('ncm_preenchido', '', 'qualquer', 'criacao_planejamento'),
      ('titulo_pagina_preenchido', '', 'qualquer', 'criacao_planejamento'),
      ('descricao_produto_preenchida', '', 'qualquer', 'criacao_planejamento'),
      ('peso_preenchido', '', 'qualquer', 'criacao_planejamento'),
      ('dimensoes_preenchidas', '', 'qualquer', 'criacao_planejamento'),
      ('skus_gerados', '', 'qualquer', 'criacao_planejamento'),
      ('__sheet_plan', '', 'qualquer', 'criacao_planejamento'),
      ('shooting_feito', '', 'qualquer', 'criacao_planejamento'),
      ('shooting_feito', '', 'qualquer', 'producao_lancamentos'),
      ('lancado', '', 'qualquer', 'criacao_planejamento'),
      ('lancado', '', 'qualquer', 'producao_lancamentos'),
      ('lancado', '', 'ver_qualquer', 'criacao_planejamento'),
      ('preco_venda_preenchido', '', 'todas', 'criacao_planejamento:preco_venda'),
      ('preco_venda_preenchido', '', 'todas', 'criacao_planejamento'),
      ('preco_anterior_preenchido', '', 'todas', 'criacao_planejamento:preco_venda'),
      ('preco_anterior_preenchido', '', 'todas', 'criacao_planejamento'),
      ('preco_atacado_preenchido', '', 'todas', 'criacao_planejamento:preco_atacado'),
      ('preco_atacado_preenchido', '', 'todas', 'criacao_planejamento'),
      ('custo_fechado', '', 'todas', 'criacao_planejamento:fechar_custo'),
      ('custo_fechado', '', 'todas', 'criacao_planejamento'),
      ('preco_varejo_fechado', '', 'todas', 'criacao_planejamento:fechar_preco'),
      ('preco_varejo_fechado', '', 'todas', 'criacao_planejamento'),
      ('preco_atacado_fechado', '', 'todas', 'criacao_planejamento:fechar_preco'),
      ('preco_atacado_fechado', '', 'todas', 'criacao_planejamento'),
      ('lacrado_fechado', '', 'todas', 'criacao_planejamento:fechar_lacrado'),
      ('lacrado_fechado', '', 'todas', 'criacao_planejamento'),
      ('servico_mo_preenchido', '', 'todas', 'criacao_planejamento'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'criacao_planejamento:custos'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'criacao_desenvolvimento:custos'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'producao_terceirizados:precos'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'dashboard_custos'),
      ('servico_mo_preenchido', '', 'ver_qualquer', 'dashboard_comercial'),
      ('servico_aprovado', '', 'qualquer', 'producao_servico_aprovacao'),
      ('servico_mo_decidido', '', 'qualquer', 'producao_servico_aprovacao'),
      ('servico_aprovado', '', 'ver_qualquer', 'criacao_planejamento'),
      ('servico_aprovado', '', 'ver_qualquer', 'criacao_desenvolvimento'),
      ('servico_mo_decidido', '', 'ver_qualquer', 'criacao_planejamento'),
      ('servico_mo_decidido', '', 'ver_qualquer', 'criacao_desenvolvimento'),
      ('peca_teste_aprovada', '', 'qualquer', 'criacao_planejamento:peca_teste'),
      ('enviado_para_pcp', '', 'qualquer', 'producao_explosao'),
      ('separar_enviar_preenchido', '', 'qualquer', 'producao_explosao'),
      ('servico_finalizado', '', 'qualquer', 'producao_terceirizados'),
      ('grade_cortada_lancada', '', 'qualquer', 'producao_terceirizados'),
      ('cq_confirmado', '', 'qualquer', 'producao_cq'),
      ('cq_pos_confirmado', '', 'qualquer', 'producao_cq'),
      ('cq_liberado', '', 'qualquer', 'producao_cq'),
      ('direcionamento_feito', '', 'qualquer', 'producao_direcionamento'),
      ('grade_preenchida', 'revenda', 'qualquer', 'criacao_planejamento'),
      ('grade_preenchida', 'revenda', 'qualquer', 'criacao_desenvolvimento'),
      ('grade_todas_variantes', 'revenda', 'qualquer', 'criacao_planejamento'),
      ('grade_todas_variantes', 'revenda', 'qualquer', 'criacao_desenvolvimento'),
      ('colecao_preenchida', 'sem_otb', 'qualquer', 'criacao_planejamento')
    ) AS v(condicao, variante, perna, pagina)
$function$;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.antes FROM (VALUES
      ('public._obrig_catalogo()', '574aed8ca45f1c9de307cdc6f08c54ba'),
      ('public._obrig_unidades()', '823fddb198294f5bbbc21665b22b400a'),
      ('public._obrig_colunas_efetivas(uuid,boolean,text[])', '58cb369a1e737cc06bd27a8431dbd018'),
      ('public._avaliar_condicoes_kanban_core(uuid,uuid[])', '02b58368012eb56952b701029363ecfa'),
      ('public._obrig_veredito(text[],jsonb,text[],boolean)', '8d3aea7ad9693b0d671a9e07fb5b2bb2'),
      ('public._auditoria_dados_mascarados(text,jsonb,integer)', '178a44acc89ac8fa82e41a2b1d8ea017'),
      ('public._corvo_mapa_permissao()', 'a87d9ea9b4394d0d127f048595b61a4e')
    ) AS x(sig, antes) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND NOT ((r.sig = 'public._obrig_colunas_efetivas(uuid,boolean,text[])' AND v = 'ad46371ef69e69903aad4763288274fa')
                                           OR (r.sig = 'public._obrig_veredito(text[],jsonb,text[],boolean)' AND v = '5f5df9b1948b347bdc75b36f5031e89e')) THEN
      RAISE EXCEPTION 'obrig9996_down_pos: % nao voltou ao texto de antes (md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public._obrig_cond_ref_sku(uuid)') IS NOT NULL OR to_regprocedure('public._obrig_cond_preco_custo(uuid)') IS NOT NULL OR to_regprocedure('public._obrig_cond_cor(uuid,boolean)') IS NOT NULL THEN
    RAISE EXCEPTION 'obrig9996_down_pos: alguma funcao nova ficou' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
