-- Inverso de supabase/migrations/20261231370000_loss_tecido_compra.sql (LOSS do tecido no Plan. Tecido, Deploy A).
-- O QUE FAZ: (1) devolve public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[]) ao texto de ANTES (md5 149ccb37cd945baa9665fcb2217ecc51 = o DEPOIS da 20261117100000_est_reserva_outras): a previa volta a nao creditar o card cortado
-- (sem cortado/cortado_nonsel/cortado_*) e a `outras_col` volta a ser a conta do plano sem perda; (2) devolve public._plan_tecido_nec_variante_core(uuid,uuid,uuid[]) ao texto de ANTES (md5 825a4b1b1cca8e3309f10b272fc8c76d = o DEPOIS da
-- 20261025400000_plan_tecido_reprovado): a necessidade volta a ser a conta do plano SEM perda e SEM a metragem enviada; (3) apaga public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric) (DROP FUNCTION sem CASCADE).
-- Nenhum DADO e tocado (so catalogo).
-- Guarda (`loss370_down`, P0001, nada muda): a necessidade e a previa no DEPOIS da ida OU no ANTES (idempotente); o helper AUSENTE ou no DEPOIS da ida (md5); e NENHUMA outra funcao de public cita o nome do helper no texto
--   (prosrc, inclusive comentarios) depois da devolucao da necessidade e da previa - desfaca antes quem o chama (a LIFO manda: as funcoes que o usam voltam ao texto de antes ANTES de o helper cair).
--   Pos-condicao: necessidade e previa no ANTES com ACL/atributos iguais aos de antes; o helper nao existe mais.
-- LIFO: roda DEPOIS do SITE e ANTES do 20261231350000_e1_plano_deriva_todos_down. So catalogo: nenhuma trava de tabela; nada em auth/storage/realtime; qualquer hora.
-- Os textos de ANTES da necessidade e da previa vao byte a byte (os acentos dos comentarios deles fazem parte do md5).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- 0) GUARDA
DO $guarda$
DECLARE
  v text;
  v_h oid := to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)');
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])')));
  IF v IS DISTINCT FROM '825a4b1b1cca8e3309f10b272fc8c76d' AND v IS DISTINCT FROM '0e690be450a59e108ec95f8aacfac862' THEN
    RAISE EXCEPTION 'loss370_down: public._plan_tecido_nec_variante_core(uuid,uuid,uuid[]) com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[])')));
  IF v IS DISTINCT FROM '149ccb37cd945baa9665fcb2217ecc51' AND v IS DISTINCT FROM '8375b916d7d3eaba46449dca2aae33ab' THEN
    RAISE EXCEPTION 'loss370_down: public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[]) com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  IF v_h IS NOT NULL THEN
    v := md5(pg_get_functiondef(v_h));
    IF v IS DISTINCT FROM '05c54db352c3d4551a3bd06f57bfb682' THEN
      RAISE EXCEPTION 'loss370_down: public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric) com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- ACL/atributos da necessidade e da previa de antes (a pos-condicao prova que nao mudaram)
  PERFORM set_config('app.loss370_antes', (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid)
                                           FROM pg_proc p WHERE p.oid = to_regprocedure('public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])')), true);
  PERFORM set_config('app.loss370_antes_previa', (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid)
                                                 FROM pg_proc p WHERE p.oid = to_regprocedure('public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[])')), true);
END
$guarda$;

