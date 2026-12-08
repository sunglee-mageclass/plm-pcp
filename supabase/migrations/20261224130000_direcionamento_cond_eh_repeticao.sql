-- Reforma do Direcionamento - campo NOVO de condicao: "e repeticao?" (eh_repeticao). Catalogo de campos 9 -> 10.
-- GERADO por troca de texto EXATA sobre o pg_get_functiondef VIVO de public._dir_conds_motivo(jsonb) (2 ancoras, 1x cada); nunca editar a mao.
-- Decisao do dono (08/dez): "isso pode gerar novas regras especificas para repeticao" - as CONDICOES de regra ganham `eh_repeticao` (sim/nao).
-- Fonte do dado (lib TS, src/lib/direcionamento/detalhe.ts): repeticao = modelos.versao > 1 (a coluna "Versao" do Exportar; NOT NULL DEFAULT 1).
-- ONDE MORA A VALIDACAO: o catalogo de CAMPOS/operadores/conectores de condicao esta em public._dir_conds_motivo(jsonb) (so a T1 a definia;
--   a T7 mexeu so em _dir_regras_motivo). salvar_config_loja e _dir_regras_motivo NAO mudam (md5 abaixo, a guarda EXIGE antes e depois).
-- O que muda em _dir_conds_motivo (1x CREATE OR REPLACE; ACL/volatilidade IMMUTABLE/search_path preservados):
--   1) c_campos ganha 'eh_repeticao' (9 -> 10);
--   2) campo BOOLEANO: com campo = 'eh_repeticao' so vale op '=' E valor jsonb boolean (true/false). Texto "sim", numero, null, ausente ou
--      operador > < entre = P0001 'Regras de direcionamento invalidas: regra N: condicao M: "eh_repeticao" so aceita ...'. (a lib TS tipos.ts
--      normaliza igual: qualquer outra coisa derruba a regra - fail-closed.) Vale na 'condicao' e dentro do composto 'blocos'.
-- Nenhum dado muda (so catalogo: 1 funcao substituida). Sem DDL de tabela, sem trava. Regras ja gravadas seguem validas (nenhuma usa o campo novo).
-- Idempotente (guarda aceita o texto de antes OU o de depois).
-- ATENCAO (LIFO): depende de 20261224100000 (a _dir_conds_motivo dela: o vivo tem de ser o md5 ANTES abaixo) e 20261224120000 (_dir_regras_motivo).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._dir_conds_motivo(jsonb)
--     ANTES  8aef75f4bf98b012fcd594944deed7d0
--     DEPOIS 714bca191fe618a27fad33f3654650a7
--   public._dir_regras_motivo(jsonb,uuid)                  (NAO muda)      ANTES = DEPOIS 9b72bd4801e9c178c7cc43ed0c81854a
--   public.salvar_config_loja(uuid,jsonb,jsonb,boolean)    (NAO muda)      ANTES = DEPOIS b8a42330d722be4bee5601be04b6507b
-- ====================================================================================
-- Volta: supabase/rollback/20261224130000_direcionamento_cond_eh_repeticao_down.sql (devolve o texto de ANTES; regras que usam eh_repeticao ja
--   gravadas ficam nas colunas - a lib TS as le, mas um novo SALVAR da lista inteira com uma delas e RECUSADO ate removerem a condicao).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._dir_conds_motivo(jsonb)')));
  IF v IS NULL OR v NOT IN ('8aef75f4bf98b012fcd594944deed7d0', '714bca191fe618a27fad33f3654650a7') THEN
    RAISE EXCEPTION 'direcionamento_cond_eh_repeticao: _dir_conds_motivo com texto inesperado (md5 %) - outra frente mexeu; gere de novo', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._dir_regras_motivo(jsonb,uuid)')));
  IF v IS NULL OR v <> '9b72bd4801e9c178c7cc43ed0c81854a' THEN
    RAISE EXCEPTION 'direcionamento_cond_eh_repeticao: _dir_regras_motivo com texto inesperado (md5 %) - aplique 20261224120000 antes / outra frente mexeu', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS NULL OR v <> 'b8a42330d722be4bee5601be04b6507b' THEN
    RAISE EXCEPTION 'direcionamento_cond_eh_repeticao: salvar_config_loja com texto inesperado (md5 %) - aplique 20261224100000 antes / outra frente mexeu', coalesce(v, 'ausente')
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
  c_campos constant text[] := ARRAY['total', 'sobra', 'peca_tamanho', 'num_cores', 'categoria', 'linha', 'colecao', 'tipo_produto', 'faixa_preco', 'eh_repeticao'];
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
    -- campo BOOLEANO (decisao do dono 08/dez): so '=' com valor true/false (a lib TS normaliza igual: qualquer outra coisa derruba a regra)
    IF (v_c ->> 'campo') = 'eh_repeticao'
       AND ((v_c ->> 'op') <> '=' OR jsonb_typeof(v_c -> 'valor') IS DISTINCT FROM 'boolean') THEN
      RETURN format('condição %s: "eh_repeticao" só aceita o operador "=" com valor verdadeiro ou falso.', v_j);
    END IF;
  END LOOP;
  RETURN NULL;
END
$function$;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._dir_conds_motivo(jsonb)'))) IS DISTINCT FROM '714bca191fe618a27fad33f3654650a7' THEN
    RAISE EXCEPTION 'direcionamento_cond_eh_repeticao: pos-condicao falhou em _dir_conds_motivo (esperado 714bca191fe618a27fad33f3654650a7)' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public._dir_regras_motivo(jsonb,uuid)'))) IS DISTINCT FROM '9b72bd4801e9c178c7cc43ed0c81854a' THEN
    RAISE EXCEPTION 'direcionamento_cond_eh_repeticao: pos-condicao falhou - _dir_regras_motivo mudou (esperado 9b72bd4801e9c178c7cc43ed0c81854a)' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))) IS DISTINCT FROM 'b8a42330d722be4bee5601be04b6507b' THEN
    RAISE EXCEPTION 'direcionamento_cond_eh_repeticao: pos-condicao falhou - salvar_config_loja mudou (esperado b8a42330d722be4bee5601be04b6507b)' USING ERRCODE = 'P0001';
  END IF;
  -- ACL/volatilidade/search_path preservados: so postgres+service_role executam (helper interno; so a salvar_config_loja DEFINER o chama), IMMUTABLE, sem DEFINER.
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._dir_conds_motivo(jsonb)')
                  AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}'
                  AND NOT p.prosecdef AND p.provolatile = 'i' AND coalesce(array_to_string(p.proconfig, '|'), '') = 'search_path=public')
     OR has_function_privilege('anon', 'public._dir_conds_motivo(jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._dir_conds_motivo(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'direcionamento_cond_eh_repeticao: pos-condicao falhou na ACL/volatilidade/search_path de _dir_conds_motivo' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
