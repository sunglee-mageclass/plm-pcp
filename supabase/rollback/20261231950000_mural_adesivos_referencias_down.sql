-- Inverso (NEUTRO) de supabase/migrations/20261231950000_mural_adesivos_referencias.sql (Mural: adesivos, fotos de referencia e aparencia).
-- O que faz: as 5 RPCs (mural_salvar_adesivo, mural_excluir_adesivo, mural_salvar_referencias, mural_salvar_aparencia, mural_limpar_aparencia) e os 5 _core viram NEUTROS (assinatura, DEFINER, search_path e ACL preservados)
--   e RECUSAM (P0001 'mural_desativado'); as 2 funcoes de gatilho de unicidade viram PASSA-DIRETO (os gatilhos continuam la, mas nao fazem mais nada); e a _auditoria_area volta ao texto EXATO de antes
--   (o da 20261231650000: as tabelas `mural_*` voltam a cair em "outros" na leitura da Auditoria; os registros ja gravados nao mudam, so a area em que aparecem). As 4 TABELAS, os dados, os gatilhos de auditoria e de unicidade, a
--   publicacao do Realtime e as policies FICAM: quem ja colou adesivo, subiu foto ou pintou a faixa nao perde nada e reaplicar a ida volta a funcionar. O DROP e o 20261231950000_mural_adesivos_referencias_down_drop.sql.
--   As fotos subidas ficam no bucket (este arquivo nao apaga arquivo nenhum).
-- Guarda: so roda sobre o DEPOIS da ida (ou sobre o proprio NEUTRO, idempotente); recusa se outra frente mexeu no texto de uma das funcoes (ou da _auditoria_area). Ida ausente = recusa.
-- Trava: SO catalogo (CREATE OR REPLACE; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- Ordem (LIFO): SITE primeiro (o Mural chama as RPCs), depois os inversos da 970000 e da 960000 (se vivas), depois ESTE arquivo e por ultimo o da 940000. E ESTE vem ANTES de qualquer reaplicacao ou inverso da 650000 (a _auditoria_area).
-- Site novo + banco neutro: salvar/excluir adesivo, salvar fotos e salvar/limpar aparencia dao erro (a tela avisa); o que ja foi gravado continua lido (as tabelas ficam).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  IF to_regclass('public.mural_adesivos') IS NULL OR to_regclass('public.mural_referencias') IS NULL
     OR to_regclass('public.mural_referencias_arranjo') IS NULL OR to_regclass('public.mural_aparencia') IS NULL THEN
    RAISE EXCEPTION 'mural_down: as tabelas da ida nao existem - a ida nao esta aplicada' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._auditoria_area(text)') IS NULL THEN
    RAISE EXCEPTION 'mural_down: public._auditoria_area(text) ausente' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._auditoria_area(text)')));
  IF v NOT IN ('e961103cf0f1f5c2ca0adcad6880dca4', '4d0254b7752424a01a8c9d5292fc5e11') THEN
    RAISE EXCEPTION 'mural_down: public._auditoria_area com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', v USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_referencias_arranjo_unico()', '483d4c40b682fc0bfcc7583ced18ce64', 'fbf53949da60e679d1b77fa55d50cbd5'),
      ('public._mural_aparencia_unica()', 'd3029e9671fc16437018c697b875a814', '8e2a465c73d5c1600d6338c3110bf624'),
      ('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)', '00a474c41523c52331890905486885de', 'b9cfc569f4477991b1177cf627303650'),
      ('public._mural_excluir_adesivo_core(uuid,uuid)', 'f5127e62488ffd21366a4fb0ce9695b7', '882bcd9b0d757bd381f17ed3f41402c4'),
      ('public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)', '5ca93c3e3242b1280b6434c16448f33f', '0e49b8f3187609a7c2b0b89bc30e9030'),
      ('public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)', '862054aac9a784b6e03b04ce8d83b591', '2cff8e1bff407cae7996bf9140658a80'),
      ('public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)', '3eea4b00fe545cbd425e035e7eee4695', '3d8c5d2cce70ee3ec3dbe624f135b95b'),
      ('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', '7365d2ee522b8a2f176a0fe4f912f7e9', '48621fb584a77dda6896666fa88cec94'),
      ('public.mural_excluir_adesivo(uuid)', '7ba41d4f41567e96011ebb6996d48694', '3aba9721438f0772423a55618a980dd7'),
      ('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)', '8171228415bbb5e37783651e21679a65', '04110a928e1fa22a7b56a5987c62e868'),
      ('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)', '0527a7e8a6c31bec0df4c6dfa8949ef0', 'a5b12eed818b796d631fba9d89e89059'),
      ('public.mural_limpar_aparencia(uuid,uuid,text,integer)', '716952aec4925e7b7cacc7ec1a90c6c0', '93afe038dd466db660b7107a96aefd76')
    ) AS f(sig, depois, neutro)
  LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'mural_down: % ausente - a ida nao esta aplicada', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.depois, r.neutro) THEN
      RAISE EXCEPTION 'mural_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- (1) as 2 funcoes de gatilho: passa-direto
