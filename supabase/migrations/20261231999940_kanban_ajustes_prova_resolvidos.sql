-- KANBAN: requisito "Ajustes resolvidos" (pos-F, Task 1) - nova condicao `ajustes_prova_resolvidos` (a 62a do catalogo, modulo Desenvolvimento, secao "Ajustes na Prova"). Nenhuma tabela nem coluna muda.
-- O QUE FAZ: o avaliador do kanban passa a devolver `ajustes_prova_resolvidos` = NAO existe fio de topo (parent_id nulo) com resolvido = false em public.modelo_prova_comentarios para o card. Card sem nenhum comentario passa; resposta aberta
--   sob fio resolvido NAO conta (so o fio de topo se resolve: a RPC prova_resolver so mexe em parent_id nulo). Produto comprado (revenda/importado) NAO e "nao se aplica": com fio aberto a condicao e false, como no interno.
--   Sem `requer` de modulo. NAO entra em _kanban_cond_na_comprado() nem no catalogo dos campos obrigatorios. Cada item e o minimo sobre o texto de hoje:
--   (1) _avaliar_condicoes_kanban_core(uuid,uuid[]): +1 chave no 2o jsonb_build_object (bloco Desenvolvimento passa a 18 chaves; o comentario passa a "27 chaves (54 args)").
--   (2) _corvo_mapa_permissao(): +1 linha ('ajustes_prova_resolvidos', '', 'qualquer', 'criacao_desenvolvimento') - quem resolve e quem EDITA o Desenvolvimento (prova_resolver exige essa pagina).
--   (3) 3 gatilhos de fila em public.modelo_prova_comentarios (trg_kanban_fila_ins / _upd / _del, por STATEMENT, tabelas de transicao novas/antigas, funcao public.fn_kanban_fila_por_modelo() que ja existe):
--       sem eles o kanban automatico nao reavalia o card quando alguem comenta, resolve, reabre ou exclui um ajuste (hoje a tabela so tem trg_colab_bump, e o bump de modelos.rev nao enfileira).
--       Cada gatilho so e criado SE NAO EXISTIR (confere pg_trigger); um gatilho de mesmo nome com OUTRA forma (outra funcao, outro tipo, desligado) recusa a ida. A ida NUNCA apaga gatilho (o apagar fica so no _down_drop).
--   (4) 1 gatilho de AUDITORIA na mesma tabela (audit_modelo_prova_comentarios: AFTER INSERT OR UPDATE OR DELETE, por LINHA, funcao padrao public.fn_audit(), o mesmo molde de audit_<tabela> das outras): comentar, resolver, reabrir e excluir um ajuste
--       passam a deixar AUTOR e hora na Auditoria (regra do dono: toda acao deixa autor e hora; ate aqui a exclusao de um fio aberto passava sem rastro e, com este requisito, ela faz o card andar). Mesma regra de criacao: so SE NAO EXISTIR, outra forma recusa, nunca DROP na ida.
--       Nenhum catalogo de rotulo muda: a area ja sai por prefixo (planejamento), o verbo e generico e o nome da entidade e o da tabela, como nas tabelas mural_*.
-- EFEITO NA PRODUCAO: nenhum card muda de lugar por causa desta migration (nenhuma loja tem o requisito configurado). Quem configurar `ajustes_prova_resolvidos` numa coluna com o kanban automatico ligado vera cards com ajuste aberto
--   recuarem (a previa do recalculo mostra antes). No modo manual o servidor nao exige requisito (regra P-234): vale so na tela.
-- JANELA DO DEPLOY: qualquer horario (2 CREATE OR REPLACE + 4 CREATE TRIGGER, que pega SHARE ROW EXCLUSIVE breve em public.modelo_prova_comentarios; lock_timeout 1500 ms, 3 tentativas; 55P03 = nada mudou, repetir). Nao toca auth/storage/realtime.
-- DEPENDE DE: 999600 (o texto de ANTES das 2 funcoes e o que ela deixou) e de fn_kanban_fila_por_modelo / _kanban_enfileirar / _kanban_cond_na_comprado / prova_resolver / fn_audit existentes. Ordem: ... -> 999600 -> 999930 -> 999940 -> SITE (banco ANTES do site: o site novo conhece a chave).
-- LIFO COM A 999600 (IMPORTANTE): com ESTA viva, o _down da 999600 e o da 910000 RECUSAM (texto desconhecido nas 2 funcoes) e a IDA da 999600 tambem (a guarda dela so aceita o ANTES ou o DEPOIS dela). Soltar o freio dos obrigatorios
--   (994000 -> 998600 -> 999500 -> 999600) depois desta exige desfazer ESTA antes (999940_down) e aplica-la de novo no fim. Nao ha edicao da 999600.
-- VOLTA: supabase/rollback/20261231999940_kanban_ajustes_prova_resolvidos_down.sql (FREIO: devolve as 2 funcoes ao texto de ANTES; os 4 gatilhos ficam no lugar e nao fazem mal: a fila so reavalia um card a mais e a auditoria segue gravando).
--   ATENCAO: sem a chave no mapa, o avaliador deixa de devolve-la e a coluna do kanban que a EXIGE passa a travar TODO card dessa loja (chave ausente = nao cumprida) e o kanban automatico faz os cards recuarem em massa. Por isso o _down RECUSA enquanto alguma loja
--   citar `ajustes_prova_resolvidos` em kanban_requisitos, revenda_kanban_requisitos, kanban_requisitos_excecoes ou explosao_requisitos.
--   ORDEM DA VOLTA COMUM COM LOJA USANDO A CHAVE: o Passo 0 da volta CONTA as lojas que citam a chave nessas 4 colunas. Se houver alguma: ANTES de voltar o SITE, tire o requisito no site NOVO (Config da Loja); outra saida e deixar esta migration VIVA (o site 71o funciona com ela).
--   Depois de voltar o SITE nao da mais para tirar: o editor do 71o nao desenha a chave e a preserva ao salvar.
--   O override `psql -c "SET app.confirmo_volta_ajustes_prova='sim'" -f <o _down>` NUNCA serve para uma volta comum (a chave sai do mapa e os cards da loja recuam em massa): e so do roteiro de soltar e religar o freio dos obrigatorios, reaplicando esta logo em seguida (SET de sessao no mesmo psql do -f: o arquivo tem o proprio BEGIN).
--   Depois, em horario calmo e opcional, supabase/rollback/20261231999940_kanban_ajustes_prova_resolvidos_down_drop.sql (o UNICO arquivo que apaga os 4 gatilhos; trava auth/storage ate o COMMIT). LIFO: SITE -> _down -> (_down_drop). Com esta viva o _down_drop RECUSA.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._avaliar_condicoes_kanban_core(uuid,uuid[])
--       ANTES  bd6b4dcc35ccde8e0d3981f97f341f93 (a da 999600)
--       DEPOIS 4cec046d62c3ec08075ca189ed7729e5
--   public._corvo_mapa_permissao()
--       ANTES  e898ff8e56a713f43c57f321d782c492 (a da 999600)
--       DEPOIS 9d11060ebcc2a37dfa5e5f76b6d9336a
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  tg pg_trigger%ROWTYPE;
  v text;
