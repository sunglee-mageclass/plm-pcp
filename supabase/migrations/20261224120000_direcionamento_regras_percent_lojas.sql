-- Reforma do Direcionamento (T7) - tipo NOVO de regra: "repartir por %" entre VARIAS lojas (percent_lojas). Catalogo de tipos 16 -> 17.
-- GERADO por .superpowers/sdd/2026-12-07-direcionamento-reforma/mig/gerar-t7.mjs (troca de texto EXATA sobre o vivo; nunca editar a mao).
-- Spec: docs/superpowers/specs/2026-12-07-direcionamento-reforma-design.md (3.2 / 5). Decisao do dono 08/dez (CRUCIAL). Dependencia: 20261224100000_direcionamento_regras.
-- ONDE MORA A VALIDACAO: o catalogo de tipos e as faixas de params estao em public._dir_regras_motivo(jsonb,uuid) - helper que a
--   salvar_config_loja (DEFINER) chama; a salvar_config_loja em si NAO muda (md5 b8a42330d722be4bee5601be04b6507b antes e depois - a guarda EXIGE isso).
-- O que muda:
--   1) funcao-helper NOVA public._dir_percent_lojas_motivo(jsonb, uuid): devolve o MOTIVO (texto) ou NULL. Valida o params do tipo novo:
--        { modo: 'simples'|'detalhado', pesos: [...] } (1..100 itens), cada item com 'loja' = uuid de lojas_direcionamento DESTA loja, sem
--        repetir; simples = 'percent' numero 0..100; detalhado = 'porTamanho' objeto {tamanho: percentual 0..100} (<= 60 tamanhos, nome 1..20).
--        Os tamanhos nao caem na regex de NOME de chave da _dir_numeros_motivo (so 'percent' e percentual), por isso o helper proprio.
--        Soma dos pesos NAO e exigida (pesos relativos; a tela pede 100). REVOKE EXECUTE de PUBLIC/anon/authenticated.
--   2) _dir_regras_motivo (1x CREATE OR REPLACE, troca EXATA sobre o vivo, 4 ancoras 1x; ACL/volatilidade/search_path preservados):
--        c_qtd ganha 'percent_lojas' (7 -> 8 de quantidade; 16 -> 17 no total) e o tipo chama o helper novo (direto em params e, no
--        composto 'blocos', na quantidade de tipo percent_lojas).
-- CATALOGO validado (a lib TS da T2, src/lib/direcionamento/tipos.ts, e a fonte canonica - mexeu aqui, mexe la):
--   tipos (17): minimo proporcao umportam cresce percent espelhar grademin percent_lojas | maxtotal maxtam maxmais minenviar | condicao |
--   substtam arredonda central | blocos.  (campos/operadores/conectores da condicao: inalterados.)
-- Nenhum dado muda (so catalogo: 1 funcao nova + 1 substituida). Sem DDL de tabela, sem trava.
-- Idempotente (guarda aceita o texto de antes OU o de depois).
-- ATENCAO (LIFO): depende de 20261224100000 (e do _dir_regras_motivo dela: o vivo tem de ser o md5 ANTES abaixo).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._dir_regras_motivo(jsonb,uuid)
--     ANTES  922539904296d7b7c4a70cef6fc99158
--     DEPOIS 9b72bd4801e9c178c7cc43ed0c81854a
--   public.salvar_config_loja(uuid,jsonb,jsonb,boolean)   (NAO muda; a guarda exige este md5 antes e depois)
--     ANTES = DEPOIS b8a42330d722be4bee5601be04b6507b
-- ====================================================================================
-- Volta: supabase/rollback/20261224120000_direcionamento_regras_percent_lojas_down.sql (devolve o texto de ANTES de _dir_regras_motivo; o helper novo FICA inerte; regras percent_lojas ja
--   gravadas ficam nas colunas - o site/motor sem o tipo as ignora, e a Config da Loja deixa de aceitar NOVAS).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._dir_regras_motivo(jsonb,uuid)')));
  IF v IS NULL OR v NOT IN ('922539904296d7b7c4a70cef6fc99158', '9b72bd4801e9c178c7cc43ed0c81854a') THEN
    RAISE EXCEPTION 'direcionamento_regras_percent_lojas: _dir_regras_motivo com texto inesperado (md5 %) - outra frente mexeu; gere de novo', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
  -- salvar_config_loja NAO muda nesta migration: tem de estar no texto da T1 (md5 b8a42330d722be4bee5601be04b6507b); senao a T1 nao foi aplicada ou outra frente mexeu
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS NULL OR v <> 'b8a42330d722be4bee5601be04b6507b' THEN
    RAISE EXCEPTION 'direcionamento_regras_percent_lojas: salvar_config_loja com texto inesperado (md5 %) - aplique 20261224100000 antes / outra frente mexeu', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._dir_percent_lojas_motivo(_p jsonb, _tenant uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  c_uuid constant text := '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$';
  v_modo text;
  v_it jsonb;
  v_j integer;
  v_loja text;
  v_vistas text[] := ARRAY[]::text[];
  v_k text;
  v_v jsonb;
  v_n numeric;
BEGIN
  -- repartir por % entre varias lojas: { modo: 'simples'|'detalhado', pesos: [ {loja, percent} | {loja, porTamanho:{tam: percent}} ] }.
  -- Os pesos sao RELATIVOS (a lib normaliza pela soma): NAO se exige soma 100 aqui (a tela pede; o motor aceita qualquer soma > 0).
  IF jsonb_typeof(_p) IS DISTINCT FROM 'object' THEN
    RETURN 'o repartir por % precisa de modo e pesos.';
  END IF;
  v_modo := CASE WHEN jsonb_typeof(_p -> 'modo') = 'string' THEN _p ->> 'modo' END;
  IF v_modo IS NULL OR NOT (v_modo = ANY (ARRAY['simples', 'detalhado'])) THEN
    RETURN format('o repartir por %% precisa do modo "simples" ou "detalhado" (veio "%s").', coalesce(left(_p ->> 'modo', 40), 'vazio'));
  END IF;
  IF jsonb_typeof(_p -> 'pesos') IS DISTINCT FROM 'array' OR jsonb_array_length(_p -> 'pesos') = 0 THEN
    RETURN 'o repartir por % precisa de uma lista de pesos (uma loja por item).';
  END IF;
  IF jsonb_array_length(_p -> 'pesos') > 100 THEN
    RETURN 'o repartir por % aceita no máximo 100 lojas.';
  END IF;
  FOR v_it, v_j IN
    SELECT a.value, a.ord::integer FROM jsonb_array_elements(_p -> 'pesos') WITH ORDINALITY AS a(value, ord) ORDER BY a.ord
  LOOP
    IF jsonb_typeof(v_it) IS DISTINCT FROM 'object' THEN
      RETURN format('peso %s: formato inválido.', v_j);
    END IF;
    IF jsonb_typeof(v_it -> 'loja') IS DISTINCT FROM 'string' OR (v_it ->> 'loja') !~ c_uuid THEN
      RETURN format('peso %s: código de loja inválido.', v_j);
    END IF;
    v_loja := lower(v_it ->> 'loja');
    IF v_loja = ANY (v_vistas) THEN
      RETURN format('peso %s: a mesma loja aparece duas vezes.', v_j);
    END IF;
    v_vistas := v_vistas || v_loja;
    IF NOT EXISTS (SELECT 1 FROM public.lojas_direcionamento l WHERE l.id = v_loja::uuid AND l.tenant_id = _tenant) THEN
      RETURN format('peso %s: a loja não existe no cadastro de Lojas desta loja.', v_j);
    END IF;
    IF v_modo = 'simples' THEN
      IF jsonb_typeof(v_it -> 'percent') IS DISTINCT FROM 'number' THEN
        RETURN format('peso %s: "percent" precisa ser um número de 0 a 100.', v_j);
      END IF;
      v_n := (v_it ->> 'percent')::numeric;
      IF v_n < 0 OR v_n > 100 THEN
        RETURN format('peso %s: percentual %s fora da faixa (0 a 100).', v_j, v_n);
      END IF;
    ELSE
      IF jsonb_typeof(v_it -> 'porTamanho') IS DISTINCT FROM 'object' THEN
        RETURN format('peso %s: "porTamanho" precisa ser um objeto tamanho → percentual.', v_j);
      END IF;
      IF (SELECT count(*) FROM jsonb_object_keys(v_it -> 'porTamanho')) > 60 THEN
        RETURN format('peso %s: tamanhos demais (máximo 60).', v_j);
      END IF;
      FOR v_k, v_v IN SELECT e.key, e.value FROM jsonb_each(v_it -> 'porTamanho') AS e ORDER BY e.key LOOP
        IF length(btrim(v_k)) = 0 OR length(v_k) > 20 THEN
          RETURN format('peso %s: nome de tamanho inválido ("%s").', v_j, left(v_k, 20));
        END IF;
        IF jsonb_typeof(v_v) IS DISTINCT FROM 'number' THEN
          RETURN format('peso %s: o percentual do tamanho "%s" precisa ser um número de 0 a 100.', v_j, left(v_k, 20));
        END IF;
        v_n := (v_v #>> '{}')::numeric;
        IF v_n < 0 OR v_n > 100 THEN
          RETURN format('peso %s: percentual %s do tamanho "%s" fora da faixa (0 a 100).', v_j, v_n, left(v_k, 20));
        END IF;
      END LOOP;
    END IF;
  END LOOP;
  RETURN NULL;
END
$function$;

REVOKE EXECUTE ON FUNCTION public._dir_percent_lojas_motivo(jsonb, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._dir_regras_motivo(_regras jsonb, _tenant uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  c_qtd constant text[] := ARRAY['minimo', 'proporcao', 'umportam', 'cresce', 'percent', 'espelhar', 'grademin', 'percent_lojas'];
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

    -- tipo: um dos 17 do catalogo (8 quantidade + 4 limites + condicao + 3 ajustes de tamanho + blocos)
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
      IF v_q ->> 'tipo' = 'percent_lojas' THEN
        v_m := public._dir_percent_lojas_motivo(v_q, _tenant);
        IF v_m IS NOT NULL THEN RETURN format('regra %s: %s', v_i, v_m); END IF;
      END IF;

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
    IF v_tipo = 'percent_lojas' THEN
      v_m := public._dir_percent_lojas_motivo(v_params, _tenant);
      IF v_m IS NOT NULL THEN RETURN format('regra %s: %s', v_i, v_m); END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END
$function$;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._dir_regras_motivo(jsonb,uuid)'))) IS DISTINCT FROM '9b72bd4801e9c178c7cc43ed0c81854a' THEN
    RAISE EXCEPTION 'direcionamento_regras_percent_lojas: pos-condicao falhou em _dir_regras_motivo (esperado 9b72bd4801e9c178c7cc43ed0c81854a)' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))) IS DISTINCT FROM 'b8a42330d722be4bee5601be04b6507b' THEN
    RAISE EXCEPTION 'direcionamento_regras_percent_lojas: pos-condicao falhou - salvar_config_loja mudou (esperado b8a42330d722be4bee5601be04b6507b)' USING ERRCODE = 'P0001';
  END IF;
  -- ACL/volatilidade/search_path preservados: so postgres+service_role executam (helpers internos; so a salvar_config_loja DEFINER os chama).
  IF EXISTS (
       SELECT 1 FROM unnest(ARRAY['public._dir_regras_motivo(jsonb,uuid)', 'public._dir_percent_lojas_motivo(jsonb,uuid)']) AS s(sig)
        WHERE NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(s.sig)
                           AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}'
                           AND NOT p.prosecdef AND p.provolatile = 's' AND coalesce(array_to_string(p.proconfig, '|'), '') = 'search_path=public')
           OR has_function_privilege('anon', s.sig, 'EXECUTE') OR has_function_privilege('authenticated', s.sig, 'EXECUTE')
     ) THEN
    RAISE EXCEPTION 'direcionamento_regras_percent_lojas: pos-condicao falhou na ACL/volatilidade/search_path dos helpers' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
