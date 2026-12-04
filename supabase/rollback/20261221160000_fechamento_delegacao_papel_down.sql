-- Volta da Task 11.5 (fechamento — I2, delegacao de papel; CATALOGO). LIFO: roda DEPOIS do _down_drop da 161000 (se foi aplicado) ou
-- direto (os gatilhos da 161000 ficam INERTES: as funcoes viram RETURN coalesce(NEW, OLD)), e ANTES do _down da Task 11.4 (150000).
-- Devolve definir_papel_usuario ao corpo de ANTES da 160000 (md5 3c666bd2a9783ee7791829773db515b0), NEUTRALIZA as 2 funcoes de gatilho
-- (corpo = RETURN coalesce(NEW, OLD); NAO dropa: podem estar penduradas nos gatilhos da 161000 e DROP FUNCTION recusaria) e DROPA
-- _perm_efetiva_com_papel (nada mais a cita depois da volta de definir_papel_usuario; a guarda confere). So catalogo, sem trava de tabela
-- (CREATE OR REPLACE / DROP FUNCTION). Idempotente.
-- Guarda de entrada: definir_papel_usuario tem de estar no md5 de DEPOIS da 160000 (ou ja no de ANTES = rodada repetida); outro md5 =
-- alguem mexeu depois (desfaca a migration posterior antes — LIFO).

BEGIN;

DO $guard$
DECLARE
  got text := md5(pg_get_functiondef('public.definir_papel_usuario(uuid,uuid,uuid)'::regprocedure));
BEGIN
  IF got NOT IN ('2e4b11d236311737acff6e3731bc4180', '3c666bd2a9783ee7791829773db515b0') THEN
    RAISE EXCEPTION '_down 11.5: md5 do vivo divergente para definir_papel_usuario (vivo %) - desfaca a migration posterior antes (LIFO)', got USING ERRCODE = 'P0001';
  END IF;
END $guard$;

-- Neutraliza as 2 funcoes de gatilho (se existirem; ficam inertes e penduradas em gatilho, se a 161000 estiver).
DO $neutra$
BEGIN
  IF to_regprocedure('public.fn_preco_perm_so_rpc()') IS NOT NULL THEN
    EXECUTE $f$
      CREATE OR REPLACE FUNCTION public.fn_preco_perm_so_rpc()
       RETURNS trigger
       LANGUAGE plpgsql
       SET search_path TO 'public'
      AS $b$
      BEGIN
        RETURN coalesce(NEW, OLD);  -- neutralizada pela volta da Task 11.5: gatilho inerte, sem DROP (o DROP do gatilho e do _down_drop da 161000).
      END;
      $b$
    $f$;
    REVOKE EXECUTE ON FUNCTION public.fn_preco_perm_so_rpc() FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regprocedure('public.fn_papel_so_por_rpc()') IS NOT NULL THEN
    EXECUTE $f$
      CREATE OR REPLACE FUNCTION public.fn_papel_so_por_rpc()
       RETURNS trigger
       LANGUAGE plpgsql
       SET search_path TO 'public'
      AS $b$
      BEGIN
        RETURN NEW;  -- neutralizada pela volta da Task 11.5: gatilho inerte, sem DROP (o DROP do gatilho e do _down_drop da 161000).
      END;
      $b$
    $f$;
    REVOKE EXECUTE ON FUNCTION public.fn_papel_so_por_rpc() FROM PUBLIC, anon, authenticated;
  END IF;
END $neutra$;

-- Devolve definir_papel_usuario ao corpo de ANTES da 160000 (dump vivo, migration papeis_customizados).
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
  UPDATE public.users SET papel_id = _papel_id WHERE id = _user_id AND tenant_id = v_tenant;
END;
$function$;

-- Dropa _perm_efetiva_com_papel se nenhuma outra funcao a cita (a guarda varre o prosrc, comentarios inclusive).
DO $drop$
DECLARE
  v_uso text;
BEGIN
  IF to_regprocedure('public._perm_efetiva_com_papel(uuid,uuid)') IS NULL THEN
    RETURN;
  END IF;
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_uso
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosrc LIKE '%_perm_efetiva_com_papel%'
     AND p.oid <> 'public._perm_efetiva_com_papel(uuid,uuid)'::regprocedure;
  IF v_uso IS NOT NULL THEN
    RAISE EXCEPTION '_down 11.5: _perm_efetiva_com_papel ainda e citada por: % - nao dropo', v_uso USING ERRCODE = 'P0001';
  END IF;
  DROP FUNCTION public._perm_efetiva_com_papel(uuid, uuid);
END $drop$;

-- Pos-condicao: definir_papel_usuario voltou ao md5 de antes.
DO $pos$
BEGIN
  IF md5(pg_get_functiondef('public.definir_papel_usuario(uuid,uuid,uuid)'::regprocedure)) <> '3c666bd2a9783ee7791829773db515b0' THEN
    RAISE EXCEPTION '_down 11.5: definir_papel_usuario nao voltou ao md5 de antes' USING ERRCODE = 'P0001';
  END IF;
END $pos$;

COMMIT;
