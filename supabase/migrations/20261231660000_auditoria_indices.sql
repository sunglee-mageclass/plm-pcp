-- Auditoria global (Deploy B) - Task 4: 3 indices em public.audit_log para a leitura da Auditoria por loja (migration 20261231650000):
--   idx_audit_log_tenant_user_created   (tenant_id, user_id, created_at DESC)                     -> filtro "por pessoa" dentro da loja e do periodo
--   idx_audit_log_tenant_modelo_created (tenant_id, modelo_id, created_at DESC) WHERE modelo_id IS NOT NULL -> "por produto" (linhas novas, com o modelo gravado)
--   idx_audit_log_busca_trgm            GIN trigram da expressao (rotulo || chr(31) || descricao)  -> busca por texto (ILIKE '%termo%')
-- Os indices ja existentes (idx_audit_created, idx_audit_tenant_created, idx_audit_log_registro, idx_audit_user) FICAM como estao.
-- !! FORA DE TRANSACAO: CREATE INDEX CONCURRENTLY recusa bloco de transacao. Rodar SOZINHO, DEPOIS da 20261231650000 (ela instala o pg_trgm no schema
-- extensions): psql -v ON_ERROR_STOP=1 -f <este arquivo> (NUNCA -1/--single-transaction; NUNCA \i dentro de BEGIN). Sem BEGIN/COMMIT de proposito.
-- O arquivo usa o comando \gexec do psql (apagar so os indices INVALIDOS destes 3 nomes, antes de criar): NAO serve para o harness de teste em transacao
-- (mig-txn recusa meta-comando) - a 660000 nunca entra no gancho AUDG_TXN; o teste cria os MESMOS indices lidos deste arquivo, sem CONCURRENTLY.
-- Trava: ShareUpdateExclusiveLock em public.audit_log durante a construcao (NAO bloqueia leitura nem escrita - o fn_audit segue gravando; bloqueia so
-- VACUUM/ANALYZE/outro DDL na tabela); cada CREATE espera as transacoes abertas terminarem (fases 2/3 do CONCURRENTLY).
-- lock_timeout = '60s' e statement_timeout = '15min' (NAO 1500ms: o lock_timeout vale tambem para a espera das transacoes abertas; esperar e seguro).
-- Rodar o Passo 0 (so leitura) logo ANTES: transacoes abertas ha mais de 30 s (idle in transaction / backup) = esperar ou tratar antes.
-- 55P03/57014 ANTES da construcao = nada mudou, rodar de novo. Cancelamento NO MEIO deixa o indice INVALIDO: e so rodar este arquivo DE NOVO - ele apaga
-- (DROP INDEX CONCURRENTLY IF EXISTS) os INVALIDOS destes 3 nomes e recria; indice VALIDO nunca e apagado nem recriado (IF NOT EXISTS + guarda da definicao).
-- Idempotente. Qualquer hora; preferir calma.
-- Volta (LIFO): supabase/rollback/20261231660000_auditoria_indices_down.sql (no-op: os indices ficam) - ANTES do 20261231650000_down. DROP de verdade:
-- supabase/rollback/20261231660000_auditoria_indices_down_drop.sql (DROP INDEX CONCURRENTLY, fora de transacao, opcional).
SET client_encoding = 'UTF8';
SET lock_timeout = '60s';
SET statement_timeout = '15min';

DO $guarda$
DECLARE
  r record;
  v_ext text;
  v_nome text;
  v_def text;
  v_col text;
