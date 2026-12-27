CREATE OR REPLACE FUNCTION public._e2_grade_acerto_desfazer()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'UTC'
AS $function$
#variable_conflict use_column
DECLARE
  r record;
  v_dono jsonb;
  v_dono2 jsonb;
  v_atual jsonb;
  v_pulado text;
  v_motivo text;
  v_tab text;
  v_ent text;
  v_msg text;
  v_esp uuid[];
  v_novo uuid[];
  v_sil text;
  v_ma jsonb;
  v_md jsonb;
  v_d jsonb;
  v_restaurados integer := 0;
  v_editados jsonb := '[]'::jsonb;
  v_nao jsonb := '[]'::jsonb;
BEGIN
  -- DESFAZER do acerto (SO por ordem do dono; nenhuma volta depende dele): devolve o retrato de ANTES onde o estado de agora ainda e o de DEPOIS (o mais novo primeiro); o que mudou depois NAO e tocado:
  -- recebe desfeito_em + pulado = editado_depois e volta na lista. Card lacrado, custo fechado ou cores travadas pela Integracao agora: nao desfaz essa linha (ela segue aberta; volta na lista do retorno).
  -- Confere o retrato inteiro depois de devolver; se nao fechar, o sub-bloco desfaz so aquela linha. Cada linha devolvida deixa 1 evento na Auditoria (autor: sistema, motivo declarado).
  IF coalesce(current_setting('app.confirmo_acerto_e2', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'confirmacao_ausente: rode dentro de BEGIN com SET LOCAL app.confirmo_acerto_e2 = sim' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('lock_timeout', '3s', true);
  PERFORM set_config('app.audit_motivo', 'desfazer do acerto da ida E2', true);
  FOR r IN SELECT b.* FROM public._bkp_e2_grade_acerto b WHERE b.aplicado_em IS NOT NULL AND b.desfeito_em IS NULL AND b.pulado IS NULL ORDER BY b.modelo_id NULLS LAST, b.id DESC LOOP
    v_pulado := NULL;
    v_motivo := NULL;
    <<linha>>
    BEGIN
      v_dono := public._grade_comprado_dono(r.familia, r.produto_id);
      IF (v_dono ->> 'oc_id') IS NOT NULL THEN
        IF r.familia = 'pa' THEN
          PERFORM 1 FROM public.ocs_p_acabado o WHERE o.id = (v_dono ->> 'oc_id')::uuid FOR UPDATE;
        ELSE
          PERFORM 1 FROM public.ocs_importado o WHERE o.id = (v_dono ->> 'oc_id')::uuid FOR UPDATE;
        END IF;
      END IF;
      PERFORM public._grade_comprado_travar(ARRAY[(v_dono ->> 'modelo_id')::uuid], r.familia, ARRAY[r.produto_id]);
      v_dono2 := public._grade_comprado_dono(r.familia, r.produto_id);
      IF (v_dono2 ->> 'modelo_id') IS DISTINCT FROM (v_dono ->> 'modelo_id') OR (v_dono2 ->> 'oc_id') IS DISTINCT FROM (v_dono ->> 'oc_id') OR (v_dono2 ->> 'modelo_id') IS DISTINCT FROM r.modelo_id::text THEN
        v_motivo := 'vinculo_mudou';
        EXIT linha;
      END IF;
      v_atual := public._e2_grade_acerto_foto(r.familia, r.produto_id);
      IF v_atual IS DISTINCT FROM r.depois THEN
        v_pulado := 'editado_depois';
        EXIT linha;
      END IF;
      IF coalesce((v_dono2 ->> 'lacrado')::boolean, false) THEN
        v_motivo := 'card_lacrado_agora';
        EXIT linha;
      END IF;
      IF coalesce((v_dono2 ->> 'custo_fechado')::boolean, false) THEN
        v_motivo := 'custo_fechado_agora';
        EXIT linha;
      END IF;
      -- a real recebida ou confirmada pelo controle de qualidade e a Explosao enviada ao PCP nunca sao tocadas: se o recebimento, o controle de qualidade ou o envio vieram DEPOIS do acerto e devolver o retrato mudaria
      -- as linhas da Explosao, a linha INTEIRA fica como esta (produto e card tambem; devolver so uma parte deixaria o produto diferente da real). Linha em estado real cujo retrato de antes ja tinha a mesma Explosao segue desfazendo.
      IF r.modelo_id IS NOT NULL
         AND (coalesce(v_dono2 ->> 'estado', '') = 'real' OR EXISTS (SELECT 1 FROM public.cad c WHERE c.modelo_id = r.modelo_id AND coalesce(c.enviado_corte, false)))
         AND (r.antes -> 'cad_grades') IS DISTINCT FROM (v_atual -> 'cad_grades') THEN
        v_motivo := 'real_ou_enviado_depois';
        EXIT linha;
      END IF;
      IF r.modelo_id IS NOT NULL THEN
        SELECT ip.variantes_chaves INTO v_esp FROM public.integracao_produtos ip
         WHERE ip.modelo_id = r.modelo_id AND ip.tenant_id = r.tenant_id AND ip.estado IN ('integravel', 'integrado');
        IF FOUND AND v_esp IS NOT NULL THEN
          v_novo := ARRAY(SELECT DISTINCT public._sku_variante_key(nullif(e ->> 'cor_id', '')::uuid, nullif(e ->> 'cor_apelido_id', '')::uuid) FROM jsonb_array_elements(r.antes -> 'variantes') e ORDER BY 1);
          IF v_novo IS DISTINCT FROM v_esp THEN
            v_motivo := 'integracao_travada_agora';
            EXIT linha;
          END IF;
        END IF;
      END IF;
      v_tab := CASE WHEN r.familia = 'pa' THEN 'produtos_acabados' ELSE 'produtos_importados' END;
      v_ent := CASE WHEN r.familia = 'pa' THEN 'Produto Acabado' ELSE 'Produto Importado' END;
      -- grade do card de agora (antes de devolver): serve de base para o registro da volta, com as chaves da casa 'Grade v<n> <tamanho>'
      v_ma := coalesce((SELECT jsonb_object_agg(mg.variante_numero::text, jsonb_build_object('g', mg.grades)) FROM public.modelo_grades mg WHERE mg.modelo_id = r.modelo_id), '{}'::jsonb);
      BEGIN
        -- o UPDATE do produto fica sem o registro automatico (o evento proprio abaixo leva o autor e o motivo)
        v_sil := coalesce(current_setting('app.audit_silencio', true), '');
        PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN v_tab ELSE v_sil || ',' || v_tab END, true);
        IF r.familia = 'pa' THEN
          UPDATE public.produtos_acabados SET grade_proporcao = nullif(r.antes #> '{produto,grade_proporcao}', 'null'::jsonb), qtd_total = (r.antes #>> '{produto,qtd_total}')::integer, updated_at = now() WHERE id = r.produto_id;
          DELETE FROM public.produto_acabado_variantes WHERE produto_acabado_id = r.produto_id;
          INSERT INTO public.produto_acabado_variantes SELECT (jsonb_populate_record(NULL::public.produto_acabado_variantes, e)).* FROM jsonb_array_elements(r.antes -> 'variantes') e;
        ELSE
          UPDATE public.produtos_importados SET grade_proporcao = nullif(r.antes #> '{produto,grade_proporcao}', 'null'::jsonb), qtd_total = (r.antes #>> '{produto,qtd_total}')::integer, updated_at = now() WHERE id = r.produto_id;
          DELETE FROM public.produto_importado_variantes WHERE produto_importado_id = r.produto_id;
          INSERT INTO public.produto_importado_variantes SELECT (jsonb_populate_record(NULL::public.produto_importado_variantes, e)).* FROM jsonb_array_elements(r.antes -> 'variantes') e;
        END IF;
        PERFORM set_config('app.audit_silencio', v_sil, true);
        IF r.modelo_id IS NOT NULL THEN
          DELETE FROM public.modelo_grades WHERE modelo_id = r.modelo_id;
          INSERT INTO public.modelo_grades SELECT (jsonb_populate_record(NULL::public.modelo_grades, e)).* FROM jsonb_array_elements(r.antes -> 'modelo_grades') e;
          DELETE FROM public.cad_grades g USING public.cad c
           WHERE g.cad_id = c.id AND c.modelo_id = r.modelo_id
             AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r.antes -> 'cad_grades') e WHERE (e ->> 'id')::uuid = g.id);
          INSERT INTO public.cad_grades SELECT (jsonb_populate_record(NULL::public.cad_grades, e)).* FROM jsonb_array_elements(r.antes -> 'cad_grades') e
          ON CONFLICT (id) DO UPDATE SET cad_id = EXCLUDED.cad_id, variante_numero = EXCLUDED.variante_numero, grades_planejadas = EXCLUDED.grades_planejadas, grades_reais = EXCLUDED.grades_reais,
                                         grade_total_planejada = EXCLUDED.grade_total_planejada, grade_total_real = EXCLUDED.grade_total_real;
        END IF;
        IF public._e2_grade_acerto_foto(r.familia, r.produto_id) IS DISTINCT FROM r.antes THEN
          RAISE EXCEPTION 'acerto_desfazer_incoerente: o retrato nao fechou' USING ERRCODE = 'P0001';
        END IF;
        PERFORM public._audit_acao('editou', v_ent, v_tab, r.produto_id, r.tenant_id, 'Acerto da ida E2 desfeito', jsonb_build_object('Acerto da ida E2', jsonb_build_object('para', 'grade devolvida ao estado de antes')));
        -- o card tambem deixa o rastro da volta: o que mudou na grade do card e nas linhas da Explosao (planejada e real provisoria, 2 registros), com as chaves da casa 'Grade v<n> <tamanho>' (de/para)
        IF r.modelo_id IS NOT NULL THEN
          v_md := coalesce((SELECT jsonb_object_agg(mg.variante_numero::text, jsonb_build_object('g', mg.grades)) FROM public.modelo_grades mg WHERE mg.modelo_id = r.modelo_id), '{}'::jsonb);
          v_d := public._grade_comprado_diff(v_ma, v_md);
          IF v_d <> '{}'::jsonb THEN
            PERFORM public._audit_acao('editou', 'Grade', 'modelo_grades', r.modelo_id, r.tenant_id, 'Acerto da ida E2 desfeito: grade devolvida ao card', v_d);
          END IF;
          v_d := public._grade_comprado_diff(
            coalesce((SELECT jsonb_object_agg(e ->> 'variante_numero', jsonb_build_object('g', e -> 'grades_planejadas')) FROM jsonb_array_elements(r.depois -> 'cad_grades') e), '{}'::jsonb),
            coalesce((SELECT jsonb_object_agg(e ->> 'variante_numero', jsonb_build_object('g', e -> 'grades_planejadas')) FROM jsonb_array_elements(r.antes -> 'cad_grades') e), '{}'::jsonb));
          IF v_d <> '{}'::jsonb THEN
            PERFORM public._audit_acao('editou', 'Grade', 'cad_grades', r.modelo_id, r.tenant_id, 'Acerto da ida E2 desfeito: grade planejada da Explosao devolvida', v_d);
          END IF;
          v_d := public._grade_comprado_diff(
            coalesce((SELECT jsonb_object_agg(e ->> 'variante_numero', jsonb_build_object('g', e -> 'grades_reais')) FROM jsonb_array_elements(r.depois -> 'cad_grades') e), '{}'::jsonb),
            coalesce((SELECT jsonb_object_agg(e ->> 'variante_numero', jsonb_build_object('g', e -> 'grades_reais')) FROM jsonb_array_elements(r.antes -> 'cad_grades') e), '{}'::jsonb));
          IF v_d <> '{}'::jsonb THEN
            PERFORM public._audit_acao('editou', 'Grade', 'cad_grades', r.modelo_id, r.tenant_id, 'Acerto da ida E2 desfeito: grade real provisoria da Explosao devolvida', v_d);
          END IF;
        END IF;
      EXCEPTION WHEN SQLSTATE 'P0001' THEN
        GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
        IF btrim(split_part(v_msg, ':', 1)) <> 'acerto_desfazer_incoerente' THEN
          RAISE;
        END IF;
        v_motivo := 'restauro_incoerente';
      END;
    END linha;
    IF v_pulado IS NOT NULL THEN
      UPDATE public._bkp_e2_grade_acerto SET desfeito_em = now(), pulado = v_pulado WHERE id = r.id;
      v_editados := v_editados || jsonb_build_array(jsonb_build_object('id', r.id, 'familia', r.familia, 'produto_id', r.produto_id, 'pulado', v_pulado));
    ELSIF v_motivo IS NOT NULL THEN
      v_nao := v_nao || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('id', r.id, 'familia', r.familia, 'produto_id', r.produto_id, 'motivo', v_motivo,
                                                                                 'pulado', CASE WHEN v_motivo = 'real_ou_enviado_depois' THEN v_motivo END)));
    ELSE
      UPDATE public._bkp_e2_grade_acerto SET desfeito_em = now() WHERE id = r.id;
      v_restaurados := v_restaurados + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('restaurados', v_restaurados, 'editados_depois', v_editados, 'nao_desfeitos', v_nao);
END
$function$
