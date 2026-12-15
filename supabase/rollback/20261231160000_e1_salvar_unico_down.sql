-- Inverso de supabase/migrations/20261231160000_e1_salvar_unico.sql (E1 T4: Salvar unico do Plan. Tecido + aplicar antigo na regra do banco).
-- GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b4.py (nunca editar a mao).
-- O que faz: devolve o texto de ANTES dos 4 cores (md5 na lista abaixo) e DROPa as 4 funcoes novas (as que chamam outras primeiro). Nenhum dado, tabela ou coluna: nada a perder; o que o
-- Salvar unico ja gravou nos cards (BOM, grade, cores que sairam por "0 = x", proporcao) FICA nos dados.
-- Guarda: cada core tem de estar no DEPOIS da ida (ou ja no ANTES = idempotente) e cada nova ausente ou no DEPOIS; qualquer outro texto = P0001 e1b4_down, nada muda. Estado misto (so parte
-- voltada) e aceito: termina o que falta.
-- Trava: SO catalogo (CREATE OR REPLACE + DROP FUNCTION; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- ORDEM (LIFO): SITE PRIMEIRO (o site da T9 chama salvar_plan_tecido_cards); depois os _down das migrations SEGUINTES da frente (180000 -> 170000); este vem ANTES do _down da 150000 e
-- do da 140000 (o da 140000 recusa enquanto _e1_card_ligar_forros nao for o texto dela).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._plan_tecido_gravar_bom_core(uuid,jsonb)', '697a00b7f2bfc6083a08c315124a7f2b', '965423c2f5d834f68510e6fdd0046584'),
      ('public._plan_tecido_aplicar_ao_modelo_core(uuid,jsonb,boolean)', 'b054524c2bd6cb6b9c538f889a9c5ae9', 'aa6d1139c016582b1d6a68c97a133847'),
      ('public._plan_tecido_criar_card_core(uuid,uuid,jsonb)', '5814a5907981617a1b7c731941177143', 'ff6afba7f35eb10adf35764faac8587e'),
      ('public._e1_card_ligar_forros(uuid)', '7d24eb5bea1409b26673ba49bc16655f', '03dc4c21e20a586d4aeee609e067bad4')
    ) AS f(sig, antes, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NULL OR v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'e1b4_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_card_vinculos_oc(uuid,uuid)', 'ec04589c82b602d7a4819827d4c0f562'),
      ('public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)', '01acde33252b9c3a0d8e770c2bb3ae31'),
      ('public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)', '4a754af6dc312728f812c27e409d6070'),
      ('public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)', '0c73eaa77e731f0d92eec26795dace48')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v <> r.depois THEN
      RAISE EXCEPTION 'e1b4_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._plan_tecido_gravar_bom_core(_modelo uuid, _materiais jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m jsonb; v jsonb; v_mt uuid; v_num int; v_tipo text;
  v_comp_antes jsonb; v_t1_ids uuid[];
  v_consumo_antes jsonb; v_loss_antes jsonb;  -- [Task 3] consumo/loss do BOM por tipo|numero ANTES do delete (preserva se o payload nao traz)
  v_consumo numeric; v_loss numeric;
