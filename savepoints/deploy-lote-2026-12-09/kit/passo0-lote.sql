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
\echo '== F. Horário calmo? (atividade agora; a ida do CQ faz DROP+CREATE de 2 funções — quem as chama no instante espera ms) =='
SELECT
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname=current_database() AND state='active' AND pid<>pg_backend_pid())                 AS consultas_ativas,
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname=current_database() AND xact_start < now() - interval '1 minute'
       AND state IN ('active','idle in transaction') AND pid<>pg_backend_pid())                      AS transacoes_com_mais_de_1min__esperado_0;
