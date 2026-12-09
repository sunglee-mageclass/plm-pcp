-- DEPLOY DO EXPORTAR DADOS (09/dez) — PASSO 0 (SÓ LEITURA) contra PRODUÇÃO.
-- Lote = coluna "Lançamento" (produto) + Configurar guiado (só site) + 12 colunas de OC/estoque/CQ/compras no export de TECIDO.
-- Rodar pelo kit:  ./passo0.sh      (ou direto: psql "$(cat /tmp/dburl.txt)" -X -v ON_ERROR_STOP=1 -f passo0-exportar.sql)
-- É uma transação READ ONLY (o servidor recusa qualquer escrita) e termina em ROLLBACK.
--
-- COMO LER (regra única dos scripts do kit): todo estado fora do esperado aparece com a palavra em MAIÚSCULAS
--   I-N-E-S-P-E-R-A-D-O  (escrita junta, é o que o ida/passo0.sh procuram). Se aparecer em QUALQUER linha = PARE e avise.
--   Estado de função: ANTES = a ida aplica | DEPOIS = já aplicada (a ida pula) | qualquer outro texto = fora do esperado.
--   Estado misto é aceito (ex.: a 100000 já aplicada e a 110000 ainda não, depois de um 55P03).
--
-- REGRA DE OURO DO PASSO 0 (lição do incidente dist_pa_pi, 54º): listar TODA migration que está no HEAD e NÃO está em produção,
-- e justificar cada uma. O banco não tem tabela de controle (aplica-se por psql -f), então:
--   (1) o ./passo0.sh confere pelo GIT que o HEAD só tem a mais que a base do 55º (30995b51, onde o Passo 0 do 55º provou produção = base)
--       EXATAMENTE as 2 migrations desta ida (e que toda migration do HEAD de 20261215 em diante está na lista do bloco E);
--   (2) este arquivo prova, por objeto/md5, que a base do 55º ESTÁ em produção (blocos B, E, F) e que as 3 migrations ARQUIVADAS do preço do
--       conjunto (20261219140000/150000/160000, decisão do dono 03/dez: NÃO publicar) NÃO estão (bloco D);
--   (3) HEAD − produção = { as 2 desta ida (PENDENTES) } ∪ { as 3 arquivadas (ausência esperada e provada) }.
--
-- Não ponha a palavra de estado ruim em \echo ou em nome de coluna: só valores de estado podem tê-la.

\set ON_ERROR_STOP on
\pset null '(nulo)'
\pset pager off
-- Este arquivo precisa dos md5 ANTES/DEPOIS das 2 migrations: o ./passo0.sh LÊ do cabeçalho/guarda de cada migration e passa por -v
-- (m1_antes, m1_depois, m2_antes, m2_depois). Nada de md5 DEPOIS fixo aqui: a migration do tecido pode ser regerada e o kit segue valendo.
\if :{?m2_depois}
\else
  \echo 'PARE: rode pelo kit (./passo0.sh): faltam os md5 das migrations (-v m1_antes -v m1_depois -v m2_antes -v m2_depois).'
  \quit
\endif
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL lock_timeout = '2s';

\echo
\echo '== 0. Conexão =='
SELECT current_database() AS banco, current_user AS usuario, now() AS agora, current_setting('server_version') AS postgres,
       CASE WHEN current_setting('server_version_num')::int >= 170000 THEN 'OK' ELSE 'INESPERADO' END AS estado_versao;
SELECT CASE WHEN current_setting('server_version_num')::int >= 170000 THEN 'OK' ELSE 'INESPERADO' END AS est_versao,
       current_setting('server_version') AS pg_versao
\gset
\echo RESULTADO versao :est_versao
\echo RESULTADO versao_pg :pg_versao

