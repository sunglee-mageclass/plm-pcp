-- seg_b_passo0.sql - PASSO 0 SO-LEITURA da parte (b) SEGURANCA do Deploy E (migrations 20261231999800 .. 20261231999890).
-- Rodar em PRODUCAO (e na copia local) ANTES da ida da 999800, em 2 RODADAS (variavel psql  momento , no molde do e2_grade_passo0.sql):
--   -v momento=antes   dias antes, SEM o Deploy E em producao: para levar os numeros ao dono. As dependencias que so nascem nas partes (a)/(c)/(d) e na E2 (_grade_comprado_*, _obrig_*) saem INFO se AUSENTES;
--                      os 2 _salvar_produto_*_core tambem saem INFO no texto de producao de hoje. Texto desconhecido continua PARE. O veredito comeca por "OK (rodada ANTES" e NUNCA libera a ida.
--   -v momento=janela  logo antes da 999800, com (a), (c) e (d) JA aplicadas: valem todos os pinos (dependencia ausente ou com outro texto = PARE). E o que vale SEM a variavel (o rigido).
--   Qualquer outro valor = PARE. A ida so segue com o veredito "OK: ..." (com dois pontos) da rodada janela E codigo de saida 0 do psql.
-- COMO RODAR (so SELECT; o cinto de seguranca e a sessao somente-leitura; NUNCA CREATE FUNCTION, CREATE TABLE nem tabela temporaria):
--   rc=0; saida=$(PGOPTIONS='-c default_transaction_read_only=on' psql -X -v ON_ERROR_STOP=1 -v momento=janela -P pager=off -f supabase/consultas/seg_b_passo0.sql "$URL_DO_BANCO") || rc=$?
--   (a forma  rc=0; ... || rc=$?  vale com e sem  set -e  / pipefail, que o kit herda; NAO use  local saida=$(...)  numa funcao: o rc vira o do  local  e fica 0 mesmo com o psql falhando.)
--   O PORTAO DO KIT EXIGE AS DUAS COISAS: (1) psql rc = 0 (num pipe com tail o codigo seria o do tail: por isso a captura em variavel) E (2) a ULTIMA linha, printf '%s\n' "$saida" | tail -1,
--   comecando por "- | VEREDITO | OK:" (COM os dois pontos: o "OK (" da rodada antes NAO serve) e terminando em "| OK". PARE tambem sai com rc = 0: quem decide e a ultima linha.
--   ($URL_DO_BANCO vem do kit; nunca escreva endereco, usuario ou senha aqui.) A ULTIMA LINHA e sempre o VEREDITO (o script desliga o rodape "(N rows)"). Erro de SQL = sem veredito e rc diferente de 0.
-- Saida: uma tabela so, colunas  parte | item | valor | estado.  estado:
--   PARE      trava da ida (a migration recusaria ou ha estado inesperado): nada de ida, leve o texto ao coordenador/dono.
--   PARE-RT   idem, mas SO para a 999805 e o site da presenca (o resto da (b) segue; decisao do coordenador).
--   ALERTA    numero que o dono precisa ver ANTES (nao trava a ida): produto que passa a nao entrar em pedido etc.
--   AVISO     nao trava a ida, mas muda o texto que se publica (ver modelo_servico_mo, parte 2).
--   INFO / OK so informacao / conferido.
-- Partes (1..9 na coluna "parte"):
--   1  tabelas de public SEM RLS (fora do prefixo _bkp_ = PARE: a 999800 recusaria) e TODAS as _bkp_ (dono e grants; PARE se o papel do kit nao pode mexer ou o grant foi dado por outro papel: a pos-condicao
--      segb800_bkp_com_grant abortaria a ida). Sequencias _bkp_*_id_seq so informativas (decisao: sem REVOKE).
--   2  modelos, parcelas e modelo_servico_mo: RLS, FORCE e o texto de cada policy. modelo_servico_mo COM policy = a copia derivou: AVISO e NAO publicar a frase nova de seguranca.md.
--   3  relacl e attacl de produtos_acabados/produtos_importados: qual dos 2 formatos (so GRANT de coluna, ou GRANT de tabela) a chave 999890 vai encontrar; ALERTA se o UPDATE (de tabela ou de modelo_id) foi dado por
--      OUTRO papel que nao o dono (a chave revoga so o do dono e a segb890_pos recusaria).
--   4  linhas que apontam para cadastro de OUTRA loja ou de loja nula nos 40 pares (6 tabelas; gerados de pg_constraint como a 999801 faz; IS DISTINCT FROM, nunca <>). Qualquer numero > 0 = PARE (a 999801
--      recusaria). Pares diferentes de 40 = PARE. As 6 colunas com gatilho proprio entram a parte, so informativas.
--   5  md5 vivo: 3 funcoes da 999802 (md5 de pg_get_functiondef: ANTES ou DEPOIS) e as dependencias que a (b) so consome (md5 de pg_get_functiondef; outro valor = PARE; ausente = PARE na janela e INFO na rodada antes;
--      o TEXTO ALTERNATIVO ACEITO da lista dep, so onde ela tem um, = OK nas 2 rodadas: hoje so o _seg_exige_pagina com os comentarios da 20261101100000);
--      funcoes da propria (b) (md5 de prosrc), a da 999808 inclusive (o texto de FREIO da volta, so com _down, tambem da PARE).
--   6  informativas: cards com produto em OC (hoje excluiveis), produtos em OC sem card, produtos ligados a card Interno em QUALQUER estado (> 0 = ALERTA: passam a nao entrar em pedido; a linha antiga nao e
--      revalidada), produtos em estado real sem OC (passam a nao excluir).
--   7  Realtime Authorization (so a 999805 e o site da presenca): tabela, RLS, policies, realtime.topic(), versao, dono, poder de CREATE POLICY (superusuario, membro do dono ou supautils.policy_grants, linha 713) e LOCK TABLE, apply_rls, private_only, search_path (com realtime nele = PARE-RT:
--      o texto da policy perderia o esquema e a pos-condicao da 999805 recusaria), versao do Postgres.
--   8  aplicacao pela metade: gatilhos/funcoes/policies das 6 migrations 801..807 e a chave 999890. Situacao: ANTES (nada da (b) existe: ponto de partida certo), DEPOIS (tudo existe: ida ja feita) ou MISTO (= PARE; inclui FREIO
--      pos-volta, chave viva sem o resto e chave PELA METADE, so uma das 2 tabelas revogada). A 999808 (gatilho trg_aae_item_recebido_produto em ocs_p_acabado_itens e ocs_importado_itens + fn_seg_item_recebido_produto)
--      fica FORA dessa conta e tem linha propria: pela metade, gatilho ligado a outra funcao ou presente sem as 801..807 = PARE; ausente com as 801..807 ja aplicadas = PARE tambem (aplicacao pela metade: ida interrompida ou volta so da 999808).
--   9  Storage (so leitura, informativo): buckets publicos e policies de storage.objects.
-- O script NUNCA referencia objeto de realtime/_realtime/storage por nome fixo no SQL: usa to_regclass + has_table_privilege e query_to_xml, para dizer "PARE-RT" em vez de morrer se faltar algo.
-- Os md5 abaixo vem das migrations (cabecalhos e pos-condicoes) e das dependencias fixadas em tests/integration/e2-grade-helpers.ts, obrig-5b-md5.ts e e2_grade_passo0.sql.
-- Regra do projeto: banco de producao so pelo kit; URL em ~/.sistrama/producao-db-url (nunca /tmp/dburl.txt).
\set QUIET on
\pset format unaligned
\pset fieldsep ' | '
\pset footer off
\pset null '(nulo)'
-- momento: sem -v momento=... vale 'janela' (o rigido)
\if :{?momento}
\else
\set momento janela
\endif

