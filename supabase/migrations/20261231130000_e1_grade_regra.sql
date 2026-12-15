-- E1 - grade unica do card, T1 (BANCO): a CONTA UNICA da grade, o "fora da proporcao" e o forro automatico (frente E1).
-- Desenho: docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md (5.1) - plano: docs/superpowers/plans/2026-12-15-e1-grade-unica.md (T1, R1).
-- GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b1.py (nunca editar a mao).
--
-- O QUE MUDA (6 funcoes NOVAS; nada existente muda; nenhum dado, tabela, gatilho, policy ou coluna; todas INVOKER, search_path=public, EXECUTE so
-- service_role - REVOKE de PUBLIC, anon e authenticated):
--   1) public._e1_tamanhos_loja(_tenant uuid) RETURNS text[]  (STABLE)  grade da loja na ordem gravada; nulo/vazio = o padrao do front
--   2) public._e1_peso_tamanho(_proporcoes jsonb, _t text) RETURNS numeric  (IMMUTABLE)  espelho de proporcaoDoTamanho (>= 0)
--   3) public._e1_pesos(_proporcoes jsonb, _tamanhos text[], _tamanho_tipo text) RETURNS jsonb  (IMMUTABLE)  pesos da conta (R1: soma 0 = lado do Tamanho em)
--   4) public._e1_destrinchar(_total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text) RETURNS jsonb  (IMMUTABLE)  a CONTA UNICA
--      (maior resto sobre public._split_maior_resto, que NAO muda)
--   5) public._e1_fora_da_proporcao(_grades jsonb, _total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text) RETURNS boolean  (IMMUTABLE)
--   6) public._e1_atende_auto(_t1 jsonb, _bloco jsonb) RETURNS jsonb  (IMMUTABLE)  espelho de atendimentoDoBloco (forro automatico pela cor base)
--   Quem chama hoje: ninguem (funcoes novas; a T2 em diante as usa). A mesma fixture roda no SQL (tests/integration/e1-grade-regra.test.ts) e no TS (T7/T9).
--
-- DEPLOY: banco ANTES do site (nada no site chama estas funcoes ainda; ordem do kit: 130000 -> 140000 -> 150000 -> 160000 -> SITE -> correcao -> 180000).
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS: SO catalogo (6 CREATE FUNCTION + ACL). Nenhuma trava de tabela de public, nada em auth/storage/realtime. lock_timeout 1500ms: 55P03 ou 40P01
-- = nada mudou, rodar de novo. Qualquer hora.
-- Idempotente: a guarda aceita as 6 funcoes AUSENTES (1a vez) ou TODAS no texto DEPOIS (reaplicacao); qualquer outro estado (so parte das 6 funcoes;
-- texto diferente; dependencia mexida por outra frente) = P0001 e1_dep e nada muda.
-- COLLATION: o desempate do maior resto ordena a CHAVE do tamanho pelo collation do banco; o TS ordena por code unit. Para as chaves reais da loja
-- (grade + proporcoes) a ordem e a mesma (provado em tests/integration/e1-grade-regra.test.ts); Passo 0 do kit: datcollate/datlocprovider = en_US.UTF-8 / i.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._e1_tamanhos_loja(uuid)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 632c4eccc4624e3ab65946b70110f16e
--   public._e1_peso_tamanho(jsonb,text)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS f2dece7f4e6ba9a7210c6e27e5f09433
--   public._e1_pesos(jsonb,text[],text)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 6327b8144f1a61de94f9e86812582490
--   public._e1_destrinchar(integer,jsonb,text[],text)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 32ee7f8c4ca0441c36a48855cfe21f1a
--   public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 203f68c8dec6e1c0655571d7e9cfde03
--   public._e1_atende_auto(jsonb,jsonb)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 3823a1cc954f56ee862796d2054fe7fa
--   dependencias (md5 COMPLETO exigido pela guarda; o que as funcoes chamam):
--     public._split_maior_resto(integer,jsonb)   29e39014e3c099a2235452c9b8051524   - maior resto (Hamilton): fracao desc, chave asc; NAO e alterada
--     public._sku_tamanho_lados(text)   5954698fe3c871589a3bbef15b638838   - lados numero/letra de um tamanho (espelho de parseTamanho)
--     public.tenant_config (colunas id, tenant_id, created_at, tamanhos_grade)   - lidas por _e1_tamanhos_loja (a guarda exige a EXISTENCIA)
-- ====================================================================================
-- Volta (LIFO): SITE -> supabase/rollback/20261231130000_e1_grade_regra_down.sql (DROP das 6 funcoes; nenhum dado a perder) DEPOIS dos _down das
-- migrations seguintes da frente (180000 -> 160000 -> 150000 -> 140000), que usam estas funcoes. Nenhum inverso antigo guarda estas funcoes (sao novas).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias no texto COMPLETO (md5) e colunas lidas; as 6 funcoes novas todas ausentes ou todas no DEPOIS
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
  v_ausentes integer := 0;
  v_depois integer := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._split_maior_resto(integer,jsonb)', '29e39014e3c099a2235452c9b8051524'),
      ('public._sku_tamanho_lados(text)', '5954698fe3c871589a3bbef15b638838')
    ) AS f(sig, esperado)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado THEN
      RAISE EXCEPTION 'e1_dep: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_attribute
       WHERE attrelid = to_regclass('public.tenant_config') AND NOT attisdropped AND attname IN ('id', 'tenant_id', 'created_at', 'tamanhos_grade')) <> 4 THEN
    RAISE EXCEPTION 'e1_dep: tenant_config sem alguma das colunas lidas (id, tenant_id, created_at, tamanhos_grade)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_tamanhos_loja(uuid)', '632c4eccc4624e3ab65946b70110f16e'),
      ('public._e1_peso_tamanho(jsonb,text)', 'f2dece7f4e6ba9a7210c6e27e5f09433'),
      ('public._e1_pesos(jsonb,text[],text)', '6327b8144f1a61de94f9e86812582490'),
      ('public._e1_destrinchar(integer,jsonb,text[],text)', '32ee7f8c4ca0441c36a48855cfe21f1a'),
      ('public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)', '203f68c8dec6e1c0655571d7e9cfde03'),
      ('public._e1_atende_auto(jsonb,jsonb)', '3823a1cc954f56ee862796d2054fe7fa')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NULL THEN
      v_ausentes := v_ausentes + 1;
    ELSIF v = r.depois THEN
      v_depois := v_depois + 1;
    ELSE
      RAISE EXCEPTION 'e1_dep: % com texto inesperado (md5 %) - ja existe com outro texto; nao sobrescrevo', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT (v_ausentes = 6 OR v_depois = 6) THEN
    RAISE EXCEPTION 'e1_dep: estado misto (so parte das 6 funcoes existe) - confira antes de aplicar' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) AS 6 FUNCOES (na ordem de dependencia)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._e1_tamanhos_loja(_tenant uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_raw jsonb;
  v_out text[];
BEGIN
  -- Grade de tamanhos da LOJA, na ordem gravada em tenant_config.tamanhos_grade. Espelho do hook do front (useFichaDados.ts:33 e :345-348): nulo,
  -- vazio ou que nao e lista = o padrao 34|PPP .. 44|GG; elemento texto = ele mesmo; elemento objeto = nome, senao label, senao o texto do elemento.
  -- Roda com os privilegios de quem chama (INVOKER): quem a chama de dentro de uma funcao do servidor (DEFINER) le tenant_config como o dono.
  SELECT tc.tamanhos_grade INTO v_raw
    FROM public.tenant_config tc
   WHERE tc.tenant_id = _tenant
   ORDER BY tc.created_at NULLS LAST, tc.id
   LIMIT 1;
  IF jsonb_typeof(v_raw) = 'array' AND jsonb_array_length(v_raw) > 0 THEN
    SELECT array_agg(
             CASE jsonb_typeof(a.e)
               WHEN 'string' THEN a.e #>> '{}'
               WHEN 'object' THEN coalesce(a.e ->> 'nome', a.e ->> 'label', a.e::text)
               ELSE a.e::text
             END
             ORDER BY a.n)
      INTO v_out
      FROM jsonb_array_elements(v_raw) WITH ORDINALITY AS a(e, n);
    RETURN v_out;
  END IF;
  RETURN ARRAY['34|PPP', '36|PP', '38|P', '40|M', '42|G', '44|GG']::text[];
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_peso_tamanho(_proporcoes jsonb, _t text)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_raw jsonb;
  v_num text;
  v_let text;
  v_txt text;
BEGIN
  -- Peso (proporcao) de UM tamanho: espelho de proporcaoDoTamanho (src/lib/distribuicao-produto.ts:38). Ordem: chave CHEIA ("34|PPP") -> so-LETRA
  -- ("PPP") -> so-NUMERO ("34"). A 1a chave que EXISTE decide, mesmo com valor 0 ou nulo (nao cai na seguinte: tem(prop, k) do TS). Lados do tamanho
  -- pelo _sku_tamanho_lados (espelho byte a byte de parseTamanho). Valor: numero >= 0; texto numerico idem; qualquer outra coisa = 0 (Number(x) || 0).
  IF jsonb_typeof(_proporcoes) IS DISTINCT FROM 'object' OR _t IS NULL THEN
    RETURN 0;
  END IF;
  IF jsonb_exists(_proporcoes, _t) THEN
    v_raw := _proporcoes -> _t;
  ELSE
    SELECT l.numero, l.letra INTO v_num, v_let FROM public._sku_tamanho_lados(_t) AS l;
    IF v_let IS NOT NULL AND jsonb_exists(_proporcoes, v_let) THEN
      v_raw := _proporcoes -> v_let;
    ELSIF v_num IS NOT NULL AND jsonb_exists(_proporcoes, v_num) THEN
      v_raw := _proporcoes -> v_num;
    ELSE
      RETURN 0;
    END IF;
  END IF;
  IF jsonb_typeof(v_raw) = 'number' THEN
    RETURN greatest((v_raw #>> '{}')::numeric, 0);
  ELSIF jsonb_typeof(v_raw) = 'string' THEN
    v_txt := btrim(v_raw #>> '{}', E' \t\r\n');
    IF v_txt ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN
      RETURN greatest(v_txt::numeric, 0);
    END IF;
  END IF;
  RETURN 0;
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_pesos(_proporcoes jsonb, _tamanhos text[], _tamanho_tipo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_t text;
  v_p numeric;
  v_soma numeric := 0;
  v_pesos jsonb := '{}'::jsonb;
  v_numero boolean := (_tamanho_tipo IS NOT DISTINCT FROM 'numero');
  v_lado boolean;
  v_algum boolean := false;
BEGIN
  -- Pesos da conta unica (R1 do plano E1): {tamanho: peso} para TODO tamanho da grade da loja (os de peso 0 tambem). A soma e feita SO sobre os
  -- tamanhos da lista (proporcao em chave fora da grade nao conta). Soma > 0: o peso de proporcaoDoTamanho. Soma = 0 ("sem proporcao"): peso 1 so nos
  -- tamanhos do lado do "Tamanho em" (tamanhosDoTipo(grade, tipoDoProduto(tipo)): 'numero' = os que tem lado numero, qualquer outro = os que tem lado
  -- letra; se nenhum item tem o lado, TODOS pesam 1) e 0 nos demais. Nunca devolve um mapa todo zerado quando a lista tem tamanho (o split degenerado
  -- do _split_maior_resto reparte igual entre TODAS as chaves e quebraria a regra).
  IF _tamanhos IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;
  FOREACH v_t IN ARRAY _tamanhos LOOP
    CONTINUE WHEN v_t IS NULL;
    v_p := public._e1_peso_tamanho(_proporcoes, v_t);
    v_pesos := v_pesos || jsonb_build_object(v_t, v_p);
    v_soma := v_soma + v_p;
  END LOOP;
  IF v_soma > 0 THEN
    RETURN v_pesos;
  END IF;
  FOREACH v_t IN ARRAY _tamanhos LOOP
    CONTINUE WHEN v_t IS NULL;
    SELECT CASE WHEN v_numero THEN l.numero IS NOT NULL ELSE l.letra IS NOT NULL END INTO v_lado FROM public._sku_tamanho_lados(v_t) AS l;
    IF v_lado THEN
      v_algum := true;
    END IF;
  END LOOP;
  FOREACH v_t IN ARRAY _tamanhos LOOP
    CONTINUE WHEN v_t IS NULL;
    SELECT CASE WHEN v_numero THEN l.numero IS NOT NULL ELSE l.letra IS NOT NULL END INTO v_lado FROM public._sku_tamanho_lados(v_t) AS l;
    v_pesos := v_pesos || jsonb_build_object(v_t, CASE WHEN v_lado OR NOT v_algum THEN 1 ELSE 0 END);
  END LOOP;
  RETURN v_pesos;
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_destrinchar(_total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- CONTA UNICA da grade: destrincha `_total` pecas pelos pesos de _e1_pesos, no metodo do maior resto (fracao desc, depois chave asc) do
  -- _split_maior_resto (que NAO muda). total <= 0 ou nulo = {}. O resultado traz TODOS os tamanhos da loja (os de peso 0 com 0) e fecha com o total.
  -- Mesmo desempate no TS (splitMaiorResto, T7): a chave ordena pelo collation do banco; as chaves reais ordenam igual a COLLATE "C" (prova no teste).
  IF coalesce(_total, 0) <= 0 THEN
    RETURN '{}'::jsonb;
  END IF;
  RETURN public._split_maior_resto(_total, public._e1_pesos(_proporcoes, _tamanhos, _tamanho_tipo));
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_fora_da_proporcao(_grades jsonb, _total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_dest jsonb;
  v_grav jsonb := '{}'::jsonb;
BEGIN
  -- "Fora da proporcao": total > 0 E o mapa GRAVADO difere do que a conta unica (_e1_destrinchar) da. Compara sobre a UNIAO das chaves, tamanho
  -- ausente = 0 dos dois lados; o gravado e lido como inteiro >= 0 (numero arredondado; texto numerico idem; o resto = 0, como inteiro() do TS).
  -- Gravado nulo ou que nao e objeto = nada gravado; peca gravada em tamanho que a conta nao usa tambem e "fora". total <= 0 ou nulo = nunca fora.
  IF coalesce(_total, 0) <= 0 THEN
    RETURN false;
  END IF;
  v_dest := public._e1_destrinchar(_total, _proporcoes, _tamanhos, _tamanho_tipo);
  IF jsonb_typeof(_grades) = 'object' THEN
    SELECT coalesce(jsonb_object_agg(e.key,
             CASE jsonb_typeof(e.value)
               WHEN 'number' THEN greatest(round((e.value #>> '{}')::numeric), 0)
               WHEN 'string' THEN
                 CASE WHEN btrim(e.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$'
                      THEN greatest(round(btrim(e.value #>> '{}', E' \t\r\n')::numeric), 0)
                      ELSE 0 END
               ELSE 0
             END), '{}'::jsonb)
      INTO v_grav
      FROM jsonb_each(_grades) AS e;
  END IF;
  RETURN EXISTS (
    SELECT 1
      FROM (SELECT k FROM jsonb_object_keys(v_dest) AS k UNION SELECT k FROM jsonb_object_keys(v_grav) AS k) AS u
     WHERE coalesce((v_grav ->> u.k)::numeric, 0) <> coalesce((v_dest ->> u.k)::numeric, 0)
  );
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_atende_auto(_t1 jsonb, _bloco jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_t1 jsonb := CASE WHEN jsonb_typeof(_t1) = 'array' THEN _t1 ELSE '[]'::jsonb END;
  v_bl jsonb := CASE WHEN jsonb_typeof(_bloco) = 'array' THEN _bloco ELSE '[]'::jsonb END;
  v_serv jsonb := '{}'::jsonb;
  v_manual text[] := '{}'::text[];
  v_out jsonb := '{}'::jsonb;
  b jsonb;
  v jsonb;
  a jsonb;
  kb text;
  kt text;
  ka text;
  v_cor text;
  v_resto text;
BEGIN
  -- Espelho SQL de atendimentoDoBloco (src/lib/plan-tecido/atendimento.ts:34): "atende a" de UM bloco (forro/Tecido 2...) sobre as cores do Tecido 1.
  --   _t1    = [{k, cor_id}] na ordem do T1 (opcional por elemento: cor_apelido_id, so para re-casar chave "plan:cor|apelido");
  --   _bloco = [{k, cor_id, atende: [k] | null}] na ordem do bloco; `atende` que e LISTA (mesmo vazia) = escolha a mao.
  -- Devolve {"<k do bloco>": ["<k do T1>", ...]} (TODA cor do bloco aparece; a lista sai na ordem do T1). Regra: (1) as listas a mao, na ordem das
  -- cores do bloco, vencem (a 1a que pede uma cor do T1 leva; chave que nao e do T1 e ignorada, salvo "plan:cor|apelido", re-casada por cor + apelido);
  -- (2) cor do bloco SEM lista a mao e com cor_id atende as cores do T1 de MESMA cor base ainda livres; (3) cada cor do T1 e servida por no maximo 1.
  -- (1) listas a mao
  FOR b IN SELECT x.e FROM jsonb_array_elements(v_bl) WITH ORDINALITY AS x(e, n) ORDER BY x.n LOOP
    kb := b ->> 'k';
    CONTINUE WHEN kb IS NULL;
    v_out := v_out || jsonb_build_object(kb, '[]'::jsonb);
    CONTINUE WHEN jsonb_typeof(b -> 'atende') IS DISTINCT FROM 'array';
    v_manual := v_manual || kb;
    FOR a IN SELECT y.e FROM jsonb_array_elements(b -> 'atende') WITH ORDINALITY AS y(e, n) ORDER BY y.n LOOP
      ka := CASE jsonb_typeof(a) WHEN 'string' THEN a #>> '{}' WHEN 'number' THEN a::text ELSE NULL END;
      CONTINUE WHEN ka IS NULL;
      kt := NULL;
      SELECT t.e ->> 'k' INTO kt
        FROM jsonb_array_elements(v_t1) WITH ORDINALITY AS t(e, n)
       WHERE t.e ->> 'k' = ka
       ORDER BY t.n LIMIT 1;
      IF kt IS NULL AND left(ka, 5) = 'plan:' THEN
        v_resto := substr(ka, 6);
        SELECT t.e ->> 'k' INTO kt
          FROM jsonb_array_elements(v_t1) WITH ORDINALITY AS t(e, n)
         WHERE t.e ->> 'k' IS NOT NULL
           AND coalesce(t.e ->> 'cor_id', '') = split_part(v_resto, '|', 1)
           AND coalesce(t.e ->> 'cor_apelido_id', '') = split_part(v_resto, '|', 2)
         ORDER BY t.n LIMIT 1;
      END IF;
      IF kt IS NOT NULL AND kt <> '' AND NOT jsonb_exists(v_serv, kt) THEN
        v_serv := v_serv || jsonb_build_object(kt, kb);
      END IF;
    END LOOP;
  END LOOP;
  -- (2) automatico pela cor base
  FOR b IN SELECT x.e FROM jsonb_array_elements(v_bl) WITH ORDINALITY AS x(e, n) ORDER BY x.n LOOP
    kb := b ->> 'k';
    v_cor := nullif(b ->> 'cor_id', '');
    CONTINUE WHEN kb IS NULL OR kb = ANY (v_manual) OR v_cor IS NULL;
    FOR v IN SELECT t.e FROM jsonb_array_elements(v_t1) WITH ORDINALITY AS t(e, n) ORDER BY t.n LOOP
      kt := v ->> 'k';
      IF kt IS NOT NULL AND kt <> '' AND NOT jsonb_exists(v_serv, kt) AND nullif(v ->> 'cor_id', '') = v_cor THEN
        v_serv := v_serv || jsonb_build_object(kt, kb);
      END IF;
    END LOOP;
  END LOOP;
  -- (3) resultado por cor do bloco, na ordem do T1
  FOR v IN SELECT t.e FROM jsonb_array_elements(v_t1) WITH ORDINALITY AS t(e, n) ORDER BY t.n LOOP
    kt := v ->> 'k';
    CONTINUE WHEN kt IS NULL;
    kb := v_serv ->> kt;
    IF kb IS NOT NULL THEN
      v_out := jsonb_set(v_out, ARRAY[kb], (v_out -> kb) || to_jsonb(kt));
    END IF;
  END LOOP;
  RETURN v_out;
END
$function$;

-- ======================================================================================================================================
-- 2) ACL (REVOKE dos 3 + GRANT service_role)
-- ======================================================================================================================================
REVOKE ALL ON FUNCTION public._e1_tamanhos_loja(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_tamanhos_loja(uuid) TO service_role;
REVOKE ALL ON FUNCTION public._e1_peso_tamanho(jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_peso_tamanho(jsonb,text) TO service_role;
REVOKE ALL ON FUNCTION public._e1_pesos(jsonb,text[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_pesos(jsonb,text[],text) TO service_role;
REVOKE ALL ON FUNCTION public._e1_destrinchar(integer,jsonb,text[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_destrinchar(integer,jsonb,text[],text) TO service_role;
REVOKE ALL ON FUNCTION public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text) TO service_role;
REVOKE ALL ON FUNCTION public._e1_atende_auto(jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_atende_auto(jsonb,jsonb) TO service_role;

-- ======================================================================================================================================
-- 3) POS-CONDICOES: md5 DEPOIS, ACL exata (ordem normalizada), atributos, 1 assinatura de cada, privilegios de verdade
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_tamanhos_loja(uuid)', '632c4eccc4624e3ab65946b70110f16e', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 's', 'text[]'),
      ('public._e1_peso_tamanho(jsonb,text)', 'f2dece7f4e6ba9a7210c6e27e5f09433', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'i', 'numeric'),
      ('public._e1_pesos(jsonb,text[],text)', '6327b8144f1a61de94f9e86812582490', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'i', 'jsonb'),
      ('public._e1_destrinchar(integer,jsonb,text[],text)', '32ee7f8c4ca0441c36a48855cfe21f1a', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'i', 'jsonb'),
      ('public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)', '203f68c8dec6e1c0655571d7e9cfde03', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'i', 'boolean'),
      ('public._e1_atende_auto(jsonb,jsonb)', '3823a1cc954f56ee862796d2054fe7fa', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'i', 'jsonb')
    ) AS f(sig, md5esp, acl, vol, ret)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'e1_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = r.acl
         AND NOT p.prosecdef AND p.provolatile::text = r.vol AND p.proconfig = ARRAY['search_path=public']
         AND p.prorettype::regtype::text = r.ret
    ) THEN
      RAISE EXCEPTION 'e1_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'e1_pos: privilegios de EXECUTE de % fora do esperado (so service_role)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace
         AND p.proname IN ('_e1_tamanhos_loja', '_e1_peso_tamanho', '_e1_pesos', '_e1_destrinchar', '_e1_fora_da_proporcao', '_e1_atende_auto')) <> 6 THEN
    RAISE EXCEPTION 'e1_pos: sobrecarga inesperada de alguma das 6 funcoes _e1_*' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
