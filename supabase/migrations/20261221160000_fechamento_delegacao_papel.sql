-- Fechamento de custo/preco — Task 11.5 (SENSIVEL), I2: delegacao de papel — CATALOGO (so funcoes; NENHUM gatilho aqui: os
-- CREATE TRIGGER sao do arquivo 20261221161000, separado, por causa da trava de tabela).
-- Base: Tasks 1-8 + 11.1..11.4. Plano: docs/superpowers/plans/2026-12-04-fechamento-trava-estrutural.md (secao 5).
--
-- PROBLEMA (revisao da branch, I2): as 4 chaves sem bypass de admin (criacao_planejamento:preco_venda, :preco_atacado, :fechar_custo,
-- :fechar_preco) podem ser concedidas a quem NAO as tem por 2 caminhos:
--   (a) definir_papel_usuario(_user_id,_papel_id,_tenant_id) atribui um papel que as carrega SEM checar a delegacao
--       (set_user_permissions e salvar_papel ja chamam _exige_delegacao_preco; esta RPC nao);
--   (b) escrita DIRETA pela API: tenant_admin tem RLS ALL em papel_permissoes, user_permissions e users (PROVADO na copia: INSERT direto
--       de fechar_custo por papel, e PATCH de users.papel_id, passam). Isso e o arquivo 161000 (gatilhos).
--
-- ESTA MIGRATION (so catalogo, CREATE OR REPLACE / CREATE FUNCTION, nenhuma tabela, nenhum gatilho; trava = so pg_catalog):
--  (1) _perm_efetiva_com_papel(_user_id, _papel_id)  NOVA, STABLE DEFINER: igual a _perm_efetiva, mas com as papel_permissoes do papel
--                                                     INFORMADO (nao o users.papel_id vivo); a excecao do usuario vence. _papel_id NULL = sem papel.
--  (2) definir_papel_usuario(uuid,uuid,uuid)         ALTERADA: depois das validacoes e ANTES do UPDATE, _exige_delegacao_preco(efetivo atual do
--                                                     alvo, efetivo do alvo com o papel novo). Quem nao tem EDITAR de uma das 4 chaves nao muda
--                                                     o que o alvo passa a ter delas (nem concede, nem retira). super_admin passa (a propria
--                                                     _exige_delegacao_preco o libera). Erro: 42501 'preco_sem_delegacao: <chave>' (ASCII).
--  (3) fn_preco_perm_so_rpc() / fn_papel_so_por_rpc() NOVAS, INVOKER, funcoes de gatilho do 161000 (declaradas aqui para o 161000 so ter
--                                                     CREATE TRIGGER). Recusam (42501) escrita DIRETA da API (current_user authenticated/anon)
--                                                     nas 4 chaves (user_permissions/papel_permissoes) e em users.papel_id, a nao ser super admin.
--                                                     RPC DEFINER (current_user = postgres), service_role e CASCADE de FK passam.
-- Funcoes novas: REVOKE EXECUTE de PUBLIC/anon/authenticated (gatilho dispara mesmo assim: EXECUTE so e conferido no CREATE TRIGGER, que
-- roda como o dono). RAISE 5xx so ASCII. Reencadeia o md5 de definir_papel_usuario.
-- Volta: supabase/rollback/20261221160000_fechamento_delegacao_papel_down.sql (restaura definir_papel_usuario, NEUTRALIZA as 2 funcoes de
-- gatilho, dropa _perm_efetiva_com_papel; o DROP dos gatilhos e do _down_drop do 161000).

BEGIN;

-- Passo 0: guarda md5 do VIVO de definir_papel_usuario — RECUSA se divergir (base = corpo da migration papeis_customizados).
DO $guard$
DECLARE
  got text := md5(pg_get_functiondef('public.definir_papel_usuario(uuid,uuid,uuid)'::regprocedure));
BEGIN
  IF got <> '3c666bd2a9783ee7791829773db515b0' THEN
    RAISE EXCEPTION 'fechamento 11.5: md5 do vivo divergente para definir_papel_usuario (vivo %, esperado 3c666bd2a9783ee7791829773db515b0)', got USING ERRCODE = 'P0001';
  END IF;
END $guard$;

