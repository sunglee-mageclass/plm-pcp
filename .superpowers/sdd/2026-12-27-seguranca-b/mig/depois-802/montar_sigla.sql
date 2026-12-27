CREATE OR REPLACE FUNCTION public._ref_montar_sigla(_tenant uuid, _familia text, _grupo_id uuid, _cat_id uuid, _sub1_id uuid, _sub2_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  v_partes jsonb; v_sep text; v_out text[] := '{}'; v_p text; v_val text;
BEGIN
  v_partes := public._ref_cfg(_tenant)->'partes';
  IF v_partes IS NULL OR jsonb_typeof(v_partes) <> 'array' THEN
    RETURN NULL;  -- sem config de montagem: sinaliza fallback histórico ao trigger
  END IF;
  v_sep := COALESCE(public._ref_cfg(_tenant)->>'separador', '');
  FOR v_p IN SELECT jsonb_array_elements_text(v_partes) LOOP
    v_val := NULL;
    IF v_p = 'familia' THEN
      v_val := public._ref_sigla_familia(_tenant, _familia);
    ELSIF v_p = 'grupo' THEN
      v_val := NULLIF(public._ref_sigla_cfg_item(_tenant, _grupo_id), '');
      IF v_val IS NULL THEN v_val := substr(public._norm3((SELECT nome FROM grupos_produto WHERE id=_grupo_id AND tenant_id = _tenant)),1,2); END IF;
    ELSIF v_p = 'categoria' THEN
      v_val := NULLIF(public._ref_sigla_cfg_item(_tenant, _cat_id), '');
      IF v_val IS NULL THEN v_val := substr(public._norm3((SELECT nome FROM categorias_produto WHERE id=_cat_id AND tenant_id = _tenant)),1,1); END IF;
    ELSIF v_p = 'sub1' THEN
      v_val := NULLIF(public._ref_sigla_cfg_item(_tenant, _sub1_id), '');
      IF v_val IS NULL THEN v_val := substr(public._norm3((SELECT nome FROM subcategorias1_produto WHERE id=_sub1_id AND tenant_id = _tenant)),1,2); END IF;
    ELSIF v_p = 'sub2' THEN
      v_val := NULLIF(public._ref_sigla_cfg_item(_tenant, _sub2_id), '');
      IF v_val IS NULL THEN v_val := substr(public._norm3((SELECT nome FROM subcategorias2_produto WHERE id=_sub2_id AND tenant_id = _tenant)),1,2); END IF;
    ELSIF v_p = 'numero' THEN
      CONTINUE;  -- o número é anexado pelo trigger (controla lpad/largura/revelação)
    ELSE
      CONTINUE;  -- parte desconhecida: ignora
    END IF;
    IF v_val IS NOT NULL AND v_val <> '' THEN v_out := array_append(v_out, v_val); END IF;
  END LOOP;
  RETURN array_to_string(v_out, v_sep);
END $function$
