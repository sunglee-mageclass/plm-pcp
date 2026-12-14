-- DEPLOY 61º (14/dez) — EXPORTAR (obrigatórios em vermelho + tecido por mês/pedido) + HISTÓRICO "quem moveu" — PASSO 0 (SÓ LEITURA) contra PRODUÇÃO.
-- Rodar pelo kit:  ./passo0.sh      (ou, para ler só o banco:  ./passo0.sh --so-banco).  Cole a saída inteira de volta para o controlador.
-- É uma transação READ ONLY (o servidor recusa qualquer escrita) e termina em ROLLBACK. Nenhum md5 está escrito aqui: vêm do pins.txt (-v pins=...),
-- gerado pelo ./repin.sh a partir do TEXTO das migrations e dos inversos.
--
-- COMO LER (regra única dos scripts do kit): todo estado fora do esperado aparece com a palavra em MAIÚSCULAS  I-N-E-S-P-E-R-A-D-O  (escrita junta, é o que o
-- passo0.sh/ida.sh procuram). Se aparecer em QUALQUER linha = PARE e avise. Estado de migration: ANTES = a ida aplica | DEPOIS = já aplicada (a ida pula).
-- Este lote NÃO tem estado "NEUTRA": o _down devolve o texto de ANTES (ou apaga a função nova), então depois da volta o banco volta a ser ANTES de verdade.
--
-- O QUE ESTE PASSO 0 PROVA:
--   C. a BASE é mesmo o 60º (Lançamento configurável + Status/Lacrado/Molde, já no ar): a tabela lancamento_opcoes existe e salvar_card_planejamento e _exportar_produtos_core estão no
--      texto que o 60º deixou;
--   A. o estado das 5 migrations, pelo md5 vivo de cada função + ACL + atributos:
--        A1 20261231100000 exportar_obrigatorios: as 2 funções NOVAS (ANTES = ausentes, com as dependências no md5 que a guarda exige | DEPOIS = md5 + ACL + privilégios);
--        A2 20261231110000 / 111000 / 112000: o CORE do tecido (_exportar_tecidos_core) tem uma CADEIA de 4 textos — a9b86fc2 (produção hoje) -> 2790ed75 (depois da 110000) -> 44a6bb16 (depois da 111000)
--           -> dd8baaa5 (depois da 112000). UM md5 vivo diz o estado das 3 migrations (nível 0..3); qualquer outro md5 = INESPERADO nas 3. As guardas da 110000/111000 RECUSAM o sucessor: por isso a
--           ida e a volta decidem POR md5 o que já passou;
--        A3 20261231120000 historico_quem_moveu: historico_modelo (ANTES 0962a09b | DEPOIS dc0828e8);
--   D. dados (informativo): movimentos do kanban × gêmeo no audit_log por loja, OCs recebidas sem data de entrega, artigos sem uso nas fichas, e as contagens que a ida compara depois
--      (modelo_kanban_historico, audit_log, ocs_tecido: as 5 migrations só trocam texto de função e criam 2 funções — nenhuma contagem pode DIMINUIR);
--   E. horário calmo? (atividade agora);  F. provedor de locale do banco (informativo, sem PARE).
-- A prova de que NÃO há outra migration pendente (lição do incidente do 54º) é do REPOSITÓRIO, não do banco: o passo0.sh a faz pelo git (supabase/ do HEAD = só estas 5 migrations).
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
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%\_exportar\_obrigatorios\_core%'), '') AS p_ocore_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE 'public.exportar\_obrigatorios()%'), '') AS p_owrap_d,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'dep' AND sig LIKE '%\_integracao\_layout%'), '') AS p_dep_layout,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'dep' AND sig LIKE '%\_integracao\_opcionais%'), '') AS p_dep_opc,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'dep' AND sig LIKE '%\_integracao\_cfg%'), '') AS p_dep_cfg,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes' AND sig LIKE '%\_exportar\_tecidos\_core%'), '') AS p_tec_0,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'apos110000' AND sig LIKE '%\_exportar\_tecidos\_core%'), '') AS p_tec_1,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'apos111000' AND sig LIKE '%\_exportar\_tecidos\_core%'), '') AS p_tec_2,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%\_exportar\_tecidos\_core%'), '') AS p_tec_3,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'antes' AND sig LIKE '%historico\_modelo%'), '') AS p_hist_a,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'depois' AND sig LIKE '%historico\_modelo%'), '') AS p_hist_d,
  coalesce(max(md5) FILTER (WHERE tag = 'NOAR' AND kind = 'def' AND sig LIKE '%salvar\_card\_planejamento%'), '') AS p_card_60,
  coalesce(max(md5) FILTER (WHERE tag = 'NOAR' AND kind = 'def' AND sig LIKE '%\_exportar\_produtos\_core%'), '') AS p_expo_60,
  count(*) FILTER (WHERE tag = 'FN') AS p_n_fn,
  count(*) FILTER (WHERE tag = 'NOAR') AS p_n_noar
