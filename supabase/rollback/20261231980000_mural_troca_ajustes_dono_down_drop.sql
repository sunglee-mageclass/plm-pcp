-- DROP opcional de supabase/migrations/20261231980000_mural_troca_ajustes_dono.sql: NAO HA NADA PARA APAGAR. Esta migration nao cria tabela, coluna, indice, gatilho nem funcao: so troca o texto de
-- _mural_pedir_troca_core e _mural_decidir_troca_core, que a 960000 cria (quem as apaga e o _down_drop da 960000). O arquivo existe para a ordem LIFO do kit ter o par de cada migration; ele so CONFERE que o _down desta
-- ja rodou (as 2 funcoes de volta ao texto da 960000, md5 c6a1078938ee8d72b220768fff51130b e 6274e4e91a4f51dd29cc20cac4849d66, ou ausentes) e nao muda nada. Recusa (P0001 mural_ajustes_down_drop) se uma delas ainda esta no texto da 980000.
-- Trava: nenhuma (so le o catalogo). Idempotente. Nunca roda pelo kit.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'c6a1078938ee8d72b220768fff51130b'),
      ('public._mural_decidir_troca_core(uuid,boolean,text)', '6274e4e91a4f51dd29cc20cac4849d66')
    ) AS f(sig, antes)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v <> r.antes THEN
      RAISE EXCEPTION 'mural_ajustes_down_drop: % nao esta no texto da 960000 (md5 %) - rode o 20261231980000_mural_troca_ajustes_dono_down antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

COMMIT;
