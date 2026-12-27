CREATE OR REPLACE FUNCTION public._e2_grade_acerto_lista()
 RETURNS TABLE(tenant_id uuid, loja text, familia text, produto_id uuid, modelo_id uuid, ref text, nome text, estado text, fonte text, acao text, muda jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
BEGIN
  -- todos os produtos do acerto da ida (so leitura): ver a lista de _familia/_produto_id nulos
  RETURN QUERY SELECT * FROM public._e2_grade_acerto_lista_core(NULL, NULL);
END
$function$
