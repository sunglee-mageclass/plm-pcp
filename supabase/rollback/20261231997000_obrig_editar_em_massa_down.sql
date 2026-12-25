-- Volta da 20261231997000_obrig_editar_em_massa (freio, sem trava de tabela, qualquer horario): o _core passa a recusar com P0001 massa_indisponivel (nada grava; o wrapper fica e so repassa a recusa). Nada de valor gravado e perdido:
-- cards ja editados pela massa ficam como estao. Recusa (P0001 obrig997_down, NADA muda) se alguma das 2 funcoes esta com texto que nao e o da 997000 (nem o de recusa, no _core): outra mudanca por cima. 2x = no-op (idempotente).
-- O _down tem de sair ANTES do _down_drop da 995000: enquanto o _core citar a foto de antes e a conferencia de depois a 995000 nao as apaga.
-- ============================== ACCEPTED-MD5 ==============================
--   public._editar_cards_em_massa_core(jsonb)   DEPOIS c7502bd07b1583fe528f8c03e14a47e9   RECUSA 7cbd37cd159cf81ed3e1f4511147821d   1a VERSAO (so cópia local) 126d64bd1e3b634869c1410138ed164e   2a VERSAO (so cópia local) ad16041d2d501d881d1f2e9f9bf17b36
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
    IF v IS DISTINCT FROM 'c7502bd07b1583fe528f8c03e14a47e9' AND v IS DISTINCT FROM '7cbd37cd159cf81ed3e1f4511147821d' AND v IS DISTINCT FROM '126d64bd1e3b634869c1410138ed164e' AND v IS DISTINCT FROM 'ad16041d2d501d881d1f2e9f9bf17b36' THEN
      RAISE EXCEPTION 'obrig997_down: _editar_cards_em_massa_core com texto inesperado (md5 %) - outra mudanca por cima; nada foi desfeito', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF to_regprocedure('public.editar_cards_em_massa(jsonb)') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.editar_cards_em_massa(jsonb)')));
    IF v IS DISTINCT FROM 'b967a1df0231dfdfb4418c1d7fab06ea' THEN
      RAISE EXCEPTION 'obrig997_down: editar_cards_em_massa com texto inesperado (md5 %) - outra mudanca por cima; nada foi desfeito', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._editar_cards_em_massa_core(_grupos jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- indisponivel (freio do _down): a edicao em massa nao grava nada
  RAISE EXCEPTION 'massa_indisponivel' USING ERRCODE = 'P0001';
END
$function$;

REVOKE EXECUTE ON FUNCTION public._editar_cards_em_massa_core(jsonb) FROM PUBLIC, anon, authenticated;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._editar_cards_em_massa_core(jsonb)'))) IS DISTINCT FROM '7cbd37cd159cf81ed3e1f4511147821d' THEN
    RAISE EXCEPTION 'obrig997_down: o _core nao ficou no texto de recusa' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