WITH
papeis AS (
  SELECT (SELECT oid FROM pg_roles WHERE rolname = 'authenticated') AS auth, (SELECT oid FROM pg_roles WHERE rolname = 'anon') AS anon,
         (SELECT oid FROM pg_roles WHERE rolname = current_user) AS eu,
         coalesce((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false) AS eu_super
),
modo AS (
  SELECT :'momento'::text AS m, (:'momento'::text = 'antes') AS antes, (:'momento'::text = 'janela') AS janela
),
-- ===== 1. tabelas sem RLS e _bkp_ =====
sem_rls AS (
  SELECT c.oid, c.relname::text AS n, c.reltuples::bigint AS est, pg_get_userbyid(c.relowner) AS dono,
         coalesce((SELECT string_agg(DISTINCT x.privilege_type, ',') FROM aclexplode(c.relacl) x, papeis p WHERE x.grantee = p.auth), '-') AS g_auth,
         coalesce((SELECT string_agg(DISTINCT x.privilege_type, ',') FROM aclexplode(c.relacl) x, papeis p WHERE x.grantee = p.anon), '-') AS g_anon
    FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
),
bkp AS (
  SELECT c.oid, c.relname::text AS n, c.relrowsecurity AS rls, c.reltuples::bigint AS est, pg_get_userbyid(c.relowner) AS dono,
         (p.eu_super OR pg_has_role(current_user, c.relowner, 'USAGE')) AS eu_posso,
         coalesce((SELECT string_agg(DISTINCT x.privilege_type || '(por ' || pg_get_userbyid(x.grantor) || ')', ',') FROM aclexplode(c.relacl) x
                    WHERE x.grantee = 0 OR x.grantee IN (p.auth, p.anon)), '-') AS grants,
         EXISTS (SELECT 1 FROM aclexplode(c.relacl) x WHERE (x.grantee = 0 OR x.grantee IN (p.auth, p.anon)) AND x.grantor <> c.relowner) AS grant_de_outro
    FROM pg_class c, papeis p
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND c.relname LIKE '\_bkp\_%'
),
bkp_seq AS (
  SELECT count(*) AS n, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM aclexplode(c.relacl) x, papeis p WHERE x.grantee = 0 OR x.grantee IN (p.auth, p.anon))) AS com_grant
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S' AND c.relname LIKE '\_bkp\_%'
),
-- ===== 2. modelos, parcelas, modelo_servico_mo =====
t3 AS (
  SELECT x.n, to_regclass('public.' || x.n) AS oid FROM unnest(ARRAY['modelos', 'parcelas', 'modelo_servico_mo']) AS x(n)
),
-- ===== 3. ACL dos produtos =====
prod_acl AS (
  SELECT x.n, c.oid, c.relacl::text AS relacl,
         coalesce((SELECT string_agg(a.attname || '=' || coalesce(a.attacl::text, '-'), '; ' ORDER BY a.attname)
                     FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL AND a.attname IN ('modelo_id', 'mix_id')), 'nenhuma') AS attacl,
         EXISTS (SELECT 1 FROM aclexplode(c.relacl) y, papeis p WHERE y.privilege_type = 'UPDATE' AND y.grantee IN (0, p.auth, p.anon)) AS upd_tabela,
         (SELECT count(*) FROM pg_attribute a, papeis p WHERE a.attrelid = c.oid AND a.attname = 'modelo_id' AND a.attacl IS NOT NULL
             AND EXISTS (SELECT 1 FROM aclexplode(a.attacl) y WHERE y.privilege_type = 'UPDATE' AND y.grantee IN (0, p.auth, p.anon))) AS upd_coluna_modelo,
         -- UPDATE (de tabela ou de modelo_id) dado por um papel que NAO e o dono: o REVOKE da 999890 (rodado pelo dono) nao o tira
         (EXISTS (SELECT 1 FROM aclexplode(c.relacl) y, papeis p WHERE y.privilege_type = 'UPDATE' AND y.grantee IN (0, p.auth, p.anon) AND y.grantor <> c.relowner)
          OR EXISTS (SELECT 1 FROM pg_attribute a, papeis p WHERE a.attrelid = c.oid AND a.attname = 'modelo_id' AND a.attacl IS NOT NULL
                       AND EXISTS (SELECT 1 FROM aclexplode(a.attacl) y WHERE y.privilege_type = 'UPDATE' AND y.grantee IN (0, p.auth, p.anon) AND y.grantor <> c.relowner))) AS upd_de_outro
    FROM unnest(ARRAY['produtos_acabados', 'produtos_importados']) AS x(n)
    LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || x.n)
),
-- ===== 4. pares de loja =====
pares AS (
  SELECT t.tab, a.attname::text AS col, d.relname::text AS alvo, (r.attname <> 'id') AS nao_id,
         (t.tab IN ('produtos_acabados', 'produtos_importados') AND a.attname IN ('modelo_id', 'categoria_tecido_id', 'material_aviamento_id')) AS propria
    FROM unnest(ARRAY['modelos', 'produtos_acabados', 'produtos_importados', 'produto_acabado_variantes', 'produto_importado_variantes', 'categorias_produto']) AS t(tab)
    JOIN pg_constraint k ON k.contype = 'f' AND k.conrelid = to_regclass('public.' || t.tab) AND array_length(k.conkey, 1) = 1
    JOIN pg_class d ON d.oid = k.confrelid AND d.relnamespace = 'public'::regnamespace
    JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
    JOIN pg_attribute r ON r.attrelid = k.confrelid AND r.attnum = k.confkey[1]
   WHERE EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = k.confrelid AND x.attname = 'tenant_id' AND NOT x.attisdropped)
),
cruz AS MATERIALIZED (
  SELECT p.tab, p.col, p.alvo, p.propria,
         (xpath('/row/n/text()', query_to_xml(format('SELECT count(*)::text AS n FROM public.%I o JOIN public.%I a ON a.id = o.%I WHERE a.tenant_id IS DISTINCT FROM o.tenant_id', p.tab, p.alvo, p.col), false, true, '')))[1]::text::bigint AS n
    FROM pares p WHERE NOT p.nao_id
),
-- ===== 5. md5 =====
fn_802 AS (
  SELECT * FROM (VALUES
    ('public.fn_modelo_markup_congela()', '0bff70c5a8911ebf0cc9dc3ce829d3ad', 'c76e5c546b805e0c7cca08da184874cf'),
    ('public.fn_modelo_ref_auto()', '6d68b20b0e5086a9a9dc0c87a8b42c69', '665defd8df5243442ea1ec8e37dec0c7'),
    ('public._ref_montar_sigla(uuid,text,uuid,uuid,uuid,uuid)', '8b6ec6bb734dffef19bdc7dd5b5622be', '60ef45d20768e4bad1e06a91244bbe1e')) AS t(sig, antes, depois)
),
fn_802_v AS (
  SELECT f.sig, f.antes, f.depois, md5(pg_get_functiondef(to_regprocedure(f.sig))) AS vivo FROM fn_802 f
),
dep AS (
  -- (assinatura, md5 esperado na janela, md5 do texto de PRODUCAO DE HOJE quando a funcao ja existe e e DIFERENTE; NULL = nasce nas partes (a)/(c)/(d)/E2 ou nao muda,
  --  md5 de um TEXTO ALTERNATIVO ACEITO = mesma funcao, mesmo comportamento, so outro texto (OK nas 2 rodadas); NULL = nenhum: so o esperado vale)
  -- hoje: os 2 _salvar_produto_*_core sao o ANTES da 999720 (cabecalho da 999720; e2_grade_passo0.sql md5_pre_e = NULL).
  -- alternativo de _seg_exige_pagina: 85eff003... = o texto ORIGINAL da migration 20261101100000_seg_s3a_helper_gates_entrada.sql (com as linhas de comentario
  --   dentro do corpo; e o que a producao tem e o que as guardas da S3 conferem); ee2e3b2e... = o mesmo corpo sem os comentarios (copia local). Nenhuma migration
  --   do Deploy E redefine nem confere o md5 dela (a 999000 so exige que exista).
  SELECT * FROM (VALUES
    ('public._grade_comprado_dono(text,uuid)', '03b53cc325a82bf94da070af5671e03c', NULL, NULL),
    ('public._grade_comprado_travar(uuid[],text,uuid[])', '94c7861e896800225a44483c124ff6ba', NULL, NULL),
    ('public._salvar_produto_acabado_core(uuid,jsonb,jsonb)', '56b6973824abe1deced20d8b023d5442', 'dfe00a468a421b75e84a3c7f092fff24', NULL),
    ('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)', 'bed58cba6d0781a23d6803d4e2163535', 'cdab275333f699b98b7a1380ce780a6e', NULL),
    ('public._obrig_antes(uuid[])', 'c26e4ef12d8d56088a11ee5490c6f2a8', NULL, NULL),
    ('public._obrig_depois(jsonb,boolean)', 'baabe990ac6edee0740b6297526dae42', NULL, NULL),
    ('public._seg_exige_pagina(text[])', 'ee2e3b2e35c272bb2f44791564d9d285', NULL, '85eff0037e61fdecefb46154ac9479d2')) AS t(sig, esperado, hoje, alt)
),
dep_v AS (
  SELECT d.sig, d.esperado, d.hoje, d.alt, md5(pg_get_functiondef(to_regprocedure(d.sig))) AS vivo FROM dep d
),
-- as funcoes da propria (b) (md5 de prosrc, como as pos-condicoes); aceita so o texto DEPOIS
fn_b AS (
  SELECT * FROM (VALUES
    ('801', 'public.fn_seg_loja_fk()', '237c956e02cba88e73a21061bb645993'),
    ('803', 'public.fn_seg_card_com_oc()', 'e4169028baed5fa9e6b615cab54b833c'),
    ('804', 'public.fn_seg_vinculo_origem()', 'e048b0ed4960a76512d31c10ed71bce2'),
    ('804', 'public.fn_seg_oc_card_interno()', 'ec88802f51426f5c940fd26fee9b268b'),
    ('804', 'public.criar_produto_no_card(text,uuid,jsonb)', 'e1bae0436ea2872059ecbd121cf9b579'),
    ('804', 'public._criar_produto_no_card_core(text,uuid,jsonb)', 'c7e94617eff3fae7c9b6f48a7089212a'),
    ('807', 'public.fn_seg_produto_grade_real()', 'bc6964dd039f2d673cf9b0ae9f215930'),
    ('808', 'public.fn_seg_item_recebido_produto()', '07c570067198b3d116ffb0aa3eb5dcbd')) AS t(mig, sig, esperado)
),
fn_b_v AS (
  SELECT f.mig, f.sig, f.esperado, (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure(f.sig)) AS vivo FROM fn_b f
),
pre_dep AS (
  SELECT * FROM (VALUES
    ('public.tenant_module_enabled(text)'), ('public.is_super_admin()'), ('public.get_user_tenant_id()'), ('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)')) AS t(sig)
),
-- ===== 6. informativas =====
inf AS (
  SELECT
    (SELECT count(DISTINCT x.modelo_id) FROM (
        SELECT p.modelo_id FROM public.produtos_acabados p JOIN public.ocs_p_acabado_itens i ON i.produto_acabado_id = p.id JOIN public.ocs_p_acabado o ON o.id = i.oc_id WHERE p.modelo_id IS NOT NULL
        UNION ALL
        SELECT p.modelo_id FROM public.produtos_importados p JOIN public.ocs_importado_itens i ON i.produto_importado_id = p.id JOIN public.ocs_importado o ON o.id = i.oc_id WHERE p.modelo_id IS NOT NULL) x) AS cards_com_oc,
    (SELECT count(*) FROM public.produtos_acabados p WHERE p.modelo_id IS NULL AND EXISTS (SELECT 1 FROM public.ocs_p_acabado_itens i WHERE i.produto_acabado_id = p.id))
      + (SELECT count(*) FROM public.produtos_importados p WHERE p.modelo_id IS NULL AND EXISTS (SELECT 1 FROM public.ocs_importado_itens i WHERE i.produto_importado_id = p.id)) AS prod_oc_sem_card,
    (SELECT count(*) FROM public.produtos_acabados p JOIN public.modelos m ON m.id = p.modelo_id AND m.tenant_id = p.tenant_id WHERE m.origem = 'interno') AS pa_interno,
    (SELECT count(*) FROM public.produtos_importados p JOIN public.modelos m ON m.id = p.modelo_id AND m.tenant_id = p.tenant_id WHERE m.origem = 'interno') AS pi_interno,
    -- _grade_comprado_dono nasce na E2 (999710): chamada so por query_to_xml, guardada por to_regprocedure (sem a funcao o valor e NULL = "n/d", nunca ERROR)
    (SELECT CASE WHEN to_regprocedure('public._grade_comprado_dono(text,uuid)') IS NULL THEN NULL
                 ELSE (xpath('/row/n/text()', query_to_xml('SELECT count(*)::text AS n FROM public.produtos_acabados p WHERE public._grade_comprado_dono(''pa'', p.id) ->> ''estado'' = ''real'' AND NOT EXISTS (SELECT 1 FROM public.ocs_p_acabado_itens i WHERE i.produto_acabado_id = p.id)', false, true, '')))[1]::text::bigint END) AS pa_real_sem_oc,
    (SELECT CASE WHEN to_regprocedure('public._grade_comprado_dono(text,uuid)') IS NULL THEN NULL
                 ELSE (xpath('/row/n/text()', query_to_xml('SELECT count(*)::text AS n FROM public.produtos_importados p WHERE public._grade_comprado_dono(''pi'', p.id) ->> ''estado'' = ''real'' AND NOT EXISTS (SELECT 1 FROM public.ocs_importado_itens i WHERE i.produto_importado_id = p.id)', false, true, '')))[1]::text::bigint END) AS pi_real_sem_oc
),
-- ===== 7. Realtime =====
rt AS (
  SELECT to_regclass('realtime.messages') AS msg, to_regprocedure('realtime.topic()') AS topico,
         to_regclass('realtime.schema_migrations') AS sm, to_regclass('_realtime.tenants') AS tn
),
rt_v AS (
  SELECT r.*,
         (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = r.msg) AS rls,
         (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = r.msg) AS dono,
         (SELECT c.relowner FROM pg_class c WHERE c.oid = r.msg) AS dono_oid,
         (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = to_regnamespace('realtime')) AS pol_esquema,
         (SELECT count(*) FROM pg_policy p WHERE p.polrelid = r.msg) AS pol_msg,
         (SELECT string_agg(p.polname::text, ', ' ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid = r.msg AND p.polname NOT IN ('segb_canal_loja_sel', 'segb_canal_loja_ins')) AS pol_estranhas,
         (SELECT count(*) FROM pg_policy p WHERE p.polrelid = r.msg AND p.polname IN ('segb_canal_loja_sel', 'segb_canal_loja_ins')) AS pol_minhas,
         CASE WHEN r.sm IS NOT NULL AND has_table_privilege(current_user, r.sm, 'SELECT')
              THEN (xpath('/row/v/text()', query_to_xml('SELECT max(version)::text AS v FROM realtime.schema_migrations', false, true, '')))[1]::text END AS versao,
         CASE WHEN r.tn IS NOT NULL AND has_table_privilege(current_user, r.tn, 'SELECT')
              THEN (xpath('/row/v/text()', query_to_xml('SELECT string_agg(DISTINCT private_only::text, '','') AS v FROM _realtime.tenants', false, true, '')))[1]::text END AS private_only,
         (SELECT string_agg(md5(pg_get_functiondef(p.oid)), ',') FROM pg_proc p WHERE p.pronamespace = to_regnamespace('realtime') AND p.proname = 'apply_rls') AS md5_apply_rls,
         -- tabela e particoes (inclui particoes por heranca)
         (SELECT count(*) FROM pg_class c WHERE c.oid = r.msg OR c.oid IN (SELECT i.inhrelid FROM pg_inherits i WHERE i.inhparent = r.msg)) AS n_tabelas_msg,
         (SELECT count(*) FROM pg_class c WHERE (c.oid = r.msg OR c.oid IN (SELECT i.inhrelid FROM pg_inherits i WHERE i.inhparent = r.msg))
             AND (has_table_privilege(current_user, c.oid, 'UPDATE') OR has_table_privilege(current_user, c.oid, 'DELETE') OR has_table_privilege(current_user, c.oid, 'TRUNCATE'))) AS n_tabelas_lock
    FROM rt r
),
-- supautils.policy_grants (Supabase hospedado): o papel do kit (postgres) NAO e membro do dono de realtime.messages, mas a extensao supautils o deixa criar policy
-- nas tabelas reservadas listadas para ele neste ajuste, um JSON {"papel": ["esquema.tabela", ...]}. Leitura segura: so se o ajuste aparece em pg_settings
-- (ajuste que o papel nao pode ler nao aparece la; current_setting daria ERRO), vazio = ausente; JSON invalido (pg_input_is_valid, chamado por query_to_xml:
-- num Postgres sem ela o resultado e falso, nunca ERRO), que nao e objeto, ou sem lista (array) para current_user = falso. Falso continua PARE-RT na linha 707.
rt_pg AS (
  SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_settings s WHERE s.name = 'supautils.policy_grants')
              THEN nullif(btrim(current_setting('supautils.policy_grants', true)), '') END AS bruto
),
rt_pg_v AS (
  SELECT g.bruto,
         CASE WHEN g.bruto IS NULL OR to_regprocedure('pg_catalog.pg_input_is_valid(text,text)') IS NULL THEN false
              ELSE coalesce((xpath('/row/v/text()', query_to_xml(format('SELECT pg_catalog.pg_input_is_valid(%L, %L)::text AS v', g.bruto, 'jsonb'), false, true, '')))[1]::text = 'true', false)
         END AS json_ok
    FROM rt_pg g
),
rt_pg_r AS (
  SELECT v.bruto, v.json_ok,
         -- tudo num CASE so (a conversao ::jsonb so roda depois de json_ok); IS TRUE: nunca NULL
         (CASE WHEN NOT v.json_ok THEN false
               WHEN jsonb_typeof(v.bruto::jsonb) IS DISTINCT FROM 'object' THEN false
               WHEN jsonb_typeof(v.bruto::jsonb -> current_user::text) IS DISTINCT FROM 'array' THEN false
               ELSE (v.bruto::jsonb -> current_user::text) ? 'realtime.messages' END) IS TRUE AS lista_tem
    FROM rt_pg_v v
),
-- ===== 8. aplicacao pela metade =====
marc AS (
  -- (modulo, objeto, existe)
  SELECT '801' AS mod, t.tab || '.' || g.g AS obj, EXISTS (SELECT 1 FROM pg_trigger x WHERE x.tgrelid = to_regclass('public.' || t.tab) AND x.tgname = g.g AND NOT x.tgisinternal) AS existe,
         EXISTS (SELECT 1 FROM pg_trigger x WHERE x.tgrelid = to_regclass('public.' || t.tab) AND x.tgname = g.g AND NOT x.tgisinternal
                   AND x.tgfoid IS DISTINCT FROM to_regprocedure('public.fn_seg_loja_fk()')) AS de_outro
    FROM unnest(ARRAY['modelos', 'produtos_acabados', 'produtos_importados', 'produto_acabado_variantes', 'produto_importado_variantes', 'categorias_produto']) AS t(tab)
   CROSS JOIN (VALUES ('trg_aab_loja_fk_ins'), ('trg_aab_loja_fk_upd')) AS g(g)
  UNION ALL SELECT '801', 'fn_seg_loja_fk()', to_regprocedure('public.fn_seg_loja_fk()') IS NOT NULL, false
  UNION ALL SELECT '803', 'modelos.trg_aac_oc_card_excluir', EXISTS (SELECT 1 FROM pg_trigger x WHERE x.tgrelid = to_regclass('public.modelos') AND x.tgname = 'trg_aac_oc_card_excluir' AND NOT x.tgisinternal),
         EXISTS (SELECT 1 FROM pg_trigger x WHERE x.tgrelid = to_regclass('public.modelos') AND x.tgname = 'trg_aac_oc_card_excluir' AND NOT x.tgisinternal AND x.tgfoid IS DISTINCT FROM to_regprocedure('public.fn_seg_card_com_oc()'))
  UNION ALL SELECT '803', 'fn_seg_card_com_oc()', to_regprocedure('public.fn_seg_card_com_oc()') IS NOT NULL, false
  UNION ALL SELECT '803', 'cards_com_oc(uuid[])', to_regprocedure('public.cards_com_oc(uuid[])') IS NOT NULL, false
  UNION ALL SELECT '804', t.tab || '.' || t.g, EXISTS (SELECT 1 FROM pg_trigger x WHERE x.tgrelid = to_regclass('public.' || t.tab) AND x.tgname = t.g AND NOT x.tgisinternal),
         EXISTS (SELECT 1 FROM pg_trigger x WHERE x.tgrelid = to_regclass('public.' || t.tab) AND x.tgname = t.g AND NOT x.tgisinternal
                   AND x.tgfoid NOT IN (to_regprocedure('public.fn_seg_vinculo_origem()'), to_regprocedure('public.fn_seg_oc_card_interno()')))
    FROM (VALUES ('produtos_acabados', 'trg_aad_vinculo_origem'), ('produtos_importados', 'trg_aad_vinculo_origem'),
                 ('ocs_p_acabado_itens', 'trg_aad_oc_card_interno'), ('ocs_importado_itens', 'trg_aad_oc_card_interno')) AS t(tab, g)
  UNION ALL SELECT '804', f.s, to_regprocedure('public.' || f.s) IS NOT NULL, false
    FROM unnest(ARRAY['fn_seg_vinculo_origem()', 'fn_seg_oc_card_interno()', 'criar_produto_no_card(text,uuid,jsonb)', '_criar_produto_no_card_core(text,uuid,jsonb)']) AS f(s)
  UNION ALL SELECT '805', 'realtime.messages.' || q.n, EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('realtime.messages') AND p.polname = q.n), false
    FROM (VALUES ('segb_canal_loja_sel'), ('segb_canal_loja_ins')) AS q(n)
  UNION ALL SELECT '805', f.s, to_regprocedure('public.' || f.s) IS NOT NULL, false FROM unnest(ARRAY['colab_nomes(uuid[])', '_colab_nomes_core(uuid[])']) AS f(s)
  UNION ALL SELECT '807', t.tab || '.trg_aac_real_produto_excluir', EXISTS (SELECT 1 FROM pg_trigger x WHERE x.tgrelid = to_regclass('public.' || t.tab) AND x.tgname = 'trg_aac_real_produto_excluir' AND NOT x.tgisinternal),
         EXISTS (SELECT 1 FROM pg_trigger x WHERE x.tgrelid = to_regclass('public.' || t.tab) AND x.tgname = 'trg_aac_real_produto_excluir' AND NOT x.tgisinternal
                   AND x.tgfoid IS DISTINCT FROM to_regprocedure('public.fn_seg_produto_grade_real()'))
    FROM (VALUES ('produtos_acabados'), ('produtos_importados')) AS t(tab)
  UNION ALL SELECT '807', 'fn_seg_produto_grade_real()', to_regprocedure('public.fn_seg_produto_grade_real()') IS NOT NULL, false
  -- 802: "existe" = a funcao ja esta no texto DEPOIS
  UNION ALL SELECT '802', v.sig, v.vivo = v.depois, false FROM fn_802_v v
),
mod_estado AS (
  SELECT m.mod, count(*) AS total, count(*) FILTER (WHERE m.existe) AS presentes, count(*) FILTER (WHERE m.de_outro) AS de_outro,
         CASE WHEN count(*) FILTER (WHERE m.existe) = 0 THEN 'ausente' WHEN count(*) FILTER (WHERE m.existe) = count(*) THEN 'completo' ELSE 'PARCIAL' END AS estado
    FROM marc m GROUP BY m.mod
),
chave AS (
  -- viva = UPDATE de modelo_id revogado nas DUAS tabelas; algum = em pelo menos uma; meia = em UMA so (a segb804_chave_viva recusa ate com uma so)
  SELECT x.pa_rev, x.pi_rev, (x.pa_rev AND x.pi_rev) AS viva, (x.pa_rev OR x.pi_rev) AS algum, (x.pa_rev <> x.pi_rev) AS meia
    FROM (SELECT coalesce(NOT has_column_privilege('authenticated', to_regclass('public.produtos_acabados'), 'modelo_id', 'UPDATE'), false) AS pa_rev,
                 coalesce(NOT has_column_privilege('authenticated', to_regclass('public.produtos_importados'), 'modelo_id', 'UPDATE'), false) AS pi_rev) x
),
situacao AS (
  SELECT CASE WHEN (SELECT count(*) FROM mod_estado WHERE estado = 'ausente') = (SELECT count(*) FROM mod_estado) AND NOT (SELECT algum FROM chave) THEN 'ANTES'
              WHEN (SELECT count(*) FROM mod_estado WHERE estado = 'completo') = (SELECT count(*) FROM mod_estado) AND (SELECT count(*) FROM marc WHERE de_outro) = 0 AND NOT (SELECT meia FROM chave) THEN 'DEPOIS'
              ELSE 'MISTO' END AS s
),
-- 999808 (item de OC recebido nao se desliga do produto): FORA da conta de 801..807; funcao + gatilho nas 2 tabelas de itens (a de importado e ocs_importado_itens)
m808 AS (
  SELECT (SELECT count(*) FROM (VALUES ('ocs_p_acabado_itens'), ('ocs_importado_itens')) AS t(tab)
           WHERE EXISTS (SELECT 1 FROM pg_trigger x WHERE x.tgrelid = to_regclass('public.' || t.tab) AND x.tgname = 'trg_aae_item_recebido_produto' AND NOT x.tgisinternal)) AS gat,
         (SELECT count(*) FROM (VALUES ('ocs_p_acabado_itens'), ('ocs_importado_itens')) AS t(tab)
           WHERE EXISTS (SELECT 1 FROM pg_trigger x WHERE x.tgrelid = to_regclass('public.' || t.tab) AND x.tgname = 'trg_aae_item_recebido_produto' AND NOT x.tgisinternal
                           AND x.tgfoid IS DISTINCT FROM to_regprocedure('public.fn_seg_item_recebido_produto()'))) AS de_outro,
         (to_regprocedure('public.fn_seg_item_recebido_produto()') IS NOT NULL) AS tem_fn
),
v808 AS (
  SELECT e.presentes, e.de_outro, e.estado, sit.s AS sit,
         CASE WHEN e.estado = 'PARCIAL' OR e.de_outro > 0 OR (e.presentes > 0 AND sit.s <> 'DEPOIS') OR (e.estado = 'ausente' AND sit.s = 'DEPOIS') THEN 'PARE' ELSE 'OK' END AS e808,
         CASE WHEN e.estado = 'PARCIAL' THEN 'PARCIAL (' || e.presentes || ' de 3 objetos: funcao + 2 gatilhos): a 999808 foi aplicada pela metade'
              WHEN e.de_outro > 0 THEN 'gatilho trg_aae_item_recebido_produto ligado a OUTRA funcao (a migration recusaria)'
              WHEN e.estado = 'completo' AND sit.s = 'DEPOIS' THEN 'completa (funcao + 2 gatilhos)'
              WHEN e.estado = 'completo' THEN 'presente com a (b) 801..807 incompleta (situacao ' || sit.s || ')'
              WHEN sit.s = 'DEPOIS' THEN 'APLICACAO PELA METADE: as 801..807 ja estao e a 999808 NAO (ida interrompida ou volta so da 999808): olhar antes de seguir'
              ELSE 'ausente (normal antes da ida)' END AS txt,
         CASE WHEN e.estado = 'completo' THEN '; 999808 aplicada'
              ELSE '' END AS suf
    FROM (SELECT m.gat + CASE WHEN m.tem_fn THEN 1 ELSE 0 END AS presentes, m.de_outro,
                 CASE WHEN m.gat + CASE WHEN m.tem_fn THEN 1 ELSE 0 END = 0 THEN 'ausente' WHEN m.gat = 2 AND m.tem_fn THEN 'completo' ELSE 'PARCIAL' END AS estado
            FROM m808 m) e, situacao sit
),
-- ===== 9. Storage =====
sto AS (
  SELECT to_regclass('storage.buckets') AS b
),
sto_v AS (
  SELECT CASE WHEN b IS NOT NULL AND has_table_privilege(current_user, b, 'SELECT')
              THEN (xpath('/row/v/text()', query_to_xml('SELECT coalesce(string_agg(id || coalesce('' (limite ''||file_size_limit||'')'', ''''), '', '' ORDER BY id), ''nenhum'') AS v FROM storage.buckets WHERE public', false, true, '')))[1]::text
              ELSE NULL END AS publicos,
         CASE WHEN b IS NOT NULL AND has_table_privilege(current_user, b, 'SELECT')
              THEN (xpath('/row/v/text()', query_to_xml('SELECT count(*)::text AS v FROM storage.buckets', false, true, '')))[1]::text END AS total
    FROM sto
),
-- ===== LINHAS =====
linhas AS (
  -- 1 sem RLS
  SELECT 100 AS ord, '1' AS parte, 'tabelas de public sem RLS' AS item, count(*)::text AS valor, CASE WHEN count(*) FILTER (WHERE n NOT LIKE '\_bkp\_%') > 0 THEN 'PARE' WHEN count(*) = 0 THEN 'OK' ELSE 'INFO' END AS estado FROM sem_rls
  UNION ALL SELECT 1, '-', 'modo da rodada (-v momento=)', m || CASE WHEN antes THEN ' (dias antes: so informativa, NAO libera a ida)' WHEN janela THEN ' (logo antes da ida)' ELSE ' (INVALIDO: so aceita antes ou janela)' END,
         CASE WHEN antes OR janela THEN 'INFO' ELSE 'PARE' END FROM modo
  UNION ALL SELECT 101, '1', 'sem RLS: ' || n, format('~%s linhas; dono=%s; authenticated=%s; anon=%s', CASE WHEN est < 0 THEN 'n/d' ELSE est::text END, dono, g_auth, g_anon),
         CASE WHEN n LIKE '\_bkp\_%' THEN 'INFO' ELSE 'PARE' END FROM sem_rls
  UNION ALL SELECT 110, '1', 'tabelas _bkp_ (todas)', count(*)::text || ' (sem RLS: ' || count(*) FILTER (WHERE NOT rls) || ')', 'INFO' FROM bkp
  UNION ALL SELECT 111, '1', '_bkp_: ' || n, format('~%s linhas; RLS=%s; dono=%s; grants a PUBLIC/anon/authenticated=%s; papel do kit pode mexer=%s', CASE WHEN est < 0 THEN 'n/d' ELSE est::text END, rls, dono, grants, eu_posso),
         CASE WHEN NOT eu_posso OR grant_de_outro THEN 'PARE' ELSE 'OK' END FROM bkp
  UNION ALL SELECT 112, '1', 'sequencias _bkp_*_id_seq', n || ' (com grant a PUBLIC/anon/authenticated: ' || com_grant || '); decisao: sem REVOKE', 'INFO' FROM bkp_seq
  -- 2 modelos, parcelas, modelo_servico_mo
  UNION ALL SELECT 200, '2', 'tabela ' || t.n, CASE WHEN t.oid IS NULL THEN 'AUSENTE' ELSE format('RLS=%s; FORCE=%s; policies=%s', c.relrowsecurity, c.relforcerowsecurity, (SELECT count(*) FROM pg_policy p WHERE p.polrelid = t.oid)) END,
         CASE WHEN t.oid IS NULL THEN 'PARE' WHEN t.n = 'modelo_servico_mo' AND (SELECT count(*) FROM pg_policy p WHERE p.polrelid = t.oid) > 0 THEN 'AVISO' ELSE 'INFO' END
    FROM t3 t LEFT JOIN pg_class c ON c.oid = t.oid
  UNION ALL SELECT 201, '2', 'policy ' || pl.tablename || '.' || pl.policyname,
         format('%s para %s; USING=%s; CHECK=%s', pl.cmd, array_to_string(pl.roles, ','), regexp_replace(coalesce(pl.qual, '-'), '\s+', ' ', 'g'), regexp_replace(coalesce(pl.with_check, '-'), '\s+', ' ', 'g')),
         CASE WHEN pl.tablename = 'modelo_servico_mo' THEN 'AVISO' ELSE 'INFO' END
    FROM pg_policies pl WHERE pl.schemaname = 'public' AND pl.tablename IN ('modelos', 'parcelas', 'modelo_servico_mo')
  UNION ALL SELECT 202, '2', 'modelo_servico_mo com policy', 'a copia derivou: NAO publicar a frase nova de seguranca.md ("fechada, RLS ligada e zero policies")', 'AVISO'
    WHERE EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.modelo_servico_mo'))
  -- 3 ACL dos produtos
  UNION ALL SELECT 300, '3', 'ACL ' || n, CASE WHEN oid IS NULL THEN 'AUSENTE' ELSE format('formato=%s; relacl=%s; attacl(modelo_id/mix_id)=%s', CASE WHEN upd_tabela THEN 'GRANT DE TABELA (UPDATE na tabela inteira)' WHEN upd_coluna_modelo > 0 THEN 'SO GRANT DE COLUNA' ELSE 'SEM UPDATE de modelo_id (chave ja viva?)' END, relacl, attacl) END,
         CASE WHEN oid IS NULL THEN 'PARE' ELSE 'INFO' END FROM prod_acl
  UNION ALL SELECT 301, '3', 'ACL ' || n || ': UPDATE (de tabela ou de modelo_id) dado por OUTRO papel que nao o dono (a chave 999890 so revoga o do dono)',
         CASE WHEN oid IS NULL THEN 'n/a' WHEN upd_de_outro THEN 'SIM: a segb890_pos recusaria; tire esse grant (como o papel que o deu) antes da chave' ELSE 'nao' END,
         CASE WHEN oid IS NOT NULL AND upd_de_outro THEN 'ALERTA' ELSE 'OK' END FROM prod_acl
  -- 4 pares de loja
  UNION ALL SELECT 400, '4', 'pares de loja verificados (esperado 40, fora as 6 proprias)', (SELECT count(*) FROM pares WHERE NOT propria)::text || ' (FK que nao aponta para id: ' || (SELECT count(*) FROM pares WHERE nao_id) || '; as 6 proprias: ' || (SELECT count(*) FROM pares WHERE propria) || ')',
         CASE WHEN (SELECT count(*) FROM pares WHERE NOT propria) <> 40 OR (SELECT count(*) FROM pares WHERE nao_id) > 0 OR (SELECT count(*) FROM pares WHERE propria) <> 6 THEN 'PARE' ELSE 'OK' END
  UNION ALL SELECT 401, '4', 'linhas cruzadas (total nos 40 pares)', coalesce(sum(n), 0)::text, CASE WHEN coalesce(sum(n), 0) > 0 THEN 'PARE' ELSE 'OK' END FROM cruz WHERE NOT propria
  UNION ALL SELECT 402, '4', 'cruzada: ' || tab || '.' || col || ' -> ' || alvo, n::text || ' linhas apontam para cadastro de outra loja ou de loja nula', 'PARE' FROM cruz WHERE NOT propria AND n > 0
  UNION ALL SELECT 403, '4', 'categorias com grupo de outra loja (so categorias_produto.grupo_id)', coalesce((SELECT n FROM cruz WHERE tab = 'categorias_produto' AND col = 'grupo_id'), -1)::text, CASE WHEN coalesce((SELECT n FROM cruz WHERE tab = 'categorias_produto' AND col = 'grupo_id'), -1) = 0 THEN 'OK' ELSE 'PARE' END
  UNION ALL SELECT 410, '4', 'colunas com gatilho proprio (informativo): ' || tab || '.' || col || ' -> ' || alvo, n::text || ' linhas cruzadas', 'INFO' FROM cruz WHERE propria
  UNION ALL SELECT 411, '4', 'gatilhos proprios vivos (segb801_propria_ausente)', count(*)::text || ' de 6', CASE WHEN count(*) = 6 THEN 'OK' ELSE 'PARE' END
    FROM (VALUES ('produtos_acabados', 'trg_pa_modelo_tenant', 'modelo_id'), ('produtos_acabados', 'trg_pa_cat_material_tenant', 'categoria_tecido_id'), ('produtos_acabados', 'trg_pa_cat_material_tenant', 'material_aviamento_id'),
                 ('produtos_importados', 'trg_pi_modelo_tenant', 'modelo_id'), ('produtos_importados', 'trg_pi_cat_material_tenant', 'categoria_tecido_id'), ('produtos_importados', 'trg_pi_cat_material_tenant', 'material_aviamento_id')) AS x(tab, gat, col)
    WHERE EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || x.tab) AND t.tgname = x.gat AND NOT t.tgisinternal AND t.tgenabled = 'O' AND t.tgtype = 23
                    AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = t.tgrelid AND a.attnum = ANY (t.tgattr::int2[]) AND a.attname = x.col))
  -- 5 md5
  UNION ALL SELECT 500, '5', '999802: ' || sig, CASE WHEN vivo IS NULL THEN 'AUSENTE' WHEN vivo = antes THEN 'ANTES (' || left(vivo, 8) || ')' WHEN vivo = depois THEN 'DEPOIS (' || left(vivo, 8) || ')' ELSE 'OUTRO (' || vivo || ')' END,
         CASE WHEN vivo IS NULL OR (vivo <> antes AND vivo <> depois) THEN 'PARE' ELSE 'OK' END FROM fn_802_v
  UNION ALL SELECT 510, '5', 'dependencia: ' || sig,
         CASE WHEN vivo IS NULL THEN 'AUSENTE' || CASE WHEN (SELECT antes FROM modo) THEN ' (rodada ANTES: nasce na E2 ou nas partes (a)/(c)/(d); normal)' ELSE '' END
              WHEN vivo = esperado THEN 'igual ao esperado (' || left(vivo, 8) || ')'
              WHEN vivo = alt THEN 'texto alternativo aceito (' || left(vivo, 8) || '; mesma funcao, so outro texto; esperado ' || left(esperado, 8) || ' tambem vale)'
              WHEN vivo = hoje THEN 'texto de producao de hoje (' || left(vivo, 8) || '); a E2 ainda nao entrou (esperado ' || left(esperado, 8) || ')'
              ELSE 'OUTRO (' || vivo || ', esperado ' || esperado || ')' END,
         CASE WHEN vivo = esperado OR vivo = alt THEN 'OK'
              WHEN (SELECT antes FROM modo) AND (vivo IS NULL OR vivo = hoje) THEN 'INFO'
              ELSE 'PARE' END FROM dep_v
  UNION ALL SELECT 520, '5', 'funcao da (b) ' || mig || ': ' || sig, CASE WHEN vivo IS NULL THEN 'ausente (normal antes da ida)' WHEN vivo = esperado THEN 'DEPOIS (' || left(vivo, 8) || ')' ELSE 'OUTRO (' || vivo || ') = FREIO ou outra frente' END,
         CASE WHEN vivo IS NOT NULL AND vivo <> esperado THEN 'PARE' ELSE 'OK' END FROM fn_b_v
  UNION ALL SELECT 530, '5', 'pre-requisito: ' || sig, CASE WHEN to_regprocedure(sig) IS NULL THEN 'AUSENTE' ELSE 'existe' END, CASE WHEN to_regprocedure(sig) IS NULL THEN 'PARE' ELSE 'OK' END FROM pre_dep
  UNION ALL SELECT 531, '5', 'pre-requisito: tabelas users e user_roles', CASE WHEN to_regclass('public.users') IS NULL OR to_regclass('public.user_roles') IS NULL THEN 'AUSENTE' ELSE 'existem' END,
         CASE WHEN to_regclass('public.users') IS NULL OR to_regclass('public.user_roles') IS NULL THEN 'PARE' ELSE 'OK' END
  -- 6 informativas
  UNION ALL SELECT 600, '6', 'cards com produto em OC (hoje excluiveis; passam a recusar com card_com_oc)', cards_com_oc::text, 'INFO' FROM inf
  UNION ALL SELECT 601, '6', 'produtos em OC sem card', prod_oc_sem_card::text, 'INFO' FROM inf
  UNION ALL SELECT 602, '6', 'produtos ligados a card de origem INTERNO em qualquer estado (PA / PI)', pa_interno || ' / ' || pi_interno || ' (passam a nao entrar em pedido; a linha antiga nao e revalidada)', CASE WHEN pa_interno + pi_interno > 0 THEN 'ALERTA' ELSE 'OK' END FROM inf
  UNION ALL SELECT 603, '6', 'produtos em estado real sem OC (PA / PI; passam a nao excluir)',
         CASE WHEN pa_real_sem_oc IS NULL OR pi_real_sem_oc IS NULL THEN 'n/d (_grade_comprado_dono ainda nao existe: nasce na E2; medir de novo na rodada janela)' ELSE pa_real_sem_oc || ' / ' || pi_real_sem_oc END,
         CASE WHEN pa_real_sem_oc IS NULL OR pi_real_sem_oc IS NULL THEN 'INFO' WHEN pa_real_sem_oc + pi_real_sem_oc > 0 THEN 'INFO' ELSE 'OK' END FROM inf
  -- 7 Realtime
  UNION ALL SELECT 700, '7', 'realtime.messages existe', CASE WHEN msg IS NULL THEN 'NAO' ELSE 'sim' END, CASE WHEN msg IS NULL THEN 'PARE-RT' ELSE 'OK' END FROM rt_v
  UNION ALL SELECT 701, '7', 'realtime.messages com RLS ligada', coalesce(rls::text, 'n/a'), CASE WHEN msg IS NULL OR rls IS NOT TRUE THEN 'PARE-RT' ELSE 'OK' END FROM rt_v
  UNION ALL SELECT 702, '7', 'realtime.topic() existe', CASE WHEN topico IS NULL THEN 'NAO' ELSE 'sim' END, CASE WHEN topico IS NULL THEN 'PARE-RT' ELSE 'OK' END FROM rt_v
  UNION ALL SELECT 703, '7', 'policies no esquema realtime / em realtime.messages / as 2 da (b) (ALERTA = ha policy que nao e da (b): olhar antes)', pol_esquema || ' / ' || pol_msg || ' / ' || pol_minhas, CASE WHEN pol_esquema - pol_minhas <> 0 THEN 'ALERTA' ELSE 'OK' END FROM rt_v
  UNION ALL SELECT 704, '7', 'policy estranha em realtime.messages (segb805_policy_desconhecida)', coalesce(pol_estranhas, 'nenhuma'), CASE WHEN pol_estranhas IS NOT NULL THEN 'PARE-RT' ELSE 'OK' END FROM rt_v
  UNION ALL SELECT 705, '7', 'maior versao de realtime.schema_migrations', coalesce(versao, 'nao legivel'), 'INFO' FROM rt_v
  UNION ALL SELECT 706, '7', 'dono de realtime.messages', coalesce(dono, 'n/a'), 'INFO' FROM rt_v
  UNION ALL SELECT 707, '7', 'papel do kit pode CREATE POLICY em realtime.messages (superusuario, ou membro do dono, ou realtime.messages na sua lista de supautils.policy_grants)',
         CASE WHEN msg IS NULL THEN 'n/a'
              ELSE (SELECT ((p.eu_super OR pg_has_role(current_user, dono_oid, 'USAGE') OR g.lista_tem) IS TRUE)::text
                           || ' (superusuario=' || p.eu_super::text || '; membro do dono=' || pg_has_role(current_user, dono_oid, 'USAGE')::text
                           || '; supautils.policy_grants=' || g.lista_tem::text || ')' FROM papeis p, rt_pg_r g) END,
         -- fail-closed: so OK se a expressao inteira for TRUE (NULL = PARE-RT)
         CASE WHEN msg IS NULL THEN 'PARE-RT'
              WHEN (SELECT (p.eu_super OR pg_has_role(current_user, dono_oid, 'USAGE') OR g.lista_tem) IS TRUE FROM papeis p, rt_pg_r g) THEN 'OK'
              ELSE 'PARE-RT' END FROM rt_v
  UNION ALL SELECT 713, '7', 'realtime.messages na lista de supautils.policy_grants do papel do kit (' || current_user || ')',
         CASE WHEN g.bruto IS NULL THEN 'ausente (ajuste inexistente, vazio ou nao legivel)'
              WHEN NOT g.json_ok THEN 'false (o ajuste nao e JSON valido)'
              ELSE g.lista_tem::text END, 'INFO' FROM rt_pg_r g
  UNION ALL SELECT 708, '7', 'papel do kit pode LOCK TABLE (UPDATE/DELETE/TRUNCATE) na tabela e nas particoes', n_tabelas_lock || ' de ' || n_tabelas_msg, CASE WHEN msg IS NULL OR n_tabelas_lock < n_tabelas_msg THEN 'PARE-RT' ELSE 'OK' END FROM rt_v
  UNION ALL SELECT 709, '7', 'md5 de realtime.apply_rls', coalesce(md5_apply_rls, 'ausente') || ' (copia local: 0335e7b08cfc7e9a188c598586510d32)', CASE WHEN md5_apply_rls IS DISTINCT FROM '0335e7b08cfc7e9a188c598586510d32' THEN 'ALERTA' ELSE 'OK' END FROM rt_v
  UNION ALL SELECT 710, '7', 'private_only de _realtime.tenants', coalesce(private_only, 'nao legivel'), 'INFO' FROM rt_v
  UNION ALL SELECT 711, '7', 'versao do Postgres / search_path do papel do kit',
         current_setting('server_version') || ' / ' || current_setting('search_path')
           || CASE WHEN 'realtime' = ANY (current_schemas(false)) THEN ' (realtime no search_path: o texto da policy perderia o esquema e a pos-condicao da 999805 recusaria; tire-o do search_path do papel do kit)' ELSE ' (a ida compara o texto exato da policy)' END,
         CASE WHEN 'realtime' = ANY (current_schemas(false)) THEN 'PARE-RT' ELSE 'INFO' END
  UNION ALL SELECT 712, '7', 'esquema realtime: USAGE de anon / authenticated (conferir tambem no painel: realtime e _realtime FORA da API exposta)', has_schema_privilege('anon', 'realtime', 'USAGE')::text || ' / ' || has_schema_privilege('authenticated', 'realtime', 'USAGE')::text, 'INFO'
    WHERE EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'realtime')
  -- 8 aplicacao pela metade
  UNION ALL SELECT 800, '8', 'modulo ' || mod, format('%s de %s objetos presentes (%s)', presentes, total, estado), 'INFO' FROM mod_estado
  UNION ALL SELECT 801, '8', 'gatilho de outra frente com o nome da (b): ' || mod || ' ' || obj, 'existe com outra funcao (a migration recusaria)', 'PARE' FROM marc WHERE de_outro
  UNION ALL SELECT 802, '8', 'chave 999890 (UPDATE de modelo_id revogado de authenticated)',
         CASE WHEN (SELECT meia FROM chave) THEN 'PELA METADE (revogado so em ' || CASE WHEN (SELECT pa_rev FROM chave) THEN 'produtos_acabados' ELSE 'produtos_importados' END || '): a segb804_chave_viva recusaria' WHEN (SELECT viva FROM chave) THEN 'VIVA' ELSE 'desligada' END,
         CASE WHEN (SELECT meia FROM chave) THEN 'PARE' ELSE 'INFO' END
  UNION ALL SELECT 803, '8', 'SITUACAO da (b)', s || CASE s WHEN 'ANTES' THEN ' (nada da (b) existe: ponto de partida certo para a 999800)' WHEN 'DEPOIS' THEN ' (as 6 migrations 801..807 ja estao; chave ' || CASE WHEN (SELECT viva FROM chave) THEN 'viva' ELSE 'ainda nao' END || ')'
                    ELSE ' (aplicacao pela metade, FREIO pos-volta, chave viva ou pela metade sem o resto: olhe a lista acima antes de qualquer ida)' END,
         CASE s WHEN 'MISTO' THEN 'PARE' ELSE 'OK' END FROM situacao
  UNION ALL SELECT 804, '8', 'SITUACAO da 999808 (item de OC recebido nao se desliga do produto; fora da conta de 801..807)', txt, e808 FROM v808
  -- 9 Storage
  UNION ALL SELECT 900, '9', 'storage: buckets publicos / total de buckets', coalesce(publicos, 'nao legivel') || ' / ' || coalesce(total, '?'), 'INFO' FROM sto_v
  UNION ALL SELECT 901, '9', 'storage.objects: policies (' || pl.cmd || ')', pl.policyname || ' para ' || array_to_string(pl.roles, ','), 'INFO' FROM pg_policies pl WHERE pl.schemaname = 'storage' AND pl.tablename = 'objects'
),
fim AS (
  SELECT count(*) FILTER (WHERE estado = 'PARE') AS n_pare, count(*) FILTER (WHERE estado = 'PARE-RT') AS n_rt, count(*) FILTER (WHERE estado = 'ALERTA') AS n_alerta,
         count(*) FILTER (WHERE estado = 'AVISO') AS n_aviso,
         count(*) FILTER (WHERE parte = '5' AND item LIKE 'dependencia:%' AND estado = 'INFO') AS n_dep_info,
         -- linha com item, valor ou estado NULO nao entra em nenhuma contagem de cima: defeito do script, trata como PARE
         count(*) FILTER (WHERE item IS NULL OR valor IS NULL OR estado IS NULL) AS n_nulo,
         string_agg(item, '; ' ORDER BY ord, item) FILTER (WHERE estado = 'PARE') AS quais_pare,
         string_agg(item, '; ' ORDER BY ord, item) FILTER (WHERE estado = 'PARE-RT') AS quais_rt
    FROM linhas
)
SELECT parte, item, valor, estado FROM (
  SELECT ord, parte, item, valor, estado FROM linhas
  UNION ALL
  SELECT 9998, '-', 'resumo', format('PARE=%s; PARE-RT=%s; ALERTA=%s; AVISO=%s; situacao=%s', n_pare, n_rt, n_alerta, n_aviso, (SELECT s FROM situacao)), 'INFO' FROM fim
  UNION ALL
  SELECT 9999, '-', 'VEREDITO',
         CASE WHEN n_pare > 0 OR n_nulo > 0 THEN 'PARE (nada de ida): ' || coalesce(quais_pare, '') || CASE WHEN n_nulo > 0 THEN ' [' || n_nulo || ' linha(s) com item, valor ou estado nulo: defeito do script]' ELSE '' END
              WHEN n_rt > 0 THEN 'PARE SO PARA A 999805 E O SITE DA PRESENCA (o resto da (b) segue; decisao do coordenador): ' || quais_rt
              WHEN (SELECT antes FROM modo) THEN 'OK (rodada ANTES, so informativa; NAO libera a ida: repetir com -v momento=janela logo antes da 999800): situacao=' || (SELECT s FROM situacao)
                   || '; dependencias ainda ausentes ou no texto de hoje (INFO)=' || n_dep_info || '; alertas=' || n_alerta || ' para levar ao dono; avisos=' || n_aviso || (SELECT suf FROM v808)
              WHEN (SELECT s FROM situacao) = 'DEPOIS' THEN 'OK: (b) JA APLICADA (alertas=' || n_alerta || ', avisos=' || n_aviso || ')' || (SELECT suf FROM v808)
              ELSE 'OK: PONTO DE PARTIDA CERTO para a 999800 (alertas=' || n_alerta || ' para levar ao dono, avisos=' || n_aviso || ')' END,
         -- rodada ANTES: o veredito so informa (estado INFO, nunca OK), para nenhum portao que olhe so a coluna estado a confundir com a liberacao da ida
         CASE WHEN n_pare > 0 OR n_nulo > 0 THEN 'PARE' WHEN n_rt > 0 THEN 'PARE-RT' WHEN (SELECT antes FROM modo) THEN 'INFO' ELSE 'OK' END
    FROM fim
) z ORDER BY ord, item;