-- Dependencias: helper de delegacao e _perm_efetiva.
DO $dep$
BEGIN
  IF to_regprocedure('public._exige_delegacao_preco(jsonb,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'fechamento 11.5: _exige_delegacao_preco(jsonb,jsonb) ausente' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._perm_efetiva(uuid)') IS NULL THEN
    RAISE EXCEPTION 'fechamento 11.5: _perm_efetiva(uuid) ausente' USING ERRCODE = 'P0001';
  END IF;
END $dep$;

-- (1) _perm_efetiva_com_papel: mesma forma de _perm_efetiva (TABLE pagina/pode_ver/pode_editar), papel informado em vez de users.papel_id.
CREATE OR REPLACE FUNCTION public._perm_efetiva_com_papel(_user_id uuid, _papel_id uuid)
 RETURNS TABLE(pagina text, pode_ver boolean, pode_editar boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Excecao do usuario (user_permissions) vence; onde nao ha excecao, herda do papel INFORMADO (papel_permissoes de _papel_id;
  -- NULL = sem papel). FULL JOIN cobre pagina presente so num lado. Espelho de _perm_efetiva.
  WITH u AS (
    SELECT up.pagina, up.pode_ver, up.pode_editar
    FROM public.user_permissions up WHERE up.user_id = _user_id
  ),
  p AS (
    SELECT pp.pagina, pp.pode_ver, pp.pode_editar
    FROM public.papel_permissoes pp
    WHERE _papel_id IS NOT NULL AND pp.papel_id = _papel_id
  )
  SELECT
    COALESCE(u.pagina, p.pagina) AS pagina,
    COALESCE(u.pode_ver, p.pode_ver, false) AS pode_ver,
    COALESCE(u.pode_editar, p.pode_editar, false) AS pode_editar
  FROM u FULL JOIN p ON u.pagina = p.pagina
  WHERE COALESCE(u.pode_ver, p.pode_ver, false)
     OR COALESCE(u.pode_editar, p.pode_editar, false);
$function$;

REVOKE EXECUTE ON FUNCTION public._perm_efetiva_com_papel(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- (2) definir_papel_usuario: delegacao ANTES do UPDATE (validacoes de loja/papel intactas).
CREATE OR REPLACE FUNCTION public.definir_papel_usuario(_user_id uuid, _papel_id uuid, _tenant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid;
BEGIN
  v_tenant := public._papel_tenant_autorizado(_tenant_id);
  -- Alvo é da loja resolvida.
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = _user_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Usuário não pertence à loja';
  END IF;
  -- Papel (quando informado) é da MESMA loja.
  IF _papel_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.papeis WHERE id = _papel_id AND tenant_id = v_tenant
  ) THEN
    RAISE EXCEPTION 'Papel não pertence à loja';
  END IF;
  -- [fechamento 11.5 I2] "nao da o que nao tem": trocar o papel muda o efetivo do alvo. Compara o efetivo de HOJE com o que ele
  -- passaria a ter com o papel novo (excecao do usuario vence nos dois lados). Mudou alguma das 4 chaves (preco_venda, preco_atacado,
  -- fechar_custo, fechar_preco) e quem chama nao tem EDITAR dela -> 42501 'preco_sem_delegacao: <chave>'. super_admin passa.
  PERFORM public._exige_delegacao_preco(
    (SELECT coalesce(jsonb_agg(jsonb_build_object('pagina', e.pagina, 'pode_ver', e.pode_ver, 'pode_editar', e.pode_editar)), '[]'::jsonb)
       FROM public._perm_efetiva(_user_id) e),
    (SELECT coalesce(jsonb_agg(jsonb_build_object('pagina', e.pagina, 'pode_ver', e.pode_ver, 'pode_editar', e.pode_editar)), '[]'::jsonb)
       FROM public._perm_efetiva_com_papel(_user_id, _papel_id) e));
  UPDATE public.users SET papel_id = _papel_id WHERE id = _user_id AND tenant_id = v_tenant;
END;
$function$;

-- (3) Funcoes de gatilho (INVOKER: current_user e o papel de quem escreve; a RPC DEFINER roda como postgres e passa).
CREATE OR REPLACE FUNCTION public.fn_preco_perm_so_rpc()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_chaves text[] := ARRAY['criacao_planejamento:preco_venda', 'criacao_planejamento:preco_atacado', 'criacao_planejamento:fechar_custo', 'criacao_planejamento:fechar_preco'];
BEGIN
  -- Escrita DIRETA pela API (PostgREST: role authenticated/anon) nas 4 chaves de preco/fechamento so passa pelas telas de permissao
  -- (RPCs DEFINER set_user_permissions/salvar_papel, que checam a delegacao). Passam: RPC DEFINER e CASCADE de FK (current_user =
  -- postgres), service_role, migration. super admin passa. OLD e NEW: o UPDATE que RENOMEIA a pagina tambem conta.
  IF current_user IN ('authenticated', 'anon')
     AND NOT public.is_super_admin()
     AND ((TG_OP IN ('INSERT', 'UPDATE') AND NEW.pagina = ANY (v_chaves))
          OR (TG_OP IN ('UPDATE', 'DELETE') AND OLD.pagina = ANY (v_chaves))) THEN
    RAISE EXCEPTION 'preco_sem_delegacao: so pelas telas de permissao' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce(NEW, OLD);
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_papel_so_por_rpc()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- users.papel_id so muda pela RPC definir_papel_usuario (que checa a delegacao). Escrita DIRETA (PATCH/INSERT pela API) que
  -- DEFINE ou MUDA o papel e recusada, exceto super admin. INSERT sem papel e UPDATE que repete o mesmo papel_id nao mudam
  -- permissao: passam. Passam tambem RPC DEFINER, service_role, migration e o ON DELETE SET NULL de papeis (current_user = postgres).
  IF current_user IN ('authenticated', 'anon')
     AND NOT public.is_super_admin()
     AND ((TG_OP = 'INSERT' AND NEW.papel_id IS NOT NULL)
          OR (TG_OP = 'UPDATE' AND NEW.papel_id IS DISTINCT FROM OLD.papel_id)) THEN
    RAISE EXCEPTION 'papel_so_por_rpc' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_preco_perm_so_rpc() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_papel_so_por_rpc() FROM PUBLIC, anon, authenticated;

-- Pos-condicao: as 3 funcoes novas existem (a de efetivo DEFINER, as 2 de gatilho INVOKER), sem EXECUTE para PUBLIC/anon/authenticated;
-- definir_papel_usuario mudou de md5, continua DEFINER, e cita os 2 helpers.
DO $pos$
DECLARE
  f text;
  v_def text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public._perm_efetiva_com_papel(uuid,uuid)', 'public.fn_preco_perm_so_rpc()', 'public.fn_papel_so_por_rpc()'] LOOP
    IF to_regprocedure(f) IS NULL THEN
      RAISE EXCEPTION 'fechamento 11.5: funcao % ausente', f USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('authenticated', f, 'EXECUTE')
       OR has_function_privilege('anon', f, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE p.oid = f::regprocedure AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
      RAISE EXCEPTION 'fechamento 11.5: % nao deveria ter EXECUTE para PUBLIC/anon/authenticated', f USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public._perm_efetiva_com_papel(uuid,uuid)'::regprocedure) THEN
    RAISE EXCEPTION 'fechamento 11.5: _perm_efetiva_com_papel deveria ser SECURITY DEFINER' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.fn_preco_perm_so_rpc()'::regprocedure)
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.fn_papel_so_por_rpc()'::regprocedure) THEN
    RAISE EXCEPTION 'fechamento 11.5: as funcoes de gatilho deveriam ser SECURITY INVOKER (current_user = quem escreve)' USING ERRCODE = 'P0001';
  END IF;
  v_def := pg_get_functiondef('public.definir_papel_usuario(uuid,uuid,uuid)'::regprocedure);
  IF md5(v_def) = '3c666bd2a9783ee7791829773db515b0'
     OR v_def !~ '_exige_delegacao_preco' OR v_def !~ '_perm_efetiva_com_papel'
     OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.definir_papel_usuario(uuid,uuid,uuid)'::regprocedure) THEN
    RAISE EXCEPTION 'fechamento 11.5: definir_papel_usuario nao ficou como esperado (CREATE OR REPLACE nao aplicou?)' USING ERRCODE = 'P0001';
  END IF;
END $pos$;

COMMIT;
