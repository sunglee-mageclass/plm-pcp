-- Semente da medida de peso das setas (Deploy E, parte e): 1 colecao do tamanho da maior da copia local.
-- Alvo (so contagem da maior): 5 subcolecoes, 32 linhas, 502 slots (193 com card + 309 vagas), 328 materiais (216 tecido + 112 forro), 707 variantes.
-- Roda SO na copia local, SO na loja do palco ("Loja Debugger %"), com os claims do dbg-editor-a (so variavel de sessao; senha nunca usada).
-- Caminho do sistema: INSERT do cadastro (linhas, categorias, cores, artigos, variantes) + `salvar_plan_tecido` (a arvore) + `plan_tecido_criar_cards` (os cards).
-- Idempotente: se a colecao "Colecao Medida Setas" ja existe na loja, avisa e nao faz nada. Uma transacao so: falhou = nada fica.
-- Uso: medida-semente.sh (le palco/atual.json e passa -v tenant=... -v uid=...). Nada aqui grava fora de `tenant_id = :tenant`.
\set ON_ERROR_STOP on
-- o nome da colecao vem de -v nome=...; sem ele vale a colecao da medida. A 2a colecao ("estacionamento") serve para os outros usuarios ficarem numa tela igual, mas FORA do canal da colecao medida.
\if :{?nome}
\else
\set nome 'Coleção Medida Setas'
\endif
begin;
select set_config('medida.nome', :'nome', true);
select set_config('medida.tenant', :'tenant', true), set_config('medida.uid', :'uid', true);
select set_config('request.jwt.claims', json_build_object('sub', :'uid', 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', :'uid', true), set_config('request.jwt.claim.role', 'authenticated', true);

do $semente$
declare
  t uuid := current_setting('medida.tenant')::uuid;
  u uuid := current_setting('medida.uid')::uuid;
  v_ano uuid; v_mes uuid; v_col uuid;
  v_arvore jsonb; v_cards jsonb;
  n text := current_setting('medida.nome');
begin
  if not exists (select 1 from tenants where id = t and nome like 'Loja Debugger%') then
    raise exception 'GUARDA: % nao e uma loja "Loja Debugger"', t;
  end if;
  if not exists (select 1 from users where id = u and tenant_id = t) then
    raise exception 'GUARDA: o usuario % nao e da loja do palco', u;
  end if;
  if exists (select 1 from colecoes where tenant_id = t and nome = n) then
    raise notice 'JA SEMEADO: a colecao "%" ja existe nesta loja; nada foi feito.', n;
    return;
  end if;

  -- ── cadastro (so o que a loja do palco nao tem; a 2a colecao reaproveita o da 1a) ──
  if not exists (select 1 from linhas where tenant_id = t and nome = 'Linha M1') then
  insert into linhas (tenant_id, nome) select t, 'Linha M' || g from generate_series(1, 6) g;
  insert into categorias_produto (tenant_id, nome) select t, 'Categoria M' || g from generate_series(1, 4) g;
  insert into categorias_tecido (tenant_id, nome) values (t, 'Plano M'), (t, 'Malha M'), (t, 'Forro M');
  insert into cores (tenant_id, nome) select t, 'Cor M' || g from generate_series(1, 12) g;
  insert into artigos (tenant_id, nome, categoria_tecido_id, preco_por_metro, rendimento, unidade_medida, largura_estimada)
    select t, (case when g <= 36 then 'Tecido M' else 'Forro M' end) || g,
           (select id from categorias_tecido where tenant_id = t and nome = case when g <= 18 then 'Plano M' when g <= 36 then 'Malha M' else 'Forro M' end),
           20 + g, 3, 'metro', 1.5
      from generate_series(1, 48) g;
  -- 3 cores por artigo (a cor k serve o artigo n quando (k - n) mod 12 < 3)
  insert into variantes_tecido (tenant_id, artigo_id, cor_id, nome_variante)
    select t, a.id, c.id, a.nome || ' / ' || c.nome
      from (select id, nome, substring(nome from '\d+$')::int n from artigos where tenant_id = t and nome ~ '^(Tecido|Forro) M\d+$') a
      join (select id, nome, substring(nome from '\d+$')::int k from cores where tenant_id = t and nome ~ '^Cor M\d+$') c
        on ((c.k - a.n) % 12 + 12) % 12 < 3;
  end if;

  select id into v_ano from anos where tenant_id = t order by id limit 1;
  select id into v_mes from meses where tenant_id = t order by ordem limit 1;
  insert into colecoes (tenant_id, nome, ano_id, mes_id, tipo) values (t, n, v_ano, v_mes, 'orcamento') returning id into v_col;
  insert into colecao_subcolecoes (tenant_id, colecao_id, nome, ordem) select t, v_col, 'Sub M' || g, g from generate_series(1, 5) g;

  -- ── o molde das vagas: 32 linhas (6,6,7,7,6 por sub), 502 slots (22 linhas com 16 e 10 com 15), 193 cards (6 por linha + 1) ──
  create temp table _m_slots on commit drop as
  select gen_random_uuid() as slot_id, li, sub_n, idx, (idx < 6 or (li = 1 and idx = 6)) as e_card,
         row_number() over (order by li, idx) as ord
    from (select li, case when li <= 6 then 1 when li <= 12 then 2 when li <= 19 then 3 when li <= 26 then 4 else 5 end as sub_n,
                 generate_series(0, case when li <= 22 then 15 else 14 end) as idx
            from generate_series(1, 32) li) x;
  alter table _m_slots add column card_n int;
  update _m_slots s set card_n = c.n from (select slot_id, row_number() over (order by li, idx) n from _m_slots where e_card) c where c.slot_id = s.slot_id;

  -- os materiais de cada card (328: tecido 1 em 193, tecido 2 nos 23 primeiros, forro nos 112 primeiros); variantes: 2 por material e a 3a nos 51 primeiros materiais (707)
  create temp table _m_mats on commit drop as
  select s.slot_id, s.card_n, m.tipo, m.numero,
         row_number() over (order by s.card_n, m.tipo desc, m.numero) as mat_n,
         case m.tipo || m.numero when 'tecido1' then ((s.card_n - 1) % 36) + 1 when 'tecido2' then ((s.card_n + 17) % 36) + 1 else 36 + ((s.card_n - 1) % 12) + 1 end as artigo_n
    from _m_slots s
    join lateral (values ('tecido', 1), ('tecido', 2), ('forro', 1)) as m(tipo, numero)
      on (m.tipo = 'tecido' and m.numero = 1) or (m.tipo = 'tecido' and m.numero = 2 and s.card_n <= 23) or (m.tipo = 'forro' and s.card_n <= 112)
   where s.e_card;
  create temp table _m_vars on commit drop as
  select m.slot_id, m.tipo, m.numero, m.mat_n, k.k,
         (select vt.id from variantes_tecido vt join artigos a on a.id = vt.artigo_id
           where vt.tenant_id = t and a.tenant_id = t and a.nome = case when m.tipo = 'forro' then 'Forro M' else 'Tecido M' end || m.artigo_n
           order by vt.nome_variante offset (k.k - 1) limit 1) as vt_id,
         (select vt.cor_id from variantes_tecido vt join artigos a on a.id = vt.artigo_id
           where vt.tenant_id = t and a.tenant_id = t and a.nome = case when m.tipo = 'forro' then 'Forro M' else 'Tecido M' end || m.artigo_n
           order by vt.nome_variante offset (k.k - 1) limit 1) as cor_id,
         case k.k when 1 then array[7,7,14,14,7,7] when 2 then array[3,3,6,6,3,3] else array[2,2,4,4,2,2] end as qtds
    from _m_mats m join lateral generate_series(1, case when m.mat_n <= 51 then 3 else 2 end) as k(k) on true;

  -- JSON de material e de slot (o mesmo formato que a tela manda)
  create temp table _m_json on commit drop as
  select s.slot_id, s.li, s.sub_n, s.idx, s.e_card,
         jsonb_build_object('id', s.slot_id, 'modelo_id', null, 'slot_index', s.idx, 'nome', 'Peça M' || s.li || '-' || s.idx,
                            'categoria_id', (select id from categorias_produto where tenant_id = t and nome = 'Categoria M' || (((s.li - 1) % 4) + 1)),
                            'usar_estoque', false, 'referencia_paths', '[]'::jsonb, 'custos_adicionais', '[]'::jsonb, 'tamanho_tipo', 'letra', 'status', 'pendente')
         || case when s.e_card then jsonb_build_object('proporcoes', jsonb_build_object('34|PPP', 1, '36|PP', 1, '38|P', 2, '40|M', 2, '42|G', 1, '44|GG', 1)) else '{}'::jsonb end as slot_json,
         coalesce((
           select jsonb_agg(jsonb_build_object(
             'tipo', m.tipo, 'numero', m.numero, 'ordem', case when m.tipo = 'forro' then 3 else m.numero end, 'consumo', case when m.tipo = 'forro' then 0.33 else 1.57 end, 'loss_percent', 5,
             'artigo_id', (select a.id from artigos a where a.tenant_id = t and a.nome = case when m.tipo = 'forro' then 'Forro M' else 'Tecido M' end || m.artigo_n),
             'variantes', (select jsonb_agg(jsonb_build_object(
                  'variante_tecido_id', v.vt_id, 'cor_id', v.cor_id, 'ordem', v.k, 'multiplicador', 1,
                  'grades', jsonb_build_object('34|PPP', v.qtds[1], '36|PP', v.qtds[2], '38|P', v.qtds[3], '40|M', v.qtds[4], '42|G', v.qtds[5], '44|GG', v.qtds[6]),
                  'grade_total', v.qtds[1] + v.qtds[2] + v.qtds[3] + v.qtds[4] + v.qtds[5] + v.qtds[6]) order by v.k)
                from _m_vars v where v.slot_id = m.slot_id and v.tipo = m.tipo and v.numero = m.numero)
           ) order by m.tipo desc, m.numero)
           from _m_mats m where m.slot_id = s.slot_id), '[]'::jsonb) as mats
    from _m_slots s;

  select jsonb_build_object('subcolecoes', (
    select jsonb_agg(jsonb_build_object(
      'subcolecao_id', cs.id, 'ordem', cs.ordem, 'categorias_tecido', '[]'::jsonb,
      'linhas', (select jsonb_agg(jsonb_build_object(
          'linha_id', (select id from linhas where tenant_id = t and nome = 'Linha M' || (((li.li - 1) % 6) + 1)),
          'categoria_id', (select id from categorias_produto where tenant_id = t and nome = 'Categoria M' || (((li.li - 1) % 4) + 1)),
          'ordem', li.li,
          'slots', (select jsonb_agg(j.slot_json || jsonb_build_object('materiais', j.mats) order by j.idx) from _m_json j where j.li = li.li)) order by li.li)
        from (select distinct li, sub_n from _m_slots) li where li.sub_n = cs.ordem)) order by cs.ordem)
    from colecao_subcolecoes cs where cs.colecao_id = v_col)) into v_arvore;

  perform public.salvar_plan_tecido(v_col, v_arvore, null);

  -- os cards: o "Criar card" da tela, uma chamada com as 193 vagas (cada uma leva os materiais e a proporcao)
  select jsonb_agg(jsonb_build_object(
      'slot_id', j.slot_id, 'nome', j.slot_json->>'nome', 'categoria_id', j.slot_json->>'categoria_id', 'tamanho_tipo', 'letra',
      'subcolecao_id', (select cs.id from colecao_subcolecoes cs where cs.colecao_id = v_col and cs.ordem = j.sub_n),
      'linha_id', (select id from linhas where tenant_id = t and nome = 'Linha M' || (((j.li - 1) % 6) + 1)),
      'proporcoes', j.slot_json->'proporcoes', 'materiais', j.mats) order by j.li, j.idx)
    into v_cards from _m_json j where j.e_card;
  perform public.plan_tecido_criar_cards(v_col, v_cards);

  raise notice 'SEMEADO: colecao % (loja %)', v_col, t;
end
$semente$;

-- conferencia (contagens da colecao semeada) e prova de que nada ficou fora da loja do palco
select 'subcolecoes', count(*) from plan_tecido_subcolecoes ps join plan_tecido p on p.id = ps.plan_id join colecoes c on c.id = p.colecao_id where c.nome = :'nome' and c.tenant_id = :'tenant'
union all select 'linhas', count(*) from plan_tecido_linhas l join plan_tecido_subcolecoes ps on ps.id = l.sub_id join plan_tecido p on p.id = ps.plan_id join colecoes c on c.id = p.colecao_id where c.nome = :'nome' and c.tenant_id = :'tenant'
union all select 'slots', count(*) from plan_tecido_slots s join plan_tecido_linhas l on l.id = s.linha_ref_id join plan_tecido_subcolecoes ps on ps.id = l.sub_id join plan_tecido p on p.id = ps.plan_id join colecoes c on c.id = p.colecao_id where c.nome = :'nome' and c.tenant_id = :'tenant'
union all select 'slots_com_card', count(*) from plan_tecido_slots s join plan_tecido_linhas l on l.id = s.linha_ref_id join plan_tecido_subcolecoes ps on ps.id = l.sub_id join plan_tecido p on p.id = ps.plan_id join colecoes c on c.id = p.colecao_id where c.nome = :'nome' and c.tenant_id = :'tenant' and s.modelo_id is not null
union all select 'materiais', count(*) from plan_tecido_materiais m join plan_tecido_slots s on s.id = m.slot_id join plan_tecido_linhas l on l.id = s.linha_ref_id join plan_tecido_subcolecoes ps on ps.id = l.sub_id join plan_tecido p on p.id = ps.plan_id join colecoes c on c.id = p.colecao_id where c.nome = :'nome' and c.tenant_id = :'tenant'
union all select 'variantes_plano', count(*) from plan_tecido_variantes v join plan_tecido_materiais m on m.id = v.material_id join plan_tecido_slots s on s.id = m.slot_id join plan_tecido_linhas l on l.id = s.linha_ref_id join plan_tecido_subcolecoes ps on ps.id = l.sub_id join plan_tecido p on p.id = ps.plan_id join colecoes c on c.id = p.colecao_id where c.nome = :'nome' and c.tenant_id = :'tenant'
union all select 'modelos_da_colecao', count(*) from modelos m join colecoes c on c.id = m.colecao_id where c.nome = :'nome' and c.tenant_id = :'tenant'
union all select 'FORA_DA_LOJA_plan_tecido (deve ser 0)', count(*) from plan_tecido p join colecoes c on c.id = p.colecao_id where c.nome = :'nome' and (p.tenant_id is distinct from :'tenant'::uuid or c.tenant_id is distinct from :'tenant'::uuid)
union all select 'FORA_DA_LOJA_modelos (deve ser 0)', count(*) from modelos m join colecoes c on c.id = m.colecao_id where c.nome = :'nome' and m.tenant_id is distinct from :'tenant'::uuid;
commit;