begin
  -- [BLINDAGEM 1] snapshot do ESTADO ANTERIOR do BOM (no-op se o modelo ainda não tem BOM — Criar card)
  perform public._modelo_bom_snapshot(_modelo, 'aplicar');

  -- [Distribuição por produto, 20261006100000] "atende a" = casar variantes (R3): o casamento que o BOM já tinha
  -- (complementa_variante_ids) é guardado ANTES do delete — payload SEM a chave o PRESERVA (antes ele sumia em
  -- silêncio a cada aplicar). Com a chave, só entram ids de variante REAL do Tecido 1 deste mesmo payload.
  select coalesce(jsonb_object_agg(mt.tipo || '|' || mt.numero || '|' || mtv.variante_tecido_id::text,
                                   to_jsonb(mtv.complementa_variante_ids)), '{}'::jsonb)
    into v_comp_antes
  from modelo_tecido_variantes mtv
  join modelo_tecidos mt on mt.id = mtv.modelo_tecido_id
  where mt.modelo_id = _modelo and mt.tipo in ('tecido','forro')
    and mtv.variante_tecido_id is not null and mtv.complementa_variante_ids is not null;
  select coalesce(array_agg(distinct (v2->>'variante_tecido_id')::uuid), '{}'::uuid[])
    into v_t1_ids
  from jsonb_array_elements(coalesce(_materiais, '[]'::jsonb)) m2
  cross join lateral jsonb_array_elements(coalesce(m2->'variantes', '[]'::jsonb)) v2
  where coalesce(nullif(m2->>'tipo',''), 'tecido') = 'tecido' and coalesce((m2->>'numero')::int, 1) = 1
    and nullif(m2->>'artigo_id','') is not null and nullif(v2->>'variante_tecido_id','') is not null;

  -- [Consumo CAD zerado - Task 3] consumo/loss ANTERIORES por tipo|numero (mesmo padrao do v_comp_antes): payload SEM
  -- consumo (chave ausente ou nula) PRESERVA o que o BOM ja tinha (o Plan. Tecido pode nao trazer consumo - nao apaga o BOM).
  select coalesce(jsonb_object_agg(mt.tipo || '|' || mt.numero, mt.consumo), '{}'::jsonb),
         coalesce(jsonb_object_agg(mt.tipo || '|' || mt.numero, mt.loss_percent), '{}'::jsonb)
    into v_consumo_antes, v_loss_antes
  from modelo_tecidos mt
  where mt.modelo_id = _modelo and mt.tipo in ('tecido','forro');

  -- limpa só tecido/forro (entretela e demais tipos ficam intactos) + a grade planejada
  delete from modelo_tecido_variantes where modelo_tecido_id in (
    select id from modelo_tecidos where modelo_id = _modelo and tipo in ('tecido','forro'));
  delete from modelo_tecidos where modelo_id = _modelo and tipo in ('tecido','forro');
  delete from modelo_grades where modelo_id = _modelo;

  for m in select * from jsonb_array_elements(coalesce(_materiais, '[]'::jsonb)) loop
    if nullif(m->>'artigo_id','') is null then continue; end if;
    v_num := coalesce((m->>'numero')::int, 1);
    v_tipo := coalesce(nullif(m->>'tipo',''), 'tecido');
    if v_tipo not in ('tecido','forro') then continue; end if;
    -- consumo/loss: valor do payload MANDA (inclusive 0 explicito); chave ausente/nula PRESERVA o anterior (ou 0 se nao havia)
    if m ? 'consumo' and (m->>'consumo') is not null then
      v_consumo := coalesce((m->>'consumo')::numeric, 0);
    else
      v_consumo := coalesce((v_consumo_antes ->> (v_tipo || '|' || v_num))::numeric, 0);
    end if;
    if m ? 'loss_percent' and (m->>'loss_percent') is not null then
      v_loss := coalesce((m->>'loss_percent')::numeric, 0);
    else
      v_loss := coalesce((v_loss_antes ->> (v_tipo || '|' || v_num))::numeric, 0);
    end if;
    insert into modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent)
    values (_modelo, (m->>'artigo_id')::uuid, v_num, v_tipo, v_consumo, v_loss)
    returning id into v_mt;
    for v in select * from jsonb_array_elements(coalesce(m->'variantes', '[]'::jsonb)) loop
      if nullif(v->>'variante_tecido_id','') is null then continue; end if;
      insert into modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador, complementa_variante_ids)
      values (v_mt, (v->>'variante_tecido_id')::uuid, coalesce((v->>'ordem')::int, 1),
              coalesce((v->>'multiplicador')::numeric, 1),
              case
                when v_tipo = 'tecido' and v_num = 1 then null   -- o Tecido 1 é a âncora: nunca casa
                when v ? 'complementa_variante_ids' then (
                  select nullif(array_agg(distinct x.id), '{}'::uuid[])
                  from (select (e.val)::uuid as id
                          from jsonb_array_elements_text(
                                 case when jsonb_typeof(v->'complementa_variante_ids') = 'array'
                                      then v->'complementa_variante_ids' else '[]'::jsonb end) as e(val)
                         where e.val ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') x
                  where x.id = any(v_t1_ids))
                else (   -- chave ausente: PRESERVA o casamento anterior, SÓ com cores que seguem no Tecido 1 (PR13)
                  select nullif(array_agg(distinct x.id), '{}'::uuid[])
                  from (select (e.val)::uuid as id
                          from jsonb_array_elements_text(v_comp_antes -> (v_tipo || '|' || v_num || '|' || (v->>'variante_tecido_id'))) as e(val)) x
                  where x.id = any(v_t1_ids))
              end);
      if v_tipo = 'tecido' and v_num = 1 then
        insert into modelo_grades (modelo_id, variante_numero, grades, grade_total)
        values (_modelo, coalesce((v->>'ordem')::int, 1),
                coalesce(v->'grades', '{}'::jsonb), coalesce((v->>'grade_total')::int, 0));
      end if;
    end loop;
  end loop;

  -- snapshot do Planejamento (tecidos_planejados) sempre consistente com o BOM real
  update modelos set tecidos_planejados = coalesce((
    select array_agg(distinct artigo_id) from modelo_tecidos
    where modelo_id = _modelo and tipo = 'tecido' and artigo_id is not null), '{}'::uuid[])
  where id = _modelo;
end $function$;

CREATE OR REPLACE FUNCTION public._plan_tecido_aplicar_ao_modelo_core(_slot_id uuid, _materiais jsonb, _confirmar_sobrescrita boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_modelo uuid; v_tenant uuid; v_lancado boolean; v_enviado boolean;
  v_ocs uuid[];
  rec record;
  v_grade_total numeric;
  v_need numeric;
  v_cur_var_count int;
  v_new_var_count int;
  v_cur_grade_filled boolean;
  v_new_grade_filled boolean;
begin
  select modelo_id, tenant_id into v_modelo, v_tenant from plan_tecido_slots where id = _slot_id;
  if v_tenant is null or v_tenant is distinct from public.get_user_tenant_id() then
    raise exception 'Sem permissão sobre este item.' using errcode = '42501';
  end if;
  if v_modelo is null then
    raise exception 'Este item não está ligado a um modelo. Crie o card antes de aplicar.' using errcode = 'P0001';
  end if;
  select lancado, enviado_cad into v_lancado, v_enviado from modelos where id = v_modelo;
  if coalesce(v_lancado, false) then
    raise exception 'Modelo já lançado — não é possível alterar o BOM.' using errcode = '42501';
  end if;
  -- [GATE bug #9] pós-explosão: o BOM já foi explodido pelo CAD → o card não pode reescrevê-lo.
  -- Ajustes seguem pelo Desenvolvimento/CAD (destravar lá). Trava server-side (o front também desabilita).
  if coalesce(v_enviado, false) then
    raise exception 'Modelo já enviado à Explosão — edição de tecido pelo card bloqueada. Ajuste pelo Desenvolvimento/CAD.' using errcode = '42501';
  end if;

  -- [BLINDAGEM 2] guarda vazio-sobre-preenchido: aplicar rescreve tecido/forro+grade do modelo.
  -- Se o payload esvaziaria variantes hoje existentes (ou zeraria a grade preenchida), exige
  -- _confirmar_sobrescrita. hint estável 'plan_tecido_sobrescrita' → front abre AlertDialog.
  if not _confirmar_sobrescrita then
    select count(*) into v_cur_var_count
    from modelo_tecido_variantes mtv
    join modelo_tecidos mt on mt.id = mtv.modelo_tecido_id
    where mt.modelo_id = v_modelo and mt.tipo in ('tecido','forro');

    select count(*) into v_new_var_count
    from jsonb_array_elements(coalesce(_materiais,'[]'::jsonb)) m
    cross join lateral jsonb_array_elements(coalesce(m->'variantes','[]'::jsonb)) v
    where coalesce(nullif(m->>'tipo',''),'tecido') in ('tecido','forro')
      and nullif(v->>'variante_tecido_id','') is not null;

    select exists(select 1 from modelo_grades where modelo_id = v_modelo and coalesce(grade_total,0) > 0)
      into v_cur_grade_filled;

    select exists(
      select 1 from jsonb_array_elements(coalesce(_materiais,'[]'::jsonb)) m
      cross join lateral jsonb_array_elements(coalesce(m->'variantes','[]'::jsonb)) v
      where coalesce(nullif(m->>'tipo',''),'tecido') = 'tecido'
        and coalesce((m->>'numero')::int,1) = 1
        and coalesce((v->>'grade_total')::numeric,0) > 0
    ) into v_new_grade_filled;

    if v_cur_var_count > 0 and v_new_var_count = 0 then
      raise exception 'Aplicar apagaria % cor(es) já cadastrada(s) no modelo — confirme para prosseguir.', v_cur_var_count
        using errcode = 'P0001', hint = 'plan_tecido_sobrescrita';
    elsif v_cur_grade_filled and not v_new_grade_filled then
      raise exception 'Aplicar zeraria a grade já preenchida do modelo — confirme para prosseguir.'
        using errcode = 'P0001', hint = 'plan_tecido_sobrescrita';
    end if;
  end if;

  perform public._plan_tecido_gravar_bom_core(v_modelo, _materiais);

  -- aplica também a PROPORÇÃO do plano (senão só a grade mudava, não a proporção do modelo)
  update modelos m set proporcoes = sl.proporcoes
    from plan_tecido_slots sl
    where sl.id = _slot_id and m.id = v_modelo
      and sl.proporcoes is not null and jsonb_typeof(sl.proporcoes) = 'object' and sl.proporcoes <> '{}'::jsonb;

  -- PROPAGA a(s) OC(s) do plano p/ o vínculo do Dev (só quando o plano especifica OC).
  select array_agg(oc_tecido_id) into v_ocs from plan_tecido_slot_oc where slot_id = _slot_id;
  if v_ocs is not null and array_length(v_ocs, 1) > 0 then
    -- Reescreve SÓ as variantes que as OCs do plano cobrem (mesma variante existe em item de v_ocs).
    -- Preserva vínculos de variantes que o plano NÃO cobre (ex.: forro em OC separada).
    delete from modelo_tecido_oc_links l
      where l.modelo_id = v_modelo and l.tipo in ('tecido','forro')
        and exists (
          select 1 from public.ocs_tecido_itens it
          where it.oc_tecido_id = any(v_ocs) and it.variante_tecido_id = l.variante_tecido_id
        );

    for rec in
      select mt.tipo, mt.numero, mt.consumo, mt.loss_percent,
             mtv.ordem, mtv.variante_tecido_id, mtv.multiplicador
      from modelo_tecidos mt
      join modelo_tecido_variantes mtv on mtv.modelo_tecido_id = mt.id
      where mt.modelo_id = v_modelo and mt.tipo in ('tecido','forro')
    loop
      v_grade_total := coalesce(
        (select mg.grade_total from modelo_grades mg
          where mg.modelo_id = v_modelo and mg.variante_numero = rec.ordem), 0);
      v_need := coalesce(rec.consumo, 0)
              * (1 + coalesce(rec.loss_percent, 0) / 100.0)
              * v_grade_total
              * coalesce(rec.multiplicador, 1);

      insert into modelo_tecido_oc_links
        (tenant_id, modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id, quantidade_m, prioridade)
      select v_tenant, v_modelo, rec.tipo, rec.numero, rec.ordem, rec.variante_tecido_id,
             a.item_id, a.q, a.rn
      from (
        with cand as (
          -- renumera 1..n APÓS filtrar às OCs do slot (o ord do array inteiro pularia números)
          select item_id, saldo, row_number() over (order by ord) as rn
          from (
            select (e->>'oc_tecido_item_id')::uuid as item_id,
                   greatest(0, coalesce((e->>'disponivel_m')::numeric, 0)) as saldo,
                   ord
            from jsonb_array_elements(public.ocs_disponiveis_variante(rec.variante_tecido_id, v_modelo))
                   with ordinality as t(e, ord)
            where exists (
              select 1 from public.ocs_tecido_itens it
              where it.id = (e->>'oc_tecido_item_id')::uuid and it.oc_tecido_id = any(v_ocs)
            )
          ) s
        ),
        cum as (
          select item_id, saldo, rn,
                 coalesce(sum(saldo) over (order by rn rows between unbounded preceding and 1 preceding), 0) as prev
          from cand
        )
        select item_id, rn,
               round(greatest(0, least(saldo, v_need - prev))::numeric, 2) as q
        from cum
        -- só itens que recebem alocação (q>0); garante ≥1 vínculo (o 1º) p/ a OC aparecer
        -- selecionada mesmo com necessidade 0. Evita vínculos q=0 excedentes (reserva fantasma).
        where greatest(0, least(saldo, v_need - prev)) > 0 or rn = 1
      ) a;
    end loop;
  end if;

  return v_modelo;
end $function$;

CREATE OR REPLACE FUNCTION public._plan_tecido_criar_card_core(_tenant uuid, _colecao_id uuid, _slot jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_mid uuid; v_mes uuid; v_ano uuid; v_sub text;
  v_tt text;  -- [tamanho-em v1]
begin
  if (select tenant_id from colecoes where id = _colecao_id) is distinct from _tenant then
    raise exception 'Coleção de outra loja.' using errcode = '42501';
  end if;
  select mes_id, ano_id into v_mes, v_ano from colecoes where id = _colecao_id;
  v_sub := nullif(_slot->>'subcolecao_nome','');
  if v_sub is null and nullif(_slot->>'subcolecao_id','') is not null then
    select nome into v_sub from colecao_subcolecoes where id = (_slot->>'subcolecao_id')::uuid and tenant_id = _tenant;
  end if;

  -- [tamanho-em v1] "Tamanho em" do card = o da VAGA SALVA (P-119 A); sem vaga salva com valor, o do payload
  -- (validado); senão Letra.
  v_tt := nullif(_slot->>'tamanho_tipo', '');
  if v_tt is not null and v_tt not in ('letra', 'numero') then
    raise exception 'tamanho_tipo invalido: use letra ou numero' using errcode = 'P0001';
  end if;
  if nullif(_slot->>'slot_id','') is not null then
    v_tt := coalesce((select sl.tamanho_tipo from plan_tecido_slots sl
                       where sl.id = (_slot->>'slot_id')::uuid and sl.tenant_id = _tenant), v_tt);
  end if;

  insert into modelos (tenant_id, nome, colecao_id, subcolecao, linha_id, categoria_principal_id,
                       mes_id, ano_id, preco_venda, custo_terceirizados_previsto, custo_simulado,
                       origem, status_planejamento, mix_id, tamanho_tipo)
  values (_tenant,
          coalesce(nullif(_slot->>'nome',''), nullif(_slot->>'ref',''), 'Novo modelo (Plan. Tecido)'),
          _colecao_id, v_sub,
          nullif(_slot->>'linha_id','')::uuid, nullif(_slot->>'categoria_id','')::uuid,
          v_mes, v_ano,
          nullif(_slot->>'preco_venda','')::numeric,
          coalesce(nullif(_slot->>'custo_terceirizados_previsto','')::numeric, 0),
          coalesce(_slot->'custo_simulado', '{}'::jsonb),
          'interno', 'em_planejamento',
          nullif(_slot->>'mix_id','')::uuid,   -- herda o mix reservado pela vaga (decisão 9)
          coalesce(v_tt, 'letra'))  -- [tamanho-em v1]
  returning id into v_mid;

  perform public._plan_tecido_gravar_bom_core(v_mid, _slot->'materiais');

  -- [urg R2] insumos padrao da loja (P-306 B): o card interno novo nasce com a lista da Config da Loja na secao Insumos
  -- (re-validada; nunca derruba a criacao - ver _insumos_padrao_aplicar).
  perform public._insumos_padrao_aplicar(v_mid);

  -- [G4] migra referências do slot (se houver) para o modelo recém-criado.
  update modelos set fotos_referencia = fotos_referencia || (
    select coalesce(array_agg(t.x),'{}') from jsonb_array_elements_text(coalesce(_slot->'referencia_paths','[]'::jsonb)) t(x)
  ) where id = v_mid and jsonb_array_length(coalesce(_slot->'referencia_paths','[]'::jsonb)) > 0;

  -- vincula o slot do plano ao modelo criado (persistente; some o botão "Criar card")
  if nullif(_slot->>'slot_id','') is not null then
    update plan_tecido_slots set modelo_id = v_mid, tamanho_tipo = null  -- [tamanho-em v1] com card, a vaga fica NULL
    where id = (_slot->>'slot_id')::uuid and tenant_id = _tenant;
  end if;

  return v_mid;
end $function$;

CREATE OR REPLACE FUNCTION public._e1_card_ligar_forros(_modelo uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_origem text;
  v_t1 jsonb;
  v_bloco jsonb;
  v_res jsonb;
  b record;
  r record;
  v_lista uuid[];
BEGIN
  -- R5b: LIGACAO do forro/Tecido 2... no CARD. Para cada cor de bloco FORA do Tecido 1 que ainda NAO tem `complementa_variante_ids` (NULL ou lista vazia), grava a
  -- ligacao que o "atende a" AUTOMATICO daria (mesma cor base, SO cores reais do Tecido 1; espelho de atendimentoDoBloco = _e1_atende_auto). Lista a mao
  -- (nao vazia) fica INTOCADA e reivindica as cores do T1 que escolheu ANTES do automatico; cor sem par fica NULL (Ponto 2: o plano mantem o pc dele).
  -- Escreve SO em modelo_tecido_variantes e so o que muda (IS DISTINCT FROM). So card interno. Quem chama: os 3 cores de BOM (que ja decidiram "nao
  -- travado") e a correcao; a derivacao do plano NAO a chama (R5b: modelo_tecidos/modelo_tecido_variantes tem trg_aab_custo_fechado).
  SELECT m.origem INTO v_origem FROM public.modelos m WHERE m.id = _modelo;
  IF NOT FOUND OR coalesce(v_origem, 'interno') <> 'interno' THEN
    RETURN;
  END IF;
  -- Tecido 1 do card (tipo 'tecido' nr 1), na ordem; k = id da variante de tecido (e o que a lista `complementa_variante_ids` guarda).
  SELECT coalesce(jsonb_agg(jsonb_build_object('k', mtv.variante_tecido_id::text, 'cor_id', vt.cor_id, 'cor_apelido_id', vt.cor_apelido_id)
                           ORDER BY mtv.ordem, mtv.id), '[]'::jsonb)
    INTO v_t1
    FROM public.modelo_tecidos mt
    JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
    LEFT JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
   WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id IS NOT NULL;
  IF jsonb_array_length(v_t1) = 0 THEN
    RETURN;
  END IF;
  -- cada bloco fora do T1 (tecido nr >= 2, forro, entretela): as cores dele na ordem (k = id da LINHA, unico), com a lista a mao quando existe
  FOR b IN
    SELECT mt.id
      FROM public.modelo_tecidos mt
     WHERE mt.modelo_id = _modelo AND NOT (mt.tipo = 'tecido' AND mt.numero = 1)
     ORDER BY mt.numero, mt.tipo, mt.id
  LOOP
    SELECT coalesce(jsonb_agg(jsonb_build_object('k', mtv.id::text, 'cor_id', vt.cor_id,
                                                 'atende', CASE WHEN coalesce(cardinality(mtv.complementa_variante_ids), 0) > 0 THEN to_jsonb(mtv.complementa_variante_ids) END)
                              ORDER BY mtv.ordem, mtv.id), '[]'::jsonb)
      INTO v_bloco
      FROM public.modelo_tecido_variantes mtv
      LEFT JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
     WHERE mtv.modelo_tecido_id = b.id;
    v_res := public._e1_atende_auto(v_t1, v_bloco);
    FOR r IN
      SELECT mtv.id, mtv.complementa_variante_ids AS atual
        FROM public.modelo_tecido_variantes mtv
       WHERE mtv.modelo_tecido_id = b.id AND coalesce(cardinality(mtv.complementa_variante_ids), 0) = 0
    LOOP
      SELECT array_agg(x.v::uuid ORDER BY x.n) INTO v_lista
        FROM jsonb_array_elements_text(coalesce(v_res -> r.id::text, '[]'::jsonb)) WITH ORDINALITY AS x(v, n);
      IF v_lista IS NOT NULL AND r.atual IS DISTINCT FROM v_lista THEN
        UPDATE public.modelo_tecido_variantes SET complementa_variante_ids = v_lista WHERE id = r.id;
      END IF;
    END LOOP;
  END LOOP;
END
$function$;

DROP FUNCTION IF EXISTS public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb);
DROP FUNCTION IF EXISTS public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb);
DROP FUNCTION IF EXISTS public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid);
DROP FUNCTION IF EXISTS public._e1_card_vinculos_oc(uuid,uuid);

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._plan_tecido_gravar_bom_core(uuid,jsonb)', '697a00b7f2bfc6083a08c315124a7f2b', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
      ('public._plan_tecido_aplicar_ao_modelo_core(uuid,jsonb,boolean)', 'b054524c2bd6cb6b9c538f889a9c5ae9', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
      ('public._plan_tecido_criar_card_core(uuid,uuid,jsonb)', '5814a5907981617a1b7c731941177143', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]),
      ('public._e1_card_ligar_forros(uuid)', '7d24eb5bea1409b26673ba49bc16655f', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[])
    ) AS f(sig, md5esp, acl)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'e1b4_down: pos-condicao falhou em % (esperado %)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND coalesce((SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a), ARRAY[]::text[]) = r.acl
         AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']
    ) THEN
      RAISE EXCEPTION 'e1b4_down: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['public._e1_card_vinculos_oc(uuid,uuid)', 'public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)', 'public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)', 'public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)']) AS s WHERE to_regprocedure(s) IS NOT NULL) THEN
    RAISE EXCEPTION 'e1b4_down: pos-condicao falhou (alguma das 4 funcoes novas ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
