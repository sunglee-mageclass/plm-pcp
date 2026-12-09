-- DEPLOY DO LOTE 09/dez — PASSO 0 (SÓ LEITURA) contra PRODUÇÃO.
-- Lote = Direcionamento (rework: tela por cor + planejado + romaneio) + "distribuir sem card" + PDF→imagem + CQ de tecido.
-- Rodar:  psql "$(cat /tmp/dburl.txt)" -f passo0-lote.sql     (é SELECT puro; não muda nada)
--
-- Serve para 2 momentos: ANTES da ida (esperado: dist_pa_pi = ANTES ou DEPOIS conforme o hotfix; CQ e comprado = ANTES)
-- e DEPOIS da ida (esperado: os 3 = DEPOIS).
--
-- REGRA DO PASSO 0 (lição do 54º): listar TODA migration entre o que está em produção e o HEAD do lote.
-- O banco não tem tabela de controle (aplica-se por psql -f), então cada migration é provada pelo OBJETO que ela cria/muda:
--   20261222100000/110000/120000 markup         -> bloco B   (51º, já no ar; só confirma)
--   20261223100000 dist_pa_pi                   -> bloco C   (INCIDENTE: faltou no kit do 54º; este kit a aplica se ainda faltar — é idempotente)
--   20261224100000..140000 reforma Direcionam.  -> bloco A   (54º, já no ar; só confirma)
--   20261224200000 CQ do tecido (3 buckets)     -> bloco D   (NOVA neste lote)
--   20261225100000 plano do comprado            -> bloco E   (NOVA neste lote)
--
-- Coluna "estado": ANTES = a ida precisa rodar; DEPOIS = já aplicada (a ida é idempotente, pode rodar de novo);
-- INESPERADO = outro texto no banco (outra frente mexeu) -> PARE e avise (a guarda da migration abortaria de qualquer forma).

\pset null '(nulo)'
\echo
\echo '== A. Reforma do Direcionamento (54º) — esperado: tudo = esperado, senão PARE =='
SELECT
  (SELECT count(*) FROM information_schema.columns
     WHERE table_schema='public' AND table_name='tenant_config'
       AND column_name IN ('direcionamento_regras','direcionamento_leitura'))                       AS colunas_regras__esperado_2,
  (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace
       AND proname='_dir_percent_lojas_motivo')                                                     AS fn_percent_lojas__esperado_1,
  (SELECT CASE WHEN pg_get_functiondef('public._dir_conds_motivo(jsonb)'::regprocedure) LIKE '%eh_repeticao%'
               THEN 1 ELSE 0 END)                                                                   AS cond_eh_repeticao__esperado_1;

\echo
\echo '== B. Markup avançado (51º) — esperado: tudo = esperado =='
SELECT
  (SELECT count(*) FROM information_schema.columns
     WHERE table_schema='public' AND table_name='tenant_config' AND column_name='markup_modo')       AS col_markup_modo__esperado_1,
  (SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace
       AND relname IN ('markup_arquitetura','markup_faixas'))                                       AS tabelas_markup__esperado_2,
  (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='markup_matriz') AS fn_markup_matriz__esperado_1;

\echo
\echo '== C. 20261223100000 dist_pa_pi (distribuir por loja PA/PI) =='
\echo '   ANTES  = coluna falta (col=0) e md5 6ee83966…/4cd3774d… -> a ida aplica;  DEPOIS = col=1 e md5 dfe00a46…/cdab2753…'
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema='public'
      AND table_name='produto_acabado_variantes' AND column_name='distribuicao')                     AS col_pa,
  (SELECT count(*) FROM information_schema.columns WHERE table_schema='public'
      AND table_name='produto_importado_variantes' AND column_name='distribuicao')                   AS col_pi,
  left(md5(pg_get_functiondef(to_regprocedure('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)'))), 8)          AS md5_pa_core,
  left(md5(pg_get_functiondef(to_regprocedure('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)'))), 8)  AS md5_pi_core,
  CASE
    WHEN md5(pg_get_functiondef(to_regprocedure('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)')))        = '6ee839664aa50b7a4cf3abb987275d80'
     AND md5(pg_get_functiondef(to_regprocedure('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)'))) = '4cd3774dc7b6e60c2435f209485fa923' THEN 'ANTES'
    WHEN md5(pg_get_functiondef(to_regprocedure('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)')))        = 'dfe00a468a421b75e84a3c7f092fff24'
     AND md5(pg_get_functiondef(to_regprocedure('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)'))) = 'cdab275333f699b98b7a1380ce780a6e' THEN 'DEPOIS'
    ELSE 'INESPERADO'
  END AS estado_dist_pa_pi;

