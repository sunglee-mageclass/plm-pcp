-- Auditoria global (Deploy B, Task 1): a permissao "Ver Auditoria" (chave `auditoria`, e `auditoria:*`) NASCE PROTEGIDA no banco, ANTES de existir em
-- qualquer tela ou RPC de leitura: so o SUPER ADMIN grava a linha em user_permissions; o PAPEL nunca a carrega; gravacao sem JWT de super admin
-- (admin da loja, service_role sem sub, anon) e IGNORADA em silencio (RETURN NULL, sem erro) - a regra que a Integracao ja tem (P-107 A), estendida.
-- Plano: docs/superpowers/plans/2026-12-18-auditoria-global.md (D2 e Review Focus RF-2). Diferente do Lacrado, NAO usa a delegacao de preco
-- (_exige_delegacao_preco): la "quem tem pode dar"; aqui so o super admin da. SO CATALOGO (3 funcoes); nenhum DDL de tabela nem de gatilho; qualquer hora.
--   1. fn_integracao_perm_user() e fn_integracao_perm_papel(): troca EXATA de texto sobre o pg_get_functiondef vivo. Cada `X.pagina LIKE 'integracao:%'`
--      (X = OLD ou NEW) ganha ` OR X.pagina = 'auditoria' OR X.pagina LIKE 'auditoria:%'`, sempre dentro da cadeia de OR/parenteses que ja existe:
--      3 trocas na _user (DELETE, INSERT/UPDATE novo, UPDATE antigo) e 2 na _papel. As linhas da Integracao ficam IGUAIS. Os 2 gatilhos
--      (trg_integracao_perm_user/trg_integracao_perm_papel) ja existem e seguem como estao; os nomes das funcoes nao mudam (nada de overload novo).
--        fn_integracao_perm_user()   md5 ANTES 76ac18993bc8e664ebe7edcf25d29cf9 -> DEPOIS 3c54014ba43ffeacf4d8bd308ad358d9
--        fn_integracao_perm_papel()  md5 ANTES 18b6e1f1e4886204d7116a03356ab7fe -> DEPOIS d897aad745f7ea4700434f90179b952b
--   2. _auditoria_pode() NOVA (auxiliar INTERNA, SECURITY DEFINER, STABLE): is_super_admin() OR is_tenant_admin() OR a permissao EFETIVA `auditoria` com
--      VER em _perm_efetiva(auth.uid()) - a mesma conta de _integracao_pode/_exportar_pode (excecao do usuario vence o papel; sem bypass de admin
--      no 3o termo) mais o admin da loja, como a politica de leitura de audit_log (is_tenant_admin, NAO o role `admin` de user_can_view). EXECUTE
--      revogado de PUBLIC/anon/authenticated e dado a service_role (inv. 9): quem a chama e a RPC de leitura da Task 4 (DEFINER). Nao ha regra nova.
-- Guarda: as dependencias e os 2 gatilhos (ligados, nas tabelas certas) existem; cada funcao esta no ANTES ou no DEPOIS desta migration (idempotente;
-- texto desconhecido = P0001 `audg_perm_texto`, NADA muda). So quando ha o que trocar (alguma funcao ainda no ANTES) ela RECUSA se ja houver linha
-- `auditoria%` em user_permissions/papel_permissoes (`audg_perm_preexistente: N`; alguem a concedeu antes de a protecao existir - confira quem e
-- apague ou ratifique a mao); reaplicar com a protecao viva e no-op e NAO olha as linhas (o super admin ja pode ter concedido). Passo 0 de
-- producao conta: SELECT (SELECT count(*) FROM user_permissions WHERE pagina LIKE 'auditoria%') + (SELECT count(*) FROM papel_permissoes WHERE
-- pagina LIKE 'auditoria%') = 0. A chave so entra no catalogo do site na Task 7: ate la ninguem a tem nem o admin da loja a concede.
-- ORDEM: esta migration e a PRIMEIRA da faixa 600000-690000 (a protecao vem antes de a chave existir em qualquer lugar). Banco ANTES do site.
-- VOLTA (D2): ela NAO e desfeita na volta do deploy - e so protecao, inerte para o site antigo; desfaze-la com a auditoria_listar (Task 4) viva deixaria
-- o admin da loja dar a permissao e o usuario chamar a RPC direto. O _down existe e e testado, mas o proprio _down RECUSA enquanto outra funcao de
-- public citar _auditoria_pode. LIFO com a Integracao: o inverso do delta 7 (20261008100000_down) DERRUBA os 2 gatilhos e as 2 funcoes que protegem a
-- chave tambem - com esta migration viva, nao o rode (sua guarda md5 ja o recusa hoje); se for inevitavel, rode ANTES o _down desta.
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Volta: supabase/rollback/20261231600000_auditoria_permissao_guarda_down.sql (devolve os 2 textos e apaga _auditoria_pode; as linhas `auditoria` FICAM, inertes).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v_u text;
  v_p text;
  v_n bigint;
