CREATE OR REPLACE FUNCTION public._grade_comprado_vinculo_trava()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fam text;
BEGIN
  -- gatilho BEFORE de modelo_id nos produtos comprados (acabado e importado): produto com pedido (OC) ou recebimento nao desliga nem troca de card, por nenhum caminho (fecha o desvio desligar, trocar a origem do card, religar).
  -- SEM trava aqui dentro (a linha do produto ja esta travada por quem grava; pegar outra trava agora inverteria a ordem unica). Ligar um produto que ainda nao tem card (nulo para um card) NAO passa por aqui: e o fluxo da tela.
  IF OLD.modelo_id IS NULL OR OLD.modelo_id IS NOT DISTINCT FROM NEW.modelo_id THEN
    RETURN NEW;
  END IF;
  -- exclusao do card: a chave estrangeira solta o produto (nulo) com o card ja apagado; isso nao e desligar na mao (ja era assim antes desta regra) e nao se recusa aqui. Quem desliga na mao tem o card vivo e nao escapa.
  IF NEW.modelo_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = OLD.modelo_id) THEN
    RETURN NEW;
  END IF;
  v_fam := CASE TG_TABLE_NAME WHEN 'produtos_acabados' THEN 'pa' WHEN 'produtos_importados' THEN 'pi' ELSE NULL END;
  IF v_fam IS NULL THEN
    RAISE EXCEPTION 'vinculo_familia: use produtos_acabados ou produtos_importados' USING ERRCODE = 'P0001';
  END IF;
  -- o mesmo criterio da troca de origem do card: qualquer estado diferente de livre (pedido encomendado, recebido ou controle de qualidade confirmado)
  IF (public._grade_comprado_dono(v_fam, OLD.id) ->> 'estado') IS DISTINCT FROM 'livre' THEN
    RAISE EXCEPTION 'vinculo_com_oc' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$function$
