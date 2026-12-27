CREATE OR REPLACE FUNCTION public.fn_modelo_markup_congela()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- CONGELA no nascimento: sem valor explícito, carimba o markup da linha do Cadastro.
    -- (Duplicar card passa o valor do original — o coalesce o preserva.)
    NEW.markup_editado := coalesce(
      NEW.markup_editado,
      (SELECT l.markup FROM public.linhas l WHERE l.id = NEW.linha_id AND l.tenant_id = NEW.tenant_id)  -- [seg-b] so a linha da propria loja
    );
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  -- (a) AUTO-PREENCHIMENTO DE SISTEMA: ganhou/trocou linha e nunca teve markup próprio
  --     (cliente mandou o campo inalterado: OLD e NEW ambos NULL). Valor vem do Cadastro
  --     via o PRÓPRIO trigger → não é edição manual → não passa pelo gate (b).
  IF NEW.linha_id IS DISTINCT FROM OLD.linha_id
     AND OLD.markup_editado IS NULL
     AND NEW.markup_editado IS NULL THEN
    NEW.markup_editado := (SELECT l.markup FROM public.linhas l WHERE l.id = NEW.linha_id AND l.tenant_id = NEW.tenant_id);  -- [seg-b] so a linha da propria loja
    RETURN NEW;
  END IF;

  -- (b) GATE: mudança de markup_editado vinda do payload do cliente = edição MANUAL.
  --     Se o modelo JÁ tinha valor, trocar de linha NÃO mexe nele (cai aqui com
  --     NEW = OLD → gate silencioso, valor preservado — decisão do dono).
  IF NEW.markup_editado IS DISTINCT FROM OLD.markup_editado
     AND NOT public.user_can_edit('criacao_planejamento:custos') THEN
    RAISE EXCEPTION 'Sem permissão para editar o markup aplicado do modelo'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $function$
