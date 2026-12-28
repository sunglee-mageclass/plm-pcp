-- GEMEOS "ENSAIO ..." dos cards de uso unico da PREVIA 5190 (Deploy E): mesmo estado, outra colecao ("Coleção Medida Setas", NAO a do dono), OCs "ENS-*".
-- Gerado de palco-previa-semente.sql (so as trocas: nome PREVIA->ENSAIO, OC PRV-->ENS-, colecao, chaves 38|P e 40|M ja na carga; sem as conferencias, que o palco ja fez) + 2 cards (1a)/(1b).
-- ROLLBACK por padrao; -v commit=1 grava. So cria.
-- GEMEOS do ensaio: dados da loja de teste que o roteiro do dono usa (cards "ENSAIO ...").
-- Roda SO na copia local (127.0.0.1:54422), SO na loja "Loja Debugger %" (tenant ca1b0a6f...). So CRIA; nunca apaga nem muda dado que ja existe.
-- Uma transacao so; termina com ROLLBACK a menos que se passe -v commit=1. Falhou = nada fica. Se ja existe card "ENSAIO %", para (nao duplica).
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
  if exists (select 1 from modelos where tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' and nome like 'ENSAIO %') then raise exception 'JA SEMEADO: ja existe card ENSAIO nesta loja'; end if;
end $guarda$;

create function pg_temp.pv_claims(_on boolean) returns void language sql as $$
  select set_config('request.jwt.claims', case when _on then json_build_object('sub', '281c3539-27e5-42bf-9d0e-351964e31473', 'role', 'authenticated')::text else '' end, true)
$$;

create function pg_temp.pv_card(_nome text, _origem text, _cat uuid, _status text, _preco numeric) returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into modelos (tenant_id, nome, origem, colecao_id, subcolecao, mes_id, ano_id, tamanho_tipo, status_planejamento, status_desenvolvimento, ordem_criacao_enviada, ordem_criacao_enviada_at, categoria_principal_id, preco_venda)
  values ('ca1b0a6f-1a51-496c-a349-9d98c154e579', _nome, _origem, 'eafc2c60-0cbf-4dbe-bc26-e64d95c276d2', 'Sub M1', '358b3367-f5f1-4a49-ac8e-bafda8d676f8', '03a6b4e3-b959-4f56-a8d8-37f4676442c0', 'letra', 'em_planejamento', _status, true, now(), _cat, _preco)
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
    jsonb_build_object('nome', _nome, 'grupo_id', grupo, 'categoria_id', cat, 'colecao_id', 'eafc2c60-0cbf-4dbe-bc26-e64d95c276d2', 'subcolecao', 'Sub M1'))::text;
  if _fam = 'pa' then select id into prod from produtos_acabados where modelo_id = card; else select id into prod from produtos_importados where modelo_id = card; end if;
  if prod is null then raise exception 'produto nao criado para % (ret=%)', _nome, ret; end if;
  perform pg_temp.pv_claims(false);
  if _fam = 'pa' then
    update produtos_acabados set grade_proporcao = '{"38|P":1,"40|M":1}', qtd_total = 100, valor_unitario = 50, preco_varejo_fixo = 249.90 where id = prod;
    insert into produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, cor_id, qtd) values (t, prod, 0, c1, 60), (t, prod, 1, c2, 40);
  else
    update produtos_importados set grade_proporcao = '{"38|P":1,"40|M":1}', qtd_total = 100, valor_unitario_m1 = 50 where id = prod;
    insert into produto_importado_variantes (tenant_id, produto_importado_id, ordem, cor_id, qtd) values (t, prod, 0, c1, 60), (t, prod, 1, c2, 40);
  end if;
  perform pg_temp.pv_claims(true);
  perform public._e1_grade_gravar(card, '[{"variante_numero":0,"grades":{"38|P":30,"40|M":30}},{"variante_numero":1,"grades":{"38|P":20,"40|M":20}}]'::jsonb, null, 'recusa');
  insert into _pv values (_chave, card, 'produto=' || prod);
  if _oc is not null then
    gd := jsonb_build_object('0', jsonb_build_object('38|P', jsonb_build_object('pedida', 30, 'recebida', 0, 'defeito', 0), '40|M', jsonb_build_object('pedida', 30, 'recebida', 0, 'defeito', 0)),
                             '1', jsonb_build_object('38|P', jsonb_build_object('pedida', 20, 'recebida', 0, 'defeito', 0), '40|M', jsonb_build_object('pedida', 20, 'recebida', 0, 'defeito', 0)));
    vars := jsonb_build_array(jsonb_build_object('ordem', 0, 'cor_id', c1, 'cor_apelido_id', null, 'peso', 0, 'qtd', 60), jsonb_build_object('ordem', 1, 'cor_id', c2, 'cor_apelido_id', null, 'peso', 0, 'qtd', 40));
    item := jsonb_build_object('id', null, 'nome_produto', _nome, 'grupo_id', grupo, 'grade_proporcao', '{"38|P":1,"40|M":1}'::jsonb, 'grade_detalhe', gd, 'variantes', vars, 'qtd_total', 100, 'desconto_pct', 0);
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
        update ocs_p_acabado_itens set status = 'recebido', nota_fiscal = 'NF-ENSAIO' where oc_id = oc;
        update ocs_p_acabado set status = 'recebido', nota_fiscal = 'NF-ENSAIO' where id = oc;
      else
        update ocs_importado_itens set status = 'recebido', nota_fiscal = 'NF-ENSAIO' where oc_id = oc;
        update ocs_importado set status = 'recebido', nota_fiscal = 'NF-ENSAIO' where id = oc;
      end if;
    end if;
    insert into _pv values (_chave || '_oc', oc, _oc_num);
  end if;
  perform pg_temp.pv_claims(false);
  if _fechado then update modelos set custo_fechado_em = now(), custo_fechado_por_nome = 'ENSAIO' where id = card; end if;
