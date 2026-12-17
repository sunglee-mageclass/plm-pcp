-- E1 / Debugger O-1 (Deploy A): o "Replicar card(s)" do Plan. Tecido NAO reaproveita mais a vaga SEM card que tem DADOS DA PESSOA. Achado do Debugger (NAV-2, O-1): a RPC escolhia a 1a vaga sem card
-- do bucket por slot_index e APAGAVA os materiais dela (delete from plan_tecido_materiais) antes de copiar os do original - o plano que a pessoa digitou na vaga (tecido, cor, pecas e, desde o
-- Ruling 75, a CONFIRMACAO da sobra, auditada) sumia. Criterio vindo de 20260903120000_plan_tecido_replicar_cards (`sl.modelo_id is null order by sl.slot_index limit 1`), mantido pela 20261231176000.
-- O QUE FAZ (1 CREATE OR REPLACE; nenhum objeto novo, nenhum dado muda): em public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer) a escolha da vaga ganha
--   `and not (<a vaga tem dado da pessoa>)`. Dado da pessoa = QUALQUER um de: material do plano (plan_tecido_materiais), vinculo de OC (plan_tecido_slot_oc), nome nao vazio, preco_venda, categoria,
--   categoria do tecido, proporcao (objeto nao vazio), custo simulado (objeto nao vazio), custo de terceirizados diferente de 0, custos adicionais (lista nao vazia), referencias (fotos), familia
--   (mix_id), "Tamanho em" (tamanho_tipo) ou status diferente de 'pendente' (reprovada). Espelha a regra do cliente para "vaga com dados" (engine.ts, slotOrfaoTemDados) menos a flag inerte de
--   estoque (usar_estoque); diferencas conscientes: custo_simulado vazio ({}) conta como SEM dado (o cliente conta qualquer valor nao nulo; hoje nenhuma vaga tem {} na copia) e status 'reprovado' conta
--   como dado (decisao da pessoa). A vaga VAZIA continua sendo reaproveitada (a 1a por slot_index, FOR UPDATE SKIP LOCKED como antes); se NAO ha vaga vazia no bucket cai no INSERT de uma vaga NOVA
--   (slot_index = max + 1) - que ja era o comportamento de "sem vaga livre". O DELETE de materiais segue no texto (vira no-op: so roda em vaga vazia ou nova). Nada mais da funcao muda.
-- GUARDA (idempotente: aplicar de novo e no-op): a funcao no ANTES (md5 6fd606977d18c38253480fc8dc14080f = o DEPOIS da 20261231176000) ou no DEPOIS (bda1494967535785ff5ee2e07ce09ad4); outro texto = P0001 `replicar330_fn` e nada muda.
--   Exige tambem a tabela plan_tecido_slot_oc com a coluna slot_id (o predicado a cita).
-- TRAVAS: so catalogo (CREATE OR REPLACE FUNCTION); nenhuma trava de tabela, nada em auth/storage/realtime. Pode rodar a qualquer hora.
-- DEPLOY: banco ANTES do site, no kit conjunto do Deploy A, DEPOIS da pai-cor 320000 (... 300000 -> 310000 -> 320000 -> 330000 -> SITE). Site velho + banco novo: inofensivo (o botao Replicar segue igual; so a
--   escolha da vaga muda). Site novo + banco velho: o Replicar continua com o comportamento antigo (apaga o plano da vaga com dados).
-- VOLTA (LIFO): 20261231330000_e1_replicar_vaga_com_dados_down (devolve o texto de antes; nenhum dado) ANTES do 20261231320000_integracao_pai_cor_ler_down. Nenhum dado gravado volta sozinho: as replicas feitas
--   com a regra nova ficam onde estao (em vaga nova, quando a vaga livre tinha dados).
-- INVERSOS ANTIGOS que fixam o texto desta funcao e RECUSAM (guarda md5) com a 330000 viva - desfazer a 330000 antes: 20261231176000_e1_sobra_gravar_down (aceita so o ANTES 8d000c08 ou o DEPOIS
--   6fd60697 desta funcao). Os inversos MAIS antigos (20261231140000, 20261229130000, 20261018100000, 20261014100000, 20261005100000) ja recusavam com a 176000 viva - a ordem certa sai da LIFO.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)
--     ANTES  6fd606977d18c38253480fc8dc14080f
--     DEPOIS bda1494967535785ff5ee2e07ce09ad4
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regclass('public.plan_tecido_slot_oc') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.plan_tecido_slot_oc') AND a.attname = 'slot_id' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION 'replicar330_fn: plan_tecido_slot_oc(slot_id) ausente - o predicado da vaga com dados depende dela' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)')));
  IF v IS DISTINCT FROM '6fd606977d18c38253480fc8dc14080f' AND v IS DISTINCT FROM 'bda1494967535785ff5ee2e07ce09ad4' THEN
    RAISE EXCEPTION 'replicar330_fn: public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer) com texto inesperado (md5 %) - nao sobrescrevo', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  -- ACL/atributos de antes (a pos-condicao prova que nao mudaram)
  PERFORM set_config('app.replicar330_antes', (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text, ';' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.oid = to_regprocedure('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)')), true);
