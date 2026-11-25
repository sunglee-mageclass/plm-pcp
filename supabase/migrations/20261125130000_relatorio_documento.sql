-- Relatorio composto (Dashboard > Relatorios, 25/nov/2026) - Task 5: _relatorio_salvar_core aceita o ENVELOPE DE DOCUMENTO.
-- Desenho: docs/superpowers/specs/2026-11-25-relatorio-composto-design.md.
--
-- O `_config jsonb` salvo passa a poder ser o envelope  {v:1, titulo, periodo, filtros, blocos:[{id, titulo?, herdaFiltros, config}]}
-- (1..20 blocos, ids unicos; cada `config` passa na MESMA whitelist de hoje). O caminho antigo (config de 1 relatorio, SEM `blocos`)
-- continua valido (retrocompat ate o backfill rodar). Alem do BACKFILL unico no fim (salvos antigos -> documento de 1 bloco), so
-- CREATE OR REPLACE do _relatorio_salvar_core: assinatura FIXA (a 110000
-- tem guarda de identity_arguments), ACL preservada pelo CREATE OR REPLACE (REVOKE dos 3 + GRANT service_role da 110000 intactos).
-- Motor (_relatorio_executar_core/relatorio_executar) e as outras 6 RPCs NAO mudam. Erros ASCII (acento vira 500).
-- Rollback: supabase/rollback/20261125130000_relatorio_documento_down.sql (devolve o corpo EXATO da 110000).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public._relatorio_salvar_core(
  _tenant uuid, _user uuid, _id uuid, _nome text, _descricao text, _config jsonb, _compartilhado boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  c_teto CONSTANT int := 50;
  c_max_blocos CONSTANT int := 20;
  v_nome text; v_desc text; v_cat jsonb; v_j jsonb; v_comp boolean := coalesce(_compartilhado, false);
  v_n int; v_r public.relatorios_salvos%ROWTYPE; v_novo uuid;
  v_cfgs jsonb; v_cfg jsonb; v_bloco jsonb; v_ids text[] := '{}'; v_bid text;
BEGIN
  IF _tenant IS NULL OR _tenant = '00000000-0000-0000-0000-000000000000'::uuid
     OR _tenant IS DISTINCT FROM public.get_user_tenant_id() OR _user IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'relatorio_loja_invalida' USING ERRCODE = '42501';
  END IF;

  v_nome := btrim(coalesce(_nome, ''));
  IF v_nome = '' OR char_length(v_nome) > 80 THEN
    RAISE EXCEPTION 'relatorio_nome_invalido' USING ERRCODE = 'P0001';
  END IF;
  v_desc := nullif(btrim(coalesce(_descricao, '')), '');
  IF v_desc IS NOT NULL AND char_length(v_desc) > 500 THEN
    RAISE EXCEPTION 'relatorio_descricao_invalida' USING ERRCODE = 'P0001';
  END IF;

  v_cat := public._relatorio_catalogo();

  IF _config IS NOT NULL AND jsonb_typeof(_config) = 'object' AND _config ? 'blocos' THEN
    -- ENVELOPE DE DOCUMENTO: valida o cabecalho e os blocos; depois cada bloco-config passa na whitelist comum (loop abaixo).
    IF length(_config::text) > 220000 THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: tamanho' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(_config) k WHERE k NOT IN ('v', 'titulo', 'periodo', 'filtros', 'blocos')) THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: chave_desconhecida' USING ERRCODE = 'P0001';
    END IF;
    IF _config -> 'v' IS DISTINCT FROM '1'::jsonb THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: v' USING ERRCODE = 'P0001';
    END IF;
    IF jsonb_typeof(_config -> 'titulo') IS DISTINCT FROM 'string'
       OR char_length(btrim(_config ->> 'titulo')) < 1 OR char_length(_config ->> 'titulo') > 120 THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: titulo' USING ERRCODE = 'P0001';
    END IF;
    -- periodo/filtros do documento: mesma whitelist de chaves do bloco.
    IF _config -> 'periodo' IS NOT NULL
       AND (jsonb_typeof(_config -> 'periodo') <> 'object'
            OR EXISTS (SELECT 1 FROM jsonb_object_keys(_config -> 'periodo') k WHERE k NOT IN ('base', 'de', 'ate'))) THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: periodo' USING ERRCODE = 'P0001';
    END IF;
    IF _config -> 'filtros' IS NOT NULL
       AND (jsonb_typeof(_config -> 'filtros') <> 'object'
            OR EXISTS (SELECT 1 FROM jsonb_object_keys(_config -> 'filtros') k
                        WHERE k = 'periodo' OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_cat -> 'filtros') f WHERE f = k))) THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: filtros' USING ERRCODE = 'P0001';
    END IF;
    -- blocos: 1..20, cada um {id, titulo?, herdaFiltros, config}; ids unicos.
    IF jsonb_typeof(_config -> 'blocos') IS DISTINCT FROM 'array' OR jsonb_array_length(_config -> 'blocos') < 1 THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: blocos' USING ERRCODE = 'P0001';
    END IF;
    IF jsonb_array_length(_config -> 'blocos') > c_max_blocos THEN
      RAISE EXCEPTION 'relatorio_blocos_demais' USING ERRCODE = 'P0001';
    END IF;
    v_cfgs := '[]'::jsonb;
    FOR v_bloco IN SELECT value FROM jsonb_array_elements(_config -> 'blocos') LOOP
      IF jsonb_typeof(v_bloco) IS DISTINCT FROM 'object'
         OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_bloco) k WHERE k NOT IN ('id', 'titulo', 'herdaFiltros', 'config')) THEN
        RAISE EXCEPTION 'relatorio_documento_invalido: bloco' USING ERRCODE = 'P0001';
      END IF;
      IF jsonb_typeof(v_bloco -> 'id') IS DISTINCT FROM 'string'
         OR char_length(v_bloco ->> 'id') < 1 OR char_length(v_bloco ->> 'id') > 64 THEN
        RAISE EXCEPTION 'relatorio_documento_invalido: bloco_id' USING ERRCODE = 'P0001';
      END IF;
      v_bid := v_bloco ->> 'id';
      IF v_bid = ANY (v_ids) THEN
        RAISE EXCEPTION 'relatorio_documento_invalido: bloco_id' USING ERRCODE = 'P0001';
      END IF;
      v_ids := v_ids || v_bid;
      IF jsonb_typeof(v_bloco -> 'herdaFiltros') IS DISTINCT FROM 'boolean' THEN
        RAISE EXCEPTION 'relatorio_documento_invalido: bloco_herda' USING ERRCODE = 'P0001';
      END IF;
      IF v_bloco ? 'titulo'
         AND (jsonb_typeof(v_bloco -> 'titulo') <> 'string' OR char_length(v_bloco ->> 'titulo') > 120) THEN
        RAISE EXCEPTION 'relatorio_documento_invalido: bloco_titulo' USING ERRCODE = 'P0001';
      END IF;
      v_cfgs := v_cfgs || jsonb_build_array(coalesce(v_bloco -> 'config', 'null'::jsonb));
    END LOOP;
  ELSE
    -- CAMINHO ANTIGO (config de 1 relatorio, sem `blocos`): a mesma validacao de sempre, sobre uma lista de 1 config.
    IF _config IS NULL OR jsonb_typeof(_config) <> 'object' OR length(_config::text) > 20000 THEN
      RAISE EXCEPTION 'relatorio_config_invalida: config' USING ERRCODE = 'P0001';
    END IF;
    v_cfgs := jsonb_build_array(_config);
  END IF;

  -- config(s): so a whitelist de CHAVES (nenhuma string do cliente e ecoada na mensagem). Roda 1x (antigo) ou 1x por bloco (envelope).
  FOR v_cfg IN SELECT value FROM jsonb_array_elements(v_cfgs) LOOP
    IF jsonb_typeof(v_cfg) <> 'object' OR length(v_cfg::text) > 20000 THEN
      RAISE EXCEPTION 'relatorio_config_invalida: config' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_cfg) k WHERE k NOT IN ('v', 'eixos', 'medidas', 'filtros', 'periodo', 'grafico', 'opcoes')) THEN
      RAISE EXCEPTION 'relatorio_config_invalida: chave_desconhecida' USING ERRCODE = 'P0001';
    END IF;
    IF v_cfg -> 'v' IS DISTINCT FROM '1'::jsonb THEN
      RAISE EXCEPTION 'relatorio_config_invalida: v' USING ERRCODE = 'P0001';
    END IF;

    v_j := coalesce(v_cfg -> 'eixos', '[]'::jsonb);
    IF jsonb_typeof(v_j) <> 'array' OR jsonb_array_length(v_j) > 5
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_j) e WHERE jsonb_typeof(e) <> 'string')
       OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_j) k
                   WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_cat -> 'dimensoes') d WHERE d ->> 'key' = k)) THEN
      RAISE EXCEPTION 'relatorio_config_invalida: eixos' USING ERRCODE = 'P0001';
    END IF;

    v_j := coalesce(v_cfg -> 'medidas', '[]'::jsonb);
    IF jsonb_typeof(v_j) <> 'array' OR jsonb_array_length(v_j) = 0 OR jsonb_array_length(v_j) > 60
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_j) e WHERE jsonb_typeof(e) <> 'string')
       OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_j) k
                   WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_cat -> 'medidas') d WHERE d ->> 'key' = k)) THEN
      RAISE EXCEPTION 'relatorio_config_invalida: medidas' USING ERRCODE = 'P0001';
    END IF;

    v_j := coalesce(v_cfg -> 'filtros', '{}'::jsonb);
    IF jsonb_typeof(v_j) <> 'object'
       OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_j) k
                   WHERE k = 'periodo' OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_cat -> 'filtros') f WHERE f = k)) THEN
      RAISE EXCEPTION 'relatorio_config_invalida: filtros' USING ERRCODE = 'P0001';
    END IF;

    IF v_cfg -> 'periodo' IS NOT NULL
       AND (jsonb_typeof(v_cfg -> 'periodo') <> 'object'
            OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_cfg -> 'periodo') k WHERE k NOT IN ('base', 'de', 'ate'))) THEN
      RAISE EXCEPTION 'relatorio_config_invalida: periodo' USING ERRCODE = 'P0001';
    END IF;

    IF jsonb_typeof(v_cfg -> 'grafico') IS DISTINCT FROM 'object'
       OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_cfg -> 'grafico') k WHERE k NOT IN ('tipo', 'medida', 'top')) THEN
      RAISE EXCEPTION 'relatorio_config_invalida: grafico' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  IF _id IS NULL THEN
    -- Teto por usuario (serializa as criacoes simultaneas do mesmo usuario: sem estourar o teto por corrida).
    PERFORM pg_advisory_xact_lock(hashtextextended('relatorios_salvos:' || _user::text, 0));
    SELECT count(*) INTO v_n FROM public.relatorios_salvos WHERE tenant_id = _tenant AND user_id = _user;
    IF v_n >= c_teto THEN
      RAISE EXCEPTION 'relatorios_limite' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.relatorios_salvos (tenant_id, user_id, nome, descricao, config, compartilhado)
    VALUES (_tenant, _user, v_nome, v_desc, _config, v_comp)
    RETURNING id INTO v_novo;
    RETURN v_novo;
  END IF;

  SELECT * INTO v_r FROM public.relatorios_salvos WHERE id = _id AND tenant_id = _tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'relatorio_nao_encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF v_r.user_id = _user THEN
    UPDATE public.relatorios_salvos
       SET nome = v_nome, descricao = v_desc, config = _config, compartilhado = v_comp,
           updated_at = now(), aberto_em = now()
     WHERE id = _id;
  ELSIF v_r.compartilhado AND (public.is_tenant_admin() OR public.is_super_admin()) THEN
    -- Admin da loja edita o CONTEUDO do compartilhado; quem compartilha/privatiza e so o dono (relatorio_compartilhar).
    UPDATE public.relatorios_salvos
       SET nome = v_nome, descricao = v_desc, config = _config, updated_at = now(), aberto_em = now()
     WHERE id = _id;
  ELSE
    RAISE EXCEPTION 'relatorio_sem_permissao' USING ERRCODE = '42501';
  END IF;
  RETURN _id;
