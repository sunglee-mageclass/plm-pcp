-- INSUMOS CRIADOS PELO SISTEMA NASCEM COM O % LOSS PADRAO DA LOJA (pedido do dono 18/dez/2026, Deploy A3, spec 3.4 e 12.4). Hoje tudo nasce com Loss 0.
-- O QUE FAZ (nenhum dado muda; so catalogo - CREATE OR REPLACE de 2 funcoes, UMA transacao, ACL/DEFINER/search_path preservados):
--   1) _insumos_padrao_aplicar(uuid): os "Insumos padrao" da loja entram no card novo com loss_percent = tenant_config.loss_padrao (0 se a loja nao definiu).
--   2) salvar_insumos_iniciais(uuid,jsonb): a linha sem "loss_percent" (chave ausente ou JSON null) nasce com o % Loss padrao; o numero informado vale como veio (inclusive 0).
--      Atencao: antes, JSON null tambem era 0; agora e o padrao (igual a chave ausente). Quem chama a partir de _plan_tecido_criar_card_core e importar_modelo_linha herda sozinho.
--   Linhas que ja existem NAO mudam (nenhum UPDATE); trocar o % da loja depois NAO mexe em item antigo (so item novo).
-- GUARDA lossg410_coluna (P0001, nada muda): a coluna tenant_config.loss_padrao (migration 20261231400000) tem de existir. plpgsql so reclama de coluna na execucao e
--   _insumos_padrao_aplicar engole o erro (EXCEPTION WHEN OTHERS): sem esta guarda a ida passaria calada e todo insumo nasceria com 0.
-- GUARDA lossg410_fn (P0001, nada muda): funcao com texto inesperado (outra frente mexeu) ou sobrecarga duplicada.
-- TRAVA: so catalogo (CREATE OR REPLACE FUNCTION); nenhuma tabela e travada. Qualquer hora; idempotente (aceita o ANTES ou o DEPOIS de cada funcao).
-- DEPLOY: banco ANTES do site. Ordem da frente: 400000 -> 410000 -> 420000 -> 430000 -> 440000 -> SITE -> 450000.
-- VOLTA: supabase/rollback/20261231410000_loss_padrao_insumos_down.sql (devolve o texto de ANTES das 2 funcoes; sem _down_drop: a migration nao cria nada). O _down RECUSA (P0001 lossg410_down, nada muda)
--   se outra frente redefiniu alguma das 2 funcoes por cima. LIFO: ... -> 410000_down -> 400000_down -> 400000_down_drop (o _down_drop da 400000 recusa enquanto estas funcoes citarem loss_padrao).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._insumos_padrao_aplicar(uuid)
--     ANTES  21ef2312ed1e7ac86c6fa931ae5b25d5
--     DEPOIS 228acfb9554b730969cffc2ddfa6ce85
--   public.salvar_insumos_iniciais(uuid,jsonb)
--     ANTES  c174ac10e95c1902354d18a2ef80b5e7
--     DEPOIS 80d8d5086c2a43d77ac84586ea24d8d6
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  i int := 0;
  v text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute a
     WHERE a.attrelid = 'public.tenant_config'::regclass AND a.attname = 'loss_padrao' AND NOT a.attisdropped AND a.atttypid = 'numeric'::regtype
  ) THEN
    RAISE EXCEPTION 'lossg410_coluna: tenant_config.loss_padrao nao existe - aplique a 20261231400000 antes; nada mudou' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._insumos_padrao_aplicar(uuid)', '21ef2312ed1e7ac86c6fa931ae5b25d5', '228acfb9554b730969cffc2ddfa6ce85'),
      ('public.salvar_insumos_iniciais(uuid,jsonb)', 'c174ac10e95c1902354d18a2ef80b5e7', '80d8d5086c2a43d77ac84586ea24d8d6')
    ) AS t(sig, antes, depois)
  LOOP
    i := i + 1;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'lossg410_fn: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    PERFORM set_config('app.lossg410_antes_' || i, (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)), true);
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_insumos_padrao_aplicar', 'salvar_insumos_iniciais')) <> 2 THEN
    RAISE EXCEPTION 'lossg410_fn: sobrecarga inesperada de uma das 2 funcoes' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._insumos_padrao_aplicar(_modelo_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_lista jsonb;
  v_it jsonb;
  v_e uuid;
  v_c uuid;
  v_ct text;
  v_q numeric;
  v_par text;
  v_pares text[] := ARRAY[]::text[];
  v_es uuid[] := ARRAY[]::uuid[];
  v_cs uuid[] := ARRAY[]::uuid[];
  v_qs numeric[] := ARRAY[]::numeric[];
BEGIN
  -- checagens so-leitura, FORA do sub-bloco (sem subtransacao/XID) e sem trava de linha
  SELECT m.tenant_id, m.origem INTO v_tenant, v_origem
    FROM public.modelos m
   WHERE m.id = _modelo_id;
  IF v_tenant IS NULL OR v_origem IS DISTINCT FROM 'interno' THEN
    RETURN 0;
  END IF;
  SELECT tc.insumos_padrao INTO v_lista FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant;
  IF jsonb_typeof(v_lista) IS DISTINCT FROM 'array' THEN
    RETURN 0;
  END IF;
  IF jsonb_array_length(v_lista) = 0 THEN
    RETURN 0;
  END IF;
  IF EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = _modelo_id) THEN
    RETURN 0;
  END IF;
  BEGIN
    FOR v_it IN
      SELECT a.value FROM jsonb_array_elements(v_lista) WITH ORDINALITY AS a(value, ord) ORDER BY a.ord LIMIT 200
    LOOP
      EXIT WHEN cardinality(v_es) >= 20;
      CONTINUE WHEN jsonb_typeof(v_it) IS DISTINCT FROM 'object';
      -- insumo: texto uuid de etiquetas da loja do card
      CONTINUE WHEN jsonb_typeof(v_it -> 'etiqueta_id') IS DISTINCT FROM 'string';
      CONTINUE WHEN (v_it ->> 'etiqueta_id') !~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$';
      v_e := (v_it ->> 'etiqueta_id')::uuid;
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.etiquetas e WHERE e.id = v_e AND e.tenant_id = v_tenant);
      -- consumo: numero JSON de 0 a 9999, no maximo 4 casas (a mesma regra da Config da Loja)
      CONTINUE WHEN jsonb_typeof(v_it -> 'consumo') IS DISTINCT FROM 'number';
      v_q := (v_it ->> 'consumo')::numeric;
      CONTINUE WHEN v_q < 0 OR v_q > 9999;
      CONTINUE WHEN v_q <> round(v_q, 4);
      -- cor: so vale uuid de uma cor da loja presente nas variantes do insumo; senao, sem cor
      v_c := NULL;
      v_ct := CASE WHEN jsonb_typeof(v_it -> 'cor_id') = 'string' THEN v_it ->> 'cor_id' END;
      IF v_ct ~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$' THEN
        IF EXISTS (SELECT 1 FROM public.cores co WHERE co.id = v_ct::uuid AND co.tenant_id = v_tenant)
           AND EXISTS (SELECT 1 FROM public.variantes_etiqueta ve WHERE ve.etiqueta_id = v_e AND ve.cor_id = v_ct::uuid) THEN
          v_c := v_ct::uuid;
        END IF;
      END IF;
      -- par (insumo, cor) repetido: fica o 1o
      v_par := v_e::text || '|' || coalesce(v_c::text, '');
      CONTINUE WHEN v_par = ANY (v_pares);
      v_pares := array_append(v_pares, v_par);
      v_es := array_append(v_es, v_e);
      v_cs := array_append(v_cs, v_c);
      v_qs := array_append(v_qs, v_q);
    END LOOP;
    IF cardinality(v_es) = 0 THEN
      RETURN 0;
    END IF;
    INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, cor_id, numero, consumo, loss_percent, custo_previsto)
    SELECT v_tenant, _modelo_id, u.e, u.c, u.o::integer, u.q, coalesce((SELECT least(100, greatest(0, tc.loss_padrao)) FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant), 0), 0
      FROM unnest(v_es, v_cs, v_qs) WITH ORDINALITY AS u(e, c, q, o)
     ORDER BY u.o;
    RETURN cardinality(v_es);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'insumos padrao nao aplicados ao card % (SQLSTATE %): %', _modelo_id, SQLSTATE,
      regexp_replace(SQLERRM, '[^ -~]', '?', 'g');
    RETURN 0;
  END;
