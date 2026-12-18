-- Inverso de supabase/migrations/20261231380000_corvo_quem_pode.sql (Corvo do Sheet, Fase 1, T3).
-- O QUE FAZ: DROP das 2 funcoes NOVAS: public.corvo_quem_pode(uuid, text[]) e public._corvo_mapa_permissao(). So catalogo: nenhum dado e tocado (a frente nao grava dado), nenhuma tabela/coluna muda.
-- Guarda: cada funcao AUSENTE (idempotente) ou no DEPOIS da ida (md5 do cabecalho); outro texto = P0001 `corvo380_down` e nada e dropado (outra frente mexeu; desfaca-a antes).
-- Pos-condicao: as 2 funcoes nao existem (`corvo380_down`).
-- LIFO: roda DEPOIS do SITE (o corvo novo deixa de chamar a RPC) e ANTES de qualquer `_down_drop`/inverso que remova os helpers que a RPC chama (`_tenant_modulo_ligado`, `_avaliar_condicoes_kanban_core`, `_perm_efetiva`).
-- So catalogo: nenhuma trava de tabela; nada em auth/storage/realtime; qualquer hora.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._corvo_mapa_permissao()
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 8f1750cf875d1994f725b520eaf284e1
--   public.corvo_quem_pode(uuid,text[])
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS c7e3b39632f92899486e443d3443edda
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._corvo_mapa_permissao()', '8f1750cf875d1994f725b520eaf284e1'),
      ('public.corvo_quem_pode(uuid,text[])', 'c7e3b39632f92899486e443d3443edda')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'corvo380_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

DROP FUNCTION IF EXISTS public.corvo_quem_pode(uuid, text[]);
DROP FUNCTION IF EXISTS public._corvo_mapa_permissao();

DO $pos$
BEGIN
  IF to_regprocedure('public.corvo_quem_pode(uuid,text[])') IS NOT NULL OR to_regprocedure('public._corvo_mapa_permissao()') IS NOT NULL THEN
    RAISE EXCEPTION 'corvo380_down: as funcoes ainda existem depois do DROP' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
