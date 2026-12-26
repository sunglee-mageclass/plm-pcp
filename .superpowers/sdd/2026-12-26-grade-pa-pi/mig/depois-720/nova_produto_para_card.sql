CREATE OR REPLACE FUNCTION public._grade_comprado_produto_para_card(_familia text, _produto_id uuid, _motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_modelo uuid;
  v_tenant uuid;
  v_antes jsonb;
  v_depois jsonb;
  v_diff jsonb;
  v_cores text;
BEGIN
  -- grava no card a grade do produto (so a diferenca, pela gravacao unica do card: Programada preservada, lacrado e custo fechado herdados dos gatilhos); se alguma linha mudou, a Explosao
  -- acompanha (quando pode) e fica 1 evento na Auditoria com o autor, o motivo e o antes/depois por cor e tamanho. Quem chama ja travou card e produto e ja conferiu quem manda na grade.
  IF _familia = 'pa' THEN
    SELECT p.modelo_id, p.tenant_id INTO v_modelo, v_tenant FROM public.produtos_acabados p WHERE p.id = _produto_id;
  ELSIF _familia = 'pi' THEN
    SELECT p.modelo_id, p.tenant_id INTO v_modelo, v_tenant FROM public.produtos_importados p WHERE p.id = _produto_id;
  ELSE
    RAISE EXCEPTION 'grade_comprado_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  IF v_modelo IS NULL THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  SELECT coalesce(jsonb_object_agg(mg.variante_numero::text, jsonb_build_object('g', mg.grades, 't', mg.grade_total)), '{}'::jsonb)
    INTO v_antes FROM public.modelo_grades mg WHERE mg.modelo_id = v_modelo;
  PERFORM public._e1_grade_gravar(v_modelo, public._grade_comprado_linhas_do_produto(_familia, _produto_id), NULL, 'recusa');
  SELECT coalesce(jsonb_object_agg(mg.variante_numero::text, jsonb_build_object('g', mg.grades, 't', mg.grade_total)), '{}'::jsonb)
    INTO v_depois FROM public.modelo_grades mg WHERE mg.modelo_id = v_modelo;
  IF v_antes IS NOT DISTINCT FROM v_depois THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  PERFORM public._grade_comprado_explosao(v_modelo);
  v_diff := public._grade_comprado_diff(v_antes, v_depois);
  IF v_diff <> '{}'::jsonb THEN
    -- nome das cores que mudaram, em texto (a chave da casa nao leva o nome da cor): ajuda a ler a Auditoria; texto passa para todos
    SELECT string_agg('v' || x.vn || coalesce(' ' || coalesce(
             (SELECT nullif(concat_ws('/', c.nome, ap.nome), '') FROM public.produto_acabado_variantes pv
                LEFT JOIN public.cores c ON c.id = pv.cor_id LEFT JOIN public.cores_apelido ap ON ap.id = pv.cor_apelido_id
               WHERE _familia = 'pa' AND pv.produto_acabado_id = _produto_id AND pv.ordem = x.vn LIMIT 1),
             (SELECT nullif(concat_ws('/', c.nome, ap.nome), '') FROM public.produto_importado_variantes pv
                LEFT JOIN public.cores c ON c.id = pv.cor_id LEFT JOIN public.cores_apelido ap ON ap.id = pv.cor_apelido_id
               WHERE _familia = 'pi' AND pv.produto_importado_id = _produto_id AND pv.ordem = x.vn LIMIT 1)), ''), '; ' ORDER BY x.vn)
      INTO v_cores
      FROM (SELECT DISTINCT (substring(k from '^Grade v([0-9]+) '))::integer AS vn FROM jsonb_object_keys(v_diff) k) x;
    IF v_cores IS NOT NULL THEN
      v_diff := v_diff || jsonb_build_object('Cores', jsonb_build_object('para', v_cores));
    END IF;
  END IF;
  PERFORM public._audit_acao('editou', 'Grade', 'modelo_grades', v_modelo, v_tenant, coalesce(nullif(btrim(_motivo), ''), 'Grade espelhada do produto'), v_diff);
  RETURN jsonb_build_object('mudou', true);
END
$function$
