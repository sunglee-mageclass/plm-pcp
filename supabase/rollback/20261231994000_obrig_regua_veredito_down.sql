-- Inverso de supabase/migrations/20261231994000_obrig_regua_veredito.sql: troca as 5 funcoes que DECIDEM por versoes NEUTRAS (mesmos argumentos, volatilidade, DEFINER e search_path; o ACL fica):
--   _obrig_ativo -> false; _obrig_colunas_efetivas -> {}; _obrig_exigidos -> {}; _obrig_veredito -> {}; _obrig_limite_puro -> {"limite": null, "faltam": []}.
-- E o FREIO GERAL do banco para TODAS as lojas: sem nada exigido e sem teto, nenhuma das migrations seguintes recusa nada (elas chamam estas funcoes e nao precisam sair antes). As outras 5 (unidades, cfg, na_comprado,
-- destino_ok, capar_derivacao) ficam como estao: sao puras e, com o limite neutro, destino_ok sempre libera e capar_derivacao devolve a derivacao intacta.
-- Idempotente (aceita o texto DEPOIS da 994000, o NEUTRO e, so em _obrig_colunas_efetivas, o texto da 998600 = o mesmo com MATERIALIZED: elo M-5 da Task 6B, correcao 1; e, em _obrig_ativo e _obrig_colunas_efetivas, o texto da 999500 = com o `inicio` do kanban, Task 12; e, em _obrig_colunas_efetivas, o da 999600 = com a coluna da REF, Task 14b; e, em _obrig_veredito, o da 999600 = sem as 2 condicoes derivadas); outro texto = P0001 obrig994_down, nada muda.
-- Funcao que ainda nao existe e ignorada (a ida nunca rodou). O freio NAO exige desfazer a 998600 antes: este _down troca a funcao pela NEUTRA em qualquer dos 2 textos (a volta da 998600 passa a ser no-op).
-- A tela NAO solta com este _down: as previas do cliente leem a config direto (ver o freio em dois degraus no plano). DROP de verdade (opcional, depois dos _down_drop das seguintes): ..._down_drop.sql.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois, x.neutro, x.mat, x.inicio, x.integ FROM (VALUES
      ('public._obrig_ativo(uuid)', '19efe57fbce83f6544594026159d8f62', '12afee7f227ea0580d529229b48c3385', NULL::text, 'd9bdd76ed49fd2ccd74444f69e5ba456', NULL::text),
      ('public._obrig_colunas_efetivas(uuid,boolean,text[])', 'aede07c7c6b55f91781241a76dbd19c4', 'ad46371ef69e69903aad4763288274fa', '243ee44cbcdb73f1c9856c6763d76061', '58cb369a1e737cc06bd27a8431dbd018', 'b7553bb9aabdc9d9fe94463775c54145'),
      ('public._obrig_exigidos(uuid,boolean,text)', '10c64ebd1f764576302ade6f60dbcd3a', '6bf13cddb7933cb35a820a1e04fb0680', NULL::text, NULL::text, NULL::text),
      ('public._obrig_veredito(text[],jsonb,text[],boolean)', '8d3aea7ad9693b0d671a9e07fb5b2bb2', '5f5df9b1948b347bdc75b36f5031e89e', NULL::text, NULL::text, '775581463c28d54c8da2eb73afdc14e9'),
      ('public._obrig_limite_puro(text[],jsonb,jsonb,text)', '591681625550b2678a0a6b81657569c3', '87866bfbdd3b6007c4dccb8eb6a1b5a0', NULL::text, NULL::text, NULL::text)
    ) AS x(sig, depois, neutro, mat, inicio, integ) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.neutro AND v IS DISTINCT FROM r.mat AND v IS DISTINCT FROM r.inicio AND v IS DISTINCT FROM r.integ THEN
        RAISE EXCEPTION 'obrig994_down: % com texto inesperado (md5 %) - outra mudanca por cima; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  PERFORM set_config('app.obrig994_down_acl', coalesce((SELECT string_agg(p.proname || ':' || coalesce(p.proacl::text, ''), ';' ORDER BY p.proname)
                       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_obrig_unidades', '_obrig_na_comprado', '_obrig_cfg', '_obrig_ativo', '_obrig_colunas_efetivas', '_obrig_exigidos', '_obrig_veredito', '_obrig_limite_puro', '_obrig_destino_ok', '_obrig_capar_derivacao'])), ''), true);
END
$guarda$;

-- cada funcao so e trocada se EXISTE (a ida da 994000 ja rodou); sem a ida, o _down nao cria nada
DO $neutro$
BEGIN
  IF to_regprocedure('public._obrig_ativo(uuid)') IS NULL THEN
    RAISE NOTICE 'obrig994_down: a 994000 nao esta aplicada - nada a fazer';
    RETURN;
  END IF;
  EXECUTE $sql$
CREATE OR REPLACE FUNCTION public._obrig_ativo(_tenant uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
  SELECT false;
$fn$;

CREATE OR REPLACE FUNCTION public._obrig_colunas_efetivas(_tenant uuid, _comprado boolean, _fluxo text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
  SELECT '{}'::jsonb;
$fn$;

CREATE OR REPLACE FUNCTION public._obrig_exigidos(_tenant uuid, _comprado boolean, _status text)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
  SELECT '{}'::text[];
$fn$;

CREATE OR REPLACE FUNCTION public._obrig_veredito(_exigidos text[], _depois jsonb, _unidades text[], _regra3 boolean)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $fn$
  SELECT '{}'::text[];
$fn$;

CREATE OR REPLACE FUNCTION public._obrig_limite_puro(_fluxo text[], _colunas jsonb, _cond jsonb, _status text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $fn$
  SELECT '{"limite": null, "faltam": []}'::jsonb;
$fn$;
  $sql$;
END
$neutro$;

DO $pos$
BEGIN
  IF coalesce((SELECT string_agg(p.proname || ':' || coalesce(p.proacl::text, ''), ';' ORDER BY p.proname)
                 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_obrig_unidades', '_obrig_na_comprado', '_obrig_cfg', '_obrig_ativo', '_obrig_colunas_efetivas', '_obrig_exigidos', '_obrig_veredito', '_obrig_limite_puro', '_obrig_destino_ok', '_obrig_capar_derivacao'])), '')
     IS DISTINCT FROM current_setting('app.obrig994_down_acl', true) THEN
    RAISE EXCEPTION 'obrig994_down_pos: o ACL de alguma das 10 mudou' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._obrig_ativo(uuid)') IS NOT NULL THEN
    IF public._obrig_ativo(NULL::uuid) IS DISTINCT FROM false OR public._obrig_exigidos(NULL::uuid, false, 'x') IS DISTINCT FROM '{}'::text[]
       OR public._obrig_limite_puro('{a}'::text[], '{}'::jsonb, '{}'::jsonb, 'a') IS DISTINCT FROM '{"limite": null, "faltam": []}'::jsonb THEN
      RAISE EXCEPTION 'obrig994_down_pos: as funcoes neutras nao ficaram neutras' USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$pos$;

COMMIT;
