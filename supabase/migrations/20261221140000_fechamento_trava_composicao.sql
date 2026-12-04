-- Fechamento de custo/preco — Task 11.2 (SENSIVEL): trava ESTRUTURAL da composicao — CATALOGO (so funcoes; NENHUM gatilho aqui:
-- os CREATE TRIGGER sao da Task 11.3, arquivo 20261221141000, separado, por causa da trava de tabela).
-- REGERADA em 04/dez sobre o corpo vivo de PRODUCAO de _custo_enfileirar (af8976a4 = base consumo-CAD/insumo-por-tamanho) + a trava da 120000 (efb3c684):
-- so o predicado m.custo_fechado_em IS NULL muda (condicional -> incondicional); nada do corpo de producao e apagado.
-- Base: Tasks 1-8 + 11.1 (I1). Plano: docs/superpowers/plans/2026-12-04-fechamento-trava-estrutural.md (secoes 1, 2, 7, 8).
--
-- PROBLEMA (revisao da branch, C2/C3): a trava de custo fechado era "por RPC" (barra dentro de cada _core), entao (C2) a escrita
-- DIRETA pela API em modelo_etiquetas e em modelos.custos_adicionais/origem passava, e (C3) as RPCs DEFINER do Plan. Tecido
-- (aplicar_plan_tecido_grade etc.) nunca tiveram barra. DECISAO (modelo A, provado): trava na TABELA, criterio = auth.uid()
-- (atravessa DEFINER). Passa: sem JWT (migration/psql/service_role/cron), GUC app.custo_sistema='on' (so _custo_recalcular_modelos),
-- UPDATE de coluna neutra (modelo_grades.grades_programada). Resto = _custo_fechado_barra(modelo_id, true) do pai.
--
-- ESTA MIGRATION (so catalogo, CREATE OR REPLACE, nenhuma tabela, nenhum gatilho; trava = so pg_catalog):
--  (1) fn_custo_fechado_composicao()          NOVA, DEFINER, gatilho das 6 tabelas com modelo_id (TG_ARGV = colunas neutras).
--  (2) fn_custo_fechado_composicao_tecido()   NOVA, DEFINER, gatilho de modelo_tecido_variantes (resolve o modelo pelo pai).
--  (3) fn_seg_fechamento_direto()             ALTERADA (continua INVOKER): ramo novo — card com custo FECHADO nao muda
--                                              custos_adicionais/origem por usuario (C2b), logica inline sobre OLD.
--  (4) _custo_enfileirar(uuid[],boolean)      ALTERADA: m.custo_fechado_em IS NULL INCONDICIONAL (fecha o minor "reverter corte
--                                              ignora congelamento": fn_custo_fila_cad chama com false).
--  (5) _plan_tecido_fazer_pedido_core         ALTERADA: card com custo fechado e PULADO em silencio no cursor de cards-alvo (senao o
--                                              pedido inteiro abortaria pelo gatilho da 11.3).
-- Funcoes de gatilho novas: REVOKE EXECUTE de PUBLIC/anon/authenticated (o gatilho dispara mesmo assim; EXECUTE so e conferido no
-- CREATE TRIGGER, que roda como o dono). RAISE 5xx so ASCII. Reencadeia o md5 de (3), (4) e (5).
-- Volta: supabase/rollback/20261221140000_fechamento_trava_composicao_down.sql (NEUTRALIZA as 2 funcoes novas; o DROP delas e do
-- _down_drop da 11.3, que dropa tambem os gatilhos).

BEGIN;

-- Passo 0: guarda md5 do VIVO das 3 funcoes redefinidas — RECUSA se divergir (base = Tasks 1-8 + 11.1 aplicadas).
DO $guard$
DECLARE
  esperado jsonb := jsonb_build_object(
    'public.fn_seg_fechamento_direto()', '8e102958ebfb5969585b94e044c04d8b',
    'public._custo_enfileirar(uuid[],boolean)', 'efb3c684022b4c59a5585d25f58c9f2d',
    'public._plan_tecido_fazer_pedido_core(uuid,uuid,jsonb,uuid[])', 'be2e6be41a6e1cdf064d4b99d5e1531a'
  );
  k text;
  got text;
BEGIN
  FOR k IN SELECT jsonb_object_keys(esperado) LOOP
    got := md5(pg_get_functiondef(k::regprocedure));
    IF got <> (esperado->>k) THEN
      RAISE EXCEPTION 'fechamento 11.2: md5 do vivo divergente para % (vivo %, esperado %)', k, got, esperado->>k USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END $guard$;

-- Dependencias: helper de custo (Task 3) e colunas de fechamento (Task 1).
DO $dep$
BEGIN
  IF to_regprocedure('public._custo_fechado_barra(uuid,boolean)') IS NULL THEN
    RAISE EXCEPTION 'fechamento 11.2: helper _custo_fechado_barra ausente - aplique a Task 3 (20261221120000) antes' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='modelos' AND column_name='custo_fechado_em') THEN
    RAISE EXCEPTION 'fechamento 11.2: coluna modelos.custo_fechado_em ausente - aplique a Task 1 (20261221100000) antes' USING ERRCODE = 'P0001';
  END IF;
