CREATE OR REPLACE FUNCTION public.exportar_salvar_grades(_itens jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_itens jsonb := coalesce(_itens, '[]'::jsonb);
  m record;
  r record;
  it record;
  g jsonb;
  c record;
  v_norm jsonb;
  v_vn integer;
  v_out jsonb := '[]'::jsonb;
  v_rev_novo integer;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'exportar_sem_loja' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'modulo_desligado: produto_acabado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('exportar_dados', 'criacao_planejamento', 'criacao_desenvolvimento');

  IF jsonb_typeof(v_itens) <> 'array' OR jsonb_array_length(v_itens) > 50 THEN
    RAISE EXCEPTION 'Envie no maximo 50 produtos por vez.' USING ERRCODE = 'P0001';
  END IF;
  -- modelo_id de cada item: string com cara de uuid, ANTES de qualquer cast
  IF jsonb_array_length(v_itens) > 0
     AND (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'modelo_id') IS DISTINCT FROM 'string'
                                       OR NOT (e.x ->> 'modelo_id' ~* '^(\{[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}|[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})$'))
            FROM jsonb_array_elements(v_itens) AS e(x)) > 0 THEN
    RAISE EXCEPTION 'Envie o modelo_id de cada produto.' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_itens) > 0 AND (SELECT count(*) FROM jsonb_array_elements(v_itens) AS e(x)) <>
     (SELECT count(DISTINCT (e.x ->> 'modelo_id')::uuid) FROM jsonb_array_elements(v_itens) AS e(x)) THEN
    RAISE EXCEPTION 'Produto repetido na lista - envie cada produto uma vez so.' USING ERRCODE = 'P0001';
  END IF;
  -- rev, quando presente e nao-null: inteiro dentro do range de int32
  IF (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'rev') NOT IN ('null')
                                  AND (jsonb_typeof(e.x -> 'rev') <> 'number'
                                       OR (e.x -> 'rev')::text::numeric NOT BETWEEN -2147483648 AND 2147483647
                                       OR trunc((e.x -> 'rev')::text::numeric) <> (e.x -> 'rev')::text::numeric))
        FROM jsonb_array_elements(v_itens) AS e(x)
       WHERE e.x ? 'rev') > 0 THEN
    RAISE EXCEPTION 'A revisao (rev) precisa ser um numero inteiro.' USING ERRCODE = 'P0001';
  END IF;

  -- estrutura das grades de TODOS os itens, antes de qualquer escrita
  FOR it IN SELECT e.x AS x FROM jsonb_array_elements(v_itens) AS e(x) LOOP
    IF jsonb_typeof(it.x -> 'grades') IS DISTINCT FROM 'array' OR jsonb_array_length(it.x -> 'grades') = 0 THEN
      RAISE EXCEPTION 'exportar_grades_invalidas: envie grades (lista de variantes) em cada produto' USING ERRCODE = 'P0001';
    END IF;
    FOR g IN SELECT value FROM jsonb_array_elements(it.x -> 'grades') LOOP
      IF jsonb_typeof(g) <> 'object'
         OR jsonb_typeof(g -> 'variante_numero') IS DISTINCT FROM 'number'
         OR (g -> 'variante_numero')::text::numeric < 1
         OR (g -> 'variante_numero')::text::numeric > 1000
         OR trunc((g -> 'variante_numero')::text::numeric) <> (g -> 'variante_numero')::text::numeric
         OR jsonb_typeof(g -> 'grades') IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'exportar_grades_invalidas: variante_numero/grades invalidos' USING ERRCODE = 'P0001';
      END IF;
      FOR c IN SELECT k.key, k.value FROM jsonb_each(g -> 'grades') AS k(key, value) LOOP
        IF NOT (jsonb_typeof(c.value) = 'null'
                OR (jsonb_typeof(c.value) = 'string' AND c.value #>> '{}' = '')
                OR (jsonb_typeof(c.value) = 'number'
                    AND (c.value #>> '{}')::numeric BETWEEN 0 AND 10000000
                    AND trunc((c.value #>> '{}')::numeric) = (c.value #>> '{}')::numeric)) THEN
          RAISE EXCEPTION 'exportar_grades_invalidas: quantidade invalida em %', c.key USING ERRCODE = 'P0001';
        END IF;
      END LOOP;
    END LOOP;
    IF (SELECT count(*) FROM jsonb_array_elements(it.x -> 'grades')) <>
       (SELECT count(DISTINCT (e.value -> 'variante_numero')::text::numeric) FROM jsonb_array_elements(it.x -> 'grades') AS e(value)) THEN
      RAISE EXCEPTION 'exportar_grades_invalidas: variante repetida no produto' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  -- [e2 grade] ordem unica de travas do lote ANTES da trava dos cards: os cards de revenda da loja e os produtos acabados deles, em ordem de id (o que nao e da loja ou nao e revenda fica de fora e segue o relato por item)
  PERFORM public._grade_comprado_travar(
    ARRAY(SELECT x.id FROM public.modelos x WHERE x.tenant_id = v_tenant AND x.origem = 'revenda' AND x.id IN (SELECT (e.x ->> 'modelo_id')::uuid FROM jsonb_array_elements(v_itens) AS e(x))),
    'pa',
    ARRAY(SELECT p.id FROM public.produtos_acabados p WHERE p.tenant_id = v_tenant AND p.modelo_id IN (SELECT x.id FROM public.modelos x WHERE x.tenant_id = v_tenant AND x.origem = 'revenda' AND x.id IN (SELECT (e.x ->> 'modelo_id')::uuid FROM jsonb_array_elements(v_itens) AS e(x)))));

  FOR r IN
    SELECT (e.x ->> 'modelo_id')::uuid AS modelo_id,
           (e.x ->> 'rev')::numeric::integer AS rev_base, e.x -> 'grades' AS grades
      FROM jsonb_array_elements(v_itens) AS e(x)
     ORDER BY (e.x ->> 'modelo_id')::uuid
  LOOP
    SELECT x.rev, x.origem INTO m FROM public.modelos x WHERE x.id = r.modelo_id AND x.tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', 'nao_encontrado_nesta_loja');
      CONTINUE;
    END IF;
    IF m.rev IS DISTINCT FROM r.rev_base THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'conflito');
      CONTINUE;
    END IF;
    IF m.origem IS DISTINCT FROM 'revenda' THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', 'grade_so_revenda');
      CONTINUE;
    END IF;
    -- toda variante enviada tem de ser uma cor (ordem) do produto acabado deste modelo
    v_vn := NULL;
    SELECT (e.value -> 'variante_numero')::text::numeric::integer INTO v_vn
      FROM jsonb_array_elements(r.grades) AS e(value)
     WHERE NOT EXISTS (SELECT 1 FROM public.produtos_acabados pa
                         JOIN public.produto_acabado_variantes v ON v.produto_acabado_id = pa.id
                        WHERE pa.modelo_id = r.modelo_id AND pa.tenant_id = v_tenant
                          AND v.ordem = (e.value -> 'variante_numero')::text::numeric::integer)
     LIMIT 1;
    IF v_vn IS NOT NULL THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', 'variante_inexistente');
      CONTINUE;
    END IF;

    -- normaliza: so celulas > 0 (zero/vazio/null ZERA o tamanho) + grade_total = soma
    SELECT coalesce(jsonb_agg(jsonb_build_object('variante_numero', n.vn, 'grades', n.cel, 'grade_total', n.tot) ORDER BY n.vn), '[]'::jsonb)
      INTO v_norm
      FROM (SELECT (e.value -> 'variante_numero')::text::numeric::integer AS vn,
                   coalesce((SELECT jsonb_object_agg(k.key, k.value) FROM jsonb_each(e.value -> 'grades') AS k(key, value)
                              WHERE jsonb_typeof(k.value) = 'number' AND (k.value #>> '{}')::numeric > 0), '{}'::jsonb) AS cel,
                   coalesce((SELECT sum((k.value #>> '{}')::numeric) FROM jsonb_each(e.value -> 'grades') AS k(key, value)
                              WHERE jsonb_typeof(k.value) = 'number' AND (k.value #>> '{}')::numeric > 0), 0) AS tot
              FROM jsonb_array_elements(r.grades) AS e(value)) n;

    BEGIN  -- sub-savepoint por item: uma trava recusa SO este item (relato parcial)
      PERFORM public._salvar_grade_revenda_core(r.modelo_id, v_norm, r.rev_base);
      SELECT x.rev INTO v_rev_novo FROM public.modelos x WHERE x.id = r.modelo_id AND x.tenant_id = v_tenant;
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'salvo', 'rev_novo', v_rev_novo);
    EXCEPTION
      -- SO as esperadas. Nada de WHEN OTHERS: erro de infra (55P03, 40P01, 23xxx...) propaga e aborta a chamada.
      WHEN SQLSTATE 'P0409' THEN
        v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'conflito');
      WHEN SQLSTATE '42501' OR SQLSTATE 'P0001' THEN
        v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', left(SQLERRM, 200));
    END;
  END LOOP;
  RETURN coalesce(v_out, '[]'::jsonb);
END
$function$
