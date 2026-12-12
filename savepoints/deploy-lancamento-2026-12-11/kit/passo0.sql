-- DEPLOY 60º (11/dez) — LANÇAMENTO CONFIGURÁVEL + STATUS "Aprovado"/LACRADO/MODELISTA/MOLDE — PASSO 0 (SÓ LEITURA) contra PRODUÇÃO.
-- Rodar pelo kit:  ./passo0.sh      (ou, para ler só o banco:  ./passo0.sh --so-banco).  Cole a saída inteira de volta para o controlador.
-- É uma transação READ ONLY (o servidor recusa qualquer escrita) e termina em ROLLBACK. Nenhum md5 está escrito aqui: vêm do pins.txt (-v pins=...),
-- gerado pelo ./repin.sh a partir do TEXTO das migrations e dos inversos.
--
-- COMO LER (regra única dos scripts do kit): todo estado fora do esperado aparece com a palavra em MAIÚSCULAS  I-N-E-S-P-E-R-A-D-O  (escrita junta, é o que o
-- passo0.sh/ida.sh procuram). Se aparecer em QUALQUER linha = PARE e avise. Estado de migration: ANTES = a ida aplica | DEPOIS = já aplicada (a ida pula) |
-- NEUTRA = depois da volta (./volta.sh: as funções voltaram ao texto de antes, mas a tabela/as colunas FICAM; a ida restaura).
--
-- O QUE ESTE PASSO 0 PROVA:
--   C. a BASE é mesmo o 59º (NCM só 8 números + Expedição): as 3 funções e os 3 gatilhos que ele deixou estão no texto esperado;
--   A. o estado das 2 migrations desta entrega, pelo md5 vivo de cada função (ANTES = produção hoje | DEPOIS | NEUTRA) + ACL + estrutura:
--        A1 Lançamento (20261230100000): _seed_tenant_defaults, _relatorio_catalogo (se existir), as 3 RPCs novas, a tabela lancamento_opcoes (policy, grants, gatilho), _wipe_tenant_core;
--        A2 Status/Lacrado/Molde (20261230110000): as 5 funções + as colunas modelos.lacrado/molde + a ordem (a SLM exige a Lançamento);
--   B. os valores de Lançamento que já estão em uso nas 8 fontes: tem de ser TODOS inteiro positivo (senão a ida RECUSA); os fora de 1..5 viram opção extra (só aviso);
--   D. status em uso por loja (informativo) e o estado dos dados novos (Lacrado/Molde/opções por loja);
--   E. horário calmo? (atividade agora);  F. provedor de locale do banco (informativo, sem PARE).
-- A prova de que NÃO há outra migration pendente (lição do incidente do 54º) é do REPOSITÓRIO, não do banco: o passo0.sh a faz pelo git (supabase/ do HEAD = só estas 2 migrations).
--
-- Não ponha a palavra de estado ruim em \echo ou em nome de coluna: só valores de estado podem tê-la.

\set ON_ERROR_STOP on
\pset null '(nulo)'
\pset pager off
\if :{?pins}
\else
  \echo 'PARE: rode pelo kit (./passo0.sh): falta o -v pins (os md5 do pins.txt).'
  \quit
\endif
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL lock_timeout = '2s';

