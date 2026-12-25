-- Inverso de supabase/migrations/20261231998600_obrig_colunas_materialized.sql: devolve _obrig_colunas_efetivas(uuid,boolean,text[]) ao texto de ANTES (o da 994000, sem MATERIALIZED).
-- Nao ha _down_drop: a migration nao cria nada. Idempotente: no-op sobre o texto de ANTES (2x) e sobre o NEUTRO (o freio geral da 994000 ligado: a funcao devolve {} e NAO e tocada); outro texto = P0001
-- obrig9986_down, nada muda. Funcao que nao existe e ignorada. Sem trava de tabela (so CREATE OR REPLACE): qualquer horario.
-- Quem desfaz a 994000 por inteira (_down_drop) nao precisa passar por aqui antes: o _down_drop apaga a funcao em qualquer dos textos.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._obrig_colunas_efetivas(uuid,boolean,text[])
--       ANTES  aede07c7c6b55f91781241a76dbd19c4
--       DEPOIS 243ee44cbcdb73f1c9856c6763d76061
--       NEUTRO ad46371ef69e69903aad4763288274fa   (so do _down da 994000; aqui e no-op)
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])')));
    IF v IS DISTINCT FROM 'aede07c7c6b55f91781241a76dbd19c4' AND v IS DISTINCT FROM '243ee44cbcdb73f1c9856c6763d76061' AND v IS DISTINCT FROM 'ad46371ef69e69903aad4763288274fa' THEN
      RAISE EXCEPTION 'obrig9986_down: _obrig_colunas_efetivas com texto inesperado (md5 %) - outra mudanca por cima; desfaca-a antes', v USING ERRCODE = 'P0001';
    END IF;
    PERFORM set_config('app.obrig9986_down_acl', coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])')), ''), true);
  END IF;
END
$guarda$;

-- so troca se esta no texto DEPOIS (sobre o ANTES e o NEUTRO nao faz nada)
DO $r_0$
BEGIN
  IF to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])'))) = '243ee44cbcdb73f1c9856c6763d76061' THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public._obrig_colunas_efetivas(_tenant uuid, _comprado boolean, _fluxo text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH cfg AS (
    SELECT public._obrig_cfg(_tenant) AS j
  ), fl AS (
    SELECT coalesce(_fluxo, public._kanban_fluxo(
             jsonb_build_object('status_kanban', tc.status_kanban, 'revenda_kanban_colunas', tc.revenda_kanban_colunas),
             coalesce(_comprado, false))) AS f
      FROM (SELECT 1) AS um
      LEFT JOIN public.tenant_config tc ON tc.tenant_id = _tenant
  )
  SELECT coalesce(jsonb_object_agg(k.k, to_jsonb(public._kanban_norm(e.v))), '{}'::jsonb)
    FROM cfg, fl, unnest(public._obrig_catalogo()) AS k(k),
         LATERAL (SELECT cfg.j -> 'colunas' -> CASE WHEN coalesce(_comprado, false) THEN 'comprado' ELSE 'proprio' END ->> k.k AS v) e
   WHERE (cfg.j -> 'permitidos') ? k.k
     AND e.v IS NOT NULL
     AND (NOT coalesce(_comprado, false) OR k.k <> ALL (public._obrig_na_comprado()))
     AND public._kanban_norm(e.v) = ANY (fl.f);
$function$;
$sql$;
  END IF;
END
$r_0$;

DO $pos$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])')));
    IF v IS DISTINCT FROM 'aede07c7c6b55f91781241a76dbd19c4' AND v IS DISTINCT FROM 'ad46371ef69e69903aad4763288274fa' THEN
      RAISE EXCEPTION 'obrig9986_down_pos: _obrig_colunas_efetivas nao ficou no texto de antes (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
    IF coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])')), '') IS DISTINCT FROM current_setting('app.obrig9986_down_acl', true) THEN
      RAISE EXCEPTION 'obrig9986_down_pos: o ACL de _obrig_colunas_efetivas mudou' USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$pos$;

COMMIT;
