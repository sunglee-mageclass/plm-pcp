-- DEPLOY F (71º) — PASSO 0 (SÓ LEITURA). ⚠️ O passo0.sql é MONTADO por ./monta-passo0.sh a partir deste modelo + retrato.sql + estados.tsv + base70.tsv: edite
-- o modelo (ou regere os estados com ./gerar-estados.sh no banco de ensaio) e rode ./monta-passo0.sh; nunca edite o passo0.sql à mão.
-- Rodado pelo passo0.sh SEMPRE em sessão somente-leitura (PGOPTIONS default_transaction_read_only=on) e numa transação READ ONLY; nada é gravado,
-- nenhuma função/tabela é criada. Saída: linhas "RESULTADO <nome> <valor>" (o shell lê), "DIFERENCA …"/"DIFERENCA70 …" e "LISTA …".
-- Confere (os md5 e as contagens vêm de deploys-e-volta.md, "Deploy F (71º)" e "A 999930", e de revisao-forte-F-inteiro.md, "O que o KIT 71º precisa conferir"):
--   (1) EM QUE PONTO DA CADEIA o banco está (4 migrations; 0 = 70º, 1..4 ida, 5..8 volta): cada objeto que o F muda (estados.tsv: funções pelo md5 do texto + quem
--       executa, gatilhos, policies, colunas, tabelas, restrições, índices, publicação e as 2 CONTAGENS `cnt`) contra o valor esperado em cada posição.
--       Nenhuma posição = INESPERADO (as DIFERENCA mostram o que diverge da posição mais próxima). Estado parcial ou md5 desconhecido = PARE.
--   (2) o 70º INTEIRO (base70): os objetos que a cadeia do 70º mudou, fora os que o F também muda, no valor da posição final do 70º (a posição 33 do estados.tsv do kit
--       do 70º; o kit do 70º só chegava a POS-CHAVE casando essa posição, então ela já foi conferida em produção). Falha = o 70º NÃO está inteiro: PARE.
--   (3) o md5 das 9 funções que o F redefine (7 da 999930 + salvar_config_loja + _auditoria_numjson_ok), em ordem de risco: ANTES ou DEPOIS; outro = PARE.
--   (4) o md5 das funções que o F CHAMA ou cujas escritas disparam os gatilhos, sem redefini-las: PARE (texto único ou 2 textos aceitos), LER (_desmarcar_cq_core: a única
--       saída da trava; md5 diferente = alguém LÊ o texto antes de seguir) e AVISO (a produção pode ter comentário diferente).
--   (5) locale do banco (os 7 valores) e papéis da publicação supabase_realtime; (6) divergência "Acessório" (só INFO); (7) segurança (anon, RLS, privilégios da tabela nova).
--   (8) informativos: contagens (a ida PARA se modelos ou audit_log diminuírem), atividade (horário calmo).
-- ⚠️ CONTRATO DE SAÍDA: o passo0.sh decide o portão lendo as linhas RESULTADO/DIFERENCA/DIFERENCA70/LISTA. TODO texto livre (nome da loja, REF, nome do grupo,
-- SQLERRM, papel, locale) passa por regexp_replace(..., '[[:cntrl:]]', ' ', 'g') ANTES de entrar numa linha: um \n dentro do texto forjaria uma linha de controle
-- (ex.: "\nRESULTADO situacao POS-IDA"). O passo0.sh ainda recusa chave RESULTADO repetida e as chaves situacao/posicao/direcao/m<chave> vindas do SQL.
\set ON_ERROR_STOP 1
BEGIN TRANSACTION READ ONLY;
SET LOCAL search_path TO "$user", public, extensions;

