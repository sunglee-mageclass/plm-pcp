-- Passo 0 (SO LEITURA) da migration 20261220100000_consumo_limpeza_divergentes: conta, por loja e regra, o que a limpeza vai encontrar.
-- Mesma juncao e mesmas condicoes da migration (casado por modelo+tipo+numero, sempre dentro da mesma loja).
--   R1 CAD=BOM>0 e Plan<>BOM -> Plan recebe | R2 CAD<>BOM (ambos>0) -> Plan recebe o BOM e CAD zera (salvo cortado)
--   R3 BOM=0 e CAD=0 e Plan>0 -> nada | R4 BOM=0 e CAD>0 -> CAD zera (salvo cortado)
--   "BOM=0" = linha de modelo_tecidos EXISTENTE (bom_existe) com consumo 0/NULL. Material do Plan SEM linha de BOM = SEM_BOM:
--   so relatado, NUNCA alterado (nao entra na guarda de contagem R1,R2,R3,R4).
-- Compare a linha "TOTAL" com a GUC da guarda: PGOPTIONS='-c app.consumo_limpeza_esperado=<R1>,<R2>,<R3>,<R4>'.
-- `cad_cortado` = quantos itens R2/R4 NAO terao o CAD zerado por ja terem sido enviados ao corte (conferir item a item).
WITH x AS (
  SELECT CASE
           WHEN mt.id IS NULL AND (pm.consumo > 0 OR COALESCE(ct.consumo_cad, 0) > 0)                    THEN 'SEM_BOM'
           WHEN mt.consumo > 0 AND ct.consumo_cad = mt.consumo AND pm.consumo IS DISTINCT FROM mt.consumo THEN 'R1'
           WHEN mt.consumo > 0 AND ct.consumo_cad > 0 AND ct.consumo_cad <> mt.consumo                    THEN 'R2'
           WHEN mt.id IS NOT NULL AND COALESCE(mt.consumo, 0) = 0 AND COALESCE(ct.consumo_cad, 0) = 0 AND pm.consumo > 0 THEN 'R3'
           WHEN mt.id IS NOT NULL AND COALESCE(mt.consumo, 0) = 0 AND ct.consumo_cad > 0                    THEN 'R4'
         END AS regra,
         s.tenant_id, s.modelo_id, mo.nome AS modelo, pm.tipo, pm.numero,
         pm.consumo AS plan, mt.consumo AS bom, (mt.id IS NOT NULL) AS bom_existe, ct.consumo_cad AS cad, COALESCE(c.enviado_corte, false) AS cortado
    FROM public.plan_tecido_slots s
    JOIN public.modelos mo               ON mo.id = s.modelo_id AND mo.tenant_id = s.tenant_id
    JOIN public.plan_tecido_materiais pm ON pm.slot_id = s.id
    LEFT JOIN public.modelo_tecidos mt   ON mt.modelo_id = s.modelo_id AND mt.tipo = pm.tipo AND mt.numero = pm.numero
    LEFT JOIN public.cad c               ON c.modelo_id = s.modelo_id AND c.tenant_id = s.tenant_id
    LEFT JOIN public.cad_tecidos ct      ON ct.cad_id = c.id AND ct.tipo = pm.tipo AND ct.numero = pm.numero
   WHERE s.modelo_id IS NOT NULL
)
SELECT COALESCE(t.nome, 'TOTAL') AS loja,
       count(*) FILTER (WHERE regra = 'R1') AS r1, count(*) FILTER (WHERE regra = 'R2') AS r2,
       count(*) FILTER (WHERE regra = 'R3') AS r3, count(*) FILTER (WHERE regra = 'R4') AS r4,
       count(*) FILTER (WHERE regra = 'SEM_BOM') AS sem_bom,
       count(*) FILTER (WHERE regra IN ('R2', 'R4') AND cortado) AS cad_cortado
  FROM x LEFT JOIN public.tenants t ON t.id = x.tenant_id
 WHERE regra IS NOT NULL
 GROUP BY ROLLUP (t.nome)
 ORDER BY 1;

-- Detalhe item a item (conferir antes de aplicar): R1/R2/R4 (as que mudam algo).
-- Rode a CTE acima com este SELECT final no lugar do resumo:
--   SELECT t.nome AS loja, regra, modelo, tipo, numero, plan, bom, bom_existe, cad, cortado
--     FROM x JOIN public.tenants t ON t.id = x.tenant_id WHERE regra IN ('R1','R2','R4','SEM_BOM') ORDER BY 1, 2, 3;

-- Duplicatas (a migration ABORTA se houver; aqui o dono ve ANTES - todas as consultas devem voltar 0 linhas):
--   SELECT modelo_id, tipo, numero, count(*) FROM public.modelo_tecidos GROUP BY 1,2,3 HAVING count(*) > 1;
--   SELECT cad_id, tipo, numero, count(*) FROM public.cad_tecidos GROUP BY 1,2,3 HAVING count(*) > 1;
--   SELECT modelo_id, tenant_id, count(*) FROM public.cad GROUP BY 1,2 HAVING count(*) > 1;
SELECT 'modelo_tecidos' AS tabela, count(*) AS grupos_duplicados FROM (SELECT 1 FROM public.modelo_tecidos GROUP BY modelo_id, tipo, numero HAVING count(*) > 1) d
UNION ALL SELECT 'cad_tecidos', count(*) FROM (SELECT 1 FROM public.cad_tecidos GROUP BY cad_id, tipo, numero HAVING count(*) > 1) d
UNION ALL SELECT 'cad (por modelo+loja)', count(*) FROM (SELECT 1 FROM public.cad GROUP BY modelo_id, tenant_id HAVING count(*) > 1) d;
