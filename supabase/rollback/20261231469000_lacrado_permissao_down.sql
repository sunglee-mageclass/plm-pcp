-- Volta da 20261231469000_lacrado_permissao: devolve os 2 textos de ANTES (4 chaves) por CREATE OR REPLACE (so catalogo, qualquer hora).
-- _exige_delegacao_preco -> md5 fd8ea531be3a4a7d18ac8323885f3c66; fn_preco_perm_so_rpc -> md5 9ed7aa996496d92b3d6d7b92965bc1c1. Linhas de user_permissions/papel_permissoes que ja
-- tenham a chave criacao_planejamento:fechar_lacrado FICAM, inertes (sem a delegacao e sem a trava de escrita direta nelas - de volta ao comportamento
-- de antes da frente, em que a chave nao existia). RECUSA enquanto fechar_lacrado/reabrir_lacrado existirem (P0001 'lacrado469_down: rode o
-- 20261231470000_lacrado_colunas_rpcs_down antes'): sem esta delegacao, quem nao tem a chave poderia concede-la com as RPCs vivas. Guarda de texto: cada
-- funcao tem de estar no DEPOIS da 469000 ou ja no ANTES (idempotente: 2a vez = no-op); texto desconhecido = P0001 'lacrado469_down: ...' e NADA muda.
-- Ordem LIFO: SITE -> 510000_down -> 500000_down -> 480000_down -> 470000_down -> ESTE. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('fechar_lacrado', 'reabrir_lacrado')) THEN
    RAISE EXCEPTION 'lacrado469_down: rode o 20261231470000_lacrado_colunas_rpcs_down antes - fechar_lacrado/reabrir_lacrado ainda existem e dependem desta delegacao' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._exige_delegacao_preco(jsonb,jsonb)') IS NULL OR to_regprocedure('public.fn_preco_perm_so_rpc()') IS NULL THEN
    RAISE EXCEPTION 'lacrado469_down: _exige_delegacao_preco/fn_preco_perm_so_rpc ausentes' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef('public._exige_delegacao_preco(jsonb,jsonb)'::regprocedure));
  IF v NOT IN ('fd8ea531be3a4a7d18ac8323885f3c66', '412e90613670839906a5f2b71092f892') THEN
    RAISE EXCEPTION 'lacrado469_down: public._exige_delegacao_preco com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef('public.fn_preco_perm_so_rpc()'::regprocedure));
  IF v NOT IN ('9ed7aa996496d92b3d6d7b92965bc1c1', '55fbb0240ee86c3d0f765a3a07826ba2') THEN
    RAISE EXCEPTION 'lacrado469_down: public.fn_preco_perm_so_rpc com texto desconhecido (md5 %) - nada foi mudado', v USING ERRCODE = 'P0001';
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
  FOREACH k IN ARRAY ARRAY['criacao_planejamento:preco_venda', 'criacao_planejamento:preco_atacado', 'criacao_planejamento:fechar_custo', 'criacao_planejamento:fechar_preco'] LOOP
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
  v_chaves text[] := ARRAY['criacao_planejamento:preco_venda', 'criacao_planejamento:preco_atacado', 'criacao_planejamento:fechar_custo', 'criacao_planejamento:fechar_preco'];
BEGIN
  -- Escrita DIRETA pela API (PostgREST: role authenticated/anon) nas 4 chaves de preco/fechamento so passa pelas telas de permissao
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

REVOKE EXECUTE ON FUNCTION public._exige_delegacao_preco(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_preco_perm_so_rpc() FROM PUBLIC, anon, authenticated;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef('public._exige_delegacao_preco(jsonb,jsonb)'::regprocedure)) <> 'fd8ea531be3a4a7d18ac8323885f3c66'
     OR md5(pg_get_functiondef('public.fn_preco_perm_so_rpc()'::regprocedure)) <> '9ed7aa996496d92b3d6d7b92965bc1c1' THEN
    RAISE EXCEPTION 'lacrado469_down_pos: as funcoes nao voltaram ao texto de antes' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