FROM p
\gset
\if :{?p_n_noar}
\else
  \echo 'PARE: o blob de pins não foi lido.'
  \quit
\endif
-- o blob tem de trazer TODAS as linhas esperadas (11 FN: 2 obrigatórios + 3 dependências + 4 do core + 2 do histórico; 2 NOAR): senão um md5 vazio faria "ANTES"/"DEPOIS" casarem com função ausente
SELECT (:'p_n_fn'::int = 11 AND :'p_n_noar'::int = 2 AND :'p_ocore_d' <> '' AND :'p_owrap_d' <> '' AND :'p_dep_layout' <> '' AND :'p_dep_opc' <> '' AND :'p_dep_cfg' <> ''
        AND :'p_tec_0' <> '' AND :'p_tec_1' <> '' AND :'p_tec_2' <> '' AND :'p_tec_3' <> '' AND :'p_hist_a' <> '' AND :'p_hist_d' <> '' AND :'p_card_60' <> '' AND :'p_expo_60' <> '') AS pins_completos
\gset
\if :pins_completos
\else
  \echo 'PARE: o blob de pins está incompleto (esperado 11 linhas FN e 2 NOAR com md5): rode ./repin.sh.'
  \quit
\endif

\echo
\echo '== 0. Conexão =='
SELECT current_database() AS banco, current_user AS usuario, now() AS agora, current_setting('server_version') AS postgres;

\echo
\echo '== C. A BASE É O 60º (Lançamento configurável + Status/Lacrado/Molde, já no ar)? A tabela da Lançamento e as 2 funções que ele deixou têm de estar no texto dele =='
\echo '   (md5 lidos do TEXTO da migration 20261230110000 pelo repin; se algo aqui sair fora, o banco NÃO está no 60º: PARE e avise)'
SELECT
  to_regclass('public.lancamento_opcoes') IS NOT NULL AS tabela_lancamento_ok,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'))) = :'p_card_60', false) AS salvar_card_ok,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)'))) = :'p_expo_60', false) AS exportar_produtos_ok
\gset
SELECT CASE WHEN :'tabela_lancamento_ok'::boolean AND :'salvar_card_ok'::boolean AND :'exportar_produtos_ok'::boolean THEN 'OK' ELSE 'INESPERADO' END AS est_base60
\gset
SELECT :'tabela_lancamento_ok' AS tabela_lancamento_ok, :'salvar_card_ok' AS salvar_card_planejamento_ok, :'exportar_produtos_ok' AS exportar_produtos_core_ok, :'est_base60' AS estado_base_60;