BEGIN
  IF to_regprocedure('public.fn_kanban_fila_por_modelo()') IS NULL OR to_regprocedure('public._kanban_enfileirar(uuid[])') IS NULL
     OR to_regprocedure('public._kanban_cond_na_comprado()') IS NULL OR to_regprocedure('public.prova_resolver(uuid,boolean)') IS NULL
     OR to_regprocedure('public.fn_audit()') IS NULL THEN
    RAISE EXCEPTION 'posf9994_dep: faltam funcoes do kanban (fila, enfileirar, nao se aplica dos comprados), a RPC da prova ou o gatilho padrao da Auditoria (fn_audit) - aplique antes as migrations delas' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.modelo_prova_comentarios') IS NULL
     OR (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'modelo_prova_comentarios' AND c.column_name IN ('modelo_id', 'parent_id', 'resolvido')) <> 3 THEN
    RAISE EXCEPTION 'posf9994_dep: a tabela public.modelo_prova_comentarios (modelo_id, parent_id, resolvido) nao existe como esperado' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public._avaliar_condicoes_kanban_core(uuid,uuid[])', 'bd6b4dcc35ccde8e0d3981f97f341f93', '4cec046d62c3ec08075ca189ed7729e5'),
      ('public._corvo_mapa_permissao()', 'e898ff8e56a713f43c57f321d782c492', '9d11060ebcc2a37dfa5e5f76b6d9336a')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'posf9994_dep: % nao existe - aplique antes a migration que a cria', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = split_part(split_part(r.sig, '.', 2), '(', 1)) <> 1 THEN
      RAISE EXCEPTION 'posf9994_fn: ha sobrecarga estranha de % - confira antes de aplicar', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'posf9994_fn: % com texto inesperado (md5 %) - ha outra mudanca por cima da 999600; nada foi alterado', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('trg_kanban_fila_ins', 4, NULL::text, 'novas', 'public.fn_kanban_fila_por_modelo()'),
      ('trg_kanban_fila_upd', 16, 'antigas', 'novas', 'public.fn_kanban_fila_por_modelo()'),
      ('trg_kanban_fila_del', 8, 'antigas', NULL::text, 'public.fn_kanban_fila_por_modelo()'),
      ('audit_modelo_prova_comentarios', 29, NULL::text, NULL::text, 'public.fn_audit()')
    ) AS x(nome, tipo, velha, nova, funcao) LOOP
    SELECT t.* INTO tg FROM pg_trigger t
     WHERE t.tgrelid = 'public.modelo_prova_comentarios'::regclass AND t.tgname = r.nome AND NOT t.tgisinternal;
    IF NOT FOUND THEN
      NULL; -- ausente: a ida o cria
    ELSIF tg.tgfoid IS DISTINCT FROM to_regprocedure(r.funcao)
       OR tg.tgtype IS DISTINCT FROM r.tipo
       OR tg.tgenabled IS DISTINCT FROM 'O'
       OR tg.tgoldtable IS DISTINCT FROM r.velha
       OR tg.tgnewtable IS DISTINCT FROM r.nova
       OR tg.tgqual IS NOT NULL
       OR tg.tgnargs <> 0
       OR tg.tgattr::text <> '' THEN
      RAISE EXCEPTION 'posf9994_gat: o gatilho % ja existe em public.modelo_prova_comentarios com outra forma (funcao, tipo, tabelas de transicao ou desligado) - confira antes de aplicar', r.nome USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- o ACL de hoje das 2 funcoes, para conferir que nao mudou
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
    -- Desenvolvimento (18 chaves) + CAD (1) + Explosao (2) + Servicos (2) + CQ (3) + Direcionamento (1) = 27 chaves (54 args)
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
    -- ajustes da prova: nenhum fio de topo (parent_id nulo) em aberto; card sem comentario passa; resposta aberta sob fio resolvido nao conta (o mesmo criterio do contador do Desenvolvimento)
    'ajustes_prova_resolvidos', not exists (select 1 from public.modelo_prova_comentarios pc where pc.modelo_id = m.id and pc.parent_id is null and not pc.resolvido),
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
      ('ajustes_prova_resolvidos', '', 'qualquer', 'criacao_desenvolvimento'),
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

