-- DEPLOY B (Auditoria Global + Baixa ao Salvar a Explosão) — PASSO 0 (SÓ LEITURA)
-- Rodar sempre com: PGOPTIONS='-c default_transaction_read_only=on' psql "$DB_URL" -v ON_ERROR_STOP=1 -f passo0.sql

\echo '=== [A1] Permissoes pre-existentes auditoria% (TEM DE SER 0 ANTES DA 600000) ==='
SELECT 'user_permissions' AS tabela, count(*) AS linhas
  FROM public.user_permissions WHERE pagina = 'auditoria' OR pagina LIKE 'auditoria:%'
UNION ALL
SELECT 'papel_permissoes' AS tabela, count(*) AS linhas
  FROM public.papel_permissoes WHERE pagina = 'auditoria' OR pagina LIKE 'auditoria:%';

\echo '=== [A2] Volume atual da audit_log ==='
SELECT count(*) AS total_linhas,
       pg_size_pretty(pg_total_relation_size('public.audit_log')) AS tamanho_total,
       min(created_at) AS primeira_linha,
       max(created_at) AS ultima_linha
  FROM public.audit_log;

\echo '=== [A3] Linhas da audit_log sem autor (por loja e mes, top 20) ==='
SELECT coalesce(t.nome, '(sem loja)') AS loja,
       to_char(date_trunc('month', a.created_at), 'YYYY-MM') AS mes,
       count(*) AS sem_autor
  FROM public.audit_log a
  LEFT JOIN public.tenants t ON t.id = a.tenant_id
 WHERE a.user_id IS NULL
 GROUP BY 1, 2
 ORDER BY 2 DESC, 3 DESC
 LIMIT 20;

\echo '=== [A4] Funcoes-chave e md5 vivos (conferencia de pre-requisito 64o + base Deploy B) ==='
SELECT p.oid::regprocedure::text AS assinatura,
       md5(pg_get_functiondef(p.oid)) AS md5_vivo
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname IN (
     'fn_integracao_perm_user', 'fn_integracao_perm_papel',
     'fn_audit', '_audit_evento_secao',
     'set_user_permissions', 'salvar_papel', 'aprovar_servico_mo',
     'otb_confirmar', 'reprocessar_faltas_corte', 'integracao_gerar_json_confirmar',
     'salvar_grade_programada', 'salvar_explosao', '_explosao_semente_vazia_ativa'
   )
 ORDER BY 1;