END $dep$;

-- (1) e (2) Funcoes de gatilho NOVAS.
CREATE OR REPLACE FUNCTION public.fn_custo_fechado_composicao()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ids uuid[];
  v_id uuid;
BEGIN
  -- Barra escrita de USUARIO (auth.uid() presente) na composicao de card com custo FECHADO. Criterio = auth.uid(), que
  -- atravessa RPC DEFINER (current_user nao). Sistema passa: sem JWT (migration/psql/service_role/cron) e a GUC
  -- app.custo_sistema='on' (ligada so por _custo_recalcular_modelos). A ordem dos testes importa.
  -- Funcao COMPARTILHADA por 6 tabelas: nao cita coluna especifica de uma delas (so modelo_id, comum as 6; o resto via to_jsonb).
  IF auth.uid() IS NULL THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  IF coalesce(current_setting('app.custo_sistema', true), '') = 'on' THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  -- UPDATE que muda so colunas NEUTRAS (TG_ARGV, ex.: modelo_grades.grades_programada) passa.
  IF TG_OP = 'UPDATE' AND TG_NARGS > 0
     AND (to_jsonb(NEW) - TG_ARGV) IS NOT DISTINCT FROM (to_jsonb(OLD) - TG_ARGV) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    v_ids := ARRAY[OLD.modelo_id];
  ELSIF TG_OP = 'UPDATE' AND NEW.modelo_id IS DISTINCT FROM OLD.modelo_id THEN
    v_ids := ARRAY[OLD.modelo_id, NEW.modelo_id];  -- mover linha de card: barra os dois
  ELSE
    v_ids := ARRAY[NEW.modelo_id];
  END IF;
  FOREACH v_id IN ARRAY v_ids LOOP
    IF v_id IS NOT NULL THEN
      PERFORM public._custo_fechado_barra(v_id, true);  -- pai ausente (cascata) = passa
    END IF;
  END LOOP;
  RETURN coalesce(NEW, OLD);
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_custo_fechado_composicao_tecido()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ids uuid[];
  v_id uuid;
BEGIN
  -- Variante do tecido do BOM (modelo_tecido_variantes): nao tem modelo_id; resolve pelo pai (modelo_tecidos). Mesmo criterio
  -- por auth.uid() da fn_custo_fechado_composicao. Pai ausente (cascata de DELETE do tecido/modelo) = passa.
  IF auth.uid() IS NULL THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  IF coalesce(current_setting('app.custo_sistema', true), '') = 'on' THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    v_ids := ARRAY(SELECT mt.modelo_id FROM public.modelo_tecidos mt WHERE mt.id = OLD.modelo_tecido_id);
  ELSIF TG_OP = 'UPDATE' AND NEW.modelo_tecido_id IS DISTINCT FROM OLD.modelo_tecido_id THEN
    v_ids := ARRAY(SELECT mt.modelo_id FROM public.modelo_tecidos mt WHERE mt.id IN (OLD.modelo_tecido_id, NEW.modelo_tecido_id));
  ELSE
    v_ids := ARRAY(SELECT mt.modelo_id FROM public.modelo_tecidos mt WHERE mt.id = NEW.modelo_tecido_id);
  END IF;
  FOREACH v_id IN ARRAY v_ids LOOP
    IF v_id IS NOT NULL THEN
      PERFORM public._custo_fechado_barra(v_id, true);
    END IF;
  END LOOP;
  RETURN coalesce(NEW, OLD);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_custo_fechado_composicao() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_custo_fechado_composicao_tecido() FROM PUBLIC, anon, authenticated;

