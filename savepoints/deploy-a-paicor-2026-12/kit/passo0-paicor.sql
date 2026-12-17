-- DEPLOY A (parte "Integração pai por cor": 20261231300000 + 310000 + 320000) — PASSO 0 (SÓ LEITURA) contra PRODUÇÃO.
-- Rodar (molde do 61º; o kit conjunto do Deploy A absorve isto no passo0.sh dele):
--   psql "$DB" -X -q -v ON_ERROR_STOP=1 -v "pins=$(awk '$1=="FN"{printf "FN|%s|%s|%s|\n",$2,$3,$4} $1=="NOAR"{printf "NOAR|%s|%s|%s|%s\n",$2,$3,$4,$5}' pins-paicor.txt)" -f passo0-paicor.sql
-- É uma transação READ ONLY (o servidor recusa qualquer escrita) e termina em ROLLBACK. Nenhum md5 está escrito aqui: vêm do pins-paicor.txt (-v pins=...), lido do TEXTO das migrations.
-- A prova de que NÃO há outra migration pendente entre produção e HEAD (lição do incidente do 54º) é do REPOSITÓRIO, não do banco: o passo0.sh conjunto faz `git log` das migrations
-- (tem de listar EXATAMENTE a E1 130000..180000 + a Entrada 250000/260000 + estas 3) — não existe em SQL.
--
-- COMO LER: todo estado fora do esperado aparece com a palavra em MAIÚSCULAS I-N-E-S-P-E-R-A-D-O (escrita junta) numa linha de estado e na linha "RESULTADO ... situacao". Se aparecer = PARE e avise
-- (nada foi aplicado). A MESMA leitura serve a ida, a re-ida e a volta: cada migration diz ANTES | DEPOIS | NEUTRA (só a 300000: depois da volta SEM o _down_drop — helper, colunas e índice ficam,
-- o CHECK volta a 2 valores) e a "situacao" resume: PRE-IDA (as 3 em ANTES, 0 integrável, 0 linha: pronto para a ida) | MEIO (ida ou volta no meio) | POS-IDA (as 3 em DEPOIS) | NEUTRA (voltou sem
-- _down_drop; a re-ida exige 0 integrável e 0 "variante sem pai") | INESPERADO.
--
-- O QUE ESTE PASSO 0 PROVA (final-review T8b, "Roteiro da parte pai-cor do kit"):
--   A1 300000 schema: helper _sku_config_sem_tamanho (ANTES = ausente; DEPOIS = md5 + ACL só service_role + atributos), colunas variante_key/tamanho_key, CHECK integracao_linhas_tipo_chk
--      (2 valores = ANTES; 3 = DEPOIS), índice único parcial integracao_linhas_pai_unico;
--   A2 310000 / A3 320000: o md5 vivo das 3 funções de cada uma (ANTES | DEPOIS) + ACL/atributos exatos de hoje (as ANTES do pai-cor) + as dependências no md5 que a guarda da ida exige
--      (6 na 310000, 1 na 320000) + as 2 "intocadas" (_integracao_confirmar, _exportar_produtos_core);
--   B  ordem LIFO coerente (320000 DEPOIS exige 310000 DEPOIS exige 300000 DEPOIS; NEUTRA exige as outras 2 em ANTES);
--   C  pg_default_acl do `postgres` em public para funções = authenticated + postgres + service_role (a pós-condição do helper exige a ACL EXATA; vale para o Deploy A inteiro);
--   D  dados: integracao_produtos com estado integravel/integrado = 0 e integracao_linhas = 0 (PRE-IDA e NEUTRA: ≠ 0 ⇒ PARE e PERGUNTAR ao dono — reprocesso ou voltar+marcar; este script NUNCA decide);
--      e "produto com variante sem pai" = 0 (a API nova dá 500 na resposta que contém esse produto);
--   E  informativo: integracao_chaves ativas (ficam), Formato do SKU (partes) por loja × ref_sku marcado (a falta nova), horário calmo, provedor de locale.
--
-- Não ponha a palavra de estado ruim em \echo nem em nome de coluna: só valores de estado podem tê-la.

\set ON_ERROR_STOP on
\pset null '(nulo)'
\pset pager off
\if :{?pins}
\else
  \echo 'PARE: falta o -v pins (os md5 do pins-paicor.txt): veja o comando no cabeçalho deste arquivo.'
  \quit
\endif
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL lock_timeout = '2s';

