-- ROLLBACK da 20261215110000_exportar_salvar_produtos: remove a RPC de escrita da grade editavel do Exportar dados.
-- Nada mais muda (a leitura da 20261215100000 fica). Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo> (fora de transacao de teste).
-- Site ANTES do banco (o site novo chama a RPC).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.exportar_salvar_produtos(jsonb);

COMMIT;

NOTIFY pgrst, 'reload schema';
