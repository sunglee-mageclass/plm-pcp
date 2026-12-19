-- Inverso de supabase/migrations/20261231440000_loss_estoque_aviamento.sql: devolve as 3 funcoes ao texto OFICIAL (o das migrations 20261103176000/20261103199200, COM os comentarios da coluna 0; md5 00759c83..., b50b96f2...).
-- Por que o oficial e nao o da copia local: e o texto que PRODUCAO tem hoje e que os inversos antigos exigem (20261103199200_down pina 00759c83..., 20261103176000_down pina b50b96f2...).
-- Devolver o da copia (md5 2c0a9988..., aa7c2693..., sem os comentarios) faria esses inversos recusarem em producao. O core e igual nos dois lados.
-- A baixa de aviamento volta a cair na PLANEJADA quando o "a separar" e 0 ou vazio, e a reserva volta a ignorar o percentual de Loss. Nao cria nem apaga nada (sem _down_drop).
-- So catalogo, qualquer hora, idempotente. Aceita na ENTRADA o DEPOIS, o oficial ou o da copia local. Guarda lossg440_down (P0001, ASCII, nada muda):
--   (a) texto diferente dos 3 = outra frente mexeu por cima: desfaca-a antes;
--   (b) a chave _explosao_semente_vazia() LIGADA (a 450000 esta por cima): com o texto de ANTES, linha vazia (NULL) baixaria a planejada sem ninguem ter conferido - desfaca a 450000 antes;
--   (c) a volta MUDARIA a baixa real de algum CAD cortado (0 ou vazio digitado depois da ida, com planejada > 0; so conta linha com aviamento_id): estoque mudando sozinho. Confirme com um SET de
--       SESSAO (NAO SET LOCAL: este arquivo tem o proprio BEGIN e um SET LOCAL dado antes dele chega vazio): psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_baixa_voltar_440000='sim'" -f <este arquivo>; ou corrija os dados.
-- LIFO: 450000_down -> SITE -> este -> 430000_down -> 420000_down.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  r record;
  i int := 0;
  v text;
  n bigint;
  chave boolean;
  algum_depois boolean := false;
