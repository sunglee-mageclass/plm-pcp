-- Inverso de 20261125130000_relatorio_documento (Relatorio composto, Task 5): devolve o _relatorio_salvar_core ao corpo EXATO da
-- 20261125110000 (so a whitelist de 1 config; recusa `blocos`). Assinatura e ACL inalteradas (CREATE OR REPLACE preserva o ACL).
-- ATENCAO: o BACKFILL (Task 6) converteu os relatorios salvos antigos em envelope (documento de 1 bloco) e este down NAO o reverte:
-- (a) a tabela public._bkp_relatorio_documento_backfill (config_antes por id) e a funcao public._relatorio_documento_backfill()
--     FICAM (nao sao dropadas aqui) - e o backup que permite restaurar manualmente, ex.:
--       UPDATE public.relatorios_salvos s SET config = b.config_antes FROM public._bkp_relatorio_documento_backfill b WHERE b.id = s.id;
--     (so se o site antigo, que le config de 1 relatorio, for restaurado junto);
-- (b) documentos com `blocos` ja gravados continuam na tabela (so deixam de poder ser RE-salvos por esta funcao antiga).
-- LIFO: SITE antes; este arquivo antes de 20261125110000_relatorios_salvos_down.sql. Idempotente.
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
  v_nome text; v_desc text; v_cat jsonb; v_j jsonb; v_comp boolean := coalesce(_compartilhado, false);
  v_n int; v_r public.relatorios_salvos%ROWTYPE; v_novo uuid;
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

  -- config: so a whitelist de CHAVES (nenhuma string do cliente e ecoada na mensagem).
  IF _config IS NULL OR jsonb_typeof(_config) <> 'object' OR length(_config::text) > 20000 THEN
    RAISE EXCEPTION 'relatorio_config_invalida: config' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(_config) k WHERE k NOT IN ('v', 'eixos', 'medidas', 'filtros', 'periodo', 'grafico', 'opcoes')) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: chave_desconhecida' USING ERRCODE = 'P0001';
  END IF;
  IF _config -> 'v' IS DISTINCT FROM '1'::jsonb THEN
    RAISE EXCEPTION 'relatorio_config_invalida: v' USING ERRCODE = 'P0001';
  END IF;
  v_cat := public._relatorio_catalogo();

  v_j := coalesce(_config -> 'eixos', '[]'::jsonb);
  IF jsonb_typeof(v_j) <> 'array' OR jsonb_array_length(v_j) > 5
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_j) e WHERE jsonb_typeof(e) <> 'string')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_j) k
                 WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_cat -> 'dimensoes') d WHERE d ->> 'key' = k)) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: eixos' USING ERRCODE = 'P0001';
  END IF;

  v_j := coalesce(_config -> 'medidas', '[]'::jsonb);
  IF jsonb_typeof(v_j) <> 'array' OR jsonb_array_length(v_j) = 0 OR jsonb_array_length(v_j) > 60
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_j) e WHERE jsonb_typeof(e) <> 'string')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_j) k
                 WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_cat -> 'medidas') d WHERE d ->> 'key' = k)) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: medidas' USING ERRCODE = 'P0001';
  END IF;

  v_j := coalesce(_config -> 'filtros', '{}'::jsonb);
  IF jsonb_typeof(v_j) <> 'object'
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_j) k
                 WHERE k = 'periodo' OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_cat -> 'filtros') f WHERE f = k)) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: filtros' USING ERRCODE = 'P0001';
  END IF;

  IF _config -> 'periodo' IS NOT NULL
     AND (jsonb_typeof(_config -> 'periodo') <> 'object'
          OR EXISTS (SELECT 1 FROM jsonb_object_keys(_config -> 'periodo') k WHERE k NOT IN ('base', 'de', 'ate'))) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: periodo' USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_typeof(_config -> 'grafico') IS DISTINCT FROM 'object'
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(_config -> 'grafico') k WHERE k NOT IN ('tipo', 'medida', 'top')) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: grafico' USING ERRCODE = 'P0001';
  END IF;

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

COMMIT;
