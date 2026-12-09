-- LIMPEZA DO "TECIDO FANTASMA" NO CAD (09/dez) — preview + execução protegida por código de conferência.
-- Uso (na pasta deste arquivo):
--   1) PRÉVIA (não muda nada):   psql "$(cat /tmp/dburl.txt)" -f limpar.sql
--      -> mostra a lista exata do que seria apagado e o CÓDIGO (hash).
--   2) EXECUTAR (só depois de conferir a lista):   psql "$(cat /tmp/dburl.txt)" -v hash=<CODIGO> -f limpar.sql
--      -> recalcula a lista dentro da transação; se o código não bater (algo mudou no meio), ABORTA sem apagar nada.
--   3) DESFAZER: psql "$(cat /tmp/dburl.txt)" -f desfazer.sql   (devolve tudo da cópia guardada)
--
-- O QUE APAGA (e só isso): linha de cad_tecidos que NÃO existe mais na composição (modelo_tecidos: mesmo modelo, tipo e número) E:
--   • o CAD NÃO foi cortado (cad.enviado_corte = false);  • sem metragem enviada em nenhuma cor;  • sem baixa de estoque desse CAD;
--   • sem dado digitado no CAD (consumo, tamanho da folha, perda, qtd de folhas, metragem planejada = 0);  • NÃO é o tecido 1 (é ele que define as cores/grade do CAD);
--   • o produto ainda tem composição (modelo_tecidos não vazio).
-- O que NÃO cumpre isso (CAD já cortado, com metragem/baixa, com dado digitado ou tecido 1) NÃO é tocado: aparece na seção "REVISAR".
-- Variantes (cad_tecido_variantes) saem junto por cascata. Antes de apagar, tudo vai para a tabela _bkp_cad_tecido_orfao_20261209.
\set ON_ERROR_STOP on
\pset null '-'
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TEMP TABLE _cand ON COMMIT DROP AS
SELECT c.modelo_id, m.ref, m.nome AS produto, c.id AS cad_id, c.enviado_corte, ct.id AS cad_tecido_id, ct.tipo, ct.numero, a.nome AS artigo,
       ct.created_at::date AS no_cad_desde,
       COALESCE((SELECT sum(v.metragem_enviada) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS metragem_enviada,
       EXISTS (SELECT 1 FROM public.estoque_tecido_baixas b JOIN public.cad_tecido_variantes v ON v.variante_tecido_id = b.variante_tecido_id
                WHERE b.cad_id = c.id AND v.cad_tecido_id = ct.id) AS tem_baixa,
       (COALESCE(ct.consumo_cad,0) > 0 OR COALESCE(ct.tamanho_folha,0) > 0 OR COALESCE(ct.loss_percent_cad,0) > 0
        OR COALESCE((SELECT sum(COALESCE(v.quantidade_folhas,0) + COALESCE(v.metragem_planejada,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id),0) > 0
       ) AS dado_digitado,
       EXISTS (SELECT 1 FROM public.modelo_tecidos x WHERE x.modelo_id = c.modelo_id) AS bom_tem_tecido
FROM public.cad_tecidos ct
JOIN public.cad c ON c.id = ct.cad_id
JOIN public.modelos m ON m.id = c.modelo_id
LEFT JOIN public.artigos a ON a.id = ct.artigo_id
WHERE NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt WHERE mt.modelo_id = c.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero);

CREATE TEMP TABLE alvo ON COMMIT DROP AS
SELECT * FROM _cand
WHERE NOT enviado_corte AND metragem_enviada = 0 AND NOT tem_baixa AND NOT dado_digitado
  AND NOT (tipo = 'tecido' AND numero = 1) AND bom_tem_tecido;

\echo
\echo '== A) VAI SER APAGADO (candidatos desta limpeza) =='
SELECT ref, produto, tipo, numero AS n, artigo, no_cad_desde FROM alvo ORDER BY ref, tipo, numero;
SELECT count(*) AS n, md5(coalesce(string_agg(cad_tecido_id::text, ',' ORDER BY cad_tecido_id), '')) AS hash FROM alvo \gset alvo_
\echo
\echo '== B) REVISAR (NAO sera tocado; decisao sua) =='
SELECT ref, produto, enviado_corte AS cortado, tipo, numero AS n, artigo, metragem_enviada, tem_baixa AS baixou_estoque, dado_digitado,
       CASE WHEN tipo='tecido' AND numero=1 THEN 'e o tecido 1' WHEN NOT bom_tem_tecido THEN 'produto sem composicao' ELSE '' END AS obs
FROM _cand c WHERE NOT EXISTS (SELECT 1 FROM alvo a WHERE a.cad_tecido_id = c.cad_tecido_id) ORDER BY ref, tipo, numero;
\echo
\echo '== CODIGO DE CONFERENCIA =='
\echo 'linhas a apagar / codigo:'
SELECT :'alvo_n' AS linhas, :'alvo_hash' AS codigo;

\if :{?hash}
  SELECT (:'alvo_hash' = :'hash') AS bate \gset
  \if :bate
    \echo 'Codigo confere. Guardando copia e apagando...'
    CREATE TABLE IF NOT EXISTS public._bkp_cad_tecido_orfao_20261209 (
      cad_tecido_id uuid PRIMARY KEY, cad_id uuid NOT NULL, modelo_id uuid NOT NULL, ref text, linha jsonb NOT NULL, variantes jsonb NOT NULL,
      apagado_em timestamptz NOT NULL DEFAULT now());
    ALTER TABLE public._bkp_cad_tecido_orfao_20261209 ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public._bkp_cad_tecido_orfao_20261209 FROM PUBLIC, anon, authenticated;
    -- mesma ordem de travas das RPCs do CAD: advisory do CAD -> linha do CAD
    SELECT pg_advisory_xact_lock(hashtext(cad_id::text)) FROM (SELECT DISTINCT cad_id FROM alvo ORDER BY cad_id) x;
    SELECT 1 FROM public.cad WHERE id IN (SELECT cad_id FROM alvo) ORDER BY id FOR UPDATE;
    -- reconfere dentro das travas: a lista tem de ser a MESMA
    DO $$
    DECLARE v_ok int;
    BEGIN
      SELECT count(*) INTO v_ok FROM alvo a
       WHERE EXISTS (SELECT 1 FROM public.cad_tecidos ct WHERE ct.id = a.cad_tecido_id)
         AND NOT EXISTS (SELECT 1 FROM public.cad c WHERE c.id = a.cad_id AND c.enviado_corte)
         AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt WHERE mt.modelo_id = a.modelo_id AND mt.tipo = a.tipo AND mt.numero = a.numero)
         AND NOT EXISTS (SELECT 1 FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = a.cad_tecido_id AND COALESCE(v.metragem_enviada,0) > 0)
         AND NOT EXISTS (SELECT 1 FROM public.cad_tecidos ct2 WHERE ct2.id = a.cad_tecido_id
                           AND (COALESCE(ct2.consumo_cad,0) > 0 OR COALESCE(ct2.tamanho_folha,0) > 0 OR COALESCE(ct2.loss_percent_cad,0) > 0))
         AND NOT EXISTS (SELECT 1 FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = a.cad_tecido_id
                           AND COALESCE(v.quantidade_folhas,0) + COALESCE(v.metragem_planejada,0) > 0);
      IF v_ok <> (SELECT count(*) FROM alvo) THEN
        RAISE EXCEPTION 'limpeza_cad_orfao: a lista mudou durante a execucao (% de % ainda valem); nada foi apagado', v_ok, (SELECT count(*) FROM alvo);
      END IF;
    END $$;
    INSERT INTO public._bkp_cad_tecido_orfao_20261209 (cad_tecido_id, cad_id, modelo_id, ref, linha, variantes)
    SELECT a.cad_tecido_id, a.cad_id, a.modelo_id, a.ref, to_jsonb(ct.*),
           COALESCE((SELECT jsonb_agg(to_jsonb(v.*)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), '[]'::jsonb)
      FROM alvo a JOIN public.cad_tecidos ct ON ct.id = a.cad_tecido_id;
    DELETE FROM public.cad_tecidos WHERE id IN (SELECT cad_tecido_id FROM alvo);
    DO $$
    DECLARE v_resta int;
    BEGIN
      SELECT count(*) INTO v_resta FROM public.cad_tecidos WHERE id IN (SELECT cad_tecido_id FROM alvo);
      IF v_resta <> 0 THEN RAISE EXCEPTION 'limpeza_cad_orfao: sobraram % linhas apos apagar', v_resta; END IF;
    END $$;
    COMMIT;
    \echo 'FEITO. Copia em _bkp_cad_tecido_orfao_20261209. Para desfazer: psql ... -f desfazer.sql'
  \else
    ROLLBACK;
    \echo 'ABORTADO: o codigo informado nao bate com a lista de agora (algo mudou). Rode a PREVIA de novo e confira.'
  \endif
\else
  ROLLBACK;
  \echo 'Isto foi so a PREVIA (nada foi alterado). Para executar: psql ... -v hash=<codigo acima> -f limpar.sql'
\endif
