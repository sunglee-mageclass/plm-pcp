// Alvo 730 do gerador `gerar-e2.mjs` (Tarefa 3: CARD -> PRODUTO, migration 20261231999730). Dados do alvo: funcoes novas (corpo ASCII escrito aqui), trocas exatas nos textos vivos e as
// redefinidas com o md5 de ANTES. Nada de corpo editado a mao na migration: mude este arquivo e gere de novo (`node gerar-e2.mjs 730`).

// as 6 funcoes novas da 999720 (Tarefa 2) que a 730 chama: so conferidas (md5 do texto vivo)
export const DEPS_720 = [
  ["public._grade_comprado_explosao_difere(uuid)", "2cde629e74fe8d25b60e4ed52dda5241"],
  ["public._grade_comprado_diff(jsonb,jsonb)", "f41be9c8af4c7209661a60226446bfe0"],
  ["public._grade_comprado_explosao(uuid,boolean)", "0e06df5333b68377e205775fa483e816"],
  ["public._grade_comprado_produto_foto(text,uuid)", "def694a70e25f99b725d0b0aed52456f"],
  ["public._grade_comprado_exige_livre(text,uuid)", "29d0737fedaa4351c6fd3eed26edb36e"],
  ["public._grade_comprado_produto_para_card(text,uuid,text)", "fd1b674f89ded2afbb654f0dae6990ce"],
];

const FN = (nome, args, ret, estavel, corpo) => `CREATE OR REPLACE FUNCTION public.${nome}(${args})
 RETURNS ${ret}
 LANGUAGE plpgsql${estavel ? "\n STABLE" : ""}
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
${corpo}$function$
`;

