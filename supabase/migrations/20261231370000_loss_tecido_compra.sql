-- LOSS do tecido no Plan. Tecido (Deploy A, 17/dez/2026) - T1: a FONTE UNICA da conta de metros de tecido em SQL. Desenho: docs/superpowers/specs/2026-12-17-loss-tecido-design.md (3.1 e 6).
-- [VERSAO 1 de 3 deste MESMO arquivo: so o helper. A T2 acrescenta a necessidade (_plan_tecido_nec_variante_core) e a T3 a previa do pedido (_plan_tecido_previa_pedido_core); o gerador fora do git
--  regenera este arquivo e o _down a cada tarefa. Ainda NAO aplicada na copia nem em producao.]
-- O QUE FAZ (nesta versao): 1 CREATE FUNCTION NOVO; nenhum objeto antigo muda e nenhum dado muda:
--   public._plan_tecido_metros_variante(_consumo numeric, _loss numeric, _grade numeric, _mult numeric) RETURNS numeric - LANGUAGE sql IMMUTABLE, SET search_path = public (nao e STRICT, nao e DEFINER):
--   coalesce(_consumo,0) * (1 + coalesce(_loss,0)/100.0) * coalesce(_grade,0) * coalesce(_mult,1), SEM arredondar (a previa do pedido arredonda o deficit a 4 casas, como hoje).
--   Espelho TS: metrosVariante (src/lib/plan-tecido/calc.ts). Anti-drift SQL x TS: tests/fixtures/loss-tecido-casos.ts (tests/unit/plan-tecido-loss.test.ts e tests/integration/loss-tecido.test.ts).
--   EXECUTE revogado de PUBLIC/anon/authenticated = o padrao da _custo_linha (20261019300000): quem a chama sao as funcoes DEFINER (donas: postgres).
-- GUARDA (idempotente: aplicar de novo e no-op): o helper AUSENTE ou no DEPOIS; outro texto = P0001 `loss370_fn` e nada muda.
-- POS-CONDICAO (`loss370_pos`): md5 DEPOIS do helper, dono postgres, 1 assinatura por nome, sem EXECUTE para PUBLIC/anon/authenticated.
-- TRAVAS: so catalogo (CREATE FUNCTION); nenhuma trava de tabela, nada em auth/storage/realtime. Pode rodar a QUALQUER hora.
-- DEPLOY: banco ANTES do site, no kit conjunto do Deploy A, DEPOIS da 350000 (... 340000 -> 350000 -> 370000 -> SITE). Site velho + banco novo: inofensivo (a funcao nova so e chamada pelas T2/T3).
-- VOLTA (LIFO; o SITE volta PRIMEIRO): SITE -> 20261231370000_loss_tecido_compra_down (apaga o helper SO se nenhuma funcao de public o cita; senao P0001 `loss370_down`) ANTES do 20261231350000_e1_plano_deriva_todos_down.
--   Nenhum dado muda (ida ou volta).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza). Gerada por script fora do git; o md5 DEPOIS foi PROVADO aplicando numa txn revertida.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 05c54db352c3d4551a3bd06f57bfb682
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: o helper ausente ou no DEPOIS
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)')));
  IF v IS NOT NULL AND v IS DISTINCT FROM '05c54db352c3d4551a3bd06f57bfb682' THEN
    RAISE EXCEPTION 'loss370_fn: public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric) com texto inesperado (md5 %) - nao sobrescrevo', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) O HELPER (funcao NOVA) + o REVOKE dos 3 (inv. 9)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._plan_tecido_metros_variante(_consumo numeric, _loss numeric, _grade numeric, _mult numeric)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- [loss-tecido T1] FONTE UNICA da conta de metros de tecido: consumo x (1 + perda/100) x grade x multiplicador, SEM arredondar
  -- (a previa do pedido arredonda o deficit a 4 casas). Espelho TS: metrosVariante (src/lib/plan-tecido/calc.ts). Nulo: consumo/perda/grade = 0, multiplicador = 1.
  SELECT coalesce(_consumo,0) * (1 + coalesce(_loss,0)/100.0) * coalesce(_grade,0) * coalesce(_mult,1);
$function$
;

REVOKE EXECUTE ON FUNCTION public._plan_tecido_metros_variante(numeric, numeric, numeric, numeric) FROM PUBLIC, anon, authenticated;

-- ======================================================================================================================================
-- 2) POS-CONDICOES: md5 DEPOIS, dono postgres, 1 assinatura por nome, sem EXECUTE para PUBLIC/anon/authenticated
-- ======================================================================================================================================
DO $pos$
DECLARE
  v_oid oid := to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)');
BEGIN
  IF v_oid IS NULL OR md5(pg_get_functiondef(v_oid)) IS DISTINCT FROM '05c54db352c3d4551a3bd06f57bfb682' THEN
    RAISE EXCEPTION 'loss370_pos: public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric) nao ficou no DEPOIS esperado (05c54db352c3d4551a3bd06f57bfb682)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT p.proowner::regrole::text FROM pg_proc p WHERE p.oid = v_oid) IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'loss370_pos: o helper tem de ser do postgres (as funcoes DEFINER que o chamam sao do postgres)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_plan_tecido_metros_variante') <> 1 THEN
    RAISE EXCEPTION 'loss370_pos: sobrecarga inesperada do helper' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('public', v_oid, 'EXECUTE') OR has_function_privilege('anon', v_oid, 'EXECUTE') OR has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'loss370_pos: o helper ficou com EXECUTE para PUBLIC/anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
