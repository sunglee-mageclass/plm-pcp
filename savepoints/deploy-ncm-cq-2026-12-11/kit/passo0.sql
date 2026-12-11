-- DEPLOY 59º (11/dez) — NCM SÓ COM 8 NÚMEROS + PÁGINA EXPEDIÇÃO — PASSO 0 (SÓ LEITURA) contra PRODUÇÃO.
-- Rodar pelo kit:  ./passo0.sh      (ou, para ler só o banco:  ./passo0.sh --so-banco).  Cole a saída inteira de volta para o controlador.
-- É uma transação READ ONLY (o servidor recusa qualquer escrita) e termina em ROLLBACK. Nenhum md5 está escrito aqui: vêm do pins.txt (-v pins=...),
-- gerado pelo ./repin.sh a partir do TEXTO das migrations.
--
-- COMO LER (regra única dos scripts do kit): todo estado fora do esperado aparece com a palavra em MAIÚSCULAS  I-N-E-S-P-E-R-A-D-O  (escrita junta, é o que o
-- passo0.sh/ida.sh procuram). Se aparecer em QUALQUER linha = PARE e avise. Estado de migration: ANTES = a ida aplica | DEPOIS = já aplicada (a ida pula) |
-- NEUTRA (só a 100000, depois do freio de emergência) = a ida a restaura. Estado misto é aceito (ex.: 100000 e 110000 já aplicadas e a 120000 ainda não, depois de um 55P03).
--
-- O QUE ESTE PASSO 0 PROVA:
--   A. o estado das 4 migrations desta entrega (e os md5 de ANTES das 2 funções que ela troca: _integracao_exemplo e _replicar_cards_plan_tecido_core);
--      a função e os 3 gatilhos novos AINDA NÃO existem (ANTES);
--   B. os dados de NCM, por tabela e por loja: quantos têm caractere que não é número, quantos FICAM com 8 números depois de limpar, os TRAVADOS (produto Integrável/Integrado
--      com 'ncm' nos campos da Integração) que têm ponto — LISTADOS —, os que NÃO fecham 8 números (curtos/compridos; ficam como estão) — LISTADOS — e os vazios (à parte);
--   D. LIÇÃO DO INCIDENTE (54º): TODA migration de 20261214 em diante do HEAD, uma por uma: no ar (provada por objeto/md5), arquivada (ausência provada) ou pendente (as 4);
--      qualquer ausência fora disso = PARE;
--   E. as lojas com nome PRÓPRIO para a aba producao_cq (tab_labels): continuam vendo o nome delas, não "Expedição" (só aviso, não para nada);
--   F. horário calmo? (atividade agora).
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
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'prosrc_ida'),    '') AS p_gat_ida,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'prosrc_neutra'), '') AS p_gat_neutra,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'def_antes'  AND sig LIKE '%\_integracao\_exemplo%'),  '') AS p_ex_antes,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'def_depois' AND sig LIKE '%\_integracao\_exemplo%'),  '') AS p_ex_depois,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'def_antes'  AND sig LIKE '%\_replicar\_cards\_plan\_tecido\_core%'), '') AS p_rep_antes,
  coalesce(max(md5) FILTER (WHERE tag = 'FN' AND kind = 'def_depois' AND sig LIKE '%\_replicar\_cards\_plan\_tecido\_core%'), '') AS p_rep_depois,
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
\echo '== A1. 20261229100000 — a função do gatilho e os 3 gatilhos (modelos, artigos, aviamentos) =='
\echo '   ANTES = função e gatilhos AINDA NÃO existem (esperado hoje); DEPOIS = função da ida (md5 do pins.txt) + 3 gatilhos idênticos + ACL fechada; NEUTRA = depois do freio (volta).'
WITH f AS (SELECT to_regprocedure('public.fn_ncm_oito_digitos()') AS oid),
t AS (
  SELECT c.relname AS tabela, g.tgenabled, g.tgtype, g.tgnargs, g.tgfoid, g.tgattr::text AS tgattr,
         (SELECT a.attnum::text FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'ncm' AND NOT a.attisdropped) AS att
    FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid
   WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('modelos', 'artigos', 'aviamentos')
     AND g.tgname = 'trg_ncm_digitos' AND NOT g.tgisinternal
), x AS (
  SELECT
    (SELECT oid IS NOT NULL FROM f) AS fn_existe,
    (SELECT md5(p.prosrc) FROM pg_proc p, f WHERE p.oid = f.oid) AS md5_fn,
    (SELECT count(*) FROM t) AS n_trg,
    (SELECT count(*) FROM t, f WHERE t.tgenabled = 'O' AND t.tgtype = 23 AND t.tgnargs = 0 AND t.tgfoid = f.oid AND t.tgattr = t.att) AS n_trg_ok,
    coalesce((SELECT NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
                     AND NOT p.prosecdef AND p.proconfig::text = '{search_path=public}'
                     AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE')
                FROM pg_proc p, f WHERE p.oid = f.oid), false) AS acl_ok
)
SELECT fn_existe, coalesce(left(md5_fn, 8), 'ausente') AS md5_fn_achado, left(:'p_gat_ida', 8) AS esperado_ida, left(:'p_gat_neutra', 8) AS esperado_neutra,
       n_trg AS gatilhos_existentes, n_trg_ok AS gatilhos_identicos, acl_ok,
       CASE
         WHEN NOT fn_existe AND n_trg = 0 THEN 'ANTES'
         WHEN fn_existe AND md5_fn = :'p_gat_ida' AND n_trg = 3 AND n_trg_ok = 3 AND acl_ok THEN 'DEPOIS'
         WHEN fn_existe AND md5_fn = :'p_gat_neutra' AND n_trg = 3 AND n_trg_ok = 3 THEN 'NEUTRA'
         ELSE 'INESPERADO' END AS est_100000