export const NOVAS_730 = [
  {
    nome: "foto_card",
    sig: "public._grade_comprado_foto_card(uuid)",
    sql: FN("_grade_comprado_foto_card", "_modelo_id uuid", "jsonb", true, `BEGIN
  -- retrato da grade do card ANTES da gravacao ({numero da cor: grade por tamanho}); NULO quando o card nao e comprado (revenda ou importado): quem chama usa o nulo para nao fazer nada
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.origem IN ('revenda', 'importado')) THEN
    RETURN NULL;
  END IF;
  RETURN coalesce((SELECT jsonb_object_agg(mg.variante_numero::text, mg.grades) FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id), '{}'::jsonb);
END
`),
  },
  {
    nome: "estado_card",
    sig: "public._grade_comprado_estado_card(uuid)",
    sql: FN("_grade_comprado_estado_card", "_modelo_id uuid", "text", true, `DECLARE
  v_fam text;
  v_prod uuid;
BEGIN
  -- quem manda na grade do card comprado: 'livre' | 'oc' | 'real'; NULO sem produto ligado ao card
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF v_prod IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN public._grade_comprado_dono(v_fam, v_prod) ->> 'estado';
END
`),
  },
  {
    nome: "travar_card",
    sig: "public._grade_comprado_travar_card(uuid)",
    sql: FN("_grade_comprado_travar_card", "_modelo_id uuid", "void", false, `DECLARE
  v_fam text;
  v_prod uuid;
  v_fam2 text;
  v_prod2 uuid;
  v_tenant uuid;
  r record;
BEGIN
  -- a trava unica (card, CAD, card, produto) de um card comprado DA LOJA de quem chama, ou de qualquer loja para quem administra todas; card interno, de outra loja (para os demais) ou inexistente: nao faz nada (quem chama ja recusa pelo seu proprio caminho)
  SELECT m.tenant_id INTO v_tenant FROM public.modelos m WHERE m.id = _modelo_id AND m.origem IN ('revenda', 'importado');
  IF v_tenant IS NULL OR NOT (auth.uid() IS NULL OR v_tenant = public.get_user_tenant_id() OR public.is_super_admin()) THEN
    RETURN;
  END IF;
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF auth.uid() IS NOT NULL AND v_tenant <> public.get_user_tenant_id() THEN
    -- quem administra todas, em card de outra loja: a trava comum recusa por posse da loja; as mesmas 4 travas, na mesma ordem, saem daqui
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
    FOR r IN SELECT c.id FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id LOOP
      PERFORM pg_advisory_xact_lock(hashtext(r.id::text));
    END LOOP;
    PERFORM 1 FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;
    IF v_prod IS NOT NULL AND v_fam = 'pa' THEN
      PERFORM 1 FROM public.produtos_acabados p WHERE p.id = v_prod FOR UPDATE;
    ELSIF v_prod IS NOT NULL THEN
      PERFORM 1 FROM public.produtos_importados p WHERE p.id = v_prod FOR UPDATE;
    END IF;
  ELSE
    PERFORM public._grade_comprado_travar(ARRAY[_modelo_id], v_fam, ARRAY[v_prod]);
  END IF;
  -- depois da trava, o produto do card e lido de novo: se trocou no meio, outra pessoa mexeu
  SELECT f.familia, f.produto_id INTO v_fam2, v_prod2 FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF (v_fam2, v_prod2) IS DISTINCT FROM (v_fam, v_prod) THEN
    RAISE EXCEPTION 'conflito_versao: produto' USING ERRCODE = 'P0409';
  END IF;
END
`),
  },
  {
    nome: "card_para_produto",
    sig: "public._grade_comprado_card_para_produto(uuid,jsonb,text,boolean)",
    sql: FN("_grade_comprado_card_para_produto", "_modelo_id uuid, _antes jsonb, _motivo text, _explosao boolean DEFAULT true", "jsonb", false, `DECLARE
  v_fam text;
  v_prod uuid;
  v_tenant uuid;
  v_grupo uuid;
  v_prop jsonb;
  v_qtd0 integer;
  v_qtd1 integer;
  v_agora jsonb;
  v_mud jsonb;
  v_diff jsonb;
  v_cores text;
  v_sil text;
  v_tab text;
  r record;
BEGIN
  -- espelha no PRODUTO a grade que o Salvar do card acabou de gravar (so as cores cuja linha mudou neste Salvar: antes x agora). Quem chama ja travou card e produto e guardou o retrato de antes
  -- ({numero da cor: grade}). Card sem produto, ou nada mudou: devolve sem gravar. Com pedido encomendado (a OC manda) ou recebimento (existe a grade real) recusa; a proporcao do produto vale so para a linha que mudou.
  SELECT f.familia, f.produto_id INTO v_fam, v_prod FROM public._grade_comprado_produto_do_card(_modelo_id) f LIMIT 1;
  IF v_prod IS NULL THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  SELECT coalesce(jsonb_object_agg(mg.variante_numero::text, mg.grades), '{}'::jsonb) INTO v_agora FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('variante_numero', x.vn, 'grades', x.g1) ORDER BY x.vn), '[]'::jsonb) INTO v_mud
    FROM (SELECT k::integer AS vn, public._grade_comprado_canon(v_agora -> k) AS g1, public._grade_comprado_canon(coalesce(_antes, '{}'::jsonb) -> k) AS g0
            FROM (SELECT jsonb_object_keys(coalesce(_antes, '{}'::jsonb) || v_agora) AS k) u) x
   WHERE x.g1 IS DISTINCT FROM x.g0;
  IF v_mud = '[]'::jsonb THEN
    RETURN jsonb_build_object('mudou', false);
  END IF;
  PERFORM public._grade_comprado_exige_livre(v_fam, v_prod);
  IF v_fam = 'pa' THEN
    SELECT p.tenant_id, p.grupo_id, p.grade_proporcao, p.qtd_total INTO v_tenant, v_grupo, v_prop, v_qtd0 FROM public.produtos_acabados p WHERE p.id = v_prod;
    v_tab := 'produtos_acabados';
  ELSE
    SELECT p.tenant_id, p.grupo_id, p.grade_proporcao, p.qtd_total INTO v_tenant, v_grupo, v_prop, v_qtd0 FROM public.produtos_importados p WHERE p.id = v_prod;
    v_tab := 'produtos_importados';
  END IF;
  -- linha com peca numa cor que o produto nao tem: recusa (nada se perde em silencio)
  FOR r IN SELECT (e ->> 'variante_numero')::integer AS vn FROM jsonb_array_elements(v_mud) e WHERE public._grade_comprado_canon(e -> 'grades') <> '{}'::jsonb ORDER BY 1 LOOP
    IF NOT EXISTS (SELECT 1 FROM public.produto_acabado_variantes pv WHERE v_fam = 'pa' AND pv.produto_acabado_id = v_prod AND pv.ordem = r.vn)
       AND NOT EXISTS (SELECT 1 FROM public.produto_importado_variantes pv WHERE v_fam = 'pi' AND pv.produto_importado_id = v_prod AND pv.ordem = r.vn) THEN
      RAISE EXCEPTION 'grade_cor_sem_variante: v%', r.vn USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  PERFORM public._grade_comprado_confere(v_grupo, v_prop, v_mud);
  -- a quantidade de cada cor que mudou = soma da linha de agora (linha que sumiu ou zerou = 0); peso, cor e distribuicao ficam como estao
  FOR r IN SELECT (e ->> 'variante_numero')::integer AS vn,
                  coalesce((SELECT sum((g.value #>> '{}')::numeric) FROM jsonb_each(public._grade_comprado_canon(e -> 'grades')) g), 0)::integer AS q
             FROM jsonb_array_elements(v_mud) e LOOP
    IF v_fam = 'pa' THEN
      UPDATE public.produto_acabado_variantes SET qtd = r.q WHERE produto_acabado_id = v_prod AND ordem = r.vn AND qtd IS DISTINCT FROM r.q;
    ELSE
      UPDATE public.produto_importado_variantes SET qtd = r.q WHERE produto_importado_id = v_prod AND ordem = r.vn AND qtd IS DISTINCT FROM r.q;
    END IF;
  END LOOP;
  IF v_fam = 'pa' THEN
    SELECT coalesce(sum(pv.qtd), 0)::integer INTO v_qtd1 FROM public.produto_acabado_variantes pv WHERE pv.produto_acabado_id = v_prod;
  ELSE
    SELECT coalesce(sum(pv.qtd), 0)::integer INTO v_qtd1 FROM public.produto_importado_variantes pv WHERE pv.produto_importado_id = v_prod;
  END IF;
  -- UM so UPDATE do produto, sempre que alguma cor mudou (mesmo com o total igual, para o rev subir); o registro automatico dele fica calado so em volta, e o evento proprio abaixo leva o autor
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN v_tab ELSE v_sil || ',' || v_tab END, true);
  IF v_fam = 'pa' THEN
    UPDATE public.produtos_acabados SET qtd_total = v_qtd1, updated_at = now() WHERE id = v_prod;
    PERFORM set_config('app.audit_silencio', v_sil, true);
    PERFORM public._pa_recomputar_precos_modelo(v_prod);
  ELSE
    UPDATE public.produtos_importados SET qtd_total = v_qtd1, updated_at = now() WHERE id = v_prod;
    PERFORM set_config('app.audit_silencio', v_sil, true);
    PERFORM public._imp_recomputar_precos_modelo(v_prod);
  END IF;
  IF coalesce(_explosao, false) THEN
    PERFORM public._grade_comprado_explosao(_modelo_id);
  END IF;
  -- Auditoria: autor e hora pelo registro da casa; chaves 'Grade v<n> <tamanho>' (quantidade de grade nao e dado de custo) e a quantidade total
  v_diff := public._grade_comprado_diff(
    (SELECT coalesce(jsonb_object_agg(e.key, jsonb_build_object('g', e.value)), '{}'::jsonb) FROM jsonb_each(coalesce(_antes, '{}'::jsonb)) e),
    (SELECT coalesce(jsonb_object_agg(e.key, jsonb_build_object('g', e.value)), '{}'::jsonb) FROM jsonb_each(v_agora) e));
  IF v_qtd0 IS DISTINCT FROM v_qtd1 THEN
    v_diff := v_diff || jsonb_build_object('qtd_total', jsonb_build_object('de', v_qtd0, 'para', v_qtd1));
  END IF;
  -- nome das cores que mudaram, em texto; so cor e apelido da MESMA loja do produto
  SELECT string_agg('v' || d.vn || coalesce(' ' || n.nome, ''), '; ' ORDER BY d.vn) INTO v_cores
    FROM (SELECT DISTINCT (substring(k from '^Grade v([0-9]+) '))::integer AS vn FROM jsonb_object_keys(v_diff) k WHERE k ~ '^Grade v[0-9]+ ') d
    LEFT JOIN LATERAL (
      SELECT nullif(concat_ws('/', c.nome, ap.nome), '') AS nome
        FROM (SELECT pv.cor_id, pv.cor_apelido_id FROM public.produto_acabado_variantes pv WHERE v_fam = 'pa' AND pv.produto_acabado_id = v_prod AND pv.ordem = d.vn
              UNION ALL
              SELECT pv.cor_id, pv.cor_apelido_id FROM public.produto_importado_variantes pv WHERE v_fam = 'pi' AND pv.produto_importado_id = v_prod AND pv.ordem = d.vn) q
        LEFT JOIN public.cores c ON c.id = q.cor_id AND c.tenant_id = v_tenant
        LEFT JOIN public.cores_apelido ap ON ap.id = q.cor_apelido_id AND ap.tenant_id = v_tenant) n ON true;
  IF v_cores IS NOT NULL THEN
    v_diff := v_diff || jsonb_build_object('Cores', jsonb_build_object('para', v_cores));
  END IF;
  PERFORM public._audit_acao('editou', CASE WHEN v_fam = 'pa' THEN 'Produto Acabado' ELSE 'Produto Importado' END, v_tab, v_prod, v_tenant,
                             coalesce(nullif(btrim(_motivo), ''), 'Grade espelhada do card'), v_diff);
  RETURN jsonb_build_object('mudou', true);
END
`),
  },
  {
    // rodada de correcao 3 (ruling T3-s1): falhar FECHADO em variante_numero. O gravador faz (x ->> 'variante_numero')::integer, que aceita ' 2' e '+2'; o portao da proporcao e o da troca de origem
    // so enxergam o inteiro puro. Quem chama e o card COMPRADO (v_e2_antes nao nulo): o card interno nao passa por aqui e segue byte a byte como antes.
    nome: "exige_linhas",
    sig: "public._grade_comprado_exige_linhas(jsonb)",
    sql: FN("_grade_comprado_exige_linhas", "_linhas jsonb", "void", true, `BEGIN
  -- recusa (antes de qualquer gravacao) a lista de linhas de grade com alguma linha cujo variante_numero nao seja um inteiro puro de 1 a 9 digitos (nulo, texto com espaco ou sinal, decimal, linha que nao e objeto); lista ausente ou vazia passa
  IF jsonb_typeof(_linhas) = 'array' AND EXISTS (SELECT 1 FROM jsonb_array_elements(_linhas) AS x(value) WHERE coalesce(x.value ->> 'variante_numero', '') !~ '^[0-9]{1,9}$') THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: cada linha precisa de variante_numero inteiro' USING ERRCODE = 'P0001';
  END IF;
END
`),
  },
  {
    // rodada de correcao 3 (ruling T3-r1c): a regra "sem OC" da troca de origem vira rede no proprio banco, para TODO escritor de modelos.origem (editar em massa, UPDATE direto, Salvar do Sheet)
    nome: "origem_trava",
    sig: "public._grade_comprado_origem_trava()",
    sql: FN("_grade_comprado_origem_trava", "", "trigger", false, `DECLARE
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
`),
  },
];