END;
$function$;

CREATE OR REPLACE FUNCTION public.salvar_insumos_iniciais(_modelo_id uuid, _linhas jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_it jsonb;
  v_i integer;
  v_ct text;
  v_es uuid[] := ARRAY[]::uuid[];
  v_cs uuid[] := ARRAY[]::uuid[];
  v_qs numeric[] := ARRAY[]::numeric[];
  v_ls numeric[] := ARRAY[]::numeric[];
  v_l numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado: login' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  SELECT m.tenant_id, m.origem INTO v_tenant, v_origem
    FROM public.modelos m
   WHERE m.id = _modelo_id
     AND m.tenant_id = public.get_user_tenant_id()
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0001';
  END IF;
  IF v_origem IS DISTINCT FROM 'interno' THEN
    RAISE EXCEPTION 'insumos_iniciais_so_interno: o card nao e interno' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = _modelo_id) THEN
    RAISE EXCEPTION 'insumos_iniciais_ja_existem: o card ja tem insumos' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(_linhas) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'insumos_iniciais_invalidos: precisa ser uma lista' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(_linhas) > 20 THEN
    RAISE EXCEPTION 'insumos_iniciais_invalidos: no maximo 20 linhas (veio %)', jsonb_array_length(_linhas) USING ERRCODE = 'P0001';
  END IF;
  FOR v_it, v_i IN
    SELECT a.value, a.ord::integer FROM jsonb_array_elements(_linhas) WITH ORDINALITY AS a(value, ord) ORDER BY a.ord
  LOOP
    IF jsonb_typeof(v_it) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: formato invalido', v_i USING ERRCODE = 'P0001';
    END IF;
    -- insumo: texto uuid de etiquetas da loja
    IF jsonb_typeof(v_it -> 'etiqueta_id') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: insumo nao encontrado nesta loja', v_i USING ERRCODE = 'P0001';
    END IF;
    IF (v_it ->> 'etiqueta_id') !~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$' THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: insumo nao encontrado nesta loja', v_i USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.etiquetas e WHERE e.id = (v_it ->> 'etiqueta_id')::uuid AND e.tenant_id = v_tenant) THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: insumo nao encontrado nesta loja', v_i USING ERRCODE = 'P0001';
    END IF;
    -- cor: ausente, null ou "" = sem cor; texto nao vazio = uuid de cores da loja; outro tipo = recusa
    v_ct := NULL;
    IF jsonb_typeof(v_it -> 'cor_id') = 'string' AND (v_it ->> 'cor_id') <> '' THEN
      v_ct := v_it ->> 'cor_id';
      IF v_ct !~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$' THEN
        RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: cor nao encontrada nesta loja', v_i USING ERRCODE = 'P0001';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.cores co WHERE co.id = v_ct::uuid AND co.tenant_id = v_tenant) THEN
        RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: cor nao encontrada nesta loja', v_i USING ERRCODE = 'P0001';
      END IF;
    ELSIF jsonb_typeof(v_it -> 'cor_id') IS NOT NULL AND jsonb_typeof(v_it -> 'cor_id') NOT IN ('null', 'string') THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: cor nao encontrada nesta loja', v_i USING ERRCODE = 'P0001';
    END IF;
    -- consumo: numero JSON de 0 a 9999
    IF jsonb_typeof(v_it -> 'consumo') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: consumo precisa ser um numero de 0 a 9999', v_i USING ERRCODE = 'P0001';
    END IF;
    IF (v_it ->> 'consumo')::numeric < 0 OR (v_it ->> 'consumo')::numeric > 9999 THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: consumo precisa ser um numero de 0 a 9999', v_i USING ERRCODE = 'P0001';
    END IF;
    IF (v_it ->> 'consumo')::numeric <> round((v_it ->> 'consumo')::numeric, 4) THEN
      RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: consumo com no maximo 4 casas decimais', v_i USING ERRCODE = 'P0001';
    END IF;
    -- perda (opcional): ausente ou null = % Loss padrao da loja (0 se a loja nao definiu); numero JSON de 0 a 100 com no maximo 2 casas (loss_percent numeric(10,2)): o que vier vale, inclusive 0
    v_l := coalesce((SELECT least(100, greatest(0, tc.loss_padrao)) FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant), 0);
    IF coalesce(jsonb_typeof(v_it -> 'loss_percent'), 'null') <> 'null' THEN
      IF jsonb_typeof(v_it -> 'loss_percent') <> 'number' THEN
        RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: perda precisa ser um numero de 0 a 100', v_i USING ERRCODE = 'P0001';
      END IF;
      v_l := (v_it ->> 'loss_percent')::numeric;
      IF v_l < 0 OR v_l > 100 THEN
        RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: perda precisa ser um numero de 0 a 100', v_i USING ERRCODE = 'P0001';
      END IF;
      IF v_l <> round(v_l, 2) THEN
        RAISE EXCEPTION 'insumos_iniciais_invalidos: linha %: perda com no maximo 2 casas decimais', v_i USING ERRCODE = 'P0001';
      END IF;
    END IF;
    v_es := array_append(v_es, (v_it ->> 'etiqueta_id')::uuid);
    v_cs := array_append(v_cs, v_ct::uuid);
    v_qs := array_append(v_qs, (v_it ->> 'consumo')::numeric);
    v_ls := array_append(v_ls, v_l);
  END LOOP;
  IF cardinality(v_es) = 0 THEN
    RETURN 0;
  END IF;
  INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, cor_id, numero, consumo, loss_percent, custo_previsto)
  SELECT v_tenant, _modelo_id, u.e, u.c, u.o::integer, u.q, u.l, 0
    FROM unnest(v_es, v_cs, v_qs, v_ls) WITH ORDINALITY AS u(e, c, q, l, o)
   ORDER BY u.o;
  RETURN cardinality(v_es);
END;
$function$;

DO $pos$
DECLARE
  r record;
  i int := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._insumos_padrao_aplicar(uuid)', '21ef2312ed1e7ac86c6fa931ae5b25d5', '228acfb9554b730969cffc2ddfa6ce85'),
      ('public.salvar_insumos_iniciais(uuid,jsonb)', 'c174ac10e95c1902354d18a2ef80b5e7', '80d8d5086c2a43d77ac84586ea24d8d6')
    ) AS t(sig, antes, depois)
  LOOP
    i := i + 1;
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'lossg410_pos: % nao ficou no texto esperado (%)', r.sig, r.depois USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)) IS DISTINCT FROM current_setting('app.lossg410_antes_' || i, true) THEN
      RAISE EXCEPTION 'lossg410_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0)
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'lossg410_pos: % ficou executavel por anon/PUBLIC (ou service_role perdeu o EXECUTE)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_insumos_padrao_aplicar', 'salvar_insumos_iniciais')) <> 2 THEN
    RAISE EXCEPTION 'lossg410_pos: sobrecarga inesperada de uma das 2 funcoes' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
