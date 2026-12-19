-- Auditoria global (Deploy B, Task 6, rodada 1): UMA funcao do banco para TROCAR O ACESSO de uma pessoa - o cadastro em `users` (nome, e-mail, papel, loja) e o papel em `user_roles` - numa
-- transacao so. Antes (achados I1/M1/M2 da revisao da Task 6) o servidor fazia isso em passos soltos: gravava `users`, gravava o papel novo, apagava os antigos e, se um passo dava erro, "desfazia"
-- as cegas. Erro nao quer dizer "nao gravou" (a resposta pode se perder depois do COMMIT) e duas trocas ao mesmo tempo se cruzavam: sobrava papel a mais, faltava papel, a lista mentia.
-- Agora: a funcao TRAVA a pessoa (FOR UPDATE na linha de `users`, como PRIMEIRO comando), grava os dados de `users` (inclusive a loja; super admin e global: loja NULL) e deixa EXATAMENTE
-- UM papel (o pedido) em `user_roles`; no fim le tudo de novo e confere. Ou grava tudo ou nao grava nada (um erro em qualquer passo desfaz a funcao inteira).
-- Modo editar (_criar = false): a pessoa precisa existir em `users` (senao P0001 acesso_usuario_nao_encontrado). Modo criar (_criar = true): INSERT em `users` (ativo) + papel; se ja existe,
-- P0001 acesso_usuario_ja_existe. Mesmo papel que a pessoa ja tem NAO e apagado nem regravado; so o que sobra sai. `users` e gravado ANTES do papel (a Auditoria resolve a loja das linhas de
-- papel lendo `users.tenant_id` no momento do gatilho). Os gatilhos da Auditoria seguem registrando com o autor e o clique do cabecalho da chave de servico (a funcao so le o que o gatilho le).
-- EXECUTE SO para service_role (o servidor; as checagens de QUEM PODE continuam la, iguais); SECURITY DEFINER com search_path fixo. O corpo NAO cita a palavra da frente de Auditoria: o
-- `_down_drop` da 20261231610000 varre o texto de TODAS as funcoes de public.
-- ACCEPTED-MD5 (md5 do pg_get_functiondef):
--   public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)  ANTES (ausente: funcao NOVA)  DEPOIS f05ebd95f2c2193ec4a0bc073cab20a0
-- Guarda: `users`, `user_roles` com UNIQUE (user_id, role) e o enum com os 3 papeis (senao `audg680_dep`); nenhuma outra assinatura com esse nome (`audg680_assinatura`); a funcao ausente OU no
-- texto DEPOIS (idempotente; outro texto = P0001 `audg680_texto`, NADA muda). Independe das outras migrations da frente (610000..690000): serve para o banco de hoje e para o banco novo.
-- So catalogo (1 CREATE OR REPLACE), qualquer hora. Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de uma transacao de teste (o COMMIT vaza).
-- ORDEM: BANCO ANTES DO SITE (o site novo chama a funcao; site novo + banco sem ela = erro claro "atualizacao do banco pendente"). Site velho + banco novo = funciona como antes.
-- Volta: supabase/rollback/20261231680000_admin_trocar_acesso_down.sql (so GUARDA: a funcao fica inerte para o site antigo) e _down_drop.sql (apaga a funcao; opcional, depois do SITE antigo no ar).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regclass('public.users') IS NULL OR to_regclass('public.user_roles') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM pg_index i
        WHERE i.indrelid = 'public.user_roles'::regclass AND i.indisunique AND i.indpred IS NULL AND i.indnkeyatts = 2
          AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text) FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[])) = ARRAY['role', 'user_id']::text[]
     )
     OR to_regtype('public.app_role') IS NULL
     OR (SELECT count(*) FROM pg_enum e WHERE e.enumtypid = 'public.app_role'::regtype AND e.enumlabel IN ('user', 'tenant_admin', 'super_admin')) <> 3 THEN
    RAISE EXCEPTION 'audg680_dep: users/user_roles (com UNIQUE user_id+role) ou o tipo app_role (user, tenant_admin, super_admin) fora do esperado - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'admin_trocar_acesso'
       AND p.oid IS DISTINCT FROM to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)')::oid
  ) THEN
    RAISE EXCEPTION 'audg680_assinatura: ja existe outra funcao public.admin_trocar_acesso com assinatura diferente - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)')));
    IF v <> 'f05ebd95f2c2193ec4a0bc073cab20a0' THEN
      RAISE EXCEPTION 'audg680_texto: public.admin_trocar_acesso com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.admin_trocar_acesso(_user_id uuid, _role text, _tenant_id uuid, _nome text, _email text, _criar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_role public.app_role;
  v_tenant uuid;
  v_ant public.users%ROWTYPE;
  v_dep public.users%ROWTYPE;
  v_papeis_ant text[];
  v_papeis text[];
  v_antes jsonb := NULL;
