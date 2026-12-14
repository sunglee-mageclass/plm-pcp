-- Exportar produtos: chaves OBRIGATORIAS da Integracao com coluna no Exportar (lote do 61o, T1 - BANCO).
-- Desenho: docs/superpowers/specs/2026-12-10-exportar-obrigatorios-vermelho-design.md (secao "Banco").
-- GERADO por .superpowers/sdd/2026-12-14-exportar-lupa-copiar-historico/mig/gen_obrigatorios.py (nunca editar a mao).
--
-- O QUE MUDA (2 funcoes NOVAS; nada existente muda; nenhum dado, tabela, gatilho, policy ou coluna):
--   1) public._exportar_obrigatorios_core(_tenant uuid) RETURNS text[]  (STABLE, SECURITY DEFINER, search_path=public; EXECUTE so service_role)
--   2) public.exportar_obrigatorios() RETURNS text[]  (wrapper: v_tenant := _exportar_exige(); EXECUTE authenticated + service_role; sem PUBLIC/anon)
--   Regra: as chaves de _integracao_layout() NA ORDEM do layout que (a) estao nos campos MARCADOS da Integracao da loja (_integracao_cfg;
--   linha ausente = padrao), (b) nao estao em _integracao_opcionais(), (c) nao estao em {foto, aviamentos, cor_apelido, tamanho} (sem coluna ou nunca
--   cobradas) e (d) preco_custo so se _pode_ver_custos() (a UNICA chave da Integracao que o core de produtos mascara por permissao). Vazio = '{}'.
--   Uso: o Exportar de Produto (drivers/produto.tsx, T6 do lote) pinta de vermelho a celula VAZIA de coluna obrigatoria. A celula vazia e decidida no
--   front; aqui so a lista de colunas. Padrao wrapper + _core (invariante 9): o servidor chama o _core, o cliente so o wrapper.
--   Quem chama hoje: ninguem (funcoes novas). _exportar_produtos_core NAO e tocado.
--
-- DEPLOY: banco ANTES do site (site novo + banco velho = o Baixar com destaque mostra erro visivel e nao baixa nada).
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS: SO catalogo (2 CREATE FUNCTION + ACL). Nenhuma trava de tabela de public, nada em auth/storage/realtime. lock_timeout 1500ms: 55P03 ou 40P01
-- = nada mudou, rodar de novo. Qualquer hora.
-- Idempotente: a guarda aceita as 2 funcoes AUSENTES (1a vez) ou AMBAS no texto DEPOIS (reaplicacao); qualquer outro estado (uma so, texto diferente,
-- dependencia mexida por outra frente) = P0001 eobr_dep e nada muda.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._exportar_obrigatorios_core(uuid)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 7f30d0e170c3432b1db7697058ff5c32
--   public.exportar_obrigatorios()
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS c236bd88e83cf90465d196f26a83f5f3
--   dependencias (md5 COMPLETO exigido pela guarda; o que a funcao chama):
--     public._integracao_layout()   86e1bbc61d6a4b12734ae2099138f291   - ordem e conjunto das chaves da Integracao
--     public._integracao_opcionais()   25c3e6c800150f9338a8ab0140500a07   - chaves NAO obrigatorias (vazio nao e falta)
--     public._integracao_cfg(uuid)   db865044a6b9f875c8c920b82f6b9974   - campos marcados da loja (linha ausente = padrao)
--     public._exportar_exige()   b67f190fdbe65e7a37998f887a79f532   - portao do Exportar: login + loja ativa + exportar_dados (a guarda exige so a EXISTENCIA)
--     public._pode_ver_custos()   dec16016064c55ab101c67e82e715681   - mesma decisao de custo do core de produtos (a guarda exige so a EXISTENCIA)
-- ====================================================================================
-- Volta (LIFO): SITE -> supabase/rollback/20261231100000_exportar_obrigatorios_down.sql (DROP das 2 funcoes; nenhum dado a perder). Este _down e o ULTIMO
-- da volta do lote do 61o (volta: site -> 20261231120000_down -> 111000_down -> 110000_down -> 100000_down). Nenhum inverso antigo guarda estas
-- funcoes (sao novas).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias no texto COMPLETO (md5); as 2 funcoes novas ambas ausentes ou ambas no DEPOIS
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
  v_ausentes integer := 0;
  v_depois integer := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._integracao_layout()', '86e1bbc61d6a4b12734ae2099138f291'),
      ('public._integracao_opcionais()', '25c3e6c800150f9338a8ab0140500a07'),
      ('public._integracao_cfg(uuid)', 'db865044a6b9f875c8c920b82f6b9974')
    ) AS f(sig, esperado)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'eobr_dep: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public._exportar_exige()') IS NULL OR to_regprocedure('public._pode_ver_custos()') IS NULL THEN
    RAISE EXCEPTION 'eobr_dep: _exportar_exige() ou _pode_ver_custos() ausente - aplique antes o portao do Exportar e a permissao por secao' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._exportar_obrigatorios_core(uuid)', '7f30d0e170c3432b1db7697058ff5c32'),
      ('public.exportar_obrigatorios()', 'c236bd88e83cf90465d196f26a83f5f3')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NULL THEN
      v_ausentes := v_ausentes + 1;
    ELSIF v = r.depois THEN
      v_depois := v_depois + 1;
    ELSE
      RAISE EXCEPTION 'eobr_dep: % com texto inesperado (md5 %) - ja existe com outro texto; nao sobrescrevo', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT (v_ausentes = 2 OR v_depois = 2) THEN
    RAISE EXCEPTION 'eobr_dep: estado misto (so uma das 2 funcoes existe) - confira antes de aplicar' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) AS 2 FUNCOES (o _core primeiro; o wrapper o chama em tempo de execucao)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._exportar_obrigatorios_core(_tenant uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- Chaves da Integracao que NAO viram coluna obrigatoria no Exportar de produtos: foto e aviamentos (sem coluna), cor_apelido (a Integracao
  -- nunca cobra) e tamanho (so existe no nivel 3, que a tela nao oferece).
  v_sem_coluna constant text[] := ARRAY['foto', 'aviamentos', 'cor_apelido', 'tamanho'];
  v_campos text[];
  v_opcionais text[] := public._integracao_opcionais();
  -- mesma decisao do _exportar_produtos_core: preco_custo e a UNICA chave da Integracao que o core de produtos mascara por permissao (as
  -- demais mascaradas - custo_previsto, custo_real, servicos_total, mao_obra_total, servico_valor - nao sao chaves da Integracao).
  v_custos boolean := public._pode_ver_custos();
BEGIN
  -- campos MARCADOS na Integracao da loja (linha ausente = o padrao da loja)
  v_campos := (public._integracao_cfg(_tenant)).campos;
  -- na ORDEM do layout da Integracao: marcada, obrigatoria (fora dos opcionais), com coluna e, para custo, so quem pode ver custos
  RETURN ARRAY(
    SELECT l.k
      FROM unnest(public._integracao_layout()) WITH ORDINALITY AS l(k, n)
     WHERE l.k = ANY (coalesce(v_campos, '{}'::text[]))
       AND NOT (l.k = ANY (v_opcionais))
       AND NOT (l.k = ANY (v_sem_coluna))
       AND (l.k <> 'preco_custo' OR v_custos)
     ORDER BY l.n
  );
END
$function$;

CREATE OR REPLACE FUNCTION public.exportar_obrigatorios()
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
BEGIN
  -- login + loja ativa + permissao `exportar_dados` (o mesmo portao das RPCs de exportacao)
  v_tenant := public._exportar_exige();
  RETURN public._exportar_obrigatorios_core(v_tenant);
END
$function$;

-- ======================================================================================================================================
-- 2) ACL (inv. 9: REVOKE dos 3 no _core; wrapper sem PUBLIC/anon)
-- ======================================================================================================================================
REVOKE ALL ON FUNCTION public._exportar_obrigatorios_core(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_obrigatorios_core(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.exportar_obrigatorios() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exportar_obrigatorios() TO authenticated, service_role;

-- ======================================================================================================================================
-- 3) POS-CONDICOES: md5 DEPOIS, ACL exata (ordem normalizada), atributos, 1 assinatura de cada, privilegios de verdade
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._exportar_obrigatorios_core(uuid)', '7f30d0e170c3432b1db7697058ff5c32', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
      ('public.exportar_obrigatorios()', 'c236bd88e83cf90465d196f26a83f5f3', ARRAY['authenticated=X/postgres', 'postgres=X/postgres', 'service_role=X/postgres']::text[])
    ) AS f(sig, md5esp, acl)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'eobr_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = r.acl
         AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'text[]'::regtype
    ) THEN
      RAISE EXCEPTION 'eobr_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('exportar_obrigatorios', '_exportar_obrigatorios_core')) <> 2 THEN
    RAISE EXCEPTION 'eobr_pos: sobrecarga inesperada de exportar_obrigatorios/_exportar_obrigatorios_core' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._exportar_obrigatorios_core(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._exportar_obrigatorios_core(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public._exportar_obrigatorios_core(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.exportar_obrigatorios()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.exportar_obrigatorios()', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.exportar_obrigatorios()', 'EXECUTE') THEN
    RAISE EXCEPTION 'eobr_pos: privilegios de EXECUTE fora do esperado (core: so service_role; wrapper: authenticated + service_role, nunca anon)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
