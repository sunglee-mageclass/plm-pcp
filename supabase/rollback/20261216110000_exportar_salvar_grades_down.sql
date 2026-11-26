-- ROLLBACK da 20261216110000_exportar_salvar_grades: remove a RPC de escrita da grade planejada do Exportar dados.
-- Nada mais muda (_salvar_grade_revenda_core e a leitura da 20261216100000 ficam). Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- Site ANTES do banco (o site novo chama a RPC).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.exportar_salvar_grades(jsonb);

COMMIT;

NOTIFY pgrst, 'reload schema';
