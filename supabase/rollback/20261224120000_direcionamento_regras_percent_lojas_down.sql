-- Inverso de supabase/migrations/20261224120000_direcionamento_regras_percent_lojas.sql (Reforma do Direcionamento T7).
-- Devolve o texto de ANTES de _dir_regras_motivo (md5 922539904296d7b7c4a70cef6fc99158): o catalogo volta a 16 tipos (a Config da Loja RECUSA novas regras percent_lojas).
-- O helper _dir_percent_lojas_motivo FICA inerte (nada o chama). Regras percent_lojas JA gravadas nao sao tocadas (ficam nas colunas; um site sem o tipo as
-- ignora; mas um novo SALVAR da lista inteira com uma delas e RECUSADO ate removerem a regra).
-- Guarda: so roda sobre o DEPOIS da ida (md5 9b72bd4801e9c178c7cc43ed0c81854a) ou sobre o proprio ANTES (idempotente); salvar_config_loja tem de estar no md5 b8a42330d722be4bee5601be04b6507b.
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
  v := md5(pg_get_functiondef(to_regprocedure('public._dir_regras_motivo(jsonb,uuid)')));
  IF v IS NULL OR v NOT IN ('9b72bd4801e9c178c7cc43ed0c81854a', '922539904296d7b7c4a70cef6fc99158') THEN
    RAISE EXCEPTION 'direcionamento_regras_percent_lojas_down: _dir_regras_motivo com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
  -- salvar_config_loja NAO muda nesta migration: tem de estar no texto da T1 (md5 b8a42330d722be4bee5601be04b6507b); senao a T1 nao foi aplicada ou outra frente mexeu
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS NULL OR v <> 'b8a42330d722be4bee5601be04b6507b' THEN
    RAISE EXCEPTION 'direcionamento_regras_percent_lojas_down: salvar_config_loja com texto inesperado (md5 %) - aplique 20261224100000 antes / outra frente mexeu', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._dir_regras_motivo(_regras jsonb, _tenant uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  c_qtd constant text[] := ARRAY['minimo', 'proporcao', 'umportam', 'cresce', 'percent', 'espelhar', 'grademin'];
  c_lim constant text[] := ARRAY['maxtotal', 'maxtam', 'maxmais', 'minenviar'];
  c_ajuste constant text[] := ARRAY['substtam', 'arredonda', 'central'];
  c_uuid constant text := '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$';
  v_it jsonb;
  v_i integer;
  v_tipo text;
  v_lojas jsonb;
  v_params jsonb;
  v_conds jsonb;
  v_q jsonb;
  v_l jsonb;
  v_cap numeric;
  v_m text;
BEGIN
  IF jsonb_typeof(_regras) IS DISTINCT FROM 'array' THEN
    RETURN 'precisa ser uma lista.';
  END IF;
  IF jsonb_array_length(_regras) > 50 THEN
    RETURN format('no máximo 50 regras (veio %s).', jsonb_array_length(_regras));
  END IF;
  FOR v_it, v_i IN
    SELECT a.value, a.ord::integer FROM jsonb_array_elements(_regras) WITH ORDINALITY AS a(value, ord) ORDER BY a.ord
  LOOP
    IF jsonb_typeof(v_it) IS DISTINCT FROM 'object' THEN
      RETURN format('regra %s: formato inválido.', v_i);
    END IF;

    -- tipo: um dos 16 do catalogo (7 quantidade + 4 limites + condicao + 3 ajustes de tamanho + blocos)
    v_tipo := CASE WHEN jsonb_typeof(v_it -> 'tipo') = 'string' THEN v_it ->> 'tipo' END;
    IF v_tipo IS NULL OR NOT (v_tipo = ANY (c_qtd || c_lim || c_ajuste || ARRAY['condicao', 'blocos'])) THEN
      RETURN format('regra %s: tipo desconhecido (%s).', v_i, coalesce(left(v_it ->> 'tipo', 40), 'vazio'));
    END IF;

    -- lojas (opcional; tipos que nao falam de loja podem vir vazios): lista de uuids de lojas_direcionamento DESTA loja
    IF v_it ? 'lojas' THEN
      v_lojas := v_it -> 'lojas';
      IF jsonb_typeof(v_lojas) <> 'array' THEN
        RETURN format('regra %s: "lojas" precisa ser uma lista de lojas do Direcionamento.', v_i);
      END IF;
      IF jsonb_array_length(v_lojas) > 100 THEN
        RETURN format('regra %s: lojas demais (máximo 100).', v_i);
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_lojas) AS e(x) WHERE jsonb_typeof(e.x) <> 'string' OR (e.x #>> '{}') !~ c_uuid) THEN
        RETURN format('regra %s: "lojas" tem um código de loja inválido.', v_i);
      END IF;
      IF EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(v_lojas) AS t(x)
         WHERE NOT EXISTS (SELECT 1 FROM public.lojas_direcionamento l WHERE l.id = t.x::uuid AND l.tenant_id = _tenant)
      ) THEN
        RETURN format('regra %s: uma das lojas não existe no cadastro de Lojas desta loja.', v_i);
      END IF;
    END IF;

    -- params (opcional): objeto
    IF v_it ? 'params' THEN
      v_params := v_it -> 'params';
      IF jsonb_typeof(v_params) <> 'object' THEN
        RETURN format('regra %s: "params" precisa ser um objeto.', v_i);
      END IF;
    ELSE
      v_params := '{}'::jsonb;
    END IF;

    IF v_tipo = 'blocos' THEN
      -- composto: QUANTIDADE (objeto) + 0-N LIMITES + 0-N CONDICOES
      v_q := v_it -> 'quantidade';
      IF jsonb_typeof(v_q) IS DISTINCT FROM 'object' THEN
        RETURN format('regra %s: a "quantidade" do composto precisa ser um objeto.', v_i);
      END IF;
      IF v_q ? 'tipo' AND (jsonb_typeof(v_q -> 'tipo') IS DISTINCT FROM 'string' OR NOT ((v_q ->> 'tipo') = ANY (c_qtd))) THEN
        RETURN format('regra %s: a quantidade do composto tem tipo "%s" fora do catálogo de quantidade.', v_i, left(v_q ->> 'tipo', 40));
      END IF;
      v_m := public._dir_numeros_motivo(v_q, 9999);
      IF v_m IS NOT NULL THEN RETURN format('regra %s: %s', v_i, v_m); END IF;

      IF v_it ? 'limites' THEN
        IF jsonb_typeof(v_it -> 'limites') <> 'array' THEN
          RETURN format('regra %s: "limites" do composto precisa ser uma lista.', v_i);
        END IF;
        FOR v_l IN SELECT a.value FROM jsonb_array_elements(v_it -> 'limites') AS a(value) LOOP
          IF jsonb_typeof(v_l) <> 'object' THEN
            RETURN format('regra %s: cada limite do composto precisa ser um objeto.', v_i);
          END IF;
          IF v_l ? 'tipo' AND (jsonb_typeof(v_l -> 'tipo') IS DISTINCT FROM 'string' OR NOT ((v_l ->> 'tipo') = ANY (c_lim))) THEN
            RETURN format('regra %s: limite do composto com tipo "%s" fora do catálogo de limites.', v_i, left(v_l ->> 'tipo', 40));
          END IF;
        END LOOP;
        v_m := public._dir_numeros_motivo(v_it -> 'limites', 99999);
        IF v_m IS NOT NULL THEN RETURN format('regra %s: %s', v_i, v_m); END IF;
      END IF;

      IF v_it ? 'condicoes' THEN
        v_m := public._dir_conds_motivo(v_it -> 'condicoes');
        IF v_m IS NOT NULL THEN RETURN format('regra %s: %s', v_i, v_m); END IF;
        v_m := public._dir_numeros_motivo(v_it -> 'condicoes', 99999);
        IF v_m IS NOT NULL THEN RETURN format('regra %s: %s', v_i, v_m); END IF;
      END IF;
      v_cap := 9999;
    ELSIF v_tipo = 'condicao' THEN
      -- "so quando...": params.condicoes (lista) OU o proprio params e a condicao (forma plana)
      IF v_params ? 'condicoes' THEN
        v_conds := v_params -> 'condicoes';
      ELSE
        v_conds := jsonb_build_array(v_params);
      END IF;
      IF jsonb_typeof(v_conds) = 'array' AND jsonb_array_length(v_conds) = 0 THEN
        RETURN format('regra %s: a condição precisa de pelo menos um critério.', v_i);
      END IF;
      v_m := public._dir_conds_motivo(v_conds);
      IF v_m IS NOT NULL THEN RETURN format('regra %s: %s', v_i, v_m); END IF;
      v_cap := 99999;
    ELSIF v_tipo = ANY (c_lim) THEN
      v_cap := 99999;
    ELSE
      v_cap := 9999;
    END IF;

    v_m := public._dir_numeros_motivo(v_params, v_cap);
    IF v_m IS NOT NULL THEN RETURN format('regra %s: %s', v_i, v_m); END IF;
  END LOOP;
  RETURN NULL;
END
$function$;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._dir_regras_motivo(jsonb,uuid)'))) IS DISTINCT FROM '922539904296d7b7c4a70cef6fc99158' THEN
    RAISE EXCEPTION 'direcionamento_regras_percent_lojas_down: pos-condicao falhou em _dir_regras_motivo (esperado 922539904296d7b7c4a70cef6fc99158)' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))) IS DISTINCT FROM 'b8a42330d722be4bee5601be04b6507b' THEN
    RAISE EXCEPTION 'direcionamento_regras_percent_lojas_down: pos-condicao falhou - salvar_config_loja mudou (esperado b8a42330d722be4bee5601be04b6507b)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