-- md5 do pins.txt (blob "<TAG>|<tipo>|<assinatura>|<md5>|<migration>" por linha) -> variáveis do psql
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS kind, split_part(l, '|', 3) AS sig, split_part(l, '|', 4) AS md5
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
)
SELECT
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE '%\_seed\_tenant\_defaults%'), '') AS p_seed_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%\_seed\_tenant\_defaults%'), '') AS p_seed_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE '%\_relatorio\_catalogo%'), '') AS p_cat_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%\_relatorio\_catalogo%'), '') AS p_cat_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%lancamento\_opcao\_salvar%'), '') AS p_sal_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'neutro' AND sig LIKE '%lancamento\_opcao\_salvar%'), '') AS p_sal_n,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%lancamento\_opcao\_excluir%'), '') AS p_exc_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'neutro' AND sig LIKE '%lancamento\_opcao\_excluir%'), '') AS p_exc_n,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%lancamento\_opcoes\_uso%'), '') AS p_uso_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'neutro' AND sig LIKE '%lancamento\_opcoes\_uso%'), '') AS p_uso_n,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE '%salvar\_card\_planejamento%'), '') AS p_card_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%salvar\_card\_planejamento%'), '') AS p_card_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE '%\_dashboard\_colecao\_core%'), '') AS p_dcol_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%\_dashboard\_colecao\_core%'), '') AS p_dcol_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE '%\_dashboard\_producao\_core%'), '') AS p_dpro_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%\_dashboard\_producao\_core%'), '') AS p_dpro_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE '%\_exportar\_produtos\_core%'), '') AS p_expo_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%\_exportar\_produtos\_core%'), '') AS p_expo_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE '%\_relatorio\_dim\_sql%'), '') AS p_rel_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%\_relatorio\_dim\_sql%'), '') AS p_rel_d,
  coalesce(max(sig) FILTER (WHERE tag = 'FN' AND kind = 'antes' AND sig LIKE '%salvar\_card\_planejamento%'), '') AS sig_card,
  coalesce(max(sig) FILTER (WHERE tag = 'FN' AND kind = 'antes' AND sig LIKE '%\_dashboard\_colecao\_core%'), '') AS sig_dcol,
  coalesce(max(sig) FILTER (WHERE tag = 'FN' AND kind = 'antes' AND sig LIKE '%\_dashboard\_producao\_core%'), '') AS sig_dpro,
  coalesce(max(sig) FILTER (WHERE tag = 'FN' AND kind = 'antes' AND sig LIKE '%\_exportar\_produtos\_core%'), '') AS sig_expo,
  coalesce(max(sig) FILTER (WHERE tag = 'FN' AND kind = 'antes' AND sig LIKE '%\_relatorio\_dim\_sql%'), '') AS sig_rel,
  coalesce(max(md5) FILTER (WHERE tag = 'NOAR' AND kind = 'prosrc' AND sig LIKE '%fn\_ncm\_oito\_digitos%'), '') AS p_ncm_fn,
  coalesce(max(md5) FILTER (WHERE tag = 'NOAR' AND kind = 'def' AND sig LIKE '%\_integracao\_exemplo%'), '') AS p_ncm_exemplo,
  coalesce(max(md5) FILTER (WHERE tag = 'NOAR' AND kind = 'def' AND sig LIKE '%\_replicar\_cards\_plan\_tecido\_core%'), '') AS p_ncm_replicar,
  count(*) FILTER (WHERE tag = 'FN') AS p_n_fn,
  count(*) FILTER (WHERE tag = 'NOAR') AS p_n_noar
FROM p
\gset
\if :{?p_n_noar}
\else
  \echo 'PARE: o blob de pins não foi lido.'
  \quit
\endif

\echo
\echo '== 0. Conexão =='
SELECT current_database() AS banco, current_user AS usuario, now() AS agora, current_setting('server_version') AS postgres;

\echo
\echo '== C. A BASE É O 59º (NCM só com 8 números + Expedição, já no ar)? As funções e os gatilhos que ele deixou têm de estar no texto dele =='
\echo '   (md5 lidos do TEXTO das migrations 20261229100000/120000/130000 pelo repin; se algo aqui sair fora, o banco NÃO está no 59º: PARE e avise)'
WITH f AS (SELECT to_regprocedure('public.fn_ncm_oito_digitos()') AS oid)
SELECT
  coalesce((SELECT md5(p.prosrc) = :'p_ncm_fn' FROM pg_proc p, f WHERE p.oid = f.oid), false) AS fn_ncm_ok,
  (SELECT count(*) FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid
     WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('modelos', 'artigos', 'aviamentos') AND g.tgname = 'trg_ncm_digitos' AND NOT g.tgisinternal AND g.tgenabled = 'O') AS gatilhos_ncm_ligados,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._integracao_exemplo(text[],integer)'))) = :'p_ncm_exemplo', false) AS exemplo_api_ok,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)'))) = :'p_ncm_replicar', false) AS replicar_ok
\gset
SELECT CASE WHEN :'fn_ncm_ok'::boolean AND :'gatilhos_ncm_ligados'::int = 3 AND :'exemplo_api_ok'::boolean AND :'replicar_ok'::boolean THEN 'OK' ELSE 'INESPERADO' END AS est_base59
\gset
SELECT :'fn_ncm_ok' AS funcao_ncm_ok, :'gatilhos_ncm_ligados' AS gatilhos_ncm_ligados_de_3, :'exemplo_api_ok' AS exemplo_api_ok, :'replicar_ok' AS replicar_ok, :'est_base59' AS estado_base_59;