FROM x
\gset
SELECT :'fn_existe' AS fn_existe, :'md5_fn_achado' AS md5_fn_achado, :'esperado_ida' AS esperado_ida, :'esperado_neutra' AS esperado_neutra,
       :'gatilhos_existentes' AS gatilhos_existentes, :'gatilhos_identicos' AS gatilhos_identicos, :'acl_ok' AS acl_ok, :'est_100000' AS estado_gatilho;

\echo
\echo '== A2. 20261229120000 — _integracao_exemplo (exemplo da API: NCM com ponto -> só números) e 20261229130000 — _replicar_cards_plan_tecido_core (copia NCM só se válido) =='
\echo '   md5 do pg_get_functiondef: ANTES = o de produção HOJE (pinado: cópia local = o DEPOIS da 20261220100000 / da 20261018100000); outro valor = produção divergiu: a guarda da ida RECUSA (nada muda).'
WITH e AS (SELECT to_regprocedure('public._integracao_exemplo(text[],integer)') AS oid),
     r AS (SELECT to_regprocedure('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)') AS oid)
SELECT
  coalesce(md5(pg_get_functiondef((SELECT oid FROM e))), 'ausente') AS md5_exemplo,
  CASE coalesce(md5(pg_get_functiondef((SELECT oid FROM e))), 'ausente')
    WHEN :'p_ex_antes' THEN 'ANTES' WHEN :'p_ex_depois' THEN 'DEPOIS' ELSE 'INESPERADO' END AS est_120000,
  coalesce(md5(pg_get_functiondef((SELECT oid FROM r))), 'ausente') AS md5_replicar,
  CASE coalesce(md5(pg_get_functiondef((SELECT oid FROM r))), 'ausente')
    WHEN :'p_rep_antes' THEN 'ANTES' WHEN :'p_rep_depois' THEN 'DEPOIS' ELSE 'INESPERADO' END AS est_130000
\gset
SELECT :'md5_exemplo' AS md5_exemplo_achado, :'p_ex_antes' AS esperado_antes, :'p_ex_depois' AS esperado_depois, :'est_120000' AS estado_exemplo_api;
SELECT :'md5_replicar' AS md5_replicar_achado, :'p_rep_antes' AS esperado_antes, :'p_rep_depois' AS esperado_depois, :'est_130000' AS estado_replicar;
\echo '   (ACL/definer das 2, só para conferir que o CREATE OR REPLACE da ida não muda nada disso:)'
SELECT p.oid::regprocedure::text AS funcao, p.prosecdef AS definer, coalesce(p.proacl::text, 'NULL') AS proacl, coalesce(p.proconfig::text, 'NULL') AS config
  FROM pg_proc p
 WHERE p.oid IN (to_regprocedure('public._integracao_exemplo(text[],integer)'), to_regprocedure('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)'))
 ORDER BY 1;