-- (3) fn_seg_fechamento_direto: ramo novo custos_adicionais/origem (antes do RETURN de current_user).
CREATE OR REPLACE FUNCTION public.fn_seg_fechamento_direto()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- [fechamento 11.2] custos_adicionais/origem de card com custo FECHADO: so o sistema muda (sem JWT ou GUC app.custo_sistema).
  -- Criterio por auth.uid() (atravessa DEFINER), por isso vem ANTES do RETURN de current_user. Logica inline sobre OLD: esta
  -- funcao e INVOKER e nao pode chamar o helper de custo (EXECUTE revogado do authenticated).
  IF TG_OP = 'UPDATE'
     AND OLD.custo_fechado_em IS NOT NULL
     AND (NEW.custos_adicionais IS DISTINCT FROM OLD.custos_adicionais OR NEW.origem IS DISTINCT FROM OLD.origem)
     AND auth.uid() IS NOT NULL
     AND coalesce(current_setting('app.custo_sistema', true), '') <> 'on' THEN
    RAISE EXCEPTION 'custo_fechado' USING ERRCODE = '42501';
  END IF;
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;  -- (bloco *_fechado_* abaixo) postgres / service_role / supabase_admin: migration, RPC DEFINER, CASCADE de FK, manutencao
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

-- (4) _custo_enfileirar: custo fechado nunca entra na fila.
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
     AND m.custo_fechado_em IS NULL  -- [fechamento 11.2] custo FECHADO nunca entra na fila (incondicional; a Task 3 so cobria respeitar_congelado=true)
     AND (NOT coalesce(_respeitar_congelado, false)
          OR NOT EXISTS (SELECT 1 FROM public.cad c WHERE c.modelo_id = m.id AND c.enviado_corte))
   ORDER BY m.id
  ON CONFLICT (modelo_id) DO UPDATE SET criado_at = clock_timestamp(), tentativas = 0
   WHERE f.tentativas > 0 OR f.xmin <> pg_current_xact_id()::xid;
END;
$function$;

-- (5) _plan_tecido_fazer_pedido_core: card com custo fechado e pulado em silencio.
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
    --    [fechamento 11.2] Modelo com CUSTO FECHADO tambem e pulado em silencio (o gatilho da composicao recusaria o
    --    vinculo e abortaria o pedido inteiro).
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
        and m.custo_fechado_em is null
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

-- Pos-condicao: as 2 funcoes novas existem, sao DEFINER e sem EXECUTE para PUBLIC/anon/authenticated; os 3 md5 mudaram.
DO $pos$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.fn_custo_fechado_composicao()', 'public.fn_custo_fechado_composicao_tecido()'] LOOP
    IF to_regprocedure(f) IS NULL THEN
      RAISE EXCEPTION 'fechamento 11.2: funcao % ausente', f USING ERRCODE = 'P0001';
    END IF;
    IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'fechamento 11.2: % deveria ser SECURITY DEFINER', f USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('authenticated', f, 'EXECUTE')
       OR has_function_privilege('anon', f, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE p.oid = f::regprocedure AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
      RAISE EXCEPTION 'fechamento 11.2: % nao deveria ter EXECUTE para PUBLIC/anon/authenticated', f USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF md5(pg_get_functiondef('public.fn_seg_fechamento_direto()'::regprocedure)) = '8e102958ebfb5969585b94e044c04d8b'
     OR md5(pg_get_functiondef('public._custo_enfileirar(uuid[],boolean)'::regprocedure)) = 'efb3c684022b4c59a5585d25f58c9f2d'
     OR md5(pg_get_functiondef('public._plan_tecido_fazer_pedido_core(uuid,uuid,jsonb,uuid[])'::regprocedure)) = 'be2e6be41a6e1cdf064d4b99d5e1531a' THEN
    RAISE EXCEPTION 'fechamento 11.2: alguma funcao redefinida ficou com o md5 de antes (CREATE OR REPLACE nao aplicou)' USING ERRCODE = 'P0001';
  END IF;
END $pos$;

COMMIT;