\echo
\echo '== D. 20261224200000 CQ do tecido (3 buckets no _estoque_tecido_core + estoque_tecido) =='
\echo '   ANTES: core 9140c253… e estoque_tecido 15ae9401…;  DEPOIS: core f0090afb… e estoque_tecido c0f12961…'
SELECT
  left(md5(pg_get_functiondef(to_regprocedure('public._estoque_tecido_core(uuid)'))), 8)  AS md5_core,
  left(md5(pg_get_functiondef(to_regprocedure('public.estoque_tecido()'))), 8)            AS md5_wrapper,
  (pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) LIKE '%recebido_cq_ok_m%') AS core_tem_buckets,
  CASE
    WHEN md5(pg_get_functiondef(to_regprocedure('public._estoque_tecido_core(uuid)'))) = '9140c253a8b62fa143de052d84a1c329'
     AND md5(pg_get_functiondef(to_regprocedure('public.estoque_tecido()')))           = '15ae9401fc1c6901ed4070be1bab3f9f' THEN 'ANTES'
    WHEN md5(pg_get_functiondef(to_regprocedure('public._estoque_tecido_core(uuid)'))) = 'f0090afb2a8fb5dfedb7761f962e4d24'
     AND md5(pg_get_functiondef(to_regprocedure('public.estoque_tecido()')))           = 'c0f12961b77aaa0190b7caded1ecbb9c' THEN 'DEPOIS'
    ELSE 'INESPERADO'
  END AS estado_cq_tecido;

\echo
\echo '== E. 20261225100000 plano do comprado (_direcionamento_plano_modelo_core) =='
\echo '   ANTES: f7d64d00… (da cópia local — se a produção tiver OUTRO md5, a guarda aborta: PARE e avise);  DEPOIS: 274161a5…'
SELECT
  left(md5(pg_get_functiondef(to_regprocedure('public._direcionamento_plano_modelo_core(uuid,uuid)'))), 8) AS md5_core,
  CASE md5(pg_get_functiondef(to_regprocedure('public._direcionamento_plano_modelo_core(uuid,uuid)')))
    WHEN 'f7d64d00d6219b56e2caec24252e3590' THEN 'ANTES'
    WHEN '274161a52bf6f063cd174acb182e822a' THEN 'DEPOIS'
    ELSE 'INESPERADO'
  END AS estado_plano_comprado;

