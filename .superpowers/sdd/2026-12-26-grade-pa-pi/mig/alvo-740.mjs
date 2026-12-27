// Alvo 740 do gerador `gerar-e2.mjs` (Tarefa 4: OC -> PRODUTO -> CARD e reabrir o custo, migration 20261231999740). Dados do alvo: funcoes novas (corpo ASCII escrito aqui), trocas exatas nos textos vivos e as
// redefinidas com o md5 de ANTES. Nada de corpo editado a mao na migration: mude este arquivo e gere de novo (`node gerar-e2.mjs 740`).
// ETAPA (i) (esta): `_grade_comprado_item_foto`, `_grade_comprado_oc_para_produto` e o Salvar dos itens da OC (PA e PI). ETAPAS (ii) vincular/Tirar da OC/reabrir custo e (iii) receber/Explosao: acrescentam redefinidas AQUI e regeram.
import { DEPS_720 } from "./alvo-730.mjs";

// as 4 funcoes novas da 999730 (Tarefa 3) que a 740 vai usar nas etapas seguintes (travar o card, estado do card): so conferidas (md5 do texto vivo)
export const DEPS_730 = [
  ["public._grade_comprado_foto_card(uuid)", "f7af90656d38a82c34c4bbd13edebf6f"],
  ["public._grade_comprado_estado_card(uuid)", "04929fd020a551c9c232596734d2f885"],
  ["public._grade_comprado_travar_card(uuid)", "e091c270bb729a698c24cde9974e579f"],
  ["public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)", "7fa5019d199f99eebf0016539469293e"],
];

const FN = (nome, args, ret, estavel, corpo) => `CREATE OR REPLACE FUNCTION public.${nome}(${args})
 RETURNS ${ret}
 LANGUAGE plpgsql${estavel ? "\n STABLE" : ""}
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
${corpo}$function$
`;

export const NOVAS_740 = [
  {
    nome: "item_foto",
    sig: "public._grade_comprado_item_foto(jsonb,jsonb,jsonb,integer)",
    sql: FN("_grade_comprado_item_foto", "_prop jsonb, _grade jsonb, _variantes jsonb, _qtd integer", "jsonb", true, `BEGIN
  -- retrato CANONICO do que o item da OC diz da grade (proporcao canonica, quantidade total, pedida por cor sem celula zerada, cores como ordem/cor/apelido/peso): dois retratos iguais = o item nao foi tocado (formato, ordem das chaves e celula zerada nao contam)
  RETURN jsonb_build_object(
    'prop', public._grade_comprado_prop_canon(_prop),
    'qtd', coalesce(_qtd, 0),
    'pedida', coalesce((SELECT jsonb_object_agg(o.key, o.g) FROM (SELECT k.key, public._grade_comprado_canon(k.value) AS g FROM jsonb_each(public._pa_grade_pedida_only(coalesce(_grade, '{}'::jsonb))) k) o WHERE o.g <> '{}'::jsonb), '{}'::jsonb),
    'cores', coalesce((SELECT jsonb_agg(q.e ORDER BY q.e::text)
                         FROM (SELECT jsonb_build_array(x.value ->> 'ordem', x.value ->> 'cor_id', x.value ->> 'cor_apelido_id', coalesce(x.value -> 'peso', '0'::jsonb)) AS e
                                 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_variantes) = 'array' THEN _variantes ELSE '[]'::jsonb END) x) q), '[]'::jsonb));
END
`),
  },
  {
    nome: "oc_para_produto",
    sig: "public._grade_comprado_oc_para_produto(text,uuid,text,boolean)",
    sql: FN("_grade_comprado_oc_para_produto", "_familia text, _item_id uuid, _motivo text, _inclui_recebido boolean DEFAULT false", "jsonb", false, `DECLARE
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
`),
  },
];

