-- Inverso de supabase/migrations/20261224130000_direcionamento_cond_eh_repeticao.sql (Reforma do Direcionamento - campo "e repeticao?").
-- Devolve o texto de ANTES de _dir_conds_motivo (md5 8aef75f4bf98b012fcd594944deed7d0): o catalogo de campos volta a 9 (a Config da Loja RECUSA condicoes `eh_repeticao`).
-- Regras que ja usam `eh_repeticao` ficam nas colunas (a lib TS as le); um novo SALVAR da lista inteira com uma delas e RECUSADO ate removerem a condicao.
-- Guarda: so roda sobre o DEPOIS da ida (714bca191fe618a27fad33f3654650a7) ou sobre o proprio ANTES (idempotente); _dir_regras_motivo e salvar_config_loja tem de estar nos md5 de sempre.
-- Trava: SO catalogo (nenhuma trava de tabela).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._dir_conds_motivo(jsonb)')));
  IF v IS NULL OR v NOT IN ('714bca191fe618a27fad33f3654650a7', '8aef75f4bf98b012fcd594944deed7d0') THEN
    RAISE EXCEPTION 'direcionamento_cond_eh_repeticao_down: _dir_conds_motivo com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._dir_regras_motivo(jsonb,uuid)')));
  IF v IS NULL OR v <> '9b72bd4801e9c178c7cc43ed0c81854a' THEN
    RAISE EXCEPTION 'direcionamento_cond_eh_repeticao_down: _dir_regras_motivo com texto inesperado (md5 %) - outra frente mexeu', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS NULL OR v <> 'b8a42330d722be4bee5601be04b6507b' THEN
    RAISE EXCEPTION 'direcionamento_cond_eh_repeticao_down: salvar_config_loja com texto inesperado (md5 %) - outra frente mexeu', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._dir_conds_motivo(_conds jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  c_campos constant text[] := ARRAY['total', 'sobra', 'peca_tamanho', 'num_cores', 'categoria', 'linha', 'colecao', 'tipo_produto', 'faixa_preco'];
  c_ops constant text[] := ARRAY['>', '>=', '<', '<=', '=', 'entre'];
  v_c jsonb;
  v_j integer;
BEGIN
  IF jsonb_typeof(_conds) IS DISTINCT FROM 'array' THEN
    RETURN '"condicoes" precisa ser uma lista.';
  END IF;
  FOR v_c, v_j IN
    SELECT a.value, a.ord::integer FROM jsonb_array_elements(_conds) WITH ORDINALITY AS a(value, ord) ORDER BY a.ord
  LOOP
    IF jsonb_typeof(v_c) IS DISTINCT FROM 'object' THEN
      RETURN format('condição %s: formato inválido.', v_j);
    END IF;
    IF jsonb_typeof(v_c -> 'campo') IS DISTINCT FROM 'string' OR NOT ((v_c ->> 'campo') = ANY (c_campos)) THEN
      RETURN format('condição %s: campo "%s" fora do catálogo.', v_j, coalesce(left(v_c ->> 'campo', 40), 'vazio'));
    END IF;
    IF jsonb_typeof(v_c -> 'op') IS DISTINCT FROM 'string' OR NOT ((v_c ->> 'op') = ANY (c_ops)) THEN
      RETURN format('condição %s: operador "%s" fora do catálogo.', v_j, coalesce(left(v_c ->> 'op', 40), 'vazio'));
    END IF;
    IF v_c ? 'conect' AND jsonb_typeof(v_c -> 'conect') <> 'null'
       AND (jsonb_typeof(v_c -> 'conect') <> 'string' OR NOT ((v_c ->> 'conect') = ANY (ARRAY['E', 'OU']))) THEN
      RETURN format('condição %s: conector "%s" fora do catálogo (use E ou OU).', v_j, left(v_c ->> 'conect', 40));
    END IF;
  END LOOP;
  RETURN NULL;
END
$function$;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._dir_conds_motivo(jsonb)'))) IS DISTINCT FROM '8aef75f4bf98b012fcd594944deed7d0' THEN
    RAISE EXCEPTION 'direcionamento_cond_eh_repeticao_down: pos-condicao falhou em _dir_conds_motivo (esperado 8aef75f4bf98b012fcd594944deed7d0)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._dir_conds_motivo(jsonb)')
                  AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}'
                  AND NOT p.prosecdef AND p.provolatile = 'i' AND coalesce(array_to_string(p.proconfig, '|'), '') = 'search_path=public')
     OR has_function_privilege('anon', 'public._dir_conds_motivo(jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._dir_conds_motivo(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'direcionamento_cond_eh_repeticao_down: pos-condicao falhou na ACL/volatilidade/search_path' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