\echo
\echo '== G. TODA migration de 20261215 a 20261223 (50º..53º + janela do 54º): cada objeto que ela CRIA existe em producao? =='
\echo '   Sonda de EXISTENCIA (nao de texto): prova as migrations que CRIAM objeto novo (coluna/tabela/funcao nova). NAO prova as que so fazem CREATE OR REPLACE de funcao ja existente (cobertas pelo md5 da propria migration quando foram aplicadas).'
WITH sonda(migration, tipo, nome, coluna) AS (VALUES
    ('20261215100000_exportar_linha_meta','fn','_exportar_produtos_core',''),
    ('20261215100000_exportar_linha_meta','fn','exportar_produtos',''),
    ('20261215110000_exportar_salvar_produtos','fn','exportar_salvar_produtos',''),
    ('20261216100000_exportar_grade_colunas','fn','_exportar_produtos_core',''),
    ('20261216110000_exportar_salvar_grades','fn','exportar_salvar_grades',''),
    ('20261216120000_exportar_grade_total_sku','fn','_exportar_produtos_core',''),
    ('20261216125000_modelos_data_shooting','fn','exportar_salvar_produtos',''),
    ('20261216130000_exportar_tecido_shooting','fn','_exportar_produtos_core',''),
    ('20261216130000_exportar_tecido_shooting','fn','_integracao_extras',''),
    ('20261216140000_salvar_card_data_shooting','fn','salvar_card_planejamento',''),
    ('20261216150000_shooting_variantes','fn','fn_cq_shooting_sync',''),
    ('20261216150000_shooting_variantes','col','controle_qualidade','shooting_variantes'),
    ('20261216160000_shooting_definir','fn','shooting_definir',''),
    ('20261216170000_export_shooting_por_cor','fn','_exportar_produtos_core',''),
    ('20261216180000_drop_data_shooting_escalar','fn','exportar_salvar_produtos',''),
    ('20261216180000_drop_data_shooting_escalar','fn','salvar_card_planejamento',''),
    ('20261217100000_keywords_produto_escrita','fn','exportar_salvar_produtos',''),
    ('20261217100000_keywords_produto_escrita','fn','fn_integracao_trava_modelos',''),
    ('20261217100000_keywords_produto_escrita','fn','salvar_card_planejamento',''),
    ('20261217100000_keywords_produto_escrita','col','modelos','keywords'),
    ('20261217110000_keywords_produto_leitura','fn','_exportar_produtos_core',''),
    ('20261217110000_keywords_produto_leitura','fn','_integracao_retrato_core',''),
    ('20261218100000_importar_produto_modelo_alvo','fn','importar_modelo_linha',''),
    ('20261218100000_importar_produto_modelo_alvo','fn','importar_produto_linha',''),
    ('20261218110000_importar_tecido_criar_novo','fn','importar_tecido_linha',''),
    ('20261219120000_relatorio_export_colaboradores','fn','_exportar_produtos_core',''),
    ('20261219120000_relatorio_export_colaboradores','fn','_relatorio_dim_sql',''),
    ('20261219130000_export_coluna_versao','fn','_exportar_produtos_core',''),
    ('20261219140000_conjunto_precos','fn','fn_conjunto_preco_limpa_orfao',''),
    ('20261219140000_conjunto_precos','tb','conjunto_precos',''),
    ('20261219150000_conjunto_preco_rpcs','fn','conjunto_adicionar',''),
    ('20261219150000_conjunto_preco_rpcs','fn','conjunto_definir_preco',''),
    ('20261219150000_conjunto_preco_rpcs','fn','conjunto_preco',''),
    ('20261219150000_conjunto_preco_rpcs','fn','conjunto_remover',''),
    ('20261219160000_exportar_agrupar_conjunto','fn','_exportar_produtos_core',''),
    ('20261219160000_exportar_agrupar_conjunto','fn','exportar_produtos',''),
    ('20261220100000_consumo_limpeza_divergentes','tb','_bkp_consumo_limpeza_20261220',''),
    ('20261220100000_integracao_tecav','fn','_integracao_exemplo',''),
    ('20261220100000_integracao_tecav','fn','_integracao_extras',''),
    ('20261220100000_integracao_tecav','fn','_integracao_layout',''),
    ('20261220100000_integracao_tecav','fn','_integracao_opcionais',''),
    ('20261220100000_integracao_tecav','fn','_integracao_padrao',''),
    ('20261220100000_integracao_tecav','fn','_integracao_retrato_core',''),
    ('20261220100000_integracao_tecav','fn','_integracao_rotulos',''),
    ('20261220100000_integracao_tecav','fn','_integracao_valores',''),
    ('20261220100000_integracao_tecav','fn','integracao_marcar',''),
    ('20261220100000_integracao_tecav','col','integracao_linhas','aviamentos'),
    ('20261220100000_integracao_tecav','col','integracao_linhas','subcategoria_tecido'),
    ('20261220110000_enviar_cad_consumo_zero','fn','_enviar_modelo_para_cad_core',''),
    ('20261220110000_integracao_tecav_reprocesso','tb','_bkp_integracao_tecav_reprocesso',''),
    ('20261220120000_backsync_condicional_e_preserva_bom','fn','_plan_tecido_gravar_bom_core',''),
    ('20261220120000_backsync_condicional_e_preserva_bom','fn','_salvar_cad_completo_core',''),
    ('20261220120000_backsync_condicional_e_preserva_bom','fn','_salvar_modelo_bom_core',''),
    ('20261221100000_fechamento_colunas_permissoes','fn','_exige_delegacao_preco',''),
    ('20261221100000_fechamento_colunas_permissoes','col','modelos','custo_fechado_em'),
    ('20261221100000_fechamento_colunas_permissoes','col','modelos','custo_fechado_por_nome'),
    ('20261221100000_fechamento_colunas_permissoes','col','modelos','preco_atacado_fechado_em'),
    ('20261221100000_fechamento_colunas_permissoes','col','modelos','preco_atacado_fechado_por_nome'),
    ('20261221100000_fechamento_colunas_permissoes','col','modelos','preco_varejo_fechado_em'),
    ('20261221100000_fechamento_colunas_permissoes','col','modelos','preco_varejo_fechado_por_nome'),
    ('20261221110000_fechamento_rpcs','fn','_fechar_custo_core',''),
    ('20261221110000_fechamento_rpcs','fn','_fechar_preco_core',''),
    ('20261221110000_fechamento_rpcs','fn','_reabrir_custo_core',''),
    ('20261221110000_fechamento_rpcs','fn','_reabrir_preco_core',''),
    ('20261221110000_fechamento_rpcs','fn','fechar_custo',''),
    ('20261221110000_fechamento_rpcs','fn','fechar_preco',''),
    ('20261221110000_fechamento_rpcs','fn','reabrir_custo',''),
    ('20261221110000_fechamento_rpcs','fn','reabrir_preco',''),
    ('20261221120000_fechamento_travas','fn','_custo_enfileirar',''),
    ('20261221120000_fechamento_travas','fn','_custo_fechado_barra',''),
    ('20261221120000_fechamento_travas','fn','_enviar_modelo_para_cad_core',''),
    ('20261221120000_fechamento_travas','fn','_salvar_cad_completo_core',''),
    ('20261221120000_fechamento_travas','fn','_salvar_etiquetas_modelo_core',''),
    ('20261221120000_fechamento_travas','fn','_salvar_modelo_bom_core',''),
    ('20261221120000_fechamento_travas','fn','_salvar_modelo_servico_mo_core',''),
    ('20261221120000_fechamento_travas','fn','fn_modelo_preco_venda_gate',''),
    ('20261221120000_fechamento_travas','fn','fn_seg_fechamento_direto',''),
    ('20261221120000_fechamento_travas','fn','salvar_card_planejamento',''),
    ('20261221130000_fechamento_reforco_comprado','fn','_preco_comprado_fechado_barra',''),
    ('20261221130000_fechamento_reforco_comprado','fn','_salvar_grade_revenda_core',''),
    ('20261221130000_fechamento_reforco_comprado','fn','_salvar_markups_produto_acabado_core',''),
    ('20261221130000_fechamento_reforco_comprado','fn','_salvar_precos_fixo_produto_acabado_core',''),
    ('20261221130000_fechamento_reforco_comprado','fn','_salvar_precos_fixo_produto_importado_core',''),
    ('20261221130000_fechamento_reforco_comprado','fn','_salvar_produto_importado_core',''),
    ('20261221140000_fechamento_trava_composicao','fn','_custo_enfileirar',''),
    ('20261221140000_fechamento_trava_composicao','fn','_plan_tecido_fazer_pedido_core',''),
    ('20261221140000_fechamento_trava_composicao','fn','fn_custo_fechado_composicao',''),
    ('20261221140000_fechamento_trava_composicao','fn','fn_custo_fechado_composicao_tecido',''),
    ('20261221140000_fechamento_trava_composicao','fn','fn_seg_fechamento_direto',''),
    ('20261221150000_fechamento_guarda_preco_comprado','fn','_imp_recomputar_precos_modelo',''),
    ('20261221150000_fechamento_guarda_preco_comprado','fn','_imp_recomputar_precos_modelo_core',''),
    ('20261221150000_fechamento_guarda_preco_comprado','fn','_pa_recomputar_precos_modelo',''),
    ('20261221150000_fechamento_guarda_preco_comprado','fn','_pa_recomputar_precos_modelo_core',''),
    ('20261221150000_fechamento_guarda_preco_comprado','fn','_receber_item_oc_importado_core',''),
    ('20261221150000_fechamento_guarda_preco_comprado','fn','_receber_item_oc_p_acabado_core',''),
    ('20261221150000_fechamento_guarda_preco_comprado','fn','_receber_oc_p_acabado_core',''),
    ('20261221150000_fechamento_guarda_preco_comprado','fn','_salvar_produto_importado_core',''),
    ('20261221160000_fechamento_delegacao_papel','fn','_perm_efetiva_com_papel',''),
    ('20261221160000_fechamento_delegacao_papel','fn','definir_papel_usuario',''),
    ('20261221160000_fechamento_delegacao_papel','fn','fn_papel_so_por_rpc',''),
    ('20261221160000_fechamento_delegacao_papel','fn','fn_preco_perm_so_rpc',''),
    ('20261221170000_fechamento_fix_revisao','fn','_custo_recalcular_modelos',''),
    ('20261221170000_fechamento_fix_revisao','fn','importar_produto_linha',''),
    ('20261221170500_fechamento_simetria_custo_acabado','fn','_salvar_produto_acabado_core',''),
    ('20261222100000_markup_modo','fn','salvar_config_loja',''),
    ('20261222100000_markup_modo','col','tenant_config','markup_modo'),
    ('20261222110000_markup_arquitetura','fn','_markup_arquitetura_salvar_core',''),
    ('20261222110000_markup_arquitetura','fn','_markup_valida_escopo',''),
    ('20261222110000_markup_arquitetura','fn','markup_arquitetura_salvar',''),
    ('20261222110000_markup_arquitetura','tb','markup_arquitetura',''),
    ('20261222110000_markup_arquitetura','tb','markup_faixas',''),
    ('20261222120000_markup_matriz','fn','_markup_matriz_core',''),
    ('20261222120000_markup_matriz','fn','markup_matriz',''),
    ('20261223100000_dist_pa_pi','fn','_salvar_produto_acabado_core',''),
    ('20261223100000_dist_pa_pi','fn','_salvar_produto_importado_core',''),
    ('20261223100000_dist_pa_pi','col','produto_acabado_variantes','distribuicao'),
    ('20261223100000_dist_pa_pi','col','produto_importado_variantes','distribuicao')
), r AS (
  SELECT migration, tipo, nome, coluna,
    CASE tipo
      WHEN 'fn'  THEN EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname = nome)
      WHEN 'tb'  THEN to_regclass('public.'||nome) IS NOT NULL
      WHEN 'col' THEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name = nome AND column_name = coluna)
    END AS ok
  FROM sonda
)
SELECT migration, count(*) AS objetos, count(*) FILTER (WHERE NOT ok) AS ausentes,
       string_agg(CASE WHEN NOT ok THEN tipo||':'||nome||coalesce('.'||nullif(coluna,''),'') END, ', ') AS quais