// ───────────────────────── trocas nos textos vivos ─────────────────────────
// fragmentos por familia: pa = ocs_p_acabado_itens / produto_acabado_id / produtos_acabados; pi = ocs_importado_itens / produto_importado_id / produtos_importados
const trava = (fam, oc, itens, prodCol, prodTab) =>
  `  SELECT empresa_id, numero INTO v_empresa, v_e2_num FROM public.${oc} WHERE id = v_oc_id;
  -- [e2 grade] ordem unica de travas (card, CAD, card, produto) ANTES de qualquer produto do pedido (o gatilho do item trava o produto a cada item e o espelho trava o card): os produtos dos itens gravados e do payload que sao DESTA loja
  -- (os de fora seguem como antes: a trava de loja do item recusa). Depois da trava le o vinculo de novo: se algum produto trocou de card no meio, outra pessoa mexeu.
  -- T4-m1 (dados forjados, falha FECHADA antes de gravar item ou grade): cor/apelido que nao e identificador (uuid) em texto canonico e quantidade pedida acima do inteiro; so olha lista/objeto bem formados (nada de 22023 aqui)
  IF jsonb_typeof(_itens) = 'array' AND EXISTS (
       SELECT 1 FROM jsonb_array_elements(_itens) x
        WHERE jsonb_typeof(x) = 'object'
          AND (EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(x -> 'variantes') = 'array' THEN x -> 'variantes' ELSE '[]'::jsonb END) e
                        WHERE jsonb_typeof(e) = 'object'
                          AND (nullif(e ->> 'cor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                               OR nullif(e ->> 'cor_apelido_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
               OR (SELECT coalesce(sum(CASE WHEN jsonb_typeof(t.value) = 'object' AND (t.value ->> 'pedida') ~ '^[0-9]+([.][0-9]+)?$' THEN (t.value ->> 'pedida')::numeric ELSE 0 END), 0)
                     FROM jsonb_each(CASE WHEN jsonb_typeof(x -> 'grade_detalhe') = 'object' THEN x -> 'grade_detalhe' ELSE '{}'::jsonb END) o
                          CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(o.value) = 'object' THEN o.value ELSE '{}'::jsonb END) t) > 2147483647)) THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cor do pedido invalida ou quantidade pedida acima do limite' USING ERRCODE = 'P0001';
  END IF;
  v_e2_prods := ARRAY(SELECT DISTINCT x.p FROM (SELECT i.${prodCol} AS p FROM public.${itens} i WHERE i.oc_id = v_oc_id
                                                   UNION
                                                   SELECT nullif(e ->> '${prodCol}', '')::uuid FROM jsonb_array_elements(coalesce(_itens, '[]'::jsonb)) e) x
                        JOIN public.${prodTab} pr ON pr.id = x.p AND pr.tenant_id = v_tenant WHERE x.p IS NOT NULL ORDER BY x.p);
  v_e2_cards := ARRAY(SELECT DISTINCT pr.modelo_id FROM public.${prodTab} pr WHERE pr.id = ANY (v_e2_prods) AND pr.modelo_id IS NOT NULL ORDER BY 1);
  PERFORM public._grade_comprado_travar(v_e2_cards, '${fam}', v_e2_prods);
  v_e2_cards2 := ARRAY(SELECT DISTINCT pr.modelo_id FROM public.${prodTab} pr WHERE pr.id = ANY (v_e2_prods) AND pr.modelo_id IS NOT NULL ORDER BY 1);
  IF v_e2_cards2 IS DISTINCT FROM v_e2_cards THEN
    RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
  END IF;
`;
const DECL = "  v_resp uuid;\n  v_e2_prods uuid[];    -- [e2 grade] produtos do pedido (itens gravados + payload) desta loja\n  v_e2_cards uuid[];    -- [e2 grade] cards desses produtos\n  v_e2_cards2 uuid[];   -- [e2 grade] os mesmos, lidos de novo depois da trava\n  v_e2_num text;        -- [e2 grade] numero da OC (motivo da Auditoria)\nBEGIN\n";
const chamaTocado = (fam, prodCol, atualCol) =>
  `      -- [e2 grade] item TOCADO (pedida, total, proporcao, cores ou produto diferentes do gravado; formato e celula zerada nao contam) com produto: a grade do pedido vai para o produto e para o card
      -- (recebido, custo fechado e item sem cores nao gravam; devolve o motivo). Item nao tocado nao e processado (divergencia antiga fica para o acerto da ida).
      IF v_prod_id IS NOT NULL AND (v_prod_id IS DISTINCT FROM v_atual.${atualCol}
           OR public._grade_comprado_item_foto(it->'grade_proporcao', it->'grade_detalhe', it->'variantes', v_qtd)
              IS DISTINCT FROM public._grade_comprado_item_foto(v_atual.grade_proporcao, v_atual.grade_detalhe, v_atual.variantes, v_atual.qtd_total)) THEN
        PERFORM public._grade_comprado_oc_para_produto('${fam}', v_item_id, 'Grade espelhada da OC ' || coalesce(v_e2_num, ''));
      END IF;
`;
const chamaNovo = (fam, prodCol) =>
  `      -- [e2 grade] item novo digitado COM produto conta como tocado (o item nascido de "Adicionar produto" nasce igual ao produto: nao chama)
      IF nullif(it->>'${prodCol}', '') IS NOT NULL THEN
        PERFORM public._grade_comprado_oc_para_produto('${fam}', v_item_id, 'Grade espelhada da OC ' || coalesce(v_e2_num, ''));
      END IF;
`;
const FIM_EXISTENTE = "      WHERE id = v_item_id AND oc_id = v_oc_id;\n      v_ids_mantidos := v_ids_mantidos || v_item_id;\n";
const FIM_NOVO = "      v_ids_mantidos := v_ids_mantidos || v_item_id;\n    END IF;\n  END LOOP;\n";

