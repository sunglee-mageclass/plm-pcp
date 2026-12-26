CREATE OR REPLACE FUNCTION public._grade_comprado_travar_card(_modelo_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fam text;
  v_prod uuid;
  v_fam2 text;
  v_prod2 uuid;
  v_tenant uuid;
  r record;
BEGIN
  -- a trava unica (card, CAD, card, produto) de um card comprado DA LOJA de quem chama, ou de qualquer loja para quem administra todas; card interno, de outra loja (para os demais) ou inexistente: nao faz nada (quem chama ja recusa pelo seu proprio caminho)
  SELECT m.tenant_id INTO v_tenant FROM public.modelos m WHERE m.id = _modelo_id AND m.origem IN ('revenda', 'importado');
  IF v_tenant IS NULL OR NOT (auth.uid() IS NULL OR v_tenant = public.get_user_tenant_id() OR public.is_super_admin()) THEN
    RETURN;
  END IF;
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF auth.uid() IS NOT NULL AND v_tenant <> public.get_user_tenant_id() THEN
    -- quem administra todas, em card de outra loja: a trava comum recusa por posse da loja; as mesmas 4 travas, na mesma ordem, saem daqui
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
    FOR r IN SELECT c.id FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id LOOP
      PERFORM pg_advisory_xact_lock(hashtext(r.id::text));
    END LOOP;
    PERFORM 1 FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;
    IF v_prod IS NOT NULL AND v_fam = 'pa' THEN
      PERFORM 1 FROM public.produtos_acabados p WHERE p.id = v_prod FOR UPDATE;
    ELSIF v_prod IS NOT NULL THEN
      PERFORM 1 FROM public.produtos_importados p WHERE p.id = v_prod FOR UPDATE;
    END IF;
  ELSE
    PERFORM public._grade_comprado_travar(ARRAY[_modelo_id], v_fam, ARRAY[v_prod]);
  END IF;
  -- depois da trava, o produto do card e lido de novo: se trocou no meio, outra pessoa mexeu
  SELECT f.familia, f.produto_id INTO v_fam2, v_prod2 FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF (v_fam2, v_prod2) IS DISTINCT FROM (v_fam, v_prod) THEN
    RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
  END IF;
END
$function$