-- md5 do pins-paicor.txt (blob "<TAG>|<tipo>|<assinatura>|<md5>|<origem>" por linha) -> variáveis do psql
WITH p AS (
  SELECT split_part(l, '|', 1) AS tag, split_part(l, '|', 2) AS kind, split_part(l, '|', 3) AS sig, split_part(l, '|', 4) AS md5
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE btrim(l) <> ''
)
SELECT
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE 'public.\_integracao\_retrato\_core(%'), '') AS p_ret_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE 'public.\_integracao\_retrato\_core(%'), '') AS p_ret_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE 'public.integracao\_marcar(%'), '') AS p_mar_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE 'public.integracao\_marcar(%'), '') AS p_mar_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE 'public.\_integracao\_exemplo(%'), '') AS p_exe_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE 'public.\_integracao\_exemplo(%'), '') AS p_exe_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE 'public.\_integracao\_ler(%'), '') AS p_ler_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE 'public.\_integracao\_ler(%'), '') AS p_ler_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE 'public.integracao\_gerar\_json\_ler(%'), '') AS p_gjl_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE 'public.integracao\_gerar\_json\_ler(%'), '') AS p_gjl_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes'  AND sig LIKE 'public.integracao\_listar(%'), '') AS p_lis_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE 'public.integracao\_listar(%'), '') AS p_lis_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE 'public.\_sku\_config\_sem\_tamanho(%'), '') AS p_help_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'dep' AND sig LIKE 'public.\_integracao\_valores(%'), '') AS p_dep_valores,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'dep' AND sig LIKE 'public.\_integracao\_nome\_sublinha(%'), '') AS p_dep_nome,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'dep' AND sig LIKE 'public.\_integracao\_titulo\_sublinha(%'), '') AS p_dep_titulo,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'dep' AND sig LIKE 'public.\_sku\_resolver(%'), '') AS p_dep_resolver,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'dep' AND sig LIKE 'public.\_sku\_variante\_key(%'), '') AS p_dep_vkey,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'dep' AND sig LIKE 'public.\_skus\_calc\_ref\_tipo(%'), '') AS p_dep_calc,
  coalesce(max(md5) FILTER (WHERE tag = 'NOAR' AND kind = 'def' AND sig LIKE 'public.\_integracao\_confirmar(%'), '') AS p_noar_conf,
  coalesce(max(md5) FILTER (WHERE tag = 'NOAR' AND kind = 'def' AND sig LIKE 'public.\_exportar\_produtos\_core(%'), '') AS p_noar_expo,
  count(*) FILTER (WHERE tag = 'FN') AS p_n_fn,
  count(*) FILTER (WHERE tag = 'NOAR') AS p_n_noar
FROM p
\gset
\if :{?p_n_noar}
\else
  \echo 'PARE: o blob de pins não foi lido.'
  \quit
\endif
-- o blob tem de trazer TODAS as linhas esperadas (19 FN = 6 antes + 7 depois + 6 dep; 2 NOAR): senão um md5 vazio faria "ANTES"/"DEPOIS" casarem com função ausente
SELECT (:'p_n_fn'::int = 19 AND :'p_n_noar'::int = 2
        AND :'p_ret_a' <> '' AND :'p_ret_d' <> '' AND :'p_mar_a' <> '' AND :'p_mar_d' <> '' AND :'p_exe_a' <> '' AND :'p_exe_d' <> ''
        AND :'p_ler_a' <> '' AND :'p_ler_d' <> '' AND :'p_gjl_a' <> '' AND :'p_gjl_d' <> '' AND :'p_lis_a' <> '' AND :'p_lis_d' <> '' AND :'p_help_d' <> ''
        AND :'p_dep_valores' <> '' AND :'p_dep_nome' <> '' AND :'p_dep_titulo' <> '' AND :'p_dep_resolver' <> '' AND :'p_dep_vkey' <> '' AND :'p_dep_calc' <> ''
        AND :'p_noar_conf' <> '' AND :'p_noar_expo' <> '') AS pins_completos
\gset
\if :pins_completos
\else
  \echo 'PARE: o blob de pins está incompleto (esperado 19 linhas FN e 2 NOAR com md5): refaça o pins-paicor.txt.'
  \quit
\endif

\echo
\echo '== 0. Conexão =='
SELECT current_database() AS banco, current_user AS usuario, now() AS agora, current_setting('server_version') AS postgres;

\echo
\echo '== A1. 20261231300000 — SCHEMA (helper _sku_config_sem_tamanho + colunas variante_key/tamanho_key + CHECK de 3 valores + índice integracao_linhas_pai_unico) =='
\echo '   ANTES = produção hoje (helper ausente, 0 colunas, CHECK de 2 valores, sem índice) | DEPOIS = tudo no lugar (helper no md5 do pins, só service_role, CHECK de 3) | NEUTRA = depois da volta SEM o _down_drop (CHECK de 2, o resto FICA).'
SELECT
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._sku_config_sem_tamanho(jsonb)'))), '') AS help_md5,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_sku_config_sem_tamanho') AS help_n,
  (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND NOT a.attisdropped AND a.attname IN ('variante_key', 'tamanho_key')) AS col_n,
  (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND NOT a.attisdropped AND NOT a.attnotnull AND a.atthasdef IS FALSE
      AND ((a.attname = 'variante_key' AND format_type(a.atttypid, a.atttypmod) = 'uuid') OR (a.attname = 'tamanho_key' AND format_type(a.atttypid, a.atttypmod) = 'text'))) AS col_ok_n,
  coalesce((SELECT pg_get_constraintdef(c.oid) || '|' || c.convalidated::text FROM pg_constraint c WHERE c.conrelid = to_regclass('public.integracao_linhas') AND c.conname = 'integracao_linhas_tipo_chk'), 'ausente') AS chk,
  coalesce((SELECT pg_get_indexdef(i.indexrelid) || '|' || i.indisunique::text || '|' || i.indisvalid::text || '|' || i.indisready::text FROM pg_index i
             WHERE i.indexrelid = to_regclass('public.integracao_linhas_pai_unico') AND i.indrelid = to_regclass('public.integracao_linhas')), 'ausente') AS idx,
  -- ACL exata (ordem normalizada, como a pós-condição da migration) + atributos do helper: INVOKER, STRICT, IMMUTABLE, search_path=public, retorna jsonb, só service_role executa
  coalesce(EXISTS (SELECT 1 FROM pg_proc p
                    WHERE p.oid = to_regprocedure('public._sku_config_sem_tamanho(jsonb)')
                      AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]
                      AND NOT p.prosecdef AND p.proisstrict AND p.provolatile = 'i' AND p.proconfig = ARRAY['search_path=public']::text[] AND p.prorettype = 'jsonb'::regtype), false) AS help_atrib_ok,
  coalesce(NOT has_function_privilege('anon', to_regprocedure('public._sku_config_sem_tamanho(jsonb)'), 'EXECUTE')
       AND NOT has_function_privilege('authenticated', to_regprocedure('public._sku_config_sem_tamanho(jsonb)'), 'EXECUTE')
       AND has_function_privilege('service_role', to_regprocedure('public._sku_config_sem_tamanho(jsonb)'), 'EXECUTE'), false) AS help_priv_ok
\gset
SELECT CASE
    WHEN :'help_md5' = '' AND :'help_n'::int = 0 AND :'col_n'::int = 0
         AND :'chk' = 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''variante''::text])))|true' AND :'idx' = 'ausente' THEN 'ANTES'
    WHEN :'help_md5' = :'p_help_d' AND :'help_n'::int = 1 AND :'help_atrib_ok'::boolean AND :'help_priv_ok'::boolean AND :'col_ok_n'::int = 2
         AND :'idx' = 'CREATE UNIQUE INDEX integracao_linhas_pai_unico ON public.integracao_linhas USING btree (modelo_id, variante_key) WHERE (tipo = ''pai''::text)|true|true|true'
         AND :'chk' = 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''pai''::text, ''variante''::text])))|true' THEN 'DEPOIS'
    WHEN :'help_md5' = :'p_help_d' AND :'help_n'::int = 1 AND :'help_atrib_ok'::boolean AND :'help_priv_ok'::boolean AND :'col_ok_n'::int = 2
         AND :'idx' = 'CREATE UNIQUE INDEX integracao_linhas_pai_unico ON public.integracao_linhas USING btree (modelo_id, variante_key) WHERE (tipo = ''pai''::text)|true|true|true'
         AND :'chk' = 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''variante''::text])))|true' THEN 'NEUTRA'
    ELSE 'INESPERADO' END AS est_300000
