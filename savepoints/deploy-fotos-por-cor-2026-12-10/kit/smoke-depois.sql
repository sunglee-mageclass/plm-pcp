-- DEPLOY DAS FOTOS POR COR (10/dez) — SMOKE DEPOIS DA IDA (SÓ LEITURA: transação READ ONLY + ROLLBACK; nunca grava).
-- (1) metadados das 2 funções novas (existem, SECURITY DEFINER, search_path=public, ACL certa);
-- (2) UMA chamada do wrapper SEM login (sem JWT: auth.uid() é nulo) com ids falsos: tem de FALHAR com o erro de "sem login" esperado — SQLSTATE 42501 e
--     mensagem mvf_nao_autenticado — e NUNCA escrever. Qualquer outro erro (função ausente, 42883, 25006 de escrita proibida...) = FALHOU.
-- (3) a contagem de linhas de modelo_variante_fotos é a MESMA antes e depois da chamada.
-- Rodado pelo ./ida-fotos.sh no fim (e, se quiser, à mão:  psql "$(cat /tmp/dburl.txt)" -X -v ON_ERROR_STOP=1 -f smoke-depois.sql).
-- Sai com 'SMOKE metadados OK|FALHOU' e 'SMOKE chamada_sem_login OK|FALHOU' (e 'SMOKE sem_escrita OK|FALHOU'). FALHOU (ou erro SQL) = NÃO publique o site: rode ./volta-fotos.sh.
\set ON_ERROR_STOP on
\pset pager off
-- REPEATABLE READ: as duas contagens de modelo_variante_fotos (antes/depois da chamada) enxergam o MESMO retrato do banco. Em READ COMMITTED uma foto gravada
-- por outra pessoa entre as duas leituras daria um "sem_escrita FALHOU" falso.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';

-- (1) metadados
WITH f AS (
  SELECT to_regprocedure('public._modelo_variante_foto_preencher_core(uuid,uuid,uuid,text)') AS c,
         to_regprocedure('public.modelo_variante_foto_preencher(uuid,uuid,uuid,text)') AS w
)
SELECT CASE WHEN f.c IS NOT NULL AND f.w IS NOT NULL
             AND (SELECT p.prosecdef AND p.proconfig = ARRAY['search_path=public'] FROM pg_proc p WHERE p.oid = f.c)
             AND (SELECT p.prosecdef AND p.proconfig = ARRAY['search_path=public'] FROM pg_proc p WHERE p.oid = f.w)
             AND NOT has_function_privilege('anon', f.c, 'EXECUTE') AND NOT has_function_privilege('authenticated', f.c, 'EXECUTE')
             AND NOT has_function_privilege('anon', f.w, 'EXECUTE')
             AND has_function_privilege('authenticated', f.w, 'EXECUTE') AND has_function_privilege('service_role', f.w, 'EXECUTE')
             AND NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid IN (f.c, f.w) AND (p.proacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0)))
            THEN 'OK' ELSE 'FALHOU' END AS meta
  FROM f \gset
\echo SMOKE metadados :meta (2 funcoes novas: existem, SECURITY DEFINER, search_path=public, _core sem EXECUTE para PUBLIC/anon/authenticated, wrapper so authenticated e service_role)

-- (2)+(3) chamada sem login, com contagem antes/depois
SELECT count(*) AS n_antes FROM public.modelo_variante_fotos \gset
DO $smoke$
DECLARE
  v_state text;
  v_msg   text;
BEGIN
  BEGIN
    PERFORM public.modelo_variante_foto_preencher('00000000-0000-0000-0000-0000000000a1'::uuid, '00000000-0000-0000-0000-0000000000a2'::uuid, NULL::uuid, 'smoke/sem-login.jpg');
    PERFORM set_config('kit.chamada', 'NAO_FALHOU|a chamada sem login NAO falhou', true);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    PERFORM set_config('kit.chamada', v_state || '|' || v_msg, true);
  END;
END
$smoke$;
SELECT current_setting('kit.chamada') AS chamada \gset
SELECT (:'chamada' = '42501|mvf_nao_autenticado') AS chamada_ok \gset
\if :chamada_ok
  \echo SMOKE chamada_sem_login OK (sem login: SQLSTATE 42501, mvf_nao_autenticado - o erro esperado; nada foi gravado)
\else
  \echo SMOKE chamada_sem_login FALHOU (esperava 42501|mvf_nao_autenticado; veio: :chamada)
\endif
SELECT count(*) AS n_depois FROM public.modelo_variante_fotos \gset
SELECT (:n_antes = :n_depois) AS sem_escrita_ok \gset
\if :sem_escrita_ok
  \echo SMOKE sem_escrita OK (modelo_variante_fotos: :n_antes linhas antes e depois)
\else
  \echo SMOKE sem_escrita FALHOU (modelo_variante_fotos: :n_antes antes, :n_depois depois)
\endif

ROLLBACK;
