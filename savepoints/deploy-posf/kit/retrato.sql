-- DEPLOY PÓS-F (72º) — RETRATO DO CATÁLOGO (SÓ LEITURA). Mesmo retrato do kit do 71º (as linhas antigas NÃO mudam: o bloco base71 do Passo 0 depende de os valores serem os mesmos) + 1 linha `cnt posf` (contagem da frente: gatilhos da 999940 em modelo_prova_comentarios / funções da 999950). Uma linha por objeto: <chave> TAB <valor>.
-- Usado pelo gerar-estados.sh (ensaio) para achar, migration a migration, QUAIS objetos cada passo da ida/volta muda, e pelo ensaio.sh para
-- comparar o banco antes da ida e depois da volta. O passo0.sql usa a MESMA conta (copiada, não incluída) só para as chaves que o pós-F mexe (estados.tsv) e as do 71º (base71).
-- Rodar sempre em sessão somente-leitura:  PGOPTIONS='-c default_transaction_read_only=on' psql -X -At -F "$(printf '\t')" -f retrato.sql
-- O search_path é fixado no padrão do Supabase para o texto de policy/índice/gatilho sair igual na cópia e na produção.
-- Fora da conta, de propósito: RLS e ACL das tabelas `_bkp_*` (a 999800 liga RLS e tira grants delas e NÃO tem volta executável; tem estado próprio).
\set ON_ERROR_STOP 1
BEGIN TRANSACTION READ ONLY;
SET LOCAL search_path TO "$user", public, extensions;
SELECT k, v FROM (
-- @@RETRATO-INICIO (o monta-passo0.sh copia daqui até @@RETRATO-FIM para dentro do passo0.sql)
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
-- @@RETRATO-FIM
) r
ORDER BY k COLLATE "C";
COMMIT;