export const T740 = {
  "_salvar_oc_p_acabado_itens_core": [
    ["  v_resp uuid;\nBEGIN\n", DECL],
    ["  SELECT empresa_id INTO v_empresa FROM public.ocs_p_acabado WHERE id = v_oc_id;\n", trava("pa", "ocs_p_acabado", "ocs_p_acabado_itens", "produto_acabado_id", "produtos_acabados")],
    ["      SELECT status, valor_unitario, desconto_pct, qtd_total, grade_detalhe, produto_acabado_id\n        INTO v_atual FROM public.ocs_p_acabado_itens",
     "      SELECT status, valor_unitario, desconto_pct, qtd_total, grade_detalhe, produto_acabado_id, grade_proporcao, variantes\n        INTO v_atual FROM public.ocs_p_acabado_itens"],
    [FIM_EXISTENTE, FIM_EXISTENTE + chamaTocado("pa", "produto_acabado_id", "produto_acabado_id")],
    [FIM_NOVO, "      v_ids_mantidos := v_ids_mantidos || v_item_id;\n" + chamaNovo("pa", "produto_acabado_id") + "    END IF;\n  END LOOP;\n"],
  ],
  "_salvar_oc_importado_itens_core": [
    ["  v_resp uuid;\nBEGIN\n", DECL],
    ["  SELECT empresa_id INTO v_empresa FROM public.ocs_importado WHERE id = v_oc_id;\n", trava("pi", "ocs_importado", "ocs_importado_itens", "produto_importado_id", "produtos_importados")],
    ["      SELECT status, valor_unitario_m1, desconto_pct, qtd_total, grade_detalhe, produto_importado_id\n        INTO v_atual FROM public.ocs_importado_itens",
     "      SELECT status, valor_unitario_m1, desconto_pct, qtd_total, grade_detalhe, produto_importado_id, grade_proporcao, variantes\n        INTO v_atual FROM public.ocs_importado_itens"],
    [FIM_EXISTENTE, FIM_EXISTENTE + chamaTocado("pi", "produto_importado_id", "produto_importado_id")],
    [FIM_NOVO, "      v_ids_mantidos := v_ids_mantidos || v_item_id;\n" + chamaNovo("pi", "produto_importado_id") + "    END IF;\n  END LOOP;\n"],
  ],
};


