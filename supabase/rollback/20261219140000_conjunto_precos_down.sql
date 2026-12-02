-- Volta do PRECO COMPARTILHADO DO CONJUNTO - Task 1: DROP TRIGGER + DROP FUNCTION + DROP TABLE conjunto_precos. Idempotente.
-- Rodar com o SITE ja voltado e DEPOIS dos inversos das tasks posteriores (RPCs da Task 2 escrevem nesta tabela). Os precos de
-- conjunto gravados SE PERDEM com o DROP TABLE (nao ha outro lugar onde morem). DROP TRIGGER em modelos / DROP TABLE com policy:
-- HORARIO CALMO (AccessExclusive em modelos por instantes; o hook supautils pode prender auth/storage ate o COMMIT).
-- Aplicar: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <arquivo>
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL transaction_timeout = '30s';

DROP TRIGGER IF EXISTS trg_conjunto_preco_limpa_orfao ON public.modelos;
DROP FUNCTION IF EXISTS public.fn_conjunto_preco_limpa_orfao();
DROP TABLE IF EXISTS public.conjunto_precos;

COMMIT;