\gset
SELECT 'public._sku_config_sem_tamanho(jsonb)' AS objeto, coalesce(nullif(left(:'help_md5', 8), ''), 'ausente') AS achado, 'ausente' AS antes, left(:'p_help_d', 8) AS depois
UNION ALL SELECT 'colunas variante_key/tamanho_key (de 2)', :'col_n', '0', '2 (uuid/text, NULL, sem default)'
UNION ALL SELECT 'CHECK integracao_linhas_tipo_chk', CASE WHEN :'chk' LIKE '%''pai''%' THEN '3 valores' WHEN :'chk' = 'ausente' THEN 'ausente' ELSE '2 valores' END, '2 valores', '3 valores'
UNION ALL SELECT 'índice integracao_linhas_pai_unico', CASE WHEN :'idx' = 'ausente' THEN 'ausente' ELSE 'existe' END, 'ausente', 'existe, único, válido';
SELECT CASE WHEN :'est_300000' = 'ANTES' THEN 'n/a' ELSE :'help_atrib_ok' END AS helper_acl_e_atributos_ok, CASE WHEN :'est_300000' = 'ANTES' THEN 'n/a' ELSE :'help_priv_ok' END AS helper_so_service_role, :'est_300000' AS estado_300000_schema;

\echo
\echo '== A2. 20261231310000 — RETRATO v=6 (_integracao_retrato_core, integracao_marcar, _integracao_exemplo) =='
\echo '   ANTES = produção hoje (os 3 no md5 do pins, as 6 dependências no md5 que a guarda exige) | DEPOIS = os 3 no md5 do pins. ACL/atributos = os de hoje em qualquer estado (CREATE OR REPLACE preserva).'
SELECT
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._integracao_retrato_core(uuid,text[],jsonb)'))), '') AS ret_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public.integracao_marcar(jsonb)'))), '') AS mar_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._integracao_exemplo(text[],integer)'))), '') AS exe_md5,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_integracao_retrato_core', 'integracao_marcar', '_integracao_exemplo')) AS n310,
  coalesce((SELECT bool_and(p.prosecdef = e.definer AND p.proconfig = ARRAY['search_path=public']::text[]
                            AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = e.acl)
              FROM (VALUES ('public._integracao_retrato_core(uuid,text[],jsonb)', true,  ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
                           ('public.integracao_marcar(jsonb)',                    true,  ARRAY['authenticated=X/postgres', 'postgres=X/postgres', 'service_role=X/postgres']::text[]),
                           ('public._integracao_exemplo(text[],integer)',         false, ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[])) AS e(sig, definer, acl)
              JOIN pg_proc p ON p.oid = to_regprocedure(e.sig)
            HAVING count(*) = 3), false) AS atrib310_ok,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._integracao_valores(integracao_linhas,text[],text[])'))), '') AS dep_valores,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._integracao_nome_sublinha(text,text,text,text,text)'))), '') AS dep_nome,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._integracao_titulo_sublinha(text,text,text,text)'))), '') AS dep_titulo,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb)'))), '') AS dep_resolver,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._sku_variante_key(uuid,uuid)'))), '') AS dep_vkey,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._skus_calc_ref_tipo(uuid,text,text)'))), '') AS dep_calc
