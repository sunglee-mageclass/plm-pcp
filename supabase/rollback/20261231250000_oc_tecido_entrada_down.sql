-- Inverso NEUTRO de supabase/migrations/20261231250000_oc_tecido_entrada.sql (OC Tecido > campo Entrada).
-- GERADO por .superpowers/sdd/2026-12-16-oc-tecido-entrada/mig/gen_entrada.py (nunca editar a mao).
-- O que faz: devolve o texto EXATO de ANTES de public._salvar_oc_tecido_core (md5 c2235ef685c27dfa21aea5dd0de8684a = o que a guarda da 20261107100000_cq_tecido_no_salvar_oc_down exige) e APAGA a RPC de leitura
-- public.opcoes_entrada_oc_tecido(). As 6 colunas, o indice, a FK, a CHECK e os DADOS ja gravados FICAM (neutro: nenhuma Entrada se perde; o Salvar volta a ignorar as chaves da Entrada, que passam
-- a ser mantidas como estao). Para apagar as colunas: supabase/rollback/20261231250000_oc_tecido_entrada_down_drop.sql (destrutivo, opcional, DEPOIS deste).
-- Guarda: so roda com o core no DEPOIS da ida ou no proprio ANTES (idempotente: 2a vez = no-op) e com a RPC ausente ou no texto da ida; recusa se outra frente mexeu (P0001 entrada_down).
-- ORDEM (LIFO): SITE -> 20261231260000_exportar_tecido_entrada_down (se aplicada) -> ESTE -> (opcional) _down_drop; tudo ANTES de 20261107100000_cq_tecido_no_salvar_oc_down e de
-- 20261103120000_mod_kanban_colecao_down_drop (a RPC apagada aqui e o que o trava).
-- Trava: SO catalogo (CREATE OR REPLACE + DROP FUNCTION); nenhuma trava de tabela, nada em auth/storage/realtime. Qualquer hora. Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)')));
  IF v IS NULL OR v NOT IN ('c2235ef685c27dfa21aea5dd0de8684a', 'f16794002460b3229e41bbb47c9e765a') THEN
    RAISE EXCEPTION 'entrada_down: public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb) com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.opcoes_entrada_oc_tecido()') IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure('public.opcoes_entrada_oc_tecido()'))) IS DISTINCT FROM 'b3636c3f6a6c4e365f5d5ecf015e430e' THEN
    RAISE EXCEPTION 'entrada_down: public.opcoes_entrada_oc_tecido() com texto inesperado - outra frente mexeu; desfaca-a antes' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._salvar_oc_tecido_core(_oc_id uuid, _oc jsonb, _itens jsonb, _rev_base integer DEFAULT NULL::integer, _cq_rolos jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_oc_id uuid := _oc_id;
  v_status text := COALESCE(_oc->>'status', 'encomendado');
  v_recebido boolean := (_oc->>'status' = 'recebido');
  v_keep uuid[];
  v_num text;
  r jsonb;
BEGIN
  -- trava otimista (spec 2026-08-03)
  if _rev_base is not null then
    declare v_rev int;
    begin
      select rev into v_rev from public.ocs_tecido
        where id = _oc_id and (tenant_id = public.get_user_tenant_id() or public.is_super_admin())
        for update;
      if v_rev is distinct from _rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa'
          using errcode = 'P0409';
      end if;
    end;
  end if;

  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    JOIN public.artigos a ON a.id = (e->>'artigo_id')::uuid
    WHERE e->>'artigo_id' IS NOT NULL AND a.tenant_id IS DISTINCT FROM v_tenant
  ) THEN
    RAISE EXCEPTION 'Tecido de outra loja não pode ser adicionado à OC.';
  END IF;

  IF v_oc_id IS NULL THEN
    v_num := _oc->>'numero_pedido';
    IF v_num IS NOT NULL AND v_num <> '' THEN
      WHILE EXISTS (SELECT 1 FROM public.ocs_tecido WHERE tenant_id = v_tenant AND numero_pedido = v_num) LOOP
        v_num := regexp_replace(v_num, '\d+$', lpad(((regexp_replace(v_num,'^.*\D',''))::bigint + 1)::text, 5, '0'));
      END LOOP;
    END IF;

    INSERT INTO public.ocs_tecido
      (tenant_id, numero_pedido, responsavel_id, responsavel_nome, empresa_id, representante_id,
       data_pedido, data_prevista_entrega, data_entrega, prazo_pagamento, quantidade_prazos,
       observacoes_entrega, observacoes_defeitos, anexo_pedido_url, modelo_sugerido_url, nf_url,
       parcelas_recebimento, valor_previsto_total, valor_real_total, status, data_nota_entrada)
    VALUES
      (v_tenant, v_num, (_oc->>'responsavel_id')::uuid, _oc->>'responsavel_nome',
       (_oc->>'empresa_id')::uuid, (_oc->>'representante_id')::uuid,
       (_oc->>'data_pedido')::date, (_oc->>'data_prevista_entrega')::date, (_oc->>'data_entrega')::date,
       _oc->>'prazo_pagamento', COALESCE((_oc->>'quantidade_prazos')::int, 1),
       _oc->>'observacoes_entrega', _oc->>'observacoes_defeitos', _oc->>'anexo_pedido_url',
       _oc->>'modelo_sugerido_url', _oc->>'nf_url', COALESCE(_oc->'parcelas_recebimento', '[]'::jsonb),
       COALESCE((_oc->>'valor_previsto_total')::numeric, 0), COALESCE((_oc->>'valor_real_total')::numeric, 0),
       'encomendado', NULLIF(_oc->>'data_nota_entrada', '')::date)
    RETURNING id INTO v_oc_id;

    INSERT INTO public.ocs_tecido_itens
      (oc_tecido_id, artigo_id, artigo_numero, variante_tecido_id, quantidade_pedida,
       quantidade_recebida, rendimento, cancelado, rolos_planejados, preco,
       cq_ok, cq_alerta_status, cq_observacao)
    SELECT v_oc_id, (e->>'artigo_id')::uuid, (e->>'artigo_numero')::int, (e->>'variante_tecido_id')::uuid,
           (e->>'quantidade_pedida')::numeric, (e->>'quantidade_recebida')::numeric,
           (e->>'rendimento')::numeric, COALESCE((e->>'cancelado')::boolean, false), e->'rolos_planejados',
           NULLIF(e->>'preco','')::numeric,
           -- [cq no salvar] chave ausente = default da coluna (item novo)
           COALESCE((e->>'cq_ok')::boolean, false),
           (CASE WHEN e ? 'cq_alerta' AND COALESCE((e->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status,
           NULLIF(e->>'cq_observacao','')
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    WHERE e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL;

    IF v_recebido THEN
      UPDATE public.ocs_tecido SET status = 'recebido' WHERE id = v_oc_id;
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.ocs_tecido
                   WHERE id = v_oc_id AND (tenant_id = v_tenant OR public.is_super_admin())) THEN
      RAISE EXCEPTION 'OC não encontrada ou sem permissão';
    END IF;
    -- [seg s6] (Reforco de seguranca S6, P-236 = D7 A) o Salvar NUNCA faz uma OC recebida voltar: so o "Desmarcar recebimento"
    -- (desmarcar_recebimento_oc*) desfaz o recebimento. Trava a linha (2 abas: B recebeu enquanto A editava -> A e recusado).
    IF (SELECT o.status FROM public.ocs_tecido o WHERE o.id = v_oc_id FOR UPDATE) = 'recebido'
       AND v_status IS DISTINCT FROM 'recebido' THEN
      RAISE EXCEPTION 'oc_recebida_so_desmarcar: OC recebida so volta a encomendada pelo Desmarcar recebimento' USING ERRCODE = 'P0001';
    END IF;

    v_keep := ARRAY(SELECT (e->>'id')::uuid FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
                    WHERE e->>'id' IS NOT NULL AND e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL);
    DELETE FROM public.ocs_tecido_itens WHERE oc_tecido_id = v_oc_id AND NOT (id = ANY(v_keep));

    FOR r IN SELECT e FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
             WHERE e->>'id' IS NOT NULL AND e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL
    LOOP
      UPDATE public.ocs_tecido_itens SET
        artigo_id = (r->>'artigo_id')::uuid,
        artigo_numero = (r->>'artigo_numero')::int,
        variante_tecido_id = (r->>'variante_tecido_id')::uuid,
        quantidade_pedida = (r->>'quantidade_pedida')::numeric,
        quantidade_recebida = (r->>'quantidade_recebida')::numeric,
        rendimento = (r->>'rendimento')::numeric,
        cancelado = COALESCE((r->>'cancelado')::boolean, false),
        rolos_planejados = r->'rolos_planejados',
        preco = NULLIF(r->>'preco','')::numeric,
        -- [cq no salvar] chave presente = grava; chave ausente = mantem (preserva a resolucao feita nos Alertas)
        cq_ok = CASE WHEN r ? 'cq_ok' THEN COALESCE((r->>'cq_ok')::boolean, cq_ok) ELSE cq_ok END,
        cq_alerta_status = CASE WHEN r ? 'cq_alerta'
          THEN (CASE WHEN COALESCE((r->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status
          ELSE cq_alerta_status END,
        cq_observacao = CASE WHEN r ? 'cq_observacao' THEN NULLIF(r->>'cq_observacao','') ELSE cq_observacao END
      WHERE id = (r->>'id')::uuid AND oc_tecido_id = v_oc_id;
    END LOOP;

    INSERT INTO public.ocs_tecido_itens
      (oc_tecido_id, artigo_id, artigo_numero, variante_tecido_id, quantidade_pedida,
       quantidade_recebida, rendimento, cancelado, rolos_planejados, preco,
       cq_ok, cq_alerta_status, cq_observacao)
    SELECT v_oc_id, (e->>'artigo_id')::uuid, (e->>'artigo_numero')::int, (e->>'variante_tecido_id')::uuid,
           (e->>'quantidade_pedida')::numeric, (e->>'quantidade_recebida')::numeric,
           (e->>'rendimento')::numeric, COALESCE((e->>'cancelado')::boolean, false), e->'rolos_planejados',
           NULLIF(e->>'preco','')::numeric,
           -- [cq no salvar] chave ausente = default da coluna (item novo)
           COALESCE((e->>'cq_ok')::boolean, false),
           (CASE WHEN e ? 'cq_alerta' AND COALESCE((e->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status,
           NULLIF(e->>'cq_observacao','')
    FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
    WHERE e->>'id' IS NULL AND e->>'variante_tecido_id' IS NOT NULL AND e->>'artigo_id' IS NOT NULL;

    UPDATE public.ocs_tecido SET
      numero_pedido = _oc->>'numero_pedido',
      responsavel_id = (_oc->>'responsavel_id')::uuid,
      responsavel_nome = _oc->>'responsavel_nome',
      empresa_id = (_oc->>'empresa_id')::uuid,
      representante_id = (_oc->>'representante_id')::uuid,
      data_pedido = (_oc->>'data_pedido')::date,
      data_prevista_entrega = (_oc->>'data_prevista_entrega')::date,
      data_entrega = (_oc->>'data_entrega')::date,
      prazo_pagamento = _oc->>'prazo_pagamento',
      quantidade_prazos = COALESCE((_oc->>'quantidade_prazos')::int, 1),
      observacoes_entrega = _oc->>'observacoes_entrega',
      observacoes_defeitos = _oc->>'observacoes_defeitos',
      anexo_pedido_url = _oc->>'anexo_pedido_url',
      modelo_sugerido_url = _oc->>'modelo_sugerido_url',
      nf_url = _oc->>'nf_url',
      parcelas_recebimento = COALESCE(_oc->'parcelas_recebimento', '[]'::jsonb),
      valor_previsto_total = COALESCE((_oc->>'valor_previsto_total')::numeric, 0),
      valor_real_total = COALESCE((_oc->>'valor_real_total')::numeric, 0),
      data_nota_entrada = CASE WHEN _oc ? 'data_nota_entrada' THEN NULLIF(_oc->>'data_nota_entrada', '')::date ELSE data_nota_entrada END,  -- chave ausente (front antigo) = mantém
      status = v_status
    WHERE id = v_oc_id;
  END IF;

  -- A OC dita o preço, mas o cadastro reflete o preço da OC MAIS RECENTE por variante (por
  -- data_pedido, depois created_at). Editar uma OC antiga NÃO muda o cadastro se há OC mais recente.
  UPDATE public.variantes_tecido vt SET preco = latest.preco
  FROM (
    SELECT DISTINCT ON (oti.variante_tecido_id) oti.variante_tecido_id, oti.preco
    FROM public.ocs_tecido_itens oti
    JOIN public.ocs_tecido oc ON oc.id = oti.oc_tecido_id
    WHERE oc.tenant_id = v_tenant
      AND oti.preco IS NOT NULL
      AND COALESCE(oti.cancelado, false) = false
      AND oti.variante_tecido_id IN (
        SELECT (e->>'variante_tecido_id')::uuid FROM jsonb_array_elements(COALESCE(_itens, '[]'::jsonb)) e
        WHERE e->>'variante_tecido_id' IS NOT NULL
      )
    ORDER BY oti.variante_tecido_id, oc.data_pedido DESC NULLS LAST, oc.created_at DESC
  ) latest
  WHERE vt.id = latest.variante_tecido_id AND vt.tenant_id = v_tenant AND vt.preco IS DISTINCT FROM latest.preco;

  -- [cq no salvar] CQ dos itens de ROLO existentes desta OC (modo rolo): chave presente = grava, ausente = mantem.
  -- Restrito a item de um rolo cuja origem e item DESTA OC e da mesma loja; id de outra OC/loja nao casa (silencioso). Nao mexe em parcelas.
  IF _cq_rolos IS NOT NULL AND jsonb_typeof(_cq_rolos) = 'array' THEN
    FOR r IN SELECT e FROM jsonb_array_elements(_cq_rolos) e WHERE e->>'item_id' IS NOT NULL LOOP
      UPDATE public.ocs_tecido_itens oti SET
        cq_ok = CASE WHEN r ? 'cq_ok' THEN COALESCE((r->>'cq_ok')::boolean, oti.cq_ok) ELSE oti.cq_ok END,
        cq_alerta_status = CASE WHEN r ? 'cq_alerta'
          THEN (CASE WHEN COALESCE((r->>'cq_alerta')::boolean, false) THEN 'alertado' ELSE 'sem_alerta' END)::public.cq_alerta_status
          ELSE oti.cq_alerta_status END,
        cq_observacao = CASE WHEN r ? 'cq_observacao' THEN NULLIF(r->>'cq_observacao','') ELSE oti.cq_observacao END
      WHERE oti.id = (r->>'item_id')::uuid
        AND EXISTS (
          SELECT 1 FROM public.ocs_tecido rolo
          JOIN public.ocs_tecido_itens orig ON orig.id = rolo.rolo_origem_item_id
          WHERE rolo.id = oti.oc_tecido_id
            AND rolo.is_rolo = true
            AND rolo.tenant_id = v_tenant
            AND orig.oc_tecido_id = v_oc_id
        );
    END LOOP;
  END IF;

  IF v_recebido THEN
    PERFORM public._recalcular_parcelas_core(v_oc_id, 'tecido');
  END IF;

  RETURN v_oc_id;
END;
$function$;

DROP FUNCTION IF EXISTS public.opcoes_entrada_oc_tecido();

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)'))) IS DISTINCT FROM 'c2235ef685c27dfa21aea5dd0de8684a' THEN
    RAISE EXCEPTION 'entrada_down: pos-condicao falhou em public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb) (esperado c2235ef685c27dfa21aea5dd0de8684a)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)') AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}'
                    AND p.prosecdef AND p.provolatile = 'v' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'uuid'::regtype) THEN
    RAISE EXCEPTION 'entrada_down: ACL/atributos de public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb) mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.opcoes_entrada_oc_tecido()') IS NOT NULL THEN
    RAISE EXCEPTION 'entrada_down: pos-condicao falhou (opcoes_entrada_oc_tecido ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
