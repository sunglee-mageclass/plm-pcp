-- Inverso (FREIO sem trava de tabela) de supabase/migrations/20261231999920_cq_pcp_rebaixa_expedicao.sql:
--   troca o corpo de public.fn_rebaixa_cq_pcp() pelo texto NEUTRO (RETURN NULL, sem citar nenhum objeto; md5 a781e5ec49435577d61dac26d00c3e14).
--   Os 5 gatilhos FICAM de pe (nada de DROP TRIGGER, nenhuma trava de tabela): disparam e nao fazem nada. O CQ do PCP deixa de voltar sozinho a pendente quando a Expedicao e desfeita;
--   o que ja foi rebaixado fica como esta. Nenhum dado muda.
-- Guarda: a funcao esta no texto DEPOIS da ida (md5 34aed4bbf3faa3a5d53883f14244f6d8) ou ja no NEUTRO (idempotente); outro texto = recusa (P0001 cqpcp999920_down). Funcao ausente (depois do
--   _down_drop) = nada a fazer.
-- Trava: nenhuma de tabela (CREATE OR REPLACE FUNCTION so mexe no catalogo). Qualquer hora.
-- Ordem (LIFO): SITE primeiro, depois ESTE, depois 20261231999910_cq_pcp_auditoria_valores_down e 20261231999900_cq_pcp_config_e_medidas_down.
-- Limpeza completa (opcional, horario calmo): 20261231999920_cq_pcp_rebaixa_expedicao_down_drop.sql (DROP TRIGGER x5 + DROP FUNCTION).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public.fn_rebaixa_cq_pcp()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_rebaixa_cq_pcp()')));
    IF v NOT IN ('34aed4bbf3faa3a5d53883f14244f6d8', 'a781e5ec49435577d61dac26d00c3e14') THEN
      RAISE EXCEPTION 'cqpcp999920_down: public.fn_rebaixa_cq_pcp() com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes (nada foi mudado)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

DO $volta$
BEGIN
  IF to_regprocedure('public.fn_rebaixa_cq_pcp()') IS NOT NULL THEN
    EXECUTE $texto$CREATE OR REPLACE FUNCTION public.fn_rebaixa_cq_pcp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN NULL;
END
$function$$texto$;
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.fn_rebaixa_cq_pcp() FROM PUBLIC, anon, authenticated';
  END IF;
END
$volta$;

DO $pos$
BEGIN
  IF to_regprocedure('public.fn_rebaixa_cq_pcp()') IS NOT NULL THEN
    IF md5(pg_get_functiondef(to_regprocedure('public.fn_rebaixa_cq_pcp()'))) IS DISTINCT FROM 'a781e5ec49435577d61dac26d00c3e14' THEN
      RAISE EXCEPTION 'cqpcp999920_down_pos: public.fn_rebaixa_cq_pcp() nao ficou no texto neutro esperado' USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', 'public.fn_rebaixa_cq_pcp()', 'EXECUTE') OR has_function_privilege('authenticated', 'public.fn_rebaixa_cq_pcp()', 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure('public.fn_rebaixa_cq_pcp()') AND a.grantee = 0) THEN
      RAISE EXCEPTION 'cqpcp999920_down_pos: ACL da funcao neutra fora do esperado' USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$pos$;

COMMIT;
