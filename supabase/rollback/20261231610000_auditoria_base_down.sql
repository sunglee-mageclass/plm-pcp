-- Volta da 20261231610000_auditoria_base: NAO HA O QUE DESFAZER sem perder dado - e so GUARDA. A 610000 so ACRESCENTA (6 colunas nulas em audit_log, a tabela audit_falhas e 7 funcoes que
-- ninguem chama enquanto a 620000 nao estiver viva); ficam INERTES. Este arquivo existe para a volta ficar completa e na ordem: ele RECUSA (P0001 `audg610d_620_viva`, NADA muda) enquanto a
-- 620000 estiver viva (fn_audit/_audit_evento_secao ainda chamam as 7 funcoes e gravam nas 6 colunas), e a chave _audit_exige_ator nao pode estar ligada (`audg610d_690_viva`).
-- Para APAGAR de verdade (colunas, tabela e funcoes): 20261231610000_auditoria_base_down_drop.sql, opcional, DEPOIS, em horario calmo.
-- Ordem LIFO: ... -> 690000_down -> 620000_down -> ESTE. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public.fn_audit()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_audit()')));
    IF v = '66172757c884d828a222d78f57ffc0bb' THEN
      RAISE EXCEPTION 'audg610d_620_viva: o fn_audit ainda esta no texto da 620000 (md5 %) - rode o 20261231620000_auditoria_gravadores_down antes; nada foi mudado', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)')));
    IF v = 'ac8e1388b110089943b8ba6720786601' THEN
      RAISE EXCEPTION 'audg610d_620_viva: o _audit_evento_secao ainda esta no texto da 620000 (md5 %) - rode o 20261231620000_auditoria_gravadores_down antes; nada foi mudado', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF to_regprocedure('public._audit_exige_ator()') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public._audit_exige_ator()'))) = 'fafd37b7ffdfbeccd2c04fb39a207c9a' THEN
    RAISE EXCEPTION 'audg610d_690_viva: a chave _audit_exige_ator esta LIGADA - rode o 20261231690000_auditoria_exige_ator_down antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  RAISE NOTICE 'audg610d: nada a desfazer (colunas, audit_falhas e funcoes ficam inertes); para apagar use o _down_drop';
END
$guarda$;

NOTIFY pgrst, 'reload schema';
COMMIT;
