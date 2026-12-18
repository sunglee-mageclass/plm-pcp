-- Lacrado (Task 3): a permissao "Fechar/reabrir lacrado" (chave criacao_planejamento:fechar_lacrado) entra na DELEGACAO ("nao da o que nao tem"):
-- so quem tem EDITAR a chave (ou super admin) concede/retira ver/editar dela, pelas telas de permissao (set_user_permissions, salvar_papel,
-- definir_papel_usuario -> _exige_delegacao_preco: 42501 'preco_sem_delegacao: criacao_planejamento:fechar_lacrado'), e a escrita DIRETA da chave
-- por authenticated/anon em user_permissions/papel_permissoes e recusada pelo gatilho fn_preco_perm_so_rpc (42501). Admin da loja NAO fura (igual
-- fechar_custo/fechar_preco); super admin fura. SO CATALOGO (2 CREATE OR REPLACE por troca EXATA de texto; sem trava de tabela, qualquer hora).
-- ORDEM: esta migration entra ANTES da 20261231470000 (a que cria fechar_lacrado/reabrir_lacrado): a 470000 RECUSA aplicar enquanto estas 2 funcoes nao
-- conhecem a chave (senao, na janela entre as duas, quem nao tem a chave poderia concede-la). Volta LIFO ao contrario: o _down desta RECUSA enquanto
-- fechar_lacrado/reabrir_lacrado existirem (rode o _down da 470000 antes).
--   * _exige_delegacao_preco(jsonb,jsonb): a lista ARRAY[...] da 5a chave no fim. md5 ANTES fd8ea531be3a4a7d18ac8323885f3c66 -> DEPOIS 412e90613670839906a5f2b71092f892.
--   * fn_preco_perm_so_rpc(): idem + o comentario "nas 4 chaves" vira "nas 5 chaves". md5 ANTES 9ed7aa996496d92b3d6d7b92965bc1c1 -> DEPOIS 55fbb0240ee86c3d0f765a3a07826ba2.
-- SEM BACKFILL (decisao do desenho): ninguem recebe a chave sozinho no deploy; o super admin (ou quem ele delegar) concede pelo editor de
-- permissoes. Quem nao a tem continua vendo o botao desabilitado. E a ida RECUSA se ja existir linha com a chave em user_permissions/papel_permissoes
-- (alguem a concedeu antes de a delegacao existir: P0001 'lacrado469_dep: ...', NADA muda) - so quando ha algo a trocar (reaplicar com tudo no
-- DEPOIS e no-op e nao olha as linhas).
-- Guarda de texto: cada funcao tem de estar no ANTES ou no DEPOIS desta migration (idempotente); texto desconhecido = P0001 'lacrado469_dep: ...'
-- e NADA muda. Reaplicar a 20261221100000 (fechamento_colunas_permissoes) ou a 20261221160000 com esta viva: a guarda delas RECUSA (pino do md5) -
-- rode o _down desta antes (LIFO). Volta: supabase/rollback/20261231469000_lacrado_permissao_down.sql (devolve os 2 textos; linhas com a chave
-- ficam inertes). Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v_e text;
  v_p text;
  v_n bigint;
