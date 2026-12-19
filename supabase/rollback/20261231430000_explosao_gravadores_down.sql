-- Inverso de supabase/migrations/20261231430000_explosao_gravadores.sql: devolve as 5 funcoes ao texto de antes (md5 7a44c25f..., 8127c969..., 632059dd..., 61928b34..., c7cc50cf...).
-- O Salvar do Sheet e o recebimento do comprado voltam a gravar o que a tela manda e o Enviar a Explosao volta a copiar a planejada como "a separar"; a Auditoria dessas 3 portas some.
-- So catalogo, qualquer hora, idempotente (cada funcao aceita o DEPOIS ou o proprio ANTES). Nenhum helper/funcao e dropado (esta migration nao criou nada).
-- Guarda lossg430_down (P0001, nada muda): texto diferente = outra frente mexeu por cima (desfaca-a antes; LIFO: SITE -> 450000_down -> 440000_down -> este -> 420000_down).
-- RECUSA (P0001 lossg430_down, ASCII, nada muda) se a chave _explosao_semente_vazia() estiver LIGADA (a 450000 esta por cima): o texto de ANTES nao entende linha vazia (o Salvar do Sheet e o recebimento
-- gravariam 0 = "conferi e nao vai" em linha que ninguem conferiu) - desfaca a 450000 antes.
-- Depois deste, os inversos antigos que pinam estas funcoes voltam a valer (20261231176000_down e 20261221150000_down); o 420000_down tambem (esta migration e quem o travava).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
-- VOLTA INTEIRA, SEM PAUSA NO MEIO (M1 da revisao): depois de desligar a chave e antes do ultimo inverso, linhas vazias no banco deixam o site antigo sem salvar a Explosao e o texto antigo deste Salvar troca o vazio pela semente.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  r record;
  i int := 0;
  v text;
  chave boolean;
BEGIN
  IF to_regprocedure('public._explosao_semente_vazia()') IS NOT NULL THEN
    EXECUTE 'SELECT public._explosao_semente_vazia()' INTO chave;
    IF chave IS TRUE THEN
      RAISE EXCEPTION 'lossg430_down: a chave _explosao_semente_vazia() esta LIGADA (a 450000 esta por cima) - desfaca a 450000 antes; nada mudou' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', '7a44c25fd9c0dbc24f47ba6ac19b4647', 'bfdc37242949bbdfe027edadad6bede9'),
      ('public._enviar_modelo_para_cad_core(uuid,text,text)', '8127c96945953e4147af4687c051ddc6', '104866f446b359076106a92c9235e08d'),
      ('public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)', '632059dd1005b5932e4490fb5ed11574', '27f6ff6e3cfacc1cb4e8faf2f8ef9771'),
      ('public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)', '61928b34ac82136a45eb04928cb309ed', '280b9e268b2c6928862f9ad001d6f01d'),
      ('public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)', 'c7cc50cf15d81ef673b2422d4b0698dd', '214fe15acd25bb6135e571d0918fed96')
    ) AS t(sig, antes, depois)
  LOOP
    i := i + 1;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'lossg430_down: % com texto inesperado (md5 %) - outra frente mexeu por cima; desfaca-a antes', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    PERFORM set_config('app.lossg430_antes_' || i, (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)), true);
  END LOOP;