\echo
\echo '== A1. 20261231100000 — EXPORTAR OBRIGATÓRIOS (2 funções NOVAS: _exportar_obrigatorios_core + exportar_obrigatorios) =='
\echo '   ANTES = produção hoje (as 2 AUSENTES e as 3 dependências no md5 que a guarda da ida exige); DEPOIS = as 2 no md5 do pins.txt + ACL exata + atributos + privilégios; qualquer outra coisa (só 1 existe, texto outro) = PARE.'
SELECT
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._exportar_obrigatorios_core(uuid)'))), '') AS ocore_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public.exportar_obrigatorios()'))), '') AS owrap_md5,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('exportar_obrigatorios', '_exportar_obrigatorios_core')) AS obr_n,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._integracao_layout()'))), '') AS dep_layout_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._integracao_opcionais()'))), '') AS dep_opc_md5,
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._integracao_cfg(uuid)'))), '') AS dep_cfg_md5,
  (to_regprocedure('public._exportar_exige()') IS NOT NULL AND to_regprocedure('public._pode_ver_custos()') IS NOT NULL) AS dep_existem_ok,
  -- ACL exata (ordem normalizada, como a pós-condição da migration) + atributos das 2 (DEFINER, STABLE, search_path, retorno text[])
  coalesce((SELECT bool_and((SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) =
                            CASE p.oid WHEN to_regprocedure('public._exportar_obrigatorios_core(uuid)') THEN ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]
                                       ELSE ARRAY['authenticated=X/postgres', 'postgres=X/postgres', 'service_role=X/postgres']::text[] END
                            AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'text[]'::regtype)
              FROM pg_proc p WHERE p.oid IN (to_regprocedure('public._exportar_obrigatorios_core(uuid)'), to_regprocedure('public.exportar_obrigatorios()'))
            HAVING count(*) = 2), false) AS obr_atrib_ok,
  coalesce(NOT has_function_privilege('anon', to_regprocedure('public._exportar_obrigatorios_core(uuid)'), 'EXECUTE')
       AND NOT has_function_privilege('authenticated', to_regprocedure('public._exportar_obrigatorios_core(uuid)'), 'EXECUTE')
       AND has_function_privilege('service_role', to_regprocedure('public._exportar_obrigatorios_core(uuid)'), 'EXECUTE')
       AND NOT has_function_privilege('anon', to_regprocedure('public.exportar_obrigatorios()'), 'EXECUTE')
       AND has_function_privilege('authenticated', to_regprocedure('public.exportar_obrigatorios()'), 'EXECUTE')
       AND has_function_privilege('service_role', to_regprocedure('public.exportar_obrigatorios()'), 'EXECUTE'), false) AS obr_priv_ok
\gset
SELECT
  CASE
    WHEN :'ocore_md5' = :'p_ocore_d' AND :'owrap_md5' = :'p_owrap_d' AND :'obr_n'::int = 2 AND :'obr_atrib_ok'::boolean AND :'obr_priv_ok'::boolean THEN 'DEPOIS'
    WHEN :'ocore_md5' = '' AND :'owrap_md5' = '' AND :'obr_n'::int = 0
         AND :'dep_layout_md5' = :'p_dep_layout' AND :'dep_opc_md5' = :'p_dep_opc' AND :'dep_cfg_md5' = :'p_dep_cfg' AND :'dep_existem_ok'::boolean THEN 'ANTES'
    ELSE 'INESPERADO' END AS est_100000
\gset
SELECT '_exportar_obrigatorios_core' AS funcao, coalesce(nullif(left(:'ocore_md5', 8), ''), 'ausente') AS achado, 'ausente' AS antes, left(:'p_ocore_d', 8) AS depois
UNION ALL SELECT 'exportar_obrigatorios', coalesce(nullif(left(:'owrap_md5', 8), ''), 'ausente'), 'ausente', left(:'p_owrap_d', 8)
UNION ALL SELECT '(dep) _integracao_layout', left(:'dep_layout_md5', 8), left(:'p_dep_layout', 8), '(só a guarda da ida)'
UNION ALL SELECT '(dep) _integracao_opcionais', left(:'dep_opc_md5', 8), left(:'p_dep_opc', 8), '(só a guarda da ida)'
UNION ALL SELECT '(dep) _integracao_cfg', left(:'dep_cfg_md5', 8), left(:'p_dep_cfg', 8), '(só a guarda da ida)';
SELECT :'obr_n' AS funcoes_existentes_de_2, CASE WHEN :'est_100000' = 'ANTES' THEN 'n/a' ELSE :'obr_atrib_ok' END AS acl_e_atributos_ok, CASE WHEN :'est_100000' = 'ANTES' THEN 'n/a' ELSE :'obr_priv_ok' END AS privilegios_ok,
       CASE WHEN :'est_100000' = 'DEPOIS' THEN 'n/a' ELSE :'dep_existem_ok' END AS exige_e_pode_ver_custos_existem, :'est_100000' AS estado_exportar_obrigatorios;

