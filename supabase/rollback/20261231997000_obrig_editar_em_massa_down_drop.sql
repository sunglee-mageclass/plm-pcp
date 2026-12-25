-- Apaga o que a 997000 deixa depois do _down (OPCIONAL e em horario calmo): as 2 funcoes editar_cards_em_massa e _editar_cards_em_massa_core. Recusa (P0001 obrig997_down_drop, NADA muda) se: (1) o _down nao foi rodado (o _core fora do
-- texto de recusa) ou o wrapper com texto diferente; (2) outra funcao do banco ainda citar uma das duas (as migrations seguintes: desfazer antes, LIFO). 2x = no-op. Nao apaga mais nada.
-- Sai ANTES do _down_drop da 995000 (o texto do _core citava a foto de antes e a conferencia de depois; depois do _down ele nao cita mais, mas a funcao so some aqui).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 ==============================
--   public._editar_cards_em_massa_core(jsonb)   RECUSA 7cbd37cd159cf81ed3e1f4511147821d
--   public.editar_cards_em_massa(jsonb)         DEPOIS b967a1df0231dfdfb4418c1d7fab06ea
-- ==========================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._editar_cards_em_massa_core(jsonb)') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public._editar_cards_em_massa_core(jsonb)')));
    IF v IS DISTINCT FROM '7cbd37cd159cf81ed3e1f4511147821d' THEN
      RAISE EXCEPTION 'obrig997_down_drop: _editar_cards_em_massa_core ainda nao esta no texto de recusa (md5 %) - rode o _down da 997000 antes (ou desfaca a mudanca que esta por cima)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF to_regprocedure('public.editar_cards_em_massa(jsonb)') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.editar_cards_em_massa(jsonb)')));
    IF v IS DISTINCT FROM 'b967a1df0231dfdfb4418c1d7fab06ea' THEN
      RAISE EXCEPTION 'obrig997_down_drop: editar_cards_em_massa com texto inesperado (md5 %) - outra mudanca por cima', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- nenhuma OUTRA funcao pode citar as duas
  IF EXISTS (SELECT 1 FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND p.proname NOT IN ('editar_cards_em_massa', '_editar_cards_em_massa_core')
                AND p.prosrc ~ 'editar_cards_em_massa') THEN
    RAISE EXCEPTION 'obrig997_down_drop: outra funcao ainda cita editar_cards_em_massa (%)',
      (SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
         AND p.proname NOT IN ('editar_cards_em_massa', '_editar_cards_em_massa_core') AND p.prosrc ~ 'editar_cards_em_massa') USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public.editar_cards_em_massa(jsonb);
DROP FUNCTION IF EXISTS public._editar_cards_em_massa_core(jsonb);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('editar_cards_em_massa', '_editar_cards_em_massa_core')) THEN
    RAISE EXCEPTION 'obrig997_down_drop: sobrou funcao da 997000' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