\gset
SELECT (:'dep_valores' = :'p_dep_valores' AND :'dep_nome' = :'p_dep_nome' AND :'dep_titulo' = :'p_dep_titulo' AND :'dep_resolver' = :'p_dep_resolver'
        AND :'dep_vkey' = :'p_dep_vkey' AND :'dep_calc' = :'p_dep_calc') AS deps6_ok
\gset
SELECT CASE
    WHEN :'ret_md5' = :'p_ret_d' AND :'mar_md5' = :'p_mar_d' AND :'exe_md5' = :'p_exe_d' AND :'n310'::int = 3 AND :'atrib310_ok'::boolean THEN 'DEPOIS'
    WHEN :'ret_md5' = :'p_ret_a' AND :'mar_md5' = :'p_mar_a' AND :'exe_md5' = :'p_exe_a' AND :'n310'::int = 3 AND :'atrib310_ok'::boolean AND :'deps6_ok'::boolean THEN 'ANTES'
    ELSE 'INESPERADO' END AS est_310000
\gset
SELECT '_integracao_retrato_core' AS funcao, left(:'ret_md5', 8) AS achado, left(:'p_ret_a', 8) AS antes, left(:'p_ret_d', 8) AS depois
UNION ALL SELECT 'integracao_marcar', left(:'mar_md5', 8), left(:'p_mar_a', 8), left(:'p_mar_d', 8)
UNION ALL SELECT '_integracao_exemplo', left(:'exe_md5', 8), left(:'p_exe_a', 8), left(:'p_exe_d', 8)
UNION ALL SELECT '(dep) _integracao_valores', left(:'dep_valores', 8), left(:'p_dep_valores', 8), '(só a guarda da ida)'
UNION ALL SELECT '(dep) _integracao_nome_sublinha', left(:'dep_nome', 8), left(:'p_dep_nome', 8), '(só a guarda da ida)'
UNION ALL SELECT '(dep) _integracao_titulo_sublinha', left(:'dep_titulo', 8), left(:'p_dep_titulo', 8), '(só a guarda da ida)'
UNION ALL SELECT '(dep) _sku_resolver', left(:'dep_resolver', 8), left(:'p_dep_resolver', 8), '(só a guarda da ida)'
UNION ALL SELECT '(dep) _sku_variante_key', left(:'dep_vkey', 8), left(:'p_dep_vkey', 8), '(só a guarda da ida)'
UNION ALL SELECT '(dep) _skus_calc_ref_tipo', left(:'dep_calc', 8), left(:'p_dep_calc', 8), '(só a guarda da ida)';
SELECT :'n310' AS funcoes_existentes_de_3, :'atrib310_ok' AS acl_e_atributos_ok, :'deps6_ok' AS dependencias_no_md5_da_guarda, :'est_310000' AS estado_310000_retrato;