BEGIN
  IF to_regprocedure('public._exige_delegacao_preco(jsonb,jsonb)') IS NULL OR to_regprocedure('public.fn_preco_perm_so_rpc()') IS NULL
     OR to_regprocedure('public._pode_editar_preco(text)') IS NULL THEN
    RAISE EXCEPTION 'lacrado469_dep: _exige_delegacao_preco/fn_preco_perm_so_rpc/_pode_editar_preco ausentes - aplique a 20261221100000 e a 20261221160000 antes' USING ERRCODE = 'P0001';
  END IF;
  v_e := md5(pg_get_functiondef('public._exige_delegacao_preco(jsonb,jsonb)'::regprocedure));
  v_p := md5(pg_get_functiondef('public.fn_preco_perm_so_rpc()'::regprocedure));
  IF v_e NOT IN ('fd8ea531be3a4a7d18ac8323885f3c66', '412e90613670839906a5f2b71092f892') THEN
    RAISE EXCEPTION 'lacrado469_dep: public._exige_delegacao_preco com texto desconhecido (md5 %) - nada foi mudado', v_e USING ERRCODE = 'P0001';
  END IF;
  IF v_p NOT IN ('9ed7aa996496d92b3d6d7b92965bc1c1', '55fbb0240ee86c3d0f765a3a07826ba2') THEN
    RAISE EXCEPTION 'lacrado469_dep: public.fn_preco_perm_so_rpc com texto desconhecido (md5 %) - nada foi mudado', v_p USING ERRCODE = 'P0001';
  END IF;
  IF v_e = 'fd8ea531be3a4a7d18ac8323885f3c66' OR v_p = '9ed7aa996496d92b3d6d7b92965bc1c1' THEN
    SELECT (SELECT count(*) FROM public.user_permissions WHERE pagina = 'criacao_planejamento:fechar_lacrado')
         + (SELECT count(*) FROM public.papel_permissoes WHERE pagina = 'criacao_planejamento:fechar_lacrado') INTO v_n;
    IF v_n > 0 THEN
      RAISE EXCEPTION 'lacrado469_dep: ja ha % linha(s) com a chave criacao_planejamento:fechar_lacrado em user_permissions/papel_permissoes - alguem a concedeu antes de a delegacao existir; confira quem e apague ou ratifique a mao antes de aplicar (nada foi mudado)', v_n USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._exige_delegacao_preco(_atual jsonb, _novo jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k text;
  v_ver_atual boolean; v_edt_atual boolean; v_ver_novo boolean; v_edt_novo boolean;
BEGIN
  IF public.is_super_admin() THEN RETURN; END IF;
  FOREACH k IN ARRAY ARRAY['criacao_planejamento:preco_venda', 'criacao_planejamento:preco_atacado', 'criacao_planejamento:fechar_custo', 'criacao_planejamento:fechar_preco', 'criacao_planejamento:fechar_lacrado'] LOOP
    SELECT coalesce(bool_or(coalesce((a->>'pode_ver')::boolean, false)), false),
           coalesce(bool_or(coalesce((a->>'pode_editar')::boolean, false)), false)
      INTO v_ver_atual, v_edt_atual
      FROM jsonb_array_elements(coalesce(_atual, '[]'::jsonb)) a WHERE a->>'pagina' = k;
    SELECT coalesce(bool_or(coalesce((a->>'pode_ver')::boolean, false)), false),
           coalesce(bool_or(coalesce((a->>'pode_editar')::boolean, false)), false)
      INTO v_ver_novo, v_edt_novo
      FROM jsonb_array_elements(coalesce(_novo, '[]'::jsonb)) a WHERE a->>'pagina' = k;
    IF (v_ver_novo IS DISTINCT FROM v_ver_atual OR v_edt_novo IS DISTINCT FROM v_edt_atual)
       AND NOT public._pode_editar_preco(k) THEN
      RAISE EXCEPTION 'preco_sem_delegacao: %', k USING ERRCODE = '42501';
    END IF;
  END LOOP;
END
$function$;

CREATE OR REPLACE FUNCTION public.fn_preco_perm_so_rpc()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_chaves text[] := ARRAY['criacao_planejamento:preco_venda', 'criacao_planejamento:preco_atacado', 'criacao_planejamento:fechar_custo', 'criacao_planejamento:fechar_preco', 'criacao_planejamento:fechar_lacrado'];
BEGIN
  -- Escrita DIRETA pela API (PostgREST: role authenticated/anon) nas 5 chaves de preco/fechamento/lacrado so passa pelas telas de permissao
  -- (RPCs DEFINER set_user_permissions/salvar_papel, que checam a delegacao). Passam: RPC DEFINER e CASCADE de FK (current_user =
  -- postgres), service_role, migration. super admin passa. OLD e NEW: o UPDATE que RENOMEIA a pagina tambem conta.
  IF current_user IN ('authenticated', 'anon')
     AND NOT public.is_super_admin()
     AND ((TG_OP IN ('INSERT', 'UPDATE') AND NEW.pagina = ANY (v_chaves))
          OR (TG_OP IN ('UPDATE', 'DELETE') AND OLD.pagina = ANY (v_chaves))) THEN
    RAISE EXCEPTION 'preco_sem_delegacao: so pelas telas de permissao' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce(NEW, OLD);
END;
$function$;

-- grants: o CREATE OR REPLACE preserva a ACL; reafirma (invariante 9: revogar dos TRES)
REVOKE EXECUTE ON FUNCTION public._exige_delegacao_preco(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_preco_perm_so_rpc() FROM PUBLIC, anon, authenticated;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._exige_delegacao_preco(jsonb,jsonb)', '_exige_delegacao_preco', '412e90613670839906a5f2b71092f892'),
      ('public.fn_preco_perm_so_rpc()', 'fn_preco_perm_so_rpc', '55fbb0240ee86c3d0f765a3a07826ba2')
    ) AS x(sig, nome, depois) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) <> r.depois THEN
      RAISE EXCEPTION 'lacrado469_pos: % fora do texto desta frente', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = r.nome) <> 1 THEN
      RAISE EXCEPTION 'lacrado469_pos: % tem mais de 1 assinatura', r.nome USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0) THEN
      RAISE EXCEPTION 'lacrado469_pos: % executavel por PUBLIC/anon/authenticated', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