\echo
\echo '== A. As 2 funções que a ida troca (md5 + sonda de texto). ANTES = a ida aplica; DEPOIS = já aplicada =='
\echo '   md5 ANTES/DEPOIS lidos das migrations (guarda): produto' :m1_antes '/' :m1_depois
\echo '                                                  tecido ' :m2_antes '/' :m2_depois
\echo '   sonda de texto: o texto novo do produto tem a chave lancamento; o do tecido tem oc_pedido_m'
WITH p AS (SELECT pg_get_functiondef(to_regprocedure('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)')) AS d),
     t AS (SELECT pg_get_functiondef(to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)')) AS d)
SELECT
  coalesce(left(md5(p.d), 8), 'ausente') AS m_prod,
  CASE WHEN p.d IS NULL THEN 'ausente' WHEN p.d LIKE '%''lancamento''%' THEN 'sim' ELSE 'nao' END AS tem_lanc,
  CASE
    WHEN md5(p.d) = :'m1_antes' AND p.d NOT LIKE '%''lancamento''%' THEN 'ANTES'
    WHEN md5(p.d) = :'m1_depois' AND p.d LIKE '%''lancamento''%' THEN 'DEPOIS'
    ELSE 'INESPERADO' END AS est_prod,
  coalesce(left(md5(t.d), 8), 'ausente') AS m_tec,
  CASE WHEN t.d IS NULL THEN 'ausente' WHEN t.d LIKE '%oc_pedido_m%' THEN 'sim' ELSE 'nao' END AS tem_oc,
  CASE
    WHEN md5(t.d) = :'m2_antes' AND t.d NOT LIKE '%oc_pedido_m%' THEN 'ANTES'
    WHEN md5(t.d) = :'m2_depois' AND t.d LIKE '%oc_pedido_m%' THEN 'DEPOIS'
    ELSE 'INESPERADO' END AS est_tec
FROM p, t
\gset
SELECT :'m_prod' AS md5_produto_core, :'tem_lanc' AS tem_lancamento, :'est_prod' AS estado_produto_core,
       :'m_tec' AS md5_tecido_core, :'tem_oc' AS tem_oc_pedido_m, :'est_tec' AS estado_tecido_core;
\echo RESULTADO produto_core :est_prod
\echo RESULTADO tecido_core :est_tec

\echo
\echo '== B. O que JÁ tem de estar no ar (base do 55º e anteriores) e o que esta ida NÃO pode mudar =='
\echo '   (aqui o 55º CQ do tecido é pré-requisito da 20261226110000: o core de estoque tem de ter as 3 colunas recebido_cq_*_m)'
WITH x(item, esperado, achado, ok) AS (
  SELECT '_estoque_tecido_core(uuid) md5 (55º, CQ do tecido)', 'f0090afb',
         coalesce(left(md5(pg_get_functiondef(to_regprocedure('public._estoque_tecido_core(uuid)'))), 8), 'ausente'),
         md5(pg_get_functiondef(to_regprocedure('public._estoque_tecido_core(uuid)'))) = 'f0090afb2a8fb5dfedb7761f962e4d24'
  UNION ALL
  SELECT '_estoque_tecido_core devolve recebido_cq_ok/pendente/alerta_m', 'sim',
         CASE WHEN to_regprocedure('public._estoque_tecido_core(uuid)') IS NULL THEN 'ausente'
              WHEN pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) LIKE '%recebido_cq_ok_m%'
               AND pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) LIKE '%recebido_cq_pendente_m%'
               AND pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) LIKE '%recebido_cq_alerta_m%' THEN 'sim' ELSE 'nao' END,
         coalesce(pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) LIKE '%recebido_cq_ok_m%'
              AND pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) LIKE '%recebido_cq_pendente_m%'
              AND pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) LIKE '%recebido_cq_alerta_m%', false)
  UNION ALL
  SELECT 'estoque_tecido() md5 (55º, wrapper)', 'c0f12961',
         coalesce(left(md5(pg_get_functiondef(to_regprocedure('public.estoque_tecido()'))), 8), 'ausente'),
         md5(pg_get_functiondef(to_regprocedure('public.estoque_tecido()'))) = 'c0f12961b77aaa0190b7caded1ecbb9c'
  UNION ALL
  SELECT 'exportar_produtos(6 args) wrapper: NÃO muda nesta ida', '1d19d51f',
         coalesce(left(md5(pg_get_functiondef(to_regprocedure('public.exportar_produtos(text,text,text[],text[],integer,integer)'))), 8), 'ausente'),
         md5(pg_get_functiondef(to_regprocedure('public.exportar_produtos(text,text,text[],text[],integer,integer)'))) = '1d19d51f9c9ea2d2b45b916b4cb4b89b'
  UNION ALL
  SELECT 'exportar_tecidos(4 args) wrapper: NÃO muda nesta ida', 'd7f4b182',
         coalesce(left(md5(pg_get_functiondef(to_regprocedure('public.exportar_tecidos(text,text[],text[],integer)'))), 8), 'ausente'),
         md5(pg_get_functiondef(to_regprocedure('public.exportar_tecidos(text,text[],text[],integer)'))) = 'd7f4b1829d6786716b3e467cb2da7bf8'
  UNION ALL
  SELECT '55º dist_pa_pi: _salvar_produto_acabado_core md5', 'dfe00a46',
         coalesce(left(md5(pg_get_functiondef(to_regprocedure('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)'))), 8), 'ausente'),
         md5(pg_get_functiondef(to_regprocedure('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)'))) = 'dfe00a468a421b75e84a3c7f092fff24'
  UNION ALL
  SELECT '55º dist_pa_pi: _salvar_produto_importado_core md5', 'cdab2753',
         coalesce(left(md5(pg_get_functiondef(to_regprocedure('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)'))), 8), 'ausente'),
         md5(pg_get_functiondef(to_regprocedure('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)'))) = 'cdab275333f699b98b7a1380ce780a6e'
  UNION ALL
  SELECT '55º dist_pa_pi: coluna distribuicao em PA e PI (2)', '2',
         (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'distribuicao'
             AND table_name IN ('produto_acabado_variantes', 'produto_importado_variantes')),
         (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'distribuicao'
             AND table_name IN ('produto_acabado_variantes', 'produto_importado_variantes')) = 2
  UNION ALL
  SELECT '55º plano do comprado: _direcionamento_plano_modelo_core md5', '274161a5',
         coalesce(left(md5(pg_get_functiondef(to_regprocedure('public._direcionamento_plano_modelo_core(uuid,uuid)'))), 8), 'ausente'),
         md5(pg_get_functiondef(to_regprocedure('public._direcionamento_plano_modelo_core(uuid,uuid)'))) = '274161a52bf6f063cd174acb182e822a'
  UNION ALL
  SELECT '54º reforma do Direcionamento: tenant_config.direcionamento_regras/_leitura (2)', '2',
         (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_config'
             AND column_name IN ('direcionamento_regras', 'direcionamento_leitura')),
         (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_config'
             AND column_name IN ('direcionamento_regras', 'direcionamento_leitura')) = 2
  UNION ALL
  SELECT '54º reforma do Direcionamento: _dir_percent_lojas_motivo (1)', '1',
         (SELECT count(*)::text FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = '_dir_percent_lojas_motivo'),
         (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = '_dir_percent_lojas_motivo') = 1
  UNION ALL
  SELECT '54º reforma do Direcionamento: condição eh_repeticao em _dir_conds_motivo', 'sim',
         CASE WHEN to_regprocedure('public._dir_conds_motivo(jsonb)') IS NULL THEN 'ausente'
              WHEN pg_get_functiondef(to_regprocedure('public._dir_conds_motivo(jsonb)')) LIKE '%eh_repeticao%' THEN 'sim' ELSE 'nao' END,
         coalesce(pg_get_functiondef(to_regprocedure('public._dir_conds_motivo(jsonb)')) LIKE '%eh_repeticao%', false)
  UNION ALL
  SELECT '51º markup avançado: tenant_config.markup_modo + 2 tabelas + markup_matriz', '1+2+1',
         (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_config' AND column_name = 'markup_modo')::text
         || '+' || (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('markup_arquitetura', 'markup_faixas'))::text
         || '+' || (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'markup_matriz')::text,
         (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_config' AND column_name = 'markup_modo') = 1
         AND (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('markup_arquitetura', 'markup_faixas')) = 2
         AND (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'markup_matriz') = 1
)
SELECT item, esperado, achado, CASE WHEN coalesce(ok, false) THEN 'OK' ELSE 'INESPERADO' END AS estado_base FROM x;

\echo
\echo '== C. ACL dos 2 cores (sem EXECUTE para PUBLIC/anon/authenticated; só service_role). Vale ANTES e DEPOIS da ida =='
WITH f(funcao, oid) AS (VALUES
  ('_exportar_produtos_core (7 args)', to_regprocedure('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)')),
  ('_exportar_tecidos_core (5 args)', to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)'))
)
SELECT funcao,
  coalesce(has_function_privilege('anon', oid, 'EXECUTE')::text, 'ausente') AS anon,
  coalesce(has_function_privilege('authenticated', oid, 'EXECUTE')::text, 'ausente') AS authenticated,
  CASE WHEN oid IS NULL THEN 'ausente' WHEN EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
         WHERE p.oid = f.oid AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN 'true' ELSE 'false' END AS publico,
  coalesce(has_function_privilege('service_role', oid, 'EXECUTE')::text, 'ausente') AS service_role,
  CASE WHEN oid IS NOT NULL
        AND NOT has_function_privilege('anon', oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', oid, 'EXECUTE')
        AND NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                         WHERE p.oid = f.oid AND a.grantee = 0 AND a.privilege_type = 'EXECUTE')
        AND has_function_privilege('service_role', oid, 'EXECUTE') THEN 'OK' ELSE 'INESPERADO' END AS estado_acl
FROM f;

\echo
\echo '== D. As 3 migrations ARQUIVADAS do preço do conjunto (decisão do dono 03/dez: NÃO publicar) — a AUSÊNCIA em produção é o esperado =='
\echo '   (conjunto_adicionar/conjunto_remover existem desde a feature antiga Produto Relacionado: NÃO são prova; a 150000 só cria conjunto_preco e conjunto_definir_preco)'
WITH v(migration, prova_de_ausencia, ausente) AS (VALUES
  ('20261219140000_conjunto_precos', 'tabela conjunto_precos não existe', to_regclass('public.conjunto_precos') IS NULL),
  ('20261219140000_conjunto_precos', 'função fn_conjunto_preco_limpa_orfao não existe', (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'fn_conjunto_preco_limpa_orfao') = 0),
  ('20261219150000_conjunto_preco_rpcs', 'funções conjunto_preco e conjunto_definir_preco não existem', (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('conjunto_preco', 'conjunto_definir_preco')) = 0),
  ('20261219160000_exportar_agrupar_conjunto', '_exportar_produtos_core: UMA só sobrecarga, de 7 args (nenhuma de 8)',
     (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = '_exportar_produtos_core') = 1
     AND (SELECT max(pronargs) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = '_exportar_produtos_core') = 7),
  ('20261219160000_exportar_agrupar_conjunto', 'exportar_produtos (wrapper): UMA só sobrecarga, de 6 args (nenhuma de 7)',
     (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'exportar_produtos') = 1
     AND (SELECT max(pronargs) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'exportar_produtos') = 6)
)
SELECT migration, prova_de_ausencia, CASE WHEN ausente THEN 'ARQUIVADA: ausente, como deve' ELSE 'INESPERADO' END AS estado_arquivada FROM v;
SELECT
  CASE WHEN to_regclass('public.conjunto_precos') IS NULL
        AND (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'fn_conjunto_preco_limpa_orfao') = 0 THEN 'sim' ELSE 'nao' END AS arq140,
  CASE WHEN (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('conjunto_preco', 'conjunto_definir_preco')) = 0 THEN 'sim' ELSE 'nao' END AS arq150,
  CASE WHEN (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = '_exportar_produtos_core') = 1
        AND (SELECT max(pronargs) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = '_exportar_produtos_core') = 7
        AND (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'exportar_produtos') = 1
        AND (SELECT max(pronargs) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'exportar_produtos') = 6 THEN 'sim' ELSE 'nao' END AS arq160
\gset

\echo
\echo '== E. LISTA COMPLETA das migrations do HEAD de 20261215 em diante: onde cada uma está e por quê =='
\echo '   situação: no ar | PENDENTE (esta ida) | ARQUIVADA (não publicar).  Prova:'
\echo '     objetos  = sonda de EXISTÊNCIA: cada objeto citado (coluna/tabela/função) existe em produção. NÃO prova o texto de função que a migration só substitui (a função já existia antes dela);'
\echo '                por isso o estado dessas linhas diz "existe (n/n objetos; so existencia, nao prova o texto)" e nunca "OK". Linha só com tabela _bkp_ ausente = AVISO e SEM PROVA nenhuma.'
\echo '     bloco X  = provada pelo bloco X deste arquivo;  declarado = sem objeto sondável (função só substituída/seed), confirmada no kit do 54º'
\echo '   Esperado: 2 PENDENTES (ou JA APLICADA), 3 ARQUIVADAS ausentes, o resto "existe (...)" / "ver bloco" / "declarado". Qualquer linha fora disso = PARE e avise (AVISO de _bkp_ não trava).'
\echo '   (A cópia LOCAL está defasada e mostra o fechamento "ausente": este bloco só vale lido em PRODUÇÃO. Se a faxina apagou as tabelas _bkp_*, 2 sondas _bkp_ dão alarme falso: confira o nome antes de entrar em pânico.)'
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
      WHEN 'fn'  THEN EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = nome)
      WHEN 'tb'  THEN to_regclass('public.' || nome) IS NOT NULL
      WHEN 'col' THEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = nome AND column_name = coluna)
    END AS ok
  FROM sonda
), a AS (
  SELECT migration, count(*) AS objetos, count(*) FILTER (WHERE NOT ok) AS ausentes,
         count(*) FILTER (WHERE NOT ok AND NOT (tipo = 'tb' AND nome LIKE '\_bkp\_%')) AS ausentes_duros,
         string_agg(CASE WHEN NOT ok THEN tipo || ':' || nome || coalesce('.' || nullif(coluna, ''), '') END, ', ') AS quais
    FROM r GROUP BY migration
), mig(migration, grupo, prova) AS (VALUES
  ('20261215100000_exportar_linha_meta', 'NO_AR', 'objetos'),
  ('20261215110000_exportar_salvar_produtos', 'NO_AR', 'objetos'),
  ('20261216100000_exportar_grade_colunas', 'NO_AR', 'objetos'),
  ('20261216110000_exportar_salvar_grades', 'NO_AR', 'objetos'),
  ('20261216120000_exportar_grade_total_sku', 'NO_AR', 'objetos'),
  ('20261216125000_modelos_data_shooting', 'NO_AR', 'objetos'),
  ('20261216130000_exportar_tecido_shooting', 'NO_AR', 'objetos'),
  ('20261216140000_salvar_card_data_shooting', 'NO_AR', 'objetos'),
  ('20261216150000_shooting_variantes', 'NO_AR', 'objetos'),
  ('20261216160000_shooting_definir', 'NO_AR', 'objetos'),
  ('20261216170000_export_shooting_por_cor', 'NO_AR', 'objetos'),
  ('20261216180000_drop_data_shooting_escalar', 'NO_AR', 'objetos'),
  ('20261217100000_keywords_produto_escrita', 'NO_AR', 'objetos'),
  ('20261217110000_keywords_produto_leitura', 'NO_AR', 'objetos'),
  ('20261218100000_importar_produto_modelo_alvo', 'NO_AR', 'objetos'),
  ('20261218110000_importar_tecido_criar_novo', 'NO_AR', 'objetos'),
  ('20261219120000_relatorio_export_colaboradores', 'NO_AR', 'objetos'),
  ('20261219130000_export_coluna_versao', 'NO_AR', 'objetos'),
  ('20261219140000_conjunto_precos', 'ARQUIVADA', 'bloco D (ausencia provada)'),
  ('20261219150000_conjunto_preco_rpcs', 'ARQUIVADA', 'bloco D (ausencia provada)'),
  ('20261219160000_exportar_agrupar_conjunto', 'ARQUIVADA', 'bloco D (ausencia provada)'),
  ('20261220100000_consumo_limpeza_divergentes', 'NO_AR', 'objetos'),
  ('20261220100000_integracao_tecav', 'NO_AR', 'objetos'),
  ('20261220110000_enviar_cad_consumo_zero', 'NO_AR', 'objetos'),
  ('20261220110000_integracao_tecav_reprocesso', 'NO_AR', 'objetos'),
  ('20261220120000_backsync_condicional_e_preserva_bom', 'NO_AR', 'objetos'),
  ('20261221100000_fechamento_colunas_permissoes', 'NO_AR', 'objetos'),
  ('20261221110000_fechamento_rpcs', 'NO_AR', 'objetos'),
  ('20261221120000_fechamento_travas', 'NO_AR', 'objetos'),
  ('20261221130000_fechamento_reforco_comprado', 'NO_AR', 'objetos'),
  ('20261221140000_fechamento_trava_composicao', 'NO_AR', 'objetos'),
  ('20261221141000_fechamento_trava_composicao_gatilhos', 'NO_AR', 'bloco F (gatilhos)'),
  ('20261221150000_fechamento_guarda_preco_comprado', 'NO_AR', 'objetos'),
  ('20261221160000_fechamento_delegacao_papel', 'NO_AR', 'objetos'),
  ('20261221161000_fechamento_delegacao_papel_gatilhos', 'NO_AR', 'bloco F (gatilhos)'),
  ('20261221170000_fechamento_fix_revisao', 'NO_AR', 'objetos'),
  ('20261221170500_fechamento_simetria_custo_acabado', 'NO_AR', 'objetos'),
  ('20261222100000_markup_modo', 'NO_AR', 'objetos'),
  ('20261222110000_markup_arquitetura', 'NO_AR', 'objetos'),
  ('20261222120000_markup_matriz', 'NO_AR', 'objetos'),
  ('20261223100000_dist_pa_pi', 'NO_AR', 'objetos'),
  ('20261224100000_direcionamento_regras', 'NO_AR', 'bloco B (54o: colunas/funcoes da reforma)'),
  ('20261224110000_direcionamento_reset_limpa_regras', 'NO_AR', 'declarado (54o; sem objeto sondavel)'),
  ('20261224120000_direcionamento_regras_percent_lojas', 'NO_AR', 'bloco B (54o: colunas/funcoes da reforma)'),
  ('20261224130000_direcionamento_cond_eh_repeticao', 'NO_AR', 'bloco B (54o: colunas/funcoes da reforma)'),
  ('20261224140000_direcionamento_seed_averara', 'NO_AR', 'declarado (54o; sem objeto sondavel)'),
  ('20261224200000_cq_tecido_estoque_buckets', 'NO_AR', 'bloco B (md5 f0090afb)'),
  ('20261225100000_direcionamento_plano_comprado', 'NO_AR', 'bloco B (md5 274161a5)'),
  ('20261226100000_exportar_lancamento', 'PENDENTE', 'bloco A (md5)'),
  ('20261226110000_export_tecido_colunas', 'PENDENTE', 'bloco A (md5)')
)
SELECT m.migration,
  CASE m.grupo WHEN 'NO_AR' THEN 'no ar' WHEN 'PENDENTE' THEN 'PENDENTE (esta ida)' ELSE 'ARQUIVADA (não publicar)' END AS situacao,
  m.prova,
  CASE
    WHEN m.grupo = 'NO_AR' AND m.prova = 'objetos' THEN
      CASE WHEN a.objetos IS NULL THEN 'INESPERADO (sem sonda)'
           WHEN a.ausentes = 0 THEN 'existe (' || a.objetos || '/' || a.objetos || ' objetos; so existencia, nao prova o texto)'
           WHEN a.ausentes_duros = 0 THEN 'AVISO (tabela _bkp_ ausente: a faxina pode tê-la apagado; confira o nome antes de se preocupar)'
                                          || CASE WHEN a.ausentes = a.objetos THEN ' - SEM PROVA (so _bkp_)' ELSE '' END
           ELSE 'INESPERADO (faltam ' || a.ausentes || ' de ' || a.objetos || ': ' || a.quais || ')' END
    WHEN m.grupo = 'NO_AR' AND m.prova LIKE 'bloco%' THEN 'ver ' || m.prova
    WHEN m.grupo = 'NO_AR' THEN 'sem sonda: ' || m.prova
    WHEN m.grupo = 'PENDENTE' AND m.migration LIKE '20261226100000%' THEN
      CASE :'est_prod' WHEN 'ANTES' THEN 'PENDENTE: a ida aplica' WHEN 'DEPOIS' THEN 'JA APLICADA' ELSE 'INESPERADO' END
    WHEN m.grupo = 'PENDENTE' THEN
      CASE :'est_tec' WHEN 'ANTES' THEN 'PENDENTE: a ida aplica' WHEN 'DEPOIS' THEN 'JA APLICADA' ELSE 'INESPERADO' END
    WHEN m.migration LIKE '20261219140000%' THEN CASE WHEN :'arq140' = 'sim' THEN 'ARQUIVADA: ausente, como deve' ELSE 'INESPERADO' END
    WHEN m.migration LIKE '20261219150000%' THEN CASE WHEN :'arq150' = 'sim' THEN 'ARQUIVADA: ausente, como deve' ELSE 'INESPERADO' END
    ELSE CASE WHEN :'arq160' = 'sim' THEN 'ARQUIVADA: ausente, como deve' ELSE 'INESPERADO' END
  END AS estado_migration
