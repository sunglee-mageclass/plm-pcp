-- Volta COMPLETA da 20261231670000_auditoria_passado (OPCIONAL, DEPOIS do _down): apaga as 3 funcoes (_audit_passado_rodar, _audit_passado_desfazer, _audit_passado_resumo) e a tabela audit_passado_marca.
-- Nenhuma linha de audit_log e mexida. Recusas (P0001, NADA muda):
--   sem a confirmacao `SET app.confirmo_apagar_auditoria_passado = 'sim';` (na MESMA sessao, antes de rodar o arquivo; GUC de SESSAO, nao SET LOCAL) (`audg670x_confirma`);
--   marcas vivas (`audg670x_marcas`: rode antes o _down, senao as linhas preenchidas ficariam sem como voltar);
--   outra funcao de public citando as 3 funcoes ou a tabela (`audg670x_em_uso`; varre o prosrc, comentarios inclusive).
-- ORDEM: este _down_drop vem ANTES do _down_drop da 610000 (as funcoes citam _audit_verbo; o da 610000 recusa enquanto existirem). Idempotente. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  n bigint;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_auditoria_passado', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'audg670x_confirma: apagar a passagem do passado tira as funcoes e a tabela de marcas; confirme com SET app.confirmo_apagar_auditoria_passado = ''sim'' (sessao) - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.audit_passado_marca') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.audit_passado_marca' INTO n;
    IF n > 0 THEN
      RAISE EXCEPTION 'audg670x_marcas: % linha(s) de audit_log ainda marcadas pela ida; rode antes o 20261231670000_auditoria_passado_down - nada foi mudado', n USING ERRCODE = 'P0001';
    END IF;
  END IF;
  SELECT count(*) INTO n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname NOT IN ('_audit_passado_rodar', '_audit_passado_desfazer', '_audit_passado_resumo')
     AND p.prosrc ~ '(_audit_passado_(rodar|desfazer|resumo)|audit_passado_marca)\y';
  IF n > 0 THEN
    RAISE EXCEPTION 'audg670x_em_uso: % funcao(oes) de public ainda citam a passagem do passado - desfaca-as antes; nada foi mudado', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public._audit_passado_rodar(integer);
DROP FUNCTION IF EXISTS public._audit_passado_desfazer(integer);
DROP FUNCTION IF EXISTS public._audit_passado_resumo();
DROP TABLE IF EXISTS public.audit_passado_marca;

DO $pos$
BEGIN
  IF to_regclass('public.audit_passado_marca') IS NOT NULL OR to_regprocedure('public._audit_passado_rodar(integer)') IS NOT NULL
     OR to_regprocedure('public._audit_passado_desfazer(integer)') IS NOT NULL OR to_regprocedure('public._audit_passado_resumo()') IS NOT NULL THEN
    RAISE EXCEPTION 'audg670x_pos: ficou algo da passagem do passado (tabela ou funcao)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