-- (1) posição na cadeia + (2) o 70º inteiro -------------------------------------------------------------------------------------------------------
WITH ret(k, v) AS (
  -- funções de public: texto (md5) + quem executa (anon, authenticated) + SECURITY DEFINER
  SELECT 'fn ' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS k,
         md5(pg_get_functiondef(p.oid)) || ' a' || has_function_privilege('anon', p.oid, 'EXECUTE')::int || 'u' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::int AS v
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
  UNION ALL
  -- gatilhos (não internos) de tabelas de public
  SELECT 'trg ' || c.relname || ' ' || t.tgname, md5(pg_get_triggerdef(t.oid)) || ' ' || t.tgenabled::text
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND NOT t.tgisinternal
  UNION ALL
  -- policies de public, realtime e storage (a 999805 cria policies em realtime.messages)
  SELECT 'pol ' || schemaname || '.' || tablename || ' ' || policyname,
         md5(cmd || '|' || permissive || '|' || roles::text || '|' || coalesce(qual, '') || '|' || coalesce(with_check, ''))
    FROM pg_policies WHERE schemaname IN ('public', 'realtime', 'storage')
  UNION ALL
  -- tabelas de public: tipo, RLS, FORCE (RLS das _bkp_* fora da conta)
  SELECT 'tab ' || c.relname,
         c.relkind::text || CASE WHEN c.relname LIKE '\_bkp\_%' THEN ' rls-fora' ELSE ' rls' || c.relrowsecurity::int || ' force' || c.relforcerowsecurity::int END
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm')
  UNION ALL
  -- RLS de realtime.messages (a 999805 depende dela; nunca muda, mas fica no retrato)
  SELECT 'tab realtime.' || c.relname, c.relkind::text || ' rls' || c.relrowsecurity::int
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'realtime' AND c.relname = 'messages'
  UNION ALL
  -- colunas de public (tipo, NOT NULL, md5 do DEFAULT)
  SELECT 'col ' || c.relname || '.' || a.attname,
         format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN ' nn' ELSE '' END || ' d' || coalesce(md5(pg_get_expr(d.adbin, d.adrelid)), '-')
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
  UNION ALL
  -- restrições (CHECK, FK, UNIQUE, PK) de public
  SELECT 'con ' || c.relname || ' ' || o.conname, md5(pg_get_constraintdef(o.oid))
    FROM pg_constraint o JOIN pg_class c ON c.oid = o.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
  UNION ALL
  -- índices de public
  SELECT 'idx ' || i.relname, md5(pg_get_indexdef(i.oid))
    FROM pg_class i JOIN pg_namespace n ON n.oid = i.relnamespace
   WHERE n.nspname = 'public' AND i.relkind IN ('i', 'I')
  UNION ALL
  -- privilégios de TABELA de anon/authenticated (fora as _bkp_*, que a 999800 fecha sem volta)
  SELECT 'tacl ' || c.relname,
         'a' || has_table_privilege('anon', c.oid, 'SELECT')::int || has_table_privilege('anon', c.oid, 'INSERT')::int || has_table_privilege('anon', c.oid, 'UPDATE')::int || has_table_privilege('anon', c.oid, 'DELETE')::int
         || ' u' || has_table_privilege('authenticated', c.oid, 'SELECT')::int || has_table_privilege('authenticated', c.oid, 'INSERT')::int || has_table_privilege('authenticated', c.oid, 'UPDATE')::int || has_table_privilege('authenticated', c.oid, 'DELETE')::int
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v') AND c.relname NOT LIKE '\_bkp\_%'
  UNION ALL
  -- UPDATE por COLUNA de authenticated nos produtos (é o que a chave 999890 tira em modelo_id)
  SELECT 'cacl ' || c.relname || '.' || a.attname, 'u' || has_column_privilege('authenticated', c.oid, a.attnum, 'UPDATE')::int
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname IN ('produtos_acabados', 'produtos_importados') AND a.attnum > 0 AND NOT a.attisdropped
  UNION ALL
  -- tabelas de public na publicação do Realtime
  SELECT 'pub ' || pubname || ' ' || tablename, 'sim' FROM pg_publication_tables WHERE schemaname = 'public'
  UNION ALL
  -- definição das views de public
  SELECT 'view ' || c.relname, md5(pg_get_viewdef(c.oid))
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm')
  UNION ALL
  -- CONTAGENS da regra (deploys-e-volta.md, Deploy F, requisito 6 e "A 999930"): objetos da frente do CQ do PCP (tabela+índices / funções / gatilhos / colunas de tenant_config /
  -- policies / publicação) e objetos da trava (funções / gatilhos). Pegam objeto SOBRANDO com o nome da frente que nenhuma outra linha do retrato lista.
  SELECT 'cnt frente_cq_pcp',
         (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'producao\_cq\_pcp%')::text
         || '/' || (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('_producao_cq_pcp_unico','_salvar_cq_pcp_core','salvar_cq_pcp','_reabrir_cq_pcp_core','reabrir_cq_pcp','fn_rebaixa_cq_pcp'))::text
         || '/' || (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND (t.tgname LIKE 'trg\_rebaixa\_cq\_pcp%' OR t.tgname = 'trg_producao_cq_pcp_unico' OR t.tgrelid = to_regclass('public.producao_cq_pcp')))::text
         || '/' || (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname LIKE 'cq\_pcp\_%' AND NOT attisdropped)::text
         || '/' || (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'producao_cq_pcp')::text
         || '/' || (SELECT count(*) FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'producao_cq_pcp')::text
  UNION ALL
  SELECT 'cnt exp_trava',
         (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('_exp_recebimento_confirmado_origem','_exp_recebimento_confirmado','_exp_trava_exigir','_exp_pre_finalizado','_exp_explosao_retrato','fn_exp_trava_servico','fn_exp_trava_origem','fn_exp_trava_devolucao','fn_exp_trava_modelo_etiquetas'))::text
         || '/' || (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname LIKE 'trg\_zz\_exp\_trava\_%')::text
),
est(k, de, ate, v) AS (VALUES
  ('cnt exp_trava', 0, 3, '0/0'),
  ('cnt exp_trava', 4, 8, '9/4'),
  ('cnt frente_cq_pcp', 0, 0, '0/0/0/0/0/0'),
  ('cnt frente_cq_pcp', 1, 2, '4/5/4/4/1/1'),
  ('cnt frente_cq_pcp', 3, 8, '4/6/9/4/1/1'),
  ('col producao_cq_pcp.confirmado_em', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.confirmado_em', 1, 8, 'timestamp with time zone d-'),
  ('col producao_cq_pcp.confirmado_por', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.confirmado_por', 1, 8, 'uuid d-'),
  ('col producao_cq_pcp.confirmado_por_nome', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.confirmado_por_nome', 1, 8, 'text d-'),
  ('col producao_cq_pcp.created_at', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.created_at', 1, 8, 'timestamp with time zone nn d75230039beb12ce952f24927f2bfa2f2'),
  ('col producao_cq_pcp.id', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.id', 1, 8, 'uuid nn df3b72bb359a50b640590970a2ab8e514'),
  ('col producao_cq_pcp.linhas', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.linhas', 1, 8, 'jsonb nn d8b4b2df56ad0773943ef9179742da01b'),
  ('col producao_cq_pcp.modelo_id', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.modelo_id', 1, 8, 'uuid nn d-'),
  ('col producao_cq_pcp.reaberto_em', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.reaberto_em', 1, 8, 'timestamp with time zone d-'),
  ('col producao_cq_pcp.reaberto_por', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.reaberto_por', 1, 8, 'uuid d-'),
  ('col producao_cq_pcp.reaberto_por_nome', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.reaberto_por_nome', 1, 8, 'text d-'),
  ('col producao_cq_pcp.rev', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.rev', 1, 8, 'integer nn dc4ca4238a0b923820dcc509a6f75849b'),
  ('col producao_cq_pcp.status', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.status', 1, 8, 'text nn d85e7ecefbbe9ebbfada935e281b6316b'),
  ('col producao_cq_pcp.tenant_id', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.tenant_id', 1, 8, 'uuid nn d-'),
  ('col producao_cq_pcp.updated_at', 0, 0, 'AUSENTE'),
  ('col producao_cq_pcp.updated_at', 1, 8, 'timestamp with time zone nn d75230039beb12ce952f24927f2bfa2f2'),
  ('col tenant_config.cq_pcp_acessorios', 0, 0, 'AUSENTE'),
  ('col tenant_config.cq_pcp_acessorios', 1, 8, 'boolean nn d68934a3e9455fa72420237eb05902327'),
  ('col tenant_config.cq_pcp_pa', 0, 0, 'AUSENTE'),
  ('col tenant_config.cq_pcp_pa', 1, 8, 'boolean nn db326b5062b2f0e69046810717534cb09'),
  ('col tenant_config.cq_pcp_pi', 0, 0, 'AUSENTE'),
  ('col tenant_config.cq_pcp_pi', 1, 8, 'boolean nn db326b5062b2f0e69046810717534cb09'),
  ('col tenant_config.cq_pcp_pp', 0, 0, 'AUSENTE'),
  ('col tenant_config.cq_pcp_pp', 1, 8, 'boolean nn db326b5062b2f0e69046810717534cb09'),
  ('con producao_cq_pcp producao_cq_pcp_modelo_id_fkey', 0, 0, 'AUSENTE'),
  ('con producao_cq_pcp producao_cq_pcp_modelo_id_fkey', 1, 8, 'e77e35e2d98dd91c511d435ee1ffa79d'),
  ('con producao_cq_pcp producao_cq_pcp_pkey', 0, 0, 'AUSENTE'),
  ('con producao_cq_pcp producao_cq_pcp_pkey', 1, 8, '4c6419b3704337bbfe50f018842a9ad3'),
  ('con producao_cq_pcp producao_cq_pcp_status_check', 0, 0, 'AUSENTE'),
  ('con producao_cq_pcp producao_cq_pcp_status_check', 1, 8, '99fd8e3c2fbf2453c573872533a29c8e'),
  ('con producao_cq_pcp producao_cq_pcp_tenant_id_fkey', 0, 0, 'AUSENTE'),
  ('con producao_cq_pcp producao_cq_pcp_tenant_id_fkey', 1, 8, '6640173aadc2390c2c2c19d76af2a4f2'),
  ('fn public._auditoria_numjson_ok(_tabela text, _chave text)', 0, 1, '9f2df31547925d63339f9a6c07c6f309 a0u0'),
  ('fn public._auditoria_numjson_ok(_tabela text, _chave text)', 2, 6, '0562e18ff1e07b580e26f0fa6b83721f a0u0'),
  ('fn public._auditoria_numjson_ok(_tabela text, _chave text)', 7, 8, '9f2df31547925d63339f9a6c07c6f309 a0u0'),
  ('fn public._exp_explosao_retrato(_modelo_id uuid)', 0, 3, 'AUSENTE'),
  ('fn public._exp_explosao_retrato(_modelo_id uuid)', 4, 8, '085e667ea022ba1f8eba489db2ad778f a0u0'),
  ('fn public._exp_pre_finalizado(_cad_id uuid)', 0, 3, 'AUSENTE'),
  ('fn public._exp_pre_finalizado(_cad_id uuid)', 4, 8, 'a4aa46ed1655062c1d5357ce7a7f3939 a0u0'),
  ('fn public._exp_recebimento_confirmado(_cad_id uuid)', 0, 3, 'AUSENTE'),
  ('fn public._exp_recebimento_confirmado(_cad_id uuid)', 4, 8, '65ab9d9c61926309322768c8827fb248 a0u0'),
  ('fn public._exp_recebimento_confirmado_origem(_cad_id uuid, _origem text)', 0, 3, 'AUSENTE'),
  ('fn public._exp_recebimento_confirmado_origem(_cad_id uuid, _origem text)', 4, 8, '58beddd1940403be95449d803ea38e4c a0u0'),
  ('fn public._exp_trava_exigir(_cad_id uuid)', 0, 3, 'AUSENTE'),
  ('fn public._exp_trava_exigir(_cad_id uuid)', 4, 4, '2178200d3c0f53ad3a010f10db0e0965 a0u0'),
  ('fn public._exp_trava_exigir(_cad_id uuid)', 5, 8, '0494e9904fbcca6ffcb07497d0b65d9b a0u0'),
  ('fn public._explosao_check_rev(_cad_id uuid, _rev_base integer)', 0, 3, '8ebef8fdeafdc55fcb6d8616cd9b58c7 a0u0'),
  ('fn public._explosao_check_rev(_cad_id uuid, _rev_base integer)', 4, 4, '1bd0939e819ce56b20e0293c0c0fff41 a0u0'),
  ('fn public._explosao_check_rev(_cad_id uuid, _rev_base integer)', 5, 8, '8ebef8fdeafdc55fcb6d8616cd9b58c7 a0u0'),
  ('fn public._producao_cq_pcp_unico()', 0, 0, 'AUSENTE'),
  ('fn public._producao_cq_pcp_unico()', 1, 7, '0a47dc9977d09aace2796fbf7cfccbca a0u0'),
  ('fn public._producao_cq_pcp_unico()', 8, 8, '31b6629e64d3feb9446ffe50829a1724 a0u0'),
  ('fn public._reabrir_cq_pcp_core(_tenant uuid, _modelo_id uuid, _rev_base integer)', 0, 0, 'AUSENTE'),
  ('fn public._reabrir_cq_pcp_core(_tenant uuid, _modelo_id uuid, _rev_base integer)', 1, 7, '3a4994f8cb0bb8d8c30521336a7ecf11 a0u0'),
  ('fn public._reabrir_cq_pcp_core(_tenant uuid, _modelo_id uuid, _rev_base integer)', 8, 8, '1ff27f139ae507006f49d421659b4c54 a0u0'),
  ('fn public._salvar_cq_pcp_core(_tenant uuid, _modelo_id uuid, _linhas jsonb, _confirmar boolean, _rev_base integer)', 0, 0, 'AUSENTE'),
  ('fn public._salvar_cq_pcp_core(_tenant uuid, _modelo_id uuid, _linhas jsonb, _confirmar boolean, _rev_base integer)', 1, 7, '9a3668fb0ad341b6dc49f7edaf3aabcd a0u0'),
  ('fn public._salvar_cq_pcp_core(_tenant uuid, _modelo_id uuid, _linhas jsonb, _confirmar boolean, _rev_base integer)', 8, 8, 'ca945594a5d961e0743563fc0515f872 a0u0'),
  ('fn public.aplicar_simulacao_modelo(_modelo_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)', 0, 3, '6c8c12d01dcc19b38c2a81c25c895c45 a0u1'),
  ('fn public.aplicar_simulacao_modelo(_modelo_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)', 4, 4, 'ccb7fcd2da333d659ed5aaa910081c43 a0u1'),
  ('fn public.aplicar_simulacao_modelo(_modelo_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)', 5, 8, '6c8c12d01dcc19b38c2a81c25c895c45 a0u1'),
  ('fn public.fn_exp_trava_devolucao()', 0, 3, 'AUSENTE'),
  ('fn public.fn_exp_trava_devolucao()', 4, 4, '2b31e4aa78a12595ffe26bf3c9dc1e7c a0u0'),
  ('fn public.fn_exp_trava_devolucao()', 5, 8, '873153c64011cceee12e2af91af18cf9 a0u0'),
  ('fn public.fn_exp_trava_modelo_etiquetas()', 0, 3, 'AUSENTE'),
  ('fn public.fn_exp_trava_modelo_etiquetas()', 4, 4, 'a4983f012c4b4240e17c9661ec6bcf92 a0u0'),
  ('fn public.fn_exp_trava_modelo_etiquetas()', 5, 8, '5556c47548ddb903a69ee9ed1f296cc6 a0u0'),
  ('fn public.fn_exp_trava_origem()', 0, 3, 'AUSENTE'),
  ('fn public.fn_exp_trava_origem()', 4, 4, 'ecdf55da2a3749234a2e73b4a508b6ca a0u0'),
  ('fn public.fn_exp_trava_origem()', 5, 8, '390b298625c9051c7cac20cdb6b81747 a0u0'),
  ('fn public.fn_exp_trava_servico()', 0, 3, 'AUSENTE'),
  ('fn public.fn_exp_trava_servico()', 4, 4, '2d851747dc2690a3ec146203be7ce557 a0u0'),
  ('fn public.fn_exp_trava_servico()', 5, 8, '8691626bedca81cf94f26edf42fb9092 a0u0'),
  ('fn public.fn_rebaixa_cq_pcp()', 0, 2, 'AUSENTE'),
  ('fn public.fn_rebaixa_cq_pcp()', 3, 5, '34aed4bbf3faa3a5d53883f14244f6d8 a0u0'),
  ('fn public.fn_rebaixa_cq_pcp()', 6, 8, 'a781e5ec49435577d61dac26d00c3e14 a0u0'),
  ('fn public.reabrir_cq_pcp(_modelo_id uuid, _rev_base integer)', 0, 0, 'AUSENTE'),
  ('fn public.reabrir_cq_pcp(_modelo_id uuid, _rev_base integer)', 1, 7, '92ac1a3fb5e51730679a934e49346af9 a0u1'),
  ('fn public.reabrir_cq_pcp(_modelo_id uuid, _rev_base integer)', 8, 8, 'b9f4065e687ce2ea4d5a86981a76b8ad a0u1'),
  ('fn public.reverter_corte_tecido(_cad_id uuid)', 0, 3, '4d396d24df2de754981e39eac12a64ac a0u1'),
  ('fn public.reverter_corte_tecido(_cad_id uuid)', 4, 4, 'e9b3a66b51f9577375ae8ea3bfb61e1b a0u1'),
  ('fn public.reverter_corte_tecido(_cad_id uuid)', 5, 8, '4d396d24df2de754981e39eac12a64ac a0u1'),
  ('fn public.salvar_cad_completo(_modelo_id uuid, _tecidos jsonb, _grades jsonb, _aviamentos jsonb, _etiquetas jsonb, _proporcoes jsonb, _observacoes_molde text, _data_previsao_corte date)', 0, 3, 'eba98c3bed577eedfdb5aad91a8a9b50 a0u1'),
  ('fn public.salvar_cad_completo(_modelo_id uuid, _tecidos jsonb, _grades jsonb, _aviamentos jsonb, _etiquetas jsonb, _proporcoes jsonb, _observacoes_molde text, _data_previsao_corte date)', 4, 4, '88d3b04bbe4202faa879cbf067e0f06e a0u1'),
  ('fn public.salvar_cad_completo(_modelo_id uuid, _tecidos jsonb, _grades jsonb, _aviamentos jsonb, _etiquetas jsonb, _proporcoes jsonb, _observacoes_molde text, _data_previsao_corte date)', 5, 8, 'eba98c3bed577eedfdb5aad91a8a9b50 a0u1'),
  ('fn public.salvar_card_planejamento(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb)', 0, 3, '16e639b95b1c66c3d6120a4b951c0256 a0u1'),
  ('fn public.salvar_card_planejamento(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb)', 4, 4, 'd16a2ec820a573aef6733206c234a98f a0u1'),
  ('fn public.salvar_card_planejamento(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb)', 5, 8, '16e639b95b1c66c3d6120a4b951c0256 a0u1'),
  ('fn public.salvar_config_loja(_tenant_id uuid, _mudancas jsonb, _base jsonb, _chave_kanban_esperada boolean)', 0, 0, 'e7133f6e7e2ae345b50598ba56ace974 a0u1'),
  ('fn public.salvar_config_loja(_tenant_id uuid, _mudancas jsonb, _base jsonb, _chave_kanban_esperada boolean)', 1, 7, '7bfbf7431d63bddab711878ce6adefb5 a0u1'),
  ('fn public.salvar_config_loja(_tenant_id uuid, _mudancas jsonb, _base jsonb, _chave_kanban_esperada boolean)', 8, 8, 'e7133f6e7e2ae345b50598ba56ace974 a0u1'),
  ('fn public.salvar_cq(_cad_id uuid, _cq jsonb, _variantes jsonb, _reais jsonb, _confirmar boolean, _rev_base jsonb)', 0, 3, 'a8a4e3897521959ed703a3ed3334d2a1 a0u1'),
  ('fn public.salvar_cq(_cad_id uuid, _cq jsonb, _variantes jsonb, _reais jsonb, _confirmar boolean, _rev_base jsonb)', 4, 4, '39f735a448ccb699eb45eaa91e7dbeff a0u1'),
  ('fn public.salvar_cq(_cad_id uuid, _cq jsonb, _variantes jsonb, _reais jsonb, _confirmar boolean, _rev_base jsonb)', 5, 8, 'a8a4e3897521959ed703a3ed3334d2a1 a0u1'),
  ('fn public.salvar_cq_pcp(_modelo_id uuid, _linhas jsonb, _confirmar boolean, _rev_base integer)', 0, 0, 'AUSENTE'),
  ('fn public.salvar_cq_pcp(_modelo_id uuid, _linhas jsonb, _confirmar boolean, _rev_base integer)', 1, 7, '357075233263524243628d759f728543 a0u1'),
  ('fn public.salvar_cq_pcp(_modelo_id uuid, _linhas jsonb, _confirmar boolean, _rev_base integer)', 8, 8, '81d54a1d58961e3f62fc1ee35f7e7284 a0u1'),
  ('fn public.salvar_modelo_bom(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer)', 0, 3, '52dea1d74aefeb293904fb22782ed541 a0u1'),
  ('fn public.salvar_modelo_bom(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer)', 4, 4, '938a4ee6b9bf021f3452247481858931 a0u1'),
  ('fn public.salvar_modelo_bom(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer)', 5, 8, '52dea1d74aefeb293904fb22782ed541 a0u1'),
  ('idx producao_cq_pcp_modelo_idx', 0, 0, 'AUSENTE'),
  ('idx producao_cq_pcp_modelo_idx', 1, 8, '87697b57fa28e2679066d07bc97be902'),
  ('idx producao_cq_pcp_pkey', 0, 0, 'AUSENTE'),
  ('idx producao_cq_pcp_pkey', 1, 8, '8bb00eb462d9bb62ee982ca22d76c38c'),
  ('idx producao_cq_pcp_tenant_idx', 0, 0, 'AUSENTE'),
  ('idx producao_cq_pcp_tenant_idx', 1, 8, 'f4e7cdc539bcbc76e50377b617c720df'),
  ('pol public.producao_cq_pcp producao_cq_pcp_sel', 0, 0, 'AUSENTE'),
  ('pol public.producao_cq_pcp producao_cq_pcp_sel', 1, 8, 'e2023777e2946657c35f69c1f7564335'),
  ('pub supabase_realtime producao_cq_pcp', 0, 0, 'AUSENTE'),
  ('pub supabase_realtime producao_cq_pcp', 1, 8, 'sim'),
  ('tab producao_cq_pcp', 0, 0, 'AUSENTE'),
  ('tab producao_cq_pcp', 1, 8, 'r rls1 force0'),
  ('tacl producao_cq_pcp', 0, 0, 'AUSENTE'),
  ('tacl producao_cq_pcp', 1, 8, 'a0000 u1000'),
  ('trg cad trg_rebaixa_cq_pcp_cad', 0, 2, 'AUSENTE'),
  ('trg cad trg_rebaixa_cq_pcp_cad', 3, 8, '46196aa6d938aa432840f5b792a20e34 O'),
  ('trg controle_qualidade trg_rebaixa_cq_pcp', 0, 2, 'AUSENTE'),
  ('trg controle_qualidade trg_rebaixa_cq_pcp', 3, 8, 'f9fea8e17abf33f81121dc3ef0519de5 O'),
  ('trg controle_qualidade trg_rebaixa_cq_pcp_del', 0, 2, 'AUSENTE'),
  ('trg controle_qualidade trg_rebaixa_cq_pcp_del', 3, 8, 'e03d9193b10752fe9c886f19e333f87f O'),
  ('trg modelo_etiquetas trg_zz_exp_trava_modelo_etiquetas', 0, 3, 'AUSENTE'),
  ('trg modelo_etiquetas trg_zz_exp_trava_modelo_etiquetas', 4, 8, '4060763c6b1a78c60662aa4d990819d7 O'),
  ('trg modelos trg_zz_exp_trava_devolucao', 0, 3, 'AUSENTE'),
  ('trg modelos trg_zz_exp_trava_devolucao', 4, 8, '4a59306e8a7c8bcdcf51943f7cca26db O'),
  ('trg modelos trg_zz_exp_trava_origem', 0, 3, 'AUSENTE'),
  ('trg modelos trg_zz_exp_trava_origem', 4, 8, 'bc3c6943f34434a2715f949686b91937 O'),
  ('trg producao_cq_pcp audit_producao_cq_pcp', 0, 0, 'AUSENTE'),
  ('trg producao_cq_pcp audit_producao_cq_pcp', 1, 8, 'cfa309be862838861d7fa90f402a55a4 O'),
  ('trg producao_cq_pcp trg_aab_loja_fk_ins', 0, 0, 'AUSENTE'),
  ('trg producao_cq_pcp trg_aab_loja_fk_ins', 1, 8, 'e5c72f899c1c0449014f01ac21c610ab O'),
  ('trg producao_cq_pcp trg_aab_loja_fk_upd', 0, 0, 'AUSENTE'),
  ('trg producao_cq_pcp trg_aab_loja_fk_upd', 1, 8, 'b3f56642304777c44757cc350822294b O'),
  ('trg producao_cq_pcp trg_producao_cq_pcp_unico', 0, 0, 'AUSENTE'),
  ('trg producao_cq_pcp trg_producao_cq_pcp_unico', 1, 8, '1aff61ffd2722087e82702010f4fca4a O'),
  ('trg producao_terceirizados trg_rebaixa_cq_pcp_serv_ins', 0, 2, 'AUSENTE'),
  ('trg producao_terceirizados trg_rebaixa_cq_pcp_serv_ins', 3, 8, '36a09ed9cca58cd80588448d2fb0a2c2 O'),
  ('trg producao_terceirizados trg_rebaixa_cq_pcp_serv_upd', 0, 2, 'AUSENTE'),
  ('trg producao_terceirizados trg_rebaixa_cq_pcp_serv_upd', 3, 8, '00d59641673dca8c5fced65ebea67c98 O'),
  ('trg producao_terceirizados trg_zz_exp_trava_servico', 0, 3, 'AUSENTE'),
  ('trg producao_terceirizados trg_zz_exp_trava_servico', 4, 8, 'c51697d354bd133df0b1f984818ed0eb O')
),
b70(k, v) AS (VALUES
  ('cacl produtos_acabados.modelo_id', 'u0'),
  ('cacl produtos_importados.modelo_id', 'u0'),
  ('col _bkp_e2_grade_acerto.antes', 'jsonb d-'),
  ('col _bkp_e2_grade_acerto.aplicado_em', 'timestamp with time zone d-'),
  ('col _bkp_e2_grade_acerto.depois', 'jsonb d-'),
  ('col _bkp_e2_grade_acerto.desfeito_em', 'timestamp with time zone d-'),
  ('col _bkp_e2_grade_acerto.familia', 'text nn d-'),
  ('col _bkp_e2_grade_acerto.id', 'bigint nn dedec19e97f5c93f30d0b704980a18a74'),
  ('col _bkp_e2_grade_acerto.modelo_id', 'uuid d-'),
  ('col _bkp_e2_grade_acerto.produto_id', 'uuid nn d-'),
  ('col _bkp_e2_grade_acerto.pulado', 'text d-'),
  ('col _bkp_e2_grade_acerto.tenant_id', 'uuid nn d-'),
  ('col modelos.obrig_criacao_ate', 'timestamp with time zone d-'),
  ('col modelos.obrig_criacao_por', 'uuid d-'),
  ('col tenant_config.nasce_dev_pa', 'boolean nn d68934a3e9455fa72420237eb05902327'),
  ('col tenant_config.nasce_dev_pi', 'boolean nn d68934a3e9455fa72420237eb05902327'),
  ('col tenant_config.nasce_dev_pp', 'boolean nn d68934a3e9455fa72420237eb05902327'),
  ('col tenant_config.obrig_colunas', 'jsonb nn d28703b8aedc8a51e6258ede5368e9fa7'),
  ('col tenant_config.obrig_exige_envio', 'boolean nn db326b5062b2f0e69046810717534cb09'),
  ('col tenant_config_obrig_permitidos.atualizado_em', 'timestamp with time zone nn d75230039beb12ce952f24927f2bfa2f2'),
  ('col tenant_config_obrig_permitidos.campos', 'text[] nn df81a5133416544064d5b9b182f73a6e1'),
  ('col tenant_config_obrig_permitidos.id', 'uuid nn df3b72bb359a50b640590970a2ab8e514'),
  ('col tenant_config_obrig_permitidos.tenant_id', 'uuid nn d-'),
  ('con _bkp_e2_grade_acerto _bkp_e2_grade_acerto_familia_check', '005d3ab38230540cfad279a164bcd87e'),
  ('con _bkp_e2_grade_acerto _bkp_e2_grade_acerto_pkey', '4c6419b3704337bbfe50f018842a9ad3'),
  ('con modelos trg_zz_obrig_zz_posicao_fim', 'aac6dc9e89c94dfced18fa2e02f5e5bc'),
  ('con tenant_config tenant_config_obrig_colunas_chk', 'e76489d0814bccaf9a64eb59d9dceb15'),
  ('con tenant_config_obrig_permitidos tenant_config_obrig_permitidos_pkey', '4c6419b3704337bbfe50f018842a9ad3'),
  ('con tenant_config_obrig_permitidos tenant_config_obrig_permitidos_tenant_id_fkey', '695f2bdba621667ae56a0544d2ad1ec2'),
  ('con tenant_config_obrig_permitidos tenant_config_obrig_permitidos_tenant_id_key', '5014d6ea211895d80fc06566189444a8'),
  ('fn public._aplicar_produto_ao_modelo_core(_produto_id uuid)', 'e390be31844a06aa20e3ea92f2710567 a0u0'),
  ('fn public._aplicar_sim_no_modelo_core(_modelo_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)', '3b665f6b4fe47366cf785a119106541d a0u0'),
  ('fn public._auditoria_dados_mascarados(_tabela text, _dados jsonb, _nivel integer)', '52a47dcb819d00760aeb7edc207ca3ac a0u0'),
  ('fn public._avaliar_condicoes_kanban_core(_tenant uuid, _ids uuid[])', 'bd6b4dcc35ccde8e0d3981f97f341f93 a0u0'),
  ('fn public._cards_com_oc_core(_modelo_ids uuid[])', '344111386c78483ab8b3eec3f8d9f000 a0u0'),
  ('fn public._colab_nomes_core(_user_ids uuid[])', '124aba899435aa1e2e7cb7d81a94fe1b a0u0'),
  ('fn public._corvo_mapa_permissao()', 'e898ff8e56a713f43c57f321d782c492 a0u0'),
  ('fn public._criar_produto_no_card_core(_familia text, _modelo_id uuid, _dados jsonb)', '9e372888e6e98be43af4a637344dd1c1 a0u0'),
  ('fn public._e2_grade_acerto_desfazer()', '71f94d605364c5c5456f3f3a2db2927a a0u0'),
  ('fn public._e2_grade_acerto_foto(_familia text, _produto_id uuid)', '3182669047bdb1e7d047cd434f53f0d4 a0u0'),
  ('fn public._e2_grade_acerto_lista()', 'bde96d31e8ad6271bafd6c3c02ac22ab a0u0'),
  ('fn public._e2_grade_acerto_lista_core(_familia text, _produto_id uuid)', '9fc1e8dae014c5827cf511d541a7d600 a0u0'),
  ('fn public._e2_grade_acerto_rodar(_confirma text)', 'fbf816a26bf8f0713a992b57dcbdd17f a0u0'),
  ('fn public._editar_cards_em_massa_core(_grupos jsonb)', 'c7502bd07b1583fe528f8c03e14a47e9 a0u0'),
  ('fn public._grade_comprado_canon(_grades jsonb)', 'b1c2a7b7b49f1c7a941891ac90952ecf a0u0'),
  ('fn public._grade_comprado_card_para_produto(_modelo_id uuid, _antes jsonb, _motivo text, _explosao boolean)', '7fa5019d199f99eebf0016539469293e a0u0'),
  ('fn public._grade_comprado_confere(_grupo_id uuid, _proporcao jsonb, _linhas jsonb)', 'cba41b826c1d5519f3c86dcfe2c94ecc a0u0'),
  ('fn public._grade_comprado_diff(_antes jsonb, _depois jsonb)', 'f41be9c8af4c7209661a60226446bfe0 a0u0'),
  ('fn public._grade_comprado_dono(_familia text, _produto_id uuid)', '03b53cc325a82bf94da070af5671e03c a0u0'),
  ('fn public._grade_comprado_estado_card(_modelo_id uuid)', '04929fd020a551c9c232596734d2f885 a0u0'),
  ('fn public._grade_comprado_exige_linhas(_linhas jsonb)', '7e6b8030af6b99ffd0115986fa75cf71 a0u0'),
  ('fn public._grade_comprado_exige_livre(_familia text, _produto_id uuid)', '29d0737fedaa4351c6fd3eed26edb36e a0u0'),
  ('fn public._grade_comprado_explosao(_modelo_id uuid, _confirmado boolean)', '0e06df5333b68377e205775fa483e816 a0u0'),
  ('fn public._grade_comprado_explosao_difere(_cad_id uuid)', '2cde629e74fe8d25b60e4ed52dda5241 a0u0'),
  ('fn public._grade_comprado_foto_card(_modelo_id uuid)', 'f7af90656d38a82c34c4bbd13edebf6f a0u0'),
  ('fn public._grade_comprado_item_foto(_prop jsonb, _grade jsonb, _variantes jsonb, _qtd integer)', 'cf597db25b1ef389e88c6a3696430953 a0u0'),
  ('fn public._grade_comprado_linhas_do_produto(_familia text, _produto_id uuid)', '37ca44a6ed631d7598e4f21dfca7d119 a0u0'),
  ('fn public._grade_comprado_oc_para_produto(_familia text, _item_id uuid, _motivo text, _inclui_recebido boolean)', '223211bef9699d6afc3d2e229e908a12 a0u0'),
  ('fn public._grade_comprado_origem_trava()', '7748bb5daf59ccb436343ea647b7004a a0u0'),
  ('fn public._grade_comprado_produto_do_card(_modelo_id uuid)', 'fb670e69d4b8a7079b936f185d25486a a0u0'),
  ('fn public._grade_comprado_produto_foto(_familia text, _produto_id uuid)', 'def694a70e25f99b725d0b0aed52456f a0u0'),
  ('fn public._grade_comprado_produto_para_card(_familia text, _produto_id uuid, _motivo text)', 'fd1b674f89ded2afbb654f0dae6990ce a0u0'),
  ('fn public._grade_comprado_prop_canon(_proporcao jsonb)', '838f25850400f0ea7c4d94a02ff1abf2 a0u0'),
  ('fn public._grade_comprado_travar(_modelo_ids uuid[], _familia text, _produto_ids uuid[])', '94c7861e896800225a44483c124ff6ba a0u0'),
  ('fn public._grade_comprado_travar_card(_modelo_id uuid)', 'e091c270bb729a698c24cde9974e579f a0u0'),
  ('fn public._grade_comprado_um_produto_trava()', 'b5ea3c396281af559fcf8fc6a89974d1 a0u0'),
  ('fn public._grade_comprado_vinculo_trava()', 'b52bda423fc26cc22337a380425f9b1f a0u0'),
  ('fn public._kanban_derivar_lote(_tenant uuid, _ids uuid[], _cfg jsonb)', 'dcfd076761f0880252f4a7bdc4e685f5 a0u0'),
  ('fn public._kanban_restaurar_destinos(_tenant uuid, _lote uuid)', '9cc9b6c99f79e3a91214314421362d19 a0u0'),
  ('fn public._obrig_antes(_modelo_ids uuid[])', 'c26e4ef12d8d56088a11ee5490c6f2a8 a0u0'),
  ('fn public._obrig_ativo(_tenant uuid)', 'd9bdd76ed49fd2ccd74444f69e5ba456 a0u0'),
  ('fn public._obrig_capar_derivacao(_d jsonb, _fluxo text[], _lim jsonb, _reqs jsonb)', '0fd865c8d577dd2a35b4d7738a6ec672 a0u0'),
  ('fn public._obrig_catalogo()', 'fc4331d75a61e2de4fc4aede4bc9746c a0u0'),
  ('fn public._obrig_cfg(_tenant uuid)', '2aaea989fa7f3dcfd18a8c2ef64ef9f5 a0u0'),
  ('fn public._obrig_colunas_efetivas(_tenant uuid, _comprado boolean, _fluxo text[])', 'b7553bb9aabdc9d9fe94463775c54145 a0u0'),
  ('fn public._obrig_cond_cor(_modelo_id uuid, _apelido boolean)', '656847f16c27ffcf26b0ed9f15f33365 a0u0'),
  ('fn public._obrig_cond_preco_custo(_modelo_id uuid)', '318976348a4fb4bbe77e02aae3f96cc4 a0u0'),
  ('fn public._obrig_cond_ref_sku(_modelo_id uuid)', '924d9e11debc484049b708cb533afc4a a0u0'),
  ('fn public._obrig_conferir_campos_envio(_tenant uuid, _modelo_id uuid, _observacoes_tecnicas text, _ficha_medida_url text)', 'f40dfdf889f1fe1587e084eba68eb605 a0u0'),
  ('fn public._obrig_conferir_direto(_tabela text, _antigas jsonb, _novas jsonb)', '4d80878f098b46330eff2659cfde1a2d a0u1'),
  ('fn public._obrig_definir_permitidos_core(_tenant_id uuid, _campos text[])', '236e931896e91a67d307e4fa1695cf75 a0u0'),
  ('fn public._obrig_depois(_antes jsonb, _regra3 boolean)', 'baabe990ac6edee0740b6297526dae42 a0u0'),
  ('fn public._obrig_destino_ok(_fluxo text[], _limite text, _para text)', 'ec4fe0f1cf288e6bd0eb99d880e32693 a0u0'),
  ('fn public._obrig_exigidos(_tenant uuid, _comprado boolean, _status text)', '10c64ebd1f764576302ade6f60dbcd3a a0u0'),
  ('fn public._obrig_exigir_envio(_tenant uuid, _modelo_id uuid)', '083af30adbb35299abdccf2fa5668509 a0u0'),
  ('fn public._obrig_faltas_envio(_tenant uuid, _modelo_id uuid)', 'dfa2122252da400140470c854a714507 a0u0'),
  ('fn public._obrig_limite_puro(_fluxo text[], _colunas jsonb, _cond jsonb, _status text)', '591681625550b2678a0a6b81657569c3 a0u0'),
  ('fn public._obrig_na_comprado()', 'f8d085ac9ba72105313e4b93fb5e6e65 a0u0'),
  ('fn public._obrig_posicoes(_tenant uuid, _ids uuid[])', '69553777f1c627febcff2e21683b8e4c a0u0'),
  ('fn public._obrig_recusar(_faltas jsonb, _prefixo text)', '97781ad0ac264c38ff423d5037ff826e a0u0'),
  ('fn public._obrig_retrato(_modelo_id uuid)', '04e4040e0b58573637ecffec7a72133c a0u0'),
  ('fn public._obrig_unidades()', '7177f0b4d5ac582d2095535f6730c778 a0u0'),
  ('fn public._obrig_veredito(_exigidos text[], _depois jsonb, _unidades text[], _regra3 boolean)', '775581463c28d54c8da2eb73afdc14e9 a0u0'),
  ('fn public._reabrir_custo_core(_modelo_id uuid)', '2196c9f51c9a952ac090efb2afdac39b a0u0'),
  ('fn public._reabrir_lacrado_core(_modelo_id uuid)', '1f5ffa44ac136670135e0aabc77716bd a0u0'),
  ('fn public._ref_montar_sigla(_tenant uuid, _familia text, _grupo_id uuid, _cat_id uuid, _sub1_id uuid, _sub2_id uuid)', '60ef45d20768e4bad1e06a91244bbe1e a0u0'),
  ('fn public._salvar_cad_completo_core(_modelo_id uuid, _tecidos jsonb, _grades jsonb, _aviamentos jsonb, _etiquetas jsonb, _proporcoes jsonb, _observacoes_molde text, _data_previsao_corte date)', 'a2770de6fd9b977e923df8ee86d8c52d a0u0'),
  ('fn public._salvar_card_comprado_com_preco_core(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb, _preco jsonb)', 'a90d4458c47d35fb0d9ad05fa820ce85 a0u0'),
  ('fn public._salvar_grade_revenda_core(_modelo_id uuid, _grades jsonb, _rev_base integer)', 'fd9fc52896cc4fec8072371a8edd7193 a0u0'),
  ('fn public._salvar_modelo_bom_core(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer)', '7c3c0fbc506952e1f338806a6eef1c8f a0u0'),
  ('fn public._salvar_oc_importado_itens_core(_id uuid, _dados jsonb, _itens jsonb, _etapas jsonb, _rev_base integer)', '83deb9b5974778bde7aa834317fcb12d a0u0'),
  ('fn public._salvar_oc_p_acabado_itens_core(_id uuid, _dados jsonb, _itens jsonb, _rev_base integer)', '1b665d371106aaeb574364cb8e8d5397 a0u0'),
  ('fn public._salvar_produto_acabado_com_preco_core(_id uuid, _dados jsonb, _variantes jsonb, _rev_base integer, _preco jsonb)', '4e60caec376022b368ff60e59b4082fc a0u0'),
  ('fn public._salvar_produto_acabado_core(_id uuid, _dados jsonb, _variantes jsonb)', '56b6973824abe1deced20d8b023d5442 a0u0'),
  ('fn public._salvar_produto_importado_core(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb)', 'bed58cba6d0781a23d6803d4e2163535 a0u0'),
  ('fn public._vincular_oc_importado_core(_oc_id uuid, _produto_id uuid)', '64210d182ed3bd7dd911a8cd37ac7337 a0u0'),
  ('fn public._vincular_oc_p_acabado_core(_oc_id uuid, _produto_id uuid)', 'da612d20909589fc28b17a9a3db10e58 a0u0'),
  ('fn public.baixar_estoque_tecido_corte(_cad_id uuid, _rev_base integer)', 'c30f6bd022e767ae34b686b765a41b59 a0u1'),
  ('fn public.cards_com_oc(_modelo_ids uuid[])', '32b85340ba42a9589d34a11b8e2aedcb a0u1'),
  ('fn public.colab_nomes(_user_ids uuid[])', '0bb9955269365f8bc838cfd43f9e0b09 a0u1'),
  ('fn public.criar_card_simulacao(_colecao_id uuid, _subcolecao_id uuid, _semana text, _linha_id uuid, _categoria_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)', 'b2a61fa8860634ff59376ce78323a3c4 a0u1'),
  ('fn public.criar_produto_no_card(_familia text, _modelo_id uuid, _dados jsonb)', '3e3d34a5ffa7370bcb7236d773bcf796 a0u1'),
  ('fn public.editar_cards_em_massa(_grupos jsonb)', 'b967a1df0231dfdfb4418c1d7fab06ea a0u1'),
  ('fn public.enviar_explosao_pcp(_cad_id uuid, _variantes jsonb, _aviamentos jsonb, _etiquetas jsonb, _rev_base integer)', '5bca70bb3ba90c97f5fea5c616e4374d a0u1'),
  ('fn public.enviar_modelo_para_cad(_modelo_id uuid, _observacoes_tecnicas text, _ficha_medida_url text)', '96834db1d2ccac4afe2e12443a5671a7 a0u1'),
  ('fn public.exportar_salvar_grades(_itens jsonb)', '0758c950ef7cbb11d56eb94342b5d21d a0u1'),
  ('fn public.fn_grade_programada_nasce_dev()', 'af7be6220718743800f7acfac8ebd8bd a0u0'),
  ('fn public.fn_modelo_markup_congela()', 'c76e5c546b805e0c7cca08da184874cf a0u0'),
  ('fn public.fn_modelo_nasce_desenvolvimento()', '71514351746272af473e1c974abf23b6 a0u0'),
  ('fn public.fn_modelo_obrig_criacao()', '0e9254be7abba38d0ceedf52b3259731 a0u0'),
  ('fn public.fn_modelo_ref_auto()', '665defd8df5243442ea1ec8e37dec0c7 a0u0'),
  ('fn public.fn_obrig_ganha_posicao()', '266a669a759efe3d8820d518afaefff1 a0u0'),
  ('fn public.fn_obrig_trava_direta()', 'da8d3d4ba0bc9201e28715b818fc95f9 a0u0'),
  ('fn public.fn_seg_card_com_oc()', '452e19442788677668bd6c264b8fbb7f a0u0'),
  ('fn public.fn_seg_item_recebido_produto()', 'dc082dca123ada865e9df46969545e2e a0u0'),
  ('fn public.fn_seg_loja_fk()', '4df4dfbc9d716b4718a2fbe2e922ce82 a0u0'),
  ('fn public.fn_seg_oc_card_interno()', 'c44a93c49931bcf0ae4c7709f451c7c1 a0u0'),
  ('fn public.fn_seg_produto_grade_real()', '5ff527323a84e3ddf2969348abd393d1 a0u0'),
  ('fn public.fn_seg_vinculo_origem()', '9e34830f0982a900dce0c5732abae831 a0u0'),
  ('fn public.importar_modelo_linha(_cabecalho jsonb, _grades jsonb, _alvo_id uuid, _criar_novo boolean)', '13d10465df78d1c2c180911f7e677d46 a0u1'),
  ('fn public.importar_produto_linha(_cabecalho jsonb, _variantes jsonb, _tipo text, _alvo_id uuid, _criar_novo boolean)', 'dcf34d609f5c62dc5706981e026243ac a0u1'),
  ('fn public.integracao_salvar(_itens jsonb, _keywords jsonb)', '8a53502c8f8d9c07de32a404940a0dcc a0u1'),
  ('fn public.kanban_mover(_modelo_id uuid, _para text)', 'f7ce55395ef60faeaec75f90eb821bab a0u1'),
  ('fn public.kanban_previa_restauracao(_lote_id uuid)', '66a33a3971b705e09b37307455aa62f6 a0u1'),
  ('fn public.kanban_restaurar(_lote_id uuid)', 'facc1042c0df1312ada5a0ee659bfa35 a0u1'),
  ('fn public.obrig_definir_permitidos(_tenant_id uuid, _campos text[])', '7edc556b479f559789e78e67ddd76f11 a0u1'),
  ('fn public.salvar_card_comprado_com_preco(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb, _preco jsonb)', '2e9578aa979d08c5eb9ed149526cc572 a0u1'),
  ('fn public.salvar_card_planejamento_inicial(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb)', 'dd7c7501baa73b7cf0c7dc8b44ac8d45 a0u1'),
  ('fn public.salvar_colaboradores_iniciais(_modelo_id uuid, _linhas jsonb)', '53749b772108260ce54118b77a0a0eea a0u1'),
  ('fn public.salvar_explosao(_cad_id uuid, _variantes jsonb, _aviamentos jsonb, _etiquetas jsonb, _rev_base integer, _enviar boolean)', '5ae9379a08a446a1c13ad3a1f6c2a3c6 a0u1'),
  ('fn public.salvar_grade_revenda(_modelo_id uuid, _grades jsonb, _rev_base integer)', '14c47d17a808c6799e966a2f8690430f a0u1'),
  ('fn public.salvar_grade_revenda_inicial(_modelo_id uuid, _grades jsonb, _rev_base integer)', 'b0e134aa6f0081abd0a0053267669d97 a0u1'),
  ('fn public.salvar_insumos_iniciais(_modelo_id uuid, _linhas jsonb)', 'ec246b78985e17c6c686fa89a007a555 a0u1'),
  ('fn public.salvar_modelo_servico_mo(_modelo_id uuid, _linhas jsonb)', '156375dc6288bb853c49b7cb18db186d a0u1'),
  ('fn public.salvar_modelo_servico_mo_inicial(_modelo_id uuid, _linhas jsonb)', '70fd30af5bfc8f112c529b698d2736c0 a0u1'),
  ('fn public.salvar_produto_acabado(_id uuid, _dados jsonb, _variantes jsonb)', '12c4f8fbdc620871bb7b6bbedabc58a4 a0u1'),
  ('fn public.salvar_produto_acabado(_id uuid, _dados jsonb, _variantes jsonb, _rev_base integer)', 'a36946c6782c9fbf9a237c5f02d1ff1c a0u1'),
  ('fn public.salvar_produto_acabado_com_preco(_id uuid, _dados jsonb, _variantes jsonb, _rev_base integer, _preco jsonb)', 'd0bcb756e2dc3a28a48b7c704bd6ec0a a0u1'),
  ('fn public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb)', 'c5c35ad97f4fc5dacea074efda618c04 a0u1'),
  ('fn public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb, _rev_base integer)', '09bd2e9dfb84de6bc98971b1c7c9a06a a0u1'),
  ('idx _bkp_e2_grade_acerto_pkey', '278403aaaecba10ed8cdaecc26f525f7'),
  ('idx _bkp_e2_grade_acerto_produto_idx', '548fd24dd6dd8699a20659bb15f7c54b'),
  ('idx tenant_config_obrig_permitidos_pkey', '7e89694167a26e90799ab798e88b4457'),
  ('idx tenant_config_obrig_permitidos_tenant_id_key', '444d62f35e8846f03a4565664a6b6c68'),
  ('pol public.tenant_config_obrig_permitidos obrig_permitidos_select', '2386026b15aa137545902450918a3af3'),
  ('pol realtime.messages segb_canal_loja_ins', '526d48735843eaf3679e306368870eee'),
  ('pol realtime.messages segb_canal_loja_sel', 'be9cb1443558091a0c5a637434b0dff6'),
  ('tab _bkp_e2_grade_acerto', 'r rls-fora'),
  ('tab tenant_config_obrig_permitidos', 'r rls1 force0'),
  ('tacl tenant_config_obrig_permitidos', 'a0000 u1000'),
  ('trg categorias_produto trg_aab_loja_fk_ins', '02401a639e2cc5592fcb7f5b5805c8d8 O'),
  ('trg categorias_produto trg_aab_loja_fk_upd', '467a0ba97a82bd10e55f20804f88c33e O'),
  ('trg modelo_etiquetas trg_zz_obrig_trava_direta_del', '43c723e3c35ca3ecfd7552ad2afcd63c O'),
  ('trg modelo_etiquetas trg_zz_obrig_trava_direta_ins', '2a65cc39b328829941790955d792f80d O'),
  ('trg modelo_etiquetas trg_zz_obrig_trava_direta_upd', '323dcdb6cb7d1681c041b014d14f997a O'),
  ('trg modelo_grades trg_grade_programada_nasce_dev', '48930a20327c016b67a382a529ae0490 O'),
  ('trg modelos trg_aab_loja_fk_ins', '5f342dd115a4e7d6b655f51164d3d06a O'),
  ('trg modelos trg_aab_loja_fk_upd', 'a7f0445ad8c56159f5d3b320f54333dc O'),
  ('trg modelos trg_aac_e2_origem_oc', 'c6e9a10a5091cda00ada2f84eec232f2 O'),
  ('trg modelos trg_aac_oc_card_excluir', 'c248f46ad6ba0eb70f11f554b3d6a3e5 O'),
  ('trg modelos trg_modelo_00_nasce_dev', 'f4fa462e3926d3cb669064f9811548b9 O'),
  ('trg modelos trg_zz_obrig_criacao_ins', 'e5d4f722699e95c08cd64e868755ef1e O'),
  ('trg modelos trg_zz_obrig_criacao_upd', '08c62eacc59f2df20eb01e0731c7879c O'),
  ('trg modelos trg_zz_obrig_trava_direta', '14473791c2f166e8c056999b08e91371 O'),
  ('trg modelos trg_zz_obrig_trava_direta_ins', '9a0a53cc0a10452aaaa2e86a4f1dcf6b O'),
  ('trg modelos trg_zz_obrig_zz_posicao', 'a1fae6dbbcb128c7bab5838cb1e946f9 O'),
  ('trg modelos trg_zz_obrig_zz_posicao_fim', 'a14a5799bbf6e5376090ed792c5caee6 O'),
  ('trg ocs_importado_itens trg_aad_oc_card_interno', 'f6f21100f527dd6634d06b2f93b2a54a O'),
  ('trg ocs_importado_itens trg_aae_item_recebido_produto', 'd7442bf63c2a13fa1a3576bd22cac942 O'),
  ('trg ocs_p_acabado_itens trg_aad_oc_card_interno', 'f0c2e86db82dbe1770eb54ffce6fb395 O'),
  ('trg ocs_p_acabado_itens trg_aae_item_recebido_produto', 'ffa18645961409e9de2d14d0c6cdbce9 O'),
  ('trg produto_acabado_variantes trg_aab_loja_fk_ins', 'e9398a0d7de3b49bf7af4c16ffe3e0a3 O'),
  ('trg produto_acabado_variantes trg_aab_loja_fk_upd', '8e8042251a2d88cc11920b96435f184e O'),
  ('trg produto_importado_variantes trg_aab_loja_fk_ins', 'ce036f2faa3f81c1d2d137714c7b9f89 O'),
  ('trg produto_importado_variantes trg_aab_loja_fk_upd', '423d04210b5c06585442abcbe12d00cc O'),
  ('trg produtos_acabados trg_aab_loja_fk_ins', 'aeaed0f472fd919f2cb4fdbe82ef73d6 O'),
  ('trg produtos_acabados trg_aab_loja_fk_upd', '96f06a2b3b4e0c71b2331dde575e96c4 O'),
  ('trg produtos_acabados trg_aac_e2_card_um_produto', 'ddc148330fa819fdd78971d40d07925b O'),
  ('trg produtos_acabados trg_aac_e2_vinculo_oc', 'ff7403201f4064c59922ae772c02fde7 O'),
  ('trg produtos_acabados trg_aac_real_produto_excluir', '2e7e5c4ef7556e66905c6a06b25118ee O'),
  ('trg produtos_acabados trg_aad_vinculo_origem', 'd73f97d878f0b5535ddd30ab3ea91901 O'),
  ('trg produtos_acabados trg_zz_obrig_trava_direta', '1a35847e5de9aca907e906f9e136261d O'),
  ('trg produtos_importados trg_aab_loja_fk_ins', '0bcd7532a25d335a3a524722d41c0677 O'),
  ('trg produtos_importados trg_aab_loja_fk_upd', 'b0b281d33c5d8cfe8e7af3f912e88c53 O'),
  ('trg produtos_importados trg_aac_e2_card_um_produto', '755e3a90be58fdf9ad0258c01f4648c7 O'),
  ('trg produtos_importados trg_aac_e2_vinculo_oc', '4317a37872576e206206d0c6f1ca971e O'),
  ('trg produtos_importados trg_aac_real_produto_excluir', '671bc2a04f3b6f4a239e95f6224d245a O'),
  ('trg produtos_importados trg_aad_vinculo_origem', 'bc6e1b87ce120352101bf88783080674 O'),
  ('trg produtos_importados trg_zz_obrig_trava_direta', '04acbe3f402dbaa08943eac7c73457ec O'),
  ('trg tenant_config_obrig_permitidos audit_tenant_config_obrig_permitidos', 'a438eb90069444e71ca4a14e32097c0e O')
),
chaves AS (SELECT DISTINCT k FROM est),
vivo AS (SELECT c.k, coalesce(r.v, 'AUSENTE') AS v FROM chaves c LEFT JOIN ret r ON r.k = c.k),
pos AS (SELECT generate_series(0, 8) AS i),
casa AS (SELECT p.i, count(*) AS n_ok FROM pos p JOIN est e ON p.i BETWEEN e.de AND e.ate JOIN vivo w ON w.k = e.k AND w.v = e.v GROUP BY p.i),
falta AS (SELECT p.i, (SELECT count(*) FROM chaves) - coalesce(c.n_ok, 0) AS n FROM pos p LEFT JOIN casa c ON c.i = p.i),
melhor AS (SELECT i, n FROM falta ORDER BY n, i LIMIT 1),
dif AS (
  SELECT w.k, w.v AS vivo, e.v AS esperado
    FROM vivo w JOIN est e ON e.k = w.k JOIN melhor m ON m.i BETWEEN e.de AND e.ate
   WHERE m.n > 0 AND w.v IS DISTINCT FROM e.v),
b70v AS (SELECT b.k, b.v AS esperado, coalesce(r.v, 'AUSENTE') AS vivo FROM b70 b LEFT JOIN ret r ON r.k = b.k),
b70dif AS (SELECT k, vivo, esperado FROM b70v WHERE vivo IS DISTINCT FROM esperado)
SELECT 'RESULTADO objetos_do_deploy ' || (SELECT count(*) FROM chaves)
UNION ALL SELECT 'RESULTADO cadeia_casa ' || coalesce((SELECT string_agg(i::text, ',' ORDER BY i) FROM falta WHERE n = 0), 'nenhuma')
UNION ALL SELECT 'RESULTADO cadeia_mais_perto ' || (SELECT i || ':' || n FROM melhor)
UNION ALL SELECT 'RESULTADO base70_objetos ' || (SELECT count(*) FROM b70)
UNION ALL SELECT 'RESULTADO base70_falhas ' || (SELECT count(*) FROM b70dif)
UNION ALL (SELECT 'DIFERENCA ' || regexp_replace(k, '[[:space:][:cntrl:]]', '_', 'g') || ' vivo=' || regexp_replace(vivo, '[[:space:][:cntrl:]]', '_', 'g') || ' esperado=' || regexp_replace(esperado, '[[:space:][:cntrl:]]', '_', 'g') FROM dif ORDER BY k LIMIT 30)
UNION ALL (SELECT 'DIFERENCA70 ' || regexp_replace(k, '[[:space:][:cntrl:]]', '_', 'g') || ' vivo=' || regexp_replace(vivo, '[[:space:][:cntrl:]]', '_', 'g') || ' esperado=' || regexp_replace(esperado, '[[:space:][:cntrl:]]', '_', 'g') FROM b70dif ORDER BY k LIMIT 30);

-- (3) as 9 funções que o F REDEFINE, em ordem de risco (a 1ª NUNCA foi fixada em produção: só medida na cópia) ------------------------------------------------
WITH f(ordem, sig, antes, depois) AS (VALUES
  (1, 'public._explosao_check_rev(uuid,integer)', '8ebef8fdeafdc55fcb6d8616cd9b58c7', '1bd0939e819ce56b20e0293c0c0fff41'),
  (2, 'public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)', '6c8c12d01dcc19b38c2a81c25c895c45', 'ccb7fcd2da333d659ed5aaa910081c43'),
  (3, 'public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', 'eba98c3bed577eedfdb5aad91a8a9b50', '88d3b04bbe4202faa879cbf067e0f06e'),
  (4, 'public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)', 'a8a4e3897521959ed703a3ed3334d2a1', '39f735a448ccb699eb45eaa91e7dbeff'),
  (5, 'public.reverter_corte_tecido(uuid)', '4d396d24df2de754981e39eac12a64ac', 'e9b3a66b51f9577375ae8ea3bfb61e1b'),
  (6, 'public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', '16e639b95b1c66c3d6120a4b951c0256', 'd16a2ec820a573aef6733206c234a98f'),
  (7, 'public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '52dea1d74aefeb293904fb22782ed541', '938a4ee6b9bf021f3452247481858931'),
  (8, 'public.salvar_config_loja(uuid,jsonb,jsonb,boolean)', 'e7133f6e7e2ae345b50598ba56ace974', '7bfbf7431d63bddab711878ce6adefb5'),
  (9, 'public._auditoria_numjson_ok(text,text)', '9f2df31547925d63339f9a6c07c6f309', '0562e18ff1e07b580e26f0fa6b83721f')),
v AS (SELECT ordem, sig, antes, depois, CASE WHEN to_regprocedure(sig) IS NULL THEN NULL ELSE md5(pg_get_functiondef(to_regprocedure(sig))) END AS vivo FROM f)
SELECT 'RESULTADO md5_redef_' || ordem || ' '
       || CASE WHEN vivo IS NULL THEN 'AUSENTE' WHEN vivo = antes THEN 'ANTES' WHEN vivo = depois THEN 'DEPOIS' ELSE 'OUTRO' END
       || ' ' || replace(split_part(split_part(sig, '(', 1), '.', 2), ' ', '') || ' ' || coalesce(left(vivo, 8), '-')
  FROM v ORDER BY ordem;

-- (4) funções que o F CHAMA (ou cujas escritas disparam os gatilhos) e NÃO redefine ---------------------------------------------------------------------------
-- nivel PARE = md5 diferente de TODOS os aceitos para o kit; LER = md5 diferente para até alguém LER o texto (_desmarcar_cq_core: a única saída da trava);
-- AVISO = só avisa (a produção pode ter comentário diferente; o que importa é a ordem dos comandos dentro delas).
WITH c(sig, nivel, aceitos) AS (VALUES
  ('public._cq_liberado(uuid)', 'PARE', ARRAY['55a5f7ad704a061087e0fc154d4605e7']),
  ('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)', 'PARE', ARRAY['216e0868db2e6f8e7b4b9888ebea3807']),
  ('public.fn_audit()', 'PARE', ARRAY['2b907aa7457ce5b39c94fa80b5f56ce1']),
  ('public._seg_exige_pagina(text[])', 'PARE', ARRAY['ee2e3b2e35c272bb2f44791564d9d285', '85eff0037e61fdecefb46154ac9479d2']),
  ('public._exige_modulos(text[])', 'PARE', ARRAY['ea6840434971899f01cb47e9f2a14f73', 'b1d4958f65df2c593366926e2b56903e']),
  ('public.user_can_view(text)', 'PARE', ARRAY['643c9aa7ef41d52e3193b1e1561e1375']),
  ('public.fn_seg_loja_fk()', 'PARE', ARRAY['4df4dfbc9d716b4718a2fbe2e922ce82']),
  ('public._wipe_tenant_core(uuid,boolean)', 'PARE', ARRAY['97002b2c0b2313e9df8db3c449232874']),
  ('public._grupo_eh_acessorio(uuid)', 'PARE', ARRAY['359584cea22810caa21985c2c1a4b18a']),
  ('public._desmarcar_cq_core(uuid)', 'LER', ARRAY['47888f082026a4f87d0761427af28448']),
  ('public._salvar_cq_core(uuid,jsonb,jsonb,jsonb,boolean,jsonb)', 'AVISO', ARRAY['3e8dc987ed35806afbad8cece86562f0']),
  ('public._reverter_corte_tecido_core(uuid)', 'AVISO', ARRAY['c3ca9c2102f75b085f92380f24f371c0']),
  ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'AVISO', ARRAY['5ae9379a08a446a1c13ad3a1f6c2a3c6']),
  ('public.baixar_estoque_tecido_corte(uuid,integer)', 'AVISO', ARRAY['c30f6bd022e767ae34b686b765a41b59']),
  ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', 'AVISO', ARRAY['a2770de6fd9b977e923df8ee86d8c52d']),
  ('public.voltar_modelo_desenvolvimento(uuid)', 'AVISO', ARRAY['1c032fe33f9ca7b6c8433e27700c4f3a']),
  ('public.excluir_cad(uuid)', 'AVISO', ARRAY['a1e9336258c76ca1fc266c6313dcba4f']),
  ('public._aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)', 'AVISO', ARRAY['3b665f6b4fe47366cf785a119106541d']),
  ('public.desmarcar_cq(uuid)', 'AVISO', ARRAY['8f60caff1f81f138f7e94c8f422608e9']),
  ('public.desmarcar_cq_pos(uuid)', 'AVISO', ARRAY['fe4290b5047b7e901f105ac310788e5e']),
  ('public._voltar_cq_para_servico_core(uuid)', 'AVISO', ARRAY['263d1d86801f8d281776a8f50ad21f81']),
  ('public.voltar_cq_para_servico(uuid)', 'AVISO', ARRAY['0864b68c5b72e7a3ad5962fe2436f76c']),
  ('public.salvar_terceirizados(uuid,jsonb,text,jsonb)', 'AVISO', ARRAY['388454fc81028e43d60878fa75132db2'])),
v AS (SELECT sig, nivel, aceitos, CASE WHEN to_regprocedure(sig) IS NULL THEN NULL ELSE md5(pg_get_functiondef(to_regprocedure(sig))) END AS vivo FROM c)
SELECT 'RESULTADO chamada_' || replace(split_part(split_part(sig, '(', 1), '.', 2), ' ', '') || ' '
       || CASE WHEN vivo IS NULL THEN 'AUSENTE' WHEN vivo = ANY (aceitos) THEN 'OK' ELSE 'OUTRO' END
       || ' ' || nivel || ' ' || coalesce(vivo, '-')
  FROM v ORDER BY CASE nivel WHEN 'PARE' THEN 1 WHEN 'LER' THEN 2 ELSE 3 END, sig;
-- get_user_tenant_id(): SÓ a existência (não há md5 fixado em nenhum arquivo do repositório; um PARE por md5 seria, provavelmente, falso)
SELECT 'RESULTADO chamada_get_user_tenant_id ' || CASE WHEN to_regprocedure('public.get_user_tenant_id()') IS NULL THEN 'AUSENTE' ELSE 'OK' END || ' PARE -';
-- o que o `_desmarcar_cq_core` tem de continuar fazendo (ajuda a quem LÊ o texto, quando o md5 diverge): tirar controle_qualidade.status de `confirmado` (vira `pendente`)
SELECT 'RESULTADO desmarcar_cq_core_tira_confirmado ' || CASE WHEN to_regprocedure('public._desmarcar_cq_core(uuid)') IS NULL THEN 'AUSENTE'
         WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public._desmarcar_cq_core(uuid)')) ~ 'UPDATE public\.controle_qualidade\s+SET status = ''pendente'''
         THEN 'sim' ELSE 'NAO' END;

-- (5) locale do banco (a normalização do rótulo e `_grupo_eh_acessorio` usam lower(), que depende do locale) e papéis da publicação do Realtime ------------------
SET client_encoding = 'UTF8';
SELECT 'RESULTADO locale provider=' || d.datlocprovider::text || ' collate=' || regexp_replace(d.datcollate, '[[:cntrl:]]', ' ', 'g') || ' ctype=' || regexp_replace(d.datctype, '[[:cntrl:]]', ' ', 'g')
       || ' datlocale=' || regexp_replace(coalesce(to_jsonb(d)->>'datlocale', to_jsonb(d)->>'daticulocale', '-'), '[[:cntrl:]]', ' ', 'g')
       || ' lower_pt_md5=' || md5(lower('ABCDEFGHIJKLMNOPQRSTUVWXYZ ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ'))
       || ' lower_uni_md5=' || md5(lower('İ Σ ǅ ẞ'))
       || ' trad_md5=' || md5(lower(translate('ÁÀÂÃÉÊÍÓÔÕÚÇ', 'ÁÀÂÃÉÊÍÓÔÕÚÇáàâãéêíóôõúç', 'AAAAEEIOOOUCaaaaeeiooouc')))
  FROM pg_database d WHERE d.datname = current_database();
SELECT 'RESULTADO realtime publicacao=' || regexp_replace(p.pubname, '[[:cntrl:]]', ' ', 'g') || ' dono=' || regexp_replace(p.pubowner::regrole::text, '[[:cntrl:]]', ' ', 'g') || ' todas_as_tabelas=' || p.puballtables::text
       || ' papel_do_kit=' || regexp_replace(current_user, '[[:cntrl:]]', ' ', 'g') || ' superusuario=' || (SELECT r.rolsuper FROM pg_roles r WHERE r.rolname = current_user)::text
       || ' membro_do_dono=' || pg_has_role(current_user, p.pubowner, 'USAGE')::text
  FROM pg_publication p WHERE p.pubname = 'supabase_realtime'
UNION ALL SELECT 'RESULTADO realtime AUSENTE' WHERE NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime');

-- (6) divergência "Acessório" (SÓ INFO: nunca para o kit). O servidor decide pelo caminho modelos.categoria_principal_id → categorias_produto.grupo_id → _grupo_eh_acessorio();
-- o grupo próprio do PA/PI (produtos_*.grupo_id) é outra fonte. Só chama a função se o md5 dela for o conhecido (DO + RAISE INFO: nada para a 1ª consulta que falhar).
DO $acess$
DECLARE
  r record;
  v_fn regprocedure := to_regprocedure('public._grupo_eh_acessorio(uuid)');
BEGIN
  IF v_fn IS NULL OR md5(pg_get_functiondef(v_fn)) <> '359584cea22810caa21985c2c1a4b18a' THEN
    RAISE INFO 'RESULTADO acessorio PULADO';
    RETURN;
  END IF;
  FOR r IN
    WITH base AS (
      SELECT 'PA' AS tipo, p.grupo_id AS grupo_proprio, c.grupo_id AS grupo_categoria, (c.id IS NULL) AS sem_categoria
        FROM public.produtos_acabados p
        JOIN public.modelos m ON m.id = p.modelo_id AND m.tenant_id = p.tenant_id
        LEFT JOIN public.categorias_produto c ON c.id = m.categoria_principal_id
      UNION ALL
      SELECT 'PI', p.grupo_id, c.grupo_id, (c.id IS NULL)
        FROM public.produtos_importados p
        JOIN public.modelos m ON m.id = p.modelo_id AND m.tenant_id = p.tenant_id
        LEFT JOIN public.categorias_produto c ON c.id = m.categoria_principal_id)
    SELECT tipo, count(*) AS produtos, count(*) FILTER (WHERE sem_categoria) AS sem_categoria,
           count(*) FILTER (WHERE NOT sem_categoria AND grupo_proprio IS DISTINCT FROM grupo_categoria) AS grupo_difere,
           count(*) FILTER (WHERE public._grupo_eh_acessorio(grupo_proprio) IS DISTINCT FROM public._grupo_eh_acessorio(grupo_categoria)) AS acessorio_difere
      FROM base GROUP BY tipo ORDER BY tipo
  LOOP
    RAISE INFO 'RESULTADO acessorio_% produtos=% sem_categoria=% grupo_difere=% acessorio_difere=%', r.tipo, r.produtos, r.sem_categoria, r.grupo_difere, r.acessorio_difere;
  END LOOP;
  FOR r IN
    WITH base AS (
      SELECT 'PA' AS tipo, p.tenant_id, p.id AS produto_id, p.ref AS produto_ref, p.grupo_id AS grupo_proprio, c.grupo_id AS grupo_categoria, (c.id IS NULL) AS sem_categoria
        FROM public.produtos_acabados p
        JOIN public.modelos m ON m.id = p.modelo_id AND m.tenant_id = p.tenant_id
        LEFT JOIN public.categorias_produto c ON c.id = m.categoria_principal_id
      UNION ALL
      SELECT 'PI', p.tenant_id, p.id, p.ref, p.grupo_id, c.grupo_id, (c.id IS NULL)
        FROM public.produtos_importados p
        JOIN public.modelos m ON m.id = p.modelo_id AND m.tenant_id = p.tenant_id
        LEFT JOIN public.categorias_produto c ON c.id = m.categoria_principal_id)
    SELECT b.tipo, regexp_replace(coalesce(t.nome, '?'), '[[:cntrl:]]', ' ', 'g') AS loja, b.tenant_id, b.produto_id, regexp_replace(coalesce(b.produto_ref, '-'), '[[:cntrl:]]', ' ', 'g') AS ref,
           regexp_replace(coalesce(gp.nome, '-'), '[[:cntrl:]]', ' ', 'g') AS gp_nome, coalesce(b.grupo_proprio::text, '-') AS gp_id, regexp_replace(coalesce(gc.nome, '-'), '[[:cntrl:]]', ' ', 'g') AS gc_nome, coalesce(b.grupo_categoria::text, '-') AS gc_id, b.sem_categoria
      FROM base b
      LEFT JOIN public.tenants t ON t.id = b.tenant_id
      LEFT JOIN public.grupos_produto gp ON gp.id = b.grupo_proprio
      LEFT JOIN public.grupos_produto gc ON gc.id = b.grupo_categoria
     WHERE public._grupo_eh_acessorio(b.grupo_proprio) IS DISTINCT FROM public._grupo_eh_acessorio(b.grupo_categoria)
     ORDER BY b.tipo, t.nome, b.produto_ref, b.produto_id
     LIMIT 200
  LOOP
    RAISE INFO 'LISTA acessorio_difere tipo=% loja=% tenant=% produto=% ref=% grupo_proprio=% (%) grupo_categoria=% (%) sem_categoria=%', r.tipo, r.loja, r.tenant_id, r.produto_id, r.ref, r.gp_nome, r.gp_id, r.gc_nome, r.gc_id, r.sem_categoria;
  END LOOP;
EXCEPTION WHEN OTHERS THEN
  RAISE INFO 'RESULTADO acessorio ERRO %', left(regexp_replace(SQLERRM, '[[:cntrl:]]', ' ', 'g'), 120);
END
$acess$;

-- (7) segurança (item 7 da revisão forte). seg_funcoes_f_anon / seg_tabelas_sem_rls / seg_cqpcp_* valem DEPOIS da ida (antes, a tabela não existe: AUSENTE); o shell só os cobra em POS-IDA
-- e antes da ida cobra seg_tabelas_sem_rls = 0 (se já houver tabela sem RLS, PARE antes de gravar). A lista de funções executáveis por anon é comparada pelo shell com a do backup.
SELECT 'RESULTADO seg_funcoes_f_anon ' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f','p')
          AND p.proname IN ('_producao_cq_pcp_unico','_salvar_cq_pcp_core','salvar_cq_pcp','_reabrir_cq_pcp_core','reabrir_cq_pcp','fn_rebaixa_cq_pcp',
                            '_exp_recebimento_confirmado_origem','_exp_recebimento_confirmado','_exp_trava_exigir','_exp_pre_finalizado','_exp_explosao_retrato',
                            'fn_exp_trava_servico','fn_exp_trava_origem','fn_exp_trava_devolucao','fn_exp_trava_modelo_etiquetas')
          AND has_function_privilege('anon', p.oid, 'EXECUTE'))
UNION ALL SELECT 'RESULTADO seg_anon_exec_qtd ' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f','p') AND has_function_privilege('anon', p.oid, 'EXECUTE'))
UNION ALL SELECT 'RESULTADO seg_tabelas_sem_rls ' || (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity)
UNION ALL SELECT 'RESULTADO seg_cqpcp_authenticated ' || coalesce((SELECT has_table_privilege('authenticated', c.oid, 'INSERT')::int::text || has_table_privilege('authenticated', c.oid, 'UPDATE')::int::text
                  || has_table_privilege('authenticated', c.oid, 'DELETE')::int::text || has_table_privilege('authenticated', c.oid, 'TRUNCATE')::int::text FROM pg_class c WHERE c.oid = to_regclass('public.producao_cq_pcp')), 'AUSENTE')
UNION ALL SELECT 'RESULTADO seg_cqpcp_anon ' || coalesce((SELECT has_table_privilege('anon', c.oid, 'SELECT')::int::text || has_table_privilege('anon', c.oid, 'INSERT')::int::text || has_table_privilege('anon', c.oid, 'UPDATE')::int::text
                  || has_table_privilege('anon', c.oid, 'DELETE')::int::text || has_table_privilege('anon', c.oid, 'TRUNCATE')::int::text FROM pg_class c WHERE c.oid = to_regclass('public.producao_cq_pcp')), 'AUSENTE');

-- (8) informativos --------------------------------------------------------------------------------------------------------------------------------
SELECT 'RESULTADO lojas ' || (SELECT count(*) FROM public.tenants)
UNION ALL SELECT 'RESULTADO modelos ' || (SELECT count(*) FROM public.modelos)
UNION ALL SELECT 'RESULTADO controle_qualidade ' || (SELECT count(*) FROM public.controle_qualidade)
UNION ALL SELECT 'RESULTADO producao_terceirizados ' || (SELECT count(*) FROM public.producao_terceirizados)
UNION ALL SELECT 'RESULTADO audit_log ' || (SELECT count(*) FROM public.audit_log)
UNION ALL SELECT 'RESULTADO consultas_ativas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid())
UNION ALL SELECT 'RESULTADO transacoes_longas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid())
UNION ALL SELECT 'RESULTADO conexoes_abertas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database())
UNION ALL SELECT 'RESULTADO auditoria_15min ' || (SELECT count(*) FROM public.audit_log WHERE created_at > now() - interval '15 minutes')
UNION ALL SELECT 'RESULTADO auditoria_1h ' || (SELECT count(*) FROM public.audit_log WHERE created_at > now() - interval '1 hour');
COMMIT;