FROM mig m LEFT JOIN a USING (migration)
ORDER BY m.migration;

\echo
\echo '== F. Gatilhos do fechamento (20261221141000 e 20261221161000 só criam GATILHOS; a sonda por objeto do bloco E não os vê) =='
\echo '   Esperado: 10 de 10 presentes (7 trg_aab_custo_fechado + 2 trg_aab_preco_perm_so_rpc + 1 trg_aab_papel_so_rpc). Faltando = a trava à prova de API não existe: PARE e avise.'
WITH g(tabela, trg) AS (VALUES
  ('modelo_tecidos', 'trg_aab_custo_fechado'), ('modelo_tecido_oc_links', 'trg_aab_custo_fechado'), ('modelo_aviamentos', 'trg_aab_custo_fechado'),
  ('modelo_etiquetas', 'trg_aab_custo_fechado'), ('modelo_servico_mo', 'trg_aab_custo_fechado'), ('modelo_grades', 'trg_aab_custo_fechado'),
  ('modelo_tecido_variantes', 'trg_aab_custo_fechado'),
  ('user_permissions', 'trg_aab_preco_perm_so_rpc'), ('papel_permissoes', 'trg_aab_preco_perm_so_rpc'),
  ('users', 'trg_aab_papel_so_rpc')
), r AS (
  SELECT tabela, trg, EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || tabela) AND t.tgname = trg AND NOT t.tgisinternal) AS ok FROM g
)
SELECT count(*) AS gatilhos_esperados, count(*) FILTER (WHERE ok) AS presentes, count(*) FILTER (WHERE NOT ok) AS ausentes,
       string_agg(CASE WHEN NOT ok THEN trg || ' em ' || tabela END, ', ') AS quais_ausentes,
       CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'OK' ELSE 'INESPERADO' END AS estado_gatilhos
  FROM r;

