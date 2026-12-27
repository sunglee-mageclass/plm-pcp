CREATE OR REPLACE FUNCTION public._grade_comprado_oc_para_produto(_familia text, _item_id uuid, _motivo text, _inclui_recebido boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_prod uuid;
  v_status text;
  v_it_tenant uuid;
  v_grupo uuid;
  v_prop jsonb;
  v_grade jsonb;
  v_var jsonb;
  v_qtd_it integer;
  v_dono jsonb;
  v_pedida jsonb;
  v_lin jsonb;
  v_q jsonb;
  v_modelo uuid;
  v_ptenant uuid;
  v_pgrupo uuid;
  v_pprop jsonb;
  v_qtd0 integer;
  v_qtd1 integer;
  v_esp uuid[];
  v_novo uuid[];
  v_foto jsonb;
  v_antes jsonb;
  v_depois jsonb;
  v_diff jsonb;
  v_cores text;
  v_sil text;
  v_tab text;
  v_pc jsonb;
  v_nprop jsonb;
  v_ac boolean;
  v_mudou boolean := false;
  v_card jsonb;
  v_qv integer;
  v_soma numeric;
  v_pesos text;
  r record;
BEGIN
  -- a grade do PEDIDO (item da OC) manda no produto e, por ele, no card: proporcao e quantidade total do produto, as cores (variantes casadas por ordem: cor, apelido, quantidade = soma da pedida da cor; o peso da cor que o produto ja tem NUNCA muda;
  -- cor nova nasce com o peso do item (ou 0) e distribuicao vazia; cor que nao esta no item sai) e depois o card (grade e Explosao) pelo espelho do produto. Quem chama ja travou card e produto (ordem unica) e decidiu se o item foi tocado.
  -- Devolve {aplicou, pulou}: pulou = sem_produto | recebido | custo_fechado | nulo. Ordem: item (1) -> proporcao (2) -> cores travadas pela Integracao (4) -> custo fechado (3) -> produto (5) -> card (6)
  IF _familia IS DISTINCT FROM 'pa' AND _familia IS DISTINCT FROM 'pi' THEN
    RAISE EXCEPTION 'grade_comprado_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  IF _familia = 'pa' THEN
    SELECT it.produto_acabado_id, it.status, it.tenant_id, it.grupo_id, it.grade_proporcao, it.grade_detalhe, it.variantes, it.qtd_total
      INTO v_prod, v_status, v_it_tenant, v_grupo, v_prop, v_grade, v_var, v_qtd_it FROM public.ocs_p_acabado_itens it WHERE it.id = _item_id;
  ELSE
    SELECT it.produto_importado_id, it.status, it.tenant_id, it.grupo_id, it.grade_proporcao, it.grade_detalhe, it.variantes, it.qtd_total
      INTO v_prod, v_status, v_it_tenant, v_grupo, v_prop, v_grade, v_var, v_qtd_it FROM public.ocs_importado_itens it WHERE it.id = _item_id;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: item' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NOT NULL AND v_it_tenant IS DISTINCT FROM public.get_user_tenant_id() THEN
    RAISE EXCEPTION 'grade_comprado_sem_posse: item fora da loja' USING ERRCODE = '42501';
  END IF;
  -- (1) item sem produto, ou recebido (a grade real manda; so o acerto da reabertura do custo inclui o recebido)
  IF v_prod IS NULL THEN
    RETURN jsonb_build_object('aplicou', false, 'pulou', 'sem_produto');
  END IF;
  IF v_status = 'recebido' AND NOT coalesce(_inclui_recebido, false) THEN
    RETURN jsonb_build_object('aplicou', false, 'pulou', 'recebido');
  END IF;
  -- o produto (loja e grupo): lido antes das conferencias
  IF _familia = 'pa' THEN
    SELECT p.modelo_id, p.tenant_id, p.grupo_id, p.grade_proporcao, p.qtd_total INTO v_modelo, v_ptenant, v_pgrupo, v_pprop, v_qtd0 FROM public.produtos_acabados p WHERE p.id = v_prod;
    v_tab := 'produtos_acabados';
  ELSE
    SELECT p.modelo_id, p.tenant_id, p.grupo_id, p.grade_proporcao, p.qtd_total INTO v_modelo, v_ptenant, v_pgrupo, v_pprop, v_qtd0 FROM public.produtos_importados p WHERE p.id = v_prod;
    v_tab := 'produtos_importados';
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
  END IF;
  IF v_ptenant IS DISTINCT FROM v_it_tenant THEN
    RAISE EXCEPTION 'grade_comprado_sem_posse: produto fora da loja do pedido' USING ERRCODE = '42501';
  END IF;
  -- quem manda na grade, lido UMA vez: com a grade REAL (recebimento ou controle de qualidade confirmado) o pedido nao grava nada; so o acerto da reabertura do custo (_inclui_recebido) aplica, e a real nunca e tocada
  v_dono := public._grade_comprado_dono(_familia, v_prod);
  IF (v_dono ->> 'estado') = 'real' AND NOT coalesce(_inclui_recebido, false) THEN
    RETURN jsonb_build_object('aplicou', false, 'pulou', 'real');
  END IF;
  -- o grupo do pedido, se informado, tem de ser o do produto (a proporcao vale para o grupo do produto: acessorio guarda "UN"); item sem grupo (digitado a mao) vale o do produto
  IF v_grupo IS NOT NULL AND v_grupo IS DISTINCT FROM v_pgrupo THEN
    RAISE EXCEPTION 'grade_grupo_diferente: o grupo do pedido difere do grupo do produto' USING ERRCODE = 'P0001';
  END IF;
  -- (2) a pedida por cor confere com a proporcao do item e o grupo do PRODUTO; numero de cor so inteiro puro (falha fechada, antes de qualquer conta)
  v_pedida := public._pa_grade_pedida_only(coalesce(v_grade, '{}'::jsonb));
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_pedida) k WHERE k !~ '^[0-9]{1,9}$') THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: numero de cor do pedido invalido' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) <> count(DISTINCT k::integer) FROM jsonb_object_keys(v_pedida) k) THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cor repetida no pedido' USING ERRCODE = 'P0001';
  END IF;
  v_lin := coalesce((SELECT jsonb_agg(jsonb_build_object('variante_numero', k.key::integer, 'grades', public._grade_comprado_canon(k.value)) ORDER BY k.key::integer) FROM jsonb_each(v_pedida) k), '[]'::jsonb);
  v_var := CASE WHEN jsonb_typeof(v_var) = 'array' THEN v_var ELSE '[]'::jsonb END;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e WHERE jsonb_typeof(e) <> 'object' OR coalesce(e ->> 'ordem', '') !~ '^[0-9]{1,9}$') THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cada cor do pedido precisa de ordem inteira' USING ERRCODE = 'P0001';
  END IF;
  -- T4-m1: cor e apelido do pedido, quando vierem, so valem como identificador (uuid) em texto canonico; falha FECHADA aqui, antes de qualquer conversao (a Integracao, a loja e a gravacao convertem) e antes do custo fechado
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e
              WHERE nullif(e ->> 'cor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 OR nullif(e ->> 'cor_apelido_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cor ou apelido do pedido nao e um identificador valido' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_var) = 0 THEN
    -- item sem nenhuma cor (inclusive o legado com pedida e sem cores): nao ha grade a espelhar; apagar as cores do produto por um item em branco seria perder dado
    RETURN jsonb_build_object('aplicou', false, 'pulou', NULL::text);
  END IF;
  IF (SELECT count(*) <> count(DISTINCT (e ->> 'ordem')::integer) FROM jsonb_array_elements(v_var) e) THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: ordem de cor repetida' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT (l ->> 'variante_numero')::integer AS vn FROM jsonb_array_elements(v_lin) l WHERE public._grade_comprado_canon(l -> 'grades') <> '{}'::jsonb ORDER BY 1 LOOP
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e WHERE (e ->> 'ordem')::integer = r.vn) THEN
      RAISE EXCEPTION 'grade_cor_sem_variante: v%', r.vn USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- a quantidade total do item tem de ser a soma da pedida (o Salvar da OC deixa passar total 0 com pedida): recusa antes de qualquer gravacao
  -- T4-m1: soma em numeric e teto do inteiro ANTES do ::integer (pedida enorme gravada por chamada direta nao pode virar 22003 fora da lista de recusas); falha fechada
  v_soma := coalesce((SELECT sum((g.value #>> '{}')::numeric) FROM jsonb_array_elements(v_lin) l, jsonb_each(l -> 'grades') g), 0);
  IF v_soma < 0 OR v_soma > 2147483647 THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: quantidade pedida fora do limite' USING ERRCODE = 'P0001';
  END IF;
  v_qtd1 := v_soma::integer;
  IF v_qtd_it IS DISTINCT FROM v_qtd1 THEN
    RAISE EXCEPTION 'grade_total_invalido: o total do pedido difere da soma da pedida' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._grade_comprado_confere(v_pgrupo, v_prop, v_lin);
  -- (4) cores diferentes das que a Integracao travou (card integravel/integrado): recusa AQUI, com o motivo certo, e nao so no COMMIT (a trava das variantes e adiada); mesma comparacao dela
  IF v_modelo IS NOT NULL THEN
    SELECT ip.variantes_chaves INTO v_esp FROM public.integracao_produtos ip
     WHERE ip.modelo_id = v_modelo AND ip.tenant_id = v_ptenant AND ip.estado IN ('integravel', 'integrado');
    IF FOUND AND v_esp IS NOT NULL THEN
      v_novo := ARRAY(SELECT DISTINCT public._sku_variante_key(nullif(e ->> 'cor_id', '')::uuid, nullif(e ->> 'cor_apelido_id', '')::uuid) FROM jsonb_array_elements(v_var) e ORDER BY 1);
      IF v_novo IS DISTINCT FROM v_esp THEN
        RAISE EXCEPTION 'integracao_travado: variantes' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  -- (3) custo fechado: a grade fica travada; o pedido segue editavel mas a grade dele nao chega ao produto nem ao card (a reabertura do custo aplica); sem erro e sem gravar
  IF coalesce((v_dono ->> 'custo_fechado')::boolean, false) THEN
    RETURN jsonb_build_object('aplicou', false, 'pulou', 'custo_fechado');
  END IF;
  -- cor e apelido do pedido so valem se forem da loja do produto (nada de cor de outra loja gravada em variante)
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e
              WHERE (nullif(e ->> 'cor_id', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cores c WHERE c.id = (e ->> 'cor_id')::uuid AND c.tenant_id = v_ptenant))
                 OR (nullif(e ->> 'cor_apelido_id', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cores_apelido ap WHERE ap.id = (e ->> 'cor_apelido_id')::uuid AND ap.tenant_id = v_ptenant))) THEN
    RAISE EXCEPTION 'loja_diferente: cor do pedido e de outra loja' USING ERRCODE = 'P0001';
  END IF;
  -- (5) o produto: proporcao e quantidade total (UM UPDATE) e as cores
  v_foto := public._grade_comprado_produto_foto(_familia, v_prod);
  v_pc := public._grade_comprado_prop_canon(v_pprop);
  v_nprop := public._grade_comprado_prop_canon(v_prop);
  v_ac := public._grupo_eh_acessorio(v_pgrupo);
  -- grade de antes e de agora por cor (so para a Auditoria): {ordem: {g: grade por tamanho}}
  SELECT coalesce(jsonb_object_agg(x.ordem::text, jsonb_build_object('g', x.g)), '{}'::jsonb) INTO v_antes
    FROM (SELECT pv.ordem, public._grade_comprado_canon(public._pa_grade_variante(v_pgrupo, v_pc, pv.qtd)) AS g
            FROM (SELECT a.ordem, a.qtd FROM public.produto_acabado_variantes a WHERE _familia = 'pa' AND a.produto_acabado_id = v_prod
                  UNION ALL
                  SELECT b.ordem, b.qtd FROM public.produto_importado_variantes b WHERE _familia = 'pi' AND b.produto_importado_id = v_prod) pv
           WHERE pv.qtd > 0 AND (v_ac OR v_pc <> '{}'::jsonb)) x
   WHERE x.g <> '{}'::jsonb;
  v_depois := coalesce((SELECT jsonb_object_agg(l ->> 'variante_numero', jsonb_build_object('g', l -> 'grades')) FROM jsonb_array_elements(v_lin) l WHERE public._grade_comprado_canon(l -> 'grades') <> '{}'::jsonb), '{}'::jsonb);
  v_q := coalesce((SELECT jsonb_object_agg(l ->> 'variante_numero', (SELECT coalesce(sum((g.value #>> '{}')::numeric), 0) FROM jsonb_each(l -> 'grades') g)) FROM jsonb_array_elements(v_lin) l), '{}'::jsonb);
  FOR r IN SELECT (e ->> 'ordem')::integer AS ordem, nullif(e ->> 'cor_id', '')::uuid AS cor, nullif(e ->> 'cor_apelido_id', '')::uuid AS ap,
                  CASE WHEN (e ->> 'peso') ~ '^[0-9]{1,6}([.][0-9]{1,2})?$' THEN CASE WHEN (e ->> 'peso')::numeric > 0 THEN (e ->> 'peso')::numeric END END AS peso
             FROM jsonb_array_elements(v_var) e ORDER BY 1 LOOP
    v_qv := coalesce((v_q ->> r.ordem::text)::numeric, 0)::integer;
    -- T4-c4b: o peso de uma cor que o produto JA tem (casada por ordem) NUNCA muda pela OC; so a cor NOVA nasce com o peso do item (ou 0) e entra na lista de pesos da Auditoria (nome da cor so da loja do produto)
    IF NOT EXISTS (SELECT 1 FROM public.produto_acabado_variantes z WHERE _familia = 'pa' AND z.produto_acabado_id = v_prod AND z.ordem = r.ordem
                   UNION ALL
                   SELECT 1 FROM public.produto_importado_variantes z WHERE _familia = 'pi' AND z.produto_importado_id = v_prod AND z.ordem = r.ordem) THEN
      v_pesos := coalesce(v_pesos || '; ', '') || 'v' || r.ordem || coalesce(' ' || (SELECT nullif(concat_ws('/', c.nome, ap.nome), '')
                                                                                  FROM (SELECT 1) z LEFT JOIN public.cores c ON c.id = r.cor AND c.tenant_id = v_ptenant
                                                                                                    LEFT JOIN public.cores_apelido ap ON ap.id = r.ap AND ap.tenant_id = v_ptenant), '') || ': ' || coalesce(r.peso, 0)::text;
    END IF;
    IF _familia = 'pa' THEN
      IF EXISTS (SELECT 1 FROM public.produto_acabado_variantes pv WHERE pv.produto_acabado_id = v_prod AND pv.ordem = r.ordem) THEN
        UPDATE public.produto_acabado_variantes pv SET cor_id = r.cor, cor_apelido_id = r.ap, qtd = v_qv
         WHERE pv.produto_acabado_id = v_prod AND pv.ordem = r.ordem
           AND (pv.cor_id, pv.cor_apelido_id, pv.qtd) IS DISTINCT FROM (r.cor, r.ap, v_qv);
      ELSE
        INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)
        VALUES (v_ptenant, v_prod, r.ordem, r.cor, r.ap, coalesce(r.peso, 0), v_qv, '{}'::jsonb);
      END IF;
    ELSE
      IF EXISTS (SELECT 1 FROM public.produto_importado_variantes pv WHERE pv.produto_importado_id = v_prod AND pv.ordem = r.ordem) THEN
        UPDATE public.produto_importado_variantes pv SET cor_id = r.cor, cor_apelido_id = r.ap, qtd = v_qv
         WHERE pv.produto_importado_id = v_prod AND pv.ordem = r.ordem
           AND (pv.cor_id, pv.cor_apelido_id, pv.qtd) IS DISTINCT FROM (r.cor, r.ap, v_qv);
      ELSE
        INSERT INTO public.produto_importado_variantes (tenant_id, produto_importado_id, ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao)
        VALUES (v_ptenant, v_prod, r.ordem, r.cor, r.ap, coalesce(r.peso, 0), v_qv, '{}'::jsonb);
      END IF;
    END IF;
  END LOOP;
  -- a cor que nao esta no item sai
  IF _familia = 'pa' THEN
    DELETE FROM public.produto_acabado_variantes pv WHERE pv.produto_acabado_id = v_prod AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e WHERE (e ->> 'ordem')::integer = pv.ordem);
  ELSE
    DELETE FROM public.produto_importado_variantes pv WHERE pv.produto_importado_id = v_prod AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e WHERE (e ->> 'ordem')::integer = pv.ordem);
  END IF;
  -- UM so UPDATE do produto (o registro automatico dele fica calado so em volta; o evento proprio abaixo leva o autor)
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN v_tab ELSE v_sil || ',' || v_tab END, true);
  IF _familia = 'pa' THEN
    UPDATE public.produtos_acabados SET grade_proporcao = coalesce(v_prop, '{}'::jsonb), qtd_total = v_qtd1, updated_at = now()
     WHERE id = v_prod AND (grade_proporcao IS DISTINCT FROM coalesce(v_prop, '{}'::jsonb) OR qtd_total IS DISTINCT FROM v_qtd1);
  ELSE
    UPDATE public.produtos_importados SET grade_proporcao = coalesce(v_prop, '{}'::jsonb), qtd_total = v_qtd1, updated_at = now()
     WHERE id = v_prod AND (grade_proporcao IS DISTINCT FROM coalesce(v_prop, '{}'::jsonb) OR qtd_total IS DISTINCT FROM v_qtd1);
  END IF;
  PERFORM set_config('app.audit_silencio', v_sil, true);
  v_mudou := public._grade_comprado_produto_foto(_familia, v_prod) IS DISTINCT FROM v_foto;
  IF v_mudou THEN
    IF _familia = 'pa' THEN
      PERFORM public._pa_recomputar_precos_modelo(v_prod);
    ELSE
      PERFORM public._imp_recomputar_precos_modelo(v_prod);
    END IF;
    -- Auditoria: autor e hora pelo registro da casa; chaves 'Grade v<n> <tamanho>' (quantidade de grade nao e dado de custo), a quantidade total, a proporcao e o nome das cores que mudaram (so cor e apelido da MESMA loja do produto)
    v_diff := public._grade_comprado_diff(v_antes, v_depois);
    IF v_qtd0 IS DISTINCT FROM v_qtd1 THEN
      v_diff := v_diff || jsonb_build_object('qtd_total', jsonb_build_object('de', v_qtd0, 'para', v_qtd1));
    END IF;
    IF v_pc IS DISTINCT FROM v_nprop THEN
      v_diff := v_diff || jsonb_build_object('Proporcao', jsonb_build_object('de', regexp_replace(v_pc::text, '[^ -~]', '?', 'g'), 'para', regexp_replace(v_nprop::text, '[^ -~]', '?', 'g')));
    END IF;
    SELECT string_agg('v' || d.vn || coalesce(' ' || n.nome, '') || CASE WHEN n.vn IS NULL THEN ' (saiu)' ELSE '' END, '; ' ORDER BY d.vn) INTO v_cores
      FROM (SELECT DISTINCT (substring(k from '^Grade v([0-9]+) '))::integer AS vn FROM jsonb_object_keys(v_diff) k WHERE k ~ '^Grade v[0-9]+ '
            UNION
            SELECT (a.e ->> 0)::integer FROM jsonb_array_elements(coalesce(v_foto -> 'variantes', '[]'::jsonb)) a(e)
             WHERE (a.e ->> 0)::integer NOT IN (SELECT ((v.e ->> 0))::integer FROM jsonb_array_elements(public._grade_comprado_produto_foto(_familia, v_prod) -> 'variantes') v(e)
                                                 WHERE (v.e ->> 1) IS NOT DISTINCT FROM (a.e ->> 1) AND (v.e ->> 2) IS NOT DISTINCT FROM (a.e ->> 2))
            UNION
            SELECT (v.e ->> 0)::integer FROM jsonb_array_elements(public._grade_comprado_produto_foto(_familia, v_prod) -> 'variantes') v(e)
             WHERE (v.e ->> 0)::integer NOT IN (SELECT (a.e ->> 0)::integer FROM jsonb_array_elements(coalesce(v_foto -> 'variantes', '[]'::jsonb)) a(e)
                                                 WHERE (v.e ->> 1) IS NOT DISTINCT FROM (a.e ->> 1) AND (v.e ->> 2) IS NOT DISTINCT FROM (a.e ->> 2))) d
      LEFT JOIN LATERAL (
        SELECT q.vn, nullif(concat_ws('/', c.nome, ap.nome), '') AS nome
          FROM (SELECT pv.ordem AS vn, pv.cor_id, pv.cor_apelido_id FROM public.produto_acabado_variantes pv WHERE _familia = 'pa' AND pv.produto_acabado_id = v_prod AND pv.ordem = d.vn
                UNION ALL
                SELECT pv.ordem, pv.cor_id, pv.cor_apelido_id FROM public.produto_importado_variantes pv WHERE _familia = 'pi' AND pv.produto_importado_id = v_prod AND pv.ordem = d.vn) q
          LEFT JOIN public.cores c ON c.id = q.cor_id AND c.tenant_id = v_ptenant
          LEFT JOIN public.cores_apelido ap ON ap.id = q.cor_apelido_id AND ap.tenant_id = v_ptenant) n ON true;
    IF v_cores IS NOT NULL THEN
      v_diff := v_diff || jsonb_build_object('Cores', jsonb_build_object('para', v_cores));
    END IF;
    -- T4-c4b: chave de TEXTO (nao some para quem nao ve custo) com o peso de cada cor NOVA; o peso de cor que ja existia nao muda pela OC e por isso nao aparece
    IF v_pesos IS NOT NULL THEN
      v_diff := v_diff || jsonb_build_object('Pesos', jsonb_build_object('para', v_pesos));
    END IF;
    IF v_diff <> '{}'::jsonb THEN
      PERFORM public._audit_acao('editou', CASE WHEN _familia = 'pa' THEN 'Produto Acabado' ELSE 'Produto Importado' END, v_tab, v_prod, v_ptenant,
                                 coalesce(nullif(btrim(_motivo), ''), 'Grade espelhada da OC'), v_diff);
    END IF;
  END IF;
  -- (6) o card (grade e Explosao) acompanha o produto; a foto de antes serve para nomear a cor que saiu (a chamada consome e limpa)
  PERFORM set_config('app.e2g_foto_antes', v_foto::text, true);
  v_card := public._grade_comprado_produto_para_card(_familia, v_prod, _motivo);
  RETURN jsonb_build_object('aplicou', v_mudou OR coalesce((v_card ->> 'mudou')::boolean, false), 'pulou', NULL::text);
END
$function$
