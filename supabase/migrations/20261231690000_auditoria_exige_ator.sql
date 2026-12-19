-- Auditoria global (Deploy B, Task 2, parte 3 de 3): LIGA a chave do autor obrigatorio. Troca EXATA de texto de UMA funcao: _audit_exige_ator() passa de `RETURN false` para `RETURN true` (D1/D5).
-- Com a chave ligada, uma gravacao CRITICA (baixa de estoque, usuarios/papeis/permissoes, pagar/desfazer parcela, fechar/reabrir custo/preco/lacrado) feita pela CHAVE DE SERVICO sem o cabecalho do autor
-- (x-sistrama-ator) ou com um autor que nao existe e RECUSADA (P0001 auditoria_sem_autor: <tabela>), nao engolida. Login comum, cabecalho valido e gravacao sem claims (migration, psql: "Sistema (manutencao)")
-- passam; a gravacao comum (nao critica) tambem.
-- POR QUE FICA DE FORA DO GANCHO DE TESTE E VAI DEPOIS DO SITE: o site ANTIGO nao manda o cabecalho, entao ligar a chave antes do site novo recusaria toda gravacao critica feita por servidor. Ordem do deploy:
-- 610000 -> 620000 -> SITE -> (conferir que o site manda o cabecalho) -> 690000. A chave nasce FALSE na 610000.
-- ACCEPTED-MD5 (md5 do pg_get_functiondef):
--   public._audit_exige_ator()  ANTES 595d6063a789208ad8bfb6e41a42d5ae  DEPOIS fafd37b7ffdfbeccd2c04fb39a207c9a
-- Guarda: a 620000 esta viva (fn_audit e _audit_evento_secao no texto dela; senao `audg690_620`) e a chave esta no texto da 610000 ou da 690000 (idempotente; outro = P0001 `audg690_texto`, NADA muda).
-- So catalogo (CREATE OR REPLACE de 1 funcao), qualquer hora. Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Volta: supabase/rollback/20261231690000_auditoria_exige_ator_down.sql (devolve o `RETURN false`; e o PRIMEIRO passo da volta, antes da 620000_down).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public.fn_audit()') IS NULL OR to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)') IS NULL
     OR md5(pg_get_functiondef(to_regprocedure('public.fn_audit()'))) <> '2b907aa7457ce5b39c94fa80b5f56ce1'
     OR md5(pg_get_functiondef(to_regprocedure('public._audit_evento_secao(uuid,uuid,text,text,jsonb)'))) <> '84e7fd337f910eee2ecf7b8e2f08e484' THEN
    RAISE EXCEPTION 'audg690_620: a 20261231620000 nao esta viva (fn_audit/_audit_evento_secao fora do texto dela) - aplique-a antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._audit_exige_ator()') IS NULL THEN
    RAISE EXCEPTION 'audg690_620: _audit_exige_ator ausente - aplique a 20261231610000 antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._audit_exige_ator()')));
  IF v NOT IN ('595d6063a789208ad8bfb6e41a42d5ae', 'fafd37b7ffdfbeccd2c04fb39a207c9a') THEN
    RAISE EXCEPTION 'audg690_texto: public._audit_exige_ator com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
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
  RETURN true;
END
$function$;

REVOKE EXECUTE ON FUNCTION public._audit_exige_ator() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._audit_exige_ator() TO service_role;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._audit_exige_ator()'))) <> 'fafd37b7ffdfbeccd2c04fb39a207c9a' THEN
    RAISE EXCEPTION 'audg690_pos: a chave nao ficou no texto da 690000' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._audit_exige_ator()'::regprocedure, 'EXECUTE') OR has_function_privilege('authenticated', 'public._audit_exige_ator()'::regprocedure, 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public._audit_exige_ator()'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'audg690_pos: _audit_exige_ator com EXECUTE errado (so service_role)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
