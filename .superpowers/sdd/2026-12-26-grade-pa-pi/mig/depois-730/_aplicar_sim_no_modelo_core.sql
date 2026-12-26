CREATE OR REPLACE FUNCTION public._aplicar_sim_no_modelo_core(_modelo_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid; v_tid uuid; v_artigo uuid; r jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  SELECT tenant_id INTO v_tenant FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Modelo não encontrado'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  -- [e2 grade] a simulacao e de tecido e grava linha sem tamanhos: card comprado (revenda ou importado) nao a recebe
  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.origem IN ('revenda', 'importado')) THEN
    RAISE EXCEPTION 'sim_so_card_interno' USING ERRCODE = 'P0001';
  END IF;

  -- Isolamento de tenant: OC + variantes da loja.
  IF _oc_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ocs_tecido WHERE id = _oc_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'OC de outra loja' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) v
    WHERE (v->>'variante_tecido_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id = (v->>'variante_tecido_id')::uuid AND x.tenant_id = v_tenant)
  ) THEN RAISE EXCEPTION 'Variante de tecido de outra loja' USING ERRCODE = '42501'; END IF;

  -- Artigo do Tecido 1 = artigo do item da OC (as cores compartilham o mesmo artigo).
  SELECT artigo_id INTO v_artigo FROM public.ocs_tecido_itens
   WHERE oc_tecido_id = _oc_id AND artigo_id IS NOT NULL LIMIT 1;

  -- Garante o Tecido 1 (tipo=tecido, numero=1). Cria com consumo 0 (dev/CAD define); se já existe,
  -- PRESERVA o consumo (só alinha o artigo à OC).
  SELECT id INTO v_tid FROM public.modelo_tecidos WHERE modelo_id = _modelo_id AND tipo = 'tecido' AND numero = 1;
  IF v_tid IS NULL THEN
    INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent, custo_previsto)
    VALUES (_modelo_id, v_artigo, 1, 'tecido', 0, 0, 0)
    RETURNING id INTO v_tid;
  ELSIF v_artigo IS NOT NULL THEN
    UPDATE public.modelo_tecidos SET artigo_id = v_artigo WHERE id = v_tid;
  END IF;

  -- Cores (variantes) do Tecido 1 = as da unidade (substitui).
  DELETE FROM public.modelo_tecido_variantes WHERE modelo_tecido_id = v_tid;
  FOR r IN SELECT value FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) LOOP
    IF (r->>'variante_tecido_id') IS NOT NULL THEN
      INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador)
      VALUES (v_tid, (r->>'variante_tecido_id')::uuid, COALESCE((r->>'ordem')::int, 1), 1);
    END IF;
  END LOOP;

  -- Vínculo de OC do Tecido 1 (substitui os do tipo=tecido numero=1).
  DELETE FROM public.modelo_tecido_oc_links WHERE modelo_id = _modelo_id AND tipo = 'tecido' AND numero = 1;
  IF _oc_id IS NOT NULL THEN
    FOR r IN SELECT value FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) LOOP
      IF (r->>'oc_tecido_item_id') IS NOT NULL AND (r->>'variante_tecido_id') IS NOT NULL THEN
        INSERT INTO public.modelo_tecido_oc_links
          (tenant_id, modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id, quantidade_m, prioridade)
        VALUES (v_tenant, _modelo_id, 'tecido', 1, COALESCE((r->>'ordem')::int, 1),
                (r->>'variante_tecido_id')::uuid, (r->>'oc_tecido_item_id')::uuid, 0, 1);
      END IF;
    END LOOP;
  END IF;

  -- Grade (profundidade simulada por cor): grade_total = prof; grades por tamanho fica p/ o dev.
  DELETE FROM public.modelo_grades WHERE modelo_id = _modelo_id;
  FOR r IN SELECT value FROM jsonb_array_elements(COALESCE(_grade,'[]'::jsonb)) LOOP
    INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total)
    VALUES (_modelo_id, (r->>'ordem')::int, '{}'::jsonb, GREATEST(0, COALESCE((r->>'prof')::int, 0)));
  END LOOP;

  -- Reserva de estoque: recalcula no próximo save do Desenvolvimento (BOM).
END;
$function$
