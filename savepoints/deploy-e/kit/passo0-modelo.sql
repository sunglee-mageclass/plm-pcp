-- DEPLOY E (70º) — PASSO 0 (SÓ LEITURA). ⚠️ O passo0.sql é MONTADO por ./monta-passo0.sh a partir deste modelo + retrato.sql + estados.tsv: edite
-- o modelo (ou regere os estados com ./gerar-estados.sh no banco de ensaio) e rode ./monta-passo0.sh; nunca edite o passo0.sql à mão.
-- Rodado pelo passo0.sh SEMPRE em sessão somente-leitura (PGOPTIONS default_transaction_read_only=on) e numa transação READ ONLY; nada é gravado,
-- nenhuma função/tabela é criada. Saída: linhas "RESULTADO <nome> <valor>" (o shell lê) e "DIFERENCA …" (só quando o banco não casa com nenhum estado).
-- Confere:
--   (1) o 69º no ar (permissão própria do Mural): os 14 wrappers mural_* no texto DEPOIS da 992000, mural_vagas_plano, _auditoria_area da 950000 e a chave
--       690000 LIGADA (_audit_exige_ator = true). O Deploy E não mexe em nenhum deles (conferido: nenhum está no estados.tsv). Falhou = base69 PARE.
--   (2) EM QUE PONTO DA CADEIA o banco está: compara cada objeto que o Deploy E muda (estados.tsv: funções pelo md5 do texto + quem executa, gatilhos,
--       policies, colunas, tabelas, restrições, índices, UPDATE de coluna nos produtos) com o valor esperado em cada posição da cadeia
--       (0 = 69º; 1..33 = depois da n-ésima migration da ida; 34..66 = depois do n-ésimo passo da volta). Exatamente as posições em que TODOS os objetos
--       casam saem em "cadeia_casa". Nenhuma = INESPERADO (as DIFERENCA mostram os objetos que divergem da posição mais próxima).
--   (3) a 999800 (fora da cadeia): tabelas _bkp_* sem RLS ou com grant a PUBLIC/anon/authenticated.
--   (4) o acerto da E2 (dado, não catálogo): quantas linhas "acerta" a lista ainda tem e quantas linhas a tabela de backup do acerto guarda.
--   (5) informativos: contagens (a ida PARA se modelos/produtos/audit_log diminuírem), atividade (horário calmo) e quem cita kanban_transicoes
--       (o _down_drop da 460000 recusa enquanto alguma função citar a tabela: só informa).
\set ON_ERROR_STOP 1
BEGIN TRANSACTION READ ONLY;
SET LOCAL search_path TO "$user", public, extensions;

-- (1) 69º -----------------------------------------------------------------------------------------------------------------------------------------
WITH f(sig, esperado) AS (VALUES
  ('public.mural_cancelar_troca(uuid)', '4b089f1abe281370d71924d6be4b9657'),
  ('public.mural_confirmar_resultado_troca(uuid)', '2012e8c370fa877658f11f53d68cea47'),
  ('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', 'd5599311aae4edff2d619808a59db4c9'),
  ('public.mural_decidir_troca(uuid,boolean,text)', '41ea104766648d92a5058c9809d07221'),
  ('public.mural_excluir_adesivo(uuid)', '56612b4875043b3fb27568a835e82562'),
  ('public.mural_excluir_vaga(uuid)', '9c316b8bb24143f44911cb68f4b3f21d'),
  ('public.mural_limpar_aparencia(uuid,uuid,text,integer)', '33edeaf324ab125847a9fc92b4aced28'),
  ('public.mural_pedir_troca(uuid,uuid,uuid,text,text)', '25beaf1f03675881ceff2ea64fe3eaa7'),
  ('public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)', 'a667f71c5f574bb04aaf464f49ac00d8'),
  ('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', 'ea9fc71b57b41f45edcb6f2b070971dd'),
  ('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)', '2b5bbc7644b16ffaaad679424ea5869f'),
  ('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)', '6db64b5072c7714cb13deb7944713cc1'),
  ('public.mural_vaga_concluir(uuid,uuid)', 'f74174a53aea9ed04616069b766c8079'),
  ('public.mural_vaga_virar_card(uuid,uuid)', 'ae98ee11bb4779783a30b4bbed9406e1'),
  ('public.mural_vagas_plano(uuid,uuid)', 'a4d0f6175038f8cd0f4b64d03c23be3e'),
  ('public._auditoria_area(text)', '4d0254b7752424a01a8c9d5292fc5e11'),
  ('public._audit_exige_ator()', 'fafd37b7ffdfbeccd2c04fb39a207c9a')),
