CREATE TEMP TABLE _div AS
WITH prod AS (
  SELECT 'pa'::text fam, p.id, p.tenant_id, p.modelo_id, p.grupo_id, public._grade_comprado_prop_canon(p.grade_proporcao) prop, p.qtd_total FROM produtos_acabados p
  UNION ALL SELECT 'pi', p.id, p.tenant_id, p.modelo_id, p.grupo_id, public._grade_comprado_prop_canon(p.grade_proporcao), p.qtd_total FROM produtos_importados p),
vars AS (
  SELECT 'pa'::text fam, produto_acabado_id pid, ordem, cor_id, cor_apelido_id, qtd FROM produto_acabado_variantes
  UNION ALL SELECT 'pi', produto_importado_id, ordem, cor_id, cor_apelido_id, qtd FROM produto_importado_variantes),
plin AS (
  SELECT pr.fam, pr.id, v.ordem, CASE WHEN public._grupo_eh_acessorio(pr.grupo_id) OR pr.prop <> '{}'::jsonb THEN public._grade_comprado_canon(public._pa_grade_variante(pr.grupo_id, pr.prop, v.qtd)) ELSE '{}'::jsonb END g
    FROM prod pr JOIN vars v ON v.fam=pr.fam AND v.pid=pr.id WHERE v.qtd > 0),
cardl AS (SELECT mg.modelo_id, mg.variante_numero, public._grade_comprado_canon(mg.grades) g FROM modelo_grades mg WHERE public._grade_comprado_canon(mg.grades) <> '{}'::jsonb)
SELECT pr.fam, pr.id, pr.modelo_id, pr.tenant_id,
  coalesce((SELECT jsonb_object_agg(l.ordem::text, l.g) FROM plin l WHERE l.fam=pr.fam AND l.id=pr.id AND l.g <> '{}'::jsonb), '{}'::jsonb) pg,
  coalesce((SELECT jsonb_object_agg(c.variante_numero::text, c.g) FROM cardl c WHERE c.modelo_id=pr.modelo_id), '{}'::jsonb) cg
 FROM prod pr WHERE pr.modelo_id IS NOT NULL;
SELECT d.fam, d.pg <> d.cg card_dif, (public._grade_comprado_dono(d.fam,d.id)->>'estado') estado, (public._grade_comprado_dono(d.fam,d.id)->>'custo_fechado') cf, (public._grade_comprado_dono(d.fam,d.id)->>'lacrado') lac, count(*)
  FROM _div d GROUP BY 1,2,3,4,5 ORDER BY 1,2,3,4,5;
