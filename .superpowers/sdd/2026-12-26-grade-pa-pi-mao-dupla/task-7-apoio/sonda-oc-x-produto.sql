\i sonda-divergentes-card-produto.sql
CREATE TEMP TABLE _it AS
SELECT d.fam, d.id pid, d.modelo_id, d.tenant_id, d.pg <> d.cg card_dif, (public._grade_comprado_dono(d.fam,d.id)) dono,
  CASE WHEN d.fam='pa' THEN (SELECT to_jsonb(i) FROM ocs_p_acabado_itens i WHERE i.id = (public._grade_comprado_dono(d.fam,d.id)->>'item_id')::uuid)
       ELSE (SELECT to_jsonb(i) FROM ocs_importado_itens i WHERE i.id = (public._grade_comprado_dono(d.fam,d.id)->>'item_id')::uuid) END item
 FROM _div d;
SELECT count(*) FROM _it WHERE item IS NOT NULL;
-- OC != produto
WITH x AS (
 SELECT i.*, 
  CASE WHEN i.fam='pa' THEN (SELECT jsonb_build_object('prop', public._grade_comprado_prop_canon(p.grade_proporcao), 'qtd', p.qtd_total, 'grupo', p.grupo_id) FROM produtos_acabados p WHERE p.id=i.pid)
       ELSE (SELECT jsonb_build_object('prop', public._grade_comprado_prop_canon(p.grade_proporcao), 'qtd', p.qtd_total, 'grupo', p.grupo_id) FROM produtos_importados p WHERE p.id=i.pid) END pj,
  CASE WHEN i.fam='pa' THEN (SELECT coalesce(jsonb_agg(jsonb_build_array(v.ordem, v.cor_id, v.cor_apelido_id, v.qtd) ORDER BY v.ordem),'[]') FROM produto_acabado_variantes v WHERE v.produto_acabado_id=i.pid)
       ELSE (SELECT coalesce(jsonb_agg(jsonb_build_array(v.ordem, v.cor_id, v.cor_apelido_id, v.qtd) ORDER BY v.ordem),'[]') FROM produto_importado_variantes v WHERE v.produto_importado_id=i.pid) END pv
 FROM _it i WHERE i.item IS NOT NULL)
SELECT x.fam, x.dono->>'estado' est, x.item->>'status' st, x.card_dif,
  public._grade_comprado_prop_canon(x.item->'grade_proporcao') <> (x.pj->'prop') prop_dif,
  (x.item->>'qtd_total')::int <> (x.pj->>'qtd')::int qtd_dif,
  (SELECT coalesce(jsonb_agg(jsonb_build_array((e->>'ordem')::int, nullif(e->>'cor_id',''), nullif(e->>'cor_apelido_id',''), (SELECT coalesce(sum((g.value#>>'{}')::numeric),0)::int FROM jsonb_each(public._pa_grade_pedida_only(x.item->'grade_detalhe')->(e->>'ordem')) g)) ORDER BY (e->>'ordem')::int),'[]') FROM jsonb_array_elements(x.item->'variantes') e) IS DISTINCT FROM (SELECT coalesce(jsonb_agg(jsonb_build_array(a->0, CASE WHEN a->>1 IS NULL THEN 'null'::jsonb ELSE a->1 END, a->2, a->3)),'[]') FROM jsonb_array_elements(x.pv) a) cores_dif,
  jsonb_array_length(x.item->'variantes')=0 sem_cores,
  (x.item->>'grupo_id') IS NOT NULL AND (x.item->>'grupo_id') <> (x.pj->>'grupo') grupo_dif,
  count(*)
 FROM x GROUP BY 1,2,3,4,5,6,7,8,9 ORDER BY 1,2,3,4,5,6,7,8,9;
