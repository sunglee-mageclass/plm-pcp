-- Equipe do modelo DINAMICA (Cronograma & Pilotos) - Task 3: o kanban conta modelista/piloteiro pela FILHA e perde data_piloto1/2/3.
--   * _avaliar_condicoes_kanban_core (a funcao viva da condicao do kanban, ultima redefinicao 20261129140000):
--       - 'modelista_definido'  = EXISTS (modelo_colaboradores com tipo = 'modelista')   (era m.modelista_id is not null)
--       - 'piloteiro_definido'  = EXISTS (modelo_colaboradores com tipo = 'piloteiro')   (era piloteiro1/2/3_id is not null)
--       DECISAO DO DONO: conta PELO TIPO, SEM exigir colaborador_id - basta a linha do tipo existir.
--       - REMOVE as chaves 'data_piloto1', 'data_piloto2', 'data_piloto3' do mapa (o catalogo TS perde as 3 no mesmo commit; anti-drift
--         tests/integration/kanban-condicoes.test.ts). 'data_desenho_tecnico' e 'data_aprovacao' FICAM (leem modelos).
--   * Texto novo = pg_functiondef VIVO + SO essas trocas (diff-validado). Assinatura, SECURITY DEFINER, search_path e ACL
--     (postgres + service_role; sem PUBLIC/anon/authenticated) inalterados - CREATE OR REPLACE preserva o ACL.
-- md5 de ANTES: a95b92f0020667c4e1d38cc771d49212 | md5 de DEPOIS: f4fc9d32a9dba7a0e45eb6d3a82b202a
-- Requisito de configuracao: condicao 'data_piloto1..3' ja gravada em tenant_config.kanban_requisitos / revenda_kanban_requisitos passa a ser
--   chave desconhecida pelo avaliador (a tela/guard devem ignorar chave fora do catalogo; ver relatorio da Task 3).
-- Banco ANTES do site: site velho + banco novo = condicao data_pilotoN some do mapa da RPC (lida como nao-satisfeita pelo site velho).
-- Volta: supabase/rollback/20261203120000_kanban_colaboradores_down.sql (devolve o corpo anterior; recusa se o vivo nao for o 'depois').
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guard$
DECLARE v_md5 text;
BEGIN
  IF to_regclass('public.modelo_colaboradores') IS NULL THEN
    RAISE EXCEPTION 'kanban_colaboradores: tabela modelo_colaboradores ausente (aplique 20261203100000 antes)' USING ERRCODE = 'P0001';
  END IF;
  v_md5 := md5(pg_get_functiondef('public._avaliar_condicoes_kanban_core(uuid,uuid[])'::regprocedure));
  IF v_md5 <> 'a95b92f0020667c4e1d38cc771d49212' THEN
    RAISE EXCEPTION 'kanban_colaboradores: _avaliar_condicoes_kanban_core divergente do esperado (md5 %) - nada foi gravado', v_md5 USING ERRCODE = 'P0001';
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION public._avaliar_condicoes_kanban_core(_tenant uuid, _ids uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_object_agg(m.id::text, jsonb_build_object(
    -- Planejamento
    'categoria_definida', m.categoria_principal_id is not null,
    'subcategoria1_definida', m.subcategoria1_id is not null,
    'subcategoria2_definida', m.subcategoria2_id is not null,
    'estilista_definido', m.estilista_id is not null,
    'linha_definida', m.linha_id is not null,
    'colecao_preenchida', (coalesce(btrim(m.colecao),'') <> '' OR m.colecao_id IS NOT NULL),  -- [modularidade P12] texto OU colecao do OTB
    'tecido_planejado', coalesce(array_length(m.tecidos_planejados, 1), 0) > 0,
    'ordem_criacao_enviada', coalesce(m.ordem_criacao_enviada, false),
    'preco_venda_preenchido', coalesce(m.preco_venda, 0) > 0,
    'data_lancamento_preenchida', m.data_lancamento is not null,
    'lancado', coalesce(m.lancado, false),
    -- Desenvolvimento
    'modelista_definido', exists (select 1 from public.modelo_colaboradores mc where mc.modelo_id = m.id and mc.tipo = 'modelista'),  -- [equipe dinamica] conta pelo TIPO, sem exigir colaborador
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
    'anexo_croqui', coalesce(m.croqui_url, '') <> '',
    'desenho_tecnico_anexado', coalesce(m.desenho_tecnico_url, '') <> '',
    'anexo_modelo', coalesce(array_length(m.fotos_modelo, 1), 0) > 0,
    'ficha_medida_anexada', coalesce(m.ficha_medida_url, '') <> '',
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
    -- Enviado para PCP = saiu da Explosão (cad.enviado_corte). Revenda satisfaz ao Enviar para PCP.
    'enviado_para_pcp', exists (select 1 from cad c where c.modelo_id = m.id and coalesce(c.enviado_corte, false)),
    -- Separar/Enviar preenchido: metragem (tecido) OU qtd a separar (aviamento) OU qtd a enviar
    -- (etiqueta/insumo) > 0 na Explosão. Revenda tem etiqueta (cad_etiquetas) → satisfaz por ela.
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
    -- Produção / Serviços
    'servico_aprovado', coalesce(m.custo_terceirizados_aprovado, false),
    -- Variantes de gatilho de "Aprovação de custo" (Fase 3B): olham DIRETO modelo_servico_mo.
    -- DECIDIDO: nenhuma linha pendente (aprovado IS NULL). Vacuosamente true sem linhas
    -- (paridade com servico_aprovado). PREENCHIDO: ≥1 linha com valor > 0 (false sem linhas).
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
             or not public._peca_teste_aprovada(pm.id, pm.categoria_terceirizado_id, pm.empresa_id))),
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
  ) || z.na), '{}'::jsonb)
  from modelos m
  -- [modularidade P-254 A] condicao cujo modulo a LOJA nao tem "nao se aplica" = satisfeita (derivacao, cascata, guarda,
  -- previa e a tela leem este mapa). Mapa: _kanban_cond_modulos() (espelho de `requer` no catalogo TS).
  cross join (select public._kanban_cond_na(_tenant) as na) z
  where m.tenant_id = _tenant and m.id = any(_ids);
$function$;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef('public._avaliar_condicoes_kanban_core(uuid,uuid[])'::regprocedure)) <> 'f4fc9d32a9dba7a0e45eb6d3a82b202a' THEN
    RAISE EXCEPTION 'kanban_colaboradores: pos-condicao - _avaliar_condicoes_kanban_core nao ficou com o texto esperado' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
