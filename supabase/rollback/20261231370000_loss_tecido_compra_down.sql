-- Inverso de supabase/migrations/20261231370000_loss_tecido_compra.sql (LOSS do tecido no Plan. Tecido, Deploy A) - [VERSAO 1: so o helper; as T2/T3 acrescentam a devolucao das 2 funcoes de antes].
-- O QUE FAZ: apaga public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric) (DROP FUNCTION sem CASCADE). Nenhum DADO e tocado (so catalogo).
-- Guarda (`loss370_down`, P0001, nada muda): o helper AUSENTE (no-op: idempotente) ou no DEPOIS da ida (md5); e NENHUMA outra funcao de public cita o nome do helper no texto (prosrc, inclusive comentarios) -
--   desfaca antes quem o chama (a LIFO manda: as funcoes que o usam voltam ao texto de antes ANTES de o helper cair). Pos-condicao: o helper nao existe mais.
-- LIFO: roda DEPOIS do SITE e ANTES do 20261231350000_e1_plano_deriva_todos_down. So catalogo: nenhuma trava de tabela; nada em auth/storage/realtime; qualquer hora.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $down$
DECLARE
  v_oid oid := to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)');
  v text;
  n integer;
  nomes text;
BEGIN
  IF v_oid IS NULL THEN
    RETURN;
  END IF;
  v := md5(pg_get_functiondef(v_oid));
  IF v IS DISTINCT FROM '05c54db352c3d4551a3bd06f57bfb682' THEN
    RAISE EXCEPTION 'loss370_down: public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric) com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', v USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*), string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO n, nomes
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid AND strpos(p.prosrc, '_plan_tecido_metros_variante') > 0;
  IF n > 0 THEN
    RAISE EXCEPTION 'loss370_down: o helper ainda e citado por % funcao(oes) de public (%) - desfaca-as antes', n, nomes USING ERRCODE = 'P0001';
  END IF;
  DROP FUNCTION public._plan_tecido_metros_variante(numeric, numeric, numeric, numeric);
  IF to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)') IS NOT NULL THEN
    RAISE EXCEPTION 'loss370_down: o helper nao foi apagado' USING ERRCODE = 'P0001';
  END IF;
END
$down$;

NOTIFY pgrst, 'reload schema';

COMMIT;