END
$guarda$;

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

  DELETE FROM public.cad_tecidos WHERE cad_id = v_cad_id;          -- cascateia variantes
  DELETE FROM public.cad_aviamentos WHERE cad_id = v_cad_id;
  DELETE FROM public.cad_etiquetas WHERE cad_id = v_cad_id;

  IF v_has_grades THEN
    SELECT EXISTS(SELECT 1 FROM public.controle_qualidade q
                  WHERE q.cad_id = v_cad_id AND q.status = 'confirmado')
      INTO v_cq_confirmado;
    IF v_cq_confirmado THEN
      SELECT COALESCE(jsonb_object_agg(
               cg.variante_numero::text,
               jsonb_build_object('gr', cg.grades_reais, 'gt', cg.grade_total_real)
             ), '{}'::jsonb)
        INTO v_reais
        FROM public.cad_grades cg
       WHERE cg.cad_id = v_cad_id;
    END IF;

    DELETE FROM public.cad_grades WHERE cad_id = v_cad_id;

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
    FOR v_mg IN SELECT mg.variante_numero, mg.grades, mg.grade_total, coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(CASE WHEN jsonb_typeof(mg.grades) = 'object' THEN mg.grades ELSE '{}'::jsonb END) AS ce), 0) AS soma FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id ORDER BY mg.variante_numero LOOP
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
  PERFORM public._poda_variantes_cad(v_cad_id, _modelo_id);

  -- [E1 T2] a gravacao unica da grade (acima) ja escreveu `_proporcoes` quando mudou; aqui so o que ainda difere (IS DISTINCT FROM: sem escrita a toa) - segue valendo
  -- quando `_grades` vem vazio (a gravacao unica nem roda) e quando `_proporcoes` e NULL (vira {} como sempre).
  UPDATE public.modelos SET proporcoes = COALESCE(_proporcoes, '{}'::jsonb) WHERE id = _modelo_id AND proporcoes IS DISTINCT FROM COALESCE(_proporcoes, '{}'::jsonb);

  IF jsonb_typeof(_aviamentos) = 'array' THEN
    FOR a IN SELECT value FROM jsonb_array_elements(COALESCE(_aviamentos, '[]'::jsonb)) LOOP
      INSERT INTO public.cad_aviamentos (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar, variante_aviamento_id)
      VALUES (v_cad_id, (a->>'aviamento_id')::uuid, (a->>'numero')::int, COALESCE((a->>'consumo')::numeric, 0),
              COALESCE((a->>'quantidade_enviar')::numeric, 0), COALESCE((a->>'quantidade_separar')::numeric, 0),
              NULLIF(a->>'variante_aviamento_id','')::uuid);
    END LOOP;
  END IF;

  IF jsonb_typeof(_etiquetas) = 'array' THEN
    FOR e IN SELECT value FROM jsonb_array_elements(COALESCE(_etiquetas, '[]'::jsonb)) LOOP
      INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho)
      VALUES (v_cad_id, (e->>'etiqueta_id')::uuid, NULLIF(e->>'cor_id','')::uuid, COALESCE((e->>'consumo')::numeric, 0),
              COALESCE((e->>'quantidade_planejada')::numeric, 0), COALESCE((e->>'quantidade_enviar')::numeric, 0),
              COALESCE(e->'enviar_por_tamanho', '{}'::jsonb));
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
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'CAD', 'cad', v_aud_diff);
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;

  -- [E1 T2, R5] o Salvar do CAD tambem liga o forro/Tecido 2 no card e re-deriva a copia do plano (2a chamada na mesma txn = nenhuma escrita)
  PERFORM public._e1_card_ligar_forros(_modelo_id);
  PERFORM public._e1_plano_derivar(_modelo_id);

  RETURN v_cad_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public._enviar_modelo_para_cad_core(_modelo_id uuid, _observacoes_tecnicas text DEFAULT NULL::text, _ficha_medida_url text DEFAULT NULL::text)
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
  v_grade_total numeric;
  rt record;
  rg record;
  ra record;
  v_idx int := 0;
  v_gate_ok boolean;
  v_gate_label text;
  v_status text;
  v_status_plan text;
  v_status_gate text;
  v_explosao_antes text;  -- [seg s1 M2] GUC app.explosao_sistema (liga e RESTAURA)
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

  -- [fechamento Task 3] custo fechado BARRA o CAD de mexer no consumo (decisao do dono) - SEM bypass de sistema aqui.
  PERFORM public._custo_fechado_barra(_modelo_id, false);

  -- leves L3 kanban #11: serializa envios do MESMO card. Mesma chave do enforce_unique_fk de cad.modelo_id (o INSERT abaixo
  -- pede de novo a mesma trava - reentrante na mesma transacao): o 2o envio simultaneo espera o 1o e, depois do COMMIT dele,
  -- acha o CAD e segue o caminho idempotente (antes: unique_violation "Ja existe registro em cad...").
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));

  -- Gate de etapa (configurável por loja, tenant_config.explosao_envio_status): o modelo
  -- só é enviado à Explosão A PARTIR da etapa configurada (ou de qualquer etapa POSTERIOR
  -- na ordem do board). Ausente ⇒ 'aprovado'. Órfã ⇒ fallback 'aprovado'.
  -- ERRCODE P0001 (NÃO 23514 — senão erro-mensagem.ts engole a mensagem PT).
  SELECT status_desenvolvimento, status_planejamento INTO v_status, v_status_plan FROM public.modelos WHERE id = _modelo_id;
  v_status_gate := public._kanban_status_gate(v_tenant, _modelo_id, v_status);
  -- leves L3 (R14 msg reprovado, P-190 A): com a chave ligada, card em 'reprovado' nao tem posicao (gate NULL) - o motivo e o
  -- reprovado, nao a etapa. ASCII com prefixo (a tela traduz: src/lib/erro-mensagem.ts).
  -- [fix round 1, A1 / P-213 A] reprovado = Dev OU Planejamento; reprovado no PLANEJAMENTO nunca vai a Explosao (qualquer
  -- chave - o _kanban_status_gate da 20261027140000 tambem o tira da regua; aqui fica independente dela).
  IF public._kanban_norm(v_status_plan) = 'reprovado'
     OR (v_status_gate IS NULL AND public._kanban_norm(v_status) = 'reprovado') THEN
    RAISE EXCEPTION 'reprovado_explosao: Card reprovado nao vai a Explosao' USING ERRCODE = 'P0001';
  END IF;
  SELECT g.ok, g.req_label INTO v_gate_ok, v_gate_label
    FROM public._explosao_envio_gate(v_tenant, v_status_gate) AS g;
  IF NOT COALESCE(v_gate_ok, false) THEN
    RAISE EXCEPTION 'O modelo precisa estar na etapa "%" (ou posterior) para ser enviado à Explosão.', v_gate_label
      USING ERRCODE = 'P0001';
  END IF;

  -- F6 Fluxo 2 (Bloco B) — requisitos CONFIGURAVEIS do Enviar a Explosao. OPT-IN: lista vazia pula tudo.
  -- Gate SO dos configurados (a lista fixa REF/nome/etc. segue so no front). Modulo desligado = satisfeita
  -- (o avaliador ja aplica _kanban_cond_na). Recusa ASCII P0001.
  DECLARE
    v_reqs jsonb;
    v_cond jsonb;
    v_faltando text;
  BEGIN
    SELECT explosao_requisitos INTO v_reqs FROM public.tenant_config WHERE tenant_id = v_tenant;
    IF v_reqs IS NOT NULL AND jsonb_typeof(v_reqs) = 'array' AND jsonb_array_length(v_reqs) > 0 THEN
      v_cond := COALESCE(public._avaliar_condicoes_kanban_core(v_tenant, ARRAY[_modelo_id]) -> _modelo_id::text, '{}'::jsonb);
      -- Lista (ASCII, separada por virgula) das keys exigidas e NAO satisfeitas (key ausente no mapa = nao satisfeita).
      SELECT string_agg(k.key, ',' ORDER BY k.key) INTO v_faltando
        FROM jsonb_array_elements_text(v_reqs) AS k(key)
        WHERE COALESCE((v_cond ->> k.key)::boolean, false) = false;
      IF v_faltando IS NOT NULL THEN
        RAISE EXCEPTION 'explosao_requisito_faltando: %', v_faltando USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END;

  -- IDEMPOTENTE: se o CAD já existe (o save do card cria/sincroniza), NÃO recria.
  -- Só atualiza observações/ficha (se informadas) e marca o modelo como enviado à Explosão.
  SELECT id INTO v_cad_id FROM public.cad WHERE modelo_id = _modelo_id ORDER BY id LIMIT 1;
  IF v_cad_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext(v_cad_id::text));  -- [urg r4] mesma chave/ordem do salvar_terceirizados
    UPDATE public.cad
       SET observacoes_tecnicas = COALESCE(_observacoes_tecnicas, observacoes_tecnicas),
           ficha_medida_url     = COALESCE(_ficha_medida_url, ficha_medida_url)
     WHERE id = v_cad_id;
    PERFORM public._servicos_da_mo_criar(_modelo_id, v_cad_id);  -- [urg r4] blocos de Servicos nascem da M.O. (antes de modelos)
    v_explosao_antes := current_setting('app.explosao_sistema', true);  -- [seg s1 M2] a guarda de modelos so aceita enviado_cad com a GUC
    PERFORM set_config('app.explosao_sistema', 'on', true);
    UPDATE public.modelos SET enviado_cad = true WHERE id = _modelo_id;
    PERFORM set_config('app.explosao_sistema', coalesce(v_explosao_antes, ''), true);
    RETURN v_cad_id;
  END IF;

  INSERT INTO public.cad (modelo_id, observacoes_tecnicas, ficha_medida_url, status_corte)
  VALUES (_modelo_id, _observacoes_tecnicas, _ficha_medida_url, 'pendente')
  RETURNING id INTO v_cad_id;

  -- Copia tecidos + variantes (preserva ordem e multiplicador).
  FOR rt IN
    SELECT id, artigo_id, numero, tipo, consumo, loss_percent, custo_previsto
    FROM public.modelo_tecidos WHERE modelo_id = _modelo_id ORDER BY numero
  LOOP
    -- consumo/perda/custo do CAD nascem ZERADOS: nao se copia o BOM (quem preenche e a pessoa, na Explosao)
    INSERT INTO public.cad_tecidos
      (cad_id, artigo_id, numero, tipo, consumo_cad, loss_percent_cad, custo_cad, tamanho_folha)
    VALUES
      (v_cad_id, rt.artigo_id, rt.numero, rt.tipo,
       0, 0, 0, 0)
    RETURNING id INTO v_new_tid;

    INSERT INTO public.cad_tecido_variantes
      (cad_tecido_id, variante_tecido_id, ordem, multiplicador,
       quantidade_folhas, metragem_planejada, metragem_enviada, complementa_variante_ids)
    SELECT v_new_tid, mtv.variante_tecido_id, mtv.ordem,
           COALESCE(mtv.multiplicador, 1), 0, 0, 0, mtv.complementa_variante_ids
    FROM public.modelo_tecido_variantes mtv
    WHERE mtv.modelo_tecido_id = rt.id;
  END LOOP;

  -- Copia grade planejada -> cad_grades (planejada = real).
  -- [E1 delta da sobra, 16/dez, 13.4] O CAD/Explosao le os TAMANHOS: o total planejado/real e o consumo de aviamento usam a SOMA dos tamanhos da linha (card com sobra confirmada: 74 no card, 72 no CAD).
  v_grade_total := 0;
  FOR rg IN
    SELECT variante_numero, grades, grade_total, coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(CASE WHEN jsonb_typeof(modelo_grades.grades) = 'object' THEN modelo_grades.grades ELSE '{}'::jsonb END) AS ce), 0) AS soma
    FROM public.modelo_grades WHERE modelo_id = _modelo_id
  LOOP
    INSERT INTO public.cad_grades
      (cad_id, variante_numero, grades_planejadas, grades_reais,
       grade_total_planejada, grade_total_real)
    VALUES
      (v_cad_id, rg.variante_numero,
       COALESCE(rg.grades, '{}'::jsonb), COALESCE(rg.grades, '{}'::jsonb),
       COALESCE(rg.soma, 0), COALESCE(rg.soma, 0));
    v_grade_total := v_grade_total + COALESCE(rg.soma, 0);
  END LOOP;

  -- Copia aviamentos (qtd = consumo * grade total geral; numero sequencial).
  -- [NOVO] leva a variante_aviamento_id do BOM p/ o CAD → cad_aviamentos vira
  -- POR aviamento×variante (base da "a separar" editável por variante na Explosão).
  FOR ra IN
    SELECT aviamento_id, consumo, variante_aviamento_id
    FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id ORDER BY numero
  LOOP
    v_idx := v_idx + 1;
    INSERT INTO public.cad_aviamentos
      (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar, variante_aviamento_id)
    VALUES
      (v_cad_id, ra.aviamento_id, v_idx,
       COALESCE(ra.consumo, 0),
       ROUND(COALESCE(ra.consumo, 0) * v_grade_total, 4),
       ROUND(COALESCE(ra.consumo, 0) * v_grade_total, 4),
       ra.variante_aviamento_id);
  END LOOP;

  PERFORM public._servicos_da_mo_criar(_modelo_id, v_cad_id);  -- [urg r4] (antes de modelos)
  v_explosao_antes := current_setting('app.explosao_sistema', true);  -- [seg s1 M2] idem
  PERFORM set_config('app.explosao_sistema', 'on', true);
  UPDATE public.modelos SET enviado_cad = true WHERE id = _modelo_id;
  PERFORM set_config('app.explosao_sistema', coalesce(v_explosao_antes, ''), true);

  RETURN v_cad_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public._receber_oc_p_acabado_core(_oc_id uuid, _dados jsonb, _grade jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_oc record;
  v_produto record;
  v_cad_id uuid;
  v_grade_final jsonb;
  rec record;
  tam_rec record;
  v_var_grade jsonb;
  v_planejadas jsonb;
  v_reais jsonb;
  v_tot_plan int;
  v_tot_real int;
  v_grand_total int := 0;
  v_pedida numeric;
  v_recebida numeric;
  v_defeito numeric;
begin
  -- [r13] recebimento antigo por OC inteira: agora e POR ITEM (receber_item_oc_p_acabado). Recusa (ASCII, P0001).
  raise exception 'versao_antiga: recarregue a pagina' using errcode = 'P0001';
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  select * into v_oc from public.ocs_p_acabado where id = _oc_id and tenant_id = v_tenant for update;
  if not found then
    raise exception 'OC não encontrada';
  end if;

  if v_oc.produto_acabado_id is null then
    raise exception 'Crie o card no Planejamento antes de receber — o recebimento alimenta CQ e Direcionamento.'
      using errcode = 'P0001';
  end if;

  select * into v_produto from public.produtos_acabados
    where id = v_oc.produto_acabado_id and tenant_id = v_tenant;
  if not found or v_produto.modelo_id is null then
    raise exception 'Crie o card no Planejamento antes de receber — o recebimento alimenta CQ e Direcionamento.'
      using errcode = 'P0001';
  end if;

  v_grade_final := coalesce(_grade, v_oc.grade_detalhe, '{}'::jsonb);

  update public.ocs_p_acabado set
    data_entrega = nullif(_dados->>'data_entrega', '')::date,
    nota_fiscal = _dados->>'nota_fiscal',
    responsavel_recebimento_id = nullif(_dados->>'responsavel_recebimento_id', '')::uuid,
    devolucao = _dados->>'devolucao',
    revisao = _dados->>'revisao',
    grade_detalhe = v_grade_final,
    status = 'recebido',
    updated_at = now()
  where id = _oc_id;

  -- upsert cad (1 por modelo — trigger enforce_unique_fk('modelo_id') garante a
  -- invariante; aqui só evitamos o INSERT redundante quando já existe).
  select id into v_cad_id from public.cad where modelo_id = v_produto.modelo_id and tenant_id = v_tenant;
  if v_cad_id is null then
    insert into public.cad (tenant_id, modelo_id) values (v_tenant, v_produto.modelo_id)
      returning id into v_cad_id;
  end if;

  -- upsert cad_grades por variante: variante_numero = ordem; grades_planejadas = pedida
  -- por tamanho; grades_reais = max(0, recebida−defeito) por tamanho.
  for rec in
    select ordem from public.produto_acabado_variantes
    where produto_acabado_id = v_produto.id
    order by ordem
  loop
    v_var_grade := coalesce(v_grade_final -> rec.ordem::text, '{}'::jsonb);
    v_planejadas := '{}'::jsonb;
    v_reais := '{}'::jsonb;
    v_tot_plan := 0;
    v_tot_real := 0;

    for tam_rec in select key, value from jsonb_each(v_var_grade) loop
      v_pedida := coalesce(nullif(tam_rec.value->>'pedida', '')::numeric, 0);
      v_recebida := coalesce(nullif(tam_rec.value->>'recebida', '')::numeric, 0);
      v_defeito := coalesce(nullif(tam_rec.value->>'defeito', '')::numeric, 0);

      v_planejadas := v_planejadas || jsonb_build_object(tam_rec.key, v_pedida::int);
      v_reais := v_reais || jsonb_build_object(tam_rec.key, greatest(0, v_recebida - v_defeito)::int);
      v_tot_plan := v_tot_plan + v_pedida::int;
      v_tot_real := v_tot_real + greatest(0, v_recebida - v_defeito)::int;
    end loop;

    insert into public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
    values (v_cad_id, rec.ordem, v_planejadas, v_reais, v_tot_plan, v_tot_real)
    on conflict (cad_id, variante_numero) do update set
      grades_planejadas = excluded.grades_planejadas,
      grades_reais = excluded.grades_reais,
      grade_total_planejada = excluded.grade_total_planejada,
      grade_total_real = excluded.grade_total_real;

    v_grand_total := v_grand_total + v_tot_real;
  end loop;

  -- NOVO (set/2026): materializa cad_etiquetas do BOM (modelo_etiquetas) — a etiqueta/insumo a
  -- separar na Explosão (troca de etiqueta da revenda). quantidade_planejada = quantidade_enviar =
  -- consumo × peças reais recebidas. Idempotente: apaga e regrava as do cad (sem UNIQUE p/ upsert).
  -- O caminho manufaturado NÃO usa esta função — só revenda passa por aqui.
  delete from public.cad_etiquetas where cad_id = v_cad_id;
  insert into public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar)
  -- [urg R1] insumo vinculado a UM tamanho: consumo x pecas recebidas DAQUELE tamanho (grade real do cad, regravada acima)
  select v_cad_id, me.etiqueta_id, me.cor_id, me.consumo,
         round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2),
         round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2)
  from public.modelo_etiquetas me
  where me.modelo_id = v_produto.modelo_id;

  -- upsert controle_qualidade: mantém 'pendente' (default da coluna) se não existe;
  -- se já existe (inclusive 'confirmado'), NÃO toca — o cad_grades acima já regravou
  -- grades_reais e o trigger trg_rebaixa_direcionamento_grade (AFTER UPDATE OF
  -- grades_reais ON cad_grades) cuida da rebaixa do Direcionamento sozinho.
  if not exists (select 1 from public.controle_qualidade where cad_id = v_cad_id) then
    insert into public.controle_qualidade (cad_id, tenant_id, status) values (v_cad_id, v_tenant, 'pendente');
  end if;

  -- Novo: custo real chegou — recomputa e persiste os preços derivados do espelho
  -- (defensivo/paridade; ver comentário no cabeçalho da migração).
  perform public._pa_recomputar_precos_modelo_core(v_produto.id, true);  -- [fechamento 11.4] receber OC MOVE o preco fechado de proposito (fato fisico): _permitir_fechado=true

  return jsonb_build_object('cad_id', v_cad_id, 'total_real', v_grand_total);