\echo
\echo '== A3. 20261231320000 — LEITURA (_integracao_ler, integracao_gerar_json_ler, integracao_listar) =='
\echo '   ANTES = produção hoje (os 3 no md5 do pins; _integracao_valores no md5 da guarda) | DEPOIS = os 3 no md5 do pins. Atenção: _integracao_ler 1ac58b34 é o ANTES; adfa6a2b é o DEPOIS.'
SELECT
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._integracao_ler(text,boolean,text,integer,text,text)'))), '') AS ler_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public.integracao_gerar_json_ler(uuid[],uuid)'))), '') AS gjl_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public.integracao_listar(text,jsonb,integer,integer)'))), '') AS lis_md5,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_integracao_ler', 'integracao_gerar_json_ler', 'integracao_listar')) AS n320,
  coalesce((SELECT bool_and(p.prosecdef AND p.proconfig = ARRAY['search_path=public']::text[]
                            AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = e.acl)
              FROM (VALUES ('public._integracao_ler(text,boolean,text,integer,text,text)', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
                           ('public.integracao_gerar_json_ler(uuid[],uuid)',               ARRAY['authenticated=X/postgres', 'postgres=X/postgres', 'service_role=X/postgres']::text[]),
                           ('public.integracao_listar(text,jsonb,integer,integer)',        ARRAY['authenticated=X/postgres', 'postgres=X/postgres', 'service_role=X/postgres']::text[])) AS e(sig, acl)
              JOIN pg_proc p ON p.oid = to_regprocedure(e.sig)
            HAVING count(*) = 3), false) AS atrib320_ok
\gset
SELECT CASE
    WHEN :'ler_md5' = :'p_ler_d' AND :'gjl_md5' = :'p_gjl_d' AND :'lis_md5' = :'p_lis_d' AND :'n320'::int = 3 AND :'atrib320_ok'::boolean THEN 'DEPOIS'
    WHEN :'ler_md5' = :'p_ler_a' AND :'gjl_md5' = :'p_gjl_a' AND :'lis_md5' = :'p_lis_a' AND :'n320'::int = 3 AND :'atrib320_ok'::boolean AND :'dep_valores' = :'p_dep_valores' THEN 'ANTES'
    ELSE 'INESPERADO' END AS est_320000
\gset
SELECT '_integracao_ler' AS funcao, left(:'ler_md5', 8) AS achado, left(:'p_ler_a', 8) AS antes, left(:'p_ler_d', 8) AS depois
UNION ALL SELECT 'integracao_gerar_json_ler', left(:'gjl_md5', 8), left(:'p_gjl_a', 8), left(:'p_gjl_d', 8)
UNION ALL SELECT 'integracao_listar', left(:'lis_md5', 8), left(:'p_lis_a', 8), left(:'p_lis_d', 8);
SELECT :'n320' AS funcoes_existentes_de_3, :'atrib320_ok' AS acl_e_atributos_ok, :'est_320000' AS estado_320000_leitura;

\echo
\echo '== A4. As 2 funções que o pai-cor NÃO toca mas a entrega depende (md5 de produção hoje; fora do esperado = outra frente mexeu) =='
SELECT
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._integracao_confirmar(uuid,uuid,jsonb)'))), '') AS conf_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)'))), '') AS expo_md5
\gset
SELECT CASE WHEN :'conf_md5' = :'p_noar_conf' AND :'expo_md5' = :'p_noar_expo' THEN 'OK' ELSE 'INESPERADO' END AS est_intocadas
\gset
SELECT '_integracao_confirmar' AS funcao, left(:'conf_md5', 8) AS achado, left(:'p_noar_conf', 8) AS esperado
UNION ALL SELECT '_exportar_produtos_core', left(:'expo_md5', 8), left(:'p_noar_expo', 8);
SELECT :'est_intocadas' AS estado_funcoes_intocadas;