\echo
\echo '== A1. 20261230100000 — LANÇAMENTO CONFIGURÁVEL (tabela lancamento_opcoes + 3 RPCs + _seed_tenant_defaults + rótulo do Relatório) =='
\echo '   ANTES = produção hoje (seed no texto de antes, as 3 RPCs ausentes, _relatorio_catalogo no texto de antes OU ausente); DEPOIS = tudo o que a ida deixa (md5 do pins.txt + tabela com RLS/policy/grants/gatilho + ACL fechada);'
\echo '   NEUTRA = depois da volta (seed de antes + as 3 RPCs no texto neutro; a tabela e os dados FICAM). Texto fora disso, ou _wipe_tenant_core sem o laço genérico = PARE.'
SELECT
  to_regclass('public.lancamento_opcoes') IS NOT NULL AS tabela_existe,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._seed_tenant_defaults(uuid)'))), '') AS seed_md5,
  to_regprocedure('public._relatorio_catalogo()') IS NOT NULL AS tem_catalogo,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._relatorio_catalogo()'))), '') AS cat_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public.lancamento_opcao_salvar(uuid,text)'))), '') AS sal_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public.lancamento_opcao_excluir(uuid)'))), '') AS exc_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public.lancamento_opcoes_uso()'))), '') AS uso_md5,
  -- _wipe_tenant_core: o laço genérico por tenant_id (é ele que apaga lancamento_opcoes no reset_loja); a guarda da ida confere estes 3 trechos
  coalesce((SELECT position('information_schema.columns' IN v) > 0 AND position('column_name = ''tenant_id''' IN v) > 0 AND position('DELETE FROM public.%I WHERE tenant_id = $1' IN v) > 0
              FROM (SELECT pg_get_functiondef(to_regprocedure('public._wipe_tenant_core(uuid,boolean)')) AS v) w), false) AS wipe_ok,
  -- estrutura do DEPOIS (a pós-condição da ida confere o mesmo): seed e as 5 funções DEFINER + search_path, sem EXECUTE para PUBLIC/anon, authenticated só nas 3 RPCs; tabela com RLS, policy de SELECT, só SELECT para authenticated
  coalesce((SELECT NOT has_function_privilege('anon', to_regprocedure('public._seed_tenant_defaults(uuid)'), 'EXECUTE') AND NOT has_function_privilege('authenticated', to_regprocedure('public._seed_tenant_defaults(uuid)'), 'EXECUTE')
              AND p.proacl::text = '{postgres=X/postgres,service_role=X/postgres}' AND p.prosecdef
              FROM pg_proc p WHERE p.oid = to_regprocedure('public._seed_tenant_defaults(uuid)')), false) AS seed_acl_ok,
  coalesce((SELECT bool_and(p.prosecdef AND p.proconfig = ARRAY['search_path=public'] AND p.proacl IS NOT NULL)
              FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
               AND p.proname IN ('_lancamento_valores_core', '_lancamento_uso_core', 'lancamento_opcao_salvar', 'lancamento_opcao_excluir', 'lancamento_opcoes_uso')
            HAVING count(*) = 5), false) AS funcoes_padrao_ok,
  coalesce(NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
                        WHERE p.pronamespace = 'public'::regnamespace AND a.grantee = 0
                          AND p.proname IN ('_lancamento_valores_core', '_lancamento_uso_core', 'lancamento_opcao_salvar', 'lancamento_opcao_excluir', 'lancamento_opcoes_uso')), false) AS sem_public_ok,
  coalesce(has_function_privilege('authenticated', to_regprocedure('public.lancamento_opcao_salvar(uuid,text)'), 'EXECUTE')
       AND has_function_privilege('authenticated', to_regprocedure('public.lancamento_opcao_excluir(uuid)'), 'EXECUTE')
       AND has_function_privilege('authenticated', to_regprocedure('public.lancamento_opcoes_uso()'), 'EXECUTE')
       AND NOT has_function_privilege('anon', to_regprocedure('public.lancamento_opcao_salvar(uuid,text)'), 'EXECUTE')
       AND NOT has_function_privilege('anon', to_regprocedure('public.lancamento_opcao_excluir(uuid)'), 'EXECUTE')
       AND NOT has_function_privilege('anon', to_regprocedure('public.lancamento_opcoes_uso()'), 'EXECUTE')
       AND NOT has_function_privilege('anon', to_regprocedure('public._lancamento_valores_core(uuid)'), 'EXECUTE')
       AND NOT has_function_privilege('authenticated', to_regprocedure('public._lancamento_valores_core(uuid)'), 'EXECUTE')
       AND NOT has_function_privilege('anon', to_regprocedure('public._lancamento_uso_core(uuid)'), 'EXECUTE')
       AND NOT has_function_privilege('authenticated', to_regprocedure('public._lancamento_uso_core(uuid)'), 'EXECUTE'), false) AS rpc_grants_ok,
  -- (sem citar a tabela pelo nome fixo: antes da ida ela NÃO existe e o parse falharia; c.oid vem do to_regclass, que dá NULL sem erro)
  coalesce((SELECT has_table_privilege('authenticated', c.oid, 'SELECT')
              AND NOT has_table_privilege('authenticated', c.oid, 'INSERT') AND NOT has_table_privilege('authenticated', c.oid, 'UPDATE')
              AND NOT has_table_privilege('authenticated', c.oid, 'DELETE') AND NOT has_table_privilege('authenticated', c.oid, 'TRUNCATE')
              AND NOT has_table_privilege('anon', c.oid, 'SELECT') AND NOT has_table_privilege('anon', c.oid, 'INSERT')
              AND NOT has_table_privilege('anon', c.oid, 'UPDATE') AND NOT has_table_privilege('anon', c.oid, 'DELETE')
              AND c.relrowsecurity
              FROM pg_class c WHERE c.oid = to_regclass('public.lancamento_opcoes')), false) AS tabela_acl_rls_ok,
  EXISTS (SELECT 1 FROM pg_policy o WHERE o.polrelid = to_regclass('public.lancamento_opcoes') AND o.polname = 'lancamento_opcoes_sel' AND o.polcmd = 'r') AS policy_ok,
  EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = to_regclass('public.lancamento_opcoes') AND g.tgname = 'audit_lancamento_opcoes' AND NOT g.tgisinternal AND g.tgenabled = 'O') AS auditoria_ok
