-- Relatorio personalizavel (Dashboard > Relatorios, 24/nov/2026) - Task 6: RELATORIOS SALVOS (tabela + 5 RPCs + expurgo + backfill).
-- Desenho: docs/superpowers/specs/2026-11-24-relatorio-personalizavel-design.md (secao 7.2).
--
--   public.relatorios_salvos            tabela (1 linha por relatorio salvo; privado do dono ou compartilhado com a loja)
--   public.relatorios_listar()          -> {apagados, meus:[...], da_loja:[...]}   (EXPURGO oportunista: aberto_em > 6 meses, teto 500/chamada)
--   public.relatorio_salvar(...)        -> uuid        (cria ou atualiza; valida as CHAVES do _config no catalogo; teto 50 por usuario)
--   public.relatorio_abrir(uuid)        -> {id,nome,descricao,config,compartilhado,dono}   (renova aberto_em = renova o expurgo)
--   public.relatorio_excluir(uuid)      -> void        (dono, ou admin da loja se compartilhado)
--   public.relatorio_compartilhar(uuid, boolean) -> void   (so o dono)
--   + 5 _relatorio*_core(...) DEFINER (EXECUTE so service_role) e o BACKFILL de permissao (dashboard_relatorios ver).
--
-- Fabrica NAO e linha (fica no TS). A escrita na tabela e SO por RPC DEFINER (authenticated sem privilegio direto; RLS ligada de reforco).
-- Mensagens de erro ASCII (acento vira 500). Nenhuma funcao existente e redefinida: so CREATE de funcoes NOVAS.
--
-- !! HORARIO CALMO + BANCO ANTES DO SITE !!  CREATE TABLE / CREATE POLICY / CREATE TRIGGER disparam o hook do supautils, que prende
--    AccessExclusive nas tabelas de auth/storage/realtime ATE O COMMIT (o login pode esperar durante a txn). A txn e curta e tem
--    lock_timeout: 55P03/40P01 = nada mudou, rodar de novo em horario calmo. Idempotente.
-- Volta: supabase/rollback/20261125110000_relatorios_salvos_down.sql (DROP das 10 funcoes; a TABELA fica) e
--        ..._down_drop.sql (DROP TABLE, so com SET LOCAL app.confirmo_drop_relatorios='sim'; os relatorios salvos se perdem).
--        LIFO: 110000_down ANTES de 100000_down. O backfill de permissao nao e revertido (linhas de permissao inofensivas).
-- Aplicar FORA de transacao de teste: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- Guarda de dependencias + sobrecarga (rodar de novo nao pode mascarar uma sobrecarga antiga com assinatura diferente).
DO $dep$
DECLARE v_sig text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'public._relatorio_catalogo()', 'public.get_user_tenant_id()', 'public.user_can_view(text)',
    'public._exige_modulos(text[])', 'public.is_tenant_admin()', 'public.is_super_admin()', 'public.set_tenant_id()'
  ] LOOP
    IF to_regprocedure(v_sig) IS NULL THEN
      RAISE EXCEPTION 'relatorios_dependencia: % ausente', v_sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND ((p.proname = 'relatorios_listar'            AND pg_get_function_identity_arguments(p.oid) <> '')
         OR (p.proname = 'relatorio_salvar'             AND pg_get_function_identity_arguments(p.oid) <> '_id uuid, _nome text, _descricao text, _config jsonb, _compartilhado boolean')
         OR (p.proname = 'relatorio_abrir'              AND pg_get_function_identity_arguments(p.oid) <> '_id uuid')
         OR (p.proname = 'relatorio_excluir'            AND pg_get_function_identity_arguments(p.oid) <> '_id uuid')
         OR (p.proname = 'relatorio_compartilhar'       AND pg_get_function_identity_arguments(p.oid) <> '_id uuid, _compartilhado boolean')
         OR (p.proname = '_relatorios_listar_core'      AND pg_get_function_identity_arguments(p.oid) <> '_tenant uuid, _user uuid')
         OR (p.proname = '_relatorio_salvar_core'       AND pg_get_function_identity_arguments(p.oid) <> '_tenant uuid, _user uuid, _id uuid, _nome text, _descricao text, _config jsonb, _compartilhado boolean')
         OR (p.proname = '_relatorio_abrir_core'        AND pg_get_function_identity_arguments(p.oid) <> '_tenant uuid, _user uuid, _id uuid')
         OR (p.proname = '_relatorio_excluir_core'      AND pg_get_function_identity_arguments(p.oid) <> '_tenant uuid, _user uuid, _id uuid')
         OR (p.proname = '_relatorio_compartilhar_core' AND pg_get_function_identity_arguments(p.oid) <> '_tenant uuid, _user uuid, _id uuid, _compartilhado boolean'))
  ) THEN
    RAISE EXCEPTION 'relatorios_sobrecarga: ja existe outra assinatura de uma funcao dos relatorios salvos' USING ERRCODE = 'P0001';
  END IF;