CREATE OR REPLACE FUNCTION public._mural_referencias_arranjo_unico()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_aparencia_unica()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN NEW;
END
$function$;

-- (2) os 5 _core neutros
CREATE OR REPLACE FUNCTION public._mural_salvar_adesivo_core(_tenant uuid, _id uuid, _colecao_id uuid, _subcolecao_id uuid, _x numeric, _y numeric, _texto text, _cor text, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_excluir_adesivo_core(_tenant uuid, _id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_salvar_referencias_core(_tenant uuid, _colecao_id uuid, _subcolecao_id uuid, _ordem text[], _escondidas text[], _adicionar text[], _remover uuid[], _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_salvar_aparencia_core(_tenant uuid, _colecao_id uuid, _subcolecao_id uuid, _alvo text, _cor_fundo text, _cor_titulo text, _fonte_titulo text, _tamanho_titulo text, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public._mural_limpar_aparencia_core(_tenant uuid, _colecao_id uuid, _subcolecao_id uuid, _alvo text, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

-- (3) os 5 wrappers neutros
CREATE OR REPLACE FUNCTION public.mural_salvar_adesivo(_id uuid, _colecao_id uuid, _subcolecao_id uuid, _x numeric, _y numeric, _texto text, _cor text, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_excluir_adesivo(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_salvar_referencias(_colecao_id uuid, _subcolecao_id uuid, _ordem text[], _escondidas text[], _adicionar text[], _remover uuid[], _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_salvar_aparencia(_colecao_id uuid, _subcolecao_id uuid, _alvo text, _cor_fundo text, _cor_titulo text, _fonte_titulo text, _tamanho_titulo text, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_limpar_aparencia(_colecao_id uuid, _subcolecao_id uuid, _alvo text, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION 'mural_desativado' USING ERRCODE = 'P0001';
END
$function$;

-- (4) a _auditoria_area volta ao texto EXATO da 20261231650000
CREATE OR REPLACE FUNCTION public._auditoria_area(_tabela text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Area da tela (filtro "Area") pelo NOME TECNICO da tabela. Pura. Tabela que nao casa com nada cai em 'outros': nunca some.
  -- Espelho TS: a fixture tests/fixtures/audit-campos-sensiveis.ts (AREAS_POR_TABELA) e o anti-drift de audg-leitura.test.ts.
  IF _tabela IS NULL OR btrim(_tabela) = '' THEN
    RETURN 'outros';
  END IF;
  IF _tabela IN ('tenants', 'system_settings', 'audit_log') THEN
    RETURN 'sistema';
  END IF;
  IF _tabela IN ('users', 'user_roles', 'user_permissions', 'papeis', 'profiles', 'user_ui_prefs') OR starts_with(_tabela, 'papel_') THEN
    RETURN 'usuarios';
  END IF;
  IF starts_with(_tabela, 'tenant_config') OR starts_with(_tabela, 'markup_') OR _tabela = 'relatorios_salvos' THEN
    RETURN 'configuracoes';
  END IF;
  IF starts_with(_tabela, 'integracao') THEN
    RETURN 'integracao';
  END IF;
  IF starts_with(_tabela, 'ocs_') OR starts_with(_tabela, 'oc_') THEN
    RETURN 'compras';
  END IF;
  IF starts_with(_tabela, 'parcelas') THEN
    RETURN 'financeiro';
  END IF;
  IF _tabela IN ('controle_qualidade', 'lancamentos') OR starts_with(_tabela, 'cq_') OR starts_with(_tabela, 'direcionamento') OR starts_with(_tabela, 'loja_direcionamento') THEN
    RETURN 'cq_expedicao';
  END IF;
  IF starts_with(_tabela, 'producao_') THEN
    RETURN 'pcp_servicos';
  END IF;
  IF _tabela = 'cad' OR starts_with(_tabela, 'cad_') THEN
    RETURN 'explosao';
  END IF;
  IF starts_with(_tabela, 'estoque_') OR starts_with(_tabela, 'ordens_saida') OR starts_with(_tabela, 'rolos') OR starts_with(_tabela, 'armario')
     OR _tabela IN ('enderecamento_tecido', 'destinos_saida') THEN
    RETURN 'estoque';
  END IF;
  IF _tabela IN ('modelos', 'colecoes', 'produtos_acabados', 'produtos_importados') OR starts_with(_tabela, 'modelo_') OR starts_with(_tabela, 'plan_tecido')
     OR starts_with(_tabela, 'colecao_') OR starts_with(_tabela, 'otb_') OR starts_with(_tabela, 'mix_') OR starts_with(_tabela, 'produto_acabado')
     OR starts_with(_tabela, 'produto_importado') THEN
    RETURN 'planejamento';
  END IF;
  IF _tabela IN ('artigos', 'aviamentos', 'etiquetas', 'colaboradores', 'empresas', 'representantes', 'cores', 'cores_apelido', 'linhas', 'grupos', 'grupos_produto', 'tamanhos_grade',
                 'lojas_direcionamento', 'lancamento_opcoes', 'unidades', 'meses', 'anos', 'servicos', 'intervalos_largura')
     OR starts_with(_tabela, 'artigo') OR starts_with(_tabela, 'variantes_') OR starts_with(_tabela, 'aviamento') OR starts_with(_tabela, 'etiqueta')
     OR starts_with(_tabela, 'categorias_') OR starts_with(_tabela, 'subcategorias') OR starts_with(_tabela, 'materiais_') OR starts_with(_tabela, 'colaborador')
     OR starts_with(_tabela, 'empresa_') OR starts_with(_tabela, 'tipos_') OR starts_with(_tabela, 'servicos') THEN
    RETURN 'cadastros';
  END IF;
  RETURN 'outros';
END
$function$;

DO $pos$
DECLARE
  r record;
  t text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._auditoria_area(text)', 'e961103cf0f1f5c2ca0adcad6880dca4'),
      ('public._mural_referencias_arranjo_unico()', 'fbf53949da60e679d1b77fa55d50cbd5'),
      ('public._mural_aparencia_unica()', '8e2a465c73d5c1600d6338c3110bf624'),
      ('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)', 'b9cfc569f4477991b1177cf627303650'),
      ('public._mural_excluir_adesivo_core(uuid,uuid)', '882bcd9b0d757bd381f17ed3f41402c4'),
      ('public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)', '0e49b8f3187609a7c2b0b89bc30e9030'),
      ('public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)', '2cff8e1bff407cae7996bf9140658a80'),
      ('public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)', '3d8c5d2cce70ee3ec3dbe624f135b95b'),
      ('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', '48621fb584a77dda6896666fa88cec94'),
      ('public.mural_excluir_adesivo(uuid)', '3aba9721438f0772423a55618a980dd7'),
      ('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)', '04110a928e1fa22a7b56a5987c62e868'),
      ('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)', 'a5b12eed818b796d631fba9d89e89059'),
      ('public.mural_limpar_aparencia(uuid,uuid,text,integer)', '93afe038dd466db660b7107a96aefd76')
    ) AS f(sig, neutro)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.neutro THEN
      RAISE EXCEPTION 'mural_down: pos-condicao falhou em % (texto esperado)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- ACL preservada: os 5 wrappers seguem para authenticated/service_role; os 5 _core e as 2 funcoes de gatilho so por dentro; a _auditoria_area so para service_role
  IF has_function_privilege('anon', 'public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', 'EXECUTE') OR has_function_privilege('anon', 'public.mural_excluir_adesivo(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)', 'EXECUTE') OR has_function_privilege('anon', 'public.mural_limpar_aparencia(uuid,uuid,text,integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.mural_excluir_adesivo(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.mural_limpar_aparencia(uuid,uuid,text,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_excluir_adesivo_core(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._mural_referencias_arranjo_unico()', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_aparencia_unica()', 'EXECUTE')
     OR has_function_privilege('anon', 'public._auditoria_area(text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._auditoria_area(text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public._auditoria_area(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'mural_down: pos-condicao falhou na ACL' USING ERRCODE = 'P0001';
  END IF;
  -- as 4 tabelas, os gatilhos de auditoria e os 2 de unicidade ficam
  FOREACH t IN ARRAY ARRAY['mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia'] LOOP
    IF to_regclass('public.' || t) IS NULL OR NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = ('public.' || t)::regclass AND g.tgname = 'audit_' || t AND NOT g.tgisinternal) THEN
      RAISE EXCEPTION 'mural_down: a tabela % (ou o gatilho de auditoria dela) nao pode sumir neste inverso', t USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
