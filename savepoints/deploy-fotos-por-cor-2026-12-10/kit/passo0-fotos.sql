-- DEPLOY DAS FOTOS POR COR (10/dez) — PASSO 0 (SÓ LEITURA) contra PRODUÇÃO.
-- Lote = 1 migration (20261227100000_modelo_variante_foto_preencher): cria 2 FUNÇÕES novas (o wrapper modelo_variante_foto_preencher e o
-- _modelo_variante_foto_preencher_core). Nenhuma tabela, dado ou policy muda; nenhuma trava de tabela. O site novo (aba "Fotos por cor") chama o wrapper.
-- Rodar pelo kit:  ./passo0.sh      (ou direto, com os -v que o kit passa — veja lib-kit.sh: roda_passo0)
-- É uma transação READ ONLY (o servidor recusa qualquer escrita) e termina em ROLLBACK.
--
-- COMO LER (regra única dos scripts do kit): todo estado fora do esperado aparece com a palavra em MAIÚSCULAS I-N-E-S-P-E-R-A-D-O (escrita junta, é o
-- que o passo0.sh procura). Se aparecer em QUALQUER linha = PARE e avise (nada foi aplicado).
--   Estado das 2 funções novas: ANTES = as duas ausentes (a ida aplica) | DEPOIS = as duas presentes com o md5 do prosrc do pins.txt (a ida pula) |
--   qualquer outra combinação (só uma das duas, outro md5, outra sobrecarga) = fora do esperado.
--
-- Não ponha a palavra de estado ruim em \echo ou em nome de coluna: só valores de estado podem tê-la.

\set ON_ERROR_STOP on
\pset null '(nulo)'
\pset pager off
\if :{?fn_wrap_md5}
\else
  \echo 'PARE: rode pelo kit (./passo0.sh): faltam os -v (fn_core_md5, fn_wrap_md5, md5_salvar_core, md5_salvar, md5_listar, m1_depois, m2_depois).'
  \quit
\endif
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL lock_timeout = '2s';

\echo
\echo '== 0. Conexão (a versão do Postgres é só informativa) =='
SELECT current_database() AS banco, current_user AS usuario, now() AS agora, current_setting('server_version') AS postgres;
SELECT current_setting('server_version') AS pg_versao \gset
\echo RESULTADO versao_pg :pg_versao

\echo
\echo '== A. O que a nova função precisa já existir: tabela, índice único das 5 colunas e os 3 helpers =='
SELECT CASE WHEN to_regclass('public.modelo_variante_fotos') IS NOT NULL THEN 'OK' ELSE 'INESPERADO' END AS est_tabela \gset
SELECT 'modelo_variante_fotos' AS tabela, :'est_tabela' AS estado_tabela;
\echo RESULTADO tabela_fotos :est_tabela

-- o alvo do ON CONFLICT é o índice uq_mvf_variante: único, válido, NULLS NOT DISTINCT, sem predicado e EXATAMENTE estas 5 colunas, nesta ordem
WITH ix AS (
  SELECT i.indisunique, i.indisvalid, i.indnullsnotdistinct, (i.indpred IS NOT NULL) AS parcial,
         array_agg(a.attname::text ORDER BY k.ord) AS colunas
    FROM pg_index i
    CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY k(attnum, ord)
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
   WHERE i.indexrelid = to_regclass('public.uq_mvf_variante')
     AND i.indrelid = to_regclass('public.modelo_variante_fotos')
   GROUP BY i.indisunique, i.indisvalid, i.indnullsnotdistinct, i.indpred IS NOT NULL
)
SELECT coalesce((SELECT CASE WHEN indisunique AND indisvalid AND indnullsnotdistinct AND NOT parcial
                              AND colunas = ARRAY['modelo_id', 'variante_tecido_id', 'produto_variante_id', 'cor_id', 'cor_apelido_id']
                             THEN 'OK' ELSE 'INESPERADO' END FROM ix), 'INESPERADO') AS est_indice \gset
SELECT i.indisunique AS unico, i.indisvalid AS valido, i.indnullsnotdistinct AS nulls_not_distinct, (i.indpred IS NOT NULL) AS parcial,
       (SELECT string_agg(a.attname::text, ', ' ORDER BY k.ord) FROM unnest(i.indkey::int2[]) WITH ORDINALITY k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum) AS colunas,
       :'est_indice' AS estado_indice
  FROM pg_index i WHERE i.indexrelid = to_regclass('public.uq_mvf_variante');
\echo RESULTADO indice_uq :est_indice

WITH h(helper, oid) AS (VALUES
  ('_seg_exige_pagina(text[])', to_regprocedure('public._seg_exige_pagina(text[])')),
  ('get_user_tenant_id()', to_regprocedure('public.get_user_tenant_id()')),
  ('tenant_module_enabled(text)', to_regprocedure('public.tenant_module_enabled(text)'))
)
SELECT count(*) FILTER (WHERE oid IS NULL) AS helpers_ausentes,
       CASE WHEN count(*) FILTER (WHERE oid IS NULL) = 0 THEN 'OK' ELSE 'INESPERADO' END AS est_helpers
  FROM h \gset