// ───────────────────────────── trocas exatas nos textos vivos (cada ancora 1x) ─────────────────────────────
const ESPELHA = (motivo) =>
  `  -- [e2 grade] card comprado: o produto acompanha a grade que acabou de ser gravada (so as cores que mudaram neste Salvar; recusa com pedido ou recebimento)\n` +
  `  IF v_e2_antes IS NOT NULL THEN\n    PERFORM public._grade_comprado_card_para_produto(_modelo_id, v_e2_antes, '${motivo}');\n  END IF;\n`;
const TRAVA_FOTO =
  `  -- [e2 grade] ordem unica de travas de um card comprado (card, CAD, card, produto) e retrato da grade de ANTES; card interno: nulo e nada muda\n` +
  `  PERFORM public._grade_comprado_travar_card(_modelo_id);\n  v_e2_antes := public._grade_comprado_foto_card(_modelo_id);\n`;
// falha fechada em variante_numero (ruling T3-s1): so card comprado, ANTES de qualquer gravacao (logo depois das travas e do retrato)
const EXIGE_VN =
  `  -- [e2 grade] card comprado: variante_numero fora de ^[0-9]{1,9}$ (o ::integer do gravador aceitaria ' 2' e '+2') recusa antes de gravar; card interno nao passa por aqui\n` +
  `  IF v_e2_antes IS NOT NULL THEN\n    PERFORM public._grade_comprado_exige_linhas(_grades);\n  END IF;\n`;

