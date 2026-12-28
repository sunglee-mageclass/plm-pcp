-- Palco da PREVIA 5190 do Deploy E: dados da loja de teste que o roteiro do dono usa (cards "PREVIA ...").
-- Roda SO na copia local (127.0.0.1:54422), SO na loja "Loja Debugger %" (tenant ca1b0a6f...). So CRIA; nunca apaga nem muda dado que ja existe.
-- Uma transacao so; termina com ROLLBACK a menos que se passe -v commit=1. Falhou = nada fica. Se ja existe card "PREVIA %", para (nao duplica).
-- Cards criados por SQL sem login (como os "C2 ..."): nao ganham a isenção de criação (obrig_criacao_ate fica vazio).
-- Produto/OC pelas funcoes que a tela usa, com os claims do dbg-editor-a (so variavel de sessao; senha nunca usada).
\set ON_ERROR_STOP on
\if :{?commit}
\else
\set commit 0
\endif
begin;
set local lock_timeout = '5s';
create temp table _pv (chave text primary key, id uuid, extra text);

do $guarda$
begin
  if not exists (select 1 from tenants where id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' and nome like 'Loja Debugger%') then raise exception 'GUARDA: nao e a Loja Debugger'; end if;
  if exists (select 1 from modelos where tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' and nome like 'PREVIA %') then raise exception 'JA SEMEADO: ja existe card PREVIA nesta loja'; end if;
end $guarda$;

create function pg_temp.pv_claims(_on boolean) returns void language sql as $$
  select set_config('request.jwt.claims', case when _on then json_build_object('sub', '281c3539-27e5-42bf-9d0e-351964e31473', 'role', 'authenticated')::text else '' end, true)
$$;

create function pg_temp.pv_card(_nome text, _origem text, _cat uuid, _status text, _preco numeric) returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into modelos (tenant_id, nome, origem, colecao_id, subcolecao, mes_id, ano_id, tamanho_tipo, status_planejamento, status_desenvolvimento, ordem_criacao_enviada, ordem_criacao_enviada_at, categoria_principal_id, preco_venda)
  values ('ca1b0a6f-1a51-496c-a349-9d98c154e579', _nome, _origem, 'fa77ff30-f964-4476-ad3f-636582202d8f', 'Sub M1', '358b3367-f5f1-4a49-ac8e-bafda8d676f8', '03a6b4e3-b959-4f56-a8d8-37f4676442c0', 'letra', 'em_planejamento', _status, true, now(), _cat, _preco)
  returning id into v;
  return v;
end $f$;

-- card comprado COM produto (criado por criar_produto_no_card), cores, grade espelhada no card e (opcional) OC: _oc = null | 'enc' | 'rec'
create function pg_temp.pv_comprado(_chave text, _fam text, _nome text, _oc_num text, _oc text, _fechado boolean) returns void language plpgsql as $f$
declare
  t constant uuid := 'ca1b0a6f-1a51-496c-a349-9d98c154e579';
  grupo constant uuid := '0cb6a57a-e8b5-4909-901a-c23292192520';
  cat uuid := case _fam when 'pa' then '88e0bb07-8a76-4ba7-98f2-b5c3adbad43f'::uuid else '5b2c3bd7-3b3d-4083-8f19-a96184560aff'::uuid end;
  card uuid; prod uuid; oc uuid; c1 uuid; c2 uuid; gd jsonb; vars jsonb; item jsonb; ret text;
begin
  select id into c1 from cores where tenant_id = t and nome = 'Cor M1';
  select id into c2 from cores where tenant_id = t and nome = 'Cor M2';
  card := pg_temp.pv_card(_nome, case _fam when 'pa' then 'revenda' else 'importado' end, cat, 'em_modelagem', 249.90);
  perform pg_temp.pv_claims(true);
  ret := public.criar_produto_no_card(_fam, card,
    jsonb_build_object('nome', _nome, 'grupo_id', grupo, 'categoria_id', cat, 'colecao_id', 'fa77ff30-f964-4476-ad3f-636582202d8f', 'subcolecao', 'Sub M1'))::text;
  if _fam = 'pa' then select id into prod from produtos_acabados where modelo_id = card; else select id into prod from produtos_importados where modelo_id = card; end if;
  if prod is null then raise exception 'produto nao criado para % (ret=%)', _nome, ret; end if;
  perform pg_temp.pv_claims(false);
  if _fam = 'pa' then
    update produtos_acabados set grade_proporcao = '{"P":1,"M":1}', qtd_total = 100, valor_unitario = 50, preco_varejo_fixo = 249.90 where id = prod;
    insert into produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, cor_id, qtd) values (t, prod, 0, c1, 60), (t, prod, 1, c2, 40);
  else
    update produtos_importados set grade_proporcao = '{"P":1,"M":1}', qtd_total = 100, valor_unitario_m1 = 50 where id = prod;
    insert into produto_importado_variantes (tenant_id, produto_importado_id, ordem, cor_id, qtd) values (t, prod, 0, c1, 60), (t, prod, 1, c2, 40);
  end if;
  perform pg_temp.pv_claims(true);
  perform public._e1_grade_gravar(card, '[{"variante_numero":0,"grades":{"P":30,"M":30}},{"variante_numero":1,"grades":{"P":20,"M":20}}]'::jsonb, null, 'recusa');
  insert into _pv values (_chave, card, 'produto=' || prod);
  if _oc is not null then
    gd := jsonb_build_object('0', jsonb_build_object('P', jsonb_build_object('pedida', 30, 'recebida', 0, 'defeito', 0), 'M', jsonb_build_object('pedida', 30, 'recebida', 0, 'defeito', 0)),
                             '1', jsonb_build_object('P', jsonb_build_object('pedida', 20, 'recebida', 0, 'defeito', 0), 'M', jsonb_build_object('pedida', 20, 'recebida', 0, 'defeito', 0)));
    vars := jsonb_build_array(jsonb_build_object('ordem', 0, 'cor_id', c1, 'cor_apelido_id', null, 'peso', 0, 'qtd', 60), jsonb_build_object('ordem', 1, 'cor_id', c2, 'cor_apelido_id', null, 'peso', 0, 'qtd', 40));
    item := jsonb_build_object('id', null, 'nome_produto', _nome, 'grupo_id', grupo, 'grade_proporcao', '{"P":1,"M":1}'::jsonb, 'grade_detalhe', gd, 'variantes', vars, 'qtd_total', 100, 'desconto_pct', 0);
    if _fam = 'pa' then
      insert into ocs_p_acabado (tenant_id, numero, status) values (t, _oc_num, 'encomendado') returning id into oc;
      perform public.salvar_oc_p_acabado_itens(oc, '{}'::jsonb, jsonb_build_array(item || jsonb_build_object('produto_acabado_id', prod, 'valor_unitario', 50)), null);
    else
      insert into ocs_importado (tenant_id, numero, status) values (t, _oc_num, 'encomendado') returning id into oc;
      perform public.salvar_oc_importado_itens(oc, '{}'::jsonb, jsonb_build_array(item || jsonb_build_object('produto_importado_id', prod, 'valor_unitario_m1', 50)), '[]'::jsonb, null);
    end if;
    perform pg_temp.pv_claims(false);
    if _oc = 'rec' then
      if _fam = 'pa' then
        update ocs_p_acabado_itens set status = 'recebido', nota_fiscal = 'NF-PREVIA' where oc_id = oc;
        update ocs_p_acabado set status = 'recebido', nota_fiscal = 'NF-PREVIA' where id = oc;
      else
        update ocs_importado_itens set status = 'recebido', nota_fiscal = 'NF-PREVIA' where oc_id = oc;
        update ocs_importado set status = 'recebido', nota_fiscal = 'NF-PREVIA' where id = oc;
      end if;
    end if;
    insert into _pv values (_chave || '_oc', oc, _oc_num);
  end if;
  perform pg_temp.pv_claims(false);
  if _fechado then update modelos set custo_fechado_em = now(), custo_fechado_por_nome = 'PREVIA' where id = card; end if;
end $f$;

-- ───────────── bloco 1 (Correcao 2): cards comprados SEM cadastro (cada card serve a UM caso) ─────────────
select pg_temp.pv_claims(false);
insert into _pv select 'c2_1c', pg_temp.pv_card('PREVIA (1c) PI sem cadastro: Categoria e preço', 'importado', null, 'em_modelagem', null), null;
insert into _pv select 'c2_1d', pg_temp.pv_card('PREVIA (1d) PA sem cadastro: dois Salvar', 'revenda', null, 'em_modelagem', null), null;
insert into _pv select 'c2_1e', pg_temp.pv_card('PREVIA (1e) PI sem cadastro: Categoria sem Grupo', 'importado', null, 'em_modelagem', null), null;
-- ───────────── bloco 2 (a): cards internos com NCM vazio (e preço, que a loja ja exige) ─────────────
insert into _pv select 'a1', pg_temp.pv_card('PREVIA (a1) Interno em Em Pilotagem sem NCM', 'interno', 'e39170a5-407d-4f27-a55e-9e58390bdbc0', 'em_pilotagem', 199.90), null;
insert into _pv select 'a2', pg_temp.pv_card('PREVIA (a2) Interno em Aprovado sem NCM', 'interno', 'e39170a5-407d-4f27-a55e-9e58390bdbc0', 'aprovado', 199.90), null;
-- ───────────── bloco 4 (d) e 5 (b): PA/PI com produto, grade e OC ─────────────
select pg_temp.pv_comprado('d1', 'pa', 'PREVIA (d1) PA sem OC', null, null, false);
select pg_temp.pv_comprado('d3', 'pa', 'PREVIA (d3) PA com OC encomendada', 'PRV-D3', 'enc', false);
select pg_temp.pv_comprado('d4', 'pa', 'PREVIA (d4) PA recebido', 'PRV-D4', 'rec', false);
select pg_temp.pv_comprado('d5', 'pa', 'PREVIA (d5) PA custo fechado', 'PRV-D5', 'enc', true);
select pg_temp.pv_comprado('e1', 'pi', 'PREVIA (e1) PI com OC', 'PRV-E1', 'enc', false);
-- bloco 5 passo 4: revenda COM Categoria e SEM produto
insert into _pv select 'b4', pg_temp.pv_card('PREVIA (b4) Revenda sem produto', 'revenda', '88e0bb07-8a76-4ba7-98f2-b5c3adbad43f', 'em_modelagem', 249.90), null;

-- ───────────── CONFERENCIAS DE COMPORTAMENTO (tudo desfeito no fim de cada bloco) ─────────────
do $conf$
declare
  t constant uuid := 'ca1b0a6f-1a51-496c-a349-9d98c154e579';
  r record; v jsonb; n int; msg text;
begin
  -- estado de cada PA/PI pela regra do banco (a mesma que a tela le)
  for r in select chave, id from _pv where chave in ('d1','d3','d4','d5','e1') loop
    v := public._grade_comprado_dono(case when r.chave = 'e1' then 'pi' else 'pa' end, (select substring(extra from 9)::uuid from _pv where chave = r.chave));
    raise notice 'ESTADO % = % (oc %) custo_fechado=%', r.chave, v->>'estado', v->>'oc_numero', v->>'custo_fechado';
    if r.chave = 'd1' and v->>'estado' <> 'livre' then raise exception 'd1 deveria ser livre'; end if;
    if r.chave in ('d3','d5','e1') and v->>'estado' <> 'oc' then raise exception '% deveria ter OC encomendada', r.chave; end if;
    if r.chave = 'd4' and v->>'estado' <> 'real' then raise exception 'd4 deveria ser real (recebido)'; end if;
    if r.chave = 'd5' and (v->>'custo_fechado') <> 'true' then raise exception 'd5 deveria ter custo fechado'; end if;
  end loop;
  -- grade espelhada no card = grade do produto
  for r in select chave, id from _pv where chave in ('d1','d3','d4','d5','e1') loop
    select coalesce(sum(grade_total), 0) into n from modelo_grades where modelo_id = r.id;
    raise notice 'GRADE do card % soma % (esperado 100)', r.chave, n;
    if n <> 100 then raise exception 'grade do card % nao soma 100', r.chave; end if;
  end loop;
  -- REF do card = REF do produto (espelho 1:1)
  for r in select p.chave, m.ref as ref_card, coalesce(pa.ref, pi.ref) as ref_prod from _pv p join modelos m on m.id = p.id
             left join produtos_acabados pa on pa.modelo_id = p.id left join produtos_importados pi on pi.modelo_id = p.id where p.chave in ('d1','d3','d4','d5','e1') loop
    raise notice 'REF % card=% produto=%', r.chave, r.ref_card, r.ref_prod;
    if r.ref_card is distinct from r.ref_prod then raise exception 'REF diferente em %', r.chave; end if;
  end loop;
  -- o "i" do Excluir: os 4 cards com OC aparecem em cards_com_oc
  perform pg_temp.pv_claims(true);
  select count(*) into n from public.cards_com_oc((select array_agg(id) from _pv where chave in ('d3','d4','d5','e1')));
  raise notice 'cards_com_oc devolve % de 4', n;
  if n <> 4 then raise exception 'cards_com_oc nao devolveu os 4'; end if;
  perform pg_temp.pv_claims(false);
end $conf$;

-- (b4): "Criar produto acabado" funciona neste card (desfeito)
do $b4$
declare card uuid; msg text;
begin
  select id into card from _pv where chave = 'b4';
  begin
    perform pg_temp.pv_claims(true);
    perform public.criar_produto_no_card('pa', card, jsonb_build_object('nome', 'PREVIA (b4) Revenda sem produto', 'grupo_id', '0cb6a57a-e8b5-4909-901a-c23292192520', 'categoria_id', '88e0bb07-8a76-4ba7-98f2-b5c3adbad43f', 'colecao_id', 'fa77ff30-f964-4476-ad3f-636582202d8f', 'subcolecao', 'Sub M1'));
    if not exists (select 1 from produtos_acabados where modelo_id = card) then raise exception 'b4: produto nao nasceu'; end if;
    raise exception 'DESFAZ';
  exception when others then
    perform pg_temp.pv_claims(false);
    if sqlerrm <> 'DESFAZ' then raise; end if;
  end;
  if exists (select 1 from produtos_acabados where modelo_id = card) then raise exception 'b4: o teste nao desfez'; end if;
  raise notice 'b4 OK: criar_produto_no_card funciona e foi desfeito';
end $b4$;

-- (a): o dono liga NCM + "a partir daqui" em Corte de Piloto I + NCM "A partir de" Em Pilotagem (SIMULADO e DESFEITO): o que a tela promete tem de acontecer
do $a$
declare a1 uuid; a2 uuid; d1 uuid; msg text; cfg0 jsonb;
begin
  select id into a1 from _pv where chave = 'a1'; select id into a2 from _pv where chave = 'a2'; select id into d1 from _pv where chave = 'd1';
  begin
    update tenant_config set obrig_colunas = obrig_colunas || jsonb_build_object('proprio', jsonb_build_object('ncm_preenchido', 'em_pilotagem'), 'inicio', jsonb_build_object('proprio', 'corte_piloto_1'))
     where tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579';
    update tenant_config_obrig_permitidos set campos = '{preco_venda_preenchido,ncm_preenchido}' where tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579';
    perform pg_temp.pv_claims(true);
    set local role authenticated;
    -- a1: Salvar outro campo => recusa citando so o NCM
    begin update modelos set descricao_produto = 'teste' where id = a1; raise exception 'A1_PASSOU_SEM_RECUSA';
    exception when others then msg := sqlerrm; end;
    raise notice 'A1 salvar outro campo => %', msg;
    if msg not like '%ncm_preenchido%' or msg like '%preco_venda_preenchido%' then raise exception 'a1: a recusa deveria citar SO o NCM: %', msg; end if;
    -- a1: mover para a coluna seguinte
    begin update modelos set status_desenvolvimento = 'prova_roupa_1' where id = a1; raise exception 'A1_MOVEU_SEM_RECUSA';
    exception when others then msg := sqlerrm; end;
    raise notice 'A1 mover => %', msg;
    if msg not like '%ncm_preenchido%' then raise exception 'a1: mover deveria recusar pelo NCM: %', msg; end if;
    -- a2 (Aprovado): salvar outro campo
    begin update modelos set descricao_produto = 'teste' where id = a2; raise exception 'A2_PASSOU_SEM_RECUSA';
    exception when others then msg := sqlerrm; end;
    raise notice 'A2 salvar outro campo => %', msg;
    if msg not like '%ncm_preenchido%' then raise exception 'a2: a recusa deveria citar o NCM: %', msg; end if;
    -- comprado com preco (d1): o Salvar de outro campo NAO pode recusar por preco
    update modelos set descricao_produto = 'teste' where id = d1;
    raise notice 'D1 salvar outro campo => passou (o preco ja esta no produto)';
    -- com o NCM preenchido o a1 salva (so o NCM faltava)
    update modelos set ncm = '61091000', descricao_produto = 'teste' where id = a1;
    raise notice 'A1 com NCM preenchido => salva';
    raise exception 'DESFAZ';
  exception when others then
    reset role; perform pg_temp.pv_claims(false);
    if sqlerrm <> 'DESFAZ' then raise; end if;
  end;
  if (select ncm from modelos where id = a1) is not null then raise exception 'a1: o teste nao desfez o NCM'; end if;
  raise notice 'bloco (a) OK: simulado e desfeito';
end $a$;

-- resultado
select chave, id, extra from _pv order by chave;
select m.nome, m.origem, m.status_desenvolvimento, m.ref, m.rev, m.preco_venda, m.obrig_criacao_ate from modelos m where m.id in (select id from _pv where chave not like '%\_oc' escape '\') order by m.nome;
\if :commit
commit;
\echo '>>> COMMIT feito'
\else
rollback;
\echo '>>> ROLLBACK (nada ficou). Para valer: -v commit=1'
\endif
