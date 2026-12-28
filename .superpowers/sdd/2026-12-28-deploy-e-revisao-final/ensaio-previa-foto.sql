-- Foto do estado da loja de teste (só leitura): prova que o ensaio não gastou card de uso único do dono e que a config voltou igual.
-- Rodar ANTES e DEPOIS do ensaio e comparar a saída. Só cópia local 127.0.0.1:54422.
\pset format unaligned
\pset tuples_only on
select 'card|' || m.nome || '|rev=' || m.rev || '|' || md5(to_jsonb(m)::text) from modelos m
 where m.tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' and (m.nome like 'PREVIA %' or m.nome like 'C2 %') order by m.nome;
select 'produto_pa|' || p.id || '|' || md5(to_jsonb(p)::text) from produtos_acabados p where p.modelo_id in (select id from modelos where tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' and nome like 'PREVIA %') order by p.id;
select 'produto_pi|' || p.id || '|' || md5(to_jsonb(p)::text) from produtos_importados p where p.modelo_id in (select id from modelos where tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' and nome like 'PREVIA %') order by p.id;
select 'oc_pa|' || o.numero || '|' || o.status || '|' || md5(to_jsonb(o)::text) from ocs_p_acabado o where o.numero like 'PRV-%' and o.tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' order by 1;
select 'oc_pi|' || o.numero || '|' || o.status || '|' || md5(to_jsonb(o)::text) from ocs_importado o where o.numero like 'PRV-%' and o.tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' order by 1;
select 'oc_pa_itens|' || o.numero || '|' || md5(coalesce((select jsonb_agg(to_jsonb(i) order by i.id)::text from ocs_p_acabado_itens i where i.oc_id = o.id), '')) from ocs_p_acabado o where o.numero like 'PRV-%' and o.tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' order by 1;
select 'oc_pi_itens|' || o.numero || '|' || md5(coalesce((select jsonb_agg(to_jsonb(i) order by i.id)::text from ocs_importado_itens i where i.oc_id = o.id), '')) from ocs_importado o where o.numero like 'PRV-%' and o.tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' order by 1;
select 'grades_card|' || m.nome || '|' || md5(coalesce((select jsonb_agg(to_jsonb(g) order by g.variante_numero)::text from modelo_grades g where g.modelo_id = m.id), '')) from modelos m where m.tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579' and m.nome like 'PREVIA %' order by 1;
select 'tenant_config|' || md5(to_jsonb(t)::text) from tenant_config t where t.tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579';
select 'obrig_permitidos|' || coalesce(md5(string_agg(to_jsonb(o)::text, ',' order by o.id::text)), 'vazio') from tenant_config_obrig_permitidos o where o.tenant_id = 'ca1b0a6f-1a51-496c-a349-9d98c154e579';