end $f$;

-- ───────────── bloco 1 (Correcao 2): cards comprados SEM cadastro (cada card serve a UM caso) ─────────────
select pg_temp.pv_claims(false);
insert into _pv select 'c2_1a', pg_temp.pv_card('ENSAIO (1a) PA sem categoria', 'revenda', null, 'em_modelagem', null), null;
insert into _pv select 'c2_1b', pg_temp.pv_card('ENSAIO (1b) PI sem categoria', 'importado', null, 'em_modelagem', null), null;
insert into _pv select 'c2_1c', pg_temp.pv_card('ENSAIO (1c) PI sem cadastro: Categoria e preço', 'importado', null, 'em_modelagem', null), null;
insert into _pv select 'c2_1d', pg_temp.pv_card('ENSAIO (1d) PA sem cadastro: dois Salvar', 'revenda', null, 'em_modelagem', null), null;
insert into _pv select 'c2_1e', pg_temp.pv_card('ENSAIO (1e) PI sem cadastro: Categoria sem Grupo', 'importado', null, 'em_modelagem', null), null;
-- ───────────── bloco 2 (a): cards internos com NCM vazio (e preço, que a loja ja exige) ─────────────
insert into _pv select 'a1', pg_temp.pv_card('ENSAIO (a1) Interno em Em Pilotagem sem NCM', 'interno', 'e39170a5-407d-4f27-a55e-9e58390bdbc0', 'em_pilotagem', 199.90), null;
insert into _pv select 'a2', pg_temp.pv_card('ENSAIO (a2) Interno em Aprovado sem NCM', 'interno', 'e39170a5-407d-4f27-a55e-9e58390bdbc0', 'aprovado', 199.90), null;
-- ───────────── bloco 4 (d) e 5 (b): PA/PI com produto, grade e OC ─────────────
select pg_temp.pv_comprado('d1', 'pa', 'ENSAIO (d1) PA sem OC', null, null, false);
select pg_temp.pv_comprado('d3', 'pa', 'ENSAIO (d3) PA com OC encomendada', 'ENS-D3', 'enc', false);
select pg_temp.pv_comprado('d4', 'pa', 'ENSAIO (d4) PA recebido', 'ENS-D4', 'rec', false);
select pg_temp.pv_comprado('d5', 'pa', 'ENSAIO (d5) PA custo fechado', 'ENS-D5', 'enc', true);
select pg_temp.pv_comprado('e1', 'pi', 'ENSAIO (e1) PI com OC', 'ENS-E1', 'enc', false);
-- bloco 5 passo 4: revenda COM Categoria e SEM produto
insert into _pv select 'b4', pg_temp.pv_card('ENSAIO (b4) Revenda sem produto', 'revenda', '88e0bb07-8a76-4ba7-98f2-b5c3adbad43f', 'em_modelagem', 249.90), null;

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