\echo
\echo '== B. Ordem LIFO coerente (320000 DEPOIS exige 310000 DEPOIS exige 300000 DEPOIS; 300000 NEUTRA exige 310000 e 320000 em ANTES) =='
SELECT CASE
    WHEN :'est_320000' = 'DEPOIS' AND :'est_310000' <> 'DEPOIS' THEN 'INESPERADO'
    WHEN :'est_310000' = 'DEPOIS' AND :'est_300000' <> 'DEPOIS' THEN 'INESPERADO'
    WHEN :'est_300000' = 'NEUTRA' AND (:'est_310000' <> 'ANTES' OR :'est_320000' <> 'ANTES') THEN 'INESPERADO'
    ELSE 'OK' END AS est_ordem
\gset
SELECT :'est_300000' AS m300000, :'est_310000' AS m310000, :'est_320000' AS m320000, :'est_ordem' AS estado_ordem;

\echo
\echo '== C. pg_default_acl do postgres em public para FUNÇÕES (a pós-condição do helper exige a ACL exata; vale para o Deploy A inteiro: a E1 exige o mesmo) =='
SELECT coalesce((SELECT array_agg(a::text ORDER BY a::text)::text FROM pg_default_acl d, unnest(d.defaclacl) AS a
                  WHERE d.defaclrole = 'postgres'::regrole AND d.defaclnamespace = 'public'::regnamespace AND d.defaclobjtype = 'f'), '(nenhum)') AS defacl
\gset
-- só vale ANTES da ida (com o helper já criado a ACL dele já foi conferida em A1)
SELECT CASE WHEN :'est_300000' <> 'ANTES' THEN 'n/a'
            WHEN :'defacl' = '{authenticated=X/postgres,postgres=X/postgres,service_role=X/postgres}' THEN 'OK'
            ELSE 'INESPERADO' END AS est_defacl
\gset
SELECT :'defacl' AS pg_default_acl_postgres_public_funcoes, '{authenticated=X/postgres,postgres=X/postgres,service_role=X/postgres}' AS esperado, :'est_defacl' AS estado_default_acl;

\echo
\echo '== D. Dados: integracao_produtos (integrável/integrado) e integracao_linhas =='
\echo '   PRE-IDA e NEUTRA exigem 0 integrável/integrado (≠ 0 ⇒ PARE e PERGUNTE ao dono: reprocesso ou voltar+marcar; este script nunca decide). PRE-IDA exige também 0 linhas.'
\echo '   "variante sem pai" = produto com linha variante sem a linha pai da mesma cor: a API nova dá 500 na resposta que contém o produto (só conta com as colunas novas no lugar).'
SELECT count(*) FILTER (WHERE estado IN ('integravel', 'integrado')) AS n_int, count(*) FILTER (WHERE estado = 'integrado') AS n_integrado, count(*) AS n_ip
  FROM public.integracao_produtos
\gset
SELECT count(*) AS n_lin, count(*) FILTER (WHERE tipo = 'pai') AS n_pai FROM public.integracao_linhas
\gset
-- to_jsonb(...)->>'variante_key' funciona mesmo ANTES da 300000 (a coluna ainda não existe: vira NULL e o resultado só é lido com as colunas no lugar)
SELECT CASE WHEN :'col_n'::int = 2
            THEN (SELECT count(DISTINCT l.modelo_id) FROM public.integracao_linhas l
                   WHERE l.tipo = 'variante'
                     AND NOT EXISTS (SELECT 1 FROM public.integracao_linhas p
                                      WHERE p.modelo_id = l.modelo_id AND p.tipo = 'pai' AND to_jsonb(p) ->> 'variante_key' = to_jsonb(l) ->> 'variante_key'))
            ELSE 0 END AS n_orfas
\gset
SELECT CASE
    WHEN :'est_300000' = 'ANTES' AND :'est_310000' = 'ANTES' AND :'est_320000' = 'ANTES' THEN CASE WHEN :'n_int'::int = 0 AND :'n_lin'::int = 0 THEN 'OK' ELSE 'INESPERADO' END
    WHEN :'est_300000' = 'NEUTRA' THEN CASE WHEN :'n_int'::int = 0 AND :'n_orfas'::int = 0 THEN 'OK' ELSE 'INESPERADO' END
    ELSE CASE WHEN :'n_orfas'::int = 0 THEN 'OK' ELSE 'INESPERADO' END
  END AS est_dados
\gset
SELECT :'n_int' AS integraveis_ou_integrados_esperado_0_antes_da_ida, :'n_integrado' AS so_integrados, :'n_ip' AS linhas_em_integracao_produtos,
       :'n_lin' AS integracao_linhas_esperado_0_antes_da_ida, :'n_pai' AS linhas_pai, :'n_orfas' AS produtos_com_variante_sem_pai, :'est_dados' AS estado_dados;