// Troca de origem em salvar_card_planejamento (ruling T3-r1b): ANTES do cabecalho (que muda a origem) e das travas de grade dos nucleos, depois da trava otimista. A trava unica do card comprado
// (card, CAD, modelos, produto) vem antes de ler o estado do produto; para card interno e um no-op (a trava do card, do CAD e a de modelos o chamador ja segura).
const TROCA_ORIGEM =
  `  -- [e2 grade] troca de origem de card com produto ligado: (1) so sem pedido nem recebimento (a regra "sem OC" do dono, que antes so a tela garantia); (2) de comprado para interno nunca junto de uma mudanca da grade\n` +
  `  --   (o card interno nao espelha no produto: o Salvar so da origem passa; o Salvar que muda a origem E a grade recusa e nada grava). Grade enviada = estado completo de cada bloco; o CAD so conta com lista nao vazia\n` +
  `  IF _header IS NOT NULL AND _header ? 'origem'\n` +
  `     AND (_header ->> 'origem') IS DISTINCT FROM (SELECT m.origem FROM public.modelos m WHERE m.id = _modelo_id) THEN\n` +
  `    PERFORM public._grade_comprado_travar_card(_modelo_id);\n` +
  `    v_e2_estado := public._grade_comprado_estado_card(_modelo_id);\n` +
  `    IF v_e2_estado IS NOT NULL AND v_e2_estado <> 'livre' THEN\n` +
  `      RAISE EXCEPTION 'origem_com_oc' USING ERRCODE = 'P0001';\n` +
  `    END IF;\n` +
  `    IF (_header ->> 'origem') = 'interno' AND EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.origem IN ('revenda', 'importado')) THEN\n` +
  `      -- [e2 grade] falha FECHADO: linha com variante_numero fora de ^[0-9]{1,9}$ recusa antes de comparar (o ::integer do gravador aceitaria ' 2' e '+2', que um filtro pularia)\n` +
  `      PERFORM public._grade_comprado_exige_linhas(_bom -> 'grades');\n` +
  `      PERFORM public._grade_comprado_exige_linhas(_grade_revenda);\n` +
  `      PERFORM public._grade_comprado_exige_linhas(CASE WHEN jsonb_typeof(_cad -> 'grades') = 'array' THEN _cad -> 'grades' END);\n` +
  `      SELECT EXISTS (\n` +
  `        SELECT 1\n` +
  `          FROM (VALUES (_bom -> 'grades'), (_grade_revenda), (CASE WHEN jsonb_typeof(_cad -> 'grades') = 'array' AND jsonb_array_length(_cad -> 'grades') > 0 THEN _cad -> 'grades' END)) AS b(linhas)\n` +
  `         WHERE jsonb_typeof(b.linhas) = 'array'\n` +
  `           AND coalesce((SELECT jsonb_object_agg(((e.value ->> 'variante_numero')::integer)::text, public._grade_comprado_canon(e.value -> 'grades'))\n` +
  `                           FROM jsonb_array_elements(b.linhas) AS e(value)\n` +
  `                          WHERE public._grade_comprado_canon(e.value -> 'grades') <> '{}'::jsonb), '{}'::jsonb)\n` +
  `               IS DISTINCT FROM\n` +
  `               coalesce((SELECT jsonb_object_agg(mg.variante_numero::text, public._grade_comprado_canon(mg.grades))\n` +
  `                           FROM public.modelo_grades mg\n` +
  `                          WHERE mg.modelo_id = _modelo_id AND public._grade_comprado_canon(mg.grades) <> '{}'::jsonb), '{}'::jsonb)) INTO v_e2_muda;\n` +
  `      IF v_e2_muda THEN\n` +
  `        RAISE EXCEPTION 'origem_e_grade_juntas' USING ERRCODE = 'P0001';\n` +
  `      END IF;\n` +
  `    END IF;\n` +
  `  END IF;\n`;

