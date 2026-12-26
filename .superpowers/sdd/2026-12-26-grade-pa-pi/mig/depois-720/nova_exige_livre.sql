CREATE OR REPLACE FUNCTION public._grade_comprado_exige_livre(_familia text, _produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_d jsonb;
BEGIN
  -- a grade so muda pelo produto e pelo card quando ninguem mais manda nela: com pedido encomendado manda a OC; com recebimento (ou controle de qualidade confirmado) existe a grade real
  v_d := public._grade_comprado_dono(_familia, _produto_id);
  IF (v_d ->> 'estado') = 'oc' THEN
    RAISE EXCEPTION 'grade_pela_oc: %', regexp_replace(coalesce(v_d ->> 'oc_numero', ''), '[^ -~]', '?', 'g') USING ERRCODE = 'P0001';
  ELSIF (v_d ->> 'estado') = 'real' THEN
    RAISE EXCEPTION 'grade_real_existe' USING ERRCODE = 'P0001';
  END IF;
END
$function$
