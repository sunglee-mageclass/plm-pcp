-- Volta da 20261221110000_fechamento_rpcs (Task 2 do fechamento): remove os 4 wrappers e os 4 _core (nada mais; colunas e permissoes da Task 1 ficam).
-- Rodar com o SITE ja voltado (o front novo chama as RPCs) e ANTES do _down da 20261221100000 (que dropa as colunas que estas funcoes leem).
-- Wrappers primeiro (eles chamam o _core). Idempotente.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DROP FUNCTION IF EXISTS public.fechar_custo(uuid);
DROP FUNCTION IF EXISTS public.reabrir_custo(uuid);
DROP FUNCTION IF EXISTS public.fechar_preco(uuid, text);
DROP FUNCTION IF EXISTS public.reabrir_preco(uuid, text);
DROP FUNCTION IF EXISTS public._fechar_custo_core(uuid);
DROP FUNCTION IF EXISTS public._reabrir_custo_core(uuid);
DROP FUNCTION IF EXISTS public._fechar_preco_core(uuid, text);
DROP FUNCTION IF EXISTS public._reabrir_preco_core(uuid, text);

NOTIFY pgrst, 'reload schema';
COMMIT;