END
$dep$;

-- =====================================================================================================================
-- 1) TABELA (escrita so por RPC DEFINER; leitura direta so pela policy, que nao tem GRANT ao authenticated = reforco)
-- =====================================================================================================================
CREATE TABLE IF NOT EXISTS public.relatorios_salvos (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  nome          varchar(80) NOT NULL,
  descricao     text,
  config        jsonb NOT NULL,
  compartilhado boolean NOT NULL DEFAULT false,
  created_at    timestamptz DEFAULT now(),
  updated_at    timestamptz DEFAULT now(),
  aberto_em     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_relatorios_salvos_tenant_aberto ON public.relatorios_salvos (tenant_id, aberto_em);
CREATE INDEX IF NOT EXISTS idx_relatorios_salvos_tenant_user   ON public.relatorios_salvos (tenant_id, user_id);

CREATE OR REPLACE TRIGGER set_tenant_id_trg BEFORE INSERT ON public.relatorios_salvos FOR EACH ROW EXECUTE FUNCTION public.set_tenant_id();
REVOKE ALL ON public.relatorios_salvos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.relatorios_salvos TO service_role;
ALTER TABLE public.relatorios_salvos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_select ON public.relatorios_salvos;
CREATE POLICY tenant_select ON public.relatorios_salvos FOR SELECT TO authenticated
  USING (tenant_id = public.get_user_tenant_id() AND (user_id = auth.uid() OR compartilhado));

-- =====================================================================================================================
-- 2) relatorios_listar: EXPURGO oportunista (6 meses sem abrir, so a loja do usuario, teto 500) + listas meus / da_loja.
-- =====================================================================================================================
CREATE OR REPLACE FUNCTION public._relatorios_listar_core(_tenant uuid, _user uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v_apagados int := 0; v_meus jsonb; v_loja jsonb;
BEGIN
  IF _tenant IS NULL OR _tenant = '00000000-0000-0000-0000-000000000000'::uuid
     OR _tenant IS DISTINCT FROM public.get_user_tenant_id() OR _user IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'relatorio_loja_invalida' USING ERRCODE = '42501';
  END IF;

  -- Expurgo: SEMPRE com tenant_id = loja do usuario (nunca toca outra loja); ate 500 por chamada (o resto sai nas proximas).
  DELETE FROM public.relatorios_salvos
   WHERE id IN (SELECT r.id FROM public.relatorios_salvos r
                 WHERE r.tenant_id = _tenant AND r.aberto_em < now() - interval '6 months'
                 LIMIT 500);
  GET DIAGNOSTICS v_apagados = ROW_COUNT;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'nome', r.nome, 'descricao', r.descricao, 'config', r.config,
                                               'compartilhado', r.compartilhado, 'aberto_em', r.aberto_em)
                            ORDER BY r.aberto_em DESC, r.id), '[]'::jsonb)
    INTO v_meus
    FROM public.relatorios_salvos r WHERE r.tenant_id = _tenant AND r.user_id = _user;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'nome', r.nome, 'descricao', r.descricao, 'config', r.config,
                                               'compartilhado', r.compartilhado, 'aberto_em', r.aberto_em)
                            ORDER BY r.aberto_em DESC, r.id), '[]'::jsonb)
    INTO v_loja
    FROM public.relatorios_salvos r WHERE r.tenant_id = _tenant AND r.compartilhado AND r.user_id <> _user;

  RETURN jsonb_build_object('apagados', v_apagados, 'meus', v_meus, 'da_loja', v_loja);
END
$fn$;

CREATE OR REPLACE FUNCTION public.relatorios_listar() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'relatorio_nao_autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('dashboard');
  IF NOT public.user_can_view('dashboard_relatorios') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: dashboard_relatorios' USING ERRCODE = '42501';
  END IF;
  RETURN public._relatorios_listar_core(public.get_user_tenant_id(), auth.uid());
END
$fn$;

-- =====================================================================================================================
-- 3) relatorio_salvar: cria (_id nulo) ou atualiza (dono; admin da loja so em compartilhado). Chaves do _config contra o catalogo.
--    (A validacao FORTE - tipos/ranges/datas - e a do motor ao executar e a do zod no TS; aqui so a WHITELIST de chaves.)
-- =====================================================================================================================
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