END
$guarda$;

-- ======================================================================================================================================
-- 1) A FUNCAO
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._replicar_cards_plan_tecido_core(_tenant uuid, _destino_colecao_id uuid, _destino_subcolecao_id uuid, _modelo_ids uuid[], _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_sub_nome text; v_col_nome text; v_mes uuid; v_ano uuid;
  v_plan uuid; v_sub_pt uuid; v_rev int;
  v_root uuid; v_versao int; v_novo uuid; v_slot uuid; v_slot_idx int; v_ln uuid;
  o record; mt_old record; v_novo_mt uuid; v_out jsonb := '[]'::jsonb;
begin
  -- (0) Guardas de tenant/destino.
  if _tenant is null or _tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inválida.' using errcode = '42501';
  end if;
  if (select tenant_id from colecoes where id = _destino_colecao_id) is distinct from _tenant then
    raise exception 'Coleção de destino de outra loja.' using errcode = '42501';
  end if;
  if _destino_subcolecao_id is not null then
    select nome into v_sub_nome from colecao_subcolecoes
      where id = _destino_subcolecao_id and colecao_id = _destino_colecao_id and tenant_id = _tenant;
    if v_sub_nome is null then
      raise exception 'Subcoleção de destino inválida.' using errcode = '42501';
    end if;
  end if;
  -- nome da coleção destino p/ a coluna TEXTO `modelos.colecao` (o card lê isso) + mes/ano.
  select nome, mes_id, ano_id into v_col_nome, v_mes, v_ano from colecoes where id = _destino_colecao_id;

  if exists (select 1 from modelos where id = any(_modelo_ids) and tenant_id = _tenant and origem = 'revenda') then
    raise exception 'Replicar cards de revenda ainda não é suportado.' using errcode = 'P0001';
  end if;

  -- (1) [E1 T3 ruling 29] Trava da coleção DESTINO SEMPRE, ANTES de tocar plan_tecido (mesma ordem do Salvar do Plan. Tecido e da derivação: colecoes -> plan_tecido;
  -- o gatilho trg_colab_bump faz UPDATE colecoes depois de cada escrita em plan_tecido, então travar só depois = ordem inversa = deadlock). Só a COMPARAÇÃO do rev
  -- (trava otimista) continua condicional: o front só conhece o rev quando destino == coleção aberta.
  select plan_rev into v_rev from colecoes where id = _destino_colecao_id for update;
  if _rev_base is not null and coalesce(v_rev, 0) is distinct from _rev_base then
    raise exception 'conflito_versao: o registro foi salvo por outra pessoa' using errcode = 'P0409';
  end if;

  -- (2) Garante plan_tecido + subcoleção-do-plano no DESTINO.
  insert into plan_tecido (colecao_id) values (_destino_colecao_id)
    on conflict (colecao_id) do update set updated_at = now()
    returning id into v_plan;

  if _destino_subcolecao_id is not null then
    insert into plan_tecido_subcolecoes (plan_id, subcolecao_id, ordem)
    values (v_plan, _destino_subcolecao_id,
            coalesce((select ordem from colecao_subcolecoes where id = _destino_subcolecao_id), 0))
    on conflict (plan_id, subcolecao_id) do update set ordem = excluded.ordem
    returning id into v_sub_pt;
  else
    select id into v_sub_pt from plan_tecido_subcolecoes
      where plan_id = v_plan and subcolecao_id is null limit 1;
    if v_sub_pt is null then
      insert into plan_tecido_subcolecoes (plan_id, subcolecao_id, ordem)
      values (v_plan, null, 0) returning id into v_sub_pt;
    end if;
  end if;

  -- (3) Por modelo origem.
  for o in select * from modelos where id = any(_modelo_ids) and tenant_id = _tenant for update loop
    v_root := coalesce(o.modelo_base_id, o.id);
    select coalesce(max(versao), 1) + 1 into v_versao
      from modelos where (id = v_root or modelo_base_id = v_root) and tenant_id = _tenant;

    -- Modelo novo: escalares + colecao TEXTO (v3) + custos stored (v3) + semana herdada.
    -- REF do original MANTIDA (copia ref/ref_auto — regra do dono; o card nasce
    -- ordem_criacao_enviada=false, então fn_modelo_ref_auto não sobrescreve).
    -- [preco-versao v1] P-150 A/P-155 B: título e preço anterior nascem AUTOMÁTICOS (herdam da maior versão existente)
    insert into modelos (
      tenant_id, nome, colecao, colecao_id, subcolecao, mes_id, ano_id,
      linha_id, categoria_principal_id, categoria_secundaria_id, subcategoria1_id, subcategoria2_id,
      estilista_id, modelista_id, piloteiro1_id, piloteiro2_id, piloteiro3_id,
      preco_venda, preco_atacado, markup_editado, proporcoes, custos_adicionais, custo_simulado,
      custo_terceirizados_previsto, custo_peca_previsto, custo_tecido_total, custo_forro_total,
      custo_entretela_total, custo_aviamento_total,
      observacoes_tecnicas, observacoes_gerais, observacoes_mao_obra,
      fotos_modelo, fotos_referencia, croqui_url, desenho_tecnico_url, tecidos_planejados,
      origem, status_planejamento, ordem_criacao_enviada, lancado, data_lancamento, semana,
      versao, modelo_base_id, mix_id, ref, ref_auto, descricao_produto, peso_kg, comprimento_cm, largura_cm, altura_cm, titulo_pagina, ncm, preco_anterior, tamanho_tipo
    ) values (
      _tenant, o.nome, v_col_nome, _destino_colecao_id, v_sub_nome, v_mes, v_ano,
      o.linha_id, o.categoria_principal_id, o.categoria_secundaria_id, o.subcategoria1_id, o.subcategoria2_id,
      o.estilista_id, o.modelista_id, o.piloteiro1_id, o.piloteiro2_id, o.piloteiro3_id,
      o.preco_venda, o.preco_atacado, o.markup_editado, o.proporcoes, o.custos_adicionais, coalesce(o.custo_simulado, '{}'::jsonb),
      o.custo_terceirizados_previsto, o.custo_peca_previsto, o.custo_tecido_total, o.custo_forro_total,
      o.custo_entretela_total, o.custo_aviamento_total,
      o.observacoes_tecnicas, o.observacoes_gerais, o.observacoes_mao_obra,
      o.fotos_modelo, o.fotos_referencia, o.croqui_url, o.desenho_tecnico_url, o.tecidos_planejados,
      'interno', 'em_planejamento', false, false, o.data_lancamento, o.semana,
      v_versao, v_root, o.mix_id, o.ref, o.ref_auto, o.descricao_produto, o.peso_kg, o.comprimento_cm, o.largura_cm, o.altura_cm, NULL, CASE WHEN regexp_replace(o.ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$' THEN regexp_replace(o.ncm, '[^0-9]', '', 'g') END, NULL, o.tamanho_tipo
    ) returning id into v_novo;

    -- BOM PROFUNDO. Tecido/forro/entretela + variantes BLOCO-A-BLOCO (loop por bloco de origem).
    for mt_old in select * from modelo_tecidos where modelo_id = o.id order by numero, tipo, id loop
      insert into modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent, custo_previsto)
      values (v_novo, mt_old.artigo_id, mt_old.numero, mt_old.tipo, mt_old.consumo, mt_old.loss_percent, mt_old.custo_previsto)
      returning id into v_novo_mt;
      insert into modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador, complementa_variante_ids)
      select v_novo_mt, mtv.variante_tecido_id, mtv.ordem, mtv.multiplicador, mtv.complementa_variante_ids
        from modelo_tecido_variantes mtv where mtv.modelo_tecido_id = mt_old.id;
    end loop;

    -- [E1 delta da sobra, 16/dez] cada linha leva `copia_de` = a linha do original: a sobra CONFIRMADA do original (mesmo total, forma da conta nova) vai para o card novo com a marca ORIGINAL (quem/quando), sem nova auditoria.
    -- [E1 T2] a grade do card NOVO = a do original pela gravacao UNICA (so card interno; sem Programada: o card nasce sem Ordem enviada). 'pc_vale': o pc (total) manda;
    -- linha legada do original que nao fecha com os tamanhos sai COERENTE na copia (refeita pela proporcao do original). Linha sem peca nao e copiada.
    perform public._e1_grade_gravar(v_novo,
      (select coalesce(jsonb_agg(jsonb_build_object('variante_numero', g0.variante_numero, 'grade_total', g0.grade_total, 'grades', g0.grades,
                                                    'copia_de', jsonb_build_object('tabela', 'modelo_grades', 'id', g0.id))
                                 order by g0.variante_numero, g0.id), '[]'::jsonb)
         from modelo_grades g0 where g0.modelo_id = o.id),
      o.proporcoes, 'pc_vale');

    insert into modelo_aviamentos (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto, variante_aviamento_id)
    select v_novo, aviamento_id, numero, consumo, loss_percent, custo_previsto, variante_aviamento_id
      from modelo_aviamentos where modelo_id = o.id;

    insert into modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, cor_id, numero, consumo, loss_percent, custo_previsto)
    select _tenant, v_novo, etiqueta_id, cor_id, numero, consumo, loss_percent, custo_previsto
      from modelo_etiquetas where modelo_id = o.id;

    insert into modelo_observacoes (tenant_id, modelo_id, ordem, descricao, observacao)
    select _tenant, v_novo, ordem, descricao, observacao from modelo_observacoes where modelo_id = o.id;

    insert into modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor, aprovado, motivo_reprovacao, observacoes)
    select _tenant, v_novo, categoria_terceirizado_id, valor, null, null, observacoes
      from modelo_servico_mo where modelo_id = o.id;

    -- (3b) LINHA do bucket certo: casa (linha_id, categoria_id) do modelo → slot no bucket do OTB.
    select id into v_ln from plan_tecido_linhas
      where sub_id = v_sub_pt
        and linha_id is not distinct from o.linha_id
        and categoria_id is not distinct from o.categoria_principal_id
      order by ordem limit 1;
    if v_ln is null then
      insert into plan_tecido_linhas (sub_id, linha_id, categoria_id, ordem)
      values (v_sub_pt, o.linha_id, o.categoria_principal_id,
              coalesce((select max(ordem) + 1 from plan_tecido_linhas where sub_id = v_sub_pt), 0))
      returning id into v_ln;
    end if;

    -- [Debugger O-1] vaga LIVRE = sem card E sem dado da pessoa (mesma regra do cliente para "vaga com dados", sem a flag inerte de estoque). A vaga sem card que tem material, vinculo de
    -- OC, nome, preco, categoria, proporcao, custo, referencia, familia, "Tamanho em" ou status reprovado NAO e reaproveitada: o delete mais abaixo apagaria o plano dela (materiais, total
    -- e a confirmacao da sobra). Sem vaga vazia no bucket cai no insert de uma vaga NOVA, como sempre foi o "sem vaga livre".
    select sl.id into v_slot
      from plan_tecido_slots sl
      where sl.linha_ref_id = v_ln and sl.modelo_id is null
        and not (
          exists (select 1 from plan_tecido_materiais pm where pm.slot_id = sl.id)
          or exists (select 1 from plan_tecido_slot_oc so where so.slot_id = sl.id)
          or nullif(btrim(coalesce(sl.nome, '')), '') is not null
          or sl.preco_venda is not null
          or sl.categoria_id is not null
          or sl.categoria_tecido_id is not null
          or coalesce(jsonb_typeof(sl.proporcoes) = 'object' and sl.proporcoes <> '{}'::jsonb, false)
          or coalesce(jsonb_typeof(sl.custo_simulado) = 'object' and sl.custo_simulado <> '{}'::jsonb, false)
          or coalesce(sl.custo_terceirizados_previsto, 0) <> 0
          or coalesce(jsonb_typeof(sl.custos_adicionais) = 'array' and jsonb_array_length(sl.custos_adicionais) > 0, false)
          or cardinality(sl.referencia_paths) > 0
          or sl.mix_id is not null
          or sl.tamanho_tipo is not null
          or sl.status is distinct from 'pendente'
        )
      order by sl.slot_index
      limit 1 for update skip locked;

    if v_slot is not null then
      -- [tamanho-em v1] vaga livre reaproveitada: com card ela fica NULL (o valor mora no modelo, copiado da origem).
      update plan_tecido_slots set modelo_id = v_novo, tamanho_tipo = null where id = v_slot;
    else
      select coalesce(max(slot_index), -1) + 1 into v_slot_idx
        from plan_tecido_slots where linha_ref_id = v_ln;
      insert into plan_tecido_slots (linha_ref_id, modelo_id, slot_index, nome, preco_venda,
                                     categoria_id, custos_adicionais, custo_simulado)
      values (v_ln, v_novo, v_slot_idx, o.nome, o.preco_venda,
              o.categoria_principal_id, o.custos_adicionais, coalesce(o.custo_simulado, '{}'::jsonb))
      returning id into v_slot;
    end if;

    -- (3c) Copia materiais/variantes/proporcoes/categoria_tecido do slot ORIGEM (se houver) → destino.
    delete from plan_tecido_materiais where slot_id = v_slot;
    with src as (
      select ps.id as slot_id from plan_tecido_slots ps
        where ps.modelo_id = o.id and ps.tenant_id = _tenant limit 1
    ), mats as (
      insert into plan_tecido_materiais (slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem)
      select v_slot, pm.artigo_id, pm.tipo, pm.numero, pm.consumo, pm.loss_percent, pm.ordem
        from plan_tecido_materiais pm join src on pm.slot_id = src.slot_id
      returning id, tipo, numero
    )
    insert into plan_tecido_variantes (material_id, variante_tecido_id, ordem, multiplicador, grades, grade_total, cor_id, cor_apelido_id,
                                       sobra_confirmada_por, sobra_confirmada_em, grade_total_por, grade_total_em)
    select m.id, pv.variante_tecido_id, pv.ordem, pv.multiplicador, pv.grades, pv.grade_total, pv.cor_id, pv.cor_apelido_id,
           pv.sobra_confirmada_por, pv.sobra_confirmada_em, pv.grade_total_por, pv.grade_total_em
      from plan_tecido_variantes pv
      join plan_tecido_materiais pm_old on pm_old.id = pv.material_id
      join src on pm_old.slot_id = src.slot_id
      join mats m on m.tipo = pm_old.tipo and m.numero = pm_old.numero;
    update plan_tecido_slots dst set
      proporcoes = coalesce((select proporcoes from plan_tecido_slots where modelo_id = o.id and tenant_id = _tenant limit 1), dst.proporcoes),
      categoria_tecido_id = coalesce((select categoria_tecido_id from plan_tecido_slots where modelo_id = o.id and tenant_id = _tenant limit 1), dst.categoria_tecido_id)
    where dst.id = v_slot;

    v_out := v_out || jsonb_build_object('origem_modelo_id', o.id, 'novo_modelo_id', v_novo, 'slot_id', v_slot);
  end loop;

  return v_out;
end $function$;

-- ======================================================================================================================================
-- 2) POS-CONDICOES: md5 DEPOIS, ACL/atributos iguais aos de antes, 1 assinatura por nome, o texto cita o predicado novo
-- ======================================================================================================================================
DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)'))) IS DISTINCT FROM 'bda1494967535785ff5ee2e07ce09ad4' THEN
    RAISE EXCEPTION 'replicar330_pos: public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer) nao ficou no DEPOIS esperado (bda1494967535785ff5ee2e07ce09ad4)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text, ';' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.oid = to_regprocedure('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)')) IS DISTINCT FROM current_setting('app.replicar330_antes', true) THEN
    RAISE EXCEPTION 'replicar330_pos: ACL/atributos da funcao mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_replicar_cards_plan_tecido_core') <> 1 THEN
    RAISE EXCEPTION 'replicar330_pos: sobrecarga inesperada da funcao' USING ERRCODE = 'P0001';
  END IF;
  IF strpos((SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)')), 'exists (select 1 from plan_tecido_slot_oc so where so.slot_id = sl.id)') = 0 THEN
    RAISE EXCEPTION 'replicar330_pos: o texto novo nao traz o predicado da vaga com dados' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
