-- Reforma do Direcionamento (T1b) - reset_loja ZERA as 2 colunas de regra de tenant_config (direcionamento_regras / direcionamento_leitura).
-- GERADO por .superpowers/sdd/2026-12-07-direcionamento-reforma/mig/gerar-t1b.mjs (troca de texto EXATA sobre o vivo; nunca editar a mao).
-- Decisao do dono: as colunas guardam uuids de lojas_direcionamento SEM FK. reset_loja -> _wipe_tenant_core apaga as lojas_direcionamento
-- (loop de tabelas com tenant_id) e o _seed_tenant_defaults as recria com uuid NOVO; sem esta migration as regras ficariam ORFAS (apontando
-- para lojas que nao existem mais). Dependencia: 20261224100000_direcionamento_regras (as colunas).
-- O que muda: public._wipe_tenant_core(uuid,boolean) (1x CREATE OR REPLACE, troca EXATA sobre o vivo, ancora 1x; ACL/DEFINER/VOLATILE/search_path
--   preservados): ganha 1 UPDATE em tenant_config (a linha e MANTIDA pelo wipe; so no _full ela e apagada) devolvendo as colunas ao DEFAULT
--   ('[]' / '{}'), logo depois do loop de DELETEs e antes do ramo _full. O wipe roda com session_replication_role = replica: gatilhos de
--   tenant_config nao disparam (sem rev/updated_at bump - e irrelevante, o reset recarrega a loja). Chamadores: reset_loja (_full=false)
--   e excluir_loja (_full=true; o UPDATE e inocuo, a linha some logo em seguida).
-- Nenhum DDL de tabela/policy; so catalogo (a funcao) + 1 linha de tenant_config por loja resetada na hora do reset.
-- Dados: nada muda ao aplicar; so os PROXIMOS resets zeram.
-- Idempotente (guarda aceita o texto de antes OU o de depois).
-- ATENCAO (LIFO): enquanto esta migration estiver viva, RECUSAM pela guarda md5 os inversos que fixam o texto anterior de _wipe_tenant_core
-- (desfazer ESTA antes). Rodar a guarda contra o banco-alvo ANTES: md5 vivo de _wipe_tenant_core tem de ser o ANTES abaixo.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._wipe_tenant_core(uuid,boolean)
--     ANTES  76d294250d65c89fde123564da9f8ba1
--     DEPOIS 97002b2c0b2313e9df8db3c449232874
-- ====================================================================================
-- Volta: supabase/rollback/20261224110000_direcionamento_reset_limpa_regras_down.sql (devolve o texto de ANTES; as regras ja gravadas nao sao tocadas).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._wipe_tenant_core(uuid,boolean)')));
  IF v IS NULL OR v NOT IN ('76d294250d65c89fde123564da9f8ba1', '97002b2c0b2313e9df8db3c449232874') THEN
    RAISE EXCEPTION 'direcionamento_reset_limpa_regras: _wipe_tenant_core com texto inesperado (md5 %) - outra frente mexeu; gere de novo', coalesce(v, 'ausente')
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

  -- [Direcionamento reforma T1b] tenant_config e MANTIDA pelo wipe (so zera/reseeda), mas as 2 colunas de regra guardam uuids de
  -- lojas_direcionamento SEM FK; o loop acima acabou de apagar essas lojas (o seed recria com uuid novo) -> as regras ficariam
  -- orfas. Volta ao DEFAULT das colunas ([] / {}). Sem efeito colateral no _full (a linha e apagada logo abaixo).
  UPDATE public.tenant_config SET direcionamento_regras = '[]'::jsonb, direcionamento_leitura = '{}'::jsonb WHERE tenant_id = _tid;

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
  IF md5(pg_get_functiondef(to_regprocedure('public._wipe_tenant_core(uuid,boolean)'))) IS DISTINCT FROM '97002b2c0b2313e9df8db3c449232874' THEN
    RAISE EXCEPTION 'direcionamento_reset_limpa_regras: pos-condicao falhou em _wipe_tenant_core (esperado 97002b2c0b2313e9df8db3c449232874)' USING ERRCODE = 'P0001';
  END IF;
  -- ACL/secdef/search_path/volatilidade preservados (CREATE OR REPLACE nao os muda; confere): so postgres+service_role executam.
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._wipe_tenant_core(uuid,boolean)') AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}'
                   AND p.prosecdef AND p.provolatile = 'v' AND coalesce(array_to_string(p.proconfig, '|'), '') = 'search_path=public')
     OR has_function_privilege('anon', 'public._wipe_tenant_core(uuid,boolean)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._wipe_tenant_core(uuid,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'direcionamento_reset_limpa_regras: pos-condicao falhou na ACL/secdef/search_path/volatilidade de _wipe_tenant_core' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
