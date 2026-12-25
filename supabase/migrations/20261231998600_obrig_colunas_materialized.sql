-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 6B, correcao 1 (desempenho): UMA palavra a mais em UMA funcao da 994000. Nenhuma tabela, coluna, gatilho ou outra funcao muda.
-- O QUE FAZ: redefine _obrig_colunas_efetivas(uuid,boolean,text[]) trocando, e SO isso, `WITH cfg AS (SELECT ...)` por `WITH cfg AS MATERIALIZED (SELECT ...)`. O resto do corpo e a assinatura, a volatilidade (STABLE),
--   o SECURITY DEFINER, o search_path e o ACL ficam IGUAIS. MATERIALIZED manda calcular a configuracao da loja UMA vez por chamada; sem a palavra o planejador a reavalia a cada linha do catalogo (a CTE e usada
--   no FROM com o catalogo em unnest e num LATERAL), e a chamada custava ~3,4 ms. O RESULTADO e o mesmo (a funcao e STABLE e a CTE so le a configuracao: tem de devolver o mesmo jsonb); o teste obrig-colunas-mat compara
--   as duas versoes em varias configuracoes.
-- POR QUE AGORA: a 998500 (Task 6B) faz _kanban_derivar_lote chamar _obrig_ativo e 2x _obrig_colunas_efetivas a cada chamada; a REF por linha (fn_modelo_ref_auto -> _kanban_status_gate -> _kanban_derivar_lote de 1 card)
--   paga isso por card e a edicao em massa de 300 cards com o kanban automatico LIGADO passou de ~4,1 s para ~5,9 s (o limite do plano e 5 s).
-- TEMPOS MEDIDOS (copia local, 25/dez; mesma maquina; editar_cards_em_massa, 300 cards num grupo, patch de categoria_principal_id, regra ativa, cards completos, 4 rodadas, ms):
--     kanban automatico DESLIGADO  ANTES (994000 + 998500) 2736 / 2745 / 2788 / 2682 (media 2738)   DEPOIS (+ esta) 1179 / 1127 / 1126 / 1132 (media 1141)
--     kanban automatico LIGADO      ANTES (994000 + 998500) 5968 / 5913 / 5923 / 5934 (media 5935)   DEPOIS (+ esta) 3240 / 3257 / 3204 / 3230 (media 3233: abaixo dos 5 s do plano e abaixo dos ~4,1 s de antes da 998500)
--   _obrig_colunas_efetivas sozinha (perfil da task anterior): 3,4 ms -> 0,6 ms por chamada. Sem diferenca de resultado (ver o teste obrig-colunas-mat).
-- JANELA DO DEPLOY: qualquer horario (so CREATE OR REPLACE; sem trava de tabela). Vai DEPOIS da 998500 na ordem da frente (993000 -> 994000 -> ... -> 998500 -> 998600 -> SITE).
-- DEPENDE DE: 994000 (a funcao, com o md5 de ANTES abaixo). A guarda aceita SO o texto de ANTES ou o DEPOIS (reaplicar e no-op). O texto NEUTRO do _down da 994000 (freio geral ligado) e RECUSADO de proposito:
--   aplicar esta migration por cima dele DESLIGARIA o freio em silencio (a funcao voltaria a decidir). Para soltar o freio: 994000 (ida) e depois esta.
-- VOLTA: supabase/rollback/20261231998600_obrig_colunas_materialized_down.sql (devolve o texto de ANTES; no-op sobre o ANTES e sobre o NEUTRO; nao ha _down_drop, nada novo e criado). O _down da 994000 (o freio geral)
--   aceita o texto DEPOIS desta (elo M-5), entao o freio NAO precisa desta volta antes. O _down_drop da 994000 apaga a funcao em qualquer dos dois textos.
--   A ida da 994000 NAO passa mais por cima desta: recusa (texto inesperado); desfaca esta antes (LIFO).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._obrig_colunas_efetivas(uuid,boolean,text[])
--       ANTES  aede07c7c6b55f91781241a76dbd19c4
--       DEPOIS 243ee44cbcdb73f1c9856c6763d76061
--       NEUTRO ad46371ef69e69903aad4763288274fa   (so do _down da 994000; esta migration o recusa)
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])') IS NULL THEN
    RAISE EXCEPTION 'obrig9986_dep: a 20261231994000_obrig_regua_veredito precisa estar aplicada antes (a funcao nao existe)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_obrig_colunas_efetivas') <> 1 THEN
    RAISE EXCEPTION 'obrig9986_fn: ha sobrecarga estranha de _obrig_colunas_efetivas - confira antes de aplicar' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])')));
  IF v IS DISTINCT FROM 'aede07c7c6b55f91781241a76dbd19c4' AND v IS DISTINCT FROM '243ee44cbcdb73f1c9856c6763d76061' THEN
    RAISE EXCEPTION 'obrig9986_fn: _obrig_colunas_efetivas com texto inesperado (md5 %) - o freio geral da 994000 esta ligado ou ha outra mudanca por cima; nada foi alterado', v USING ERRCODE = 'P0001';
  END IF;
  -- o ACL de hoje, para conferir que nao mudou
  PERFORM set_config('app.obrig9986_acl', coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])')), ''), true);
END
$guarda$;

-- public._obrig_colunas_efetivas(uuid,boolean,text[])
CREATE OR REPLACE FUNCTION public._obrig_colunas_efetivas(_tenant uuid, _comprado boolean, _fluxo text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH cfg AS MATERIALIZED (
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

DO $pos$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])')));
  IF v IS DISTINCT FROM '243ee44cbcdb73f1c9856c6763d76061' THEN
    RAISE EXCEPTION 'obrig9986_pos: _obrig_colunas_efetivas nao ficou no texto esperado (md5 %)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  IF coalesce((SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])')), '') IS DISTINCT FROM current_setting('app.obrig9986_acl', true) THEN
    RAISE EXCEPTION 'obrig9986_pos: o ACL de _obrig_colunas_efetivas mudou' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('authenticated', 'public._obrig_colunas_efetivas(uuid,boolean,text[])', 'EXECUTE') OR has_function_privilege('anon', 'public._obrig_colunas_efetivas(uuid,boolean,text[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'obrig9986_pos: _obrig_colunas_efetivas ficou chamavel pelo navegador' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
