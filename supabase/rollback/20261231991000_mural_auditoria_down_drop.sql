-- DROP opcional de supabase/migrations/20261231991000_mural_auditoria.sql: NAO HA NADA PARA APAGAR. A ida so troca o texto de uma funcao que ja existia (da 650000) e o inverso
-- (20261231991000_mural_auditoria_down.sql) a devolve ao texto de antes. O arquivo existe para a ordem LIFO do kit ter o par de cada migration; ele so CONFERE que o _down ja rodou e nao muda nada.
-- Recusa (P0001 mural_auditoria_down_drop) se a funcao ainda esta no texto desta migration (ou em qualquer texto que nao seja o da 650000).
-- Trava: nenhuma (so le o catalogo). Idempotente. Nunca roda pelo kit.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
BEGIN
  IF to_regprocedure('public._auditoria_numjson_ok(text,text)') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public._auditoria_numjson_ok(text,text)'))) <> '174c19ff1ae94ea7658a40e10e1eac09' THEN
    RAISE EXCEPTION 'mural_auditoria_down_drop: public._auditoria_numjson_ok(text,text) nao esta no texto da 650000 - rode o 20261231991000_mural_auditoria_down antes' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

COMMIT;