// ───────────── ETAPA (ii): vincular (PA e PI) e reabrir o custo ─────────────
// vincular: o card do produto lido SEM trava, o cabecalho da OC travado, card e produto pela ordem unica, o vinculo lido de novo; ramo (a) "vincular avulso" leva a grade do pedido ao produto
const travaVincular = (fam, prodTab, ocTab, achouIni) =>
  `  -- [e2 grade] ordem unica de travas (OC, card, CAD, card, produto): o card do produto e lido SEM trava, o cabecalho da OC e travado, card e produto pela ordem unica e o vinculo e lido de novo (mudou = outra pessoa mexeu).
  -- Produto de outra loja ou inexistente segue pela recusa de hoje (nao_encontrado: produto). Desvincular (produto nulo) nao trava nada a mais.
  IF _produto_id IS NOT NULL THEN
    SELECT p.modelo_id INTO v_e2_modelo FROM public.${prodTab} p WHERE p.id = _produto_id AND p.tenant_id = v_tenant;
    v_e2_achou := FOUND;
  END IF;
`;
const travaVincular2 = (fam, prodTab) =>
  `  IF v_e2_achou THEN
    PERFORM public._grade_comprado_travar(ARRAY[v_e2_modelo], '${fam}', ARRAY[_produto_id]);
    SELECT p.modelo_id INTO v_e2_modelo2 FROM public.${prodTab} p WHERE p.id = _produto_id AND p.tenant_id = v_tenant;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: produto' USING ERRCODE = 'P0002';
    END IF;
    IF v_e2_modelo2 IS DISTINCT FROM v_e2_modelo THEN
      RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
    END IF;
  END IF;
`;
const DECL_V = "  v_e2_modelo uuid;     -- [e2 grade] card do produto, lido antes da trava\n  v_e2_modelo2 uuid;    -- [e2 grade] o mesmo, lido de novo depois da trava\n  v_e2_achou boolean := false;\n";
const chamaVinc = (fam) =>
  `      -- [e2 grade] vincular avulso: a grade do pedido (item) vai para o produto e para o card; fora da proporcao recusa o vinculo; custo fechado, recebido ou item sem cores vinculam sem aplicar
      PERFORM public._grade_comprado_oc_para_produto('${fam}', v_item, 'Grade espelhada da OC ' || coalesce(v_oc.numero, ''));
`;
T740["_vincular_oc_p_acabado_core"] = [
  ["  v_ok boolean;\nbegin\n", "  v_ok boolean;\n" + DECL_V + "begin\n"],
  ["  perform 1 from public.ocs_p_acabado where id = _oc_id and tenant_id = v_tenant for update;\n  if not found then\n    raise exception 'nao_encontrado: oc' using errcode = 'P0002';\n  end if;\n",
   travaVincular("pa", "produtos_acabados") + "  perform 1 from public.ocs_p_acabado where id = _oc_id and tenant_id = v_tenant for update;\n  if not found then\n    raise exception 'nao_encontrado: oc' using errcode = 'P0002';\n  end if;\n" + travaVincular2("pa", "produtos_acabados")],
  ["      update public.produtos_acabados set valor_unitario = coalesce(v_vu,0), desconto_pct = coalesce(v_dp,0), updated_at = now()\n        where id = _produto_id and tenant_id = v_tenant;\n",
   "      update public.produtos_acabados set valor_unitario = coalesce(v_vu,0), desconto_pct = coalesce(v_dp,0), updated_at = now()\n        where id = _produto_id and tenant_id = v_tenant;\n" + chamaVinc("pa")],
];
T740["_vincular_oc_importado_core"] = [
  ["  v_tenant uuid; v_ok boolean;\nBEGIN\n", "  v_tenant uuid; v_ok boolean;\n" + DECL_V + "BEGIN\n"],
  ["  PERFORM 1 FROM public.ocs_importado WHERE id = _oc_id AND tenant_id = v_tenant FOR UPDATE;\n  IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002'; END IF;\n",
   travaVincular("pi", "produtos_importados") + "  PERFORM 1 FROM public.ocs_importado WHERE id = _oc_id AND tenant_id = v_tenant FOR UPDATE;\n  IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002'; END IF;\n" + travaVincular2("pi", "produtos_importados")],
  ["        peso_kg = coalesce(v_peso,0), transporte_m2 = coalesce(v_tr,0), updated_at = now()\n        WHERE id = _produto_id AND tenant_id = v_tenant;\n",
   "        peso_kg = coalesce(v_peso,0), transporte_m2 = coalesce(v_tr,0), updated_at = now()\n        WHERE id = _produto_id AND tenant_id = v_tenant;\n" + chamaVinc("pi")],
];