\echo
\echo '== A2. 20261231110000 / 111000 / 112000 — O CORE DO TECIDO (_exportar_tecidos_core): UM md5 vivo, 4 textos possíveis =='
\echo '   nível 0 = a9b86fc2 (produção hoje: as 3 ANTES) | nível 1 = 2790ed75 (110000 DEPOIS) | nível 2 = 44a6bb16 (110000 e 111000 DEPOIS) | nível 3 = dd8baaa5 (as 3 DEPOIS) | qualquer outro md5 (ou ACL/atributos/sobrecarga fora) = PARE.'
SELECT
  coalesce(md5(pg_get_functiondef(to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)'))), '') AS tec_md5,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_exportar_tecidos_core') AS tec_n,
  -- ACL/atributos (os mesmos que a pós-condição da 112000 confere): só postgres + service_role, DEFINER, STABLE, search_path=public, jsonb; e o core de estoque com as colunas de CQ (dependência da guarda)
  coalesce((SELECT coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}' AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'jsonb'::regtype
              FROM pg_proc p WHERE p.oid = to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)')), false) AS tec_atrib_ok,
  coalesce(NOT has_function_privilege('anon', to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)'), 'EXECUTE')
       AND NOT has_function_privilege('authenticated', to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)'), 'EXECUTE')
       AND has_function_privilege('service_role', to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)'), 'EXECUTE'), false) AS tec_priv_ok,
  coalesce(to_regprocedure('public._estoque_tecido_core(uuid)') IS NOT NULL
       AND pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) LIKE '%recebido_cq_ok_m%'
       AND pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) LIKE '%recebido_cq_pendente_m%'
       AND pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) LIKE '%recebido_cq_alerta_m%', false) AS estoque_cq_ok
\gset
SELECT CASE WHEN :'tec_n'::int <> 1 OR NOT :'tec_atrib_ok'::boolean OR NOT :'tec_priv_ok'::boolean THEN -1
            WHEN :'tec_md5' = :'p_tec_0' THEN 0
            WHEN :'tec_md5' = :'p_tec_1' THEN 1
            WHEN :'tec_md5' = :'p_tec_2' THEN 2
            WHEN :'tec_md5' = :'p_tec_3' THEN 3
            ELSE -1 END AS tec_nivel
\gset
-- cada migration: DEPOIS se o core já passou dela; ANTES se ainda não (e a dependência do core de estoque está no lugar, senão a guarda da ida recusaria); nível inválido = INESPERADO nas 3
SELECT CASE WHEN :'tec_nivel'::int < 0 THEN 'INESPERADO' WHEN :'tec_nivel'::int >= 1 THEN 'DEPOIS' WHEN :'estoque_cq_ok'::boolean THEN 'ANTES' ELSE 'INESPERADO' END AS est_110000,
       CASE WHEN :'tec_nivel'::int < 0 THEN 'INESPERADO' WHEN :'tec_nivel'::int >= 2 THEN 'DEPOIS' WHEN :'estoque_cq_ok'::boolean THEN 'ANTES' ELSE 'INESPERADO' END AS est_111000,
       CASE WHEN :'tec_nivel'::int < 0 THEN 'INESPERADO' WHEN :'tec_nivel'::int >= 3 THEN 'DEPOIS' WHEN :'estoque_cq_ok'::boolean THEN 'ANTES' ELSE 'INESPERADO' END AS est_112000
\gset
SELECT left(:'tec_md5', 8) AS core_achado, left(:'p_tec_0', 8) AS nivel_0_antes, left(:'p_tec_1', 8) AS nivel_1_apos_110000, left(:'p_tec_2', 8) AS nivel_2_apos_111000, left(:'p_tec_3', 8) AS nivel_3_depois, :'tec_nivel' AS nivel_achado;
SELECT :'tec_n' AS assinaturas_de_1, :'tec_atrib_ok' AS acl_e_atributos_ok, :'tec_priv_ok' AS privilegios_ok, :'estoque_cq_ok' AS estoque_core_com_colunas_cq,
       :'est_110000' AS estado_110000_tecido_por_mes, :'est_111000' AS estado_111000_por_pedido, :'est_112000' AS estado_112000_ajustes;