BEGIN
  -- 1. Pre-condicoes, ANTES de ler ou gravar qualquer coisa (mensagens so em ASCII).
  IF _user_id IS NULL OR _nome IS NULL OR btrim(_nome) = '' OR _email IS NULL OR btrim(_email) = '' THEN
    RAISE EXCEPTION 'acesso_dados_invalidos: informe a pessoa, o nome e o e-mail' USING ERRCODE = 'P0001';
  END IF;
  IF _role IS NULL OR _role NOT IN ('user', 'tenant_admin', 'super_admin') THEN
    RAISE EXCEPTION 'acesso_papel_invalido: %', left(coalesce(_role, ''), 40) USING ERRCODE = 'P0001';
  END IF;
  v_role := _role::public.app_role;
  -- super admin e global: sem loja (igual ao que o servidor sempre gravou).
  v_tenant := CASE WHEN _role = 'super_admin' THEN NULL ELSE _tenant_id END;

  -- 2. TRAVA a pessoa: o 1o comando que toca dados. Duas trocas da mesma pessoa passam uma de cada vez; a 2a le o estado que a 1a deixou.
  SELECT * INTO v_ant FROM public.users WHERE id = _user_id FOR UPDATE;

  IF COALESCE(_criar, false) THEN
    IF FOUND THEN
      RAISE EXCEPTION 'acesso_usuario_ja_existe: %', _user_id USING ERRCODE = 'P0001';
    END IF;
    -- Cadastro novo: `users` ANTES do papel (a loja das linhas de papel vem daqui).
    INSERT INTO public.users (id, tenant_id, nome, email, role, ativo) VALUES (_user_id, v_tenant, _nome, _email, _role, true);
  ELSE
    IF NOT FOUND THEN
      RAISE EXCEPTION 'acesso_usuario_nao_encontrado: %', _user_id USING ERRCODE = 'P0001';
    END IF;
    v_papeis_ant := ARRAY(SELECT r.role::text FROM public.user_roles r WHERE r.user_id = _user_id ORDER BY r.role::text COLLATE "C");
    v_antes := jsonb_build_object('nome', v_ant.nome, 'email', v_ant.email, 'role', v_ant.role, 'tenant_id', v_ant.tenant_id, 'papeis', to_jsonb(v_papeis_ant));
    -- So grava o que muda (nenhuma linha de historico a toa quando nada muda).
    IF v_ant.nome IS DISTINCT FROM _nome OR v_ant.email IS DISTINCT FROM _email OR v_ant.role IS DISTINCT FROM _role OR v_ant.tenant_id IS DISTINCT FROM v_tenant THEN
      UPDATE public.users SET nome = _nome, email = _email, role = _role, tenant_id = v_tenant WHERE id = _user_id;
    END IF;
  END IF;

  -- 3. Papel: o pedido ENTRA (se ainda nao tem) e todo o resto SAI. A pessoa nunca fica sem papel dentro da transacao.
  IF NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = _user_id AND r.role = v_role) THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (_user_id, v_role) ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  DELETE FROM public.user_roles WHERE user_id = _user_id AND role <> v_role;

  -- 4. Conferencia no fim: o que ficou gravado e exatamente o pedido (senao tudo e desfeito).
  v_papeis := ARRAY(SELECT r.role::text FROM public.user_roles r WHERE r.user_id = _user_id ORDER BY r.role::text COLLATE "C");
  SELECT * INTO v_dep FROM public.users WHERE id = _user_id;
  IF v_papeis IS DISTINCT FROM ARRAY[_role]
     OR NOT FOUND
     OR v_dep.nome IS DISTINCT FROM _nome OR v_dep.email IS DISTINCT FROM _email OR v_dep.role IS DISTINCT FROM _role OR v_dep.tenant_id IS DISTINCT FROM v_tenant THEN
    RAISE EXCEPTION 'acesso_conferencia: o acesso de % nao ficou como o pedido (papeis: %)', _user_id, v_papeis USING ERRCODE = 'P0001';
  END IF;

  RETURN jsonb_build_object(
    'antes', v_antes,
    'depois', jsonb_build_object('nome', v_dep.nome, 'email', v_dep.email, 'role', v_dep.role, 'tenant_id', v_dep.tenant_id, 'papeis', to_jsonb(v_papeis))
  );
END
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_trocar_acesso(uuid, text, uuid, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_trocar_acesso(uuid, text, uuid, text, text, boolean) TO service_role;
COMMENT ON FUNCTION public.admin_trocar_acesso(uuid, text, uuid, text, text, boolean) IS 'Troca o acesso de uma pessoa (cadastro em users + 1 papel em user_roles) numa transacao so; trava a pessoa; so o servidor (service_role) chama.';

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)'))) <> 'f05ebd95f2c2193ec4a0bc073cab20a0' THEN
    RAISE EXCEPTION 'audg680_pos: o texto de admin_trocar_acesso nao e o aceito (md5 %)', md5(pg_get_functiondef(to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)'))) USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)'::regprocedure, 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)'::regprocedure, 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure('public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)') AND x.grantee = 0) THEN
    RAISE EXCEPTION 'audg680_pos: admin_trocar_acesso com EXECUTE errado (so service_role)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'admin_trocar_acesso') <> 1 THEN
    RAISE EXCEPTION 'audg680_pos: deveria haver exatamente 1 assinatura de admin_trocar_acesso' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
