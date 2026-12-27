CREATE OR REPLACE FUNCTION public._reabrir_lacrado_core(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  m record;
  v_ant text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
  PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;
  SELECT id, lacrado INTO m FROM public.modelos WHERE id = _modelo_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  IF m.lacrado THEN
    v_ant := current_setting('app.lacrado_rpc', true);
    PERFORM set_config('app.lacrado_rpc', 'on', true);
    UPDATE public.modelos SET lacrado = false, lacrado_em = NULL, lacrado_por_nome = NULL WHERE id = m.id;
    PERFORM set_config('app.lacrado_rpc', coalesce(v_ant, ''), true);
  END IF;
  RETURN (SELECT jsonb_build_object('lacrado', lacrado, 'em', lacrado_em, 'por_nome', lacrado_por_nome, 'rev', rev)
            FROM public.modelos WHERE id = m.id);
END;
$function$
