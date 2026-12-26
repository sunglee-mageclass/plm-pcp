-- E2: GRADE DO PRODUTO ACABADO/IMPORTADO <-> CARD EM MAO DUPLA (Deploy E, parte d) - Tarefa 1: BASE de leitura e a trava unica.
-- O QUE FAZ: cria 7 funcoes internas (nenhuma tabela, nenhuma coluna, nenhum gatilho, nenhum dado muda; nenhuma funcao existente e redefinida):
--   1) _grade_comprado_produto_do_card(modelo) -> (familia 'pa'|'pi', produto_id); 0 linhas = card sem produto.
--   2) _grade_comprado_dono(familia, produto) -> jsonb {estado real|oc|livre, oc_id, oc_numero, item_id, modelo_id, custo_fechado, lacrado}.
--      real = item recebido OU controle de qualidade do card confirmado (status = 'confirmado', Ruling P-5: a grade real e o topo da hierarquia); oc = item existe e nao
--      recebido; senao livre. Com item, oc_id/oc_numero/item_id vem do item mesmo quando o estado e real pelo controle de qualidade; sem item ficam nulos.
--   3) _grade_comprado_canon(grades) e _grade_comprado_prop_canon(proporcao): formas canonicas para comparar (so tamanho com inteiro > 0, fracao arredondada
--      como no card; so chave com peso > 0).
--   4) _grade_comprado_confere(grupo, proporcao, linhas): P0001 'grade_fora_proporcao: v<n> esperado <json>' na 1a linha com soma > 0 fora da proporcao
--      (a esperada sai da proporcao canonica; proporcao sem peso positivo conta como vazia e o esperado e {}). Acessorio sempre passa.
--   5) _grade_comprado_linhas_do_produto(familia, produto) -> [{variante_numero, grades}] das cores com qtd > 0; P0001 'grade_sem_proporcao' se nao-acessorio sem proporcao.
--   6) _grade_comprado_travar(cards, familia, produtos): a ordem unica de travas (advisory do card -> advisory do CAD -> card FOR UPDATE -> produto FOR UPDATE, cada grupo em
--      ordem de id). Com JWT, ANTES de travar, recusa 42501 'grade_comprado_sem_posse' id de card ou produto que nao e da loja do usuario (ou nao existe); sem JWT (kit) nao confere.
-- TRAVAS / JANELA: so CREATE OR REPLACE FUNCTION (sem trava de tabela). Qualquer horario; banco ANTES do site.
-- VOLTA: _down (supabase/rollback/20261231999710_e2_grade_base_down.sql) nao tem o que devolver (so confere); _down_drop apaga as 7 funcoes (exige SET app.confirmo_apagar_e2_grade='sim')
--   e recusa enquanto outra funcao de public citar alguma delas (as tarefas seguintes da frente usam estas 7: volta LIFO).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._grade_comprado_produto_do_card(uuid)                  DEPOIS fb670e69d4b8a7079b936f185d25486a
--   public._grade_comprado_dono(text,uuid)                        DEPOIS 03b53cc325a82bf94da070af5671e03c
--   public._grade_comprado_canon(jsonb)                           DEPOIS b1c2a7b7b49f1c7a941891ac90952ecf
--   public._grade_comprado_prop_canon(jsonb)                      DEPOIS 838f25850400f0ea7c4d94a02ff1abf2
--   public._grade_comprado_confere(uuid,jsonb,jsonb)              DEPOIS cba41b826c1d5519f3c86dcfe2c94ecc
--   public._grade_comprado_linhas_do_produto(text,uuid)           DEPOIS 37ca44a6ed631d7598e4f21dfca7d119
--   public._grade_comprado_travar(uuid[],text,uuid[])             DEPOIS 94c7861e896800225a44483c124ff6ba
--   dependencias so conferidas (NAO alteradas): _pa_grade_variante(uuid,jsonb,integer) bbcbab97fe46eb61bb764cbdf3411c7b ; _split_maior_resto(integer,jsonb) 29e39014e3c099a2235452c9b8051524 ; _grupo_eh_acessorio(uuid) 359584cea22810caa21985c2c1a4b18a
-- =======================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  f record;
BEGIN
  IF to_regclass('public.modelos') IS NULL OR to_regclass('public.cad') IS NULL OR to_regclass('public.controle_qualidade') IS NULL
     OR to_regclass('public.produtos_acabados') IS NULL OR to_regclass('public.produtos_importados') IS NULL
     OR to_regclass('public.produto_acabado_variantes') IS NULL OR to_regclass('public.produto_importado_variantes') IS NULL
     OR to_regclass('public.ocs_p_acabado') IS NULL OR to_regclass('public.ocs_p_acabado_itens') IS NULL
     OR to_regclass('public.ocs_importado') IS NULL OR to_regclass('public.ocs_importado_itens') IS NULL
     OR to_regprocedure('public.get_user_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'e2g9971_dep: tabela ou funcao de base ausente' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._pa_grade_variante(uuid,jsonb,integer)', 'bbcbab97fe46eb61bb764cbdf3411c7b'),
      ('public._split_maior_resto(integer,jsonb)', '29e39014e3c099a2235452c9b8051524'),
      ('public._grupo_eh_acessorio(uuid)', '359584cea22810caa21985c2c1a4b18a')) AS t(sig, md5) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9971_dep: % com md5 inesperado (%) - a grade esperada depende dele', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_produto_do_card(uuid)', 'fb670e69d4b8a7079b936f185d25486a'),
      ('public._grade_comprado_dono(text,uuid)', '03b53cc325a82bf94da070af5671e03c'),
      ('public._grade_comprado_canon(jsonb)', 'b1c2a7b7b49f1c7a941891ac90952ecf'),
      ('public._grade_comprado_prop_canon(jsonb)', '838f25850400f0ea7c4d94a02ff1abf2'),
      ('public._grade_comprado_confere(uuid,jsonb,jsonb)', 'cba41b826c1d5519f3c86dcfe2c94ecc'),
      ('public._grade_comprado_linhas_do_produto(text,uuid)', '37ca44a6ed631d7598e4f21dfca7d119'),
      ('public._grade_comprado_travar(uuid[],text,uuid[])', '94c7861e896800225a44483c124ff6ba')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g9971_fn: % ja existe com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._grade_comprado_produto_do_card(_modelo_id uuid)
 RETURNS TABLE(familia text, produto_id uuid)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT 'pa'::text, p.id FROM public.produtos_acabados p WHERE p.modelo_id = _modelo_id
  UNION ALL
  SELECT 'pi'::text, p.id FROM public.produtos_importados p WHERE p.modelo_id = _modelo_id
  ORDER BY 1, 2;
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_canon(_grades jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce((
    SELECT jsonb_object_agg(x.k, x.n)
      FROM (
        SELECT ce.key AS k,
               CASE jsonb_typeof(ce.value)
                 WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0)
                 WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$'
                                          THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END)
                 ELSE 0
               END AS n
          FROM jsonb_each(CASE WHEN jsonb_typeof(_grades) = 'object' THEN _grades ELSE '{}'::jsonb END) AS ce
      ) x
     WHERE x.n > 0), '{}'::jsonb);
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_prop_canon(_proporcao jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce((
    SELECT jsonb_object_agg(x.k, x.n)
      FROM (
        SELECT ce.key AS k,
               CASE jsonb_typeof(ce.value)
                 WHEN 'number' THEN (ce.value #>> '{}')::numeric
                 WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$'
                                          THEN btrim(ce.value #>> '{}', E' \t\r\n')::numeric ELSE 0 END)
                 ELSE 0
               END AS n
          FROM jsonb_each(CASE WHEN jsonb_typeof(_proporcao) = 'object' THEN _proporcao ELSE '{}'::jsonb END) AS ce
      ) x
     WHERE x.n > 0), '{}'::jsonb);
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_dono(_familia text, _produto_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_modelo uuid;
  v_item uuid;
  v_oc uuid;
  v_num text;
  v_status text;
  v_fechado boolean;
  v_lacrado boolean;
  v_cq boolean;
BEGIN
  IF _familia IS DISTINCT FROM 'pa' AND _familia IS DISTINCT FROM 'pi' THEN
    RAISE EXCEPTION 'grade_comprado_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  IF _familia = 'pa' THEN
    SELECT p.modelo_id INTO v_modelo FROM public.produtos_acabados p WHERE p.id = _produto_id;
    SELECT it.id, it.oc_id, o.numero, it.status INTO v_item, v_oc, v_num, v_status
      FROM public.ocs_p_acabado_itens it
      JOIN public.ocs_p_acabado o ON o.id = it.oc_id
     WHERE it.produto_acabado_id = _produto_id
     ORDER BY (it.status = 'recebido') DESC, it.created_at DESC, it.id
     LIMIT 1;
  ELSE
    SELECT p.modelo_id INTO v_modelo FROM public.produtos_importados p WHERE p.id = _produto_id;
    SELECT it.id, it.oc_id, o.numero, it.status INTO v_item, v_oc, v_num, v_status
      FROM public.ocs_importado_itens it
      JOIN public.ocs_importado o ON o.id = it.oc_id
     WHERE it.produto_importado_id = _produto_id
     ORDER BY (it.status = 'recebido') DESC, it.created_at DESC, it.id
     LIMIT 1;
  END IF;
  v_fechado := false;
  v_lacrado := false;
  v_cq := false;
  IF v_modelo IS NOT NULL THEN
    SELECT (m.custo_fechado_em IS NOT NULL), coalesce(m.lacrado, false) INTO v_fechado, v_lacrado
      FROM public.modelos m WHERE m.id = v_modelo;
    -- a grade real manda tambem quando o controle de qualidade do card esta confirmado, mesmo sem item recebido
    SELECT EXISTS (
      SELECT 1 FROM public.cad c JOIN public.controle_qualidade q ON q.cad_id = c.id
       WHERE c.modelo_id = v_modelo AND q.status = 'confirmado') INTO v_cq;
  END IF;
  RETURN jsonb_build_object(
    'estado', CASE WHEN v_status = 'recebido' OR v_cq THEN 'real' WHEN v_item IS NOT NULL THEN 'oc' ELSE 'livre' END,
    'oc_id', v_oc,
    'oc_numero', v_num,
    'item_id', v_item,
    'modelo_id', v_modelo,
    'custo_fechado', coalesce(v_fechado, false),
    'lacrado', coalesce(v_lacrado, false));
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_confere(_grupo_id uuid, _proporcao jsonb, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_prop jsonb := public._grade_comprado_prop_canon(_proporcao);
  r record;
  v_n integer;
  v_canon jsonb;
  v_soma numeric;
  v_esp jsonb;
BEGIN
  IF _linhas IS NULL OR jsonb_typeof(_linhas) = 'null' THEN
    RETURN;
  END IF;
  IF jsonb_typeof(_linhas) <> 'array' THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: esperado uma lista de linhas' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.value AS lin FROM jsonb_array_elements(_linhas) WITH ORDINALITY AS x(value, ord) ORDER BY x.ord LOOP
    IF jsonb_typeof(r.lin) <> 'object' OR coalesce(r.lin ->> 'variante_numero', '') !~ '^[0-9]{1,9}$' THEN
      RAISE EXCEPTION 'grade_linhas_invalidas: cada linha precisa de variante_numero inteiro' USING ERRCODE = 'P0001';
    END IF;
    v_n := (r.lin ->> 'variante_numero')::integer;
    v_canon := public._grade_comprado_canon(r.lin -> 'grades');
    SELECT coalesce(sum((e.value #>> '{}')::numeric), 0) INTO v_soma FROM jsonb_each(v_canon) AS e;
    CONTINUE WHEN v_soma = 0;
    IF v_soma > 2147483647 THEN
      RAISE EXCEPTION 'grade_total_invalido: v%', v_n USING ERRCODE = 'P0001';
    END IF;
    v_esp := public._grade_comprado_canon(public._pa_grade_variante(_grupo_id, v_prop, v_soma::integer));
    IF v_canon IS DISTINCT FROM v_esp THEN
      RAISE EXCEPTION 'grade_fora_proporcao: v% esperado %', v_n, regexp_replace(v_esp::text, '[^ -~]', '?', 'g') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_linhas_do_produto(_familia text, _produto_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_grupo uuid;
  v_prop jsonb;
  v_acessorio boolean;
  v_achou boolean;
  v_out jsonb := '[]'::jsonb;
  r record;
BEGIN
  IF _familia IS DISTINCT FROM 'pa' AND _familia IS DISTINCT FROM 'pi' THEN
    RAISE EXCEPTION 'grade_comprado_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  IF _familia = 'pa' THEN
    SELECT p.grupo_id, p.grade_proporcao, true INTO v_grupo, v_prop, v_achou FROM public.produtos_acabados p WHERE p.id = _produto_id;
  ELSE
    SELECT p.grupo_id, p.grade_proporcao, true INTO v_grupo, v_prop, v_achou FROM public.produtos_importados p WHERE p.id = _produto_id;
  END IF;
  IF v_achou IS NOT TRUE THEN
    RETURN v_out;
  END IF;
  v_prop := public._grade_comprado_prop_canon(v_prop);
  v_acessorio := public._grupo_eh_acessorio(v_grupo);
  FOR r IN
    SELECT v.ordem, v.qtd
      FROM (SELECT pv.ordem, pv.qtd FROM public.produto_acabado_variantes pv WHERE _familia = 'pa' AND pv.produto_acabado_id = _produto_id
            UNION ALL
            SELECT pv.ordem, pv.qtd FROM public.produto_importado_variantes pv WHERE _familia = 'pi' AND pv.produto_importado_id = _produto_id) v
     WHERE v.qtd > 0
     ORDER BY v.ordem
  LOOP
    IF NOT v_acessorio AND v_prop = '{}'::jsonb THEN
      RAISE EXCEPTION 'grade_sem_proporcao' USING ERRCODE = 'P0001';
    END IF;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'variante_numero', r.ordem,
      'grades', public._grade_comprado_canon(public._pa_grade_variante(v_grupo, v_prop, r.qtd))));
  END LOOP;
  RETURN v_out;
END
$function$;

CREATE OR REPLACE FUNCTION public._grade_comprado_travar(_modelo_ids uuid[], _familia text, _produto_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cards uuid[];
  v_prods uuid[];
  v_tenant uuid;
  v_ok integer;
  v_id uuid;
  r record;
BEGIN
  v_cards := ARRAY(SELECT DISTINCT x FROM unnest(_modelo_ids) AS x WHERE x IS NOT NULL ORDER BY x);
  v_prods := ARRAY(SELECT DISTINCT x FROM unnest(_produto_ids) AS x WHERE x IS NOT NULL ORDER BY x);
  IF cardinality(v_prods) > 0 AND _familia IS DISTINCT FROM 'pa' AND _familia IS DISTINCT FROM 'pi' THEN
    RAISE EXCEPTION 'grade_comprado_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;

  -- posse da loja, ANTES de qualquer trava: id de outra loja ou inexistente recebe o mesmo 42501 (sem oraculo). Sem usuario (kit) nao confere.
  IF auth.uid() IS NOT NULL THEN
    v_tenant := public.get_user_tenant_id();
    SELECT count(*) INTO v_ok FROM public.modelos m WHERE m.id = ANY (v_cards) AND m.tenant_id = v_tenant;
    IF v_ok <> cardinality(v_cards) THEN
      RAISE EXCEPTION 'grade_comprado_sem_posse: card ou produto fora da loja' USING ERRCODE = '42501';
    END IF;
    IF cardinality(v_prods) > 0 THEN
      IF _familia = 'pa' THEN
        SELECT count(*) INTO v_ok FROM public.produtos_acabados p WHERE p.id = ANY (v_prods) AND p.tenant_id = v_tenant;
      ELSE
        SELECT count(*) INTO v_ok FROM public.produtos_importados p WHERE p.id = ANY (v_prods) AND p.tenant_id = v_tenant;
      END IF;
      IF v_ok <> cardinality(v_prods) THEN
        RAISE EXCEPTION 'grade_comprado_sem_posse: card ou produto fora da loja' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  -- ordem unica: advisory do card -> advisory do CAD -> card FOR UPDATE -> produto FOR UPDATE; cada grupo em ordem de id
  FOREACH v_id IN ARRAY v_cards LOOP
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || v_id::text));
  END LOOP;
  FOR r IN SELECT c.id FROM public.cad c WHERE c.modelo_id = ANY (v_cards) ORDER BY c.modelo_id, c.id LOOP
    PERFORM pg_advisory_xact_lock(hashtext(r.id::text));
  END LOOP;
  IF cardinality(v_cards) > 0 THEN
    PERFORM 1 FROM public.modelos m WHERE m.id = ANY (v_cards) ORDER BY m.id FOR UPDATE;
  END IF;
  IF cardinality(v_prods) > 0 THEN
    IF _familia = 'pa' THEN
      PERFORM 1 FROM public.produtos_acabados p WHERE p.id = ANY (v_prods) ORDER BY p.id FOR UPDATE;
    ELSE
      PERFORM 1 FROM public.produtos_importados p WHERE p.id = ANY (v_prods) ORDER BY p.id FOR UPDATE;
    END IF;
  END IF;
END
$function$;

REVOKE EXECUTE ON FUNCTION public._grade_comprado_produto_do_card(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_dono(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_canon(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_prop_canon(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_confere(uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_linhas_do_produto(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_travar(uuid[], text, uuid[]) FROM PUBLIC, anon, authenticated;

-- Pos-condicao: md5 de cada funcao, DEFINER com search_path = public e EXECUTE fechado para PUBLIC, anon e authenticated (inv. 9)
DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_produto_do_card(uuid)', 'fb670e69d4b8a7079b936f185d25486a'),
      ('public._grade_comprado_dono(text,uuid)', '03b53cc325a82bf94da070af5671e03c'),
      ('public._grade_comprado_canon(jsonb)', 'b1c2a7b7b49f1c7a941891ac90952ecf'),
      ('public._grade_comprado_prop_canon(jsonb)', '838f25850400f0ea7c4d94a02ff1abf2'),
      ('public._grade_comprado_confere(uuid,jsonb,jsonb)', 'cba41b826c1d5519f3c86dcfe2c94ecc'),
      ('public._grade_comprado_linhas_do_produto(text,uuid)', '37ca44a6ed631d7598e4f21dfca7d119'),
      ('public._grade_comprado_travar(uuid[],text,uuid[])', '94c7861e896800225a44483c124ff6ba')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g9971_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF NOT (SELECT p.prosecdef AND p.proconfig::text = '{search_path=public}' FROM pg_proc p WHERE p.oid = to_regprocedure(f.sig)) THEN
      RAISE EXCEPTION 'e2g9971_pos: % sem DEFINER ou sem search_path = public', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('public', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('anon', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(f.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'e2g9971_pos: % ficou com EXECUTE aberto (inv. 9)', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