\gset
SELECT
  CASE
    WHEN :'seed_md5' = :'p_seed_d' AND :'sal_md5' = :'p_sal_d' AND :'exc_md5' = :'p_exc_d' AND :'uso_md5' = :'p_uso_d'
         AND (NOT :'tem_catalogo'::boolean OR :'cat_md5' = :'p_cat_d')
         AND :'tabela_existe'::boolean AND :'seed_acl_ok'::boolean AND :'funcoes_padrao_ok'::boolean AND :'sem_public_ok'::boolean AND :'rpc_grants_ok'::boolean
         AND :'tabela_acl_rls_ok'::boolean AND :'policy_ok'::boolean AND :'auditoria_ok'::boolean THEN 'DEPOIS'
    -- ANTES/NEUTRA também exigem a ACL do seed (só postgres + service_role): a pós-condição da ida confere a ACL EXATA e uma ida com a ACL fora do esperado falharia LÁ DENTRO (atômica, nada muda),
    -- depois de o Passo 0 ter dito OK; aqui o Passo 0 já PARA.
    WHEN :'seed_md5' = :'p_seed_a' AND :'wipe_ok'::boolean AND :'seed_acl_ok'::boolean AND :'sal_md5' = '' AND :'exc_md5' = '' AND :'uso_md5' = ''
         AND (NOT :'tem_catalogo'::boolean OR :'cat_md5' = :'p_cat_a') THEN 'ANTES'
    WHEN :'seed_md5' = :'p_seed_a' AND :'wipe_ok'::boolean AND :'seed_acl_ok'::boolean AND :'sal_md5' = :'p_sal_n' AND :'exc_md5' = :'p_exc_n' AND :'uso_md5' = :'p_uso_n'
         AND :'tabela_existe'::boolean AND (NOT :'tem_catalogo'::boolean OR :'cat_md5' = :'p_cat_a') THEN 'NEUTRA'
    ELSE 'INESPERADO' END AS est_100000
\gset
SELECT left(:'seed_md5', 8) AS seed_achado, left(:'p_seed_a', 8) AS seed_antes, left(:'p_seed_d', 8) AS seed_depois,
       CASE WHEN :'tem_catalogo'::boolean THEN left(:'cat_md5', 8) ELSE 'ausente' END AS catalogo_achado, left(:'p_cat_a', 8) AS catalogo_antes, left(:'p_cat_d', 8) AS catalogo_depois,
       coalesce(nullif(left(:'sal_md5', 8), ''), 'ausente') AS salvar_achado, left(:'p_sal_d', 8) AS salvar_depois, left(:'p_sal_n', 8) AS salvar_neutro,
       coalesce(nullif(left(:'exc_md5', 8), ''), 'ausente') AS excluir_achado, left(:'p_exc_d', 8) AS excluir_depois, left(:'p_exc_n', 8) AS excluir_neutro,
       coalesce(nullif(left(:'uso_md5', 8), ''), 'ausente') AS uso_achado, left(:'p_uso_d', 8) AS uso_depois, left(:'p_uso_n', 8) AS uso_neutro;
SELECT :'tabela_existe' AS tabela_existe, :'wipe_ok' AS wipe_tenant_core_ok, :'seed_acl_ok' AS seed_acl_ok,
       CASE WHEN :'est_100000' = 'ANTES' THEN 'n/a' ELSE :'funcoes_padrao_ok' END AS funcoes_padrao_ok, :'sem_public_ok' AS sem_public_ok,
       CASE WHEN :'est_100000' = 'ANTES' THEN 'n/a' ELSE :'rpc_grants_ok' END AS rpc_grants_ok, CASE WHEN :'est_100000' = 'ANTES' THEN 'n/a' ELSE :'tabela_acl_rls_ok' END AS tabela_acl_rls_ok,
       CASE WHEN :'est_100000' = 'ANTES' THEN 'n/a' ELSE :'policy_ok' END AS policy_ok, CASE WHEN :'est_100000' = 'ANTES' THEN 'n/a' ELSE :'auditoria_ok' END AS auditoria_ok, :'est_100000' AS estado_lancamento;