BEGIN
  SELECT n.nspname INTO v_ext FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm';
  IF v_ext IS DISTINCT FROM 'extensions' THEN
    RAISE EXCEPTION 'audg660_trgm: pg_trgm precisa estar no schema extensions (rode antes a 20261231650000); achei: %', coalesce(v_ext, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_col IN ARRAY ARRAY['tenant_id', 'user_id', 'modelo_id', 'rotulo', 'descricao', 'created_at'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.audit_log'::regclass AND a.attname = v_col AND NOT a.attisdropped) THEN
      RAISE EXCEPTION 'audg660_coluna: public.audit_log.% nao existe (rode antes a 20261231610000)', v_col USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- indice VALIDO com o mesmo nome e OUTRA definicao = recusa (nada muda); o INVALIDO e apagado logo abaixo
  FOR r IN
    SELECT c.relname AS nome, i.indrelid, i.indisvalid AS valido, pg_get_indexdef(i.indexrelid) AS def
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_index i ON i.indexrelid = c.oid
     WHERE n.nspname = 'public' AND c.relname IN ('idx_audit_log_tenant_user_created', 'idx_audit_log_tenant_modelo_created', 'idx_audit_log_busca_trgm')
  LOOP
    IF NOT r.valido THEN
      RAISE NOTICE 'audg660: public.% esta INVALIDO (CREATE CONCURRENTLY interrompido) - sera apagado e recriado', r.nome;
      CONTINUE;
    END IF;
    v_def := CASE r.nome
      WHEN 'idx_audit_log_tenant_user_created' THEN 'CREATE INDEX idx_audit_log_tenant_user_created ON public.audit_log USING btree (tenant_id, user_id, created_at DESC)'
      WHEN 'idx_audit_log_tenant_modelo_created' THEN 'CREATE INDEX idx_audit_log_tenant_modelo_created ON public.audit_log USING btree (tenant_id, modelo_id, created_at DESC) WHERE (modelo_id IS NOT NULL)'
      ELSE 'CREATE INDEX idx_audit_log_busca_trgm ON public.audit_log USING gin ((((COALESCE(rotulo, ''''::text) || chr(31)) || COALESCE(descricao, ''''::text))) gin_trgm_ops)'
    END;
    v_nome := r.nome;
    IF r.indrelid <> 'public.audit_log'::regclass OR replace(r.def, 'extensions.', '') IS DISTINCT FROM v_def THEN
      RAISE EXCEPTION 'audg660_def: ja existe public.% com OUTRA definicao (%) - nada mudou', v_nome, r.def USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- Apaga SO os indices INVALIDOS destes 3 nomes (sobra de uma tentativa interrompida): o IF NOT EXISTS abaixo os PULARIA e a pos-condicao recusaria.
-- psql: o \gexec roda cada linha do resultado como um comando proprio (DROP INDEX CONCURRENTLY nao roda dentro de DO/funcao). Sem linha = nada a fazer.
SELECT format('DROP INDEX CONCURRENTLY IF EXISTS public.%I', c.relname)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_index i ON i.indexrelid = c.oid
 WHERE n.nspname = 'public' AND c.relname IN ('idx_audit_log_tenant_user_created', 'idx_audit_log_tenant_modelo_created', 'idx_audit_log_busca_trgm')
   AND NOT i.indisvalid
\gexec

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_audit_log_tenant_user_created ON public.audit_log (tenant_id, user_id, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_audit_log_tenant_modelo_created ON public.audit_log (tenant_id, modelo_id, created_at DESC) WHERE modelo_id IS NOT NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_audit_log_busca_trgm ON public.audit_log USING gin ((coalesce(rotulo, '') || chr(31) || coalesce(descricao, '')) extensions.gin_trgm_ops);

DO $pos$
DECLARE
  r record;
  v_nome text;
  v_def text;
BEGIN
  FOREACH v_nome IN ARRAY ARRAY['idx_audit_log_tenant_user_created', 'idx_audit_log_tenant_modelo_created', 'idx_audit_log_busca_trgm'] LOOP
    SELECT i.indisvalid AS valido, i.indrelid, pg_get_indexdef(i.indexrelid) AS def INTO r FROM pg_index i WHERE i.indexrelid = to_regclass('public.' || v_nome);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'audg660: pos-condicao falhou - public.% nao existe', v_nome USING ERRCODE = 'P0001';
    END IF;
    v_def := CASE v_nome
      WHEN 'idx_audit_log_tenant_user_created' THEN 'CREATE INDEX idx_audit_log_tenant_user_created ON public.audit_log USING btree (tenant_id, user_id, created_at DESC)'
      WHEN 'idx_audit_log_tenant_modelo_created' THEN 'CREATE INDEX idx_audit_log_tenant_modelo_created ON public.audit_log USING btree (tenant_id, modelo_id, created_at DESC) WHERE (modelo_id IS NOT NULL)'
      ELSE 'CREATE INDEX idx_audit_log_busca_trgm ON public.audit_log USING gin ((((COALESCE(rotulo, ''''::text) || chr(31)) || COALESCE(descricao, ''''::text))) gin_trgm_ops)'
    END;
    IF r.indrelid <> 'public.audit_log'::regclass OR replace(r.def, 'extensions.', '') IS DISTINCT FROM v_def THEN
      RAISE EXCEPTION 'audg660: pos-condicao falhou - definicao inesperada de public.% (%)', v_nome, r.def USING ERRCODE = 'P0001';
    END IF;
    IF NOT r.valido THEN
      RAISE EXCEPTION 'audg660: public.% INVALIDO (pg_index.indisvalid = false) - saida: rodar este arquivo de novo (ele apaga o invalido e recria) ou o _down_drop', v_nome USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

RESET lock_timeout;
RESET statement_timeout;