\echo
\echo '== B. NCM nos dados (modelos, artigos, aviamentos; TODAS as lojas) — o que a limpeza 20261229110000 faz e o que ela DEIXA =='
\echo '   com_nao_numero = NCM com algum caractere que não é número (ponto, traço, espaço...); ficam_8_limpando = depois de tirar o que não é número fecha EXATAMENTE 8 e NÃO é travado'
\echo '   (é o que a limpeza vai gravar; o "limpos=" do NOTICE da ida tem de dar igual); travados_com_ponto = o mesmo, mas produto Integrável/Integrado com ncm nos campos (NÃO mexe);'
\echo '   nao_fecha_8 = tem número mas não fecha 8 depois de limpar (curtos "111111" e compridos; ficam como estão); vazios = "" ou só espaço (à parte, não é erro).'
WITH base AS (
  SELECT 'modelos'::text AS tabela, m.id, m.tenant_id, m.ncm,
         EXISTS (SELECT 1 FROM public.integracao_produtos ip WHERE ip.modelo_id = m.id AND ip.estado IN ('integravel', 'integrado') AND 'ncm' = ANY (ip.campos)) AS trav
    FROM public.modelos m
  UNION ALL SELECT 'artigos', a.id, a.tenant_id, a.ncm, false FROM public.artigos a
  UNION ALL SELECT 'aviamentos', v.id, v.tenant_id, v.ncm, false FROM public.aviamentos v
), c AS (
  SELECT *, regexp_replace(coalesce(ncm, ''), '[^0-9]', '', 'g') AS dig, (ncm IS NOT NULL AND ncm ~ '^[[:space:] ]*$') AS vazio FROM base
)
SELECT coalesce(t.nome, '(sem loja)') AS loja, c.tabela,
       count(*) FILTER (WHERE c.ncm IS NOT NULL AND NOT c.vazio) AS preenchidos,
       count(*) FILTER (WHERE c.ncm ~ '^[0-9]{8}$') AS ja_8_numeros,
       count(*) FILTER (WHERE NOT c.vazio AND c.ncm ~ '[^0-9]') AS com_nao_numero,
       count(*) FILTER (WHERE NOT c.vazio AND c.ncm ~ '[^0-9]' AND c.dig ~ '^[0-9]{8}$' AND NOT c.trav) AS ficam_8_limpando,
       count(*) FILTER (WHERE NOT c.vazio AND c.ncm ~ '[^0-9]' AND c.dig ~ '^[0-9]{8}$' AND c.trav) AS travados_com_ponto,
       count(*) FILTER (WHERE c.ncm IS NOT NULL AND NOT c.vazio AND c.dig !~ '^[0-9]{8}$') AS nao_fecha_8,
       count(*) FILTER (WHERE c.vazio) AS vazios
  FROM c LEFT JOIN public.tenants t ON t.id = c.tenant_id
 GROUP BY t.nome, c.tabela
HAVING count(*) FILTER (WHERE c.ncm IS NOT NULL) > 0
 ORDER BY t.nome, c.tabela;

