-- Inverso de 20261229110000_ncm_oito_digitos_limpeza.sql: devolve o NCM de ANTES (com a pontuacao) SO onde o valor atual ainda e exatamente
-- o "depois" gravado no backup (quem editou o NCM depois da limpeza NAO e pisado). Usa a ULTIMA linha de backup de cada registro. O backup
-- FICA (public._bkp_ncm_digitos nao e apagada aqui). Idempotente: 2a aplicacao = 0 devolvidos.
-- PORTA DE SISTEMA: liga `app.ncm_sistema = 'on'` (por transacao) para o gatilho trg_ncm_digitos (20261229100000) deixar o valor antigo com
-- ponto passar - senao ele normalizaria de volta e a devolucao seria um no-op silencioso (LIFO: este arquivo roda ANTES do _down da 100000).
-- RESTAURA o valor de antes da GUC no fim. Funciona com o gatilho vivo, neutro ou ausente.
-- Pula (e RELATA por NOTICE: "ncm_limpeza_down: <tabela> devolvidos=N ja_mudou=N travados=N") quem:
--   - ja mudou (o NCM atual nao e nem o "depois" nem o "antes"): nao e pisado;
--   - em modelos, virou Integravel/Integrado com 'ncm' nos campos DEPOIS da limpeza: a trava da Integracao abortaria o arquivo inteiro e o
--     retrato ja foi marcado com o valor limpo - fica como esta.
-- Sem backup (a ida nunca rodou) = nada a devolver. So linha (RowExclusive); sem DDL. 55P03 = nada mudou, rode de novo.
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $down$
DECLARE
  v_gate text := current_setting('app.ncm_sistema', true);
  v_dev int;
  v_mudou int;
  v_trav int;
BEGIN
  IF to_regclass('public._bkp_ncm_digitos') IS NULL THEN
    RAISE NOTICE 'ncm_limpeza_down: public._bkp_ncm_digitos ausente - nada a devolver';
    RETURN;
  END IF;
  PERFORM set_config('app.ncm_sistema', 'on', true);

  -- modelos
  SELECT count(*) FILTER (WHERE t.ncm IS DISTINCT FROM u.depois AND t.ncm IS DISTINCT FROM u.antes),
         count(*) FILTER (WHERE t.ncm IS NOT DISTINCT FROM u.depois
                            AND EXISTS (SELECT 1 FROM public.integracao_produtos ip
                                         WHERE ip.modelo_id = t.id AND ip.estado IN ('integravel', 'integrado') AND 'ncm' = ANY (ip.campos)))
    INTO v_mudou, v_trav
    FROM public.modelos t
    JOIN (SELECT DISTINCT ON (registro_id) registro_id, antes, depois FROM public._bkp_ncm_digitos WHERE tabela = 'modelos'
           ORDER BY registro_id, em DESC, ctid DESC) u ON u.registro_id = t.id;
  WITH u AS (
    SELECT DISTINCT ON (registro_id) registro_id, antes, depois FROM public._bkp_ncm_digitos WHERE tabela = 'modelos'
     ORDER BY registro_id, em DESC, ctid DESC
  ), alvo AS MATERIALIZED (
    SELECT t.id, u.antes
      FROM public.modelos t JOIN u ON u.registro_id = t.id
     WHERE t.ncm IS NOT DISTINCT FROM u.depois
       AND NOT EXISTS (SELECT 1 FROM public.integracao_produtos ip
                        WHERE ip.modelo_id = t.id AND ip.estado IN ('integravel', 'integrado') AND 'ncm' = ANY (ip.campos))
       FOR UPDATE OF t
  )
  UPDATE public.modelos t SET ncm = alvo.antes FROM alvo WHERE t.id = alvo.id;
  GET DIAGNOSTICS v_dev = ROW_COUNT;
  RAISE NOTICE 'ncm_limpeza_down: modelos devolvidos=% ja_mudou=% travados=%', v_dev, v_mudou, v_trav;

  -- artigos
  SELECT count(*) FILTER (WHERE t.ncm IS DISTINCT FROM u.depois AND t.ncm IS DISTINCT FROM u.antes)
    INTO v_mudou
    FROM public.artigos t
    JOIN (SELECT DISTINCT ON (registro_id) registro_id, antes, depois FROM public._bkp_ncm_digitos WHERE tabela = 'artigos'
           ORDER BY registro_id, em DESC, ctid DESC) u ON u.registro_id = t.id;
  WITH u AS (
    SELECT DISTINCT ON (registro_id) registro_id, antes, depois FROM public._bkp_ncm_digitos WHERE tabela = 'artigos'
     ORDER BY registro_id, em DESC, ctid DESC
  ), alvo AS MATERIALIZED (
    SELECT t.id, u.antes FROM public.artigos t JOIN u ON u.registro_id = t.id
     WHERE t.ncm IS NOT DISTINCT FROM u.depois
       FOR UPDATE OF t
  )
  UPDATE public.artigos t SET ncm = alvo.antes FROM alvo WHERE t.id = alvo.id;
  GET DIAGNOSTICS v_dev = ROW_COUNT;
  RAISE NOTICE 'ncm_limpeza_down: artigos devolvidos=% ja_mudou=% travados=0', v_dev, v_mudou;

  -- aviamentos
  SELECT count(*) FILTER (WHERE t.ncm IS DISTINCT FROM u.depois AND t.ncm IS DISTINCT FROM u.antes)
    INTO v_mudou
    FROM public.aviamentos t
    JOIN (SELECT DISTINCT ON (registro_id) registro_id, antes, depois FROM public._bkp_ncm_digitos WHERE tabela = 'aviamentos'
           ORDER BY registro_id, em DESC, ctid DESC) u ON u.registro_id = t.id;
  WITH u AS (
    SELECT DISTINCT ON (registro_id) registro_id, antes, depois FROM public._bkp_ncm_digitos WHERE tabela = 'aviamentos'
     ORDER BY registro_id, em DESC, ctid DESC
  ), alvo AS MATERIALIZED (
    SELECT t.id, u.antes FROM public.aviamentos t JOIN u ON u.registro_id = t.id
     WHERE t.ncm IS NOT DISTINCT FROM u.depois
       FOR UPDATE OF t
  )
  UPDATE public.aviamentos t SET ncm = alvo.antes FROM alvo WHERE t.id = alvo.id;
  GET DIAGNOSTICS v_dev = ROW_COUNT;
  RAISE NOTICE 'ncm_limpeza_down: aviamentos devolvidos=% ja_mudou=% travados=0', v_dev, v_mudou;

  PERFORM set_config('app.ncm_sistema', coalesce(v_gate, ''), true);
END
$down$;

COMMIT;