BEGIN
  IF to_regprocedure('public.fn_integracao_perm_user()') IS NULL OR to_regprocedure('public.fn_integracao_perm_papel()') IS NULL
     OR to_regprocedure('public._perm_efetiva(uuid)') IS NULL OR to_regprocedure('public.is_super_admin()') IS NULL
     OR to_regprocedure('public.is_tenant_admin()') IS NULL THEN
    RAISE EXCEPTION 'audg_perm_dep: fn_integracao_perm_user/fn_integracao_perm_papel/_perm_efetiva/is_super_admin/is_tenant_admin ausentes - aplique a 20261008100000 antes' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgenabled = 'O'
     AND ((t.tgrelid = 'public.user_permissions'::regclass AND t.tgname = 'trg_integracao_perm_user'
           AND t.tgfoid = 'public.fn_integracao_perm_user()'::regprocedure)
       OR (t.tgrelid = 'public.papel_permissoes'::regclass AND t.tgname = 'trg_integracao_perm_papel'
           AND t.tgfoid = 'public.fn_integracao_perm_papel()'::regprocedure));
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'audg_perm_gatilho: esperado trg_integracao_perm_user e trg_integracao_perm_papel ligados (ENABLE padrao) nas tabelas certas, achei % - nada foi mudado', v_n USING ERRCODE = 'P0001';
  END IF;
  v_u := md5(pg_get_functiondef('public.fn_integracao_perm_user()'::regprocedure));
  v_p := md5(pg_get_functiondef('public.fn_integracao_perm_papel()'::regprocedure));
  IF v_u NOT IN ('76ac18993bc8e664ebe7edcf25d29cf9', '3c54014ba43ffeacf4d8bd308ad358d9') THEN
    RAISE EXCEPTION 'audg_perm_texto: public.fn_integracao_perm_user com texto desconhecido (md5 %) - nada foi mudado', v_u USING ERRCODE = 'P0001';
  END IF;
  IF v_p NOT IN ('18b6e1f1e4886204d7116a03356ab7fe', 'd897aad745f7ea4700434f90179b952b') THEN
    RAISE EXCEPTION 'audg_perm_texto: public.fn_integracao_perm_papel com texto desconhecido (md5 %) - nada foi mudado', v_p USING ERRCODE = 'P0001';
  END IF;
  IF v_u = '76ac18993bc8e664ebe7edcf25d29cf9' OR v_p = '18b6e1f1e4886204d7116a03356ab7fe' THEN
    SELECT (SELECT count(*) FROM public.user_permissions WHERE pagina LIKE 'auditoria%')
         + (SELECT count(*) FROM public.papel_permissoes WHERE pagina LIKE 'auditoria%') INTO v_n;
    IF v_n > 0 THEN
      RAISE EXCEPTION 'audg_perm_preexistente: % linha(s) com a chave auditoria%% em user_permissions/papel_permissoes - alguem a concedeu antes de a protecao existir; confira quem e apague ou ratifique a mao antes de aplicar (nada foi mudado)', v_n USING ERRCODE = 'P0001';
    END IF;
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
    IF (OLD.pagina = 'integracao' OR OLD.pagina LIKE 'integracao:%' OR OLD.pagina = 'auditoria' OR OLD.pagina LIKE 'auditoria:%') AND NOT public.is_super_admin()
       AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = OLD.user_id) THEN
      RETURN NULL;
    END IF;
    RETURN OLD;
  END IF;
  IF (NEW.pagina = 'integracao' OR NEW.pagina LIKE 'integracao:%' OR NEW.pagina = 'auditoria' OR NEW.pagina LIKE 'auditoria:%'
      OR (TG_OP = 'UPDATE' AND (OLD.pagina = 'integracao' OR OLD.pagina LIKE 'integracao:%' OR OLD.pagina = 'auditoria' OR OLD.pagina LIKE 'auditoria:%')))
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
  IF NEW.pagina = 'integracao' OR NEW.pagina LIKE 'integracao:%' OR NEW.pagina = 'auditoria' OR NEW.pagina LIKE 'auditoria:%'
     OR (TG_OP = 'UPDATE' AND (OLD.pagina = 'integracao' OR OLD.pagina LIKE 'integracao:%' OR OLD.pagina = 'auditoria' OR OLD.pagina LIKE 'auditoria:%')) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public._auditoria_pode()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public.is_super_admin()
      OR public.is_tenant_admin()
      OR EXISTS (
        SELECT 1 FROM public._perm_efetiva(auth.uid()) e
         WHERE e.pagina = 'auditoria' AND e.pode_ver
      );
$function$;

-- grants (inv. 9: revogar dos TRES; o CREATE OR REPLACE preserva a ACL das 2 que ja existiam e a nova nasce com o padrao da casa)
REVOKE EXECUTE ON FUNCTION public.fn_integracao_perm_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_integracao_perm_papel() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._auditoria_pode() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._auditoria_pode() TO service_role;

DO $pos$
DECLARE
  r record;
  n bigint;
BEGIN
  IF md5(pg_get_functiondef('public.fn_integracao_perm_user()'::regprocedure)) <> '3c54014ba43ffeacf4d8bd308ad358d9'
     OR md5(pg_get_functiondef('public.fn_integracao_perm_papel()'::regprocedure)) <> 'd897aad745f7ea4700434f90179b952b' THEN
    RAISE EXCEPTION 'audg_perm_pos: as 2 funcoes de permissao nao ficaram no texto desta frente' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_integracao_perm_user()', 'fn_integracao_perm_user'),
      ('public.fn_integracao_perm_papel()', 'fn_integracao_perm_papel'),
      ('public._auditoria_pode()', '_auditoria_pode')
    ) AS x(sig, nome) LOOP
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = r.nome) <> 1 THEN
      RAISE EXCEPTION 'audg_perm_pos: % tem mais de 1 assinatura', r.nome USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0) THEN
      RAISE EXCEPTION 'audg_perm_pos: % executavel por PUBLIC/anon/authenticated', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT has_function_privilege('service_role', 'public._auditoria_pode()'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'audg_perm_pos: _auditoria_pode sem EXECUTE para service_role' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgenabled = 'O'
     AND ((t.tgrelid = 'public.user_permissions'::regclass AND t.tgname = 'trg_integracao_perm_user')
       OR (t.tgrelid = 'public.papel_permissoes'::regclass AND t.tgname = 'trg_integracao_perm_papel'));
  IF n <> 2 THEN
    RAISE EXCEPTION 'audg_perm_pos: esperado 2 gatilhos de permissao ligados, achei %', n USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
