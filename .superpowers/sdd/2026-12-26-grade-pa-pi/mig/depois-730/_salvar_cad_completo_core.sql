CREATE OR REPLACE FUNCTION public._salvar_cad_completo_core(_modelo_id uuid, _tecidos jsonb, _grades jsonb, _aviamentos jsonb, _etiquetas jsonb, _proporcoes jsonb, _observacoes_molde text, _data_previsao_corte date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_user uuid := auth.uid();
  v_cad_id uuid;
  v_new_tid uuid;
  t jsonb;
  v jsonb;
  a jsonb;
  e jsonb;
  v_mg record;
  v_gr_linhas jsonb;  -- [E1 T2] linhas da grade que vao a _e1_grade_gravar
  v_cq_confirmado boolean := false;
  v_reais jsonb := '{}'::jsonb;
  v_key text;
  v_has_grades boolean := (jsonb_typeof(_grades) = 'array' AND jsonb_array_length(_grades) > 0);
  -- F5-3 Task 2: estado ANTERIOR dos campos editaveis do CAD (antes do delete-and-reinsert)
  v_aud_tf_antes jsonb;     -- tamanho_folha por numero|tipo
  v_aud_var_antes jsonb;    -- quantidade_folhas/metragem_planejada por numero|tipo|ordem
  v_aud_molde_antes text;
  v_aud_diff jsonb;
  -- [430000] chave _explosao_semente_vazia() (so a 450000 a liga, DEPOIS do site): LIGADA, este gravador NAO cria nem apaga conferencia ("a separar/a enviar"): devolve a que a Explosao conferiu, por par; par novo fica vazio (NULL). DESLIGADA: tudo como antes.
  v_vazia boolean := public._explosao_semente_vazia();
  v_cf_cortado boolean;                 -- o CAD ja foi enviado ao corte? (lido junto com a trava da linha do cad)
  v_cf_avi jsonb;                       -- foto do aviamento por grupo: {"<aviamento>|<variante>": [{"c": consumo, "q": a separar}, ...]}
  v_cf_etq jsonb;                       -- foto do insumo por par: {"<insumo>|<cor>": [{"c": consumo, "q": a enviar, "t": por tamanho}, ...]}
  v_cf_map jsonb;                       -- o que cada linha NOVA recebe: {"<posicao no payload>": {"q": ..., "t": ...}}
  v_cf_ord integer; v_cf_item jsonb; v_cf_diff jsonb;
  v_e2_antes jsonb;                     -- [e2 grade] retrato da grade do card de ANTES (nulo = card interno)
  v_e2_estado text;                     -- [e2 grade] quem manda na grade do card comprado: livre | oc | real
  v_e2_pula boolean := false;           -- [e2 grade] card comprado com a Explosao ja enviada ao PCP e sem recebimento: as linhas da Explosao ficam como estao
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT tenant_id INTO v_tenant FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Modelo não encontrado';
  END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  -- [e2 grade] ordem unica de travas de um card comprado (card, CAD, card, produto) e retrato da grade de ANTES; card interno: nulo e nada muda
  PERFORM public._grade_comprado_travar_card(_modelo_id);
  v_e2_antes := public._grade_comprado_foto_card(_modelo_id);
  v_e2_estado := public._grade_comprado_estado_card(_modelo_id);
  -- [e2 grade] card comprado: variante_numero fora de ^[0-9]{1,9}$ (o ::integer do gravador aceitaria ' 2' e '+2') recusa antes de gravar; card interno nao passa por aqui
  IF v_e2_antes IS NOT NULL THEN
    PERFORM public._grade_comprado_exige_linhas(_grades);
  END IF;

  -- [fechamento Task 3] custo fechado BARRA o CAD de mexer no consumo (decisao do dono) - SEM bypass de sistema aqui.
  PERFORM public._custo_fechado_barra(_modelo_id, false);

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    WHERE (tt->>'artigo_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.artigos x WHERE x.id=(tt->>'artigo_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Artigo de outra loja no CAD' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'variantes')='array' THEN tt->'variantes' ELSE '[]'::jsonb END) vv
    WHERE (vv->>'variante_tecido_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(vv->>'variante_tecido_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante de tecido de outra loja no CAD' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'aviamento_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.aviamentos x WHERE x.id=(aa->>'aviamento_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Aviamento de outra loja no CAD' USING ERRCODE='42501'; END IF;

  -- Variante de aviamento (opcional): tem de pertencer ao tenant E ao aviamento da MESMA linha.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'variante_aviamento_id') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.variantes_aviamento va
        WHERE va.id = (aa->>'variante_aviamento_id')::uuid
          AND va.tenant_id = v_tenant
          AND va.aviamento_id = (aa->>'aviamento_id')::uuid)
  ) THEN RAISE EXCEPTION 'Variante de aviamento inválida (não pertence ao aviamento/loja) no CAD' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_etiquetas)='array' THEN _etiquetas ELSE '[]'::jsonb END) ee
    WHERE (ee->>'etiqueta_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.etiquetas x WHERE x.id=(ee->>'etiqueta_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Etiqueta de outra loja no CAD' USING ERRCODE='42501'; END IF;

  SELECT id INTO v_cad_id FROM public.cad WHERE modelo_id = _modelo_id;
  IF v_cad_id IS NULL THEN
    -- [seg s1 M2] CAD so nasce depois da Ordem de Criacao (a tela ja nao cria - D2 da F3.3): CAD sem Ordem deixava o card
    -- impossivel de excluir (FK cad.modelo_id NO ACTION). ASCII (tela: erro-mensagem.ts).
    IF NOT coalesce((SELECT m.ordem_criacao_enviada FROM public.modelos m WHERE m.id = _modelo_id), false) THEN
      RAISE EXCEPTION 'cad_sem_ordem: envie a Ordem de Criacao antes de gravar o CAD' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.cad (modelo_id, status_corte)
    VALUES (_modelo_id, 'pendente')
    RETURNING id INTO v_cad_id;
  END IF;

  -- F5-3 Task 2: fotografa os campos editaveis do CAD antes do delete-and-reinsert.
  SELECT jsonb_object_agg(numero::text||'|'||tipo, tamanho_folha)
    INTO v_aud_tf_antes FROM public.cad_tecidos WHERE cad_id = v_cad_id;
  SELECT jsonb_object_agg(ct.numero::text||'|'||ct.tipo||'|'||ctv.ordem::text,
                          jsonb_build_object('qf', ctv.quantidade_folhas, 'mp', ctv.metragem_planejada))
    INTO v_aud_var_antes
    FROM public.cad_tecido_variantes ctv
    JOIN public.cad_tecidos ct ON ct.id = ctv.cad_tecido_id
   WHERE ct.cad_id = v_cad_id;
  SELECT observacoes_molde INTO v_aud_molde_antes FROM public.cad WHERE id = v_cad_id;

  -- [430000] fotografa a conferencia (por par) ANTES do delete-and-reinsert: o INSERT abaixo a devolve e o que sumiu vai para a Auditoria. Sem a foto nao ha como preservar: se falhar, o Salvar falha (nada grava).
  IF v_vazia THEN
    -- [I1] trava a linha do CAD ANTES da foto: outra conexao que gravasse a conferencia entre a foto e o DELETE a faria sumir sem Auditoria.
    -- Esta trava so SOBE: o DELETE logo abaixo ja travava a linha do cad pelo gatilho de bump (cad_aviamentos / cad_etiquetas / cad_tecido_variantes; cad_grades NAO trava). Daqui ate o DELETE so ha leituras: nada novo entra no meio e a ordem de travas (card -> CAD -> linha do cad -> ... -> modelos) fica como estava.
    SELECT coalesce(cf_cd.enviado_corte, false) INTO v_cf_cortado FROM public.cad cf_cd WHERE cf_cd.id = v_cad_id FOR UPDATE;
    SELECT coalesce(jsonb_object_agg(cf_g.cf_k, cf_g.cf_l), '{}'::jsonb) INTO v_cf_avi FROM (
      SELECT coalesce(ca.aviamento_id::text, '') || '|' || coalesce(ca.variante_aviamento_id::text, '') AS cf_k,
             jsonb_agg(jsonb_build_object('c', coalesce(ca.consumo, 0), 'q', ca.quantidade_separar)
                       ORDER BY coalesce(ca.consumo, 0), ca.quantidade_separar DESC NULLS LAST, ca.id) AS cf_l
        FROM public.cad_aviamentos ca WHERE ca.cad_id = v_cad_id GROUP BY 1) cf_g;
    SELECT coalesce(jsonb_object_agg(cf_g.cf_k, cf_g.cf_l), '{}'::jsonb) INTO v_cf_etq FROM (
      SELECT coalesce(ce.etiqueta_id::text, '') || '|' || coalesce(ce.cor_id::text, '') AS cf_k,
             jsonb_agg(jsonb_build_object('c', coalesce(ce.consumo, 0), 'q', ce.quantidade_enviar, 't', coalesce(ce.enviar_por_tamanho, '{}'::jsonb))
                       ORDER BY coalesce(ce.consumo, 0), ce.quantidade_enviar DESC NULLS LAST, ce.id) AS cf_l
        FROM public.cad_etiquetas ce WHERE ce.cad_id = v_cad_id GROUP BY 1) cf_g;
  END IF;
  DELETE FROM public.cad_tecidos WHERE cad_id = v_cad_id;          -- cascateia variantes
  DELETE FROM public.cad_aviamentos WHERE cad_id = v_cad_id;
  DELETE FROM public.cad_etiquetas WHERE cad_id = v_cad_id;

  IF v_has_grades THEN
    -- [e2 grade] comprado ja enviado ao PCP e sem recebimento: so o Salvar confirmado da Explosao muda as linhas dela (planejada e real)
    v_e2_pula := v_e2_antes IS NOT NULL AND v_e2_estado IS NOT NULL AND v_e2_estado <> 'real' AND coalesce((SELECT cx.enviado_corte FROM public.cad cx WHERE cx.id = v_cad_id), false);
    SELECT EXISTS(SELECT 1 FROM public.controle_qualidade q
                  WHERE q.cad_id = v_cad_id AND q.status = 'confirmado')
      INTO v_cq_confirmado;
    -- [e2 grade] com recebimento a grade real e preservada como com o controle de qualidade confirmado
    IF v_e2_estado = 'real' AND v_e2_antes IS NOT NULL THEN
      v_cq_confirmado := true;
    END IF;
    IF v_cq_confirmado THEN
      SELECT COALESCE(jsonb_object_agg(
               cg.variante_numero::text,
               jsonb_build_object('gr', cg.grades_reais, 'gt', cg.grade_total_real)
             ), '{}'::jsonb)
        INTO v_reais
        FROM public.cad_grades cg
       WHERE cg.cad_id = v_cad_id;
    END IF;

    IF NOT v_e2_pula THEN
      DELETE FROM public.cad_grades WHERE cad_id = v_cad_id;
    END IF;

    -- [E1 T2] a grade do CARD (modelo_grades) e gravada pela gravacao UNICA (so a diferenca; total = soma; Programada preservada/capturada; `_proporcoes` = o parametro).
    -- Modo TAMANHOS, 'recusa': linha MUDADA que nao fecha da P0001 grade_nao_fecha; a legada intocada passa. Linha sem peca nao e gravada.
    SELECT coalesce(jsonb_agg(jsonb_build_object(
           'variante_numero', (x.value ->> 'variante_numero')::integer,
           'grade_total', x.value -> 'grade_total',
           'grades', CASE WHEN jsonb_typeof(x.value -> 'grades') = 'object' THEN x.value -> 'grades' ELSE '{}'::jsonb END,
           'confirma_sobra', x.value -> 'confirma_sobra')
         ORDER BY x.ord), '[]'::jsonb)
    INTO v_gr_linhas
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_grades) = 'array' THEN _grades ELSE '[]'::jsonb END) WITH ORDINALITY AS x(value, ord);
    PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, _proporcoes, 'recusa');

    -- as cad_grades PLANEJADAS copiam o RESULTADO da gravacao (as linhas que ficaram no card), com a Grade Real preservada se o CQ ja esta confirmado.
    -- [E1 delta da sobra, 16/dez, 13.4] O CAD le os TAMANHOS: o total planejado/real = a SOMA dos tamanhos da linha (card com sobra confirmada: 74 no card, 72 no CAD), nao o `grade_total` digitado.
    FOR v_mg IN SELECT mg.variante_numero, mg.grades, mg.grade_total, coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(CASE WHEN jsonb_typeof(mg.grades) = 'object' THEN mg.grades ELSE '{}'::jsonb END) AS ce), 0) AS soma FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id AND NOT v_e2_pula ORDER BY mg.variante_numero LOOP
      v_key := v_mg.variante_numero::text;

      INSERT INTO public.cad_grades
        (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
      VALUES (v_cad_id, v_mg.variante_numero, v_mg.grades,
              CASE WHEN v_cq_confirmado AND v_reais ? v_key THEN v_reais->v_key->'gr' ELSE v_mg.grades END,
              COALESCE(v_mg.soma, 0),
              CASE WHEN v_cq_confirmado AND v_reais ? v_key THEN COALESCE((v_reais->v_key->>'gt')::int, 0) ELSE COALESCE(v_mg.soma, 0) END);
    END LOOP;

    IF v_cq_confirmado THEN
      FOR v_key IN SELECT jsonb_object_keys(v_reais) LOOP
        IF NOT EXISTS (SELECT 1 FROM public.cad_grades WHERE cad_id = v_cad_id AND variante_numero = v_key::int) THEN
          INSERT INTO public.cad_grades
            (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
          VALUES (v_cad_id, v_key::int, '{}'::jsonb, v_reais->v_key->'gr', 0, COALESCE((v_reais->v_key->>'gt')::int, 0));
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- [e2 grade] card comprado: o produto acompanha a grade que acabou de ser gravada (so as cores que mudaram neste Salvar; recusa com pedido ou recebimento)
  IF v_e2_antes IS NOT NULL THEN
    PERFORM public._grade_comprado_card_para_produto(_modelo_id, v_e2_antes, 'Grade espelhada do card', false);
  END IF;

  -- Tecidos + variantes
  IF jsonb_typeof(_tecidos) = 'array' THEN
    FOR t IN SELECT value FROM jsonb_array_elements(COALESCE(_tecidos, '[]'::jsonb)) LOOP
      INSERT INTO public.cad_tecidos
        (cad_id, artigo_id, numero, tipo, consumo_cad, loss_percent_cad, custo_cad, tamanho_folha)
      VALUES
        (v_cad_id, (t->>'artigo_id')::uuid, (t->>'numero')::int, COALESCE(t->>'tipo', 'tecido'),
         COALESCE((t->>'consumo_cad')::numeric, 0), COALESCE((t->>'loss_percent_cad')::numeric, 0),
         COALESCE((t->>'custo_cad')::numeric, 0), COALESCE((t->>'tamanho_folha')::numeric, 0))
      RETURNING id INTO v_new_tid;

      IF jsonb_typeof(t->'variantes') = 'array' THEN
        FOR v IN SELECT value FROM jsonb_array_elements(t->'variantes') LOOP
          INSERT INTO public.cad_tecido_variantes
            (cad_tecido_id, variante_tecido_id, ordem, multiplicador, quantidade_folhas, metragem_planejada, metragem_enviada)
          VALUES
            (v_new_tid, (v->>'variante_tecido_id')::uuid, (v->>'ordem')::int,
             COALESCE(NULLIF(v->>'multiplicador','')::numeric, 1), COALESCE((v->>'quantidade_folhas')::numeric, 0),
             COALESCE((v->>'metragem_planejada')::numeric, 0), COALESCE((v->>'metragem_enviada')::numeric, 0));
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  -- Poda variantes DELETADAS (não estão mais no tecido-1) de cad_grades/cq/direcionamento e a
  -- baixa de estoque órfã. Helper compartilhado (localiza mudanças futuras da poda).
  -- [e2 grade] card comprado NUNCA poda: nao tem Tecido 1 e a poda apagaria o card inteiro
  IF v_e2_antes IS NULL THEN
    PERFORM public._poda_variantes_cad(v_cad_id, _modelo_id);
  END IF;

  -- [E1 T2] a gravacao unica da grade (acima) ja escreveu `_proporcoes` quando mudou; aqui so o que ainda difere (IS DISTINCT FROM: sem escrita a toa) - segue valendo
  -- quando `_grades` vem vazio (a gravacao unica nem roda) e quando `_proporcoes` e NULL (vira {} como sempre).
  UPDATE public.modelos SET proporcoes = COALESCE(_proporcoes, '{}'::jsonb) WHERE id = _modelo_id AND proporcoes IS DISTINCT FROM COALESCE(_proporcoes, '{}'::jsonb);

  IF jsonb_typeof(_aviamentos) = 'array' THEN
    IF v_vazia THEN
      -- [430000] a que linha nova vai cada conferencia (por grupo aviamento x variante): ver as regras (a), (b), (c) no cabecalho da migration
      v_cf_ord := 0;
      SELECT coalesce(jsonb_object_agg(cf_r.cf_id, jsonb_build_object('q', cf_r.cf_q)), '{}'::jsonb) INTO v_cf_map FROM (
        WITH cf_nw AS (
          SELECT cf_x.ord AS cf_ord, cf_x.ord::text AS cf_id,
                 coalesce(((cf_x.value ->> 'aviamento_id')::uuid)::text, '') || '|' || coalesce((NULLIF(cf_x.value ->> 'variante_aviamento_id', '')::uuid)::text, '') AS cf_k,
                 COALESCE((cf_x.value ->> 'consumo')::numeric, 0) AS cf_c
            FROM jsonb_array_elements(COALESCE(_aviamentos, '[]'::jsonb)) WITH ORDINALITY AS cf_x(value, ord)
        ), cf_old AS (
          SELECT cf_j.key AS cf_k, cf_i.idx AS cf_idx, (cf_i.value ->> 'c')::numeric AS cf_c, (cf_i.value ->> 'q')::numeric AS cf_q
            FROM jsonb_each(v_cf_avi) cf_j CROSS JOIN LATERAL jsonb_array_elements(cf_j.value) WITH ORDINALITY AS cf_i(value, idx)
        ), cf_nn AS (
          SELECT cf_k, count(*) AS cf_n FROM cf_nw GROUP BY cf_k
        ), cf_oo AS (
          SELECT cf_k, count(*) AS cf_n, sum(cf_q) AS cf_soma FROM cf_old GROUP BY cf_k
        ), cf_p1 AS (  -- 1a passada: a linha de consumo igual (a n-esima de cada consumo)
          SELECT cf_a.cf_ord, cf_a.cf_k, cf_b.cf_idx
            FROM (SELECT cf_w.cf_ord, cf_w.cf_k, cf_w.cf_c, row_number() OVER (PARTITION BY cf_w.cf_k, cf_w.cf_c ORDER BY cf_w.cf_ord) AS cf_r FROM cf_nw cf_w) cf_a
            JOIN (SELECT cf_o.cf_k, cf_o.cf_idx, cf_o.cf_c, row_number() OVER (PARTITION BY cf_o.cf_k, cf_o.cf_c ORDER BY cf_o.cf_idx) AS cf_r FROM cf_old cf_o) cf_b
              ON cf_b.cf_k = cf_a.cf_k AND cf_b.cf_c = cf_a.cf_c AND cf_b.cf_r = cf_a.cf_r
        ), cf_p2 AS (  -- 2a passada: as sobras, pela posicao
          SELECT cf_a.cf_ord, cf_a.cf_k, cf_b.cf_idx
            FROM (SELECT cf_w.cf_ord, cf_w.cf_k, row_number() OVER (PARTITION BY cf_w.cf_k ORDER BY cf_w.cf_c, cf_w.cf_ord) AS cf_r
                    FROM cf_nw cf_w WHERE NOT EXISTS (SELECT 1 FROM cf_p1 cf_x WHERE cf_x.cf_ord = cf_w.cf_ord)) cf_a
            JOIN (SELECT cf_o.cf_k, cf_o.cf_idx, row_number() OVER (PARTITION BY cf_o.cf_k ORDER BY cf_o.cf_idx) AS cf_r
                    FROM cf_old cf_o WHERE NOT EXISTS (SELECT 1 FROM cf_p1 cf_x WHERE cf_x.cf_k = cf_o.cf_k AND cf_x.cf_idx = cf_o.cf_idx)) cf_b
              ON cf_b.cf_k = cf_a.cf_k AND cf_b.cf_r = cf_a.cf_r
        ), cf_pp AS (
          SELECT * FROM cf_p1 UNION ALL SELECT * FROM cf_p2
        )
        SELECT cf_nx.cf_ord, cf_nx.cf_id,
               CASE WHEN cf_oo.cf_n = cf_nn.cf_n THEN cf_o.cf_q                         -- (a) mesmo numero de linhas
                    WHEN cf_oo.cf_n IS NULL OR NOT coalesce(v_cf_cortado, false) THEN NULL  -- linha nova do par / (b) mudou e o CAD nao foi cortado
                    WHEN cf_nx.cf_pos = 1 THEN cf_oo.cf_soma                              -- (c) mudou e o CAD foi cortado: o total conferido na 1a linha
                    WHEN cf_oo.cf_soma IS NULL THEN NULL                                  --     (nada conferido = tudo vazio)
                    ELSE 0 END AS cf_q
          FROM (SELECT cf_w.*, row_number() OVER (PARTITION BY cf_w.cf_k ORDER BY cf_w.cf_c, cf_w.cf_ord) AS cf_pos FROM cf_nw cf_w) cf_nx
          JOIN cf_nn ON cf_nn.cf_k = cf_nx.cf_k
          LEFT JOIN cf_oo ON cf_oo.cf_k = cf_nx.cf_k
          LEFT JOIN cf_pp ON cf_pp.cf_ord = cf_nx.cf_ord
          LEFT JOIN cf_old cf_o ON cf_o.cf_k = cf_pp.cf_k AND cf_o.cf_idx = cf_pp.cf_idx
      ) cf_r;
    END IF;
    FOR a IN SELECT value FROM jsonb_array_elements(COALESCE(_aviamentos, '[]'::jsonb)) LOOP
      IF v_vazia THEN
        v_cf_ord := v_cf_ord + 1;
        v_cf_item := v_cf_map -> v_cf_ord::text;  -- (a posicao da linha no payload; a tela nao manda a conferencia)
      END IF;
      INSERT INTO public.cad_aviamentos (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar, variante_aviamento_id)
      VALUES (v_cad_id, (a->>'aviamento_id')::uuid, (a->>'numero')::int, COALESCE((a->>'consumo')::numeric, 0),
              COALESCE((a->>'quantidade_enviar')::numeric, 0),
              -- "a separar": chave ligada = o que a Explosao conferiu (a tela do Sheet nao manda a conferencia); linha nova / sem conferencia = NULL
              CASE WHEN NOT v_vazia THEN COALESCE((a->>'quantidade_separar')::numeric, 0) ELSE (v_cf_item ->> 'q')::numeric END,
              NULLIF(a->>'variante_aviamento_id','')::uuid);
    END LOOP;
  END IF;

  IF jsonb_typeof(_etiquetas) = 'array' THEN
    IF v_vazia THEN
      -- [430000] a que linha nova vai cada conferencia (por par insumo x cor): ver as regras (a), (b), (c) no cabecalho da migration
      v_cf_ord := 0;
      SELECT coalesce(jsonb_object_agg(cf_r.cf_id, jsonb_build_object('q', cf_r.cf_q, 't', cf_r.cf_t)), '{}'::jsonb) INTO v_cf_map FROM (
        WITH cf_nw AS (
          SELECT cf_x.ord AS cf_ord, cf_x.ord::text AS cf_id,
                 coalesce(((cf_x.value ->> 'etiqueta_id')::uuid)::text, '') || '|' || coalesce((NULLIF(cf_x.value ->> 'cor_id', '')::uuid)::text, '') AS cf_k,
                 COALESCE((cf_x.value ->> 'consumo')::numeric, 0) AS cf_c
            FROM jsonb_array_elements(COALESCE(_etiquetas, '[]'::jsonb)) WITH ORDINALITY AS cf_x(value, ord)
        ), cf_old AS (
          SELECT cf_j.key AS cf_k, cf_i.idx AS cf_idx, (cf_i.value ->> 'c')::numeric AS cf_c, (cf_i.value ->> 'q')::numeric AS cf_q, cf_i.value -> 't' AS cf_t
            FROM jsonb_each(v_cf_etq) cf_j CROSS JOIN LATERAL jsonb_array_elements(cf_j.value) WITH ORDINALITY AS cf_i(value, idx)
        ), cf_nn AS (
          SELECT cf_k, count(*) AS cf_n FROM cf_nw GROUP BY cf_k
        ), cf_oo AS (
          SELECT cf_k, count(*) AS cf_n, sum(cf_q) AS cf_soma FROM cf_old GROUP BY cf_k
        ), cf_p1 AS (  -- 1a passada: a linha de consumo igual (a n-esima de cada consumo)
          SELECT cf_a.cf_ord, cf_a.cf_k, cf_b.cf_idx
            FROM (SELECT cf_w.cf_ord, cf_w.cf_k, cf_w.cf_c, row_number() OVER (PARTITION BY cf_w.cf_k, cf_w.cf_c ORDER BY cf_w.cf_ord) AS cf_r FROM cf_nw cf_w) cf_a
            JOIN (SELECT cf_o.cf_k, cf_o.cf_idx, cf_o.cf_c, row_number() OVER (PARTITION BY cf_o.cf_k, cf_o.cf_c ORDER BY cf_o.cf_idx) AS cf_r FROM cf_old cf_o) cf_b
              ON cf_b.cf_k = cf_a.cf_k AND cf_b.cf_c = cf_a.cf_c AND cf_b.cf_r = cf_a.cf_r
        ), cf_p2 AS (  -- 2a passada: as sobras, pela posicao
          SELECT cf_a.cf_ord, cf_a.cf_k, cf_b.cf_idx
            FROM (SELECT cf_w.cf_ord, cf_w.cf_k, row_number() OVER (PARTITION BY cf_w.cf_k ORDER BY cf_w.cf_c, cf_w.cf_ord) AS cf_r
                    FROM cf_nw cf_w WHERE NOT EXISTS (SELECT 1 FROM cf_p1 cf_x WHERE cf_x.cf_ord = cf_w.cf_ord)) cf_a
            JOIN (SELECT cf_o.cf_k, cf_o.cf_idx, row_number() OVER (PARTITION BY cf_o.cf_k ORDER BY cf_o.cf_idx) AS cf_r
                    FROM cf_old cf_o WHERE NOT EXISTS (SELECT 1 FROM cf_p1 cf_x WHERE cf_x.cf_k = cf_o.cf_k AND cf_x.cf_idx = cf_o.cf_idx)) cf_b
              ON cf_b.cf_k = cf_a.cf_k AND cf_b.cf_r = cf_a.cf_r
        ), cf_pp AS (
          SELECT * FROM cf_p1 UNION ALL SELECT * FROM cf_p2
        ), cf_ts AS (  -- "por tamanho" do par somado chave a chave (so numeros), para a regra (c)
          SELECT cf_u.cf_k, jsonb_object_agg(cf_u.cf_tk, cf_u.cf_tv) AS cf_t
            FROM (SELECT cf_o.cf_k, cf_e.key AS cf_tk, sum((cf_e.value #>> '{}')::numeric) AS cf_tv
                    FROM cf_old cf_o CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(cf_o.cf_t) = 'object' THEN cf_o.cf_t ELSE '{}'::jsonb END) cf_e
                   WHERE jsonb_typeof(cf_e.value) = 'number' GROUP BY 1, 2) cf_u
           GROUP BY cf_u.cf_k
        )
        SELECT cf_nx.cf_ord, cf_nx.cf_id,
               CASE WHEN cf_oo.cf_n = cf_nn.cf_n THEN cf_o.cf_q                         -- (a) mesmo numero de linhas
                    WHEN cf_oo.cf_n IS NULL OR NOT coalesce(v_cf_cortado, false) THEN NULL  -- linha nova do par / (b) mudou e o CAD nao foi cortado
                    WHEN cf_nx.cf_pos = 1 THEN cf_oo.cf_soma                              -- (c) mudou e o CAD foi cortado: o total conferido na 1a linha
                    WHEN cf_oo.cf_soma IS NULL THEN NULL                                  --     (nada conferido = tudo vazio)
                    ELSE 0 END AS cf_q,
               CASE WHEN cf_oo.cf_n = cf_nn.cf_n THEN CASE WHEN jsonb_typeof(cf_o.cf_t) = 'object' THEN cf_o.cf_t ELSE '{}'::jsonb END
                    WHEN cf_oo.cf_n IS NULL OR NOT coalesce(v_cf_cortado, false) THEN '{}'::jsonb
                    WHEN cf_nx.cf_pos = 1 THEN coalesce(cf_ts.cf_t, '{}'::jsonb)
                    ELSE '{}'::jsonb END AS cf_t
          FROM (SELECT cf_w.*, row_number() OVER (PARTITION BY cf_w.cf_k ORDER BY cf_w.cf_c, cf_w.cf_ord) AS cf_pos FROM cf_nw cf_w) cf_nx
          JOIN cf_nn ON cf_nn.cf_k = cf_nx.cf_k
          LEFT JOIN cf_oo ON cf_oo.cf_k = cf_nx.cf_k
          LEFT JOIN cf_pp ON cf_pp.cf_ord = cf_nx.cf_ord
          LEFT JOIN cf_old cf_o ON cf_o.cf_k = cf_pp.cf_k AND cf_o.cf_idx = cf_pp.cf_idx
          LEFT JOIN cf_ts ON cf_ts.cf_k = cf_nx.cf_k
      ) cf_r;
    END IF;
    FOR e IN SELECT value FROM jsonb_array_elements(COALESCE(_etiquetas, '[]'::jsonb)) LOOP
      IF v_vazia THEN
        v_cf_ord := v_cf_ord + 1;
        v_cf_item := v_cf_map -> v_cf_ord::text;  -- NULL nunca ocorre (toda linha do payload tem entrada); NULL = linha vazia
      END IF;
      INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho)
      VALUES (v_cad_id, (e->>'etiqueta_id')::uuid, NULLIF(e->>'cor_id','')::uuid, COALESCE((e->>'consumo')::numeric, 0),
              COALESCE((e->>'quantidade_planejada')::numeric, 0),
              CASE WHEN NOT v_vazia THEN COALESCE((e->>'quantidade_enviar')::numeric, 0) ELSE (v_cf_item ->> 'q')::numeric END,
              CASE WHEN NOT v_vazia THEN COALESCE(e->'enviar_por_tamanho', '{}'::jsonb) ELSE COALESCE(v_cf_item -> 't', '{}'::jsonb) END);
    END LOOP;
  END IF;

  UPDATE public.cad
     SET observacoes_molde = _observacoes_molde,
         data_previsao_corte = COALESCE(_data_previsao_corte, data_previsao_corte)
   WHERE id = v_cad_id;

  -- [Consumo CAD zerado - Task 3] Back-sync CAD->BOM CONDICIONAL: so reflete no BOM o que foi PREENCHIDO no CAD
  -- (consumo_cad > 0). consumo_cad 0 = nao preenchido = NAO escreve no BOM (salvar CAD vazio NAO zera o BOM/Plan).
  -- O %loss so reflete quando o loss do CAD > 0; senao PRESERVA o do BOM (decisao do dono 03/dez: preencher so o
  -- consumo no CAD, com loss_cad 0, NAO pode zerar o loss que o BOM ja tinha).
  UPDATE public.modelo_tecidos mt
     SET consumo = ct.consumo_cad,
         loss_percent = CASE WHEN ct.loss_percent_cad > 0 THEN ct.loss_percent_cad ELSE mt.loss_percent END
    FROM public.cad_tecidos ct
   WHERE ct.cad_id = v_cad_id AND mt.modelo_id = _modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero
     AND ct.consumo_cad > 0;

  -- [Consumo CAD zerado - Task 3, Etapa 2c] Reflexo DESCE ao Plan. Tecido: o slot daquele modelo acompanha o consumo
  -- preenchido no CAD (SO consumo_cad > 0; consumo 0 nao cascateia para o Plan). Loja sem slot = 0 linhas (no-op).
  UPDATE public.plan_tecido_materiais pm
     SET consumo = ct.consumo_cad
    FROM public.cad_tecidos ct
    JOIN public.plan_tecido_slots s ON s.modelo_id = _modelo_id AND s.tenant_id = v_tenant
   WHERE ct.cad_id = v_cad_id AND pm.slot_id = s.id AND pm.tipo = ct.tipo AND pm.numero = ct.numero
     AND ct.consumo_cad > 0;

  -- F5-3 Task 2: DIFF RESUMIDO do CAD (campos editaveis). Protegido: nunca derruba o Salvar.
  BEGIN
    WITH
    tf AS (  -- tamanho_folha por numero|tipo
      SELECT COALESCE(v_aud_tf_antes, '{}'::jsonb) ant,
             (SELECT COALESCE(jsonb_object_agg(numero::text||'|'||tipo, tamanho_folha), '{}'::jsonb)
                FROM public.cad_tecidos WHERE cad_id = v_cad_id) dep),
    tfk AS (SELECT DISTINCT k FROM tf, jsonb_object_keys(tf.ant || tf.dep) k),
    tfd AS (
      SELECT 'Tecido '||split_part(k,'|',1)||' · tamanho da folha' rot,
             NULLIF((SELECT ant->>k FROM tf), '')::numeric de,
             NULLIF((SELECT dep->>k FROM tf), '')::numeric para
        FROM tfk),
    var AS (  -- quantidade_folhas / metragem_planejada por numero|tipo|ordem
      SELECT COALESCE(v_aud_var_antes, '{}'::jsonb) ant,
             (SELECT COALESCE(jsonb_object_agg(ct.numero::text||'|'||ct.tipo||'|'||ctv.ordem::text,
                        jsonb_build_object('qf', ctv.quantidade_folhas, 'mp', ctv.metragem_planejada)), '{}'::jsonb)
                FROM public.cad_tecido_variantes ctv
                JOIN public.cad_tecidos ct ON ct.id = ctv.cad_tecido_id
               WHERE ct.cad_id = v_cad_id) dep),
    vark AS (SELECT DISTINCT k FROM var, jsonb_object_keys(var.ant || var.dep) k),
    vard AS (
      SELECT 'Tecido '||split_part(k,'|',1)||' v'||split_part(k,'|',3) rot,
             (SELECT ant->k FROM var) ja, (SELECT dep->k FROM var) jd
        FROM vark)
    SELECT jsonb_strip_nulls(jsonb_object_agg(kk, vv)) INTO v_aud_diff FROM (
      SELECT rot kk, jsonb_build_object('de', de, 'para', para) vv FROM tfd WHERE de IS DISTINCT FROM para
      UNION ALL
      SELECT rot||' · qtd folhas' kk, jsonb_build_object('de', (ja->>'qf')::numeric, 'para', (jd->>'qf')::numeric) vv
        FROM vard WHERE (ja->>'qf') IS DISTINCT FROM (jd->>'qf')
      UNION ALL
      SELECT rot||' · metragem planejada' kk, jsonb_build_object('de', (ja->>'mp')::numeric, 'para', (jd->>'mp')::numeric) vv
        FROM vard WHERE (ja->>'mp') IS DISTINCT FROM (jd->>'mp')
    ) s;
    IF _observacoes_molde IS DISTINCT FROM v_aud_molde_antes THEN
      v_aud_diff := COALESCE(v_aud_diff, '{}'::jsonb)
        || jsonb_build_object('Observações do molde', jsonb_build_object('de', v_aud_molde_antes, 'para', _observacoes_molde));
    END IF;
    IF v_vazia THEN
      -- [430000] conferencia que existia e NAO voltou (o par saiu do BOM, ficou vazio pela regra (b) ou diminuiu) e linhas juntadas com o CAD cortado (regra (c)): 1 entrada por par
      SELECT coalesce(jsonb_object_agg(cf_d.cf_rot || CASE WHEN cf_d.cf_n > 1 THEN ' (' || cf_d.cf_n || ')' ELSE '' END,
                                             jsonb_build_object('de', cf_d.cf_de, 'para', cf_d.cf_para)), '{}'::jsonb) INTO v_cf_diff
        FROM (SELECT cf_u.*, row_number() OVER (PARTITION BY cf_u.cf_rot ORDER BY cf_u.cf_kk) AS cf_n FROM (
          SELECT cf_z.cf_rot, cf_z.cf_de, cf_z.cf_para, cf_z.cf_k AS cf_kk
            FROM (
              SELECT cf_x.cf_k,
                     cf_x.cf_rot0 || CASE WHEN cf_x.cf_modo = 'l' THEN ' (linhas do par mudaram)' ELSE '' END AS cf_rot,
                     CASE WHEN cf_x.cf_modo = 'l' THEN to_jsonb(cf_x.cf_lista) ELSE to_jsonb(cf_x.cf_v) END AS cf_de,
                     CASE WHEN cf_x.cf_modo = 'l' THEN to_jsonb(trim_scale(cf_x.cf_v)::text || repeat(' + 0', (cf_x.cf_dn - 1)::integer)) ELSE to_jsonb(cf_x.cf_dv) END AS cf_para
                FROM (
                  SELECT cf_ant.cf_k, cf_ant.cf_v, cf_ant.cf_lista, cf_dep.cf_v AS cf_dv, cf_dep.cf_n AS cf_dn,
                         coalesce(cf_a.codigo_nome, 'Aviamento') || ' · '
                           || coalesce(nullif(concat_ws(' - ', nullif(btrim(cf_va.nome_variante), ''), cf_c.nome, cf_ap.nome), ''), 'Sem variante')
                           || ' — a separar' AS cf_rot0,
                         CASE WHEN cf_ant.cf_v IS NULL THEN NULL
                              WHEN cf_ant.cf_v IS DISTINCT FROM cf_dep.cf_v THEN 's'
                              WHEN coalesce(v_cf_cortado, false) AND coalesce(cf_dep.cf_n, 0) > 0 AND cf_dep.cf_n <> cf_ant.cf_n THEN 'l' END AS cf_modo
                    FROM (SELECT cf_j.key AS cf_k, jsonb_array_length(cf_j.value) AS cf_n,
                                 (SELECT sum((cf_q.value ->> 'q')::numeric) FROM jsonb_array_elements(cf_j.value) cf_q) AS cf_v,
                                 (SELECT string_agg(coalesce(trim_scale((cf_q.value ->> 'q')::numeric)::text, 'vazio'), ' + ' ORDER BY cf_q.idx)
                                    FROM jsonb_array_elements(cf_j.value) WITH ORDINALITY AS cf_q(value, idx)) AS cf_lista
                            FROM jsonb_each(v_cf_avi) cf_j) cf_ant
                    LEFT JOIN (SELECT coalesce(ca.aviamento_id::text, '') || '|' || coalesce(ca.variante_aviamento_id::text, '') AS cf_k, sum(ca.quantidade_separar) AS cf_v, count(*) AS cf_n
                                 FROM public.cad_aviamentos ca WHERE ca.cad_id = v_cad_id GROUP BY 1) cf_dep ON cf_dep.cf_k = cf_ant.cf_k
                    LEFT JOIN public.aviamentos cf_a ON cf_a.id = NULLIF(split_part(cf_ant.cf_k, '|', 1), '')::uuid
                    LEFT JOIN public.variantes_aviamento cf_va ON cf_va.id = NULLIF(split_part(cf_ant.cf_k, '|', 2), '')::uuid
                    LEFT JOIN public.cores cf_c ON cf_c.id = cf_va.cor_id
                    LEFT JOIN public.cores_apelido cf_ap ON cf_ap.id = cf_va.cor_apelido_id
                ) cf_x
               WHERE cf_x.cf_modo IS NOT NULL
            ) cf_z
          UNION ALL
          SELECT cf_z.cf_rot, cf_z.cf_de, cf_z.cf_para, cf_z.cf_k AS cf_kk
            FROM (
              SELECT cf_x.cf_k,
                     cf_x.cf_rot0 || CASE WHEN cf_x.cf_modo = 'l' THEN ' (linhas do par mudaram)' ELSE '' END AS cf_rot,
                     CASE WHEN cf_x.cf_modo = 'l' THEN to_jsonb(cf_x.cf_lista) ELSE to_jsonb(cf_x.cf_v) END AS cf_de,
                     CASE WHEN cf_x.cf_modo = 'l' THEN to_jsonb(trim_scale(cf_x.cf_v)::text || repeat(' + 0', (cf_x.cf_dn - 1)::integer)) ELSE to_jsonb(cf_x.cf_dv) END AS cf_para
                FROM (
                  SELECT cf_ant.cf_k, cf_ant.cf_v, cf_ant.cf_lista, cf_dep.cf_v AS cf_dv, cf_dep.cf_n AS cf_dn,
                         coalesce(cf_e.nome, 'Insumo') || coalesce(' · ' || cf_c2.nome, '') || ' — a enviar' AS cf_rot0,
                         CASE WHEN cf_ant.cf_v IS NULL THEN NULL
                              WHEN cf_ant.cf_v IS DISTINCT FROM cf_dep.cf_v THEN 's'
                              WHEN coalesce(v_cf_cortado, false) AND coalesce(cf_dep.cf_n, 0) > 0 AND cf_dep.cf_n <> cf_ant.cf_n THEN 'l' END AS cf_modo
                    FROM (SELECT cf_j.key AS cf_k, jsonb_array_length(cf_j.value) AS cf_n,
                                 (SELECT sum((cf_q.value ->> 'q')::numeric) FROM jsonb_array_elements(cf_j.value) cf_q) AS cf_v,
                                 (SELECT string_agg(coalesce(trim_scale((cf_q.value ->> 'q')::numeric)::text, 'vazio'), ' + ' ORDER BY cf_q.idx)
                                    FROM jsonb_array_elements(cf_j.value) WITH ORDINALITY AS cf_q(value, idx)) AS cf_lista
                            FROM jsonb_each(v_cf_etq) cf_j) cf_ant
                    LEFT JOIN (SELECT coalesce(ce.etiqueta_id::text, '') || '|' || coalesce(ce.cor_id::text, '') AS cf_k, sum(ce.quantidade_enviar) AS cf_v, count(*) AS cf_n
                                 FROM public.cad_etiquetas ce WHERE ce.cad_id = v_cad_id GROUP BY 1) cf_dep ON cf_dep.cf_k = cf_ant.cf_k
                    LEFT JOIN public.etiquetas cf_e ON cf_e.id = NULLIF(split_part(cf_ant.cf_k, '|', 1), '')::uuid
                    LEFT JOIN public.cores cf_c2 ON cf_c2.id = NULLIF(split_part(cf_ant.cf_k, '|', 2), '')::uuid
                ) cf_x
               WHERE cf_x.cf_modo IS NOT NULL
            ) cf_z
        ) cf_u) cf_d;
      v_aud_diff := COALESCE(v_aud_diff, '{}'::jsonb) || v_cf_diff;
    END IF;
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'CAD', 'cad', v_aud_diff);
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;

  -- [E1 T2, R5] o Salvar do CAD tambem liga o forro/Tecido 2 no card e re-deriva a copia do plano (2a chamada na mesma txn = nenhuma escrita)
  PERFORM public._e1_card_ligar_forros(_modelo_id);
  PERFORM public._e1_plano_derivar(_modelo_id);

  RETURN v_cad_id;
END;
$function$