\echo
\echo '== A3. 20261231120000 — HISTÓRICO "QUEM MOVEU" (historico_modelo) =='
\echo '   ANTES = produção hoje (0962a09b) | DEPOIS = dc0828e8. Outro texto (inclusive o DEPOIS antigo f1ab0ed5 que só a cópia local teve) ou ACL/atributos fora = PARE (ver o README).'
SELECT
  coalesce(md5(pg_get_functiondef(to_regprocedure('public.historico_modelo(uuid)'))), '') AS hist_md5,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'historico_modelo') AS hist_n,
  coalesce((SELECT coalesce(p.proacl::text, '') = '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}' AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'jsonb'::regtype
              FROM pg_proc p WHERE p.oid = to_regprocedure('public.historico_modelo(uuid)')), false) AS hist_atrib_ok,
  coalesce(NOT has_function_privilege('anon', to_regprocedure('public.historico_modelo(uuid)'), 'EXECUTE')
       AND has_function_privilege('authenticated', to_regprocedure('public.historico_modelo(uuid)'), 'EXECUTE')
       AND has_function_privilege('service_role', to_regprocedure('public.historico_modelo(uuid)'), 'EXECUTE'), false) AS hist_priv_ok
\gset
SELECT CASE WHEN :'hist_n'::int <> 1 OR NOT :'hist_atrib_ok'::boolean OR NOT :'hist_priv_ok'::boolean THEN 'INESPERADO'
            WHEN :'hist_md5' = :'p_hist_d' THEN 'DEPOIS'
            WHEN :'hist_md5' = :'p_hist_a' THEN 'ANTES'
            ELSE 'INESPERADO' END AS est_120000
\gset
SELECT 'historico_modelo' AS funcao, left(:'hist_md5', 8) AS achado, left(:'p_hist_a', 8) AS antes, left(:'p_hist_d', 8) AS depois;
SELECT :'hist_n' AS assinaturas_de_1, :'hist_atrib_ok' AS acl_e_atributos_ok, :'hist_priv_ok' AS privilegios_ok, :'est_120000' AS estado_historico_quem_moveu;

\echo
\echo '== D. Dados (informativo; a ida só COMPARA as contagens de antes e depois: nenhuma pode diminuir) =='
SELECT (SELECT count(*) FROM public.tenants) AS n_lojas,
       (SELECT count(*) FROM public.modelo_kanban_historico) AS n_kanban_hist,
       (SELECT count(*) FROM public.audit_log) AS n_audit_log,
       (SELECT count(*) FROM public.ocs_tecido) AS n_ocs_tecido
\gset
\echo '   D1. Movimentos do kanban × GÊMEO no audit_log (é o que mostra "quem moveu"; sem gêmeo = movimento de antes do audit_log: o histórico mostra a etapa sem nome da pessoa — normal):'
SELECT coalesce(t.nome, '(sem loja)') AS loja, count(*) AS movimentos,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.audit_log a WHERE a.tenant_id = h.tenant_id AND a.tabela = 'modelos' AND a.registro_id = h.modelo_id
                                         AND a.created_at = h.entrou_at AND a.dados ? 'status_desenvolvimento')) AS com_gemeo
  FROM public.modelo_kanban_historico h LEFT JOIN public.tenants t ON t.id = h.tenant_id
 GROUP BY 1 ORDER BY 1;
SELECT count(*) AS n_movimentos,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.audit_log a WHERE a.tenant_id = h.tenant_id AND a.tabela = 'modelos' AND a.registro_id = h.modelo_id
                                         AND a.created_at = h.entrou_at AND a.dados ? 'status_desenvolvimento')) AS n_gemeos
  FROM public.modelo_kanban_historico h
\gset
\echo '   D2. OCs de tecido RECEBIDAS (comuns, não rolo) SEM data de entrega: no "tecido por mês" caem em "Sem data" (informativo):'
SELECT coalesce(t.nome, '(sem loja)') AS loja, count(*) AS ocs_recebidas_sem_data_entrega
  FROM public.ocs_tecido o LEFT JOIN public.tenants t ON t.id = o.tenant_id
 WHERE o.status = 'recebido' AND NOT coalesce(o.is_rolo, false) AND o.data_entrega IS NULL
 GROUP BY 1 ORDER BY 1;
SELECT count(*) AS n_ocs_sem_data_entrega FROM public.ocs_tecido WHERE status = 'recebido' AND NOT coalesce(is_rolo, false) AND data_entrega IS NULL
\gset
\echo '   D3. Artigos (tecidos) SEM uso nas fichas dos produtos da loja: a coluna "Tipo" do Exportar mostra "Sem uso nas fichas" para eles (informativo):'
SELECT coalesce(t.nome, '(sem loja)') AS loja, count(*) AS artigos, count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelos m ON m.id = mt.modelo_id AND m.tenant_id = a.tenant_id
                                                                                                       WHERE mt.artigo_id = a.id)) AS sem_uso_nas_fichas
  FROM public.artigos a LEFT JOIN public.tenants t ON t.id = a.tenant_id
 GROUP BY 1 ORDER BY 1;