SELECT :'helpers_ausentes' AS helpers_ausentes, :'est_helpers' AS estado_helpers;
\echo RESULTADO helpers :est_helpers

\echo
\echo '== B. As 3 funções de foto por cor que JÁ existem e esta entrega NÃO toca (md5 do prosrc; os valores vêm da CÓPIA LOCAL: produção nunca foi lida) =='
\echo '   Se o md5 achado for outro, a cópia local estava defasada em relação a produção: PARE e leve o md5 REAL (coluna achado) ao controlador.'
WITH x(funcao, esperado, oid) AS (VALUES
  ('_modelo_variante_foto_salvar_core(uuid,uuid,uuid,uuid,uuid,text)', :'md5_salvar_core', to_regprocedure('public._modelo_variante_foto_salvar_core(uuid,uuid,uuid,uuid,uuid,text)')),
  ('modelo_variante_foto_salvar(uuid,uuid,uuid,uuid,uuid,text)', :'md5_salvar', to_regprocedure('public.modelo_variante_foto_salvar(uuid,uuid,uuid,uuid,uuid,text)')),
  ('modelo_variante_fotos_listar(uuid)', :'md5_listar', to_regprocedure('public.modelo_variante_fotos_listar(uuid)'))
)
SELECT funcao, esperado, coalesce(md5(p.prosrc), 'ausente') AS achado,
       CASE WHEN md5(p.prosrc) = esperado THEN 'OK' ELSE 'INESPERADO' END AS estado_antiga
  FROM x LEFT JOIN pg_proc p ON p.oid = x.oid
 ORDER BY funcao;
WITH x(esperado, oid) AS (VALUES
  (:'md5_salvar_core', to_regprocedure('public._modelo_variante_foto_salvar_core(uuid,uuid,uuid,uuid,uuid,text)')),
  (:'md5_salvar', to_regprocedure('public.modelo_variante_foto_salvar(uuid,uuid,uuid,uuid,uuid,text)')),
  (:'md5_listar', to_regprocedure('public.modelo_variante_fotos_listar(uuid)'))
)
SELECT CASE WHEN count(*) FILTER (WHERE md5(p.prosrc) = x.esperado) = 3 THEN 'OK' ELSE 'INESPERADO' END AS est_antigas
  FROM x LEFT JOIN pg_proc p ON p.oid = x.oid \gset
\echo RESULTADO antigas :est_antigas

\echo
\echo '== C. Produção no nível do 56º (Exportar já no ar): as 2 funções do Exportar com o md5 DEPOIS lido das migrations 20261226100000/20261226110000 =='
\echo '   (md5 do pg_get_functiondef; NA = o kit não leu essas migrations — só acontece no modo --volta)'
WITH x(funcao, esperado, def) AS (VALUES
  ('_exportar_produtos_core (7 args)', :'m1_depois', pg_get_functiondef(to_regprocedure('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)'))),
  ('_exportar_tecidos_core (5 args)', :'m2_depois', pg_get_functiondef(to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)')))
)
SELECT funcao, esperado, coalesce(md5(def), 'ausente') AS achado,
       CASE WHEN esperado = '' THEN 'NA' WHEN md5(def) = esperado THEN 'OK' ELSE 'INESPERADO' END AS estado_56
  FROM x ORDER BY funcao;
SELECT CASE WHEN :'m1_depois' = '' THEN 'NA'
            WHEN md5(pg_get_functiondef(to_regprocedure('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)'))) = :'m1_depois' THEN 'OK'
            ELSE 'INESPERADO' END AS est_prod56,
       CASE WHEN :'m2_depois' = '' THEN 'NA'
            WHEN md5(pg_get_functiondef(to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)'))) = :'m2_depois' THEN 'OK'
            ELSE 'INESPERADO' END AS est_tec56 \gset
\echo RESULTADO produto_core56 :est_prod56
\echo RESULTADO tecido_core56 :est_tec56

\echo
\echo '== D. As 2 funções NOVAS desta entrega (md5 do prosrc do pins.txt). ANTES = as duas ausentes (a ida aplica) | DEPOIS = as duas presentes e iguais (a ida pula) =='
WITH n AS (
  SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
             AND proname IN ('_modelo_variante_foto_preencher_core', 'modelo_variante_foto_preencher')) AS n_nomes,
         pc.oid AS oid_core, pw.oid AS oid_wrap,
         md5(pc.prosrc) AS md5_core, md5(pw.prosrc) AS md5_wrap
    FROM (SELECT 1) u
    LEFT JOIN pg_proc pc ON pc.oid = to_regprocedure('public._modelo_variante_foto_preencher_core(uuid,uuid,uuid,text)')
    LEFT JOIN pg_proc pw ON pw.oid = to_regprocedure('public.modelo_variante_foto_preencher(uuid,uuid,uuid,text)')
)
SELECT n_nomes AS funcoes_com_esses_nomes,
       coalesce(md5_core, 'ausente') AS md5_core, :'fn_core_md5' AS pin_core,
       coalesce(md5_wrap, 'ausente') AS md5_wrapper, :'fn_wrap_md5' AS pin_wrapper,
       CASE WHEN n_nomes = 0 THEN 'ANTES'
            WHEN n_nomes = 2 AND md5_core = :'fn_core_md5' AND md5_wrap = :'fn_wrap_md5' THEN 'DEPOIS'
            ELSE 'INESPERADO' END AS estado_novas
  FROM n;
WITH n AS (
  SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
             AND proname IN ('_modelo_variante_foto_preencher_core', 'modelo_variante_foto_preencher')) AS n_nomes,
         md5(pc.prosrc) AS md5_core, md5(pw.prosrc) AS md5_wrap
    FROM (SELECT 1) u
    LEFT JOIN pg_proc pc ON pc.oid = to_regprocedure('public._modelo_variante_foto_preencher_core(uuid,uuid,uuid,text)')
    LEFT JOIN pg_proc pw ON pw.oid = to_regprocedure('public.modelo_variante_foto_preencher(uuid,uuid,uuid,text)')
)
SELECT CASE WHEN n_nomes = 0 THEN 'ANTES'
            WHEN n_nomes = 2 AND md5_core = :'fn_core_md5' AND md5_wrap = :'fn_wrap_md5' THEN 'DEPOIS'
            ELSE 'INESPERADO' END AS est_novas FROM n \gset
