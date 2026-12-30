-- Exportar > Produto > nivel "SLA por etapa" (pos-F, Task 4): a PORTA do Exportar para os dados do Leadtime. 2 funcoes NOVAS; nada existente muda; nenhum dado, tabela, gatilho, policy ou coluna.
-- O QUE FAZ: devolve ao Exportar os MESMOS numeros do Dashboard de Leadtime, lidos pelos MESMOS dois _core do Dashboard, na mesma chamada:
--   1) public._exportar_sla_etapas_core() RETURNS jsonb  (LANGUAGE sql, STABLE, SECURITY DEFINER, search_path=public; EXECUTE so service_role)
--      corpo: o objeto do _core do Leadtime  ||  o objeto do _core dos itens do Leadtime (sem filtro de colecao, subcolecao nem semana).
--      Devolve { etapas, kanbanOrder, itens, slaServico }. A LOJA vem da sessao (cada um dos 2 _core a le de quem chama): o _core novo nao recebe loja nem id.
--   2) public.exportar_sla_etapas() RETURNS jsonb  (wrapper: login + loja ativa + permissao `exportar_dados` pelo portao do Exportar; EXECUTE authenticated + service_role; sem PUBLIC/anon)
--   Quem chama: so a tela do Exportar (nivel "SLA por etapa", Task 6 do plano). O front monta as colunas com as funcoes puras do Dashboard (`src/lib/leadtime-sla.ts`) sobre estes dados.
-- DECISAO (Q1 do coordenador, 29/dez): o portao e SO o `exportar_dados`. NAO ha portao do modulo Dashboard nem a permissao de ver o Leadtime: o nivel "4" do Exportar (Movimentacoes) ja entrega os dias por etapa
--   a quem exporta, entao exigir mais do que `exportar_dados` aqui so esconderia da tela do Exportar o que o proprio Exportar ja entrega. Efeito: a loja com o Exportar liberado e SEM o modulo Dashboard (ou sem a
--   permissao do Leadtime) tambem recebe o nivel SLA; o Dashboard em si segue com os portoes dele, intocados.
-- O DASHBOARD NAO MUDA: as 4 funcoes `dashboard_leadtime`, `dashboard_leadtime_itens` e os 2 _core ficam com o texto de hoje (md5 abaixo, so informativo: a guarda desta migration exige a EXISTENCIA e o retorno jsonb, nao o texto).
-- Nenhum card, loja ou numero muda por causa desta migration: ninguem chama as 2 funcoes ate o site novo subir.
--
-- DEPLOY: banco ANTES do site (site novo + banco velho = o nivel SLA mostra erro visivel e nao baixa nada). Ordem de ida do pos-F: 999940 -> 999950 -> SITE. Esta NAO depende da 999940.
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS / JANELA: SO catalogo (2 CREATE FUNCTION + ACL). Nenhuma trava de tabela de public, nada em auth/storage/realtime. lock_timeout 1500ms: 55P03 ou 40P01 = nada mudou, rodar de novo. Qualquer hora.
-- Idempotente: a guarda aceita as 2 funcoes AUSENTES (1a vez) ou AMBAS no texto DEPOIS (reaplicacao); qualquer outro estado (uma so, texto diferente, dependencia ausente) = P0001 posf9995_* e nada muda.
-- VOLTA (LIFO do pos-F): SITE -> supabase/rollback/20261231999950_exportar_sla_etapas_down.sql (DROP das 2 funcoes; nenhum dado a perder) -> 999940_down. O _down RECUSA se alguma OUTRA funcao de public citar
--   `exportar_sla_etapas` (o nome do wrapper e do _core contem esse trecho). Sem _down_drop: a migration nao cria gatilho nem tabela, e o _down ja apaga tudo.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._exportar_sla_etapas_core()
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS a4a8bd1b583366ed7cd74501a29e6d63
--   public.exportar_sla_etapas()
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 282d01c5c6aa61ff16433887b2364ae6
--   dependencias (a guarda exige a EXISTENCIA, uma assinatura so e retorno jsonb nas duas do Leadtime; o md5 e so para o Passo 0 do kit conferir que o Dashboard nao mudou):
--     public._dashboard_leadtime_core()                       520312bb84b32f35b63f056e93d51c54
--     public._dashboard_leadtime_itens_core(uuid,text,text)   2f563c9fcf2587abd3d5442e647f59ee
--     public.dashboard_leadtime()                             47bef54fa70d56072403d24dd801992f
--     public.dashboard_leadtime_itens(uuid,text,text)         b30fe5ac56471bede81b160629a6e107
--     public._exportar_exige()                                b67f190fdbe65e7a37998f887a79f532   - portao do Exportar (login + loja ativa + exportar_dados)
-- =======================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias presentes (uma assinatura, retorno jsonb); as 2 funcoes novas ambas ausentes ou ambas no DEPOIS
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
  v_ausentes integer := 0;
  v_depois integer := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._dashboard_leadtime_core()', '_dashboard_leadtime_core'),
      ('public._dashboard_leadtime_itens_core(uuid,text,text)', '_dashboard_leadtime_itens_core'),
      ('public._exportar_exige()', '_exportar_exige')
    ) AS f(sig, nome)
  LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'posf9995_dep: % nao existe - aplique antes a migration que a cria (Leadtime do Dashboard ou portao do Exportar)', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nome) <> 1 THEN
      RAISE EXCEPTION 'posf9995_dep: ha sobrecarga estranha de % - confira antes de aplicar', r.nome USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- o corpo do _core novo junta os dois resultados com `||`: so serve se os dois _core do Leadtime devolvem jsonb
  IF (SELECT count(*) FROM pg_proc p
       WHERE p.oid IN (to_regprocedure('public._dashboard_leadtime_core()'), to_regprocedure('public._dashboard_leadtime_itens_core(uuid,text,text)'))
         AND p.prorettype = 'jsonb'::regtype) <> 2 THEN
    RAISE EXCEPTION 'posf9995_dep: os 2 _core do Leadtime do Dashboard nao devolvem jsonb - outra frente mexeu; confira antes de aplicar' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._exportar_sla_etapas_core()', '_exportar_sla_etapas_core', 'a4a8bd1b583366ed7cd74501a29e6d63'),
      ('public.exportar_sla_etapas()', 'exportar_sla_etapas', '282d01c5c6aa61ff16433887b2364ae6')
    ) AS f(sig, nome, depois)
  LOOP
    -- so a assinatura certa pode existir com esse nome (sobra = sobrecarga estranha, mesmo com a funcao certa ausente)
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nome)
       <> (CASE WHEN to_regprocedure(r.sig) IS NULL THEN 0 ELSE 1 END) THEN
      RAISE EXCEPTION 'posf9995_fn: ha sobrecarga estranha de % - confira antes de aplicar', r.nome USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NULL THEN
      v_ausentes := v_ausentes + 1;
    ELSIF v = r.depois THEN
      v_depois := v_depois + 1;
    ELSE
      RAISE EXCEPTION 'posf9995_fn: % com texto inesperado (md5 %) - ja existe com outro texto; nao sobrescrevo', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT (v_ausentes = 2 OR v_depois = 2) THEN
    RAISE EXCEPTION 'posf9995_fn: estado misto (so uma das 2 funcoes existe) - confira antes de aplicar' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) AS 2 FUNCOES (o _core primeiro; o wrapper o chama em tempo de execucao)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._exportar_sla_etapas_core()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public._dashboard_leadtime_core() || public._dashboard_leadtime_itens_core(NULL, NULL, NULL);
