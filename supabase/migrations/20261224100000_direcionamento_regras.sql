-- Reforma do Direcionamento (T1) - base de dados das REGRAS por loja: 2 colunas jsonb em tenant_config + validacao em salvar_config_loja.
-- GERADO por .superpowers/sdd/2026-12-07-direcionamento-reforma/mig/gerar-t1.mjs (troca de texto EXATA sobre o vivo; nunca editar a mao).
-- Spec: docs/superpowers/specs/2026-12-07-direcionamento-reforma-design.md (5. Modelo de dados). Padrao: 20261103174000_urg_r2_insumos_padrao.
-- O que muda:
--   1) coluna NOVA public.tenant_config.direcionamento_regras jsonb NOT NULL DEFAULT '[]' = lista ORDENADA de regras (a ordem e a
--      prioridade); cada item {tipo, lojas[], params{}} ou, no composto, {tipo:'blocos', lojas[], quantidade{}, limites[], condicoes[]}.
--      coluna NOVA public.tenant_config.direcionamento_leitura jsonb NOT NULL DEFAULT '{}' = parametros da leitura da proporcao
--      {margem int 0..50, limiar 0..1, opcao4x bool} (chave ausente = default implicito). Default constante: so catalogo, sem
--      reescrever a tabela; toda loja nasce com [] / {}. CHECK de forma em cada uma (regras = lista, leitura = objeto): defesa em
--      profundidade (o authenticated tem UPDATE de tabela em tenant_config e pode gravar CRU pela API, como nas outras colunas -
--      todo LEITOR re-filtra). Sem GRANT novo: authenticated ja le a tabela; quem grava e SO salvar_config_loja.
--   2) 4 funcoes-helper de validacao (_dir_regras_motivo, _dir_conds_motivo, _dir_leitura_motivo, _dir_numeros_motivo): devolvem o
--      MOTIVO (texto) ou NULL. REVOKE EXECUTE de PUBLIC/anon/authenticated - so a salvar_config_loja (DEFINER) as chama.
--   3) salvar_config_loja (1x CREATE OR REPLACE, troca EXATA sobre o vivo, 3 ancoras 1x; ACL/DEFINER/VOLATILE/search_path
--      preservados): as 2 colunas entram na lista branca e no UPDATE estatico; ramo de validacao por coluna com recusa
--      P0001 'Regras de direcionamento invalidas: <motivo>' / 'Parametros de leitura invalidos: <motivo>' (PT com acento - 400);
--      o compare-and-set por coluna e o generico (P0409 conflito_versao: config_loja, DETAIL = a coluna - ASCII).
-- CATALOGO validado (a lib TS da T2, src/lib/direcionamento/tipos.ts, e a fonte canonica - mexeu aqui, mexe la):
--   tipos (16): minimo proporcao umportam cresce percent espelhar grademin | maxtotal maxtam maxmais minenviar | condicao |
--   substtam arredonda central | blocos.  campos da condicao (9): total sobra peca_tamanho num_cores categoria linha colecao
--   tipo_produto faixa_preco.  operadores (6): > >= < <= = entre.  conectores: E OU (quando presente; null = ausente).
-- O que NAO e validado (de proposito - validacao barata): a semantica fina de cada tipo (que chaves cada params tem). Numeros: todo
--   numero JSON dentro de params/quantidade/limites/condicoes tem de estar em 0..9999 (0..99999 em tipos de LIMITE, em 'condicao'
--   e nas listas limites/condicoes do composto); chave de nome percentual (pct/perc/percent/percentual/porcentagem) em 0..100; chave
--   numerica (min max minimo maximo teto qtd margem + as percentuais) so aceita numero ou null. 'lojas' ausente = []; 'params' ausente = {}.
--   Sem FK (jsonb): loja do Direcionamento apagada DEPOIS fica orfa na regra - quem le (motor, T2/T3) ignora/filtra a linha.
-- Nenhum dado muda (as colunas nascem [] / {} em todas as lojas).
-- Trava: o ADD COLUMN pede AccessExclusiveLock em public.tenant_config (a tabela que todo portao de modulo/RLS le) por ms; tentativa
-- ATOMICA (LOCK TABLE + ALTER) com lock_timeout 1500ms, ate 3x com 1s de pausa (padrao 174000/markup_modo); depois 55P03 aborta e nada
-- muda (rodar de novo). Reaplicar com as colunas ja criadas NAO pega trava em tenant_config. As funcoes novas so tocam catalogo.
-- HORARIO CALMO. Banco ANTES do site.
-- Idempotente (guarda aceita o texto de antes OU o de depois; colunas/CHECKs com IF NOT EXISTS).
-- ATENCAO (LIFO): depende de 20261222100000_markup_modo (o vivo tem de ser o md5 ANTES abaixo). Enquanto esta migration estiver viva
-- RECUSAM pela guarda md5 os inversos que fixam o texto anterior: supabase/rollback/20261222100000_markup_modo_down.sql (desfazer ESTA antes).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public.salvar_config_loja(uuid,jsonb,jsonb,boolean)
--     ANTES  ecf40291418729dec648b0e739ec85a9
--     DEPOIS b8a42330d722be4bee5601be04b6507b
-- ====================================================================================
-- Volta: supabase/rollback/20261224100000_direcionamento_regras_down.sql (devolve o texto de ANTES; colunas e helpers FICAM inertes - o site velho nao os le).
-- DROP das colunas + helpers: supabase/rollback/20261224100000_direcionamento_regras_down_drop.sql (opcional, depois, horario calmo, com GUC de confirmacao).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  i int;
  c text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS NULL OR v NOT IN ('ecf40291418729dec648b0e739ec85a9', 'b8a42330d722be4bee5601be04b6507b') THEN
    RAISE EXCEPTION 'direcionamento_regras: salvar_config_loja com texto inesperado (md5 %) - outra frente mexeu; gere de novo', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
  -- coluna ja existente com outra forma = recusa
  FOREACH c IN ARRAY ARRAY['direcionamento_regras', 'direcionamento_leitura'] LOOP
    IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname = c AND NOT attisdropped)
       AND NOT EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                        WHERE a.attrelid = 'public.tenant_config'::regclass AND a.attname = c AND NOT a.attisdropped
                          AND a.atttypid = 'jsonb'::regtype AND a.attnotnull
                          AND pg_get_expr(d.adbin, d.adrelid) = CASE WHEN c = 'direcionamento_regras' THEN '''[]''::jsonb' ELSE '''{}''::jsonb' END) THEN
      RAISE EXCEPTION 'direcionamento_regras: tenant_config.% existe com outra forma', c USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- helpers de validacao (so catalogo)
