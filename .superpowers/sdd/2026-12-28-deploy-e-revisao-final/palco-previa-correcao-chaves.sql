-- Correcao do palco (28/dez): a loja usa as chaves de tamanho "34|PPP ... 44|GG" (tenant_config.tamanhos_grade); a semente gravou proporcao/grade com "P" e "M"
-- (a tela filtra as colunas por tenantTamanhos ∩ chaves da proporcao: com "P"/"M" ficaria sem coluna). Renomeia SO nos 5 cards "PREVIA (d*)/(e1)", nos produtos e nas 4 OCs "PRV-*" deles: P -> 38|P, M -> 40|M.
-- Uma transacao; ROLLBACK por padrao; -v commit=1 grava. Trigger desligado so durante a troca de chaves (nada numerico muda); religado antes das conferencias.
\set ON_ERROR_STOP on
\if :{?commit}
\else
\set commit 0
\endif
begin;
create function pg_temp.rk(j jsonb) returns jsonb language plpgsql immutable as $$
declare r jsonb := '{}'::jsonb; k text; v jsonb;
begin
  if j is null or jsonb_typeof(j) <> 'object' then return j; end if;
  for k, v in select * from jsonb_each(j) loop
    r := r || jsonb_build_object(case k when 'P' then '38|P' when 'M' then '40|M' else k end, pg_temp.rk(v));
  end loop;
  return r;
