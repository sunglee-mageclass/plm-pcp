-- Fechamento de custo/preco — Task 11.4 (SENSIVEL): guarda de RESULTADO no recompute do preco do COMPRADO (C1) + I3 do importado.
-- Base: Tasks 1-8 + 11.1-11.3. Plano: docs/superpowers/plans/2026-12-04-fechamento-trava-estrutural.md (secoes 3, 6, 8).
-- Pre-requisitos: 130000 (helper _preco_comprado_fechado_barra + _salvar_produto_importado_core round 4), 140000/141000 (trava de custo).
--
-- PROBLEMA (C1, provado na revisao): o preco do COMPRADO e gravado por _pa_recomputar_precos_modelo / _imp_recomputar_precos_modelo,
-- que ligam a GUC app.preco_comprado_sistema='on' -> o gate fn_modelo_preco_venda_gate nunca morde. _salvar_produto_acabado_core
-- gravou preco com canal FECHADO (398 -> 796). TODOS os escritores de preco do comprado convergem nesses 2 recomputes.
--
-- ESTA MIGRATION (so catalogo, CREATE OR REPLACE; nenhuma tabela/gatilho; trava = so pg_catalog):
--  (1) _pa_/_imp_recomputar_precos_modelo_core(_produto_id, _permitir_fechado)  NOVAS (corpo atual + GUARDA do resultado, entre o
--      congelamento da Integracao e a GUC/UPDATE). EXECUTE revogado de PUBLIC/anon/authenticated.
--  (2) _pa_/_imp_recomputar_precos_modelo(uuid) viram WRAPPER fail-closed: PERFORM ..._core(id, false).
--  (3) _receber_oc_p_acabado_core, _receber_item_oc_p_acabado_core, _receber_item_oc_importado_core: chamam ..._core(id, true) (o
--      recebimento MOVE o preco fechado de proposito = fato fisico). _receber_oc_importado_core NAO recomputa preco (nao mexe).
--  (4) I3: _salvar_produto_importado_core — o _custo_fechado_barra(v_mdl,true) do topo (R2, round 3) deixa de ser incondicional e
--      passa a IF v_muda_custo, logo depois do calculo de v_muda_custo e antes da barra de preco. Guard de entrada e _down da
--      130000 intactos. Nome/foto/categoria/linha passam com custo fechado; so o que mexe custo barra.
-- Reencadeia o md5 das 6 funcoes alteradas. RAISE 5xx so ASCII.
-- Volta: supabase/rollback/20261221150000_fechamento_guarda_preco_comprado_down.sql

BEGIN;

-- Passo 0: guarda md5 do VIVO das 6 funcoes redefinidas — RECUSA se divergir (base = 130000 + 140000 + 141000 aplicadas).
DO $guard$
DECLARE
  esperado jsonb := jsonb_build_object(
    'public._pa_recomputar_precos_modelo(uuid)', '5ab86f9ef7abd8f11310da804aa6eb4b',
    'public._imp_recomputar_precos_modelo(uuid)', '1c525cb7ab309240c6fec182f59d58a8',
    'public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)', '125a50b41e8524e0a849bb5b26a5013f',
    'public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)', '126d86fc9a651d3694383760362c394d',
    'public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)', '64844765b895edd0c91cc244731e9c86',
    'public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)', '5db888613817d168285c2dc9f411ee91'
  );
  k text;
  got text;
BEGIN
  FOR k IN SELECT jsonb_object_keys(esperado) LOOP
    got := md5(pg_get_functiondef(k::regprocedure));
    IF got <> (esperado->>k) THEN
      RAISE EXCEPTION 'fechamento 11.4: md5 do vivo divergente para % (vivo %, esperado %)', k, got, esperado->>k USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END $guard$;

-- Dependencias: helper de preco (130000) e de custo (Task 3).
DO $dep$
BEGIN
  IF to_regprocedure('public._preco_comprado_fechado_barra(uuid,boolean,boolean)') IS NULL THEN
    RAISE EXCEPTION 'fechamento 11.4: helper _preco_comprado_fechado_barra ausente - aplique a 130000 antes' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._custo_fechado_barra(uuid,boolean)') IS NULL THEN
    RAISE EXCEPTION 'fechamento 11.4: helper _custo_fechado_barra ausente - aplique a Task 3 (120000) antes' USING ERRCODE = 'P0001';
  END IF;
END $dep$;