\echo
\echo '== G. Números úteis para você (só leitura): o que o export de tecido vai varrer e quantos produtos já têm Lançamento =='
\echo '   (regra R3 do tecido: só o rolo DERIVADO de separação fica FORA de pedido/cancelado/nº de OCs/última entrega; o rolo AVULSO, estoque inicial lançado direto, conta como compra.'
\echo '    derivado = tem rolo_origem_item_id OU baixa separacao_rolo (inclusive o derivado cancelado pelo "Cancelar rolo", que NÃO entra em Cancelado); avulso = sem origem E sem baixa.'
\echo '    Contagem aproximada: o core também exige que o item de origem da baixa seja contável (não cancelado, com variante, de OC recebida))'
SELECT t.nome AS loja,
  (SELECT count(*) FROM public.artigos a WHERE a.tenant_id = t.id) AS artigos_tecido,
  (SELECT count(*) FROM public.variantes_tecido v WHERE v.tenant_id = t.id) AS variantes_tecido,
  (SELECT count(*) FROM public.ocs_tecido o WHERE o.tenant_id = t.id AND NOT coalesce(o.is_rolo, false)) AS ocs_tecido,
  (SELECT count(*) FROM public.ocs_tecido o WHERE o.tenant_id = t.id AND coalesce(o.is_rolo, false)
      AND (o.rolo_origem_item_id IS NOT NULL
           OR EXISTS (SELECT 1 FROM public.estoque_tecido_baixas b WHERE b.rolo_id = o.id AND b.origem = 'separacao_rolo'))) AS rolos_derivados,
  (SELECT count(*) FROM public.ocs_tecido o WHERE o.tenant_id = t.id AND coalesce(o.is_rolo, false)
      AND o.rolo_origem_item_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.estoque_tecido_baixas b WHERE b.rolo_id = o.id AND b.origem = 'separacao_rolo')) AS rolos_avulsos,
  (SELECT count(*) FROM public.modelos m WHERE m.tenant_id = t.id) AS produtos,
  (SELECT count(*) FROM public.modelos m WHERE m.tenant_id = t.id AND nullif(btrim(coalesce(m.semana, '')), '') IS NOT NULL) AS produtos_com_lancamento
  FROM public.tenants t
 WHERE EXISTS (SELECT 1 FROM public.artigos a WHERE a.tenant_id = t.id) OR EXISTS (SELECT 1 FROM public.modelos m WHERE m.tenant_id = t.id)
 ORDER BY artigos_tecido DESC, t.nome;

\echo
\echo '== H. Horário calmo? (informativo: esta ida é só CREATE OR REPLACE de função, sem trava de tabela — não precisa de janela especial) =='
SELECT
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()) AS consultas_ativas,
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname = current_database() AND xact_start < now() - interval '1 minute'
       AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid()) AS transacoes_com_mais_de_1min;

ROLLBACK;
\echo
\echo 'FIM DO PASSO 0 (somente leitura; nada foi alterado).'
