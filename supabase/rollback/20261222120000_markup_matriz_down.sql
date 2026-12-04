-- Volta da T3 do Markup Avancado (20261222120000_markup_matriz.sql): DROP das 2 funcoes de leitura.
-- Sem GUC (so leitura/aditiva: nenhuma tabela/dado/gatilho). Idempotente. LIFO: roda DEPOIS do SITE voltado
-- e ANTES do _down da T2 (20261222110000) por convencao (nenhum inverso confere estas funcoes).
-- Aplicar: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.markup_matriz(text, uuid, uuid, uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public._markup_matriz_core(uuid, text, uuid, uuid, uuid, uuid, boolean);

COMMIT;
