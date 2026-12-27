CREATE OR REPLACE FUNCTION public._grade_comprado_um_produto_trava()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_outro boolean;
BEGIN
  -- gatilho BEFORE de modelo_id nos produtos comprados (acabado e importado): um card tem no maximo UM produto, acabado OU importado (espelho 1:1 do card). Ligar um produto a um card que ja tem produto da OUTRA tabela e recusado (P0001 card_ja_tem_produto).
  -- Na mesma tabela quem garante a unicidade e o gatilho da propria tabela; aqui so a outra. Desligar (nulo) e repetir o mesmo card passam direto.
  IF NEW.modelo_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.modelo_id IS NOT DISTINCT FROM NEW.modelo_id THEN
      RETURN NEW;
    END IF;
  END IF;
  -- card de outra loja ou inexistente nao e assunto daqui (a conferencia de loja e a chave estrangeira recusam logo depois): esta funcao nunca revela produto de outra loja nem trava card alheio.
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = NEW.modelo_id AND m.tenant_id = NEW.tenant_id) THEN
    RETURN NEW;
  END IF;
  -- trava consultiva do card (a mesma chave que a trava unica da grade usa), solta no fim da transacao: um produto acabado e um importado ligando ao mesmo card ao mesmo tempo passam um de cada vez, e o segundo ja enxerga o primeiro.
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || NEW.modelo_id::text));
  IF TG_TABLE_NAME = 'produtos_acabados' THEN
    SELECT EXISTS (SELECT 1 FROM public.produtos_importados x WHERE x.modelo_id = NEW.modelo_id) INTO v_outro;
  ELSIF TG_TABLE_NAME = 'produtos_importados' THEN
    SELECT EXISTS (SELECT 1 FROM public.produtos_acabados x WHERE x.modelo_id = NEW.modelo_id) INTO v_outro;
  ELSE
    RAISE EXCEPTION 'card_um_produto_familia: use produtos_acabados ou produtos_importados' USING ERRCODE = 'P0001';
  END IF;
  IF v_outro THEN
    RAISE EXCEPTION 'card_ja_tem_produto' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$function$
