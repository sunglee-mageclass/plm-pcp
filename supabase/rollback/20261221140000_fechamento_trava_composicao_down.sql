-- Volta da Task 11.2 (fechamento — trava estrutural, CATALOGO). LIFO: roda DEPOIS do _down da 141000 (11.3: gatilhos) e ANTES do
-- _down da Task 11.1/3 (120000) e do _down da 130000 (o _down da 120000 devolve fn_seg_fechamento_direto/_custo_enfileirar a um estado
-- anterior a esta migration e pressupoe que ela ja foi desfeita).
-- Devolve as 3 funcoes redefinidas aos corpos de ANTES da 140000 (md5 8e102958 fn_seg_fechamento_direto, efb3c684 _custo_enfileirar,
-- be2e6be4 _plan_tecido_fazer_pedido_core) e NEUTRALIZA as 2 funcoes de gatilho novas (corpo = RETURN coalesce(NEW, OLD)). NAO dropa:
-- as funcoes ainda podem estar penduradas em gatilhos (141000) e DROP FUNCTION recusaria — o DROP e o do _down_drop da 11.3, que
-- dropa os gatilhos primeiro. So catalogo, sem trava (CREATE OR REPLACE). Idempotente.
-- Guarda de entrada: cada uma das 3 funcoes tem de estar no md5 de DEPOIS da 140000 (ou ja no de ANTES = rodada repetida); outro md5 =
-- alguem mexeu depois (desfaca a migration posterior antes — LIFO).

BEGIN;

DO $guard$
DECLARE
  depois jsonb := jsonb_build_object(
    'public.fn_seg_fechamento_direto()', 'b57226b3dea6a5d223b9a21e6dac0842',
    'public._custo_enfileirar(uuid[],boolean)', '0b8b1fca429532f80c9177aecd679bf3',
    'public._plan_tecido_fazer_pedido_core(uuid,uuid,jsonb,uuid[])', '273ac83855fb291247738e4db20e1bfe'
  );
  antes jsonb := jsonb_build_object(
    'public.fn_seg_fechamento_direto()', '8e102958ebfb5969585b94e044c04d8b',
    'public._custo_enfileirar(uuid[],boolean)', 'efb3c684022b4c59a5585d25f58c9f2d',
    'public._plan_tecido_fazer_pedido_core(uuid,uuid,jsonb,uuid[])', 'be2e6be41a6e1cdf064d4b99d5e1531a'
  );
  k text;
  got text;
BEGIN
  FOR k IN SELECT jsonb_object_keys(depois) LOOP
    got := md5(pg_get_functiondef(k::regprocedure));
    IF got <> (depois->>k) AND got <> (antes->>k) THEN
      RAISE EXCEPTION '_down 11.2: md5 do vivo divergente para % (vivo %, esperado %) - desfaca a migration posterior antes (LIFO)', k, got, depois->>k USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END $guard$;

-- Neutraliza as 2 funcoes de gatilho novas (se existirem; ficam inertes e penduradas em gatilho, se a 141000 estiver).
CREATE OR REPLACE FUNCTION public.fn_custo_fechado_composicao()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN coalesce(NEW, OLD);  -- neutralizada pela volta da Task 11.2: gatilho inerte, sem DROP (o DROP e do _down_drop da 11.3).
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_custo_fechado_composicao_tecido()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN coalesce(NEW, OLD);  -- neutralizada pela volta da Task 11.2: gatilho inerte, sem DROP (o DROP e do _down_drop da 11.3).
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_custo_fechado_composicao() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_custo_fechado_composicao_tecido() FROM PUBLIC, anon, authenticated;

