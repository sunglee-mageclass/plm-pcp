-- Frente "CQ do tecido como estado em 3 niveis" — Task 2 (banco). O _estoque_tecido_core ganha 3 colunas de bucket em METROS:
-- recebido_cq_ok_m / recebido_cq_pendente_m / recebido_cq_alerta_m (por variante, itens de OC RECEBIDA nao cancelados, mesma conversao
-- kg->m do CTE receb, liquidos da separacao de rolo do proprio item) e a RPC estoque_tecido() as repassa (aba Estoque do front).
-- Spec docs/superpowers/specs/2026-12-08-cq-tecido-estado-design.md; plano docs/superpowers/plans/2026-12-08-cq-tecido-estado.md (Task 2).
-- GERADA por .superpowers/sdd/2026-12-08-cq-tecido-estado/mig/gerar-cq-buckets.mjs sobre o texto VIVO de ANTES (guardado em
-- mig/antes/) por troca de texto por ancora. NUNCA editar os corpos a mao (gerar de novo).
-- Regra por item (espelho de src/lib/cq-tecido-estado.ts; anti-drift: tests/integration/cq-tecido-estoque.test.ts pela fixture
-- tests/fixtures/cq-tecido-estado-casos.ts): Alerta = cq_alerta_status em ('alertado','troca_pendente'); OK = cq_ok e sem alerta em aberto;
-- Pendente = o resto. Invariante: ok + pendente + alerta = recebido_m (a pos-condicao confere em TODAS as variantes de TODAS as lojas).
-- ACRESCIMO PURO: fisico/previsto/recebido_m/baixa/reservado/prev_receb_m INALTERADOS (a pos-condicao compara o antes/depois de TODAS as lojas).
-- ATENCAO (DROP + CREATE, nao CREATE OR REPLACE): o Postgres NAO deixa mudar o RETURNS TABLE de funcao existente (42P13). Os 2 DROPs e
-- os 2 CREATEs estao na MESMA transacao (ninguem ve a funcao sumida); nenhuma outra funcao/visao depende dos 2 por pg_depend (conferido) e
-- todo chamador do core escolhe colunas POR NOME (o unico SELECT * e o do wrapper, atualizado aqui). ACL recriada igual a de antes
-- (core: so postgres+service_role - inv. 9; wrapper: authenticated+service_role) e CONFERIDA na pos-condicao.
-- O md5 do core muda: guardas antigas que PINAM 9140c253 (20261103177000, 20261103199200 - so dependencia) valem para quem aplica antes desta.
-- Pino do anti-drift do EXTRATO (tests/integration/urg-a3-extrato.test.ts le o ULTIMO arquivo com estas 3 linhas): o core so ganhou COLUNAS
-- (o extrato espelha recebido/baixa/fisico por NOME; a varredura supabase/consultas/urg_r3_extrato_varredura.sql deu 0 nos 6 contadores
-- com este texto). Aviamento/etiqueta NAO mudam aqui (so repinados, mesmos md5 da 199200).
--   public._estoque_tecido_core(uuid)  (espelhado; exigido) f0090afb2a8fb5dfedb7761f962e4d24
--   public._estoque_aviamento_core(uuid)  (espelhado; exigido) 439093c8501001c17e71f283b1dcef92
--   public._estoque_etiqueta_core(uuid)  (espelhado; exigido) de6eeb18e1e15cf8137a6560e451fa0f
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._estoque_tecido_core(uuid)
--     ANTES  9140c253a8b62fa143de052d84a1c329
--     DEPOIS f0090afb2a8fb5dfedb7761f962e4d24
--   public.estoque_tecido()
--     ANTES  15ae9401fc1c6901ed4070be1bab3f9f
--     DEPOIS c0f12961b77aaa0190b7caded1ecbb9c
-- ====================================================================================
-- Travas: DROP FUNCTION toma AccessExclusive no OBJETO funcao (nao em tabela; ms) — quem chama a funcao no mesmo instante espera o COMMIT;
-- lock_timeout 1500ms (55P03/40P01 = nada mudou, rodar de novo). Nada em auth/storage/realtime. Qualquer hora; preferir horario calmo.
-- Idempotente (md5 aceita ANTES ou DEPOIS; 2a vez = mesmos md5). Volta: supabase/rollback/20261224200000_cq_tecido_estoque_buckets_down.sql.
-- Banco ANTES do site (site novo + banco velho = as 3 colunas chegam undefined/0; site velho + banco novo = colunas extras ignoradas = ok).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '120s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._estoque_tecido_core(uuid)', '9140c253a8b62fa143de052d84a1c329', 'f0090afb2a8fb5dfedb7761f962e4d24'),
      ('public.estoque_tecido()', '15ae9401fc1c6901ed4070be1bab3f9f', 'c0f12961b77aaa0190b7caded1ecbb9c')
    ) AS x(f, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.f)));
    IF v IS NULL OR v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'cq_tecido_estoque_buckets: % com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.f, coalesce(v, 'ausente')
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- foto de ANTES (todas as lojas): as 8 colunas que NAO podem mudar + a ACL das 2 funcoes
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
 RETURNS TABLE(variante_tecido_id uuid, artigo_id uuid, prev_receb_m numeric, recebido_m numeric, baixa numeric, reservado numeric, fisico numeric, previsto numeric, recebido_cq_ok_m numeric, recebido_cq_pendente_m numeric, recebido_cq_alerta_m numeric)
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
  -- [cq-tecido-estado, 08/dez] CQ do tecido em 3 niveis. ACRESCIMO PURO: so as 3 colunas recebido_cq_{ok,pendente,alerta}_m
  -- (em METROS) sao novas; fisico/previsto/recebido_m/baixa/reservado/prev_receb_m seguem a MESMA conta de antes. Regra por item de
  -- OC RECEBIDA nao cancelada (espelha src/lib/cq-tecido-estado.ts; anti-drift pela fixture tests/fixtures/cq-tecido-estado-casos.ts):
  --   Alerta   = cq_alerta_status em ('alertado','troca_pendente')  (vence o cq_ok);
  --   OK       = cq_ok = true e sem alerta em aberto;
  --   Pendente = o resto (alerta resolvido com cq_ok=false continua pendente).
  -- COALESCE nos 2 campos: o CASE nunca devolve NULL (IN com NULL daria NULL, nao false). Metros = a MESMA conversao do CTE
  -- receb (kg x rendimento; reposicao de troca sem recebida = 0) MENOS a separacao de rolo DO PROPRIO item (transferencia: sai do
  -- item de origem, que e quem carrega o estado) - assim ok + pendente + alerta = recebido_m por variante.
  WITH
  itens AS (
    SELECT it.id, it.variante_tecido_id, it.artigo_id, it.quantidade_pedida, it.quantidade_recebida,
           it.substitui_item_id, it.cq_ok, it.cq_alerta_status, oc.status,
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
  sep_item AS (  -- [cq-tecido-estado] separacao de rolo POR ITEM (espelho do separado, que soma por variante)
    SELECT i.id AS item_id, SUM(COALESCE(b.quantidade, 0)) AS m
    FROM itens i
    JOIN estoque_tecido_baixas b ON b.oc_tecido_item_id = i.id AND b.origem = 'separacao_rolo'
    WHERE i.status = 'recebido'
    GROUP BY i.id
  ),
  receb_cq AS (  -- [cq-tecido-estado] espelho do receb repartido pelo estado de CQ do item (3 buckets em metros)
    SELECT x.variante_tecido_id,
           SUM(x.m) FILTER (WHERE x.estado = 'ok')       AS ok_m,
           SUM(x.m) FILTER (WHERE x.estado = 'pendente') AS pendente_m,
           SUM(x.m) FILTER (WHERE x.estado = 'alerta')   AS alerta_m
    FROM (
      SELECT i.variante_tecido_id,
             CASE WHEN COALESCE(i.cq_alerta_status::text, '') IN ('alertado', 'troca_pendente') THEN 'alerta'
                  WHEN COALESCE(i.cq_ok, false) THEN 'ok'
                  ELSE 'pendente' END AS estado,
             (CASE WHEN i.unidade_medida = 'kg'
                   THEN COALESCE(i.quantidade_recebida, CASE WHEN i.substitui_item_id IS NOT NULL THEN 0 ELSE i.quantidade_pedida END, 0) * i.rendimento
                   ELSE COALESCE(i.quantidade_recebida, CASE WHEN i.substitui_item_id IS NOT NULL THEN 0 ELSE i.quantidade_pedida END, 0) END)
             - COALESCE(s.m, 0) AS m
      FROM itens i
      LEFT JOIN sep_item s ON s.item_id = i.id
      WHERE i.status = 'recebido'
    ) x
    GROUP BY x.variante_tecido_id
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
           COALESCE(rm.m, 0) + COALESCE(orr.m, 0) AS reservado,
           COALESCE(rcq.ok_m, 0) AS recebido_cq_ok_m,
           COALESCE(rcq.pendente_m, 0) AS recebido_cq_pendente_m,
           COALESCE(rcq.alerta_m, 0) AS recebido_cq_alerta_m
    FROM variantes_tecido v
    JOIN artigos a ON a.id = v.artigo_id AND a.tenant_id = _tenant
    LEFT JOIN prev ON prev.variante_tecido_id = v.id
    LEFT JOIN receb ON receb.variante_tecido_id = v.id
    LEFT JOIN receb_cq rcq ON rcq.variante_tecido_id = v.id
    LEFT JOIN separado sep ON sep.variante_tecido_id = v.id
    LEFT JOIN baixa_led bl ON bl.variante_tecido_id = v.id
    LEFT JOIN os_baixa ob ON ob.variante_tecido_id = v.id
    LEFT JOIN os_reserva orr ON orr.variante_tecido_id = v.id
    LEFT JOIN reserva_mod rm ON rm.variante_tecido_id = v.id
  )
  SELECT agg.variante_tecido_id, agg.artigo_id, agg.prev_receb_m, agg.recebido_m, agg.baixa, agg.reservado,
         GREATEST(0, agg.recebido_m - agg.baixa) AS fisico,
         GREATEST(0, agg.recebido_m - agg.baixa) + agg.prev_receb_m - agg.reservado AS previsto,
         agg.recebido_cq_ok_m, agg.recebido_cq_pendente_m, agg.recebido_cq_alerta_m
  FROM agg
$function$
;
REVOKE ALL ON FUNCTION public._estoque_tecido_core(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._estoque_tecido_core(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.estoque_tecido()
 RETURNS TABLE(variante_tecido_id uuid, artigo_id uuid, prev_receb_m numeric, recebido_m numeric, baixa numeric, reservado numeric, fisico numeric, previsto numeric, recebido_cq_ok_m numeric, recebido_cq_pendente_m numeric, recebido_cq_alerta_m numeric)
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

-- pos-condicoes
DO $pos$
DECLARE
  n int;
  v text;
BEGIN
  -- (1) md5 DEPOIS dos 2
  v := md5(pg_get_functiondef(to_regprocedure('public._estoque_tecido_core(uuid)')));
  IF v IS DISTINCT FROM 'f0090afb2a8fb5dfedb7761f962e4d24' THEN
    RAISE EXCEPTION 'cq_tecido_estoque_buckets: core com md5 % (esperado f0090afb2a8fb5dfedb7761f962e4d24)', v USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.estoque_tecido()')));
  IF v IS DISTINCT FROM 'c0f12961b77aaa0190b7caded1ecbb9c' THEN
    RAISE EXCEPTION 'cq_tecido_estoque_buckets: wrapper com md5 % (esperado c0f12961b77aaa0190b7caded1ecbb9c)', v USING ERRCODE = 'P0001';
  END IF;
  -- (2) ACL igual a de antes
  SELECT count(*) INTO n FROM _cqb_acl a
  JOIN (SELECT p.oid::regprocedure::text AS fn,
               (SELECT string_agg(x::text, ',' ORDER BY x::text) FROM unnest(p.proacl) x) AS acl
        FROM pg_proc p WHERE p.oid IN (to_regprocedure('public._estoque_tecido_core(uuid)'), to_regprocedure('public.estoque_tecido()'))) b USING (fn)
  WHERE a.acl IS DISTINCT FROM b.acl;
  IF n <> 0 THEN
    RAISE EXCEPTION 'cq_tecido_estoque_buckets: ACL das funcoes mudou (inv. 9)' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', to_regprocedure('public._estoque_tecido_core(uuid)'), 'EXECUTE')
     OR has_function_privilege('authenticated', to_regprocedure('public._estoque_tecido_core(uuid)'), 'EXECUTE') THEN
    RAISE EXCEPTION 'cq_tecido_estoque_buckets: core executavel por anon/authenticated (inv. 9)' USING ERRCODE = 'P0001';
  END IF;
  -- (3) as 8 colunas de antes INALTERADAS em todas as lojas (acrescimo puro)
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
    RAISE EXCEPTION 'cq_tecido_estoque_buckets: % linha(s) do core mudaram em fisico/previsto/recebido_m/baixa/reservado/prev_receb_m', n USING ERRCODE = 'P0001';
  END IF;
  -- (4) invariante: ok + pendente + alerta = recebido_m em TODAS as variantes de TODAS as lojas
  SELECT count(*) INTO n
  FROM public.tenants t CROSS JOIN LATERAL public._estoque_tecido_core(t.id) e
  WHERE abs(e.recebido_cq_ok_m + e.recebido_cq_pendente_m + e.recebido_cq_alerta_m - e.recebido_m) > 0.000001;
  IF n <> 0 THEN
    RAISE EXCEPTION 'cq_tecido_estoque_buckets: % variante(s) com ok+pendente+alerta <> recebido_m', n USING ERRCODE = 'P0001';
  END IF;
  -- (5) a RPC devolve as 3 colunas
  IF pg_get_function_result(to_regprocedure('public.estoque_tecido()')) NOT LIKE '%recebido_cq_alerta_m numeric)' THEN
    RAISE EXCEPTION 'cq_tecido_estoque_buckets: estoque_tecido() sem as 3 colunas' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
