CREATE OR REPLACE FUNCTION public._aplicar_produto_ao_modelo_core(_produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- aposentado (E2): o espelho entre o produto e o card agora e automatico a cada Salvar, respeitando pedido, recebimento e Explosao; refazer a grade do card a partir do produto nao existe mais.
  raise exception 'aplicar_ao_modelo_aposentado' using errcode = 'P0001';
end;
$function$
