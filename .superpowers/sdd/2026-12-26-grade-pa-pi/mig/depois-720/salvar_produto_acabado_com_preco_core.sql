CREATE OR REPLACE FUNCTION public._salvar_produto_acabado_com_preco_core(_id uuid, _dados jsonb, _variantes jsonb, _rev_base integer, _preco jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rev integer;
  v_modelo uuid;
  v_mk_atacado numeric;
  v_mk_varejo numeric;
  v_toca_atacado boolean := coalesce((_preco ->> 'tocar_atacado')::boolean, false);
  v_toca_varejo boolean := coalesce((_preco ->> 'tocar_varejo')::boolean, false);
  v_e2_mdl uuid;  -- [e2 grade]
BEGIN
  -- 1. o produto (so o da loja de quem chama) e depois o card ligado a ele: a ordem do salvar de hoje. A forma de `_preco` e os portoes ja foram conferidos pelo wrapper, antes de qualquer trava.
  -- [e2 grade] ordem unica de travas (card, CAD, card FOR UPDATE, produto FOR UPDATE): le o modelo_id SEM trava e trava pela base ANTES da primeira trava do produto
  IF _id IS NOT NULL AND EXISTS (SELECT 1 FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id()) THEN
    SELECT p.modelo_id INTO v_e2_mdl FROM public.produtos_acabados p WHERE p.id = _id AND p.tenant_id = public.get_user_tenant_id();
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_mdl], 'pa', ARRAY[_id]);
  END IF;
  SELECT pa.rev, pa.modelo_id, pa.markup_atacado, pa.markup_varejo INTO v_rev, v_modelo, v_mk_atacado, v_mk_varejo
    FROM public.produtos_acabados pa
   WHERE pa.id = _id AND pa.tenant_id = public.get_user_tenant_id()
     FOR UPDATE OF pa;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
  END IF;
  IF v_modelo IS DISTINCT FROM v_e2_mdl THEN
    RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';  -- [e2 grade] o card do produto mudou entre a leitura e a trava
  END IF;
  IF v_modelo IS NOT NULL THEN
    PERFORM 1 FROM public.modelos m WHERE m.id = v_modelo AND m.tenant_id = public.get_user_tenant_id() FOR UPDATE;
  END IF;
  -- mesma conferencia e mesma mensagem do salvar de hoje (NULL = sem conferencia)
  IF _rev_base IS NOT NULL AND v_rev IS DISTINCT FROM _rev_base THEN
    RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
  END IF;

  -- 2. o lote que roda DEPOIS grava os 2 markups de `_dados` (ausente = NULL) e markup nao-nulo limpa o fixo do canal: nao deixa o lote desfazer o preco que a pessoa acabou de mandar
  IF v_toca_atacado AND (_preco ->> 'preco_atacado_fixo') IS NOT NULL AND nullif(_dados ->> 'markup_atacado', '') IS NOT NULL THEN
    RAISE EXCEPTION 'preco_invalido: markup_atacado do lote apagaria o preco fixo atacado (mande markup_atacado nulo)' USING ERRCODE = 'P0001';
  END IF;
  IF v_toca_varejo AND (_preco ->> 'preco_varejo_fixo') IS NOT NULL AND nullif(_dados ->> 'markup_varejo', '') IS NOT NULL THEN
    RAISE EXCEPTION 'preco_invalido: markup_varejo do lote apagaria o preco fixo varejo (mande markup_varejo nulo)' USING ERRCODE = 'P0001';
  END IF;
  IF (_preco ->> 'markup_atacado') IS NOT NULL AND NOT (v_toca_atacado AND (_preco ->> 'preco_atacado_fixo') IS NOT NULL)
     AND nullif(_dados ->> 'markup_atacado', '')::numeric IS DISTINCT FROM (_preco ->> 'markup_atacado')::numeric THEN
    RAISE EXCEPTION 'preco_invalido: markup_atacado do lote difere do markup_atacado do preco' USING ERRCODE = 'P0001';
  END IF;
  IF (_preco ->> 'markup_varejo') IS NOT NULL AND NOT (v_toca_varejo AND (_preco ->> 'preco_varejo_fixo') IS NOT NULL)
     AND nullif(_dados ->> 'markup_varejo', '')::numeric IS DISTINCT FROM (_preco ->> 'markup_varejo')::numeric THEN
    RAISE EXCEPTION 'preco_invalido: markup_varejo do lote difere do markup_varejo do preco' USING ERRCODE = 'P0001';
  END IF;

  -- 3. o preco, pelos mesmos gravadores internos de hoje: markups (so as chaves que vieram; o canal sem chave mantem o valor) e depois o preco fixo
  IF _preco ? 'markup_atacado' OR _preco ? 'markup_varejo' THEN
    PERFORM public._salvar_markups_produto_acabado_core(
      _id,
      CASE WHEN _preco ? 'markup_atacado' THEN (_preco ->> 'markup_atacado')::numeric ELSE v_mk_atacado END,
      CASE WHEN _preco ? 'markup_varejo' THEN (_preco ->> 'markup_varejo')::numeric ELSE v_mk_varejo END);
  END IF;
  IF v_toca_atacado OR v_toca_varejo THEN
    PERFORM public._salvar_precos_fixo_produto_acabado_core(
      _id, v_toca_atacado, (_preco ->> 'preco_atacado_fixo')::numeric, v_toca_varejo, (_preco ->> 'preco_varejo_fixo')::numeric);
  END IF;

  -- 4. cada gravacao de preco subiu o `rev` do produto: le de novo (a trava do produto e nossa) e entrega ao salvar, que confere de novo sem risco de conflito falso.
  SELECT pa.rev INTO v_rev FROM public.produtos_acabados pa WHERE pa.id = _id;
  RETURN public.salvar_produto_acabado(_id, _dados, _variantes, v_rev);
END
$function$
