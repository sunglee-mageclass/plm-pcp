-- Volta da 20261231600000_auditoria_permissao_guarda: devolve os 2 textos de ANTES (fn_integracao_perm_user md5 76ac18993bc8e664ebe7edcf25d29cf9; fn_integracao_perm_papel
-- md5 18b6e1f1e4886204d7116a03356ab7fe) por CREATE OR REPLACE e apaga _auditoria_pode() (so catalogo, qualquer hora). Os md5 DEPOIS, que a guarda aceita, sao
-- 3c54014ba43ffeacf4d8bd308ad358d9 e d897aad745f7ea4700434f90179b952b.
-- ESTE ARQUIVO NAO roda na volta do deploy (D2 do plano 2026-12-18-auditoria-global): a 600000 e so protecao, inerte para o site antigo, e fica. Existe e e
-- testado para o caso de a frente toda ser desfeita; desfazer a protecao com a auditoria_listar (Task 4) viva deixaria o admin da loja dar a permissao.
-- Por isso ele RECUSA (P0001 `audg_perm_down:`, NADA muda) enquanto outra funcao de public citar _auditoria_pode (varre o prosrc, comentarios inclusive):
-- desfaca antes a que a usa (a RPC de leitura da Task 4). Guarda de texto: cada funcao tem de estar no DEPOIS desta frente ou ja no ANTES (idempotente:
-- 2a vez = no-op); texto desconhecido = P0001 `audg_perm_down:` e NADA muda. Linhas `auditoria` ja gravadas em user_permissions FICAM (inertes: sem a
-- protecao o admin da loja volta a poder mexer nelas, e nada as le); a ida seguinte RECUSA com elas (`audg_perm_preexistente`) ate alguem confere-las.
-- Ordem LIFO: ... -> 650000_down (RPC de leitura) -> ESTE. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
  n bigint;
BEGIN
  IF to_regprocedure('public.fn_integracao_perm_user()') IS NULL OR to_regprocedure('public.fn_integracao_perm_papel()') IS NULL THEN
    RAISE EXCEPTION 'audg_perm_down: fn_integracao_perm_user/fn_integracao_perm_papel ausentes' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef('public.fn_integracao_perm_user()'::regprocedure));
  IF v NOT IN ('76ac18993bc8e664ebe7edcf25d29cf9', '3c54014ba43ffeacf4d8bd308ad358d9') THEN
    RAISE EXCEPTION 'audg_perm_down: public.fn_integracao_perm_user com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef('public.fn_integracao_perm_papel()'::regprocedure));
  IF v NOT IN ('18b6e1f1e4886204d7116a03356ab7fe', 'd897aad745f7ea4700434f90179b952b') THEN
    RAISE EXCEPTION 'audg_perm_down: public.fn_integracao_perm_papel com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname <> '_auditoria_pode' AND p.prosrc ~ '_auditoria_pode';
  IF n > 0 THEN
    RAISE EXCEPTION 'audg_perm_down: % funcao(oes) de public ainda citam _auditoria_pode (a RPC de leitura da auditoria) - desfaca-as antes; nada foi mudado', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_integracao_perm_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF (OLD.pagina = 'integracao' OR OLD.pagina LIKE 'integracao:%') AND NOT public.is_super_admin()
       AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = OLD.user_id) THEN
      RETURN NULL;
    END IF;
    RETURN OLD;
  END IF;
  IF (NEW.pagina = 'integracao' OR NEW.pagina LIKE 'integracao:%'
      OR (TG_OP = 'UPDATE' AND (OLD.pagina = 'integracao' OR OLD.pagina LIKE 'integracao:%')))
     AND NOT public.is_super_admin() THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public.fn_integracao_perm_papel()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.pagina = 'integracao' OR NEW.pagina LIKE 'integracao:%'
     OR (TG_OP = 'UPDATE' AND (OLD.pagina = 'integracao' OR OLD.pagina LIKE 'integracao:%')) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END
$function$;

DROP FUNCTION IF EXISTS public._auditoria_pode();

REVOKE EXECUTE ON FUNCTION public.fn_integracao_perm_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_integracao_perm_papel() FROM PUBLIC, anon, authenticated;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef('public.fn_integracao_perm_user()'::regprocedure)) <> '76ac18993bc8e664ebe7edcf25d29cf9'
     OR md5(pg_get_functiondef('public.fn_integracao_perm_papel()'::regprocedure)) <> '18b6e1f1e4886204d7116a03356ab7fe' THEN
    RAISE EXCEPTION 'audg_perm_down_pos: as 2 funcoes nao voltaram ao texto de antes' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._auditoria_pode()') IS NOT NULL THEN
    RAISE EXCEPTION 'audg_perm_down_pos: _auditoria_pode ainda existe' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