export const T730 = {
  "_salvar_grade_revenda_core": [
    ["  v_aud_antes jsonb; v_aud_ok boolean := false; v_aud_diff jsonb;\nBEGIN\n", "  v_aud_antes jsonb; v_aud_ok boolean := false; v_aud_diff jsonb;\n  v_e2_antes jsonb;  -- [e2 grade] retrato da grade do card de ANTES\nBEGIN\n"],
    ["  -- [fechamento Task 8] custo fechado trava a grade da revenda", TRAVA_FOTO + EXIGE_VN + "\n  -- [fechamento Task 8] custo fechado trava a grade da revenda"],
    ["  PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, NULL, 'recusa');\n", "  PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, NULL, 'recusa');\n" + ESPELHA("Grade espelhada do card")],
  ],
  "_salvar_modelo_bom_core": [
    ["  v_consumo numeric; v_loss numeric;\nBEGIN\n", "  v_consumo numeric; v_loss numeric;\n  v_e2_antes jsonb;  -- [e2 grade] retrato da grade do card de ANTES (card comprado)\nBEGIN\n"],
    ["  -- [fechamento Task 3] custo fechado trava a composicao do custo (RPC de ficha, DEFINER - a trava mora DENTRO).", TRAVA_FOTO + EXIGE_VN + "\n  -- [fechamento Task 3] custo fechado trava a composicao do custo (RPC de ficha, DEFINER - a trava mora DENTRO)."],
    ["  PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, NULL, 'recusa');\n", "  PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, NULL, 'recusa');\n" + ESPELHA("Grade espelhada do card")],
  ],
  "_salvar_cad_completo_core": [
    ["  v_cf_ord integer; v_cf_item jsonb; v_cf_diff jsonb;\nBEGIN\n",
     "  v_cf_ord integer; v_cf_item jsonb; v_cf_diff jsonb;\n  v_e2_antes jsonb;                     -- [e2 grade] retrato da grade do card de ANTES (nulo = card interno)\n  v_e2_estado text;                     -- [e2 grade] quem manda na grade do card comprado: livre | oc | real\n  v_e2_pula boolean := false;           -- [e2 grade] card comprado com a Explosao ja enviada ao PCP e sem recebimento: as linhas da Explosao ficam como estao\nBEGIN\n"],
    ["  -- [fechamento Task 3] custo fechado BARRA o CAD de mexer no consumo (decisao do dono) - SEM bypass de sistema aqui.",
     TRAVA_FOTO + "  v_e2_estado := public._grade_comprado_estado_card(_modelo_id);\n" + EXIGE_VN + "\n  -- [fechamento Task 3] custo fechado BARRA o CAD de mexer no consumo (decisao do dono) - SEM bypass de sistema aqui."],
    ["  IF v_has_grades THEN\n    SELECT EXISTS(SELECT 1 FROM public.controle_qualidade q\n",
     "  IF v_has_grades THEN\n    -- [e2 grade] comprado ja enviado ao PCP e sem recebimento: so o Salvar confirmado da Explosao muda as linhas dela (planejada e real)\n" +
     "    v_e2_pula := v_e2_antes IS NOT NULL AND v_e2_estado IS NOT NULL AND v_e2_estado <> 'real' AND coalesce((SELECT cx.enviado_corte FROM public.cad cx WHERE cx.id = v_cad_id), false);\n" +
     "    SELECT EXISTS(SELECT 1 FROM public.controle_qualidade q\n"],
    ["      INTO v_cq_confirmado;\n    IF v_cq_confirmado THEN\n",
     "      INTO v_cq_confirmado;\n    -- [e2 grade] com recebimento a grade real e preservada como com o controle de qualidade confirmado\n    IF v_e2_estado = 'real' AND v_e2_antes IS NOT NULL THEN\n      v_cq_confirmado := true;\n    END IF;\n    IF v_cq_confirmado THEN\n"],
    ["    DELETE FROM public.cad_grades WHERE cad_id = v_cad_id;\n", "    IF NOT v_e2_pula THEN\n      DELETE FROM public.cad_grades WHERE cad_id = v_cad_id;\n    END IF;\n"],
    ["FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id ORDER BY mg.variante_numero LOOP", "FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id AND NOT v_e2_pula ORDER BY mg.variante_numero LOOP"],
    ["  -- Tecidos + variantes\n  IF jsonb_typeof(_tecidos) = 'array' THEN\n",
     ESPELHA("Grade espelhada do card").replace("PERFORM public._grade_comprado_card_para_produto(_modelo_id, v_e2_antes, 'Grade espelhada do card');", "PERFORM public._grade_comprado_card_para_produto(_modelo_id, v_e2_antes, 'Grade espelhada do card', false);") +
     "\n  -- Tecidos + variantes\n  IF jsonb_typeof(_tecidos) = 'array' THEN\n"],
    ["  PERFORM public._poda_variantes_cad(v_cad_id, _modelo_id);\n",
     "  -- [e2 grade] card comprado NUNCA poda: nao tem Tecido 1 e a poda apagaria o card inteiro\n  IF v_e2_antes IS NULL THEN\n    PERFORM public._poda_variantes_cad(v_cad_id, _modelo_id);\n  END IF;\n"],
  ],
  "_aplicar_sim_no_modelo_core": [
    ["  -- Isolamento de tenant: OC + variantes da loja.\n",
     "  -- [e2 grade] a simulacao e de tecido e grava linha sem tamanhos: card comprado (revenda ou importado) nao a recebe\n" +
     "  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.origem IN ('revenda', 'importado')) THEN\n" +
     "    RAISE EXCEPTION 'sim_so_card_interno' USING ERRCODE = 'P0001';\n  END IF;\n\n  -- Isolamento de tenant: OC + variantes da loja.\n"],
  ],
  "salvar_grade_revenda": [
    ["  -- [obrig 3B] campos obrigatorios: a gravacao da Lista tipo Excel e TRAVA DURA",
     "  -- [e2 grade] ordem unica de travas ANTES da trava do card da foto de obrigatorios (card comprado da loja de quem chama)\n  PERFORM public._grade_comprado_travar_card(_modelo_id);\n  -- [obrig 3B] campos obrigatorios: a gravacao da Lista tipo Excel e TRAVA DURA"],
  ],
  "salvar_modelo_bom": [
    ["    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));\n    IF EXISTS",
     "    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));\n    -- [e2 grade] ordem unica de travas (card, CAD, card, produto) ANTES da primeira trava da linha do card; card interno: nada\n    PERFORM public._grade_comprado_travar_card(_modelo_id);\n    IF EXISTS"],
  ],
  "salvar_grade_revenda_inicial": [
    ["  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));\n  PERFORM 1 FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;\n",
     "  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));\n  -- [e2 grade] ordem unica de travas (card, CAD, card, produto) ANTES da primeira trava da linha do card; card interno: nada\n  PERFORM public._grade_comprado_travar_card(_modelo_id);\n  PERFORM 1 FROM public.modelos m WHERE m.id = _modelo_id FOR UPDATE;\n"],
  ],
  "salvar_card_planejamento": [
    ["  v_obrig jsonb;\nBEGIN\n", "  v_obrig jsonb;\n  v_e2_estado text;     -- [e2 grade] estado do produto ligado ao card: livre | oc | real (nulo = sem produto)\n  v_e2_muda boolean;    -- [e2 grade] a grade enviada difere da grade de agora do card\nBEGIN\n"],
    ["  -- 3. cabecalho (so as chaves presentes; o merge/omissao por permissao e decidido pela tela, como antes).\n", TROCA_ORIGEM + "\n  -- 3. cabecalho (so as chaves presentes; o merge/omissao por permissao e decidido pela tela, como antes).\n"],
  ],
  "exportar_salvar_grades": [
    ["  FOR r IN\n    SELECT (e.x ->> 'modelo_id')::uuid AS modelo_id,\n",
     "  -- [e2 grade] ordem unica de travas do lote ANTES da trava dos cards: os cards de revenda da loja e os produtos acabados deles, em ordem de id (o que nao e da loja ou nao e revenda fica de fora e segue o relato por item)\n" +
     "  PERFORM public._grade_comprado_travar(\n" +
     "    ARRAY(SELECT x.id FROM public.modelos x WHERE x.tenant_id = v_tenant AND x.origem = 'revenda' AND x.id IN (SELECT (e.x ->> 'modelo_id')::uuid FROM jsonb_array_elements(v_itens) AS e(x))),\n" +
     "    'pa',\n" +
     "    ARRAY(SELECT p.id FROM public.produtos_acabados p WHERE p.tenant_id = v_tenant AND p.modelo_id IN (SELECT x.id FROM public.modelos x WHERE x.tenant_id = v_tenant AND x.origem = 'revenda' AND x.id IN (SELECT (e.x ->> 'modelo_id')::uuid FROM jsonb_array_elements(v_itens) AS e(x)))));\n\n" +
     "  FOR r IN\n    SELECT (e.x ->> 'modelo_id')::uuid AS modelo_id,\n"],
  ],
};

