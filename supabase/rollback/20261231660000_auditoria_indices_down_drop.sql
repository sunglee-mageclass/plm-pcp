-- DROP opcional de supabase/migrations/20261231660000_auditoria_indices.sql.
-- !! FORA DE TRANSACAO (DROP INDEX CONCURRENTLY): psql -v ON_ERROR_STOP=1 -f <este arquivo>; sem BEGIN/COMMIT de proposito.
-- Apaga os 3 indices (validos ou INVALIDOS) SO se a definicao for a da ida (indice homonimo de outra frente = recusa, nada apagado). NAO toca em idx_audit_user
-- nem nos outros indices de public.audit_log. Trava: ShareUpdateExclusiveLock em public.audit_log + espera as transacoes abertas (nao bloqueia escrita);
-- lock_timeout 60s + statement_timeout 15min (como a ida). 55P03/57014 = nada mudou, rodar de novo. Idempotente. Vem ANTES do _down da 20261231650000 (LIFO).
SET client_encoding = 'UTF8';
SET lock_timeout = '60s';
SET statement_timeout = '15min';

DO $guarda$
DECLARE
  r record;
  v_def text;
BEGIN
  FOR r IN
    SELECT c.relname AS nome, i.indrelid, pg_get_indexdef(i.indexrelid) AS def
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_index i ON i.indexrelid = c.oid
     WHERE n.nspname = 'public' AND c.relname IN ('idx_audit_log_tenant_user_created', 'idx_audit_log_tenant_modelo_created', 'idx_audit_log_busca_trgm')
  LOOP
    v_def := CASE r.nome
      WHEN 'idx_audit_log_tenant_user_created' THEN 'CREATE INDEX idx_audit_log_tenant_user_created ON public.audit_log USING btree (tenant_id, user_id, created_at DESC)'
      WHEN 'idx_audit_log_tenant_modelo_created' THEN 'CREATE INDEX idx_audit_log_tenant_modelo_created ON public.audit_log USING btree (tenant_id, modelo_id, created_at DESC) WHERE (modelo_id IS NOT NULL)'
      ELSE 'CREATE INDEX idx_audit_log_busca_trgm ON public.audit_log USING gin ((((COALESCE(rotulo, ''''::text) || chr(31)) || COALESCE(descricao, ''''::text))) gin_trgm_ops)'
    END;
    IF r.indrelid <> 'public.audit_log'::regclass OR replace(r.def, 'extensions.', '') IS DISTINCT FROM v_def THEN
      RAISE EXCEPTION 'audg660_down_drop: public.% com OUTRA definicao (%) - nada apagado', r.nome, r.def USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

DROP INDEX CONCURRENTLY IF EXISTS public.idx_audit_log_busca_trgm;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_audit_log_tenant_modelo_created;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_audit_log_tenant_user_created;

DO $pos$
BEGIN
  IF to_regclass('public.idx_audit_log_tenant_user_created') IS NOT NULL
     OR to_regclass('public.idx_audit_log_tenant_modelo_created') IS NOT NULL
     OR to_regclass('public.idx_audit_log_busca_trgm') IS NOT NULL THEN
    RAISE EXCEPTION 'audg660_down_drop: pos-condicao falhou (algum dos 3 indices ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

RESET lock_timeout;
RESET statement_timeout;
