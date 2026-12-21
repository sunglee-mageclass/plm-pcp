-- Deploy D Item 3: Requisitos dos comprados (PA/PI) com TODOS os campos do Sheet + "nao se aplica" no SQL.
--   (1) Helper `public._kanban_cond_na_comprado()` (IMMUTABLE, SECURITY DEFINER, EXECUTE revogado): lista exata
--       das 7 condicoes inexistentes em produtos comprados (`origem IN ('revenda', 'importado')`), espelho de
--       `REVENDA_COND_NA` em `src/lib/kanban-condicoes.ts`.
--   (2) `public._avaliar_condicoes_kanban_core(uuid, uuid[])`: acrescenta as 23 novas condicoes do Sheet (total 61)
--       e forca `true` ("nao se aplica") para todas as chaves de `_kanban_cond_na_comprado()` quando
--       `coalesce(m.origem, 'interno') IN ('revenda', 'importado')` (mesmo padrao de `_kanban_cond_na(tenant)`).
--   (3) `public._corvo_mapa_permissao()`: mapeia as 23 novas condicoes em espelho 1:1 com `src/lib/corvo/permissao.ts`.
--   (4) Gatilhos de fila do Kanban Automatico:
--       - `trg_kanban_fila_upd_campos_d` em `public.modelos` (AFTER UPDATE OF colunas novas);
--       - `trg_kanban_fila_{ins,upd,del}` em `public.modelo_skus`, `public.modelo_etiquetas`,
--         `public.produtos_acabados` e `public.produtos_importados` (EXECUTE FUNCTION `public.fn_kanban_fila_por_modelo()`).
-- ============================== TRAVA / HORARIO ==============================
-- CREATE TRIGGER pega SHARE ROW EXCLUSIVE breve em `modelos`, `modelo_skus`, `modelo_etiquetas`,
-- `produtos_acabados` e `produtos_importados` (lock_timeout 1500ms, 3 tentativas; 55P03 = nada mudou, rode de novo).
-- Nao toca auth/storage/realtime.
-- Idempotente (aceita reaplicacao tanto ativa quanto apos _down ou _down_drop).
-- Ordem: aplicar DEPOIS da Deploy C (`20261231840000`) e ANTES do site do Deploy D.
-- Volta: `supabase/rollback/20261231910000_requisitos_kanban_todos_campos_pa_pi_down.sql` (so catalogo, sem trava)
-- e opcional `20261231910000_requisitos_kanban_todos_campos_pa_pi_down_drop.sql` (horario calmo).
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regprocedure('public._sku_fornecedor_modelo(uuid)') IS NULL THEN
    RAISE EXCEPTION 'req910_dep: public._sku_fornecedor_modelo(uuid) ausente' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_kanban_fila_modelo()') IS NULL
     OR to_regprocedure('public.fn_kanban_fila_por_modelo()') IS NULL THEN
    RAISE EXCEPTION 'req910_dep: funcoes de fila do kanban ausentes' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._avaliar_condicoes_kanban_core(uuid,uuid[])', '440083140abc08d6b07726518a35f714', '02b58368012eb56952b701029363ecfa'),
      ('public._corvo_mapa_permissao()', 'de4777887b0c2c383768f1126f79a1d7', 'a87d9ea9b4394d0d127f048595b61a4e')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'req910_dep: % ausente', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'req910_dep: % com texto desconhecido (md5 %)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._kanban_cond_na_comprado()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- [deploy-d item 3] condicoes do kanban que NAO se aplicam a produtos comprados
  -- (origem IN ('revenda', 'importado')) -> forcadas como true em _avaliar_condicoes_kanban_core.
  -- ESPELHO EXATO de REVENDA_COND_NA em src/lib/kanban-condicoes.ts (anti-drift).
  SELECT ARRAY[
    'tecido_planejado',
    'tecido_com_variante',
    'grade_todas_variantes',
    'cad_preenchido',
    'enviado_cad',
    'grade_cortada_lancada',
    'molde_preenchido'
  ]::text[]
$function$;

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

