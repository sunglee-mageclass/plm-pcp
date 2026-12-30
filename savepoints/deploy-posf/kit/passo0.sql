-- DEPLOY PÓS-F (72º) — PASSO 0 (SÓ LEITURA). ⚠️ O passo0.sql é MONTADO por ./monta-passo0.sh a partir deste modelo + retrato.sql + estados.tsv + base71: edite
-- o modelo (ou regere os estados com ./gerar-estados.sh no banco de ensaio) e rode ./monta-passo0.sh; nunca edite o passo0.sql à mão.
-- Rodado pelo passo0.sh SEMPRE em sessão somente-leitura (PGOPTIONS default_transaction_read_only=on) e numa transação READ ONLY; nada é gravado,
-- nenhuma função/tabela é criada. Saída: linhas "RESULTADO <nome> <valor>" (o shell lê), "DIFERENCA …"/"DIFERENCA71 …" e "LISTA …".
-- Confere (os md5 vêm dos cabeçalhos das 2 migrations e de deploys-e-volta.md, "Pós-F (72º)"; a conferência final é .superpowers/sdd/pos-f/final-review.md, §5):
--   (1) EM QUE PONTO DA CADEIA o banco está (2 migrations; 0 = 71º, 1 = 999940 viva e 999950 ausente, 2 = banco pronto, 3 = volta no meio, 4 = volta inteira só com `_down`):
--       cada objeto que o pós-F muda (estados.tsv: funções pelo md5 do texto + quem executa, gatilhos, policies, colunas, tabelas, restrições, índices, publicação e a contagem `cnt posf`)
--       contra o valor esperado em cada posição, MAIS os objetos FIXOS de que as 2 migrations dependem (a tabela modelo_prova_comentarios com o gatilho trg_colab_bump, o Dashboard de
--       lead time, `_exportar_exige` e `fn_audit`). A posição 3 tem retrato IDÊNTICO ao da 1 (a 999950_down apaga as 2 funções que ela criou): é um ALIAS declarado, nunca devolvido
--       (`3` abaixo); quem diz a direção é o arquivo de andamento do kit. Nenhuma posição = INESPERADO (as DIFERENCA mostram o que diverge da posição mais próxima).
--   (2) o 71º INTEIRO (base71): os objetos que as cadeias do 70º e do 71º mudaram, fora os que o pós-F também trata, no valor da posição final do 71º. Falha = o 71º NÃO está inteiro: PARE.
--   (3) o md5 das 4 funções do pós-F (2 redefinidas pela 999940 + 2 criadas pela 999950): ANTES, DEPOIS ou AUSENTE (as 2 novas: AUSENTE = ANTES); outro = PARE.
--   (4) o md5 das funções que o pós-F CHAMA ou de que ele depende sem redefinir: PARE se diferente (o Dashboard de lead time, `_exportar_exige`, `fn_audit`) ou só a EXISTÊNCIA
--       (fila do kanban, enfileirar, nao-se-aplica dos comprados, prova_resolver).
--   (5) lojas que JÁ usam o requisito `ajustes_prova_resolvidos` (4 colunas de tenant_config, o mesmo teste do `_down` da 999940) e gatilhos "outros" de modelo_prova_comentarios.
--   (6) segurança (anon não executa nada novo; ACL das 2 funções; 4 gatilhos ligados; nenhuma tabela sem RLS).
--   (7) informativos: contagens (a ida PARA se modelos ou audit_log diminuírem), atividade (horário calmo).
-- ⚠️ CONTRATO DE SAÍDA: o passo0.sh decide o portão lendo as linhas RESULTADO/DIFERENCA/DIFERENCA71/LISTA. TODO texto livre (nome da loja) passa por
-- regexp_replace(..., '[[:cntrl:]]', ' ', 'g') ANTES de entrar numa linha: um \n dentro do texto forjaria uma linha de controle
-- (ex.: "\nRESULTADO situacao POS-IDA"). O passo0.sh ainda recusa chave RESULTADO repetida e as chaves situacao/posicao/direcao/m<chave> vindas do SQL.
\set ON_ERROR_STOP 1
BEGIN TRANSACTION READ ONLY;
SET LOCAL search_path TO "$user", public, extensions;