// reabrir custo: card comprado da loja cujo produto tem item de OC: dono lido sem trava, cabecalho da OC travado, `_grade_comprado_travar_card`, item lido de novo; so depois o FOR UPDATE de hoje.
// Se o custo ESTAVA fechado, depois de reabrir a grade do pedido vai para o produto e o card (inclui o item recebido: a real nunca e tocada). Sem OC (ou card interno) o texto de hoje.
// T4-p3: o preambulo de travas, as declaracoes e o sub-bloco do espelho (com a MESMA lista fechada de codigos) sao UM texto so, usado por `_reabrir_custo_core` (T4-c5) e `_reabrir_lacrado_core` (T4-p3).
const E2_DECL = `  v_e2_fam text;        -- [e2 grade] familia e produto do card, o pedido e o item que manda na grade
  v_e2_prod uuid;
  v_e2_fam2 text;
  v_e2_prod2 uuid;
  v_e2_oc uuid;
  v_e2_item uuid;
  v_e2_num text;
  v_e2_dono jsonb;
  v_e2_dono2 jsonb;
  v_e2_r jsonb;         -- [e2 grade] T4-c5: retorno do espelho da OC, o que vai em grade_oc, e o codigo da recusa que virou aviso
  v_e2_grade jsonb;
  v_e2_st text;
  v_e2_msg text;
  v_e2_cod text;
`;
const E2_PREAMBULO = `  -- [e2 grade] card COMPRADO (revenda/importado) DA LOJA cujo produto tem item de OC: ordem unica de travas (cabecalho da OC, card, CAD, card, produto) ANTES do FOR UPDATE do card; o item e lido de novo depois da trava
  -- (mudou = outra pessoa mexeu). Card interno, sem produto ou sem OC: nada disto roda e o texto de hoje vale.
  IF EXISTS (SELECT 1 FROM public.modelos x WHERE x.id = _modelo_id AND x.tenant_id = v_tenant AND x.origem IN ('revenda', 'importado')) THEN
    SELECT f.familia, f.produto_id INTO v_e2_fam, v_e2_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
    IF v_e2_prod IS NOT NULL THEN
      v_e2_dono := public._grade_comprado_dono(v_e2_fam, v_e2_prod);
      v_e2_item := nullif(v_e2_dono ->> 'item_id', '')::uuid;
      v_e2_oc := nullif(v_e2_dono ->> 'oc_id', '')::uuid;
      IF v_e2_item IS NOT NULL THEN
        IF v_e2_fam = 'pa' THEN
          PERFORM 1 FROM public.ocs_p_acabado o WHERE o.id = v_e2_oc AND o.tenant_id = v_tenant FOR UPDATE;
        ELSE
          PERFORM 1 FROM public.ocs_importado o WHERE o.id = v_e2_oc AND o.tenant_id = v_tenant FOR UPDATE;
        END IF;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'nao_encontrado: oc' USING ERRCODE = 'P0002';
        END IF;
        PERFORM public._grade_comprado_travar_card(_modelo_id);
        SELECT f.familia, f.produto_id INTO v_e2_fam2, v_e2_prod2 FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
        v_e2_dono2 := CASE WHEN v_e2_prod2 IS NOT NULL THEN public._grade_comprado_dono(v_e2_fam2, v_e2_prod2) END;
        IF (v_e2_fam2, v_e2_prod2) IS DISTINCT FROM (v_e2_fam, v_e2_prod) OR nullif(v_e2_dono2 ->> 'item_id', '')::uuid IS DISTINCT FROM v_e2_item THEN
          RAISE EXCEPTION 'conflito_versao: oc' USING ERRCODE = 'P0409';
        END IF;
        v_e2_num := v_e2_dono2 ->> 'oc_numero';
      END IF;
    END IF;
  END IF;
`;
const e2SubBloco = (sufixo) => `      BEGIN
        v_e2_r := public._grade_comprado_oc_para_produto(v_e2_fam, v_e2_item, 'Grade espelhada da OC ' || coalesce(v_e2_num, '') || '${sufixo}', true);
        v_e2_grade := jsonb_build_object('aplicou', coalesce((v_e2_r ->> 'aplicou')::boolean, false), 'pulou', v_e2_r -> 'pulou');
      EXCEPTION WHEN SQLSTATE 'P0001' OR SQLSTATE '42501' THEN
        GET STACKED DIAGNOSTICS v_e2_st = RETURNED_SQLSTATE, v_e2_msg = MESSAGE_TEXT;
        v_e2_cod := btrim(split_part(v_e2_msg, ':', 1));
        IF NOT ((v_e2_st = 'P0001' AND v_e2_cod = ANY (ARRAY['grade_fora_proporcao', 'grade_grupo_diferente', 'grade_linhas_invalidas', 'grade_linha_invalida', 'grade_cor_sem_variante', 'grade_total_invalido',
                                                              'grade_nao_fecha', 'grade_pc_so_interno', 'grade_incoerente_invalido', 'sobra_nao_confirmada', 'loja_diferente']))
             OR (v_e2_st = '42501' AND v_e2_cod = ANY (ARRAY['integracao_travado', 'lacrado_grade_travada']))) THEN
          RAISE;
        END IF;
        v_e2_grade := jsonb_build_object('aplicou', false, 'motivo', v_e2_cod);
      END;
`;