\echo '=== [B1] Baixa da Explosao — divergencia por cor (produtos enviados) ==='
WITH env AS (
  SELECT c.id AS cad_id, ctv.variante_tecido_id, sum(ctv.metragem_enviada) AS enviada
    FROM public.cad c
    JOIN public.cad_tecidos ct ON ct.cad_id = c.id
    JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
   WHERE c.enviado_corte
     AND ctv.variante_tecido_id IS NOT NULL
     AND COALESCE(ctv.metragem_enviada, 0) > 0
   GROUP BY c.id, ctv.variante_tecido_id
), bx AS (
  SELECT b.cad_id, b.variante_tecido_id, sum(b.quantidade) AS baixada
    FROM public.estoque_tecido_baixas b
    JOIN public.cad c ON c.id = b.cad_id AND c.enviado_corte
   GROUP BY b.cad_id, b.variante_tecido_id
), fl AS (
  SELECT c.id AS cad_id, ctv.variante_tecido_id, sum((d ->> 'deficit')::numeric) AS falta
    FROM public.cad c
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.deficit_corte) = 'array' THEN c.deficit_corte ELSE '[]'::jsonb END) AS d
    JOIN public.cad_tecidos ct ON ct.cad_id = c.id AND ct.tipo = d ->> 'tipo' AND ct.numero = (d ->> 'numero')::int
    JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id AND ctv.ordem = (d ->> 'ordem')::int
   WHERE c.enviado_corte
     AND jsonb_typeof(d) = 'object'
     AND COALESCE(d ->> 'deficit', '') ~ '^\s*[0-9]+(\.[0-9]+)?\s*$'
     AND COALESCE(d ->> 'numero', '') ~ '^[0-9]+$' AND COALESCE(d ->> 'ordem', '') ~ '^[0-9]+$'
     AND ctv.variante_tecido_id IS NOT NULL
   GROUP BY c.id, ctv.variante_tecido_id
), conta AS (
  SELECT coalesce(e.cad_id, b.cad_id, f.cad_id) AS cad_id,
         coalesce(e.variante_tecido_id, b.variante_tecido_id, f.variante_tecido_id) AS variante_tecido_id,
         coalesce(e.enviada, 0) AS enviada, coalesce(b.baixada, 0) AS baixada, coalesce(f.falta, 0) AS falta
    FROM env e
    FULL JOIN bx b ON b.cad_id = e.cad_id AND b.variante_tecido_id = e.variante_tecido_id
    FULL JOIN fl f ON f.cad_id = coalesce(e.cad_id, b.cad_id) AND f.variante_tecido_id = coalesce(e.variante_tecido_id, b.variante_tecido_id)
)
SELECT t.nome AS loja, m.nome AS produto, m.ref, c.id AS cad_id, c.modelo_id,
       coalesce(nullif(concat_ws(' - ', nullif(btrim(vt.nome_variante), ''), cr.nome, ap.nome), ''), 'Sem cor') AS variante,
       k.enviada, k.baixada, k.falta, round(k.enviada - (k.baixada + k.falta), 2) AS diferenca
  FROM conta k
  JOIN public.cad c ON c.id = k.cad_id
  JOIN public.modelos m ON m.id = c.modelo_id
  LEFT JOIN public.tenants t ON t.id = c.tenant_id
  LEFT JOIN public.variantes_tecido vt ON vt.id = k.variante_tecido_id
  LEFT JOIN public.cores cr ON cr.id = vt.cor_id
  LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id
 WHERE abs(round(k.enviada - (k.baixada + k.falta), 2)) >= 0.01
 ORDER BY t.nome, m.nome, c.id, variante;