WITH base AS (
  SELECT 'modelos'::text AS tabela, m.ncm,
         EXISTS (SELECT 1 FROM public.integracao_produtos ip WHERE ip.modelo_id = m.id AND ip.estado IN ('integravel', 'integrado') AND 'ncm' = ANY (ip.campos)) AS trav
    FROM public.modelos m
  UNION ALL SELECT 'artigos', a.ncm, false FROM public.artigos a
  UNION ALL SELECT 'aviamentos', v.ncm, false FROM public.aviamentos v
), c AS (
  SELECT *, regexp_replace(coalesce(ncm, ''), '[^0-9]', '', 'g') AS dig, (ncm IS NOT NULL AND ncm ~ '^[[:space:] ]*$') AS vazio FROM base
)
SELECT
  count(*) FILTER (WHERE tabela = 'modelos'    AND NOT vazio AND ncm ~ '[^0-9]' AND dig ~ '^[0-9]{8}$' AND NOT trav) AS lim_modelos,
  count(*) FILTER (WHERE tabela = 'artigos'    AND NOT vazio AND ncm ~ '[^0-9]' AND dig ~ '^[0-9]{8}$' AND NOT trav) AS lim_artigos,
  count(*) FILTER (WHERE tabela = 'aviamentos' AND NOT vazio AND ncm ~ '[^0-9]' AND dig ~ '^[0-9]{8}$' AND NOT trav) AS lim_aviamentos,
  count(*) FILTER (WHERE NOT vazio AND ncm ~ '[^0-9]' AND dig ~ '^[0-9]{8}$' AND trav) AS n_travados,
  count(*) FILTER (WHERE ncm IS NOT NULL AND NOT vazio AND dig !~ '^[0-9]{8}$') AS n_curtos,
  count(*) FILTER (WHERE tabela = 'modelos'    AND ncm IS NOT NULL AND NOT vazio AND dig !~ '^[0-9]{8}$') AS c_modelos,
  count(*) FILTER (WHERE tabela = 'artigos'    AND ncm IS NOT NULL AND NOT vazio AND dig !~ '^[0-9]{8}$') AS c_artigos,
  count(*) FILTER (WHERE tabela = 'aviamentos' AND ncm IS NOT NULL AND NOT vazio AND dig !~ '^[0-9]{8}$') AS c_aviamentos,
  count(*) FILTER (WHERE vazio) AS n_vazios,
  count(*) FILTER (WHERE ncm ~ '^[0-9]{8}$') AS n_ja_8
FROM c
\gset
SELECT :'lim_modelos'::int + :'lim_artigos'::int + :'lim_aviamentos'::int AS lim_total
\gset
SELECT :'lim_modelos' AS limpos_modelos, :'lim_artigos' AS limpos_artigos, :'lim_aviamentos' AS limpos_aviamentos, :'lim_total' AS limpos_total,
       :'n_travados' AS travados, :'n_curtos' AS nao_fecha_8, :'n_vazios' AS vazios, :'n_ja_8' AS ja_com_8_numeros;