-- 1) A PREVIA e a NECESSIDADE voltam ao texto de ANTES (primeiro: sao elas que citam o helper)
CREATE OR REPLACE FUNCTION public._plan_tecido_previa_pedido_core(_tenant uuid, _colecao_id uuid, _slot_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_res jsonb;
begin
  if (select tenant_id from colecoes where id = _colecao_id) is distinct from _tenant then
    raise exception 'Coleção de outra loja.' using errcode = '42501';
  end if;

  with necessidade as (
    select n.artigo_id, n.variante_tecido_id, n.nec_m
    from public._plan_tecido_nec_variante_core(_tenant, _colecao_id, _slot_ids) n  -- [G5] necessidade só dos slots selecionados (NULL = todos)
  ),
  nonsel as (  -- [FIX seleção] necessidade dos slots NÃO selecionados da PRÓPRIA coleção, por (artigo, variante):
               -- é o que as OCs/rolos PRÓPRIOS já têm de compromisso antes de sobrar pra seleção.
               -- `_slot_ids` NULL → CTE vazia (nec_nonsel 0) → crédito cheio (comportamento antigo).
    select nn.artigo_id, nn.variante_tecido_id, nn.nec_m
    from public._plan_tecido_nec_variante_core(
           _tenant, _colecao_id,
           (select coalesce(array_agg(sl.id), '{}'::uuid[])
              from plan_tecido p
              join plan_tecido_subcolecoes s on s.plan_id = p.id
              join plan_tecido_linhas l on l.sub_id = s.id
              join plan_tecido_slots sl on sl.linha_ref_id = l.id
             where p.colecao_id = _colecao_id and p.tenant_id = _tenant
               and not (sl.id = any(_slot_ids)))) nn
    where _slot_ids is not null
  ),
  est as ( select variante_tecido_id, previsto, recebido_m, prev_receb_m, fisico, reservado from public._estoque_tecido_core(_tenant) ),  -- [F3] + recebido_m/prev_receb_m/fisico (so exibicao; estoque_m/deficit_m seguem usando so `previsto`)
  reserva_desta as (  -- [EST] reserva DESTA colecao por variante = ESPELHO da `reserva_mod` do `_estoque_tecido_core` (mesmos joins, mesmos filtros -
                      -- reprovado no Dev OU no Planejamento fora, cad enviado_corte fora -, mesma regra de grade/pares), so que com `m.colecao_id = _colecao_id`.
                      -- So exibicao: reserva_outras_m = reservado(core) - reserva desta (card sem colecao conta como OUTRA). Nao entra em nenhuma conta de compra.
    select mv.variante_tecido_id,
           sum(coalesce(mt.consumo,0) * (1 + coalesce(mt.loss_percent,0)/100.0)
               * case
                   when mt.tipo = 'tecido' and mt.numero = 1 then coalesce(g.gt,0)
                   when mv.complementa_variante_ids is not null and cardinality(mv.complementa_variante_ids) > 0
                     then public._grade_soma_pares(mt.modelo_id, mv.complementa_variante_ids)
                   else coalesce(g.gt,0)
                 end
               * coalesce(mv.multiplicador,1)) as m
    from modelo_tecido_variantes mv
    join modelo_tecidos mt on mt.id = mv.modelo_tecido_id
    join modelos m on m.id = mt.modelo_id and m.tenant_id = _tenant and m.colecao_id = _colecao_id
      and lower(coalesce(m.status_desenvolvimento,'')) <> 'reprovado'
      and lower(coalesce(m.status_planejamento,'')) <> 'reprovado'
      and not exists (select 1 from cad c where c.modelo_id = m.id and c.enviado_corte)
    left join (select modelo_id, variante_numero, sum(coalesce(grade_total,0)) as gt
                 from modelo_grades where variante_numero is not null
                group by modelo_id, variante_numero) g
      on g.modelo_id = mt.modelo_id and g.variante_numero = mv.ordem
    where mv.variante_tecido_id is not null
    group by mv.variante_tecido_id
  ),
  -- OCs ligadas a C: própria (plan_tecido_ocs) tem prioridade; NÃO-própria (aplicada/vínculo/hint)
  -- só se não for própria. has_card = a OC tem USO PLANEJADO REAL desta coleção (card do Dev vinculado
  -- OU hint de slot) — a "aplicada" pura (só marcada no seletor) tem has_card=false. Opção B: cobertura
  -- de OC não-própria só sai quando has_card (ver CTE supply). Decisão do dono ago/2026.
  oc_link as (
    select po.oc_tecido_id, true as owned, po.colecao_id as owner_col, true as has_card
    from plan_tecido_ocs po where po.colecao_id = _colecao_id
    union
    -- Fontes de vínculo (mesma união da RPC de situação, auditoria jul/2026): aplicada + vínculos do
    -- Dev (modelo_tecido_oc_links) + hints de slot. Todas entram como NÃO-próprias; cobertura = SOBRA
    -- do dono (pedida − necessidade da coleção dona) — MAS só quando has_card (uso real). owner_col NULL
    -- = OC órfã (sem dona); com card ⇒ pedida cheia (owner_nec 0), sem card ⇒ 0.
    select x.oc_tecido_id, false as owned,
           (select po2.colecao_id from plan_tecido_ocs po2 where po2.oc_tecido_id = x.oc_tecido_id limit 1) as owner_col,
           x.has_card
    from (
      select s.oc_tecido_id, bool_or(s.has_card) as has_card
      from (
        select a.oc_tecido_id, false as has_card   -- aplicada pura = acompanhamento (sem uso real)
          from plan_tecido_oc_aplicada a
         where a.colecao_id = _colecao_id and a.tenant_id = _tenant
        union all
        select it2.oc_tecido_id, true as has_card   -- card do Dev vinculado a esta OC
          from modelo_tecido_oc_links l
          join modelos m on m.id = l.modelo_id and m.colecao_id = _colecao_id and m.tenant_id = _tenant
          join ocs_tecido_itens it2 on it2.id = l.oc_tecido_item_id
         -- [medios R15b fix1 M1] vinculo de card REPROVADO (nao enviado ao corte) nao liga a OC a colecao
         where not ((lower(coalesce(m.status_desenvolvimento,'')) = 'reprovado' or lower(coalesce(m.status_planejamento,'')) = 'reprovado')
              and not exists (select 1 from cad cc where cc.modelo_id = m.id and cc.enviado_corte))
        union all
        select so.oc_tecido_id, true as has_card    -- hint de slot (uso planejado no card)
          from plan_tecido_slot_oc so
          left join plan_tecido_slots hs on hs.id = so.slot_id
          left join modelos hm on hm.id = hs.modelo_id
         where so.colecao_id = _colecao_id and so.tenant_id = _tenant
           -- [medios R15b fix1 M1] hint da vaga de card REPROVADO (nao enviado ao corte) nao liga a OC; vaga sem card liga
           and not ((lower(coalesce(hm.status_desenvolvimento,'')) = 'reprovado' or lower(coalesce(hm.status_planejamento,'')) = 'reprovado')
                and not exists (select 1 from cad cc where cc.modelo_id = hm.id and cc.enviado_corte))
      ) s
      group by s.oc_tecido_id
    ) x
    where not exists (select 1 from plan_tecido_ocs po3 where po3.oc_tecido_id = x.oc_tecido_id and po3.colecao_id = _colecao_id)
  ),
  oc_pedida as (  -- pedida por (oc, artigo, variante), kg→m
    select it.oc_tecido_id, it.artigo_id, it.variante_tecido_id,
           sum(case when ar.unidade_medida='kg' then coalesce(it.quantidade_pedida,0)*coalesce(ar.rendimento,0)
                    else coalesce(it.quantidade_pedida,0) end) as pedida_m
    from ocs_tecido oc
    join ocs_tecido_itens it on it.oc_tecido_id = oc.id and coalesce(it.cancelado,false)=false and it.variante_tecido_id is not null
    join artigos ar on ar.id = it.artigo_id
    where oc.tenant_id = _tenant and not coalesce(oc.is_rolo,false)
      and oc.id in (select oc_tecido_id from oc_link)
    group by it.oc_tecido_id, it.artigo_id, it.variante_tecido_id
  ),
  owner_nec as (  -- necessidade do DONO de cada OC aplicada (uma chamada por dono distinto)
    select o.owner_col, nn.artigo_id, nn.variante_tecido_id, nn.nec_m
    from (select distinct owner_col from oc_link where not owned and owner_col is not null) o
    cross join lateral public._plan_tecido_nec_variante_core(_tenant, o.owner_col) nn
  ),
  supply as (  -- cobertura por (artigo, variante), SEPARADA em própria × não-própria:
               -- própria (own_m) = Σ pedida das OCs da coleção — o crédito efetivo (sobra p/ a
               -- seleção) é aplicado na CTE base, agregado com o rolo próprio [FIX seleção];
               -- NÃO-própria (nonown_m) só credita com USO PLANEJADO REAL (has_card) — aí = sobra
               -- do dono. Sem card → 0 (só acompanhamento). Opção B, decisão do dono ago/2026.
    select op.artigo_id, op.variante_tecido_id,
           coalesce(sum(op.pedida_m) filter (where ol.owned), 0) as own_m,
           coalesce(sum(greatest(0, op.pedida_m - coalesce(onec.nec_m, 0)))
                    filter (where not ol.owned and ol.has_card), 0) as nonown_m
    from oc_pedida op
    join oc_link ol on ol.oc_tecido_id = op.oc_tecido_id
    left join owner_nec onec on onec.owner_col = ol.owner_col
      and onec.artigo_id = op.artigo_id and onec.variante_tecido_id = op.variante_tecido_id
    group by op.artigo_id, op.variante_tecido_id
  ),
  rolo_supply as (  -- SALDO do rolo VINCULADO credita cobertura como OC. [medios R11 est #10] saldo = o do ITEM do rolo pela
                    -- MESMA regra de saldo_oc_item_m / CTE receb do core: OC recebida e item nao cancelado; recebida, senao a
                    -- pedida (0 se troca); menos as baixas do PROPRIO item (corte/ajuste). Antes era pedida - separacao_rolo
                    -- (que mora no item de ORIGEM): rolo separado ficava 0 e rolo avulso nao descontava corte/ajuste.
                    -- rolo_m = TOTAL (abate do estoque exibido, inalterado); rolo_own_m = so rolos PROPRIOS
                    -- (plan_tecido_ocs desta colecao) - entram no pool proprio do [FIX selecao].
    select it.artigo_id, it.variante_tecido_id,
           sum(greatest(0, rsi.saldo_m)) as rolo_m,
           coalesce(sum(greatest(0, rsi.saldo_m)) filter (where ol.owned), 0) as rolo_own_m
    from oc_link ol
    join ocs_tecido oc on oc.id = ol.oc_tecido_id and oc.tenant_id = _tenant and coalesce(oc.is_rolo,false)
    join ocs_tecido_itens it on it.oc_tecido_id = oc.id and coalesce(it.cancelado,false)=false and it.variante_tecido_id is not null
    join artigos ar on ar.id = it.artigo_id
    cross join lateral (
      select case when oc.status is distinct from 'recebido' then 0::numeric
                  else (case when ar.unidade_medida='kg'
                               then coalesce(it.quantidade_recebida, case when it.substitui_item_id is not null then 0 else it.quantidade_pedida end, 0)*coalesce(ar.rendimento,0)
                             else coalesce(it.quantidade_recebida, case when it.substitui_item_id is not null then 0 else it.quantidade_pedida end, 0) end)
                       - coalesce((select sum(b.quantidade) from estoque_tecido_baixas b where b.oc_tecido_item_id = it.id), 0)
             end as saldo_m
    ) rsi
    -- [medios R11 fix M1] rolo SEPARADO de uma OC que ja credita esta colecao no supply (propria, ou nao-propria com
    -- has_card) NAO credita de novo: o supply conta a OC de origem pela PEDIDA, que a separacao nao baixa - os metros
    -- do rolo ja estao la (senao contaria 2x e o "a comprar" sub-pediria).
    where not exists (
      select 1
        from ocs_tecido_itens oi
        join ocs_tecido ooc on ooc.id = oi.oc_tecido_id and ooc.tenant_id = _tenant and not coalesce(ooc.is_rolo,false)
        join oc_link ol2 on ol2.oc_tecido_id = ooc.id and (ol2.owned or ol2.has_card)
       where oi.id = oc.rolo_origem_item_id
         and coalesce(oi.cancelado,false) = false and oi.variante_tecido_id is not null)
    group by it.artigo_id, it.variante_tecido_id
  ),
  base as (
    select n.artigo_id, n.variante_tecido_id, n.nec_m,
           greatest(0, coalesce(e.previsto,0) - coalesce(rs.rolo_m,0)) as estoque_m,  -- rolo vinculado sai do estoque → vira cobertura
           -- déficit = nec da seleção
           --   − crédito PRÓPRIO agregado (OC própria + saldo de rolo próprio, POOL) já descontada a
           --     necessidade dos slots NÃO selecionados [FIX seleção; _slot_ids NULL → desconto 0]
           --   − sobra de OC não-própria − saldo de rolo não-próprio (inalterados)
           round(greatest(0, n.nec_m
             - greatest(0, coalesce(sup.own_m,0) + coalesce(rs.rolo_own_m,0) - coalesce(ns.nec_m,0))
             - coalesce(sup.nonown_m,0)
             - (coalesce(rs.rolo_m,0) - coalesce(rs.rolo_own_m,0))
           )::numeric, 4) as deficit_m,
           a.nome as artigo_nome, a.unidade_medida, a.rendimento, a.empresa_id, a.representante_id,
           concat_ws(' - ', cor.nome, ap.nome) as label,  -- só cor base - apelido (item 15)
           coalesce(vt.preco, a.preco, 0) as preco,
           coalesce(e.recebido_m,0) as recebido_m, coalesce(e.prev_receb_m,0) as prev_receb_m,
           coalesce(e.fisico,0) as fisico_m,  -- [F3] so exibicao (hover do estoque; fisico = recebido - baixas = DISPONIVEL, ja desconta corte/ajuste/peca-teste)
           greatest(0, coalesce(e.reservado,0) - coalesce(rd.m,0)) as reserva_outras_m  -- [EST] so exibicao: reservado do core - reserva DESTA colecao (>= 0); card sem colecao conta como OUTRA
    from necessidade n
    join artigos a on a.id = n.artigo_id
    left join variantes_tecido vt on vt.id = n.variante_tecido_id
    left join cores cor on cor.id = vt.cor_id
    left join cores_apelido ap on ap.id = vt.cor_apelido_id
    left join est e on e.variante_tecido_id = n.variante_tecido_id
    left join reserva_desta rd on rd.variante_tecido_id = n.variante_tecido_id  -- [EST]
    left join supply sup on sup.artigo_id = n.artigo_id and sup.variante_tecido_id = n.variante_tecido_id  -- KEY (artigo, variante) [bug C]
    left join rolo_supply rs on rs.artigo_id = n.artigo_id and rs.variante_tecido_id = n.variante_tecido_id
    left join nonsel ns on ns.artigo_id = n.artigo_id and ns.variante_tecido_id = n.variante_tecido_id
  ),
  outras_col as (  -- [F3 + F3.1] OUTRAS colecoes (mesmo tenant, != atual) que usam os artigos da colecao atual: nec_m por (artigo, colecao, PAPEL).
                   -- So exibicao ("i" ao lado do tecido); nao entra em nenhuma conta. Travessia PROPRIA (copia exata da de
                   -- `_plan_tecido_nec_variante_core`: mesmos joins, mesmo filtro de reprovado, mesma conta consumo*grade*multiplicador,
                   -- todos os slots) porque o core descarta o artigo PRINCIPAL do material (mt.artigo_id) e o papel precisa dele.
                   -- papel = 'substituto' quando a VARIANTE (vt.artigo_id) e de artigo DIFERENTE do principal do material (mt.artigo_id);
                   -- senao 'principal'. Mesmo artigo principal E substituto na mesma colecao => 2 linhas (nao soma os papeis).
    select x.artigo_id,
           jsonb_agg(jsonb_build_object('colecao_id', x.colecao_id, 'colecao_nome', x.colecao_nome, 'nec_m', x.nec_m, 'papel', x.papel)
                     order by x.colecao_nome, x.colecao_id, x.papel) as colecoes
    from (
      select coalesce(vt.artigo_id, mt.artigo_id) as artigo_id, o.colecao_id, o.colecao_nome,
             case when vt.artigo_id is not null and mt.artigo_id is not null and vt.artigo_id <> mt.artigo_id
                  then 'substituto' else 'principal' end as papel,
             sum(coalesce(mt.consumo,0) * coalesce(vv.grade_total,0) * coalesce(vv.multiplicador,1))::numeric as nec_m
      from (
        select distinct pp.colecao_id, co.nome as colecao_nome
        from plan_tecido pp
        join colecoes co on co.id = pp.colecao_id and co.tenant_id = _tenant
        where pp.tenant_id = _tenant and pp.colecao_id <> _colecao_id
      ) o
      join plan_tecido p on p.colecao_id = o.colecao_id and p.tenant_id = _tenant
      join plan_tecido_subcolecoes s on s.plan_id = p.id
      join plan_tecido_linhas l on l.sub_id = s.id
      join plan_tecido_slots sl on sl.linha_ref_id = l.id
      left join modelos mo on mo.id = sl.modelo_id
      join plan_tecido_materiais mt on mt.slot_id = sl.id
      join plan_tecido_variantes vv on vv.material_id = mt.id
      left join variantes_tecido vt on vt.id = vv.variante_tecido_id
      where vv.variante_tecido_id is not null
        -- mesma regra de reprovado do core (R15b): reprovado no Dev OU no Planejamento sai, SALVO se ja enviado ao corte; vaga sem card conta
        and not ((lower(coalesce(mo.status_desenvolvimento,'')) = 'reprovado' or lower(coalesce(mo.status_planejamento,'')) = 'reprovado')
             and not exists (select 1 from cad cc where cc.modelo_id = mo.id and cc.enviado_corte))
        and coalesce(vt.artigo_id, mt.artigo_id) is not null
        and coalesce(vt.artigo_id, mt.artigo_id) in (select nec.artigo_id from necessidade nec)
      group by coalesce(vt.artigo_id, mt.artigo_id), o.colecao_id, o.colecao_nome,
               case when vt.artigo_id is not null and mt.artigo_id is not null and vt.artigo_id <> mt.artigo_id
                    then 'substituto' else 'principal' end
      having sum(coalesce(mt.consumo,0) * coalesce(vv.grade_total,0) * coalesce(vv.multiplicador,1)) > 0
    ) x
    group by x.artigo_id
  ),
  calc as (
    select *,
      case when deficit_m <= 0 then 0
           when unidade_medida = 'kg' then
             case when coalesce(rendimento,0) > 0 then ceil((deficit_m / rendimento) / 5.0) * 5 else null end
           else ceil(deficit_m / 10.0) * 10 end as qtd
    from base
  )
  select jsonb_build_object(
    'fornecedores', coalesce((
      select jsonb_agg(jsonb_build_object(
        'empresa_id', emp_id, 'representante_id', rep_id,
        'empresa_nome', emp_nome, 'representante_nome', rep_nome,
        'itens', itens) order by emp_nome)
      from (
        select c.empresa_id as emp_id, c.representante_id as rep_id,
               e.nome_fantasia as emp_nome, r.nome as rep_nome,
               jsonb_agg(jsonb_build_object(
                 'artigo_id', c.artigo_id, 'artigo_nome', c.artigo_nome,
                 'unidade_medida', c.unidade_medida, 'rendimento', c.rendimento,
                 'variante_tecido_id', c.variante_tecido_id, 'label', c.label,
                 'necessidade_m', c.nec_m, 'estoque_m', c.estoque_m, 'deficit_m', c.deficit_m,
                 'qtd', c.qtd, 'unidade', coalesce(c.unidade_medida,'metro'), 'preco', c.preco)
                 order by c.artigo_nome, c.label) as itens
        from calc c
        left join empresas e on e.id = c.empresa_id
        left join representantes r on r.id = c.representante_id
        where c.empresa_id is not null and c.deficit_m > 0
        group by c.empresa_id, c.representante_id, e.nome_fantasia, r.nome
      ) f), '[]'::jsonb),
    'sem_fornecedor', coalesce((
      select jsonb_agg(distinct jsonb_build_object('artigo_id', c.artigo_id, 'artigo_nome', c.artigo_nome))
      from calc c where c.empresa_id is null and c.deficit_m > 0), '[]'::jsonb),
    'cobertura', coalesce((
      select jsonb_agg(jsonb_build_object(
        'artigo_id', c.artigo_id, 'artigo_nome', c.artigo_nome,
        'variante_tecido_id', c.variante_tecido_id, 'label', c.label,
        'nec_m', c.nec_m, 'estoque_m', c.estoque_m, 'deficit_m', c.deficit_m,
        'recebido_m', c.recebido_m, 'prev_receb_m', c.prev_receb_m, 'fisico_m', c.fisico_m,  -- [F3] aditivo
        'reserva_outras_m', c.reserva_outras_m)  -- [EST] aditivo (so exibicao)
        order by c.artigo_nome, c.label)
      from calc c), '[]'::jsonb),
    'bloqueios', coalesce((
      select jsonb_agg(distinct jsonb_build_object('artigo_nome', c.artigo_nome, 'motivo', 'Artigo em kg sem rendimento cadastrado'))
      from calc c where c.unidade_medida = 'kg' and coalesce(c.rendimento,0) <= 0 and c.deficit_m > 0), '[]'::jsonb),
    'outras_colecoes', coalesce((  -- [F3 + F3.1] aditivo: [{artigo_id, colecoes:[{colecao_id, colecao_nome, nec_m, papel}]}]
      select jsonb_agg(jsonb_build_object('artigo_id', oc.artigo_id, 'colecoes', oc.colecoes) order by oc.artigo_id)
      from outras_col oc), '[]'::jsonb)
  ) into v_res;

  return v_res;
end $function$;

CREATE OR REPLACE FUNCTION public._plan_tecido_nec_variante_core(_tenant uuid, _colecao_id uuid, _slot_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(artigo_id uuid, variante_tecido_id uuid, nec_m numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(vt.artigo_id, mt.artigo_id) as artigo_id, vv.variante_tecido_id,
         sum(coalesce(mt.consumo,0) * coalesce(vv.grade_total,0) * coalesce(vv.multiplicador,1))::numeric as nec_m
  from plan_tecido p
  join plan_tecido_subcolecoes s on s.plan_id = p.id
  join plan_tecido_linhas l on l.sub_id = s.id
  join plan_tecido_slots sl on sl.linha_ref_id = l.id  -- flag usar_estoque APOSENTADO (17/ago): TODO card entra na necessidade; cobertura por vínculo abate
  left join modelos mo on mo.id = sl.modelo_id  -- [medios R15b P-198 A] card REPROVADO fica na vaga mas nao conta na necessidade
  join plan_tecido_materiais mt on mt.slot_id = sl.id
  join plan_tecido_variantes vv on vv.material_id = mt.id
  left join variantes_tecido vt on vt.id = vv.variante_tecido_id  -- artigo REAL da variante (raiz do fix de 20260802140000)
  where p.colecao_id = _colecao_id and p.tenant_id = _tenant
    and (_slot_ids is null or sl.id = any(_slot_ids))  -- [G5] filtro por seleção de cards; NULL = coleção inteira (comportamento de hoje)
    and vv.variante_tecido_id is not null
    -- [medios R15b P-198 A + P-213 A + fix1 M2] reprovado (no Dev OU no Planejamento) sai, SALVO se ja foi enviado ao
    -- corte (consumo fisico real) - mesma regra da reserva do _estoque_tecido_core; vaga sem card conta
    and not ((lower(coalesce(mo.status_desenvolvimento,'')) = 'reprovado' or lower(coalesce(mo.status_planejamento,'')) = 'reprovado')
         and not exists (select 1 from cad cc where cc.modelo_id = mo.id and cc.enviado_corte))
    and coalesce(vt.artigo_id, mt.artigo_id) is not null
  group by coalesce(vt.artigo_id, mt.artigo_id), vv.variante_tecido_id;
$function$;

-- 2) O HELPER cai (so se ninguem mais de public o cita) + pos-condicoes
DO $down$
DECLARE
  v_oid oid := to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)');
  v_nec oid := to_regprocedure('public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])');
  v_prv oid := to_regprocedure('public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[])');
  n integer;
  nomes text;
BEGIN
  IF v_oid IS NOT NULL THEN
    SELECT count(*), string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO n, nomes
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid AND strpos(p.prosrc, '_plan_tecido_metros_variante') > 0;
    IF n > 0 THEN
      RAISE EXCEPTION 'loss370_down: o helper ainda e citado por % funcao(oes) de public (%) - desfaca-as antes', n, nomes USING ERRCODE = 'P0001';
    END IF;
    DROP FUNCTION public._plan_tecido_metros_variante(numeric, numeric, numeric, numeric);
  END IF;
  IF to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)') IS NOT NULL THEN
    RAISE EXCEPTION 'loss370_down: o helper nao foi apagado' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(v_nec)) IS DISTINCT FROM '825a4b1b1cca8e3309f10b272fc8c76d' THEN
    RAISE EXCEPTION 'loss370_down: a necessidade nao voltou ao ANTES esperado (825a4b1b1cca8e3309f10b272fc8c76d)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid)
        FROM pg_proc p WHERE p.oid = v_nec) IS DISTINCT FROM current_setting('app.loss370_antes', true) THEN
    RAISE EXCEPTION 'loss370_down: ACL/atributos da necessidade mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(v_prv)) IS DISTINCT FROM '149ccb37cd945baa9665fcb2217ecc51' THEN
    RAISE EXCEPTION 'loss370_down: a previa nao voltou ao ANTES esperado (149ccb37cd945baa9665fcb2217ecc51)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid)
        FROM pg_proc p WHERE p.oid = v_prv) IS DISTINCT FROM current_setting('app.loss370_antes_previa', true) THEN
    RAISE EXCEPTION 'loss370_down: ACL/atributos da previa mudaram' USING ERRCODE = 'P0001';
  END IF;
END
$down$;

NOTIFY pgrst, 'reload schema';

COMMIT;
