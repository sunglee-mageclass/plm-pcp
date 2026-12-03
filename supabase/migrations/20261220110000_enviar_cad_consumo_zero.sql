-- Consumo CAD zerado - Etapa 2a: o CAD NASCE com consumo/perda/custo ZERADOS ao Enviar a Explosao (para a copia do BOM).
-- Spec: docs/superpowers/specs/2026-12-03-consumo-cad-zerado-design.md (Etapa 2a). Inverso: supabase/rollback/20261220110000_enviar_cad_consumo_zero_down.sql
--
-- O que muda (UMA troca, so no INSERT de cad_tecidos do caminho "CAD novo"):
--   consumo_cad      COALESCE(rt.consumo, 0)         -> 0
--   loss_percent_cad COALESCE(rt.loss_percent, 0)    -> 0
--   custo_cad        COALESCE(rt.custo_previsto, 0)  -> 0
-- NADA mais muda: o loop de aviamentos (consumo e quantidades) segue igual; cad_tecido_variantes ja nascia com metragem 0; o caminho
-- "CAD ja existia" nao reinsere cad_tecidos (intocado); o bloco F6 (requisitos configuraveis) segue no corpo.
-- A etapa 1 (20261220100000) limpou o que ja estava gravado; esta evita que a copia automatica volte a gravar.
--
-- GUARDA md5: base = _enviar_modelo_para_cad_core vivo (ANTES 0b14d30b2c8f385ce4955de2fa369f2b); aceita tambem o DEPOIS (504267af311faa968294963834d49ac9) para reaplicar sem erro.
-- Pos-condicao: o texto vivo tem de ser exatamente o DEPOIS. So catalogo (CREATE OR REPLACE): sem DDL de tabela, sem dado alterado.
BEGIN;

DO $guard$
BEGIN
  IF md5(pg_get_functiondef('public._enviar_modelo_para_cad_core(uuid,text,text)'::regprocedure))
     NOT IN ('0b14d30b2c8f385ce4955de2fa369f2b', '504267af311faa968294963834d49ac9') THEN
    RAISE EXCEPTION 'enviar_cad_zero_guard: _enviar_modelo_para_cad_core nao esta no estado esperado (md5 vivo diferente do ANTES)';
  END IF;
END
$guard$;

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
  v_grade_total := 0;
  FOR rg IN
    SELECT variante_numero, grades, grade_total
    FROM public.modelo_grades WHERE modelo_id = _modelo_id
  LOOP
    INSERT INTO public.cad_grades
      (cad_id, variante_numero, grades_planejadas, grades_reais,
       grade_total_planejada, grade_total_real)
    VALUES
      (v_cad_id, rg.variante_numero,
       COALESCE(rg.grades, '{}'::jsonb), COALESCE(rg.grades, '{}'::jsonb),
       COALESCE(rg.grade_total, 0), COALESCE(rg.grade_total, 0));
    v_grade_total := v_grade_total + COALESCE(rg.grade_total, 0);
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

DO $pos$
BEGIN
  IF md5(pg_get_functiondef('public._enviar_modelo_para_cad_core(uuid,text,text)'::regprocedure)) <> '504267af311faa968294963834d49ac9' THEN
    RAISE EXCEPTION 'enviar_cad_zero_pos: texto da funcao diferente do esperado';
  END IF;
END
$pos$;

COMMIT;