END
$fn$;

-- NAO mexe em grants: o CREATE OR REPLACE preserva o ACL da 110000 (REVOKE PUBLIC/anon/authenticated + GRANT service_role).

-- =====================================================================================================================
-- BACKFILL UNICO (Task 6): salvo antigo (1 ConfigRelatorio, SEM `blocos`) -> documento de 1 bloco, no MESMO commit do core novo.
-- Idempotente: detecta pela AUSENCIA de `blocos`; re-rodar e no-op. NAO mexe em aberto_em/updated_at (nao renova o expurgo).
-- Backup do config antigo em _bkp_relatorio_documento_backfill (RLS sem policy + REVOKE ALL); o rollback NAO reverte o backfill.
-- =====================================================================================================================
CREATE TABLE IF NOT EXISTS public._bkp_relatorio_documento_backfill (
  id uuid PRIMARY KEY, config_antes jsonb NOT NULL, convertido_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public._bkp_relatorio_documento_backfill ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public._bkp_relatorio_documento_backfill FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._relatorio_documento_backfill() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $bf$
DECLARE v_n int := 0;
BEGIN
  WITH antigos AS (
    SELECT id, nome, config FROM public.relatorios_salvos
     WHERE jsonb_typeof(config) = 'object' AND NOT (config ? 'blocos')
     FOR UPDATE
  ), bkp AS (
    INSERT INTO public._bkp_relatorio_documento_backfill (id, config_antes)
    SELECT id, config FROM antigos
    ON CONFLICT (id) DO NOTHING
  )
  UPDATE public.relatorios_salvos s SET config = jsonb_build_object(
    'v', 1,
    'titulo', left(coalesce(nullif(btrim(a.nome), ''), 'Relatorio'), 120),
    'periodo', coalesce(a.config -> 'periodo', jsonb_build_object('base', 'mes_ano_card')),
    'filtros', coalesce(a.config -> 'filtros', '{}'::jsonb),
    'blocos', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid()::text, 'herdaFiltros', true, 'config', a.config))
  )
  FROM antigos a WHERE s.id = a.id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END
$bf$;
REVOKE ALL ON FUNCTION public._relatorio_documento_backfill() FROM PUBLIC, anon, authenticated;

-- roda o backfill na aplicacao (idempotente)
SELECT public._relatorio_documento_backfill();

COMMIT;