\echo '   (ACL/estrutura só contam no DEPOIS; antes da ida a tabela e as 3 RPCs não existem de propósito. Tabela existindo no ANTES = sobra de um _down_drop sem apagar a tabela: a ida a reaproveita.)'

\echo
\echo '== A2. 20261230110000 — STATUS "Aprovado" + LACRADO + MOLDE (2 colunas em modelos + 5 funções) =='
\echo '   ANTES = produção hoje (5 funções no texto de antes e as colunas ausentes); DEPOIS = 5 funções no texto novo + colunas no formato certo + ACL/atributos das 5; NEUTRA = depois da volta (5 funções de antes, as colunas e os valores FICAM).'
SELECT
  coalesce(md5(pg_get_functiondef(to_regprocedure(:'sig_card'))), '') AS card_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure(:'sig_dcol'))), '') AS dcol_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure(:'sig_dpro'))), '') AS dpro_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure(:'sig_expo'))), '') AS expo_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure(:'sig_rel'))), '') AS rel_md5,
  (SELECT count(*) FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'modelos' AND i.column_name IN ('lacrado', 'molde')) AS n_colunas,
  coalesce((SELECT i.data_type = 'boolean' AND i.is_nullable = 'NO' AND coalesce(i.column_default, '') = 'false'
              FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'modelos' AND i.column_name = 'lacrado'), false) AS lacrado_formato_ok,
  coalesce((SELECT i.data_type = 'text' FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'modelos' AND i.column_name = 'molde'), false) AS molde_formato_ok,
  -- ACL/atributos das 5 (fatos estruturais, iguais aos que a pós-condição da ida confere): search_path=public em todas; DEFINER nas 4 primeiras (a _relatorio_dim_sql é INVOKER IMMUTABLE)
  coalesce((SELECT bool_and(CASE p.oid
                       WHEN to_regprocedure(:'sig_card') THEN coalesce(p.proacl::text, '') = '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}' AND p.prosecdef AND p.provolatile = 'v'
                       WHEN to_regprocedure(:'sig_dcol') THEN coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}' AND p.prosecdef AND p.provolatile = 's'
                       WHEN to_regprocedure(:'sig_dpro') THEN coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}' AND p.prosecdef AND p.provolatile = 's'
                       WHEN to_regprocedure(:'sig_expo') THEN coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}' AND p.prosecdef AND p.provolatile = 's'
                       WHEN to_regprocedure(:'sig_rel')  THEN coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}' AND NOT p.prosecdef AND p.provolatile = 'i'
                       ELSE false END AND p.proconfig = ARRAY['search_path=public'])
              FROM pg_proc p WHERE p.oid IN (to_regprocedure(:'sig_card'), to_regprocedure(:'sig_dcol'), to_regprocedure(:'sig_dpro'), to_regprocedure(:'sig_expo'), to_regprocedure(:'sig_rel'))
            HAVING count(*) = 5), false) AS acl5_ok,
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = '_exportar_produtos_core') AS sobrecargas_exportar_core,
  to_regclass('public.lancamento_opcoes') IS NOT NULL AS irma_lancamento_aplicada
\gset
SELECT
  CASE
    WHEN :'card_md5' = :'p_card_d' AND :'dcol_md5' = :'p_dcol_d' AND :'dpro_md5' = :'p_dpro_d' AND :'expo_md5' = :'p_expo_d' AND :'rel_md5' = :'p_rel_d'
         AND :'n_colunas'::int = 2 AND :'lacrado_formato_ok'::boolean AND :'molde_formato_ok'::boolean AND :'acl5_ok'::boolean AND :'sobrecargas_exportar_core'::int = 1 THEN 'DEPOIS'
    WHEN :'card_md5' = :'p_card_a' AND :'dcol_md5' = :'p_dcol_a' AND :'dpro_md5' = :'p_dpro_a' AND :'expo_md5' = :'p_expo_a' AND :'rel_md5' = :'p_rel_a'
         AND :'acl5_ok'::boolean AND :'sobrecargas_exportar_core'::int = 1 AND :'n_colunas'::int = 0 THEN 'ANTES'
    WHEN :'card_md5' = :'p_card_a' AND :'dcol_md5' = :'p_dcol_a' AND :'dpro_md5' = :'p_dpro_a' AND :'expo_md5' = :'p_expo_a' AND :'rel_md5' = :'p_rel_a'
         AND :'acl5_ok'::boolean AND :'sobrecargas_exportar_core'::int = 1 AND :'n_colunas'::int = 2 AND :'lacrado_formato_ok'::boolean AND :'molde_formato_ok'::boolean THEN 'NEUTRA'
    ELSE 'INESPERADO' END AS est_110000
