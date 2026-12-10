-- Volta da 20261227100000_modelo_variante_foto_preencher: DROP das 2 funcoes (wrapper e depois o _core). So catalogo; nao ha dado a guardar
-- (a tabela modelo_variante_fotos e as fotos ja gravadas FICAM; modelo_variante_foto_salvar / _salvar_core / _fotos_listar nao sao tocados).
-- Rodar com o SITE ja voltado (o site novo do importador chama a RPC). Idempotente (IF EXISTS).
-- Aplicar fora de transacao: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.modelo_variante_foto_preencher(uuid, uuid, uuid, text);
DROP FUNCTION IF EXISTS public._modelo_variante_foto_preencher_core(uuid, uuid, uuid, text);

NOTIFY pgrst, 'reload schema';

COMMIT;
