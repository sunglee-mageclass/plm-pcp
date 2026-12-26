CREATE OR REPLACE FUNCTION public._grade_comprado_origem_trava()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_estado text;
BEGIN
  -- gatilho BEFORE UPDATE OF origem em modelos: card cujo produto ligado tem pedido (OC) ou recebimento nao troca de origem, por nenhum caminho. SEM trava aqui dentro (a linha de modelos ja esta travada
  -- por quem grava; pegar outra trava agora inverteria a ordem unica). Sem produto ligado ou com o produto livre: passa.
  IF OLD.origem IS DISTINCT FROM NEW.origem THEN
    v_estado := public._grade_comprado_estado_card(NEW.id);
    IF v_estado IS NOT NULL AND v_estado <> 'livre' THEN
      RAISE EXCEPTION 'origem_com_oc' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END
$function$