T740["_reabrir_custo_core"] = [
  ["  m record;\nBEGIN\n",
   `  m record;
${E2_DECL}BEGIN
${E2_PREAMBULO}`],
  ["  END IF;\n  RETURN (SELECT jsonb_build_object(\n",
   `  END IF;
  -- [e2 grade] o custo ESTAVA fechado e agora abre: a grade do pedido (OC) manda no produto e no card (E-d3), inclusive com o item recebido (a grade real nunca e tocada); sem OC fica como sempre.
  -- T4-c5: reabrir o custo NUNCA falha por causa da grade da OC. Card LACRADO (lido sob trava, mesmo criterio dos gatilhos): pula (pulou = lacrado; o gatilho adiado do lacre so rodaria no COMMIT, por isso o pulo e previo).
  -- Outra recusa do espelho: o espelho roda num sub-bloco que desfaz so ele; o custo reabre e o retorno traz grade_oc = {aplicou false, motivo <codigo>} + 1 aviso na Auditoria com o autor.
  -- So viram aviso as recusas de NEGOCIO da grade (lista fechada abaixo, SQLSTATE + codigo antes do ':'); conflito de versao (P0409), deadlock (40P01), tempo de trava, falta de posse/permissao (42501 grade_comprado_sem_posse) e qualquer outro erro SOBEM.
  IF m.custo_fechado_em IS NOT NULL AND v_e2_item IS NOT NULL THEN
    IF coalesce((v_e2_dono2 ->> 'lacrado')::boolean, false) THEN
      v_e2_grade := jsonb_build_object('aplicou', false, 'pulou', 'lacrado');
    ELSE
${e2SubBloco(' (custo reaberto)')}      IF v_e2_grade ? 'motivo' THEN
        -- o aviso fica FORA do sub-bloco (o desfazer nao o leva): autor e hora pelo registro da casa; a chave nao tem palavra de dinheiro e o valor e so o codigo (visivel a quem nao ve custo)
        PERFORM public._audit_acao('editou', CASE WHEN v_e2_fam = 'pa' THEN 'Produto Acabado' ELSE 'Produto Importado' END,
                                   CASE WHEN v_e2_fam = 'pa' THEN 'produtos_acabados' ELSE 'produtos_importados' END, v_e2_prod, v_tenant,
                                   'Grade da OC ' || coalesce(v_e2_num, '') || ' nao aplicada ao reabrir o custo',
                                   jsonb_build_object('Aviso grade da OC', jsonb_build_object('para', v_e2_cod)));
      END IF;
    END IF;
  END IF;
  RETURN CASE WHEN v_e2_grade IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('grade_oc', v_e2_grade) END || (SELECT jsonb_build_object(
`],
];

