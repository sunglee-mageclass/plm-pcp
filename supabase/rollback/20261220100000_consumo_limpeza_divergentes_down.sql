-- Inverso de 20261220100000_consumo_limpeza_divergentes: restaura do backup `_bkp_consumo_limpeza_20261220` o estado de ANTES.
-- Usa a linha MAIS ANTIGA do backup por registro. So desfaz o que ainda e exatamente o "depois" da limpeza (consumo do Plan = BOM
-- gravado; CAD ainda zerado nos 3 campos E NAO enviado ao corte); o que alguem mexeu depois FICA e e RELATADO (RAISE NOTICE: 'mantidos'),
-- nunca sobrescrito. CAD que virou ENVIADO AO CORTE depois da limpeza nunca e tocado (conta como mantido).
-- Nao apaga o backup (DROP TABLE do backup e passo manual separado, so quando o dono mandar). Idempotente. Mensagens so ASCII.
BEGIN;

SET LOCAL lock_timeout = '5s';

DO $volta$
DECLARE
  v_plan int := 0; v_cad int := 0; v_pulou_plan int := 0; v_pulou_cad int := 0;
BEGIN
  IF to_regclass('public._bkp_consumo_limpeza_20261220') IS NULL THEN
    RAISE NOTICE 'consumo_limpeza_down: backup inexistente - nada a restaurar';
    RETURN;
  END IF;

  -- "Mantidos" calculados ANTES dos UPDATEs (depois, contariam as recem-restauradas). Ja restaurado (== antes) nao e "mantido".
  SELECT count(*) INTO v_pulou_plan
    FROM (SELECT DISTINCT ON (linha_id) linha_id, antes FROM public._bkp_consumo_limpeza_20261220
           WHERE tabela = 'plan_tecido_materiais' ORDER BY linha_id, id) b
    JOIN public.plan_tecido_materiais pm ON pm.id = b.linha_id
   WHERE pm.consumo IS DISTINCT FROM (b.antes->>'consumo')::numeric
     AND pm.consumo IS DISTINCT FROM (b.antes->>'bom_consumo')::numeric;

  SELECT count(*) INTO v_pulou_cad
    FROM (SELECT DISTINCT ON (linha_id) linha_id, antes FROM public._bkp_consumo_limpeza_20261220
           WHERE tabela = 'cad_tecidos' ORDER BY linha_id, id) b
    JOIN public.cad_tecidos ct ON ct.id = b.linha_id
    JOIN public.cad cc ON cc.id = ct.cad_id
   WHERE (ct.consumo_cad IS DISTINCT FROM 0 OR ct.loss_percent_cad IS DISTINCT FROM 0 OR ct.custo_cad IS DISTINCT FROM 0 OR cc.enviado_corte)
     AND NOT (ct.consumo_cad IS NOT DISTINCT FROM (b.antes->>'consumo_cad')::numeric
              AND ct.loss_percent_cad IS NOT DISTINCT FROM (b.antes->>'loss_percent_cad')::numeric
              AND ct.custo_cad IS NOT DISTINCT FROM (b.antes->>'custo_cad')::numeric);

  -- Plan: volta para o consumo de antes se ainda vale o que a limpeza gravou (= BOM de entao).
  WITH b AS (
    SELECT DISTINCT ON (linha_id) linha_id, antes
      FROM public._bkp_consumo_limpeza_20261220
     WHERE tabela = 'plan_tecido_materiais'
     ORDER BY linha_id, id
  )
  UPDATE public.plan_tecido_materiais pm
     SET consumo = (b.antes->>'consumo')::numeric
    FROM b
   WHERE pm.id = b.linha_id
     AND pm.consumo IS NOT DISTINCT FROM (b.antes->>'bom_consumo')::numeric
     AND pm.consumo IS DISTINCT FROM (b.antes->>'consumo')::numeric;
  GET DIAGNOSTICS v_plan = ROW_COUNT;

  -- CAD: volta consumo+perda+custo se ainda esta zerado (o "depois" da limpeza).
  WITH b AS (
    SELECT DISTINCT ON (linha_id) linha_id, antes
      FROM public._bkp_consumo_limpeza_20261220
     WHERE tabela = 'cad_tecidos'
     ORDER BY linha_id, id
  )
  UPDATE public.cad_tecidos ct
     SET consumo_cad = (b.antes->>'consumo_cad')::numeric,
         loss_percent_cad = (b.antes->>'loss_percent_cad')::numeric,
         custo_cad = (b.antes->>'custo_cad')::numeric
    FROM b
   WHERE ct.id = b.linha_id
     AND ct.consumo_cad IS NOT DISTINCT FROM 0
     AND ct.loss_percent_cad IS NOT DISTINCT FROM 0
     AND ct.custo_cad IS NOT DISTINCT FROM 0
     AND NOT EXISTS (SELECT 1 FROM public.cad cc WHERE cc.id = ct.cad_id AND cc.enviado_corte);
  GET DIAGNOSTICS v_cad = ROW_COUNT;

  RAISE NOTICE 'consumo_limpeza_down: plan restaurados=% (mexidos depois, mantidos=%) | cad restaurados=% (preenchidos ou enviados ao corte depois, mantidos=%)',
    v_plan, v_pulou_plan, v_cad, v_pulou_cad;
END
$volta$;

COMMIT;
