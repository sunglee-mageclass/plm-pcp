\i sonda-oc-x-produto.sql
\echo ===== Q4
SELECT i.fam, i.dono->>'estado' est, i.card_dif, (i.dono->>'custo_fechado') cf, (i.dono->>'lacrado') lac,
  EXISTS (SELECT 1 FROM cad c WHERE c.modelo_id=i.modelo_id) tem_cad,
  EXISTS (SELECT 1 FROM cad c WHERE c.modelo_id=i.modelo_id AND coalesce(c.enviado_corte,false)) enviado,
  EXISTS (SELECT 1 FROM cad c JOIN controle_qualidade q ON q.cad_id=c.id WHERE c.modelo_id=i.modelo_id AND q.status='confirmado') cq_conf,
  EXISTS (SELECT 1 FROM cad c JOIN cad_grades g ON g.cad_id=c.id WHERE c.modelo_id=i.modelo_id AND g.grades_reais IS DISTINCT FROM g.grades_planejadas) real_dif_plan,
  count(*)
 FROM _it i WHERE i.card_dif OR (i.item IS NOT NULL AND (public._grade_comprado_prop_canon(i.item->'grade_proporcao') <> public._grade_comprado_prop_canon((SELECT grade_proporcao FROM produtos_acabados WHERE id=i.pid) ) ) )
 OR i.pid IN (SELECT pid FROM _it WHERE false)
 GROUP BY 1,2,3,4,5,6,7,8,9 ORDER BY 1,2,3,4,5,6,7,8,9;