-- o ACL das 2 funcoes nao muda (CREATE OR REPLACE o preserva); a pos-condicao confere.

DO $ddl$
DECLARE
  i int;
  r record;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      FOR r IN SELECT * FROM (VALUES
      ('trg_kanban_fila_ins'),
      ('trg_kanban_fila_upd'),
      ('trg_kanban_fila_del'),
      ('audit_modelo_prova_comentarios')
        ) AS x(nome) LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_trigger
                        WHERE tgrelid = 'public.modelo_prova_comentarios'::regclass
                          AND tgname = r.nome
                          AND NOT tgisinternal) THEN
          IF r.nome = 'trg_kanban_fila_ins' THEN
            CREATE TRIGGER trg_kanban_fila_ins AFTER INSERT ON public.modelo_prova_comentarios REFERENCING NEW TABLE AS novas FOR EACH STATEMENT EXECUTE FUNCTION public.fn_kanban_fila_por_modelo();
          ELSIF r.nome = 'trg_kanban_fila_upd' THEN
            CREATE TRIGGER trg_kanban_fila_upd AFTER UPDATE ON public.modelo_prova_comentarios REFERENCING OLD TABLE AS antigas NEW TABLE AS novas FOR EACH STATEMENT EXECUTE FUNCTION public.fn_kanban_fila_por_modelo();
          ELSIF r.nome = 'trg_kanban_fila_del' THEN
            CREATE TRIGGER trg_kanban_fila_del AFTER DELETE ON public.modelo_prova_comentarios REFERENCING OLD TABLE AS antigas FOR EACH STATEMENT EXECUTE FUNCTION public.fn_kanban_fila_por_modelo();
          ELSE
            CREATE TRIGGER audit_modelo_prova_comentarios AFTER INSERT OR DELETE OR UPDATE ON public.modelo_prova_comentarios FOR EACH ROW EXECUTE FUNCTION public.fn_audit();
          END IF;
        END IF;
      END LOOP;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'posf9994: nao consegui a trava de public.modelo_prova_comentarios em 3 tentativas - nada mudou' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$ddl$;