REVOKE EXECUTE ON FUNCTION public._kanban_cond_na_comprado() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._kanban_cond_na_comprado() TO service_role;
REVOKE EXECUTE ON FUNCTION public._avaliar_condicoes_kanban_core(uuid,uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._avaliar_condicoes_kanban_core(uuid,uuid[]) TO service_role;
REVOKE EXECUTE ON FUNCTION public._corvo_mapa_permissao() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._corvo_mapa_permissao() TO service_role;

DO $ddl$
DECLARE
  i int;
  tab text;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_trigger
                      WHERE tgrelid = 'public.modelos'::regclass
                        AND tgname = 'trg_kanban_fila_upd_campos_d'
                        AND NOT tgisinternal) THEN
        CREATE TRIGGER trg_kanban_fila_upd_campos_d
          AFTER UPDATE OF
            colecao_id, subcolecao, semana, mes_id, ano_id,
            ncm, titulo_pagina, keywords, descricao_produto,
            peso_kg, comprimento_cm, largura_cm, altura_cm,
            lacrado, molde, ref,
            preco_atacado, preco_anterior,
            custo_fechado_em, preco_varejo_fechado_em, preco_atacado_fechado_em,
            fotos_referencia
          ON public.modelos
          FOR EACH ROW
          WHEN (
            old.colecao_id IS DISTINCT FROM new.colecao_id OR
            old.subcolecao IS DISTINCT FROM new.subcolecao OR
            old.semana IS DISTINCT FROM new.semana OR
            old.mes_id IS DISTINCT FROM new.mes_id OR
            old.ano_id IS DISTINCT FROM new.ano_id OR
            old.ncm IS DISTINCT FROM new.ncm OR
            old.titulo_pagina IS DISTINCT FROM new.titulo_pagina OR
            old.keywords IS DISTINCT FROM new.keywords OR
            old.descricao_produto IS DISTINCT FROM new.descricao_produto OR
            old.peso_kg IS DISTINCT FROM new.peso_kg OR
            old.comprimento_cm IS DISTINCT FROM new.comprimento_cm OR
            old.largura_cm IS DISTINCT FROM new.largura_cm OR
            old.altura_cm IS DISTINCT FROM new.altura_cm OR
            old.lacrado IS DISTINCT FROM new.lacrado OR
            old.molde IS DISTINCT FROM new.molde OR
            old.ref IS DISTINCT FROM new.ref OR
            old.preco_atacado IS DISTINCT FROM new.preco_atacado OR
            old.preco_anterior IS DISTINCT FROM new.preco_anterior OR
            old.custo_fechado_em IS DISTINCT FROM new.custo_fechado_em OR
            old.preco_varejo_fechado_em IS DISTINCT FROM new.preco_varejo_fechado_em OR
            old.preco_atacado_fechado_em IS DISTINCT FROM new.preco_atacado_fechado_em OR
            old.fotos_referencia IS DISTINCT FROM new.fotos_referencia
          )
          EXECUTE FUNCTION public.fn_kanban_fila_modelo();
      END IF;

      FOREACH tab IN ARRAY ARRAY['modelo_skus', 'modelo_etiquetas', 'produtos_acabados', 'produtos_importados'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_trigger
                        WHERE tgrelid = format('public.%I', tab)::regclass
                          AND tgname = 'trg_kanban_fila_ins'
                          AND NOT tgisinternal) THEN
          EXECUTE format(
            'CREATE TRIGGER trg_kanban_fila_ins AFTER INSERT ON public.%I REFERENCING NEW TABLE AS novas FOR EACH STATEMENT EXECUTE FUNCTION public.fn_kanban_fila_por_modelo()',
            tab
          );
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger
                        WHERE tgrelid = format('public.%I', tab)::regclass
                          AND tgname = 'trg_kanban_fila_upd'
                          AND NOT tgisinternal) THEN
          EXECUTE format(
            'CREATE TRIGGER trg_kanban_fila_upd AFTER UPDATE ON public.%I REFERENCING OLD TABLE AS antigas NEW TABLE AS novas FOR EACH STATEMENT EXECUTE FUNCTION public.fn_kanban_fila_por_modelo()',
            tab
          );
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger
                        WHERE tgrelid = format('public.%I', tab)::regclass
                          AND tgname = 'trg_kanban_fila_del'
                          AND NOT tgisinternal) THEN
          EXECUTE format(
            'CREATE TRIGGER trg_kanban_fila_del AFTER DELETE ON public.%I REFERENCING OLD TABLE AS antigas FOR EACH STATEMENT EXECUTE FUNCTION public.fn_kanban_fila_por_modelo()',
            tab
          );
        END IF;
      END LOOP;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'req910: nao consegui a trava das tabelas em 3 tentativas - nada mudou' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$ddl$;

DO $pos$
DECLARE
  r record;
  v text;
  tab text;
  tgn text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'public.modelos'::regclass
                    AND tgname = 'trg_kanban_fila_upd_campos_d'
                    AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'req910_pos: gatilho trg_kanban_fila_upd_campos_d ausente' USING ERRCODE = 'P0001';
  END IF;
  FOREACH tab IN ARRAY ARRAY['modelo_skus', 'modelo_etiquetas', 'produtos_acabados', 'produtos_importados'] LOOP
    FOREACH tgn IN ARRAY ARRAY['trg_kanban_fila_ins', 'trg_kanban_fila_upd', 'trg_kanban_fila_del'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_trigger
                      WHERE tgrelid = format('public.%I', tab)::regclass
                        AND tgname = tgn
                        AND NOT tgisinternal) THEN
        RAISE EXCEPTION 'req910_pos: gatilho % em public.% ausente', tgn, tab USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._kanban_cond_na_comprado()', '1ddaf21ac003082d2f10c74cc1de3598'),
      ('public._avaliar_condicoes_kanban_core(uuid,uuid[])', '02b58368012eb56952b701029363ecfa'),
      ('public._corvo_mapa_permissao()', 'a87d9ea9b4394d0d127f048595b61a4e')
    ) AS x(sig, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v <> r.depois THEN
      RAISE EXCEPTION 'req910_pos: % md5 inesperado (%)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', r.sig, 'EXECUTE')
       OR has_function_privilege('authenticated', r.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'req910_pos: ACL incorreta em %', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