export const REDEF_730 = [
  { arq: "_salvar_grade_revenda_core", fn: "public._salvar_grade_revenda_core(uuid,jsonb,integer)", antes: "5b28bacde0a2b66db319627430892206" },
  { arq: "_salvar_modelo_bom_core", fn: "public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)", antes: "75c452b668becb51a3e873c831ac8478" },
  { arq: "_salvar_cad_completo_core", fn: "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)", antes: "bfdc37242949bbdfe027edadad6bede9" },
  { arq: "_aplicar_sim_no_modelo_core", fn: "public._aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)", antes: "8cf90aad9010a88fc10cdd60d10c221c" },
  { arq: "salvar_grade_revenda", fn: "public.salvar_grade_revenda(uuid,jsonb,integer)", antes: "2172a08c7047499bee90e50db9a7bb9b" },
  { arq: "exportar_salvar_grades", fn: "public.exportar_salvar_grades(jsonb)", antes: "164a69f858507805bdb2123c9cbaaaee" },
  { arq: "salvar_modelo_bom", fn: "public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)", antes: "ecd24d9a56e543d4a9588cf68c3c248a" },
  { arq: "salvar_grade_revenda_inicial", fn: "public.salvar_grade_revenda_inicial(uuid,jsonb,integer)", antes: "6aa7dcfb2bf754e404f4b0233c55bbb7" },  // rodada de correcao 2 (ruling T3-r1b): a troca de origem do card com produto ligado
  { arq: "salvar_card_planejamento", fn: "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)", antes: "c62fcd83a40dbb270cb23e7d50ce875e" },
];