DO $pos$
DECLARE
  r record;
  tg pg_trigger%ROWTYPE;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public._avaliar_condicoes_kanban_core(uuid,uuid[])', '4cec046d62c3ec08075ca189ed7729e5'),
      ('public._corvo_mapa_permissao()', '9d11060ebcc2a37dfa5e5f76b6d9336a')
    ) AS x(sig, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'posf9994_pos: % md5 inesperado (%)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', r.sig, 'EXECUTE') OR has_function_privilege('authenticated', r.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'posf9994_pos: ACL incorreta em % (o navegador nao pode ter EXECUTE)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT coalesce(string_agg(p.proname || ':' || coalesce(p.proacl::text, ''), ';' ORDER BY p.proname), '')
                       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_avaliar_condicoes_kanban_core', '_corvo_mapa_permissao'])) IS DISTINCT FROM current_setting('app.posf9994_acl', true) THEN
    RAISE EXCEPTION 'posf9994_pos: o ACL das 2 funcoes mudou' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('trg_kanban_fila_ins', 4, NULL::text, 'novas', 'public.fn_kanban_fila_por_modelo()'),
      ('trg_kanban_fila_upd', 16, 'antigas', 'novas', 'public.fn_kanban_fila_por_modelo()'),
      ('trg_kanban_fila_del', 8, 'antigas', NULL::text, 'public.fn_kanban_fila_por_modelo()'),
      ('audit_modelo_prova_comentarios', 29, NULL::text, NULL::text, 'public.fn_audit()')
    ) AS x(nome, tipo, velha, nova, funcao) LOOP
    SELECT t.* INTO tg FROM pg_trigger t
     WHERE t.tgrelid = 'public.modelo_prova_comentarios'::regclass AND t.tgname = r.nome AND NOT t.tgisinternal;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'posf9994_pos: gatilho % ausente em public.modelo_prova_comentarios', r.nome USING ERRCODE = 'P0001';
    ELSIF tg.tgfoid IS DISTINCT FROM to_regprocedure(r.funcao)
       OR tg.tgtype IS DISTINCT FROM r.tipo
       OR tg.tgenabled IS DISTINCT FROM 'O'
       OR tg.tgoldtable IS DISTINCT FROM r.velha
       OR tg.tgnewtable IS DISTINCT FROM r.nova
       OR tg.tgqual IS NOT NULL
       OR tg.tgnargs <> 0
       OR tg.tgattr::text <> '' THEN
      RAISE EXCEPTION 'posf9994_pos: o gatilho % ja existe em public.modelo_prova_comentarios com outra forma (funcao, tipo, tabelas de transicao ou desligado) - confira antes de aplicar', r.nome USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

COMMIT;