CREATE OR REPLACE FUNCTION public.relatorio_salvar(_id uuid, _nome text, _descricao text, _config jsonb, _compartilhado boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'relatorio_nao_autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('dashboard');
  IF NOT public.user_can_view('dashboard_relatorios') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: dashboard_relatorios' USING ERRCODE = '42501';
  END IF;
  RETURN public._relatorio_salvar_core(public.get_user_tenant_id(), auth.uid(), _id, _nome, _descricao, _config, _compartilhado);
END
$fn$;

-- =====================================================================================================================
-- 4) relatorio_abrir: dono OU (compartilhado da mesma loja). Renova aberto_em (renova o prazo do expurgo).
--    Nao achou / privado de outro / outra loja: o MESMO P0002 (sem oraculo de existencia).
-- =====================================================================================================================
CREATE OR REPLACE FUNCTION public._relatorio_abrir_core(_tenant uuid, _user uuid, _id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v_r public.relatorios_salvos%ROWTYPE;
BEGIN
  IF _tenant IS NULL OR _tenant = '00000000-0000-0000-0000-000000000000'::uuid
     OR _tenant IS DISTINCT FROM public.get_user_tenant_id() OR _user IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'relatorio_loja_invalida' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_r FROM public.relatorios_salvos
   WHERE id = _id AND tenant_id = _tenant AND (user_id = _user OR compartilhado) FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'relatorio_nao_encontrado' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.relatorios_salvos SET aberto_em = now() WHERE id = _id;
  RETURN jsonb_build_object('id', v_r.id, 'nome', v_r.nome, 'descricao', v_r.descricao, 'config', v_r.config,
                            'compartilhado', v_r.compartilhado, 'dono', v_r.user_id = _user);
END
$fn$;

CREATE OR REPLACE FUNCTION public.relatorio_abrir(_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'relatorio_nao_autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('dashboard');
  IF NOT public.user_can_view('dashboard_relatorios') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: dashboard_relatorios' USING ERRCODE = '42501';
  END IF;
  RETURN public._relatorio_abrir_core(public.get_user_tenant_id(), auth.uid(), _id);
END
$fn$;

-- =====================================================================================================================
-- 5) relatorio_excluir: dono, ou admin da loja (so se compartilhado). Outra loja/inexistente = P0002; sem direito = 42501.
-- =====================================================================================================================
CREATE OR REPLACE FUNCTION public._relatorio_excluir_core(_tenant uuid, _user uuid, _id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v_r public.relatorios_salvos%ROWTYPE;
BEGIN
  IF _tenant IS NULL OR _tenant = '00000000-0000-0000-0000-000000000000'::uuid
     OR _tenant IS DISTINCT FROM public.get_user_tenant_id() OR _user IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'relatorio_loja_invalida' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_r FROM public.relatorios_salvos WHERE id = _id AND tenant_id = _tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'relatorio_nao_encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (v_r.user_id = _user OR (v_r.compartilhado AND (public.is_tenant_admin() OR public.is_super_admin()))) THEN
    RAISE EXCEPTION 'relatorio_sem_permissao' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.relatorios_salvos WHERE id = _id;
END
$fn$;

CREATE OR REPLACE FUNCTION public.relatorio_excluir(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'relatorio_nao_autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('dashboard');
  IF NOT public.user_can_view('dashboard_relatorios') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: dashboard_relatorios' USING ERRCODE = '42501';
  END IF;
  PERFORM public._relatorio_excluir_core(public.get_user_tenant_id(), auth.uid(), _id);
END
$fn$;

-- =====================================================================================================================
-- 6) relatorio_compartilhar: so o dono liga/desliga o compartilhamento com a loja.
-- =====================================================================================================================
CREATE OR REPLACE FUNCTION public._relatorio_compartilhar_core(_tenant uuid, _user uuid, _id uuid, _compartilhado boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v_dono uuid;
BEGIN
  IF _tenant IS NULL OR _tenant = '00000000-0000-0000-0000-000000000000'::uuid
     OR _tenant IS DISTINCT FROM public.get_user_tenant_id() OR _user IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'relatorio_loja_invalida' USING ERRCODE = '42501';
  END IF;
  IF _compartilhado IS NULL THEN
    RAISE EXCEPTION 'relatorio_config_invalida: compartilhado' USING ERRCODE = 'P0001';
  END IF;
  SELECT user_id INTO v_dono FROM public.relatorios_salvos WHERE id = _id AND tenant_id = _tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'relatorio_nao_encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF v_dono <> _user THEN
    RAISE EXCEPTION 'relatorio_sem_permissao' USING ERRCODE = '42501';
  END IF;
  UPDATE public.relatorios_salvos SET compartilhado = _compartilhado, updated_at = now() WHERE id = _id;
END
$fn$;

CREATE OR REPLACE FUNCTION public.relatorio_compartilhar(_id uuid, _compartilhado boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'relatorio_nao_autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('dashboard');
  IF NOT public.user_can_view('dashboard_relatorios') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: dashboard_relatorios' USING ERRCODE = '42501';
  END IF;
  PERFORM public._relatorio_compartilhar_core(public.get_user_tenant_id(), auth.uid(), _id, _compartilhado);
END
$fn$;

-- =====================================================================================================================
-- 7) ACL: os 5 _core fechados (so service_role); so os 5 wrappers sao do authenticated (anon nunca).
-- =====================================================================================================================
REVOKE EXECUTE ON FUNCTION public._relatorios_listar_core(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._relatorio_salvar_core(uuid, uuid, uuid, text, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._relatorio_abrir_core(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._relatorio_excluir_core(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._relatorio_compartilhar_core(uuid, uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public._relatorios_listar_core(uuid, uuid) TO service_role;
GRANT  EXECUTE ON FUNCTION public._relatorio_salvar_core(uuid, uuid, uuid, text, text, jsonb, boolean) TO service_role;
GRANT  EXECUTE ON FUNCTION public._relatorio_abrir_core(uuid, uuid, uuid) TO service_role;
GRANT  EXECUTE ON FUNCTION public._relatorio_excluir_core(uuid, uuid, uuid) TO service_role;
GRANT  EXECUTE ON FUNCTION public._relatorio_compartilhar_core(uuid, uuid, uuid, boolean) TO service_role;
REVOKE EXECUTE ON FUNCTION public.relatorios_listar() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.relatorio_salvar(uuid, text, text, jsonb, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.relatorio_abrir(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.relatorio_excluir(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.relatorio_compartilhar(uuid, boolean) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.relatorios_listar() TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.relatorio_salvar(uuid, text, text, jsonb, boolean) TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.relatorio_abrir(uuid) TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.relatorio_excluir(uuid) TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.relatorio_compartilhar(uuid, boolean) TO authenticated, service_role;

-- =====================================================================================================================
-- 8) BACKFILL de permissao (molde 20261210100000_subcategoria_tecido): quem ja VE alguma aba do Dashboard (dashboard_*)
--    ganha dashboard_relatorios (ver). Idempotente: ON CONFLICT DO NOTHING (nao sobrescreve excecao ja existente).
-- =====================================================================================================================
INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar)
SELECT DISTINCT up.user_id, up.tenant_id, 'dashboard_relatorios', true, false
FROM public.user_permissions up
WHERE up.pagina LIKE 'dashboard\_%' AND up.pagina <> 'dashboard_relatorios' AND up.pode_ver = true
ON CONFLICT (user_id, pagina) DO NOTHING;

INSERT INTO public.papel_permissoes (papel_id, tenant_id, pagina, pode_ver, pode_editar)
SELECT DISTINCT pp.papel_id, pp.tenant_id, 'dashboard_relatorios', true, false
FROM public.papel_permissoes pp
WHERE pp.pagina LIKE 'dashboard\_%' AND pp.pagina <> 'dashboard_relatorios' AND pp.pode_ver = true
ON CONFLICT (papel_id, pagina) DO NOTHING;

-- =====================================================================================================================
-- 9) Pos-condicao (ACL das funcoes + da tabela).
-- =====================================================================================================================
DO $pos$
DECLARE v_sig text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'public._relatorios_listar_core(uuid,uuid)', 'public._relatorio_salvar_core(uuid,uuid,uuid,text,text,jsonb,boolean)',
    'public._relatorio_abrir_core(uuid,uuid,uuid)', 'public._relatorio_excluir_core(uuid,uuid,uuid)',
    'public._relatorio_compartilhar_core(uuid,uuid,uuid,boolean)'
  ] LOOP
    IF has_function_privilege('anon', v_sig, 'EXECUTE') OR has_function_privilege('authenticated', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'relatorios_acl: % ainda executavel por anon/authenticated', v_sig USING ERRCODE = 'P0001';
    END IF;
    IF NOT has_function_privilege('service_role', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'relatorios_acl: service_role sem EXECUTE em %', v_sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOREACH v_sig IN ARRAY ARRAY[
    'public.relatorios_listar()', 'public.relatorio_salvar(uuid,text,text,jsonb,boolean)', 'public.relatorio_abrir(uuid)',
    'public.relatorio_excluir(uuid)', 'public.relatorio_compartilhar(uuid,boolean)'
  ] LOOP
    IF has_function_privilege('anon', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'relatorios_acl: % executavel por anon', v_sig USING ERRCODE = 'P0001';
    END IF;
    IF NOT has_function_privilege('authenticated', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'relatorios_acl: % sem EXECUTE para authenticated', v_sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF has_table_privilege('anon', 'public.relatorios_salvos', 'SELECT,INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.relatorios_salvos', 'SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'relatorios_acl: relatorios_salvos com privilegio direto para anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.relatorios_salvos'::regclass) THEN
    RAISE EXCEPTION 'relatorios_acl: RLS desligada em relatorios_salvos' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