BEGIN
  -- (b) nao desfaz por cima da chave LIGADA (a 450000). A funcao so existe com a 420000 viva: sem ela, nada a conferir.
  IF to_regprocedure('public._explosao_semente_vazia()') IS NOT NULL THEN
    EXECUTE 'SELECT public._explosao_semente_vazia()' INTO chave;
    IF chave IS TRUE THEN
      RAISE EXCEPTION 'lossg440_down: a chave _explosao_semente_vazia() esta LIGADA (a 450000 esta por cima) - desfaca a 450000 antes; nada mudou' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- (a) texto: aceita o DEPOIS, o oficial (producao) e o da copia local
  FOR r IN SELECT * FROM (VALUES
      ('public._estoque_aviamento_core(uuid)', '439093c8501001c17e71f283b1dcef92', '439093c8501001c17e71f283b1dcef92', 'aaa258d9ef7969bbdf9dba9e7ca293ba'),
      ('public._estoque_extrato_aviamento_core(uuid,uuid)', '2c0a9988462d3889f91d6835b3af37e9', '00759c836dd9ee40a4dcf1db427c9276', 'efff7ce7b58ec64a6eb9577440244319'),
      ('public.fn_estoque_mov_log()', 'aa7c26935839b47e1b2afc9f0a764ef7', 'b50b96f26df262c55a4a9085e56bbb10', '332edc7b7c05041ae10639ceeb6ad1ba')
    ) AS t(sig, antes, antes_oficial, depois)
  LOOP
    i := i + 1;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.antes_oficial AND v IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'lossg440_down: % com texto inesperado (md5 %) - outra frente mexeu por cima; desfaca-a antes', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    IF v = r.depois THEN
      algum_depois := true;
    END IF;
    PERFORM set_config('app.lossg440_antes_' || i, (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)), true);
  END LOOP;
  -- (c) a baixa real nao pode mudar na volta (so confere enquanto a troca ainda vai acontecer)
  IF algum_depois AND coalesce(current_setting('app.confirmo_baixa_voltar_440000', true), '') <> 'sim' THEN
    SELECT count(*) INTO n
      FROM public.cad_aviamentos ca JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte
     WHERE ca.aviamento_id IS NOT NULL
       AND COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0);
    IF n > 0 THEN
      RAISE EXCEPTION 'lossg440_down: % linhas de CAD cortado mudariam a baixa de aviamento ao voltar - confirme com SET de SESSAO (nao SET LOCAL) app.confirmo_baixa_voltar_440000=''sim'' - ex.: psql -c "SET app.confirmo_baixa_voltar_440000=''sim''" -f <arquivo> - ou corrija os dados; nada mudou', n USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._estoque_aviamento_core(_tenant uuid)
 RETURNS TABLE(id uuid, variante_id uuid, variante_nome text, variante_codigo text, cor text, apelido text, nome text, fornecedor_id uuid, fornecedor text, categoria_id uuid, categoria text, prev_receb numeric, recebido numeric, baixa numeric, reservado numeric, fisico numeric, previsto numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH
  -- Variante ÚNICA por aviamento (só quando count=1) — alvo da atribuição do legado.
  av_sole AS (
    SELECT aviamento_id, (array_agg(id ORDER BY created_at, id))[1] AS var
    FROM variantes_aviamento
    WHERE tenant_id = _tenant
    GROUP BY aviamento_id
    HAVING count(*) = 1
  ),
  rec AS (
    SELECT i.aviamento_id AS av, COALESCE(i.variante_aviamento_id, s.var) AS var,
           SUM(COALESCE(i.quantidade_recebida, i.quantidade_pedida, 0)) AS tot
    FROM ocs_aviamento_itens i
    JOIN ocs_aviamento oc ON oc.id = i.oc_aviamento_id AND oc.tenant_id = _tenant
    LEFT JOIN av_sole s ON s.aviamento_id = i.aviamento_id
    WHERE i.aviamento_id IS NOT NULL AND oc.status = 'recebido' AND COALESCE(i.cancelado, false) = false
    GROUP BY i.aviamento_id, COALESCE(i.variante_aviamento_id, s.var)
  ),
  prev AS (
    SELECT i.aviamento_id AS av, COALESCE(i.variante_aviamento_id, s.var) AS var,
           SUM(COALESCE(i.quantidade_pedida, 0)) AS tot
    FROM ocs_aviamento_itens i
    JOIN ocs_aviamento oc ON oc.id = i.oc_aviamento_id AND oc.tenant_id = _tenant
    LEFT JOIN av_sole s ON s.aviamento_id = i.aviamento_id
    WHERE i.aviamento_id IS NOT NULL AND oc.status = 'encomendado' AND COALESCE(i.cancelado, false) = false
    GROUP BY i.aviamento_id, COALESCE(i.variante_aviamento_id, s.var)
  ),
  baixa_cad AS (
    SELECT ca.aviamento_id AS av, COALESCE(ca.variante_aviamento_id, s.var) AS var,
           SUM(COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0)) AS tot
    FROM cad_aviamentos ca
    JOIN cad c ON c.id = ca.cad_id AND c.tenant_id = _tenant AND c.enviado_corte
    LEFT JOIN av_sole s ON s.aviamento_id = ca.aviamento_id
    WHERE ca.aviamento_id IS NOT NULL
    GROUP BY ca.aviamento_id, COALESCE(ca.variante_aviamento_id, s.var)
  ),
  os_baixa AS (
    SELECT oi.aviamento_id AS av, COALESCE(oi.variante_aviamento_id, s.var) AS var,
           SUM(COALESCE(oi.baixa, 0)) AS tot
    FROM ordens_saida_aviamento_itens oi
    JOIN ordens_saida_aviamento os ON os.id = oi.ordem_saida_id AND os.tenant_id = _tenant AND os.baixado
    LEFT JOIN av_sole s ON s.aviamento_id = oi.aviamento_id
    WHERE oi.aviamento_id IS NOT NULL
    GROUP BY oi.aviamento_id, COALESCE(oi.variante_aviamento_id, s.var)
  ),
  os_reserva AS (
    SELECT oi.aviamento_id AS av, COALESCE(oi.variante_aviamento_id, s.var) AS var,
           SUM(COALESCE(oi.reserva, 0)) AS tot
    FROM ordens_saida_aviamento_itens oi
    JOIN ordens_saida_aviamento os ON os.id = oi.ordem_saida_id AND os.tenant_id = _tenant AND NOT os.baixado
    LEFT JOIN av_sole s ON s.aviamento_id = oi.aviamento_id
    WHERE oi.aviamento_id IS NOT NULL
    GROUP BY oi.aviamento_id, COALESCE(oi.variante_aviamento_id, s.var)
  ),
  -- [urg r11c] baixa da PECA TESTE (ledger estoque_peca_teste_baixas, familia 'aviamento'): estorno = linha compensatoria
  -- negativa (SUM do liquido), bucket = aviamento x COALESCE(variante, variante unica do legado), igual ao os_baixa.
  baixa_pt AS (
    SELECT b.aviamento_id AS av, COALESCE(b.variante_aviamento_id, s.var) AS var,
           SUM(COALESCE(b.quantidade, 0)) AS tot
    FROM estoque_peca_teste_baixas b
    LEFT JOIN av_sole s ON s.aviamento_id = b.aviamento_id
    WHERE b.tenant_id = _tenant AND b.familia = 'aviamento' AND b.aviamento_id IS NOT NULL
    GROUP BY b.aviamento_id, COALESCE(b.variante_aviamento_id, s.var)
  ),
  mod_grade AS (
    SELECT modelo_id, SUM(COALESCE(grade_total, 0)) AS gt FROM modelo_grades GROUP BY modelo_id
  ),
  aprovado_nao_cad AS (
    -- [medios R15a P-213 A, dono 01/out] card "reprovado" = status_desenvolvimento OU status_planejamento 'reprovado'
    -- (mesmo predicado da reserva de tecido, _estoque_tecido_core): nao reserva.
    SELECT m.id FROM modelos m
    WHERE m.tenant_id = _tenant
      AND lower(COALESCE(m.status_desenvolvimento, '')) <> 'reprovado'
      AND lower(COALESCE(m.status_planejamento, '')) <> 'reprovado'
      AND NOT EXISTS (SELECT 1 FROM cad c WHERE c.modelo_id = m.id AND c.enviado_corte)
  ),
  reserva_modelo AS (
    SELECT ma.aviamento_id AS av, COALESCE(ma.variante_aviamento_id, s.var) AS var,
           SUM(COALESCE(ma.consumo, 0) * COALESCE(mg.gt, 0)) AS tot
    FROM modelo_aviamentos ma
    JOIN aprovado_nao_cad anc ON anc.id = ma.modelo_id
    LEFT JOIN mod_grade mg ON mg.modelo_id = ma.modelo_id
    LEFT JOIN av_sole s ON s.aviamento_id = ma.aviamento_id
    WHERE ma.aviamento_id IS NOT NULL
    GROUP BY ma.aviamento_id, COALESCE(ma.variante_aviamento_id, s.var)
  ),
  -- Universo de buckets: TODA variante registrada (mesmo sem estoque, como o tecido
  -- lista toda variante) ∪ TODA (av,var) que aparece em qualquer origem (garante que
  -- nenhuma quantidade — nem o bucket NULL "Sem variante" — seja descartada).
  buckets AS (
    SELECT a.id AS av, va.id AS var
      FROM aviamentos a
      JOIN variantes_aviamento va ON va.aviamento_id = a.id AND va.tenant_id = _tenant
     WHERE a.tenant_id = _tenant
    -- Aviamento SEM nenhuma variante registrada aparece com 1 linha "Sem variante"
    -- (NULL) — preserva "todo aviamento aparece" da tela antiga (não sumir), mesmo
    -- container zerado/sem cor. Aviamento COM variante não ganha bucket NULL espúrio
    -- (só o que tiver atividade NULL de fato, via as CTEs abaixo).
    UNION SELECT a.id, NULL::uuid
      FROM aviamentos a
     WHERE a.tenant_id = _tenant
       AND NOT EXISTS (SELECT 1 FROM variantes_aviamento va
                       WHERE va.aviamento_id = a.id AND va.tenant_id = _tenant)
    UNION SELECT av, var FROM rec
    UNION SELECT av, var FROM prev
    UNION SELECT av, var FROM baixa_cad
    UNION SELECT av, var FROM os_baixa
    UNION SELECT av, var FROM os_reserva
    UNION SELECT av, var FROM reserva_modelo
    UNION SELECT av, var FROM baixa_pt
  ),
  agg AS (
    SELECT
      a.id,
      b.var AS variante_id,
      va.nome_variante::text   AS variante_nome,
      va.codigo_variante::text AS variante_codigo,
      co.nome::text            AS cor,
      cap.nome::text           AS apelido,
      a.codigo_nome::text AS nome,
      a.empresa_id AS fornecedor_id,
      COALESCE(e.nome_fantasia, '—')::text AS fornecedor,
      a.categoria_aviamento_id AS categoria_id,
      cav.nome::text AS categoria,
      COALESCE(prev.tot, 0) AS prev_receb,
      COALESCE(rec.tot, 0) AS recebido,
      COALESCE(bc.tot, 0) + COALESCE(ob.tot, 0) + COALESCE(bp.tot, 0) AS baixa,
      COALESCE(rm.tot, 0) + COALESCE(orr.tot, 0) AS reservado
    FROM buckets b
    JOIN aviamentos a ON a.id = b.av AND a.tenant_id = _tenant
    LEFT JOIN variantes_aviamento va ON va.id = b.var
    LEFT JOIN cores co ON co.id = va.cor_id
    LEFT JOIN cores_apelido cap ON cap.id = va.cor_apelido_id
    LEFT JOIN empresas e ON e.id = a.empresa_id
    LEFT JOIN categorias_aviamento cav ON cav.id = a.categoria_aviamento_id
    LEFT JOIN rec            ON rec.av = b.av  AND rec.var  IS NOT DISTINCT FROM b.var
    LEFT JOIN prev           ON prev.av = b.av AND prev.var IS NOT DISTINCT FROM b.var
    LEFT JOIN baixa_cad bc   ON bc.av = b.av   AND bc.var   IS NOT DISTINCT FROM b.var
    LEFT JOIN os_baixa ob    ON ob.av = b.av   AND ob.var   IS NOT DISTINCT FROM b.var
    LEFT JOIN os_reserva orr ON orr.av = b.av  AND orr.var  IS NOT DISTINCT FROM b.var
    LEFT JOIN reserva_modelo rm ON rm.av = b.av AND rm.var  IS NOT DISTINCT FROM b.var
    LEFT JOIN baixa_pt bp    ON bp.av = b.av   AND bp.var   IS NOT DISTINCT FROM b.var
  )
  SELECT
    agg.id, agg.variante_id, agg.variante_nome, agg.variante_codigo, agg.cor, agg.apelido,
    agg.nome, agg.fornecedor_id, agg.fornecedor, agg.categoria_id, agg.categoria,
    agg.prev_receb, agg.recebido, agg.baixa, agg.reservado,
    GREATEST(0, agg.recebido - agg.baixa) AS fisico,
    GREATEST(0, agg.recebido - agg.baixa) + agg.prev_receb - agg.reservado AS previsto
  FROM agg