end $$;
create temp table _alvo as select id from modelos where tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' and (nome like 'PREVIA (d%' or nome like 'PREVIA (e1)%');
do $g$ begin if (select count(*) from _alvo) <> 5 then raise exception 'esperava 5 cards, achei %', (select count(*) from _alvo); end if; end $g$;
set local session_replication_role = replica;
update produtos_acabados set grade_proporcao = pg_temp.rk(grade_proporcao) where modelo_id in (select id from _alvo);
update produtos_importados set grade_proporcao = pg_temp.rk(grade_proporcao) where modelo_id in (select id from _alvo);
update modelo_grades set grades = pg_temp.rk(grades), grades_programada = pg_temp.rk(grades_programada) where modelo_id in (select id from _alvo);
update modelos set proporcoes = pg_temp.rk(proporcoes) where id in (select id from _alvo) and proporcoes is not null and proporcoes <> '{}'::jsonb;
update ocs_p_acabado_itens set grade_proporcao = pg_temp.rk(grade_proporcao), grade_detalhe = pg_temp.rk(grade_detalhe) where oc_id in (select id from ocs_p_acabado where numero like 'PRV-%');
update ocs_importado_itens set grade_proporcao = pg_temp.rk(grade_proporcao), grade_detalhe = pg_temp.rk(grade_detalhe) where oc_id in (select id from ocs_importado where numero like 'PRV-%');
update ocs_p_acabado set grade_proporcao = pg_temp.rk(grade_proporcao), grade_detalhe = pg_temp.rk(grade_detalhe) where numero like 'PRV-%';
update ocs_importado set grade_proporcao = pg_temp.rk(grade_proporcao), grade_detalhe = pg_temp.rk(grade_detalhe) where numero like 'PRV-%';
set local session_replication_role = origin;

do $c$
declare r record; n int; k text; msg text; d1 uuid; d3 uuid; d4 uuid; oc4 uuid; prod4 uuid; rev0 int;
begin
  -- nenhuma chave "P"/"M" sobrou, e a proporcao e o card falam as chaves da loja
  for r in select p.id, 'pa' f from produtos_acabados p where p.modelo_id in (select id from _alvo) union all select p.id, 'pi' from produtos_importados p where p.modelo_id in (select id from _alvo) loop
    select string_agg(distinct x, ',' order by x) into k from (select jsonb_object_keys(grade_proporcao) x from (select grade_proporcao from produtos_acabados where id = r.id union all select grade_proporcao from produtos_importados where id = r.id) q) z;
    if k <> '38|P,40|M' then raise exception 'proporcao do produto % com chaves %', r.id, k; end if;
  end loop;
  select count(*) into n from modelo_grades g, jsonb_object_keys(g.grades) kk where g.modelo_id in (select id from _alvo) and kk not in ('38|P','40|M');
  if n <> 0 then raise exception 'sobrou chave estranha em modelo_grades'; end if;
  select count(*) into n from jsonb_array_elements_text((select tamanhos_grade from tenant_config where tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579')) t where t in ('38|P','40|M');
  if n <> 2 then raise exception 'as chaves 38|P e 40|M nao estao em tamanhos_grade'; end if;
  select coalesce(sum(grade_total),0) into n from modelo_grades where modelo_id in (select id from _alvo);
  if n <> 500 then raise exception 'soma das grades dos 5 cards deveria ser 500, e %', n; end if;
  raise notice 'chaves OK: 38|P e 40|M em produto, card, OC; soma 500';
  for r in select id, nome from modelos where id in (select id from _alvo) order by nome loop
    raise notice 'estado % = %', r.nome, (public._grade_comprado_dono(case when r.nome like '%(e1)%' then 'pi' else 'pa' end,
        (select coalesce((select id from produtos_acabados where modelo_id = r.id), (select id from produtos_importados where modelo_id = r.id)))) ->> 'estado');
  end loop;
  select id, rev into d1, rev0 from modelos where nome like 'PREVIA (d1)%';
  select id into d3 from modelos where nome like 'PREVIA (d3)%';
  select id into d4 from modelos where nome like 'PREVIA (d4)%';
  select id into prod4 from produtos_acabados where modelo_id = d4;
  select id into oc4 from ocs_p_acabado where numero = 'PRV-D4';
  -- 4.1: salvar grade do d1 como a tela (authenticated + editor-a), dentro da proporcao e fora dela
  begin
    perform set_config('request.jwt.claims', '{"sub":"281c3539-27e5-42bf-9d0e-351964e31473","role":"authenticated"}', true); set local role authenticated;
    perform public.salvar_grade_revenda(d1, '[{"variante_numero":0,"grades":{"38|P":40,"40|M":40}},{"variante_numero":1,"grades":{"38|P":20,"40|M":20}}]'::jsonb, null);
    raise notice 'D1 grade na proporcao => SALVOU';
    raise exception 'DESFAZ';
  exception when others then reset role; if sqlerrm <> 'DESFAZ' then raise notice 'D1 grade na proporcao => RECUSOU: %', sqlerrm; end if; end;
  begin
    perform set_config('request.jwt.claims', '{"sub":"281c3539-27e5-42bf-9d0e-351964e31473","role":"authenticated"}', true); set local role authenticated;
    perform public.salvar_grade_revenda(d1, '[{"variante_numero":0,"grades":{"38|P":40,"40|M":10}},{"variante_numero":1,"grades":{"38|P":20,"40|M":20}}]'::jsonb, null);
    raise notice 'D1 grade FORA da proporcao => SALVOU (errado)';
    raise exception 'DESFAZ';
  exception when others then reset role; if sqlerrm <> 'DESFAZ' then raise notice 'D1 grade fora da proporcao => RECUSOU: %', sqlerrm; end if; end;
  -- 5.2: excluir o card com produto em OC
  begin
    perform set_config('request.jwt.claims', '{"sub":"281c3539-27e5-42bf-9d0e-351964e31473","role":"authenticated"}', true); set local role authenticated;
    delete from modelos where id = d3;
    raise notice 'D3 excluir card => EXCLUIU (errado)'; raise exception 'DESFAZ';
  exception when others then reset role; if sqlerrm <> 'DESFAZ' then raise notice 'D3 excluir card => RECUSOU: %', sqlerrm; end if; end;
  -- 5.3: desvincular OC recebida e excluir produto recebido
  begin
    perform set_config('request.jwt.claims', '{"sub":"281c3539-27e5-42bf-9d0e-351964e31473","role":"authenticated"}', true); set local role authenticated;
    perform public.vincular_oc_p_acabado(oc4, null);
    raise notice 'D4 desvincular OC => DESVINCULOU (errado)'; raise exception 'DESFAZ';
  exception when others then reset role; if sqlerrm <> 'DESFAZ' then raise notice 'D4 desvincular OC => RECUSOU: %', sqlerrm; end if; end;
  begin
    perform set_config('request.jwt.claims', '{"sub":"281c3539-27e5-42bf-9d0e-351964e31473","role":"authenticated"}', true); set local role authenticated;
    perform public.excluir_produto_acabado(prod4);
    raise notice 'D4 excluir produto => EXCLUIU (errado)'; raise exception 'DESFAZ';
  exception when others then reset role; if sqlerrm <> 'DESFAZ' then raise notice 'D4 excluir produto => RECUSOU: %', sqlerrm; end if; end;
  perform set_config('request.jwt.claims', '', true);
  if (select rev from modelos where id = d1) <> rev0 then raise exception 'o d1 mudou de rev durante o teste'; end if;
end $c$;
\if :commit
commit;
\echo '>>> COMMIT feito'
\else
rollback;
\echo '>>> ROLLBACK (nada ficou). Para valer: -v commit=1'
\endif
