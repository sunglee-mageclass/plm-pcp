-- EXPLOSAO: o card CHEGA vazio e os gravadores de fora da Explosao deixam de criar/apagar conferencia (pedido do dono 18/dez/2026, Deploy A3, decisoes E1-E4, P1 = A; spec 12.3 R3/R4/R5 e 12.6).
-- TUDO ATRAS DA CHAVE public._explosao_semente_vazia() (420000; nasce false e so a 450000 a liga, DEPOIS do site): com ela DESLIGADA as 5 funcoes se comportam como hoje (resultado igual linha a linha, provado em teste).
-- Nenhum dado muda, nenhuma tabela nem funcao nova: so 5 CREATE OR REPLACE (as fotos ficam em variaveis; nada novo para dropar). NULL = "ninguem conferiu"; 0 = "conferi e nao vai".
-- O QUE FAZ com a chave LIGADA:
--   1) _salvar_cad_completo_core (Salvar do Sheet): fotografa a conferencia por PAR antes do DELETE e a devolve no INSERT, ignorando o que a tela manda em "a separar"/"a enviar"/por tamanho. Aviamento por GRUPO
--      (aviamento x variante): a soma vai na 1a linha do grupo, as demais 0; grupo todo NULL = NULL; par novo = NULL. Insumo por (insumo, cor): lista {q, t} ordenada por consumo, "a enviar" (vazio por ultimo), id,
--      devolvida na ordem as linhas novas (consumo, posicao no payload); linha a mais = NULL. NAO existe "ordem de linha" estavel (todo gravador apaga e regrava na mesma txn; created_at e igual): o par e a unidade.
--      As planejadas (quantidade_enviar do aviamento, quantidade_planejada do insumo) continuam vindo do payload. Conferencia que sumiu (o par saiu do BOM) ou diminuiu vai ao diff da Auditoria do CAD
--      ("<rotulo> - a separar/a enviar": {de, para}; vazio = null), por SOMA do par (robusto ao DELETE + INSERT).
--   2) _enviar_modelo_para_cad_core: CAD NOVO nasce com "a separar" NULL (a planejada = ROUND(consumo x grade total, 4) como hoje). CAD que ja existe, card ainda NAO enviado (enviado_cad false) e CAD NAO cortado:
--      as 2 colunas (e "por tamanho") sao esvaziadas e o que tinha numero (inclusive 0) vai para a Auditoria ("Explosao", autor = quem enviou). Card que voltou ao Desenvolvimento e e reenviado chega vazio de novo.
--      Envio repetido (enviado_cad ja true) e CAD cortado: nada muda. Roda depois das 2 advisory e do UPDATE do cad e antes de modelos (ordem unica de travas do card).
--   3) _receber_oc_p_acabado_core, _receber_item_oc_p_acabado_core, _receber_item_oc_importado_core: fotografa por par antes do DELETE de cad_etiquetas; o INSERT devolve o "a enviar" (e "por tamanho") do par, na
--      ordem do BOM (consumo, numero, id); insumo novo = NULL; a planejada e recalculada como sempre. Par que saiu do BOM com numero = Auditoria ("Explosao"). (_receber_oc_p_acabado_core e codigo MORTO:
--      a 1a linha do corpo e `raise 'versao_antiga'` desde a R13; recebe o mesmo texto so para nao ficar para tras se alguem a reativar.)
-- TRAVA: so catalogo (CREATE OR REPLACE FUNCTION); nenhuma tabela e travada. Qualquer hora; idempotente (aceita o ANTES ou o DEPOIS de cada funcao). Exige a 420000 (os 3 helpers com o texto dela).
-- GUARDA lossg430_fn (P0001, nada muda): funcao com texto inesperado (outra frente mexeu), helper da 420000 ausente/diferente (aplique a 420000 antes) ou chave JA ligada com alguma funcao ainda no ANTES (a 450000 so entra depois).
-- DEPLOY: banco ANTES do site. Ordem da frente: 400000 -> 410000 -> 420000 -> 430000 -> 440000 -> SITE -> 450000.
-- VOLTA: supabase/rollback/20261231430000_explosao_gravadores_down.sql (devolve o texto de ANTES das 5 funcoes; RECUSA se a chave estiver ligada). LIFO: 450000_down -> SITE -> 440000_down -> este -> 420000_down (o 420000_down recusa
--   enquanto esta migration citar os helpers dele) -> inversos antigos que pinam estas funcoes (20261231176000_down, 20261221150000_down: recusam com esta viva). Nao ha _down_drop (nada foi criado).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)
--     ANTES  7a44c25fd9c0dbc24f47ba6ac19b4647
--     DEPOIS e62dbcf7518df520db2aa6622d966c6d
--   public._enviar_modelo_para_cad_core(uuid,text,text)
--     ANTES  8127c96945953e4147af4687c051ddc6
--     DEPOIS 104866f446b359076106a92c9235e08d
--   public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)
--     ANTES  632059dd1005b5932e4490fb5ed11574
--     DEPOIS 0bfa6c0f8a34e67ef822457c8f73a18d
--   public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)
--     ANTES  61928b34ac82136a45eb04928cb309ed
--     DEPOIS 472b5828cb59bc46aeb5e26dd22ff045
--   public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)
--     ANTES  c7cc50cf15d81ef673b2422d4b0698dd
--     DEPOIS 98bcfbdef473b1b6de1fa476719f4889
-- Helpers da 420000 que esta migration CITA (a guarda exige EXATAMENTE este texto; nenhum e criado nem mudado aqui):
--   public._explosao_semente_vazia()
--     420000 c8ef4d938824285d432d758bc9187618
--   public._explosao_exige_conferencia(uuid)
--     420000 70222ae64c9b27e090ddc01c9c5116ef
--   public._explosao_foto(uuid)
--     420000 52f69902910b991d225a346997f8cfb1
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  i int := 0;
  v text;
  chave boolean;
  algum_antes boolean := false;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', '7a44c25fd9c0dbc24f47ba6ac19b4647', 'e62dbcf7518df520db2aa6622d966c6d'),
      ('public._enviar_modelo_para_cad_core(uuid,text,text)', '8127c96945953e4147af4687c051ddc6', '104866f446b359076106a92c9235e08d'),
      ('public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)', '632059dd1005b5932e4490fb5ed11574', '0bfa6c0f8a34e67ef822457c8f73a18d'),
      ('public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)', '61928b34ac82136a45eb04928cb309ed', '472b5828cb59bc46aeb5e26dd22ff045'),
      ('public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)', 'c7cc50cf15d81ef673b2422d4b0698dd', '98bcfbdef473b1b6de1fa476719f4889')
    ) AS t(sig, antes, depois)
  LOOP
    i := i + 1;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'lossg430_fn: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    IF v = r.antes THEN algum_antes := true; END IF;
    PERFORM set_config('app.lossg430_antes_' || i, (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)), true);
  END LOOP;
  -- a chave so liga DEPOIS desta migration (e do site): com ela ligada e alguma funcao ainda no ANTES, o card ja chegaria vazio e este gravador ainda apagaria a conferencia.
  -- Vem ANTES da conferencia dos helpers: a 450000 troca o texto da chave, e a mensagem certa e a desta guarda (nao a de "texto diferente").
  IF to_regprocedure('public._explosao_semente_vazia()') IS NOT NULL THEN
    EXECUTE 'SELECT public._explosao_semente_vazia()' INTO chave;
    IF chave IS TRUE AND algum_antes THEN
      RAISE EXCEPTION 'lossg430_fn: a chave _explosao_semente_vazia() ja esta LIGADA (a 450000 entrou antes desta) - desfaca a 450000 antes; nada mudou' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- a 420000 tem de estar: os 3 helpers existem com EXATAMENTE o texto dela (a chave, o portao e a foto)
  FOR r IN SELECT * FROM (VALUES
      ('public._explosao_semente_vazia()', 'c8ef4d938824285d432d758bc9187618'),
      ('public._explosao_exige_conferencia(uuid)', '70222ae64c9b27e090ddc01c9c5116ef'),
      ('public._explosao_foto(uuid)', '52f69902910b991d225a346997f8cfb1')
    ) AS t(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'lossg430_fn: % % (md5 %) - aplique a 420000 antes (ou desfaca o que mexeu por cima dela)', r.sig, CASE WHEN v IS NULL THEN 'nao existe' ELSE 'com texto diferente do da 420000' END, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- as 5 funcoes (troca exata sobre o texto vivo)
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
  v_cf_avi jsonb;                       -- foto do aviamento por grupo: {"<aviamento>|<variante>": soma ou null}
  v_cf_etq jsonb;                       -- foto do insumo por par: {"<insumo>|<cor>": [{"q": a enviar, "t": por tamanho}, ...]}
  v_cf_vistas jsonb := '{}'::jsonb;     -- quantas linhas de cada par o laco ja gravou
  v_cf_k text; v_cf_n integer; v_cf_item jsonb; v_cf_diff jsonb;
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

  -- [430000] fotografa a conferencia (por par) ANTES do delete-and-reinsert: o INSERT abaixo a devolve e o que sumiu vai para a Auditoria. Sem a foto nao ha como preservar: se falhar, o Salvar falha (nada grava).
  IF v_vazia THEN
    SELECT coalesce(jsonb_object_agg(cf_g.cf_k, cf_g.cf_v), '{}'::jsonb) INTO v_cf_avi FROM (
      SELECT coalesce(ca.aviamento_id::text, '') || '|' || coalesce(ca.variante_aviamento_id::text, '') AS cf_k,
             CASE WHEN count(ca.quantidade_separar) = 0 THEN NULL ELSE sum(ca.quantidade_separar) END AS cf_v
        FROM public.cad_aviamentos ca WHERE ca.cad_id = v_cad_id GROUP BY 1) cf_g;
    SELECT coalesce(jsonb_object_agg(cf_g.cf_k, cf_g.cf_l), '{}'::jsonb) INTO v_cf_etq FROM (
      SELECT coalesce(ce.etiqueta_id::text, '') || '|' || coalesce(ce.cor_id::text, '') AS cf_k,
             jsonb_agg(jsonb_build_object('q', ce.quantidade_enviar, 't', coalesce(ce.enviar_por_tamanho, '{}'::jsonb))
                       ORDER BY coalesce(ce.consumo, 0), ce.quantidade_enviar NULLS LAST, ce.id) AS cf_l
        FROM public.cad_etiquetas ce WHERE ce.cad_id = v_cad_id GROUP BY 1) cf_g;
  END IF;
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
      IF v_vazia THEN
        v_cf_k := coalesce(((a->>'aviamento_id')::uuid)::text, '') || '|' || coalesce((NULLIF(a->>'variante_aviamento_id','')::uuid)::text, '');
      END IF;
      INSERT INTO public.cad_aviamentos (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar, variante_aviamento_id)
      VALUES (v_cad_id, (a->>'aviamento_id')::uuid, (a->>'numero')::int, COALESCE((a->>'consumo')::numeric, 0),
              COALESCE((a->>'quantidade_enviar')::numeric, 0),
              -- "a separar": chave ligada = o que a Explosao conferiu (a tela do Sheet nao manda a conferencia); grupo vazio ou par novo = NULL; a 1a linha do grupo leva a soma e as demais 0
              CASE WHEN NOT v_vazia THEN COALESCE((a->>'quantidade_separar')::numeric, 0)
                   WHEN NOT (v_cf_avi ? v_cf_k) OR (v_cf_avi ->> v_cf_k) IS NULL THEN NULL
                   WHEN NOT (v_cf_vistas ? v_cf_k) THEN (v_cf_avi ->> v_cf_k)::numeric
                   ELSE 0 END,
              NULLIF(a->>'variante_aviamento_id','')::uuid);
      IF v_vazia THEN
        v_cf_vistas := v_cf_vistas || jsonb_build_object(v_cf_k, true);
      END IF;
    END LOOP;
  END IF;

  IF jsonb_typeof(_etiquetas) = 'array' THEN
    v_cf_vistas := '{}'::jsonb;
    -- chave ligada: as linhas de um par repetido entram ordenadas por consumo e pela posicao no payload e recebem os valores da foto NA ORDEM (desligada: ordem do payload, como antes)
    FOR e IN SELECT cf_x.value FROM jsonb_array_elements(COALESCE(_etiquetas, '[]'::jsonb)) WITH ORDINALITY AS cf_x(value, ord)
              ORDER BY CASE WHEN v_vazia THEN COALESCE((cf_x.value->>'consumo')::numeric, 0) END, cf_x.ord LOOP
      v_cf_item := NULL;
      IF v_vazia THEN
        v_cf_k := coalesce(((e->>'etiqueta_id')::uuid)::text, '') || '|' || coalesce((NULLIF(e->>'cor_id','')::uuid)::text, '');
        v_cf_n := COALESCE((v_cf_vistas ->> v_cf_k)::integer, 0);
        v_cf_vistas := v_cf_vistas || jsonb_build_object(v_cf_k, v_cf_n + 1);
        v_cf_item := v_cf_etq -> v_cf_k -> v_cf_n;  -- NULL = par novo (ou a lista do par acabou): fica vazio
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
      -- [430000] conferencia que existia e NAO voltou (o par saiu do BOM) ou voltou menor: 1 linha por par (de = o que estava conferido, para = o que ficou; vazio = null)
      SELECT coalesce(jsonb_object_agg(cf_d.cf_rot, jsonb_build_object('de', cf_d.cf_de, 'para', cf_d.cf_para)), '{}'::jsonb) INTO v_cf_diff FROM (
        SELECT coalesce(cf_a.codigo_nome, 'Aviamento') || ' · '
                 || coalesce(nullif(concat_ws(' - ', nullif(btrim(cf_va.nome_variante), ''), cf_c.nome, cf_ap.nome), ''), 'Sem variante')
                 || ' — a separar' AS cf_rot, cf_ant.cf_v AS cf_de, cf_dep.cf_v AS cf_para
            FROM (SELECT cf_j.key AS cf_k, (cf_j.value #>> '{}')::numeric AS cf_v FROM jsonb_each(v_cf_avi) cf_j) cf_ant
            LEFT JOIN (SELECT coalesce(ca.aviamento_id::text, '') || '|' || coalesce(ca.variante_aviamento_id::text, '') AS cf_k,
                              CASE WHEN count(ca.quantidade_separar) = 0 THEN NULL ELSE sum(ca.quantidade_separar) END AS cf_v
                         FROM public.cad_aviamentos ca WHERE ca.cad_id = v_cad_id GROUP BY 1) cf_dep ON cf_dep.cf_k = cf_ant.cf_k
            LEFT JOIN public.aviamentos cf_a ON cf_a.id = NULLIF(split_part(cf_ant.cf_k, '|', 1), '')::uuid
            LEFT JOIN public.variantes_aviamento cf_va ON cf_va.id = NULLIF(split_part(cf_ant.cf_k, '|', 2), '')::uuid
            LEFT JOIN public.cores cf_c ON cf_c.id = cf_va.cor_id
            LEFT JOIN public.cores_apelido cf_ap ON cf_ap.id = cf_va.cor_apelido_id
           WHERE cf_ant.cf_v IS NOT NULL AND cf_ant.cf_v IS DISTINCT FROM cf_dep.cf_v
        UNION ALL
        SELECT coalesce(cf_e.nome, 'Insumo') || coalesce(' · ' || cf_c2.nome, '') || ' — a enviar' AS cf_rot, cf_ant.cf_v AS cf_de, cf_dep.cf_v AS cf_para
            FROM (SELECT cf_j.key AS cf_k, (SELECT sum((cf_q.value ->> 'q')::numeric) FROM jsonb_array_elements(cf_j.value) cf_q) AS cf_v FROM jsonb_each(v_cf_etq) cf_j) cf_ant
            LEFT JOIN (SELECT coalesce(ce.etiqueta_id::text, '') || '|' || coalesce(ce.cor_id::text, '') AS cf_k, sum(ce.quantidade_enviar) AS cf_v
                         FROM public.cad_etiquetas ce WHERE ce.cad_id = v_cad_id GROUP BY 1) cf_dep ON cf_dep.cf_k = cf_ant.cf_k
            LEFT JOIN public.etiquetas cf_e ON cf_e.id = NULLIF(split_part(cf_ant.cf_k, '|', 1), '')::uuid
            LEFT JOIN public.cores cf_c2 ON cf_c2.id = NULLIF(split_part(cf_ant.cf_k, '|', 2), '')::uuid
           WHERE cf_ant.cf_v IS NOT NULL AND cf_ant.cf_v IS DISTINCT FROM cf_dep.cf_v
      ) cf_d;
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
  -- [430000] chave _explosao_semente_vazia() (so a 450000 a liga, DEPOIS do site): LIGADA, este gravador NAO cria nem apaga conferencia ("a separar/a enviar"): devolve a que a Explosao conferiu, por par; par novo fica vazio (NULL). DESLIGADA: tudo como antes.
  v_vazia boolean := public._explosao_semente_vazia();
  v_cf_antes jsonb; v_cf_depois jsonb; v_cf_diff jsonb;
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
    -- [430000] chave ligada: o card que CHEGA a Explosao (enviado_cad false -> true) com o CAD ainda nao enviado ao corte chega com "a separar/a enviar" VAZIO (R3; card que voltou ao Desenvolvimento e
    -- foi reenviado tambem, R4/P1 = A). O que tinha numero (inclusive 0) vai para a Auditoria (autor = quem enviou). As planejadas e o resto do CAD ficam. Envio repetido (enviado_cad ja true) e CAD cortado: nada muda.
    IF v_vazia
       AND NOT coalesce((SELECT m.enviado_cad FROM public.modelos m WHERE m.id = _modelo_id), false)
       AND NOT coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = v_cad_id), false) THEN
      BEGIN
        v_cf_antes := public._explosao_foto(v_cad_id);  -- se falhar, o envio segue sem o evento da Auditoria
      EXCEPTION WHEN OTHERS THEN
        v_cf_antes := NULL;
      END;
      UPDATE public.cad_aviamentos SET quantidade_separar = NULL WHERE cad_id = v_cad_id AND quantidade_separar IS NOT NULL;
      UPDATE public.cad_etiquetas SET quantidade_enviar = NULL, enviar_por_tamanho = '{}'::jsonb
       WHERE cad_id = v_cad_id AND (quantidade_enviar IS NOT NULL OR enviar_por_tamanho <> '{}'::jsonb);
      BEGIN
        IF v_cf_antes IS NOT NULL THEN
          v_cf_depois := public._explosao_foto(v_cad_id);
          SELECT jsonb_object_agg(ks.k, jsonb_build_object('de', v_cf_antes -> ks.k, 'para', v_cf_depois -> ks.k))
            INTO v_cf_diff
            FROM (SELECT k FROM jsonb_object_keys(coalesce(v_cf_antes, '{}'::jsonb) || coalesce(v_cf_depois, '{}'::jsonb)) k) ks
           WHERE coalesce(v_cf_antes -> ks.k, 'null'::jsonb) IS DISTINCT FROM coalesce(v_cf_depois -> ks.k, 'null'::jsonb);
          PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Explosão', 'cad', v_cf_diff);
        END IF;
      EXCEPTION WHEN OTHERS THEN
        NULL;  -- a auditoria NUNCA derruba o envio
      END;
    END IF;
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
       CASE WHEN v_vazia THEN NULL ELSE ROUND(COALESCE(ra.consumo, 0) * v_grade_total, 4) END,  -- [430000] chave ligada: ninguem conferiu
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
  -- [430000] chave _explosao_semente_vazia() (so a 450000 a liga, DEPOIS do site): LIGADA, este gravador NAO cria nem apaga conferencia ("a separar/a enviar"): devolve a que a Explosao conferiu, por par; par novo fica vazio (NULL). DESLIGADA: tudo como antes.
  v_vazia boolean := public._explosao_semente_vazia();
  v_cf_etq jsonb;       -- foto do insumo por par (insumo, cor): [{"q": a enviar, "t": por tamanho}, ...] ordenada por consumo, "a enviar", id
  v_cf_diff jsonb;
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
  IF NOT v_vazia THEN
  delete from public.cad_etiquetas where cad_id = v_cad_id;
  insert into public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar)
  -- [urg R1] insumo vinculado a UM tamanho: consumo x pecas recebidas DAQUELE tamanho (grade real do cad, regravada acima)
  select v_cad_id, me.etiqueta_id, me.cor_id, me.consumo,
         round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2),
         round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2)
  from public.modelo_etiquetas me
  where me.modelo_id = v_produto.modelo_id;
  ELSE
    -- [430000] chave ligada: fotografa a conferencia ("a enviar") por par ANTES do DELETE; o INSERT a devolve. Sem a foto nao ha como preservar: se falhar, o recebimento falha (nada grava).
    SELECT coalesce(jsonb_object_agg(cf_g.cf_k, cf_g.cf_l), '{}'::jsonb) INTO v_cf_etq FROM (
        SELECT coalesce(ce.etiqueta_id::text, '') || '|' || coalesce(ce.cor_id::text, '') AS cf_k,
               jsonb_agg(jsonb_build_object('q', ce.quantidade_enviar, 't', coalesce(ce.enviar_por_tamanho, '{}'::jsonb))
                         ORDER BY coalesce(ce.consumo, 0), ce.quantidade_enviar NULLS LAST, ce.id) AS cf_l
          FROM public.cad_etiquetas ce WHERE ce.cad_id = v_cad_id GROUP BY 1) cf_g;
    DELETE FROM public.cad_etiquetas WHERE cad_id = v_cad_id;
    INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho)
    SELECT v_cad_id, me.etiqueta_id, me.cor_id, me.consumo,
           round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2),
           -- "a enviar" e "por tamanho": a conferencia do par (na ordem do BOM); insumo novo = NULL / vazio; a planejada ao lado e recalculada como sempre
           ((v_cf_etq -> (coalesce(me.etiqueta_id::text, '') || '|' || coalesce(me.cor_id::text, '')) -> ((row_number() OVER cf_w) - 1)::integer) ->> 'q')::numeric,
           COALESCE((v_cf_etq -> (coalesce(me.etiqueta_id::text, '') || '|' || coalesce(me.cor_id::text, '')) -> ((row_number() OVER cf_w) - 1)::integer) -> 't', '{}'::jsonb)
    FROM public.modelo_etiquetas me WHERE me.modelo_id = v_produto.modelo_id
    WINDOW cf_w AS (PARTITION BY me.etiqueta_id, me.cor_id ORDER BY coalesce(me.consumo, 0), me.numero NULLS LAST, me.id);
    -- conferencia que existia e NAO voltou (o insumo saiu do BOM) ou voltou menor: 1 linha por par na Auditoria (de = o que estava conferido, para = o que ficou; vazio = null)
    BEGIN
      SELECT coalesce(jsonb_object_agg(cf_d.cf_rot, jsonb_build_object('de', cf_d.cf_de, 'para', cf_d.cf_para)), '{}'::jsonb) INTO v_cf_diff FROM (
        SELECT coalesce(cf_e.nome, 'Insumo') || coalesce(' · ' || cf_c2.nome, '') || ' — a enviar' AS cf_rot, cf_ant.cf_v AS cf_de, cf_dep.cf_v AS cf_para
            FROM (SELECT cf_j.key AS cf_k, (SELECT sum((cf_q.value ->> 'q')::numeric) FROM jsonb_array_elements(cf_j.value) cf_q) AS cf_v FROM jsonb_each(v_cf_etq) cf_j) cf_ant
            LEFT JOIN (SELECT coalesce(ce.etiqueta_id::text, '') || '|' || coalesce(ce.cor_id::text, '') AS cf_k, sum(ce.quantidade_enviar) AS cf_v
                         FROM public.cad_etiquetas ce WHERE ce.cad_id = v_cad_id GROUP BY 1) cf_dep ON cf_dep.cf_k = cf_ant.cf_k
            LEFT JOIN public.etiquetas cf_e ON cf_e.id = NULLIF(split_part(cf_ant.cf_k, '|', 1), '')::uuid
            LEFT JOIN public.cores cf_c2 ON cf_c2.id = NULLIF(split_part(cf_ant.cf_k, '|', 2), '')::uuid
           WHERE cf_ant.cf_v IS NOT NULL AND cf_ant.cf_v IS DISTINCT FROM cf_dep.cf_v
      ) cf_d;
      PERFORM public._audit_evento_secao(v_produto.modelo_id, v_tenant, 'Explosão', 'cad', v_cf_diff);
    EXCEPTION WHEN OTHERS THEN
      NULL;  -- a auditoria NUNCA derruba o recebimento
    END;
  END IF;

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
  -- [430000] chave _explosao_semente_vazia() (so a 450000 a liga, DEPOIS do site): LIGADA, este gravador NAO cria nem apaga conferencia ("a separar/a enviar"): devolve a que a Explosao conferiu, por par; par novo fica vazio (NULL). DESLIGADA: tudo como antes.
  v_vazia boolean := public._explosao_semente_vazia();
  v_cf_etq jsonb;       -- foto do insumo por par (insumo, cor): [{"q": a enviar, "t": por tamanho}, ...] ordenada por consumo, "a enviar", id
  v_cf_diff jsonb;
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
  IF NOT v_vazia THEN
  DELETE FROM public.cad_etiquetas WHERE cad_id = v_cad_id;
  INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar)
  SELECT v_cad_id, me.etiqueta_id, me.cor_id, me.consumo,
         round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2),
         round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2)
  FROM public.modelo_etiquetas me WHERE me.modelo_id = v_produto.modelo_id;
  ELSE
    -- [430000] chave ligada: fotografa a conferencia ("a enviar") por par ANTES do DELETE; o INSERT a devolve. Sem a foto nao ha como preservar: se falhar, o recebimento falha (nada grava).
    SELECT coalesce(jsonb_object_agg(cf_g.cf_k, cf_g.cf_l), '{}'::jsonb) INTO v_cf_etq FROM (
        SELECT coalesce(ce.etiqueta_id::text, '') || '|' || coalesce(ce.cor_id::text, '') AS cf_k,
               jsonb_agg(jsonb_build_object('q', ce.quantidade_enviar, 't', coalesce(ce.enviar_por_tamanho, '{}'::jsonb))
                         ORDER BY coalesce(ce.consumo, 0), ce.quantidade_enviar NULLS LAST, ce.id) AS cf_l
          FROM public.cad_etiquetas ce WHERE ce.cad_id = v_cad_id GROUP BY 1) cf_g;
    DELETE FROM public.cad_etiquetas WHERE cad_id = v_cad_id;
    INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho)
    SELECT v_cad_id, me.etiqueta_id, me.cor_id, me.consumo,
           round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2),
           -- "a enviar" e "por tamanho": a conferencia do par (na ordem do BOM); insumo novo = NULL / vazio; a planejada ao lado e recalculada como sempre
           ((v_cf_etq -> (coalesce(me.etiqueta_id::text, '') || '|' || coalesce(me.cor_id::text, '')) -> ((row_number() OVER cf_w) - 1)::integer) ->> 'q')::numeric,
           COALESCE((v_cf_etq -> (coalesce(me.etiqueta_id::text, '') || '|' || coalesce(me.cor_id::text, '')) -> ((row_number() OVER cf_w) - 1)::integer) -> 't', '{}'::jsonb)
    FROM public.modelo_etiquetas me WHERE me.modelo_id = v_produto.modelo_id
    WINDOW cf_w AS (PARTITION BY me.etiqueta_id, me.cor_id ORDER BY coalesce(me.consumo, 0), me.numero NULLS LAST, me.id);
    -- conferencia que existia e NAO voltou (o insumo saiu do BOM) ou voltou menor: 1 linha por par na Auditoria (de = o que estava conferido, para = o que ficou; vazio = null)
    BEGIN
      SELECT coalesce(jsonb_object_agg(cf_d.cf_rot, jsonb_build_object('de', cf_d.cf_de, 'para', cf_d.cf_para)), '{}'::jsonb) INTO v_cf_diff FROM (
        SELECT coalesce(cf_e.nome, 'Insumo') || coalesce(' · ' || cf_c2.nome, '') || ' — a enviar' AS cf_rot, cf_ant.cf_v AS cf_de, cf_dep.cf_v AS cf_para
            FROM (SELECT cf_j.key AS cf_k, (SELECT sum((cf_q.value ->> 'q')::numeric) FROM jsonb_array_elements(cf_j.value) cf_q) AS cf_v FROM jsonb_each(v_cf_etq) cf_j) cf_ant
            LEFT JOIN (SELECT coalesce(ce.etiqueta_id::text, '') || '|' || coalesce(ce.cor_id::text, '') AS cf_k, sum(ce.quantidade_enviar) AS cf_v
                         FROM public.cad_etiquetas ce WHERE ce.cad_id = v_cad_id GROUP BY 1) cf_dep ON cf_dep.cf_k = cf_ant.cf_k
            LEFT JOIN public.etiquetas cf_e ON cf_e.id = NULLIF(split_part(cf_ant.cf_k, '|', 1), '')::uuid
            LEFT JOIN public.cores cf_c2 ON cf_c2.id = NULLIF(split_part(cf_ant.cf_k, '|', 2), '')::uuid
           WHERE cf_ant.cf_v IS NOT NULL AND cf_ant.cf_v IS DISTINCT FROM cf_dep.cf_v
      ) cf_d;
      PERFORM public._audit_evento_secao(v_produto.modelo_id, v_tenant, 'Explosão', 'cad', v_cf_diff);
    EXCEPTION WHEN OTHERS THEN
      NULL;  -- a auditoria NUNCA derruba o recebimento
    END;
  END IF;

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
  -- [430000] chave _explosao_semente_vazia() (so a 450000 a liga, DEPOIS do site): LIGADA, este gravador NAO cria nem apaga conferencia ("a separar/a enviar"): devolve a que a Explosao conferiu, por par; par novo fica vazio (NULL). DESLIGADA: tudo como antes.
  v_vazia boolean := public._explosao_semente_vazia();
  v_cf_etq jsonb;       -- foto do insumo por par (insumo, cor): [{"q": a enviar, "t": por tamanho}, ...] ordenada por consumo, "a enviar", id
  v_cf_diff jsonb;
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
  IF NOT v_vazia THEN
  DELETE FROM public.cad_etiquetas WHERE cad_id = v_cad_id;
  INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar)
  SELECT v_cad_id, me.etiqueta_id, me.cor_id, me.consumo,
         round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2),
         round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2)
  FROM public.modelo_etiquetas me WHERE me.modelo_id = v_produto.modelo_id;
  ELSE
    -- [430000] chave ligada: fotografa a conferencia ("a enviar") por par ANTES do DELETE; o INSERT a devolve. Sem a foto nao ha como preservar: se falhar, o recebimento falha (nada grava).
    SELECT coalesce(jsonb_object_agg(cf_g.cf_k, cf_g.cf_l), '{}'::jsonb) INTO v_cf_etq FROM (
        SELECT coalesce(ce.etiqueta_id::text, '') || '|' || coalesce(ce.cor_id::text, '') AS cf_k,
               jsonb_agg(jsonb_build_object('q', ce.quantidade_enviar, 't', coalesce(ce.enviar_por_tamanho, '{}'::jsonb))
                         ORDER BY coalesce(ce.consumo, 0), ce.quantidade_enviar NULLS LAST, ce.id) AS cf_l
          FROM public.cad_etiquetas ce WHERE ce.cad_id = v_cad_id GROUP BY 1) cf_g;
    DELETE FROM public.cad_etiquetas WHERE cad_id = v_cad_id;
    INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho)
    SELECT v_cad_id, me.etiqueta_id, me.cor_id, me.consumo,
           round(coalesce(me.consumo,0) * public._insumo_pecas(public._insumo_tamanho_de(me.etiqueta_id), public._grade_mapa_cad(v_cad_id, true), v_grand_total), 2),
           -- "a enviar" e "por tamanho": a conferencia do par (na ordem do BOM); insumo novo = NULL / vazio; a planejada ao lado e recalculada como sempre
           ((v_cf_etq -> (coalesce(me.etiqueta_id::text, '') || '|' || coalesce(me.cor_id::text, '')) -> ((row_number() OVER cf_w) - 1)::integer) ->> 'q')::numeric,
           COALESCE((v_cf_etq -> (coalesce(me.etiqueta_id::text, '') || '|' || coalesce(me.cor_id::text, '')) -> ((row_number() OVER cf_w) - 1)::integer) -> 't', '{}'::jsonb)
    FROM public.modelo_etiquetas me WHERE me.modelo_id = v_produto.modelo_id
    WINDOW cf_w AS (PARTITION BY me.etiqueta_id, me.cor_id ORDER BY coalesce(me.consumo, 0), me.numero NULLS LAST, me.id);
    -- conferencia que existia e NAO voltou (o insumo saiu do BOM) ou voltou menor: 1 linha por par na Auditoria (de = o que estava conferido, para = o que ficou; vazio = null)
    BEGIN
      SELECT coalesce(jsonb_object_agg(cf_d.cf_rot, jsonb_build_object('de', cf_d.cf_de, 'para', cf_d.cf_para)), '{}'::jsonb) INTO v_cf_diff FROM (
        SELECT coalesce(cf_e.nome, 'Insumo') || coalesce(' · ' || cf_c2.nome, '') || ' — a enviar' AS cf_rot, cf_ant.cf_v AS cf_de, cf_dep.cf_v AS cf_para
            FROM (SELECT cf_j.key AS cf_k, (SELECT sum((cf_q.value ->> 'q')::numeric) FROM jsonb_array_elements(cf_j.value) cf_q) AS cf_v FROM jsonb_each(v_cf_etq) cf_j) cf_ant
            LEFT JOIN (SELECT coalesce(ce.etiqueta_id::text, '') || '|' || coalesce(ce.cor_id::text, '') AS cf_k, sum(ce.quantidade_enviar) AS cf_v
                         FROM public.cad_etiquetas ce WHERE ce.cad_id = v_cad_id GROUP BY 1) cf_dep ON cf_dep.cf_k = cf_ant.cf_k
            LEFT JOIN public.etiquetas cf_e ON cf_e.id = NULLIF(split_part(cf_ant.cf_k, '|', 1), '')::uuid
            LEFT JOIN public.cores cf_c2 ON cf_c2.id = NULLIF(split_part(cf_ant.cf_k, '|', 2), '')::uuid
           WHERE cf_ant.cf_v IS NOT NULL AND cf_ant.cf_v IS DISTINCT FROM cf_dep.cf_v
      ) cf_d;
      PERFORM public._audit_evento_secao(v_produto.modelo_id, v_tenant, 'Explosão', 'cad', v_cf_diff);
    EXCEPTION WHEN OTHERS THEN
      NULL;  -- a auditoria NUNCA derruba o recebimento
    END;
  END IF;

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
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', 'e62dbcf7518df520db2aa6622d966c6d'),
      ('public._enviar_modelo_para_cad_core(uuid,text,text)', '104866f446b359076106a92c9235e08d'),
      ('public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)', '0bfa6c0f8a34e67ef822457c8f73a18d'),
      ('public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)', '472b5828cb59bc46aeb5e26dd22ff045'),
      ('public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)', '98bcfbdef473b1b6de1fa476719f4889')
    ) AS t(sig, depois)
  LOOP
    i := i + 1;
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'lossg430_pos: % nao ficou no texto esperado (%)', r.sig, r.depois USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)) IS DISTINCT FROM current_setting('app.lossg430_antes_' || i, true) THEN
      RAISE EXCEPTION 'lossg430_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._explosao_semente_vazia()', 'c8ef4d938824285d432d758bc9187618'),
      ('public._explosao_exige_conferencia(uuid)', '70222ae64c9b27e090ddc01c9c5116ef'),
      ('public._explosao_foto(uuid)', '52f69902910b991d225a346997f8cfb1')
    ) AS t(sig, depois)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'lossg430_pos: helper % mudou (esta migration so os cita)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_salvar_cad_completo_core', '_enviar_modelo_para_cad_core', '_receber_oc_p_acabado_core', '_receber_item_oc_p_acabado_core', '_receber_item_oc_importado_core')) <> 5 THEN
    RAISE EXCEPTION 'lossg430_pos: sobrecarga inesperada de uma das 5 funcoes' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