\gset
-- a ORDEM (a SLM exige a tabela da Lançamento): resultado SEPARADO do estado, para a volta poder ler o estado de cada migration sem ser barrada por este
SELECT CASE WHEN :'est_110000' = 'DEPOIS' AND :'est_100000' <> 'DEPOIS' THEN 'INESPERADO'
            WHEN :'est_110000' <> 'ANTES' AND NOT :'irma_lancamento_aplicada'::boolean THEN 'INESPERADO'
            ELSE 'OK' END AS est_ordem
\gset
SELECT 'salvar_card_planejamento' AS funcao, left(:'card_md5', 8) AS achado, left(:'p_card_a', 8) AS antes, left(:'p_card_d', 8) AS depois
UNION ALL SELECT '_dashboard_colecao_core', left(:'dcol_md5', 8), left(:'p_dcol_a', 8), left(:'p_dcol_d', 8)
UNION ALL SELECT '_dashboard_producao_core', left(:'dpro_md5', 8), left(:'p_dpro_a', 8), left(:'p_dpro_d', 8)
UNION ALL SELECT '_exportar_produtos_core', left(:'expo_md5', 8), left(:'p_expo_a', 8), left(:'p_expo_d', 8)
UNION ALL SELECT '_relatorio_dim_sql', left(:'rel_md5', 8), left(:'p_rel_a', 8), left(:'p_rel_d', 8);
SELECT :'n_colunas' AS colunas_lacrado_molde_de_2, CASE WHEN :'n_colunas'::int = 0 THEN 'n/a' ELSE :'lacrado_formato_ok' END AS lacrado_formato_ok, CASE WHEN :'n_colunas'::int = 0 THEN 'n/a' ELSE :'molde_formato_ok' END AS molde_formato_ok, :'acl5_ok' AS acl_e_atributos_das_5_ok,
       :'sobrecargas_exportar_core' AS sobrecargas_exportar_core_deve_ser_1, :'irma_lancamento_aplicada' AS tabela_lancamento_existe, :'est_110000' AS estado_status_lacrado_molde, :'est_ordem' AS ordem_das_duas;
\echo '   (a ordem exige: Status/Lacrado/Molde DEPOIS só com a Lançamento DEPOIS; e só se aplica a SLM sobre a tabela da Lançamento, que a ida da Lançamento cria.)'

\echo
\echo '== B. VALORES DE LANÇAMENTO JÁ EM USO (as 8 fontes) — a ida RECUSA se algum NÃO for inteiro positivo; os fora de 1..5 viram opção extra =='
\echo '   (modelos/produtos_acabados/produtos_importados.semana, colecao_semanas.semana, colecao_semana_categorias.semana, colecao_subcolecoes.semanas e as chaves de datas_semanas, colecao_pv_itens.qtd_semanas)'
\echo '   Se a lista "1_invalido" abaixo tiver QUALQUER linha: PARE e avise (corrigir o dado e rodar de novo). "2_fora_de_1a5" é só aviso.'
WITH v AS (
  SELECT tenant_id, 'modelos.semana' AS fonte, semana::text AS valor FROM public.modelos
  UNION ALL SELECT tenant_id, 'produtos_acabados.semana', semana::text FROM public.produtos_acabados
  UNION ALL SELECT tenant_id, 'produtos_importados.semana', semana::text FROM public.produtos_importados
  UNION ALL SELECT tenant_id, 'colecao_semanas.semana', semana::text FROM public.colecao_semanas
  UNION ALL SELECT tenant_id, 'colecao_semana_categorias.semana', semana::text FROM public.colecao_semana_categorias
  UNION ALL SELECT DISTINCT c.tenant_id, 'colecao_subcolecoes.semanas', e::text FROM public.colecao_subcolecoes c CROSS JOIN LATERAL unnest(c.semanas) e
  UNION ALL SELECT c.tenant_id, 'colecao_subcolecoes.datas_semanas', k FROM public.colecao_subcolecoes c
    CROSS JOIN LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(c.datas_semanas) = 'object' THEN c.datas_semanas ELSE '{}'::jsonb END) k
  UNION ALL SELECT i.tenant_id, 'colecao_pv_itens.qtd_semanas', k FROM public.colecao_pv_itens i
    CROSS JOIN LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(i.qtd_semanas) = 'object' THEN i.qtd_semanas ELSE '{}'::jsonb END) k
)
SELECT '1_invalido' AS passo, coalesce(t.nome, '(sem loja)') AS loja, v.fonte, '[' || v.valor || ']' AS valor, count(*) AS qtd
  FROM v LEFT JOIN public.tenants t ON t.id = v.tenant_id
 WHERE nullif(btrim(v.valor), '') IS NOT NULL AND v.valor !~ '^[1-9][0-9]{0,8}$'
 GROUP BY 1, 2, 3, 4