end;
$function$;

CREATE OR REPLACE FUNCTION public._receber_item_oc_p_acabado_core(_oc_id uuid, _item_id uuid, _dados jsonb, _itens jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_item record;
  v_produto record;
  v_cad_id uuid;
  v_grade_final jsonb;
  rec record; tam_rec record;
  v_var_grade jsonb; v_planejadas jsonb; v_reais jsonb;
  v_tot_plan int; v_tot_real int; v_grand_total int := 0;
  v_pedida numeric; v_recebida numeric; v_defeito numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant' USING ERRCODE = '42501';
  END IF;

  -- 1) salva as pendencias (estado completo da OC) ANTES de receber — atomico; "CRITICAL" da inv.1 garantido pela txn.
  PERFORM public._salvar_oc_p_acabado_itens_core(_oc_id, _dados, _itens, _rev_base);

  -- 2) recebe o item
  SELECT * INTO v_item FROM public.ocs_p_acabado_itens WHERE id = _item_id AND oc_id = _oc_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: item' USING ERRCODE = 'P0002'; END IF;
  IF v_item.produto_acabado_id IS NULL THEN
    RAISE EXCEPTION 'Crie o card no Planejamento antes de receber.' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_produto FROM public.produtos_acabados WHERE id = v_item.produto_acabado_id AND tenant_id = v_tenant;
  IF NOT FOUND OR v_produto.modelo_id IS NULL THEN
    RAISE EXCEPTION 'Crie o card no Planejamento antes de receber.' USING ERRCODE = 'P0001';
  END IF;

  v_grade_final := coalesce(v_item.grade_detalhe, '{}'::jsonb);

  -- [#16] os campos de recebimento JA foram gravados pelo Salvar acima (itens). As chaves item_* do _dados, quando presentes,
  -- valem por cima (compatibilidade); AUSENTES = mantem o que o Salvar gravou (antes zeravam).
  UPDATE public.ocs_p_acabado_itens SET
    data_entrega = CASE WHEN _dados ? 'item_data_entrega' THEN nullif(_dados->>'item_data_entrega','')::date ELSE data_entrega END,
    nota_fiscal = CASE WHEN _dados ? 'item_nota_fiscal' THEN nullif(_dados->>'item_nota_fiscal','') ELSE nota_fiscal END,
    responsavel_recebimento_id = CASE WHEN _dados ? 'item_responsavel_recebimento_id' THEN nullif(_dados->>'item_responsavel_recebimento_id','')::uuid ELSE responsavel_recebimento_id END,
    devolucao = CASE WHEN _dados ? 'item_devolucao' THEN nullif(_dados->>'item_devolucao','') ELSE devolucao END,
    revisao = CASE WHEN _dados ? 'item_revisao' THEN nullif(_dados->>'item_revisao','') ELSE revisao END,
    status = 'recebido',
    updated_at = now()
  WHERE id = _item_id;

  -- upsert cad BARE (1 por modelo)
  SELECT id INTO v_cad_id FROM public.cad WHERE modelo_id = v_produto.modelo_id AND tenant_id = v_tenant;
  IF v_cad_id IS NULL THEN
    INSERT INTO public.cad (tenant_id, modelo_id) VALUES (v_tenant, v_produto.modelo_id) RETURNING id INTO v_cad_id;
  END IF;

  -- cad_grades por variante: planejada = pedida; real = max(0, recebida-defeito)
  FOR rec IN SELECT ordem FROM public.produto_acabado_variantes WHERE produto_acabado_id = v_produto.id ORDER BY ordem LOOP
    v_var_grade := coalesce(v_grade_final -> rec.ordem::text, '{}'::jsonb);
    v_planejadas := '{}'::jsonb; v_reais := '{}'::jsonb; v_tot_plan := 0; v_tot_real := 0;
    FOR tam_rec IN SELECT key, value FROM jsonb_each(v_var_grade) LOOP
      v_pedida := coalesce(nullif(tam_rec.value->>'pedida','')::numeric, 0);
      v_recebida := coalesce(nullif(tam_rec.value->>'recebida','')::numeric, 0);
      v_defeito := coalesce(nullif(tam_rec.value->>'defeito','')::numeric, 0);
      v_planejadas := v_planejadas || jsonb_build_object(tam_rec.key, v_pedida::int);
      v_reais := v_reais || jsonb_build_object(tam_rec.key, greatest(0, v_recebida - v_defeito)::int);
      v_tot_plan := v_tot_plan + v_pedida::int;
      v_tot_real := v_tot_real + greatest(0, v_recebida - v_defeito)::int;
    END LOOP;
    INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
    VALUES (v_cad_id, rec.ordem, v_planejadas, v_reais, v_tot_plan, v_tot_real)
    ON CONFLICT (cad_id, variante_numero) DO UPDATE SET
      grades_planejadas = excluded.grades_planejadas, grades_reais = excluded.grades_reais,
      grade_total_planejada = excluded.grade_total_planejada, grade_total_real = excluded.grade_total_real;
    v_grand_total := v_grand_total + v_tot_real;
  END LOOP;

  -- cad_etiquetas com os helpers da R1 (insumo por tamanho); idempotente
  DELETE FROM public.cad_etiquetas WHERE cad_id = v_cad_id;
  INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar)
  SELECT v_cad_id, me.etiqueta_id, me.cor_id, me.consumo,
         round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2),
         round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2)
  FROM public.modelo_etiquetas me WHERE me.modelo_id = v_produto.modelo_id;

  -- CQ pendente so se nao existir
  IF NOT EXISTS (SELECT 1 FROM public.controle_qualidade WHERE cad_id = v_cad_id) THEN
    INSERT INTO public.controle_qualidade (cad_id, tenant_id, status) VALUES (v_cad_id, v_tenant, 'pendente');
  END IF;

  PERFORM public._pa_recomputar_precos_modelo_core(v_produto.id, true);  -- [fechamento 11.4] receber OC MOVE o preco fechado de proposito (fato fisico): _permitir_fechado=true

  -- status do cabecalho derivado (recebido <=> todos os itens recebidos) + data_entrega = max; outros itens intocados.
  PERFORM public._ocpa_aplicar_derivados(_oc_id);

  RETURN jsonb_build_object('cad_id', v_cad_id, 'item_id', _item_id, 'total_real', v_grand_total);
