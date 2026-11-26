-- ROLLBACK da 20261216160000_shooting_definir: remove a RPC de escrita do shooting por cor.
-- Nada mais muda (a coluna shooting_variantes e o gatilho da 20261216150000 ficam; os valores gravados ficam).
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. Site ANTES do banco (o site novo chama a RPC).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.shooting_definir(uuid, jsonb);

COMMIT;

NOTIFY pgrst, 'reload schema';
