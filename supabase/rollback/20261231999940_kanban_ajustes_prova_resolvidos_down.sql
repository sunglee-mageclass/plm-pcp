-- Volta (FREIO) da 20261231999940_kanban_ajustes_prova_resolvidos: devolve as 2 funcoes ao texto de ANTES (o que a 999600 deixou). NENHUM dado muda e NENHUM gatilho e tocado (os 3 gatilhos de fila e o de auditoria de public.modelo_prova_comentarios ficam no lugar
-- e nao fazem mal: a fila so reavalia um card a mais e a auditoria segue gravando autor e hora). Sem trava de tabela: so catalogo. Idempotente (aceita o texto de ANTES ou o de DEPOIS). Para apagar os gatilhos: o _down_drop, em horario calmo.
-- ATENCAO (por que existe a recusa abaixo): sem a chave no mapa o avaliador deixa de devolver `ajustes_prova_resolvidos`, e a coluna do kanban que a EXIGE passa a travar TODO card dessa loja (chave ausente = nao cumprida): com o kanban automatico os cards recuam em massa.
-- Por isso o _down RECUSA (P0001) enquanto alguma loja citar a chave em kanban_requisitos, revenda_kanban_requisitos, kanban_requisitos_excecoes ou explosao_requisitos (esta ultima: o envio a Explosao recusa chave ausente do mapa e a loja ficaria presa).
-- ORDEM DA VOLTA COMUM COM LOJA USANDO A CHAVE: o Passo 0 da volta CONTA as lojas que citam a chave nessas 4 colunas. Se houver alguma: ANTES de voltar o SITE, tire o requisito no site NOVO (Config da Loja); outra saida e deixar a 999940 VIVA (o site 71o funciona com ela).
-- Depois de voltar o SITE nao da mais para tirar: o editor do 71o nao desenha a chave e a preserva ao salvar.
-- O override NUNCA serve para uma volta comum (a chave sai do mapa e os cards da loja recuam em massa). Unica excecao: `psql -c "SET app.confirmo_volta_ajustes_prova='sim'" -f <este arquivo>` (SET de SESSAO no mesmo psql do -f: o arquivo tem o proprio BEGIN e um SET LOCAL antes dele nao vale), SO para soltar
-- e religar o freio dos obrigatorios (994000 -> 998600 -> 999500 -> 999600), reaplicando a 999940 LOGO EM SEGUIDA (a janela entre as duas faz os cards desses requisitos recuarem por pouco tempo). Roteiro: override -> 999940_down -> freio/999600 -> 999940.
-- LIFO: SITE -> ESTE -> (_down_drop) -> so entao o _down da 999600 / da 910000 (que recusam com a 999940 viva).
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- md5 (pg_get_functiondef): public._avaliar_condicoes_kanban_core(uuid,uuid[])  DEPOIS 4cec046d62c3ec08075ca189ed7729e5 -> ANTES bd6b4dcc35ccde8e0d3981f97f341f93;  public._corvo_mapa_permissao()  DEPOIS 9d11060ebcc2a37dfa5e5f76b6d9336a -> ANTES e898ff8e56a713f43c57f321d782c492.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public._avaliar_condicoes_kanban_core(uuid,uuid[])', 'bd6b4dcc35ccde8e0d3981f97f341f93', '4cec046d62c3ec08075ca189ed7729e5'),
      ('public._corvo_mapa_permissao()', 'e898ff8e56a713f43c57f321d782c492', '9d11060ebcc2a37dfa5e5f76b6d9336a')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'posf9994_down: % ausente', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'posf9994_down: % com texto inesperado (md5 %) - ha outra mudanca por cima; nada foi alterado', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- a chave sai do mapa: loja que a exige (requisitos, revenda, excecoes ou requisitos da Explosao, qualquer nivel do jsonb) teria a coluna travando todo card e o envio a Explosao recusado -> RECUSA (volta comum: ver o cabecalho; o override e so do roteiro do freio dos obrigatorios),
  -- salvo a confirmacao explicita de quem vai religar a 999940 logo em seguida
  IF coalesce(current_setting('app.confirmo_volta_ajustes_prova', true), '') <> 'sim' THEN
    SELECT string_agg(coalesce(t.nome, '?') || ' (' || tc.tenant_id::text || ')', ', ' ORDER BY tc.tenant_id) INTO v
      FROM public.tenant_config tc LEFT JOIN public.tenants t ON t.id = tc.tenant_id
     WHERE coalesce(tc.kanban_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%'
        OR coalesce(tc.revenda_kanban_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%'
        OR coalesce(tc.kanban_requisitos_excecoes::text, '') LIKE '%"ajustes_prova_resolvidos"%'
        OR coalesce(tc.explosao_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%';
    IF v IS NOT NULL THEN
      RAISE EXCEPTION 'posf9994_down: ajustes_prova_resolvidos em uso em %; deixe a 999940 viva (o site 71o funciona com ela) ou tire o requisito no site NOVO antes de voltar o site (depois de voltar o site a chave nao sai mais pela Config da Loja); o override app.confirmo_volta_ajustes_prova so serve ao roteiro do freio dos obrigatorios, nunca a uma volta comum', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  PERFORM set_config('app.posf9994_acl', (SELECT coalesce(string_agg(p.proname || ':' || coalesce(p.proacl::text, ''), ';' ORDER BY p.proname), '')
                       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_avaliar_condicoes_kanban_core', '_corvo_mapa_permissao'])), true);
END
$guarda$;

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
  ) || z.na || case when coalesce(m.origem, 'interno') in ('revenda', 'importado') then c_na.na else '{}'::jsonb end
    -- [obrig 999600] as 4 condicoes dos campos obrigatorios que a Integracao tambem exige: so quando a loja as liberou (lista do super admin), porque cada uma custa uma leitura por card; fora disso a chave nem aparece
    || (case when 'ref_sku_definidos' = any (op.campos) then jsonb_build_object('ref_sku_definidos', public._obrig_cond_ref_sku(m.id)) else '{}'::jsonb end)
    || (case when 'preco_custo_calculado' = any (op.campos) then jsonb_build_object('preco_custo_calculado', public._obrig_cond_preco_custo(m.id)) else '{}'::jsonb end)
    || (case when 'cor_base_definida' = any (op.campos) then jsonb_build_object('cor_base_definida', public._obrig_cond_cor(m.id, false)) else '{}'::jsonb end)
    || (case when 'cor_apelido_definida' = any (op.campos) then jsonb_build_object('cor_apelido_definida', public._obrig_cond_cor(m.id, true)) else '{}'::jsonb end)
  )), '{}'::jsonb)
  from modelos m
  -- [modularidade P-254 A] condicao cujo modulo a LOJA nao tem "nao se aplica" = satisfeita (derivacao, cascata, guarda,
  -- previa e a tela leem este mapa). Mapa: _kanban_cond_modulos() (espelho de `requer` no catalogo TS).
  cross join (select public._kanban_cond_na(_tenant) as na) z
  -- [deploy-d item 3] condicao inexistente em produtos comprados (PA/PI) "nao se aplica" = satisfeita.
  cross join (select coalesce(jsonb_object_agg(k, true), '{}'::jsonb) as na from unnest(public._kanban_cond_na_comprado()) as k) c_na
  -- [obrig 999600] as chaves que a loja liberou em tenant_config_obrig_permitidos
  cross join (select coalesce((select p.campos from public.tenant_config_obrig_permitidos p where p.tenant_id = _tenant), '{}'::text[]) as campos) op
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
      ('colecao_preenchida', 'sem_otb', 'qualquer', 'criacao_planejamento'),
      ('ref_sku_definidos', '', 'qualquer', 'criacao_planejamento'),
      ('ref_sku_definidos', '', 'qualquer', 'criacao_desenvolvimento'),
      ('preco_custo_calculado', '', 'todas', 'criacao_planejamento'),
      ('preco_custo_calculado', '', 'ver_qualquer', 'criacao_planejamento:custos'),
      ('preco_custo_calculado', '', 'ver_qualquer', 'criacao_desenvolvimento:custos'),
      ('preco_custo_calculado', '', 'ver_qualquer', 'producao_terceirizados:precos'),
      ('preco_custo_calculado', '', 'ver_qualquer', 'dashboard_custos'),
      ('preco_custo_calculado', '', 'ver_qualquer', 'dashboard_comercial'),
      ('cor_base_definida', '', 'qualquer', 'cadastro_tecidos'),
      ('cor_apelido_definida', '', 'qualquer', 'cadastro_tecidos'),
      ('cor_base_definida', 'revenda', 'qualquer', 'criacao_produto_acabado'),
      ('cor_base_definida', 'revenda', 'qualquer', 'criacao_produto_importado'),
      ('cor_apelido_definida', 'revenda', 'qualquer', 'criacao_produto_acabado'),
      ('cor_apelido_definida', 'revenda', 'qualquer', 'criacao_produto_importado')
    ) AS v(condicao, variante, perna, pagina)
$function$;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.antes FROM (VALUES
      ('public._avaliar_condicoes_kanban_core(uuid,uuid[])', 'bd6b4dcc35ccde8e0d3981f97f341f93'),
      ('public._corvo_mapa_permissao()', 'e898ff8e56a713f43c57f321d782c492')
    ) AS x(sig, antes) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'posf9994_down_pos: % md5 inesperado (%)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT coalesce(string_agg(p.proname || ':' || coalesce(p.proacl::text, ''), ';' ORDER BY p.proname), '')
                       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_avaliar_condicoes_kanban_core', '_corvo_mapa_permissao'])) IS DISTINCT FROM current_setting('app.posf9994_acl', true) THEN
    RAISE EXCEPTION 'posf9994_down_pos: o ACL das 2 funcoes mudou' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