\echo
\echo '== B2. TRAVADOS COM PONTO: produto Integrável/Integrado com "ncm" nos campos da Integração e NCM com ponto (a limpeza NÃO mexe; a trava vale) =='
\echo '   Se houver linha aqui: PARE e avise o dono (não impede a ida, mas o NCM desses produtos fica com ponto; corrigir = Voltar o produto na Integração, editar e marcar de novo — 2º passo com o dono).'
SELECT coalesce(t.nome, '(sem loja)') AS loja, m.ref, left(m.nome, 40) AS produto, (SELECT ip.estado FROM public.integracao_produtos ip WHERE ip.modelo_id = m.id AND ip.estado IN ('integravel', 'integrado') AND 'ncm' = ANY (ip.campos) LIMIT 1) AS integracao,
       '[' || m.ncm || ']' AS ncm_gravado, regexp_replace(m.ncm, '[^0-9]', '', 'g') AS ficaria
  FROM public.modelos m LEFT JOIN public.tenants t ON t.id = m.tenant_id
 WHERE m.ncm !~ '^[[:space:] ]*$' AND m.ncm ~ '[^0-9]' AND regexp_replace(m.ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$'
   AND EXISTS (SELECT 1 FROM public.integracao_produtos ip WHERE ip.modelo_id = m.id AND ip.estado IN ('integravel', 'integrado') AND 'ncm' = ANY (ip.campos))
 ORDER BY t.nome, m.ref
 LIMIT 300;

\echo
\echo '== B3. NÃO FECHAM 8 NÚMEROS (curtos / compridos): FICAM COMO ESTÃO; só ficam vermelhos na tela quando alguém mexer no NCM. Duplicar avisa e Replicar copia sem o NCM =='
\echo '   (modelo travado na Integração com NCM curto = coluna integracao preenchida: não dá para editar sem Voltar o produto lá)'
SELECT x.tabela, coalesce(t.nome, '(sem loja)') AS loja, left(x.ref, 20) AS ref_ou_codigo, left(x.nome, 40) AS nome, '[' || x.ncm || ']' AS ncm_gravado,
       length(regexp_replace(x.ncm, '[^0-9]', '', 'g')) AS n_numeros, x.integracao
  FROM (
    SELECT 'modelos'::text AS tabela, m.tenant_id, m.ref, m.nome, m.ncm,
           (SELECT ip.estado FROM public.integracao_produtos ip WHERE ip.modelo_id = m.id AND ip.estado IN ('integravel', 'integrado') AND 'ncm' = ANY (ip.campos) LIMIT 1) AS integracao
      FROM public.modelos m
    UNION ALL SELECT 'artigos', a.tenant_id, NULL, a.nome, a.ncm, NULL FROM public.artigos a
    UNION ALL SELECT 'aviamentos', v.tenant_id, v.codigo, v.codigo_nome, v.ncm, NULL FROM public.aviamentos v
  ) x LEFT JOIN public.tenants t ON t.id = x.tenant_id
 WHERE x.ncm IS NOT NULL AND x.ncm !~ '^[[:space:] ]*$' AND regexp_replace(x.ncm, '[^0-9]', '', 'g') !~ '^[0-9]{8}$'
 ORDER BY x.tabela, t.nome, x.nome
 LIMIT 300;

\echo
\echo '== B4. Backup da limpeza (public._bkp_ncm_digitos) — só existe depois da ida =='
SELECT to_regclass('public._bkp_ncm_digitos') IS NOT NULL AS tem_bkp
\gset
\if :tem_bkp
  SELECT b.tabela, count(*) AS linhas_no_backup FROM public._bkp_ncm_digitos b GROUP BY b.tabela ORDER BY 1;
  SELECT count(*) AS bkp_n FROM public._bkp_ncm_digitos
  \gset
\else
  \echo '   (ainda não existe — esperado antes da ida)'
  \set bkp_n 0
\endif

SELECT CASE
         WHEN :'est_100000' = 'INESPERADO' THEN 'INESPERADO'
         WHEN NOT :'tem_bkp'::boolean THEN 'ANTES'
         WHEN :'lim_total'::int > 0 THEN 'ANTES'
         ELSE 'DEPOIS' END AS est_110000
\gset
SELECT :'tem_bkp' AS tem_backup, :'bkp_n' AS linhas_backup, :'lim_total' AS ainda_limpaveis, :'est_110000' AS estado_limpeza_110000;
\echo '   (limpeza: ANTES = a tabela de backup ainda não existe OU ainda há NCM com ponto a limpar; DEPOIS = backup existe e não sobrou nada a limpar)'

-- (A 110000 exige a função da 100000 só NO MOMENTO em que é aplicada; depois de um _down_drop a tabela de backup FICA e a função some: estado legítimo, a ida reaplica o gatilho primeiro.)

\echo
\echo '== D0. As 3 migrations ARQUIVADAS do preço do conjunto (decisão do dono 03/dez: NÃO publicar) — a AUSÊNCIA em produção é o esperado =='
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
\echo '== D. LISTA COMPLETA das migrations do HEAD de 20261214 em diante (LIÇÃO DO INCIDENTE DO 54º): onde cada uma está e por quê =='
\echo '   situação: no ar | PENDENTE (esta ida: as 4) | ARQUIVADA (não publicar).  Prova:'
\echo '     objetos  = sonda de EXISTÊNCIA: cada objeto citado (coluna/tabela/função) existe em produção. NÃO prova o texto de função que a migration só substitui (a função já existia antes dela);'
\echo '                por isso o estado dessas linhas diz "existe (n/n objetos; so existencia, nao prova o texto)" e nunca "OK". Linha só com tabela _bkp_ ausente = AVISO e SEM PROVA nenhuma.'
\echo '     md5      = o md5 do pg_get_functiondef (ou do prosrc) que a migration deixa, lido do TEXTO dela pelo repin (pins.txt, linhas NOAR): bate = "md5 OK".'
\echo '     declarado = sem objeto sondável (seed de dados), confirmada no kit do 54º.'
\echo '   Esperado: as 4 PENDENTES (ou JA APLICADA), as 3 ARQUIVADAS ausentes, o resto "existe (...)" / "md5 OK" / "declarado". Qualquer linha fora disso = PARE e avise (AVISO de _bkp_ não trava).'
\echo '   (A cópia LOCAL está defasada no fechamento: este bloco só vale lido em PRODUÇÃO. Se a faxina apagou as tabelas _bkp_*, 2 sondas _bkp_ dão alarme falso: confira o nome antes de entrar em pânico.)'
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
    ('20261223100000_dist_pa_pi','col','produto_importado_variantes','distribuicao'),
    ('20261224100000_direcionamento_regras','col','tenant_config','direcionamento_regras'),
    ('20261224100000_direcionamento_regras','col','tenant_config','direcionamento_leitura'),
    ('20261224100000_direcionamento_regras','fn','_dir_numeros_motivo',''),
    ('20261224100000_direcionamento_regras','fn','_dir_conds_motivo',''),
    ('20261224100000_direcionamento_regras','fn','_dir_leitura_motivo',''),
    ('20261224100000_direcionamento_regras','fn','_dir_regras_motivo',''),
    ('20261224120000_direcionamento_regras_percent_lojas','fn','_dir_percent_lojas_motivo','')
), r AS (
  SELECT migration, tipo, nome, coluna,
    CASE tipo
      WHEN 'fn'  THEN EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = nome)
      WHEN 'tb'  THEN to_regclass('public.' || nome) IS NOT NULL
      WHEN 'col' THEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = nome AND column_name = coluna)
    END AS ok
  FROM sonda
), pino AS (   -- md5 das funções que as migrations NO AR deixam (do pins.txt, linhas NOAR)
  SELECT split_part(l, '|', 2) AS kind, split_part(l, '|', 3) AS sig, split_part(l, '|', 4) AS md5, split_part(l, '|', 5) AS migration
    FROM unnest(string_to_array(:'pins', E'\n')) AS l WHERE split_part(l, '|', 1) = 'NOAR'
), rp AS (
  SELECT migration, 'md5'::text AS tipo, sig AS nome, ''::text AS coluna,
         CASE kind WHEN 'def'    THEN coalesce(md5(pg_get_functiondef(to_regprocedure(sig))) = md5, false)
                   WHEN 'prosrc' THEN coalesce((SELECT md5(p.prosrc) = pino.md5 FROM pg_proc p WHERE p.oid = to_regprocedure(sig)), false) END AS ok
    FROM pino
), marc(migration, tipo, nome, coluna, ok) AS (VALUES
  ('20261214100000_exportar_servico_linhas', 'marc', 'marcador "campos de FLUXO" em _exportar_produtos_core', '',
     coalesce(pg_get_functiondef(to_regprocedure('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)')) LIKE '%campos de FLUXO%', false)),
  ('20261224100000_direcionamento_regras', 'marc', 'CHECK tenant_config_direcionamento_regras_chk', '',
     EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenant_config_direcionamento_regras_chk' AND conrelid = 'public.tenant_config'::regclass)),
  ('20261224100000_direcionamento_regras', 'marc', 'CHECK tenant_config_direcionamento_leitura_chk', '',
     EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenant_config_direcionamento_leitura_chk' AND conrelid = 'public.tenant_config'::regclass)),
  ('20261224110000_direcionamento_reset_limpa_regras', 'marc', 'marcador direcionamento_regras em _wipe_tenant_core', '',
     coalesce(pg_get_functiondef(to_regprocedure('public._wipe_tenant_core(uuid,boolean)')) LIKE '%direcionamento_regras%', false)),
  ('20261224130000_direcionamento_cond_eh_repeticao', 'marc', 'marcador eh_repeticao em _dir_conds_motivo', '',
     coalesce(pg_get_functiondef(to_regprocedure('public._dir_conds_motivo(jsonb)')) LIKE '%eh_repeticao%', false))
), todos AS (
  SELECT migration, tipo, nome, coluna, ok FROM r
  UNION ALL SELECT migration, tipo, nome, coluna, ok FROM rp
  UNION ALL SELECT migration, tipo, nome, coluna, ok FROM marc
), a AS (
  SELECT migration, count(*) AS objetos, count(*) FILTER (WHERE NOT ok) AS ausentes,
         count(*) FILTER (WHERE NOT ok AND NOT (tipo = 'tb' AND nome LIKE '\_bkp\_%')) AS ausentes_duros,
         count(*) FILTER (WHERE tipo IN ('md5', 'marc')) AS n_md5,
         string_agg(CASE WHEN NOT ok THEN tipo || ':' || nome || coalesce('.' || nullif(coluna, ''), '') END, ', ') AS quais
    FROM todos GROUP BY migration
), mig(migration, grupo, prova) AS (VALUES
  ('20261214100000_exportar_servico_linhas', 'NO_AR', 'marcador (md5 do texto nao fixavel: muda por task)'),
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
  ('20261219140000_conjunto_precos', 'ARQUIVADA', 'bloco D0 (ausencia provada)'),
  ('20261219150000_conjunto_preco_rpcs', 'ARQUIVADA', 'bloco D0 (ausencia provada)'),
  ('20261219160000_exportar_agrupar_conjunto', 'ARQUIVADA', 'bloco D0 (ausencia provada)'),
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
  ('20261224100000_direcionamento_regras', 'NO_AR', 'objetos + marcador'),
  ('20261224110000_direcionamento_reset_limpa_regras', 'NO_AR', 'marcador'),
  ('20261224120000_direcionamento_regras_percent_lojas', 'NO_AR', 'objetos'),
  ('20261224130000_direcionamento_cond_eh_repeticao', 'NO_AR', 'marcador'),
  ('20261224140000_direcionamento_seed_averara', 'NO_AR', 'declarado'),
  ('20261224200000_cq_tecido_estoque_buckets', 'NO_AR', 'md5 (pins NOAR)'),
  ('20261225100000_direcionamento_plano_comprado', 'NO_AR', 'md5 (pins NOAR)'),
  ('20261226100000_exportar_lancamento', 'NO_AR', 'md5 (pins NOAR)'),
  ('20261226110000_export_tecido_colunas', 'NO_AR', 'md5 (pins NOAR)'),
  ('20261227100000_modelo_variante_foto_preencher', 'NO_AR', 'md5 do prosrc (pins NOAR)'),
  ('20261229100000_ncm_oito_digitos', 'PENDENTE', 'esta ida (blocos A/B)'),
  ('20261229110000_ncm_oito_digitos_limpeza', 'PENDENTE', 'esta ida (blocos A/B)'),
  ('20261229120000_ncm_exemplo_api', 'PENDENTE', 'esta ida (blocos A/B)'),
  ('20261229130000_ncm_replicar_so_valido', 'PENDENTE', 'esta ida (blocos A/B)')
)
SELECT m.migration,
  CASE m.grupo WHEN 'NO_AR' THEN 'no ar' WHEN 'PENDENTE' THEN 'PENDENTE (esta ida)' ELSE 'ARQUIVADA (não publicar)' END AS situacao,
  m.prova,
  CASE
    WHEN m.grupo = 'NO_AR' AND m.prova LIKE 'bloco F%' THEN 'ver bloco F (gatilhos)'
    WHEN m.grupo = 'NO_AR' AND m.prova = 'declarado' THEN 'declarado (seed de dados; sem objeto sondavel)'
    WHEN m.grupo = 'NO_AR' THEN
      CASE WHEN a.objetos IS NULL THEN 'INESPERADO (sem sonda)'
           WHEN a.ausentes = 0 THEN
             CASE WHEN a.n_md5 = a.objetos THEN 'md5/marcador OK (' || a.objetos || '/' || a.objetos || ')'
                  WHEN a.n_md5 = 0 THEN 'existe (' || a.objetos || '/' || a.objetos || ' objetos; so existencia, nao prova o texto)'
                  ELSE 'existe + md5/marcador OK (' || a.objetos || '/' || a.objetos || ')' END
           WHEN a.ausentes_duros = 0 THEN 'AVISO (tabela _bkp_ ausente: a faxina pode tê-la apagado; confira o nome antes de se preocupar)'
                                          || CASE WHEN a.ausentes = a.objetos THEN ' - SEM PROVA (so _bkp_)' ELSE '' END
           ELSE 'INESPERADO (faltam ' || a.ausentes || ' de ' || a.objetos || ': ' || a.quais || ')' END
    WHEN m.grupo = 'PENDENTE' AND m.migration LIKE '20261229100000%' THEN
      CASE :'est_100000' WHEN 'ANTES' THEN 'PENDENTE: a ida aplica' WHEN 'DEPOIS' THEN 'JA APLICADA' WHEN 'NEUTRA' THEN 'NEUTRA (freio de emergencia): a ida restaura' ELSE 'INESPERADO' END
    WHEN m.grupo = 'PENDENTE' AND m.migration LIKE '20261229110000%' THEN
      CASE :'est_110000' WHEN 'ANTES' THEN 'PENDENTE: a ida aplica' WHEN 'DEPOIS' THEN 'JA APLICADA' ELSE 'INESPERADO' END
    WHEN m.grupo = 'PENDENTE' AND m.migration LIKE '20261229120000%' THEN
      CASE :'est_120000' WHEN 'ANTES' THEN 'PENDENTE: a ida aplica' WHEN 'DEPOIS' THEN 'JA APLICADA' ELSE 'INESPERADO' END
    WHEN m.grupo = 'PENDENTE' THEN
      CASE :'est_130000' WHEN 'ANTES' THEN 'PENDENTE: a ida aplica' WHEN 'DEPOIS' THEN 'JA APLICADA' ELSE 'INESPERADO' END
    WHEN m.migration LIKE '20261219140000%' THEN CASE WHEN :'arq140' = 'sim' THEN 'ARQUIVADA: ausente, como deve' ELSE 'INESPERADO' END
    WHEN m.migration LIKE '20261219150000%' THEN CASE WHEN :'arq150' = 'sim' THEN 'ARQUIVADA: ausente, como deve' ELSE 'INESPERADO' END
    ELSE CASE WHEN :'arq160' = 'sim' THEN 'ARQUIVADA: ausente, como deve' ELSE 'INESPERADO' END
  END AS estado_migration
FROM mig m LEFT JOIN a USING (migration)
ORDER BY m.migration;

\echo
\echo '== F. Gatilhos do fechamento (20261221141000 e 20261221161000 só criam GATILHOS; a sonda por objeto do bloco D não os vê) =='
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
\echo '== E. Lojas com NOME PRÓPRIO para a aba producao_cq (tenant_config.tab_labels) — SÓ AVISO, não para nada =='
\echo '   O menu, o hub e as permissões passam a dizer "Expedição" (rótulo do catálogo). A loja que renomeou a aba em Config da Loja > Nomenclaturas continua vendo o nome DELA.'
\echo '   Se quiser "Expedição" nessas lojas: troque (ou apague) o nome da aba lá. Formato real: tab_labels = jsonb { chaveDaPagina: "Nome" }.'
SELECT coalesce(t.nome, '(sem loja)') AS loja, t.ativo, '[' || (tc.tab_labels ->> 'producao_cq') || ']' AS nome_proprio_da_aba
  FROM public.tenant_config tc JOIN public.tenants t ON t.id = tc.tenant_id
 WHERE jsonb_typeof(tc.tab_labels) = 'object' AND nullif(btrim(tc.tab_labels ->> 'producao_cq'), '') IS NOT NULL
 ORDER BY t.nome;
SELECT count(*) AS n_cq
  FROM public.tenant_config tc
 WHERE jsonb_typeof(tc.tab_labels) = 'object' AND nullif(btrim(tc.tab_labels ->> 'producao_cq'), '') IS NOT NULL
\gset

\echo
\echo '== G. Horário calmo? (atividade agora). A 100000 faz CREATE TRIGGER em modelos, artigos e aviamentos (trava de ESCRITA nelas por alguns ms; leitura passa) e a 110000 faz UPDATE nos NCM com ponto =='
SELECT
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid())                 AS consultas_ativas,
  (SELECT count(*) FROM pg_stat_activity
     WHERE datname = current_database() AND xact_start < now() - interval '1 minute'
       AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid())                        AS transacoes_com_mais_de_1min__esperado_0;

\echo
\echo '== RESULTADO (linhas que o passo0.sh/ida.sh/volta.sh leem; não edite) =='
\echo RESULTADO m100000 :est_100000
\echo RESULTADO m110000 :est_110000
\echo RESULTADO m120000 :est_120000
\echo RESULTADO m130000 :est_130000
\echo RESULTADO limpaveis :lim_total
\echo RESULTADO limpaveis_modelos :lim_modelos
\echo RESULTADO limpaveis_artigos :lim_artigos
\echo RESULTADO limpaveis_aviamentos :lim_aviamentos
\echo RESULTADO travados :n_travados
\echo RESULTADO curtos :n_curtos
\echo RESULTADO curtos_modelos :c_modelos
\echo RESULTADO curtos_artigos :c_artigos
\echo RESULTADO curtos_aviamentos :c_aviamentos
\echo RESULTADO vazios :n_vazios
\echo RESULTADO ja_8_numeros :n_ja_8
\echo RESULTADO backup_linhas :bkp_n
\echo RESULTADO lojas_nome_proprio_cq :n_cq
ROLLBACK;
