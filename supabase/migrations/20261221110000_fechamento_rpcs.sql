-- Fechamento de custo e de preco (melhorias do Planejamento, 03/dez/2026; spec docs/superpowers/specs/2026-12-03-fechamento-custo-preco-design.md, "Escrita - RPCs").
-- Task 2 (banco): as 4 RPCs de ESCRITA do fechamento (wrapper SECURITY DEFINER + _core SECURITY DEFINER, EXECUTE do _core revogado dos 3):
--   fechar_custo(_modelo_id)            / reabrir_custo(_modelo_id)
--   fechar_preco(_modelo_id, _canal)    / reabrir_preco(_modelo_id, _canal)      _canal IN ('varejo','atacado')
-- Depende da Task 1 (20261221100000: 6 colunas *_fechado_{em,por_nome} + CHECKs de par + permissoes criacao_planejamento:fechar_custo / :fechar_preco).
--
-- REGRAS
--   * Portao comum (wrapper, nesta ordem, sem oraculo: a permissao vem ANTES de olhar o card): login (42501 'Nao autenticado') -> modulo Criacao
--     (42501 'modulo_desligado: criacao') -> pagina Planejamento (42501 sem_permissao_pagina: ...) -> permissao da chave (abaixo) -> _core.
--     O _core acha o card POR id E pela loja do chamador (get_user_tenant_id) com FOR UPDATE; card inexistente ou de outra loja = P0002
--     'nao_encontrado: modelo' (o mesmo para os dois).
--   * fechar_custo / reabrir_custo exigem EDITAR criacao_planejamento:fechar_custo; fechar_preco / reabrir_preco exigem EDITAR
--     criacao_planejamento:fechar_preco. Quem confere e o helper de preco (_pode_editar_preco): super admin PASSA; tenant_admin/admin NAO furam
--     (so a permissao explicita). Sem ela = 42501 'fechar_sem_permissao: custo|preco' (ASCII; a tela traduz em erro-mensagem.ts na Task 4).
--   * "Fechado" = *_fechado_em IS NOT NULL. As RPCs gravam SEMPRE o par junto (em = now(), por_nome = users.nome de auth.uid()) - o CHECK de par
--     da Task 1 exige. Reabrir grava o par todo NULL.
--   * fechar_custo RECUSA com o card na fila de recalculo de custo (custo_recalculo_fila): P0001 'custo_pendente' - fecha o numero do servidor, nao um
--     velho. Checado DEPOIS do FOR UPDATE e so no ramo que vai fechar (card ja fechado segue no-op); fechar_preco/reabrir nao olham a fila.
--   * fechar_custo e fechar_preco sao IDEMPOTENTES: ja fechado = no-op (nao troca quando/quem, nao faz UPDATE, logo o rev do card nao sobe).
--     reabrir_* ja aberto = no-op idem.
--   * reabrir_custo reabre TAMBEM os 2 precos (varejo e atacado), no MESMO UPDATE (atomico): nunca preco fechado sobre custo aberto.
--   * fechar_preco RECUSA se o custo esta aberto: P0001 'custo_nao_fechado'. Canal fora de {varejo, atacado} (inclusive NULL, maiuscula, espaco):
--     P0001 'canal_invalido' - validado ANTES de olhar o card (fechar e reabrir).
--   * O UPDATE de modelos roda como DEFINER (dono postgres): o gatilho de pagina (trg_aaa_seg_pagina, so morde o papel do cliente) NAO barra - quem
--     confere a pagina e o proprio wrapper (acima); nenhuma GUC de bypass e ligada. O UPDATE passa pelos demais gatilhos de modelos (rev sobe 1x ao
--     gravar de verdade; auditoria por campo; trava da Integracao so olha campos marcados e nao conhece estas colunas).
--   * NAO ha trava de edicao aqui (e a Task seguinte: gatilhos que recusam escrita na composicao/preco com o fechamento ligado).
--   * Retorno: jsonb com os 3 pares do card depois da chamada ({custo,preco_varejo,preco_atacado} -> {em, por_nome}), para a tela atualizar sem reler.
-- ============================== TRAVA / HORARIO ==============================
-- So catalogo (CREATE FUNCTION + GRANT/REVOKE): nada em auth/storage/realtime; sem policy/gatilho/tabela/coluna. lock_timeout 1500ms por
-- precaucao. Idempotente (CREATE OR REPLACE). Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Volta: supabase/rollback/20261221110000_fechamento_rpcs_down.sql (DROP das 4 wrappers + 4 cores; ANTES do _down da 20261221100000, que dropa as colunas).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'modelos'
         AND column_name IN ('custo_fechado_em', 'custo_fechado_por_nome', 'preco_varejo_fechado_em', 'preco_varejo_fechado_por_nome',
                             'preco_atacado_fechado_em', 'preco_atacado_fechado_por_nome')) <> 6 THEN
    RAISE EXCEPTION 'fechamento_rpcs_dep: colunas *_fechado_* ausentes em modelos (aplicar a 20261221100000 antes)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._pode_editar_preco(text)') IS NULL OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regclass('public.custo_recalculo_fila') IS NULL
     OR to_regprocedure('public.tenant_module_enabled(text)') IS NULL OR to_regprocedure('public.get_user_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'fechamento_rpcs_dep: _pode_editar_preco/_seg_exige_pagina/tenant_module_enabled/get_user_tenant_id ausentes' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ---------------------------------------------------------------- fechar_custo
CREATE OR REPLACE FUNCTION public._fechar_custo_core(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
  v_nome text;
BEGIN
  SELECT id, custo_fechado_em INTO m FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  IF m.custo_fechado_em IS NULL THEN
    -- fechar o numero do SERVIDOR: card com recalculo de custo pendente na fila = custo desatualizado (so apos o FOR UPDATE: sem corrida)
    IF EXISTS (SELECT 1 FROM public.custo_recalculo_fila WHERE modelo_id = _modelo_id) THEN
      RAISE EXCEPTION 'custo_pendente' USING ERRCODE = 'P0001';
    END IF;
    SELECT nome INTO v_nome FROM public.users WHERE id = auth.uid();
    UPDATE public.modelos SET custo_fechado_em = now(), custo_fechado_por_nome = coalesce(nullif(btrim(v_nome), ''), 'Sem nome') WHERE id = m.id;
  END IF;
  RETURN (SELECT jsonb_build_object(
            'custo', jsonb_build_object('em', custo_fechado_em, 'por_nome', custo_fechado_por_nome),
            'preco_varejo', jsonb_build_object('em', preco_varejo_fechado_em, 'por_nome', preco_varejo_fechado_por_nome),
            'preco_atacado', jsonb_build_object('em', preco_atacado_fechado_em, 'por_nome', preco_atacado_fechado_por_nome))
            FROM public.modelos WHERE id = m.id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.fechar_custo(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'modulo_desligado: criacao' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  IF NOT public._pode_editar_preco('criacao_planejamento:fechar_custo') THEN
    RAISE EXCEPTION 'fechar_sem_permissao: custo' USING ERRCODE = '42501';
  END IF;
  RETURN public._fechar_custo_core(_modelo_id);
END;
$function$;

-- ---------------------------------------------------------------- reabrir_custo (reabre TAMBEM os 2 precos, no mesmo UPDATE)
CREATE OR REPLACE FUNCTION public._reabrir_custo_core(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
BEGIN
  SELECT id, custo_fechado_em, preco_varejo_fechado_em, preco_atacado_fechado_em INTO m
    FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  IF m.custo_fechado_em IS NOT NULL OR m.preco_varejo_fechado_em IS NOT NULL OR m.preco_atacado_fechado_em IS NOT NULL THEN
    UPDATE public.modelos SET
        custo_fechado_em = NULL, custo_fechado_por_nome = NULL,
        preco_varejo_fechado_em = NULL, preco_varejo_fechado_por_nome = NULL,
        preco_atacado_fechado_em = NULL, preco_atacado_fechado_por_nome = NULL
      WHERE id = m.id;
  END IF;
  RETURN (SELECT jsonb_build_object(
            'custo', jsonb_build_object('em', custo_fechado_em, 'por_nome', custo_fechado_por_nome),
            'preco_varejo', jsonb_build_object('em', preco_varejo_fechado_em, 'por_nome', preco_varejo_fechado_por_nome),
            'preco_atacado', jsonb_build_object('em', preco_atacado_fechado_em, 'por_nome', preco_atacado_fechado_por_nome))
            FROM public.modelos WHERE id = m.id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.reabrir_custo(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'modulo_desligado: criacao' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  IF NOT public._pode_editar_preco('criacao_planejamento:fechar_custo') THEN
    RAISE EXCEPTION 'fechar_sem_permissao: custo' USING ERRCODE = '42501';
  END IF;
  RETURN public._reabrir_custo_core(_modelo_id);
END;
$function$;

-- ---------------------------------------------------------------- fechar_preco (recusa com o custo aberto)
CREATE OR REPLACE FUNCTION public._fechar_preco_core(_modelo_id uuid, _canal text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
  v_nome text;
BEGIN
  IF _canal IS NULL OR _canal NOT IN ('varejo', 'atacado') THEN
    RAISE EXCEPTION 'canal_invalido' USING ERRCODE = 'P0001';
  END IF;
  SELECT id, custo_fechado_em, preco_varejo_fechado_em, preco_atacado_fechado_em INTO m
    FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  IF m.custo_fechado_em IS NULL THEN
    RAISE EXCEPTION 'custo_nao_fechado' USING ERRCODE = 'P0001';
  END IF;
  IF _canal = 'varejo' AND m.preco_varejo_fechado_em IS NULL THEN
    SELECT nome INTO v_nome FROM public.users WHERE id = auth.uid();
    UPDATE public.modelos SET preco_varejo_fechado_em = now(), preco_varejo_fechado_por_nome = coalesce(nullif(btrim(v_nome), ''), 'Sem nome') WHERE id = m.id;
  ELSIF _canal = 'atacado' AND m.preco_atacado_fechado_em IS NULL THEN
    SELECT nome INTO v_nome FROM public.users WHERE id = auth.uid();
    UPDATE public.modelos SET preco_atacado_fechado_em = now(), preco_atacado_fechado_por_nome = coalesce(nullif(btrim(v_nome), ''), 'Sem nome') WHERE id = m.id;
  END IF;
  RETURN (SELECT jsonb_build_object(
            'custo', jsonb_build_object('em', custo_fechado_em, 'por_nome', custo_fechado_por_nome),
            'preco_varejo', jsonb_build_object('em', preco_varejo_fechado_em, 'por_nome', preco_varejo_fechado_por_nome),
            'preco_atacado', jsonb_build_object('em', preco_atacado_fechado_em, 'por_nome', preco_atacado_fechado_por_nome))
            FROM public.modelos WHERE id = m.id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.fechar_preco(_modelo_id uuid, _canal text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'modulo_desligado: criacao' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  IF NOT public._pode_editar_preco('criacao_planejamento:fechar_preco') THEN
    RAISE EXCEPTION 'fechar_sem_permissao: preco' USING ERRCODE = '42501';
  END IF;
  RETURN public._fechar_preco_core(_modelo_id, _canal);
END;
$function$;

-- ---------------------------------------------------------------- reabrir_preco (so o par do canal)
CREATE OR REPLACE FUNCTION public._reabrir_preco_core(_modelo_id uuid, _canal text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
BEGIN
  IF _canal IS NULL OR _canal NOT IN ('varejo', 'atacado') THEN
    RAISE EXCEPTION 'canal_invalido' USING ERRCODE = 'P0001';
  END IF;
  SELECT id, preco_varejo_fechado_em, preco_atacado_fechado_em INTO m
    FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  IF _canal = 'varejo' AND m.preco_varejo_fechado_em IS NOT NULL THEN
    UPDATE public.modelos SET preco_varejo_fechado_em = NULL, preco_varejo_fechado_por_nome = NULL WHERE id = m.id;
  ELSIF _canal = 'atacado' AND m.preco_atacado_fechado_em IS NOT NULL THEN
    UPDATE public.modelos SET preco_atacado_fechado_em = NULL, preco_atacado_fechado_por_nome = NULL WHERE id = m.id;
  END IF;
  RETURN (SELECT jsonb_build_object(
            'custo', jsonb_build_object('em', custo_fechado_em, 'por_nome', custo_fechado_por_nome),
            'preco_varejo', jsonb_build_object('em', preco_varejo_fechado_em, 'por_nome', preco_varejo_fechado_por_nome),
            'preco_atacado', jsonb_build_object('em', preco_atacado_fechado_em, 'por_nome', preco_atacado_fechado_por_nome))
            FROM public.modelos WHERE id = m.id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.reabrir_preco(_modelo_id uuid, _canal text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'modulo_desligado: criacao' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  IF NOT public._pode_editar_preco('criacao_planejamento:fechar_preco') THEN
    RAISE EXCEPTION 'fechar_sem_permissao: preco' USING ERRCODE = '42501';
  END IF;
  RETURN public._reabrir_preco_core(_modelo_id, _canal);
END;
$function$;

-- ---------------------------------------------------------------- grants (invariante 9: revogar dos TRES nos _core)
REVOKE EXECUTE ON FUNCTION public._fechar_custo_core(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._reabrir_custo_core(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._fechar_preco_core(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._reabrir_preco_core(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fechar_custo(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reabrir_custo(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.fechar_preco(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reabrir_preco(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fechar_custo(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reabrir_custo(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fechar_preco(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reabrir_preco(uuid, text) TO authenticated, service_role;

-- Pos-condicao: 8 funcoes DEFINER com search_path=public; _core sem EXECUTE para PUBLIC/anon/authenticated; wrapper sem PUBLIC/anon e com authenticated.
DO $pos$
DECLARE
  r record;
  v_oid oid;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.fechar_custo(uuid)', false), ('public.reabrir_custo(uuid)', false),
      ('public.fechar_preco(uuid,text)', false), ('public.reabrir_preco(uuid,text)', false),
      ('public._fechar_custo_core(uuid)', true), ('public._reabrir_custo_core(uuid)', true),
      ('public._fechar_preco_core(uuid,text)', true), ('public._reabrir_preco_core(uuid,text)', true)
    ) AS x(f, eh_core) LOOP
    v_oid := to_regprocedure(r.f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'fechamento_rpcs_pos: funcao % ausente', r.f USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'fechamento_rpcs_pos: % sem SECURITY DEFINER/search_path=public', r.f USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', v_oid, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = v_oid AND x.grantee = 0) THEN
      RAISE EXCEPTION 'fechamento_rpcs_pos: % executavel por anon/PUBLIC', r.f USING ERRCODE = 'P0001';
    END IF;
    IF r.eh_core AND has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'fechamento_rpcs_pos: _core % executavel por authenticated', r.f USING ERRCODE = 'P0001';
    END IF;
    IF NOT r.eh_core AND NOT has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'fechamento_rpcs_pos: wrapper % sem EXECUTE para authenticated', r.f USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