-- (1) _core NOVAS (corpo atual + guarda do resultado).
CREATE OR REPLACE FUNCTION public._pa_recomputar_precos_modelo_core(_produto_id uuid, _permitir_fechado boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_modelo_id uuid;
  v_valor_unitario numeric;
  v_desconto_pct numeric;
  v_markup_atacado numeric;
  v_markup_varejo numeric;
  v_preco_atacado_fixo numeric;
  v_preco_varejo_fixo numeric;
  v_insumos numeric := 0;
  v_mao_obra numeric := 0;
  v_custo numeric;
  v_atacado_atual numeric;
  v_venda_atual numeric;
  v_preco_atacado numeric;
  v_preco_venda numeric;
  v_preco_sis_antes text;  -- [seg s1 B1b]
begin
  select p.modelo_id, p.valor_unitario, p.desconto_pct, p.markup_atacado, p.markup_varejo,
         p.preco_atacado_fixo, p.preco_varejo_fixo
    into v_modelo_id, v_valor_unitario, v_desconto_pct, v_markup_atacado, v_markup_varejo,
         v_preco_atacado_fixo, v_preco_varejo_fixo
    from public.produtos_acabados p where p.id = _produto_id;

  if v_modelo_id is null then
    return; -- sem espelho no Planejamento ainda — nada a recomputar
  end if;

  -- [leves L8, preco M1] custo_previsto da linha JA e preco x consumo x (1 + perda) (por peca; = o que a ficha soma em
  -- totaisBom) -> soma direta, como _custo_unitario_modelos_core (CTE pa, R16) e _salvar_produto_acabado_core
  -- (insumos_total). Antes multiplicava o consumo de novo (consumo 2 contava o insumo 2x).
  select coalesce(sum(coalesce(me.custo_previsto, 0)), 0) into v_insumos
    from public.modelo_etiquetas me where me.modelo_id = v_modelo_id;

  -- MO na base (mesma fonte modelo_servico_mo do card do Planejamento; BRL por peça).
  select coalesce(sum(s.valor), 0) into v_mao_obra
    from public.modelo_servico_mo s where s.modelo_id = v_modelo_id;

  v_custo := coalesce(v_valor_unitario, 0) * (1 - coalesce(v_desconto_pct, 0) / 100.0) + v_insumos + v_mao_obra;

  select m.preco_atacado, m.preco_venda into v_atacado_atual, v_venda_atual
    from public.modelos m where m.id = v_modelo_id;

  -- Preço FIXO manda; senão deriva do markup (base × markup); senão NULL (sem markup nem fixo = não há
  -- preço — NÃO manter o valor antigo, que vira lixo exibido como "fixado" que o usuário nunca digitou).
  v_preco_atacado := case
    when v_preco_atacado_fixo is not null then v_preco_atacado_fixo
    -- [leves L8, preco B3] markup 0 (ou negativo, legado) = sem markup -> NULL, igual ao _imp_recomputar_precos_modelo
    -- (antes dava preco 0,00)
    when v_markup_atacado is not null and v_markup_atacado > 0 then round(v_custo * v_markup_atacado, 2)
    else null end;
  -- VAREJO INDEPENDENTE: base(custo) × markup_varejo, NÃO preço_atacado × markup_varejo.
  v_preco_venda := case
    when v_preco_varejo_fixo is not null then v_preco_varejo_fixo
    when v_markup_varejo is not null and v_markup_varejo > 0 then round(v_custo * v_markup_varejo, 2)
    else null end;

  -- [integracao v1] B1: produto travado pela Integração com "Preço de venda" marcado — o recálculo automático (OC, MO,
  -- markup, preço fixo) NÃO mexe no preco_venda: fica congelado (o retrato já tem o valor enviado). O atacado segue.
  if public._integracao_campo_travado(v_modelo_id, 'preco_venda') then
    v_preco_venda := v_venda_atual;
  end if;

  -- [fechamento 11.4 / C1] GUARDA DE RESULTADO: escrita de USUARIO (auth.uid presente; sistema/psql passam dentro do helper) que
  -- MUDARIA o preco de um canal FECHADO e barrada com 'preco_fechado'. Compara o RESULTADO (calculado, ja com o congelamento da
  -- Integracao, vs o atual por canal), nunca predicado de entrada: nome/foto/resultado igual passam. Roda ANTES de ligar a GUC de
  -- sistema (senao o helper sairia por ela). _permitir_fechado=true so nos 3 caminhos de RECEBER OC (o fato fisico move o preco).
  if not coalesce(_permitir_fechado, false) then
    perform public._preco_comprado_fechado_barra(
      v_modelo_id,
      v_preco_venda is distinct from v_venda_atual,
      round(v_preco_atacado, 2) is distinct from round(v_atacado_atual, 2));  -- modelos.preco_atacado = numeric(12,2); preco_venda e numeric livre
  end if;

  -- [seg s1 B1b] a guarda de modelos so aceita preco_venda de comprado com esta GUC (liga e RESTAURA)
  v_preco_sis_antes := current_setting('app.preco_comprado_sistema', true);
  perform set_config('app.preco_comprado_sistema', 'on', true);
  update public.modelos set preco_atacado = v_preco_atacado, preco_venda = v_preco_venda
    where id = v_modelo_id
      and (preco_atacado is distinct from v_preco_atacado or preco_venda is distinct from v_preco_venda);
  perform set_config('app.preco_comprado_sistema', coalesce(v_preco_sis_antes, ''), true);
end;
$function$;

CREATE OR REPLACE FUNCTION public._imp_recomputar_precos_modelo_core(_produto_id uuid, _permitir_fechado boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_modelo_id uuid;
  v_markup_atacado numeric;
  v_markup_varejo numeric;
  v_preco_atacado_fixo numeric;
  v_preco_varejo_fixo numeric;
  v_mao_obra numeric := 0;
  v_custo numeric;
  v_atacado_atual numeric;
  v_venda_atual numeric;
  v_preco_atacado numeric;
  v_preco_venda numeric;
  v_preco_sis_antes text;  -- [seg s1 B1b]
begin
  select p.modelo_id, p.markup_atacado, p.markup_varejo, p.preco_atacado_fixo, p.preco_varejo_fixo
    into v_modelo_id, v_markup_atacado, v_markup_varejo, v_preco_atacado_fixo, v_preco_varejo_fixo
    from public.produtos_importados p where p.id = _produto_id;
  if v_modelo_id is null then
    return; -- sem espelho ainda
  end if;

  -- MO na base (mesma fonte modelo_servico_mo; BRL por peça — soma limpa ao landed, já em BRL).
  select coalesce(sum(s.valor), 0) into v_mao_obra
    from public.modelo_servico_mo s where s.modelo_id = v_modelo_id;

  v_custo := public._imp_custo_landed(_produto_id) + v_mao_obra;

  select m.preco_atacado, m.preco_venda into v_atacado_atual, v_venda_atual
    from public.modelos m where m.id = v_modelo_id;

  v_preco_atacado := case
    when v_preco_atacado_fixo is not null then v_preco_atacado_fixo
    when v_markup_atacado is not null and v_markup_atacado > 0 then round(v_custo * v_markup_atacado, 2)
    else null end;
  -- VAREJO INDEPENDENTE: custo landed × markup_varejo, NÃO preço_atacado × markup_varejo.
  v_preco_venda := case
    when v_preco_varejo_fixo is not null then v_preco_varejo_fixo
    when v_markup_varejo is not null and v_markup_varejo > 0 then round(v_custo * v_markup_varejo, 2)
    else null end;

  -- [integracao v1] B1: produto travado pela Integração com "Preço de venda" marcado — o recálculo automático (OC, MO,
  -- markup, preço fixo) NÃO mexe no preco_venda: fica congelado (o retrato já tem o valor enviado). O atacado segue.
  if public._integracao_campo_travado(v_modelo_id, 'preco_venda') then
    v_preco_venda := v_venda_atual;
  end if;

  -- [fechamento 11.4 / C1] GUARDA DE RESULTADO: escrita de USUARIO (auth.uid presente; sistema/psql passam dentro do helper) que
  -- MUDARIA o preco de um canal FECHADO e barrada com 'preco_fechado'. Compara o RESULTADO (calculado, ja com o congelamento da
  -- Integracao, vs o atual por canal), nunca predicado de entrada: nome/foto/resultado igual passam. Roda ANTES de ligar a GUC de
  -- sistema (senao o helper sairia por ela). _permitir_fechado=true so nos 3 caminhos de RECEBER OC (o fato fisico move o preco).
  if not coalesce(_permitir_fechado, false) then
    perform public._preco_comprado_fechado_barra(
      v_modelo_id,
      v_preco_venda is distinct from v_venda_atual,
      round(v_preco_atacado, 2) is distinct from round(v_atacado_atual, 2));  -- modelos.preco_atacado = numeric(12,2); preco_venda e numeric livre
  end if;

  -- [seg s1 B1b] a guarda de modelos so aceita preco_venda de comprado com esta GUC (liga e RESTAURA)
  v_preco_sis_antes := current_setting('app.preco_comprado_sistema', true);
  perform set_config('app.preco_comprado_sistema', 'on', true);
  update public.modelos set preco_atacado = v_preco_atacado, preco_venda = v_preco_venda
    where id = v_modelo_id
      and (preco_atacado is distinct from v_preco_atacado or preco_venda is distinct from v_preco_venda);
  perform set_config('app.preco_comprado_sistema', coalesce(v_preco_sis_antes, ''), true);
end $function$;

REVOKE EXECUTE ON FUNCTION public._pa_recomputar_precos_modelo_core(uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._imp_recomputar_precos_modelo_core(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- (2) WRAPPERS fail-closed.
CREATE OR REPLACE FUNCTION public._pa_recomputar_precos_modelo(_produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- [fechamento 11.4] WRAPPER fail-closed: todo chamador que nao passa _permitir_fechado cai na guarda (false). So os 3 caminhos
  -- de receber OC chamam _pa_recomputar_precos_modelo_core(id, true) direto.
  perform public._pa_recomputar_precos_modelo_core(_produto_id, false);
end $function$;

CREATE OR REPLACE FUNCTION public._imp_recomputar_precos_modelo(_produto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- [fechamento 11.4] WRAPPER fail-closed: todo chamador que nao passa _permitir_fechado cai na guarda (false). So os 3 caminhos
  -- de receber OC chamam _imp_recomputar_precos_modelo_core(id, true) direto.
  perform public._imp_recomputar_precos_modelo_core(_produto_id, false);
end $function$;

-- (3) Os 3 caminhos de RECEBER OC passam _permitir_fechado=true.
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

-- (4) I3: R2 do importado condicional a v_muda_custo.
CREATE OR REPLACE FUNCTION public._salvar_produto_importado_core(_id uuid, _dados jsonb, _variantes jsonb, _etapas jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_id uuid;
  v_nome text;
  v_grupo_id uuid;
  v_categoria_id uuid;
  v_soma_merc numeric;
  v_soma_frete numeric;
  rec jsonb;
  v_ord int;
  v_tt text;  -- [tamanho-em v1]
  v_modelo_id uuid;                     -- [leves L8, sku #22]
  v_ordens_antes int[] := '{}'::int[];  -- [leves L8, sku #22]
  v_vu_m1 numeric := 0;                 -- [leves L8, P-207 A]
  v_cat_tecido uuid;                    -- [i3 v1]
  v_mat_aviamento uuid;                 -- [i3 v1]
  v_linha uuid;                         -- [pa-linha v1]
  v_status text;                        -- [pa-linha v1]
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  v_tenant := public.get_user_tenant_id();
  if v_tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inativa ou sem tenant — operação não permitida' using errcode = '42501';
  end if;

  v_nome := nullif(_dados->>'nome','');
  v_grupo_id := nullif(_dados->>'grupo_id','')::uuid;
  v_categoria_id := nullif(_dados->>'categoria_id','')::uuid;

  -- Validação Σ% por base = 100 (só quando há etapas da base).
  select coalesce(sum((e->>'percentual')::numeric),0) into v_soma_merc
    from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e where e->>'base' = 'mercadoria';
  select coalesce(sum((e->>'percentual')::numeric),0) into v_soma_frete
    from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e where e->>'base' = 'frete';
  if exists(select 1 from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e where e->>'base'='mercadoria') and round(v_soma_merc,2) <> 100 then
    raise exception 'A soma das etapas de mercadoria (%) precisa fechar 100%%.', round(v_soma_merc,2) using errcode = 'P0001';
  end if;
  if exists(select 1 from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e where e->>'base'='frete') and round(v_soma_frete,2) <> 100 then
    raise exception 'A soma das etapas de frete (%) precisa fechar 100%%.', round(v_soma_frete,2) using errcode = 'P0001';
  end if;

  -- [tamanho-em v1] "Tamanho em" (P-85 A): só quando a chave vem no _dados (a tela manda só se mudou). Com card, o
  -- gatilho do produto (fn_produto_tamanho_tipo_handover) leva o valor ao modelo espelho e limpa o do produto.
  if _dados ? 'tamanho_tipo' then
    v_tt := nullif(_dados->>'tamanho_tipo', '');
    if v_tt is null or v_tt not in ('letra', 'numero') then
      raise exception 'tamanho_tipo invalido: use letra ou numero' using errcode = 'P0001';
    end if;
  end if;

  -- [i3 v1] Release I3: Categoria do tecido (grupo nao Acessorios) / Material do aviamento (Acessorios) do produto - so
  -- quando a chave vem no _dados (padrao tamanho_tipo; a tela manda sempre as 2); vazio = limpa. Fora da trava de
  -- identidade com OC e da trava da Integracao (campo informativo, P-219 A). Id de outra loja = recusa (o gatilho
  -- trg_pi_cat_material_tenant confere de novo).
  if _dados ? 'categoria_tecido_id' then
    v_cat_tecido := nullif(_dados->>'categoria_tecido_id', '')::uuid;
    if v_cat_tecido is not null and not exists (select 1 from public.categorias_tecido ct
                                                 where ct.id = v_cat_tecido and ct.tenant_id = v_tenant) then
      raise exception 'Categoria do tecido não encontrada nesta loja.' using errcode = 'P0001';
    end if;
  end if;
  if _dados ? 'material_aviamento_id' then
    v_mat_aviamento := nullif(_dados->>'material_aviamento_id', '')::uuid;
    if v_mat_aviamento is not null and not exists (select 1 from public.materiais_aviamento ma
                                                    where ma.id = v_mat_aviamento and ma.tenant_id = v_tenant) then
      raise exception 'Material do aviamento não encontrado nesta loja.' using errcode = 'P0001';
    end if;
  end if;

  -- [pa-linha v1] Paridade com o Plan. Tecido: a LINHA e do MODELO (nao do produto) — chave `linha_id` em _dados e REFLEXIVA (so
  -- grava modelos.linha_id do card espelho, mais abaixo; produto sem card ignora). So quando a chave vem (padrao tamanho_tipo);
  -- vazio = limpa. Linha de outra loja (ou inexistente) = recusa. `status` (so vale p/ produto SEM card; com card manda o kanban):
  -- pendente | reprovado; vazio = limpa; outro valor = recusa. Mensagens so ASCII.
  if _dados ? 'linha_id' then
    v_linha := nullif(_dados->>'linha_id', '')::uuid;
    if v_linha is not null and not exists (select 1 from public.linhas l
                                            where l.id = v_linha and l.tenant_id = v_tenant) then
      raise exception 'Linha de outra loja' using errcode = 'P0001';
    end if;
  end if;
  if _dados ? 'status' then
    v_status := nullif(_dados->>'status', '');
    if v_status is not null and v_status not in ('pendente', 'reprovado') then
      raise exception 'status invalido: use pendente ou reprovado' using errcode = 'P0001';
    end if;
  end if;

  -- [fechamento Task 8 / Task 9] preco do canal FECHADO trava a escrita de usuario ANTES de gravar (o UPDATE principal abaixo ja
  -- escreve markup/fixo). So para produto EXISTENTE com card (_id + modelo_id); novo produto nao tem fechamento. "Canal tocado" = o
  -- resultado (fixo+markup) que o Salvar vai gravar naquele canal difere do atual (mesma regra J2 do UPDATE de preco; cobre mudar
  -- fixo, mudar markup, zerar->NULL e limpar o fixo ao gravar markup). Recompute de sistema (receber OC) chama _imp_recomputar DIRETO
  -- (liga a GUC) e nao passa por aqui. v_modelo = produtos_importados.modelo_id.
  --
  -- [fechamento Task 8 FIX-ROUND 3] 2 reforcos NOVOS, SO para produto EXISTENTE com card (_id + modelo_id), ANTES de qualquer
  -- mutacao:
  --  (R1) estende o gate de PRECO fechado para cobrir mudanca de CUSTO de compra (valor_unitario_m1, cotacao_ref, cotacao_final,
  --       peso_kg, transporte_m2, desconto_pct e as etapas) — o custo recalcula o preco fechado por baixo via _imp_recomputar_precos_modelo
  --       (L681). Se QUALQUER custo muda vs o atual, mexe no preco derivado dos DOIS canais -> _preco_comprado_fechado_barra(v_mdl,true,true).
  --       "Muda" = a chave de custo veio em _dados E o valor que o UPDATE principal vai gravar (mesmo coalesce de L561-566) e DISTINCT
  --       FROM o atual; OU as etapas (_etapas) diferem do conjunto atual (ordem/base/percentual/cotacao). Mantem o gate markup/fixo (J2).
  --       [FIX-ROUND 4] fecha 2 buracos de gate-vs-acao achados pela revisao de seguranca: (a) #1 HIGH parser-differential — o DELETE
  --       usa coalesce(_etapas,'[]'), entao _etapas NULL/nao-array APAGA as etapas (custo) e o gate tem de comparar normalizando de
  --       coalesce(_etapas,'[]') SEMPRE (nao so quando array); idem _variantes (peso/qtd entram no custo); (b) #2 MEDIUM — soma ao
  --       v_muda_custo as demais entradas de custo que o UPDATE principal grava: moeda_compra, moeda_intermediaria, qtd_total, grade_proporcao.
  --  (R2) barra a edicao quando o CUSTO do modelo espelho esta fechado (a grade/insumo e o custo de compra entram na composicao do
  --       custo) — _custo_fechado_barra(v_mdl,true), MESMA regra do interno e da revenda (espelha L300 do _salvar_grade_revenda_core).
  --       permite_sistema=true: o aplicador de custo (GUC app.custo_sistema='on') passa; so a escrita de USUARIO barra.
  if _id is not null then
    declare
      v_mdl uuid;
      v_af numeric; v_am numeric; v_vf numeric; v_vm numeric;
      v_af0 numeric; v_am0 numeric; v_vf0 numeric; v_vm0 numeric;
      -- [FIX-ROUND 3] CUSTO de compra: valor que o UPDATE principal vai gravar (coalesce da chave vs atual) e o atual, p/ detectar mudanca.
      v_vu_novo numeric; v_cr_novo numeric; v_cf_novo numeric; v_pk_novo numeric; v_tm_novo numeric; v_dp_novo numeric;
      v_vu_at numeric; v_cr_at numeric; v_cf_at numeric; v_pk_at numeric; v_tm_at numeric; v_dp_at numeric;
      v_muda_custo boolean := false;
      v_etapas_atuais jsonb;
      v_etapas_novas jsonb;
      -- [FIX-ROUND 4] outras entradas de custo que o UPDATE principal grava e que entram no preco derivado (achado #2 da revisao):
      -- moeda_compra/intermediaria, qtd_total, grade_proporcao — "gravado vs atual" (mesmo coalesce/CASE do UPDATE principal).
      v_mc_novo text; v_mc_at text; v_mi_novo text; v_mi_at text;
      v_qt_novo int; v_qt_at int; v_gp_novo jsonb; v_gp_at jsonb;
      v_var_atuais jsonb; v_var_novas jsonb;
    begin
      select x.modelo_id,
        case when _dados ? 'preco_atacado_fixo' then nullif(_dados->>'preco_atacado_fixo','')::numeric
             when nullif(_dados->>'markup_atacado','') is not null then null
             else x.preco_atacado_fixo end,
        case when _dados ? 'preco_atacado_fixo' and nullif(_dados->>'preco_atacado_fixo','') is not null then null
             when _dados ? 'preco_atacado_fixo' then coalesce(nullif(_dados->>'markup_atacado','')::numeric, x.markup_atacado)
             when nullif(_dados->>'markup_atacado','') is not null then nullif(_dados->>'markup_atacado','')::numeric
             else x.markup_atacado end,
        case when _dados ? 'preco_varejo_fixo' then nullif(_dados->>'preco_varejo_fixo','')::numeric
             when nullif(_dados->>'markup_varejo','') is not null then null
             else x.preco_varejo_fixo end,
        case when _dados ? 'preco_varejo_fixo' and nullif(_dados->>'preco_varejo_fixo','') is not null then null
             when _dados ? 'preco_varejo_fixo' then coalesce(nullif(_dados->>'markup_varejo','')::numeric, x.markup_varejo)
             when nullif(_dados->>'markup_varejo','') is not null then nullif(_dados->>'markup_varejo','')::numeric
             else x.markup_varejo end,
        x.preco_atacado_fixo, x.markup_atacado, x.preco_varejo_fixo, x.markup_varejo,
        -- [FIX-ROUND 3] CUSTO: o MESMO coalesce((_dados->>'x')::numeric, x) do UPDATE principal (L561-566), e o valor atual.
        coalesce((_dados->>'valor_unitario_m1')::numeric, x.valor_unitario_m1),
        coalesce((_dados->>'cotacao_ref')::numeric,       x.cotacao_ref),
        coalesce((_dados->>'cotacao_final')::numeric,     x.cotacao_final),
        coalesce((_dados->>'peso_kg')::numeric,           x.peso_kg),
        coalesce((_dados->>'transporte_m2')::numeric,     x.transporte_m2),
        coalesce((_dados->>'desconto_pct')::numeric,      x.desconto_pct),
        x.valor_unitario_m1, x.cotacao_ref, x.cotacao_final, x.peso_kg, x.transporte_m2, x.desconto_pct,
        -- [FIX-ROUND 4] moeda/qtd/grade: o MESMO coalesce/CASE do UPDATE principal (moeda_compra com coalesce+nullif; moeda_intermediaria
        -- grava incondicional = nullif; qtd_total coalesce; grade_proporcao coalesce), e o valor atual.
        coalesce(nullif(_dados->>'moeda_compra',''), x.moeda_compra),  nullif(_dados->>'moeda_intermediaria',''),
        coalesce((_dados->>'qtd_total')::int, x.qtd_total),            coalesce(_dados->'grade_proporcao', x.grade_proporcao),
        x.moeda_compra, x.moeda_intermediaria, x.qtd_total, x.grade_proporcao
      into v_mdl, v_af, v_am, v_vf, v_vm, v_af0, v_am0, v_vf0, v_vm0,
           v_vu_novo, v_cr_novo, v_cf_novo, v_pk_novo, v_tm_novo, v_dp_novo,
           v_vu_at, v_cr_at, v_cf_at, v_pk_at, v_tm_at, v_dp_at,
           v_mc_novo, v_mi_novo, v_qt_novo, v_gp_novo,
           v_mc_at, v_mi_at, v_qt_at, v_gp_at
      from public.produtos_importados x where x.id = _id and x.tenant_id = v_tenant;
      if v_mdl is not null then
        -- [FIX-ROUND 3 / R1] mudou ALGUM custo de compra? (chave veio E valor gravado difere do atual). As chaves que o UPDATE
        -- principal grava por coalesce so trocam o valor quando vieram NAO-nulas; comparar "gravado vs atual" cobre exatamente isso.
        v_muda_custo := (v_vu_novo is distinct from v_vu_at)
                     or (v_cr_novo is distinct from v_cr_at)
                     or (v_cf_novo is distinct from v_cf_at)
                     or (v_pk_novo is distinct from v_pk_at)
                     or (v_tm_novo is distinct from v_tm_at)
                     or (v_dp_novo is distinct from v_dp_at)
                     -- [FIX-ROUND 4 / achado #2] moeda/qtd/grade: "gravado vs atual" (espelho do UPDATE principal).
                     or (v_mc_novo is distinct from v_mc_at)
                     or (v_mi_novo is distinct from v_mi_at)
                     or (v_qt_novo is distinct from v_qt_at)
                     or (v_gp_novo is distinct from v_gp_at);
        -- etapas de importacao tambem sao CUSTO (percentuais/cotacoes). O DELETE+reinsert abaixo usa coalesce(_etapas,'[]') —
        -- entao _etapas NULL/nao-array APAGA as etapas (achado #1 HIGH, parser-differential). Normalizo SEMPRE de coalesce(_etapas,'[]')
        -- (igual ao DELETE) e comparo com o atual: se difere, mudou o custo. jsonb_typeof(nao-array) -> nao itera -> conjunto vazio,
        -- e apagar etapas existentes conta como mudanca.
        if not v_muda_custo then
          select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem', coalesce(e.ordem,0),
                   'base', coalesce(nullif(e.base,''),'mercadoria'),
                   'percentual', coalesce(e.percentual,0),
                   'cotacao', coalesce(e.cotacao,0)) order by coalesce(e.ordem,0), e.base), '[]'::jsonb)
            into v_etapas_atuais
            from public.produto_importado_etapas e where e.produto_importado_id = _id;
          select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem', coalesce((e->>'ordem')::int,0),
                   'base', coalesce(nullif(e->>'base',''),'mercadoria'),
                   'percentual', coalesce((e->>'percentual')::numeric,0),
                   'cotacao', coalesce((e->>'cotacao')::numeric,0)) order by coalesce((e->>'ordem')::int,0), coalesce(nullif(e->>'base',''),'mercadoria')), '[]'::jsonb)
            into v_etapas_novas
            from jsonb_array_elements(case when jsonb_typeof(_etapas) = 'array' then _etapas else '[]'::jsonb end) e;
          if v_etapas_novas is distinct from v_etapas_atuais then
            v_muda_custo := true;
          end if;
        end if;
        -- [FIX-ROUND 4 / achado #2] VARIANTES (peso/qtd entram no custo). Mesmo tratamento das etapas: normalizo de coalesce(_variantes,'[]')
        -- (igual ao DELETE+reinsert de produto_importado_variantes) por ordem->(peso,qtd) e comparo com o atual; _variantes NULL/nao-array
        -- que apague variantes existentes conta como mudanca.
        if not v_muda_custo then
          select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem', coalesce(piv.ordem,0),
                   'peso', coalesce(piv.peso,0),
                   'qtd', coalesce(piv.qtd,0)) order by coalesce(piv.ordem,0)), '[]'::jsonb)
            into v_var_atuais
            from public.produto_importado_variantes piv where piv.produto_importado_id = _id;
          select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem', coalesce((e->>'ordem')::int,0),
                   'peso', coalesce((e->>'peso')::numeric,0),
                   'qtd', coalesce((e->>'qtd')::int,0)) order by coalesce((e->>'ordem')::int,0)), '[]'::jsonb)
            into v_var_novas
            from jsonb_array_elements(case when jsonb_typeof(_variantes) = 'array' then _variantes else '[]'::jsonb end) e;
          if v_var_novas is distinct from v_var_atuais then
            v_muda_custo := true;
          end if;
        end if;

        -- [fechamento 11.4 / I3] R2 CONDICIONAL: o _custo_fechado_barra(v_mdl,true) deixou de ser incondicional no topo (que travava o
        -- Salvar INTEIRO do importado com custo fechado e tornava o gate granular codigo morto). Agora so barra se algo MUDA o custo
        -- (v_muda_custo ja cobre compra, etapas, variantes e moedas); nome/foto/categoria/linha passam. Grade/insumo ficam com o gatilho
        -- de composicao (11.3). A barra de custo vem ANTES da de preco (precedencia: custo+preco fechados e mudar custo -> custo_fechado).
        if v_muda_custo then
          perform public._custo_fechado_barra(v_mdl, true);
        end if;

        -- gate de PRECO fechado: mudar o custo mexe no preco derivado dos DOIS canais; mais a regra J2 markup/fixo de sempre.
        perform public._preco_comprado_fechado_barra(
          v_mdl,
          v_muda_custo or ((v_vf, v_vm) is distinct from (v_vf0, v_vm0)),
          v_muda_custo or ((v_af, v_am) is distinct from (v_af0, v_am0)));
      end if;
    end;
  end if;

  if _id is null then
    if v_grupo_id is null or v_categoria_id is null then
      raise exception 'Informe grupo e categoria do produto.' using errcode = 'P0001';
    end if;
    if v_nome is null then
      raise exception 'Informe o nome do produto.' using errcode = 'P0001';
    end if;
    insert into public.produtos_importados (
      tenant_id, nome, ref, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id,
      colecao_id, subcolecao, semana, empresa_id, representante_id, ref_fornecedor,
      composicao, grade_proporcao, qtd_total, foto_url, data_pedido, data_prevista, data_entrega,
      moeda_compra, moeda_intermediaria, valor_unitario_m1, cotacao_ref, peso_kg, transporte_m2,
      desconto_pct, cotacao_final, markup_atacado, markup_varejo, tamanho_tipo, categoria_tecido_id, material_aviamento_id,  -- [i3 v1]
      status,  -- [pa-linha v1]
      linha_id  -- [pa-linha-prod v1]
    ) values (
      -- ref: se o usuário digitou uma REF manual, ela é gravada e o trigger fn_produto_importado_ref
      -- NÃO a sobrescreve (ele só gera quando new.ref é vazio). Senão null → trigger gera a automática.
      v_tenant, v_nome, nullif(_dados->>'ref',''), v_grupo_id, v_categoria_id,
      nullif(_dados->>'subcategoria1_id','')::uuid, nullif(_dados->>'subcategoria2_id','')::uuid,
      nullif(_dados->>'colecao_id','')::uuid, nullif(_dados->>'subcolecao',''), nullif(_dados->>'semana',''),
      nullif(_dados->>'empresa_id','')::uuid, nullif(_dados->>'representante_id','')::uuid, nullif(_dados->>'ref_fornecedor',''),
      nullif(_dados->>'composicao',''), coalesce(_dados->'grade_proporcao','{}'::jsonb), coalesce((_dados->>'qtd_total')::int,0),
      nullif(_dados->>'foto_url',''), nullif(_dados->>'data_pedido','')::date, nullif(_dados->>'data_prevista','')::date, nullif(_dados->>'data_entrega','')::date,
      coalesce(nullif(_dados->>'moeda_compra',''),'RMB'), nullif(_dados->>'moeda_intermediaria',''),
      coalesce((_dados->>'valor_unitario_m1')::numeric,0), coalesce((_dados->>'cotacao_ref')::numeric,0),
      coalesce((_dados->>'peso_kg')::numeric,0), coalesce((_dados->>'transporte_m2')::numeric,0),
      coalesce((_dados->>'desconto_pct')::numeric,0), coalesce((_dados->>'cotacao_final')::numeric,0),
      nullif(_dados->>'markup_atacado','')::numeric, nullif(_dados->>'markup_varejo','')::numeric,
      v_tt,  -- [tamanho-em v1]
      v_cat_tecido, v_mat_aviamento,  -- [i3 v1]
      v_status,  -- [pa-linha v1]
      v_linha  -- [pa-linha-prod v1] linha_id do produto (chave ausente = v_linha nulo = sem linha)
    ) returning id into v_id;
  else
    update public.produtos_importados set
      nome = coalesce(v_nome, nome),
      -- ref: grava a manual digitada; se vier vazia, mantém a atual (não zera a REF existente).
      ref = coalesce(nullif(_dados->>'ref',''), ref),
      grupo_id = coalesce(v_grupo_id, grupo_id),
      categoria_id = coalesce(v_categoria_id, categoria_id),
      subcategoria1_id = nullif(_dados->>'subcategoria1_id','')::uuid,
      subcategoria2_id = nullif(_dados->>'subcategoria2_id','')::uuid,
      subcolecao = nullif(_dados->>'subcolecao',''),
      semana = nullif(_dados->>'semana',''),
      empresa_id = nullif(_dados->>'empresa_id','')::uuid,
      representante_id = nullif(_dados->>'representante_id','')::uuid,
      ref_fornecedor = nullif(_dados->>'ref_fornecedor',''),
      composicao = nullif(_dados->>'composicao',''),
      grade_proporcao = coalesce(_dados->'grade_proporcao', grade_proporcao),
      qtd_total = coalesce((_dados->>'qtd_total')::int, qtd_total),
      foto_url = nullif(_dados->>'foto_url',''),
      data_pedido = nullif(_dados->>'data_pedido','')::date,
      data_prevista = nullif(_dados->>'data_prevista','')::date,
      data_entrega = nullif(_dados->>'data_entrega','')::date,
      moeda_compra = coalesce(nullif(_dados->>'moeda_compra',''), moeda_compra),
      moeda_intermediaria = nullif(_dados->>'moeda_intermediaria',''),
      valor_unitario_m1 = coalesce((_dados->>'valor_unitario_m1')::numeric, valor_unitario_m1),
      cotacao_ref = coalesce((_dados->>'cotacao_ref')::numeric, cotacao_ref),
      peso_kg = coalesce((_dados->>'peso_kg')::numeric, peso_kg),
      transporte_m2 = coalesce((_dados->>'transporte_m2')::numeric, transporte_m2),
      desconto_pct = coalesce((_dados->>'desconto_pct')::numeric, desconto_pct),
      cotacao_final = coalesce((_dados->>'cotacao_final')::numeric, cotacao_final),
      markup_atacado = nullif(_dados->>'markup_atacado','')::numeric,
      markup_varejo = nullif(_dados->>'markup_varejo','')::numeric,
      tamanho_tipo = case when _dados ? 'tamanho_tipo' then v_tt else tamanho_tipo end,  -- [tamanho-em v1]
      categoria_tecido_id = case when _dados ? 'categoria_tecido_id' then v_cat_tecido else categoria_tecido_id end,  -- [i3 v1]
      material_aviamento_id = case when _dados ? 'material_aviamento_id' then v_mat_aviamento else material_aviamento_id end,  -- [i3 v1]
      status = case when _dados ? 'status' then v_status else status end,  -- [pa-linha v1]
      -- [pa-linha-prod v1] a Linha agora e tambem do PRODUTO (com ou sem card); chave ausente MANTEM (padrao `_dados ? 'chave'`).
      -- O UPDATE do card (abaixo) so roda DEPOIS deste: o gatilho de espelho modelo->produto ja encontra o valor igual e nao regrava.
      linha_id = case when _dados ? 'linha_id' then v_linha else linha_id end,
      updated_at = now()
    where id = _id and tenant_id = v_tenant
    returning id into v_id;
    if v_id is null then raise exception 'Produto não encontrado'; end if;
  end if;

  -- [leves L8, P-207 A + Q2] etapa de MERCADORIA (base vazia = mercadoria) com % > 0 e cotacao <= 0 nao converte (o landed
  -- a ignora e a parcela da OC sai 0 e e pulada): recusa - mas SO quando a compra tem valor (valor_unitario_m1 > 0, o valor
  -- JA gravado nesta transacao). Produto recem-criado/sem valor salva os outros campos sem a cotacao de referencia. Mesma
  -- regra na tela (erroCotacaoEtapas, src/lib/importado-etapas.ts) e na OC (_salvar_oc_importado_core). Frete com cotacao
  -- 0 segue valendo (= identidade, "deixe 1 se o frete ja esta em R$").
  select pi.modelo_id, coalesce(pi.valor_unitario_m1, 0) into v_modelo_id, v_vu_m1
    from public.produtos_importados pi where pi.id = v_id and pi.tenant_id = v_tenant;
  if v_vu_m1 > 0 and exists(select 1 from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) e
             where coalesce(nullif(e->>'base',''),'mercadoria') = 'mercadoria'
               and coalesce(nullif(e->>'percentual','')::numeric, 0) > 0
               and coalesce(nullif(e->>'cotacao','')::numeric, 0) <= 0) then
    raise exception 'Informe a cotacao da etapa de mercadoria (percentual maior que zero e cotacao zerada).' using errcode = 'P0001';
  end if;

  -- [pa-linha v1] Linha REFLEXIVA: so quando a chave vem em _dados e o produto tem card (v_modelo_id, lido acima); `IS DISTINCT FROM` =
  -- save sem mudanca de linha nao toca o card (o rev dele nao sobe, a trava da Integracao nao e acionada). A linha ja foi validada acima.
  if v_modelo_id is not null and _dados ? 'linha_id' then
    update public.modelos set linha_id = v_linha
     where id = v_modelo_id and tenant_id = v_tenant and linha_id is distinct from v_linha;
  end if;

  -- [integracao v1] D14/R1: o preço do Importado grava no SALVAR da tela, NESTA transação (a do _rev_base do wrapper).
  -- Preço FIXO no _dados = preço exato do canal e ZERA o markup dele; sem fixo, markup não-nulo LIMPA o fixo ("última
  -- edição manda", como a revenda — fix 2efa2ba); sem nenhum dos dois, o fixo fica (outros gravadores não mandam as chaves).
  -- ruling do controlador, G-migration fix 3 #J2 (P-91 A): a chave preco_atacado_fixo/preco_varejo_fixo PRESENTE com
  -- vazio/NULL (com o markup do canal TAMBÉM vazio/ausente) agora LIMPA o fixo — espelha exatamente o comportamento
  -- do Produto Acabado (o front chama salvar_precos_fixo_produto_acabado com _tocar_varejo=true incondicionalmente a
  -- cada blur que muda o valor exibido, inclusive apagar para vazio: novo=null !== atual dispara _tocar_varejo=true,
  -- _preco_varejo_fixo=null, que grava preco_varejo_fixo=NULL sem olhar o markup — ver ProdutoCard.tsx/
  -- useRevendaPlanejamento.ts). Antes, a chave presente-e-vazia caía no MESMO ramo de "chave ausente" (mantinha o
  -- valor atual, "else x.preco_varejo_fixo") quando o markup também estava vazio — "apagar o Valor" no Importado
  -- não apagava o fixo (D14 do parecer, nuance aceita como bug pelo dono na P-91). Regra final (3 casos, na MESMA
  -- ORDEM de prioridade do código original — fixo primeiro): (1) chave do fixo PRESENTE com número → grava o fixo
  -- exato e zera o markup do canal (prioridade sobre um markup que porventura venha junto no mesmo payload — R1,
  -- "o SALVAR grava o fixo exato e zera o markup"); (2) senão, chave do fixo PRESENTE mas vazia/NULL → NOVO (J2):
  -- limpa o fixo (NULL); o markup do canal só é setado se a chave dele TAMBÉM vier presente com número, senão fica
  -- como estava; (3) chave do fixo AUSENTE e markup do canal PRESENTE e não-vazio → limpa o fixo (NULL) e grava o
  -- markup — "última edição manda" original, preservado byte a byte (era o ÚNICO jeito de limpar o fixo antes do
  -- J2); (4) nenhuma das duas chaves presentes/preenchidas → nada muda (outros gravadores não mandam as chaves).
  if coalesce(nullif(_dados->>'preco_atacado_fixo','')::numeric, 1) <= 0
     or coalesce(nullif(_dados->>'preco_varejo_fixo','')::numeric, 1) <= 0 then
    raise exception 'O preço precisa ser maior que zero.' using errcode = 'P0001';
  end if;
  update public.produtos_importados p
     set preco_atacado_fixo = n.af, markup_atacado = n.am, preco_varejo_fixo = n.vf, markup_varejo = n.vm
    from (select
            case when _dados ? 'preco_atacado_fixo' then nullif(_dados->>'preco_atacado_fixo','')::numeric
                 when nullif(_dados->>'markup_atacado','') is not null then null
                 else x.preco_atacado_fixo end as af,
            case when _dados ? 'preco_atacado_fixo' and nullif(_dados->>'preco_atacado_fixo','') is not null then null
                 when _dados ? 'preco_atacado_fixo' then coalesce(nullif(_dados->>'markup_atacado','')::numeric, x.markup_atacado)
                 when nullif(_dados->>'markup_atacado','') is not null then nullif(_dados->>'markup_atacado','')::numeric
                 else x.markup_atacado end as am,
            case when _dados ? 'preco_varejo_fixo' then nullif(_dados->>'preco_varejo_fixo','')::numeric
                 when nullif(_dados->>'markup_varejo','') is not null then null
                 else x.preco_varejo_fixo end as vf,
            case when _dados ? 'preco_varejo_fixo' and nullif(_dados->>'preco_varejo_fixo','') is not null then null
                 when _dados ? 'preco_varejo_fixo' then coalesce(nullif(_dados->>'markup_varejo','')::numeric, x.markup_varejo)
                 when nullif(_dados->>'markup_varejo','') is not null then nullif(_dados->>'markup_varejo','')::numeric
                 else x.markup_varejo end as vm
            from public.produtos_importados x where x.id = v_id) n
   where p.id = v_id
     and (p.preco_atacado_fixo, p.markup_atacado, p.preco_varejo_fixo, p.markup_varejo) is distinct from (n.af, n.am, n.vf, n.vm);

  -- [leves L8, sku #22] ordens das variantes ANTES deste save (a grade cor x tamanho do card espelho mora em
  -- modelo_grades com variante_numero = ordem).
  select coalesce(array_agg(piv.ordem), '{}'::int[]) into v_ordens_antes
    from public.produto_importado_variantes piv where piv.produto_importado_id = v_id;

  -- Variantes: estado completo (apaga e reinsere pela ordem recebida).
  delete from public.produto_importado_variantes where produto_importado_id = v_id;
  for rec in select * from jsonb_array_elements(coalesce(_variantes,'[]'::jsonb)) loop
    insert into public.produto_importado_variantes (tenant_id, produto_importado_id, ordem, cor_id, cor_apelido_id, peso, qtd)
    values (v_tenant, v_id, coalesce((rec->>'ordem')::int, 0),
      nullif(rec->>'cor_id','')::uuid, nullif(rec->>'cor_apelido_id','')::uuid,
      coalesce((rec->>'peso')::numeric,0), coalesce((rec->>'qtd')::int,0));
  end loop;

  -- [leves L8, sku #22] a variante que SAIU neste save leva junto a grade dela no card espelho (mesma regra da revenda,
  -- _salvar_produto_acabado_core): so as ordens que existiam antes e nao vieram agora; card da MESMA loja. Produto travado
  -- pela Integracao ja recusa mudar variantes (trg_zz_integracao_trava_var).
  if v_modelo_id is not null and cardinality(v_ordens_antes) > 0
     and exists (select 1 from public.modelos m where m.id = v_modelo_id and m.tenant_id = v_tenant) then
    delete from public.modelo_grades g
     where g.modelo_id = v_modelo_id
       and g.variante_numero = any (v_ordens_antes)
       and not exists (select 1 from jsonb_array_elements(coalesce(_variantes,'[]'::jsonb)) e
                        where coalesce((e->>'ordem')::int, 0) = g.variante_numero);
  end if;

  -- Etapas: estado completo.
  delete from public.produto_importado_etapas where produto_importado_id = v_id;
  for rec in select * from jsonb_array_elements(coalesce(_etapas,'[]'::jsonb)) loop
    insert into public.produto_importado_etapas (tenant_id, produto_importado_id, ordem, rotulo, base, percentual, data_vencimento, cotacao)
    values (v_tenant, v_id, coalesce((rec->>'ordem')::int,0), nullif(rec->>'rotulo',''),
      coalesce(nullif(rec->>'base',''),'mercadoria'), coalesce((rec->>'percentual')::numeric,0),
      nullif(rec->>'data_vencimento','')::date, coalesce((rec->>'cotacao')::numeric,0));
  end loop;

  perform public._imp_recomputar_precos_modelo(v_id);
  return v_id;
end $function$;

-- Pos-condicao: as 2 _core existem, sao DEFINER e sem EXECUTE para PUBLIC/anon/authenticated; os 6 md5 mudaram; wrappers/receber/I3 no lugar.
DO $pos$
DECLARE
  f text;
  v_src text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public._pa_recomputar_precos_modelo_core(uuid,boolean)', 'public._imp_recomputar_precos_modelo_core(uuid,boolean)'] LOOP
    IF to_regprocedure(f) IS NULL THEN
      RAISE EXCEPTION 'fechamento 11.4: funcao % ausente', f USING ERRCODE = 'P0001';
    END IF;
    IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'fechamento 11.4: % deveria ser SECURITY DEFINER', f USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('authenticated', f, 'EXECUTE')
       OR has_function_privilege('anon', f, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE p.oid = f::regprocedure AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
      RAISE EXCEPTION 'fechamento 11.4: % nao deveria ter EXECUTE para PUBLIC/anon/authenticated', f USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF md5(pg_get_functiondef('public._pa_recomputar_precos_modelo(uuid)'::regprocedure)) = '5ab86f9ef7abd8f11310da804aa6eb4b'
     OR md5(pg_get_functiondef('public._imp_recomputar_precos_modelo(uuid)'::regprocedure)) = '1c525cb7ab309240c6fec182f59d58a8'
     OR md5(pg_get_functiondef('public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)'::regprocedure)) = '125a50b41e8524e0a849bb5b26a5013f'
     OR md5(pg_get_functiondef('public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)'::regprocedure)) = '126d86fc9a651d3694383760362c394d'
     OR md5(pg_get_functiondef('public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)'::regprocedure)) = '64844765b895edd0c91cc244731e9c86'
     OR md5(pg_get_functiondef('public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)'::regprocedure)) = '5db888613817d168285c2dc9f411ee91' THEN
    RAISE EXCEPTION 'fechamento 11.4: alguma funcao redefinida ficou com o md5 de antes (CREATE OR REPLACE nao aplicou)' USING ERRCODE = 'P0001';
  END IF;
  -- wrappers: so delegam com false; receber: delegam com true; I3: barra de custo condicional.
  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public._pa_recomputar_precos_modelo(uuid)'::regprocedure;
  IF v_src !~ '_pa_recomputar_precos_modelo_core\(_produto_id, false\)' THEN
    RAISE EXCEPTION 'fechamento 11.4: wrapper _pa_ nao delega com false' USING ERRCODE = 'P0001';
  END IF;
  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public._imp_recomputar_precos_modelo(uuid)'::regprocedure;
  IF v_src !~ '_imp_recomputar_precos_modelo_core\(_produto_id, false\)' THEN
    RAISE EXCEPTION 'fechamento 11.4: wrapper _imp_ nao delega com false' USING ERRCODE = 'P0001';
  END IF;
  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)'::regprocedure;
  IF v_src !~* '_pa_recomputar_precos_modelo_core\(v_produto\.id, true\)' THEN
    RAISE EXCEPTION 'fechamento 11.4: _receber_oc_p_acabado_core nao passa true' USING ERRCODE = 'P0001';
  END IF;
  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)'::regprocedure;
  IF v_src !~* '_pa_recomputar_precos_modelo_core\(v_produto\.id, true\)' THEN
    RAISE EXCEPTION 'fechamento 11.4: _receber_item_oc_p_acabado_core nao passa true' USING ERRCODE = 'P0001';
  END IF;
  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)'::regprocedure;
  IF v_src !~* '_imp_recomputar_precos_modelo_core\(v_produto\.id, true\)' THEN
    RAISE EXCEPTION 'fechamento 11.4: _receber_item_oc_importado_core nao passa true' USING ERRCODE = 'P0001';
  END IF;
  SELECT prosrc INTO v_src FROM pg_proc WHERE oid = 'public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)'::regprocedure;
  IF v_src !~ 'if v_muda_custo then\s+perform public\._custo_fechado_barra\(v_mdl, true\);' THEN
    RAISE EXCEPTION 'fechamento 11.4: I3 - barra de custo do importado nao ficou condicional' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM regexp_matches(v_src, '_custo_fechado_barra\(v_mdl, true\)', 'g')) <> 1 THEN
    RAISE EXCEPTION 'fechamento 11.4: I3 - deveria restar exatamente 1 _custo_fechado_barra(v_mdl,true) no importado' USING ERRCODE = 'P0001';
  END IF;
END $pos$;

COMMIT;