SELECT count(*) AS n_artigos_sem_uso FROM public.artigos a
 WHERE NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelos m ON m.id = mt.modelo_id AND m.tenant_id = a.tenant_id WHERE mt.artigo_id = a.id)
\gset
SELECT :'n_lojas' AS lojas, :'n_kanban_hist' AS modelo_kanban_historico, :'n_audit_log' AS audit_log, :'n_ocs_tecido' AS ocs_tecido, :'n_movimentos' AS movimentos_kanban, :'n_gemeos' AS com_gemeo,
       :'n_ocs_sem_data_entrega' AS ocs_recebidas_sem_data, :'n_artigos_sem_uso' AS artigos_sem_uso;

\echo
\echo '== P. PÓS-IDA (só aparece com as 5 migrations DEPOIS): os 4 md5 vivos das funções que o lote toca, ao lado do esperado =='
SELECT (:'est_100000' = 'DEPOIS' AND :'est_110000' = 'DEPOIS' AND :'est_111000' = 'DEPOIS' AND :'est_112000' = 'DEPOIS' AND :'est_120000' = 'DEPOIS') AS mostra_p
\gset
\if :mostra_p
  SELECT '_exportar_obrigatorios_core' AS funcao, left(:'ocore_md5', 8) AS md5_vivo, left(:'p_ocore_d', 8) AS md5_depois
  UNION ALL SELECT 'exportar_obrigatorios', left(:'owrap_md5', 8), left(:'p_owrap_d', 8)
  UNION ALL SELECT '_exportar_tecidos_core', left(:'tec_md5', 8), left(:'p_tec_3', 8)
  UNION ALL SELECT 'historico_modelo', left(:'hist_md5', 8), left(:'p_hist_d', 8);
  SELECT to_regprocedure('public.exportar_obrigatorios()') IS NOT NULL AS exportar_obrigatorios_existe,
         coalesce((SELECT p.prosecdef AND p.provolatile = 's' FROM pg_proc p WHERE p.oid = to_regprocedure('public.historico_modelo(uuid)')), false) AS historico_definer_e_stable;
\else
  \echo '   (as 5 migrations ainda não estão todas aplicadas: nada a mostrar aqui — esperado antes da ida e depois da volta)'
\endif
\echo '== FIM P =='

\echo
\echo '== E. Horário calmo? (atividade agora). As 5 migrations só mexem em catálogo (CREATE OR REPLACE / CREATE / DROP de função): nenhuma trava de tabela, nada em auth/storage/realtime; qualquer hora, mas fora de pico é melhor =='
SELECT
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid())                 AS consultas_ativas,
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname = current_database() AND xact_start < now() - interval '1 minute'
       AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid())                        AS transacoes_com_mais_de_1min__esperado_0;

\echo
\echo '== F. Provedor de locale do banco (INFORMATIVO, sem PARE): i = ICU, c = libc =='
SELECT datlocprovider FROM pg_database WHERE datname = current_database();
SELECT datlocprovider AS datloc FROM pg_database WHERE datname = current_database()
\gset

\echo
\echo '== RESULTADO (linhas que o passo0.sh/ida.sh/volta.sh leem; não edite) =='
\echo RESULTADO base60 :est_base60
\echo RESULTADO m100000 :est_100000
\echo RESULTADO m110000 :est_110000
\echo RESULTADO m111000 :est_111000
\echo RESULTADO m112000 :est_112000
\echo RESULTADO m120000 :est_120000
\echo RESULTADO tec_nivel :tec_nivel
\echo RESULTADO lojas :n_lojas
\echo RESULTADO kanban_hist :n_kanban_hist
\echo RESULTADO audit_log :n_audit_log
\echo RESULTADO ocs_tecido :n_ocs_tecido
\echo RESULTADO movimentos :n_movimentos
\echo RESULTADO gemeos :n_gemeos
\echo RESULTADO ocs_sem_data_entrega :n_ocs_sem_data_entrega
\echo RESULTADO artigos_sem_uso :n_artigos_sem_uso
\echo RESULTADO datlocprovider :datloc
ROLLBACK;