FROM r GROUP BY migration HAVING count(*) FILTER (WHERE NOT ok) > 0
UNION ALL
SELECT '== TOTAL: ' || count(DISTINCT migration) || ' migrations sondadas', count(*), count(*) FILTER (WHERE NOT ok), NULL FROM r
ORDER BY 1;
\echo '   LEIA: esperado = TOTAL com 4 ausentes (as 2 linhas 20261219140000 e 20261219150000, 2 cada): a frente "preco do conjunto" esta ARQUIVADA (decisao do dono 03/dez, NAO publicar).'
\echo '         Ausente em QUALQUER OUTRA migration (fechamento, tecav, markup, keywords, export...) = PARE e avise: e o mesmo erro do 54o (front no ar sem o banco).'
\echo '         Se a 20261223100000 dist_pa_pi ainda faltasse (bloco C = ANTES) o TOTAL seria 6; o hotfix de 08/dez ja a aplicou.'
\echo '         (A copia LOCAL esta defasada e mostra o fechamento "ausente": este bloco so vale lido em PRODUCAO. Se alguem apagar as tabelas _bkp_* na faxina, 2 sondas _bkp_ dao alarme falso: confira o nome antes de entrar em panico.)'

\echo
\echo '== G2. Gatilhos do fechamento (20261221141000 e 20261221161000 so criam GATILHOS; o bloco G nao os ve) =='
\echo '   Esperado: 10 de 10 presentes (7 trg_aab_custo_fechado + 2 trg_aab_preco_perm_so_rpc + 1 trg_aab_papel_so_rpc). Faltando = a trava "a prova de API" nao existe: PARE e avise.'
WITH g(tabela, trg) AS (VALUES
  ('modelo_tecidos','trg_aab_custo_fechado'),('modelo_tecido_oc_links','trg_aab_custo_fechado'),('modelo_aviamentos','trg_aab_custo_fechado'),
  ('modelo_etiquetas','trg_aab_custo_fechado'),('modelo_servico_mo','trg_aab_custo_fechado'),('modelo_grades','trg_aab_custo_fechado'),
  ('modelo_tecido_variantes','trg_aab_custo_fechado'),
  ('user_permissions','trg_aab_preco_perm_so_rpc'),('papel_permissoes','trg_aab_preco_perm_so_rpc'),
  ('users','trg_aab_papel_so_rpc')
), r AS (
  SELECT tabela, trg, EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.'||tabela) AND t.tgname = trg AND NOT t.tgisinternal) AS ok FROM g
)
SELECT count(*) AS gatilhos_esperados, count(*) FILTER (WHERE ok) AS presentes, count(*) FILTER (WHERE NOT ok) AS ausentes,
       string_agg(CASE WHEN NOT ok THEN trg||' em '||tabela END, ', ') AS quais_ausentes FROM r;

\echo
\echo '== F. Horário calmo? (atividade agora; a ida do CQ faz DROP+CREATE de 2 funções — quem as chama no instante espera ms) =='
SELECT
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname=current_database() AND state='active' AND pid<>pg_backend_pid())                 AS consultas_ativas,
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname=current_database() AND xact_start < now() - interval '1 minute'
       AND state IN ('active','idle in transaction') AND pid<>pg_backend_pid())                      AS transacoes_com_mais_de_1min__esperado_0;