-- (1) posição na cadeia + (2) o 71º inteiro -------------------------------------------------------------------------------------------------------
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
  UNION ALL
  -- Pós-F (72º): quantos dos 4 gatilhos da 999940 existem em modelo_prova_comentarios (0 no 71º; 4 depois da ida; os 4 FICAM depois da volta, só o `_down_drop` os apaga) /
  -- quantas das 2 funções da 999950 existem (0 antes; 2 depois; 0 depois da volta). Pega gatilho ou função SOBRANDO com o nome da frente.
  SELECT 'cnt posf',
         (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.modelo_prova_comentarios')
             AND t.tgname IN ('trg_kanban_fila_ins','trg_kanban_fila_upd','trg_kanban_fila_del','audit_modelo_prova_comentarios'))::text
         || '/' || (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('exportar_sla_etapas','_exportar_sla_etapas_core'))::text
),
est(k, de, ate, v) AS (VALUES
  ('cnt posf', 0, 0, '0/0'),
  ('cnt posf', 1, 1, '4/0'),
  ('cnt posf', 2, 2, '4/2'),
  ('cnt posf', 3, 4, '4/0'),
  ('col modelo_prova_comentarios.created_at', 0, 4, 'timestamp with time zone nn d75230039beb12ce952f24927f2bfa2f2'),
  ('col modelo_prova_comentarios.id', 0, 4, 'uuid nn df3b72bb359a50b640590970a2ab8e514'),
  ('col modelo_prova_comentarios.modelo_id', 0, 4, 'uuid nn d-'),
  ('col modelo_prova_comentarios.parent_id', 0, 4, 'uuid d-'),
  ('col modelo_prova_comentarios.resolvido', 0, 4, 'boolean nn d68934a3e9455fa72420237eb05902327'),
  ('col modelo_prova_comentarios.resolvido_at', 0, 4, 'timestamp with time zone d-'),
  ('col modelo_prova_comentarios.resolvido_por', 0, 4, 'uuid d-'),
  ('col modelo_prova_comentarios.tenant_id', 0, 4, 'uuid nn d-'),
  ('col modelo_prova_comentarios.texto', 0, 4, 'text nn d-'),
  ('col modelo_prova_comentarios.user_id', 0, 4, 'uuid d-'),
  ('con modelo_prova_comentarios modelo_prova_comentarios_modelo_id_fkey', 0, 4, 'e77e35e2d98dd91c511d435ee1ffa79d'),
  ('con modelo_prova_comentarios modelo_prova_comentarios_parent_id_fkey', 0, 4, '716cace52687eedadc460586cf2fbd0e'),
  ('con modelo_prova_comentarios modelo_prova_comentarios_pkey', 0, 4, '4c6419b3704337bbfe50f018842a9ad3'),
  ('con modelo_prova_comentarios modelo_prova_comentarios_resolvido_por_fkey', 0, 4, '2ceaf9b10d881d1c1520011913c698fb'),
  ('con modelo_prova_comentarios modelo_prova_comentarios_user_id_fkey', 0, 4, '8e0f59ff8ee91e9c5f011dad7038e4c9'),
  ('fn public._avaliar_condicoes_kanban_core(_tenant uuid, _ids uuid[])', 0, 0, 'bd6b4dcc35ccde8e0d3981f97f341f93 a0u0'),
  ('fn public._avaliar_condicoes_kanban_core(_tenant uuid, _ids uuid[])', 1, 3, '4cec046d62c3ec08075ca189ed7729e5 a0u0'),
  ('fn public._avaliar_condicoes_kanban_core(_tenant uuid, _ids uuid[])', 4, 4, 'bd6b4dcc35ccde8e0d3981f97f341f93 a0u0'),
  ('fn public._corvo_mapa_permissao()', 0, 0, 'e898ff8e56a713f43c57f321d782c492 a0u0'),
  ('fn public._corvo_mapa_permissao()', 1, 3, '9d11060ebcc2a37dfa5e5f76b6d9336a a0u0'),
  ('fn public._corvo_mapa_permissao()', 4, 4, 'e898ff8e56a713f43c57f321d782c492 a0u0'),
  ('fn public._dashboard_leadtime_core()', 0, 4, '520312bb84b32f35b63f056e93d51c54 a0u0'),
  ('fn public._dashboard_leadtime_itens_core(p_colecao uuid, p_subcolecao text, p_semana text)', 0, 4, '2f563c9fcf2587abd3d5442e647f59ee a0u0'),
  ('fn public._exportar_exige()', 0, 4, 'b67f190fdbe65e7a37998f887a79f532 a0u0'),
  ('fn public._exportar_sla_etapas_core()', 0, 1, 'AUSENTE'),
  ('fn public._exportar_sla_etapas_core()', 2, 2, 'a4a8bd1b583366ed7cd74501a29e6d63 a0u0'),
  ('fn public._exportar_sla_etapas_core()', 3, 4, 'AUSENTE'),
  ('fn public.dashboard_leadtime()', 0, 4, '47bef54fa70d56072403d24dd801992f a0u1'),
  ('fn public.dashboard_leadtime_itens(p_colecao uuid, p_subcolecao text, p_semana text)', 0, 4, 'b30fe5ac56471bede81b160629a6e107 a0u1'),
  ('fn public.exportar_sla_etapas()', 0, 1, 'AUSENTE'),
  ('fn public.exportar_sla_etapas()', 2, 2, '282d01c5c6aa61ff16433887b2364ae6 a0u1'),
  ('fn public.exportar_sla_etapas()', 3, 4, 'AUSENTE'),
  ('fn public.fn_audit()', 0, 4, '2b907aa7457ce5b39c94fa80b5f56ce1 a0u0'),
  ('idx modelo_prova_comentarios_pkey', 0, 4, '11b064a385d97277f130eaac292662fa'),
  ('pol public.modelo_prova_comentarios mpc_tenant_select', 0, 4, 'ce38abc0fd93c52f6945cfd35a56e135'),
  ('tab modelo_prova_comentarios', 0, 4, 'r rls1 force0'),
  ('tacl modelo_prova_comentarios', 0, 4, 'a0000 u1000'),
  ('trg modelo_prova_comentarios audit_modelo_prova_comentarios', 0, 0, 'AUSENTE'),
  ('trg modelo_prova_comentarios audit_modelo_prova_comentarios', 1, 4, '79b62d28d90441af0d95fc9111fde651 O'),
  ('trg modelo_prova_comentarios trg_colab_bump', 0, 4, '9710f5d16453529686b8b9bb394e4460 O'),
  ('trg modelo_prova_comentarios trg_kanban_fila_del', 0, 0, 'AUSENTE'),
  ('trg modelo_prova_comentarios trg_kanban_fila_del', 1, 4, 'c09d6d7f87de2078fc34f8c5b0ef49ad O'),
  ('trg modelo_prova_comentarios trg_kanban_fila_ins', 0, 0, 'AUSENTE'),
  ('trg modelo_prova_comentarios trg_kanban_fila_ins', 1, 4, 'b5dfc08bc0704264cacb24535a92fea2 O'),
  ('trg modelo_prova_comentarios trg_kanban_fila_upd', 0, 0, 'AUSENTE'),
  ('trg modelo_prova_comentarios trg_kanban_fila_upd', 1, 4, '45c154418213c79a7fb58a1bf5cf3208 O')
),
b71(k, v) AS (VALUES
  ('cacl produtos_acabados.modelo_id', 'u0'),
  ('cacl produtos_importados.modelo_id', 'u0'),
  ('cnt exp_trava', '9/4'),
  ('cnt frente_cq_pcp', '4/6/9/4/1/1'),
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
  ('col producao_cq_pcp.confirmado_em', 'timestamp with time zone d-'),
  ('col producao_cq_pcp.confirmado_por', 'uuid d-'),
  ('col producao_cq_pcp.confirmado_por_nome', 'text d-'),
  ('col producao_cq_pcp.created_at', 'timestamp with time zone nn d75230039beb12ce952f24927f2bfa2f2'),
  ('col producao_cq_pcp.id', 'uuid nn df3b72bb359a50b640590970a2ab8e514'),
  ('col producao_cq_pcp.linhas', 'jsonb nn d8b4b2df56ad0773943ef9179742da01b'),
  ('col producao_cq_pcp.modelo_id', 'uuid nn d-'),
  ('col producao_cq_pcp.reaberto_em', 'timestamp with time zone d-'),
  ('col producao_cq_pcp.reaberto_por', 'uuid d-'),
  ('col producao_cq_pcp.reaberto_por_nome', 'text d-'),
  ('col producao_cq_pcp.rev', 'integer nn dc4ca4238a0b923820dcc509a6f75849b'),
  ('col producao_cq_pcp.status', 'text nn d85e7ecefbbe9ebbfada935e281b6316b'),
  ('col producao_cq_pcp.tenant_id', 'uuid nn d-'),
  ('col producao_cq_pcp.updated_at', 'timestamp with time zone nn d75230039beb12ce952f24927f2bfa2f2'),
  ('col tenant_config.cq_pcp_acessorios', 'boolean nn d68934a3e9455fa72420237eb05902327'),
  ('col tenant_config.cq_pcp_pa', 'boolean nn db326b5062b2f0e69046810717534cb09'),
  ('col tenant_config.cq_pcp_pi', 'boolean nn db326b5062b2f0e69046810717534cb09'),
  ('col tenant_config.cq_pcp_pp', 'boolean nn db326b5062b2f0e69046810717534cb09'),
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
  ('con producao_cq_pcp producao_cq_pcp_modelo_id_fkey', 'e77e35e2d98dd91c511d435ee1ffa79d'),
  ('con producao_cq_pcp producao_cq_pcp_pkey', '4c6419b3704337bbfe50f018842a9ad3'),
  ('con producao_cq_pcp producao_cq_pcp_status_check', '99fd8e3c2fbf2453c573872533a29c8e'),
  ('con producao_cq_pcp producao_cq_pcp_tenant_id_fkey', '6640173aadc2390c2c2c19d76af2a4f2'),
  ('con tenant_config tenant_config_obrig_colunas_chk', 'e76489d0814bccaf9a64eb59d9dceb15'),
  ('con tenant_config_obrig_permitidos tenant_config_obrig_permitidos_pkey', '4c6419b3704337bbfe50f018842a9ad3'),
  ('con tenant_config_obrig_permitidos tenant_config_obrig_permitidos_tenant_id_fkey', '695f2bdba621667ae56a0544d2ad1ec2'),
  ('con tenant_config_obrig_permitidos tenant_config_obrig_permitidos_tenant_id_key', '5014d6ea211895d80fc06566189444a8'),
  ('fn public._aplicar_produto_ao_modelo_core(_produto_id uuid)', 'e390be31844a06aa20e3ea92f2710567 a0u0'),
  ('fn public._aplicar_sim_no_modelo_core(_modelo_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)', '3b665f6b4fe47366cf785a119106541d a0u0'),
  ('fn public._auditoria_dados_mascarados(_tabela text, _dados jsonb, _nivel integer)', '52a47dcb819d00760aeb7edc207ca3ac a0u0'),
  ('fn public._auditoria_numjson_ok(_tabela text, _chave text)', '0562e18ff1e07b580e26f0fa6b83721f a0u0'),
  ('fn public._cards_com_oc_core(_modelo_ids uuid[])', '344111386c78483ab8b3eec3f8d9f000 a0u0'),
  ('fn public._colab_nomes_core(_user_ids uuid[])', '124aba899435aa1e2e7cb7d81a94fe1b a0u0'),
  ('fn public._criar_produto_no_card_core(_familia text, _modelo_id uuid, _dados jsonb)', '9e372888e6e98be43af4a637344dd1c1 a0u0'),
  ('fn public._e2_grade_acerto_desfazer()', '71f94d605364c5c5456f3f3a2db2927a a0u0'),
  ('fn public._e2_grade_acerto_foto(_familia text, _produto_id uuid)', '3182669047bdb1e7d047cd434f53f0d4 a0u0'),
  ('fn public._e2_grade_acerto_lista()', 'bde96d31e8ad6271bafd6c3c02ac22ab a0u0'),
  ('fn public._e2_grade_acerto_lista_core(_familia text, _produto_id uuid)', '9fc1e8dae014c5827cf511d541a7d600 a0u0'),
  ('fn public._e2_grade_acerto_rodar(_confirma text)', 'fbf816a26bf8f0713a992b57dcbdd17f a0u0'),
  ('fn public._editar_cards_em_massa_core(_grupos jsonb)', 'c7502bd07b1583fe528f8c03e14a47e9 a0u0'),
  ('fn public._exp_explosao_retrato(_modelo_id uuid)', '085e667ea022ba1f8eba489db2ad778f a0u0'),
  ('fn public._exp_pre_finalizado(_cad_id uuid)', 'a4aa46ed1655062c1d5357ce7a7f3939 a0u0'),
  ('fn public._exp_recebimento_confirmado(_cad_id uuid)', '65ab9d9c61926309322768c8827fb248 a0u0'),
  ('fn public._exp_recebimento_confirmado_origem(_cad_id uuid, _origem text)', '58beddd1940403be95449d803ea38e4c a0u0'),
  ('fn public._exp_trava_exigir(_cad_id uuid)', '2178200d3c0f53ad3a010f10db0e0965 a0u0'),
  ('fn public._explosao_check_rev(_cad_id uuid, _rev_base integer)', '1bd0939e819ce56b20e0293c0c0fff41 a0u0'),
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
  ('fn public._producao_cq_pcp_unico()', '0a47dc9977d09aace2796fbf7cfccbca a0u0'),
  ('fn public._reabrir_cq_pcp_core(_tenant uuid, _modelo_id uuid, _rev_base integer)', '3a4994f8cb0bb8d8c30521336a7ecf11 a0u0'),
  ('fn public._reabrir_custo_core(_modelo_id uuid)', '2196c9f51c9a952ac090efb2afdac39b a0u0'),
  ('fn public._reabrir_lacrado_core(_modelo_id uuid)', '1f5ffa44ac136670135e0aabc77716bd a0u0'),
  ('fn public._ref_montar_sigla(_tenant uuid, _familia text, _grupo_id uuid, _cat_id uuid, _sub1_id uuid, _sub2_id uuid)', '60ef45d20768e4bad1e06a91244bbe1e a0u0'),
  ('fn public._salvar_cad_completo_core(_modelo_id uuid, _tecidos jsonb, _grades jsonb, _aviamentos jsonb, _etiquetas jsonb, _proporcoes jsonb, _observacoes_molde text, _data_previsao_corte date)', 'a2770de6fd9b977e923df8ee86d8c52d a0u0'),
  ('fn public._salvar_card_comprado_com_preco_core(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb, _preco jsonb)', 'a90d4458c47d35fb0d9ad05fa820ce85 a0u0'),
  ('fn public._salvar_cq_pcp_core(_tenant uuid, _modelo_id uuid, _linhas jsonb, _confirmar boolean, _rev_base integer)', '9a3668fb0ad341b6dc49f7edaf3aabcd a0u0'),
  ('fn public._salvar_grade_revenda_core(_modelo_id uuid, _grades jsonb, _rev_base integer)', 'fd9fc52896cc4fec8072371a8edd7193 a0u0'),
  ('fn public._salvar_modelo_bom_core(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer)', '7c3c0fbc506952e1f338806a6eef1c8f a0u0'),
  ('fn public._salvar_oc_importado_itens_core(_id uuid, _dados jsonb, _itens jsonb, _etapas jsonb, _rev_base integer)', '83deb9b5974778bde7aa834317fcb12d a0u0'),
  ('fn public._salvar_oc_p_acabado_itens_core(_id uuid, _dados jsonb, _itens jsonb, _rev_base integer)', '1b665d371106aaeb574364cb8e8d5397 a0u0'),
  ('fn public._salvar_produto_acabado_com_preco_core(_id uuid, _dados jsonb, _variantes jsonb, _rev_base integer, _preco jsonb)', '4e60caec376022b368ff60e59b4082fc a0u0'),
  ('fn public._salvar_produto_acabado_core(_id uuid, _dados jsonb, _variantes jsonb)', '56b6973824abe1deced20d8b023d5442 a0u0'),
  ('fn public._salvar_produto_importado_core(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb)', 'bed58cba6d0781a23d6803d4e2163535 a0u0'),
  ('fn public._vincular_oc_importado_core(_oc_id uuid, _produto_id uuid)', '64210d182ed3bd7dd911a8cd37ac7337 a0u0'),
  ('fn public._vincular_oc_p_acabado_core(_oc_id uuid, _produto_id uuid)', 'da612d20909589fc28b17a9a3db10e58 a0u0'),
  ('fn public.aplicar_simulacao_modelo(_modelo_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)', 'ccb7fcd2da333d659ed5aaa910081c43 a0u1'),
  ('fn public.baixar_estoque_tecido_corte(_cad_id uuid, _rev_base integer)', 'c30f6bd022e767ae34b686b765a41b59 a0u1'),
  ('fn public.cards_com_oc(_modelo_ids uuid[])', '32b85340ba42a9589d34a11b8e2aedcb a0u1'),
  ('fn public.colab_nomes(_user_ids uuid[])', '0bb9955269365f8bc838cfd43f9e0b09 a0u1'),
  ('fn public.criar_card_simulacao(_colecao_id uuid, _subcolecao_id uuid, _semana text, _linha_id uuid, _categoria_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)', 'b2a61fa8860634ff59376ce78323a3c4 a0u1'),
  ('fn public.criar_produto_no_card(_familia text, _modelo_id uuid, _dados jsonb)', '3e3d34a5ffa7370bcb7236d773bcf796 a0u1'),
  ('fn public.editar_cards_em_massa(_grupos jsonb)', 'b967a1df0231dfdfb4418c1d7fab06ea a0u1'),
  ('fn public.enviar_explosao_pcp(_cad_id uuid, _variantes jsonb, _aviamentos jsonb, _etiquetas jsonb, _rev_base integer)', '5bca70bb3ba90c97f5fea5c616e4374d a0u1'),
  ('fn public.enviar_modelo_para_cad(_modelo_id uuid, _observacoes_tecnicas text, _ficha_medida_url text)', '96834db1d2ccac4afe2e12443a5671a7 a0u1'),
  ('fn public.exportar_salvar_grades(_itens jsonb)', '0758c950ef7cbb11d56eb94342b5d21d a0u1'),
  ('fn public.fn_exp_trava_devolucao()', '2b31e4aa78a12595ffe26bf3c9dc1e7c a0u0'),
  ('fn public.fn_exp_trava_modelo_etiquetas()', 'a4983f012c4b4240e17c9661ec6bcf92 a0u0'),
  ('fn public.fn_exp_trava_origem()', 'ecdf55da2a3749234a2e73b4a508b6ca a0u0'),
  ('fn public.fn_exp_trava_servico()', '2d851747dc2690a3ec146203be7ce557 a0u0'),
  ('fn public.fn_grade_programada_nasce_dev()', 'af7be6220718743800f7acfac8ebd8bd a0u0'),
  ('fn public.fn_modelo_markup_congela()', 'c76e5c546b805e0c7cca08da184874cf a0u0'),
  ('fn public.fn_modelo_nasce_desenvolvimento()', '71514351746272af473e1c974abf23b6 a0u0'),
  ('fn public.fn_modelo_obrig_criacao()', '0e9254be7abba38d0ceedf52b3259731 a0u0'),
  ('fn public.fn_modelo_ref_auto()', '665defd8df5243442ea1ec8e37dec0c7 a0u0'),
  ('fn public.fn_obrig_ganha_posicao()', '266a669a759efe3d8820d518afaefff1 a0u0'),
  ('fn public.fn_obrig_trava_direta()', 'da8d3d4ba0bc9201e28715b818fc95f9 a0u0'),
  ('fn public.fn_rebaixa_cq_pcp()', '34aed4bbf3faa3a5d53883f14244f6d8 a0u0'),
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
  ('fn public.reabrir_cq_pcp(_modelo_id uuid, _rev_base integer)', '92ac1a3fb5e51730679a934e49346af9 a0u1'),
  ('fn public.reverter_corte_tecido(_cad_id uuid)', 'e9b3a66b51f9577375ae8ea3bfb61e1b a0u1'),
  ('fn public.salvar_cad_completo(_modelo_id uuid, _tecidos jsonb, _grades jsonb, _aviamentos jsonb, _etiquetas jsonb, _proporcoes jsonb, _observacoes_molde text, _data_previsao_corte date)', '88d3b04bbe4202faa879cbf067e0f06e a0u1'),
  ('fn public.salvar_card_comprado_com_preco(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb, _preco jsonb)', '2e9578aa979d08c5eb9ed149526cc572 a0u1'),
  ('fn public.salvar_card_planejamento(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb)', 'd16a2ec820a573aef6733206c234a98f a0u1'),
  ('fn public.salvar_card_planejamento_inicial(_modelo_id uuid, _header jsonb, _rev_base integer, _bom jsonb, _etiquetas jsonb, _cad jsonb, _mo jsonb, _grade_revenda jsonb, _revisao jsonb, _flags jsonb, _colaboradores jsonb)', 'dd7c7501baa73b7cf0c7dc8b44ac8d45 a0u1'),
  ('fn public.salvar_colaboradores_iniciais(_modelo_id uuid, _linhas jsonb)', '53749b772108260ce54118b77a0a0eea a0u1'),
  ('fn public.salvar_config_loja(_tenant_id uuid, _mudancas jsonb, _base jsonb, _chave_kanban_esperada boolean)', '7bfbf7431d63bddab711878ce6adefb5 a0u1'),
  ('fn public.salvar_cq(_cad_id uuid, _cq jsonb, _variantes jsonb, _reais jsonb, _confirmar boolean, _rev_base jsonb)', '39f735a448ccb699eb45eaa91e7dbeff a0u1'),
  ('fn public.salvar_cq_pcp(_modelo_id uuid, _linhas jsonb, _confirmar boolean, _rev_base integer)', '357075233263524243628d759f728543 a0u1'),
  ('fn public.salvar_explosao(_cad_id uuid, _variantes jsonb, _aviamentos jsonb, _etiquetas jsonb, _rev_base integer, _enviar boolean)', '5ae9379a08a446a1c13ad3a1f6c2a3c6 a0u1'),
  ('fn public.salvar_grade_revenda(_modelo_id uuid, _grades jsonb, _rev_base integer)', '14c47d17a808c6799e966a2f8690430f a0u1'),
  ('fn public.salvar_grade_revenda_inicial(_modelo_id uuid, _grades jsonb, _rev_base integer)', 'b0e134aa6f0081abd0a0053267669d97 a0u1'),
  ('fn public.salvar_insumos_iniciais(_modelo_id uuid, _linhas jsonb)', 'ec246b78985e17c6c686fa89a007a555 a0u1'),
  ('fn public.salvar_modelo_bom(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer)', '938a4ee6b9bf021f3452247481858931 a0u1'),
  ('fn public.salvar_modelo_servico_mo(_modelo_id uuid, _linhas jsonb)', '156375dc6288bb853c49b7cb18db186d a0u1'),
  ('fn public.salvar_modelo_servico_mo_inicial(_modelo_id uuid, _linhas jsonb)', '70fd30af5bfc8f112c529b698d2736c0 a0u1'),
  ('fn public.salvar_produto_acabado(_id uuid, _dados jsonb, _variantes jsonb)', '12c4f8fbdc620871bb7b6bbedabc58a4 a0u1'),
  ('fn public.salvar_produto_acabado(_id uuid, _dados jsonb, _variantes jsonb, _rev_base integer)', 'a36946c6782c9fbf9a237c5f02d1ff1c a0u1'),
  ('fn public.salvar_produto_acabado_com_preco(_id uuid, _dados jsonb, _variantes jsonb, _rev_base integer, _preco jsonb)', 'd0bcb756e2dc3a28a48b7c704bd6ec0a a0u1'),
  ('fn public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb)', 'c5c35ad97f4fc5dacea074efda618c04 a0u1'),
  ('fn public.salvar_produto_importado(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb, _rev_base integer)', '09bd2e9dfb84de6bc98971b1c7c9a06a a0u1'),
  ('idx _bkp_e2_grade_acerto_pkey', '278403aaaecba10ed8cdaecc26f525f7'),
  ('idx _bkp_e2_grade_acerto_produto_idx', '548fd24dd6dd8699a20659bb15f7c54b'),
  ('idx producao_cq_pcp_modelo_idx', '87697b57fa28e2679066d07bc97be902'),
  ('idx producao_cq_pcp_pkey', '8bb00eb462d9bb62ee982ca22d76c38c'),
  ('idx producao_cq_pcp_tenant_idx', 'f4e7cdc539bcbc76e50377b617c720df'),
  ('idx tenant_config_obrig_permitidos_pkey', '7e89694167a26e90799ab798e88b4457'),
  ('idx tenant_config_obrig_permitidos_tenant_id_key', '444d62f35e8846f03a4565664a6b6c68'),
  ('pol public.producao_cq_pcp producao_cq_pcp_sel', 'e2023777e2946657c35f69c1f7564335'),
  ('pol public.tenant_config_obrig_permitidos obrig_permitidos_select', '2386026b15aa137545902450918a3af3'),
  ('pol realtime.messages segb_canal_loja_ins', '526d48735843eaf3679e306368870eee'),
  ('pol realtime.messages segb_canal_loja_sel', 'be9cb1443558091a0c5a637434b0dff6'),
  ('pub supabase_realtime producao_cq_pcp', 'sim'),
  ('tab _bkp_e2_grade_acerto', 'r rls-fora'),
  ('tab producao_cq_pcp', 'r rls1 force0'),
  ('tab tenant_config_obrig_permitidos', 'r rls1 force0'),
  ('tacl producao_cq_pcp', 'a0000 u1000'),
  ('tacl tenant_config_obrig_permitidos', 'a0000 u1000'),
  ('trg cad trg_rebaixa_cq_pcp_cad', '46196aa6d938aa432840f5b792a20e34 O'),
  ('trg categorias_produto trg_aab_loja_fk_ins', '02401a639e2cc5592fcb7f5b5805c8d8 O'),
  ('trg categorias_produto trg_aab_loja_fk_upd', '467a0ba97a82bd10e55f20804f88c33e O'),
  ('trg controle_qualidade trg_rebaixa_cq_pcp', 'f9fea8e17abf33f81121dc3ef0519de5 O'),
  ('trg controle_qualidade trg_rebaixa_cq_pcp_del', 'e03d9193b10752fe9c886f19e333f87f O'),
  ('trg modelo_etiquetas trg_zz_exp_trava_modelo_etiquetas', '4060763c6b1a78c60662aa4d990819d7 O'),
  ('trg modelo_etiquetas trg_zz_obrig_trava_direta_del', '43c723e3c35ca3ecfd7552ad2afcd63c O'),
  ('trg modelo_etiquetas trg_zz_obrig_trava_direta_ins', '2a65cc39b328829941790955d792f80d O'),
  ('trg modelo_etiquetas trg_zz_obrig_trava_direta_upd', '323dcdb6cb7d1681c041b014d14f997a O'),
  ('trg modelo_grades trg_grade_programada_nasce_dev', '48930a20327c016b67a382a529ae0490 O'),
  ('trg modelos trg_aab_loja_fk_ins', '5f342dd115a4e7d6b655f51164d3d06a O'),
  ('trg modelos trg_aab_loja_fk_upd', 'a7f0445ad8c56159f5d3b320f54333dc O'),
  ('trg modelos trg_aac_e2_origem_oc', 'c6e9a10a5091cda00ada2f84eec232f2 O'),
  ('trg modelos trg_aac_oc_card_excluir', 'c248f46ad6ba0eb70f11f554b3d6a3e5 O'),
  ('trg modelos trg_modelo_00_nasce_dev', 'f4fa462e3926d3cb669064f9811548b9 O'),
  ('trg modelos trg_zz_exp_trava_devolucao', '4a59306e8a7c8bcdcf51943f7cca26db O'),
  ('trg modelos trg_zz_exp_trava_origem', 'bc3c6943f34434a2715f949686b91937 O'),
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
  ('trg producao_cq_pcp audit_producao_cq_pcp', 'cfa309be862838861d7fa90f402a55a4 O'),
  ('trg producao_cq_pcp trg_aab_loja_fk_ins', 'e5c72f899c1c0449014f01ac21c610ab O'),
  ('trg producao_cq_pcp trg_aab_loja_fk_upd', 'b3f56642304777c44757cc350822294b O'),
  ('trg producao_cq_pcp trg_producao_cq_pcp_unico', '1aff61ffd2722087e82702010f4fca4a O'),
  ('trg producao_terceirizados trg_rebaixa_cq_pcp_serv_ins', '36a09ed9cca58cd80588448d2fb0a2c2 O'),
  ('trg producao_terceirizados trg_rebaixa_cq_pcp_serv_upd', '00d59641673dca8c5fced65ebea67c98 O'),
  ('trg producao_terceirizados trg_zz_exp_trava_servico', 'c51697d354bd133df0b1f984818ed0eb O'),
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
pos AS (SELECT i FROM generate_series(0, 4) AS i WHERE i <> ALL (ARRAY[3])),
casa AS (SELECT p.i, count(*) AS n_ok FROM pos p JOIN est e ON p.i BETWEEN e.de AND e.ate JOIN vivo w ON w.k = e.k AND w.v = e.v GROUP BY p.i),
falta AS (SELECT p.i, (SELECT count(*) FROM chaves) - coalesce(c.n_ok, 0) AS n FROM pos p LEFT JOIN casa c ON c.i = p.i),
melhor AS (SELECT i, n FROM falta ORDER BY n, i LIMIT 1),
dif AS (
  SELECT w.k, w.v AS vivo, e.v AS esperado
    FROM vivo w JOIN est e ON e.k = w.k JOIN melhor m ON m.i BETWEEN e.de AND e.ate
   WHERE m.n > 0 AND w.v IS DISTINCT FROM e.v),
b71v AS (SELECT b.k, b.v AS esperado, coalesce(r.v, 'AUSENTE') AS vivo FROM b71 b LEFT JOIN ret r ON r.k = b.k),
b71dif AS (SELECT k, vivo, esperado FROM b71v WHERE vivo IS DISTINCT FROM esperado)
SELECT 'RESULTADO objetos_do_deploy ' || (SELECT count(*) FROM chaves)
UNION ALL SELECT 'RESULTADO cadeia_casa ' || coalesce((SELECT string_agg(i::text, ',' ORDER BY i) FROM falta WHERE n = 0), 'nenhuma')
UNION ALL SELECT 'RESULTADO cadeia_mais_perto ' || (SELECT i || ':' || n FROM melhor)
UNION ALL SELECT 'RESULTADO base71_objetos ' || (SELECT count(*) FROM b71)
UNION ALL SELECT 'RESULTADO base71_falhas ' || (SELECT count(*) FROM b71dif)
UNION ALL (SELECT 'DIFERENCA ' || regexp_replace(k, '[[:space:][:cntrl:]]', '_', 'g') || ' vivo=' || regexp_replace(vivo, '[[:space:][:cntrl:]]', '_', 'g') || ' esperado=' || regexp_replace(esperado, '[[:space:][:cntrl:]]', '_', 'g') FROM dif ORDER BY k LIMIT 30)
UNION ALL (SELECT 'DIFERENCA71 ' || regexp_replace(k, '[[:space:][:cntrl:]]', '_', 'g') || ' vivo=' || regexp_replace(vivo, '[[:space:][:cntrl:]]', '_', 'g') || ' esperado=' || regexp_replace(esperado, '[[:space:][:cntrl:]]', '_', 'g') FROM b71dif ORDER BY k LIMIT 30);

-- (3) as 4 funções do pós-F: 2 REDEFINIDAS pela 999940 (a ordem é a da migration) e 2 CRIADAS pela 999950 (ausentes antes) --------------------------------------
-- antes = '-' quer dizer "função nova": AUSENTE vale ANTES. Os md5 são os do cabeçalho de cada migration (ACCEPTED-MD5); o gerar-estados.sh prova que os do banco de ensaio batem.
WITH f(ordem, sig, antes, depois) AS (VALUES
  (1, 'public._avaliar_condicoes_kanban_core(uuid,uuid[])', 'bd6b4dcc35ccde8e0d3981f97f341f93', '4cec046d62c3ec08075ca189ed7729e5'),
  (2, 'public._corvo_mapa_permissao()', 'e898ff8e56a713f43c57f321d782c492', '9d11060ebcc2a37dfa5e5f76b6d9336a'),
  (3, 'public._exportar_sla_etapas_core()', '-', 'a4a8bd1b583366ed7cd74501a29e6d63'),
  (4, 'public.exportar_sla_etapas()', '-', '282d01c5c6aa61ff16433887b2364ae6')),
v AS (SELECT ordem, sig, antes, depois, CASE WHEN to_regprocedure(sig) IS NULL THEN NULL ELSE md5(pg_get_functiondef(to_regprocedure(sig))) END AS vivo FROM f)
SELECT 'RESULTADO md5_redef_' || ordem || ' '
       || CASE WHEN vivo IS NULL AND antes = '-' THEN 'ANTES' WHEN vivo IS NULL THEN 'AUSENTE' WHEN vivo = antes THEN 'ANTES' WHEN vivo = depois THEN 'DEPOIS' ELSE 'OUTRO' END
       || ' ' || replace(split_part(split_part(sig, '(', 1), '.', 2), ' ', '') || ' ' || coalesce(left(vivo, 8), '-')
  FROM v ORDER BY ordem;

-- (4) funções de que o pós-F depende e NÃO redefine ----------------------------------------------------------------------------------------------------------
-- nivel PARE = md5 diferente do aceito (as 5 do 999950, "dependencias" do cabeçalho dele, e fn_audit, usada pelo gatilho de auditoria da 999940);
-- nivel EXISTE = só a existência (as 4 que a guarda da 999940 exige e que o kit não pina por md5; o md5 vivo sai na linha, para quem for ler).
WITH c(sig, nivel, aceitos) AS (VALUES
  ('public.fn_audit()', 'PARE', ARRAY['2b907aa7457ce5b39c94fa80b5f56ce1']),
  ('public._dashboard_leadtime_core()', 'PARE', ARRAY['520312bb84b32f35b63f056e93d51c54']),
  ('public._dashboard_leadtime_itens_core(uuid,text,text)', 'PARE', ARRAY['2f563c9fcf2587abd3d5442e647f59ee']),
  ('public.dashboard_leadtime()', 'PARE', ARRAY['47bef54fa70d56072403d24dd801992f']),
  ('public.dashboard_leadtime_itens(uuid,text,text)', 'PARE', ARRAY['b30fe5ac56471bede81b160629a6e107']),
  ('public._exportar_exige()', 'PARE', ARRAY['b67f190fdbe65e7a37998f887a79f532']),
  ('public.fn_kanban_fila_por_modelo()', 'EXISTE', ARRAY[]::text[]),
  ('public._kanban_enfileirar(uuid[])', 'EXISTE', ARRAY[]::text[]),
  ('public._kanban_cond_na_comprado()', 'EXISTE', ARRAY[]::text[]),
  ('public.prova_resolver(uuid,boolean)', 'EXISTE', ARRAY[]::text[])),
v AS (SELECT sig, nivel, aceitos, CASE WHEN to_regprocedure(sig) IS NULL THEN NULL ELSE md5(pg_get_functiondef(to_regprocedure(sig))) END AS vivo FROM c)
SELECT 'RESULTADO chamada_' || replace(split_part(split_part(sig, '(', 1), '.', 2), ' ', '') || ' '
       || CASE WHEN vivo IS NULL THEN 'AUSENTE' WHEN nivel = 'EXISTE' OR vivo = ANY (aceitos) THEN 'OK' ELSE 'OUTRO' END
       || ' ' || nivel || ' ' || coalesce(vivo, '-')
  FROM v ORDER BY CASE nivel WHEN 'PARE' THEN 1 ELSE 2 END, sig;

-- (5) lojas que JÁ usam o requisito `ajustes_prova_resolvidos` (o mesmo teste do `_down` da 999940, nas 4 colunas) e gatilhos que NÃO são da frente ----------------
-- A volta (999940_down) RECUSA enquanto houver 1: o passo0.sh --volta e a volta.sh usam a contagem ANTES de tocar em qualquer coisa. Na PRE-IDA o esperado é 0 (ninguém pode ter
-- a chave antes de o site novo existir); depois da ida a contagem é só informativa. O nome da loja é texto livre: sem caractere de controle.
SELECT 'RESULTADO lojas_ajustes_prova ' || (SELECT count(*) FROM public.tenant_config tc
        WHERE coalesce(tc.kanban_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%'
           OR coalesce(tc.revenda_kanban_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%'
           OR coalesce(tc.kanban_requisitos_excecoes::text, '') LIKE '%"ajustes_prova_resolvidos"%'
           OR coalesce(tc.explosao_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%');
SELECT 'LISTA loja_ajustes_prova ' || regexp_replace(coalesce(t.nome, '?'), '[[:cntrl:]]', ' ', 'g') || ' (' || tc.tenant_id::text || ')'
  FROM public.tenant_config tc LEFT JOIN public.tenants t ON t.id = tc.tenant_id
 WHERE coalesce(tc.kanban_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%'
    OR coalesce(tc.revenda_kanban_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%'
    OR coalesce(tc.kanban_requisitos_excecoes::text, '') LIKE '%"ajustes_prova_resolvidos"%'
    OR coalesce(tc.explosao_requisitos::text, '') LIKE '%"ajustes_prova_resolvidos"%'
 ORDER BY t.nome, tc.tenant_id LIMIT 50;
-- gatilhos de modelo_prova_comentarios que NÃO são os 4 da frente: no 71º só existe trg_colab_bump (1). Mais do que isso = gatilho desconhecido que a regra do kanban não previu: PARE.
SELECT 'RESULTADO gatilhos_prova_outros ' || (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.modelo_prova_comentarios')
        AND t.tgname NOT IN ('trg_kanban_fila_ins', 'trg_kanban_fila_upd', 'trg_kanban_fila_del', 'audit_modelo_prova_comentarios'));

-- (6) segurança. seg_funcoes_posf_anon / seg_posf_acl / seg_gatilhos_posf valem DEPOIS da ida (antes, as 2 funções e os gatilhos não existem: 0 / AUSENTE / 0/0); o shell só os cobra em
-- POS-IDA. seg_tabelas_sem_rls vale em qualquer posição (antes da ida: se já houver tabela sem RLS, PARE antes de gravar). A lista de funções executáveis por anon é comparada pelo shell com a do backup.
-- ACL esperada em POS-IDA: core=001 (anon 0, authenticated 0, service_role 1) e wrap=011 (anon 0, authenticated 1, service_role 1).
SELECT 'RESULTADO seg_funcoes_posf_anon ' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f','p')
          AND p.proname IN ('exportar_sla_etapas','_exportar_sla_etapas_core') AND has_function_privilege('anon', p.oid, 'EXECUTE'))
UNION ALL SELECT 'RESULTADO seg_posf_acl core=' || coalesce((SELECT has_function_privilege('anon', f.oid, 'EXECUTE')::int::text || has_function_privilege('authenticated', f.oid, 'EXECUTE')::int::text
                  || has_function_privilege('service_role', f.oid, 'EXECUTE')::int::text FROM (SELECT to_regprocedure('public._exportar_sla_etapas_core()') AS oid) f WHERE f.oid IS NOT NULL), 'AUSENTE')
                  || ',wrap=' || coalesce((SELECT has_function_privilege('anon', f.oid, 'EXECUTE')::int::text || has_function_privilege('authenticated', f.oid, 'EXECUTE')::int::text
                  || has_function_privilege('service_role', f.oid, 'EXECUTE')::int::text FROM (SELECT to_regprocedure('public.exportar_sla_etapas()') AS oid) f WHERE f.oid IS NOT NULL), 'AUSENTE')
UNION ALL SELECT 'RESULTADO seg_gatilhos_posf ' || (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.modelo_prova_comentarios')
          AND t.tgname IN ('trg_kanban_fila_ins', 'trg_kanban_fila_upd', 'trg_kanban_fila_del', 'audit_modelo_prova_comentarios'))::text
       || '/' || (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.modelo_prova_comentarios')
          AND t.tgname IN ('trg_kanban_fila_ins', 'trg_kanban_fila_upd', 'trg_kanban_fila_del', 'audit_modelo_prova_comentarios') AND t.tgenabled = 'O')::text
UNION ALL SELECT 'RESULTADO seg_anon_exec_qtd ' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f','p') AND has_function_privilege('anon', p.oid, 'EXECUTE'))
UNION ALL SELECT 'RESULTADO seg_tabelas_sem_rls ' || (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity);

-- (7) informativos --------------------------------------------------------------------------------------------------------------------------------
-- modelo_prova_comentarios e kanban_recalculo_fila: o gatilho novo só enfileira recálculo quando alguém mexe num ajuste; a contagem de antes e depois mostra que a ida não mexeu em nada.
SELECT 'RESULTADO lojas ' || (SELECT count(*) FROM public.tenants)
UNION ALL SELECT 'RESULTADO modelos ' || (SELECT count(*) FROM public.modelos)
UNION ALL SELECT 'RESULTADO modelo_prova_comentarios ' || (SELECT count(*) FROM public.modelo_prova_comentarios)
UNION ALL SELECT 'RESULTADO kanban_recalculo_fila ' || (SELECT count(*) FROM public.kanban_recalculo_fila)
UNION ALL SELECT 'RESULTADO audit_log ' || (SELECT count(*) FROM public.audit_log)
UNION ALL SELECT 'RESULTADO consultas_ativas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid())
UNION ALL SELECT 'RESULTADO transacoes_longas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid())
UNION ALL SELECT 'RESULTADO conexoes_abertas ' || (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database())
UNION ALL SELECT 'RESULTADO auditoria_15min ' || (SELECT count(*) FROM public.audit_log WHERE created_at > now() - interval '15 minutes')
UNION ALL SELECT 'RESULTADO auditoria_1h ' || (SELECT count(*) FROM public.audit_log WHERE created_at > now() - interval '1 hour');
COMMIT;
