CREATE OR REPLACE FUNCTION public._e2_grade_acerto_lista_core(_familia text DEFAULT NULL::text, _produto_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(tenant_id uuid, loja text, familia text, produto_id uuid, modelo_id uuid, ref text, nome text, estado text, fonte text, acao text, muda jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  r record;
  v_dono jsonb;
  v_estado text;
  v_item uuid;
  v_fonte text;
  v_acessorio boolean;
  v_prop jsonb;
  v_pg jsonb;
  v_cg jsonb;
  v_card_dif boolean;
  v_oc_dif boolean;
  v_sem_prop boolean;
  v_anom text;
  v_inv text;
  v_fora text;
  v_integ boolean;
  v_acao text;
  v_motivo text;
  v_loja text;
  v_ctenant uuid;
  v_it_tenant uuid;
  v_it_grupo uuid;
  v_it_prop jsonb;
  v_it_grade jsonb;
  v_it_var jsonb;
  v_it_qtd integer;
  v_pedida jsonb;
  v_var jsonb;
  v_lin jsonb;
  v_soma numeric;
  v_img_it jsonb;
  v_img_p jsonb;
  v_esp uuid[];
  v_novo uuid[];
  v_msg text;
  v_muda jsonb;
BEGIN
  -- LISTA do acerto da ida (so leitura): todo produto acabado/importado cujo CARD difere do produto OU cujo item de OC (encomendado ou recebido) difere do produto, com a acao que o acerto tomaria.
  -- _familia/_produto_id nulos = todos; com valor = so aquele produto (o acerto reavalia a linha depois de travar). Nunca grava (o teste prova).
  -- Acoes (primeira que casa): pula_anomalia (card de outra loja, card com 2 produtos, item de outra loja) -> pula_lacrado -> pula_custo_fechado -> [fonte oc] pula_oc_invalida (sem cores, grupo diferente, cor de outra loja, dado malformado,
  -- total diferente da pedida) -> [fonte oc] pula_oc_fora_proporcao -> [fonte oc] pula_integrado_cor (cores do pedido diferem das chaves da Integracao: o mesmo criterio da funcao do pedido) -> [fonte produto]
  -- pula_sem_proporcao (nao-acessorio sem proporcao e com pecas) -> acerta. fonte = oc quando o produto tem item de pedido (o pedido manda), senao produto (o produto manda no card).
  IF _familia IS NOT NULL AND _familia NOT IN ('pa', 'pi') THEN
    RAISE EXCEPTION 'acerto_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN
    SELECT 'pa'::text AS fam, p.id AS pid, p.tenant_id AS ptenant, p.modelo_id AS pmodelo, p.grupo_id AS pgrupo, p.grade_proporcao AS pprop, p.qtd_total AS pqtd, p.ref AS pref, p.nome AS pnome
      FROM public.produtos_acabados p WHERE (_familia IS NULL OR _familia = 'pa') AND (_produto_id IS NULL OR p.id = _produto_id)
    UNION ALL
    SELECT 'pi'::text, p.id, p.tenant_id, p.modelo_id, p.grupo_id, p.grade_proporcao, p.qtd_total, p.ref, p.nome
      FROM public.produtos_importados p WHERE (_familia IS NULL OR _familia = 'pi') AND (_produto_id IS NULL OR p.id = _produto_id)
    ORDER BY 1, 2
  LOOP
    v_dono := public._grade_comprado_dono(r.fam, r.pid);
    v_estado := v_dono ->> 'estado';
    v_item := nullif(v_dono ->> 'item_id', '')::uuid;
    v_fonte := CASE WHEN v_item IS NOT NULL THEN 'oc' ELSE 'produto' END;
    v_acessorio := coalesce(public._grupo_eh_acessorio(r.pgrupo), false);
    v_prop := public._grade_comprado_prop_canon(r.pprop);
    v_anom := NULL;
    v_inv := NULL;
    v_fora := NULL;
    v_integ := false;
    v_oc_dif := false;
    v_card_dif := false;
    v_sem_prop := false;
    v_it_tenant := NULL;
    v_esp := NULL;
    -- (a) o card difere do produto? mesma conta da sondagem: a grade do produto (proporcao x quantidade por cor) contra as linhas do card, so as cores com grade
    IF r.pmodelo IS NOT NULL THEN
      v_sem_prop := NOT v_acessorio AND v_prop = '{}'::jsonb AND EXISTS (SELECT 1 FROM (SELECT a.qtd FROM public.produto_acabado_variantes a WHERE r.fam = 'pa' AND a.produto_acabado_id = r.pid
                   UNION ALL
                   SELECT b.qtd FROM public.produto_importado_variantes b WHERE r.fam = 'pi' AND b.produto_importado_id = r.pid) v WHERE v.qtd > 0);
      IF v_sem_prop THEN
        v_pg := '{}'::jsonb;
      ELSE
        v_pg := coalesce((SELECT jsonb_object_agg(x.ordem::text, x.g)
                            FROM (SELECT v.ordem, public._grade_comprado_canon(public._pa_grade_variante(r.pgrupo, v_prop, v.qtd)) AS g FROM (SELECT a.ordem, a.qtd FROM public.produto_acabado_variantes a WHERE r.fam = 'pa' AND a.produto_acabado_id = r.pid
                   UNION ALL
                   SELECT b.ordem, b.qtd FROM public.produto_importado_variantes b WHERE r.fam = 'pi' AND b.produto_importado_id = r.pid) v WHERE v.qtd > 0) x
                           WHERE x.g <> '{}'::jsonb), '{}'::jsonb);
      END IF;
      v_cg := coalesce((SELECT jsonb_object_agg(mg.variante_numero::text, public._grade_comprado_canon(mg.grades))
                          FROM public.modelo_grades mg WHERE mg.modelo_id = r.pmodelo AND public._grade_comprado_canon(mg.grades) <> '{}'::jsonb), '{}'::jsonb);
      v_card_dif := v_pg IS DISTINCT FROM v_cg;
    END IF;
    -- (b) o item de OC difere do produto? valida o item como a funcao do pedido valida (a rodada nunca depende desta lista para nao quebrar: ela repete a conferencia por linha)
    IF v_item IS NOT NULL THEN
      IF r.fam = 'pa' THEN
        SELECT it.tenant_id, it.grupo_id, it.grade_proporcao, it.grade_detalhe, it.variantes, it.qtd_total
          INTO v_it_tenant, v_it_grupo, v_it_prop, v_it_grade, v_it_var, v_it_qtd FROM public.ocs_p_acabado_itens it WHERE it.id = v_item;
      ELSE
        SELECT it.tenant_id, it.grupo_id, it.grade_proporcao, it.grade_detalhe, it.variantes, it.qtd_total
          INTO v_it_tenant, v_it_grupo, v_it_prop, v_it_grade, v_it_var, v_it_qtd FROM public.ocs_importado_itens it WHERE it.id = v_item;
      END IF;
      BEGIN
        v_pedida := public._pa_grade_pedida_only(coalesce(v_it_grade, '{}'::jsonb));
        v_var := CASE WHEN jsonb_typeof(v_it_var) = 'array' THEN v_it_var ELSE '[]'::jsonb END;
        IF v_it_grupo IS NOT NULL AND v_it_grupo IS DISTINCT FROM r.pgrupo THEN
          v_inv := 'grupo_diferente';
        ELSIF EXISTS (SELECT 1 FROM jsonb_object_keys(v_pedida) k WHERE k !~ '^[0-9]{1,9}$') THEN
          v_inv := 'cor_do_pedido_invalida';
        ELSIF (SELECT count(*) <> count(DISTINCT k::integer) FROM jsonb_object_keys(v_pedida) k) THEN
          v_inv := 'cor_repetida_no_pedido';
        ELSIF EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e WHERE jsonb_typeof(e) <> 'object' OR coalesce(e ->> 'ordem', '') !~ '^[0-9]{1,9}$') THEN
          v_inv := 'ordem_de_cor_invalida';
        ELSIF EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e
                       WHERE nullif(e ->> 'cor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR nullif(e ->> 'cor_apelido_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN
          v_inv := 'cor_ou_apelido_invalido';
        ELSIF jsonb_array_length(v_var) = 0 THEN
          v_inv := 'sem_cores';
        ELSIF (SELECT count(*) <> count(DISTINCT (e ->> 'ordem')::integer) FROM jsonb_array_elements(v_var) e) THEN
          v_inv := 'ordem_de_cor_repetida';
        END IF;
        -- cor e apelido do pedido so valem se forem da loja do produto (a mesma conferencia que o pedido faz ao gravar): senao a linha nunca sairia da lista
        IF v_inv IS NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e
                                      WHERE (nullif(e ->> 'cor_id', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cores c WHERE c.id = (e ->> 'cor_id')::uuid AND c.tenant_id = r.ptenant))
                                         OR (nullif(e ->> 'cor_apelido_id', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cores_apelido ap WHERE ap.id = (e ->> 'cor_apelido_id')::uuid AND ap.tenant_id = r.ptenant))) THEN
          v_inv := 'cor_de_outra_loja';
        END IF;
        IF v_inv IS NULL THEN
          v_lin := coalesce((SELECT jsonb_agg(jsonb_build_object('variante_numero', k.key::integer, 'grades', public._grade_comprado_canon(k.value)) ORDER BY k.key::integer) FROM jsonb_each(v_pedida) k), '[]'::jsonb);
          IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_lin) l
                      WHERE public._grade_comprado_canon(l -> 'grades') <> '{}'::jsonb
                        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_var) e WHERE (e ->> 'ordem')::integer = (l ->> 'variante_numero')::integer)) THEN
            v_inv := 'cor_sem_variante';
          END IF;
        END IF;
        IF v_inv IS NULL THEN
          v_soma := coalesce((SELECT sum((g.value #>> '{}')::numeric) FROM jsonb_array_elements(v_lin) l, jsonb_each(l -> 'grades') g), 0);
          IF v_soma < 0 OR v_soma > 2147483647 THEN
            v_inv := 'quantidade_fora_do_limite';
          ELSIF v_it_qtd IS DISTINCT FROM v_soma::integer THEN
            v_inv := 'total_diferente_da_pedida';
          END IF;
        END IF;
        IF v_inv IS NULL THEN
          BEGIN
            PERFORM public._grade_comprado_confere(r.pgrupo, v_it_prop, v_lin);
          EXCEPTION WHEN SQLSTATE 'P0001' THEN
            GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
            v_fora := coalesce(nullif(btrim(split_part(v_msg, ':', 1)), ''), 'fora_da_proporcao');
          END;
        END IF;
        IF v_inv IS NULL AND r.pmodelo IS NOT NULL THEN
          SELECT ip.variantes_chaves INTO v_esp FROM public.integracao_produtos ip
           WHERE ip.modelo_id = r.pmodelo AND ip.tenant_id = r.ptenant AND ip.estado IN ('integravel', 'integrado');
          IF FOUND AND v_esp IS NOT NULL THEN
            v_novo := ARRAY(SELECT DISTINCT public._sku_variante_key(nullif(e ->> 'cor_id', '')::uuid, nullif(e ->> 'cor_apelido_id', '')::uuid) FROM jsonb_array_elements(v_var) e ORDER BY 1);
            v_integ := v_novo IS DISTINCT FROM v_esp;
          END IF;
        END IF;
        -- a imagem do pedido contra a do produto: quando o dado nao da para ler, conta como diferente
        BEGIN
          v_img_it := coalesce((SELECT jsonb_agg(jsonb_build_array((e ->> 'ordem')::integer, lower(nullif(e ->> 'cor_id', '')), lower(nullif(e ->> 'cor_apelido_id', '')),
                                                                     (SELECT coalesce(sum((g.value #>> '{}')::numeric), 0) FROM jsonb_each(v_pedida -> (e ->> 'ordem')) g)) ORDER BY (e ->> 'ordem')::integer)
                                  FROM jsonb_array_elements(v_var) e), '[]'::jsonb);
          v_img_p := coalesce((SELECT jsonb_agg(jsonb_build_array(v.ordem, lower(v.cor_id::text), lower(v.cor_apelido_id::text), v.qtd::numeric) ORDER BY v.ordem)
                                 FROM (SELECT a.ordem, a.cor_id, a.cor_apelido_id, a.qtd FROM public.produto_acabado_variantes a WHERE r.fam = 'pa' AND a.produto_acabado_id = r.pid
                   UNION ALL
                   SELECT b.ordem, b.cor_id, b.cor_apelido_id, b.qtd FROM public.produto_importado_variantes b WHERE r.fam = 'pi' AND b.produto_importado_id = r.pid) v), '[]'::jsonb);
          v_oc_dif := public._grade_comprado_prop_canon(v_it_prop) IS DISTINCT FROM v_prop OR v_it_qtd IS DISTINCT FROM r.pqtd OR v_img_it IS DISTINCT FROM v_img_p;
        EXCEPTION WHEN OTHERS THEN
          v_oc_dif := true;
        END;
      EXCEPTION WHEN OTHERS THEN
        v_inv := 'dado_malformado';
        v_oc_dif := true;
      END;
    END IF;
    IF NOT v_card_dif AND NOT v_oc_dif THEN
      CONTINUE;
    END IF;
    -- anomalias (loja, vinculo duplo): conferidas ANTES de qualquer trava, porque sem usuario a trava nao confere posse
    IF r.pmodelo IS NOT NULL THEN
      SELECT m.tenant_id INTO v_ctenant FROM public.modelos m WHERE m.id = r.pmodelo;
      IF v_ctenant IS DISTINCT FROM r.ptenant THEN
        v_anom := 'card_de_outra_loja';
      ELSIF (SELECT count(*) FROM public._grade_comprado_produto_do_card(r.pmodelo)) > 1 THEN
        v_anom := 'card_com_dois_produtos';
      END IF;
    END IF;
    IF v_anom IS NULL AND v_item IS NOT NULL AND v_it_tenant IS DISTINCT FROM r.ptenant THEN
      v_anom := 'item_de_outra_loja';
    END IF;
    v_acao := CASE
      WHEN v_anom IS NOT NULL THEN 'pula_anomalia'
      WHEN coalesce((v_dono ->> 'lacrado')::boolean, false) THEN 'pula_lacrado'
      WHEN coalesce((v_dono ->> 'custo_fechado')::boolean, false) THEN 'pula_custo_fechado'
      WHEN v_fonte = 'oc' AND v_inv IS NOT NULL THEN 'pula_oc_invalida'
      WHEN v_fonte = 'oc' AND v_fora IS NOT NULL THEN 'pula_oc_fora_proporcao'
      WHEN v_fonte = 'oc' AND v_integ THEN 'pula_integrado_cor'
      WHEN v_fonte = 'produto' AND v_sem_prop THEN 'pula_sem_proporcao'
      ELSE 'acerta' END;
    v_motivo := CASE v_acao
      WHEN 'pula_anomalia' THEN v_anom
      WHEN 'pula_lacrado' THEN 'card_lacrado'
      WHEN 'pula_custo_fechado' THEN 'custo_fechado'
      WHEN 'pula_oc_invalida' THEN v_inv
      WHEN 'pula_oc_fora_proporcao' THEN v_fora
      WHEN 'pula_integrado_cor' THEN 'cores_do_pedido_diferem_das_da_integracao'
      WHEN 'pula_sem_proporcao' THEN 'produto_sem_proporcao'
      ELSE NULL END;
    SELECT t.nome::text INTO v_loja FROM public.tenants t WHERE t.id = r.ptenant;
    v_muda := jsonb_strip_nulls(jsonb_build_object('card_difere', v_card_dif, 'oc_difere', v_oc_dif, 'oc_numero', v_dono ->> 'oc_numero', 'motivo', v_motivo,
                                                   'qtd_total_produto', r.pqtd, 'qtd_total_item', CASE WHEN v_item IS NOT NULL THEN v_it_qtd END));
    RETURN QUERY SELECT r.ptenant, v_loja, r.fam, r.pid, r.pmodelo, r.pref::text, r.pnome::text, v_estado, v_fonte, v_acao, v_muda;
  END LOOP;
  RETURN;
END
$function$
