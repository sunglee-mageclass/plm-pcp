-- Volta da 20261231690000_auditoria_exige_ator: DESLIGA a chave (_audit_exige_ator() volta para `RETURN false`, md5 595d6063a789208ad8bfb6e41a42d5ae). So catalogo, qualquer hora. E o PRIMEIRO passo da volta do banco da
-- auditoria (antes da 620000_down). Efeito: a gravacao critica pela chave de servico sem cabecalho volta a passar como "Sistema (servidor)".
-- Guarda: a chave esta no texto da 690000 ou ja no da 610000 (idempotente; outro = P0001 `audg690d_texto`, NADA muda). NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._audit_exige_ator()') IS NULL THEN
    RAISE EXCEPTION 'audg690d_texto: _audit_exige_ator ausente' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._audit_exige_ator()')));
  IF v NOT IN ('595d6063a789208ad8bfb6e41a42d5ae', 'fafd37b7ffdfbeccd2c04fb39a207c9a') THEN
    RAISE EXCEPTION 'audg690d_texto: public._audit_exige_ator com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._audit_exige_ator()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- A CHAVE do autor obrigatorio (D1/D5). Desligada (false) ate a 20261231690000, que a liga DEPOIS do site novo: com ela ligada, uma gravacao critica pela
  -- chave de servico SEM o cabecalho do autor e recusada (auditoria_sem_autor). STABLE de proposito (nunca IMMUTABLE/inlinavel: a 690000 troca a constante).
  RETURN false;
END
$function$;

REVOKE EXECUTE ON FUNCTION public._audit_exige_ator() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_exige_ator() TO service_role;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._audit_exige_ator()'))) <> '595d6063a789208ad8bfb6e41a42d5ae' THEN
    RAISE EXCEPTION 'audg690d_pos: a chave nao voltou ao texto da 610000' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