\echo '=== [B2] Baixa da Explosao — resumo por loja ==='
WITH env AS (
  SELECT c.id AS cad_id, ctv.variante_tecido_id, sum(ctv.metragem_enviada) AS enviada
    FROM public.cad c JOIN public.cad_tecidos ct ON ct.cad_id = c.id JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
   WHERE c.enviado_corte AND ctv.variante_tecido_id IS NOT NULL AND COALESCE(ctv.metragem_enviada, 0) > 0
   GROUP BY c.id, ctv.variante_tecido_id
), bx AS (
  SELECT b.cad_id, b.variante_tecido_id, sum(b.quantidade) AS baixada
    FROM public.estoque_tecido_baixas b JOIN public.cad c ON c.id = b.cad_id AND c.enviado_corte GROUP BY b.cad_id, b.variante_tecido_id
), fl AS (
  SELECT c.id AS cad_id, ctv.variante_tecido_id, sum((d ->> 'deficit')::numeric) AS falta
    FROM public.cad c
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.deficit_corte) = 'array' THEN c.deficit_corte ELSE '[]'::jsonb END) AS d
    JOIN public.cad_tecidos ct ON ct.cad_id = c.id AND ct.tipo = d ->> 'tipo' AND ct.numero = (d ->> 'numero')::int
    JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id AND ctv.ordem = (d ->> 'ordem')::int
   WHERE c.enviado_corte AND jsonb_typeof(d) = 'object'
     AND COALESCE(d ->> 'deficit', '') ~ '^\s*[0-9]+(\.[0-9]+)?\s*$'
     AND COALESCE(d ->> 'numero', '') ~ '^[0-9]+$' AND COALESCE(d ->> 'ordem', '') ~ '^[0-9]+$'
     AND ctv.variante_tecido_id IS NOT NULL
   GROUP BY c.id, ctv.variante_tecido_id
), conta AS (
  SELECT coalesce(e.cad_id, b.cad_id, f.cad_id) AS cad_id,
         coalesce(e.enviada, 0) AS enviada, coalesce(b.baixada, 0) AS baixada, coalesce(f.falta, 0) AS falta
    FROM env e
    FULL JOIN bx b ON b.cad_id = e.cad_id AND b.variante_tecido_id = e.variante_tecido_id
    FULL JOIN fl f ON f.cad_id = coalesce(e.cad_id, b.cad_id) AND f.variante_tecido_id = coalesce(e.variante_tecido_id, b.variante_tecido_id)
), por_cad AS (
  SELECT cad_id, sum(enviada) AS enviada, sum(baixada) AS baixada, sum(falta) AS falta,
         count(*) FILTER (WHERE abs(round(enviada - (baixada + falta), 2)) >= 0.01) AS cores_divergentes,
         sum(abs(enviada - (baixada + falta))) FILTER (WHERE abs(round(enviada - (baixada + falta), 2)) >= 0.01) AS metros_divergentes,
         sum(enviada - (baixada + falta)) FILTER (WHERE abs(round(enviada - (baixada + falta), 2)) >= 0.01) AS metros_liquido
    FROM conta GROUP BY cad_id
)
SELECT t.nome AS loja,
       (SELECT count(*) FROM public.cad c2 WHERE c2.tenant_id = t.id AND c2.enviado_corte) AS produtos_enviados,
       count(*) FILTER (WHERE p.cores_divergentes > 0) AS produtos_divergentes,
       coalesce(sum(p.cores_divergentes), 0) AS cores_divergentes,
       coalesce(round(sum(p.metros_divergentes), 2), 0) AS metros_divergentes_em_modulo,
       coalesce(round(sum(p.metros_liquido), 2), 0) AS metros_divergentes_liquido
  FROM public.tenants t
  LEFT JOIN public.cad c ON c.tenant_id = t.id AND c.enviado_corte
  LEFT JOIN por_cad p ON p.cad_id = c.id
 GROUP BY t.id, t.nome
HAVING (SELECT count(*) FROM public.cad c2 WHERE c2.tenant_id = t.id AND c2.enviado_corte) > 0
 ORDER BY t.nome;

\echo '=== [B3] Produtos enviados com linha vazia de aviamento ou insumo ==='
SELECT t.nome AS loja, m.nome AS produto, c.id AS cad_id,
       (SELECT count(*) FROM (SELECT 1 FROM public.cad_aviamentos ca WHERE ca.cad_id = c.id AND ca.aviamento_id IS NOT NULL
                               GROUP BY ca.aviamento_id, ca.variante_aviamento_id HAVING count(ca.quantidade_separar) = 0) g) AS avi_vazios,
       (SELECT count(*) FROM public.cad_etiquetas ce WHERE ce.cad_id = c.id AND ce.quantidade_enviar IS NULL AND coalesce(ce.enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb) AS insumos_vazios
  FROM public.cad c
  JOIN public.modelos m ON m.id = c.modelo_id
  LEFT JOIN public.tenants t ON t.id = c.tenant_id
 WHERE c.enviado_corte
   AND ((SELECT count(*) FROM (SELECT 1 FROM public.cad_aviamentos ca WHERE ca.cad_id = c.id AND ca.aviamento_id IS NOT NULL
                                GROUP BY ca.aviamento_id, ca.variante_aviamento_id HAVING count(ca.quantidade_separar) = 0) g) > 0
     OR EXISTS (SELECT 1 FROM public.cad_etiquetas ce WHERE ce.cad_id = c.id AND ce.quantidade_enviar IS NULL AND coalesce(ce.enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb))
 ORDER BY t.nome, m.nome;