$function$;

CREATE OR REPLACE FUNCTION public._estoque_extrato_aviamento_core(_tenant uuid, _aviamento_id uuid)
 RETURNS TABLE(bucket_variante_id uuid, bucket_tamanho text, bucket_cor_id uuid, bucket_cor_nome text, quando timestamp with time zone, quando_fonte text, tipo text, origem text, quantidade numeric, quem text, ref_oc text, ref_modelo text, ref_id uuid, detalhe text, core_recebido numeric, core_baixa numeric, core_fisico numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
-- [urg R3 T14] Extrato ("Historico") de UM aviamento, por variante (bucket = COALESCE(variante, variante UNICA do aviamento), o
-- av_sole do _estoque_aviamento_core; "Sem variante" = bucket NULL), so leitura. Mesmas fontes e condicoes do core: item nao
-- cancelado de OC 'recebido' (quantidade_recebida, senao a pedida); CAD enviado ao PCP com a MESMA expressao do baixa_cad
-- (COALESCE(NULLIF(quantidade_separar, 0), quantidade_enviar, 0)); OS baixada. Saida por CAD: a contribuicao ATUAL C vira a linha-base
-- 'explosao' (C - Sigma ajustes, data/quem do envio) + uma linha 'explosao_ajuste' por transacao (txid) do estoque_mov_log gravada
-- DEPOIS do ultimo envio daquele CAD (hora/quem exatos; delta liquido <> 0). Sigma por bucket = recebido - baixa do core POR
-- CONSTRUCAO (Ruling A17); core_* repetidos. Envio = audit_log (ultima transicao enviado_corte -> true) senao data_enviado_corte (DIA =
-- meia-noite no fuso da loja) senao sem data; OC = audit (status -> recebido) senao data de entrega; OS = audit (baixado -> true)
-- senao data de corte/solicitacao. Quem = so o NOME (A21). Loja errada/item inexistente = conjunto vazio.
DECLARE
  v_tz text;
BEGIN
  SELECT tc.timezone INTO v_tz FROM public.tenant_config tc WHERE tc.tenant_id = _tenant;
  BEGIN
    PERFORM now() AT TIME ZONE v_tz;
  EXCEPTION WHEN OTHERS THEN
    v_tz := NULL;
  END;
  v_tz := coalesce(nullif(v_tz, ''), 'America/Sao_Paulo');

  RETURN QUERY
  WITH
  cr AS (
    SELECT x.variante_id AS var, x.recebido AS rec, x.baixa AS bx, x.fisico AS fis
      FROM public._estoque_aviamento_core(_tenant) x
     WHERE x.id = _aviamento_id
  ),
  av_sole AS (
    SELECT va.aviamento_id, (array_agg(va.id ORDER BY va.created_at, va.id))[1] AS var
      FROM public.variantes_aviamento va
     WHERE va.tenant_id = _tenant AND va.aviamento_id = _aviamento_id
     GROUP BY va.aviamento_id
    HAVING count(*) = 1
  ),
  oc0 AS (
    SELECT COALESCE(i.variante_aviamento_id, s.var) AS var, oc.id AS oc_id, oc.numero_pedido, oc.data_entrega,
           COALESCE(i.quantidade_recebida, i.quantidade_pedida, 0) AS q
      FROM public.ocs_aviamento_itens i
      JOIN public.ocs_aviamento oc ON oc.id = i.oc_aviamento_id AND oc.tenant_id = _tenant AND oc.status = 'recebido'
      LEFT JOIN av_sole s ON s.aviamento_id = i.aviamento_id
     WHERE i.aviamento_id = _aviamento_id AND COALESCE(i.cancelado, false) = false
       AND EXISTS (SELECT 1 FROM cr)
  ),
  aud_oc AS (
    SELECT DISTINCT ON (al.registro_id) al.registro_id, al.created_at, al.user_nome
      FROM public.audit_log al
     WHERE al.registro_id IN (SELECT o.oc_id FROM oc0 o)
       AND al.tenant_id = _tenant AND al.tabela = 'ocs_aviamento' AND al.acao = 'editar'
       AND al.dados -> 'status' ->> 'para' = 'recebido'
     ORDER BY al.registro_id, al.created_at DESC, al.id DESC
  ),
  ent AS (
    SELECT o.var,
           CASE WHEN ao.registro_id IS NOT NULL THEN ao.created_at
                WHEN o.data_entrega IS NOT NULL THEN (o.data_entrega::timestamp AT TIME ZONE v_tz) END AS qd,
           CASE WHEN ao.registro_id IS NOT NULL THEN 'registro' WHEN o.data_entrega IS NOT NULL THEN 'data_oc' ELSE 'sem_data' END AS fonte,
           'oc' AS org, o.q, ao.user_nome::text AS por, o.numero_pedido::text AS oc_ref, NULL::text AS mod_ref, o.oc_id AS rid,
           NULL::text AS det
      FROM oc0 o
      LEFT JOIN aud_oc ao ON ao.registro_id = o.oc_id
  ),
  contrib AS (
    SELECT ca.cad_id AS cad, COALESCE(ca.variante_aviamento_id, s.var) AS var,
           SUM(COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0)) AS c
      FROM public.cad_aviamentos ca
      JOIN public.cad c ON c.id = ca.cad_id AND c.tenant_id = _tenant AND c.enviado_corte
      LEFT JOIN av_sole s ON s.aviamento_id = ca.aviamento_id
     WHERE ca.aviamento_id = _aviamento_id
       AND EXISTS (SELECT 1 FROM cr)
     GROUP BY 1, 2
  ),
  lg0 AS (
    SELECT l.id, l.cad_id AS cad, COALESCE(l.variante_id, s.var) AS var, l.txid, l.created_at, l.created_by, l.depois - l.antes AS d
      FROM public.estoque_mov_log l
      JOIN public.cad c ON c.id = l.cad_id AND c.tenant_id = _tenant AND c.enviado_corte
      LEFT JOIN av_sole s ON s.aviamento_id = l.item_id
     WHERE l.tenant_id = _tenant AND l.familia = 'aviamento' AND l.item_id = _aviamento_id
       AND EXISTS (SELECT 1 FROM cr)
  ),
  cads AS (
    SELECT DISTINCT x.cad FROM (SELECT cad FROM contrib UNION ALL SELECT cad FROM lg0) x
  ),
  aud_cad AS (
    SELECT DISTINCT ON (al.registro_id) al.registro_id, al.created_at, al.user_nome
      FROM public.audit_log al
     WHERE al.registro_id IN (SELECT k.cad FROM cads k)
       AND al.tenant_id = _tenant AND al.tabela = 'cad' AND al.acao = 'editar'
       AND al.dados -> 'enviado_corte' ->> 'para' = 'true'
     ORDER BY al.registro_id, al.created_at DESC, al.id DESC
  ),
  envio AS (
    SELECT k.cad, c.modelo_id,
           CASE WHEN ac.registro_id IS NOT NULL THEN ac.created_at
                WHEN c.data_enviado_corte IS NOT NULL THEN (c.data_enviado_corte::timestamp AT TIME ZONE v_tz) END AS qd,
           CASE WHEN ac.registro_id IS NOT NULL THEN 'registro' WHEN c.data_enviado_corte IS NOT NULL THEN 'data_envio'
                ELSE 'sem_data' END AS fonte,
           ac.user_nome AS por,
           COALESCE(NULLIF(btrim(m.ref), ''), m.nome)::text AS mod_ref
      FROM cads k
      JOIN public.cad c ON c.id = k.cad
      LEFT JOIN aud_cad ac ON ac.registro_id = k.cad
      LEFT JOIN public.modelos m ON m.id = c.modelo_id AND m.tenant_id = _tenant
  ),
  lg AS (
    SELECT l.cad, l.var, l.txid, SUM(l.d) AS d, max(l.created_at) AS qd,
           (array_agg(l.created_by ORDER BY l.created_at DESC, l.id DESC))[1] AS por_id
      FROM lg0 l
      JOIN envio e ON e.cad = l.cad
     WHERE e.qd IS NULL OR l.created_at > e.qd
     GROUP BY 1, 2, 3
    HAVING SUM(l.d) <> 0
  ),
  base AS (
    SELECT k.cad, k.var, COALESCE(ct.c, 0) - COALESCE((SELECT SUM(g.d) FROM lg g WHERE g.cad = k.cad AND g.var IS NOT DISTINCT FROM k.var), 0) AS b
      FROM (SELECT cad, var FROM contrib UNION SELECT cad, var FROM lg) k
      LEFT JOIN contrib ct ON ct.cad = k.cad AND ct.var IS NOT DISTINCT FROM k.var
  ),
  sai_cad AS (
    SELECT b.var, e.qd, e.fonte, 'explosao' AS org, -b.b AS q, e.por::text AS por, NULL::text AS oc_ref, e.mod_ref, b.cad AS rid,
           NULL::text AS det
      FROM base b JOIN envio e ON e.cad = b.cad
    UNION ALL
    SELECT g.var, g.qd, 'registro', 'explosao_ajuste', -g.d, u.nome::text, NULL::text, e.mod_ref, g.cad, NULL::text
      FROM lg g JOIN envio e ON e.cad = g.cad
      LEFT JOIN public.users u ON u.id = g.por_id
  ),
  os0 AS (
    SELECT COALESCE(oi.variante_aviamento_id, s.var) AS var, os.id AS os_id, os.numero, os.data_corte, os.data_solicitacao,
           os.responsavel, os.created_by, COALESCE(oi.baixa, 0) AS bq
      FROM public.ordens_saida_aviamento_itens oi
      JOIN public.ordens_saida_aviamento os ON os.id = oi.ordem_saida_id AND os.tenant_id = _tenant AND os.baixado
      LEFT JOIN av_sole s ON s.aviamento_id = oi.aviamento_id
     WHERE oi.aviamento_id = _aviamento_id
       AND EXISTS (SELECT 1 FROM cr)
  ),
  aud_os AS (
    SELECT DISTINCT ON (al.registro_id) al.registro_id, al.created_at, al.user_nome
      FROM public.audit_log al
     WHERE al.registro_id IN (SELECT o.os_id FROM os0 o)
       AND al.tenant_id = _tenant AND al.tabela = 'ordens_saida_aviamento' AND al.acao = 'editar'
       AND al.dados -> 'baixado' ->> 'para' = 'true'
     ORDER BY al.registro_id, al.created_at DESC, al.id DESC
  ),
  sai_os AS (
    SELECT o.var,
           CASE WHEN ao.registro_id IS NOT NULL THEN ao.created_at
                WHEN COALESCE(o.data_corte, o.data_solicitacao) IS NOT NULL
                  THEN (COALESCE(o.data_corte, o.data_solicitacao)::timestamp AT TIME ZONE v_tz) END AS qd,
           CASE WHEN ao.registro_id IS NOT NULL THEN 'registro'
                WHEN COALESCE(o.data_corte, o.data_solicitacao) IS NOT NULL THEN 'data_os' ELSE 'sem_data' END AS fonte,
           'os' AS org, -o.bq AS q,
           COALESCE(ao.user_nome, NULLIF(btrim(o.responsavel), ''), u.nome)::text AS por,
           ('OS ' || COALESCE(o.numero::text, ''))::text AS oc_ref, NULL::text AS mod_ref, o.os_id AS rid, NULL::text AS det
      FROM os0 o
      LEFT JOIN aud_os ao ON ao.registro_id = o.os_id
      LEFT JOIN public.users u ON u.id = o.created_by
  ),
  sai_pt AS (  -- [urg r11c] baixa da PECA TESTE (ledger estoque_peca_teste_baixas): 1 linha por registro (nao agrega), bucket =
               -- COALESCE(variante, variante unica do aviamento). baixa = saida negativa; estorno = entrada positiva (q = -quantidade).
               -- mod_ref = REF/nome do card VIVO (tentativa -> modelo) senao NULL; det = rotulo; quem = users.nome do created_by.
    SELECT COALESCE(b.variante_aviamento_id, s.var) AS var, b.created_at AS qd, 'registro' AS fonte, b.origem AS org,
           -b.quantidade AS q, u.nome::text AS por, NULL::text AS oc_ref,
           COALESCE(NULLIF(btrim(m.ref), ''), m.nome)::text AS mod_ref, b.id AS rid, NULLIF(btrim(b.rotulo), '') AS det
      FROM public.estoque_peca_teste_baixas b
      LEFT JOIN av_sole s ON s.aviamento_id = b.aviamento_id
      LEFT JOIN public.users u ON u.id = b.created_by
      LEFT JOIN public.modelo_peca_teste_tentativas pt ON pt.id = b.tentativa_id
      LEFT JOIN public.modelos m ON m.id = pt.modelo_id AND m.tenant_id = _tenant
     WHERE b.tenant_id = _tenant AND b.familia = 'aviamento' AND b.aviamento_id = _aviamento_id
       AND EXISTS (SELECT 1 FROM cr)
  ),
  mov AS (
    SELECT * FROM ent UNION ALL SELECT * FROM sai_cad UNION ALL SELECT * FROM sai_os UNION ALL SELECT * FROM sai_pt
  )
  SELECT cr.var, NULL::text, va.cor_id, co.nome::text,
         mov.qd, mov.fonte, CASE WHEN mov.q > 0 THEN 'entrada' ELSE 'saida' END, mov.org, mov.q,
         mov.por, mov.oc_ref, mov.mod_ref, mov.rid, mov.det,
         cr.rec, cr.bx, cr.fis
    FROM cr
    JOIN mov ON mov.var IS NOT DISTINCT FROM cr.var
    LEFT JOIN public.variantes_aviamento va ON va.id = cr.var
    LEFT JOIN public.cores co ON co.id = va.cor_id
   WHERE mov.q <> 0
   ORDER BY cr.var NULLS FIRST, mov.qd NULLS FIRST, (mov.q < 0), mov.oc_ref, mov.rid;
