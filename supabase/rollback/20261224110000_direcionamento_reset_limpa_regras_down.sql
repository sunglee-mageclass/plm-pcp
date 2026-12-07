-- Inverso de supabase/migrations/20261224110000_direcionamento_reset_limpa_regras.sql (Reforma do Direcionamento T1b).
-- Devolve o texto de ANTES de _wipe_tenant_core (md5 76d294250d65c89fde123564da9f8ba1): o reset_loja volta a NAO tocar as colunas
-- direcionamento_regras/direcionamento_leitura (regras gravadas sobrevivem ao reset, orfas). Nenhum dado e tocado; sem DROP.
-- Guarda: so roda sobre o DEPOIS da ida (md5 97002b2c0b2313e9df8db3c449232874) ou sobre o proprio ANTES (idempotente).
-- Trava: SO catalogo (nenhuma trava de tabela).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._wipe_tenant_core(uuid,boolean)')));
  IF v IS NULL OR v NOT IN ('97002b2c0b2313e9df8db3c449232874', '76d294250d65c89fde123564da9f8ba1') THEN
    RAISE EXCEPTION 'direcionamento_reset_limpa_regras_down: _wipe_tenant_core com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._wipe_tenant_core(_tid uuid, _full boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
BEGIN
  SET LOCAL session_replication_role = replica;

  DELETE FROM public.cad_tecido_variantes WHERE cad_tecido_id IN (
    SELECT ct.id FROM public.cad_tecidos ct JOIN public.cad c ON c.id = ct.cad_id WHERE c.tenant_id = _tid);
  DELETE FROM public.modelo_tecido_variantes WHERE modelo_tecido_id IN (
    SELECT mt.id FROM public.modelo_tecidos mt JOIN public.modelos m ON m.id = mt.modelo_id WHERE m.tenant_id = _tid);
  DELETE FROM public.cad_tecidos   WHERE cad_id IN (SELECT id FROM public.cad WHERE tenant_id = _tid);
  DELETE FROM public.cad_aviamentos WHERE cad_id IN (SELECT id FROM public.cad WHERE tenant_id = _tid);
  DELETE FROM public.cad_etiquetas WHERE cad_id IN (SELECT id FROM public.cad WHERE tenant_id = _tid);
  DELETE FROM public.cad_grades    WHERE cad_id IN (SELECT id FROM public.cad WHERE tenant_id = _tid);
  DELETE FROM public.modelo_tecidos    WHERE modelo_id IN (SELECT id FROM public.modelos WHERE tenant_id = _tid);
  DELETE FROM public.modelo_aviamentos WHERE modelo_id IN (SELECT id FROM public.modelos WHERE tenant_id = _tid);
  DELETE FROM public.modelo_grades     WHERE modelo_id IN (SELECT id FROM public.modelos WHERE tenant_id = _tid);
  -- CQ Pós (Fase 3): filha sem tenant_id, referencia controle_qualidade (NOT NULL) — apagar
  -- ANTES dos pais, senão fica órfã (replica não cascateia).
  DELETE FROM public.cq_pos_variantes WHERE controle_qualidade_id IN (SELECT id FROM public.controle_qualidade WHERE tenant_id = _tid);
  DELETE FROM public.cq_variantes WHERE controle_qualidade_id IN (SELECT id FROM public.controle_qualidade WHERE tenant_id = _tid);
  DELETE FROM public.ocs_tecido_itens    WHERE oc_tecido_id IN (SELECT id FROM public.ocs_tecido WHERE tenant_id = _tid);
  DELETE FROM public.ocs_aviamento_itens WHERE oc_aviamento_id IN (SELECT id FROM public.ocs_aviamento WHERE tenant_id = _tid);

  FOR r IN
    SELECT table_name FROM information_schema.columns
    WHERE column_name = 'tenant_id' AND table_schema = 'public'
      AND table_name NOT IN ('tenant_config', 'users', 'user_permissions')
  LOOP
    EXECUTE format('DELETE FROM public.%I WHERE tenant_id = $1', r.table_name) USING _tid;
  END LOOP;

  IF _full THEN
    UPDATE public.users SET tenant_id = NULL
      WHERE tenant_id = _tid AND id IN (SELECT user_id FROM public.user_roles WHERE role = 'super_admin');
    DELETE FROM public.user_roles WHERE user_id IN (SELECT id FROM public.users WHERE tenant_id = _tid);
    DELETE FROM public.user_permissions WHERE tenant_id = _tid;
    DELETE FROM public.tenant_config WHERE tenant_id = _tid;
    DELETE FROM public.users WHERE tenant_id = _tid;
  END IF;
END;
$function$;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._wipe_tenant_core(uuid,boolean)'))) IS DISTINCT FROM '76d294250d65c89fde123564da9f8ba1' THEN
    RAISE EXCEPTION 'direcionamento_reset_limpa_regras_down: pos-condicao falhou em _wipe_tenant_core (esperado 76d294250d65c89fde123564da9f8ba1)' USING ERRCODE = 'P0001';
  END IF;
  -- ACL/secdef/search_path/volatilidade preservados (CREATE OR REPLACE nao os muda; confere): so postgres+service_role executam.
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._wipe_tenant_core(uuid,boolean)') AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}'
                   AND p.prosecdef AND p.provolatile = 'v' AND coalesce(array_to_string(p.proconfig, '|'), '') = 'search_path=public')
     OR has_function_privilege('anon', 'public._wipe_tenant_core(uuid,boolean)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._wipe_tenant_core(uuid,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'direcionamento_reset_limpa_regras_down: pos-condicao falhou na ACL/secdef/search_path/volatilidade de _wipe_tenant_core' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
