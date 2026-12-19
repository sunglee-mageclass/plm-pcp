-- Inverso de supabase/migrations/20261231660000_auditoria_indices.sql.
-- NO-OP DOCUMENTADO: os 3 indices so aceleram a leitura da Auditoria; nada grava por eles nem depende deles - FICAM. Apagar de verdade =
-- supabase/rollback/20261231660000_auditoria_indices_down_drop.sql (opcional, depois, fora de transacao). Volta LIFO: este arquivo vem ANTES do 20261231650000_down.
-- Trava: nenhuma.
SET client_encoding = 'UTF8';
DO $nada$
BEGIN
  RAISE NOTICE 'audg660_down: no-op - os indices idx_audit_log_tenant_user_created, idx_audit_log_tenant_modelo_created e idx_audit_log_busca_trgm ficam; apagar = o _down_drop (DROP INDEX CONCURRENTLY)';
END
$nada$;