$function$;

CREATE OR REPLACE FUNCTION public.exportar_sla_etapas()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._exportar_exige();
  RETURN public._exportar_sla_etapas_core();
END
$function$;

-- ======================================================================================================================================
-- 2) ACL (inv. 9: REVOKE dos 3 no _core; wrapper sem PUBLIC/anon)
-- ======================================================================================================================================
REVOKE ALL ON FUNCTION public._exportar_sla_etapas_core() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_sla_etapas_core() TO service_role;
REVOKE ALL ON FUNCTION public.exportar_sla_etapas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exportar_sla_etapas() TO authenticated, service_role;

-- ======================================================================================================================================
-- 3) POS-CONDICOES: md5 DEPOIS, ACL exata (ordem normalizada), atributos, 1 assinatura de cada, privilegios de verdade
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._exportar_sla_etapas_core()', 'a4a8bd1b583366ed7cd74501a29e6d63', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'sql'),
      ('public.exportar_sla_etapas()', '282d01c5c6aa61ff16433887b2364ae6', ARRAY['authenticated=X/postgres', 'postgres=X/postgres', 'service_role=X/postgres']::text[], 'plpgsql')
    ) AS f(sig, md5esp, acl, lang)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'posf9995_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
       WHERE p.oid = to_regprocedure(r.sig)
         AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = r.acl
         AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'jsonb'::regtype AND l.lanname = r.lang
    ) THEN
      RAISE EXCEPTION 'posf9995_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('exportar_sla_etapas', '_exportar_sla_etapas_core')) <> 2 THEN
    RAISE EXCEPTION 'posf9995_pos: sobrecarga inesperada de exportar_sla_etapas/_exportar_sla_etapas_core' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._exportar_sla_etapas_core()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._exportar_sla_etapas_core()', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public._exportar_sla_etapas_core()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.exportar_sla_etapas()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.exportar_sla_etapas()', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.exportar_sla_etapas()', 'EXECUTE') THEN
    RAISE EXCEPTION 'posf9995_pos: privilegios de EXECUTE fora do esperado (core: so service_role; wrapper: authenticated + service_role, nunca anon)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