-- Devolve as 3 funcoes aos corpos de ANTES da 140000 (dumps vivos, base Tasks 1-8 + 11.1).
CREATE OR REPLACE FUNCTION public.fn_seg_fechamento_direto()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;  -- postgres / service_role / supabase_admin: migration, RPC DEFINER, CASCADE de FK, manutencao
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.custo_fechado_em IS NOT NULL OR NEW.custo_fechado_por_nome IS NOT NULL
       OR NEW.preco_varejo_fechado_em IS NOT NULL OR NEW.preco_varejo_fechado_por_nome IS NOT NULL
       OR NEW.preco_atacado_fechado_em IS NOT NULL OR NEW.preco_atacado_fechado_por_nome IS NOT NULL THEN
      RAISE EXCEPTION 'fechamento_so_por_rpc' USING ERRCODE = '42501';
    END IF;
  ELSE -- UPDATE
    IF NEW.custo_fechado_em IS DISTINCT FROM OLD.custo_fechado_em
       OR NEW.custo_fechado_por_nome IS DISTINCT FROM OLD.custo_fechado_por_nome
       OR NEW.preco_varejo_fechado_em IS DISTINCT FROM OLD.preco_varejo_fechado_em
       OR NEW.preco_varejo_fechado_por_nome IS DISTINCT FROM OLD.preco_varejo_fechado_por_nome
       OR NEW.preco_atacado_fechado_em IS DISTINCT FROM OLD.preco_atacado_fechado_em
       OR NEW.preco_atacado_fechado_por_nome IS DISTINCT FROM OLD.preco_atacado_fechado_por_nome THEN
      RAISE EXCEPTION 'fechamento_so_por_rpc' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public._custo_enfileirar(_ids uuid[], _respeitar_congelado boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- [custo-servidor C1] poe na fila os modelos INTERNOS de _ids (JOIN em modelos: id que nao existe mais - exclusao em cascata -
-- nunca viola a FK). Com a GUC app.custo_sistema='on' (o proprio aplicador escrevendo) nao faz nada. _respeitar_congelado
-- (gatilhos de PRECO, R-CD1/P-169 A): pula o card ja enviado ao corte. Linha que SOBROU de transacao anterior (recalculo que
-- falhou, R1) e REARMADA (criado_at = clock_timestamp(), tentativas = 0 -> o gatilho adiado dispara de novo): M2 - o criterio e
-- "a linha nao foi escrita por ESTA transacao" (xmin), nao o horario de inicio (now() de uma transacao que comecou antes da
-- falha seria menor que o criado_at dela); L2 - linha com tentativas > 0 (falhou antes) tambem e rearmada: uma edicao de
-- verdade zera o contador. Linha ja escrita por esta transacao e sem falha: nada (sem disparo repetido).
-- F3: linha escrita dentro de SAVEPOINT/bloco EXCEPTION carrega o xid da SUBtransacao (xmin <> xid da transacao), entao os
-- enfileiramentos seguintes da MESMA transacao a rearmam - UMA vez cada (o rearme e feito pela transacao principal, dai em
-- diante o xmin ja e o dela): limitado, sem laco; custa so um disparo a mais do processador, que sai logo.
BEGIN
  IF _ids IS NULL OR cardinality(_ids) = 0 THEN
    RETURN;
  END IF;
  IF coalesce(current_setting('app.custo_sistema', true), '') = 'on' THEN
    RETURN;
  END IF;
  INSERT INTO public.custo_recalculo_fila AS f (modelo_id, tenant_id)
  SELECT m.id, m.tenant_id
    FROM public.modelos m
   WHERE m.id = ANY (_ids)
     AND m.origem = 'interno'
     AND m.tenant_id IS NOT NULL
     AND (NOT coalesce(_respeitar_congelado, false)
          OR (NOT EXISTS (SELECT 1 FROM public.cad c WHERE c.modelo_id = m.id AND c.enviado_corte)
              AND m.custo_fechado_em IS NULL))  -- [fechamento Task 3] custo fechado congela contra preco de catalogo
   ORDER BY m.id
  ON CONFLICT (modelo_id) DO UPDATE SET criado_at = clock_timestamp(), tentativas = 0
   WHERE f.tentativas > 0 OR f.xmin <> pg_current_xact_id()::xid;
END;
$function$;

CREATE OR REPLACE FUNCTION public._plan_tecido_fazer_pedido_core(_tenant uuid, _colecao_id uuid, _pedidos jsonb, _slot_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_forn jsonb; v_itens jsonb; v_valor numeric; v_oc jsonb; v_ocid uuid; v_num text;
  v_criadas int := 0; v_ocs uuid[] := '{}';
  v_a1 text; v_sig_emp text; v_sig_tec text; v_prefix text; v_seq int;
  v_modelo_alvo uuid;
begin
  if (select tenant_id from colecoes where id = _colecao_id) is distinct from _tenant then
    raise exception 'Coleção de outra loja.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(_tenant::text || ':num_oc_plan'));

  for v_forn in select * from jsonb_array_elements(coalesce(_pedidos, '[]'::jsonb)) loop
    if nullif(v_forn->>'empresa_id','') is null then continue; end if;

    -- artigo_id DERIVADO do artigo REAL da variante (do MESMO tenant) — não confia no payload;
    -- rendimento idem. artigo_numero = 1/2 por artigo REAL distinto. (cliente já limitou a ≤2 tecidos)
    with items_raw as (
      select it,
             coalesce(
               (select v.artigo_id from variantes_tecido v where v.id = nullif(it->>'variante_tecido_id','')::uuid and v.tenant_id = _tenant),
               nullif(it->>'artigo_id','')::uuid
             ) as aid
      from jsonb_array_elements(v_forn->'itens') it
      where coalesce((it->>'quantidade_pedida')::numeric,0) > 0
    ),
    arts_num as (
      select aid, row_number() over (order by aid) as num
      from (select distinct aid from items_raw where aid is not null) s
    )
    select jsonb_agg(jsonb_build_object(
             'id', null, 'artigo_id', ir.aid, 'artigo_numero', an.num,
             'variante_tecido_id', ir.it->>'variante_tecido_id',
             'quantidade_pedida', coalesce((ir.it->>'quantidade_pedida')::numeric, 0),
             'quantidade_recebida', null,
             'rendimento', coalesce((select a.rendimento from artigos a where a.id = ir.aid), nullif(ir.it->>'rendimento','')::numeric),
             'cancelado', false,
             'preco', nullif(ir.it->>'preco','')::numeric))
      into v_itens
      from items_raw ir
      join arts_num an on an.aid = ir.aid
      where ir.aid is not null;

    if v_itens is null or jsonb_array_length(v_itens) = 0 then continue; end if;

    select coalesce(sum((it->>'quantidade_pedida')::numeric * coalesce((it->>'preco')::numeric,0)),0)
      into v_valor from jsonb_array_elements(v_itens) it;

    select it->>'artigo_id' into v_a1
      from jsonb_array_elements(v_itens) it order by (it->>'artigo_numero')::int limit 1;
    select upper(left(regexp_replace(coalesce(nome_fantasia,''), '[^A-Za-z0-9]', '', 'g'), 3))
      into v_sig_emp from empresas where id = (v_forn->>'empresa_id')::uuid;
    select upper(left(regexp_replace(coalesce(nome,''), '[^A-Za-z0-9]', '', 'g'), 3))
      into v_sig_tec from artigos where id = v_a1::uuid;
    v_prefix := 'T-' || coalesce(nullif(v_sig_emp,''),'FOR') || coalesce(nullif(v_sig_tec,''),'MAT') || '-';
    select coalesce(max(nullif(regexp_replace(numero_pedido, '^.*\D', '', ''), '')::int), 0) + 1
      into v_seq from ocs_tecido
      where tenant_id = _tenant and numero_pedido like v_prefix || '%' and numero_pedido ~ (v_prefix || '\d+$');
    v_num := v_prefix || lpad(v_seq::text, 5, '0');
    while exists (select 1 from ocs_tecido where tenant_id = _tenant and numero_pedido = v_num) loop
      v_seq := v_seq + 1; v_num := v_prefix || lpad(v_seq::text, 5, '0');
    end loop;

    v_oc := jsonb_build_object(
      'numero_pedido', v_num,
      'empresa_id', v_forn->>'empresa_id',
      'representante_id', nullif(v_forn->>'representante_id',''),
      'data_pedido', coalesce(nullif(v_forn->>'data_pedido','')::date, current_date),
      'data_prevista_entrega', nullif(v_forn->>'data_prevista_entrega',''),
      'prazo_pagamento', v_forn->>'prazo_pagamento',
      'quantidade_prazos', coalesce((v_forn->>'quantidade_prazos')::int, 1),
      'observacoes_entrega', nullif(v_forn->>'observacoes_entrega',''),
      'responsavel_nome', nullif(v_forn->>'responsavel_nome',''),
      'responsavel_id', nullif(v_forn->>'responsavel_id',''),
      'parcelas_recebimento', coalesce(v_forn->'parcelas_recebimento', '[]'::jsonb),
      'valor_previsto_total', v_valor, 'valor_real_total', 0, 'status', 'encomendado');

    v_ocid := public._salvar_oc_tecido_core(null, v_oc, v_itens);
    insert into plan_tecido_ocs(colecao_id, oc_tecido_id) values (_colecao_id, v_ocid);

    -- [G5] carrinho: com pedido POR SELEÇÃO, vincula cada slot selecionado a esta OC quando ela
    -- cobre o ARTIGO efetivo do material do slot (artigo REAL da variante, fallback no artigo do
    -- material — mesma regra da necessidade). Join pela árvore do plano garante tenant/coleção.
    -- Sem _slot_ids (NULL) = comportamento de hoje: nenhum vínculo por slot.
    -- (INSERT dispara trg_colab_bump → plan_rev++ → o carrinho acende via realtime.)
    if _slot_ids is not null then
      insert into plan_tecido_slot_oc (tenant_id, colecao_id, slot_id, oc_tecido_id)
      select _tenant, _colecao_id, sl.id, v_ocid
      from plan_tecido_slots sl
      join plan_tecido_linhas l on l.id = sl.linha_ref_id
      join plan_tecido_subcolecoes s on s.id = l.sub_id
      join plan_tecido p on p.id = s.plan_id and p.colecao_id = _colecao_id and p.tenant_id = _tenant
      where sl.id = any(_slot_ids)
        and exists (
          select 1 from plan_tecido_materiais mt
          left join plan_tecido_variantes vv on vv.material_id = mt.id
          left join variantes_tecido vt on vt.id = vv.variante_tecido_id
          where mt.slot_id = sl.id
            and coalesce(vt.artigo_id, mt.artigo_id) in
                (select (it->>'artigo_id')::uuid from jsonb_array_elements(v_itens) it)
        )
      on conflict (slot_id, oc_tecido_id) do nothing;
    end if;

    -- F1 D (dono 06/nov): a OC criada NASCE VINCULADA (modelo_tecido_oc_links) a TODOS os modelos que usam o
    -- tecido dela - pelo tecido, nao pelo hint do carrinho. Cobre os 2 caminhos: pedido por SELECAO (so os
    -- slots de _slot_ids) e pedido da COLECAO INTEIRA (_slot_ids NULL: o hint nao e gravado, entao os slots do
    -- tecido sao DERIVADOS aqui, pela mesma regra do bloco acima: artigo efetivo do material do slot).
    -- DECISOES:
    --  * ADITIVO, nao substitui: _plan_tecido_vincular_oc_nova_core so ACRESCENTA a OC nova ao que o modelo ja
    --    tem (necessidade que sobra, por variante). Vinculos de OCs anteriores ficam intactos (reescrever o
    --    conjunto todo reordenaria/soltaria OCs antigas conforme a ordem de ocs_disponiveis_variante).
    --  * Idempotente: UNIQUE (modelo, tipo, numero, ordem, item) + ON CONFLICT DO NOTHING.
    --  * Modelo LANCADO com o bloqueio da Config da Loja ligado e PULADO em silencio (o pedido nao aborta).
    --    Modelo REPROVADO tambem e pulado (sai da demanda/comprometido). enviado_cad (Explosao/corte)
    --    TAMBEM e pulado (F1 D fix 1, dono: modelo em producao tem custo e reserva definidos).
    --  * So modelos cujo BOM tem alguma cor que a OC nova cobre.
    --  * Alocacao usa ocs_disponiveis_variante (le get_user_tenant_id()): roda sob o JWT do usuario, como o
    --    wrapper plan_tecido_fazer_pedido; sem JWT a alocacao volta vazia e nada e vinculado (nada e apagado).
    for v_modelo_alvo in
      select m.id
      from modelos m
      where m.tenant_id = _tenant
        and m.id in (
          select sl.modelo_id
          from plan_tecido_slots sl
          join plan_tecido_linhas l on l.id = sl.linha_ref_id
          join plan_tecido_subcolecoes s on s.id = l.sub_id
          join plan_tecido p on p.id = s.plan_id and p.colecao_id = _colecao_id and p.tenant_id = _tenant
          where sl.modelo_id is not null
            and (_slot_ids is null or sl.id = any(_slot_ids))
            and exists (
              select 1 from plan_tecido_materiais mt
              left join plan_tecido_variantes vv on vv.material_id = mt.id
              left join variantes_tecido vt on vt.id = vv.variante_tecido_id
              where mt.slot_id = sl.id
                and coalesce(vt.artigo_id, mt.artigo_id) in
                    (select (it->>'artigo_id')::uuid from jsonb_array_elements(v_itens) it)
            )
        )
        and lower(coalesce(m.status_desenvolvimento, '')) <> 'reprovado'
        and lower(coalesce(m.status_planejamento, '')) <> 'reprovado'
        and not coalesce(m.enviado_cad, false)
        and not (coalesce(m.lancado, false)
                 and coalesce((select tc.plan_tecido_oc_bloqueia_lancado from tenant_config tc where tc.tenant_id = _tenant), true))
        and exists (
          select 1 from modelo_tecidos mt2
          join modelo_tecido_variantes mtv on mtv.modelo_tecido_id = mt2.id
          join ocs_tecido_itens oi on oi.oc_tecido_id = v_ocid and oi.variante_tecido_id = mtv.variante_tecido_id
          where mt2.modelo_id = m.id and mt2.tipo in ('tecido','forro')
        )
      order by m.created_at, m.id
    loop
      perform public._plan_tecido_vincular_oc_nova_core(_tenant, v_modelo_alvo, v_ocid);
    end loop;
    v_criadas := v_criadas + 1;
    v_ocs := v_ocs || v_ocid;
  end loop;

  return jsonb_build_object('criadas', v_criadas, 'ocs', to_jsonb(v_ocs));
end $function$;

-- Pos-condicao: os 3 md5 voltaram ao de antes.
DO $pos$
BEGIN
  IF md5(pg_get_functiondef('public.fn_seg_fechamento_direto()'::regprocedure)) <> '8e102958ebfb5969585b94e044c04d8b'
     OR md5(pg_get_functiondef('public._custo_enfileirar(uuid[],boolean)'::regprocedure)) <> 'efb3c684022b4c59a5585d25f58c9f2d'
     OR md5(pg_get_functiondef('public._plan_tecido_fazer_pedido_core(uuid,uuid,jsonb,uuid[])'::regprocedure)) <> 'be2e6be41a6e1cdf064d4b99d5e1531a' THEN
    RAISE EXCEPTION '_down 11.2: alguma funcao nao voltou ao md5 de antes' USING ERRCODE = 'P0001';
  END IF;
END $pos$;

COMMIT;