v AS (SELECT sig, esperado, CASE WHEN to_regprocedure(sig) IS NULL THEN 'ausente' ELSE md5(pg_get_functiondef(to_regprocedure(sig))) END AS vivo FROM f),
falhas AS (SELECT string_agg(replace(split_part(sig, '(', 1), 'public.', '') || '(vivo=' || left(vivo, 8) || ')', ';' ORDER BY sig) AS l FROM v WHERE vivo IS DISTINCT FROM esperado)
SELECT 'RESULTADO base69_falhas ' || coalesce((SELECT l FROM falhas), 'nenhuma');
-- a chave 690000 tem de estar LIGADA (só chama a função se o texto for o conhecido)
SELECT 'RESULTADO base69_690000 ' || CASE WHEN md5(pg_get_functiondef(to_regprocedure('public._audit_exige_ator()'))) = 'fafd37b7ffdfbeccd2c04fb39a207c9a'
                                           THEN CASE WHEN public._audit_exige_ator() THEN 'LIGADA' ELSE 'DESLIGADA' END ELSE 'TEXTO_DESCONHECIDO' END
 WHERE to_regprocedure('public._audit_exige_ator()') IS NOT NULL
UNION ALL SELECT 'RESULTADO base69_690000 AUSENTE' WHERE to_regprocedure('public._audit_exige_ator()') IS NULL;

-- (2) posição na cadeia ---------------------------------------------------------------------------------------------------------------------------
WITH ret(k, v) AS (
--@@RETRATO@@
),
est(k, de, ate, v) AS (VALUES
--@@ESTADOS@@
),
chaves AS (SELECT DISTINCT k FROM est),
vivo AS (SELECT c.k, coalesce(r.v, 'AUSENTE') AS v FROM chaves c LEFT JOIN ret r ON r.k = c.k),
pos AS (SELECT generate_series(0, --@@MAXPOS@@) AS i),
casa AS (SELECT p.i, count(*) AS n_ok FROM pos p JOIN est e ON p.i BETWEEN e.de AND e.ate JOIN vivo w ON w.k = e.k AND w.v = e.v GROUP BY p.i),
falta AS (SELECT p.i, (SELECT count(*) FROM chaves) - coalesce(c.n_ok, 0) AS n FROM pos p LEFT JOIN casa c ON c.i = p.i),
melhor AS (SELECT i, n FROM falta ORDER BY n, i LIMIT 1),
dif AS (
  SELECT w.k, w.v AS vivo, e.v AS esperado
    FROM vivo w JOIN est e ON e.k = w.k JOIN melhor m ON m.i BETWEEN e.de AND e.ate
   WHERE m.n > 0 AND w.v IS DISTINCT FROM e.v)
SELECT 'RESULTADO objetos_do_deploy ' || (SELECT count(*) FROM chaves)
UNION ALL SELECT 'RESULTADO cadeia_casa ' || coalesce((SELECT string_agg(i::text, ',' ORDER BY i) FROM falta WHERE n = 0), 'nenhuma')
UNION ALL SELECT 'RESULTADO cadeia_mais_perto ' || (SELECT i || ':' || n FROM melhor)
UNION ALL (SELECT 'DIFERENCA ' || replace(k, ' ', '_') || ' vivo=' || replace(vivo, ' ', '_') || ' esperado=' || replace(esperado, ' ', '_') FROM dif ORDER BY k LIMIT 30);