// T4-p3: reabrir o LACRADO ganha o espelho da OC. Mesmo preambulo de travas do reabrir custo, logo depois da checagem de posse e ANTES dos advisories (cabecalho da OC -> card -> CAD -> modelos -> produto; os advisories e o FOR UPDATE que ja
// existem sao reentrantes). So roda o espelho se o lacre ESTAVA fechado NESTA chamada (reabrir card ja aberto nao forca divergencia antiga) e o custo esta aberto (custo fechado: o reabrir_custo aplica quando abrir). O espelho vem DEPOIS do UPDATE que
// abre o lacre e de a GUC voltar (o gatilho da grade so deixa gravar com o lacre ja aberto), no mesmo sub-bloco e com a MESMA lista fechada do T4-c5; o aviso fica FORA do sub-bloco. Sem OC (ou card interno): o texto de hoje.
T740["_reabrir_lacrado_core"] = [
  ["  m record;\n  v_ant text;\nBEGIN\n",
   `  m record;
  v_ant text;
  v_e2_estava boolean := false;   -- [e2 grade] T4-p3: o lacre ESTAVA fechado e esta chamada o abriu
${E2_DECL}BEGIN
`],
  ["  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));\n",
   `${E2_PREAMBULO}  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
`],
  ["  SELECT id, lacrado INTO m FROM public.modelos", "  SELECT id, lacrado, custo_fechado_em INTO m FROM public.modelos"],
  ["    PERFORM set_config('app.lacrado_rpc', coalesce(v_ant, ''), true);\n  END IF;\n  RETURN (SELECT jsonb_build_object(",
   `    PERFORM set_config('app.lacrado_rpc', coalesce(v_ant, ''), true);
    v_e2_estava := true;
  END IF;
  -- [e2 grade] T4-p3: o lacre acabou de abrir e o custo esta aberto: a grade do pedido (OC) que ficou congelada pelo lacre chega ao produto e ao card (mesma regra do reabrir custo, T4-c5): o espelho roda num sub-bloco que desfaz so ele,
  -- a recusa de NEGOCIO da grade (lista fechada) vira grade_oc = {aplicou false, motivo <codigo>} + 1 aviso na Auditoria com o autor; conflito de versao, deadlock, tempo de trava, permissao e qualquer outro erro SOBEM. Custo fechado: nao chama.
  IF v_e2_estava AND m.custo_fechado_em IS NULL AND v_e2_item IS NOT NULL THEN
${e2SubBloco(' (lacre reaberto)')}    IF v_e2_grade ? 'motivo' THEN
      -- o aviso fica FORA do sub-bloco (o desfazer nao o leva): autor e hora pelo registro da casa; a chave nao tem palavra de dinheiro e o valor e so o codigo (visivel a quem nao ve custo)
      PERFORM public._audit_acao('editou', CASE WHEN v_e2_fam = 'pa' THEN 'Produto Acabado' ELSE 'Produto Importado' END,
                                 CASE WHEN v_e2_fam = 'pa' THEN 'produtos_acabados' ELSE 'produtos_importados' END, v_e2_prod, v_tenant,
                                 'Grade da OC ' || coalesce(v_e2_num, '') || ' nao aplicada ao reabrir o lacre',
                                 jsonb_build_object('Aviso grade da OC', jsonb_build_object('para', v_e2_cod)));
    END IF;
  END IF;
  RETURN CASE WHEN v_e2_grade IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('grade_oc', v_e2_grade) END || (SELECT jsonb_build_object(`],
];

export const REDEF_740 = [
  { arq: "_salvar_oc_p_acabado_itens_core", fn: "public._salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)", antes: "b7965b2e1bc88602b6a0599bb7d590eb" },
  { arq: "_salvar_oc_importado_itens_core", fn: "public._salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)", antes: "bb1b85d5e55e15bf62468f83ef6396c8" },
  // etapa (ii): vincular (PA e PI) e reabrir o custo (o wrapper vincular_oc_*/reabrir_custo nao trava nada antes do nucleo: nao muda)
  { arq: "_vincular_oc_p_acabado_core", fn: "public._vincular_oc_p_acabado_core(uuid,uuid)", antes: "68df0a0954571d756a62f3e3c570893b" },
  { arq: "_vincular_oc_importado_core", fn: "public._vincular_oc_importado_core(uuid,uuid)", antes: "191ea33250d7de6b3b9fc7610c356af6" },
  { arq: "_reabrir_custo_core", fn: "public._reabrir_custo_core(uuid)", antes: "49246c02994ba431499e1a59e2a7ef5d" },
  // T4-p3: reabrir o Lacrado (470000; o wrapper reabrir_lacrado nao trava nada: nao muda). antes = md5 de pg_get_functiondef (o prosrc tem outro md5)
  { arq: "_reabrir_lacrado_core", fn: "public._reabrir_lacrado_core(uuid)", antes: "f2264de02d78e2f97f0bde818ef93ba2" },
];