\echo '   Integração › Produtos por loja e estado:'
SELECT coalesce(t.nome, '(sem loja)') AS loja, ip.estado, count(*) AS produtos
  FROM public.integracao_produtos ip LEFT JOIN public.tenants t ON t.id = ip.tenant_id
 GROUP BY 1, 2 ORDER BY 1, 2;

\echo
\echo '== E. Informativo (não decide nada) =='
\echo '   E1. Chaves da API ATIVAS (ficam; o mesmo endereço continua valendo — nunca imprime o hash):'
SELECT coalesce(t.nome, '(sem loja)') AS loja, c.nome AS chave, c.final AS final_da_chave, c.criada_em::date AS criada, c.ultimo_uso_em::date AS ultimo_uso
  FROM public.integracao_chaves c LEFT JOIN public.tenants t ON t.id = c.tenant_id
 WHERE c.revogada_em IS NULL ORDER BY 1, 2;
SELECT count(*) AS n_chaves FROM public.integracao_chaves WHERE revogada_em IS NULL
\gset
\echo '   E2. Formato do SKU (partes) por loja × ref_sku marcado. A decisão A do dono: loja SEM formato (partes nulo/[]) com ref_sku marcado = TODO produto com variantes ganha a falta nova "N cor(es) sem SKU até a cor"; loja COM formato só ganha a falta se alguma cor ficar sem sigla:'
SELECT coalesce(t.nome, '(sem loja)') AS loja,
       coalesce((tc.sku_config -> 'partes')::text, '(sem formato)') AS partes,
       coalesce('ref_sku' = ANY (ic.campos), false) AS ref_sku_marcado,
       CASE WHEN CASE WHEN jsonb_typeof(tc.sku_config -> 'partes') = 'array' THEN jsonb_array_length(tc.sku_config -> 'partes') = 0 ELSE true END
            THEN 'SEM formato' ELSE 'com formato' END AS formato_do_sku
  FROM public.tenants t
  LEFT JOIN public.tenant_config tc ON tc.tenant_id = t.id
  LEFT JOIN public.integracao_config ic ON ic.tenant_id = t.id
 ORDER BY 1;
\echo '   E2b. QUANTOS produtos ganham a falta nova (aproximação por SQL, com as MESMAS 3 origens de cor do retrato; a conta exata é a do retrato v=6 na prévia). É o número para AVISAR O DONO no dia (T2 mediu: 1 na French, 2 na Delight):'
WITH va AS (
  SELECT m.id AS modelo_id, m.tenant_id, vt.cor_id
    FROM public.modelos m JOIN public.modelo_tecidos mt ON mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
    JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
   WHERE coalesce(m.origem, 'interno') = 'interno'
  UNION ALL
  SELECT m.id, m.tenant_id, pv.cor_id
    FROM public.modelos m JOIN public.produtos_acabados pa ON pa.modelo_id = m.id JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
   WHERE coalesce(m.origem, 'interno') = 'revenda'
  UNION ALL
  SELECT m.id, m.tenant_id, iv.cor_id
    FROM public.modelos m JOIN public.produtos_importados pi ON pi.modelo_id = m.id JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
   WHERE coalesce(m.origem, 'interno') = 'importado'
), por_loja AS (
  SELECT va.tenant_id,
         count(DISTINCT va.modelo_id) AS com_variantes,
         count(DISTINCT va.modelo_id) FILTER (WHERE c.id IS NULL OR coalesce(btrim(c.sigla_sku), '') = '') AS com_cor_sem_sigla
    FROM va LEFT JOIN public.cores c ON c.id = va.cor_id
   GROUP BY 1
), cfg AS (
  SELECT t.id AS tenant_id, t.nome,
         coalesce('ref_sku' = ANY (ic.campos), false) AS ref_marcado,
         CASE WHEN jsonb_typeof(tc.sku_config -> 'partes') = 'array' THEN jsonb_array_length(tc.sku_config -> 'partes') = 0 ELSE true END AS sem_formato
    FROM public.tenants t
    LEFT JOIN public.tenant_config tc ON tc.tenant_id = t.id
    LEFT JOIN public.integracao_config ic ON ic.tenant_id = t.id
)
SELECT cfg.nome AS loja, pl.com_variantes AS produtos_com_variantes, pl.com_cor_sem_sigla AS com_cor_sem_sigla,
       CASE WHEN NOT cfg.ref_marcado THEN 0 WHEN cfg.sem_formato THEN pl.com_variantes ELSE pl.com_cor_sem_sigla END AS ganham_a_falta_nova
  FROM por_loja pl JOIN cfg ON cfg.tenant_id = pl.tenant_id
 ORDER BY 1;
