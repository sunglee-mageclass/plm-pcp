-- Palco das SETAS na Explosão e na OC de Tecido (passo 6 do roteiro da prévia 5190, Deploy E).
-- Cópia local 127.0.0.1:54422, SÓ a "Loja Debugger 20261227-2101". SÓ cria. ROLLBACK por padrão; -v commit=1 grava.
-- 1) card interno "PREVIA (e) Explosão aberta" em Aprovado, copiando tecidos/variantes/grade de um card doador da própria loja ("Peça M1-4"), enviado à Explosão pela
--    função da tela (enviar_modelo_para_cad, claims do dbg-editor-a). Explosão ainda NÃO enviada ao corte = lápis ligado.
-- 2) OC de Tecido "PRV-T1" (encomendada) pela função da tela (salvar_oc_tecido), com 3 cores do Tecido 1 do card.
\set ON_ERROR_STOP on
\if :{?commit}
\else
\set commit 0
\endif
begin;
set local lock_timeout = '5s';
do $guarda$
begin
  if not exists (select 1 from tenants where id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' and nome like 'Loja Debugger%') then raise exception 'GUARDA: nao e a Loja Debugger'; end if;
  if exists (select 1 from modelos where tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' and nome like 'PREVIA (e) %') then raise exception 'JA SEMEADO: ja existe card PREVIA (e)'; end if;
  if not exists (select 1 from modelos where id = '34f5e4cc-fc59-484e-89d1-4a8df2f73c37' and nome = 'Peça M1-4') then raise exception 'doador nao achado'; end if;
end $guarda$;
create temp table _se (chave text primary key, id uuid, extra text);

create function pg_temp.claims(_on boolean) returns void language sql as $$
  select set_config('request.jwt.claims', case when _on then json_build_object('sub', '281c3539-27e5-42bf-9d0e-351964e31473', 'role', 'authenticated')::text else '' end, true)
$$;

do $card$
declare
  t constant uuid := 'ca1b0a6f-1a51-496c-a349-9d98c154e579';
  doador constant uuid := '34f5e4cc-fc59-484e-89d1-4a8df2f73c37';
  novo uuid; d record; mt record; novo_mt uuid; cad_novo uuid; n int;
begin
  select * into d from modelos where id = doador;
  insert into modelos (tenant_id, nome, origem, colecao_id, subcolecao, mes_id, ano_id, tamanho_tipo, status_planejamento, status_desenvolvimento, ordem_criacao_enviada, ordem_criacao_enviada_at,
                       categoria_principal_id, linha_id, preco_venda, proporcoes, tecidos_planejados)
  values (t, 'PREVIA (e) Explosão aberta (não salvar)', 'interno', 'fa77ff30-f964-4476-ad3f-636582202d8f', 'Sub M1', d.mes_id, d.ano_id, 'letra', 'em_planejamento', 'aprovado', true, now(),
          d.categoria_principal_id, d.linha_id, 199.90, d.proporcoes, d.tecidos_planejados)
  returning id into novo;
  for mt in select * from modelo_tecidos where modelo_id = doador order by tipo, numero loop
    insert into modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent, custo_previsto) values (novo, mt.artigo_id, mt.numero, mt.tipo, mt.consumo, mt.loss_percent, mt.custo_previsto) returning id into novo_mt;
    insert into modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador, complementa_variante_ids)
      select novo_mt, v.variante_tecido_id, v.ordem, v.multiplicador, v.complementa_variante_ids from modelo_tecido_variantes v where v.modelo_tecido_id = mt.id;
  end loop;
  insert into modelo_grades (modelo_id, variante_numero, grades, grade_total) select novo, variante_numero, grades, grade_total from modelo_grades where modelo_id = doador;
  insert into _se values ('card', novo, null);
  -- envia à Explosão como a tela (authenticated + editor-a)
  perform pg_temp.claims(true);
  cad_novo := public.enviar_modelo_para_cad(novo, null, null);
  perform pg_temp.claims(false);
  insert into _se values ('cad', cad_novo, null);
  select count(*) into n from cad_tecido_variantes v join cad_tecidos ct on ct.id = v.cad_tecido_id where ct.cad_id = cad_novo;
  raise notice 'CAD % com % linhas de metragem (esperado 9)', cad_novo, n;
  if n <> 9 then raise exception 'CAD sem as 9 linhas de metragem'; end if;
  if not exists (select 1 from modelos where id = novo and enviado_cad) then raise exception 'card nao ficou enviado_cad'; end if;
  if exists (select 1 from cad k where k.id = cad_novo and k.enviado_corte) then raise exception 'CAD ja enviado ao corte (nao pode)'; end if;
end $card$;

do $oc$
declare
  t constant uuid := 'ca1b0a6f-1a51-496c-a349-9d98c154e579';
  card uuid; art uuid; itens jsonb; cab jsonb; oc uuid; n int;
begin
  select id into card from _se where chave = 'card';
  select mt.artigo_id into art from modelo_tecidos mt where mt.modelo_id = card and mt.tipo = 'tecido' order by mt.numero limit 1;
  select jsonb_agg(jsonb_build_object('id', null, 'artigo_id', art, 'artigo_numero', 1, 'variante_tecido_id', v.variante_tecido_id, 'quantidade_pedida', 100 * v.ordem, 'quantidade_recebida', 0, 'rendimento', null, 'cancelado', false, 'preco', 12.5) order by v.ordem)
    into itens
    from modelo_tecido_variantes v join modelo_tecidos mt on mt.id = v.modelo_tecido_id where mt.modelo_id = card and mt.tipo = 'tecido' and mt.numero = 1;
  cab := jsonb_build_object('numero_pedido', 'PRV-T1', 'responsavel_nome', null, 'empresa_id', null, 'representante_id', null, 'data_pedido', '2026-12-20', 'data_prevista_entrega', '2027-01-20', 'data_entrega', null,
                            'prazo_pagamento', '30', 'quantidade_prazos', 1, 'nf_url', null, 'parcelas_recebimento', '[]'::jsonb, 'status', 'encomendado');
  perform pg_temp.claims(true);
  oc := public.salvar_oc_tecido(null, cab, itens, null, null);
  perform pg_temp.claims(false);
  insert into _se values ('oc_tecido', oc, 'PRV-T1');
  select count(*) into n from ocs_tecido_itens where oc_tecido_id = oc;
  raise notice 'OC de Tecido % com % itens', oc, n;
  if n <> 3 then raise exception 'OC deveria ter 3 itens'; end if;
  if (select tenant_id from ocs_tecido where id = oc) <> t then raise exception 'OC fora da loja'; end if;
end $oc$;

select chave, id, extra from _se order by chave;
select 'REF do card', ref, status_desenvolvimento, enviado_cad, rev from modelos where id = (select id from _se where chave = 'card');
\if :commit
commit;
\echo '>>> COMMIT feito'
\else
rollback;
\echo '>>> ROLLBACK (nada ficou). Para valer: -v commit=1'
\endif
