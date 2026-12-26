CREATE OR REPLACE FUNCTION public._grade_comprado_exige_linhas(_linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- recusa (antes de qualquer gravacao) a lista de linhas de grade com alguma linha cujo variante_numero nao seja um inteiro puro de 1 a 9 digitos (nulo, texto com espaco ou sinal, decimal, linha que nao e objeto); lista ausente ou vazia passa
  IF jsonb_typeof(_linhas) = 'array' AND EXISTS (SELECT 1 FROM jsonb_array_elements(_linhas) AS x(value) WHERE coalesce(x.value ->> 'variante_numero', '') !~ '^[0-9]{1,9}$') THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cada linha precisa de variante_numero inteiro' USING ERRCODE = 'P0001';
  END IF;
END
$function$
