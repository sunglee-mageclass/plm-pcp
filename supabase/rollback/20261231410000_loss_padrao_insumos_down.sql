-- Inverso de supabase/migrations/20261231410000_loss_padrao_insumos.sql: devolve as 2 funcoes ao texto OFICIAL (o das migrations 20261103175000, COM os comentarios da coluna 0; md5 8e51a47d..., 44da0427...).
-- Por que o oficial e nao o da copia local: e o texto que PRODUCAO tem hoje e que os inversos antigos exigem (20261103175000_down aceita 8e51a47d... e 44da0427...). Devolver o da copia
-- (md5 21ef2312... / c174ac10..., sem os comentarios) faria esses inversos recusarem em producao.
-- Insumo criado pelo sistema volta a nascer com Loss 0. Nao mexe em linha ja gravada, nao cria nem apaga nada (sem _down_drop).
-- So catalogo, qualquer hora, idempotente. Aceita na ENTRADA o DEPOIS, o oficial ou o da copia local (md5 21ef2312..., c174ac10...). Guarda lossg410_down (P0001, ASCII, nada muda): texto diferente de todos
-- os 3 = outra frente mexeu por cima: desfaca-a antes.
-- LIFO: ... -> este -> 400000_down -> 400000_down_drop (o _down_drop da 400000 recusa enquanto estas funcoes citarem loss_padrao).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  r record;
  i int := 0;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._insumos_padrao_aplicar(uuid)', '21ef2312ed1e7ac86c6fa931ae5b25d5', '8e51a47dadb9b56970e2903f2bf2624f', 'cb43e5a85e9c28487d446d1a8040c097'),
      ('public.salvar_insumos_iniciais(uuid,jsonb)', 'c174ac10e95c1902354d18a2ef80b5e7', '44da042744bc302a7b129201de93aeac', 'fc4bfee5ccb47165b5d88116a6458c66')
    ) AS t(sig, antes, antes_oficial, depois)
  LOOP
    i := i + 1;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.antes_oficial AND v IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'lossg410_down: % com texto inesperado (md5 %) - outra frente mexeu por cima; desfaca-a antes', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    PERFORM set_config('app.lossg410_antes_' || i, (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)), true);
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._insumos_padrao_aplicar(_modelo_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- [urg R2] lista "Insumos padrao" da loja (tenant_config.insumos_padrao) vira o BOM de insumo (modelo_etiquetas) do card INTERNO
-- recem-criado pelo SERVIDOR (P-306 B: Plan. Tecido "Criar card"/"Criar cards" e Importar dados), logo depois do INSERT do card,
-- na mesma transacao. So age se o card e origem='interno' e ainda NAO tem nenhuma linha em modelo_etiquetas (nunca apaga nem soma).
-- A coluna pode ter sido gravada CRUA (UPDATE direto do admin da loja, fora de salvar_config_loja): RE-VALIDA cada item e IGNORA o
-- que nao serve - item que nao e objeto; insumo que nao e texto uuid ou nao e de etiquetas DA LOJA DO CARD (outra loja, apagado);
-- consumo que nao e numero JSON de 0 a 9999 com no maximo 4 casas; par (insumo, cor) repetido (fica o 1o). Cor que nao e texto uuid de uma cor DA LOJA
-- presente nas variantes do insumo entra como SEM cor (mesma regra do pre-preenchimento da tela). No maximo 20 linhas (limite do
-- editor), na ordem da lista; numero = posicao, perda 0, custo 0 (a fila de custo calcula no COMMIT).
-- NUNCA derruba a criacao do card: o laco + INSERT ficam num sub-bloco que engole qualquer erro, vira WARNING e devolve 0 (o card
-- nasce sem os insumos; a pessoa adiciona na secao Insumos). Devolve quantas linhas gravou.
-- Custo: as checagens so-leitura (card interno, lista da loja nao vazia, card sem linhas) vem ANTES do sub-bloco e SEM trava de
-- linha - lista vazia (ou card que nao se aplica) = 3 SELECTs, sem subtransacao nem XID (um "Criar cards" de dezenas de vagas nao
-- enche o cache de subtransacoes). Sem FOR UPDATE: os chamadores acabaram de inserir o card nesta transacao (invisivel as outras).
-- Le no maximo 200 itens da lista (lista crua gigante gravada por UPDATE direto nao pesa em toda criacao de card).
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
    SELECT v_tenant, _modelo_id, u.e, u.c, u.o::integer, u.q, 0, 0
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
-- [urg R2] BOM INICIAL de insumo (modelo_etiquetas) do card INTERNO novo, gravado pelo CLIENTE logo depois do INSERT do card: o 1o
-- Salvar do Dialog "Novo Modelo" (linhas pre-preenchidas pela lista "Insumos padrao" da loja e ajustadas na tela) e "Criar varios
-- cards" (P-306 B). Portoes: login; modulo Criacao (_exige_modulos); pagina Planejamento OU Desenvolvimento (_seg_exige_pagina - BOM
-- inicial, precedente M1 da S3c), ANTES de qualquer busca. So card DA LOJA (senao nao_encontrado), so interno, so SEM nenhuma linha
-- de insumo (nunca apaga nem soma). Linhas: lista de ate 20 (limite do editor) de {etiqueta_id: insumo DA LOJA, cor_id: ausente,
-- null, "" ou cor DA LOJA, consumo: numero JSON de 0 a 9999 com no maximo 4 casas, loss_percent (Perda %, opcional): ausente/null = 0,
-- numero JSON de 0 a 100 com no maximo 2 casas (as casas das colunas de modelo_etiquetas)}; numero = posicao, custo 0 (a fila de custo
-- calcula no COMMIT;
-- o gatilho de pagina de modelo_etiquetas so morde o papel do cliente e o B3 dele confere a loja de novo). Recusas ASCII com prefixo
-- (a tela traduz). Devolve quantas linhas gravou.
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
    -- perda (opcional): ausente ou null = 0; numero JSON de 0 a 100 com no maximo 2 casas (loss_percent numeric(10,2))
    v_l := 0;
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
      ('public._insumos_padrao_aplicar(uuid)', '21ef2312ed1e7ac86c6fa931ae5b25d5', '8e51a47dadb9b56970e2903f2bf2624f', 'cb43e5a85e9c28487d446d1a8040c097'),
      ('public.salvar_insumos_iniciais(uuid,jsonb)', 'c174ac10e95c1902354d18a2ef80b5e7', '44da042744bc302a7b129201de93aeac', 'fc4bfee5ccb47165b5d88116a6458c66')
    ) AS t(sig, antes, antes_oficial, depois)
  LOOP
    i := i + 1;
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.antes_oficial THEN
      RAISE EXCEPTION 'lossg410_down_pos: % nao voltou ao texto oficial (%)', r.sig, r.antes_oficial USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)) IS DISTINCT FROM current_setting('app.lossg410_antes_' || i, true) THEN
      RAISE EXCEPTION 'lossg410_down_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