WITH va AS (
  SELECT m.id AS modelo_id, m.tenant_id, vt.cor_id
    FROM public.modelos m JOIN public.modelo_tecidos mt ON mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
    JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
   WHERE coalesce(m.origem, 'interno') = 'interno'
  UNION ALL
  SELECT m.id, m.tenant_id, pv.cor_id
    FROM public.modelos m JOIN public.produtos_acabados pa ON pa.modelo_id = m.id JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
   WHERE coalesce(m.origem, 'interno') = 'revenda'
  UNION ALL
  SELECT m.id, m.tenant_id, iv.cor_id
    FROM public.modelos m JOIN public.produtos_importados pi ON pi.modelo_id = m.id JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
   WHERE coalesce(m.origem, 'interno') = 'importado'
), por_loja AS (
  SELECT va.tenant_id,
         count(DISTINCT va.modelo_id) AS com_variantes,
         count(DISTINCT va.modelo_id) FILTER (WHERE c.id IS NULL OR coalesce(btrim(c.sigla_sku), '') = '') AS com_cor_sem_sigla
    FROM va LEFT JOIN public.cores c ON c.id = va.cor_id
   GROUP BY 1
), cfg AS (
  SELECT t.id AS tenant_id,
         coalesce('ref_sku' = ANY (ic.campos), false) AS ref_marcado,
         CASE WHEN jsonb_typeof(tc.sku_config -> 'partes') = 'array' THEN jsonb_array_length(tc.sku_config -> 'partes') = 0 ELSE true END AS sem_formato
    FROM public.tenants t
    LEFT JOIN public.tenant_config tc ON tc.tenant_id = t.id
    LEFT JOIN public.integracao_config ic ON ic.tenant_id = t.id
)
SELECT coalesce(sum(CASE WHEN NOT cfg.ref_marcado THEN 0 WHEN cfg.sem_formato THEN pl.com_variantes ELSE pl.com_cor_sem_sigla END), 0) AS n_falta_nova
  FROM por_loja pl JOIN cfg ON cfg.tenant_id = pl.tenant_id
\gset
\echo '   E3. Horário calmo? (a 300000 toma AccessExclusive em integracao_linhas por milissegundos, lock_timeout 1500ms; 310000/320000 só catálogo):'
SELECT
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid())                 AS consultas_ativas,
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname = current_database() AND xact_start < now() - interval '1 minute'
       AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid())                        AS transacoes_com_mais_de_1min__esperado_0;
\echo '   E4. Provedor de locale do banco (i = ICU, c = libc):'
SELECT datlocprovider FROM pg_database WHERE datname = current_database();

\echo
\echo '== SITUAÇÃO =='
SELECT CASE
    WHEN 'INESPERADO' IN (:'est_300000', :'est_310000', :'est_320000', :'est_intocadas', :'est_ordem', :'est_defacl', :'est_dados') THEN 'INESPERADO'
    WHEN :'est_300000' = 'ANTES' AND :'est_310000' = 'ANTES' AND :'est_320000' = 'ANTES' THEN 'PRE-IDA'
    WHEN :'est_300000' = 'DEPOIS' AND :'est_310000' = 'DEPOIS' AND :'est_320000' = 'DEPOIS' THEN 'POS-IDA'
    WHEN :'est_300000' = 'NEUTRA' THEN 'NEUTRA'
    ELSE 'MEIO' END AS situacao
\gset
SELECT :'situacao' = 'INESPERADO' AS pare
\gset
\if :pare
  \echo 'VEREDITO PARE: há estado fora do esperado (linhas acima). Nada foi aplicado. Se foi "integrável/integrado ≠ 0" ou "variante sem pai": PERGUNTE ao dono, não decida.'
\else
  \echo 'VEREDITO ok (a situação vem na linha RESULTADO situacao abaixo; só PRE-IDA permite começar a ida).'
\endif

\echo
\echo '== RESULTADO (linhas que o passo0.sh/ida.sh/volta.sh conjunto leem; não edite) =='
\echo RESULTADO m300000 :est_300000
\echo RESULTADO m310000 :est_310000
\echo RESULTADO m320000 :est_320000
\echo RESULTADO intocadas :est_intocadas
\echo RESULTADO ordem :est_ordem
\echo RESULTADO default_acl :est_defacl
\echo RESULTADO dados :est_dados
\echo RESULTADO integraveis_integrados :n_int
\echo RESULTADO integracao_linhas :n_lin
\echo RESULTADO linhas_pai :n_pai
\echo RESULTADO produtos_variante_sem_pai :n_orfas
\echo RESULTADO chaves_ativas :n_chaves
\echo RESULTADO produtos_com_falta_nova :n_falta_nova
\echo RESULTADO situacao :situacao
ROLLBACK;
