-- Volta da frente "CQ do tecido em 3 niveis" Task 2: devolve o core e o wrapper ao texto de ANTES (8 colunas; md5 9140c253a8b62fa143de052d84a1c329 / 15ae9401fc1c6901ed4070be1bab3f9f).
-- DROP + CREATE (o RETURNS TABLE encolhe; CREATE OR REPLACE nao deixa). Os mesmos 2 corpos de ANTES estao em
-- .superpowers/sdd/2026-12-08-cq-tecido-estado/mig/antes/. LIFO: RECUSA enquanto OUTRA funcao citar recebido_cq_* (Export/Dashboard da
-- mesma frente consomem as colunas - desfaca-os antes, senao quebram em runtime). Idempotente: ja no md5 de ANTES, o guarda so avisa e o script recria o MESMO texto (DROP+CREATE sem efeito; aceito).
-- Pos-condicao: as 8 colunas iguais antes/depois em todas as lojas e a ACL igual. Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- Dados: nada gravado (so funcoes). Site novo + banco de ANTES = as 3 colunas ficam undefined no front (mostra 0/—).
SET client_encoding = 'UTF8';
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '120s';

DO $guarda$
DECLARE
  v text;
  w text;
  n int;
  nomes text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._estoque_tecido_core(uuid)')));
  w := md5(pg_get_functiondef(to_regprocedure('public.estoque_tecido()')));
  IF v = '9140c253a8b62fa143de052d84a1c329' AND w = '15ae9401fc1c6901ed4070be1bab3f9f' THEN
    RAISE NOTICE 'cq_tecido_estoque_buckets_down: ja esta no texto de antes - o script segue e recria o MESMO texto (idempotente; RETURN so sai deste DO)';
    RETURN;
  END IF;
  IF v IS DISTINCT FROM 'f0090afb2a8fb5dfedb7761f962e4d24' OR w IS DISTINCT FROM 'c0f12961b77aaa0190b7caded1ecbb9c' THEN
    RAISE EXCEPTION 'cq_tecido_estoque_buckets_down: texto vivo inesperado (core %, wrapper %) - outra frente mexeu', v, w USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*), string_agg(p.oid::regprocedure::text, ', ') INTO n, nomes
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace
    AND p.oid NOT IN (to_regprocedure('public._estoque_tecido_core(uuid)'), to_regprocedure('public.estoque_tecido()'))
    AND position('recebido_cq_' in lower(p.prosrc)) > 0;  -- busca LITERAL (o _ do LIKE/ILIKE e curinga) e sem diferenciar maiusculas
  IF n <> 0 THEN
    RAISE EXCEPTION 'cq_tecido_estoque_buckets_down: ainda ha funcao(oes) lendo recebido_cq_* (%): desfaca-as antes (LIFO)', nomes USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE TEMP TABLE _cqb_antes ON COMMIT DROP AS
SELECT t.id AS tenant_id, e.variante_tecido_id, e.artigo_id, e.prev_receb_m, e.recebido_m, e.baixa, e.reservado, e.fisico, e.previsto
FROM public.tenants t CROSS JOIN LATERAL public._estoque_tecido_core(t.id) e;
CREATE TEMP TABLE _cqb_acl ON COMMIT DROP AS
SELECT p.oid::regprocedure::text AS fn,
       (SELECT string_agg(x::text, ',' ORDER BY x::text) FROM unnest(p.proacl) x) AS acl
FROM pg_proc p
WHERE p.oid IN (to_regprocedure('public._estoque_tecido_core(uuid)'), to_regprocedure('public.estoque_tecido()'));

DROP FUNCTION IF EXISTS public.estoque_tecido();
DROP FUNCTION IF EXISTS public._estoque_tecido_core(uuid);