UNION ALL
SELECT '2_fora_de_1a5', coalesce(t.nome, '(sem loja)'), v.fonte, v.valor, count(*)
  FROM v LEFT JOIN public.tenants t ON t.id = v.tenant_id
 WHERE CASE WHEN v.valor ~ '^[1-9][0-9]{0,8}$' THEN v.valor::bigint END > 5
 GROUP BY 1, 2, 3, 4
ORDER BY 1, 2, 3, 4;
WITH v AS (
  SELECT semana::text AS valor FROM public.modelos
  UNION ALL SELECT semana::text FROM public.produtos_acabados
  UNION ALL SELECT semana::text FROM public.produtos_importados
  UNION ALL SELECT semana::text FROM public.colecao_semanas
  UNION ALL SELECT semana::text FROM public.colecao_semana_categorias
  UNION ALL SELECT DISTINCT e::text FROM public.colecao_subcolecoes c CROSS JOIN LATERAL unnest(c.semanas) e
  UNION ALL SELECT k FROM public.colecao_subcolecoes c
    CROSS JOIN LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(c.datas_semanas) = 'object' THEN c.datas_semanas ELSE '{}'::jsonb END) k
  UNION ALL SELECT k FROM public.colecao_pv_itens i
    CROSS JOIN LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(i.qtd_semanas) = 'object' THEN i.qtd_semanas ELSE '{}'::jsonb END) k
)
SELECT count(*) FILTER (WHERE nullif(btrim(valor), '') IS NOT NULL AND valor !~ '^[1-9][0-9]{0,8}$') AS n_invalidos,
       count(*) FILTER (WHERE CASE WHEN valor ~ '^[1-9][0-9]{0,8}$' THEN valor::bigint END > 5) AS n_fora_1a5
  FROM v
\gset
SELECT :'n_invalidos' AS valores_invalidos_deve_ser_0, :'n_fora_1a5' AS valores_fora_de_1a5_so_aviso;

\echo
\echo '== D. Dados novos e status em uso (informativo; os números do DEPOIS são conferidos pela ida) =='
\echo '   status_planejamento em uso por loja (vazio = Em planejamento; "aprovado" é valor novo: hoje tem de ser 0):'
SELECT coalesce(t.nome, '(sem loja)') AS loja, coalesce(nullif(btrim(m.status_planejamento), ''), '(vazio = Em planejamento)') AS status, count(*) AS cards
  FROM public.modelos m LEFT JOIN public.tenants t ON t.id = m.tenant_id
 GROUP BY 1, 2 ORDER BY 1, 3 DESC;
SELECT count(*) AS n_aprovados FROM public.modelos WHERE lower(btrim(coalesce(status_planejamento, ''))) = 'aprovado'
\gset
SELECT count(*) AS n_lojas FROM public.tenants
\gset
SELECT (SELECT count(*) FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'modelos' AND i.column_name IN ('lacrado', 'molde')) = 2 AS tem_cols
\gset
\if :tem_cols
  SELECT count(*) FILTER (WHERE lacrado IS TRUE) AS n_lacrado, count(*) FILTER (WHERE molde IS NOT NULL) AS n_molde FROM public.modelos
  \gset
\else
  \set n_lacrado 0
  \set n_molde 0
\endif
SELECT to_regclass('public.lancamento_opcoes') IS NOT NULL AS tem_tab
\gset
\if :tem_tab
  SELECT count(*) AS n_opcoes FROM public.lancamento_opcoes
  \gset
  SELECT count(*) AS n_lojas_sem_1a5 FROM public.tenants t
   WHERE EXISTS (SELECT 1 FROM generate_series(1, 5) g(n) WHERE NOT EXISTS (SELECT 1 FROM public.lancamento_opcoes o WHERE o.tenant_id = t.id AND o.numero = g.n))
  \gset
  -- loja SEM NENHUMA opção: é o que a ida tem de garantir SEMPRE (a migration semeia 1 a 5 só para loja sem linha, e a RPC de excluir recusa a última). "Sem a lista 1 a 5" (acima) pode ser
  -- legítimo depois de uma volta + ida refeita: a loja pode ter removido uma opção que não usava; por isso a ida só exige a lista COMPLETA na 1ª vez (tabela nova).
  SELECT count(*) AS n_lojas_sem_opcao FROM public.tenants t
   WHERE NOT EXISTS (SELECT 1 FROM public.lancamento_opcoes o WHERE o.tenant_id = t.id)
  \gset
  SELECT count(*) AS n_nome_diferente FROM public.lancamento_opcoes WHERE nome <> numero::text
  \gset
\else
  \set n_opcoes 0
  \set n_lojas_sem_1a5 0
  \set n_lojas_sem_opcao 0
  \set n_nome_diferente 0