-- (3) a 999800 ------------------------------------------------------------------------------------------------------------------------------------
SELECT 'RESULTADO bkp_tabelas ' || count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND c.relname LIKE '\_bkp\_%'
UNION ALL
SELECT 'RESULTADO bkp_sem_rls ' || count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND c.relname LIKE '\_bkp\_%' AND NOT c.relrowsecurity
UNION ALL
SELECT 'RESULTADO bkp_com_grant ' || count(DISTINCT c.oid) FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) x
 WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND c.relname LIKE '\_bkp\_%'
   AND (x.grantee = 0 OR x.grantee IN (SELECT o.oid FROM pg_roles o WHERE o.rolname IN ('anon', 'authenticated')))
UNION ALL
SELECT 'RESULTADO tabelas_sem_rls_fora_bkp ' || count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND c.relname NOT LIKE '\_bkp\_%' AND NOT c.relrowsecurity;

-- (4) acerto da E2 (só leitura; a lista é "só leitura" pelo cabeçalho da 999760; chamada por query_to_xml para não falhar antes dela existir) -----------
WITH ex AS (SELECT to_regprocedure('public._e2_grade_acerto_lista()') IS NOT NULL AS tem_lista, to_regclass('public._bkp_e2_grade_acerto') IS NOT NULL AS tem_bkp)
SELECT 'RESULTADO acerto_pendente ' || CASE WHEN tem_lista THEN (xpath('/table/row/n/text()', query_to_xml('SELECT count(*) AS n FROM public._e2_grade_acerto_lista() WHERE acao = ''acerta''', false, false, '')))[1]::text ELSE 'AUSENTE' END FROM ex
UNION ALL
SELECT 'RESULTADO acerto_pulados ' || CASE WHEN tem_lista THEN (xpath('/table/row/n/text()', query_to_xml('SELECT count(*) AS n FROM public._e2_grade_acerto_lista() WHERE acao <> ''acerta''', false, false, '')))[1]::text ELSE 'AUSENTE' END FROM ex
UNION ALL
SELECT 'RESULTADO acerto_bkp_linhas ' || CASE WHEN tem_bkp THEN (xpath('/table/row/n/text()', query_to_xml('SELECT count(*) AS n FROM public._bkp_e2_grade_acerto', false, false, '')))[1]::text ELSE 'AUSENTE' END FROM ex;

-- (5) informativos --------------------------------------------------------------------------------------------------------------------------------
SELECT 'RESULTADO lojas ' || (SELECT count(*) FROM public.tenants)
UNION ALL SELECT 'RESULTADO modelos ' || (SELECT count(*) FROM public.modelos)
UNION ALL SELECT 'RESULTADO produtos_acabados ' || (SELECT count(*) FROM public.produtos_acabados)
UNION ALL SELECT 'RESULTADO produtos_importados ' || (SELECT count(*) FROM public.produtos_importados)
UNION ALL SELECT 'RESULTADO ocs_p_acabado_itens ' || (SELECT count(*) FROM public.ocs_p_acabado_itens)
UNION ALL SELECT 'RESULTADO ocs_importado_itens ' || (SELECT count(*) FROM public.ocs_importado_itens)
UNION ALL SELECT 'RESULTADO audit_log ' || (SELECT count(*) FROM public.audit_log)
UNION ALL SELECT 'RESULTADO consultas_ativas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid())
UNION ALL SELECT 'RESULTADO transacoes_longas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid())
UNION ALL SELECT 'RESULTADO conexoes_abertas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database())
UNION ALL SELECT 'RESULTADO auditoria_15min ' || (SELECT count(*) FROM public.audit_log WHERE created_at > now() - interval '15 minutes')
UNION ALL SELECT 'RESULTADO auditoria_1h ' || (SELECT count(*) FROM public.audit_log WHERE created_at > now() - interval '1 hour')
UNION ALL SELECT 'RESULTADO corvo460_citam_kanban_transicoes ' || coalesce((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p
                   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.prosrc ~ 'kanban_transicoes'), 'nenhuma');
COMMIT;
