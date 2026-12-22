-- DROP opcional de supabase/migrations/20261231990000_mural_adesivo_tamanho.sql: NAO HA NADA PARA APAGAR ALEM DO QUE O _down JA APAGA. O inverso (20261231990000_mural_adesivo_tamanho_down.sql) ja tira as 2 funcoes, o CHECK e as 2 colunas
-- (esta migration nao cria tabela, indice nem gatilho). O arquivo existe para a ordem LIFO do kit ter o par de cada migration; ele so CONFERE que o _down desta ja rodou e nao muda nada. Recusa (P0001 mural_tamanho_down_drop)
-- se ainda existe alguma das 2 funcoes, a coluna `largura` ou `altura` de mural_adesivos ou o CHECK `mural_adesivos_tamanho_valido`.
-- Trava: nenhuma (so le o catalogo). Idempotente. Nunca roda pelo kit.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
BEGIN
  IF to_regprocedure('public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)') IS NOT NULL
     OR to_regprocedure('public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'mural_adesivos' AND c.column_name IN ('largura', 'altura'))
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conname = 'mural_adesivos_tamanho_valido') THEN
    RAISE EXCEPTION 'mural_tamanho_down_drop: a ida ainda esta viva (funcao, coluna ou CHECK do tamanho) - rode o 20261231990000_mural_adesivo_tamanho_down antes' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

COMMIT;