export const A740 = {
  ts: "20261231999740",
  nome: "e2_grade_oc",
  tag: "e2g9974",
  guc: "app.confirmo_apagar_e2_grade",
  novas: NOVAS_740,
  redef: REDEF_740,
  trocas: T740,
  titulo: "Tarefa 4: OC -> produto -> card e reabrir o custo (Salvar dos itens da OC, vincular, reabrir o custo com T4-c5, e as rodadas de correcao: peso nunca muda pela OC, dados forjados falham fechado e reabrir o Lacrado aplica a grade da OC)",
  deps720: [...DEPS_720, ...DEPS_730],
  lifo: "LIFO: antes da 999730_down, da 999720_down e da 999710_down",
  oQueFaz: [
    "--   OC -> produto -> card: o Salvar dos itens da OC (PA e PI, `_salvar_oc_*_itens_core`) passa a travar card e produto pela ordem unica (OC, card, CAD, card, produto) logo depois do cabecalho e, para cada item TOCADO com produto",
    "--     (pedida, quantidade total, proporcao, cores ou produto diferentes do gravado; item novo digitado com produto conta; item nascido de Adicionar produto nao), levar a grade do pedido ao PRODUTO (proporcao, quantidade total e cores:",
    "--     cor nova vira variante sem SKU (com o peso do item ou 0; chave 'Pesos' na Auditoria), cor trocada troca, cor tirada sai; o peso de cor que o produto ja tem NUNCA muda pela OC, T4-c4b) e, por ele, ao CARD e a Explosao, com 1 evento na Auditoria (motivo 'Grade espelhada da OC <numero>').",
    "--     Fora da proporcao recusa P0001 'grade_fora_proporcao' (nada grava); cor travada pela Integracao recusa 42501 'integracao_travado: variantes' (antes do custo fechado); card com custo fechado: o pedido salva e a grade NAO chega ao produto nem ao card;",
    "--     item recebido ou sem produto: nada. Item nao tocado nao e processado (divergencia antiga fica para o acerto da ida). Falha fechada em numero de cor invalido (P0001 'grade_linhas_invalidas').",
    "--   Vincular (PA e PI, `_vincular_oc_*_core`): le o card do produto sem trava, trava o cabecalho da OC e depois card e produto pela ordem unica, le o vinculo de novo; ao VINCULAR um item avulso a grade do pedido vai para o produto e o card",
    "--     (fora da proporcao recusa o vinculo; custo fechado, recebido ou item sem cores vinculam sem aplicar). Desvincular e 'Tirar da OC' nao chamam: o produto volta a livre com a grade que tinha.",
    "--   Reabrir o custo (`_reabrir_custo_core`): card comprado da loja cujo produto tem item de OC trava cabecalho da OC -> card -> CAD -> produto antes do FOR UPDATE; se o custo ESTAVA fechado, depois de reabrir a grade do pedido vai",
    "--     para o produto e o card (inclui o item recebido; a grade real nunca e tocada; motivo '... (custo reaberto)'). T4-c5: nunca falha por causa da grade da OC: card lacrado pula (grade_oc.pulou = lacrado); recusa de negocio do espelho", 
    "--     (fora da proporcao, grupo diferente, cor travada pela Integracao, loja diferente...) e desfeita so ela, o custo reabre e o retorno traz grade_oc.motivo + 1 aviso na Auditoria; conflito de versao, deadlock e permissao sobem. Sem OC, card interno ou custo ja aberto: igual a antes.",
    "--   Reabrir o Lacrado (`_reabrir_lacrado_core`, 470000; T4-p3): card comprado da loja cujo produto tem item de OC trava cabecalho da OC -> card -> CAD -> produto ANTES dos advisories de hoje; se o lacre ESTAVA fechado e o custo esta aberto,",
    "--     depois de abrir o lacre a grade do pedido (que o lacre congelou) vai para o produto e o card (motivo '... (lacre reaberto)'), com a MESMA regra de recusa do reabrir custo (grade_oc.motivo + 1 aviso com o autor; conflito, deadlock e permissao sobem).",
    "--     Lacre ja aberto, custo fechado, card interno ou sem OC: igual a antes.",
  ].join("\n"),
};