END $function$;

CREATE OR REPLACE FUNCTION public._receber_item_oc_importado_core(_oc_id uuid, _item_id uuid, _dados jsonb, _itens jsonb, _etapas jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_item record;
  v_produto record;
  v_cad_id uuid;
  v_grade_final jsonb;
  rec record; tam_rec record;
  v_var_grade jsonb; v_planejadas jsonb; v_reais jsonb;
  v_tot_plan int; v_tot_real int; v_grand_total int := 0;
  v_pedida numeric; v_recebida numeric; v_defeito numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant' USING ERRCODE = '42501';
  END IF;

  -- 1) salva as pendencias (estado completo da OC + etapas) ANTES de receber — atomico; "CRITICAL" da inv.1 garantido pela txn.
  PERFORM public._salvar_oc_importado_itens_core(_oc_id, _dados, _itens, _etapas, _rev_base);

  -- 2) recebe o item
  SELECT * INTO v_item FROM public.ocs_importado_itens WHERE id = _item_id AND oc_id = _oc_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado: item' USING ERRCODE = 'P0002'; END IF;
  IF v_item.produto_importado_id IS NULL THEN
    RAISE EXCEPTION 'Crie o card no Planejamento antes de receber.' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_produto FROM public.produtos_importados WHERE id = v_item.produto_importado_id AND tenant_id = v_tenant;
  IF NOT FOUND OR v_produto.modelo_id IS NULL THEN
    RAISE EXCEPTION 'Crie o card no Planejamento antes de receber.' USING ERRCODE = 'P0001';
  END IF;

  v_grade_final := coalesce(v_item.grade_detalhe, '{}'::jsonb);

  -- [#16] os campos de recebimento JA foram gravados pelo Salvar acima (itens). As chaves item_* do _dados, quando presentes,
  -- valem por cima (compatibilidade); AUSENTES = mantem o que o Salvar gravou (antes zeravam).
  UPDATE public.ocs_importado_itens SET
    data_entrega = CASE WHEN _dados ? 'item_data_entrega' THEN nullif(_dados->>'item_data_entrega','')::date ELSE data_entrega END,
    nota_fiscal = CASE WHEN _dados ? 'item_nota_fiscal' THEN nullif(_dados->>'item_nota_fiscal','') ELSE nota_fiscal END,
    responsavel_recebimento_id = CASE WHEN _dados ? 'item_responsavel_recebimento_id' THEN nullif(_dados->>'item_responsavel_recebimento_id','')::uuid ELSE responsavel_recebimento_id END,
    devolucao = CASE WHEN _dados ? 'item_devolucao' THEN nullif(_dados->>'item_devolucao','') ELSE devolucao END,
    revisao = CASE WHEN _dados ? 'item_revisao' THEN nullif(_dados->>'item_revisao','') ELSE revisao END,
    status = 'recebido',
    updated_at = now()
  WHERE id = _item_id;

  -- upsert cad BARE (1 por modelo)
  SELECT id INTO v_cad_id FROM public.cad WHERE modelo_id = v_produto.modelo_id AND tenant_id = v_tenant;
  IF v_cad_id IS NULL THEN
    INSERT INTO public.cad (tenant_id, modelo_id) VALUES (v_tenant, v_produto.modelo_id) RETURNING id INTO v_cad_id;
  END IF;

  -- cad_grades por variante: planejada = pedida; real = max(0, recebida-defeito)
  FOR rec IN SELECT ordem FROM public.produto_importado_variantes WHERE produto_importado_id = v_produto.id ORDER BY ordem LOOP
    v_var_grade := coalesce(v_grade_final -> rec.ordem::text, '{}'::jsonb);
    v_planejadas := '{}'::jsonb; v_reais := '{}'::jsonb; v_tot_plan := 0; v_tot_real := 0;
    FOR tam_rec IN SELECT key, value FROM jsonb_each(v_var_grade) LOOP
      v_pedida := coalesce(nullif(tam_rec.value->>'pedida','')::numeric, 0);
      v_recebida := coalesce(nullif(tam_rec.value->>'recebida','')::numeric, 0);
      v_defeito := coalesce(nullif(tam_rec.value->>'defeito','')::numeric, 0);
      v_planejadas := v_planejadas || jsonb_build_object(tam_rec.key, v_pedida::int);
      v_reais := v_reais || jsonb_build_object(tam_rec.key, greatest(0, v_recebida - v_defeito)::int);
      v_tot_plan := v_tot_plan + v_pedida::int;
      v_tot_real := v_tot_real + greatest(0, v_recebida - v_defeito)::int;
    END LOOP;
    INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
    VALUES (v_cad_id, rec.ordem, v_planejadas, v_reais, v_tot_plan, v_tot_real)
    ON CONFLICT (cad_id, variante_numero) DO UPDATE SET
      grades_planejadas = excluded.grades_planejadas, grades_reais = excluded.grades_reais,
      grade_total_planejada = excluded.grade_total_planejada, grade_total_real = excluded.grade_total_real;
    v_grand_total := v_grand_total + v_tot_real;
  END LOOP;

  -- cad_etiquetas com os helpers da R1 (insumo por tamanho); idempotente
  DELETE FROM public.cad_etiquetas WHERE cad_id = v_cad_id;
  INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar)
  SELECT v_cad_id, me.etiqueta_id, me.cor_id, me.consumo,
         round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2),
         round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2)
  FROM public.modelo_etiquetas me WHERE me.modelo_id = v_produto.modelo_id;

  -- CQ pendente so se nao existir
  IF NOT EXISTS (SELECT 1 FROM public.controle_qualidade WHERE cad_id = v_cad_id) THEN
    INSERT INTO public.controle_qualidade (cad_id, tenant_id, status) VALUES (v_cad_id, v_tenant, 'pendente');
  END IF;

  PERFORM public._imp_recomputar_precos_modelo_core(v_produto.id, true);  -- [fechamento 11.4] receber OC MOVE o preco fechado de proposito (fato fisico): _permitir_fechado=true

  -- cambio/landed por item (chegou custo real) + status do cabecalho derivado + data_entrega = max; outros itens intocados.
  PERFORM public._imp_recalcular_landed_real_oc(_oc_id);
  PERFORM public._oci_aplicar_derivados(_oc_id);

  RETURN jsonb_build_object('cad_id', v_cad_id, 'item_id', _item_id, 'total_real', v_grand_total);
END $function$;

DO $pos$
DECLARE
  r record;
  i int := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', '7a44c25fd9c0dbc24f47ba6ac19b4647'),
      ('public._enviar_modelo_para_cad_core(uuid,text,text)', '8127c96945953e4147af4687c051ddc6'),
      ('public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)', '632059dd1005b5932e4490fb5ed11574'),
      ('public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)', '61928b34ac82136a45eb04928cb309ed'),
      ('public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)', 'c7cc50cf15d81ef673b2422d4b0698dd')
    ) AS t(sig, antes)
  LOOP
    i := i + 1;
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'lossg430_down_pos: % nao voltou ao texto de antes (%)', r.sig, r.antes USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)) IS DISTINCT FROM current_setting('app.lossg430_antes_' || i, true) THEN
      RAISE EXCEPTION 'lossg430_down_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