\endif
SELECT :'n_lojas' AS lojas, :'n_aprovados' AS cards_aprovados, :'n_lacrado' AS cards_lacrados, :'n_molde' AS cards_com_molde, :'n_opcoes' AS opcoes_de_lancamento,
       :'n_lojas_sem_1a5' AS lojas_sem_a_lista_1_a_5, :'n_lojas_sem_opcao' AS lojas_sem_nenhuma_opcao, :'n_nome_diferente' AS opcoes_com_nome_diferente_do_numero;

\echo
\echo '== P. PÓS-IDA (só aparece com as 2 migrations aplicadas): a lista de Lançamento por loja e os md5 vivos das funções =='
SELECT (:'est_100000' = 'DEPOIS' AND :'est_110000' = 'DEPOIS') AS mostra_p
\gset
\if :mostra_p
  SELECT coalesce(t.nome, '(sem loja)') AS loja, count(o.*) AS opcoes,
         string_agg(o.numero || '=' || o.nome, ' | ' ORDER BY o.numero) AS lista_numero_igual_nome
    FROM public.tenants t LEFT JOIN public.lancamento_opcoes o ON o.tenant_id = t.id
   GROUP BY t.id, t.nome ORDER BY t.nome;
SELECT 'seed' AS funcao, left(:'seed_md5', 8) AS md5_vivo, left(:'p_seed_d', 8) AS md5_depois
UNION ALL SELECT 'salvar_card_planejamento', left(:'card_md5', 8), left(:'p_card_d', 8)
UNION ALL SELECT '_dashboard_colecao_core', left(:'dcol_md5', 8), left(:'p_dcol_d', 8)
UNION ALL SELECT '_dashboard_producao_core', left(:'dpro_md5', 8), left(:'p_dpro_d', 8)
UNION ALL SELECT '_exportar_produtos_core', left(:'expo_md5', 8), left(:'p_expo_d', 8)
UNION ALL SELECT '_relatorio_dim_sql', left(:'rel_md5', 8), left(:'p_rel_d', 8)
UNION ALL SELECT 'lancamento_opcao_salvar', coalesce(nullif(left(:'sal_md5', 8), ''), 'ausente'), left(:'p_sal_d', 8)
UNION ALL SELECT 'lancamento_opcao_excluir', coalesce(nullif(left(:'exc_md5', 8), ''), 'ausente'), left(:'p_exc_d', 8)
UNION ALL SELECT 'lancamento_opcoes_uso', coalesce(nullif(left(:'uso_md5', 8), ''), 'ausente'), left(:'p_uso_d', 8)
UNION ALL SELECT '_relatorio_catalogo', CASE WHEN :'tem_catalogo'::boolean THEN left(:'cat_md5', 8) ELSE 'ausente' END, left(:'p_cat_d', 8);
\else
  \echo '   (as 2 migrations ainda não estão aplicadas: nada a mostrar aqui — esperado antes da ida e depois da volta)'
\endif
\echo '== FIM P =='

\echo
\echo '== E. Horário calmo? (atividade agora). A ida da Lançamento cria uma policy (o hook do Supabase prende ~23 tabelas de login/arquivos/tempo real até o COMMIT) e a da SLM pega a tabela modelos por instantes =='
SELECT
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid())                 AS consultas_ativas,
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname = current_database() AND xact_start < now() - interval '1 minute'
       AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid())                        AS transacoes_com_mais_de_1min__esperado_0;

\echo
\echo '== F. Provedor de locale do banco (INFORMATIVO, sem PARE): i = ICU, c = libc. So importa para um Molde com espaço não separável (NBSP) enviado CRU pela API; a tela nunca manda isso =='
SELECT datlocprovider FROM pg_database WHERE datname = current_database();
SELECT datlocprovider AS datloc FROM pg_database WHERE datname = current_database()
\gset

\echo
\echo '== RESULTADO (linhas que o passo0.sh/ida.sh/volta.sh leem; não edite) =='
\echo RESULTADO base59 :est_base59
\echo RESULTADO m100000 :est_100000
\echo RESULTADO m110000 :est_110000
\echo RESULTADO ordem :est_ordem
\echo RESULTADO invalidos :n_invalidos
\echo RESULTADO fora_de_1a5 :n_fora_1a5
\echo RESULTADO lojas :n_lojas
\echo RESULTADO tabela_lancamento :tem_tab
\echo RESULTADO opcoes :n_opcoes
\echo RESULTADO lojas_sem_1a5 :n_lojas_sem_1a5
\echo RESULTADO lojas_sem_opcao :n_lojas_sem_opcao
\echo RESULTADO opcoes_nome_diferente :n_nome_diferente
\echo RESULTADO aprovados :n_aprovados
\echo RESULTADO lacrados :n_lacrado
\echo RESULTADO moldes :n_molde
\echo RESULTADO datlocprovider :datloc
ROLLBACK;