export const A730 = {
  ts: "20261231999730",
  nome: "e2_grade_card_produto",
  tag: "e2g9973",
  guc: "app.confirmo_apagar_e2_grade",
  novas: NOVAS_730,
  gatilhos: [
    {
      nome: "trg_aac_e2_origem_oc",
      tabela: "public.modelos",
      fn: "public._grade_comprado_origem_trava()",
      // BEFORE UPDATE OF origem, por linha, so quando a origem muda; o nome (aac) roda DEPOIS de trg_aaa_seg_pagina e trg_aab_* e ANTES de trg_colab_rev e dos trg_zz_* (BEFORE rodam em ordem alfabetica)
      ddl: "CREATE TRIGGER trg_aac_e2_origem_oc BEFORE UPDATE OF origem ON public.modelos FOR EACH ROW WHEN (OLD.origem IS DISTINCT FROM NEW.origem) EXECUTE FUNCTION public._grade_comprado_origem_trava()",
      tgtype: 19, // ROW (1) + BEFORE (2) + UPDATE (16)
      defRe: "BEFORE UPDATE OF origem ON .*modelos FOR EACH ROW WHEN",
    },
  ],
  redef: REDEF_730,
  trocas: T730,
  titulo: "Tarefa 3: card -> produto",
  deps720: DEPS_720,
  lifo: "LIFO: antes da 999720_down e da 999710_down",
  oQueFaz: [
    "--   Card -> produto: o Salvar de um card COMPRADO (revenda ou importado) pelo Sheet (grade e BOM), pela Lista, pelo Exportar e pelo CAD grava a mesma grade no produto: so as cores cuja linha MUDOU neste Salvar",
    "--     (antes x agora) levam a quantidade nova (a soma da linha; linha que sumiu ou zerou = 0; peso, cor e distribuicao intactos), a quantidade total do produto e o recalculo de preco do proprio produto; a",
    "--     Explosao nao enviada acompanha (no CAD o proprio nucleo regrava as linhas dela). Nada mudou = nada grava. Com pedido encomendado recusa P0001 'grade_pela_oc: <numero>'; com recebimento ou controle de qualidade",
    "--     confirmado, 'grade_real_existe'; linha fora da proporcao do produto, 'grade_fora_proporcao: v<n> esperado <json>'; peca numa cor sem variante, 'grade_cor_sem_variante: v<n>'. Tudo ou nada (mesma transacao).",
    "--   O CAD de card comprado nunca poda (nao tem Tecido 1), preserva a grade real com recebimento e, ja enviado ao PCP e sem recebimento, deixa as linhas da Explosao como estao (P2).",
    "--   Aplicar a simulacao de tecido num card comprado recusa P0001 'sim_so_card_interno' (desvio consciente da tabela 6.6 da spec, ruling do coordenador). Auditoria: 1 evento por Salvar com autor, hora e motivo,",
    "--     chaves 'Grade v<n> <tamanho>' (visiveis a quem nao ve custo) e a quantidade total; nome de cor so da loja do produto. Os wrappers da Lista, do Exportar, do Sheet BOM e da Lista inicial travam pela ordem unica antes das travas deles.",
    "--   Troca de origem pelo Salvar do Sheet (salvar_card_planejamento): com produto ligado em estado de pedido ou de recebimento recusa P0001 'origem_com_oc' (regra \"sem OC\" do dono, antes so da tela); a troca de comprado para interno",
    "--     na MESMA chamada em que a grade do card muda recusa P0001 'origem_e_grade_juntas' (nada grava; troca sem mudar a grade passa, como a tela faz hoje).",
    "--   Rede no banco (ruling T3-r1c): o gatilho trg_aac_e2_origem_oc (BEFORE UPDATE OF origem em modelos, so quando a origem muda) recusa P0001 'origem_com_oc' para QUALQUER escritor (Editar em massa, UPDATE direto,",
    "--     Salvar do Sheet) quando o produto ligado ao card tem pedido ou recebimento; sem trava dentro do gatilho. Falha fechada em variante_numero (ruling T3-s1): no card COMPRADO, linha da grade (Sheet, Lista, CAD,",
    "--     troca de origem) com variante_numero que nao seja inteiro puro de 1 a 9 digitos recusa P0001 'grade_linhas_invalidas' antes de gravar (o ::integer do gravador aceitaria ' 2' e '+2'); card interno intacto.",
  ].join("\n"),
};