END
$function$;

CREATE OR REPLACE FUNCTION public.fn_estoque_mov_log()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- [urg R3 T13] Log das mudancas do "a separar" (cad_aviamentos) e do "a enviar" (cad_etiquetas) de CAD JA ENVIADO ao PCP
-- (cad.enviado_corte = true, join no cad - a loja vem dele), DAQUI EM DIANTE: guarda quando (created_at), quem (created_by =
-- auth.uid()) e a transacao (txid) de cada mudanca que o Extrato de estoque (T14) explica. Gatilhos de STATEMENT com tabelas de
-- transicao (novas/antigas), um por evento, nas 2 tabelas. Contribuicao do aviamento = a MESMA expressao do baixa_cad do
-- _estoque_aviamento_core; do insumo = quantidade_enviar e enviar_por_tamanho CRUS (o extrato aplica a regra do
-- _estoque_etiqueta_core). INSERT => antes 0; DELETE => depois 0; UPDATE casado por id: mesma chave (cad, item, variante, cor) =>
-- 1 linha so se a contribuicao mudou; chave mudou => sai da velha (depois 0) e entra na nova (antes 0). Linha sem contribuicao
-- (0 e enviar_por_tamanho vazio) nao entra nem sai. O DELETE+INSERT do Salvar do CAD na MESMA txn gera -X/+Y com o mesmo txid (o
-- leitor soma por txid). Cascata do cad excluido nao loga (o cad ja sumiu no join), como o core, que tambem o tira.
BEGIN
  IF TG_TABLE_NAME = 'cad_aviamentos' THEN
    IF TG_OP = 'INSERT' THEN
      WITH o AS (SELECT x.id, x.cad_id AS cad, x.aviamento_id AS item, x.variante_aviamento_id AS var, NULL::uuid AS cor, COALESCE(NULLIF(x.quantidade_separar, 0), x.quantidade_enviar, 0) AS v, NULL::jsonb AS ept
                   FROM novas x WHERE false),
           n AS (SELECT x.id, x.cad_id AS cad, x.aviamento_id AS item, x.variante_aviamento_id AS var, NULL::uuid AS cor, COALESCE(NULLIF(x.quantidade_separar, 0), x.quantidade_enviar, 0) AS v, NULL::jsonb AS ept
                   FROM novas x),
           p AS (SELECT o.id AS o_id, o.cad AS o_cad, o.item AS o_item, o.var AS o_var, o.cor AS o_cor, o.v AS o_v, o.ept AS o_ept,
                        n.id AS n_id, n.cad AS n_cad, n.item AS n_item, n.var AS n_var, n.cor AS n_cor, n.v AS n_v, n.ept AS n_ept
                   FROM o FULL JOIN n ON n.id = o.id),
           m AS (SELECT p.n_cad AS cad, p.n_item AS item, p.n_var AS var, p.n_cor AS cor, p.o_v AS antes, p.n_v AS depois,
                        p.o_ept AS ept_antes, p.n_ept AS ept_depois
                   FROM p
                  WHERE p.o_id IS NOT NULL AND p.n_id IS NOT NULL
                    AND (p.o_cad, p.o_item, p.o_var, p.o_cor) IS NOT DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor)
                    AND (p.o_v, p.o_ept) IS DISTINCT FROM (p.n_v, p.n_ept)
                 UNION ALL
                 SELECT p.o_cad, p.o_item, p.o_var, p.o_cor, p.o_v, 0, p.o_ept, NULL
                   FROM p
                  WHERE p.o_id IS NOT NULL
                    AND (p.n_id IS NULL OR (p.o_cad, p.o_item, p.o_var, p.o_cor) IS DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor))
                    AND (p.o_v <> 0 OR coalesce(p.o_ept, '{}'::jsonb) <> '{}'::jsonb)
                 UNION ALL
                 SELECT p.n_cad, p.n_item, p.n_var, p.n_cor, 0, p.n_v, NULL, p.n_ept
                   FROM p
                  WHERE p.n_id IS NOT NULL
                    AND (p.o_id IS NULL OR (p.o_cad, p.o_item, p.o_var, p.o_cor) IS DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor))
                    AND (p.n_v <> 0 OR coalesce(p.n_ept, '{}'::jsonb) <> '{}'::jsonb))
      INSERT INTO public.estoque_mov_log (tenant_id, familia, cad_id, item_id, variante_id, cor_id, antes, depois, ept_antes, ept_depois)
      SELECT c.tenant_id, 'aviamento', m.cad, m.item, m.var, m.cor, m.antes, m.depois, m.ept_antes, m.ept_depois
        FROM m
        JOIN public.cad c ON c.id = m.cad AND c.enviado_corte
       WHERE m.item IS NOT NULL;
    ELSIF TG_OP = 'UPDATE' THEN
      WITH o AS (SELECT x.id, x.cad_id AS cad, x.aviamento_id AS item, x.variante_aviamento_id AS var, NULL::uuid AS cor, COALESCE(NULLIF(x.quantidade_separar, 0), x.quantidade_enviar, 0) AS v, NULL::jsonb AS ept
                   FROM antigas x),
           n AS (SELECT x.id, x.cad_id AS cad, x.aviamento_id AS item, x.variante_aviamento_id AS var, NULL::uuid AS cor, COALESCE(NULLIF(x.quantidade_separar, 0), x.quantidade_enviar, 0) AS v, NULL::jsonb AS ept
                   FROM novas x),
           p AS (SELECT o.id AS o_id, o.cad AS o_cad, o.item AS o_item, o.var AS o_var, o.cor AS o_cor, o.v AS o_v, o.ept AS o_ept,
                        n.id AS n_id, n.cad AS n_cad, n.item AS n_item, n.var AS n_var, n.cor AS n_cor, n.v AS n_v, n.ept AS n_ept
                   FROM o FULL JOIN n ON n.id = o.id),
           m AS (SELECT p.n_cad AS cad, p.n_item AS item, p.n_var AS var, p.n_cor AS cor, p.o_v AS antes, p.n_v AS depois,
                        p.o_ept AS ept_antes, p.n_ept AS ept_depois
                   FROM p
                  WHERE p.o_id IS NOT NULL AND p.n_id IS NOT NULL
                    AND (p.o_cad, p.o_item, p.o_var, p.o_cor) IS NOT DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor)
                    AND (p.o_v, p.o_ept) IS DISTINCT FROM (p.n_v, p.n_ept)
                 UNION ALL
                 SELECT p.o_cad, p.o_item, p.o_var, p.o_cor, p.o_v, 0, p.o_ept, NULL
                   FROM p
                  WHERE p.o_id IS NOT NULL
                    AND (p.n_id IS NULL OR (p.o_cad, p.o_item, p.o_var, p.o_cor) IS DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor))
                    AND (p.o_v <> 0 OR coalesce(p.o_ept, '{}'::jsonb) <> '{}'::jsonb)
                 UNION ALL
                 SELECT p.n_cad, p.n_item, p.n_var, p.n_cor, 0, p.n_v, NULL, p.n_ept
                   FROM p
                  WHERE p.n_id IS NOT NULL
                    AND (p.o_id IS NULL OR (p.o_cad, p.o_item, p.o_var, p.o_cor) IS DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor))
                    AND (p.n_v <> 0 OR coalesce(p.n_ept, '{}'::jsonb) <> '{}'::jsonb))
      INSERT INTO public.estoque_mov_log (tenant_id, familia, cad_id, item_id, variante_id, cor_id, antes, depois, ept_antes, ept_depois)
      SELECT c.tenant_id, 'aviamento', m.cad, m.item, m.var, m.cor, m.antes, m.depois, m.ept_antes, m.ept_depois
        FROM m
        JOIN public.cad c ON c.id = m.cad AND c.enviado_corte
       WHERE m.item IS NOT NULL;
    ELSE
      WITH o AS (SELECT x.id, x.cad_id AS cad, x.aviamento_id AS item, x.variante_aviamento_id AS var, NULL::uuid AS cor, COALESCE(NULLIF(x.quantidade_separar, 0), x.quantidade_enviar, 0) AS v, NULL::jsonb AS ept
                   FROM antigas x),
           n AS (SELECT x.id, x.cad_id AS cad, x.aviamento_id AS item, x.variante_aviamento_id AS var, NULL::uuid AS cor, COALESCE(NULLIF(x.quantidade_separar, 0), x.quantidade_enviar, 0) AS v, NULL::jsonb AS ept
                   FROM antigas x WHERE false),
           p AS (SELECT o.id AS o_id, o.cad AS o_cad, o.item AS o_item, o.var AS o_var, o.cor AS o_cor, o.v AS o_v, o.ept AS o_ept,
                        n.id AS n_id, n.cad AS n_cad, n.item AS n_item, n.var AS n_var, n.cor AS n_cor, n.v AS n_v, n.ept AS n_ept
                   FROM o FULL JOIN n ON n.id = o.id),
           m AS (SELECT p.n_cad AS cad, p.n_item AS item, p.n_var AS var, p.n_cor AS cor, p.o_v AS antes, p.n_v AS depois,
                        p.o_ept AS ept_antes, p.n_ept AS ept_depois
                   FROM p
                  WHERE p.o_id IS NOT NULL AND p.n_id IS NOT NULL
                    AND (p.o_cad, p.o_item, p.o_var, p.o_cor) IS NOT DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor)
                    AND (p.o_v, p.o_ept) IS DISTINCT FROM (p.n_v, p.n_ept)
                 UNION ALL
                 SELECT p.o_cad, p.o_item, p.o_var, p.o_cor, p.o_v, 0, p.o_ept, NULL
                   FROM p
                  WHERE p.o_id IS NOT NULL
                    AND (p.n_id IS NULL OR (p.o_cad, p.o_item, p.o_var, p.o_cor) IS DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor))
                    AND (p.o_v <> 0 OR coalesce(p.o_ept, '{}'::jsonb) <> '{}'::jsonb)
                 UNION ALL
                 SELECT p.n_cad, p.n_item, p.n_var, p.n_cor, 0, p.n_v, NULL, p.n_ept
                   FROM p
                  WHERE p.n_id IS NOT NULL
                    AND (p.o_id IS NULL OR (p.o_cad, p.o_item, p.o_var, p.o_cor) IS DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor))
                    AND (p.n_v <> 0 OR coalesce(p.n_ept, '{}'::jsonb) <> '{}'::jsonb))
      INSERT INTO public.estoque_mov_log (tenant_id, familia, cad_id, item_id, variante_id, cor_id, antes, depois, ept_antes, ept_depois)
      SELECT c.tenant_id, 'aviamento', m.cad, m.item, m.var, m.cor, m.antes, m.depois, m.ept_antes, m.ept_depois
        FROM m
        JOIN public.cad c ON c.id = m.cad AND c.enviado_corte
       WHERE m.item IS NOT NULL;
    END IF;
  ELSIF TG_TABLE_NAME = 'cad_etiquetas' THEN
    IF TG_OP = 'INSERT' THEN
      WITH o AS (SELECT x.id, x.cad_id AS cad, x.etiqueta_id AS item, NULL::uuid AS var, x.cor_id AS cor, coalesce(x.quantidade_enviar, 0) AS v, x.enviar_por_tamanho AS ept
                   FROM novas x WHERE false),
           n AS (SELECT x.id, x.cad_id AS cad, x.etiqueta_id AS item, NULL::uuid AS var, x.cor_id AS cor, coalesce(x.quantidade_enviar, 0) AS v, x.enviar_por_tamanho AS ept
                   FROM novas x),
           p AS (SELECT o.id AS o_id, o.cad AS o_cad, o.item AS o_item, o.var AS o_var, o.cor AS o_cor, o.v AS o_v, o.ept AS o_ept,
                        n.id AS n_id, n.cad AS n_cad, n.item AS n_item, n.var AS n_var, n.cor AS n_cor, n.v AS n_v, n.ept AS n_ept
                   FROM o FULL JOIN n ON n.id = o.id),
           m AS (SELECT p.n_cad AS cad, p.n_item AS item, p.n_var AS var, p.n_cor AS cor, p.o_v AS antes, p.n_v AS depois,
                        p.o_ept AS ept_antes, p.n_ept AS ept_depois
                   FROM p
                  WHERE p.o_id IS NOT NULL AND p.n_id IS NOT NULL
                    AND (p.o_cad, p.o_item, p.o_var, p.o_cor) IS NOT DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor)
                    AND (p.o_v, p.o_ept) IS DISTINCT FROM (p.n_v, p.n_ept)
                 UNION ALL
                 SELECT p.o_cad, p.o_item, p.o_var, p.o_cor, p.o_v, 0, p.o_ept, NULL
                   FROM p
                  WHERE p.o_id IS NOT NULL
                    AND (p.n_id IS NULL OR (p.o_cad, p.o_item, p.o_var, p.o_cor) IS DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor))
                    AND (p.o_v <> 0 OR coalesce(p.o_ept, '{}'::jsonb) <> '{}'::jsonb)
                 UNION ALL
                 SELECT p.n_cad, p.n_item, p.n_var, p.n_cor, 0, p.n_v, NULL, p.n_ept
                   FROM p
                  WHERE p.n_id IS NOT NULL
                    AND (p.o_id IS NULL OR (p.o_cad, p.o_item, p.o_var, p.o_cor) IS DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor))
                    AND (p.n_v <> 0 OR coalesce(p.n_ept, '{}'::jsonb) <> '{}'::jsonb))
      INSERT INTO public.estoque_mov_log (tenant_id, familia, cad_id, item_id, variante_id, cor_id, antes, depois, ept_antes, ept_depois)
      SELECT c.tenant_id, 'insumo', m.cad, m.item, m.var, m.cor, m.antes, m.depois, m.ept_antes, m.ept_depois
        FROM m
        JOIN public.cad c ON c.id = m.cad AND c.enviado_corte
       WHERE m.item IS NOT NULL;
    ELSIF TG_OP = 'UPDATE' THEN
      WITH o AS (SELECT x.id, x.cad_id AS cad, x.etiqueta_id AS item, NULL::uuid AS var, x.cor_id AS cor, coalesce(x.quantidade_enviar, 0) AS v, x.enviar_por_tamanho AS ept
                   FROM antigas x),
           n AS (SELECT x.id, x.cad_id AS cad, x.etiqueta_id AS item, NULL::uuid AS var, x.cor_id AS cor, coalesce(x.quantidade_enviar, 0) AS v, x.enviar_por_tamanho AS ept
                   FROM novas x),
           p AS (SELECT o.id AS o_id, o.cad AS o_cad, o.item AS o_item, o.var AS o_var, o.cor AS o_cor, o.v AS o_v, o.ept AS o_ept,
                        n.id AS n_id, n.cad AS n_cad, n.item AS n_item, n.var AS n_var, n.cor AS n_cor, n.v AS n_v, n.ept AS n_ept
                   FROM o FULL JOIN n ON n.id = o.id),
           m AS (SELECT p.n_cad AS cad, p.n_item AS item, p.n_var AS var, p.n_cor AS cor, p.o_v AS antes, p.n_v AS depois,
                        p.o_ept AS ept_antes, p.n_ept AS ept_depois
                   FROM p
                  WHERE p.o_id IS NOT NULL AND p.n_id IS NOT NULL
                    AND (p.o_cad, p.o_item, p.o_var, p.o_cor) IS NOT DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor)
                    AND (p.o_v, p.o_ept) IS DISTINCT FROM (p.n_v, p.n_ept)
                 UNION ALL
                 SELECT p.o_cad, p.o_item, p.o_var, p.o_cor, p.o_v, 0, p.o_ept, NULL
                   FROM p
                  WHERE p.o_id IS NOT NULL
                    AND (p.n_id IS NULL OR (p.o_cad, p.o_item, p.o_var, p.o_cor) IS DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor))
                    AND (p.o_v <> 0 OR coalesce(p.o_ept, '{}'::jsonb) <> '{}'::jsonb)
                 UNION ALL
                 SELECT p.n_cad, p.n_item, p.n_var, p.n_cor, 0, p.n_v, NULL, p.n_ept
                   FROM p
                  WHERE p.n_id IS NOT NULL
                    AND (p.o_id IS NULL OR (p.o_cad, p.o_item, p.o_var, p.o_cor) IS DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor))
                    AND (p.n_v <> 0 OR coalesce(p.n_ept, '{}'::jsonb) <> '{}'::jsonb))
      INSERT INTO public.estoque_mov_log (tenant_id, familia, cad_id, item_id, variante_id, cor_id, antes, depois, ept_antes, ept_depois)
      SELECT c.tenant_id, 'insumo', m.cad, m.item, m.var, m.cor, m.antes, m.depois, m.ept_antes, m.ept_depois
        FROM m
        JOIN public.cad c ON c.id = m.cad AND c.enviado_corte
       WHERE m.item IS NOT NULL;
    ELSE
      WITH o AS (SELECT x.id, x.cad_id AS cad, x.etiqueta_id AS item, NULL::uuid AS var, x.cor_id AS cor, coalesce(x.quantidade_enviar, 0) AS v, x.enviar_por_tamanho AS ept
                   FROM antigas x),
           n AS (SELECT x.id, x.cad_id AS cad, x.etiqueta_id AS item, NULL::uuid AS var, x.cor_id AS cor, coalesce(x.quantidade_enviar, 0) AS v, x.enviar_por_tamanho AS ept
                   FROM antigas x WHERE false),
           p AS (SELECT o.id AS o_id, o.cad AS o_cad, o.item AS o_item, o.var AS o_var, o.cor AS o_cor, o.v AS o_v, o.ept AS o_ept,
                        n.id AS n_id, n.cad AS n_cad, n.item AS n_item, n.var AS n_var, n.cor AS n_cor, n.v AS n_v, n.ept AS n_ept
                   FROM o FULL JOIN n ON n.id = o.id),
           m AS (SELECT p.n_cad AS cad, p.n_item AS item, p.n_var AS var, p.n_cor AS cor, p.o_v AS antes, p.n_v AS depois,
                        p.o_ept AS ept_antes, p.n_ept AS ept_depois
                   FROM p
                  WHERE p.o_id IS NOT NULL AND p.n_id IS NOT NULL
                    AND (p.o_cad, p.o_item, p.o_var, p.o_cor) IS NOT DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor)
                    AND (p.o_v, p.o_ept) IS DISTINCT FROM (p.n_v, p.n_ept)
                 UNION ALL
                 SELECT p.o_cad, p.o_item, p.o_var, p.o_cor, p.o_v, 0, p.o_ept, NULL
                   FROM p
                  WHERE p.o_id IS NOT NULL
                    AND (p.n_id IS NULL OR (p.o_cad, p.o_item, p.o_var, p.o_cor) IS DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor))
                    AND (p.o_v <> 0 OR coalesce(p.o_ept, '{}'::jsonb) <> '{}'::jsonb)
                 UNION ALL
                 SELECT p.n_cad, p.n_item, p.n_var, p.n_cor, 0, p.n_v, NULL, p.n_ept
                   FROM p
                  WHERE p.n_id IS NOT NULL
                    AND (p.o_id IS NULL OR (p.o_cad, p.o_item, p.o_var, p.o_cor) IS DISTINCT FROM (p.n_cad, p.n_item, p.n_var, p.n_cor))
                    AND (p.n_v <> 0 OR coalesce(p.n_ept, '{}'::jsonb) <> '{}'::jsonb))
      INSERT INTO public.estoque_mov_log (tenant_id, familia, cad_id, item_id, variante_id, cor_id, antes, depois, ept_antes, ept_depois)
      SELECT c.tenant_id, 'insumo', m.cad, m.item, m.var, m.cor, m.antes, m.depois, m.ept_antes, m.ept_depois
        FROM m
        JOIN public.cad c ON c.id = m.cad AND c.enviado_corte
       WHERE m.item IS NOT NULL;
    END IF;
  END IF;
  RETURN NULL;
END;
$function$;

DO $pos$
DECLARE
  r record;
  i int := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._estoque_aviamento_core(uuid)', '439093c8501001c17e71f283b1dcef92', '439093c8501001c17e71f283b1dcef92', 'aaa258d9ef7969bbdf9dba9e7ca293ba'),
      ('public._estoque_extrato_aviamento_core(uuid,uuid)', '2c0a9988462d3889f91d6835b3af37e9', '00759c836dd9ee40a4dcf1db427c9276', 'efff7ce7b58ec64a6eb9577440244319'),
      ('public.fn_estoque_mov_log()', 'aa7c26935839b47e1b2afc9f0a764ef7', 'b50b96f26df262c55a4a9085e56bbb10', '332edc7b7c05041ae10639ceeb6ad1ba')
    ) AS t(sig, antes, antes_oficial, depois)
  LOOP
    i := i + 1;
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.antes_oficial THEN
      RAISE EXCEPTION 'lossg440_down_pos: % nao voltou ao texto oficial (%)', r.sig, r.antes_oficial USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)) IS DISTINCT FROM current_setting('app.lossg440_antes_' || i, true) THEN
      RAISE EXCEPTION 'lossg440_down_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