\echo RESULTADO funcoes_novas :est_novas

\echo
\echo '== E. ACL e configuração das 2 funções novas (só vale no estado DEPOIS; antes da ida mostra NA) =='
\echo '   _core: SECURITY DEFINER, search_path=public, SEM EXECUTE para PUBLIC/anon/authenticated. wrapper: idem, com EXECUTE para authenticated e service_role e SEM anon/PUBLIC.'
WITH f AS (
  SELECT to_regprocedure('public._modelo_variante_foto_preencher_core(uuid,uuid,uuid,text)') AS c,
         to_regprocedure('public.modelo_variante_foto_preencher(uuid,uuid,uuid,text)') AS w
), v AS (
  SELECT f.c, f.w,
         coalesce((SELECT p.prosecdef AND p.proconfig = ARRAY['search_path=public'] FROM pg_proc p WHERE p.oid = f.c), false) AS c_cfg,
         coalesce((SELECT p.prosecdef AND p.proconfig = ARRAY['search_path=public'] FROM pg_proc p WHERE p.oid = f.w), false) AS w_cfg,
         coalesce((SELECT p.proacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0) FROM pg_proc p WHERE p.oid = f.c), true) AS c_public,
         coalesce((SELECT p.proacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0) FROM pg_proc p WHERE p.oid = f.w), true) AS w_public
    FROM f
)
SELECT CASE WHEN :'est_novas' <> 'DEPOIS' THEN 'NA'
            WHEN v.c_cfg AND v.w_cfg AND NOT v.c_public AND NOT v.w_public
                 AND NOT has_function_privilege('anon', v.c, 'EXECUTE') AND NOT has_function_privilege('authenticated', v.c, 'EXECUTE')
                 AND NOT has_function_privilege('anon', v.w, 'EXECUTE')
                 AND has_function_privilege('authenticated', v.w, 'EXECUTE') AND has_function_privilege('service_role', v.w, 'EXECUTE')
            THEN 'OK' ELSE 'INESPERADO' END AS est_acl
  FROM v \gset
SELECT :'est_novas' AS funcoes_novas, :'est_acl' AS estado_acl;
\echo RESULTADO acl_novas :est_acl

\echo
\echo '== F. Informativo (só leitura): quantas fotos por cor cada loja já tem em modelo_variante_fotos (a entrega não muda nenhuma delas) =='
SELECT (to_regclass('public.modelo_variante_fotos') IS NOT NULL) AS tem_tabela \gset
\if :tem_tabela
  SELECT coalesce(t.nome, f.tenant_id::text) AS loja, count(*) AS fotos_por_cor
    FROM public.modelo_variante_fotos f
    LEFT JOIN public.tenants t ON t.id = f.tenant_id
   GROUP BY 1 ORDER BY 2 DESC, 1;
  SELECT count(*) AS total_fotos_por_cor FROM public.modelo_variante_fotos;
\else
  \echo '(tabela modelo_variante_fotos ausente: nada a contar)'
\endif

\echo
\echo '== G. Horário calmo? (informativo: esta entrega só cria 2 funções, sem trava de tabela — NÃO precisa de janela especial) =='
SELECT
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()) AS consultas_ativas,
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname = current_database() AND xact_start < now() - interval '1 minute'
       AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid()) AS transacoes_com_mais_de_1min;

ROLLBACK;
\echo
\echo 'FIM DO PASSO 0 (somente leitura; nada foi alterado).'