CREATE OR REPLACE FUNCTION public._dir_numeros_motivo(_no jsonb, _cap numeric)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
  v_n numeric;
  v_max numeric;
BEGIN
  -- Percorre TODO o no (objeto/lista, ate 7 niveis): cada numero JSON tem de estar em 0..cap (percentual 0..100 pelo nome da chave);
  -- chave de nome "obviamente numerico" so aceita numero (ou null = sem valor). Texto/booleano em outras chaves nao sao julgados.
  FOR r IN
    WITH RECURSIVE w(k, v, d) AS (
      SELECT NULL::text, _no, 0
      UNION ALL
      SELECT e.k, e.v, w.d + 1
        FROM w
       CROSS JOIN LATERAL (
         SELECT j.key AS k, j.value AS v
           FROM jsonb_each(CASE WHEN jsonb_typeof(w.v) = 'object' THEN w.v ELSE '{}'::jsonb END) AS j
         UNION ALL
         SELECT w.k, j.value
           FROM jsonb_array_elements(CASE WHEN jsonb_typeof(w.v) = 'array' THEN w.v ELSE '[]'::jsonb END) AS j
       ) e
       WHERE w.d < 7
    )
    SELECT k, v, d FROM w
  LOOP
    IF r.d >= 7 AND jsonb_typeof(r.v) IN ('object', 'array') THEN
      RETURN 'estrutura aninhada demais.';
    END IF;
    IF r.k ~* '^(min|max|minimo|maximo|teto|qtd|margem|pct|perc|percent|percentual|porcentagem)$'
       AND jsonb_typeof(r.v) NOT IN ('number', 'null') THEN
      RETURN format('"%s" precisa ser um número.', left(r.k, 40));
    END IF;
    IF jsonb_typeof(r.v) = 'number' THEN
      v_n := (r.v #>> '{}')::numeric;
      v_max := CASE WHEN r.k ~* '(^|_)(pct|perc|percent|percentual|porcentagem)($|_)' THEN 100 ELSE _cap END;
      IF v_n < 0 OR v_n > v_max THEN
        RETURN format('valor %s%s fora da faixa (0 a %s).', v_n,
                      CASE WHEN r.k IS NULL THEN '' ELSE ' em "' || left(r.k, 40) || '"' END, v_max);
      END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END
$function$;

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

CREATE OR REPLACE FUNCTION public._dir_leitura_motivo(_l jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_k text;
  v_n numeric;
BEGIN
  IF jsonb_typeof(_l) IS DISTINCT FROM 'object' THEN
    RETURN 'precisa ser um objeto.';
  END IF;
  FOR v_k IN SELECT k FROM jsonb_object_keys(_l) AS j(k) ORDER BY k LOOP
    IF NOT (v_k = ANY (ARRAY['margem', 'limiar', 'opcao4x'])) THEN
      RETURN format('campo "%s" desconhecido.', left(v_k, 40));
    END IF;
  END LOOP;
  IF _l ? 'margem' THEN
    IF jsonb_typeof(_l -> 'margem') <> 'number' THEN
      RETURN 'margem precisa ser um número inteiro de 0 a 50.';
    END IF;
    v_n := (_l ->> 'margem')::numeric;
    IF v_n <> trunc(v_n) OR v_n < 0 OR v_n > 50 THEN
      RETURN 'margem precisa ser um número inteiro de 0 a 50.';
    END IF;
  END IF;
  IF _l ? 'limiar' THEN
    IF jsonb_typeof(_l -> 'limiar') <> 'number' THEN
      RETURN 'limiar precisa ser um número de 0 a 1.';
    END IF;
    v_n := (_l ->> 'limiar')::numeric;
    IF v_n < 0 OR v_n > 1 THEN
      RETURN 'limiar precisa ser um número de 0 a 1.';
    END IF;
  END IF;
  IF _l ? 'opcao4x' AND jsonb_typeof(_l -> 'opcao4x') <> 'boolean' THEN
    RETURN 'opcao4x precisa ser verdadeiro ou falso.';
  END IF;
  RETURN NULL;
END
$function$;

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

REVOKE EXECUTE ON FUNCTION public._dir_numeros_motivo(jsonb, numeric) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._dir_conds_motivo(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._dir_leitura_motivo(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._dir_regras_motivo(jsonb, uuid) FROM PUBLIC, anon, authenticated;

-- ADD COLUMN: uma tentativa ATOMICA por vez (LOCK TABLE + ALTER num sub-bloco). Se a trava nao vier em ate 1500ms (> deadlock_timeout:
-- cancela autovacuum) ou houver deadlock, o sub-bloco falha e LIBERA tudo antes da pausa de 1s. Ate 3 tentativas; depois, 55P03.
DO $col$
DECLARE
  i int;
BEGIN
  -- reaplicar com tudo criado nao pega trava nenhuma (ADD COLUMN IF NOT EXISTS pegaria AccessExclusive mesmo assim)
  IF (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname IN ('direcionamento_regras', 'direcionamento_leitura') AND NOT attisdropped) = 2
     AND (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass
           AND conname IN ('tenant_config_direcionamento_regras_chk', 'tenant_config_direcionamento_leitura_chk')) = 2 THEN
    RETURN;
  END IF;
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      LOCK TABLE public.tenant_config IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE public.tenant_config ADD COLUMN IF NOT EXISTS direcionamento_regras jsonb NOT NULL DEFAULT '[]'::jsonb;
      ALTER TABLE public.tenant_config ADD COLUMN IF NOT EXISTS direcionamento_leitura jsonb NOT NULL DEFAULT '{}'::jsonb;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass AND conname = 'tenant_config_direcionamento_regras_chk') THEN
        ALTER TABLE public.tenant_config ADD CONSTRAINT tenant_config_direcionamento_regras_chk CHECK (jsonb_typeof(direcionamento_regras) = 'array');
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass AND conname = 'tenant_config_direcionamento_leitura_chk') THEN
        ALTER TABLE public.tenant_config ADD CONSTRAINT tenant_config_direcionamento_leitura_chk CHECK (jsonb_typeof(direcionamento_leitura) = 'object');
      END IF;
      COMMENT ON COLUMN public.tenant_config.direcionamento_regras IS 'Reforma do Direcionamento: lista ORDENADA de regras de distribuicao da loja (ordem = prioridade): [{tipo, lojas[], params{}}] ou {tipo:blocos, quantidade, limites[], condicoes[]}. Gravada SO por salvar_config_loja (compare-and-set por coluna; validacao no servidor). Sem FK: loja do Direcionamento apagada fica orfa e quem le ignora.';
      COMMENT ON COLUMN public.tenant_config.direcionamento_leitura IS 'Reforma do Direcionamento: parametros da leitura da proporcao da grade {margem int 0..50, limiar 0..1, opcao4x bool}; chave ausente = default implicito. Gravada SO por salvar_config_loja.';
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      IF i = 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$col$;

CREATE OR REPLACE FUNCTION public.salvar_config_loja(_tenant_id uuid, _mudancas jsonb, _base jsonb, _chave_kanban_esperada boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c_nil constant uuid := '00000000-0000-0000-0000-000000000000';
  c_permitidas constant text[] := ARRAY[
    'timezone', 'modo_baixa_estoque', 'modo_oc_rolo', 'explosao_envio_status', 'ref_exibir_status',
    'markup_analise_faixa', 'leadtime', 'pcp_etapas', 'revenda_campos', 'ref_config', 'keywords', 'status_kanban',
    'kanban_requisitos', 'kanban_requisitos_excecoes', 'revenda_kanban_colunas', 'revenda_kanban_requisitos',
    'tab_labels', 'campos_editaveis', 'insumos_padrao', 'aprovar_custo_auto_por_versao',
    'plan_tecido_oc_bloqueia_lancado', 'explosao_requisitos',
    'etapas_pl_kanban', 'etapas_pl_requisitos', 'etapas_pl_automatico', 'etapas_pl_aba_peca_teste_status',
    'markup_modo', 'direcionamento_regras', 'direcionamento_leitura'];
  c_kanban constant text[] := ARRAY[
    'status_kanban', 'kanban_requisitos', 'kanban_requisitos_excecoes', 'revenda_kanban_colunas',
    'revenda_kanban_requisitos'];
  v_tenant uuid;
  v_m jsonb := _mudancas;
  v_k text;
  v_v jsonb;
  v_t text;
  v_mn jsonb;              -- _mudancas NORMALIZADO (o que de fato vai para a coluna)
  v_criada integer := 0;
  v_n integer := 0;
  v_row jsonb;
  v_new jsonb;
  v_conf text[] := ARRAY[]::text[];
  v_gravadas text[];
  v_valores jsonb := '{}'::jsonb;
  v_sig text;
  v_reveladas integer := 0;
  v_travadas integer := 0;
BEGIN
  -- 1. Autorização
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Apenas o administrador da loja pode salvar a Configuração da Loja.' USING ERRCODE = '42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant IS NULL OR v_tenant = c_nil THEN
    RAISE EXCEPTION 'Loja inativa ou sem loja — operação não permitida.' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_tenant_admin() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Apenas o administrador da loja pode salvar a Configuração da Loja.' USING ERRCODE = '42501';
  END IF;
  IF _tenant_id IS DISTINCT FROM v_tenant THEN
    RAISE EXCEPTION 'A loja ativa mudou. Recarregue a página antes de salvar.' USING ERRCODE = 'P0001';
  END IF;

  -- 2. Lista branca + base obrigatória por chave
  IF v_m IS NULL OR jsonb_typeof(v_m) <> 'object' OR _base IS NULL OR jsonb_typeof(_base) <> 'object' THEN
    RAISE EXCEPTION 'Dados inválidos para salvar a Configuração da Loja. Recarregue a página e tente de novo.'
      USING ERRCODE = 'P0001';
  END IF;
  FOR v_k IN SELECT k FROM jsonb_object_keys(v_m) AS j(k) LOOP
    IF NOT (v_k = ANY (c_permitidas)) THEN
      RAISE EXCEPTION 'O campo "%" não pode ser salvo pela Configuração da Loja.', v_k USING ERRCODE = 'P0001';
    END IF;
    IF NOT (_base ? v_k) THEN
      RAISE EXCEPTION 'Falta o valor carregado do campo "%". Recarregue a página e tente de novo.', v_k
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  -- 2b. leves L3 fix round 1 (M2): a etapa da REF e o Kanban NAO vao no mesmo Salvar - a previa da REF (board gravado) e a do
  -- Kanban (etapa gravada) ficariam com meio estado cada e a revelacao real (irreversivel) nao bateria com nenhuma das duas.
  IF v_m ? 'ref_exibir_status' AND v_m ?| c_kanban THEN
    RAISE EXCEPTION 'ref_etapa_com_kanban: salve a etapa da REF e o kanban em dois passos' USING ERRCODE = 'P0001';
  END IF;

  -- 3. Validação por coluna (tipo JSON, NOT NULL, domínios)
  FOR v_k, v_v IN SELECT j.key, j.value FROM jsonb_each(v_m) AS j LOOP
    v_t := jsonb_typeof(v_v);
    CASE v_k
      WHEN 'timezone' THEN
        IF v_t <> 'string' OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = v_v #>> '{}') THEN
          RAISE EXCEPTION 'Fuso horário inválido: %.', coalesce(v_v #>> '{}', 'vazio') USING ERRCODE = 'P0001';
        END IF;
      WHEN 'modo_baixa_estoque' THEN
        IF v_t <> 'string' OR NOT (v_v #>> '{}' = ANY (ARRAY['por_oc', 'automatico'])) THEN
          RAISE EXCEPTION 'Modo de baixa de estoque inválido: %.', coalesce(v_v #>> '{}', 'vazio') USING ERRCODE = 'P0001';
        END IF;
      WHEN 'modo_oc_rolo' THEN
        IF v_t <> 'string' OR NOT (v_v #>> '{}' = ANY (ARRAY['oc', 'rolo', 'ambos'])) THEN
          RAISE EXCEPTION 'Modo de OC/rolo inválido: %.', coalesce(v_v #>> '{}', 'vazio') USING ERRCODE = 'P0001';
        END IF;
      WHEN 'aprovar_custo_auto_por_versao' THEN
        -- [R12] modo da aprovacao automatica de custo por versao: texto, um dos 3 valores (a coluna tem CHECK igual)
        IF v_t <> 'string' OR NOT (v_v #>> '{}' = ANY (ARRAY['nenhum', 'interno', 'todos'])) THEN
          RAISE EXCEPTION 'Modo de aprovação automática de custo inválido: %.', coalesce(v_v #>> '{}', 'vazio') USING ERRCODE = 'P0001';
        END IF;
      WHEN 'markup_modo' THEN
        -- [Markup Avancado] modo do markup da loja: texto, um dos 2 valores (a coluna tem CHECK igual)
        IF v_t <> 'string' OR NOT (v_v #>> '{}' = ANY (ARRAY['simples', 'avancado'])) THEN
          RAISE EXCEPTION 'Modo de markup inválido: %.', coalesce(v_v #>> '{}', 'vazio') USING ERRCODE = 'P0001';
        END IF;
      WHEN 'explosao_envio_status', 'ref_exibir_status', 'keywords' THEN
        IF v_t NOT IN ('string', 'null') THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'markup_analise_faixa', 'plan_tecido_oc_bloqueia_lancado' THEN
        IF v_t <> 'boolean' THEN
          RAISE EXCEPTION 'O campo "%" precisa ser verdadeiro ou falso.', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'leadtime', 'ref_config' THEN
        IF v_t NOT IN ('object', 'null') THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
        -- leves L3 kanban #18: Formato da REF com montagem (partes) exige a parte "numero" (sem ela a REF nao tem numero e a
        -- re-sincronizacao do fn_modelo_ref_auto consome um numero novo a cada vez); sigla configurada de taxonomia = so
        -- letras (digito colado no numero era engolido). Recusas ASCII com prefixo (a tela traduz: erro-mensagem.ts).
        IF v_k = 'ref_config' AND v_t = 'object' THEN
          IF jsonb_typeof(v_v -> 'partes') IS NOT NULL AND jsonb_typeof(v_v -> 'partes') <> 'null'
             AND (jsonb_typeof(v_v -> 'partes') <> 'array' OR NOT ((v_v -> 'partes') ? 'numero')) THEN
            RAISE EXCEPTION 'ref_formato_sem_numero: o formato da REF precisa da parte numero' USING ERRCODE = 'P0001';
          END IF;
          IF jsonb_typeof(v_v -> 'sigla_taxonomia') = 'object' THEN
            v_sig := NULL;
            SELECT s.value INTO v_sig
              FROM jsonb_each_text(v_v -> 'sigla_taxonomia') AS s(key, value)
             WHERE s.value ~ '[0-9]'
             ORDER BY s.key
             LIMIT 1;
            IF v_sig IS NOT NULL THEN
              RAISE EXCEPTION 'ref_sigla_com_digito: %', v_sig USING ERRCODE = 'P0001';
            END IF;
          END IF;
          -- [fix round 1, B6] sigla de FAMILIA tambem so letras (mesma recusa, mesma ordem: a 1a pela chave).
          IF jsonb_typeof(v_v -> 'sigla_familia') = 'object' THEN
            v_sig := NULL;
            SELECT s.value INTO v_sig
              FROM jsonb_each_text(v_v -> 'sigla_familia') AS s(key, value)
             WHERE s.value ~ '[0-9]'
             ORDER BY s.key
             LIMIT 1;
            IF v_sig IS NOT NULL THEN
              RAISE EXCEPTION 'ref_sigla_com_digito: %', v_sig USING ERRCODE = 'P0001';
            END IF;
          END IF;
        END IF;
      WHEN 'pcp_etapas', 'status_kanban' THEN
        IF v_t NOT IN ('array', 'null') THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'explosao_requisitos' THEN
        IF v_t = 'null' THEN
          RAISE EXCEPTION 'O campo "%" não pode ficar vazio.', v_k USING ERRCODE = 'P0001';
        ELSIF v_t <> 'array' THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'etapas_pl_kanban' THEN
        -- Kanban PL (campanha nov/2026): lista das colunas do quadro PL. Obrigatória (nao-vazia) e array.
        IF v_t = 'null' THEN
          RAISE EXCEPTION 'O campo "%" não pode ficar vazio.', v_k USING ERRCODE = 'P0001';
        ELSIF v_t <> 'array' THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'etapas_pl_requisitos' THEN
        -- mapa coluna->condicoes do PL; objeto.
        IF v_t NOT IN ('object') THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'etapas_pl_automatico' THEN
        -- chave do Kanban PL automatico (default false; inerte ate a Onda 3).
        IF v_t NOT IN ('boolean') THEN
          RAISE EXCEPTION 'O campo "%" precisa ser verdadeiro ou falso.', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'etapas_pl_aba_peca_teste_status' THEN
        -- de qual etapa PL a aba Peca Teste parte; texto nullable.
        IF v_t NOT IN ('string', 'null') THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'revenda_kanban_colunas' THEN
        IF v_t = 'null' THEN
          RAISE EXCEPTION 'O campo "%" não pode ficar vazio.', v_k USING ERRCODE = 'P0001';
        ELSIF v_t <> 'array' THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'direcionamento_regras' THEN
        -- [Direcionamento T1] lista ordenada de regras da loja (ordem = prioridade): lista de ate 50 itens, cada um um objeto com
        -- tipo do catalogo (16), lojas = uuids de lojas_direcionamento DESTA loja, params objeto com numeros em faixa e, nas
        -- condicoes, campo/operador/conector do catalogo. Toda a regra mora no helper (fonte unica); aqui so a recusa P0001 em PT
        -- (400). A coluna grava o valor COMO VEIO (sem normalizar): o compare-and-set generico compara jsonb com jsonb.
        DECLARE
          v_dir text;
        BEGIN
          v_dir := public._dir_regras_motivo(v_v, v_tenant);
          IF v_dir IS NOT NULL THEN
            RAISE EXCEPTION 'Regras de direcionamento inválidas: %', v_dir USING ERRCODE = 'P0001';
          END IF;
        END;
      WHEN 'direcionamento_leitura' THEN
        -- [Direcionamento T1] parametros da leitura da proporcao: objeto {margem int 0..50, limiar 0..1, opcao4x boolean}; chave
        -- ausente = default implicito (nao recusa); chave desconhecida ou tipo errado = recusa.
        DECLARE
          v_dir text;
        BEGIN
          v_dir := public._dir_leitura_motivo(v_v);
          IF v_dir IS NOT NULL THEN
            RAISE EXCEPTION 'Parâmetros de leitura inválidos: %', v_dir USING ERRCODE = 'P0001';
          END IF;
        END;
      WHEN 'insumos_padrao' THEN
        -- [urg R2] lista "Insumos padrao" da loja (pre-preenche a secao Insumos do card INTERNO novo): lista obrigatoria, no
        -- maximo 20 itens (= limite do editor de insumos do card); item = objeto {etiqueta_id: uuid de etiquetas DA LOJA, cor_id:
        -- ausente/null/"" ou uuid de cores DA LOJA, consumo: numero JSON de 0 a 9999 com no maximo 4 casas decimais (=
        -- modelo_etiquetas.consumo numeric(10,4))}; sem par (insumo, cor) repetido (comparado ja normalizado). Itens conferidos na
        -- ordem; a 1a falha decide a mensagem (item N, 1-based). Mesma regra do espelho TS (fixture compartilhada
        -- tests/fixtures/insumos-padrao-casos.ts). A forma gravada sai da normalizacao (v_mn), antes da trava da linha.
        IF v_t <> 'array' THEN
          RAISE EXCEPTION 'Lista de insumos padrão inválida: precisa ser uma lista.' USING ERRCODE = 'P0001';
        END IF;
        IF jsonb_array_length(v_v) > 20 THEN
          RAISE EXCEPTION 'Lista de insumos padrão inválida: no máximo 20 insumos (veio %).', jsonb_array_length(v_v) USING ERRCODE = 'P0001';
        END IF;
        DECLARE
          v_ip_it jsonb;
          v_ip_i integer;
          v_ip_e text;
          v_ip_c text;
          v_ip_tc text;
          v_ip_par text[] := ARRAY[]::text[];
          v_ip_rep integer;
        BEGIN
          FOR v_ip_it, v_ip_i IN
            SELECT a.value, a.ord::integer FROM jsonb_array_elements(v_v) WITH ORDINALITY AS a(value, ord) ORDER BY a.ord
          LOOP
            IF jsonb_typeof(v_ip_it) IS DISTINCT FROM 'object' THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: formato inválido.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            -- insumo: texto no formato uuid (sem espacos), da loja
            v_ip_e := CASE WHEN jsonb_typeof(v_ip_it -> 'etiqueta_id') = 'string' THEN v_ip_it ->> 'etiqueta_id' END;
            IF v_ip_e IS NULL OR v_ip_e !~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$' THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: insumo não encontrado nesta loja.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            v_ip_e := v_ip_e::uuid::text;
            IF NOT EXISTS (SELECT 1 FROM public.etiquetas e WHERE e.id = v_ip_e::uuid AND e.tenant_id = v_tenant) THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: insumo não encontrado nesta loja.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            -- cor: ausente, null ou "" = sem cor; texto nao vazio = uuid de cores da loja; outro tipo = recusa
            v_ip_tc := jsonb_typeof(v_ip_it -> 'cor_id');
            v_ip_c := NULL;
            IF v_ip_tc = 'string' AND (v_ip_it ->> 'cor_id') <> '' THEN
              v_ip_c := v_ip_it ->> 'cor_id';
              IF v_ip_c !~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$' THEN
                RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: cor não encontrada nesta loja.', v_ip_i USING ERRCODE = 'P0001';
              END IF;
              v_ip_c := v_ip_c::uuid::text;
              IF NOT EXISTS (SELECT 1 FROM public.cores co WHERE co.id = v_ip_c::uuid AND co.tenant_id = v_tenant) THEN
                RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: cor não encontrada nesta loja.', v_ip_i USING ERRCODE = 'P0001';
              END IF;
            ELSIF v_ip_tc IS NOT NULL AND v_ip_tc NOT IN ('null', 'string') THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: cor não encontrada nesta loja.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            -- consumo: numero JSON (texto e recusado), 0..9999, no maximo 4 casas decimais
            IF jsonb_typeof(v_ip_it -> 'consumo') IS DISTINCT FROM 'number' THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: consumo precisa ser um número de 0 a 9999.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            IF (v_ip_it ->> 'consumo')::numeric < 0 OR (v_ip_it ->> 'consumo')::numeric > 9999 THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: consumo precisa ser um número de 0 a 9999.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            IF (v_ip_it ->> 'consumo')::numeric <> round((v_ip_it ->> 'consumo')::numeric, 4) THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: consumo com no máximo 4 casas decimais.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            v_ip_rep := array_position(v_ip_par, v_ip_e || '|' || coalesce(v_ip_c, ''));
            IF v_ip_rep IS NOT NULL THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: insumo e cor repetidos (já no item %).', v_ip_i, v_ip_rep USING ERRCODE = 'P0001';
            END IF;
            v_ip_par := v_ip_par || (v_ip_e || '|' || coalesce(v_ip_c, ''));
          END LOOP;
        END;
      ELSE
        -- revenda_campos, kanban_requisitos, kanban_requisitos_excecoes, revenda_kanban_requisitos, tab_labels,
        -- campos_editaveis: objeto obrigatório
        IF v_t = 'null' THEN
          RAISE EXCEPTION 'O campo "%" não pode ficar vazio.', v_k USING ERRCODE = 'P0001';
        ELSIF v_t <> 'object' THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
    END CASE;
  END LOOP;

  -- Nada a gravar: não cria linha nem trava nada.
  SELECT coalesce(array_agg(k ORDER BY k), ARRAY[]::text[]) INTO v_gravadas FROM jsonb_object_keys(v_m) AS j(k);
  IF cardinality(v_gravadas) = 0 THEN
    RETURN jsonb_build_object('gravadas', '[]'::jsonb, 'valores', '{}'::jsonb);
  END IF;

  -- Normalização única (usada no compare-and-set E no UPDATE): keywords com btrim; só espaços → null.
  v_mn := v_m;
  IF v_mn ? 'keywords' THEN
    v_mn := jsonb_set(v_mn, '{keywords}',
                      coalesce(to_jsonb(nullif(btrim(coalesce(v_m ->> 'keywords', '')), '')), 'null'::jsonb));
  END IF;

  -- [urg R2] insumos_padrao (ja validada no passo 3): [{etiqueta_id, cor_id, consumo}] na MESMA ordem, so essas 3 chaves; uuid
  -- canonico (minusculo); cor ausente/null/"" -> null; consumo numerico. Forma ESTAVEL: e a que fica gravada e a que os leitores da
  -- lista (criacao do card interno) recebem; o compare-and-set e o UPDATE usam esta.
  IF v_mn ? 'insumos_padrao' THEN
    v_mn := jsonb_set(v_mn, '{insumos_padrao}', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'etiqueta_id', (a.value ->> 'etiqueta_id')::uuid::text,
               'cor_id', CASE WHEN coalesce(a.value ->> 'cor_id', '') = '' THEN NULL ELSE (a.value ->> 'cor_id')::uuid::text END,
               'consumo', (a.value ->> 'consumo')::numeric) ORDER BY a.ord)
        FROM jsonb_array_elements(v_m -> 'insumos_padrao') WITH ORDINALITY AS a(value, ord)), '[]'::jsonb));
  END IF;

  -- 4. Trava a linha da loja PRIMEIRO; só se não existe, cria (defaults) e relê travada
  SELECT to_jsonb(tc) INTO v_row FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant FOR UPDATE;
  IF v_row IS NULL THEN
    INSERT INTO public.tenant_config (tenant_id) VALUES (v_tenant) ON CONFLICT (tenant_id) DO NOTHING;
    GET DIAGNOSTICS v_criada = ROW_COUNT;
    SELECT to_jsonb(tc) INTO v_row FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant FOR UPDATE;
    IF v_row IS NULL THEN
      RAISE EXCEPTION 'conflito_versao: config_loja' USING ERRCODE = 'P0409', DETAIL = array_to_string(v_gravadas, ',');
    END IF;
  END IF;

  -- 5. Chave do kanban automático: quem mexe no kanban tem de saber em que estado a chave estava
  IF v_m ?| c_kanban THEN
    IF _chave_kanban_esperada IS NULL THEN
      RAISE EXCEPTION 'Recarregue a página antes de salvar o Kanban (estado da chave do Kanban automático não informado).'
        USING ERRCODE = 'P0001';
    END IF;
    IF _chave_kanban_esperada IS DISTINCT FROM coalesce((v_row ->> 'kanban_automatico')::boolean, false) THEN
      RAISE EXCEPTION 'chave_kanban_mudou: a chave do kanban mudou' USING ERRCODE = 'P0409';
    END IF;
  END IF;

  -- 6. Compare-and-set por coluna (linha recém-criada não tem o que comparar); convergido = contra o valor NORMALIZADO
  IF v_criada = 0 THEN
    FOREACH v_k IN ARRAY v_gravadas LOOP
      IF coalesce(v_row -> v_k, 'null'::jsonb) IS DISTINCT FROM coalesce(_base -> v_k, 'null'::jsonb)
         AND coalesce(v_row -> v_k, 'null'::jsonb) IS DISTINCT FROM coalesce(v_mn -> v_k, 'null'::jsonb) THEN
        v_conf := v_conf || v_k;
      END IF;
    END LOOP;
    IF cardinality(v_conf) > 0 THEN
      RAISE EXCEPTION 'conflito_versao: config_loja' USING ERRCODE = 'P0409', DETAIL = array_to_string(v_conf, ',');
    END IF;
  END IF;

  -- 7. UPDATE estático: só as colunas enviadas mudam (as demais ficam como estão)
  UPDATE public.tenant_config SET
    timezone = CASE WHEN v_m ? 'timezone' THEN v_m ->> 'timezone' ELSE timezone END,
    modo_baixa_estoque = CASE WHEN v_m ? 'modo_baixa_estoque' THEN v_m ->> 'modo_baixa_estoque' ELSE modo_baixa_estoque END,
    modo_oc_rolo = CASE WHEN v_m ? 'modo_oc_rolo' THEN v_m ->> 'modo_oc_rolo' ELSE modo_oc_rolo END,
    explosao_envio_status = CASE WHEN v_m ? 'explosao_envio_status' THEN v_m ->> 'explosao_envio_status'
                                 ELSE explosao_envio_status END,
    ref_exibir_status = CASE WHEN v_m ? 'ref_exibir_status' THEN v_m ->> 'ref_exibir_status' ELSE ref_exibir_status END,
    markup_analise_faixa = CASE WHEN v_m ? 'markup_analise_faixa' THEN (v_m ->> 'markup_analise_faixa')::boolean
                                ELSE markup_analise_faixa END,
    leadtime = CASE WHEN v_m ? 'leadtime' THEN nullif(v_m -> 'leadtime', 'null'::jsonb) ELSE leadtime END,
    pcp_etapas = CASE WHEN v_m ? 'pcp_etapas' THEN nullif(v_m -> 'pcp_etapas', 'null'::jsonb) ELSE pcp_etapas END,
    revenda_campos = CASE WHEN v_m ? 'revenda_campos' THEN v_m -> 'revenda_campos' ELSE revenda_campos END,
    ref_config = CASE WHEN v_m ? 'ref_config' THEN nullif(v_m -> 'ref_config', 'null'::jsonb) ELSE ref_config END,
    keywords = CASE WHEN v_m ? 'keywords' THEN v_mn ->> 'keywords' ELSE keywords END,
    status_kanban = CASE WHEN v_m ? 'status_kanban' THEN nullif(v_m -> 'status_kanban', 'null'::jsonb)
                         ELSE status_kanban END,
    kanban_requisitos = CASE WHEN v_m ? 'kanban_requisitos' THEN v_m -> 'kanban_requisitos' ELSE kanban_requisitos END,
    kanban_requisitos_excecoes = CASE WHEN v_m ? 'kanban_requisitos_excecoes' THEN v_m -> 'kanban_requisitos_excecoes'
                                      ELSE kanban_requisitos_excecoes END,
    revenda_kanban_colunas = CASE WHEN v_m ? 'revenda_kanban_colunas' THEN v_m -> 'revenda_kanban_colunas'
                                  ELSE revenda_kanban_colunas END,
    revenda_kanban_requisitos = CASE WHEN v_m ? 'revenda_kanban_requisitos' THEN v_m -> 'revenda_kanban_requisitos'
                                     ELSE revenda_kanban_requisitos END,
    tab_labels = CASE WHEN v_m ? 'tab_labels' THEN v_m -> 'tab_labels' ELSE tab_labels END,
    campos_editaveis = CASE WHEN v_m ? 'campos_editaveis' THEN v_m -> 'campos_editaveis' ELSE campos_editaveis END,
    insumos_padrao = CASE WHEN v_m ? 'insumos_padrao' THEN v_mn -> 'insumos_padrao' ELSE insumos_padrao END,
    aprovar_custo_auto_por_versao = CASE WHEN v_m ? 'aprovar_custo_auto_por_versao'
                                         THEN v_m ->> 'aprovar_custo_auto_por_versao'
                                         ELSE aprovar_custo_auto_por_versao END,
    plan_tecido_oc_bloqueia_lancado = CASE WHEN v_m ? 'plan_tecido_oc_bloqueia_lancado'
                                           THEN (v_m ->> 'plan_tecido_oc_bloqueia_lancado')::boolean
                                           ELSE plan_tecido_oc_bloqueia_lancado END,
    explosao_requisitos = CASE WHEN v_m ? 'explosao_requisitos' THEN v_m -> 'explosao_requisitos' ELSE explosao_requisitos END,
    etapas_pl_kanban = CASE WHEN v_m ? 'etapas_pl_kanban' THEN v_m -> 'etapas_pl_kanban' ELSE etapas_pl_kanban END,
    etapas_pl_requisitos = CASE WHEN v_m ? 'etapas_pl_requisitos' THEN v_m -> 'etapas_pl_requisitos' ELSE etapas_pl_requisitos END,
    etapas_pl_automatico = CASE WHEN v_m ? 'etapas_pl_automatico' THEN (v_m ->> 'etapas_pl_automatico')::boolean ELSE etapas_pl_automatico END,
    etapas_pl_aba_peca_teste_status = CASE WHEN v_m ? 'etapas_pl_aba_peca_teste_status' THEN nullif(v_m ->> 'etapas_pl_aba_peca_teste_status','') ELSE etapas_pl_aba_peca_teste_status END,
    markup_modo = CASE WHEN v_m ? 'markup_modo' THEN v_m ->> 'markup_modo' ELSE markup_modo END,
    direcionamento_regras = CASE WHEN v_m ? 'direcionamento_regras' THEN v_m -> 'direcionamento_regras' ELSE direcionamento_regras END,
    direcionamento_leitura = CASE WHEN v_m ? 'direcionamento_leitura' THEN v_m -> 'direcionamento_leitura' ELSE direcionamento_leitura END
  WHERE tenant_id = v_tenant
  RETURNING to_jsonb(tenant_config.*) INTO v_new;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 OR v_new IS NULL THEN
    RAISE EXCEPTION 'conflito_versao: config_loja' USING ERRCODE = 'P0409', DETAIL = array_to_string(v_gravadas, ',');
  END IF;

  -- 7b. leves L3 kanban #21 (P-211 A): a etapa de revelar a REF veio no Salvar -> revela JA, na MESMA transacao, as REFs
  -- que a etapa gravada libera (a tela mostrou antes a previa "N REFs serao reveladas (nao voltam)" pela RPC so-leitura
  -- ref_previa_revelar, com o MESMO helper). Mesmo caminho de revelar do motor (_kanban_aplicar revela_ref: ref vazia +
  -- ref_auto preenchida -> ref = ref_auto) e mesmo gate do fn_modelo_ref_auto (_kanban_status_gate). Reprovado (Dev OU
  -- Planejamento) NUNCA revela aqui; card travado pela Integracao (ref_sku) fica de fora e e contado (fix round 1, A1/B4).
  IF v_m ? 'ref_exibir_status' THEN
    UPDATE public.modelos m
       SET ref = m.ref_auto
      FROM public._ref_revelar_candidatos(v_tenant, v_new ->> 'ref_exibir_status') c
     WHERE m.id = c.modelo_id
       AND NOT c.travada
       AND m.tenant_id = v_tenant
       AND coalesce(m.ref, '') = ''
       AND coalesce(m.ref_auto, '') <> '';
    GET DIAGNOSTICS v_reveladas = ROW_COUNT;
    SELECT count(*)::integer INTO v_travadas
      FROM public._ref_revelar_candidatos(v_tenant, v_new ->> 'ref_exibir_status') c
     WHERE c.travada;
  END IF;

  -- 8. Retorno: valores pós-gatilhos SÓ das colunas gravadas (+ quantas REFs o 7b revelou / deixou travadas)
  SELECT jsonb_object_agg(k, v_new -> k) INTO v_valores FROM unnest(v_gravadas) AS u(k);
  RETURN jsonb_build_object('gravadas', to_jsonb(v_gravadas), 'valores', coalesce(v_valores, '{}'::jsonb),
                            'refs_reveladas', v_reveladas, 'refs_travadas_integracao', v_travadas);
END
$function$;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))) IS DISTINCT FROM 'b8a42330d722be4bee5601be04b6507b' THEN
    RAISE EXCEPTION 'direcionamento_regras: pos-condicao falhou em salvar_config_loja (esperado b8a42330d722be4bee5601be04b6507b)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)') AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,authenticated=X/postgres}'
                   AND p.prosecdef AND p.provolatile = 'v' AND coalesce(array_to_string(p.proconfig, '|'), '') = 'search_path=public')
     OR has_function_privilege('anon', 'public.salvar_config_loja(uuid,jsonb,jsonb,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'direcionamento_regras: pos-condicao falhou na ACL/secdef/search_path/volatilidade de salvar_config_loja' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.tenant_config'::regclass AND NOT a.attisdropped AND a.atttypid = 'jsonb'::regtype AND a.attnotnull
         AND ((a.attname = 'direcionamento_regras' AND pg_get_expr(d.adbin, d.adrelid) = '''[]''::jsonb')
           OR (a.attname = 'direcionamento_leitura' AND pg_get_expr(d.adbin, d.adrelid) = '''{}''::jsonb'))) <> 2
     OR NOT has_column_privilege('authenticated', 'public.tenant_config', 'direcionamento_regras', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.tenant_config', 'direcionamento_leitura', 'SELECT')
     OR has_column_privilege('anon', 'public.tenant_config', 'direcionamento_regras', 'SELECT')
     OR has_column_privilege('anon', 'public.tenant_config', 'direcionamento_leitura', 'SELECT') THEN
    RAISE EXCEPTION 'direcionamento_regras: pos-condicao falhou nas colunas de tenant_config' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname IN ('_dir_regras_motivo', '_dir_conds_motivo', '_dir_leitura_motivo', '_dir_numeros_motivo')) <> 4
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname IN ('_dir_regras_motivo', '_dir_conds_motivo', '_dir_leitura_motivo', '_dir_numeros_motivo')
                   AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))) THEN
    RAISE EXCEPTION 'direcionamento_regras: pos-condicao falhou nos helpers de validacao (4 funcoes, sem EXECUTE para anon/authenticated)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