CREATE OR REPLACE FUNCTION public._estoque_tecido_core(_tenant uuid)
 RETURNS TABLE(variante_tecido_id uuid, artigo_id uuid, prev_receb_m numeric, recebido_m numeric, baixa numeric, reservado numeric, fisico numeric, previsto numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- [medios R15 est #4] O item de ORIGEM de rolo deixou de ser excluido inteiro (a CTE origem_rolos jogava fora a parte
  -- NAO separada e as baixas dela). Agora todo item conta; a separacao de rolo e TRANSFERENCIA (sai da origem, entra no
  -- item do rolo): a baixa 'separacao_rolo' sai do recebido do item de origem e NAO entra na baixa - assim a origem conta
  -- recebido - separacao - (cortes/ajustes dela) e o "Recebido" da variante nao conta 2x o que foi separado. Fisico da
  -- variante = recebido - baixas, clamp >= 0 POR VARIANTE (inv. #4).
  -- [P-213 A, dono 01/out] card "reprovado" = status_desenvolvimento OU status_planejamento 'reprovado' (lower/coalesce):
  -- nao reserva. Resto do texto igual ao de antes.
  WITH
  itens AS (
    SELECT it.id, it.variante_tecido_id, it.artigo_id, it.quantidade_pedida, it.quantidade_recebida,
           it.substitui_item_id, oc.status,
           a.unidade_medida, COALESCE(a.rendimento, 0) AS rendimento
    FROM ocs_tecido_itens it
    JOIN ocs_tecido oc ON oc.id = it.oc_tecido_id AND oc.tenant_id = _tenant
    LEFT JOIN artigos a ON a.id = it.artigo_id
    WHERE it.variante_tecido_id IS NOT NULL
      AND COALESCE(it.cancelado, false) = false
  ),
  prev AS (
    SELECT variante_tecido_id,
           SUM(CASE WHEN unidade_medida = 'kg' THEN COALESCE(quantidade_pedida,0) * rendimento
                    ELSE COALESCE(quantidade_pedida,0) END) AS m
    FROM itens WHERE status = 'encomendado'
    GROUP BY variante_tecido_id
  ),
  separado AS (
    SELECT i.variante_tecido_id, SUM(COALESCE(b.quantidade, 0)) AS m
    FROM itens i
    JOIN estoque_tecido_baixas b ON b.oc_tecido_item_id = i.id AND b.origem = 'separacao_rolo'
    WHERE i.status = 'recebido'
    GROUP BY i.variante_tecido_id
  ),
  receb AS (
    SELECT variante_tecido_id,
           SUM(CASE WHEN unidade_medida = 'kg'
                    THEN COALESCE(quantidade_recebida, CASE WHEN substitui_item_id IS NOT NULL THEN 0 ELSE quantidade_pedida END, 0) * rendimento
                    ELSE COALESCE(quantidade_recebida, CASE WHEN substitui_item_id IS NOT NULL THEN 0 ELSE quantidade_pedida END, 0) END) AS m
    FROM itens WHERE status = 'recebido'
    GROUP BY variante_tecido_id
  ),
  baixa_led AS (
    SELECT i.variante_tecido_id, SUM(COALESCE(b.quantidade, 0)) AS m
    FROM itens i
    JOIN estoque_tecido_baixas b ON b.oc_tecido_item_id = i.id AND b.origem <> 'separacao_rolo'
    WHERE i.status = 'recebido'
    GROUP BY i.variante_tecido_id
  ),
  os_baixa AS (
    SELECT oi.variante_tecido_id, SUM(COALESCE(oi.baixa, 0)) AS m
    FROM ordens_saida_tecido_itens oi
    JOIN ordens_saida_tecido os ON os.id = oi.ordem_saida_id AND os.tenant_id = _tenant AND os.baixado
    WHERE oi.variante_tecido_id IS NOT NULL
    GROUP BY oi.variante_tecido_id
  ),
  os_reserva AS (
    SELECT oi.variante_tecido_id, SUM(COALESCE(oi.reserva, 0)) AS m
    FROM ordens_saida_tecido_itens oi
    JOIN ordens_saida_tecido os ON os.id = oi.ordem_saida_id AND os.tenant_id = _tenant AND NOT os.baixado
    WHERE oi.variante_tecido_id IS NOT NULL
    GROUP BY oi.variante_tecido_id
  ),
  grade AS (
    SELECT modelo_id, variante_numero, SUM(COALESCE(grade_total, 0)) AS gt
    FROM modelo_grades WHERE variante_numero IS NOT NULL
    GROUP BY modelo_id, variante_numero
  ),
  reserva_mod AS (
    SELECT mv.variante_tecido_id,
           SUM(COALESCE(mt.consumo,0) * (1 + COALESCE(mt.loss_percent,0)/100.0)
               * CASE
                   WHEN mt.tipo = 'tecido' AND mt.numero = 1 THEN COALESCE(g.gt,0)
                   WHEN mv.complementa_variante_ids IS NOT NULL AND cardinality(mv.complementa_variante_ids) > 0
                     THEN public._grade_soma_pares(mt.modelo_id, mv.complementa_variante_ids)
                   ELSE COALESCE(g.gt,0)   -- complementar SEM casamento = comportamento de hoje
                 END
               * COALESCE(mv.multiplicador,1)) AS m
    FROM modelo_tecido_variantes mv
    JOIN modelo_tecidos mt ON mt.id = mv.modelo_tecido_id
    JOIN modelos m ON m.id = mt.modelo_id AND m.tenant_id = _tenant
      AND lower(COALESCE(m.status_desenvolvimento,'')) <> 'reprovado'
      AND lower(COALESCE(m.status_planejamento,'')) <> 'reprovado'   -- [medios R15a P-213 A] reprovado no Planejamento tambem nao reserva
      AND NOT EXISTS (SELECT 1 FROM cad c WHERE c.modelo_id = m.id AND c.enviado_corte)
    LEFT JOIN grade g ON g.modelo_id = mt.modelo_id AND g.variante_numero = mv.ordem
    WHERE mv.variante_tecido_id IS NOT NULL
    GROUP BY mv.variante_tecido_id
  ),
  agg AS (
    SELECT v.id AS variante_tecido_id, v.artigo_id,
           COALESCE(prev.m, 0) AS prev_receb_m,
           COALESCE(receb.m, 0) - COALESCE(sep.m, 0) AS recebido_m,
           COALESCE(bl.m, 0) + COALESCE(ob.m, 0) AS baixa,
           COALESCE(rm.m, 0) + COALESCE(orr.m, 0) AS reservado
    FROM variantes_tecido v
    JOIN artigos a ON a.id = v.artigo_id AND a.tenant_id = _tenant
    LEFT JOIN prev ON prev.variante_tecido_id = v.id
    LEFT JOIN receb ON receb.variante_tecido_id = v.id
    LEFT JOIN separado sep ON sep.variante_tecido_id = v.id
    LEFT JOIN baixa_led bl ON bl.variante_tecido_id = v.id
    LEFT JOIN os_baixa ob ON ob.variante_tecido_id = v.id
    LEFT JOIN os_reserva orr ON orr.variante_tecido_id = v.id
    LEFT JOIN reserva_mod rm ON rm.variante_tecido_id = v.id
  )
  SELECT agg.variante_tecido_id, agg.artigo_id, agg.prev_receb_m, agg.recebido_m, agg.baixa, agg.reservado,
         GREATEST(0, agg.recebido_m - agg.baixa) AS fisico,
         GREATEST(0, agg.recebido_m - agg.baixa) + agg.prev_receb_m - agg.reservado AS previsto
  FROM agg
$function$
;
REVOKE ALL ON FUNCTION public._estoque_tecido_core(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._estoque_tecido_core(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.estoque_tecido()
 RETURNS TABLE(variante_tecido_id uuid, artigo_id uuid, prev_receb_m numeric, recebido_m numeric, baixa numeric, reservado numeric, fisico numeric, previsto numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.tenant_module_enabled('entrada_saida') THEN
    RAISE EXCEPTION 'Módulo entrada_saida não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT * FROM public._estoque_tecido_core(public.get_user_tenant_id());
END;
$function$
;
REVOKE ALL ON FUNCTION public.estoque_tecido() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.estoque_tecido() TO authenticated, service_role;

DO $pos$
DECLARE
  n int;
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._estoque_tecido_core(uuid)'))) IS DISTINCT FROM '9140c253a8b62fa143de052d84a1c329' THEN
    RAISE EXCEPTION 'cq_tecido_estoque_buckets_down: core nao voltou ao md5 de antes' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.estoque_tecido()'))) IS DISTINCT FROM '15ae9401fc1c6901ed4070be1bab3f9f' THEN
    RAISE EXCEPTION 'cq_tecido_estoque_buckets_down: wrapper nao voltou ao md5 de antes' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO n FROM _cqb_acl a
  JOIN (SELECT p.oid::regprocedure::text AS fn,
               (SELECT string_agg(x::text, ',' ORDER BY x::text) FROM unnest(p.proacl) x) AS acl
        FROM pg_proc p WHERE p.oid IN (to_regprocedure('public._estoque_tecido_core(uuid)'), to_regprocedure('public.estoque_tecido()'))) b USING (fn)
  WHERE a.acl IS DISTINCT FROM b.acl;
  IF n <> 0 THEN
    RAISE EXCEPTION 'cq_tecido_estoque_buckets_down: ACL das funcoes mudou (inv. 9)' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO n FROM (
    (SELECT tenant_id, variante_tecido_id, artigo_id, prev_receb_m, recebido_m, baixa, reservado, fisico, previsto FROM _cqb_antes
     EXCEPT
     SELECT t.id, e.variante_tecido_id, e.artigo_id, e.prev_receb_m, e.recebido_m, e.baixa, e.reservado, e.fisico, e.previsto FROM public.tenants t CROSS JOIN LATERAL public._estoque_tecido_core(t.id) e)
    UNION ALL
    (SELECT t.id, e.variante_tecido_id, e.artigo_id, e.prev_receb_m, e.recebido_m, e.baixa, e.reservado, e.fisico, e.previsto FROM public.tenants t CROSS JOIN LATERAL public._estoque_tecido_core(t.id) e
     EXCEPT
     SELECT tenant_id, variante_tecido_id, artigo_id, prev_receb_m, recebido_m, baixa, reservado, fisico, previsto FROM _cqb_antes)
  ) d;
  IF n <> 0 THEN
    RAISE EXCEPTION 'cq_tecido_estoque_buckets_down: % linha(s) do core mudaram', n USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
